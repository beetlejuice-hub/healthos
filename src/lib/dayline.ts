/**
 * The Day line (PLAN 231 phase 1; owner, 1 Dec: "so i can just use one app. basically day planning and very easily logging
 * what i do … so … app knows context of what i am doing, and it can add it to how i feel, bpm, etc."). One column for the
 * day: Tempo's blocks (planned, running, done — from their real start and end once they have them) and the things logged
 * with "Now doing" that aren't Tempo blocks, each with what the body and the log say about it: average heart rate, what
 * was eaten and drunk in it, and how he felt after (the check-in at its end).
 *
 * The check-in when a block ends (idea 3): the newest block that ended in the last 2 hours, ran 15 minutes or more and has
 * no check-in from 5 minutes before its end on — asked about the one thing that block is about (focus for work, energy
 * for training, mood for the rest). Pure.
 */

import type { HrMinute } from "./band";
import { minutesIn, type PhoneSession } from "./phone";
import type { TempoItem } from "./tempoday";
import type { Entry, EntryOf } from "./types";

const MIN = 60_000;
export const DAYLINE = { askWithinMs: 2 * 3600_000, minBlockMin: 15, feelAfterMs: 45 * MIN, feelBeforeMs: 5 * MIN } as const;

export type Block = {
  id: string; title: string; cat: string;
  /** Where it starts and ends (epoch ms); `to` null while it runs. A planned block: its slot. */
  from: number; to: number | null;
  state: "done" | "running" | "plan" | "skipped";
  source: "tempo" | "log";
  tempoId?: string; doingId?: string;
  /** Logged with Now doing and not in the plan. */
  unplanned?: boolean;
};

export type Ask = "focus" | "energy" | "mood";

/** Midnight of a local day (YYYY-MM-DD) + minutes. */
export const atMin = (day: string, min: number) => new Date(`${day}T00:00:00`).getTime() + min * MIN;

/** The day's blocks, in order. A Now-doing entry that is a Tempo block shows as that block, once. */
export function dayBlocks(tempo: TempoItem[], entries: Entry[], day: string, now: number): Block[] {
  const out: Block[] = [];
  for (const i of tempo) {
    if (i.kind === "buffer" || i.alongside) continue;
    const s = i.actualStart ? Date.parse(i.actualStart) : i.start != null ? atMin(day, i.start) : null;
    if (s == null) continue;
    const state: Block["state"] = i.state === "running" ? "running" : i.state === "done" ? "done" : i.state === "skipped" ? "skipped" : "plan";
    const to = state === "running" ? null : i.actualEnd ? Date.parse(i.actualEnd) : s + i.dur * MIN;
    out.push({ id: `t:${i.id}`, title: i.title, cat: i.category, from: s, to, state, source: "tempo", tempoId: i.id });
  }
  const tempoIds = new Set(tempo.map((i) => i.id));
  const doing = entries.filter((e): e is EntryOf<"doing"> => e.kind === "doing" && e.at >= atMin(day, 0) && e.at < atMin(day, 24 * 60 + 6 * 60)).sort((a, b) => a.at - b.at);
  doing.forEach((d, k) => {
    if (d.tempoId && tempoIds.has(d.tempoId)) return;
    const next = doing[k + 1]?.at ?? null, end = d.end ?? next;
    if (end != null && Math.min(end, next ?? end) - d.at < MIN) return; // a slip: tapped and ended at once
    out.push({ id: `d:${d.id}`, title: d.what, cat: d.cat ?? "other", from: d.at, to: end == null ? null : Math.min(end, next ?? end), state: end == null && d.at <= now ? "running" : "done", source: "log", doingId: d.id, ...(d.tempoId ? { tempoId: d.tempoId } : {}), unplanned: true });
  });
  return out.sort((a, b) => a.from - b.from || (a.state === "running" ? -1 : 1));
}

/** What a block is about, for the one-tap question at its end. */
export function askOf(b: Pick<Block, "title" | "cat">): Ask {
  const t = `${b.cat} ${b.title}`.toLowerCase();
  if (/\b(health|gym|workout|train|run|walk|cardio|lift|swim|bike|sport|yoga|stretch)/.test(t)) return "energy";
  if (/\b(work|admin|study|thesis|deep|write|read|code|email|focus|learn|project|meeting|call)/.test(t)) return "focus";
  return "mood";
}

export const ASK_WORDS: Record<Ask, { q: string; scale: [number, string][] }> = {
  focus: { q: "How's your head?", scale: [[2, "foggy"], [4, "meh"], [6, "ok"], [7, "clear"], [9, "sharp"]] },
  energy: { q: "How's your energy?", scale: [[2, "drained"], [4, "low"], [6, "ok"], [7, "good"], [9, "buzzing"]] },
  mood: { q: "How are you feeling?", scale: [[2, "bad"], [4, "meh"], [6, "ok"], [7, "good"], [9, "great"]] },
};

/** The block whose end wants a check-in now, if one does. `skipped`: blocks he waved away. */
export function pendingCheck(blocks: Block[], entries: Entry[], now: number, skipped: string[] = []): { block: Block; ask: Ask } | null {
  const ended = blocks.filter((b) => b.state === "done" && b.to != null && b.to <= now && now - b.to <= DAYLINE.askWithinMs && (b.to - b.from) / MIN >= DAYLINE.minBlockMin && !skipped.includes(b.id))
    .sort((a, b) => b.to! - a.to!);
  const b = ended[0];
  if (!b) return null;
  const answered = entries.some((e) => e.kind === "feel" && e.at >= b.to! - DAYLINE.feelBeforeMs && e.at <= now);
  return answered ? null : { block: b, ask: askOf(b) };
}

