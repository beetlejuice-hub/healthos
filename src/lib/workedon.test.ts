import { describe, expect, it } from "vitest";
import { workedLine, workedOnSection } from "./workedon";
import type { TempoItem } from "./tempoday";

const it0 = (p: Partial<TempoItem>): TempoItem => ({ id: "a", title: "Client edit", category: "work", kind: "task", start: 9 * 60, dur: 120, state: "planned", day: "2026-12-05", ...p });

describe("what he worked on, for Claude (PLAN 255)", () => {
  it("a done block: real times, minutes against the plan, steps and note", () => {
    const l = workedLine(it0({ state: "done", actualStart: "2026-12-05T09:10:00", actualEnd: "2026-12-05T11:40:00", planDur: 120,
      steps: [{ t: "cut v1", done: true }, { t: "export", done: false }], notes: "slow\nstart" }));
    expect(l).toBe('- 09:10–11:40 Client edit (work; done, 150 min of 120 planned) — steps 1/2: ✓ cut v1; · export — note: "slow start"');
  });
  it("newest day first; yesterday's never-touched plans are left out; buffers too", () => {
    const s = workedOnSection([
      it0({ id: "1", day: "2026-12-04", state: "done", actualStart: "2026-12-04T08:00:00", actualEnd: "2026-12-04T08:30:00", title: "Gym" }),
      it0({ id: "2", day: "2026-12-04", state: "planned", title: "Never done" }),
      it0({ id: "3", day: "2026-12-05", title: "Plan today" }),
      it0({ id: "4", day: "2026-12-05", kind: "buffer", title: "Buffer" }),
    ], "2026-12-05");
    expect(s).toContain("## What they worked on");
    expect(s.indexOf("Today (2026-12-05)")).toBeLessThan(s.indexOf("Yesterday (2026-12-04)"));
    expect(s).toContain("Plan today"); expect(s).toContain("Gym"); expect(s).not.toContain("Never done"); expect(s).not.toContain("Buffer");
  });
  it("nothing: no section", () => expect(workedOnSection([], "2026-12-05")).toBe(""));
});
