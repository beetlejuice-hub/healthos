import { describe, expect, it } from "vitest";
import { planDrop, planEdit } from "./rehome";
import type { Item } from "./types";

const block = (id: string, start: number, dur: number, extra: Partial<Item> = {}): Item => ({
  id, day: "2026-10-01", title: id, category: "work", kind: "task", locked: false,
  planStart: start, planDur: dur, start, dur, actualStart: null, actualEnd: null,
  state: "planned", estimateMin: null, priority: 2, dueDate: null, dueTimeMin: null,
  notes: null, recurrenceId: null, pomodoro: null, sort: start, windowStart: null,
  windowEnd: null, budgetMin: null, parentId: null, ...extra,
});

const CTX = { earliest: 15 * 60 + 40, dayStart: 420, planEnd: 1320, today: "2026-10-01" };

describe("planEdit", () => {
  // The case that found it: a window running since 11:00, stretched from 16:00 to end at 20:00.
  // Ads and Gym are pushed after it; Gym no longer fits before Night routine and is evicted.
  const win = block("gf", 660, 300, { state: "running", locked: true, category: "social" });
  const ads = block("ads", 990, 90);
  const gym = block("gym", 1080, 60, { category: "health" });
  const night = block("night", 1290, 30, { locked: true, category: "health" });
  const items = [win, ads, gym, night];

  const { afterEdit, settled } = planEdit(items, "gf", (i) => ({ ...i, dur: 540 }), 1200, CTX.earliest, CTX);
  const startOf = (id: string) => {
    const moved = settled.moves.find((m) => m.id === id);
    return moved ? moved.start : afterEdit.find((i) => i.id === id)!.start;
  };

  it("never re-homes an evicted block into the time the edit just claimed", () => {
    // Before the fix, Gym was re-homed against the day from before the edit, when the window
    // still ended at 16:00 — so 16:00 looked free and Gym landed inside the window.
    // Nothing fits after 20:00 (Ads to 21:30, then Night routine), and everything before it now
    // belongs to the window — so the only right answer is "no set time".
    expect(settled.moves.some((m) => m.id === "gym")).toBe(false);
    expect(settled.evictions).toContain("gym");
  });

  it("pushes what follows the window to its new end", () => {
    expect(startOf("ads")).toBe(1200);
  });

  it("applies the edit itself", () => {
    expect(afterEdit.find((i) => i.id === "gf")!.dur).toBe(540);
  });
});

describe("what gives way (8 Oct)", () => {
  // The day runs long; Lunch (a Should) is pushed, and Business schemes (a Must) after it runs
  // into Night Routine. Lunch leaving lets Business schemes close up and fit.
  const job = block("job", 600, 120, { state: "running" });
  const lunch = block("lunch", 840, 60, { title: "Lunch break" });
  const bs = block("bs", 960, 120, { priority: 1, title: "Business schemes" });
  const night = block("night", 1275, 45, { locked: true });
  const ctx = { ...CTX, earliest: 700, planEnd: 1320 };
  // Job to 18:30: Lunch 18:30–19:30, Business schemes 19:30–21:30 hits Night Routine at 21:15.
  const run = (list: Item[], extra: { protect?: Set<string> } = {}) =>
    planEdit(list, "job", (i) => ({ ...i, dur: 510 }), 1110, 700, { ...ctx, ...extra }).settled;

  it("a less important block leaves so the Must keeps a time", () => {
    const s = run([job, lunch, bs, night]);
    expect(s.evictions).toEqual(["lunch"]);
    expect(s.gaveWay).toEqual([{ id: "lunch", gave: "Lunch break", for: "Business schemes" }]);
    expect(s.moves.find((m) => m.id === "bs")?.start).toBe(1110);
  });

  it("only a clean trade: never one that costs another block too", () => {
    // IG after Business schemes would be pushed out by the swap — so no swap.
    const ig = block("ig", 1110, 60, { title: "Checking IG" });
    const s = run([job, lunch, bs, ig, night]);
    expect(s.gaveWay).toEqual([]);
    expect(s.evictions).toContain("bs");
  });

  it("an equal never gives way — unless the evicted one was missed yesterday", () => {
    const bs2 = { ...bs, priority: 2 as const };
    expect(run([job, lunch, bs2, night]).gaveWay).toEqual([]);
    const missed = run([job, lunch, bs2, night], { protect: new Set(["bs"]) });
    expect(missed.evictions).toEqual(["lunch"]);
  });

  it("nothing fixed gives way", () => {
    expect(run([job, { ...lunch, locked: true }, bs, night]).gaveWay).toEqual([]);
  });
});

