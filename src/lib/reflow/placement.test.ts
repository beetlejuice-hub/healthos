import { describe, expect, it } from "vitest";
import { findSlot, gapsIn, type Busy } from "./placement";

const DAY = { from: 7 * 60, to: 22 * 60 }; // 07:00 – 22:00
const b = (start: number, dur: number): Busy => ({ start, dur });
const WHOLE = { from: null, to: null };

describe("gapsIn", () => {
  it("finds the holes around what's already there", () => {
    expect(gapsIn([b(540, 60), b(720, 60)], DAY.from, DAY.to)).toEqual([
      [420, 540],
      [600, 720],
      [780, 1320],
    ]);
  });

  it("never invents a gap between two overlapping blocks", () => {
    // 09:00–11:00 and 09:30–10:00: the second is swallowed, so there is no hole at 09:30.
    expect(gapsIn([b(540, 120), b(570, 30)], 540, 660)).toEqual([]);
  });

  it("clips to the range it was asked about", () => {
    expect(gapsIn([b(540, 60)], 500, 620)).toEqual([
      [500, 540],
      [600, 620],
    ]);
  });

  it("returns nothing when the range is empty or inverted", () => {
    expect(gapsIn([], 600, 600)).toEqual([]);
    expect(gapsIn([], 700, 600)).toEqual([]);
  });
});

describe("findSlot", () => {
  it("takes the first opening, not the best-fitting one", () => {
    // A 20m chore with a 30m hole at 09:00 and a perfect 20m hole at 15:00 goes at 09:00 —
    // the question is "when can I get this done", not "where does it fit most neatly".
    const busy = [b(420, 120), b(570, 300), b(890, 30)];
    expect(findSlot(busy, 20, WHOLE, DAY, DAY.from)).toEqual({ start: 540, inWindow: true });
  });

  it("an untouched chore may go anywhere in the day", () => {
    expect(findSlot([b(420, 600)], 30, WHOLE, DAY, DAY.from)).toEqual({
      start: 1020,
      inWindow: true,
    });
  });

  it("stays inside a window once you set one", () => {
    // Free all morning, but the window says afternoon only.
    const found = findSlot([], 30, { from: 14 * 60, to: 18 * 60 }, DAY, DAY.from);
    expect(found).toEqual({ start: 840, inWindow: true });
  });

  it("flags it rather than silently overstepping the window", () => {
    // The window is full, so the only option is outside it. This is the case the whole
    // feature turns on: it comes back marked, so the app can ask instead of just doing it.
    const busy = [b(14 * 60, 4 * 60)]; // fills 14:00–18:00 exactly
    const found = findSlot(busy, 30, { from: 14 * 60, to: 18 * 60 }, DAY, DAY.from);
    expect(found).toEqual({ start: 420, inWindow: false });
  });

  it("says nothing fits when the whole day is full", () => {
    expect(findSlot([b(420, 900)], 30, WHOLE, DAY, DAY.from)).toBeNull();
  });

  it("never places anything in the past", () => {
    // It is 15:00. The morning is wide open and irrelevant.
    const found = findSlot([], 30, WHOLE, DAY, 15 * 60);
    expect(found).toEqual({ start: 900, inWindow: true });
  });

  it("respects `now` even when the window opened earlier", () => {
    const found = findSlot([], 30, { from: 9 * 60, to: 20 * 60 }, DAY, 15 * 60);
    expect(found!.start).toBe(900);
  });

  it("needs the gap to actually be big enough", () => {
    // 25 minutes free between two blocks, and a 30-minute chore. It goes after them.
    const busy = [b(540, 60), b(625, 60)];
    const found = findSlot(busy, 30, WHOLE, DAY, 540);
    expect(found).toEqual({ start: 685, inWindow: true });
  });
});
