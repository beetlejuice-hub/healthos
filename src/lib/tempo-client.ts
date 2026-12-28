/**
 * Tempo, read from HealthOS (PLAN 230). Tempo is its own Supabase project, so HealthOS keeps a second client with its own
 * sign-in (Settings → Tempo), stored apart from HealthOS's. Its key is Tempo's public one (in Tempo's own bundle); his
 * rows stay his through Tempo's row level security. Today's blocks, refreshed every 2 minutes while open.
 *
 * Since PLAN 231 (the Day tab, "so i can just use one app") it writes too, the way Tempo's own buttons do (Tempo's
 * lib/store `edits` + intervals): Start (the running one stops first, one timer at a time; a block started 5+ min off its
 * slot moves to now, its plan kept), Done (actual end, worked length, its interval closed), and a new block for something
 * unplanned, started now.
 *
 * Since PLAN 241 the rest of the day re-flows here as it does in Tempo (lib/dayflow, Tempo's engine): a late start, an
 * overrun, more time or a break pushes what follows, written with Tempo's own apply_reflow.
 *
 * Since PLAN 245 (owner, 2 Dec: "WE SHOULDVE PULL ALL INFO FROM IT AND MOVE IT TO HEALTHOS TO BECOME ONE APP NOT 2") the
 * same tables live in HealthOS's own database (supabase/migrations/0002_tempo.sql). Once they're there, his Tempo rows
 * are copied over once (moveTempo, marked in tempo_move) and every read and write goes to HealthOS, signed in as
 * HealthOS. Until the database has them, it reads Tempo as before.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { errText } from "./errtext";
import { supabase } from "./supabase";
import { batches, MOVE_TABLES, moveRows } from "./tempomove";
import { useEffect, useState } from "react";
import { fromRow, intervalOf, type TempoInterval, type TempoItem } from "./tempoday";
import { nextGap, rootOf, switchAway, workedMin, type Away } from "./tasklog";
import { isFree } from "./dayfacts";
import { freeSlot, movable, occupied, overlaps, sameTitle, type Booking } from "./follow";
import { dueOn, habitPatch, newHabitRow, recOf, rowFor, settingsOf, settingsRow, type HabitDraft, type Rec, type TempoSettings } from "./tempohabits";
import { addDays, localDay } from "./time";
import { reflowAfter } from "./dayflow";
import { apply, dropAt, undoOf, type Change, type Day, type Put } from "./planmoves";
import { morningFirst } from "./startnext";
import { reminderOf, type Reminder } from "./reminders";

export const TEMPO = {
  url: import.meta.env.VITE_TEMPO_URL || "https://kimgduafvfmyrgxskqiu.supabase.co",
  key: import.meta.env.VITE_TEMPO_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtpbWdkdWFmdmZteXJneHNrcWl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODg5NDcyMzksImV4cCI6MjEwNDUyMzIzOX0.QVBILk-2pp1aEhxyw6JZVxPT4CQBnVZHMjcedvb8yw8",
  app: "https://tempo.lukacsarnold9.workers.dev",
  everyMs: 120_000,
} as const;

let client: SupabaseClient | null = null;
const tempo = () => (client ??= createClient(TEMPO.url, TEMPO.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "healthos.tempo-auth", detectSessionInUrl: false } }));

/* ------------------------------------------------------------------ one app, not two (PLAN 245) */

/** tempo: HealthOS's database hasn't the tables yet, read Tempo · bring: it has, nothing copied, Tempo not signed in here ·
 *  home: it's all here. */
type Stage = "unknown" | "tempo" | "bring" | "home";
let stage: Stage = "unknown", settling: Promise<Stage> | null = null;
const db = (): SupabaseClient => (stage === "home" ? supabase : tempo());
/** What came over from Tempo, and when (null counts: started fresh). */
export type Moved = { at: string; counts: Record<string, number> | null };
let moved: Moved | null = null;

async function settle(): Promise<Stage> {
  const s = (await supabase.auth.getSession()).data.session;
  if (!s) return "unknown"; // signed out of HealthOS: ask again next time
  const p = await supabase.from("tempo_move").select("moved_at,counts").limit(1);
  if (p.error) return "tempo"; // not in this database yet
  const row = (p.data ?? [])[0] as { moved_at: string; counts: Record<string, number> | null } | undefined;
  if (row) { moved = { at: row.moved_at, counts: row.counts }; return "home"; }
  if (!(await tempo().auth.getSession()).data.session) return "bring";
  set({ ...state, status: "loading", moving: true });
  try { await moveTempo(s.user.id); return "home"; }
  catch (e) { set({ ...state, moving: false, moveError: String((e as Error).message ?? e) }); return "tempo"; }
}

/**
 * The copy, once: every Tempo table, parents first, each row made the HealthOS user's, same ids (a row already here is
 * left as it is, so a copy cut short just runs again). Then it's marked, and Tempo signed out here — it isn't needed.
 */
export async function moveTempo(uid: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const { t, pk, self } of MOVE_TABLES) {
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += 1000) {
      let q = tempo().from(t).select("*");
      for (const c of pk.split(",")) q = q.order(c);
      const r = await q.range(from, from + 999);
      if (r.error) throw new Error(`${t}: ${r.error.message}`);
      rows.push(...((r.data ?? []) as Record<string, unknown>[]));
      if ((r.data ?? []).length < 1000) break;
    }
    for (const b of batches(moveRows(rows, uid, self), 500)) {
      const { error } = await supabase.from(t).upsert(b, { onConflict: pk, ignoreDuplicates: true });
      if (error) throw new Error(`${t}: ${error.message}`);
    }
    counts[t] = rows.length;
  }
  const { error } = await supabase.from("tempo_move").upsert({ user_id: uid, counts }, { onConflict: "user_id" });
  if (error) throw new Error(`tempo_move: ${error.message}`);
  moved = { at: new Date().toISOString(), counts };
  await tempo().auth.signOut();
  return counts;
}

/** No Tempo to bring: start the plan here, empty. */
export async function startFresh(): Promise<string | null> {
  const s = (await supabase.auth.getSession()).data.session;
  if (!s) return "Not signed in";
  const { error } = await supabase.from("tempo_move").upsert({ user_id: s.user.id, counts: null }, { onConflict: "user_id" });
  if (error) return error.message;
  moved = { at: new Date().toISOString(), counts: null };
  stage = "home";
  await refreshTempo();
  return null;
}

/** What the last re-flow did, for the quiet note under Now ("Walk → 11:45 · Read → No set time"). */
export type DayShift = { at: number; moved: { title: string; to: number }[]; off: string[] };
export type TempoDayState = { status: "off" | "loading" | "ok" | "error"; email?: string; items: TempoItem[]; intervals?: TempoInterval[]; at?: number; error?: string; shift?: DayShift;
  /** No set time (PLAN 241): tasks from earlier days or none, waiting for a slot — Tempo's own list. */
  waiting?: TempoItem[];
  /** PLAN 240 item 4: the last week's one-off blocks left planned with a time (the rollover, shown under Missed). */
  left?: TempoItem[];
  /** PLAN 240 item 5: Tempo's reminders not ticked (and ticked in the last day, for undo), and the next 7 days' plan. */
  reminders?: Reminder[]; ahead?: TempoItem[];
  /** PLAN 245: where the plan lives; bring = HealthOS has the tables but Tempo's rows aren't here yet; the copy running;
   *  what came over; the copy's error. */
  where?: "home" | "tempo"; bring?: boolean; moving?: boolean; moved?: Moved | null; moveError?: string };
let state: TempoDayState = { status: "loading", items: [] };
let madeFor = "";
const subs = new Set<(s: TempoDayState) => void>();
const set = (s: TempoDayState) => { state = s; subs.forEach((f) => f(s)); };

/**
 * Shown at once (PLAN 264; owner, 9 Dec: "sometimes feel laggy"): a write changes what's on screen before the server
 * answers, and a read that began before it is thrown away, so a block never jumps back and forth. Returns the way back.
 */
