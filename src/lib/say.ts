/**
 * Say it (PLAN 262; owner, 17 Dec: "I can just type in like a sentence that I eat decent and it will log it, it will
 * understand what I'm talking about … resistance free"). One sentence, typed or spoken → what it holds, each part read
 * offline and logged at once (Undo takes it back):
 *   - food and drinks: the quick-add parser ("2 eggs, toast and a coffee"); a part it can't read with an eating word
 *     ("ate decent") is left for the food database and the AI, which the box asks in the background;
 *   - how you feel: "tired", "foggy", "stressed af", "feeling great", "mood 7", "energy is low" → a check-in (1–10);
 *   - last night: "slept badly", "slept 6h", "woke up 3 times", "couldn't fall asleep" → the morning's sleep rating;
 *   - weight: "82.4 kg", "weighed 82";
 *   - supplements in your stack: "took magnesium", "took my vitamins" (the slot's ones);
 *   - what you did, with how long: "walked 30 min", "worked on the edit for 2h", "scrolled 40 min" → on the day as done,
 *     ending now unless a time was said (PLAN 264);
 *     ("went to the gym", with no length, takes your usual one, and says so);
 *   - cigarettes: "smoked", "had 2 cigs" → a note at its time and the day's count (PLAN 265);
 *   - what you skipped or avoided: "skipped gym", "no coffee today", "didn't eat breakfast" → a note, marked skipped;
 *   - anything else → a note, which the AI already reads.
 * "yesterday" / "tegnap" and a clock time ("at 9", "8:30") move it. Pure; the box (components/SayBox) does the saving.
 */

import type { Drink, Entry, Food, Supplement } from "./types";
import { slotOf, slotsOf } from "./types";
import { extractTime, parseMeal, type DrinkLine } from "./quickadd";
import { gramsOf, macrosOfLine, countText, amountText, type Line } from "./units";
import { addDays, atMinute, localDay } from "./time";
import { catOf } from "./dayline";
import { SMOKE_BANDS, smokeEntry, smokeKey, type SmokeBand } from "./smoke";

export type FeelVals = { mood?: number; energy?: number; focus?: number; stress?: number; anxiety?: number };
export type SayPart =
  | { kind: "food"; text: string; lines: Line[]; drinks: DrinkLine[]; missing: string[] }
  | { kind: "feel"; text: string; values: FeelVals }
  | { kind: "sleep"; text: string; rating?: number; slow?: boolean; tags: string[] }
  | { kind: "weight"; text: string; kg: number }
  | { kind: "supp"; text: string; supps: Supplement[] }
  | { kind: "did"; text: string; what: string; cat: string; min: number; from: number; /** No length was said: "usual" is the middle of his last ones, "guess" a plain default. */ how?: "usual" | "guess" }
  | { kind: "smoke"; text: string; n: number }
  | { kind: "skip"; text: string }
  | { kind: "note"; text: string; /** "had breakfast" and no more: which meal. */ meal?: string };
export type Saying = { text: string; at: number; parts: SayPart[] };

