/**
 * The top of Today, remade (PLAN 244; owner, 2 Dec: "it should be easy for me to just open the app, start a task … at
 * morning when i wake up and open the app i should see the morning routine ready to start, below that the stats from
 * sleep, whats recommended for today" + "even if i just see that i am not hitting protein goal, or not hitting steps,
 * or overeating a lot, that will subconsciously make me drift more towards the set goal … screentime too").
 * Mocked in prototypes/today-remade.html. The morning card, Start next (one pick and the ranked rest), the
 * recommended rows, and the four bars with a "where you'd be by now" line. Order and pace in lib/startnext.
 */

import React, { useState } from "react";
import type { TempoItem } from "../lib/tempoday";
import { dur, hm } from "../lib/tempoday";
import { colorOf } from "../lib/dial";
import { pace, type Miss, type PaceKind, type Pick } from "../lib/startnext";

const col = (i: TempoItem) => colorOf({ cat: i.category, title: i.title, state: "plan" });
const fmt = (n: number) => Math.round(n).toLocaleString("en-GB");

/** Before noon: the morning routine, ready — its steps in view, one tap starts it. */
export function MorningCard({ item, miss, busy, onStart, onNotToday, onSteps, onEdit }: {
  item: TempoItem; miss?: Miss; busy: boolean; onStart: () => void; onNotToday: () => void; onSteps: (s: { t: string; done: boolean }[]) => void; onEdit: () => void;
}) {
  const steps = item.steps ?? [];
  return (
    <section className="tt-morning" style={{ "--c": col(item) } as React.CSSProperties} aria-label="Your morning">
      <div className="tt-k">Your morning · ready{miss && miss.planned >= 4 ? <span className="tt-tag" data-low={miss.done / miss.planned <= 0.25 || undefined}>done {miss.done} of the last {miss.planned}</span> : null}</div>
      <button type="button" className="tt-title" onClick={onEdit} aria-label={`${item.title}: edit`}>{item.title}</button>
      {steps.length > 0 && <ol className="tt-steps" aria-label="Steps">{steps.map((s, k) => (
        <li key={k}><button type="button" aria-pressed={s.done} onClick={() => onSteps(steps.map((x, j) => (j === k ? { ...x, done: !x.done } : x)))}>{s.t}</button></li>
      ))}</ol>}
      <div className="dv-btns">
        <button type="button" className="pill-btn hi" disabled={busy} onClick={onStart}>Start · {dur(item.dur)}</button>
        <button type="button" className="pill-btn" disabled={busy} onClick={onNotToday}>Not today</button>
      </div>
      {item.start != null && <p className="tt-note">Planned {hm(item.start)}</p>}
    </section>
  );
}

/**
 * Nothing running: the one to start, small (owner, 2 Dec: "make this a little smaller somehow") — its name, one line of
 * why, Start. The ones after it are chips: a tap lifts one into the card (it doesn't start it), "+N" shows the rest.
 */
export function StartNextCard({ picks, chosen, onChoose, free, busy, sheet, empty = "Nothing left on the plan for today.", onStart, onEdit, onSheet, onLineUp }: {
  picks: Pick[]; chosen?: string | null; onChoose?: (id: string | null) => void; free?: string; miss?: Record<string, Miss>;
  busy: boolean; empty?: string; sheet: boolean; onStart: (i: TempoItem) => void; onEdit: (id: string) => void; onSheet: () => void; /** Line up a few, in order */ onLineUp?: () => void;
}) {
  const [all, setAll] = useState(false);
  const top = picks.find((p) => p.item.id === chosen) ?? picks[0], rest = picks.filter((p) => p !== top), shown = all ? rest : rest.slice(0, 2);
  if (!top) return (
    <section className="tt-next" aria-label="Start next">
      <div className="tt-k">Start next</div>
      <p className="tt-why">{empty}</p>
      <div className="dv-btns"><button type="button" className="pill-btn hi" aria-expanded={sheet} onClick={onSheet}>{sheet ? "Close" : "Start something"}</button></div>
    </section>
  );
  const tag = top.tier === 1 ? (top.why.startsWith("due") ? "Due now" : "Late") : top.item.start == null ? "No set time" : `At ${hm(top.item.start)}`;
  return (
    <section className="tt-next" style={{ "--c": col(top.item) } as React.CSSProperties} aria-label="Start next">
      <div className="tt-k"><span>Start next · <span className="tt-tag" data-late={top.tier === 1 && !top.why.startsWith("due") || undefined}>{tag}</span></span>{free && <span className="tt-free">{free}</span>}</div>
      <button type="button" className="tt-title" onClick={() => onEdit(top.item.id)} aria-label={`${top.item.title}: edit`}>{top.item.title}</button>
      <p className="tt-why">{dur(top.item.dur)} · {top.why}{top.item.steps?.length ? ` · ${top.item.steps.filter((x) => x.done).length}/${top.item.steps.length} steps` : ""}</p>
      {/* PLAN 252: one Start, Line up as a word; the others are a list under it, "Something else" last (owner, 4 Dec: "cramped as hell") */}
      <div className="dv-btns t4-go">
        <button type="button" className="pill-btn hi" disabled={busy} onClick={() => onStart(top.item)}>Start · {dur(top.item.dur)}</button>
        {onLineUp && <button type="button" className="tt-word" onClick={onLineUp}>Line up</button>}
      </div>
      <div className="tt-rows" role="list" aria-label="Or" data-all={all || undefined}>
        {shown.length > 0 && <span className="tt-or" aria-hidden="true">or swap for</span>}
        {shown.map((p) => (
          <button key={p.item.id} type="button" role="listitem" className="tt-row" style={{ "--c": col(p.item) } as React.CSSProperties}
            onClick={() => onChoose?.(p.item.id)} aria-label={`${p.item.title}, ${dur(p.item.dur)} · ${p.why}: show it`}><i /><b>{p.item.title}</b>{all && <em>{p.item.start != null ? hm(p.item.start) : p.why}</em>}<small>{dur(p.item.dur)}</small></button>
        ))}
        {rest.length > 2 && <button type="button" className="tt-row tt-more" onClick={() => setAll(!all)}>{all ? "Fewer" : `${rest.length - 2} more`}</button>}
        <button type="button" className="tt-row tt-else" aria-expanded={sheet} onClick={onSheet}>{sheet ? "Close" : "Something else"}</button>
      </div>
    </section>
  );
}

