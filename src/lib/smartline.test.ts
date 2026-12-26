import { describe, expect, it } from "vitest";
import { findTask, isMoment, parseLine, saysMore, type LineCtx } from "./smartline";

const ctx = { nowMin: 10 * 60, dayEnd: 23 * 60, weekday: 2, today: true }; // a Tuesday, 10:00
const p = (t: string) => parseLine(t, ctx);

describe("parseLine", () => {
  it("TASK - TIME, or the other way round", () => {
    expect(p("gym - 18:00")).toMatchObject({ title: "gym", at: 18 * 60, dur: null });
    expect(p("15:24 dentist")).toMatchObject({ title: "dentist", at: 15 * 60 + 24 });
    expect(p("Business schemes at 3")).toMatchObject({ title: "Business schemes", at: 15 * 60 });
    expect(p("call mom 7pm")).toMatchObject({ title: "call mom", at: 19 * 60 });
  });

  it("words: midnight, noon, eod, now, in 20m", () => {
    expect(p("YT midnight").at).toBe(1440);
    expect(p("lunch noon").at).toBe(720);
    expect(p("journal eod").at).toBe(23 * 60);
    expect(p("journal end of day").at).toBe(23 * 60);
    expect(p("job now").at).toBe("now");
    expect(p("walk in 20m")).toMatchObject({ title: "walk", at: 10 * 60 + 20, dur: null });
  });

  it("lengths: 1h30m, 1.5h, 90 min, half an hour", () => {
    expect(p("call bank, 1h30m")).toMatchObject({ title: "call bank", dur: 90, at: null });
    expect(p("call bank 1.5h")).toMatchObject({ dur: 90 });
    expect(p("read for 45 mins")).toMatchObject({ title: "read", dur: 45 });
    expect(p("walk half an hour")).toMatchObject({ title: "walk", dur: 30 });
    expect(p("walk an hour and a half")).toMatchObject({ dur: 90 });
    expect(p("gym 18:00 2h")).toMatchObject({ title: "gym", at: 18 * 60, dur: 120 });
  });

  it("locked, and which day", () => {
    expect(p("dentist 15:24 locked")).toMatchObject({ title: "dentist", at: 15 * 60 + 24, locked: true });
    expect(p("barber tomorrow at 9")).toMatchObject({ title: "barber", dayOffset: 1, at: 9 * 60 });
    expect(p("job sat")).toMatchObject({ title: "job", dayOffset: 4 });
  });

  it("only a when or a length makes it the smart line — a day word or 'fixed' alone is a name", () => {
    for (const t of ["Plan tomorrow", "get bike fixed", "e2e start now list", "Chapter 12"]) expect(saysMore(p(t), t)).toBe(false);
    for (const t of ["job now", "gym 18:00", "call bank 1h30m"]) expect(saysMore(p(t), t)).toBe(true);
  });

  it("a number that's part of the name stays in it", () => {
    expect(p("read 2 chapters")).toMatchObject({ title: "read 2 chapters", at: null, dur: null });
    expect(p("1 ig post")).toMatchObject({ title: "1 ig post", at: null });
  });

  it("an hour already gone this morning means the afternoon", () => {
    expect(p("call at 9").at).toBe(21 * 60);
    expect(p("call at 11").at).toBe(11 * 60);
  });
});

describe("findTask", () => {
  const pools = {
    day: [{ title: "Lunch break" }, { title: "GYM" }],
    waiting: [{ title: "Call bank" }],
    habits: [{ title: "Job (10xroas)" }, { title: "GYM" }],
    past: [{ title: "Barber" }],
  };
  it("today's first, then waiting, then habits, then past, else new", () => {
    expect(findTask("gym", pools)).toMatchObject({ kind: "item", item: { title: "GYM" }, exact: true });
    expect(findTask("lunch", pools)).toMatchObject({ kind: "item", exact: false });
    expect(findTask("call bank", pools)).toMatchObject({ kind: "item", item: { title: "Call bank" } });
    expect(findTask("job", pools)).toMatchObject({ kind: "habit", exact: false });
    expect(findTask("barbre", pools)).toMatchObject({ kind: "past" });
    expect(findTask("dentist", pools)).toEqual({ kind: "new" });
    expect(findTask("smart new 17", { ...pools, day: [{ title: "smart X 17" }] })).toEqual({ kind: "new" });
  });
});

describe("times of day in words, and from–to (PLAN 265, part 2)", () => {
  const at10: LineCtx = { nowMin: 600, dayEnd: 23 * 60, weekday: 2, today: true };
  const at20: LineCtx = { ...at10, nowMin: 20 * 60 };
  const p = (t: string, c = at10) => { const r = parseLine(t, c); return [r.title, r.at, r.dur, r.dayOffset]; };
  it.each([
    ["deep work 11:00-12:00", ["deep work", 660, 60, null]],
    ["edit 11-12", ["edit", 660, 60, null]],
    ["edit from 2 to 4", ["edit", 840, 120, null]],
    ["gym 5-7pm", ["gym", 1020, 120, null]],
    ["call 11-1pm", ["call", 660, 120, null]],
    ["edit between 3 and 4:30", ["edit", 900, 90, null]],
    ["edit 9am - 11 tomorrow", ["edit", 540, 120, 1]],
    ["read chapter 11-12", ["read chapter 11-12", null, null, null]],
    ["3-4 sets of squats", ["3-4 sets of squats", null, null, null]],
    ["read before bed", ["read", 22 * 60 + 30, null, null]],
    ["walk after lunch", ["walk", 810, null, null]],
    ["gym this evening", ["gym", 1140, null, 0]],
    ["gym tomorrow morning", ["gym", 540, null, 1]],
    ["call mom tonight", ["call mom", 1200, null, 0]],
    ["call mom at 7 tonight", ["call mom", 1140, null, 0]],
    ["gym friday evening at 6", ["gym", 1080, null, 3]],
    ["Morning stack", ["Morning stack", null, null, null]],
    ["Evening routine 20 min", ["Evening routine", null, 20, null]],
  ])("%s", (t, want) => expect(p(t)).toEqual(want));
  it("late in the day", () => {
    expect(p("run in the morning", at20)).toEqual(["run", 540, null, 1]);
    expect(p("walk after lunch", at20)).toEqual(["walk", null, null, null]);
    expect(p("walk this evening", at20)).toEqual(["walk", 1200, null, 0]);
    expect(p("wake up 7:30", at20)).toEqual(["wake up", 450, null, 1]);
    expect(p("wake up at 7", at20)).toEqual(["wake up", 420, null, 1]);
  });
  it("getting up and going to bed are moments", () => {
    for (const t of ["Wake up", "go to bed", "bedtime", "alarm"]) expect(isMoment(t)).toBe(true);
    expect(isMoment("Bed frame")).toBe(false);
  });
});
