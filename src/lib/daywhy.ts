/** Why a day scored what it did (PLAN 263): each part with its points, rounded so they add up to the score shown, and one line on where they came from. Pure. */

import { type DayFacts, type Mark, type MarkPart, MARK, markAt, planTarget } from "./daymark";
import { short } from "./blocks";
import { hm } from "./tempoday";
import { atMinute } from "./time";

export type WhyRow = { id: MarkPart["id"]; name: string; got: number; max: number; say: string };
const n = (v: number) => Math.round(v).toLocaleString("en-GB");

/** Whole points that add up to `total`: rounded down, then the biggest remainders get the rest. */
export function wholePoints(v: number[], total: number): number[] {
  const out = v.map(Math.floor), order = v.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]);
  let left = total - out.reduce((a, b) => a + b, 0);
  for (const [, i] of order) { if (left <= 0) break; out[i]++; left--; }
  return out;
}

export function whyRows(f: DayFacts, now = Infinity): { mark: Mark; rows: WhyRow[]; left: string[] } | null {
  const mark = markAt(f, now);
  if (!mark) return null;
  const pts = wholePoints(mark.parts.map((p) => p.got), mark.score), over = now === Infinity;
  const main = f.items.find((i) => i.main), worked = (main?.spans ?? []).reduce((a, [x, y]) => a + Math.max(0, Math.min(y, now) - x), 0);
  const plan = mark.parts.find((p) => p.id === "plan"), target = planTarget(f);
  const say: Record<MarkPart["id"], string> = {
    start: f.sleep == null ? "no sleep score that night, so the rest counts for more" : `sleep ${Math.round(f.sleep)} of 100`,
    main: !main ? "none picked" : main.doneAt != null && main.doneAt <= now ? `${main.title ?? "it"}, done ${hm(main.doneAt)}` : worked > 0 ? `${main.title ?? "it"}, ${short(worked)} in${over ? "" : " so far"}` : `${main.title ?? "it"}, not started`,
    plan: plan ? `${short((plan.got / plan.max) * target)} done, ${short(target)} makes it full` : "",
    move: f.workoutAt != null && f.workoutAt <= now ? `workout, ${hm(f.workoutAt)}` : `${n(f.steps?.filter((s) => s.at <= now).at(-1)?.total ?? 0)} of ${n(f.stepGoal)} steps`,
    checkins: `${Math.min(MARK.checkins, f.checkins.filter((t) => t <= now).length)} of ${MARK.checkins}`,
    routine: f.routineAt != null && f.routineAt <= now ? `done ${hm(f.routineAt)}` : "open",
    slips: f.slips.filter((s) => s.at <= now).map((s) => s.why).join(", "),
  };
  const why: Partial<Record<MarkPart["id"], string>> = { move: f.sick ? "moving (sick)" : "moving (no band)", main: f.noPlan ? "" : "main thing (no work on the plan)", plan: "your plan (not loaded)" };
  return { mark, rows: mark.parts.map((p, i) => ({ id: p.id, name: p.name, got: pts[i], max: Math.round(p.max), say: say[p.id] })), left: mark.left.map((id) => why[id] ?? "").filter(Boolean) };
}

const said = (day: string, o: Intl.DateTimeFormatOptions) => new Date(atMinute(day, 720)).toLocaleDateString("en-GB", o);
export const dayShort = (day: string) => said(day, { weekday: "short" });
export const dayLong = (day: string) => said(day, { weekday: "long", day: "numeric", month: "short" });
