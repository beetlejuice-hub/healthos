/**
 * From Claude (PLAN 234; owner, 1 Dec: "also can do research in the sub too, not api … almost everything"). On Day, under
 * the tiles: what the scheduled Claude task posted today through the connector — the morning read, the evening read, a
 * week's review, research, answers — newest first, folded to its title; and a line to ask Claude something its next run
 * answers. Only on a phone that made the connector link.
 *
 * PLAN 250 (owner, 3 Dec: "shorter messages, just what it found in summary, and if it's important send it to me to first
 * page … put these notes of his in a place i can see"): the posts are short now, so they sit open — Claude's notes, the
 * last week of them, on Insights — and one marked important is on Today too (ClaudeToday), until OK.
 *
 * PLAN 253 (owner, 4 Dec: "the ai readings should be more readable, add charts, graphics, colors, etc. make it shorter"):
 * the newest read is a card — its verdict in colour, the title big, Claude's numbers as tiles, last week's sleep and HRV
 * drawn from the band, and the words cut to three lines. The older ones are a line each, a tap opens one.
 *
 * PLAN 255 (owner, 5 Dec: "bring back more research, threads, studies, what to try etc. and show all that ai researched
 * today, and the rest collapsable"): everything Claude posted today is open as a card (research in full, with its links);
 * the rest of the week is one folded line ("Earlier this week").
 */

import { useMemo, useState } from "react";
import type { Post } from "../lib/mcp";
import { useBand } from "../lib/band-client";
import { nights } from "../lib/sleep";
import { DAY } from "../lib/time";
import { askClaude, claudeLinked, useClaudePosts } from "../lib/claude-client";
import { localDay } from "../lib/time";
import { Md } from "./Md";

export const KIND: Record<string, string> = { morning: "Morning read", evening: "Evening read", week: "The week", research: "Research", answer: "Answer", checkup: "Checkup" };
/** each kind its colour: the label, the row's square */
export const KC: Record<string, string> = { morning: "var(--gym)", evening: "var(--supp)", week: "var(--ok)", research: "var(--cat-work)", answer: "var(--mood)", checkup: "#8fb3ff" };
/** the reads about the body get the sleep and HRV charts */
const CHARTED = new Set(["morning", "week", "checkup"]);
const hmin = (m: number) => `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, "0")}`;
const mid = (xs: number[]) => { const a = [...xs].sort((p, q) => p - q); return a.length ? a[Math.floor(a.length / 2)] : 0; };
export type Pt = { day: string; asleep: number; hrv: number | null };

const when = (at: number, now: number) => {
  const t = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return localDay(at) === localDay(now) ? t : `${new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })} ${t}`;
};

