/**
 * Today's Tempo blocks that could be a meal (PLAN 261), kept on this phone so the reminder plan (push/client syncPlan) can
 * put the stack's reminder in the lunch break instead of at a fixed time. Set by the day keeper when Tempo's day changes.
 */
import type { MealBlock } from "../supptiming";

const KEY = "healthos.meals";
export type MealDay = { day: string; blocks: MealBlock[] };

export function readMeals(): MealDay | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "null") as MealDay | null; } catch { return null; }
}
/** Today's blocks; true when that changed. */
export function setMeals(m: MealDay): boolean {
  const next = JSON.stringify(m);
  try { if (localStorage.getItem(KEY) === next) return false; localStorage.setItem(KEY, next); } catch { return false; }
  return true;
}
