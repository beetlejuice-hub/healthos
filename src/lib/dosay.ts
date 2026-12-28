/**
 * Does what a plan sentence asked (PLAN 265, part 2; lib/sayplan reads it): each thing in turn, on the plan as the one
 * before left it, with the same moves the Plan page's buttons make. Every one comes back as a line of what happened —
 * what it pushed too — and one way to undo the lot, last first.
 */

import { act, clearUndo, getState, takeUndo } from "./store";
import { errText } from "./errtext";
import { openDoing } from "./dayline";
import { mainOf } from "./dayfacts";
import { continueRun, finishNow, fixTimes, logDoing, startBlock, startFor, undoStart, unstart } from "./dayactions";
import { dropAt, nudge, placeOn, shiftAll, sayPushed, undoOf, type Change } from "./planmoves";
import { oneThing } from "./startnext";
import { isMoment } from "./smartline";
import { sameName } from "./taskadd";
import type { PlanDo, TaskCommand } from "./sayplan";
import { hm, type TempoItem } from "./tempoday";
import { addDays, localDay, clock } from "./time";
import {
  tempoConnected, tempoAddDone, tempoEarlier, tempoIntervals, frameOf, loadDayPlan, tempoArrange, tempoDelete, tempoDone, tempoNow, tempoPlan, tempoRemind, tempoRemindDelete, tempoReopen, tempoResume,
  tempoSkip, tempoToDay, tempoUnplan, tempoUnskip,
} from "./tempo-client";

export type DidRow = { text: string; /** Nothing changed: why, or an answer. */ told?: boolean; /** Offered with a Start button. */ start?: TempoItem };
type Back = () => Promise<unknown>;
type Out = { row: DidRow; back?: Back };

const MIN = 60_000;
const told = (text: string): Out => ({ row: { text, told: true } });
const len = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
/** "" today, "tomorrow", "Wednesday", "Wed 6 Jan". */
export function dayName(day: string, today: string): string {
  if (day === today) return "";
  if (day === addDays(today, 1)) return "tomorrow";
  const d = new Date(`${day}T12:00:00`);
  return day < addDays(today, 7) && day > today ? d.toLocaleDateString("en-GB", { weekday: "long" }) : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}
const when = (day: string, at: number | null, today: string) => [dayName(day, today), at != null ? hm(at) : ""].filter(Boolean).join(" ") || "today, no set time";
const also = (c: Pick<Change, "moved" | "off"> | null) => { const s = c && sayPushed(c); return s ? ` · ${s}` : ""; };
const startOf = (c: Change, id: string, or: number) => c.put.find((p) => p.id === id)?.start ?? or;
const here = (i: TempoItem) => tempoNow().find((x) => x.id === i.id) ?? i;
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

/** A change to the plan, and the way back. */
async function arrange(items: TempoItem[], c: Change): Promise<Back> {
  const back = undoOf(items, c);
  await tempoArrange(c);
  return () => tempoArrange(back);
}
/** What an action offered as its own Undo becomes part of this one: its words after the title, and its way back. */
function own(after: string, back: Back): Out {
  const u = takeUndo(), more = u?.label.includes(" · ") ? u.label.slice(u.label.indexOf(" · ")) : u ? ` · ${u.label}` : "";
  return { row: { text: `${after}${more}` }, back: async () => { u?.back?.(); await back(); } };
}

