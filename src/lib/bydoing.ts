/**
 * You, by what you do (PLAN 234; owner, 1 Dec: "3 YES"; canvas v2 G). From the Day line's record ("doing" entries — what,
 * from, till) and the check-ins at their ends: how he feels after each kind of thing, against his own average; when in
 * the day work leaves him clearest; and his heart in each, over that day's resting rate.
 *
 * "How you feel after": the first check-in from 5 min before a block's end to 45 min after it — the mean of the
 * mood / energy / focus it has — minus his average over all check-ins. An activity is shown from 5 blocks; "clear"
 * only when the difference is over twice its standard error (else "too early to say"). Goes with, not causes. Pure.
 */

import type { HrMinute } from "./band";
import { askOf } from "./dayline";
import type { Entry, EntryOf } from "./types";

export const BYDOING = { minBlocks: 5, minHr: 3, afterMs: 45 * 60_000, beforeMs: 5 * 60_000, hrMin: 3 } as const;
const MIN = 60_000;

export type Seg = { what: string; from: number; to: number };
export type After = { what: string; n: number; delta: number; se: number; clear: boolean };
export type Heart = { what: string; n: number; over: number };
export type Band = { band: "morning" | "midday" | "afternoon" | "evening"; n: number; mean: number };

const key = (w: string) => w.trim().toLowerCase();
const feelVal = (f: EntryOf<"feel">) => { const v = [f.mood, f.energy, f.focus].filter((x): x is number => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

/** The record as stretches: each "doing" until its end, or the next one (none still going). */
export function segments(entries: Entry[], now: number): Seg[] {
  const d = entries.filter((e): e is EntryOf<"doing"> => e.kind === "doing").sort((a, b) => a.at - b.at);
  return d.flatMap((e, i) => { const to = e.end ?? d[i + 1]?.at ?? null; return to != null && to <= now && to - e.at >= MIN ? [{ what: e.what, from: e.at, to }] : []; });
}

export function feelAfter(segs: Seg[], entries: Entry[]): { seg: Seg; v: number }[] {
  const feels = entries.filter((e): e is EntryOf<"feel"> => e.kind === "feel").sort((a, b) => a.at - b.at);
  return segs.flatMap((s) => { const f = feels.find((x) => x.at >= s.to - BYDOING.beforeMs && x.at <= s.to + BYDOING.afterMs && feelVal(x) != null); return f ? [{ seg: s, v: feelVal(f)! }] : []; });
}

export function afterBy(entries: Entry[], now: number): After[] {
  const all = entries.filter((e): e is EntryOf<"feel"> => e.kind === "feel").map(feelVal).filter((x): x is number => x != null);
  if (all.length < BYDOING.minBlocks) return [];
  const mean = all.reduce((a, b) => a + b, 0) / all.length;
  const by = new Map<string, { what: string; vs: number[] }>();
  for (const { seg, v } of feelAfter(segments(entries, now), entries)) { const k = key(seg.what); const x = by.get(k) ?? by.set(k, { what: seg.what, vs: [] }).get(k)!; x.vs.push(v - mean); }
  return [...by.values()].filter((x) => x.vs.length >= BYDOING.minBlocks).map(({ what, vs }) => {
    const m = vs.reduce((a, b) => a + b, 0) / vs.length, sd = Math.sqrt(vs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, vs.length - 1)), se = sd / Math.sqrt(vs.length);
    return { what, n: vs.length, delta: Math.round(m * 10) / 10, se: Math.round(se * 100) / 100, clear: Math.abs(m) > 2 * se && Math.abs(m) >= 0.3 };
  }).sort((a, b) => b.delta - a.delta);
}

/** Work blocks (the ones asked "how's your head?") by when they started: how he felt after, on average. */
export function workBands(entries: Entry[], now: number): Band[] {
  const bandOf = (t: number): Band["band"] => { const h = new Date(t).getHours(); return h < 11 ? "morning" : h < 14 ? "midday" : h < 18 ? "afternoon" : "evening"; };
  const by = new Map<Band["band"], number[]>();
  for (const { seg, v } of feelAfter(segments(entries, now), entries)) if (askOf({ title: seg.what, cat: "" }) === "focus") { const b = bandOf(seg.from); (by.get(b) ?? by.set(b, []).get(b)!).push(v); }
  return (["morning", "midday", "afternoon", "evening"] as const).flatMap((b) => { const vs = by.get(b) ?? []; return vs.length >= 3 ? [{ band: b, n: vs.length, mean: Math.round((vs.reduce((a, c) => a + c, 0) / vs.length) * 10) / 10 }] : []; });
}

/** His heart in each kind of thing: average over the block minus that day's resting rate. */
export function heartBy(entries: Entry[], hr: HrMinute[], rhr: Record<string, number>, now: number, dayOf: (t: number) => string): Heart[] {
  const by = new Map<string, { what: string; xs: number[] }>();
  for (const s of segments(entries, now)) {
    const r = rhr[dayOf(s.from)]; if (r == null) continue;
    const pts = hr.filter((m) => m[0] >= s.from && m[0] < s.to); if (pts.length < BYDOING.hrMin) continue;
    const k = key(s.what), x = by.get(k) ?? by.set(k, { what: s.what, xs: [] }).get(k)!;
    x.xs.push(pts.reduce((a, m) => a + m[1], 0) / pts.length - r);
  }
  return [...by.values()].filter((x) => x.xs.length >= BYDOING.minHr).map(({ what, xs }) => ({ what, n: xs.length, over: Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) })).sort((a, b) => b.over - a.over);
}
