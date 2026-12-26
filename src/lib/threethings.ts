/**
 * Insights' first screen (PLAN 265, part 3b; owner, 25 Dec: "doesnt look at insights that often, theres a lot of everything
 * there maybe we can simplify it", then picked "Insights 1, three things first"). One thing going well, one to change, one
 * the app isn't sure of yet, then five short lines. Everything else is a page behind it. Pure.
 *
 * What goes well or doesn't is a plain count of the last 7 days ("5 of 7"), so it needs no statistics. What it does for the
 * score is only said when it holds: weekdays against weekdays (weekends are lighter by design), at least 4 days on each
 * side, and a gap shuffling the days would rarely make (an exact permutation test, the bar shared by the habits compared).
 * Things the score is made of (the main thing, moving) are never "compared" with it: they'd win by definition. For the
 * same reason a night is compared with the score without its own sleep points.
 */

import { markAt, type DayFacts } from "./daymark";
import { isFree, minOf } from "./dayfacts";
import type { Checking } from "./findings";
import type { Settle } from "./settle";
import { isUnplanned } from "./tasklog";
import { hm, type TempoInterval, type TempoItem } from "./tempoday";
import { addDays, atMinute } from "./time";
import type { Trend } from "./trends";

export const THREE = { week: 7, minGood: 4, minBad: 3, good: 0.6, bad: 0.45, late: 30, each: 4, alpha: 0.1, worth: 5, protein: 0.9 } as const;

export type ThingDay = {
  day: string; weekend: boolean; /** Nothing's asked of a sick day or a day off. */ easy: boolean; opened: boolean;
  score: number | null; /** The score without last night's sleep in it. */ rest: number | null;
  /** When he fell asleep, minutes from this day's 00:00: below 0 is before midnight. */ asleepAt: number | null;
  /** First planned work of the day, and when work really began. */ workPlan: number | null; workAt: number | null; workMin: number;
  /** null: no main thing that day. */ main: boolean | null;
  /** null: no food logged. */ protein: number | null; steps: number | null; stepGoal: number; moved: boolean; checkins: number;
};

const sum = (v: number[]) => v.reduce((a, b) => a + b, 0), mean = (v: number[]) => sum(v) / v.length;
const mid = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** The scored days (lib/dayfacts) with the few things this page asks of each, oldest first. The last one is today: only its night counts. */
export function thingDays(facts: DayFacts[], x: { items: TempoItem[]; intervals: TempoInterval[]; onset: Map<string, number>; protein: Map<string, number> }): ThingDay[] {
  const ivs = new Map<string, TempoInterval[]>();
  for (const v of x.intervals) if (v.kind === "work") ivs.set(v.itemId, [...(ivs.get(v.itemId) ?? []), v]);
  return facts.map((f) => {
    const work = x.items.filter((i) => i.day === f.day && i.category === "work" && !i.alongside && !isFree(i));
    const plans = work.filter((i) => !isUnplanned(i)).map((i) => i.planStart ?? i.start).filter((v): v is number => v != null);
    const began = work.filter((i) => i.state === "done" || i.state === "running").flatMap((i) => {
      const own = (ivs.get(i.id) ?? []).map((v) => minOf(f.day, v.from)), a = i.actualStart ? minOf(f.day, Date.parse(i.actualStart)) : NaN;
      return own.length ? own : Number.isFinite(a) ? [a] : [];
    });
    const mins = sum(work.map((i) => { const own = (ivs.get(i.id) ?? []).filter((v) => v.to != null); return own.length ? sum(own.map((v) => (v.to! - v.from) / 60_000)) : i.state === "done" ? i.dur : 0; }));
    const m = markAt(f), night = m?.parts.find((p) => p.id === "start")?.got ?? 0, main = f.items.find((i) => i.main), on = x.onset.get(f.day);
    return {
      day: f.day, weekend: !!f.weekend, easy: !!(f.sick || f.off), opened: f.opened, score: m?.raw ?? null, rest: m ? m.raw - night : null,
      asleepAt: on != null ? Math.round((on - atMinute(f.day, 0)) / 60_000) : null,
      workPlan: plans.length ? Math.min(...plans) : null, workAt: began.length ? Math.min(...began) : null, workMin: mins,
      main: main ? main.doneAt != null : null, protein: x.protein.get(f.day) ?? null,
      steps: f.steps?.at(-1)?.total ?? null, stepGoal: f.stepGoal, moved: f.workoutAt != null, checkins: f.checkins.length,
    };
  });
}

