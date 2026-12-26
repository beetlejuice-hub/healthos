/**
 * The edit sheet (PLAN 243; owner, 2 Dec: "pls make a page for tasks like an edit page we had in tempo, where i can quickly
 * edit things like length, category, etc. rn this feels rushed and out of place pls make it better and easier to use").
 * Tempo's 1A sheet: tap any block — on the dial, the day, No set time, a missed one — and it slides up. The verbs are one
 * switch (Start / Done / Skip, or Done / Partial / Break while it runs); every field is a row of chips that writes at once
 * (no Save): when it starts, which day, how long, its steps and a note. Nudging and swapping, its category, whether it
 * repeats or is fixed, and fixing times stay one tap away under "More" (PLAN 266: ten rows were too many). Delete at the bottom.
 */

import { useEffect, useState, type CSSProperties } from "react";
import { errText } from "../lib/errtext";
import { breakNow, finishNow, startBlock, undoStart } from "../lib/dayactions";
import { colorOf } from "../lib/dial";
import { addHabit, changeHabit, endHabit, tempoFuture, type FutureEdit, tempoCategory, tempoDelete, tempoDone, tempoLength, tempoLock, tempoNoTime, tempoNote, tempoPlace, tempoRename, tempoSteps, tempoSkip, tempoToDay, tempoMove, tempoTomorrow, tempoUnskip, type TempoCat } from "../lib/tempo-client";
import type { Pattern, Rec } from "../lib/tempohabits";
import { weekdayOf } from "../lib/tempohabits";
import { addDays } from "../lib/time";
import { dur, hm, type TempoInterval, type TempoItem } from "../lib/tempoday";
import { MinInput, TaskSheet } from "./TaskSheet";
import { StepList } from "./Plan";
import { stepsChanged, useScope } from "./Scope";

type Run = (f: () => Promise<string | null>) => void;
const wrap = (f: () => Promise<unknown>) => async (): Promise<string | null> => { try { await f(); return null; } catch (e) { return `Tempo didn't take it (${errText(e)}).`; } };
const lenLabel = (l: number) => (l < 60 ? `${l}m` : l % 60 === 30 ? `${Math.floor(l / 60)}½h` : l % 60 ? `${Math.floor(l / 60)}h ${l % 60}m` : `${l / 60}h`);
/** Tempo's own categories when it sent them; these otherwise. */
const CATS: TempoCat[] = [["work", "work"], ["education", "education"], ["health", "health"], ["admin", "admin"], ["rest", "rest"], ["social", "social"]].map(([key, label]) => ({ key, label, color: "" }));

