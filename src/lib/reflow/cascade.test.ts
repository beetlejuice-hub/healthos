import { describe, expect, it } from "vitest";
import { AIR_MIN, applyMoves, cascade } from "./cascade";
import type { Item } from "./types";

const PLAN_END = 22 * 60;

let n = 0;
const item = (o: Partial<Item> & { start: number; dur: number }): Item => ({
  id: o.id ?? `i${n++}`,
  day: "2026-09-09",
  title: o.title ?? "thing",
  category: "work",
  kind: "task",
  locked: false,
  planStart: o.start,
  planDur: o.dur,
  actualStart: null,
  actualEnd: null,
  state: "planned",
  estimateMin: null,
  priority: 2,
  dueDate: null,
  recurrenceId: null,
  pomodoro: null,
  sort: 0,
  windowStart: null,
  windowEnd: null,
  budgetMin: null,
  parentId: null,
  dueTimeMin: null,
  notes: null,
  ...o,
});

describe("cascade — P0's naive re-flow", () => {
  it("does nothing when nothing actually moved", () => {
    const a = item({ id: "a", start: 600, dur: 60 });
    const b = item({ id: "b", start: 660, dur: 60 });
    expect(cascade([a, b], "a", 660, PLAN_END).moves).toEqual([]);
  });

  it("pushes everything after it when a block runs long", () => {
    const a = item({ id: "a", start: 600, dur: 60 });
    const b = item({ id: "b", start: 660, dur: 60 });
    const c = item({ id: "c", start: 720, dur: 30 });
    const r = cascade([a, b, c], "a", 685, PLAN_END); // 25m over

    expect(r.delta).toBe(25);
    expect(r.moves).toEqual([
      { id: "b", start: 685 },
      { id: "c", start: 745 },
    ]);
  });

  it("pulls the day earlier when a block finishes early", () => {
    const a = item({ id: "a", start: 600, dur: 60 });
    const b = item({ id: "b", start: 660, dur: 60 });
    const r = cascade([a, b], "a", 640, PLAN_END); // 20m early

    expect(r.delta).toBe(-20);
    expect(r.moves).toEqual([{ id: "b", start: 640 }]);
  });

  it("never moves a locked block, and stops there", () => {
    const a = item({ id: "a", start: 600, dur: 60 });
    const barber = item({ id: "barber", start: 690, dur: 45, locked: true });
    const gym = item({ id: "gym", start: 750, dur: 60 });
    const r = cascade([a, barber, gym], "a", 700, PLAN_END); // 40m over, collides with the lock

    expect(r.moves).toEqual([]);
    expect(r.blockedBy?.id).toBe("barber");
    // Gym is past the wall and keeps its time — guessing what to do here is P1's job, and
    // silently shoving a block through an appointment would be worse than saying nothing.
    expect(r.moves.find((m) => m.id === "gym")).toBeUndefined();
  });

  it("still stops at a locked block after an earlier re-flow pushed a task past its start", () => {
    // The +15m-repeated case. `b` has already been shoved to 12:15 by earlier extends and now
    // starts *after* the 12:00 wall. A naive `start >= anchorEnd` filter would drop the wall
    // from the walk and let `a` grow straight through the appointment. It must not.
    const a = item({ id: "a", start: 600, dur: 135 }); // grown to 10:00–12:15 by prior extends
    const wall = item({ id: "wall", start: 720, dur: 60, locked: true }); // 12:00–13:00
    const b = item({ id: "b", start: 735, dur: 60 }); // already pushed past the wall's start
    const r = cascade([a, wall, b], "a", 750, PLAN_END); // one more +15m → ends 12:30

    expect(r.blockedBy?.id).toBe("wall");
    // The wall itself never moves, and `a` is not allowed to grow through it.
    expect(r.moves.find((m) => m.id === "wall")).toBeUndefined();
    // `b` was already sitting across the appointment. The day resumes on the far side of a
    // wall rather than stopping dead at it, so `b` is placed clear of it at 13:00 instead of
    // being left overlapping — the whole point of not stopping dead.
    expect(r.moves).toContainEqual({ id: "b", start: 780 });
  });

  it("does not 'stop at' a locked block whose window is already behind the anchor's end", () => {
    // Deep work ran 20m past its estimate, straight over a 10:00 standup that is now missed. The
    // standup is history by 10:20 — flagging it as the wall the cascade stopped at produced a
    // phantom "· stopped at Standup" on a Done that moved nothing.
    const deep = item({ id: "deep", start: 480, dur: 120 }); // 08:00, ran to 10:20
    const standup = item({ id: "standup", start: 600, dur: 15, locked: true }); // 10:00–10:15
    const emails = item({ id: "emails", start: 630, dur: 45 }); // 10:30, still fits
    const r = cascade([deep, standup, emails], "deep", 620, PLAN_END); // ends 10:20

    expect(r.blockedBy).toBeNull();
    expect(r.moves).toEqual([]);
  });

  it("passes a locked block untouched when the cascade still clears it", () => {
    const a = item({ id: "a", start: 600, dur: 60 });
    const barber = item({ id: "barber", start: 720, dur: 45, locked: true });
    const r = cascade([a, barber], "a", 670, PLAN_END); // 10m over, lands well before 12:00

    expect(r.blockedBy).toBeNull();
    expect(r.moves).toEqual([]);
  });

  it("only closes the gap the anchor freed, never compacts the whole day", () => {
    // Finishing 20m early must not drag a 15:00 block up to 13:00 just because there was room.
    const a = item({ id: "a", start: 600, dur: 60 });
    const far = item({ id: "far", start: 900, dur: 60 });
    const r = cascade([a, far], "a", 640, PLAN_END);

    expect(r.moves).toEqual([{ id: "far", start: 880 }]);
  });

  it("reports overflow past the end of the day without dropping anything", () => {
    const a = item({ id: "a", start: 20 * 60, dur: 60 });
    const b = item({ id: "b", start: 21 * 60, dur: 60 });
    const r = cascade([a, b], "a", 21 * 60 + 30, PLAN_END); // pushes b to 21:30–22:30

    expect(r.overflow).toBe(30);
    // Nothing is removed. Walls are advisory (PLAN.md §3.6) — the engine reports, never enforces.
    expect(r.moves).toEqual([{ id: "b", start: 21 * 60 + 30 }]);
  });

  it("ignores backlog items entirely", () => {
    const a = item({ id: "a", start: 600, dur: 60 });
    const backlog = { ...item({ id: "bk", start: 0, dur: 30 }), start: null };
    const r = cascade([a, backlog], "a", 630, PLAN_END);
    expect(r.moves).toEqual([]);
  });
});

