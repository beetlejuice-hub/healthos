/**
 * The Day tab's buttons (PLAN 231): each writes HealthOS's own record (a "doing" entry: what, from when, till when — so the
 * app knows what he was doing for every check-in and every heart-rate minute) and, when Tempo is connected, Tempo's plan
 * the way Tempo's own buttons do (lib/tempo-client). A Tempo write that fails leaves HealthOS's record in place and says so.
 */

import { act, getState } from "./store";
import { openDoing } from "./dayline";
import { tempoAddDone, tempoConnected, tempoDone, tempoLog, tempoStart } from "./tempo-client";
import type { TempoItem } from "./tempoday";

const closeOpen = (at: number) => { const o = openDoing(getState().entries); if (o) act.updateEntry(o.id, { end: at }); };
const msg = (e: unknown) => `Saved here — Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`;

/** Start a planned Tempo block now. */
export async function startBlock(item: TempoItem): Promise<string | null> {
  const at = Date.now();
  closeOpen(at);
  act.addEntry({ kind: "doing", at, what: item.title, cat: item.category, tempoId: item.id });
  try { await tempoStart(item, new Date(at)); return null; } catch (e) { return msg(e); }
}

/** Done with what's running now. */
export async function finishNow(item?: TempoItem): Promise<string | null> {
  const at = Date.now();
  closeOpen(at);
  if (!item) return null;
  try { await tempoDone(item, new Date(at)); return null; } catch (e) { return msg(e); }
}

/** "Now doing": a planned block by its name starts that block; anything else is logged, and goes into Tempo as it runs. */
export async function logDoing(what: string, cat: string, planned: TempoItem[]): Promise<string | null> {
  const match = planned.find((i) => i.state === "planned" && i.title.trim().toLowerCase() === what.trim().toLowerCase());
  if (match) return startBlock(match);
  const at = Date.now();
  closeOpen(at);
  const e = act.addEntry({ kind: "doing", at, what: what.trim(), cat });
  if (!tempoConnected()) return null;
  try { const id = await tempoLog(what.trim(), cat, new Date(at)); act.updateEntry(e.id, { tempoId: id }); return null; } catch (err) { return msg(err); }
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
