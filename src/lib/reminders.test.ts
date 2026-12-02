import { describe, expect, it } from "vitest";
import { nearReminders, reminderPushes, reminderWhen, type Reminder } from "./reminders";

const r = (id: string, day: string, timeMin: number | null = null, doneAt: string | null = null): Reminder => ({ id, text: id, day, timeMin, doneAt });
const T = "2026-12-02";

describe("reminders (PLAN 240 item 5: Tempo's, in HealthOS)", () => {
  it("due first (overdue, today's with no time, today's whose time came), then the week ahead; ticked and far ones left out", () => {
    const rs = [r("thu", "2026-12-03"), r("late", "2026-12-02", 900), r("now", "2026-12-02", 600), r("old", "2026-11-30"), r("bare", T), r("done", T, null, "x"), r("far", "2026-12-20")];
    expect(nearReminders(rs, T, 660).map((x) => x.id)).toEqual(["old", "bare", "now", "late", "thu"]);
  });
  it("says when", () => {
    expect([reminderWhen(r("a", "2026-12-01"), T), reminderWhen(r("b", T), T), reminderWhen(r("c", "2026-12-03"), T), reminderWhen(r("d", "2026-12-05"), T)]).toEqual(["overdue", "today", "tomorrow", "Sat"]);
  });
  it("pushes: a timed one at its time, one with no time at the day's start; past ones and other days left out", () => {
    const mid = (d: string) => new Date(`${d}T00:00:00`).getTime(), now = mid(T) + 600 * 60_000;
    const p = reminderPushes([r("t", T, 900), r("bare", T), r("tmr", "2026-12-03"), r("x", "2026-12-09", 600)], mid, now, [T, "2026-12-03"]);
    expect(p.map((x) => [x.id, (x.at - mid(T)) / 60_000])).toEqual([["t", 900], ["tmr", 1440 + 420]]);
  });
});