describe("buffers absorb first — PLAN.md §5 rule 3, true at last", () => {
  const slack = (start: number, dur: number, id = "buf") =>
    item({ id, start, dur, kind: "buffer", title: "Buffer" });

  // The owner plans 07:00 to 22:00 end to end, so these days are built adjacent. A buffer only
  // ever absorbs an overrun that actually reaches it, and with a gap in between the gap pays
  // first — so a day with holes in it would not be testing the buffer at all.

  it("eats the overrun and the rest of the day does not shift", () => {
    // The owner's own example: morning routine runs 15 over, buffer goes 60 -> 45. The buffer
    // starts later, ends exactly where it always did, and gym never learns any of it happened.
    const a = item({ id: "a", start: 420, dur: 30 }); // 07:00–07:30
    const buf = slack(450, 60); //                       07:30–08:30
    const gym = item({ id: "gym", start: 510, dur: 60 }); // 08:30–09:30
    const r = cascade([a, buf, gym], "a", 465, PLAN_END); // 15m over

    expect(r.absorbed).toBe(15);
    expect(r.shrinks).toEqual([{ id: "buf", dur: 45 }]);
    expect(r.moves.map((m) => m.id)).not.toContain("gym");
  });

  it("pushes only what the buffer could not swallow", () => {
    const a = item({ id: "a", start: 420, dur: 30 }); // 07:00–07:30
    const buf = slack(450, 20); //                       07:30–07:50
    const gym = item({ id: "gym", start: 470, dur: 60 }); // 07:50–08:50
    const r = cascade([a, buf, gym], "a", 480, PLAN_END); // 30m over, only 20m of slack

    expect(r.absorbed).toBe(20);
    expect(r.shrinks).toEqual([{ id: "buf", dur: 0 }]);
    // The remaining 10m is what actually reaches the day.
    expect(r.moves).toEqual([{ id: "gym", start: 480 }]);
  });

  it("drains several buffers in the order they come", () => {
    const a = item({ id: "a", start: 420, dur: 30 });
    const r = cascade([a, slack(450, 20, "b1"), slack(470, 30, "b2")], "a", 485, PLAN_END);
    expect(r.absorbed).toBe(35);
    expect(r.shrinks).toEqual([{ id: "b1", dur: 0 }, { id: "b2", dur: 15 }]);
  });

  it("is not touched by an overrun the empty day already swallowed", () => {
    // The bug that made absorption dishonest. Running 15 minutes long at 07:30 with nothing
    // until 10:00 costs the day nothing — so the 21:00 buffer must still be a full hour. It
    // used to be drained up front against the raw delta, quietly paying for an overrun it
    // never met.
    const a = item({ id: "a", start: 420, dur: 30 }); // 07:00–07:30
    const gym = item({ id: "gym", start: 600, dur: 60 }); // 10:00, two and a half hours later
    const buf = slack(1260, 60); //                          21:00
    const r = cascade([a, gym, buf], "a", 465, PLAN_END); // 15m over

    expect(r.absorbed).toBe(0);
    expect(r.shrinks).toEqual([]);
    expect(r.moves).toEqual([]);
  });

  it("never inflates a buffer when you finish early", () => {
    // Finishing early gives the time back to the day; it must not quietly become more slack.
    const a = item({ id: "a", start: 420, dur: 60 }); // 07:00–08:00
    const buf = slack(480, 60); //                       08:00–09:00
    const r = cascade([a, buf], "a", 450, PLAN_END); // 30m early

    expect(r.absorbed).toBe(0);
    expect(r.shrinks).toEqual([]);
    expect(r.moves).toEqual([{ id: "buf", start: 450 }]);
  });

  it("treats a locked buffer as a wall, not as slack", () => {
    const a = item({ id: "a", start: 420, dur: 30 });
    const buf = { ...slack(450, 60), locked: true };
    const r = cascade([a, buf], "a", 465, PLAN_END);
    expect(r.shrinks).toEqual([]);
    expect(r.blockedBy?.id).toBe("buf");
  });

  it("a buffer eaten to nothing is spent, not deleted", () => {
    // It has to stay on the day. If a spent buffer vanished, the day would look like it never
    // had one and the daily default would hand out a fresh hour of slack already used — the
    // app would be lying about how much give is left.
    const a = item({ id: "a", start: 420, dur: 30 });
    const buf = slack(450, 20);
    const r = cascade([a, buf], "a", 470, PLAN_END);
    const after = applyMoves([a, buf], r.moves, r.shrinks);
    const spent = after.find((i) => i.id === "buf");
    expect(spent).toBeDefined();
    expect(spent!.state).toBe("skipped");
  });
});

