/**
 * HealthOS in Claude (PLAN 233; owner, 1 Dec: "connect the app to this claude app so if i ask smth it comes through here
 * not api"). A tiny MCP server (Model Context Protocol, the Streamable HTTP transport, JSON answers) that Claude's
 * "custom connector" talks to: tools that read what the app last left on the server — the same picture the in-app AI
 * gets (the context), and his notes. The questions run on his Claude subscription; nothing here calls a model. Pure: a
 * JSON-RPC message and the snapshot in, the answer out.
 */

import type { SleepSession } from "./band";
import { nowUntil } from "./notes";

export type McpSnap = { at: number; context: string; notes: { at: number; text: string }[]; asks?: Ask[]; fresh?: string; /** PLAN 245: what Claude already posted (so a checkup doesn't repeat itself) */ posts?: Post[]; /** last night isn't on the Hub yet, before NIGHT_WAIT_UNTIL local: no morning read */ noNight?: boolean };

/**
 * What the band brought in after the app last left its snapshot (2 Dec: a 07:43 morning read written from a 12 h old
 * snapshot described the night before). The Hub has the nights, resting heart and HRV itself, so they're told here,
 * read at the moment Claude asks. tz is getTimezoneOffset (local = UTC − tz min). "" when nothing is newer.
 */
export function bandSince(at: number, sleep: SleepSession[], rhr: Record<string, number>, hrv: Record<string, number>, tz: number): string {
  const loc = (t: number) => new Date(t - tz * 60_000), hm = (t: number) => loc(t).toISOString().slice(11, 16);
  const dur = (m: number) => (m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, "0")}`);
  const day = (t: number) => loc(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const since = loc(at).toISOString().slice(0, 10);
  const lines: string[] = [];
  for (const s of sleep.filter((x) => x.end > at).sort((a, b) => a.start - b.start)) {
    const st = s.stageMin ?? {}, parts = [["deep", st.deep], ["REM", st.rem], ["light", st.light], ["awake", st.awake ?? s.awakeMin]].filter((p): p is [string, number] => typeof p[1] === "number" && p[1] > 0);
    lines.push(`- ${s.nap ? "Nap" : "Night"} ending ${day(s.end)} ${hm(s.end)}: ${hm(s.start)}–${hm(s.end)}${s.asleepMin != null ? `, asleep ${dur(s.asleepMin)}` : ""}${parts.length ? ` (${parts.map(([k, m]) => `${k} ${dur(m)}`).join(", ")})` : ""}`);
  }
  for (const d of [...new Set([...Object.keys(rhr), ...Object.keys(hrv)])].filter((d) => d >= since).sort()) {
    const bits = [rhr[d] != null ? `resting heart ${Math.round(rhr[d])}` : "", hrv[d] != null ? `HRV ${Math.round(hrv[d])}` : ""].filter(Boolean);
    if (bits.length) lines.push(`- ${d}: ${bits.join(", ")}`);
  }
  if (!sleep.some((x) => x.end > at && !x.nap)) return lines.length ? `## New from the band since the app was last open\n${lines.join("\n")}` : "";
  return `## New from the band since the app was last open — read this first\n${lines.join("\n")}\nThe rest of this was written before that night came in: where it says "last night" or "this morning", it means the night before. Use the night above for last night.`;
}
/**
 * Is last night in on the Hub (owner, 5 Dec: "If i dont open the app before the read it gets the yesterdays sleep data …
 * if it sees yesterdays data dont make the read yet")? A night (not a nap, 3 h+) ending today, local. tz as bandSince.
 */
