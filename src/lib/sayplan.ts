/**
 * Plan sentences in Say it (PLAN 265, part 2; owner: "it should be easy to change and add tasks, and move them around,
 * start something else etc"). "move gym to 7", "push everything 30 min", "done with the edit", "skip reading", "start the
 * edit", "add call mom tomorrow at 6", "remind me to buy milk at 5", "what now" → what to do on the plan. Whatever isn't
 * about the plan is given back untouched for lib/say (food, feelings, notes), so one sentence can hold both.
 * A clause only counts as a plan when it says so: a plan verb with a when, or a name that's on the plan. Pure; lib/dosay
 * does it.
 */

import { isMoment, LEN, lengthOf, MOMENT_MIN, parseLine, type Parsed } from "./smartline";
import { distance, normal } from "./similar";
import { readSaying, type SayCtx } from "./say";
import { catOf, openDoing } from "./dayline";
import { hm, type TempoItem } from "./tempoday";
import { addDays, localDay, minuteOfDay } from "./time";
import { taskTime } from "./tasktime";

export type TaskCommand = { k: "start"; item?: TempoItem; title: string; cat: string; dur: number | null; from?: number; to?: number };

export type PlanDo =
  | { k: "move"; item: TempoItem; day: string; at: number | null; dur?: number }
  | { k: "resize"; item: TempoItem; dur: number }
  | { k: "nudge"; item: TempoItem; by: number }
  | { k: "pushAll"; by: number }
  | { k: "done"; item: TempoItem; min?: number }
  | { k: "skip"; item: TempoItem }
  | TaskCommand
  | { k: "add"; title: string; cat: string; day: string; at: number | null; dur: number }
  | { k: "remind"; text: string; day: string; at: number | null }
  | { k: "finishLocal"; id: string }
  | { k: "ask" }
  /** Understood, but it can't be done as said: why, in one line. */
  | { k: "tell"; text: string };

export type PlanCtx = {
  now: number;
  dayEnd?: number;
  /** Today's blocks. */
  today: TempoItem[];
  /** Tasks with no day, left behind, or on the days ahead. */
  other: TempoItem[];
  /** Names used before, with how long they take: a new block gets its usual length. */
  known?: { title: string; dur: number; cat: string }[];
  say: SayCtx;
};

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const bare = (s: string) => s.replace(/^(?:the|my|our|a|an|some|to|with)\s+/i, "").trim();
const STOP = new Set(["the", "my", "our", "a", "an", "to", "on", "for", "with", "of", "and", "at", "in", "some", "task", "block", "session"]);
/** "editing", "edits", "edit" → "edit": enough to see it's the same word. */
const stem = (w: string) => { const t = w.replace(/(?:ing|ed|es|s)$/, ""); return t.length >= 3 ? t.replace(/(.)\1$/, "$1").replace(/e$/, "") : w; };
const stems = (s: string) => normal(s).split(" ").filter((w) => w && !STOP.has(w)).map(stem);

/** The planned block a few words mean: its own name, one that starts with it, or one that holds all its words. */
export function meant(title: string, ctx: PlanCtx, todayOnly = false): TempoItem | null {
  const q = normal(bare(title)); if (q.length < 2) return null;
  const live = (i: TempoItem) => i.kind === "task" && (i.state === "planned" || i.state === "running");
  const today = ctx.today.filter(live).sort((a, b) => Number(b.state === "running") - Number(a.state === "running"));
  const pools = todayOnly ? [today] : [today, ctx.other.filter(live)];
  const qs = stems(q);
  const fits: ((t: string) => boolean)[] = [
    (t) => t === q,
    (t) => q.length >= 3 && t.startsWith(`${q} `),
    (t) => { const ts = stems(t); return qs.length > 0 && qs.every((w) => ts.includes(w)); },
    (t) => q.length >= 4 && t.split(" ").some((w) => w.startsWith(q)),
    (t) => Math.min(q.length, t.length) >= 6 && distance(q, t) <= 1,
  ];
  for (const f of fits) for (const p of pools) { const hit = p.find((i) => f(normal(i.title))); if (hit) return hit; }
  return null;
}

