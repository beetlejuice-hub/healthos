/**
 * Plan (PLAN 258, 265; owner, 9 Dec: "add a page before today, that only has the day as a calendar … keep it simple so i can
 * follow easily and wont give up on it. and so i can focus on one thing at a time"; 26 Dec, picked "A, one screen").
 *
 * The whole day on one screen, open at now. Only the hours scroll. Under them one panel that says one thing at a time:
 * what's now or next and Start; the block he tapped and its few buttons; what waits for a time; or, on an empty day ahead,
 * the usual day to take or leave. On the laptop the same panel stands on the left and the hours show the week.
 * Every move shows at once, pushes what it lands on, and can be undone (lib/planmoves). Every write goes to Tempo's tables
 * (lib/tempo-client), so the reads, pushes and Claude see the same day.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPE } from "react";
import { errText } from "../lib/errtext";
import { PickMain, WhySheet } from "../components/DaySheets";
import { EditSheet } from "../components/EditSheet";
import type { Sugg } from "../components/Plan";
import { DRAFT, PlanGrid, colOf, type GridDay, type GridHand } from "../components/PlanGrid";
import { DayStrip, ScorePill, dayNum, underDay, wkday, type Under } from "../components/PlanHead";
import { BlockPanel, DraftPanel, NowPanel, Waiting, type Btn } from "../components/PlanPanel";
import { AddSheet, Focus } from "../components/PlanSheets";
import { PlanStart } from "../components/PlanStart";
import { doPlan } from "../lib/dosay";
import { QuickAdd } from "../components/QuickAdd";
import { TempoHabits } from "../components/TempoHabits";
import { useDay } from "../components/useDayMark";
import { useDraft, usualFor } from "../components/useDraft";
import { useNow } from "./Today";
import { earlierOf, habitCount, hoursOf, openAt, plannedOn, PX, short, trayAhead, trayOf, weekOf } from "../lib/blocks";
import { addPast, backNow, breakNow, finishNow, startBlock } from "../lib/dayactions";
import { isFree, mainOf } from "../lib/dayfacts";
import { catOf } from "../lib/dayline";
import { placeCopies } from "../lib/daycopy";
import { weekBars } from "../lib/daymark";
import { apply, canMove, dropAt, fitIn, fitRest, isMissed, nudge, placeOn, pushRest, sayPushed, swap, undoOf, type Change, type Day } from "../lib/planmoves";
import { act, clearUndo, offerUndo, useStore } from "../lib/store";
import { oneThing } from "../lib/startnext";
import { nextGap, onBreak } from "../lib/tasklog";
import { loadDayPlan, loadHabits, loadSpan, tempoArrange, tempoDeleteMany, tempoDone, tempoExtend, tempoNoTime, tempoPlan, tempoPlanMany, tempoUnplan, useTempoDay, type TempoCat } from "../lib/tempo-client";
import type { Rec, TempoSettings } from "../lib/tempohabits";
import { hm, type TempoItem } from "../lib/tempoday";
import { addDays, localDay } from "../lib/time";
import "../components/PlanDay.css";

const MIN = 60_000, FOCUS_KEY = "healthos.focus", MODE_KEY = "healthos.planmode", LAST = 23 * 60 + 59;
const msg = (e: unknown) => `Didn't save (${errText(e)}).`;
const wrap = (f: () => Promise<unknown>) => async (): Promise<string | null> => { try { await f(); return null; } catch (e) { return msg(e); } };
const dayWord = (d: string, today: string) => d === today ? "Today" : d === addDays(today, 1) ? "Tomorrow" : d === addDays(today, -1) ? "Yesterday"
  : new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
/** "tomorrow", "Mon 28 Dec": the day inside a sentence. */
const inLine = (w: string) => (/^(Today|Tomorrow|Yesterday)$/.test(w) ? w.toLowerCase() : w);
const hashDay = () => /^#plan\/(\d{4}-\d{2}-\d{2})$/.exec(typeof location !== "undefined" ? location.hash : "")?.[1] ?? null;
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const keep = (k: string, v: string | null) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private */ } };
const WIDE = "(min-width: 900px)";
function useWide() {
  const [wide, set] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => { const q = matchMedia(WIDE), f = () => set(q.matches); q.addEventListener("change", f); return () => q.removeEventListener("change", f); }, []);
  return wide;
}
type Span = Record<string, TempoItem[]>;
const PlusIcon = () => <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path d="M11 3v16M3 11h16" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>;

