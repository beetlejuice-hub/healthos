import { describe, expect, it } from "vitest";
import type { TempoInterval, TempoItem } from "./tempoday";
import { actionsFor, breakMin, nextGap, onBreak, ordinal, runsOf, splitPartial, timerOf, workedMin } from "./tasklog";

const T = (hm: string) => new Date(`2026-12-02T${hm}:00`).getTime();
const iso = (hm: string) => new Date(T(hm)).toISOString();
const item = (id: string, extra: Partial<TempoItem> = {}): TempoItem => ({ id, title: "Thesis", category: "work", kind: "task", start: 540, dur: 90, state: "planned", ...extra });
const iv = (itemId: string, kind: "work" | "break", a: string, z: string | null): TempoInterval => ({ id: `${itemId}${a}`, itemId, kind, from: T(a), to: z ? T(z) : null });

describe("task tracking, Tempo's arithmetic", () => {
  const run = item("a", { state: "running", actualStart: iso("09:00"), planDur: 90 });
  const ivs = [iv("a", "work", "09:00", "09:40"), iv("a", "break", "09:40", "09:55"), iv("a", "work", "09:55", null)];
  it("worked = the work intervals; breaks don't count", () => {
    expect(workedMin(run, ivs, T("10:15"))).toBe(60);
    expect(breakMin(run, ivs, T("10:15"))).toBe(15);
    expect(workedMin(item("b", { actualStart: iso("08:00"), actualEnd: iso("08:25") }), [], T("10:00"))).toBe(25);
  });
  it("the timer: left of the length, over when past it", () => {
    expect(timerOf(run, ivs, T("10:15"))).toMatchObject({ left: 30, worked: 60, total: 90 });
    expect(timerOf(run, ivs, T("10:50"))!.left).toBe(-5);
    expect(timerOf(run, ivs, T("10:15"), true)).toBeNull();
  });
  it("on a break: the open break", () => {
    expect(onBreak(run, [iv("a", "work", "09:00", "09:40"), iv("a", "break", "09:40", null)])?.kind).toBe("break");
    expect(onBreak(run, ivs)).toBeNull();
  });
  it("Not finished (Partial): keeps what was worked, the rest against the plan; the estimate spent → a fresh 15–60", () => {
    expect(splitPartial({ planDur: 90, dur: 90 }, 40)).toEqual({ kept: 40, remainder: 50, fresh: false });
    expect(splitPartial({ planDur: 90, dur: 90 }, 88)).toEqual({ kept: 88, remainder: 60, fresh: true });
    expect(splitPartial({ planDur: 20, dur: 20 }, 19)).toEqual({ kept: 19, remainder: 20, fresh: true });
    expect(splitPartial({ dur: 120 }, 33)).toEqual({ kept: 33, remainder: 90, fresh: false });
  });
  it("runs: the first piece and the ones pointing at it, which run this is, total worked", () => {
    const a = item("a", { state: "done", actualStart: iso("09:00"), actualEnd: iso("09:40") });
    const b = item("b", { state: "done", parentId: "a", actualStart: iso("13:00"), actualEnd: iso("13:30") });
    const c = item("c", { state: "running", parentId: "a", actualStart: iso("16:00") });
    const r = runsOf(c, [a, b, c, item("other")], [], T("16:20"));
    expect(r.pieces.map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(r.nth).toBe(3); expect(r.total).toBe(90);
    expect([1, 2, 3, 4, 11, 12, 21].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "21st"]);
  });
  it("where the rest goes: the first gap that holds it", () => {
    const day = [item("x", { start: 600, dur: 60 }), item("y", { start: 700, dur: 30 }), item("z", { start: 760, dur: 120, state: "skipped" })];
    expect(nextGap(day, 30, 585)).toBe(660);
    expect(nextGap(day, 45, 585)).toBe(730);
    expect(nextGap(day, 60, 1400)).toBeNull();
  });
  it("what the sheet offers, by state", () => {
    expect(actionsFor("planned")).toContain("start");
    expect(actionsFor("running")).toEqual(expect.arrayContaining(["done", "partial", "break", "extend", "earlier", "unstart"]));
    expect(actionsFor("running", true)[0]).toBe("back");
    expect(actionsFor("done")).toEqual(expect.arrayContaining(["continue", "fix", "reopen"]));
    expect(actionsFor("skipped")).toContain("unskip");
  });
});