export type HabitId = "start" | "main" | "night" | "protein" | "move" | "checkins";
type Habit = {
  id: HabitId; /** How much it matters to him: work first, body second. */ weight: number;
  /** Did it that day; null: that day can't say. */ ok: (d: ThingDay) => boolean | null;
  /** What it's held against, when that's fair. */ against?: (d: ThingDay) => number | null;
  /** Never "Change this": not logging isn't bad. */ goodOnly?: boolean;
  /** In "Why": what a lit day is, and an unlit one. */ yes: string; no: string;
};
const habits = (goalP: number): Habit[] => [
  // planned, opened the app and never started is late too, however late
  { id: "start", weight: 4, yes: "on time", no: "late", against: (d) => d.score, ok: (d) => (d.easy || !d.opened || d.workPlan == null ? null : d.workAt != null && d.workAt <= d.workPlan + THREE.late) },
  { id: "main", weight: 3, yes: "done", no: "not done", ok: (d) => (d.easy || !d.opened ? null : d.main) },
  { id: "night", weight: 2, yes: "before midnight", no: "later", against: (d) => d.rest, ok: (d) => (d.asleepAt == null ? null : d.asleepAt < 0) },
  { id: "protein", weight: 2, yes: "on target", no: "under", against: (d) => d.score, ok: (d) => (d.protein == null || goalP <= 0 ? null : d.protein >= goalP * THREE.protein) },
  { id: "move", weight: 1.5, yes: "moved enough", no: "moved less", ok: (d) => (d.easy ? null : d.moved ? true : d.steps == null || d.stepGoal <= 0 ? null : d.steps >= d.stepGoal) },
  { id: "checkins", weight: 0.5, yes: "checked in", no: "no check-in", goodOnly: true, ok: (d) => (d.opened ? d.checkins > 0 : null) },
];

/** The chance that shuffling the days gives a gap this big either way: every way of dealing them out, so it's exact. */
export function shuffleP(a: number[], b: number[]): number {
  const all = [...a, ...b], total = sum(all), n = a.length, m = b.length, seen = Math.abs(mean(a) - mean(b)) - 1e-9;
  let hit = 0, of = 0;
  const go = (from: number, left: number, s: number) => {
    if (!left) { of++; if (Math.abs(s / n - (total - s) / m) >= seen) hit++; return; }
    for (let i = from; i <= all.length - left; i++) go(i + 1, left - 1, s + all[i]);
  };
  go(0, n, 0);
  return hit / of;
}

export type Compared = { yes: number; no: number; nYes: number; nNo: number; by: number; /** Too big a gap to be the luck of the days. */ holds: boolean };
function compare(days: ThingDay[], h: Habit, of: number): Compared | null {
  if (!h.against) return null;
  const v = days.filter((d) => !d.weekend && !d.easy).map((d) => [h.ok(d), h.against!(d)] as const).filter((x): x is readonly [boolean, number] => x[0] != null && x[1] != null);
  const a = v.filter((x) => x[0]).map((x) => x[1]), b = v.filter((x) => !x[0]).map((x) => x[1]);
  if (!a.length || !b.length) return null;
  const by = Math.round(mean(a) - mean(b));
  return { yes: Math.round(mean(a)), no: Math.round(mean(b)), nYes: a.length, nNo: b.length, by, holds: a.length >= THREE.each && b.length >= THREE.each && Math.abs(by) >= THREE.worth && shuffleP(a, b) <= THREE.alpha / of };
}

