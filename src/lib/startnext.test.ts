import { describe, expect, it } from "vitest";
import { oneThing, missCounts, morningFirst, morningOf, morningPlace, pace, startNext } from "./startnext";
import type { TempoItem } from "./tempoday";

const b = (id: string, start: number | null, dur: number, x: Partial<TempoItem> = {}): TempoItem =>
  ({ id, title: id, category: "work", kind: "task", start, dur, state: "planned", ...x });
const H = (h: number, m = 0) => h * 60 + m;

// Arnold's real day at 14:10 (Tempo, 2 Dec): what's left and the 14-day counts
const day = [
  b("Morning routine", H(7, 30), 30, { recurrenceId: "rM", state: "done" }),
  b("Lunch break", H(15), 60, { recurrenceId: "rL", category: "rest" }),
  b("Business schemes", H(16, 25), 180, { recurrenceId: "rB", priority: 1 }),
  b("Scroll", H(19, 25), 30, { recurrenceId: "rS" }),
  b("Reading", H(22), 30, { recurrenceId: "rR" }),
  b("Wall-stare", null, 10, { recurrenceId: "rW" }),
  b("GYM", null, 120, { recurrenceId: "rG" }),
  b("fahordas", null, 30, { recurrenceId: "rF" }),
  b("Buffer", null, 15, { kind: "buffer" }),
];
const miss = { rM: { done: 1, planned: 14 }, rL: { done: 4, planned: 14 }, rB: { done: 2, planned: 14 }, rS: { done: 1, planned: 14 }, rR: { done: 10, planned: 14 }, rW: { done: 0, planned: 14 }, rG: { done: 3, planned: 14 }, rF: { done: 1, planned: 14 } };

describe("startNext", () => {
  it("puts the most-skipped habits first when nothing is due, the rarest on top", () => {
    const r = startNext(day, H(14, 10), miss);
    expect(r[0].item.title).toBe("Wall-stare");
    expect(r[0].why).toBe("the one you skip most: done 0 of 14 · fits before Lunch break");
    expect(r.slice(0, 6).map((p) => p.item.title)).toEqual(["Wall-stare", "fahordas", "Scroll", "Business schemes", "GYM", "Lunch break"]);
    expect(r.find((p) => p.item.title === "Buffer")).toBeUndefined();
    expect(r.find((p) => p.item.title === "Morning routine")).toBeUndefined();
  });
  it("what's due or late beats everything", () => {
    const r = startNext(day, H(15, 12), miss);
    expect(r[0].item.title).toBe("Lunch break");
    expect(r[0].why).toBe("12 min late");
    expect(startNext(day, H(14, 57), miss)[0].why).toBe("due now");
  });
  it("a block long gone is missed, not startable", () => {
    const r = startNext([b("Early", H(8), 30), b("Later", H(18), 30)], H(12));
    expect(r.map((p) => p.item.title)).toEqual(["Later"]);
  });
  it("without counts: high priority, then what fits the free time, then by time", () => {
    const r = startNext([b("Late thing", H(20), 30), b("Big", null, 200), b("Short", null, 20), b("Key", H(18), 60, { priority: 1 })], H(16));
    expect(r.map((p) => [p.item.title, p.tier])).toEqual([["Key", 3], ["Short", 4], ["Late thing", 5], ["Big", 5]]);
    expect(r[1].why).toBe("fits before Key");
    expect(r[3].why).toBe("no set time");
    expect(r[2].why).toBe("at 20:00"); // timed after Key: it doesn't "fit before" it
  });
  it("a habit done often isn't pushed, and too few days don't count", () => {
    const r = startNext([b("Read", H(22), 30, { recurrenceId: "r" }), b("New", H(21), 30, { recurrenceId: "n" })], H(16), { r: { done: 10, planned: 14 }, n: { done: 0, planned: 2 } });
    expect(r.map((p) => p.tier)).toEqual([5, 5]);
  });
});

describe("pace", () => {
  it("protein at 14:10: behind the line, by how much", () => {
    const p = pace("atLeast", 62, 160, H(14, 10));
    expect(p.byNow).toBe(72);
    expect(p.state).toBe("behind");
    expect(p.gap).toBe(10);
    expect(pace("atLeast", 70, 160, H(14, 10)).state).toBe("ok");
    expect(pace("atLeast", 160, 160, H(9)).state).toBe("done");
  });
  it("calories and phone: over past the goal, near from 85 %", () => {
    expect(pace("atMost", 3050, 2600, H(16, 40))).toMatchObject({ state: "over", gap: 450 });
    expect(pace("atMost", 104, 120, H(14, 10))).toMatchObject({ state: "near", gap: 16 });
    expect(pace("atMost", 1480, 2600, H(14, 10)).state).toBe("ok");
  });
  it("the line is flat before waking and full after bed; a usual curve replaces the straight one", () => {
    expect(pace("atLeast", 0, 160, H(6)).byNow).toBe(0);
    expect(pace("atLeast", 0, 160, H(23, 30)).byNow).toBe(160);
    const usual = Array.from({ length: 24 }, (_, h) => (h < 12 ? 0 : 1)); // by the end of each hour: all eaten 12–13
    expect(pace("atLeast", 0, 160, H(12, 30), { usual }).byNow).toBe(80);
    expect(pace("atLeast", 0, 160, H(13), { usual }).byNow).toBe(160);
  });
});

