import { describe, expect, it } from "vitest";
import { bandSince, lastNightIn, mcpAnswer, mcpPost, plainLine, pushes, type McpSnap, postItems, pushBody } from "./mcp";

const snap: McpSnap = { at: 1000, context: "Today is Tue 1 Dec.\n## About me\nlikes gym\n## Last 14 days\n- Mon: slept 7 h\n## Today so far\ncoffee 08:00", notes: [{ at: Date.UTC(2026, 10, 3), text: "showering makes me refresh mentally" }, { at: Date.UTC(2026, 10, 2), text: "knee hurts after squats" }] };
const res = (a: unknown) => (a as { result: { content: { text: string }[]; tools?: { name: string }[]; isError?: boolean } }).result;

describe("mcpAnswer", () => {
  it("initialize echoes the version, says what it is", () => {
    const a = mcpAnswer({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } }, null, 0) as { result: { protocolVersion: string; serverInfo: { name: string } } };
    expect(a.result.protocolVersion).toBe("2025-03-26"); expect(a.result.serverInfo.name).toBe("healthos");
  });
  it("notifications get no answer; tools are listed", () => {
    expect(mcpAnswer({ jsonrpc: "2.0", method: "notifications/initialized" }, null, 0)).toBeNull();
    expect(res(mcpAnswer({ jsonrpc: "2.0", id: 2, method: "tools/list" }, null, 0)).tools!.map((t) => t.name)).toEqual(["healthos_today", "healthos_notes", "healthos_asks", "healthos_post"]);
  });
  it("the context, whole or one section, with its age", () => {
    const all = res(mcpAnswer({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "healthos_today", arguments: {} } }, snap, 1000 + 5 * 60_000)).content[0].text;
    expect(all).toMatch(/^\(from the app 5 min ago\)\nToday is Tue 1 Dec\./);
    const part = res(mcpAnswer({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "healthos_today", arguments: { section: "last 14" } } }, snap, 1000)).content[0].text;
    expect(part).toContain("- Mon: slept 7 h"); expect(part).not.toContain("coffee");
  });
  it("notes, by words", () => {
    const t = res(mcpAnswer({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "healthos_notes", arguments: { query: "shower" } } }, snap, 1000)).content[0].text;
    expect(t).toContain("2026-11-03: showering makes me refresh mentally"); expect(t).not.toContain("knee");
  });
  it("nothing sent yet, an unknown tool, an unknown method", () => {
    expect(res(mcpAnswer({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "healthos_today" } }, null, 0)).isError).toBe(true);
    expect((mcpAnswer({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "nope" } }, snap, 0) as { error: { code: number } }).error.code).toBe(-32602);
    expect((mcpAnswer({ jsonrpc: "2.0", id: 8, method: "resources/list" }, snap, 0) as { error: { code: number } }).error.code).toBe(-32601);
  });
});

describe("notes say whether they're still true (PLAN 236)", () => {
  it("'feeling ill' 5 days ago is marked passed; what helps isn't marked", () => {
    const D = 864e5, now = 10 * D;
    const snap = { at: now - 60_000, context: "", notes: [{ at: now - 5 * D, text: "feeling ill" }, { at: now - 3_600_000, text: "so tired today" }, { at: now - 9 * D, text: "showering refreshes me" }] };
    const r = mcpAnswer({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "healthos_notes", arguments: {} } }, snap, now) as { result: { content: { text: string }[] } };
    const t = r.result.content[0].text;
    expect(t).toMatch(/feeling ill \[how they felt then — passed, not now\]/);
    expect(t).toMatch(/so tired today \[how they are now\]/);
    expect(t).toMatch(/showering refreshes me$/m);
  });
});

describe("the band's newer night goes first (2 Dec: a morning read written from a 12 h old snapshot)", () => {
  const H = 3_600_000, wed = Date.UTC(2026, 11, 2), tz = -60; // UTC+1
  const night = { id: "n", start: wed - 80 * 60_000, end: wed + 365 * 60_000, asleepMin: 433, awakeMin: 12, toFallAsleepMin: 10, nap: false, stageMin: { deep: 82, rem: 108, light: 243, awake: 12 }, stages: [] };
  it("a night ending after the snapshot is told, local times, with what it replaces", () => {
    const t = bandSince(wed - 4 * H, [night], { "2026-12-02": 52 }, { "2026-12-02": 50.4 }, tz);
    expect(t).toMatch(/read this first/);
    expect(t).toContain("- Night ending Wed 2 Dec 07:05: 23:40–07:05, asleep 7 h 13 (deep 1 h 22, REM 1 h 48, light 4 h 03, awake 12 min)");
    expect(t).toContain("- 2026-12-02: resting heart 52, HRV 50");
    expect(t).toMatch(/it means the night before/);
  });
  it("nothing newer → nothing; and it leads healthos_today", () => {
    expect(bandSince(wed + 7 * H, [night], {}, {}, tz)).toBe("");
    const s: McpSnap = { ...snap, fresh: bandSince(wed - 4 * H, [night], {}, {}, tz) };
    const t = res(mcpAnswer({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "healthos_today", arguments: {} } }, s, 1000)).content[0].text;
    expect(t.split("\n")[1]).toMatch(/^## New from the band/);
    const part = res(mcpAnswer({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "healthos_today", arguments: { section: "about" } } }, s, 1000)).content[0].text;
    expect(part).not.toContain("New from the band");
  });
});

