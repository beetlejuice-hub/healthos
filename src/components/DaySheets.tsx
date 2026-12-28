/** The Day line's two sheets (PLAN 263): why a day scored what it did, and picking the day's one main thing with its deadline. */

import { useEffect, useState } from "react";
import { short } from "../lib/blocks";
import { isFree } from "../lib/dayfacts";
import { dayLong, whyRows } from "../lib/daywhy";
import { go } from "../lib/nav";
import { act, useStore } from "../lib/store";
import { hm } from "../lib/tempoday";
import type { DayView } from "./useDayMark";

export function Sheet({ title, sub, label, onClose, children }: { title: string; sub: string; label: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", f); return () => window.removeEventListener("keydown", f); }, [onClose]);
  return (
    <>
      <div className="sheet-bg" onClick={onClose} aria-hidden="true" />
      <section className="sheet ds" role="dialog" aria-modal="true" aria-label={label}>
        <header className="ss-head"><b>{title}</b><span>{sub}</span><button type="button" className="x" aria-label="Close" onClick={onClose}>✕</button></header>
        {children}
      </section>
    </>
  );
}

export function WhySheet({ d, day, onClose }: { d: DayView; day: string; onClose: () => void }) {
  const today = day === d.day, f = today ? d.facts : d.before.find((x) => x.day === day), mark = useStore((s) => s.settings.dayMarks?.[day]);
  const w = f ? whyRows(f, today ? d.nowMin : Infinity) : null;
  // the one with the most still to get, named first: what to do about the number
  const room = today && w ? w.rows.filter((r) => r.id !== "slips").map((r) => ({ name: r.name, by: Math.round(r.max - r.got) })).sort((a, b) => b.by - a.by)[0] : undefined;
  return (
    <Sheet label={`Why this score: ${today ? "today" : dayLong(day)}`} title={today ? "Today so far" : dayLong(day)} onClose={onClose}
      sub={w ? `${w.mark.score} of 100` : mark?.off ? "Day off, no score" : "Nothing opened or logged that day, so it has no score"}>
      {room && room.by >= 3 && !mark?.sick && <p className="ds-next"><b>Most still to gain: {room.name.toLowerCase()}</b>, <span>up to {room.by}</span></p>}
      {w && <ul className="ds-why">
        {w.rows.map((r) => (
          <li key={r.id} data-id={r.id}>
            <b>{r.name}</b><span className="pts">{r.id === "slips" ? r.got : <>{r.got}<small> of {r.max}</small></>}</span>
            <small className="say">{r.say}</small>
            {r.id !== "slips" && <span className="dl-track" aria-hidden="true"><i style={{ width: `${Math.min(100, (r.got / Math.max(1, r.max)) * 100)}%` }} /></span>}
          </li>
        ))}
      </ul>}
      {w && w.left.length > 0 && <p className="ds-note">Left out, the rest counts for more: {w.left.join(", ")}.</p>}
      {w && today && <p className="ds-note">Something you didn't log never takes points away.</p>}
      <div className="ds-foot">
        <button type="button" className="chip" aria-pressed={!!mark?.sick} onClick={() => act.markDay(day, { sick: !mark?.sick })}>Sick day</button>
        <button type="button" className="chip" aria-pressed={!!mark?.off} onClick={() => act.markDay(day, { off: !mark?.off })}>Day off</button>
      </div>
    </Sheet>
  );
}

const toMin = (v: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(v); return m ? +m[1] * 60 + +m[2] : null; };
export function MainSheet({ d, when, onClose }: { d: DayView; when: "today" | "tomorrow"; onClose: () => void }) {
  return <PickMain day={when === "today" ? d.day : d.tomorrow.day} word={when === "today" ? "Today's" : "Tomorrow's"} onClose={onClose}
    now={when === "today" ? { items: d.items, main: d.main, due: d.due } : d.tomorrow} onAdd={() => go("plan")} />;
}
/** Picking a day's one main thing (PLAN 263, from Plan too since 264). */
export function PickMain({ day, word, now, onAdd, onClose }: { day: string; word: string; now: Pick<DayView["tomorrow"], "items" | "main" | "due">; /** Left out on Plan, where adding is right there. */ onAdd?: () => void; onClose: () => void }) {
  const starredHere = !!useStore((st) => st.settings.dayMarks?.[day]?.main);
  // what could be the one thing: real blocks not done yet, the longest first, then the rest
  const list = now.items.filter((i) => i.kind === "task" && !i.alongside && (!isFree(i) || (now.main?.starred && i.id === now.main.item.id)) && (i.state === "planned" || i.state === "running"))
    .sort((a, b) => Number(b.category === "work") - Number(a.category === "work") || b.dur - a.dur);
  const endOf = (id: string | null) => { const i = list.find((x) => x.id === id); return i?.start != null ? Math.min(23 * 60 + 59, i.start + i.dur) : null; };
  const first = list.some((i) => i.id === now.main?.item.id) ? now.main!.item.id : list[0]?.id ?? null;
  const [id, setId] = useState(first), [due, setDue] = useState<number | null>(now.main?.starred ? now.due : endOf(first)), [own, setOwn] = useState(!!now.main?.starred);
  const save = () => {
    const i = list.find((x) => x.id === id);
    if (i) act.markDay(day, { main: { id: i.id, title: i.title, ...(due != null ? { due } : {}) } });
    onClose();
  };
  return (
    <Sheet label={`${word} main thing`} title={`${word} main thing`}
      sub={list.length ? "The one that makes the day good on its own. It counts the most." : "There's nothing on the plan to pick yet."} onClose={onClose}>
      {list.length > 0 ? <>
        <div className="ds-list" role="radiogroup" aria-label="Tasks">
          {list.map((i) => (
            <button type="button" key={i.id} role="radio" aria-checked={i.id === id} onClick={() => { setId(i.id); if (!own) setDue(endOf(i.id)); }}>
              <i aria-hidden="true" /><b>{i.title}</b><small>{[i.start != null ? hm(i.start) : "", short(i.dur)].filter(Boolean).join(", ")}</small>
            </button>
          ))}
        </div>
        <label className="ds-due"><span>Done by</span><input type="time" value={due != null ? hm(due) : ""} onChange={(e) => { setOwn(true); setDue(toMin(e.target.value)); }} /></label>
        <div className="ds-foot">{onAdd ? <button type="button" className="chip" onClick={() => { onClose(); onAdd(); }}>Add another task</button>
          : starredHere ? <button type="button" className="chip" onClick={() => { act.markDay(day, { main: undefined }); onClose(); }}>No main thing</button> : <span />}<button type="button" className="dl-go" onClick={save}>Set it</button></div>
      </> : onAdd && <div className="ds-foot"><span /><button type="button" className="dl-go" onClick={() => { onClose(); onAdd(); }}>Open Plan</button></div>}
    </Sheet>
  );
}
