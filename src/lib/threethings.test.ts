import { describe, expect, it } from "vitest";
import { rng } from "./bench";
import { dayFacts, type FactsIn } from "./dayfacts";
import { firstSpot, notSure, shuffleP, thingDays, threeThings, weekRows, workWeek, type ThingDay } from "./threethings";
import { addDays, atMinute } from "./time";
import type { TempoItem } from "./tempoday";

const T = "2026-12-16", GOAL = 160;
const wkend = (d: string) => [0, 6].includes(new Date(`${d}T12:00:00`).getDay());
/** 14 plain days and today: opened, scored 60, nothing else known. */
const days = (f: (k: number, day: string) => Partial<ThingDay> = () => ({}), n = 14): ThingDay[] => Array.from({ length: n + 1 }, (_, k) => {
  const day = addDays(T, k - n);
  return { day, weekend: wkend(day), easy: false, opened: true, score: 60, rest: 50, asleepAt: null, workPlan: null, workAt: null, workMin: 0, main: null, protein: null, steps: null, stepGoal: 9000, moved: false, checkins: 0, ...f(k, day) };
});

describe("what goes well", () => {
  it("counts nights before midnight, tonight's own included", () => {
    const t = threeThings(days((k) => ({ asleepAt: k >= 10 ? -20 : 40 })), GOAL); // the last five of seven
    expect(t.good).toMatchObject({ id: "night", title: "Asleep before midnight, 5 of 7" });
    expect(t.good!.why!.days).toHaveLength(14);
  });
  it("work on time beats a night just as steady", () => {
    expect(threeThings(days(() => ({ asleepAt: -20, workPlan: 540, workAt: 555 })), GOAL).good!.id).toBe("start");
  });
  it("nothing often enough: the week's best day", () => {
    const t = threeThings(days((k) => ({ score: k === 12 ? 81 : 50, checkins: 0 })), GOAL);
    expect(t.good).toMatchObject({ id: "best", text: "The week's average is 54." }); expect(t.good!.title).toBe("Monday was your best day, 81");
  });
  it("three nights aren't enough to call", () => { expect(threeThings(days((k) => ({ asleepAt: k >= 12 ? -20 : null, score: null })), GOAL).good).toBeNull(); });
});

describe("what to change", () => {
  it("work that starts late, with the time it's planned for", () => {
    const t = threeThings(days(() => ({ workPlan: 495, workAt: 680 })), GOAL);
    expect(t.change).toMatchObject({ id: "start", title: "Work starts at 11:20", text: "You plan it for 08:15. On time 0 of 7 days." });
  });
  it("work that never starts says so, not a start time made of the few that did", () => {
    expect(threeThings(days((k) => ({ workPlan: 540, workAt: k === 12 ? 700 : null })), GOAL).change).toMatchObject({ title: "Planned work didn't start, 6 of 7 days" });
  });
  it("sick days, days off and days not opened aren't held against him", () => {
    expect(threeThings(days((k) => ({ workPlan: 540, workAt: null, ...(k % 2 ? { easy: true } : { opened: false }) })), GOAL).change).toBeNull();
  });
  it("protein counts only the days with food logged", () => {
    const t = threeThings(days((k) => ({ protein: k % 2 ? 100 : null })), GOAL);
    expect(t.change).toMatchObject({ id: "protein", title: "Protein is 100 g a day" }); expect(t.change!.text).toMatch(/0 of the 4 days|0 of the 3 days/);
  });
  it("no check-in is never something to change", () => { expect(threeThings(days(), GOAL).change).toBeNull(); });
  it("the same habit is never both", () => {
    const { r } = rng(4);
    for (let i = 0; i < 200; i++) { const t = threeThings(days(() => ({ workPlan: 540, workAt: 500 + r() * 200, asleepAt: r() * 200 - 100, protein: 100 + r() * 90 })), GOAL); if (t.good && t.change) expect(t.good.id).not.toBe(t.change.id); }
  });
  it("a short bedtime reads as a clock time past midnight", () => { expect(threeThings(days(() => ({ asleepAt: 75 })), GOAL).change!.title).toBe("Asleep around 01:15"); });
});

describe("what it does for the score", () => {
  it("a planted gap is found, and said in points", () => {
    const { r } = rng(7), t = threeThings(days((k) => ({ workPlan: 540, workAt: k > 6 ? 700 : 545, score: (k > 6 ? 50 : 64) + r() * 3 })), GOAL);
    expect(t.change!.id).toBe("start"); expect(t.change!.text).toMatch(/Days it starts on time score 1[2-6] higher\./);
  });
  it("no gap is planted, none is claimed in more than 1 of 10 fortnights", () => {
    const { r } = rng(11); let said = 0;
    for (let i = 0; i < 300; i++) { const t = threeThings(days(() => ({ workPlan: 540, workAt: r() < 0.5 ? 700 : 545, asleepAt: r() < 0.5 ? 30 : -30, protein: r() < 0.5 ? 100 : 170, score: 60 + r() * 20, rest: 50 + r() * 20 })), GOAL); if (/higher/.test(`${t.good?.text}${t.change?.text}`)) said++; }
    expect(said).toBeLessThan(30);
  });
  it("weekends can't make the gap: late and low there says nothing about weekdays", () => {
    const t = threeThings(days((k, d) => ({ workPlan: 540, workAt: wkend(d) || k === 9 ? 700 : 545, score: wkend(d) ? 30 : 60 })), GOAL);
    expect(t.good!.text).not.toMatch(/higher/);
  });
  it("a night isn't credited for its own sleep points", () => {
    const t = threeThings(days((k) => ({ asleepAt: k % 2 ? -30 : 60, score: k % 2 ? 70 : 55, rest: 50 })), GOAL);
    expect(`${t.good?.text}${t.change?.text}`).not.toMatch(/higher/);
  });
  it("the main thing and moving are part of the score, so they're never compared with it", () => {
    const t = threeThings(days((k) => ({ main: k > 9, score: k > 9 ? 90 : 40 })), GOAL);
    expect(`${t.good?.text}${t.change?.text}`).not.toMatch(/higher/);
  });
  it("shuffleP is exact: 4 against 4, fully apart, is 2 in 70", () => { expect(shuffleP([5, 6, 7, 8], [1, 2, 3, 4])).toBeCloseTo(2 / 70); expect(shuffleP([1, 1], [1, 1])).toBe(1); });
});

