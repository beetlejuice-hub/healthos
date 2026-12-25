/**
 * No set time, on Today (PLAN 241; owner, 2 Dec: "lets add reflow and no set times to healthos"). Tempo's list of tasks
 * waiting for a slot: ones planned without a time, ones the day pushed off its end, ones from earlier days. Folded to one
 * line; open, each one starts now, gets a time today (what it lands on moves after it), goes to tomorrow, or is done.
 */

import { useState } from "react";
import { errText } from "../lib/errtext";
import { startBlock } from "../lib/dayactions";
import { tempoDone, tempoPlace, tempoTomorrow } from "../lib/tempo-client";
import { dur, hm, type TempoItem } from "../lib/tempoday";

const KEY = "healthos.day.waiting";
const wrap = (f: () => Promise<void>) => async (): Promise<string | null> => { try { await f(); return null; } catch (e) { return `Tempo didn't take it (${errText(e)}).`; } };
const since = (d: string | null | undefined, today: string) => {
  if (!d || d === today) return null;
  const days = Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${d}T12:00:00`)) / 86_400_000);
  return days === 1 ? "from yesterday" : days < 7 ? `from ${new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short" })}` : `${days} days waiting`;
};

export function NoSetTime({ items, day: today, nowMin, busy, run }: { items: TempoItem[]; day: string; nowMin: number; busy: boolean; run: (f: () => Promise<string | null>) => void }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } });
  const [sel, setSel] = useState<string | null>(null);
  const [at, setAt] = useState(() => hm(Math.ceil((nowMin + 10) / 15) * 15 % 1440));
  const toggle = () => { const o = !open; setOpen(o); try { localStorage.setItem(KEY, o ? "1" : "0"); } catch { /* private */ } };
  const atMin = (() => { const m = /^(\d{1,2}):(\d{2})$/.exec(at); return m ? +m[1] * 60 + +m[2] : null; })();
  return (
    <section className="yd-wait" aria-label="No set time">
      <button type="button" className="yd-fold" aria-expanded={open} onClick={toggle}>No set time <span>{items.length} waiting · {dur(items.reduce((a, i) => a + i.dur, 0))}</span><i aria-hidden="true">{open ? "▴" : "▾"}</i></button>
      {open && <ul>{items.map((i) => {
        const s = since(i.day, today), on = sel === i.id;
        return <li key={i.id} data-open={on || undefined}>
          <button type="button" className="yd-wait-row" aria-expanded={on} onClick={() => setSel(on ? null : i.id)}><b>{i.title}</b><small>{[dur(i.dur), s].filter(Boolean).join(" · ")}</small></button>
          {on && <div className="yd-wait-acts">
            <button type="button" className="pill-btn hi" disabled={busy} onClick={() => run(() => startBlock(i))}>Start now</button>
            <span className="yd-wait-at"><input type="time" value={at} onChange={(e) => setAt(e.target.value)} aria-label={`Time for ${i.title}`} /><button type="button" className="pill-btn" disabled={busy || atMin == null} onClick={() => atMin != null && run(wrap(() => tempoPlace(i, atMin)))}>Put it there</button></span>
            <button type="button" className="linkish" disabled={busy} onClick={() => run(wrap(() => tempoTomorrow(i, today)))}>Tomorrow</button>
            <button type="button" className="linkish" disabled={busy} onClick={() => run(wrap(() => tempoDone(i)))}>Already done</button>
          </div>}
        </li>;
      })}</ul>}
    </section>
  );
}
