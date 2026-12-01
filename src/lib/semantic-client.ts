/**
 * The sentence model, from the page (PLAN 230): a Web Worker made on first use (src/workers/embed.worker.ts), note
 * vectors kept on this phone (localStorage, by text), and a hook that gives each note's closeness to what's typed —
 * or null while the model loads, offline, or if it can't run here (the word search carries on alone).
 */

import { useEffect, useState } from "react";
import { cosine } from "./semantic";
import type { Note } from "./notes";

const KEY = "healthos.noteVecs", MAX = 400;
let worker: Worker | null = null, broken = false, seq = 1;
const waiting = new Map<number, { ok: (v: number[][]) => void; no: (e: string) => void }>();
let cache: Record<string, number[]> | null = null;
const vecs = () => (cache ??= (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number[]>; } catch { return {}; } })());
const keep = () => { try { const c = vecs(), ks = Object.keys(c); if (ks.length > MAX) for (const k of ks.slice(0, ks.length - MAX)) delete c[k]; localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* full or private */ } };

function embed(texts: string[]): Promise<number[][]> {
  if (broken || typeof Worker === "undefined") return Promise.reject(new Error("no model here"));
  if (!worker) {
    try { worker = new Worker(new URL("../workers/embed.worker.ts", import.meta.url), { type: "module" }); } catch { broken = true; return Promise.reject(new Error("no worker")); }
    worker.onmessage = (e: MessageEvent<{ id: number; vecs?: number[][]; error?: string }>) => {
      const w = waiting.get(e.data.id); if (!w) return; waiting.delete(e.data.id);
      if (e.data.vecs) w.ok(e.data.vecs); else { broken = true; w.no(e.data.error ?? "failed"); }
    };
    worker.onerror = () => { broken = true; for (const w of waiting.values()) w.no("worker failed"); waiting.clear(); };
  }
  const id = seq++;
  return new Promise((ok, no) => { waiting.set(id, { ok, no }); worker!.postMessage({ id, texts }); });
}

/** Each note's cosine with what's typed (3+ characters, after a short pause); null until the model answers. */
export function useMeaning(query: string, notes: Note[]): Map<string, number> | null {
  const [cos, setCos] = useState<Map<string, number> | null>(null);
  const q = query.trim();
  useEffect(() => {
    if (q.length < 3 || broken) { setCos(null); return; }
    let live = true;
    const t = setTimeout(async () => {
      try {
        const c = vecs(), missing = [...new Set(notes.map((n) => n.text).filter((x) => !c[x]))];
        for (let i = 0; i < missing.length; i += 16) { const part = missing.slice(i, i + 16), out = await embed(part); part.forEach((x, k) => { c[x] = out[k]; }); }
        if (missing.length) keep();
        const [qv] = await embed([q]);
        if (live) setCos(new Map(notes.filter((n) => c[n.text]).map((n) => [n.id, cosine(qv, c[n.text])])));
      } catch { if (live) setCos(null); }
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [q, notes]);
  return cos;
}
