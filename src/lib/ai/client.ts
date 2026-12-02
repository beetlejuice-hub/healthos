/**
 * The app's side of the AI: send a request to the Worker with your session, keep the latest usage
 * (calls today, cost) for Settings, and build the context the AI is told — on demand, at call time.
 */
import { stepLines, strainLines } from "./stepsforai";
import { measuresOf } from "../measures";
import { linksFor } from "../linkscache";
import { fitContext } from "./context";
import { CONTEXT_LIMIT_LONG } from "./limits";
import { vsNow } from "../vsnow";
import { foundLines } from "./found";
import { linkLines } from "../connect";
import { AI_ERRORS, MONTHLY_USD, READ_ROUNDS, isLooks, type AiError } from "./tasks";
import { droppedWords, withRetry } from "./retry";
import { pickLead } from "./lead";
import { runChatTool } from "./chattools";
import { gridLines, todayLines, trainingLines } from "./sections";
import { weekAiLines } from "../weekreport";
import { readiness } from "../readiness";
import { heartSigns, nightCheck, nightCheckLines } from "../nightcheck";
import { kgByDay, vo2Trend, type Vo2Trend } from "../vo2";
import { dayScore, dayScoreLines } from "../dayscore";
import { nights } from "../sleep";
import { mainLifts, muscleStrength, sessions, thisWeek } from "../liftstrength";
import type { LoggedSet } from "../training";
import type { EntryOf } from "../types";

import { useSyncExternalStore } from "react";
import { supabase } from "../supabase";
import { getState, type State } from "../store";
import { dailyFacts } from "../insights";
import { notice } from "../findings";
import { scout } from "../scout";
import { bodyDays, weightTrend } from "../tdee";
import { addDays, atMinute, localDay } from "../time";
import { nightsForAi } from "./nights";
import { bandNow, type BandData } from "../band-client";
import { labNow } from "./lab";
import { withBand, withHealth, withImports } from "../daysband";
import { healthNow } from "../health-client";
import { buildContext, onTodayLines, timeline, totalsLine } from "./context";
import { dayWindow, dayWord } from "./nightread";
import { plateLines } from "../foodscore";
import { workoutLines } from "../workoutread";
import { cardioLine, cardioSpans, cardioWeekLines, maxHrOf, zoneLine } from "../cardio";
import type { AiAnswer, AiRequest, ChatTurn, Task, UsageDoc } from "./tasks";
import { currentKg } from "../body";

/** `gemini`: which Gemini keys the server has (3 Nov: the light jobs on Gemini's free tier first, then his credits). */
export type AiStatus = { on: boolean | null; usage: UsageDoc | null; cap: number; budget: number; busy: number; gemini: { free: boolean; paid: boolean } };
let status: AiStatus = { on: null, usage: null, cap: 50, budget: MONTHLY_USD, busy: 0, gemini: { free: false, paid: false } };
const subs = new Set<() => void>();
/** The status now, outside React (the background jobs: PLAN 192 checks the month's spend before researching). */
export const aiStatusNow = () => status;
const set = (p: Partial<AiStatus>) => { status = { ...status, ...p }; subs.forEach((f) => f()); };
export const useAiStatus = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => status);

const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return "Europe/Budapest"; } };
async function auth(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  return data.session ? { authorization: `Bearer ${data.session.access_token}` } : {};
}

export async function refreshAiStatus() {
  try {
    const r = await fetch(`/api/ai/usage?tz=${encodeURIComponent(tz())}`, { headers: await auth() });
    if (!r.ok) return set({ on: false });
    const b = (await r.json()) as { usage: UsageDoc; cap: number; budget?: number; on: boolean; gemini?: AiStatus["gemini"] };
    set({ on: b.on, usage: b.usage, cap: b.cap, budget: b.budget ?? MONTHLY_USD, gemini: b.gemini ?? { free: false, paid: false } });
  } catch { set({ on: false }); }
}

/**
 * The app is about to ask (a box focused, a photo being picked): tells the server so his Mac listens closely for a few
 * minutes and picks the ask up at once instead of on its next look (owner, 2 Dec: "make ai answers insntant"). Once a
 * minute at most.
 */
