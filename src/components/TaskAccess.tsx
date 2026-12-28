import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { openDoing } from "../lib/dayline";
import { doPlan } from "../lib/dosay";
import { errText } from "../lib/errtext";
import type { Gap } from "../lib/gaps";
import { splitPlan, taskCommand, type PlanDo } from "../lib/sayplan";
import { act, getState, offerUndo, useStore } from "../lib/store";
import { tempoNow } from "../lib/tempo-client";
import { dur, hm, type TempoItem } from "../lib/tempoday";
import { atMinute, clock, localDay, MIN } from "../lib/time";
import { TaskLine } from "./TaskLine";
import { useDay, type DayView } from "./useDayMark";
import { planContext, useTaskLine } from "./useTaskLine";
import "./TaskAccess.css";

const range = (gap: Gap) => `${clock(gap.from)}–${clock(gap.to)}`;
const gapCount = (n: number) => `${n} gap${n === 1 ? "" : "s"}`;

export function TaskAccess() {
  const d = useDay();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  if (!d) return null;
  const n = d.gaps.length;
  return <>
    <button className="task-trigger" type="button" aria-haspopup="dialog" aria-keyshortcuts="Meta+k Control+k"
      aria-label={`Tasks${n ? ", " + gapCount(n) + " to review" : ""}`} onClick={() => setOpen(true)}>
      <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M5 3.8Q5 2 6.7 3L17 9Q18.6 10 17 11L6.7 17Q5 18 5 16.2Z" /></svg>
      Tasks<kbd>{/mac/i.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
      {n > 0 && <span>{n}</span>}
    </button>
    {open && <TaskSheet d={d} close={() => setOpen(false)} />}
  </>;
}

export function GapPrompt() {
  const d = useDay();
  const [open, setOpen] = useState(false);
  if (!d) return null;
  const recent = d.gaps[0];
  return <>
    {recent && <button className="task-prompt" aria-haspopup="dialog" title={range(recent) + " unlogged"} onClick={() => setOpen(true)}>
      {d.gaps.length > 1 ? `Review ${gapCount(d.gaps.length)}` : "Fill gap"} →
    </button>}
    {open && createPortal(<TaskSheet d={d} initial={d.gaps.length === 1 ? recent : undefined} close={() => setOpen(false)} />, document.body)}
  </>;
}

function TaskSheet({ d, initial, close }: { d: DayView; initial?: Gap; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null);
  const [gap, setGap] = useState(initial);
  const [from, setFrom] = useState(initial ? clock(initial.from) : ""), [to, setTo] = useState(initial ? clock(initial.to) : "");
  const [text, setText] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const raw = text.trim();
  const finish = /^done$/i.test(raw);
  const command = !raw || gap || finish ? "" : /^(?:start(?:ed|ing)?|begin|log|did)\b/i.test(raw) ? raw : `start ${raw}`;
  const { task, label, action } = useTaskLine(command);
  const entries = useStore((s) => s.entries);
  const items = tempoNow();
  const running = items.find((i) => i.state === "running")?.title ?? openDoing(entries)?.what;
  const planned = items.filter((i) => i.state === "planned" && i.kind === "task" && !i.alongside);
  const picks = planned.filter((i) => !gap || (i.start != null && atMinute(d.day, i.start) < gap.to && atMinute(d.day, i.start + i.dur) > gap.from)).slice(0, 3);
  const start = Date.parse(`${d.day}T${from}`), end = Date.parse(`${d.day}T${to}`);
  const match = gap && raw ? taskCommand(raw, planContext(d.now), null, start, end) : null;
  const loading = d.status === "loading";
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    input.current?.focus();
    return () => el.close();
  }, []);
  function change(value: string) { setText(value); setError(""); }
  function select(g?: Gap) {
    setGap(g); change(""); setFrom(g ? clock(g.from) : ""); setTo(g ? clock(g.to) : "");
    input.current?.focus();
  }
  function pick(i: TempoItem) {
    if (!gap) return void save({ k: "start", title: i.title, item: i, cat: i.category, dur: null });
    if (i.start != null && i.dur > 0) {
      setFrom(clock(Math.max(atMinute(d.day, i.start), gap.from)));
      setTo(clock(Math.min(atMinute(d.day, i.start + i.dur), gap.to)));
    }
    change(i.title);
    input.current?.focus();
  }
  function skip(g: Gap) {
    const prev = getState().settings.dayMarks?.[d.day]?.skippedGaps ?? [];
    act.markDay(d.day, { skippedGaps: [...prev, g.id] });
    offerUndo([], `Skipped ${range(g)}`, undefined, () => act.markDay(d.day, { skippedGaps: prev }));
    close();
  }
  async function save(direct?: PlanDo | "done") {
    if (busy || loading) return;
    const ctx = planContext(), { now } = ctx;
    let next = direct === "done" ? splitPlan("done", ctx).dos[0] : direct;
    if (gap) {
      if (!d.gaps.some((g) => g.id === gap.id && g.to >= end) || localDay(now) !== d.day || !(start >= gap.from && end <= gap.to && end > start)) {
        return setError(`Choose a time within ${range(gap)}, or go back to review the latest gaps.`);
      }
      if (!raw) return;
      next = taskCommand(raw, ctx, null, start, end);
    } else if (!next) {
      const { dos, rest } = splitPlan(finish ? "done" : command, ctx);
      if (!rest && dos.length === 1 && (dos[0].k === "start" || dos[0].k === "tell" || (finish && ["done", "finishLocal"].includes(dos[0].k)))) next = dos[0];
    }
    if (!next) return setError("Try “start reading” or “log reading 20m”.");
    setBusy(true);
    const { rows, back } = await doPlan([next], now);
    setBusy(false);
    if (!back || rows[0]?.told) return setError(rows[0]?.text ?? "Couldn’t save. Try again.");
    offerUndo([], rows[0].text, undefined, () => void back().catch((e) => window.alert(errText(e))));
    close();
  }
  const hint = action?.k === "tell" ? action.text : raw && !task && !gap && !finish ? "Try “start reading” or “log reading 20m”." : "";
  return <dialog ref={dialog} className="task-sheet" aria-labelledby="task-heading" onCancel={(e) => { e.preventDefault(); if (!busy) close(); }}
    onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { if (!busy && e.target === dialog.current) close(); }}>
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <fieldset disabled={busy}>
        <header>
          {gap && <button type="button" aria-label="Back to tasks" onClick={() => select()}>←</button>}
          <h2 id="task-heading">{gap ? "Fill gap" : "Quick task"}</h2>
          <button type="button" aria-label="Close tasks" onClick={close}>×</button>
        </header>
        {gap && (gap.before || gap.after) && <p>{[gap.before && `After ${gap.before}`, gap.after && `Before ${gap.after}`].filter(Boolean).join(" · ")}</p>}
        {gap && <div className="task-times">
          <input type="time" required aria-label="Gap start" value={from} onChange={(e) => { setFrom(e.target.value); setError(""); }} />
          <span>to</span>
          <input type="time" required aria-label="Gap end" value={to} onChange={(e) => { setTo(e.target.value); setError(""); }} />
          <span>{end > start && dur((end - start) / MIN)}</span>
        </div>}
        <div className="task-entry">
          <input ref={input} aria-label="Quick task name" required autoComplete="off" placeholder={gap ? "What were you doing?" : "Try “start reading”"} value={text} onChange={(e) => change(e.target.value)} />
          <button disabled={loading || !raw || (!gap && !task && !finish)}>{busy || loading ? "…" : gap ? "Log" : finish ? "Done" : label ?? "Start"}</button>
        </div>
        {task && <TaskLine task={task} change={change} />}
        {match && <p className="task-summary">{match.item?.state === "planned" ? "Completes" : "Logs"} <b>{match.title}</b></p>}
        {(error || hint) && <p role="alert">{error || hint}</p>}
        {!gap && running && <div className="task-active"><span>Running · <b>{running}</b></span>
          <button type="button" disabled={loading} onClick={() => void save("done")}>Done</button></div>}
        {!raw && !!picks.length && <section>
          <h3>{gap ? "Planned then" : "On your plan"}</h3>
          {picks.map((i) => <button key={i.id} type="button" className="task-choice" disabled={loading} onClick={() => pick(i)}><span>{i.title}</span><small>{i.start != null ? hm(i.start) : dur(i.dur)}</small><b aria-hidden="true">{gap ? "+" : "▶"}</b></button>)}
        </section>}
        {!gap && !raw && !!d.gaps.length && <section>
          <h3>Unlogged today</h3>
          {d.gaps.map((g) => <div key={g.id} className="task-gap">
            <button type="button" className="task-choice" onClick={() => select(g)}><span>{range(g)}</span><small>{dur((g.to - g.from) / MIN)}</small><b>Fill</b></button>
            <button type="button" aria-label={`Skip ${range(g)}`} onClick={() => skip(g)}>Skip</button>
          </div>)}
        </section>}
        {gap && <button className="task-dismiss" type="button" onClick={() => skip(gap)}>Skip this gap</button>}
      </fieldset>
    </form>
  </dialog>;
}
