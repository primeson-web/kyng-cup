"use client";

import "./placement.css";
import { ReactNode, useMemo, useState } from "react";
import type { Language } from "../i18n";
import {
  PlacementMatch, placementFeeder, placementPath, placementRounds, placementSections, placementStandings, placesLabel,
} from "@/lib/placement";

type Pair = { id: string; name: string; player_one: string; player_two: string; seed: number | null };
type Match = PlacementMatch & { pair_one_sets: number[]; pair_two_sets: number[]; court: string | null; scheduled_at: string | null };

const copy = {
  en: { draw: "Draw", places: "Places", round: "Round", finals: "Finals", forPlaces: "Places", myPair: "My pair", pathOf: "Path of pair", fullDraw: "Full draw", otherPair: "Another pair", cancel: "Cancel", pick: "Choose your pair", search: "Find by surname", remembered: "Your choice is saved on this device. The draw opens on your pair until you tap “Full draw”.", seed: "Seed", won: "won", lost: "lost", live: "now playing", next: "next match", waiting: "later", ifWin: "Win", ifLose: "Loss", placesWord: "places", place: "place", possible: "Possible places", court: "Court", awaitingCourt: "waiting for a court", opponent: "Opponent", winnerOf: "Winner of", loserOf: "Loser of", decidedAfter: "Opponent is decided after round", standings: "Final standings", tbd: "to be decided", explain: "Nobody is knocked out: winners play for the upper places, losers for the lower places. Every pair plays every round.", noPairs: "No pair matches this search." },
  uk: { draw: "Сітка", places: "Місця", round: "Коло", finals: "Фінали", forPlaces: "Місця", myPair: "Моя пара", pathOf: "Шлях пари", fullDraw: "Загальна сітка", otherPair: "Інша пара", cancel: "Скасувати", pick: "Оберіть свою пару", search: "Пошук за прізвищем", remembered: "Вибір зберігається на цьому пристрої. Сітка відкриватиметься на вашій парі, доки ви не натиснете «Загальна сітка».", seed: "Посів", won: "перемога", lost: "поразка", live: "грає зараз", next: "наступний матч", waiting: "пізніше", ifWin: "Перемога", ifLose: "Поразка", placesWord: "місця", place: "місце", possible: "Можливі місця", court: "Корт", awaitingCourt: "чекає на корт", opponent: "Суперник", winnerOf: "Переможець", loserOf: "Переможений", decidedAfter: "Суперник визначиться після кола", standings: "Підсумкові місця", tbd: "ще не визначено", explain: "Ніхто не вибуває: переможці грають за верхні місця, переможені за нижні. Кожна пара грає всі кола.", noPairs: "Немає пари з таким прізвищем." },
  de: { draw: "Raster", places: "Platzierung", round: "Runde", finals: "Finalspiele", forPlaces: "Plätze", myPair: "Mein Paar", pathOf: "Weg des Paares", fullDraw: "Ganzes Raster", otherPair: "Anderes Paar", cancel: "Abbrechen", pick: "Wähle dein Paar", search: "Nach Nachnamen suchen", remembered: "Die Auswahl wird auf diesem Gerät gespeichert. Das Raster öffnet sich bei deinem Paar, bis du „Ganzes Raster“ tippst.", seed: "Setzung", won: "gewonnen", lost: "verloren", live: "spielt jetzt", next: "nächstes Spiel", waiting: "später", ifWin: "Sieg", ifLose: "Niederlage", placesWord: "Plätze", place: "Platz", possible: "Mögliche Plätze", court: "Court", awaitingCourt: "wartet auf einen Court", opponent: "Gegner", winnerOf: "Sieger aus", loserOf: "Verlierer aus", decidedAfter: "Gegner steht nach Runde fest", standings: "Endstand", tbd: "noch offen", explain: "Niemand scheidet aus: Sieger spielen um die oberen, Verlierer um die unteren Plätze. Jedes Paar spielt jede Runde.", noPairs: "Kein Paar mit diesem Namen." },
  ru: { draw: "Сетка", places: "Места", round: "Круг", finals: "Финалы", forPlaces: "Места", myPair: "Моя пара", pathOf: "Путь пары", fullDraw: "Общая сетка", otherPair: "Другая пара", cancel: "Отмена", pick: "Выберите свою пару", search: "Найти по фамилии", remembered: "Выбор запоминается на этом телефоне. Сетка будет открываться на вашей паре, пока вы не нажмёте «Общая сетка».", seed: "Посев", won: "победа", lost: "поражение", live: "играют сейчас", next: "следующий матч", waiting: "позже", ifWin: "Победа", ifLose: "Поражение", placesWord: "места", place: "место", possible: "Возможные места", court: "Корт", awaitingCourt: "ждёт корт", opponent: "Соперник", winnerOf: "Победитель матча", loserOf: "Проигравший матча", decidedAfter: "Соперник определится после круга", standings: "Итоговые места", tbd: "ещё не определено", explain: "Никто не вылетает: победители играют за верхние места, проигравшие за нижние. Каждая пара играет все круги.", noPairs: "Нет пары с такой фамилией." },
} as const;

