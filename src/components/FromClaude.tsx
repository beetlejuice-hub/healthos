/**
 * From Claude (PLAN 234; owner, 1 Dec: "also can do research in the sub too, not api … almost everything"). On Day, under
 * the tiles: what the scheduled Claude task posted today through the connector — the morning read, the evening read, a
 * week's review, research, answers — newest first, folded to its title; and a line to ask Claude something its next run
 * answers. Only on a phone that made the connector link.
 */

import { useState } from "react";
import { askClaude, claudeLinked, useClaudePosts } from "../lib/claude-client";
import { localDay } from "../lib/time";
import { Md } from "./Md";

const KIND: Record<string, string> = { morning: "Morning read", evening: "Evening read", week: "The week", research: "Research", answer: "Answer", checkup: "Checkup" };

export function FromClaude({ now }: { now: number }) {
  const p = useClaudePosts();
  const [open, setOpen] = useState<string | null>(null), [q, setQ] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  if (!claudeLinked()) return null;
  const day = localDay(now);
  const shown = [...p.posts].reverse().filter((x) => localDay(x.at) === day || (x.kind !== "morning" && x.kind !== "evening" && x.kind !== "checkup" && now - x.at < 3 * 86_400_000)).slice(0, 5);
  const waiting = p.asks.filter((a) => !a.done);
  return (
    <section className="dv-claude" aria-label="From Claude">
      <span className="dv-lab">From Claude <em>on your plan</em></span>
      {shown.length === 0 ? <p className="dv-calm">Nothing from Claude today yet{waiting.length ? "" : " — the morning read comes after you wake"}.</p>
        : <ul>{shown.map((x) => (
          <li key={x.id} data-kind={x.kind}>
            <button type="button" aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}><small>{KIND[x.kind]} · {new Date(x.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</small><b>{x.title}</b></button>
            {open === x.id && <div className="dv-claude-body"><Md text={x.text} /></div>}
          </li>))}</ul>}
      {waiting.length > 0 && <p className="dv-calm">{waiting.length === 1 ? `"${waiting[0].text.slice(0, 60)}${waiting[0].text.length > 60 ? "…" : ""}" — Claude answers it on its next run.` : `${waiting.length} questions waiting for Claude's next run.`}</p>}
      <form className="row-add" onSubmit={async (e) => { e.preventDefault(); if (!q.trim() || busy) return; setBusy(true); setErr(null); try { await askClaude(q.trim()); setQ(""); } catch (x) { setErr((x as Error).message); } setBusy(false); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask Claude — research, why, what if…" aria-label="Ask Claude" maxLength={1000} />
        <button type="submit" className="pill-btn" disabled={!q.trim() || busy}>Ask</button>
      </form>
      {err && <p className="err">{err}</p>}
    </section>
  );
}
