import { describe, expect, it } from "vitest";
import { ateNow, firstMeals, isMeal, openInSlot, suppTime, suppWhy, type MealBlock } from "./supptiming";
import type { Entry, Supplement } from "./types";

const T = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const DAY = "2026-12-15";
let n = 0;
const food = (at: number): Entry => ({ id: `f${n++}`, kind: "food", at, name: "Rice", grams: 200, macros: { kcal: 260, p: 5, c: 56, f: 1 } } as Entry);
/** a lunch at `min` on each of `days` days before the 15th */
const lunches = (mins: number[]) => mins.map((m, i) => food(T(14 - i, Math.floor(m / 60), m % 60)));
const block = (title: string, start: number, dur = 45, kind = "task"): MealBlock => ({ title, start, dur, kind });

describe("when the stack reminder comes (PLAN 261)", () => {
  it("no data at all → the old fixed time (slot + 30 min)", () => {
    expect(suppTime("midday", DAY, [])).toEqual({ min: 13 * 60 + 30, why: "fixed" });
    expect(suppTime("morning", DAY, [])).toEqual({ min: 8 * 60 + 30, why: "fixed" });
  });

  it("a Tempo lunch block today → 10 min into it", () => {
    expect(suppTime("midday", DAY, [], [block("Deep work", 9 * 60), block("Lunch", 12 * 60 + 15)])).toEqual({ min: 12 * 60 + 25, why: "block", block: "Lunch" });
    expect(suppTime("midday", DAY, [], [block("Ebédszünet", 12 * 60)]).min).toBe(12 * 60 + 10);
  });

  it("a named meal wins over an earlier plain break; a short break doesn't count; a long one does", () => {
    expect(suppTime("midday", DAY, [], [block("Break", 11 * 60 + 30, 30, "break"), block("Lunch", 13 * 60)]).min).toBe(13 * 60 + 10);
    expect(suppTime("midday", DAY, [], [block("Break", 15 * 60, 10, "break")]).why).toBe("fixed");
    expect(suppTime("midday", DAY, [], [block("Break", 12 * 60 + 40, 30, "break")]).min).toBe(12 * 60 + 50);
  });

  it("a lunch block in another slot is ignored (breakfast at 07:30 isn't the midday stack's)", () => {
    expect(suppTime("midday", DAY, [], [block("Breakfast", 7 * 60 + 30)]).why).toBe("fixed");
    expect(suppTime("morning", DAY, [], [block("Breakfast", 7 * 60 + 30)]).min).toBe(7 * 60 + 40);
  });

  it("food logged in the slot today beats everything: 15 min after the first bite", () => {
    const today = [food(T(15, 12, 40)), food(T(15, 12, 55)), food(T(15, 9, 0))];
    expect(suppTime("midday", DAY, today, [block("Lunch", 13 * 60)])).toEqual({ min: 12 * 60 + 55, why: "ate" });
  });

  it("your usual lunch: median of the first midday log, needs 5 days", () => {
    expect(suppTime("midday", DAY, lunches([12 * 60, 12 * 60 + 30, 13 * 60, 12 * 60 + 10]))).toEqual({ min: 13 * 60 + 30, why: "fixed" }); // 4 days: not yet
    expect(suppTime("midday", DAY, lunches([12 * 60, 12 * 60 + 30, 13 * 60, 12 * 60 + 10, 12 * 60 + 20]))).toEqual({ min: 12 * 60 + 35, why: "usual" }); // median 12:20 + 15
  });

  it("the usual looks only at each day's first midday log, only the last 21 days, never today", () => {
    const es = [...lunches([12 * 60, 12 * 60, 12 * 60, 12 * 60, 12 * 60]), food(T(14, 15, 0)), food(T(14, 16, 0)), food(T(1, 11, 0)), food(T(15, 11, 30))];
    const firsts = firstMeals(es, "midday", DAY).sort((a, b) => a - b);
    expect(firsts).toEqual([660, 720, 720, 720, 720, 720]); // 1 Dec 11:00 counts (14 days back); the 14th's snacks at 15/16 don't; today (11:30) isn't in it
    expect(firstMeals([food(new Date(2026, 10, 23, 12).getTime())], "midday", DAY)).toEqual([]); // 22 days before: out
    expect(firstMeals([food(new Date(2026, 10, 24, 12).getTime())], "midday", DAY)).toEqual([720]); // 21 days before: in
  });

  it("meal words, English and Hungarian, and things that aren't meals", () => {
    for (const t of ["Lunch", "lunch w Anna", "Breakfast", "Dinner", "Ebéd", "ebédszünet", "Reggeli", "Vacsora", "Eat", "kaja"]) expect(isMeal(t), t).toBe(true);
    for (const t of ["Deep work", "Gym", "Meeting", "Read", "Beat Saber", "Weather check", "Food shopping list"]) expect(isMeal(t), t).toBe(false);
  });

  it("says why it came now", () => {
    expect(suppWhy({ min: 0, why: "ate" }, "midday")).toBe("You just ate");
    expect(suppWhy({ min: 0, why: "block", block: "Lunch" }, "midday")).toBe("Lunch now");
    expect(suppWhy({ min: 0, why: "usual" }, "midday")).toBe("Lunch time");
    expect(suppWhy({ min: 0, why: "fixed" }, "midday")).toBe("");
  });
});

describe("what the sheet lists, and the nudge after a meal (PLAN 261)", () => {
  const sup = (id: string, slot: "morning" | "midday" | "evening", more: Partial<Supplement> = {}) => ({ id, name: id, dose: "", slot, at: 0, active: true, ...more } as Supplement);
  const took = (suppId: string, at: number, slot?: "morning" | "midday" | "evening", status = "taken"): Entry => ({ id: `s${n++}`, kind: "supp", at, suppId, status, ...(slot ? { slot } : {}) } as Entry);
  const stack = [sup("d3", "midday"), sup("fish", "midday"), sup("mag", "evening"), sup("thea", "morning", { slots: ["morning", "midday"] }), sup("off", "midday", { active: false })];

  it("open = due in that slot, active, not ticked ✓ or ✗ today", () => {
    expect(openInSlot(stack, [], "midday", DAY).map((s) => s.id)).toEqual(["d3", "fish", "thea"]);
    const es = [took("d3", T(15, 12, 30)), took("fish", T(15, 12, 30), "midday", "skipped"), took("thea", T(15, 8), "morning"), took("d3", T(14, 12, 30))];
    expect(openInSlot(stack, es, "midday", DAY).map((s) => s.id)).toEqual(["thea"]);
    // yesterday's tick doesn't count today
    expect(openInSlot(stack, [took("d3", T(14, 12, 30))], "midday", DAY).map((s) => s.id)).toContain("d3");
  });

  it("just ate = food in the last 30 min, in the slot it is now", () => {
    expect(ateNow([food(T(15, 12, 40))], T(15, 13, 0))).toBe("midday");
    expect(ateNow([food(T(15, 12, 20))], T(15, 13, 0))).toBeNull();      // 40 min ago
    expect(ateNow([food(T(15, 10, 50))], T(15, 11, 10))).toBeNull();      // breakfast, and it's midday now
    expect(ateNow([], T(15, 13, 0))).toBeNull();
  });
});
