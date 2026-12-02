/**
 * How much pressure a thing is under, and why.
 *
 * Three inputs, exactly as the owner specified: **the deadline, how long the thing takes, and
 * the priority you gave it.**
 *
 *   > "The priority system: should be an equation… calculate it based on deadline, estimated
 *   >  time, added priority, etc. Like as the deadline approaches it gets more priority in the
 *   >  day calendar."
 *
 * The load-bearing idea is **slack**, not time remaining:
 *
 *     slack = minutes until the deadline − minutes the thing still needs
 *
 * A 15-minute errand due in three hours is relaxed. A three-hour job due in three hours is
 * already at the wire, even though the clock says the same thing about both. Counting time
 * remaining alone cannot tell those apart, which is why estimate had to be an input rather
 * than a decoration.
 *
 * When slack goes negative the thing **no longer fits before its deadline** — you could start
 * this second and still be late. That is reported as a fact (`wontFit`) rather than as a band,
 * because it is information you can act on, not a verdict on you (PLAN.md §3.7).
 *
 * Deliberately a pure function and not a stored column: if the curve is wrong, change these
 * four numbers and the tests. LifeOS's priority system became unusable the moment it became
 * configurable, and this is the same shape of thing.
 *
 * Pure, so the arithmetic is testable without a DOM (PLAN.md §3.3).
 */

const MIN_PER_DAY = 1440;

export const URGENCY_BANDS = ["none", "soon", "close", "urgent", "overdue"] as const;
export type UrgencyBand = (typeof URGENCY_BANDS)[number];

/** Beyond this there is nothing useful to say, and saying it anyway is how an app becomes noise. */
export const HORIZON_MIN = 14 * MIN_PER_DAY;

/** What a deadline looks like to this module. */
export type Deadline = {
  dueDate: string | null;
  /** Minutes from midnight. Null = due that day, no particular hour. */
  dueTimeMin?: number | null;
  /** Minutes of work still owed. Drives slack; 0 when unknown. */
  estimateMin?: number | null;
  priority?: 1 | 2 | 3;
};

export type Urgency = {
  band: UrgencyBand;
  /** Whole days until the deadline. Negative = past. Null when there is no deadline. */
  daysLeft: number | null;
  /** Minutes until the deadline. Null when there is no deadline. */
  minsLeft: number | null;
  /** Minutes spare once the work is accounted for. Negative means it no longer fits. */
  slackMin: number | null;
  /** True when starting right now would still miss the deadline. */
  wontFit: boolean;
  /** 0–1, for ordering a day. Rises as the deadline nears and with the priority you set. */
  score: number;
};

const NONE: Urgency = {
  band: "none", daysLeft: null, minsLeft: null, slackMin: null, wontFit: false, score: 0,
};

/** Whole days between two YYYY-MM-DD strings, local, DST-safe. */
export function daysBetween(from: string, to: string): number {
  const [ay, am, ad] = from.split("-").map(Number);
  const [by, bm, bd] = to.split("-").map(Number);
  // Noon on both ends so a DST shift can never round the difference to the wrong day.
  const a = new Date(ay, am - 1, ad, 12).getTime();
  const b = new Date(by, bm - 1, bd, 12).getTime();
  return Math.round((b - a) / 86_400_000);
}

/**
 * What a manually-set priority is worth, expressed as **minutes of slack**.
 *
 * A "must" behaves as if it had 20 fewer minutes of spare time, a "could" as if it had 20 more.
 * That is enough to order two things whose deadlines are genuinely a tie, and far too little to
 * jump a task whose deadline is meaningfully closer — which is the rule (PLAN.md C3): priority
 * is a tiebreak, never an override. The old version multiplied the whole score by a per-band
 * weight, so on a day full of same-day deadlines (where every `nearness` rounds to ~0.99) the
 * weight became the only thing that mattered and a low-priority task due at 16:00 sorted below
 * a high-priority one due at 17:00.
 */
const PRIORITY_SLACK_NUDGE: Record<1 | 2 | 3, number> = {
  1: -20, // must — behaves as if 20 minutes tighter
  2: 0, // should
  3: 20, // could — behaves as if 20 minutes looser
};

