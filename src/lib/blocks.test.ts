import { describe, expect, it } from "vitest";
import { earlierOf, habitCount, hoursOf, layOut, minAt, nowCard, openAt, plannedOn, PX, short, stripFrom, stripOf, trayAhead, trayOf, weekOf } from "./blocks";
import type { TempoItem } from "./tempoday";

const T = (id: string, start: number | null, dur = 30, p: Partial<TempoItem> = {}): TempoItem => ({ id, title: id, category: "work", kind: "task", start, dur, state: "planned", ...p });

describe("hoursOf", () => {
  it("the day's set hours when nothing sits outside them", () => expect(hoursOf([T("a", 600)], 420, 1320, 700)).toEqual({ from: 420, to: 1320 }));
  it("stretches to an early block and a late one, on whole hours", () => expect(hoursOf([T("a", 365), T("b", 1330, 45)], 420, 1320, null)).toEqual({ from: 360, to: 1380 }));
  it("holds now at night", () => expect(hoursOf([], 420, 1320, 1370)).toEqual({ from: 420, to: 1440 }));
});

describe("layOut", () => {
  it("places by minutes from the first hour; skipped and no-time ones stay off", () => {
    const l = layOut([T("a", 480, 60), T("b", null), T("c", 600, 30, { state: "skipped" })], 420);
    expect(l.map((x) => [x.item.id, x.top, x.lane, x.lanes])).toEqual([["a", 60 * PX, 0, 1]]);
    expect(l[0].height).toBeCloseTo(60 * PX - 2);
  });
  it("overlaps sit side by side; a 5-minute block is still tall enough to tap", () => {
    const l = layOut([T("a", 480, 60), T("b", 500, 5)], 420);
    expect(l.map((x) => `${x.item.id}:${x.lane}/${x.lanes}`)).toEqual(["a:0/2", "b:1/2"]);
    expect(l[1].height).toBe(14);
  });
  it("one too thin for its name doesn't hide under the next: they go side by side; 15 minutes is enough", () => {
    expect(layOut([T("a", 480, 5), T("b", 485, 60)], 420).map((x) => x.lanes)).toEqual([2, 2]);
    expect(layOut([T("a", 480, 15), T("b", 495, 60)], 420).map((x) => x.lanes)).toEqual([1, 1]);
  });
  it("in the week's small scale a quarter of an hour still keeps the whole width, drawn thin enough not to cover the next", () => {
    const l = layOut([T("a", 480, 15), T("b", 495, 60)], 420, .62);
    expect(l.map((x) => x.lanes)).toEqual([1, 1]);
    expect(l[0].top + l[0].height).toBeLessThanOrEqual(l[1].top);
    expect(layOut([T("a", 480, 15)], 420, .62)[0].height).toBe(14);
  });
  it("a tap turns back into a time on the 5 minutes", () => expect([minAt(130 * PX, 420), minAt(131.5 * PX, 420), minAt(130, 420, 1)]).toEqual([550, 550, 550]));
});

describe("the hour the day opens at", () => {
  const done = { state: "done" as const };
  it("the one we're in", () => expect(openAt([T("a", 480, 60, done), T("b", 870, 60)], 860, 420)).toBe(840));
  it("the one a block that's on began in, but never more than two hours back", () => {
    expect(openAt([T("a", 770, 120, { state: "running" })], 860, 420)).toBe(720);
    expect(openAt([T("a", 480, 600, { state: "running" })], 860, 420)).toBe(720);
  });
  it("another day opens at its first block or the day's start", () => {
    expect(openAt([T("a", 380)], null, 420)).toBe(360);
    expect(openAt([], null, 450)).toBe(420);
  });
  it("counts what went by: a block that's still on isn't missed, one without a time isn't counted", () =>
    expect(earlierOf([T("a", 480, 60, done), T("b", 600), T("c", 850, 30), T("d", null, 30, done), T("e", 900)], 860)).toEqual({ done: 1, missed: 1 }));
});

describe("weeks", () => {
  it("Monday to Sunday, across a new year", () => {
    expect(weekOf("2026-12-27")).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
    expect(weekOf("2027-01-01")[0]).toBe("2026-12-28");
  });
  it("the strip holds two weeks each way and shows the day after a Sunday", () => {
    const s = stripOf("2026-12-26"); expect([s.length, s[0], s[34]]).toEqual([35, "2026-12-07", "2027-01-10"]);
    expect([stripFrom("2026-12-26"), stripFrom("2026-12-27")]).toEqual(["2026-12-21", "2026-12-22"]);
  });
  it("a habit's own copy isn't a plan", () => expect(plannedOn([T("a", 480, 30, { recurrenceId: "r" }), T("b", null), T("c", 500, 5, { state: "skipped" })]).map((i) => i.id)).toEqual(["b"]));
});

