/**
 * Your day, on Today (PLAN 235; owner, 1 Dec: "i dont like that we have 2 today pages. lets just keep the original layout
 * but w remade stuff … make it real easy for me to start, end, and select task … the prototyped day timeline was nice,
 * make it collapsable … the arch … from left (morning) - middle (midday, top point of arch), then night … fun, creative
 * and visual" + "add a quick custom button where i can search or add a task what i did"). One card at the top of Today:
 * the waking day as the sun's path (lib/arch) — the plan on the outer band, what happened on the inner one in its
 * colour, the sun (the moon after dark) at now — with what you're doing inside it; Done / Switch /
 * Focus, or Start, or one tap on what's happening; Next and "+ What I did"; the one thing that needs you (a block that
 * just ended, a block the band spotted); and the day as a list, folded, with + Plan. Tempo is inside: every
 * start, end and plan goes into Tempo's own database.
 */

import React, { useEffect, useMemo, useState, type ReactNode } from "react";
import { useBand } from "../lib/band-client";
import { catOf, dayBlocks, doingChoices, nextFree, type Block } from "../lib/dayline";
import { addPast, addSpotted, backNow, breakNow, finishNow, lineUpAll, logDoing, startBlock, type LineEntry } from "../lib/dayactions";
import { StepsNow, TaskSearch, type Sugg } from "./Plan";
import { lineUpSlots } from "../lib/daycal";
import { onBreak, ordinal, runsOf, timerOf } from "../lib/tasklog";
import { LengthPick, MinInput } from "./TaskSheet";
import { DayCal, type Loose } from "./DayCal";
import { QuickAdd } from "./QuickAdd";
import { MorningCard, StartNextCard, type Rec as RecLine } from "./TodayTop";
import { missCounts, morningOf, morningPlace, startNext, type Miss } from "../lib/startnext";
import { GapAsk } from "./TodayOne";
import type { Ask } from "./ForYou";
import { gapsOf } from "../lib/gaps";
import { EditSheet } from "./EditSheet";
import { TempoHabits } from "./TempoHabits";
import { setTimer } from "../lib/push/timer";
import { setAhead } from "../lib/push/behind";
import { syncPlan } from "../lib/push/client";
import { SPOT_NAME, spotBlocks, type Spot } from "../lib/spotted";
import { useStore } from "../lib/store";
import { addHabit, dismissShift, loadDayPlan, loadHabits, loadLookBack, tempoMorningFirst, tempoMove, tempoNoTime, tempoPlace, tempoPlan, tempoPlanDay, tempoRemind, tempoSkip, tempoSteps, useTempoDay, type TempoCat } from "../lib/tempo-client";
import type { Rec } from "../lib/tempohabits";
import { Reminders } from "./DayPlan";
import { missedOf } from "../lib/missed";
import { nearReminders, reminderPushes } from "../lib/reminders";
import { setRemind } from "../lib/push/remind";
import { upNext } from "../lib/upnext";
import type { TempoItem } from "../lib/tempoday";
import { dur, hm, tempoNow } from "../lib/tempoday";
import { addDays, localDay } from "../lib/time";
import { colorOf } from "../lib/dial";

const SKIP_KEY = "healthos.day.skipped";
const MIN = 60_000;
const hmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
const clockOf = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** A small red heart (owner: "small details like the heart icon make it red"). */
export const Heart = () => <svg className="hos-heart" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.5-9.2C1 8 3.4 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.6 0 6 3.5 4.5 7.3C19.5 16.4 12 21 12 21z" fill="currentColor" /></svg>;

/**
 * PLAN 247 (A, "One sheet"): the task card — the only raised card on Today — then the day right under it; the rest of
 * Today comes in `after`, which gets the lines recommended for today (the habit to plan, `recs`) for its "Needs you".
 * @param recs Today's own recommended lines (the caffeine cut-off).
 */
