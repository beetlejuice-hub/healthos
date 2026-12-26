/**
 * The top of the Plan page (PLAN 265, part 3): which day, how it's going, and the days around it one tap away. Under each
 * day what it came to: its score once it's over, today's so far, and ahead whether anything's planned.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { stripFrom, stripOf } from "../lib/blocks";
import type { WeekBar } from "../lib/daymark";
import type { DayView } from "./useDayMark";

export const dayNum = (d: string) => Number(d.slice(8));
export const wkday = (d: string, how: "short" | "long" = "short") => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: how });
export type Under = { text: string; kind: "score" | "now" | "plan" | "empty" | "due" };

/** What a day came to, in a word or a number. `n`: how many he planned there, null: not read (too far ahead). */
export function underDay(day: string, today: string, bar: WeekBar | undefined, n: number | null): Under | null {
  if (day <= today) return bar?.state === "score" ? { text: String(bar.score), kind: day === today ? "now" : "score" } : bar?.state === "off" ? { text: "off", kind: "empty" } : day === today ? { text: "today", kind: "now" } : null;
  return n == null ? null : n ? { text: "planned", kind: "plan" } : { text: "empty", kind: "empty" };
}

/** The score, always in sight: a tap says why. */
export function ScorePill({ d, onWhy, big }: { d: DayView; onWhy: () => void; big?: boolean }) {
  if (d.facts.off) return <button type="button" className="ph-pill" data-big={big || undefined} onClick={onWhy}>Day off</button>;
  if (d.waiting || !d.mark) return null;
  const g = d.gap, of = d.planGap ? "your plan" : "your usual";
  const say = d.facts.sick ? "Sick day" : !g ? "so far today" : g.state === "on" ? "on track" : `${g.by} ${g.state}`;
  return (
    <button type="button" className="ph-pill" data-big={big || undefined} aria-label={`Day score ${d.mark.score} of 100, ${say}${g && !d.facts.sick ? (g.state === "ahead" ? ` of ${of}` : g.state === "behind" ? ` ${of}` : "") : ""}. See why`} onClick={onWhy}>
      <b>{d.mark.score}</b><span data-state={d.facts.sick ? undefined : g?.state}>{say}{big && g && g.state !== "on" && !d.facts.sick ? <><br />{g.state === "ahead" ? "of " : ""}{of}</> : null}</span>
    </button>
  );
}

export function DayStrip({ today, view, under, onDay }: { today: string; view: string; under: (day: string) => Under | null; onDay: (day: string) => void }) {
  const box = useRef<HTMLDivElement>(null), first = useRef(true), days = stripOf(today), from = stripFrom(view);
  const go = (smooth: boolean) => {
    const el = box.current, b = el?.querySelector<HTMLElement>(`[data-day="${from}"]`);
    if (el && b) el.scrollTo({ left: b.offsetLeft - (el.firstElementChild as HTMLElement).offsetLeft, behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant" });
  };
  useLayoutEffect(() => { go(!first.current); first.current = false; }, [from, today]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = () => go(false); addEventListener("resize", f); return () => removeEventListener("resize", f); }, [from]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ph-strip" ref={box} role="group" aria-label="Days">
      {days.map((d) => { const u = under(d); return (
        <button key={d} type="button" className="ph-day" data-day={d} aria-current={d === today ? "date" : undefined} aria-pressed={d === view} onClick={() => onDay(d)}
          aria-label={`${new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}${u ? `, ${u.kind === "score" || u.kind === "now" ? (u.text === "today" ? "today" : `score ${u.text}`) : u.text}` : ""}`}>
          <span>{wkday(d)}</span><b>{dayNum(d)}</b><small data-k={u?.kind}>{u?.text ?? " "}</small>
        </button>); })}
    </div>
  );
}
