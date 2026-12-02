/**
 * Tempo moves into HealthOS (PLAN 245; owner, 2 Dec: "WE SHOULDVE PULL ALL INFO FROM IT AND MOVE IT TO HEALTHOS TO BECOME
 * ONE APP NOT 2"). What gets copied, in what order (a row's parent before it), and each row made the HealthOS user's.
 * Pure; lib/tempo-client reads Tempo and writes here.
 */

type Row = Record<string, unknown>;

/** Tempo's tables, parents first, each with its primary key (the copy skips rows already here, so it can run again). */
export const MOVE_TABLES: { t: string; pk: string; self?: string }[] = [
  { t: "settings", pk: "user_id" },
  { t: "categories", pk: "id" },
  { t: "goals", pk: "id" },
  { t: "day_hours", pk: "user_id,day" },
  { t: "recurrences", pk: "id", self: "after_id" },
  { t: "recurrence_exceptions", pk: "recurrence_id,day" },
  { t: "items", pk: "id", self: "parent_id" },
  { t: "intervals", pk: "id" },
  { t: "reminders", pk: "id" },
  { t: "musts", pk: "id" },
  { t: "must_ticks", pk: "must_id,day" },
  { t: "log_events", pk: "id" },
];

/**
 * Rows ready to insert: the new owner's, and when a row points at another of its own table (a Partial's piece at its
 * root, a habit "after" another), the one pointed at comes first. A pointer to a row that isn't there is dropped (both
 * are "on delete set null" in Tempo too).
 */
export function moveRows(rows: Row[], uid: string, self?: string): Row[] {
  const out: Row[] = rows.map((r) => ({ ...r, user_id: uid }));
  if (!self) return out;
  const byId = new Map(out.map((r) => [r.id as string, r]));
  for (const r of out) if (r[self] != null && !byId.has(r[self] as string)) r[self] = null;
  const depth = new Map<string, number>();
  const d = (r: Row, seen = new Set<string>()): number => {
    const id = r.id as string;
    if (depth.has(id)) return depth.get(id)!;
    const p = r[self] as string | null;
    if (seen.has(id)) r[self] = null; // a loop: cut it here
    if (!r[self]) { depth.set(id, 0); return 0; }
    seen.add(id);
    const v = 1 + d(byId.get(p!)!, seen);
    if (depth.has(id)) return depth.get(id)!;
    depth.set(id, v);
    return v;
  };
  return out.map((r, k) => ({ r, k, d: d(r) })).sort((a, b) => a.d - b.d || a.k - b.k).map((x) => x.r);
}

/** Batches of `n`, in order (parents sorted first land in the same batch or an earlier one). */
export const batches = <T,>(rows: T[], n: number): T[][] => Array.from({ length: Math.ceil(rows.length / n) }, (_, k) => rows.slice(k * n, k * n + n));
