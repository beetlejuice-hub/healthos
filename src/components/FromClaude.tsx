/**
 * From Claude (PLAN 234; owner, 1 Dec: "also can do research in the sub too, not api … almost everything"). On Day, under
 * the tiles: what the scheduled Claude task posted today through the connector — the morning read, the evening read, a
 * week's review, research, answers — newest first, folded to its title; and a line to ask Claude something its next run
 * answers. Only on a phone that made the connector link.
 *
 * PLAN 250 (owner, 3 Dec: "shorter messages, just what it found in summary, and if it's important send it to me to first
 * page … put these notes of his in a place i can see"): the posts are short now, so they sit open — Claude's notes, the
 * last week of them, on Insights — and one marked important is on Today too (ClaudeToday), until OK.
 */

import { useState } from "react";
import type { Post } from "../lib/mcp";
import { askClaude, claudeLinked, useClaudePosts } from "../lib/claude-client";
import { localDay } from "../lib/time";
import { Md } from "./Md";

const KIND: Record<string, string> = { morning: "Morning read", evening: "Evening read", week: "The week", research: "Research", answer: "Answer", checkup: "Checkup" };

const when = (at: number, now: number) => {
  const t = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return localDay(at) === localDay(now) ? t : `${new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })} ${t}`;
};

export function FromClaude({ now }: { now: number }) {
  const p = useClaudePosts();
  const [more, setMore] = useState(false), [q, setQ] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  if (!claudeLinked()) return null;
  const week = [...p.posts].reverse().filter((x) => now - x.at < 7 * 86_400_000);
  const shown = more ? week : week.slice(0, 4);
  const waiting = p.asks.filter((a) => !a.done);
  return (
    <section className="dv-claude" aria-label="From Claude">
      <span className="dv-lab">Claude's notes <em>from your notes, journal and day</em></span>
      {shown.length === 0 ? <p className="dv-calm">Nothing from Claude this week yet{waiting.length ? "" : " — the morning read comes after you wake"}.</p>
        : <ul className="claude-list">{shown.map((x) => <ClaudeNote key={x.id} x={x} now={now} />)}</ul>}
      {week.length > 4 && <button type="button" className="pill-btn tint" onClick={() => setMore(!more)}>{more ? "Fewer" : `${week.length - 4} more this week`}</button>}
      {waiting.length > 0 && <p className="dv-calm">{waiting.length === 1 ? `"${waiting[0].text.slice(0, 60)}${waiting[0].text.length > 60 ? "…" : ""}" — Claude answers it on its next run.` : `${waiting.length} questions waiting for Claude's next run.`}</p>}
      <form className="row-add" onSubmit={async (e) => { e.preventDefault(); if (!q.trim() || busy) return; setBusy(true); setErr(null); try { await askClaude(q.trim()); setQ(""); } catch (x) { setErr((x as Error).message); } setBusy(false); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask Claude — research, why, what if…" aria-label="Ask Claude" maxLength={1000} />
        <button type="submit" className="pill-btn" disabled={!q.trim() || busy}>Ask</button>
      </form>
      {err && <p className="err">{err}</p>}
    </section>
  );
}

function ClaudeNote({ x, now }: { x: Post; now: number }) {
  return (
    <li data-kind={x.kind} data-important={x.important || undefined}>
      <small>{KIND[x.kind]} · {when(x.at, now)}</small>
      <b>{x.title}</b>
      <div className="dv-claude-body"><Md text={x.text} /></div>
    </li>
  );
}

const SEEN_KEY = "healthos.claude.seen";
const seenIds = (): string[] => { try { return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]; } catch { return []; } };

/** On Today, in For you: today's important posts from Claude, until OK (PLAN 250). */
export function ClaudeToday({ now }: { now: number }) {
  const p = useClaudePosts();
  const [seen, setSeen] = useState(seenIds);
  if (!claudeLinked()) return null;
  const day = localDay(now), up = [...p.posts].reverse().filter((x) => x.important && localDay(x.at) === day && !seen.includes(x.id));
  if (!up.length) return null;
  const ok = () => {
    const next = [...seen, ...up.map((x) => x.id)].slice(-60);
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(next)); } catch { /* private */ }
    setSeen(next);
  };
  return (
    <section className="card claude-today" aria-label="From Claude">
      <h3>From Claude</h3>
      <ul className="claude-list">{up.map((x) => <ClaudeNote key={x.id} x={x} now={now} />)}</ul>
      <div className="watch-opts"><button type="button" className="pill-btn hi" onClick={ok}>OK</button></div>
    </section>
  );
}
