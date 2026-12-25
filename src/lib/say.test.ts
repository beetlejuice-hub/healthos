import { describe, expect, it } from "vitest";
import { clauses, opsOf, partText, piecesSaid, readFeel, readSaying, wantsAi, type SayCtx } from "./say";
import type { Entry, Supplement } from "./types";
import { atMinute, localDay } from "./time";

const NOW = atMinute("2026-12-17", 13 * 60);
const supp = (id: string, name: string, slot: Supplement["slot"] = "midday"): Supplement => ({ id, name, dose: "1", slot, at: 12 * 60, active: true } as Supplement);
const SUPPS = [supp("mg", "Magnesium glycinate", "evening"), supp("d3", "Vitamin D3"), supp("om", "Omega-3"), supp("cr", "Creatine", "morning")];
const ctx: SayCtx = { now: NOW, supps: SUPPS, entries: [] };
const kinds = (s: string, c = ctx) => readSaying(s, c).parts.map((p) => p.kind);
const say = (s: string, c = ctx) => readSaying(s, c).parts.map((p) => `${p.kind}: ${partText(p)}`);

describe("clauses", () => {
  it("splits sentences and joins", () => {
    expect(clauses("had eggs and toast, feeling tired. slept badly")).toEqual(["had eggs", "toast", "feeling tired", "slept badly"]);
  });
  it("keeps decimals", () => expect(clauses("82.4 kg")).toEqual(["82.4 kg"]));
});

describe("feelings", () => {
  it("reads strong words", () => {
    expect(readFeel("so tired")).toEqual({ energy: 2 });
    expect(readFeel("foggy")).toEqual({ focus: 3 });
    expect(readFeel("stressed af")).toEqual({ stress: 8 });
    expect(readFeel("anxious")).toEqual({ anxiety: 7 });
  });
  it("reads plain words only after a feeling word", () => {
    expect(readFeel("feeling great")).toEqual({ mood: 8 });
    expect(readFeel("i feel like shit")).toEqual({ mood: 2 });
    expect(readFeel("great")).toBeNull();
    expect(readFeel("a great salad")).toBeNull();
  });
  it("reads numbers and named scales", () => {
    expect(readFeel("mood 7")).toEqual({ mood: 7 });
    expect(readFeel("energy 3/10")).toEqual({ energy: 3 });
    expect(readFeel("energy is low")).toEqual({ energy: 3 });
    expect(readFeel("stress is high")).toEqual({ stress: 8 });
  });
  it("turns a not around", () => {
    expect(readFeel("not tired")).toEqual({ energy: 6 });
    expect(readFeel("not feeling great")).toEqual({ mood: 4 });
  });
});

describe("a whole saying", () => {
  it("the owner's mixed sentence", () => {
    expect(say("had 2 eggs and toast, feeling tired and foggy")).toEqual([
      "food: 2 eggs, 1 slice Toast (white)",
      "feel: energy 3/10 · focus 3/10",
    ]);
  });
  it("food without an eating word, when the parser knows it", () => {
    expect(kinds("2 eggs, toast and a coffee")).toEqual(["food"]);
    const p = readSaying("2 eggs, toast and a coffee", ctx).parts[0];
    expect(p.kind === "food" && p.drinks.length).toBe(1);
  });
  it("food it can't read stays food, for the database and the AI", () => {
    const p = readSaying("I ate a decent lunch", ctx).parts;
    expect(p.map((x) => x.kind)).toEqual(["food"]);
    expect(p[0].kind === "food" && p[0].missing).toEqual(["a decent lunch"]);
  });
  it("'for lunch' is when, not what: it isn't sent to the AI or saved as part of the food's name", () => {
    const p = readSaying("ate pityoka soup for lunch", ctx).parts;
    expect(p[0].kind === "food" && p[0].missing).toEqual(["pityoka soup"]);
  });
  it("sleep", () => {
    expect(say("slept like shit, woke up 3 times")).toEqual(["sleep: last night 2/10 · woke 3×"]);
    expect(say("slept 6h")).toEqual(["sleep: last night · 6 h"]);
    expect(say("couldn't fall asleep")).toEqual(["sleep: last night · slow to fall asleep"]);
  });
  it("weight", () => {
    expect(say("82.4 kg this morning")).toEqual(["weight: 82.4 kg"]);
    expect(say("weighed 81,9")).toEqual(["weight: 81.9 kg"]);
  });
  it("supplements by name, and 'my vitamins' as the slot's ones", () => {
    expect(say("took magnesium")).toEqual(["supp: Magnesium glycinate"]);
    expect(say("took my vitamins")).toEqual(["supp: Vitamin D3, Omega-3"]);
    const taken: Entry[] = [{ id: "x", kind: "supp", at: NOW - 3600_000, suppId: "d3", status: "taken", slot: "midday" }];
    expect(say("took my vitamins", { ...ctx, entries: taken })).toEqual(["supp: Omega-3"]);
  });
  it("what you skipped is kept as a skipped note", () => {
    expect(kinds("skipped gym")).toEqual(["skip"]);
    expect(kinds("didn't eat breakfast")).toEqual(["skip"]);
    expect(kinds("no coffee today")).toEqual(["skip"]);
    expect(opsOf(readSaying("skipped gym", ctx).parts[0], NOW)).toEqual([{ add: { kind: "notice", at: NOW, text: "Skipped: gym" } }]);
  });
  it("anything else is one note, in its own words", () => {
    expect(say("showering makes me refresh mentally")).toEqual(["note: showering makes me refresh mentally"]);
    expect(say("call mum about christmas, buy a present")).toEqual(["note: call mum about christmas, buy a present"]);
  });
  it("yesterday and a time move it", () => {
    const s = readSaying("yesterday pizza at 20:00", ctx);
    expect(localDay(s.at)).toBe("2026-12-16");
    expect(s.at).toBe(atMinute("2026-12-16", 20 * 60));
    expect(readSaying("coffee at 9", ctx).at).toBe(atMinute("2026-12-17", 9 * 60));
  });
  it("near-misses: not every 'had' is a meal", () => {
    expect(kinds("had a rough day")).toEqual(["feel"]);
    expect(kinds("had a good workout")).toEqual(["note"]);
    expect(kinds("had a shower")).toEqual(["note"]);
    expect(kinds("took a walk")).toEqual(["note"]);
    expect(kinds("drank 2 beers")).toEqual(["food"]);
    expect(kinds("had a great salad")).toEqual(["food"]);
    expect(kinds("no energy today")).toEqual(["feel"]);
  });
  it("Hungarian", () => {
    expect(kinds("2 tojás és pirítós, fáradt vagyok")).toEqual(["food", "feel"]);
  });
});

