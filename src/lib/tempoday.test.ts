import { describe, expect, it } from "vitest";
import { dur, fromRow, hm, tempoNow, type TempoItem } from "./tempoday";

const it_ = (id: string, start: number | null, d: number, extra: Partial<TempoItem> = {}): TempoItem => ({ id, title: id, category: "work", kind: "task", start, dur: d, state: "planned", ...extra });
const DAY = [
  it_("gym", 7 * 60, 60, { state: "done" }),
  it_("deep work", 9 * 60, 120),
  it_("buffer", 11 * 60, 15, { kind: "buffer" }),
  it_("lunch", 12 * 60, 45),
  it_("podcast", 12 * 60, 45, { alongside: true }),
  it_("emails", 14 * 60, 30),
  it_("call mum", null, 15),
  it_("old", 8 * 60, 30, { state: "skipped" }),
];

describe("tempoNow", () => {
  it("in a block's slot, not started: due now, next after it", () => {
    const t = tempoNow(DAY, 10 * 60);
    expect(t.now?.id).toBe("deep work"); expect(t.now?.how).toBe("due"); expect(t.now?.leftMin).toBe(60);
    expect(t.next?.id).toBe("lunch"); expect(t.next?.inMin).toBe(120);
    expect(t.left).toBe(4); expect(t.noTime).toBe(1); expect(t.done).toBe(1); expect(t.total).toBe(6);
  });
  it("a buffer is never now, and the gap says how long is free", () => {
    const t = tempoNow(DAY, 11 * 60 + 5);
    expect(t.now).toBeNull(); expect(t.next?.id).toBe("lunch"); expect(t.freeMin).toBe(55);
  });
  it("alongside is never now or next", () => {
    const t = tempoNow(DAY, 12 * 60 + 10);
    expect(t.now?.id).toBe("lunch"); expect(t.next?.id).toBe("emails");
  });
  it("running wins, its end from when it started", () => {
    const now = Date.parse("2026-12-01T13:00:00");
    const t = tempoNow([...DAY, it_("run", 12 * 60, 30, { state: "running", actualStart: "2026-12-01T12:50:00", kind: "break" })], 13 * 60, now);
    expect(t.now?.id).toBe("run"); expect(t.now?.how).toBe("running"); expect(t.now?.leftMin).toBe(20);
  });
  it("end of the day: nothing on, nothing next", () => {
    const t = tempoNow(DAY, 22 * 60);
    expect(t.now).toBeNull(); expect(t.next).toBeNull(); expect(t.freeMin).toBeNull(); expect(t.left).toBe(0);
  });
  it("an empty day", () => {
    expect(tempoNow([], 600)).toMatchObject({ now: null, next: null, left: 0, total: 0 });
  });
  it("rows and words", () => {
    expect(fromRow({ id: 1, title: "x", category: "work", kind: "task", start_min: 600, dur_min: 45, state: "planned" })).toMatchObject({ id: "1", start: 600, dur: 45 });
    expect(hm(605)).toBe("10:05"); expect(hm(1450)).toBe("00:10");
    expect(dur(45)).toBe("45 min"); expect(dur(90)).toBe("1 h 30 min"); expect(dur(120)).toBe("2 h");
  });
});