export type WhyDay = { day: string; score: number | null; ok: boolean | null };
export type Thing = { id: HabitId | "best"; /** The week's best day. */ day?: string; title: string; text: string; why?: { days: WhyDay[]; yes: string; no: string; cmp: Compared | null; /** The night's points are left out of the comparison. */ bare: boolean } };
export type Things = { good: Thing | null; change: Thing | null };

const f0 = (v: number) => Math.round(v).toLocaleString("en-GB");
const wday = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long" });

/** One thing going well and one to change, from the last 7 days (the 7 before them for "up from"). `days`: thingDays, today last. */
export function threeThings(days: ThingDay[], goalP: number): Things {
  const list = habits(goalP), past = days.slice(0, -1), of = list.filter((h) => h.against).length;
  const seen = list.map((h) => {
    // last night belongs to this week; the rest of today isn't over
    const all = h.id === "night" ? days : past, last = all.slice(-THREE.week), before = all.slice(-2 * THREE.week, -THREE.week);
    const count = (ds: ThingDay[]) => { const v = ds.map(h.ok).filter((x): x is boolean => x != null); return { k: v.filter(Boolean).length, n: v.length }; };
    return { h, last, now: count(last), was: count(before), cmp: compare(past, h, of), all };
  });
  type Seen = (typeof seen)[number];
  const share = (s: Seen) => s.now.k / s.now.n;
  const goodOne = seen.filter((s) => s.now.n >= THREE.minGood && share(s) >= THREE.good).sort((a, b) => share(b) * (1 + b.h.weight / 10) - share(a) * (1 + a.h.weight / 10))[0];
  const badOne = seen.filter((s) => !s.h.goodOnly && s.now.n >= THREE.minBad && share(s) <= THREE.bad).sort((a, b) => b.h.weight * (1 - share(b)) - a.h.weight * (1 - share(a)))[0];

  const cmpLine = (s: Seen, good: boolean) => {
    const c = s.cmp; if (!c?.holds || c.by <= 0) return "";
    if (s.h.id === "night") return good ? `The days after score ${c.by} higher than after late nights.` : `The days after an earlier night score ${c.by} higher.`;
    if (s.h.id === "start") return good ? `Those days score ${c.by} higher than the late ones.` : `Days it starts on time score ${c.by} higher.`;
    return good ? `Those days score ${c.by} higher than the rest.` : `Days on target score ${c.by} higher.`;
  };
  const beforeLine = (s: Seen) => {
    if (s.was.n < THREE.minGood || s.was.n !== s.now.n) return "";
    return s.was.k === s.now.k ? "Same as the week before." : s.now.k > s.was.k ? `Up from ${s.was.k} the week before.` : `It was ${s.was.k} the week before.`;
  };
  const why = (s: Seen): Thing["why"] => ({ days: s.all.slice(-2 * THREE.week).map((d) => ({ day: d.day, score: d.score, ok: s.h.ok(d) })), yes: s.h.yes, no: s.h.no, cmp: s.cmp, bare: s.h.id === "night" });
  const join = (...v: string[]) => v.filter(Boolean).join(" ");

  let good: Thing | null = null;
  if (goodOne) {
    const { k, n } = goodOne.now, title = {
      start: `Work starts on time, ${k} of ${n} days`, main: `Main thing done, ${k} of ${n} days`, night: `Asleep before midnight, ${k} of ${n}`,
      protein: `Protein on target, ${k} of ${n} days`, move: `Moving enough, ${k} of ${n} days`, checkins: `Checked in, ${k} of ${n} days`,
    }[goodOne.h.id];
    const base = { start: "", main: "Nothing else counts as much.", night: "Sleep sets where the next day's score starts.", protein: "Of the days you logged food.", move: "Steps or a workout, either counts.", checkins: "That's what lets this page say anything." }[goodOne.h.id];
    good = { id: goodOne.h.id, title, text: cmpLine(goodOne, true) || beforeLine(goodOne) || base, why: why(goodOne) };
  } else {
    // nothing often enough: the week's best day, when there are days to choose from
    const scored = past.slice(-THREE.week).filter((d) => d.score != null), best = [...scored].sort((a, b) => b.score! - a.score!)[0];
    if (scored.length >= THREE.minBad) good = { id: "best", day: best.day, title: `${wday(best.day)} was your best day, ${Math.round(best.score!)}`, text: `The week's average is ${Math.round(mean(scored.map((d) => d.score!)))}.` };
  }

  let change: Thing | null = null;
  if (badOne) {
    const { k, n } = badOne.now, rows = badOne.last, at = (v: (number | null)[]) => v.filter((x): x is number => x != null);
    const line = cmpLine(badOne, false);
    if (badOne.h.id === "start") {
      const on = rows.filter((d) => badOne.h.ok(d) != null), starts = at(on.map((d) => d.workAt)), plan = Math.round(mid(at(on.map((d) => d.workPlan))) / 5) * 5, never = on.length - starts.length;
      const usual = starts.length ? Math.round(mid(starts) / 5) * 5 : 0;
      change = starts.length > never
        ? { id: "start", title: `Work starts at ${hm(usual)}`, text: join(`You plan it for ${hm(plan)}.`, line || `On time ${k} of ${n} days.`) }
        : { id: "start", title: `Planned work didn't start, ${never} of ${n} days`, text: join(`You plan it for ${hm(plan)}.`, line) };
    } else if (badOne.h.id === "main") change = { id: "main", title: `Main thing done, ${k} of ${n} days`, text: join("It counts the most, so do it before the rest.", beforeLine(badOne)) };
    else if (badOne.h.id === "night") { const m = Math.round(mid(at(rows.map((d) => d.asleepAt))) / 5) * 5; change = { id: "night", title: `Asleep around ${hm((m + 1440) % 1440)}`, text: join(k ? `Before midnight ${k} of ${n} nights.` : `Not once before midnight in ${n} nights.`, line) }; }
    else if (badOne.h.id === "protein") change = { id: "protein", title: `Protein is ${f0(mean(at(rows.map((d) => d.protein))))} g a day`, text: join(`Your goal is ${f0(goalP)}. On target ${k} of the ${n} days you logged food.`, line) };
    else {
      const st = at(rows.filter((d) => badOne.h.ok(d) != null).map((d) => d.steps));
      change = { id: "move", title: st.length ? `${f0(Math.round(mid(st) / 100) * 100)} steps on a usual day` : `Moved enough, ${k} of ${n} days`, text: `Your goal is ${f0(rows.at(-1)!.stepGoal)}, or a workout. That was ${k} of ${n} days.` };
    }
    change.why = why(badOne);
  }
  return { good, change };
}

