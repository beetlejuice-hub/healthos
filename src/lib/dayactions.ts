/**
 * The Day tab's buttons (PLAN 231): each writes HealthOS's own record (a "doing" entry: what, from when, till when — so the
 * app knows what he was doing for every check-in and every heart-rate minute) and, when Tempo is connected, Tempo's plan
 * the way Tempo's own buttons do (lib/tempo-client). A Tempo write that fails leaves HealthOS's record in place and says so.
 */

import { act, getState, offerUndo } from "./store";
import { errText } from "./errtext";
import { openDoing } from "./dayline";
import { tempoArrange, frameOf, tempoDelete, tempoResume, type Switched, tempoNow, tempoAddDone, tempoBack, tempoBreak, tempoConnected, tempoContinue, tempoDone, tempoEarlier, tempoFixTimes, tempoLog, tempoPlace, tempoPlan, tempoReopen, tempoStart, tempoStartFor, tempoUnstart } from "./tempo-client";
import { hm, type TempoItem } from "./tempoday";
import { localDay } from "./time";
import { lineUpSlots } from "./daycal";
import { comeBack, lighten, movedBy, names, sayPushed, undoOf } from "./planmoves";
import { mainOf } from "./dayfacts";
import { saySwitched } from "./switched";

const closeOpen = (at: number): string | null => { const o = openDoing(getState().entries); if (o) act.updateEntry(o.id, { end: at }); return o?.id ?? null; };
const msg = (e: unknown) => `Saved here — Tempo didn't take it (${errText(e)}).`;

/**
 * A start pushes what it lands on, and stops what ran. That used to happen without a word (PLAN 264, 265): now it says
 * what was left of the one before and what moved, with Undo — the start taken back, the other one running on, the rest
 * where it was. Nothing else changed: nothing said.
 */
function sayStarted(before: TempoItem[], id: string, title: string, left: Switched | null, closed: string | null, back: () => Promise<unknown>) {
  const ran = left?.was.id, mine = new Set([ran, left?.rest]), m = movedBy(before.filter((i) => !mine.has(i.id)), tempoNow(), id);
  const said = [left && saySwitched(left), m && sayPushed(m.said)].filter(Boolean);
  if (!said.length) return;
  offerUndo([], `Started ${title} · ${said.join(" · ")}`, undefined, () => {
    void (async () => {
      await back();
      if (left) { await tempoResume(left); if (closed) act.updateEntry(closed, { end: undefined }); }
      if (m) await tempoArrange({ put: m.back, moved: [], off: [] });
    })().catch(() => undefined);
  });
}
/** A planned one back where it stood before it was started. */
const unstart = (item: TempoItem) => async () => {
  for (const e of doingOf(item.id)) act.removeEntry(e.id);
  await tempoUnstart(item);
  await tempoArrange({ put: [{ id: item.id, start: item.start, dur: item.dur, plan: item.planStart ?? null, planDur: item.planDur ?? null, day: item.day ?? null }], moved: [], off: [] });
};

/** Start a planned Tempo block now. */
export async function startBlock(item: TempoItem): Promise<string | null> {
  const at = Date.now();
  const closed = closeOpen(at);
  act.addEntry({ kind: "doing", at, what: item.title, cat: item.category, tempoId: item.id });
  const before = tempoNow();
  try { const left = await tempoStart(item, new Date(at)); sayStarted(before, item.id, item.title, left, closed, unstart(item)); return null; } catch (e) { return msg(e); }
}

/** What lost its time today gets it back when time comes free, and he's told (PLAN 265). Undo: off again, and it stays off. */
async function fillFreed(day: string, at: number) {
  const items = tempoNow(), c = comeBack(items, frameOf(day, new Date(at)), mainOf(items, getState().settings.dayMarks?.[day])?.item.id);
  if (!c) return;
  await tempoArrange(c);
  const one = c.moved.length === 1;
  offerUndo([], one ? `${c.moved[0].title} is back, at ${hm(c.moved[0].to)}` : `Back on the day: ${sayPushed(c, true)}`, undefined, () => void tempoArrange({ put: c.put.map((p) => ({ id: p.id, start: null, plan: null })), moved: [], off: [] }).catch(() => undefined));
}

