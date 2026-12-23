"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { accountError, siteBasePath } from "@/lib/player-account";
import { createPlayerProfile, initialPlayerName } from "@/lib/player-account-client";
import { blocksGoogleSignIn, levelNames, rememberGame, validGameCode, type PlayerLevel, type PublicGame } from "@/lib/kyng-games";
import LanguageSelect from "../language-select";
import AuthPanel from "../profile/auth-panel";
import { gameDate } from "../profile/my-games";
import { LevelChoice, useMyLevel } from "../profile/player-level";
import ProfileIcon from "../profile/profile-icon";
import { useProfileLanguage } from "../profile/profile-i18n";
import { usePlayerAccount } from "../profile/use-player-account";

type Account = ReturnType<typeof usePlayerAccount>;

function JoinPanel({ game, account, onChange }: { game: PublicGame; account: Account; onChange: (game: PublicGame) => void }) {
  const { text: t } = useProfileLanguage();
  const { level, error: levelError, setLevel, retry } = useMyLevel();
  const [choice, setChoice] = useState<PlayerLevel | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const waitlisted = game.my_place !== null && game.my_place > game.capacity;

  async function change(name: "join_game" | "leave_game") {
    if (busy) return;
    setBusy(true); setError("");
    try {
      if (name === "join_game") {
        if (!account.profile) account.acceptProfile(await createPlayerProfile(account.user!, initialPlayerName(account.user!)));
        if (!level) {
          if (!choice) throw new Error("Выберите уровень.");
          const saved = await supabase.rpc("save_my_level", { p_level: choice });
          if (saved.error) throw saved.error;
          setLevel(saved.data);
        }
      }
      const result = await supabase.rpc(name, { p_code: game.code });
      if (result.error?.message === "Game is closed") throw new Error("Запись на эту игру закрыта.");
      if (result.error || !result.data) throw result.error ?? new Error("Не удалось выполнить действие. Проверьте соединение и повторите попытку.");
      onChange(result.data as PublicGame);
    } catch (cause) { setError(accountError(cause)); }
    finally { setBusy(false); }
  }

  if (game.my_place !== null) return <section className="kv-section">
    <p className="kv-note" role="status"><strong>{t(waitlisted ? "Вы в листе ожидания" : "Вы в игре")}</strong><br />{t(waitlisted ? "Если место освободится, вы попадёте в состав автоматически. Проверьте эту страницу перед игрой." : "Место за вами. Игра и счёт появятся в вашем кабинете.")}</p>
    {error && <p role="alert" className="player-error">{t(error)}</p>}
    {game.can_leave && <button type="button" className="kv-secondary" disabled={busy} onClick={() => void change("leave_game")}>{t("Не смогу прийти")}</button>}
  </section>;
  if (!game.can_join) return null;
  if (levelError) return <section className="kv-section"><p role="alert" className="player-error">{t("Не удалось загрузить уровень.")}</p><button type="button" className="kv-secondary" onClick={() => void retry()}>{t("Повторить")}</button></section>;
  if (level === undefined) return <p className="kv-section" role="status">{t("Загрузка…")}</p>;
  return <section className="kv-section kv-stack">
    {!level && <><h3>{t("Ваш уровень")}</h3><LevelChoice value={choice} onChange={value => { setChoice(value); setError(""); }} disabled={busy} /></>}
    {level && game.level !== "all" && level.level !== game.level && <p className="kv-note">{t("Игра другого уровня. Записаться можно, организатор проверит состав.")}</p>}
    {error && <p role="alert" className="player-error">{t(error)}</p>}
    <button type="button" className="kv-primary" disabled={busy} onClick={() => void change("join_game")}>{t(busy ? "Записываем…" : game.joined < game.capacity ? "Играю" : "В лист ожидания")}</button>
  </section>;
}

