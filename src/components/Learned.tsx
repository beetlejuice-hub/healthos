/**
 * What I've learned about you — the top of the AI tab (PLAN 248; owner, 3 Dec: "in ai chat add a part where it lists what it
 * found of me, always showing newer ones first, rest collapsed"). One list from everything it knows: what you told it (its
 * memory — ✕ forgets one), what your own days showed (the record: leads and patterns that are holding, with the two
 * numbers drawn), how each experiment came out, and what it read in your journal. Newest first; the newest three open,
 * the rest folded by month. "new": since you last opened the tab.
 */

import { useState, type CSSProperties, type ReactNode } from "react";
import { act, getState, useStore } from "../lib/store";
import { STATE_WORDS } from "../lib/record";
import { dayLabel } from "../lib/time";
import { useRecord } from "./Record";

type Item = { id: string; at: number; text: string; from: string; color: string; icon: ReactNode; bars?: { on: number; off: number; a: string; b: string; name: string }; forget?: () => void };

const I = (d: string) => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const SAID = I("M7 8h10M7 12h6M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-6l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z");
const DATA = I("M4 19V5M4 19h16M8 15l4-5 3 3 5-6");
const TRIED = I("M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3");
const READ = I("M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11");
const num = (v: number) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-GB") : v.toFixed(1));
const month = (at: number) => new Date(at).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

export function Learned() {
  const ai = useStore((s) => s.ai);
  const rec = useRecord();
  const [since] = useState(() => getState().ai.seenAt);
  const items: Item[] = [
    ...ai.memory.map((m): Item => ({ id: `m:${m.id}`, at: m.at, text: m.text, from: "you told me", color: "var(--mood)", icon: SAID,
      forget: () => act.setAi((a) => ({ memory: a.memory.filter((x) => x.id !== m.id) })) })),
    ...[...rec.values()].filter(({ r }) => r.state !== "didn't hold").map(({ c, r }): Item => ({
      id: `r:${c.id}`, at: new Date(`${c.said}T12:00`).getTime(), text: c.text, from: `from your data · ${STATE_WORDS[r.state]}`, color: "var(--ok)", icon: DATA,
      bars: r.state === "checking" ? undefined : { on: r.meanOn, off: r.meanOff, a: c.from === "pattern" ? `${r.cause} days` : r.binary ? "with" : `more ${r.cause}`, b: c.from === "pattern" ? "others" : r.binary ? "without" : "less", name: r.name } })),
    ...ai.experiments.filter((x) => x.verdict).map((x): Item => ({ id: `x:${x.id}`, at: x.verdict!.at, text: `${x.name}: ${x.verdict!.text}`,
      from: `experiment · ${x.verdict!.state === "no-clear-change" ? "no clear change" : x.verdict!.state}`, color: "var(--supp)", icon: TRIED })),
    ...(ai.journalReads ?? []).map((j, k): Item => ({ id: `j:${j.at}:${k}`, at: j.at, text: j.text, from: "from your journal", color: "var(--kcal)", icon: READ })),
  ].sort((a, b) => b.at - a.at);
  if (!items.length) return null;
  const top = items.slice(0, 3), rest = items.slice(3);
  const months = rest.reduce<{ m: string; xs: Item[] }[]>((acc, x) => { const m = month(x.at); const g = acc.find((y) => y.m === m); if (g) g.xs.push(x); else acc.push({ m, xs: [x] }); return acc; }, []);
  const row = (x: Item) => {
    const max = x.bars ? Math.max(Math.abs(x.bars.on), Math.abs(x.bars.off)) || 1 : 1;
    return (
      <li key={x.id} className="lr-item" data-new={x.at > since || undefined} style={{ "--c": x.color } as CSSProperties}>
        <span className="lr-ic">{x.icon}</span>
        <div className="lr-tx">
          <b>{x.at > since && <span className="lr-new">new</span>}{x.text}</b>
          <small>{x.from} · {dayLabel(x.at)}</small>
          {x.bars && <div className="lr-bars" role="img" aria-label={`${x.bars.name}: ${num(x.bars.on)} (${x.bars.a}) vs ${num(x.bars.off)} (${x.bars.b})`}>
            {([[x.bars.a, x.bars.on, true], [x.bars.b, x.bars.off, false]] as const).map(([l, v, hi]) => (
              <span key={l} className="lr-bar" data-hi={hi || undefined}><em>{l}</em><i style={{ width: `${Math.max(4, (Math.abs(v) / max) * 100)}%` }} /><b>{num(v)}</b></span>
            ))}
            <small>{x.bars.name}</small>
          </div>}
        </div>
        {x.forget && <button type="button" className="lr-x" aria-label={`Forget: ${x.text}`} onClick={x.forget}>✕</button>}
      </li>
    );
  };
  return (
    <section className="card learned" aria-label="What I've learned about you">
      <h3 className="lr-h">What I've learned about you <span>{items.length} · newest first</span></h3>
      <ul className="lr-list">{top.map(row)}</ul>
      {rest.length > 0 && <details className="lr-more">
        <summary>{rest.length} older</summary>
        {months.map((g) => <div key={g.m}><p className="lr-mo">{g.m}</p><ul className="lr-list">{g.xs.map(row)}</ul></div>)}
      </details>}
    </section>
  );
}
