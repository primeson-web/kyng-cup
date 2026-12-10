-- New tournament format "placement": every pair keeps playing and every place
-- 1..N is decided. Winners move up and losers move down after each round, so
-- with 16 pairs each pair plays exactly 4 matches (32 matches in total).
-- Existing formats (knockout, group_knockout) are unchanged.
set local lock_timeout = '2s';

alter table public.tournaments drop constraint tournaments_format_check;
alter table public.tournaments add constraint tournaments_format_check
  check (format in ('knockout','group_knockout','placement'));
alter table public.matches drop constraint matches_bracket_kind_check;
alter table public.matches add constraint matches_bracket_kind_check
  check (bracket_kind in ('playoffs','basement','placement'));

-- Where the loser goes. Only placement matches use it.
alter table public.matches
  add column loser_next_match_id uuid references public.matches(id) on delete set null,
  add column loser_next_slot smallint check (loser_next_slot in (1,2)),
  add constraint matches_loser_next_check check ((loser_next_match_id is null) = (loser_next_slot is null));
create index matches_loser_next_match_id_idx on public.matches(loser_next_match_id) where loser_next_match_id is not null;

-- The existing result functions (web admin and Telegram) move the winner.
-- This trigger moves the loser in the same transaction, so every entry point
-- stays consistent without changing those functions.
create function public.route_placement_loser() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  v_target public.matches%rowtype;
  v_loser uuid;
begin
  if new.loser_next_match_id is null or new.winner_id is not distinct from old.winner_id then return new; end if;
  select * into v_target from public.matches where id=new.loser_next_match_id for update;
  if not found then return new; end if;
  if old.winner_id is not null and (v_target.winner_id is not null or v_target.status in ('live','completed')) then
    raise exception 'Reset the following match before changing this winner';
  end if;
  v_loser := case when new.winner_id is null then null
    when new.winner_id=new.pair_one_id then new.pair_two_id else new.pair_one_id end;
  if new.loser_next_slot=1 then
    update public.matches set pair_one_id=v_loser,updated_at=now() where id=v_target.id and pair_one_id is distinct from v_loser;
  else
    update public.matches set pair_two_id=v_loser,updated_at=now() where id=v_target.id and pair_two_id is distinct from v_loser;
  end if;
  return new;
end; $$;
revoke all on function public.route_placement_loser() from public,anon,authenticated;
create trigger route_placement_loser after update of winner_id on public.matches
  for each row when (new.bracket_kind='placement') execute function public.route_placement_loser();

-- Builds the whole placement draw. p_pair_ids is the seed order (1 = best).
-- Round 1 uses the standard seeding 1-16, 8-9, 5-12 ...; in later rounds each
-- block of places splits into an upper half (winners) and a lower half (losers).
create function public.set_placement_draw(p_tournament_id uuid,p_pair_ids uuid[])
returns void language plpgsql security definer set search_path='' as $$
declare
  v_count integer := cardinality(p_pair_ids);
  v_rounds integer; v_round integer; v_pos integer; v_size integer; v_per integer; v_child integer;
  v_block integer; v_idx integer; v_seed integer;
  v_order integer[] := array[1,2]; v_new integer[];
begin
  if public.is_tournament_owner(p_tournament_id) is not true then raise exception 'Organiser access required'; end if;
  perform 1 from public.tournaments where id=p_tournament_id and format='placement' for update;
  if not found then raise exception 'Placement tournament required'; end if;
  if v_count is null or v_count not in (4,8,16,32) or array_ndims(p_pair_ids)<>1 or array_lower(p_pair_ids,1)<>1 then
    raise exception 'The placement draw needs 4, 8, 16 or 32 pairs';
  end if;
  if (select count(distinct id) from unnest(p_pair_ids) id)<>v_count
    or (select count(*) from public.pairs where tournament_id=p_tournament_id and id=any(p_pair_ids))<>v_count then
    raise exception 'Select distinct pairs from this tournament';
  end if;
  if (select count(*) from public.pairs where tournament_id=p_tournament_id)<>v_count then
    raise exception 'Every tournament pair must be in the placement draw';
  end if;
  if exists(select 1 from public.matches where tournament_id=p_tournament_id
    and (status<>'scheduled' or winner_id is not null or cardinality(pair_one_sets)>0 or cardinality(pair_two_sets)>0)) then
    raise exception 'Сначала сбросьте результаты этой сетки перед изменением жеребьёвки';
  end if;
  while cardinality(v_order)<v_count loop
    v_new := '{}';
    foreach v_seed in array v_order loop
      v_new := array_append(v_new,v_seed);
      v_new := array_append(v_new,cardinality(v_order)*2+1-v_seed);
    end loop;
    v_order := v_new;
  end loop;
  v_rounds := round(log(2,v_count))::integer;
  delete from public.matches where tournament_id=p_tournament_id;
  for v_round in 1..v_rounds loop
    for v_pos in 1..v_count/2 loop
      insert into public.matches(tournament_id,bracket_kind,round,position,pair_one_id,pair_two_id)
      values(p_tournament_id,'placement',v_round,v_pos,
        case when v_round=1 then p_pair_ids[v_order[v_pos*2-1]] end,
        case when v_round=1 then p_pair_ids[v_order[v_pos*2]] end);
    end loop;
  end loop;
  for v_round in 1..v_rounds-1 loop
    v_size := v_count/(2^(v_round-1))::integer; v_per := v_size/2; v_child := v_size/4;
    for v_pos in 1..v_count/2 loop
      v_block := (v_pos-1)/v_per; v_idx := (v_pos-1)%v_per;
      update public.matches m set
        next_match_id=(select id from public.matches where tournament_id=p_tournament_id and bracket_kind='placement'
          and round=v_round+1 and position=2*v_block*v_child+v_idx/2+1),
        next_slot=v_idx%2+1,
        loser_next_match_id=(select id from public.matches where tournament_id=p_tournament_id and bracket_kind='placement'
          and round=v_round+1 and position=(2*v_block+1)*v_child+v_idx/2+1),
        loser_next_slot=v_idx%2+1
      where m.tournament_id=p_tournament_id and m.bracket_kind='placement' and m.round=v_round and m.position=v_pos;
    end loop;
  end loop;
  update public.tournaments set bracket_size=v_count,participant_count=v_count,playoff_participant_count=v_count,updated_at=now()
    where id=p_tournament_id;
  insert into public.activity_log(tournament_id,entity_type,entity_id,action,changed_by,after_state)
    values(p_tournament_id,'tournament',p_tournament_id,'placement_draw',auth.uid(),jsonb_build_object('pairs',to_jsonb(p_pair_ids)));
