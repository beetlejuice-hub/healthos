/**
 * Ported from Tempo (PLAN 250; owner, 3 Dec: "pls pls add back the quick task add from tempo").
 * **The smart line (HH3; owner, 3 Nov).** *"i tend to ignore the app cause it takes time to
 * rearrange once i miss something or takes longer or plans change. i should have smart chat, where
 * i can type TASK - TIME or in the other order, and it should find the task… it should recognize
 * things like midnight, eod, half an hour, 15:24… if i say TASK, 1h30m, it should make it that
 * length. also recignize if i say locked"*. Reads one line into a title, a when, a length and
 * "locked", in any order, then finds what it means among what's already there. Pure.
 */

import { distance, normal } from "./similar";

export type Parsed = {
  title: string;
  /** Minutes on the day (may run past 24:00 — midnight is 1440), "now", or none given. */
  at: number | "now" | null;
  dur: number | null;
  locked: boolean;
  /** Days from the day it's typed on: 0 today, 1 tomorrow… null = not said. */
  dayOffset: number | null;
};

export type LineCtx = { nowMin: number; dayEnd: number; weekday: number; today: boolean };

const H = "(?:h|hr|hrs|hour|hours)";
const M = "(?:m|min|mins|minute|minutes)";
const DAYS: Array<[RegExp, number]> = [
  [/^sun(?:day)?$/, 0], [/^mon(?:day)?$/, 1], [/^tue(?:s|sday)?$/, 2], [/^wed(?:nesday)?$/, 3],
  [/^thu(?:r|rs|rsday)?$/, 4], [/^fri(?:day)?$/, 5], [/^sat(?:urday)?$/, 6],
];

