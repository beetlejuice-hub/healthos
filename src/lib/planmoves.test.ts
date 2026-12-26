import { describe, expect, it } from "vitest";
import { apply, comeBack, dropAt, fitIn, fitRest, lighten, movedBy, nudge, placeOn, pushRest, sayPushed, shiftAll, swap, undoOf, type Change, type Day } from "./planmoves";
import type { TempoItem } from "./tempoday";

const T = (id: string, start: number | null, dur = 30, x: Partial<TempoItem> = {}): TempoItem => ({ id, title: id, category: "work", kind: "task", start, dur, state: "planned", planStart: start, planDur: dur, ...x });
const at = (h: number, m = 0) => h * 60 + m;
const today = (nowMin: number): Day => ({ day: "2026-12-25", nowMin, dayStartMin: at(7), planEndMin: at(22) });
const tomorrow: Day = { day: "2026-12-26", nowMin: null, dayStartMin: at(7), planEndMin: at(22) };
const starts = (items: TempoItem[], c: Change | null) => Object.fromEntries(apply(items, c!).map((i) => [i.id, i.start]));
/** No two blocks with a time on top of each other. */
const overlaps = (items: TempoItem[]) => { const s = items.filter((i) => i.start != null && !i.alongside && i.state !== "skipped").sort((a, b) => a.start! - b.start!); return s.some((i, n) => n > 0 && s[n - 1].start! + s[n - 1].dur > i.start!); };

describe("dropping a block", () => {
  it("into free time moves only itself", () => {
    const day = [T("a", at(9)), T("b", at(11))];
    const c = dropAt(day, "b", at(13), today(at(8)))!;
    expect(c.put).toEqual([{ id: "b", start: at(13), plan: at(13) }]);
    expect(c.moved).toEqual([]);
  });
  it("onto another pushes that one after it, and says so", () => {
    const day = [T("a", at(13), 60), T("b", at(16), 30)];
    const c = dropAt(day, "b", at(13), today(at(8)));
    expect(starts(day, c)).toEqual({ a: at(13, 35), b: at(13) });
    expect(c!.moved).toEqual([{ title: "a", to: at(13, 35) }]);
  });
  it("mid-way through another pushes it too", () => {
    const day = [T("a", at(13), 60), T("b", at(16), 30)];
    const c = dropAt(day, "b", at(13, 30), today(at(8)));
    expect(overlaps(apply(day, c!))).toBe(false);
    expect(starts(day, c).b).toBe(at(13, 30));
  });
  it("onto a fixed one lands right after it, and the fixed one stays", () => {
    const day = [T("call", at(13), 60, { locked: true }), T("b", at(16), 30)];
    expect(starts(day, dropAt(day, "b", at(13, 15), today(at(8))))).toEqual({ call: at(13), b: at(14) });
  });
  it("never sits on what's running", () => {
    const day = [T("run", at(10), 60, { state: "running" }), T("b", at(16), 30)];
    expect(starts(day, dropAt(day, "b", at(10, 30), today(at(10, 30)))).b).toBe(at(11));
  });
  it("what no longer fits before the day's end loses its time", () => {
    const day = [T("a", at(8), 60), T("read", at(21, 30), 30)];
    const c = dropAt(day, "a", at(21), today(at(20, 55)))!;
    expect(starts(day, c)).toEqual({ a: at(21), read: null });
    expect(c.off).toEqual(["read"]);
  });
  it("on another day nothing is past", () => {
    const day = [T("a", at(7), 30), T("b", at(9), 30)];
    expect(starts(day, dropAt(day, "b", at(7), tomorrow))).toEqual({ a: at(7, 35), b: at(7) });
  });
  it("gives a block from the list a time, with a new length", () => {
    const day = [T("a", at(9), 60), T("new", null, 30, { planStart: null })];
    const c = dropAt(day, "new", at(9), today(at(8)), 45)!;
    expect(c.put[0]).toEqual({ id: "new", start: at(9), plan: at(9), dur: 45, planDur: 45 });
    expect(starts(day, c).a).toBe(at(9, 50));
  });
  it("where it already is: nothing", () => expect(dropAt([T("a", at(9))], "a", at(9), tomorrow)).toBeNull());
  it("each block gets one new place, never two", () => {
    const c = dropAt([T("run", at(8), 45), T("mail", at(9)), T("edit", at(11), 90)], "edit", at(9), tomorrow)!;
    expect(c.put.map((p) => p.id).sort()).toEqual(["edit", "mail"]);
    expect(c.moved).toHaveLength(1);
  });
});

