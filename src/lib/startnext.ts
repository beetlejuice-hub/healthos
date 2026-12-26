/**
 * Start next, and where you'd be by now (PLAN 244; owner, 2 Dec: "it should be easy for me to just open the app, start a
 * task … habits that i am missing a lot are going higher up the list (smart sorting, higher priority is recommended to
 * start first)" and "even if i just see that i am not hitting protein goal, or not hitting steps, or overeating a lot,
 * that will subconsciously make me drift more towards the set goal"). Pure.
 *
 * startNext: today's blocks that could be started now, best first, each with the reason it's there. The order:
 * 1 due or late now · 2 a habit he misses most (done ≤ a quarter of the last 14) · 3 high priority · 4 fits the free
 * time before the next fixed block · 5 the rest, timed ones by time, then no set time. A block whose time went by is
 * "missed" (it's in Behind you), not here.
 *
 * pace: a goal against the line of where you'd be by now, so a number reads as behind or over without doing the maths.
 */

import { nowCard, type NowCard } from "./blocks";
import { hm, type TempoItem } from "./tempoday";

export const START = { lateMin: 30, soonMin: 5, missShare: 0.25, missMinPlanned: 4 } as const;

export type Miss = { done: number; planned: number };
export type Pick = { item: TempoItem; tier: 1 | 2 | 3 | 4 | 5; why: string };

const real = (i: TempoItem) => i.kind === "task" && !i.alongside && i.state === "planned";

/** @param miss each habit's last-14-days count, by recurrence id. */
export function startNext(items: TempoItem[], nowMin: number, miss: Record<string, Miss> = {}): Pick[] {
  const live = items.filter(real);
  const timed = live.filter((i) => i.start != null).sort((a, b) => a.start! - b.start!);
  const fixed = timed.find((i) => i.start! > nowMin + START.soonMin);
  const gap = fixed ? fixed.start! - nowMin : null;
  const out: Pick[] = [];
  for (const i of live) {
    const s = i.start;
    if (s != null && s + i.dur <= nowMin && s + START.lateMin < nowMin) continue; // went by: missed, not startable
    const m = i.recurrenceId ? miss[i.recurrenceId] : undefined;
    const missed = !!m && m.planned >= START.missMinPlanned && m.done / m.planned <= START.missShare;
    const fits = gap != null && s == null && i.dur <= gap; // a timed block keeps its own slot
    let tier: Pick["tier"], why: string;
    if (s != null && s <= nowMin + START.soonMin && s + START.lateMin >= nowMin) {
      tier = 1; why = s >= nowMin - 2 ? "due now" : `${nowMin - s} min late`;
    } else if (missed) {
      tier = 2; why = `the one you skip most: done ${m!.done} of ${m!.planned}`;
    } else if (i.priority === 1) {
      tier = 3; why = "high priority";
    } else if (fits) {
      tier = 4; why = `fits before ${fixed!.title}`;
    } else {
      tier = 5; why = s != null ? `at ${hm(s)}` : "no set time";
    }
    if (tier !== 1 && fits && tier !== 4) why += ` · fits before ${fixed!.title}`;
    out.push({ item: i, tier, why });
  }
  const rate = (p: Pick) => { const m = p.item.recurrenceId ? miss[p.item.recurrenceId] : undefined; return m && m.planned ? m.done / m.planned : 1; };
  return out.sort((a, b) => a.tier - b.tier
    || (a.tier === 2 ? rate(a) - rate(b) : 0)
    // pushed up, a no-set-time block goes first (a timed one keeps its own slot later); else by time
    || (a.tier < 4 ? (a.item.start == null ? -1 : 0) - (b.item.start == null ? -1 : 0) : 0)
    || (a.item.start ?? 1e4) - (b.item.start ?? 1e4)
    || a.item.dur - b.item.dur);
}

export type PaceKind = "atLeast" | "atMost";
export type PaceState = "done" | "ok" | "behind" | "near" | "over";
export type Pace = { byNow: number; share: number; state: PaceState; gap: number };

/**
 * Where you'd be by now: the goal times the share of the waking day gone (or of `usual`, the share of the day's total
 * you usually have by the end of each hour, 24 numbers, when known). "atLeast" (protein, steps): behind under 90 % of the line.
 * "atMost" (calories, phone): over past the goal, near from 85 % of it.
 */
export function pace(kind: PaceKind, val: number, goal: number, nowMin: number, o: { wakeMin?: number; bedMin?: number; usual?: number[] } = {}): Pace {
  const wake = o.wakeMin ?? 7 * 60, bed = o.bedMin ?? 23 * 60;
  let share: number;
  if (o.usual?.length === 24) {
    const h = Math.floor(nowMin / 60), f = (nowMin % 60) / 60, a = o.usual[Math.max(0, h - 1)] ?? 0, b = o.usual[h];
    share = h === 0 ? b * f : a + (b - a) * f;
  } else share = (nowMin - wake) / Math.max(1, bed - wake);
  share = Math.min(1, Math.max(0, share));
  const byNow = Math.round(goal * share);
  if (kind === "atLeast") {
    if (val >= goal) return { byNow, share, state: "done", gap: 0 };
    return val >= byNow * 0.9 ? { byNow, share, state: "ok", gap: 0 } : { byNow, share, state: "behind", gap: byNow - val };
  }
  if (val > goal) return { byNow, share, state: "over", gap: val - goal };
  return val >= goal * 0.85 ? { byNow, share, state: "near", gap: goal - val } : { byNow, share, state: "ok", gap: 0 };
}