export function EditSheet({ item, items, intervals, now, nowMin, today, busy, run, onClose, cats, habit, missed, moves }: {
  item: TempoItem; items: TempoItem[]; intervals: TempoInterval[]; now: number; nowMin: number; today: string; busy: boolean; run: Run; onClose: () => void;
  cats: TempoCat[]; habit?: Rec; /** missed: its time went by without a start */ missed?: boolean;
  /** Moving it around by hand (PLAN 264): what it lands on moves after it, with an Undo. */
  moves: { by: (min: number) => void; /** Off when there's no room that way. */ can: (min: number) => boolean; /** What it can trade places with. */ with: TempoItem[]; swap: (id: string) => void; starred: boolean; /** null: can't be the main thing. */ star: (() => void) | null };
}) {
  const [title, setTitle] = useState(item.title), [at, setAt] = useState<string | null>(null), [more, setMore] = useState(false);
  const [swapping, setSwapping] = useState(false);
  const [note, setNote] = useState(item.notes ?? "");
  useEffect(() => setTitle(item.title), [item.title]);
  useEffect(() => setNote(item.notes ?? ""), [item.notes]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const act = (f: () => Promise<string | null>) => { run(f); onClose(); }; // a verb: does it and closes
  const edit = (f: () => Promise<unknown>) => run(wrap(f)); // a field: writes, the sheet stays
  const { scoped, popup } = useScope(item);
  // a habit's copy asks: this day only, or every later one too (and the habit)
  const both = (what: string, day: () => Promise<unknown>, fut: FutureEdit) => scoped(what, (sc) => edit(async () => { await day(); if (sc === "all") await tempoFuture(item, fut); }));
  const color = colorOf({ cat: item.category, title: item.title, state: "plan" });
  const planned = item.state === "planned", running = item.state === "running";
  // on another day (Plan tomorrow, the calendar's ›): a time stays on that day
  // a leftover from an earlier day is placed on today (as before); only a later day keeps its own day
  const onDay = item.day && item.day > today ? item.day : today, away = onDay !== today;
  const placeAt = (m: number) => (away ? tempoMove(item.id, m) : tempoPlace(item, m));
  const saveTitle = () => { const t = title.trim(); if (t && t !== item.title) both("the name", () => tempoRename(item, t), { title: t }); else setTitle(item.title); };
  const atMin = at ? (() => { const x = /^(\d{1,2}):(\d{2})$/.exec(at); return x ? +x[1] * 60 + +x[2] : null; })() : null;
  const list = cats.length ? cats : CATS;
  const lenOpts = [15, 30, 45, 60, 90];
  const setLen = (l: number) => { const n = Math.max(5, Math.min(600, l)); both("the length", () => tempoLength(item, n), { dur: n }); };
  // Repeats: a habit's copy changes the habit; a one-off becomes one (today's copy is the habit's, so the one-off goes)
  const repeat = (p: Pattern | "once") => {
    if (habit) { if (p === "once") { if (window.confirm(`Stop repeating "${habit.title}"? Today's copy goes too unless it's started.`)) act(wrap(() => endHabit(habit.id))); } else edit(() => changeHabit(habit.id, { pattern: p })); return; }
    if (p === "once") return;
    const wd = weekdayOf(today), coversToday = p === "daily" || (p === "weekdays" && wd >= 1 && wd <= 5);
    act(wrap(async () => { await addHabit({ title: item.title, category: item.category, atMin: item.start, durMin: item.dur, pattern: p, weekdays: [] }); if (coversToday && planned) await tempoDelete(item.id); }));
  };
  const on = habit ? habit.pattern : "once";
  return (
    <div className="es-wrap" role="presentation">
      <button type="button" className="es-back" aria-label="Close the sheet" onClick={onClose} />
      <section className="es" role="dialog" aria-label={`Edit ${item.title}`} style={{ "--es-c": color } as CSSProperties}>
        <div className="es-grab" aria-hidden="true" />
        <div className="es-title">
          <i aria-hidden="true" />
          <input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} aria-label="Title" maxLength={80} />
          {moves.star && <button type="button" className="es-star" aria-pressed={moves.starred} aria-label={moves.starred ? "The day's main thing" : "Make it the day's main thing"} onClick={moves.star}>{moves.starred ? "★" : "☆"}</button>}
          <button type="button" className="es-x" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <p className="es-sub" data-missed={missed || undefined}>{missed ? `Missed · was ${hm(item.start!)}–${hm(item.start! + item.dur)}${item.day && item.day !== today ? ` on ${item.day}` : ""}`
          : running ? "Running now" : item.state === "done" ? "Done" : item.state === "skipped" ? "Skipped today" : item.start != null ? `${hm(item.start)}–${hm(item.start + item.dur)} · ${dur(item.dur)}` : `No set time · ${dur(item.dur)}`}{habit ? " · habit" : ""}</p>

        <div className="es-verbs" role="group" aria-label="Do it">
          {planned && <>
            <button type="button" className="on" disabled={busy} onClick={() => act(() => startBlock(item))}>{missed ? "Do it now" : "Start"}</button>
            <button type="button" disabled={busy} onClick={() => act(wrap(() => tempoDone(item)))}>{missed ? "I did it" : "Done"}</button>
            <button type="button" disabled={busy} onClick={() => act(wrap(() => tempoSkip(item.id)))}>{missed ? "Drop" : "Skip"}</button>
          </>}
          {running && <>
            <button type="button" className="on" disabled={busy} onClick={() => act(() => finishNow(item))}>Done</button>
            <button type="button" disabled={busy} onClick={() => act(() => breakNow(item, 10))}>Break</button>
          </>}
          {item.state === "done" && <button type="button" disabled={busy} onClick={() => act(() => undoStart(item, true))}>Not done</button>}
          {item.state === "skipped" && <button type="button" className="on" disabled={busy} onClick={() => act(wrap(() => tempoUnskip(item)))}>Back on the plan</button>}
        </div>

        {(planned || item.state === "skipped") && <div className="es-f" role="group" aria-label="Starts">
          <span>Starts</span>
          <div className="es-opts">
            {!away && <button type="button" disabled={busy} onClick={() => edit(() => tempoPlace(item, Math.floor(nowMin / 5) * 5))}>Now</button>}
            <button type="button" aria-pressed={item.start != null && at == null} onClick={() => setAt(at == null ? (item.start != null ? hm(item.start) : hm(Math.ceil((nowMin + 10) / 15) * 15)) : null)}>{item.start != null ? hm(item.start) : "At…"}</button>
            <button type="button" aria-pressed={item.start == null} disabled={busy || item.start == null} onClick={() => edit(() => tempoNoTime(item))}>No set time</button>
          </div>
          {at != null && <form className="es-at" onSubmit={(e) => { e.preventDefault(); if (atMin != null) { setAt(null); both("the time", () => placeAt(atMin), { start: atMin }); } }}>
            <input type="time" value={at} onChange={(e) => setAt(e.target.value)} aria-label="Starts at" autoFocus />
            <button type="submit" className="pill-btn hi" disabled={busy || atMin == null}>Put it there</button>
          </form>}
        </div>}

        {/* which day (owner, 5 Dec: "clickable and addable to the day (either today or tomorrow or whatever day)") */}
        {(planned || item.state === "skipped") && !item.recurrenceId && <div className="es-f" role="group" aria-label="Day">
          <span>Day</span>
          <div className="es-opts">
            <button type="button" aria-pressed={onDay === today} disabled={busy || onDay === today} onClick={() => edit(() => tempoToDay(item, today))}>Today</button>
            <button type="button" aria-pressed={onDay === addDays(today, 1)} disabled={busy || onDay === addDays(today, 1)} onClick={() => act(wrap(() => (onDay === today ? tempoTomorrow(item, today) : tempoToDay(item, addDays(today, 1)))))}>Tomorrow</button>
            <input type="date" className="es-date" value={onDay} min={today} disabled={busy} onChange={(e) => { const d = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d >= today && d !== onDay) act(wrap(() => tempoToDay(item, d))); }} aria-label="Another day" />
          </div>
        </div>}

        {item.state !== "done" && <div className="es-f" role="group" aria-label="Length">
          <span>Length</span>
          <div className="es-step">
            <button type="button" aria-label="5 min shorter" disabled={busy || item.dur <= 5} onClick={() => setLen(item.dur - 5)}>−</button>
            <MinInput label="Length, minutes" value={item.dur} on onSet={setLen} />
            <button type="button" aria-label="5 min longer" disabled={busy} onClick={() => setLen(item.dur + 5)}>+</button>
            <div className="es-opts">{lenOpts.map((l) => <button key={l} type="button" aria-pressed={item.dur === l} disabled={busy} onClick={() => setLen(l)}>{lenLabel(l)}</button>)}</div>
          </div>
        </div>}

        {/* steps and a note, right here (owner, 3 Dec: "YES ADD STEPS PLS AND MAKE IT COOL AND CONVINIENT") */}
        {item.state !== "skipped" && <div className="es-f" role="group" aria-label="Steps">
          <span>Steps{item.steps?.length ? ` · ${item.steps.filter((s) => s.done).length}/${item.steps.length}` : ""}</span>
          <StepList steps={item.steps ?? []} onPut={(s) => (stepsChanged(item.steps, s) ? both("the steps", () => tempoSteps(item, s), { steps: s }) : edit(() => tempoSteps(item, s)))} />
          {item.recurrenceId && !!item.steps?.length && <button type="button" className="linkish" disabled={busy} onClick={() => edit(() => tempoFuture(item, { steps: item.steps! }))}>Use these steps on all future days</button>}
        </div>}
        <div className="es-f" role="group" aria-label="Note">
          <span>Note</span>
          <textarea className="es-note" rows={note ? 3 : 1} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note.trim() !== (item.notes ?? "").trim()) both("the note", () => tempoNote(item, note), { notes: note }); }}
            placeholder="Where you left off, links, what done looks like…" aria-label={`Note on ${item.title}`} maxLength={2000} />
        </div>

        {more && <>
        {planned && item.start != null && !missed && <div className="es-f" role="group" aria-label="Move it">
          <span>Move</span>
          <div className="es-opts">
            {[-15, 15, 30].map((n) => <button key={n} type="button" disabled={!moves.can(n)} aria-label={`${Math.abs(n)} min ${n < 0 ? "earlier" : "later"}`} onClick={() => moves.by(n)}>{n < 0 ? "−" : "+"}{Math.abs(n)}</button>)}
            {moves.with.length > 0 && <button type="button" aria-pressed={swapping} aria-expanded={swapping} onClick={() => setSwapping(!swapping)}>Swap with…</button>}
          </div>
          {swapping && <div className="es-swap" role="group" aria-label={`Swap ${item.title} with`}>
            {moves.with.map((i) => <button key={i.id} type="button" style={{ "--c": colorOf({ cat: i.category, title: i.title, state: "plan" }) } as CSSProperties} onClick={() => { moves.swap(i.id); onClose(); }}><b>{i.title}</b><small>{hm(i.start!)}–{hm(i.start! + i.dur)}</small></button>)}
          </div>}
        </div>}

        <div className="es-f" role="group" aria-label="Category">
          <span>Category</span>
          <div className="es-opts">{list.map((c) => (
            <button key={c.key} type="button" className="es-cat" aria-pressed={item.category === c.key} disabled={busy} style={{ "--cc": c.color || colorOf({ cat: c.key, title: "", state: "plan" }) } as CSSProperties} onClick={() => item.category !== c.key && both("the category", () => tempoCategory(item, c.key), { category: c.key })}>{c.label}</button>
          ))}</div>
        </div>

        {(planned || habit) && <div className="es-f" role="group" aria-label="Repeats">
          <span>Repeats</span>
          <div className="es-opts">
            {([["daily", "Every day"], ["weekdays", "Weekdays"], ...(on === "weekly" ? [["weekly", "Weekly"]] : []), ["once", habit ? "Stop" : "Once"]] as [Pattern | "once", string][]).map(([p, l]) => (
              <button key={p} type="button" aria-pressed={on === p} disabled={busy} onClick={() => on !== p && repeat(p)}>{l}</button>))}
          </div>
        </div>}

        {(planned || running) && <div className="es-f" role="group" aria-label="Fixed">
          <span>Fixed time</span>
          <div className="es-opts">
            <button type="button" aria-pressed={!item.locked} disabled={busy || !item.locked} onClick={() => both("fixed time", () => tempoLock(item, false), { locked: false })}>Moves with the day</button>
            <button type="button" aria-pressed={!!item.locked} disabled={busy || !!item.locked || item.start == null} onClick={() => both("fixed time", () => tempoLock(item, true), { locked: true })}>Fixed · stays at {item.start != null ? hm(item.start) : "its time"}</button>
          </div>
        </div>}
        </>}

        {more && <TaskSheet item={item} items={items} intervals={intervals} now={now} busy={busy} run={run} onClose={() => setMore(false)} />}
        <div className="es-more">
          <button type="button" className="linkish" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Less ▴" : <>More: {item.state === "done" ? "fix times, continue, category" : running ? "break, started earlier, category" : "swap, category, repeat, timer"} ▾</>}</button>
          {item.state !== "running" && <button type="button" className="linkish es-del" disabled={busy} onClick={() => { if (window.confirm(`Delete "${item.title}"?`)) act(wrap(() => tempoDelete(item.id))); }}>Delete</button>}
        </div>
      </section>
      {popup}
    </div>
  );
}