describe("swapping two", () => {
  it("of the same length: each takes the other's time", () => {
    const day = [T("a", at(9)), T("mid", at(10)), T("b", at(14))];
    const c = swap(day, "b", "a", today(at(8)));
    expect(starts(day, c)).toEqual({ a: at(14), mid: at(10), b: at(9) });
    expect(c!.moved).toEqual([]);
  });
  it("of different lengths: what's between slides by the difference and the end stays", () => {
    const day = [T("a", at(9), 30), T("mid", at(9, 30), 30), T("b", at(10), 60)];
    const after = apply(day, swap(day, "a", "b", today(at(8)))!);
    expect(after.map((i) => i.start)).toEqual([at(10, 30), at(10), at(9)]);
    expect(overlaps(after)).toBe(false);
  });
  it("keeps a fixed block between them where it is", () => {
    const day = [T("a", at(9), 30), T("call", at(9, 40), 20, { locked: true }), T("b", at(10), 60)];
    const after = apply(day, swap(day, "a", "b", today(at(8)))!);
    expect(after.map((i) => i.start)).toEqual([at(11), at(9, 40), at(10)]); // an hour doesn't fit before the call: "a" goes after "b"
    expect(overlaps(after)).toBe(false);
  });
  it("a missed one swapped with a later one doesn't put the later one in the past", () => {
    const day = [T("a", at(9), 30), T("b", at(14), 30)];
    const after = apply(day, swap(day, "a", "b", today(at(12)))!);
    expect(after.find((i) => i.id === "b")!.start).toBeGreaterThanOrEqual(at(12));
    expect(overlaps(after)).toBe(false);
  });
  it("a fixed or done one isn't swapped", () => {
    expect(swap([T("a", at(9), 30, { locked: true }), T("b", at(10))], "a", "b", tomorrow)).toBeNull();
    expect(swap([T("a", at(9), 30, { state: "done" }), T("b", at(10))], "a", "b", tomorrow)).toBeNull();
  });
});

describe("the rest of the day later", () => {
  it("moves the next one and only what it runs into", () => {
    const day = [T("done", at(9), 30, { state: "done" }), T("a", at(12), 60), T("b", at(13), 30), T("late", at(18), 30)];
    const s = starts(day, pushRest(day, 30, today(at(11, 50))));
    expect(s).toEqual({ done: at(9), a: at(12, 30), b: at(13, 35), late: at(18) });
  });
  it("goes around a fixed block", () => {
    const day = [T("a", at(12), 30), T("call", at(13), 60, { locked: true })];
    const after = apply(day, pushRest(day, 45, today(at(11, 50)))!);
    expect(after[1].start).toBe(at(13));
    expect(overlaps(after)).toBe(false);
  });
  it("nothing ahead: nothing to move", () => expect(pushRest([T("a", at(9), 30, { state: "done" })], 15, today(at(12)))).toBeNull());
});

