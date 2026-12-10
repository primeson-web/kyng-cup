"use client";
import { ReactNode, useMemo, useState } from "react";
import { useAdminUI } from "./admin-ui";
import { supabase } from "@/lib/supabase";
import { seedOrder } from "@/lib/knockout";
import { isPlacementSize, placementInfo, placementRounds, placementSections, placementStandings, placesLabel } from "@/lib/placement";

type Format = "knockout" | "group_knockout" | "placement";
type PairLike = { id: string; name: string; player_one: string; player_two: string; seed: number | null };
type MatchLike = {
  id: string; round: number; position: number; bracket_kind: string;
  pair_one_id: string | null; pair_two_id: string | null; winner_id: string | null;
  status: "scheduled" | "live" | "completed"; pair_one_sets: number[]; pair_two_sets: number[];
};

/** "Round 2 · places 1–8" / "Круг 2 · места 1–8"; the final round names the places it decides. */
export function placementStage(t: (text: string) => string, size: number, round: number, position: number) {
  const info = placementInfo(size, round, position);
  if (round === placementRounds(size)) return info.from === 1 ? t("Final") : `${t("Match for place")} ${info.from}`;
  return `${t("Round")} ${round} · ${t("places")} ${placesLabel(info.from, info.to)}`;
}

export function FormatSwitcher({ tournament, started, onSaved }: {
  tournament: { id: string; format: Format; participant_count: number }; started: boolean; onSaved: () => void;
}) {
  const { t, confirm } = useAdminUI();
  const [format, setFormat] = useState<Format>(tournament.format);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const labels: Record<Format, string> = { group_knockout: "Groups → playoffs", knockout: "Playoffs only", placement: "All places (placement draw)" };
  async function save() {
    if (format === tournament.format) return;
    if (!await confirm({ title: "Change tournament format?", detail: "Unplayed groups, group matches and brackets of this tournament will be rebuilt for the new format. Pairs and registrations stay.", action: "Change format" })) return;
    setSaving(true); setMessage(null);
    const { error } = await supabase.rpc("set_tournament_format", { p_tournament_id: tournament.id, p_format: format });
    setSaving(false);
    if (error) setMessage(error.message);
    else { setMessage("Format changed."); onSaved(); }
  }
  return <section className="admin-settings-card admin-format-card">
    <h3>{t("Tournament format")}</h3>
    <p>{t("Choose the format before the tournament starts. It cannot change after the first match.")}</p>
    <div className="admin-form-grid">
      <label className="admin-field"><span>{t("Format")}</span><select value={format} disabled={saving || started} onChange={event => setFormat(event.target.value as Format)}>
        {(Object.keys(labels) as Format[]).map(value => <option key={value} value={value}>{t(labels[value])}</option>)}
      </select></label>
    </div>
    {format === "placement" && !isPlacementSize(tournament.participant_count) && <p role="status">{t("The placement draw needs 4, 8, 16 or 32 pairs. Now:")} {tournament.participant_count}</p>}
    {message && <p role="status" className="admin-feedback">{t(message)}</p>}
    <div className="admin-action-bar"><button type="button" className="admin-button is-primary" disabled={saving || started || format === tournament.format} onClick={() => void save()}>{t(saving ? "Saving…" : "Change format")}</button></div>
  </section>;
}

function currentSeeds(pairs: PairLike[], matches: MatchLike[]) {
  const size = pairs.length;
  const firstRound = matches.filter(match => match.round === 1);
  if (isPlacementSize(size) && firstRound.length === size / 2) {
    const order = seedOrder(size), ids: (string | null)[] = Array(size).fill(null);
    for (const match of firstRound) {
      ids[order[match.position * 2 - 2] - 1] = match.pair_one_id;
      ids[order[match.position * 2 - 1] - 1] = match.pair_two_id;
    }
    if (ids.every(Boolean) && new Set(ids).size === size) return ids as string[];
  }
  return [...pairs].sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999)).map(pair => pair.id);
}

