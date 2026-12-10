import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = name => readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");
const cup = "e2000000-1000-4000-a000-000000000001";
const qa = "e2000000-1000-4000-a000-000000000002";
const photo = "f2000000-1000-4000-a000-000000000001";

test("an album keeps its photos when detached from its tournament, and new albums need no tournament", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table public.tournaments (
        id uuid primary key, sport text not null, status text not null,
        slug text, name text, location text, starts_at timestamptz, ends_at timestamptz
      );
      alter table public.tournaments enable row level security;
      create policy visible on public.tournaments for select to anon, authenticated using (status <> 'draft');
      grant select on public.tournaments to anon, authenticated;
      create function public.is_global_admin() returns boolean language sql stable
        as $$ select coalesce(current_setting('test.organizer', true) = 'yes', false) $$;
      grant execute on function public.is_global_admin() to authenticated;
      insert into public.tournaments values
        ('${cup}', 'padel', 'completed', 'vienna', 'KYNG CUP Padel | September 26, 2026', 'Padelzone', '2026-09-26', '2026-09-26'),
        ('${qa}', 'padel', 'published', 'kyng-qa-1', 'QA', null, null, null);
    `);
    for (const name of ["20261124100621_tournament_photo_gallery", "20261124143626_publish_gallery_independently",
      "20261124143855_isolate_published_album_projection"]) await db.exec(await migration(name));
    // The parts of the test-visibility migration that touch galleries.
    await db.exec(`
      alter table public.tournaments add column is_test boolean not null default false;
      update public.tournaments set is_test = true where id = '${qa}';
      create schema player_private;
      create function player_private.is_test_tournament(target uuid) returns boolean
      language sql stable security definer set search_path = '' as $$
        select exists (select 1 from public.tournaments where id = target and is_test) $$;
      grant usage on schema player_private to anon, authenticated;
      grant execute on function player_private.is_test_tournament(uuid) to anon, authenticated;
      create policy "Test isolation anon" on public.tournament_galleries as restrictive for select to anon
        using (not player_private.is_test_tournament(tournament_id));
      create policy "Test isolation authenticated" on public.tournament_galleries as restrictive for select to authenticated
        using (not player_private.is_test_tournament(tournament_id) or (select public.is_global_admin()));
      create policy "Test isolation anon" on public.tournament_gallery_photos as restrictive for select to anon
        using (not player_private.is_test_tournament(tournament_id));
      create policy "Test isolation authenticated" on public.tournament_gallery_photos as restrictive for select to authenticated
        using (not player_private.is_test_tournament(tournament_id) or (select public.is_global_admin()));
      insert into tournament_galleries (tournament_id) values ('${cup}');
      insert into tournament_gallery_photos (id, tournament_id, state) values ('${photo}', '${cup}', 'visible');
      update tournament_galleries set cover_photo_id = '${photo}', published_at = now();
    `);
    await db.exec(await migration("20261210230000_standalone_gallery_albums"));

    const cards = async () => (await db.query(
      "select id, slug, name, has_public_bracket, tournament_id from published_tournament_albums order by slug")).rows;

    await db.exec("set role anon");
    assert.deepEqual(await cards(), [{ id: cup, slug: "vienna", name: "KYNG CUP Padel | September 26, 2026", has_public_bracket: true, tournament_id: cup }],
      "The existing album stays linked to its tournament");

    await db.exec("reset role; set role authenticated; set test.organizer = 'yes'");
    await assert.rejects(db.exec("insert into tournament_galleries (slug) values ('no-name')"), { code: "23514" },
      "An album without a tournament needs its own name, address and sport");
    // Detach the existing album: same key, same photos, its own card fields.
    await db.exec(`update tournament_galleries set slug = 'winter-2025', name = 'KYNG CUP Winter 2025', sport = 'padel',
      starts_at = '2025-12-01' where tournament_id = '${cup}'`);
    await db.exec("reset role");
    await db.exec(`update tournament_galleries set linked_tournament_id = null where tournament_id = '${cup}'`);
    await db.exec("set role authenticated");
    const created = (await db.query(`insert into tournament_galleries (linked_tournament_id) values ('${cup}') returning tournament_id`)).rows[0];
    assert.notEqual(created.tournament_id, cup, "The tournament gets a new album with its own key");
    await db.exec(`insert into tournament_galleries (linked_tournament_id) values ('${qa}')`);
    const qaKey = (await db.query(`select tournament_id from tournament_galleries where linked_tournament_id = '${qa}'`)).rows[0].tournament_id;

    await db.exec("reset role; set role anon");
    assert.deepEqual(await cards(), [{ id: cup, slug: "winter-2025", name: "KYNG CUP Winter 2025", has_public_bracket: false, tournament_id: null }]);
    assert.equal((await db.query(`select count(*)::int as n from tournament_gallery_photos where tournament_id = '${cup}'`)).rows[0].n, 1,
      "Photos stay in the detached album");
    assert.equal((await db.query(`select count(*)::int as n from tournament_galleries where tournament_id = '${qaKey}'`)).rows[0].n, 0,
      "Albums of test tournaments stay hidden");
  } finally {
    await db.close();
  }
});
