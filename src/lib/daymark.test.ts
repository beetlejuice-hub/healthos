import { describe, expect, it } from "vitest";
import { gainOf, gapTo, markAt, planAt, planTarget, usualAt, weekBars, type DayFacts, type MarkItem, forecast } from "./daymark";

const item = (id: string, min: number, o: Partial<MarkItem> = {}): MarkItem => ({ id, min, ...o });
const facts = (o: Partial<DayFacts> = {}): DayFacts => ({ day: "2026-12-16", opened: true, sleep: 80, items: [], steps: [{ at: 0, total: 0 }], stepGoal: 8000, checkins: [], slips: [], ...o });
/** The 12 blocks of his real plan: 895 min, lunch and planned scrolling free, 805 that earn. */
const real = (done: string[], at = 1200) => [
  item("morning", 30), item("ai", 60), item("business", 180), item("errand", 30), item("life1", 120), item("lunch", 60, { free: true }),
  item("scroll", 30, { free: true }), item("night", 45), item("read", 30), item("gym", 120), item("life2", 180), item("meditate", 10),
].map((i) => (done.includes(i.id) ? { ...i, doneAt: at } : i));

describe("markAt: his real days", () => {
  const d16 = facts({ sleep: 90, items: real(["morning", "ai", "errand", "gym"]), workoutAt: 1100, checkins: [800, 1200], routineAt: 500 });
  it("Wed 16 Dec: gym and 3 blocks is 61, and 81 with a main thing done", () => {
    expect(markAt(d16)!.score).toBe(61);
    expect(markAt({ ...d16, items: [...d16.items, item("video", 60, { main: true, doneAt: 900 })] })!.score).toBe(81);
  });
  it("Sun 13 Dec: lunch and a long scroll don't earn, and the overrun costs", () => {
    const d13 = facts({ sleep: 90, weekend: true, items: real(["morning", "ai", "lunch", "scroll"]), checkins: [800], routineAt: 500, slips: [{ at: 900, pts: 5, why: "scroll 127 min over" }] });
    expect(markAt(d13)!.score).toBe(37);
  });
  it("the day he calls a 90 lands near it, the one he calls a 30 lands low", () => {
    const good = markAt(facts({ items: [...real(["business", "life1", "morning", "gym", "ai", "errand"]), item("v", 60, { main: true, doneAt: 700 })], workoutAt: 1000, checkins: [700, 1200], routineAt: 480 }))!.score;
    const bad = markAt(facts({ sleep: 50, items: real(["ai"]), steps: [{ at: 1300, total: 2400 }], checkins: [1200], slips: [{ at: 900, pts: 5, why: "3–5 cigarettes" }, { at: 1300, pts: 3, why: "over on calories" }] }))!.score;
    expect(good).toBeGreaterThanOrEqual(85); expect(good).toBeLessThanOrEqual(98);
    expect(bad).toBeGreaterThanOrEqual(20); expect(bad).toBeLessThanOrEqual(35);
  });
});

describe("markAt: rules", () => {
  it("wakes up at 15–30, set by sleep; an unknown night gives nothing and the rest counts for more (PLAN 265)", () => {
    expect(markAt(facts({ sleep: 0 }))!.raw).toBe(15);
    expect(markAt(facts({ sleep: 100 }))!.raw).toBe(30);
    expect(markAt(facts({ sleep: null }))!.raw).toBe(15);
    const all = facts({ sleep: null, items: [item("m", 60, { main: true, doneAt: 1 }), item("a", 600, { doneAt: 1 })], workoutAt: 1, checkins: [1, 2], routineAt: 1 });
    expect(markAt(all)!.score).toBe(100);
  });
  it("everything done on a perfect night is 100, never more", () => {
    const all = facts({ sleep: 100, items: [item("m", 60, { main: true, doneAt: 1 }), item("a", 600, { doneAt: 1 })], workoutAt: 1, checkins: [1, 2, 3, 4], routineAt: 1 });
    expect(markAt(all)!.score).toBe(100);
  });
  it("slips stop at −10 and never go under 0", () => {
    expect(markAt(facts({ sleep: 100, slips: [{ at: 1, pts: 8, why: "" }, { at: 2, pts: 9, why: "" }] }))!.raw).toBe(20);
  });
  it("sick or no band: moving is left out and the rest still reaches 100", () => {
    const f = { sleep: 100, items: [item("m", 60, { main: true, doneAt: 1 }), item("a", 600, { doneAt: 1 })], checkins: [1, 2], routineAt: 1 };
    for (const o of [{ sick: true }, { steps: null }]) { const m = markAt(facts({ ...f, ...o }))!; expect(m.score).toBe(100); expect(m.left).toEqual(["move"]); }
  });
  it("a sick day asks for a quarter of the plan, an hour at least (PLAN 265)", () => {
    expect(planTarget(facts({ sick: true, items: [item("a", 30)] }))).toBe(60);
    expect(planTarget(facts({ sick: true, items: [item("a", 400)] }))).toBe(100);
  });
  it("a missing log costs nothing: only a slip he logged takes points", () => {
    expect(markAt(facts())!.parts.some((p) => p.got < 0)).toBe(false);
  });
  it("a main thing worked on but not finished gets up to half; an empty one doesn't divide by zero", () => {
    const main = (worked: number, min = 60) => markAt(facts({ items: [item("m", min, { main: true, worked })] }))!.parts.find((p) => p.id === "main")!.got;
    expect([main(0), main(15), main(30), main(60), main(5, 0)]).toEqual([0, 5, 10, 10, 0]);
  });
  it("a nearly empty plan isn't a free 30; the weekend asks for less", () => {
    expect(planTarget(facts({ items: [item("a", 30)] }))).toBe(180);
    expect(planTarget(facts({ items: real([]) }))).toBeCloseTo(563.5);
    expect(planTarget(facts({ weekend: true, items: real([]) }))).toBeCloseTo(322);
  });
  it("a day off and an unopened day have no score", () => {
    expect(markAt(facts({ off: true }))).toBeNull();
    expect(markAt(facts({ opened: false }))).toBeNull();
  });
  it("only goes up through the day unless there's a slip", () => {
    const f = facts({ items: real(["morning", "ai"], 700), workoutAt: 1000, checkins: [780, 1050], steps: [{ at: 600, total: 1000 }, { at: 1000, total: 9000 }] });
    const v = Array.from({ length: 24 }, (_, h) => markAt(f, h * 60)!.raw);
    expect(v.every((x, i) => !i || x >= v[i - 1])).toBe(true);
    expect(v[23]).toBeGreaterThan(v[8]);
  });
});

