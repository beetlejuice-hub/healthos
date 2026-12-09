/**
 * Today's one line about the day (PLAN 258): the day itself moved to Plan, so Today only says what's on now or next
 * and opens Plan. Nothing when Tempo isn't linked.
 */
import { colorOf } from "../lib/dial";
import { nowCard, short } from "../lib/blocks";
import { go } from "../lib/nav";
import { timerOf } from "../lib/tasklog";
import { useTempoDay } from "../lib/tempo-client";

const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function PlanLine({ now }: { now: number }) {
  const t = useTempoDay();
  if (t.status !== "ok") return null;
  const d = new Date(now), nowMin = d.getHours() * 60 + d.getMinutes();
  const c = nowCard(t.items, nowMin);
  let label: string, title: string, sub: string, color = "var(--c-ink-2)";
  if (c.k === "free") { label = "Plan"; title = "Nothing else with a time today"; sub = "Open your day"; }
  else {
    const it = c.item;
    color = colorOf({ cat: it.category ?? "", title: it.title, state: "plan" });
    title = it.title;
    if (c.k === "running") {
      const tm = timerOf(it, t.intervals ?? [], now, !!it.openEnded);
      label = "Now"; sub = tm ? (tm.left >= 0 ? `${short(tm.left)} left` : `${short(-tm.left)} over`) : "running";
    } else if (c.k === "due") { label = "Due"; sub = c.late > 1 ? `${hm(it.start!)} · ${short(c.late)} ago` : `now · ${hm(it.start!)}`; }
    else { label = "Next"; sub = `${hm(it.start!)} · in ${short(c.inMin)}`; }
  }
  return (
    <button type="button" className="planline" style={{ "--c": color } as React.CSSProperties} onClick={() => go("plan")} aria-label={`${label}: ${title}, ${sub}. Open Plan`}>
      <span className="pl-k">{label}</span>
      <span className="pl-t"><b>{title}</b><small>{sub}</small></span>
      <span className="pl-go" aria-hidden="true">Plan ›</span>
    </button>
  );
}
