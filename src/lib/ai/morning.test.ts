import { describe, expect, it } from "vitest";
import { digestDue, freshRead, morningAway, morningShown, nightIn, nightShown } from "./morning";
import type { SleepSession } from "../band";

// Owner, 16 Oct: "looks like app does daily read based on yyesterdays data" — the 16 Oct read was written on the 15th at
// 20:00+, so its "rough night" and "today's 11:36 check-in" were the 15th's.
const at = (d: string, hm: string) => new Date(`2026-10-${d}T${hm}:00`).getTime();
const night = (start: number, end: number, nap = false): SleepSession => ({ id: `n${start}`, start, end, asleepMin: null, awakeMin: null, toFallAsleepMin: null, nap, stageMin: {}, stages: [] });
const writtenEve = { day: "2026-10-16", at: at("15", "20:31") }, writtenMorning = { day: "2026-10-16", at: at("16", "07:41") };

describe("when the morning read is written", () => {
  it("not the evening before any more — that's what wrote the 16th's read about the 15th", () => {
    expect(digestDue(at("15", "20:30"), { day: "2026-10-15", at: at("15", "07:50") }, true)).toBeNull();
    expect(digestDue(at("15", "23:50"), { day: "2026-10-15", at: at("15", "07:50") }, true)).toBeNull();
    expect(digestDue(at("16", "04:30"), null, true)).toBeNull();
    // first opened at 20:30 with no read that day: a "morning read" then is no use
    expect(digestDue(at("15", "20:30"), null, true)).toBeNull();
    expect(digestDue(at("15", "17:55"), null, true)).toBe("2026-10-15");
  });
  it("in the morning once last night is in; until then it waits (5 Dec: never without last night)", () => {
    expect(digestDue(at("16", "07:40"), { day: "2026-10-15", at: at("15", "07:50") }, false)).toBeNull();
    expect(digestDue(at("16", "07:40"), { day: "2026-10-15", at: at("15", "07:50") }, true)).toBe("2026-10-16");
    expect(digestDue(at("16", "11:05"), { day: "2026-10-15", at: at("15", "07:50") }, false)).toBeNull();
    expect(digestDue(at("16", "15:30"), { day: "2026-10-15", at: at("15", "07:50") }, false)).toBeNull();
  });
  it("a read for today written the evening before (or not saying when) is written again, once", () => {
    expect(digestDue(at("16", "07:40"), writtenEve, true)).toBe("2026-10-16");
    expect(digestDue(at("16", "07:40"), { day: "2026-10-16" }, true)).toBe("2026-10-16");
    expect(digestDue(at("16", "07:45"), writtenMorning, true)).toBeNull();
    expect(digestDue(at("16", "21:00"), writtenMorning, true)).toBeNull();
  });
  it("fresh means written that morning", () => {
    expect([freshRead(writtenEve), freshRead(writtenMorning), freshRead({ day: "2026-10-16" }), freshRead(null)]).toEqual([false, true, false, false]);
  });
});

describe("last night is in", () => {
  const now = at("16", "07:40");
  it("a night that ended this morning, or a sleep rating today", () => {
    expect(nightIn([night(at("16", "00:30"), at("16", "07:10"))], false, now)).toBe(true);
    expect(nightIn([], true, now)).toBe(true);
    expect(nightIn(undefined, false, now)).toBe(false);
  });
  it("not yesterday's night, a nap, or 2 hours that ended at 03:00", () => {
    expect(nightIn([night(at("15", "00:30"), at("15", "07:10"))], false, now)).toBe(false);
    expect(nightIn([night(at("15", "14:00"), at("15", "15:00"), true)], false, at("15", "16:00"))).toBe(false);
    expect(nightIn([night(at("16", "01:00"), at("16", "03:00"))], false, now)).toBe(false);
  });
});

