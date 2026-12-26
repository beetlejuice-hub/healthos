import { describe, expect, it } from "vitest";
import type { DayFacts } from "./daymark";
import { good, missing, type NotesIn } from "./daynotes";

const facts = (o: Partial<DayFacts> = {}): DayFacts => ({ day: "2026-12-16", opened: true, sleep: 70, items: [], steps: [{ at: 800, total: 5000 }], stepGoal: 9000, checkins: [600], routineAt: 480, slips: [], noMain: true, noPlan: true, ...o });
// 07:30–22:30, now 15:00: half the day, so half of each goal is on pace
const x = (o: Partial<NotesIn> = {}): NotesIn => ({ facts: facts(), now: 900, wake: 450, bed: 1350, gap: { by: 6, state: "behind" }, protein: { val: 85, goal: 160 }, kcal: { val: 1200, goal: 2400 }, ate: true, main: null, ...o });
const ids = (v: NotesIn) => missing(v).map((k) => k.id);

describe("missing", () => {
  it("says nothing when everything is on pace", () => { expect(missing(x())).toEqual([]); });
  it("low protein and low steps, each with one thing to do", () => {
    const v = missing(x({ facts: facts({ steps: [{ at: 800, total: 2500 }] }), protein: { val: 40, goal: 160 } }));
    expect(v.map((k) => `${k.text}: ${k.fix}`)).toEqual(["Protein 40 of 160 g: aim for 50 g at your next meal", "2,500 steps, about 4,500 would be on pace: a 20 min walk covers it"]);
  });
  it("two when behind, one when not", () => {
    const f = { facts: facts({ steps: [{ at: 1, total: 100 }], checkins: [], routineAt: null }), protein: { val: 10, goal: 160 } };
    expect(missing(x(f))).toHaveLength(2);
    expect(missing(x({ ...f, gap: { by: 0, state: "on" } }))).toHaveLength(1);
    expect(missing(x({ ...f, gap: null }))).toHaveLength(1);
  });
  it("no food logged is not zero protein", () => { expect(ids(x({ ate: false, protein: { val: 0, goal: 160 } }))).toEqual([]); });
  it("no steps line when sick, without a band or after a workout", () => {
    const low = [{ at: 1, total: 100 }];
    for (const o of [{ sick: true, steps: low }, { steps: null }, { workoutAt: 700, steps: low }]) expect(ids(x({ facts: facts(o) }))).toEqual([]);
  });
  it("quiet in the first hours, on a day off, and no walk an hour before bed", () => {
    const f = facts({ steps: [{ at: 1, total: 100 }] });
    expect(missing(x({ facts: f, now: 500 }))).toEqual([]);
    expect(missing(x({ facts: { ...f, off: true } }))).toEqual([]);
    expect(ids(x({ facts: f, now: 1320 }))).toEqual([]);
  });
  it("the main thing leads once its deadline is past, not before", () => {
    const f = facts({ noMain: false, noPlan: false, items: [{ id: "v", min: 60, main: true, spans: [] }], steps: [{ at: 1, total: 100 }] });
    const main = { title: "Film the video", due: 960, state: "planned" as const };
    expect(ids(x({ facts: f, main }))).not.toContain("main");
    expect(missing(x({ facts: f, main, now: 970 }))[0]).toMatchObject({ id: "main", text: "Film the video was due 16:00", act: "main" });
    expect(ids(x({ facts: f, main: { ...main, state: "running" }, now: 970 }))).not.toContain("main");
  });
  it("counts how far behind the plan is, by its blocks that should be over", () => {
    const items = [{ id: "a", min: 90, planEnd: 700 }, { id: "b", min: 60, planEnd: 800, doneAt: 800 }, { id: "c", min: 200, planEnd: 1200 }];
    expect(missing(x({ facts: facts({ noPlan: false, items }) }))[0].text).toBe("1 h 30 behind on your plan");
    const last = facts({ noPlan: false, items: items.slice(0, 2) });
    expect(missing(x({ facts: last }))[0].fix).toBe("one thing from it still counts"); // nothing left to start next
    expect(ids(x({ facts: last, now: 1300 }))).not.toContain("plan"); // two hours before bed it's let go
    expect(ids(x({ facts: facts({ noPlan: false, items: items.map((i) => (i.id === "a" ? { ...i, doneAt: 700 } : i)) }) }))).toEqual([]);
  });
});

describe("good", () => {
  it("nothing special: nothing said", () => { expect(good(x())).toBeNull(); });
  it("one line, the rarest first", () => {
    const f = facts({ sleep: 91, steps: [{ at: 800, total: 9400 }], items: [{ id: "v", min: 60, main: true, doneAt: 700 }] });
    expect(good(x({ facts: f, main: { title: "Film the video", due: 960, state: "done" } }))!.text).toBe("Film the video done, before its deadline");
    expect(good(x({ facts: { ...f, items: [] } }))!.text).toBe("9,400 steps, goal reached");
    expect(good(x({ facts: facts({ sleep: 91 }) }))!.text).toBe("Great night, sleep 91");
  });
});
