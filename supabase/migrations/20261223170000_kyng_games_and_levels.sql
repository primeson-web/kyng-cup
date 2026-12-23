-- KYNG games: short organiser-run sessions (mixes) that players join by link.
-- Partners may change every match, so sides reference players, not fixed pairs.
-- Nothing here changes existing tables or functions. Every table is private;
-- the browser only reaches it through the functions below.

create table player_private.player_levels (
  user_id uuid primary key references auth.users(id) on delete cascade,
  level text not null check (level in ('beginner', 'advanced')),
  -- Self-declared Austrian Padel Number: 1.000 (beginner) to 8.000 (pro).
  apn numeric(4,3) check (apn between 1 and 8),
  apu_url text check (apu_url ~ '^https://padel-austria\.at/players/[a-z0-9-]{1,100}$'),
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table player_private.games (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default left(replace(gen_random_uuid()::text, '-', ''), 12),
  title text not null check (title = btrim(title) and char_length(title) between 1 and 80),
  sport text not null check (sport in ('tennis', 'padel')),
  level text not null check (level in ('beginner', 'advanced', 'all')),
  location text not null check (location = btrim(location) and char_length(location) between 1 and 120),
  starts_at timestamptz not null,
  capacity integer not null check (capacity between 2 and 64),
  status text not null default 'open' check (status in ('open', 'closed', 'completed', 'cancelled')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Order of joining decides who plays and who waits, so a free place always
-- goes to the next person without a separate promotion step.
create table player_private.game_players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references player_private.games(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  joined_at timestamptz not null default clock_timestamp(),
  unique (game_id, user_id),
  unique (game_id, id)
);
create index game_players_user_idx on player_private.game_players(user_id);

create table player_private.game_matches (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references player_private.games(id) on delete cascade,
  side_a_one uuid not null,
  side_a_two uuid,
  side_b_one uuid not null,
  side_b_two uuid,
  side_a_sets integer[] not null,
  side_b_sets integer[] not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (game_id, side_a_one) references player_private.game_players(game_id, id),
  foreign key (game_id, side_a_two) references player_private.game_players(game_id, id),
  foreign key (game_id, side_b_one) references player_private.game_players(game_id, id),
  foreign key (game_id, side_b_two) references player_private.game_players(game_id, id),
  check ((side_a_two is null) = (side_b_two is null)),
  check (side_a_one <> side_b_one and side_a_one is distinct from side_a_two and side_b_one is distinct from side_b_two
    and side_a_one is distinct from side_b_two and side_b_one is distinct from side_a_two
    and (side_a_two is null or side_a_two <> side_b_two)),
  check (cardinality(side_a_sets) between 1 and 5 and cardinality(side_a_sets) = cardinality(side_b_sets)
    and array_position(side_a_sets, null) is null and array_position(side_b_sets, null) is null
    and 0 <= all (side_a_sets) and 99 >= all (side_a_sets) and 0 <= all (side_b_sets) and 99 >= all (side_b_sets))
);
create index game_matches_game_idx on player_private.game_matches(game_id);

alter table player_private.player_levels enable row level security;
alter table player_private.games enable row level security;
alter table player_private.game_players enable row level security;
alter table player_private.game_matches enable row level security;
revoke all on player_private.player_levels, player_private.games, player_private.game_players, player_private.game_matches
  from public, anon, authenticated;

-- "Anna Berger" -> "Anna B." for everyone except organisers.
create function player_private.short_name(p_name text)
returns text language sql immutable set search_path = '' as $$
  select case when p_name ~ '\s' then split_part(p_name, ' ', 1) || ' ' || left(regexp_replace(p_name, '^.*\s', ''), 1) || '.' else p_name end;
$$;

-- 1 = side A won, -1 = side B won, 0 = draw (possible in points formats).
create function player_private.game_match_result(p_a integer[], p_b integer[])
returns integer language sql immutable set search_path = '' as $$
  select sign(sum(sign(a - b)))::integer from unnest(p_a, p_b) as score(a, b);
$$;

create function player_private.require_player()
returns uuid language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not (select player_private.is_verified_user()) then
    raise exception 'Verified player account required' using errcode = '42501';
  end if;
  return (select auth.uid());
end;
$$;

create function player_private.require_organiser()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce((select public.is_global_admin()), false) then
    raise exception 'Organiser access required' using errcode = '42501';
  end if;
end;
$$;
revoke all on function player_private.short_name(text), player_private.game_match_result(integer[], integer[]),
  player_private.require_player(), player_private.require_organiser() from public, anon, authenticated;

-- Player level ---------------------------------------------------------------

create function public.get_my_level()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare viewer uuid := player_private.require_player();
begin
  return (select jsonb_build_object('level', l.level, 'apn', l.apn, 'apu_url', l.apu_url, 'confirmed', l.confirmed_at is not null)
    from player_private.player_levels l where l.user_id = viewer);
end;
$$;

-- Changing the level drops the organiser's confirmation; editing APN does not.
create function public.save_my_level(p_level text, p_apn numeric default null, p_apu_url text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare viewer uuid := player_private.require_player();
begin
  insert into player_private.player_levels as l (user_id, level, apn, apu_url)
  values (viewer, p_level, p_apn, nullif(btrim(p_apu_url), ''))
  on conflict (user_id) do update set level = excluded.level, apn = excluded.apn, apu_url = excluded.apu_url,
    confirmed_at = case when l.level = excluded.level then l.confirmed_at end,
    confirmed_by = case when l.level = excluded.level then l.confirmed_by end,
    updated_at = now();
  return public.get_my_level();
end;
$$;

-- Joining --------------------------------------------------------------------

-- Anyone with the link sees the game. Player names need a signed-in account.
create function public.get_game(p_code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid := case when (select auth.uid()) is not null and (select player_private.is_verified_user()) then (select auth.uid()) end;
  game player_private.games%rowtype;
begin
  select * into game from player_private.games where code = p_code;
  if not found then return null; end if;
  return (
    with ranked as (
      select p.*, row_number() over (order by p.joined_at, p.id) as place from player_private.game_players p where p.game_id = game.id
    )
    select jsonb_build_object('code', game.code, 'title', game.title, 'sport', game.sport, 'level', game.level,
      'location', game.location, 'starts_at', game.starts_at, 'capacity', game.capacity, 'status', game.status,
      'can_join', game.status = 'open' and game.starts_at > now() - interval '3 hours',
      'can_leave', game.status = 'open' and game.starts_at > now(),
      'joined', count(ranked.id),
      'my_place', max(ranked.place) filter (where ranked.user_id = viewer),
      'players', case when viewer is not null then coalesce(jsonb_agg(player_private.short_name(ranked.name) order by ranked.place)
        filter (where ranked.id is not null), '[]'::jsonb) end)
    from ranked);
end;
$$;

create function public.join_game(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := player_private.require_player();
  game player_private.games%rowtype;
  player_name text;
begin
  select display_name into player_name from public.player_profiles where auth_user_id = viewer;
  if player_name is null then raise exception 'Player profile required' using errcode = '23514'; end if;
  select * into game from player_private.games where code = p_code for update;
  if not found or game.status <> 'open' or game.starts_at <= now() - interval '3 hours' then
    raise exception 'Game is closed' using errcode = '23514';
  end if;
  insert into player_private.game_players(game_id, user_id, name) values (game.id, viewer, player_name)
    on conflict (game_id, user_id) do nothing;
  return public.get_game(p_code);
end;
$$;

create function public.leave_game(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := player_private.require_player();
  game player_private.games%rowtype;
begin
  select * into game from player_private.games where code = p_code for update;
  if not found or game.status <> 'open' or game.starts_at <= now() then
    raise exception 'Game is closed' using errcode = '23514';
  end if;
  delete from player_private.game_players where game_id = game.id and user_id = viewer;
  return public.get_game(p_code);
end;
$$;

create function public.get_my_games()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare viewer uuid := player_private.require_player();
begin
  return (
    with ranked as (
      select p.*, row_number() over (partition by p.game_id order by p.joined_at, p.id) as place
      from player_private.game_players p
      where p.game_id in (select mine.game_id from player_private.game_players mine where mine.user_id = viewer)
    )
    select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'title', g.title, 'sport', g.sport, 'level', g.level,
      'location', g.location, 'starts_at', g.starts_at, 'status', g.status, 'waitlisted', me.place > g.capacity,
      'matches', (
        select coalesce(jsonb_agg(jsonb_build_object('id', m.id,
          'partner', case when own.on_a then player_private.short_name(case when m.side_a_one = me.id then a2.name else a1.name end)
            else player_private.short_name(case when m.side_b_one = me.id then b2.name else b1.name end) end,
          'opponents', case when own.on_a then concat_ws(' / ', player_private.short_name(b1.name), player_private.short_name(b2.name))
            else concat_ws(' / ', player_private.short_name(a1.name), player_private.short_name(a2.name)) end,
          'ours', case when own.on_a then m.side_a_sets else m.side_b_sets end,
          'theirs', case when own.on_a then m.side_b_sets else m.side_a_sets end,
          'result', case player_private.game_match_result(m.side_a_sets, m.side_b_sets) * case when own.on_a then 1 else -1 end
            when 1 then 'win' when -1 then 'loss' else 'draw' end
        ) order by m.created_at, m.id), '[]'::jsonb)
        from player_private.game_matches m
        cross join lateral (select me.id = m.side_a_one or me.id is not distinct from m.side_a_two as on_a) own
        join player_private.game_players a1 on a1.id = m.side_a_one
        left join player_private.game_players a2 on a2.id = m.side_a_two
        join player_private.game_players b1 on b1.id = m.side_b_one
        left join player_private.game_players b2 on b2.id = m.side_b_two
        where m.game_id = g.id and me.id in (m.side_a_one, m.side_a_two, m.side_b_one, m.side_b_two)
      )) order by g.starts_at desc, g.id), '[]'::jsonb)
    from ranked me join player_private.games g on g.id = me.game_id where me.user_id = viewer);
end;
$$;

-- Organisers -----------------------------------------------------------------

create function public.list_games()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform player_private.require_organiser();
  return (select coalesce(jsonb_agg(to_jsonb(g) - 'created_by' || jsonb_build_object(
    'joined', (select count(*) from player_private.game_players p where p.game_id = g.id)) order by g.starts_at desc, g.id), '[]'::jsonb)
    from player_private.games g);
end;
$$;

create function public.save_game(p_id uuid, p_title text, p_sport text, p_level text, p_location text,
  p_starts_at timestamptz, p_capacity integer, p_status text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare saved uuid;
begin
  perform player_private.require_organiser();
  if p_id is null then
    insert into player_private.games(title, sport, level, location, starts_at, capacity, status, created_by)
    values (btrim(p_title), p_sport, p_level, btrim(p_location), p_starts_at, p_capacity, p_status, (select auth.uid()))
    returning id into saved;
  else
    update player_private.games set title = btrim(p_title), sport = p_sport, level = p_level, location = btrim(p_location),
      starts_at = p_starts_at, capacity = p_capacity, status = p_status, updated_at = now()
    where id = p_id returning id into saved;
    if saved is null then raise exception 'Game not found' using errcode = 'P0002'; end if;
  end if;
  return saved;
end;
$$;

create function public.get_game_roster(p_game_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform player_private.require_organiser();
  return jsonb_build_object(
    'players', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'registered', p.user_id is not null,
        'level', l.level, 'confirmed', l.confirmed_at is not null, 'apn', l.apn, 'apu_url', l.apu_url)
        order by p.joined_at, p.id), '[]'::jsonb)
      from player_private.game_players p left join player_private.player_levels l on l.user_id = p.user_id where p.game_id = p_game_id),
    'matches', (select coalesce(jsonb_agg(to_jsonb(m) - 'game_id' - 'created_at' order by m.created_at, m.id), '[]'::jsonb)
      from player_private.game_matches m where m.game_id = p_game_id));
end;
$$;

create function public.add_game_guest(p_game_id uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform player_private.require_organiser();
  insert into player_private.game_players(game_id, name) values (p_game_id, btrim(p_name));
end;
$$;

-- Fails while the player still has recorded matches: results are never lost.
create function public.remove_game_player(p_player_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform player_private.require_organiser();
  delete from player_private.game_players where id = p_player_id;
end;
$$;

create function public.add_game_match(p_game_id uuid, p_side_a uuid[], p_side_b uuid[], p_a_sets integer[], p_b_sets integer[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform player_private.require_organiser();
  if coalesce(cardinality(p_side_a), 0) not in (1, 2) or cardinality(p_side_a) is distinct from cardinality(p_side_b) then
    raise exception 'Both sides need one or two players' using errcode = '23514';
  end if;
  insert into player_private.game_matches(game_id, side_a_one, side_a_two, side_b_one, side_b_two, side_a_sets, side_b_sets)
  values (p_game_id, p_side_a[1], p_side_a[2], p_side_b[1], p_side_b[2], p_a_sets, p_b_sets);
end;
$$;

create function public.delete_game_match(p_match_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform player_private.require_organiser();
  delete from player_private.game_matches where id = p_match_id;
end;
$$;

create function public.confirm_player_level(p_player_id uuid, p_level text)
returns void language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  perform player_private.require_organiser();
  select user_id into target from player_private.game_players where id = p_player_id;
  if target is null then raise exception 'Registered player required' using errcode = '23514'; end if;
  insert into player_private.player_levels(user_id, level, confirmed_at, confirmed_by)
  values (target, p_level, now(), (select auth.uid()))
  on conflict (user_id) do update set level = excluded.level, confirmed_at = excluded.confirmed_at,
    confirmed_by = excluded.confirmed_by, updated_at = now();
end;
$$;

revoke all on function public.get_my_level(), public.save_my_level(text, numeric, text), public.get_game(text),
  public.join_game(text), public.leave_game(text), public.get_my_games(), public.list_games(),
  public.save_game(uuid, text, text, text, text, timestamptz, integer, text), public.get_game_roster(uuid),
  public.add_game_guest(uuid, text), public.remove_game_player(uuid),
  public.add_game_match(uuid, uuid[], uuid[], integer[], integer[]), public.delete_game_match(uuid),
  public.confirm_player_level(uuid, text) from public, anon, authenticated;
grant execute on function public.get_game(text) to anon;
grant execute on function public.get_my_level(), public.save_my_level(text, numeric, text), public.get_game(text),
  public.join_game(text), public.leave_game(text), public.get_my_games(), public.list_games(),
  public.save_game(uuid, text, text, text, text, timestamptz, integer, text), public.get_game_roster(uuid),
  public.add_game_guest(uuid, text), public.remove_game_player(uuid),
  public.add_game_match(uuid, uuid[], uuid[], integer[], integer[]), public.delete_game_match(uuid),
  public.confirm_player_level(uuid, text) to authenticated;
