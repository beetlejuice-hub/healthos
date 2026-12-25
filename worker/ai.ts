/**
 * POST /api/ai       { task, …, models?: { everyday, research }, tz? } → { answer, usage, costUsd }
 * GET  /api/ai/usage → { usage, cap, on }
 *
 * The only place the Anthropic key is used. It's a Cloudflare secret (`ANTHROPIC_API_KEY`), never
 * in the app. Every call must carry a signed-in HealthOS session (checked with Supabase), counts
 * against a hard daily cap (default 50), and its cost is written to the account's "ai_usage" doc —
 * through Supabase with the user's own token, so row-level security applies like everywhere else.
 */

import { callGemini, forGemini, geminiOrder, geminiUsd, GeminiMiss, type GeminiEnv } from "./gemini";
import Anthropic from "@anthropic-ai/sdk";
import { CONTEXT_LIMIT, CONTEXT_LIMIT_LONG } from "../src/lib/ai/limits";
import {
  AI_ERRORS, type AiError, type Usage, DAILY_CAP, MODELS, MONTHLY_USD, RECENT_CALLS, SCHEMAS, logOf, SYSTEM, TIER, checkChat, modelFor, checkDescribe, checkDigest, checkNight, checkQuestions, checkReview, checkSupplement, costUsd, jsonFrom, DESCRIBE_SHAPE, CHAT_TOOLS, CHAT_ROUNDS, READ_ROUNDS, READ_TOOLS, checkReadCalls, checkDive, checkResearch, checkVerdict, checkSay, type ChatTurn,
  type AiRequest, type DigestAnswer, type DiveAnswer, type VerdictAnswer, type ModelChoice, type NightAnswer, type SupplementAnswer, type Task, type UsageDoc,
} from "../src/lib/ai/tasks";
import { checkFoundLinks, checkReadLinks, checkSupplementLinks } from "./links";
import { ledgerAsOf, mineIn, type Ledger } from "./ledger";
import { unpinned } from "../src/lib/ai/pin";
import { BRIDGE, bridgeAnswer, bridgedRound, bridgeJob, readText } from "../src/lib/ai/bridge";

type Hubs = { idFromName: (n: string) => unknown; get: (id: unknown) => { fetch: (r: Request) => Promise<Response> } };
export type AiEnv = GeminiEnv & { ANTHROPIC_API_KEY?: string; SUPABASE_URL?: string; SUPABASE_KEY?: string; AI_DAILY_CAP?: string; AI_MONTHLY_USD?: string;
  /** Who may use the AI: account ids or emails, comma-separated. Unset: every signed-in account (bounded by AI_TOTAL_USD). */
  AI_ALLOW?: string;
  /** Every account's AI spend together, a month, before it stops for everyone until the 1st (default: twice AI_MONTHLY_USD). */
  AI_TOTAL_USD?: string;
  /** The BandHub namespace: the "_ai" hub keeps the server's ledger (worker/ledger). Without it (tests), the doc alone. */
  BAND?: Hubs };
/** The server's ledger, read or added to (null when there's no hub or it can't be reached: the doc still counts). */
async function ledger(env: AiEnv, day: string, add?: { user: string; usd: number; call: boolean }): Promise<Ledger | null> {
  if (!env.BAND) return null;
  try {
    const hub = env.BAND.get(env.BAND.idFromName("_ai"));
    const r = add ? await hub.fetch(new Request("https://band/ai-add", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ day, ...add }) }))
      : await hub.fetch(new Request(`https://band/ai-ledger?day=${day}`));
    return r.ok ? ledgerAsOf((await r.json()) as Ledger, day) : null;
  } catch { return null; }
}
type Deps = { fetch: typeof fetch; now: () => number };

const SB_URL = "https://ubfvaewfdbmecowoeuni.supabase.co";
const SB_KEY = "sb_publishable_yN86P7x08XORkRDCtr7sbw_If6orfsW";
/** Chat tools sent without strict: the API allows 24 optional fields across a request's strict schemas (and 16 unions). */
const LOOSE = new Set(["propose"]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** "2026-10-01" in the user's time zone, so the cap resets at their midnight. */
const dayIn = (ms: number, tz: string) => { try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms); } catch { return new Date(ms).toISOString().slice(0, 10); } };

