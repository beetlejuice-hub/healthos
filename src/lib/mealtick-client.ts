/** Ticks the plan's meal blocks from the food you log (lib/mealtick decides), on whatever page you're on. */
import { mealTicks, type Ticked } from "./mealtick";
import { getState, subscribe } from "./store";
import { onTempo, tempoDone, tempoNow, tempoReopen } from "./tempo-client";
import { localDay } from "./time";

const KEY = "healthos-mealtick-v1";
const read = (day: string): Ticked => { try { const x = JSON.parse(localStorage.getItem(KEY) ?? "null") as { day: string; of: Ticked } | null; return x?.day === day ? x.of : {}; } catch { return {}; } };
const write = (day: string, of: Ticked) => { try { localStorage.setItem(KEY, JSON.stringify({ day, of })); } catch { /* private */ } };

let busy = false;
async function look() {
  if (busy || !tempoNow().length) return;
  const now = new Date(), day = localDay(now.getTime()), was = read(day);
  const { done, back, seen } = mealTicks(tempoNow(), getState().entries, day, now.getHours() * 60 + now.getMinutes(), was);
  if (!done.length && !back.length && !seen.length) return;
  busy = true;
  const of = { ...was };
  for (const id of seen) of[id] = [];
  // written down first: a tick that fails is left to him, never tried over and over
  for (const d of done) of[d.item.id] = d.by;
  for (const i of back) delete of[i.id];
  write(day, of);
  try { for (const d of done) await tempoDone(d.item); for (const i of back) await tempoReopen(i); } catch { /* offline: the block stays as it was */ } finally { busy = false; }
}

export function startMealTick(): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  const soon = () => { clearTimeout(t); t = setTimeout(() => void look(), 1500); }; // several foods at once: one look
  const a = subscribe(soon), b = onTempo(soon);
  soon();
  return () => { clearTimeout(t); a(); b(); };
}
