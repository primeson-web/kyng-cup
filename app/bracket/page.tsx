"use client";

import "./match-status.css";
import "./mobile.css";
import { usePathname } from "next/navigation";
import { siteBasePath } from "@/lib/player-account";
import { knockoutPlan } from "@/lib/knockout";
import KnockoutBoard from "../knockout-board";
import { galleryAlbumHref, hasPublicAlbum } from "../gallery/public-gallery";
import { PreviewToggle, previewLabels, useAdminPreview } from "../admin-preview";
import TournamentPicker from "./tournament-picker";
import PlacementView from "./placement-view";
import { WinnerCelebration, replayLabel } from "./winner-celebration";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { visibleSportItems } from "@/lib/sports";
import { supabase } from "@/lib/supabase";
import { bracketTournamentLists } from "@/lib/tournament-schedule";
import { Language, useLanguage } from "../i18n";
import { calculateStandings, GroupMatch, GroupMember, TournamentGroup } from "../group-stage";

type Sport = "tennis" | "padel";

type Tournament = {
  is_test?: boolean;
  id: string;
  slug: string;
  name: string;
  sport: Sport;
  location: string | null;
  starts_at: string | null;
  ends_at: string | null;
  bracket_size: number;
  format: "knockout" | "group_knockout" | "placement";
  participant_count: number;
  status: "published" | "live" | "completed";
};

type Pair = { id: string; name: string; player_one: string; player_two: string; seed: number | null; country_code: string | null };
type Match = { next_match_id: string | null; next_slot: number | null; bracket_kind: "playoffs" | "basement" | "placement"; id: string; round: number; position: number; pair_one_id: string | null; pair_two_id: string | null; pair_one_sets: number[]; pair_two_sets: number[]; awarded_sets?: number[]; winner_id: string | null; status: "scheduled" | "live" | "completed"; court: string | null; scheduled_at: string | null };

const bracketCopy = {
  en: { group: "Group", pair: "Pair", headingA: "Tournament", headingB: "bracket", groups: "Group stage", playoffs: "Playoffs", qualified: "Qualifies", played: "P", won: "W", lost: "L", sets: "Sets", games: "Games", points: "Pts", decided: "To be decided", previousWinner: "Winner of previous match", scheduleTba: "Schedule TBA", courtWord: "Court", courtTba: "Court TBA", finished: "Match finished", live: "Match in progress", scheduled: "Scheduled", locationTba: "Location TBA", pairs: "doubles pairs", previous: "Previous", next: "Next", noBracket: "No published tournament bracket is available yet.", loadError: "The latest match data could not be loaded." },
  uk: { group: "Група", pair: "Пара", headingA: "Турнірна", headingB: "сітка", groups: "Груповий етап", playoffs: "Плей-оф", qualified: "Виходить", played: "І", won: "В", lost: "П", sets: "Сети", games: "Гейми", points: "Очки", decided: "Ще не визначено", previousWinner: "Переможець попереднього матчу", scheduleTba: "Розклад уточнюється", courtWord: "Корт", courtTba: "Корт уточнюється", finished: "Матч закінчився", live: "Матч у прямому ефірі", scheduled: "Заплановано", locationTba: "Локація уточнюється", pairs: "пар", previous: "Назад", next: "Далі", noBracket: "Опублікованої турнірної сітки поки немає.", loadError: "Не вдалося завантажити актуальні дані матчів." },
  de: { group: "Gruppe", pair: "Paar", headingA: "Turnier-", headingB: "baum", groups: "Gruppenphase", playoffs: "K.-o.-Runde", qualified: "Qualifiziert", played: "Sp", won: "S", lost: "N", sets: "Sätze", games: "Spiele", points: "Pkt", decided: "Noch offen", previousWinner: "Sieger des vorherigen Matches", scheduleTba: "Zeitplan folgt", courtWord: "Court", courtTba: "Court folgt", finished: "Spiel beendet", live: "Spiel läuft", scheduled: "Geplant", locationTba: "Ort folgt", pairs: "Doppelpaare", previous: "Zurück", next: "Weiter", noBracket: "Noch kein veröffentlichter Turnierbaum verfügbar.", loadError: "Die aktuellen Matchdaten konnten nicht geladen werden." },
  ru: { group: "Группа", pair: "Пара", headingA: "Турнирная", headingB: "сетка", groups: "Групповой этап", playoffs: "Плей-офф", qualified: "Выходит", played: "И", won: "В", lost: "П", sets: "Сеты", games: "Геймы", points: "Очки", decided: "Ещё не определено", previousWinner: "Победитель предыдущего матча", scheduleTba: "Расписание уточняется", courtWord: "Корт", courtTba: "Корт уточняется", finished: "Матч завершён", live: "Матч в эфире", scheduled: "Запланирован", locationTba: "Локация уточняется", pairs: "пар", previous: "Назад", next: "Далее", noBracket: "Опубликованной турнирной сетки пока нет.", loadError: "Не удалось загрузить актуальные данные матчей." },
} as const;

