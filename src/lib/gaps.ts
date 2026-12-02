/**
 * Stretches of the day with nothing logged (PLAN 247; owner, 2 Dec: "it should ask when ihave gaps in the day what was i
 * doing. i also can just skip it"). Pure: what counts as covered comes in as spans — done and running blocks, workouts,
 * sleep — and what comes out is each uncovered stretch of GAPS.minMin or more between waking (or the first thing
 * logged) and now, newest first. A stretch still going (up to now) only counts once it's GAPS.openMin long and nothing
 * is running: asking "what were you doing?" about the last ten minutes is noise.
 */

export const GAPS = { minMin: 30, openMin: 60, roundMin: 5 } as const;

export type Span = { from: number; to: number };
export type Gap = { id: string; from: number; to: number; open: boolean };

const MIN = 60_000;
const round = (t: number) => Math.round(t / (GAPS.roundMin * MIN)) * GAPS.roundMin * MIN;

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
    const from = round(a), to = open ? Math.floor(z / (GAPS.roundMin * MIN)) * GAPS.roundMin * MIN : round(z);
    if ((to - from) / MIN < (open ? GAPS.openMin : GAPS.minMin)) return;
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