const POLITE = /^(?:(?:hey|ok|okay|so|and|then|also|please|pls|now|actually|can you|could you|i want to|i wanna|i'd like to)[\s,]+)+/i;
const ASK = /^(?:what(?:'s| is|s)?\s+(?:now|next|up next|on now)|what\s+(?:should|do|can)\s+i\s+do(?:\s+(?:now|next|first))?|what\s+to\s+do(?:\s+(?:now|next))?|whats\s+next|what\s+am\s+i\s+(?:doing|supposed to (?:do|be doing))(?:\s+now)?)$/i;
const REMIND = /^(?:remind\s+me|set\s+a\s+reminder|reminder|don'?t\s+let\s+me\s+forget|remember\s+to)\b[\s:]*(.+)$/i;
const MOVE = /^(move|push|shift|reschedule|put|bring|change|postpone|delay|make)\s+(.+)$/i;
const ALL = /^(?:everything(?:\s+else)?|all(?:\s+of\s+it)?|(?:the\s+)?rest(?:\s+of\s+(?:the|my)\s+day)?|(?:the|my)\s+(?:whole\s+)?(?:day|plan))\b\s*/i;
const DONE = /^(?:i(?:'m| am|'ve| have)?\s+)?(?:just\s+|already\s+)?(?:finished|done\s+with|completed|did|tick(?:ed)?(?:\s+off)?|check(?:ed)?\s+off|mark)\s+(.+?)(?:\s+(?:as\s+)?(?:done|finished|off))?$/i;
const DONE_AFTER = /^(.+?)\s+(?:is\s+|are\s+)?(?:done|finished|completed)$/i;
const DONE_BARE = /^(?:i(?:'m| am)\s+|im\s+|all\s+)?(?:done|finished)(?:\s+(?:it|now|with\s+(?:it|this|that)))?$|^(?:that's|thats)\s+done$|^did\s+it$/i;
const WENT = /^(?:i\s+)?(?:just\s+)?(?:(?:went\s+to|hit|did)\s+(?:the\s+)?(gym)|(worked\s+out|trained)|went\s+(?:for|on)\s+an?\s+(\w+(?:\s+ride)?))(?=\s|$)/i;
const SKIP = /^(?:i(?:'m| am)?\s+)?(skip|skipping|skipped|cancel|cancell?ing|cancell?ed|drop|delete|remove|not\s+doing|won'?t\s+do|can'?t\s+do|didn'?t\s+do|no\s+time\s+for)\s+(.+)$/i;
const START = /^(?:i(?:'m| am)?\s+|im\s+)?(?:just\s+)?(?:now\s+)?(?:start(?:ing|ed)?|begin(?:ning)?|working\s+on|doing|let'?s\s+(?:start|do|begin))\s+(?!to\b)(.+?)(?:\s+(?:right\s+)?now)?$/i;
const ADD = /^(add|plan|schedule|block(?:\s+(?:out|off))?|new\s+task|task|to-?do)\b\s*:?\s+(.+)$/i;
const NEED = /^(?:i\s+)?(?:need\s+to|have\s+to|gotta|got\s+to|must|should|gonna|(?:am\s+|'m\s+)?going\s+to|i'll|will|want\s+to|wanna)\s+(.+)$/i;
const TO_PLAN = /\s+(?:to|on|in|into)\s+(?:my\s+|the\s+)?(?:plan|day|list|calendar|schedule|to-?do(?:\s+list)?)(?=\s|$)/i;
/** Said about what was, or about life, not a thing to do. */
const TOLD = /\b(?:yesterday|tegnap|was|were|went|had|ate|drank|slept|woke|felt|feel|feels|feeling|is|are|will|be|i|i'm|im|it|it's|because|nervous|excited|about|\w{3,}ed)\b/i;
const DOING = /^(?:call|ring|phone|text|message|buy|get|email|e-mail|mail|send|write|edit|film|shoot|record|post|upload|clean|wash|pay|finish|go|do|gym|walk|run|swim|train|meet|meeting|dentist|doctor|appointment|book|order|pick|fix|check|review|read|study|learn|work|prep|prepare|cook|plan|pack|visit|return|print|sign|submit|haircut|laundry|groceries|interview|deadline|client|zoom)\b/i;
const NOT_A_PLAN = /^(?:no|not|never|without)\b/i;

type Ctx = PlanCtx & { nowMin: number; todayDay: string; weekday: number };
const LENS = new RegExp(`^${LEN}$`, "i");

/** When a line says it is, as a day and minutes. `gone`: a time today that already went by. */
function whenOf(p: Parsed, ctx: Ctx): { day: string; at: number | null; said: boolean; gone: boolean } {
  let off = p.dayOffset ?? 0;
  let at = p.at === "now" ? Math.ceil(ctx.nowMin / 5) * 5 : p.at;
  let gone = at != null && off === 0 && at < ctx.nowMin - 5;
  // "gym at 7am", said in the evening, is tomorrow's
  if (gone && p.dayOffset == null && at! < 12 * 60 && ctx.nowMin - at! >= 240) { off = 1; gone = false; }
  if (at != null) at = Math.min(1435, Math.max(0, at));
  return { day: addDays(ctx.todayDay, off), at, said: p.at != null || p.dayOffset != null, gone };
}
const lineOf = (s: string, ctx: Ctx) => parseLine(s, { nowMin: ctx.nowMin, dayEnd: ctx.dayEnd ?? 23 * 60, weekday: ctx.weekday, today: true });
const goneSay = (at: number): PlanDo => ({ k: "tell", text: `${hm(at)} has gone by today. Say a later time, or "tomorrow".` });

/** What the clause would be if it were logged: food, a feeling, sleep, a weight, a supplement… */
const logs = (s: string, ctx: Ctx) => readSaying(s, ctx.say).parts.some((p) => p.kind !== "note" && p.kind !== "skip" && p.kind !== "did");

function adding(title0: string, p: Parsed, ctx: Ctx): PlanDo | null {
  const title = cap(bare(title0.replace(TO_PLAN, "")));
  if (normal(title).length < 2) return null;
  const w = whenOf(p, ctx);
  if (w.gone) return goneSay(w.at!);
  const same = [...ctx.today, ...ctx.other, ...(ctx.known ?? [])].find((x) => normal(x.title) === normal(title));
  const cat = same ? ("category" in same ? same.category : same.cat) : catOf(title);
  return { k: "add", title: same?.title ?? title, cat, day: w.day, at: w.at, dur: p.dur ?? (isMoment(title) ? MOMENT_MIN : same?.dur || 30) };
}

const signOf = (verb: string, dir: string) => (/earlier|up/i.test(dir) || (/forward/i.test(dir) && !/push/i.test(verb)) || (!dir && /bring/i.test(verb)) ? -1 : 1);

function moving(verb: string, rest0: string, ctx: Ctx): PlanDo | null {
  let rest = ` ${rest0} `;
  let by: number | null = null;
  const rel = [
    new RegExp(`\\s(?:by|(later|earlier|back|forward|up)(?:\\s+by)?)\\s+(${LEN})(?:\\s+(later|earlier|back|forward|up))?(?=\\s)`, "i"),
    new RegExp(`\\s()(${LEN})\\s+(later|earlier|back|forward|up)(?=\\s)`, "i"),
  ];
  for (const re of rel) {
    const m = rest.match(re); if (!m) continue;
    const n = lengthOf(m[2]); if (!n) continue;
    by = n * signOf(verb, m[1] || m[3] || ""); rest = rest.replace(re, " "); break;
  }
  rest = rest.trim();
  if (ALL.test(rest)) {
    const left = rest.replace(ALL, "").trim();
    if (by == null && LENS.test(left)) by = lengthOf(left);
    return by != null ? { k: "pushAll", by } : verb.toLowerCase() === "change" || verb.toLowerCase() === "make" ? null
      : { k: "tell", text: "By how much? Say \"push everything 30 min\"." };
  }
  if (by == null && /^(?:push|postpone|delay|shift)$/i.test(verb)) {
    const m = rest.match(new RegExp(`^(.+?)\\s+(${LEN})$`, "i"));
    if (m && meant(m[1], ctx, true)) { by = lengthOf(m[2]); rest = m[1]; }
  }
  if (by != null) {
    const item = meant(rest, ctx, true);
    return item ? { k: "nudge", item, by } : { k: "tell", text: `Nothing called "${bare(rest)}" is on today's plan.` };
  }
  const line = rest
    .replace(/\s+from\s+\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?\s+to\s+/i, " at ")
    .replace(/\s+(?:to|until|till|til)\s+(?=(?:\d|noon|midnight|midday|eod|end of))/i, " at ")
    .replace(/\s+(?:to|until|till|til)\s+(?=the\s+(?:morning|afternoon|evening))/i, " in ")
    .replace(/\s+(?:to|until|till|til|for|on)\s+(?=(?:today|tonight|tomorrow|tmrw|tmr|this|after|before|mon|tue|wed|thu|fri|sat|sun))/i, " ");
  const p = lineOf(line, ctx), w = whenOf(p, ctx);
  const item = meant(p.title, ctx);
  const loose = /^(?:put|bring|change|make|push)$/i.test(verb);
  if (!w.said) {
    if (item && p.dur) return { k: "resize", item, dur: p.dur };
    return item && !/^(?:make|change|bring)$/i.test(verb) ? { k: "tell", text: `When should ${item.title} go? Say "move ${item.title.toLowerCase()} to 18:00".` } : null;
  }
  if (!item) {
    if (/^(?:put)$/i.test(verb)) return adding(p.title, p, ctx);
    return loose ? null : { k: "tell", text: `Nothing called "${bare(p.title)}" is on your plan.` };
  }
  if (w.gone) return goneSay(w.at!);
  return { k: "move", item, day: w.day, at: w.at, ...(p.dur ? { dur: p.dur } : {}) };
}

/** Start today's task or a waiting one. A future appointment stays on its day.
 * Repeating an exact completed task makes another run, preserving the original. */
export function taskCommand(title: string, ctx: PlanCtx, dur: number | null, from?: number, to?: number): TaskCommand {
  const name = bare(title), key = normal(name);
  const pool = { ...ctx, other: to ? [] : ctx.other.filter((i) => !i.day || i.day <= localDay(ctx.now)) };
  // If a task repeats, fill the planned occurrence inside the recorded range.
  const overlapping = from && to ? ctx.today.filter((i) => i.state === "planned" && i.start != null
    && i.start < minuteOfDay(to) && i.start + i.dur > minuteOfDay(from) && normal(i.title) === key) : [];
  const live = overlapping[0] ?? meant(name, pool);
  const completed = ctx.today.filter((i) => i.state === "done" && i.kind === "task");
  const words = stems(name);
  const related = !live && !to && words.length === 1 ? completed.filter((i) => stems(i.title)[0] === words[0]) : [];
  const done = completed.find((i) => normal(i.title) === key) ?? (related.length === 1 ? related[0] : undefined);
  const item = done && (!live || normal(live.title) !== key) ? done : live ?? undefined;
  const same = ctx.known?.find((x) => normal(x.title) === key);
  return { k: "start", item, title: item?.title ?? same?.title ?? cap(name), cat: item?.category ?? same?.cat ?? catOf(name), dur, from, to };
}

/** One clause as something to do on the plan, or null when it isn't about the plan. */
function readOne(clause: string, ctx: Ctx): PlanDo | null {
  const c = clause.replace(POLITE, "").replace(/[\s.!?]+$/, "").trim();
  if (!c || /\b(?:yesterday|tegnap)\b/i.test(c)) return null;
  if (ASK.test(c)) return { k: "ask" };

  let m = c.match(REMIND);
  if (m) {
    const p = lineOf(m[1], ctx), w = whenOf(p, ctx);
    const text = cap(p.title.replace(/^(?:to|about|that|for|of)\s+/i, "").replace(/^i\s+(?:need|have)\s+to\s+/i, ""));
    if (!text) return { k: "tell", text: "Remind you of what? Say \"remind me to call mom at 6\"." };
    return w.gone ? goneSay(w.at!) : { k: "remind", text, day: w.day, at: w.at };
  }
  if ((m = c.match(MOVE))) { const d = moving(m[1], m[2], ctx); if (d) return d; }

  if (DONE_BARE.test(c)) {
    const run = ctx.today.find((i) => i.state === "running" && i.kind === "task");
    const local = openDoing(ctx.say.entries ?? []);
    if (!run && local && !local.tempoId) return { k: "finishLocal", id: local.id };
    return run ? { k: "done", item: run } : { k: "tell", text: "Nothing is running right now. Say what you finished, like \"done with gym\"." };
  }
  const log = c.match(/^(?:i\s+)?(?:log|did)\s+(.+)$/i);
  if (log || /^(?:i\s+)?(?:read|reading)\s+(?:(?:from|for)\s+)?\d/i.test(c)) {
    const body = log?.[1] ?? c.replace(/^(?:i\s+)?read(?:ing)?\b/i, "Reading");
    const span = taskTime(body, "log", ctx.now);
    if (typeof span === "string") return { k: "tell", text: span };
    if (span && !logs(c, ctx) && normal(span.title).length >= 2) return taskCommand(span.title, ctx, null, span.from, span.to);
  }
  if ((m = c.match(WENT))) {
    const item = meant(m[1] || m[2] ? "gym" : m[3], ctx, true) ?? (m[1] || m[2] ? meant("workout", ctx, true) : null);
    const len = lineOf(c, ctx).dur;
    if (item) return { k: "done", item, ...(len ? { min: len } : {}) };
  }
  for (const re of [DONE, DONE_AFTER]) {
    if (!(m = c.match(re))) continue;
    const p = lineOf(m[1], ctx), item = meant(p.title, ctx, true);
    if (item && typeof p.at !== "number") return { k: "done", item, ...(p.dur ? { min: p.dur } : {}) };
  }
  if ((m = c.match(SKIP))) {
    const p = lineOf(m[2], ctx), item = meant(p.title, ctx, true);
    if (p.dayOffset) return { k: "tell", text: "Skipping another day's block: open that day on Plan." };
    if (item) return { k: "skip", item };
    if (/^(?:cancel|delete|remove)/i.test(m[1]) && !logs(m[2], ctx)) return { k: "tell", text: `Nothing called "${bare(p.title)}" is on today's plan.` };
    return null;
  }
  if ((m = c.match(START))) {
    if (/^(?:well|good|great|fine|ok|okay|bad|badly|better|worse|nothing|feeling|getting|sick|from|with|over|at|the day)\b/i.test(m[1])) return null;
    const body = m[1].replace(new RegExp(`(\\s+${LEN}\\s+ago)(\\s+for\\s+${LEN})$`, "i"), "$2$1");
    const span = taskTime(body, /\bstarted\b/i.test(c) ? "started" : "start", ctx.now);
    if (typeof span === "string") return { k: "tell", text: span };
    const p = lineOf(span?.title ?? body, ctx), w = whenOf(p, ctx);
    if (normal(p.title).length < 2) return { k: "tell", text: "Which task? Try “start reading”." };
    if (/\bstarted\b/i.test(c) && !span && w.said && p.at !== "now") return { k: "tell", text: "Use a past time today, like “started reading at 09:00”." };
    if (span && w.said) return { k: "tell", text: "Use one start time today." };
    if (!span && typeof p.at === "number" && p.at <= ctx.nowMin && !p.dayOffset && /\bat\s+\d{1,2}(?::\d{2}|\s*[ap]m)/i.test(body)) {
      const from = new Date(ctx.now);
      from.setHours(0, p.at, 0, 0);
      return taskCommand(p.title, ctx, p.dur, from.getTime());
    }
    if (!w.said || (p.at === "now" && !p.dayOffset)) {
      const command = taskCommand(p.title, ctx, p.dur, span?.from, span?.to);
      return command.item || !logs(c, ctx) ? command : null;
    }
    const item = meant(p.title, ctx);
    if (item && !w.gone) return { k: "move", item, day: w.day, at: w.at, ...(p.dur ? { dur: p.dur } : {}) };
    return logs(c, ctx) ? null : adding(p.title, p, ctx);
  }
  if ((m = c.match(ADD))) {
    const p = lineOf(m[2], ctx), w = whenOf(p, ctx), verb = m[1].toLowerCase();
    const onPlan = TO_PLAN.test(m[2]) || w.day > ctx.todayDay;
    if (verb === "plan" && normal(p.title).length < 2) return null; // "plan tomorrow": a name, not a task
    if (verb === "plan" && w.at == null && !p.dur) return w.said ? adding(c.replace(/\s+(?:today|tomorrow|tonight|on\s+\w+)\s*$/i, ""), p, ctx) : null;
    if (verb !== "add" || onPlan || !logs(m[2], ctx)) return adding(p.title, p, ctx);
    return null;
  }
  if ((m = c.match(NEED))) {
    const p = lineOf(m[1], ctx), w = whenOf(p, ctx);
    if (w.said && !w.gone && normal(p.title).length > 1) {
      const item = meant(p.title, ctx);
      return item && item.state === "planned" ? { k: "move", item, day: w.day, at: w.at, ...(p.dur ? { dur: p.dur } : {}) } : adding(p.title, p, ctx);
    }
    return null;
  }

  // no verb: "gym at 7pm", "call mom tomorrow at 6", only when the time is still to come
  const p = lineOf(c, ctx), w = whenOf(p, ctx);
  if (!w.said || w.gone || p.at === "now" || (w.day === ctx.todayDay && w.at == null) || normal(p.title).length < 2) return null;
  if (NOT_A_PLAN.test(p.title)) return null;
  if (isMoment(p.title)) return adding(p.title, p, ctx);
  if (p.title.split(/\s+/).length > 6 || TOLD.test(p.title)) return null;
  const item = meant(p.title, ctx);
  if (item && item.state === "planned") return { k: "move", item, day: w.day, at: w.at, ...(p.dur ? { dur: p.dur } : {}) };
  if (logs(c, ctx) || (w.at == null && !DOING.test(p.title) && !(ctx.known ?? []).some((x) => normal(x.title) === normal(p.title)))) return null;
  return adding(p.title, p, ctx);
}

/** A sentence cut at commas, full stops and and/then, keeping the text between so it can be put back. */
function pieces(text: string): { text: string; sep: string }[] {
  const out: { text: string; sep: string }[] = [];
  const re = /([.;!?\n]+(?=\s|$)|[;!?\n]+|,(?!\d)\s*|\s+(?:and then|and also|and|but|also|then|plus)\s+)/i;
  const bits = text.replace(/\b(between\s+\S+(?:\s*[ap]m)?)\s+and\s+/gi, "$1 to ").split(re);
  for (let k = 0; k < bits.length; k += 2) if (/[a-z0-9]/i.test(bits[k])) out.push({ text: bits[k].trim(), sep: out.length ? bits[k - 1] ?? "" : "" });
  return out;
}

const VERBED = [REMIND, MOVE, SKIP, START, ADD, NEED, ASK, DONE, DONE_AFTER, DONE_BARE];
/** Eating, feeling, sleeping, smoking: the start of something to log, never the rest of a task's name. */
const LOGGED = /^(?:i\b|i'm|im|had|ate|drank|drinking|eating|took|slept|woke|felt|feel|feeling|smoked|weigh|walked|worked|went|scrolled|mood|energy|focus|stress)/i;

/** What a sentence asks of the plan, in order, and the rest of it, to be logged. Nothing for the plan: `rest` is the text as it was. */
export function splitPlan(text: string, c: PlanCtx): { dos: PlanDo[]; rest: string } {
  const d = new Date(c.now);
  const ctx: Ctx = { ...c, nowMin: d.getHours() * 60 + d.getMinutes(), todayDay: localDay(c.now), weekday: d.getDay() };
  const ps = pieces(text);
  const dos: PlanDo[] = [], rest: string[] = [];
  for (let k = 0; k < ps.length; k++) {
    let said = ps[k].text;
    let one = readOne(said, ctx);
    if (!one) {
      // "skip gym and reading", "move gym to 7 and lunch to 1": the verb carries on
      const prev = k > 0 && rest.length === 0 ? dos[dos.length - 1] : undefined;
      const verb = prev?.k === "skip" ? "skip" : prev?.k === "done" ? "did" : prev?.k === "move" ? "move" : null;
      const again = verb && !LOGGED.test(said) ? readOne(`${verb} ${said}`, ctx) : null;
      if (again && again.k === prev!.k) { dos.push(again); continue; }
      rest.push(rest.length ? ps[k].sep + said : said); continue;
    }
    // A task can contain "and" too. Keep distinct health logs and new commands separate.
    while (one.k === "start" && k + 1 < ps.length) {
      const next = ps[k + 1];
      if (!/^\s+and\s+$/i.test(next.sep) || LOGGED.test(next.text) || readOne(next.text, ctx) || logs(next.text, ctx)) break;
      const longer = readOne(said + next.sep + next.text, ctx);
      if (longer?.k !== "start") break;
      said += next.sep + next.text; one = longer; k++;
    }
    // "remind me to call mom and dad at 6", "add buy milk, eggs and bread", "gym tomorrow at 7, 90 min": it runs on
    while ((one.k === "add" || one.k === "remind" || one.k === "move") && k + 1 < ps.length) {
      const next = ps[k + 1], p = lineOf(next.text, ctx);
      const onlyWhen = p.title === "" && (p.at != null || p.dur != null || p.dayOffset != null);
      const named = one.k !== "move" && !LOGGED.test(next.text) && !VERBED.some((re) => re.test(next.text)) && /^[,\s]|and/i.test(next.sep) && !/[.;!?\n]/.test(next.sep);
      const own = one.k !== "move" && one.at != null && readOne(next.text, ctx) != null;
      if (!onlyWhen && (!named || own || (one.k === "add" && !VERBED.some((re) => re.test(said)) && logs(next.text, ctx)))) break;
      const longer = readOne(onlyWhen ? `${said} ${next.text}` : `${said}${next.sep}${next.text}`, ctx);
      if (!longer || longer.k !== one.k) break;
      said = onlyWhen ? `${said} ${next.text}` : `${said}${next.sep}${next.text}`; one = longer; k++;
    }
    dos.push(one);
  }
  return dos.length ? { dos, rest: rest.join("").replace(/^(?:\s|,|and\b|then\b)+/i, "").trim() } : { dos, rest: text };
}

/** Whether a sentence is about the plan, for places that can't see it (Siri, on the server). */
export const aboutPlan = (text: string, say: SayCtx) => splitPlan(text, { now: say.now, today: [], other: [], say }).dos;
