"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { isSportVisible, visibleSports } from "@/lib/sports";
import { siteBasePath } from "@/lib/player-account";
import {
  gameScore, levelNames, parseGameScore, viennaInput, viennaInputToIso,
  type AdminGame, type GameLevel, type GameRoster, type GameStatus, type PlayerLevel, type RosterPlayer,
} from "@/lib/kyng-games";
import { AdminLocale, AdminUI, useAdminUI } from "../admin-ui";
import "./games.css";

const statusNames: Record<GameStatus, string> = { open: "Sign-up open", closed: "Sign-up closed", completed: "Completed", cancelled: "Cancelled" };
const levels: GameLevel[] = ["beginner", "advanced", "all"];
const failed = "Could not save. Try again.";

function errorText(error: { code?: string }) {
  return error.code === "42501" ? "Organiser access required." : error.code === "23503" ? "This player has recorded matches. Delete them first." : failed;
}

function GameForm({ game, onSaved, onCancel }: { game: AdminGame | null; onSaved: (id: string) => void; onCancel?: () => void }) {
  const { t } = useAdminUI();
  const [title, setTitle] = useState(game?.title ?? "");
  const [level, setLevel] = useState<GameLevel>(game?.level ?? "beginner");
  const [sport, setSport] = useState(game?.sport ?? visibleSports[0] ?? "padel");
  const [location, setLocation] = useState(game?.location ?? "");
  const [starts, setStarts] = useState(game ? viennaInput(game.starts_at) : "");
  const [capacity, setCapacity] = useState(String(game?.capacity ?? 16));
  const [status, setStatus] = useState<GameStatus>(game?.status ?? "open");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setMessage("");
    const { data, error } = await supabase.rpc("save_game", {
      p_id: game?.id ?? null, p_title: title, p_sport: sport, p_level: level, p_location: location,
      p_starts_at: viennaInputToIso(starts), p_capacity: Number(capacity), p_status: status,
    });
    setSaving(false);
    if (error) { setMessage(errorText(error)); return; }
    setMessage("Game saved.");
    onSaved(data as string);
  }

  return <form className="admin-games-card" onSubmit={event => void submit(event)}>
    <h2>{t(game ? "Game details" : "New game")}</h2>
    <div className="admin-form-grid">
      <label className="admin-field"><span>{t("Game name")}</span><input required maxLength={80} pattern=".*\S.*" value={title} onChange={event => setTitle(event.target.value)} placeholder="KYNG Mix" /></label>
      <label className="admin-field"><span>{t("Level")}</span><select value={level} onChange={event => setLevel(event.target.value as GameLevel)}>{levels.map(item => <option key={item} value={item}>{levelNames[item]}</option>)}</select></label>
      <label className="admin-field"><span>{t("Date and time (Vienna)")}</span><input type="datetime-local" required value={starts} onChange={event => setStarts(event.target.value)} /></label>
      <label className="admin-field"><span>{t("Location")}</span><input required maxLength={120} pattern=".*\S.*" value={location} onChange={event => setLocation(event.target.value)} /></label>
      <label className="admin-field"><span>{t("Places")}</span><input type="number" required min={2} max={64} value={capacity} onChange={event => setCapacity(event.target.value)} /></label>
      <label className="admin-field"><span>{t("Sport")}</span><select value={sport} onChange={event => setSport(event.target.value)}>
        {visibleSports.map(item => <option key={item} value={item}>{t(item === "padel" ? "Padel" : "Tennis")}</option>)}
        {!isSportVisible(sport) && <option value={sport}>{sport}</option>}
      </select></label>
      {game && <label className="admin-field"><span>{t("Status")}</span><select value={status} onChange={event => setStatus(event.target.value as GameStatus)}>{(Object.keys(statusNames) as GameStatus[]).map(item => <option key={item} value={item}>{t(statusNames[item])}</option>)}</select></label>}
    </div>
    {message && <p role="status">{t(message)}</p>}
    <div className="admin-action-bar">
      {onCancel && <button type="button" className="admin-button" onClick={onCancel}>{t("Cancel")}</button>}
      <button className="admin-button is-primary" disabled={saving}>{t(game ? "Save game" : "Create game")}</button>
    </div>
  </form>;
}

