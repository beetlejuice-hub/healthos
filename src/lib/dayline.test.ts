import { describe, expect, it } from "vitest";
import { askOf, atMin, catOf, nextFree, contextOf, dayBlocks, doingChoices, openDoing, pendingCheck } from "./dayline";
import type { HrMinute } from "./band";
import type { TempoItem } from "./tempoday";
import type { Entry } from "./types";

const DAY = "2026-12-01", MIN = 60_000;
const t = (hm: string) => new Date(`${DAY}T${hm}:00`).getTime();
const iso = (hm: string) => new Date(t(hm)).toISOString();
const ti = (id: string, start: number | null, dur: number, extra: Partial<TempoItem> = {}): TempoItem => ({ id, title: id, category: "work", kind: "task", start, dur, state: "planned", ...extra });

describe("dayBlocks", () => {
  const tempo = [
    ti("gym", 420, 60, { state: "done", category: "health", actualStart: iso("07:02"), actualEnd: iso("07:58") }),
    ti("deep", 540, 120, { state: "running", actualStart: iso("09:05") }),
    ti("buf", 660, 15, { kind: "buffer" }),
    ti("lunch", 720, 45),
    ti("pod", 720, 45, { alongside: true }),
    ti("loose", null, 15),
  ];
  const entries: Entry[] = [
    { id: "d1", kind: "doing", at: t("08:05"), what: "Walk", cat: "health", end: t("08:25") },
    { id: "d2", kind: "doing", at: t("09:05"), what: "deep", tempoId: "deep" },
  ];
  const bs = dayBlocks(tempo, entries, DAY, t("10:00"));
  it("real times for blocks that ran, the slot for planned ones; no buffer, no alongside, no loose", () => {
    expect(bs.map((b) => b.id)).toEqual(["t:gym", "d:d1", "t:deep", "t:lunch"]);
    expect(bs[0]).toMatchObject({ from: t("07:02"), to: t("07:58"), state: "done" });
    expect(bs[2]).toMatchObject({ state: "running", to: null });
    expect(bs[3]).toMatchObject({ state: "plan", from: t("12:00"), to: t("12:45") });
  });
  it("a Now-doing entry that is a Tempo block isn't drawn twice; an unplanned one is", () => {
    expect(bs.filter((b) => b.title === "deep").length).toBe(1);
    expect(bs[1]).toMatchObject({ unplanned: true, from: t("08:05"), to: t("08:25"), state: "done" });
  });
  it("an open Now-doing runs until the next one", () => {
    const e: Entry[] = [{ id: "a", kind: "doing", at: t("13:00"), what: "Admin" }, { id: "b", kind: "doing", at: t("13:40"), what: "Walk" }];
    const b = dayBlocks([], e, DAY, t("14:00"));
    expect(b[0]).toMatchObject({ to: t("13:40"), state: "done" });
    expect(b[1]).toMatchObject({ to: null, state: "running" });
    expect(openDoing(e)?.id).toBe("b");
  });
});

describe("the check-in when a block ends", () => {
  const blocks = dayBlocks([ti("deep", 540, 125, { state: "done", actualStart: iso("09:00"), actualEnd: iso("11:05"), title: "Deep work" })], [], DAY, t("11:20"));
  it("asks about the newest block that just ended, about what it's for", () => {
    const p = pendingCheck(blocks, [], t("11:20"));
    expect(p?.block.title).toBe("Deep work"); expect(p?.ask).toBe("focus");
  });
  it("not when it's been answered, waved away, too long ago, or too short", () => {
    expect(pendingCheck(blocks, [{ id: "f", kind: "feel", at: t("11:08"), focus: 7 }], t("11:20"))).toBeNull();
    expect(pendingCheck(blocks, [], t("11:20"), ["t:deep"])).toBeNull();
    expect(pendingCheck(blocks, [], t("13:30"))).toBeNull();
    const short = dayBlocks([ti("x", 540, 10, { state: "done", actualStart: iso("11:00"), actualEnd: iso("11:08") })], [], DAY, t("11:20"));
    expect(pendingCheck(short, [], t("11:20"))).toBeNull();
  });
  it("asks the right thing", () => {
    expect(askOf({ title: "Gym · Push", cat: "health" })).toBe("energy");
    expect(askOf({ title: "Walk", cat: "rest" })).toBe("energy");
    expect(askOf({ title: "Thesis", cat: "work" })).toBe("focus");
    expect(askOf({ title: "Friends", cat: "social" })).toBe("mood");
  });
});

