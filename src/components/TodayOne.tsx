/**
 * Today, one style (PLAN 247; owner, 2 Dec: "PLS REDO THE TODAY PAGE, it looks like its put together from diff blocks,
 * doesnt have a main style, looks cheap" — he picked A, "One sheet", in prototypes/today-one.html). The task card is the
 * only box; everything under it is a section: a small label left, one action right, a hairline above. Here: that
 * section, the gap question ("it should ask when ihave gaps in the day what was i doing. i also can
 * just skip it") and the numbers in one row.
 */

import type { CSSProperties, ReactNode } from "react";
import type { Gap } from "../lib/gaps";
import { pace, type PaceKind } from "../lib/startnext";
import { Ring } from "./Ring";

const MIN = 60_000;
const clockOf = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** A section of the sheet: label (and a quiet word after it) left, one action right. */
export function Sec({ label, sub, right, className = "", aria, id, children }: { label: ReactNode; sub?: ReactNode; right?: ReactNode; className?: string; aria?: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className={`t3-sec ${className}`} aria-label={aria ?? (typeof label === "string" ? label : undefined)}>
      <header className="t3-sh"><h2 className="t3-lab">{label}{sub != null && sub !== "" ? <span> · {sub}</span> : null}</h2>{right}</header>
      {children}
    </section>
  );
}

