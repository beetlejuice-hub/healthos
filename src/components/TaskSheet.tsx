/**
 * The task sheet (PLAN 238; owner, 2 Dec: "i should be able to set at least timer for when i start a new task. also
 * clicking and reopening, doing a 2nd run, etc, there are so many things that i cant do yet … think if everything i may
 * need in it"). Tap a task — on the Now card, the day line or the arch — and everything that fits its state is here:
 *
 * - planned: start with a timer (its planned length, or 15/25/45/60/90, or open), move it, its length, skip today, to
 *   tomorrow, rename, a note, steps, delete;
 * - running: Done, a break (5/10/15 or open) and back, more time, "I started
 *   earlier", undo the start, a note, steps, rename;
 * - done: Continue (a 2nd run, with its length), fix when it happened, "didn't do it" (back to planned), a note, rename,
 *   delete;
 * - skipped: back on the plan, delete.
 * Every one writes Tempo the way Tempo's own buttons do (lib/tempo-client, lib/dayactions).
 */

import { useEffect, useState } from "react";
import { errText } from "../lib/errtext";
import { backNow, breakNow, continueRun, fixTimes, startedEarlier, startFor, undoStart } from "../lib/dayactions";
import { onBreak, ordinal, runsOf, LENGTHS } from "../lib/tasklog";
import { tempoDelete, tempoExtend, tempoFuture, tempoLength, tempoMove, tempoNote, tempoRename, tempoSkip, tempoSteps, tempoTomorrow, tempoUnskip, type FutureEdit } from "../lib/tempo-client";
import { stepsChanged, useScope } from "./Scope";
import { dur, hm, type TempoInterval, type TempoItem } from "../lib/tempoday";
import { finishNow } from "../lib/dayactions";

const MIN = 60_000;
const clockOf = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const minOf = (t: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
const lenLabel = (l: number) => (l < 60 ? `${l}m` : l % 30 ? `${Math.floor(l / 60)}h ${l % 60}m` : `${l / 60}h`.replace(".5h", "½h"));

/**
 * Any number of minutes (owner, 2 Dec: "make task editing smoother, custom numbers"): type it, Enter or tap away and
 * it's set. `live` sets it on every keystroke (a picker that hasn't written anything yet).
 */
export function MinInput({ value, onSet, label, live = false, on = false, max = 600 }: { value: number | null; onSet: (n: number) => void; label: string; live?: boolean; on?: boolean; max?: number }) {
  const [v, setV] = useState(value != null ? String(value) : "");
  useEffect(() => setV(value != null ? String(value) : ""), [value]);
  const ok = (x: string) => { const n = Math.round(Number(x)); return x.trim() !== "" && Number.isFinite(n) && n >= 1 && n <= max ? n : null; };
  const commit = () => { const n = ok(v); if (n == null) setV(value != null ? String(value) : ""); else if (n !== value) onSet(n); };
  return (
    <label className="min-in" data-on={on || undefined}>
      <input type="number" inputMode="numeric" min={1} max={max} step={1} value={v} placeholder="—" aria-label={label}
        onChange={(e) => { setV(e.target.value); if (live) { const n = ok(e.target.value); if (n != null) onSet(n); } }}
        onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }} />
      <span>min</span>
    </label>
  );
}

/** How long: the planned length first, the usual ones, or open (no timer). */
export function LengthPick({ value, planned, onChange, label = "Timer" }: { value: number | "open"; planned?: number; onChange: (v: number | "open") => void; label?: string }) {
  const opts = [...new Set([...(planned && !(LENGTHS as readonly number[]).includes(planned) ? [planned] : []), ...LENGTHS])].sort((a, b) => a - b);
  return (
    <div className="ts-lens" role="radiogroup" aria-label={label}>
      <span className="ts-k">{label}</span>
      {opts.map((l) => <button key={l} type="button" role="radio" aria-checked={value === l} onClick={() => onChange(l)}>{lenLabel(l)}</button>)}
      <button type="button" role="radio" aria-checked={value === "open"} onClick={() => onChange("open")}>open</button>
      <MinInput label={`${label}, minutes`} live value={typeof value === "number" && !opts.includes(value) ? value : null} on={typeof value === "number" && !opts.includes(value)} onSet={onChange} />
    </div>
  );
}