describe("nothing is pushed into the night (13 Oct)", () => {
  // A whole-day event added 12:00–22:00 over a day with Lunch, Business schemes and Reading (fixed).
  const ctx = { ...CTX, earliest: 700, planEnd: 22 * 60 };
  it("blocks the push would start past the day's end leave the day, the fixed one stays", () => {
    const event = block("event", 720, 0);
    const lunch = block("lunch", 840, 60, { recurrenceId: "r-lunch" });
    const bs = block("bs", 960, 90, { recurrenceId: "r-bs" });
    const reading = block("reading", 1320, 30, { locked: true });
    const { settled } = planEdit([event, lunch, bs, reading], "event", (i) => ({ ...i, dur: 600 }), 1320, 700, ctx);
    expect(settled.evictions.sort()).toEqual(["bs", "lunch"]);
    expect(settled.moves.some((m) => m.start >= 22 * 60)).toBe(false);
  });

  it("a block pushed to start before the end may still run a little past it", () => {
    const anchor = block("a", 1200, 60, { state: "running" });
    const late = block("late", 1290, 60);
    const { settled } = planEdit([anchor, late], "a", (i) => ({ ...i, dur: 120 }), 1310, 700, ctx);
    expect(settled.moves).toEqual([{ id: "late", start: 1310 }]);
  });
});

describe("alongside (GG3, 13 Oct)", () => {
  const ctx = { ...CTX, earliest: 700, planEnd: 22 * 60 };
  it("an alongside block grown over the day pushes nothing", () => {
    const event = block("event", 720, 60, { alongside: true });
    const lunch = block("lunch", 840, 60);
    const { settled } = planEdit([event, lunch], "event", (i) => ({ ...i, dur: 600 }), 1320, 700, ctx);
    expect(settled.moves).toEqual([]);
    expect(settled.evictions).toEqual([]);
  });

  it("and a block running long goes past it as if it weren't there", () => {
    const a = block("a", 720, 60, { state: "running" });
    const event = block("event", 780, 300, { alongside: true });
    const b = block("b", 790, 30);
    const { settled } = planEdit([a, event, b], "a", (i) => ({ ...i, dur: 90 }), 810, 700, ctx);
    expect(settled.moves).toEqual([{ id: "b", start: 810 }]);
  });
});

describe("a drop pushes what it lands on (29 Oct)", () => {
  const ctx = { ...CTX, earliest: 0, planEnd: 22 * 60 };
  it("dragged up onto another block's start: that block goes after it", () => {
    const a = block("a", 780, 60);   // 13:00
    const b = block("b", 960, 30);   // 16:00, dragged to 13:00
    const { settled } = planDrop([a, b], "b", 780, 30, 0, ctx);
    expect(settled.moves).toEqual([{ id: "a", start: 810 }]);
  });
  it("dropped into the middle of one: it moves after the dropped block too", () => {
    const a = block("a", 780, 60);
    const b = block("b", 960, 30);
    const { settled } = planDrop([a, b], "b", 800, 30, 0, ctx);
    expect(settled.moves).toEqual([{ id: "a", start: 830 }]);
  });
  it("a fixed block it lands on stays", () => {
    const a = block("a", 780, 60, { locked: true });
    const b = block("b", 960, 30);
    const { settled } = planDrop([a, b], "b", 780, 30, 0, ctx);
    expect(settled.moves).toEqual([]);
  });
});