function PlayerRow({ player, waitlisted, busy, onLevel, onRemove }: {
  player: RosterPlayer; waitlisted: boolean; busy: boolean; onLevel: (level: PlayerLevel) => void; onRemove: () => void;
}) {
  const { t, locale } = useAdminUI();
  return <li className="admin-games-row">
    <div><strong>{player.name}</strong><small>
      {[waitlisted && t("Waiting list"), !player.registered && t("Guest without an account"),
        player.registered && (player.level ? `${levelNames[player.level]} · ${t(player.confirmed ? "confirmed" : "set by the player")}` : t("Level not set")),
        player.apn && `APN ${player.apn.toLocaleString(locale)}`].filter(Boolean).join(" · ")}
      {player.apu_url && <> · <a href={player.apu_url} target="_blank" rel="noreferrer">{t("APU profile")}</a></>}
    </small></div>
    {player.registered && (["beginner", "advanced"] as const).map(level => <button key={level} type="button" className={`admin-button${player.confirmed && player.level === level ? " is-primary" : ""}`}
      aria-pressed={player.confirmed && player.level === level} disabled={busy} aria-label={`${t("Confirm level")} ${levelNames[level]}: ${player.name}`} onClick={() => onLevel(level)}>{levelNames[level]}</button>)}
    <button type="button" className="admin-button" disabled={busy} aria-label={`${t("Remove")}: ${player.name}`} onClick={onRemove}>{t("Remove")}</button>
  </li>;
}

function MatchForm({ players, busy, onSave }: { players: RosterPlayer[]; busy: boolean; onSave: (a: string[], b: string[], score: { a: number[]; b: number[] }) => Promise<boolean> }) {
  const { t } = useAdminUI();
  const [seats, setSeats] = useState(["", "", "", ""]);
  const [score, setScore] = useState("");
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const parsed = parseGameScore(score);
    const a = seats.slice(0, 2).filter(Boolean), b = seats.slice(2).filter(Boolean);
    if (!a.length || a.length !== b.length) { setMessage("Choose two players on each side, or one for singles."); return; }
    if (!parsed) { setMessage("Enter the score as 6:4 7:5 or 14:10."); return; }
    setMessage("");
    if (await onSave(a, b, parsed)) { setSeats(["", "", "", ""]); setScore(""); }
  }
  const seat = (index: number) => <select key={index} aria-label={`${t(index < 2 ? "Side A" : "Side B")}, ${t("player")} ${index % 2 + 1}`} value={seats[index]}
    onChange={event => setSeats(current => current.map((value, i) => i === index ? event.target.value : value))}>
    <option value="">{t("Choose a player")}</option>
    {players.filter(player => player.id === seats[index] || !seats.includes(player.id)).map(player => <option key={player.id} value={player.id}>{player.name}</option>)}
  </select>;
  return <form onSubmit={event => void submit(event)}>
    <div className="admin-games-sides"><div className="admin-field">{seat(0)}{seat(1)}</div><span aria-hidden="true">vs</span><div className="admin-field">{seat(2)}{seat(3)}</div></div>
    <div className="admin-games-inline"><label className="admin-field"><span>{t("Score, side A first")}</span><input required value={score} onChange={event => setScore(event.target.value)} placeholder="6:4 7:5" autoComplete="off" /></label>
      <button className="admin-button is-primary" disabled={busy}>{t("Add match")}</button></div>
    {message && <p role="alert">{t(message)}</p>}
  </form>;
}