describe("the days it's read from", () => {
  const at = (min: number, day: string) => atMinute(day, 0) + min * 60_000, D = "2026-12-15";
  const it0 = (id: string, category: string, start: number, o: Partial<TempoItem> = {}): TempoItem => ({ id, title: id, category, kind: "task", start, dur: 60, state: "planned", day: D, ...o });
  const facts = (items: TempoItem[]) => { const x: FactsIn = { items, intervals: [], entries: [], workouts: [], linked: true, steps: null, stepGoal: 9000, kcalGoal: 2400, sleep: new Map() }; return dayFacts(D, x, at(600, T)); };
  it("first planned work against the first that began; routines and lunch don't count as work", () => {
    const items = [it0("shower", "health", 480, { state: "done", actualStart: new Date(at(480, D)).toISOString() }), it0("a", "work", 540, { state: "done", planStart: 510, actualStart: new Date(at(600, D)).toISOString() }), it0("b", "work", 700)];
    const [d] = thingDays([facts(items)], { items, intervals: [{ itemId: "a", kind: "work", from: at(605, D), to: at(650, D) }] as never, onset: new Map([[D, at(-25, D)]]), protein: new Map([[D, 90]]) });
    expect(d).toMatchObject({ workPlan: 510, workAt: 605, workMin: 45, asleepAt: -25, protein: 90 });
  });
  it("no plan: nothing about starting work", () => { const [d] = thingDays([facts([])], { items: [], intervals: [], onset: new Map(), protein: new Map() }); expect(d).toMatchObject({ workPlan: null, workAt: null, main: null, asleepAt: null }); });
});

describe("work a day", () => {
  it("up on the week before, over the days he opened the app", () => { expect(workWeek(days((k) => ({ workMin: k < 7 ? 60 : 130, opened: k !== 12 })))).toMatchObject({ perDay: 130, way: "up" }); });
  it("never worked on the plan: no line at all", () => { expect(workWeek(days())).toBeNull(); });
});

describe("the third card", () => {
  const st = { key: "k", word: "early", thing: "Walks", outcome: "focus", need: 4, side: "with", sideWords: "walk days", nOn: 6, nOff: 9, meanOn: 6.94, meanOff: 6.2 } as const;
  it("says which way so far, and what would settle it", () => { expect(notSure(st, [])).toEqual({ title: "Walks and focus", text: "So far your focus is higher with it, 6.9 against 6.2. About 4 more walk days would settle it." }); });
  it("nothing near an answer: the question nearest to one, else nothing", () => {
    expect(notSure(null, [{ id: "w", area: "body", question: "Where is your weight heading?", progress: 0.4, missing: "3 of 6 weigh-ins" }])).toEqual({ title: "Where is your weight heading?", text: "3 of 6 weigh-ins." });
    expect(notSure(null, [])).toBeNull();
  });
});

describe("the short lines", () => {
  const none = { asleep: null, mood: null, work: null, protein: {}, goalP: GOAL, sessions: [], today: T };
  it("nothing logged: every line says so, none is a zero", () => {
    expect(weekRows(none).map((r) => `${r.name}: ${r.words}`)).toEqual(["Sleep: no nights yet", "Work: nothing tracked yet", "Food: nothing logged this week", "Training: none this week", "Mood: no check-ins this week"]);
    expect(weekRows(none).every((r) => r.tone === "none")).toBe(true);
  });
  it("protein low names the days, over logged days only", () => {
    const p = Object.fromEntries([1, 2, 3, 4, 5, 6].map((k) => [addDays(T, -k), k === 2 ? 170 : 90]));
    expect(weekRows({ ...none, protein: p })[2]).toMatchObject({ words: "protein low, 5 days", tone: "warn" });
    expect(weekRows({ ...none, protein: { [addDays(T, -1)]: 90 } })[2]).toMatchObject({ words: "1 day logged", tone: "none" });
  });
  it("sessions are the last seven days", () => { expect(weekRows({ ...none, sessions: [addDays(T, -1), addDays(T, -6), addDays(T, -9)] })[3]).toMatchObject({ words: "2 sessions" }); });
});

describe("put it first", () => {
  const b = (id: string, start: number | null, o: Partial<TempoItem> = {}): TempoItem => ({ id, title: id, category: "work", kind: "task", start, dur: 60, state: "planned", day: T, ...o });
  it("takes the first work block's time, past routines and what's fixed", () => {
    expect(firstSpot([b("shower", 440, { category: "health" }), b("call", 480, { locked: true }), b("mail", 540), b("main", 700)], "main")).toBe(540);
  });
  it("already first, or fixed: nothing to move", () => {
    expect(firstSpot([b("main", 540), b("mail", 700)], "main")).toBeNull(); expect(firstSpot([b("mail", 540), b("main", 700, { locked: true })], "main")).toBeNull();
  });
});