const basementCopy = {
  en: { tab: "Basement King", title: "The Basement King", intro: "Pairs that do not advance from their group continue in a separate consolation bracket.", waiting: "The organiser will confirm the pairs for this draw.", players: "Future bracket participants", round: "Consolation round" },
  uk: { tab: "Король підвалу", title: "Король підвалу", intro: "Пари, які не вийшли з групи, продовжують грати в окремій втішній сітці.", waiting: "Організатор підтвердить пари для цієї сітки.", players: "Майбутні учасники сітки", round: "Втішний раунд" },
  de: { tab: "König des Kellers", title: "König des Kellers", intro: "Paare, die ihre Gruppe nicht überstehen, spielen in einem eigenen Trostturnier weiter.", waiting: "Die Turnierleitung bestätigt die Paare für diese Runde.", players: "Künftige Teilnehmer", round: "Trostrunde" },
  ru: { tab: "Король подвала", title: "Король подвала", intro: "Пары, которые не вышли из группы, продолжают играть в отдельной утешительной сетке.", waiting: "Организатор подтвердит пары для этой сетки.", players: "Будущие участники сетки", round: "Утешительный раунд" },
} as const;

function getRounds(size: number, language: Language) {
  const labelsByLanguage: Record<Language, Record<number, string[]>> = {
    en: {
    2: ["Final"],
    4: ["Semifinal", "Final"],
    8: ["Quarterfinal", "Semifinal", "Final"],
    16: ["Round of 16", "Quarterfinal", "Semifinal", "Final"],
    32: ["Round of 32", "Round of 16", "Quarterfinal", "Semifinal", "Final"],
    64: ["Round of 64", "Round of 32", "Round of 16", "Quarterfinal", "Semifinal", "Final"],
    },
    uk: { 2: ["Фінал"], 4: ["Півфінал", "Фінал"], 8: ["Чвертьфінал", "Півфінал", "Фінал"], 16: ["1/8 фіналу", "Чвертьфінал", "Півфінал", "Фінал"], 32: ["1/16 фіналу", "1/8 фіналу", "Чвертьфінал", "Півфінал", "Фінал"], 64: ["1/32 фіналу", "1/16 фіналу", "1/8 фіналу", "Чвертьфінал", "Півфінал", "Фінал"] },
    de: { 2: ["Finale"], 4: ["Halbfinale", "Finale"], 8: ["Viertelfinale", "Halbfinale", "Finale"], 16: ["Achtelfinale", "Viertelfinale", "Halbfinale", "Finale"], 32: ["Sechzehntelfinale", "Achtelfinale", "Viertelfinale", "Halbfinale", "Finale"], 64: ["Runde der 64", "Sechzehntelfinale", "Achtelfinale", "Viertelfinale", "Halbfinale", "Finale"] },
    ru: { 2: ["Финал"], 4: ["Полуфинал", "Финал"], 8: ["Четвертьфинал", "Полуфинал", "Финал"], 16: ["1/8 финала", "Четвертьфинал", "Полуфинал", "Финал"], 32: ["1/16 финала", "1/8 финала", "Четвертьфинал", "Полуфинал", "Финал"], 64: ["1/32 финала", "1/16 финала", "1/8 финала", "Четвертьфинал", "Полуфинал", "Финал"] },
  };
  const labels = labelsByLanguage[language];
  return (labels[size] ?? labels[16]).map((label, index) => ({ number: index + 1, label }));
}

