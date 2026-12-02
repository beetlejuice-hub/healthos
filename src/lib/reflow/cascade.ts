import type { Item } from "./types";

/**
 * The day re-flows when reality moves. This is P0's **naive** cascade (PLAN.md §7): everything
 * after the thing that moved slides by the same amount, and it stops dead at a locked block
 * rather than guessing. Buffer absorption and the gap shuffle are P1 — this deliberately does
 * the honest, obvious thing and reports what it couldn't solve.
 *
 * Pure. Returns moves; never mutates, never writes, never drops anything.
 */

export type Move = { id: string; start: number };
/** A buffer that gave up minutes so the rest of the day didn't have to move. */
export type Shrink = { id: string; dur: number };

/** A buffer never shrinks below this — at zero it should disappear, not become a sliver. */
export const MIN_BUFFER = 0;

export type CascadeResult = {
  moves: Move[];
  /**
   * Blocks that no longer fit anywhere and have lost their time (`start = null`).
   *
   * They are not deleted and not silently stacked on top of an appointment — they go back to
   * the no-set-time strip, where they sort by urgency and are one tap from being placed again.
   * When a day genuinely cannot hold everything, saying so is the honest answer; the day it
   * used to draw, with lunch sitting inside a locked client call, was a lie about capacity.
   */
  evictions: string[];
  /** Buffers consumed by an overrun, before anything was moved (PLAN.md §5 rule 3). */
  shrinks: Shrink[];
  /** How many minutes the buffers absorbed. The day never felt these. */
  absorbed: number;
  /** The locked block the cascade ran into, if any. Nothing past it was moved. */
  blockedBy: Item | null;
  /** How far past the planned end of day the tail now runs. `0` when it still fits. */
  overflow: number;
  /** Signed minutes everything shifted by. Negative = the day pulled earlier. */
  delta: number;
};

const EMPTY: CascadeResult = {
  moves: [], evictions: [], shrinks: [], absorbed: 0, blockedBy: null, overflow: 0, delta: 0,
};

/**
 * @param items    every item on the day (order irrelevant; unscheduled ones are ignored)
 * @param anchorId the block that just moved or changed length
 * @param anchorEnd where that block now actually ends, in minutes from midnight
 * @param planEnd  the soft end of the day — advisory only, used to report overflow
 * @param floor    the earliest minute anything may be placed at. On today this is the clock;
 *                 on any other day there is no such thing, so it defaults to none.
 *
 * **The floor exists because this function had no idea what time it was.** Finishing a block
 * early pulls the day up by `delta`, and nothing clamped the result to the current minute — so
 * closing a block whose recorded end was hours ago dragged the entire remaining day back to
 * that recorded end (B1's 3h13m yank), and a small pull could land the next block three minutes
 * *behind* the clock, where it was instantly drawn as missed (B10). One `Math.max` closes the
 * whole family (S1).
 */
/**
 * **Air between blocks** (owner, 2 Oct: *"Lets try B, everywhere"* · *"5 min"* · *"maybe it
 * should be the buffer...? makes sense no?"*). When the engine moves a block it leaves this much
 * after the block before it — a fixed one included — so a pushed day is never back to back. It
 * comes out of the buffer: a buffer being pushed already gives up the minutes.
 */
export const AIR_MIN = 5;

/** The next 5-minute mark at or after `m` (C2). */
export const roundUp5 = (m: number): number => Math.ceil(m / 5) * 5;

