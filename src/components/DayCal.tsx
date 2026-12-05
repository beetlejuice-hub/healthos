/**
 * The day as a calendar (owner, 2 Dec: "lets just scrap this dial idea, lets just have a collapsable calendar-style daily
 * view … a super cool and simple collapsable calendar-like view of my upcoming tasks, where i am now in the day, so like
 * a nice day overview"). Hours down the side, each block as tall as it is long, the amber line at now. Folded: the next
 * few hours around now; open: the whole day. Done ones dimmed with a tick, missed in red, the running one filling up.
 * Free time of half an hour or more is a quiet slot — tap it to plan something there. Tap a block to edit it.
 *
 * Owner, 2 Dec ("do 1" — drag to move blocks): hold a block that's still to come (or missed) and drag it; it lands on the
 * 5 minutes and what it lands on moves after it (Tempo's place). With a mouse it moves as soon as it's dragged.
 * Line up ("hit a button and click on no set time and planned task to make it in order, which is going to start the 1st
 * item, and add the others below it"): while `pick` is on, a tap numbers a block or a No set time chip instead.
 */

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPE } from "react";
import type { Block } from "../lib/dayline";
import { dur, hm } from "../lib/tempoday";
import { lanesOf } from "../lib/daycal";

const MIN = 60_000;
const CAL = { before: 30, after: 4 * 60 } as const; // folded: from half an hour ago to 4 h after now
const HOLD = { ms: 280, slop: 8, mouse: 4 } as const; // a finger holds still this long to pick a block up; past slop it scrolls

/** Where a dragged block lands: on the 5 minutes, not before now. */
export const dropAt = (a: number, dy: number, px: number, nowMin: number) => Math.max(Math.ceil(nowMin / 5) * 5, Math.round((a + dy / px) / 5) * 5);

export type Loose = { id: string; title: string; dur: number; color: string };