export function urgencyOf(
  d: Deadline,
  today: string,
  nowMin = 0,
): Urgency {
  if (!d.dueDate) return NONE;

  const daysLeft = daysBetween(today, d.dueDate);
  // A deadline with no time is due by the end of that day, which is the least alarming reading
  // and the only honest one — "by Tuesday" does not mean "by Tuesday 00:00".
  const dueAt = d.dueTimeMin ?? MIN_PER_DAY;
  const minsLeft = daysLeft * MIN_PER_DAY + dueAt - nowMin;

  const estimate = Math.max(0, d.estimateMin ?? 0);
  const slackMin = minsLeft - estimate;

  // The bands are what the day is *drawn* from, so each one has to mean something a person
  // would recognise, not just a slot on a ramp:
  //
  //   urgent  slack fits inside what is left of a day  — this has to happen now-ish
  //   close   slack fits inside the next few days      — this week's problem
  //   soon    somewhere inside the horizon             — worth a whisper, nothing more
  //
  // `urgent` used to start at **two days** of slack, which meant a task you could leave until
  // tomorrow afternoon was drawn exactly like one you could no longer finish in time (owner,
  // S3: *"a task with 17 hours of slack is red"*). Twelve hours is the honest line: more than
  // that and it does not have to be today.
  const band: UrgencyBand =
    minsLeft < 0
      ? "overdue"
      : slackMin <= MIN_PER_DAY / 2
        ? "urgent"
        : slackMin <= 3 * MIN_PER_DAY
          ? "close"
          : slackMin <= HORIZON_MIN
            ? "soon"
            : "none";

  // Order by slack, with priority worth only a few minutes of it (above). Squared so the curve
  // is flat while a deadline is distant and steepens as it closes — matching "as the deadline
  // approaches it gets more priority" rather than rising linearly from a fortnight away.
  const orderSlack = Math.max(0, slackMin) + PRIORITY_SLACK_NUDGE[d.priority ?? 2];
  const nearness =
    minsLeft < 0 ? 1 : 1 - Math.min(Math.max(orderSlack, 0), HORIZON_MIN) / HORIZON_MIN;
  const score = Math.min(1, nearness ** 2);

  return {
    band,
    daysLeft,
    minsLeft,
    slackMin,
    wontFit: minsLeft >= 0 && slackMin < 0,
    score,
  };
}

/** Short label for the chip. Null when the deadline isn't worth mentioning yet. */
export function urgencyLabel(u: Urgency): string | null {
  if (u.minsLeft === null) return null;

  if (u.band === "overdue") {
    const late = -u.minsLeft;
    if (late < MIN_PER_DAY) return `${Math.max(1, Math.round(late / 60))}h over`;
    return `${Math.round(late / MIN_PER_DAY)}d over`;
  }

  // The most useful thing to say when it no longer fits is that it no longer fits.
  if (u.wontFit) return "won't fit";

  if (u.band === "urgent") {
    if (u.minsLeft < 60) return `${u.minsLeft}m left`;
    if (u.minsLeft < MIN_PER_DAY) return `${Math.floor(u.minsLeft / 60)}h left`;
    return u.daysLeft === 1 ? "due tmrw" : `${u.daysLeft}d left`;
  }
  if (u.band === "close") return `${u.daysLeft}d left`;

  // "soon" carries an edge tint but no text — 12 days out is worth a whisper, not a label.
  return null;
}

/**
 * Whether this deadline has earned `--warn`.
 *
 * **`--warn` means exactly one thing in this app: something is wrong that you cannot now fix
 * by working harder.** An error, a clash, a deadline already gone, or work that no longer fits
 * before its deadline. It is not "behind schedule", not "over an estimate", not "a deadline
 * exists" — those are facts about the day, and the day is allowed to have facts in it.
 *
 * Soft rule 7 is *never make the user feel bad*, and the way that rule actually got broken was
 * not one loud thing but four quiet ones sharing a colour: the missed outline, the missed word,
 * the urgency edge and a two-minute overrun were all the same red, so the red stopped carrying
 * information (owner, S3: *"the alarm colour is doing so much work it has stopped meaning
 * anything"*). One predicate, used everywhere the colour is chosen, is what keeps it scarce.
 */
export function isAlarming(u: Urgency): boolean {
  return u.band === "overdue" || u.wontFit;
}
