/**
 * Quick add (PLAN 250; owner, 3 Dec: "is there no way to add new task??? … pls pls add back the quick task add from
 * tempo"). Always on Today: type a line — "gym 1h at 17:00", "call mum tmr", "thesis 90m". The tasks like it show up
 * under it; picking one fills in its length (and moves it, when it's already in today's plan). The line's own day, time
 * and length win; every one of them can be changed before Add.
 */

import React, { useMemo, useState } from "react";
import { draftOf, likeOf, sameName } from "../lib/taskadd";
import { typical } from "../lib/follow";
import { pastItems, useDay } from "./useDayMark";
import { catOf } from "../lib/dayline";
import { addDays } from "../lib/time";
import { dur, hm, type TempoItem } from "../lib/tempoday";
import type { Sugg } from "./Plan";
import { planContext, useTaskLine } from "./useTaskLine";
import { TaskLine } from "./TaskLine";
import { splitPlan, taskCommand, type PlanDo } from "../lib/sayplan";
import { MinInput } from "./TaskSheet";

const LENS = [15, 30, 45, 60, 90, 120];
const clockMin = (t: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t); return m ? +m[1] * 60 + +m[2] : null; };

export function QuickAdd({ pool, now, today, view = today, nextFree, busy, auto, onAdd, onPlace, onCommand }: {
  pool: Sugg[]; now: number; today: string; /** the day on screen: where a line that names no day goes */ view?: string; /** the first minute on that day free for `len` minutes, for a task with no time said */ nextFree: (len: number) => number; busy: boolean; /** Ready to type: it was opened to add one. */ auto?: boolean;
  onCommand: (command: PlanDo) => void;
  onAdd: (title: string, startMin: number | null, durMin: number, day: string, cat: string) => void;
  onPlace: (it: TempoItem, startMin: number | null) => void;
}) {
  const [text, setText] = useState(""), [picked, setPicked] = useState<Sugg | null>(null);
  const { action, task, label } = useTaskLine(text, true);
  // what you changed by hand: kept while you go on typing
  const [own, setOwn] = useState<{ day?: string; at?: number | null; len?: number }>({});
  const draft = useMemo(() => draftOf(text, now, undefined, view === today), [text, now, view, today]);
  const title = picked && sameName(picked.title, draft.title) ? picked.title : draft.title;
  const like = useMemo(() => likeOf(pool, draft.title, 4), [pool, draft.title]);
  // the same name as a task you have counts as picking it
  const match = picked && sameName(picked.title, draft.title) ? picked : like.find((x) => sameName(x.title, draft.title)) ?? null;
  const named = draft.day !== today || /\b(today|tonight)\b/i.test(text), day = own.day ?? (named ? draft.day : view);
  const history=useDay();
  const learned = title && history?.ready ? typical(title, match?.cat ?? catOf(title), pastItems() ?? [], history.intervals) : null;
  const estimate = match?.item?.day===day && match.item.state==="planned" ? undefined : learned?.dur;
  const len = own.len ?? draft.dur ?? estimate ?? match?.dur ?? 30;
  const at = own.at !== undefined ? own.at : draft.at ?? (match?.item?.start != null && match.item.day === day ? match.item.start : day === view ? nextFree(len) : 9 * 60);
  const moving = match?.item && match.item.state === "planned" && day === view && (match.item.day ?? view) === view ? match.item : null;
  const tmr = addDays(today, 1);
  const dayWord = day === today ? "today" : day === tmr ? "tomorrow" : new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });
  const ok = title.trim().length > 0 && day >= today && !busy;
  const reset = () => { setText(""); setPicked(null); setOwn({}); };
  const save = () => {
    if (busy) return;
    if (action) {
      const current = splitPlan(text, planContext(Date.now())).dos[0];
      if (!current || current.k === "tell") return;
      onCommand(current); reset(); return;
    }
    if (!ok) return;
    if (moving) onPlace(moving, at);
    else onAdd(title.trim(), at, len, day, match?.cat ?? catOf(title));
    reset();
  };
  const startNow = () => {
    const command = taskCommand(title, planContext(Date.now()), own.len ?? draft.dur ?? estimate ?? match?.dur ?? null);
    if (!command.item && match) command.cat = match.cat;
    onCommand(command);
    reset();
  };
  const pick = (x: Sugg) => {
    setPicked(x);
    // its name in, what you typed about when and how long kept
    const rest = text.replace(draft.title, "").trim();
    setText(rest ? `${x.title} ${rest}` : x.title);
    setOwn((o) => ({ ...o, len: undefined }));
  };
  const open = text.trim().length > 0;
  const shown = like.filter((x) => !match || x.key !== match.key || !sameName(x.title, draft.title));
  return (
    <form className="qa" data-open={open || undefined} onSubmit={(e) => { e.preventDefault(); save(); }} aria-label="Add a task">
      <div className="qa-row">
        <span className="qa-plus" aria-hidden="true">+</span>
        <input className="qa-in" autoFocus={auto} value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value.trim()) reset(); }} maxLength={120}
          placeholder="Add a task or start reading" aria-label="Add a task: name, and when or how long if you like"
          onKeyDown={(e) => { if (e.key === "Escape" && text) { e.stopPropagation(); reset(); } }} enterKeyHint="done" />
        {open && <button type="submit" className="pill-btn hi qa-go" disabled={action ? busy || action.k === "tell" : !ok}>{label ?? (moving ? "Move" : "Add")}</button>}
      </div>
      {task && <TaskLine task={task} change={setText} />}
      {action?.k === "tell" && <p className="qa-say">{action.text}</p>}
      {(action?.k === "move" || action?.k === "add") && <p className="qa-say">{action.k === "move" ? action.item.title : action.title} · {action.day} {action.at != null && hm(action.at)}</p>}
      {open && !action && <>
        {shown.length > 0 && <div className="qa-like" role="listbox" aria-label="Tasks like it">
          {shown.map((x) => <button key={x.key} type="button" role="option" aria-selected={false} style={{ "--c": x.color } as React.CSSProperties} onClick={() => pick(x)}>
            <i aria-hidden="true" /><b>{x.title}</b><small>{x.sub} · {dur(x.dur)}</small></button>)}
        </div>}
        <div className="qa-draft" style={{ "--c": match?.color ?? "var(--ok)" } as React.CSSProperties}>
          <p className="qa-say"><b>{title || "…"}</b> · {at == null ? "no set time" : `${hm(at)}–${hm((at + len) % 1440)}`} · {dayWord}
            {moving ? <small> — already in your plan, it moves</small> : <small>{[at != null && own.at === undefined && draft.at == null && day === view && !(match?.item?.start != null && match.item.day === day) ? "the next free time" : "", learned && estimate && !own.len && !draft.dur ? `usual length from ${learned.n} sessions` : match ? `like your ${match.sub === "habit" ? "habit" : "last one"}` : ""].filter(Boolean).map((x) => ` — ${x}`).join("")}</small>}</p>
          {day === today && draft.at == null && own.at === undefined && <button type="button" className="qa-now" disabled={!ok} onClick={startNow}>▶ Start it now</button>}
          <div className="qa-f" role="group" aria-label="Which day">
            <button type="button" aria-pressed={day === today} onClick={() => setOwn((o) => ({ ...o, day: today }))}>Today</button>
            <button type="button" aria-pressed={day === tmr} onClick={() => setOwn((o) => ({ ...o, day: tmr }))}>Tomorrow</button>
            <input type="date" value={day} min={today} onChange={(e) => e.target.value && setOwn((o) => ({ ...o, day: e.target.value }))} aria-label="Day" />
          </div>
          <div className="qa-f" role="group" aria-label="When">
            <input type="time" value={at == null ? "" : hm(at)} onChange={(e) => { const m = clockMin(e.target.value); if (m != null) setOwn((o) => ({ ...o, at: m })); }} aria-label="Starts at" disabled={at == null} />
            <button type="button" aria-pressed={at == null} onClick={() => setOwn((o) => ({ ...o, at: at == null ? (day === view ? nextFree(len) : 9 * 60) : null }))}>No set time</button>
          </div>
          <div className="qa-f" role="radiogroup" aria-label="How long">
            {LENS.map((l) => <button key={l} type="button" role="radio" aria-checked={len === l} onClick={() => setOwn((o) => ({ ...o, len: l }))}>{l < 60 ? `${l}m` : `${l / 60}h`.replace(".5h", "½h")}</button>)}
            <MinInput label="How long, minutes" live value={LENS.includes(len) ? null : len} on={!LENS.includes(len)} onSet={(n) => setOwn((o) => ({ ...o, len: n }))} />
          </div>
        </div>
      </>}
    </form>
  );
}
