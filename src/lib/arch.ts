/**
 * The arch (PLAN 235; owner, 1 Dec: "lets rethink this circle day stuff. i want sum similar to the arch we had like from
 * left (morning) - middle (midday, top point of arch), then night. we can make this fun, creative and visual"). The
 * waking day as the sun's path: 06:00 on the left horizon, 13:00 at the top, midnight on the right horizon — the morning
 * gets a quarter of the arch for its 7 hours, the afternoon and evening the other quarter for 11. Pure geometry.
 */

export const ARCH = { w: 340, h: 188, cx: 170, cy: 174, rPlan: 156, rReal: 136, wPlan: 7, wReal: 16, start: 360, top: 780, end: 1440 } as const;

/** The angle (radians, π = left horizon, π/2 = top, 0 = right horizon) for minutes after midnight. */
export function angleAt(min: number): number {
  if (min <= ARCH.start) return Math.PI;
  if (min >= ARCH.end) return 0;
  return min <= ARCH.top ? Math.PI - ((min - ARCH.start) / (ARCH.top - ARCH.start)) * (Math.PI / 2) : Math.PI / 2 - ((min - ARCH.top) / (ARCH.end - ARCH.top)) * (Math.PI / 2);
}

export function archPoint(min: number, r: number): [number, number] {
  const a = angleAt(min);
  return [ARCH.cx + r * Math.cos(a), ARCH.cy - r * Math.sin(a)];
}

/** An SVG path along the arch from one time to another (clockwise over the top). */
export function archPath(a: number, b: number, r: number): string {
  const lo = Math.max(ARCH.start, a), hi = Math.min(ARCH.end, b);
  if (hi - lo < 1) return "";
  const p = archPoint(lo, r), q = archPoint(hi, r);
  return `M${p[0].toFixed(1)} ${p[1].toFixed(1)} A${r} ${r} 0 0 1 ${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
}

/** The sky at a time of day, for the card's light: dawn, day, dusk, night. */
export function skyOf(min: number): "dawn" | "day" | "dusk" | "night" {
  return min < 360 || min >= 1290 ? "night" : min < 600 ? "dawn" : min < 1080 ? "day" : "dusk";
}