let warmAt = 0;
export function warmAi(now = Date.now()) {
  if (now - warmAt < 60_000 || !status.on) return;
  warmAt = now;
  void auth().then((h) => fetch("/api/ai/warm", { method: "POST", headers: h })).catch(() => undefined);
}

/** `webFailed`: the web searches that failed, by code ("unavailable"…) — the answer came from the data alone. */
export type AiResult<T> = { ok: true; answer: T; costUsd: number; webFailed?: string[] } | { ok: false; error: string; message: string };
/** The app's own failures, worded like the server's: plain words, then the code. */
const failed = (error: AiError, detail?: string) => ({ ok: false as const, error, message: `${AI_ERRORS[error]} (${error}${detail ? ` ${detail}` : ""})` });

/** A call that hasn't answered in 5 minutes is given up (and a read tried again): one that hung held up the ones behind it. */
export const AI_TIMEOUT_MS = 5 * 60_000;

/** On screen and online: a dropped call is sent again only then (lib/ai/retry). */
const usable = () => (typeof document === "undefined" || document.visibilityState === "visible") && (typeof navigator === "undefined" || navigator.onLine !== false);
const offScreen = () => typeof document !== "undefined" && document.visibilityState === "hidden";

export async function askAi<T extends Task>(req: Extract<AiRequest, { task: T }>): Promise<AiResult<AiAnswer<T>>> {
  set({ busy: status.busy + 1 });
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), AI_TIMEOUT_MS);
  try {
    // a connection that drops (the app sent to the background, a network blip) is tried again — PLAN 202
    // the body read inside the try too: a connection cut while the answer is coming is a drop like any other
    const sent = await withRetry(async () => {
      const r = await fetch(`/api/ai?tz=${encodeURIComponent(tz())}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(await auth()) },
        body: JSON.stringify({ ...req, models: getState().ai.models }),
        signal: stop.signal,
      });
      return { r, text: await r.text() };
    }, { aborted: () => stop.signal.aborted, usable, hidden: offScreen, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: Date.now });
    if (!sent.ok) {
      if (sent.dropped.aborted) return failed("timeout");
      return failed(typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "no-server", droppedWords(sent.dropped));
    }
    const { r, text } = sent.value;
    const b = ((): unknown => { try { return JSON.parse(text); } catch { return {}; } })() as { answer?: AiAnswer<T>; usage?: UsageDoc; costUsd?: number; error?: string; message?: string; webFailed?: string[] };
    if (b.usage) set({ usage: b.usage });
    if (r.status === 503 && b.error === "no-key") set({ on: false });
    // no words from the server: it crashed (500, Cloudflare's own page), or Cloudflare couldn't get to it (502–504)
    if (!r.ok || !b.answer) return b.message || b.error ? { ok: false, error: b.error ?? String(r.status), message: b.message ?? b.error! } : failed(r.status > 500 ? "no-server" : "server-error", String(r.status));
    set({ on: true });
    return { ok: true, answer: b.answer, costUsd: b.costUsd ?? 0, ...(b.webFailed?.length ? { webFailed: b.webFailed } : {}) };
  } catch {
    if (stop.signal.aborted) return failed("timeout");
    return failed(typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "no-server");
  } finally {
    clearTimeout(timer);
    set({ busy: Math.max(0, status.busy - 1) });
  }
}

/**
 * A read with its look-ups (PLAN 160; owner, 21 Oct: "do 2, 1, 3, 4" — 1: the reads compute): the AI may ask for the app's
 * own numbers (compare, series, nights…); they're worked out here from your data and sent back, at most READ_ROUNDS
 * times, then it must answer. `looked`: what it looked up, shown with the read.
 */
export async function askRead<T extends "digest" | "night" | "dive" | "research">(req: Extract<AiRequest, { task: T }>): Promise<AiResult<AiAnswer<T> & { looked?: string[] }>> {
  let turn: ChatTurn[] = [];
  const looked: string[] = [];
  // a web search that failed is said with the read: "web:unavailable" (owner, 27 Oct: "if ai cant access the internet… i should know")
  const web = (r: AiResult<unknown>) => { if (r.ok) for (const f of r.webFailed ?? []) if (!looked.includes(`web:${f}`)) looked.push(`web:${f}`); };
  for (let round = 0; ; round++) {
    const r = await askAi<T>({ ...req, ...(turn.length ? { turn } : {}), ...(round >= READ_ROUNDS ? { final: true } : {}) } as Extract<AiRequest, { task: T }>);
    if (!r.ok) return r;
    web(r);
    const a: unknown = r.answer;
    if (!isLooks(a)) return { ...r, answer: { ...r.answer, ...(looked.length ? { looked } : {}) } };
    if (round >= READ_ROUNDS) return { ok: false, error: "bad-answer", message: "The read kept looking things up — try again." };
    const data = { state: getState(), band: bandNow(), now: Date.now() };
    const results = a.calls.map((c) => {
      const out = runChatTool(c, data);
      looked.push(c.name);
      return { type: "tool_result", tool_use_id: c.id, content: out.text, ...(out.error ? { is_error: true } : {}) };
    });
    // every result in one message, after the AI's turns exactly as they came
    turn = [...turn, ...a.turn, { role: "user", content: results }];
  }
}

/** This morning's readiness as Today shows it (the band's nights, this morning's rating, your sets). */
export function readinessNow(state: State, band: BandData, now: number) {
  const today = localDay(now), sets = state.entries.filter((e): e is EntryOf<"set"> => e.kind === "set") as LoggedSet[];
  const rating = (state.entries.find((e) => e.kind === "sleep" && localDay(e.at) === today && e.rating != null) as { rating?: number } | undefined)?.rating;
  return readiness(today, nights(band.sleep, band.hr, band.rhr, band.hrv), rating, sets, now, { hrv: band.hrv, rhr: band.rhr });
}

/** The band's two for the morning read's angle (PLAN 52): last night's check as readiness shows it, and the VO2 max trend. */
export function bandForRead(state: State = getState(), now = Date.now()): { night: string | null; vo2: Vo2Trend | null } {
  const band = bandNow(), today = localDay(now);
  if (!band) return { night: null, vo2: null };
  const ready = readinessNow(state, band, now);
  return { night: ready ? nightCheck(today, band, heartSigns(ready)).line : null, vo2: vo2Trend(band.vo2, today, kgByDay(state.entries)) };
}

/** The text the AI is told about you right now (also shown in Settings → AI → What the AI sees). */
/** Today's lead for the morning read (PLAN 176): the strongest tested link in the last 90 days not featured in 3 weeks. */
export function leadNow(state: State = getState(), now = Date.now()) {
  const today = localDay(now), days = withHealth(withBand(dailyFacts(state.entries, state.workouts, state.settings, addDays(today, -90), addDays(today, -1)), bandNow(), today), healthNow());
  return pickLead(scout(days, state.supplements, (id) => !!state.scout[id]?.dismissed), state.ai.leads, today);
}

/** Connecting the dots now (PLAN 206, lib/connect): the app's links over 120 days, in words, surest first. */
export function linksNow(state: State = getState(), now = Date.now(), n = 10): string[] {
  try {
    const { things, links } = linksFor(state.entries, state.workouts, state.settings, bandNow(), state.imports, localDay(now));
    return linkLines(links, things, n);
  } catch { return []; }
}

export function contextNow(state: State = getState(), now = Date.now(), { slim = false, todaySoFar = true } = {}): string {
  // the chat sees what Today shows from the AI: it isn't posted in the chat any more (owner, 16 Oct)
  const onToday = slim ? onTodayLines(state.ai, now) : [];
  const today = localDay(now), from = addDays(today, -90), to = addDays(today, -1);
  const days = withImports(withHealth(withBand(dailyFacts(state.entries, state.workouts, state.settings, from, to), bandNow(), today), healthNow()), state.imports);
  const report = notice(state.entries, state.goals, now, currentKg(state.entries, state.settings.bodyKg, now), { workouts: state.workouts, supplements: state.supplements, settings: state.settings });
  const patterns = scout(days, state.supplements, (id) => !!state.scout[id]?.dismissed);
  const t = weightTrend(bodyDays(state.entries, addDays(today, -27), today));
  // the band's nights, when the band has sent some (PLAN 88): the AI used to see the ratings but not one night
  const band = bandNow(), nightsSeen = band && !slim ? nightsForAi({ ...state, halfLifeMin: state.settings.halfLifeMin }, band, now) : [];
  // this morning's readiness, training, and what the grids found (owner, 15 Oct: "make sure app sees all data, organized")
  const sets = state.entries.filter((e): e is EntryOf<"set"> => e.kind === "set") as LoggedSet[];
  const ready = band ? readinessNow(state, band, now) : null;
  const ss = sessions(state.workouts, sets);
  // connecting the dots (PLAN 206): 120 days, every pair — so a read can tie a note or a study to what his days show
  const links = linksNow(state, now, slim ? 5 : 10);
  // what Today and Insights show from the app's own maths (PLAN 214): body watch, you vs everyone, pairs, experiments
  const vs = vsNow({ band, entries: state.entries, days, age: state.settings.age, sex: state.settings.sex, bodyKg: state.settings.bodyKg, today, now });
  const found = foundLines({ band, entries: state.entries, days, experiments: state.ai.experiments, vs, today });
  // steps a measure took, what moved around them, HRV against its band and this week's load (PLAN 229)
  found.push(...stepLines(measuresOf(state.entries, state.workouts, state.settings, band, now), days, state.supplements, today), ...strainLines(band, state.workouts, today, now));
  return buildContext({ state, now, days, findings: report.found, patterns, weight: t ? { kg: t.nowKg, perWeek: t.perDay * 7 } : null, nights: nightsSeen, lab: labNow(state, band, now), links, found,
    // last night's skin temperature, breathing and blood oxygen against your usual, and the night check's line (PLAN 52)
    today: [...todayLines(ready), ...(band && ready ? nightCheckLines(nightCheck(today, band, heartSigns(ready))) : []),
      // yesterday's food as a whole day, out of 100 (lib/dayscore)
      ...((ys) => (ys ? dayScoreLines(ys, "Food score yesterday (out of 100)") : []))(dayScore(state.entries, state.foods, state.goals, state.settings.bedMinute, addDays(today, -1)))], training: [...trainingLines(ss, mainLifts(sets), thisWeek(ss, now), 6, muscleStrength(sets, now)),
      // cardio (PLAN 130): this week's minutes against the weeks before, the last sessions with the band's heart rate
      ...cardioWeekLines(cardioSpans(state.workouts, now), band?.hr ?? [], currentKg(state.entries, 0, now) || null, now, 4, 3, maxHrOf(state.settings)?.bpm),
      // cardio fitness from the band, and which way it's going — split from the kilos while you lose weight (PLAN 52)
      ...[vo2Trend(band?.vo2, today, kgByDay(state.entries))?.line].filter((l): l is string => !!l),
      // last week as the weekly report shows it (owner, 28 Oct: "a weekly overview of strength and cardio and gym performance")
      ...weekAiLines({ sets, workouts: state.workouts, templates: state.templates, hr: band?.hr ?? [], rhr: band?.rhr ?? {}, vo2: band?.vo2, maxHr: maxHrOf(state.settings)?.bpm ?? null }, now)], grids: gridLines(state.ai.inbox ?? []), slim, onToday,
    // today from midnight; before 04:00 it was still last night's evening, and says so (#107)
    // the app's own totals first: the AI never adds up the lines itself (PLAN 149)
    ...(todaySoFar ? { todaySoFar: [totalsLine(state.entries, dayWindow(today)[0], now + 1, state.goals), ...timeline(state, atMinute(today, 0), now + 1, (at) => (at < dayWindow(today)[0] ? " (last night, after midnight)" : ""))].filter((l): l is string => !!l) } : {}) });
}

/** The deep dive's context: the overview and what's been dived into, fitted to what the Worker takes (17 Nov). */
export const diveContext = (brief: string[]) => fitContext(`${contextNow()}\n${brief.join("\n")}`, CONTEXT_LIMIT_LONG - 2000);

/** The chat's context (PLAN 67 phase 3): the overview only — the AI asks the app's tools for nights, days and the rest. */
export const chatContext = (state: State = getState(), now = Date.now()) => contextNow(state, now, { slim: true });

/** The nightly read-back's context: everything above, plus that day in order with your notes. */
export function nightContext(day: string, state: State = getState(), now = Date.now()): string {
  // the day runs to 04:00: a beer at 00:40 is that evening's; the header says whether it's today, past midnight or
  // yesterday (read back the next morning) — it used to say "Today" for yesterday (#107)
  const [from, to] = dayWindow(day), w = dayWord(day, now);
  // the day's totals as the app counts them, first (PLAN 149: the AI added up the food lines and missed a protein coffee)
  // …everything logged for the day, as Today counts it: a snack logged ahead for 22:00 is in it (28 Oct)
  const tot = totalsLine(state.entries, from, to, state.goals);
  const tl = [...(tot ? [tot] : []), ...timeline(state, from, to, (at) => (localDay(at) !== day ? " (after midnight)" : "") + (at > now ? " (logged ahead)" : ""))];
  // the day's plates with their food scores (PLAN 139): what fit the goal best, and the one swap that would help most
  const plates = plateLines(state.entries, state.foods, day, [from, to], state.settings.bedMinute);
  // …and the day as a whole, out of 100 (lib/dayscore) — so far, when it isn't over
  const ds = dayScore(state.entries, state.foods, state.goals, state.settings.bedMinute, day);
  if (ds) plates.unshift(...dayScoreLines(ds, `The whole day${localDay(now) === day ? ", so far" : ""}`));
  // a workout that day: each lift against the last time, so the read-back can coach it — no call of its own (PLAN 129)
  // …with its heart-rate zones from the band (PLAN 52; owner, 21 Oct: "3 per workout")
  const zhr = bandNow()?.hr ?? [], zmax = maxHrOf(state.settings)?.bpm;
  const lifts = workoutLines(state.workouts ?? [], state.entries.filter((e): e is EntryOf<"set"> => e.kind === "set"), [from, Math.min(to, now + 1)], (a, z) => zoneLine(zhr, a, z, zmax));
  // …and the day's cardio with the band's heart rate, and the week's minutes so far (PLAN 130)
  const spans = cardioSpans(state.workouts ?? [], now), kg = currentKg(state.entries, 0, now) || null, hr = bandNow()?.hr ?? [];
  const today = spans.filter((s) => !s.running && s.start >= from && s.start < Math.min(to, now + 1));
  if (today.length) lifts.push(...today.map((s) => `Cardio: ${cardioLine(s, spans, hr, kg, maxHrOf(state.settings)?.bpm)}`), cardioWeekLines(spans, hr, kg, today[today.length - 1].end, 4, 0)[0]);
  // the overview gives way before the day does (lib/ai/context fitContext; the Worker's limit is CONTEXT_LIMIT_LONG)
  return fitContext(`${contextNow(state, now, { todaySoFar: false })}\n## The day being read back: ${w.label} (${w.when}), as it happened — it runs to 04:00 the next morning\n${tl.length ? tl.map((l) => `- ${l}`).join("\n") : "- nothing logged"}${plates.length ? `\n## Plates that day, with the app's food score (0–100: goal 45 — protein per 100 kcal; quality 35 — Nutri-Score; timing 20 — hours before bed)\n${plates.map((l) => `- ${l}`).join("\n")}` : ""}${lifts.length ? `\n## The workout that day (each lift against the last time it was done; working sets only)\n${lifts.map((l) => (l.startsWith("- ") ? `  ${l}` : `- ${l}`)).join("\n")}` : ""}`, CONTEXT_LIMIT_LONG - 2000);
}

/** Downscale a photo to ≤1024 px JPEG before sending: cheaper, faster, and plenty to see a plate. */
export async function shrinkImage(file: File, max = 1024): Promise<{ mediaType: "image/jpeg"; data: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return { mediaType: "image/jpeg", data: c.toDataURL("image/jpeg", 0.8).split(",")[1] };
  } finally { URL.revokeObjectURL(url); }
}
