import type { Metadata } from "next";
import "../profile/profile.css";

export const metadata: Metadata = {
  title: "Join the game — KYNG CUP",
  description: "Take your place in a KYNG CUP game in Vienna.",
  robots: { index: false, follow: false },
};

export default function GameLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