export async function whoIs(req: Request, env: AiEnv, deps: Deps): Promise<{ id: string; token: string; email?: string } | null> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const r = await deps.fetch(`${env.SUPABASE_URL ?? SB_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_KEY ?? SB_KEY, authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = (await r.json()) as { id?: string; email?: string };
  return u.id ? { id: u.id, token, ...(u.email ? { email: u.email.toLowerCase() } : {}) } : null;
}

const EMPTY = (day: string): UsageDoc => ({ day, calls: 0, dayUsd: 0, month: day.slice(0, 7), monthUsd: 0, byModel: {} });

async function readDoc(user: { token: string }, env: AiEnv, deps: Deps): Promise<UsageDoc | null> {
  const r = await deps.fetch(`${env.SUPABASE_URL ?? SB_URL}/rest/v1/docs?key=eq.ai_usage&select=value`, { headers: { apikey: env.SUPABASE_KEY ?? SB_KEY, authorization: `Bearer ${user.token}` } });
  const rows = r.ok ? ((await r.json()) as { value: UsageDoc }[]) : [];
  return rows[0]?.value ?? null;
}
// A new day resets the count; a new month resets the month's total.
const asOf = (u: UsageDoc | null, day: string): UsageDoc => !u ? EMPTY(day)
  : { ...u, ...(u.day !== day ? { day, calls: 0, dayUsd: 0 } : {}), ...(u.month !== day.slice(0, 7) ? { month: day.slice(0, 7), monthUsd: 0, byModel: {}, byTask: {} } : {}) };
/** A call's cost added to its job's total for the month (PLAN 195). */
const byTask = (u: UsageDoc, task: Task, usd: number) => ({ ...(u.byTask ?? {}), [task]: (u.byTask?.[task] ?? 0) + usd });
const readUsage = async (user: { token: string }, env: AiEnv, deps: Deps, day: string) => asOf(await readDoc(user, env, deps), day);

async function writeUsage(user: { id: string; token: string }, env: AiEnv, deps: Deps, value: UsageDoc, onlyNew = false) {
  return deps.fetch(`${env.SUPABASE_URL ?? SB_URL}/rest/v1/docs?on_conflict=user_id,key`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_KEY ?? SB_KEY, authorization: `Bearer ${user.token}`, "content-type": "application/json", prefer: `resolution=${onlyNew ? "ignore" : "merge"}-duplicates,return=representation` },
    body: JSON.stringify([{ user_id: user.id, key: "ai_usage", value }]),
  });
}

/**
 * Add a call's spend to the total. Read just before writing, and written only if no other call wrote since (its `rev`
 * the same) — else read again. Owner, 27 Oct: "App says we spent 11 bucks, in reality we spent 18": each call read the
 * total when it started and wrote that plus its own cost when it ended, so a deep dive that searched for minutes wrote
 * over every read and chat that finished meanwhile.
 */
async function addSpend(user: { id: string; token: string }, env: AiEnv, deps: Deps, day: string, f: (u: UsageDoc) => UsageDoc): Promise<UsageDoc> {
  let next = EMPTY(day);
  for (let i = 0; i < 5; i++) {
    const old = await readDoc(user, env, deps);
    next = { ...f(asOf(old, day)), rev: (old?.rev ?? 0) + 1 };
    const r = !old ? await writeUsage(user, env, deps, next, true)
      : await deps.fetch(`${env.SUPABASE_URL ?? SB_URL}/rest/v1/docs?user_id=eq.${user.id}&key=eq.ai_usage&value->>rev=${old.rev == null ? "is.null" : `eq.${old.rev}`}`, {
        method: "PATCH",
        headers: { apikey: env.SUPABASE_KEY ?? SB_KEY, authorization: `Bearer ${user.token}`, "content-type": "application/json", prefer: "return=representation" },
        body: JSON.stringify({ value: next }),
      });
    if (r.ok && ((await r.json().catch(() => [])) as unknown[]).length) return next;
  }
  await writeUsage(user, env, deps, next); // lost five times in a row: kept rather than lost
  return next;
}

/**
 * A read's or a chat message's tool rounds sent back (PLAN 160): at most `rounds` of them, each up to 3 paused web-search
 * turns, its answer and the app's results. The web search results ride in them whole (each page's encrypted text, often
 * tens of kB a page), so a read that searched and then looked something up could pass the 400 kB this was until 22 Oct —
 * refused before anything was spent, and the read never came. The deep dive searches up to 10 times.
 */
export const TURN_MAX_BYTES = 12_000_000;
const badTurn = (t: unknown, rounds: number) => t != null && (!Array.isArray(t) || t.length > rounds * 5 || JSON.stringify(t).length > TURN_MAX_BYTES);

/** Refuse oversized or malformed requests before anything is spent. */
function validate(b: AiRequest): string | null {
  const long = (s: unknown, n: number) => typeof s === "string" && s.length > n;
  switch (b.task) {
    case "describe": return !b.text && !b.image ? "say or show what it is" : long(b.text, 2000) ? "text too long" : b.image && (long(b.image.data, 2_000_000) || !/^image\/(jpeg|png|webp)$/.test(b.image.mediaType)) ? "image too big or wrong type" : null;
    case "supplement": return !b.name || long(b.name, 100) || long(b.context, CONTEXT_LIMIT) ? "bad supplement request" : null;
    case "chat": return !Array.isArray(b.messages) || !b.messages.length || b.messages.length > 40 || b.messages.some((m) => long(m.text, 4000)) || long(b.context, CONTEXT_LIMIT)
      || badTurn(b.turn, CHAT_ROUNDS) ? "bad chat request" : null;
    case "questions": return long(b.context, CONTEXT_LIMIT) ? "context too long" : null;
    case "digest": return long(b.context, CONTEXT_LIMIT) ? "context too long" : badTurn(b.turn, READ_ROUNDS) ? "bad look-ups" : null;
    case "night": return !/^\d{4}-\d{2}-\d{2}$/.test(String(b.day)) ? "bad day" : long(b.context, CONTEXT_LIMIT_LONG) ? "context too long" : badTurn(b.turn, READ_ROUNDS) ? "bad look-ups" : null;
    case "review": return !["week", "month"].includes(b.kind) || ![b.from, b.to].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d))) ? "bad review" : long(b.context, CONTEXT_LIMIT_LONG) ? "context too long" : null;
    case "dive": return long(b.context, CONTEXT_LIMIT_LONG) ? "context too long" : badTurn(b.turn, READ_ROUNDS) ? "bad look-ups" : null;
    case "verdict": return long(b.context, CONTEXT_LIMIT) ? "context too long" : null;
    case "research": return long(b.context, 24000) ? "context too long" : badTurn(b.turn, READ_ROUNDS) ? "bad look-ups" : null;
    case "say": return typeof b.text !== "string" || !b.text.trim() ? "say something" : long(b.text, 600) ? "text too long" : null;
    default: return "unknown task";
  }
}

function messagesFor(b: AiRequest, today: string): Anthropic.Beta.BetaMessageParam[] {
  switch (b.task) {
    case "describe": return [{ role: "user", content: [
      ...(b.image ? [{ type: "image" as const, source: { type: "base64" as const, media_type: b.image.mediaType, data: b.image.data } }] : []),
      { type: "text" as const, text: b.lookup && b.text && !b.image
        ? `Look up: ${b.text}\nThe food lists didn't have it. If it's a shop product (Lidl, Kaufland bakery, a brand), search for its label values; if it's a dish and you aren't sure, search a Romanian or Hungarian recipe or nutrition table. Give it its usual portion.\nAnswer with ONLY a JSON object, no prose, in this shape: ${DESCRIBE_SHAPE}`
        : b.text ? `What I had: ${b.text}` : "What's in this photo? Log it." },
    ] }];
    case "supplement": return [{ role: "user", content: readText(b, today) }];
    // this message's tool rounds go after it exactly as they came (PLAN 67)
    case "chat": return [...b.messages.map((m) => ({ role: m.role, content: m.text })), ...((b.turn ?? []) as Anthropic.Beta.BetaMessageParam[])];
    case "questions": return [{ role: "user", content: readText(b, today) }];
    // the data block is cached: a read's look-up rounds send it again, byte for byte, at ~10% (PLAN 160)
    case "digest": return [{ role: "user", content: [{ type: "text", text: readText(b, today), cache_control: { type: "ephemeral" } }] }, ...((b.turn ?? []) as Anthropic.Beta.BetaMessageParam[])];
    case "night": return [{ role: "user", content: [{ type: "text", text: readText(b, today), cache_control: { type: "ephemeral" } }] }, ...((b.turn ?? []) as Anthropic.Beta.BetaMessageParam[])];
    case "review": return [{ role: "user", content: readText(b, today) }];
    case "verdict": return [{ role: "user", content: readText(b, today) }];
    case "say": return [{ role: "user", content: `What I said: ${b.text}` }];
    // PLAN 210: research looks up their days too (the reads' look-ups), its rounds after it as they came
    case "research": return [{ role: "user", content: [{ type: "text", text: readText(b, today), cache_control: { type: "ephemeral" } }] }, ...((b.turn ?? []) as Anthropic.Beta.BetaMessageParam[])];
    case "dive": return [{ role: "user", content: [{ type: "text", text: readText(b, today), cache_control: { type: "ephemeral" } }] }, ...((b.turn ?? []) as Anthropic.Beta.BetaMessageParam[])];
  }
}

// Joined as they are: a cited search answer arrives as several text blocks, split anywhere — even inside a JSON string.
const textOf = (content: Anthropic.Beta.BetaContentBlock[]) => content.filter((c): c is Anthropic.Beta.BetaTextBlock => c.type === "text").map((c) => c.text).join("");

/** A web search that failed (not one that hit its own cap): "unavailable", "too_many_requests"… */
const searchFails = (content: Anthropic.Beta.BetaContentBlock[]) => content.flatMap((c) => {
  const r = c as { type: string; content?: { type?: string; error_code?: string } };
  return r.type === "web_search_tool_result" && r.content?.type === "web_search_tool_result_error" && r.content.error_code !== "max_uses_exceeded" ? [r.content.error_code ?? "error"] : [];
});

/** What a call has spent so far, kept as each response comes, so a call that fails after the AI answered is still paid for. */
type Totals = { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number; server_tool_use: { web_search_requests: number } };
export type Spent = { usd: number; usage: Totals; webFailed: string[]; /** The total once this call's cost is added. */ next?: UsageDoc };
export const nothingSpent = (): Spent => ({ usd: 0, usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, server_tool_use: { web_search_requests: 0 } }, webFailed: [] });

export async function callModel(b: AiRequest, choice: ModelChoice, apiKey: string, deps: Deps, today: string, spent: Spent = nothingSpent()) {
  const task: Task = b.task, m = MODELS[choice];
  // A typed name the food lists didn't know may be looked up on the web (two searches at most); search and
  // structured output don't mix, so that answer is parsed from text like the research tasks'.
  const lookup = b.task === "describe" && !!b.lookup && !!b.text && !b.image, chat = b.task === "chat";
  // the evening read searches too (PLAN 157: its study and its thing to try need real sources)
  const web = task === "supplement" || task === "digest" || task === "night" || task === "dive" || task === "verdict" || task === "research" || lookup || chat;
  const schema = web ? undefined : (SCHEMAS as Record<string, unknown>)[task];
  const client = new Anthropic({ apiKey, fetch: deps.fetch, maxRetries: 1 });
  const effort = TIER[task] === "research" ? "medium" : "low";
  const system: Anthropic.Beta.BetaTextBlockParam[] = [{ type: "text", text: SYSTEM[task], cache_control: { type: "ephemeral" } }];
  // The data block is large and the same across a chat's messages: cached, so a reply costs ~10% for it.
  if (b.task === "chat") system.push({ type: "text", text: `Context — the user's data right now:\n${b.context}`, cache_control: { type: "ephemeral" } });
  let messages = messagesFor(b, today);
  const usage = spent.usage;
  let res: Anthropic.Beta.BetaMessage | null = null;
  // The chat's own tools (the app runs them) and web search for outside facts; the last round may not call any.
  // the reads may ask the app for exact numbers too (PLAN 160): its read-only look-ups, beside web search
  const read = b.task === "digest" || b.task === "night" || b.task === "dive" || b.task === "research", final = (chat || read) && !!(b as { final?: boolean }).final;
  // strict: the API holds every argument to its schema — but it allows 24 optional fields across a request's strict
  // schemas, and propose has 28 (28 Oct: "Schemas contains too many optional parameters (28)" turned every chat message
  // down). propose goes non-strict: the app checks each one itself before it becomes a card (lib/ai/propose).
  const tools = chat ? [...CHAT_TOOLS.map((t) => ({ ...t, strict: !LOOSE.has(t.name) })), { type: m.web, name: "web_search" as const, max_uses: 2 }]
    : read ? [...READ_TOOLS.map((t) => ({ ...t, strict: true })), { type: m.web, name: "web_search" as const, max_uses: b.task === "dive" ? 5 : 2 }]
    : web ? [{ type: m.web, name: "web_search" as const, max_uses: lookup ? 1 : task === "verdict" || task === "research" ? 2 : 3 }] : null;
  // A search that comes back "unavailable" (Anthropic: "an internal error occurred") is tried again once, the whole
  // request, with the search called directly instead of from dynamic filtering's code — a different path to the same
  // search (owner, 28 Oct: "Ai says web search is down..why?"). Failing again, it's said with the answer as before.
  const direct = tools?.map((t) => ("type" in t && t.type === m.web ? { ...t, allowed_callers: ["direct"] } : t)) ?? null;
  const start = messages;
  let paused: ChatTurn[] = [], fails: string[] = [];
  let first: { res: Anthropic.Beta.BetaMessage | null; paused: ChatTurn[]; fails: string[]; messages: typeof messages } | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const useTools = attempt ? direct : tools;
    if (attempt) first = { res, paused, fails, messages };
    paused = []; fails = []; messages = start;
    try {
    // A web-search turn can pause; continue it (at most 3 times) by sending the partial answer back.
    for (let turn = 0; turn < 4; turn++) {
      res = await client.beta.messages.create({
        model: m.id,
        max_tokens: web ? 16000 : 4000,
        system,
        messages,
        ...(m.thinking ? { thinking: { type: "adaptive" as const } } : {}),
        output_config: { ...(m.thinking ? { effort } : {}), ...(schema ? { format: { type: "json_schema" as const, schema: schema as Record<string, unknown> } } : {}) },
        ...(useTools ? { tools: useTools } : {}),
        ...(final ? { tool_choice: { type: "none" as const } } : {}),
        ...(choice !== "haiku" ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      } as Anthropic.Beta.MessageCreateParamsNonStreaming);
      // each response priced as it comes, at the rates of the model that answered (a fallback bills at its own — 27 Oct)
      spent.usd += costUsd(choice, res.usage as Usage);
      fails.push(...searchFails(res.content));
      usage.input_tokens += res.usage.input_tokens; usage.output_tokens += res.usage.output_tokens;
      usage.cache_read_input_tokens += res.usage.cache_read_input_tokens ?? 0; usage.cache_creation_input_tokens += res.usage.cache_creation_input_tokens ?? 0;
      usage.server_tool_use.web_search_requests += res.usage.server_tool_use?.web_search_requests ?? 0;
      if (res.stop_reason !== "pause_turn") break;
      messages = [...messages, { role: "assistant", content: res.content }];
      paused.push({ role: "assistant", content: res.content });
    }
    } catch (e) {
      // the retry itself turned down (say, a chat that searched the other way earlier): keep the first answer, as before
      if (!first) throw e;
      ({ res, paused, fails, messages } = first);
      break;
    }
    if (!tools || !fails.includes("unavailable")) break;
  }
  spent.webFailed.push(...fails);
  if (!res) throw new Error("no answer");
  if (res.stop_reason === "refusal") return { refused: true as const, usage };
  if (chat) {
    // tools to run: the calls, and every assistant message this call added, to be sent back as they were
    const calls = res.stop_reason === "tool_use" ? res.content.flatMap((c) => (c.type === "tool_use" ? [{ id: c.id, name: c.name, input: c.input as Record<string, unknown> }] : [])) : [];
    const answer = calls.length ? checkChat({ reply: "", remember: [], calls: calls as never, turn: [...paused, { role: "assistant", content: res.content }] }) : checkChat({ reply: textOf(res.content), remember: [] });
    return { refused: false as const, answer, usage };
  }
  if (read && res.stop_reason === "tool_use") {
    // look-ups to run in the app, and this call's turns to send back as they were
    const calls = res.content.flatMap((c) => (c.type === "tool_use" ? [{ id: c.id, name: c.name, input: c.input as Record<string, unknown> }] : []));
    const looks = checkReadCalls(calls, [...paused, { role: "assistant", content: res.content }]);
    if (looks.calls.length) return { refused: false as const, answer: looks, usage };
  }
  const text = textOf(res.content);
  const raw = schema ? JSON.parse(text) : jsonFrom(text);
  return { refused: false as const, answer: await finishAnswer(task, raw, deps.fetch), usage };
}