export default function PlacementManager<M extends MatchLike>({ tournament, pairs, matches, pairMap, canEdit, onSaved, renderMatch }: {
  tournament: { id: string; bracket_size: number };
  pairs: PairLike[]; matches: M[]; pairMap: Map<string, PairLike>; canEdit: boolean;
  onSaved: () => void; renderMatch: (match: M) => ReactNode;
}) {
  const { t, confirm } = useAdminUI();
  const [order, setOrder] = useState(() => currentSeeds(pairs, matches));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const started = matches.some(match => match.status !== "scheduled" || match.winner_id || match.pair_one_sets.length);
  const size = matches.length ? tournament.bracket_size : pairs.length;
  const validSize = isPlacementSize(pairs.length);
  const rounds = matches.length ? placementRounds(size) : 0;
  const standings = useMemo(() => matches.length ? placementStandings(size, matches) : [], [matches, size]);
  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order]; [next[index], next[target]] = [next[target], next[index]]; setOrder(next);
  }
  async function build() {
    if (matches.length && !await confirm({ title: "Rebuild the draw?", detail: "Round 1 is drawn again from this seed order. Later rounds stay empty until results come in.", action: "Build draw" })) return;
    setSaving(true); setMessage(null);
    const { error } = await supabase.rpc("set_placement_draw", { p_tournament_id: tournament.id, p_pair_ids: order });
    setSaving(false);
    if (error) setMessage(error.message); else { setMessage("Draw saved."); onSaved(); }
  }
  async function clear() {
    if (!await confirm({ title: "Remove the draw?", detail: "Remove the unplayed draw to add or remove pairs. Build it again afterwards.", action: "Remove draw" })) return;
    setSaving(true); setMessage(null);
    const { error } = await supabase.rpc("clear_placement_draw", { p_tournament_id: tournament.id });
    setSaving(false);
    if (error) setMessage(error.message); else { setMessage("Draw removed."); onSaved(); }
  }
  return <div className="admin-placement">
    <section className="admin-qualifier-card">
      <h3>{t("Seeding")}</h3>
      <p>{t("1 is the strongest pair (for example by APU rating). Round 1: 1 vs 16, 8 vs 9, 4 vs 13 … Winners play for the upper places, losers for the lower places, so every pair plays every round.")}</p>
      {!validSize && <p role="status">{t("The placement draw needs 4, 8, 16 or 32 pairs. Now:")} {pairs.length}</p>}
      {started && <p role="status">{t("Reset match results before changing the draw.")}</p>}
      <ol className="admin-seed-list">{order.map((id, index) => {
        const pair = pairMap.get(id);
        return <li key={id}><b>{index + 1}</b><span><strong>{pair?.name ?? "—"}</strong><small>{pair ? `${pair.player_one} / ${pair.player_two}` : ""}</small></span>
          <button type="button" className="admin-button" aria-label={`${t("Move up")} · ${pair?.name ?? ""}`} disabled={!canEdit || saving || started || index === 0} onClick={() => move(index, -1)}>↑</button>
          <button type="button" className="admin-button" aria-label={`${t("Move down")} · ${pair?.name ?? ""}`} disabled={!canEdit || saving || started || index === order.length - 1} onClick={() => move(index, 1)}>↓</button>
        </li>;
      })}</ol>
      {message && <p role="status" className="admin-feedback">{t(message)}</p>}
      {canEdit && <div className="admin-action-bar">
        <button type="button" className="admin-save-button" disabled={saving || started || !validSize} onClick={() => void build()}>{t(matches.length ? "Save seeding and rebuild the draw" : "Build the draw")}</button>
        {matches.length > 0 && <button type="button" className="admin-button" disabled={saving || started} onClick={() => void clear()}>{t("Remove draw")}</button>}
      </div>}
    </section>
    {rounds > 0 && Array.from({ length: rounds }, (_, i) => i + 1).map(round => <details className="admin-round-group" open={round === 1 || matches.some(m => m.round === round && m.pair_one_id)} key={round}>
      <summary><h3>{round === rounds ? t("Finals and place matches") : `${t("Round")} ${round}`}</h3><span>{matches.filter(m => m.round === round && m.status === "completed").length}/{size / 2}</span></summary>
      {placementSections(size, round, matches).map(section => <div className="admin-placement-section" key={section.from}>
        <h4>{t("Places")} {placesLabel(section.from, section.to)}</h4>
        <div className="admin-match-grid">{section.matches.map(match => renderMatch(match))}</div>
      </div>)}
    </details>)}
    {standings.length > 0 && <section className="admin-qualifier-card">
      <h3>{t("Final standings")}</h3>
      <ol className="admin-standings">{standings.map(row => <li key={row.place}><b>{row.place}</b><span>{row.pairId ? pairMap.get(row.pairId)?.name : t("To be decided")}</span></li>)}</ol>
    </section>}
  </div>;
}