type Run = (f: () => Promise<string | null>) => void;
const wrap = (f: () => Promise<unknown>) => async () => { try { await f(); return null; } catch (e) { return `Tempo didn't take it (${errText(e)}).`; } };

export function TaskSheet({ item, items, intervals, now, busy, run, onClose, fromNow = false }: { item: TempoItem; items: TempoItem[]; intervals: TempoInterval[]; now: number; busy: boolean; run: Run; onClose: () => void; /** opened from the Now card, which has Done / Break already */ fromNow?: boolean }) {
  const [len, setLen] = useState<number | "open">(item.dur || 30);
  const [edit, setEdit] = useState<null | "move" | "fix" | "rename" | "note" | "steps" | "length">(null);
  const paused = item.state === "running" ? onBreak(item, intervals) : null;
  const runs = runsOf(item, items, intervals, now);
  const go = (f: () => Promise<string | null>) => { run(f); };
  const start = () => go(() => startFor(item, len === "open" ? null : len, len === "open"));
  const { scoped, popup } = useScope(item);
  // a habit's copy: this day, or this day and every later one (the habit too)
  const both = (what: string, day: () => Promise<unknown>, fut: FutureEdit) => scoped(what, (sc) => go(wrap(async () => { await day(); if (sc === "all") await tempoFuture(item, fut); })));

  return (
    <div className="ts" role="group" aria-label={`${item.title}: what to do`}>
      {runs.pieces.length > 1 && <p className="ts-runs">{ordinal(runs.nth)} run · {dur(runs.total)} on it so far, all runs</p>}
      {item.state === "planned" && <>
        <LengthPick value={len} planned={item.dur} onChange={setLen} />
        <div className="ts-row"><button type="button" className="pill-btn hi" disabled={busy} onClick={start}>Start{len === "open" ? "" : ` · ${lenLabel(len)}`}</button></div>
        <div className="ts-row ts-more">
          <button type="button" className="pill-btn" aria-expanded={edit === "move"} onClick={() => setEdit(edit === "move" ? null : "move")}>Move</button>
          <button type="button" className="pill-btn" aria-expanded={edit === "length"} onClick={() => setEdit(edit === "length" ? null : "length")}>Length</button>
          <button type="button" className="pill-btn" disabled={busy} onClick={() => go(wrap(() => tempoSkip(item.id)))}>Skip today</button>
          <button type="button" className="pill-btn" disabled={busy} onClick={() => go(wrap(() => tempoTomorrow(item)))}>Tomorrow</button>
        </div>
      </>}
      {item.state === "running" && (paused ? <>
        <p className="ts-note">On a break since {clockOf(paused.from)}{paused.plannedMin ? ` · ${paused.plannedMin} min planned` : ""}</p>
        <div className="ts-row"><button type="button" className="pill-btn hi" disabled={busy} onClick={() => go(() => backNow(item))}>Back to it</button><button type="button" className="pill-btn" disabled={busy} onClick={() => go(() => finishNow(item))}>Done</button></div>
      </> : <>
        {!fromNow && <div className="ts-row">
          <button type="button" className="pill-btn hi" disabled={busy} onClick={() => go(() => finishNow(item))}>Done</button>
        </div>}
        <div className="ts-row ts-chips" role="group" aria-label="Break"><span className="ts-k">Break</span>{[5, 10, 15].map((m) => <button key={m} type="button" disabled={busy} onClick={() => go(() => breakNow(item, m))}>{m}m</button>)}<button type="button" disabled={busy} onClick={() => go(() => breakNow(item, null))}>open</button></div>
        <div className="ts-row ts-chips" role="group" aria-label="More time"><span className="ts-k">More time</span>{[5, 15, 30].map((m) => <button key={m} type="button" disabled={busy} onClick={() => go(wrap(() => tempoExtend(item, m)))}>+{m}m</button>)}</div>
        <div className="ts-row ts-chips" role="group" aria-label="Started earlier"><span className="ts-k">Started earlier</span>{[5, 10, 15, 30].map((m) => <button key={m} type="button" disabled={busy} onClick={() => go(() => startedEarlier(item, m))}>−{m}m</button>)}</div>
        <div className="ts-row ts-more"><button type="button" className="pill-btn" disabled={busy} onClick={() => go(() => undoStart(item))}>Undo start</button></div>
      </>)}
      {item.state === "done" && <>
        <LengthPick value={len} planned={item.planDur ?? item.dur} onChange={setLen} label="Continue for" />
        <div className="ts-row"><button type="button" className="pill-btn hi" disabled={busy} onClick={() => go(() => continueRun(item, len === "open" ? 60 : len))}>Continue · {ordinal(runs.pieces.filter((p) => p.actualStart).length + 1)} run</button></div>
        <div className="ts-row ts-more">
          <button type="button" className="pill-btn" aria-expanded={edit === "fix"} onClick={() => setEdit(edit === "fix" ? null : "fix")}>Fix times</button>
          <button type="button" className="pill-btn" disabled={busy} onClick={() => go(() => undoStart(item, true))}>Didn't do it</button>
        </div>
      </>}
      {item.state === "skipped" && <div className="ts-row"><button type="button" className="pill-btn hi" disabled={busy} onClick={() => go(wrap(() => tempoUnskip(item)))}>Back on the plan</button></div>}

      {/* the editors: one at a time */}
      {edit === "move" && <MoveForm item={item} onSave={(m) => { setEdit(null); both("the time", () => tempoMove(item.id, m), { start: m }); }} />}
      {edit === "length" && <div className="ts-row ts-chips" role="group" aria-label="Planned length">{[15, 30, 45, 60, 90, 120, 180].map((l) => <button key={l} type="button" aria-pressed={item.dur === l} onClick={() => { setEdit(null); both("the length", () => tempoLength(item, l), { dur: l }); }}>{lenLabel(l)}</button>)}</div>}
      {edit === "fix" && <FixForm item={item} now={now} onSave={(a, z) => { setEdit(null); go(() => fixTimes(item, a, z)); }} />}
      {edit === "rename" && <RenameForm item={item} onSave={(t) => { setEdit(null); both("the name", () => tempoRename(item, t), { title: t }); }} />}
      {edit === "note" && <NoteForm item={item} onSave={(t) => { setEdit(null); both("the note", () => tempoNote(item, t), { notes: t }); }} />}
      {edit === "steps" && <StepsForm item={item} onSave={(s) => (stepsChanged(item.steps, s) ? both("the steps", () => tempoSteps(item, s), { steps: s }) : go(wrap(() => tempoSteps(item, s))))} />}
      {edit === "steps" && item.recurrenceId && !!item.steps?.length && <div className="ts-row"><button type="button" className="linkish" disabled={busy} onClick={() => go(wrap(() => tempoFuture(item, { steps: item.steps! })))}>Use these steps on all future days</button></div>}

      <div className="ts-row ts-links">
        {item.state !== "skipped" && <button type="button" className="linkish" aria-expanded={edit === "steps"} onClick={() => setEdit(edit === "steps" ? null : "steps")}>Steps{item.steps?.length ? ` · ${item.steps.filter((s) => s.done).length}/${item.steps.length}` : ""}</button>}
        {item.state !== "skipped" && <button type="button" className="linkish" aria-expanded={edit === "note"} onClick={() => setEdit(edit === "note" ? null : "note")}>{item.notes ? "Note ✓" : "Note"}</button>}
        <button type="button" className="linkish" aria-expanded={edit === "rename"} onClick={() => setEdit(edit === "rename" ? null : "rename")}>Rename</button>
        {item.state !== "running" && <button type="button" className="linkish ts-del" disabled={busy} onClick={() => { if (window.confirm(`Delete "${item.title}"?`)) go(wrap(() => tempoDelete(item.id))); }}>Delete</button>}
        <button type="button" className="linkish" onClick={onClose}>Close</button>
      </div>
      {popup}
    </div>
  );
}

