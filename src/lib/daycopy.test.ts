import { describe, expect, it } from "vitest";
import { placeCopies, sameAsToday, usualDay } from "./daycopy";
import type { TempoItem } from "./tempoday";
import { addDays } from "./time";

const T = (title: string, start: number | null, dur = 30, o: Partial<TempoItem> = {}): TempoItem => ({ id: `${title}${o.day ?? ""}`, title, category: "work", kind: "task", start, dur, state: "planned", planStart: start, ...o });
const names = (l: { title: string }[]) => l.map((x) => x.title);

describe("same as today", () => {
  it("the plan as it was meant, not as it was pushed; the whole length, not the piece done", () => {
    const [r] = sameAsToday([T("Deep work", 700, 20, { planStart: 630, planDur: 20, est: 90 })], [], []);
    expect(r).toMatchObject({ title: "Deep work", start: 630, dur: 90, on: true });
  });
  it("leaves out habits, skipped ones, leftovers of a block, scrolling, things he fell into, what has no time", () => {
    const today = [T("Gym", 1080), T("Stretch", 480, 10, { recurrenceId: "r" }), T("Admin", 600, 30, { state: "skipped" }), T("Gym", 1200, 30, { parentId: "g" }),
      T("YouTube", 900, 30, { category: "slop" }), T("Phone call", 800, 30, { planStart: null, actualStart: "2026-12-02T13:20:00Z", state: "done" }), T("Read", null)];
    expect(names(sameAsToday(today, [], []))).toEqual(["Gym"]);
  });
  it("a small one-off that's done starts off; a long one, and one from other days too, stay on", () => {
    const today = [T("Call the bank", 600, 15, { state: "done" }), T("Emails", 660, 15, { state: "done" }), T("Deep work", 700, 90, { state: "done" })];
    expect(sameAsToday(today, [], [T("Emails", 660, 30, { day: "2026-11-30" })]).map((r) => [r.title, r.on])).toEqual([["Call the bank", false], ["Emails", true], ["Deep work", true]]);
  });
  it("nothing twice, and nothing the day has", () => {
    expect(names(sameAsToday([T("Emails", 900), T("emails ", 600), T("Gym", 1080)], [T("gym", null)], []))).toEqual(["emails "]);
  });
});

describe("a usual weekday", () => {
  const day = "2026-12-10", last = "2026-12-03", before = "2026-11-26";
  const past = [T("Client", 540, 120, { day: last }), T("Client", 600, 90, { day: before }), T("Emails", 700, 30, { day: last }), T("Emails", 700, 30, { day: "2026-12-04" }), T("Emails", 700, 30, { day: "2026-12-07" }),
    T("Dentist", 800, 60, { day: last }), T("Film", 900, 60, { day: before })];
  it("both weeks, or last week and two more days; a one-time thing isn't usual", () => {
    expect(usualDay(day, [], past).map((r) => [r.title, r.start, r.dur])).toEqual([["Client", 540, 120], ["Emails", 700, 30]]);
  });
  it("a day more than a week ahead looks at the last week that's over, not at one still to come", () => {
    const far = addDays(day, 7);
    expect(names(usualDay(far, [], past, day))).toEqual(names(usualDay(day, [], past)));
    expect(names(usualDay(far, [], past, addDays(day, -1)))).toEqual(names(usualDay(day, [], past)));
  });
  it("nothing known: nothing offered", () => expect(usualDay(day, [], [])).toEqual([]));
});

describe("placing them", () => {
  const R = (title: string, start: number, dur = 60) => ({ title, cat: "work", start, dur, on: true });
  it("at their own times, around what's there", () => {
    const { put, left } = placeCopies([R("Emails", 612, 30), R("Deep work", 540, 60)], [T("Dentist", 550, 60)], 1320);
    expect(put.map((p) => [p.title, p.start])).toEqual([["Deep work", 610], ["Emails", 670]]);
    expect(left).toEqual([]);
  });
  it("no room before the day's end: named, not squeezed in at midnight", () => {
    expect(placeCopies([R("Gym", 1260, 60)], [T("Dinner out", 1200, 180)], 1320)).toEqual({ put: [], left: ["Gym"] });
  });
  it("a late one keeps its late time when that's free", () => expect(placeCopies([R("Read", 1330, 30)], [], 1320).put[0].start).toBe(1330));
  it("never on top of each other", () => {
    const { put } = placeCopies([R("a", 540), R("b", 560), R("c", 580)], [], 1320);
    put.forEach((p, i) => { if (i) expect(p.start).toBeGreaterThanOrEqual(put[i - 1].start + put[i - 1].dur); });
  });
});