export type Way = "up" | "down" | "steady" | null;
/** Real work a day over the last 7 days he opened the app, and against the 7 before. */
export function workWeek(days: ThingDay[]): { perDay: number; way: Way; line: number[] } | null {
  const past = days.slice(0, -1), last = past.slice(-7).filter((d) => d.opened && !d.easy), before = past.slice(-14, -7).filter((d) => d.opened && !d.easy);
  if (last.length < 3 || !past.some((d) => d.workMin > 0)) return null;
  const now = mean(last.map((d) => d.workMin)), was = before.length >= 3 ? mean(before.map((d) => d.workMin)) : null;
  return { perDay: Math.round(now), way: was == null ? null : now >= was * 1.2 + 5 ? "up" : now <= was * 0.8 - 5 ? "down" : "steady", line: past.filter((d) => d.opened).map((d) => d.workMin) };
}

/** The third card: the finding nearest to settled (lib/settle), else the question nearest to an answer. */
export function notSure(st: Pick<Settle, "thing" | "outcome" | "need" | "sideWords" | "meanOn" | "meanOff"> | null, checking: Checking[]): { title: string; text: string } | null {
  if (st) return { title: `${st.thing} and ${st.outcome}`, text: `So far your ${st.outcome} is ${st.meanOn >= st.meanOff ? "higher" : "lower"} with it, ${st.meanOn.toFixed(1)} against ${st.meanOff.toFixed(1)}. About ${st.need} more ${st.sideWords} would settle it.` };
  const c = checking[0];
  return c ? { title: c.question, text: `${c.missing.charAt(0).toUpperCase()}${c.missing.slice(1)}${/[.!?]$/.test(c.missing) ? "" : "."}` } : null;
}

