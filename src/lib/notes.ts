/**
 * Notes that come back (PLAN 230 phase 1; owner, 1 Dec: "if i saved that showering makes me refresh mentally, if i type
 * in that i feel not good mentally or sum like this, it should bring up this note"). His notes are the "Noticed
 * something?" entries (kind "notice"). Each one is read for what it's about — states like low mood, a foggy head, tired,
 * restless, the phone — and what it is: something that helps, something about him, an idea. A note that helps covers the
 * states its words name ("refresh" covers a foggy head, low energy, drifting); "mentally" says it's about the head.
 *
 * Search is words + those states, on the phone, free, offline: "not good mentally" → {head, low mood} meets the shower
 * note's {head, energy, focus, drift} on "head". A note must share a state or most of the words typed — one shared
 * common word isn't a match. Pure.
 */

import type { Entry } from "./types";

export type NoteKind = "helps" | "about" | "idea";
export type State = "head" | "mood" | "energy" | "focus" | "stress" | "anxious" | "restless" | "phone" | "drift" | "sleep" | "craving" | "body";

export const STATE_NAME: Record<State, string> = {
  head: "head", mood: "low mood", energy: "tired", focus: "can't focus", stress: "stressed", anxious: "anxious",
  restless: "restless", phone: "on the phone", drift: "drifting", sleep: "sleep", craving: "cravings", body: "body",
};

