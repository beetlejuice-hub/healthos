/**
 * Planning pieces (owner, 3 Dec: "when searching for something to add … it should show options as i type, same as in
 * tempo" + "on the lineup or plan both i should be able to search, and options should pop up as search so i can just click
 * and add" + "YES ADD STEPS PLS AND MAKE IT COOL AND CONVINIENT, like i have 3 hrs business schemes task, i want to be able
 * to do subtask, or steps, so i know what i am focused on rn").
 * - TaskSearch: a field whose options show as you type — what's waiting with no set time, what was missed, today's
 *   blocks, your habits, the things you usually do; tap one to use it, or Enter for your own words.
 * - StepList: a task's steps — tap the circle to tick one, ✕ takes it off, type to add (paste lines: one step each).
 * - StepsNow: on the running card, the step you're on, big, with one tap to tick it and move to the next.
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { dur } from "../lib/tempoday";
import type { TempoItem } from "../lib/tempoday";

export type Sugg = { key: string; title: string; sub: string; dur: number; cat: string; color: string; item?: TempoItem };
export type Step = { t: string; done: boolean };

/** The options for a query: starts-with first, then a word that starts with it, then anywhere. Empty: the first few. */
export function matchSugg(pool: Sugg[], q: string, n = 6): Sugg[] {
  const f = q.trim().toLowerCase();
  if (!f) return pool.slice(0, n);
  const score = (s: Sugg) => { const t = s.title.toLowerCase(); return t === f ? -1 : t.startsWith(f) ? 0 : t.split(/[\s/,-]+/).some((w) => w.startsWith(f)) ? 1 : t.includes(f) ? 2 : 9; };
  return pool.map((s) => ({ s, k: score(s) })).filter((x) => x.k < 9).sort((a, b) => a.k - b.k).slice(0, n).map((x) => x.s);
}

export function TaskSearch({ pool, value, onChange, onPick, onEnter, placeholder, label, autoFocus, max = 80, newLabel }: {
  pool: Sugg[]; value: string; onChange: (v: string) => void; onPick: (s: Sugg) => void;
  /** Enter with your own words (no option picked) */ onEnter?: (text: string) => void;
  placeholder: string; label: string; autoFocus?: boolean; max?: number; /** the "+ your words" row, when onEnter is given */ newLabel?: (t: string) => string;
}) {
  const [focus, setFocus] = useState(!!autoFocus), [hi, setHi] = useState(0);
  const list = useMemo(() => matchSugg(pool, value), [pool, value]);
  const exact = list.some((s) => s.title.toLowerCase() === value.trim().toLowerCase());
  const showNew = !!onEnter && !!value.trim() && !exact;
  useEffect(() => setHi(0), [value]);
  const blurT = useRef<ReturnType<typeof setTimeout>>(undefined);
  const open = focus && (list.length > 0 || showNew);
  const pick = (s: Sugg) => { onPick(s); setHi(0); };
  return (
    <div className="tsr" data-open={open || undefined}>
      <input className="tsr-in" value={value} autoFocus={autoFocus} maxLength={max} placeholder={placeholder} aria-label={label} role="combobox" aria-expanded={open} aria-autocomplete="list"
        onChange={(e) => onChange(e.target.value)} onFocus={() => { clearTimeout(blurT.current); setFocus(true); }} onBlur={() => { blurT.current = setTimeout(() => setFocus(false), 150); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, list.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
          else if (e.key === "Enter") {
            // Enter takes the highlighted option once you've typed and it matches; otherwise your own words
            if (value.trim() && list[hi] && (exact || list[hi].title.toLowerCase().startsWith(value.trim().toLowerCase()))) { e.preventDefault(); pick(list[hi]); }
            else if (onEnter && value.trim()) { e.preventDefault(); onEnter(value.trim()); }
          } else if (e.key === "Escape") setFocus(false);
        }} />
      {open && <div className="tsr-list" role="listbox" aria-label={`${label}: options`}>
        {list.map((s, k) => (
          <button key={s.key} type="button" role="option" aria-selected={k === hi} className="tsr-o" style={{ "--c": s.color } as CSSProperties}
            onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s)}>
            <i aria-hidden="true" /><b>{s.title}</b><small>{s.sub} · {dur(s.dur)}</small>
          </button>
        ))}
        {showNew && <button type="button" className="tsr-o tsr-new" onMouseDown={(e) => e.preventDefault()} onClick={() => onEnter!(value.trim())}>
          <i aria-hidden="true">+</i><b>{newLabel ? newLabel(value.trim()) : `“${value.trim()}”`}</b><small>new</small></button>}
      </div>}
    </div>
  );
}