export function PlanScreen() {
  const now = useNow(30_000), today = localDay(now), nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const t = useTempoDay(), d = useDay(), wide = useWide();
  const on = t.status === "ok" || t.status === "error";
  // #plan/2026-12-10 opens that day (the evening read's "Plan tomorrow")
  const [view, setView] = useState(() => hashDay() ?? today);
  const [mode, setMode] = useState<"day" | "week">(() => (hashDay() || read(MODE_KEY) === "day" ? "day" : "week"));
  const week = wide && mode === "week", days = useMemo(() => (week ? weekOf(view) : [view]), [week, view]);
  const isToday = view === today, vd = week && days.includes(today) ? today : view; // the day the panel is about

  // ---- the days on screen: today is live; the others are read when they're looked at
  const [span, setSpan] = useState<Span>({});
  const changed = useRef(0); // a day read before a move doesn't land over it
  const [err, setErr] = useState<string | null>(null);
  const listOf = (day: string): TempoItem[] | null => (day === today ? t.items : span[day] ?? null);
  const weekKey = days.join();
  const readDay = async (day: string) => { const x = await loadDayPlan(day, now); setSpan((s) => ({ ...s, [day]: x ?? [] })); };
  useEffect(() => {
    if (!on || (!week && view === today)) return;
    let live = true; const began = changed.current, ds = weekKey.split(",");
    const land = (m: Span) => { if (live && changed.current === began) setSpan((s) => ({ ...s, ...m })); };
    (week ? loadSpan(ds[0], ds[6]).then((x) => land(Object.fromEntries(ds.filter((day) => day !== today).map((day) => [day, (x ?? []).filter((i) => i.day === day)]))))
      : loadDayPlan(view, now).then((x) => land({ [view]: x ?? [] })))
      .catch((e) => { if (live) setErr(`Couldn't read ${week ? "that week" : "that day"} (${errText(e)}).`); });
    return () => { live = false; };
  }, [weekKey, week, today, on, t.at]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tempo's categories, habits and day hours, for the sheet's chips and the hours shown
  const [cats, setCats] = useState<TempoCat[]>([]), [recs, setRecs] = useState<Rec[]>([]), [cfg, setCfg] = useState<TempoSettings | null>(null);
  const habitsKey = t.items.filter((i) => i.recurrenceId).length;
  useEffect(() => { if (on) loadHabits().then((x) => { setCats(x.cats); setRecs(x.habits); setCfg(x.settings); }, () => undefined); }, [on, habitsKey]);
  const dayStart = cfg?.dayStartMin ?? 7 * 60, dayEnd = cfg?.planEndMin ?? 22 * 60;

  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<string | null>) => { setBusy(true); const e = await f(); setErr(e); setBusy(false); return e; };
  const [sel, setSel] = useState<{ id: string; day: string } | null>(null);
  const [edit, setEdit] = useState<{ id: string; day: string } | null>(null);
  const [pick, setPick] = useState<TempoItem | null>(null); // a waiting one, about to get a time
  const [waitOpen, setWaitOpen] = useState(false);
  const [adding, setAdding] = useState<{ min: number; day: string } | null>(null); // free time tapped: a new block there
  const [sheet, setSheet] = useState<"habits" | "main" | "why" | "add" | null>(null);
  const [focus, setFocus] = useState(() => read(FOCUS_KEY));
  const setFocusOn = (id: string | null) => { setFocus(id); keep(FOCUS_KEY, id); };
  const [wake, setWake] = useState(0);
  const calm = () => { setSel(null); setPick(null); setWaitOpen(false); };
  const show = (day: string) => { calm(); setView(day); };
  const pickMode = (m: "day" | "week") => { calm(); setMode(m); keep(MODE_KEY, m); };

  // left open past midnight: the page goes on to the new day
  const was = useRef(today);
  useEffect(() => { if (was.current !== today) { if (view === was.current) setView(today); was.current = today; } }, [today]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const f = () => { const h = hashDay(); if (h) { calm(); setView(h); setMode("day"); } }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // back to the app: the hours are at now again
  useEffect(() => { const f = () => { if (document.visibilityState === "visible") setWake((k) => k + 1); }; document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []);

  const items = listOf(vd), intervals = t.intervals ?? [];
  const tray = useMemo(() => (vd === today ? trayOf(t.items, t.waiting ?? [], t.left ?? [], nowMin) : vd > today && items ? trayAhead(items, t.items, t.waiting ?? [], t.left ?? [], nowMin) : []), [vd, today, t.items, t.waiting, t.left, nowMin, items]);
  const habits = habitCount(items ?? []);
  const frameOf = (day: string): Day => ({ day, nowMin: day === today ? nowMin : null, dayStartMin: dayStart, planEndMin: dayEnd });
  const free = (day: string, len: number) => nextGap(listOf(day) ?? [], len, day === today ? Math.max(nowMin, dayStart) : dayStart, 24 * 60) ?? (day === today ? Math.ceil(nowMin / 5) * 5 : 9 * 60);

  // the day's main thing: starred by him, or the longest work block
  const marks = useStore((s) => s.settings.dayMarks);
  const mainOn = (day: string) => mainOf(listOf(day) ?? [], marks?.[day]), dueOn = (day: string) => (mainOn(day)?.starred ? marks?.[day]?.main?.due : undefined);
  const main = mainOn(vd), due = dueOn(vd);
  // the one thing to do now, the same as on Today
  const card = oneThing(t.items, nowMin, mainOn(today)?.item.id ?? null);
  const canStar = (i: TempoItem, day: string) => i.kind === "task" && !i.alongside && (i.state === "planned" || i.state === "running") && day >= today;
  const isStar = (i: TempoItem, day: string) => { const m = mainOn(day); return !!m?.starred && m.item.id === i.id; };
  const star = (i: TempoItem, day: string) => act.markDay(day, { main: isStar(i, day) ? undefined : { id: i.id, title: i.title, ...(i.start != null ? { due: Math.min(LAST, i.start + i.dur) } : {}) } });

  // ---- every move by hand: on screen at once, written, and offered back
  /** The days read here, with these blocks as they are now: changed in place, gone from the day they left, on the one they went to. */
  const settle = (day: string, list: TempoItem[], c: Change) => {
    changed.current++;
    const now = new Map(c.put.flatMap((p) => { const i = list.find((x) => x.id === p.id); return i ? [[i.id, { ...i, day: p.day !== undefined ? p.day ?? undefined : i.day ?? day }] as const] : []; }));
    setSpan((s) => Object.fromEntries(Object.entries(s).map(([k, l]) => {
      const here = new Set(l.map((i) => i.id));
      return [k, [...l.flatMap((i) => { const n = now.get(i.id); return !n ? [i] : n.day === k ? [n] : []; }), ...[...now.values()].filter((n) => n.day === k && !here.has(n.id))]];
    })));
  };
  const doing = (day: string, c: Change | null, what: string, extra?: TempoItem, every = false) => {
    const list = listOf(day);
    if (!c || !list) return;
    const base = extra && !list.some((i) => i.id === extra.id) ? [...list, extra] : list, next = apply(base, c), back = undoOf(base, c);
    // a deadline that was the block's own end goes along when he moves the block himself
    const mk = marks?.[day], mt = mainOn(day), m = mt?.starred ? mt.item : null, to = m && c.put.find((p) => p.id === m.id && p.plan != null), end = m?.start != null ? m.start + m.dur : null, n = m && next.find((i) => i.id === m.id);
    const dueTo = to && mk?.main && mk.main.due === end && n?.start != null ? Math.min(LAST, n.start + n.dur) : null;
    if (dueTo != null) act.markDay(day, { main: { ...mk!.main!, due: dueTo } });
    const undo = () => { if (dueTo != null) act.markDay(day, { main: mk!.main }); settle(day, base, back); };
    const pushed = sayPushed(c, every);
    offerUndo([], pushed ? `${what} · ${pushed}` : what, undefined, () => { undo(); void run(wrap(() => tempoArrange(back))); });
    settle(day, next, c);
    void run(wrap(() => tempoArrange(c))).then((e) => { if (e) { undo(); clearUndo(); } });
  };
  const at = (c: Change | null, id: string, m: number) => c?.put.find((p) => p.id === id)?.start ?? m;
  const toDay = (day: string) => (day === vd ? "" : `${inLine(dayWord(day, today))} `);
  /** A waiting one, or one from another day, at a time on this day. */
  const place = (day: string, it: TempoItem, m: number, from?: string) => {
    if (day < today) return;
    if (it.recurrenceId && day !== (it.day ?? from ?? today)) return setErr("A habit has its own block every day, so it stays on its day.");
    const own = { ...it, ...(from ? { day: from } : {}) }, c = placeOn(listOf(day) ?? [], own, m, frameOf(day));
    doing(day, c, `${it.title} ${from ? "to" : "at"} ${toDay(day)}${hm(at(c, it.id, m))}`, own);
  };
  const moveTo = (id: string, day: string, m: number, to = day) => {
    if (id.startsWith(DRAFT)) return draft.move(id, m);
    const i = listOf(day)?.find((x) => x.id === id); if (!i) return;
    if (to !== day) { setSel(sel?.id === id ? { id, day: to } : sel); return place(to, i, m, day); }
    const c = dropAt(listOf(day)!, id, m, frameOf(day));
    doing(day, c, `${i.title} to ${hm(at(c, id, m))}`);
  };
  const setLen = (id: string, day: string, dur: number) => { const i = listOf(day)?.find((x) => x.id === id); if (i?.start != null) doing(day, dropAt(listOf(day)!, id, i.start, frameOf(day), dur), `${i.title}, ${short(dur)}`); };
  const add = (title: string, cat: string, m: number | null, len: number, day: string) => void run(async () => {
    try {
      const r = await tempoPlan(title, cat, m, len, day), p = r.pushed ? sayPushed({ moved: r.pushed.moved, off: r.pushed.off }) : "";
      offerUndo([], `Added ${title}${m != null ? `, ${toDay(day)}${hm(m)}` : ""}${p ? ` · ${p}` : ""}`, undefined, () => void run(wrap(() => tempoUnplan(r.id, r.back))));
      return null;
    } catch (e) { return msg(e); }
  });

  // ---- an empty day ahead, filled in with the usual one before he asks
  const draft = useDraft({ view: vd, today, nowMin, todays: t.items, there: items, dayEnd });
  const usualLabel = `A usual ${wkday(vd, "long")}`, sameLabel = `Same as ${vd === today ? "yesterday" : "today"}`;
  const usePlan = () => void run(async () => {
    const { put, left } = draft, day = vd;
    if (!put.length) return null;
    try {
      const ids = await tempoPlanMany(put, day);
      const again = () => { changed.current++; return day === today ? Promise.resolve() : readDay(day); };
      draft.show(null); await again();
      offerUndo([], `Added ${put.length === 1 ? put[0].title : `${put.length} blocks`}${left.length ? ` · no room for ${left.join(", ")}` : ""}`, undefined, () => void run(async () => { try { await tempoDeleteMany(ids); await again(); return null; } catch (e) { return `Didn't undo (${errText(e)}).`; } }));
      return null;
    } catch (e) { return msg(e); }
  });

  const missed = vd === today ? t.items.filter((i) => isMissed(i, nowMin) && !i.locked) : [];
  const over = card.k === "running" && card.item.start != null && !card.item.openEnded && nowMin >= card.item.start + card.item.dur;
  const slipped = vd === today && (missed.length > 0 || over || (card.k === "due" && card.late >= 5)), later = slipped ? pushRest(t.items, 15, frameOf(today)) : null;

  // ---- the hours
  const shown = days.map((day) => listOf(day)), loaded = shown.every((l) => l != null);
  const { from, to } = useMemo(() => { // on the phone the evening runs to midnight: enough under "now" for it to open at the top
    const h = days.map((day) => hoursOf([...(listOf(day) ?? []), ...(day === vd ? draft.items : [])], dayStart, dayEnd, day === today ? nowMin : null));
    return { from: Math.min(...h.map((x) => x.from)), to: Math.max(...h.map((x) => x.to), !wide && view === today ? Math.min(24 * 60, openAt(t.items, nowMin, dayStart) + 7 * 60) : 0) };
  }, [weekKey, t.items, span, draft.items, dayStart, dayEnd, today, nowMin, vd, wide, view]); // eslint-disable-line react-hooks/exhaustive-deps
  // the first empty day ahead in the week shows its usual day too; a tap on it opens the day, to take it
  const offerDay = week ? days.find((day) => day > today && listOf(day) != null && plannedOn(listOf(day)!).length === 0) ?? null : null;
  const offered = useMemo<TempoItem[]>(() => {
    if (!offerDay) return [];
    const there = listOf(offerDay) ?? [], rows = usualFor(offerDay, there, today).filter((r) => r.on);
    return rows.length < 2 ? [] : placeCopies(rows, there, dayEnd).put.map((r) => ({ id: DRAFT + r.title, title: r.title, category: r.cat, kind: "task", start: r.start, dur: r.dur, state: "planned", day: offerDay }));
  }, [offerDay, span, dayEnd, d?.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const grid: GridDay[] = days.map((day) => ({ day, items: listOf(day) ?? [], frame: frameOf(day), past: day < today, star: mainOn(day)?.starred ? mainOn(day)!.item.id : null, ...(day === vd && draft.items.length ? { drafts: draft.items, out: draft.out } : day === offerDay && offered.length ? { drafts: offered } : {}) }));

  const room = useRef<HTMLDivElement>(null), hand = useRef<GridHand>(null), [tall, setTall] = useState(0);
  const px = !wide || !tall ? PX : Math.min(week ? 1.07 : 1.3, Math.max(week ? .6 : PX, (tall - 34) / (to - from)));
  useLayoutEffect(() => { const el = room.current; if (!el) return; const o = new ResizeObserver(() => setTall(el.clientHeight)); o.observe(el); return () => o.disconnect(); }, [on, loaded]);
  const openMin = week ? (days.includes(today) ? openAt(t.items, nowMin, dayStart) : from) : openAt([...(items ?? []), ...draft.items], isToday ? nowMin : null, dayStart);
  const [away, setAway] = useState(false);
  const home = useRef(openMin); // where it was opened: "now" moves on while he looks
  useLayoutEffect(() => { home.current = openMin; setAway(false); }, [view, week, loaded, wake]); // eslint-disable-line react-hooks/exhaustive-deps
  const earlier = isToday && !week && openMin > from ? earlierOf(t.items, openMin) : null;

  // the picked block stays in sight when the panel opens under it
  const selItem = sel ? listOf(sel.day)?.find((i) => i.id === sel.id) ?? null : null;
  useEffect(() => { if (selItem?.start != null) requestAnimationFrame(() => hand.current?.show(selItem.start!, selItem.start! + selItem.dur)); }, [sel?.id, sel?.day, selItem?.start, selItem?.dur]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the laptop: a waiting one dragged onto a day
  const [carry, setCarry] = useState<{ item: TempoItem; x: number; y: number; over: { day: string; at: number } | null } | null>(null);
  const grip = useRef<{ item: TempoItem; x: number; y: number; on: boolean } | null>(null), dropped = useRef(false);
  const landing = (it: TempoItem, x: number, y: number) => {
    const h = hand.current?.hit(x, y - 12); if (!h || h.day < today || (it.recurrenceId && h.day !== (it.day ?? today))) return null;
    return { day: h.day, at: h.day === today ? Math.max(h.min, Math.ceil(nowMin / 5) * 5) : h.min };
  };
  const hands = (it: TempoItem) => ({
    onPointerDown: (e: RPE<HTMLButtonElement>) => { if (e.button !== 0) return; dropped.current = false; grip.current = { item: it, x: e.clientX, y: e.clientY, on: false }; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* gone */ } },
    onPointerMove: (e: RPE<HTMLButtonElement>) => {
      const g = grip.current; if (!g) return;
      if (!g.on && Math.max(Math.abs(e.clientX - g.x), Math.abs(e.clientY - g.y)) < 5) return;
      g.on = true; setCarry({ item: it, x: e.clientX, y: e.clientY, over: landing(it, e.clientX, e.clientY) });
    },
    onPointerUp: () => { const g = grip.current; grip.current = null; if (!g?.on) return; dropped.current = true; setTimeout(() => { dropped.current = false; }, 60); const c = carry; setCarry(null); if (c?.over) place(c.over.day, it, c.over.at); },
    onPointerCancel: () => { grip.current = null; setCarry(null); },
  });

  // ← and →: the day or the week before and after; Esc lets go of what's picked
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || el?.closest("input, textarea, select, [contenteditable]") || document.querySelector(".es-wrap")) return;
      if (e.key === "Escape") calm();
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); show(addDays(view, (e.key === "ArrowLeft" ? -1 : 1) * (week ? 7 : 1))); }
    };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }); // the view it moves from is the one on screen

  // the "Undo" line sits above the panel, not over its buttons
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = panel.current, root = document.documentElement; if (!el || wide) { root.style.removeProperty("--pp-h"); return; }
    const o = new ResizeObserver(() => root.style.setProperty("--pp-h", `${el.offsetHeight}px`)); o.observe(el);
    return () => { o.disconnect(); root.style.removeProperty("--pp-h"); };
  }, [wide, on, loaded, focus]);

  // each day's score, under its name
  const bars = useMemo(() => new Map((d?.ready ? weekBars([...d.before.map((f) => f.day), d.day], [...d.before, d.facts], d.nowMin) : []).map((b) => [b.day, b])), [d]);

  const running = card.k === "running" ? card.item : null;
  useEffect(() => { if (focus && !running && t.status === "ok") setFocusOn(null); }, [focus, running, t.status]); // the block ended elsewhere
  if (focus && running) return <Focus item={running} now={now} intervals={intervals} onLeave={() => setFocusOn(null)} onDone={() => { setFocusOn(null); void run(() => finishNow(running)); }} />;

  // search for Quick add: what's waiting, the habits, what's done today
  const pool: Sugg[] = (() => {
    const out: Sugg[] = [], seen = new Set<string>();
    const put = (x: Sugg) => { const k = x.title.trim().toLowerCase(); if (k && !seen.has(k)) { seen.add(k); out.push(x); } };
    for (const { item: i, why } of tray) put({ key: i.id, title: i.title, sub: why, dur: i.dur, cat: i.category, color: colOf(i), item: i });
    for (const r of recs.filter((r) => r.active)) put({ key: `h:${r.id}`, title: r.title, sub: "habit", dur: r.durMin, cat: r.category, color: colOf({ category: r.category, title: r.title }) });
    for (const i of t.items.filter((i) => i.state !== "planned")) put({ key: `d:${i.id}`, title: i.title, sub: vd === today ? "earlier today" : "from today", dur: i.dur, cat: i.category, color: colOf(i) });
    return out;
  })();
  const quick = <QuickAdd key={vd} auto={!wide} pool={pool} now={now} today={today} view={vd < today ? today : vd} nextFree={(len) => free(vd < today ? today : vd, len)} busy={busy}
    onCommand={(command) => {
      setSheet(null);
      void run(async () => {
        const { rows, back } = await doPlan([command]);
        const message = rows.map((r) => r.text).join(" · ");
        if (!back) return message;
        if (command.k === "start") show(today);
        offerUndo([], message, undefined, () => void run(wrap(back)));
        return null;
      });
    }}
    onPlace={(it, m) => { setSheet(null); if (m == null) void run(wrap(() => tempoNoTime(it))); else place(vd < today ? today : vd, it, m); }}
    onAdd={(title, m, l, day, c) => { setSheet(null); add(title, c, m, l, day); }}
    />;

  // ---- what's under each day, and beside it in the week
  const plannedIn = (day: string) => { const l = listOf(day) ?? (day <= addDays(today, 7) ? (t.ahead ?? []).filter((i) => i.day === day) : null); return l && plannedOn(l).length; };
  const under = (day: string) => underDay(day, today, bars.get(day), plannedIn(day));
  const beside = (day: string): Under | null => {
    if (day <= today) return under(day);
    const by = dueOn(day), n = plannedIn(day);
    return by != null ? { text: `due ${hm(by)}`, kind: "due" } : day === offerDay && offered.length ? { text: "usual day", kind: "plan" } : n ? { text: `${n} planned`, kind: "plan" } : { text: "empty", kind: "empty" };
  };

  // ---- the panel
  const plus = wide || vd < today ? null : <button type="button" className="pp-round pp-plus" aria-label="Add a task" onClick={() => { calm(); setSheet("add"); }}><PlusIcon /></button>;
  const tapBlock = (id: string, day: string) => {
    if (id.startsWith(DRAFT)) { if (week) { show(day); setMode("day"); } else draft.flip(id); return; }
    const i = listOf(day)?.find((x) => x.id === id); if (!i) return;
    if (pick) { const it = pick; setPick(null); setWaitOpen(false); if (day >= today && i.start != null && i.state === "planned" && !isMissed(i, frameOf(day).nowMin)) return place(day, it, i.start); }
    if (day < today || (i.state !== "planned" && i.state !== "running")) { setSel(null); setEdit({ id, day }); return; }
    setWaitOpen(false); setSel(sel?.id === id ? null : { id, day });
  };
  const tapFree = (m: number, day: string) => {
    if (pick) { const it = pick; if (day < today) return; setPick(null); setWaitOpen(false); place(day, it, day === today ? Math.max(m, Math.ceil(nowMin / 5) * 5) : m); }
    else if (sel || waitOpen) calm(); // a tap beside it lets go of it
    else setAdding({ min: m, day });
  };
  const selPanel = selItem && sel && (() => {
    const it = selItem, day = sel.day, fr = frameOf(day), list = listOf(day)!, live = it.state === "running", gone = isMissed(it, fr.nowMin), s = it.start ?? 0;
    const done = () => setSel(null), act1 = (f: () => Promise<string | null>) => () => { done(); void run(f); };
    const tomorrow = addDays(today, 1);
    const toTomorrow = () => { done(); void (async () => {
      // the same time there when it's free, else the next free one; read first, so nothing there is pushed unseen
      let there = span[tomorrow]; if (!there) { try { there = (await loadDayPlan(tomorrow, now)) ?? []; } catch (e) { return setErr(msg(e)); } }
      const m = nextGap(there, it.dur, Math.max(dayStart, s), dayEnd) ?? nextGap(there, it.dur, dayStart, 24 * 60) ?? s, own = { ...it, day }, c = placeOn(there, own, m, frameOf(tomorrow));
      if (!c) return;
      setSpan((x) => ({ ...x, [tomorrow]: x[tomorrow] ?? there! }));
      const back = undoOf([...there, own], c), all = [...there, own];
      settle(tomorrow, apply(all, c), c);
      offerUndo([], `${it.title} to tomorrow ${hm(at(c, it.id, m))}`, undefined, () => { settle(tomorrow, all, back); void run(wrap(() => tempoArrange(back))); });
      const e = await run(wrap(() => tempoArrange(c))); if (e) { settle(tomorrow, all, back); clearUndo(); }
    })(); };
    const off = () => { done(); doing(day, { put: [{ id: it.id, state: "skipped" }], moved: [], off: [] }, `${it.title} left out`); };
    const by = (n: number) => { const c = nudge(list, it.id, n, fr); doing(day, c, `${it.title} to ${hm(at(c, it.id, s))}`); };
    const nextFree = free(day, it.dur), away2: Btn = it.recurrenceId ? { label: "Skip today", on: off } : { label: "Tomorrow", on: toTomorrow };
    const btns: (Btn | null)[] = live ? [{ label: "Done", pri: true, on: act1(() => finishNow(it)) }, onBreak(it, intervals) ? { label: "Back to it", on: act1(() => backNow(it)) } : { label: "Break", on: act1(() => breakNow(it, 10)) }, { label: "+15 min", on: () => void run(wrap(() => tempoExtend(it, 15))) }, { label: "Focus", on: () => { done(); setFocusOn(it.id); } }]
      : day !== today ? [{ label: "Earlier", say: "30 minutes earlier", off: !!it.locked || nudge(list, it.id, -30, fr) == null, on: () => by(-30) }, { label: "Later", say: "30 minutes later", off: !!it.locked, on: () => by(30) },
        it.recurrenceId ? null : { label: "Today", say: "Bring it to today", on: () => { done(); place(today, it, free(today, it.dur), day); } }, { label: "Leave out", on: off }]
      : gone ? [{ label: "Start", pri: true, on: act1(() => startBlock(it)) }, { label: "I did it", on: act1(wrap(() => tempoDone(it))) }, { label: hm(nextFree), say: `Move it to ${hm(nextFree)}, the next free time`, on: () => { done(); moveTo(it.id, day, nextFree); } }, away2]
      : [{ label: "Start", pri: true, on: act1(() => startBlock(it)) }, { label: "Done", on: act1(wrap(() => tempoDone(it))) }, { label: "Later", say: "30 minutes later", off: !!it.locked, on: () => by(30) }, away2];
    return <BlockPanel it={it} busy={busy} when={`${week && day !== vd ? `${dayWord(day, today)}, ` : ""}${hm(s)} to ${hm(s + it.dur)}${gone ? ", missed" : live ? ", on now" : it.locked ? ", fixed" : ""}`}
      star={canStar(it, day) && !(isFree(it) && !isStar(it, day)) ? isStar(it, day) : null} btns={btns} len={it.locked || live || gone ? null : it.dur} onLen={(n) => setLen(it.id, day, n)}
      onStar={() => star(it, day)} onMore={() => { setSel(null); setEdit({ id: it.id, day }); }} onClose={done} />;
  })();

  const fitOne = missed.length === 1 ? `Fit ${missed[0].title} in` : `Fit the ${missed.length} missed in`;
  const fitMissed = () => { calm(); const c = fitRest(t.items, frameOf(today), mainOn(today)?.item.id); doing(today, c, c?.moved.length ? "Back on the day" : "Nothing fits today", undefined, true); };
  const lateRow = slipped && (later || missed.length > 0) && <section className="bp-late" aria-label="Running late">
    <span>Late?</span>
    {later && [15, 30].map((n) => <button key={n} type="button" className="pp-chip" aria-label={`Everything after this ${n} min later`} onClick={() => doing(today, pushRest(t.items, n, frameOf(today)), `The rest ${n} min later`)}>+{n} min</button>)}
    {missed.length > 0 && <button type="button" className="pp-chip" onClick={fitMissed}>{fitOne}</button>}
  </section>;
  // what waits here and now, not last week's leftovers: those he picks one by one
  const own = tray.filter((x) => x.why === "no time" || x.why === "habit").map((x) => x.item);
  const fitAll = () => { calm(); const c = fitIn(items ?? [], own, frameOf(vd)); if (!c.put.length) return setErr("No room left before the day ends."); 
    const extra = own.filter((i) => !(items ?? []).some((x) => x.id === i.id)); fitMany(vd, c, extra); };
  const fitMany = (day: string, c: Change & { left: string[] }, extra: TempoItem[]) => {
    const all = [...(listOf(day) ?? []), ...extra], back = undoOf(all, c);
    settle(day, apply(all, c), c);
    offerUndo([], `${sayPushed(c, true)}${c.left.length ? ` · no room for ${c.left.join(", ")}` : ""}`, undefined, () => { settle(day, all, back); void run(wrap(() => tempoArrange(back))); });
    void run(wrap(() => tempoArrange(c))).then((e) => { if (e) { settle(day, all, back); clearUndo(); } });
  };
  const canMain = vd >= today && (items ?? []).some((i) => canStar(i, vd) && (!isFree(i) || i.id === main?.item.id));
  const chips = vd >= today && items != null && <div className="pp-row">
    {!wide && tray.length > 0 && <button type="button" className="pp-chip" onClick={() => { setSel(null); setWaitOpen(true); }}><b>{tray.length}</b> waiting</button>}
    {(vd === today || habits.all > 0) && <button type="button" className="pp-chip" aria-expanded={sheet === "habits"} onClick={() => setSheet("habits")}>Habits{habits.all > 0 && <b>{habits.done}/{habits.all}</b>}</button>}
    {canMain && <button type="button" className="pp-chip pp-main" data-set={main?.starred || undefined} aria-label={main?.starred ? `Main thing: ${main.item.title}. Change` : `Pick ${vd === today ? "today's" : vd === addDays(today, 1) ? "tomorrow's" : "the day's"} main thing`} onClick={() => setSheet("main")}>
      <i aria-hidden="true">{main?.starred ? "★" : "☆"}</i><span>{main?.starred ? `${main.item.title}${main.item.state === "done" ? ", done" : due != null ? `, by ${hm(due)}` : ""}` : "Main thing"}</span></button>}
    {!draft.kind && vd > today && draft.usual.length > 0 && <button type="button" className="pp-chip" onClick={() => { calm(); if (week) { setView(vd); setMode("day"); } draft.show("usual"); }}>{usualLabel}</button>}
    {!draft.kind && draft.same.length > 0 && <button type="button" className="pp-chip" onClick={() => { calm(); draft.show("same"); }}>{sameLabel}</button>}
    {!draft.kind && vd === today && draft.usual.length > 0 && <button type="button" className="pp-chip" onClick={() => { calm(); draft.show("usual"); }}>{usualLabel}</button>}
  </div>;

  const pickPanel = pick && <section className="pp-pick bp-pick" role="group" aria-label={`Place ${pick.title}`}>
    <div className="pp-top"><div className="pp-it"><h2>{pick.title}</h2><span className="pp-when">{short(pick.dur)}. Tap a time on the day.</span></div><button type="button" className="pp-round" aria-label="Cancel" onClick={() => setPick(null)}>✕</button></div>
    <div className="pp-btns">{vd >= today && <button type="button" className="pp-btn" data-pri="true" onClick={() => { const it = pick; calm(); place(vd, it, free(vd, it.dur)); }}>Next free{` ${hm(free(vd, pick.dur))}`}</button>}
      <button type="button" className="pp-btn" onClick={() => { setEdit({ id: pick.id, day: vd }); calm(); }}>Open</button></div>
  </section>;
  const list = <Waiting tray={tray} pick={pick?.id ?? null} onPick={(it) => { if (dropped.current) return; setSel(null); setPick(pick?.id === it.id ? null : it); }} {...(wide ? { hands, held: carry?.item.id ?? null } : {})} />;
  const fitBtn = own.length > 0 && <button type="button" className="pp-link" onClick={fitAll}>{own.length === 1 ? "Fit it in" : own.length === tray.length ? "Fit them in" : `Fit ${own.length} in`}</button>;
  const waitPanel = <section className="pp-wait" aria-label="Waiting for a time">
    <div className="pp-top"><div className="pp-it"><h2>Waiting for a time</h2></div>{fitBtn}<button type="button" className="pp-round" aria-label="Close" onClick={calm}>✕</button></div>
    {list}
  </section>;

  const timed = (items ?? []).filter((i) => i.kind === "task" && i.start != null && i.state !== "skipped"), bar = bars.get(vd);
  const dayPanel = vd > today ? (() => {
    const p = plannedOn(items ?? []), total = p.filter((i) => i.start != null).reduce((a, i) => a + i.dur, 0);
    return <section className="pp-day" aria-label="The day"><div className="pp-top"><div className="pp-it"><span className="bp-lab">{total ? `${short(total)} of plans` : inLine(dayWord(vd, today)).replace(/^./, (c) => c.toUpperCase())}</span><p className="bp-now-title">{p.length ? `${p.length} planned` : "Nothing planned yet"}</p></div>{plus}</div></section>;
  })() : (() => {
    const ok = timed.filter((i) => i.state === "done").length, no = timed.filter((i) => i.state === "planned").length;
    return <section className="pp-day" aria-label="The day"><div className="pp-top"><div className="pp-it"><span className="bp-lab">{bar?.state === "score" ? `Score ${bar.score}` : bar?.state === "off" ? "Day off" : "No score"}</span><p className="bp-now-title">{timed.length ? `${ok} done${no ? `, ${no} missed` : ""}` : "Nothing on the plan"}</p></div>
      {bar?.state === "score" && <button type="button" className="pp-link" onClick={() => setSheet("why")}>See why ›</button>}</div></section>;
  })();
  const body = selPanel ?? pickPanel ?? (waitOpen && !wide ? waitPanel : draft.kind && !week ? <DraftPanel draft={draft} label={draft.kind === "same" ? sameLabel : usualLabel} busy={busy} onUse={usePlan} />
    : <>{vd === today ? <NowPanel card={card} now={now} nowMin={nowMin} intervals={intervals} busy={busy} run={(f) => void run(f)} onFocus={setFocusOn} onOpen={(id) => setEdit({ id, day: today })} plus={plus} /> : dayPanel}{lateRow}{chips}</>);

  const hours = loaded ? <PlanGrid ref={hand} days={grid} from={from} to={to} px={px} openMin={openMin} openKey={`${view} ${week} ${from} ${wake} ${wide ? Math.round(px * 50) : 0}`} nowMin={nowMin} today={today} week={week}
    sel={sel?.id ?? null} picking={pick != null} carried={carry?.over ? { item: carry.item, ...carry.over } : null}
    onTap={tapBlock} onFree={tapFree} onMove={(id, day, m, to2) => moveTo(id, day, m, to2)} onLen={setLen} onScroll={(top, end) => setAway(Math.abs(top - Math.min(home.current, end)) * px > 80)} /> : <p className="bp-empty">Loading…</p>;
  const editItem = edit ? [...(listOf(edit.day) ?? []), ...t.items, ...(t.waiting ?? []), ...(t.left ?? [])].find((i) => i.id === edit.id) ?? null : null;
  const ed = edit?.day ?? vd, edList = listOf(ed) ?? [], edFrame = frameOf(ed);
  // the weekday once: "Tuesday" over "8 December", or "Tomorrow" over "Sunday 27 December"
  const viewAt = new Date(`${view}T12:00:00`), dayGap = Math.round((viewAt.getTime() - new Date(`${today}T12:00:00`).getTime()) / 86_400_000);
  const say = <div className="ph-say"><span>{viewAt.toLocaleDateString("en-GB", { ...(Math.abs(dayGap) <= 1 ? { weekday: "long" as const } : {}), day: "numeric", month: "long" })}</span><h1>{Math.abs(dayGap) <= 1 ? dayWord(view, today) : viewAt.toLocaleDateString("en-GB", { weekday: "long" })}</h1></div>;
  const notOn = !on && (t.status === "loading" ? <p className="bp-empty">Loading your day…</p> : <PlanStart />);
  const error = err && <p className="bp-err" role="alert">{err} <button type="button" className="linkish" onClick={() => setErr(null)}>OK</button></p>;

  return (
    <div className="bp" data-wide={wide || undefined} data-week={week || undefined}>
      {wide ? <>
        <aside className="ph-side">
          {d && <ScorePill d={d} onWhy={() => setSheet("why")} big />}
          {notOn}{error}
          {on && <div className="pp" ref={panel}>{body}</div>}
          {on && <div className="ph-add"><h2>Add a task to any day</h2>{quick}</div>}
          {on && tray.length > 0 && <div className="ph-wait"><header><h2>Waiting for a time</h2>{fitBtn || <small>drag onto a day</small>}</header>{list}</div>}
        </aside>
        <div className="ph-main">
          <header className="ph-top">
            {week ? <div className="ph-say"><h1>{days.includes(today) ? "This week" : `${dayNum(days[0])} ${new Date(`${days[0]}T12:00:00`).toLocaleDateString("en-GB", { month: "short" })} to ${dayNum(days[6])} ${new Date(`${days[6]}T12:00:00`).toLocaleDateString("en-GB", { month: "short" })}`}</h1></div> : say}
            <div className="ph-nav">
              {!days.includes(today) && <button type="button" className="ph-back" onClick={() => show(today)}>Back to today</button>}
              <button type="button" className="ph-arrow" aria-label={week ? "Week before" : "Day before"} onClick={() => show(addDays(view, week ? -7 : -1))}>‹</button>
              <button type="button" className="ph-arrow" aria-label={week ? "Week after" : "Day after"} onClick={() => show(addDays(view, week ? 7 : 1))}>›</button>
              <div className="ph-mode" role="group" aria-label="Show">{(["day", "week"] as const).map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => pickMode(m)}>{m === "day" ? "Day" : "Week"}</button>)}</div>
            </div>
          </header>
          {week && <div className="ph-week">{days.map((day) => { const u = beside(day); return <button key={day} type="button" data-today={day === today || undefined} onClick={() => { show(day); setMode("day"); }} aria-label={`Open ${new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}`}><b>{wkday(day)} {dayNum(day)}</b><small data-k={u?.kind}>{u?.text}</small></button>; })}</div>}
          <div className="ph-room" ref={room}>{on && hours}</div>
        </div>
      </> : <>
        <header className="ph-head">{say}{isToday ? d && <ScorePill d={d} onWhy={() => setSheet("why")} /> : <button type="button" className="ph-back" onClick={() => show(today)}>Back to today</button>}</header>
        <DayStrip today={today} view={view} under={under} onDay={show} />
        {notOn}{error}
        {on && earlier && loaded && <button type="button" className="ph-fold" onClick={() => hand.current?.toMin(away ? openMin : from, true)}><span>{earlier.done || earlier.missed ? <>Earlier: {earlier.done > 0 && <b>{earlier.done} done</b>}{earlier.done > 0 && earlier.missed > 0 ? ", " : ""}{earlier.missed > 0 ? `${earlier.missed} missed` : ""}</> : "Earlier today"}</span><i>{away ? "Back to now" : "Show"}</i></button>}
        <div className="ph-room" ref={room}>{on && hours}</div>
        {on && loaded && <div className="pp" ref={panel}>{body}</div>}
      </>}

      {carry && !carry.over && <div className="ph-ghost" style={{ left: carry.x, top: carry.y }} aria-hidden="true">{carry.item.title}</div>}
      {sheet === "add" && <div className="es-wrap bp-top" role="presentation" onKeyDown={(e) => { if (e.key === "Escape") setSheet(null); }}>
        <button type="button" className="es-back" aria-label="Close" onClick={() => setSheet(null)} />
        <section className="es" role="dialog" aria-label="Add a task">{quick}</section>
      </div>}
      {adding && <AddSheet at={adding.min} past={adding.day < today || (adding.day === today && adding.min < nowMin)} day={adding.day === today ? null : inLine(dayWord(adding.day, today))} pool={pool} busy={busy} onClose={() => setAdding(null)}
        onSave={(title, len, it) => {
          const { min, day } = adding; setAdding(null);
          if (day < today || (day === today && min < nowMin)) { const d0 = new Date(`${day}T00:00:00`).getTime(); return void run(() => addPast(title, catOf(title), d0 + min * MIN, d0 + (day === today ? Math.min(nowMin, min + len) : min + len) * MIN)); }
          if (it && it.state === "planned") return place(day, it, min);
          add(title, it?.category ?? catOf(title), min, len, day);
        }} />}
      {sheet === "habits" && <div className="es-wrap" role="presentation">
        <button type="button" className="es-back" aria-label="Close habits" onClick={() => setSheet(null)} />
        <section className="es th-sheet" role="dialog" aria-label="Habits"><div className="es-grab" aria-hidden="true" /><TempoHabits sheet onClose={() => setSheet(null)} /></section>
      </div>}
      {editItem && <EditSheet item={editItem} items={edList} intervals={intervals} now={now} nowMin={ed === today ? nowMin : -1} today={today} busy={busy} run={(f) => void run(f)} onClose={() => setEdit(null)}
        cats={cats} habit={editItem.recurrenceId ? recs.find((r) => r.id === editItem.recurrenceId) : undefined} missed={tray.some((x) => x.item.id === editItem.id && x.why === "missed")}
        moves={{
          can: (n) => nudge(edList, editItem.id, n, edFrame) != null,
          by: (n) => { const c = nudge(edList, editItem.id, n, edFrame); doing(ed, c, `${editItem.title} to ${hm(at(c, editItem.id, 0))}`); },
          with: edList.filter((i) => i.id !== editItem.id && canMove(editItem) && canMove(i) && !i.alongside && i.start != null && !isMissed(i, edFrame.nowMin)).sort((a, b) => a.start! - b.start!),
          swap: (id) => { const o = edList.find((i) => i.id === id), c = swap(edList, editItem.id, id, edFrame); if (o) doing(ed, c && { ...c, moved: [], off: c.off }, `Swapped ${editItem.title} and ${o.title}`); },
          starred: isStar(editItem, ed), star: canStar(editItem, ed) && edList.some((i) => i.id === editItem.id) ? () => star(editItem, ed) : null,
        }} />}
      {sheet === "main" && <PickMain day={vd} word={vd === today ? "Today's" : vd === addDays(today, 1) ? "Tomorrow's" : "The day's"} now={{ items: items ?? [], main, due: due ?? null }} onClose={() => setSheet(null)} />}
      {sheet === "why" && d && <WhySheet d={d} day={vd < today ? vd : d.day} onClose={() => setSheet(null)} />}
    </div>
  );
}
