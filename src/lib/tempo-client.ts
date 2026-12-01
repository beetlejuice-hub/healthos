/**
 * Tempo, read from HealthOS (PLAN 230). Tempo is its own Supabase project, so HealthOS keeps a second client with its own
 * sign-in (Settings → Tempo), stored apart from HealthOS's. Its key is Tempo's public one (in Tempo's own bundle); his
 * rows stay his through Tempo's row level security. Read-only: today's blocks, refreshed every 2 minutes while open.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { fromRow, type TempoItem } from "./tempoday";
import { localDay } from "./time";

export const TEMPO = {
  url: import.meta.env.VITE_TEMPO_URL || "https://kimgduafvfmyrgxskqiu.supabase.co",
  key: import.meta.env.VITE_TEMPO_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtpbWdkdWFmdmZteXJneHNrcWl1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODg5NDcyMzksImV4cCI6MjEwNDUyMzIzOX0.QVBILk-2pp1aEhxyw6JZVxPT4CQBnVZHMjcedvb8yw8",
  app: "https://tempo.lukacsarnold9.workers.dev",
  everyMs: 120_000,
} as const;

let client: SupabaseClient | null = null;
const tempo = () => (client ??= createClient(TEMPO.url, TEMPO.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "healthos.tempo-auth", detectSessionInUrl: false } }));

export type TempoDayState = { status: "off" | "loading" | "ok" | "error"; email?: string; items: TempoItem[]; at?: number; error?: string };
let state: TempoDayState = { status: "loading", items: [] };
const subs = new Set<(s: TempoDayState) => void>();
const set = (s: TempoDayState) => { state = s; subs.forEach((f) => f(s)); };

export async function refreshTempo(now = Date.now()): Promise<void> {
  const { data: { session } } = await tempo().auth.getSession();
  if (!session) { set({ status: "off", items: [] }); return; }
  const { data, error } = await tempo().from("items").select("id,title,category,kind,start_min,dur_min,state,alongside,open_ended,actual_start").eq("day", localDay(now));
  if (error) { set({ ...state, status: "error", email: session.user.email, error: error.message }); return; }
  set({ status: "ok", email: session.user.email, items: (data ?? []).map((r) => fromRow(r as Record<string, unknown>)), at: now });
}

export async function signInTempo(email: string, password: string): Promise<string | null> {
  const { error } = await tempo().auth.signInWithPassword({ email, password });
  if (error) return error.message;
  await refreshTempo();
  return null;
}

export async function signOutTempo(): Promise<void> { await tempo().auth.signOut(); set({ status: "off", items: [] }); }

/** Today's Tempo blocks; fetched on first use, every 2 minutes and when the app comes back. */
export function useTempoDay(): TempoDayState {
  const [s, setS] = useState(state);
  useEffect(() => {
    subs.add(setS);
    const go = () => { if (document.visibilityState === "visible") void refreshTempo().catch((e) => set({ ...state, status: "error", error: String(e) })); };
    go();
    const t = setInterval(go, TEMPO.everyMs);
    document.addEventListener("visibilitychange", go);
    return () => { subs.delete(setS); clearInterval(t); document.removeEventListener("visibilitychange", go); };
  }, []);
  return s;
}
