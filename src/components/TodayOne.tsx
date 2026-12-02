/**
 * Today, one style (PLAN 247; owner, 2 Dec: "PLS REDO THE TODAY PAGE, it looks like its put together from diff blocks,
 * doesnt have a main style, looks cheap" — he picked A, "One sheet", in prototypes/today-one.html). The task card is the
 * only box; everything under it is a section: a small label left, one action right, a hairline above. Here: that
 * section, the day as a ribbon, the gap question ("it should ask when ihave gaps in the day what was i doing. i also can
 * just skip it") and the numbers in one row.
 */

import type { CSSProperties, ReactNode } from "react";
import type { Block } from "../lib/dayline";
import type { Gap } from "../lib/gaps";
import { pace, type PaceKind } from "../lib/startnext";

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

/**
 * The waking day as one thin ribbon: done in its colour, still to come outlined, missed in red, the stretches nothing
 * was logged hatched, a glowing line at now. A tap opens the calendar under it.
 */
export function DayStrip({ blocks, dayStart, now, runEnd, missed, gaps, wake, bed, color, open, onToggle }: {
  blocks: Block[]; dayStart: number; now: number; runEnd: number | null; missed: Set<string>; gaps: Gap[];
  wake: number | null; bed: number; color: (b: Block) => string; open: boolean; onToggle: () => void;
}) {
  const m = (t: number) => (t - dayStart) / MIN, nowMin = m(now);
  const segs = blocks.filter((b) => b.state !== "skipped").map((b) => {
    const a = m(b.from), z = b.state === "running" ? Math.max(nowMin, runEnd != null ? m(runEnd) : nowMin) : m(b.to ?? b.from + 15 * MIN);
    const miss = b.state === "plan" && !!b.tempoId && missed.has(b.tempoId);
    return { id: b.id, a, z: Math.max(z, a + 4), kind: b.state === "done" ? "dn" : b.state === "running" ? "rn" : miss ? "ms" : "pl", c: color(b), title: b.title };
  });
  const from = Math.max(0, Math.floor(Math.min(wake != null ? m(wake) : 7 * 60, nowMin, ...segs.map((s) => s.a)) / 60) * 60);
  const to = Math.min(30 * 60, Math.ceil(Math.max(m(bed), nowMin + 30, ...segs.map((s) => s.z)) / 60) * 60);
  const pct = (min: number) => `${(((Math.min(to, Math.max(from, min)) - from) / (to - from)) * 100).toFixed(2)}%`;
  const w = (a: number, z: number) => `${Math.max(0.6, ((Math.min(to, z) - Math.max(from, a)) / (to - from)) * 100).toFixed(2)}%`;
  const step = to - from > 15 * 60 ? 180 : 120;
  const ticks: number[] = [];
  for (let h = from; h < to; h += step) ticks.push(h);
  if (to - ticks[ticks.length - 1] >= step / 2) ticks.push(to);
  return (
    <button type="button" className="t3-strip" aria-expanded={open} onClick={onToggle}
      aria-label={`The day from ${String(Math.floor(from / 60) % 24).padStart(2, "0")}:00: ${segs.filter((s) => s.kind === "dn").length} done${gaps.length ? `, ${gaps.length} stretch${gaps.length > 1 ? "es" : ""} with nothing logged` : ""}. ${open ? "Close" : "Open"} the calendar`}>
      <span className="t3-rib">
        {gaps.map((g) => <i key={g.id} className="gp" style={{ left: pct(m(g.from)), width: w(m(g.from), m(g.to)) }} />)}
        {segs.map((s) => <i key={s.id} className={s.kind} style={{ "--c": s.kind === "ms" ? "var(--miss)" : s.c, left: pct(s.a), width: w(s.a, s.z) } as CSSProperties} />)}
        <i className="nw" style={{ left: pct(nowMin) }} />
      </span>
      <span className="t3-ribt" aria-hidden="true">{ticks.map((h) => <span key={h} style={{ left: pct(h) }}>{String(Math.floor(h / 60) % 24).padStart(2, "0")}</span>)}</span>
    </button>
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
  /** Fills the bar this far, when there's no goal to pace against. */ fill?: number;
  /** "warn": amber. */ tone?: "warn" | "over";
  card?: string;
  /** The small "+" in its corner: log one now (the usual coffee, food). */ plus?: { aria: string; on: () => void };
};

const short = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));
const fmt = (n: number) => Math.round(n).toLocaleString("en-GB");