describe("empty time absorbs before anything moves", () => {
  it("spends a gap rather than pushing the block after it", () => {
    // Gym runs 30 over into a half-hour hole. Dinner keeps its time -- the hole pays.
    const gym = item({ id: "gym", start: 18 * 60, dur: 60 }); // 18:00–19:00
    const dinner = item({ id: "dinner", start: 19 * 60 + 30, dur: 45 }); // 19:30
    const r = cascade([gym, dinner], "gym", 19 * 60 + 30, 23 * 60);

    expect(r.moves).toEqual([]);
  });

  it("pushes by the overflow only, not by the whole overrun", () => {
    // 45 over into a 30-minute hole: 30 absorbed, 15 reaches dinner.
    const gym = item({ id: "gym", start: 18 * 60, dur: 60 });
    const dinner = item({ id: "dinner", start: 19 * 60 + 30, dur: 45 });
    const r = cascade([gym, dinner], "gym", 19 * 60 + 45, 23 * 60);

    expect(r.moves).toEqual([{ id: "dinner", start: 19 * 60 + 45 }]);
  });

  it("still pulls the day up when you finish early", () => {
    // Absorption is one-directional. Finishing early is space you were going to use, so the
    // day closes up behind you rather than leaving a hole where the work was.
    const gym = item({ id: "gym", start: 18 * 60, dur: 60 });
    const dinner = item({ id: "dinner", start: 19 * 60, dur: 45 });
    const r = cascade([gym, dinner], "gym", 18 * 60 + 30, 23 * 60);

    expect(r.moves).toEqual([{ id: "dinner", start: 18 * 60 + 30 }]);
  });

  it("does not compact a gap that was there on purpose", () => {
    // Finishing 30 early moves dinner up 30 and no more. The hour you deliberately left
    // between them is still an hour.
    const gym = item({ id: "gym", start: 18 * 60, dur: 60 });
    const dinner = item({ id: "dinner", start: 20 * 60, dur: 45 }); // an hour clear of gym
    const r = cascade([gym, dinner], "gym", 18 * 60 + 30, 23 * 60);

    expect(r.moves).toEqual([{ id: "dinner", start: 19 * 60 + 30 }]);
  });
});

