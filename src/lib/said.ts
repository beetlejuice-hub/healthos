/**
 * Siri, worked out on the server (PLAN 262; owner, 17 Dec: "i just say like i ate a burger from ler, log it — and it logs
 * at right time right calories, fires ai if it doesnt know"). What's said to the Shortcut is read here, the moment it's
 * said: the same reader as the Say box (lib/say), split by the AI when it can only keep a note, each food it doesn't know
 * looked up (the food database, then the AI's estimate). Siri says back what it logged, calories included. The app then
 * saves it (it holds the entries: last night's sleep is updated, not doubled) with what was found here, so nothing is
 * looked up twice and the numbers Siri said are the numbers logged.
 *
 * Pure apart from what it's given: the lookups come in as `deps`, so it's tested with fakes.
 */

import { splitPlan, type PlanDo } from "./sayplan";
import type { Drink, Food, Supplement } from "./types";
import type { DrinkLine } from "./quickadd";
import { readAmount, tokens } from "./quickadd";
import { macrosOfLine, approx, type Line } from "./units";
import { fromDatabase } from "./fillin";
import { fromDescribed } from "./ai/described";
import type { DescribedItem, SayKind } from "./ai/tasks";
import { lineText, partText, piecesSaid, readSaying, wantsAi, type SayPart } from "./say";

/** What the app leaves at the server for this: its own foods (your meals, what the AI made you), drinks and stack. */
export type SaidCtx = { foods: Food[]; drinks: Drink[]; supps: Supplement[] };
/** A food piece worked out here: its lines, and how ("database" median or the "ai" estimate). */
export type Found = { piece: string; via: "database" | "ai"; lines: Line[]; drinks: DrinkLine[] };
/** What was worked out: the sentences to log (the AI's split, or what was said), what was found, what Siri says. */
export type Chewed = { texts: string[]; found: Found[]; reply: string; open: string[] };
export type ChewDeps = {
  now: number;
  /** The AI's split of a sentence it could only keep as a note; null when it can't (off, slow, failed). */
  split?: (text: string) => Promise<{ kind: SayKind; text: string }[] | null>;
  /** The food database: foods for a query. Throws or [] when it can't. */
  search?: (q: string) => Promise<Food[]>;
  /** The AI's estimate of one food; null when it can't. */
  describe?: (piece: string) => Promise<DescribedItem[] | null>;
};

const kcalOf = (ls: Line[], ds: DrinkLine[]) => ls.reduce((s, l) => s + macrosOfLine(l).kcal, 0) + ds.reduce((s, d) => s + d.drink.kcal * d.count, 0);
const drinkText = (d: DrinkLine) => (d.count === 1 ? d.drink.name : `${d.count} × ${d.drink.name}`);
/** "burger from Ler, about 740 kcal" — said, so plain words and rounded. */
const foodSaid = (what: string, kcal: number, est: boolean) => `${what}, ${est ? "about " : ""}${approx(kcal)} kcal`;

/** One food piece nobody here knew: the database's median, then the AI, else left for the app (it tries again). */
async function findFood(piece: string, deps: ChewDeps, n: number): Promise<Found | null> {
  if (deps.search) {
    try {
      const est = fromDatabase(piece, await deps.search(readAmount(tokens(piece)).words.join(" ")));
      if (est) return { piece, via: "database", lines: [est.line], drinks: [] };
    } catch { /* the AI next */ }
  }
  if (deps.describe) {
    const items = await deps.describe(piece).catch(() => null);
    if (items?.length) {
      const lines: Line[] = [], drinks: DrinkLine[] = [];
      items.forEach((it, i) => {
        const made = fromDescribed(it, `${it.kind === "drink" ? "drink" : "custom"}:ai-s${deps.now.toString(36)}${n}${i}`, items.length === 1 ? piece : undefined);
        if ("food" in made) lines.push(made.line); else drinks.push(made.line);
      });
      return { piece, via: "ai", lines, drinks };
    }
  }
  return null;
}

