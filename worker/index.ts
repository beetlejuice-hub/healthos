/**
 * The HealthOS Cloudflare Worker. Serves the app's static files, plus one API route:
 *
 *   GET /api/food?q=zabpehely  →  { foods: Food[], sources: { off, usda } }
 *   GET /api/food?barcode=5449000014535  →  { status: "found", scanned } | { status: "missing" | "error" }
 *   POST /api/ai, GET /api/ai/usage  →  the in-app AI (worker/ai.ts)
 *   /api/band/*, GET /api/google/callback  →  the Fitbit band via Google (worker/band.ts)
 *
 * Searching server-side means one call from the phone, no browser cross-site limits, and a
 * 1-day cache so repeat searches are instant. Set a free USDA key with
 * `npx wrangler secret put USDA_KEY` (from https://fdc.nal.usda.gov/api-key-signup); without one it
 * uses USDA's shared DEMO_KEY, which is rate-limited but works.
 */

import { fromOverland } from "../src/lib/placepoints";
import { searchAll } from "../src/lib/foodsearch";
import { lookupBarcode, normalizeGtin } from "../src/lib/barcode";
import { handleAi, serverAsk, whoIs, type AiEnv } from "./ai";
import { chewSaid, type Chewed, type SaidCtx } from "../src/lib/said";
import type { Food } from "../src/lib/types";
import { checkDescribe, checkSay, type DescribeAnswer, type SayAnswer } from "../src/lib/ai/tasks";
import { PushHub } from "./push";
import { BandHub, type BandEnv } from "./band";
import { authUrl, readState, signState } from "../src/lib/band";

/** The Durable Object classes must be exported from the Worker's entry point. */
export { PushHub, BandHub };

type DOStub = { fetch: (r: Request) => Promise<Response> };
type DONamespace = { idFromName: (n: string) => unknown; get: (id: unknown) => DOStub };
type Env = AiEnv & BandEnv & { ASSETS: { fetch: (r: Request) => Promise<Response> }; USDA_KEY?: string; PUSH?: DONamespace; BAND?: DONamespace };
type Ctx = { waitUntil: (p: Promise<unknown>) => void };
declare const caches: { default: { match: (r: Request) => Promise<Response | undefined>; put: (r: Request, res: Response) => Promise<void> } } | undefined;

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...extra } });

export async function handleFood(req: Request, env: Env, ctx?: Ctx, f: typeof fetch = fetch): Promise<Response> {
  const params = new URL(req.url).searchParams;
  if (params.has("barcode")) return handleBarcode(params.get("barcode") ?? "", ctx);
  const q = (params.get("q") ?? "").trim();
  if (q.length < 2) return json({ foods: [], sources: { off: "ok", usda: "ok" } });
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = new Request(`https://cache.healthos/food/v3?q=${encodeURIComponent(q.toLowerCase())}`);
  const hit = await cache?.match(key);
  if (hit) return hit;
  const result = await searchAll(q, env.USDA_KEY, f);
  const res = json(result, 200, { "cache-control": "public, max-age=86400" });
  // Only cache complete answers, so a hiccup upstream isn't remembered for a day.
  if (cache && result.sources.off === "ok" && result.sources.usda === "ok") ctx?.waitUntil(cache.put(key, res.clone()));
  return res;
}

/** A product by its barcode. Found answers are cached a day; misses an hour (someone may add it). */
async function handleBarcode(raw: string, ctx?: Ctx): Promise<Response> {
  const code = normalizeGtin(raw);
  if (!code) return json({ status: "missing", reason: "not a valid barcode" }, 400);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const key = new Request(`https://cache.healthos/barcode/v1/${code}`);
  const hit = await cache?.match(key);
  if (hit) return hit;
  const result = await lookupBarcode(code);
  const res = json(result, 200, { "cache-control": `public, max-age=${result.status === "found" ? 86400 : 3600}` });
  if (cache && result.status !== "error") ctx?.waitUntil(cache.put(key, res.clone()));
  return res;
}

