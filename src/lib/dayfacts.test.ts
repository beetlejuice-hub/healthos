import { describe, expect, it } from "vitest";
import { dayFacts, mainOf, minOf, scoreDay, wakeOf, withRatings, type FactsIn } from "./dayfacts";
import { withMark } from "./daymarks";
import { markAt } from "./daymark";
import type { TempoItem } from "./tempoday";
import type { Entry } from "./types";
import { atMinute } from "./time";

const D = "2026-12-16", at = (min: number, day = D) => atMinute(day, 0) + min * 60_000, iso = (min: number, day = D) => new Date(at(min, day)).toISOString();
const it0 = (id: string, title: string, category: string, start: number | null, dur: number, o: Partial<TempoItem> = {}): TempoItem => ({ id, title, category, kind: "task", start, dur, state: "planned", day: D, ...o });
const base = (o: Partial<FactsIn> = {}): FactsIn => ({ items: [], intervals: [], entries: [], workouts: [], linked: true, steps: null, stepGoal: 9000, kcalGoal: 2400, sleep: new Map(), ...o });
const E = (e: Record<string, unknown>) => ({ id: Math.random().toString(36), ...e }) as unknown as Entry;
const food = (min: number, kcal: number) => E({ kind: "food", at: at(min), name: "x", grams: 1, macros: { kcal, p: 0, c: 0, f: 0 } });

describe("the day", () => {
  it("runs to 04:00: half past midnight is still last evening", () => {
    expect(scoreDay(at(30, "2026-12-17"))).toBe(D); expect(scoreDay(at(241, "2026-12-17"))).toBe("2026-12-17");
    expect(minOf(D, at(30, "2026-12-17"))).toBe(1470);
    const f = dayFacts(D, base({ entries: [E({ kind: "feel", at: at(30, "2026-12-17") })] }), at(40, "2026-12-17"));
    expect(f.checkins).toEqual([1470]);
  });
  it("not opened: blank, and answering about it the next morning doesn't open it", () => {
    const late = [E({ kind: "answer", key: `smoke:${D}`, at: at(1260), question: "", answer: "3-5" }), E({ kind: "supp", at: at(480), suppId: "a", status: "taken", guessed: true })];
    expect(dayFacts(D, base({ entries: late }), at(600, "2026-12-18")).opened).toBe(false);
    expect(dayFacts(D, base({ entries: [...late, E({ kind: "feel", at: at(700) })] }), at(600, "2026-12-18"))).toMatchObject({ opened: true, slips: [{ pts: 3.5, why: "3–5 cigarettes" }] });
  });
  it("weekend, off and sick come from the calendar and his marks", () => {
    expect(dayFacts("2026-12-19", base(), at(600, "2026-12-19")).weekend).toBe(true);
    expect(markAt(dayFacts(D, base({ marks: { [D]: { off: true } } }), at(700)))).toBeNull();
  });
});

describe("the plan", () => {
  const items = [it0("a", "Client edit", "work", 540, 90), it0("b", "Longer work", "work", 700, 180), it0("l", "Lunch", "health", 800, 60), it0("s", "Scroll", "slop", 900, 30), it0("g", "Gym", "health", 1000, 90), it0("x", "Skipped", "work", 1, 500, { state: "skipped" })];
  it("the starred one is the main thing; else the longest work block; else none, and it's left out", () => {
    expect(mainOf(items)).toMatchObject({ item: { id: "b" }, starred: false });
    expect(mainOf(items, { main: { id: "a", title: "Client edit" } })).toMatchObject({ item: { id: "a" }, starred: true });
    const f = dayFacts(D, base({ items: [items[2]] }), at(900));
    expect(f.noMain).toBe(true); expect(markAt(f)!.left).toContain("main");
  });
  it("a block the app pushed later still has its hand-set time on the plan", () => {
    const pushed = it0("a", "Client edit", "work", 900, 90, { planStart: 600 });
    expect(dayFacts(D, base({ items: [pushed] }), at(800)).items[0].planEnd).toBe(690);
  });
  it("a star follows its task when the plan is written again under a new id", () => { expect(mainOf(items, { main: { id: "gone", title: " client EDIT " } })).toMatchObject({ item: { id: "a" }, starred: true }); });
  it("a star on a block that left the day falls back", () => { expect(mainOf(items, { main: { id: "gone", title: "" } })!.item.id).toBe("b"); });
  it("lunch and scrolling are free, sick takes the gym out", () => {
    const free = (sick: boolean) => dayFacts(D, base({ items, marks: { [D]: { sick } } }), at(900)).items.filter((i) => i.free).map((i) => i.id);
    expect(free(false)).toEqual(["l", "s"]); expect(free(true)).toEqual(["l", "s", "g"]);
  });
  it("work that's running grows by the minute, at any time of the day", () => {
    const f = dayFacts(D, base({ items: [it0("m", "M", "work", 540, 200), { ...items[0], state: "running", actualStart: iso(600) }], intervals: [{ id: "i", itemId: "a", kind: "work", from: at(600), to: null }] }), at(660));
    const plan = (t: number) => markAt(f, t)!.parts.find((p) => p.id === "plan")!.got;
    expect(plan(600)).toBe(0); expect(plan(660)).toBeCloseTo(plan(630) * 2);
  });
  it("ticked with no time kept counts from its planned end, never from the future", () => {
    const d = (now: number) => dayFacts(D, base({ items: [{ ...items[0], state: "done" }] }), at(now)).items[0].doneAt;
    expect(d(1000)).toBe(630); expect(d(560)).toBe(560);
  });
  it("Tempo not linked: the plan is left out, not a zero", () => {
    expect(markAt(dayFacts(D, base({ linked: false }), at(900)))!.left).toEqual(["main", "plan", "move"]);
  });
});

