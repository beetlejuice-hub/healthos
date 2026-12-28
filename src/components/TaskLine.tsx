import type { TaskCommand } from "../lib/sayplan";
import { dur, hm } from "../lib/tempoday";
import { clock, MIN } from "../lib/time";
import { useDay } from "./useDayMark";
import "./TaskLine.css";

export function TaskLine({ task, change }: { task: TaskCommand; change: (s: string) => void }) {
  const { title, item, from, to } = task;
  const planned = item?.state === "planned";
  const length = task.dur ?? (item?.state === "done" ? item.planDur ?? item.dur : item?.openEnded ? null : item?.dur);
  const span = to && from ? Math.round((to - from) / MIN) : 0;
  const source = planned ? item.start == null ? "On plan" : `Planned ${hm(item.start)}`
    : item?.state === "running" ? "Running" : item?.state === "done" && !to ? "Another run" : "New task";
  const start = `start ${title}${task.dur ? ` for ${task.dur}m` : ""}`;
  const now = useDay()?.now ?? 0;
  const ago = from ? Math.round((now - from) / MIN) : 0;
  return <div className="task-line">
    <div className="task-match" role="status">
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="10" cy="10" r="8" /><path d="M10 5v5l3 2" strokeLinecap="round" />
      </svg>
      <b>{title}</b><span>{source}{to ? ` · ${dur(span)}` : length ? ` · ${dur(length)}` : " · Open timer"}</span>
    </div>
    {from && to ? <div className="task-times">
      <input type="time" aria-label="Started at" value={clock(from)} onChange={(e) => e.target.value && change(`log ${title} ${e.target.value}–${clock(to)}`)} />
      <span>to</span>
      <input type="time" aria-label="Ended at" value={clock(to)} onChange={(e) => e.target.value && change(`log ${title} ${clock(from)}–${e.target.value}`)} />
      <button type="button" onClick={() => change(`started ${title} at ${clock(from)}`)}>Still going</button>
    </div> : <div className="task-times" data-presets={!from || undefined} role="group" aria-label="When you started">
      {from ? <input type="time" aria-label="Started at" value={clock(from)} onChange={(e) => e.target.value && change(`${start.replace(/^start /, "started ")} at ${e.target.value}`)} />
        : <button type="button" aria-pressed onClick={() => change(start)}>Now</button>}
      {from && <button type="button" onClick={() => change(start)}>Now</button>}
      {(from ? [] : [10, 30]).map((n) => <button key={n} type="button" onClick={() => change(`${start} ${n}m ago`)}>{n}m ago</button>)}
      {item?.state !== "running" && <button type="button" onClick={() => change(`log ${title} ${ago || length || 30}m`)}>Finished</button>}
    </div>}
  </div>;
}
