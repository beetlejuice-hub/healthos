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
import { HowNow } from "./HowNow";
import { TaskLine } from "./TaskLine";
import { useDay, type DayView } from "./useDayMark";
import { planContext, useTaskLine } from "./useTaskLine";
import "./TaskAccess.css";

const range = (gap: Gap) => `${clock(gap.from)}–${clock(gap.to)}`;
const gapCount = (n: number) => `${n} gap${n === 1 ? "" : "s"}`;

const ADD = "healthos:add";
/** Opens the + on one of its pages, from anywhere (the journal's mood tag). */
export const openAdd = (view: "mood" | "all" = "all") => window.dispatchEvent(new CustomEvent(ADD, { detail: view }));

/** The one place to add anything (PLAN 270): a meal, a drink, how you are, a note, or a task. In the tabs, so it's under the thumb on every page. */
export function TaskAccess() {
  const d = useDay();
  const [open, setOpen] = useState<false | "tap" | "key" | "mood">(false);
  useEffect(() => {
    const add = (e: Event) => setOpen((e as CustomEvent).detail === "mood" ? "mood" : "tap");
    window.addEventListener(ADD, add);
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen("key");
      }
    };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener(ADD, add); };
  }, []);
  if (!d) return null;
  const n = d.gaps.length;
  return <>
    <button className="task-trigger" type="button" aria-haspopup="dialog" aria-keyshortcuts="Meta+k Control+k"
      aria-label={`Add: a meal, a drink, your mood, a note or a task${n ? ", " + gapCount(n) + " to review" : ""}`} onClick={() => setOpen("tap")}>
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" d="M12 5v14M5 12h14" /></svg>
      <b>Add</b><kbd>{/mac/i.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
      {n > 0 && <span>{n}</span>}
    </button>
    {open && <TaskSheet d={d} add={open} close={() => setOpen(false)} />}
  </>;
}

export function GapPrompt() {
  const d = useDay();
  const [open, setOpen] = useState(false);
  if (!d) return null;
  const recent = d.gaps[0];
  return <>
    {recent && <button className="task-prompt" aria-haspopup="dialog" title={range(recent) + " unlogged"} onClick={() => setOpen(true)}>
      {d.gaps.length > 1 ? `Review ${gapCount(d.gaps.length)}` : "Fill gap"} ›
    </button>}
    {open && createPortal(<TaskSheet d={d} initial={d.gaps.length === 1 ? recent : undefined} close={() => setOpen(false)} />, document.body)}
  </>;
}

const quick = (d: string) => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const QUICK = [
  { id: "food", name: "Meal", href: "#log/food", icon: quick("M4 11.5h16a8 8 0 0 1-5 7.4V20H9v-1.1a8 8 0 0 1-5-7.4zM9 8c-1-1.3 1-2.2 0-3.5M13 8c-1-1.3 1-2.2 0-3.5") },
  { id: "drink", name: "Drink", href: "#log/drink", icon: quick("M5 9h11v5.5a4.5 4.5 0 0 1-4.5 4.5h-2A4.5 4.5 0 0 1 5 14.5zM16 10.5h1.5a2.3 2.3 0 0 1 0 4.6H16M8.5 3.5v2M12 3.5v2") },
  { id: "mood", name: "Mood", icon: quick("M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM8.5 14c1.8 2.2 5.2 2.2 7 0M9 9.8v.1M15 9.8v.1") },
  { id: "note", name: "Note", href: "#journal", icon: quick("M6 4h9l4 4v12H6zM15 4v4h4M9.5 12h6M9.5 15.5h4") },
];

function TaskSheet({ d, initial, add, close }: { d: DayView; initial?: Gap; add?: "tap" | "key" | "mood"; close: () => void }) {
  const [mood, setMood] = useState(add === "mood");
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
    // from the + on a phone the keyboard would cover the four quick ones: it waits for a tap in the box
    if (add !== "mood" && (add !== "tap" || !matchMedia("(pointer: coarse)").matches)) input.current?.focus();
    return () => el.close();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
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
          {(gap || mood) && <button type="button" aria-label="Back" onClick={() => (mood ? setMood(false) : select())}>‹</button>}
          <h2 id="task-heading">{mood ? "How are you?" : gap ? "Fill gap" : "Add"}</h2>
          <button type="button" aria-label="Close tasks" onClick={close}>×</button>
        </header>
        {gap && (gap.before || gap.after) && <p>{[gap.before && `After ${gap.before}`, gap.after && `Before ${gap.after}`].filter(Boolean).join(" · ")}</p>}
        {gap && <div className="task-times">
          <input type="time" required aria-label="Gap start" value={from} onChange={(e) => { setFrom(e.target.value); setError(""); }} />
          <span>to</span>
          <input type="time" required aria-label="Gap end" value={to} onChange={(e) => { setTo(e.target.value); setError(""); }} />
          <span>{end > start && dur((end - start) / MIN)}</span>
        </div>}
        {mood && <HowNow now={d.now} lean />}
        {!mood && <>
        {!gap && <div className="task-quick">
          {QUICK.map((q) => q.href ? <a key={q.id} data-id={q.id} href={q.href} onClick={close}>{q.icon}{q.name}</a>
            : <button key={q.id} type="button" data-id={q.id} onClick={() => setMood(true)}>{q.icon}{q.name}</button>)}
        </div>}
        {!gap && <h3>Or start a task</h3>}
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
        </>}
      </fieldset>
    </form>
  </dialog>;
}
