/**
 * Tempo's habits, made from HealthOS (PLAN 234; owner, 1 Dec: "1 do" — the last thing that needed the Tempo app open:
 * a habit's block for today only appeared once Tempo had opened the day). The same rules as Tempo's own
 * (tempo/src/lib/recurrence.ts dueOn, copied — keep them in step): active, on this weekday pattern, not already on the
 * day (a skipped one counts as there), not excused, not past its end or before its start, never on a day already gone.
 * Tempo's unique index (one copy per habit per day) is the real guarantee against doubles. Pure.
 */

export type Pattern = "daily" | "weekdays" | "weekly";
export type Rec = { id: string; title: string; category: string; atMin: number | null; durMin: number; pattern: Pattern; weekdays: number[]; locked: boolean; active: boolean; priority: 1 | 2 | 3; untilDay: string | null; fromDay: string | null; notes: string | null; steps?: { t: string; done: boolean }[] | null };

export const recOf = (r: Record<string, unknown>): Rec => ({
  id: String(r.id), title: String(r.title ?? ""), category: String(r.category === "slop" ? "rest" : r.category ?? "work"),
  atMin: typeof r.at_min === "number" ? r.at_min : null, durMin: typeof r.dur_min === "number" ? r.dur_min : 30,
  pattern: (r.pattern as Pattern) ?? "daily", weekdays: Array.isArray(r.weekdays) ? (r.weekdays as number[]) : [],
  locked: !!r.locked, active: r.active !== false, priority: ((r.priority as number) ?? 2) as 1 | 2 | 3,
  untilDay: (r.until_day as string | null) ?? null, fromDay: (r.from_day as string | null) ?? null, notes: (r.notes as string | null) ?? null,
  steps: Array.isArray(r.steps) && r.steps.length ? (r.steps as { t: string }[]).map((x) => ({ t: String(x.t ?? ""), done: false })) : null,
});

export function weekdayOf(day: string): number { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d, 12).getDay(); }

export function occursOn(r: Rec, day: string): boolean {
  if (!r.active) return false;
  const wd = weekdayOf(day);
  return r.pattern === "daily" ? true : r.pattern === "weekdays" ? wd >= 1 && wd <= 5 : r.weekdays.includes(wd);
}

export function dueOn(recs: Rec[], day: string, existing: Iterable<string | null>, o: { excused?: ReadonlySet<string>; isPast?: boolean } = {}): Rec[] {
  if (o.isPast) return [];
  const present = new Set(existing), ex = o.excused ?? new Set<string>();
  return recs.filter((r) => occursOn(r, day) && !present.has(r.id) && !ex.has(`${r.id}|${day}`) && !(r.untilDay && day > r.untilDay) && !(r.fromDay && day < r.fromDay));
}

/** Tempo's row for a habit's copy on a day (as tempo's store.materialise writes it). */
export function rowFor(r: Rec, day: string, userId: string): Record<string, unknown> {
  const at = r.atMin === null ? null : r.atMin % 1440;
  return { user_id: userId, day, title: r.title, category: r.category, locked: r.locked, plan_start_min: at, plan_dur_min: r.durMin, start_min: at, dur_min: r.durMin, estimate_min: r.durMin, recurrence_id: r.id, notes: r.notes, priority: r.priority, ...(r.steps?.length ? { steps: r.steps.map((x) => ({ t: x.t, done: false })) } : {}) };
}

/**
 * Habits and the day's settings, edited from HealthOS (PLAN 236; owner, 1 Dec: "pls move all the habits and setting from
 * it to here"). The same writes as Tempo's own (tempo/src/lib/store.ts createRecurrence, updateRecurrenceFrom,
 * endRecurrenceFrom, the settings row): a new habit starts today; a change carries to the habit and to its copies not yet
 * lived (still planned, today on); ending one keeps every day before today and what's already started or done today.
 */
export type HabitDraft = { title: string; category: string; atMin: number | null; durMin: number; pattern: Pattern; weekdays: number[]; /** fixed time: the day flows around it */ locked?: boolean };