function PairRow({ pair, scores, winner, language }: { pair?: Pair; scores: number[]; winner: boolean; language: Language }) {
  const text = bracketCopy[language];
  return <div className={`bracket-pair${winner ? " is-winner" : ""}${!pair ? " is-pending" : ""}`}><span className="pair-seed">{pair?.seed ? String(pair.seed).padStart(2, "0") : "—"}</span><span className="pair-name"><strong>{pair?.name ?? text.decided}</strong><small>{pair ? `${pair.player_one} · ${pair.player_two}` : text.previousWinner}</small></span><span className="pair-score">{scores.length ? scores.join(" · ") : "—"}</span></div>;
}


const dateLocales: Record<Language, string> = { en: "en-GB", uk: "uk-UA", de: "de-DE", ru: "ru-RU" };

function LiveBadge() {
  return <><i className="match-live-outline" aria-hidden="true" /><b className="match-live-badge" lang="en" translate="no">LIVE</b></>;
}

function MatchDetails({ match, language, group = false }: {
  match: Pick<Match, "status" | "scheduled_at" | "court">; language: Language; group?: boolean;
}) {
  const text = bracketCopy[language];
  const scheduled = match.status === "scheduled";
  const date = match.status !== "completed" && match.scheduled_at
    ? new Intl.DateTimeFormat(dateLocales[language], { timeZone: "Europe/Vienna", hour: "2-digit", minute: "2-digit" }).format(new Date(match.scheduled_at))
    : scheduled ? text.scheduleTba : null;
  const courtValue = match.court?.trim();
  const court = courtValue ? (/^\d+[a-z]?$/i.test(courtValue) ? `${text.courtWord} ${courtValue}` : courtValue) : (scheduled ? text.courtTba : null);
  const status = scheduled ? (group ? null : text.scheduled) : match.status === "live" ? text.live : text.finished;
  const dateTba = !(match.status !== "completed" && match.scheduled_at);
  const courtTba = !match.court?.trim();
  if (group) return <span>{status && <span>{status}</span>}{date && <span className={dateTba ? "is-tba" : undefined}>{date}</span>}{court && <small className={courtTba ? "is-tba" : undefined}>{court}</small>}</span>;
  return <div className="match-meta">{date && <span className={dateTba ? "is-tba" : undefined}>{date}</span>}{court && <span className={courtTba ? "is-tba" : undefined}>{court}</span>}<strong>{status}</strong></div>;
}

function MatchCard({ match, pairMap, language }: { match: Match; pairMap: Map<string, Pair>; language: Language }) {
  const pairOne = match.pair_one_id ? pairMap.get(match.pair_one_id) : undefined;
  const pairTwo = match.pair_two_id ? pairMap.get(match.pair_two_id) : undefined;
  return <article className={`bracket-match status-${match.status}`}><span className="match-connector" aria-hidden="true" />{match.status === "live" && <LiveBadge />}<MatchDetails match={match} language={language} /><PairRow pair={pairOne} scores={match.pair_one_sets} winner={match.winner_id === match.pair_one_id && !!match.winner_id} language={language} /><PairRow pair={pairTwo} scores={match.pair_two_sets} winner={match.winner_id === match.pair_two_id && !!match.winner_id} language={language} /></article>;
}

