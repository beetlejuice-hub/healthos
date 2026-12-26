/**
 * The look-back (PLAN 243; owner, 2 Dec: "Look back is good", on prototypes/lookback.html — for "see where i slacked the
 * most, if i was really productive or just performative"). From the last two weeks of Tempo blocks: how much of the plan
 * happened each day, what was real work against ticked routines, which part of the day leaks, and the habits that never
 * happen. Plain numbers, no scolding. Pure: the fetch is in tempo-client.
 */

import type { TempoInterval, TempoItem } from "./tempoday";
import { isPaused, isUnplanned, workedMin } from "./tasklog";
import { addDays } from "./time";

export type LbDay = { day: string; plannedMin: number; doneMin: number; logged: boolean; rest: boolean; did: string[]; blocks: number; doneBlocks: number };
export type LbWeek = { plannedMin: number; doneMin: number; timedWorkMin: number; madeMin: number; routines: number };
export type LbPart = { name: string; planned: number; done: number };
export type LbNever = { recId: string; title: string; planned: number; done: number; at: number | null };
export type LookBack = { days: LbDay[]; week: LbWeek; before: LbWeek; parts: LbPart[]; leak: string | null; never: LbNever[]; unlogged: string[] };

const MADE = new Set(["work", "education", "admin", "uni", "study"]);
const counts = (i: TempoItem) => i.kind !== "buffer" && i.kind !== "break" && !i.alongside;
/** What the morning meant for a block: its planned start and length. */
const planAt = (i: TempoItem) => i.planStart ?? i.start;
const planLen = (i: TempoItem) => (isPaused(i) ? i.est! : i.planDur ?? i.dur);

/** The 14 days before `today` (oldest first); `rest`: days he called a rest day. */
export function lookBack(items: TempoItem[], intervals: TempoInterval[], today: string, now: number, rest: string[] = []): LookBack {
  const byDay = new Map<string, TempoItem[]>();
  for (const i of items) if (i.day && i.day < today && i.day >= addDays(today, -14) && counts(i)) byDay.set(i.day, [...(byDay.get(i.day) ?? []), i]);
  const worked = (i: TempoItem) => (i.state === "done" || i.state === "running" ? Math.min(16 * 60, workedMin(i, intervals, now) || (i.state === "done" ? i.dur : 0)) : 0);
  const days: LbDay[] = Array.from({ length: 14 }, (_, k) => {
    const day = addDays(today, k - 14), list = byDay.get(day) ?? [];
    const roots = list.filter((i) => !i.parentId && !isUnplanned(i) && planAt(i) != null);
    const done = list.filter((i) => i.state === "done" || i.state === "running");
    const doneMin = done.reduce((a, i) => a + worked(i), 0);
    return { day, plannedMin: roots.reduce((a, i) => a + planLen(i), 0), doneMin, logged: done.length > 0, rest: rest.includes(day),
      did: [...done].sort((a, b) => worked(b) - worked(a)).map((i) => i.title).filter((t, k, a) => a.indexOf(t) === k).slice(0, 3), blocks: roots.length, doneBlocks: roots.filter((i) => i.state === "done").length };
  });
  const weekOf = (from: number, to: number): LbWeek => {
    const span = days.slice(from, to).filter((d) => !d.rest), ds = new Set(span.map((d) => d.day));
    const list = items.filter((i) => i.day && ds.has(i.day) && counts(i));
    const done = list.filter((i) => i.state === "done" || i.state === "running");
    return {
      plannedMin: span.reduce((a, d) => a + d.plannedMin, 0), doneMin: span.reduce((a, d) => a + d.doneMin, 0),
      timedWorkMin: done.filter((i) => i.category === "work" && intervals.some((v) => v.itemId === i.id && v.kind === "work")).reduce((a, i) => a + worked(i), 0),
      madeMin: done.filter((i) => MADE.has(i.category)).reduce((a, i) => a + worked(i), 0),
      routines: done.filter((i) => i.recurrenceId).length,
    };
  };
  // parts of the day, by when each block was planned: done of planned, two weeks
  const all = days.filter((d) => !d.rest).flatMap((d) => (byDay.get(d.day) ?? []).filter((i) => !i.parentId && planAt(i) != null));
  const part = (name: string, a: number, b: number): LbPart => {
    const p = all.filter((i) => planAt(i)! >= a && planAt(i)! < b);
    return { name, planned: p.length, done: p.filter((i) => i.state === "done").length };
  };
  const parts = [part("Morning", 0, 720), part("Afternoon", 720, 1080), part("Evening", 1080, 1440)];
  const rate = (p: LbPart) => (p.planned ? p.done / p.planned : 1);
  const worst = parts.filter((p) => p.planned >= 6).sort((a, b) => rate(a) - rate(b))[0];
  const leak = worst && rate(worst) < 0.5 && parts.some((p) => p !== worst && rate(p) - rate(worst) >= 0.15) ? worst.name : null;
  // habits that (almost) never happen: planned 5+ times in two weeks, done at most 1 in 7
  const recs = new Map<string, TempoItem[]>();
  for (const i of all) if (i.recurrenceId) recs.set(i.recurrenceId, [...(recs.get(i.recurrenceId) ?? []), i]);
  const never = [...recs.entries()].map(([recId, l]): LbNever => {
    const ats = l.map(planAt).filter((x): x is number => x != null);
    return { recId, title: l.at(-1)!.title, planned: l.length, done: l.filter((i) => i.state === "done").length, at: ats.length ? ats.sort((a, b) => a - b)[Math.floor(ats.length / 2)] : null };
  }).filter((n) => n.planned >= 5 && n.done / n.planned <= 1 / 7).sort((a, b) => a.done / a.planned - b.done / b.planned || b.planned - a.planned).slice(0, 5);
  // days with a plan and nothing logged: can't be judged either way (the last week's, newest first)
  const unlogged = days.slice(7).filter((d) => d.blocks > 0 && !d.logged && !d.rest).map((d) => d.day).reverse();
  return { days, week: weekOf(7, 14), before: weekOf(0, 7), parts, leak, never, unlogged };
}

/** Hours, the way he'd say them: "1¾ h", "25 h", "40 min". */
export function hrs(min: number): string {
  if (min < 55) return `${Math.round(min)} min`;
  const q = Math.round(min / 15) / 4, h = Math.floor(q), f = q - h;
  if (h >= 10) return `${Math.round(min / 60)} h`;
  return `${h || ""}${f === 0.25 ? "¼" : f === 0.5 ? "½" : f === 0.75 ? "¾" : ""}${!h && !f ? "0" : ""} h`;
}

/** "You planned 5⅔ h for every hour you did" — or what stands in for it. */
export function headline(w: LbWeek): { lead: string; num: string | null; tail: string } {
  if (!w.plannedMin && !w.doneMin) return { lead: "Nothing planned or logged this week.", num: null, tail: "" };
  if (!w.doneMin) return { lead: "Nothing logged as done this week, against", num: hrs(w.plannedMin), tail: " planned." };
  const r = w.plannedMin / w.doneMin;
  if (r <= 1.15) return { lead: "You did", num: r < 0.9 ? "more than" : "about", tail: " what you planned." };
  return { lead: "You planned", num: `${r >= 10 ? Math.round(r) : r.toFixed(1).replace(/\.0$/, "")} h`, tail: " for every hour you did." };
}