/**
 * /api/push/{key,subscribe,unsubscribe,schedule,test,status} — signed in only, each account its own
 * Durable Object (worker/push.ts).
 */
export async function handlePush(req: Request, env: Env, f: typeof fetch = fetch): Promise<Response> {
  if (!env.PUSH) return json({ error: "notifications aren't set up on this server" }, 503);
  const op = new URL(req.url).pathname.replace(/^\/api\/push\/?/, "");
  if (!["key", "subscribe", "unsubscribe", "schedule", "test", "status"].includes(op)) return json({ error: "not found" }, 404);
  // Wrapped: Workers throw "Illegal invocation" if the global fetch is called as another object's method.
  const user = await whoIs(req, env, { fetch: (u, i) => f(u, i), now: Date.now });
  if (!user) return json({ error: "sign in first" }, 401);
  const stub = env.PUSH.get(env.PUSH.idFromName(user.id));
  return stub.fetch(new Request(`https://push/${op}`, { method: req.method, headers: { "content-type": "application/json" }, body: req.method === "POST" ? await req.text() : undefined }));
}

/**
 * The Fitbit band (PLAN 48), through Google. Signed in only, each account its own BandHub:
 *   POST /api/band/start → { url }: Google's "allow HealthOS to read…" page; the state names you, signed.
 *   GET /api/google/callback?code&state → Google sends you back here; keeps the sign-in, back to Settings.
 *   GET /api/band/status, GET /api/band/data?from&to, POST /api/band/sync, POST /api/band/disconnect.
 */
