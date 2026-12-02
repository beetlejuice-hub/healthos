import { describe, expect, it } from "vitest";
import type { TempoItem } from "./tempoday";
import { habitsToday, upNext } from "./upnext";

const it_ = (id: string, start: number | null, dur: number, extra: Partial<TempoItem> = {}): TempoItem => ({ id, title: id, category: "work", kind: "task", start, dur, state: "planned", ...extra });
const H = (h: number, m = 0) => h * 60 + m;

describe("what's next", () => {
  const day = [it_("gym", H(7), 55, { state: "done", category: "health" }), it_("lunch", H(12), 45, { category: "rest" }), it_("thesis", H(13, 30), 120),
    it_("walk", H(19), 30, { recurrenceId: "r1", category: "health" }), it_("stretch", null, 15, { recurrenceId: "r2", category: "health" }), it_("buf", H(16), 30, { kind: "buffer" })];
  it("the next block, the free time before it, and a habit not done yet that fits", () => {
    const u = upNext(day, H(11, 5), false);
    expect(u.next?.id).toBe("lunch"); expect(u.next?.inMin).toBe(55); expect(u.gap).toBe(55);
    expect(u.fit).toMatchObject({ item: { id: "stretch" }, why: "habit" });
    expect(u.coming.map((i) => i.id)).toEqual(["lunch", "thesis", "walk"]);
  });
  it("no habit that fits: the work block after next, started early", () => {
    const u = upNext(day.filter((i) => i.id !== "stretch"), H(11, 5), false);
    expect(u.fit).toMatchObject({ item: { id: "thesis" }, why: "early" });
  });
  it("too little time, or something running: nothing to fit in", () => {
    expect(upNext(day, H(11, 50), false).fit).toBeNull();
    const busy = upNext(day, H(11, 5), true);
    expect(busy.gap).toBeNull(); expect(busy.fit).toBeNull(); expect(busy.next?.id).toBe("lunch");
  });
  it("late in the day: nothing next", () => {
    expect(upNext(day, H(23), false)).toMatchObject({ next: null, gap: null, fit: null, coming: [] });
  });
});

describe("habits today", () => {
  it("done or not, how often this week, days running", () => {
    const items = [it_("walk", H(19), 30, { recurrenceId: "r1" }), it_("stretch", H(7, 30), 15, { recurrenceId: "r2", state: "done" }), it_("lunch", H(12), 45)];
    const h = habitsToday(items, { r1: ["2026-11-28", "2026-11-30", "2026-12-01"], r2: ["2026-11-29", "2026-11-30", "2026-12-01"] }, "2026-12-02");
    expect(h.map((x) => [x.item.id, x.done, x.week, x.streak])).toEqual([["stretch", true, 4, 4], ["walk", false, 3, 2]]);
  });
});
