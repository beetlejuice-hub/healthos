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
};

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
  actualEnd: (r.actual_end as string | null) ?? null,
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