describe("push everything back", () => {
  it("every later block by that much, the gaps kept; done and missed ones stay", () => {
    const day = [T("done", at(8), 30, { state: "done" }), T("missed", at(9), 30), T("a", at(12), 60), T("b", at(13), 30), T("late", at(18), 30)];
    expect(starts(day, shiftAll(day, 30, today(at(11, 50))))).toEqual({ done: at(8), missed: at(9), a: at(12, 30), b: at(13, 30), late: at(18, 30) });
  });
  it("fixed ones stay and nothing lands on them", () => {
    const day = [T("a", at(12), 30), T("call", at(13), 60, { locked: true }), T("b", at(14), 30)];
    expect(starts(day, shiftAll(day, 45, today(at(11))))).toEqual({ a: at(14), call: at(13), b: at(14, 45) });
  });
  it("one that was due already goes from now", () => {
    const day = [T("a", at(12), 60)];
    expect(starts(day, shiftAll(day, 30, today(at(12, 10))))).toEqual({ a: at(12, 40) });
  });
  it("the last one stays by the day's end if there's room, else it's named", () => {
    const room = [T("a", at(18), 60), T("read", at(21, 30), 30)];
    expect(starts(room, shiftAll(room, 60, today(at(17))))).toEqual({ a: at(19), read: at(21, 30) });
    const full = [T("a", at(20, 30), 60), T("read", at(21, 30), 30)], c = shiftAll(full, 30, today(at(17)))!;
    expect(c.off).toEqual(["read"]); expect(starts(full, c)).toEqual({ a: at(21), read: null });
  });
  it("nothing ahead: nothing to move", () => expect(shiftAll([T("a", at(9), 30, { state: "done" })], 15, today(at(12)))).toBeNull());
});

describe("fitting in what was missed", () => {
  const day = [T("habit", at(8), 15, { recurrenceId: "r" }), T("main", at(9), 90), T("mail", at(10, 30), 30), T("gym", at(17), 60), T("dinner", at(18, 30), 45, { locked: true })];
  it("main thing first, then tasks, then habits, in the free time, nothing planned moves", () => {
    const c = fitRest(day, today(at(14)), "main")!, s = starts(day, c), after = apply(day, c);
    expect(s.main).toBe(at(14));
    expect(s.mail).toBe(at(15, 35));
    expect(s.habit).toBe(at(16, 10));
    expect(s.gym).toBe(at(17)); expect(s.dinner).toBe(at(18, 30));
    expect(overlaps(after)).toBe(false);
  });
  it("what can't fit loses its time and is named", () => {
    const c = fitRest(day, today(at(21, 15)), "main")!;
    expect(c.off).toEqual(["mail", "gym", "habit"]); // 45 minutes left: half of the main thing at least, so it gets them
    expect(apply(day, c)[1]).toMatchObject({ start: at(21, 15), dur: 45, planDur: 90 });
    expect(apply(day, c)[2]).toMatchObject({ start: null, planStart: at(10, 30) }); // it keeps its place in the plan
    expect(starts(day, fitRest(day, today(at(21, 30)), "main")).main).toBeNull();
    expect(Object.values(starts(day, c)).every((x) => x == null || x + 15 <= at(22))).toBe(true);
  });
  it("the evening of a slipped day: work goes in, breakfast and the morning routine don't (PLAN 265)", () => {
    const b = T("Breakfast", at(8), 20, { category: "health" }), m = T("Morning routine", at(7, 30), 30, { category: "health" }), read = T("Read", at(21, 15), 40, { category: "health", recurrenceId: "r" });
    const list = [m, b, T("script", at(10), 60), T("client", at(9), 90, {}), read], c = fitRest(list, today(at(18, 50)), "client")!, s = starts(list, c);
    expect(s.client).toBe(at(18, 50)); expect(s.script).toBe(at(20, 25));
    expect(c.skipped).toEqual(["Morning routine", "Breakfast"]);
    expect(overlaps(apply(list, c))).toBe(false);
    expect(s.Read).toBeNull(); expect(c.off).toEqual(["Read"]);
    expect(apply(apply(list, c), undoOf(list, c))).toEqual(list);
  });
  it("a lunch missed by an hour still fits; one missed by three is left out", () => {
    const l = [T("Lunch", at(12), 30, { category: "rest" })];
    expect(starts(l, fitRest(l, today(at(13, 30)))).Lunch).toBe(at(13, 30));
    expect(fitRest(l, today(at(15, 30)))!.skipped).toEqual(["Lunch"]);
  });
  it("500 random slipped days: nothing on top of anything, nothing in the past or past the end, the main thing first", () => {
    let seed = 3; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 7) % n; };
    for (let k = 0; k < 500; k++) {
      const items: TempoItem[] = []; let cur = at(7) + rnd(6) * 5;
      for (let n = 0; n < 10 && cur < at(21); n++) { const dur = 10 + rnd(20) * 5; items.push(T(`t${n}`, cur, dur, { locked: rnd(6) === 0, category: ["work", "health", "rest"][rnd(3)] })); cur += dur + rnd(8) * 5; }
      const now = at(9) + rnd(140) * 5, d = today(now), c = fitRest(items, d, "t1");
      if (!c) continue;
      const left = apply(items, c).filter((i) => i.state === "planned" && i.start != null && !(i.locked && i.start + i.dur <= now));
      expect(overlaps(left)).toBe(false);
      for (const p of c.put) if (p.start != null) { expect(p.start).toBeGreaterThanOrEqual(now); expect(p.start + (p.dur ?? items.find((i) => i.id === p.id)!.dur)).toBeLessThanOrEqual(at(22)); expect(items.find((i) => i.id === p.id)!.locked).toBeFalsy(); }
      expect(apply(apply(items, c), undoOf(items, c))).toEqual(items);
    }
  });
  it("nothing missed: nothing to do; another day: nothing is missed", () => {
    expect(fitRest(day, today(at(7)))).toBeNull();
    expect(fitRest(day, tomorrow)).toBeNull();
  });
});

