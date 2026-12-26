/**
 * Your day from Tempo (PLAN 230 phase 1; owner, 1 Dec: "integrate the tempo app (daily planning and todo) into this app w
 * a simple day overview, what comes next, what i am doing rn"). Tempo's blocks for today → what's on now (running, or
 * planned for this minute and not started), what's next and when, and what's left. Buffers are slack, not plans; a block
 * "alongside" sits beside the day and is never "now" or "next"; a break counts as now while it runs. Minutes are Tempo's:
 * from local midnight, past 1440 after midnight. Pure.
 */

export type TempoItem = {
  id: string; title: string; category: string; kind: "task" | "buffer" | "break";
  start: number | null; dur: number; state: "planned" | "running" | "done" | "skipped";
  alongside?: boolean; openEnded?: boolean; actualStart?: string | null; actualEnd?: string | null;
  /** The habit it's a copy of (Tempo's recurrence), if any (PLAN 237). */
  recurrenceId?: string | null;
  /** PLAN 238: the first piece of the task this one continues (a 2nd run, the rest after "Not finished"). */
  parentId?: string | null;
  /** What the morning meant: the planned length (Partial measures the rest against it). */
  planDur?: number | null;
  /** How long the whole task was meant to take when it was made; a paused piece keeps it (PLAN 265). */
  est?: number | null;
  notes?: string | null;
  steps?: { t: string; done: boolean }[] | null;
  /** PLAN 241, for the re-flow: fixed (never moved), what the morning meant, how much it matters, its deadline and window. */
  locked?: boolean; planStart?: number | null; priority?: 1 | 2 | 3; dueDate?: string | null; dueTimeMin?: number | null;
  windowStart?: number | null; windowEnd?: number | null;
  /** The day it's on (No set time lists ones from earlier days too); null: no day. */
  day?: string | null;
};

/** A tracked stretch (Tempo's intervals): work or a break, open while `to` is null. */
export type TempoInterval = { id: string; itemId: string; kind: "work" | "break"; from: number; to: number | null; plannedMin?: number | null };
export const intervalOf = (r: Record<string, unknown>): TempoInterval => ({
  id: String(r.id), itemId: String(r.item_id), kind: r.kind === "break" ? "break" : "work", from: Date.parse(String(r.started_at)),
  to: r.ended_at ? Date.parse(String(r.ended_at)) : null, plannedMin: typeof r.planned_min === "number" ? r.planned_min : null,
});

export type TempoNow = {
  now: (TempoItem & { how: "running" | "due"; leftMin: number }) | null;
  next: (TempoItem & { inMin: number }) | null;
  /** Planned blocks still to come (with a time) and ones with no set time, not done or skipped. */
  left: number; noTime: number; done: number; total: number;
  /** Minutes free before the next block, when nothing is on now. */
  freeMin: number | null;
  /** Today's blocks with a time, in order, for the strip. */
  line: TempoItem[];
};

/** A database row (Tempo's `items` table) → the bits HealthOS shows. */
export const fromRow = (r: Record<string, unknown>): TempoItem => ({
  id: String(r.id), title: String(r.title ?? ""), category: String(r.category ?? ""), kind: (r.kind as TempoItem["kind"]) ?? "task",
  start: typeof r.start_min === "number" ? r.start_min : null, dur: typeof r.dur_min === "number" ? r.dur_min : 30,
  state: (r.state as TempoItem["state"]) ?? "planned", alongside: !!r.alongside, openEnded: !!r.open_ended, actualStart: (r.actual_start as string | null) ?? null,
  actualEnd: (r.actual_end as string | null) ?? null, ...(typeof r.recurrence_id === "string" ? { recurrenceId: r.recurrence_id } : {}),
  ...(typeof r.parent_id === "string" ? { parentId: r.parent_id } : {}), ...(typeof r.plan_dur_min === "number" ? { planDur: r.plan_dur_min } : {}), ...(typeof r.estimate_min === "number" ? { est: r.estimate_min } : {}),
  ...(typeof r.notes === "string" && r.notes ? { notes: r.notes } : {}),
  ...(r.locked ? { locked: true } : {}), ...(typeof r.plan_start_min === "number" ? { planStart: r.plan_start_min } : {}),
  ...(r.priority === 1 || r.priority === 3 ? { priority: r.priority } : {}), ...(typeof r.due_date === "string" ? { dueDate: r.due_date } : {}),
  ...(typeof r.due_time_min === "number" ? { dueTimeMin: r.due_time_min } : {}), ...(typeof r.window_start_min === "number" ? { windowStart: r.window_start_min } : {}),
  ...(typeof r.window_end_min === "number" ? { windowEnd: r.window_end_min } : {}), ...("day" in r ? { day: (r.day as string | null) ?? null } : {}), ...(Array.isArray(r.steps) ? { steps: (r.steps as { t: unknown; done: unknown }[]).filter((x) => typeof x?.t === "string").map((x) => ({ t: String(x.t), done: !!x.done })) } : {}),
});

export function tempoNow(items: TempoItem[], nowMin: number, nowMs?: number): TempoNow {
  const real = items.filter((i) => i.kind !== "buffer");
  const timed = real.filter((i) => i.start != null && !i.alongside).sort((a, b) => a.start! - b.start!);
  const running = real.find((i) => i.state === "running");
  const due = !running ? timed.find((i) => i.state === "planned" && i.start! <= nowMin && nowMin < i.start! + i.dur) : undefined;
  const on = running ?? due ?? null;
  const endOf = (i: TempoItem) => {
    if (i.state === "running" && i.actualStart && nowMs != null) {
      const ran = Math.max(0, Math.round((nowMs - Date.parse(i.actualStart)) / 60_000));
      return nowMin + Math.max(0, i.dur - ran);
    }
    return (i.start ?? nowMin) + i.dur;
  };
  const nextOne = timed.find((i) => i.state === "planned" && i.id !== on?.id && i.start! >= nowMin) ?? null;
  const tasks = real.filter((i) => i.kind === "task");
  return {
    now: on ? { ...on, how: running ? "running" : "due", leftMin: Math.max(0, endOf(on) - nowMin) } : null,
    next: nextOne ? { ...nextOne, inMin: nextOne.start! - nowMin } : null,
    left: tasks.filter((i) => (i.state === "planned" || i.state === "running") && i.start != null && i.start + i.dur > nowMin).length,
    noTime: tasks.filter((i) => i.state === "planned" && i.start == null).length,
    done: tasks.filter((i) => i.state === "done").length,
    total: tasks.filter((i) => i.state !== "skipped").length,
    freeMin: !on && nextOne ? nextOne.start! - nowMin : null,
    line: timed,
  };
}

export const hm = (min: number) => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
export const dur = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}` : `${Math.max(0, Math.round(min))} min`);
