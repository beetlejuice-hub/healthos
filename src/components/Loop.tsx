import { useState } from "react";
import { followUps, readLoop, weekly, writeLoop } from "../lib/loop";
import type { ThingDay } from "../lib/threethings";
export function Loop({ days, today }: { days: ThingDay[]; today: string }) {
  const [open, setOpen] = useState(false);
  const [, bump] = useState(0);
  const data = readLoop(),
    week = weekly(data.days, today),
    updates = followUps(data.trials, days, today);
  const reset = (off: boolean) => {
    writeLoop({ days: {}, trials: {}, off });
    bump((n) => n + 1);
  };
  const day = data.days[today] ?? {};
  return (
    <details
      className="loop"
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
      }}
    >
      <summary>
        Weekly review ·{" "}
        {data.off ? "paused" : updates.length ? "follow-up ready" : week.suggestions.length ? week.suggestions.length + " ideas" : "learning"}
      </summary>
      {open &&
        (data.off ? (
          <button onClick={() => reset(false)}>Resume on this device</button>
        ) : (
          <>
            {updates.map((x) => (
              <p key={x}>{x}</p>
            ))}
            <p>
              {week.start} – {week.end} · {week.active} days with activity
            </p>
            {week.suggestions.length ? (
              <ol>
                {week.suggestions.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ol>
            ) : (
              <p>No clear changes to suggest yet. The review uses the seven days before Sunday.</p>
            )}
            <p>
              Today · Plan {day.plan ?? 0} visits · Say it {day.sent ?? 0} sent · {day.evening ?? 0} evening plans saved
            </p>
            <p>
              Only on this device, for up to 28 days of activity. Counts screen visits, drafts, slow submissions, plan actions and dismissed
              suggestions. Remembers which suggestions you scheduled for a follow-up. No text is recorded.
            </p>
            <button onClick={() => reset(true)}>Pause and clear</button>
          </>
        ))}
    </details>
  );
}
