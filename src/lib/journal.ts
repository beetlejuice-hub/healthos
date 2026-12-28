/**
 * The journal (PLAN 239; owner, 2 Dec: "Journal in healthos: make it a small button or sum that opens a notes-like
 * infinite big page where i can just jot, note, every part of the day, ai reads it and analyzes from time to tme"). One
 * page a day (a "journal" entry), the days one after another like one long page. Coming back to it after a while puts
 * the time in, so the page reads as the day went. The AI gets the last week of it with everything else (lib/ai/context),
 * and now and then — when there's enough new, at most every 12 hours — reads it on its own and says what it noticed.
 * Pure.
 */

import type { Entry, EntryOf } from "./types";

export const JOURNAL = { stampAfterMin: 20, readEveryMs: 12 * 3600_000, minNewChars: 200, contextDays: 7, contextChars: 7000 } as const;

/** A day's pages as they're stored: one, or one per device when two were written on before they synced. */
export const journalPages = (entries: Entry[], day: string): EntryOf<"journal">[] =>
  entries.filter((e): e is EntryOf<"journal"> => e.kind === "journal" && e.day === day).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
/** Several pages of a day read as one, oldest first; nothing written is left out. */
const asOne = (pages: EntryOf<"journal">[]): EntryOf<"journal"> | undefined => {
  if (pages.length < 2) return pages[0];
  const texts = [...new Set(pages.map((p) => p.text.trim()).filter(Boolean))], edits = pages.flatMap((p) => p.edited ?? []);
  return { ...pages[0], text: texts.join("\n\n"), ...(edits.length ? { edited: Math.max(...edits) } : {}) };
};
export const journalDay = (entries: Entry[], day: string): EntryOf<"journal"> | undefined => asOne(journalPages(entries, day));
export const journalDays = (entries: Entry[]): EntryOf<"journal">[] =>
  [...new Set(entries.flatMap((e) => (e.kind === "journal" ? [e.day] : [])))].sort().map((d) => asOne(journalPages(entries, d))!);

const hm = (t: number) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

/** Words you wrote: the "— 14:20 —" lines the app puts in aren't yours. */
export const journalWords = (text: string) => (text.replace(/^— \d{1,2}:\d{2} —$/gm, " ").match(/[\p{L}\p{N}]+(?:['’.,:-][\p{L}\p{N}]+)*/gu) ?? []).length;

/** The time stamp to put in when writing starts again after a pause (or the day's first words): "— 14:20 —". */
export function stampFor(text: string, lastEdit: number | undefined, now: number): string {
  const lastLine = text.trimEnd().split("\n").at(-1) ?? "";
  if (/^— \d{2}:\d{2} —$/.test(lastLine.trim())) return "";
  if (!text.trim()) return `— ${hm(now)} —\n`;
  return lastEdit == null || now - lastEdit >= JOURNAL.stampAfterMin * 60_000 ? `${text.endsWith("\n") ? "" : "\n"}\n— ${hm(now)} —\n` : "";
}

/** The journal for the AI: the last week, newest last, each day's words (the oldest cut first when it's long). */
export function journalContext(entries: Entry[], today: string, label: (day: string) => string): string[] {
  const from = shift(today, -(JOURNAL.contextDays - 1));
  const days = journalDays(entries).filter((d) => d.day >= from && d.day <= today && d.text.trim());
  const out: string[] = [];
  let left: number = JOURNAL.contextChars;
  for (const d of [...days].reverse()) {
    const t = d.text.trim().replace(/\n{3,}/g, "\n\n");
    const piece = t.length > left ? `…${t.slice(t.length - left)}` : t;
    out.unshift(`### ${label(d.day)}${d.day === today ? " (today, so far)" : ""}\n${piece}`);
    left -= piece.length;
    if (left <= 200) break;
  }
  return out;
}

/** Whether it's time for the AI to read it again: enough new words since the last read, and 12 hours since. */
export function readDue(entries: Entry[], last: { at: number; chars: number } | undefined, now: number): boolean {
  const chars = journalDays(entries).reduce((a, d) => a + d.text.trim().length, 0);
  if (chars - (last?.chars ?? 0) < JOURNAL.minNewChars) return false;
  return !last || now - last.at >= JOURNAL.readEveryMs;
}
export const journalChars = (entries: Entry[]) => journalDays(entries).reduce((a, d) => a + d.text.trim().length, 0);

const shift = (day: string, n: number) => { const [y, m, d] = day.split("-").map(Number); const t = new Date(y, m - 1, d + n, 12); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };

export const JOURNAL_ASK = `Read my journal (under "## My journal" in the context) next to the rest of my data, and tell me what you notice — like a friend who read it, not a therapist:
- what keeps coming up, and what it goes with in my numbers (sleep, phone, food, training, how I felt) — with the numbers;
- one thing I might not have seen myself;
- one small thing to try, only if it fits.
Under 150 words. Goes with, never causes; no diagnosis. If something sounds worrying, say it's worth talking to someone.`;