describe("ahead or behind", () => {
  const past = (n: number, at: number, weekend = false) => Array.from({ length: n }, (_, i) => facts({ day: `d${i}${weekend}`, weekend, items: [item("m", 60, { main: true, doneAt: at })] }));
  it("finds a planted usual: main thing done by 10:00 on past days, not yet today", () => {
    const u = usualAt(past(6, 600), 660)!;
    expect(gapTo(markAt(facts({ items: [item("m", 60, { main: true })] }), 660)!.raw, u)).toEqual({ by: 20, state: "behind" });
    expect(gapTo(markAt(facts({ items: [item("m", 60, { main: true })] }), 540)!.raw, usualAt(past(6, 600), 540))).toEqual({ by: 0, state: "on" });
  });
  it("a day like all the others is on track at every hour", () => {
    const p = past(6, 600);
    for (let t = 420; t <= 1380; t += 60) expect(gapTo(markAt(p[0], t)!.raw, usualAt(p, t))!.state).toBe("on");
  });
  it("needs 4 scored days, skips days off and unopened ones, and keeps weekends apart", () => {
    expect(usualAt(past(3, 600), 700)).toBeNull();
    expect(usualAt([...past(3, 600), facts({ off: true }), facts({ opened: false })], 700)).toBeNull();
    const mixed = [...past(5, 600), ...past(5, 1200, true)];
    expect(usualAt(mixed, 700, false)! - usualAt(mixed, 700, true)!).toBeCloseTo(20);
  });
  it("the plan's line: finishing on time is on it, a late block is behind it; no timed plan, no line", () => {
    const f = facts({ steps: null, items: [item("m", 60, { main: true, planEnd: 600 }), item("a", 90, { planEnd: 900 })] });
    expect(gapTo(markAt(f, 590)!.raw, planAt(f, 590))!.state).toBe("on");
    expect(gapTo(markAt(f, 610)!.raw, planAt(f, 610))!.state).toBe("behind");
    const done = { ...f, items: f.items.map((i) => ({ ...i, doneAt: 580 })) };
    expect(gapTo(markAt(done, 610)!.raw, planAt(done, 610))!.state).toBe("ahead");
    expect(planAt(facts({ items: [item("a", 60)] }), 700)).toBeNull();
  });
  it("says what finishing the main thing adds", () => {
    expect(gainOf(facts({ items: [item("m", 60, { main: true })] }), "m", 700)).toBe(20);
  });
});

describe("where the day is heading", () => {
  const f = facts({ steps: [{ at: 700, total: 3000 }], stepGoal: 9000, items: [
    item("m", 60, { main: true, planEnd: 900 }), item("late", 60, { planEnd: 600 }), item("b", 60, { planEnd: 1000 }), item("lunch", 60, { planEnd: 800, free: true })] });
  it("adds what's still ahead and the step goal, not the block whose time has passed", () => {
    const all = { ...f, steps: [{ at: 700, total: 9000 }], items: f.items.map((i) => (i.id === "late" || i.id === "lunch" ? i : { ...i, doneAt: 1000 })) };
    expect(forecast(f, 720, 1380)).toBeCloseTo(markAt(all, 1380)!.raw);
    expect(forecast(f, 720, 1380)!).toBeGreaterThan(markAt(f, 720)!.raw);
  });
  it("lands on the score itself once nothing is left, and has nothing to say about a day off", () => {
    const done = facts({ steps: null, items: [item("m", 60, { main: true, doneAt: 600, planEnd: 600 })] });
    expect(forecast(done, 1300, 1380)).toBeCloseTo(markAt(done, 1300)!.raw);
    expect(forecast(facts({ off: true }), 700, 1380)).toBeNull();
  });
});

it("the week: scores, a day off, a blank, and today so far", () => {
  const f = [facts({ day: "a", sleep: 100 }), facts({ day: "b", off: true }), facts({ day: "d", sleep: 0, checkins: [600, 1200] })];
  expect(weekBars(["a", "b", "c", "d"], f, 700)).toEqual([
    { day: "a", score: 30, state: "score" }, { day: "b", score: null, state: "off" }, { day: "c", score: null, state: "blank" }, { day: "d", score: 18, state: "score" },
  ]);
});