export function lastNightIn(sleep: SleepSession[], tz: number, now: number): boolean {
  const day = (t: number) => new Date(t - tz * 60_000).toISOString().slice(0, 10), today = day(now);
  return sleep.some((s) => !s.nap && s.end <= now && day(s.end) === today && s.end - s.start >= 3 * 3_600_000);
}
/** Before this local hour, a morning read waits for last night. */
export const NIGHT_WAIT_UNTIL = 18;
export const NO_NIGHT_YET = "## Last night's sleep isn't in yet — don't write the morning read now\nThe band hasn't sent last night yet (it comes when the band's phone app syncs). The newest night here is the night BEFORE. Don't post kind 'morning' now: try again later; the app writes it once the night is in.";
/** What Claude posts back (PLAN 234: the reads on his plan): shown on Day. */
/** PLAN 253: a number Claude puts beside the read (owner, 4 Dec: "shorter … charts, graphics, colors"): the value, what's usual, and whether it's good news. */
export type PostStat = { label: string; value: string; usual?: string; good?: boolean };
export type Post = { id: string; at: number; kind: "morning" | "evening" | "week" | "research" | "answer" | "checkup"; title: string; text: string; askId?: string; /** worth his attention today: on Today, and it pings the phone (PLAN 250) */ important?: boolean;
  /** PLAN 253: the read in 1–3 words ("Go hard", "Ease off"), how it leans, and up to 3 numbers */
  verdict?: string; tone?: "good" | "watch" | "bad"; stats?: PostStat[];
  /** PLAN 259: what's new, as cards on Today's read — a finding in their data, research, something to try, a protocol */ items?: PostItem[] };
