/**
 * The rest of Tempo's planning, on Today (PLAN 240 items 4–5; owner, 2 Dec: "do 4"). Missed: blocks whose time passed
 * without a start, and the last week's leftovers — red, answered in one tap (do it now, I did it, tomorrow, drop).
 * Reminders: Tempo's, ticked or moved to tomorrow. Coming up: the next 7 days' plan and reminders, folded, with a "+"
 * per day. "+ Plan" plans any day, or a reminder.
 */

import { useState } from "react";
import { startBlock } from "../lib/dayactions";
import type { MissedRow } from "../lib/missed";
import { reminderWhen, type Reminder } from "../lib/reminders";
import { tempoDone, tempoDrop, tempoRemindDay, tempoRemindDone, tempoTomorrow } from "../lib/tempo-client";
import { dur, hm, type TempoItem } from "../lib/tempoday";
import { addDays } from "../lib/time";

type Run = (f: () => Promise<string | null>) => void;
const wrap = (f: () => Promise<void>) => async (): Promise<string | null> => { try { await f(); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } };
const dayName = (d: string, today: string) => (d === addDays(today, 1) ? "Tomorrow" : d === addDays(today, -1) ? "yesterday" : new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" }));
const Bell = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 21h4" /></svg>;

/** Missed: the two latest, the rest a tap away (Tempo: "not a wall of red"). */
export function Missed({ rows, today, busy, run }: { rows: MissedRow[]; today: string; busy: boolean; run: Run }) {
  const [all, setAll] = useState(false), [sel, setSel] = useState<string | null>(null);
  const show = all || rows.length <= 2 ? rows : rows.slice(0, 2);
  return (
    <section className="yd-miss" aria-label="Missed">
      <span className="yd-miss-h">Missed <span>{rows.length}</span></span>
      <ul>{show.map((i) => {
        const on = sel === i.id;
        return <li key={i.id}>
          <button type="button" className="yd-miss-row" aria-expanded={on} onClick={() => setSel(on ? null : i.id)}>
            <b>{i.title}</b><small>{i.from === "today" ? `was ${hm(i.start!)}–${hm(i.start! + i.dur)}` : `${dayName(i.day!, today)} ${hm(i.start!)} · ${dur(i.dur)}`}</small>
          </button>
          {on && <div className="yd-wait-acts">
            <button type="button" className="pill-btn hi" disabled={busy} onClick={() => { setSel(null); run(() => startBlock(i)); }}>Do it now</button>
            <button type="button" className="pill-btn" disabled={busy} onClick={() => { setSel(null); run(wrap(() => tempoDone(i))); }}>I did it</button>
            {!i.recurrenceId && <button type="button" className="linkish" disabled={busy} onClick={() => { setSel(null); run(wrap(() => tempoTomorrow(i, today))); }}>Tomorrow</button>}
            <button type="button" className="linkish" disabled={busy} onClick={() => { setSel(null); run(wrap(() => tempoDrop(i))); }}>Drop</button>
          </div>}
        </li>;
      })}</ul>
      {rows.length > 2 && !all && <button type="button" className="linkish yd-miss-more" onClick={() => setAll(true)}>{rows.length - 2} more missed ›</button>}
    </section>
  );
}

/** Today's reminders: due ones and the ones later today. Ticked goes; "Tomorrow" moves it. */
export function Reminders({ list, today, busy, run }: { list: Reminder[]; today: string; busy: boolean; run: Run }) {
  return (
    <section className="yd-rem" aria-label="Reminders">
      {list.map((r) => {
        const when = reminderWhen(r, today);
        return <div key={r.id} className="yd-rem-row" data-over={when === "overdue" || undefined}>
          <button type="button" className="yd-rem-tick" disabled={busy} aria-label={`Done: ${r.text}`} onClick={() => run(wrap(() => tempoRemindDone(r.id, true)))}><Bell /></button>
          <span><b>{r.text}</b><small>{when === "overdue" ? `from ${dayName(r.day, today)}` : when}{r.timeMin != null ? ` · ${hm(r.timeMin)}` : ""}</small></span>
          <button type="button" className="linkish" disabled={busy} onClick={() => run(wrap(() => tempoRemindDay(r.id, addDays(today, 1))))}>Tomorrow</button>
        </div>;
      })}
    </section>
  );
}

const KEY = "healthos.day.ahead";
/** The next 7 days: what's planned and what you'll be reminded of, by day, folded; "+" plans on that day. */
export function ComingUp({ items, reminders, today, onPlan }: { items: TempoItem[]; reminders: Reminder[]; today: string; onPlan: (day: string) => void }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } });
  const toggle = () => { const o = !open; setOpen(o); try { localStorage.setItem(KEY, o ? "1" : "0"); } catch { /* private */ } };
  const days = Array.from({ length: 7 }, (_, k) => addDays(today, k + 1));
  const rs = reminders.filter((r) => !r.doneAt && r.day > today && r.day <= days[6]);
  return (
    <section className="yd-ahead" aria-label="Coming up">
      <button type="button" className="yd-fold" aria-expanded={open} onClick={toggle}>Coming up <span>{items.length} planned{rs.length ? ` · ${rs.length} reminder${rs.length === 1 ? "" : "s"}` : ""} · 7 days</span><i aria-hidden="true">{open ? "▴" : "▾"}</i></button>
      {open && <ol>{days.map((d) => {
        const its = items.filter((i) => i.day === d).sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999)), r = rs.filter((x) => x.day === d);
        return <li key={d} data-empty={!its.length && !r.length || undefined}>
          <span className="yd-ahead-d">{dayName(d, today)}</span>
          <span className="yd-ahead-its">
            {its.map((i) => <span key={i.id}>{i.start != null ? <em>{hm(i.start)}</em> : null}{i.title}</span>)}
            {r.map((x) => <span key={x.id} className="yd-ahead-rem"><Bell />{x.text}</span>)}
            {!its.length && !r.length && <small>nothing yet</small>}
          </span>
          <button type="button" className="linkish" aria-label={`Plan on ${dayName(d, today)}`} onClick={() => onPlan(d)}>+</button>
        </li>;
      })}</ol>}
    </section>
  );
}
