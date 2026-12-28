/** PLAN 267. Only fixed event names and per-day counts. Never read or save typed text. */
import { addDays, atMinute, localDay } from "./time";
import { storageKey } from "./store";
import type { Suggestion } from "./follow";
import type { ThingDay } from "./threethings";

type Event =
  | "today"
  | "plan"
  | "log"
  | "workout"
  | "insights"
  | "draft"
  | "sent"
  | "rescue"
  | "short"
  | "moved"
  | "evening"
  | "review"
  | "suggested"
  | "dismiss"
  | "undone"
  | "slow";
export type Counts = Partial<Record<Event, number>>;
export type Usage = { off?: boolean; days: Record<string, Counts>; trials: Record<string, Suggestion[]> };
const empty = (): Usage => ({ days: {}, trials: {} });
const key = () => storageKey() + ".loop";
export function readLoop(): Usage {
  try {
    const data = JSON.parse(localStorage.getItem(key()) ?? "null");
    if (data?.days && data.trials && typeof data.days === "object" && typeof data.trials === "object") {
      const oldest = addDays(localDay(Date.now()), -27);
      for (const day of Object.keys(data.days)) if (day < oldest || !data.days[day]) delete data.days[day];
      for (const day of Object.keys(data.trials)) if (day < oldest || !Array.isArray(data.trials[day])) delete data.trials[day];
      return data;
    }
  } catch {
    /* private browsing */
  }
  return empty();
}
export function writeLoop(data: Usage) {
  const oldest = addDays(localDay(Date.now()), -27);
  for (const map of [data.days, data.trials]) for (const day of Object.keys(map)) if (day < oldest) delete map[day];
  try {
    localStorage.setItem(key(), JSON.stringify(data));
  } catch {
    /* optional */
  }
}
export function hit(event: Event) {
  const data = readLoop();
  if (data.off) return;
  const day = localDay(Date.now()),
    row = (data.days[day] ??= {});
  row[event] = (row[event] ?? 0) + 1;
  writeLoop(data);
}
export function remember(id: Suggestion, day: string, on: boolean) {
  const data = readLoop();
  if (data.off) return;
  const kept = (data.trials[day] ?? []).filter((x) => x !== id);
  data.trials[day] = on ? [...kept, id] : kept;
  writeLoop(data);
}
/** Sunday through Saturday the report covers the seven days before Sunday. */
export function weekly(days: Usage["days"], today: string) {
  const end = addDays(today, -new Date(atMinute(today, 720)).getDay()),
    start = addDays(end, -7);
  const rows = Object.entries(days).filter(([day]) => day >= start && day < end);
  const n = (e: Event) => rows.reduce((s, [, row]) => s + (row[e] ?? 0), 0);
  const suggestions: string[] = [];
  if (n("draft") - n("sent") >= 2)
    suggestions.push("Keep unfinished Say it drafts when switching tabs. " + (n("draft") - n("sent")) + " more drafts started than sent.");
  if (n("slow") >= 2) suggestions.push("Offer recent entries as shortcuts. " + n("slow") + " Say it drafts took over 30 seconds to send.");
  if (n("rescue") > n("short") + n("moved"))
    suggestions.push(
      "Show the available time beside Save my day. You opened it " +
        n("rescue") +
        " times and chose a plan " +
        (n("short") + n("moved")) +
        " times.",
    );
  if (n("review") > n("evening")) suggestions.push("Try a shorter evening review. " + n("evening") + " saves from " + n("review") + " visits.");
  if (n("dismiss") > 0) suggestions.push("Let you choose a preferred time for suggestions. You dismissed " + n("dismiss") + ".");
  if (n("undone") > 0) suggestions.push("Highlight what will move before saving. You undid " + n("undone") + " changes.");
  if (rows.length >= 3) {
    if (n("today") && !n("plan"))
      suggestions.push("Try a small schedule preview on Today. You opened Today " + n("today") + " times and Plan never opened.");
    if (!n("insights")) suggestions.push("Surface one weekly finding on Today. Insights had no visits.");
    if (!n("review")) suggestions.push("Try moving the evening review earlier. It had no visits.");
    if (!n("sent")) suggestions.push("Try a one-tap repeat for common logs. Say it had no typed or dictated submissions.");
  }
  return { start, end: addDays(end, -1), active: rows.length, suggestions: suggestions.slice(0, 3) };
}

export function followUps(trials: Usage["trials"], days: ThingDay[], today: string) {
  return Object.entries(trials).flatMap(([start, ids]) => {
    if (addDays(start, 7) > today || addDays(start, 14) < today) return [];
    return ids.map((id) => {
      const measure = (a: string, b: string) => {
        const values = days
          .filter((d) => d.day >= a && d.day < b)
          .map((d) => (id === "move" ? d.steps : id === "protein" ? d.protein : d.asleepAt))
          .filter((v): v is number => v != null);
        if (values.length < 3) return null;
        return { avg: Math.round(values.reduce((a, b) => a + b, 0) / values.length), n: values.length };
      };
      const before = measure(addDays(start, -7), start),
        after = measure(start, addDays(start, 7));
      const title = { move: "Walk", protein: "Lunch prep", night: "Wind-down" }[id];
      if (!before || !after) return title + " from " + start + " · too few logged days to compare the two weeks.";
      const diff = after.avg - before.avg;
      const change =
        id === "night"
          ? Math.abs(diff) + " min " + (diff > 0 ? "later" : "earlier")
          : (diff > 0 ? "+" : "") + diff + (id === "move" ? " steps" : " g protein") + " per day";
      return (
        title +
        " · " +
        (diff === 0 ? "no change" : change) +
        " in the week from " +
        start +
        " vs the week before (" +
        after.n +
        " vs " +
        before.n +
        " days). Other things can change too."
      );
    });
  });
}