describe("applyMoves", () => {
  it("re-sorts so the timeline stays in time order", () => {
    const a = item({ id: "a", start: 600, dur: 60 });
    const b = item({ id: "b", start: 660, dur: 30 });
    const out = applyMoves([a, b], [{ id: "a", start: 700 }]);
    expect(out.map((i) => i.id)).toEqual(["b", "a"]);
  });

  it("returns the very same array when there is nothing to do", () => {
    // Identity, not equality — an unchanged reference is what lets React skip the re-render,
    // and a cascade that returns a fresh array every tick would repaint the timeline constantly.
    const list = [item({ id: "a", start: 600, dur: 60 })];
    expect(applyMoves(list, [])).toBe(list);
  });
});

describe("skipping gives the time back", () => {
  it("never moves a skipped block, and never waits on one", () => {
    // The owner's case: reading at 21:30, going out with friends instead. A skipped block is
    // not a thing the day still has to route around — it holds no ground and takes no push.
    const gym = item({ id: "gym", start: 20 * 60, dur: 60 });
    const reading = item({ id: "reading", start: 21 * 60 + 30, dur: 30, state: "skipped" });
    const bed = item({ id: "bed", start: 22 * 60, dur: 30 });

    // Gym runs 30 minutes long — exactly the half hour the skip handed back.
    const r = cascade([gym, reading, bed], "gym", 21 * 60 + 30, 23 * 60);

    expect(r.moves.map((m) => m.id)).not.toContain("reading");
    // And nothing else moves either. The slot the skip freed is empty time like any other, so
    // it absorbs the overrun: bedtime survives the long gym *because* you skipped the reading.
    expect(r.moves).toEqual([]);
  });

  it("a locked skipped block is not a wall", () => {
    // Otherwise skipping something you had locked would freeze the rest of the evening solid,
    // with no visible cause — the block is right there on screen, greyed out and immovable.
    const gym = item({ id: "gym", start: 20 * 60, dur: 60 });
    const reading = item({
      id: "reading", start: 21 * 60, dur: 30, state: "skipped", locked: true,
    });
    // Close enough that the overrun genuinely reaches it, so "the day still moves" means
    // something here rather than passing on an absorbed gap.
    const bed = item({ id: "bed", start: 21 * 60 + 15, dur: 30 });

    const r = cascade([gym, reading, bed], "gym", 21 * 60 + 30, 23 * 60);

    expect(r.blockedBy).toBeNull();
    expect(r.moves).toEqual([{ id: "bed", start: 21 * 60 + 30 }]);
  });
});