export type RowId = "sleep" | "work" | "food" | "training" | "mood";
export type Row = { id: RowId; name: string; words: string; tone: "ok" | "warn" | "plain" | /** Nothing to say yet. */ "none"; line: number[] };
const hMin = (m: number) => (m < 60 ? `${Math.round(m)} min` : `${Math.floor(Math.round(m) / 60)} h${Math.round(m) % 60 ? ` ${String(Math.round(m) % 60).padStart(2, "0")}` : ""}`);
const s1 = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Five short lines: where each part of the week stands. `sessions`: the day of each workout. */
export function weekRows(x: { asleep: Trend | null; mood: Trend | null; work: ReturnType<typeof workWeek>; protein: Record<string, number>; goalP: number; sessions: string[]; today: string }): Row[] {
  const { today } = x, back = (n: number) => Array.from({ length: n }, (_, k) => addDays(today, k - n)); // the n days before today
  // a trend whose last value is older than a week has nothing to say about this one
  const fresh = (t: Trend | null) => (t && t.days.at(-1)!.day >= addDays(today, -7) ? t : null), tone = (t: Trend) => (t.tone === "better" ? "ok" : t.tone === "worse" ? "warn" : "plain") as Row["tone"];
  const way = (t: Trend, flat: string) => (t.way === "flat" ? flat : t.way), last14 = (t: Trend) => t.avg.slice(-14).map((a) => a.v);
  const sl = fresh(x.asleep), mo = fresh(x.mood), w = x.work;
  const eaten = back(7).map((d) => x.protein[d]).filter((v): v is number => v != null), low = eaten.filter((v) => v < x.goalP * THREE.protein).length, isLow = low > eaten.length / 2;
  const inWeek = (end: string) => x.sessions.filter((d) => d > addDays(end, -7) && d <= end).length, sessions = inWeek(today);
  return [
    { id: "sleep", name: "Sleep", words: sl ? `${hMin(sl.now * 60)}, ${way(sl, "steady")}` : "no nights yet", tone: sl ? tone(sl) : "none", line: sl ? last14(sl) : [] },
    { id: "work", name: "Work", words: w ? `${hMin(w.perDay)} a day${w.way ? `, ${w.way}` : ""}` : "nothing tracked yet", tone: !w ? "none" : w.way === "up" ? "ok" : w.way === "down" ? "warn" : "plain", line: w?.line ?? [] },
    { id: "food", name: "Food", ...(eaten.length < THREE.minBad || x.goalP <= 0 ? { words: eaten.length ? `${s1(eaten.length, "day")} logged` : "nothing logged this week", tone: "none" as const }
      : isLow ? { words: `protein low, ${low} days`, tone: "warn" as const } : { words: `protein on target, ${eaten.length - low} of ${eaten.length}`, tone: "ok" as const }), line: back(14).map((d) => x.protein[d]).filter((v): v is number => v != null) },
    { id: "training", name: "Training", words: sessions ? s1(sessions, "session") : "none this week", tone: sessions ? "plain" : "none", line: x.sessions.length ? Array.from({ length: 6 }, (_, k) => inWeek(addDays(today, (k - 5) * 7))) : [] },
    { id: "mood", name: "Mood", words: mo ? `${mo.now.toFixed(1)}, ${way(mo, "about the same")}` : "no check-ins this week", tone: mo ? tone(mo) : "none", line: mo ? last14(mo) : [] },
  ];
}

/** Where the main thing goes to be first: the start of the day's first work block that can move. null: it's first already, or it can't move. */
export function firstSpot(items: TempoItem[], id: string): number | null {
  const it = items.find((i) => i.id === id), work = items.filter((i) => i.category === "work" && i.state === "planned" && !i.alongside && !i.locked && !isFree(i) && i.start != null);
  if (!it || it.locked || !work.length) return null;
  const at = Math.min(...work.map((i) => i.start!));
  return it.start != null && it.start <= at ? null : at;
}
