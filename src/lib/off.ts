/**
 * Open Food Facts — the free, open food database (millions of products, Hungarian brands
 * included). Search is a plain HTTPS call from the browser; no key. A product becomes a `Food`
 * only when it has calories per 100 g — anything without them can't be logged honestly.
 */

import type { Food } from "./types";

type OffProduct = {
  code?: string;
  product_name?: string;
  product_name_en?: string;
  product_name_hu?: string;
  /** A comma-separated string from the classic API, an array from the newer search. */
  brands?: string | string[];
  serving_quantity?: number | string;
  image_front_small_url?: string;
  image_small_url?: string;
  nutriments?: Record<string, number | string | undefined>;
  /** Its Nutri-Score as Open Food Facts worked it out ("a"–"e"; "unknown", "not-applicable" otherwise). */
  nutriscore_grade?: string;
};

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};

/** One Open Food Facts product → a `Food`, or null when it lacks a name or calories. */
export function fromOff(p: OffProduct): Food | null {
  const name = (p.product_name || p.product_name_hu || p.product_name_en || "").trim();
  const n = p.nutriments ?? {};
  let kcal = num(n["energy-kcal_100g"]);
  if (kcal === null) { const kj = num(n["energy_100g"]); if (kj !== null) kcal = kj / 4.184; }
  if (!name || kcal === null) return null;
  const serving = num(p.serving_quantity);
  // Caffeine comes in g per 100 g; over 0.4 g (an espresso is ~0.2) is a unit mix-up, not a drink.
  const caf = num(n["caffeine_100g"]), abv = num(n["alcohol_100g"]);
  const img = p.image_front_small_url || p.image_small_url;
  return {
    id: `off:${p.code ?? name}`,
    name,
    brand: (Array.isArray(p.brands) ? p.brands[0] : p.brands?.split(",")[0])?.trim() || undefined,
    per100: { kcal: Math.round(kcal), p: num(n["proteins_100g"]) ?? 0, c: num(n["carbohydrates_100g"]) ?? 0, f: num(n["fat_100g"]) ?? 0 },
    servingG: serving && serving > 0 ? serving : undefined,
    source: "off",
    barcode: p.code,
    img: img && /^https:\/\/[a-z0-9.-]*openfoodfacts\.(org|net)\//.test(img) ? img : undefined,
    caffeine100: caf != null && caf > 0 && caf <= 0.4 ? Math.round(caf * 1000 * 10) / 10 : undefined,
    alcohol100: abv != null && abv > 0 && abv <= 80 ? abv : undefined,
    // the food score's quality (PLAN 139): the pack's own grade, and what it's made from when the label says
    ...gradeOf(p.nutriscore_grade),
    ...nutriOf(n),
    ...microOf(n),
  };
}

/** Open Food Facts' Nutri-Score, when it has one. */
const gradeOf = (g: unknown): Pick<Food, "grade"> => (typeof g === "string" && /^[a-e]$/.test(g.toLowerCase()) ? { grade: g.toLowerCase() as NonNullable<Food["grade"]> } : {});
/** Sugar, saturated fat, salt and fibre per 100 g — all four, or none (a grade from half a label would be a guess). */
function nutriOf(n: Record<string, number | string | undefined>): Pick<Food, "nutri"> {
  const sugar = num(n["sugars_100g"]), satFat = num(n["saturated-fat_100g"]), fiber = num(n["fiber_100g"]);
  const salt = num(n["salt_100g"]) ?? (num(n["sodium_100g"]) != null ? num(n["sodium_100g"])! * 2.5 : null);
  return sugar != null && satFat != null && salt != null && fiber != null ? { nutri: { sugar, satFat, salt, fiber } } : {};
}

/** Minerals and vitamins per 100 g as the label has them (PLAN 234) — Open Food Facts keeps them in grams. */
export function microOf(n: Record<string, number | string | undefined>): Pick<Food, "micro"> {
  const g = (k: string, scale: number) => { const v = num(n[`${k}_100g`]); return v == null ? null : Math.round(v * scale * 1000) / 1000; };
  const m: NonNullable<Food["micro"]> = {};
  const put = (k: keyof NonNullable<Food["micro"]>, v: number | null) => { if (v != null && v >= 0) m[k] = v; };
  put("sodium", g("sodium", 1000)); put("potassium", g("potassium", 1000)); put("magnesium", g("magnesium", 1000)); put("calcium", g("calcium", 1000));
  put("iron", g("iron", 1000)); put("zinc", g("zinc", 1000)); put("vitC", g("vitamin-c", 1000)); put("vitD", g("vitamin-d", 1e6));
  put("b12", g("vitamin-b12", 1e6)); put("folate", g("folates", 1e6) ?? g("vitamin-b9", 1e6)); put("omega3", g("omega-3-fat", 1));
  return Object.keys(m).length ? { micro: m } : {};
}

export const OFF_FIELDS = "code,product_name,product_name_en,product_name_hu,brands,serving_quantity,image_front_small_url,image_small_url,nutriments,nutriscore_grade";

/**
 * Search Open Food Facts. Tries their newer search service first (fast, relevance-ranked), and
 * falls back to the classic endpoint if it's down or finds nothing — either can be flaky, and a
 * food search that returns nothing is worse than a slow one.
 */
export async function searchOff(query: string, signal?: AbortSignal): Promise<Food[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const map = (list: OffProduct[] | undefined) => (list ?? []).map(fromOff).filter((f): f is Food => f !== null);
  try {
    const res = await fetch(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=40&fields=${OFF_FIELDS}`, { signal });
    if (res.ok) {
      const found = map(((await res.json()) as { hits?: OffProduct[] }).hits);
      if (found.length) return found;
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
  }
  const res = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=40&fields=${OFF_FIELDS}`, { signal });
  if (!res.ok) throw new Error(`Open Food Facts answered ${res.status}`);
  return map(((await res.json()) as { products?: OffProduct[] }).products);
}

/**
 * The app's food search: our Worker first (both databases, merged and cached), and Open Food Facts
 * directly if the Worker isn't there (local dev) or fails. Returns which sources answered.
 */
export async function searchFood(query: string, signal?: AbortSignal): Promise<{ foods: Food[]; via: "server" | "direct" }> {
  try {
    const r = await fetch(`/api/food?q=${encodeURIComponent(query.trim())}`, { signal });
    if (r.ok && (r.headers.get("content-type") ?? "").includes("application/json")) {
      const body = (await r.json()) as { foods: Food[]; sources?: { off: string; usda: string } };
      // Server up but both databases unreachable from it: the phone tries OFF itself.
      if (body.foods.length || body.sources?.off !== "error") return { foods: body.foods, via: "server" };
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
  }
  return { foods: await searchOff(query, signal), via: "direct" };
}
