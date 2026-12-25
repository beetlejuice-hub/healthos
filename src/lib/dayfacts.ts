/**
 * Real logs → what the day score reads (PLAN 263). One day's plan, tracked time, check-ins, stack, steps, workouts and
 * slips, each with the minute it happened, so lib/daymark can score the day as it stood at any time. Pure.
 *
 * The day runs 04:00–04:00 (his: "start when i wake up, end when going to bed"): what's done at 00:30 still belongs to the
 * evening it's part of. Minutes count from that day's midnight, so 00:30 is 1470.
 */

import type { StepBucket } from "./band";
import type { DayFacts, MarkItem, Slip } from "./daymark";
import type { DayMark } from "./daymarks";
import { macrosOf } from "./nutrition";
import { smokeSaid, type SmokeBand } from "./smoke";
import type { TempoInterval, TempoItem } from "./tempoday";
import { addDays, HOUR, localDay, MIN, startOfDay, atMinute } from "./time";
import type { Entry, Workout } from "./types";

export const FACTS = {
  /** The day turns over here, not at midnight. */ nightEnds: 4 * 60,
  /** Points a cigarette answer costs. */ smoke: { "0": 0, "1-2": 2, "3-5": 3.5, "6+": 5 } as Record<SmokeBand, number>,
  /** A standard drink (14 g) costs about 1.2, at most 5 a day. */ alcoholPer: 12, alcoholMax: 5,
  /** Calories: nothing up to 10 % over, then a point per 10 % of the goal, at most 4. */ kcalSlack: 1.1, kcalMax: 4,
  /** Scrolling past what the plan gave it: a point per 15 min, at most 5. */ scrollPer: 15, scrollMax: 5,
  /** Two check-ins closer than this are one. */ checkinGap: 60,
} as const;

/** Lunch, breaks, seeing people, scrolling: on the plan, no points. */
const FREE_CAT = new Set(["rest", "slop", "social"]);
const FREE = /\b(lunch|dinner|breakfast|break|nap|sleep|free time|chill|relax)\b/i;
const SCROLL = /\b(scroll\w*|youtube|yt|tik ?tok|tt|phone|reels|instagram)\b/i;
const GYM = /\b(gym|workout|training|lift(ing)?)\b/i;
const MOVES = /\b(gym|workout|training|lift(ing)?|walk\w*|run(ning)?|cardio)\b/i;
const MORNING = /\bmorning\b/i;

export const isScroll = (i: Pick<TempoItem, "title" | "category">) => i.category === "slop" || (SCROLL.test(i.title) && i.category !== "work");
export const isFree = (i: Pick<TempoItem, "title" | "category" | "kind">) => i.kind !== "task" || FREE_CAT.has(i.category) || isScroll(i) || FREE.test(i.title);

export type FactsIn = {
  items: TempoItem[]; intervals: TempoInterval[]; entries: Entry[]; workouts: Workout[];
  /** Tempo is linked: without it the plan is left out rather than a zero. */ linked: boolean;
  /** The band's 5-minute step counts; null: no band. */ steps: StepBucket[] | null; stepGoal: number; kcalGoal: number;
  /** Sleep score by the day you woke up on. */ sleep: Map<string, number>;
  marks?: Record<string, DayMark>;
};

/** The day it is for him: before 04:00 it's still yesterday. */
export const scoreDay = (now: number) => localDay(now - FACTS.nightEnds * MIN);
/** Minutes from `day`'s midnight, by the clock: 25-hour days and past midnight included. */
export const minOf = (day: string, ms: number) => Math.round((ms - startOfDay(atMinute(day, 12 * 60))) / MIN);

