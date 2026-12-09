/**
 * Plan (PLAN 258; owner, 9 Dec: "i dont really use the healthos calendar and task tracker. i think its too crowded,
 * sometimes feel laggy … add a page before today, that only has the day as a calendar and all the habits, tasks i have
 * lined up. ill do time blocking mostly so the specifics go into the block … keep it simple so i can follow easily and
 * wont give up on it. and so i can focus on one thing at a time").
 *
 * Three things, top to bottom: Now — the one block that's on (or due, or next), its notes and its next step, Done /
 * Break / Focus; Lined up — what has no time yet (habits, no set time, missed), tap one then tap the day to place it;
 * the day — one column of time blocks, tap a block to open it, tap free time to add one there, hold and drag to move.
 * Every write goes to Tempo's tables (lib/tempo-client), so the reads, pushes and Claude see the same day.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as RME, type PointerEvent as RPE } from "react";
import { EditSheet } from "../components/EditSheet";
import { StepsNow, TaskSearch, type Sugg } from "../components/Plan";
import { QuickAdd } from "../components/QuickAdd";
import { TempoHabits } from "../components/TempoHabits";
import { useNow } from "./Today";
import { habitCount, hoursOf, layOut, minAt, nowCard, PX, short, trayOf, type Tray } from "../lib/blocks";
import { addPast, backNow, breakNow, finishNow, startBlock } from "../lib/dayactions";
import { catOf } from "../lib/dayline";
import { colorOf } from "../lib/dial";
import { nextGap, onBreak, timerOf } from "../lib/tasklog";
import { loadDayPlan, loadHabits, tempoMove, tempoNoTime, tempoPlace, tempoPlan, tempoSteps, tempoToDay, useTempoDay, type TempoCat } from "../lib/tempo-client";
import type { Rec, TempoSettings } from "../lib/tempohabits";
import { hm, type TempoItem } from "../lib/tempoday";
import { addDays, localDay } from "../lib/time";

const MIN = 60_000, FOCUS_KEY = "healthos.focus", HOLD = 280, SLOP = 8;
const LENS = [15, 30, 45, 60, 90, 120];
const colOf = (i: { category?: string; title: string }) => colorOf({ cat: i.category ?? "", title: i.title, state: "plan" });
const msg = (e: unknown) => `Didn't save (${e instanceof Error ? e.message : String(e)}).`;
const wrap = (f: () => Promise<unknown>) => async (): Promise<string | null> => { try { await f(); return null; } catch (e) { return msg(e); } };
const dayWord = (d: string, today: string) => d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : d === addDays(today, -1) ? "Yesterday"
  : new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

export function PlanScreen() {
  const now = useNow(30_000);
  const today = localDay(now), nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const t = useTempoDay();
  const on = t.status === "ok" || t.status === "error";
  // #plan/2026-12-10 opens that day (the evening read's "Plan tomorrow")
  const [view, setView] = useState(() => { const m = /^#plan\/(\d{4}-\d{2}-\d{2})$/.exec(typeof location !== "undefined" ? location.hash : ""); return m ? m[1] : today; });
  const isToday = view === today;
  const [got, setGot] = useState<{ day: string; items: TempoItem[] } | null>(null);
  useEffect(() => {
    if (isToday || !on) return;
    let live = true;
    loadDayPlan(view, now).then((x) => { if (live) setGot({ day: view, items: x ?? [] }); }, () => { if (live) setGot({ day: view, items: [] }); });
    return () => { live = false; };
  }, [view, isToday, on, t.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = isToday ? t.items : got?.day === view ? got.items : null;

  // Tempo's categories, habits and day hours, for the sheet's chips and the column's span
  const [cats, setCats] = useState<TempoCat[]>([]), [recs, setRecs] = useState<Rec[]>([]), [cfg, setCfg] = useState<TempoSettings | null>(null);
  const habitsKey = t.items.filter((i) => i.recurrenceId).length;
  useEffect(() => { if (on) loadHabits().then((d) => { setCats(d.cats); setRecs(d.habits); setCfg(d.settings); }, () => undefined); }, [on, habitsKey]);

  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const run = async (f: () => Promise<string | null>) => { setBusy(true); setErr(await f()); setBusy(false); };
  const [editId, setEditId] = useState<string | null>(null);
  const [pick, setPick] = useState<TempoItem | null>(null); // a lined-up chip waiting for a time
  const [adding, setAdding] = useState<number | null>(null); // free time tapped: a new block there
  const [habitsOpen, setHabitsOpen] = useState(false);
  const [focus, setFocus] = useState(() => { try { return localStorage.getItem(FOCUS_KEY); } catch { return null; } });
  const setFocusOn = (id: string | null) => { setFocus(id); try { if (id) localStorage.setItem(FOCUS_KEY, id); else localStorage.removeItem(FOCUS_KEY); } catch { /* private */ } };

  const card = useMemo(() => nowCard(t.items, nowMin), [t.items, nowMin]);
  const tray = useMemo(() => (isToday ? trayOf(t.items, t.waiting ?? [], t.left ?? [], nowMin) : trayOf(items ?? [], [], [], -1)), [isToday, t.items, t.waiting, t.left, nowMin, items]);
  const habits = habitCount(items ?? []);
  const intervals = t.intervals ?? [];
  const all = [...(items ?? []), ...(t.waiting ?? []), ...(t.left ?? [])];
  const editItem = editId ? all.find((i) => i.id === editId) ?? null : null;
  const free = (len: number) => nextGap(t.items, len, Math.max(nowMin, cfg?.dayStartMin ?? 0), 24 * 60) ?? Math.ceil(nowMin / 5) * 5;

  // put a lined-up task at a time on the day shown
  const place = (it: TempoItem, m: number) => void run(wrap(async () => {
    if (isToday) await tempoPlace(it, m);
    else { if (it.day !== view) await tempoToDay(it, view); await tempoMove(it.id, m); }
  }));

  const running = card.k === "running" ? card.item : null;
  if (focus && running) return <Focus item={running} now={now} intervals={intervals} onLeave={() => setFocusOn(null)} onDone={() => { setFocusOn(null); void run(() => finishNow(running)); }} />;
  if (focus && !running) setTimeout(() => setFocusOn(null)); // the block ended elsewhere

  // search for Quick add: what's lined up, the habits, what's done today
  const pool: Sugg[] = (() => {
    const out: Sugg[] = [], seen = new Set<string>();
    const add = (x: Sugg) => { const k = x.title.trim().toLowerCase(); if (k && !seen.has(k)) { seen.add(k); out.push(x); } };
    for (const { item: i, why } of tray) add({ key: i.id, title: i.title, sub: why, dur: i.dur, cat: i.category, color: colOf(i), item: i });
    for (const r of recs.filter((r) => r.active)) add({ key: `h:${r.id}`, title: r.title, sub: "habit", dur: r.durMin, cat: r.category, color: colOf({ category: r.category, title: r.title }) });
    for (const i of t.items.filter((i) => i.state !== "planned")) add({ key: `d:${i.id}`, title: i.title, sub: "earlier today", dur: i.dur, cat: i.category, color: colOf(i) });
    return out;
  })();

  return (
    <div className="bp">
      <header className="bp-head">
        <button type="button" className="bp-arrow" aria-label="Day before" onClick={() => { setPick(null); setView(addDays(view, -1)); }}>‹</button>
        <div className="bp-day"><span>{new Date(`${view}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</span><h1>{dayWord(view, today)}</h1></div>
        <button type="button" className="bp-arrow" aria-label="Day after" onClick={() => { setPick(null); setView(addDays(view, 1)); }}>›</button>
        {!isToday && <button type="button" className="bp-back" onClick={() => setView(today)}>Today</button>}
        {on && <button type="button" className="bp-habits" aria-expanded={habitsOpen} onClick={() => setHabitsOpen(true)}>Habits{habits.all > 0 && <b>{habits.done}/{habits.all}</b>}</button>}
      </header>

      {!on && <p className="bp-empty">{t.status === "loading" ? "Loading your day…" : <>Your plan lives in Tempo's tables — <a href="#settings">bring Tempo over in Settings</a>, once.</>}</p>}
      {err && <p className="bp-err" role="alert">{err} <button type="button" className="linkish" onClick={() => setErr(null)}>OK</button></p>}

      {on && isToday && <NowCard card={card} now={now} nowMin={nowMin} intervals={intervals} busy={busy} run={run} onFocus={setFocusOn} onOpen={setEditId} />}

      {on && isToday && <QuickAdd pool={pool} now={now} today={today} nextFree={free(30)} busy={busy}
        onPlace={(it, m) => void run(wrap(() => (m == null ? tempoNoTime(it) : tempoPlace(it, m))))}
        onAdd={(title, m, l, d, c) => void run(wrap(() => tempoPlan(title, c, m, l, d)))} />}

      {on && tray.length > 0 && <section className="bp-tray" aria-label="Lined up">
        <h2>Lined up <small>{pick ? "now tap a time on the day" : "tap one, then tap a time"}</small></h2>
        <div className="bp-chips">
          {tray.map((x) => <TrayChip key={x.item.id} x={x} on={pick?.id === x.item.id} onTap={() => setPick(pick?.id === x.item.id ? null : x.item)} />)}
        </div>
        {pick && <div className="bp-pick" role="group" aria-label={`Place ${pick.title}`}>
          <span>{pick.title} · {short(pick.dur)}</span>
          {isToday && <button type="button" className="pill-btn pri" disabled={busy} onClick={() => { const it = pick; setPick(null); place(it, free(it.dur)); }}>Next free{` ${hm(free(pick.dur))}`}</button>}
          <button type="button" className="pill-btn" onClick={() => { setEditId(pick.id); setPick(null); }}>Open</button>
          <button type="button" className="pill-btn" aria-label="Cancel" onClick={() => setPick(null)}>✕</button>
        </div>}
      </section>}

      {on && items == null && <p className="bp-empty">Loading…</p>}
      {on && items != null && <Column items={items} isToday={isToday} nowMin={nowMin} cfg={cfg} picking={pick != null}
        onTap={(id) => setEditId(id)}
        onFree={(m) => { if (pick) { const it = pick; setPick(null); place(it, m); } else setAdding(m); }}
        onMove={(id, m) => void run(wrap(() => tempoMove(id, m)))} />}
      {on && items != null && !items.some((i) => i.start != null && i.state !== "skipped") && <p className="bp-empty">Nothing on {isToday ? "today" : "this day"} yet — tap a time to block it.</p>}

      {adding != null && <AddSheet at={adding} past={isToday && adding < nowMin} pool={pool} busy={busy} onClose={() => setAdding(null)}
        onSave={(title, len, it) => {
          const at = adding; setAdding(null);
          if (it && it.state === "planned") return place(it, at);
          if (isToday && at < nowMin) { const d0 = new Date(`${today}T00:00:00`).getTime(); return void run(() => addPast(title, catOf(title), d0 + at * MIN, d0 + Math.min(nowMin, at + len) * MIN)); }
          void run(wrap(() => tempoPlan(title, it?.category ?? catOf(title), at, len, view)));
        }} />}

      {habitsOpen && <div className="es-wrap" role="presentation">
        <button type="button" className="es-back" aria-label="Close habits" onClick={() => setHabitsOpen(false)} />
        <section className="es th-sheet" role="dialog" aria-label="Habits"><div className="es-grab" aria-hidden="true" /><TempoHabits sheet onClose={() => setHabitsOpen(false)} /></section>
      </div>}
      {editItem && <EditSheet item={editItem} items={items ?? t.items} intervals={intervals} now={now} nowMin={isToday ? nowMin : -1} today={today} busy={busy} run={(f) => void run(f)} onClose={() => setEditId(null)}
        cats={cats} habit={editItem.recurrenceId ? recs.find((r) => r.id === editItem.recurrenceId) : undefined} missed={tray.some((x) => x.item.id === editItem.id && x.why === "missed")} />}
    </div>
  );
}

/* ------------------------------------------------------------------ Now */

function NowCard({ card, now, nowMin, intervals, busy, run, onFocus, onOpen }: { card: ReturnType<typeof nowCard>; now: number; nowMin: number; intervals: NonNullable<ReturnType<typeof useTempoDay>["intervals"]>;
  busy: boolean; run: (f: () => Promise<string | null>) => void; onFocus: (id: string) => void; onOpen: (id: string) => void }) {
  if (card.k === "free") return <section className="bp-now" data-k="free"><span className="bp-lab">Now</span><p className="bp-now-free">Nothing else with a time today. Pick something lined up, or tap a time below.</p></section>;
  const it = card.item, c = colOf(it);
  const steps = <StepsNow item={it} onPut={(s) => void run(wrap(() => tempoSteps(it, s)))} />;
  const notes = it.notes?.trim() ? <p className="bp-notes">{it.notes.trim()}</p> : null;
  if (card.k === "running") {
    const timer = timerOf(it, intervals, now, !!it.openEnded), paused = onBreak(it, intervals);
    const left = timer?.left ?? null;
    return (
      <section className="bp-now" data-k="running" style={{ "--c": c } as CSSProperties} aria-label="Now">
        <span className="bp-lab">{paused ? "On a break" : "Now"}</span>
        <button type="button" className="bp-now-title" onClick={() => onOpen(it.id)}>{it.title}</button>
        <div className="bp-now-time">
          <b>{left == null ? `${short(Math.round((now - Date.parse(it.actualStart ?? "")) / MIN) || 0)} in` : left >= 0 ? `${short(left)} left` : `${short(-left)} over`}</b>
          {it.start != null && <small>{hm(it.start)}–{hm(it.start + it.dur)}</small>}
        </div>
        {timer && <div className="bp-bar" aria-hidden="true"><i style={{ width: `${Math.round(timer.pct * 100)}%` }} /></div>}
        {notes}{steps}
        <div className="bp-btns">
          <button type="button" className="pill-btn pri" disabled={busy} onClick={() => run(() => finishNow(it))}>Done</button>
          {paused ? <button type="button" className="pill-btn" disabled={busy} onClick={() => run(() => backNow(it))}>Back to it</button>
            : <button type="button" className="pill-btn" disabled={busy} onClick={() => run(() => breakNow(it, 10))}>Break</button>}
          <button type="button" className="pill-btn" onClick={() => onFocus(it.id)}>Focus</button>
        </div>
      </section>
    );
  }
  const due = card.k === "due";
  return (
    <section className="bp-now" data-k={card.k} style={{ "--c": c } as CSSProperties} aria-label={due ? "Now" : "Next"}>
      <span className="bp-lab">{due ? (card.late > 2 ? `Started ${short(card.late)} ago on the plan` : "Now") : `Next · in ${short(card.inMin)}`}</span>
      <button type="button" className="bp-now-title" onClick={() => onOpen(it.id)}>{it.title}</button>
      <div className="bp-now-time"><small>{hm(it.start!)}–{hm(it.start! + it.dur)} · {short(it.dur)}</small></div>
      {notes}
      {(it.steps?.length ?? 0) > 0 && <p className="bp-steps-n">{it.steps!.length} step{it.steps!.length > 1 ? "s" : ""}: {it.steps!.slice(0, 3).map((s) => s.t).join(" · ")}</p>}
      <div className="bp-btns">
        <button type="button" className="pill-btn pri" disabled={busy} onClick={() => run(() => startBlock(it))}>{due ? "Start" : "Start now"}</button>
        <button type="button" className="pill-btn" onClick={() => onOpen(it.id)}>{due ? "Move or skip" : "Open"}</button>
      </div>
      {due && nowMin > it.start! + it.dur && <small className="bp-hint">Its time is up — start it anyway, or move it.</small>}
    </section>
  );
}

function Focus({ item, now, intervals, onLeave, onDone }: { item: TempoItem; now: number; intervals: NonNullable<ReturnType<typeof useTempoDay>["intervals"]>; onLeave: () => void; onDone: () => void }) {
  const timer = timerOf(item, intervals, now, !!item.openEnded);
  const L = 2 * Math.PI * 96, frac = timer?.pct ?? 0;
  const label = timer ? (timer.left >= 0 ? short(timer.left) : `+${short(-timer.left)}`) : short(Math.round((now - Date.parse(item.actualStart ?? "")) / MIN) || 0);
  return (
    <div className="bp-focus" role="dialog" aria-label="Focus" style={{ "--c": colOf(item) } as CSSProperties}>
      <span className="bp-lab">Focus</span>
      <h1>{item.title}</h1>
      <div className="bp-ring">
        <svg viewBox="0 0 220 220" aria-hidden="true"><circle cx="110" cy="110" r="96" fill="none" stroke="var(--c-card-2)" strokeWidth="8" /><circle cx="110" cy="110" r="96" fill="none" stroke="var(--c)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(L * frac).toFixed(1)} ${L.toFixed(1)}`} transform="rotate(-90 110 110)" /></svg>
        <b>{label}</b><small>{timer ? (timer.left >= 0 ? "left" : "over") : "so far"}</small>
      </div>
      {item.notes?.trim() && <p className="bp-notes">{item.notes.trim()}</p>}
      <StepsNow item={item} onPut={(s) => void tempoSteps(item, s).catch(() => undefined)} />
      <div className="bp-btns"><button type="button" className="pill-btn pri" onClick={onDone}>Done</button><button type="button" className="pill-btn" onClick={onLeave}>Leave focus</button></div>
    </div>
  );
}