describe("time comes free", () => {
  const read = T("Read", null, 30, { planStart: at(16), category: "health" }), day = [T("a", at(15), 60), read, T("list", null, 30, { planStart: null })];
  it("what lost its time gets one again, at its own time if that's free; the list stays the list", () => {
    expect(comeBack(day, today(at(14)))!).toMatchObject({ put: [{ id: "Read", start: at(16, 5) }], moved: [{ title: "Read", to: at(16, 5) }] });
  });
  it("no room, or its moment is over: it stays off", () => {
    expect(comeBack(day, today(at(21, 40)))).toBeNull();
    expect(comeBack([T("Breakfast", null, 20, { planStart: at(8) })], today(at(16)))).toBeNull();
  });
});

describe("a sick day made smaller", () => {
  const day = [T("main", at(9), 90), T("Gym", at(17), 60, { category: "health" }), T("Lunch", at(12), 30, { category: "rest" }), T("Meditate", at(21), 10, { category: "health", recurrenceId: "r" }), T("Script", at(14), 60),
    T("Emails", at(16), 30, { recurrenceId: "e" }), T("Call", at(11), 30, { locked: true }), T("Walk the dog", at(18), 20, { category: "health" }), T("on", at(8), 60, { state: "running" })];
  it("main thing, meals, easy habits and fixed ones stay; the rest is off or tomorrow; undo is exact", () => {
    const c = lighten(day, today(at(9)), "main")!;
    expect(c.skipped).toEqual(["Gym", "Emails", "Walk the dog"]); expect(c.later).toEqual(["Script"]);
    expect(apply(day, c)[4]).toMatchObject({ start: null, planStart: null, day: expect.not.stringMatching(day[4].day ?? "x") });
    expect(apply(apply(day, c), undoOf(day, c))).toEqual(day.map((i) => ({ ...i })));
    expect(lighten(apply(day, c), today(at(9)), "main")).toBeNull();
  });
});