/** An answer checked: its shape (the task's check), then every link it cites, opened — a dead one or one about something
 *  else takes its item with it (PLAN 160). The API's answers and the Mac's (PLAN 237) both come through here. */
export async function finishAnswer(task: Task, raw: unknown, f: Deps["fetch"]): Promise<unknown> {
  const r = raw as never;
  const checked = task === "describe" ? checkDescribe(r) : task === "supplement" ? checkSupplement(r) : task === "chat" ? checkChat(r) : task === "questions" ? checkQuestions(r) : task === "night" ? checkNight(r) : task === "review" ? checkReview(r) : task === "dive" ? checkDive(r) : task === "verdict" ? checkVerdict(r) : task === "research" ? checkResearch(r) : task === "say" ? checkSay(r) : checkDigest(r);
  return task === "digest" || task === "night" ? await checkReadLinks(checked as DigestAnswer | NightAnswer, f)
    : task === "supplement" ? await checkSupplementLinks(checked as SupplementAnswer, f)
    : task === "dive" || task === "verdict" || task === "research" ? await checkFoundLinks(checked as DiveAnswer | VerdictAnswer, f) : checked;
}

/**
 * Pin the AI's numbers (PLAN 225): what it was given — the context, the app's look-up answers (the user turns of the
 * rounds), your messages — and the numbers in its answer that aren't among them. Studies and discoveries are left out:
 * their numbers come from the paper, not from you.
 */