export type SayCtx = { foods?: Food[]; drinks?: Drink[]; supps?: Supplement[]; entries?: Entry[]; now: number };

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’`]/g, "'");
const words = (s: string) => fold(s).replace(/[^a-z0-9'.,/ ]+/g, " ").split(/\s+/).filter(Boolean);
const clamp = (v: number) => Math.max(1, Math.min(10, Math.round(v)));

/* ------------------------------------------------------------------ splitting */

/** Sentences, then clauses: ", " and "and / but / also / then" (and the Hungarian ones). Food clauses join back up. */
export function clauses(text: string): string[] {
  return text.split(/[.;!?\n]+(?=\s|$)|[;!?\n]+/).flatMap((s) => s.split(/,(?!\d)\s*|\s+(?:and then|and|but|also|then|plus|és|de|meg|aztán)\s+/i))
    .map((s) => s.trim().replace(/^(?:and|but|also|then|so|és|de)\s+/i, "").trim()).filter((s) => /[a-z0-9]/i.test(fold(s)));
}

/* ------------------------------------------------------------------ feelings */

type Lex = [RegExp, keyof FeelVals, number];
/** Words that are a feeling on their own. */
const STRONG: Lex[] = [
  [/\b(exhausted|drained|wiped|knackered|dead tired|burn(?:ed|t) out|zombie|faradt vagyok|kimerult)\b/, "energy", 2],
  [/\b(tired|sleepy|sluggish|lethargic|fatigued|low energy|no energy|groggy|faradt|almos)\b/, "energy", 3],
  [/\b(energi[sz]ed|energetic|full of energy|high energy|rested|refreshed|wide awake|pumped|feeling fresh)\b/, "energy", 8],
  [/\b(brain ?fog|foggy|fog|distracted|scattered|unfocused|can'?t focus|cant focus|zoning out|zoned out|unproductive|szetszort)\b/, "focus", 3],
  [/\b(focused|locked in|in the zone|productive|sharp|clear headed|clear-headed|fokuszalt)\b/, "focus", 8],
  [/\b(overwhelmed|stressed out|freaking out)\b/, "stress", 8],
  [/\b(stressed|stressy|tense|under pressure|stresszes|feszult)\b/, "stress", 7],
  [/\b(calm|relaxed|chill(?:ed)?|at peace|nyugodt)\b/, "stress", 2],
  [/\b(panick?y|panicking|anxiety attack)\b/, "anxiety", 8],
  [/\b(anxious|nervous|worried|on edge|uneasy|jittery|szorongok|ideges)\b/, "anxiety", 7],
  [/\b(depressed|miserable|hopeless|like shit|like crap)\b/, "mood", 2],
  [/\b(sad|down|low mood|blue|lonely|grumpy|irritated|annoyed|cranky|moody|unmotivated|bored|lazy|rough day|bad day|szomoru|rosszkedvu)\b/, "mood", 3],
  [/\b(happy|cheerful|motivated|content|grateful|good mood|good day|great day|vidam|boldog)\b/, "mood", 8],
];
/** Words that are a feeling only after "feel", "I'm", "mood"…: "great", "ok", "shit". */
const PLAIN: [RegExp, number][] = [
  [/\b(amazing|awesome|fantastic|incredible|on top of the world)\b/, 9],
  [/\b(great|really good|very good|super good)\b/, 8],
  [/\b(good|well|nice|solid|jol)\b/, 7],
  [/\b(fine|ok|okay|alright|decent|not bad)\b/, 6],
  [/\b(meh|so so|so-so|off|weird|blah|not great|not good|not ok|not okay|not well)\b/, 4],
  [/\b(bad|rough|crap|crappy|low|rosszul)\b/, 3],
  [/\b(shit|shitty|awful|terrible|horrible|like death|worst)\b/, 2],
];
const FEEL_VERB = /\b(feel|feels|feeling|felt|i'?m|i am|im|mood|vagyok|erzem)\b/;
const NAMED: [RegExp, keyof FeelVals][] = [[/\bmood\b/, "mood"], [/\benergy\b/, "energy"], [/\bfocus\b/, "focus"], [/\bstress(?:ed)?\b/, "stress"], [/\banxiety\b/, "anxiety"]];
const MORE = /\b(very|so|super|really|extremely|totally|completely|af|nagyon)\b/;
const NOT = /\b(not|n't|isn't|wasn't|nem|no longer)\s+(?:\w+\s+)?$/;

/** How you feel in a clause, or null. Exported for tests. */
export function readFeel(clause: string): FeelVals | null {
  const t = ` ${fold(clause)} `;
  const out: FeelVals = {};
  // "mood 7", "energy 3/10", "stress: 8"
  for (const [re, k] of NAMED) {
    const m = new RegExp(`${re.source}\\s*(?:is|at|:|=)?\\s*(\\d{1,2})(?:\\s*/\\s*10)?\\b`).exec(t);
    if (m && +m[1] >= 1 && +m[1] <= 10) out[k] = +m[1];
  }
  const more = MORE.test(t);
  const bend = (v: number) => (more ? (v < 5 ? v - 1 : v + 1) : v);
  for (const [re, k, v] of STRONG) {
    if (out[k] != null) continue;
    const m = re.exec(t);
    if (!m) continue;
    const neg = NOT.test(t.slice(0, m.index));
    out[k] = clamp(neg ? (v < 5 ? 6 : 4) : bend(v));
  }
  if (!Object.keys(out).length) {
    const named = NAMED.find(([re]) => re.test(t));
    if (FEEL_VERB.test(t) || named) {
      for (const [re, v] of PLAIN) {
        const m = re.exec(t);
        if (!m) continue;
        const neg = NOT.test(t.slice(0, m.index)) && !/^not /.test(m[0]);
        const k = named?.[1] ?? "mood";
        // "energy is low" → 3; "stress is high" → 8
        out[k] = clamp(neg ? (v < 5 ? 6 : 4) : bend(k === "stress" || k === "anxiety" ? 11 - v : v));
        break;
      }
      if (!Object.keys(out).length && named) {
        if (/\b(high|up)\b/.test(t)) out[named[1]] = 8;
        else if (/\b(low|down|zero|none)\b/.test(t)) out[named[1]] = 3;
      }
    }
  }
  return Object.keys(out).length ? out : null;
}

/* ------------------------------------------------------------------ the rest */

const SLEEP = /\b(slept|sleep|sleeping|woke|wake up|woken|insomnia|fell asleep|fall asleep|aludtam|alvas|felebredtem)\b/;
/** Last night's rating from how it was said, 1–10. */
function sleepRating(t: string): number | undefined {
  if (/\b(like (?:a )?(?:baby|rock|log)|amazing|perfect|best|great|really well|super well)\b/.test(t)) return 8;
  if (/\b(like shit|like crap|terrible|awful|horrible|barely|didn'?t sleep|did not sleep|no sleep|worst)\b/.test(t)) return 2;
  if (/\b(not (?:great|well|good)|badly|bad|poorly|rough|shit|crap|restless|light|rosszul)\b/.test(t)) return 3;
  if (/\b(ok|okay|fine|alright|decent|so so|meh)\b/.test(t)) return 6;
  if (/\b(well|good|solid|deep|jol)\b/.test(t)) return 7;
  return undefined;
}
function readSleep(clause: string): Extract<SayPart, { kind: "sleep" }> | null {
  const t = ` ${fold(clause)} `;
  if (!SLEEP.test(t) || /\bnap\b/.test(t)) return null;
  const tags: string[] = [];
  const h = /(\d{1,2}(?:[.,]\d)?)\s*(?:h|hrs?|hours?|ora)\b/.exec(t);
  if (h && +h[1].replace(",", ".") <= 14) tags.push(`${h[1].replace(",", ".")} h`);
  const w = /\bwoke(?: up)?\s+(\d{1,2}|once|twice|a lot|many times|several times)\s*(?:times|x)?/.exec(t);
  if (w) tags.push(`woke ${w[1] === "once" ? "1" : w[1] === "twice" ? "2" : /^\d/.test(w[1]) ? w[1] : "a lot"}×`);
  const slow = /\b(couldn'?t|could not|cant|can'?t|hard to|took (?:forever|ages|long)(?: to)?)\s+(?:fall )?(?:asleep|sleep)/.test(t) ? true : undefined;
  const rating = sleepRating(t);
  if (rating == null && !tags.length && !slow) return null;
  return { kind: "sleep", text: clause, ...(rating != null ? { rating } : {}), ...(slow ? { slow } : {}), tags };
}

function readWeight(clause: string): number | null {
  const t = fold(clause);
  const m = /\b(\d{2,3}(?:[.,]\d{1,2})?)\s*(?:kg|kgs|kilo|kilos|kilogram)\b/.exec(t) ?? /\bweigh(?:ed|t|ing)?(?: in)?(?: at)?\s+(\d{2,3}(?:[.,]\d{1,2})?)\b/.exec(t);
  if (!m) return null;
  const kg = +m[1].replace(",", ".");
  return kg >= 30 && kg <= 250 ? kg : null;
}

/** What you did, by its verb: the block's name. */
const DID: [RegExp, string][] = [
  [/^(?:walk(?:ed|ing)?|went (?:for|on) an? (?:\w+ )?walk|went walking|setaltam)\b/, "Walk"],
  [/^(?:ran|run|running|jogg?(?:ed|ing)?|went (?:for|on) an? (?:\w+ )?(?:run|jog)|went running|futottam)\b/, "Run"],
  [/^(?:cycled|cycling|biked|biking|rode (?:my |the )?bike|bicikliztem|bringaztam)\b/, "Bike ride"],
  [/^(?:swam|swim|swimming|went swimming|usztam)\b/, "Swim"],
  [/^(?:stretch(?:ed|ing)?|nyujtottam)\b/, "Stretching"],
  [/^(?:yoga)\b/, "Yoga"],
  [/^(?:gym|worked out|workout|trained|lifted|went to the gym|edzettem)\b/, "Gym"],
  [/^(?:meditat(?:ed|ing|ion|e)|meditaltam)\b/, "Meditation"],
  [/^(?:read|reading|olvastam)\b/, "Reading"],
  [/^(?:scroll(?:ed|ing)?|doom ?scroll(?:ed|ing)?|(?:was |been )?on (?:my |the )?(?:phone|tiktok|instagram|youtube|reels)|watched (?:youtube|tiktok|reels|shorts)|gorgettem)\b/, "Scrolling"],
];
const NOT_YET = /\b(will|should|need|needs|want|wanna|gonna|going to|have to|must|tomorrow|tonight|later|plan|planned|planning|remind|todo|kell|holnap)\b/;
const LEN = /\s*\b(?:for |about |around |like |almost |~)*(?:(half an hour|half hour|fel ora)|(an hour|one hour|egy ora)|(\d+(?:[.,]\d+)?)\s*(?:h|hrs?|hours?|ora)(?:\s*(\d{1,2})\s*(?:m|mins?|minutes?|perc)?)?|(\d{1,3})\s*(?:m|mins?|minutes?|perc))(?![a-z0-9])/;
/** Something done, with how long it took, or null. A length is a must: "walked home" stays a note. Exported for tests. */
export function readDid(clause: string): { what: string; cat: string; min: number } | null {
  const t = fold(clause).replace(/\s+/g, " ").trim().replace(/^i\s+/, "").replace(/^(?:just|did|had|then)\s+(?:an?\s+|some\s+)?/, "");
  if (NOT_YET.test(t)) return null;
  const m = LEN.exec(t); if (!m) return null;
  const num = (s: string) => Number(s.replace(",", "."));
  const min = Math.round(m[1] ? 30 : m[2] ? 60 : m[3] ? num(m[3]) * 60 + (m[4] ? +m[4] : 0) : +m[5]);
  if (min < 1 || min > 12 * 60) return null;
  // "30 min walk" as well as "walk 30 min"
  const rest = `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim().replace(/^of\s+/, "");
  if (/^r[au]n(?:ning)? (?:late|out|into|over|behind)\b/.test(rest)) return null;
  const known = DID.find(([re]) => re.test(rest));
  if (known) return { what: known[1], cat: known[1] === "Scrolling" || known[1] === "Reading" ? "rest" : "health", min };
  const on = /^(?:worked|working|spent(?: time)?|dolgoztam)(?:\s+on)?(?:\s+the|\s+my)?(?:\s+(.*))?$/.exec(rest);
  if (!on) return null;
  const what = (on[1] ?? "").trim() || "work";
  if (SCROLLED.test(what)) return { what: "Scrolling", cat: "rest", min };
  return { what: (what[0].toUpperCase() + what.slice(1)).slice(0, 60), cat: catOf(what), min };
}
/** Went, with no length said: "went to the gym", "worked out", "went for a walk". */
const WENT: [RegExp, string, number][] = [
  [/^(?:went to (?:the )?gym|hit the gym|did (?:the )?gym|worked out|trained|edzettem|voltam edzeni)\b/, "Gym", 60],
  [/^went (?:for|on) an? (?:\w+ )?walk\b/, "Walk", 30], [/^went (?:for|on) an? (?:\w+ )?(?:run|jog)\b/, "Run", 30],
  [/^went (?:for|on) an? (?:\w+ )?(?:swim)\b|^went swimming\b/, "Swim", 45], [/^went (?:for|on) an? (?:\w+ )?(?:bike )?ride\b/, "Bike ride", 45],
];
function readWent(clause: string, entries: Entry[]): { what: string; cat: string; min: number; how: "usual" | "guess" } | null {
  const t = fold(clause).replace(/\s+/g, " ").trim().replace(/^i\s+/, "").replace(/^(?:just|then)\s+/, "");
  if (NOT_YET.test(t)) return null;
  const w = WENT.find(([re]) => re.test(t)); if (!w) return null;
  const past = entries.flatMap((e) => (e.kind === "doing" && e.what.toLowerCase() === w[1].toLowerCase() && e.end ? [Math.round((e.end - e.at) / 60_000)] : []))
    .filter((m) => m >= 5 && m <= 300).slice(-15).sort((a, b) => a - b);
  return { what: w[1], cat: "health", ...(past.length >= 3 ? { min: past[Math.floor(past.length / 2)], how: "usual" as const } : { min: w[2], how: "guess" as const }) };
}

