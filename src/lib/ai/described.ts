/** An AI-described item made into a saved food or drink (no app state here: the Worker uses it too, for Siri — PLAN 262). */
import type { Drink, Food } from "../types";
import type { Line } from "../units";
import type { DrinkLine } from "../quickadd";
import type { DescribedItem } from "./tasks";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** One described item → a saved food or drink and the basket line for it. `typed` is matched next time. */
export function fromDescribed(it: DescribedItem, id: string, typed?: string): { food: Food; line: Line } | { drink: Drink; line: DrinkLine } {
  const aka = typed ? fold(typed) : undefined;
  if (it.kind === "drink" && it.drink) {
    const d = it.drink;
    const drink: Drink = { id, name: it.name, ml: Math.round(d.ml), caffeineMg: Math.round(d.caffeineMg), alcoholG: Math.round(d.alcoholG * 10) / 10, kcal: Math.round(d.kcal), ...(aka ? { aka } : {}), note: it.note };
    return { drink, line: { drink, count: 1 } };
  }
  const unit = { name: it.unit!.name.toLowerCase(), g: Math.round(it.unit!.g) };
  const p = it.per100!;
  const n = it.nutri;
  const nutri = n ? { nutri: { sugar: n.sugar, satFat: n.satFat, salt: n.salt, fiber: n.fiber, ...(n.fvl ? { fvl: n.fvl } : {}), ...(n.redMeat ? { redMeat: true } : {}), ...(n.cheese ? { cheese: true } : {}) } } : {};
  const food: Food = { id, name: it.name, per100: { kcal: Math.round(p.kcal), p: p.p, c: p.c, f: p.f }, units: [unit], servingG: unit.g, source: "ai", ...(aka ? { aka } : {}), note: it.note, ...nutri, ...(it.micro ? { micro: it.micro } : {}) };
  return { food, line: { food, count: Math.round((it.count ?? 1) * 4) / 4 || 1, unit: unit.name } };
}
