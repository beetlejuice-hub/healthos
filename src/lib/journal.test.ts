import { describe, expect, it } from "vitest";
import { journalContext, journalDay, journalDays, journalWords, readDue, stampFor, JOURNAL } from "./journal";
import type { Entry } from "./types";

const T = (d: string, hm: string) => new Date(`${d}T${hm}:00`).getTime();
const j = (day: string, text: string): Entry => ({ id: `j${day}`, kind: "journal", at: T(day, "08:00"), day, text });

describe("the journal", () => {
  it("counts his words, not the time stamps the app puts in", () => {
    expect(journalWords("")).toBe(0);
    expect(journalWords("— 08:05 —\n")).toBe(0);
    expect(journalWords("— 08:05 —\nslept badly, didn't eat\n\n— 13:40 —\ngym at 14:00")).toBe(7);
    expect(journalWords("reggel jól aludtam")).toBe(3);
  });
  it("the day's first words get the time; writing on after 20 min gets it again; not twice in a row", () => {
    expect(stampFor("", undefined, T("2026-12-02", "08:05"))).toBe("— 08:05 —\n");
    expect(stampFor("woke up tired", T("2026-12-02", "08:06"), T("2026-12-02", "08:20"))).toBe("");
    expect(stampFor("woke up tired", T("2026-12-02", "08:06"), T("2026-12-02", "13:40"))).toBe("\n\n— 13:40 —\n");
    expect(stampFor("x\n\n— 13:40 —\n", T("2026-12-02", "08:06"), T("2026-12-02", "15:00"))).toBe("");
  });
  it("for the AI: the last week, newest last, today marked; the oldest cut when it's long", () => {
    const es = [j("2026-11-20", "too old"), j("2026-11-30", "gym was great"), j("2026-12-02", "foggy after lunch")];
    const c = journalContext(es, "2026-12-02", (d) => d);
    expect(c).toEqual(["### 2026-11-30\ngym was great", "### 2026-12-02 (today, so far)\nfoggy after lunch"]);
    const long = journalContext([j("2026-12-01", "a".repeat(9000)), j("2026-12-02", "b".repeat(100))], "2026-12-02", (d) => d);
    expect(long.join("").length).toBeLessThan(JOURNAL.contextChars + 200);
    expect(long.at(-1)).toMatch(/b{100}/);
  });
  it("a day written on two devices before they synced is one page with both, oldest first", () => {
    const es: Entry[] = [{ ...j("2026-12-02", "from the laptop"), id: "b", at: T("2026-12-02", "11:00") }, { ...j("2026-12-02", "from the phone"), id: "a" }, j("2026-12-01", "before")];
    expect(journalDay(es, "2026-12-02")).toMatchObject({ id: "a", text: "from the phone\n\nfrom the laptop" });
    expect(journalDays(es).map((d) => d.day)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(journalDay(es, "2026-12-03")).toBeUndefined();
  });
  it("read again when there's 200+ new characters and 12 hours have passed", () => {
    const es = [j("2026-12-02", "x".repeat(300))], now = T("2026-12-02", "20:00");
    expect(readDue(es, undefined, now)).toBe(true);
    expect(readDue(es, { at: now - 3600_000, chars: 0 }, now)).toBe(false);
    expect(readDue(es, { at: now - 13 * 3600_000, chars: 250 }, now)).toBe(false);
    expect(readDue(es, { at: now - 13 * 3600_000, chars: 50 }, now)).toBe(true);
  });
});
