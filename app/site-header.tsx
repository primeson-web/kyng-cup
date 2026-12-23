"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { usePathname } from "next/navigation";
import "./site-header.css";
import Wordmark from "./wordmark";
import { isSportVisible, visibleSports } from "@/lib/sports";
import { siteBasePath } from "@/lib/player-account";
import { useLanguage } from "./i18n";
import LanguageSelect from "./language-select";

function LiveMatchDot() {
  const [live, setLive] = useState(false);
  const { language } = useLanguage();
  useEffect(() => {
    let disposed = false;
    let fetching = false;
    let pending = false;
    async function refresh() {
      if (disposed || document.visibilityState === "hidden") return;
      if (fetching) { pending = true; return; }
      fetching = true;
      try {
        do {
          pending = false;
          const results = await Promise.all((["matches", "group_matches"] as const).map(table =>
            supabase.from(table).select("id,tournaments!inner(id)").eq("status", "live")
              .eq("tournaments.is_test", false).in("tournaments.status", ["published", "live"])
              .in("tournaments.sport", visibleSports).limit(1)
          ));
          if (!disposed && results.every(result => !result.error)) {
            setLive(results.some(result => Boolean(result.data?.length)));
          }
        } while (!disposed && pending);
      } finally {
        fetching = false;
      }
    }
    const channel = supabase.channel("header-live-matches");
    for (const table of ["matches", "group_matches", "tournaments"]) {
      channel.on("postgres_changes", { event: "*", schema: "public", table }, refresh);
    }
    channel.subscribe(status => { if (status === "SUBSCRIBED") void refresh(); });
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      void supabase.removeChannel(channel);
    };
  }, []);
  if (!live) return null;
  const label = language === "uk" ? "Матч наживо" : language === "de" ? "Spiel läuft" : "Match in progress";
  return <span className="header-live-dot" role="img" aria-label={label} title={label} />;
}

export default function SiteHeader() {
  const pathname = usePathname();
  const { language, t } = useLanguage();
  const basePath = siteBasePath(pathname);
  const path = pathname.slice(basePath.length).replace(/\/+$/, "") || "/";
  if (path === "/profile" || path === "/game" || path === "/auth/callback") return null;
  const links = [
    { path: "/", label: t("home"), visible: true },
    { path: "/tennis", label: t("tennis"), visible: isSportVisible("tennis") },
    { path: "/padel", label: t("padel"), visible: isSportVisible("padel") },
    { path: "/bracket", label: language === "uk" ? "Сітка" : language === "de" ? "Turnierbaum" : "Bracket", visible: true },
    { path: "/gallery", label: { en: "Gallery", uk: "Галерея", de: "Galerie", ru: "Галерея" }[language], visible: true },
    // My KYNG is temporarily hidden from navigation; the page itself stays available.
    { path: "/profile", label: { en: "My KYNG", uk: "Мій KYNG", de: "Mein KYNG", ru: "Мой KYNG" }[language], visible: false },
  ].filter(link => link.visible);

  return (
    <header className="global-header">
      <a className="brand" href={`${basePath}/`} aria-label="KYNG CUP home"><Wordmark /></a>
      <nav aria-label="Main navigation">
        {links.map(link => <a key={link.path} href={`${basePath}${link.path === "/" ? "/" : `${link.path}/`}`}
          aria-current={path === link.path ? "page" : undefined}>{link.label}{link.path === "/bracket" && <LiveMatchDot />}</a>)}
      </nav>
      <LanguageSelect />
    </header>
  );
}