/** Words that name a state (stems; a word starts with one). */
const STATE_WORDS: [State, RegExp][] = [
  ["head", /\b(mental|mind|head|brain|headspace|psych|fog|foggy|overthink|think)/],
  ["mood", /\b(sad|down\b|depress|blue|unhappy|miserable|meh|low mood|mood|crap|shit|awful|terrible|not (feeling )?(good|great|ok|okay|well)|feel(ing)? (bad|off|low|weird)|bad day|lonely|empty)/],
  ["energy", /\b(tired|drain|exhaust|sleepy|sluggish|fatigue|low energy|energy|no energy|lethargic|burn(ed|t)? out|wiped|knackered|zombie)/],
  ["focus", /\b(fog|focus|distract|scatter|concentrat|can'?t work|unproductive|productive|attention|adhd|zone out|locked in)/],
  ["stress", /\b(stress|overwhelm|pressure|tense|tension|burnout|too much)/],
  ["anxious", /\b(anxi|nervous|worr|panic|on edge|uneasy|jittery)/],
  ["restless", /\b(restless|wired|fidget|can'?t sit|antsy|hyper|agitat)/],
  ["phone", /\b(phone|scroll|doomscroll|instagram|insta|tiktok|youtube|reels|shorts|screen ?time|screen|reddit|twitter|social media|feed)/],
  ["drift", /\b(lazy|unmotivat|motivat|slop|drift|wast|rott|procrastinat|undisciplin|disciplin|stuck|couch|bed rot|doing nothing|aimless|bored|boredom)/],
  ["sleep", /\b(sleep|insomnia|awake at night|can'?t sleep|bedtime|nap)/],
  ["craving", /\b(crav|snack|binge|sugar|junk|munchies)/],
  ["body", /\b(sore|ache|pain|hurt|stiff|tight|headache|cramp|body|physical)/],
];

/** Ways of saying something made it better, and the states each covers beyond the ones the note names itself. Only these
 * (or "helps") make a note one that helps: "coffee makes me sleep badly" is about him, not a help for sleep. */
const HELPS: [RegExp, State[]][] = [
  [/\b(refresh|reset|recharge|reboot|clear(s|ed)? (my )?(head|mind)|clears? me up|feel(s)? fresh)/, ["head", "energy", "focus", "drift", "mood"]],
  [/\b(calm(s|ed)? me|calmer|relax|chills? me|ground(s|ed)? me|settles? me|unwind|de-?stress)/, ["stress", "anxious", "restless", "head"]],
  [/\b(happier|cheers? me|lift(s|ed)? (my )?mood|mood boost|feel(s)? (better|good|great)|good mood)/, ["mood"]],
  [/\b(energi[sz]|wakes? me up|more awake|more alert|more energy|boosts? (my )?energy)/, ["energy", "drift"]],
  [/\b(helps? me (focus|concentrate|work)|more focused|productive|locked in|gets? me going|unstuck|motivat(es|ed) me)/, ["focus", "drift"]],
  [/\b(sleep better|fall asleep (faster|easier|quick)|sleep well|deeper sleep)/, ["sleep"]],
  [/\b(off (the|my) phone|stops? (me )?scrolling|puts? (the|my) phone down)/, ["phone", "drift"]],
];
const HELPS_WORD = /\b(helps?|helped|works? for me|good for me)\b/, NOT_HELP = /\b(doesn'?t|didn'?t|not|never|no) help/;
const IDEA_KIND = /^(idea|maybe|what if|try|should|could|todo|to do)\b|\?$/;

/** Words that carry nothing for matching. */
const STOP = new Set("a an and the i im i'm me my mine we you it its it's is am are was were be been being to of in on at for with by from as that this these those so but or if then than too very really just like sum some any all not no yes do does did done have has had get got make makes made feel feels feeling felt kinda sorta bit lot much more most less today now when after before again always never ever also".split(" "));

export const stem = (w: string): string => {
  let s = w.toLowerCase().replace(/[’']/g, "'").replace(/'s$/, "");
  if (s.length > 5 && s.endsWith("ally")) s = s.slice(0, -2);
  else if (s.length > 5 && s.endsWith("ing")) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith("ed")) s = s.slice(0, -2);
  else if (s.length > 4 && s.endsWith("ly")) s = s.slice(0, -2);
  else if (s.length > 4 && s.endsWith("es") && !s.endsWith("ses")) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1);
  return s;
};

export const wordsOf = (text: string): string[] =>
  [...new Set((text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w)).map(stem).filter((w) => w.length > 1 && !STOP.has(w)))];

export type Read = { kind: NoteKind; states: State[]; words: string[] };

/** What a note (or what's typed) is about, and what it is. */
export function readNote(text: string): Read {
  // "calms me down", "wind down", "downstairs" aren't feeling down
  const t = ` ${text.toLowerCase().replace(/[’]/g, "'")} `.replace(/\b(calm(s|ed|ing)?( me)?|wind(s|ing)?|slow(s|ed|ing)?( me)?|sit(s|ting)?|lie|lay(ing)?|settle(s|d)?( me)?|cool(s|ed)?( me)?) down\b/g, "$1"), states = new Set<State>();
  for (const [s, re] of STATE_WORDS) if (re.test(t)) states.add(s);
  let helps = HELPS_WORD.test(t) && !NOT_HELP.test(t);
  for (const [re, ss] of HELPS) if (re.test(t)) { helps = true; for (const s of ss) states.add(s); }
  const kind: NoteKind = helps ? "helps" : IDEA_KIND.test(text.trim().toLowerCase()) ? "idea" : "about";
  return { kind, states: [...states], words: wordsOf(text) };
}

export type Note = { id: string; at: number; text: string; /** Written on a check-in. */ checkin?: true } & Read;
export type Hit = Note & { score: number; shared: State[] };

/** His notes: what he noticed, and the words on a check-in ("head hurts, parents made me mad") — newest first. */
export const notesOf = (entries: Entry[]): Note[] => entries.flatMap((e): Note[] =>
  e.kind === "notice" ? [{ id: e.id, at: e.at, text: e.text, ...readNote(e.text) }]
  : e.kind === "feel" && e.note?.trim() ? [{ id: e.id, at: e.at, text: e.note.trim(), ...readNote(e.note), checkin: true }] : []).sort((a, b) => b.at - a.at);

export const NOTES = { show: 4, minScore: 2 } as const;

/**
 * The notes that fit what's typed, best first. A shared state counts 2 (3 when the note is one that helps and what's
 * typed is how he feels), a shared word 1; a match needs 2, or every word typed (a short search: "shower"). The note
 * that IS what's typed (the same text) isn't its own hit.
 */
export function searchNotes(query: string, notes: Note[], opts: { limit?: number; feeling?: boolean } = {}): Hit[] {
  const q = readNote(query);
  if (!q.words.length && !q.states.length) return [];
  const feeling = opts.feeling ?? (q.states.length > 0 && q.kind !== "helps");
  const out: Hit[] = [];
  for (const n of notes) {
    if (n.text.trim().toLowerCase() === query.trim().toLowerCase()) continue;
    const shared = q.states.filter((s) => n.states.includes(s));
    const words = q.words.filter((w) => n.words.some((x) => x === w || (w.length >= 4 && x.startsWith(w)) || (x.length >= 4 && w.startsWith(x))));
    let score = shared.length * (feeling && n.kind === "helps" ? 3 : 2) + words.length;
    const every = q.words.length > 0 && words.length === q.words.length;
    if (score < NOTES.minScore && !every) continue;
    if (feeling && n.kind === "helps") score += 1;
    out.push({ ...n, score, shared });
  }
  return out.sort((a, b) => b.score - a.score || b.at - a.at).slice(0, opts.limit ?? NOTES.show);
}

/** The states a check-in says he's in: low mood, energy, focus (≤ 4 of 10), high stress or anxiety (≥ 7). */
export function feltStates(f: { mood?: number; energy?: number; focus?: number; stress?: number; anxiety?: number }): State[] {
  const out: State[] = [];
  if (f.mood != null && f.mood <= 4) out.push("mood");
  if (f.energy != null && f.energy <= 4) out.push("energy");
  if (f.focus != null && f.focus <= 4) out.push("focus");
  if (f.stress != null && f.stress >= 7) out.push("stress");
  if (f.anxiety != null && f.anxiety >= 7) out.push("anxious");
  return out;
}

/** His notes that help with any of these states, the most states covered first. */
export function helpsFor(states: State[], notes: Note[], limit = 3): Hit[] {
  if (!states.length) return [];
  return notes.filter((n) => n.kind === "helps").map((n) => ({ ...n, shared: states.filter((s) => n.states.includes(s)), score: 0 }))
    .filter((n) => n.shared.length > 0).map((n) => ({ ...n, score: n.shared.length }))
    .sort((a, b) => b.score - a.score || b.at - a.at).slice(0, limit);
}

export const KIND_NAME: Record<NoteKind, string> = { helps: "What helps", about: "About me", idea: "Ideas" };

/**
 * How long a note is "now" (PLAN 236; owner, 1 Dec: "a note like "feeling ill", should be stored and acted on for not that
 * long, or like processed and not processing 5 days later aswell when i feel differennt iykwim"). A note that says how he
 * is right now — ill, tired, foggy, stressed, a headache — is acted on while it's true: a passing feeling for a day, being
 * ill or hurt for three, a hangover until the next morning. After that it's history: how he felt then, still searchable,
 * still part of the record the statistics read, never again a thing to act on. What lasts: what helps, ideas, and what's
 * true of him in general ("coffee after 2 always wrecks my sleep", "I'm lactose intolerant").
 */
export type Lasts = { lasts: "now" | "lasting"; hours: number; why: "ill" | "hangover" | "feeling" | "lasting" };
const GENERAL = /\b(after \w+(ing|s)|when|always|usually|whenever|every ?time|everytime|often|tend to|in general|generally|never|each time|makes me|gives me|i'?m (a|an)|i am (a|an)|allergic|intoleran|i hate|i love|i like|i don'?t like|my (usual|goal))\b/;
const ILL = /\b(ill|sick|cold|flu|fever|covid|sore throat|cough|runny nose|blocked nose|stuffed|infection|migraine|vomit|threw up|diarrh|stomach (bug|ache)|food poison|injur|sprain|pulled (a|my)|tweaked)\b/;
const SAID_NOW = /\b(right now|rn|today|tonight|this (morning|afternoon|evening)|atm|at the moment|currently|since (i woke|this morning|yesterday))\b/;
const HANGOVER = /\b(hung ?over|hangover)\b/;
const NOWISH = /\b(right now|rn|today|tonight|this (morning|afternoon|evening)|atm|at the moment|currently|feeling|i feel|i'?m|im|so|kinda|bit|a bit)\b/;
const FEELING_STATES: State[] = ["head", "mood", "energy", "focus", "stress", "anxious", "restless", "body", "craving"];

export function lastsOf(text: string, r: Read = readNote(text)): Lasts {
  const t = ` ${text.toLowerCase().replace(/[’]/g, "'")} `;
  if (r.kind !== "about" || (GENERAL.test(t) && !SAID_NOW.test(t))) return { lasts: "lasting", hours: 0, why: "lasting" };
  if (HANGOVER.test(t)) return { lasts: "now", hours: 24, why: "hangover" };
  if (ILL.test(t)) return { lasts: "now", hours: 72, why: "ill" };
  // a feeling, said as now (or short enough to be: "foggy", "so tired"), is now; a longer story about himself lasts
  const short = r.words.length <= 6;
  if (r.states.some((s) => FEELING_STATES.includes(s)) && (short || NOWISH.test(t))) return { lasts: "now", hours: 30, why: "feeling" };
  return { lasts: "lasting", hours: 0, why: "lasting" };
}

/** Until when a note is acted on (epoch ms); null: it lasts. */
export const nowUntil = (n: { at: number; text: string }): number | null => { const l = lastsOf(n.text); return l.lasts === "now" ? n.at + l.hours * 3_600_000 : null; };
/** A note that said how he was, and isn't current any more. */
export const passed = (n: { at: number; text: string }, now: number): boolean => { const u = nowUntil(n); return u != null && now >= u; };
