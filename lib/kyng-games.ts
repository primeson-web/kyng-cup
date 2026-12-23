export type PlayerLevel = "beginner" | "advanced";
export type GameLevel = PlayerLevel | "all";
export type GameStatus = "open" | "closed" | "completed" | "cancelled";

export type MyLevel = { level: PlayerLevel; apn: number | null; apu_url: string | null; confirmed: boolean };

type GameDetails = { code: string; title: string; sport: string; level: GameLevel; location: string; starts_at: string; status: GameStatus };
export type PublicGame = GameDetails & {
  capacity: number; joined: number; can_join: boolean; can_leave: boolean; my_place: number | null; players: string[] | null;
};
export type MyGameMatch = { id: string; partner: string | null; opponents: string; ours: number[]; theirs: number[]; result: "win" | "loss" | "draw" };
export type MyGame = GameDetails & { waitlisted: boolean; matches: MyGameMatch[] };

export type AdminGame = GameDetails & { id: string; capacity: number; joined: number };
export type RosterPlayer = { id: string; name: string; registered: boolean; level: PlayerLevel | null; confirmed: boolean; apn: number | null; apu_url: string | null };
export type RosterMatch = {
  id: string; side_a_one: string; side_a_two: string | null; side_b_one: string; side_b_two: string | null; side_a_sets: number[]; side_b_sets: number[];
};
export type GameRoster = { players: RosterPlayer[]; matches: RosterMatch[] };

export const levelNames: Record<GameLevel, string> = { beginner: "Beginner", advanced: "Advanced", all: "Beginner + Advanced" };

export function validGameCode(value: string | null): value is string {
  return /^[0-9a-f]{12}$/.test(value ?? "");
}

/** Accepts "6:4 7:5" or "14:10" and returns null for anything unclear. */
export function parseGameScore(value: string): { a: number[]; b: number[] } | null {
  const sets = value.trim().split(/[\s,;]+/).map(set => /^(\d{1,2})[:-](\d{1,2})$/.exec(set));
  if (!sets.length || sets.length > 5 || sets.some(set => !set)) return null;
  return { a: sets.map(set => Number(set![1])), b: sets.map(set => Number(set![2])) };
}

export function gameScore(ours: number[], theirs: number[]) {
  return ours.map((value, index) => `${value}:${theirs[index]}`).join(" · ");
}

/** APN is written with a comma on padel-austria.at. Empty is allowed. */
export function parseApn(value: string): number | null {
  if (!value.trim()) return null;
  const apn = /^\d(?:[.,]\d{1,3})?$/.test(value.trim()) ? Number(value.trim().replace(",", ".")) : NaN;
  if (!(apn >= 1 && apn <= 8)) throw new Error("Укажите APN от 1 до 8, например 2,434.");
  return apn;
}

/** Keeps only the profile address, so copied tracking parameters are dropped. */
export function parseApuUrl(value: string): string | null {
  if (!value.trim()) return null;
  const match = /^(?:https?:\/\/)?(?:www\.)?padel-austria\.at\/players\/([a-z0-9-]{1,100})\/?(?:[?#].*)?$/i.exec(value.trim());
  if (!match) throw new Error("Вставьте ссылку на свой профиль с padel-austria.at.");
  return `https://padel-austria.at/players/${match[1].toLowerCase()}`;
}

export function myGameStats(games: MyGame[]) {
  const results = games.flatMap(game => game.matches.map(match => match.result));
  const count = (result: MyGameMatch["result"]) => results.filter(value => value === result).length;
  return { played: results.length, wins: count("win"), losses: count("loss"), draws: count("draw") };
}

const viennaClock = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Vienna", dateStyle: "short", timeStyle: "short" });
/** The value of a datetime-local input, always in Vienna time. */
export function viennaInput(iso: string) { return viennaClock.format(new Date(iso)).replace(" ", "T"); }
export function viennaInputToIso(value: string) {
  const wanted = Date.parse(`${value}Z`);
  // Two passes settle the offset on days when the clocks change.
  let guess = wanted;
  for (let pass = 0; pass < 2; pass += 1) guess += wanted - Date.parse(`${viennaInput(new Date(guess).toISOString())}Z`);
  return new Date(guess).toISOString();
}

// Google sign-in leaves the page. Remember which game to return to in this tab.
const RETURN_KEY = "kyng-return-game";
export function rememberGame(code: string) { sessionStorage.setItem(RETURN_KEY, JSON.stringify({ code, at: Date.now() })); }
export function takeRememberedGame(): string | null {
  const raw = sessionStorage.getItem(RETURN_KEY);
  sessionStorage.removeItem(RETURN_KEY);
  try {
    const value = JSON.parse(raw || "null");
    return validGameCode(value?.code) && Date.now() - value.at >= 0 && Date.now() - value.at < 900_000 ? value.code : null;
  } catch { return null; }
}

/** Google refuses sign-in inside the Instagram and Facebook browsers. */
export function blocksGoogleSignIn(userAgent: string) { return /Instagram|FBAN|FBAV|FB_IAB/i.test(userAgent); }
