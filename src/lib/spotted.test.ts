import { describe, expect, it } from "vitest";
import { spotBlocks } from "./spotted";
import type { HrMinute, StepBucket } from "./band";
import type { Block } from "./dayline";

const MIN = 60_000, T0 = new Date("2026-12-01T00:00:00").getTime();
const at = (h: number, m = 0) => T0 + (h * 60 + m) * MIN;
/** 5-minute step windows from h:m for n windows at `perMin` steps a minute. */
const walk = (h: number, m: number, n: number, perMin: number): StepBucket[] => Array.from({ length: n }, (_, i) => [at(h, m + i * 5), 5, perMin * 5]);
const quiet = (from: number, to: number): StepBucket[] => { const o: StepBucket[] = []; for (let t = from; t < to; t += 5 * MIN) o.push([t, 5, 40]); return o; };
const hrFlat = (from: number, to: number, bpm: number): HrMinute[] => { const o: HrMinute[] = []; for (let t = from; t < to; t += MIN) o.push([t, bpm, bpm - 2, bpm + 2]); return o; };
const base = { rhr: 58, taken: [] as Block[], workouts: [], from: T0 };

describe("spotBlocks", () => {
  it("a 25-min walk at walking pace, with its steps", () => {
    const s = spotBlocks({ ...base, steps: [...quiet(at(7), at(17, 40)), ...walk(17, 40, 5, 100)], hr: hrFlat(at(17, 40), at(18, 5), 95), now: at(19) });
    expect(s).toEqual([{ id: `spot:${at(17, 40)}`, kind: "walk", from: at(17, 40), to: at(18, 5), steps: 2500, bpm: 95 }]);
  });
  it("a run when the heart says so; a workout without the steps", () => {
    const run = spotBlocks({ ...base, steps: walk(7, 0, 4, 150), hr: hrFlat(at(7), at(7, 20), 152), now: at(9) });
    expect(run.map((x) => x.kind)).toEqual(["run"]);
    const gym = spotBlocks({ ...base, steps: quiet(at(18), at(19)), hr: [...hrFlat(at(17), at(18), 70), ...hrFlat(at(18), at(18, 50), 118)], now: at(20) });
    expect(gym.map((x) => [x.kind, x.from, x.to])).toEqual([["workout", at(18), at(18, 50)]]);
  });
  it("a short gap doesn't split a walk; a long one does, and too short isn't a walk", () => {
    const s = spotBlocks({ ...base, steps: [...walk(9, 0, 2, 100), ...walk(9, 15, 2, 100)], hr: [], now: at(11) });
    expect(s.length).toBe(1); expect(s[0].to - s[0].from).toBe(25 * MIN);
    expect(spotBlocks({ ...base, steps: [...walk(9, 0, 1, 100), ...walk(9, 30, 1, 100)], hr: [], now: at(11) })).toEqual([]);
  });
  it("not what's on the day already, not still going, not one waved away", () => {
    const steps = walk(17, 40, 5, 100);
    const logged: Block = { id: "d:1", title: "Walk", cat: "health", from: at(17, 35), to: at(18, 10), state: "done", source: "log" };
    expect(spotBlocks({ ...base, steps, hr: [], taken: [logged], now: at(19) })).toEqual([]);
    expect(spotBlocks({ ...base, steps, hr: [], now: at(18, 7) })).toEqual([]);
    expect(spotBlocks({ ...base, steps, hr: [], now: at(19), dismissed: [`spot:${at(17, 40)}`] })).toEqual([]);
    const gym = spotBlocks({ ...base, steps: [], hr: hrFlat(at(18), at(18, 50), 118), workouts: [{ id: "w", template: "Push", startedAt: at(17, 55), endedAt: at(18, 55) }], now: at(20) });
    expect(gym).toEqual([]);
  });
  it("an ordinary desk day spots nothing (null control): pottering steps, a heart in the 60s–80s, a coffee bump", () => {
    const hr = [...hrFlat(at(8), at(12), 72), ...hrFlat(at(12), at(12, 10), 96), ...hrFlat(at(12, 10), at(20), 75)];
    expect(spotBlocks({ ...base, steps: quiet(at(8), at(20)), hr, now: at(21) })).toEqual([]);
  });
});
