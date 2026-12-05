/**
 * Habits and the day, in Settings (PLAN 236; owner, 1 Dec: "pls move all the habits and setting from it to here"). Tempo's
 * habits (its recurrences) — add, change, end — and the day's settings (when the day starts and the plan ends, the buffer,
 * the break budget, focus lengths, his standing rules), written to Tempo's own tables the way Tempo writes them
 * (lib/tempo-client), so both apps show the same. Only when Tempo is connected.
 */

import { useCallback, useEffect, useState } from "react";
import { colorOf } from "../lib/dial";
import { addHabit, changeHabit, endHabit, loadHabits, saveTempoSettings, useTempoDay, type HabitsData } from "../lib/tempo-client";
import { draftProblem, hmOf, minOf, patternText, WD_SHORT, type HabitDraft, type Pattern, type Rec, type TempoSettings } from "../lib/tempohabits";

const DEFAULT_CATS = [{ key: "work", label: "Work" }, { key: "health", label: "Health" }, { key: "admin", label: "Admin" }, { key: "social", label: "Social" }, { key: "rest", label: "Rest" }];
const LENGTHS = [10, 15, 20, 30, 45, 60, 90, 120];
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];
const blank: HabitDraft = { title: "", category: "health", atMin: 480, durMin: 30, pattern: "daily", weekdays: [] };

/** `sheet`: just the habits, opened from Today's Habits button (owner, 5 Dec: "habits should be somewhere next to here like a
 *  button to click on it and it shows all habits editable, not in settings"). */
