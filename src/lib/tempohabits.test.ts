import { describe, expect, it } from "vitest";
import { draftProblem, dueOn, habitPatch, hmOf, minOf, newHabitRow, patternText, recOf, rowFor, settingsOf, settingsRow, weekdayOf, type Rec } from "./tempohabits";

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

describe("habits edited from HealthOS (PLAN 236)", () => {
  const d = { title: " Read ", category: "rest", atMin: 1290, durMin: 30, pattern: "weekly" as const, weekdays: [3, 1, 1, 0] };
  it("how often, Monday first", () => {
    expect(patternText({ pattern: "daily", weekdays: [] })).toBe("every day");
    expect(patternText({ pattern: "weekdays", weekdays: [] })).toBe("weekdays");
    expect(patternText({ pattern: "weekly", weekdays: [0, 3, 1] })).toBe("Mon, Wed, Sun");
    expect(patternText({ pattern: "weekly", weekdays: [0, 1, 2, 3, 4, 5, 6] })).toBe("every day");
  });
  it("a new habit starts today, its days tidy, nothing else", () => {
    expect(newHabitRow(d, "u1", "2026-12-01")).toEqual({ user_id: "u1", title: "Read", category: "rest", at_min: 1290, dur_min: 30, pattern: "weekly", weekdays: [0, 1, 3], locked: false, priority: 2, from_day: "2026-12-01" });
    expect(newHabitRow({ ...d, pattern: "daily" }, "u1", "2026-12-01").weekdays).toEqual([]);
  });
  it("a change goes to the habit and its planned copies; how often only to the habit", () => {
    expect(habitPatch({ atMin: 480, durMin: 45 })).toEqual({ rec: { at_min: 480, dur_min: 45 }, item: { start_min: 480, plan_start_min: 480, dur_min: 45, plan_dur_min: 45 } });
    expect(habitPatch({ pattern: "weekdays" })).toEqual({ rec: { pattern: "weekdays" }, item: {} });
    expect(habitPatch({ atMin: null }).item).toEqual({ start_min: null, plan_start_min: null });
  });
  it("what's wrong with a draft", () => {
    expect(draftProblem(d)).toBeNull();
    expect(draftProblem({ ...d, title: "  " })).toMatch(/name/);
    expect(draftProblem({ ...d, durMin: 2 })).toMatch(/5 minutes/);
    expect(draftProblem({ ...d, weekdays: [] })).toMatch(/day/);
  });
  it("settings: Tempo's defaults when there's no row, and back", () => {
    expect(settingsOf(null)).toEqual({ dayStartMin: 420, planEndMin: 1320, bufferMin: 60, breakBudgetMin: 60, pomWorkMin: 25, pomBreakMin: 5, rules: "" });
    expect(settingsRow({ dayStartMin: 450, rules: "No phone before 10" })).toEqual({ day_start_min: 450, rules: "No phone before 10" });
    expect(minOf("7:30")).toBe(450); expect(minOf("24:00")).toBeNull(); expect(hmOf(450)).toBe("07:30"); expect(hmOf(null)).toBe("");
  });
});
