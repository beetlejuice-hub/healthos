/**
 * Cards that get out of the way (PLAN 236; owner, 1 Dec: "i should be able to close things like these or like default to
 * collapsed after watching it so today page becomes simpler. make the page dynamic"). A card that's information, not an
 * action, shows open the first time today; once it's been on screen for a few seconds it's "seen", and from then on it
 * comes back folded to one line (its title and a short summary — tap to open). ✕ puts it away until tomorrow. Kept per
 * card, per day, on this phone; a new day starts fresh. A card whose content changes (`version`) opens again.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { localDay } from "../lib/time";

type Mark = { day: string; v: string; state: "seen" | "away" };
const read = (id: string): Mark | null => { try { return JSON.parse(localStorage.getItem(`healthos.fold.${id}`) ?? "null") as Mark | null; } catch { return null; } };
const write = (id: string, m: Mark) => { try { localStorage.setItem(`healthos.fold.${id}`, JSON.stringify(m)); } catch { /* private */ } };
export const SEEN_MS = 4000;

export function Fold({ id, title, summary, version = "", tone, children }: { id: string; title: string; summary: string; version?: string; tone?: "warn" | "good"; children: ReactNode }) {
  const day = localDay(Date.now());
  const [mark, setMark] = useState<Mark | null>(() => { const m = read(id); return m && m.day === day && m.v === version ? m : null; });
  const [open, setOpen] = useState(() => !mark || mark.state !== "seen");
  const box = useRef<HTMLDivElement>(null);
  // seen: on screen for a few seconds while open → next time, folded
  useEffect(() => {
    if (mark || !box.current || typeof IntersectionObserver === "undefined") return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !t) t = setTimeout(() => { const m: Mark = { day, v: version, state: "seen" }; write(id, m); setMark(m); }, SEEN_MS);
      if (!e.isIntersecting && t) { clearTimeout(t); t = null; }
    }, { threshold: 0.5 });
    io.observe(box.current);
    return () => { io.disconnect(); if (t) clearTimeout(t); };
  }, [mark, id, day, version]);
  if (mark?.state === "away") return null;
  const away = () => { const m: Mark = { day, v: version, state: "away" }; write(id, m); setMark(m); };
  if (!open) return (
    <div ref={box} className="card fold-line" data-fold={id} data-tone={tone}>
      <button type="button" className="fold-head" aria-expanded="false" onClick={() => setOpen(true)}><b>{title}</b><span>{summary}</span><i aria-hidden="true">▾</i></button>
      <button type="button" className="fold-x" aria-label={`Put ${title} away until tomorrow`} onClick={away}>✕</button>
    </div>
  );
  // open: the card as it is, with two small controls in its corner
  return (
    <div ref={box} className="fold-open" data-fold={id}>
      <div className="fold-ctl">
        <button type="button" aria-label={`Fold ${title}`} aria-expanded="true" onClick={() => { const m: Mark = { day, v: version, state: "seen" }; write(id, m); setMark(m); setOpen(false); }}>▴</button>
        <button type="button" aria-label={`Put ${title} away until tomorrow`} onClick={away}>✕</button>
      </div>
      {children}
    </div>
  );
}
