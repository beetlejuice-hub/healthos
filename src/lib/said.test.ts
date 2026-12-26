import { describe, expect, it } from "vitest";
import { chewSaid, ctxOf, replyOf, type ChewDeps, type SaidCtx } from "./said";
import { macrosOfLine } from "./units";
import type { DescribedItem } from "./ai/tasks";
import type { Food, Supplement } from "./types";

const NOW = new Date(2026, 11, 17, 13, 20).getTime();
const empty: SaidCtx = { foods: [], drinks: [], supps: [] };
const burger: DescribedItem = { kind: "food", name: "Burger (Ler)", amount: "1 burger", per100: { kcal: 250, p: 13, c: 22, f: 12 }, unit: { name: "burger", g: 300 }, count: 1, confidence: "medium", note: "a typical smash burger" };
const off = (id: string, name: string, kcal: number, servingG?: number): Food => ({ id: `off:${id}`, name, brand: `B${id}`, per100: { kcal, p: 10, c: 50, f: 10 }, source: "off", servingG });
const snack = [off("a", "Seaweed snack", 470, 30), off("b", "Seaweed snack", 490, 30), off("c", "seaweed snack", 480, 28)];
/** Counts each lookup, so a test can say what was asked. */
function fakes(over: Partial<ChewDeps> = {}) {
  const asked = { search: [] as string[], describe: [] as string[], split: [] as string[] };
  const deps: ChewDeps = {
    now: NOW,
    search: async (q) => { asked.search.push(q); return /seaweed snack/.test(q) ? snack : []; },
    describe: async (p) => { asked.describe.push(p); return /burger/.test(p) ? [burger] : null; },
    split: async (t) => { asked.split.push(t); return /landlord/.test(t) ? [{ kind: "feel", text: "stress 7" }, { kind: "note", text: "rough meeting with the landlord" }] : null; },
    ...over,
  };
  return { deps, asked };
}

describe("Siri, worked out at once (owner: \"i ate a burger from ler, log it — right calories, fires ai if it doesnt know\")", () => {
  it("a plan sentence is kept for the app, and Siri says so; the food beside it is still logged (PLAN 265)", async () => {
    const { deps, asked } = fakes();
    const r = await chewSaid("add call the dentist tomorrow at 9:30", empty, deps);
    expect(r.reply).toMatch(/dentist goes on your plan when HealthOS opens\.$/i);
    expect(asked).toEqual({ search: [], describe: [], split: [] });
    const both = await chewSaid("I ate a burger from Ler, remind me to buy milk at 18:00", empty, fakes().deps);
    expect(both.reply).toMatch(/burger/i); expect(both.reply).toMatch(/buy milk/i);
  });
  it("a food nobody knows: the database first, then the AI's estimate — and Siri says the calories", async () => {
    const { deps, asked } = fakes();
    const r = await chewSaid("I ate a burger from Ler", empty, deps);
    expect(asked.describe).toEqual(["a burger from Ler"]);
    expect(asked.search.length).toBe(1);
    expect(r.found).toHaveLength(1);
    expect(r.found[0]).toMatchObject({ piece: "a burger from Ler", via: "ai" });
    expect(Math.round(macrosOfLine(r.found[0].lines[0]).kcal)).toBe(750);
    expect(r.reply).toBe("Logged a burger from Ler, about 750 kcal.");
    expect(r.open).toEqual([]);
    expect(r.texts).toEqual(["I ate a burger from Ler"]);
  });
  it("the database's median when it has the food: no AI", async () => {
    const { deps, asked } = fakes();
    const r = await chewSaid("ate 50 g seaweed snack", empty, deps);
    expect(r.found[0].via).toBe("database");
    expect(asked.describe).toEqual([]);
    expect(r.reply).toMatch(/^Logged 50 g seaweed snack, about 240 kcal\.$/i);
  });
  it("food it knows offline: exact, no lookups; scores and the rest in the same sentence", async () => {
    const { deps, asked } = fakes();
    const r = await chewSaid("2 eggs and toast, stress at 5, mood at 8", empty, deps);
    expect([asked.search.length, asked.describe.length, r.found.length]).toEqual([0, 0, 0]);
    expect(r.reply).toMatch(/^Logged 2 eggs, 1 slice toast.*, \d+ kcal; and stress 5, mood 8\.$/i);
    expect(r.reply).not.toMatch(/about/);
  });
  it("your own meal is yours, not guessed: the app's foods are read here too", async () => {
    const mine: Food = { id: "custom:meal-1", name: "Protein breakfast", per100: { kcal: 180, p: 14, c: 12, f: 8 }, units: [{ name: "plate", g: 350 }], source: "custom", parts: [{ name: "Egg", g: 100 }] };
    const { deps, asked } = fakes();
    const r = await chewSaid("had protein breakfast", { ...empty, foods: [mine] }, deps);
    expect([asked.search.length, asked.describe.length]).toEqual([0, 0]);
    expect(r.reply).toBe("Logged 1 plate Protein breakfast, 630 kcal.");
  });
  it("what it can only keep as a note goes to the AI's split, and each piece is read here", async () => {
    const { deps, asked } = fakes();
    const r = await chewSaid("the landlord meeting went badly again", empty, deps);
    expect(asked.split.length).toBe(1);
    expect(r.texts).toEqual(["stress 7", "rough meeting with the landlord"]);
    expect(r.reply).toBe("Logged stress 7; and a note.");
  });
  it("nothing answers: left for the app, and Siri says so", async () => {
    const { deps } = fakes({ describe: async () => null, search: async () => { throw new Error("offline"); } });
    const r = await chewSaid("ate a lángos from the market and mood 6", empty, deps);
    expect(r.open).toEqual(["a lángos from the market"]);
    expect(r.reply).toBe("Logged mood 6. I'll work out a lángos from the market when HealthOS opens.");
  });
  it("no AI given (off): no split, no estimate — still logged, still a reply", async () => {
    const r = await chewSaid("I ate a burger from Ler", empty, { now: NOW });
    expect(r.found).toEqual([]);
    expect(r.reply).toBe("Got it. I'll work out a burger from Ler when HealthOS opens.");
  });
  it("the stack by name", async () => {
    const mag = { id: "s1", name: "Magnesium glycinate", dose: "400 mg", slot: "evening", active: true } as Supplement;
    const r = await chewSaid("took magnesium", { ...empty, supps: [mag] }, { now: NOW });
    expect(r.reply).toBe("Logged took Magnesium glycinate.");
  });
});

describe("the reply and what the app leaves at the server", () => {
  it("joins phrases for speech", () => {
    expect(replyOf([], [])).toBe("Got it.");
    expect(replyOf(["stress 5"], [])).toBe("Logged stress 5.");
    expect(replyOf(["a", "b", "c"], [])).toBe("Logged a; b; and c.");
  });
  it("the context: no built-ins, no nutrients or notes, only the active stack", () => {
    const f: Food = { id: "custom:ai-1", name: "Burger", per100: { kcal: 250, p: 1, c: 1, f: 1 }, source: "ai", note: "big", micro: { iron: 2 }, aka: "burger from ler" };
    const c = ctxOf({ foods: [f, { ...f, id: "basic:egg", source: "basic" }], drinks: [], supplements: [{ id: "a", name: "A", dose: "", slot: "morning", active: true } as Supplement, { id: "b", name: "B", dose: "", slot: "morning", active: false } as Supplement] });
    expect(c.foods).toEqual([{ id: "custom:ai-1", name: "Burger", per100: f.per100, source: "ai", aka: "burger from ler" }]);
    expect(c.supps.map((s) => s.id)).toEqual(["a"]);
  });
});