describe("scores said to Siri", () => {
  const feel = (t: string) => { const s = readSaying(t, ctx); return { parts: s.parts.map(partText), at: s.at }; };
  it("'at 5' is a score, not 5 o'clock", () => {
    expect(feel("stress at 5")).toEqual({ parts: ["stress 5/10"], at: NOW });
    expect(feel("mood at 8")).toEqual({ parts: ["mood 8/10"], at: NOW });
    expect(feel("energy of 3/10").parts).toEqual(["energy 3/10"]);
  });
  it("a leading 'log' / 'log that' is dropped", () => {
    expect(feel("log stress at 5 and mood at 8").parts).toEqual(["stress 5/10 · mood 8/10"]);
    expect(feel("Log mood 8").parts).toEqual(["mood 8/10"]);
    expect(readSaying("log that I had a coffee", ctx).parts.map((p) => p.kind)).toEqual(["food"]);
  });
  it("levels, words and 'out of ten'", () => {
    expect(feel("stress level 6").parts).toEqual(["stress 6/10"]);
    expect(feel("Mood at eight").parts).toEqual(["mood 8/10"]);
    expect(feel("stress five out of ten").parts).toEqual(["stress 5/10"]);
  });
  it("a real clock time still moves it", () => {
    expect(feel("mood 7 at 5pm")).toEqual({ parts: ["mood 7/10"], at: atMinute(localDay(NOW), 17 * 60) });
  });
});

describe("the AI's split", () => {
  it("asks only for a sentence it read as one note", () => {
    expect(wantsAi(readSaying("wiped after that meeting, grabbed a chipotle bowl on the way", ctx))).toBe(false); // has food
    expect(wantsAi(readSaying("long call with the landlord about the flat", ctx))).toBe(true);
    expect(wantsAi(readSaying("ok", ctx))).toBe(false);
    expect(wantsAi(readSaying("stress at 5", ctx))).toBe(false);
  });
  it("its pieces read back as the parts they say", () => {
    const said = piecesSaid([{ kind: "feel", text: "energy 2, stress 8" }, { kind: "food", text: "2 eggs" }, { kind: "skip", text: "gym" }, { kind: "supp", text: "magnesium" }, { kind: "note", text: "call with the landlord" }])!;
    expect(said).toEqual(["energy 2, stress 8", "ate 2 eggs", "skipped gym", "took magnesium", "call with the landlord"]);
    expect(said.flatMap((t) => readSaying(t, ctx).parts.map((p) => p.kind))).toEqual(["feel", "food", "skip", "supp", "note"]);
  });
  it("a skip line doesn't say skipped twice", () => {
    expect(say("skipped gym")).toEqual(["skip: gym"]);
    expect(say("no coffee today")).toEqual(["skip: no coffee today"]);
  });
  it("only notes back: stays one note", () => {
    expect(piecesSaid([{ kind: "note", text: "landlord" }, { kind: "note", text: "the flat" }])).toBeNull();
    expect(piecesSaid([])).toBeNull();
  });
  it("a time said stays with its piece", () => {
    expect(readSaying(piecesSaid([{ kind: "food", text: "eggs at 8" }])![0], ctx).at).toBe(atMinute(localDay(NOW), 8 * 60));
  });
});

describe("saving", () => {
  it("a second sleep line updates the morning's one", () => {
    const had: Entry[] = [{ id: "s1", kind: "sleep", at: NOW - 4 * 3600_000, rating: 6, tags: ["out"] }];
    const p = readSaying("slept badly, woke up twice", { ...ctx, entries: had }).parts[0];
    expect(opsOf(p, NOW, had)).toEqual([{ update: "s1", patch: { rating: 3, tags: ["out", "woke 2×"] } }]);
  });
  it("a feeling keeps its words", () => {
    expect(opsOf(readSaying("feeling great", ctx).parts[0], NOW)).toEqual([{ add: { kind: "feel", at: NOW, mood: 8, note: "feeling great" } }]);
  });
});
