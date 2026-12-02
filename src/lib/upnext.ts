/**
 * What's next, at a glance (PLAN 237; owner, 2 Dec: "it should be super intuitive what task is coming next, what i should
 * work on … and better visible on day arch too"; canvas A, "next on the arch"). From the day's Tempo blocks and now:
 * the next planned block and how long until it, the free time before it, what fits that gap (a habit not done yet that
 * fits, or the block after next, started early), and the few after. Habits today: done or not, and this week's count.
 * Pure.
 */

import type { TempoItem } from "./tempoday";

export const UPNEXT = { minGap: 15, show: 3 } as const;

export type Fit = { item: TempoItem; why: "habit" | "early" };
export type UpNext = {
  next: (TempoItem & { inMin: number }) | null;
  /** Free minutes from now to the next block (nothing running or due). */
  gap: number | null;
  fit: Fit | null;
  /** The next few planned blocks with a time, from now on (the next one first). */
  coming: TempoItem[];
};

const real = (i: TempoItem) => i.kind !== "buffer" && !i.alongside;

export function upNext(items: TempoItem[], nowMin: number, busy: boolean): UpNext {
  const planned = items.filter((i) => real(i) && i.state === "planned" && i.start != null).sort((a, b) => a.start! - b.start!);
  const coming = planned.filter((i) => i.start! + i.dur > nowMin);
  const nextOne = planned.find((i) => i.start! >= nowMin) ?? null;
  const next = nextOne ? { ...nextOne, inMin: nextOne.start! - nowMin } : null;
  const gap = !busy && next ? next.inMin : null;
  let fit: Fit | null = null;
  if (gap != null && gap >= UPNEXT.minGap) {
    // a habit for today that isn't done: one with no time, or whose time went by, that fits before the next block
    const habit = items.filter((i) => real(i) && i.recurrenceId && i.state === "planned" && i.id !== next!.id && (i.start == null || i.start + i.dur <= nowMin) && i.dur <= gap)
      .sort((a, b) => a.dur - b.dur)[0];
    // else the block after next, started early (work that can start any time)
    const after = planned.find((i) => i.start! > next!.start! && !i.recurrenceId && i.category !== "rest" && i.category !== "social");
    fit = habit ? { item: habit, why: "habit" } : after ? { item: after, why: "early" } : null;
  }
  return { next, gap, fit, coming: coming.filter((i) => !(busy && i.start! <= nowMin)).slice(0, UPNEXT.show) };
}

/** Today's habits (Tempo blocks that are copies of one), with whether each is done and how often this week. */
export function habitsToday(items: TempoItem[], doneDays: Record<string, string[]>, today: string): { item: TempoItem; done: boolean; week: number; streak: number }[] {
  return items.filter((i) => i.recurrenceId && i.kind !== "buffer").sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999)).map((item) => {
    const days = new Set(doneDays[item.recurrenceId!] ?? []), done = item.state === "done";
    if (done) days.add(today);
    // days running, ending today (or yesterday while today's isn't done yet)
    let streak = 0;
    for (let k = done ? 0 : 1; k < 8; k++) { const d = shift(today, -k); if (days.has(d)) streak++; else break; }
    return { item, done, week: days.size, streak };
  });
}
const shift = (day: string, n: number) => { const [y, m, d] = day.split("-").map(Number); const t = new Date(y, m - 1, d + n, 12); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
