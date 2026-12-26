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
import { isFree, MOVES } from "./dayfacts";
import { addDays } from "./time";
import type { TempoItem } from "./tempoday";

export type Day = { day: string; /** The clock on today; null on another day (nothing there is past). */ nowMin: number | null; dayStartMin: number; planEndMin: number };
/** One block's new place. Left out: as it was. `start` null: no set time. `plan`: he moved it himself, so the plan moves too. */
export type Put = { id: string; start?: number | null; dur?: number; state?: TempoItem["state"]; plan?: number | null; planDur?: number | null; /** Another day's or no day's task, brought to this one. */ day?: string | null };
export type Change = { put: Put[]; /** What it pushed, and what lost its time, by name. */ moved: { title: string; to: number }[]; off: string[]; /** Left out: its moment is over (breakfast in the evening). */ skipped?: string[]; /** Moved to tomorrow, no time yet (a sick day). */ later?: string[] };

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

/** "Push everything back 30 min": every later block by that much, gaps kept. Fixed ones and the running one stay and are gone
 *  around. A last block with no room to go later stays as late as it can; with no room at all it loses its time, by name. */
export function shiftAll(items: TempoItem[], by: number, d: Day): Change | null {
  const now = d.nowMin ?? 0, w = walls(items, [], d);
  const rest = items.filter((i) => canMove(i) && i.start != null && !isMissed(i, d.nowMin)).sort((p, q) => p.start! - q.start!);
  const c: Change = { put: [], moved: [], off: [] };
  let free = 0;
  for (const i of rest) {
    const end = Math.max(d.planEndMin, endOf(i)), want = roundUp5(Math.max(i.start!, now) + by);
    if (i.alongside) { if (want + i.dur <= end) { c.put.push({ id: i.id, start: want, plan: want }); c.moved.push({ title: i.title, to: want }); } continue; }
    let s = clear(Math.max(want, free), i.dur, w);
    if (s + i.dur > end) s = clear(Math.max(end - i.dur, free, now), i.dur, w);
    if (s + i.dur > end) { c.put.push({ id: i.id, start: null }); c.off.push(i.title); continue; }
    free = s + i.dur;
    if (s !== i.start) { c.put.push({ id: i.id, start: s, plan: s }); c.moved.push({ title: i.title, to: s }); }
  }
  return c.put.length ? c : null;
}

/** A meal or a break long past its time, or the morning routine in the afternoon: doing it now makes no sense. */
const MORNING = /\bmorning\b/i;
const overNow = (i: TempoItem, at: number, now: number) => (isFree(i) ? now - (at + i.dur) > 120 : MORNING.test(i.title) && now >= 12 * 60);
/** What gets the room first: the main thing, work, other tasks, then meals and habits; his priority inside each. */
const rankOf = (i: TempoItem, mainId?: string) => (i.id === mainId ? 0 : isFree(i) || i.recurrenceId ? 30 : i.category === "work" ? 10 : 20) + (i.id === mainId ? 0 : i.priority ?? 2);
type Span = { from: number; to: number };
const spanOf = (i: TempoItem, now: number): Span => ({ from: i.start!, to: i.state === "running" ? Math.max(endOf(i), now) : endOf(i) });
/** The first time from `from` where `len` minutes fit between what's there, before the day's end. */
function firstFit(busy: Span[], len: number, from: number, end: number): number | null {
  let s = roundUp5(from);
  for (const b of [...busy].sort((a, c) => a.from - c.from)) if (s < b.to + AIR_MIN && s + len > b.from) s = roundUp5(b.to + AIR_MIN);
  return s + len <= end ? s : null;
}
/** The biggest free stretch from `from` to the day's end. */
function biggest(busy: Span[], from: number, end: number): Span {
  let at = roundUp5(from), best: Span = { from: at, to: at };
  for (const b of [...busy].sort((a, c) => a.from - c.from)) { if (b.from - at > best.to - best.from) best = { from: at, to: b.from }; at = Math.max(at, roundUp5(b.to + AIR_MIN)); }
  return end - at > best.to - best.from ? { from: at, to: end } : best;
}

