/** Everything the Day line and the score bar show (PLAN 263): the live day and the 14 before it, scored the same way. */

import { createContext, createElement, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useBand } from "../lib/band-client";
import { dayBlocks } from "../lib/dayline";
import { dayGaps } from "../lib/gaps";
import { FACTS, dayFacts, isFree, mainOf, minOf, scoreDay, wakeOf, withRatings, type FactsIn } from "../lib/dayfacts";
import { forecast, gainOf, gapTo, markAt, planAt, usualAt, weekBars, type DayFacts } from "../lib/daymark";
import { good, missing, type NotesIn } from "../lib/daynotes";
import { add, macrosOf, ZERO } from "../lib/nutrition";
import { nights } from "../lib/sleep";
import { sleepScore } from "../lib/sleepscore";
import { STEPS_GOAL } from "../lib/startnext";
import { useStore } from "../lib/store";
import { loadLookBack, useTempoDay } from "../lib/tempo-client";
import type { TempoInterval, TempoItem } from "../lib/tempoday";
import { addDays, atMinute, localDay } from "../lib/time";

/** The 14 days before today: read once a day, and every 5 minutes after midnight, while last evening is still being lived. */
type Look = { day: string; at: number; items: TempoItem[]; intervals: TempoInterval[] };
let look: Look | null = null, asked = "", askedAt = 0;
const subs = new Set<() => void>();
/** After a tap on last evening's plan past midnight: read it again now, not in five minutes. */
export async function rereadLook(now = Date.now()): Promise<void> {
  if (!look || scoreDay(now) === localDay(now)) return;
  const d = await loadLookBack(now).catch(() => null);
  if (d) { look = { day: localDay(now), at: now, ...d }; subs.forEach((f) => f()); }
}
function askLook(now: number) {
  const day = localDay(now);
  if (look?.day === day && (scoreDay(now) === day || now - look.at < 5 * 60_000)) return;
  if (asked === day && now - askedAt < 60_000) return;
  asked = day; askedAt = now;
  loadLookBack(now).then((d) => { if (d) { look = { day, at: now, ...d }; subs.forEach((f) => f()); } }, () => { /* offline: asked again in a minute */ });
}

const DAYS = 14, STEP = 15;
/** The 14 days before today, once they're read; null until then. `useDay` tells when they land. */
export const pastItems = () => look?.items ?? null;

export type Pt = [number, number];