/** Constant-time string compare, so the key can't be guessed a character at a time. */
function sameKey(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function handleBand(req: Request, env: Env, f: typeof fetch = fetch): Promise<Response> {
  const url = new URL(req.url);
  if (!env.BAND || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return json({ error: "the band isn't set up on this server" }, 503);
  const hub = (id: string) => env.BAND!.get(env.BAND!.idFromName(id));
  const redirect = `${url.origin}/api/google/callback`;
  if (url.pathname === "/api/google/callback") {
    const back = (ok: boolean, why = "") => Response.redirect(`${url.origin}/#settings/band-${ok ? "ok" : "failed"}${why ? `?why=${encodeURIComponent(why)}` : ""}`, 302);
    const user = await readState(url.searchParams.get("state") ?? "", env.GOOGLE_CLIENT_SECRET);
    if (!user) return back(false, "the link expired — try again");
    const code = url.searchParams.get("code");
    if (!code) return back(false, url.searchParams.get("error") === "access_denied" ? "you said no on Google's page" : "Google didn't say yes");
    const r = await hub(user).fetch(new Request("https://band/connect", { method: "POST", headers: { "content-type": "application/json", "x-band-user": user }, body: JSON.stringify({ code, redirect }) }));
    return r.ok ? back(true) : back(false, ((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Google refused");
  }
  const op = url.pathname.replace(/^\/api\/band\/?/, "");
  if (!["start", "status", "data", "sync", "disconnect", "wake"].includes(op)) return json({ error: "not found" }, 404);
  /**
   * **Tempo asks for last night's wake time (PLAN 56).** Not a signed-in person — Tempo's server,
   * holding the key both apps share. It reads only the owner's band, and only the wake time.
   */
  if (op === "wake") {
    if (!env.TEMPO_KEY || !sameKey(req.headers.get("authorization") ?? "", `Bearer ${env.TEMPO_KEY}`)) return json({ error: "wrong key" }, 401);
    const owner = env.BAND_OWNER || ((await (await hub("_owner").fetch(new Request("https://band/owner"))).json()) as { id: string | null }).id;
    if (!owner) return json({ wokeAt: null });
    return hub(owner).fetch(new Request(`https://band/wake${url.search}`));
  }
  const user = await whoIs(req, env, { fetch: (u, i) => f(u, i), now: Date.now });
  if (!user) return json({ error: "sign in first" }, 401);
  // the hub learns whose it is and the phone's clock, for the reconnect alarm (PLAN 198)
  const who: Record<string, string> = { "content-type": "application/json", "x-band-user": user.id, ...(/^-?\d{1,3}$/.test(req.headers.get("x-tz") ?? "") ? { "x-band-tz": req.headers.get("x-tz")! } : {}) };
  if (op === "start") return json({ url: authUrl(env.GOOGLE_CLIENT_ID, await signState(user.id, env.GOOGLE_CLIENT_SECRET), redirect) });
  if (op === "sync") {
    const r = await hub(user.id).fetch(new Request("https://band/sync", { method: "POST", headers: who, body: "{}" }));
    // A connected band names its owner for Tempo (first one wins; BAND_OWNER overrides).
    const s = (await r.clone().json().catch(() => ({}))) as { connected?: boolean };
    if (s.connected) await hub("_owner").fetch(new Request("https://band/owner", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: user.id }) }));
    return r;
  }
  return hub(user.id).fetch(new Request(`https://band/${op}${url.search}`, { method: req.method === "POST" ? "POST" : "GET", headers: who, body: req.method === "POST" ? "{}" : undefined }));
}

/**
 * Apple Health in (PLAN 184; owner, 29 Oct: "i use MovingLife"). A daily Apple Shortcut on his phone posts the newest
 * weight, body fat and walking speed; the app makes the key and pulls what came. Each account's samples live in its
 * BandHub (no Google needed for this):
 *   POST /api/health/key → { key, url } (signed in; a new key replaces the old — only its hash is kept)
 *   POST /api/health/in  (Authorization: Bearer <account>.<secret>) ← { weight, weightUnit, weightAt, fat, fatAt, walk, walkUnit, walkAt }
 *   GET  /api/health/data → { samples, last, key } (signed in)
 *   POST /api/health/say (Authorization: Bearer <account>.<secret>) ← { text } (Siri, PLAN 262) → { ok, reply }
 *   POST /api/health/said → { said: [{ id, at, text }] } (signed in; handed over once)
 */
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function handleHealth(req: Request, env: Env, f: typeof fetch = fetch): Promise<Response> {
  if (!env.BAND) return json({ error: "Apple Health isn't set up on this server" }, 503);
  const url = new URL(req.url), op = url.pathname.replace(/^\/api\/health\/?/, "");
  const hub = (id: string) => env.BAND!.get(env.BAND!.idFromName(id));
  // Say it by Siri (PLAN 262; owner, 17 Dec: "I can just talk to it"): a Shortcut — Dictate Text, then Get Contents of URL
  // with the same key — posts what was said; it waits here until the app opens and reads it like the box on Today.
  if (op === "say") {
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    const [id, secret] = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim().split(".");
    if (!id || !secret || !/^[\w-]{2,64}$/.test(id) || !/^[0-9a-f]{48}$/.test(secret)) return json({ error: "wrong key — make a new one in HealthOS → Settings → Apple Health" }, 401);
    const raw = await req.text(), type = req.headers.get("content-type") ?? "";
    if (raw.length > 4096) return json({ error: "too long" }, 413);
    let text = "";
    try { const j = JSON.parse(raw) as unknown; text = typeof j === "string" ? j : j && typeof j === "object" ? String((j as { text?: unknown }).text ?? "") : ""; } catch {
      // a Shortcut body left on Form, or plain text
      if (/form/i.test(type)) { try { text = String((await new Response(raw, { headers: { "content-type": type } }).formData()).get("text") ?? ""); } catch { text = ""; } }
      else text = raw;
    }
    text = text.replace(/\s+/g, " ").trim().slice(0, 400);
    if (!text) return json({ error: "nothing said — the Shortcut's Request Body should be JSON with a text field" }, 400);
    const hash = await sha256(secret);
    // the key first (a wrong one spends nothing), then worked out here, the moment it's said (owner, 17 Dec: "it logs at right
    // time right calories, fires ai if it doesnt know"): Siri says back what it logged; the app saves it with what was found
    const check = await hub(id).fetch(new Request("https://band/say-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash }) }));
    if (!check.ok) return check;
    const { ctx, tz } = (await check.json()) as { ctx?: SaidCtx | null; tz?: string };
    const chewed = await chewSiri(text, ctx ?? { foods: [], drinks: [], supps: [] }, id, env, f, url.origin, tz);
    return hub(id).fetch(new Request("https://band/say-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash, text, ...(chewed ? { texts: chewed.texts, found: chewed.found, reply: chewed.reply } : {}) }) }));
  }
  if (op === "in") {
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    const [id, secret] = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim().split(".");
    if (!id || !secret || !/^[\w-]{2,64}$/.test(id) || !/^[0-9a-f]{48}$/.test(secret)) return json({ error: "wrong key — make a new one in HealthOS → Settings → Apple Health" }, 401);
    const raw = await req.text(), type = req.headers.get("content-type") ?? "";
    if (raw.length > 8192) return json({ error: "too big" }, 413);
    let post: unknown = null;
    try { post = JSON.parse(raw); } catch { /* not JSON: maybe the Shortcut's body is set to Form */ }
    // owner, 29 Oct: "now it says 400 bad request" — a Request Body left on Form sends the same fields as form data
    if (post == null && /form/i.test(type)) {
      try { post = Object.fromEntries([...(await new Response(raw, { headers: { "content-type": type } }).formData()).entries()].map(([k, v]) => [k, String(v)])); } catch { post = null; }
    }
    // unreadable: said back with what came (its type, size and start), and kept for Settings to show — owner, 29 Oct, Request Body set to JSON and still a 400
    const fail = post == null || typeof post !== "object" ? `nothing readable came (${type || "no content type"}, ${raw.length} bytes${raw ? `: ${raw.slice(0, 160)}` : ""}) — Get Contents of URL → Request Body should be JSON with the 7 fields` : null;
    return hub(id).fetch(new Request("https://band/health-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: await sha256(secret), post: fail ? null : post, fail }) }));
  }
  if (op !== "key" && op !== "data" && op !== "said" && op !== "sayctx") return json({ error: "not found" }, 404);
  const user = await whoIs(req, env, { fetch: (u, i) => f(u, i), now: Date.now });
  if (!user) return json({ error: "sign in first" }, 401);
  // your foods, drinks and stack, left here so what Siri's told is read with them (lib/said ctxOf; sent when they change)
  if (op === "sayctx") {
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    const raw = await req.text();
    if (raw.length > 1_500_000) return json({ error: "too big" }, 413);
    let b: { ctx?: SaidCtx; tz?: unknown };
    try { b = JSON.parse(raw) as typeof b; } catch { return json({ error: "bad json" }, 400); }
    const c = b.ctx;
    if (!c || !Array.isArray(c.foods) || !Array.isArray(c.drinks) || !Array.isArray(c.supps)) return json({ error: "ctx: foods, drinks and supps" }, 400);
    const tz = typeof b.tz === "string" && /^[\w+/-]{2,40}$/.test(b.tz) ? b.tz : undefined;
    return hub(user.id).fetch(new Request("https://band/say-ctx", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ctx: { foods: c.foods.slice(0, 400), drinks: c.drinks.slice(0, 200), supps: c.supps.slice(0, 60) }, tz }) }));
  }
  if (op === "key") {
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    const secret = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await hub(user.id).fetch(new Request("https://band/health-key", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: await sha256(secret) }) }));
    return json({ key: `${user.id}.${secret}`, url: `${url.origin}/api/health/in` });
  }
  // what was said by Siri since the app last looked: handed over once, then gone from here (the app saves it as entries)
  if (op === "said") return req.method === "POST" ? hub(user.id).fetch(new Request("https://band/said", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })) : json({ error: "POST only" }, 405);
  return hub(user.id).fetch(new Request("https://band/health-data"));
}

/** How long Siri's answer may take to work out: past it, the plain text goes in the queue and the app works it out. */
export const SIRI_MS = 25_000;
/**
 * What Siri was told, worked out (lib/said): the food database through /api/food, the AI through serverAsk. null when it
 * can't be in time or fails — the text alone is kept then, as before.
 */
async function chewSiri(text: string, ctx: SaidCtx, id: string, env: Env, f: typeof fetch, origin: string, tz?: string, ms = SIRI_MS): Promise<Chewed | null> {
  const deps = { fetch: (u: RequestInfo | URL, i?: RequestInit) => f(u, i), now: Date.now };
  const work = chewSaid(text, ctx, {
    now: Date.now(),
    search: async (q) => ((await (await handleFood(new Request(`${origin}/api/food?q=${encodeURIComponent(q)}`), env, undefined, f)).json()) as { foods?: Food[] }).foods ?? [],
    split: async (t) => { const a = await serverAsk({ task: "say", text: t }, env, id, deps, { tz, bridgeMs: 12_000 }); return a ? checkSay(a as SayAnswer).pieces : null; },
    describe: async (piece) => { const a = await serverAsk({ task: "describe", text: piece }, env, id, deps, { tz }); return a ? checkDescribe(a as DescribeAnswer).items : null; },
  });
  let t: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([work, new Promise<null>((res) => { t = setTimeout(() => res(null), ms); })]); } catch { return null; } finally { clearTimeout(t); }
}