/**
 * Today so far, as one row of numbers: each against its goal with a tick at where you'd be by now (lib/startnext pace).
 * Amber only when it matters — behind the line, or over a ceiling. A tap opens its card under the row.
 */
export function SoFar({ tiles, nowMin, wakeMin, bedMin, opened, onTile }: { tiles: Tile[]; nowMin: number; wakeMin?: number; bedMin?: number; opened: string | null; onTile: (card: string) => void }) {
  const read = tiles.map((t) => {
    const p = t.goal && t.kind ? pace(t.kind, t.val, t.goal, nowMin, { wakeMin, bedMin }) : null;
    const tone = t.tone ?? (p && (p.state === "behind" || p.state === "over") ? (p.state === "over" ? "over" : "warn") : undefined);
    const say = t.say ?? (!p ? "" : p.state === "done" ? "goal reached" : p.state === "ok" ? "on the line" : p.state === "behind" ? `${fmt(p.gap)}${t.unit ?? ""} behind` : p.state === "near" ? `${fmt(p.gap)}${t.unit ?? ""} to go` : `${fmt(p.gap)}${t.unit ?? ""} over`);
    return { t, p, tone, say, fill: t.fill ?? (t.goal ? Math.min(1, t.val / t.goal) : 0) };
  });
  // the head names the one that matters most: the furthest behind
  const worst = read.filter((r) => r.tone === "warn" && r.p).sort((a, b) => (b.p!.gap / (b.t.goal ?? 1)) - (a.p!.gap / (a.t.goal ?? 1)))[0];
  return (
    <Sec label="So far" sub={worst ? `${worst.t.label.toLowerCase()} ${worst.say}` : read.some((r) => r.p) ? "on the line" : undefined} className="t3-sofar t2-status" aria="Today so far"
      right={<span className="t3-link" aria-hidden="true">tick = where you'd be by now</span>}>
      <div className="t3-tiles" data-n={tiles.length}>
        {read.map(({ t, p, tone, say, fill }) => {
          const inner = <>
            <b>{t.text ?? short(t.val)}{t.unit ? <small>{t.unit}</small> : null}</b>
            <span className="t3-tb"><i style={{ width: `${Math.round(fill * 100)}%` }} />{p && p.share > 0 && p.share < 1 && <i className="pc" style={{ left: `${Math.round(p.share * 100)}%` }} />}</span>
            <span className="t3-tl">{t.label.toLowerCase()}</span>
          </>;
          const aria = `${t.label}: ${t.text ?? fmt(t.val)}${t.unit ?? ""}${t.goal ? ` of ${fmt(t.goal)}${t.unit ?? ""}` : ""}${say ? ` · ${say}` : ""}`;
          const style = t.color ? { "--c": t.color } as CSSProperties : undefined;
          return (
            <div key={t.id} className="t3-cell" data-id={t.id} data-tone={tone} style={style}>
              {t.card ? <button type="button" className="t3-tile t2-tile" data-card={t.card} aria-expanded={opened === t.card} aria-label={aria} onClick={() => onTile(t.card!)}>{inner}</button>
                : <div className="t3-tile" role="img" aria-label={aria}>{inner}</div>}
              {t.plus && <button type="button" className="t3-plus" aria-label={t.plus.aria} onClick={t.plus.on}>+</button>}
            </div>
          );
        })}
      </div>
    </Sec>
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
