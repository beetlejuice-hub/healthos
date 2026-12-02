/**
 * Settings → Your plan (PLAN 230, 245). Since 245 the plan, habits and their history live in HealthOS's own database:
 * Tempo's rows come over once (sign in to Tempo one last time, or start fresh), then Tempo isn't needed. Until the
 * database has the tables, HealthOS reads Tempo with its own sign-in, as before.
 */

import { useState } from "react";
import { signInTempo, signOutTempo, startFresh, useTempoDay, type Moved } from "../lib/tempo-client";

const n = (x: number | undefined, one: string, many: string) => `${(x ?? 0).toLocaleString("en-GB")} ${x === 1 ? one : many}`;
const movedLine = (m: Moved) => {
  const when = new Date(m.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  if (!m.counts) return `Started here on ${when}.`;
  const c = m.counts;
  const parts = [n(c.items, "block", "blocks"), n(c.recurrences, "habit", "habits"), n(c.intervals, "timed stretch", "timed stretches")];
  if (c.reminders) parts.push(n(c.reminders, "reminder", "reminders"));
  if (c.log_events) parts.push(n(c.log_events, "log line", "log lines"));
  return `Brought over from Tempo on ${when}: ${parts.join(", ")}.`;
};

/** Settings → Your plan: where it lives, and the one-time move from Tempo. */
export function TempoConnect() {
  const t = useTempoDay();
  const [email, setEmail] = useState(""), [pw, setPw] = useState(""), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const signIn = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setErr(await signInTempo(email.trim(), pw)); setBusy(false); setPw(""); };
  const form = (label: string, note: string) => (
    <form className="tc-form" onSubmit={signIn}>
      <p className="note">{note}</p>
      <input type="email" autoComplete="username" placeholder="Tempo email" aria-label="Tempo email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input type="password" autoComplete="current-password" placeholder="Tempo password" aria-label="Tempo password" value={pw} onChange={(e) => setPw(e.target.value)} />
      <button type="submit" className="pill-btn hi" disabled={busy || !email.trim() || !pw}>{busy ? (t.where === "home" || t.bring ? "Bringing it over…" : "…") : label}</button>
      {err && <p className="err">{err}</p>}
    </form>
  );
  if (t.where === "home" && !t.bring) return (
    <div className="card tempo-connect" id="tempo">
      <h3>Your plan <span>lives here</span></h3>
      <p className="note">Your day plan, habits and their history are in HealthOS now — one app. {t.moved ? movedLine(t.moved) : ""}</p>
      {t.moved?.counts && <p className="note">Tempo isn't needed any more. Turn its notifications off (Tempo → Settings) so you don't get two.</p>}
    </div>
  );
  if (t.bring) return (
    <div className="card tempo-connect" id="tempo">
      <h3>Your plan <span>bring Tempo over, once</span></h3>
      {form("Bring it over", "Sign in to Tempo one last time: your plan, habits, timed stretches and history copy into HealthOS, then Tempo isn't needed.")}
      <button type="button" className="linkish" disabled={busy} onClick={async () => { setBusy(true); setErr(await startFresh()); setBusy(false); }}>No Tempo — start the plan here, empty</button>
    </div>
  );
  return (
    <div className="card tempo-connect" id="tempo">
      <h3>Your plan <span>read from Tempo for now</span></h3>
      {t.status === "ok" || t.status === "error" ? <>
        <p className="note">Read from Tempo as {t.email}. Once HealthOS's database has the plan tables (one update in Supabase), it all moves in by itself.</p>
        {t.moveError && <p className="err">The move stopped: {t.moveError}. It tries again next time the app opens.</p>}
        <button type="button" className="pill-btn" onClick={() => void signOutTempo()}>Sign out of Tempo</button>
      </> : form("Sign in to Tempo", "Sign in with your Tempo account. It stays on this phone.")}
    </div>
  );
}
