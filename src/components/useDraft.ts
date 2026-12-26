/**
 * A day filled in before he asks (PLAN 265, part 3): what that weekday usually holds, drawn on the empty day itself, dashed,
 * until he says "Use this plan". Tap one to leave it out, drag one to another time. "Same as today" is the other way in.
 * Nothing is written before the tap, and the tap has one Undo.
 */
import { useMemo, useState } from "react";
import { plannedOn } from "../lib/blocks";
import { placeCopies, sameAsToday, usualDay, type CopyRow } from "../lib/daycopy";
import type { TempoItem } from "../lib/tempoday";
import { addDays } from "../lib/time";
import { DRAFT } from "./PlanGrid";
import { pastItems, useDay } from "./useDayMark";

const MORNING_ENDS = 12 * 60;
export type DraftKind = "same" | "usual";
type Mine = { view: string; /** undefined: not touched yet. null: "Start empty". */ kind?: DraftKind | null; flip: Set<string>; at: Record<string, number> };
export type Draft = ReturnType<typeof useDraft>;

export const usualFor = (day: string, there: TempoItem[], today: string) => usualDay(day, there, pastItems() ?? [], today);

export function useDraft({ view, today, nowMin, todays, there, dayEnd }: { view: string; today: string; nowMin: number; todays: TempoItem[]; there: TempoItem[] | null; dayEnd: number }) {
  useDay(); // tells when the days before are read
  const past = pastItems(), isToday = view === today;
  const [own, setMine] = useState<Mine>({ view, flip: new Set(), at: {} });
  const mine = own.view === view ? own : { view, flip: new Set<string>(), at: {} };
  const { same, usual } = useMemo(() => {
    const none = { same: [] as CopyRow[], usual: [] as CopyRow[] }, p = past ?? [];
    if (!there || view < today || view > addDays(today, 14)) return none;
    // today: only while the morning is still empty, and only what's still ahead
    if (isToday && (nowMin >= MORNING_ENDS || there.some((i) => i.start != null && !i.recurrenceId && i.kind === "task" && i.state !== "skipped"))) return none;
    const ahead = (l: CopyRow[]) => (isToday ? l.filter((r) => r.start >= nowMin) : l), yest = addDays(today, -1);
    return { same: ahead(isToday ? sameAsToday(p.filter((i) => i.day === yest), there, p.filter((i) => i.day !== yest)) : sameAsToday(todays, there, p)), usual: ahead(usualDay(view, there, p, today)) };
  }, [past, todays, there, view, today, isToday, nowMin]);

  const empty = !!there && view > today && plannedOn(there).length === 0;
  const kind = mine.kind !== undefined ? mine.kind : empty && usual.length >= 2 ? "usual" as const : null;
  const rows = kind === "same" ? same : kind === "usual" ? usual : [];
  const { items, out, put, left } = useMemo(() => {
    const none = { items: [] as TempoItem[], out: new Set<string>(), put: [] as { title: string; cat: string; start: number; dur: number }[], left: [] as string[] };
    if (!rows.length || !there) return none;
    const on = (r: CopyRow) => r.on !== mine.flip.has(r.title), block = (r: { title: string; cat: string; start: number; dur: number }): TempoItem => ({ id: DRAFT + r.title, title: r.title, category: r.cat, kind: "task", start: r.start, dur: r.dur, state: "planned", day: view });
    const picked = rows.filter(on), byHand = picked.filter((r) => mine.at[r.title] != null).map((r) => ({ ...r, start: mine.at[r.title] })), rest = picked.filter((r) => mine.at[r.title] == null);
    // the ones he put somewhere hold their place; the others go around them
    const a = placeCopies(byHand, there, 24 * 60), b = placeCopies(rest, [...there, ...a.put.map(block)], dayEnd), all = [...a.put, ...b.put].sort((x, y) => x.start - y.start), off = rows.filter((r) => !on(r));
    return { items: [...all, ...off].map(block), out: new Set(off.map((r) => DRAFT + r.title)), put: all, left: [...a.left, ...b.left] };
  }, [rows, there, mine.flip, mine.at, dayEnd, view]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = (id: string) => id.slice(DRAFT.length);
  return {
    kind: rows.length ? kind : null, same, usual, items, out, put, left,
    show: (k: DraftKind | null) => setMine({ view, kind: k, flip: new Set(), at: {} }),
    flip: (id: string) => { const f = new Set(mine.flip), t = name(id); if (!f.delete(t)) f.add(t); setMine({ ...mine, kind, flip: f }); },
    move: (id: string, min: number) => setMine({ ...mine, kind, at: { ...mine.at, [name(id)]: min } }),
  };
}
