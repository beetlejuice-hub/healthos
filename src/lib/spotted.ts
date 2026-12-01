/**
 * Blocks it spots (PLAN 231 idea 6; owner, 1 Dec: "6 YES"). From the band, things he did and didn't log: a walk (5-minute
 * windows at walking pace — 60+ steps a minute — for 10 minutes or more, short gaps allowed), a run (the same at a running
 * heart rate), a workout (heart rate well over his resting — 35+ bpm, at least 100 — for 15 minutes or more without the
 * steps of a walk). Not what's already on the day (a block, a Now-doing, a workout), not still going, at most the three
 * newest. He confirms with one tap; it's never logged by itself. Pure.
 */

import type { HrMinute, StepBucket } from "./band";
import type { Block } from "./dayline";
import type { Workout } from "./types";

export const SPOT = { walkPace: 60, runBpm: 135, walkMin: 10, workMin: 15, hrOver: 35, hrFloor: 100, gapMin: 5, settleMin: 5, show: 3 } as const;
const MIN = 60_000;

export type Spot = { id: string; kind: "walk" | "run" | "workout"; from: number; to: number; steps: number; bpm: number | null };
export const SPOT_NAME: Record<Spot["kind"], string> = { walk: "Walk", run: "Run", workout: "Workout" };

/** Runs of times (each covering [t, t+len)), joined across gaps of up to gapMin. */
function runs(spans: [number, number][], gap: number): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a - last[1] <= gap) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}

const overlap = (a: [number, number], b: [number, number]) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));

export function spotBlocks(o: { steps: StepBucket[]; hr: HrMinute[]; rhr: number | null; taken: Block[]; workouts: Workout[]; from: number; now: number; dismissed?: string[] }): Spot[] {
  const steps = o.steps.filter((s) => s[0] >= o.from && s[0] < o.now);
  const hr = o.hr.filter((m) => m[0] >= o.from && m[0] < o.now);
  const bpmIn = (a: number, b: number) => { const p = hr.filter((m) => m[0] >= a && m[0] < b); return p.length >= 3 ? Math.round(p.reduce((s, m) => s + m[1], 0) / p.length) : null; };
  const stepsIn = (a: number, b: number) => steps.filter((s) => s[0] >= a && s[0] < b).reduce((n, s) => n + s[2], 0);
  const out: Spot[] = [];
  // walks and runs: walking pace
  for (const [a, b] of runs(steps.filter((s) => s[1] > 0 && s[2] / s[1] >= SPOT.walkPace).map((s) => [s[0], s[0] + s[1] * MIN]), SPOT.gapMin * MIN)) {
    if (b - a < SPOT.walkMin * MIN) continue;
    const bpm = bpmIn(a, b);
    out.push({ id: `spot:${a}`, kind: bpm != null && bpm >= SPOT.runBpm ? "run" : "walk", from: a, to: b, steps: stepsIn(a, b), bpm });
  }
  // workouts: heart rate high, without a walk's steps
  const line = Math.max(SPOT.hrFloor, (o.rhr ?? 60) + SPOT.hrOver);
  for (const [a, b] of runs(hr.filter((m) => m[1] >= line).map((m) => [m[0], m[0] + MIN]), 3 * MIN)) {
    if (b - a < SPOT.workMin * MIN || out.some((w) => overlap([w.from, w.to], [a, b]) > (b - a) / 2)) continue;
    out.push({ id: `spot:${a}`, kind: "workout", from: a, to: b, steps: stepsIn(a, b), bpm: bpmIn(a, b) });
  }
  const known: [number, number][] = [
    ...o.taken.filter((t) => t.state === "done" || t.state === "running").map((t): [number, number] => [t.from, t.to ?? o.now]),
    ...o.workouts.map((w): [number, number] => [w.startedAt, w.endedAt ?? o.now]),
  ];
  return out
    .filter((s) => o.now - s.to >= SPOT.settleMin * MIN && !(o.dismissed ?? []).includes(s.id))
    .filter((s) => !known.some((k) => overlap(k, [s.from, s.to]) > (s.to - s.from) / 2))
    .sort((a, b) => b.to - a.to).slice(0, SPOT.show);
}