export function FromClaude({ now }: { now: number }) {
  const p = useClaudePosts(), band = useBand().data;
  const [more, setMore] = useState(false), [q, setQ] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  // the last 7 nights, one a morning (the latest wins), for the charts
  const pts = useMemo((): Pt[] => {
    if (!band) return [];
    const by = new Map<string, Pt>();
    for (const n of nights(band.sleep, band.hr, band.rhr, band.hrv).filter((n) => n.up <= now && n.up > now - 8 * DAY).sort((a, b) => a.up - b.up)) by.set(n.day, { day: n.day, asleep: n.asleep, hrv: n.hrv });
    return [...by.values()].slice(-7);
  }, [band, now]);
  if (!claudeLinked()) return null;
  const week = [...p.posts].reverse().filter((x) => now - x.at < 7 * 86_400_000), td = localDay(now);
  const todays = week.filter((x) => localDay(x.at) === td);
  // today's all open; with nothing today yet, the newest is the card
  const cards = todays.length ? todays : week.slice(0, 1), older = week.slice(cards.length), lead = cards[0];
  const waiting = p.asks.filter((a) => !a.done);
  return (
    <section className="dv-claude cn" aria-label="From Claude">
      <span className="dv-lab">Claude's notes <em>from your notes, journal and day</em></span>
      {!lead ? <p className="dv-calm">Nothing from Claude this week yet{waiting.length ? "" : " — the morning read comes after you wake"}.</p>
        : cards.map((x) => <NoteCard key={x.id} x={x} now={now} pts={x === cards.find((c) => CHARTED.has(c.kind)) && pts.length >= 3 ? pts : null} />)}
      {older.length > 0 && <button type="button" className="cn-morebtn" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Hide earlier" : `Earlier this week · ${older.length}`}</button>}
      {more && older.length > 0 && <ul className="claude-list cn-list" aria-label="Earlier this week">{older.map((x) => <NoteRow key={x.id} x={x} now={now} />)}</ul>}
      {waiting.length > 0 && <p className="dv-calm">{waiting.length === 1 ? `"${waiting[0].text.slice(0, 60)}${waiting[0].text.length > 60 ? "…" : ""}" — Claude answers it on its next run.` : `${waiting.length} questions waiting for Claude's next run.`}</p>}
      <form className="row-add" onSubmit={async (e) => { e.preventDefault(); if (!q.trim() || busy) return; setBusy(true); setErr(null); try { await askClaude(q.trim()); setQ(""); } catch (x) { setErr((x as Error).message); } setBusy(false); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask Claude — research, why, what if…" aria-label="Ask Claude" maxLength={1000} />
        <button type="submit" className="pill-btn" disabled={!q.trim() || busy}>Ask</button>
      </form>
      {err && <p className="err">{err}</p>}
    </section>
  );
}

/** One read as a card: kind and time, the verdict, the title, Claude's numbers, the charts, three lines of words. */
function NoteCard({ x, now, pts = null }: { x: Post; now: number; pts?: Pt[] | null }) {
  return (
    <article className="cn-card" data-kind={x.kind} data-important={x.important || undefined} style={{ "--k": KC[x.kind] } as React.CSSProperties}>
      <div className="cn-top"><small className="cn-kind">{KIND[x.kind]} · {when(x.at, now)}</small>{x.verdict && <b className="cn-verdict" data-tone={x.tone}>{x.verdict}</b>}</div>
      <h4 className="cn-title">{x.title}</h4>
      <NoteBody x={x} pts={pts} />
    </article>
  );
}

export function NoteBody({ x, pts }: { x: Post; pts: Pt[] | null }) {
  // research is read in full (its links are the point); the reads fold at three lines
  const [open, setOpen] = useState(false), long = x.kind !== "research" && x.text.length > 170;
  return (<>
    {x.stats?.length ? <div className="cn-stats" data-n={x.stats.length}>{x.stats.map((s) => (
      <div key={s.label} data-good={s.good == null ? undefined : String(s.good)}><span>{s.label}</span><b>{s.value}</b>{s.usual && <small>usual {s.usual}</small>}</div>))}</div> : null}
    {pts && <Charts pts={pts} />}
    <div className="dv-claude-body cn-text" data-clamp={long && !open ? "" : undefined}><Md text={x.text} /></div>
    {long && <button type="button" className="cn-read" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Less" : "Read all"}</button>}
  </>);
}

/** An older read: a line (its colour, title, verdict, when); a tap opens it. */
function NoteRow({ x, now }: { x: Post; now: number }) {
  const [open, setOpen] = useState(false);
  return (
    <li data-kind={x.kind} data-important={x.important || undefined} data-open={open || undefined} style={{ "--k": KC[x.kind] } as React.CSSProperties}>
      <button type="button" className="cn-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <i aria-hidden="true" /><span><b>{x.title}</b><small>{KIND[x.kind]} · {when(x.at, now)}</small></span>{x.verdict && <em data-tone={x.tone}>{x.verdict}</em>}
      </button>
      {open && <div className="cn-open"><NoteBody x={x} pts={null} /></div>}
    </li>
  );
}

/** Last week's sleep as bars (last night lit, a dashed line at the week's middle) and HRV as a line. */
export function Charts({ pts }: { pts: Pt[] }) {
  const W = 140, H = 44, last = pts[pts.length - 1], hs = pts.map((p) => p.asleep), top = Math.max(...hs, 9 * 60), u = mid(hs);
  const bw = W / pts.length, y = (m: number) => H - (m / top) * H;
  const hv = pts.filter((p): p is Pt & { hrv: number } => p.hrv != null), hu = mid(hv.map((p) => p.hrv));
  const lo = Math.min(...hv.map((p) => p.hrv)) - 4, hi = Math.max(...hv.map((p) => p.hrv)) + 4, hy = (v: number) => H - 4 - ((v - lo) / Math.max(1, hi - lo)) * (H - 8);
  const hx = (k: number) => (hv.length < 2 ? W / 2 : 4 + (k / (hv.length - 1)) * (W - 8)), lastH = hv[hv.length - 1];
  const letter = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { weekday: "narrow" });
  return (
    <div className="cn-charts">
      <figure data-c="sleep">
        <figcaption><span>Sleep</span><b data-good={String(last.asleep >= u)}>{hmin(last.asleep)}</b><small>week's middle {hmin(u)}</small></figcaption>
        <svg viewBox={`0 0 ${W} ${H + 12}`} role="img" aria-label={`Sleep, the last ${pts.length} nights: ${pts.map((p) => hmin(p.asleep)).join(", ")}`}>
          {pts.map((p, k) => <rect key={p.day} x={k * bw + bw * 0.18} y={y(p.asleep)} width={bw * 0.64} height={H - y(p.asleep)} rx={2.5} data-last={k === pts.length - 1 || undefined} />)}
          <line x1={0} x2={W} y1={y(u)} y2={y(u)} className="cn-u" />
          {pts.map((p, k) => <text key={p.day} x={k * bw + bw / 2} y={H + 10} textAnchor="middle">{letter(p.day)}</text>)}
        </svg>
      </figure>
      {lastH && hv.length >= 2 && <figure data-c="hrv">
        <figcaption><span>HRV</span><b data-good={String(lastH.hrv >= hu)}>{lastH.hrv}<small> ms</small></b><small>week's middle {hu}</small></figcaption>
        <svg viewBox={`0 0 ${W} ${H + 12}`} role="img" aria-label={`HRV, the last ${hv.length} mornings: ${hv.map((p) => p.hrv).join(", ")} ms`}>
          <line x1={0} x2={W} y1={hy(hu)} y2={hy(hu)} className="cn-u" />
          <polyline points={hv.map((p, k) => `${hx(k)},${hy(p.hrv)}`).join(" ")} />
          <circle cx={hx(hv.length - 1)} cy={hy(lastH.hrv)} r={3.5} />
          {hv.map((p, k) => <text key={p.day} x={hx(k)} y={H + 10} textAnchor="middle">{letter(p.day)}</text>)}
        </svg>
      </figure>}
    </div>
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
      {up.map((x) => <NoteCard key={x.id} x={x} now={now} />)}
      <div className="watch-opts"><button type="button" className="pill-btn hi" onClick={ok}>OK</button></div>
    </section>
  );
}
