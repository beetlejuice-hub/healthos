/**
 * Last night, asked (PLAN 235; owner, 1 Dec: "like i have low recovery sleep it can ask if i was drinking, smoking etc..
 * what it suspects"). In "For you", the morning after a night that's off by his own numbers (lib/suspects): what's off,
 * what the log already says, and the likely suspects to tap. The answers become last night's tags (the pattern finder
 * tests them against everything), and the morning goes on the app's list to look into — the reads and the midday Claude
 * run dig into it without asking.
 */

import { useMemo, useState } from "react";
import { useBand } from "../lib/band-client";
import { addThreads } from "../lib/ai/said";
import { act, newId, useStore } from "../lib/store";
import { hrvStatus } from "../lib/strain";
import { loggedLastNight, offNow, suspectChips, SUSPECTS } from "../lib/suspects";
import { addDays, localDay } from "../lib/time";

export function SuspectAsk({ now }: { now: number }) {
  const band = useBand().data, entries = useStore((s) => s.entries);
  const today = localDay(now), dayStart = new Date(`${today}T00:00:00`).getTime(), h = new Date(now).getHours();
  const [picked, setPicked] = useState<string[]>([]), [done, setDone] = useState(false);
  const night = useMemo(() => (band?.sleep ?? []).filter((x) => !x.nap && x.end > dayStart - 6 * 3600_000 && x.end <= now).sort((a, b) => b.end - a.end)[0], [band, dayStart, now]);
  const usual = useMemo(() => { const xs = (band?.sleep ?? []).filter((x) => !x.nap && x.asleepMin && x.end < dayStart - 6 * 3600_000 && x.end > dayStart - 15 * 86_400_000).map((x) => x.asleepMin!).sort((a, b) => a - b); return xs.length >= 5 ? xs[Math.floor(xs.length / 2)] : null; }, [band, dayStart]);
  const s = band ? hrvStatus(band.hrv ?? {}, band.rhr ?? {}, today) : null;
  // last night's own readings (the 7-day average is for trends), against his normal band and usual
  const hrvNight = band?.hrv?.[today] ?? s?.today.avg, rhrNight = band?.rhr?.[today] ?? s?.rhr?.now;
  const off = offNow({ hrv: s && hrvNight != null ? { v: hrvNight, lo: s.today.lo, hi: s.today.hi } : null, rhr: s?.rhr && rhrNight != null ? { now: rhrNight, usual: s.rhr.usual } : null, asleepMin: night?.asleepMin ?? null, usualAsleepMin: usual, awakeMin: night?.awakeMin ?? null });
  const sleepEntry = entries.find((e): e is Extract<typeof e, { kind: "sleep" }> => e.kind === "sleep" && localDay(e.at) === today);
  const answered = (sleepEntry?.tags ?? []).some((t) => SUSPECTS.some((x) => x.tag === t)) || (sleepEntry?.tags ?? []).length >= 2;
  const logged = loggedLastNight(entries, new Date(`${addDays(today, -1)}T00:00:00`).getTime(), now);
  if (done || h < 5 || h >= 14 || !off.length || answered) return null;
  const chips = suspectChips(logged.tags);
  const flip = (t: string) => setPicked((p) => (t === "none" ? ["none"] : p.includes(t) ? p.filter((x) => x !== t) : [...p.filter((x) => x !== "none"), t]));
  const save = () => {
    const tags = [...new Set([...(sleepEntry?.tags ?? []), ...logged.tags, ...picked])];
    if (sleepEntry) act.updateEntry(sleepEntry.id, { tags }); else act.addEntry({ kind: "sleep", at: now, tags });
    const words = [...logged.tags, ...picked.filter((p) => p !== "none")].map((t) => SUSPECTS.find((x) => x.tag === t)?.label ?? t);
    act.setAi((a) => ({ threads: addThreads(a.threads ?? [], [`Rough morning ${today}: ${off.join("; ")}${words.length ? ` — after ${words.join(", ")}` : " — nothing special logged"}. What goes with mornings like this in my data?`], now, () => newId().slice(0, 6)) }));
    setDone(true);
  };
  return (
    <div className="card suspect">
      <h3>Rough night, by your numbers</h3>
      <p className="sus-off">{off.join(" · ")}</p>
      {logged.said.length > 0 && <p className="note">You logged: {logged.said.join(", ")}.</p>}
      <p className="sus-q">{logged.said.length ? "Anything else last night?" : "Anything last night?"}</p>
      <div className="hn-tags" role="group" aria-label="Last night">{chips.map((c) => <button key={c.tag} type="button" aria-pressed={picked.includes(c.tag)} onClick={() => flip(c.tag)}>{c.label}</button>)}</div>
      <div className="cu-btns"><button type="button" className="pill-btn pri" disabled={!picked.length && !logged.tags.length} onClick={save}>Save</button></div>
      <p className="note">It goes on last night's tags, so it's tested against your sleep and recovery — and the app looks into this morning on its own.</p>
    </div>
  );
}
