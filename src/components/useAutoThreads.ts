/**
 * The app looks into things on its own (PLAN 235; owner, 1 Dec: "dive into things it notices, like if theres a change the x
 * could affect y, it should look into it, doesnt even have to ask for permission"). Once a day: each step a measure took
 * in the last 10 days (lib/changepoint), with what moved around it (lib/aroundstep), goes on the app's list to look into
 * — the reads, the deep dive and the midday Claude run take that list first.
 */

import { useEffect } from "react";
import { getBand } from "../lib/band-client";
import { addThreads } from "../lib/ai/said";
import { aroundStep, OUTCOME_KEYS } from "../lib/aroundstep";
import { changePoints } from "../lib/changepoint";
import { withBand } from "../lib/daysband";
import { dailyFacts } from "../lib/insights";
import { measuresOf } from "../lib/measures";
import { act, getState, newId } from "../lib/store";
import { addDays, localDay } from "../lib/time";

const KEY = "healthos.autothreads";

export function useAutoThreads(now: number): void {
  const today = localDay(now);
  useEffect(() => {
    try { if (localStorage.getItem(KEY) === today) return; } catch { return; }
    const t = setTimeout(() => {
      const st = getState(), band = getBand().data;
      if (!band) return;
      try { localStorage.setItem(KEY, today); } catch { /* private */ }
      const days = withBand(dailyFacts(st.entries, st.workouts, st.settings, addDays(today, -120), addDays(today, -1)), band, today);
      const texts = measuresOf(st.entries, st.workouts, st.settings, band, now).filter((m) => OUTCOME_KEYS.includes(m.key)).flatMap((m) =>
        changePoints(m.series, { from: addDays(today, -90), to: today }).filter((c) => c.day >= addDays(today, -10)).map((c) => {
          const moved = c.day <= addDays(today, -5) ? aroundStep(c.day, days, st.supplements, m.key) : [];
          return `${m.name} stepped ${c.step > 0 ? "up" : "down"} on ${c.day} (about ${Math.round(c.before * 10) / 10} → ${Math.round(c.after * 10) / 10})${moved.length ? `; around it: ${moved.map((x) => x.say).join("; ")}` : ""} — what's behind it?`;
        }));
      if (texts.length) act.setAi((a) => ({ threads: addThreads(a.threads ?? [], texts, Date.now(), () => newId().slice(0, 6)) }));
    }, 4000);
    return () => clearTimeout(t);
  }, [today]); // eslint-disable-line react-hooks/exhaustive-deps
}
