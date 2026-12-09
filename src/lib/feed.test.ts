import { describe, expect, it } from "vitest";
import { feedOf, metricIn, middleOf, seriesOf, whatsNew } from "./feed";
import type { Post } from "./mcp";
import type { Researched } from "./ai/research";
import type { Notice } from "./inbox";
import type { Experiment } from "./store";
import type { BandData } from "./band";
import type { Entry } from "./types";
import type { Settle } from "./settle";

const now = new Date("2026-12-09T08:00:00").getTime(), H = 3_600_000;
const base = { posts: [] as Post[], researched: [] as Researched[], inbox: [] as Notice[], experiments: [] as Experiment[], seen: [] as string[], now };

describe("New for you (PLAN 259)", () => {
  it("Claude's cards come one each; a research post without cards is one; the reads themselves aren't in it", () => {
    const posts: Post[] = [
      { id: "m1", at: now - H, kind: "morning", title: "Go easy", text: "Short night.", items: [{ type: "try", title: "Magnesium before bed", text: "10 nights.", metric: "sleep", evidence: "some" }, { type: "finding", title: "Late coffee, short deep sleep", text: "On 4 of 5 days." }] },
      { id: "r1", at: now - 2 * H, kind: "research", title: "Creatine and focus", text: "Some evidence." },
      { id: "e1", at: now - 12 * H, kind: "evening", title: "Good day", text: "All done." },
    ];
    const f = feedOf({ ...base, posts });
    expect(f.map((x) => [x.id, x.type])).toEqual([["m1:0", "try"], ["m1:1", "finding"], ["r1", "research"]]);
    expect(f[0]).toMatchObject({ metric: "sleep", evidence: "some", from: "Claude" });
    expect(f[1].metric).toBe("sleep"); // read from its words
  });
  it("the app's research (with a protocol it's a Try), an unanswered finding, an experiment's result; seen and old ones out", () => {
    const researched = [
      { key: "k1", at: now - H, title: "Walks after dinner", name: "walks", forYou: "Your steps dip after 19:00.", tip: "Try 15 min.", known: "", found: [{ title: "s", text: "t", source: { title: "Study", url: "https://x" } }], sure: "moderate", protocol: { name: "Evening walk", how: "15 min after dinner", days: 14, measure: "sleep" } },
      { key: "k2", at: now - H, title: "Seen one", name: "x", forYou: "x", tip: "", known: "", found: [], sure: "weak", seen: now },
      { key: "k3", at: now - 20 * 24 * H, title: "Old one", name: "x", forYou: "x", tip: "", known: "", found: [], sure: "weak" },
    ] as unknown as Researched[];
    const inbox: Notice[] = [
      { id: "finding:sleep:a", kind: "finding", at: now - 3 * H, title: "Late meals go with lower HRV", text: "On 6 of 8 nights." },
      { id: "finding:sleep:b", kind: "finding", at: now - 3 * H, title: "Answered", text: "x", reply: { text: "yes", at: now } },
      { id: "readiness:x", kind: "readiness", at: now - 3 * H, title: "A rough night", text: "x" },
    ];
    const experiments = [{ id: "x1", name: "No screens", how: "", days: 14, measure: "sleep", start: "2026-11-20", verdict: { at: now - 5 * H, state: "better", text: "Asleep 20 min sooner.", next: "Keep it.", found: [] } }] as unknown as Experiment[];
    const f = feedOf({ ...base, researched, inbox, experiments, seen: [] });
    expect(f.map((x) => x.id)).toEqual(["researched:k1:" + (now - H), "inbox:finding:sleep:a", "xp:x1"]);
    expect(f[0]).toMatchObject({ type: "try", evidence: "some", link: { url: "https://x" }, metric: "sleep", protocol: { name: "Evening walk" } });
    expect(f[1]).toMatchObject({ type: "finding", metric: "hrv" });
    expect(f[2]).toMatchObject({ type: "result", title: "No screens: It helped", metric: "sleep" });
    expect(feedOf({ ...base, inbox, seen: ["inbox:finding:sleep:a"] })).toEqual([]);
  });
  it("names the number a card is about", () => {
    expect(metricIn("Your HRV dips")).toBe("hrv");
    expect(metricIn("resting heart rate up")).toBe("rhr");
    expect(metricIn("10k steps")).toBe("steps");
    expect(metricIn("creatine")).toBeUndefined();
  });
  it("tells Claude what the app found lately, not Claude's own", () => {
    const inbox: Notice[] = [{ id: "finding:a", kind: "finding", at: now - 3 * H, title: "Late meals go with lower HRV", text: "On 6 of 8 nights." }];
    const s = whatsNew(feedOf({ ...base, inbox, posts: [{ id: "r", at: now, kind: "research", title: "R", text: "t" }] }), now);
    expect(s).toContain("## What's new since the last read");
    expect(s).toContain("finding: Late meals go with lower HRV. On 6 of 8 nights.");
    expect(s).not.toContain(" R.");
    expect(whatsNew([], now)).toBe("");
  });
});

