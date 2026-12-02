/**
 * Insights → Week: the look-back (PLAN 243; owner, 2 Dec: "Look back is good"). Four short cards from the last two weeks
 * of Tempo: the plan against what got done, day by day (tap a day); real work against ticked routines; where in the day it
 * leaks; and the habits that never happen, each with Move or Drop. A day with a plan and nothing logged gets asked about —
 * not logging isn't slacking. Numbers in lib/lookback.
 */

import { useEffect, useMemo, useState } from "react";
import { changeHabit, endHabit, loadLookBack } from "../lib/tempo-client";
import { headline, hrs, lookBack } from "../lib/lookback";
import type { TempoInterval, TempoItem } from "../lib/tempoday";
import { hm } from "../lib/tempoday";
import { localDay } from "../lib/time";

const REST_KEY = "healthos.lookback.rest";
const wd = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short" });
const dm = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function LookBack({ now }: { now: number }) {
  const today = localDay(now);
  const [data, setData] = useState<{ items: TempoItem[]; intervals: TempoInterval[] } | null | "off">(null);
  const [err, setErr] = useState<string | null>(null), [tick, setTick] = useState(0);
  const [rest, setRest] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(REST_KEY) ?? "[]") as string[]; } catch { return []; } });
  useEffect(() => { loadLookBack(now).then((d) => setData(d ?? "off"), (e) => setErr(String(e instanceof Error ? e.message : e))); }, [today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const lb = useMemo(() => (data && data !== "off" ? lookBack(data.items, data.intervals, today, now, rest) : null), [data, today, rest]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState<number>(13), [moving, setMoving] = useState<string | null>(null), [at, setAt] = useState("16:00"), [busy, setBusy] = useState(false);
  if (data === "off" || (!lb && !err)) return null;
  if (err) return <section className="card lb" aria-label="Look back"><p className="lb-sub">Couldn't read Tempo for the look-back ({err}).</p></section>;
  if (!lb || lb.days.every((d) => !d.blocks && !d.logged)) return null;
  const week = lb.days.slice(7), max = Math.max(60, ...week.map((d) => Math.max(d.plannedMin, d.doneMin)));
  const h = headline(lb.week), hb = headline(lb.before), d = lb.days[sel];
  const markRest = (day: string) => { const r = [...rest, day].slice(-30); setRest(r); try { localStorage.setItem(REST_KEY, JSON.stringify(r)); } catch { /* private */ } };
  const act = async (f: () => Promise<void>) => { setBusy(true); try { await f(); setTick((t) => t + 1); } catch (e) { setErr(String(e instanceof Error ? e.message : e)); } setBusy(false); setMoving(null); };
  const was = (a: number, b: number, f: (n: number) => string) => (b !== a ? `was ${f(b)}` : "same as before");
  const ask = lb.unlogged[0];
  return (
    <div className="lb" data-sec="week">
      {ask && <section className="card lb-gap" aria-label="Not logged">
        <div className="lb-k">Not logged <span>{wd(ask)} {dm(ask)}</span></div>
        <p className="lb-sub">Nothing logged on {wd(ask)}, so it can't be judged either way. Not logging isn't the same as slacking.</p>
        <div className="lb-acts"><button type="button" className="hi" onClick={() => markRest(ask)}>It was a rest day</button><a className="lb-btn" href="https://tempo.lukacsarnold9.workers.dev" target="_blank" rel="noreferrer">Fill it in on Tempo</a></div>
      </section>}

      <section className="card" aria-label="Plan against done">
        <div className="lb-k">Last 7 days <span>{dm(week[0].day)} – {dm(week[6].day)}</span></div>
        <p className="lb-head">{h.lead}{h.num ? <> <em>{h.num}</em></> : null}{h.tail}</p>
        {hb.num && <p className="lb-sub">The week before: {hb.lead.toLowerCase()} {hb.num}{hb.tail}</p>}
        <div className="lb-strip" role="group" aria-label="Each day: planned and done">{week.map((x, k) => (
          <button key={x.day} type="button" className="lb-day" aria-pressed={sel === k + 7} onClick={() => setSel(k + 7)} aria-label={`${wd(x.day)}: planned ${hrs(x.plannedMin)}, did ${hrs(x.doneMin)}`}>
            <span className="lb-flag">{x.rest ? "rest" : x.blocks && !x.logged ? "•" : ""}</span>
            <span className="lb-bar" style={{ height: `${Math.max(4, Math.round((Math.max(x.plannedMin, x.doneMin) / max) * 92))}px` }}><i style={{ height: `${x.plannedMin ? Math.min(100, Math.round((x.doneMin / x.plannedMin) * 100)) : x.doneMin ? 100 : 0}%` }} /></span>
            <small>{wd(x.day)}</small>
          </button>))}</div>
        <div className="lb-legend"><span><i data-k="plan" />planned</span><span><i data-k="did" />done</span><span className="lb-warm">• not logged</span></div>
        <p className="lb-line"><b>{wd(d.day)} {dm(d.day)}</b> · {d.rest ? "a rest day." : !d.blocks && !d.logged ? "nothing planned or logged." : `planned ${hrs(d.plannedMin)}, did ${hrs(d.doneMin)}${d.blocks ? ` (${d.doneBlocks} of ${d.blocks} blocks)` : ""}.`}{d.did.length ? ` ${d.did.join(", ")}.` : ""}</p>
      </section>

      <section className="card" aria-label="Real or busy">
        <div className="lb-k">Real or busy <span>this week vs the week before</span></div>
        <div className="lb-split">
          <div><b>{hrs(lb.week.timedWorkMin)}</b><small>timed work</small><small className="lb-was">{was(lb.week.timedWorkMin, lb.before.timedWorkMin, hrs)}</small></div>
          <div><b>{hrs(lb.week.madeMin)}</b><small>made something (work, uni, admin)</small><small className="lb-was">{was(lb.week.madeMin, lb.before.madeMin, hrs)}</small></div>
          <div><b>{lb.week.routines}</b><small>routines ticked</small><small className="lb-was">{was(lb.week.routines, lb.before.routines, String)}</small></div>
        </div>
        {lb.before.madeMin > 0 && lb.week.madeMin < lb.before.madeMin * 0.6 && lb.week.routines >= lb.before.routines * 0.5 &&
          <p className="lb-sub">Real work fell while routines kept getting ticked — the easy boxes get done and the hard ones don't.</p>}
      </section>

      <section className="card" aria-label="Where it leaks">
        <div className="lb-k">Where it leaks <span>done of planned, 2 weeks</span></div>
        <div className="lb-parts">{lb.parts.map((p) => (
          <div key={p.name} className="lb-part" data-leak={lb.leak === p.name || undefined}>
            <span>{p.name}</span><span className="lb-tr"><i style={{ width: `${p.planned ? Math.round((p.done / p.planned) * 100) : 0}%` }} /></span><span>{p.done} / {p.planned}</span>
          </div>))}</div>
        {lb.leak && <p className="lb-sub"><b>The {lb.leak.toLowerCase()} is the slack</b>: {lb.parts.find((p) => p.name === lb.leak)!.planned} blocks planned, {lb.parts.find((p) => p.name === lb.leak)!.done} done.</p>}
      </section>

      {lb.never.length > 0 && <section className="card" aria-label="Never happens">
        <div className="lb-k">Never happens <span>2 weeks</span></div>
        <div className="lb-never">{lb.never.map((n) => (
          <div key={n.recId} className="lb-nv">
            <div><b>{n.title}</b><small>{n.done} of {n.planned}{n.at != null ? ` · ${hm(n.at)}` : ""}</small></div>
            {moving === n.recId ? <form onSubmit={(e) => { e.preventDefault(); const x = /^(\d{1,2}):(\d{2})$/.exec(at); if (x) void act(() => changeHabit(n.recId, { atMin: +x[1] * 60 + +x[2] })); }}>
              <input type="time" value={at} onChange={(e) => setAt(e.target.value)} aria-label={`New time for ${n.title}`} autoFocus />
              <button type="submit" className="hi" disabled={busy}>Move</button>
            </form> : <>
              <button type="button" disabled={busy} onClick={() => { setAt(n.at != null ? hm(n.at) : "16:00"); setMoving(n.recId); }}>Move</button>
              <button type="button" className="hi" disabled={busy} onClick={() => { if (window.confirm(`Stop "${n.title}"? It comes off the plan from today.`)) void act(() => endHabit(n.recId)); }}>Drop</button>
            </>}
          </div>))}</div>
        <p className="lb-sub">A plan full of blocks that never happen makes every day look like a failure. Cut them and the plan starts telling the truth.</p>
      </section>}
    </div>
  );
}
