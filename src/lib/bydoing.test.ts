import { describe, expect, it } from "vitest";
import { afterBy, heartBy, segments, workBands } from "./bydoing";
import type { HrMinute } from "./band";
import type { Entry } from "./types";

const MIN = 60_000, D0 = new Date("2026-11-01T00:00:00").getTime(), DAY = 86_400_000;
/** A seeded random, so the fake weeks are the same every run. */
const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** 30 days: deep work 9–11, a walk 12:30–13:00, Instagram 21–21:40, each with a check-in at its end. `effect`: how much the
 *  walk lifts and Instagram drops what's felt after; noise ±1.5. */
function weeks(effect: number, seed = 7): Entry[] {
  const r = rnd(seed), es: Entry[] = [];
  const add = (d: number, what: string, h: number, m: number, len: number, shift: number) => {
    const at = D0 + d * DAY + (h * 60 + m) * MIN, end = at + len * MIN;
    es.push({ id: `d${d}${what}`, kind: "doing", at, what, end });
    const v = Math.max(1, Math.min(10, Math.round(6 + shift + (r() - 0.5) * 3)));
    es.push({ id: `f${d}${what}`, kind: "feel", at: end + 5 * MIN, mood: v, energy: v });
  };
  for (let d = 0; d < 30; d++) { add(d, "Deep work", 9, 0, 120, 0); add(d, "Walk", 12, 30, 30, effect); add(d, "Instagram", 21, 0, 40, -effect); }
  return es;
}
const NOW = D0 + 31 * DAY;

describe("afterBy", () => {
  it("finds a planted lift and drop, the right way round", () => {
    const a = afterBy(weeks(1.5), NOW);
    expect(a.map((x) => x.what)).toEqual(["Walk", "Deep work", "Instagram"]);
    expect(a[0].delta).toBeGreaterThan(1); expect(a[0].clear).toBe(true);
    expect(a[2].delta).toBeLessThan(-1); expect(a[2].clear).toBe(true);
  });
  it("null control: no effect planted, nothing is called clear (20 fake people)", () => {
    let clear = 0;
    for (let s = 1; s <= 20; s++) clear += afterBy(weeks(0, s * 101), NOW).filter((x) => x.clear).length;
    expect(clear).toBeLessThanOrEqual(3); // 60 tests at ~5 % each
  });
  it("under 5 blocks, nothing", () => {
    expect(afterBy(weeks(1.5).filter((e) => e.at < D0 + 4 * DAY), NOW)).toEqual([]);
  });
  it("segments: an open one isn't counted, a next one ends the last", () => {
    const es: Entry[] = [{ id: "a", kind: "doing", at: D0, what: "A" }, { id: "b", kind: "doing", at: D0 + 30 * MIN, what: "B" }];
    expect(segments(es, D0 + DAY)).toEqual([{ what: "A", from: D0, to: D0 + 30 * MIN }]);
  });
});

describe("workBands and heartBy", () => {
  it("work blocks by when they started", () => {
    expect(workBands(weeks(1), NOW).map((b) => b.band)).toEqual(["morning"]);
  });
  it("heart over resting, per kind of thing", () => {
    const es: Entry[] = [0, 1, 2].flatMap((d) => [{ id: `g${d}`, kind: "doing" as const, at: D0 + d * DAY + 18 * 60 * MIN, what: "Gym", end: D0 + d * DAY + 19 * 60 * MIN }]);
    const hr: HrMinute[] = []; for (let d = 0; d < 3; d++) for (let m = 0; m < 60; m++) hr.push([D0 + d * DAY + (18 * 60 + m) * MIN, 120, 110, 130]);
    const rhr = { "2026-11-01": 60, "2026-11-02": 60, "2026-11-03": 60 };
    expect(heartBy(es, hr, rhr, NOW, (t) => new Date(t).toISOString().slice(0, 10))).toEqual([{ what: "Gym", n: 3, over: 60 }]);
  });
});
