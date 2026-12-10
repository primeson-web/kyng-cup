import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {buildTournamentSetup} from '../lib/tournament-setup.ts';
import {placementInfo, placementStandings, placementPath} from '../lib/placement.ts';

// Real PostgreSQL (PGlite) with the schema-only catalog snapshot plus the new migration.
test('placement format: every pair plays every round and every place 1-16 is decided', async t => {
  const db = new PGlite({extensions: {pgcrypto}});
  const organizer = {id: randomUUID(), email: 'qa-placement@example.invalid'};
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  async function as(user, sql, args = []) {
    await db.exec('begin');
    try {
      await query("select set_config('request.jwt.claim.sub',$1,true)", [user?.id ?? '']);
      await db.exec('set local role authenticated');
      const rows = await query(sql, args); await db.exec('commit'); return rows;
    } catch (e) { await db.exec('rollback'); throw e; }
  }
  const matchesOf = id => query('select * from matches where tournament_id=$1 order by round,position', [id]);
  async function record(match, winnerSide = 1) {
    const winner = winnerSide === 1 ? match.pair_one_id : match.pair_two_id;
    const one = winnerSide === 1 ? [6, 4] : [4, 4, 7], two = winnerSide === 1 ? [3, 2] : [6, 6, 10];
    await as(organizer, 'select public.record_match_result($1,$2,$3,$4)', [match.id, one, two, winner]);
  }
  async function create(slug, format, count) {
    const pairs = Array.from({length: count}, (_, i) => ({name: `QA ${i + 1}`, player_one: `A${i + 1}`, player_two: `B${i + 1}`, group: i % 4 < 2 ? 'A' : 'B'}));
    const payload = buildTournamentSetup({name: `QA ${slug}`, slug, fallbackSlug: 'unused', location: 'QA', date: '2026-12-12', endDate: '2026-12-12', sport: 'padel', status: 'draft', format, pairs, groups: 2, qualifiers: {A: 2, B: 2}});
    return (await as(organizer, 'select public.create_tournament_setup($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as id', Object.values(payload)))[0].id;
  }
  try {
    await db.exec(await readFile(new URL('./fixtures/lifecycle-schema.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261201181000_manage_tournament_pairs.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261210210000_placement_format.sql', import.meta.url), 'utf8'));
    await query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [organizer.id, organizer.email]);
    await query("insert into global_admins(user_id,status) values($1,'approved')", [organizer.id]);

    let id;
    await t.test('creating a 16-pair placement tournament builds 4 rounds of 8 matches in seed order', async () => {
      id = await create('qa-placement', 'placement', 16);
      const games = await matchesOf(id);
      assert.equal(games.length, 32);
      assert.ok(games.every(g => g.bracket_kind === 'placement'));
      const seeds = new Map((await query('select id,seed from pairs where tournament_id=$1', [id])).map(p => [p.id, p.seed]));
      assert.deepEqual(games.filter(g => g.round === 1).map(g => [seeds.get(g.pair_one_id), seeds.get(g.pair_two_id)]),
        [[1, 16], [8, 9], [4, 13], [5, 12], [2, 15], [7, 10], [3, 14], [6, 11]]);
      const byId = new Map(games.map(g => [g.id, g]));
      for (const g of games) {
        const info = placementInfo(16, g.round, g.position);
        if (g.round < 4) {
          assert.equal(byId.get(g.next_match_id).position, info.winnerTo.position, 'winner link matches the client model');
          assert.equal(byId.get(g.loser_next_match_id).position, info.loserTo.position, 'loser link matches the client model');
          assert.equal(g.next_slot, info.winnerTo.slot); assert.equal(g.loser_next_slot, info.loserTo.slot);
        } else assert.equal(g.next_match_id, null);
      }
      const tour = (await query('select bracket_size,participant_count,playoff_participant_count,format from tournaments where id=$1', [id]))[0];
      assert.deepEqual(tour, {bracket_size: 16, participant_count: 16, playoff_participant_count: 16, format: 'placement'});
    });

    await t.test('results move winners up and losers down until every place is decided', async () => {
      for (let round = 1; round <= 4; round++) {
        for (const g of (await matchesOf(id)).filter(g => g.round === round)) {
          assert.ok(g.pair_one_id && g.pair_two_id, `round ${round} match ${g.position} has two pairs`);
          await record(g, g.position % 3 === 0 ? 2 : 1);
        }
      }
      const games = await matchesOf(id);
      const played = new Map();
      for (const g of games) for (const p of [g.pair_one_id, g.pair_two_id]) played.set(p, (played.get(p) ?? 0) + 1);
      assert.equal(played.size, 16); assert.ok([...played.values()].every(n => n === 4), 'each pair plays 4 matches');
      const standings = placementStandings(16, games);
      assert.deepEqual(standings.map(s => s.place), Array.from({length: 16}, (_, i) => i + 1));
      assert.equal(new Set(standings.map(s => s.pairId)).size, 16);
      const champion = games.find(g => g.round === 4 && g.position === 1).winner_id;
      assert.equal(standings[0].pairId, champion);
      const path = placementPath(16, games, champion);
      assert.equal(path.steps.length, 4); assert.deepEqual([path.range.from, path.range.to], [1, 1]);
      assert.equal((await query('select status from tournaments where id=$1', [id]))[0].status, 'draft', 'placement finals do not auto-close the tournament');
    });

    await t.test('a decided match cannot change while the loser match after it is played; resets go back in order', async () => {
      const games = await matchesOf(id);
      const r1 = games.find(g => g.round === 1 && g.position === 1);
      await assert.rejects(as(organizer, 'select public.reset_match_result($1)', [r1.id]), /Reset the following match/);
      const r3 = games.find(g => g.round === 3 && g.position === 1);
      await assert.rejects(as(organizer, 'select public.reset_match_result($1)', [r3.id]), /Reset the following match/);
      for (const final of games.filter(g => g.round === 4 && g.position <= 2)) await as(organizer, 'select public.reset_match_result($1)', [final.id]);
      await as(organizer, 'select public.reset_match_result($1)', [r3.id]);
      const after = await matchesOf(id);
      const f1 = after.find(g => g.round === 4 && g.position === 1), f2 = after.find(g => g.round === 4 && g.position === 2);
      assert.equal(f1.pair_one_id, null, 'winner slot cleared'); assert.equal(f2.pair_one_id, null, 'loser slot cleared');
      await record(after.find(g => g.id === r3.id), 2);
      const again = await matchesOf(id);
      const r3again = again.find(g => g.id === r3.id);
      assert.equal(again.find(g => g.round === 4 && g.position === 1).pair_one_id, r3again.pair_two_id);
      assert.equal(again.find(g => g.round === 4 && g.position === 2).pair_one_id, r3again.pair_one_id);
    });

    await t.test('the draw is locked after the first result and pairs cannot be removed from a draw', async () => {
      const ids = (await query('select id from pairs where tournament_id=$1 order by seed desc', [id])).map(p => p.id);
      await assert.rejects(as(organizer, 'select public.set_placement_draw($1,$2)', [id, ids]), /сбросьте/);
      await assert.rejects(as(organizer, "select public.set_tournament_format($1,'group_knockout')", [id]), /before any match/);
      await assert.rejects(as(organizer, 'select public.clear_placement_draw($1)', [id]), /сбросьте/);
    });

    await t.test('an unplayed group tournament switches to placement and back without touching other tournaments', async () => {
      const other = await create('qa-knockout', 'knockout', 8);
      const otherBefore = await matchesOf(other);
      const groupId = await create('qa-groups', 'group_knockout', 16);
      assert.ok((await query('select count(*)::int n from group_matches where tournament_id=$1', [groupId]))[0].n > 0);
      await as(organizer, "select public.set_tournament_format($1,'placement')", [groupId]);
      assert.equal((await query('select count(*)::int n from group_matches where tournament_id=$1', [groupId]))[0].n, 0);
      assert.equal((await query('select count(*)::int n from tournament_groups where tournament_id=$1', [groupId]))[0].n, 0);
      assert.equal((await matchesOf(groupId)).length, 32);
      const reversed = (await query('select id from pairs where tournament_id=$1 order by seed desc', [groupId])).map(p => p.id);
      await as(organizer, 'select public.set_placement_draw($1,$2)', [groupId, reversed]);
      const first = (await matchesOf(groupId))[0];
      assert.deepEqual([first.pair_one_id, first.pair_two_id], [reversed[0], reversed[15]]);
      await assert.rejects(as(organizer, 'select public.set_placement_draw($1,$2)', [groupId, reversed.slice(0, 8)]), /Every tournament pair/);
      await as(organizer, "select public.set_tournament_format($1,'group_knockout')", [groupId]);
      const groups = await query('select code,qualify_count from tournament_groups where tournament_id=$1 order by code', [groupId]);
      assert.deepEqual(groups.map(g => g.code), ['A', 'B', 'C', 'D']);
      assert.ok((await query('select count(*)::int n from group_matches where tournament_id=$1', [groupId]))[0].n === 24);
      assert.ok((await matchesOf(groupId)).every(g => g.bracket_kind === 'playoffs' && !g.pair_one_id));
      assert.deepEqual(await matchesOf(other), otherBefore, 'other tournaments are untouched');
    });

    await t.test('the existing knockout flow is unchanged', async () => {
      const kid = (await query("select id from tournaments where slug='qa-knockout'"))[0].id;
      for (let round = 1; round <= 3; round++) for (const g of (await matchesOf(kid)).filter(g => g.round === round)) await record(g);
      const games = await matchesOf(kid);
      assert.ok(games.every(g => g.loser_next_match_id === null && g.status === 'completed'));
      assert.equal((await query('select status from tournaments where id=$1', [kid]))[0].status, 'completed');
    });

    await t.test('outsiders cannot build or change a placement draw', async () => {
      const outsider = {id: randomUUID()};
      await query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [outsider.id, 'qa-out@example.invalid']);
      const pid = (await query("select id from tournaments where slug='qa-groups'"))[0].id;
      await assert.rejects(as(outsider, "select public.set_tournament_format($1,'placement')", [pid]), /Organiser access/);
      await assert.rejects(as(outsider, 'select public.clear_placement_draw($1)', [pid]), /Organiser access/);
    });
  } finally { await db.close(); }
});
