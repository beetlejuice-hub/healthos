/**
 * The task timer's ping (PLAN 238; owner, 2 Dec: "i should be able to set at least timer for when i start a new task").
 * When a running block's time is up, a notification — sent by the server, so it comes with the app closed. Kept on this
 * phone and added to the reminder plan (push/client syncPlan). One at a time: the running block's.
 */

import type { Reminder } from "./plan";

const KEY = "healthos.timer";
export type Timer = { at: number; title: string; min: number };

export function timerNow(): Timer | null { try { return JSON.parse(localStorage.getItem(KEY) ?? "null") as Timer | null; } catch { return null; } }
export function setTimer(t: Timer | null): boolean {
  const was = JSON.stringify(timerNow()), next = JSON.stringify(t);
  if (was === next) return false;
  try { if (t) localStorage.setItem(KEY, next); else localStorage.removeItem(KEY); } catch { /* private */ }
  return true;
}
/** The ping as a reminder, while it's still ahead. */
export function timerReminder(now: number): Reminder | null {
  const t = timerNow();
  return t && t.at > now - 60_000 ? { at: t.at, title: `Time's up: ${t.title}`, body: `${t.min} min — Done, keep going, or +10?`, url: "/#today", tag: "timer" } : null;
}
