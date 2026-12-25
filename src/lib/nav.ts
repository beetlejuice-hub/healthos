export type Route = "plan" | "day" | "today" | "log" | "workout" | "insights" | "ai" | "settings" | "dev" | "journal";
export const ROUTES: Route[] = ["plan", "day", "today", "log", "workout", "insights", "ai", "settings", "dev", "journal"];

/** Current route and optional sub-path from the hash: `#log/drink` → ["log", "drink"]. */
export function readRoute(): [Route, string | undefined] {
  const [r, sub] = location.hash.slice(1).split("/") as [Route, string | undefined];
  return [ROUTES.includes(r) ? r : "today", sub];
}

export const go = (r: Route, sub?: string) => { location.hash = sub ? `${r}/${sub}` : r; };

/** Today's folded cards open on this (components/FoldCard). */
export const OPEN_CARD = "healthos:open-card";
/** Go to a card on Today, opening it first when it's folded (PLAN 151). */
export function openCard(id: string) {
  window.dispatchEvent(new CustomEvent(OPEN_CARD, { detail: id }));
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
}

/** A day and time for Log to open on, set by Today's catch-up ("No dinner logged yesterday → Log it") and read once by Log. */
export const LOG_FOR_KEY = "healthos.logFor";

/** "Took which?" for a slot's stack (components/SuppSheet; PLAN 261): the reminder opens it by hash, Today by this. */
export const SUPP_SHEET = "healthos:supp-sheet";
export const openSuppSheet = (slot: "morning" | "midday" | "evening") => window.dispatchEvent(new CustomEvent(SUPP_SHEET, { detail: slot }));