export function TempoHabits({ sheet = false, onClose }: { sheet?: boolean; onClose?: () => void } = {}) {
  const t = useTempoDay();
  const on = t.status === "ok" || t.status === "error";
  const [d, setD] = useState<HabitsData | null>(null), [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState<string | "new" | null>(null);
  const load = useCallback(() => { loadHabits().then(setD, (e: Error) => setErr(e.message)); }, []);
  useEffect(() => { if (on) load(); }, [on, load]);
  if (!on) return null;
  const cats = d?.cats.length ? d.cats : DEFAULT_CATS.map((c) => ({ ...c, color: "" }));
  const dot = (cat: string, title: string) => cats.find((c) => c.key === cat)?.color || colorOf({ cat, title, state: "plan" });
  const done = async (f: () => Promise<void>) => { setErr(null); try { await f(); setEdit(null); load(); } catch (e) { setErr((e as Error).message); } };
  return (
    <>
      <div className="card th-card" id="habits" aria-label="Habits">
        <h3>Habits <span>{d ? `${d.habits.length}${t.where === "home" ? "" : " · same as in Tempo"}` : "…"}</span>{onClose && <button type="button" className="es-x th-close" aria-label="Close habits" onClick={onClose}>✕</button>}</h3>
        {d && d.habits.length === 0 && edit !== "new" && <p className="note">No habits yet. A habit puts its block on your day by itself, on the days you pick.</p>}
        {d && <ul className="th-list">{d.habits.map((h) => (
          <li key={h.id} data-id={h.id}>
            {edit === h.id ? <HabitForm cats={cats} start={{ title: h.title, category: h.category, atMin: h.atMin, durMin: h.durMin, pattern: h.pattern, weekdays: h.weekdays, locked: h.locked }}
              onSave={(x) => done(() => changeHabit(h.id, diff(h, x)))} onEnd={() => done(() => endHabit(h.id))} onCancel={() => setEdit(null)} />
              : <button type="button" className="th-row" onClick={() => setEdit(h.id)} aria-label={`Change ${h.title}`}>
                <i style={{ background: dot(h.category, h.title) }} aria-hidden="true" />
                <b>{h.title}</b>
                <span>{h.atMin != null ? hmOf(h.atMin) : "any time"}{h.locked && h.atMin != null ? " · fixed" : ""} · {h.durMin} min · {patternText(h)}</span>
                <small>{(d.done[h.id] ?? []).length ? `done ${(d.done[h.id] ?? []).length}× this week` : ""}</small>
              </button>}
          </li>))}</ul>}
        {edit === "new" ? <HabitForm cats={cats} start={blank} onSave={(x) => done(() => addHabit(x))} onCancel={() => setEdit(null)} />
          : <button type="button" className="pill-btn" onClick={() => setEdit("new")}>+ New habit</button>}
        {err && <p className="err">{err}</p>}
      </div>
      {d && !sheet && <DaySettings s={d.settings} onSaved={load} />}
    </>
  );
}

const diff = (h: Rec, x: HabitDraft): Partial<HabitDraft> => {
  const o: Partial<HabitDraft> = {};
  if (x.title.trim() !== h.title) o.title = x.title;
  if (x.category !== h.category) o.category = x.category;
  if (x.atMin !== h.atMin) o.atMin = x.atMin;
  if (x.durMin !== h.durMin) o.durMin = x.durMin;
  if (x.pattern !== h.pattern) o.pattern = x.pattern;
  if (x.pattern === "weekly" && x.weekdays.join() !== [...h.weekdays].sort().join()) o.weekdays = x.weekdays;
  if (!!x.locked !== h.locked) o.locked = !!x.locked;
  return o;
};

function HabitForm({ cats, start, onSave, onEnd, onCancel }: { cats: { key: string; label: string }[]; start: HabitDraft; onSave: (d: HabitDraft) => Promise<void>; onEnd?: () => Promise<void>; onCancel: () => void }) {
  const [x, setX] = useState<HabitDraft>(start), [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  const problem = draftProblem(x);
  const run = async (f: () => Promise<void>) => { setBusy(true); await f(); setBusy(false); };
  const lengths = LENGTHS.includes(x.durMin) ? LENGTHS : [...LENGTHS, x.durMin].sort((a, b) => a - b);
  return (
    <form className="th-form" onSubmit={(e) => { e.preventDefault(); if (!problem) void run(() => onSave(x)); }}>
      <input aria-label="Habit name" placeholder="e.g. Walk outside" value={x.title} maxLength={80} onChange={(e) => setX({ ...x, title: e.target.value })} autoFocus={!start.title} />
      <div className="th-line">
        <label>At <input type="time" aria-label="Time" value={hmOf(x.atMin)} disabled={x.atMin == null} onChange={(e) => { const m = minOf(e.target.value); if (m != null) setX({ ...x, atMin: m }); }} /></label>
        <label className="th-any"><input type="checkbox" checked={x.atMin == null} onChange={(e) => setX({ ...x, atMin: e.target.checked ? null : 480 })} /> any time</label>
        {x.atMin != null && <label className="th-any"><input type="checkbox" checked={!!x.locked} onChange={(e) => setX({ ...x, locked: e.target.checked })} /> fixed time</label>}
        <label>for <select aria-label="Length" value={x.durMin} onChange={(e) => setX({ ...x, durMin: +e.target.value })}>{lengths.map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`.replace(".5 h", "½ h")}</option>)}</select></label>
      </div>
      <div className="seg th-seg" role="group" aria-label="How often">
        {(["daily", "weekdays", "weekly"] as Pattern[]).map((p) => <button key={p} type="button" aria-pressed={x.pattern === p} onClick={() => setX({ ...x, pattern: p, weekdays: p === "weekly" && !x.weekdays.length ? [1, 3, 5] : x.weekdays })}>{p === "daily" ? "Every day" : p === "weekdays" ? "Weekdays" : "Some days"}</button>)}
      </div>
      {x.pattern === "weekly" && <div className="th-days" role="group" aria-label="Days">{MON_FIRST.map((wd) => {
        const onDay = x.weekdays.includes(wd);
        return <button key={wd} type="button" aria-pressed={onDay} onClick={() => setX({ ...x, weekdays: onDay ? x.weekdays.filter((y) => y !== wd) : [...x.weekdays, wd].sort() })}>{WD_SHORT[wd].slice(0, 2)}</button>;
      })}</div>}
      <div className="th-cats" role="group" aria-label="Category">{cats.map((c) => <button key={c.key} type="button" aria-pressed={x.category === c.key} onClick={() => setX({ ...x, category: c.key })}>{c.label}</button>)}</div>
      {problem && x.title.trim() && <p className="note">{problem}</p>}
      <div className="th-act">
        <button type="submit" className="pill-btn pri" disabled={busy || !!problem}>{busy ? "…" : start.title ? "Save" : "Add habit"}</button>
        <button type="button" className="pill-btn" onClick={onCancel}>Cancel</button>
        {onEnd && (sure
          ? <button type="button" className="pill-btn th-end" disabled={busy} onClick={() => void run(onEnd)}>End it from today</button>
          : <button type="button" className="linkish th-end-ask" onClick={() => setSure(true)}>End this habit…</button>)}
      </div>
      {sure && <p className="note">Past days stay as they were; today's block goes unless you've started it.</p>}
      {start.title && <p className="note th-hint">A change also moves the copies not yet done, today on.</p>}
    </form>
  );
}

function DaySettings({ s, onSaved }: { s: TempoSettings; onSaved: () => void }) {
  const [x, setX] = useState(s), [busy, setBusy] = useState(false), [msg, setMsg] = useState<string | null>(null);
  useEffect(() => setX(s), [s]);
  const changed = JSON.stringify(x) !== JSON.stringify(s);
  const time = (k: "dayStartMin" | "planEndMin", label: string) => <label>{label} <input type="time" aria-label={label} value={hmOf(x[k])} onChange={(e) => { const m = minOf(e.target.value); if (m != null) setX({ ...x, [k]: m }); }} /></label>;
  const mins = (k: "bufferMin" | "breakBudgetMin" | "pomWorkMin" | "pomBreakMin", label: string, max: number) =>
    <label><span>{label}</span><span className="th-n"><input type="number" inputMode="numeric" min={0} max={max} aria-label={label} value={x[k]} onChange={(e) => setX({ ...x, [k]: Math.max(0, Math.min(max, Math.round(+e.target.value || 0))) })} /> min</span></label>;
  return (
    <div className="card th-card th-day" aria-label="Your day">
      <h3>Your day <span>when it starts and ends</span></h3>
      <div className="th-grid">
        {time("dayStartMin", "Day starts")}
        {time("planEndMin", "Plan ends")}
        {mins("bufferMin", "Free time to keep", 240)}
        {mins("breakBudgetMin", "Breaks", 240)}
        {mins("pomWorkMin", "Focus", 120)}
        {mins("pomBreakMin", "Focus break", 60)}
      </div>
      <label className="th-rules">Your rules <small>one a line — shown with the day</small>
        <textarea aria-label="Your rules" rows={3} maxLength={1000} value={x.rules} placeholder="No phone before 10" onChange={(e) => setX({ ...x, rules: e.target.value })} /></label>
      <div className="th-act">
        <button type="button" className="pill-btn pri" disabled={!changed || busy} onClick={async () => { setBusy(true); setMsg(null); try { await saveTempoSettings(x); setMsg("Saved"); onSaved(); } catch (e) { setMsg((e as Error).message); } setBusy(false); }}>{busy ? "…" : "Save"}</button>
        {msg && <span className="note">{msg}</span>}
      </div>
    </div>
  );
}
