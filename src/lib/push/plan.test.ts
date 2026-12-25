import { describe, expect, it } from "vitest";
import { plan, DEFAULT_NOTIFY, type Reminder } from "./plan";
import type { Entry, Supplement } from "../types";

const T = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m).getTime();
const stack: Supplement[] = [
  { id: "cre", name: "Creatine", dose: "5 g", slot: "morning", at: 8 * 60, active: true },
  { id: "lth", name: "L-theanine", dose: "200 mg", slot: "morning", slots: ["morning", "midday"], at: 8 * 60, active: true },
  { id: "mag", name: "Magnesium", dose: "400 mg", slot: "evening", at: 21 * 60 + 30, active: true },
];
const ctx = (now: number, entries: Entry[] = [], prefs = DEFAULT_NOTIFY, bedMinute = 23 * 60) => ({ now, entries, supplements: stack, bedMinute, prefs });
const at = (rs: Reminder[], d: number) => rs.filter((r) => new Date(r.at).getDate() === d).map((r) => `${String(new Date(r.at).getHours()).padStart(2, "0")}:${String(new Date(r.at).getMinutes()).padStart(2, "0")} ${r.title}`);

describe("reminder plan", () => {
  it("a day with nothing logged yet, seen at 07:00", () => {
    expect(plan(ctx(T(2, 7))).filter((r) => r.tag.includes("feel")).every((r) => r.url === "/now")).toBe(true); // opens the check-in on its own
    expect(at(plan(ctx(T(2, 7))), 2)).toEqual([
      "08:30 Morning stack",
      "09:30 Morning weigh-in",
      "13:00 How now? · Midday stack", // 13:00 and 13:30: one buzz, not two
      "17:30 How now?",
      "21:00 How was today?",
      "22:00 Evening stack · Wind down", // the wind-down at 22:30 (bed 23:00) joins the stack's buzz
    ]);
  });

  it("your week (item 12, 14 Nov): Sundays at 19:00, opening the story; not other days; switched off", () => {
    const quiet = { ...DEFAULT_NOTIFY, checkins: false, supps: false, weigh: false, winddown: false };
    const st = (rs: Reminder[]) => rs.filter((r) => r.tag === "story").map((r) => `${new Date(r.at).getDay()} ${new Date(r.at).getHours()}:${String(new Date(r.at).getMinutes()).padStart(2, "0")} ${r.url}`);
    expect(st(plan(ctx(T(3, 10), [], quiet)))).toEqual(["0 19:00 /#today/story"]); // Sat 3 Oct: Sunday the 4th is in the 48 h
    expect(st(plan(ctx(T(1, 10), [], quiet)))).toEqual([]);
    expect(st(plan(ctx(T(3, 10), [], { ...quiet, story: false })))).toEqual([]);
  });

  it("wind down (item 9, 14 Nov): 30 min before bed, with the caffeine left then; a bedtime after midnight; switched off", () => {
    const quiet = { ...DEFAULT_NOTIFY, checkins: false, supps: false, weigh: false };
    const wd = (rs: Reminder[]) => rs.filter((r) => r.tag === "winddown").map((r) => `${new Date(r.at).getDate()} ${String(new Date(r.at).getHours()).padStart(2, "0")}:${String(new Date(r.at).getMinutes()).padStart(2, "0")} ${r.body}`);
    const coffee: Entry[] = [{ id: "c", kind: "drink", at: T(2, 16), name: "Coffee", ml: 250, caffeineMg: 200, alcoholG: 0, kcal: 5 } as Entry];
    expect(wd(plan({ ...ctx(T(2, 17), coffee, quiet), halfLifeMin: 300 }))[0]).toMatch(/^2 22:30 Bed at 23:00: lights low, phone away\. About \d+0 mg of caffeine will still be in you then\.$/);
    expect(wd(plan(ctx(T(2, 17), [], quiet)))[0]).toBe("2 22:30 Bed at 23:00: lights low, phone away.");
    expect(wd(plan(ctx(T(2, 17), [], quiet, 30)))[0]).toBe("3 00:00 Bed at 00:30: lights low, phone away.");
    expect(wd(plan(ctx(T(2, 17), [], { ...quiet, winddown: false })))).toEqual([]);
  });

  it("rating at 12:50 cancels the 13:00 nudge; ticking theanine at midday drops it from the merge", () => {
    const es: Entry[] = [
      { id: "f", kind: "feel", at: T(2, 12, 50), mood: 7 },
      { id: "t", kind: "supp", at: T(2, 13, 5), suppId: "lth", status: "taken", slot: "midday" },
    ];
    const today = at(plan(ctx(T(2, 13, 6), es)), 2);
    expect(today.some((s) => s.includes("How now?") && s.startsWith("13:00"))).toBe(false);
    expect(today.some((s) => s.includes("Midday stack"))).toBe(false);
    expect(today[0]).toBe("17:30 How now?");
  });

  it("weighed already: no weigh-in today, but tomorrow's is planned", () => {
    const rs = plan(ctx(T(2, 9), [{ id: "w", kind: "weight", at: T(2, 7, 30), kg: 71.95 }]));
    expect(at(rs, 2).some((s) => s.includes("weigh-in"))).toBe(false);
    expect(at(rs, 3)).toContain("09:30 Morning weigh-in");
  });

  it("quiet hours: nothing before 08:00, nothing from 15 min before bedtime", () => {
    const rs = plan(ctx(T(2, 7), [], DEFAULT_NOTIFY, 21 * 60 + 10)); // bed 21:10
    expect(at(rs, 2).some((s) => s.startsWith("21:00") || s.startsWith("22:00"))).toBe(false);
    expect(rs.every((r) => new Date(r.at).getHours() >= 8)).toBe(true);
  });

  it("bedtime after midnight keeps the evening ones", () => {
    expect(at(plan(ctx(T(2, 7), [], DEFAULT_NOTIFY, 30)), 2)).toContain("22:00 Evening stack");
  });

  it("each kind can be switched off", () => {
    const rs = plan(ctx(T(2, 7), [], { checkins: false, supps: true, weigh: false }));
    expect(rs.every((r) => r.tag.startsWith("supp"))).toBe(true);
  });

  it("looks 48 h ahead, never into the past, at most 6 a day", () => {
    const now = T(2, 14), rs = plan(ctx(now));
    expect(rs.every((r) => r.at > now && r.at <= now + 48 * 3_600_000)).toBe(true);
    for (const d of [2, 3, 4]) expect(rs.filter((r) => new Date(r.at).getDate() === d).length).toBeLessThanOrEqual(6);
    expect(at(rs, 4).length).toBeGreaterThan(0);
  });
  it("the slump ping (PLAN 177): 14:45 when your energy dips 15:00–16:00 and it's on; off by default; not after a check-in in the hour before", () => {
    // 30 days of check-ins, energy 4 at 15:00–16:00 and 6–7 otherwise
    const es: Entry[] = [];
    for (let d = 1; d <= 26; d++) for (const [h, e] of [[9, 7], [11, 6], [15, 4], [15, 4], [18, 7], [20, 6]] as const) es.push({ id: `f${d}-${h}-${es.length}`, kind: "feel", at: T(d, h, 20), energy: e + (d % 3 === 0 ? 0.5 : 0) } as Entry);
    const off = plan(ctx(T(27, 7), es));
    expect(off.some((r) => r.tag.includes("slump"))).toBe(false);
    const on = plan(ctx(T(27, 7), es, { ...DEFAULT_NOTIFY, slump: true }));
    expect(at(on, 27)).toContain("14:45 Slump in 15 min");
    expect(on.find((r) => r.tag === "slump")!.body).toMatch(/^Your energy usually dips 15:00–16:00 \(4\.\d vs 6\.\d the rest of the day\)\.$/);
    const rated = plan(ctx(T(27, 7), [...es, { id: "now", kind: "feel", at: T(27, 14, 10), energy: 6 } as Entry], { ...DEFAULT_NOTIFY, slump: true }));
    expect(at(rated, 27)).not.toContain("14:45 Slump in 15 min");
    expect(at(rated, 28)).toContain("14:45 Slump in 15 min");
  });
  it("the stack at the meal (PLAN 261): a Tempo lunch today, food logged, and it opens the tick sheet", () => {
    const quiet = { ...DEFAULT_NOTIFY, checkins: false, weigh: false, winddown: false };
    const mid = (rs: Reminder[]) => rs.filter((r) => r.tag.includes("supp-midday") && new Date(r.at).getDate() === 2).map((r) => `${String(new Date(r.at).getHours()).padStart(2, "0")}:${String(new Date(r.at).getMinutes()).padStart(2, "0")} ${r.title} ${r.url}`);
    expect(mid(plan(ctx(T(2, 7), [], quiet)))).toEqual(["13:30 Midday stack /#supps/midday"]);
    const meals = { day: "2026-10-02", blocks: [{ title: "Lunch", start: 12 * 60 + 15, dur: 45, kind: "task" }] };
    expect(mid(plan({ ...ctx(T(2, 7), [], quiet), meals }))).toEqual(["12:25 Midday stack · Lunch now /#supps/midday"]);
    const ate: Entry[] = [{ id: "f", kind: "food", at: T(2, 11, 50), name: "Soup", grams: 300, macros: { kcal: 200, p: 8, c: 20, f: 6 } } as Entry];
    expect(mid(plan({ ...ctx(T(2, 11, 51), ate, quiet), meals }))).toEqual(["12:05 Midday stack · You just ate /#supps/midday"]);
    // ticked: no reminder at all
    const took: Entry[] = [...ate, { id: "t", kind: "supp", at: T(2, 12), suppId: "lth", status: "taken", slot: "midday" } as Entry];
    expect(mid(plan({ ...ctx(T(2, 12, 1), took, quiet), meals }))).toEqual([]);
  });
});
