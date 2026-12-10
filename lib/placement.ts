// "Placement" format: every pair plays every round and all places 1..N are
// decided. In round r the field is split into blocks of S = N / 2^(r-1)
// places; inside a block winners move to the upper half and losers to the
// lower half. The database builds the same structure (set_placement_draw).

export type PlacementMatch = {
  id: string; round: number; position: number;
  pair_one_id: string | null; pair_two_id: string | null;
  winner_id: string | null; status: "scheduled" | "live" | "completed";
};
export type PlacementLink = { round: number; position: number; slot: 1 | 2 };
export type PlacementInfo = {
  round: number; position: number; block: number; index: number;
  /** Places this match still decides between, inclusive. */
  from: number; to: number;
  winnerTo: PlacementLink | null; loserTo: PlacementLink | null;
  /** Final round only: the place the winner / loser gets. */
  placeWinner: number | null; placeLoser: number | null;
};

export const placementSizes = [4, 8, 16, 32] as const;
export const isPlacementSize = (count: number) => (placementSizes as readonly number[]).includes(count);
export const placementRounds = (size: number) => Math.round(Math.log2(size));

export function placementInfo(size: number, round: number, position: number): PlacementInfo {
  const rounds = placementRounds(size);
  const blockSize = size / 2 ** (round - 1), perBlock = blockSize / 2;
  const block = Math.floor((position - 1) / perBlock), index = (position - 1) % perBlock;
  const from = block * blockSize + 1, to = from + blockSize - 1;
  if (round >= rounds) return { round, position, block, index, from, to, winnerTo: null, loserTo: null, placeWinner: from, placeLoser: from + 1 };
  const child = blockSize / 4, slot = (index % 2 + 1) as 1 | 2, offset = Math.floor(index / 2) + 1;
  return {
    round, position, block, index, from, to, placeWinner: null, placeLoser: null,
    winnerTo: { round: round + 1, position: 2 * block * child + offset, slot },
    loserTo: { round: round + 1, position: (2 * block + 1) * child + offset, slot },
  };
}

/** Which earlier match fills a slot: its winner or its loser. */
export function placementFeeder(size: number, round: number, position: number, slot: 1 | 2) {
  if (round <= 1) return null;
  for (let previous = 1; previous <= size / 2; previous++) {
    const info = placementInfo(size, round - 1, previous);
    if (info.winnerTo?.position === position && info.winnerTo.slot === slot) return { round: round - 1, position: previous, kind: "winner" as const };
    if (info.loserTo?.position === position && info.loserTo.slot === slot) return { round: round - 1, position: previous, kind: "loser" as const };
  }
  return null;
}

export const placesLabel = (from: number, to: number) => from === to ? String(from) : `${from}–${to}`;

/** Place sections of one round, e.g. round 2 of 16: 1–8 and 9–16. */
export function placementSections<T extends PlacementMatch>(size: number, round: number, matches: T[]) {
  const blockSize = size / 2 ** (round - 1), perBlock = blockSize / 2;
  const sections: { from: number; to: number; matches: T[] }[] = [];
  for (let block = 0; block < size / blockSize; block++) {
    const from = block * blockSize + 1;
    sections.push({ from, to: from + blockSize - 1, matches: matches.filter(m => m.round === round && Math.floor((m.position - 1) / perBlock) === block).sort((a, b) => a.position - b.position) });
  }
  return sections;
}

const loserOf = (match: PlacementMatch) => match.winner_id ? (match.winner_id === match.pair_one_id ? match.pair_two_id : match.pair_one_id) : null;

/** Places 1..N; a place without a decided final has pairId null. */
export function placementStandings(size: number, matches: PlacementMatch[]) {
  const rounds = placementRounds(size);
  const places: { place: number; pairId: string | null }[] = Array.from({ length: size }, (_, i) => ({ place: i + 1, pairId: null }));
  for (const match of matches) {
    if (match.round !== rounds || match.status !== "completed" || !match.winner_id) continue;
    const info = placementInfo(size, match.round, match.position);
    places[info.placeWinner! - 1].pairId = match.winner_id;
    places[info.placeLoser! - 1].pairId = loserOf(match);
  }
  return places;
}

export type PlacementStep = {
  round: number;
  match: PlacementMatch | null;
  state: "won" | "lost" | "live" | "next" | "waiting";
  from: number; to: number;
  opponentId: string | null;
  /** For a match still to be decided: places after a win and after a loss. */
  ifWin: { from: number; to: number } | null; ifLose: { from: number; to: number } | null;
};

/** One pair's way through the draw, with the places still possible. */
export function placementPath(size: number, matches: PlacementMatch[], pairId: string) {
  const rounds = placementRounds(size);
  const own = matches.filter(m => m.pair_one_id === pairId || m.pair_two_id === pairId).sort((a, b) => a.round - b.round);
  let range = { from: 1, to: size };
  const steps: PlacementStep[] = [];
  for (let round = 1; round <= rounds; round++) {
    const match = own.find(m => m.round === round) ?? null;
    if (!match) {
      steps.push({ round, match: null, state: "waiting", from: range.from, to: range.to, opponentId: null, ifWin: null, ifLose: null });
      continue;
    }
    const info = placementInfo(size, match.round, match.position), half = (info.to - info.from + 1) / 2;
    const upper = { from: info.from, to: info.from + half - 1 }, lower = { from: info.from + half, to: info.to };
    const opponentId = match.pair_one_id === pairId ? match.pair_two_id : match.pair_one_id;
    if (match.status === "completed" && match.winner_id) {
      const won = match.winner_id === pairId;
      steps.push({ round, match, state: won ? "won" : "lost", from: info.from, to: info.to, opponentId, ifWin: null, ifLose: null });
      range = won ? upper : lower;
    } else {
      steps.push({ round, match, state: match.status === "live" ? "live" : "next", from: info.from, to: info.to, opponentId, ifWin: upper, ifLose: lower });
      range = { from: info.from, to: info.to };
    }
  }
  const current = steps.find(step => step.state === "live" || step.state === "next") ?? null;
  return { steps, range, current };
}