export default function GamePage() {
  const { text: t, language, locale } = useProfileLanguage();
  const basePath = siteBasePath(usePathname());
  const account = usePlayerAccount();
  const userId = account.user?.id;
  const [code, setCode] = useState<string>();
  const [game, setGame] = useState<PublicGame | null>();
  const [error, setError] = useState(false);
  const [inApp, setInApp] = useState(false);

  const load = useCallback(async () => {
    const value = new URLSearchParams(location.search).get("code");
    if (!validGameCode(value)) { setGame(null); return; }
    setCode(value); setInApp(blocksGoogleSignIn(navigator.userAgent));
    const result = await supabase.rpc("get_game", { p_code: value });
    if (result.error) { setError(true); return; }
    setError(false); setGame(result.data as PublicGame | null);
  }, []);
  // Places and names depend on who is signed in.
  useEffect(() => {
    if (account.loading) return;
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load, account.loading, userId]);
  useEffect(() => { if (code && !account.loading && !userId) rememberGame(code); }, [code, account.loading, userId]);

  const verified = Boolean(account.user?.email_confirmed_at);
  return <main className="player-account" lang={language} translate="no"><div className="kv-phone">
    <header className="kv-header"><a className="kv-logo" href={`${basePath}/`} aria-label={t("Главная KYNG CUP")}>KYNG CUP</a><div className="kv-header-actions"><LanguageSelect /></div></header>
    <div className="kv-body">
      {error ? <><h1>{t("Не удалось открыть игру")}</h1><button type="button" className="kv-secondary" onClick={() => void load()}>{t("Повторить")}</button></>
        : game === undefined ? <div className="kv-account-placeholder" aria-busy="true" aria-label={t("Загрузка…")}><i /><i /><i /><i /></div>
        : !game ? <><h1>{t("Игра не найдена")}</h1><p className="kv-muted">{t("Проверьте ссылку или попросите организатора прислать новую.")}</p></>
        : <>
          <span className="kv-badge">{levelNames[game.level]}</span>
          <h1 className="player-game-title">{game.title}</h1>
          <div className="kv-stack">
            <div className="kv-detail"><ProfileIcon name="calendar" /><span>{gameDate(game.starts_at, locale)}</span></div>
            <div className="kv-detail"><ProfileIcon name="pin" /><span>{game.location}</span></div>
            <div className="kv-detail"><ProfileIcon name="people" /><span>{t("Занято мест")}: {Math.min(game.joined, game.capacity)} / {game.capacity}{game.joined > game.capacity && <small>{t("В листе ожидания")}: {game.joined - game.capacity}</small>}</span></div>
          </div>
          {game.status === "cancelled" ? <p className="kv-note" role="status">{t("Игра отменена.")}</p>
            : !game.can_join && <p className="kv-note" role="status">{t(game.status === "completed" ? "Игра завершена." : "Запись на эту игру закрыта.")}</p>}
          {verified ? <JoinPanel key={userId} game={game} account={account} onChange={setGame} />
            : game.can_join && !account.loading && <div className="kv-section">
              {inApp && <p className="kv-note" role="note">{t("Google не разрешает вход внутри Instagram и Facebook. Нажмите ⋯ и выберите «Открыть в браузере».")}</p>}
              <AuthPanel basePath={basePath} title="Войдите, чтобы занять место" detail="После входа вы вернётесь к этой игре." />
            </div>}
          {game.players && game.players.length > 0 && <section className="kv-section"><h3>{t("Состав")}</h3><ol className="player-game-roster">
            {game.players.map((name, index) => <li key={index} aria-current={index + 1 === game.my_place ? "true" : undefined}>{name}{index >= game.capacity && <small>{t("Лист ожидания")}</small>}</li>)}
          </ol></section>}
          {verified && <p className="kv-section"><a className="kv-secondary player-game-link" href={`${basePath}/profile/`}>{t("Перейти в кабинет")}</a></p>}
        </>}
    </div>
  </div></main>;
}
