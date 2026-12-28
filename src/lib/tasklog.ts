/**
 * Task tracking, done properly (PLAN 238; owner, 2 Dec: "i should be able to set at least timer for when i start a new
 * task. also clicking and reopening, doing a 2nd run, etc, there are so many things that i cant do yet. pls rethink and
 * max effort make a better version of the task logging"). The arithmetic behind the task sheet, the same as Tempo's own
 * (tempo/src/lib/partial.ts, App.tsx addSession/finish/toggleBreak — keep them in step), so a task tracked here reads the
 * same in Tempo:
 *
 * - worked time is the work intervals (breaks don't count);
 * - "Not finished" (Tempo's Partial) keeps what was worked as done and puts the rest — measured against the planned
 *   length — in the next free spot today, as a piece of the same task; with the estimate spent, a fresh 15–60 min;
 * - "Continue" (a 2nd run) is a new piece of the same task, now;
 * - a task's runs are its first piece and every piece pointing at it;
 * - the timer is the block's length from its start, plus the breaks taken: "12 min left", "over by 4";
 * - starting something else pauses a planned task that isn't finished (PLAN 265): what was worked is kept as a done piece
 *   and the rest goes back on the day. Only Done says done.
 * Pure.
 */

import type { TempoInterval, TempoItem } from "./tempoday";

const MIN = 60_000;
export const LENGTHS = [15, 25, 45, 60, 90] as const;

/** Minutes worked on a block: its work intervals; without any, from its actual start to its end (or now). */
export function workedMin(item: TempoItem, intervals: TempoInterval[], now: number): number {
  const own = intervals.filter((i) => i.itemId === item.id && i.kind === "work");
  if (own.length) return Math.round(own.reduce((a, i) => a + Math.max(0, (i.to ?? now) - i.from), 0) / MIN);
  if (!item.actualStart) return 0;
  const end = item.actualEnd ? Date.parse(item.actualEnd) : now;
  return Math.max(0, Math.round((end - Date.parse(item.actualStart)) / MIN));
}

/** Minutes on break inside a block (its break intervals, the open one to now). */
export const breakMin = (item: TempoItem, intervals: TempoInterval[], now: number) =>
  Math.round(intervals.filter((i) => i.itemId === item.id && i.kind === "break").reduce((a, i) => a + Math.max(0, (i.to ?? now) - i.from), 0) / MIN);

/** The open break of a running block, if it's on one. */
export const onBreak = (item: TempoItem, intervals: TempoInterval[]): TempoInterval | null =>
  intervals.find((i) => i.itemId === item.id && i.kind === "break" && i.to == null) ?? null;

/** Tempo's Partial: what the stopped block keeps, and the rest's length (a fresh 15–60 when the estimate is spent). */
export function splitPartial(it: { planDur?: number | null; dur: number }, worked: number): { kept: number; remainder: number; fresh: boolean } {
  const planned = it.planDur ?? it.dur, left = Math.max(0, planned - worked), fresh = left < 5;
  return { kept: Math.max(1, worked), remainder: fresh ? Math.max(15, Math.min(planned, 60)) : Math.ceil(left / 5) * 5, fresh };
}

/** Started without being on the plan: it never had a planned time. */
export const isUnplanned = (i: TempoItem) => i.planStart == null && !!i.actualStart;
/** A piece he switched away from: what was worked is its whole length, less than the task was meant to take. */
export const isStarter = (i: TempoItem) => !!i.parentId && i.notes === "First 10 minutes · Save my day";
export const isPaused = (i: TempoItem) => i.state === "done" && (isStarter(i) || (!!i.actualStart && i.est != null && i.planDur != null && i.planDur === i.dur && i.est > i.planDur));

export const AWAY = { /** Barely begun: as if it never started. */ justBegun: 2, /** This little left is finished. */ left: 10, share: 0.2 } as const;
export type Away = { how: "done" | "back" | "pause"; worked: number; /** What's left of it, in fives. */ left: number };
/**
 * He starts something else while this runs. It used to become done, whatever was left (35 minutes of a 2-hour task gave
 * the whole task's points and lost the other 85). Now: barely begun goes back as it was; a planned task with a real part
 * left is paused, that part kept for later; nearly finished, never planned, fixed or free time is done.
 */
