/**
 * The Plan page's day (PLAN 258; owner, 9 Dec: "add a page before today, that only has the day as a calendar and all the
 * habits, tasks i have lined up. ill do time blocking mostly so the specifics go into the block … keep it simple so i can
 * follow easily and wont give up on it. and so i can focus on one thing at a time"). Pure: what's on now, the column's
 * hours, each block's place in it, and the tray of what's lined up without a time.
 */
import { lanesOf } from "./daycal";
import { isFree } from "./dayfacts";
import type { TempoItem } from "./tempoday";
import { addDays } from "./time";

const key = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");

/** Pixels per minute on the phone's column (PLAN 265): from now to bedtime fits a screen, and a 15-minute block still holds its name. */
export const PX = 0.88;
/** The least height that still holds a name, in px. */
const THIN = 14;

/** Blocks on the column: tasks and breaks with a time, not skipped. */
export const onColumn = (items: TempoItem[]) => items.filter((i) => i.start != null && i.state !== "skipped" && i.kind !== "buffer");

/** The column's hours: the day's set start to its plan end, stretched to hold every block and now, on whole hours. */
export function hoursOf(items: TempoItem[], dayStartMin: number, planEndMin: number, nowMin: number | null): { from: number; to: number } {
  let a = dayStartMin, z = Math.max(planEndMin, dayStartMin + 60);
  for (const i of onColumn(items)) { a = Math.min(a, i.start!); z = Math.max(z, i.start! + i.dur); }
  if (nowMin != null) { a = Math.min(a, nowMin); z = Math.max(z, nowMin + 30); }
  return { from: Math.max(0, Math.floor(a / 60) * 60), to: Math.min(24 * 60, Math.ceil(z / 60) * 60) };
}

export type Laid = { item: TempoItem; top: number; height: number; lane: number; lanes: number };
/** Each block's top and height in px from the column's first hour; overlaps side by side; an alongside block keeps its own lane. */
export function layOut(items: TempoItem[], from: number, px = PX): Laid[] {
  // one too short to hold its name takes the room it's drawn in: the block right after it goes beside it, not over it.
  // A quarter of an hour is always room enough: in the week's small scale it's drawn thinner instead of halving its neighbour
  const on = onColumn(items), starts = on.map((b) => b.start!).sort((a, b) => a - b);
  const spans = on.map((b) => ({ b, a: b.start!, z: b.start! + Math.max(Math.min(15, Math.floor((THIN - 1) / px)), b.dur) }));
  return lanesOf(spans).map((p) => {
    const next = starts.find((s) => s >= p.b.start! + Math.max(15, p.b.dur)), room = next == null ? THIN : Math.max(9, (next - p.b.start!) * px - 1);
    return { item: p.b, top: (p.a - from) * px, height: Math.max(Math.min(THIN, room), Math.max(5, p.b.dur) * px - 2), lane: p.lane, lanes: p.lanes };
  });
}

/** A tap at `y` px down the column → minutes of the day, on the 5 minutes. */
export const minAt = (y: number, from: number, px = PX) => Math.round((from + y / px) / 5) * 5;

/** The hour the column opens at: the one we're in (or the one a block that's still on began in); on another day its first block's. */
export function openAt(items: TempoItem[], nowMin: number | null, dayStartMin: number): number {
  const on = onColumn(items), hour = (m: number) => Math.floor(m / 60) * 60;
  if (nowMin == null) return hour(Math.min(dayStartMin, ...on.map((i) => i.start!)));
  const live = on.filter((i) => (i.state === "running" || i.state === "planned") && i.start! <= nowMin && nowMin < i.start! + i.dur).map((i) => i.start!);
  // a long one that began hours ago doesn't push the rest of the day off the screen
  return Math.max(hour(nowMin) - 120, hour(Math.min(nowMin, ...live)));
}

/** "4 done, 1 missed": what's above the hour the column opens at. */
export function earlierOf(items: TempoItem[], nowMin: number): { done: number; missed: number } {
  const t = items.filter((i) => i.kind === "task" && i.start != null && !i.alongside && i.start < nowMin);
  return { done: t.filter((i) => i.state === "done").length, missed: t.filter((i) => i.state === "planned" && i.start! + Math.max(i.dur, 15) <= nowMin).length };
}

/** Monday to Sunday around `day`. */
export function weekOf(day: string): string[] {
  const back = (new Date(`${day}T12:00:00`).getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, k) => addDays(day, k - back));
}
/** Two weeks back and two ahead, for the strip of days, whole weeks. */
export const stripOf = (today: string): string[] => { const mon = weekOf(today)[0]; return Array.from({ length: 35 }, (_, k) => addDays(mon, k - 14)); };
/** The strip's first day on screen: Monday, or later in the week when that's what it takes to show the day after too (planning Monday on a Sunday). */
export function stripFrom(day: string): string {
  const w = weekOf(day), k = w.indexOf(day);
  return k < 6 ? w[0] : addDays(w[0], 1);
}
/** What he put on a day ahead: tasks with or without a time; a habit's own copy isn't a plan. */
export const plannedOn = (items: TempoItem[]) => items.filter((i) => i.kind === "task" && i.state !== "skipped" && !i.recurrenceId && !i.parentId);

