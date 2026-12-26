import { describe, expect, it } from "vitest";
import { saySwitched } from "./switched";

const was = { title: "Client edit" };
describe("what became of the task he switched away from (PLAN 265)", () => {
  it("paused: what's left and when", () => {
    expect(saySwitched({ how: "pause", worked: 35, left: 85, was, to: 665 })).toBe("Client edit paused, 1 h 25 min left at 11:05");
    expect(saySwitched({ how: "pause", worked: 35, left: 45, was, to: null })).toBe("Client edit paused, 45 min left with no time yet");
  });
  it("just begun: back; the rest: done, with its minutes", () => {
    expect(saySwitched({ how: "back", worked: 1, left: 120, was, to: 700 })).toBe("Client edit back at 11:40");
    expect(saySwitched({ how: "done", worked: 115, left: 0, was, to: null })).toBe("Client edit done, 1 h 55 min");
  });
});