describe("nowhere to be — a block that no longer fits", () => {
  const wall = (start: number, dur: number, id = "appt") =>
    item({ id, start, dur, locked: true, title: "Client call" });

  it("loses its time rather than being drawn on top of an appointment", () => {
    // The owner's hospital case. Three unplanned hours push lunch forward, and the first free
    // minute is the start of a locked client call. It used to be placed there anyway: the
    // engine said "stopped at Client call" and then double-booked it.
    const hospital = item({ id: "hosp", start: 11 * 60, dur: 60 });
    const lunch = item({ id: "lunch", start: 12 * 60 + 30, dur: 45 });
    const call = wall(14 * 60, 60);
    const r = cascade([hospital, lunch, call], "hosp", 14 * 60, 22 * 60);

    expect(r.evictions).toEqual(["lunch"]);
    expect(r.moves.map((m) => m.id)).not.toContain("lunch");
    expect(r.blockedBy?.id).toBe("appt");
  });

  it("frees the space it was taking, so what follows can still use it", () => {
    // An evicted block occupies nothing. Anything after it must be placed as though it had
    // never been there, or eviction would cost the day time it did not actually spend.
    const hospital = item({ id: "hosp", start: 11 * 60, dur: 60 });
    const lunch = item({ id: "lunch", start: 12 * 60 + 30, dur: 45 });
    const call = wall(14 * 60, 60);
    const tidy = item({ id: "tidy", start: 15 * 60 + 30, dur: 30 });
    const r = cascade([hospital, lunch, call, tidy], "hosp", 14 * 60, 22 * 60);

    // The call ends at 15:00 and tidy is at 15:30, so nothing needs to move behind it.
    expect(r.moves.map((m) => m.id)).not.toContain("tidy");
    expect(r.evictions).toEqual(["lunch"]);
  });

  it("keeps a block that still fits before the appointment", () => {
    // Eviction is the last answer, not the first. A 20-minute lunch still fits in the gap.
    const hospital = item({ id: "hosp", start: 11 * 60, dur: 60 });
    const lunch = item({ id: "lunch", start: 12 * 60 + 30, dur: 20 });
    const call = wall(14 * 60 + 30, 60);
    const r = cascade([hospital, lunch, call], "hosp", 14 * 60, 22 * 60);

    expect(r.evictions).toEqual([]);
    expect(r.moves).toContainEqual({ id: "lunch", start: 14 * 60 });
  });

  it("re-flows the day after the appointment instead of abandoning it", () => {
    // Stopping dead at a wall left every later block on a time the day no longer had. The
    // cascade resumes past it: gym is pushed clear of the call it now runs into.
    const hospital = item({ id: "hosp", start: 11 * 60, dur: 60 });
    const call = wall(13 * 60, 60);
    const gym = item({ id: "gym", start: 13 * 60 + 30, dur: 60 });
    const r = cascade([hospital, call, gym], "hosp", 13 * 60, 22 * 60);

    expect(r.moves).toContainEqual({ id: "gym", start: 14 * 60 });
    expect(r.moves.map((m) => m.id)).not.toContain("appt");
  });
});

describe("the cascade knows what time it is (N2)", () => {
  const NOW = 8 * 60; // 08:00

  it("never pulls a block behind the clock", () => {
    // Closing a block whose recorded end is well in the past used to drag the whole remaining
    // day back to that recorded end (B1), and a smaller pull landed the next block a few
    // minutes behind now, where it was instantly drawn as missed (B10).
    const a = item({ id: "a", start: 7 * 60, dur: 120 }); // 07:00-09:00
    const b = item({ id: "b", start: 9 * 60, dur: 30 });
    const c = item({ id: "c", start: 10 * 60, dur: 30 });

    const loose = cascade([a, b, c], "a", 5 * 60, PLAN_END);
    expect(loose.moves.find((m) => m.id === "b")!.start).toBe(5 * 60);

    const floored = cascade([a, b, c], "a", 5 * 60, PLAN_END, NOW);
    expect(floored.moves.find((m) => m.id === "b")!.start).toBe(NOW);
  });

  it("leaves a push alone — the floor is only ever a floor", () => {
    const a = item({ id: "a", start: 7 * 60, dur: 60 });
    const b = item({ id: "b", start: 8 * 60, dur: 30 });
    const pushed = cascade([a, b], "a", 9 * 60, PLAN_END, NOW);
    expect(pushed.moves).toEqual([{ id: "b", start: 9 * 60 }]);
  });

  it("has no floor on a day you are looking at from outside it", () => {
    const a = item({ id: "a", start: 7 * 60, dur: 120 });
    const b = item({ id: "b", start: 9 * 60, dur: 30 });
    expect(cascade([a, b], "a", 8 * 60, PLAN_END).moves).toEqual([{ id: "b", start: 8 * 60 }]);
  });
});

