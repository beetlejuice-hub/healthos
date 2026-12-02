/**
 * Settings → Claude (PLAN 233; owner, 1 Dec: "connect the app to this claude app so if i ask smth it comes through here
 * not api"). One link, added once in the Claude app as a custom connector; then any Claude chat can read his days, notes
 * and findings — on his subscription. The link is like a password; a new one replaces it.
 */

import { useEffect, useState } from "react";
import { bridgeStatus, newBridgeLink, newClaudeLink, refreshClaude, sendClaudeSnap, useClaude } from "../lib/claude-client";
import { clock, dayLabel } from "../lib/time";
import { act, useStore } from "../lib/store";

export function ClaudeConnect() {
  const c = useClaude(), via = useStore((s) => s.settings.readsVia);
  const [url, setUrl] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [copied, setCopied] = useState(false);
  useEffect(() => { void refreshClaude(); }, []);
  if (c.off) return null;
  const make = async () => {
    if (c.key && !url && !window.confirm("A new link — the connector in Claude stops working until you paste the new one. Go on?")) return;
    setErr(null);
    try { setUrl(await newClaudeLink()); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="card claudeconnect" id="claude">
      <h3>Claude <span className="note">ask about your health in the Claude app</span></h3>
      <p className="note">{c.key ? <>Connected. Claude sees what the app last sent{c.at ? <>: <b>{dayLabel(c.at)} {clock(c.at)}</b></> : ""} — it refreshes while HealthOS is open. Chats there run on your Claude plan, not the app's AI budget.</>
        : "Add HealthOS to Claude as a connector: then any chat in the Claude app can read your days, check-ins, notes and what the app found — on your subscription."}</p>
      <div className="cu-btns">
        <button type="button" className={`pill-btn${c.key ? "" : " pri"}`} onClick={() => void make()}>{c.key || url ? "New link" : "Make the link"}</button>
        {c.key && <button type="button" className="pill-btn" onClick={() => void sendClaudeSnap().catch((e: Error) => setErr(e.message))}>Send now</button>}
      </div>
      {c.key && <label className="cc-via"><input type="checkbox" checked={via === "claude"} onChange={(e) => act.setSettings({ readsVia: e.target.checked ? "claude" : "app" })} />
        <span><b>Reads on my Claude plan</b> — the morning and evening reads, the week's review, deep dives and research come from a scheduled Claude task (set up in the Claude Code chat) and show on Day. The app's own AI reads stop. Food photos and quick questions stay in the app.</span></label>}
      {err && <p className="note err">{err}</p>}
      <MacBridge />
      {url && <div className="ah-setup">
        <p className="note">Your link — like a password. It's shown once.</p>
        <code className="ah-key">{url}</code>
        <div className="cu-btns"><button type="button" className="pill-btn pri" onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* no clipboard */ } }}>{copied ? "Copied" : "Copy the link"}</button></div>
        <ol className="ah-steps">
          <li>In Claude (claude.ai or the app): <b>Settings → Connectors → Add custom connector</b>.</li>
          <li>Name <b>HealthOS</b>, paste the link as the URL, Add.</li>
          <li>In a chat, ask anything — "why was my focus bad this week?" Claude reads HealthOS when it needs to.</li>
        </ol>
      </div>}
    </div>
  );
}

/**
 * Your Mac (PLAN 236; owner: "4 … U CAN JUST CHECK ALSO THE FLIPBOT DOES THE SAME THING, U SET THEM UP"): Claude Code on his
 * Mac answers the app's food logging and chat on his plan while it runs (public/mac). One command to paste in Terminal.
 */
function MacBridge() {
  const [s, setS] = useState<{ at: number | null; alive: boolean } | null>(null), [cmd, setCmd] = useState<string | null>(null);
  const [copied, setCopied] = useState(false), [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const go = () => bridgeStatus().then((x) => { if (live) setS(x); }, () => undefined);
    go(); const t = setInterval(go, 20_000);
    return () => { live = false; clearInterval(t); };
  }, []);
  const make = async () => {
    if (s?.at && !window.confirm("A new command — the Mac stops answering until you paste it there. Go on?")) return;
    setErr(null); try { setCmd((await newBridgeLink()).cmd); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="cc-mac" aria-label="Your Mac">
      <b>Your Mac <span className={`cc-dot${s?.alive ? " on" : ""}`} aria-hidden="true" /></b>
      <p className="note">{s?.alive ? <>Answering — food logging, chat, the morning and evening reads, reviews and research run on your Claude plan while it's on{s.at ? ` (asked ${Math.max(0, Math.round((Date.now() - s.at) / 1000))} s ago)` : ""}. Lid closed or asleep: the app's AI answers, nothing to switch.</>
        : s?.at ? <>Not answering right now (last seen {dayLabel(s.at)} {clock(s.at)}). Asleep, off, or out of plan for now — the app's AI answers meanwhile.</>
        : "Let Claude Code on your Mac answer the app's food logging, chat, reads and research — on your Claude plan instead of the API. It runs in the background like flipperbot; when the Mac's off, the app's AI answers as before."}</p>
      <div className="cu-btns"><button type="button" className={`pill-btn${s?.at ? "" : " pri"}`} onClick={() => void make()}>{s?.at ? "Set it up again" : "Set up on my Mac"}</button></div>
      {err && <p className="note err">{err}</p>}
      {cmd && <div className="ah-setup">
        <ol className="ah-steps">
          <li>On your Mac, Claude Code must be installed and signed in once (if <code>claude</code> doesn't open in Terminal: <code>curl -fsSL https://claude.ai/install.sh | bash</code>, then run <code>claude</code> and sign in).</li>
          <li>Copy this and paste it into Terminal, Enter:</li>
        </ol>
        <code className="ah-key">{cmd}</code>
        <div className="cu-btns"><button type="button" className="pill-btn pri" onClick={async () => { try { await navigator.clipboard.writeText(cmd); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* no clipboard */ } }}>{copied ? "Copied" : "Copy the command"}</button></div>
        <p className="note">Within a minute this says <b>Answering</b>. It holds a link like a password — shown once.</p>
      </div>}
    </div>
  );
}
