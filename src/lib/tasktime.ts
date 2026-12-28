import { LEN, lengthOf } from "./smartline";
import { atMinute, localDay, MIN, minuteOfDay } from "./time";

const ago = new RegExp(`^(.+?)\\s+(${LEN})\\s+(?:ago|earlier|back)$`, "i");
const length = new RegExp(`^(.+?)\\s+(?:for\\s+)?(${LEN})$`, "i");
const time = "(\\d{1,2})(?::(\\d{2}))?\\s*([ap]m)?";
const since = new RegExp(`^(.+?)\\s+(?:at|since|from)\\s+${time}$`, "i");
const range = new RegExp(`^(.+?)\\s+(?:(?:from|between)\\s+)?${time}\\s*(?:to|until|[-–—])\\s*${time}$`, "i");

type Span = { title: string; from: number; to?: number };
const invalid = "Check the time. Try “started reading 15m ago” or “log reading 30m”.";

/** For a past-tense command, an unqualified hour means its latest occurrence today.
 * A leading zero, 13–23 or am/pm is unambiguous. Never roll a future time into yesterday. */
function pastMinute(h: string, m: string | undefined, half: string | undefined, limit: number) {
  const hour = Number(h), mins = Number(m ?? 0);
  if (hour > 23 || mins > 59 || (half && (hour > 12 || hour < 1))) return NaN;
  if (half) return (hour % 12 + (half.toLowerCase() === "pm" ? 12 : 0)) * 60 + mins;
  const am = hour * 60 + mins;
  return hour > 0 && hour < 12 && h.length === 1 && am + 720 <= limit ? am + 720 : am;
}

/** Keep elapsed time separate from the requested countdown. "20m ago" never sets a 20m timer. */
export function taskTime(text: string, mode: "start" | "started" | "log", now: number): Span | string | null {
  const day = localDay(now), minute = minuteOfDay(now);
  const check = (title: string, from: number, to?: number): Span | string => {
    if (!Number.isFinite(from) || from > now || localDay(from) !== day || (to != null && !(to > from && to <= now))) return invalid;
    return { title: title.trim(), from, to };
  };
  const pair = range.exec(text);
  if (pair && (mode !== "start" || /\bfrom\b|\bbetween\b/i.test(text))) {
    const end = pastMinute(pair[5], pair[6], pair[7], minute);
    return check(pair[1], atMinute(day, pastMinute(pair[2], pair[3], pair[4], end)), atMinute(day, end));
  }
  if (mode === "log") {
    const m = length.exec(text);
    if (!m) return null;
    const min = lengthOf(m[2]);
    if (!min || min > 720) return invalid;
    const at = since.exec(m[1]);
    const from = at ? atMinute(day, pastMinute(at[2], at[3], at[4], minute)) : now - min * MIN;
    return check(at?.[1] ?? m[1], from, at ? from + min * MIN : now);
  }
  const rel = ago.exec(text);
  if (rel) {
    const min = lengthOf(rel[2]);
    return min && min <= 1440 ? check(rel[1], now - min * MIN) : invalid;
  }
  if (/\b(?:ago|earlier|back)$/.test(text) && /\d/.test(text)) return invalid;
  if (mode === "started" || /\bsince\b/i.test(text)) {
    const at = since.exec(text);
    if (at) return check(at[1], atMinute(day, pastMinute(at[2], at[3], at[4], minute)));
    if (/\b(?:at|since|from)\s+\d/i.test(text)) return invalid;
  }
  return null;
}