const storageKey = (tournamentId: string) => `kyng-cup:placement-pair:${tournamentId}`;

export default function PlacementView<M extends Match>({ tournamentId, size, pairs, matches, pairMap, language, renderMatch }: {
  tournamentId: string; size: number; pairs: Pair[]; matches: M[]; pairMap: Map<string, Pair>; language: Language;
  renderMatch: (match: M) => ReactNode;
}) {
  const text = copy[language];
  const rounds = placementRounds(size);
  const [tab, setTab] = useState<"draw" | "places">("draw");
  // The saved pair opens the path view. The view mounts after the draw has loaded.
  const [saved] = useState(() => {
    try {
      const id = typeof window === "undefined" ? null : window.localStorage.getItem(storageKey(tournamentId));
      return id && pairs.some(pair => pair.id === id) ? id : null;
    } catch { return null; }
  });
  const [mode, setMode] = useState<"all" | "pick" | "path">(saved ? "path" : "all");
  const [pairId, setPairId] = useState<string | null>(saved);
  const [round, setRound] = useState<number | null>(null);
  const [search, setSearch] = useState("");

  function choose(id: string) {
    setPairId(id); setMode("path"); setTab("draw");
    try { window.localStorage.setItem(storageKey(tournamentId), id); } catch { /* storage unavailable */ }
  }
  function showAll() {
    setMode("all"); setPairId(null);
    try { window.localStorage.removeItem(storageKey(tournamentId)); } catch { /* storage unavailable */ }
  }

  // The first round that still has unfinished matches is the one shown by default.
  const liveRound = useMemo(() => {
    for (let r = 1; r <= rounds; r++) if (matches.some(m => m.round === r && m.status !== "completed")) return r;
    return rounds;
  }, [matches, rounds]);
  const activeRound = round ?? liveRound;
  const name = (id: string | null) => id ? pairMap.get(id)?.name ?? "—" : "—";
  const matchAt = (r: number, p: number): M | undefined => matches.find(m => m.round === r && m.position === p);
  function slotSource(match: Match, slot: 1 | 2) {
    const feeder = placementFeeder(size, match.round, match.position, slot);
    if (!feeder) return text.tbd;
    const source = matchAt(feeder.round, feeder.position);
    const label = source?.pair_one_id && source.pair_two_id ? `${name(source.pair_one_id)} / ${name(source.pair_two_id)}` : `${text.round} ${feeder.round} · ${feeder.position}`;
    return `${feeder.kind === "winner" ? text.winnerOf : text.loserOf} ${label}`;
  }

  const path = pairId ? placementPath(size, matches, pairId) : null;
  const pair = pairId ? pairMap.get(pairId) : undefined;
  const standings = placementStandings(size, matches);
  const query = search.trim().toLowerCase();
  const found = pairs.filter(item => !query || `${item.name} ${item.player_one} ${item.player_two}`.toLowerCase().includes(query));

  return <section className="placement-stage">
    <div className="placement-toolbar">
      <nav className="stage-tabs" aria-label={text.draw}>
        <button type="button" className={tab === "draw" ? "is-active" : ""} onClick={() => setTab("draw")}>{text.draw}</button>
        <button type="button" className={tab === "places" ? "is-active" : ""} onClick={() => setTab("places")}>{text.places}</button>
      </nav>
      {(mode === "all" || (mode === "path" && tab === "places")) && <button type="button" className="placement-my-pair" onClick={() => { if (pairId) { setMode("path"); setTab("draw"); } else setMode("pick"); }}>{pairId ? `${text.pathOf} · ${pair?.name ?? ""}` : text.myPair}</button>}
    </div>

    {mode === "pick" && <div className="placement-picker">
      <div className="placement-picker-head"><h2>{text.pick}</h2><button type="button" onClick={() => setMode(pairId ? "path" : "all")}>{text.cancel}</button></div>
      <label><span>{text.search}</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} autoComplete="off" /></label>
      <div className="placement-pair-grid">{found.map(item => <button type="button" key={item.id} className={item.id === pairId ? "is-active" : ""} onClick={() => choose(item.id)}>
        <small>{text.seed} {item.seed ?? "—"}</small><strong>{item.name}</strong><span>{item.player_one} / {item.player_two}</span>
      </button>)}</div>
      {!found.length && <p>{text.noPairs}</p>}
      <p className="placement-note">{text.remembered}</p>
    </div>}

    {mode === "path" && path && tab === "draw" && <div className="placement-path">
      <header className="placement-path-card">
        <small>{text.pathOf} · {text.seed} {pair?.seed ?? "—"}</small>
        <h2>{pair?.name}</h2>
        <span>{pair?.player_one} / {pair?.player_two}</span>
        <p>{text.possible}: <b>{placesLabel(path.range.from, path.range.to)}</b></p>
        <div><button type="button" className="is-primary" onClick={showAll}>{text.fullDraw}</button><button type="button" onClick={() => setMode("pick")}>{text.otherPair}</button></div>
      </header>
      <ol className="placement-timeline">{path.steps.map(step => {
        const match = step.match as M | null;
        const sets = match ? (match.pair_one_id === pairId ? [match.pair_one_sets, match.pair_two_sets] : [match.pair_two_sets, match.pair_one_sets]) : null;
        const score = sets && sets[0].length ? sets[0].map((value, i) => `${value}:${sets[1][i] ?? "–"}`).join(" ") : "";
        const opponentSlot: 1 | 2 = match && match.pair_one_id === pairId ? 2 : 1;
        const opponent = match ? (step.opponentId ? name(step.opponentId) : slotSource(match, opponentSlot)) : `${text.decidedAfter} ${step.round - 1}`;
        const stateLabel = { won: text.won, lost: text.lost, live: text.live, next: text.next, waiting: text.waiting }[step.state];
        return <li key={step.round} className={`is-${step.state}`}>
          <div className="placement-step-head"><span>{step.round === rounds ? text.finals : `${text.round} ${step.round}`} · {text.forPlaces} {placesLabel(step.from, step.to)}</span><b>{stateLabel}</b></div>
          <div className="placement-step-card">
            <strong>{match ? `${text.opponent}: ${opponent}` : opponent}</strong>
            {match && <small>{score || (match.court ? `${text.court} ${match.court}` : match.status === "scheduled" && step.opponentId ? text.awaitingCourt : "")}{score && match.court ? ` · ${text.court} ${match.court}` : ""}</small>}
            {step.ifWin && step.ifLose && step.round < rounds && <div className="placement-fork">
              <span><b>{text.ifWin}</b>{text.forPlaces} {placesLabel(step.ifWin.from, step.ifWin.to)}</span>
              <span><b>{text.ifLose}</b>{text.forPlaces} {placesLabel(step.ifLose.from, step.ifLose.to)}</span>
            </div>}
            {step.ifWin && step.ifLose && step.round === rounds && <div className="placement-fork">
              <span><b>{text.ifWin}</b>{step.ifWin.from} {text.place}</span>
              <span><b>{text.ifLose}</b>{step.ifLose.from} {text.place}</span>
            </div>}
          </div>
        </li>;
      })}</ol>
    </div>}

    {mode === "all" && tab === "draw" && <div className="placement-all">
      <nav className="placement-round-tabs" aria-label={text.round}>{Array.from({ length: rounds }, (_, i) => i + 1).map(r =>
        <button type="button" key={r} className={r === activeRound ? "is-active" : ""} aria-pressed={r === activeRound} onClick={() => setRound(r)}>{r === rounds ? text.finals : `${text.round} ${r}`}</button>)}</nav>
      <div className="placement-sections">{placementSections(size, activeRound, matches).map(section => <section key={section.from}>
        <h3>{text.forPlaces} {placesLabel(section.from, section.to)}</h3>
        <div className="placement-match-grid">{section.matches.map(match => <div key={match.id} className={pairId && (match.pair_one_id === pairId || match.pair_two_id === pairId) ? "is-mine" : ""}>
          {renderMatch(match)}
          {(!match.pair_one_id || !match.pair_two_id) && <small className="placement-source">{!match.pair_one_id && <span>{slotSource(match, 1)}</span>}{!match.pair_two_id && <span>{slotSource(match, 2)}</span>}</small>}
        </div>)}</div>
      </section>)}</div>
      <p className="placement-note">{text.explain}</p>
    </div>}

    {mode !== "pick" && tab === "places" && <div className="placement-standings">
      <h2>{text.standings}</h2>
      <ol>{standings.map(row => { const item = row.pairId ? pairMap.get(row.pairId) : undefined; return <li key={row.place} className={`${row.place <= 3 ? "is-podium" : ""}${row.pairId ? "" : " is-open"}${row.pairId && row.pairId === pairId ? " is-mine" : ""}`}>
        <b>{row.place}</b><span><strong>{item?.name ?? text.tbd}</strong>{item && <small>{item.player_one} / {item.player_two}</small>}</span>
      </li>; })}</ol>
      <p className="placement-note">{text.explain}</p>
    </div>}
  </section>;
}