/** A task's steps, editable in place; writes on every change. */
export function StepList({ steps: given, onPut, busy }: { steps: Step[]; onPut: (s: Step[]) => void; busy?: boolean }) {
  const [steps, setSteps] = useState(given), [t, setT] = useState("");
  const key = JSON.stringify(given);
  useEffect(() => setSteps(given), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const put = (s: Step[]) => { setSteps(s); onPut(s); };
  const now = steps.findIndex((s) => !s.done);
  const add = (text: string) => { const xs = text.split(/\n+/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean); if (xs.length) put([...steps, ...xs.map((x) => ({ t: x.slice(0, 120), done: false }))]); setT(""); };
  return (
    <div className="sl">
      {steps.length > 0 && <ol className="sl-list">{steps.map((s, k) => (
        <li key={`${k}${s.t}`} data-done={s.done || undefined} data-now={k === now || undefined}>
          <button type="button" className="sl-tick" aria-pressed={s.done} aria-label={`${s.done ? "Not done" : "Done"}: ${s.t}`} disabled={busy}
            onClick={() => put(steps.map((x, j) => (j === k ? { ...x, done: !x.done } : x)))}><span>{s.done ? "✓" : k + 1}</span></button>
          <span className="sl-t">{s.t}{k === now && <em>now</em>}</span>
          {k > 0 && <button type="button" className="sl-x" aria-label={`Move up: ${s.t}`} onClick={() => { const n = [...steps]; [n[k - 1], n[k]] = [n[k], n[k - 1]]; put(n); }}>↑</button>}
          <button type="button" className="sl-x" aria-label={`Remove ${s.t}`} onClick={() => put(steps.filter((_, j) => j !== k))}>✕</button>
        </li>))}
      </ol>}
      <form className="sl-add" onSubmit={(e) => { e.preventDefault(); add(t); }}>
        <input value={t} onChange={(e) => setT(e.target.value)} onPaste={(e) => { const v = e.clipboardData.getData("text"); if (v.includes("\n")) { e.preventDefault(); add(v); } }}
          aria-label="Add a step" placeholder={steps.length ? "+ Next step" : "+ First step — e.g. outline the offer"} maxLength={400} />
        {t.trim() && <button type="submit" className="pill-btn">Add</button>}
      </form>
    </div>
  );
}

/** The running card's steps: the one you're on, big; tick it and the next comes up. */
export function StepsNow({ item, onPut }: { item: TempoItem; onPut: (s: Step[]) => void }) {
  const given = item.steps ?? [];
  const [steps, setSteps] = useState(given), [open, setOpen] = useState(false);
  const key = JSON.stringify(given);
  useEffect(() => setSteps(given), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const put = (s: Step[]) => { setSteps(s); onPut(s); };
  const k = steps.findIndex((s) => !s.done), done = steps.filter((s) => s.done).length;
  if (!steps.length && !open) return <button type="button" className="sn-add" onClick={() => setOpen(true)}>+ Break it into steps</button>;
  return (
    <div className="sn">
      {k >= 0 ? <div className="sn-now">
        <button type="button" className="sn-tick" aria-label={`Done: ${steps[k].t}`} onClick={() => put(steps.map((x, j) => (j === k ? { ...x, done: true } : x)))}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></button>
        <span><small>On now · step {k + 1} of {steps.length}</small><b>{steps[k].t}</b>{steps[k + 1] && <small className="sn-then">then {steps[k + 1].t}</small>}</span>
      </div> : steps.length > 0 && <div className="sn-now sn-all"><span><b>All {steps.length} steps done</b></span></div>}
      <div className="sn-foot">
        {steps.length > 0 && <span className="sn-dots" aria-hidden="true">{steps.map((s, j) => <i key={j} data-done={s.done || undefined} data-now={j === k || undefined} />)}</span>}
        <button type="button" className="linkish" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide steps" : steps.length ? `All steps · ${done}/${steps.length}` : "Steps"}</button>
      </div>
      {open && <StepList steps={steps} onPut={put} />}
    </div>
  );
}
