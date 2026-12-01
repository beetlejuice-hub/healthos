/**
 * Fibre and micronutrients (PLAN 234; owner, 1 Dec: "lets also track micronutrients and food data more throrough, fiber
 * too, w the help of ai food logging and estimates"). Per food, per 100 g (Food.micro; fibre from Food.nutri), from
 * labels (Open Food Facts) and the AI's estimate; per day, summed over what was eaten, plus what the stack adds
 * (a supplement's name and dose: "Vitamin D3 · 2000 IU" → 50 µg). Against the usual adult reference intakes (EU NRVs /
 * US RDAs, adult man; sodium and saturated fat are limits). Coverage is said: a day where half the calories have no
 * micronutrient data can't be called low. Not a diagnosis — what the logs add up to. Pure.
 */

import type { Entry, Food, Supplement } from "./types";

export type MicroKey = "sodium" | "potassium" | "magnesium" | "calcium" | "iron" | "zinc" | "vitC" | "vitD" | "b12" | "folate" | "omega3";
export type NutKey = MicroKey | "fiber";

export const NUTRIENTS: { key: NutKey; name: string; unit: "g" | "mg" | "µg"; ref: number; limit?: boolean }[] = [
  { key: "fiber", name: "Fibre", unit: "g", ref: 30 },
  { key: "magnesium", name: "Magnesium", unit: "mg", ref: 400 },
  { key: "potassium", name: "Potassium", unit: "mg", ref: 3500 },
  { key: "calcium", name: "Calcium", unit: "mg", ref: 1000 },
  { key: "iron", name: "Iron", unit: "mg", ref: 8 },
  { key: "zinc", name: "Zinc", unit: "mg", ref: 11 },
  { key: "vitC", name: "Vitamin C", unit: "mg", ref: 90 },
  { key: "vitD", name: "Vitamin D", unit: "µg", ref: 15 },
  { key: "b12", name: "B12", unit: "µg", ref: 2.4 },
  { key: "folate", name: "Folate", unit: "µg", ref: 400 },
  { key: "omega3", name: "Omega-3", unit: "g", ref: 1.6 },
  { key: "sodium", name: "Sodium", unit: "mg", ref: 2000, limit: true },
];

/** Sanity bounds per 100 g, for an estimate (a label passes through as it is). */
export const MICRO_MAX: Record<MicroKey, number> = { sodium: 40_000, potassium: 5_000, magnesium: 1_000, calcium: 2_000, iron: 50, zinc: 50, vitC: 2_000, vitD: 100, b12: 100, folate: 3_000, omega3: 60 };

export const microOk = (m: Partial<Record<MicroKey, number>>) => Object.entries(m).every(([k, v]) => typeof v === "number" && v >= 0 && v <= MICRO_MAX[k as MicroKey]);

/** What one supplement adds, from its name and dose; null when it isn't one of these. Fish oil counts a third as omega-3. */
export function suppNutrient(name: string, dose: string): { key: NutKey; amount: number } | null {
  const n = name.toLowerCase(), m = /([\d.,]+)\s*(iu|ie|mcg|µg|ug|mg|g)\b/i.exec(dose.replace(/\s+/g, " "));
  if (!m) return null;
  const v = parseFloat(m[1].replace(",", ".")), u = m[2].toLowerCase();
  const toMg = u === "g" ? v * 1000 : u === "mg" ? v : u === "iu" || u === "ie" ? NaN : v / 1000;
  const toUg = u === "iu" || u === "ie" ? NaN : u === "g" ? v * 1e6 : u === "mg" ? v * 1000 : v;
  if (/vit(amin)?\s*d|\bd3\b|cholecalciferol/.test(n)) return { key: "vitD", amount: u === "iu" || u === "ie" ? v / 40 : toUg };
  if (/b12|cobalamin/.test(n)) return { key: "b12", amount: toUg };
  if (/folate|folic|methylfolate|\bb9\b/.test(n)) return { key: "folate", amount: toUg };
  if (/magnes/.test(n)) return { key: "magnesium", amount: toMg };
  if (/\bzinc|\bzink/.test(n)) return { key: "zinc", amount: toMg };
  if (/\biron\b|ferr/.test(n)) return { key: "iron", amount: toMg };
  if (/calcium/.test(n)) return { key: "calcium", amount: toMg };
  if (/potassium/.test(n)) return { key: "potassium", amount: toMg };
  if (/vit(amin)?\s*c\b|ascorb/.test(n)) return { key: "vitC", amount: toMg };
  if (/omega|fish oil|epa|dha|krill/.test(n)) return { key: "omega3", amount: (toMg / 1000) * (/fish oil|krill/.test(n) ? 1 / 3 : 1) };
  return null;
}

export type DayNut = { key: NutKey; food: number; supp: number; total: number; pct: number; cover: number };

/** A day's totals: food (grams × per 100 g), the stack (each "taken"), and coverage (share of the food's kcal that had a value). */
export function dayNutrients(entries: Entry[], foods: Food[], supps: Pick<Supplement, "id" | "name" | "dose">[], dayStart: number, dayEnd: number): DayNut[] {
  const fm = new Map(foods.map((f) => [f.id, f]));
  const eaten = entries.filter((e): e is Extract<Entry, { kind: "food" }> => e.kind === "food" && e.at >= dayStart && e.at < dayEnd);
  const kcal = eaten.reduce((a, e) => a + e.macros.kcal, 0);
  const taken = entries.filter((e): e is Extract<Entry, { kind: "supp" }> => e.kind === "supp" && e.status === "taken" && e.at >= dayStart && e.at < dayEnd);
  return NUTRIENTS.map(({ key, ref }) => {
    let food = 0, known = 0;
    for (const e of eaten) {
      const f = e.foodId ? fm.get(e.foodId) : undefined;
      const per = key === "fiber" ? f?.nutri?.fiber : f?.micro?.[key];
      if (per == null) continue;
      food += (per * e.grams) / 100; known += e.macros.kcal;
    }
    let supp = 0;
    for (const t of taken) { const s = supps.find((x) => x.id === t.suppId); const n = s && suppNutrient(s.name, t.amount ?? s.dose); if (n && n.key === key && Number.isFinite(n.amount)) supp += n.amount; }
    const total = food + supp;
    return { key, food, supp, total, pct: Math.round((total / ref) * 100), cover: kcal > 0 ? Math.round((known / kcal) * 100) : 0 };
  });
}

/** Low most days: under 60 % of the reference on most of the days with good coverage (70 %+ of the kcal), from 5 such days. */
export function lowMost(days: DayNut[][]): { key: NutKey; low: number; of: number }[] {
  return NUTRIENTS.filter((n) => !n.limit).flatMap(({ key }) => {
    const good = days.map((d) => d.find((x) => x.key === key)!).filter((x) => x && (x.cover >= 70 || x.supp > 0));
    const low = good.filter((x) => x.pct < 60).length;
    return good.length >= 5 && low / good.length > 0.5 ? [{ key, low, of: good.length }] : [];
  });
}
