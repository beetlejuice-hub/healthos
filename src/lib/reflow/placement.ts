/**
 * Where a loose thing could go.
 *
 * A loose item has a day but no time (`start === null`), plus a window saying where the engine
 * may put it. This finds the gap. It never places anything — it answers a question and hands
 * back what it found, including *whether it had to look outside the window*, which is the fact
 * the whole feature turns on:
 *
 *   > If it must be placed outside its window, the app asks first. It never just does it.
 *
 * An engine that silently drops your 20-minute chore at 22:15 because that is where it fit is
 * one you stop trusting after the first time. One that says "this won't fit before 18:00 — put
 * it at 19:15?" stays honest, and honest is the only way automatic placement survives contact
 * with a real day.
 *
 * Pure, so the arithmetic is testable without a DOM (PLAN.md §3.3).
 */


export type Busy = { start: number; dur: number };

export type Window = {
  /** Null means "the day's own start" — an untouched chore may go anywhere. */
  from: number | null;
  to: number | null;
};

export type Placement = {
  start: number;
  /** False when nothing inside the window could hold it, so this needs asking about first. */
  inWindow: boolean;
};

/** Free stretches between `from` and `to`, given what is already on the day. */
export function gapsIn(busy: Busy[], from: number, to: number): Array<[number, number]> {
  if (to <= from) return [];

  const spans = busy
    .map((b) => [b.start, b.start + b.dur] as [number, number])
    .filter(([s, e]) => e > from && s < to)
    .sort((a, b) => a[0] - b[0]);

  // Merged first: two overlapping blocks must not leave a phantom gap between them.
  const merged: Array<[number, number]> = [];
  for (const [s, e] of spans) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }

  const gaps: Array<[number, number]> = [];
  let cursor = from;
  for (const [s, e] of merged) {
    if (s > cursor) gaps.push([cursor, Math.min(s, to)]);
    cursor = Math.max(cursor, e);
    if (cursor >= to) break;
  }
  if (cursor < to) gaps.push([cursor, to]);

  return gaps.filter(([s, e]) => e > s);
}

/**
 * @param busy    everything already placed on the day
 * @param dur     how long the loose item needs
 * @param win     where it may go; nulls fall back to the day's bounds
 * @param day     the day's own bounds, used for the fallback search
 * @param earliest never place before this — "now" on today, the day's start otherwise
 */
export function findSlot(
  busy: Busy[],
  dur: number,
  win: Window,
  day: { from: number; to: number },
  earliest: number,
): Placement | null {
  const wFrom = Math.max(win.from ?? day.from, earliest);
  const wTo = win.to ?? day.to;

  // Earliest that fits, not best-fit: a chore should land at the next opportunity rather than
  // being saved for the perfectly-sized hole later on. Best-fit is right when packing a day;
  // first-fit is right when the question is "when can I get this out of the way".
  for (const [s, e] of gapsIn(busy, wFrom, wTo)) {
    if (e - s >= dur) return { start: s, inWindow: true };
  }

  // Nothing inside the window. Look across the rest of the day so there is something concrete
  // to offer — "it doesn't fit" alone is a dead end, and the answer is nearly always "then
  // when?".
  for (const [s, e] of gapsIn(busy, Math.max(day.from, earliest), day.to)) {
    if (e - s >= dur) return { start: s, inWindow: false };
  }

  return null;
}