/** Each habit's last-14-days count (days before today, from Tempo's items): planned copies and done ones. */
export function missCounts(items: (TempoItem & { day?: string | null })[]): Record<string, Miss> {
  const out: Record<string, Miss> = {};
  for (const i of items) {
    if (!i.recurrenceId || i.kind === "buffer" || i.parentId) continue;
    const m = (out[i.recurrenceId] ??= { done: 0, planned: 0 });
    m.planned++;
    if (i.state === "done") m.done++;
  }
  return out;
}

/**
 * The morning card (owner: "at morning when i wake up and open the app i should see the morning routine ready to start"):
 * before noon, the first habit planned before 10:00 that isn't done or dropped — even if its time went by while you
 * slept. Not a long fixed block (a job), not a tiny one.
 */
export function morningOf(items: TempoItem[], nowMin: number): TempoItem | null {
  if (nowMin >= 12 * 60) return null;
  return items.filter((i) => i.recurrenceId && i.kind === "task" && i.state === "planned" && i.start != null && i.start < 10 * 60 && !i.locked && i.dur <= 90 && !i.alongside)
    .sort((a, b) => a.start! - b.start!)[0] ?? null;
}

/**
 * Where the morning routine goes (PLAN 250; owner, 3 Dec: "automatically put morning routine after i wake up"): the
 * morning habit (one called "morning…", else the morning card's) moves to when you woke — on the 5 minutes, not before
 * now — while it's still planned, within 3 hours of waking and before noon, and only when it's 5+ minutes off.
 */
export function morningPlace(items: TempoItem[], wakeMin: number | null, nowMin: number): { item: TempoItem; at: number } | null {
  if (wakeMin == null || wakeMin >= 12 * 60 || nowMin < wakeMin || nowMin - wakeMin > 3 * 60) return null;
  const named = items.find((i) => i.recurrenceId && i.state === "planned" && !i.actualStart && /\bmorning\b/i.test(i.title));
  const item = named ?? morningOf(items, nowMin);
  if (!item || item.actualStart) return null;
  const at = Math.ceil(Math.max(wakeMin, nowMin) / 5) * 5;
  return item.start != null && Math.abs(item.start - at) < 5 && !before(items, item, at).length ? null : { item, at };
}

/** What's planned before the routine and would go after it: not started, not fixed, not a buffer or an alongside. */
const before = (items: TempoItem[], item: TempoItem, at: number) => items
  .filter((i) => i.id !== item.id && i.state === "planned" && !i.actualStart && !i.locked && !i.alongside && i.kind !== "buffer" && i.start != null && i.start < at)
  .sort((a, b) => a.start! - b.start!);

/**
 * The morning routine first (owner, 5 Dec: "it should always be the first task and put all tasks after that … we need
 * the option to fix some tasks so fix time"): the routine at `at`, then what was planned before it, in its order, right
 * after it. Fixed ones stay where they are. `span` is the routine and those together, for the re-flow of the rest.
 */
export function morningFirst(items: TempoItem[], item: TempoItem, at: number): { moves: { id: string; start: number }[]; moved: string[]; span: number } {
  const early = before(items, item, at), moves = [{ id: item.id, start: at }];
  let cur = at + item.dur;
  for (const i of early) { moves.push({ id: i.id, start: cur }); cur += i.dur; }
  return { moves, moved: early.map((i) => i.id), span: cur - at };
}

/** Steps a day, until there's a setting for it. */
export const STEPS_GOAL = 9000;

export type OneThing = NowCard | { k: "open"; item: TempoItem }; // could start now: it has no time, or its time went by

/**
 * The one thing to do now, the same on Today and on Plan (PLAN 264: they named different ones). What's running, then the
 * main thing once its time has come (late, it still comes before the rest: one thing done is the day), then what the
 * clock says is due, then a main thing with no time (a gap is the moment for it), then the next by the clock, then
 * anything without a time. Hours after its slot went by, it lets go: at 19:20 what's due is dinner, not the morning's work.
 */
export function oneThing(items: TempoItem[], nowMin: number, mainId?: string | null): OneThing {
  const c = nowCard(items, nowMin);
  if (c.k === "running") return c;
  const main = items.find((i) => i.id === mainId && i.state === "planned");
  const gone = main?.start != null && nowMin >= main.start + main.dur + 180 && c.k === "due";
  if (main?.start != null && main.start <= nowMin && !gone) return nowMin < main.start + Math.max(main.dur, 15) ? { k: "due", item: main, late: nowMin - main.start } : { k: "open", item: main };
  if (c.k === "due") return c;
  if (main && main.start == null) return { k: "open", item: main };
  if (c.k === "next") return c;
  const any = startNext(items, nowMin)[0]?.item;
  return any ? { k: "open", item: any } : c;
}
