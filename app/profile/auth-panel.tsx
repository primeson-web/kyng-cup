"use client";

import { useEffect, useState } from "react";
import { useProfileLanguage } from "./profile-i18n";
import { accountError } from "@/lib/player-account";
import { googleEnabled, startGoogle } from "@/lib/player-security";

export default function AuthPanel({ basePath, title = "Ваш KYNG CUP", detail = "Войдите в свой аккаунт игрока." }: { basePath: string; title?: string; detail?: string }) {
  const { text: t } = useProfileLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [google, setGoogle] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    void googleEnabled().then(value => { if (active) setGoogle(value); }).catch(() => { if (active) setGoogle(false); });
    return () => { active = false; };
  }, []);

  async function googleSignIn() {
    if (busy) return; setBusy(true); setError("");
    try { await startGoogle("google"); }
    catch (cause) { setError(accountError(cause)); setBusy(false); }
  }

  return <section className="player-auth" aria-label={t("Аккаунт игрока")}>
    {title === "Ваш KYNG CUP" ? <h1>{t(title)}</h1> : <h2>{t(title)}</h2>}
    <p className="kv-muted">{t(detail)}</p>
    <button type="button" className="kv-secondary player-google" onClick={() => void googleSignIn()} disabled={busy || google !== true}><span aria-hidden="true">G</span>{t("Продолжить с Google")}</button>
    {google === false && <p className="kv-muted kv-small" role="status">{t("Google ещё настраивается.")}</p>}
    {error && <p className="kv-message player-error" role="alert">{t(error)}</p>}
    <p className="kv-muted kv-small player-auth-note">{t("Аккаунт не является заявкой на турнир. ")}<a href={`${basePath}/cookies/`}>{t("Конфиденциальность и хранение данных")}</a></p>
  </section>;
}