function PublicGroupStage({ groups, members, matches, pairMap, language }: { groups: TournamentGroup[]; members: GroupMember[]; matches: GroupMatch[]; pairMap: Map<string, Pair>; language: Language }) {
  const text = bracketCopy[language];
  const [activeGroup, setActiveGroup] = useState(groups[0]?.code ?? "A");
  const visibleGroups = groups.filter((group) => group.code === activeGroup);
  return <section className="groups-stage">
    <div className="groups-stage-heading"><nav aria-label={text.groups}>{groups.map((group) => <button type="button" className={activeGroup === group.code ? "is-active" : ""} onClick={() => setActiveGroup(group.code)} key={group.id}>{group.code}</button>)}</nav></div>
    <div className="public-groups-grid">{groups.map((group) => {
      const groupMembers = members.filter((member) => member.group_id === group.id);
      const groupMatches = matches.filter((match) => match.group_id === group.id);
      const standings = calculateStandings(groupMembers, groupMatches);
      const groupCompleted = groupMatches.length > 0 && groupMatches.every((match) => match.status === "completed");
      return <article className={`${visibleGroups.includes(group) ? "is-active" : ""}`} key={group.id}>
        <header><span>{text.group}</span><h2>{group.code}</h2></header>
        <div className="group-table-scroll"><table><thead><tr><th>#</th><th>{text.pair}</th><th>{text.played}</th><th>{text.won}</th><th>{text.lost}</th><th>{text.sets}</th><th>{text.games}</th><th>{text.points}</th></tr></thead><tbody>{standings.map((row) => { const pair = pairMap.get(row.pairId); const qualifies = row.place <= group.qualify_count; return <tr className={qualifies ? "is-qualified" : ""} key={row.pairId}><td><b>{row.place}</b></td><td><strong>{pair?.name}</strong><small>{pair?.player_one} · {pair?.player_two}</small>{qualifies && groupCompleted && <em>{text.qualified}</em>}</td><td>{row.played}</td><td>{row.won}</td><td>{row.lost}</td><td>{row.setsFor}:{row.setsAgainst}</td><td>{row.gamesFor}:{row.gamesAgainst}</td><td><b>{row.points}</b></td></tr>; })}</tbody></table></div>
        <div className="group-match-list">{groupMatches.map((match) => { const one = pairMap.get(match.pair_one_id); const two = pairMap.get(match.pair_two_id); return <div className={`group-match-row status-${match.status}`} key={match.id}>{match.status === "live" && <LiveBadge />}<MatchDetails match={match} language={language} group /><strong>{one?.name}<i>{match.pair_one_sets.length ? match.pair_one_sets.join(" · ") : "—"}</i></strong><strong>{two?.name}<i>{match.pair_two_sets.length ? match.pair_two_sets.join(" · ") : "—"}</i></strong></div>; })}</div>
      </article>;
    })}</div>
  </section>;
}

function BasementKing({ groups, members, matches, games, pairMap, language }: { groups: TournamentGroup[]; members: GroupMember[]; matches: GroupMatch[]; games: Match[]; pairMap: Map<string, Pair>; language: Language }) {
  const text = basementCopy[language];
  const allGroupsComplete = groups.length > 0 && groups.every((group) => {
    const groupMatches = matches.filter((match) => match.group_id === group.id);
    return groupMatches.length > 0 && groupMatches.every((match) => match.status === "completed");
  });
  const expectedCount = groups.reduce((count, group) => count + Math.max(0, members.filter(member => member.group_id === group.id).length - group.qualify_count), 0);
  const plan = knockoutPlan(Math.max(2, Math.min(64, expectedCount)));
  const placeholders: Match[] = plan.matches.map(match => ({
    ...match, next_match_id: match.next_match_id ?? null, next_slot: match.next_slot ?? null,
    bracket_kind: "basement", pair_one_id: null, pair_two_id: null,
    pair_one_sets: [], pair_two_sets: [], winner_id: null, status: "scheduled", court: null, scheduled_at: null,
  }));
  const visibleGames = allGroupsComplete && games.length ? games : placeholders;
  const size = allGroupsComplete && games.length ? 2 ** Math.max(1, ...games.map(game => game.round)) : plan.size;
  const rounds = [...new Set(visibleGames.map(game => game.round))].sort((a,b) => a-b);
  const [selectedRound, setSelectedRound] = useState<number | null>(null);
  const round = selectedRound !== null && rounds.includes(selectedRound) ? selectedRound : rounds[0];
  const label = (n: number) => n === 0 ? ({en: "Preliminary", uk: "Попередній раунд", de: "Vorrunde", ru: "Предварительный раунд"})[language] : getRounds(size, language)[n-1]?.label;
  return <section aria-label={text.title}>
    {!games.length && <p className="bracket-state">{text.waiting}</p>}
    <nav className="round-tabs" aria-label={text.title}>{rounds.map(n => <button type="button" className={n === round ? "is-active" : ""} aria-pressed={n === round} key={n} onClick={() => setSelectedRound(n)}>{label(n)}</button>)}</nav>
    <section className="bracket-scroll"><KnockoutBoard matches={visibleGames} size={size} activeRound={round} label={text.title} roundLabel={label} renderMatch={match => <MatchCard match={match} pairMap={pairMap} language={language} />} /></section>
  </section>;
}

export default function BracketPage() {
  const preview = useAdminPreview();
  return <BracketView key={String(preview.enabled)} mode={preview} />;
}

