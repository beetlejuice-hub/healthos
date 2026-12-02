/**
 * The dial (PLAN 243; owner, 2 Dec, on prototypes/home-rethink.html: "I like B and A's focus timer"). The whole 24 hours on
 * one face, midnight at the bottom, noon at the top: last night's sleep as the dark arc, each block on the ring in its
 * colour (done ones thin, missed red), the amber hand at now, a dashed line across the free time to the next block, and
 * the next two named outside the ring. The centre is the focus timer: while something runs, its time left with a ring
 * filling as it goes (tap it for Focus); otherwise the clock and what's next. Tap an arc to edit that block.
 */

import type { CSSProperties } from "react";
import type { Block } from "../lib/dayline";
import { colorOf } from "../lib/dial";
import type { PhoneSession } from "../lib/phone";

const MIN = 60_000, S = 330, C = S / 2, R = 128, W = 22;
const ang = (min: number) => (min / 1440) * 2 * Math.PI + Math.PI / 2; // 0:00 at the bottom
const pt = (r: number, min: number): [number, number] => [C + r * Math.cos(ang(min)), C + r * Math.sin(ang(min))];
/** An arc from minute a to b (minutes after this midnight; negative is last night). */
export function arcD(r: number, a: number, b: number): string {
  if (b - a < 1) return "";
  const [x1, y1] = pt(r, a), [x2, y2] = pt(r, Math.min(b, a + 1439.9));
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 ${b - a > 720 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}
const hmm = (m: number) => `${Math.floor(m / 60)}:${String(Math.max(0, Math.round(m)) % 60).padStart(2, "0")}`;
const inWords = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ""}` : `${m} min`);
const shortName = (t: string) => { const w = t.split(/[\s,:]+/)[0]; return w.length > 12 ? `${w.slice(0, 11)}…` : w; };
const clockOf = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export type DialRun = { title: string; leftMin: number | null; totalMin: number | null; inMin: number; paused: boolean; color: string };
export type DialNext = { title: string; inMin: number; at: number; free: boolean };
/** A block whose time has come and that hasn't been started: the centre asks about it. */
export type DialDue = { title: string; lateMin: number; durMin: number };

export function DayDial({ blocks, missed, sleep, phone, dayStart, now, run, due, next, nextId, onArc, onCentre }: {
  blocks: Block[]; missed: Set<string>; sleep: { start: number; end: number; min: number } | null; phone: PhoneSession[] | null;
  dayStart: number; now: number; run: DialRun | null; due?: DialDue | null; next: DialNext | null; nextId: string | null;
  onArc: (b: Block) => void; onCentre: () => void;
}) {
  const m = (t: number) => (t - dayStart) / MIN, nowMin = m(now);
  const [hx, hy] = pt(R - 16, nowMin), [hx2, hy2] = pt(R + 16, nowMin), [dx, dy] = pt(R, nowMin);
  const named = blocks.filter((b) => b.state === "plan" && b.tempoId && !missed.has(b.tempoId) && b.from >= now - 5 * MIN).sort((a, b) => a.from - b.from).slice(0, 2);
  const lastMiss = blocks.filter((b) => b.tempoId && missed.has(b.tempoId)).at(-1);
  const lab = (min: number, s: string, cls: string, key: string) => {
    const [x, y] = pt(176, min), c = Math.cos(ang(min));
    return <text key={key} x={x} y={y} className={`dd-lab ${cls}`} textAnchor={c > 0.2 ? "start" : c < -0.2 ? "end" : "middle"} dominantBaseline="middle">{s}</text>;
  };
  const nextBlock = blocks.find((b) => b.tempoId === nextId);
  // the focus ring inside: how far through the running block (its planned length), or empty with no timer
  const frac = run && run.totalMin ? Math.max(0, Math.min(1, run.leftMin != null ? 1 - run.leftMin / run.totalMin : run.inMin / run.totalMin)) : 0, L = 2 * Math.PI * 100;
  const runBlock = blocks.find((b) => b.state === "running");
  return (
    <div className="dd" data-running={run ? "1" : undefined}>
      <svg viewBox="-66 -20 462 370" role="img" aria-label="Your day as a 24-hour clock: midnight at the bottom, noon at the top">
        <path d={arcD(R, 0, 1439.9)} fill="none" stroke="var(--dd-track)" strokeWidth={W} />
        {sleep && <path d={arcD(R, m(sleep.start), m(sleep.end))} fill="none" stroke="var(--dd-sleep)" strokeWidth={W} className="dd-sleep"><title>Sleep</title></path>}
        {Array.from({ length: 24 }, (_, h) => { const [x1, y1] = pt(146, h * 60), [x2, y2] = pt(h % 6 ? 150 : 153, h * 60); return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} className={h % 6 ? "dd-tick" : "dd-tick big"} />; })}
        {[[0, "0"], [360, "6"], [720, "12"], [1080, "18"]].map(([mm, s]) => { const [x, y] = pt(161, +mm); return <text key={s} x={x} y={y} className="dd-hour" textAnchor="middle" dominantBaseline="middle">{s}</text>; })}
        {blocks.map((b) => {
          const a = m(b.from), z = b.to != null ? m(b.to) : nowMin;
          const miss = !!b.tempoId && missed.has(b.tempoId), done = b.state === "done", skip = b.state === "skipped";
          const d = arcD(R, a + 2, Math.max(a + 3, z - 2));
          if (!d) return null;
          const col = miss ? "var(--miss)" : colorOf(b);
          return <path key={b.id} d={d} fill="none" stroke={col} strokeWidth={done || skip ? 10 : W} strokeOpacity={done ? 0.55 : skip ? 0.25 : 1}
            className={`dd-arc${b.state === "running" ? " now" : ""}${miss ? " miss" : ""}`} data-state={miss ? "missed" : b.state} onClick={() => onArc(b)}><title>{b.title}</title></path>;
        })}
        {run && runBlock && run.leftMin != null && run.leftMin > 3 && <path d={arcD(R, nowMin, nowMin + run.leftMin - 2)} fill="none" stroke={run.color} strokeOpacity="0.28" strokeWidth={W} className="dd-left" />}
        {nextBlock && <path d={arcD(R + 14, m(nextBlock.from) + 2, m(nextBlock.to ?? nextBlock.from) - 2)} fill="none" stroke={colorOf(nextBlock)} strokeWidth="3" strokeLinecap="round" className="dd-nextmark" />}
        {(phone ?? []).map((s) => { const d = arcD(R - 16, m(s.from), m(s.to ?? now)); return d ? <path key={s.from} d={d} fill="none" stroke="var(--hr)" strokeWidth="4" className="dd-phone"><title>{s.app}</title></path> : null; })}
        {next?.free && nextBlock && m(nextBlock.from) - nowMin > 12 && <path d={arcD(R, nowMin + 8, m(nextBlock.from) - 4)} fill="none" stroke="var(--dd-gap)" strokeWidth="2" strokeDasharray="3 5" />}
        {named.map((b, k) => lab((m(b.from) + m(b.to ?? b.from)) / 2, `${shortName(b.title)} ${clockOf(b.from)}`, k ? "second" : "first", b.id))}
        {lastMiss && lab((m(lastMiss.from) + m(lastMiss.to ?? lastMiss.from)) / 2, "missed", "miss", "miss")}
        {run && <>
          <circle cx={C} cy={C} r="100" fill="none" stroke="var(--dd-track)" strokeWidth="5" />
          <circle cx={C} cy={C} r="100" fill="none" stroke={run.color} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(L * frac).toFixed(1)} ${L.toFixed(1)}`} transform={`rotate(-90 ${C} ${C})`} className="dd-focus" />
        </>}
        <line x1={hx} y1={hy} x2={hx2} y2={hy2} stroke="var(--now)" strokeWidth="4" strokeLinecap="round" />
        <circle cx={dx} cy={dy} r="7" fill="var(--now)" stroke="var(--c-bg)" strokeWidth="3" />
      </svg>
      <button type="button" className="dd-c" onClick={onCentre} aria-label={run ? `Focus on ${run.title}` : due ? `${due.title}: planned now, not started` : "The time now"} style={run ? { "--dd-run": run.color } as CSSProperties : undefined}>
        {run ? <>
          <span className="dd-k">{run.paused ? "On a break" : "Focus"}</span>
          <b className="dd-t">{run.leftMin != null ? hmm(Math.abs(run.leftMin)) : hmm(run.inMin)}</b>
          <span className="dd-on"><b>{run.title}</b>{run.leftMin == null ? "so far · no timer" : run.leftMin >= 0 ? `left of ${hmm(run.totalMin ?? 0)}` : `over · planned ${hmm(run.totalMin ?? 0)}`}</span>
        </> : <>
          <b className="dd-t">{clockOf(now)}</b>
          {due ? <span className="dd-on dd-due"><b>{due.title}</b>{due.lateMin >= 2 ? `${inWords(due.lateMin)} late` : "planned now"}, not started</span> : next ? <span className="dd-on"><b>{next.title}</b>in <em>{inWords(next.inMin)}</em>{next.free ? " · free till then" : ""}</span> : <span className="dd-on">nothing else planned</span>}
        </>}
      </button>
    </div>
  );
}