describe("a block overlapping the anchor is in the walk (N3)", () => {
  it("moves the block sitting inside a newly inserted appointment", () => {
    // B11: a locked Barber dropped at 20:00-20:45 left Dinner (19:30-20:15) inside it and
    // shoved Reading, at 21:30 and entirely innocent, past the end of the day.
    const dinner = item({ id: "dinner", title: "Dinner", start: 19 * 60 + 30, dur: 45 });
    const reading = item({ id: "reading", title: "Reading", start: 21 * 60 + 30, dur: 30 });
    // `addAndReflow` feeds the anchor as a zero-width copy at its start — see useDay.
    const barber = item({ id: "barber", title: "Barber", start: 20 * 60, dur: 0, locked: true });

    const r = cascade([dinner, reading, barber], "barber", 20 * 60 + 45, PLAN_END);

    expect(r.moves.find((m) => m.id === "dinner")!.start).toBe(20 * 60 + 45);
    // Reading still fits where it always was, so nothing touches it.
    expect(r.moves.find((m) => m.id === "reading")).toBeUndefined();
    expect(r.evictions).toEqual([]);
  });

  it("leaves a block that ends before the anchor entirely alone", () => {
    const early = item({ id: "early", start: 19 * 60, dur: 20 }); // ends 19:20
    const barber = item({ id: "barber", start: 20 * 60, dur: 0, locked: true });
    const r = cascade([early, barber], "barber", 20 * 60 + 45, PLAN_END);
    expect(r.moves).toEqual([]);
  });

  it("never slides something already finished", () => {
    const done = item({ id: "done", start: 19 * 60 + 30, dur: 45, state: "done" });
    const barber = item({ id: "barber", start: 20 * 60, dur: 0, locked: true });
    const r = cascade([done, barber], "barber", 20 * 60 + 45, PLAN_END);
    expect(r.moves).toEqual([]);
  });
});

describe("a block the clock has passed holds its ground (B17)", () => {
  const NOW = 8 * 60;

  it("does not reschedule a missed block into the future", () => {
    // "Take vitamins", missed at 07:50, was pushed to 08:00 by an unrelated `+15m` and stopped
    // being missed — lifting it out of the ✓/× queue without anyone answering for it.
    const vitamins = item({ id: "vit", start: 7 * 60 + 50, dur: 5 });
    const anchor = item({ id: "a", start: 7 * 60, dur: 60 }); // 07:00-08:00, extended 15m
    const later = item({ id: "later", start: 8 * 60, dur: 30 });

    const r = cascade([vitamins, anchor, later], "a", 8 * 60 + 15, PLAN_END, NOW);
    expect(r.moves.find((m) => m.id === "vit")).toBeUndefined();
    expect(r.moves.find((m) => m.id === "later")!.start).toBe(8 * 60 + 15);
  });

  it("still moves a block the clock is only halfway through", () => {
    const straddling = item({ id: "s", start: 7 * 60 + 50, dur: 60 }); // 07:50-08:50
    const anchor = item({ id: "a", start: 7 * 60, dur: 45 });
    const r = cascade([straddling, anchor], "a", 8 * 60 + 30, PLAN_END, NOW);
    expect(r.moves.find((m) => m.id === "s")!.start).toBe(8 * 60 + 30);
  });
});

