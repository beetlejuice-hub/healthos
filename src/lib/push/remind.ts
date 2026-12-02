/**
 * Tempo's reminders as pushes (PLAN 240 item 5): at a timed one's time, a bare one at the day's start — sent by the
 * server with the rest of the plan (push/client syncPlan), so they come with the app closed. Kept on this phone like the
 * behind pushes (push/behind); Today sets them when the reminders change.
 */

import type { Reminder } from "./plan";

const KEY = "healthos.remind";
export type RemindPush = { id: string; text: string; at: number };

const read = (): RemindPush[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]") as RemindPush[]; } catch { return []; } };
/** The reminder pushes still ahead; true when that changed. */
export function setRemind(list: RemindPush[]): boolean {
  const next = JSON.stringify(list);
  if (JSON.stringify(read()) === next) return false;
  try { if (list.length) localStorage.setItem(KEY, next); else localStorage.removeItem(KEY); } catch { /* private */ }
  return true;
}
export function remindPushes(now: number, list = read()): Reminder[] {
  return list.filter((r) => r.at > now).slice(0, 6).map((r) => ({ at: r.at, title: "Reminder", body: r.text.slice(0, 240), url: "/#today", tag: `remind:${r.id}` }));
}