describe("nowCard", () => {
  it("what's running wins", () => expect(nowCard([T("a", 600), T("b", 500, 30, { state: "running" })], 610)).toMatchObject({ k: "running", item: { id: "b" } }));
  it("due: its time came and it hasn't started", () => expect(nowCard([T("a", 600)], 610)).toMatchObject({ k: "due", late: 10 }));
  it("a short block stays due 15 min, then it's missed and next is shown", () => {
    expect(nowCard([T("a", 600, 5)], 612).k).toBe("due");
    expect(nowCard([T("a", 600, 5), T("b", 700)], 616)).toMatchObject({ k: "next", item: { id: "b" }, inMin: 84 });
  });
  it("breaks and alongside blocks aren't the one thing", () => expect(nowCard([T("x", 600, 30, { kind: "break" }), T("y", 600, 30, { alongside: true })], 610).k).toBe("free"));
});

describe("trayOf", () => {
  it("habits first, then no time, waiting, today's missed and earlier leftovers; each once", () => {
    const items = [T("h", null, 20, { recurrenceId: "r" }), T("n", null), T("m", 500, 30), T("later", 900), T("done", 400, 30, { state: "done" })];
    const tray = trayOf(items, [T("w", null), T("n", null)], [T("old", 600, 30, { day: "2026-12-08" })], 600);
    expect(tray.map((x) => `${x.item.id}:${x.why}`)).toEqual(["h:habit", "n:no time", "w:no time", "m:missed", "old:earlier"]);
  });
  it("an earlier day's lunch, routine or a task lined up again isn't left over", () => {
    const old = (id: string, p: Partial<TempoItem> = {}) => T(id, 600, 30, { day: "2026-12-08", ...p });
    expect(trayOf([T("Edit video", 900)], [], [old("Lunch"), old("Morning routine"), old("edit  Video"), old("Call Anna"), { ...old("Call Anna"), id: "2" }], 600).map((x) => x.item.title)).toEqual(["Call Anna"]);
  });
  it("today's missed lunch isn't waiting for a time, today's missed work is", () =>
    expect(trayOf([T("Lunch", 500, 30), T("Script", 540, 30)], [], [], 700).map((x) => x.item.title)).toEqual(["Script"]));
  it("one chip a name, none for what's on that day, no missed lunch, no rest of a habit (PLAN 265)", () => {
    const today = [T("e1", 500, 30, { title: "Emails" }), T("lunch", 500, 40, { title: "Lunch" }), T("h", 500, 30, { recurrenceId: "r" }), T("h2", 560, 10, { parentId: "h" }), T("g", 500, 30, { title: "Gym" })];
    const tray = trayAhead([T("g2", 1080, 60, { title: "gym " })], today, [T("e0", null, 30, { title: "emails" })], [T("e2", 500, 30, { title: "Emails" })], 600);
    expect(tray.map((x) => x.item.id)).toEqual(["e0"]);
  });
});

describe("trayAhead", () => {
  it("tomorrow's own first, then waiting, what today left undone, and older ones; no habits, nothing already moved there", () => {
    const today = [T("missed", 500), T("notime", null), T("later", 900), T("done", 400, 30, { state: "done" }), T("habit", 500, 10, { recurrenceId: "r" }), T("moved", 500)];
    const tray = trayAhead([T("there", null), T("moved", 480)], today, [T("w", null)], [T("old", 600, 30, { day: "2026-12-08" })], 600);
    expect(tray.map((x) => `${x.item.id}:${x.why}`)).toEqual(["there:no time", "w:no time", "notime:today", "missed:today", "old:earlier"]);
  });
});

describe("habitCount and short", () => {
  it("counts today's habit copies, skipped ones left out", () =>
    expect(habitCount([T("a", 1, 1, { recurrenceId: "r", state: "done" }), T("b", 1, 1, { recurrenceId: "s" }), T("c", 1, 1, { recurrenceId: "t", state: "skipped" }), T("d", 1)])).toEqual({ done: 1, all: 2 }));
  it("short lengths", () => { expect(short(25)).toBe("25 min"); expect(short(65)).toBe("1 h 5"); expect(short(120)).toBe("2 h"); });
});
