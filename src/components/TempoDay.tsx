/**
 * Your day from Tempo, on Today (PLAN 230; owner, 1 Dec: "a simple day overview, what comes next, what i am doing rn").
 * Now · Next · what's left, and the day as a strip with this minute on it (lib/tempoday). Not connected: one line pointing
 * to Settings → Tempo, hidden for good with ✕. Tempo hasn't opened today yet: its habits aren't made, and it says so.
 */

import { useState } from "react";
import { dur, hm, tempoNow } from "../lib/tempoday";
import { signInTempo, signOutTempo, TEMPO, useTempoDay } from "../lib/tempo-client";
const TempoActions = { signInTempo, signOutTempo };

const HIDE = "healthos.tempo-hint";

export function TempoDay({ now }: { now: number }) {
  const t = useTempoDay();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(HIDE) === "1"; } catch { return false; } });
  if (t.status === "loading") return null;
  if (t.status === "off") return hidden ? null : (
    <div className="tempo-hint"><span>See what you're doing now and what's next from Tempo — <a href="#settings">connect it in Settings</a></span>
      <button type="button" aria-label="Hide" onClick={() => { setHidden(true); try { localStorage.setItem(HIDE, "1"); } catch { /* private */ } }}>✕</button></div>);
  const d = new Date(now), nowMin = d.getHours() * 60 + d.getMinutes();
  const v = tempoNow(t.items, nowMin, now);
  const first = v.line[0]?.start ?? nowMin, last = Math.max(nowMin + 30, ...v.line.map((i) => i.start! + i.dur));
  const span = Math.max(60, last - Math.min(first, nowMin)), x0 = Math.min(first, nowMin);
  const pos = (m: number) => `${((m - x0) / span) * 100}%`;
  return (
    <section className="card tempo-day" aria-label="Your day from Tempo">
      <div className="td-rows">
        <div className="td-row" data-what="now">
          <i>Now</i>
          {v.now ? <span><b>{v.now.title}</b> <small>{v.now.how === "running" ? `on · ${dur(v.now.leftMin)} left` : `planned till ${hm(v.now.start! + v.now.dur)} · not started`}</small></span>
            : <span className="td-free">{v.next ? `Free · ${dur(v.freeMin ?? 0)} till the next` : t.items.length ? "Nothing planned for now" : "Nothing in Tempo for today yet"}</span>}
        </div>
        {v.next && <div className="td-row" data-what="next"><i>Next</i><span><b>{v.next.title}</b> <small>{hm(v.next.start!)} · in {dur(v.next.inMin)}</small></span></div>}
      </div>
      {v.line.length > 0 && <div className="td-strip" aria-hidden="true">
        {v.line.map((i) => <span key={i.id} data-state={i.state} data-kind={i.kind} style={{ left: pos(i.start!), width: `max(3px, calc(${(i.dur / span) * 100}% - 2px))` }} />)}
        <em style={{ left: pos(nowMin) }} />
      </div>}
      <p className="td-foot"><span>{v.total ? `${v.done} of ${v.total} done · ${v.left} to come${v.noTime ? ` · ${v.noTime} with no set time` : ""}` : "Open Tempo to plan the day — its habits appear once it has opened today."}</span>
        <a href={TEMPO.app} target="_blank" rel="noreferrer">Open Tempo ›</a></p>
      {t.status === "error" && <p className="note">Couldn't reach Tempo just now{t.at ? " — showing what came last" : ""}.</p>}
    </section>
  );
}

/** Settings → Tempo: sign in once with the Tempo account; HealthOS then reads the day. */
export function TempoConnect() {
  const t = useTempoDay();
  const [email, setEmail] = useState(""), [pw, setPw] = useState(""), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const { signInTempo, signOutTempo } = TempoActions;
  return (
    <div className="card tempo-connect" id="tempo">
      <h3>Tempo <span>your day plan and habits, here</span></h3>
      {t.status === "ok" || t.status === "error" ? <>
        <p className="note">Connected as {t.email}. Plan, start and finish blocks on Today; your habits and the day's settings are below. Tempo shows the same.</p>
        <button type="button" className="pill-btn" onClick={() => void signOutTempo()}>Disconnect</button>
      </> : <form className="tc-form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(await signInTempo(email.trim(), pw)); setBusy(false); setPw(""); }}>
        <p className="note">Sign in with your Tempo account once. It stays on this phone. Then your plan, habits and day settings live here too — no need to open Tempo.</p>
        <input type="email" autoComplete="username" placeholder="Tempo email" aria-label="Tempo email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input type="password" autoComplete="current-password" placeholder="Tempo password" aria-label="Tempo password" value={pw} onChange={(e) => setPw(e.target.value)} />
        <button type="submit" className="pill-btn" disabled={busy || !email.trim() || !pw}>{busy ? "…" : "Connect Tempo"}</button>
        {err && <p className="err">{err}</p>}
      </form>}
    </div>
  );
}
