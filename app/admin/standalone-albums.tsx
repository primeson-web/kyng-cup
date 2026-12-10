"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isSportVisible, visibleSports } from "@/lib/sports";
import { tournamentSlug } from "@/lib/tournament-setup";
import { viennaDate } from "@/lib/tournament-schedule";
import { useAdminUI } from "./admin-ui";
import GalleryManager from "./gallery-manager";

// Albums that are not attached to a tournament, such as archive photo shoots.
export type StandaloneAlbum = {
  tournament_id: string;
  slug: string;
  name: string;
  sport: string;
  location: string | null;
  starts_at: string | null;
  ends_at: string | null;
  published_at: string | null;
};

const albumFields = "tournament_id,slug,name,sport,location,starts_at,ends_at,published_at";

function errorText(error: unknown) {
  if (error && typeof error === "object" && "code" in error && error.code === "23505") return "This album address is already used.";
  return error && typeof error === "object" && "message" in error ? String(error.message) : "Could not save. Try again.";
}

function noonIso(date: string) {
  return date ? new Date(`${date}T12:00:00`).toISOString() : null;
}

export function StandaloneAlbumList({ onOpen, onCreate }: { onOpen: (key: string) => void; onCreate: () => void }) {
  const { t, locale } = useAdminUI();
  const [albums, setAlbums] = useState<StandaloneAlbum[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const result = await supabase.from("tournament_galleries").select(albumFields)
      .is("linked_tournament_id", null).order("starts_at", { ascending: false, nullsFirst: false });
    if (result.error) { setError(errorText(result.error)); return; }
    setError("");
    setAlbums((result.data ?? []) as StandaloneAlbum[]);
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "Europe/Vienna" });

  return <section className="admin-picker admin-albums">
    <h1>{t("Albums without a tournament")}</h1>
    {error && <p role="alert">{t(error)} <button type="button" className="admin-button" onClick={() => void load()}>{t("Retry")}</button></p>}
    {albums && albums.length > 0 && <div className="admin-picker-table">
      <ul>{albums.map(album => <li key={album.tournament_id}><button type="button" onClick={() => onOpen(album.tournament_id)}>
        <strong>{album.name}</strong><span>{album.starts_at ? date.format(new Date(album.starts_at)) : "—"}</span>
        <span className="admin-status" data-status={album.published_at ? "published" : "draft"}>{t(album.published_at ? "Published" : "Draft")}</span>
        <span aria-hidden="true">›</span>
      </button></li>)}</ul>
    </div>}
    {albums && !albums.length && <p>{t("No albums without a tournament yet.")}</p>}
    <button className="admin-button admin-new-tournament" type="button" onClick={onCreate}>{t("New album")}</button>
  </section>;
}

function AlbumDetails({ album, onSaved, onCancel }: {
  album: StandaloneAlbum | null;
  onSaved: (key: string) => void;
  onCancel?: () => void;
}) {
  const { t } = useAdminUI();
  const [name, setName] = useState(album?.name ?? "");
  const [slug, setSlug] = useState(album?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(Boolean(album));
  const [location, setLocation] = useState(album?.location ?? "");
  const [start, setStart] = useState(album?.starts_at ? viennaDate(album.starts_at) : "");
  const [end, setEnd] = useState(album?.ends_at ? viennaDate(album.ends_at) : "");
  const [sport, setSport] = useState(album?.sport ?? visibleSports[0] ?? "padel");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const fields = {
      name: name.trim(), slug: slug.trim(), sport, location: location.trim() || null,
      starts_at: noonIso(start), ends_at: noonIso(end || start),
    };
    if (!fields.name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(fields.slug)) { setMessage("Enter an album name and a valid address."); return; }
    setSaving(true); setMessage("");
    const result = album
      ? await supabase.from("tournament_galleries").update(fields).eq("tournament_id", album.tournament_id).select("tournament_id").single()
      : await supabase.from("tournament_galleries").insert(fields).select("tournament_id").single();
    setSaving(false);
    if (result.error) { setMessage(errorText(result.error)); return; }
    setMessage(album ? "Album details saved." : "");
    onSaved(result.data.tournament_id as string);
  }

  return <form className="admin-album-details" onSubmit={submit}>
    <div className="admin-form-grid">
      <label className="admin-field"><span>{t("Album name")}</span><input value={name} required maxLength={120}
        onChange={event => { setName(event.target.value); if (!slugEdited) setSlug(tournamentSlug(event.target.value)); }} placeholder="KYNG CUP Winter 2025" /></label>
      <label className="admin-field"><span>{t("Album address")}</span><input value={slug} required maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*"
        onChange={event => { setSlug(event.target.value); setSlugEdited(true); }} /></label>
      <label className="admin-field"><span>{t("Location")}</span><input value={location} maxLength={120} onChange={event => setLocation(event.target.value)} /></label>
      <label className="admin-field"><span>{t("Start date")}</span><input type="date" value={start} onChange={event => setStart(event.target.value)} /></label>
      <label className="admin-field"><span>{t("End date")}</span><input type="date" value={end} min={start || undefined} onChange={event => setEnd(event.target.value)} /></label>
      <label className="admin-field"><span>{t("Sport")}</span><select value={sport} onChange={event => setSport(event.target.value)}>
        {visibleSports.map(item => <option key={item} value={item}>{t(item === "padel" ? "Padel" : "Tennis")}</option>)}
        {!isSportVisible(sport) && <option value={sport}>{sport}</option>}
      </select></label>
    </div>
    {message && <p role="status">{t(message)}</p>}
    <div className="admin-action-bar">
      {onCancel && <button type="button" className="admin-button" onClick={onCancel}>{t("Cancel")}</button>}
      <button type="submit" className="admin-button is-primary" disabled={saving}>{t(album ? "Save album details" : "Create album")}</button>
    </div>
  </form>;
}

export function NewStandaloneAlbum({ onCreated, onClose }: { onCreated: (key: string) => void; onClose: () => void }) {
  const { t } = useAdminUI();
  return <section className="admin-picker admin-albums">
    <h1>{t("New album")}</h1>
    <p>{t("An album without a tournament appears in the public gallery once it is published.")}</p>
    <AlbumDetails album={null} onSaved={onCreated} onCancel={onClose} />
  </section>;
}

export function StandaloneAlbumWorkspace({ albumKey, onClose }: { albumKey: string; onClose: () => void }) {
  const { t } = useAdminUI();
  const [album, setAlbum] = useState<StandaloneAlbum | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const result = await supabase.from("tournament_galleries").select(albumFields).eq("tournament_id", albumKey).single();
    if (result.error) { setError(errorText(result.error)); return; }
    setAlbum(result.data as StandaloneAlbum);
  }, [albumKey]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);

  return <section className="admin-section-panel admin-album-workspace">
    <button type="button" className="admin-button admin-back" disabled={busy} onClick={onClose}>{t("Back")}</button>
    {error && <p role="alert">{t(error)}</p>}
    {!album && !error && <p role="status">{t("Loading album…")}</p>}
    {album && <>
      <div className="admin-workspace-section-heading"><h2>{album.name}</h2></div>
      <details className="admin-album-details-panel"><summary>{t("Album details")}</summary>
        <AlbumDetails key={`${album.slug}-${album.name}`} album={album} onSaved={() => void load()} />
      </details>
      <GalleryManager albumKey={album.tournament_id} albumSlug={album.slug} active onBusyChange={setBusy} />
    </>}
  </section>;
}
