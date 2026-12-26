/**
 * Planning tomorrow in two taps (PLAN 265, part 2; owner: he plans "me at night", and wants it "easy to change and add
 * tasks"). A day ahead can be filled from today's plan, or from what that weekday usually holds, with anything left out
 * by a tap first. Pure: what's offered, and where each lands around what's on that day already.
 */
import { isScroll } from "./dayfacts";
import { nextGap } from "./tasklog";
import type { TempoItem } from "./tempoday";
import { addDays } from "./time";

export type CopyRow = { title: string; cat: string; start: number; dur: number; /** Off to begin with: a one-off that's done. */ on: boolean };

const key = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");
const planOf = (i: TempoItem) => i.planStart ?? i.start;
/** Meant to happen that day, by him: not a habit (each day gets its own), not the rest of another block, not skipped, not scrolling or a thing he fell into. */
const meant = (i: TempoItem) => i.kind === "task" && i.start != null && !i.recurrenceId && !i.parentId && !i.alongside && i.state !== "skipped" && !(i.actualStart && i.planStart === null) && !isScroll(i);
const rowOf = (i: TempoItem, on: boolean): CopyRow => ({ title: i.title, cat: i.category, start: planOf(i)!, dur: Math.max(5, i.est ?? i.planDur ?? i.dur), on });

/** One of each name, in the day's order, without what the day has already. */
function tidy(rows: CopyRow[], there: TempoItem[]): CopyRow[] {
  const seen = new Set(there.filter((i) => i.state !== "skipped").map((i) => key(i.title)));
  return rows.sort((a, b) => a.start - b.start).filter((r) => { const k = key(r.title); if (seen.has(k)) return false; seen.add(k); return true; });
}

/** How many of the days looked back on had it on the plan. */
function daysWith(past: TempoItem[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const i of past) if (i.day && meant(i)) { const k = key(i.title); out.set(k, (out.get(k) ?? new Set()).add(i.day)); }
  return out;
}

/** Today's plan, at the times it was meant for. A small one that's done and wasn't on any day
 *  before ("Call the bank") is off to begin with; a long one (deep work, a run) is worth another day. */
export function sameAsToday(todays: TempoItem[], there: TempoItem[], past: TempoItem[]): CopyRow[] {
  const days = daysWith(past);
  return tidy(todays.filter(meant).map((i) => rowOf(i, i.state !== "done" || (i.planDur ?? i.dur) >= 30 || days.has(key(i.title)))), there);
}

/** What `day`'s weekday usually holds: on it both last weeks, or last week and on two more days.
 *  For a day further ahead, "last week" is the last one that's over (next week's Thursday looks at last Thursday). */
export function usualDay(day: string, there: TempoItem[], past: TempoItem[], today = day): CopyRow[] {
  let last = addDays(day, -7);
  while (last >= today) last = addDays(last, -7);
  const days = daysWith(past), before = addDays(last, -7);
  const usual = (i: TempoItem) => { const d = days.get(key(i.title)); return !!d && (d.has(before) || d.size >= 3); };
  return tidy(past.filter((i) => i.day === last && meant(i) && usual(i)).map((i) => rowOf(i, true)), there);
}

/** Where they go: each at its own time, or the first free one after it; what no longer fits before the day's end is named. */
export function placeCopies(rows: CopyRow[], there: TempoItem[], dayEnd: number): { put: { title: string; cat: string; start: number; dur: number }[]; left: string[] } {
  const items = [...there], put: { title: string; cat: string; start: number; dur: number }[] = [], left: string[] = [];
  for (const r of [...rows].sort((a, b) => a.start - b.start)) {
    const own = Math.round(r.start), free = nextGap(items, r.dur, own, 24 * 60);
    // its own minute when that's free (07:32 stays 07:32)
    const clash = items.some((i) => i.start != null && i.state !== "skipped" && i.kind !== "buffer" && !i.alongside && i.start < own + r.dur && i.start + i.dur > own);
    const at = clash ? free : own;
    if (at == null || (at !== own && at + r.dur > Math.max(dayEnd, own + r.dur))) { left.push(r.title); continue; }
    put.push({ title: r.title, cat: r.cat, start: at, dur: r.dur });
    items.push({ id: `new:${put.length}`, title: r.title, category: r.cat, kind: "task", start: at, dur: r.dur, state: "planned" });
  }
  return { put, left };
}
