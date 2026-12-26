/** The Plan page's own sheets: one thing on the whole screen (Focus), and a new block where he tapped (PLAN 258). */
import { useEffect, useState, type CSSProperties } from "react";
import { short } from "../lib/blocks";
import { timerOf } from "../lib/tasklog";
import { tempoSteps, type useTempoDay } from "../lib/tempo-client";
import { hm, type TempoItem } from "../lib/tempoday";
import { StepsNow, TaskSearch, type Sugg } from "./Plan";
import { colOf } from "./PlanGrid";

const MIN = 60_000, LENS = [15, 30, 45, 60, 90, 120];

export function Focus({ item, now, intervals, onLeave, onDone }: { item: TempoItem; now: number; intervals: NonNullable<ReturnType<typeof useTempoDay>["intervals"]>; onLeave: () => void; onDone: () => void }) {
  const timer = timerOf(item, intervals, now, !!item.openEnded);
  const L = 2 * Math.PI * 96, frac = timer?.pct ?? 0;
  const label = timer ? (timer.left >= 0 ? short(timer.left) : `+${short(-timer.left)}`) : short(Math.round((now - Date.parse(item.actualStart ?? "")) / MIN) || 0);
  return (
    <div className="bp-focus" role="dialog" aria-label="Focus" style={{ "--c": colOf(item) } as CSSProperties}>
      <span className="bp-lab">Focus</span>
      <h1>{item.title}</h1>
      <div className="bp-ring">
        <svg viewBox="0 0 220 220" aria-hidden="true"><circle cx="110" cy="110" r="96" fill="none" stroke="var(--c-card-2)" strokeWidth="8" /><circle cx="110" cy="110" r="96" fill="none" stroke="var(--c)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(L * frac).toFixed(1)} ${L.toFixed(1)}`} transform="rotate(-90 110 110)" /></svg>
        <b>{label}</b><small>{timer ? (timer.left >= 0 ? "left" : "over") : "so far"}</small>
      </div>
      {item.notes?.trim() && <p className="bp-notes">{item.notes.trim()}</p>}
      <StepsNow item={item} onPut={(s) => void tempoSteps(item, s).catch(() => undefined)} />
      <div className="bp-btns"><button type="button" className="pill-btn pri" onClick={onDone}>Done</button><button type="button" className="pill-btn" onClick={onLeave}>Leave focus</button></div>
    </div>
  );
}

export function AddSheet({ at, past, day, pool, busy, onSave, onClose }: { at: number; past: boolean; /** "tomorrow", when it isn't today */ day: string | null; pool: Sugg[]; busy: boolean; onSave: (title: string, len: number, it?: TempoItem) => void; onClose: () => void }) {
  const [q, setQ] = useState(""), [len, setLen] = useState(30);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const save = (title: string, it?: TempoItem) => { if (title.trim()) onSave(title.trim(), it ? it.dur : len, it); };
  return (
    <div className="es-wrap" role="presentation">
      <button type="button" className="es-back" aria-label="Close" onClick={onClose} />
      <section className="es bp-add" role="dialog" aria-label={past ? "What you did" : "New block"}>
        <div className="es-grab" aria-hidden="true" />
        <h2>{past ? `What you did from ${hm(at)}` : `A block ${day ? `${day} ` : ""}at ${hm(at)}`}</h2>
        <TaskSearch pool={pool} value={q} onChange={setQ} autoFocus label={past ? "What you did" : "What the block is"} placeholder={past ? "What did you do?" : "What's the block? (details go inside it)"}
          onPick={(s) => (s.item ? save(s.title, s.item) : (setQ(s.title), setLen(s.dur)))} onEnter={(v) => save(v)} newLabel={(v) => `+ “${v}”`} />
        <div className="es-opts" role="group" aria-label="Length">
          {LENS.map((n) => <button key={n} type="button" aria-pressed={len === n} onClick={() => setLen(n)}>{short(n)}</button>)}
        </div>
        <div className="bp-btns"><button type="button" className="pill-btn pri" disabled={busy || !q.trim()} onClick={() => save(q)}>{past ? "Add" : `Add ${hm(at)} to ${hm(at + len)}`}</button><button type="button" className="pill-btn" onClick={onClose}>Cancel</button></div>
      </section>
    </div>
  );
}
