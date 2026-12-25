import { describe, expect, it } from "vitest";
import type { DayFacts } from "./daymark";
import { whyRows, wholePoints } from "./daywhy";

const f: DayFacts = { day: "2026-12-16", opened: true, sleep: 83, items: [{ id: "v", title: "Film", min: 60, main: true, spans: [[600, 620]] }, { id: "a", min: 200, doneAt: 700 }], steps: [{ at: 800, total: 5123 }], stepGoal: 9000, checkins: [600], routineAt: 485, slips: [{ at: 900, pts: 2.2, why: "Beer" }] };

describe("why", () => {
  it("the points shown add up to the score, at every hour", () => {
    for (let t = 450; t <= 1400; t += 37) { const w = whyRows(f, t)!; expect(w.rows.reduce((a, r) => a + r.got, 0)).toBe(w.mark.score); }
    expect(wholePoints([1.5, 1.5, -2.2], 1)).toEqual([2, 1, -2]);
  });
  it("says where each came from", () => {
    expect(Object.fromEntries(whyRows(f, 1000)!.rows.map((r) => [r.id, r.say]))).toEqual({
      start: "sleep 83 of 100", main: "Film, 20 min in so far", plan: "3 h done, 3 h makes it full", move: "5,123 of 9,000 steps", checkins: "1 of 2", routine: "done 08:05", slips: "Beer" });
  });
  it("names what's left out, and has nothing to say on a day off", () => {
    expect(whyRows({ ...f, sick: true })!.left).toEqual(["moving (sick)"]);
    expect(whyRows({ ...f, off: true })).toBeNull();
  });
});
