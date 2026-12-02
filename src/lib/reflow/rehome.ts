import { applyMoves, cascade, type CascadeResult } from "./cascade";
import { findSlot } from "./placement";
import type { Item } from "./types";
import { urgencyOf } from "./urgency";

/**
 * Where blocks a re-flow pushed off the day go next, and the day that re-flow produces.
 *
 * Lifted out of `useDay` so the planning half of an edit can be tested without React. The hook
 * still owns the clock and the writes; everything here is arithmetic on the items it is handed.
 */

export type RehomeContext = {
  /** Nothing is re-homed into the past: now on today, the day's start on any other day. */
  earliest: number;
  dayStart: number;
  planEnd: number;
  /** YYYY-MM-DD — urgency is measured against it. */
  today: string;
  /** Minutes of air the cascade leaves after a block (AIR_MIN in the app). */
  air?: number;
  /** Habit copies missed yesterday: never missed twice, so they hold against an equal. */
  protect?: ReadonlySet<string>;
};

/** One block that left the day so a more important one could stay. Titles, for the whisper. */
export type GaveWay = { id: string; gave: string; for: string };

/**
 * How much a block is worth keeping when the day is full: priority first (a Must over a Should
 * over a Could), and a habit missed yesterday half a step up — *"never miss twice"* — enough to
 * beat an equal, never a higher priority.
 */
export const worth = (i: Item, protect?: ReadonlySet<string>) =>
  4 - i.priority + (protect?.has(i.id) ? 0.5 : 0);

/**
 * **What gives way (8 Oct, idea 1).** The cascade drops whatever its push runs into a fixed
 * block — on 5 Oct that was Business schemes, a Must, while Checking IG (a Should) kept its
 * evening hour. So when the push costs a block its time, each less important block still ahead
 * is tried *out of the day* in turn — least worth first, among equals the latest, the order
 * Replan drops in — and the first whose absence lets the day close up around the evicted one
 * leaves instead. One block, never a chain: a Must may cost one Should, not your evening.
 */
export function cascadeGivingWay(
  items: Item[],
  anchorId: string,
  anchorEnd: number,
  planEnd: number,
  floor: number,
  air: number,
  ctx: RehomeContext,
): { result: CascadeResult; yielded: { id: string; for: string }[] } {
  /**
   * **Nothing is pushed into the night (13 Oct).** *"i added a whole day event and it basically
   * pushed all stuff over to after midnight..not good..it should recognize that these either wont
   * be completed"*. A block the push would start at or past the day's end leaves the day instead
   * — re-homed into a gap if one is left, else No set time — so a habit never spills into
   * tomorrow's hours. Fixed blocks were never moved, so they're untouched.
   */
  const pastEnd = (r: CascadeResult): CascadeResult => {
    const out = r.moves.filter((m) => m.start >= planEnd);
    if (out.length === 0) return r;
    const gone = new Set(out.map((m) => m.id));
    return { ...r, moves: r.moves.filter((m) => !gone.has(m.id)), evictions: [...r.evictions, ...gone] };
  };
  /**
   * **Alongside (GG3, 13 Oct).** *"…or stack w other big task"*. An all-day event set alongside
   * sits beside the day: it is not in the flow at all — it pushes nothing when it's added or runs
   * long, and nothing is pushed around it.
   */
  const anchorItem = items.find((i) => i.id === anchorId);
  if (anchorItem?.alongside) items = [anchorItem];
  else items = items.filter((i) => !i.alongside);
  const run = (list: Item[]) => pastEnd(cascade(list, anchorId, anchorEnd, planEnd, floor, air));
  let result = run(items);
  if (anchorItem?.alongside) return { result: { ...result, moves: [], evictions: [], shrinks: [] }, yielded: [] };
  const yielded: { id: string; for: string }[] = [];
  let pool = items;
  const byWorth = (ids: string[]) =>
    ids
      .map((id) => pool.find((i) => i.id === id))
      .filter((i): i is Item => !!i)
      .sort((a, b) => worth(b, ctx.protect) - worth(a, ctx.protect));
  for (const lost of byWorth(result.evictions)) {
    if (!result.evictions.includes(lost.id)) continue;
    const candidates = pool
      .filter(
        (v) =>
          v.id !== anchorId && v.id !== lost.id && v.state === "planned" && !v.locked &&
          v.kind !== "buffer" && v.start !== null && v.start >= ctx.earliest &&
          worth(v, ctx.protect) < worth(lost, ctx.protect),
      )
      .sort((a, b) => worth(a, ctx.protect) - worth(b, ctx.protect) || b.start! - a.start!);
    for (const v of candidates) {
      const without = pool.filter((i) => i.id !== v.id);
      const tried = run(without);
      // A clean trade only: nothing that kept its time loses it because of the swap.
      if (tried.evictions.includes(lost.id) || tried.evictions.some((e) => !result.evictions.includes(e))) continue;
      pool = without;
      result = { ...tried, evictions: [...tried.evictions, v.id] };
      yielded.push({ id: v.id, for: lost.title });
      break;
    }
  }
  return { result, yielded };
}

