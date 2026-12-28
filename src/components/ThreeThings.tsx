/**
 * Insights' first screen (PLAN 265, part 3b; owner, 26 Dec, picked on the canvas: "Insights 1"): one thing going well, one to
 * change with the button that changes it, one the app isn't sure of yet, then five short lines that open their page.
 * Numbers in lib/threethings.
 */

import { useEffect, useMemo, useState } from "react";
import { useBand } from "../lib/band-client";
import { isFree } from "../lib/dayfacts";
import type { Report } from "../lib/findings";
import { Evening, Suggest } from "./Follow";
import { Loop } from "./Loop";
import { apply, placeOn, undoOf } from "../lib/planmoves";
import { settleNext } from "../lib/settle";
import { nights } from "../lib/sleep";
import { clearUndo, offerUndo, useStore } from "../lib/store";
import { frameOf, refreshTempo, tempoArrange } from "../lib/tempo-client";
import { hm } from "../lib/tempoday";
import { firstSpot, notSure, thingDays, threeThings, weekRows, workWeek, type RowId, type Thing } from "../lib/threethings";
import { atMinute, dayLabel, localDay } from "../lib/time";
import { trendOf } from "../lib/trends";
import { MainSheet, WhySheet } from "./DaySheets";
import { useMeasures } from "./TrendWall";
import { useEvidence } from "./useEvidence";
import { pastItems, useDay, type DayView } from "./useDayMark";
import "./ThreeThings.css";

const OPENS: Record<RowId, string> = { sleep: "sleep", work: "week", food: "intake", training: "training", mood: "mind" };

export function ThreeThings({ now, report, onOpen }: { now: number; report: Report; onOpen: (sec: string) => void }) {
  const d = useDay();
  // the two weeks behind it land a moment after the app opens; offline they never do, and the rest still has something to say
  const [waited, setWaited] = useState(false);
  useEffect(() => { const t = setTimeout(() => setWaited(true), 5000); return () => clearTimeout(t); }, []);
  if (!d || (!d.ready && !waited)) return <div className="tt" data-sec="three" aria-busy="true"><p className="tt-wait">Reading your last two weeks…</p></div>;
  return <Cards d={d} now={now} report={report} onOpen={onOpen} />;
}

function Cards({ d, now, report, onOpen }: { d: DayView; now: number; report: Report; onOpen: (sec: string) => void }) {
  const band = useBand().data, goalP = useStore((s) => s.goals.p), workouts = useStore((s) => s.workouts), ai = useStore((s) => s.ai);
  const measures = useMeasures(now), ev = useEvidence(), today = localDay(now);
  const [sheet, setSheet] = useState<string | null>(null);

  const protein = useMemo(() => measures.find((m) => m.key === "protein")?.series ?? {}, [measures]);
  const onset = useMemo(() => new Map((band ? nights(band.sleep, band.hr, band.rhr, band.hrv) : []).map((n) => [n.day, n.onset])), [band]);
  const days = useMemo(() => {
    const v = thingDays([...d.before, d.facts], { items: [...(pastItems() ?? []), ...d.items], intervals: d.intervals, onset, protein: new Map(Object.entries(protein)) });
    // the plan never came: a score without it would be a different score
    return d.ready ? v : v.map((x) => ({ ...x, score: null, rest: null }));
  }, [d, onset, protein]);
  const { good, change } = useMemo(() => threeThings(days, goalP), [days, goalP]);
  const third = useMemo(() => notSure(settleNext(ev, ai.settleRest ?? {}, today, ai.experiments.filter((x) => !x.ended).map((x) => x.name)), report.checking), [ev, ai.settleRest, ai.experiments, today, report]);
  const rows = useMemo(() => {
    const trend = (key: string) => { const m = measures.find((x) => x.key === key); return m ? trendOf(m, today, 30) : null; };
    return weekRows({ asleep: trend("asleep"), mood: trend("mood"), work: workWeek(days), protein, goalP, sessions: workouts.filter((w) => w.endedAt != null).map((w) => localDay(w.startedAt)), today });
  }, [measures, days, protein, goalP, workouts, today]);

  return (
    <div className="tt" data-sec="three">
      <div className="tt-cards">
        {good && <Card kind="good" label="Going well" t={good} action={good.day ? <button type="button" onClick={() => setSheet(good.day!)}>See that day</button> : null} />}
        {change && <Card kind="change" label="Change this" t={change} action={<Act id={change.id} d={d} onPick={() => setSheet("main")} />} />}
        {third && <button type="button" className="tt-c tt-tap" data-kind="unsure" onClick={() => onOpen("connections")}>
          <span className="tt-l">Not sure yet</span><strong>{third.title}</strong><span className="tt-t">{third.text}</span>
        </button>}
        {!good && !change && <section className="tt-c" data-kind="early"><span className="tt-l">A few more days</span><h2>Too early to say what helps</h2><p className="tt-t">Follow the plan and check in for three or four days, and this fills in by itself.</p></section>}
      </div>
      <ul className="tt-rows" aria-label="Your week, line by line">
        {rows.map((r) => <li key={r.id}><button type="button" data-row={r.id} onClick={() => onOpen(OPENS[r.id])}>
          <b>{r.name}</b><span data-tone={r.tone}>{r.words}</span><Spark v={r.line} tone={r.tone} /><i aria-hidden="true">›</i>
        </button></li>)}
        <li><button type="button" data-row="all" onClick={() => onOpen("week")}><b className="wide">Everything else</b><span data-tone="none">trends, findings, lab</span><i aria-hidden="true">›</i></button></li>
      </ul>
      <Loop days={days} today={today} />
      {sheet === "main" && !d.tomorrow.items.length ? <Evening d={d} close={()=>setSheet(null)}/> : sheet === "main" ? <MainSheet d={d} when="tomorrow" onClose={() => setSheet(null)} /> : sheet && <WhySheet d={d} day={sheet} onClose={() => setSheet(null)} />}
    </div>
  );
}