export const WD_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "every day", "weekdays", "Mon, Wed, Fri" — Monday first. */
export function patternText(r: Pick<Rec, "pattern" | "weekdays">): string {
  if (r.pattern === "daily") return "every day";
  if (r.pattern === "weekdays") return "weekdays";
  const ds = [...new Set(r.weekdays)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (ds.length === 7) return "every day";
  if (ds.length === 0) return "no days";
  return ds.map((d) => WD_SHORT[d]).join(", ");
}

/** A habit's draft checked: a title, 5 min to 12 h, a clock time inside the day, at least one day for a weekly one. */
export function draftProblem(d: HabitDraft): string | null {
  if (!d.title.trim()) return "Give it a name.";
  if (!(d.durMin >= 5 && d.durMin <= 720)) return "Between 5 minutes and 12 hours.";
  if (d.atMin != null && !(d.atMin >= 0 && d.atMin < 1440)) return "A time in the day.";
  if (d.pattern === "weekly" && !d.weekdays.length) return "Pick at least one day.";
  return null;
}

/** The new habit's row (Tempo's createRecurrence), starting today. */
export const newHabitRow = (d: HabitDraft, userId: string, today: string): Record<string, unknown> => ({
  user_id: userId, title: d.title.trim(), category: d.category, at_min: d.atMin, dur_min: Math.round(d.durMin), pattern: d.pattern,
  weekdays: d.pattern === "weekly" ? [...new Set(d.weekdays)].sort() : [], locked: !!d.locked && d.atMin != null, priority: 2, from_day: today,
});

/** A change: what the habit gets, and what its planned copies from today on get (Tempo's updateRecurrenceFrom). */
export function habitPatch(p: Partial<HabitDraft>): { rec: Record<string, unknown>; item: Record<string, unknown> } {
  const rec: Record<string, unknown> = {}, item: Record<string, unknown> = {};
  if (p.title !== undefined) { rec.title = p.title.trim(); item.title = p.title.trim(); }
  if (p.category !== undefined) { rec.category = p.category; item.category = p.category; }
  if (p.atMin !== undefined) { rec.at_min = p.atMin; item.start_min = p.atMin; item.plan_start_min = p.atMin; }
  if (p.durMin !== undefined) { rec.dur_min = p.durMin; item.dur_min = p.durMin; item.plan_dur_min = p.durMin; }
  if (p.pattern !== undefined) rec.pattern = p.pattern;
  if (p.weekdays !== undefined) rec.weekdays = [...new Set(p.weekdays)].sort();
  if (p.locked !== undefined) { rec.locked = p.locked; item.locked = p.locked; }
  return { rec, item };
}

/** Tempo's settings row, as HealthOS shows it. */
export type TempoSettings = { dayStartMin: number; planEndMin: number; bufferMin: number; breakBudgetMin: number; pomWorkMin: number; pomBreakMin: number; rules: string };
export const settingsOf = (r: Record<string, unknown> | null): TempoSettings => ({
  dayStartMin: num(r?.day_start_min, 420), planEndMin: num(r?.plan_end_min, 1320), bufferMin: num(r?.buffer_min, 60),
  breakBudgetMin: num(r?.break_budget_min, 60), pomWorkMin: num(r?.pom_work_min, 25), pomBreakMin: num(r?.pom_break_min, 5), rules: typeof r?.rules === "string" ? r.rules : "",
});
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
export const settingsRow = (s: Partial<TempoSettings>): Record<string, unknown> => {
  const o: Record<string, unknown> = {};
  if (s.dayStartMin !== undefined) o.day_start_min = s.dayStartMin;
  if (s.planEndMin !== undefined) o.plan_end_min = s.planEndMin;
  if (s.bufferMin !== undefined) o.buffer_min = s.bufferMin;
  if (s.breakBudgetMin !== undefined) o.break_budget_min = s.breakBudgetMin;
  if (s.pomWorkMin !== undefined) o.pom_work_min = s.pomWorkMin;
  if (s.pomBreakMin !== undefined) o.pom_break_min = s.pomBreakMin;
  if (s.rules !== undefined) o.rules = s.rules;
  return o;
};

/** "07:30" ↔ 450. */
export const hmOf = (m: number | null) => (m == null ? "" : `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
export const minOf = (hm: string): number | null => { const x = /^(\d{1,2}):(\d{2})$/.exec(hm.trim()); return x && +x[1] < 24 && +x[2] < 60 ? +x[1] * 60 + +x[2] : null; };
