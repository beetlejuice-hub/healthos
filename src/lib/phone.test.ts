import { describe, expect, it } from "vitest";
import { byApp, driftOf, minutesIn, nudgeText, PHONE, sessionsOf, usualOf, type PhoneEv } from "./phone";

const MIN = 60_000, T0 = new Date("2026-12-01T00:00:00").getTime();
const at = (h: number, m = 0) => T0 + (h * 60 + m) * MIN;
const ev = (h: number, m: number, e: "open" | "close", app?: string): PhoneEv => ({ t: at(h, m), ev: e, app });

describe("sessionsOf", () => {
  it("pairs opens and closes; a new open ends the last; a close with nothing open is ignored", () => {
    const s = sessionsOf([ev(9, 0, "close"), ev(9, 10, "open", "Instagram"), ev(9, 25, "open", "YouTube"), ev(9, 40, "close", "YouTube"), ev(10, 0, "open")], at(10, 5));
    expect(s).toEqual([{ app: "Instagram", from: at(9, 10), to: at(9, 25) }, { app: "YouTube", from: at(9, 25), to: at(9, 40) }, { app: "phone", from: at(10, 0), to: null }]);
  });
  it("a missed close doesn't count all night", () => {
    const s = sessionsOf([ev(1, 0, "open", "TikTok")], at(9, 0));
    expect(s[0].to).toBe(at(1, 0) + PHONE.maxSessionMin * MIN);
    const s2 = sessionsOf([ev(1, 0, "open", "TikTok"), ev(8, 0, "open", "X")], at(8, 5));
    expect(s2[0].to).toBe(at(3, 0)); expect(s2[1].to).toBeNull();
  });
});

describe("minutes", () => {
  const s = sessionsOf([ev(9, 10, "open", "Instagram"), ev(9, 25, "close"), ev(13, 50, "open", "YouTube")], at(14, 0));
  it("between two times, the open one counted to now", () => {
    expect(minutesIn(s, at(0), at(24), at(14, 0))).toBe(25);
    expect(minutesIn(s, at(9, 20), at(14), at(14, 0))).toBe(15);
    expect(byApp(s, at(0), at(24), at(14, 0))).toEqual([{ app: "Instagram", min: 15 }, { app: "YouTube", min: 10 }]);
  });
  it("usual: the median of days with any, from 5 days; the line is usual + 30, else 2 h", () => {
    const days = [0, 1, 2, 3, 4, 5].map((d) => T0 - d * 24 * 3600_000);
    const evs = days.slice(1).flatMap((d, i) => [{ t: d + 9 * 3600_000, ev: "open" as const }, { t: d + 9 * 3600_000 + (60 + i * 10) * MIN, ev: "close" as const }]);
    expect(usualOf(sessionsOf(evs, at(12)), days, at(12))).toEqual({ usual: 80, line: 110 });
    expect(usualOf(sessionsOf(evs.slice(0, 6), at(12)), days, at(12))).toEqual({ usual: null, line: 120 });
  });
});

describe("driftOf", () => {
  const base = { dayStart: at(0), line: 120 };
  it("a stretch of 20 min", () => {
    const s = sessionsOf([ev(14, 0, "open", "Instagram")], at(14, 23));
    expect(driftOf(s, at(14, 23), base)).toEqual({ kind: "long", app: "Instagram", min: 23 });
    expect(driftOf(s, at(14, 10), base)).toBeNull();
  });
  it("4 opens in 15 minutes", () => {
    const s = sessionsOf([ev(14, 0, "open"), ev(14, 2, "close"), ev(14, 5, "open"), ev(14, 6, "close"), ev(14, 9, "open"), ev(14, 10, "close"), ev(14, 12, "open")], at(14, 12));
    expect(driftOf(s, at(14, 12), base)).toEqual({ kind: "often", opens: 4 });
  });
  it("past the line, while a feed is open", () => {
    const s = sessionsOf([ev(9, 0, "open", "YouTube"), ev(11, 0, "close"), ev(15, 0, "open", "X")], at(15, 1));
    expect(driftOf(s, at(15, 1), base)).toEqual({ kind: "over", min: 121, line: 120, app: "X" });
  });
  it("never when the phone is down, or while quiet", () => {
    const down = sessionsOf([ev(14, 0, "open"), ev(14, 30, "close")], at(14, 31));
    expect(driftOf(down, at(14, 31), base)).toBeNull();
    const s = sessionsOf([ev(14, 0, "open", "Instagram")], at(14, 23));
    expect(driftOf(s, at(14, 23), { ...base, quietUntil: at(14, 40) })).toBeNull();
  });
  it("a normal day of short looks isn't drift (null control)", () => {
    const evs: PhoneEv[] = [];
    for (let h = 8; h < 20; h++) evs.push(ev(h, 0, "open", "Instagram"), ev(h, 4, "close"));
    const s = sessionsOf(evs, at(19, 2));
    expect(driftOf(s, at(19, 2), base)).toBeNull();
  });
});

describe("nudgeText", () => {
  it("his own words, rotated; a plain line without notes", () => {
    const d = { kind: "long" as const, app: "Instagram", min: 23 };
    expect(nudgeText(d, ["showering makes me refresh mentally", "a walk calms me"], 0, "Thesis")).toBe('23 min on Instagram, inside Thesis. Your words: "showering makes me refresh mentally" — 10 min?');
    expect(nudgeText(d, ["a", "a walk calms me"], 1)).toContain("a walk calms me");
    expect(nudgeText({ kind: "over", min: 135, line: 120, app: "X" }, [])).toBe("2 h 15 on the phone today — past your 2 h 00. Phone down for 10 min?");
  });
});
