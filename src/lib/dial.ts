/**
 * The dial (PLAN 233; owner, 1 Dec: "i like A and C … easily visible understandable but keep data and logging options").
 * The whole day as a 24-hour clock, midnight at the bottom: the plan on the outer ring, what really happened on the inner
 * one — sleep, each block coloured by what it was, phone sessions in coral on top — and now as the hand. Arcs as SVG
 * paths, each knowing its block so a tap can say what it was. Pure.
 */

import type { Block } from "./dayline";
import type { PhoneSession } from "./phone";

export const DIAL = { size: 320, outer: 136, inner: 116, outerW: 10, innerW: 16 } as const;
const MIN = 60_000;

export type Arc = { id: string; d: string; color: string; title?: string; kind: "plan" | "real" | "phone" | "sleep" | "now" };

/** A colour for what a block is (colour only means something). */
export function colorOf(b: Pick<Block, "cat" | "title" | "state">): string {
  const t = `${b.cat} ${b.title}`.toLowerCase();
  if (/walk|outside|hike/.test(t)) return "var(--cat-outside)";
  if (/health|gym|workout|run|lift|train|cardio|swim|bike/.test(t)) return "var(--cat-train)";
  if (/eat|lunch|dinner|breakfast|cook|meal/.test(t)) return "var(--cat-food)";
  if (/social|friend|call|family|date/.test(t)) return "var(--cat-social)";
  if (/phone|scroll|instagram|tiktok|youtube/.test(t)) return "var(--cat-phone)";
  if (/rest|nap|chill|game|tv|reset/.test(t)) return "var(--cat-rest)";
  if (/admin|email|errand|chore|clean|bank|commute/.test(t)) return "var(--cat-admin)";
  return "var(--cat-work)";
}

const C = DIAL.size / 2;
/** A point on the dial for minutes after the day's midnight (0 at the bottom, clockwise: 6 left, 12 top, 18 right). */
export function pointAt(min: number, r: number): [number, number] {
  const a = (min / 1440) * 2 * Math.PI + Math.PI;
  return [C + r * Math.sin(a), C - r * Math.cos(a)];
}

export function arcPath(a: number, b: number, r: number): string {
  const lo = Math.max(0, Math.min(1440, a)), hi = Math.max(0, Math.min(1440, b));
  if (hi - lo < 1) return "";
  const p = pointAt(lo, r), q = pointAt(Math.min(hi, lo + 1439.9), r), large = hi - lo > 720 ? 1 : 0;
  return `M${p[0].toFixed(1)} ${p[1].toFixed(1)} A${r} ${r} 0 ${large} 1 ${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
}

export function dialArcs(o: { blocks: Block[]; phone: PhoneSession[] | null; sleep: { start: number; end: number }[]; dayStart: number; now: number }): Arc[] {
  const m = (t: number) => (t - o.dayStart) / MIN;
  const out: Arc[] = [];
  for (const s of o.sleep) { const d = arcPath(m(s.start), m(Math.min(s.end, o.now)), DIAL.inner); if (d) out.push({ id: `sleep:${s.start}`, d, color: "color-mix(in srgb, var(--supp) 35%, var(--c-track))", title: "Sleep", kind: "sleep" }); }
  for (const b of o.blocks) {
    if (b.state === "plan" || b.state === "skipped") { const d = arcPath(m(b.from), m(b.to ?? b.from), DIAL.outer); if (d) out.push({ id: b.id, d, color: "var(--c-dim)", title: b.title, kind: "plan" }); continue; }
    const end = b.to ?? o.now, d = arcPath(m(b.from), m(end), DIAL.inner);
    if (d) out.push({ id: b.id, d, color: colorOf(b), title: b.title, kind: b.state === "running" ? "now" : "real" });
  }
  for (const s of o.phone ?? []) { const d = arcPath(m(s.from), m(s.to ?? o.now), DIAL.inner); if (d) out.push({ id: `phone:${s.from}`, d, color: "var(--hr)", title: `${s.app}`, kind: "phone" }); }
  return out;
}
