/**
 * The day as a calendar (owner, 2 Dec: "lets just scrap this dial idea, lets just have a collapsable calendar-style daily
 * view … a super cool and simple collapsable calendar-like view of my upcoming tasks, where i am now in the day, so like
 * a nice day overview"). Hours down the side, each block as tall as it is long, the amber line at now. Folded: the next
 * few hours around now; open: the whole day. Done ones dimmed with a tick, missed in red, the running one filling up.
 * Free time of half an hour or more is a quiet slot — tap it to plan something there. Tap a block to edit it.
 */

import type { CSSProperties } from "react";
import type { Block } from "../lib/dayline";
import { dur, hm } from "../lib/tempoday";
import { lanesOf } from "../lib/daycal";

const MIN = 60_000;
const CAL = { before: 30, after: 4 * 60 } as const; // folded: from half an hour ago to 4 h after now

export type Loose = { id: string; title: string; dur: number; color: string };

export function DayCal({ blocks, dayStart, now, runEnd, missed, sleep, loose, open, onToggle, onTap, onFree, color }: {
  blocks: Block[]; dayStart: number; now: number;
  /** When the running block is planned to end (ms), to draw its whole slot. */
  runEnd: number | null;
  /** Tempo ids of today's missed blocks. */
  missed: Set<string>;
  sleep: { start: number; end: number } | null; loose: Loose[]; open: boolean;
  onToggle: () => void; onTap: (tempoId: string | undefined) => void; onFree?: (min: number) => void; color: (b: Block) => string;
}) {
  const m = (t: number) => (t - dayStart) / MIN, nowMin = m(now);
  const PX = open ? 0.8 : 1.15; // px a minute: an hour is 69 px folded, 48 px for the whole day
  const shown = blocks.filter((b) => b.state !== "skipped" || open);
  const span = (b: Block) => { const a = m(b.from); return { a, z: b.state === "running" ? Math.max(nowMin + 1, runEnd != null ? m(runEnd) : nowMin + 1) : Math.max(a + 5, m(b.to ?? now)) }; };
  const spans = shown.map((b) => ({ b, ...span(b) }));
  const wake = sleep ? m(sleep.end) : null;
  const from = open ? Math.max(0, Math.floor(Math.min(nowMin, wake ?? 7 * 60, ...spans.map((s) => s.a)) / 60) * 60)
    : Math.max(0, Math.floor((nowMin - CAL.before) / 30) * 30);
  const to = open ? Math.min(30 * 60, Math.ceil(Math.max(nowMin + 60, 22 * 60, ...spans.map((s) => s.z)) / 60) * 60) : (() => { const z = Math.ceil((nowMin + CAL.after) / 60) * 60, edge = spans.filter((x) => x.a >= z && x.a < z + 60).sort((p, q) => p.a - q.a)[0]; return edge ? Math.ceil(edge.z / 30) * 30 : z; })(); // a block just past the fold comes in whole
  const y = (min: number) => (min - from) * PX;
  const inView = spans.filter((s) => s.z > from && s.a < to).map((s) => ({ ...s, a: Math.max(s.a, from), z: Math.min(s.z, to) }));
  const placed = lanesOf(inView);
  // free time from now on, between what's planned: 30 min or more
  const ahead = inView.filter((s) => s.z > nowMin && s.b.state !== "skipped").sort((p, q) => p.a - q.a);
  const free: { a: number; z: number }[] = [];
  let cur = Math.max(nowMin, from);
  for (const s of [...ahead, { a: to, z: to }]) { if (s.a - cur >= 30) free.push({ a: Math.ceil(cur / 5) * 5, z: s.a }); cur = Math.max(cur, s.z); }
  const hours: number[] = []; for (let h = Math.ceil(from / 60) * 60; h <= to; h += 60) hours.push(h);
  const sleepSpan = sleep ? { a: Math.max(from, m(sleep.start)), z: Math.min(to, m(sleep.end)) } : null;
  const hidden = open ? 0 : spans.filter((s) => s.z <= from || s.a >= to).length;
  return (
    <div className="dc" data-open={open || undefined}>
      <div className="dc-grid" style={{ height: y(to) }} role="group" aria-label={open ? "The whole day" : "The next few hours"}>
        {hours.map((h) => <div key={h} className="dc-h" style={{ top: y(h) }}>{Math.abs(h - nowMin) > 14 && <span>{hm(h % 1440)}</span>}</div>)}{/* an hour under the now pill: the pill stands for it (as Tempo) */}
        {sleepSpan && sleepSpan.z - sleepSpan.a >= 10 && <div className="dc-sleep" style={{ top: y(sleepSpan.a), height: (sleepSpan.z - sleepSpan.a) * PX }}><span>Sleep</span></div>}
        {onFree && free.map((f) => (
          <button key={`f${f.a}`} type="button" className="dc-free" data-tall={(f.z - f.a) * PX > 60 || undefined} style={{ top: y(f.a) + 2, height: Math.max(20, (f.z - f.a) * PX - 4) }} onClick={() => onFree(f.a)} aria-label={`${dur(f.z - f.a)} free from ${hm(f.a % 1440)}: plan something`}>
            <span>{dur(f.z - f.a)} free</span><em>+ Plan</em>
          </button>
        ))}
        {placed.map(({ b, a, z, lane, lanes }) => {
          const h = (z - a) * PX, isMissed = !!b.tempoId && missed.has(b.tempoId), st = isMissed ? "missed" : b.state;
          const real = span(b), short = h < 46;
          const p = b.state === "running" ? Math.min(1, Math.max(0, (nowMin - real.a) / Math.max(1, real.z - real.a))) : 0;
          return (
            <button key={b.id} type="button" className="dc-b" data-s={st} data-short={short || undefined} disabled={!b.tempoId}
              style={{ top: y(a) + 1, height: Math.max(18, h - 2), left: `calc(var(--dc-l) + (100% - var(--dc-l)) * ${lane / lanes})`, width: `calc((100% - var(--dc-l)) / ${lanes} - 3px)`, "--c": color(b), "--p": p } as CSSProperties}
              onClick={() => onTap(b.tempoId)} aria-label={`${b.title}, ${hm(real.a % 1440)}–${hm(real.z % 1440)}${st === "missed" ? ", missed" : st === "done" ? ", done" : st === "running" ? ", now" : ""}: edit`}>
              <b>{st === "done" ? "✓ " : ""}{b.title}</b>
              <small>{hm(real.a % 1440)}–{hm(real.z % 1440)}{short ? "" : ` · ${dur(Math.round(real.z - real.a))}`}{st === "missed" ? " · missed" : ""}</small>
            </button>
          );
        })}
        {nowMin >= from && nowMin <= to && <div className="dc-now" style={{ top: y(nowMin) }} aria-hidden="true"><span>{hm(Math.floor(nowMin) % 1440)}</span><i /></div>}
      </div>
      {loose.length > 0 && <div className="dc-loose" role="group" aria-label="No set time">
        <span>No set time</span>
        {loose.map((l) => <button key={l.id} type="button" style={{ "--c": l.color } as CSSProperties} onClick={() => onTap(l.id)} aria-label={`${l.title}, no set time: edit`}>{l.title}<small>{dur(l.dur)}</small></button>)}
      </div>}
      <button type="button" className="dc-toggle" aria-expanded={open} onClick={onToggle}>{open ? "Just the next few hours ▴" : `The whole day${hidden ? ` · ${hidden} more` : ""} ▾`}</button>
    </div>
  );
}
