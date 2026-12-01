/**
 * Your usual foods, filled in (PLAN 236; owner, 1 Dec: "3 can do the usual foods"). "What's in it" can only count what a
 * food carries: labels from Open Food Facts often have no minerals, and foods saved before PLAN 234 have no
 * micronutrients at all. The foods he ate most in the last 30 days that miss them go to the AI in one call, as 100 g
 * each, in order; what comes back fills only what's missing (fibre and the rest of the Nutri-Score parts, the minerals
 * and vitamins) — never the calories and macros he already has. Pure.
 */

import type { DescribedItem } from "./ai/tasks";
import type { Entry, Food } from "./types";

export const FILL = { days: 30, max: 12, minTimes: 2 } as const;

const lacks = (f: Food) => !f.micro || Object.keys(f.micro).length < 4 || !f.nutri;

/** The foods eaten at least twice in the last 30 days that lack micronutrients or fibre, most eaten first. */
export function usualMissing(entries: Entry[], foods: Food[], now: number): { food: Food; times: number }[] {
  const from = now - FILL.days * 86_400_000, n = new Map<string, number>();
  for (const e of entries) if (e.kind === "food" && e.foodId && e.at >= from && e.at <= now) n.set(e.foodId, (n.get(e.foodId) ?? 0) + 1);
  return foods.filter((f) => (n.get(f.id) ?? 0) >= FILL.minTimes && lacks(f)).map((food) => ({ food, times: n.get(food.id)! }))
    .sort((a, b) => b.times - a.times).slice(0, FILL.max);
}

/** What the AI is asked: each food as 100 g, by name, brand and what it is per 100 g, in order. */
export function fillText(foods: Food[]): string {
  return `Fill in the nutrients for these ${foods.length} foods I eat often — one item per food, in this order, each as exactly 100 g, keeping the name as written. Give per100 as written, nutri and micro:\n` +
    foods.map((f, i) => `${i + 1}. ${f.name}${f.brand ? ` (${f.brand})` : ""} — per 100 g: ${Math.round(f.per100.kcal)} kcal, ${f.per100.p} g protein, ${f.per100.c} g carbs, ${f.per100.f} g fat${f.note ? `; ${f.note}` : ""}`).join("\n");
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** What each food gets: only its missing parts, matched by name (else by place when every name came back changed). */
export function fillPatches(foods: Food[], items: DescribedItem[]): { id: string; patch: Pick<Food, "micro" | "nutri"> }[] {
  const byName = new Map(items.map((it) => [norm(it.name), it]));
  const sameCount = items.length === foods.length;
  return foods.flatMap((f, i) => {
    const it = byName.get(norm(f.name)) ?? (sameCount ? items[i] : undefined);
    if (!it || it.kind !== "food") return [];
    const patch: Pick<Food, "micro" | "nutri"> = {};
    if (it.micro && (!f.micro || Object.keys(f.micro).length < 4)) patch.micro = { ...it.micro, ...(f.micro ?? {}) };
    if (it.nutri && !f.nutri) patch.nutri = it.nutri;
    return Object.keys(patch).length ? [{ id: f.id, patch }] : [];
  });
}
