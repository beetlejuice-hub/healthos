/** What to say about the task he switched away from (PLAN 265). Pure, so it can be tested without the database. */
import { hm, type TempoItem } from "./tempoday";
import type { Away } from "./tasklog";

export type SwitchedSaid = Pick<Away, "how" | "worked" | "left"> & { was: Pick<TempoItem, "title">; /** The minute the rest starts; null: no time today. */ to: number | null };
const mins = (n: number) => (n >= 60 ? `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ""}` : `${n} min`);
export function saySwitched(s: SwitchedSaid): string {
  if (s.how === "back") return `${s.was.title} ${s.to == null ? "has no time now" : `back at ${hm(s.to)}`}`;
  if (s.how === "pause") return `${s.was.title} paused, ${mins(s.left)} left ${s.to == null ? "with no time yet" : `at ${hm(s.to)}`}`;
  return `${s.was.title} done, ${mins(Math.max(1, s.worked))}`;
}
