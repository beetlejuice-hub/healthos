/**
 * The day score (PLAN 263; owner, 25 Dec: "i want it to have a overall day-score thats always visible. today so far, if im
 * behind or ahead"). One number out of 100 for the whole day. Pure. (lib/dayscore is the older FOOD score, a part of
 * eating well; this one is the day.)
 *
 *   start 15–30     last night's sleep score sets it (his answer: sleep counts). No night known: 15, and the rest counts
 *                   for more (PLAN 265: an empty day was 23 for a night nobody measured).
 *   main thing 20   the one he starred, else the longest work block (lib/dayfacts). Worked on, not finished: up to half.
 *   rest of plan 30 minutes done of what the plan asks: 70 % of its earning minutes on a weekday, 40 % at the weekend
 *                   ("lighter"), so a full 12-block plan can be won without all 12. Never less than 3 h / 1.5 h, so a
 *                   nearly empty plan isn't a free 30. Lunch, breaks and planned scrolling don't earn.
 *   moving 12       steps against the goal, or a logged workout.
 *   check-ins 5     2.5 each, two a day.
 *   routine 3       the morning routine and the stack.
 *   slips           what he logged himself (smoking, drinks, over on calories, scrolling past its time): at most −10.
 *
 * Not logged isn't bad: nothing here takes points for a missing log, and a part that can't be known (no band, sick) is
 * left out with the others scaled up to the same 70. A day off has no score; a day the app wasn't opened is blank.
 *
 * Everything carries the minute it happened, so the same day can be scored as it stood at any time: that's what "ahead
 * or behind your usual by now" is made of.
 */

export const MARK = {
  start: 15, sleep: 15, main: 20, plan: 30, move: 12, checkin: 2.5, checkins: 2, routine: 3, slipMax: 10,
  share: { week: 0.7, weekend: 0.4 }, floorMin: { week: 180, weekend: 90 },
  /** A sick day asks for little (PLAN 265). */ sick: { share: 0.25, floorMin: 60 },
  /** Within this many points of the line is "on track". */
  onTrack: 2,
  /** Days needed before "your usual" is said. */
  usualDays: 4,
} as const;
const EARN = MARK.main + MARK.plan + MARK.move + MARK.checkin * MARK.checkins + MARK.routine;

export type MarkItem = {
  id: string; title?: string; /** Minutes it's planned for. */ min: number;
  main?: boolean; /** Lunch, breaks, planned scrolling: on the plan, no points. */ free?: boolean;
  /** When the plan has it finished (minutes from midnight); null: no set time. */ planEnd?: number | null;
  doneAt?: number | null; /** Minutes worked so far on one that isn't done. */ worked?: number;
  /** Its tracked stretches, minutes from midnight: the same, at any time of the day. Wins over `worked`. */ spans?: [number, number][];
};
export type Slip = { at: number; pts: number; why: string };
export type DayFacts = {
  day: string; weekend?: boolean; off?: boolean; /** Anything opened, ticked or logged that day. */ opened: boolean;
  /** Moving is left out. */ sick?: boolean;
  /** Nothing on the plan could be the main thing / no plan linked at all: left out, not a zero. */ noMain?: boolean; noPlan?: boolean;
  /** Last night's sleep score, 0–100. */ sleep: number | null;
  items: MarkItem[];
  /** Running total of steps, in time order; null: no band. */ steps: { at: number; total: number }[] | null; stepGoal: number;
  workoutAt?: number | null; checkins: number[]; routineAt?: number | null; slips: Slip[];
};
export type MarkPart = { id: "start" | "main" | "plan" | "move" | "checkins" | "routine" | "slips"; name: string; got: number; max: number };
export type Mark = { score: number; /** Before rounding. */ raw: number; parts: MarkPart[]; left: MarkPart["id"][] };

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const by = (at: number | null | undefined, now: number) => at != null && at <= now;

/** Minutes of plan that earn the whole 30. */
export function planTarget(f: Pick<DayFacts, "items" | "weekend" | "sick">): number {
  const k = f.weekend ? "weekend" : "week", [floor, share] = f.sick ? [MARK.sick.floorMin, MARK.sick.share] : [MARK.floorMin[k], MARK.share[k]];
  return Math.max(floor, share * sum(f.items.filter((i) => !i.free && !i.main).map((i) => i.min)));
}