export function cascade(
  items: Item[],
  anchorId: string,
  anchorEnd: number,
  planEnd: number,
  floor = -Infinity,
  /** Minutes to leave after the block before — `AIR_MIN` in the app, 0 in older tests. */
  air = 0,
): CascadeResult {
  const scheduled = items
    // Skipped blocks hold no ground. Deciding not to do your reading tonight has to actually
    // free 21:30, or "skip" means nothing but a greyed-out rectangle still shoving the rest of
    // the evening around — the owner's "so no conflicting events".
    .filter((i) => i.start !== null && i.state !== "skipped")
    .sort((a, b) => a.start! - b.start!);

  const anchor = scheduled.find((i) => i.id === anchorId);
  if (!anchor) return EMPTY;

  const delta = anchorEnd - (anchor.start! + anchor.dur);
  if (delta === 0) return EMPTY;

  // Only things still ahead of the anchor can move. A block that already happened is a fact,
  // and facts don't slide (PLAN.md §5 rule 1).
  //
  // A locked block is kept in this list even if an earlier re-flow has already shoved an
  // unlocked block past its start minute — otherwise a run of small `+15m` extends walks a task
  // straight through an appointment (each pass nudges it further, and once its start passes the
  // lock's, a plain `>= anchorEnd` threshold filters the lock out of the walk). But only while
  // the lock is still *ahead*: one whose whole window is already behind where the anchor now
  // ends is history, not a wall, and treating it as one produces a phantom "stopped at <a
  // meeting that finished an hour ago>" (PLAN.md §5 rule 2 — locked blocks are walls, but a
  // wall behind you is just a fact).
  const anchorEndPlanned = anchor.start! + anchor.dur;
  const after = scheduled.filter((i) => {
    if (i.id === anchorId) return false;
    /**
     * Finished is a fact, and facts don't slide (PLAN.md §5 rule 1) — and so is the thing you
     * are doing right now.
     *
     * Both used to be excluded *implicitly*, because a done block is behind you and a running
     * one starts before the anchor, so the old `start >= anchorEndPlanned` test never reached
     * either. The end test below deliberately reaches back across the anchor, which took that
     * guarantee away: editing a 15-minute block at 09:30 while the 08:00–10:00 block is running
     * would now put the running block in the walk and slide it out from under the timer.
     */
    if (i.state === "done" || i.state === "running") return false;
    /**
     * Neither does a block the clock has already gone past.
     *
     * "Take vitamins", missed at 07:50, was quietly pushed to 08:00 by an unrelated `+15m` and
     * stopped being missed (B17). Missed is derived from the clock and never recorded, so a
     * re-flow could rewrite what you failed to do — and, worse, lift the block out of the ✓/×
     * queue that exists to let you answer for it, without you having answered anything.
     *
     * Only ever true on today, where `floor` is the clock. On any other day there is no
     * "already gone" and this is inert.
     */
    if (i.start! + i.dur <= floor) return false;
    // A locked block that has already finished by the time the anchor now ends is history, not
    // a wall — treating it as one is what put a phantom "· stopped at <this morning's standup>"
    // on a Done that moved nothing.
    if (i.locked && i.start! + i.dur <= anchorEnd) return false;
    /**
     * **Ends after the anchor, not starts after it.**
     *
     * This asked `i.start! >= anchorEndPlanned`, so a block overlapping the anchor was not in
     * the walk at all — the one block that *must* move was the only one that never did. Adding
     * a locked Barber at 20:00–20:45 left Dinner (19:30–20:15) sitting inside it and shoved
     * Reading, at 21:30 and entirely innocent, past the end of the day (B11).
     *
     * A block that starts before `anchorEndPlanned` and ends after it is, by definition,
     * overlapping the anchor — that is a clash to resolve, not history to leave alone.
     */
    return i.start! + i.dur > anchorEndPlanned || (i.locked && i.start! >= anchor.start!);
  });

  /**
   * One pass, one cursor. Everything ahead is walked in order and each block is placed at the
   * first minute it may legally start — `cursor` — and never earlier than the day intended.
   *
   * Two things soak up an overrun before your evening feels it, and they are the same
   * mechanism seen twice:
   *
   * 1. **Empty time.** A block gives way only once the thing before it has actually run into
   *    it. A 30-minute overrun with a free half-hour ahead moves *nothing*; the hole pays.
   *    Gaps you left, and slots a skip handed back, are both spent this way.
   * 2. **Buffers** (PLAN.md §5 rule 3). A buffer that gets pushed keeps its **end** where it
   *    was and gives up the difference, so a 1h buffer meeting a 15m overrun becomes 45m and
   *    nothing past it moves at all — exactly what the owner described.
   *
   * Doing this in one pass is what makes absorption honest. The two used to be separate, and a
   * buffer was drained up front against the raw delta — so a 07:30 overrun with two empty hours
   * behind it still quietly ate the 21:00 buffer for an overrun the morning had already
   * swallowed. A buffer now only ever pays for an overrun that genuinely reaches it.
   *
   * The directions are deliberately asymmetric. Running **long** pushes to `cursor` and no
   * further. Finishing **early** pulls the day up by `delta`, because the space the anchor just
   * freed is space you were going to use — but it may only ever close its own gap, never
   * compact one you put there on purpose, and it never inflates a buffer.
   */
  const pull = Math.min(delta, 0);

  const shrinks: Shrink[] = [];
  const moves: Move[] = [];
  const evictions: string[] = [];
  // Walls, including ones the anchor has already been grown past. A block shoved forward has to
  // be checked against every appointment, not just the next one.
  const walls = scheduled.filter((i) => i.locked && i.id !== anchorId);
  let blockedBy: Item | null = null;
  let absorbed = 0;
  let cursor = Math.max(anchorEnd, floor);
  // Air is owed after a block, not after "now" or a buffer (which is slack already).
  let owed = anchorEnd >= floor && anchor.kind !== "buffer" ? air : 0;

  for (const item of after) {
    if (item.locked) {
      // A wall keeps its time — moving a locked block is the one thing this engine may never
      // do. The day resumes on the far side of it rather than stopping dead, so work after an
      // appointment still re-flows instead of being abandoned mid-day.
      if (cursor > item.start!) blockedBy = item;
      if (item.start! + item.dur >= cursor) owed = air;
      cursor = Math.max(cursor, item.start! + item.dur);
      continue;
    }

    let next = Math.max(item.start! + pull, item.kind === "buffer" ? cursor : cursor + owed, floor);
    // A block the engine moves lands on a 5-minute mark (C2, owner: "round") — 18:13 is noise
    // nobody chose. Up, never down, so it never lands before it may start. Buffers keep their
    // exact shrink below.
    if (item.kind !== "buffer" && next !== item.start!) next = roundUp5(next);
    let width = item.dur;

    // Only a buffer being *pushed* absorbs. Finishing early hands the time back to the day
    // rather than silently inflating the slack you set aside.
    if (item.kind === "buffer" && next > item.start!) {
      const end = item.start! + item.dur;
      width = Math.max(MIN_BUFFER, end - next);
      if (width !== item.dur) {
        shrinks.push({ id: item.id, dur: width });
        absorbed += item.dur - width;
      }
    }

    /**
     * Would it now sit on top of an appointment? Then it has nowhere to be.
     *
     * This is the case that used to double-book: the block was pushed to the first free minute,
     * which happened to be the start of a locked block, and placed there anyway. The engine
     * reported "stopped at Client call" and then drew lunch straight through it.
     *
     * It loses its time instead (owner's call, 10 Sept). `cursor` is deliberately left where it
     * was — an evicted block occupies nothing, so whatever follows may still take the space.
     */
    const hit = walls.find((w) => next < w.start! + w.dur && next + width > w.start!);
    if (hit) {
      evictions.push(item.id);
      blockedBy = blockedBy ?? hit;
      continue;
    }

    // A buffer eaten to nothing is leaving the day, so don't bother repositioning it — that
    // would be a database write for a row that is about to vanish.
    if (next !== item.start! && width > 0) moves.push({ id: item.id, start: next });
    cursor = next + width;
    owed = item.kind === "buffer" ? 0 : air;
  }

  const shrunk = new Map(shrinks.map((x) => [x.id, x.dur]));
  const tail = Math.max(
    cursor,
    ...scheduled
      .filter((i) => !evictions.includes(i.id))
      .map((i) => {
        const moved = moves.find((m) => m.id === i.id);
        return (moved ? moved.start : i.start!) + (shrunk.get(i.id) ?? i.dur);
      }),
  );

  return {
    moves,
    evictions,
    shrinks,
    absorbed,
    blockedBy,
    overflow: Math.max(0, tail - planEnd),
    delta,
  };
}