/* ------------------------------------------------------------------ Lined up */

const WHY: Record<Tray["why"], string> = { habit: "habit", "no time": "", missed: "missed", earlier: "from before" };
function TrayChip({ x, on, onTap }: { x: Tray; on: boolean; onTap: () => void }) {
  return (
    <button type="button" className="bp-chip" data-why={x.why} aria-pressed={on} style={{ "--c": colOf(x.item) } as CSSProperties} onClick={onTap}>
      <b>{x.item.title}</b><small>{short(x.item.dur)}{WHY[x.why] ? ` · ${WHY[x.why]}` : ""}</small>
    </button>
  );
}

/* ------------------------------------------------------------------ the day */

function Column({ items, isToday, nowMin, cfg, picking, onTap, onFree, onMove }: { items: TempoItem[]; isToday: boolean; nowMin: number; cfg: TempoSettings | null; picking: boolean;
  onTap: (id: string) => void; onFree: (min: number) => void; onMove: (id: string, min: number) => void }) {
  const { from, to } = useMemo(() => hoursOf(items, cfg?.dayStartMin ?? 7 * 60, cfg?.planEndMin ?? 22 * 60, isToday ? nowMin : null), [items, cfg, isToday, nowMin]);
  const laid = useMemo(() => layOut(items, from), [items, from]);
  const grid = useRef<HTMLDivElement>(null), swallow = useRef(false);
  const [drag, setDrag] = useState<{ id: string; dy: number } | null>(null);
  const press = useRef<{ id: string; y0: number; on: boolean; mouse: boolean; t?: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => {
    const el = grid.current; if (!el) return;
    const stop = (e: TouchEvent) => { if (press.current?.on) e.preventDefault(); };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => el.removeEventListener("touchmove", stop);
  }, []);
  // scroll now into view once, so the morning's empty hours don't push the day off screen
  const nowRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (isToday) nowRef.current?.scrollIntoView({ block: "center" }); }, [isToday]);

  const movable = (i: TempoItem) => !picking && i.state === "planned";
  const down = (e: RPE<HTMLButtonElement>, i: TempoItem) => {
    if (!movable(i)) return;
    const mouse = e.pointerType === "mouse"; if (mouse && e.button !== 0) return;
    const p: NonNullable<typeof press.current> = { id: i.id, y0: e.clientY, on: false, mouse };
    const el = e.currentTarget, pid = e.pointerId;
    if (!mouse) p.t = setTimeout(() => { p.on = true; try { el.setPointerCapture(pid); } catch { /* gone */ } navigator.vibrate?.(8); setDrag({ id: i.id, dy: 0 }); }, HOLD);
    press.current = p;
  };
  const move = (e: RPE<HTMLButtonElement>) => {
    const p = press.current; if (!p) return;
    const dy = e.clientY - p.y0;
    if (!p.on) {
      if (p.mouse && Math.abs(dy) > 4) { p.on = true; e.currentTarget.setPointerCapture(e.pointerId); }
      else if (!p.mouse && Math.abs(dy) > SLOP) { clearTimeout(p.t); press.current = null; return; }
      else return;
    }
    setDrag({ id: p.id, dy });
  };
  const up = (e: RPE<HTMLButtonElement>, i: TempoItem) => {
    const p = press.current; press.current = null;
    if (!p) return; clearTimeout(p.t);
    if (!p.on) return;
    swallow.current = true; setDrag(null);
    const at = Math.max(0, Math.round((i.start! + (e.clientY - p.y0) / PX) / 5) * 5);
    if (at !== i.start) onMove(i.id, at);
  };
  const cancel = () => { if (press.current) clearTimeout(press.current.t); press.current = null; setDrag(null); };

  const hours: number[] = []; for (let h = from; h <= to; h += 60) hours.push(h);
  const tapFree = (e: RME<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    onFree(Math.min(to - 5, Math.max(from, minAt(y, from))));
  };
  return (
    <section className="bp-col" aria-label="The day" data-pick={picking || undefined}>
      <div ref={grid} className="bp-grid" style={{ height: (to - from) * PX }} onClick={tapFree}>
        {hours.map((h) => <span key={h} className="bp-hour" style={{ top: (h - from) * PX }} aria-hidden="true">{hm(h)}</span>)}
        {isToday && nowMin >= from && nowMin <= to && <div ref={nowRef} className="bp-nowline" style={{ top: (nowMin - from) * PX }} aria-hidden="true"><b>{hm(nowMin)}</b></div>}
        {laid.map(({ item: i, top, height, lane, lanes }) => {
          const st = i.state === "planned" && isToday && i.start! + Math.max(i.dur, 15) <= nowMin ? "missed" : i.state;
          const dragging = drag?.id === i.id;
          const dyMin = dragging ? Math.round(drag.dy / PX / 5) * 5 : 0;
          return (
            <button key={i.id} type="button" className="bp-b" data-s={st} data-kind={i.kind} data-drag={dragging || undefined} data-short={height < 40 || undefined}
              style={{ top, height, left: `calc(52px + (100% - 56px) * ${lane / lanes})`, width: `calc((100% - 56px) / ${lanes} - 4px)`, "--c": colOf(i),
                ...(dragging ? { transform: `translateY(${dyMin * PX}px)` } : {}) } as CSSProperties}
              aria-label={`${i.title}, ${hm(i.start!)} to ${hm(i.start! + i.dur)}${st === "done" ? ", done" : st === "running" ? ", on now" : st === "missed" ? ", missed" : ""}`}
              onPointerDown={(e) => down(e, i)} onPointerMove={move} onPointerUp={(e) => up(e, i)} onPointerCancel={cancel}
              onContextMenu={(e) => { if (press.current) e.preventDefault(); }}
              onClick={(e) => { e.stopPropagation(); if (swallow.current) { swallow.current = false; return; } onTap(i.id); }}>
              <b>{st === "done" ? "✓ " : ""}{i.title}</b>
              <small>{dragging ? `→ ${hm(i.start! + dyMin)}` : `${hm(i.start!)}–${hm(i.start! + i.dur)}`}{i.notes?.trim() || i.steps?.length ? " · ≡" : ""}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ add at a time */

function AddSheet({ at, past, pool, busy, onSave, onClose }: { at: number; past: boolean; pool: Sugg[]; busy: boolean; onSave: (title: string, len: number, it?: TempoItem) => void; onClose: () => void }) {
  const [q, setQ] = useState(""), [len, setLen] = useState(30);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const save = (title: string, it?: TempoItem) => { if (title.trim()) onSave(title.trim(), it ? it.dur : len, it); };
  return (
    <div className="es-wrap" role="presentation">
      <button type="button" className="es-back" aria-label="Close" onClick={onClose} />
      <section className="es bp-add" role="dialog" aria-label={past ? "What you did" : "New block"}>
        <div className="es-grab" aria-hidden="true" />
        <h2>{past ? `What you did from ${hm(at)}` : `A block at ${hm(at)}`}</h2>
        <TaskSearch pool={pool} value={q} onChange={setQ} autoFocus label={past ? "What you did" : "What the block is"} placeholder={past ? "What did you do?" : "What's the block? (details go inside it)"}
          onPick={(s) => (s.item ? save(s.title, s.item) : (setQ(s.title), setLen(s.dur)))} onEnter={(v) => save(v)} newLabel={(v) => `+ “${v}”`} />
        <div className="es-opts" role="group" aria-label="Length">
          {LENS.map((n) => <button key={n} type="button" aria-pressed={len === n} onClick={() => setLen(n)}>{short(n)}</button>)}
        </div>
        <div className="bp-btns"><button type="button" className="pill-btn pri" disabled={busy || !q.trim()} onClick={() => save(q)}>{past ? "Add" : `Block ${hm(at)}–${hm(at + len)}`}</button><button type="button" className="pill-btn" onClick={onClose}>Cancel</button></div>
      </section>
    </div>
  );
}
