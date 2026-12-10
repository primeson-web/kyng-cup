"use client";
import "./winner-celebration.css";
import { useEffect, useRef, useState } from "react";
import type { Language } from "../i18n";

type Winner = { id: string; name: string; player_one: string; player_two: string };

const copy: Record<Language, { label: string; close: string; replay: string; congrats: string }> = {
  en: { label: "Champions", close: "Close", replay: "Replay the celebration", congrats: "Congratulations!" },
  uk: { label: "Чемпіони", close: "Закрити", replay: "Салют ще раз", congrats: "Вітаємо!" },
  de: { label: "Champions", close: "Schließen", replay: "Feier noch einmal", congrats: "Herzlichen Glückwunsch!" },
  ru: { label: "Чемпионы", close: "Закрыть", replay: "Салют ещё раз", congrats: "Поздравляем!" },
};

const storageKey = (tournamentId: string, winnerId: string) => `kyng-cup:celebrated:${tournamentId}:${winnerId}`;
const palette = ["#d78f6b", "#bb5c32", "#f4f1eb", "#e9c46a", "#9fc6a8", "#ffffff"];

type Particle = { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; color: string; size: number; rocket?: boolean; trail: [number, number][] };

/** Fireworks in a small 3D scene: particles live in x/y/z, the camera slowly turns and each point is projected with perspective. */
function runFireworks(canvas: HTMLCanvasElement, duration: number) {
  const context = canvas.getContext("2d");
  if (!context) return () => {};
  const ctx = context;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  let width = 0, height = 0;
  const resize = () => {
    width = canvas.clientWidth; height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  };
  resize();
  window.addEventListener("resize", resize);
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const sparksPerBurst = small ? 70 : 120;
  const particles: Particle[] = [];
  const start = performance.now();
  let last = start, nextRocket = start, frame = 0;
  const rand = (a: number, b: number) => a + Math.random() * (b - a);

  function launch() {
    // Start below the screen and burst in the upper part, above the champion card on phones.
    const scale = sceneScale(), bottom = height * .62 / scale, apex = -height * rand(small ? .08 : .02, small ? .3 : .22) / scale;
    const spread = width * .42 / scale;
    particles.push({ x: rand(-spread, spread), y: bottom, z: rand(-200, 200), vx: rand(-20, 20), vy: -Math.sqrt(2 * 260 * (bottom - apex)), vz: rand(-20, 20), life: 0, max: 4, color: "#f4f1eb", size: 2.2, rocket: true, trail: [] });
  }
  function burst(origin: Particle) {
    const color = palette[Math.floor(Math.random() * palette.length)];
    const accent = palette[Math.floor(Math.random() * palette.length)];
    const speed = rand(170, 260);
    for (let i = 0; i < sparksPerBurst; i++) {
      // Evenly spread directions on a sphere (golden spiral).
      const k = (i + .5) / sparksPerBurst, phi = Math.acos(1 - 2 * k), theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const v = speed * rand(.85, 1.05);
      particles.push({ x: origin.x, y: origin.y, z: origin.z, vx: Math.sin(phi) * Math.cos(theta) * v, vy: Math.cos(phi) * v, vz: Math.sin(phi) * Math.sin(theta) * v, life: 0, max: rand(1.4, 2.1), color: i % 5 ? color : accent, size: rand(1.4, 2.4), trail: [] });
    }
  }
  function sceneScale() { return small ? Math.max(Math.min(width, height) / 900, width / 560) : Math.min(width, height) / 760; }
  function project(p: { x: number; y: number; z: number }, angle: number) {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const x = p.x * cos - p.z * sin, z = p.x * sin + p.z * cos;
    const depth = 900 / (900 + z);
    const scale = sceneScale();
    return { sx: width / 2 + x * depth * scale, sy: height * .38 + p.y * depth * scale, depth };
  }
  function tick(now: number) {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    const elapsed = now - start;
    if (elapsed < duration - 1800 && now >= nextRocket) { launch(); if (Math.random() < .45) launch(); nextRocket = now + rand(380, 720); }
    const angle = elapsed / 9000;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = "lighter";
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.rocket) {
        p.vy += 260 * dt;
        if (p.vy > -30) { burst(p); particles.splice(i, 1); continue; }
      } else {
        p.vx *= 1 - 1.4 * dt; p.vy *= 1 - 1.4 * dt; p.vz *= 1 - 1.4 * dt; p.vy += 70 * dt;
        if (p.life >= p.max) { particles.splice(i, 1); continue; }
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const { sx, sy, depth } = project(p, angle);
      p.trail.push([sx, sy]); if (p.trail.length > (p.rocket ? 10 : 6)) p.trail.shift();
      const fade = p.rocket ? 1 : Math.max(0, 1 - p.life / p.max);
      const twinkle = p.rocket ? 1 : .75 + .25 * Math.sin((p.life + i) * 18);
      ctx.globalAlpha = fade * twinkle;
      ctx.strokeStyle = p.color; ctx.lineWidth = p.size * depth; ctx.lineCap = "round";
      ctx.beginPath(); p.trail.forEach(([tx, ty], index) => index ? ctx.lineTo(tx, ty) : ctx.moveTo(tx, ty)); ctx.stroke();
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(sx, sy, p.size * depth * 1.1, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (elapsed < duration || particles.length) frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", resize); };
}

export function WinnerCelebration({ tournamentId, winner, language, year, replayKey }: { tournamentId: string; winner: Winner; language: Language; year?: string; replayKey: number }) {
  const text = copy[language] ?? copy.en;
  const canvas = useRef<HTMLCanvasElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(() => {
    if (typeof window === "undefined") return false;
    try { return !window.localStorage.getItem(storageKey(tournamentId, winner.id)); } catch { return true; }
  });
  const [lastReplay, setLastReplay] = useState(replayKey);
  if (replayKey !== lastReplay) { setLastReplay(replayKey); setOpen(true); }

  useEffect(() => {
    if (!open) return;
    try { window.localStorage.setItem(storageKey(tournamentId, winner.id), new Date().toISOString()); } catch { /* Shown again next time when storage is blocked. */ }
    closeButton.current?.focus({ preventScroll: true });
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stop = !reduced && canvas.current ? runFireworks(canvas.current, 9000) : () => {};
    const timer = window.setTimeout(() => setOpen(false), reduced ? 6000 : 11000);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => { stop(); window.clearTimeout(timer); window.removeEventListener("keydown", onKey); };
  }, [open, tournamentId, winner.id]);

  if (!open) return null;
  return <div className="winner-celebration" role="dialog" aria-modal="true" aria-labelledby="winner-celebration-name">
    <button type="button" className="winner-celebration__backdrop" tabIndex={-1} aria-label={text.close} onClick={() => setOpen(false)} />
    <canvas ref={canvas} aria-hidden="true" />
    <div className="winner-celebration__card">
      <span className="winner-celebration__crown" aria-hidden="true">♛</span>
      <p>{text.label}</p>
      <h2 id="winner-celebration-name">{winner.name}</h2>
      <small>{winner.player_one} · {winner.player_two}</small>
      <strong>{text.congrats}</strong>
      <b>KYNG CUP{year ? ` · ${year}` : ""}</b>
      <button ref={closeButton} type="button" onClick={() => setOpen(false)}>{text.close}</button>
    </div>
  </div>;
}

export function replayLabel(language: Language) { return (copy[language] ?? copy.en).replay; }
