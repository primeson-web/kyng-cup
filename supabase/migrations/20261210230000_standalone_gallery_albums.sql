-- Albums no longer require a tournament.
--
-- tournament_galleries.tournament_id keeps its name but now means "album key":
-- photo rows, storage paths (tournaments/<key>/<photo>/...) and the gallery edge
-- functions all address an album by it. Existing albums keep their key, so no
-- photo or stored file moves. A tournament album is linked through
-- linked_tournament_id; an album without a tournament carries its own card fields.

alter table public.tournament_galleries
  drop constraint tournament_galleries_tournament_id_fkey,
  alter column tournament_id set default gen_random_uuid(),
  add column linked_tournament_id uuid unique references public.tournaments(id) on delete cascade,
  add column slug text unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 80),
  add column name text check (char_length(btrim(name)) between 1 and 120),
  add column sport text check (sport in ('tennis', 'padel')),
  add column location text check (char_length(location) <= 120),
  add column starts_at timestamptz,
  add column ends_at timestamptz;

-- Every existing album stays attached to the tournament it was created for.
update public.tournament_galleries set linked_tournament_id = tournament_id;

alter table public.tournament_galleries
  add constraint gallery_album_identity check (
    linked_tournament_id is not null or (slug is not null and name is not null and sport is not null)
  ),
  add constraint gallery_album_dates check (ends_at is null or starts_at is null or ends_at >= starts_at);

grant insert (tournament_id, linked_tournament_id, slug, name, sport, location, starts_at, ends_at),
  update (slug, name, sport, location, starts_at, ends_at)
  on public.tournament_galleries to authenticated;

-- Test isolation follows the linked tournament, not the album key.
create function gallery_internal.is_test_album(album uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tournament_galleries g
    join public.tournaments t on t.id = g.linked_tournament_id
    where g.tournament_id = album and t.is_test
  )
$$;
revoke all on function gallery_internal.is_test_album(uuid) from public;
grant execute on function gallery_internal.is_test_album(uuid) to anon, authenticated;

alter policy "Test isolation anon" on public.tournament_galleries
  using (not gallery_internal.is_test_album(tournament_id));
alter policy "Test isolation authenticated" on public.tournament_galleries
  using (not gallery_internal.is_test_album(tournament_id) or (select public.is_global_admin()));
alter policy "Test isolation anon" on public.tournament_gallery_photos
  using (not gallery_internal.is_test_album(tournament_id));
alter policy "Test isolation authenticated" on public.tournament_gallery_photos
  using (not gallery_internal.is_test_album(tournament_id) or (select public.is_global_admin()));

-- Public album cards: an album's own fields win, a linked tournament fills the rest.
drop view public.published_tournament_albums;
drop function gallery_internal.published_album_cards();

create function gallery_internal.published_album_cards()
returns table (
  id uuid, slug text, name text, sport text, location text, starts_at timestamptz,
  ends_at timestamptz, has_public_bracket boolean, cover_photo_id uuid, tournament_id uuid
)
language sql stable security definer set search_path = '' as $$
  select g.tournament_id, coalesce(g.slug, t.slug), coalesce(g.name, t.name), coalesce(g.sport, t.sport),
         coalesce(g.location, t.location), coalesce(g.starts_at, t.starts_at), coalesce(g.ends_at, t.ends_at),
         coalesce(t.status <> 'draft', false), g.cover_photo_id, g.linked_tournament_id
  from public.tournament_galleries g
  left join public.tournaments t on t.id = g.linked_tournament_id
  where g.published_at is not null and not coalesce(t.is_test, false);
$$;

revoke all on function gallery_internal.published_album_cards() from public;
grant execute on function gallery_internal.published_album_cards() to anon, authenticated;

create view public.published_tournament_albums
with (security_invoker = true, security_barrier = true) as
select id, slug, name, sport, location, starts_at, ends_at, has_public_bracket, cover_photo_id, tournament_id
from gallery_internal.published_album_cards();

revoke all on public.published_tournament_albums from public, anon, authenticated;
grant select on public.published_tournament_albums to anon, authenticated;