/** PLAN 259 (owner, 9 Dec: "new research found, something that i sohuld try, new protocol, new finding from my data … in clear text, maybe a visual"). */
export const ITEM_TYPES = ["finding", "research", "try", "protocol"] as const;
/** the numbers the app can draw two weeks of beside a card */
export const METRICS = ["sleep", "hrv", "rhr", "steps", "kcal", "protein"] as const;
export type PostItem = { type: (typeof ITEM_TYPES)[number]; title: string; text: string; link?: string; evidence?: "strong" | "some" | "early"; metric?: (typeof METRICS)[number] };
/** A question asked in the app for the next Claude run to answer. */
export type Ask = { id: string; at: number; text: string; done?: number };
export const POST_KINDS = ["morning", "evening", "week", "research", "answer", "checkup"] as const;
/** PLAN 245: these ping the phone too (a checkup, an answer); the reads just wait on Today. */
/** A post as one plain line for a notification: markdown out, cut at a word near `max`. */
export function plainLine(md: string, max = 140): string {
  const t = md.replace(/```[\s\S]*?```/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^#+\s*|^[-*>]\s+|[*_`~]/gm, "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max), sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[,;:.\s]+$/, "")}…`;
}
/** PLAN 259 (owner, 9 Dec: "the app should send it to me"): the morning and evening reads ping too — they carry what's new. */
export const PUSHED_KINDS: readonly Post["kind"][] = ["answer", "morning", "evening"];
/** Which posts ping the phone (PLAN 250; owner, 3 Dec: "if it's important send it to me to first page"): an answer, a read, or one marked important. */
export const pushes = (p: Pick<Post, "kind" | "important">) => PUSHED_KINDS.includes(p.kind) || p.important === true;
/** The push's words: the post in a line, and what's new on it (PLAN 259: "3 new · Magnesium before bed"). */
export function pushBody(p: Pick<Post, "text" | "items">): string {
  const n = p.items?.length ?? 0;
  return n ? `${plainLine(p.text, 100)} · ${n} new: ${p.items![0].title}` : plainLine(p.text);
}

export const MCP_TOOLS = [
  { name: "healthos_today", description: "Everything HealthOS knows about the user right now: about them and their goals, the last 14 days day by day (food, drinks, caffeine, sleep, check-ins with notes, workouts, what they were doing), the last week of their Tempo blocks (big tasks and their steps, done or not, notes), today so far, supplements, the band (heart rate, HRV, sleep), and what the app's own statistics found (links, trends, steps, experiments). Use it before answering anything about their health, habits, sleep, mood, training or day. Numbers are the app's — quote them, don't recompute.", inputSchema: { type: "object", properties: { section: { type: "string", description: "Optional: only the part whose heading contains this, e.g. 'Last 14 days', 'Today so far', 'found'." } }, additionalProperties: false } },
  { name: "healthos_notes", description: "The user's own notes (things they noticed about themselves, what helps them, ideas), newest first. Optional query: words to look for.", inputSchema: { type: "object", properties: { query: { type: "string" } }, additionalProperties: false } },
  { name: "healthos_asks", description: "Questions the user asked in HealthOS for Claude to answer later (not answered yet), oldest first. Answer each with healthos_post, kind 'answer' and its askId.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "healthos_post", description: "Put something in HealthOS for the user to read: the morning read (kind 'morning'), the evening read ('evening'), the week ('week'), research ('research'), the answer to one of their questions ('answer', with its askId), or a checkup through the day ('checkup'). Reads (morning, evening, checkup, answer) stay SHORT: one or two plain sentences, under 35 words — no headers, no preamble. The week: up to 3 short bullets. RESEARCH is the long one (owner, 5 Dec: \"bring back more research, threads, studies, what to try\"): look things up on the web — studies (PubMed, reviews, examine.com), threads where people tried it (Reddit, forums, X), experts — about what their own data shows; one post per topic, as many topics as are worth it (3–5 a run is good). Each research post: a first line saying which of their numbers or days it's about (their data, the tasks they did, their notes), then up to 8 bullets under **Studies**, **Threads**, **Try** — every study or thread a markdown link to its source with one line of what it found, and **Try** a small experiment for the next days with what to watch in the app. Say how strong the evidence is. Put numbers in stats, not in the text: up to 3, each a label, a value as they'd say it ('7h57', '76 ms'), their usual, and good: true/false. verdict: the read in 1–3 words ('Go hard', 'Ease off', 'On track') with tone good | watch | bad. The app draws their week of sleep and HRV itself, so a morning read's stats are the other numbers (resting HR, deep sleep, last night's drinks…). NEW FOR THEM (owner, 9 Dec: \"if something happens, new research found, something i should try, new protocol, new finding from my data … send it to me in clear text, maybe a visual — I shouldn't have to go to Insights\"): the morning and evening reads ping their phone and open on Today, so put everything new since the last read on them as items (up to 6 cards: finding | research | try | protocol, each with the metric it's about so the app draws it). Check \"What's new since the last read\" in healthos_today first and don't repeat what's under \"Claude's posts today\". No new thing? No items — don't invent one. Set important: true only when it's worth their attention today (it goes on their Today screen and pings their phone); everything else just waits in Claude's notes on Insights. Their numbers first, 'goes with' not 'causes', no medical advice.", inputSchema: { type: "object", properties: { kind: { type: "string", enum: ["morning", "evening", "week", "research", "answer", "checkup"] }, title: { type: "string" }, text: { type: "string", description: "Markdown. Reads: 1–2 short sentences, under 35 words; week: up to 3 bullets; research: a line tying it to their data, then up to 8 linked bullets under Studies / Threads / Try." }, askId: { type: "string" }, important: { type: "boolean", description: "true: worth their attention today — shown on Today and pushed to the phone." }, verdict: { type: "string", description: "1–3 words: Go hard, Ease off, On track…" }, tone: { type: "string", enum: ["good", "watch", "bad"] }, stats: { type: "array", maxItems: 3, items: { type: "object", properties: { label: { type: "string" }, value: { type: "string" }, usual: { type: "string" }, good: { type: "boolean" } }, required: ["label", "value"], additionalProperties: false } }, items: { type: "array", maxItems: 6, description: "What's NEW for them, each a card on their Today screen with its own 2-week chart: a finding in their own data, research you found, something small to try, or a protocol. Put these on the morning or evening read (that's what they read) or on a research post.", items: { type: "object", properties: { type: { type: "string", enum: ["finding", "research", "try", "protocol"] }, title: { type: "string", description: "Under 10 words, plain: what it is." }, text: { type: "string", description: "1–3 plain sentences: what it found or what to do, and why it fits them. For try/protocol: exactly what to do, for how many days, what to watch." }, link: { type: "string", description: "The study or thread (https)." }, evidence: { type: "string", enum: ["strong", "some", "early"] }, metric: { type: "string", enum: ["sleep", "hrv", "rhr", "steps", "kcal", "protein"], description: "The number of theirs it's about — the app draws its last 14 days beside the card." } }, required: ["type", "title", "text"], additionalProperties: false } } }, required: ["kind", "title", "text"], additionalProperties: false } },
] as const;

/** healthos_post's write, if this message is one (checked; the Hub keeps it). */
export function mcpPost(m: Rpc, now: number, id: string): Post | null {
  if (m.method !== "tools/call" || m.params?.name !== "healthos_post") return null;
  const a = (m.params?.arguments ?? {}) as Record<string, unknown>;
  const kind = POST_KINDS.find((k) => k === a.kind), title = typeof a.title === "string" ? a.title.trim().slice(0, 120) : "", text = typeof a.text === "string" ? a.text.trim().slice(0, 12_000) : "";
  if (!kind || !title || !text) return null;
  return { id, at: now, kind, title, text, ...(typeof a.askId === "string" && a.askId ? { askId: a.askId.slice(0, 40) } : {}), ...(a.important === true ? { important: true } : {}), ...extras(a) };
}

const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);
/** PLAN 253: the verdict, its tone and up to 3 numbers, checked (anything malformed is left out, the post still goes). */
function extras(a: Record<string, unknown>): Pick<Post, "verdict" | "tone" | "stats" | "items"> {
  const verdict = str(a.verdict, 24), tone = a.tone === "good" || a.tone === "watch" || a.tone === "bad" ? a.tone : undefined;
  const stats = (Array.isArray(a.stats) ? a.stats : []).flatMap((x): PostStat[] => {
    const o = (x ?? {}) as Record<string, unknown>, label = str(o.label, 20), value = str(o.value, 14), usual = str(o.usual, 14);
    return label && value ? [{ label, value, ...(usual ? { usual } : {}), ...(typeof o.good === "boolean" ? { good: o.good } : {}) }] : [];
  }).slice(0, 3);
  const items = postItems(a.items);
  return { ...(verdict ? { verdict } : {}), ...(verdict && tone ? { tone } : {}), ...(stats.length ? { stats } : {}), ...(items.length ? { items } : {}) };
}
/** PLAN 259: up to 6 cards, each checked; a malformed one is left out. Links only http(s). */
export function postItems(v: unknown): PostItem[] {
  return (Array.isArray(v) ? v : []).flatMap((x): PostItem[] => {
    const o = (x ?? {}) as Record<string, unknown>, type = ITEM_TYPES.find((t) => t === o.type), title = str(o.title, 100), text = str(o.text, 600);
    if (!type || !title || !text) return [];
    const link = str(o.link, 500), evidence = o.evidence === "strong" || o.evidence === "some" || o.evidence === "early" ? o.evidence : undefined, metric = METRICS.find((m) => m === o.metric);
    return [{ type, title, text, ...(link && /^https?:\/\//.test(link) ? { link } : {}), ...(evidence ? { evidence } : {}), ...(metric ? { metric } : {}) }];
  }).slice(0, 6);
}

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const ok = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const err = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** The answer to one message; null for a notification (no answer). */
export function mcpAnswer(m: Rpc, snap: McpSnap | null, now: number): unknown | null {
  if (m.id === undefined && m.method?.startsWith("notifications/")) return null;
  switch (m.method) {
    case "initialize":
      return ok(m.id, { protocolVersion: typeof m.params?.protocolVersion === "string" ? m.params.protocolVersion : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "healthos", version: "1.0" },
        instructions: "HealthOS is the user's personal health app. Call healthos_today before answering questions about their health, habits or day; findings 'go with', they don't 'cause'. You are not their doctor. Connect what you see across all their data — sleep, HRV, food, drinks, caffeine, check-ins, notes, workouts, and the tasks and steps they worked on — and when there's a reason behind a number, say it. Research runs go wide: studies, threads and things to try, each linked." });
    case "ping": return ok(m.id, {});
    case "tools/list": return ok(m.id, { tools: MCP_TOOLS });
    case "tools/call": {
      const name = String(m.params?.name ?? ""), args = (m.params?.arguments ?? {}) as Record<string, unknown>;
      if (!snap && name !== "healthos_post") return ok(m.id, { content: [{ type: "text", text: "HealthOS hasn't sent anything yet — open the app once on the phone." }], isError: true });
      if (!snap) return mcpPost(m, now, "x") ? ok(m.id, { content: [{ type: "text", text: "Saved — it's on the user's Day screen in HealthOS." }] }) : err(m.id, -32602, "kind, title and text are needed");
      const age = Math.round((now - snap.at) / 60_000), stamp = `(from the app ${age < 2 ? "just now" : age < 120 ? `${age} min ago` : `${Math.round(age / 60)} h ago`})`;
      if (name === "healthos_today") {
        const sec = typeof args.section === "string" ? args.section.trim().toLowerCase() : "";
        let text = snap.context;
        if (sec) { const parts = snap.context.split(/\n(?=## )/); const hit = parts.filter((p) => p.split("\n")[0].toLowerCase().includes(sec)); text = hit.length ? hit.join("\n") : `No section with "${sec}". Sections: ${parts.map((p) => p.split("\n")[0]).join(" | ")}`; }
        const fresh = snap.fresh && (!sec || "new from the band".includes(sec) || /sleep|night|band|today/.test(sec)) ? `${snap.fresh}\n\n` : "";
        const today = new Date(now).toISOString().slice(0, 10), mine = (snap.posts ?? []).filter((p) => new Date(p.at).toISOString().slice(0, 10) === today);
        const said = !sec && mine.length ? `\n\n## Claude's posts today (don't repeat them)\n${mine.map((p) => `- ${new Date(p.at).toISOString().slice(11, 16)} UTC ${p.kind}: ${p.title}`).join("\n")}` : "";
        return ok(m.id, { content: [{ type: "text", text: `${stamp}\n${snap.noNight ? `${NO_NIGHT_YET}\n\n` : ""}${fresh}${text}${said}` }] });
      }
      if (name === "healthos_post" && snap.noNight && args.kind === "morning") return ok(m.id, { content: [{ type: "text", text: "Not saved: last night's sleep isn't in yet, so the morning read would describe the night before. Try again later." }], isError: true });
      if (name === "healthos_post") return mcpPost(m, now, "x") ? ok(m.id, { content: [{ type: "text", text: "Saved — it's on the user's Day screen in HealthOS." }] }) : err(m.id, -32602, "kind (morning | evening | week | research | answer | checkup), title and text are needed");
      if (name === "healthos_asks") { const open = (snap.asks ?? []).filter((x) => !x.done); return ok(m.id, { content: [{ type: "text", text: open.length ? open.map((x) => `- [askId ${x.id}] ${new Date(x.at).toISOString().slice(0, 16).replace("T", " ")}: ${x.text}`).join("\n") : "No open questions." }] }); }
      if (name === "healthos_notes") {
        const q = typeof args.query === "string" ? args.query.toLowerCase().split(/\W+/).filter((w) => w.length > 2) : [];
        const ns = snap.notes.filter((n) => !q.length || q.some((w) => n.text.toLowerCase().includes(w))).slice(0, 60);
        return ok(m.id, { content: [{ type: "text", text: `${stamp}\n${ns.length ? ns.map((n) => { const u = nowUntil(n); return `- ${new Date(n.at).toISOString().slice(0, 10)}: ${n.text}${u == null ? "" : now < u ? " [how they are now]" : " [how they felt then — passed, not now]"}`; }).join("\n") : "No notes match."}` }] });
      }
      return err(m.id, -32602, `no tool "${name}"`);
    }
    default: return m.id === undefined ? null : err(m.id, -32601, `method not found: ${m.method}`);
  }
}