function MoveForm({ item, onSave }: { item: TempoItem; onSave: (min: number) => void }) {
  const [t, setT] = useState(item.start != null ? hm(item.start) : "");
  const m = minOf(t);
  return <form className="ts-row" onSubmit={(e) => { e.preventDefault(); if (m != null) onSave(m); }}><label className="ts-field">to <input type="time" value={t} onChange={(e) => setT(e.target.value)} aria-label={`Move ${item.title} to`} /></label><button type="submit" className="pill-btn" disabled={m == null}>Move</button></form>;
}

function FixForm({ item, now, onSave }: { item: TempoItem; now: number; onSave: (from: number, to: number) => void }) {
  const a0 = item.actualStart ? Date.parse(item.actualStart) : now - item.dur * MIN, z0 = item.actualEnd ? Date.parse(item.actualEnd) : a0 + item.dur * MIN;
  const [a, setA] = useState(clockOf(a0)), [z, setZ] = useState(clockOf(z0));
  const day0 = new Date(a0); day0.setHours(0, 0, 0, 0);
  const am = minOf(a), zm = minOf(z), from = am != null ? day0.getTime() + am * MIN : null, to = zm != null ? day0.getTime() + zm * MIN : null;
  const ok = from != null && to != null && to > from && to <= now + MIN;
  return (
    <form className="ts-row" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(from!, to!); }}>
      <label className="ts-field">from <input type="time" value={a} onChange={(e) => setA(e.target.value)} aria-label="It started at" /></label>
      <label className="ts-field">till <input type="time" value={z} onChange={(e) => setZ(e.target.value)} aria-label="It ended at" /></label>
      <button type="submit" className="pill-btn" disabled={!ok}>Save</button>
    </form>
  );
}

