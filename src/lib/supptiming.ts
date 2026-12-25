/**
 * When to remind a slot's stack: at the meal, not at a fixed clock time (PLAN 261; owner, 15 Dec: "add smart timing,
 * like after break lunch or during, remind me to take vitamins"). Evidence, best first:
 *  1. food logged in that slot today → 15 min after the log (you're eating: vitamins with it);
 *  2. a Tempo block today in that slot that's a meal ("lunch", "ebéd"…) or a break of 20+ min → 10 min into it (during);
 *  3. your usual meal in that slot: the median of the first food log in it over the last 21 logged days (5+ days) → +15;
 *  4. none of these → the slot's fixed time + 30 min (as before).
 * Pure.
 */

import type { Entry, Slot, Supplement } from "./types";
import { SLOTS, answerSlot, slotOf, slotsOf } from "./types";
import { addDays, localDay, minuteOfDay } from "./time";
import { dueOn } from "./schedule";

export type MealBlock = { title: string; start: number; dur: number; kind?: string };
export type SuppTime = { min: number; why: "ate" | "block" | "usual" | "fixed"; block?: string };

export const TIMING = {
  afterFood: 15,
  intoBlock: 10,
  minBreak: 20,
  afterUsual: 15,
  fixedAfter: 30,
  lookbackDays: 21,
  minDays: 5,
};

/** A meal by its name, English or Hungarian ("Lunch", "Ebédszünet", "eat", "breakfast", "vacsora"…). */
const MEAL = /\b(lunch|breakfast|brunch|dinner|supper|meal|eat|eating)\b|eb[ée]d|reggeli|vacsor|uzsonn|tízórai|tizorai|kaja|\beszem\b|\benni\b/i;
export const isMeal = (title: string) => MEAL.test(title);

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };

/** Minute of day of the first food log in `slot`, per day, for the `lookbackDays` days before `day` (days with none left out). */
export function firstMeals(entries: Entry[], slot: Slot, day: string): number[] {
  const from = addDays(day, -TIMING.lookbackDays), first = new Map<string, number>();
  for (const e of entries) {
    if (e.kind !== "food") continue;
    const d = localDay(e.at);
    if (d >= day || d < from) continue;
    const m = minuteOfDay(e.at);
    if (slotOf(m) !== slot) continue;
    const cur = first.get(d);
    if (cur == null || m < cur) first.set(d, m);
  }
  return [...first.values()];
}

/**
 * When `slot`'s reminder should come on `day`. `blocks` are that day's Tempo blocks (pass [] for days without them);
 * `entries` everything logged.
 */
export function suppTime(slot: Slot, day: string, entries: Entry[], blocks: MealBlock[] = []): SuppTime {
  // 1. ate in this slot today
  const ate = entries.filter((e) => e.kind === "food" && localDay(e.at) === day && slotOf(minuteOfDay(e.at)) === slot).map((e) => minuteOfDay(e.at));
  if (ate.length) return { min: Math.min(...ate) + TIMING.afterFood, why: "ate" };
  // 2. a meal or a real break in this slot today: a named meal wins over a plain break
  const inSlot = blocks.filter((b) => slotOf(b.start) === slot).sort((a, b) => a.start - b.start);
  const block = inSlot.find((b) => isMeal(b.title)) ?? inSlot.find((b) => b.kind === "break" && b.dur >= TIMING.minBreak);
  if (block) return { min: block.start + TIMING.intoBlock, why: "block", block: block.title };
  // 3. your usual
  const past = firstMeals(entries, slot, day);
  if (past.length >= TIMING.minDays) return { min: median(past) + TIMING.afterUsual, why: "usual" };
  // 4. as before
  return { min: SLOTS.find((s) => s.id === slot)!.at + TIMING.fixedAfter, why: "fixed" };
}

/** The words for the reminder, so he knows why it came now. */
export function suppWhy(t: SuppTime, slot: Slot): string {
  if (t.why === "ate") return "You just ate";
  if (t.why === "block") return `${t.block ?? "Break"} now`;
  if (t.why === "usual") return slot === "morning" ? "Breakfast time" : slot === "midday" ? "Lunch time" : "Dinner time";
  return "";
}

/** The slot's supplements due on `day` and not answered yet (no ✓ or ✗): what the reminder and the "Took which?" sheet list. */
export function openInSlot(supplements: Supplement[], entries: Entry[], slot: Slot, day: string): Supplement[] {
  return supplements.filter((s) => s.active && dueOn(s, day) && slotsOf(s).includes(slot)
    && !entries.some((e) => e.kind === "supp" && e.suppId === s.id && localDay(e.at) === day && answerSlot(e, s) === slot));
}

/** The slot you just ate in: food logged in the last `withinMin` minutes, in the slot it is now (else null). */
export function ateNow(entries: Entry[], now: number, withinMin = 30): Slot | null {
  const slot = slotOf(minuteOfDay(now)), day = localDay(now);
  return entries.some((e) => e.kind === "food" && e.at <= now && now - e.at <= withinMin * 60_000 && localDay(e.at) === day && slotOf(minuteOfDay(e.at)) === slot) ? slot : null;
}