/**
 * HealthOS in Claude (PLAN 233): a custom connector in the Claude app talks MCP to /mcp/<account>.<secret>; the app leaves
 * a snapshot (the AI's context + his notes) for it whenever it's open. Each account's key hash and snapshot live in its
 * BandHub:
 *   POST /api/claude/key   → { url } (signed in; a new link replaces the old — only its hash is kept)
 *   POST /api/claude/snap  ← { context, notes } (signed in)
 *   GET  /api/claude/status → { key, at } (signed in)
 *   POST /mcp/<account>.<secret> ← JSON-RPC (Streamable HTTP, JSON answers)
 */
export async function handleClaude(req: Request, env: Env, f: typeof fetch = fetch): Promise<Response> {
  if (!env.BAND) return json({ error: "Claude's connector isn't set up on this server" }, 503);
  const url = new URL(req.url), hub = (id: string) => env.BAND!.get(env.BAND!.idFromName(id));
  const to = (path: string, body: unknown) => new Request(`https://band/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
    // the link's secret in the path (Claude's connector), or in Authorization: Bearer <account>.<secret> (a scheduled
    // Claude task, its credential added by the network proxy)
    const fromPath = url.pathname.slice(5).replace(/\/$/, ""), fromHeader = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    const [id, secret] = (fromPath || fromHeader).split(".");
    if (!id || !secret || !/^[\w-]{2,64}$/.test(id) || !/^[0-9a-f]{48}$/.test(secret)) return json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "wrong link" } }, 401);
    if (req.method === "GET" || req.method === "DELETE") return new Response(null, { status: 405, headers: { allow: "POST" } });
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    const raw = await req.text();
    if (raw.length > 65_536) return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "too big" } }, 413);
    let msg: unknown;
    try { msg = JSON.parse(raw); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "not JSON" } }, 400); }
    return hub(id).fetch(to("claude-mcp", { hash: await sha256(secret), msg }));
  }
  // the bridge (PLAN 236): his Mac asks for the app's jobs and posts the answers, with the connector link's secret
  if (url.pathname.startsWith("/bridge/")) {
    const m = /^\/bridge\/([\w-]{2,64})\.([0-9a-f]{48})\/(next|done)$/.exec(url.pathname);
    if (!m) return json({ error: "wrong link" }, 401);
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    const raw = await req.text();
    if (raw.length > 300_000) return json({ error: "too big" }, 413);
    let b: Record<string, unknown> = {};
    try { b = raw ? JSON.parse(raw) : {}; } catch { return json({ error: "not JSON" }, 400); }
    return hub(m[1]).fetch(to(`bridge-${m[3]}`, { ...b, hash: await sha256(m[2]) }));
  }
  const op = url.pathname.replace(/^\/api\/claude\/?/, "");
  if (!["key", "snap", "status", "ask", "posts", "bridge", "bridgekey"].includes(op)) return json({ error: "not found" }, 404);
  const user = await whoIs(req, env, { fetch: (u, i) => f(u, i), now: Date.now });
  if (!user) return json({ error: "sign in first" }, 401);
  if (op === "status") return hub(user.id).fetch(to("claude-status", {}));
  if (op === "posts") return hub(user.id).fetch(to("claude-posts", {}));
  if (op === "bridge") return hub(user.id).fetch(to("bridge-status", {}));
  if (op === "ask") { if (req.method !== "POST") return json({ error: "POST only" }, 405); return hub(user.id).fetch(new Request("https://band/claude-ask", { method: "POST", headers: { "content-type": "application/json" }, body: (await req.text()).slice(0, 4000) })); }
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (op === "bridgekey") {
    // the Mac's own link (PLAN 236): apart from the connector's, so making it doesn't break Claude's connector
    const secret = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await hub(user.id).fetch(to("bridge-key", { hash: await sha256(secret) }));
    const link = `${url.origin}/bridge/${user.id}.${secret}`;
    return json({ link, cmd: `curl -fsSL ${url.origin}/mac/install.sh | sh -s -- '${link}'` });
  }
  if (op === "key") {
    const secret = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await hub(user.id).fetch(to("claude-key", { hash: await sha256(secret) }));
    return json({ url: `${url.origin}/mcp/${user.id}.${secret}` });
  }
  const raw = await req.text();
  if (raw.length > 400_000) return json({ error: "too big" }, 413);
  return hub(user.id).fetch(new Request("https://band/claude-snap", { method: "POST", headers: { "content-type": "application/json" }, body: raw }));
}

/**
 * The lock-screen widget (owner, 14 Nov, item 10: "Can we do lock screen widget?"). Scriptable on his iPhone reads a small
 * snapshot the app leaves whenever it's open (lib/widget); the caffeine is worked out at the moment it asks. Each account's
 * snapshot and key hash live in its BandHub:
 *   POST /api/widget/key  → { key, url } (signed in; a new key replaces the old — only its hash is kept)
 *   POST /api/widget/snap ← a WidgetSnap (signed in)
 *   GET  /api/widget      (Authorization: Bearer <account>.<secret>) → { lines, ageMin, view }
 */
export async function handleWidget(req: Request, env: Env, f: typeof fetch = fetch): Promise<Response> {
  if (!env.BAND) return json({ error: "the widget isn't set up on this server" }, 503);
  const url = new URL(req.url), op = url.pathname.replace(/^\/api\/widget\/?/, "");
  const hub = (id: string) => env.BAND!.get(env.BAND!.idFromName(id));
  if (op === "") {
    const [id, secret] = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim().split(".");
    if (!id || !secret || !/^[\w-]{2,64}$/.test(id) || !/^[0-9a-f]{48}$/.test(secret)) return json({ error: "wrong key — make a new one in HealthOS → Settings → Lock-screen widget" }, 401);
    return hub(id).fetch(new Request("https://band/widget-get", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: await sha256(secret) }) }));
  }
  if (op !== "key" && op !== "snap") return json({ error: "not found" }, 404);
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const user = await whoIs(req, env, { fetch: (u, i) => f(u, i), now: Date.now });
  if (!user) return json({ error: "sign in first" }, 401);
  if (op === "key") {
    const secret = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await hub(user.id).fetch(new Request("https://band/widget-key", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: await sha256(secret) }) }));
    return json({ key: `${user.id}.${secret}`, url: `${url.origin}/api/widget` });
  }
  const raw = await req.text();
  if (raw.length > 8192) return json({ error: "too big" }, 413);
  return hub(user.id).fetch(new Request("https://band/widget-snap", { method: "POST", headers: { "content-type": "application/json" }, body: raw }));
}

/**
 * Places on their own (PLAN 212; owner, 11 Nov: "For the damn google maps pls automate it, somehow"). Overland (iOS)
 * posts GeoJSON points here in the background; the app makes the key (and Overland's setup link) and pulls each day's
 * places, worked out in the account's BandHub:
 *   POST /api/places/key → { key, url, setup } (signed in; a new key replaces the old — only its hash is kept)
 *   POST /api/places/in  (Authorization: Bearer <account>.<secret>) ← { locations: [GeoJSON points] } → { result: "ok" }
 *   GET  /api/places/data → { key, last, places, points } (signed in; x-tz: the phone's time zone)
 */
export async function handlePlaces(req: Request, env: Env, f: typeof fetch = fetch): Promise<Response> {
  if (!env.BAND) return json({ error: "places aren't set up on this server" }, 503);
  const url = new URL(req.url), op = url.pathname.replace(/^\/api\/places\/?/, "");
  const hub = (id: string) => env.BAND!.get(env.BAND!.idFromName(id));
  if (op === "in") {
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    const [id, secret] = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim().split(".");
    if (!id || !secret || !/^[\w-]{2,64}$/.test(id) || !/^[0-9a-f]{48}$/.test(secret)) return json({ error: "wrong key — set Overland up again from HealthOS → Settings → Bring in" }, 401);
    const raw = await req.text();
    if (raw.length > 4_000_000) return json({ error: "too big" }, 413);
    let post: unknown = null;
    try { post = JSON.parse(raw); } catch { return json({ error: "not JSON" }, 400); }
    const { pts, error } = fromOverland(post);
    if (error) return json({ error }, 400);
    return hub(id).fetch(new Request("https://band/places-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: await sha256(secret), pts }) }));
  }
  if (op !== "key" && op !== "data" && op !== "said") return json({ error: "not found" }, 404);
  const user = await whoIs(req, env, { fetch: (u, i) => f(u, i), now: Date.now });
  if (!user) return json({ error: "sign in first" }, 401);
  if (op === "key") {
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    const secret = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await hub(user.id).fetch(new Request("https://band/places-key", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: await sha256(secret) }) }));
    const key = `${user.id}.${secret}`, inUrl = `${url.origin}/api/places/in`;
    return json({ key, url: inUrl, setup: `overland://setup?url=${encodeURIComponent(inUrl)}&token=${encodeURIComponent(key)}&device_id=healthos` });
  }
  const tz = req.headers.get("x-tz") ?? "";
  return hub(user.id).fetch(new Request("https://band/places-data", { headers: /^-?\d{1,3}$/.test(tz) ? { "x-band-tz": tz } : {} }));
}

