/**
 * Flow per block (PLAN 233, idea 4): how much of a block was the block — the share of it not on the phone, minus 5 points
 * for each time the phone was picked up in it (each pick-up costs focus beyond its own minutes). Only for blocks of 15
 * minutes or more that are work (the ones asked "how's your head?"), and only when the phone is tracked: no data, no
 * number. Pure.
 */

import { askOf, type Block } from "./dayline";
import type { PhoneSession } from "./phone";

const MIN = 60_000;

export function flowOf(b: Block, phone: PhoneSession[] | null, now: number): number | null {
  if (!phone || b.state === "plan" || b.state === "skipped" || askOf(b) !== "focus") return null;
  const to = b.to ?? now, len = (to - b.from) / MIN;
  if (len < 15) return null;
  let on = 0, picks = 0;
  for (const s of phone) { const a = Math.max(b.from, s.from), z = Math.min(to, s.to ?? now); if (z > a) { on += (z - a) / MIN; picks++; } }
  return Math.max(0, Math.round(100 * (1 - on / len) - 5 * picks));
}
