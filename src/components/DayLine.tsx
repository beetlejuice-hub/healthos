/**
 * The Day line (PLAN 263; owner, 25 Dec, picked B: "day line is awesome also u should have a note if im behind like what am
 * i missing, what should i do … and if something is very good subtly mention that too. but these are just subtle small
 * things"). At the top of Today: the day's score, how it stands against your usual and your plan by now, a small note or
 * two, the day drawn as a line, the one thing to do next, what follows, and the last 7 days. DayBar is the same score on
 * every other page; DayTab keeps the number in the tabs, so it's always in sight.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { finishNow, lightenToday, startBlock } from "../lib/dayactions";
import { lighten } from "../lib/planmoves";
import { gainOf, type Gap, type WeekBar } from "../lib/daymark";
import type { DayNote } from "../lib/daynotes";
import { dayShort } from "../lib/daywhy";
import { short } from "../lib/blocks";
import { go, openCard } from "../lib/nav";
import { oneThing, startNext } from "../lib/startnext";
import { act } from "../lib/store";
import { timerOf } from "../lib/tasklog";
import { hm, type TempoItem } from "../lib/tempoday";
import { MainSheet, WhySheet } from "./DaySheets";
import { rereadLook, useDay, type DayView, type Pt } from "./useDayMark";
import "./DayLine.css";

export const gapSay = (g: Gap | null, of: string) => (!g ? null : g.state === "on" ? `on track with ${of}` : `${g.by} ${g.state} ${g.state === "ahead" ? "of " : ""}${of}`);

/** `children` sit between what to do next and the last 7 days. */
export function DayLine({ children }: { children?: ReactNode }) {
  const d = useDay();
  const [why, setWhy] = useState<string | null>(null), [pick, setPick] = useState<"today" | "tomorrow" | null>(null);
  if (!d) return null;
  const off = !!d.facts.off;
  return (
    <section className="dl" aria-label="Your day">
      {off ? <div className="dl-off"><b>Day off</b><p>No score today. Rest counts.</p><button type="button" className="pill-btn" onClick={() => act.markDay(d.day, { off: false })}>Score it after all</button></div>
        : d.waiting ? <div className="dl-top" aria-busy="true"><span className="dl-num wait">–</span><div className="dl-gaps"><b>Reading your day…</b></div></div>
        : <Score d={d} onWhy={() => setWhy(d.day)} />}
      {!off && !d.waiting && <Notes d={d} />}
      {!off && !d.waiting && !d.over && d.facts.sick && <Lighter d={d} />}
      {/* Say it, high up: the quickest way in, on the first screen (PLAN 264) */}
      {children}
      {!off && !d.waiting && <Chart d={d} />}
      {!off && <Focus d={d} onPick={() => setPick("today")} />}
      {!off && <Next d={d} />}
      <Tomorrow d={d} onPick={() => setPick("tomorrow")} />
      <Week d={d} onDay={setWhy} />
      {why && <WhySheet d={d} day={why} onClose={() => setWhy(null)} />}
      {pick && <MainSheet d={d} when={pick} onClose={() => setPick(null)} />}
    </section>
  );
}

/** The number, and quietly what it just gained: a tick on the plan pays at once. */
function Score({ d, onWhy }: { d: DayView; onWhy: () => void }) {
  const score = d.mark?.score ?? 0, last = useRef({ day: d.day, score, source: d.source, status: d.status });
  const [plus, setPlus] = useState(0);
  useEffect(() => {
    const was = last.current;
    last.current = { day: d.day, score, source: d.source, status: d.status };
    // the band or the plan coming in isn't a gain
    if (was.day !== d.day || was.source !== d.source || was.status !== d.status || score <= was.score) return;
    setPlus(score - was.score);
    const t = setTimeout(() => setPlus(0), 3500);
    return () => clearTimeout(t);
  }, [score, d.day, d.source, d.status]);
  const usual = gapSay(d.usualGap, "your usual"), plan = gapSay(d.planGap, "your plan"), sick = !!d.facts.sick;
  const both = d.usualGap?.state === "on" && d.planGap?.state === "on";
  return (
    <button type="button" className="dl-top" onClick={onWhy} aria-label={`Day score ${score} of 100. ${sick ? "Sick day" : [plan, usual].filter(Boolean).join(", ")}. See why`}>
      <span className="dl-num">{score}{plus > 0 && <em aria-hidden="true">+{plus}</em>}</span>
      <span className="dl-gaps">
        <b data-state={d.gap?.state}>{sick ? "Sick day, take it easy" : both ? "on track" : plan ?? usual ?? "so far today"}</b>
        {usual && plan && <span>{both ? "with your plan and your usual" : usual}</span>}
        <small>of 100, see why ›</small>
      </span>
    </button>
  );
}