/** A sick day made smaller (PLAN 265): what's heavy off today, the rest of the work tomorrow with no time. Undo puts it all back. */
export async function lightenToday(day: string): Promise<string | null> {
  const items = tempoNow(), c = lighten(items, frameOf(day), mainOf(items, getState().settings.dayMarks?.[day])?.item.id);
  if (!c) return null;
  const back = undoOf(items, c), said = [c.skipped?.length ? `${names(c.skipped)} left out` : "", c.later?.length ? `${names(c.later)} moved to tomorrow` : ""].filter(Boolean).join(", ");
  try { await tempoArrange(c); offerUndo([], `Lighter day: ${said}`, undefined, () => void tempoArrange(back).catch(() => undefined)); return null; } catch (e) { return msg(e); }
}

/** Done with what's running now. */
export async function finishNow(item?: TempoItem): Promise<string | null> {
  const at = Date.now();
  closeOpen(at);
  if (!item) return null;
  try { await tempoDone(item, new Date(at)); if (item.day == null || item.day === localDay(at)) await fillFreed(localDay(at), at).catch(() => undefined); return null; } catch (e) { return msg(e); }
}

/** "Now doing": a planned block by its name starts that block; anything else is logged, and goes into Tempo as it runs —
 *  for `dur` minutes (the timer; PLAN 238), or open-ended. */
export async function logDoing(what: string, cat: string, planned: TempoItem[], durIn?: number, openEnded = false): Promise<string | null> {
  const match = planned.find((i) => i.state === "planned" && i.title.trim().toLowerCase() === what.trim().toLowerCase());
  if (match) return startFor(match, durIn ?? match.dur, openEnded); // no length picked: its own
  const dur = durIn ?? 25;
  const at = Date.now();
  const closed = closeOpen(at);
  const e = act.addEntry({ kind: "doing", at, what: what.trim(), cat });
  if (!tempoConnected()) return null;
  const before = tempoNow();
  try {
    const { id, left } = await tempoLog(what.trim(), cat, new Date(at), dur, openEnded); act.updateEntry(e.id, { tempoId: id });
    sayStarted(before, id, what.trim(), left, closed, async () => { act.removeEntry(e.id); await tempoDelete(id); });
    return null;
  } catch (err) { return msg(err); }
}

/** A block the band spotted, confirmed: in HealthOS's record, and in Tempo as done. */
export async function addSpotted(what: string, from: number, to: number): Promise<string | null> {
  const e = act.addEntry({ kind: "doing", at: from, what, cat: "health", end: to });
  if (!tempoConnected()) return null;
  try { const id = await tempoAddDone(what, "health", from, to); act.updateEntry(e.id, { tempoId: id }); return null; } catch (err) { return msg(err); }
}

/** "+ What I did": something already done, with when — in HealthOS's record, and in Tempo as done. */
export async function addPast(what: string, cat: string, from: number, to: number): Promise<string | null> {
  const e = act.addEntry({ kind: "doing", at: from, what, cat, end: to });
  if (!tempoConnected()) return null;
  try { const id = await tempoAddDone(what, cat, from, to); act.updateEntry(e.id, { tempoId: id }); return null; } catch (err) { return msg(err); }
}

/* ---- the task sheet (PLAN 238): each keeps HealthOS's "doing" record in step with Tempo ---- */

const doingOf = (tempoId: string) => getState().entries.filter((e) => e.kind === "doing" && e.tempoId === tempoId);
const tryIt = async (f: () => Promise<unknown>) => { try { await f(); return null; } catch (e) { return msg(e); } };