export function YourDay({ now, after, recs: extraRecs = [] }: { now: number; after?: (recs: RecLine[], asks: Ask[]) => ReactNode; recs?: RecLine[] }) {
  const day = localDay(now), nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const t = useTempoDay(), band = useBand().data;
  const entries = useStore((s) => s.entries), workouts = useStore((s) => s.workouts);
  const [sheet, setSheet] = useState(false), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(SKIP_KEY) ?? "[]") as string[]; } catch { return []; } });
  const blocks = useMemo(() => dayBlocks(t.items, entries, day, now), [t.items, entries, day, now]);
  const tn = useMemo(() => tempoNow(t.items, nowMin, now), [t.items, nowMin, now]);
  const running = blocks.find((b) => b.state === "running");
  const runningTempo = running?.tempoId ? t.items.find((i) => i.id === running.tempoId) : undefined;
  const due = !running && tn.now?.how === "due" ? tn.now : null;
  const hr = band?.hr ?? [];
  const liveBpm = (() => { const last = hr[hr.length - 1]; return last && now - last[0] < 15 * MIN ? Math.round(last[1]) : null; })();
  const dayStart = new Date(`${day}T00:00:00`).getTime();
  // blocks the band spotted (idea 6)
  const rhr = band?.rhr?.[day] ?? band?.rhr?.[addDays(day, -1)] ?? null;
  const spots = useMemo(() => (band ? spotBlocks({ steps: band.steps ?? [], hr: band.hr ?? [], rhr, taken: blocks, workouts, from: dayStart, now, dismissed: skipped }) : []), [band, rhr, blocks, workouts, dayStart, now, skipped]);
  const [focus, setFocus] = useState(() => { try { return localStorage.getItem(FOCUS_KEY); } catch { return null; } });
  const setFocusOn = (id: string | null) => { setFocus(id); try { if (id) localStorage.setItem(FOCUS_KEY, id); else localStorage.removeItem(FOCUS_KEY); } catch { /* private */ } };
  useEffect(() => { if (focus && running && running.id !== focus) setFocusOn(null); }, [focus, running?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const planEnd = runningTempo ? (runningTempo.start ?? nowMin) + runningTempo.dur : null;
  const leftMin = planEnd != null ? Math.max(0, planEnd - nowMin) : null;
  const inMin = running ? Math.round((now - running.from) / MIN) : 0;
  const [planning, setPlanning] = useState(false), [past, setPast] = useState<{ what?: string; from: number; to: number } | null>(null);
  const run = async (f: () => Promise<string | null>) => { setBusy(true); setErr(await f()); setBusy(false); setSheet(false); };
  const skip = (id: string) => { const s = [...skipped, id].slice(-40); setSkipped(s); try { localStorage.setItem(SKIP_KEY, JSON.stringify(s)); } catch { /* private */ } };
  const planned = t.items.filter((i) => i.state === "planned" && i.kind !== "buffer").sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999)).map((i) => ({ title: i.title, cat: i.category, at: i.start != null ? hm(i.start) : "no time" }));
  const sleep = (band?.sleep ?? []).filter((x) => !x.nap && x.end > dayStart - 6 * 3600_000 && x.end <= now).sort((a, b) => b.end - a.end)[0];
  const tempoOn = t.status === "ok" || t.status === "error";
  // PLAN 250 ("automatically put morning routine after i wake up"): once a day, when the band says you're up
  const wakeMin = sleep && sleep.end > dayStart ? Math.round((sleep.end - dayStart) / MIN) : null;
  useEffect(() => {
    if (t.status !== "ok" || wakeMin == null) return;
    try { if (localStorage.getItem(MORNING_KEY) === day) return; } catch { /* private */ }
    // once you're up it's decided, moved or not: a routine you then move yourself stays where you put it
    try { localStorage.setItem(MORNING_KEY, day); } catch { /* private */ }
    const p = morningPlace(t.items, wakeMin, nowMin);
    if (p) void tempoMorningFirst(p.item, p.at).catch(() => undefined); // first, and what was before it goes after it (5 Dec)
  }, [t.status, wakeMin, day, Math.floor(nowMin / 5)]); // eslint-disable-line react-hooks/exhaustive-deps
  // PLAN 237 (canvas A, "next on the arch"): what's next, the free time before it and what fits it; habits with their week
  const up = useMemo(() => upNext(t.items, nowMin, !!running || !!due), [t.items, nowMin, running, due]);
  const habitsKey = t.items.filter((i) => i.recurrenceId).map((i) => `${i.id}:${i.state}`).join();
  const [cats, setCats] = useState<TempoCat[]>([]), [recs, setRecs] = useState<Rec[]>([]);
  useEffect(() => { if (tempoOn) loadHabits().then((d) => { setCats(d.cats); setRecs(d.habits); }, () => undefined); }, [tempoOn, habitsKey]);
  // PLAN 244: each habit's last two weeks, for Start next's order (the ones he skips most climb)
  const [miss, setMiss] = useState<Record<string, Miss>>({});
  useEffect(() => { if (tempoOn) loadLookBack(now).then((d) => { if (d) setMiss(missCounts(d.items)); }, () => undefined); }, [tempoOn, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const startItem = (i: TempoItem) => void run(() => startBlock(i));

  // PLAN 238: the running block's timer and break, from Tempo's intervals; the timer's ping when its time is up
  const intervals = t.intervals ?? [];
  const runRuns = runningTempo ? runsOf(runningTempo, t.items, intervals, now) : null;
  const timer = runningTempo ? timerOf(runningTempo, intervals, now, !!runningTempo.openEnded) : null;
  const paused = runningTempo ? onBreak(runningTempo, intervals) : null;
  const pingAt = timer && !paused ? now + Math.max(0, timer.left) * MIN : null;
  useEffect(() => {
    const next = runningTempo && pingAt != null && timer && timer.left > 0 ? { at: Math.round(pingAt / MIN) * MIN, title: runningTempo.title, min: timer.total } : null;
    if (setTimer(next)) void syncPlan(true).catch(() => undefined);
  }, [runningTempo?.id, runningTempo?.dur, pingAt != null ? Math.round(pingAt / (5 * MIN)) : null, !!paused]); // eslint-disable-line react-hooks/exhaustive-deps
  // PLAN 241: the blocks still ahead, so a push comes 10 min after one's start if it hasn't been started
  const aheadKey = t.items.filter((i) => i.state === "planned" && i.start != null && i.kind !== "buffer" && !i.alongside).map((i) => `${i.id}@${i.start}`).join();
  useEffect(() => {
    if (t.status !== "ok") return;
    const list = t.items.filter((i) => i.state === "planned" && i.start != null && i.kind !== "buffer" && !i.alongside && i.start + 10 > nowMin)
      .sort((a, b) => a.start! - b.start!).map((i) => ({ id: i.id, title: i.title, at: dayStart + i.start! * MIN }));
    if (setAhead(list)) void syncPlan(true).catch(() => undefined);
  }, [aheadKey, t.status, Math.floor(nowMin / 10)]); // eslint-disable-line react-hooks/exhaustive-deps
  // PLAN 241 (canvas C, "i like c in particular"): Now takes the colour of what's on it
  const ncOf = (i: { category?: string; cat?: string; title: string } | null | undefined) => (i ? colorOf({ cat: i.cat ?? i.category ?? "", title: i.title, state: "plan" }) : "#ffd166");
  const dueItem = due ? t.items.find((i) => i.id === due.id) ?? null : null;
  const nc = running ? ncOf(running) : dueItem ? ncOf(dueItem) : up.next ? ncOf(up.next) : "#ffd166";
  // No set time (PLAN 241): earlier days' waiting tasks, and today's that lost their time
  const waiting = useMemo(() => [...t.items.filter((i) => i.start == null && i.state === "planned" && i.kind === "task" && !i.recurrenceId), ...(t.waiting ?? [])]
    .filter((i, k, a) => a.findIndex((x) => x.id === i.id) === k), [t.items, t.waiting]);

  // PLAN 240 items 4–5: missed (today's and the last week's leftovers), reminders, the next 7 days
  const missed = useMemo(() => missedOf(t.items, t.left ?? [], nowMin, day), [t.items, t.left, nowMin, day]);
  const missedIds = useMemo(() => new Set(missed.filter((m) => m.from === "today").map((m) => m.id)), [missed]);
  const rems = useMemo(() => nearReminders(t.reminders ?? [], day, nowMin, 0), [t.reminders, day, nowMin]);
  const remKey = (t.reminders ?? []).map((r) => `${r.id}${r.day}${r.timeMin}${r.doneAt ? 1 : 0}`).join();
  useEffect(() => {
    if (t.status !== "ok") return;
    const list = reminderPushes(t.reminders ?? [], (d) => new Date(`${d}T00:00:00`).getTime(), Date.now(), [day, addDays(day, 1)]);
    if (setRemind(list)) void syncPlan(true).catch(() => undefined);
  }, [remKey, t.status, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const [planDay, setPlanDay] = useState<string | null>(null), [planStart, setPlanStart] = useState<number | null>(null);
  const [planKind, setPlanKind] = useState<"block" | "remind">("block");

  // PLAN 243: the edit sheet — any block, from anywhere; Tempo's categories and habits for its chips
  const [editId, setEditId] = useState<string | null>(null);
  const findItem = (id: string) => t.items.find((i) => i.id === id) ?? (viewItems ?? []).find((i) => i.id === id) ?? (t.waiting ?? []).find((i) => i.id === id) ?? (t.left ?? []).find((i) => i.id === id) ?? null;
  const openEdit = (id: string | null | undefined) => { if (id) setEditId(id); };
  const [missOpen, setMissOpen] = useState(false);
  const [calOpen, setCalOpen] = useState(() => { try { return localStorage.getItem(CAL_KEY) === "1"; } catch { return false; } });
  const [lining, setLining] = useState<LineEntry[] | null>(null); // Line up: the picked, in order
  const [lq, setLq] = useState("");
  // Plan tomorrow (owner, 5 Dec): the line-up for another day, from a time you pick; and the habits, in a sheet
  const [lineDay, setLineDay] = useState<string | null>(null), [lineStart, setLineStart] = useState(9 * 60);
  const [habitsOpen, setHabitsOpen] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null); // Start next: a chip tapped up into the card
  // the calendar's ‹ › (PLAN 250): another day, its habits made as Tempo does; read again after every change
  const [view, setView] = useState<string | null>(null), [viewGot, setViewGot] = useState<{ day: string; items: TempoItem[] } | null>(null);
  const viewDay = view && view !== day ? view : null;
  const viewItems = viewDay && viewGot?.day === viewDay ? viewGot.items : null;
  const editItem = editId ? findItem(editId) : null; // after viewItems: findItem reads it
  useEffect(() => {
    if (!viewDay || !tempoOn) return;
    let on = true;
    loadDayPlan(viewDay, now).then((x) => { if (on) setViewGot({ day: viewDay, items: x ?? [] }); }, (e) => { if (on) { setViewGot({ day: viewDay, items: [] }); setErr(String(e)); } });
    return () => { on = false; };
  }, [viewDay, tempoOn, t.at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (lineDay && viewDay !== lineDay) { setLineDay(null); setLining(null); } }, [viewDay, lineDay]);

  if (focus && running) return <FocusView title={running.title} leftMin={timer ? Math.max(0, timer.left) : leftMin} inMin={inMin} total={runningTempo?.dur ?? null} bpm={liveBpm} onLeave={() => setFocusOn(null)} onDone={() => { setFocusOn(null); void run(() => finishNow(runningTempo)); }} />;

  // B's column (owner, 2 Dec: "I like B"): the day from now — what's behind on one line, then each block with the free
  // time between them as real slots, each showing what fits
  const later = t.items.filter((i) => i.state === "planned" && i.start != null && i.kind !== "buffer" && !i.alongside && !missedIds.has(i.id) && i.id !== due?.id && i.start + i.dur > nowMin)
    .sort((a, b) => a.start! - b.start!);
  const rows: ({ k: "gap"; from: number; to: number } | { k: "blk"; i: TempoItem })[] = [];
  let cur = running ? Math.max(nowMin, planEnd ?? nowMin) : due ? Math.max(nowMin, due.start! + due.dur) : nowMin;
  for (const i of later) { if (i.start! - cur >= 15) rows.push({ k: "gap", from: cur, to: i.start! }); rows.push({ k: "blk", i }); cur = Math.max(cur, i.start! + i.dur); }
  const doneToday = blocks.filter((b) => b.state === "done");
  const missShow = missOpen ? missed : missed.slice(0, 2);
  // what search offers (owner, 3 Dec: "options should pop up as search so i can just click and add"): what's waiting with
  // no set time, what was missed, today's blocks, the habits, then the things you usually do
  const pool: Sugg[] = (() => {
    const out: Sugg[] = [], seen = new Set<string>();
    const add = (x: Sugg) => { const k = x.title.trim().toLowerCase(); if (k && !seen.has(k)) { seen.add(k); out.push(x); } };
    const it = (i: TempoItem, sub: string) => add({ key: i.id, title: i.title, sub, dur: i.dur, cat: i.category, color: ncOf(i), item: i });
    for (const i of waiting) it(i, "no set time");
    for (const i of missed) it(i, "missed");
    for (const i of later) it(i, `today ${hm(i.start!)}`);
    for (const r of recs.filter((r) => r.active)) add({ key: `h:${r.id}`, title: r.title, sub: "habit", dur: r.durMin, cat: r.category, color: ncOf({ category: r.category, title: r.title }) });
    for (const i of t.items.filter((i) => i.state === "done" || i.state === "skipped")) add({ key: `d:${i.id}`, title: i.title, sub: "earlier today", dur: i.dur, cat: i.category, color: ncOf(i) });
    for (const c of doingChoices(entries, 30)) add({ key: `r:${c.what}`, title: c.what, sub: "you do this", dur: 30, cat: c.cat, color: ncOf({ cat: c.cat, title: c.what }) });
    return out;
  })();
  const lineFrom = running ? Math.max(nowMin, planEnd ?? nowMin) : Math.ceil(nowMin / 5) * 5;
  const lineAt = lining ? lineUpSlots(lining.map((e) => e.dur), lineDay ? lineStart : lineFrom) : [];
  const pickLine = (id: string) => setLining((l) => { if (l == null) return l; if (l.some((e) => e.item?.id === id)) return l.filter((e) => e.item?.id !== id); const it = findItem(id); return it ? [...l, { key: it.id, title: it.title, dur: it.dur, cat: it.category, item: it }] : l; });
  const toLine = (x: Sugg): LineEntry => ({ key: x.key, title: x.title, dur: x.dur, cat: x.cat, item: x.item });
  const lineAdd = (x: LineEntry) => { setLining((l) => (l == null ? [x] : l.some((e) => e.key === x.key) ? l : [...l, x])); setLq(""); };
  const startLining = () => { setLineDay(null); setView(null); setLining([]); setLq(""); if (!calOpen) toggleCal(); };
  const planTomorrow = () => { const d = addDays(day, 1); setView(d); setLineDay(d); setLineStart(9 * 60); setLining([]); setLq(""); if (!calOpen) toggleCal(); };
  // the line-up for another day: what's on it, what's waiting today, then the usual things
  const dayPool: Sugg[] = (() => {
    const out: Sugg[] = [], seen = new Set<string>();
    const add = (x: Sugg) => { const k = x.title.trim().toLowerCase(); if (k && !seen.has(k)) { seen.add(k); out.push(x); } };
    for (const i of (viewItems ?? []).filter((i) => i.state === "planned" && i.kind !== "buffer")) add({ key: i.id, title: i.title, sub: i.start != null ? `${dayName(viewDay ?? day, day).toLowerCase()} ${hm(i.start)}` : "no set time", dur: i.dur, cat: i.category, color: ncOf(i), item: i });
    for (const i of [...waiting, ...missed]) add({ key: i.id, title: i.title, sub: "waiting today", dur: i.dur, cat: i.category, color: ncOf(i), item: i });
    for (const c of doingChoices(entries, 30)) add({ key: `r:${c.what}`, title: c.what, sub: "you do this", dur: 30, cat: c.cat, color: ncOf({ cat: c.cat, title: c.what }) });
    return out;
  })();
  // the calendar (owner, 2 Dec: "a super cool and simple collapsable calendar-like view of my upcoming tasks, where i am now")
  const toggleCal = () => { setCalOpen(!calOpen); try { localStorage.setItem(CAL_KEY, calOpen ? "0" : "1"); } catch { /* private */ } };
  const runEnd = timer && !paused ? now + Math.max(0, timer.left) * MIN : planEnd != null ? dayStart + planEnd * MIN : null;
  const loose: Loose[] = waiting.slice(0, lining ? 20 : 12).map((i) => ({ id: i.id, title: i.title, dur: i.dur, color: ncOf(i) }));
  const breakMin = paused ? Math.round((now - paused.from) / MIN) : 0;

  // PLAN 244: the morning card before noon; else Start next — today's blocks and No set time, best first
  const morning = !running ? morningOf(t.items, nowMin) : null;
  const picks = startNext([...t.items, ...waiting.filter((w) => !t.items.some((i) => i.id === w.id))], nowMin, miss);
  // today, recommended (the morning): the habit he skips most that has no time, put in the first free slot it fits
  const skipped1 = picks.find((p) => p.tier === 2 && p.item.start == null);
  const slot = skipped1 ? rows.find((r): r is { k: "gap"; from: number; to: number } => r.k === "gap" && r.to - r.from >= skipped1.item.dur && r.from >= nowMin + 30) : undefined;
  const recLines: RecLine[] = [
    ...(skipped1 ? [{ id: "habit", title: slot ? `${skipped1.item.title} at ${hm(slot.from)}` : skipped1.item.title, color: ncOf(skipped1.item),
      sub: `done ${miss[skipped1.item.recurrenceId!]?.done ?? 0} of the last ${miss[skipped1.item.recurrenceId!]?.planned ?? 14}${slot ? ` · ${hm(slot.from)}–${hm(slot.to)} is free` : " · no free slot long enough today"}`,
      act: slot ? { label: "Plan it", on: () => void run(async () => { try { await tempoPlace(skipped1.item, slot.from); return null; } catch (e) { return String(e); } }) } : undefined }] : []),
    ...extraRecs,
  ];
  // PLAN 247: the stretches with nothing logged — done and running blocks, workouts and sleep count — newest first
  const covered = [
    // a block ticked Done right after it started still says you were there: it covers at least 5 minutes
    ...blocks.filter((b) => b.state === "done" || b.state === "running").map((b) => ({ from: b.from, to: b.state === "running" ? now : Math.max(b.to ?? b.from, b.from + 5 * MIN) })),
    ...workouts.filter((w) => (w.endedAt ?? now) > dayStart).map((w) => ({ from: w.startedAt, to: w.endedAt ?? now })),
    ...(sleep ? [{ from: sleep.start, to: sleep.end }] : []),
  ];
  const gaps = gapsOf(covered, sleep && sleep.end > dayStart ? sleep.end : null, now, !!running, skipped);
  const gap = !spots.length && !past ? gaps[0] : undefined;
  const nextRows = later.slice(0, 3);
  // PLAN 254 (owner, 4 Dec: "we have the calendar below, so here just show the doing now card"): the top is the one card
  const heroC = running ? nc : morning ? ncOf(morning) : picks.length ? ncOf((picks.find((p) => p.item.id === chosen) ?? picks[0]).item) : "var(--c-ink-2)";
  const free = !running && !due && up.gap != null && up.gap >= 15 && up.next ? `${dur(up.gap)} free` : undefined;
  // the calendar bar: the date with the day's done share round it, how many blocks, then done · next · missed · gaps
  const calShown = calOpen || lining != null;
  const dayBlocksN = blocks.filter((b) => b.state !== "skipped").length;
  const dayPct = dayBlocksN ? doneToday.length / dayBlocksN : 0;
  const nextUp = running ? later[0] : due ?? later[0];
  const missedToday = missed.filter((m) => m.from === "today").length;
  const calHead = dayBlocksN ? `Your day · ${dayBlocksN} block${dayBlocksN > 1 ? "s" : ""}` : "Your day";
  const calBits: { t: string; miss?: boolean }[] = [
    ...(doneToday.length ? [{ t: `${doneToday.length} done` }] : []),
    ...(nextUp ? [{ t: `next ${short(nextUp.title)} ${hm(nextUp.start!)}` }] : running ? [] : [{ t: "nothing next" }]),
    ...(missedToday ? [{ t: `${missedToday} missed`, miss: true }] : []),
    ...(gaps.length ? [{ t: `${gaps.length} gap${gaps.length > 1 ? "s" : ""} to fill` }] : []),
  ];
  const calSay = [calHead, ...calBits.map((x) => x.t)].join(" · ");
  // into For you (PLAN 248): the gap question, and today's reminders
  const dayAsks: Ask[] = [
    { key: "gap", name: "a gap in your day", node: gap && <GapAsk key={gap.id} gap={gap} busy={busy} choices={doingChoices(entries, 6).slice(0, 6)}
      onPick={(w) => void run(() => addPast(w, catOf(w), gap.from, gap.to))} onType={() => setPast({ from: gap.from, to: gap.to })} onSkip={() => skip(gap.id)} /> },
    { key: "reminders", name: "reminders", node: tempoOn && rems.length > 0 && <Reminders list={rems} today={day} busy={busy} run={(f) => void run(f)} /> },
  ];

  const pickbar = lining && (<div className="dc-pickbar lu" role="group" aria-label={lineDay ? `Plan ${dayName(lineDay, day).toLowerCase()}` : "Line up"}>
          <p><b>{lineDay ? `Plan ${dayName(lineDay, day).toLowerCase()}` : "Line up"}</b> · search, or tap blocks and No set time below, in the order you'll do them</p>
          {lineDay && <div className="lu-from" role="group" aria-label="Starting at"><span>From</span><button type="button" aria-label="30 min earlier" disabled={lineStart <= 5 * 60} onClick={() => setLineStart(lineStart - 30)}>−</button><b>{hm(lineStart)}</b><button type="button" aria-label="30 min later" disabled={lineStart >= 21 * 60} onClick={() => setLineStart(lineStart + 30)}>+</button></div>}
          <TaskSearch pool={(lineDay ? dayPool : pool).filter((x) => !lining.some((e) => e.key === x.key))} value={lq} onChange={setLq} autoFocus={!lining.length}
            onPick={(x) => lineAdd(toLine(x))} onEnter={(w) => lineAdd({ key: `n:${w.toLowerCase()}`, title: w, dur: 30, cat: catOf(w) })}
            placeholder="Search a task, habit, or type a new one…" label="Add to the line-up" newLabel={(w) => `Add “${w}”`} />
          {lining.length > 0 && <ol className="lu-list">{lining.map((e, k) => (
            <li key={e.key} style={{ "--c": e.item ? ncOf(e.item) : ncOf({ cat: e.cat, title: e.title }) } as React.CSSProperties}>
              <span className="lu-n">{k + 1}</span>
              <span className="lu-t"><b>{e.title}</b><small>{hm(lineAt[k] % 1440)}–{hm((lineAt[k] + e.dur) % 1440)}</small></span>
              <span className="lu-len">
                <button type="button" aria-label={`${e.title}: 15 min shorter`} disabled={e.dur <= 15} onClick={() => setLining((l) => l!.map((x, j) => (j === k ? { ...x, dur: Math.max(15, x.dur - 15) } : x)))}>−</button>
                <em>{dur(e.dur)}</em>
                <button type="button" aria-label={`${e.title}: 15 min longer`} onClick={() => setLining((l) => l!.map((x, j) => (j === k ? { ...x, dur: Math.min(480, x.dur + 15) } : x)))}>+</button>
              </span>
              {k > 0 && <button type="button" className="lu-x" aria-label={`Move up: ${e.title}`} onClick={() => setLining((l) => { const n = [...l!]; [n[k - 1], n[k]] = [n[k], n[k - 1]]; return n; })}>↑</button>}
              <button type="button" className="lu-x" aria-label={`Take off: ${e.title}`} onClick={() => setLining((l) => l!.filter((_, j) => j !== k))}>✕</button>
            </li>))}
          </ol>}
          <div className="dv-btns">
            {lineDay ? <button type="button" className="pill-btn hi" disabled={!lining.length || busy}
              onClick={() => { const order = lining, d = lineDay, from = lineStart, fixed = (viewItems ?? []).filter((i) => i.start != null && i.state !== "skipped" && !order.some((e) => e.item?.id === i.id)).map((i) => ({ start: i.start!, dur: i.dur }));
                setLining(null); setLineDay(null); void run(async () => { try { await tempoPlanDay(order, d, from, fixed); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } }); }}>
              {`Plan ${dayName(lineDay, day).toLowerCase()} from ${hm(lineStart)}`}</button> : <>
            {!running && <button type="button" className="pill-btn hi" disabled={!lining.length || busy}
              onClick={() => { const order = lining; setLining(null); void run(() => lineUpAll(order, nowMin, true, t.items)); }}>
              {lining.length ? `Start ${short(lining[0].title)}` : "Start"}</button>}
            <button type="button" className={`pill-btn${running ? " hi" : ""}`} disabled={!lining.length || busy}
              onClick={() => { const order = lining; setLining(null); void run(() => lineUpAll(order, lineFrom, false, t.items)); }}>
              {running ? `Line up after this · ${hm(lineFrom % 1440)}` : `Plan from ${hm(lineFrom % 1440)}`}</button>
            </>}
            <button type="button" className="pill-btn" onClick={() => { setLining(null); setLineDay(null); }}>Cancel</button>
          </div>
        </div>);
  return (<>
    <section className="card dcard dv-now yd-top t3-hero" style={{ "--c": heroC } as React.CSSProperties} aria-label="Your day" data-mode={running ? "running" : morning ? "morning" : "next"}>
      {/* Doing now (owner, 2 Dec: "a part that says doing now: TASK") — what, how long is left, Done */}
      {running && <section className="yd-nc" style={{ "--nc": nc } as React.CSSProperties} data-state={paused ? "break" : timer && timer.left < 0 ? "over" : "running"} aria-label="Doing now">
        <div className="yd-nc-top">
          <span className="dv-lab dv-on">{paused ? `On a break · ${breakMin}${paused.plannedMin ? ` of ${paused.plannedMin}` : ""} min` : "Doing now"}{runRuns && runRuns.nth > 1 ? ` · ${ordinal(runRuns.nth)} run` : ""}</span>
          <span className="yd-nc-range">{clockOf(running.from)}{planEnd != null && timer ? `–${hm(planEnd % 1440)}` : ""}</span>
        </div>
        <button type="button" className="yd-nc-title" onClick={() => (runningTempo ? openEdit(runningTempo.id) : setFocusOn(running.id))} aria-label={`${running.title}: edit`}><h1>{running.title}</h1></button>
        {/* owner, 3 Dec: "if i click on timer it should bring up focus" */}
        <button type="button" className="yd-big" onClick={() => setFocusOn(running.id)} aria-label="Focus mode"><b>{timer ? hmm(Math.abs(timer.left)) : hmm(inMin)}</b><span>{timer ? (timer.left < 0 ? `over · planned ${hmm(timer.total)}` : `left of ${hmm(timer.total)}`) : "so far · no end set"}</span></button>
        {timer && <div className="yd-bar" data-over={timer.left < 0 || undefined}><i style={{ width: `${Math.round(timer.pct * 100)}%` }} /></div>}
        {runningTempo && <StepsNow item={runningTempo} onPut={(st) => void run(async () => { try { await tempoSteps(runningTempo, st); return null; } catch (e) { return String(e); } })} />}
        {(liveBpm != null || (runRuns && runRuns.nth > 1)) && <div className="yd-nc-chips">
          {liveBpm != null && <span><Heart /> {liveBpm}</span>}
          {runRuns && runRuns.nth > 1 && <span>{dur(runRuns.total)} all runs</span>}
        </div>}
        {/* owner, 3 Dec: "keep done, change not finished to break" — Done ends it; a second run is just starting it again */}
        <div className="dv-btns">
          {paused && runningTempo ? <button type="button" className="pill-btn hi" disabled={busy} onClick={() => void run(() => backNow(runningTempo))}>Back to it</button>
            : <button type="button" className="pill-btn hi" disabled={busy} onClick={() => void run(() => finishNow(runningTempo))}>Done</button>}
          {runningTempo && !paused && <button type="button" className="pill-btn tint" disabled={busy} onClick={() => void run(() => breakNow(runningTempo, 10))} aria-label="Break, 10 min">Break</button>}
          {paused && runningTempo && <button type="button" className="pill-btn tint" disabled={busy} onClick={() => void run(() => finishNow(runningTempo))}>Done</button>}
        </div>
        {/* PLAN 254 (owner, 4 Dec: "options to do something else, break, done"): a quiet row under Done / Break */}
        <button type="button" className="t5-b yd-else" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>{sheet ? "Close" : "Something else"}</button>
      </section>}
      {!running && morning && <MorningCard item={morning} miss={morning.recurrenceId ? miss[morning.recurrenceId] : undefined} busy={busy} onStart={() => startItem(morning)}
        onNotToday={() => void run(async () => { try { await tempoSkip(morning.id); return null; } catch (e) { return String(e); } })}
        onSteps={(st) => void run(async () => { try { await tempoSteps(morning, st); return null; } catch (e) { return String(e); } })} onEdit={() => openEdit(morning.id)} />}
      {!running && !morning && <StartNextCard picks={picks} chosen={chosen} onChoose={setChosen} free={free} miss={miss} busy={busy} sheet={sheet} empty={tempoOn ? undefined : t.bring ? "Bring your Tempo plan over in Settings (once), or start something now." : "Sign in to Tempo in Settings for your plan, or start something now."} onStart={startItem} onEdit={(id) => openEdit(id)} onSheet={() => setSheet(!sheet)} />}
      {sheet && <DoingSheet entries={entries} planned={planned} onPick={(w, c, l) => void run(() => logDoing(w, c, t.items, l == null ? undefined : l === "open" ? 60 : l, l === "open"))} />}
      {err && <p className="err">{err}</p>}
      {/* the one thing that needs you */}
      {spots.length ? <SpotCard s={spots[0]} onAdd={() => void run(() => addSpotted(SPOT_NAME[spots[0].kind], spots[0].from, spots[0].to))} onOther={() => { setPast({ from: spots[0].from, to: spots[0].to }); skip(spots[0].id); }} onNo={() => skip(spots[0].id)} />
        : null}
    </section>
    {t.shift && <p className="yd-shift" role="status"><span>Moved {[...t.shift.moved.slice(0, 3).map((m) => `${short(m.title)} → ${hm(m.to)}`), ...t.shift.off.slice(0, 2).map((o) => `${short(o)} → no set time`)].join(" · ")}{t.shift.moved.length + t.shift.off.length > 5 ? " …" : ""}</span><button type="button" aria-label="Close" onClick={dismissShift}>✕</button></p>}

    {/* the day, right under the card (PLAN 248; owner, 3 Dec: "remove the day line, i need the collapseble calendar view,
        similar stylle as tempo had it … it was hiding behind a small text. Keep it but make it more visible"): one bar —
        the date with how much of the day is done round it, how many blocks, what's next — that opens Tempo's calendar */}
    {tempoOn && <QuickAdd pool={pool} now={now} today={day} nextFree={Math.round(nextFree(blocks, dayStart, now) / 5) * 5} busy={busy}
      onPlace={(it, m) => void run(async () => { try { if (m == null) await tempoNoTime(it); else await tempoPlace(it, m); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } })}
      onAdd={(title, m, l, d, c) => void run(async () => { try { await tempoPlan(title, c, m, l, d); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } })} />}
    <div className="yd-line-add" role="group" aria-label="Add to the day">
      {/* 5 Dec: "remove what i did (i can just click the no task part and add)": the calendar's empty past time adds it */}
      {!tempoOn && <button type="button" className="t3-pill" aria-expanded={!!past} onClick={() => setPast(past ? null : { from: Math.floor((now - 60 * MIN) / (15 * MIN)) * 15 * MIN, to: Math.floor(now / (5 * MIN)) * 5 * MIN })}>+ What I did</button>}
      {tempoOn && <button type="button" className="t3-pill" aria-expanded={planning} onClick={() => { setPlanDay(null); setPlanStart(null); setPlanKind("remind"); setPlanning(!planning); }}>+ Reminder</button>}
      {tempoOn && <button type="button" className="t3-pill" aria-expanded={habitsOpen} onClick={() => setHabitsOpen(!habitsOpen)}>Habits</button>}
      {tempoOn && <button type="button" className="t3-pill" aria-expanded={lineDay != null} onClick={() => (lineDay ? (setLining(null), setLineDay(null), setView(null)) : planTomorrow())}>Plan tomorrow</button>}
      {tempoOn && <button type="button" className="t3-pill" aria-expanded={lining != null && !lineDay} onClick={() => (lining && !lineDay ? setLining(null) : startLining())}>Line up</button>}
    </div>
    <section className={`t3-sec yd-col t3-day t3-cal${calShown ? " open" : ""}`} aria-label="The day">
      <button type="button" className="t3-calbar" aria-expanded={calShown} onClick={toggleCal}
        aria-label={`Your day: ${calSay.replace(/ · /g, ", ")}. ${calShown ? "Close" : "Open"} the calendar`}>
        <span className="t3-calic" aria-hidden="true">
          <svg viewBox="0 0 44 44" width="44" height="44"><circle cx="22" cy="22" r="19.5" fill="none" stroke="#ffffff14" strokeWidth="3" />
            {dayPct > 0 && <circle cx="22" cy="22" r="19.5" fill="none" stroke="var(--ok)" strokeWidth="3" strokeLinecap="round" transform="rotate(-90 22 22)" strokeDasharray={`${(dayPct * 122.5).toFixed(1)} 123`} />}</svg>
          <span><small>{new Date(now).toLocaleDateString("en-GB", { month: "short" })}</small><b>{new Date(now).getDate()}</b></span>
        </span>
        <span className="t3-calw"><b>{calHead}</b><small>{calBits.map((x, k) => <span key={k} data-miss={x.miss || undefined}>{k ? " · " : ""}{x.t}</span>)}</small></span>
        <span className="t3-chev" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg></span>
      </button>
      {past && <PastForm key={`${past.from}${past.what ?? ""}`} entries={entries} init={past} onClose={() => setPast(null)} onSave={(w, a, z) => { setPast(null); void run(() => addPast(w, catOf(w), a, z)); }} />}
      {planning && <PlanForm key={`${planDay ?? day}${planStart ?? ""}${planKind}`} kind0={planKind} at={planStart} start={planStart ?? nextFree(blocks, dayStart, now)} today={day} day={planDay ?? day} onClose={() => setPlanning(false)} pool={pool}
        onPlace={(it, m) => void run(async () => { try { if (m == null) await tempoNoTime(it); else await tempoPlace(it, m); setPlanning(false); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } })}
        onAdd={(title, m, l, d, c, o) => void run(async () => { try {
          // 5 Dec: "add the option to make ts a habit" — it repeats from that day; fixed: the day flows around it
          if (o.repeat !== "once") await addHabit({ title, category: c ?? catOf(title), atMin: m, durMin: l, pattern: o.repeat, weekdays: [], locked: o.fixed }, new Date(`${d}T12:00:00`).getTime());
          else await tempoPlan(title, c ?? catOf(title), m, l, d, o.fixed);
          setPlanning(false); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } })}
        onRemind={(text, d, m) => void run(async () => { try { await tempoRemind(text, d, m); setPlanning(false); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } })} />}
      {calShown && <div className="t3-calbody">
        {tempoOn && <div className="yd-daynav" role="group" aria-label="Which day">
          <button type="button" aria-label="The day before" disabled={!viewDay} onClick={() => setView(viewDay ? (addDays(viewDay, -1) === day ? null : addDays(viewDay, -1)) : null)}>‹</button>
          <button type="button" className="yd-dayname" onClick={() => setView(null)} aria-label="Back to today">{viewDay ? dayName(viewDay, day) : "Today"}<small>{new Date(`${viewDay ?? day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</small></button>
          <button type="button" aria-label="The next day" disabled={viewDay != null && viewDay >= addDays(day, 14)} onClick={() => setView(addDays(viewDay ?? day, 1))}>›</button>
        </div>}
        {viewDay && lineDay === viewDay && pickbar}
        {viewDay ? <OtherDay day={viewDay} items={viewItems} entries={entries} now={now} reminders={(t.reminders ?? []).filter((r) => r.day === viewDay && !r.doneAt)} color={(b) => ncOf(b)}
          onTap={(id) => openEdit(id)} onMove={(id, m) => void run(async () => { try { await tempoMove(id, m); return null; } catch (e) { return String(e); } })}
          pick={lining && lineDay === viewDay ? lining.map((e) => e.item?.id ?? e.key) : null} onPick={pickLine}
          onFree={(m) => { setPlanKind("block"); setPlanStart(m); setPlanDay(viewDay); setPlanning(true); requestAnimationFrame(() => document.querySelector(".dv-planform")?.scrollIntoView({ block: "center", behavior: "smooth" })); }} /> : <>
        {/* behind you, on one line: what got done, and what was missed in red — tap one to fix it */}
        {(doneToday.length > 0 || missed.length > 0) && <div className="yd-past" role="group" aria-label="Behind you">
          {doneToday.length > 2 && <span className="yd-pd">✓ {doneToday.length - 2} more</span>}
          {doneToday.slice(-2).map((b) => <button key={b.id} type="button" className="yd-pd" disabled={!b.tempoId} onClick={() => openEdit(b.tempoId)}>✓ {short(b.title)} <small>{clockOf(b.from)}</small></button>)}
          {missShow.map((i) => <button key={i.id} type="button" className="yd-pm" onClick={() => openEdit(i.id)} aria-label={`Missed: ${i.title}, ${i.from === "today" ? `was ${hm(i.start!)}` : `${i.day} ${hm(i.start!)}`}`}>✕ {short(i.title)} <small>{i.from === "today" ? hm(i.start!) : `${i.day === addDays(day, -1) ? "yesterday" : new Date(`${i.day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short" })} ${hm(i.start!)}`}</small></button>)}
          {missed.length > 2 && !missOpen && <button type="button" className="linkish" onClick={() => setMissOpen(true)}>{missed.length - 2} more missed ›</button>}
          {missed.length > 0 && <span className="yd-hint">tap to fix</span>}
        </div>}
        {lining && !lineDay && pickbar}
        {(tempoOn || blocks.length > 0) && <DayCal blocks={blocks} dayStart={dayStart} now={now} runEnd={runEnd} missed={missedIds} sleep={sleep ? { start: sleep.start, end: sleep.end } : null} loose={loose}
          open bar onToggle={toggleCal} onTap={(id) => openEdit(id)} color={(b) => ncOf(b)}
          onMove={tempoOn ? (id, m) => { const it = findItem(id); if (it) void run(async () => { try { await tempoPlace(it, m); return null; } catch (e) { return String(e); } }); } : undefined}
          pick={lining ? lining.map((e) => e.item?.id ?? e.key) : null}
          onPick={pickLine}
          onFree={!tempoOn ? undefined : (m) => { setPlanKind("block"); setPlanStart(m); setPlanDay(null); setPlanning(true); requestAnimationFrame(() => document.querySelector(".dv-planform")?.scrollIntoView({ block: "center", behavior: "smooth" })); }}
          onPast={(a, z) => { setPast({ from: dayStart + Math.max(a, z - 60) * MIN, to: dayStart + z * MIN }); requestAnimationFrame(() => document.querySelector(".dv-past")?.scrollIntoView({ block: "center", behavior: "smooth" })); }} />}
        {!nextRows.length && !running && !picks.length && tempoOn && <p className="t3-quiet">Nothing else planned today.</p>}
        {!tempoOn && !blocks.length && <p className="t3-quiet">Nothing on the calendar yet. + What I did, below the add box, puts it here.</p>}
        </>}
      </div>}
      {!tempoOn && <p className="yd-empty">{t.moving ? "Bringing your Tempo plan over…" : t.bring ? <>Your plan lives here now — <a href="#settings">bring Tempo over in Settings</a>, once.</> : "Sign in to Tempo in Settings for your plan, or start something above."}</p>}
    </section>
    {after?.(nowMin < 15 * 60 ? recLines : extraRecs, dayAsks)}
    {habitsOpen && <div className="es-wrap" role="presentation">
      <button type="button" className="es-back" aria-label="Close habits" onClick={() => setHabitsOpen(false)} />
      <section className="es th-sheet" role="dialog" aria-label="Habits"><div className="es-grab" aria-hidden="true" /><TempoHabits sheet onClose={() => setHabitsOpen(false)} /></section>
    </div>}
    {editItem && <EditSheet item={editItem} items={t.items} intervals={intervals} now={now} nowMin={nowMin} today={day} busy={busy} run={(f) => void run(f)} onClose={() => setEditId(null)}
      cats={cats} habit={editItem.recurrenceId ? recs.find((r) => r.id === editItem.recurrenceId) : undefined} missed={missed.some((m) => m.id === editItem.id)} />}
  </>);
}

const FOCUS_KEY = "healthos.focus", CAL_KEY = "healthos.day.cal", MORNING_KEY = "healthos.morning.placed";
const dayName = (d: string, today: string) => d === addDays(today, 1) ? "Tomorrow" : new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long" });

/** Another day on the calendar (PLAN 250): its blocks, habits included; drag to move, tap free time to plan there. */
function OtherDay({ day, items, entries, now, reminders, color, onTap, onMove, onFree, pick, onPick }: { day: string; items: TempoItem[] | null; entries: Parameters<typeof dayBlocks>[1]; now: number;
  reminders: { id: string; text: string; timeMin: number | null }[]; color: (b: Block) => string; onTap: (id: string | undefined) => void; onMove: (id: string, m: number) => void; onFree: (m: number) => void;
  /** Plan tomorrow's line-up: a tap numbers a block or a chip */ pick?: string[] | null; onPick?: (id: string) => void }) {
  const dayStart = new Date(`${day}T00:00:00`).getTime();
  const blocks = useMemo(() => dayBlocks(items ?? [], entries, day, now), [items, entries, day, now]);
  // No set time as chips (owner, 5 Dec: "these should be clickable and addable to the day"): tap to edit (any day), hold and drag into the day
  const loose: Loose[] = (items ?? []).filter((i) => i.start == null && i.state === "planned" && i.kind !== "buffer").map((i) => ({ id: i.id, title: i.title, dur: i.dur, color: colorOf({ cat: i.category ?? "", title: i.title, state: "plan" }) }));
  if (items == null) return <p className="t3-quiet">Loading…</p>;
  return (<>
    {reminders.length > 0 && <p className="yd-rems">Reminders: {reminders.map((r) => `${r.text}${r.timeMin != null ? ` ${hm(r.timeMin)}` : ""}`).join(" · ")}</p>}
    <DayCal other blocks={blocks} dayStart={dayStart} now={now} runEnd={null} missed={new Set()} sleep={null} loose={loose} open bar onToggle={() => undefined}
      onTap={onTap} color={color} onMove={onMove} pick={pick ?? null} onPick={onPick ?? (() => undefined)} onFree={onFree} />
    {!blocks.length && <p className="t3-quiet">Nothing planned yet — tap the calendar or add a task above.</p>}
  </>);
}
const short = (t: string) => (t.length < 18 ? t : `${t.slice(0, 16)}…`);

/** Focus (idea 9): just the block and its time; everything else waits. */
function FocusView({ title, leftMin, inMin, total, bpm, onLeave, onDone }: { title: string; leftMin: number | null; inMin: number; total: number | null; bpm: number | null; onLeave: () => void; onDone: () => void }) {
  const L = 2 * Math.PI * 96, frac = total ? Math.min(1, inMin / total) : 0;
  return (
    <div className="dv-focus" role="dialog" aria-label="Focus">
      <span className="dv-lab dv-on">Focus</span>
      <div className="dv-focus-mid">
        <span className="dv-focus-title">{title}</span>
        <div className="dv-focus-ring">
          <svg viewBox="0 0 220 220" aria-hidden="true"><circle cx="110" cy="110" r="96" fill="none" stroke="var(--c-card)" strokeWidth="8" /><circle cx="110" cy="110" r="96" fill="none" stroke="var(--ok)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(L * frac).toFixed(1)} ${L.toFixed(1)}`} transform="rotate(-90 110 110)" /></svg>
          <b>{leftMin != null ? hmm(leftMin) : hmm(inMin)}</b>
        </div>
        <small>{leftMin != null ? "left" : "so far"}{bpm != null ? ` · ♥ ${bpm}` : ""}</small>
      </div>
      <div className="dv-btns"><button type="button" className="pill-btn hi" onClick={onDone}>Done</button><button type="button" className="pill-btn" onClick={onLeave}>Leave focus</button></div>
      <small className="dv-focus-note">Nothing else shows until you leave. Heart rate is still counted.</small>
    </div>
  );
}

function DoingSheet({ entries, onPick, planned }: { entries: Parameters<typeof doingChoices>[0]; onPick: (what: string, cat: string, len: number | "open" | null) => void; planned: { title: string; cat: string; at: string }[] }) {
  // untouched, a planned block keeps its own length (owner, 2 Dec: "idk why gym is only 25 min"); 25 is for new things
  const [q, setQ] = useState(""), [len, setLen] = useState<number | "open">(25), [picked, setPicked] = useState(false);
  const pick = (w: string, c: string) => onPick(w, c, picked ? len : null);
  const f = q.trim().toLowerCase();
  const plan = planned.filter((p) => !f || p.title.toLowerCase().includes(f)).slice(0, 4);
  const choices = doingChoices(entries, 15).filter((c) => !planned.some((p) => p.title.toLowerCase() === c.what.toLowerCase()) && (!f || c.what.toLowerCase().includes(f))).slice(0, f ? 9 : 9);
  const exact = f && [...plan.map((p) => p.title), ...choices.map((c) => c.what)].some((w) => w.toLowerCase() === f);
  return (
    <div className="dv-sheet">
      <input className="dv-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search or type what you're doing…" aria-label="Doing, in your words" maxLength={60} onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) pick(q.trim(), catOf(q)); }} />
      <LengthPick value={len} onChange={(v) => { setLen(v); setPicked(true); }} />
      {plan.length > 0 && <div className="dv-grid dv-plan" role="group" aria-label="From your plan">{plan.map((p) => <button key={p.title} type="button" data-cat={p.cat} onClick={() => pick(p.title, p.cat)}><b>{p.title}</b><small>plan · {p.at}</small></button>)}</div>}
      <div className="dv-grid" role="group" aria-label="What are you doing">
        {choices.map((c) => <button key={c.what} type="button" data-cat={catOf(c.what)} onClick={() => pick(c.what, c.cat)}><span className="dv-t">{c.what}</span></button>)}
        {f && !exact && <button type="button" className="dv-new" onClick={() => pick(q.trim(), catOf(q))}>+ “{q.trim()}”</button>}
      </div>
    </div>
  );
}