describe("what it says", () => {
  it("names what lost its time (PLAN 265)", () => {
    expect(sayPushed({ moved: [], off: ["Read", "Walk"] })).toBe("Read and Walk have no time now");
    expect(sayPushed({ moved: [], off: ["Read", "Walk", "Mail", "Call"] })).toBe("Read, Walk and 2 more have no time now");
    expect(sayPushed({ moved: [{ title: "Script", to: 960 }, { title: "Mail", to: 1000 }], off: [], skipped: ["Breakfast"] }, true)).toBe("Script 16:00, Mail 16:40, Breakfast left out");
  });
});

describe("putting it back", () => {
  it("every kind of change undoes to exactly the day before it", () => {
    const buf = T("buf", at(13, 35), 20, { kind: "buffer" });
    const day = [T("a", at(9), 30), T("b", at(13), 30), buf, T("c", at(14), 60), T("d", at(21, 30), 30), T("list", null, 30, { planStart: null })];
    const d = today(at(8));
    for (const c of [dropAt(day, "a", at(13), d), dropAt(day, "c", at(21), d), dropAt(day, "list", at(9), d), swap(day, "a", "c", d), pushRest(day, 30, d), shiftAll(day, 30, d), fitRest(day, today(at(15)))]) {
      expect(c).not.toBeNull();
      expect(apply(apply(day, c!), undoOf(day, c!))).toEqual(day);
    }
  });
  it("500 random days: a move never leaves two blocks on top of each other, never moves a fixed one, never uses the past", () => {
    let seed = 7; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    for (let k = 0; k < 500; k++) {
      const items: TempoItem[] = []; let cur = at(7) + rnd(6) * 5;
      for (let n = 0; n < 9 && cur < at(21); n++) { const dur = 10 + rnd(16) * 5; items.push(T(`t${n}`, cur, dur, { locked: rnd(5) === 0 })); cur += dur + rnd(8) * 5; }
      const now = at(7) + rnd(80) * 5, d = today(now), free = items.filter((i) => !i.locked && i.start! >= now);
      if (free.length < 2) continue;
      const a = free[rnd(free.length)], b = free[rnd(free.length)];
      for (const c of [dropAt(items, a.id, now + rnd(60) * 5, d), swap(items, a.id, b.id, d), pushRest(items, 15 + rnd(4) * 15, d), shiftAll(items, 15 + rnd(4) * 15, d), fitRest(items, d)]) {
        if (!c) continue;
        const after = apply(items, c);
        // blocks he laid on top of the past stay as they were: look only at what's ahead
        expect(overlaps(after.filter((i) => i.start != null && i.start >= now)), `day ${k}`).toBe(false);
        for (const i of items) { const n = after.find((x) => x.id === i.id)!; if (i.locked) expect(n.start).toBe(i.start); if (n.start !== i.start && n.start != null) expect(n.start).toBeGreaterThanOrEqual(now); }
      }
    }
  });
});

describe("a little earlier or later", () => {
  const day = [T("a", at(9), 60), T("b", at(10, 10), 30), T("c", at(10, 45), 30)];
  it("later pushes the next one", () => expect(starts(day, nudge(day, "b", 15, today(at(8))))).toEqual({ a: at(9), b: at(10, 25), c: at(11) }));
  it("earlier stops at the block before it", () => {
    expect(starts(day, nudge(day, "b", -15, today(at(8)))).b).toBe(at(10));
    const tight = [T("a", at(9), 60), T("b", at(10), 30)];
    expect(nudge(tight, "b", -15, today(at(8)))).toBeNull();
  });
  it("earlier stops at now, but not on another day", () => {
    expect(starts(day, nudge(day, "a", -15, today(at(8, 52)))).a).toBe(at(8, 55));
    expect(nudge(day, "a", -15, today(at(8, 57)))).toBeNull();
    expect(starts(day, nudge(day, "a", -15, tomorrow)).a).toBe(at(8, 45));
  });
  it("one with no time, or not there, does nothing", () => { expect(nudge([T("x", null)], "x", 15, tomorrow)).toBeNull(); expect(nudge(day, "zz", 15, tomorrow)).toBeNull(); });
});

