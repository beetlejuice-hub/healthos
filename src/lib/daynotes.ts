/**
 * The small notes under the day score (PLAN 263; owner, 25 Dec: "u should have a note if im behind like what am i missing,
 * what should i do etc. like less protein, less steps, etc and if something is very good subtly mention that too. but these
 * are just subtle small things"). Pure.
 *
 * Missing: what's furthest behind where it would be by now, each with one small thing that fixes it. Two when he's behind,
 * one when he isn't. Nothing in the first hours of the day, nothing about food on a day without food logged (not logged
 * isn't zero), nothing about moving, work or the plan when sick. Good: one line, only when something really is.
 */

import { type DayFacts, type Gap, MARK, markAt, planTarget } from "./daymark";
import { short } from "./blocks";
import { pace } from "./startnext";
import { hm } from "./tempoday";

export const NOTES = {
  /** Behind / not behind: how many missing lines. */ behind: 2, calm: 1,
  /** The main thing's planned start came and went this long ago. */ missedMin: 45,
  /** Quiet this long after waking. */ quietMin: 150,
  /** Too late to walk it off or eat it in: this close to bed. */ lateMin: 90,
  /** Steps a minute of walking. */ stepsPerMin: 100, walkMax: 40,
  /** This close to bed the plan is what it is: tomorrow's is worth more than a push. */ planLateMin: 120,
  greatSleep: 85, planGap: 45,
} as const;

export type NoteDo = "main" | "checkin" | "food" | "plan" | "stack";
export type DayNote = { id: "main" | "plan" | "steps" | "protein" | "kcal" | "checkin" | "routine"; text: string; /** One small thing to do about it. */ fix: string; act?: NoteDo };
export type GoodNote = { id: string; text: string };

export type NotesIn = {
  facts: DayFacts; now: number; wake: number; bed: number; gap: Gap | null;
  protein: { val: number; goal: number }; kcal: { val: number; goal: number }; /** Food logged today. */ ate: boolean;
  main: { title: string; due?: number | null; state: "planned" | "running" | "done" | "skipped" } | null;
};

const n = (v: number) => Math.round(v).toLocaleString("en-GB");

export function missing(x: NotesIn): DayNote[] {
  const { facts: f, now, wake, bed } = x;
  if (f.off || !markAt(f, now) || now < wake + NOTES.quietMin) return [];
  const late = now > bed - NOTES.lateMin, out: (DayNote & { w: number })[] = [], o = { wakeMin: wake, bedMin: bed };

  // the main thing: past its deadline, or half the day gone without a start
  const m = f.items.find((i) => i.main), started = (m?.spans ?? []).length > 0;
  if (x.main && x.main.state === "planned" && !late && !f.sick) {
    const over = x.main.due != null && now > x.main.due;
    const missed = m?.planEnd != null && now >= m.planEnd - m.min + NOTES.missedMin;
    if (over || (!started && (missed || now > (wake + bed) / 2))) out.push({ id: "main", w: 5, text: over ? `${x.main.title} was due ${hm(x.main.due!)}` : `${x.main.title} isn't started`, fix: "10 minutes on it now counts", act: "main" });
  }
  if (!f.noPlan && !late && !f.sick) {
    const rest = f.items.filter((i) => !i.free && !i.main), part = markAt(f, now)!.parts.find((p) => p.id === "plan")!;
    const target = planTarget(f), done = part.max > 0 ? (part.got / part.max) * target : 0;
    const due = Math.min(target, rest.filter((i) => i.planEnd != null && i.planEnd <= now).reduce((a, i) => a + i.min, 0));
    const open = f.items.some((i) => !i.free && i.doneAt == null && i.planEnd != null && i.planEnd > now);
    if (due - done >= NOTES.planGap && now <= bed - NOTES.planLateMin) out.push({ id: "plan", w: 3 + (due - done) / 120, text: `${short(due - done)} behind on your plan`, fix: open ? "start the next block now" : "one thing from it still counts", act: "plan" });
  }
  if (f.steps && !f.sick && f.workoutAt == null && !late) {
    const have = f.steps.at(-1)!.total, p = pace("atLeast", have, f.stepGoal, now, o);
    if (p.state === "behind" && p.gap >= 500) {
      const walk = Math.min(NOTES.walkMax, Math.max(10, Math.ceil(p.gap / NOTES.stepsPerMin / 5) * 5));
      out.push({ id: "steps", w: 2 + p.gap / f.stepGoal, text: `${n(have)} steps, about ${n(Math.round(p.byNow / 100) * 100)} would be on pace`, fix: p.gap > NOTES.walkMax * NOTES.stepsPerMin ? `a ${walk} min walk gets a good part back` : `a ${walk} min walk covers it` });
    }
  }
  if (x.ate && !late) {
    const p = pace("atLeast", x.protein.val, x.protein.goal, now, o), left = x.protein.goal - x.protein.val;
    // food comes in meals: behind only once it's a meal's worth
    if (p.state === "behind" && p.gap >= 25) out.push({ id: "protein", w: 2 + p.gap / x.protein.goal, text: `Protein ${n(x.protein.val)} of ${n(x.protein.goal)} g`, fix: `aim for ${Math.min(50, Math.ceil(Math.min(left, p.gap + 15) / 5) * 5)} g at your next meal`, act: "food" });
  }
  if (x.ate && x.kcal.goal > 0 && x.kcal.val > x.kcal.goal * 1.1) out.push({ id: "kcal", w: 1.5, text: `${n(x.kcal.val - x.kcal.goal)} kcal over your goal`, fix: "you've eaten enough for today" });
  if (f.checkins.length === 0) out.push({ id: "checkin", w: 1.2, text: "No check-in yet", fix: `10 seconds, +${Math.round(MARK.checkin)}`, act: "checkin" });
  if (f.routineAt == null && now < (wake + bed) / 2) out.push({ id: "routine", w: 1, text: "Morning routine and stack still open", fix: `tick them, +${Math.round(MARK.routine)}`, act: "stack" });

  return out.sort((a, b) => b.w - a.w).slice(0, x.gap?.state === "behind" ? NOTES.behind : NOTES.calm).map(({ w: _, ...k }) => k);
}

/** One thing that's really going well, or null. The rarest first. */
export function good(x: NotesIn): GoodNote | null {
  const { facts: f, now } = x;
  if (f.off || !markAt(f, now)) return null;
  const main = f.items.find((i) => i.main);
  if (main?.doneAt != null && main.doneAt <= now && x.main) return { id: "main", text: x.main.due != null && main.doneAt <= x.main.due ? `${x.main.title} done, before its deadline` : `${x.main.title} is done` };
  const have = f.steps?.at(-1)?.total ?? 0;
  if (f.stepGoal > 0 && have >= f.stepGoal) return { id: "steps", text: `${n(have)} steps, goal reached` };
  if (f.workoutAt != null && f.workoutAt <= now) return { id: "workout", text: "Workout done" };
  if (x.ate && x.protein.goal > 0 && x.protein.val >= x.protein.goal) return { id: "protein", text: `Protein goal reached, ${n(x.protein.val)} g` };
  if (x.gap?.state === "ahead" && x.gap.by >= 8) return { id: "ahead", text: "Well ahead for this time of day" };
  if (f.sleep != null && f.sleep >= NOTES.greatSleep) return { id: "sleep", text: `Great night, sleep ${Math.round(f.sleep)}` };
  return null;
}
