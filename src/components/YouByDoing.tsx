/**
 * You, by what you do (PLAN 234; canvas v2 G). On Trends: how he feels after each kind of thing against his own average,
 * when in the day work leaves him clearest, his heart in each (lib/bydoing). From the Day line's record, so it fills in
 * as he uses Now doing and answers the one tap at a block's end. Nothing with enough blocks yet → one line saying so.
 */

import { useMemo } from "react";
import { useBand } from "../lib/band-client";
import { afterBy, BYDOING, heartBy, workBands } from "../lib/bydoing";
import { useStore } from "../lib/store";
import { localDay } from "../lib/time";

const BAND_WORD = { morning: "mornings (before 11)", midday: "midday (11–14)", afternoon: "afternoons (14–18)", evening: "evenings" } as const;

export function YouByDoing({ now }: { now: number }) {
  const entries = useStore((s) => s.entries), band = useBand().data;
  const after = useMemo(() => afterBy(entries, now), [entries, now]);
  const bands = useMemo(() => workBands(entries, now), [entries, now]);
  const heart = useMemo(() => (band ? heartBy(entries, band.hr ?? [], band.rhr ?? {}, now, localDay) : []), [entries, band, now]);
  const logged = entries.filter((e) => e.kind === "doing").length;
  if (!logged) return null;
  const top = Math.max(1, ...after.map((a) => Math.abs(a.delta)));
  const best = bands.length > 1 ? [...bands].sort((a, b) => b.mean - a.mean)[0] : null;
  return (
    <section className="p w12 bydoing" aria-label="You, by what you do" data-sec="week">
      <h2>You, by what you do <span>how you feel after each thing, against your own average · goes with, not causes</span></h2>
      {after.length === 0 ? <p className="note">{logged} things logged on the Day line so far. From {BYDOING.minBlocks} of a kind with a check-in at its end, this shows how you feel after each.</p>
        : <ul className="bd-after">{after.map((a) => (
          <li key={a.what} data-clear={a.clear}>
            <span className="bd-name">{a.what}</span>
            <span className="bd-bar" aria-hidden="true"><i style={{ [a.delta >= 0 ? "left" : "right"]: "50%", width: `${(Math.abs(a.delta) / top) * 50}%`, background: a.delta >= 0 ? "var(--ok)" : "var(--hr)" }} /></span>
            <span className="bd-v">{a.delta > 0 ? "+" : a.delta < 0 ? "−" : ""}{Math.abs(a.delta).toFixed(1)}</span>
            <small>{a.n} times{a.clear ? "" : " · too early to say"}</small>
          </li>))}</ul>}
      {best && <p className="bd-line">Work leaves you clearest in the <b>{BAND_WORD[best.band]}</b>: {best.mean} after, on average ({best.n} blocks){bands.length > 1 ? ` — against ${bands.filter((b) => b !== best).map((b) => `${b.mean} ${b.band}`).join(", ")}` : ""}.</p>}
      {heart.length > 0 && <div className="bd-heart"><b>Your heart, in context</b>{heart.slice(0, 6).map((h) => <span key={h.what}>{h.what} <b>{h.over >= 0 ? "+" : ""}{h.over}</b> over resting <small>({h.n})</small></span>)}</div>}
      <p className="note">How you feel after = the check-in at a block's end (mood, energy and focus together), against all your check-ins. "Too early to say": the difference is still within what chance would give.</p>
    </section>
  );
}
