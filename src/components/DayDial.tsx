/**
 * The dial, while a block runs (PLAN 244; owner, 2 Dec: "dial is 2+3 as u chose … make sure w the dial it looks nice and
 * it wont be cramped (text)"). Plan & did (2) with the Time Timer (3): the whole 24 hours, midnight at the bottom, noon
 * at the top. Outside, the plan as the morning meant it (done ones dimmed, missed red); inside, what really happened
 * (last night's sleep, every block in its colour, the phone as a thin coral line); the amber hand at now. In the middle
 * the running block's time left as a slice that shrinks clockwise from 12, around a solid disc that holds the words —
 * big enough for a two-line name. Tap the centre for Focus, an arc to edit that block.
 */

import type { CSSProperties } from "react";
import type { Block } from "../lib/dayline";
import { colorOf } from "../lib/dial";
import type { PhoneSession } from "../lib/phone";

const MIN = 60_000, S = 330, C = S / 2;
/** The rings, outside in: the plan, what happened, the phone; then the slice and the disc with the words. */
export const DIAL = { plan: 138, planW: 12, did: 116, didW: 18, phone: 103, slice: 97, disc: 74 } as const;
const ang = (min: number) => (min / 1440) * 2 * Math.PI + Math.PI / 2; // 0:00 at the bottom
const pt = (r: number, min: number): [number, number] => [C + r * Math.cos(ang(min)), C + r * Math.sin(ang(min))];
/** An arc from minute a to b (minutes after this midnight; negative is last night). */
export function arcD(r: number, a: number, b: number): string {
  if (b - a < 1) return "";
  const [x1, y1] = pt(r, a), [x2, y2] = pt(r, Math.min(b, a + 1439.9));
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 ${b - a > 720 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}
/** The time-left slice: from 12 o'clock clockwise, `frac` of the circle, between the disc and `r`. */
export function sliceD(frac: number, r: number = DIAL.slice, r0: number = DIAL.disc): string {
  const f = Math.max(0, Math.min(0.9999, frac));
  if (f <= 0) return "";
  const a = f * 2 * Math.PI, sx = (rr: number) => C + rr * Math.sin(a), sy = (rr: number) => C - rr * Math.cos(a), big = f > 0.5 ? 1 : 0;
  return `M${C} ${C - r} A${r} ${r} 0 ${big} 1 ${sx(r).toFixed(1)} ${sy(r).toFixed(1)} L${sx(r0).toFixed(1)} ${sy(r0).toFixed(1)} A${r0} ${r0} 0 ${big} 0 ${C} ${C - r0} Z`;
}
const hmm = (m: number) => `${Math.floor(Math.abs(m) / 60)}:${String(Math.round(Math.abs(m)) % 60).padStart(2, "0")}`;

export type DialRun = { title: string; leftMin: number | null; totalMin: number | null; inMin: number; paused: boolean; color: string; /** a short line on top: the break, the 2nd run */ note?: string };
/** A block as the morning planned it (minutes after midnight). */
export type DialPlan = { id: string; title: string; cat: string; from: number; to: number; state: "plan" | "done" | "missed" | "skipped" | "running" };

export function DayDial({ plan, blocks, sleep, phone, dayStart, now, run, onArc, onCentre }: {
  plan: DialPlan[]; blocks: Block[]; sleep: { start: number; end: number } | null; phone: PhoneSession[] | null;
  dayStart: number; now: number; run: DialRun; onArc: (tempoId: string | undefined) => void; onCentre: () => void;
}) {
  const m = (t: number) => (t - dayStart) / MIN, nowMin = m(now);
  const [hx, hy] = pt(DIAL.did - 14, nowMin), [hx2, hy2] = pt(DIAL.plan + 10, nowMin), [dx, dy] = pt(DIAL.plan, nowMin);
  // the slice: what's left of the planned length; with no timer, how far into the hour it is
  const frac = run.totalMin && run.leftMin != null ? Math.max(0, run.leftMin) / run.totalMin : run.leftMin == null ? (run.inMin % 60) / 60 : 0;
  const did = blocks.filter((b) => b.state === "done" || b.state === "running");
  const over = run.leftMin != null && run.leftMin < 0;
  return (
    <div className="dd" data-running="1">
      <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label="Your day as a 24-hour clock: the plan outside, what happened inside, the time left in the middle">
        <path d={arcD(DIAL.plan, 0, 1439.9)} fill="none" stroke="var(--dd-track)" strokeWidth={DIAL.planW} />
        <path d={arcD(DIAL.did, 0, 1439.9)} fill="none" stroke="var(--dd-track)" strokeWidth={DIAL.didW} />
        {[[0, "0"], [360, "6"], [720, "12"], [1080, "18"]].map(([mm, s]) => { const [x, y] = pt(156, +mm); return <text key={s} x={x} y={y} className="dd-hour" textAnchor="middle" dominantBaseline="middle">{s}</text>; })}
        {plan.map((p) => {
          const d = arcD(DIAL.plan, p.from + 2, Math.max(p.from + 3, p.to - 2));
          if (!d) return null;
          const col = p.state === "missed" ? "var(--miss)" : colorOf({ cat: p.cat, title: p.title, state: "plan" });
          return <path key={p.id} d={d} fill="none" stroke={col} strokeWidth={DIAL.planW} strokeOpacity={p.state === "done" || p.state === "skipped" ? 0.45 : 1}
            className={`dd-arc dd-plan${p.state === "missed" ? " miss" : ""}`} data-state={p.state} onClick={() => onArc(p.id)}><title>{p.title}</title></path>;
        })}
        {sleep && <path d={arcD(DIAL.did, m(sleep.start), m(sleep.end))} fill="none" stroke="var(--dd-sleep)" strokeWidth={DIAL.didW} className="dd-sleep"><title>Sleep</title></path>}
        {did.map((b) => {
          const d = arcD(DIAL.did, m(b.from) + 1, Math.max(m(b.from) + 2, (b.to != null ? m(b.to) : nowMin) - 1));
          return d ? <path key={b.id} d={d} fill="none" stroke={colorOf(b)} strokeWidth={DIAL.didW} className={`dd-arc dd-did${b.state === "running" ? " now" : ""}`} data-state={b.state} onClick={() => onArc(b.tempoId)}><title>{b.title}</title></path> : null;
        })}
        {(phone ?? []).map((s) => { const d = arcD(DIAL.phone, m(s.from), m(s.to ?? now)); return d ? <path key={s.from} d={d} fill="none" stroke="var(--hr)" strokeWidth="3" className="dd-phone"><title>{s.app}</title></path> : null; })}
        <circle cx={C} cy={C} r={(DIAL.slice + DIAL.disc) / 2} fill="none" stroke="var(--dd-track)" strokeWidth={DIAL.slice - DIAL.disc} />
        {!over && <path d={sliceD(frac)} fill={run.color} fillOpacity={run.paused ? 0.4 : 0.85} className="dd-slice" />}
        <circle cx={C} cy={C} r={DIAL.disc} className="dd-disc" />
        <line x1={hx} y1={hy} x2={hx2} y2={hy2} stroke="var(--now)" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx={dx} cy={dy} r="6" fill="var(--now)" stroke="var(--c-bg)" strokeWidth="2.5" />
      </svg>
      <button type="button" className="dd-c" onClick={onCentre} aria-label={`Focus on ${run.title}`} style={{ "--dd-run": run.color } as CSSProperties}>
        {(run.note || run.paused) && <span className="dd-k">{run.note ?? "On a break"}</span>}
        <b className="dd-t" data-over={over || undefined}>{run.leftMin != null ? `${over ? "+" : ""}${hmm(run.leftMin)}` : hmm(run.inMin)}</b>
        <span className="dd-name">{run.title}</span>
        <span className="dd-sub">{run.leftMin == null ? "so far · no timer" : !over ? `left of ${hmm(run.totalMin ?? 0)}` : `over · planned ${hmm(run.totalMin ?? 0)}`}</span>
      </button>
    </div>
  );
}

/** The legend under the dial, in words. */
export const DialKey = ({ plannedMin, doneMin }: { plannedMin: number; doneMin: number }) => (
  <p className="dd-key">outside the plan · inside what happened{plannedMin ? <> · <b>{hmm(plannedMin)}</b> planned, <b>{hmm(doneMin)}</b> done</> : null}</p>
);
