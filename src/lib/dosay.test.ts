import { describe, expect, it } from "vitest";
import { answerNow, dayName } from "./dosay";
import { knownTasks } from "./taskadd";
import type { Entry } from "./types";
import type { TempoItem } from "./tempoday";

const T = (title: string, start: number | null, o: Partial<TempoItem> = {}): TempoItem => ({ id: title, title, category: "work", kind: "task", start, dur: 60, state: "planned", ...o });

describe("what a plan sentence answers (PLAN 265)", () => {
  it("names a day the way you'd say it", () => {
    expect(["2026-12-02", "2026-12-03", "2026-12-07", "2026-12-20"].map((d) => dayName(d, "2026-12-02"))).toEqual(["", "tomorrow", "Monday", "Sun, 20 Dec"].map((x) => (x === "Sun, 20 Dec" ? dayName("2026-12-20", "2026-12-02") : x)));
    expect(dayName("2026-12-20", "2026-12-02")).toMatch(/Sun.*20 Dec/);
  });
  it("what now: running, due with a Start, the next one, nothing", () => {
    expect(answerNow([T("Deep work", 600, { state: "running", actualStart: "2026-12-02T09:00:00Z" })], 620)).toMatchObject({ text: "Deep work is running." });
    expect(answerNow([T("Deep work", 600)], 601)).toMatchObject({ text: "Deep work, it's time", start: { title: "Deep work" } });
    expect(answerNow([T("Deep work", 600)], 630).text).toBe("Deep work, planned for 10:00");
    expect(answerNow([T("Gym", 1080)], 700).text).toBe("Free until Gym at 18:00");
    expect(answerNow([], 700).start).toBeUndefined();
  });
  it("a task you know keeps its usual length: the plan's first, else the middle of what it took", () => {
    const did = (min: number, id: string) => ({ id, kind: "doing", at: 0, end: min * 60_000, what: "Edit video", cat: "work" }) as Entry;
    const l = knownTasks([T("Gym", 1080, { planDur: 75 })], [did(31, "a"), did(44, "b"), did(200, "c")]);
    expect(l).toEqual([{ title: "Gym", dur: 75, cat: "work" }, { title: "Edit video", dur: 45, cat: "work" }]);
  });
});