describe("a card's two weeks", () => {
  it("food: a day with nothing logged is a gap, not 0; today is left out", () => {
    const at = (d: string, h: number) => new Date(`${d}T${String(h).padStart(2, "0")}:00:00`).getTime();
    const entries = [
      { id: "a", kind: "food", at: at("2026-12-08", 12), name: "x", grams: 1, macros: { kcal: 800, p: 50, c: 0, f: 0 } },
      { id: "b", kind: "food", at: at("2026-12-09", 7), name: "x", grams: 1, macros: { kcal: 300, p: 20, c: 0, f: 0 } },
    ] as unknown as Entry[];
    const s = seriesOf("protein", null, entries, now);
    expect(s.days).toHaveLength(14);
    expect(s.days[13]).toBe("2026-12-09");
    expect(s.vals[12]).toBe(50);
    expect(s.vals[13]).toBeNull();
    expect(s.vals[11]).toBeNull();
  });
  it("HRV from the band by day; the middle needs 4 days", () => {
    const band = { hr: [], sleep: [], rhr: {}, hrv: { "2026-12-09": 70, "2026-12-08": 60, "2026-12-07": 64, "2026-12-06": 58 } } as BandData;
    const s = seriesOf("hrv", band, [], now);
    expect(s.vals.slice(-4)).toEqual([58, 64, 60, 70]);
    expect(middleOf(s.vals)).toBe(60);
    expect(middleOf([1, null, 2])).toBeNull();
  });
  it('"Nearly sure?": a Try with its protocol when there\'s something to leave out, a finding when not; dated below today\'s new', () => {
    const st: Settle = { key: "supp-saf:mood", word: "early", thing: "Saffron", outcome: "mood", need: 3, side: "without", sideWords: "days without saffron", nOn: 36, nOff: 4, meanOn: 5.1, meanOff: 6.6,
      try: { name: "No saffron for 7 days", how: "Leave out saffron for 7 days.", days: 7, measure: "mood" } };
    const posts: Post[] = [{ id: "r1", at: now - 2 * H, kind: "research", title: "New today", text: "x" }];
    const f = feedOf({ ...base, posts, settle: st });
    expect(f.map((x) => x.id)).toEqual(["r1", "settle:supp-saf:mood"]);
    expect(f[1]).toMatchObject({ type: "try", title: "Nearly sure? Saffron → mood", evidence: "early", from: "your data", protocol: st.try, src: { k: "settle", key: st.key } });
    expect(f[1].text).toBe("So far your mood is lower with it: 5.1 on 36 days with, 6.6 on 4 without. About 3 more days without saffron would settle it.");
    const { try: _t, ...noTry } = st;
    expect(feedOf({ ...base, settle: { ...noTry, word: "likely" } })[0]).toMatchObject({ type: "finding", evidence: "some" });
    expect(feedOf({ ...base, settle: st, seen: ["settle:supp-saf:mood"] })).toEqual([]);
  });
});