/** The day as it stood at `now` (minutes from midnight; past 1440 after midnight). Null: a day off, or never opened. */
export function markAt(f: DayFacts, now = Infinity): Mark | null {
  if (f.off || !f.opened) return null;
  const main = f.items.find((i) => i.main && !i.free);
  const workedBy = (i: MarkItem) => (i.spans ? sum(i.spans.map(([a, b]) => Math.max(0, Math.min(b, now) - a))) : i.worked ?? 0);
  const credit = (i: MarkItem) => (by(i.doneAt, now) ? i.min : Math.min(workedBy(i), i.min));
  const mainShare = !main ? 0 : by(main.doneAt, now) ? 1 : Math.min(0.5, main.min > 0 ? workedBy(main) / main.min : 0);
  const done = sum(f.items.filter((i) => !i.free && i !== main).map(credit));
  const steps = f.steps?.findLast((s) => s.at <= now)?.total ?? 0;
  const worked = by(f.workoutAt, now);
  const moveKnown = !f.sick && (worked || (f.steps != null && f.stepGoal > 0));
  const earned: (MarkPart & { known: boolean })[] = [
    { id: "main", name: "Main thing", max: MARK.main, got: MARK.main * mainShare, known: !f.noPlan && !(f.noMain && !main) },
    { id: "plan", name: "Rest of your plan", max: MARK.plan, got: MARK.plan * clamp(done / planTarget(f)), known: !f.noPlan },
    { id: "move", name: "Moving", max: MARK.move, got: worked ? MARK.move : MARK.move * clamp(steps / f.stepGoal), known: moveKnown },
    { id: "checkins", name: "Check-ins", max: MARK.checkin * MARK.checkins, got: MARK.checkin * Math.min(MARK.checkins, f.checkins.filter((t) => t <= now).length), known: true },
    { id: "routine", name: "Routine and stack", max: MARK.routine, got: by(f.routineAt, now) ? MARK.routine : 0, known: true },
  ];
  const known = earned.filter((p) => p.known), up = (EARN + (f.sleep == null ? MARK.sleep : 0)) / sum(known.map((p) => p.max));
  const start = MARK.start + MARK.sleep * (f.sleep == null ? 0 : clamp(f.sleep / 100));
  const slip = Math.min(MARK.slipMax, sum(f.slips.filter((s) => s.at <= now).map((s) => Math.max(0, s.pts))));
  const parts: MarkPart[] = [
    { id: "start", name: f.sleep == null ? "Every day starts with" : "Last night's sleep", got: start, max: MARK.start + (f.sleep == null ? 0 : MARK.sleep) },
    ...known.map(({ id, name, got, max }) => ({ id, name, got: got * up, max: max * up })),
    ...(slip > 0 ? [{ id: "slips" as const, name: "Slips", got: -slip, max: 0 }] : []),
  ];
  const raw = Math.max(0, Math.min(100, sum(parts.map((p) => p.got))));
  return { score: Math.round(raw), raw, parts, left: earned.filter((p) => !p.known).map((p) => p.id) };
}

/** Your usual score by this time: the middle of past scored days of the same kind (weekday / weekend), else of all. */
export function usualAt(past: DayFacts[], now: number, weekend = false): number | null {
  const at = (ds: DayFacts[]) => ds.map((d) => markAt(d, now)?.raw).filter((v): v is number => v != null);
  const same = at(past.filter((d) => !!d.weekend === weekend)), v = same.length >= MARK.usualDays ? same : at(past);
  return v.length >= MARK.usualDays ? median(v) : null;
}

/** Where the plan has you by now: everything due to be finished is, moving is on pace, no slips. */
export function planAt(f: DayFacts, now: number, wake = 450, bed = 1350): number | null {
  if (!f.items.some((i) => i.planEnd != null && !i.free)) return null;
  const pace = clamp((now - wake) / (bed - wake));
  return markAt({
    ...f, slips: [], workoutAt: null,
    items: f.items.map((i) => (by(i.planEnd, now) ? { ...i, doneAt: i.planEnd } : { ...i, doneAt: null, worked: 0, spans: undefined })),
    steps: f.steps && [{ at: 0, total: f.stepGoal * pace }],
  }, now)?.raw ?? null;
}

/** Where the day would end if what's still ahead on the plan gets done (PLAN 270): blocks whose time hasn't passed and
 *  the step goal, on top of what's already in. Missed blocks stay missed and slips stay. Never under today's score. */
export function forecast(f: DayFacts, now: number, end: number): number | null {
  const m = markAt(f, now); if (!m) return null;
  const steps = f.steps?.findLast((s) => s.at <= now)?.total ?? 0;
  return Math.max(m.raw, markAt({
    ...f, items: f.items.map((i) => (i.doneAt == null && !i.free && (i.planEnd == null || i.planEnd > now) ? { ...i, doneAt: end } : i)),
    steps: f.steps && [...f.steps.filter((s) => s.at <= now), { at: end, total: Math.max(steps, f.stepGoal) }],
  }, end)?.raw ?? m.raw);
}

export type Gap = { by: number; state: "ahead" | "on" | "behind" };
export function gapTo(raw: number, line: number | null): Gap | null {
  if (line == null) return null;
  const d = Math.round(raw) - Math.round(line);
  return { by: Math.abs(d), state: Math.abs(d) <= MARK.onTrack ? "on" : d > 0 ? "ahead" : "behind" };
}

/** Points finishing this block now would add. */
export function gainOf(f: DayFacts, id: string, now: number): number {
  const a = markAt(f, now), b = markAt({ ...f, items: f.items.map((i) => (i.id === id ? { ...i, doneAt: now } : i)) }, now);
  return a && b ? b.score - a.score : 0;
}

export type WeekBar = { day: string; score: number | null; state: "score" | "off" | "blank" };
/** One bar per day asked for: a score, a day off, or blank (never opened). */
export function weekBars(days: string[], facts: DayFacts[], now: number): WeekBar[] {
  return days.map((day, k) => {
    const f = facts.find((x) => x.day === day), m = f && markAt(f, k === days.length - 1 ? now : Infinity);
    return m ? { day, score: m.score, state: "score" } : { day, score: null, state: f?.off ? "off" : "blank" };
  });
}