/** The main thing of a day: the one he starred, else the longest work block that isn't free. Starred ones win even when free. */
export function mainOf(items: TempoItem[], mark?: DayMark): { item: TempoItem; starred: boolean } | null {
  const live = items.filter((i) => i.state !== "skipped" && !i.alongside);
  // by its title when the plan was written again (a re-plan gives the same task a new id)
  const same = (v: string) => v.trim().toLowerCase(), star = mark?.main && (live.find((i) => i.id === mark.main!.id) ?? live.find((i) => same(i.title) === same(mark.main!.title)));
  if (star) return { item: star, starred: true };
  const work = live.filter((i) => i.category === "work" && !isFree(i))
    .sort((a, b) => (b.planDur ?? b.dur) - (a.planDur ?? a.dur) || (a.start ?? 1e4) - (b.start ?? 1e4) || a.id.localeCompare(b.id));
  return work.length ? { item: work[0], starred: false } : null;
}

/** Planned times are the ones he set by hand: blocks pushed later because he started late don't make him "on plan". */
function markItem(i: TempoItem, day: string, ivs: TempoInterval[], nowMs: number, main: string | null, sick: boolean): MarkItem {
  const min = Math.max(0, i.planDur ?? i.dur), from0 = i.planStart ?? i.start, planEnd = from0 != null ? from0 + min : null, nowMin = minOf(day, nowMs);
  const own = ivs.filter((x) => x.itemId === i.id && x.kind === "work").map((x): [number, number] => [minOf(day, x.from), minOf(day, x.to ?? nowMs)]);
  const from = i.actualStart ? minOf(day, Date.parse(i.actualStart)) : NaN;
  const spans = own.length ? own : Number.isFinite(from) && (i.state === "running" || i.state === "done") ? [[from, i.actualEnd ? minOf(day, Date.parse(i.actualEnd)) : nowMin] as [number, number]] : [];
  const end = i.actualEnd ? minOf(day, Date.parse(i.actualEnd)) : NaN;
  // ticked with no time kept: when the plan had it ending, or now if that's still to come
  const doneAt = i.state !== "done" ? null : Math.max(0, Number.isFinite(end) ? end : Math.min(planEnd ?? 20 * 60, nowMin));
  return { id: i.id, title: i.title, min, planEnd, doneAt, spans, ...(i.id === main ? { main: true } : isFree(i) || (sick && MOVES.test(i.title)) ? { free: true } : {}) };
}

/** Everything one day's score reads, as known at `now`. */
export function dayFacts(day: string, x: FactsIn, now: number): DayFacts {
  const mark = x.marks?.[day], from = atMinute(day, FACTS.nightEnds), to = atMinute(addDays(day, 1), FACTS.nightEnds), today = day === scoreDay(now);
  const upto = Math.min(to, now + 1), m = (ms: number) => minOf(day, ms);
  const es = x.entries.filter((e) => e.at >= from && e.at < upto).sort((a, b) => a.at - b.at);
  const plan = x.items.filter((i) => i.day === day && i.state !== "skipped" && i.kind !== "buffer" && !i.alongside);
  const main = mainOf(plan, mark), sick = !!mark?.sick;
  const items = plan.map((i) => markItem(i, day, x.intervals, now, main?.item.id ?? null, sick));
  const dow = new Date(atMinute(day, 720)).getDay();

  // steps: the running total, for days the band sent any; a day without is unknown, never 0
  let steps: DayFacts["steps"] = null;
  if (x.steps) {
    let total = 0; const run: { at: number; total: number }[] = [];
    for (const [t, min, c] of x.steps.filter(([t]) => t >= from && t < upto).sort((a, b) => a[0] - b[0])) run.push({ at: m(t) + min, total: total += c });
    if (run.length) steps = run;
  }

  const gym = plan.find((i) => i.state === "done" && GYM.test(i.title));
  const w = x.workouts.filter((v) => v.startedAt >= from && v.startedAt < upto && v.endedAt != null).sort((a, b) => a.endedAt! - b.endedAt!)[0];
  const workouts = [w ? m(w.endedAt!) : null, gym ? items.find((i) => i.id === gym.id)!.doneAt ?? null : null].filter((v): v is number => v != null);

  const checkins: number[] = [];
  for (const e of es) if (e.kind === "feel" && (checkins.length === 0 || m(e.at) - checkins.at(-1)! >= FACTS.checkinGap)) checkins.push(m(e.at));

  const morning = plan.find((i) => i.state === "done" && MORNING.test(i.title));
  const pill = es.find((e) => e.kind === "supp" && e.status === "taken" && !e.guessed);
  const routine = [morning ? items.find((i) => i.id === morning.id)!.doneAt ?? null : null, pill ? m(pill.at) : null].filter((v): v is number => v != null);

  return {
    day, weekend: dow === 0 || dow === 6, off: !!mark?.off, sick,
    // an answer about yesterday, or a pill filled in later, isn't having opened the app that day
    opened: today || plan.some((i) => i.state === "done" || i.state === "running") || es.some((e) => !(e.kind === "answer" && e.key.startsWith("smoke:")) && !(e.kind === "supp" && e.guessed)),
    sleep: x.sleep.get(day) ?? null, items, steps, stepGoal: x.stepGoal,
    workoutAt: workouts.length ? Math.min(...workouts) : null, checkins, routineAt: routine.length ? Math.min(...routine) : null,
    slips: slipsOf(day, es, plan, items, x),
    ...(x.linked ? {} : { noPlan: true }), ...(main ? {} : { noMain: true }),
  };
}