let wrote = 0;
function show(f: (i: TempoItem) => TempoItem): () => void {
  const was = state; wrote++;
  // Separate reads of today and the waiting lists can briefly return the same task.
  // Show one row per id during a write too, or React can retain a duplicate after refresh.
  const day = localDay(Date.now()), unique = new Map<string, TempoItem>();
  for (const i of [...state.items, ...(state.waiting ?? []), ...(state.left ?? []), ...(state.ahead ?? [])]) {
    if (!unique.has(i.id)) unique.set(i.id, i);
  }
  const all = [...unique.values()];
  const ids = new Set(state.items.map((i) => i.id)), next = all.map((i) => ({ was: i, now: f(i) })), changed = next.filter((x) => x.now !== x.was);
  if (!changed.length) return () => undefined;
  // a block that left today goes from the list; one from the No set time or Missed list that got today joins it
  const items = next.filter((x) => (x.now === x.was ? ids.has(x.was.id) : (x.now.day ?? day) === day)).map((x) => x.now), gone = new Set(changed.map((x) => x.was.id));
  const keep = (l?: TempoItem[]) => l?.filter((i) => !gone.has(i.id));
  set({ ...state, items, ...(state.waiting ? { waiting: keep(state.waiting) } : {}), ...(state.left ? { left: keep(state.left) } : {}),
    ...(state.ahead ? { ahead: [...keep(state.ahead)!, ...changed.map((x) => x.now).filter((i) => i.day != null && i.day > day && i.state === "planned")] } : {}) });
  return () => { wrote++; set({ ...state, items: was.items, waiting: was.waiting, left: was.left, ahead: was.ahead }); };
}
/** A block with some of its database columns changed. */
const COLS: Record<string, keyof TempoItem> = { title: "title", category: "category", start_min: "start", dur_min: "dur", state: "state", notes: "notes", steps: "steps", locked: "locked", plan_start_min: "planStart", plan_dur_min: "planDur", estimate_min: "est", day: "day", open_ended: "openEnded", actual_start: "actualStart", actual_end: "actualEnd" };
const withRow = (i: TempoItem, p: Record<string, unknown>): TempoItem => ({ ...i, ...Object.fromEntries(Object.entries(p).flatMap(([k, v]) => (COLS[k] ? [[COLS[k], v]] : []))) });

let reads = 0, landed = 0, pending = 0;
export async function refreshTempo(now = Date.now()): Promise<void> {
  const began = wrote, mine = ++reads;
  if (stage === "unknown" || stage === "bring") stage = await (settling ??= settle().finally(() => { settling = null; }));
  if (stage === "bring") { set({ status: "off", items: [], where: "home", bring: true, moveError: state.moveError }); return; }
  const { data: { session } } = await db().auth.getSession();
  if (!session) { set({ status: "off", items: [] }); return; }
  const day = localDay(now);
  const cols = "id,title,category,kind,start_min,dur_min,state,alongside,open_ended,actual_start,actual_end,recurrence_id,parent_id,plan_dur_min,estimate_min,notes,steps,locked,plan_start_min,priority,due_date,due_time_min,window_start_min,window_end_min,day";
  let { data, error } = await db().from("items").select(cols).eq("day", day);
  if (error) { set({ ...state, status: "error", email: session.user.email, error: error.message }); return; }
  // today's habits, made here too (PLAN 234: Tempo needn't be opened for them) — once a day per phone
  if (madeFor !== day) {
    madeFor = day;
    try {
      const [recs, ex, st] = await Promise.all([db().from("recurrences").select("*").eq("active", true), db().from("recurrence_exceptions").select("recurrence_id,day"),
        db().from("settings").select("*").maybeSingle()]);
      if (!st.error) { const t = settingsOf((st.data ?? null) as Record<string, unknown> | null); dayBounds = { dayStartMin: t.dayStartMin, planEndMin: t.planEndMin }; }
      const due = dueOn((recs.data ?? []).map((r) => recOf(r as Record<string, unknown>)), day, (data ?? []).map((r) => (r as { recurrence_id: string | null }).recurrence_id),
        { excused: new Set((ex.data ?? []).map((r) => `${(r as { recurrence_id: string }).recurrence_id}|${(r as { day: string }).day}`)) });
      if (due.length) {
        // one at a time: Tempo's unique index (a habit once a day) turns a copy Tempo made meanwhile into a harmless refusal
        for (const r of due) await db().from("items").insert(rowFor(r, day, session.user.id));
        ({ data, error } = await db().from("items").select(cols).eq("day", day));
      }
    } catch { /* habits are Tempo's on a bad day; the plan still shows */ }
  }
  const items = (data ?? []).map((r) => fromRow(r as Record<string, unknown>));
  // the tracked stretches (work, breaks) of today's blocks — the timer, worked time and breaks read them (PLAN 238)
  let intervals: TempoInterval[] = [];
  if (items.length) {
    const iv = await db().from("intervals").select("id,item_id,kind,started_at,ended_at,planned_min").in("item_id", items.map((i) => i.id));
    if (!iv.error) intervals = (iv.data ?? []).map((r) => intervalOf(r as Record<string, unknown>));
  }
  // No set time: Tempo's loadWaiting — planned tasks with no time from earlier days (or none), not a habit's copy, and not
  // the leftover of a habit's copy (Tempo, 29 Oct: tomorrow has its own)
  let waiting: TempoItem[] = state.waiting ?? [];
  const w = await db().from("items").select(cols).is("start_min", null).eq("state", "planned").eq("kind", "task").is("recurrence_id", null).or(`day.lt.${day},day.is.null`);
  if (!w.error) {
    const rows = (w.data ?? []) as Record<string, unknown>[], parents = [...new Set(rows.map((r) => r.parent_id).filter((x): x is string => typeof x === "string"))];
    let habitRoots = new Set<string>();
    if (parents.length) { const ps = await db().from("items").select("id,recurrence_id").in("id", parents); habitRoots = new Set(((ps.data ?? []) as { id: string; recurrence_id: string | null }[]).filter((x) => x.recurrence_id).map((x) => x.id)); }
    waiting = rows.filter((r) => !(typeof r.parent_id === "string" && habitRoots.has(r.parent_id))).map(fromRow);
  }
  // the rollover: the last 7 days' one-off blocks still planned with a time; the next 7 days; the reminders (PLAN 240)
  const [l, a, rm] = await Promise.all([
    db().from("items").select(cols).eq("state", "planned").eq("kind", "task").is("recurrence_id", null).not("start_min", "is", null).gte("day", addDays(day, -7)).lt("day", day),
    db().from("items").select(cols).eq("state", "planned").neq("kind", "buffer").gt("day", day).lte("day", addDays(day, 7)),
    db().from("reminders").select("id,text,day,time_min,done_at").or(`done_at.is.null,done_at.gte.${new Date(now - 86_400_000).toISOString()}`).order("day"),
  ]);
  const inRange = (from: string, to: string) => (r: Record<string, unknown>) => typeof r.day === "string" && r.day >= from && r.day <= to;
  const left = l.error ? state.left ?? [] : ((l.data ?? []) as Record<string, unknown>[]).filter(inRange(addDays(day, -7), addDays(day, -1))).filter((r) => r.start_min != null && r.state === "planned").map(fromRow);
  const ahead = a.error ? state.ahead ?? [] : ((a.data ?? []) as Record<string, unknown>[]).filter(inRange(addDays(day, 1), addDays(day, 7))).filter((r) => r.state === "planned").map(fromRow);
  const reminders = rm.error ? state.reminders ?? [] : ((rm.data ?? []) as Record<string, unknown>[]).map(reminderOf);
  if (wrote !== began || pending > 0 || mine < landed) return; // something was changed meanwhile (its own read is on its way), or a later read is already in
  landed = mine;
  set({ status: "ok", email: session.user.email, items, intervals, waiting, left, ahead, reminders, at: now, where: stage === "home" ? "home" : "tempo", moved, ...(state.shift && now - state.shift.at < SHIFT_MS ? { shift: state.shift } : {}) });
}

/* ------------------------------------------------------------------ the re-flow (PLAN 241) */

/** Tempo's day (its Settings: when the day starts, when planning stops); read once a day with the habits. */
let dayBounds = { dayStartMin: 420, planEndMin: 1320 };
/** How long the "what moved" note stays. */
const SHIFT_MS = 10 * 60_000;

/** Block `id` now runs start…start+dur: push what follows by what it has to (gaps first, fixed blocks stay, what can't fit
 *  goes to No set time). `items`: the day before the change. Best effort: if it fails the day stays as it was. */
