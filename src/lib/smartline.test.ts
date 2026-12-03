import { describe, expect, it } from "vitest";
import { findTask, parseLine, saysMore } from "./smartline";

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
