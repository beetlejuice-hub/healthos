/**
 * Your day, on Today (PLAN 235; owner, 1 Dec: "i dont like that we have 2 today pages. lets just keep the original layout
 * but w remade stuff … make it real easy for me to start, end, and select task … the prototyped day timeline was nice,
 * make it collapsable … the arch … from left (morning) - middle (midday, top point of arch), then night … fun, creative
 * and visual" + "add a quick custom button where i can search or add a task what i did"). One card at the top of Today:
 * the waking day as the sun's path (lib/arch) — the plan on the outer band, what happened on the inner one in its
 * colour, the phone in coral, the sun (the moon after dark) at now — with what you're doing inside it; Done / Switch /
 * Focus, or Start, or one tap on what's happening; Next and "+ What I did"; the one thing that needs you (drifting, a
 * block that just ended, a block the band spotted); and the day as a list, folded, with + Plan. Tempo is inside: every
 * start, end and plan goes into Tempo's own database.
 */

import React, { useEffect, useMemo, useState, type ReactNode } from "react";
import { useBand } from "../lib/band-client";
import { ASK_WORDS, catOf, contextOf, dayBlocks, doingChoices, nextFree, pendingCheck, type Block } from "../lib/dayline";
import { addPast, addSpotted, backNow, breakNow, finishNow, logDoing, partialNow, startBlock } from "../lib/dayactions";
import { onBreak, ordinal, runsOf, timerOf } from "../lib/tasklog";
import { LengthPick } from "./TaskSheet";
import { DayDial, DialKey, type DialPlan } from "./DayDial";
import { GoalBars, MorningCard, Recommended, StartNextCard, type Bar, type Rec as RecLine } from "./TodayTop";
import { missCounts, morningOf, startNext, STEPS_GOAL, type Miss } from "../lib/startnext";
import { add, macrosOf, ZERO } from "../lib/nutrition";
import { EditSheet } from "./EditSheet";
import { setTimer } from "../lib/push/timer";
import { setAhead } from "../lib/push/behind";
import { syncPlan } from "../lib/push/client";
import { SPOT_NAME, spotBlocks, type Spot } from "../lib/spotted";
import { act, useStore } from "../lib/store";
import { dismissShift, loadHabits, loadLookBack, tempoExtend, tempoPlace, tempoPlan, tempoRemind, tempoSkip, tempoSteps, useTempoDay, type TempoCat } from "../lib/tempo-client";
import type { Rec } from "../lib/tempohabits";
import { ComingUp, Reminders } from "./DayPlan";
import { missedOf } from "../lib/missed";
import { nearReminders, reminderPushes } from "../lib/reminders";
import { setRemind } from "../lib/push/remind";
import { habitsToday, upNext } from "../lib/upnext";
import type { TempoItem } from "../lib/tempoday";
import { dur, hm, tempoNow } from "../lib/tempoday";
import { addDays, localDay } from "../lib/time";
import { colorOf } from "../lib/dial";
import { flowOf } from "../lib/flow";
import { driftOf, minutesIn, sessionsOf, usualOf, type Drift } from "../lib/phone";
import { phoneQuiet, sendPhonePack, setPhoneFocus, usePhone } from "../lib/phone-client";
import { helpsFor, notesOf } from "../lib/notes";

const SKIP_KEY = "healthos.day.skipped";
const MIN = 60_000;
const hmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
const clockOf = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** A small red heart (owner: "small details like the heart icon make it red"). */
export const Heart = () => <svg className="hos-heart" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.5-9.2C1 8 3.4 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.6 0 6 3.5 4.5 7.3C19.5 16.4 12 21 12 21z" fill="currentColor" /></svg>;

/**
 * @param lastNight last night's numbers: right under the morning card before noon, else after `mid`.
 * @param recs Today's own recommended lines (the caffeine cut-off), shown in the morning with the habit to plan.
 */
