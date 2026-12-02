import { describe, expect, it } from "vitest";
import { arcPath, colorOf, dialArcs, pointAt } from "./dial";
import type { Block } from "./dayline";

const D0 = new Date("2026-12-01T00:00:00").getTime(), MIN = 60_000;
const at = (h: number, m = 0) => D0 + (h * 60 + m) * MIN;
const blk = (id: string, a: number, b: number | null, state: Block["state"], title = id, cat = "work"): Block => ({ id, title, cat, from: a, to: b, state, source: "tempo" });

describe("the dial", () => {
  it("midnight at the bottom, 6 left, noon on top, 18 right", () => {
    const r = 100, c = 160;
    const near = (p: [number, number], q: [number, number]) => Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6;
    expect(near(pointAt(0, r), [c, c + r])).toBe(true);
    expect(near(pointAt(360, r), [c - r, c])).toBe(true);
    expect(near(pointAt(720, r), [c, c - r])).toBe(true);
    expect(near(pointAt(1080, r), [c + r, c])).toBe(true);
  });
  it("arcs: the big-arc flag over 12 h, nothing for nothing", () => {
    expect(arcPath(0, 800, 100)).toContain(" 0 1 1 ");
    expect(arcPath(0, 60, 100)).toContain(" 0 0 1 ");
    expect(arcPath(60, 60, 100)).toBe("");
  });
  it("plan outside, what happened inside, sleep too", () => {
    const arcs = dialArcs({ blocks: [blk("gym", at(7), at(8), "done", "Gym", "health"), blk("t", at(13, 35), null, "running", "Thesis"), blk("e", at(15, 30), at(16), "plan", "Emails")], sleep: [{ start: at(0) - 20 * MIN, end: at(7, 10) }], dayStart: D0, now: at(14, 20) });
    expect(arcs.map((a) => a.kind)).toEqual(["sleep", "real", "now", "plan"]);
    expect(colorOf({ cat: "health", title: "Gym", state: "done" })).toBe("var(--cat-train)");
    expect(colorOf({ cat: "health", title: "Walk", state: "done" })).toBe("var(--cat-outside)");
  });
});
