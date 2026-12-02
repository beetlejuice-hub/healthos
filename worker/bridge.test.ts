// The bridge (PLAN 236): his Mac asks the Worker for the app's food logging and chat, answers on his Claude plan, and the
// Worker hands it back in the API's shape — or the API answers when the Mac isn't there.
import { describe, expect, it } from "vitest";
import { BandHub } from "./band";
import type { Storage } from "./push";
import { viaBridge } from "./ai";

function fakeStorage(): Storage {
  const m = new Map<string, unknown>();
  return { async get<T>(k: string) { return m.get(k) as T | undefined; }, async put(k, v) { m.set(k, structuredClone(v)); }, async delete(k) { return m.delete(k); }, async setAlarm() {}, async deleteAlarm() {} };
}
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const SECRET = "ab".repeat(24);

async function world() {
  let now = Date.UTC(2026, 11, 1, 12);
  const hubs = new Map<string, BandHub>();
  const BAND = { idFromName: (n: string) => n, get: (id: unknown) => { const k = String(id); if (!hubs.has(k)) hubs.set(k, new BandHub({ storage: fakeStorage() }, {} as never, { now: () => now })); return hubs.get(k)!; } };
  await BAND.get("u1").fetch(new Request("https://band/claude-key", { method: "POST", body: JSON.stringify({ hash: await sha256(SECRET) }) }));
  const { handleClaude } = await import("./index");
  const mac = (op: "next" | "done", body: unknown, secret = SECRET) => handleClaude(new Request(`https://h/bridge/u1.${secret}/${op}`, { method: "POST", body: JSON.stringify(body) }), { BAND } as never);
  return { BAND, mac, later: (ms: number) => { now += ms; } };
}

describe("the bridge", () => {
  it("the Mac's link is the connector's: a wrong secret is turned away", async () => {
    const { mac } = await world();
    expect((await mac("next", { wait: 0 }, "cd".repeat(24))).status).toBe(401);
    expect(await (await mac("next", { wait: 0 })).json()).toEqual({ none: true, hot: false });
  });
  it("Mac there: food logging goes to it, its answer comes back checked, in the API's shape", async () => {
    const { BAND, mac } = await world();
    await mac("next", { wait: 0 }); // the Mac says it's there
    const asked = viaBridge({ task: "describe", text: "2 eggs" }, { BAND } as never, "u1", "2026-12-01", 1);
    let got: { id?: string; job?: { task: string; prompt: string } } = {};
    for (let k = 0; k < 20 && !got.id; k++) got = (await (await mac("next", { wait: 0 })).json()) as typeof got;
    expect(got.job?.task).toBe("describe");
    expect(got.job?.prompt).toMatch(/^What I had: 2 eggs/);
    await mac("done", { id: got.id, text: '{"items":[{"kind":"food","name":"Eggs","amount":"2","per100":{"kcal":143,"p":12.6,"c":0.7,"f":9.5},"unit":{"name":"egg","g":50},"count":2,"confidence":"high","micro":{"b12":0.9}}],"dropped":[]}' });
    const a = (await asked) as { items: { name: string; micro: Record<string, number> }[] };
    expect(a.items[0].name).toBe("Eggs"); expect(a.items[0].micro.b12).toBe(0.9);
  });
  it("Mac gone quiet (no ask in 75 s): straight to the API, nothing waits", async () => {
    const { BAND, mac, later } = await world();
    await mac("next", { wait: 0 });
    later(80_000);
    expect(await viaBridge({ task: "describe", text: "2 eggs" }, { BAND } as never, "u1", "2026-12-01", 1)).toBeNull();
  });
  it("the Mac's error (out of plan for now): the API answers", async () => {
    const { BAND, mac } = await world();
    await mac("next", { wait: 0 });
    const asked = viaBridge({ task: "chat", context: "", messages: [{ role: "user", text: "hi" }] }, { BAND } as never, "u1", "2026-12-01", 1);
    let got: { id?: string } = {};
    for (let k = 0; k < 20 && !got.id; k++) got = (await (await mac("next", { wait: 0 })).json()) as typeof got;
    await mac("done", { id: got.id, error: "usage limit" });
    expect(await asked).toBeNull();
  });
  it("the reads too (PLAN 237): the verdict's answer checked like the API's, a dead link takes its study with it", async () => {
    const { BAND, mac } = await world();
    await mac("next", { wait: 0 });
    const f = (async (u: string | URL | Request) => (String(u).includes("dead") ? new Response("gone", { status: 404 }) : new Response("<title>Creatine and sleep</title> creatine sleep trial", { status: 200, headers: { "content-type": "text/html" } }))) as typeof fetch;
    const asked = viaBridge({ task: "verdict", context: "## The experiment\nCreatine at night" }, { BAND } as never, "u1", "2026-12-02", 1, f);
    let got: { id?: string; job?: { task: string; deep?: boolean } } = {};
    for (let k = 0; k < 20 && !got.id; k++) got = (await (await mac("next", { wait: 0 })).json()) as typeof got;
    expect(got.job).toMatchObject({ task: "verdict", deep: true });
    await mac("done", { id: got.id, text: JSON.stringify({ text: "Sleep held steady. Fits the trials.", next: "Keep it at night.", found: [
      { title: "Creatine and sleep", text: "No change in sleep.", source: { title: "Creatine and sleep", url: "https://example.org/creatine-sleep" } },
      { title: "Gone", text: "x", source: { title: "Gone", url: "https://example.org/dead" } }] }) });
    const a = (await asked) as { text: string; found: { source: { url: string } }[] };
    expect(a.text).toMatch(/Sleep held steady/);
    expect(a.found.map((x) => x.source.url)).not.toContain("https://example.org/dead");
  });
});

describe("the Mac's own link", () => {
  it("apart from the connector's: either works for the Mac, a new one replaces the old", async () => {
    const { BAND, mac } = await world();
    const other = "cd".repeat(24);
    await BAND.get("u1").fetch(new Request("https://band/bridge-key", { method: "POST", body: JSON.stringify({ hash: await sha256(other) }) }));
    expect((await mac("next", { wait: 0 }, other)).status).toBe(200);
    expect((await mac("next", { wait: 0 })).status).toBe(200); // the connector's still works
    await BAND.get("u1").fetch(new Request("https://band/bridge-key", { method: "POST", body: JSON.stringify({ hash: await sha256("ef".repeat(24)) }) }));
    expect((await mac("next", { wait: 0 }, other)).status).toBe(401);
    const st = (await (await BAND.get("u1").fetch(new Request("https://band/bridge-status", { method: "POST", body: "{}" }))).json()) as { alive: boolean };
    expect(st.alive).toBe(true);
  });
});

describe("ready when he's about to ask (owner, 2 Dec: \"make ai answers insntant\")", () => {
  it("a warm from the app makes the Mac's asks hot for three minutes, and wakes one it's holding", async () => {
    const { BAND, mac, later } = await world();
    expect(((await (await mac("next", { wait: 0 })).json()) as { hot: boolean }).hot).toBe(false);
    await BAND.get("u1").fetch(new Request("https://band/bridge-warm", { method: "POST", body: "{}" }));
    expect(((await (await mac("next", { wait: 0 })).json()) as { hot: boolean }).hot).toBe(true);
    later(181_000);
    expect(((await (await mac("next", { wait: 0 })).json()) as { hot: boolean }).hot).toBe(false);
  });
});