describe("checkups (PLAN 245)", () => {
  it("a checkup is a post kind", () => {
    expect(mcpPost({ method: "tools/call", params: { name: "healthos_post", arguments: { kind: "checkup", title: "On track", text: "Steps fine." } } }, 5, "c1")).toMatchObject({ kind: "checkup", title: "On track" });
  });
  it("a post as one plain line for the notification", () => {
    expect(plainLine("## Hi\n- **40 g** of [protein](x)")).toBe("Hi 40 g of protein");
    const long = plainLine("word ".repeat(60), 40);
    expect(long.length).toBeLessThanOrEqual(41); expect(long.endsWith("…")).toBe(true); expect(long).not.toMatch(/\s…$/);
  });
});

describe("important posts (PLAN 250)", () => {
  const post = (args: Record<string, unknown>) => mcpPost({ method: "tools/call", params: { name: "healthos_post", arguments: { kind: "checkup", title: "T", text: "x", ...args } } }, 5, "i1");
  it("important: true is kept; anything else isn't", () => {
    expect(post({ important: true })).toMatchObject({ important: true });
    expect(post({ important: "yes" })).not.toHaveProperty("important");
  });
  it("an answer, a read or an important one pings the phone (PLAN 259: the reads too)", () => {
    expect(pushes({ kind: "answer" })).toBe(true);
    expect(pushes({ kind: "morning" })).toBe(true);
    expect(pushes({ kind: "evening" })).toBe(true);
    expect(pushes({ kind: "research" })).toBe(false);
    expect(pushes({ kind: "checkup" })).toBe(false);
    expect(pushes({ kind: "research", important: true })).toBe(true);
  });
});

describe("a verdict and numbers on a post (PLAN 253)", () => {
  const post = (args: Record<string, unknown>) => mcpPost({ method: "tools/call", params: { name: "healthos_post", arguments: { kind: "morning", title: "T", text: "x", ...args } } }, 5, "v1");
  it("keeps the verdict, its tone and up to 3 numbers", () => {
    const p = post({ verdict: "Go hard", tone: "good", stats: [{ label: "Sleep", value: "7h57", usual: "7h20", good: true }, { label: "HRV", value: "76 ms" }, { label: "a", value: "1" }, { label: "b", value: "2" }] });
    expect(p).toMatchObject({ verdict: "Go hard", tone: "good" });
    expect(p!.stats).toEqual([{ label: "Sleep", value: "7h57", usual: "7h20", good: true }, { label: "HRV", value: "76 ms" }, { label: "a", value: "1" }]);
  });
  it("drops what's malformed, and still posts", () => {
    const p = post({ verdict: "", tone: "great", stats: [{ label: "Sleep" }, "x", { label: "HRV", value: 76 }] });
    expect(p).toMatchObject({ title: "T" });
    expect(p).not.toHaveProperty("verdict"); expect(p).not.toHaveProperty("tone"); expect(p).not.toHaveProperty("stats");
    expect(post({ tone: "good" })).not.toHaveProperty("tone");
  });
});

describe("morning read waits for last night (5 Dec)", () => {
  const H = 3_600_000, now = Date.parse("2026-12-05T08:00:00Z");
  it("last night in: a night ending today", () => {
    expect(lastNightIn([{ start: now - 9 * H, end: now - 1 * H } as never], 0, now)).toBe(true);
    expect(lastNightIn([{ start: now - 33 * H, end: now - 25 * H } as never], 0, now)).toBe(false);
    expect(lastNightIn([{ start: now - 3 * H, end: now - 2 * H, nap: true } as never], 0, now)).toBe(false);
  });
  it("no night: healthos_today says wait, a morning post is refused, others go", () => {
    const s = { at: now, context: "## Today\n- x", notes: [], noNight: true } as McpSnap;
    const today = mcpAnswer({ id: 1, method: "tools/call", params: { name: "healthos_today", arguments: {} } }, s, now) as { result: { content: { text: string }[] } };
    expect(today.result.content[0].text).toContain("don't write the morning read now");
    const post = (kind: string) => mcpAnswer({ id: 2, method: "tools/call", params: { name: "healthos_post", arguments: { kind, title: "T", text: "x" } } }, s, now) as { result: { isError?: boolean } };
    expect(post("morning").result.isError).toBe(true);
    expect(post("checkup").result.isError).toBeUndefined();
  });
});

describe("what's new on a post (PLAN 259)", () => {
  const post = (items: unknown) => mcpPost({ method: "tools/call", params: { name: "healthos_post", arguments: { kind: "morning", title: "T", text: "Slept well.", items } } }, 5, "n1");
  it("keeps up to 6 checked cards; a malformed one is left out, the post still goes", () => {
    const p = post([
      { type: "try", title: "Magnesium before bed", text: "200 mg glycinate for 10 nights; watch deep sleep.", link: "https://pubmed.ncbi.nlm.nih.gov/1", evidence: "some", metric: "sleep" },
      { type: "nonsense", title: "x", text: "y" },
      { type: "finding", title: "", text: "no title" },
      { type: "research", title: "Bad link", text: "t", link: "javascript:alert(1)", metric: "mood" },
    ]);
    expect(p!.items).toEqual([
      { type: "try", title: "Magnesium before bed", text: "200 mg glycinate for 10 nights; watch deep sleep.", link: "https://pubmed.ncbi.nlm.nih.gov/1", evidence: "some", metric: "sleep" },
      { type: "research", title: "Bad link", text: "t" },
    ]);
    expect(postItems(Array.from({ length: 9 }, (_, k) => ({ type: "finding", title: `f${k}`, text: "t" })))).toHaveLength(6);
    expect(post("not a list")).not.toHaveProperty("items");
  });
  it("the push says how many are new and the first one", () => {
    expect(pushBody({ text: "Slept well.", items: [{ type: "try", title: "Magnesium before bed", text: "t" }, { type: "finding", title: "b", text: "t" }] })).toBe("Slept well. · 2 new: Magnesium before bed");
    expect(pushBody({ text: "Slept well." })).toBe("Slept well.");
  });
});
