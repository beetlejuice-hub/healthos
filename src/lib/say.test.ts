import { describe, expect, it } from "vitest";
import { clauses, opsOf, partText, piecesSaid, readDid, readFeel, readSaying, wantsAi, type SayCtx } from "./say";
import type { Entry, Supplement } from "./types";
import { atMinute, localDay } from "./time";
import { smokeAsk, smokeEntry, smokeSaid } from "./smoke";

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

describe("what you did (PLAN 264)", () => {
  const MINS = 60_000;
  it("reads the verb and the length, either way round", () => {
    expect(readDid("walked 30 min")).toEqual({ what: "Walk", cat: "health", min: 30 });
    expect(readDid("30 min walk")).toEqual({ what: "Walk", cat: "health", min: 30 });
    expect(readDid("I went for a walk for about an hour")).toMatchObject({ what: "Walk", min: 60 });
    expect(readDid("ran 1h 15m")).toMatchObject({ what: "Run", min: 75 });
    expect(readDid("read for half an hour")).toEqual({ what: "Reading", cat: "rest", min: 30 });
    expect(readDid("meditated 10 minutes")).toMatchObject({ what: "Meditation", min: 10 });
    expect(readDid("scrolled tiktok for 40 min")).toEqual({ what: "Scrolling", cat: "rest", min: 40 });
    expect(readDid("worked on the client site for 2h")).toEqual({ what: "Client site", cat: "work", min: 120 });
    expect(readDid("worked 3 hours")).toMatchObject({ what: "Work", min: 180 });
    expect(readDid("sétáltam 20 perc")).toMatchObject({ what: "Walk", min: 20 });
  });
  it("no length, or not done yet: not this", () => {
    for (const t of ["walked home", "need to walk 30 min", "read 20 min later", "will run 1h", "gym 1h tomorrow", "ready in 30 min", "running late 10 min", "client moved the call by 30 min", "ate 2 eggs"]) expect([t, readDid(t)]).toEqual([t, null]);
  });
  it("ends now, or starts when it was said to", () => {
    expect(opsOf(readSaying("walked 30 min", ctx).parts[0], NOW)).toEqual([{ add: { kind: "doing", at: NOW - 30 * MINS, what: "Walk", cat: "health", end: NOW } }]);
    expect(readSaying("walked 30 min at 9:15", ctx).parts[0]).toMatchObject({ kind: "did", from: atMinute("2026-12-17", 9 * 60 + 15) });
    // a time still to come can't be when it started: it ends now
    expect(readSaying("walked 30 min at 20:00", ctx).parts[0]).toMatchObject({ from: NOW - 30 * MINS });
    expect(readSaying("yesterday ran 1h at 18:00", ctx).parts[0]).toMatchObject({ from: atMinute("2026-12-16", 18 * 60) });
  });
  it("two things sit one after the other; the rest of the sentence is still read", () => {
    const s = readSaying("walked 30 min and read 20 min, had a coffee, feeling great", ctx);
    expect(s.parts.map((p) => p.kind)).toEqual(["did", "did", "food", "feel"]);
    expect(s.parts.slice(0, 2)).toMatchObject([{ from: NOW - 50 * MINS }, { from: NOW - 20 * MINS }]);
    expect(say("worked on the edit for an hour and a half")).toEqual(["did: Edit · 1 h 30 min"]);
  });
  it("didn't do it is a skip", () => expect(kinds("skipped gym 1h")).toEqual(["skip"]));
  it("a note the AI cut down to something done is that", () => expect(piecesSaid([{ kind: "note", text: "walked 40 min" }])).toEqual(["walked 40 min"]));
});

describe("plain reads with the AI off (PLAN 265, part 2)", () => {
  it("cigarettes: a note at its time, and the day's count", () => {
    expect(say("smoked a cigarette")).toEqual(["smoke: 1 cigarette"]);
    expect(say("smoked")).toEqual(["smoke: 1 cigarette"]);
    expect(say("had 3 cigs, feeling tired")).toEqual(["smoke: 3 cigarettes", "feel: energy 3/10"]);
    const p = readSaying("had 2 cigarettes", ctx).parts[0];
    const ops = opsOf(p, NOW, []);
    expect(ops).toMatchObject([{ add: { kind: "notice", text: "Smoked 2 cigarettes" } }, { add: { kind: "answer", key: "smoke:2026-12-17", answer: "1-2", at: NOW } }]);
    const had = ops.flatMap((o, k) => ("add" in o ? [{ ...o.add, id: `e${k}` } as Entry] : []));
    expect(opsOf(readSaying("smoked another cigarette", ctx).parts[0], NOW, had)[1]).toEqual({ update: "e1", patch: { answer: "3-5" } });
  });
  it.each(["smoked weed", "smoked a joint", "craving a cigarette", "want a cigarette", "smoked salmon", "quit smoking", "no cigarettes today"])("%s isn't a cigarette", (s) => {
    expect(kinds(s)).not.toContain("smoke");
  });
  it("said during the day, the whole day is still asked about, and that answer wins", () => {
    const e = [{ id: "a", kind: "answer", key: "smoke:2026-12-17", answer: "1-2", question: "", at: NOW } as Entry];
    expect(smokeAsk(e, NOW + 24 * 3600_000)).toEqual({ day: "2026-12-17", when: "yesterday" });
    const both = [...e, { ...smokeEntry("2026-12-17", "3-5"), id: "b" } as Entry];
    expect(smokeAsk(both, NOW + 24 * 3600_000)).toBeNull();
    expect(smokeSaid(both).get("2026-12-17")).toBe("3-5");
  });
  it("gym with no length takes the usual one, and says so", () => {
    expect(say("went to the gym")).toEqual(["did: Gym · 1 h (a guess)"]);
    const past = [70, 80, 90].map((m, k) => ({ id: `d${k}`, kind: "doing", what: "Gym", cat: "health", at: NOW - (k + 2) * 86400_000, end: NOW - (k + 2) * 86400_000 + m * 60_000 } as Entry));
    expect(say("worked out", { ...ctx, entries: past })).toEqual(["did: Gym · 1 h 20 min (your usual)"]);
    expect(say("went for a walk")).toEqual(["did: Walk · 30 min (a guess)"]);
    expect(kinds("going to the gym later")).toEqual(["note"]);
  });
  it("a food with its calories said", () => {
    const p = readSaying("chicken rice 600 kcal", ctx).parts[0];
    expect(p.kind === "food" && [p.lines[0].food.name, p.missing]).toEqual(["Chicken rice", []]);
    expect(opsOf(p, NOW)[0]).toMatchObject({ add: { kind: "food", name: "Chicken rice", macros: { kcal: 600 } } });
    expect(kinds("burned 300 kcal")).toEqual(["note"]);
    expect(kinds("had 2 eggs and pizza about 800 calories")).toEqual(["food"]);
  });
  it("a meal and nothing about it is a note, not a food", () => {
    expect(readSaying("had breakfast", ctx).parts).toEqual([{ kind: "note", text: "Had breakfast", meal: "breakfast" }]);
    expect(kinds("breakfast was good")).not.toContain("smoke");
  });
  it("last night is yesterday evening, unless it's about sleep", () => {
    expect(new Date(readSaying("a few beers last night", ctx).at).getHours()).toBe(22);
    expect(localDay(readSaying("smoked weed last night", ctx).at)).toBe("2026-12-16");
    expect(localDay(readSaying("slept badly last night", ctx).at)).toBe("2026-12-17");
  });
});