function useDayMark(tick: number) {
  const t = useTempoDay(), band = useBand().data, s = useStore((x) => x);
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((k) => k + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  useEffect(() => { if (t.status === "ok") askLook(tick); }, [t.status, tick]);

  const day = scoreDay(tick), cal = localDay(tick), minute = Math.floor(tick / 60_000);
  const past = look?.day === cal ? look : null;
  const sleep = useMemo(() => {
    const rated = new Map(s.entries.flatMap((e) => (e.kind === "sleep" && e.rating != null ? [[localDay(e.at), e.rating] as const] : [])));
    const ns = band ? nights(band.sleep, band.hr, band.rhr, band.hrv) : [];
    return withRatings(new Map(ns.map((n) => [n.day, sleepScore(n, rated.get(n.day), ns).score])), s.entries);
  }, [band, s.entries]);

  return useMemo(() => {
    // by the clock, not the last tick: a check-in logged this second counts this second
    const now = Math.max(tick, Date.now()), linked = t.status === "ok" || t.items.length > 0;
    const items = [...(past?.items ?? []), ...t.items.map((i) => ({ ...i, day: i.day ?? cal }))], intervals = [...(past?.intervals ?? []), ...(t.intervals ?? [])];
    const input: FactsIn = { items, intervals, entries: s.entries, workouts: s.workouts, linked, steps: band?.steps?.length ? band.steps : null, stepGoal: STEPS_GOAL, kcalGoal: s.goals.kcal, sleep, marks: s.settings.dayMarks };
    const facts = dayFacts(day, input, now), nowMin = minOf(day, now);
    const before: DayFacts[] = Array.from({ length: DAYS }, (_, k) => dayFacts(addDays(day, k - DAYS), input, now));
    const measured = wakeOf(day, band?.sleep);
    const wake = Math.min(measured ?? 450, nowMin), bed = s.settings.bedMinute < 360 ? s.settings.bedMinute + 1440 : s.settings.bedMinute, end = Math.max(bed, nowMin, wake + 60);
    const ready = !!past || t.status === "off"; // a plan that didn't load: the days before can't be scored either
    const scored = ready ? before : [];

    const mark = markAt(facts, nowMin), sick = !!facts.sick;
    // a sick day isn't measured against anything (PLAN 265)
    const usual = sick ? null : usualAt(scored, nowMin, facts.weekend), plan = sick ? null : planAt(facts, nowMin, wake, bed);
    const usualGap = mark && gapTo(mark.raw, usual), planGap = mark && gapTo(mark.raw, plan);
    const line = (f: (m: number) => number | null, to: number): Pt[] => {
      const out: Pt[] = [];
      for (let m = wake; m < to; m += STEP) { const v = f(m); if (v != null) out.push([m, v]); }
      const v = f(to); if (v != null) out.push([to, v]);
      return out;
    };
    const todays = items.filter((i) => i.day === day);
    const gaps = day === cal && (t.status === "ok" || t.status === "off")
      ? dayGaps(dayBlocks(todays, s.entries, day, now), s.workouts,
        (band?.sleep ?? []).map(({ start, end }) => ({ from: start, to: end })),
        atMinute(day, FACTS.nightEnds), measured == null ? null : atMinute(day, measured), now, s.settings.dayMarks?.[day]?.skippedGaps)
      : [];
    const main = mainOf(todays, s.settings.dayMarks?.[day]), due = s.settings.dayMarks?.[day]?.main?.due;
    const next = addDays(day, 1), tomorrows = [...items, ...(t.ahead ?? [])].filter((i) => i.day === next), tmMark = s.settings.dayMarks?.[next];
    const eats = s.entries.filter((e) => scoreDay(e.at) === day && e.at <= now), eaten = eats.reduce((a, e) => { const m = macrosOf(e); return m ? add(a, m) : a; }, ZERO);
    const about: NotesIn = {
      facts, now: nowMin, wake, bed, gap: planGap ?? usualGap, ate: eats.some((e) => e.kind === "food"),
      protein: { val: eaten.p, goal: s.goals.p }, kcal: { val: eaten.kcal, goal: s.goals.kcal },
      main: main && { title: main.item.title, due: main.starred ? due ?? null : null, state: main.item.state },
    };
    return {
      day, now, nowMin, wake, bed, end, facts, before, mark, /** Where the day ends if the rest of the plan gets done (PLAN 270). */ projected: forecast(facts, nowMin, end), usual, plan, usualGap, planGap, /** The one the headline and the chart go by: the plan, when there is one (PLAN 265). */ gap: planGap ?? usualGap,
      /** The plan's still loading: a score now would jump in a second. */ waiting: (t.status === "loading" && !t.items.length) || (day !== cal && t.status === "ok" && !past),
      /** Past midnight, still last evening: nothing new to start. */ over: day !== cal,
      /** The last two weeks are here: before that, an empty bar isn't "not opened". */ ready,
      /** What the score was read from: when this changes, a jump isn't something he just did. */ source: band,
      gaps, linked, items: todays, intervals, status: t.status,
      tomorrow: { day: next, items: tomorrows, main: mainOf(tomorrows, tmMark), due: tmMark?.main?.due ?? null },
      score: line((m) => markAt(facts, m)?.raw ?? null, nowMin), usualLine: sick ? [] : line((m) => usualAt(scored, m, facts.weekend), end), planLine: sick ? [] : line((m) => planAt(facts, m, wake, bed), end),
      bars: weekBars(Array.from({ length: 7 }, (_, k) => addDays(day, k - 6)), [...scored, facts], nowMin),
      main, due: main?.starred ? due ?? null : null, gain: (id: string) => gainOf(facts, id, nowMin), free: isFree,
      missing: missing(about), good: good(about),
    };
  }, [minute, day, cal, past, t, band, s.entries, s.workouts, s.goals, s.settings, sleep]); // eslint-disable-line react-hooks/exhaustive-deps
}
export type DayView = ReturnType<typeof useDayMark>;

const Ctx = createContext<DayView | null>(null);
/** Worked out once, for the Day line, the bar and the tab. */
export function DayMarkProvider({ children }: { children: ReactNode }) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const on = () => setTick(Date.now()), t = setInterval(on, 30_000);
    document.addEventListener("visibilitychange", on);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", on); };
  }, []);
  return createElement(Ctx.Provider, { value: useDayMark(tick) }, children);
}
export const useDay = () => useContext(Ctx);
