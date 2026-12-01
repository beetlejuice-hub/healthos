/**
 * Settings → Phone (PLAN 232). A web app can't read Screen Time, so a Shortcut automation tells HealthOS when the apps he
 * picks open and close; the answer to an open carries the nudge, which the Shortcut shows on the spot. This card makes the
 * key, shows the steps once, and what came in today.
 */

import { useMemo, useState } from "react";
import { byApp, PHONE, sessionsOf } from "../lib/phone";
import { newPhoneKey, refreshPhone, usePhone } from "../lib/phone-client";

export function PhoneSetup() {
  const p = usePhone();
  const [made, setMade] = useState<{ key: string; url: string } | null>(null), [err, setErr] = useState<string | null>(null), [copied, setCopied] = useState<string | null>(null);
  const today = useMemo(() => { const now = Date.now(), d0 = new Date(new Date().toDateString()).getTime(); return byApp(sessionsOf(p.evs, now), d0, now, now); }, [p.evs]);
  if (p.off) return null;
  const make = async () => {
    if (p.key && !made && !window.confirm("A new key — the Shortcut's old one stops working. Go on?")) return;
    setErr(null);
    try { setMade(await newPhoneKey()); } catch (e) { setErr((e as Error).message); }
  };
  const copy = async (what: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 1500); } catch { setCopied(null); } };
  return (
    <div className="card phonesetup" id="phone">
      <h3>Phone <span className="note">the apps that pull you in</span></h3>
      <p className="note">{p.key ? (today.length ? <>Today: {today.map((a) => `${a.app} ${a.min} min`).join(" · ")}.</> : "Key made — nothing in yet today. Open one of the apps once to check.")
        : "Your iPhone tells HealthOS when Instagram, TikTok, YouTube… open and close. Day shows your phone time inside each block, and when you drift you get a nudge in your own words."}</p>
      <div className="cu-btns">
        <button type="button" className={`pill-btn${p.key ? "" : " pri"}`} onClick={() => void make()}>{p.key || made ? "New key" : "Set up"}</button>
        {p.key && <button type="button" className="pill-btn" onClick={() => void refreshPhone()}>Check now</button>}
      </div>
      {err && <p className="note err">Couldn't make a key: {err}</p>}
      {made && <div className="ah-setup">
        <p className="note">Your key — like a password, only for this. It's shown once; a new key replaces it.</p>
        <code className="ah-key">{made.key}</code>
        <div className="cu-btns"><button type="button" className="pill-btn pri" onClick={() => void copy("key", `Bearer ${made.key}`)}>{copied === "key" ? "Copied" : "Copy “Bearer …” for the header"}</button><button type="button" className="pill-btn" onClick={() => void copy("url", made.url)}>{copied === "url" ? "Copied" : "Copy the URL"}</button></div>
        <ol className="ah-steps">
          <li>Shortcuts → <b>Automation</b> → <b>+</b> → <b>App</b> → choose the apps ({PHONE.apps.slice(0, 5).join(", ")}…) → <b>Is Opened</b> → <b>Run Immediately</b>.</li>
          <li>Action <b>Get Contents of URL</b>: the URL · Method POST · Header <b>Authorization</b> = what you copied · Request Body JSON: <code>event</code> = <code>open</code>, <code>app</code> = Shortcut Input (or the app's name typed in).</li>
          <li><b>Get Dictionary Value</b> <code>nudge</code> from the result → <b>If</b> it has any value → <b>Show Notification</b> with it. That's the nudge, the second the app opens.</li>
          <li>Another automation: the same apps → <b>Is Closed</b> → Run Immediately → Get Contents of URL, the same, with <code>event</code> = <code>close</code>.</li>
          <li>Turn off "Notify When Run" on both, so only the nudge shows.</li>
        </ol>
        <p className="note">Nothing else leaves the phone: which app, opened or closed, and when. "On purpose" on Day keeps it quiet for 45 minutes.</p>
      </div>}
    </div>
  );
}