async function reflow(items: TempoItem[], id: string, start: number, dur: number, at: Date): Promise<Change | null> {
  const r = reflowAfter(items, id, start, dur, { day: localDay(at.getTime()), nowMin: nowMinOf(at), ...dayBounds });
  if (!r) return null;
  try {
    // a buffer eaten to nothing is parked (5 min, skipped), not zeroed — Tempo's AB14
    const spent = r.shrinks.filter((x) => x.dur <= 0).map((x) => x.id);
    const { error } = await db().rpc("apply_reflow", { moves: r.moves, shrinks: r.shrinks.map((x) => (x.dur <= 0 ? { id: x.id, dur: 5 } : x)), unplace: r.unplace });
    if (error) throw error;
    if (spent.length) await db().from("items").update({ state: "skipped" }).in("id", spent);
    if (r.moved.length || r.off.length) state = { ...state, shift: { at: at.getTime(), moved: r.moved, off: r.off } };
    const put: Put[] = [...r.moves.map((m) => ({ id: m.id, start: m.start })), ...r.unplace.map((x) => ({ id: x, start: null })), ...r.shrinks.map((x) => (x.dur <= 0 ? { id: x.id, dur: 5, state: "skipped" as const } : { id: x.id, dur: x.dur }))];
    return { put: put.filter((x) => x.id !== id), moved: r.moved, off: r.off };
  } catch { return null; /* the plan stays put; Tempo re-flows it when it next opens */ }
}
/** A day's frame for lib/planmoves: today with its clock, another day without one. */
export const frameOf = (day: string, at = new Date()): Day => ({ day, nowMin: day === localDay(at.getTime()) ? nowMinOf(at) : null, ...dayBounds });

/** The writes of a change; `landed` fills with what the server took. */
async function writePut(put: Put[], landed: Put[]): Promise<void> {
  const own = put.filter((p) => p.plan !== undefined || p.planDur !== undefined || p.state || p.day !== undefined), rest = put.filter((p) => !own.includes(p));
  if (rest.length) {
    const { error } = await db().rpc("apply_reflow", { moves: rest.filter((p) => p.start != null).map((p) => ({ id: p.id, start: p.start })), shrinks: rest.filter((p) => p.dur !== undefined).map((p) => ({ id: p.id, dur: p.dur })), unplace: rest.filter((p) => p.start === null).map((p) => p.id) });
    if (error) throw error;
    landed.push(...rest);
  }
  const done = await Promise.all(own.map(async (p) => {
    const { error } = await db().from("items").update({ ...(p.start !== undefined ? { start_min: p.start } : {}), ...(p.dur !== undefined ? { dur_min: p.dur } : {}), ...(p.state ? { state: p.state } : {}),
      ...(p.plan !== undefined ? { plan_start_min: p.plan } : {}), ...(p.planDur != null ? { plan_dur_min: p.planDur, estimate_min: p.planDur } : {}), ...(p.day !== undefined ? { day: p.day } : {}) }).eq("id", p.id);
    if (!error) landed.push(p);
    return error;
  }));
  const bad = done.find((e) => e); if (bad) throw bad;
}

/**
 * A change to the plan made by hand (lib/planmoves), on screen at once, then written: what he moved himself with its plan,
 * what it pushed in one go. Refused: the screen goes back, whatever did land is put back too (the pushed ones go first,
 * all or nothing, so half a move can't leave two blocks on the same time), and it throws.
 */
let line: Promise<unknown> = Promise.resolve();
export async function tempoArrange(c: Change): Promise<void> {
  const was = [...state.items, ...(state.waiting ?? []), ...(state.left ?? []), ...(state.ahead ?? [])];
  const ids = new Set(c.put.map((p) => p.id)), back = show((i) => (ids.has(i.id) ? apply([i], c)[0] : i));
  const landed: Put[] = [];
  pending++;
  // two quick moves are written in the order he made them
  const before = line; let free = () => {}; line = new Promise<void>((r) => { free = r; });
  try {
    await before;
    await writePut(c.put, landed);
  } catch (e) {
    if (landed.length) await writePut(undoOf(was, { put: landed }).put, []).catch(() => { /* offline by now: the next read shows how it is */ });
    pending--; back(); void refreshTempo().catch(() => undefined); throw e;
  } finally { free(); }
  pending--;
  await refreshTempo();
}
/** A move or a new length that pushes what it lands on; one that isn't in the days read here is just written. */
async function push(id: string, start: number | null, dur?: number): Promise<boolean> {
  const it = [...state.items, ...(state.ahead ?? [])].find((i) => i.id === id), today = localDay(Date.now());
  if (!it || it.state !== "planned" || (start ?? it.start) == null) return false;
  const day = it.day ?? today, c = dropAt(day === today ? state.items : (state.ahead ?? []).filter((i) => i.day === day), id, start ?? it.start!, frameOf(day), dur);
  if (c) await tempoArrange(c);
  return true;
}
/** Today's blocks, with `it` too when it's waiting from another day. */
const withIt = (it: TempoItem) => (state.items.some((i) => i.id === it.id) ? state.items : [...state.items, it]);

/** No set time → a time today: placed there, and what it lands on moves after it (Tempo's place-from-the-strip). */
export async function tempoPlace(it: TempoItem, startMin: number, at = new Date()): Promise<void> {
  const before = withIt({ ...it, start: null });
  await patch(it.id, { day: localDay(at.getTime()), start_min: startMin, plan_start_min: startMin });
  await reflow(before, it.id, startMin, it.dur, at);
  await refreshTempo(at.getTime());
}

/**
 * The morning routine first (owner, 5 Dec): it goes to when you woke and what was planned before it goes right after it
 * (lib/startnext morningFirst); the rest of the day re-flows after the two together. Fixed blocks stay put.
 */
export async function tempoMorningFirst(it: TempoItem, startMin: number, at = new Date()): Promise<void> {
  const { moves, moved, span } = morningFirst(state.items, it, startMin);
  const rest = withIt({ ...it, start: null }).filter((i) => !moved.includes(i.id));
  const r = reflowAfter(rest, it.id, startMin, span, { day: localDay(at.getTime()), nowMin: nowMinOf(at), ...dayBounds });
  const { error } = await db().rpc("apply_reflow", { moves: [...moves, ...(r?.moves ?? []).filter((m) => m.id !== it.id)], shrinks: (r?.shrinks ?? []).map((x) => (x.dur <= 0 ? { id: x.id, dur: 5 } : x)), unplace: r?.unplace ?? [] });
  if (error) { await tempoPlace(it, startMin, at); return; } // the routine at least
  await patch(it.id, { day: localDay(at.getTime()), plan_start_min: startMin });
  const after = moves.slice(1).flatMap((m) => { const b = state.items.find((i) => i.id === m.id); return b ? [{ title: b.title, to: m.start }] : []; });
  if (after.length || r?.moved.length || r?.off.length) state = { ...state, shift: { at: at.getTime(), moved: [...after, ...(r?.moved ?? [])], off: r?.off ?? [] } };
  await refreshTempo(at.getTime());
}

/** Close the note. */
export function dismissShift(): void { set({ ...state, shift: undefined }); }

export async function signInTempo(email: string, password: string): Promise<string | null> {
  const { error } = await tempo().auth.signInWithPassword({ email, password });
  if (error) return error.message;
  if (stage === "bring") stage = "unknown"; // signed in: bring it over now
  await refreshTempo();
  if (state.moveError) return `Couldn't bring it all over: ${state.moveError}. Try again.`;
  return null;
}

export async function signOutTempo(): Promise<void> { await tempo().auth.signOut(); set({ status: "off", items: [] }); }

/** Today's Tempo blocks; fetched on first use, every 2 minutes and when the app comes back. */
export function useTempoDay(): TempoDayState {
  const [s, setS] = useState(state);
  useEffect(() => {
    subs.add(setS);
    const go = () => { if (document.visibilityState === "visible") void refreshTempo().catch((e) => set({ ...state, status: "error", error: errText(e) })); };
    go();
    const t = setInterval(go, TEMPO.everyMs);
    document.addEventListener("visibilitychange", go);
    return () => { subs.delete(setS); clearInterval(t); document.removeEventListener("visibilitychange", go); };
  }, []);
  return s;
}

/* ------------------------------------------------------------------ writes (PLAN 231) */

const MIN = 60_000;
const nowMinOf = (at: Date) => at.getHours() * 60 + at.getMinutes();
const userId = async () => (await db().auth.getSession()).data.session?.user.id ?? null;

/**
 * Something else starts while this runs (PLAN 265): `was` as it stood, how it was left (lib/tasklog switchAway) and what's
 * left of it. A planned task with a real part left is paused: what was worked stays as a done piece, the rest is a new
 * piece of it with a time after what starts now, or no time when the day has no room. Done still says done.
 */