export function pinOf(b: AiRequest, answer: unknown): string[] {
  const given: string[] = [];
  if ("context" in b && typeof b.context === "string") given.push(b.context);
  if (b.task === "chat") given.push(...b.messages.filter((m) => m.role === "user").map((m) => m.text));
  if ("turn" in b && Array.isArray(b.turn)) given.push(...(b.turn as { role: string; content: unknown }[]).filter((t) => t.role === "user").map((t) => JSON.stringify(t.content)));
  const a = answer as Partial<DigestAnswer & NightAnswer & { reply: string }>;
  const items = (a.items ?? []).filter((i) => i.type !== "study");
  const texts = [a.reply, a.summary, a.notes, a.vs, a.fun, a.workout?.summary, a.workout?.next, ...(a.workout?.better ?? []), ...(a.happened ?? []),
    ...(a.change ?? []).flatMap((c) => [c.what, c.why]), ...items.flatMap((i) => [i.title, i.text, i.tip])].filter((t): t is string => typeof t === "string" && !!t);
  return texts.length ? unpinned(texts, given) : [];
}

/** A failure as its code and plain words (AI_ERRORS), with any detail after: "… (ai-error 400: …)". */
const fail = (code: AiError, status: number, extra: object = {}, detail?: string) => json({ error: code, message: `${AI_ERRORS[code]} (${code}${detail ? ` ${detail}` : ""})`, ...extra }, status);

