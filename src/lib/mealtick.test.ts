import { describe, expect, it } from "vitest";
import { mealTicks } from "./mealtick";
import type { Entry } from "./types";
import type { TempoItem } from "./tempoday";

const DAY = "2026-12-02", at = (h: number, m = 0) => new Date(2026, 11, 2, h, m).getTime();
const block = (id: string, title: string, start: number | null, o: Partial<TempoItem> = {}): TempoItem => ({ id, title, category: "rest", kind: "task", start, dur: 30, state: "planned", day: DAY, ...o });
const food = (id: string, h: number, m: number, kcal: number) => ({ id, kind: "food", at: at(h, m), name: "x", grams: 100, macros: { kcal, p: 1, c: 1, f: 1 } }) as Entry;
const note = (id: string, h: number, text: string) => ({ id, kind: "notice", at: at(h), text }) as Entry;
const lunch = block("l", "Lunch", 13 * 60), bf = block("b", "Breakfast", 8 * 60);
const run = (items: TempoItem[], es: Entry[], ticked = {}, now = 15 * 60) => { const r = mealTicks(items, es, DAY, now, ticked); return { done: r.done.map((x) => [x.item.id, x.by]), back: r.back.map((i) => i.id) }; };

describe("food logged around a meal block ticks it (PLAN 265)", () => {
  it("lunch eaten near its time", () => {
    expect(run([bf, lunch], [food("f", 13, 10, 600)]).done).toEqual([["l", ["f"]]]);
    expect(run([lunch], [food("f", 12, 5, 600)]).done).toEqual([["l", ["f"]]]);
    expect(run([lunch], [food("f", 14, 50, 600)]).done).toEqual([["l", ["f"]]]);
  });
  it("not a snack, not hours away, not another day, not in the future", () => {
    expect(run([lunch], [food("f", 13, 10, 90)]).done).toEqual([]);
    expect(run([lunch], [food("f", 10, 30, 600)]).done).toEqual([]);
    expect(run([lunch], [{ ...food("f", 13, 0, 600), at: at(13) - 86_400_000 } as Entry]).done).toEqual([]);
    expect(run([lunch], [food("f", 13, 10, 600)], {}, 12 * 60).done).toEqual([]);
  });
  it("two small things add up", () => expect(run([lunch], [food("a", 13, 5, 80), food("b", 13, 6, 90)]).done).toEqual([["l", ["a", "b"]]]));
  it("food belongs to the nearest meal, a done one included", () => {
    const early = block("b", "Breakfast", 11 * 60 + 30, { state: "done" });
    expect(run([early, lunch], [food("f", 12, 10, 600)]).done).toEqual([]);
  });
  it("\"Had lunch\" names it, whenever it was said", () => {
    expect(run([bf, lunch], [note("n", 15, "Had lunch")]).done).toEqual([["l", ["n"]]]);
    expect(run([bf, lunch], [note("n", 13, "Had a rough call before lunch with a client about money")]).done).toEqual([]);
  });
  it("ticked once: un-ticked by hand it stays so", () => expect(run([lunch], [food("f", 13, 10, 600)], { l: ["f"] }).done).toEqual([]));
  it("done by hand or on the other device: known, so un-ticking it sticks", () => {
    const done = { ...lunch, state: "done" as const };
    expect(mealTicks([done], [food("f", 13, 10, 600)], DAY, 900, {}).seen).toEqual(["l"]);
    expect(run([lunch], [food("f", 13, 10, 600)], { l: [] }).done).toEqual([]);
  });
  it("the food taken back takes the tick back, not a tick made by hand", () => {
    const done = { ...lunch, state: "done" as const };
    expect(run([done], [], { l: ["f"] }).back).toEqual(["l"]);
    expect(run([done], [], {}).back).toEqual([]);
    expect(run([done], [food("f", 13, 10, 600)], { l: ["f"] }).back).toEqual([]);
  });
  it("skipped, running, untimed and other blocks are left alone", () => {
    const es = [food("f", 13, 10, 600)];
    for (const i of [{ ...lunch, state: "skipped" as const }, { ...lunch, state: "running" as const }, block("l", "Lunch", null), block("w", "Deep work", 780)]) expect(run([i], es).done).toEqual([]);
  });
});
