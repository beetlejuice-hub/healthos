/**
 * Behind (PLAN 241; owner, 2 Dec: "somewhat plan the day and it reminding me if im behind"). For each block still ahead
 * today: a push 10 min after its start, sent by the server so it comes with the app closed. Starting the block (or the
 * day moving it) changes the list here and the plan is sent again, so a started block's push is gone. Kept on this phone,
 * like the timer's ping (push/timer), and added to the reminder plan (push/client syncPlan).
 */

import type { Reminder } from "./plan";

const KEY = "healthos.behind";
export const LATE_MIN = 10;
export type Ahead = { id: string; title: string; at: number };

const read = (): Ahead[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]") as Ahead[]; } catch { return []; } };
/** The blocks still ahead (start time as ms); true when that changed. */
export function setAhead(list: Ahead[]): boolean {
  const next = JSON.stringify(list);
  if (JSON.stringify(read()) === next) return false;
  try { if (list.length) localStorage.setItem(KEY, next); else localStorage.removeItem(KEY); } catch { /* private */ }
  return true;
}
const hm = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
/** The pushes still ahead: no blame, just where things are and the one tap that fixes it. */
export function behindReminders(now: number, list = read()): Reminder[] {
  return list.filter((a) => a.at + LATE_MIN * 60_000 > now).slice(0, 8).map((a) => ({
    at: a.at + LATE_MIN * 60_000, title: `${a.title} — not started yet`, body: `Planned for ${hm(a.at)}. Start it and the rest of the day moves to fit.`, url: "/#today", tag: `behind:${a.id}`,
  }));
}