end; $$;
revoke all on function public.set_placement_draw(uuid,uuid[]) from public,anon;
grant execute on function public.set_placement_draw(uuid,uuid[]) to authenticated;

-- Removes an unplayed placement draw, e.g. before changing participants.
create function public.clear_placement_draw(p_tournament_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if public.is_tournament_owner(p_tournament_id) is not true then raise exception 'Organiser access required'; end if;
  perform 1 from public.tournaments where id=p_tournament_id and format='placement' for update;
  if not found then raise exception 'Placement tournament required'; end if;
  if exists(select 1 from public.matches where tournament_id=p_tournament_id
    and (status<>'scheduled' or winner_id is not null or cardinality(pair_one_sets)>0 or cardinality(pair_two_sets)>0)) then
    raise exception 'Сначала сбросьте результаты этой сетки перед изменением жеребьёвки';
  end if;
  delete from public.matches where tournament_id=p_tournament_id;
end; $$;
revoke all on function public.clear_placement_draw(uuid) from public,anon;
grant execute on function public.clear_placement_draw(uuid) to authenticated;

-- Changes the format of a tournament before any match is played.
-- Unplayed generated groups, group matches and empty brackets are rebuilt.
create function public.set_tournament_format(p_tournament_id uuid,p_format text)
returns void language plpgsql security definer set search_path='' as $$
declare
  t public.tournaments%rowtype;
  v_ids uuid[]; v_count integer; v_groups integer; v_playoffs integer; v_group_ids uuid[] := '{}';
  v_group_id uuid; v_index integer; v_position integer;
begin
  if public.is_tournament_owner(p_tournament_id) is not true then raise exception 'Organiser access required'; end if;
  select * into t from public.tournaments where id=p_tournament_id for update;
  if not found then raise exception 'Tournament not found'; end if;
  if p_format is null or p_format not in ('knockout','group_knockout','placement') then raise exception 'Invalid tournament format'; end if;
  if p_format=t.format then return; end if;
  if t.status='completed'
    or exists(select 1 from public.matches where tournament_id=t.id
      and (status<>'scheduled' or winner_id is not null or cardinality(pair_one_sets)>0 or cardinality(pair_two_sets)>0))
    or exists(select 1 from public.group_matches where tournament_id=t.id
      and (status<>'scheduled' or winner_id is not null or cardinality(pair_one_sets)>0 or cardinality(pair_two_sets)>0)) then
    raise exception 'The format can only change before any match is played';
  end if;
  select array_agg(id order by seed nulls last,id) into v_ids from public.pairs where tournament_id=t.id;
  v_count := coalesce(cardinality(v_ids),0);
  if v_count<2 then raise exception 'Add at least two pairs first'; end if;

  delete from public.matches where tournament_id=t.id;
  delete from public.group_matches where tournament_id=t.id;
  delete from public.group_members where group_id in (select id from public.tournament_groups where tournament_id=t.id);
  delete from public.tournament_groups where tournament_id=t.id;

  if p_format='placement' then
    update public.tournaments set format='placement',participant_count=v_count,playoff_participant_count=v_count,
      bracket_size=public.next_bracket_size(v_count),updated_at=now() where id=t.id;
    if v_count in (4,8,16,32) then perform public.set_placement_draw(t.id,v_ids); end if;
  elsif p_format='knockout' then
    update public.tournaments set format='knockout',participant_count=v_count,playoff_participant_count=v_count,
      bracket_size=public.next_bracket_size(v_count),updated_at=now() where id=t.id;
    perform public.rebuild_playoff_bracket(t.id,v_ids);
  else
    -- Default group stage: groups of about four, two qualifiers per group.
    v_groups := greatest(1,least(26,v_count/4));
    v_playoffs := least(v_count,2*v_groups);
    update public.tournaments set format='group_knockout',participant_count=v_count,playoff_participant_count=v_playoffs,
      bracket_size=public.next_bracket_size(v_playoffs),updated_at=now() where id=t.id;
    for v_index in 1..v_groups loop
      insert into public.tournament_groups(tournament_id,code,qualify_count) values(t.id,chr(64+v_index),2)
        returning id into v_group_id;
      v_group_ids := array_append(v_group_ids,v_group_id);
    end loop;
    for v_index in 1..v_count loop
      v_group_id := v_group_ids[((v_index-1)%v_groups)+1];
      select count(*)+1 into v_position from public.group_members where group_id=v_group_id;
      insert into public.group_members(group_id,pair_id,position) values(v_group_id,v_ids[v_index],v_position);
    end loop;
    perform public.rebuild_group_matches(t.id);
    perform public.rebuild_playoff_bracket(t.id,v_ids[1:v_playoffs]);
    update public.matches set pair_one_id=null,pair_two_id=null,winner_id=null,status='scheduled',completed_at=null
      where tournament_id=t.id;
  end if;
  insert into public.activity_log(tournament_id,entity_type,entity_id,action,changed_by,before_state,after_state)
    values(t.id,'tournament',t.id,'format_changed',auth.uid(),jsonb_build_object('format',t.format),jsonb_build_object('format',p_format));
end; $$;
revoke all on function public.set_tournament_format(uuid,text) from public,anon;
grant execute on function public.set_tournament_format(uuid,text) to authenticated;

-- Allow the new format when a tournament is created. Placement draws with
-- 4, 8, 16 or 32 pairs are built at once in seed order; the organiser can
-- reorder the seeds in the admin before the first match.
do $$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.create_flexible_tournament(text,text,text,timestamptz,text,integer,text,integer,integer)'::regprocedure);
  if strpos(v_def,'if p_format not in (''knockout'', ''group_knockout'') then')=0
    or strpos(v_def,E'  if p_format = ''knockout'' then\n    perform public.rebuild_playoff_bracket(v_tournament_id, v_pair_ids);')=0 then
    raise exception 'Unexpected create_flexible_tournament definition';
  end if;
  v_def := replace(v_def,'if p_format not in (''knockout'', ''group_knockout'') then','if p_format not in (''knockout'', ''group_knockout'', ''placement'') then');
  v_def := replace(v_def,E'  if p_format = ''knockout'' then\n    perform public.rebuild_playoff_bracket(v_tournament_id, v_pair_ids);',
    E'  if p_format = ''placement'' then\n    null;\n  elsif p_format = ''knockout'' then\n    perform public.rebuild_playoff_bracket(v_tournament_id, v_pair_ids);');
  execute v_def;

  v_def := pg_get_functiondef('public.create_tournament_setup(text,text,text,timestamptz,timestamptz,text,text,text,jsonb,jsonb)'::regprocedure);
  if strpos(v_def,'p_format not in (''group_knockout'',''knockout'')')=0
    or strpos(v_def,'  update public.tournaments set ends_at=p_ends_at,status=p_status')=0 then
    raise exception 'Unexpected create_tournament_setup definition';
  end if;
  v_def := replace(v_def,'p_format not in (''group_knockout'',''knockout'')','p_format not in (''group_knockout'',''knockout'',''placement'')');
  v_def := replace(v_def,'  update public.tournaments set ends_at=p_ends_at,status=p_status',
    E'  if p_format=''placement'' and v_count in (4,8,16,32) then perform public.set_placement_draw(v_id,v_ids); end if;\n  update public.tournaments set ends_at=p_ends_at,status=p_status');
  execute v_def;

  -- A pair in a placement draw cannot be removed silently: clear the draw first.
  if to_regprocedure('public.manage_tournament_pair(uuid,uuid,text,text,text,uuid)') is not null then
    v_def := pg_get_functiondef('public.manage_tournament_pair(uuid,uuid,text,text,text,uuid)'::regprocedure);
    if strpos(v_def,'if t.format=''group_knockout'' and exists(select 1 from public.matches')=0 then
      raise exception 'Unexpected manage_tournament_pair definition';
    end if;
    execute replace(v_def,'if t.format=''group_knockout'' and exists(select 1 from public.matches',
      'if t.format in (''group_knockout'',''placement'') and exists(select 1 from public.matches');
  end if;
end; $$;
