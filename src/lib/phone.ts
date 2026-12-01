/**
 * The phone (PLAN 232; owner, 1 Dec: "My biggest weakness and negative habit is using the phone too much … when high
 * screentime or it sees that I'm on my phone a lot it can nudge me like take a shower, go for a walk etc to reset", and
 * idea 7: drift + if-then). A web app can't read Screen Time, so an iPhone Shortcut automation posts "opened" and
 * "closed" for the apps he picks (Instagram, TikTok, YouTube…) to the Worker. From those: sessions, minutes today, and
 * drift — one stretch of 20 min+, 4 opens in 15 min, or the day past his line while a feed is open. A nudge is his own
 * words (his "what helps" notes), never more than one per 30 minutes, and never while he said "on purpose". Pure.
 */

export type PhoneEv = { t: number; ev: "open" | "close"; app?: string };
export type PhoneSession = { app: string; from: number; to: number | null };

export const PHONE = {
  longMin: 20, oftenOpens: 4, oftenWindowMin: 15, quietMin: 30,
  /** A Shortcut that missed a "closed" mustn't count all night: an open session ends itself after this. */
  maxSessionMin: 120,
  /** His line for a day until there's a usual (14 days, 5 with data): 2 h. With one: the usual + 30 min. */
  defaultLineMin: 120, overUsualMin: 30, keepDays: 60, maxEvents: 6000,
  apps: ["Instagram", "TikTok", "YouTube", "X", "Reddit", "Snapchat", "Facebook", "Threads"],
} as const;

const MIN = 60_000;
const name = (app?: string) => (app && app.trim() ? app.trim().slice(0, 40) : "phone");

/** Open/close pairs: a new open ends the one before (one app at a time); a close ends what's open. */
export function sessionsOf(evs: PhoneEv[], now: number): PhoneSession[] {
  const out: PhoneSession[] = [];
  let open: PhoneSession | null = null;
  for (const e of [...evs].sort((a, b) => a.t - b.t)) {
    if (open && e.t - open.from > PHONE.maxSessionMin * MIN) { open.to = open.from + PHONE.maxSessionMin * MIN; open = null; }
    if (e.ev === "open") {
      if (open) open.to = e.t;
      open = { app: name(e.app), from: e.t, to: null };
      out.push(open);
    } else if (open) { open.to = Math.max(open.from, e.t); open = null; }
  }
  if (open && now - open.from > PHONE.maxSessionMin * MIN) open.to = open.from + PHONE.maxSessionMin * MIN;
  return out;
}

/** Minutes on the phone between two times. */
export function minutesIn(sessions: PhoneSession[], from: number, to: number, now: number): number {
  let ms = 0;
  for (const s of sessions) { const a = Math.max(from, s.from), b = Math.min(to, s.to ?? now); if (b > a) ms += b - a; }
  return Math.round(ms / MIN);
}

/** Per app, today. */
export function byApp(sessions: PhoneSession[], from: number, to: number, now: number): { app: string; min: number }[] {
  const m = new Map<string, number>();
  for (const s of sessions) { const a = Math.max(from, s.from), b = Math.min(to, s.to ?? now); if (b > a) m.set(s.app, (m.get(s.app) ?? 0) + (b - a)); }
  return [...m].map(([app, ms]) => ({ app, min: Math.round(ms / MIN) })).filter((x) => x.min > 0).sort((a, b) => b.min - a.min);
}

/** His usual minutes a day (median of the last 14 days that have any; null under 5), and his line. */
export function usualOf(sessions: PhoneSession[], dayStarts: number[], now: number): { usual: number | null; line: number } {
  const per = dayStarts.map((d) => minutesIn(sessions, d, d + 24 * 3600_000, now)).filter((m) => m > 0).sort((a, b) => a - b);
  const usual = per.length >= 5 ? per[Math.floor(per.length / 2)] : null;
  return { usual, line: usual == null ? PHONE.defaultLineMin : usual + PHONE.overUsualMin };
}

export type Drift =
  | { kind: "long"; app: string; min: number }
  | { kind: "often"; opens: number }
  | { kind: "over"; min: number; line: number; app: string };

/**
 * Drift now, or null. `quietUntil`: "not now" / "on purpose" / a nudge just sent. Only while a session is open (or an
 * open just came in): a long day isn't drift once the phone is down.
 */
export function driftOf(sessions: PhoneSession[], now: number, o: { dayStart: number; line: number; quietUntil?: number | null }): Drift | null {
  if (o.quietUntil && now < o.quietUntil) return null;
  const open = sessions.find((s) => s.to == null);
  if (!open) return null;
  const run = Math.round((now - open.from) / MIN);
  if (run >= PHONE.longMin) return { kind: "long", app: open.app, min: run };
  const opens = sessions.filter((s) => s.from >= now - PHONE.oftenWindowMin * MIN).length;
  if (opens >= PHONE.oftenOpens) return { kind: "often", opens };
  const day = minutesIn(sessions, o.dayStart, now, now);
  if (day >= o.line) return { kind: "over", min: day, line: o.line, app: open.app };
  return null;
}

const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`);

/** The nudge, in his own words when he has them: the help is picked by `seed` so it isn't the same every time. */
export function nudgeText(d: Drift, helps: string[], seed = 0, block?: string): string {
  const what = d.kind === "long" ? `${d.min} min on ${d.app}${block ? `, inside ${block}` : ""}.`
    : d.kind === "often" ? `${d.opens} opens in ${PHONE.oftenWindowMin} min${block ? `, inside ${block}` : ""}.`
    : `${hm(d.min)} on the phone today — past your ${hm(d.line)}.`;
  const h = helps.length ? helps[Math.abs(seed) % helps.length] : null;
  return h ? `${what} Your words: "${h}" — 10 min?` : `${what} Phone down for 10 min?`;
}

/** In focus mode (idea 9): any feed opened gets this at once — at most one per 5 minutes. */
export const FOCUS_GAP_MIN = 5;
export function focusText(app: string | undefined, block: string | null, leftMin: number): string {
  return `In focus${block ? `: ${block}` : ""} — ${leftMin} min left. ${app && app !== "phone" ? `Still want ${app}?` : "Still want the phone?"}`;
}