async function move(d: Extract<PlanDo, { k: "move" }>, today: string): Promise<Out> {
  const it = here(d.item);
  if (it.state === "running") return told(`${it.title} is running. Say "done" when it's finished.`);
  const onDay = d.day === today ? tempoNow() : (await loadDayPlan(d.day)) ?? [];
  if (it.recurrenceId && it.day && it.day !== d.day && onDay.some((i) => i.recurrenceId === it.recurrenceId)) return told(`${it.title} is already on the plan ${dayName(d.day, today) || "today"}: it repeats.`);
  const items = onDay.some((i) => i.id === it.id) ? onDay : [...onDay, it];
  if (d.at == null) {
    if (it.day === d.day && !d.dur) return told(`${it.title} is already on ${dayName(d.day, today) || "today"}'s plan.`);
    await tempoToDay(it, d.day);
    return { row: { text: `${it.title} → ${when(d.day, null, today)}` }, back: () => tempoArrange({ put: [{ id: it.id, day: it.day ?? null, start: it.start, plan: it.planStart ?? null, state: it.state }], moved: [], off: [] }) };
  }
  const sized = d.dur ? { ...it, dur: d.dur } : it;
  let c = placeOn(items, it, d.at, frameOf(d.day));
  if (d.dur && d.dur !== it.dur) {
    c = dropAt(items.map((i) => (i.id === it.id ? { ...sized, start: null, day: d.day } : i)), it.id, d.at, frameOf(d.day));
    if (c) c.put = c.put.map((p) => (p.id === it.id ? { ...p, dur: d.dur, planDur: d.dur, ...(it.day !== d.day ? { day: d.day } : {}) } : p));
  }
  if (!c) return told(`${it.title} is already at ${hm(d.at)}.`);
  const back = await arrange(items, c), at = startOf(c, it.id, d.at);
  return { row: { text: `${it.title} → ${when(d.day, at, today)}${d.dur ? `, ${len(d.dur)}` : ""}${also(c)}` }, back };
}

async function resize(d: Extract<PlanDo, { k: "resize" }>, today: string): Promise<Out> {
  const it = here(d.item);
  if (it.dur === d.dur) return told(`${it.title} is already ${len(d.dur)}.`);
  const items = !it.day || it.day === today ? tempoNow() : (await loadDayPlan(it.day)) ?? [it];
  const c = it.start != null && it.state !== "running" ? dropAt(items, it.id, it.start, frameOf(it.day ?? today), d.dur) : null;
  const change: Change = c ?? { put: [{ id: it.id, dur: d.dur, planDur: d.dur }], moved: [], off: [] };
  const back = await arrange(items.some((i) => i.id === it.id) ? items : [...items, it], change);
  return { row: { text: `${it.title} is ${len(d.dur)} now${also(change)}` }, back };
}

async function done(d: Extract<PlanDo, { k: "done" }>, at: number): Promise<Out> {
  const it = here(d.item);
  if (it.state === "done") return told(`${it.title} is already done.`);
  const start = it.actualStart ? Date.parse(it.actualStart) : null;
  if (it.state === "running" && start != null) {
    const open = openDoing(getState().entries), end = Math.max(at, start + MIN);
    const e = await finishNow(it, end);
    if (e) return told(e);
    return own(`${it.title} is done, ${len(Math.max(1, Math.round((end - start) / MIN)))}`, async () => {
      if (open) act.updateEntry(open.id, { end: undefined });
      await tempoResume({ how: "done", worked: 0, left: 0, was: it, at: end, rest: null, to: null });
    });
  }
  if (d.min) {
    const e = await fixTimes(it, at - d.min * MIN, at);
    if (e) return told(e);
    return { row: { text: `${it.title} is done, ${len(d.min)}` }, back: async () => {
      await undoStart(it, true);
      await tempoArrange({ put: [{ id: it.id, start: it.start, dur: it.dur, plan: it.planStart ?? null, planDur: it.planDur ?? null }], moved: [], off: [] });
    } };
  }
  await tempoDone(it, new Date(at));
  return { row: { text: `${it.title} is done` }, back: () => tempoReopen(it) };
}

/** Never overwrite tracked work when filling a gap, or close an interval before it began. */
function conflict(from: number, to: number | undefined, ignore?: string) {
  const end = to ?? Infinity;
  for (const i of tempoNow()) {
    if (i.id === ignore || i.alongside || !i.actualStart) continue;
    if (i.state === "running" && !to) {
      if (Date.parse(i.actualStart) > from || tempoIntervals().some((x) => x.itemId === i.id && x.from > from)) return i.title;
    } else if (Date.parse(i.actualStart) < end && (i.actualEnd ? Date.parse(i.actualEnd) : Infinity) > from) return i.title;
  }
  for (const e of getState().entries) {
    if (e.kind !== "doing" || (ignore && e.tempoId === ignore)) continue;
    if (!e.end && !to ? e.at > from : e.at < end && (e.end ?? Infinity) > from) return e.what;
  }
  return null;
}