function BracketView({ mode }: { mode: ReturnType<typeof useAdminPreview> }) {
  const preview = mode.enabled;
  const pathname = usePathname();
  const basePath = siteBasePath(pathname);
  const { language } = useLanguage();
  const text = bracketCopy[language];
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [groups, setGroups] = useState<TournamentGroup[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [groupMatches, setGroupMatches] = useState<GroupMatch[]>([]);
  const [stage, setStage] = useState<"groups" | "playoffs" | "basement">("groups");
  const [activeRound, setActiveRound] = useState(1);
  const [albumTournamentId, setAlbumTournamentId] = useState<string | null>(null);
  const displayedTournament = useRef<string | null>(null);
  const requestNumber = useRef(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadBracket = useCallback(async () => {
    const request = ++requestNumber.current;
    const params = new URLSearchParams(window.location.search);
    const tournamentResult = await supabase.from("tournaments").select("id,slug,name,sport,location,starts_at,ends_at,bracket_size,format,participant_count,status,is_test").in("status", ["published", "live", "completed"]);
    if (request !== requestNumber.current) return;
    if (tournamentResult.error) { setError(text.noBracket); setLoading(false); return; }

    const available = visibleSportItems((tournamentResult.data ?? []) as Tournament[]).filter(item => preview || !item.is_test);
    const { active, archive } = bracketTournamentLists(available);
    const sport = params.get("sport");
    const scheduled = active.filter((item) => item.status === "live" || item.starts_at || item.ends_at);
    const requested = params.get("tournament");
    const current = requested !== null
      ? [...active, ...archive].find(item => item.slug === requested)
      : scheduled.find((item) => item.sport === sport)
      ?? archive.find((item) => item.sport === sport && item.status === "completed")
      ?? active.find((item) => item.sport === sport)
      ?? archive.find((item) => item.sport === sport)
      ?? scheduled[0]
      ?? archive.find((item) => item.status === "completed")
      ?? active[0]
      ?? archive[0];
    setTournaments(available);
    if (!current) { setTournament(null); setError(text.noBracket); setLoading(false); return; }

    const groupsResult = await supabase.from("tournament_groups").select("id,code,qualify_count").eq("tournament_id", current.id).order("code");
    if (request !== requestNumber.current) return;
    const groupIds = (groupsResult.data ?? []).map((item) => item.id);
    const [pairsResult, matchesResult, membersResult, groupMatchesResult] = await Promise.all([
      supabase.from("pairs").select("id,name,player_one,player_two,seed,country_code").eq("tournament_id", current.id).order("seed"),
      supabase.from("matches").select("id,round,bracket_kind,position,next_match_id,next_slot,pair_one_id,pair_two_id,pair_one_sets,pair_two_sets,awarded_sets,winner_id,status,court,scheduled_at").eq("tournament_id", current.id).order("round").order("position"),
      groupIds.length ? supabase.from("group_members").select("group_id,pair_id,position").in("group_id", groupIds) : Promise.resolve({ data: [], error: null }),
      supabase.from("group_matches").select("id,tournament_id,group_id,position,pair_one_id,pair_two_id,pair_one_sets,pair_two_sets,awarded_sets,winner_id,status,court,scheduled_at,updated_at").eq("tournament_id", current.id).order("group_id").order("position"),
    ]);
    if (request !== requestNumber.current) return;
    if (pairsResult.error || matchesResult.error || groupsResult.error || membersResult.error || groupMatchesResult.error) setError(text.loadError);
    else { setTournament(current); setPairs((pairsResult.data ?? []) as Pair[]); setMatches((matchesResult.data ?? []) as Match[]); setGroups((groupsResult.data ?? []) as TournamentGroup[]); setGroupMembers((membersResult.data ?? []) as GroupMember[]); setGroupMatches((groupMatchesResult.data ?? []) as GroupMatch[]); if (displayedTournament.current !== current.id) { setStage(current.format === "group_knockout" && !(matchesResult.data ?? []).some((match) => (match.round === 0 || match.round === 1) && match.pair_one_id && match.bracket_kind !== "basement") ? "groups" : "playoffs"); displayedTournament.current = current.id; } setError(null); }
    setLoading(false);
  }, [preview, setStage, text.loadError, text.noBracket]);

  const tournamentId = tournament?.id;
  const groupIdsKey = groups.map(group => group.id).join(",");
  useEffect(() => {
    let disposed = false;
    let fetching = false;
    let pending = false;
    let connected = false;
    let lastRefresh = 0;
    async function refresh() {
      if (disposed || document.visibilityState === "hidden") return;
      if (fetching) { pending = true; return; }
      fetching = true;
      try {
        do {
          pending = false;
          lastRefresh = Date.now();
          await loadBracket();
        } while (!disposed && pending);
      } finally {
        fetching = false;
      }
    }
    const channel = tournamentId ? supabase.channel(`bracket:${tournamentId}`) : null;
    if (channel) {
      for (const table of ["matches", "group_matches", "pairs", "tournament_groups", "tournaments"]) {
        const column = table === "tournaments" ? "id" : "tournament_id";
        channel.on("postgres_changes", { event: "*", schema: "public", table, filter: `${column}=eq.${tournamentId}` }, refresh);
      }
      if (groupIdsKey) channel.on("postgres_changes", { event: "*", schema: "public", table: "group_members", filter: `group_id=in.(${groupIdsKey})` }, refresh);
      channel.subscribe(status => {
        connected = status === "SUBSCRIBED";
        if (connected) void refresh();
      });
    }
    void refresh();
    const timer = window.setInterval(() => {
      if (!fetching && Date.now() - lastRefresh >= (connected ? 30000 : 5000)) void refresh();
    }, 5000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      requestNumber.current++;
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [loadBracket, tournamentId, groupIdsKey]);

  const publicTournamentId = tournament?.id;
  useEffect(() => {
    if (!publicTournamentId) return;
    const id = publicTournamentId;
    let cancelled = false;
    void hasPublicAlbum(id).then(available => {
      if (!cancelled) setAlbumTournamentId(available ? id : null);
    }, () => {
      if (!cancelled) setAlbumTournamentId(null);
    });
    return () => { cancelled = true; };
  }, [publicTournamentId]);

  const pairMap = useMemo(() => new Map(pairs.map((pair) => [pair.id, pair])), [pairs]);
  const playoffMatches = useMemo(() => matches.filter(match => match.bracket_kind !== "basement"), [matches]);
  const basementMatches = useMemo(() => matches.filter(match => match.bracket_kind === "basement"), [matches]);
  const rounds = useMemo(() => {
    const main = getRounds(tournament?.bracket_size ?? 16, language);
    return playoffMatches.some(match => match.round === 0) ? [{ number: 0, label: { en: "Preliminary", ru: "Предварительная игра", uk: "Попередня гра", de: "Vorrunde" }[language] }, ...main] : main;
  }, [language, tournament?.bracket_size, playoffMatches]);
  const activeIndex = Math.max(0, rounds.findIndex(round => round.number === activeRound));
  const finalMatch = playoffMatches.find((match) => match.round === Math.log2(tournament?.bracket_size ?? 16) && match.position === 1);
  const champion = finalMatch?.winner_id ? pairMap.get(finalMatch.winner_id) : undefined;
  const [celebrationReplay, setCelebrationReplay] = useState(0);

  function selectTournament(slug: string) {
    const next = tournaments.find((item) => item.slug === slug);
    const url = new URL(window.location.href); url.searchParams.set("tournament", slug); if (next) url.searchParams.set("sport", next.sport); window.history.replaceState({}, "", url);
    setTournament(null); setLoading(true); setActiveRound(1); if (!tournamentId) void loadBracket();
  }

  const { active, archive } = bracketTournamentLists(tournaments);
  const hasAnotherTournament = [...active, ...archive].some((item) => item.slug !== tournament?.slug);

  return <main className="bracket-page">
    <section className="bracket-intro"><div><p className="eyebrow">Live tournament experience</p><h1><span className="bracket-title-wide">{text.headingA}<br />{text.headingB}</span><span className="bracket-title-compact" aria-hidden="true">{text.headingA.endsWith("-") ? text.headingA.slice(0, -1) + text.headingB : `${text.headingA} ${text.headingB}`}</span><span className="accent-dot">.</span></h1></div><div className="bracket-summary"><PreviewToggle preview={mode} language={language} /><span className={`live-indicator${tournament ? " is-live" : ""}`}><i /> {tournament ? ({ en: "Automatic score updates", uk: "Рахунок оновлюється автоматично", ru: "Счёт обновляется автоматически", de: "Automatische Spielstandaktualisierung" })[language] : "Tournament schedule"}</span><strong>{tournament?.name ?? "KYNG CUP"}{tournament?.is_test && ` · ${previewLabels[language].test}`}</strong><span>{tournament?.location ?? text.locationTba} · {tournament?.participant_count ?? tournament?.bracket_size ?? 16} {text.pairs}</span>{tournament && albumTournamentId === tournament.id && <a className="bracket-link" href={galleryAlbumHref(tournament.slug, basePath)}>{({ en: "View tournament photos", uk: "Фото турніру", de: "Turnierfotos ansehen", ru: "Фото турнира" })[language]}</a>}{hasAnotherTournament && <TournamentPicker active={active} archive={archive} currentSlug={tournament?.slug} language={language} onSelect={selectTournament} />}</div></section>
    {!loading && !error && champion && tournament && <><section className="champion-banner"><span>Champion</span><div><strong>{champion.name}</strong><small>{champion.player_one} · {champion.player_two}</small></div><b>KYNG CUP</b><button type="button" className="champion-replay" onClick={() => setCelebrationReplay(value => value + 1)}>{replayLabel(language)}</button></section><WinnerCelebration key={`${tournament.id}:${champion.id}`} tournamentId={tournament.id} winner={champion} language={language} replayKey={celebrationReplay} year={tournament.starts_at ? new Intl.DateTimeFormat("en", { timeZone: "Europe/Vienna", year: "numeric" }).format(new Date(tournament.starts_at)) : undefined} /></>}
    {loading ? <div className="bracket-state" role="status" aria-live="polite">Loading the draw…</div> : error ? <div className="bracket-state is-error" role="alert">{error}</div> : <>
      {tournament?.format === "group_knockout" && <nav className="stage-tabs" aria-label="Tournament stages"><button type="button" className={stage === "groups" ? "is-active" : ""} onClick={() => setStage("groups")}>{text.groups}</button><button type="button" className={stage === "playoffs" ? "is-active" : ""} onClick={() => setStage("playoffs")}>{text.playoffs}</button><button type="button" className={stage === "basement" ? "is-active basement-tab" : "basement-tab"} onClick={() => setStage("basement")}>{basementCopy[language].tab}</button></nav>}
      {tournament?.format === "placement" ? <PlacementView key={tournament.id} tournamentId={tournament.id} size={tournament.bracket_size} pairs={pairs} matches={matches.filter(match => match.bracket_kind === "placement")} pairMap={pairMap} language={language} renderMatch={match => <MatchCard match={match} pairMap={pairMap} language={language} />} /> : tournament?.format === "group_knockout" && stage === "groups" ? <PublicGroupStage groups={groups} members={groupMembers} matches={groupMatches} pairMap={pairMap} language={language} /> : tournament?.format === "group_knockout" && stage === "basement" ? <BasementKing groups={groups} members={groupMembers} matches={groupMatches} games={basementMatches} pairMap={pairMap} language={language} /> : <>
      <nav className="round-tabs" aria-label="Tournament rounds">{rounds.map((round) => <button className={activeRound === round.number ? "is-active" : ""} type="button" onClick={() => setActiveRound(round.number)} key={round.number}><span>0{round.number}</span>{round.label}</button>)}</nav>
      <section className="bracket-scroll" aria-label="Tournament bracket"><KnockoutBoard matches={playoffMatches} size={tournament?.bracket_size ?? 16} activeRound={activeRound} roundLabel={round => rounds.find(item => item.number === round)?.label ?? ""} renderMatch={match => <MatchCard match={match} pairMap={pairMap} language={language} />} /></section>
      <div className="round-mobile-controls"><button type="button" onClick={() => setActiveRound(rounds[Math.max(0, activeIndex - 1)].number)} disabled={activeIndex === 0}>← {text.previous}</button><span>{activeIndex + 1} / {rounds.length}</span><button type="button" onClick={() => setActiveRound(rounds[Math.min(rounds.length - 1, activeIndex + 1)].number)} disabled={activeIndex === rounds.length - 1}>{text.next} →</button></div>
      </>}
    </>}
    <footer className="bracket-footer"><span>Results update automatically</span><span>KYNG CUP{tournament?.starts_at ? ` · ${new Intl.DateTimeFormat("en", { timeZone: "Europe/Vienna", year: "numeric" }).format(new Date(tournament.starts_at))}` : ""}</span></footer>
  </main>;
}
