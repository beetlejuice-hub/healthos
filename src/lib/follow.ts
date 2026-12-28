/** PLAN 267. All suggestions are previews. Only place work in genuinely free time. */
import { isFree } from "./dayfacts";
import { usualDay } from "./daycopy";
import { isPaused, workedMin } from "./tasklog";
import type { TempoInterval, TempoItem } from "./tempoday";
import { addDays } from "./time";

export type Bounds = { dayStartMin: number; planEndMin: number };
export type Slot = { day: string; start: number; dur: number };
export type Booking = Slot & { title: string; cat: string; item?: TempoItem };
export type Choice = { title: string; cat: string; dur: number; from: number; item?: TempoItem };
const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
export const sameTitle = (a: string, b: string) => key(a) === key(b);
export const occupied = (i: TempoItem) => !i.alongside && i.state !== "skipped" && i.start != null;
export const overlaps = (a: Slot, b: Slot) => a.day === b.day && a.start < b.start + b.dur && b.start < a.start + a.dur;
export function freeSlot(items: TempoItem[], day: string, from: number, end: number, dur: number, it?: TempoItem): Slot | null {
  if (dur <= 0 || !Number.isFinite(dur) || (it?.dueDate && it.dueDate < day)) return null;
  let start = Math.ceil(Math.max(0, from, it?.windowStart ?? 0) / 5) * 5;
  const limit = Math.min(end, 1440, it?.windowEnd ?? 1440, it?.dueDate === day ? (it.dueTimeMin ?? 1440) : 1440);
  for (const i of items.filter(occupied).sort((a, b) => a.start! - b.start!)) {
    if (i.start! >= start + dur) break;
    start = Math.max(start, Math.ceil((i.start! + i.dur) / 5) * 5);
  }
  return start + dur <= limit ? { day, start, dur } : null;
}

/** A written step takes precedence over these small, local fallbacks. */
export function openingStep(it: TempoItem) {
  const step = it.steps?.find((s) => !s.done && s.t.trim());
  if (step) return step.t;
  if (/\b(edit|cut|editing)\b/i.test(it.title)) return "Pick the opening shot and make the first cut";
  if (/\b(script|article|draft|write)\b/i.test(it.title)) return "Write the first three lines";
  if (/\b(inbox|email|emails)\b/i.test(it.title)) return "Reply to the most important message";
  if (/\b(read|reading)\b/i.test(it.title)) return "Read the first two pages";
  return "Start the smallest part you can finish in 10 minutes";
}

export const movable = (i: TempoItem) =>
  i.state === "planned" && !i.locked && !i.alongside && i.kind === "task" && !i.recurrenceId && !i.actualStart && !i.openEnded && !isFree(i);
export function rescue(it: TempoItem, today: TempoItem[], tomorrow: TempoItem[], day: string, now: number, bed: number, bounds: Bounds) {
  const others = today.filter((i) => i.id !== it.id),
    end = Math.min(bed, bounds.planEndMin, 1440);
  const next = addDays(day, 1);
  const later = (dur: number) =>
    tomorrow.some((i) => i.state !== "skipped" && sameTitle(i.title, it.title))
      ? null
      : freeSlot(tomorrow, next, bounds.dayStartMin, end, dur, it);
  const canStart =
    now + 10 <= end &&
    now >= (it.windowStart ?? 0) &&
    now + 10 <= (it.windowEnd ?? 1440) &&
    !others.some((i) => i.state === "running" || (occupied(i) && i.start! < now + 10 && i.start! + i.dur > now));
  if (!movable(it) || it.day !== day || it.dur < 15) return { rest: null, whole: null };
  const rest = !canStart ? null : (freeSlot(others, day, now + 10, end, it.dur - 10, it) ?? later(it.dur - 10));
  return { rest, whole: later(it.dur) };
}

/** A median of completed, independently tracked sessions. Never substitute planned minutes. */
export function typical(title: string, cat: string, past: TempoItem[], intervals: TempoInterval[]) {
  const times = past
    .filter(
      (i) =>
        i.kind === "task" &&
        i.category === cat &&
        sameTitle(i.title, title) &&
        i.state === "done" &&
        !i.parentId &&
        !isPaused(i) &&
        !i.alongside &&
        !past.some((j) => j.parentId === i.id),
    )
    .map((i) => {
      const own = intervals.filter((v) => v.itemId === i.id);
      if (own.some((v) => v.to == null) || (!own.some((v) => v.kind === "work") && !i.actualEnd)) return 0;
      return workedMin(i, own, 0);
    })
    .filter((t) => t >= 5 && t <= 480)
    .sort((a, b) => a - b);
  const n = times.length;
  if (n < 3) return null;
  return { dur: Math.round((times[(n - 1) >> 1] + times[n >> 1]) / 10) * 5, n };
}

export function eveningRows(today: TempoItem[], tomorrow: TempoItem[], past: TempoItem[], day: string, bounds: Bounds) {
  const rows: Choice[] = [];
  const add = (r: Choice) => {
    if (!tomorrow.some((i) => i.state !== "skipped" && sameTitle(i.title, r.title)) && !rows.some((i) => sameTitle(i.title, r.title)))
      rows.push(r);
  };
  for (const item of today.filter(movable)) add({ title: item.title, cat: item.category, dur: item.dur, from: bounds.dayStartMin, item });
  for (const r of usualDay(addDays(day, 1), tomorrow, past, day)) add({ title: r.title, cat: r.cat, dur: r.dur, from: r.start });
  return rows;
}
export function fitChoices(rows: Choice[], there: TempoItem[], day: string, bounds: Bounds) {
  const blocked = [...there],
    bookings: Booking[] = [],
    left: string[] = [];
  for (const r of rows) {
    const s =
      freeSlot(blocked, day, Math.max(bounds.dayStartMin, r.from), bounds.planEndMin, r.dur, r.item) ??
      freeSlot(blocked, day, bounds.dayStartMin, bounds.planEndMin, r.dur, r.item);
    if (!s) {
      left.push(r.title);
      continue;
    }
    bookings.push({ ...r, ...s });
    blocked.push({ ...s, id: "preview", title: r.title, category: r.cat, kind: "task", state: "planned" });
  }
  return { bookings, left };
}

export const suggestions = {
  move: { title: "Walk", cat: "health", dur: 20, from: 13 * 60, verb: "Add walk" },
  protein: { title: "Plan protein for lunch", cat: "food", dur: 10, from: 11 * 60 + 30, verb: "Add lunch prep" },
  night: { title: "Wind down", cat: "rest", dur: 20, from: 0, verb: "Add wind-down" },
};
export type Suggestion = keyof typeof suggestions;
export function openings(id: Suggestion, items: TempoItem[], day: string, bounds: Bounds): Booking[] {
  const r = suggestions[id],
    end = bounds.planEndMin;
  const lunch = items.find((i) => occupied(i) && /^lunch\b/i.test(i.title));
  const from = id === "night" ? end - 90 : id === "move" && lunch ? lunch.start! + lunch.dur : r.from;
  const out: Booking[] = [];
  for (let m = Math.max(from, bounds.dayStartMin); m + r.dur <= end; m += 30) {
    const s = freeSlot(items, day, m, end, r.dur);
    if (s && !out.some((b) => overlaps(b, s))) out.push({ ...r, ...s });
  }
  return id === "night" ? out.reverse() : out;
}