describe("the thing you are doing right now is a fact too", () => {
  const NOW = 9 * 60;

  it("never slides the running block out from under its own timer", () => {
    // The N3 end-test reaches back across the anchor, which removed the implicit guarantee
    // that a running block (which starts before it) was out of the walk.
    const running = item({ id: "run", start: 8 * 60, dur: 120, state: "running" }); // 08:00-10:00
    const anchor = item({ id: "a", start: 9 * 60 + 30, dur: 15 });
    const later = item({ id: "later", start: 10 * 60, dur: 30 });

    // The anchor overruns to 10:15, so `later` genuinely has to move — which is what makes
    // the running block staying put a real result rather than a cascade that did nothing.
    const r = cascade([running, anchor, later], "a", 10 * 60 + 15, PLAN_END, NOW);
    expect(r.moves.find((m) => m.id === "run")).toBeUndefined();
    expect(r.moves.find((m) => m.id === "later")!.start).toBe(10 * 60 + 15);
  });

  it("still re-flows everything that is genuinely ahead", () => {
    const running = item({ id: "run", start: 8 * 60, dur: 120, state: "running" });
    const anchor = item({ id: "a", start: 10 * 60, dur: 30 });
    const later = item({ id: "later", start: 10 * 60 + 30, dur: 30 });
    const r = cascade([running, anchor, later], "a", 11 * 60, PLAN_END, NOW);
    expect(r.moves).toEqual([{ id: "later", start: 11 * 60 }]);
  });
});

describe("moved blocks land on 5-minute marks (C2)", () => {
  it("a 13-minute overrun moves Gym from 18:00 to 18:15, not 18:13", () => {
    const job = item({ id: "job", start: 14 * 60, dur: 240 });
    const gym = item({ id: "gym", start: 18 * 60, dur: 60 });
    const r = cascade([job, gym], "job", 18 * 60 + 13, PLAN_END);
    expect(r.moves).toEqual([{ id: "gym", start: 18 * 60 + 15 }]);
  });
  it("what follows packs after the rounded block", () => {
    const job = item({ id: "job", start: 14 * 60, dur: 240 });
    const gym = item({ id: "gym", start: 18 * 60, dur: 60 });
    const read = item({ id: "read", start: 19 * 60, dur: 30 });
    const r = cascade([job, gym, read], "job", 18 * 60 + 13, PLAN_END);
    expect(r.moves).toEqual([{ id: "gym", start: 18 * 60 + 15 }, { id: "read", start: 19 * 60 + 15 }]);
  });
});

describe("air between moved blocks (owner: B everywhere, 5 min)", () => {
  it("a pushed block lands 5 minutes after the one before, on a 5-minute mark", () => {
    const job = item({ id: "job", start: 14 * 60, dur: 240 });
    const gym = item({ id: "gym", start: 18 * 60, dur: 60 });
    const read = item({ id: "read", start: 19 * 60, dur: 30 });
    const r = cascade([job, gym, read], "job", 18 * 60 + 13, PLAN_END, -Infinity, AIR_MIN);
    // 18:13 + 5 → 18:20; Gym ends 19:20, + 5 → 19:25.
    expect(r.moves).toEqual([{ id: "gym", start: 18 * 60 + 20 }, { id: "read", start: 19 * 60 + 25 }]);
  });
  it("the air comes out of the buffer — it shrinks by what it absorbs, nothing after it moves", () => {
    const job = item({ id: "job", start: 14 * 60, dur: 240 });
    const buf = item({ id: "buf", start: 18 * 60, dur: 60, kind: "buffer" });
    const read = item({ id: "read", start: 19 * 60, dur: 30 });
    const r = cascade([job, buf, read], "job", 18 * 60 + 10, PLAN_END, -Infinity, AIR_MIN);
    // The buffer keeps its end: it starts 10 later and is 10 shorter; Reading doesn't move.
    expect(r.moves).toEqual([{ id: "buf", start: 18 * 60 + 10 }]);
    expect(r.shrinks).toEqual([{ id: "buf", dur: 50 }]);
  });
  it("after a fixed block too", () => {
    // Job planned to 11:50, runs to 12:00 — right up to the call.
    const job = item({ id: "job", start: 9 * 60, dur: 170 });
    const call = item({ id: "call", start: 12 * 60, dur: 30, locked: true });
    const lunch = item({ id: "lunch", start: 12 * 60 + 30, dur: 30 });
    const r = cascade([job, call, lunch], "job", 12 * 60, PLAN_END, -Infinity, AIR_MIN);
    expect(r.moves).toEqual([{ id: "lunch", start: 12 * 60 + 35 }]);
  });
});