/** Apply a cascade's moves and shrinks to a list, for optimistic local state. */
export function applyMoves(
  items: Item[],
  moves: Move[],
  shrinks: Shrink[] = [],
  evictions: string[] = [],
): Item[] {
  if (moves.length === 0 && shrinks.length === 0 && evictions.length === 0) return items;
  const start = new Map(moves.map((m) => [m.id, m.start]));
  const dur = new Map(shrinks.map((x) => [x.id, x.dur]));
  const evicted = new Set(evictions);
  return items
    // Losing its time is all that happens: the block itself is untouched, so it keeps its
    // title, length, category and deadline and lands in the no-set-time strip ready to be
    // placed again. `planStart` is deliberately left alone — the morning's intention is still
    // a fact about the day, and it is what "reset to plan" puts back.
    .map((i) => (evicted.has(i.id) ? { ...i, start: null } : i))
    .map((i) =>
      start.has(i.id) || dur.has(i.id)
        ? { ...i, start: start.get(i.id) ?? i.start, dur: dur.get(i.id) ?? i.dur }
        : i,
    )
    // A buffer eaten to nothing is *spent*, not gone: it parks at the minimum and goes
    // skipped, so capacity ignores it, the timeline hides it, and the day still remembers it
    // already had its slack.
    .map((i) =>
      i.kind === "buffer" && i.dur <= 0
        ? { ...i, dur: 5, state: "skipped" as const }
        : i,
    )
    .sort((a, b) => (a.start ?? 1e9) - (b.start ?? 1e9));
}