export async function handleAi(req: Request, env: AiEnv, deps: Deps = { fetch: (...a) => fetch(...a), now: Date.now }, ctx?: { waitUntil: (p: Promise<unknown>) => void }): Promise<Response> {
  const url = new URL(req.url);
  const user = await whoIs(req, env, deps);
  if (!user) return json({ error: "sign in first" }, 401);
  const allow = (env.AI_ALLOW ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (allow.length && !allow.includes(user.id.toLowerCase()) && !(user.email && allow.includes(user.email))) return fail("not-allowed", 403);
  const cap = Number(env.AI_DAILY_CAP) || DAILY_CAP;
  const tz = url.searchParams.get("tz") || "Europe/Budapest";
  const today = dayIn(deps.now(), tz);

  const budget = Number(env.AI_MONTHLY_USD) || MONTHLY_USD;
  if (req.method === "GET" && url.pathname === "/api/ai/usage") {
    const mac = await bridgeAlive(env, user.id);
    return json({ usage: await readUsage(user, env, deps, today), cap, budget, on: !!env.ANTHROPIC_API_KEY || mac, bridge: mac, gemini: { free: !!env.GEMINI_FREE_KEY, paid: !!env.GEMINI_API_KEY } });
  }
  // the app is about to ask (a box focused): the Mac listens closely for a few minutes (owner, 2 Dec: "make ai answers insntant")
  if (req.method === "POST" && url.pathname === "/api/ai/warm") {
    if (env.BAND) await hubOf(env, user.id).fetch(new Request("https://band/bridge-warm", { method: "POST", body: "{}" })).catch(() => undefined);
    return json({ ok: true });
  }
  if (req.method !== "POST" || url.pathname !== "/api/ai") return json({ error: "not found" }, 404);

  let body: AiRequest & { models?: { everyday?: ModelChoice; research?: ModelChoice } };
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const problem = validate(body);
  if (problem) return json({ error: problem }, 400);

  // PLAN 236: his Mac answers food logging and chat on his Claude plan while it's there; otherwise on as before
  const mac = await viaBridge(body, env, user.id, today, deps.now(), deps.fetch);
  if (mac) return json({ answer: mac, costUsd: 0, model: "plan", via: "bridge" });
  if (!env.ANTHROPIC_API_KEY) return fail("no-key", 503);

  // the account's own doc is what Settings shows, but it's a row the account can write: the cap, the budget and the
  // ceiling for every account together are checked against the server's ledger too (security review, 17 Nov)
  const [usage, led] = await Promise.all([readUsage(user, env, deps, today), ledger(env, today)]);
  const mine = led ? mineIn(led, user.id, today) : null;
  const seen = mine ? { ...usage, calls: Math.max(usage.calls, mine.calls), monthUsd: Math.max(usage.monthUsd, mine.usd) } : usage;
  const total = Number(env.AI_TOTAL_USD) || 2 * budget;
  if (led && led.total >= total) return fail("server-budget", 429, { usage }, `$${total}`);
  // a chat message's tool rounds count as the one call it is (priced and logged each)
  const more = (body.task === "chat" || body.task === "digest" || body.task === "night" || body.task === "dive") && !!body.turn?.length;
  if (seen.calls >= cap && !more) return fail("cap", 429, { usage }, String(cap));

  // yours for the task's tier; past the month's budget, the cheapest until the 1st
  const choice: ModelChoice = modelFor(body.task, body.models, seen.monthUsd, budget);

  // the light jobs on Gemini first — its free tier, then his credits — Claude only when neither answers (owner, 3 Nov)
  let paidMisses = 0;
  if (forGemini(body)) {
    for (const g of geminiOrder(env)) {
      try {
        const { answer, usage: u } = await callGemini(body, g, deps.fetch, today);
        const usd = geminiUsd(g.via, g.model, u) + paidMisses;
        const tokens = { input_tokens: u.in, output_tokens: u.out, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, server_tool_use: { web_search_requests: 0 } };
        const next = await addSpend(user, env, deps, today, (x) => ({ ...x, calls: x.calls + 1, dayUsd: x.dayUsd + usd, monthUsd: x.monthUsd + usd, byTask: byTask(x, body.task, usd),
          recent: [...(x.recent ?? []), logOf(deps.now(), body.task, choice, tokens, usd, g.via)].slice(-RECENT_CALLS) })).catch(() => usage);
        await ledger(env, today, { user: user.id, usd, call: true });
        return json({ answer, usage: next, costUsd: usd, model: choice, via: g.via });
      } catch (e) {
        // a paid call that answered in the wrong shape still cost something: carried onto what does answer
        if (e instanceof GeminiMiss && g.via === "gemini") paidMisses += geminiUsd(g.via, g.model, e.usage);
      }
    }
  }
  const spent = nothingSpent();
  spent.usd += paidMisses;
  // Called and paid for in one piece: if the app stops waiting, Cloudflare cancels the request but lets this run on (for
  // 30 s), so a call that was nearly done still adds its cost.
  const run = (async () => {
    try { return { out: await callModel(body, choice, env.ANTHROPIC_API_KEY!, deps, today, spent) }; } catch (e) { return { e }; } finally {
      // whatever was spent is added, even when the call then failed (an answer in the wrong shape is still paid for)
      // (if Supabase can't be reached the answer still goes back; only the total misses it)
      if (spent.usd > 0) await ledger(env, today, { user: user.id, usd: spent.usd, call: !more });
      if (spent.usd > 0) spent.next = await addSpend(user, env, deps, today, (u) => ({ ...u, calls: u.calls + (more ? 0 : 1), dayUsd: u.dayUsd + spent.usd, monthUsd: u.monthUsd + spent.usd,
        byModel: { ...u.byModel, [choice]: (u.byModel[choice] ?? 0) + spent.usd }, byTask: byTask(u, body.task, spent.usd), recent: [...(u.recent ?? []), logOf(deps.now(), body.task, choice, spent.usage, spent.usd)].slice(-RECENT_CALLS) })).catch(() => undefined);
    }
  })();
  ctx?.waitUntil(run);
  const { out, e } = await run, next = spent.next ?? usage, cost = spent.usd;
  const web = spent.webFailed.length ? { webFailed: [...new Set(spent.webFailed)] } : {};
  if (out?.refused) return fail("refused", 422, { usage: next, costUsd: cost });
  if (out) {
    const done = out.answer as { calls?: unknown[] };
    const pins = (body.task === "chat" || body.task === "digest" || body.task === "night") && !done.calls?.length ? pinOf(body, out.answer) : [];
    return json({ answer: pins.length ? { ...(out.answer as object), unpinned: pins } : out.answer, usage: next, costUsd: cost, model: choice, ...web });
  }
  const [code, status, detail] = whyFailed(e);
  return fail(code, status, { usage: next, costUsd: cost, ...web }, detail);
}

const hubOf = (env: AiEnv, id: string) => env.BAND!.get(env.BAND!.idFromName(id));
async function bridgeAlive(env: AiEnv, id: string): Promise<boolean> {
  if (!env.BAND) return false;
  try { return !!((await (await hubOf(env, id).fetch(new Request("https://band/bridge-status", { method: "POST", body: "{}" }))).json()) as { alive?: boolean }).alive; } catch { return false; }
}
/** The Mac's answer in the API's shape, or null (not a job it takes, the Mac not there, it failed or took too long). */
export async function viaBridge(b: AiRequest, env: AiEnv, id: string, today: string, now: number, f: Deps["fetch"] = fetch, maxWaitMs?: number): Promise<unknown | null> {
  if (!env.BAND) return null;
  const round = bridgedRound(b);
  if (round) return round;
  const job = bridgeJob(b, today);
  if (!job) return null;
  try {
    const waitMs = Math.min(maxWaitMs ?? Infinity, job.waitS ? job.waitS * 1000 + 10_000 : job.deep ? BRIDGE.deepWaitMs : BRIDGE.waitMs);
    const r = (await (await hubOf(env, id).fetch(new Request("https://band/bridge-ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ job, waitMs }) }))).json()) as { text?: string };
    if (typeof r.text !== "string") return null;
    if (job.task === "describe" || job.task === "chat") return bridgeAnswer(job, r.text, now);
    const a = await finishAnswer(job.task, jsonFrom(r.text), f);
    // the reads' numbers pinned to what they were given, as the API's (PLAN 225)
    const pins = b.task === "digest" || b.task === "night" ? pinOf(b, a) : [];
    return pins.length ? { ...(a as object), unpinned: pins } : a;
  } catch { return null; } // its answer in the wrong shape: the API tries
}

/**
 * The AI for Siri (PLAN 262): the Worker's own ask, with no one signed in — the Shortcut's key said whose it is. Gemini's free
 * tier first (it's quick, and he's waiting on Siri), then his Mac, then Gemini on his credits; never the Claude API (that's
 * paid per call and needs the account's sign-in for its spend doc). Each call counts in the server's ledger, and the
 * account's cap and the ceiling for every account hold here too. null when none answers in time: the app works it out.
 */
export async function serverAsk(b: AiRequest, env: AiEnv, id: string, deps: Deps, o: { tz?: string; bridgeMs?: number } = {}): Promise<unknown | null> {
  if (validate(b)) return null;
  const allow = (env.AI_ALLOW ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (allow.length && !allow.includes(id.toLowerCase())) return null;
  const today = dayIn(deps.now(), o.tz || "Europe/Budapest");
  const led = await ledger(env, today);
  const budget = Number(env.AI_MONTHLY_USD) || MONTHLY_USD, total = Number(env.AI_TOTAL_USD) || 2 * budget;
  const over = !!led && (led.total >= total || mineIn(led, id, today).calls >= (Number(env.AI_DAILY_CAP) || DAILY_CAP));
  const gemini = async (via: "gemini-free" | "gemini") => {
    if (over || !forGemini(b)) return null;
    for (const g of geminiOrder(env).filter((x) => x.via === via)) {
      try {
        const { answer, usage } = await callGemini(b, g, deps.fetch, today);
        await ledger(env, today, { user: id, usd: geminiUsd(g.via, g.model, usage), call: true });
        return answer;
      } catch (e) { const usd = e instanceof GeminiMiss && g.via === "gemini" ? geminiUsd(g.via, g.model, e.usage) : 0; if (usd > 0) await ledger(env, today, { user: id, usd, call: false }); }
    }
    return null;
  };
  return (await gemini("gemini-free")) ?? (await viaBridge(b, env, id, today, deps.now(), deps.fetch, o.bridgeMs ?? 20_000)) ?? (await gemini("gemini"));
}

/**
 * What went wrong, as one of AI_ERRORS (owner, 27 Oct: "we need error codes for stuff… i should know what caused"). The
 * API's own words decide between the cases its status alone can't: credit gone and a spend limit both come as a 400.
 */
export function whyFailed(e: unknown): [AiError, number, string?] {
  if (e instanceof SyntaxError) return ["bad-answer", 502];
  if (e instanceof Anthropic.APIConnectionTimeoutError) return ["ai-timeout", 504];
  if (e instanceof Anthropic.APIConnectionError) return ["no-network", 502];
  if (e instanceof Anthropic.APIError) {
    // the API's own words ("Your credit balance is too low…"), not the SDK's "400 {json}"
    const said = (e.error as { error?: { message?: string } } | undefined)?.error?.message ?? e.message ?? "", st = e.status;
    if (/credit balance/i.test(said)) return ["no-credit", 402];
    if (/usage limit|spend limit|spending limit/i.test(said)) return ["spend-limit", 402];
    if (st === 401 || st === 403) return ["bad-key", 502];
    if (st === 429) return ["busy", 429];
    if (st === 529 || /overloaded/i.test(said)) return ["overloaded", 503];
    if (st === 413 || /too long|too large|prompt is too long/i.test(said)) return ["too-big", 413];
    if (st != null && st >= 500) return ["ai-down", 502, String(st)];
    return ["ai-error", 502, `${st ?? "?"}: ${said.replace(/\s+/g, " ").slice(0, 120)}`];
  }
  return ["server-error", 500, e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120)];
}
