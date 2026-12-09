/**
 * New for you (PLAN 259; owner, 9 Dec: "if something happens, new research found, something that i sohuld try, new
 * protocol, new finding from my data, the app should send it to me, in clear text, maybe a visual. i shouldnt go to
 * insights or lab page really oftne"). Pure: everything new from every source as one list of typed cards, each with what
 * it is, its words, how sure, a link, and a number to draw beside it; and that number's last two weeks.
 */
import type { BandData } from "./band";
import type { Notice } from "./inbox";
import { METRICS, type Post } from "./mcp";
import { byDay } from "./nutrition";
import { nights } from "./sleep";
import type { Experiment } from "./store";
import type { Researched } from "./ai/research";
import type { Settle } from "./settle";
import type { Entry } from "./types";
import { addDays, localDay } from "./time";

export const FEED_TYPES = ["finding", "research", "try", "protocol", "result", "answer"] as const;
export type FeedType = (typeof FEED_TYPES)[number];
export { METRICS } from "./mcp";
export type Metric = (typeof METRICS)[number];
export type Evidence = "strong" | "some" | "early";
/** A protocol card's experiment: tapping Try starts it (lib/ai/experiment). */
export type Protocol = { name: string; how: string; days: number; measure: string };

export type FeedItem = {
  /** Stable: what "Got it" remembers. */
  id: string;
  type: FeedType;
  at: number;
  title: string;
  text: string;
  from: "Claude" | "the app" | "your data" | "your experiment";
  link?: { label: string; url: string };
  evidence?: Evidence;
  metric?: Metric;
  protocol?: Protocol;
  /** where it's kept: what "Got it" writes to */
  src: { k: "post" } | { k: "researched"; key: string; at: number } | { k: "inbox"; id: string } | { k: "xp"; id: string } | { k: "settle"; key: string };
};

const DAY_MS = 86_400_000;
const SURE: Record<string, Evidence> = { strong: "strong", moderate: "some", weak: "early" };
const XP_SAYS: Record<string, string> = { better: "It helped", worse: "It made things worse", "no-clear-change": "No clear change" };
/** the metric a few words point at, for a card that didn't name one */
export function metricIn(words: string): Metric | undefined {
  const w = words.toLowerCase();
  if (/\bhrv\b|heart rate variability/.test(w)) return "hrv";
  if (/resting heart|\brhr\b/.test(w)) return "rhr";
  if (/\bsleep|asleep|bedtime|night\b/.test(w)) return "sleep";
  if (/\bsteps?\b|walk/.test(w)) return "steps";
  if (/protein/.test(w)) return "protein";
  if (/\bkcal|calorie/.test(w)) return "kcal";
  return undefined;
}

/**
 * Everything new: Claude's cards (and a research or answer post without cards as one), the app's own research, findings in
 * your data no one answered, and an experiment's result — the last two weeks, not yet "Got it", newest first. The morning
 * and evening reads themselves aren't in it (the read card shows them).
 */
export function feedOf(i: { posts: Post[]; researched: Researched[]; inbox: Notice[]; experiments: Experiment[]; seen: string[]; now: number; settle?: Settle | null }): FeedItem[] {
  const out: FeedItem[] = [], since = i.now - 14 * DAY_MS, seen = new Set(i.seen);
  for (const p of i.posts) {
    if (p.at < since) continue;
    if (p.items?.length) p.items.forEach((x, k) => out.push({ id: `${p.id}:${k}`, type: x.type, at: p.at, title: x.title, text: x.text, from: "Claude",
      link: x.link ? { label: "Read the source", url: x.link } : undefined, evidence: x.evidence, metric: x.metric ?? metricIn(`${x.title} ${x.text}`), src: { k: "post" } }));
    else if (p.kind === "research" || p.kind === "answer" || (p.important && p.kind !== "morning" && p.kind !== "evening"))
      out.push({ id: p.id, type: p.kind === "answer" ? "answer" : p.kind === "research" ? "research" : "finding", at: p.at, title: p.title, text: p.text, from: "Claude",
        metric: metricIn(`${p.title} ${p.text}`), src: { k: "post" } });
  }
  for (const r of i.researched) {
    if (r.at < since || r.seen) continue;
    const src = r.found.find((f) => f.source?.url)?.source;
    out.push({ id: `researched:${r.key}:${r.at}`, type: r.protocol ? "try" : "research", at: r.at, title: r.title || r.name, text: [r.forYou || r.known, r.tip].filter(Boolean).join(" "),
      from: "the app", evidence: SURE[r.sure], link: src ? { label: src.title || "Read the source", url: src.url } : undefined, protocol: r.protocol,
      metric: r.protocol ? metricIn(r.protocol.measure) : metricIn(`${r.title} ${r.forYou}`), src: { k: "researched", key: r.key, at: r.at } });
  }
  for (const n of i.inbox) {
    if (n.kind !== "finding" || n.at < since || n.reply || n.closed) continue;
    out.push({ id: `inbox:${n.id}`, type: "finding", at: n.at, title: n.title, text: n.text, from: "your data", metric: metricIn(`${n.title} ${n.text}`), src: { k: "inbox", id: n.id } });
  }
  for (const x of i.experiments) {
    const v = x.verdict;
    if (!v || v.seen || v.at < since) continue;
    out.push({ id: `xp:${x.id}`, type: "result", at: v.at, title: `${x.name}: ${XP_SAYS[v.state] ?? v.state}`, text: [v.text, v.next].filter(Boolean).join(" "),
      from: "your experiment", metric: metricIn(x.measure), src: { k: "xp", id: x.id } });
  }
  // "Nearly sure?" (lib/settle, was its own ask on Today): the finding nearest to settled, and — when that's days without
  // something you can leave out — the try that settles it. Dated a day back so what's really new today sits above it.
  const st = i.settle;
  if (st) {
    const f = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : "–"), way = st.meanOn < st.meanOff ? "lower" : "higher";
    out.push({ id: `settle:${st.key}`, type: st.try ? "try" : "finding", at: i.now - DAY_MS, title: `Nearly sure? ${st.thing} → ${st.outcome}`,
      text: `So far your ${st.outcome} is ${way} with it: ${f(st.meanOn)} on ${st.nOn} days with, ${f(st.meanOff)} on ${st.nOff} without. About ${st.need} more ${st.sideWords} would settle it.`,
      from: "your data", evidence: st.word === "likely" ? "some" : "early", protocol: st.try, metric: metricIn(st.outcome), src: { k: "settle", key: st.key } });
  }
  return out.filter((x) => !seen.has(x.id)).sort((a, b) => b.at - a.at);
}