/** One phrase per part, as Siri will say it. */
function partSaid(p: SayPart): string {
  switch (p.kind) {
    case "food": return p.lines.length || p.drinks.length ? foodSaid([...p.lines.map(lineText), ...p.drinks.map(drinkText)].join(", "), kcalOf(p.lines, p.drinks), false) : "";
    case "feel": return Object.entries(p.values).map(([k, v]) => `${k} ${v}`).join(", ");
    case "sleep": return `last night${p.rating != null ? ` ${p.rating} out of 10` : ""}${p.tags.length ? `, ${p.tags.join(", ")}` : ""}`;
    case "weight": return `${p.kg} kilos`;
    case "supp": return `took ${partText(p)}`;
    case "did": return partText(p).replace(" · ", ", ");
    case "skip": return `skipped ${partText(p)}`;
    case "note": return p.meal ? p.meal : "a note";
    case "smoke": return partText(p);
  }
}

/** "Logged burger from Ler, about 740 kcal, and stress 5." — with what's left for the app, if anything. */
export function replyOf(phrases: string[], open: string[]): string {
  const said = phrases.filter(Boolean);
  const list = said.length <= 1 ? said.join("") : `${said.slice(0, -1).join("; ")}; and ${said[said.length - 1]}`;
  const later = open.length ? ` I'll work out ${open.join(" and ")} when HealthOS opens.` : "";
  return said.length ? `Logged ${list}.${later}` : open.length ? `Got it.${later}` : "Got it.";
}

/** Plan sentences, for Siri: what will happen, and that it needs the app open. No clock times: the server's clock isn't his. */
function planSaid(dos: PlanDo[]): string {
  const bits = dos.map((d) => (d.k === "add" ? `${d.title} goes on your plan` : d.k === "remind" ? `your reminder, ${d.text}, is set` : ""));
  const said = bits.filter(Boolean), rest = bits.length > said.length ? ["your plan changes"] : [];
  return `Got it. ${cap([...said, ...rest].join(", and "))} when HealthOS opens.`;
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Reads what was said and works out everything it can before the reply (see the top of the file). */
export async function chewSaid(text: string, ctx: SaidCtx, deps: ChewDeps): Promise<Chewed> {
  const read = (t: string) => readSaying(t, { now: deps.now, foods: ctx.foods, drinks: ctx.drinks, supps: ctx.supps, entries: [] });
  let texts = [text];
  // the plan isn't here: a plan sentence is done when the app opens, and is said so; only the rest is read now
  const plan = splitPlan(text, { now: deps.now, today: [], other: [], say: { now: deps.now, foods: ctx.foods, drinks: ctx.drinks, supps: ctx.supps, entries: [] } });
  if (plan.dos.length && !plan.rest) return { texts, found: [], reply: planSaid(plan.dos), open: [] };
  if (!plan.dos.length && deps.split && wantsAi(read(text))) {
    const pieces = await deps.split(text).catch(() => null);
    const said = pieces ? piecesSaid(pieces) : null;
    if (said) texts = said;
  }
  const found: Found[] = [], open: string[] = [], phrases: string[] = [];
  let n = 0;
  for (const t of plan.dos.length ? [plan.rest] : texts) {
    for (const p of read(t).parts) {
      phrases.push(partSaid(p));
      if (p.kind !== "food") continue;
      const got = await Promise.all(p.missing.map((m) => findFood(m, deps, n++)));
      p.missing.forEach((m, i) => {
        const f = got[i];
        if (!f) { open.push(m); return; }
        found.push(f);
        phrases.push(foodSaid(f.via === "ai" && f.lines.length + f.drinks.length === 1 ? m : [...f.lines.map(lineText), ...f.drinks.map(drinkText)].join(", "), kcalOf(f.lines, f.drinks), true));
      });
    }
  }
  return { texts, found, reply: [replyOf(phrases, open), plan.dos.length ? planSaid(plan.dos).replace(/^Got it\. /, "") : ""].filter(Boolean).join(" "), open };
}

/** Your foods, drinks and stack, trimmed to what reading needs (nutrients and notes stay in the app). */
export function ctxOf(s: { foods: Food[]; drinks: Drink[]; supplements: Supplement[] }): SaidCtx {
  const foods = s.foods.filter((f) => f.source !== "basic").slice(0, 400)
    .map(({ id, name, brand, per100, servingG, units, source, aka, parts }) => ({ id, name, per100, source, ...(brand ? { brand } : {}), ...(servingG ? { servingG } : {}), ...(units ? { units } : {}), ...(aka ? { aka } : {}), ...(parts ? { parts } : {}) }) as Food);
  return { foods, drinks: s.drinks.slice(0, 200), supps: s.supplements.filter((x) => x.active).map(({ id, name, dose, slot, slots, active }) => ({ id, name, dose, slot, active, ...(slots ? { slots } : {}) }) as Supplement) };
}
