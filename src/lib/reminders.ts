/**
 * Tempo's reminders, in HealthOS (PLAN 240 item 5; owner, 2 Dec: "do 4" — "Reminders (6 in use) and planning tomorrow /
 * the week"). Tempo's rules, copied (Tempo lib/reminders): a reminder is not a block — a day, maybe a time, no length,
 * never on the day's line. On its day (and time) it's due; ticked is done; "tomorrow" moves its day. Pure.
 */

import { addDays } from "./time";

export type Reminder = { id: string; text: string; day: string; timeMin: number | null; doneAt: string | null };

export const reminderOf = (r: Record<string, unknown>): Reminder => ({
  id: String(r.id), text: String(r.text ?? ""), day: String(r.day), timeMin: typeof r.time_min === "number" ? r.time_min : null, doneAt: (r.done_at as string | null) ?? null,
});

const order = (a: Reminder, b: Reminder) => a.day.localeCompare(b.day) || (a.timeMin ?? -1) - (b.timeMin ?? -1);
const isDue = (r: Reminder, today: string, nowMin: number) => !r.doneAt && (r.day < today || (r.day === today && (r.timeMin === null || r.timeMin <= nowMin)));

/** What shows on Today: due ones first (oldest first), then the rest of the next `days`, soonest first. */
export function nearReminders(rs: Reminder[], today: string, nowMin: number, days = 7): Reminder[] {
  const until = addDays(today, days);
  const due = rs.filter((r) => isDue(r, today, nowMin)).sort(order);
  return [...due, ...rs.filter((r) => !r.doneAt && !isDue(r, today, nowMin) && r.day <= until).sort(order)];
}
export const dueCount = (rs: Reminder[], today: string, nowMin: number) => rs.filter((r) => isDue(r, today, nowMin)).length;

/** "overdue", "today", "tomorrow", "Thu" — the small label for its day. */
export function reminderWhen(r: Reminder, today: string): string {
  if (r.day < today) return "overdue";
  if (r.day === today) return "today";
  if (r.day === addDays(today, 1)) return "tomorrow";
  return new Date(`${r.day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short" });
}

/** Pushes for the reminders still ahead in the next two days: a timed one at its time, one with no time at the day's
 *  start (Tempo, 20 Oct: "it should sit on the phone from the morning"). `midnight(day)` is that day's 00:00 in ms. */
export function reminderPushes(rs: Reminder[], midnight: (day: string) => number, now: number, days: string[], dayStart = 7 * 60) {
  return rs.filter((r) => !r.doneAt && days.includes(r.day)).map((r) => ({ id: r.id, text: r.text, at: midnight(r.day) + (r.timeMin ?? dayStart) * 60_000 })).filter((p) => p.at > now);
}