export function switchAway(r: TempoItem, worked: number, free = false): Away {
  const planned = r.planDur ?? r.dur, left = planned - worked;
  if (r.locked || free || r.planStart == null || left < AWAY.left || left < planned * AWAY.share) return { how: "done", worked, left: 0 };
  return { how: worked < AWAY.justBegun ? "back" : "pause", worked, left: worked < AWAY.justBegun ? planned : Math.ceil(left / 5) * 5 };
}

/** The first piece of a task (a piece points at it with parentId). */
export const rootOf = (item: TempoItem, items: TempoItem[]): TempoItem => {
  let cur = item;
  for (let k = 0; k < 10 && cur.parentId; k++) { const p = items.find((i) => i.id === cur.parentId); if (!p) break; cur = p; }
  return cur;
};

/** The same for every piece of a task, also when its first piece is on another day. */
export const taskId = (item: TempoItem, items: TempoItem[]) => { const r = rootOf(item, items); return r.parentId ?? r.id; };

/** A task's pieces in order, which run this one is ("2nd run"), and the minutes worked across all of them. */
export function runsOf(item: TempoItem, items: TempoItem[], intervals: TempoInterval[], now: number): { pieces: TempoItem[]; nth: number; total: number } {
  const root = rootOf(item, items);
  const pieces = items.filter((i) => i.id === root.id || rootOf(i, items).id === root.id)
    .sort((a, b) => (a.actualStart ? Date.parse(a.actualStart) : Infinity) - (b.actualStart ? Date.parse(b.actualStart) : Infinity) || (a.start ?? 9999) - (b.start ?? 9999));
  const ran = pieces.filter((p) => p.actualStart);
  return { pieces, nth: Math.max(1, ran.findIndex((p) => p.id === item.id) + 1), total: ran.reduce((a, p) => a + workedMin(p, intervals, now), 0) };
}
export const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** The timer: minutes left on a running block (negative: over), counting breaks as time it didn't use. Open-ended: null. */
export function timerOf(item: TempoItem, intervals: TempoInterval[], now: number, openEnded = false): { left: number; total: number; worked: number; pct: number } | null {
  if (!item.actualStart || openEnded) return null;
  const worked = workedMin(item, intervals, now);
  return { left: item.dur - worked, total: item.dur, worked, pct: Math.max(0, Math.min(1, worked / Math.max(1, item.dur))) };
}

/** Where the rest of a task goes today: the first gap from `from` that holds it, before the day's end; null if none. */
export function nextGap(items: TempoItem[], len: number, from: number, dayEnd = 24 * 60, exceptId?: string): number | null {
  const busy = items.filter((i) => i.id !== exceptId && i.start != null && i.state !== "skipped" && i.kind !== "buffer" && !i.alongside)
    .map((i) => [i.start!, i.start! + i.dur] as const).sort((a, b) => a[0] - b[0]);
  let at = Math.ceil(from / 5) * 5;
  for (const [a, z] of busy) { if (z <= at) continue; if (a - at >= len) break; at = Math.max(at, Math.ceil(z / 5) * 5); }
  return at + len <= dayEnd ? at : null;
}

/** What the task sheet offers for a block in each state. */
export type TaskAction = "start" | "done" | "partial" | "break" | "back" | "extend" | "earlier" | "unstart" | "continue" | "fix" | "reopen" | "unskip" | "skip" | "move" | "tomorrow" | "length" | "rename" | "delete" | "note" | "steps";
export function actionsFor(state: TempoItem["state"], paused = false): TaskAction[] {
  switch (state) {
    case "running": return paused ? ["back", "done", "partial", "note", "steps"] : ["done", "partial", "break", "extend", "earlier", "unstart", "note", "steps", "rename"];
    case "done": return ["continue", "fix", "reopen", "note", "rename", "delete"];
    case "skipped": return ["unskip", "delete"];
    default: return ["start", "move", "length", "skip", "tomorrow", "note", "steps", "rename", "delete"];
  }
}