/**
 * Slipped? What was missed goes into the time that's left (PLAN 264, 265): the day's main thing first, then work, then
 * the rest, each in the first gap it fits. The main thing and work may move lighter blocks out of the way, and get the
 * biggest gap there is (half their length at least) when the whole of them fits nowhere. What has no room keeps its
 * place in the list, still planned, so it can come back; a meal long over is left out.
 */
export function fitRest(items: TempoItem[], d: Day, mainId?: string): Change | null {
  if (d.nowMin == null) return null;
  const now = d.nowMin, missed = items.filter((i) => isMissed(i, now) && !i.locked);
  if (!missed.length) return null;
  const gone = missed.filter((i) => i.id !== mainId && overNow(i, i.start!, now)), rank = (i: TempoItem) => rankOf(i, mainId);
  const order = missed.filter((i) => !gone.includes(i)).sort((a, b) => rank(a) - rank(b) || a.start! - b.start!);
  const kept = new Map(items.filter((i) => !missed.includes(i) && i.start != null && !i.alongside && i.kind !== "buffer" && (i.state === "planned" || i.state === "running")).map((i) => [i.id, spanOf(i, now)]));
  const put = new Map<string, Put>(gone.map((i) => [i.id, { id: i.id, state: "skipped" as const }])), of = (id: string) => items.find((i) => i.id === id)!;
  const place = (i: TempoItem, s: number, len = i.dur) => { put.set(i.id, { id: i.id, start: s, ...(missed.includes(i) ? { plan: s } : {}), ...(len !== i.dur ? { dur: len } : {}) }); kept.set(i.id, { from: s, to: s + len }); };
  for (const i of order) {
    const here = firstFit([...kept.values()], i.dur, now, d.planEndMin);
    if (here != null) { place(i, here); continue; }
    const main = i.id === mainId, work = !isFree(i) && i.category === "work", least = Math.max(25, Math.ceil(i.dur / 10) * 5);
    if (main || work) {
      // lighter blocks step aside, then find their own place again, no earlier than they were
      const light = [...kept.keys()].map(of).filter((x) => canMove(x) && kept.get(x.id)!.from >= now && (main || x.category !== "work" || isFree(x)) && x.id !== mainId).sort((a, b) => rank(a) - rank(b) || kept.get(a.id)!.from - kept.get(b.id)!.from);
      const firm = [...kept].filter(([id]) => !light.some((x) => x.id === id)).map(([, s]) => s);
      const at = firstFit(firm, i.dur, now, d.planEndMin), gap = biggest(at == null && main ? firm : [...kept.values()], now, d.planEndMin), len = Math.floor((gap.to - gap.from) / 5) * 5;
      if (at != null || (main && len >= least)) {
        const was = new Map(light.map((x) => [x.id, kept.get(x.id)!.from]));
        for (const x of light) kept.delete(x.id);
        place(i, at ?? gap.from, at != null ? i.dur : Math.min(i.dur, len));
        for (const x of light) {
          const from = was.get(x.id)!, s = firstFit([...kept.values()], x.dur, from, d.planEndMin) ?? firstFit([...kept.values()], x.dur, now, d.planEndMin);
          if (s === from) kept.set(x.id, { from: s, to: s + x.dur });
          else if (s != null) place(x, s);
          else put.set(x.id, { id: x.id, start: null });
        }
        continue;
      }
      if (len >= least) { place(i, gap.from, Math.min(i.dur, len)); continue; }
    }
    put.set(i.id, { id: i.id, start: null });
  }
  const all = [...put.values()].filter((p) => p.state || p.start !== of(p.id).start || p.dur !== undefined || p.plan !== undefined);
  return { put: all, moved: all.filter((p) => p.start != null).map((p) => ({ title: of(p.id).title, to: p.start! })).sort((a, b) => a.to - b.to),
    off: all.filter((p) => p.start === null).map((p) => of(p.id).title), ...(gone.length ? { skipped: gone.map((i) => i.title) } : {}) };
}

