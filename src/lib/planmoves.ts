/**
 * Moving the plan around by hand (PLAN 264; owner, 25 Dec: "it should be easy to change and add tasks, and move them
 * around, start something else etc"). Every move answers the same way: which blocks change and how, what to say about it,
 * and how to put it back. A dropped block pushes what it lands on (lib/reflow planDrop), fixed blocks and what's running
 * stay, gaps soak the push up first, and what can't fit before the day's end loses its time — never its place in the list.
 * Pure: lib/tempo-client writes a Change with one call and shows it before the server answers.
 */

import { toItem } from "./dayflow";
import { AIR_MIN, roundUp5 } from "./reflow/cascade";
import { planDrop } from "./reflow/rehome";
import type { TempoItem } from "./tempoday";

export type Day = { day: string; /** The clock on today; null on another day (nothing there is past). */ nowMin: number | null; dayStartMin: number; planEndMin: number };
/** One block's new place. Left out: as it was. `start` null: no set time. `plan`: he moved it himself, so the plan moves too. */
export type Put = { id: string; start?: number | null; dur?: number; state?: TempoItem["state"]; plan?: number | null; planDur?: number | null; /** Another day's or no day's task, brought to this one. */ day?: string | null };
export type Change = { put: Put[]; /** What it pushed, and what lost its time, by name. */ moved: { title: string; to: number }[]; off: string[] };

const endOf = (i: TempoItem) => (i.start ?? 0) + i.dur;
/** A block that can be moved around: planned and not fixed. */
export const canMove = (i: TempoItem) => i.state === "planned" && !i.locked && i.kind === "task";
/** Its time has gone by and it never started. */
export const isMissed = (i: TempoItem, nowMin: number | null) => nowMin != null && i.kind === "task" && !i.alongside && i.state === "planned" && i.start != null && i.start + Math.max(i.dur, 15) <= nowMin;

/** What holds its ground when something lands on it: fixed blocks and the one running (it holds until now at least). */
function walls(items: TempoItem[], not: string[], d: Day): { from: number; to: number }[] {
  return items.filter((i) => !not.includes(i.id) && i.start != null && !i.alongside && (i.state === "running" || (i.locked && i.state === "planned")))
    .map((i) => ({ from: i.start!, to: i.state === "running" ? Math.max(endOf(i), d.nowMin ?? 0) : endOf(i) })).sort((a, b) => a.from - b.from);
}
/** The first minute at or after `start` where `dur` minutes don't sit on a wall. */
function clear(start: number, dur: number, w: { from: number; to: number }[]): number {
  let s = start;
  for (const x of w) if (s < x.to && s + dur > x.from) s = roundUp5(x.to);
  return s;
}

/** Put block `id` at `start` (its own length, or `dur`): what it lands on goes after it. null: nothing changes. */
export function dropAt(items: TempoItem[], id: string, start: number, d: Day, dur?: number): Change | null {
  const it = items.find((i) => i.id === id);
  if (!it) return null;
  const len = dur ?? it.dur, at = it.alongside ? start : clear(Math.max(0, start), len, walls(items, [id], d));
  if (at === it.start && len === it.dur) return null;
  const own: Put = { id, start: at, plan: at, ...(len !== it.dur ? { dur: len, planDur: len } : {}) };
  if (it.alongside) return { put: [own], moved: [], off: [] };
  const all = items.map((i) => toItem(i, d.day)), from = d.nowMin ?? d.dayStartMin;
  const { result, settled } = planDrop(all, id, at, len, d.nowMin ?? -Infinity, { earliest: from, dayStart: d.dayStartMin, planEnd: d.planEndMin, today: d.day, air: AIR_MIN });
  const name = (x: string) => items.find((i) => i.id === x)?.title ?? "Something";
  const moves = settled.moves.filter((m) => m.id !== id && items.find((i) => i.id === m.id)?.start !== m.start), off = settled.evictions.filter((x) => x !== id);
  return {
    put: [own, ...moves.map((m) => ({ id: m.id, start: m.start })), ...off.map((x) => ({ id: x, start: null })),
      // a buffer eaten to nothing is parked (5 min, skipped), not zeroed — Tempo's AB14
      ...result.shrinks.map((s) => (s.dur <= 0 ? { id: s.id, dur: 5, state: "skipped" as const } : { id: s.id, dur: s.dur }))],
    moved: moves.map((m) => ({ title: name(m.id), to: m.start })), off: off.map(name),
  };
}

