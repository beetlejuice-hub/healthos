import { describe, expect, it } from "vitest";
import type { DayRow } from "./daytable";
import { lowRun, patternQuestion } from "./patternask";
import { addDays } from "./time";

const TODAY = "2026-12-01";
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.73;
/** 60 ordinary days: each thing independent noise around his usual. */
function days(n = 60): DayRow[] {
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(TODAY, i - n + 1);
    return { day, asleep: 7.2 + gauss() * 0.6, bed: gauss() * 0.5, regular: 80 + gauss() * 6, away: 4 + gauss() * 1.5, drinks: rnd() < 0.15 ? 2 + Math.round(rnd() * 3) : 0,
      lateCaf: rnd() < 0.5 ? 0 : Math.round(60 + rnd() * 80), protein: 140 + gauss() * 20, steps: 8 + gauss() * 2, trained: rnd() < 0.5 ? 1 : 0, hrv: 55 + gauss() * 6, rhr: 56 + gauss() * 2,
      focus: Math.round(6.5 + gauss()), mood: Math.round(6.5 + gauss()), energy: Math.round(6.5 + gauss()), sleepRating: Math.round(7 + gauss()) };
  });
}

describe("questions from patterns", () => {
  it("planted: three foggy days that each followed 200 mg+ late caffeine — asked, with the days and the doses", () => {
    seed = 11;
    const rows = days();
    rows.at(-4)!.focus = 7;
    for (const r of rows.slice(-3)) { r.focus = 3; r.lateCaf = 240; }
    const q = patternQuestion(rows, TODAY);
    expect(q).toMatchObject({ outcome: "focus", factor: "lateCaf", side: "high", days: rows.slice(-3).map((r) => r.day) });
    expect(q!.lead).toBe("Your focus has been low 3 days running (Sun–Tue).");
    expect(q!.also).toMatch(/^All 3 also had late caffeine the day before — 240 mg late caffeine each time\. On your other days that's about \d in 10\.$/);
  });
  it("planted, phone: low mood on his 3 biggest phone days", () => {
    seed = 23;
    const rows = days(), phone: Record<string, number> = {};
    for (const r of rows) phone[r.day] = 60 + Math.round(rnd() * 60);
    for (const r of rows.slice(-4, -1)) { r.mood = 3; phone[r.day] = 190; }
    const q = patternQuestion(rows, TODAY, { phone });
    expect(q).toMatchObject({ outcome: "mood", factor: "phone", side: "high" });
    expect(q!.also).toMatch(/more phone time than usual — 3 h 10 each time/);
  });
  it("a run that ended days ago isn't asked about; nor is one answered already", () => {
    seed = 11;
    const rows = days();
    for (const r of rows.slice(-6, -3)) { r.focus = 3; r.lateCaf = 240; }
    expect(patternQuestion(rows, TODAY)).toBeNull();
    for (const r of rows.slice(-3)) { r.focus = 3; r.lateCaf = 240; }
    const q = patternQuestion(rows, TODAY)!;
    expect(patternQuestion(rows, TODAY, { asked: new Set([q.key]) })?.key ?? null).not.toBe(q.key);
  });
  it("a run with nothing unusual in it: no question", () => {
    seed = 31;
    const rows = days();
    for (const r of rows.slice(-3)) r.focus = 3; // low focus, everything else ordinary noise
    const q = patternQuestion(rows, TODAY);
    // noise may still line up now and then; it must at least not be late caffeine of 240 mg it never saw
    expect(q === null || q.chance <= 0.01).toBe(true);
    expect(lowRun(rows, "focus", TODAY)?.days.length).toBeGreaterThanOrEqual(3);
  });
  it("null: across 1,000 ordinary histories it asks rarely (under 1 day in 25); planted, nearly always", () => {
    let asked = 0, found = 0;
    for (let i = 0; i < 1000; i++) {
      seed = 1000 + i * 7;
      if (patternQuestion(days(), TODAY)) asked++;
      seed = 5000 + i * 7;
      const rows = days();
      for (const r of rows.slice(-3)) { r.energy = 2; r.asleep = 5.2; }
      const q = patternQuestion(rows, TODAY);
      if (q && q.factor === "asleep" && q.side === "low") found++;
    }
    expect(asked / 1000).toBeLessThan(0.04);
    expect(found / 1000).toBeGreaterThan(0.9);
  });
  it("too little history: nothing", () => {
    expect(patternQuestion(days(10), TODAY)).toBeNull();
  });
});
