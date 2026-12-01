import { describe, expect, it } from "vitest";
import { blend, cosine } from "./semantic";
import { notesOf } from "./notes";
import type { Entry } from "./types";

const es: Entry[] = [
  { id: "shower", kind: "notice", at: 1, text: "showering makes me refresh mentally" },
  { id: "gel", kind: "notice", at: 2, text: "bought a new shower gel" },
  { id: "knee", kind: "notice", at: 3, text: "my left knee hurts after squats" },
];
const notes = notesOf(es);

describe("blend", () => {
  it("without the model: the word search alone", () => {
    expect(blend("i feel not good mentally", notes, null).map((h) => h.id)).toEqual(["shower"]);
  });
  it("the meaning finds what the words miss — 'feeling flat' has no word in common", () => {
    expect(blend("feeling flat", notes, null)).toEqual([]);
    const cos = new Map([["shower", 0.51], ["gel", 0.2], ["knee", 0.12]]);
    expect(blend("feeling flat", notes, cos).map((h) => h.id)).toEqual(["shower"]);
  });
  it("words and meaning add up; a weak meaning alone isn't enough", () => {
    const cos = new Map([["shower", 0.6], ["gel", 0.44], ["knee", 0.3]]);
    const h = blend("shower", notes, cos);
    expect(h.map((x) => x.id)).toEqual(["shower", "gel"]);
    expect(h[0].score).toBeGreaterThan(h[1].score);
    expect(blend("knee", notes, new Map([["knee", 0.1]])).map((x) => x.id)).toEqual(["knee"]);
  });
  it("cosine of normalised vectors", () => {
    expect(cosine([1, 0], [1, 0])).toBe(1); expect(cosine([1, 0], [0, 1])).toBe(0);
  });
});