/** "+ What I did": something already done, with when — a search of the usual things, or your own words. */
function PastForm({ entries, init, onSave, onClose }: { entries: Parameters<typeof doingChoices>[0]; init: { what?: string; from: number; to: number }; onSave: (what: string, from: number, to: number) => void; onClose: () => void }) {
  const [what, setWhat] = useState(init.what ?? ""), [a, setA] = useState(clockOf(init.from)), [z, setZ] = useState(clockOf(init.to));
  const day0 = new Date(init.to); day0.setHours(0, 0, 0, 0);
  const ms = (t: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t); return m ? day0.getTime() + (+m[1] * 60 + +m[2]) * MIN : null; };
  const from = ms(a), to = ms(z), ok = what.trim() && from != null && to != null && to > from && to <= Date.now() + MIN;
  const f = what.trim().toLowerCase(), sugg = doingChoices(entries, 15).filter((c) => !f || (c.what.toLowerCase().includes(f) && c.what.toLowerCase() !== f)).slice(0, 6);
  return (
    <form className="dv-past" onSubmit={(e) => { e.preventDefault(); if (ok) onSave(what.trim(), from!, to!); }}>
      <input autoFocus value={what} onChange={(e) => setWhat(e.target.value)} placeholder="What: outside, work, gaming…" aria-label="What you did" maxLength={60} />
      {sugg.length > 0 && <div className="dv-chips-pick">{sugg.map((c) => <button key={c.what} type="button" data-cat={catOf(c.what)} onClick={() => setWhat(c.what)}>{c.what}</button>)}</div>}
      <div className="dv-planrow"><label>from <input type="time" value={a} onChange={(e) => setA(e.target.value)} aria-label="From" /></label><label>till <input type="time" value={z} onChange={(e) => setZ(e.target.value)} aria-label="Till" /></label></div>
      <div className="dv-btns"><button type="submit" className="pill-btn hi" disabled={!ok}>Add to the day</button><button type="button" className="pill-btn" onClick={onClose}>Cancel</button></div>
    </form>
  );
}

