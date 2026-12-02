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
import { addPast, addSpotted, backNow, breakNow, finishNow, logDoing, partialNow, startBlock, startFor } from "../lib/dayactions";
import { onBreak, ordinal, runsOf, timerOf } from "../lib/tasklog";
import { LengthPick, TaskSheet } from "./TaskSheet";
import { setTimer } from "../lib/push/timer";
import { setAhead } from "../lib/push/behind";
import { syncPlan } from "../lib/push/client";
import { SPOT_NAME, spotBlocks, type Spot } from "../lib/spotted";
import { act, useStore } from "../lib/store";
import { dismissShift, loadHabits, tempoExtend, tempoPlan, tempoRemind, useTempoDay } from "../lib/tempo-client";
import { ComingUp, Missed, Reminders } from "./DayPlan";
import { missedOf } from "../lib/missed";
import { nearReminders, reminderPushes } from "../lib/reminders";
import { setRemind } from "../lib/push/remind";
import { NoSetTime } from "./NoSetTime";
import { habitsToday, upNext } from "../lib/upnext";
import type { TempoItem } from "../lib/tempoday";
import { dur, hm, tempoNow } from "../lib/tempoday";
import { addDays, localDay } from "../lib/time";
import { colorOf } from "../lib/dial";
import { ARCH, archPath, archPoint, skyOf } from "../lib/arch";
import { flowOf } from "../lib/flow";
import { driftOf, minutesIn, sessionsOf, usualOf, type Drift, type PhoneSession } from "../lib/phone";
import { phoneQuiet, sendPhonePack, setPhoneFocus, usePhone } from "../lib/phone-client";
import { helpsFor, notesOf } from "../lib/notes";

const SKIP_KEY = "healthos.day.skipped", LINE_KEY = "healthos.day.line";
const MIN = 60_000;
const hmm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
const clockOf = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** A small red heart (owner: "small details like the heart icon make it red"). */
export const Heart = () => <svg className="hos-heart" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.5-9.2C1 8 3.4 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.6 0 6 3.5 4.5 7.3C19.5 16.4 12 21 12 21z" fill="currentColor" /></svg>;

