/**
 * The Plan page before there is a plan (PLAN 266): what it's for and one button that starts it, empty. Someone coming from
 * Tempo brings that over in Settings instead.
 */
import { useState } from "react";
import { startFresh, useTempoDay } from "../lib/tempo-client";

export function PlanStart() {
  const t = useTempoDay(), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const go = async () => { setBusy(true); setErr(await startFresh().catch((e: Error) => e.message)); setBusy(false); };
  return (
    <section className="pl-start" aria-label="Start your plan">
      <h2>Plan your day here</h2>
      <p>Type what you want to do and it lands on the day: "gym 7 to 8", "write the script 45 min". Drag things around as the day changes. Nothing is lost when you do.</p>
      {t.bring ? <button type="button" className="pp-btn" data-pri="true" disabled={busy} onClick={() => void go()}>{busy ? "One moment…" : "Start with an empty day"}</button> : null}
      <a href="#settings/tempo">{t.bring ? "I have a plan in Tempo, bring it over" : "Sign in to your plan in Settings"}</a>
      {err && <p className="bp-err" role="alert">That didn't work ({err}).</p>}
    </section>
  );
}