describe("missCounts and morningOf", () => {
  it("counts each habit's copies and the done ones, not buffers or second pieces", () => {
    const m = missCounts([b("a", 0, 10, { recurrenceId: "r", state: "done" }), b("a", 0, 10, { recurrenceId: "r" }), b("a2", 0, 10, { recurrenceId: "r", parentId: "a" }), b("x", 0, 10)]);
    expect(m).toEqual({ r: { done: 1, planned: 2 } });
  });
  it("the morning routine waits for you till noon, even past its time; not the job", () => {
    const items = [b("Job", H(7), 480, { recurrenceId: "j", locked: true }), b("Morning routine", H(7, 30), 30, { recurrenceId: "m" }), b("Reading", H(22), 30, { recurrenceId: "r" })];
    expect(morningOf(items, H(7, 32))?.title).toBe("Morning routine");
    expect(morningOf(items, H(9, 40))?.title).toBe("Morning routine");
    expect(morningOf(items, H(12, 5))).toBeNull();
    expect(morningOf([{ ...items[1], state: "done" }], H(8))).toBeNull();
  });
});

describe("morningPlace", () => {
  const items = [b("Supplements", H(6, 45), 5, { recurrenceId: "s" }), b("Morning routine", H(7, 30), 30, { recurrenceId: "m" }), b("Reading", H(22), 30, { recurrenceId: "r" })];
  it("moves the morning routine to when you woke, on the 5 minutes", () => {
    expect(morningPlace(items, H(8, 12), H(8, 13))).toEqual({ item: items[1], at: H(8, 15) });
  });
  it("about there but something's planned before it: still placed, so it goes first (5 Dec)", () => {
    expect(morningPlace(items, H(7, 28), H(7, 29))).toEqual({ item: items[1], at: H(7, 30) });
  });
  it("not before now: woke at 6:50, opened at 7:02", () => {
    expect(morningPlace(items, H(6, 50), H(7, 2))?.at).toBe(H(7, 5));
  });
  it("leaves it when it's already about there, started, or long after waking", () => {
    expect(morningPlace(items.slice(1), H(7, 28), H(7, 29))).toBeNull();
    expect(morningPlace([{ ...items[1], actualStart: "2026-12-03T07:00:00Z", state: "running" }], H(6, 50), H(7))).toBeNull();
    expect(morningPlace(items, H(6), H(9, 30))).toBeNull();
    expect(morningPlace(items, null, H(8))).toBeNull();
  });
});

describe("morningFirst (5 Dec: the routine is always first, the rest after it; fixed ones stay)", () => {
  it("woke 8:10: the routine at 8:10, then what was planned before it in its order; a fixed one and a started one stay", () => {
    const items = [b("sup", H(6, 45), 5), b("walk", H(7), 20), b("call", H(7, 30), 30, { locked: true }), b("ran", H(7, 40), 10, { state: "running", actualStart: "x" }),
      b("rt", H(7, 30), 30, { recurrenceId: "m" }), b("lunch", H(13), 40)];
    expect(morningFirst(items, items[4], H(8, 10))).toEqual({ moves: [{ id: "rt", start: H(8, 10) }, { id: "sup", start: H(8, 40) }, { id: "walk", start: H(8, 45) }], moved: ["sup", "walk"], span: 55 });
  });
});

describe("oneThing", () => {
  const id = (r: ReturnType<typeof oneThing>) => `${r.k}:${"item" in r ? r.item.title : ""}`;
  const main = b("Main", H(9), 90), lunch = b("Lunch", H(12), 30), call = b("Call", H(16), 30), loose = b("Loose", null, 20);
  it("what runs first; then the main thing once its time came, late too; then what's due", () => {
    expect(id(oneThing([main, { ...call, state: "running" }], H(12), main.id))).toBe("running:Call");
    expect(id(oneThing([main, lunch, call], H(12, 5), main.id))).toBe("open:Main");
    expect(id(oneThing([main, lunch], H(9, 20), main.id))).toBe("due:Main");
    expect(id(oneThing([loose, lunch, call], H(12, 5), loose.id))).toBe("due:Lunch");
  });
  it("in a gap, a main thing that went by (or has no time) is the one; later today it waits its turn", () => {
    expect(id(oneThing([main, call], H(14), main.id))).toBe("open:Main");
    expect(id(oneThing([main, { ...lunch, title: "Dinner", start: H(19) }], H(19, 10), main.id))).toBe("due:Dinner"); // hours later it lets go
    expect(id(oneThing([loose, call], H(14), loose.id))).toBe("open:Loose");
    expect(id(oneThing([b("Early", H(15), 20), call], H(14), call.id))).toBe("next:Early");
  });
  it("done, it's no longer the one; no clock left, then what has no time; else free", () => {
    expect(id(oneThing([{ ...main, state: "done" }, call], H(14), main.id))).toBe("next:Call");
    expect(id(oneThing([loose], H(20)))).toBe("open:Loose");
    expect(id(oneThing([main], H(20)))).toBe("free:");
  });
});
