/**
 * The day re-flows (PLAN 241; owner, 2 Dec: "lets add reflow and no set times to healthos"). Tempo's engine, copied in
 * whole with its tests (lib/reflow: cascade, rehome, placement, urgency): when a block starts late, runs over, gets more
 * time or comes back from a break, everything after it moves by what it has to — gaps soak it up first, buffers shrink,
 * fixed (locked) blocks stay, a block that no longer fits before the day's end goes to No set time (or a free gap).
 * Finishing early never pulls the day up (Tempo's rule: it would put blocks behind the clock). Pure: the day in, the
 * moves out; lib/tempo-client writes them with Tempo's own apply_reflow.
 */

import { AIR_MIN } from "./reflow/cascade";
import { planEdit } from "./reflow/rehome";
import type { Item } from "./reflow/types";
import { isFree } from "./dayfacts";
import type { TempoItem } from "./tempoday";

export type Reflow = {
  moves: { id: string; start: number }[];
  shrinks: { id: string; dur: number }[];
  /** Lost their time: to No set time. */
  unplace: string[];
  /** For the note under Now: what moved where, what left the day. */
  moved: { title: string; to: number }[];
  off: string[];
};

/** What loses its time first when the day runs out of room (1 stays longest): habits, meals and breaks before tasks, tasks
 *  before work. His own priority wins (PLAN 265: a late start dropped the client edit and kept the walk). */
export const worthOf = (i: TempoItem): 1 | 2 | 3 => i.priority ?? (isFree(i) || i.recurrenceId ? 3 : i.category === "work" ? 1 : 2);

/** HealthOS's view of a Tempo block → the engine's Item. */
export function toItem(i: TempoItem, day: string): Item {
  return {
    id: i.id, day, title: i.title, category: i.category, kind: i.kind, locked: !!i.locked,
    planStart: i.planStart ?? i.start, planDur: i.planDur ?? i.dur, start: i.start, dur: i.dur,
    actualStart: i.actualStart ?? null, actualEnd: i.actualEnd ?? null, state: i.state,
    estimateMin: null, priority: worthOf(i), dueDate: i.dueDate ?? null, dueTimeMin: i.dueTimeMin ?? null, notes: i.notes ?? null,
    recurrenceId: i.recurrenceId ?? null, pomodoro: null, sort: i.start ?? 0, windowStart: i.windowStart ?? null, windowEnd: i.windowEnd ?? null,
    budgetMin: null, parentId: i.parentId ?? null, openEnded: i.openEnded, alongside: i.alongside,
  };
}

/**
 * Block `id` now runs `start`…`start + dur` (minutes from midnight). `items` is the day as it was before (the engine
 * measures how far its end moved from there). null when nothing else has to move.
 */
export function reflowAfter(items: TempoItem[], id: string, start: number, dur: number, o: { day: string; nowMin: number; dayStartMin: number; planEndMin: number }): Reflow | null {
  const before = items.map((i) => toItem(i, o.day));
  const it = before.find((i) => i.id === id);
  if (!it || it.alongside) return null;
  // a block with no time yet (started from No set time) counts as sitting at its new start with no length, so what it
  // lands on is pushed after it (Tempo's addAndReflow passes a zero-width copy for the same reason)
  const base = it.start == null ? before.map((i) => (i.id === id ? { ...i, start, dur: 0 } : i)) : before;
  const end = start + dur;
  if (end <= (base.find((i) => i.id === id)!.start ?? 0) + (base.find((i) => i.id === id)!.dur)) return null; // shorter: never pulls
  const ctx = { earliest: o.nowMin, dayStart: o.dayStartMin, planEnd: o.planEndMin, today: o.day, air: AIR_MIN };
  const { result, settled } = planEdit(base, id, (i) => ({ ...i, start, dur }), end, o.nowMin, ctx);
  if (!settled.moves.length && !result.shrinks.length && !settled.evictions.length) return null;
  const was = new Map(before.map((i) => [i.id, i]));
  return {
    moves: settled.moves, shrinks: result.shrinks, unplace: settled.evictions,
    moved: settled.moves.flatMap((m) => { const b = was.get(m.id); return b && b.start !== m.start ? [{ title: b.title, to: m.start }] : []; }),
    off: settled.evictions.map((e) => was.get(e)?.title ?? "Something"),
  };
}