/** "+ Plan": a block — its name, which day, when, how long — or a reminder (PLAN 240 item 5: "planning tomorrow / the
 *  week"). Into Tempo. */
function PlanForm({ start, at, today, day: day0, kind0 = "block", pool, onAdd, onPlace, onRemind, onClose }: { start: number; /** a time tapped on the calendar */ at?: number | null; kind0?: "block" | "remind"; today: string; day: string; pool: Sugg[]; onAdd: (title: string, startMin: number | null, durMin: number, day: string, cat: string | undefined, o: { repeat: "once" | "daily" | "weekdays"; fixed: boolean }) => void; onPlace: (it: TempoItem, startMin: number | null) => void; onRemind: (text: string, day: string, timeMin: number | null) => void; onClose: () => void }) {
  const [picked, setPicked] = useState<Sugg | null>(null);
  const [title, setTitle] = useState(""), [t, setT] = useState(day0 === today || at != null ? hm(start) : "09:00"), [len, setLen] = useState(30), [loose, setLoose] = useState(false);
  const [kind, setKind] = useState<"block" | "remind">(kind0), [day, setDay] = useState(day0);
  const [repeat, setRepeat] = useState<"once" | "daily" | "weekdays">("once"), [fixed, setFixed] = useState(false);
  const min = (() => { const m = /^(\d{1,2}):(\d{2})$/.exec(t); return m ? +m[1] * 60 + +m[2] : null; })();
  const tmr = addDays(today, 1), dayWord = day === today ? "today" : day === tmr ? "tomorrow" : new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });
  const ok = !!title.trim() && /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= today && (loose || min != null);
  const pick = (x: Sugg) => { setTitle(x.title); setPicked(x); if (kind === "block") setLen(x.dur); };
  const moving = kind === "block" && picked?.item && picked.title === title && day === today ? picked.item : null; // already in Tempo: it moves, no copy
  return (
    <form className="dv-planform" onSubmit={(e) => { e.preventDefault(); if (!ok) return; if (kind === "remind") onRemind(title.trim(), day, loose ? null : min); else if (moving) onPlace(moving, loose ? null : min); else onAdd(title.trim(), loose ? null : min, len, day, picked?.title === title ? picked.cat : undefined, { repeat, fixed: fixed && !loose }); }}>
      <div className="yd-kind" role="radiogroup" aria-label="Plan a">
        <button type="button" role="radio" aria-checked={kind === "block"} onClick={() => setKind("block")}>Block</button>
        <button type="button" role="radio" aria-checked={kind === "remind"} onClick={() => setKind("remind")}>Reminder</button>
      </div>
      {kind === "remind" ? <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Remind me to… call the bank, buy oats" aria-label="Remind me to" maxLength={240} />
        : <TaskSearch pool={pool} value={title} onChange={(v) => setTitle(v)} onPick={pick} autoFocus placeholder="Search or type: thesis, gym, call mum…" label="What to plan" />}
      {moving && <small className="yd-moving">Already in your plan ({picked!.sub}) — it moves here, no copy.</small>}
      <div className="dv-planrow yd-days" role="group" aria-label="Which day">
        <button type="button" aria-pressed={day === today} onClick={() => setDay(today)}>Today</button>
        <button type="button" aria-pressed={day === tmr} onClick={() => setDay(tmr)}>Tomorrow</button>
        <input type="date" value={day} min={today} onChange={(e) => setDay(e.target.value)} aria-label="Day" />
      </div>
      <div className="dv-planrow">
        {/* PLAN 241: or no set time — a block waits in No set time; a reminder with no time comes in the morning */}
        <button type="button" className="yd-loose" aria-pressed={loose} onClick={() => setLoose(!loose)}>{loose ? (kind === "remind" ? "Any time that day" : "No set time") : "At a time"}</button>
        {!loose && <input type="time" value={t} onChange={(e) => setT(e.target.value)} aria-label="Starts at" />}
        {kind === "block" && <div className="dv-lens" role="radiogroup" aria-label="How long">{[15, 30, 45, 60, 90, 120].map((l) => <button key={l} type="button" role="radio" aria-checked={len === l} onClick={() => setLen(l)}>{l < 60 ? `${l}m` : `${l / 60}h`.replace(".5h", "½h")}</button>)}
          <MinInput label="How long, minutes" live value={[15, 30, 45, 60, 90, 120].includes(len) ? null : len} on={![15, 30, 45, 60, 90, 120].includes(len)} onSet={setLen} /></div>}
      </div>
      {kind === "block" && !moving && <div className="dv-planrow yd-rep" role="group" aria-label="Repeats">
        <span>Repeats</span>
        {([["once", "Once"], ["daily", "Every day"], ["weekdays", "Weekdays"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={repeat === k} onClick={() => setRepeat(k)}>{l}</button>)}
      </div>}
      {kind === "block" && !loose && !moving && <div className="dv-planrow yd-rep" role="group" aria-label="Fixed time">
        <button type="button" className="yd-fixed" aria-pressed={fixed} onClick={() => setFixed(!fixed)}>{fixed ? "Fixed time · the day flows around it" : "Fixed time"}</button>
      </div>}
      <div className="dv-btns"><button type="submit" className="pill-btn hi" disabled={!ok}>{kind === "block" && !moving && repeat !== "once" ? `Add habit · ${repeat === "daily" ? "every day" : "weekdays"}` : kind === "remind" ? `Remind me ${dayWord}` : moving ? (loose ? "Keep it in No set time" : `Put it at ${t}`) : loose ? (day === today ? "Add to No set time" : `Add to ${dayWord}, no set time`) : day === today ? "Add to the day" : `Add to ${dayWord}`}</button><button type="button" className="pill-btn" onClick={onClose}>Cancel</button></div>
    </form>
  );
}

/** A block the band spotted (idea 6): one tap adds it, one tap waves it off. */
function SpotCard({ s, onAdd, onNo, onOther }: { s: Spot; onAdd: () => void; onNo: () => void; onOther: () => void }) {
  return (
    <section className="dv-ask dv-spot" aria-label="Spotted">
      <div className="dv-ask-top"><span>Looks like a <b>{SPOT_NAME[s.kind].toLowerCase()}</b>, {clockOf(s.from)}–{clockOf(s.to)}</span></div>
      <small>{[s.steps ? `${s.steps.toLocaleString("en-GB")} steps` : null, s.bpm != null ? `${s.bpm} bpm avg` : null, "from your band"].filter(Boolean).join(" · ")}</small>
      <div className="dv-btns"><button type="button" className="pill-btn hi" onClick={onAdd}>Add it</button><button type="button" className="pill-btn" onClick={onOther}>Something else</button><button type="button" className="pill-btn" onClick={onNo}>No</button></div>
    </section>
  );
}