export type Series = { days: string[]; vals: (number | null)[]; unit: string; label: string; better: "up" | "down" };
const UNIT: Record<Metric, { unit: string; label: string; better: "up" | "down" }> = {
  sleep: { unit: "h", label: "Sleep", better: "up" }, hrv: { unit: "ms", label: "HRV", better: "up" }, rhr: { unit: "bpm", label: "Resting heart", better: "down" },
  steps: { unit: "", label: "Steps", better: "up" }, kcal: { unit: "kcal", label: "Kcal", better: "down" }, protein: { unit: "g", label: "Protein", better: "up" },
};

/**
 * The metric's last `n` days, oldest first, ending today (sleep: the night that ended that morning, in hours). A day with
 * nothing logged is a gap, not a 0 (CLAUDE.md: no food logged isn't a 0 kcal day); today's food and steps are left out
 * (the day isn't over).
 */
export function seriesOf(m: Metric, band: BandData | null, entries: Entry[], now: number, n = 14): Series {
  const today = localDay(now), days = Array.from({ length: n }, (_, k) => addDays(today, k - n + 1));
  const at: Record<string, number> = {};
  if (m === "sleep" && band) for (const x of nights(band.sleep, band.hr, band.rhr, band.hrv)) if (x.up <= now) at[x.day] = Math.round((x.asleep / 60) * 10) / 10;
  if (m === "hrv" && band) Object.assign(at, band.hrv);
  if (m === "rhr" && band) Object.assign(at, band.rhr);
  if (m === "steps" && band?.steps) for (const [t, , c] of band.steps) { const d = localDay(t); at[d] = (at[d] ?? 0) + c; }
  if (m === "kcal" || m === "protein") for (const d of byDay(entries).values()) if (d.logged) at[d.day] = Math.round(m === "kcal" ? d.totals.kcal : d.totals.p);
  const partial = m === "steps" || m === "kcal" || m === "protein";
  return { days, vals: days.map((d) => (partial && d === today ? null : at[d] ?? null)), ...UNIT[m] };
}

/** The middle of the days that have a value; null with fewer than 4. */
export function middleOf(vals: (number | null)[]): number | null {
  const v = vals.filter((x): x is number => x != null).sort((a, b) => a - b);
  return v.length < 4 ? null : v[(v.length - 1) >> 1];
}

/**
 * For Claude's snapshot (PLAN 259): what the app itself turned up in the last 3 days — its research, findings in the
 * data, an experiment's result — so the next read can carry it (and doesn't say it twice). "" when nothing.
 */
export function whatsNew(items: FeedItem[], now: number): string {
  const fresh = items.filter((x) => x.from !== "Claude" && now - x.at < 3 * DAY_MS);
  if (!fresh.length) return "";
  const day = (t: number) => new Date(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return `## What's new since the last read (found by the app, last 3 days)\n${fresh.map((x) => `- ${day(x.at)} · ${x.type}${x.evidence ? ` (evidence: ${x.evidence})` : ""}: ${x.title}. ${x.text}${x.protocol ? ` Protocol: ${x.protocol.name}, ${x.protocol.days} days: ${x.protocol.how}` : ""}`).join("\n")}\nTell them what's worth it as items on the next read, in plain words.`;
}