// A length — "1h30m", "1.5h", "90 min", "half an hour", "an hour and a half". Before times, so
// "1.5h" is never read as 01:05.
export const lengthOf = (str: string): number | null => {
  const t = str.toLowerCase().trim();
  if (/^(?:an?|one)\s+hour\s+and\s+a\s+half$|^hour\s+and\s+a\s+half$/.test(t)) return 90;
  if (/^half\s+(?:an\s+)?hour$/.test(t)) return 30;
  if (/^(?:a\s+)?quarter(?:\s+of\s+an)?\s+hour$/.test(t)) return 15;
  if (/^(?:an?|one)\s+hour$/.test(t)) return 60;
  let m = t.match(new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*${H}\\s*(?:(\\d+)\\s*${M}?)?$`));
  if (m) return Math.round(parseFloat(m[1].replace(",", ".")) * 60) + (m[2] ? Number(m[2]) : 0);
  m = t.match(new RegExp(`^(\\d+)\\s*${M}$`));
  if (m) return Number(m[1]);
  return null;
};
export const LEN = `(?:(?:an?|one)\\s+hour\\s+and\\s+a\\s+half|hour\\s+and\\s+a\\s+half|half\\s+(?:an\\s+)?hour|(?:a\\s+)?quarter(?:\\s+of\\s+an)?\\s+hour|(?:an?|one)\\s+hour|\\d+(?:[.,]\\d+)?\\s*${H}(?:\\s*\\d+\\s*${M}?)?|\\d+\\s*${M})`;


/** An hour said without am/pm: the next time it comes round, so "at 3" at 10:00 is 15:00. */
function hourFor(h: number, m: number, ctx: LineCtx, sameDay: boolean): number {
  if (h >= 13 || h === 0) return h * 60 + m;
  if (!sameDay) return (h < 7 ? h + 12 : h) * 60 + m;
  const am = (h % 12) * 60 + m;
  if (am >= ctx.nowMin - 30) return am;
  return (h % 12 + 12) * 60 + m;
}

/** "after lunch", "before bed": a time of day said in words, and the half of the clock it means. */
const AROUND: Array<[RegExp, (ctx: LineCtx) => number, "am" | "pm"]> = [
  [/\s(?:right\s+)?before\s+(?:going\s+to\s+)?(?:bed(?:time)?|sleep)(?=[\s,.!-])/i, (c) => c.dayEnd - 30, "pm"],
  [/\safter\s+breakfast(?=[\s,.!-])/i, () => 9 * 60, "am"],
  [/\sbefore\s+lunch(?=[\s,.!-])/i, () => 11 * 60 + 30, "am"],
  [/\safter\s+lunch(?=[\s,.!-])/i, () => 13 * 60 + 30, "pm"],
  [/\sbefore\s+dinner(?=[\s,.!-])/i, () => 18 * 60, "pm"],
  [/\safter\s+work(?=[\s,.!-])/i, () => 18 * 60, "pm"],
  [/\safter\s+dinner(?=[\s,.!-])/i, () => 19 * 60 + 30, "pm"],
];
const PART: Record<string, [number, "am" | "pm"]> = {
  morning: [9 * 60, "am"], afternoon: [15 * 60, "pm"], evening: [19 * 60, "pm"], night: [20 * 60, "pm"],
};
/** From here on a part of the day is the evening: said late, it's now, never tomorrow. */
const EVENING = 18 * 60;

/** Moments, not work: getting up and going to bed take no time from the day. */
const MOMENT = /^(?:wake(?:\s+up)?|get\s+up|getting\s+up|alarm|(?:go(?:ing)?\s+to\s+)?bed(?:time)?|go\s+to\s+sleep|sleep\s+time)$/i;
export const isMoment = (title: string) => MOMENT.test(title.trim());
export const MOMENT_MIN = 5;
const RISE = /^(?:wake(?:\s+up)?|get\s+up|getting\s+up|alarm)$/i;

export function parseLine(text: string, ctx: LineCtx): Parsed {
  let s = ` ${text} `;
  let at: Parsed["at"] = null;
  let dur: number | null = null;
  let locked = false;
  let dayOffset: number | null = null;
  const take = (re: RegExp, on: (m: RegExpMatchArray) => boolean | void) => {
    const m = s.match(re);
    if (!m || m.index === undefined) return;
    if (on(m) === false) return;
    s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`;
  };

  take(/\s(?:locked|lock|fixed)(?=[\s,.!-])/i, () => { locked = true; });

  // "tomorrow evening", "this afternoon", "in the morning", "after lunch": used when no clock time is
  // said, and it settles which 7 "at 7" is. "Morning stack" stays a name: a part of the day only
  // counts after a day, "this" or "in the".
  let part: number | null = null;
  let half: "am" | "pm" | null = null;
  const setPart = (at0: number, h: "am" | "pm") => { part = at0; half = h; };
  take(/\s(?:(this)|in\s+the)\s+(morning|afternoon|evening)(?=[\s,.!-])/i, (m) => {
    const w = m[2].toLowerCase();
    setPart(...PART[w]);
    if (m[1]) dayOffset = 0;
    // "in the morning", said once the morning is over, is the next one
    else if (w === "morning" && ctx.today && ctx.nowMin >= 12 * 60 && !/\s(?:today|tomorrow|tmrw|tmr)(?=[\s,.!-])/i.test(s)) dayOffset = 1;
  });
  if (part === null) {
    const m = s.match(/\s(today|tomorrow|tmrw|tmr|sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)\s+(morning|afternoon|evening|night)(?=[\s,.!-])/i);
    if (m && m.index !== undefined) {
      setPart(...PART[m[2].toLowerCase()]);
      s = `${s.slice(0, m.index)} ${m[1]} ${s.slice(m.index + m[0].length)}`;
    }
  }
  if (part === null) for (const [re, when, h] of AROUND) {
    take(re, () => setPart(when(ctx), h));
    if (part !== null) break;
  }

  take(/\s(today|tonight|tomorrow|tmrw|tmr|sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)(?=[\s,.!-])/i, (m) => {
    const w = m[1].toLowerCase();
    if (w === "today" || w === "tonight") { dayOffset = 0; if (w === "tonight" && part === null) setPart(...PART.night); }
    else if (w.startsWith("tom") || w.startsWith("tm")) dayOffset = 1;
    else {
      const d = DAYS.find(([re]) => re.test(w))![1];
      dayOffset = (d - ctx.weekday + 7) % 7;
    }
  });
  // no day said on another day's page is that day: "8:00" there is the morning
  const sameDay = dayOffset === 0 || (dayOffset === null && ctx.today);
  /** The hour as said, with "tonight" or "in the morning" settling which one. */
  const hour = (h: number, m: number): number => {
    if (half === "pm" && h >= 5 && h < 12) return (h + 12) * 60 + m;
    if (half === "pm" && h === 12 && part !== null && part >= EVENING) return 1440 + m;
    if (half === "am" && h < 12) return h * 60 + m;
    return hourFor(h, m, ctx, sameDay);
  };

  // "11:00-12:00", "from 2 to 4", "5-7pm": a start and an end. Bare numbers only at the end of the
  // line, and never after words that count something ("chapter 11-12").
  take(new RegExp(`\\s(?:(from|at|@|between)\\s*)?(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm)?\\s*(?:-|–|—|to|till?|until|and)\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm)?(?=[\\s,.!-])(?!\\s*(?:${H}|${M})\\b)`, "i"), (m) => {
    const [h1, m1, h2, m2] = [Number(m[2]), Number(m[3] ?? 0), Number(m[5]), Number(m[6] ?? 0)];
    if (h1 > 24 || h2 > 24 || m1 > 59 || m2 > 59) return false;
    if (/\sand\s/i.test(m[0]) && m[1]?.toLowerCase() !== "between") return false;
    const bare = !m[1] && !m[3] && !m[6] && !m[4] && !m[7];
    const before = s.slice(0, m.index).trim();
    if (bare && (s.slice(m.index! + m[0].length).trim() !== "" || before === ""
      || /\b(?:chapters?|ch|ep|episodes?|pages?|parts?|sets?|reps?|levels?|units?|lessons?|scenes?|score|v|version)$/i.test(before))) return false;
    const clock = (h: number, mm: number, ap: string) => (h % 12 + (ap.toLowerCase() === "pm" ? 12 : 0)) * 60 + mm;
    const plain24 = (h: number, raw: string) => h >= 13 || h === 0 || raw.length === 2 && raw[0] === "0";
    let from: number;
    if (m[4]) from = clock(h1, m1, m[4]);
    else if (plain24(h1, m[2])) from = h1 * 60 + m1;
    else if (m[7]) { from = clock(h1, m1, m[7]); if (from >= clock(h2, m2, m[7])) from = (from + 720) % 1440; }
    else from = hour(h1, m1);
    let to = m[7] ? clock(h2, m2, m[7]) : plain24(h2, m[5]) ? h2 * 60 + m2 : h2 % 12 * 60 + m2;
    const step = m[7] || plain24(h2, m[5]) ? 1440 : 720;
    while (to <= from) to += step;
    if (to - from > (bare ? 8 : 12) * 60) return false;
    at = from; dur = to - from;
  });

  // "in 20m" — a when, from now.
  if (at === null) take(new RegExp(`\\sin\\s+(${LEN})(?=[\\s,.!-])`, "i"), (m) => {
    const n = lengthOf(m[1]);
    if (n === null) return false;
    at = ctx.nowMin + n;
  });
  if (dur === null) take(new RegExp(`\\s(?:for\\s+)?(${LEN})(?=[\\s,.!-])`, "i"), (m) => {
    const n = lengthOf(m[1]);
    if (n === null || n <= 0) return false;
    dur = n;
  });

  /** The hour could be either half of the clock. */
  let unsure = false;
  if (at === null) {
    take(/\s(?:at\s+|@\s*|by\s+)?(midnight|noon|midday|eod|end\s+of\s+(?:the\s+)?day|right\s+now|now|rn|asap)(?=[\s,.!-])/i, (m) => {
      const w = m[1].toLowerCase().replace(/\s+/g, " ");
      at = w === "midnight" ? 1440 : w === "noon" || w === "midday" ? 720
        : w.startsWith("e") ? ctx.dayEnd : "now";
    });
  }
  if (at === null) {
    take(/\s(?:at\s+|@\s*|from\s+)?(\d{1,2})[:.](\d{2})\s*(am|pm)?(?=[\s,.!-])/i, (m) => {
      const h = Number(m[1]); const mm = Number(m[2]);
      if (h > 24 || mm > 59) return false;
      // "07:30", with its 0, is a 24-hour clock: as said
      at = m[3] ? (h % 12 + (m[3].toLowerCase() === "pm" ? 12 : 0)) * 60 + mm : m[1].length === 2 && m[1][0] === "0" ? h * 60 + mm : hour(h, mm);
      unsure = !m[3] && h < 12;
    });
  }
  if (at === null) {
    take(/\s(?:at\s+|@\s*)?(\d{1,2})\s*(am|pm)(?=[\s,.!-])/i, (m) => {
      const h = Number(m[1]);
      if (h > 12) return false;
      at = (h % 12 + (m[2].toLowerCase() === "pm" ? 12 : 0)) * 60;
    });
  }
  if (at === null) {
    take(/\s(?:at|@)\s*(\d{1,2})(?=[\s,.!-])/i, (m) => {
      const h = Number(m[1]);
      if (h > 24) return false;
      at = hour(h, 0);
      unsure = h < 12;
    });
  }
  const title = s
    .replace(/\s+/g, " ")
    .replace(/^[\s,.:;–—\-@]+|[\s,.:;–—\-@]+$/g, "")
    .replace(/^(?:at|for|on|by)\s+|\s+(?:at|for|on|by|from|to)$/i, "")
    .replace(/\s+[,–—-]\s+/g, " ")
    .trim();
  // a part of the day, when no clock time was said: gone by, the evening is now, the rest is "next free"
  if (at === null && part !== null) {
    const p = part as number;
    const today = dayOffset === 0 || (dayOffset === null && ctx.today);
    if (!today || p >= ctx.nowMin) at = p;
    else if (p >= EVENING) at = Math.ceil(ctx.nowMin / 5) * 5;
  }
  // "wake up 7:30" said in the evening is tomorrow morning, never 19:30
  if (typeof at === "number" && unsure && dayOffset === null && ctx.today && RISE.test(title)) {
    at = (at as number) % 720;
    if (at < ctx.nowMin) dayOffset = 1;
  }
  return { title, at, dur, locked, dayOffset };
}