/**
 * Evicted blocks, most pressing first, each given the first gap on `base` that fits it.
 *
 * **`base` must be the day as it will be after the edit.** Handing it the day from before meant a
 * block pushed out by a lengthened one was re-homed into the very time the edit had just claimed.
 */
export function rehome(
  base: Item[],
  result: CascadeResult,
  ctx: RehomeContext,
  yielded: { id: string; for: string }[] = [],
) {
  if (result.evictions.length === 0) {
    return { moves: result.moves, evictions: result.evictions, rehomed: [] as string[], gaveWay: [] as GaveWay[] };
  }
  const settled = applyMoves(base, result.moves, result.shrinks, []);
  const dropped = new Set(result.evictions);
  const busy = settled
    .filter((i) => i.start !== null && i.state !== "skipped" && !dropped.has(i.id) && !i.alongside)
    .map((i) => ({ start: i.start!, dur: i.dur }));

  const earliest = ctx.earliest;
  const pressure = (i: Item) =>
    urgencyOf(
      { dueDate: i.dueDate, dueTimeMin: i.dueTimeMin, estimateMin: i.dur, priority: i.priority },
      ctx.today,
      earliest,
    ).score;

  const queue = result.evictions
    .map((id) => base.find((i) => i.id === id))
    .filter((i): i is Item => !!i)
    .sort((a, b) => pressure(b) - pressure(a));

  const moves = [...result.moves];
  const evictions: string[] = [];
  const rehomed: string[] = [];
  for (const it of queue) {
    const found = findSlot(
      busy,
      it.dur,
      { from: it.windowStart, to: it.windowEnd },
      { from: ctx.dayStart, to: ctx.planEnd },
      earliest,
    );
    if (found) {
      moves.push({ id: it.id, start: found.start });
      busy.push({ start: found.start, dur: it.dur });
      busy.sort((a, b) => a.start - b.start);
      rehomed.push(it.title);
    } else {
      evictions.push(it.id);
    }
  }
  // Said only of a block that really left: one re-homed elsewhere just "moved later".
  const gaveWay = yielded
    .filter((y) => evictions.includes(y.id))
    .map((y) => ({ id: y.id, gave: base.find((i) => i.id === y.id)?.title ?? "Something", for: y.for }));
  return { moves, evictions, rehomed, gaveWay };
}

/**
 * What giving block `id` a new end at `anchorEnd` does to the day: the cascade, the day with the
 * edit applied, and where anything it evicted lands — re-homed against the *edited* day.
 */
export function planEdit(
  items: Item[],
  id: string,
  local: (i: Item) => Item,
  anchorEnd: number,
  floorNow: number,
  ctx: RehomeContext,
) {
  const { result, yielded } = cascadeGivingWay(items, id, anchorEnd, ctx.planEnd, floorNow, ctx.air ?? 0, ctx);
  const afterEdit = items
    .map((i) => (i.id === id ? local(i) : i))
    .sort((a, b) => (a.start ?? 1e9) - (b.start ?? 1e9));
  return { result, afterEdit, settled: rehome(afterEdit, result, ctx, yielded) };
}

/**
 * **A block dropped by hand pushes what it lands on (29 Oct).** *"When i pull a task where another
 * task already is it should push the other task down to let the new task fit before it"*. Planned
 * from the block's *new* place, not its old one: dragged up from 16:00 onto 13:00, the cascade
 * only looked past 16:00 and left the 13:00 block underneath. Anything it lands on that can move
 * (planned, not fixed) goes after it; fixed blocks and things already under way stay.
 */
export function planDrop(
  items: Item[],
  id: string,
  start: number,
  dur: number,
  floorNow: number,
  ctx: RehomeContext,
) {
  const end = start + dur;
  const movable = (i: Item) => i.state === "planned" && !i.locked && i.kind !== "buffer" && !i.alongside;
  const forCascade = items.map((i) => {
    if (i.id === id) return { ...i, start, dur: 0 };
    // Landed on mid-way: it counts as starting where the dropped one does, so it's pushed after.
    if (i.start !== null && movable(i) && i.start < start && i.start + i.dur > start) return { ...i, start };
    return i;
  });
  const { result, yielded } = cascadeGivingWay(forCascade, id, end, ctx.planEnd, floorNow, ctx.air ?? 0, ctx);
  const afterEdit = items
    .map((i) => (i.id === id ? { ...i, start, dur, planStart: start, planDur: dur } : i))
    .sort((a, b) => (a.start ?? 1e9) - (b.start ?? 1e9));
  return { result, afterEdit, settled: rehome(afterEdit, result, ctx, yielded) };
}
