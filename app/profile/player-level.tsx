"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { accountError } from "@/lib/player-account";
import { levelNames, parseApn, parseApuUrl, type MyLevel, type PlayerLevel } from "@/lib/kyng-games";
import { useProfileLanguage } from "./profile-i18n";

export function useMyLevel() {
  const [level, setLevel] = useState<MyLevel | null>();
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    const result = await supabase.rpc("get_my_level");
    if (result.error) { setError(true); return; }
    setError(false); setLevel(result.data as MyLevel | null);
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  return { level, error, setLevel, retry: load };
}

export function LevelChoice({ value, onChange, disabled }: { value: PlayerLevel | null; onChange: (level: PlayerLevel) => void; disabled?: boolean }) {
  const { text: t } = useProfileLanguage();
  return <div className="kv-stack" role="radiogroup" aria-label={t("Мой уровень")}>
    {([["beginner", "Недавно в паделе, учусь держать розыгрыш. Ориентир: APN до 2,5."], ["advanced", "Уверенно играю от стекла и у сетки. Ориентир: APN выше 2,5."]] as const).map(([id, detail]) =>
      <label className="kv-option" key={id}><input type="radio" name="player-level" value={id} checked={value === id} disabled={disabled} onChange={() => onChange(id)} /><span>{levelNames[id]}<small>{t(detail)}</small></span></label>)}
  </div>;
}

export default function PlayerLevelCard() {
  const { text: t, locale } = useProfileLanguage();
  const { level, error, setLevel, retry } = useMyLevel();
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState<PlayerLevel | null>(null);
  const [apn, setApn] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const apnText = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 3 });

  function open() {
    setChoice(level?.level ?? null); setApn(level?.apn ? apnText(level.apn) : ""); setUrl(level?.apu_url ?? "");
    setProblem(""); setEditing(true);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setProblem("");
    try {
      if (!choice) throw new Error("Выберите уровень.");
      const result = await supabase.rpc("save_my_level", { p_level: choice, p_apn: parseApn(apn), p_apu_url: parseApuUrl(url) });
      if (result.error) throw result.error;
      setLevel(result.data as MyLevel); setEditing(false);
    } catch (cause) { setProblem(accountError(cause)); }
    finally { setBusy(false); }
  }

  if (error) return <section className="kv-box"><p role="alert" className="player-error">{t("Не удалось загрузить уровень.")}</p><button type="button" className="kv-link" onClick={() => void retry()}>{t("Повторить")}</button></section>;
  if (level === undefined) return <section className="kv-box" aria-busy="true"><p className="kv-muted">{t("Загрузка…")}</p></section>;
  if (editing) return <form className="kv-box kv-fields" onSubmit={event => void save(event)}>
    <h2 className="player-level-title">{t("Мой уровень")}</h2>
    <LevelChoice value={choice} onChange={setChoice} disabled={busy} />
    <label>{t("APN (необязательно)")}<input inputMode="decimal" maxLength={5} placeholder="2,434" value={apn} onChange={event => setApn(event.target.value)} disabled={busy} /></label>
    <label>{t("Ссылка на профиль APU (необязательно)")}<input inputMode="url" autoCapitalize="none" maxLength={300} placeholder="padel-austria.at/players/…" value={url} onChange={event => setUrl(event.target.value)} disabled={busy} /></label>
    {level?.confirmed && choice !== level.level && <p className="kv-muted kv-small">{t("После смены уровня организатор подтвердит его заново.")}</p>}
    {problem && <p role="alert" className="player-error">{t(problem)}</p>}
    <button className="kv-primary" disabled={busy}>{t(busy ? "Сохраняем…" : "Сохранить уровень")}</button>
    <button type="button" className="kv-link" disabled={busy} onClick={() => setEditing(false)}>{t("Отмена")}</button>
  </form>;
  return <section className="kv-box player-level" aria-label={t("Мой уровень")}>
    <div><span className="kv-label">{t("Мой уровень")}</span>
      <strong>{level ? levelNames[level.level] : t("Уровень не указан")}</strong>
      {level && <small>{t(level.confirmed ? "Подтверждён организатором" : "Указан игроком, ждёт подтверждения")}</small>}
      {level?.apn && <small>APN {apnText(level.apn)} · {t("указан игроком")}</small>}
      {level?.apu_url && <a href={level.apu_url} target="_blank" rel="noreferrer">{t("Профиль APU")}</a>}</div>
    <button type="button" className="kv-secondary" onClick={open}>{t(level ? "Изменить" : "Указать")}</button>
  </section>;
}
