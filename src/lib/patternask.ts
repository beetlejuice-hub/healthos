/**
 * Questions from patterns (PLAN 236; owner, 1 Dec, "2 is good" — "Your focus dropped 3 days running, same days as 2 h+
 * phone — notice that?"). When how the day went (focus, mood, energy, the sleep rating) has been low for 3 days or more
 * in a row, up to today, and one thing was out of his usual on every one of those days — short nights, late caffeine,
 * drinks, fewer steps, more phone — it asks whether he noticed. A question, not a finding: his answer is kept (it's what
 * the record of these questions is scored on), and "something else" becomes a note the AI reads.
 *
 * How it keeps from crying wolf: "low" is his own bottom 30 % (and at least a point under his middle), the run has to
 * end today or yesterday, every day of it needs the thing past his middle, and that has to be rare on his other days —
 * p = how often his other days are at least as far out as the run's least extreme day, and the chance of all k days
 * landing there by luck (p^k) under 1 in 100. With the
 * eighty-odd pairs it could look at, pure noise still asks now and then (the tests measure how often: about 1 day in 30);
 * a real pattern is asked about nearly every time. Pure.
 */

import { FACTORS, OUTCOMES, type DayRow, type FactorKey, type OutcomeKey } from "./daytable";
import { addDays } from "./time";

export const PATTERN = { minRun: 3, maxRun: 7, lowPct: 0.3, chance: 0.01, history: 60, minHistory: 14, minOther: 10 } as const;

export type Side = "high" | "low";
export type PatternQ = {
  key: string; outcome: OutcomeKey; factor: FactorKey | "phone"; side: Side; days: string[];
  /** "Your focus has been low 3 days running (Sat–Mon)." */
  lead: string;
  /** "Those were also your 3 days with the most late caffeine the day before — 180 mg, 220 mg, 150 mg." */
  also: string;
  /** How often his other days are like that (0–1), and the chance of all of them landing there by luck. */
  base: number; chance: number;
};

type Fkey = FactorKey | "phone";
const SAY: Record<Fkey, Partial<Record<Side, string>>> = {
  asleep: { low: "short nights before them" },
  bed: { high: "later bedtimes than usual the night before", low: "earlier bedtimes than usual the night before" },
  regular: { low: "a less regular week of sleep" },
  away: { high: "long days away from home before them", low: "days mostly at home before them" },
  drinks: { high: "drinks the evening before" },
  lateCaf: { high: "late caffeine the day before" },
  protein: { low: "less protein than usual the day before", high: "more protein than usual the day before" },
  steps: { low: "fewer steps than usual the day before", high: "more steps than usual the day before" },
  trained: { high: "training the day before", low: "no training the day before" },
  hrv: { low: "lower HRV those mornings" },
  phone: { high: "more phone time than usual" },
};
const fmtOf = (f: Fkey) => (f === "phone" ? (v: number) => (v >= 60 ? `${Math.floor(v / 60)} h ${String(Math.round(v % 60)).padStart(2, "0")}` : `${Math.round(v)} min`) : FACTORS[f].fmt);

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const wd = (day: string) => { const [y, m, d] = day.split("-").map(Number); return WD[new Date(y, m - 1, d, 12).getDay()]; };
const quantile = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * q, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); };

/** The low run of an outcome that ends today or yesterday, if there is one (oldest day first). */
export function lowRun(rows: DayRow[], k: OutcomeKey, today: string): { days: string[]; cut: number } | null {
  const from = addDays(today, -PATTERN.history), hist = rows.filter((r) => r.day >= from && r.day <= today && r[k] != null);
  if (hist.length < PATTERN.minHistory) return null;
  const vals = hist.map((r) => r[k]!), cut = Math.min(quantile(vals, PATTERN.lowPct), quantile(vals, 0.5) - 1);
  const by = new Map(hist.map((r) => [r.day, r[k]!]));
  for (const end of [today, addDays(today, -1)]) {
    const days: string[] = [];
    for (let d = end; days.length < PATTERN.maxRun && by.has(d) && by.get(d)! <= cut; d = addDays(d, -1)) days.unshift(d);
    if (days.length >= PATTERN.minRun) return { days, cut };
  }
  return null;
}

/** The one question worth asking now, or null. `phone`: minutes on the phone by day, when it's tracked. `asked`: keys answered. */
export function patternQuestion(rows: DayRow[], today: string, o: { phone?: Record<string, number>; asked?: ReadonlySet<string> } = {}): PatternQ | null {
  const asked = o.asked ?? new Set<string>(), from = addDays(today, -PATTERN.history);
  let best: PatternQ | null = null;
  for (const k of Object.keys(OUTCOMES) as OutcomeKey[]) {
    const run = lowRun(rows, k, today);
    if (!run) continue;
    const inRun = new Set(run.days);
    const factors: Fkey[] = [...(Object.keys(SAY) as Fkey[]).filter((f) => f !== "phone"), ...(o.phone ? ["phone" as const] : [])];
    for (const f of factors) {
      const val = (r: DayRow): number | null => (f === "phone" ? o.phone?.[r.day] ?? null : r[f]);
      const other = rows.filter((r) => r.day >= from && r.day <= today && !inRun.has(r.day)).map(val).filter((v): v is number => v != null);
      if (other.length < PATTERN.minOther) continue;
      // the whole run, or its last days when an earlier one was low for its own reasons (noise joins runs too)
      for (let len = run.days.length; len >= PATTERN.minRun; len--) {
      const ds = run.days.slice(-len);
      const runVals = ds.map((d) => { const r = rows.find((x) => x.day === d); return r ? val(r) : null; });
      if (runVals.some((v) => v == null)) continue;
      for (const side of ["high", "low"] as Side[]) {
        if (!SAY[f][side]) continue;
        // the line: the least extreme of the run's days; every other day at least that far out counts against it (a
        // yes/no thing: yes for high, no for low). It has to be past his middle, or it isn't "more" or "less" at all.
        const binary = f !== "phone" && FACTORS[f].binary, mid = quantile(other, 0.5), vs = runVals as number[];
        const line = binary ? 0.5 : side === "high" ? Math.min(...vs) : Math.max(...vs);
        if (!binary && (side === "high" ? line <= mid : line >= mid)) continue;
        const on = (v: number) => (binary ? (side === "high" ? v >= line : v < line) : side === "high" ? v >= line : v <= line);
        if (!vs.every(on)) continue;
        const base = Math.max(1 / (other.length + 1), other.filter(on).length / other.length);
        const chance = base ** ds.length;
        if (chance > PATTERN.chance) continue;
        const key = `pattern:${k}:${f}:${side}:${ds[0]}`;
        if (asked.has(key) || [...asked].some((a) => a.startsWith(`pattern:${k}:${f}:${side}:`) && inRun.has(a.split(":").pop()!))) continue;
        if (best && best.chance <= chance) continue;
        const name = OUTCOMES[k].name.toLowerCase(), n = ds.length;
        const span = `${wd(ds[0])}–${wd(ds.at(-1)!)}`;
        const fmt = fmtOf(f), said = runVals.map((v) => fmt(v!)), shown = binary ? "" : new Set(said).size === 1 ? ` — ${said[0]} each time` : ` — ${said.join(", ")}`;
        best = {
          key, outcome: k, factor: f, side, days: ds, base, chance,
          lead: `Your ${name === "sleep rating" ? "sleep rating" : name} has been low ${n} days running (${span}).`,
          also: `All ${n} also had ${SAY[f][side]}${shown}. On your other days that's about ${Math.max(1, Math.round(base * 10))} in 10.`,
        };
      }
      }
    }
  }
  return best;
}
