/** What he marks about a day himself (PLAN 263), kept in the synced settings: a day off, a sick day, its main thing. Pure. */

export type DayMark = { skippedGaps?: string[]; off?: boolean; sick?: boolean; main?: { id: string; title: string; /** Its deadline, minutes from midnight. */ due?: number } };

/** Days kept: the score looks back two weeks. */
export const MARK_DAYS = 30;

/** The marks with one day changed: what's off is dropped, an empty day goes, only the newest days stay. */
export function withMark(all: Record<string, DayMark> | undefined, day: string, patch: Partial<DayMark>): Record<string, DayMark> {
  const m = { ...all?.[day], ...patch }, clean: DayMark = { ...(m.off ? { off: true } : {}), ...(m.sick ? { sick: true } : {}), ...(m.main ? { main: m.main } : {}) };
  if (m.skippedGaps?.length) clean.skippedGaps = m.skippedGaps;
  const rest = Object.entries(all ?? {}).filter(([d]) => d !== day);
  if (Object.keys(clean).length) rest.push([day, clean]);
  return Object.fromEntries(rest.sort(([a], [b]) => a.localeCompare(b)).slice(-MARK_DAYS));
}