export type Switched = Away & { was: TempoItem; at: number; /** The block that carries the rest. */ rest: string | null; /** Where it went; null: no time today. */ to: number | null };
const running = (exceptId?: string) => state.items.filter((i) => i.state === "running" && i.id !== exceptId);
const awayOf = (r: TempoItem, at: Date): Away => switchAway(r, workedMin(r, ivs(), at.getTime()), isFree(r));
/** The row a block that stops running gets. */
const stopped = (r: TempoItem, a: Away, at: Date): Record<string, unknown> => {
  const planned = r.planDur ?? r.dur, kept = Math.max(1, a.worked);
  if (a.how === "back") return { state: "planned", actual_start: null, actual_end: null, dur_min: planned };
  return { state: "done", actual_end: at.toISOString(), dur_min: kept, ...(a.how === "pause" ? { plan_dur_min: kept, estimate_min: Math.max(r.est ?? 0, planned) } : {}) };
};
/** Stop what runs. One at a time, so there is one to speak of; a second one (Tempo open elsewhere) is stopped too. */
async function stopRunning(at: Date, uid: string, exceptId?: string, list = running(exceptId)): Promise<Switched | null> {
  let first: Switched | null = null;
  for (const r of list) {
    const a = awayOf(r, at);
    let rest: string | null = a.how === "back" ? r.id : null;
    if (a.how === "pause") {
      // the rest first: if the second write fails there's a double to take off, never lost work
      const { data, error } = await db().from("items").insert({ user_id: uid, day: localDay(at.getTime()), title: r.title, category: r.category, kind: "task", locked: false, state: "planned",
        plan_start_min: r.planStart! + a.worked, plan_dur_min: a.left, start_min: null, dur_min: a.left, estimate_min: a.left, priority: r.priority ?? 2, parent_id: rootOf(r, state.items).id,
        notes: r.notes ?? null, steps: r.steps ?? null, due_date: r.dueDate ?? null, due_time_min: r.dueTimeMin ?? null }).select("id").single();
      if (error) throw error;
      rest = String((data as { id: string }).id);
    }
    try { await patch(r.id, stopped(r, a, at)); } catch (e) { if (a.how === "pause" && rest) await db().from("items").delete().eq("id", rest); throw e; }
    if (a.how === "back") { const { error } = await db().from("intervals").delete().eq("item_id", r.id); if (error) throw error; }
    else await closeIntervals(at, r.id);
    first ??= { ...a, was: r, at: at.getTime(), rest, to: null };
  }
  const { error } = await db().from("intervals").update({ ended_at: at.toISOString() }).is("ended_at", null);
  if (error) throw error;
  return first;
}
/** What's left of a paused task gets a time after what just started: pushing in where it fits, else the next free gap,
 *  else (work only) instead of something lighter. No room: no time, and the day says so. */
async function placeRest(s: Switched | null, from: number | null, at: Date): Promise<Switched | null> {
  const it = s?.rest ? state.items.find((i) => i.id === s.rest) : null;
  if (!s || !it) return s;
  const items = state.items.map((i) => (i.id === it.id ? { ...i, start: null } : i)), d = frameOf(localDay(at.getTime()), at);
  const fits = (c: Change | null) => c && c.put.every((p) => p.id !== it.id || (p.start != null && p.start + it.dur <= d.planEndMin)) ? c : null;
  const drop = from == null ? null : fits(dropAt(items, it.id, Math.ceil(from / 5) * 5, d)), gap = from == null ? null : nextGap(items, it.dur, from, d.planEndMin, it.id);
  const work = (t: string) => items.some((i) => i.title === t && i.category === "work");
  const c = drop && !drop.off.length ? drop : gap != null ? fits(dropAt(items, it.id, gap, d)) ?? drop : drop && it.category === "work" && !drop.off.some(work) ? drop : null;
  // it keeps the time it was planned for: a pause isn't a new plan
  const put: Put[] = c ? c.put.map(({ plan, ...p }) => (p.id === it.id ? p : { ...p, ...(plan !== undefined ? { plan } : {}) })) : it.start != null ? [{ id: it.id, start: null }] : [];
  if (!put.length) return s;
  try { await tempoArrange({ put, moved: [], off: [] }); } catch { return s; }
  return { ...s, to: put.find((p) => p.id === it.id)?.start ?? null };
}
/** Back to what ran before the switch (Undo): it runs on as if it never stopped. */
export async function tempoResume(s: Switched): Promise<void> {
  if (s.how === "pause" && s.rest) await tempoDelete(s.rest);
  const r = s.was;
  await patch(r.id, { state: "running", actual_start: r.actualStart, actual_end: null, start_min: r.start, dur_min: r.dur, plan_dur_min: r.planDur ?? r.dur, estimate_min: r.est ?? r.planDur ?? r.dur });
  if (s.how === "back") { const uid = await userId(); if (uid && r.actualStart) await openWork(r.id, new Date(r.actualStart), uid); }
  else { const { error } = await db().from("intervals").update({ ended_at: null }).eq("item_id", r.id).eq("ended_at", new Date(s.at).toISOString()); if (error) throw error; }
  await refreshTempo();
}

async function openWork(itemId: string, at: Date, uid: string): Promise<void> {
  const { error } = await db().from("intervals").insert({ item_id: itemId, kind: "work", user_id: uid, started_at: at.toISOString(), planned_min: null });
  if (error) throw error;
}

/** Start a Tempo block now. On screen at once: what ran stops, this one runs. What ran, if anything, is handed back. */
export async function tempoStart(item: TempoItem, at = new Date()): Promise<Switched | null> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  // one left from an earlier day (Missed, PLAN 240) comes to today, like one with no time
  const today = localDay(at.getTime()), other = !!item.day && item.day !== today && item.start != null;
  const nowMin = nowMinOf(at), moved = other || item.start == null || nowMin < item.start || nowMin - item.start >= 5;
  const row: Record<string, unknown> = { state: "running", actual_start: at.toISOString(), actual_end: null };
  if (item.start == null) Object.assign(row, { start_min: nowMin, dur_min: item.dur, day: today, ...(item.planStart == null ? { plan_start_min: nowMin, plan_dur_min: item.planDur ?? item.dur } : {}) }); // one that lost its time keeps the one it was planned for
  else if (other) Object.assign(row, { start_min: nowMin, day: today });
  else if (moved) row.start_min = nowMin;
  const was = running(item.id), ends = new Map(was.map((r) => [r.id, stopped(r, awayOf(r, at), at)]));
  // the day it's re-flowed around: what ran is done, at its worked length (barely begun: placed again below); this one
  // still at its old place
  const before = withIt(other ? { ...item, start: null } : item).map((i) => (ends.has(i.id) ? ((x) => (x.state === "planned" ? { ...x, start: null } : x))(withRow(i, ends.get(i.id)!)) : i));
  const back = show((i) => (i.id === item.id ? withRow(i, row) : ends.has(i.id) ? withRow(i, ends.get(i.id)!) : i));
  let left: Switched | null = null;
  try {
    left = await stopRunning(at, uid, item.id, was);
    const { error } = await db().from("items").update(row).eq("id", item.id);
    if (error) throw error;
    await openWork(item.id, at, uid);
  } catch (e) { back(); void refreshTempo().catch(() => undefined); throw e; }
  if (moved) await reflow(before, item.id, nowMin, item.dur, at);
  await refreshTempo(at.getTime());
  return placeRest(left, item.openEnded ? null : nowMin + item.dur, at);
}

/** Done with a Tempo block now (one that never ran is just marked done, its actuals left empty, as Tempo does). */
export async function tempoDone(item: TempoItem, at = new Date()): Promise<void> {
  const before = state.items, row: Record<string, unknown> = item.actualStart
    ? { state: "done", actual_end: at.toISOString(), dur_min: Math.max(1, Math.round((at.getTime() - Date.parse(item.actualStart)) / MIN)) }
    : { state: "done" };
  if (item.start == null && item.day && item.day !== localDay(at.getTime())) row.day = localDay(at.getTime()); // a waiting one, done today
  await patch(item.id, row);
  const c = await db().from("intervals").update({ ended_at: at.toISOString() }).is("ended_at", null).eq("item_id", item.id);
  if (c.error) throw c.error;
  // ran over: what follows moves after it (finishing early never pulls the day up)
  const nowMin = nowMinOf(at);
  if (item.actualStart && item.start != null && nowMin > item.start + item.dur) await reflow(before, item.id, item.start, nowMin - item.start, at);
  await refreshTempo(at.getTime());
}

