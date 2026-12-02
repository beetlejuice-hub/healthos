import { describe, expect, it } from "vitest";
import { reflowAfter } from "./dayflow";
import type { TempoItem } from "./tempoday";

const b = (id: string, start: number | null, dur: number, extra: Partial<TempoItem> = {}): TempoItem => ({ id, title: id, category: "work", kind: "task", start, dur, state: "planned", ...extra });
const O = { day: "2026-12-02", nowMin: 610, dayStartMin: 420, planEndMin: 1380 };

describe("reflowAfter (PLAN 241: Tempo's re-flow, in HealthOS)", () => {
  it("Thesis 10:00–11:30 started at 10:10: Walk (right after) moves to 11:45, Lunch with room before it stays", () => {
    const day = [b("thesis", 600, 90), b("walk", 690, 20, { category: "health" }), b("lunch", 780, 40)];
    const r = reflowAfter(day, "thesis", 610, 90, O)!;
    // ends 11:40 now; 5 min of air → 11:45
    expect(r.moves).toEqual([{ id: "walk", start: 705 }]);
    expect(r.moved).toEqual([{ title: "walk", to: 705 }]);
    expect(r.unplace).toEqual([]);
  });
  it("a gap soaks it up: nothing moves", () => {
    expect(reflowAfter([b("a", 600, 60), b("c", 720, 30)], "a", 600, 75, O)).toBeNull();
  });
  it("a fixed block stays; what can't fit before it goes after it", () => {
    const day = [b("a", 600, 60), b("x", 660, 30), b("call", 690, 30, { locked: true }), b("y", 720, 30)];
    const r = reflowAfter(day, "a", 600, 90, O)!;
    expect(r.moves.find((m) => m.id === "call")).toBeUndefined();
    // x (30 min) can't sit before the call any more; it lands in the first free gap after
    expect(r.moves.find((m) => m.id === "x")!.start).toBeGreaterThanOrEqual(720);
  });
  it("nothing starts past the day's end (23:00): a block pushed there goes to No set time", () => {
    const day = [b("a", 1200, 60), b("read", 1320, 60)];
    const r = reflowAfter(day, "a", 1200, 200, { ...O, nowMin: 1200 })!; // a now ends 23:20 → read would start 23:25
    expect(r.unplace).toEqual(["read"]);
    expect(r.off).toEqual(["read"]);
  });
  it("finishing early never pulls the day up", () => {
    expect(reflowAfter([b("a", 600, 90), b("c", 690, 30)], "a", 600, 40, O)).toBeNull();
  });
  it("done and running blocks never move; one started from No set time pushes what it lands on", () => {
    const day = [b("done", 540, 30, { state: "done" }), b("new", null, 30), b("next", 620, 30)];
    const r = reflowAfter(day, "new", 610, 30, O)!;
    expect(r.moves).toEqual([{ id: "next", start: 645 }]);
  });
});
