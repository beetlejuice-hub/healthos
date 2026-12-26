/**
 * Logged lunch, and the plan's Lunch still said "not started" (PLAN 265, part 2). Food logged around a meal block is that
 * meal: the block is ticked by itself, once. Un-ticked by hand it stays un-ticked; the food taken back, so is the tick.
 */
import type { Entry } from "./types";
import type { TempoItem } from "./tempoday";
import { minOf } from "./dayfacts";
import { isMeal } from "./supptiming";

export const MEAL_TICK = { /** Eaten this long before its time still counts. */ early: 60, /** …and this long after its end. */ late: 90, /** Less than this is a snack, not the meal. */ kcal: 150 };

/** What it was ticked for: the block, and the food (or "Had lunch" note) that said so. */
export type Ticked = Record<string, string[]>;
type Said = { id: string; min: number; kcal: number; word: string | null };

const WORD = /\b(breakfast|brunch|lunch|dinner|supper)\b/i;
const wordOf = (s: string) => { const w = WORD.exec(s)?.[1].toLowerCase(); return w === "supper" ? "dinner" : w ?? null; };

function saidOn(entries: Entry[], day: string): Said[] {
  const out: Said[] = [];
  for (const e of entries) {
    if (e.kind !== "food" && e.kind !== "notice") continue;
    const min = minOf(day, e.at);
    if (min < 0 || min >= 24 * 60) continue;
    if (e.kind === "food") out.push({ id: e.id, min, kcal: e.macros.kcal, word: null });
    else if (/^(had|ate)\b/i.test(e.text) && e.text.length < 40 && wordOf(e.text)) out.push({ id: e.id, min, kcal: 0, word: wordOf(e.text) });
  }
  return out;
}

/** Today's meal blocks to tick now, and the ones to un-tick because what ticked them is gone. */
export function mealTicks(items: TempoItem[], entries: Entry[], day: string, nowMin: number, ticked: Ticked): { done: { item: TempoItem; by: string[] }[]; back: TempoItem[]; /** Done already, by hand or on another device: un-ticking those sticks too. */ seen: string[] } {
  const ids = new Set(entries.map((e) => e.id));
  const back = items.filter((i) => i.state === "done" && ticked[i.id]?.length && ticked[i.id].every((id) => !ids.has(id)));
  const seen = items.filter((i) => i.state === "done" && !(i.id in ticked) && isMeal(i.title)).map((i) => i.id);
  const meals = items.filter((i) => i.kind === "task" && i.start != null && i.state !== "skipped" && isMeal(i.title));
  if (!meals.length) return { done: [], back, seen };
  // each food goes to the one meal nearest to it, the ones already ticked included: breakfast's eggs never tick lunch
  const got = new Map<string, Said[]>();
  for (const f of saidOn(entries, day)) {
    if (f.min > nowMin) continue;
    const near = meals.map((i) => ({ i, off: f.min < i.start! ? i.start! - f.min : Math.max(0, f.min - i.start! - i.dur), before: f.min < i.start! }))
      .filter((x) => (f.word ? wordOf(x.i.title) === f.word : x.off <= (x.before ? MEAL_TICK.early : MEAL_TICK.late)))
      .sort((a, b) => a.off - b.off)[0];
    if (near) got.set(near.i.id, [...(got.get(near.i.id) ?? []), f]);
  }
  const done = meals.filter((i) => i.state === "planned" && !(i.id in ticked)).flatMap((item) => {
    const by = got.get(item.id) ?? [];
    return by.some((f) => f.word) || by.reduce((s, f) => s + f.kcal, 0) >= MEAL_TICK.kcal ? [{ item, by: by.map((f) => f.id) }] : [];
  });
  return { done, back, seen };
}
