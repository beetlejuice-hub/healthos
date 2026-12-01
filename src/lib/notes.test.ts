import { describe, expect, it } from "vitest";
import { feltStates, helpsFor, lastsOf, notesOf, nowUntil, passed, readNote, searchNotes, stem } from "./notes";
import type { Entry } from "./types";

const DAY = 86_400_000;
const mk = (texts: string[]): Entry[] => texts.map((text, i) => ({ id: `n${i}`, kind: "notice", at: 1_000_000 + i * DAY, text }));

const LIB = mk([
  "showering makes me refresh mentally",                  // 0 helps: head, energy, focus, drift, mood
  "a 20 min walk outside calms me down when stressed",    // 1 helps: stress, anxious, restless, head
  "coffee after 4 makes me sleep badly",                  // 2 about: sleep
  "went downstairs, forgot why I went",                   // 3 about
  "bought a new shower gel, smells like pine",           // 4 about (the word shower, nothing else)
  "my left knee hurts after squats",                      // 5 about: body
  "idea: try magnesium before bed?",                      // 6 idea: sleep
  "cold water on my face wakes me up",                    // 7 helps: energy, drift
  "putting my phone in the other room helps me focus",   // 8 helps: phone, focus, drift
]);
const notes = notesOf(LIB);
const ids = (q: string) => searchNotes(q, notes).map((h) => h.id);

describe("readNote", () => {
  it("reads the owner's example as a note that helps the head", () => {
    const r = readNote("showering makes me refresh mentally");
    expect(r.kind).toBe("helps");
    expect(r.states).toEqual(expect.arrayContaining(["head", "energy", "focus", "drift"]));
    expect(r.words).toEqual(expect.arrayContaining(["shower", "refresh", "mental"]));
  });
  it("a bad effect is about him, not a help", () => {
    expect(readNote("coffee after 4 makes me sleep badly").kind).toBe("about");
    expect(readNote("caffeine doesn't help my focus").kind).toBe("about");
    expect(readNote("I can't focus today").kind).toBe("about");
  });
  it("calming down isn't feeling down", () => {
    expect(readNote("a 20 min walk outside calms me down when stressed").states).not.toContain("mood");
    expect(readNote("went downstairs").states).not.toContain("mood");
    expect(readNote("feeling down today").states).toContain("mood");
  });
  it("ideas", () => {
    expect(readNote("idea: try magnesium before bed?").kind).toBe("idea");
    expect(readNote("maybe journal at night").kind).toBe("idea");
  });
  it("stems", () => {
    expect(["showering", "mentally", "walks", "refreshed", "calms"].map(stem)).toEqual(["shower", "mental", "walk", "refresh", "calm"]);
  });
});

describe("searchNotes", () => {
  it("the owner's case: not good mentally → the shower note, first", () => {
    expect(ids("i feel not good mentally")[0]).toBe("n0");
    expect(ids("not feeling good mentally, kinda off")[0]).toBe("n0");
    expect(ids("brain fog all day")[0]).toBe("n0");
  });
  it("other feelings find the help that fits", () => {
    expect(ids("super stressed about work")[0]).toBe("n1");
    expect(ids("so tired and sluggish")).toEqual(expect.arrayContaining(["n0", "n7"]));
    expect(ids("been scrolling instagram for an hour")[0]).toBe("n8");
    expect(ids("can't focus at all")[0]).toBe("n8");
  });
  it("a short search finds the word", () => {
    expect(ids("shower")).toEqual(expect.arrayContaining(["n0", "n4"]));
    expect(ids("knee")).toEqual(["n5"]);
    expect(ids("magnesium")).toEqual(["n6"]);
  });
  it("does NOT match what isn't there", () => {
    expect(ids("i feel not good mentally")).not.toContain("n4"); // shower gel
    expect(ids("i feel not good mentally")).not.toContain("n5"); // knee
    expect(ids("i feel not good mentally")).not.toContain("n2"); // coffee & sleep
    expect(ids("super stressed about work")).not.toContain("n3");
    expect(ids("my knee hurts")).not.toContain("n0");
    expect(ids("bought groceries")).toEqual([]);
    expect(ids("the")).toEqual([]);
    expect(ids("")).toEqual([]);
    expect(ids("pizza tonight")).toEqual([]);
  });
  it("can't sleep doesn't bring the coffee note as a help — but it does come up as about sleep", () => {
    const hits = searchNotes("can't sleep", notes);
    expect(hits.find((h) => h.id === "n2")?.kind).toBe("about");
    expect(hits.every((h) => h.kind !== "helps" || h.states.includes("sleep"))).toBe(true);
  });
  it("the note itself isn't its own hit", () => {
    expect(ids("showering makes me refresh mentally")).not.toContain("n0");
  });
});

describe("a low check-in → what helped before", () => {
  it("states from a check-in", () => {
    expect(feltStates({ mood: 3, energy: 8, stress: 8 })).toEqual(["mood", "stress"]);
    expect(feltStates({ mood: 6, energy: 6, focus: 6, stress: 3 })).toEqual([]);
  });
  it("helps for those states, never a note that isn't a help", () => {
    const h = helpsFor(["energy"], notes).map((x) => x.id);
    expect(h).toEqual(expect.arrayContaining(["n0", "n7"]));
    expect(helpsFor(["stress"], notes)[0].id).toBe("n1");
    expect(helpsFor(["sleep"], notes)).toEqual([]); // the coffee note and the magnesium idea aren't helps
    expect(helpsFor([], notes)).toEqual([]);
  });
});

describe("how long a note is now (PLAN 236)", () => {
  const H = 3_600_000;
  it("being ill: three days; a hangover: a day; a passing feeling: about a day", () => {
    expect(lastsOf("feeling ill")).toMatchObject({ lasts: "now", hours: 72, why: "ill" });
    expect(lastsOf("sore throat and a bit of a cold")).toMatchObject({ lasts: "now", why: "ill" });
    expect(lastsOf("so hungover")).toMatchObject({ lasts: "now", hours: 24 });
    expect(lastsOf("not good mentally")).toMatchObject({ lasts: "now", hours: 30, why: "feeling" });
    expect(lastsOf("foggy")).toMatchObject({ lasts: "now" });
    expect(lastsOf("felt ill when I woke up today")).toMatchObject({ lasts: "now", why: "ill" });
    expect(lastsOf("really stressed today, parents made me mad")).toMatchObject({ lasts: "now" });
  });
  it("what helps, ideas and what's true of him in general last", () => {
    for (const t of ["showering refreshes me mentally", "maybe try reading before bed", "coffee after 2 always wrecks my sleep", "I'm lactose intolerant",
      "whenever I scroll in bed I feel like shit the next day", "started a new job at the bank", "my left knee hurts after squats"]) expect(lastsOf(t).lasts, t).toBe("lasting");
  });
  it("five days later, 'feeling ill' is history; a day later, still now", () => {
    const n = { at: 0, text: "feeling ill" };
    expect(passed(n, 24 * H)).toBe(false);
    expect(passed(n, 5 * 24 * H)).toBe(true);
    expect(nowUntil({ at: 0, text: "showering refreshes me" })).toBeNull();
    expect(passed({ at: 0, text: "showering refreshes me" }, 1e12)).toBe(false);
  });
});