/** Time came free (something finished early): what lost its time today gets one again, if a gap holds it. Nothing moves. */
export function comeBack(items: TempoItem[], d: Day, mainId?: string): Change | null {
  if (d.nowMin == null) return null;
  const now = d.nowMin, busy = items.filter((i) => i.start != null && !i.alongside && i.kind !== "buffer" && (i.state === "planned" || i.state === "running") && !isMissed(i, now)).map((i) => spanOf(i, now));
  const lost = items.filter((i) => canMove(i) && !i.alongside && i.start == null && i.planStart != null && (i.day == null || i.day === d.day) && !overNow(i, i.planStart, now)).sort((a, b) => rankOf(a, mainId) - rankOf(b, mainId) || a.planStart! - b.planStart!);
  const put: Put[] = [], moved: Change["moved"] = [];
  for (const i of lost) {
    const s = firstFit(busy, i.dur, Math.max(now + AIR_MIN, i.planStart!), d.planEndMin) ?? firstFit(busy, i.dur, now + AIR_MIN, d.planEndMin);
    if (s == null) continue;
    put.push({ id: i.id, start: s }); moved.push({ title: i.title, to: s }); busy.push({ from: s, to: s + i.dur });
  }
  return put.length ? { put, moved: moved.sort((a, b) => a.to - b.to), off: [] } : null;
}

/**
 * A sick day (PLAN 265): the main thing, meals, breaks and short easy habits stay; the gym, walks and what repeats anyway
 * are left out; the other tasks go to tomorrow without a time. Fixed blocks and what's running aren't touched.
 */
export function lighten(items: TempoItem[], d: Day, mainId?: string): Change | null {
  const put: Put[] = [], skipped: string[] = [], later: string[] = [];
  for (const i of items) {
    if (!canMove(i) || i.id === mainId || (i.day != null && i.day !== d.day)) continue;
    const moves = MOVES.test(i.title);
    if (!moves && (isFree(i) || i.alongside || (i.category === "health" && i.dur <= 30))) continue;
    if (moves || i.recurrenceId) { put.push({ id: i.id, state: "skipped" }); skipped.push(i.title); }
    else { put.push({ id: i.id, start: null, plan: null, day: addDays(d.day, 1) }); later.push(i.title); }
  }
  return put.length ? { put, moved: [], off: [], skipped, later } : null;
}

const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** "Read", "Read and Walk", "Read, Walk and Mail", "Read, Walk and 3 more". */
export const names = (l: string[]) => (l.length <= 1 ? l[0] ?? "" : l.length <= 3 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : `${l.slice(0, 2).join(", ")} and ${l.length - 2} more`);
/** What it pushed, in a few words for the Undo line: "Lunch now 14:35", "3 others moved", "Read and Walk have no time
 *  now". What lost its time is named: that's the one he has to know (PLAN 265). `every`: each new time too. */
export function sayPushed(c: Pick<Change, "moved" | "off" | "skipped">, every = false): string {
  const m = every && c.moved.length ? `${c.moved.slice(0, c.moved.length > 3 ? 2 : 3).map((x) => `${x.title} ${clock(x.to)}`).join(", ")}${c.moved.length > 3 ? ` and ${c.moved.length - 2} more` : ""}` : c.moved.length === 1 ? `${c.moved[0].title} now ${clock(c.moved[0].to)}` : c.moved.length ? `${c.moved.length} others moved` : "";
  const o = c.off.length ? `${names(c.off)} ${c.off.length === 1 ? "has" : "have"} no time now` : "", s = c.skipped?.length ? `${names(c.skipped)} left out` : "";
  return [m, o, s].filter(Boolean).join(", ");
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

/** "Fit them in": each waiting task into the first gap it fits, in the order given, before the day's end. Nothing already
 *  there moves; what has no room keeps waiting (`left`). */
export function fitIn(items: TempoItem[], add: TempoItem[], d: Day): Change & { left: string[] } {
  const out: Change & { left: string[] } = { put: [], moved: [], off: [], left: [] }, from = Math.max(d.dayStartMin, d.nowMin ?? 0);
  const busy = items.filter((i) => !add.some((x) => x.id === i.id) && i.start != null && !i.alongside && i.kind !== "buffer" && (i.state === "planned" || i.state === "running") && !isMissed(i, d.nowMin)).map((i) => spanOf(i, d.nowMin ?? 0));
  for (const i of add) {
    const s = firstFit(busy, i.dur, from, d.planEndMin);
    if (s == null) { out.left.push(i.title); continue; }
    busy.push({ from: s, to: s + i.dur }); out.moved.push({ title: i.title, to: s });
    out.put.push({ id: i.id, start: s, plan: s, ...(i.day !== d.day ? { day: d.day } : {}) });
  }
  return out;
}