/** Something not in the plan, started now: a new Tempo block (30 min to start with) that's running. Returns its id,
 *  and what ran before it. It has no planned time: it wasn't on the plan, and the score doesn't say it was (PLAN 265). */
export async function tempoLog(title: string, category: string, at = new Date(), dur = 30, openEnded = false): Promise<{ id: string; left: Switched | null }> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  const left = await stopRunning(at, uid);
  const nowMin = nowMinOf(at);
  const { data, error } = await db().from("items").insert({
    user_id: uid, day: localDay(at.getTime()), title, category, kind: "task", locked: false, state: "running",
    plan_start_min: null, plan_dur_min: dur, start_min: nowMin, dur_min: dur, estimate_min: dur, priority: 2, actual_start: at.toISOString(), open_ended: openEnded,
  }).select("id").single();
  if (error) throw error;
  const id = String((data as { id: string }).id);
  await openWork(id, at, uid);
  // what it lands on moves after it, as when a planned block is started now (PLAN 264); open-ended: nobody knows how far
  if (!openEnded) await reflow([...state.items.map((i) => (left?.how === "back" && i.id === left.was.id ? { ...i, start: null } : i)), { id, title, category, kind: "task", start: null, dur, state: "planned" }], id, nowMin, dur, at);
  await refreshTempo(at.getTime());
  return { id, left: await placeRest(left, openEnded ? null : nowMin + dur, at) };
}

/** Today's items as they stand now, outside a component. */
export const tempoNow = () => state.items;
export const tempoIntervals = () => state.intervals ?? [];
/** Told of every change to the plan, outside React. */
export const onTempo = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** What's not on today: waiting for a time, left behind in the last week, and the days ahead. */
export const tempoOther = (): TempoItem[] => [...(state.waiting ?? []), ...(state.left ?? []), ...(state.ahead ?? [])];
/** Whether it's connected, once that's known: a sentence said while the app is still opening waits for the plan, `ms` at most. */
export function tempoReady(ms = 6000): Promise<boolean> {
  if (state.status !== "loading") return Promise.resolve(tempoConnected());
  return new Promise((ok) => {
    const end = () => { clearTimeout(t); subs.delete(see); ok(tempoConnected()); }, see = (s: TempoDayState) => { if (s.status !== "loading") end(); };
    const t = setTimeout(end, ms); subs.add(see);
  });
}
export const tempoConnected = () => state.status === "ok" || state.status === "error";

/** Something that already happened, put in the plan as done (a block the band spotted, PLAN 231 idea 6). */
export async function tempoAddDone(title: string, category: string, from: number, to: number): Promise<string> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  const a = new Date(from), startMin = nowMinOf(a), len = Math.max(1, Math.round((to - from) / MIN));
  const { data, error } = await db().from("items").insert({
    user_id: uid, day: localDay(from), title, category, kind: "task", locked: false, state: "done",
    plan_start_min: null, plan_dur_min: len, start_min: startMin, dur_min: len, estimate_min: len, priority: 2,
    actual_start: a.toISOString(), actual_end: new Date(to).toISOString(),
  }).select("id").single();
  if (error) throw error;
  await refreshTempo();
  return String((data as { id: string }).id);
}

/** Planning from HealthOS (PLAN 233: "completely transfer to healthos … a simplified version"): new block, move, skip,
 *  delete — Tempo's own writes (a hand edit moves the plan too, as Tempo's `reschedule` does). */
export async function tempoPlan(title: string, category: string, startMin: number | null, durMin: number, day = localDay(Date.now()), locked = false, pushes = true): Promise<{ id: string; pushed: Change | null; back: Change | null }> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  const { data, error } = await db().from("items").insert({ user_id: uid, day, title, category, kind: "task", locked: locked && startMin != null, state: "planned",
    plan_start_min: startMin, plan_dur_min: durMin, start_min: startMin, dur_min: durMin, estimate_min: durMin, priority: 2 }).select("id").single();
  if (error) throw error;
  // what it lands on moves after it (Tempo's addAndReflow), on any day (PLAN 264)
  const id = String((data as { id: string }).id), fresh: TempoItem = { id, title, category, kind: "task", start: null, dur: durMin, state: "planned" };
  let items: TempoItem[] = [], pushed: Change | null = null;
  if (startMin != null && pushes) {
    if (day === localDay(Date.now())) { items = state.items; pushed = await reflow([...items, fresh], id, startMin, durMin, new Date()); }
    else {
      items = ((await loadDayPlan(day).catch(() => null)) ?? []).filter((i) => i.id !== id);
      const c = dropAt([...items, fresh], id, startMin, frameOf(day)), others = c && { ...c, put: c.put.filter((p) => p.id !== id) };
      if (others?.put.length) { await tempoArrange(others); pushed = others; }
    }
  }
  await refreshTempo();
  return { id, pushed, back: pushed && undoOf(items, pushed) };
}
/** Several blocks on a day at once, where they were worked out to go (lib/daycopy). Returns their ids, for Undo. */
export async function tempoPlanMany(rows: { title: string; cat: string; start: number; dur: number }[], day: string): Promise<string[]> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  const { data, error } = await db().from("items").insert(rows.map((r) => ({ user_id: uid, day, title: r.title, category: r.cat, kind: "task", locked: false, state: "planned",
    plan_start_min: r.start, plan_dur_min: r.dur, start_min: r.start, dur_min: r.dur, estimate_min: r.dur, priority: 2 }))).select("id");
  if (error) throw error;
  await refreshTempo();
  return (data ?? []).map((r) => String((r as { id: string }).id));
}
export async function tempoDeleteMany(ids: string[]): Promise<void> {
  const { error } = await db().from("items").delete().in("id", ids);
  if (error) throw error;
  await refreshTempo();
}
/** An added block taken off again, and what it pushed put back. */
export async function tempoUnplan(id: string, back: Change | null): Promise<void> { await tempoDelete(id); if (back?.put.length) await tempoArrange(back); }
export async function tempoMove(id: string, startMin: number, durMin?: number): Promise<void> {
  if (await push(id, startMin, durMin)) return;
  await patch(id, { start_min: startMin, plan_start_min: startMin, ...(durMin ? { dur_min: durMin, plan_dur_min: durMin, estimate_min: durMin } : {}) });
  await refreshTempo();
}
export async function tempoSkip(id: string): Promise<void> { await patch(id, { state: "skipped" }); await refreshTempo(); }
export async function tempoDelete(id: string): Promise<void> {
  const was = state, rid = (l?: TempoItem[]) => l?.filter((i) => i.id !== id);
  wrote++; set({ ...state, items: rid(state.items)!, ...(state.waiting ? { waiting: rid(state.waiting) } : {}), ...(state.left ? { left: rid(state.left) } : {}), ...(state.ahead ? { ahead: rid(state.ahead) } : {}) });
  const { error } = await db().from("items").delete().eq("id", id);
  if (error) { wrote++; set({ ...state, items: was.items, waiting: was.waiting, left: was.left, ahead: was.ahead }); throw error; }
  await refreshTempo();
}

/* ---- habits and the day's settings, from HealthOS (PLAN 236: "move all the habits and setting from it to here") ---- */

export type TempoCat = { key: string; label: string; color: string };
export type HabitsData = { habits: Rec[]; cats: TempoCat[]; settings: TempoSettings; done: Record<string, string[]> };

/** His habits still running (not ended before today), his categories, the settings row, and each habit's Done days this week. */
export async function loadHabits(now = Date.now()): Promise<HabitsData> {
  const today = localDay(now), from = addDays(today, -6);
  const [recs, cats, st, done] = await Promise.all([
    db().from("recurrences").select("*").eq("active", true),
    db().from("categories").select("key,label,color,sort").order("sort"),
    db().from("settings").select("*").maybeSingle(),
    db().from("items").select("recurrence_id,day").not("recurrence_id", "is", null).eq("state", "done").gte("day", from).lte("day", today),
  ]);
  if (recs.error) throw recs.error;
  const habits = (recs.data ?? []).map((r) => recOf(r as Record<string, unknown>)).filter((r) => !r.untilDay || r.untilDay >= today)
    .sort((a, b) => (a.atMin ?? 9999) - (b.atMin ?? 9999) || a.title.localeCompare(b.title));
  const d: Record<string, string[]> = {};
  for (const r of (done.data ?? []) as { recurrence_id: string; day: string }[]) (d[r.recurrence_id] ??= []).push(r.day);
  return { habits, cats: ((cats.data ?? []) as TempoCat[]).map(({ key, label, color }) => ({ key, label, color })), settings: settingsOf((st.data ?? null) as Record<string, unknown> | null), done: d };
}

