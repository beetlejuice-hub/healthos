/**
 * **Quick add for tasks (PLAN 250; owner, 3 Dec: "pls pls add back the quick task add from tempo, where i can just type in
 * task name (it brings up similar of theres any), if i select it prefills data i can change, if not i can just type
 * length, when, etc - itll figure it out").** One typed line — "gym 1h at 17:00", "call mum tmr 10am", "thesis 90m" —
 * read by Tempo's smart line into a draft (name, day, start, length), and the tasks you already have that are like it.
 * Pure.
 */

import type { Entry } from "./types";
import { addDays, localDay } from "./time";
import { distance, normal } from "./similar";
import { isMoment, MOMENT_MIN, parseLine } from "./smartline";

export type Draft = {
  title: string;
  /** YYYY-MM-DD */
  day: string;
  /** Minutes on that day, or null when no time was said. */
  at: number | null;
  /** Minutes, or null when no length was said. */
  dur: number | null;
};

/** What a typed line says. "now" is the next 5 minutes; a time past midnight stays on the day, at 23:55.
 *  `onToday` false: typed on another day's page, where "8:00" is the morning, not tonight. */
export function draftOf(text: string, now: number, dayEnd = 23 * 60, onToday = true): Draft {
  const d = new Date(now), nowMin = d.getHours() * 60 + d.getMinutes(), today = localDay(now);
  const p = parseLine(text, { nowMin, dayEnd, weekday: d.getDay(), today: onToday });
  const at = p.at === "now" ? Math.ceil(nowMin / 5) * 5 : p.at;
  return { title: p.title, day: addDays(today, p.dayOffset ?? 0), at: at == null ? null : Math.min(1435, Math.max(0, at)), dur: p.dur ?? (isMoment(p.title) ? MOMENT_MIN : null) };
}

/**
 * The tasks like the typed name, best first: the same name, then one it starts, then a word it starts, then one it sits
 * inside, then a typo or two away (5+ letters). Fewer than 2 letters: none.
 */
export function likeOf<T extends { title: string }>(pool: T[], title: string, n = 4): T[] {
  const q = normal(title);
  if (q.length < 2) return [];
  const score = (x: T) => {
    const t = normal(x.title);
    if (t === q) return 0;
    if (t.startsWith(q)) return 1;
    if (t.split(" ").some((w) => w.startsWith(q))) return 2;
    if (q.length >= 3 && t.includes(q)) return 3;
    if (Math.min(q.length, t.length) >= 5 && distance(q, t) <= 2) return 4;
    return 9;
  };
  return pool.map((x, k) => ({ x, s: score(x), k })).filter((o) => o.s < 9).sort((a, b) => a.s - b.s || a.k - b.k).slice(0, n).map((o) => o.x);
}

/** Whether the typed name is that task's own name (so it's the same task, not a new one). */
export const sameName = (a: string, b: string) => normal(a).length > 0 && normal(a) === normal(b);

/** Names used before with how long they take: what's on the plan, and what was done lately (its middle length). */
export function knownTasks(items: { title: string; dur: number; category: string; planDur?: number | null }[], entries: Entry[]): { title: string; dur: number; cat: string }[] {
  const out = new Map<string, { title: string; dur: number; cat: string }>();
  for (const i of items) { const k = normal(i.title); if (k && !out.has(k)) out.set(k, { title: i.title, dur: i.planDur ?? i.dur, cat: i.category }); }
  const past = new Map<string, { title: string; cat: string; mins: number[] }>();
  for (const e of entries) {
    if (e.kind !== "doing" || !e.end || e.end <= e.at) continue;
    const k = normal(e.what), was: { title: string; cat: string; mins: number[] } = past.get(k) ?? { title: e.what, cat: e.cat ?? "work", mins: [] };
    was.mins.push((e.end - e.at) / 60_000); past.set(k, was);
  }
  for (const [k, p] of past) if (k && !out.has(k)) { const m = p.mins.sort((a, b) => a - b)[Math.floor(p.mins.length / 2)]; out.set(k, { title: p.title, dur: Math.max(5, Math.round(m / 5) * 5), cat: p.cat }); }
  return [...out.values()];
}
