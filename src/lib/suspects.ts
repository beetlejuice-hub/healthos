/**
 * What it suspects (PLAN 235; owner, 1 Dec: "it should ask me questions from time to time, related to what it sees and
 * knows, and like i have low recovery sleep it can ask if i was drinking, smoking etc.. what it suspects"). A morning
 * that's off — HRV under his normal band, resting heart rate 5+ over his usual, a night 45+ min under his usual, or a
 * broken one (45+ min awake) — and isn't explained by what he logged gets one question: what was last night? The
 * likely ones first: what goes with bad nights in general (drinks, smoking, a late meal, a late workout, stress,
 * screens, feeling ill, a hot room, being woken) — minus what the log already says, which is told back instead. The
 * answers are last night's tags, which the pattern finder already tests against everything (lib/lastnight). Pure.
 */

import type { Entry } from "./types";

export const SUSPECT = { rhrOver: 5, shortMin: 45, awakeMin: 45, from: 17 * 60, lateMealMin: 21 * 60 + 30, lateTrainMin: 20 * 60, lateCafMg: 100, lateCafMin: 14 * 60 } as const;

export const SUSPECTS: { tag: string; label: string }[] = [
  { tag: "drinks", label: "drinks" }, { tag: "smoked", label: "smoked" }, { tag: "latemeal", label: "late meal" },
  { tag: "latetraining", label: "late workout" }, { tag: "stress", label: "stressed" }, { tag: "screens", label: "screens in bed" },
  { tag: "ill", label: "feeling ill" }, { tag: "hotroom", label: "hot room" }, { tag: "woken", label: "woken up" }, { tag: "none", label: "nothing special" },
];

export type Morning = { hrv?: { v: number; lo: number; hi: number } | null; rhr?: { now: number; usual: number } | null; asleepMin?: number | null; usualAsleepMin?: number | null; awakeMin?: number | null };

/** What's off this morning, in words with the numbers; empty when nothing is. */
export function offNow(m: Morning): string[] {
  const out: string[] = [];
  if (m.hrv && m.hrv.v < m.hrv.lo) out.push(`HRV ${Math.round(m.hrv.v)}, under your normal ${Math.round(m.hrv.lo)}–${Math.round(m.hrv.hi)}`);
  if (m.rhr && m.rhr.now - m.rhr.usual >= SUSPECT.rhrOver) out.push(`resting heart ${Math.round(m.rhr.now)}, ${Math.round(m.rhr.now - m.rhr.usual)} over your usual`);
  if (m.asleepMin != null && m.usualAsleepMin != null && m.usualAsleepMin - m.asleepMin >= SUSPECT.shortMin) out.push(`slept ${Math.floor(m.asleepMin / 60)}:${String(Math.round(m.asleepMin % 60)).padStart(2, "0")}, ${Math.round(m.usualAsleepMin - m.asleepMin)} min under your usual`);
  if (m.awakeMin != null && m.awakeMin >= SUSPECT.awakeMin) out.push(`${Math.round(m.awakeMin)} min awake in the night`);
  return out;
}

/** What the log already says about last evening (from 17:00 yesterday to now), in words. */
export function loggedLastNight(entries: Entry[], yesterdayStart: number, now: number): { tags: string[]; said: string[] } {
  const from = yesterdayStart + SUSPECT.from * 60_000, at = (e: Entry) => e.at >= from && e.at <= now;
  const mins = (t: number) => (t - yesterdayStart) / 60_000;
  const tags: string[] = [], said: string[] = [];
  const alc = entries.filter((e): e is Extract<Entry, { kind: "drink" }> => e.kind === "drink" && at(e) && e.alcoholG > 0);
  if (alc.length) { tags.push("drinks"); said.push(`${alc.length} drink${alc.length > 1 ? "s" : ""} (${Math.round(alc.reduce((a, e) => a + e.alcoholG, 0))} g alcohol)`); }
  const late = entries.filter((e) => e.kind === "food" && e.at >= yesterdayStart + SUSPECT.lateMealMin * 60_000 && e.at <= now && mins(e.at) < 30 * 60);
  if (late.length) { tags.push("latemeal"); said.push(`food after 21:30`); }
  const caf = entries.filter((e): e is Extract<Entry, { kind: "drink" }> => e.kind === "drink" && e.at >= yesterdayStart + SUSPECT.lateCafMin * 60_000 && e.at < yesterdayStart + 24 * 3600_000).reduce((a, e) => a + e.caffeineMg, 0);
  if (caf >= SUSPECT.lateCafMg) said.push(`${Math.round(caf)} mg caffeine after 14:00`);
  const smoke = entries.find((e) => e.kind === "answer" && e.key.startsWith("smoke:") && at(e) && e.answer !== "0");
  if (smoke) tags.push("smoked");
  return { tags, said };
}

/** The question's chips: the usual suspects minus what's logged, the night's own tags first if already there. */
export const suspectChips = (logged: string[]) => SUSPECTS.filter((s) => !logged.includes(s.tag));