function doNote(n: DayNote) {
  if (n.act === "food") return go("log", "food");
  if (n.act === "plan") return go("plan");
  if (n.act === "stack") return openCard("stack");
  document.getElementById(n.act === "checkin" ? "feel" : "dl-focus")?.scrollIntoView({ behavior: "smooth", block: "center" });
}
function Notes({ d }: { d: DayView }) {
  if (!d.missing.length && !d.good) return null;
  return (
    <ul className="dl-notes" aria-label="Notes on today">
      {d.missing.map((n) => (
        <li key={n.id}>{n.act ? <button type="button" onClick={() => doNote(n)}>{n.text}, <b>{n.fix}</b></button> : <span>{n.text}, <b>{n.fix}</b></span>}</li>
      ))}
      {d.good && <li className="good"><span>{d.good.text}</span></li>}
    </ul>
  );
}

const BASE = 172, UP = 1.45;
type Spot = { x: number; y: number };
function Chart({ d }: { d: DayView }) {
  // drawn at its real width, so the type stays the same size on a phone and a laptop
  const box = useRef<HTMLDivElement>(null), [W, setW] = useState(322);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const o = new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (w > 0) setW(w); });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const x = (m: number) => ((m - d.wake) / Math.max(1, d.end - d.wake)) * W, y = (v: number) => BASE - v * UP;
  const path = (p: Pt[]) => p.map(([m, v], i) => `${i ? "L" : "M"}${x(m).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  if (!d.mark || d.score.length === 0) return null;
  const line = d.planLine.length ? d.planLine : d.usualLine, what = d.planLine.length ? "your plan" : "your usual";
  const nx = x(d.nowMin), ny = y(d.mark.raw);
  // where the thing in the card below takes it
  const next = focusOf(d), best = d.facts.items.find((i) => i.id === next?.id && !i.free && i.doneAt == null), gain = best ? gainOf(d.facts, best.id, d.nowMin) : 0;
  const left = best ? Math.max(10, best.min - (best.spans ?? []).reduce((a, [f, t]) => a + t - f, 0)) : 0;
  const goal = gain >= 2 && best && d.nowMin + left <= d.end ? { x: Math.min(W - 7, Math.max(nx + 16, x(d.nowMin + left))), y: y(d.mark.raw + gain), score: d.mark.score + gain } : null;
  const label = goal ? `${goal.score} when it's done` : "";
  // the goal's label goes where the usual line isn't: over the ring, beside it, or under it
  const half = label.length * 3.3, mid = goal ? Math.min(W - half, Math.max(half, goal.x)) : 0;
  const spots = goal ? [{ x: mid, y: goal.y - 14 }, { x: goal.x + 13 + half, y: goal.y + 5 }, { x: Math.max(mid, goal.x + half - 6), y: goal.y + 24 }].filter((p) => p.x + half <= W + 1 && p.y < BASE - 4) : [];
  const over = (p: Spot, h: number) => [...line, ...d.score].some(([m, v]) => Math.abs(x(m) - p.x) < h + 4 && y(v) > p.y - 15 && y(v) < p.y + 6);
  const at = spots.find((p) => !over(p, half)) ?? spots[0] ?? null;
  const ey = line.length ? y(line.at(-1)![1]) : 0;
  // the line's own name, clear of the goal and of both lines
  const own = [ey - 10, ey + 20, ey - 28, ey + 34].map((y0) => ({ x: W - 34, y: y0 }));
  const ly2 = (own.find((p) => !over(p, 34) && !(at && at.x + half > W - 76 && Math.abs(p.y - at.y) < 17) && !(goal && goal.x > W - 82 && Math.abs(p.y - 5 - goal.y) < 16)) ?? own[0]).y;
  // no empty sky over a low day
  const top = Math.max(0, Math.floor(Math.min(ny - 14, goal ? goal.y - 32 : 999, at ? at.y - 18 : 999, line.length ? Math.min(ey, ly2) - 16 : 999, 50)));
  return (
    <div className="card dl-chart" ref={box}>
      <svg viewBox={`0 ${top} ${W} ${200 - top}`} role="img" aria-label={`Your day so far: ${d.mark.score} now${d.usual != null ? `, usually ${Math.round(d.usual)} by now` : ""}${d.plan != null ? `, ${Math.round(d.plan)} on your plan` : ""}${goal ? `, ${goal.score} with ${next?.title} done` : ""}`}>
        <path d={`M0 ${BASE}H${W}`} className="ax" />
        <path d={`${path(d.score)} L${nx.toFixed(1)} ${BASE} L${x(d.score[0][0]).toFixed(1)} ${BASE}Z`} className="fill" />
        {line.length > 1 && <path d={path(line)} className="usual" />}
        {goal && <path d={`M${nx.toFixed(1)} ${ny.toFixed(1)} L${goal.x.toFixed(1)} ${goal.y.toFixed(1)}`} className="jump" />}
        <path d={path(d.score)} className="me" />
        {goal && <circle cx={goal.x} cy={goal.y} r="6" className="ring" />}
        <circle cx={nx} cy={ny} r="7" className="dot" />
        {at && <text x={at.x} y={at.y} textAnchor="middle" className="t-me">{label}</text>}
        {line.length > 1 && <text x={W} y={ly2} textAnchor="end">{what}</text>}
        {nx > 52 && <text x="0" y="194">{hm(d.wake)}</text>}
        <text x={Math.min(W - 14, Math.max(14, nx))} y="194" textAnchor="middle" className="t-now">now</text>
        {nx < W - 58 && <text x={W} y="194" textAnchor="end">{hm(d.end)}</text>}
      </svg>
    </div>
  );
}

