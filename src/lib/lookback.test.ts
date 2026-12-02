import { describe, expect, it } from "vitest";
import { headline, hrs, lookBack } from "./lookback";
import type { TempoInterval, TempoItem } from "./tempoday";

const TODAY = "2026-12-02", NOW = new Date("2026-12-02T09:00:00").getTime();
const dayOf = (k: number) => { const d = new Date(`${TODAY}T12:00:00`); d.setDate(d.getDate() - k); return d.toISOString().slice(0, 10); };
const it_ = (id: string, day: string, start: number, dur: number, x: Partial<TempoItem> = {}): TempoItem & { day: string } =>
  ({ id, day, title: id.replace(/\d+$/, ""), category: "work", kind: "task", start, dur, state: "planned", ...x }) as TempoItem & { day: string };

/** 14 days: gym (habit) always done, work done in the week before but only every third day this week, reading never. */
function seed() {
  const items: TempoItem[] = [], ivs: TempoInterval[] = [];
  for (let k = 1; k <= 14; k++) {
    const d = dayOf(k);
    items.push(it_(`gym${k}`, d, 420, 60, { category: "health", recurrenceId: "rGym", state: "done" }));
    const work = it_(`work${k}`, d, 540, 120, k > 7 || k % 3 === 0 ? { state: "done" } : {});
    items.push(work);
    if (work.state === "done") ivs.push({ id: `iv${k}`, itemId: work.id, kind: "work", from: new Date(`${d}T09:00:00`).getTime(), to: new Date(`${d}T10:30:00`).getTime() });
    items.push(it_(`read${k}`, d, 1260, 30, { category: "education", recurrenceId: "rRead" }));
  }
  return { items, ivs };
}

describe("lookBack", () => {
  it("counts each day's plan against what got done, oldest first", () => {
    const { items, ivs } = seed(), lb = lookBack(items, ivs, TODAY, NOW);
    expect(lb.days).toHaveLength(14);
    expect(lb.days[13].day).toBe(dayOf(1));
    const tue = lb.days[13]; // k=1: gym only
    expect(tue.plannedMin).toBe(210);
    expect(tue.doneMin).toBe(60);
    expect(tue.blocks).toBe(3);
    expect(tue.doneBlocks).toBe(1);
  });
  it("splits real timed work from ticked routines, week against week", () => {
    const { items, ivs } = seed(), lb = lookBack(items, ivs, TODAY, NOW);
    expect(lb.week.timedWorkMin).toBe(2 * 90); // k=3 and k=6
    expect(lb.before.timedWorkMin).toBe(7 * 90);
    expect(lb.week.routines).toBe(7);
  });
  it("finds the leaking part of the day and the habits that never happen", () => {
    const { items, ivs } = seed(), lb = lookBack(items, ivs, TODAY, NOW);
    expect(lb.leak).toBe("Evening");
    expect(lb.never.map((n) => n.recId)).toEqual(["rRead"]);
    expect(lb.never[0].at).toBe(1260);
  });
  it("asks about a planned day with nothing logged, unless it was a rest day", () => {
    const { items, ivs } = seed();
    const blank = dayOf(2);
    for (const i of items as (TempoItem & { day: string })[]) if (i.day === blank) i.state = "planned";
    expect(lookBack(items, ivs, TODAY, NOW).unlogged).toEqual([blank]);
    const rested = lookBack(items, ivs, TODAY, NOW, [blank]);
    expect(rested.unlogged).toEqual([]);
    expect(rested.days.find((d) => d.day === blank)!.rest).toBe(true);
  });
  it("ignores buffers, breaks, and continuation pieces in the plan", () => {
    const d = dayOf(1);
    const items = [it_("a", d, 540, 60), it_("buf", d, 600, 15, { kind: "buffer" }), it_("a2", d, 700, 30, { parentId: "a" })];
    expect(lookBack(items, [], TODAY, NOW).days[13].plannedMin).toBe(60);
  });
});

describe("hrs and headline", () => {
  it("says hours the way he would", () => {
    expect(hrs(40)).toBe("40 min");
    expect(hrs(105)).toBe("1¾ h");
    expect(hrs(90)).toBe("1½ h");
    expect(hrs(660)).toBe("11 h");
  });
  it("puts the plan against the hours done", () => {
    expect(headline({ plannedMin: 600, doneMin: 120, timedWorkMin: 0, madeMin: 0, routines: 0 })).toEqual({ lead: "You planned", num: "5 h", tail: " for every hour you did." });
    expect(headline({ plannedMin: 100, doneMin: 100, timedWorkMin: 0, madeMin: 0, routines: 0 }).num).toBe("about");
    expect(headline({ plannedMin: 0, doneMin: 0, timedWorkMin: 0, madeMin: 0, routines: 0 }).num).toBeNull();
  });
});