describe("slips: only what he logged", () => {
  const slips = (o: Partial<FactsIn>) => dayFacts(D, base(o), at(1400)).slips;
  it("nothing logged, nothing lost", () => { expect(slips({})).toEqual([]); });
  it("calories only past 10 % over, and drinks at most 5", () => {
    expect(slips({ entries: [food(700, 2600)] })).toEqual([]);
    expect(slips({ entries: [food(700, 1400), food(1200, 1720)] })).toMatchObject([{ at: 1200, pts: expect.closeTo(2), why: "720 kcal over" }]);
    const beers = Array.from({ length: 9 }, (_, i) => E({ kind: "drink", at: at(1200 + i), name: "Beer", ml: 500, caffeineMg: 0, alcoholG: 20, kcal: 0 }));
    expect(slips({ entries: beers }).reduce((a, s) => a + s.pts, 0)).toBeCloseTo(5);
  });
  it("scrolling past the time it was given", () => {
    const s = it0("s", "Scroll", "slop", 900, 30, { planStart: 900, state: "done", actualStart: iso(900), actualEnd: iso(975) });
    expect(slips({ items: [s] })).toEqual([{ at: 975, pts: 3, why: "45 min of scrolling the plan didn't have" }]);
    expect(slips({ items: [{ ...s, actualEnd: iso(935) }] })).toEqual([]);
  });
  it("scrolling that was never on the plan counts from its first minute (PLAN 265)", () => {
    const s = it0("s", "Scroll", "slop", 900, 40, { state: "done", actualStart: iso(900), actualEnd: iso(940) });
    expect(slips({ items: [s] })).toEqual([{ at: 940, pts: 40 / 15, why: "40 min of scrolling the plan didn't have" }]);
    expect(slips({ items: [{ ...s, actualEnd: iso(910) }] })).toEqual([]); // ten minutes is nothing
  });
});

