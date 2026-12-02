import { describe, expect, it } from "vitest";
import { missedOf } from "./missed";
import type { TempoItem } from "./tempoday";

const b = (id: string, start: number | null, dur: number, extra: Partial<TempoItem> = {}): TempoItem => ({ id, title: id, category: "work", kind: "task", start, dur, state: "planned", ...extra });

describe("missed (PLAN 240 item 4)", () => {
  it("today: a block whose time fully passed without a start — latest first; not one still on, not a fixed one, not done", () => {
    const day = [b("early", 480, 30), b("call", 540, 30, { locked: true }), b("late", 600, 60), b("on", 650, 30), b("done", 500, 20, { state: "done" }), b("buf", 400, 10, { kind: "buffer" })];
    expect(missedOf(day, [], 665, "2026-12-02").map((x) => x.id)).toEqual(["late", "early"]);
  });
  it("earlier days' one-off leftovers follow, newest first; their habit copies don't", () => {
    const left = [b("mon", 600, 30, { day: "2026-11-30" }), b("tue", 540, 30, { day: "2026-12-01" }), b("gym", 420, 60, { day: "2026-12-01", recurrenceId: "h" })];
    expect(missedOf([], left, 600, "2026-12-02").map((x) => [x.id, x.from])).toEqual([["tue", "before"], ["mon", "before"]]);
  });
});
