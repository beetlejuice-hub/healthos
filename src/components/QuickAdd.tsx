/**
 * Quick add (PLAN 250; owner, 3 Dec: "is there no way to add new task??? … pls pls add back the quick task add from
 * tempo"). Always on Today: type a line — "gym 1h at 17:00", "call mum tmr", "thesis 90m". The tasks like it show up
 * under it; picking one fills in its length (and moves it, when it's already in today's plan). The line's own day, time
 * and length win; every one of them can be changed before Add.
 */

import React, { useMemo, useState } from "react";
import { draftOf, likeOf, sameName } from "../lib/taskadd";
import { catOf } from "../lib/dayline";
import { addDays } from "../lib/time";
import { dur, hm, type TempoItem } from "../lib/tempoday";
import type { Sugg } from "./Plan";
import { MinInput } from "./TaskSheet";

const LENS = [15, 30, 45, 60, 90, 120];
const clockMin = (t: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t); return m ? +m[1] * 60 + +m[2] : null; };

export function QuickAdd({ pool, now, today, nextFree, busy, onAdd, onPlace }: {
  pool: Sugg[]; now: number; today: string; /** the first free minute today, for a task with no time said */ nextFree: number; busy: boolean;
  onAdd: (title: string, startMin: number | null, durMin: number, day: string, cat: string) => void;
  onPlace: (it: TempoItem, startMin: number | null) => void;
}) {
  const [text, setText] = useState(""), [picked, setPicked] = useState<Sugg | null>(null);
  // what you changed by hand: kept while you go on typing
  const [own, setOwn] = useState<{ day?: string; at?: number | null; len?: number }>({});
  const draft = useMemo(() => draftOf(text, now), [text, now]);
  const title = picked && sameName(picked.title, draft.title) ? picked.title : draft.title;
  const like = useMemo(() => likeOf(pool, draft.title, 4), [pool, draft.title]);
  // the same name as a task you have counts as picking it
  const match = picked && sameName(picked.title, draft.title) ? picked : like.find((x) => sameName(x.title, draft.title)) ?? null;
  const day = own.day ?? draft.day;
  const at = own.at !== undefined ? own.at : draft.at ?? (match?.item?.start != null && match.item.day === day ? match.item.start : day === today ? nextFree : 9 * 60);
  const len = own.len ?? draft.dur ?? match?.dur ?? 30;
  const moving = match?.item && match.item.state === "planned" && day === today && (match.item.day ?? today) === today ? match.item : null;
  const tmr = addDays(today, 1);
  const dayWord = day === today ? "today" : day === tmr ? "tomorrow" : new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });
  const ok = title.trim().length > 0 && day >= today && !busy;
  const reset = () => { setText(""); setPicked(null); setOwn({}); };
  const save = () => {
    if (!ok) return;
    if (moving) onPlace(moving, at);
    else onAdd(title.trim(), at, len, day, match?.cat ?? catOf(title));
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
        <input className="qa-in" value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value.trim()) reset(); }} maxLength={120}
          placeholder="Add a task · gym 1h at 17:00" aria-label="Add a task: name, and when or how long if you like"
          onKeyDown={(e) => { if (e.key === "Escape") reset(); }} enterKeyHint="done" />
        {open && <button type="submit" className="pill-btn hi qa-go" disabled={!ok}>{moving ? "Move" : "Add"}</button>}
      </div>
      {open && <>
        {shown.length > 0 && <div className="qa-like" role="listbox" aria-label="Tasks like it">
          {shown.map((x) => <button key={x.key} type="button" role="option" aria-selected={false} style={{ "--c": x.color } as React.CSSProperties} onClick={() => pick(x)}>
            <i aria-hidden="true" /><b>{x.title}</b><small>{x.sub} · {dur(x.dur)}</small></button>)}
        </div>}
        <div className="qa-draft" style={{ "--c": match?.color ?? "var(--ok)" } as React.CSSProperties}>
          <p className="qa-say"><b>{title || "…"}</b> · {at == null ? "no set time" : `${hm(at)}–${hm((at + len) % 1440)}`} · {dayWord}
            {moving ? <small> — already in your plan, it moves</small> : match ? <small> — like your {match.sub === "habit" ? "habit" : "last one"}</small> : null}</p>
          <div className="qa-f" role="group" aria-label="Which day">
            <button type="button" aria-pressed={day === today} onClick={() => setOwn((o) => ({ ...o, day: today }))}>Today</button>
            <button type="button" aria-pressed={day === tmr} onClick={() => setOwn((o) => ({ ...o, day: tmr }))}>Tomorrow</button>
            <input type="date" value={day} min={today} onChange={(e) => e.target.value && setOwn((o) => ({ ...o, day: e.target.value }))} aria-label="Day" />
          </div>
          <div className="qa-f" role="group" aria-label="When">
            <input type="time" value={at == null ? "" : hm(at)} onChange={(e) => { const m = clockMin(e.target.value); if (m != null) setOwn((o) => ({ ...o, at: m })); }} aria-label="Starts at" disabled={at == null} />
            <button type="button" aria-pressed={at == null} onClick={() => setOwn((o) => ({ ...o, at: at == null ? (day === today ? nextFree : 9 * 60) : null }))}>No set time</button>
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