const again = async () => { madeFor = ""; await refreshTempo(); };

export async function addHabit(d: HabitDraft, now = Date.now()): Promise<void> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  const { error } = await db().from("recurrences").insert(newHabitRow(d, uid, localDay(now)));
  if (error) throw error;
  await again(); // today's copy, if it's due today
}

/** The habit, and its copies from today on that are still only planned (what's started or done stays as it happened). */
export async function changeHabit(id: string, p: Partial<HabitDraft>, now = Date.now()): Promise<void> {
  const { rec, item } = habitPatch(p);
  if (Object.keys(rec).length) {
    const r = await db().from("recurrences").update(rec).eq("id", id).select("id");
    if (r.error) throw r.error;
    if (!r.data?.length) throw new Error("Couldn't change the habit — nothing was updated. Try again.");
  }
  if (Object.keys(item).length) {
    const r = await db().from("items").update(item).eq("recurrence_id", id).gte("day", localDay(now)).eq("state", "planned");
    if (r.error) throw r.error;
  }
  await again();
}

/** Ends it from today: every day before stays; today's and later copies go unless already started or done. */
export async function endHabit(id: string, now = Date.now()): Promise<void> {
  const today = localDay(now);
  const r = await db().from("recurrences").update({ until_day: addDays(today, -1) }).eq("id", id);
  if (r.error) throw r.error;
  const it = await db().from("items").delete().eq("recurrence_id", id).gte("day", today).eq("state", "planned");
  if (it.error) throw it.error;
  await refreshTempo();
}

export async function saveTempoSettings(p: Partial<TempoSettings>): Promise<void> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  const { error } = await db().from("settings").upsert({ user_id: uid, ...settingsRow(p), updated_at: new Date().toISOString() });
  if (error) throw error;
}

/* ------------------------------------------------------------------ the task sheet (PLAN 238) */

const ivs = () => state.intervals ?? [];
const patch = async (id: string, p: Record<string, unknown>) => {
  const back = show((i) => (i.id === id ? withRow(i, p) : i));
  pending++;
  const { error } = await db().from("items").update(p).eq("id", id);
  pending--;
  if (error) { back(); void refreshTempo().catch(() => undefined); throw error; }
};
const closeIntervals = async (at: Date, itemId?: string) => {
  let q = db().from("intervals").update({ ended_at: at.toISOString() }).is("ended_at", null);
  if (itemId) q = q.eq("item_id", itemId);
  const { error } = await q; if (error) throw error;
};

/** Start with a timer: the block's length becomes `dur` (null: keep it); open-ended has no end. */
export async function tempoStartFor(it: TempoItem, dur: number | null, openEnded: boolean, at = new Date()): Promise<Switched | null> {
  if (dur != null || openEnded) await patch(it.id, { ...(dur != null ? { dur_min: dur } : {}), open_ended: openEnded });
  return tempoStart({ ...it, dur: dur ?? it.dur, openEnded, planDur: it.planDur ?? it.dur }, at);
}

/** A 2nd run (Tempo's addSession): a new piece of the same task, running now, for `dur` minutes. Returns its id. */
export async function tempoContinue(it: TempoItem, dur: number, at = new Date()): Promise<{ id: string; left: Switched | null }> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  const left = await stopRunning(at, uid);
  const nowMin = nowMinOf(at), root = rootOf(it, state.items);
  const { data, error } = await db().from("items").insert({ user_id: uid, day: localDay(at.getTime()), title: it.title, category: it.category, kind: "task", locked: false, state: "running",
    plan_start_min: null, plan_dur_min: dur, start_min: nowMin, dur_min: dur, estimate_min: dur, priority: 2, parent_id: root.id, actual_start: at.toISOString(), notes: it.notes ?? null, steps: it.steps ?? null }).select("id").single();
  if (error) throw error;
  const id = String((data as { id: string }).id);
  await openWork(id, at, uid);
  await refreshTempo(at.getTime());
  return { id, left: await placeRest(left, nowMin + dur, at) };
}

/** A break inside a running block (planned length or open), and back to it — the block ends later by the break. */
export async function tempoBreak(it: TempoItem, plannedMin: number | null, at = new Date()): Promise<void> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  await closeIntervals(at, it.id);
  const { error } = await db().from("intervals").insert({ item_id: it.id, kind: "break", user_id: uid, started_at: at.toISOString(), planned_min: plannedMin });
  if (error) throw error;
  await refreshTempo(at.getTime());
}
export async function tempoBack(it: TempoItem, at = new Date()): Promise<void> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  await closeIntervals(at, it.id);
  await openWork(it.id, at, uid);
  // the block ends later by the break: what's left of it runs from now
  const nowMin = nowMinOf(at), left = Math.max(0, it.dur - workedMin(it, ivs(), at.getTime()));
  if (it.start != null && !it.openEnded) await reflow(state.items, it.id, it.start, nowMin + left - it.start, at);
  await refreshTempo(at.getTime());
}

/** More time on the timer. */
export async function tempoExtend(it: TempoItem, add: number, at = new Date()): Promise<void> {
  const dur = Math.max(5, it.dur + add), before = state.items;
  await patch(it.id, { dur_min: dur, open_ended: false });
  if (it.start != null) await reflow(before, it.id, it.start, dur, at);
  await refreshTempo();
}
/** "I started earlier": the start (and its first work stretch) moved back. */
export async function tempoEarlier(it: TempoItem, minutes: number): Promise<void> {
  if (!it.actualStart) return;
  const from = new Date(Date.parse(it.actualStart) - minutes * MIN);
  await patch(it.id, { actual_start: from.toISOString(), start_min: nowMinOf(from) });
  const first = ivs().filter((i) => i.itemId === it.id && i.kind === "work").sort((a, b) => a.from - b.from)[0];
  if (first) { const { error } = await db().from("intervals").update({ started_at: from.toISOString() }).eq("id", first.id); if (error) throw error; }
  await refreshTempo();
}
/** Started by mistake: back to planned, its tracked time gone (Tempo's reopen). */
export async function tempoUnstart(it: TempoItem, restore = false): Promise<void> {
  const d = await db().from("intervals").delete().eq("item_id", it.id); if (d.error) throw d.error;
  await patch(it.id, { state: "planned", actual_start: null, actual_end: null,
    ...(restore ? { day: it.day ?? null, start_min: it.start, dur_min: it.dur, plan_start_min: it.planStart ?? null,
      plan_dur_min: it.planDur ?? it.dur, open_ended: !!it.openEnded } : {}) });
  await refreshTempo();
}
/** Didn't do it after all (done → planned), the same. */
export const tempoReopen = tempoUnstart;
/** Fix when it really happened: the times, the length, and its tracked time as one stretch. */
export async function tempoFixTimes(it: TempoItem, from: number, to: number): Promise<void> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  const len = Math.max(1, Math.round((to - from) / MIN));
  await patch(it.id, { actual_start: new Date(from).toISOString(), actual_end: new Date(to).toISOString(), start_min: nowMinOf(new Date(from)), dur_min: len, state: "done" });
  const d = await db().from("intervals").delete().eq("item_id", it.id); if (d.error) throw d.error;
  const { error } = await db().from("intervals").insert({ item_id: it.id, kind: "work", user_id: uid, started_at: new Date(from).toISOString(), ended_at: new Date(to).toISOString(), planned_min: null });
  if (error) throw error;
  await refreshTempo();
}
export async function tempoUnskip(it: TempoItem): Promise<void> { await patch(it.id, { state: "planned" }); await refreshTempo(); }
/** To tomorrow, without a time (Tempo's strip places it). */
/* ------------------------------------------------------------------ reminders (PLAN 240 item 5) */

