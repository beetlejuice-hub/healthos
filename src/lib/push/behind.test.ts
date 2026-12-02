import { describe, expect, it } from "vitest";
import { behindReminders } from "./behind";

describe("behind (PLAN 241: reminded when behind)", () => {
  const at = new Date("2026-12-02T10:00:00").getTime();
  it("a push 10 min after a block's start, tagged per block", () => {
    const r = behindReminders(at - 60_000, [{ id: "a", title: "Thesis", at }]);
    expect(r).toEqual([{ at: at + 600_000, title: "Thesis — not started yet", body: "Planned for 10:00. Start it and the rest of the day moves to fit.", url: "/#today", tag: "behind:a" }]);
  });
  it("none once its moment has passed", () => {
    expect(behindReminders(at + 11 * 60_000, [{ id: "a", title: "Thesis", at }])).toEqual([]);
  });
});