/** Start a planned block with a timer of `dur` minutes (or open-ended). */
export async function startFor(item: TempoItem, dur: number | null, openEnded = false): Promise<string | null> {
  const at = Date.now();
  const closed = closeOpen(at);
  act.addEntry({ kind: "doing", at, what: item.title, cat: item.category, tempoId: item.id });
  const before = tempoNow();
  return tryIt(async () => { const left = await tempoStartFor(item, dur, openEnded, new Date(at)); sayStarted(before, item.id, item.title, left, closed, unstart(item)); });
}
/** A 2nd run of a task, now, for `dur` minutes. */
export async function continueRun(item: TempoItem, dur: number): Promise<string | null> {
  const at = Date.now();
  const closed = closeOpen(at);
  const e = act.addEntry({ kind: "doing", at, what: item.title, cat: item.category });
  const before = tempoNow();
  try {
    const { id, left } = await tempoContinue(item, dur, new Date(at)); act.updateEntry(e.id, { tempoId: id });
    sayStarted(before, id, item.title, left, closed, async () => { act.removeEntry(e.id); await tempoDelete(id); });
    return null;
  } catch (err) { return msg(err); }
}
/** Line up: start the first now, the rest one after another below it (each placed as Tempo places, what's there moves on). */
export async function lineUp(order: TempoItem[], nowMin: number): Promise<string | null> {
  const [first, ...rest] = order;
  if (!first) return null;
  const e = await startBlock(first);
  if (e) return e;
  const at = lineUpSlots(order.map((i) => i.dur), nowMin);
  return tryIt(async () => { for (const [k, it] of rest.entries()) await tempoPlace(it, at[k + 1]); });
}

/** Line up (owner, 3 Dec: "i have 3-4 tasks planned, some of them already in the system, i cant line it up"): one after
 *  another from `fromMin` — what's already in Tempo is placed, new words become blocks. `start`: the first starts now. */
export type LineEntry = { key: string; title: string; dur: number; cat: string; item?: TempoItem };
export async function lineUpAll(order: LineEntry[], fromMin: number, start: boolean, planned: TempoItem[]): Promise<string | null> {
  if (!order.length) return null;
  const at = lineUpSlots(order.map((e) => e.dur), fromMin);
  if (start) { const f = order[0]; const e = f.item ? await startBlock(f.item) : await logDoing(f.title, f.cat, planned, f.dur); if (e) return e; }
  return tryIt(async () => {
    for (const [k, e] of order.entries()) {
      if (start && k === 0) continue;
      if (e.item) await tempoPlace(e.item, at[k] % 1440); else await tempoPlan(e.title, e.cat, at[k] % 1440, e.dur);
    }
  });
}

export const breakNow = (item: TempoItem, min: number | null) => tryIt(() => tempoBreak(item, min));
export const backNow = (item: TempoItem) => tryIt(() => tempoBack(item));
/** "I started earlier": Tempo's start and this record's, moved back. */
export async function startedEarlier(item: TempoItem, minutes: number): Promise<string | null> {
  for (const e of doingOf(item.id)) act.updateEntry(e.id, { at: e.at - minutes * 60_000 });
  return tryIt(() => tempoEarlier(item, minutes));
}
/** Started by mistake, or didn't do it after all: back to planned, its record gone. */
export async function undoStart(item: TempoItem, done = false): Promise<string | null> {
  for (const e of doingOf(item.id)) act.removeEntry(e.id);
  return tryIt(() => (done ? tempoReopen(item) : tempoUnstart(item)));
}
/** When it really happened. */
export async function fixTimes(item: TempoItem, from: number, to: number): Promise<string | null> {
  const ds = doingOf(item.id);
  if (ds.length) { act.updateEntry(ds[0].id, { at: from, end: to }); for (const e of ds.slice(1)) act.removeEntry(e.id); }
  else act.addEntry({ kind: "doing", at: from, what: item.title, cat: item.category, end: to, tempoId: item.id });
  return tryIt(() => tempoFixTimes(item, from, to));
}