/** "Today, recommended": a few lines for the day, each with its one action if it has one. */
export type Rec = { id: string; title: string; sub: string; color?: string; act?: { label: string; on: () => void } };
export function Recommended({ recs, busy }: { recs: Rec[]; busy: boolean }) {
  if (!recs.length) return null;
  return (
    <section className="card tt-recs" aria-label="Today, recommended">
      <h2>Today, recommended</h2>
      {recs.map((r) => (
        <div key={r.id} className="tt-rec" style={r.color ? { "--c": r.color } as React.CSSProperties : undefined}>
          <span><b>{r.title}</b><small>{r.sub}</small></span>
          {r.act && <button type="button" className="pill-btn" disabled={busy} onClick={r.act.on}>{r.act.label}</button>}
        </div>
      ))}
    </section>
  );
}

export type Bar = { id: string; label: string; val: number; goal: number; unit: string; kind: PaceKind; note?: (gap: number, state: "behind" | "near" | "over") => string | null };

/**
 * Today so far: four numbers against their goal, each with a tick where you'd be by now. Colour only when it matters:
 * grey on the line, amber behind, coral over. One short line says what closes the gap — no streaks, no scolding.
 */
export function GoalBars({ bars, nowMin, wakeMin, bedMin }: { bars: Bar[]; nowMin: number; wakeMin?: number; bedMin?: number }) {
  if (!bars.length) return null;
  return (
    <section className="card tt-bars" aria-label="Today so far">
      <h2>Today so far <span>the tick is where you'd be by now</span></h2>
      <div className="tt-grid">{bars.map((b) => {
        const p = pace(b.kind, b.val, b.goal, nowMin, { wakeMin, bedMin });
        const fill = Math.min(1, b.val / b.goal), overW = b.val > b.goal ? Math.min(0.25, b.val / b.goal - 1) : 0;
        const say = p.state === "done" ? "goal reached" : p.state === "ok" ? "on the line" : b.note?.(p.gap, p.state) ?? (p.state === "behind" ? `${fmt(p.gap)} ${b.unit} behind` : p.state === "near" ? `${fmt(p.gap)} ${b.unit} to the goal` : `${fmt(p.gap)} ${b.unit} over`);
        return (
          <div key={b.id} className="tt-bar" data-s={p.state} data-id={b.id}>
            <div className="tt-bar-top"><span>{b.label}</span><b>{fmt(b.val)}<small> / {fmt(b.goal)} {b.unit}</small></b></div>
            <div className="tt-track" style={{ "--over": overW } as React.CSSProperties}>
              <i className="tt-fill" style={{ width: `${(fill * 100) / (1 + overW)}%` }} />
              {overW > 0 && <i className="tt-ov" />}
              {p.share > 0 && p.share < 1 && <i className="tt-pace" style={{ left: `${(p.share * 100) / (1 + overW)}%` }} />}
            </div>
            <small className="tt-say">{say}</small>
          </div>
        );
      })}</div>
    </section>
  );
}
