import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const id = n => `10000000-0000-4000-8000-00000000000${n}`;
const [admin, anna, ben, clara, dan, unverified] = [1, 2, 3, 4, 5, 6].map(id);
const db = new PGlite();
const rpc = async (name, ...args) => (await db.query(`select public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) as value`, args)).rows[0].value;
async function as(user, role = "authenticated") {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false); set role ${role};`);
}
const denied = { code: "42501" };
const invalid = { code: "23514" };
let game, code, players;
const soon = new Date(Date.now() + 86_400_000).toISOString();
const newGame = (extra = {}) => { const g = { id: null, title: " Tuesday Mix ", sport: "padel", level: "advanced", location: "The Dome", starts: soon, capacity: 4, status: "open", ...extra }; return rpc("save_game", g.id, g.title, g.sport, g.level, g.location, g.starts, g.capacity, g.status); };

before(async () => {
  await db.exec(await readFile(new URL("fixtures/player-history-schema.sql", import.meta.url), "utf8"));
  await db.exec(`
    create or replace function player_private.is_verified_user() returns boolean language sql stable security definer set search_path = '' as $$
      select exists (select 1 from auth.users where id = (select auth.uid()) and email_confirmed_at is not null) $$;
    create or replace function public.is_global_admin() returns boolean language sql stable security definer set search_path = '' as $$
      select exists (select 1 from public.global_admins where user_id = (select auth.uid()) and status = 'approved') $$;
    create table if not exists public.player_profiles (auth_user_id uuid primary key, display_name text not null);
    insert into auth.users(id, email_confirmed_at) values ${[admin, anna, ben, clara, dan].map(u => `('${u}', now())`).join(",")}, ('${unverified}', null);
    insert into public.global_admins(user_id, status) values ('${admin}', 'approved');
    insert into public.player_profiles values ('${anna}', 'Anna Maria Berger'), ('${ben}', 'Ben'), ('${clara}', 'Clara Novak'), ('${dan}', 'Dan Weiss');
  `);
  await db.exec(await readFile(new URL("../supabase/migrations/20261223170000_kyng_games_and_levels.sql", import.meta.url), "utf8"));
});
after(() => db.close());

test("only organisers create games, and tables are closed to the browser", async () => {
  await as(anna);
  await assert.rejects(newGame(), denied);
  await assert.rejects(rpc("list_games"), denied);
  await assert.rejects(db.query("select * from player_private.games"), denied);
  await assert.rejects(db.query("select * from player_private.player_levels"), denied);
  await as(null, "anon");
  for (const call of ["list_games()", "get_my_games()", "join_game('x')", "get_my_level()"]) await assert.rejects(db.query(`select public.${call}`), denied, call);
  await as(admin);
  game = await newGame();
  const [listed] = await rpc("list_games");
  assert.equal(listed.title, "Tuesday Mix");
  assert.equal(listed.created_by, undefined);
  code = listed.code;
  assert.match(code, /^[0-9a-f]{12}$/);
  await assert.rejects(newGame({ level: "pro" }), invalid);
});

test("joining by link fills places in order and then the waiting list", async () => {
  await as(null, "anon");
  const preview = await rpc("get_game", code);
  assert.equal(preview.joined, 0);
  assert.equal(preview.players, null);
  assert.equal(await rpc("get_game", "missing"), null);
  await as(unverified);
  await assert.rejects(rpc("join_game", code), denied);
  await as(admin);
  await assert.rejects(rpc("join_game", code), invalid, "a player profile is required");
  await newGame({ id: game, capacity: 2 });
  for (const [index, user] of [anna, ben, clara].entries()) { await as(user); assert.equal((await rpc("join_game", code)).my_place, index + 1); }
  assert.equal((await rpc("join_game", code)).joined, 3, "a second tap does not add the player twice");
  assert.equal((await rpc("get_my_games"))[0].waitlisted, true);
  assert.deepEqual((await rpc("get_game", code)).players, ["Anna B.", "Ben", "Clara N."]);
  await as(null, "anon");
  const open = await rpc("get_game", code);
  assert.equal(open.joined, 3);
  assert.equal(open.players, null, "names stay hidden without an account");
  await as(ben); await rpc("leave_game", code);
  await as(clara);
  assert.equal((await rpc("get_my_games"))[0].waitlisted, false, "the next player moves up");
  await as(admin); await newGame({ id: game, capacity: 4 });
  await as(ben); await rpc("join_game", code);
  await as(dan); await rpc("join_game", code);
});

test("a recorded score reaches each player from their own side", async () => {
  await as(admin);
  await rpc("add_game_guest", game, " Guest Gast ");
  const roster = await rpc("get_game_roster", game);
  players = Object.fromEntries(roster.players.map(p => [p.name.split(" ")[0], p]));
  assert.equal(players.Guest.registered, false);
  const [a, b, c, d, g] = ["Anna", "Ben", "Clara", "Dan", "Guest"].map(name => players[name].id);
  await rpc("add_game_match", game, [a, b], [c, d], [6, 7], [4, 5]);
  await rpc("add_game_match", game, [c, a], [g, b], [10], [14]);
  await rpc("add_game_match", game, [d, a], [c, b], [12], [12]);
  await assert.rejects(rpc("add_game_match", game, [a, a], [c, d], [6], [4]), invalid);
  await assert.rejects(rpc("add_game_match", game, [a, b], [c, a], [6], [4]), invalid);
  await assert.rejects(rpc("add_game_match", game, [a, b], [c], [6], [4]), invalid);
  await assert.rejects(rpc("add_game_match", game, [a, b], [c, d], [6, 6], [4]), invalid);
  await assert.rejects(rpc("add_game_match", game, [a, b], [c, d], [], []), invalid);
  const other = await newGame({ title: "Other" });
  await assert.rejects(rpc("add_game_match", other, [a, b], [c, d], [6], [4]), { code: "23503" });
  await assert.rejects(rpc("remove_game_player", a), { code: "23503" }, "results keep their players");
  await as(anna);
  await assert.rejects(rpc("add_game_match", game, [a, b], [c, d], [6], [0]), denied);
  let [mine] = await rpc("get_my_games");
  assert.deepEqual(mine.matches.map(match => ({ partner: match.partner, opponents: match.opponents, ours: match.ours, theirs: match.theirs, result: match.result })), [
    { partner: "Ben", opponents: "Clara N. / Dan W.", ours: [6, 7], theirs: [4, 5], result: "win" },
    { partner: "Clara N.", opponents: "Guest G. / Ben", ours: [10], theirs: [14], result: "loss" },
    { partner: "Dan W.", opponents: "Clara N. / Ben", ours: [12], theirs: [12], result: "draw" },
  ]);
  await as(clara);
  [mine] = await rpc("get_my_games");
  assert.deepEqual(mine.matches.map(m => [m.partner, m.result]), [["Dan W.", "loss"], ["Anna B.", "loss"], ["Ben", "draw"]]);
  await as(admin);
  const matches = (await rpc("get_game_roster", game)).matches;
  await rpc("delete_game_match", matches[2].id);
  assert.equal((await rpc("get_game_roster", game)).matches.length, 2);
});

test("singles need no partner", async () => {
  await as(admin);
  const single = await newGame({ title: "Singles", sport: "tennis", capacity: 2 });
  const { code: link } = (await rpc("list_games")).find(item => item.id === single);
  await as(anna); await rpc("join_game", link);
  await as(ben); await rpc("join_game", link);
  await as(admin);
  const [a, b] = (await rpc("get_game_roster", single)).players.map(p => p.id);
  await rpc("add_game_match", single, [a], [b], [6, 3, 10], [4, 6, 8]);
  await as(ben);
  const played = (await rpc("get_my_games")).find(item => item.title === "Singles").matches[0];
  assert.equal(played.partner, null);
  assert.equal(played.opponents, "Anna B.");
  assert.equal(played.result, "loss");
});

test("closed and started games accept no changes from players", async () => {
  await as(admin);
  await newGame({ id: game, status: "closed" });
  await as(ben);
  await assert.rejects(rpc("leave_game", code), invalid);
  await as(admin);
  await newGame({ id: game, starts: new Date(Date.now() - 3_600_000).toISOString() });
  await as(ben);
  await assert.rejects(rpc("leave_game", code), invalid, "no leaving after the start");
  assert.equal((await rpc("join_game", code)).can_join, true, "late arrivals can still join at the courts");
  await as(admin);
  await newGame({ id: game, starts: new Date(Date.now() - 4 * 3_600_000).toISOString() });
  await as(ben);
  await assert.rejects(rpc("join_game", code), invalid);
});

test("a level is self-declared until an organiser confirms it", async () => {
  await as(anna);
  assert.equal(await rpc("get_my_level"), null);
  const url = "https://padel-austria.at/players/berger-anna";
  assert.deepEqual(await rpc("save_my_level", "beginner", 2.434, url), { level: "beginner", apn: 2.434, apu_url: url, confirmed: false });
  await assert.rejects(rpc("save_my_level", "pro", null, null), invalid);
  await assert.rejects(rpc("save_my_level", "beginner", 9, null), invalid);
  await assert.rejects(rpc("save_my_level", "beginner", null, "https://evil.example/players/a"), invalid);
  await assert.rejects(rpc("confirm_player_level", players.Anna.id, "advanced"), denied);
  await as(admin);
  await rpc("confirm_player_level", players.Anna.id, "advanced");
  await assert.rejects(rpc("confirm_player_level", players.Guest.id, "advanced"), invalid);
  await as(anna);
  assert.deepEqual(await rpc("get_my_level"), { level: "advanced", apn: 2.434, apu_url: url, confirmed: true });
  assert.equal((await rpc("save_my_level", "advanced", 3.1, url)).confirmed, true, "APN edits keep the confirmation");
  assert.equal((await rpc("save_my_level", "beginner", 3.1, url)).confirmed, false);
  await as(ben);
  assert.equal(await rpc("get_my_level"), null, "levels are private to their owner");
});
