import { describe, expect, it } from "vitest";
import { bridgeAnswer, bridgedRound, bridgeJob, readText } from "./bridge";
import type { ChatAnswer } from "./tasks";

describe("the bridge: jobs for the Mac, its answers back in the API's shape", () => {
  it("food: the describe rules, what was had, and the shape with fibre and micronutrients", () => {
    const j = bridgeJob({ task: "describe", text: "2 eggs and toast" }, "2026-12-01")!;
    expect(j.task).toBe("describe"); expect(j.web).toBe(false);
    expect(j.system).toMatch(/turn a description and\/or photo of food/);
    expect(j.prompt).toMatch(/^What I had: 2 eggs and toast/);
    expect(j.prompt).toMatch(/"micro":\{"sodium"/);
    const photo = bridgeJob({ task: "describe", image: { mediaType: "image/jpeg", data: "AAAA" } }, "2026-12-01")!;
    expect(photo.image?.data).toBe("AAAA"); expect(photo.prompt).toMatch(/read it first/);
    expect(bridgeJob({ task: "describe", text: "pityoka leves", lookup: true }, "2026-12-01")!.web).toBe(true);
  });
  it("chat: the context and the conversation in the message; no look-up tools; reads stay on the API", () => {
    const j = bridgeJob({ task: "chat", context: "## Today\n- 1,200 kcal", messages: [{ role: "user", text: "hi" }, { role: "assistant", text: "yo" }, { role: "user", text: "how's my protein?" }] }, "2026-12-01")!;
    expect(j.prompt).toMatch(/Context — my data right now:\n## Today\n- 1,200 kcal/);
    expect(j.prompt).toMatch(/Me: hi\n\nYou: yo\n\nMe: how's my protein\?/);
    expect(j.system).toMatch(/no look-up tools/);
    expect(bridgeJob({ task: "digest", context: "", shown: [], turn: [{ role: "user", content: [] }] } as never, "2026-12-01")).toBeNull(); // a look-up round stays on the API
  });
  it("food answer: checked like the API's (a bad item dropped, micro kept)", () => {
    const j = bridgeJob({ task: "describe", text: "oats" }, "2026-12-01")!;
    const a = bridgeAnswer(j, 'Sure!\n```json\n{"items":[{"kind":"food","name":"Oats","amount":"60 g","per100":{"kcal":379,"p":13,"c":67,"f":6.5},"unit":{"name":"g","g":60},"count":1,"confidence":"high","micro":{"magnesium":138,"iron":4.3}},{"kind":"food","name":"Nonsense","amount":"1","per100":{"kcal":5000,"p":0,"c":0,"f":0},"unit":{"name":"x","g":1},"count":1,"confidence":"low"}],"dropped":[]}\n```', 1) as { items: { name: string; micro?: Record<string, number> }[]; dropped: string[] };
    expect(a.items.map((i) => i.name)).toEqual(["Oats"]);
    expect(a.items[0].micro?.magnesium).toBe(138);
    expect(a.dropped).toEqual(["Nonsense"]);
    expect(() => bridgeAnswer(j, "I can't tell", 1)).toThrow();
  });
  it("chat answer: a plain reply; proposals as the propose tool's calls with the reply in the turn; the next round answered here", () => {
    const j = bridgeJob({ task: "chat", context: "", messages: [{ role: "user", text: "had 2 eggs" }] }, "2026-12-01")!;
    expect(bridgeAnswer(j, '{"reply":"**Fine.**","proposals":[],"remember":[]}', 1)).toEqual({ reply: "**Fine.**", remember: [] });
    const a = bridgeAnswer(j, '{"reply":"Logged-ish.","proposals":[{"change":"log_food","why":"2 eggs","name":"Eggs","grams":100,"kcal":143,"protein":13,"carbs":1,"fat":10}],"remember":["usual coffee is a long coffee"]}', 36) as ChatAnswer;
    expect(a.reply).toBe("");
    expect(a.calls!.map((c) => [c.id, c.name])).toEqual([["br_10_0", "propose"], ["br_10_m0", "remember"]]);
    expect((a.turn![0].content as { type: string; text?: string }[])[0]).toEqual({ type: "text", text: "Logged-ish." });
    const next = bridgedRound({ task: "chat", context: "", messages: [{ role: "user", text: "had 2 eggs" }], turn: [...a.turn!, { role: "user", content: [{ type: "tool_result", tool_use_id: "br_10_0", content: "shown" }] }] as never });
    expect(next).toEqual({ reply: "", remember: [] });
    expect(bridgedRound({ task: "chat", context: "", messages: [], turn: [{ role: "assistant", content: [{ type: "tool_use", id: "toolu_1", name: "day", input: {} }] }] as never })).toBeNull();
    expect(bridgeJob({ task: "chat", context: "", messages: [{ role: "user", text: "x" }], turn: a.turn }, "2026-12-01")).toBeNull();
  });
});

describe("the reads on the Mac too (PLAN 237)", () => {
  it("the morning read: the API's own words, no look-ups, the bigger model and a longer wait", () => {
    const j = bridgeJob({ task: "digest", context: "## Today\n- slept 7:10", shown: ["Old title"] }, "2026-12-02")!;
    expect(j.prompt.startsWith(readText({ task: "digest", context: "## Today\n- slept 7:10", shown: ["Old title"] }, "2026-12-02"))).toBe(true);
    expect(j.prompt).toMatch(/Already shown: Old title/);
    expect(j.system).toMatch(/no look-up tools/);
    expect(j).toMatchObject({ deep: true, web: true, waitS: 270 });
  });
  it("a read with a fixed shape gets its schema; the quick questions stay quick", () => {
    const q = bridgeJob({ task: "questions", context: "x", asked: [] }, "2026-12-02")!;
    expect(q).toMatchObject({ deep: false, web: false, waitS: 100 });
    expect(q.prompt).toMatch(/matching this JSON schema:\n\{/);
    expect(bridgeJob({ task: "review", kind: "week", from: "2026-11-23", to: "2026-11-29", context: "x" }, "2026-12-02")!.prompt).toMatch(/Write my week read: 2026-11-23 to 2026-11-29/);
  });
});

describe("the Say box's split on the Mac (PLAN 262)", () => {
  it("a quick job on the small model, with the schema; its answer checked like the API's", async () => {
    const j = bridgeJob({ task: "say", text: "wiped, grabbed a burrito" }, "2026-12-17")!;
    expect([j.task, j.model, j.web, j.waitS]).toEqual(["say", "haiku", false, 60]);
    expect(j.prompt).toMatch(/^What I said: wiped, grabbed a burrito/);
    expect(j.prompt).toContain('"pieces"');
  });
});