const COUNT: Record<string, number> = { a: 1, an: 1, one: 1, another: 1, "1 more": 1, "one more": 1, two: 2, "a couple": 2, "a couple of": 2, three: 3, "a few": 3, few: 3, some: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, "half a pack": 10, "half a pack of": 10, "a pack": 20, "a pack of": 20, egy: 1, ket: 2, harom: 3 };
const CIG = "(?:cigs?|ciggies|ciggy|cigarettes?|smokes?|cigit?|cigarettat?|szal cigit?)";
/** Cigarettes, and how many. Wanting one, quitting, or weed isn't one. */
export function readSmoke(clause: string): number | null {
  const t = fold(clause).replace(/\s+/g, " ").trim().replace(/^i\s+/, "").replace(/^(?:just|also|then)\s+/, "");
  if (NOT_YET.test(t) || SKIP.test(t) || /\b(crav\w*|quit\w*|stop\w*|weed|joint|blunt|vape|vaped|spliff|hash|smoke[- ]?free|wanted|almost|nearly|smell\w*)\b/.test(t)) return null;
  const m = new RegExp(`^(?:(?:had|smoked|have|having|smoking|szivtam|elszivtam)\\s+)?(\\d{1,2}(?: more)?|${Object.keys(COUNT).sort((a, b) => b.length - a.length).join("|")})\\s+${CIG}(?=$|[ ,])`).exec(t);
  if (m) { const n = COUNT[m[1]] ?? parseInt(m[1], 10); return n > 0 && n <= 60 ? n : null; }
  if (/^(?:smoked|cigiztem|dohanyoztam)(?: (?:again|outside|today|once|one|on the balcony))?$/.test(t)) return 1;
  const k = /^smoked (\d{1,2}|two|three|four|five|six)(?: today| times)?$/.exec(t);
  return k ? COUNT[k[1]] ?? +k[1] : null;
}