export function YourDay({ now, mid, lastNight, recs: extraRecs = [] }: { now: number; mid?: ReactNode; lastNight?: ReactNode; recs?: RecLine[] }) {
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
  const pending = pendingCheck(blocks, entries, now, skipped);
  const hr = band?.hr ?? [];
  const liveBpm = (() => { const last = hr[hr.length - 1]; return last && now - last[0] < 15 * MIN ? Math.round(last[1]) : null; })();
  // the phone (PLAN 232)
  const ph = usePhone();
  const phone = useMemo(() => (ph.key ? sessionsOf(ph.evs, now) : null), [ph.key, ph.evs, now]);
  const dayStart = new Date(`${day}T00:00:00`).getTime();
  const { line } = useMemo(() => (phone ? usualOf(phone, Array.from({ length: 14 }, (_, k) => new Date(`${addDays(day, -1 - k)}T00:00:00`).getTime()), now) : { line: 120 }), [phone, day, now]);
  const phoneToday = phone ? minutesIn(phone, dayStart, now, now) : null;
  const drift = phone ? driftOf(phone, now, { dayStart, line, quietUntil: ph.quiet }) : null;
  const helps = useMemo(() => helpsFor(["phone", "drift", "head", "focus"], notesOf(entries), 4), [entries]);
  useEffect(() => { if (ph.key) void sendPhonePack({ helps: helps.map((h) => h.text), line, block: running?.title ?? null }); }, [ph.key, helps, line, running?.title]);
  // blocks the band spotted (idea 6)
  const rhr = band?.rhr?.[day] ?? band?.rhr?.[addDays(day, -1)] ?? null;
  const spots = useMemo(() => (band ? spotBlocks({ steps: band.steps ?? [], hr: band.hr ?? [], rhr, taken: blocks, workouts, from: dayStart, now, dismissed: skipped }) : []), [band, rhr, blocks, workouts, dayStart, now, skipped]);
  const [focus, setFocus] = useState(() => { try { return localStorage.getItem(FOCUS_KEY); } catch { return null; } });
  const setFocusOn = (id: string | null) => { setFocus(id); try { if (id) localStorage.setItem(FOCUS_KEY, id); else localStorage.removeItem(FOCUS_KEY); } catch { /* private */ } void setPhoneFocus(id && runningTempo ? Date.now() + Math.max(5, (runningTempo.start ?? nowMin) + runningTempo.dur - nowMin) * MIN : id ? Date.now() + 60 * MIN : null); };
  useEffect(() => { if (focus && running && running.id !== focus) setFocusOn(null); }, [focus, running?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const planEnd = runningTempo ? (runningTempo.start ?? nowMin) + runningTempo.dur : null;
  const leftMin = planEnd != null ? Math.max(0, planEnd - nowMin) : null;
  const inMin = running ? Math.round((now - running.from) / MIN) : 0;
  const runPhone = running && phone ? minutesIn(phone, running.from, now, now) : null;
  const [planning, setPlanning] = useState(false), [past, setPast] = useState<{ what?: string; from: number; to: number } | null>(null);
  const run = async (f: () => Promise<string | null>) => { setBusy(true); setErr(await f()); setBusy(false); setSheet(false); };
  const skip = (id: string) => { const s = [...skipped, id].slice(-40); setSkipped(s); try { localStorage.setItem(SKIP_KEY, JSON.stringify(s)); } catch { /* private */ } };
  const planned = t.items.filter((i) => i.state === "planned" && i.kind !== "buffer").sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999)).map((i) => ({ title: i.title, cat: i.category, at: i.start != null ? hm(i.start) : "no time" }));
  const sleep = (band?.sleep ?? []).filter((x) => !x.nap && x.end > dayStart - 6 * 3600_000 && x.end <= now).sort((a, b) => b.end - a.end)[0];
  const tempoOn = t.status === "ok" || t.status === "error";
  // PLAN 237 (canvas A, "next on the arch"): what's next, the free time before it and what fits it; habits with their week
  const up = useMemo(() => upNext(t.items, nowMin, !!running || !!due), [t.items, nowMin, running, due]);
  const [doneDays, setDoneDays] = useState<Record<string, string[]>>({});
  const habitsKey = t.items.filter((i) => i.recurrenceId).map((i) => `${i.id}:${i.state}`).join();
  const [cats, setCats] = useState<TempoCat[]>([]), [recs, setRecs] = useState<Rec[]>([]);
  useEffect(() => { if (tempoOn) loadHabits().then((d) => { setDoneDays(d.done); setCats(d.cats); setRecs(d.habits); }, () => undefined); }, [tempoOn, habitsKey]);
  const habits = useMemo(() => habitsToday(t.items, doneDays, day), [t.items, doneDays, day]);
  // PLAN 244: each habit's last two weeks, for Start next's order (the ones he skips most climb)
  const [miss, setMiss] = useState<Record<string, Miss>>({});
  useEffect(() => { if (tempoOn) loadLookBack(now).then((d) => { if (d) setMiss(missCounts(d.items)); }, () => undefined); }, [tempoOn, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const goals = useStore((s) => s.goals), bedMinute = useStore((s) => s.settings.bedMinute);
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
  const [planDay, setPlanDay] = useState<string | null>(null);
  const planOn = (d: string) => { setPlanDay(d); setPlanning(true); requestAnimationFrame(() => document.querySelector(".dv-planform")?.scrollIntoView({ block: "center", behavior: "smooth" })); };

  // PLAN 243: the edit sheet — any block, from anywhere; Tempo's categories and habits for its chips
  const [editId, setEditId] = useState<string | null>(null);
  const findItem = (id: string) => t.items.find((i) => i.id === id) ?? (t.waiting ?? []).find((i) => i.id === id) ?? (t.left ?? []).find((i) => i.id === id) ?? null;
  const editItem = editId ? findItem(editId) : null;
  const openEdit = (id: string | null | undefined) => { if (id) setEditId(id); };
  const [missOpen, setMissOpen] = useState(false), [fillAt, setFillAt] = useState<number | null>(null);

  if (focus && running) return <FocusView title={running.title} leftMin={timer ? Math.max(0, timer.left) : leftMin} inMin={inMin} total={runningTempo?.dur ?? null} bpm={liveBpm} phoneIn={runPhone} onLeave={() => setFocusOn(null)} onDone={() => { setFocusOn(null); void run(() => finishNow(runningTempo)); }} />;

  // B's column (owner, 2 Dec: "I like B"): the day from now — what's behind on one line, then each block with the free
  // time between them as real slots, each showing what fits
  const habitIds = new Set(habits.map((h) => h.item.id));
  const later = t.items.filter((i) => i.state === "planned" && i.start != null && i.kind !== "buffer" && !i.alongside && !missedIds.has(i.id) && i.id !== due?.id && i.start + i.dur > nowMin)
    .sort((a, b) => a.start! - b.start!);
  const fitsFor = (len: number) => [...habits.filter((h) => !h.done && h.item.state === "planned" && (h.item.start == null || missedIds.has(h.item.id))).map((h) => h.item), ...waiting]
    .filter((i, k, a) => i.dur <= len && a.findIndex((x) => x.id === i.id) === k).slice(0, 4);
  const rows: ({ k: "gap"; from: number; to: number } | { k: "blk"; i: TempoItem })[] = [];
  let cur = running ? Math.max(nowMin, planEnd ?? nowMin) : due ? Math.max(nowMin, due.start! + due.dur) : nowMin;
  for (const i of later) { if (i.start! - cur >= 15) rows.push({ k: "gap", from: cur, to: i.start! }); rows.push({ k: "blk", i }); cur = Math.max(cur, i.start! + i.dur); }
  const doneToday = blocks.filter((b) => b.state === "done");
  const missShow = missOpen ? missed : missed.slice(0, 2);
  const week = (id: string) => habits.find((h) => h.item.id === id);
  const dialRun = running ? { title: running.title, leftMin: timer ? timer.left : null, totalMin: timer ? timer.total : null, inMin, paused: !!paused, color: ncOf(running),
    note: paused ? `Break · ${Math.round((now - paused.from) / MIN)}${paused.plannedMin ? ` of ${paused.plannedMin}` : ""} min` : runRuns && runRuns.nth > 1 ? `${ordinal(runRuns.nth)} run` : undefined } : null;
  // the plan as the morning meant it, for the dial's outer ring
  const dialPlan: DialPlan[] = t.items.filter((i) => i.kind !== "buffer" && !i.alongside && !i.parentId && (i.planStart ?? i.start) != null).map((i) => {
    const from = (i.planStart ?? i.start)!;
    return { id: i.id, title: i.title, cat: i.category, from, to: from + (i.planDur ?? i.dur), state: missedIds.has(i.id) ? "missed" : i.state === "planned" ? "plan" : i.state };
  });
  const plannedSoFar = dialPlan.reduce((a, p) => a + Math.max(0, Math.min(p.to, nowMin) - p.from), 0);
  const doneSoFar = Math.round(blocks.filter((b) => b.state === "done" || b.state === "running").reduce((a, b) => a + Math.max(0, (b.to ?? now) - Math.max(b.from, dayStart)), 0) / MIN);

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
  // today so far: the four bars (the observer effect); each only once there's something to read
  const food = entries.filter((e) => localDay(e.at) === day).reduce((a, e) => { const mm = macrosOf(e); return mm ? add(a, mm) : a; }, ZERO);
  const stepsToday = band?.steps?.length ? band.steps.filter(([ts]) => ts >= dayStart).reduce((a, [, , c]) => a + c, 0) : null;
  const wakeMin = sleep ? Math.round((sleep.end - dayStart) / MIN) : undefined;
  const bedMin = bedMinute < 6 * 60 ? bedMinute + 1440 : bedMinute;
  const bars: Bar[] = [
    { id: "p", label: "Protein", val: food.p, goal: goals.p, unit: "g", kind: "atLeast" },
    { id: "kcal", label: "Calories", val: food.kcal, goal: goals.kcal, unit: "kcal", kind: "atMost" },
    ...(stepsToday != null ? [{ id: "steps", label: "Steps", val: stepsToday, goal: STEPS_GOAL, unit: "", kind: "atLeast" as const,
      note: (g: number, st: string) => (st === "behind" ? `${g.toLocaleString("en-GB")} behind · about a ${Math.max(5, Math.round(g / 100 / 5) * 5)}-min walk` : null) }] : []),
    ...(phoneToday != null ? [{ id: "phone", label: "Phone", val: phoneToday, goal: line, unit: "min", kind: "atMost" as const,
      note: (g: number, st: string) => (st === "near" ? `${g} min to your line` : st === "over" ? `${g} min over your line` : null) }] : []),
  ];

  return (<>
    <section className="card dcard dv-now yd-top" aria-label="Your day" data-mode={running ? "running" : morning ? "morning" : "next"}>
      {/* PLAN 244 (owner: "dial is 2+3 as u chose"): while a block runs, the dial — the plan outside, what happened
          inside, the time left as a slice round the words */}
      {running && dialRun && <>
        <DayDial plan={dialPlan} blocks={blocks} sleep={sleep ? { start: sleep.start, end: sleep.end } : null} phone={phone} dayStart={dayStart} now={now} run={dialRun}
          onArc={(id) => openEdit(id)} onCentre={() => setFocusOn(running.id)} />
        <DialKey plannedMin={plannedSoFar} doneMin={doneSoFar} />
      </>}
      {running && <section className="yd-nc" style={{ "--nc": nc } as React.CSSProperties} data-state={paused ? "break" : timer && timer.left < 0 ? "over" : "running"} aria-label="Now">
        {(liveBpm != null || runPhone != null || flowOf(running, phone, now) != null) && <div className="yd-nc-chips">
          {liveBpm != null && <span><Heart /> {liveBpm}</span>}
          {runPhone != null && <span>phone {runPhone} min in it</span>}
          {flowOf(running, phone, now) != null && <span>flow {flowOf(running, phone, now)}%</span>}
          {runRuns && runRuns.nth > 1 && <span>{dur(runRuns.total)} all runs</span>}
        </div>}
        {timer && timer.left < 0 && !paused && runningTempo && <div className="yd-over">Time's up — <button type="button" className="linkish" onClick={() => void run(async () => { try { await tempoExtend(runningTempo, 10); return null; } catch (e) { return String(e); } })}>+10 min</button><button type="button" className="linkish" onClick={() => void run(async () => { try { await tempoExtend(runningTempo, 30); return null; } catch (e) { return String(e); } })}>+30</button></div>}
        <div className="dv-btns">
          {paused && runningTempo ? <button type="button" className="pill-btn hi" disabled={busy} onClick={() => void run(() => backNow(runningTempo))}>Back to it</button>
            : <button type="button" className="pill-btn hi" disabled={busy} onClick={() => void run(() => finishNow(runningTempo))}>Done</button>}
          {runningTempo && !paused && <button type="button" className="pill-btn" disabled={busy} onClick={() => void run(() => partialNow(runningTempo))}>Not finished</button>}
        </div>
        <div className="yd-small" role="group" aria-label="More for this task">
          {runningTempo && !paused && <button type="button" disabled={busy} onClick={() => void run(() => breakNow(runningTempo, 10))} aria-label="Break, 10 min">Break</button>}
          {runningTempo && !paused && <button type="button" disabled={busy} onClick={() => void run(async () => { try { await tempoExtend(runningTempo, 10); return null; } catch (e) { return String(e); } })} aria-label="10 more minutes">+10 min</button>}
          <button type="button" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>{sheet ? "Close" : "Switch"}</button>
          <button type="button" aria-label="Focus mode" onClick={() => setFocusOn(running.id)}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></svg>Focus</button>
          {runningTempo && <button type="button" aria-label="Edit: length, category, note, steps" onClick={() => openEdit(runningTempo.id)}>Edit</button>}
        </div>
      </section>}
      {!running && morning && <MorningCard item={morning} miss={morning.recurrenceId ? miss[morning.recurrenceId] : undefined} busy={busy} onStart={() => startItem(morning)}
        onNotToday={() => void run(async () => { try { await tempoSkip(morning.id); return null; } catch (e) { return String(e); } })}
        onSteps={(st) => void run(async () => { try { await tempoSteps(morning, st); return null; } catch (e) { return String(e); } })} onEdit={() => openEdit(morning.id)} />}
      {!running && !morning && <StartNextCard picks={picks} busy={busy} sheet={sheet} empty={tempoOn ? undefined : "Connect Tempo in Settings for your plan, or start something now."} onStart={startItem} onEdit={(id) => openEdit(id)} onSheet={() => setSheet(!sheet)} />}
      {t.shift && <p className="yd-shift" role="status"><span>Moved {[...t.shift.moved.slice(0, 3).map((m) => `${short(m.title)} → ${hm(m.to)}`), ...t.shift.off.slice(0, 2).map((o) => `${short(o)} → no set time`)].join(" · ")}{t.shift.moved.length + t.shift.off.length > 5 ? " …" : ""}</span><button type="button" aria-label="Close" onClick={dismissShift}>✕</button></p>}
      {sheet && <DoingSheet entries={entries} planned={planned} onPick={(w, c, l) => void run(() => logDoing(w, c, t.items, l === "open" ? 60 : l, l === "open"))} />}
      {err && <p className="err">{err}</p>}
      {/* the one thing that needs you */}
      {drift ? <DriftCard d={drift} block={running?.title} helps={helps.map((h) => h.text)} onReset={() => { void phoneQuiet(Date.now() + 30 * MIN); void run(() => logDoing("Reset", "rest", t.items, 10)); }} onQuiet={(m) => void phoneQuiet(Date.now() + m * MIN)} />
        : pending ? <BlockAsk key={pending.block.id} block={pending.block} ask={pending.ask} ctx={contextOf(pending.block, hr, entries, now, phone)} onSkip={() => skip(pending.block.id)} />
        : spots.length ? <SpotCard s={spots[0]} onAdd={() => void run(() => addSpotted(SPOT_NAME[spots[0].kind], spots[0].from, spots[0].to))} onOther={() => { setPast({ from: spots[0].from, to: spots[0].to }); skip(spots[0].id); }} onNo={() => skip(spots[0].id)} />
        : null}
    </section>

    {morning && lastNight}
    {morning && <Recommended recs={recLines} busy={busy} />}
    <GoalBars bars={bars} nowMin={nowMin} wakeMin={wakeMin} bedMin={bedMin} />
    {mid}
    {!morning && lastNight}

    <section className="card dcard yd-col" aria-label="The day">
      <div className="yd-col-head">
        <h2>The day</h2>
        <span className="yd-line-add">
          <button type="button" className="linkish" aria-expanded={!!past} onClick={() => setPast(past ? null : { from: Math.floor((now - 60 * MIN) / (15 * MIN)) * 15 * MIN, to: Math.floor(now / (5 * MIN)) * 5 * MIN })}>+ What I did</button>
          {tempoOn && <button type="button" className="pill-btn" aria-expanded={planning} onClick={() => { setPlanDay(null); setPlanning(!planning); }}>+ Plan</button>}
        </span>
      </div>
      {past && <PastForm key={`${past.from}${past.what ?? ""}`} entries={entries} init={past} onClose={() => setPast(null)} onSave={(w, a, z) => { setPast(null); void run(() => addPast(w, catOf(w), a, z)); }} />}
      {planning && <PlanForm key={planDay ?? day} start={nextFree(blocks, dayStart, now)} today={day} day={planDay ?? day} onClose={() => setPlanning(false)}
        onAdd={(title, m, l, d) => void run(async () => { try { await tempoPlan(title, catOf(title), m, l, d); setPlanning(false); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } })}
        onRemind={(text, d, m) => void run(async () => { try { await tempoRemind(text, d, m); setPlanning(false); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } })} />}

      {/* behind you, on one line: what got done, and what was missed in red — tap one to fix it */}
      {(doneToday.length > 0 || missed.length > 0) && <div className="yd-past" role="group" aria-label="Behind you">
        {doneToday.length > 2 && <span className="yd-pd">✓ {doneToday.length - 2} more</span>}
        {doneToday.slice(-2).map((b) => <button key={b.id} type="button" className="yd-pd" disabled={!b.tempoId} onClick={() => openEdit(b.tempoId)}>✓ {short(b.title)} <small>{clockOf(b.from)}</small></button>)}
        {missShow.map((i) => <button key={i.id} type="button" className="yd-pm" onClick={() => openEdit(i.id)} aria-label={`Missed: ${i.title}, ${i.from === "today" ? `was ${hm(i.start!)}` : `${i.day} ${hm(i.start!)}`}`}>✕ {short(i.title)} <small>{i.from === "today" ? hm(i.start!) : `${i.day === addDays(day, -1) ? "yesterday" : new Date(`${i.day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short" })} ${hm(i.start!)}`}</small></button>)}
        {missed.length > 2 && !missOpen && <button type="button" className="linkish" onClick={() => setMissOpen(true)}>{missed.length - 2} more missed ›</button>}
        {missed.length > 0 && <span className="yd-hint">tap to fix</span>}
      </div>}
      {tempoOn && rems.length > 0 && <Reminders list={rems} today={day} busy={busy} run={(f) => void run(f)} />}

      <div className="yd-nowline" aria-hidden="true"><span>{clockOf(now)}</span><i /></div>
      {running && <Chip i={runningTempo ?? null} title={running.title} at={clockOf(running.from)} sub="now" color={ncOf(running)} on onTap={() => openEdit(runningTempo?.id)} />}
      {rows.map((r) => r.k === "gap" ? (() => {
        const len = r.to - r.from, fits = fitsFor(len), isNow = r.from <= nowMin + 5 && !running && !due, open = fillAt === r.from;
        return <div key={`g${r.from}`} className="yd-gap" data-now={isNow || undefined}>
          <div className="yd-gap-box">
            <span><b>{dur(len)} free</b>{fits.length ? ` · fits ${fits.slice(0, 2).map((f) => short(f.title)).join(", ")}` : isNow ? "" : ` · ${hm(r.from)}–${hm(r.to)}`}</span>
            {(fits.length > 0 || isNow) && <button type="button" aria-expanded={open} onClick={() => setFillAt(open ? null : r.from)}>{open ? "Close" : "Fill"}</button>}
          </div>
          {open && <div className="yd-fill" role="list" aria-label={`Fits ${dur(len)}`}>
            {fits.map((f) => <button key={f.id} type="button" role="listitem" disabled={busy} onClick={() => { setFillAt(null); void run(isNow ? () => startBlock(f) : async () => { try { await tempoPlace(f, r.from); return null; } catch (e) { return String(e); } }); }}>
              <span>{f.title}<small>{dur(f.dur)} · {habitIds.has(f.id) ? `habit · ${week(f.id)?.week ?? 0} of 7 this week` : "No set time"}</small></span><em>{isNow ? "Start" : `Put at ${hm(r.from)}`}</em>
            </button>)}
            {isNow && <button type="button" role="listitem" onClick={() => { setFillAt(null); setSheet(true); }}><span>Something else…<small>name it, it runs till you stop</small></span><em>Start</em></button>}
          </div>}
        </div>;
      })() : <Chip key={r.i.id} i={r.i} title={r.i.title} at={hm(r.i.start!)} sub={habitIds.has(r.i.id) ? `habit · ${week(r.i.id)?.week ?? 0} of 7` : dur(r.i.dur)} color={ncOf(r.i)} next={r.i.id === up.next?.id} locked={!!r.i.locked} onTap={() => openEdit(r.i.id)} />)}
      {!rows.length && !running && <p className="yd-empty">{tempoOn ? "Nothing else planned today — + Plan, or fill it from No set time." : "Start something above, or connect Tempo in Settings for your plan."}</p>}

    </section>
    {tempoOn && <ComingUp items={t.ahead ?? []} reminders={t.reminders ?? []} today={day} onPlan={planOn} />}
    {editItem && <EditSheet item={editItem} items={t.items} intervals={intervals} now={now} nowMin={nowMin} today={day} busy={busy} run={(f) => void run(f)} onClose={() => setEditId(null)}
      cats={cats} habit={editItem.recurrenceId ? recs.find((r) => r.id === editItem.recurrenceId) : undefined} missed={missed.some((m) => m.id === editItem.id)} />}
  </>);
}

/** A block in the day (Calendar Card style A): its time, a card in its colour; tap it to edit. */
function Chip({ i, title, at, sub, color, on, next, locked, onTap }: { i: TempoItem | null; title: string; at: string; sub: string; color: string; on?: boolean; next?: boolean; locked?: boolean; onTap: () => void }) {
  return (
    <div className="yd-chip" data-on={on || undefined} data-next={next || undefined} style={{ "--c": color } as React.CSSProperties}>
      <span>{at}</span>
      <button type="button" disabled={!i} onClick={onTap} aria-label={`${title} at ${at}: edit`}><b>{title}</b><small>{sub}{locked ? " · fixed" : ""}{next ? " · next" : ""}</small></button>
    </div>
  );
}

const FOCUS_KEY = "healthos.focus";
const short = (t: string) => (t.length < 18 ? t : `${t.slice(0, 16)}…`);

/** Focus (idea 9): just the block and its time; everything else waits. A feed opened now gets the Shortcut's nudge. */
function FocusView({ title, leftMin, inMin, total, bpm, phoneIn, onLeave, onDone }: { title: string; leftMin: number | null; inMin: number; total: number | null; bpm: number | null; phoneIn: number | null; onLeave: () => void; onDone: () => void }) {
  const L = 2 * Math.PI * 96, frac = total ? Math.min(1, inMin / total) : 0;
  return (
    <div className="dv-focus" role="dialog" aria-label="Focus">
      <span className="dv-lab dv-on">Focus{phoneIn != null ? " · phone guard on" : ""}</span>
      <div className="dv-focus-mid">
        <span className="dv-focus-title">{title}</span>
        <div className="dv-focus-ring">
          <svg viewBox="0 0 220 220" aria-hidden="true"><circle cx="110" cy="110" r="96" fill="none" stroke="var(--c-card)" strokeWidth="8" /><circle cx="110" cy="110" r="96" fill="none" stroke="var(--ok)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(L * frac).toFixed(1)} ${L.toFixed(1)}`} transform="rotate(-90 110 110)" /></svg>
          <b>{leftMin != null ? hmm(leftMin) : hmm(inMin)}</b>
        </div>
        <small>{leftMin != null ? "left" : "so far"}{bpm != null ? ` · ♥ ${bpm}` : ""}{phoneIn != null ? ` · phone ${phoneIn} min in it` : ""}</small>
      </div>
      <div className="dv-btns"><button type="button" className="pill-btn hi" onClick={onDone}>Done</button><button type="button" className="pill-btn" onClick={onLeave}>Leave focus</button></div>
      <small className="dv-focus-note">Nothing else shows until you leave. Heart rate and phone are still counted.</small>
    </div>
  );
}

function DoingSheet({ entries, onPick, planned }: { entries: Parameters<typeof doingChoices>[0]; onPick: (what: string, cat: string, len: number | "open") => void; planned: { title: string; cat: string; at: string }[] }) {
  const [q, setQ] = useState(""), [len, setLen] = useState<number | "open">(25);
  const pick = (w: string, c: string) => onPick(w, c, len);
  const f = q.trim().toLowerCase();
  const plan = planned.filter((p) => !f || p.title.toLowerCase().includes(f)).slice(0, 4);
  const choices = doingChoices(entries, 15).filter((c) => !planned.some((p) => p.title.toLowerCase() === c.what.toLowerCase()) && (!f || c.what.toLowerCase().includes(f))).slice(0, f ? 9 : 9);
  const exact = f && [...plan.map((p) => p.title), ...choices.map((c) => c.what)].some((w) => w.toLowerCase() === f);
  return (
    <div className="dv-sheet">
      <input className="dv-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search or type what you're doing…" aria-label="Doing, in your words" maxLength={60} onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) pick(q.trim(), catOf(q)); }} />
      <LengthPick value={len} onChange={setLen} />
      {plan.length > 0 && <div className="dv-grid dv-plan" role="group" aria-label="From your plan">{plan.map((p) => <button key={p.title} type="button" data-cat={p.cat} onClick={() => pick(p.title, p.cat)}><b>{p.title}</b><small>plan · {p.at}</small></button>)}</div>}
      <div className="dv-grid" role="group" aria-label="What are you doing">
        {choices.map((c) => <button key={c.what} type="button" data-cat={catOf(c.what)} onClick={() => pick(c.what, c.cat)}>{c.what}</button>)}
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

/** A block just ended: one tap, the rest is already known (idea 3). */
function BlockAsk({ block, ask, ctx, onSkip }: { block: Block; ask: keyof typeof ASK_WORDS; ctx: ReturnType<typeof contextOf>; onSkip: () => void }) {
  const w = ASK_WORDS[ask];
  const save = (v: number) => act.addEntry({ kind: "feel", at: Date.now(), [ask]: v, doing: [block.title] });
  return (
    <section className="dv-ask" aria-label="How was it">
      <div className="dv-ask-top"><span><b>{block.title}</b> ended {clockOf(block.to!)} · {w.q}</span><button type="button" className="linkish" onClick={onSkip}>Skip</button></div>
      <div className="dv-faces">{w.scale.map(([v, word]) => <button key={v} type="button" onClick={() => save(v)}><b>{v}</b>{word}</button>)}</div>
      <small>{[ctx.bpm != null ? `♥ ${ctx.bpm} avg` : null, `${dur(Math.round((block.to! - block.from) / MIN))}`, ctx.caffeineMg ? `${ctx.caffeineMg} mg caffeine in it` : null].filter(Boolean).join(" · ")} — saved with your answer</small>
    </section>
  );
}

/** "+ Plan": a block — its name, which day, when, how long — or a reminder (PLAN 240 item 5: "planning tomorrow / the
 *  week"). Into Tempo. */
function PlanForm({ start, today, day: day0, onAdd, onRemind, onClose }: { start: number; today: string; day: string; onAdd: (title: string, startMin: number | null, durMin: number, day: string) => void; onRemind: (text: string, day: string, timeMin: number | null) => void; onClose: () => void }) {
  const [title, setTitle] = useState(""), [t, setT] = useState(day0 === today ? hm(start) : "09:00"), [len, setLen] = useState(30), [loose, setLoose] = useState(false);
  const [kind, setKind] = useState<"block" | "remind">("block"), [day, setDay] = useState(day0);
  const min = (() => { const m = /^(\d{1,2}):(\d{2})$/.exec(t); return m ? +m[1] * 60 + +m[2] : null; })();
  const tmr = addDays(today, 1), dayWord = day === today ? "today" : day === tmr ? "tomorrow" : new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });
  const ok = !!title.trim() && /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= today && (loose || min != null);
  return (
    <form className="dv-planform" onSubmit={(e) => { e.preventDefault(); if (!ok) return; if (kind === "remind") onRemind(title.trim(), day, loose ? null : min); else onAdd(title.trim(), loose ? null : min, len, day); }}>
      <div className="yd-kind" role="radiogroup" aria-label="Plan a">
        <button type="button" role="radio" aria-checked={kind === "block"} onClick={() => setKind("block")}>Block</button>
        <button type="button" role="radio" aria-checked={kind === "remind"} onClick={() => setKind("remind")}>Reminder</button>
      </div>
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "remind" ? "Remind me to… call the bank, buy oats" : "What: thesis, gym, call mum…"} aria-label={kind === "remind" ? "Remind me to" : "What to plan"} maxLength={kind === "remind" ? 240 : 80} />
      <div className="dv-planrow yd-days" role="group" aria-label="Which day">
        <button type="button" aria-pressed={day === today} onClick={() => setDay(today)}>Today</button>
        <button type="button" aria-pressed={day === tmr} onClick={() => setDay(tmr)}>Tomorrow</button>
        <input type="date" value={day} min={today} onChange={(e) => setDay(e.target.value)} aria-label="Day" />
      </div>
      <div className="dv-planrow">
        {/* PLAN 241: or no set time — a block waits in No set time; a reminder with no time comes in the morning */}
        <button type="button" className="yd-loose" aria-pressed={loose} onClick={() => setLoose(!loose)}>{loose ? (kind === "remind" ? "Any time that day" : "No set time") : "At a time"}</button>
        {!loose && <input type="time" value={t} onChange={(e) => setT(e.target.value)} aria-label="Starts at" />}
        {kind === "block" && <div className="dv-lens" role="radiogroup" aria-label="How long">{[15, 30, 45, 60, 90, 120].map((l) => <button key={l} type="button" role="radio" aria-checked={len === l} onClick={() => setLen(l)}>{l < 60 ? `${l}m` : `${l / 60}h`.replace(".5h", "½h")}</button>)}</div>}
      </div>
      <div className="dv-btns"><button type="submit" className="pill-btn hi" disabled={!ok}>{kind === "remind" ? `Remind me ${dayWord}` : loose ? (day === today ? "Add to No set time" : `Add to ${dayWord}, no set time`) : day === today ? "Add to the day" : `Add to ${dayWord}`}</button><button type="button" className="pill-btn" onClick={onClose}>Cancel</button></div>
    </form>
  );
}

/** Drifting (idea 7): what it saw, his own words, and three ways out — none of them a scolding. */
function DriftCard({ d, block, helps, onReset, onQuiet }: { d: Drift; block?: string; helps: string[]; onReset: () => void; onQuiet: (min: number) => void }) {
  const what = d.kind === "long" ? `${d.min} min on ${d.app}${block ? `, inside ${block}` : ""}` : d.kind === "often" ? `${d.opens} opens in 15 min${block ? `, inside ${block}` : ""}` : `${hmm(d.min)} on the phone today — past your ${hmm(d.line)}`;
  return (
    <section className="dv-drift" aria-label="Drifting">
      <b>{what}</b>
      {helps.length > 0 ? <ul>{helps.slice(0, 2).map((h) => <li key={h}>“{h}”</li>)}</ul> : <p>Write what resets you in Notes ("a walk clears my head") and it'll show here.</p>}
      <div className="dv-btns">
        <button type="button" className="pill-btn hi" onClick={onReset}>Reset, 10 min</button>
        <button type="button" className="pill-btn" onClick={() => onQuiet(45)}>On purpose</button>
        <button type="button" className="pill-btn" onClick={() => onQuiet(30)}>Not now</button>
      </div>
    </section>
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