export type NowCard =
  | { k: "running"; item: TempoItem }
  | { k: "due"; item: TempoItem; late: number } // its time came and it hasn't started
  | { k: "next"; item: TempoItem; inMin: number }
  | { k: "free" }; // nothing left with a time

/** The one thing the Now card holds: what's running, else what's due, else what's next. */
export function nowCard(items: TempoItem[], nowMin: number): NowCard {
  const run = items.find((i) => i.state === "running" && !i.alongside) ?? items.find((i) => i.state === "running");
  if (run) return { k: "running", item: run };
  const planned = items.filter((i) => i.state === "planned" && i.start != null && i.kind === "task" && !i.alongside).sort((a, b) => a.start! - b.start!);
  // due: started within its own time, or up to 15 min after it ended (later than that it's missed, in the tray)
  const due = planned.find((i) => i.start! <= nowMin && nowMin < i.start! + Math.max(i.dur, 15));
  if (due) return { k: "due", item: due, late: nowMin - due.start! };
  const next = planned.find((i) => i.start! > nowMin);
  return next ? { k: "next", item: next, inMin: next.start! - nowMin } : { k: "free" };
}

const ROUTINE = /\b(morning|evening|night)\b.*\broutine\b|\bwind(ing)?[ -]?down\b/i;
export type Tray = { item: TempoItem; why: "no time" | "missed" | "earlier" | "habit" | "today" };
/**
 * What's lined up without a time: today's tasks with no set time and earlier days' waiting ones, habits not yet placed,
 * today's blocks whose time went by without a start, and earlier days' leftovers. Each once; habits first.
 */
/** Planning a day ahead (PLAN 264: "me at night"): what's lined up there, what waits with no time, and what today and the
 *  days before left undone — habits stay out, they have their own copy each day. */
export function trayAhead(there: TempoItem[], todays: TempoItem[], waiting: TempoItem[], left: TempoItem[], nowMin: number): Tray[] {
  const has = new Set(there.map((i) => i.id)), habits = new Set(todays.filter((i) => i.recurrenceId).map((i) => i.id));
  // a lunch or a break missed today isn't work left over, and the rest of a habit belongs to its own day
  const not = (l: TempoItem[]) => l.filter((i) => !has.has(i.id) && !i.recurrenceId && !(i.parentId && habits.has(i.parentId)) && !isFree(i));
  const over = trayOf(not(todays), [], [], nowMin).map((x): Tray => ({ item: x.item, why: "today" }));
  // one chip a name, and none for what's on that day already
  const names = new Set(there.filter((i) => i.start != null || i.state !== "planned").map((i) => key(i.title)));
  const own = trayOf(there, [], [], -1);
  own.forEach((x) => names.add(key(x.item.title)));
  return [...own, ...[...trayOf([], not(waiting), [], -1), ...over, ...trayOf([], [], not(left), -1)].filter((x) => { const k = key(x.item.title); if (names.has(k)) return false; names.add(k); return true; })];
}
export function trayOf(items: TempoItem[], waiting: TempoItem[], left: TempoItem[], nowMin: number): Tray[] {
  const out: Tray[] = [], seen = new Set<string>();
  const add = (item: TempoItem, why: Tray["why"]) => { if (!seen.has(item.id)) { seen.add(item.id); out.push({ item, why }); } };
  const open = (i: TempoItem) => i.state === "planned" && i.kind === "task";
  for (const i of items) if (open(i) && i.start == null && i.recurrenceId) add(i, "habit");
  for (const i of items) if (open(i) && i.start == null) add(i, "no time");
  for (const i of waiting) if (open(i)) add(i, "no time");
  for (const i of items) if (open(i) && i.start != null && !i.alongside && !isFree(i) && i.start + Math.max(i.dur, 15) <= nowMin) add(i, "missed");
  // an old day's lunch or morning routine isn't work left over, and one lined up already isn't lined up twice
  const names = new Set([...out.map((x) => x.item), ...items].map((i) => key(i.title)));
  for (const i of left) if (open(i) && !isFree(i) && !ROUTINE.test(i.title) && !names.has(key(i.title))) { names.add(key(i.title)); add(i, "earlier"); }
  return out;
}

/** Habits today: placed or not, how many are done. */
export function habitCount(items: TempoItem[]): { done: number; all: number } {
  const h = items.filter((i) => i.recurrenceId && i.state !== "skipped");
  return { done: h.filter((i) => i.state === "done").length, all: h.length };
}

/** "25 min", "1 h 5", "in 3 h". */
export const short = (m: number) => { const n = Math.max(0, Math.round(m)); return n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60}` : ""}`; };
