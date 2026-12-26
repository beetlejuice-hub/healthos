/**
 * Does what a plan sentence asked (PLAN 265, part 2; lib/sayplan reads it): each thing in turn, on the plan as the one
 * before left it, with the same moves the Plan page's buttons make. Every one comes back as a line of what happened —
 * what it pushed too — and one way to undo the lot, last first.
 */

import { act, clearUndo, getState, takeUndo } from "./store";
import { errText } from "./errtext";
import { openDoing } from "./dayline";
import { mainOf } from "./dayfacts";
import { finishNow, fixTimes, logDoing, startBlock, startedEarlier, startFor, undoStart, unstart } from "./dayactions";
import { dropAt, nudge, placeOn, shiftAll, sayPushed, undoOf, type Change } from "./planmoves";
import { oneThing } from "./startnext";
import { isMoment } from "./smartline";
import type { PlanDo } from "./sayplan";
import { hm, type TempoItem } from "./tempoday";
import { addDays, localDay } from "./time";
import {
  frameOf, loadDayPlan, tempoArrange, tempoDelete, tempoDone, tempoNow, tempoPlan, tempoRemind, tempoRemindDelete, tempoReopen, tempoResume,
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

async function start(d: Extract<PlanDo, { k: "start" }>, saidAt: number): Promise<Out> {
  const ago = Math.round((Date.now() - saidAt) / MIN), items = tempoNow();
  // said to Siri a while ago: only when nothing else has run since, and then from when he said it
  if (ago > 3 && (ago > 180 || items.some((i) => i.state === "running" || (i.actualStart && Date.parse(i.actualStart) > saidAt)))) return told(`You said you started ${d.title} at ${hmAt(saidAt)}. Add it on Plan if you want it there.`);
  const it = d.item && here(d.item), open = openDoing(getState().entries), t0 = Date.now();
  if (it?.state === "running") return told(`${it.title} is already running.`);
  const e = it ? await (d.dur ? startFor(it, d.dur) : startBlock(it)) : await logDoing(d.title, d.cat, items, d.dur ?? undefined, d.dur == null);
  const made = getState().entries.find((x) => x.kind === "doing" && x.at >= t0 && x.id !== open?.id);
  if (e) return { row: { text: e, told: true } };
  const tempoId = it?.id ?? (made?.kind === "doing" ? made.tempoId : undefined), run = tempoNow().find((i) => i.id === tempoId);
  const u = takeUndo(), more = u?.label.includes(" · ") ? u.label.slice(u.label.indexOf(" · ")) : "";
  if (ago > 3 && run) await startedEarlier(run, ago);
  return { row: { text: `Started ${it?.title ?? d.title}${ago > 3 ? ` at ${hmAt(saidAt)}` : ""}${d.dur ? `, ${len(d.dur)}` : ""}${more}` }, back: async () => {
    if (u?.back) { u.back(); return; }
    if (it) await unstart(it)(); else { if (made) act.removeEntry(made.id); if (tempoId) await tempoDelete(tempoId); }
    if (open) act.updateEntry(open.id, { end: undefined });
  } };
}
const hmAt = (at: number) => { const d = new Date(at); return hm(d.getHours() * 60 + d.getMinutes()); };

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