describe("a main thing paused and gone on with is one task (PLAN 265)", () => {
  const worked = (id: string, start: number, min: number, o: Partial<TempoItem> = {}) => it0(id, "Client edit", "work", start, min, { state: "done", planStart: 540, planDur: min, est: min, actualStart: iso(start), actualEnd: iso(start + min), ...o });
  const root = worked("a", 540, 35, { est: 120 }), rest = it0("r", "Client edit", "work", 640, 85, { parentId: "a", planStart: 575, planDur: 85, est: 85 }), other = it0("o", "Script", "work", 800, 100, { planStart: 800, planDur: 100 });
  const main = (items: TempoItem[]) => dayFacts(D, base({ items }), at(1000)).items.filter((i) => i.main);
  it("35 of 120 minutes is 35 of 120, not a finished main thing", () => {
    expect(mainOf([other, root, rest])).toMatchObject({ item: { id: "r" }, starred: false });
    expect(main([other, root, rest])).toMatchObject([{ id: "r", min: 120, doneAt: null, planEnd: 660, spans: [[540, 575]] }]);
    const got = (items: TempoItem[]) => markAt(dayFacts(D, base({ items }), at(1000)), 1000)!.parts.find((p) => p.id === "main")!.got;
    expect(got([root, rest])).toBeLessThan(got([worked("a", 540, 120)]) / 2);
  });
  it("starred by its first piece, the star goes with the rest", () => expect(mainOf([other, root, rest], { main: { id: "a", title: "Client edit" } })).toMatchObject({ item: { id: "r" }, starred: true }));
  it("done when the rest is done", () => {
    const end = { ...rest, state: "done" as const, actualStart: iso(640), actualEnd: iso(725) };
    expect(main([root, end])).toMatchObject([{ min: 120, doneAt: 725, spans: [[540, 575], [640, 725]] }]);
  });
  it("the rest taken off: still not done, still 120 minutes", () => expect(main([root, { ...rest, state: "skipped" }])).toMatchObject([{ id: "a", min: 120, doneAt: null }]));
  it("a 2nd run after it was done doesn't undo it", () => {
    const again = it0("b", "Client edit", "work", 900, 30, { parentId: "a", state: "running", actualStart: iso(900) });
    expect(main([worked("a", 540, 120), again])).toMatchObject([{ min: 120, doneAt: 660 }]);
  });
  it("ten minutes of gym before a phone call isn't a workout", () => {
    const gym = it0("g", "Gym", "health", 600, 10, { state: "done", planStart: 600, planDur: 10, est: 60, actualStart: iso(600), actualEnd: iso(610) });
    expect(dayFacts(D, base({ items: [gym] }), at(1000)).workoutAt).toBeNull();
    expect(dayFacts(D, base({ items: [{ ...gym, dur: 60, planDur: 60 }] }), at(1000)).workoutAt).toBe(610);
  });
  it("something started off the plan has no planned end: starting it never makes him on plan", () =>
    expect(dayFacts(D, base({ items: [it0("x", "Emails", "work", 700, 30, { state: "running", actualStart: iso(700) })] }), at(710)).items[0].planEnd).toBeNull());
});

describe("the rest", () => {
  it("steps are a running total; a day the band sent nothing is unknown, not 0", () => {
    expect(dayFacts(D, base({ steps: [[at(600), 5, 300], [at(500), 5, 200], [at(500, "2026-12-15"), 5, 999]] }), at(900)).steps).toEqual([{ at: 505, total: 200 }, { at: 605, total: 500 }]);
    expect(dayFacts(D, base({ steps: [] }), at(900)).steps).toBeNull();
  });
  it("two check-ins within the hour are one", () => {
    expect(dayFacts(D, base({ entries: [600, 610, 700].map((t) => E({ kind: "feel", at: at(t) })) }), at(900)).checkins).toEqual([600, 700]);
  });
  it("a night he rated fills in for the band", () => {
    expect([...withRatings(new Map([["2026-12-15", 88]]), [E({ kind: "sleep", at: at(500), rating: 7 }), E({ kind: "sleep", at: at(500, "2026-12-15"), rating: 1 })])]).toEqual([["2026-12-15", 88], [D, 70]]);
  });
  it("waking is the end of the last night, not a nap", () => {
    expect(wakeOf(D, [{ end: at(465) }, { end: at(900), nap: true }])).toBe(465); expect(wakeOf(D, [])).toBeNull();
  });
  it("marks: cleared ones go, and only a month stays", () => {
    let m = withMark(undefined, D, { off: true }); expect(m).toEqual({ [D]: { off: true } });
    m = withMark(m, D, { off: false }); expect(m).toEqual({});
    for (let i = 1; i <= 40; i++) m = withMark(m, `2026-10-${String(i).padStart(2, "0")}`, { sick: true });
    expect(Object.keys(m)).toHaveLength(30); expect(Object.keys(m)[0]).toBe("2026-10-11");
  });
});

describe("credit for activities, not mentions", () => {
  const block = (name: string) => dayFacts(D, base({ items: [it0("x", name, "work", 480, 60, { state: "done" })] }), at(700));
  it.each(["Edit gym video", "Cancel gym membership", "Morning client call", "Write training script", "Gym promo"])("%s is only work", (name) => {
    expect(block(name)).toMatchObject({ workoutAt: null, routineAt: null });
    expect(markAt(block(name))).toEqual(markAt(block("Edit")));
  });
  it("keeps the intended activities", () => {
    expect(block("Morning workout").workoutAt).toBe(540);
    expect(block("Morning routine").routineAt).toBe(540);
  });
  it("keeps a workout-only day after rollover", () => {
    const data = base({ workouts: [{ startedAt: at(480), endedAt: at(540) }] as FactsIn["workouts"] });
    const f = dayFacts(D, data, at(2000));
    expect(f.opened).toBe(true);
    expect(markAt(f)?.score).toBe(markAt(dayFacts(D, data, at(600)))?.score);
    expect(dayFacts(D, base(), at(2000)).opened).toBe(false);
  });
});