/**
 * A when or a length said beyond a title — what turns the title field into the smart line. A day
 * word or "locked" alone never does: "Plan tomorrow", "get bike fixed" are names. "now" only as the
 * last word ("job now"), so "start now list" stays a name.
 */
export const saysMore = (p: Parsed, text: string) =>
  typeof p.at === "number" || p.dur !== null || (p.at === "now" && /\b(?:now|rn|asap)\s*$/i.test(text));

/**
 * **What the title means.** Today's first (still to do), then what's waiting (No set time,
 * Someday), then your habits, then past tasks to copy; nothing found means a new one. `exact` is
 * whether it's the same name, not just a close one — the preview says which.
 */
export type Found<I, R, P> =
  | { kind: "item"; item: I; exact: boolean }
  | { kind: "habit"; rec: R; exact: boolean }
  | { kind: "past"; past: P; exact: boolean }
  | { kind: "new" };

export function findTask<I extends { title: string }, R extends { title: string }, P extends { title: string }>(
  title: string,
  pools: { day: I[]; waiting: I[]; habits: R[]; past: P[] },
): Found<I, R, P> {
  const q = normal(title);
  if (q.length < 2) return { kind: "new" };
  const hit = <T extends { title: string }>(xs: T[]) => {
    const same = xs.find((x) => normal(x.title) === q);
    if (same) return { x: same, exact: true };
    // Close, not merely alike: what you typed starts it or sits inside it, or it's a typo or two
    // away. "e2e smart new" is not "e2e smart X", however much of the name they share.
    const close = xs.find((x) => {
      const t = normal(x.title);
      return (q.length >= 3 && t.startsWith(q)) || (q.length >= 4 && t.includes(q)) ||
        (Math.min(q.length, t.length) >= 5 && distance(q, t) <= 2);
    });
    return close ? { x: close, exact: false } : null;
  };
  for (const pool of [pools.day, pools.waiting] as const) {
    const h = hit(pool);
    if (h) return { kind: "item", item: h.x, exact: h.exact };
  }
  const r = hit(pools.habits);
  if (r) return { kind: "habit", rec: r.x, exact: r.exact };
  const p = hit(pools.past);
  if (p) return { kind: "past", past: p.x, exact: p.exact };
  return { kind: "new" };
}
