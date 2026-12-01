import { describe, expect, it } from "vitest";
import { dueOn, recOf, rowFor, weekdayOf, type Rec } from "./tempohabits";

const rec = (id: string, extra: Partial<Rec> = {}): Rec => ({ id, title: id, category: "health", atMin: 420, durMin: 60, pattern: "daily", weekdays: [], locked: false, active: true, priority: 2, untilDay: null, fromDay: null, notes: null, ...extra });
const TUE = "2026-12-01", SAT = "2026-12-05";

describe("Tempo's habits, from HealthOS", () => {
  it("weekdays", () => { expect(weekdayOf(TUE)).toBe(2); expect(weekdayOf(SAT)).toBe(6); });
  it("due: on its pattern, not on the day already, not excused, within its dates, never on a past day", () => {
    const recs = [rec("gym"), rec("work", { pattern: "weekdays" }), rec("run", { pattern: "weekly", weekdays: [6] }), rec("old", { untilDay: "2026-11-30" }), rec("new", { fromDay: "2026-12-02" }), rec("off", { active: false }), rec("skip"), rec("done")];
    const due = dueOn(recs, TUE, ["done", null], { excused: new Set(["skip|2026-12-01"]) }).map((r) => r.id);
    expect(due).toEqual(["gym", "work"]);
    expect(dueOn(recs, SAT, []).map((r) => r.id)).toEqual(["gym", "run", "new", "skip", "done"]);
    expect(dueOn(recs, TUE, [], { isPast: true })).toEqual([]);
  });
  it("the row Tempo writes", () => {
    expect(rowFor(rec("gym", { atMin: 1470 }), TUE, "u")).toMatchObject({ day: TUE, start_min: 30, plan_start_min: 30, dur_min: 60, recurrence_id: "gym", user_id: "u" });
    expect(recOf({ id: 1, title: "Slop", category: "slop", at_min: null, dur_min: 20, pattern: "weekly", weekdays: [1], active: true })).toMatchObject({ category: "rest", atMin: null, weekdays: [1] });
  });
});