describe("contextOf", () => {
  const b = dayBlocks([ti("deep", 540, 120, { state: "done", actualStart: iso("09:00"), actualEnd: iso("11:00"), title: "Deep work" })], [], DAY, t("12:00"))[0];
  const hr: HrMinute[] = Array.from({ length: 200 }, (_, i) => [t("08:00") + i * MIN, i < 60 ? 90 : 66, 60, 70] as HrMinute);
  const entries: Entry[] = [
    { id: "c", kind: "drink", at: t("09:30"), name: "Coffee", ml: 200, caffeineMg: 95, alcoholG: 0, kcal: 5 },
    { id: "f", kind: "food", at: t("10:00"), name: "Bar", grams: 50, macros: { kcal: 200, p: 20, c: 20, f: 5 } },
    { id: "late", kind: "food", at: t("11:30"), name: "Lunch", grams: 300, macros: { kcal: 600, p: 30, c: 60, f: 20 } },
    { id: "feel", kind: "feel", at: t("11:10"), focus: 7, mood: 6 },
  ];
  it("heart rate inside it only, what was had in it, how he felt after", () => {
    const c = contextOf(b, hr, entries, t("12:00"));
    expect(c.bpm).toBe(66); expect(c.hrMin).toBe(120);
    expect(c.kcal).toBe(205); expect(c.caffeineMg).toBe(95);
    expect(c.feel).toEqual({ k: "focus", v: 7 });
  });
  it("phone minutes inside it, when the phone is tracked", () => {
    const phone = [{ app: "Instagram", from: t("10:10"), to: t("10:22") }, { app: "X", from: t("11:30"), to: t("11:40") }];
    expect(contextOf(b, hr, entries, t("12:00"), phone).phoneMin).toBe(12);
    expect(contextOf(b, hr, entries, t("12:00")).phoneMin).toBeNull();
  });
  it("no band, no number", () => {
    expect(contextOf(b, [], entries, t("12:00")).bpm).toBeNull();
  });
});

describe("doingChoices", () => {
  it("his own first, then the defaults, no repeats", () => {
    const e: Entry[] = [1, 2, 3].map((i) => ({ id: `x${i}`, kind: "doing", at: i, what: "Thesis", cat: "work" }));
    const c = doingChoices([...e, { id: "y", kind: "doing", at: 9, what: "walk", cat: "health" }]);
    expect(c[0].what).toBe("Thesis"); expect(c[1].what).toBe("walk");
    expect(c.filter((x) => x.what.toLowerCase() === "walk").length).toBe(1);
    expect(c.length).toBe(12);
  });
  it("atMin", () => { expect(atMin(DAY, 90)).toBe(t("01:30")); });
});

describe("planning helpers", () => {
  it("a category from the name", () => {
    expect(["Gym", "Walk the dog", "Emails", "Dinner with Anna", "Cook lunch", "Thesis ch. 4"].map(catOf)).toEqual(["health", "health", "admin", "social", "rest", "work"]);
  });
  it("the next free quarter hour", () => {
    const d0 = atMin(DAY, 0);
    const bs = dayBlocks([ti("a", 600, 60), ti("b", 660, 30)], [], DAY, t("09:50"));
    expect(nextFree(bs, d0, t("09:50"))).toBe(690);
    expect(nextFree([], d0, t("09:50"))).toBe(600);
  });
});
