import { describe, expect, it } from "vitest";
import type { DescribedItem } from "./ai/tasks";
import { fillPatches, fillText, usualMissing } from "./microfill";
import type { Entry, Food } from "./types";

const D = 864e5, NOW = 100 * D;
const food = (id: string, name: string, extra: Partial<Food> = {}): Food => ({ id, name, per100: { kcal: 100, p: 10, c: 10, f: 2 }, source: "off", ...extra });
const ate = (foodId: string, daysAgo: number): Entry => ({ id: `${foodId}${daysAgo}`, kind: "food", at: NOW - daysAgo * D, foodId, name: foodId, grams: 100, macros: { kcal: 100, p: 10, c: 10, f: 2 } });
const MICRO = { sodium: 50, potassium: 300, magnesium: 30, calcium: 100, iron: 1, zinc: 1, vitC: 0, vitD: 0, b12: 0.5, folate: 20, omega3: 0.1 };
const NUTRI = { sugar: 3, satFat: 1, salt: 0.1, fiber: 4, fvl: 0, redMeat: false, cheese: false };

describe("usual foods, filled in", () => {
  const foods = [food("oats", "Oats", { brand: "Bunica" }), food("skyr", "Skyr"), food("egg", "Egg", { micro: MICRO, nutri: NUTRI }), food("once", "Once"), food("old", "Old")];
  const entries = [ate("oats", 1), ate("oats", 2), ate("oats", 3), ate("skyr", 1), ate("skyr", 5), ate("egg", 1), ate("egg", 2), ate("once", 1), ate("old", 40), ate("old", 41)];
  it("the most eaten in 30 days, twice or more, that lack them", () => {
    expect(usualMissing(entries, foods, NOW).map((x) => [x.food.id, x.times])).toEqual([["oats", 3], ["skyr", 2]]);
  });
  it("asked as 100 g each, in order, with what it is", () => {
    const t = fillText([foods[0], foods[1]]);
    expect(t).toMatch(/these 2 foods/);
    expect(t).toMatch(/1\. Oats \(Bunica\) — per 100 g: 100 kcal, 10 g protein/);
    expect(t).toMatch(/2\. Skyr — per 100 g/);
  });
  it("only what's missing, matched by name — or by place when every name came back changed", () => {
    const it = (name: string): DescribedItem => ({ kind: "food", name, amount: "100 g", per100: { kcal: 999, p: 0, c: 0, f: 0 }, nutri: NUTRI, micro: MICRO, unit: { name: "g", g: 100 }, count: 1, confidence: "medium" } as DescribedItem);
    const ps = fillPatches([foods[0], { ...foods[1], micro: { calcium: 120 } }], [it("Skyr"), it("Oats")]);
    expect(ps.map((p) => p.id)).toEqual(["oats", "skyr"]);
    expect(ps[1].patch.micro!.calcium).toBe(120); // his label's number kept
    expect(ps[1].patch.micro!.potassium).toBe(300);
    expect(JSON.stringify(ps)).not.toMatch(/999/); // never the calories
    expect(fillPatches([foods[0], foods[1]], [it("Rolled oats"), it("Icelandic yoghurt")]).map((p) => p.id)).toEqual(["oats", "skyr"]);
    expect(fillPatches([foods[0], foods[1]], [it("Rolled oats")])).toEqual([]);
  });
});
