import { describe, expect, it } from "vitest";
import { mcpAnswer, type McpSnap } from "./mcp";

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
