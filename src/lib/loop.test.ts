import { expect, it } from "vitest";
import { followUps, weekly } from "./loop";
import type { ThingDay } from "./threethings";
import { addDays } from "./time";
it("holds the same report until the next local Sunday, and caps suggestions at three", () => {
  const counts = { "2026-12-19": { draft: 5, sent: 2, review: 3, rescue: 2, dismiss: 3 }, "2026-12-20": { slow: 8 } };
  const w = weekly(counts, "2026-12-20");
  expect(w).toEqual(weekly(counts, "2026-12-26"));
  expect(w.active).toBe(1);
  expect(w.suggestions).toHaveLength(3);
  expect(weekly(counts, "2026-12-27").suggestions[0]).toContain("8 Say it");
  expect(weekly({}, "2026-12-27").suggestions).toEqual([]);
});
it("compares observed days only after a week, with no causal claims", () => {
  const d = "2026-12-01",
    trial = { [d]: ["move" as const, "protein" as const] };
  const days = Array.from({ length: 14 }, (_, k) => ({ day: addDays(d, k - 7), steps: k < 7 ? 3000 : 5000, protein: null }) as ThingDay);
  expect(followUps(trial, days, addDays(d, 6))).toEqual([]);
  const r = followUps(trial, days, addDays(d, 7));
  expect(r[0]).toContain("+2000 steps");
  expect(r[1]).toContain("too few");
});
