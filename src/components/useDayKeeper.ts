/**
 * The day's quiet jobs (PLAN 258), app-wide now that the day has its own page: they ran inside Today's day card, so they
 * stopped whenever Today wasn't open. The running block's timer ping (PLAN 238), the push 10 min after a block's start
 * when it hasn't started (PLAN 241), reminders' pushes (PLAN 240) and the morning routine placed at waking (PLAN 250).
 */
import { useEffect } from "react";
import { useBand } from "../lib/band-client";
import { morningPlace } from "../lib/startnext";
import { setAhead } from "../lib/push/behind";
import { syncPlan } from "../lib/push/client";
import { setRemind } from "../lib/push/remind";
import { setMeals } from "../lib/push/meals";
import { setTimer } from "../lib/push/timer";
import { reminderPushes } from "../lib/reminders";
import { onBreak, timerOf } from "../lib/tasklog";
import { tempoMorningFirst, useTempoDay } from "../lib/tempo-client";
import { addDays, localDay } from "../lib/time";

const MIN = 60_000, MORNING_KEY = "healthos.morning.placed";

export function useDayKeeper(now: number) {
  const t = useTempoDay(), band = useBand().data;
  const day = localDay(now), nowMin = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const dayStart = new Date(`${day}T00:00:00`).getTime();
  const sleep = (band?.sleep ?? []).filter((x) => !x.nap && x.end > dayStart - 6 * 3600_000 && x.end <= now).sort((a, b) => b.end - a.end)[0];
  const wakeMin = sleep && sleep.end > dayStart ? Math.round((sleep.end - dayStart) / MIN) : null;

  // the morning routine first, once a day, when the band says you're up; moved by hand after that, it stays put
  useEffect(() => {
    if (t.status !== "ok" || wakeMin == null) return;
    try { if (localStorage.getItem(MORNING_KEY) === day) return; localStorage.setItem(MORNING_KEY, day); } catch { /* private */ }
    const p = morningPlace(t.items, wakeMin, nowMin);
    if (p) void tempoMorningFirst(p.item, p.at).catch(() => undefined);
  }, [t.status, wakeMin, day, Math.floor(nowMin / 5)]); // eslint-disable-line react-hooks/exhaustive-deps

  // the running block's ping when its time is up
  const running = t.items.find((i) => i.state === "running" && !i.alongside) ?? t.items.find((i) => i.state === "running");
  const intervals = t.intervals ?? [];
  const timer = running ? timerOf(running, intervals, now, !!running.openEnded) : null;
  const paused = running ? onBreak(running, intervals) : null;
  const pingAt = timer && !paused ? now + Math.max(0, timer.left) * MIN : null;
  useEffect(() => {
    if (t.status !== "ok") return;
    const next = running && pingAt != null && timer && timer.left > 0 ? { at: Math.round(pingAt / MIN) * MIN, title: running.title, min: timer.total } : null;
    if (setTimer(next)) void syncPlan(true).catch(() => undefined);
  }, [t.status, running?.id, running?.dur, pingAt != null ? Math.round(pingAt / (5 * MIN)) : null, !!paused]); // eslint-disable-line react-hooks/exhaustive-deps

  // the blocks still ahead: a push 10 min after one's start if it hasn't started
  const aheadKey = t.items.filter((i) => i.state === "planned" && i.start != null && i.kind !== "buffer" && !i.alongside).map((i) => `${i.id}@${i.start}`).join();
  useEffect(() => {
    if (t.status !== "ok") return;
    const list = t.items.filter((i) => i.state === "planned" && i.start != null && i.kind !== "buffer" && !i.alongside && i.start + 10 > nowMin)
      .sort((a, b) => a.start! - b.start!).map((i) => ({ id: i.id, title: i.title, at: dayStart + i.start! * MIN }));
    if (setAhead(list)) void syncPlan(true).catch(() => undefined);
  }, [aheadKey, t.status, Math.floor(nowMin / 10)]); // eslint-disable-line react-hooks/exhaustive-deps

  // today's blocks, so the stack's reminder comes in the lunch break (PLAN 261)
  const mealKey = t.items.filter((i) => i.start != null && i.kind !== "buffer").map((i) => `${i.title}@${i.start}+${i.dur}`).join();
  useEffect(() => {
    if (t.status !== "ok") return;
    const blocks = t.items.filter((i) => i.start != null && i.kind !== "buffer").map((i) => ({ title: i.title, start: i.start!, dur: i.dur, kind: i.kind }));
    if (setMeals({ day, blocks })) void syncPlan(true).catch(() => undefined);
  }, [mealKey, t.status, day]); // eslint-disable-line react-hooks/exhaustive-deps

  // reminders, today's and tomorrow's
  const remKey = (t.reminders ?? []).map((r) => `${r.id}${r.day}${r.timeMin}${r.doneAt ? 1 : 0}`).join();
  useEffect(() => {
    if (t.status !== "ok") return;
    const list = reminderPushes(t.reminders ?? [], (d) => new Date(`${d}T00:00:00`).getTime(), Date.now(), [day, addDays(day, 1)]);
    if (setRemind(list)) void syncPlan(true).catch(() => undefined);
  }, [remKey, t.status, day]); // eslint-disable-line react-hooks/exhaustive-deps
}
