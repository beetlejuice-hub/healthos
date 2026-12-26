/**
 * Plan (PLAN 258; owner, 9 Dec: "i dont really use the healthos calendar and task tracker. i think its too crowded,
 * sometimes feel laggy … add a page before today, that only has the day as a calendar and all the habits, tasks i have
 * lined up. ill do time blocking mostly so the specifics go into the block … keep it simple so i can follow easily and
 * wont give up on it. and so i can focus on one thing at a time").
 *
 * Three things, top to bottom: Now — the one block that's on (or due, or next), its notes and its next step, Done /
 * Break / Focus; Lined up — what has no time yet (habits, no set time, missed), tap one then tap the day to place it;
 * the day — one column of time blocks, tap a block to open it, tap free time to add one there, hold and drag to move.
 * Moving things around (PLAN 264): every move shows at once, pushes what it lands on, and can be undone (lib/planmoves).
 * Every write goes to Tempo's tables (lib/tempo-client), so the reads, pushes and Claude see the same day.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as RME, type PointerEvent as RPE } from "react";
import { errText } from "../lib/errtext";
import { PickMain } from "../components/DaySheets";
import { DayCopy } from "../components/DayCopy";
import { EditSheet } from "../components/EditSheet";
import { StepsNow, TaskSearch, type Sugg } from "../components/Plan";
import { QuickAdd } from "../components/QuickAdd";
import { TempoHabits } from "../components/TempoHabits";
import { useNow } from "./Today";
import { habitCount, hoursOf, layOut, minAt, PX, short, trayAhead, trayOf, type Tray } from "../lib/blocks";
import { addPast, backNow, breakNow, finishNow, logDoing, startBlock } from "../lib/dayactions";
import { isFree, isScroll, mainOf } from "../lib/dayfacts";
import { catOf } from "../lib/dayline";
import { colorOf } from "../lib/dial";
import { apply, canMove, dropAt, fitRest, isMissed, nudge, placeOn, pushRest, sayPushed, swap, undoOf, type Change, type Day } from "../lib/planmoves";
import { act, clearUndo, offerUndo, useStore } from "../lib/store";
import { oneThing, type OneThing } from "../lib/startnext";
import { isUnplanned, nextGap, onBreak, timerOf } from "../lib/tasklog";
import { loadDayPlan, loadHabits, tempoArrange, tempoNoTime, tempoPlan, tempoSteps, tempoUnplan, useTempoDay, type TempoCat } from "../lib/tempo-client";
import type { Rec, TempoSettings } from "../lib/tempohabits";
import { hm, type TempoItem } from "../lib/tempoday";
import { addDays, localDay } from "../lib/time";

const MIN = 60_000, FOCUS_KEY = "healthos.focus", HOLD = 280, SLOP = 8;
const LENS = [15, 30, 45, 60, 90, 120];
const colOf = (i: { category?: string; title: string }) => colorOf({ cat: i.category ?? "", title: i.title, state: "plan" });
const msg = (e: unknown) => `Didn't save (${errText(e)}).`;
const wrap = (f: () => Promise<unknown>) => async (): Promise<string | null> => { try { await f(); return null; } catch (e) { return msg(e); } };
const dayWord = (d: string, today: string) => d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : d === addDays(today, -1) ? "Yesterday"
  : new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
/** "tomorrow", "Mon 28 Dec": the day inside a sentence. */
const inLine = (w: string) => (/^(Today|Tomorrow|Yesterday)$/.test(w) ? w.toLowerCase() : w);

