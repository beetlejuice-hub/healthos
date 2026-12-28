import { describe, expect, it } from "vitest";
import { withMark } from "./daymarks";
import type { Block } from "./dayline";
import { dayGaps, gapsOf } from "./gaps";

const T = (h: number, m = 0) => new Date(2026, 11, 2, h, m).getTime();
const s = (a: number, z: number) => ({ from: a, to: z });

describe("gapsOf", () => {
  it("finds the stretch between two logged blocks, newest first", () => {
    const g = gapsOf([s(T(8), T(9)), s(T(12, 30), T(13)), s(T(15), T(16))], T(7, 30), T(16, 20), false);
    expect(g.map((x) => [new Date(x.from).getHours(), new Date(x.to).getHours()])).toEqual([[13, 15], [9, 12], [7, 8]]);
    expect(g.every((x) => !x.open)).toBe(true);
  });

  it("skips short holes and overlapping spans", () => {
    const g = gapsOf([s(T(8), T(10)), s(T(9), T(11)), s(T(11, 20), T(12))], T(8), T(12, 10), false);
    expect(g).toEqual([]);
  });

  it("asks about the stretch up to now only once it's an hour and nothing runs", () => {
    expect(gapsOf([s(T(8), T(9))], T(8), T(9, 40), false)).toEqual([]);
    const g = gapsOf([s(T(8), T(9))], T(8), T(10, 7), false);
    expect(g).toEqual([{ id: `gap:${T(9)}`, from: T(9), to: T(10, 5), open: true }]);
    expect(gapsOf([s(T(8), T(9))], T(8), T(11), true)).toEqual([]);
  });

  it("starts at waking, else the first thing logged", () => {
    expect(gapsOf([s(T(10), T(11))], T(7), T(11, 10), false).map((x) => x.from)).toEqual([T(7)]);
    expect(gapsOf([s(T(10), T(11))], null, T(11, 10), false)).toEqual([]);
    expect(gapsOf([], null, T(12), false)).toEqual([]);
  });

  it("never asks again about a skipped one", () => {
    const all = gapsOf([s(T(8), T(9)), s(T(11), T(12))], T(8), T(12, 5), false);
    expect(all).toHaveLength(1);
    expect(gapsOf([s(T(8), T(9)), s(T(11), T(12))], T(8), T(12, 5), false, [all[0].id])).toEqual([]);
  });
});

describe("automatic gaps", () => {
  const block = (from: number, to: number | null, state: Block["state"] = "done"): Block =>
    ({ id: "1", title: "Test", cat: "work", source: "tempo", state, from, to });
  it("uses whole minutes inside the real boundaries, including after seconds", () => {
    const gaps = dayGaps([block(T(8), T(9, 2) + 6000), block(T(10, 4) + 2000, null, "running")], [], [], T(4), null, T(12));
    expect(gaps).toEqual([{ from: T(9, 3), to: T(10, 4), id: "gap:" + T(9, 3), open: false, before: "Test", after: "Test" }]);
  });
  it("ignores plans, older workouts and skipped tasks, counts sleep and active workouts", () => {
    const work = [{ startedAt: T(2), endedAt: null }, { startedAt: T(12), endedAt: null }];
    const tasks = [block(T(8), T(9), "plan"), block(T(9), T(10), "skipped")];
    const sleep = [s(T(0), T(7)), s(T(10), T(11))];
    expect(dayGaps(tasks, work, sleep, T(4), T(7), T(14)).map((g) => [g.from, g.to])).toEqual([[T(11), T(12)], [T(7), T(10)]]);
    expect(dayGaps(tasks, [], sleep, T(4), null, T(14))).toEqual([]);
  });
  it("tracks an open gap from the first actual activity and remembers Skip as time advances", () => {
    const tasks = [block(T(8), T(9))];
    const [g] = dayGaps(tasks, [], [], T(4), null, T(10));
    const marks = withMark({ today: { off: true } }, "today", { skippedGaps: [g.id] });
    expect(dayGaps(tasks, [], [], T(4), null, T(12), marks.today.skippedGaps)).toEqual([]);
    expect(withMark(marks, "today", { skippedGaps: [] })).toEqual({ today: { off: true } });
  });
});
