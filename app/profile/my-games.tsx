"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { visibleSportItems } from "@/lib/sports";
import { gameScore, levelNames, myGameStats, type MyGame } from "@/lib/kyng-games";
import { useProfileLanguage } from "./profile-i18n";

export function gameDate(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Vienna" }).format(new Date(value));
}

export default function MyGames({ basePath }: { basePath: string }) {
  const { text: t, locale } = useProfileLanguage();
  const [games, setGames] = useState<MyGame[]>();
  const [now, setNow] = useState(0);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    const result = await supabase.rpc("get_my_games");
    if (result.error || !Array.isArray(result.data)) { setError(true); return; }
    setError(false); setNow(Date.now()); setGames(result.data as MyGame[]);
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);

  if (error) return <section className="kv-section"><p role="alert" className="player-error">{t("Не удалось загрузить игры.")}</p><button type="button" className="kv-secondary" onClick={() => void load()}>{t("Повторить")}</button></section>;
  if (!games) return <p role="status" className="kv-section">{t("Загрузка…")}</p>;
  const visible = visibleSportItems(games);
  // A game stays in "upcoming" for three hours after the start, or until a score arrives.
  const upcoming = visible.filter(game => !game.matches.length && ["open", "closed"].includes(game.status) && Date.parse(game.starts_at) > now - 10_800_000).reverse();
  const past = visible.filter(game => !upcoming.includes(game) && game.status !== "cancelled");
  const stats = myGameStats(visible);
  return <>
    {upcoming.length > 0 && <section className="kv-section kv-stack" aria-label={t("Ближайшие игры")}><h3>{t("Ближайшие игры")}</h3>
      {upcoming.map(game => <article className="kv-box" key={game.code}>
        <span className="kv-badge">{t(game.waitlisted ? "Лист ожидания" : "Вы в игре")}</span>
        <p className="kv-when">{gameDate(game.starts_at, locale)}</p><h2>{game.title}</h2>
        <p className="kv-muted">{game.location} · {levelNames[game.level]}</p>
        <a className="kv-secondary player-game-link" href={`${basePath}/game/?code=${game.code}`}>{t("Открыть игру")}</a>
      </article>)}
    </section>}
    <section className="kv-section" aria-label={t("Сыгранные игры")}>
      <div className="kv-stats">{([[stats.played, "Матчей"], [stats.wins, "Побед"], [stats.losses, "Поражений"]] as const).map(([value, label]) => <div key={label}><strong>{value}</strong><small>{t(label)}</small></div>)}</div>
      {stats.draws > 0 && <p className="kv-muted kv-small">{t("Ничьих")}: {stats.draws}</p>}
      {!past.length && <div className="kv-empty"><h2>{t("Сыгранных игр пока нет")}</h2><p>{t("Запишитесь на игру по ссылке организатора. После игры здесь появится счёт.")}</p></div>}
      {past.map(game => <article className="kv-section" key={game.code}>
        <span className="kv-badge">{levelNames[game.level]}</span><h2>{game.title}</h2><p className="kv-muted kv-small">{gameDate(game.starts_at, locale)} · {game.location}</p>
        {!game.matches.length && <p className="kv-muted kv-small">{t("Счёт ещё не внесён.")}</p>}
        {game.matches.map(match => <div className="kv-match" key={match.id}><span>{match.opponents}<small>{t(match.result === "win" ? "Победа" : match.result === "loss" ? "Поражение" : "Ничья")}{match.partner && ` · ${t("Партнёр")}: ${match.partner}`}</small></span><b>{gameScore(match.ours, match.theirs)}</b></div>)}
      </article>)}
    </section>
  </>;
}