/**
 * /now — the "How now?" check-in on its own. The same app page, but announcing itself as "How now?"
 * (title, icon, manifest), so "Add to Home Screen" from here makes a separate one-tap icon.
 */
export function nowPage(html: string): string {
  return html
    .replace('<title>HealthOS</title>', '<title>How now?</title>')
    .replace('href="/manifest.webmanifest"', 'href="/now.webmanifest"')
    .replace('href="/icon-180.png"', 'href="/now-180.png"')
    .replace('content="HealthOS" />', 'content="How now?" />');
}

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/api/food") return handleFood(req, env, ctx);
    if (url.pathname === "/api/ai" || url.pathname === "/api/ai/usage" || url.pathname === "/api/ai/warm") return handleAi(req, env, undefined, ctx);
    if (url.pathname.startsWith("/api/push/")) return handlePush(req, env);
    if (url.pathname.startsWith("/api/band/") || url.pathname === "/api/google/callback") return handleBand(req, env);
    if (url.pathname.startsWith("/api/health/")) return handleHealth(req, env);
    if (url.pathname.startsWith("/api/places/")) return handlePlaces(req, env);
    if (url.pathname.startsWith("/api/claude/") || url.pathname === "/mcp" || url.pathname.startsWith("/mcp/") || url.pathname.startsWith("/bridge/")) return handleClaude(req, env);
    if (url.pathname === "/api/widget" || url.pathname.startsWith("/api/widget/")) return handleWidget(req, env);
    if (url.pathname === "/now" || url.pathname === "/now/") {
      const page = await env.ASSETS.fetch(new Request(new URL("/", req.url)));
      return new Response(nowPage(await page.text()), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
    return env.ASSETS.fetch(req);
  },
};