/** Only what he logged himself: cigarettes he answered, drinks, calories on a day with food, scrolling past its time. */
function slipsOf(day: string, es: Entry[], plan: TempoItem[], items: MarkItem[], x: FactsIn): Slip[] {
  const out: Slip[] = [], m = (ms: number) => minOf(day, ms), n = (v: number) => Math.round(v).toLocaleString("en-GB");
  const smoke = smokeSaid(x.entries).get(day);
  if (smoke && FACTS.smoke[smoke] > 0) out.push({ at: 21 * 60, pts: FACTS.smoke[smoke], why: `${smoke.replace("-", "–")} cigarettes` });

  let left: number = FACTS.alcoholMax;
  for (const e of es) if (e.kind === "drink" && e.alcoholG > 0 && left > 0) { const pts = Math.min(left, e.alcoholG / FACTS.alcoholPer); left -= pts; out.push({ at: m(e.at), pts, why: e.name }); }

  let kcal = 0, last = 0, food = false;
  for (const e of es) { const k = macrosOf(e); if (k) { kcal += k.kcal; last = m(e.at); if (e.kind === "food") food = true; } }
  if (food && x.kcalGoal > 0 && kcal > x.kcalGoal * FACTS.kcalSlack) out.push({ at: last, pts: Math.min(FACTS.kcalMax, (kcal / x.kcalGoal - FACTS.kcalSlack) * 10), why: `${n(kcal - x.kcalGoal)} kcal over` });

  let over = 0, end = 0;
  for (const i of plan) if (isScroll(i)) {
    const it = items.find((k) => k.id === i.id)!, worked = (it.spans ?? []).reduce((a, [f, t]) => a + Math.max(0, t - f), 0);
    if (worked > it.min) { over += worked - it.min; end = Math.max(end, ...(it.spans ?? []).map((s) => s[1])); }
  }
  if (over >= FACTS.scrollPer) out.push({ at: end, pts: Math.min(FACTS.scrollMax, over / FACTS.scrollPer), why: `scrolling ${over} min over` });
  return out;
}

/** Sleep scores with the night he rated but the band didn't see filled in: 1–10 is 10–100. */
export function withRatings(scores: Map<string, number>, entries: Entry[]): Map<string, number> {
  const out = new Map(scores);
  for (const e of entries) if (e.kind === "sleep" && e.rating != null) { const d = localDay(e.at); if (!out.has(d)) out.set(d, e.rating * 10); }
  return out;
}

/** When he woke, from the band's last night; null: not known. */
export const wakeOf = (day: string, sleep: { end: number; nap?: boolean }[] | undefined): number | null => {
  const from = atMinute(day, 180), w = (sleep ?? []).filter((s) => !s.nap && s.end > from && s.end < from + 11 * HOUR).sort((a, b) => a.end - b.end).at(-1);
  return w ? minOf(day, w.end) : null;
};
