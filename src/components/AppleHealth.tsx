/**
 * Settings → Apple Health (PLAN 184; owner, 29 Oct: "i use MovingLife", then what his Health app has). A web app can't
 * read Apple Health, so a Shortcut on his iPhone posts the newest weight, body fat and the day's walking speed here once a
 * day; this card makes its key, shows the steps once, and says what last came in.
 */

import { useMemo, useState } from "react";
import { useStore } from "../lib/store";
import { newHealthKey, refreshHealth, useHealth } from "../lib/health-client";
import { clock, dayLabel } from "../lib/time";
import { walkByDay } from "../lib/healthimport";
import { SCOUT } from "../lib/scout";

const WORDS: Record<string, string> = { weight: "weight", fat: "body fat", walk: "walking speed" };

export function AppleHealth() {
  const h = useHealth();
  const brought = useStore((s) => s.entries.filter((e) => e.kind === "weight" && e.id.startsWith("health-weight-")).length);
  // PLAN 184 phase 2: the days of walking speed the pattern finder has (it tests a pair from 14 days with both)
  const walked = useMemo(() => walkByDay(h.samples).size, [h.samples]);
  const [made, setMade] = useState<{ key: string; url: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const make = async () => {
    if (h.key && !made && !window.confirm("A new key — the Shortcut's old one stops working. Go on?")) return;
    setErr(null);
    try { setMade(await newHealthKey()); } catch (e) { setErr((e as Error).message); }
  };
  const copy = async (what: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 1500); } catch { setCopied(null); } };
  if (h.off) return null;
  return (
    <div className="card applehealth" id="applehealth">
      <h3>Apple Health <span className="note">your scale</span></h3>
      <p className="note">
        {h.last ? <>Last in: <b>{dayLabel(h.last.at)} {clock(h.last.at)}</b>{h.last.types.length ? ` — ${h.last.types.map((t) => WORDS[t] ?? t).join(", ")}` : " — nothing new"}. {brought} weigh-in{brought === 1 ? "" : "s"} brought in.</>
          : h.key ? "Key made — nothing has come in yet. Run the Shortcut once to check."
            : "Brings your MovingLife weigh-ins (weight and body fat) and your walking speed in by themselves, once a day, through a Shortcut on your iPhone."}
      </p>
      {walked > 0 && <p className="note ah-walk">Walking speed: <b>{walked} day{walked === 1 ? "" : "s"}</b> in — {walked < SCOUT.minDays ? `the pattern finder starts testing it at ${SCOUT.minDays}` : "tested against drinks, sleep, training and how you feel (Insights → Leads)"}.</p>}
      {h.last?.skipped && Object.entries(h.last.skipped).map(([t, why]) => <p key={t} className="note err ah-fail">{WORDS[t] ?? t} left out: {why}</p>)}
      {h.fail && <p className="note err ah-fail">Last try didn't work ({dayLabel(h.fail.at)} {clock(h.fail.at)}): {h.fail.error}</p>}
      <div className="cu-btns">
        <button type="button" className={`pill-btn${h.key ? "" : " pri"}`} onClick={make}>{h.key || made ? "New key" : "Set up"}</button>
        {h.key && <button type="button" className="pill-btn" onClick={() => void refreshHealth()}>Check now</button>}
      </div>
      {err && <p className="note err">Couldn't make a key: {err}</p>}
      {/* PLAN 262 (owner, 17 Dec: "I can just talk to it"): the same key lets a Siri Shortcut post what he says */}
      {(h.key || made) && <details className="ah-siri">
        <summary>Say it by Siri or the Action button</summary>
        <div className="cu-btns"><button type="button" className="pill-btn" onClick={() => void copy("say", `${location.origin}/api/health/say`)}>{copied === "say" ? "Copied" : "Copy the Siri URL"}</button></div>
        <ol className="ah-steps">
          <li>Shortcuts → <b>+</b> → name it <b>Log it</b> (that's what you'll say: “Hey Siri, log it”).</li>
          <li><b>Dictate Text</b>.</li>
          <li><b>Get Contents of URL</b>: the Siri URL · Method POST · Header <b>Authorization</b> = the same as in your HealthOS Shortcut · Request Body JSON: <code>text</code> = Dictated Text.</li>
          <li><b>Get Dictionary Value</b> <code>reply</code> → <b>Speak Text</b>.</li>
          <li>Settings → Action Button → Shortcut → Log it, if you want it on the button.</li>
        </ol>
        <p className="note">Say it like you'd type it: “I ate a burger from Ler, mood 7”. It's worked out the moment you say it — a food it doesn't know is looked up, by the AI if need be — and Siri says back what it logged, calories included. It shows in HealthOS when you next open it, at the time you said it, with one Undo.</p>
      </details>}
      {made && <div className="ah-setup">
        <p className="note">Your key — like a password, only for this. It's shown once; a new key replaces it.</p>
        <code className="ah-key">{made.key}</code>
        <div className="cu-btns"><button type="button" className="pill-btn pri" onClick={() => void copy("key", `Bearer ${made.key}`)}>{copied === "key" ? "Copied" : "Copy “Bearer …” for the header"}</button><button type="button" className="pill-btn" onClick={() => void copy("url", made.url)}>{copied === "url" ? "Copied" : "Copy the URL"}</button></div>
        <ol className="ah-steps">
          <li>Shortcuts → <b>+</b> → name it <b>HealthOS</b>.</li>
          {/* body fat first: on his iPhone it came back empty anywhere else (owner, 31 Oct: "i had to put it at first place, otherwise wouldnt work") */}
          <li><b>Find Health Samples</b>: Body Fat Percentage · Sort by Start Date · Latest First · Limit 1 — <b>keep this one first</b>. Then <b>Set Variable</b> <code>Fat</code>.</li>
          <li><b>Find Health Samples</b> again: Weight, the same. <b>Set Variable</b> <code>Weight</code>.</li>
          <li><b>Find Health Samples</b> again: Walking Speed · Start Date is today. Then <b>Calculate Statistics</b>: Average of its Value. <b>Set Variable</b> <code>Walk</code>.</li>
          <li><b>Get Contents of URL</b>: the URL · Method POST · Header <b>Authorization</b> = what you copied · Request Body JSON, all as Text (tap a variable's bubble to pick its part):
            <br /><code>fat</code> = Fat → Value · <code>fatAt</code> = Fat → Start Date, ISO 8601 + time
            <br /><code>weight</code> = Weight → Value · <code>weightUnit</code> = Weight → Unit · <code>weightAt</code> = Weight → Start Date, ISO 8601 + time
            <br /><code>walk</code> = Walk · <code>walkAt</code> = Current Date, ISO 8601 + time</li>
          <li>Run it once: allow Health, and it answers <code>ok</code> with what it got — a field it left out says why.</li>
          <li>Automation → <b>+</b> → Time of Day, 11:00, Daily → <b>Run Immediately</b> → HealthOS.</li>
        </ol>
        <p className="note">A weigh-in you also type in the app within half an hour isn't counted twice; delete one that came in and it stays deleted.</p>
      </div>}
    </div>
  );
}