/** A stretch with nothing logged: what were you doing? One tap answers, Skip never asks again. */
export function GapAsk({ gap, choices, busy, onPick, onType, onSkip }: { gap: Gap; choices: { what: string; cat: string }[]; busy: boolean; onPick: (what: string) => void; onType: () => void; onSkip: () => void }) {
  const mins = Math.round((gap.to - gap.from) / MIN), len = mins >= 60 ? `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60}` : ""}` : `${mins} min`;
  return (
    <div className="t3-gap" role="group" aria-label="What were you doing">
      <div className="t3-gap-q"><b>{gap.open ? `Since ${clockOf(gap.from)}` : `${clockOf(gap.from)}–${clockOf(gap.to)}`} <span>· {len}, nothing logged</span></b>
        <button type="button" className="t3-ghost" onClick={onSkip}>Skip</button></div>
      <div className="t3-chips">
        {choices.map((c) => <button key={c.what} type="button" className="t3-chip" data-cat={c.cat} disabled={busy} onClick={() => onPick(c.what)}>{c.what}</button>)}
        <button type="button" className="t3-chip t3-chip-q" onClick={onType}>+ type</button>
      </div>
    </div>
  );
}

export type Tile = {
  id: string; label: string; val: number; goal?: number; unit?: string; kind?: PaceKind; color?: string;
  /** The number as shown, when it isn't val (1.8k, 3/5). */ text?: string;
  /** Under the number (the tile's aria-label carries it too). */ say?: string;
  /** Under the number on the first screen: what it is, against what ("Protein / 160 g"). */ of?: string;
  /** Fills the bar this far, when there's no goal to pace against. */ fill?: number;
  /** "warn": amber. */ tone?: "warn" | "over";
  card?: string; /** A tap goes there instead of opening a card (last night → Sleep). */ href?: string;
  /** The small "+" in its corner: log one now (the usual coffee, food). */ plus?: { aria: string; on: () => void };
};

const pic = (d: string) => <svg className="rg-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
/** The picture in each ring, so four rings aren't told apart by colour alone. */
const TILE_ICON: Record<string, ReactNode> = {
  p: pic("M7 3.5v5.2a2.6 2.6 0 0 0 5.2 0V3.5M9.6 3.5v17M17 20.5v-7.3c-1.8-.6-2.6-2.4-2.6-4.7 0-2.7 1-5 2.6-5z"),
  kcal: pic("M12 3.5c.5 3.4 4.8 5 4.8 9.8a4.8 4.8 0 0 1-9.6 0c0-2 1-3 1.7-4.1.6 1.2 1.3 1.7 2 1.8-.3-2.9 0-5.2 1.1-7.5z"),
  steps: pic("M4 16.5h16.5M4 16.5V9.2c1.7 1 3.5.8 4.6-1.2l5.2 4.7c1.7 1.3 6.7.9 6.7 3.8M11 10.3l-1.5 1.5M13.2 12.2l-1.5 1.5"),
  sleep: pic("M19.5 14.3A8 8 0 0 1 9.7 4.5a8 8 0 1 0 9.8 9.8z"),
  caf: pic("M5 9h11v5.5a4.5 4.5 0 0 1-4.5 4.5h-2A4.5 4.5 0 0 1 5 14.5zM16 10.5h1.5a2.3 2.3 0 0 1 0 4.6H16M8.5 3.5v2M12 3.5v2"),
  feel: pic("M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM8.5 14c1.8 2.2 5.2 2.2 7 0M9 9.8v.1M15 9.8v.1"),
};

const short = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));
const fmt = (n: number) => Math.round(n).toLocaleString("en-GB");

/**
 * Today so far, as one row of numbers: each against its goal with a tick at where you'd be by now (lib/startnext pace).
 * Amber only when it matters — behind the line, or over a ceiling. A tap opens its card under the row. `bare`: the four on
 * the first screen, no head (PLAN 265); the others sit under "More for today" with theirs.
 */
export function SoFar({ bare = false, tiles, nowMin, wakeMin, bedMin, opened, onTile }: { bare?: boolean; tiles: Tile[]; nowMin: number; wakeMin?: number; bedMin?: number; opened: string | null; onTile: (card: string) => void }) {
  const read = tiles.map((t) => {
    const p = t.goal && t.kind ? pace(t.kind, t.val, t.goal, nowMin, { wakeMin, bedMin }) : null;
    const tone = t.tone ?? (p && (p.state === "behind" || p.state === "over") ? (p.state === "over" ? "over" : "warn") : undefined);
    const say = t.say ?? (!p ? "" : p.state === "done" ? "goal reached" : p.state === "ok" ? "on the line" : p.state === "behind" ? `${fmt(p.gap)}${t.unit ?? ""} behind` : p.state === "near" ? `${fmt(p.gap)}${t.unit ?? ""} to go` : `${fmt(p.gap)}${t.unit ?? ""} over`);
    return { t, p, tone, say, fill: t.fill ?? (t.goal ? Math.min(1, t.val / t.goal) : 0) };
  });
  // the head names the one that matters most: the furthest behind
  const worst = read.filter((r) => r.tone === "warn" && r.p).sort((a, b) => (b.p!.gap / (b.t.goal ?? 1)) - (a.p!.gap / (a.t.goal ?? 1)))[0];
  const row = (
    <div className="t3-tiles" data-n={tiles.length}>
      {read.map(({ t, p, tone, say, fill }) => {
        const inner = <>
          {bare && <Ring fill={fill} tick={p && p.share < 1 ? p.share : null}>{TILE_ICON[t.id]}</Ring>}
          <b>{t.text ?? short(t.val)}{t.unit ? <small>{t.unit}</small> : null}</b>
          {!bare && <span className="t3-tb"><i style={{ width: `${Math.round(fill * 100)}%` }} />{p && p.share > 0 && p.share < 1 && <i className="pc" style={{ left: `${Math.round(p.share * 100)}%` }} />}</span>}
          <span className="t3-tl">{bare && t.of ? t.of : bare ? t.label : t.label.toLowerCase()}</span>
        </>;
        const aria = `${t.label}: ${t.text ?? fmt(t.val)}${t.unit ?? ""}${t.goal ? ` of ${fmt(t.goal)}${t.unit ?? ""}` : ""}${say ? ` · ${say}` : ""}`;
        const style = t.color ? { "--c": t.color } as CSSProperties : undefined;
        return (
          <div key={t.id} className="t3-cell" data-id={t.id} data-tone={tone} style={style}>
            {t.card ? <button type="button" className="t3-tile t2-tile" data-card={t.card} aria-expanded={opened === t.card} aria-label={aria} onClick={() => onTile(t.card!)}>{inner}</button>
              : t.href ? <a className="t3-tile" href={t.href} aria-label={aria}>{inner}</a>
              : <div className="t3-tile" role="img" aria-label={aria}>{inner}</div>}
            {t.plus && <button type="button" className="t3-plus" aria-label={t.plus.aria} onClick={t.plus.on}>+</button>}
          </div>
        );
      })}
    </div>
  );
  if (bare) return <section className="card t3-top t2-status" aria-label="Today so far">{row}</section>;
  return (
    <Sec label="Also today" sub={worst ? `${worst.t.label.toLowerCase()} ${worst.say}` : undefined} className="t3-sofar t2-status" aria="Also today">{row}</Sec>
  );
}

/** One row of "Needs you": a dot, what, a line under it, its buttons. */
export function NeedRow({ color, title, sub, children, k }: { color?: string; title: ReactNode; sub?: ReactNode; children?: ReactNode; k?: string }) {
  return (
    <div className="t3-row" data-row={k} style={color ? { "--c": color } as CSSProperties : undefined}>
      <i className="t3-dot" />
      <span className="t3-tx"><b>{title}</b>{sub && <small>{sub}</small>}</span>
      {children && <span className="t3-acts">{children}</span>}
    </div>
  );
}