/** Runs one of the plan's buttons: busy while it saves, its message if it didn't. */
function useRun() {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const run = async (f: () => Promise<string | null>) => { if (busy) return; setBusy(true); setErr(null); try { setErr(await f()); await rereadLook(); } finally { setBusy(false); } };
  return { busy, err, run };
}
/** Sick, and the plan still asks a lot: one tap makes it a small day (PLAN 265). Gone when there's nothing heavy left. */
function Lighter({ d }: { d: DayView }) {
  const { busy, err, run } = useRun(), c = lighten(d.items, { day: d.day, nowMin: d.nowMin, dayStartMin: 0, planEndMin: 1440 }, d.main?.item.id);
  if (!c && !err) return null;
  return (
    <div className="dl-lighter">
      <span>{c ? `${c.put.length} heavier ${c.put.length === 1 ? "thing" : "things"} still on today` : err}</span>
      {c && <button type="button" className="pill-btn" disabled={busy} onClick={() => run(() => lightenToday(d.day))}>Lighten today</button>}
    </div>
  );
}
const focusOf = (d: DayView): TempoItem | null => {
  const c = oneThing(d.items, d.nowMin, d.main?.item.id);
  return c.k === "free" || (d.over && c.k !== "running") ? null : c.item;
};

function Focus({ d, onPick }: { d: DayView; onPick: () => void }) {
  const { busy, err, run } = useRun(), it = focusOf(d);
  if (!d.linked) return d.status === "off"
    ? <div className="card dl-focus" id="dl-focus"><h2>Link your plan</h2><p>The score then counts what you get done.</p><div className="dl-btns"><button type="button" className="dl-go" onClick={() => go("settings")}>Open Settings</button></div></div>
    : d.status === "error" ? <p className="dl-quiet">Your plan didn't load, so the score leaves it out for now.</p> : null;
  if (!it && d.over) return <p className="dl-quiet">That's the day. Sleep is the next thing that counts.</p>;
  if (!it) return (
    <div className="card dl-focus" id="dl-focus"><h2>{d.items.some((i) => i.state === "done") ? "Nothing left on the plan" : "Nothing planned yet"}</h2>
      <p>{d.items.some((i) => i.state === "done") ? "Rest, or add one more." : "One real thing is enough to start."}</p>
      <div className="dl-btns"><button type="button" className="dl-go" onClick={() => go("plan")}>Open Plan</button></div></div>
  );
  const isMain = d.main?.item.id === it.id, on = it.state === "running";
  const due = isMain && d.due != null ? `due ${hm(d.due)}` : "", late = isMain && d.due != null && d.nowMin > d.due;
  const tm = on ? timerOf(it, d.intervals, Date.now(), !!it.openEnded) : null;
  const sub = on ? ["On now", tm ? (tm.left >= 0 ? `${short(tm.left)} left` : `${short(-tm.left)} over`) : "", due]
    : [isMain ? "Main thing" : "Next", short(it.dur), it.start != null && !due ? `${it.start < d.nowMin - 5 ? "was at" : "at"} ${hm(it.start)}` : "", due];
  return (
    <div className="card dl-focus" id="dl-focus" data-on={on || undefined}>
      <h2>{it.title}</h2>
      <p data-late={late || undefined}>{sub.filter(Boolean).join(", ")}</p>
      {tm && <span className="dl-track" aria-hidden="true"><i style={{ width: `${tm.pct * 100}%` }} /></span>}
      <div className="dl-btns">
        {on ? <button type="button" className="dl-go" disabled={busy} onClick={() => run(() => finishNow(it))}>Done</button>
          : <button type="button" className="dl-go" disabled={busy} onClick={() => run(() => startBlock(it))}>Start</button>}
        {isMain && !on ? <button type="button" className="dl-alt" onClick={onPick}>{d.main!.starred ? "Change" : "Pick another"}</button>
          : !d.main ? <button type="button" className="dl-alt" onClick={onPick}>Pick main thing</button>
          : <button type="button" className="dl-alt" onClick={() => go("plan")}>Open Plan</button>}
      </div>
      {isMain && !d.main!.starred && !on && <small>Your longest work block today, until you pick one.</small>}
      {err && <small role="status">{err}</small>}
    </div>
  );
}

