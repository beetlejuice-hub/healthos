import { describe, expect, it } from "vitest";
import { draftOf, likeOf, sameName } from "./taskadd";

const tue10 = new Date("2026-12-01T10:00:00").getTime(); // a Tuesday, 10:00

describe("draftOf", () => {
  it("reads a name, a length and a time in any order", () => {
    expect(draftOf("gym 1h at 17:00", tue10)).toEqual({ title: "gym", day: "2026-12-01", at: 17 * 60, dur: 60 });
    expect(draftOf("17:00 gym for 90m", tue10)).toEqual({ title: "gym", day: "2026-12-01", at: 17 * 60, dur: 90 });
  });
  it("a name alone: no time, no length", () => {
    expect(draftOf("thesis", tue10)).toEqual({ title: "thesis", day: "2026-12-01", at: null, dur: null });
  });
  it("tomorrow and a weekday move the day", () => {
    expect(draftOf("call mum tmr 10am", tue10)).toMatchObject({ title: "call mum", day: "2026-12-02", at: 600 });
    expect(draftOf("haircut friday", tue10)).toMatchObject({ title: "haircut", day: "2026-12-04" });
  });
  it("07:30 with its 0 is as said; 7:30 past its time is the evening", () => {
    expect(draftOf("swim 07:30", tue10).at).toBe(450);
    expect(draftOf("swim 7:30", tue10).at).toBe(1170);
  });
  it("now is the next 5 minutes; midnight stays on the day", () => {
    expect(draftOf("walk now", tue10 + 2 * 60_000).at).toBe(605);
    expect(draftOf("read midnight", tue10).at).toBe(1435);
  });
});

describe("draftOf on another day's page", () => {
  const evening = new Date(2026, 11, 1, 19, 30).getTime();
  const there = (t: string) => draftOf(t, evening, undefined, false);
  it("8:00 is the morning, 3:00 the afternoon, whatever the clock says now", () => {
    expect(there("Client call 30m at 8:00")).toMatchObject({ title: "Client call", at: 480, dur: 30 });
    expect(there("gym at 3")).toMatchObject({ at: 900 });
    expect(there("call 10")).toMatchObject({ title: "call 10" });
  });
  it("today said there still means the next time it comes round", () => {
    expect(there("Client call today 8:00").at).toBe(1200);
  });
});

describe("likeOf", () => {
  const pool = [{ title: "Morning routine" }, { title: "Gym" }, { title: "Deep work" }, { title: "Gym legs" }, { title: "Groceries" }];
  it("same name first, then the ones it starts", () => {
    expect(likeOf(pool, "gym").map((x) => x.title)).toEqual(["Gym", "Gym legs"]);
  });
  it("a word inside the name counts", () => {
    expect(likeOf(pool, "work").map((x) => x.title)).toEqual(["Deep work"]);
  });
  it("a typo still finds it; one letter finds nothing", () => {
    expect(likeOf(pool, "groseries").map((x) => x.title)).toEqual(["Groceries"]);
    expect(likeOf(pool, "g")).toEqual([]);
  });
  it("sameName ignores case and punctuation", () => {
    expect(sameName("Deep work!", "deep work")).toBe(true);
    expect(sameName("Deep", "deep work")).toBe(false);
  });
});