describe("putting a lined-up task on a day", () => {
  it("one from another day comes along, pushes what's there, and undo sends it back", () => {
    const day = [T("a", at(9), 60, { day: tomorrow.day })], it0 = T("old", at(15), 30, { day: "2026-12-24", planStart: at(14) });
    const c = placeOn(day, it0, at(9), tomorrow)!, all = [...day, it0], after = apply(all, c);
    expect(after.map((i) => [i.id, i.day, i.start])).toEqual([["a", tomorrow.day, at(9, 35)], ["old", tomorrow.day, at(9)]]);
    expect(apply(after, undoOf(all, c))).toEqual(all);
  });
  it("one already on the day keeps its day", () => {
    const day = [T("x", null, 30, { day: tomorrow.day })];
    expect(placeOn(day, day[0], at(9), tomorrow)!.put).toEqual([{ id: "x", start: at(9), plan: at(9) }]);
  });
  it("one with no day at all goes back to none", () => {
    const it0 = T("idea", null), c = placeOn([], it0, at(9), tomorrow)!;
    expect(c.put[0].day).toBe(tomorrow.day);
    expect(undoOf([it0], c).put[0].day).toBeNull();
  });
});

describe("what it says it pushed", () => {
  it("names one, counts more, and says what lost its time", () => {
    expect(sayPushed({ moved: [], off: [] })).toBe("");
    expect(sayPushed({ moved: [{ title: "Lunch", to: at(13, 5) }], off: [] })).toBe("Lunch now 13:05");
    expect(sayPushed({ moved: [{ title: "a", to: 1 }, { title: "b", to: 2 }], off: ["Read"] })).toBe("2 others moved, Read has no time now");
  });
});

describe("what a start moved", () => {
  const before = [T("call", at(9)), T("edit", at(10), 60), T("gym", at(11), 45), T("pause", at(12), 15, { kind: "break" as TempoItem["kind"] })];
  it("names the others that moved and puts exactly them back", () => {
    const after = before.map((i) => i.id === "call" ? { ...i, start: at(10), state: "running" as const } : i.id === "edit" ? { ...i, start: at(10, 30) } : i.id === "gym" ? { ...i, start: null } : i);
    const m = movedBy(before, after, "call")!;
    expect(m.said).toEqual({ moved: [{ title: "edit", to: at(10, 30) }], off: ["gym"] });
    expect(starts(after, { put: m.back, moved: [], off: [] })).toMatchObject({ call: at(10), edit: at(10), gym: at(11) });
  });
  it("nothing else moved: null", () => {
    expect(movedBy(before, before.map((i) => i.id === "call" ? { ...i, state: "running" as const } : i), "call")).toBeNull();
  });
});

describe("the waiting ones into free time", () => {
  it("each takes the first gap it fits, around what's there, not before now", () => {
    const items = [T("a", at(9), 60), T("b", at(10, 45), 60)], c = fitIn(items, [T("long", null, 60), T("short", null, 30)], today(at(9, 5)));
    expect(c.put).toEqual([{ id: "long", start: at(11, 50), plan: at(11, 50), day: "2026-12-25" }, { id: "short", start: at(10, 5), plan: at(10, 5), day: "2026-12-25" }]);
    expect(starts([...items, T("long", null, 60), T("short", null, 30)], c)).toMatchObject({ a: at(9), b: at(10, 45) }); // nothing there moves
  });
  it("what has no room before the day's end keeps waiting, and is named", () => {
    const c = fitIn([T("a", at(20), 100)], [T("big", null, 60), T("small", null, 15)], today(at(19, 45)));
    expect(c.left).toEqual(["big"]); expect(c.put.map((p) => [p.id, p.start])).toEqual([["small", at(19, 45)]]);
  });
  it("a missed one doesn't hold its old time", () => {
    expect(fitIn([T("gone", at(8), 60)], [T("x", null, 30)], today(at(12))).put[0].start).toBe(at(12));
  });
});
