/** What went wrong, in words: Supabase refuses with a plain object, not an Error, and `String()` of that is "[object Object]". */
export function errText(e: unknown): string {
  if (typeof e === "string") return e;
  const m = e && typeof e === "object" ? (e as { message?: unknown }).message : null;
  return typeof m === "string" && m.trim() ? m : "no answer";
}