function RenameForm({ item, onSave }: { item: TempoItem; onSave: (t: string) => void }) {
  const [t, setT] = useState(item.title);
  return <form className="ts-row" onSubmit={(e) => { e.preventDefault(); if (t.trim()) onSave(t); }}><input className="ts-input" value={t} onChange={(e) => setT(e.target.value)} aria-label="New name" maxLength={80} /><button type="submit" className="pill-btn" disabled={!t.trim() || t.trim() === item.title}>Save</button></form>;
}

function NoteForm({ item, onSave }: { item: TempoItem; onSave: (t: string) => void }) {
  const [t, setT] = useState(item.notes ?? "");
  return <form className="ts-col" onSubmit={(e) => { e.preventDefault(); onSave(t); }}><textarea className="ts-input" rows={3} value={t} onChange={(e) => setT(e.target.value)} aria-label={`Note on ${item.title}`} maxLength={2000} placeholder="Where you left off, what's next…" /><button type="submit" className="pill-btn" disabled={t === (item.notes ?? "")}>Save note</button></form>;
}

function StepsForm({ item, onSave }: { item: TempoItem; onSave: (s: { t: string; done: boolean }[]) => void }) {
  const [steps, setSteps] = useState(item.steps ?? []), [t, setT] = useState("");
  const put = (s: { t: string; done: boolean }[]) => { setSteps(s); onSave(s); };
  return (
    <div className="ts-col">
      {steps.length > 0 && <ul className="ts-steps">{steps.map((s, k) => <li key={`${k}${s.t}`}><label><input type="checkbox" checked={s.done} onChange={() => put(steps.map((x, j) => (j === k ? { ...x, done: !x.done } : x)))} /> <span data-done={s.done || undefined}>{s.t}</span></label><button type="button" className="linkish" aria-label={`Remove ${s.t}`} onClick={() => put(steps.filter((_, j) => j !== k))}>✕</button></li>)}</ul>}
      <form className="ts-row" onSubmit={(e) => { e.preventDefault(); if (t.trim()) { put([...steps, { t: t.trim(), done: false }]); setT(""); } }}><input className="ts-input" value={t} onChange={(e) => setT(e.target.value)} aria-label="A step" placeholder="Add a step" maxLength={120} /><button type="submit" className="pill-btn" disabled={!t.trim()}>Add</button></form>
    </div>
  );
}
