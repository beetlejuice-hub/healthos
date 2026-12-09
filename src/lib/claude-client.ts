/**
 * HealthOS in Claude, the app's side (PLAN 233): the connector link (made in Settings → Claude), and the snapshot it
 * serves — the same context the in-app AI gets, and his notes — left on the server when the app opens and every
 * 10 minutes while it's open (only once a link exists).
 */

import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "./supabase";
import { getState } from "./store";
import type { Ask, Post } from "./mcp";

type State = { key: boolean | null; at: number | null; off: boolean };
let state: State = { key: null, at: null, off: false };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };

async function api<T>(op: string, body?: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(`/api/claude/${op}`, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", ...(data.session ? { authorization: `Bearer ${data.session.access_token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (r.status === 503) { set({ off: true }); throw new Error(j.error ?? "not set up on the server"); }
  if (!r.ok) throw new Error(j.error ?? `server answered ${r.status}`);
  return j;
}

/** A link was made from this phone: only then does the app keep the snapshot fresh (no calls for anyone else). */
const FLAG = "healthos.claude";
const flag = (on: boolean) => { try { if (on) localStorage.setItem(FLAG, "1"); else localStorage.removeItem(FLAG); } catch { /* private */ } };
const flagged = () => { try { return localStorage.getItem(FLAG) === "1"; } catch { return false; } };

export async function refreshClaude(): Promise<void> { try { const s = await api<{ key: boolean; at: number | null }>("status"); set({ key: !!s.key, at: s.at ?? null }); flag(!!s.key); } catch { /* offline */ } }
export async function newClaudeLink(): Promise<string> { const r = await api<{ url: string }>("key", {}); set({ key: true }); flag(true); await sendClaudeSnap(); return r.url; }

export async function sendClaudeSnap(): Promise<void> {
  const st = getState();
  const notes = st.entries.flatMap((e) => (e.kind === "notice" ? [{ at: e.at, text: e.text }] : e.kind === "feel" && e.note ? [{ at: e.at, text: e.note }] : [])).sort((a, b) => b.at - a.at).slice(0, 300);
  const { contextNow } = await import("./ai/client"); // the AI's context code, only when there's something to send
  // PLAN 255: what he worked on (big tasks and their steps), so a run can connect it to the rest
  let worked = "";
  try {
    const [{ loadWorkedOn }, { workedOnSection }, { localDay }] = await Promise.all([import("./tempo-client"), import("./workedon"), import("./time")]);
    const items = await loadWorkedOn();
    if (items) worked = workedOnSection(items, localDay(Date.now()));
  } catch { /* no Tempo: the rest still goes */ }
  // PLAN 259: what the app found lately, for the next read to carry
  let news = "";
  try {
    const { feedOf, whatsNew } = await import("./feed");
    const now = Date.now();
    news = whatsNew(feedOf({ posts: [], researched: st.ai.researched ?? [], inbox: st.ai.inbox ?? [], experiments: st.ai.experiments, seen: [], now }), now);
  } catch { /* the rest still goes */ }
  await api("snap", { context: `${contextNow(st, Date.now(), { slim: false, todaySoFar: true })}${worked ? `\n\n${worked}` : ""}${news ? `\n\n${news}` : ""}`, notes });
  set({ at: Date.now() });
}

export function useClaude(): State { return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state); }

/** In the App: once a link exists, keep the snapshot fresh while the app is open. */
export function useClaudeSnap(signedIn: boolean): void {
  useEffect(() => {
    if (!signedIn || !flagged()) return;
    let live = true;
    const go = () => { if (live && state.key && document.visibilityState === "visible") void sendClaudeSnap().catch(() => null); };
    void refreshClaude().then(() => setTimeout(go, 20_000));
    const t = setInterval(go, 10 * 60_000);
    document.addEventListener("visibilitychange", go);
    return () => { live = false; clearInterval(t); document.removeEventListener("visibilitychange", go); };
  }, [signedIn]);
}

/* ------------------------------------------------------------------ what Claude posts back (PLAN 234) */

type Posts = { posts: Post[]; asks: Ask[]; loaded: boolean };
let posts: Posts = { posts: [], asks: [], loaded: false };
const psubs = new Set<() => void>();
const pset = (p: Partial<Posts>) => { posts = { ...posts, ...p }; psubs.forEach((f) => f()); };

export async function refreshPosts(): Promise<void> { if (!flagged()) return; try { const d = await api<{ posts: Post[]; asks: Ask[] }>("posts"); pset({ posts: d.posts ?? [], asks: d.asks ?? [], loaded: true }); } catch { /* offline */ } }
export async function askClaude(text: string): Promise<void> { const d = await api<{ asks: Ask[] }>("ask", { text }); pset({ asks: d.asks ?? [] }); }

/** Claude's posts and his open questions: pulled on open, when the app comes back, every 10 minutes. */
export function useClaudePosts(): Posts {
  const s = useSyncExternalStore((f) => { psubs.add(f); return () => psubs.delete(f); }, () => posts);
  useEffect(() => {
    const go = () => { if (document.visibilityState === "visible") void refreshPosts(); };
    go();
    const t = setInterval(go, 10 * 60_000);
    document.addEventListener("visibilitychange", go);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", go); };
  }, []);
  return s;
}
export const claudeLinked = () => flagged();

/** The bridge (PLAN 236): is his Mac answering, and its install command (a new link replaces the old). */
export async function bridgeStatus(): Promise<{ at: number | null; alive: boolean }> { return api("bridge"); }
export async function newBridgeLink(): Promise<{ link: string; cmd: string }> { return api("bridgekey", {}); }