function Card({ kind, label, t, action }: { kind: string; label: string; t: Thing; action: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="tt-c" data-kind={kind} data-id={t.id} aria-label={label}>
      <span className="tt-l">{label}</span><h2>{t.title}</h2><p className="tt-t">{t.text}</p>
      {(action || t.why) && <div className="tt-acts">{action}{t.why && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Why</button>}</div>}
      {open && t.why && <Why w={t.why} />}
    </section>
  );
}

/** Schedule the change directly, with Undo. */
function Act({ id, d, onPick }: { id: Thing["id"]; d: DayView; onPick: () => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  if (id === "move" || id === "night" || id === "protein") return <Suggest key={id} id={id} d={d}/>;
  if ((id !== "start" && id !== "main") || !d.linked) return null;
  const m = d.tomorrow.main?.item, items = d.tomorrow.items;
  if (!m) return <button type="button" onClick={onPick}>{items.length ? "Pick tomorrow's main thing" : "Plan tomorrow"}</button>;
  const at = firstSpot(items, m.id);
  if (at == null) {
    // first of the work: a run or breakfast before it is fine. One that's fixed later in the day is only called what it is.
    const first = m.category === "work" && m.start != null && !items.some((i) => i.category === "work" && i.state === "planned" && !i.alongside && !isFree(i) && i.start != null && i.start < m.start!);
    return <span className="tt-done">{m.title} is {first ? "tomorrow's first work" : "tomorrow's main thing"}{m.start != null ? `, ${hm(m.start)}` : ""}.</span>;
  }
  const put = async () => {
    const c = placeOn(items, m, at, frameOf(d.tomorrow.day)); if (!c) return setErr("There's no room for it that early.");
    const back = undoOf(items, c), to = apply(items, c).find((i) => i.id === m.id)?.start ?? at;
    setBusy(true); setErr("");
    offerUndo([], `${m.title} first tomorrow, ${hm(to)}`, undefined, () => { void tempoArrange(back).then(() => refreshTempo()).catch(() => { /* the next read shows how it is */ }); });
    try { await tempoArrange(c); await refreshTempo(); } catch { clearUndo(); setErr("That didn't save. Try again when you're online."); }
    setBusy(false);
  };
  return <><button type="button" disabled={busy} onClick={() => void put()}>Put {m.title.length > 18 ? "it" : m.title} first tomorrow</button>{err && <span className="tt-err" role="alert">{err}</span>}</>;
}

/** The last two weeks behind a card: each day's score, lit when he did it, and both sides' average. */
function Why({ w }: { w: NonNullable<Thing["why"]> }) {
  const c = w.cmp, yes = w.days.filter((x) => x.ok === true).length, no = w.days.filter((x) => x.ok === false).length;
  return (
    <div className="tt-why">
      <div className="tt-bars" role="img" aria-label={`The last ${w.days.length} days: ${yes} ${w.yes}, ${no} ${w.no}`}>
        {w.days.map((x) => <span key={x.day} data-ok={x.ok == null ? "none" : x.ok ? "yes" : "no"} title={`${dayLabel(atMinute(x.day, 720))}${x.score != null ? `, scored ${Math.round(x.score)}` : ""}`}>
          <i style={{ height: `${x.score == null ? 4 : Math.max(6, Math.round(x.score * 0.56))}px` }} /><small>{new Date(`${x.day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "narrow" })}</small>
        </span>)}
      </div>
      <p className="tt-key"><span data-ok="yes">{w.yes}, {yes}</span><span data-ok="no">{w.no}, {no}</span><span>height is the day's score</span></p>
      {c && <p className="tt-t">On weekdays: {c.yes} on average when {w.yes}, {c.no} when {w.no}{w.bare ? ", without the points for the sleep itself" : ""}. {c.holds ? "Too big a gap to be chance alone, but other things can differ on those days too." : c.yes === c.no ? "No difference so far." : "That could still be chance."}</p>}
    </div>
  );
}

function Spark({ v, tone }: { v: number[]; tone: string }) {
  if (v.length < 3) return <svg className="tt-sp" viewBox="0 0 62 24" aria-hidden="true" />;
  const lo = Math.min(...v), hi = Math.max(...v), flat = hi - lo < 1e-9;
  return <svg className="tt-sp" viewBox="0 0 62 24" data-tone={tone} aria-hidden="true"><polyline points={v.map((y, i) => `${(1.5 + (i / (v.length - 1)) * 59).toFixed(1)},${flat ? 12 : (21 - ((y - lo) / (hi - lo)) * 18).toFixed(1)}`).join(" ")} /></svg>;
}