/** A little earlier or later. Earlier stops at the block before it (or now) — it never jumps over one. */
export function nudge(items: TempoItem[], id: string, by: number, d: Day): Change | null {
  const it = items.find((i) => i.id === id);
  if (!it || it.start == null) return null;
  if (by >= 0) return dropAt(items, id, it.start + by, d);
  const before = items.filter((i) => i.id !== id && i.start != null && !i.alongside && i.kind !== "buffer" && (i.state === "planned" || i.state === "running") && !isMissed(i, d.nowMin) && i.start < it.start!);
  const floor = Math.max(0, d.nowMin == null ? 0 : roundUp5(d.nowMin), ...before.map(endOf)), at = Math.max(floor, it.start + by);
  return at < it.start ? dropAt(items, id, at, d) : null;
}

/** A lined-up task (no time yet, missed, or from another day) put on this day at `start`. */
export function placeOn(items: TempoItem[], it: TempoItem, start: number, d: Day): Change | null {
  const here = items.some((i) => i.id === it.id), c = dropAt(here ? items : [...items, { ...it, start: null, state: "planned" }], it.id, start, d);
  if (c && it.day !== d.day) c.put = c.put.map((p) => (p.id === it.id ? { ...p, day: d.day } : p));
  return c;
}

/** Two blocks trade places: the later one starts where the earlier did, the earlier one ends where the later did, and
 *  what's between slides by the difference. Around a fixed block each just drops into the other's time. */
export function swap(items: TempoItem[], a: string, b: string, d: Day): Change | null {
  let x = items.find((i) => i.id === a), y = items.find((i) => i.id === b);
  if (!x || !y || x.start == null || y.start == null || x.id === y.id || !canMove(x) || !canMove(y)) return null;
  if (x.start > y.start) [x, y] = [y, x];
  const sx = x.start!, sy = y.start!, first = d.nowMin == null ? sx : Math.max(sx, Math.min(roundUp5(d.nowMin), sy)), by = y.dur - x.dur + (first - sx);
  const between = items.filter((i) => i.id !== x!.id && i.id !== y!.id && i.start != null && !i.alongside && i.state !== "skipped" && i.state !== "done" && i.start < sy + y!.dur && endOf(i) > first);
  const last = sy + by;
  if (sy >= endOf(x) && last >= first + y.dur && between.every((i) => canMove(i) || by === 0)) return {
    put: [{ id: y.id, start: first, plan: first }, ...(by ? between.map((i) => ({ id: i.id, start: i.start! + by })) : []), { id: x.id, start: last, plan: last }],
    moved: by ? between.map((i) => ({ title: i.title, to: i.start! + by })) : [], off: [],
  };
  // no room for the later one before the fixed block: it stays, and the earlier one goes after it
  const one = dropAt(items.map((i) => (i.id === x!.id ? { ...i, start: null } : i)), y.id, first, d) ?? { put: [], moved: [], off: [] };
  const mid = apply(items, one), two = dropAt(mid.map((i) => (i.id === x!.id ? { ...i, start: null } : i)), x.id, one.put.length ? sy : sy + y.dur, d);
  return two ? join(items, one, two, [x.id, y.id]) : null;
}

/** The rest of the day, `by` minutes later: the next block moves, and what follows only as far as it has to. */
export function pushRest(items: TempoItem[], by: number, d: Day): Change | null {
  const next = items.filter((i) => canMove(i) && !i.alongside && i.start != null && !isMissed(i, d.nowMin)).sort((p, q) => p.start! - q.start!)[0];
  return next ? dropAt(items, next.id, roundUp5(Math.max(next.start!, d.nowMin ?? 0) + by), d) : null;
}

/**
 * Slipped? What was missed goes into the free time that's left: the day's main thing first, then tasks by how much they
 * matter, then habits, each in the first gap it fits. Nothing still planned is moved. What fits nowhere loses its time.
 */
export function fitRest(items: TempoItem[], d: Day, mainId?: string): Change | null {
  if (d.nowMin == null) return null;
  const missed = items.filter((i) => isMissed(i, d.nowMin) && !i.locked);
  if (!missed.length) return null;
  const rank = (i: TempoItem) => (i.id === mainId ? 0 : i.recurrenceId ? 20 : 10) + (i.priority ?? 2);
  const order = [...missed].sort((a, b) => rank(a) - rank(b) || a.start! - b.start!);
  const busy = items.filter((i) => !missed.includes(i) && i.start != null && !i.alongside && i.kind !== "buffer" && (i.state === "planned" || i.state === "running"))
    .map((i) => ({ from: i.start!, to: i.state === "running" ? Math.max(endOf(i), d.nowMin!) : endOf(i) }));
  const put: Put[] = [], moved: Change["moved"] = [], off: string[] = [];
  for (const i of order) {
    let s = roundUp5(d.nowMin);
    for (const b of [...busy].sort((a, c) => a.from - c.from)) if (s < b.to + AIR_MIN && s + i.dur > b.from) s = roundUp5(b.to + AIR_MIN);
    if (s + i.dur > d.planEndMin) { put.push({ id: i.id, start: null, plan: null }); off.push(i.title); continue; }
    put.push({ id: i.id, start: s, plan: s }); moved.push({ title: i.title, to: s }); busy.push({ from: s, to: s + i.dur });
  }
  return { put, moved: moved.sort((a, b) => a.to - b.to), off };
}

