import { describe, expect, it } from "vitest";
import { dayNutrients, lowMost, microOk, suppNutrient } from "./micros";
import type { Entry, Food } from "./types";

const D0 = new Date("2026-12-01T00:00:00").getTime(), H = 3600_000;
const lentils: Food = { id: "len", name: "Lentil soup", per100: { kcal: 80, p: 5, c: 12, f: 1 }, source: "ai", nutri: { sugar: 1, satFat: 0.1, salt: 0.6, fiber: 3 }, micro: { magnesium: 25, potassium: 250, iron: 1.5, folate: 60 } };
const bread: Food = { id: "br", name: "White bread", per100: { kcal: 260, p: 8, c: 50, f: 3 }, source: "basic" };

describe("supplements", () => {
  it("name and dose → nutrient and amount", () => {
    expect(suppNutrient("Vitamin D3", "2000 IU")).toEqual({ key: "vitD", amount: 50 });
    expect(suppNutrient("Magnesium glycinate", "400 mg")).toEqual({ key: "magnesium", amount: 400 });
    expect(suppNutrient("B12", "1000 mcg")).toEqual({ key: "b12", amount: 1000 });
    expect(suppNutrient("Fish oil", "3 g")!.amount).toBeCloseTo(1, 5);
    expect(suppNutrient("Creatine", "5 g")).toBeNull();
    expect(suppNutrient("Vitamin D3", "1 capsule")).toBeNull();
  });
});

describe("dayNutrients", () => {
  const entries: Entry[] = [
    { id: "a", kind: "food", at: D0 + 13 * H, foodId: "len", name: "Lentil soup", grams: 350, macros: { kcal: 280, p: 17.5, c: 42, f: 3.5 } },
    { id: "b", kind: "food", at: D0 + 13 * H, foodId: "br", name: "Bread", grams: 54, macros: { kcal: 140, p: 4, c: 27, f: 1.6 } },
    { id: "s", kind: "supp", at: D0 + 8 * H, suppId: "d3", status: "taken" },
    { id: "x", kind: "food", at: D0 - 2 * H, foodId: "len", name: "yesterday", grams: 1000, macros: { kcal: 800, p: 0, c: 0, f: 0 } },
  ];
  const d = dayNutrients(entries, [lentils, bread], [{ id: "d3", name: "Vitamin D3", dose: "2000 IU" }], D0, D0 + 24 * H);
  const get = (k: string) => d.find((x) => x.key === k)!;
  it("food × grams, the stack added, coverage of the kcal said", () => {
    expect(get("fiber")).toMatchObject({ food: 10.5, pct: 35, cover: 67 });
    expect(get("magnesium").food).toBeCloseTo(87.5); expect(get("magnesium").pct).toBe(22);
    expect(get("vitD")).toMatchObject({ food: 0, supp: 50, pct: 333 });
    expect(get("b12")).toMatchObject({ total: 0, cover: 0 });
  });
  it("low most days: only days with good coverage count, from 5", () => {
    const low = Array.from({ length: 6 }, () => d.map((x) => x.key === "magnesium" ? { ...x, cover: 90, pct: 30 } : x));
    expect(lowMost(low).map((x) => x.key)).toEqual(["magnesium"]);
    expect(lowMost(low.slice(0, 4))).toEqual([]);
    const poorCover = Array.from({ length: 6 }, () => d.map((x) => x.key === "magnesium" ? { ...x, cover: 30, pct: 30 } : x));
    expect(lowMost(poorCover)).toEqual([]);
  });
  it("estimates out of range are refused", () => {
    expect(microOk({ magnesium: 25, vitD: 0.5 })).toBe(true);
    expect(microOk({ magnesium: -1 })).toBe(false); expect(microOk({ vitC: 99999 })).toBe(false);
  });
});

import { microOf } from "./off";
describe("labels (Open Food Facts)", () => {
  it("grams on the label → mg / µg here; missing ones left out", () => {
    expect(microOf({ "sodium_100g": 0.4, "magnesium_100g": 0.12, "vitamin-d_100g": 0.0000025, "fiber_100g": 3 })).toEqual({ micro: { sodium: 400, magnesium: 120, vitD: 2.5 } });
    expect(microOf({ "energy-kcal_100g": 200 })).toEqual({});
  });
});