/** What follows: by the clock first, then what has no time. Any of them can start now. */
function Next({ d }: { d: DayView }) {
  const { busy, err, run } = useRun(), focus = focusOf(d);
  if (d.over) return null;
  const can = startNext(d.items, d.nowMin).map((p) => p.item).filter((i) => i.id !== focus?.id);
  const timed = can.filter((i) => i.start != null).sort((a, b) => a.start! - b.start!), loose = can.filter((i) => i.start == null);
  // one without a time always gets a place: "or look at no set times and start something"
  const rows = [...timed.slice(0, loose.length ? 2 : 3), ...loose].slice(0, 3), more = can.length - rows.length;
  if (!rows.length) return null;
  return (
    <div className="card dl-next">
      <ul>
        {rows.map((i) => (
          <li key={i.id}>
            <span className="tm">{i.start != null ? hm(i.start) : "any"}</span>
            <button type="button" className="ti" onClick={() => go("plan")} aria-label={`${i.title}, ${short(i.dur)}. Open Plan`}><b>{i.title}</b><small>{short(i.dur)}</small></button>
            <button type="button" className="play" disabled={busy} aria-label={`Start ${i.title} now`} onClick={() => run(() => startBlock(i))}><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5v11l9-5.5z" fill="currentColor" /></svg></button>
          </li>
        ))}
      </ul>
      <a href="#plan">{more > 0 ? `${more} more on your plan ›` : "Open your plan ›"}</a>
      {err && <small role="status">{err}</small>}
    </div>
  );
}