/** "chicken rice 600 kcal": a food with the calories he said. Burning them, or a goal, isn't food. */
function readKcal(clause: string): Line | null {
  const m = /(?:\b(?:about|around|like|~)\s*)?\b(\d{2,4})\s*(?:kcal|cals?|calories|kaloria)\b/i.exec(clause);
  if (!m || /\b(burn\w*|goal|target|left|deficit|surplus|under|over|limit|remaining|budget|minus|total)\b/i.test(clause)) return null;
  const kcal = +m[1]; if (kcal < 10 || kcal > 5000) return null;
  const name = food(`${clause.slice(0, m.index)} ${clause.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim()).replace(/^(?:an?|some|of|with)\s+|[\s,:(]+(?:for|of|with|at)?[\s,:)]*$/gi, "").trim();
  const title = name ? name[0].toUpperCase() + name.slice(1) : "Food";
  const f = { id: `custom:said-${fold(title).replace(/[^a-z0-9]+/g, "-")}-${kcal}`, name: title, per100: { kcal, p: 0, c: 0, f: 0 }, units: [{ name: "portion", g: 100 }], source: "custom" } as Food;
  return { food: f, count: 1, unit: "portion" };
}
/** "had lunch", "breakfast": the meal, with nothing said about what it was. */
const MEAL = /^(?:(?:my|a|some)\s+)?(breakfast|lunch|dinner|snack|brunch|supper)$/;

const SCROLLED = /^(?:scrolling|tiktok|youtube|instagram|reels|phone)$/;

const SKIP = /^(?:i\s+)?(?:skipped|skip|skipping|didn'?t|did not|didnt|haven'?t|have not|never|avoided|avoiding|missed|no|without|zero|nem|kihagytam)\b/;
const EAT = /^(?:i\s+)?(?:just\s+)?(?:ate|eat|eaten|eating|had|have|having|drank|drink|drinking|snacked|grabbed|ettem|ittam|reggeliztem|ebedeltem|vacsoraztam)\b|\b(?:for|to)\s+(?:breakfast|lunch|dinner|a snack)\b|^(?:breakfast|lunch|dinner|snack|meal|reggeli|ebed|vacsora)\b/;
/** "I had a decent lunch" → "a decent lunch": what's left for the parser and the AI. */
const food = (clause: string) => clause.replace(/^\s*(?:i\s+)?(?:just\s+)?(?:ate|eat|eaten|eating|had|have|having|drank|drink|drinking|snacked|grabbed|ettem|ittam)\s+/i, "").replace(/\s+(?:for|to)\s+(?:breakfast|lunch|dinner|a snack)\s*$/i, "").trim();

const NOT_FOOD = /\b(workout|gym|training|run|walk|shower|bath|nap|day|night|morning|evening|week|time|meeting|call|talk|chat|fight|argument|session|class|lesson|headache|migraine|cramps?|dream|idea|thought|sex|date|party|break|rest|sauna|massage)\b/;
const TOOK = /\b(took|take|taken|taking|had|popped|bevettem)\b/;
const ALL_SUPPS = /\b(vitamins|supps|supplements|stack|pills|my meds|vitaminok)\b/;
/** Stack supplements a clause names: "took magnesium and d3", "took my vitamins" (the slot's ones not yet taken today). */
function readSupps(clause: string, supps: Supplement[], entries: Entry[], at: number): Supplement[] {
  const t = ` ${fold(clause)} `;
  const active = supps.filter((s) => s.active);
  if (!active.length) return [];
  const named = active.filter((s) => {
    const n = fold(s.name).replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
    const key = n.filter((w) => w.length >= 3 && !/^(mg|iu|mcg|caps|tabs)$/.test(w));
    if (!key.length) return false;
    // "vitamin d3": both words; "Magnesium glycinate": its first word is enough
    return key[0].startsWith("vitamin") ? t.includes(` ${n.slice(0, 2).join(" ")}`) || t.includes(` ${n[1]} `) : t.includes(` ${key[0]}`);
  });
  if (named.length) return TOOK.test(t) || clause.trim().split(/\s+/).length <= named.length * 3 + 1 ? named : [];
  if (TOOK.test(t) && ALL_SUPPS.test(t)) {
    const day = localDay(at), slot = slotOf(Math.round((at - atMinute(day, 0)) / 60000));
    const taken = new Set(entries.filter((e) => e.kind === "supp" && localDay(e.at) === day && e.status === "taken" && (e.slot ?? slot) === slot).map((e) => (e as Extract<Entry, { kind: "supp" }>).suppId));
    return active.filter((s) => slotsOf(s).includes(slot) && !taken.has(s.id));
  }
  return [];
}

/* ------------------------------------------------------------------ the whole saying */

const NUM: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };
/**
 * Siri and typing say scores many ways: "log stress at 5", "mood at eight", "stress level 6", "energy of 3 out of 10".
 * All become "stress 5", so the "at 5" isn't read as 5 o'clock. "Log", "log that", "track" in front are dropped.
 */
export function plainScores(text: string): string {
  return text
    .replace(/(^|[.,;!?]\s*|\b(?:and|also|then|plus)\s+)(?:please\s+)?(?:log|track|add|record|note)(?:\s+that)?\s+(?=\S)/gi, "$1")
    .replace(/\b(mood|energy|focus|stress|anxiety)(?:\s+levels?)?\s*(?:is\s+|was\s+|at\s+|of\s+|to\s+|:\s*|=\s*)?(?:a\s+)?(10|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten)(?:\s*(?:\/|out of)\s*(?:10|ten))?(?!\s*(?::\d|[.,]\d|am\b|pm\b|h\b|o'?clock|\d))/gi,
      (_, k: string, n: string) => `${k} ${NUM[n.toLowerCase()] ?? n}`);
}

/** When it was: "yesterday" moves it a day back (same clock time, or the time said), a time said moves it today. */
function when(text: string, now: number): { text: string; at: number; said: boolean } {
  const y = /\b(yesterday|tegnap)\b/i;
  const back = y.test(text);
  const { text: rest, minute } = extractTime(text.replace(y, " ").replace(/\s{2,}/g, " ").trim());
  const today = localDay(now), day = back ? addDays(today, -1) : today;
  // "a few beers last night": yesterday evening, unless it's about sleep
  const late = /(?<!\babout )\blast night\b|\btegnap este\b/i;
  if (minute == null && late.test(text) && !SLEEP.test(fold(text))) return { text: text.replace(late, " ").replace(/\s{2,}/g, " ").trim(), at: atMinute(addDays(today, -1), 22 * 60), said: true };
  if (minute != null) return { text: rest, at: atMinute(day, minute), said: true };
  if (back) return { text: rest, at: now - 24 * 3600_000, said: false };
  return { text: rest, at: now, said: false };
}

type Kind = SayPart["kind"];
/**
 * A sentence → its parts. Each clause is read in this order: weight, sleep, feeling, skipped, supplements, food (an eating
 * word, or the parser knows it), else it's a note — except a short unknown right after food, which is more food ("had
 * chicken, some weird stew").
 */
export function readSaying(raw: string, ctx: SayCtx): Saying {
  const { text, at, said } = when(plainScores(raw.trim()).replace(/\b(?:an|one) hour and a half\b|\bone and a half hours?\b/gi, "90 min"), ctx.now);
  const foods = ctx.foods ?? [], drinks = ctx.drinks ?? [], supps = ctx.supps ?? [], entries = ctx.entries ?? [];
  const read: { kind: Kind; text: string; part?: SayPart; line?: Line }[] = [];
  for (const c of clauses(text)) {
    const kg = readWeight(c);
    if (kg != null) { read.push({ kind: "weight", text: c, part: { kind: "weight", text: c, kg } }); continue; }
    const sl = readSleep(c);
    if (sl) { read.push({ kind: "sleep", text: c, part: sl }); continue; }
    const t = fold(c).trim();
    const did = SKIP.test(t) ? null : readDid(c);
    if (did) { read.push({ kind: "did", text: c, part: { kind: "did", text: c, ...did, from: at } }); continue; }
    const went = did || SKIP.test(t) ? null : readWent(c, entries);
    if (went) { read.push({ kind: "did", text: c, part: { kind: "did", text: c, ...went, from: at } }); continue; }
    const cigs = readSmoke(c);
    if (cigs != null) { read.push({ kind: "smoke", text: c, part: { kind: "smoke", text: c, n: cigs } }); continue; }
    const said600 = SKIP.test(t) ? null : readKcal(c);
    if (said600) { read.push({ kind: "food", text: said600.food.name, line: said600 }); continue; }
    const meal = MEAL.exec(fold(food(c)).trim());
    if (meal && !foods.some((f) => fold(f.name) === meal[1])) { const text = `Had ${meal[1]}`; read.push({ kind: "note", text, part: { kind: "note", text, meal: meal[1] } }); continue; }
    // "had a good workout", "had a shower" aren't meals; "had a rough day" is a feeling
    const eats = EAT.test(t) && !NOT_FOOD.test(t);
    const fv = readFeel(c);
    const ate = eats && parseMeal(food(c), foods, drinks).some((x) => x.line || x.drink);
    if (fv && !ate) { read.push({ kind: "feel", text: c, part: { kind: "feel", text: c, values: fv } }); continue; }
    if (SKIP.test(t)) { read.push({ kind: "skip", text: c }); continue; }
    const ss = readSupps(c, supps, entries, at);
    if (ss.length) { read.push({ kind: "supp", text: c, part: { kind: "supp", text: c, supps: ss } }); continue; }
    if (eats) { read.push({ kind: "food", text: food(c) }); continue; }
    const p = parseMeal(c, foods, drinks);
    if (p.length && p.every((x) => x.line || x.drink) && p.some((x) => !x.unsure)) { read.push({ kind: "food", text: c }); continue; }
    const prev = read[read.length - 1];
    if (prev?.kind === "food" && words(c).length <= 4) { read.push({ kind: "food", text: c }); continue; }
    read.push({ kind: "note", text: c });
  }
  // join neighbours of the same kind: a meal said in pieces is one meal, one feeling, one note
  const parts: SayPart[] = [];
  const allNotes = read.length > 0 && read.every((r) => r.kind === "note");
  if (allNotes && read.length === 1 && read[0].part) return { text: raw.trim(), at, parts: [read[0].part] };
  if (allNotes) return { text: raw.trim(), at, parts: [{ kind: "note", text: raw.trim() }] };
  for (const r of read) {
    const last = parts[parts.length - 1];
    if (r.kind === "food" && r.line) {
      if (last?.kind === "food") last.lines.push(r.line);
      else parts.push({ kind: "food", text: "", lines: [r.line], drinks: [], missing: [] });
    } else if (r.kind === "food") {
      if (last?.kind === "food") { last.text = last.text ? `${last.text}, ${r.text}` : r.text; continue; }
      parts.push({ kind: "food", text: r.text, lines: [], drinks: [], missing: [] });
    } else if (r.kind === "feel" && last?.kind === "feel" && r.part?.kind === "feel") { last.text += `, ${r.text}`; last.values = { ...last.values, ...r.part.values }; }
    else if (r.kind === "sleep" && last?.kind === "sleep" && r.part?.kind === "sleep") { last.text += `, ${r.text}`; last.rating ??= r.part.rating; last.slow ??= r.part.slow; last.tags.push(...r.part.tags); }
    else if (r.kind === "note" && last?.kind === "note") last.text += `, ${r.text}`;
    else if (r.kind === "smoke" && last?.kind === "smoke" && r.part?.kind === "smoke") last.n += r.part.n;
    else if (r.kind === "note" && r.part) parts.push(r.part);
    else if (r.kind === "skip" || r.kind === "note") parts.push({ kind: r.kind, text: r.text });
    else if (r.part) parts.push(r.part);
  }
  for (const p of parts) {
    if (p.kind !== "food" || !p.text) continue;
    for (const x of parseMeal(p.text, foods, drinks)) {
      if (x.drink) p.drinks.push(x.drink);
      else if (x.line) p.lines.push(x.line);
      else p.missing.push(x.text);
    }
  }
  // what was done sits one after the other: from the time said, else the last of it ends now
  const did = parts.filter((p) => p.kind === "did");
  let from = said ? Math.min(at, ctx.now - did.reduce((n, p) => n + p.min, 0) * 60_000) : at - did.reduce((n, p) => n + p.min, 0) * 60_000;
  for (const p of did) { p.from = from; from += p.min * 60_000; }
  return { text: raw.trim(), at, parts };
}

/* ------------------------------------------------------------------ the AI's help */

/** A sentence read as one note, of 3+ words, may be worth the AI's split ("wiped after that meeting, grabbed a burrito"). */
export const wantsAi = (s: Saying) => s.parts.length === 1 && s.parts[0].kind === "note" && words(s.text).length >= 3;

/**
 * The AI's pieces as sentences this reader knows — each read again here, so what's logged and how is the same tested code.
 * Null when it found nothing but notes: the sentence then stays one note in its own words.
 */
export function piecesSaid(pieces: { kind: SayPart["kind"]; text: string }[]): string[] | null {
  if (!pieces.some((p) => p.kind !== "note" || readDid(p.text))) return null;
  return pieces.map(({ kind, text }) => {
    const t = fold(text).trim();
    if (kind === "food") return EAT.test(t) ? text : `ate ${text}`;
    if (kind === "supp") return TOOK.test(t) ? text : `took ${text}`;
    if (kind === "skip") return SKIP.test(t) ? text : `skipped ${text}`;
    return text;
  });
}

/* ------------------------------------------------------------------ to entries */

type New = Omit<Entry, "id">;
export const foodEntry = (l: Line, at: number): New => ({ kind: "food", at, foodId: l.food.id, name: l.food.name, grams: gramsOf(l), macros: macrosOfLine(l), ...(l.unit ? { count: l.count, unit: l.unit } : {}) } as New);
export function drinkEntry(x: DrinkLine, at: number): New {
  const k = x.count, d = x.drink, g = (v?: number) => (v ? Math.round(v * k * 10) / 10 : undefined);
  return { kind: "drink", at, drinkId: d.id, name: k === 1 ? d.name : `${countText(k)} × ${d.name}`, ml: d.ml * k, caffeineMg: Math.round(d.caffeineMg * k), alcoholG: Math.round(d.alcoholG * k * 10) / 10, kcal: Math.round(d.kcal * k), p: g(d.p), c: g(d.c), f: g(d.f) } as New;
}
/** "2 eggs", "1 slice Toast (white)", "150 g Rice": the food's name is left out when the amount already says it. */
export const lineText = (l: Line) => {
  const amt = l.unit ? amountText(l.count, l.unit) : `${Math.round(l.grams ?? 100)} g`;
  const head = l.food.name.split(/[,(]/)[0].trim().toLowerCase();
  return head && amt.toLowerCase().includes(head) ? amt : `${amt} ${l.food.name}`;
};

/** What to save for a part. Sleep: last night's one entry is updated when the morning already has one. Food that wasn't
 *  read (`missing`) isn't here: the box looks it up and saves it with foodEntry. */
export type Op = { add: New } | { update: string; patch: Partial<Entry> };
export function opsOf(p: SayPart, at: number, entries: Entry[] = []): Op[] {
  switch (p.kind) {
    case "food": return [...p.lines.map((l) => ({ add: foodEntry(l, at) })), ...p.drinks.map((d) => ({ add: drinkEntry(d, at) }))];
    case "feel": return [{ add: { kind: "feel", at, ...p.values, note: p.text } as New }];
    case "weight": return [{ add: { kind: "weight", at, kg: p.kg } as New }];
    case "supp": return p.supps.map((s) => ({ add: { kind: "supp", at, suppId: s.id, status: "taken", slot: slotOf(Math.round((at - atMinute(localDay(at), 0)) / 60000)) } as New }));
    case "did": return [{ add: { kind: "doing", at: p.from, what: p.what, cat: p.cat, end: p.from + p.min * 60_000 } as New }];
    case "skip": return [{ add: { kind: "notice", at, text: `Skipped: ${partText(p)}` } as New }];
    case "note": return [{ add: { kind: "notice", at, text: p.text } as New }];
    case "smoke": return smokeOps(p.n, at, entries);
    case "sleep": {
      const day = localDay(at);
      const had = entries.find((e) => e.kind === "sleep" && localDay(e.at) === day) as Extract<Entry, { kind: "sleep" }> | undefined;
      const patch = { ...(p.rating != null ? { rating: p.rating } : {}), ...(p.slow ? { slow: true } : {}), ...(p.tags.length ? { tags: [...new Set([...(had?.tags ?? []), ...p.tags])] } : {}) };
      return had ? [{ update: had.id, patch }] : [{ add: { kind: "sleep", at, ...patch } as New }];
    }
  }
}

/** The cigarette at its time, and the day's count: what he said today added up, never lower than an answer already there. */
function smokeOps(n: number, at: number, entries: Entry[]): Op[] {
  const day = localDay(at), key = smokeKey(day);
  const before = entries.reduce((s, e) => s + (e.kind === "notice" && localDay(e.at) === day ? +(/^Smoked (\d+) cigarettes?$/.exec(e.text)?.[1] ?? 0) : 0), 0);
  const total = before + n, band: SmokeBand = total >= 6 ? "6+" : total >= 3 ? "3-5" : "1-2";
  const had = entries.filter((e): e is Extract<Entry, { kind: "answer" }> => e.kind === "answer" && e.key === key).sort((a, b) => b.at - a.at)[0];
  const rank = (b: string) => SMOKE_BANDS.indexOf(b as SmokeBand);
  const out: Op[] = [{ add: { kind: "notice", at, text: `Smoked ${n} cigarette${n === 1 ? "" : "s"}` } as New }];
  // before 21:00, so tomorrow's question about the whole day is still asked, and its answer wins
  if (!had) out.push({ add: { ...smokeEntry(day, band), at: Math.min(at, atMinute(day, 21 * 60 - 1)) } as New });
  else if (rank(band) > rank(had.answer)) out.push({ update: had.id, patch: { answer: band } as Partial<Entry> });
  return out;
}

const lenText = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);
/** One line per part for the box: what it understood. */
export function partText(p: SayPart): string {
  switch (p.kind) {
    case "food": return [...p.lines.map(lineText), ...p.drinks.map((d) => (d.count === 1 ? d.drink.name : `${countText(d.count)} × ${d.drink.name}`))].join(", ") || p.text;
    case "feel": return Object.entries(p.values).map(([k, v]) => `${k} ${v}/10`).join(" · ");
    case "sleep": return [p.rating != null ? `last night ${p.rating}/10` : "last night", p.slow ? "slow to fall asleep" : "", ...p.tags].filter(Boolean).join(" · ");
    case "weight": return `${p.kg} kg`;
    case "supp": return p.supps.map((s) => s.name).join(", ");
    case "did": return `${p.what} · ${lenText(p.min)}${p.how === "usual" ? " (your usual)" : p.how === "guess" ? " (a guess)" : ""}`;
    // under the "Skipped" label: "skipped gym" says "gym"; "didn't drink", "no coffee" stay as said
    case "skip": return p.text.replace(/^(?:i\s+)?(?:skipped|skip|skipping|kihagytam)\s+/i, "") || p.text;
    case "note": return p.text;
    case "smoke": return `${p.n} cigarette${p.n === 1 ? "" : "s"}`;
  }
}
