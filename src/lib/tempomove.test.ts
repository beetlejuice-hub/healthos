import { describe, expect, it } from "vitest";
import { batches, moveRows, MOVE_TABLES } from "./tempomove";

describe("moving Tempo in", () => {
  it("makes every row the new owner's", () => {
    expect(moveRows([{ id: "a", user_id: "tempo-me", title: "Gym" }], "hos-me")).toEqual([{ id: "a", user_id: "hos-me", title: "Gym" }]);
  });
  it("puts a piece after its root, and a root after its own parent", () => {
    const rows = [{ id: "c", parent_id: "b" }, { id: "b", parent_id: "a" }, { id: "x", parent_id: null }, { id: "a", parent_id: null }];
    expect(moveRows(rows, "u", "parent_id").map((r) => r.id)).toEqual(["x", "a", "b", "c"]);
  });
  it("drops a pointer to a row that isn't there, and survives a loop", () => {
    const out = moveRows([{ id: "a", parent_id: "gone" }, { id: "p", parent_id: "q" }, { id: "q", parent_id: "p" }], "u", "parent_id");
    expect(out.find((r) => r.id === "a")!.parent_id).toBeNull();
    expect(out).toHaveLength(3);
    const ids = out.map((r) => r.id);
    for (const r of out) if (r.parent_id) expect(ids.indexOf(r.parent_id as string)).toBeLessThan(ids.indexOf(r.id as string));
  });
  it("batches in order", () => {
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(batches([], 2)).toEqual([]);
  });
  it("copies parents before what points at them", () => {
    const at = (t: string) => MOVE_TABLES.findIndex((x) => x.t === t);
    expect(at("recurrences")).toBeLessThan(at("items"));
    expect(at("items")).toBeLessThan(at("intervals"));
    expect(at("recurrences")).toBeLessThan(at("recurrence_exceptions"));
    expect(at("musts")).toBeLessThan(at("must_ticks"));
  });
});
