/**
 * Missed (PLAN 240 item 4; owner, 2 Dec: "do 4" — "Missed blocks (red, then move / skip / tomorrow) and the end-of-day
 * rollover of what's left"). Tempo's rule (lib/lateness): a planned block whose time has fully passed without a start is
 * missed — a fixed one (locked: an event, it happens either way) never is. Earlier days' leftovers (a one-off block left
 * planned) come with it, newest first, so nothing silently stays behind on a day that's gone. Habits' copies from earlier
 * days don't: tomorrow has its own. Pure.
 */

import type { TempoItem } from "./tempoday";

export type MissedRow = TempoItem & { from: "today" | "before" };

export function missedOf(items: TempoItem[], left: TempoItem[], nowMin: number, today: string): MissedRow[] {
  const mine = items.filter((i) => i.state === "planned" && i.start != null && i.kind === "task" && !i.locked && !i.alongside && i.start + i.dur <= nowMin)
    .sort((a, b) => b.start! - a.start!).map((i): MissedRow => ({ ...i, from: "today" }));
  const before = left.filter((i) => i.state === "planned" && i.start != null && i.kind === "task" && !i.locked && !i.recurrenceId && !!i.day && i.day < today)
    .sort((a, b) => (b.day! + String(b.start).padStart(4, "0")).localeCompare(a.day! + String(a.start).padStart(4, "0"))).map((i): MissedRow => ({ ...i, from: "before" }));
  return [...mine, ...before];
}
