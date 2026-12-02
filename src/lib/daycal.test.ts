import { describe, expect, it } from "vitest";
import { lanesOf, lineUpSlots } from "./daycal";

const L = (list: [string, number, number][]) => lanesOf(list.map(([b, a, z]) => ({ b, a, z }))).map((p) => `${p.b}:${p.lane}/${p.lanes}`).sort();

describe("lanesOf", () => {
  it("blocks one after another each get the whole width", () => expect(L([["a", 0, 30], ["b", 30, 60]])).toEqual(["a:0/1", "b:0/1"]));
  it("two overlapping sit side by side", () => expect(L([["a", 0, 60], ["b", 30, 90]])).toEqual(["a:0/2", "b:1/2"]));
  it("a lane frees up when its block ends; the cluster keeps its width", () => expect(L([["a", 0, 120], ["b", 0, 30], ["c", 40, 60], ["d", 200, 230]])).toEqual(["a:0/2", "b:1/2", "c:1/2", "d:0/1"]));
});

describe("lineUpSlots", () => {
  it("the first now, each next one after the one before, on the 5 minutes", () => {
    expect(lineUpSlots([30, 60, 10], 14 * 60 + 12)).toEqual([852, 885, 945]);
  });
  it("one alone starts now", () => expect(lineUpSlots([45], 600)).toEqual([600]));
});
