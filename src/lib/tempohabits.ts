/**
 * Tempo's habits, made from HealthOS (PLAN 234; owner, 1 Dec: "1 do" — the last thing that needed the Tempo app open:
 * a habit's block for today only appeared once Tempo had opened the day). The same rules as Tempo's own
 * (tempo/src/lib/recurrence.ts dueOn, copied — keep them in step): active, on this weekday pattern, not already on the
 * day (a skipped one counts as there), not excused, not past its end or before its start, never on a day already gone.
 * Tempo's unique index (one copy per habit per day) is the real guarantee against doubles. Pure.
 */

export type Pattern = "daily" | "weekdays" | "weekly";
export type Rec = { id: string; title: string; category: string; atMin: number | null; durMin: number; pattern: Pattern; weekdays: number[]; locked: boolean; active: boolean; priority: 1 | 2 | 3; untilDay: string | null; fromDay: string | null; notes: string | null };

export const recOf = (r: Record<string, unknown>): Rec => ({
  id: String(r.id), title: String(r.title ?? ""), category: String(r.category === "slop" ? "rest" : r.category ?? "work"),
  atMin: typeof r.at_min === "number" ? r.at_min : null, durMin: typeof r.dur_min === "number" ? r.dur_min : 30,
  pattern: (r.pattern as Pattern) ?? "daily", weekdays: Array.isArray(r.weekdays) ? (r.weekdays as number[]) : [],
  locked: !!r.locked, active: r.active !== false, priority: ((r.priority as number) ?? 2) as 1 | 2 | 3,
  untilDay: (r.until_day as string | null) ?? null, fromDay: (r.from_day as string | null) ?? null, notes: (r.notes as string | null) ?? null,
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
  return { user_id: userId, day, title: r.title, category: r.category, locked: r.locked, plan_start_min: at, plan_dur_min: r.durMin, start_min: at, dur_min: r.durMin, estimate_min: r.durMin, recurrence_id: r.id, notes: r.notes, priority: r.priority };
}
