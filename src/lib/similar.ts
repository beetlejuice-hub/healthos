/**
 * **"You already put that there" (20 Oct).** *"if i type the same or really similar task thats
 * already set or no time (AND ACTIVE!), can it just subtly remind me"*. Same or nearly the same
 * title, ignoring case, accents and punctuation: equal, one inside the other (4+ letters), or a
 * typo or two apart. Pure.
 */

export const normal = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}

export function similar(a: string, b: string): boolean {
  const x = normal(a);
  const y = normal(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const short = Math.min(x.length, y.length);
  if (short >= 4 && (x.includes(y) || y.includes(x))) return true;
  if (short < 4) return false;
  return distance(x, y) / Math.max(x.length, y.length) <= 0.2;
}

/** The first active one that's similar — the soonest, since the list comes soonest first. */
export function alreadyThere<T extends { title: string }>(typed: string, active: T[]): T | null {
  if (normal(typed).length < 3) return null;
  return active.find((a) => similar(typed, a.title)) ?? null;
}