async function past(d: TaskCommand, from: number, to: number): Promise<Out> {
  const it = d.item && here(d.item);
  const label = `Logged ${d.title} · ${clock(from)}–${clock(to)}`;
  if (it?.state === "planned") {
    const err = await fixTimes(it, from, to);
    return err ? told(err) : { row: { text: label }, back: unstart(it) };
  }
  const entry = act.addEntry({ kind: "doing", what: d.title, cat: d.cat, at: from, end: to });
  let id: string | undefined, text = label;
  if (tempoConnected()) {
    try {
      id = await tempoAddDone(d.title, d.cat, from, to);
      act.updateEntry(entry.id, { tempoId: id });
    } catch (e) { text += ` · Saved here only (${errText(e)})`; }
  }
  return { row: { text }, back: async () => { if (id) await tempoDelete(id); act.removeEntry(entry.id); } };
}

async function start(d: TaskCommand, saidAt: number): Promise<Out> {
  const now = Date.now(), ago = Math.round((now - saidAt) / MIN), items = tempoNow();
  const at = d.from ?? (ago > 3 ? saidAt : now);
  if (at > now || localDay(at) !== localDay(now) || (d.to != null && !(at < d.to && d.to <= now))) return told("Check the times. Use a start and end from today.");
  if (!d.to && ago > 3 && (ago > 180 || items.some((i) => i.state === "running" || (i.actualStart && Date.parse(i.actualStart) > saidAt)))) return told(`You said you started ${d.title} at ${clock(saidAt)}. Add it on Plan if you want it there.`);
  const it = d.item && here(d.item), open = openDoing(getState().entries);
  const running = it?.state === "running" ? it : items.find((i) => i.state === "running" && sameName(i.title, d.title));
  const local = open && !open.tempoId && sameName(open.what, d.title) ? open : null;
  if (!d.to && (running || local)) {
    const old = running?.actualStart ? Date.parse(running.actualStart) : local?.at;
    if (!d.from || !old) return told(`${d.title} is already running.`);
    if (at >= old) return told(`${d.title} already started at ${clock(old)}. Choose an earlier time to backdate it.`);
    const hit = conflict(at, old, running?.id);
    if (hit) return told(`That overlaps ${hit}. Try a later start.`);
    const set = async (time: number, previous: number) => {
      if (running) await tempoEarlier({ ...running, actualStart: new Date(previous).toISOString() }, (previous - time) / MIN);
      if (open && (open.tempoId === running?.id || local)) act.updateEntry(open.id, { at: time });
    };
    await set(at, old);
    return { row: { text: `${d.title} started at ${clock(at)}` }, back: () => set(old, at) };
  }
  if (d.from || ago > 3) {
    const hit = conflict(at, d.to);
    if (hit) return told(`That overlaps ${hit}. Check the times.`);
  }
  if (d.to) return past(d, at, d.to);
  const repeat = it?.state === "done";
  const e = repeat ? await continueRun(it, d.dur ?? it.planDur ?? it.dur, at)
    : it ? await (d.dur ? startFor(it, d.dur, false, at) : startBlock(it, at))
    : await logDoing(d.title, d.cat, [], d.dur ?? undefined, d.dur == null, at);
  const made = openDoing(getState().entries);
  const u = takeUndo(), more = u?.label.includes(" · ") ? u.label.slice(u.label.indexOf(" · ")) : "";
  const text = `${repeat ? "Continued" : "Started"} ${d.title}${d.from || ago > 3 ? ` at ${clock(at)}` : ""}${d.dur && tempoConnected() ? `, ${len(d.dur)}` : ""}${more}`;
  if (e) return told(e);
  return { row: { text }, back: async () => {
    if (u?.back) { u.back(); return; }
    if (it && !repeat) await unstart(it)();
    else if (made && made.id !== open?.id) { if (made.tempoId) await tempoDelete(made.tempoId); act.removeEntry(made.id); }
    if (open) act.updateEntry(open.id, { end: undefined });
  } };
}

