import assert from "node:assert/strict";
import { test } from "node:test";
import { blocksGoogleSignIn, myGameStats, parseApn, parseApuUrl, parseGameScore, rememberGame, takeRememberedGame, validGameCode, viennaInput, viennaInputToIso } from "../lib/kyng-games.ts";

test("scores accept sets and points and reject anything unclear", () => {
  assert.deepEqual(parseGameScore(" 6:4  7-5 "), { a: [6, 7], b: [4, 5] });
  assert.deepEqual(parseGameScore("14:10"), { a: [14], b: [10] });
  assert.deepEqual(parseGameScore("6:4, 3:6, 10:8"), { a: [6, 3, 10], b: [4, 6, 8] });
  for (const value of ["", "6", "6:4 7", "100:2", "a:b", "6:4 6:4 6:4 6:4 6:4 6:4"]) assert.equal(parseGameScore(value), null, value);
});

test("APN and APU links are checked before saving", () => {
  assert.equal(parseApn("2,434"), 2.434);
  assert.equal(parseApn(" 3.1 "), 3.1);
  assert.equal(parseApn(""), null);
  for (const value of ["0,9", "8,1", "abc", "2,4345"]) assert.throws(() => parseApn(value), value);
  assert.equal(parseApuUrl("www.padel-austria.at/players/Berger-Anna/?a=1"), "https://padel-austria.at/players/berger-anna");
  assert.equal(parseApuUrl(" "), null);
  for (const value of ["https://padel-austria.at/rankings", "https://evil.example/padel-austria.at/players/a", "javascript:alert(1)"]) assert.throws(() => parseApuUrl(value), value);
});

test("times entered by the organiser are Vienna times in winter, summer and on clock-change days", () => {
  assert.equal(viennaInputToIso("2027-01-12T19:00"), "2027-01-12T18:00:00.000Z");
  assert.equal(viennaInputToIso("2027-07-12T19:00"), "2027-07-12T17:00:00.000Z");
  assert.equal(viennaInputToIso("2027-03-28T10:00"), "2027-03-28T08:00:00.000Z");
  assert.equal(viennaInputToIso("2027-10-31T10:00"), "2027-10-31T09:00:00.000Z");
  assert.equal(viennaInput("2027-07-12T17:00:00.000Z"), "2027-07-12T19:00");
});

test("the game to return to survives sign-in once and expires", () => {
  const values = new Map();
  globalThis.sessionStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  const code = "0123456789ab";
  rememberGame(code);
  assert.equal(takeRememberedGame(), code);
  assert.equal(takeRememberedGame(), null);
  values.set("kyng-return-game", JSON.stringify({ code, at: Date.now() - 1_000_000 }));
  assert.equal(takeRememberedGame(), null);
  values.set("kyng-return-game", JSON.stringify({ code: "//evil.example", at: Date.now() }));
  assert.equal(takeRememberedGame(), null);
  assert.equal(validGameCode("../x"), false);
  delete globalThis.sessionStorage;
});

test("in-app browsers that block Google sign-in are recognised", () => {
  assert.equal(blocksGoogleSignIn("Mozilla/5.0 (iPhone) Instagram 350.0"), true);
  assert.equal(blocksGoogleSignIn("Mozilla/5.0 (iPhone) Version/18.0 Safari/604.1"), false);
});

test("wins, losses and draws add up across games", () => {
  const game = (...results) => ({ matches: results.map(result => ({ result })) });
  assert.deepEqual(myGameStats([game("win", "loss"), game("win", "draw"), game()]), { played: 4, wins: 2, losses: 1, draws: 1 });
});
