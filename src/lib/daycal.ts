/** Lanes for a calendar column (the day view on Today): overlapping blocks side by side. Pure. */

export type Span<T> = { b: T; a: number; z: number };
export type Placed<T> = Span<T> & { lane: number; lanes: number };

/** Each cluster of overlapping spans gets as many lanes as it needs; a span takes the first lane free at its start. */
export function lanesOf<T>(list: Span<T>[]): Placed<T>[] {
  const out: Placed<T>[] = [];
  let cluster: Placed<T>[] = [], end = -Infinity;
  const close = () => { const n = Math.max(1, ...cluster.map((p) => p.lane + 1)); cluster.forEach((p) => (p.lanes = n)); out.push(...cluster); cluster = []; };
  for (const x of [...list].sort((p, q) => p.a - q.a || q.z - p.z)) {
    if (x.a >= end && cluster.length) close();
    const used = new Set(cluster.filter((p) => p.z > x.a).map((p) => p.lane));
    let lane = 0; while (used.has(lane)) lane++;
    cluster.push({ ...x, lane, lanes: 1 }); end = Math.max(end, x.z);
  }
  if (cluster.length) close();
  return out;
}


/** Line up (owner, 2 Dec: "make it in order, which is going to start the 1st item, and add the others below it"): the first
 *  starts now, each next one right after the one before, on the 5 minutes. Returns each one's start (minutes of the day). */
export function lineUpSlots(durs: number[], nowMin: number): number[] {
  const out: number[] = [];
  let t = nowMin;
  durs.forEach((d, k) => { out.push(k === 0 ? Math.floor(nowMin) : t); t = Math.ceil(((k === 0 ? nowMin : t) + d) / 5) * 5; });
  return out;
}