/** What to do now, in one line, with the block to start. */
export function answerNow(items: TempoItem[], now: number, mainId?: string | null): DidRow {
  const t = oneThing(items, now, mainId);
  if (t.k === "running") return { text: `${t.item.title} is running.`, told: true };
  if (t.k === "due") return { text: t.late > 5 ? `${t.item.title}, planned for ${hm(t.item.start!)}` : `${t.item.title}, it's time`, told: true, start: t.item };
  if (t.k === "next") return { text: `Free until ${t.item.title} at ${hm(t.item.start!)}`, told: true, start: t.item };
  if (t.k === "open") return { text: t.item.title, told: true, start: t.item };
  return { text: "Nothing left on today's plan.", told: true };
}

async function one(d: PlanDo, saidAt: number, today: string): Promise<Out | null> {
  switch (d.k) {
    case "move": return move(d, today);
    case "resize": return resize(d, today);
    case "nudge": {
      const it = here(d.item), items = tempoNow();
      if (it.state === "running") return told(`${it.title} is running.`);
      if (it.start == null) return told(`${it.title} has no time yet. Say "move ${it.title.toLowerCase()} to 18:00".`);
      const c = nudge(items, it.id, d.by, frameOf(today));
      if (!c) return told(d.by < 0 ? `${it.title} can't go earlier: something is right before it.` : `${it.title} can't move.`);
      const back = await arrange(items, c);
      return { row: { text: `${it.title} → ${hm(startOf(c, it.id, it.start + d.by))}${also(c)}` }, back };
    }
    case "pushAll": {
      const items = tempoNow();
      if (d.by <= 0) return told("The day can only go later. To bring one thing forward, say \"move lunch to 12:00\".");
      const c = shiftAll(items, d.by, frameOf(today));
      if (!c) return told("Nothing left today to push.");
      const back = await arrange(items, c);
      return { row: { text: `${len(d.by)} later: ${sayPushed(c, true)}` }, back };
    }
    case "finishLocal": {
      const open = openDoing(getState().entries);
      if (!open || open.id !== d.id || open.at > saidAt) return told("That timer is no longer running.");
      act.updateEntry(open.id, { end: saidAt });
      return { row: { text: `${open.what} is done` }, back: async () => { act.updateEntry(open.id, { end: undefined }); } };
    }
    case "done": return done(d, saidAt);
    case "skip": {
      const it = here(d.item);
      if (it.state === "running") return told(`${it.title} is running. Say "done" to stop it.`);
      await tempoSkip(it.id);
      return { row: { text: `${it.title} skipped` }, back: () => tempoUnskip(it) };
    }
    case "start": return start(d, saidAt);
    case "add": {
      const r = await tempoPlan(d.title, d.cat, d.at, d.dur, d.day, false, !isMoment(d.title));
      return { row: { text: `${d.title} added, ${when(d.day, d.at, today)}${isMoment(d.title) ? "" : `, ${len(d.dur)}`}${also(r.pushed)}` }, back: () => tempoUnplan(r.id, r.back) };
    }
    case "remind": {
      const id = await tempoRemind(d.text, d.day, d.at);
      return { row: { text: `Reminder: ${d.text}, ${d.at == null && d.day === today ? "today" : when(d.day, d.at, today)}` }, back: () => tempoRemindDelete(id) };
    }
    case "ask": {
      if (Date.now() - saidAt > 10 * MIN) return null; // asked Siri earlier: that now is gone
      const items = tempoNow();
      return { row: answerNow(items, nowMin(), mainOf(items, getState().settings.dayMarks?.[today])?.item.id) };
    }
    case "tell": return told(d.text);
  }
}

/** All of it, in order. One that fails says so and the rest still happen. */
export async function doPlan(dos: PlanDo[], saidAt = Date.now()): Promise<{ rows: DidRow[]; back: Back | null }> {
  const rows: DidRow[] = [], backs: Back[] = [], today = localDay(Date.now());
  clearUndo(); // the one on screen is about something else: what comes next is this one's
  for (const d of dos) {
    try {
      const r = await one(d, saidAt, today);
      if (!r) continue;
      rows.push(r.row); if (r.back) backs.unshift(r.back);
    } catch (e) { rows.push({ text: `${"item" in d && d.item ? d.item.title : "title" in d ? d.title : "That"} didn't save (${errText(e)}).`, told: true }); }
  }
  return { rows, back: backs.length ? async () => { for (const b of backs) await b(); } : null };
}