export function YourDay({ now }: { now: number }) {
  const day = localDay(now), nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const t = useTempoDay(), band = useBand().data;
  const entries = useStore((s) => s.entries), workouts = useStore((s) => s.workouts);
  const [sheet, setSheet] = useState(false), [open, setOpen] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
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
  const [sel, setSel] = useState<string | null>(null);
  const selBlock = sel ? blocks.find((b) => b.id === sel) ?? null : null;
  const [focus, setFocus] = useState(() => { try { return localStorage.getItem(FOCUS_KEY); } catch { return null; } });
  const setFocusOn = (id: string | null) => { setFocus(id); try { if (id) localStorage.setItem(FOCUS_KEY, id); else localStorage.removeItem(FOCUS_KEY); } catch { /* private */ } void setPhoneFocus(id && runningTempo ? Date.now() + Math.max(5, (runningTempo.start ?? nowMin) + runningTempo.dur - nowMin) * MIN : id ? Date.now() + 60 * MIN : null); };
  useEffect(() => { if (focus && running && running.id !== focus) setFocusOn(null); }, [focus, running?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const planEnd = runningTempo ? (runningTempo.start ?? nowMin) + runningTempo.dur : null;
  const leftMin = planEnd != null ? Math.max(0, planEnd - nowMin) : null;
  const inMin = running ? Math.round((now - running.from) / MIN) : 0;
  const runPhone = running && phone ? minutesIn(phone, running.from, now, now) : null;
  const [planning, setPlanning] = useState(false), [past, setPast] = useState<{ what?: string; from: number; to: number } | null>(null);
  const [lineOpen, setLineOpen] = useState(() => { try { return localStorage.getItem(LINE_KEY) !== "0"; } catch { return true; } }); // open unless folded (PLAN 238: the prototype's line)
  const toggleLine = () => { const o = !lineOpen; setLineOpen(o); try { localStorage.setItem(LINE_KEY, o ? "1" : "0"); } catch { /* private */ } };
  const run = async (f: () => Promise<string | null>) => { setBusy(true); setErr(await f()); setBusy(false); setSheet(false); };
  const skip = (id: string) => { const s = [...skipped, id].slice(-40); setSkipped(s); try { localStorage.setItem(SKIP_KEY, JSON.stringify(s)); } catch { /* private */ } };
  const planned = t.items.filter((i) => i.state === "planned" && i.kind !== "buffer").sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999)).map((i) => ({ title: i.title, cat: i.category, at: i.start != null ? hm(i.start) : "no time" }));
  const sleep = (band?.sleep ?? []).filter((x) => !x.nap && x.end > dayStart - 6 * 3600_000 && x.end <= now).sort((a, b) => b.end - a.end)[0];
  const tempoOn = t.status === "ok" || t.status === "error";
  // PLAN 237 (canvas A, "next on the arch"): what's next, the free time before it and what fits it; habits with their week
  const up = useMemo(() => upNext(t.items, nowMin, !!running || !!due), [t.items, nowMin, running, due]);
  const [doneDays, setDoneDays] = useState<Record<string, string[]>>({});
  const habitsKey = t.items.filter((i) => i.recurrenceId).map((i) => `${i.id}:${i.state}`).join();
  useEffect(() => { if (tempoOn && habitsKey) loadHabits().then((d) => setDoneDays(d.done), () => undefined); }, [tempoOn, habitsKey]);
  const habits = useMemo(() => habitsToday(t.items, doneDays, day), [t.items, doneDays, day]);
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
  const startOf = up.fit?.item ?? (due ? t.items.find((i) => i.id === due.id) : undefined) ?? up.next ?? null;
  const [len, setLen] = useState<number | "open" | null>(null);
  const lenNow = len ?? startOf?.dur ?? 30;
  const startWith = (i: TempoItem) => void run(() => startFor(i, lenNow === "open" ? null : lenNow, lenNow === "open"));
  const [sheetId, setSheetId] = useState<string | null>(null);
  const sheetItem = sheetId ? t.items.find((i) => i.id === sheetId) ?? null : null;
  const doneN = blocks.filter((b) => b.state === "done").length, toCome = blocks.filter((b) => b.state === "plan").length;
  // PLAN 241 (canvas C, "i like c in particular"): Now takes the colour of what's on it
  const ncOf = (i: { category?: string; cat?: string; title: string } | null | undefined) => (i ? colorOf({ cat: i.cat ?? i.category ?? "", title: i.title, state: "plan" }) : "#ffd166");
  const dueItem = due ? t.items.find((i) => i.id === due.id) ?? null : null;
  const nc = running ? ncOf(running) : dueItem ? ncOf(dueItem) : up.next ? ncOf(up.next) : "#ffd166";
  const lateBy = due ? Math.max(0, nowMin - due.start!) : 0;
  // what comes after Now, as cards (C's "Up next")
  const onNow = running ? running.tempoId ?? null : due ? due.id : up.next?.id ?? null;
  const after = useMemo(() => t.items.filter((i) => i.state === "planned" && i.start != null && i.kind !== "buffer" && i.start + i.dur > nowMin && i.id !== onNow)
    .sort((a, b) => a.start! - b.start!).slice(0, 5), [t.items, nowMin, onNow]);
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
  const planOn = (d: string) => { setPlanDay(d); setPlanning(true); setLineOpen(true); requestAnimationFrame(() => document.querySelector(".dv-planform")?.scrollIntoView({ block: "center", behavior: "smooth" })); };

  if (focus && running) return <FocusView title={running.title} leftMin={timer ? Math.max(0, timer.left) : leftMin} inMin={inMin} total={runningTempo?.dur ?? null} bpm={liveBpm} phoneIn={runPhone} onLeave={() => setFocusOn(null)} onDone={() => { setFocusOn(null); void run(() => finishNow(runningTempo)); }} />;

  return (
    <section className="card dcard dv-now" data-sky={skyOf(nowMin)} aria-label="Your day">
      {/* the sun's path: the plan named on it, the next one glowing, habits as rings */}
      <div className="yd-arch">
        <Arch missed={missedIds} blocks={blocks} phone={phone} dayStart={dayStart} nowMin={(now - dayStart) / MIN} sel={sel} onSel={(id) => setSel(sel === id ? null : id)} nextId={up.next?.id ?? null} named={up.coming.map((i) => i.id)} habits={habits.map((h) => ({ id: h.item.id, at: h.item.start, done: h.done }))} />
        <div className="yd-in">
          {selBlock ? <button type="button" className="dv-sel" onClick={() => setSel(null)}>
            <span className="dv-lab">{clockOf(selBlock.from)}{selBlock.to ? `–${clockOf(selBlock.to)}` : " – now"}</span>
            <b>{selBlock.title}</b><small>{selContext(selBlock, hr, entries, now, phone)}</small>
          </button> : <>
            <span className="yd-clock">{clockOf(now)}</span>
            <span className="yd-sum">{doneN} done · {toCome} to come</span>
          </>}
        </div>
      </div>
      <div className="yd-stats">
        {liveBpm != null && <span className="yd-bpm"><Heart /> {liveBpm}</span>}
        {sleep?.asleepMin ? <span>slept <b>{hmm(Math.round(sleep.asleepMin))}</b></span> : null}
        {phoneToday != null && <span className={phoneToday > line ? "dv-over" : ""}>phone <b>{hmm(phoneToday)}</b></span>}
      </div>

      {/* Now (the prototype's card): what's running with its timer — or what's next, with one Start */}
      <section className="yd-nc" style={{ "--nc": nc } as React.CSSProperties} data-state={running ? (paused ? "break" : timer && timer.left < 0 ? "over" : "running") : due ? "due" : up.next ? "next" : "free"} aria-label="Now">
        {running ? <>
          <div className="yd-nc-top"><span className="dv-lab dv-on">{paused ? `On a break · ${Math.round((now - paused.from) / MIN)}${paused.plannedMin ? ` of ${paused.plannedMin}` : ""} min` : inMin < 1 ? "Now · just started" : `Now · ${dur(inMin)} in`}{runRuns && runRuns.nth > 1 ? ` · ${ordinal(runRuns.nth)} run` : ""}</span><span className="yd-nc-range">{clockOf(running.from)}{planEnd != null && !runningTempo?.openEnded ? ` – ${hm(planEnd)}` : ""}</span></div>
          <h1>{running.title}</h1>
          <div className="yd-big">{timer ? (timer.left >= 0 ? <><b>{hmm(timer.left)}</b><span>left of {hmm(timer.total)}</span></> : <><b>{hmm(-timer.left)}</b><span>over · planned {hmm(timer.total)}</span></>)
            : <><b>{hmm(inMin)}</b><span>so far{runningTempo?.openEnded ? " · no timer" : ""}</span></>}</div>
          {timer && <div className="yd-bar" data-over={timer.left < 0 || undefined} aria-hidden="true"><i style={{ width: `${Math.round(timer.pct * 100)}%` }} /></div>}
          <div className="yd-nc-chips">
            {liveBpm != null && <span><Heart /> {liveBpm}</span>}
            {runPhone != null && <span>phone {runPhone} min in it</span>}
            {flowOf(running, phone, now) != null && <span>flow {flowOf(running, phone, now)}%</span>}
            {runRuns && runRuns.nth > 1 && <span>{dur(runRuns.total)} all runs</span>}
          </div>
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
            {runningTempo && <button type="button" aria-expanded={sheetId === runningTempo.id} aria-label="More: steps, note, started earlier, undo" onClick={() => setSheetId(sheetId === runningTempo.id ? null : runningTempo.id)}>More…</button>}
          </div>
        </> : due ? <>
          <div className="yd-nc-top"><span className="dv-lab">Planned now · not started</span><span className="yd-nc-range">{hm(due.start!)} – {hm(due.start! + due.dur)}</span></div>
          <h1>{due.title}</h1>
          {lateBy >= 1 && <div className="yd-big"><b>{lateBy}</b><span>min past {hm(due.start!)}</span></div>}
          <LengthPick value={lenNow} planned={due.dur} onChange={setLen} />
          <div className="dv-btns">
            <button type="button" className="pill-btn hi" disabled={busy} onClick={() => startWith(t.items.find((i) => i.id === due.id) ?? due)}>Start{lenNow === "open" ? "" : ` · ${lenNow} min`}</button>
            <button type="button" className="pill-btn" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>{sheet ? "Close" : "Something else"}</button>
          </div>
        </> : up.next ? <>
          <div className="yd-nc-top"><span className="dv-lab yd-up" style={{ color: colorOf({ cat: up.next.category, title: up.next.title, state: "plan" }) }}>Up next · in {dur(up.next.inMin)}</span><span className="yd-nc-range">{hm(up.next.start!)} – {hm(up.next.start! + up.next.dur)}</span></div>
          <h1>{up.next.title}</h1>
          <div className="yd-big"><b>{hmm(up.next.inMin)}</b><span>till it starts</span></div>
          <p className="yd-fit">{up.fit ? <>Free till then — fits: {up.fit.why === "early" ? "start " : ""}<b>{up.fit.item.title}</b>{up.fit.why === "early" ? " early" : ` (${up.fit.item.dur} min, habit)`}</> : up.gap != null && up.gap >= 15 ? `${dur(up.gap)} free till then.` : "Starts soon."}</p>
          {startOf && <LengthPick value={lenNow} planned={startOf.dur} onChange={setLen} />}
          <div className="dv-btns">
            {startOf && <button type="button" className="pill-btn hi" disabled={busy} onClick={() => startWith(startOf)}>Start {short(startOf.title)}{startOf.id === up.next.id ? " now" : ""}</button>}
            <button type="button" className="pill-btn" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>{sheet ? "Close" : "Something else"}</button>
          </div>
        </> : <>
          <div className="yd-nc-top"><span className="dv-lab">Now</span></div>
          <h1>What are you doing?</h1>
          <div className="dv-btns"><button type="button" className="pill-btn hi" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>{sheet ? "Close" : "Start something"}</button></div>
        </>}
      </section>
      {t.shift && <p className="yd-shift" role="status"><span>Moved {[...t.shift.moved.slice(0, 3).map((m) => `${short(m.title)} → ${hm(m.to)}`), ...t.shift.off.slice(0, 2).map((o) => `${short(o)} → no set time`)].join(" · ")}{t.shift.moved.length + t.shift.off.length > 5 ? " …" : ""}</span><button type="button" aria-label="Close" onClick={dismissShift}>✕</button></p>}
      {after.length > 0 && <div className="yd-after" role="list" aria-label={running || due ? "Up next" : "After that"}>{after.map((i) => (
        <button key={i.id} type="button" role="listitem" className="yd-nx" style={{ "--nx": ncOf(i) } as React.CSSProperties} onClick={() => setSel(sel === `t:${i.id}` ? null : `t:${i.id}`)} aria-label={`${i.title} at ${hm(i.start!)}, ${dur(i.dur)}`}>
          <span>{hm(i.start!)}</span><b>{i.title}</b><small>{i.recurrenceId ? "habit" : dur(i.dur)}</small>
        </button>))}</div>}
      {sheet && <DoingSheet entries={entries} planned={planned} onPick={(w, c, l) => void run(() => logDoing(w, c, t.items, l === "open" ? 60 : l, l === "open"))} />}
      {sheetItem && sheetItem.state === "running" && <TaskSheet fromNow item={sheetItem} items={t.items} intervals={intervals} now={now} busy={busy} run={(f) => void run(f)} onClose={() => setSheetId(null)} />}
      {err && <p className="err">{err}</p>}

      {/* the one thing that needs you */}
      {drift ? <DriftCard d={drift} block={running?.title} helps={helps.map((h) => h.text)} onReset={() => { void phoneQuiet(Date.now() + 30 * MIN); void run(() => logDoing("Reset", "rest", t.items, 10)); }} onQuiet={(m) => void phoneQuiet(Date.now() + m * MIN)} />
        : pending ? <BlockAsk key={pending.block.id} block={pending.block} ask={pending.ask} ctx={contextOf(pending.block, hr, entries, now, phone)} onSkip={() => skip(pending.block.id)} />
        : spots.length ? <SpotCard s={spots[0]} onAdd={() => void run(() => addSpotted(SPOT_NAME[spots[0].kind], spots[0].from, spots[0].to))} onOther={() => { setPast({ from: spots[0].from, to: spots[0].to }); skip(spots[0].id); }} onNo={() => skip(spots[0].id)} />
        : null}

      {tempoOn && rems.length > 0 && <Reminders list={rems} today={day} busy={busy} run={(f) => void run(f)} />}
      {tempoOn && missed.length > 0 && <Missed rows={missed} today={day} busy={busy} run={(f) => void run(f)} />}

      {habits.length > 0 && <div className="yd-habits" role="group" aria-label="Habits today">{habits.map((h) => (
        <button key={h.item.id} type="button" className="yd-habit" data-done={h.done || undefined} disabled={h.done || busy || h.item.state !== "planned"} onClick={() => startItem(h.item)} aria-label={h.done ? `${h.item.title}: done` : `Start ${h.item.title}`}>
          <i aria-hidden="true" />
          <span><b>{h.item.title}</b><small>{h.done ? (h.streak >= 2 ? `done · ${h.streak} days running` : "done today") : `${h.item.start != null ? `${hm(h.item.start)} · ` : ""}${h.week} of 7 this week`}</small></span>
        </button>))}</div>}

      {tempoOn && waiting.length > 0 && <NoSetTime items={waiting} day={day} nowMin={nowMin} busy={busy} run={(f) => void run(f)} />}

      {/* the day line (the prototype's): plan, what happened and the body in one column — tap a block for everything */}
      <section className="dv-line yd-line" aria-label="The day">
        <div className="dv-line-head">
          <button type="button" className="yd-fold" aria-expanded={lineOpen} onClick={toggleLine}>The day <span>{doneN} done · {toCome} to come</span><i aria-hidden="true">{lineOpen ? "▴" : "▾"}</i></button>
          <span className="yd-line-add">
            <button type="button" className="linkish" aria-expanded={!!past} onClick={() => setPast(past ? null : { from: Math.floor((now - 60 * MIN) / (15 * MIN)) * 15 * MIN, to: Math.floor(now / (5 * MIN)) * 5 * MIN })}>+ What I did</button>
            {tempoOn && <button type="button" className="pill-btn" aria-expanded={planning} onClick={() => { setPlanDay(null); setPlanning(!planning); setLineOpen(true); }}>+ Plan</button>}
          </span>
        </div>
        {past && <PastForm key={`${past.from}${past.what ?? ""}`} entries={entries} init={past} onClose={() => setPast(null)} onSave={(w, a, z) => { setPast(null); void run(() => addPast(w, catOf(w), a, z)); }} />}
        {planning && <PlanForm key={planDay ?? day} start={nextFree(blocks, dayStart, now)} today={day} day={planDay ?? day} onClose={() => setPlanning(false)}
          onAdd={(title, m, l, d) => void run(async () => { try { await tempoPlan(title, catOf(title), m, l, d); setPlanning(false); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } })}
          onRemind={(text, d, m) => void run(async () => { try { await tempoRemind(text, d, m); setPlanning(false); return null; } catch (e) { return `Tempo didn't take it (${e instanceof Error ? e.message : String(e)}).`; } })} />}
        {lineOpen && blocks.length > 0 && <ol>{withDrift(blocks, phone, now).map((b) => {
          const item = b.tempoId ? t.items.find((i) => i.id === b.tempoId) : undefined;
          const rr = item ? runsOf(item, t.items, intervals, now) : null;
          return <LineRow key={b.id} b={b} now={now} missed={!!b.tempoId && missedIds.has(b.tempoId)} open={open === b.id} onToggle={() => setOpen(open === b.id ? null : b.id)} hr={hr} entries={entries} phone={phone} next={!!item && item.id === up.next?.id}
            runs={rr && rr.pieces.length > 1 ? (item!.actualStart ? `${ordinal(rr.nth)} run · ${dur(rr.total)} in all` : `the rest · ${dur(rr.total)} done so far`) : null}
            sheet={item ? <TaskSheet item={item} items={t.items} intervals={intervals} now={now} busy={busy} run={(f) => { setOpen(null); void run(f); }} onClose={() => setOpen(null)} /> : null} />;
        })}</ol>}
        {lineOpen && !blocks.length && <p className="yd-empty">{tempoOn ? "Nothing on the day yet — + Plan, or start something above." : "Start something above, or connect Tempo in Settings for your plan."}</p>}
      </section>
      {tempoOn && <ComingUp items={t.ahead ?? []} reminders={t.reminders ?? []} today={day} onPlan={planOn} />}
    </section>
  );
}

