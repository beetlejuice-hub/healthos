import { describe, expect, it } from "vitest";
import { loggedLastNight, offNow, suspectChips } from "./suspects";
import type { Entry } from "./types";

const Y = new Date("2026-11-30T00:00:00").getTime(), H = 3600_000;
describe("offNow", () => {
  it("names what's off, with the numbers", () => {
    expect(offNow({ hrv: { v: 38, lo: 45, hi: 60 }, rhr: { now: 63, usual: 56 }, asleepMin: 330, usualAsleepMin: 440, awakeMin: 20 }))
      .toEqual(["HRV 38, under your normal 45–60", "resting heart 63, 7 over your usual", "slept 5:30, 110 min under your usual"]);
  });
  it("a normal morning: nothing", () => {
    expect(offNow({ hrv: { v: 50, lo: 45, hi: 60 }, rhr: { now: 58, usual: 56 }, asleepMin: 430, usualAsleepMin: 440, awakeMin: 25 })).toEqual([]);
    expect(offNow({})).toEqual([]);
  });
});
describe("loggedLastNight", () => {
  const es: Entry[] = [
    { id: "b1", kind: "drink", at: Y + 21 * H, name: "Beer", ml: 500, caffeineMg: 0, alcoholG: 20, kcal: 210 },
    { id: "b2", kind: "drink", at: Y + 22 * H, name: "Beer", ml: 500, caffeineMg: 0, alcoholG: 20, kcal: 210 },
    { id: "c", kind: "drink", at: Y + 16 * H, name: "Coffee", ml: 200, caffeineMg: 120, alcoholG: 0, kcal: 5 },
    { id: "f", kind: "food", at: Y + 23 * H, name: "Kebab", grams: 400, macros: { kcal: 900, p: 40, c: 80, f: 40 } },
    { id: "old", kind: "drink", at: Y + 12 * H, name: "Wine", ml: 150, caffeineMg: 0, alcoholG: 14, kcal: 120 },
  ];
  it("drinks and a late meal from the log, told back; late caffeine said", () => {
    const l = loggedLastNight(es, Y, Y + 31 * H);
    expect(l.tags).toEqual(["drinks", "latemeal"]);
    expect(l.said).toEqual(["2 drinks (40 g alcohol)", "food after 21:30", "120 mg caffeine after 14:00"]);
    expect(suspectChips(l.tags).map((s) => s.tag)).not.toContain("drinks");
    expect(suspectChips([]).map((s) => s.tag).slice(0, 2)).toEqual(["drinks", "smoked"]);
  });
});