function GameWorkspace({ game, onClose, onSaved }: { game: AdminGame; onClose: () => void; onSaved: () => void }) {
  const { t, confirm } = useAdminUI();
  const basePath = siteBasePath(usePathname());
  const [roster, setRoster] = useState<GameRoster | null>(null);
  const [guest, setGuest] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("get_game_roster", { p_game_id: game.id });
    if (error) { setMessage(errorText(error)); return; }
    setRoster(data as GameRoster);
  }, [game.id]);
  useEffect(() => {
    const timer = window.setTimeout(() => { setLink(`${location.origin}${basePath}/game/?code=${game.code}`); void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load, basePath, game.code]);

  async function run(name: string, args: Record<string, unknown>) {
    if (busy) return false;
    setBusy(true); setMessage("");
    const { error } = await supabase.rpc(name, args);
    if (error) setMessage(errorText(error)); else await load();
    setBusy(false);
    return !error;
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); setMessage("Link copied."); }
    catch { setMessage("Could not copy. Select the link and copy it."); }
  }
  const names = new Map(roster?.players.map(player => [player.id, player.name]));
  const side = (...ids: (string | null)[]) => ids.filter(Boolean).map(id => names.get(id!)).join(" / ");

  return <div className="admin-games">
    <button type="button" className="admin-button admin-back" onClick={onClose}>{t("Back")}</button>
    <section className="admin-games-card"><h2>{t("Link for players")}</h2>
      <div className="admin-games-inline"><label className="admin-field"><span>{t("Send it to WhatsApp, Telegram or Instagram")}</span><input readOnly value={link} onFocus={event => event.target.select()} /></label>
        <button type="button" className="admin-button is-primary" onClick={() => void copy()}>{t("Copy link")}</button></div>
    </section>
    {message && <p role="status" className="admin-games-card">{t(message)}</p>}
    <section className="admin-games-card"><h2>{t("Players")} · {roster?.players.length ?? "…"} / {game.capacity}</h2>
      <ul>{roster?.players.map((player, index) => <PlayerRow key={player.id} player={player} waitlisted={index >= game.capacity} busy={busy}
        onLevel={level => void run("confirm_player_level", { p_player_id: player.id, p_level: level })}
        onRemove={async () => { if (await confirm({ title: "Remove this player?", detail: player.name, action: "Remove", danger: true })) void run("remove_game_player", { p_player_id: player.id }); }} />)}</ul>
      <form className="admin-games-inline" onSubmit={async event => { event.preventDefault(); if (await run("add_game_guest", { p_game_id: game.id, p_name: guest })) setGuest(""); }}>
        <label className="admin-field"><span>{t("Add a guest without an account")}</span><input required maxLength={80} pattern=".*\S.*" value={guest} onChange={event => setGuest(event.target.value)} /></label>
        <button className="admin-button" disabled={busy}>{t("Add guest")}</button></form>
    </section>
    <section className="admin-games-card"><h2>{t("Matches")}</h2>
      <ul>{roster?.matches.map(match => <li className="admin-games-row" key={match.id}>
        <div>{side(match.side_a_one, match.side_a_two)} — {side(match.side_b_one, match.side_b_two)}</div><strong>{gameScore(match.side_a_sets, match.side_b_sets)}</strong>
        <button type="button" className="admin-button" disabled={busy} onClick={async () => { if (await confirm({ title: "Delete this match?", action: "Delete", danger: true })) void run("delete_game_match", { p_match_id: match.id }); }}>{t("Delete")}</button>
      </li>)}</ul>
      {roster && <MatchForm players={roster.players} busy={busy} onSave={(a, b, score) => run("add_game_match", { p_game_id: game.id, p_side_a: a, p_side_b: b, p_a_sets: score.a, p_b_sets: score.b })} />}
    </section>
    <GameForm game={game} onSaved={onSaved} />
  </div>;
}

function Games() {
  const { t, locale } = useAdminUI();
  const [games, setGames] = useState<AdminGame[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) { setGames(null); setError("Sign in to the admin first."); return; }
    const result = await supabase.rpc("list_games");
    if (result.error) { setGames(null); setError(result.error.code === "42501" ? "Organiser access required." : "Could not load games."); return; }
    setError(""); setGames(result.data as AdminGame[]);
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);

  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Vienna" });
  const selected = games?.find(game => game.id === open);
  return <main className="admin-page" lang={locale} translate="no">
    <header className="admin-top"><div className="admin-top-inner"><strong className="admin-wordmark">KYNG CUP</strong>
      <div className="admin-top-actions"><a href="../">{t("Tournaments")}</a><AdminLocale /></div></div></header>
    <section className="admin-dashboard">
      <h1>{selected ? selected.title : t("Games")}</h1>
      {error ? <div role="alert" className="admin-muted-note">{t(error)} <a href="../">{t("Sign in")}</a> <button type="button" onClick={() => void load()}>{t("Retry")}</button></div>
        : !games ? <p role="status">{t("Loading…")}</p>
        : selected ? <GameWorkspace key={selected.id} game={selected} onClose={() => { setOpen(null); void load(); }} onSaved={() => void load()} />
        : open === "new" ? <GameForm game={null} onCancel={() => setOpen(null)} onSaved={async id => { await load(); setOpen(id); }} />
        : <div className="admin-picker">
          {games.length ? <div className="admin-picker-table"><ul>{games.map(game => <li key={game.id}><button type="button" onClick={() => setOpen(game.id)}>
            <strong>{game.title}</strong><span>{date.format(new Date(game.starts_at))} · {levelNames[game.level]} · {game.joined}/{game.capacity}</span>
            <span className="admin-status" data-status={game.status}>{t(statusNames[game.status])}</span><span aria-hidden="true">›</span></button></li>)}</ul></div>
            : <p>{t("No games yet. Create one and send the link to players.")}</p>}
          <button type="button" className="admin-button is-primary admin-new-tournament" onClick={() => setOpen("new")}>{t("New game")}</button>
        </div>}
    </section>
  </main>;
}

export default function GamesPage() {
  return <AdminUI><Games /></AdminUI>;
}