const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** What it pushed, in a few words for the Undo line: "Lunch now 14:35", "3 others moved", "Read has no time now". */
export function sayPushed(c: Pick<Change, "moved" | "off">): string {
  const m = c.moved.length === 1 ? `${c.moved[0].title} now ${clock(c.moved[0].to)}` : c.moved.length ? `${c.moved.length} others moved` : "";
  const o = c.off.length === 1 ? `${c.off[0]} has no time now` : c.off.length ? `${c.off.length} have no time now` : "";
  return [m, o].filter(Boolean).join(", ");
}

/** The day with a change made. */
export function apply(items: TempoItem[], c: Pick<Change, "put">): TempoItem[] {
  const by = new Map(c.put.map((p) => [p.id, p]));
  return items.map((i) => {
    const p = by.get(i.id); if (!p) return i;
    return { ...i, ...(p.start !== undefined ? { start: p.start } : {}), ...(p.dur !== undefined ? { dur: p.dur } : {}), ...(p.state ? { state: p.state } : {}),
      ...(p.plan !== undefined ? { planStart: p.plan } : {}), ...(p.planDur !== undefined ? { planDur: p.planDur } : {}), ...(p.day !== undefined ? { day: p.day ?? undefined } : {}) };
  });
}
/** What puts it all back as it was in `items`. */
export function undoOf(items: TempoItem[], c: Pick<Change, "put">): Change {
  return { moved: [], off: [], put: c.put.flatMap((p) => {
    const i = items.find((x) => x.id === p.id); if (!i) return [];
    return [{ id: i.id, ...(p.start !== undefined ? { start: i.start } : {}), ...(p.dur !== undefined ? { dur: i.dur } : {}), ...(p.state ? { state: i.state } : {}),
      ...(p.plan !== undefined ? { plan: i.planStart ?? null } : {}), ...(p.planDur !== undefined ? { planDur: i.planDur ?? null } : {}), ...(p.day !== undefined ? { day: i.day ?? null } : {}) }];
  }) };
}
/** What a start did to the rest of the day (lib/dayactions): the others whose place or length changed, by name, and the
 *  change that puts them back. Null: nothing else moved. */
export function movedBy(before: TempoItem[], after: TempoItem[], startedId: string): { said: Pick<Change, "moved" | "off">; back: Put[] } | null {
  const moved: Change["moved"] = [], off: string[] = [], back: Put[] = [];
  for (const b of before) {
    if (b.id === startedId || b.state !== "planned") continue;
    const a = after.find((i) => i.id === b.id);
    if (!a || (a.state !== "planned" && a.state !== "skipped") || (a.start === b.start && a.dur === b.dur && a.state === b.state)) continue;
    back.push({ id: b.id, ...(a.start !== b.start ? { start: b.start } : {}), ...(a.dur !== b.dur ? { dur: b.dur } : {}), ...(a.state !== b.state ? { state: "planned" as const } : {}) });
    if (b.kind !== "task") continue;
    if (a.start == null && b.start != null) off.push(b.title); else if (a.start != null && a.start !== b.start) moved.push({ title: b.title, to: a.start });
  }
  return moved.length || off.length ? { said: { moved, off }, back } : null;
}
/** Two changes, one after the other, as one. */
function join(items: TempoItem[], a: Change, b: Change, own: string[]): Change {
  const put = new Map<string, Put>();
  for (const p of [...a.put, ...b.put]) put.set(p.id, { ...put.get(p.id), ...p });
  const after = apply(items, { put: [...put.values()] }), was = (id: string) => items.find((i) => i.id === id)?.start;
  const others = after.filter((i) => put.has(i.id) && !own.includes(i.id) && i.start !== was(i.id));
  return { put: [...put.values()], moved: others.filter((i) => i.start != null).map((i) => ({ title: i.title, to: i.start! })), off: after.filter((i) => put.has(i.id) && i.start == null).map((i) => i.title) };
}
