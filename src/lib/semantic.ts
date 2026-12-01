/**
 * Notes by meaning, blended with the word search (PLAN 230; owner, 1 Dec: transformers.js — yes). The word search
 * (lib/notes) knows states and words; the sentence model knows meaning ("feeling flat" ~ "showering makes me refresh
 * mentally" with no word in common). A note comes up when the words found it or the meaning is close enough (cosine
 * 0.42+); the order adds both. The model is an extra: without it (offline, still loading) the word search stands alone.
 * Pure.
 */

import { searchNotes, type Hit, type Note } from "./notes";

export const SEM = { minCos: 0.42, base: 0.3, weight: 8 } as const;

export const cosine = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < a.length && i < b.length; i++) s += a[i] * b[i]; return s; };

/** The word search's hits and the meaning's, as one list, best first. `cos`: note id → cosine with what's typed. */
export function blend(query: string, notes: Note[], cos: Map<string, number> | null, limit = 4): Hit[] {
  const words = searchNotes(query, notes, { limit: 20 });
  if (!cos) return words.slice(0, limit);
  const by = new Map(words.map((h) => [h.id, h]));
  const out: Hit[] = [];
  for (const n of notes) {
    if (n.text.trim().toLowerCase() === query.trim().toLowerCase()) continue;
    const w = by.get(n.id), c = cos.get(n.id) ?? 0;
    if (!w && c < SEM.minCos) continue;
    out.push({ ...(w ?? { ...n, shared: [], score: 0 }), score: (w?.score ?? 0) + Math.max(0, c - SEM.base) * SEM.weight });
  }
  return out.sort((a, b) => b.score - a.score || b.at - a.at).slice(0, limit);
}