// PLAN 155 — owner, 21 Oct: "make sure it does not sit for long. like if i get them at yesterday morning, it should not
// be there/ or the same at next morning, asking about 2 days from before".
describe("each read until the next one replaces it", () => {
  const m20 = { day: "2026-10-20", at: at("20", "07:40") }, n20 = { day: "2026-10-20", at: at("20", "21:30") }, m21 = { day: "2026-10-21", at: at("21", "07:55") };
  it("yesterday morning's read is gone this morning, even before today's is written", () => {
    expect(morningShown(m20, null, at("21", "06:30"))).toBe(false);
    expect(morningShown(m20, null, at("21", "09:00"))).toBe(false);
  });
  it("the morning read stays through the day, until that evening's read is written", () => {
    expect(morningShown(m20, null, at("20", "18:00"))).toBe(true);
    expect(morningShown(m20, n20, at("20", "21:00"))).toBe(true); // the evening read isn't written yet at 21:00
    expect(morningShown(m20, n20, at("20", "21:31"))).toBe(false);
    expect(morningShown(m20, null, at("21", "00:40"))).toBe(true); // no evening read: still that day's, past midnight
    expect(morningShown(m20, null, at("21", "04:00"))).toBe(false);
  });
  it("the evening read stays overnight, until the next morning read is written, and never past noon", () => {
    expect(nightShown(n20, m20, at("20", "22:00"))).toBe(true); // that morning's read is older: it doesn't replace it
    expect(nightShown(n20, m20, at("21", "07:00"))).toBe(true);
    expect(nightShown(n20, m21, at("21", "07:50"))).toBe(true); // written at 07:55 — not yet
    expect(nightShown(n20, m21, at("21", "08:00"))).toBe(false);
    expect(nightShown(n20, null, at("21", "11:59"))).toBe(true);
    expect(nightShown(n20, null, at("21", "12:00"))).toBe(false);
  });
  it("a read-back written the next morning (the app wasn't opened that evening) shows, until noon", () => {
    const late = { day: "2026-10-20", at: at("21", "08:30") };
    expect(nightShown(late, m21, at("21", "09:00"))).toBe(true); // the morning read came first
    expect(morningShown(m21, late, at("21", "09:00"))).toBe(true); // a read-back for yesterday doesn't hide today's
    expect(nightShown(late, m21, at("21", "12:01"))).toBe(false);
  });
});

describe("the morning read leaves For you by itself (reform T3)", () => {
  const D = "2026-10-29", at = (hm: string) => new Date(`${D}T${hm}:00`).getTime();
  it("written at 08:00: on show at 11:59, away at 12:00", () => {
    const d = { day: D, at: at("08:00") };
    expect([morningAway(d, at("11:59")), morningAway(d, at("12:00"))]).toEqual([false, true]);
  });
  it("written at your first open at 13:00: it still gets 2 hours", () => {
    const d = { day: D, at: at("13:00") };
    expect([morningAway(d, at("14:59")), morningAway(d, at("15:00"))]).toEqual([false, true]);
  });
  it("no read, or one that doesn't say when it was written: never put away by itself", () => {
    expect([morningAway(null, at("20:00")), morningAway({ day: D }, at("20:00"))]).toEqual([false, false]);
  });
});

// PLAN 226 (owner, 24 Nov: "sometimes ai writes the morning read first, then gets yesterdays sleep data"): with a band
// bringing nights in, a sleep rating doesn't stand in for last night; a read written without it (from 11:00) is written
// again, once, when the night comes.
describe("the morning read and last night", () => {
  const T = (d: string, hm: string) => new Date(`2026-11-${d}T${hm}:00`).getTime();
  const night = (end: number) => ({ id: String(end), start: end - 8 * 3_600_000, end, asleepMin: 420, awakeMin: 20, toFallAsleepMin: 10, nap: false, stageMin: {} }) as never;
  const before = [night(T("23", "07:00")), night(T("22", "07:10"))];
  it("band bringing nights in: the rating alone isn't last night; the band's night is", () => {
    expect(nightIn(before, true, T("24", "07:30"))).toBe(false);
    expect(nightIn([...before, night(T("24", "07:05"))], true, T("24", "07:30"))).toBe(true);
  });
  it("no band: the rating is last night", () => expect(nightIn([], true, T("24", "07:30"))).toBe(true));
  it("written at 11:05 without last night: written again when it comes, and only then", () => {
    const d = { day: "2026-11-24", at: T("24", "11:05"), noNight: true };
    expect(digestDue(T("24", "11:40"), d, false)).toBeNull();
    expect(digestDue(T("24", "11:40"), d, true)).toBe("2026-11-24");
    expect(digestDue(T("24", "11:40"), { ...d, noNight: undefined }, true)).toBeNull();
  });
});