/** From 20:00: tomorrow's one thing, picked the night before. */
function Tomorrow({ d, onPick }: { d: DayView; onPick: () => void }) {
  if (!d.linked || d.nowMin < 20 * 60) return null;
  const t = d.tomorrow, m = t.main?.starred ? t.main.item : null;
  return (
    <div className="card dl-tm">
      <span><b>{m ? m.title : t.items.length ? "Pick tomorrow's main thing" : "Tomorrow is still empty"}</b>
        <small>{m ? `Tomorrow's main thing${t.due != null ? `, due ${hm(t.due)}` : ""}` : t.items.length ? "Wake up knowing what matters." : "Plan it now, follow it tomorrow."}</small></span>
      <button type="button" className="dl-alt" onClick={t.items.length ? onPick : () => go("plan")}>{m ? "Change" : t.items.length ? "Pick" : "Plan it"}</button>
    </div>
  );
}

const dayName = (day: string, today: string) => (day === today ? "Today" : dayShort(day));
const barSay = (b: WeekBar, today: string) => `${dayName(b.day, today)}: ${b.state === "score" ? `${b.score} out of 100` : b.state === "off" ? "day off" : "not opened"}`;
function Week({ d, onDay }: { d: DayView; onDay: (day: string) => void }) {
  return (
    <div className="card dl-week">
      <div className="dl-week-head"><h2>Last 7 days</h2>
        <span><button type="button" className="chip" aria-pressed={!!d.facts.sick} onClick={() => act.markDay(d.day, { sick: !d.facts.sick })}>Sick</button>
          <button type="button" className="chip" aria-pressed={!!d.facts.off} onClick={() => act.markDay(d.day, { off: !d.facts.off })}>Day off</button></span></div>
      <div className="dl-bars">
        {d.bars.map((b) => {
          const st = b.state === "blank" && !d.ready ? "wait" : b.state, today = b.day === d.day;
          return (
            <button type="button" key={b.day} data-state={st} data-today={today || undefined} aria-label={st === "wait" ? `${dayName(b.day, d.day)}: ${d.status === "error" ? "not loaded" : "loading"}` : barSay(b, d.day)} onClick={() => onDay(b.day)}>
              <span className="col">{b.score != null && <b>{b.score}</b>}{st === "off" && <em>off</em>}<i style={b.score != null ? { height: Math.max(4, b.score * 0.78) } : undefined} /></span>
              <small>{dayName(b.day, d.day)}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The same score on every other page, one tap to Today. */
export function DayBar() {
  const d = useDay();
  if (!d) return null;
  if (d.facts.off) return <a className="daybar" href="#today" aria-label="Day off, no score. Open Today"><b>Off</b><span>Day off</span></a>;
  const s = d.waiting ? null : d.mark?.score ?? 0, g = d.gap, line = d.plan ?? d.usual;
  const say = s == null ? "Reading your day…" : d.facts.sick ? "Sick day, take it easy" : gapSay(g, d.planGap ? "your plan" : "your usual") ?? "so far today";
  return (
    <a className="daybar" href="#today" aria-label={s == null ? "Day score, loading. Open Today" : `Day score ${s} of 100, ${say}. Open Today`}>
      <b>{s ?? "–"}</b>
      <span className="db-mid"><span data-state={g?.state}>{say}</span>
        <span className="db-track"><i style={{ width: `${s ?? 0}%` }} />{line != null && s != null && <u style={{ left: `${Math.min(99, line)}%` }} />}</span></span>
      <small>of 100</small>
    </a>
  );
}

/** The number over "Today" in the tabs. */
export function DayTab() {
  const d = useDay();
  if (!d || d.waiting || !d.mark) return <i />;
  return <strong className="daytab" data-state={d.gap?.state} aria-label={`day score ${d.mark.score}`}>{d.mark.score}</strong>;
}
