/**
 * What he worked on, for Claude (PLAN 255; owner, 5 Dec: "ai should take a look of what i was doing (big task and steps
 * too), and connect if theres a reason"). The last week of Tempo blocks — when they really ran, how long against the
 * plan, the steps ticked and not, his notes — as plain lines under one heading, so a Claude run can put them next to
 * sleep, HRV, mood and food. Pure: the snapshot code reads the rows and calls this.
 */

import type { TempoItem } from "./tempoday";
import { addDays } from "./time";

const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.round(m % 60)).padStart(2, "0")}`;
const clock = (iso: string) => { const d = new Date(iso); return hm(d.getHours() * 60 + d.getMinutes()); };
const dayLabel = (day: string, today: string) => (day === today ? "Today" : day === addDays(today, -1) ? "Yesterday" : new Date(`${day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }));

/** One block as a line: when, what, how it went, its steps and note. */
export function workedLine(i: TempoItem): string {
  const ran = i.actualStart ? Math.round(((i.actualEnd ? new Date(i.actualEnd).getTime() : Date.now()) - new Date(i.actualStart).getTime()) / 60_000) : null;
  const when = i.actualStart ? `${clock(i.actualStart)}–${i.actualEnd ? clock(i.actualEnd) : "now"}` : i.start != null ? `${hm(i.start)} (planned)` : "no set time";
  const how = i.state === "done" ? `done, ${ran ?? i.dur} min${i.planDur && ran != null && Math.abs(ran - i.planDur) >= 10 ? ` of ${i.planDur} planned` : ""}`
    : i.state === "running" ? `going, ${ran ?? 0} min so far` : i.state === "skipped" ? "skipped" : `planned, ${i.dur} min`;
  const st = i.steps ?? [], ticked = st.filter((s) => s.done).length;
  const steps = st.length ? ` — steps ${ticked}/${st.length}: ${st.slice(0, 8).map((s) => `${s.done ? "✓" : "·"} ${s.t.slice(0, 50)}`).join("; ")}${st.length > 8 ? "; …" : ""}` : "";
  const note = i.notes ? ` — note: "${i.notes.replace(/\s+/g, " ").slice(0, 100)}"` : "";
  return `- ${when} ${i.title} (${i.category || "other"}${i.recurrenceId ? ", habit" : ""}; ${how})${steps}${note}`;
}

/** The section, newest day first; empty when there's nothing. */
export function workedOnSection(items: TempoItem[], today: string, days = 7, max = 90): string {
  const from = addDays(today, -(days - 1));
  const real = items.filter((i) => i.kind !== "buffer" && i.day && i.day >= from && i.day <= today && !(i.day < today && i.state === "planned"));
  if (!real.length) return "";
  const byDay = new Map<string, TempoItem[]>();
  for (const i of real) byDay.set(i.day!, [...(byDay.get(i.day!) ?? []), i]);
  const at = (i: TempoItem) => (i.actualStart ? new Date(i.actualStart).getHours() * 60 + new Date(i.actualStart).getMinutes() : i.start ?? 9999);
  const out: string[] = [];
  for (const d of [...byDay.keys()].sort().reverse()) {
    const xs = byDay.get(d)!.sort((a, b) => at(a) - at(b));
    const done = xs.filter((i) => i.state === "done").length, skipped = xs.filter((i) => i.state === "skipped").length;
    out.push(`${dayLabel(d, today)} (${d}): ${done} done${skipped ? `, ${skipped} skipped` : ""}`, ...xs.map(workedLine));
  }
  return `## What they worked on (Tempo blocks: big tasks and their steps, last ${days} days)\nPut these next to their sleep, HRV, mood, food and training — a late or long work block, a skipped workout or a big task left half done can be the reason behind a number. Say a link only when the days back it ('goes with', not 'causes').\n${out.slice(0, max).join("\n")}${out.length > max ? "\n- …" : ""}`;
}