/** Phone stretches of 15+ min outside any block, as their own coral rows (the prototype's "Instagram · 34 min"). */
function withDrift(blocks: Block[], phone: PhoneSession[] | null, now: number): Block[] {
  const loose = (phone ?? []).filter((s) => ((s.to ?? now) - s.from) / MIN >= 15 && !blocks.some((b) => b.from <= s.from && (b.to ?? now) >= (s.to ?? now)))
    .map((s): Block => ({ id: `p:${s.from}`, title: s.app, cat: "phone", from: s.from, to: s.to, state: s.to == null ? "running" : "done", source: "log", unplanned: true }));
  return [...blocks, ...loose].sort((a, b) => a.from - b.from);
}

/** The sun's path: plan outside, the day inside in its colours, the phone in coral, the sun (or moon) at now. */
function Arch({ missed, blocks, phone, dayStart, nowMin, sel, onSel, nextId, named, habits }: { missed: Set<string>; blocks: Block[]; phone: PhoneSession[] | null; dayStart: number; nowMin: number; sel: string | null; onSel: (id: string) => void; nextId: string | null; named: string[]; habits: { id: string; at: number | null; done: boolean }[] }) {
  const m = (t: number) => (t - dayStart) / MIN;
  const [sx, sy] = archPoint(nowMin, ARCH.rReal);
  const moon = nowMin >= 1170 || nowMin < 360;
  const label = (min: number, text: string, r = ARCH.rPlan + 16) => { const [x, y] = archPoint(min, r); return <text x={x} y={Math.min(y, ARCH.cy + 12)} className="yd-tick" textAnchor="middle" dominantBaseline="middle">{text}</text>; };
  return (
    <svg className="yd-svg" viewBox={`-22 -30 ${ARCH.w + 44} ${ARCH.h + 38}`} role="img" aria-label="Your day as the sun's path: morning on the left, midday on top, night on the right">
      <defs>
        <linearGradient id="yd-sky" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#f6a86b" /><stop offset=".38" stopColor="#ffd166" /><stop offset=".5" stopColor="#6fc3e8" /><stop offset=".8" stopColor="#f08a6b" /><stop offset="1" stopColor="#7b6be0" /></linearGradient>
        <radialGradient id="yd-sun"><stop offset="0" stopColor="#fff3c4" /><stop offset=".6" stopColor="#ffd166" /><stop offset="1" stopColor="#ffb347" /></radialGradient>
      </defs>
      <path d={archPath(ARCH.start, ARCH.end, ARCH.rReal)} fill="none" stroke="url(#yd-sky)" strokeOpacity=".34" strokeWidth={ARCH.wReal} strokeLinecap="round" />
      <path d={archPath(ARCH.start, ARCH.end, ARCH.rPlan)} fill="none" stroke="var(--c-card-2)" strokeWidth={ARCH.wPlan} strokeLinecap="round" />
      <path d={archPath(ARCH.start, Math.min(ARCH.end, nowMin), ARCH.rReal)} fill="none" stroke="url(#yd-sky)" strokeOpacity=".16" strokeWidth={ARCH.wReal + 10} />
      {blocks.map((b) => {
        const plan = b.state === "plan" || b.state === "skipped";
        const d = archPath(m(b.from), m(b.to ?? dayStart + nowMin * MIN), plan ? ARCH.rPlan : ARCH.rReal);
        if (!d) return null;
        // planned: in its own colour (PLAN 237: "better visible on day arch"), the next one glowing; done: the inner band
        // missed (PLAN 240 item 4: "missed goes red")
        const c = b.tempoId && missed.has(b.tempoId) ? "var(--miss, #ff5d5d)" : colorOf(b), next = !!b.tempoId && b.tempoId === nextId;
        return <g key={b.id}>
          {plan && next && <path d={d} fill="none" stroke={c} strokeOpacity=".28" strokeWidth={ARCH.wPlan + 12} strokeLinecap="round" className="yd-glow" />}
          <path d={d} fill="none" stroke={plan ? (b.state === "skipped" ? "var(--c-dim)" : c) : c} strokeOpacity={plan ? (next ? 1 : b.state === "skipped" ? .4 : .7) : 1} strokeWidth={plan ? ARCH.wPlan + (next ? 3 : 0) : ARCH.wReal} strokeLinecap={plan ? "round" : "butt"} className={`yd-arc${b.state === "running" ? " now" : ""}${sel === b.id ? " sel" : ""}${next ? " next" : ""}`} onClick={() => onSel(b.id)}><title>{b.title}</title></path>
        </g>;
      })}
      {/* names on the next few planned blocks, outside the arch */}
      {blocks.filter((b) => b.state === "plan" && b.tempoId && named.includes(b.tempoId)).map((b) => {
        // inside the arch, pointing in from the band (outside, the screen's edge cuts them)
        const mid = (m(b.from) + m(b.to ?? b.from)) / 2, [x, y] = archPoint(mid, ARCH.rReal - 26), next = b.tempoId === nextId;
        const anchor = x < ARCH.cx - 40 ? "start" : x > ARCH.cx + 40 ? "end" : "middle";
        return <text key={`l${b.id}`} x={x} y={y} textAnchor={anchor} dominantBaseline="middle" className={`yd-name${next ? " next" : ""}`} fill={next ? colorOf(b) : undefined}>{b.title.length > 13 ? `${b.title.slice(0, 12)}…` : b.title}{next ? ` ${clockOf(b.from)}` : ""}</text>;
      })}
      {/* habits: a ring inside the arch at their time, filled when done */}
      {habits.filter((h) => h.at != null).map((h) => { const [x, y] = archPoint(h.at!, ARCH.rReal - 13); return <circle key={`h${h.id}`} cx={x} cy={y} r="4.5" className="yd-hdot" data-done={h.done || undefined}><title>habit</title></circle>; })}
      {(phone ?? []).map((s) => { const d = archPath(m(s.from), m(s.to ?? dayStart + nowMin * MIN), ARCH.rReal); return d ? <path key={s.from} d={d} fill="none" stroke="#ff6b6b" strokeWidth="6" className="yd-phone"><title>{s.app}</title></path> : null; })}
      <line x1="4" y1={ARCH.cy} x2={ARCH.w - 4} y2={ARCH.cy} className="yd-horizon" />
      <text x={ARCH.cx - ARCH.rReal} y={ARCH.cy + 13} className="yd-tick" textAnchor="middle">morning</text>
      {!blocks.some((b) => b.state === "plan" && b.tempoId && named.includes(b.tempoId) && Math.abs((m(b.from) + m(b.to ?? b.from)) / 2 - 780) < 120) && label(780, "midday", ARCH.rPlan + 12)}
      <text x={ARCH.cx + ARCH.rReal} y={ARCH.cy + 13} className="yd-tick" textAnchor="middle">night</text>
      {moon ? <g className="yd-moon"><circle cx={sx} cy={sy} r="9" fill="#e9e6ff" /><circle cx={sx + 4} cy={sy - 3} r="8" fill="var(--c-card)" /></g>
        : <g className="yd-sun"><circle cx={sx} cy={sy} r="15" fill="#ffd166" opacity=".18" /><circle cx={sx} cy={sy} r="9" fill="url(#yd-sun)" /></g>}
    </svg>
  );
}