export function PlanScreen() {
  const now = useNow(30_000);
  const today = localDay(now), nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const t = useTempoDay();
  const on = t.status === "ok" || t.status === "error";
  // #plan/2026-12-10 opens that day (the evening read's "Plan tomorrow")
  const [view, setView] = useState(() => { const m = /^#plan\/(\d{4}-\d{2}-\d{2})$/.exec(typeof location !== "undefined" ? location.hash : ""); return m ? m[1] : today; });
  const isToday = view === today;
  const [got, setGot] = useState<{ day: string; items: TempoItem[] } | null>(null);
  const changed = useRef(0); // a day read before a move doesn't land over it
  useEffect(() => {
    if (isToday || !on) return;
    let live = true; const began = changed.current;
    loadDayPlan(view, now).then((x) => { if (live && changed.current === began) setGot({ day: view, items: x ?? [] }); }, () => { if (live) setGot({ day: view, items: [] }); });
    return () => { live = false; };
  }, [view, isToday, on, t.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = isToday ? t.items : got?.day === view ? got.items : null;

  // Tempo's categories, habits and day hours, for the sheet's chips and the column's span
  const [cats, setCats] = useState<TempoCat[]>([]), [recs, setRecs] = useState<Rec[]>([]), [cfg, setCfg] = useState<TempoSettings | null>(null);
  const habitsKey = t.items.filter((i) => i.recurrenceId).length;
  useEffect(() => { if (on) loadHabits().then((d) => { setCats(d.cats); setRecs(d.habits); setCfg(d.settings); }, () => undefined); }, [on, habitsKey]);

  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const run = async (f: () => Promise<string | null>) => { setBusy(true); const e = await f(); setErr(e); setBusy(false); return e; };
  const [editId, setEditId] = useState<string | null>(null);
  const [pick, setPick] = useState<TempoItem | null>(null); // a lined-up chip waiting for a time
  const [adding, setAdding] = useState<number | null>(null); // free time tapped: a new block there
  const [habitsOpen, setHabitsOpen] = useState(false);
  const [focus, setFocus] = useState(() => { try { return localStorage.getItem(FOCUS_KEY); } catch { return null; } });
  const setFocusOn = (id: string | null) => { setFocus(id); try { if (id) localStorage.setItem(FOCUS_KEY, id); else localStorage.removeItem(FOCUS_KEY); } catch { /* private */ } };

  const tray = useMemo(() => (isToday ? trayOf(t.items, t.waiting ?? [], t.left ?? [], nowMin) : view > today && items ? trayAhead(items, t.items, t.waiting ?? [], t.left ?? [], nowMin) : trayOf(items ?? [], [], [], -1)), [isToday, view, today, t.items, t.waiting, t.left, nowMin, items]);
  const habits = habitCount(items ?? []);
  const intervals = t.intervals ?? [];
  const all = [...(items ?? []), ...t.items, ...(t.waiting ?? []), ...(t.left ?? [])];
  const editItem = editId ? all.find((i) => i.id === editId) ?? null : null;
  const free = (len: number) => nextGap(items ?? [], len, isToday ? Math.max(nowMin, cfg?.dayStartMin ?? 0) : cfg?.dayStartMin ?? 7 * 60, 24 * 60) ?? (isToday ? Math.ceil(nowMin / 5) * 5 : 9 * 60);

  // the day's main thing: starred by him, or the longest work block
  const mark = useStore((s) => s.settings.dayMarks?.[view]), main = useMemo(() => mainOf(items ?? [], mark), [items, mark]), due = main?.starred ? mark?.main?.due : undefined;
  // the one thing to do now, the same as on Today
  const card = useMemo(() => oneThing(t.items, nowMin, isToday ? main?.item.id : null), [t.items, nowMin, isToday, main]);
  const [picking, setPicking] = useState(false);
  const canStar = (i: TempoItem) => i.kind === "task" && !i.alongside && (i.state === "planned" || i.state === "running") && view >= today;

  // every move by hand: on screen at once, written, and offered back
  const frame = useMemo<Day>(() => ({ day: view, nowMin: isToday ? nowMin : null, dayStartMin: cfg?.dayStartMin ?? 7 * 60, planEndMin: cfg?.planEndMin ?? 22 * 60 }), [view, isToday, nowMin, cfg]);
  const doing = (c: Change | null, what: string, extra?: TempoItem, every = false) => {
    if (!c || !items) return;
    const was = items, base = extra && !items.some((i) => i.id === extra.id) ? [...items, extra] : items, next = apply(base, c), back = undoOf(base, c);
    const put = (x: Change, list: TempoItem[]) => { if (!isToday) { changed.current++; setGot({ day: view, items: list }); } return run(wrap(() => tempoArrange(x))); };
    // a deadline that was the block's own end goes along when he moves the block himself
    const m = main?.starred ? main.item : null, to = m && c.put.find((p) => p.id === m.id && p.plan != null), end = m?.start != null ? m.start + m.dur : null, n = m && next.find((i) => i.id === m.id);
    const dueTo = to && mark?.main && due === end && n?.start != null ? Math.min(23 * 60 + 59, n.start + n.dur) : null;
    if (dueTo != null) act.markDay(view, { main: { ...mark!.main!, due: dueTo } });
    const undoMark = () => { if (dueTo != null) act.markDay(view, { main: mark!.main }); };
    const pushed = sayPushed(c, every);
    offerUndo([], pushed ? `${what} · ${pushed}` : what, undefined, () => { undoMark(); void put(back, was); });
    void put(c, next).then((e) => { if (e) { undoMark(); clearUndo(); if (!isToday) setGot({ day: view, items: was }); } });
  };
  // put a lined-up task at a time on the day shown
  const place = (it: TempoItem, m: number) => { const c = placeOn(items ?? [], it, m, frame); doing(c, `${it.title} at ${hm(c?.put[0]?.start ?? m)}`, it); };
  const moveTo = (id: string, m: number) => { const i = items?.find((x) => x.id === id), c = dropAt(items ?? [], id, m, frame); if (i) doing(c, `${i.title} to ${hm(c?.put[0]?.start ?? m)}`); };
  const add = (title: string, cat: string, m: number | null, len: number, day: string) => void run(async () => {
    try {
      const r = await tempoPlan(title, cat, m, len, day), p = r.pushed ? sayPushed({ moved: r.pushed.moved, off: r.pushed.off }) : "";
      offerUndo([], `Added ${title}${m != null ? `, ${day === view ? "" : `${inLine(dayWord(day, today))} `}${hm(m)}` : ""}${p ? ` · ${p}` : ""}`, undefined, () => void run(wrap(() => tempoUnplan(r.id, r.back))));
      return null;
    } catch (e) { return msg(e); }
  });
  const missed = isToday ? t.items.filter((i) => isMissed(i, nowMin) && !i.locked) : [];
  const over = card.k === "running" && card.item.start != null && !card.item.openEnded && nowMin >= card.item.start + card.item.dur;
  const slipped = isToday && (missed.length > 0 || over || (card.k === "due" && card.late >= 5)), later = slipped ? pushRest(t.items, 15, frame) : null;

  const running = card.k === "running" ? card.item : null;
  if (focus && running) return <Focus item={running} now={now} intervals={intervals} onLeave={() => setFocusOn(null)} onDone={() => { setFocusOn(null); void run(() => finishNow(running)); }} />;
  if (focus && !running) setTimeout(() => setFocusOn(null)); // the block ended elsewhere

  // search for Quick add: what's lined up, the habits, what's done today
  const pool: Sugg[] = (() => {
    const out: Sugg[] = [], seen = new Set<string>();
    const add = (x: Sugg) => { const k = x.title.trim().toLowerCase(); if (k && !seen.has(k)) { seen.add(k); out.push(x); } };
    for (const { item: i, why } of tray) add({ key: i.id, title: i.title, sub: why, dur: i.dur, cat: i.category, color: colOf(i), item: i });
    for (const r of recs.filter((r) => r.active)) add({ key: `h:${r.id}`, title: r.title, sub: "habit", dur: r.durMin, cat: r.category, color: colOf({ category: r.category, title: r.title }) });
    for (const i of t.items.filter((i) => i.state !== "planned")) add({ key: `d:${i.id}`, title: i.title, sub: isToday ? "earlier today" : "from today", dur: i.dur, cat: i.category, color: colOf(i) });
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

      {on && isToday && <NowCard card={card} now={now} nowMin={nowMin} intervals={intervals} busy={busy} run={run} mainId={main?.item.id ?? null} onFocus={setFocusOn} onOpen={setEditId} />}

      {on && view >= today && items != null && items.some((i) => canStar(i) && (!isFree(i) || i.id === main?.item.id)) && <button type="button" className="bp-main" data-set={main?.starred || undefined} onClick={() => setPicking(true)}>
        <i aria-hidden="true">{main?.starred ? "★" : "☆"}</i>
        <span>{main?.starred ? <>Main thing: <b>{main.item.title}</b>{due != null && main.item.state !== "done" ? `, by ${hm(due)}` : main.item.state === "done" ? ", done" : ""}</> : `Pick ${isToday ? "today's" : view === addDays(today, 1) ? "tomorrow's" : "the day's"} main thing`}</span>
        <small>{main?.starred ? "Change" : ""}</small>
      </button>}

      {slipped && (later || missed.length > 0) && <section className="bp-late" aria-label="Running late">
        <span>Running late?</span>
        {later && [15, 30].map((n) => <button key={n} type="button" className="pill-btn" aria-label={`Everything after this ${n} min later`} onClick={() => doing(pushRest(t.items, n, frame), `The rest ${n} min later`)}>+{n} min</button>)}
        {missed.length > 0 && <button type="button" className="pill-btn" onClick={() => { const c = fitRest(t.items, frame, main?.item.id); doing(c, c?.moved.length ? "Back on the day" : "Nothing fits today", undefined, true); }}>{missed.length === 1 ? `Fit ${missed[0].title} in` : `Fit the ${missed.length} missed in`}</button>}
      </section>}

      {on && view >= today && items != null && <QuickAdd key={view} pool={pool} now={now} today={today} view={view} nextFree={free} busy={busy}
        onPlace={(it, m) => (m == null ? void run(wrap(() => tempoNoTime(it))) : place(it, m))}
        onAdd={(title, m, l, d, c) => add(title, c, m, l, d)}
        onStart={(title, c, l) => void run(() => logDoing(title, c, [...t.items, ...(t.waiting ?? []), ...(t.left ?? [])], l))} />}

      {on && items != null && view >= today && <DayCopy key={`copy ${view}`} view={view} today={today} nowMin={nowMin} todays={t.items} there={items} dayEnd={cfg?.planEndMin ?? 22 * 60} run={run}
        landed={() => { if (!isToday) changed.current++; }} reload={() => (isToday ? Promise.resolve() : loadDayPlan(view, now).then((x) => setGot({ day: view, items: x ?? [] })))} />}

      {on && tray.length > 0 && <section className="bp-tray" aria-label="Lined up">
        <h2>Lined up <small>{pick ? "now tap a time on the day" : "tap one, then tap a time"}</small></h2>
        <div className="bp-chips">
          {tray.map((x) => <TrayChip key={x.item.id} x={x} on={pick?.id === x.item.id} onTap={() => setPick(pick?.id === x.item.id ? null : x.item)} />)}
        </div>
        {pick && <div className="bp-pick" role="group" aria-label={`Place ${pick.title}`}>
          <span>{pick.title} · {short(pick.dur)}</span>
          {view >= today && <button type="button" className="pill-btn pri" onClick={() => { const it = pick; setPick(null); place(it, free(it.dur)); }}>Next free{` ${hm(free(pick.dur))}`}</button>}
          <button type="button" className="pill-btn" onClick={() => { setEditId(pick.id); setPick(null); }}>Open</button>
          <button type="button" className="pill-btn" aria-label="Cancel" onClick={() => setPick(null)}>✕</button>
        </div>}
      </section>}

      {on && items == null && <p className="bp-empty">Loading…</p>}
      {on && items != null && <Column items={items} isToday={isToday} nowMin={nowMin} cfg={cfg} picking={pick != null} frame={frame} star={main?.starred ? main.item.id : null}
        onTap={(id) => setEditId(id)}
        onFree={(m) => { if (pick) { const it = pick; setPick(null); place(it, m); } else setAdding(m); }}
        onMove={moveTo} />}
      {on && items != null && !items.some((i) => i.start != null && i.state !== "skipped") && <p className="bp-empty">Nothing on {isToday ? "today" : "this day"} yet — tap a time to block it.</p>}

      {adding != null && <AddSheet at={adding} past={isToday && adding < nowMin} day={isToday ? null : inLine(dayWord(view, today))} pool={pool} busy={busy} onClose={() => setAdding(null)}
        onSave={(title, len, it) => {
          const at = adding; setAdding(null);
          if (it && it.state === "planned") return place(it, at);
          if (isToday && at < nowMin) { const d0 = new Date(`${today}T00:00:00`).getTime(); return void run(() => addPast(title, catOf(title), d0 + at * MIN, d0 + Math.min(nowMin, at + len) * MIN)); }
          add(title, it?.category ?? catOf(title), at, len, view);
        }} />}

      {habitsOpen && <div className="es-wrap" role="presentation">
        <button type="button" className="es-back" aria-label="Close habits" onClick={() => setHabitsOpen(false)} />
        <section className="es th-sheet" role="dialog" aria-label="Habits"><div className="es-grab" aria-hidden="true" /><TempoHabits sheet onClose={() => setHabitsOpen(false)} /></section>
      </div>}
      {editItem && <EditSheet item={editItem} items={items ?? t.items} intervals={intervals} now={now} nowMin={isToday ? nowMin : -1} today={today} busy={busy} run={(f) => void run(f)} onClose={() => setEditId(null)}
        cats={cats} habit={editItem.recurrenceId ? recs.find((r) => r.id === editItem.recurrenceId) : undefined} missed={tray.some((x) => x.item.id === editItem.id && x.why === "missed")}
        moves={{
          can: (n) => nudge(items ?? [], editItem.id, n, frame) != null,
          by: (n) => { const c = nudge(items ?? [], editItem.id, n, frame); doing(c, `${editItem.title} to ${hm(c?.put[0]?.start ?? 0)}`); },
          with: (items ?? []).filter((i) => i.id !== editItem.id && canMove(editItem) && canMove(i) && !i.alongside && i.start != null && !isMissed(i, frame.nowMin)).sort((a, b) => a.start! - b.start!),
          swap: (id) => { const o = items?.find((i) => i.id === id), c = swap(items ?? [], editItem.id, id, frame); if (o) doing(c && { ...c, moved: [], off: c.off }, `Swapped ${editItem.title} and ${o.title}`); },
          starred: !!main?.starred && main.item.id === editItem.id,
          star: canStar(editItem) && (items ?? []).some((i) => i.id === editItem.id) ? () => act.markDay(view, { main: main?.starred && main.item.id === editItem.id ? undefined
            : { id: editItem.id, title: editItem.title, ...(editItem.start != null ? { due: Math.min(23 * 60 + 59, editItem.start + editItem.dur) } : {}) } }) : null,
        }} />}
      {picking && <PickMain day={view} word={isToday ? "Today's" : view === addDays(today, 1) ? "Tomorrow's" : "The day's"} now={{ items: items ?? [], main, due: due ?? null }} onClose={() => setPicking(false)} />}
    </div>
  );
}

/* ------------------------------------------------------------------ Now */

function NowCard({ card, now, nowMin, intervals, busy, run, mainId, onFocus, onOpen }: { mainId: string | null; card: OneThing; now: number; nowMin: number; intervals: NonNullable<ReturnType<typeof useTempoDay>["intervals"]>;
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
  const due = card.k === "due", isMain = it.id === mainId;
  return (
    <section className="bp-now" data-k={card.k} style={{ "--c": c } as CSSProperties} aria-label={due ? "Now" : "Next"}>
      <span className="bp-lab">{due ? (card.late > 2 ? `Not started · was ${hm(it.start!)}` : "Now") : card.k === "open" ? (isMain ? "Main thing · good time for it" : "Whenever you want") : `Next · in ${short(card.inMin)}`}</span>
      <button type="button" className="bp-now-title" onClick={() => onOpen(it.id)}>{it.title}</button>
      <div className="bp-now-time"><small>{it.start == null ? short(it.dur) : card.k === "open" ? `${short(it.dur)}, was at ${hm(it.start)}` : `${hm(it.start)}–${hm(it.start + it.dur)} · ${short(it.dur)}`}</small></div>
      {notes}
      {(it.steps?.length ?? 0) > 0 && <p className="bp-steps-n">{it.steps!.length} step{it.steps!.length > 1 ? "s" : ""}: {it.steps!.slice(0, 3).map((s) => s.t).join(" · ")}</p>}
      <div className="bp-btns">
        <button type="button" className="pill-btn pri" disabled={busy} onClick={() => run(() => startBlock(it))}>{card.k === "next" ? "Start now" : "Start"}</button>
        <button type="button" className="pill-btn" onClick={() => onOpen(it.id)}>{card.k === "next" ? "Open" : "Move or skip"}</button>
      </div>
      {due && nowMin > it.start! + it.dur && <small className="bp-hint">Its time went by. Starting now still counts.</small>}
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

const WHY: Record<Tray["why"], string> = { habit: "habit", "no time": "", missed: "not started", earlier: "from before", today: "from today" };
function TrayChip({ x, on, onTap }: { x: Tray; on: boolean; onTap: () => void }) {
  return (
    <button type="button" className="bp-chip" data-why={x.why} aria-pressed={on} style={{ "--c": colOf(x.item) } as CSSProperties} onClick={onTap}>
      <b>{x.item.title}</b><small>{short(x.item.dur)}{WHY[x.why] ? ` · ${WHY[x.why]}` : ""}</small>
    </button>
  );
}

/* ------------------------------------------------------------------ the day */

const EDGE = 96; // px from the screen's top or bottom where a held block scrolls the page
function Column({ items, isToday, nowMin, cfg, picking, frame, star, onTap, onFree, onMove }: { items: TempoItem[]; isToday: boolean; nowMin: number; cfg: TempoSettings | null; picking: boolean; frame: Day; star: string | null;
  onTap: (id: string) => void; onFree: (min: number) => void; onMove: (id: string, min: number) => void }) {
  const { from, to } = useMemo(() => hoursOf(items, cfg?.dayStartMin ?? 7 * 60, cfg?.planEndMin ?? 22 * 60, isToday ? nowMin : null), [items, cfg, isToday, nowMin]);
  const [drag, setDrag] = useState<{ id: string; at: number } | null>(null);
  // while one is held, the day is drawn as it would be if he let go here: the held one where it would land, the rest pushed
  const moved = useMemo(() => (drag ? dropAt(items, drag.id, drag.at, frame) : null), [drag, items, frame]);
  const laid = useMemo(() => {
    const now = layOut(items, from); if (!moved) return now;
    const then = new Map(layOut(apply(items, moved), from).map((l) => [l.item.id, l])); // in the same order: a held button that changes place in the page lets go
    return now.flatMap((l) => then.get(l.item.id) ?? []);
  }, [items, from, moved]);
  const grid = useRef<HTMLDivElement>(null), swallow = useRef(false);
  type Press = { id: string; y0: number; y: number; /** from the block's top to the finger */ grab: number; dur: number; at: number; on: boolean; mouse: boolean; t?: ReturnType<typeof setTimeout>; raf?: number };
  const press = useRef<Press | null>(null);
  useEffect(() => {
    const el = grid.current; if (!el) return;
    const stop = (e: TouchEvent) => { if (press.current?.on) e.preventDefault(); };
    el.addEventListener("touchmove", stop, { passive: false });
    return () => { el.removeEventListener("touchmove", stop); const p = press.current; if (p) { clearTimeout(p.t); if (p.raf) cancelAnimationFrame(p.raf); } };
  }, []);

  const movable = (i: TempoItem) => !picking && i.state === "planned" && !i.locked;
  /** The minute under the held block's top, wherever the page has scrolled to. */
  const follow = (p: Press) => {
    const top = grid.current?.getBoundingClientRect().top; if (top == null) return;
    const at = Math.min(24 * 60 - Math.max(5, p.dur), Math.max(0, minAt(p.y - p.grab - top, from)));
    if (at !== p.at) { p.at = at; setDrag({ id: p.id, at }); }
  };
  const scroll = () => {
    const p = press.current; if (!p?.on) return;
    const up = EDGE - p.y, dn = p.y - (innerHeight - EDGE), by = up > 0 ? -up : dn > 0 ? dn : 0;
    if (by) { window.scrollBy(0, Math.sign(by) * Math.min(12, 2 + Math.abs(by) / 6)); follow(p); }
    p.raf = requestAnimationFrame(scroll);
  };
  const lift = (p: Press) => { p.on = true; setDrag({ id: p.id, at: p.at }); p.raf = requestAnimationFrame(scroll); };
  const down = (e: RPE<HTMLButtonElement>, i: TempoItem) => {
    swallow.current = false;
    if (!movable(i)) return;
    const mouse = e.pointerType === "mouse"; if (mouse && e.button !== 0) return;
    const el = e.currentTarget, pid = e.pointerId;
    const p: Press = { id: i.id, y0: e.clientY, y: e.clientY, grab: e.clientY - el.getBoundingClientRect().top, dur: i.dur, at: i.start!, on: false, mouse };
    if (!mouse) p.t = setTimeout(() => { try { el.setPointerCapture(pid); } catch { /* gone */ } navigator.vibrate?.(8); lift(p); }, HOLD);
    // a mouse is held onto from the press: a quick first move is already over the block next door, and that one would be moved
    if (mouse) try { el.setPointerCapture(pid); } catch { /* gone */ }
    press.current = p;
  };
  const move = (e: RPE<HTMLButtonElement>) => {
    const p = press.current; if (!p) return;
    const dy = e.clientY - p.y0; p.y = e.clientY;
    if (!p.on) {
      if (p.mouse && Math.abs(dy) > 4) lift(p);
      else if (!p.mouse && Math.abs(dy) > SLOP) { clearTimeout(p.t); press.current = null; return; }
      else return;
    }
    follow(p);
  };
  const end = () => { const p = press.current; press.current = null; if (p) { clearTimeout(p.t); if (p.raf) cancelAnimationFrame(p.raf); } setDrag(null); return p; };
  const up = () => { const p = end(); if (!p?.on) return; swallow.current = true; if (p.at !== items.find((x) => x.id === p.id)?.start) onMove(p.id, p.at); };
  const cancel = () => void end();

  const hours: number[] = []; for (let h = from; h <= to; h += 60) hours.push(h);
  const tapFree = (e: RME<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    onFree(Math.min(to - 5, Math.max(from, minAt(y, from))));
  };
  return (
    <section className="bp-col" aria-label="The day" data-pick={picking || undefined} data-moving={drag ? true : undefined}>
      <div ref={grid} className="bp-grid" style={{ height: (to - from) * PX }} onClick={tapFree}>
        {hours.map((h) => <span key={h} className="bp-hour" style={{ top: (h - from) * PX }} aria-hidden="true">{hm(h)}</span>)}
        {isToday && nowMin >= from && nowMin <= to && <div className="bp-nowline" style={{ top: (nowMin - from) * PX }} aria-hidden="true"><b>{hm(nowMin)}</b></div>}
        {laid.map(({ item: i, top, height, lane, lanes }) => {
          const st = i.state === "planned" && isToday && i.start! + Math.max(i.dur, 15) <= nowMin ? "missed" : i.state;
          const dragging = drag?.id === i.id;
          return (
            <button key={i.id} type="button" className="bp-b" data-s={st} data-kind={i.kind} data-drag={dragging || undefined} data-short={height < 40 || undefined}
              style={{ top, height, left: `calc(52px + (100% - 56px) * ${lane / lanes})`, width: `calc((100% - 56px) / ${lanes} - 4px)`, "--c": colOf(i) } as CSSProperties}
              aria-label={`${i.title}, ${hm(i.start!)} to ${hm(i.start! + i.dur)}${st === "done" ? ", done" : st === "running" ? ", on now" : st === "missed" ? ", not started" : ""}${star === i.id ? ", main thing" : ""}`}
              onPointerDown={(e) => down(e, i)} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
              onContextMenu={(e) => { if (press.current) e.preventDefault(); }}
              onClick={(e) => { e.stopPropagation(); if (swallow.current) { swallow.current = false; return; } onTap(i.id); }}>
              <b>{st === "done" && !(isScroll(i) && isUnplanned(i)) ? "✓ " : ""}{star === i.id ? <i className="bp-star" aria-hidden="true">★</i> : null}{i.title}</b>
              <small>{`${dragging ? "→ " : ""}${hm(i.start!)}–${hm(i.start! + i.dur)}`}{i.notes?.trim() || i.steps?.length ? " · ≡" : ""}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ add at a time */

function AddSheet({ at, past, day, pool, busy, onSave, onClose }: { at: number; past: boolean; /** "tomorrow", when it isn't today */ day: string | null; pool: Sugg[]; busy: boolean; onSave: (title: string, len: number, it?: TempoItem) => void; onClose: () => void }) {
  const [q, setQ] = useState(""), [len, setLen] = useState(30);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [onClose]);
  const save = (title: string, it?: TempoItem) => { if (title.trim()) onSave(title.trim(), it ? it.dur : len, it); };
  return (
    <div className="es-wrap" role="presentation">
      <button type="button" className="es-back" aria-label="Close" onClick={onClose} />
      <section className="es bp-add" role="dialog" aria-label={past ? "What you did" : "New block"}>
        <div className="es-grab" aria-hidden="true" />
        <h2>{past ? `What you did from ${hm(at)}` : `A block ${day ? `${day} ` : ""}at ${hm(at)}`}</h2>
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
