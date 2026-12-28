import { describe, expect, it } from "vitest";
import { eveningRows, fitChoices, freeSlot, openings, rescue, typical } from "./follow";
import { dayFacts } from "./dayfacts";
import { markAt } from "./daymark";
import { atMinute, addDays } from "./time";
import type { TempoItem } from "./tempoday";
const day = "2026-12-02",
  next = addDays(day, 1),
  b = { dayStartMin: 540, planEndMin: 1380 };
const task = (id: string, start: number, dur: number, o: Partial<TempoItem> = {}): TempoItem => ({
  kind: "task",
  day,
  id,
  title: id,
  state: "planned",
  category: "work",
  start,
  dur,
  ...o,
});
const edit = task("Edit", 600, 120),
  call = task("Call", 540, 60, { locked: true, day: next });
describe("recover a late day", () => {
  it("uses a real gap around fixed work tomorrow", () => {
    const r = rescue(edit, [edit], [call], day, 1270, 1380, b);
    expect(r.rest).toEqual({ day: next, start: 600, dur: 110 });
    expect(r.whole).toEqual({ day: next, start: 600, dur: 120 });
  });
  it("can finish today or split over an appointment", () => {
    expect(rescue(edit, [edit], [], day, 790, 1380, b).rest).toEqual({ day, start: 800, dur: 110 });
    expect(rescue(edit, [edit, task("Meeting", 805, 50)], [], day, 790, 1380, b).rest?.start).toBe(855);
  });
  it("protects the first ten minutes, sleep, duplicates, locks and deadlines", () => {
    expect(rescue(edit, [edit, task("Call", 790, 60)], [], day, 790, 1380, b).rest).toBeNull();
    expect(rescue(edit, [edit], [], day, 1375, 1380, b).rest).toBeNull();
    expect(rescue(edit, [edit], [edit], day, 1270, 1380, b).whole).toBeNull();
    expect(rescue({ ...edit, locked: true }, [edit], [], day, 1270, 1380, b).whole).toBeNull();
    expect(rescue({ ...edit, dueDate: day }, [edit], [], day, 1270, 1380, b).rest).toBeNull();
    expect(freeSlot([], day, 600, 800, 80, { ...edit, windowEnd: 675 })).toBeNull();
  });
  it("a starter never finishes the main task even if the timer ran over", () => {
    const first = task("s", 1270, 12, {
      parentId: "Edit",
      title: "Edit",
      notes: "First 10 minutes · Save my day",
      est: 120,
      planDur: 10,
      planStart: 600,
      state: "done",
      actualStart: new Date(atMinute(day, 1270)).toISOString(),
      actualEnd: new Date(atMinute(day, 1282)).toISOString(),
    });
    const f = dayFacts(
      day,
      { items: [first], entries: [], workouts: [], intervals: [], steps: null, linked: true, stepGoal: 9000, kcalGoal: 2500, sleep: new Map() },
      atMinute(day, 1300),
    );
    expect(f.items[0]).toMatchObject({ main: true, min: 120, doneAt: null });
    expect(markAt(f)?.parts.find((p) => p.id === "main")?.got).toBeLessThan(5);
  });
});
describe("tomorrow's plan", () => {
  it("uses the median of actual work after three sessions and excludes partial work", () => {
    const data = [90, 105, 390].map((n, k) =>
      task("" + k, 600, 45, {
        title: "Edit",
        state: "done",
        actualStart: new Date(atMinute(day, 600)).toISOString(),
        actualEnd: new Date(atMinute(day, 600 + n)).toISOString(),
      }),
    );
    expect(typical("Edit", "work", data.slice(1), [])).toBeNull();
    expect(typical("Edit", "work", [...data, { ...data[0], parentId: "other" }], [])).toEqual({ dur: 105, n: 3 });
    expect(typical("Edit", "work", data, [{ itemId: "1", id: "i", from: 0, to: 800 * 1000, kind: "work" }])?.dur).toBe(90);
    expect(typical("Edit", "home", data, [])).toBeNull();
  });
  it("leaves out fixed and repeated work and names what cannot fit", () => {
    const choices = eveningRows([edit, call, task("Edit", 700, 45), task("Read", 650, 60)], [call], [], day, b);
    const result = fitChoices(choices, [call], next, { ...b, planEndMin: 730 });
    expect(result.bookings.map((r) => r.start)).toEqual([600]);
    expect(result.left).toEqual(["Read"]);
  });
  it("fits actions around lunch and evening blocks", () => {
    const there = [task("Lunch", 790, 45), task("Read", 1320, 60)];
    expect(openings("move", there, next, b)[0].start).toBe(835);
    expect(openings("night", there, next, b)[0].start).toBe(1290);
    expect(openings("protein", there, next, b)[0].start).toBe(690);
    expect(openings("move", [task("Away", 0, 1440)], next, b)).toEqual([]);
  });
});
