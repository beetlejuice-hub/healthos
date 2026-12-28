/**
 * Stretches of the day with nothing logged (PLAN 247; owner, 2 Dec: "it should ask when ihave gaps in the day what was i
 * doing. i also can just skip it"). Pure: what counts as covered comes in as spans — done and running blocks, workouts,
 * sleep — and what comes out is each uncovered stretch of GAPS.minMin or more between waking (or the first thing
 * logged) and now, newest first. A stretch still going (up to now) only counts once it's GAPS.openMin long and nothing
 * is running: asking "what were you doing?" about the last ten minutes is noise.
 */

import type { Block } from "./dayline";
import type { Workout } from "./types";
import { MIN } from "./time";

export const GAPS = { minMin: 30, openMin: 60, roundMin: 5 } as const;

export type Span = { from: number; to: number };
export type Gap = { id: string; from: number; to: number; open: boolean; before?: string; after?: string };

/** Use the timeline's real activity, including local timers. A plan alone is not evidence of work. */
export function dayGaps(blocks: Block[], workouts: Pick<Workout, "startedAt" | "endedAt">[], sleep: Span[], morning: number, wake: number | null, now: number, skipped?: string[]) {
  const covered: (Span & { title: string })[] = [];
  function add(from: number, end: number | null, title: string) {
    const to = Math.min(end ?? now, now);
    if (from >= Math.min(morning, wake ?? morning) && from < to) covered.push({ from, to, title });
  }
  for (const b of blocks) if (b.state === "done" || b.state === "running") add(b.from, b.to, b.title);
  for (const w of workouts) add(w.startedAt, w.endedAt, "Workout");
  // An overnight sleep must never start the clock at midnight.
  const start = wake ?? (covered.length ? Math.min(...covered.map((b) => b.from)) : null);
  if (start == null) return [];
  const spans = [...covered, ...sleep.map((s) => ({ ...s, title: "Sleep" }))];
  return gapsOf(spans, start, now, false, skipped).map((g) => ({
    ...g,
    before: spans.find((s) => Math.ceil(s.to / MIN) * MIN === g.from)?.title,
    after: g.open ? undefined : spans.find((s) => Math.floor(s.from / MIN) * MIN === g.to)?.title,
  }));
}

/**
 * @param covered what's accounted for (any order, may overlap); a running block's span ends at `now`.
 * @param start where the day starts counting: waking, else the first covered span; null → nothing to ask.
 * @param running something is running now (a stretch up to now isn't a gap then).
 * @param skipped gap ids waved away (Skip): never asked again.
 */
export function gapsOf(covered: Span[], start: number | null, now: number, running: boolean, skipped: string[] = []): Gap[] {
  const first = covered.length ? Math.min(...covered.map((s) => s.from)) : null;
  const from0 = start ?? first;
  if (from0 == null || from0 >= now) return [];
  const spans = covered.map((s) => ({ from: Math.max(s.from, from0), to: Math.min(s.to, now) })).filter((s) => s.to > s.from).sort((a, b) => a.from - b.from);
  const out: Gap[] = [];
  let cur = from0;
  const push = (a: number, z: number, open: boolean) => {
    if (z - a < (open ? GAPS.openMin : GAPS.minMin) * MIN) return;
    // The editor uses whole minutes. Round inward so saving never clips a neighbour.
    const from = Math.ceil(a / MIN) * MIN, step = open ? GAPS.roundMin * MIN : MIN;
    const to = Math.floor(z / step) * step;
    const id = `gap:${from}`;
    if (!skipped.includes(id)) out.push({ id, from, to, open });
  };
  for (const s of spans) {
    if (s.from > cur) push(cur, s.from, false);
    cur = Math.max(cur, s.to);
  }
  if (!running && now > cur) push(cur, now, true);
  return out.reverse();
}