export async function tempoRemind(text: string, day: string, timeMin: number | null): Promise<string> {
  const uid = await userId(); if (!uid) throw new Error("Tempo isn't connected");
  const { data, error } = await db().from("reminders").insert({ user_id: uid, text: text.trim(), day, time_min: timeMin }).select("id").single();
  if (error) throw error;
  await refreshTempo();
  return String((data as { id: string }).id);
}
/** Taken off again (Undo of one just made). */
export async function tempoRemindDelete(id: string): Promise<void> {
  const { error } = await db().from("reminders").delete().eq("id", id);
  if (error) throw error;
  await refreshTempo();
}
/** Ticked (or un-ticked: null). */
export async function tempoRemindDone(id: string, done: boolean): Promise<void> {
  const { error } = await db().from("reminders").update({ done_at: done ? new Date().toISOString() : null }).eq("id", id);
  if (error) throw error;
  await refreshTempo();
}
export async function tempoRemindDay(id: string, day: string): Promise<void> {
  const { error } = await db().from("reminders").update({ day }).eq("id", id);
  if (error) throw error;
  await refreshTempo();
}
/** A missed one dropped: skipped, as Tempo's Drop. */
export async function tempoDrop(it: TempoItem): Promise<void> { await patch(it.id, { state: "skipped" }); await refreshTempo(); }

export async function tempoTomorrow(it: TempoItem, today = localDay(Date.now())): Promise<void> { await patch(it.id, { day: addDays(today, 1), start_min: null, plan_start_min: null, state: "planned" }); await refreshTempo(); }
/** To another day, No set time there (owner, 5 Dec: "addable to the day (either today or tomorrow or whatever day)"). */
export async function tempoToDay(it: TempoItem, day: string): Promise<void> { await patch(it.id, { day, start_min: null, plan_start_min: null, state: "planned" }); await refreshTempo(); }

/**
 * Plan a day (owner, 5 Dec: "an easy plan-tomorrow button that i can just line up, drag and adjust tasks easily"): the
 * lined-up tasks one after another from `fromMin` on `day`, stepping over its fixed blocks; one already in the plan
 * moves there (from any day), a new one is made.
 */
export async function tempoPlanDay(order: { title: string; cat: string; dur: number; item?: TempoItem }[], day: string, fromMin: number, fixed: { start: number; dur: number }[] = []): Promise<void> {
  let cur = fromMin;
  for (const e of order) {
    for (let k = 0; k < 20; k++) { const hit = fixed.find((f) => cur < f.start + f.dur && cur + e.dur > f.start); if (!hit) break; cur = hit.start + hit.dur; }
    if (e.item) await patch(e.item.id, { day, start_min: cur % 1440, plan_start_min: cur % 1440, dur_min: e.dur, plan_dur_min: e.dur, estimate_min: e.dur, state: "planned" });
    else await tempoPlan(e.title, e.cat, cur % 1440, e.dur, day, false, false);
    cur += e.dur;
  }
  await refreshTempo();
}
export async function tempoLength(it: TempoItem, dur: number): Promise<void> { if (await push(it.id, null, dur)) return; await patch(it.id, { dur_min: dur, plan_dur_min: dur, estimate_min: dur }); await refreshTempo(); }
export async function tempoRename(it: TempoItem, title: string, category?: string): Promise<void> { await patch(it.id, { title: title.trim(), ...(category ? { category } : {}) }); await refreshTempo(); }
export async function tempoNote(it: TempoItem, notes: string): Promise<void> { await patch(it.id, { notes: notes.trim() || null }); await refreshTempo(); }
export async function tempoSteps(it: TempoItem, steps: { t: string; done: boolean }[]): Promise<void> { await patch(it.id, { steps: steps.length ? steps : null }); await refreshTempo(); }

/** A change to a habit's copy, for "All future days" (owner, 7 Dec: "a small popup should pop up asking if i want to change
 * for today only or for all future ones"): the same fields on the habit (so copies not made yet get it) and on its later
 * copies still planned. Steps go on unticked. */
export type FutureEdit = { title?: string; category?: string; notes?: string | null; steps?: { t: string; done: boolean }[] | null; dur?: number; start?: number | null; locked?: boolean };
export async function tempoFuture(it: TempoItem, p: FutureEdit, now = Date.now()): Promise<void> {
  if (!it.recurrenceId) return;
  const rec: Record<string, unknown> = {}, row: Record<string, unknown> = {};
  if (p.title !== undefined) rec.title = row.title = p.title.trim();
  if (p.category !== undefined) rec.category = row.category = p.category;
  if (p.notes !== undefined) rec.notes = row.notes = p.notes?.trim() || null;
  if (p.steps !== undefined) rec.steps = row.steps = p.steps?.length ? p.steps.map((x) => ({ t: x.t, done: false })) : null;
  if (p.dur !== undefined) { rec.dur_min = p.dur; Object.assign(row, { dur_min: p.dur, plan_dur_min: p.dur, estimate_min: p.dur }); }
  if (p.start !== undefined) { rec.at_min = p.start; Object.assign(row, { start_min: p.start, plan_start_min: p.start }); }
  if (p.locked !== undefined) rec.locked = row.locked = p.locked;
  if (!Object.keys(rec).length) return;
  const r = await db().from("recurrences").update(rec).eq("id", it.recurrenceId).select("id");
  if (r.error) throw r.error;
  if (!r.data?.length) throw new Error("Couldn't change the habit — nothing was updated. Try again.");
  const today = localDay(now), from = it.day && it.day > today ? it.day : today;
  const q = await db().from("items").update(row).eq("recurrence_id", it.recurrenceId).gt("day", from).eq("state", "planned");
  if (q.error) throw q.error;
  await refreshTempo();
}

/* ---- the edit sheet (PLAN 243; owner, 2 Dec: "a page for tasks like an edit page we had in tempo, where i can quickly edit
 * things like length, category, etc") — each chip writes at once, as Tempo's 1A sheet does ---- */
/** Off the clock: back to No set time, on its day. */
export async function tempoNoTime(it: TempoItem): Promise<void> { await patch(it.id, { start_min: null, plan_start_min: null, state: "planned" }); await refreshTempo(); }
/** Fixed: the re-flow never moves it (Tempo's lock). */
export async function tempoLock(it: TempoItem, locked: boolean): Promise<void> { await patch(it.id, { locked }); await refreshTempo(); }
export async function tempoCategory(it: TempoItem, category: string): Promise<void> { await patch(it.id, { category }); await refreshTempo(); }

/**
 * Another day's plan (PLAN 250; owner, 3 Dec: "habits should be on every day or set days so when i check tomorrow why it
 * says nothing planned…??? for next days i should be able to click a small arrow and it should show the next day. tempo
 * app had it nailed"). As Tempo does on opening a day: the habits due that day are made (the next 14 days only; a day
 * gone by is only read), then the day is read.
 */
export async function loadDayPlan(day: string, now = Date.now(), mode: "open" | "preview" = "open"): Promise<TempoItem[] | null> {
  const { data: { session } } = await db().auth.getSession();
  if (!session) return null;
  const today = localDay(now);
  const cols = "id,title,category,kind,start_min,dur_min,state,alongside,open_ended,actual_start,actual_end,recurrence_id,parent_id,plan_dur_min,estimate_min,notes,steps,locked,plan_start_min,priority,due_date,due_time_min,window_start_min,window_end_min,day";
  let { data, error } = await db().from("items").select(cols).eq("day", day);
  if (error) throw error;
  if (day > today && day <= addDays(today, 14)) {
    const [recs, ex] = await Promise.all([db().from("recurrences").select("*").eq("active", true), db().from("recurrence_exceptions").select("recurrence_id,day").eq("day", day)]);
    if (mode === "preview" && (recs.error || ex.error)) throw new Error("Couldn't check tomorrow’s habits. Try again.");
    const due = dueOn((recs.data ?? []).map((r) => recOf(r as Record<string, unknown>)), day, (data ?? []).map((r) => (r as { recurrence_id: string | null }).recurrence_id),
      { excused: new Set((ex.data ?? []).map((r) => `${(r as { recurrence_id: string }).recurrence_id}|${day}`)) });
    // The preview checks for conflicts without creating tomorrow's habit copies.
    if (mode === "preview") return [
      ...(data ?? []).map((r) => fromRow(r as Record<string, unknown>)),
      ...due.map((r) => fromRow({ ...rowFor(r, day, session.user.id), id: "preview:" + r.id })),
    ];
    if (due.length) {
      for (const r of due) await db().from("items").insert(rowFor(r, day, session.user.id)); // one at a time: a copy Tempo made meanwhile is refused
      ({ data, error } = await db().from("items").select(cols).eq("day", day));
      if (error) throw error;
    }
  }
  return (data ?? []).map((r) => fromRow(r as Record<string, unknown>));
}

