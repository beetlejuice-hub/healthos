/** Tempo's Item (Tempo src/lib/types.ts), as its re-flow engine sees it — copied with the engine (PLAN 241). */
type Step = { t: string; done: boolean };
/**
 * One entity for everything on the board (PLAN.md §4).
 *
 * An item with `start === null` is in the backlog. An item with a `start` is on the timeline.
 * There is no second table and no second type — Ledger's clearest lesson was that one entity
 * beat two every single time the two had to agree about something.
 */

/**
 * Was a fixed six-member union — now whatever key a loaded `CategoryDef` (see `categories.ts`)
 * happens to have, since X1 let the owner add, rename and delete categories. Kept as a type
 * alias rather than inlining `string` everywhere `Category` was already written, so the two
 * dozen `category: Category` fields below don't all need touching for what is really a rename.
 */
export type Category = string;

/** `buffer` is a planned gap the engine may shrink. `break` is a real one you took. */
export type Kind = "task" | "buffer" | "break";

export type ItemState = "planned" | "running" | "done" | "skipped";

export type Item = {
  id: string;
  /** YYYY-MM-DD, local. `null` = backlog. */
  day: string | null;
  title: string;
  category: Category;
  kind: Kind;
  /** The engine never moves a locked item. Barber, meetings, anything with a real time. */
  locked: boolean;

  /**
   * Three time layers, deliberately (PLAN.md §4):
   *   planStart / planDur   what you intended this morning — only changes when you edit by hand
   *   start / dur           where the engine currently has it
   *   actualStart / actualEnd   what really happened
   * This is what makes the ghost, "reset day to plan", and an honest log all possible.
   * Minute values are minutes from local midnight, so 14:20 is 860.
   */
  planStart: number | null;
  planDur: number;
  start: number | null;
  dur: number;

  actualStart: string | null;
  actualEnd: string | null;
  state: ItemState;

  estimateMin: number | null;
  priority: 1 | 2 | 3;
  dueDate: string | null;
  /** Minutes from midnight the deadline falls at. Null = that day, no particular hour. */
  dueTimeMin: number | null;
  /** Context belonging to this block. Not a notes system — it dies with the task. */
  notes: string | null;
  /** Steps — a checklist inside the task (D2). Null = none. */
  steps?: Step[] | null;

  recurrenceId: string | null;
  pomodoro: { work: number; break: number } | null;
  sort: number;

  /**
   * Where the engine may place this, when it has no time of its own. Null means the day's own
   * bounds — an untouched chore can go anywhere. See `placement.ts`.
   */
  windowStart: number | null;
  windowEnd: number | null;

  /** Total minutes this job needs across all its sessions. Set on the root only (budget.ts). */
  budgetMin: number | null;
  /** The root session this one counts towards. Null for ordinary blocks and for roots. */
  parentId: string | null;
  /**
   * No set end — an Open Window (DR). `dur` is still there, as a rough length the timeline can
   * draw and the engine can plan around, but it is never treated as a deadline. Optional because
   * the column arrived after most of the code that builds items did: absent means false.
   */
  openEnded?: boolean;
  /** Sits beside the day (GG3): never pushes, never pushed. Absent means false. */
  alongside?: boolean;
  /** RC1: the minutes this task is being (or was) raced against. Absent / null = not raced. */
  raceTarget?: number | null;
  /**
   * Set only on a *drawn* copy that was clamped at the day's edge (AB3): its real length, so the
   * label says what actually ran while the shape stops at 06:00 (AB10). Never stored.
   */
  fullDur?: number;
};

/** What you can create or change by hand. Everything else is the app's business. */
