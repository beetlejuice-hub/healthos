import { describe, expect, it } from "vitest";
import { placeOf, skyAt, sunAltitude, sunTimes } from "./sun";

const pest = placeOf("Europe/Budapest", -60), at = (s: string) => new Date(s);
const mins = (d: Date | null) => (d ? d.getUTCHours() * 60 + d.getUTCMinutes() : -1);

describe("the sun", () => {
  it("rises and sets when the almanac says, within five minutes", () => {
    // Budapest, 28 Dec 2026: 07:31–16:00 CET. 21 June: 04:46–20:45 CEST.
    const w = sunTimes(at("2026-12-27T23:00:00Z"), at("2026-12-28T23:00:00Z"), pest);
    expect(Math.abs(mins(w.rise) - (6 * 60 + 31))).toBeLessThanOrEqual(5);
    expect(Math.abs(mins(w.set) - 15 * 60)).toBeLessThanOrEqual(5);
    const s = sunTimes(at("2026-06-20T22:00:00Z"), at("2026-06-21T22:00:00Z"), pest);
    expect(Math.abs(mins(s.rise) - (2 * 60 + 46))).toBeLessThanOrEqual(5);
    expect(Math.abs(mins(s.set) - (18 * 60 + 45))).toBeLessThanOrEqual(5);
  });
  it("stands at 90 − latitude + tilt at midsummer noon", () => {
    expect(sunAltitude(at("2026-06-21T10:46:00Z"), pest)).toBeCloseTo(90 - 47.5 + 23.43, 0);
  });
  it("goes through the five skies in order over a winter day", () => {
    const seen: string[] = [];
    for (let t = at("2026-12-28T00:00:00Z").getTime(); t < at("2026-12-28T22:00:00Z").getTime(); t += 6e5) {
      const k = skyAt(new Date(t), pest); if (seen.at(-1) !== k) seen.push(k);
    }
    expect(seen).toEqual(["night", "dawn", "golden", "midday", "golden", "dusk", "night"]);
  });
  it("copes with places where the sun doesn't set, and zones it doesn't know", () => {
    expect(sunTimes(at("2026-06-21T00:00:00Z"), at("2026-06-22T00:00:00Z"), [75, 20])).toEqual({ rise: null, set: null });
    expect(placeOf("Nowhere/Land", -120)).toEqual([40, 30]);
  });
});