export type BlockContext = {
  /** Average heart rate inside it and how many band minutes that's from. */
  bpm: number | null; hrMin: number;
  /** The band's minutes inside it, for the little line. */
  hr: { t: number; v: number }[];
  /** How he felt after it: the first check-in from 5 min before its end to 45 min after. */
  feel: { k: Ask; v: number } | null;
  kcal: number; caffeineMg: number;
  /** Minutes on the phone inside it (the Shortcut's opens and closes, PLAN 232); null without them. */
  phoneMin: number | null;
};

export function contextOf(b: Block, hr: HrMinute[], entries: Entry[], now: number, phone?: PhoneSession[] | null): BlockContext {
  const to = b.to ?? now;
  const pts = hr.filter((m) => m[0] >= b.from && m[0] < to).map((m) => ({ t: m[0], v: m[1] }));
  const bpm = pts.length >= 3 ? Math.round(pts.reduce((a, p) => a + p.v, 0) / pts.length) : null;
  const k = askOf(b);
  const f = b.state === "done" ? entries.filter((e): e is EntryOf<"feel"> => e.kind === "feel" && e.at >= to - DAYLINE.feelBeforeMs && e.at <= to + DAYLINE.feelAfterMs)
    .sort((x, y) => x.at - y.at).find((e) => e[k] != null || e.mood != null || e.energy != null || e.focus != null) : undefined;
  const fk: Ask | null = f ? (f[k] != null ? k : f.mood != null ? "mood" : f.energy != null ? "energy" : "focus") : null;
  let kcal = 0, caf = 0;
  for (const e of entries) {
    if (e.at < b.from || e.at >= to) continue;
    if (e.kind === "food") kcal += e.macros.kcal;
    if (e.kind === "drink") { kcal += e.kcal; caf += e.caffeineMg; }
  }
  return { bpm, hrMin: pts.length, hr: pts, feel: f && fk ? { k: fk, v: f[fk]! } : null, kcal: Math.round(kcal), caffeineMg: Math.round(caf), phoneMin: phone ? minutesIn(phone, b.from, to, now) : null };
}

/** The open Now-doing entry (no end, the newest), if any. */
export const openDoing = (entries: Entry[]): EntryOf<"doing"> | undefined =>
  entries.filter((e): e is EntryOf<"doing"> => e.kind === "doing" && e.end == null).sort((a, b) => b.at - a.at)[0];

/** The usual things to tap, his own most-used first (from his Now-doing log), then the defaults. */
export const DOING_DEFAULTS: { what: string; cat: string }[] = [
  { what: "Deep work", cat: "work" }, { what: "Admin", cat: "admin" }, { what: "Gym", cat: "health" }, { what: "Walk", cat: "health" },
  { what: "Eating", cat: "rest" }, { what: "Cooking", cat: "rest" }, { what: "Friends", cat: "social" }, { what: "Rest", cat: "rest" },
  { what: "Commute", cat: "admin" }, { what: "Chores", cat: "admin" }, { what: "Phone", cat: "rest" },
];

export function doingChoices(entries: Entry[], limit = 12): { what: string; cat: string }[] {
  const n = new Map<string, { what: string; cat: string; n: number }>();
  for (const e of entries) if (e.kind === "doing") { const k = e.what.toLowerCase(); const x = n.get(k); if (x) x.n++; else n.set(k, { what: e.what, cat: e.cat ?? "rest", n: 1 }); }
  const mine = [...n.values()].sort((a, b) => b.n - a.n).map(({ what, cat }) => ({ what, cat }));
  const seen = new Set(mine.map((m) => m.what.toLowerCase()));
  return [...mine, ...DOING_DEFAULTS.filter((d) => !seen.has(d.what.toLowerCase()))].slice(0, limit);
}

/** A Tempo category for a block typed in by name (health, work, admin, social, rest). */
export function catOf(title: string): string {
  const t = title.toLowerCase();
  if (/\b(gym|workout|run|walk|lift|train|cardio|swim|bike|yoga|stretch|sauna|doctor|physio)/.test(t)) return "health";
  if (/\b(email|admin|bank|tax|errand|shop|clean|chore|laundry|call|bills)/.test(t)) return "admin";
  if (/\b(friend|family|mum|mom|dad|date|party|dinner with|drinks)/.test(t)) return "social";
  if (/\b(rest|nap|read|lunch|dinner|breakfast|cook|eat|tv|game|chill|wind)/.test(t)) return "rest";
  return "work";
}

/** Where a new block goes by default: the first quarter hour from now that no planned block covers. */
export function nextFree(blocks: Block[], dayStart: number, now: number): number {
  let m = Math.ceil(((now - dayStart) / MIN) / 15) * 15;
  const busy = blocks.filter((b) => b.state === "plan" || b.state === "running").map((b) => [Math.round((b.from - dayStart) / MIN), Math.round(((b.to ?? now) - dayStart) / MIN)] as const);
  for (let k = 0; k < 96; k++) { const hit = busy.find(([a, z]) => m >= a && m < z); if (!hit) return Math.min(m, 23 * 60 + 45); m = Math.ceil(hit[1] / 15) * 15; }
  return m;
}
