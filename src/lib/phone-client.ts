/**
 * The phone, the app's side (PLAN 232): the Shortcut's key, the opens and closes it posted (pulled on open, when the app
 * comes back, and every 2 minutes while open), the pack a nudge may use (his "what helps" words, his line, the running
 * block) sent when it changes, and "not now" / "on purpose" (quiet until).
 */

import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "./supabase";
import type { PhoneEv } from "./phone";

type State = { evs: PhoneEv[]; key: boolean | null; quiet: number | null; off: boolean };
let state: State = { evs: [], key: null, quiet: null, off: false };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };

async function api<T>(op: string, body?: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const r = await fetch(`/api/phone/${op}`, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", ...(data.session ? { authorization: `Bearer ${data.session.access_token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (r.status === 503) { set({ off: true }); throw new Error(j.error ?? "the phone isn't set up on the server"); }
  if (!r.ok) throw new Error(j.error ?? `server answered ${r.status}`);
  return j;
}

export async function refreshPhone(): Promise<void> {
  try { const d = await api<{ evs: PhoneEv[]; key: boolean; quiet: number | null }>("data"); set({ evs: d.evs ?? [], key: !!d.key, quiet: d.quiet ?? null }); } catch { /* offline / not set up */ }
}

export async function newPhoneKey(): Promise<{ key: string; url: string }> { const r = await api<{ key: string; url: string }>("key", {}); set({ key: true }); return r; }
export async function phoneQuiet(until: number): Promise<void> { set({ quiet: until }); await api("quiet", { until }).catch(() => null); }

let lastPack = "";
/** What a nudge may say; sent only when it changed. */
export async function sendPhonePack(p: { helps: string[]; line: number; block: string | null }): Promise<void> {
  const body = { ...p, tz: -new Date().getTimezoneOffset() / 60 }, k = JSON.stringify(body);
  if (k === lastPack || !state.key) return;
  lastPack = k;
  await api("pack", body).catch(() => { lastPack = ""; });
}

export function usePhone(): State {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
  useEffect(() => {
    const go = () => { if (document.visibilityState === "visible") void refreshPhone(); };
    go();
    const t = setInterval(go, 120_000);
    document.addEventListener("visibilitychange", go);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", go); };
  }, []);
  return s;
}

/** Focus mode (PLAN 233, idea 9): until when a feed opened gets the nudge at once ("you're in focus"). null: off. */
export async function setPhoneFocus(until: number | null): Promise<void> {
  if (!state.key) return;
  await api("focus", { until }).catch(() => null);
}