const FOCUS_KEY = "healthos.focus";
const short = (t: string) => (t.length < 18 ? t : `${t.slice(0, 16)}…`);

function selContext(b: Block, hr: Parameters<typeof contextOf>[1], entries: Parameters<typeof contextOf>[2], now: number, phone: PhoneSession[] | null): string {
  if (b.state === "plan") return "planned · tap to close";
  const c = contextOf(b, hr, entries, now, phone), f = flowOf(b, phone, now);
  return [c.bpm != null ? `♥ ${c.bpm}` : null, f != null ? `flow ${f}%` : null, c.phoneMin ? `phone ${c.phoneMin} min` : null, c.feel ? `${c.feel.k} ${c.feel.v} after` : null].filter(Boolean).join(" · ") || "tap to close";
}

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

function LineRow({ b, now, open, onToggle, hr, entries, phone, next, runs, sheet, missed }: { missed?: boolean; b: Block; now: number; open: boolean; onToggle: () => void; hr: Parameters<typeof contextOf>[1]; entries: Parameters<typeof contextOf>[2]; phone: PhoneSession[] | null; next?: boolean; runs?: string | null; sheet?: ReactNode }) {
  const ctx = b.state === "plan" || b.state === "skipped" ? null : contextOf(b, hr, entries, now, phone);
  const flow = ctx ? flowOf(b, phone, now) : null;
  const drift = b.cat === "phone";
  const chips = (ctx && !drift ? [ctx.bpm != null ? `♥ ${ctx.bpm} avg` : null, ctx.feel ? `${ctx.feel.k} ${ctx.feel.v} after` : null, flow != null ? `flow ${flow}%` : null, ctx.phoneMin ? `phone ${ctx.phoneMin} min` : null, ctx.kcal ? `${ctx.kcal} kcal` : null, ctx.caffeineMg ? `${ctx.caffeineMg} mg caffeine` : null, b.unplanned ? "not planned" : null] : drift ? ["phone, not planned"] : missed ? ["missed"] : next ? ["up next"] : []).concat(runs ? [runs] : []).filter(Boolean) as string[];
  const len = b.to != null ? dur(Math.round((b.to - b.from) / MIN)) : "now";
  const line = ctx && ctx.hr.length >= 3 ? (() => {
    const lo = Math.min(...ctx.hr.map((p) => p.v)) - 3, hi = Math.max(...ctx.hr.map((p) => p.v)) + 3, t0 = ctx.hr[0].t, t1 = ctx.hr[ctx.hr.length - 1].t || t0 + 1;
    return ctx.hr.map((p) => `${(((p.t - t0) / Math.max(1, t1 - t0)) * 280).toFixed(1)},${(38 - ((p.v - lo) / Math.max(1, hi - lo)) * 36).toFixed(1)}`).join(" ");
  })() : null;
  return (
    <li className="dv-row" data-state={b.state} data-cat={b.cat} data-next={next || undefined} data-missed={missed || undefined}>
      <span className="dv-time">{clockOf(b.from)}</span>
      <span className="dv-rail" aria-hidden="true" style={drift ? { background: "var(--cat-phone)" } : b.state === "done" || b.state === "running" ? { background: colorOf(b) } : { background: colorOf(b), opacity: next ? .9 : .35 }} />
      <button type="button" className="dv-blk" onClick={onToggle} aria-expanded={open} disabled={!ctx && !sheet}>
        <span className="dv-blk-top"><span className="dv-title">{b.title}</span><span className="dv-len">{len}</span></span>
        {chips.length > 0 && <span className="dv-chips">{chips.map((c) => <span key={c}>{c}</span>)}</span>}
        {open && ctx && <span className="dv-open">
          {line ? <svg viewBox="0 0 280 40" role="img" aria-label={`Heart rate during ${b.title}`}><polyline points={line} fill="none" stroke="var(--hr)" strokeWidth="1.6" /></svg> : <small>No heart rate from the band for this one.</small>}
          <small>{clockOf(b.from)}–{b.to ? clockOf(b.to) : "now"}{ctx.bpm != null ? ` · average ${ctx.bpm} bpm over ${ctx.hrMin} min` : ""}{ctx.feel ? ` · ${ctx.feel.k} ${ctx.feel.v} after` : ""}</small>
        </span>}
      </button>
      {open && sheet && <div className="dv-sheet-in">{sheet}</div>}
    </li>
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