export function DayCal({ blocks, dayStart, now, runEnd, missed, sleep, loose, open, bar, onToggle, onTap, onFree, color, onMove, pick, onPick, onLineUp, onPast, other = false }: {
  blocks: Block[]; dayStart: number; now: number; /** another day than today (PLAN 250): no now line, the whole day, free time all of it */ other?: boolean;
  /** When the running block is planned to end (ms), to draw its whole slot. */
  runEnd: number | null;
  /** Tempo ids of today's missed blocks. */
  missed: Set<string>;
  sleep: { start: number; end: number } | null; loose: Loose[]; open: boolean;
  /** Opened from Today's calendar bar (PLAN 248): the bar closes it, so no "Just the next few hours" here. */ bar?: boolean;
  onToggle: () => void; onTap: (tempoId: string | undefined) => void; onFree?: (min: number) => void; color: (b: Block) => string;
  /** A block dragged to a new start (minutes of the day). */
  onMove?: (tempoId: string, startMin: number) => void;
  /** Line up: the picked ones, in order (null: not picking). */
  pick?: string[] | null; onPick?: (tempoId: string) => void; onLineUp?: () => void;
  /** Empty time already gone by (owner, 5 Dec: "i can just click the no task part and add"): what you did then. Minutes of the day. */
  onPast?: (fromMin: number, toMin: number) => void;
}) {
  const [drag, setDrag] = useState<{ id: string; dy: number } | null>(null);
  const press = useRef<{ id: string; y0: number; on: boolean; mouse: boolean; t?: ReturnType<typeof setTimeout>; moved?: boolean } | null>(null);
  const grid = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null), swallow = useRef(false);
  // No set time → the day (owner, 3 Dec: "add no set times next to it so i can easily drag and drop them into timeline")
  const [ldrag, setLdrag] = useState<{ id: string; title: string; dur: number; color: string; x: number; y: number; at: number | null } | null>(null);
  const lpress = useRef<{ l: Loose; x0: number; y0: number; on: boolean; mouse: boolean; t?: ReturnType<typeof setTimeout> } | null>(null);
  // a held block keeps the page still while it's dragged (iOS scrolls unless the touchmove is stopped)
  useEffect(() => {
    const el = root.current; if (!el) return;
    const stop = (e: TouchEvent) => { if (press.current?.on || lpress.current?.on) e.preventDefault(); };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, []);
  const m = (t: number) => (t - dayStart) / MIN, nowMin = other ? -1 : m(now);
  const PX = open ? 0.8 : 1.15; // px a minute: an hour is 69 px folded, 48 px for the whole day
  const shown = blocks.filter((b) => b.state !== "skipped" || open);
  const span = (b: Block) => { const a = m(b.from); return { a, z: b.state === "running" ? Math.max(nowMin + 1, runEnd != null ? m(runEnd) : nowMin + 1) : Math.max(a + 5, m(b.to ?? now)) }; };
  const spans = shown.map((b) => ({ b, ...span(b) }));
  const wake = sleep ? m(sleep.end) : null;
  const from = open || other ? Math.max(0, Math.floor(Math.min(...(other ? [] : [nowMin]), wake ?? 7 * 60, ...spans.map((s) => s.a)) / 60) * 60)
    : Math.max(0, Math.floor((nowMin - CAL.before) / 30) * 30);
  const to = open || other ? Math.min(30 * 60, Math.ceil(Math.max(nowMin + 60, 22 * 60, ...spans.map((s) => s.z)) / 60) * 60) : (() => { const z = Math.ceil((nowMin + CAL.after) / 60) * 60, edge = spans.filter((x) => x.a >= z && x.a < z + 60).sort((p, q) => p.a - q.a)[0]; return edge ? Math.ceil(edge.z / 30) * 30 : z; })(); // a block just past the fold comes in whole
  const y = (min: number) => (min - from) * PX;
  const inView = spans.filter((s) => s.z > from && s.a < to).map((s) => ({ ...s, a: Math.max(s.a, from), z: Math.min(s.z, to) }));
  const placed = lanesOf(inView);
  // free time from now on, between what's planned: 30 min or more
  const ahead = inView.filter((s) => s.z > nowMin && s.b.state !== "skipped").sort((p, q) => p.a - q.a);
  const free: { a: number; z: number }[] = [];
  let cur = Math.max(nowMin, from);
  for (const s of [...ahead, { a: to, z: to }]) { if (s.a - cur >= 30) free.push({ a: Math.ceil(cur / 5) * 5, z: s.a }); cur = Math.max(cur, s.z); }
  // empty time behind you, 15 min or more, from waking (or the top) to now: tap it to say what you did
  const was: { a: number; z: number }[] = [];
  if (onPast && !other) {
    let c = Math.max(from, wake ?? from);
    for (const s of [...inView.filter((x) => x.a < nowMin && x.b.state !== "skipped").sort((p, q) => p.a - q.a), { a: nowMin, z: nowMin }]) { const e = Math.min(s.a, nowMin); if (e - c >= 15) was.push({ a: Math.ceil(c / 5) * 5, z: Math.floor(e / 5) * 5 }); c = Math.max(c, s.z); }
  }
  const hours: number[] = []; for (let h = Math.ceil(from / 60) * 60; h <= to; h += 60) hours.push(h);
  const sleepSpan = sleep ? { a: Math.max(from, m(sleep.start)), z: Math.min(to, m(sleep.end)) } : null;
  const hidden = open ? 0 : spans.filter((s) => s.z <= from || s.a >= to).length;
  const picking = pick != null;
  const movable = (st: string, b: Block) => !picking && !!onMove && !!b.tempoId && (st === "plan" || st === "missed");
  const down = (e: RPE<HTMLButtonElement>, id: string) => {
    const mouse = e.pointerType === "mouse";
    if (mouse && e.button !== 0) return;
    const p = { id, y0: e.clientY, on: false, mouse } as NonNullable<typeof press.current>;
    const el = e.currentTarget, pid = e.pointerId;
    if (!mouse) p.t = setTimeout(() => { p.on = true; try { el.setPointerCapture(pid); } catch { /* gone */ } navigator.vibrate?.(8); setDrag({ id, dy: 0 }); }, HOLD.ms);
    press.current = p;
  };
  const move = (e: RPE<HTMLButtonElement>) => {
    const p = press.current; if (!p) return;
    const dy = e.clientY - p.y0;
    if (!p.on) {
      if (p.mouse && Math.abs(dy) > HOLD.mouse) { p.on = true; e.currentTarget.setPointerCapture(e.pointerId); }
      else if (!p.mouse && Math.abs(dy) > HOLD.slop) { clearTimeout(p.t); press.current = null; return; } // a scroll
      else return;
    }
    p.moved = true;
    setDrag({ id: p.id, dy });
  };
  const up = (e: RPE<HTMLButtonElement>, a: number) => {
    const p = press.current; press.current = null;
    if (!p) return;
    clearTimeout(p.t);
    if (!p.on) return;
    swallow.current = true; // the click that follows a drag isn't a tap
    setDrag(null);
    const at = dropAt(a, e.clientY - p.y0, PX, nowMin);
    if (p.moved && at !== Math.round(a)) onMove?.(p.id, at % 1440);
  };
  const cancel = () => { if (press.current) clearTimeout(press.current.t); press.current = null; setDrag(null); };
  // a No set time chip: held (or dragged, with a mouse) it follows the finger; let go over the day and it lands there
  const atOf = (cy: number) => { const r = grid.current?.getBoundingClientRect(); if (!r || cy < r.top - 10 || cy > r.bottom + 10) return null; return Math.max(Math.ceil(nowMin / 5) * 5, Math.round((from + (cy - r.top) / PX) / 5) * 5); };
  const lDown = (e: RPE<HTMLButtonElement>, l: Loose) => {
    const mouse = e.pointerType === "mouse"; if (mouse && e.button !== 0) return;
    const p = { l, x0: e.clientX, y0: e.clientY, on: false, mouse } as NonNullable<typeof lpress.current>;
    const el = e.currentTarget, pid = e.pointerId;
    if (!mouse) p.t = setTimeout(() => { p.on = true; try { el.setPointerCapture(pid); } catch { /* gone */ } navigator.vibrate?.(8); setLdrag({ id: l.id, title: l.title, dur: l.dur, color: l.color, x: p.x0, y: p.y0, at: null }); }, HOLD.ms);
    lpress.current = p;
  };
  const lMove = (e: RPE<HTMLButtonElement>) => {
    const p = lpress.current; if (!p) return;
    const d = Math.hypot(e.clientX - p.x0, e.clientY - p.y0);
    if (!p.on) {
      if (p.mouse && d > HOLD.mouse) { p.on = true; e.currentTarget.setPointerCapture(e.pointerId); }
      else if (!p.mouse && d > HOLD.slop) { clearTimeout(p.t); lpress.current = null; return; }
      else return;
    }
    if (e.clientY > innerHeight - 70) scrollBy(0, 14); else if (e.clientY < 90) scrollBy(0, -14);
    setLdrag({ id: p.l.id, title: p.l.title, dur: p.l.dur, color: p.l.color, x: e.clientX, y: e.clientY, at: atOf(e.clientY) });
  };
  const lUp = (e: RPE<HTMLButtonElement>) => {
    const p = lpress.current; lpress.current = null; if (!p) return;
    clearTimeout(p.t); if (!p.on) return;
    swallow.current = true; setLdrag(null);
    const at = atOf(e.clientY); if (at != null) onMove?.(p.l.id, at % 1440);
  };
  const lCancel = () => { if (lpress.current) clearTimeout(lpress.current.t); lpress.current = null; setLdrag(null); };
  return (
    <div ref={root} className="dc" data-open={open || undefined} data-pick={picking || undefined} data-ldrag={ldrag ? true : undefined}>
      {loose.length > 0 && <div className="dc-loose" role="group" aria-label="No set time">
        <span>No set time{onMove && !picking ? <small> · hold one, drag it into the day</small> : null}</span>
        {loose.map((l) => { const n = picking ? pick!.indexOf(l.id) + 1 : 0; return (
          <button key={l.id} type="button" style={{ "--c": l.color } as CSSProperties} data-n={n || undefined} data-drag={ldrag?.id === l.id || undefined}
            onPointerDown={!picking && onMove ? (e) => lDown(e, l) : undefined} onPointerMove={!picking && onMove ? lMove : undefined} onPointerUp={!picking && onMove ? lUp : undefined} onPointerCancel={!picking && onMove ? lCancel : undefined}
            onContextMenu={!picking && onMove ? (e) => e.preventDefault() : undefined}
            onClick={() => { if (swallow.current) { swallow.current = false; return; } if (picking) onPick?.(l.id); else onTap(l.id); }}
            aria-label={`${l.title}, no set time${picking ? (n ? `: number ${n}` : ": line up") : ": edit"}`}>{n ? <i className="dc-n">{n}</i> : null}{l.title}<small>{dur(l.dur)}</small></button>); })}
      </div>}
      <div ref={grid} className="dc-grid" style={{ height: y(to) }} role="group" aria-label={open ? "The whole day" : "The next few hours"}>
        {hours.map((h) => <div key={h} className="dc-h" style={{ top: y(h) }}>{Math.abs(h - nowMin) > 14 && <span>{hm(h % 1440)}</span>}</div>)}{/* an hour under the now pill: the pill stands for it (as Tempo) */}
        {sleepSpan && sleepSpan.z - sleepSpan.a >= 10 && <div className="dc-sleep" style={{ top: y(sleepSpan.a), height: (sleepSpan.z - sleepSpan.a) * PX }}><span>Sleep</span></div>}
        {onFree && !picking && free.map((f) => (
          <button key={`f${f.a}`} type="button" className="dc-free" data-tall={(f.z - f.a) * PX > 60 || undefined} style={{ top: y(f.a) + 2, height: Math.max(20, (f.z - f.a) * PX - 4) }} onClick={() => onFree(f.a)} aria-label={`${dur(f.z - f.a)} free from ${hm(f.a % 1440)}: plan something`}>
            <span>{dur(f.z - f.a)} free</span><em>+ Plan</em>
          </button>
        ))}
        {onPast && !picking && was.map((f) => (
          <button key={`w${f.a}`} type="button" className="dc-free dc-was" data-tall={(f.z - f.a) * PX > 60 || undefined} style={{ top: y(f.a) + 2, height: Math.max(20, (f.z - f.a) * PX - 4) }} onClick={() => onPast(f.a, f.z)} aria-label={`${dur(f.z - f.a)} with nothing logged from ${hm(f.a % 1440)}: tap to fill it in`}>
            <span>{dur(f.z - f.a)}</span><em>+ What I did</em>
          </button>
        ))}
        {placed.map(({ b, a, z, lane, lanes }) => {
          const h = (z - a) * PX, isMissed = !!b.tempoId && missed.has(b.tempoId), st = isMissed ? "missed" : b.state;
          const real = span(b), short = h < 46;
          const p = b.state === "running" ? Math.min(1, Math.max(0, (nowMin - real.a) / Math.max(1, real.z - real.a))) : 0;
          const can = movable(st, b), dragging = drag?.id === b.tempoId && !!b.tempoId;
          const pickable = picking && !!b.tempoId && (st === "plan" || st === "missed"), n = pickable ? pick!.indexOf(b.tempoId!) + 1 : 0;
          const at = dragging ? dropAt(real.a, drag!.dy, PX, nowMin) : real.a, len = real.z - real.a;
          return (
            <button key={b.id} type="button" className="dc-b" data-s={st} data-short={short || undefined} data-drag={dragging || undefined} data-can={can || undefined}
              data-pickable={pickable || undefined} data-n={n || undefined} disabled={!b.tempoId || (picking && !pickable)}
              style={{ top: y(a) + 1, height: Math.max(18, h - 2), left: `calc(var(--dc-l) + (100% - var(--dc-l)) * ${lane / lanes})`, width: `calc((100% - var(--dc-l)) / ${lanes} - 3px)`, "--c": color(b), "--p": p,
                ...(dragging ? { transform: `translateY(${(at - real.a) * PX}px)` } : {}) } as CSSProperties}
              onPointerDown={can ? (e) => down(e, b.tempoId!) : undefined} onPointerMove={can ? move : undefined} onPointerUp={can ? (e) => up(e, real.a) : undefined} onPointerCancel={can ? cancel : undefined}
              onContextMenu={can ? (e) => e.preventDefault() : undefined}
              onClick={() => { if (swallow.current) { swallow.current = false; return; } if (pickable) onPick?.(b.tempoId!); else onTap(b.tempoId); }}
              aria-label={`${b.title}, ${hm(real.a % 1440)}–${hm(real.z % 1440)}${st === "missed" ? ", missed" : st === "done" ? ", done" : st === "running" ? ", now" : ""}${b.locked && st === "plan" ? ", fixed time" : ""}${pickable ? (n ? `: number ${n}` : ": line up") : ": edit"}`}>
              <b>{n ? <i className="dc-n">{n}</i> : null}{st === "done" ? "✓ " : ""}{b.locked && st === "plan" ? <i className="dc-pin" title="Fixed time" aria-hidden="true">⌖</i> : null}{b.title}</b>
              <small>{hm(at % 1440)}–{hm((at + len) % 1440)}{short ? "" : ` · ${dur(Math.round(len))}`}{st === "missed" && !dragging ? " · missed" : ""}</small>
            </button>
          );
        })}
        {ldrag?.at != null && <div className="dc-drop" style={{ top: y(ldrag.at), height: Math.max(18, ldrag.dur * PX), "--c": ldrag.color } as CSSProperties} aria-hidden="true"><span>{hm(ldrag.at % 1440)}–{hm((ldrag.at + ldrag.dur) % 1440)}</span></div>}
        {nowMin >= from && nowMin <= to && <div className="dc-now" style={{ top: y(nowMin) }} aria-hidden="true"><span>{hm(Math.floor(nowMin) % 1440)}</span><i /></div>}
      </div>
      {ldrag && <div className="dc-ghost" style={{ left: ldrag.x, top: ldrag.y, "--c": ldrag.color } as CSSProperties} aria-hidden="true">{ldrag.title}<small>{ldrag.at != null ? hm(ldrag.at % 1440) : "drop on the day"}</small></div>}
      {!picking && <div className="dc-foot">
        {!bar && <button type="button" className="dc-toggle" aria-expanded={open} onClick={onToggle}>{open ? "Just the next few hours ▴" : `The whole day${hidden ? ` · ${hidden} more` : ""} ▾`}</button>}
        {onLineUp && <button type="button" className="dc-toggle dc-lineup" onClick={onLineUp}>Line up</button>}
      </div>}
    </div>
  );
}