/** PLAN 255: the last week of blocks with their steps and notes, for Claude's snapshot (what he worked on). Read only. */
export async function loadWorkedOn(now = Date.now(), days = 7): Promise<TempoItem[] | null> {
  const { data: { session } } = await db().auth.getSession();
  if (!session) return null;
  const day = localDay(now);
  const cols = "id,title,category,kind,start_min,dur_min,state,alongside,open_ended,actual_start,actual_end,recurrence_id,parent_id,plan_dur_min,notes,steps,day";
  const { data, error } = await db().from("items").select(cols).gte("day", addDays(day, -(days - 1))).lte("day", day).limit(600);
  if (error) throw error;
  return (data ?? []).map((r) => fromRow(r as Record<string, unknown>));
}

/** The look-back (PLAN 243): the 14 days before today — every block and its tracked stretches. Read only. */
export async function loadLookBack(now = Date.now()): Promise<{ items: TempoItem[]; intervals: TempoInterval[] } | null> {
  const { data: { session } } = await db().auth.getSession();
  if (!session) return null;
  const day = localDay(now);
  const cols = "id,title,category,kind,start_min,dur_min,state,alongside,open_ended,actual_start,actual_end,recurrence_id,parent_id,plan_dur_min,estimate_min,notes,plan_start_min,locked,day";
  const { data, error } = await db().from("items").select(cols).gte("day", addDays(day, -14)).lt("day", day).limit(2000);
  if (error) throw error;
  const items = (data ?? []).map((r) => fromRow(r as Record<string, unknown>));
  const intervals: TempoInterval[] = [];
  const ids = items.filter((i) => i.state === "done" || i.state === "running").map((i) => i.id);
  for (let k = 0; k < ids.length; k += 100) {
    const iv = await db().from("intervals").select("id,item_id,kind,started_at,ended_at,planned_min").in("item_id", ids.slice(k, k + 100));
    if (!iv.error) intervals.push(...(iv.data ?? []).map((r) => intervalOf(r as Record<string, unknown>)));
  }
  return { items, intervals };
}

/** Every block from `from` to `to`, both days in: the week on the laptop (PLAN 265). Read only: no habit is made for a day just looked at. */
export async function loadSpan(from: string, to: string): Promise<TempoItem[] | null> {
  const { data: { session } } = await db().auth.getSession();
  if (!session) return null;
  const cols = "id,title,category,kind,start_min,dur_min,state,alongside,open_ended,actual_start,actual_end,recurrence_id,parent_id,plan_dur_min,estimate_min,notes,steps,locked,plan_start_min,priority,due_date,due_time_min,window_start_min,window_end_min,day";
  const { data, error } = await db().from("items").select(cols).gte("day", from).lte("day", to).limit(700);
  if (error) throw error;
  return (data ?? []).map((r) => fromRow(r as Record<string, unknown>)).filter((i) => i.day != null && i.day >= from && i.day <= to);
}

/** PLAN 267. Re-read both days before committing a preview. No push or silent displacement.
 * Each successful write registers its inverse. The same inverses cover failed saves and Undo. */
export async function bookPreview(day: string, rows: Booking[], split = false) {
  const uid = await userId(),
    now = new Date(),
    minute = nowMinOf(now);
  if (!uid || localDay(now.getTime()) !== day) throw new Error("Open today again to refresh the plan.");
  const next = addDays(day, 1);
  const [a, b] = await Promise.all([loadDayPlan(day, now.getTime(), "preview"), loadDayPlan(next, now.getTime(), "preview")]);
  if (uid !== (await userId())) throw new Error("Account changed. Reopen the plan.");
  if (!a || !b) throw new Error("Reconnect the plan and try again.");
  const stale = new Error("The plan changed. Check tomorrow in Plan, then reopen this preview.");
  const first = rows[0],
    parent = first?.item;
  if (
    split &&
    (!parent ||
      rows.length !== 1 ||
      parent.dur !== first.dur + 10 ||
      a.some((i) => i.state === "running") ||
      a.some((i) => i.id !== parent.id && occupied(i) && i.start! < minute + 10 && i.start! + i.dur > minute) ||
      (first.day === day && first.start < minute + 10))
  )
    throw stale;
  for (const [k, r] of rows.entries()) {
    const i = r.item,
      live = i && a.find((j) => j.id === i.id),
      dest = r.day === day ? a : b;
    if (i && (!live || !movable(live) || live.title !== i.title || live.start !== i.start || live.dur !== i.dur ||
      live.planDur !== i.planDur || live.planStart !== i.planStart || live.est !== i.est)) throw stale;
    if (
      ![day, next].includes(r.day) ||
      rows.slice(0, k).some((p) => overlaps(p, r)) ||
      dest.some((x) => x.id !== i?.id && x.state !== "skipped" && sameTitle(x.title, r.title)) ||
      !freeSlot(
        dest.filter((x) => x.id !== i?.id),
        r.day,
        r.start,
        r.start + r.dur,
        r.dur,
        live,
      )
    )
      throw stale;
  }
  const reverse: (() => Promise<void>)[] = [],
    ids: string[] = [];
  let started: string | null = null;
  const undo = async () => {
    if (uid !== (await userId())) throw new Error("Sign back in to restore the previous plan.");
    const errors = [];
    for (const f of [...reverse].reverse()) {
      try {
        await f();
      } catch (e) {
        errors.push(e);
      }
    }
    await refreshTempo();
    if (errors.length) throw new Error("Some changes could not be restored. Check Plan.");
  };
  const remove = (id: string, state: string) => async () => {
    const r = await db().from("items").delete().eq("id", id).eq("state", state);
    if (r.error) throw r.error;
  };
  pending++;
  try {
    for (const r of rows) {
      const i = r.item;
      if (i) {
        const before = {
          day,
          start_min: i.start,
          plan_start_min: i.planStart ?? null,
          dur_min: i.dur,
          plan_dur_min: i.planDur ?? i.dur,
          estimate_min: i.est ?? null,
        };
        const after = {
          day: r.day,
          start_min: r.start,
          plan_start_min: split && r.day === day ? (i.planStart ?? i.start ?? minute) + 10 : r.start,
          dur_min: r.dur,
          plan_dur_min: r.dur,
          estimate_min: r.dur,
        };
        const move = async (data: typeof before, from: typeof before) => {
          let q = db()
            .from("items")
            .update(data)
            .eq("id", i.id)
            .eq("state", "planned")
            .eq("day", from.day)
            .eq("dur_min", from.dur_min)
            .eq("locked", false);
          q = from.start_min == null ? q.is("start_min", null) : q.eq("start_min", from.start_min);
          q = from.plan_start_min == null ? q.is("plan_start_min", null) : q.eq("plan_start_min", from.plan_start_min);
          q = from.estimate_min == null ? q.is("estimate_min", null) : q.eq("estimate_min", from.estimate_min);
          const hit = await q.eq("plan_dur_min", from.plan_dur_min).select("id");
          if (hit.error) throw hit.error;
          if (hit.data?.length !== 1) throw stale;
        };
        await move(after, before);
        reverse.push(() => move(before, after));
        ids.push(i.id);
      } else {
        const res = await db()
          .from("items")
          .insert({
            user_id: uid,
            day: r.day,
            title: r.title,
            category: r.cat,
            kind: "task",
            locked: false,
            state: "planned",
            start_min: r.start,
            plan_start_min: r.start,
            dur_min: r.dur,
            plan_dur_min: r.dur,
            estimate_min: r.dur,
          })
          .select("id")
          .single();
        if (res.error) throw res.error;
        const id = String(res.data.id);
        reverse.push(remove(id, "planned"));
        ids.push(id);
      }
    }
    if (split && parent) {
      const res = await db()
        .from("items")
        .insert({
          user_id: uid,
          day,
          title: parent.title,
          category: parent.category,
          kind: "task",
          locked: false,
          state: "running",
          parent_id: parent.id,
          actual_start: now.toISOString(),
          start_min: minute,
          plan_start_min: parent.planStart ?? parent.start ?? minute,
          dur_min: 10,
          plan_dur_min: 10,
          estimate_min: parent.dur,
          notes: "First 10 minutes · Save my day",
        })
        .select("id")
        .single();
      if (res.error) throw res.error;
      started = String(res.data.id);
      reverse.push(remove(started, "running"));
      await openWork(started, now, uid);
    }
  } catch (e) {
    pending--;
    await undo();
    throw e;
  }
  pending--;
  await refreshTempo();
  return { ids, started, at: now.getTime(), undo };
}
