import { describe, expect, it } from "vitest";
import { BandHub, nagWords, nextNag, PULL_EVERY_MS } from "./band";
import { handleBand, handleHealth, handlePlaces } from "./index";
import type { Storage } from "./push";
import { readState } from "../src/lib/band";

function fakeStorage() {
  const m = new Map<string, unknown>();
  let alarm: number | null = null;
  const s: Storage & { alarm: () => number | null; m: Map<string, unknown> } = {
    m, alarm: () => alarm,
    async get<T>(k: string) { return m.get(k) as T | undefined; },
    async put(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) { return m.delete(k); },
    async setAlarm(at) { alarm = at; },
    async deleteAlarm() { alarm = null; },
  };
  return s;
}

const T0 = Date.UTC(2026, 9, 7, 10, 0);
const env = { GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "csecret" };
const hrPoint = (t: number, bpm: number) => ({ name: `hr/${t}`, heartRate: { sampleTime: { physicalTime: new Date(t).toISOString() }, beatsPerMinute: bpm } });
/** Steps over [t, t + min): what Google's roll-up would hand back for one window. */
const stepWin = (t: number, min: number, n: number) => ({ startTime: new Date(t).toISOString(), endTime: new Date(t + min * 60_000).toISOString(), steps: { countSum: String(n) } });

/** Google, faked: the token endpoint, the Health API (paged), the revoke endpoint. Every call is logged. */
function google(opts: { hr?: unknown[]; pageSize?: number; expireAccessOnce?: boolean; refreshFails?: string; failType?: string;
  /** Step counts per minute (t → n); rolled up into whatever window is asked for. Default: 600 steps at T0 − 2 h. */
  steps?: Map<number, number>; stepWindows?: string[]; stepsPage?: number } = {}) {
  const calls: { url: URL; body: URLSearchParams | null; json: Record<string, unknown> | null; auth: string | null }[] = [];
  let issued = 0, expired = !!opts.expireAccessOnce;
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const raw = req.method === "POST" ? await req.text() : "";
    const body = url.hostname === "oauth2.googleapis.com" && raw ? new URLSearchParams(raw) : null;
    const jb = url.hostname === "health.googleapis.com" && raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    calls.push({ url, body, json: jb, auth: req.headers.get("authorization") });
    if (url.href === "https://oauth2.googleapis.com/token") {
      if (body!.get("grant_type") === "authorization_code") {
        return body!.get("code") === "good-code" ? Response.json({ access_token: `at${++issued}`, refresh_token: "rt", expires_in: 3599 }) : Response.json({ error: "invalid_grant" }, { status: 400 });
      }
      if (opts.refreshFails) return Response.json({ error: opts.refreshFails }, { status: 400 });
      return Response.json({ access_token: `at${++issued}`, expires_in: 3599 });
    }
    if (url.pathname.startsWith("/oauth2") || url.pathname === "/revoke") return new Response(null, { status: 200 });
    if (url.hostname === "health.googleapis.com") {
      if (expired) { expired = false; return new Response("expired", { status: 401 }); }
      const type = url.pathname.split("/")[5];
      if (type === opts.failType) return new Response("boom", { status: 500 });
      if (type === "heart-rate") {
        // Like Google: only samples inside the filter's time range.
        const f = url.searchParams.get("filter") ?? "", from = f.match(/>= "([^"]+)"/)?.[1], to = f.match(/< "([^"]+)"/)?.[1];
        const tOf = (p: unknown) => Date.parse((p as { heartRate: { sampleTime: { physicalTime: string } } }).heartRate.sampleTime.physicalTime);
        const all = (opts.hr ?? []).filter((p) => (!from || tOf(p) >= Date.parse(from)) && (!to || tOf(p) < Date.parse(to)));
        const size = opts.pageSize ?? 1000, at = Number(url.searchParams.get("pageToken") || 0);
        return Response.json({ dataPoints: all.slice(at, at + size), ...(at + size < all.length ? { nextPageToken: String(at + size) } : {}) });
      }
      if (type === "steps" && url.pathname.endsWith(":rollUp")) {
        const { range, windowSize, pageToken } = jb as { range: { startTime: string; endTime: string }; windowSize: string; pageToken?: string };
        if (!(opts.stepWindows ?? ["300s", "3600s"]).includes(windowSize)) return Response.json({ error: { code: 400, message: "window" } }, { status: 400 });
        const w = parseInt(windowSize) * 1000, a = Date.parse(range.startTime), z = Date.parse(range.endTime);
        const per = opts.steps ?? new Map([[T0 - 2 * 3600_000, 600]]);
        const wins: unknown[] = [];
        for (let t = a; t < z; t += w) { let n = 0, any = false; for (const [m, c] of per) if (m >= t && m < t + w) { n += c; any = true; } if (any) wins.push(stepWin(t, w / 60_000, n)); }
        const size = opts.stepsPage ?? 1000, at = Number(pageToken || 0);
        return Response.json({ rollupDataPoints: wins.slice(at, at + size), ...(at + size < wins.length ? { nextPageToken: String(at + size) } : {}) });
      }
      if (type === "total-calories" && url.pathname.endsWith(":dailyRollUp")) {
        // like Google: one point per local day in [start, end), today's so far
        const { range } = jb as { range: { start: { date: { year: number; month: number; day: number } }; end: { date: { year: number; month: number; day: number } } } };
        const d0 = Date.UTC(range.start.date.year, range.start.date.month - 1, range.start.date.day), d1 = Date.UTC(range.end.date.year, range.end.date.month - 1, range.end.date.day);
        const pts = [];
        for (let d = d0; d < d1 && d <= T0; d += 86_400_000) { const dt = new Date(d); const date = { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() }; pts.push({ civilStartTime: { date }, civilEndTime: { date }, totalCalories: { kcalSum: String(2300 + dt.getUTCDate()) } }); }
        return Response.json({ rollupDataPoints: pts });
      }
      if (type === "sleep") return Response.json({ dataPoints: [{ name: "users/me/dataTypes/sleep/dataPoints/n1", sleep: { interval: { startTime: "2026-10-06T21:40:00Z", endTime: "2026-10-07T05:10:00Z" }, summary: { minutesAsleep: 412 } } }] });
      if (type === "daily-resting-heart-rate") return Response.json({ dataPoints: [{ dailyRestingHeartRate: { date: { year: 2026, month: 10, day: 7 }, beatsPerMinute: 54 } }] });
      // the night check's three (PLAN 52), shaped as Google's API reference has them, on the 7th only
      const date = { year: 2026, month: 10, day: 7 };
      if (type === "daily-sleep-temperature-derivations") return Response.json({ dataPoints: [{ dailySleepTemperatureDerivations: { date, nightlyTemperatureCelsius: 34.1, baselineTemperatureCelsius: 33.8, relativeNightlyStddev30dCelsius: 0.2 } }] });
      if (type === "daily-respiratory-rate") return Response.json({ dataPoints: [{ dailyRespiratoryRate: { date, breathsPerMinute: 14.6 } }] });
      if (type === "daily-vo2-max") return Response.json({ dataPoints: [{ dailyVo2Max: { date, vo2Max: 44.2, cardioFitnessLevel: "GOOD", estimated: true } }, { dailyVo2Max: { date: { ...date, day: 6 }, vo2Max: 0 } }] });
      // the two VO2 max sample kinds (PLAN 206), shaped as the API's discovery document has them: an estimate without a run on
      // the 5th, a run's on the 7th (the daily value wins that day), and a run value on the 6th
      if (type === "vo2-max") return Response.json({ dataPoints: [
        { vo2Max: { sampleTime: { physicalTime: "2026-10-05T07:00:00Z", civilTime: { date: { year: 2026, month: 10, day: 5 } } }, vo2Max: 45.1, measurementMethod: "PREDICTION_NON_EXERCISE" } },
        { vo2Max: { sampleTime: { physicalTime: "2026-10-07T18:00:00Z", civilTime: { date: { year: 2026, month: 10, day: 7 } } }, vo2Max: 47.9, measurementMethod: "FITBIT_RUN" } }] });
      if (type === "run-vo2-max") return Response.json({ dataPoints: [{ runVo2Max: { sampleTime: { physicalTime: "2026-10-06T17:30:00Z" }, runVo2Max: 46 } }] });
      if (type === "daily-oxygen-saturation") return Response.json({ dataPoints: [{ dailyOxygenSaturation: { date, averagePercentage: 96.2, lowerBoundPercentage: 94, upperBoundPercentage: 98 } }] });
      if (type === "daily-heart-rate-variability") return Response.json({ dataPoints: [{ dailyHeartRateVariability: { date: { year: 2026, month: 10, day: 7 }, averageRmssdMilliseconds: 41 } }] });
    }
    throw new Error(`unexpected ${req.method} ${req.url}`);
  }) as typeof fetch;
  return { f, calls, health: () => calls.filter((c) => c.url.hostname === "health.googleapis.com") };
}

function setup(g = google()) {
  const st = fakeStorage();
  let now = T0;
  const h = new BandHub({ storage: st }, env, { fetch: g.f, now: () => now });
  return { h, st, g, at: (t: number) => { now = t; } };
}
const post = (path: string, body: unknown = {}) => new Request(`https://band/${path}`, { method: "POST", body: JSON.stringify(body) });
const connect = (h: BandHub, code = "good-code") => h.fetch(post("connect", { code, redirect: "https://app/api/google/callback" }));
const status = async (h: BandHub) => (await (await h.fetch(new Request("https://band/status"))).json()) as Record<string, unknown>;

describe("BandHub", () => {
  it("connect swaps Google's code for a refresh token, keeps it, and starts pulling", async () => {
    const { h, st, g } = setup();
    expect((await connect(h)).status).toBe(200);
    const tok = g.calls[0].body!;
    expect(Object.fromEntries(tok)).toMatchObject({ grant_type: "authorization_code", code: "good-code", client_id: "cid", client_secret: "csecret", redirect_uri: "https://app/api/google/callback" });
    expect(st.m.get("auth")).toMatchObject({ refresh: "rt", access: "at1" });
    expect(st.alarm()).toBe(T0 + 2000);
    expect(await status(h)).toMatchObject({ connected: true, needsReconnect: false, lastSync: null });
  });

  it("a bad code is refused and nothing is kept", async () => {
    const { h, st } = setup();
    const r = await connect(h, "nope");
    expect(r.status).toBe(400);
    expect(st.m.has("auth")).toBe(false);
    expect((await status(h)).connected).toBe(false);
  });

  it("the alarm pulls heart rate per minute, sleep, resting HR and HRV, then sets the next alarm", async () => {
    const t = T0 - 3600_000;
    const g = google({ hr: [hrPoint(t, 60), hrPoint(t + 20_000, 70), hrPoint(t + 60_000, 80)] });
    const { h, st } = setup(g);
    await connect(h);
    await h.alarm();
    expect(st.m.get("hr:2026-10-07")).toEqual([[t, 65, 60, 70], [t + 60_000, 80, 80, 80]]);
    expect((st.m.get("sleep") as { id: string }[]).map((s) => s.id)).toEqual(["n1"]);
    expect(st.m.get("rhr")).toEqual({ "2026-10-07": 54 });
    expect(st.m.get("hrv")).toEqual({ "2026-10-07": 41 });
    expect(st.alarm()).toBe(T0 + PULL_EVERY_MS);
    expect(await status(h)).toMatchObject({ connected: true, lastSync: T0, latest: t + 60_000, error: null });
    // Every call used the access token from connect; first pull looks two days back.
    expect(g.health().every((c) => c.auth === "Bearer at1")).toBe(true);
    expect(g.health()[0].url.searchParams.get("filter")).toBe('heart_rate.sample_time.physical_time >= "2026-10-05T10:00:00Z"');
  });

  it("follows every page, and later pulls only look 12 hours back", async () => {
    const t = T0 - 3600_000;
    const opts = { hr: Array.from({ length: 25 }, (_, i) => hrPoint(t + i * 60_000, 60 + i)) as unknown[], pageSize: 10 };
    const g = google(opts);
    const { h, st, at } = setup(g);
    await connect(h);
    await h.alarm();
    expect((st.m.get("hr:2026-10-07") as unknown[]).length).toBe(25);
    expect(g.health().filter((c) => c.url.pathname.includes("/heart-rate/")).map((c) => c.url.searchParams.get("pageToken"))).toEqual([null, "10", "20"]);
    at(T0 + PULL_EVERY_MS);
    await h.alarm();
    const last = g.health().filter((c) => c.url.pathname.includes("/heart-rate/")).at(-1)!;
    expect(last.url.searchParams.get("filter")).toBe('heart_rate.sample_time.physical_time >= "2026-10-06T22:15:00Z"');
    expect((st.m.get("hr:2026-10-07") as unknown[]).length).toBe(25); // pulled again, not doubled
    // A pull with only newer minutes adds them; the ones already kept stay.
    opts.hr = [hrPoint(t + 25 * 60_000, 99), hrPoint(t + 26 * 60_000, 98)];
    at(T0 + 2 * PULL_EVERY_MS);
    await h.alarm();
    const kept = st.m.get("hr:2026-10-07") as number[][];
    expect(kept.length).toBe(27);
    expect(kept[0]).toEqual([t, 60, 60, 60]);
    expect(kept.at(-1)).toEqual([t + 26 * 60_000, 98, 98, 98]);
  });

  it("a minute cut by the start of the pull window isn't replaced by its partial average", async () => {
    const m0 = Date.UTC(2026, 9, 7, 2, 0);
    const opts = { hr: [hrPoint(m0 + 5_000, 60), hrPoint(m0 + 45_000, 70)] as unknown[] };
    const { h, st, at } = setup(google(opts));
    await connect(h);
    await h.alarm();
    expect(st.m.get("hr:2026-10-07")).toEqual([[m0, 65, 60, 70]]);
    at(m0 + 30_000 + 12 * 3600_000); // the 12-hour window now starts at 02:00:30
    await h.alarm();
    expect(st.m.get("hr:2026-10-07")).toEqual([[m0, 65, 60, 70]]);
  });

  it("readings uploaded late (phone off for a day) are still fetched", async () => {
    const opts = { hr: [hrPoint(T0 - 60_000, 61)] as unknown[] };
    const { h, st, at } = setup(google(opts));
    await connect(h);
    await h.alarm();
    // 20 hours with no sync, then the band uploads all of it at once.
    for (let k = 1; k <= 20 * 60; k += 30) opts.hr.push(hrPoint(T0 + k * 60_000, 70));
    at(T0 + 20 * 3600_000 + 120_000);
    await h.alarm();
    const kept = [...((st.m.get("hr:2026-10-07") as number[][]) ?? []), ...((st.m.get("hr:2026-10-08") as number[][]) ?? [])];
    expect(kept.length).toBe(1 + 40);
    expect(kept.some((m) => m[0] === T0 + 3600_000 + 60_000)).toBe(true); // 11:01, more than 12 h before the second pull
  });

  it("old days are deleted even after a pause, not just the one exactly 120 days back", async () => {
    const { h, st } = setup();
    await connect(h);
    for (const d of [125, 130, 160, 119]) st.m.set(`hr:${new Date(T0 - d * 86_400_000).toISOString().slice(0, 10)}`, [[0, 1, 1, 1]]);
    await h.alarm();
    const days = [...st.m.keys()].filter((k) => k.startsWith("hr:"));
    expect(days).toEqual([`hr:${new Date(T0 - 119 * 86_400_000).toISOString().slice(0, 10)}`]);
  });

  it("more pages than one pull may take: keeps what it got and says so", async () => {
    const t = T0 - 3600_000;
    const g = google({ hr: Array.from({ length: 30 }, (_, i) => hrPoint(t + i * 60_000, 70)), pageSize: 1 });
    const { h, st } = setup(g);
    await connect(h);
    await h.alarm();
    expect((st.m.get("hr:2026-10-07") as unknown[]).length).toBe(20);
    expect(await status(h)).toMatchObject({ lastSync: T0, error: "heart-rate: more than 20 pages, the rest next time" });
  });

  it("an expired access token is renewed with the refresh token, and the call retried once", async () => {
    const g = google({ expireAccessOnce: true });
    const { h, st } = setup(g);
    await connect(h);
    await h.alarm();
    const refresh = g.calls.filter((c) => c.body?.get("grant_type") === "refresh_token");
    expect(refresh).toHaveLength(1);
    expect(refresh[0].body!.get("refresh_token")).toBe("rt");
    expect(st.m.get("auth")).toMatchObject({ access: "at2" });
    expect((await status(h)).error).toBeNull();
  });

  it("renews a token that's about to run out before using it", async () => {
    const { h, g, at } = setup();
    await connect(h);
    at(T0 + 3599_000 - 30_000);
    await h.alarm();
    expect(g.health()[0].auth).toBe("Bearer at2");
  });

  it("a revoked sign-in says 'reconnect' and stops pulling; the alarm stays only for the reconnect push", async () => {
    const g = google({ refreshFails: "invalid_grant" });
    const { h, st, at } = setup(g);
    await connect(h);
    at(T0 + 2 * 3600_000); // access token expired
    await h.alarm();
    expect(await status(h)).toMatchObject({ connected: false, needsReconnect: true });
    const calls = g.health().length;
    at(T0 + 9 * 3600_000);
    await h.alarm();
    expect(g.health().length).toBe(calls); // no more pulls
    expect(st.alarm()).toBeGreaterThan(T0 + 9 * 3600_000);
  });

  it("the reconnect alarm (PLAN 198): a push at once, again every 6 h, not at night, through your own PushHub", async () => {
    const g = google({ refreshFails: "invalid_grant" }), st = fakeStorage(), pushed: { user: string; path: string; body: Record<string, unknown> }[] = [];
    let now = Date.UTC(2026, 10, 5, 12, 0); // 13:00 in Budapest (UTC+1)
    const PUSH = { idFromName: (n: string) => n, get: (id: unknown) => ({ fetch: async (r: Request) => { pushed.push({ user: String(id), path: new URL(r.url).pathname, body: await r.json() }); return Response.json({ devices: 1 }); } }) };
    const h = new BandHub({ storage: st }, { ...env, PUSH }, { fetch: g.f, now: () => now });
    await h.fetch(new Request("https://band/connect", { method: "POST", headers: { "x-band-user": "u1", "x-band-tz": "-60" }, body: JSON.stringify({ code: "good-code", redirect: "r" }) }));
    now += 2 * 3600_000; // 15:00: the token's run out, and Google says invalid_grant
    await h.alarm();
    expect(pushed.map((p) => [p.user, p.path, p.body.tag, p.body.sticky, p.body.url])).toEqual([["u1", "/alert", "band-reconnect", true, "/#today"]]);
    expect(pushed[0].body.title).toBe("Band disconnected — reconnect now");
    expect(st.alarm()).toBe(now + 6 * 3600_000); // 21:00
    // woken early (the app opened): nothing more
    now += 3600_000; await h.fetch(new Request("https://band/sync", { method: "POST", body: "{}" })); await h.alarm();
    expect(pushed.length).toBe(1);
    // 21:00: the second; the third would be 03:00 — night — so 08:00
    now = st.alarm()!; await h.alarm();
    expect(pushed.length).toBe(2);
    expect(st.alarm()).toBe(Date.UTC(2026, 10, 6, 7, 0)); // 08:00 Budapest
    // a reconnect stops it
    await h.fetch(post("connect", { code: "good-code", redirect: "r" }));
    expect(st.m.has("nag")).toBe(false);
    expect((await status(h)).needsReconnect).toBe(false);
  });

  it("when the next reconnect push may go: 6 h apart, 23:00–08:00 waits for 08:00, once a day after a week", () => {
    const H = 3600_000, at = (d: number, h: number) => Date.UTC(2026, 10, d, h, 0), b = at(5, 14);
    expect(nextNag(b, undefined, b, 0)).toBe(b);
    expect(nextNag(b, at(5, 14), at(5, 15), 0)).toBe(at(5, 20));
    expect(nextNag(b, at(5, 20), at(5, 21), 0)).toBe(at(6, 8)); // 02:00 is night
    expect(nextNag(b, undefined, at(5, 23) + 30 * 60_000, 0)).toBe(at(6, 8)); // broke at 23:30: first one at 08:00
    expect(nextNag(b, undefined, at(6, 3), 0)).toBe(at(6, 8)); // broke at 03:00: same morning
    expect(nextNag(b, undefined, at(5, 22), -60)).toBe(at(6, 7)); // 23:00 in Budapest is 22:00 UTC: waits for 08:00 there
    expect(nextNag(b, at(12, 14) + H, at(12, 16), 0)).toBe(at(13, 15)); // a week on: daily
    expect(nagWords(b, b + 5 * H).body).toMatch(/5 hours ago\. Tap, then Reconnect\. Within 7 days and the gap fills back in/);
    expect(nagWords(b, b + 5 * 24 * H).body).toMatch(/5 days ago\. Tap, then Reconnect\. 2 days left/);
    expect(nagWords(b, b + 9 * 24 * H).body).toMatch(/can't be pulled back any more/);
  });

  it("a reconnect after days broken reaches back over the gap — heart rate up to 7 days, nights, resting HR — not just 2 days", async () => {
    const t = T0 - 3600_000, opts = { hr: [hrPoint(t, 60)] as unknown[] };
    const g = google(opts);
    const { h, at } = setup(g);
    await connect(h);
    await h.alarm();
    const day = 86_400_000;
    at(T0 + 5 * day); // five days later, reconnected
    await connect(h);
    await h.alarm();
    const since = (type: string) => g.health().filter((c) => c.url.pathname.includes(`/${type}/`)).at(-1)!.url.searchParams.get("filter")!;
    expect(since("heart-rate")).toBe(`heart_rate.sample_time.physical_time >= "${new Date(t - 3600_000).toISOString().replace(".000", "")}"`);
    expect(since("sleep")).toMatch(/2026-10-0[56]/);
    expect(since("daily-resting-heart-rate")).toMatch(/"?2026-10-0[56]/);
  });

  it("one kind failing doesn't lose the others, and the error is shown", async () => {
    const g = google({ failType: "sleep", hr: [hrPoint(T0 - 60_000, 61)] });
    const { h, st } = setup(g);
    await connect(h);
    await h.alarm();
    expect(st.m.get("hr:2026-10-07")).toHaveLength(1);
    expect(st.m.get("rhr")).toEqual({ "2026-10-07": 54 });
    expect(await status(h)).toMatchObject({ lastSync: T0, error: "sleep 500" });
  });

  it("sync from the app pulls, but not twice within 20 seconds", async () => {
    const { h, g, at } = setup();
    await connect(h);
    await h.fetch(post("sync"));
    const n = g.health().length;
    expect(n).toBeGreaterThan(0);
    at(T0 + 15_000);
    await h.fetch(post("sync"));
    expect(g.health().length).toBe(n);
    at(T0 + 21_000);
    await h.fetch(post("sync"));
    expect(g.health().length).toBeGreaterThan(n);
  });

  it("steps (PLAN 66): a 5-minute roll-up from two weeks back, kept per UTC day, served by data", async () => {
    const at = Date.UTC(2026, 9, 6, 23, 57), per = new Map([[at, 40], [at + 60_000, 50], [at + 4 * 60_000, 30], [Date.UTC(2026, 9, 7, 8, 2), 100]]);
    const { h, st, g } = setup(google({ steps: per }));
    await connect(h); await h.alarm();
    const call = g.health().find((c) => c.url.pathname.endsWith("/steps/dataPoints:rollUp"))!;
    expect(call.json).toEqual({ range: { startTime: "2026-09-23T10:00:00Z", endTime: "2026-10-07T10:00:00Z" }, windowSize: "300s" });
    expect(st.m.get("steps:2026-10-06")).toEqual([[Date.UTC(2026, 9, 6, 23, 55), 5, 90]]);
    expect(st.m.get("steps:2026-10-07")).toEqual([[Date.UTC(2026, 9, 7, 0, 0), 5, 30], [Date.UTC(2026, 9, 7, 8, 0), 5, 100]]);
    const d = (await (await h.fetch(new Request(`https://band/data?from=${Date.UTC(2026, 9, 6, 23)}&to=${Date.UTC(2026, 9, 7, 1)}`))).json()) as { steps: unknown[] };
    expect(d.steps).toEqual([[Date.UTC(2026, 9, 6, 23, 55), 5, 90], [Date.UTC(2026, 9, 7, 0, 0), 5, 30]]);
    expect((await status(h)).error).toBeNull();
  });

  it("steps: Google refusing 5-minute windows → hourly ones, no error shown", async () => {
    const { h, st, g } = setup(google({ steps: new Map([[Date.UTC(2026, 9, 7, 8, 10), 100], [Date.UTC(2026, 9, 7, 8, 50), 200]]), stepWindows: ["3600s"] }));
    await connect(h); await h.alarm();
    expect(g.health().filter((c) => c.url.pathname.endsWith(":rollUp")).map((c) => c.json!.windowSize)).toEqual(["300s", "3600s"]);
    expect(st.m.get("steps:2026-10-07")).toEqual([[Date.UTC(2026, 9, 7, 8), 60, 300]]);
    expect((await status(h)).error).toBeNull();
  });

  it("steps: every page (the token goes back in the body), and later pulls look 12 hours back", async () => {
    const per = new Map(Array.from({ length: 5 }, (_, i) => [T0 - (i + 1) * 3600_000, 10 + i] as [number, number]));
    const { h, st, g, at } = setup(google({ steps: per, stepsPage: 2 }));
    await connect(h); await h.alarm();
    const rolls = () => g.health().filter((c) => c.url.pathname.endsWith(":rollUp"));
    expect(rolls().map((c) => c.json!.pageToken ?? null)).toEqual([null, "2", "4"]);
    expect((st.m.get("steps:2026-10-07") as unknown[]).length).toBe(5);
    at(T0 + PULL_EVERY_MS); await h.alarm();
    expect((rolls().at(-1)!.json!.range as { startTime: string }).startTime).toBe("2026-10-06T22:15:00Z");
  });

  it("item 10 (14 Nov): the lock-screen widget — its key's hash, the app's snapshot, what it shows now; a wrong key is refused", async () => {
    const { h, at } = setup();
    const get = async (hash: string) => (await h.fetch(post("widget-get", { hash }))).json() as Promise<{ lines?: string[]; error?: string; ageMin?: number | null }>;
    await h.fetch(post("widget-key", { hash: "a".repeat(64) }));
    expect((await get("b".repeat(64))).error).toMatch(/wrong key/);
    expect((await get("a".repeat(64))).lines).toEqual(["HealthOS", "open the app once to fill this in"]);
    const day = new Date(T0).toISOString().slice(0, 10);
    expect((await h.fetch(post("widget-snap", { at: 1 }))).status).toBe(400);
    await h.fetch(post("widget-snap", { at: T0, day, tz: 0, readiness: { score: 81, word: "good" }, sleep: 84, stack: { taken: 2, total: 5 }, doses: [{ at: T0 - 3600_000, mg: 100 }], halfLifeMin: 300, bed: T0 + 12 * 3600_000, next: "Pull" }));
    at(T0 + 30 * 60_000);
    const r = await get("a".repeat(64));
    expect(r.ageMin).toBe(30);
    expect(r.lines![0]).toBe("Ready 81 · Sleep 84 · Stack 2/5");
    expect(r.lines![1]).toMatch(/^☕ \d+ mg · \d+ at 22:00$/);
    expect(r.lines![2]).toBe("Next: Pull");
  });

  it("PLAN 218: each pull keeps the 5-minute windows (steps a minute, heart rate); the first goes over the 120 days held", async () => {
    // a walk 08:00–08:15 at 115 steps a minute and 110 bpm (a reading every 15 s)
    const w0 = Date.UTC(2026, 9, 7, 8), hr = Array.from({ length: 60 }, (_, i) => hrPoint(w0 + i * 15_000, 110));
    const per = new Map(Array.from({ length: 15 }, (_, i) => [w0 + i * 60_000, 115] as [number, number]));
    const { h, st, at } = setup(google({ hr, steps: per }));
    // a day from September already held (minutes and steps): the backfill works it out once
    const old = Date.UTC(2026, 8, 20, 9);
    st.m.set("hr:2026-09-20", Array.from({ length: 10 }, (_, i) => [old + i * 60_000, 100 + i, 99, 101]));
    st.m.set("steps:2026-09-20", [[old, 5, 500], [old + 5 * 60_000, 5, 100]]);
    await connect(h); await h.alarm();
    expect(st.m.get("cad:2026-10-07")).toEqual([[w0, 115, 110], [w0 + 5 * 60_000, 115, 110], [w0 + 10 * 60_000, 115, 110]]);
    expect(st.m.get("cad:2026-09-20")).toEqual([[old, 100, 102]]);
    expect(st.m.get("cad:v")).toBe(1);
    // later pulls touch only the days pulled: September's is left as it is
    st.m.set("cad:2026-09-20", [[old, 1, 1]]);
    at(T0 + PULL_EVERY_MS); await h.alarm();
    expect(st.m.get("cad:2026-09-20")).toEqual([[old, 1, 1]]);
    expect(st.m.get("cad:2026-10-07")).toHaveLength(3);
    expect((await status(h)).error).toBeNull();
  });

  it("PLAN 218: cardio serves the windows from `from` and each asked span's recovery, in order; disconnect clears them", async () => {
    const { h, st } = setup();
    await connect(h); await h.alarm();
    const s = Date.UTC(2026, 9, 6, 17), mins: number[][] = [];
    // 20 minutes at 150, then 150 → 128 → 120 → 112
    for (let i = 0; i < 20; i++) mins.push([s + i * 60_000, 150, 148, 152]);
    [128, 120, 112, 108, 106].forEach((v, i) => mins.push([s + (20 + i) * 60_000, v, v - 1, v + 1]));
    st.m.set("hr:2026-10-06", mins);
    st.m.set("cad:2026-10-05", [[Date.UTC(2026, 9, 5, 9), 112, 104]]);
    st.m.set("cad:2026-10-06", [[Date.UTC(2026, 9, 6, 9), 114, 105]]);
    const r = (await (await h.fetch(new Request(`https://band/cardio?from=${Date.UTC(2026, 9, 6)}&spans=${s}-${s + 20 * 60_000},x-1,${s - 86_400_000}-${s - 86_400_000 + 600_000}`))).json()) as { pairs: unknown[]; rec: unknown[] };
    expect(r.pairs).toEqual([[Date.UTC(2026, 9, 6, 9), 114, 105]]);
    expect(r.rec).toEqual([{ at: s + 19 * 60_000, peak: 150, then: 120, drop: 30 }, null]);
    await h.fetch(post("disconnect"));
    expect([...st.m.keys()].filter((k) => k.startsWith("cad:"))).toEqual([]);
  });

  it("opening the app restarts the 15-minute pulls if their chain broke (PLAN 69)", async () => {
    const { h, st, at } = setup();
    await connect(h); await h.alarm();
    await st.deleteAlarm(); // the chain broke (an alarm that gave up)
    at(T0 + 3 * 3600_000);
    await h.fetch(post("sync"));
    expect(st.alarm()).toBe(T0 + 3 * 3600_000 + PULL_EVERY_MS);
  });

  it("calories burned (PLAN 83): a daily roll-up, 14 days on the first pull, kept by day and served by data", async () => {
    const { h, st, g } = setup();
    await connect(h); await h.alarm();
    const call = g.health().find((c) => c.url.pathname.endsWith("/total-calories/dataPoints:dailyRollUp"))!;
    expect(call.json).toEqual({ range: { start: { date: { year: 2026, month: 9, day: 25 } }, end: { date: { year: 2026, month: 10, day: 9 } } }, windowSizeDays: 1 });
    expect((st.m.get("kcal") as Record<string, number>)["2026-10-07"]).toBe(2307);
    const d = (await (await h.fetch(new Request(`https://band/data?from=${T0 - 86_400_000}&to=${T0}`))).json()) as { kcal: Record<string, number> };
    expect(d.kcal["2026-10-06"]).toBe(2306);
    expect((await status(h)).error).toBeNull();
  });

  it("data returns the minutes in range across days, and the nights of the last 40 days whatever the range", async () => {
    const { h, st } = setup();
    const a = Date.UTC(2026, 9, 6, 23, 58), b = Date.UTC(2026, 9, 7, 0, 1);
    st.m.set("hr:2026-10-06", [[a, 60, 60, 60], [a - 3 * 3600_000, 70, 70, 70]].sort((x, y) => x[0] - y[0]));
    st.m.set("hr:2026-10-07", [[b, 61, 61, 61]]);
    // 36 days before now (T0, 7 Oct): sent — the sleep score's usual and readiness need 4 weeks of nights on Today;
    // 48 days before: not, unless asked for
    st.m.set("sleep", [{ id: "aug", start: Date.UTC(2026, 7, 20), end: Date.UTC(2026, 7, 20, 7) }, { id: "sep1", start: Date.UTC(2026, 8, 1), end: Date.UTC(2026, 8, 1, 7) }, { id: "n1", start: Date.UTC(2026, 9, 6, 21), end: Date.UTC(2026, 9, 7, 5) }]);
    const d = (await (await h.fetch(new Request(`https://band/data?from=${a - 60_000}&to=${b + 60_000}`))).json()) as { hr: unknown[]; sleep: { id: string }[] };
    expect(d.hr).toEqual([[a, 60, 60, 60], [b, 61, 61, 61]]);
    expect(d.sleep.map((s) => s.id)).toEqual(["sep1", "n1"]);
    const older = (await (await h.fetch(new Request(`https://band/data?from=${Date.UTC(2026, 7, 15)}&to=${Date.UTC(2026, 7, 25)}`))).json()) as { sleep: { id: string }[] };
    expect(older.sleep.map((s) => s.id)).toEqual(["aug"]); // asked for: there, and nothing after the range
  });

  it("the night check's three: 40 days back the first time each is pulled (a band connected before), a week after; served with the data", async () => {
    const { h, st, g, at } = setup();
    await connect(h);
    st.m.set("rhr", { "2026-10-01": 55 }); st.m.set("sync", { lastOk: T0 - 3600_000 }); // already pulling before these came in
    await h.alarm();
    const since = (type: string) => g.health().filter((c) => c.url.pathname.includes(`/${type}/`)).map((c) => c.url.searchParams.get("filter")!.match(/"([^"]+)"/)![1]);
    expect(since("daily-sleep-temperature-derivations")).toEqual(["2026-08-28"]);
    expect(since("daily-resting-heart-rate")).toEqual(["2026-09-30"]); // not the first pull: a week, as before
    expect(st.m.get("skin")).toEqual({ "2026-10-07": 34.1 });
    expect(st.m.get("breath")).toEqual({ "2026-10-07": 14.6 });
    expect(st.m.get("spo2")).toEqual({ "2026-10-07": 96.2 });
    // VO2 max: 90 days back the first time (a slow trend); a 0 is junk, not a value
    expect(since("daily-vo2-max")).toEqual(["2026-07-09"]);
    // PLAN 206: the sample kinds too — a day without Fitbit's daily value takes a run's, then any other (an estimate marked)
    expect(g.health().some((c) => c.url.pathname.includes("/vo2-max/") && /vo2_max\.sample_time\.physical_time >= /.test(c.url.searchParams.get("filter")!))).toBe(true);
    expect(st.m.get("vo2")).toEqual({ "2026-10-05": { v: 45.1, est: true }, "2026-10-06": { v: 46 }, "2026-10-07": { v: 44.2, level: "GOOD", est: true } });
    at(T0 + PULL_EVERY_MS); await h.alarm();
    expect(since("daily-oxygen-saturation")).toEqual(["2026-08-28", "2026-09-30"]);
    const d = (await (await h.fetch(new Request("https://band/data"))).json()) as Record<string, unknown>;
    expect(d).toMatchObject({ skin: { "2026-10-07": 34.1 }, breath: { "2026-10-07": 14.6 }, spo2: { "2026-10-07": 96.2 }, vo2: { "2026-10-07": { v: 44.2 } } });
  });

  it("the VO2 max pull is kept for the card (PLAN 198): how many came; a sample when none had a number; Google's error", async () => {
    const { h, st } = setup();
    await connect(h); await h.alarm();
    expect(st.m.get("vo2:pull")).toEqual({ at: T0, days: 90, points: 2, samples: 2, runs: 1, sample: undefined });
    expect((await status(h)).vo2Pull).toMatchObject({ points: 2, days: 90 });
    // a shape the reader doesn't know: the first point is kept to show
    const g2 = google();
    const f2 = (async (u: RequestInfo | URL, i?: RequestInit) => (String(u).includes("/daily-vo2-max/") ? Response.json({ dataPoints: [{ dailyVo2Max: { date: { year: 2026, month: 10, day: 7 }, vo2MaxRange: "42-46" } }] }) : g2.f(u, i))) as typeof fetch;
    const s2 = fakeStorage(), h2 = new BandHub({ storage: s2 }, env, { fetch: f2, now: () => T0 });
    await connect(h2); await h2.alarm();
    expect(s2.m.get("vo2:pull")).toMatchObject({ points: 1, sample: '{"dailyVo2Max":{"date":{"year":2026,"month":10,"day":7},"vo2MaxRange":"42-46"}}' });
    const s3 = setup(google({ failType: "daily-vo2-max" }));
    await connect(s3.h); await s3.h.alarm();
    expect(s3.st.m.get("vo2:pull")).toMatchObject({ points: 0, error: "daily-vo2-max 500" });
    // a sample kind turned down: said, and the daily value still kept
    const s4 = setup(google({ failType: "vo2-max" }));
    await connect(s4.h); await s4.h.alarm();
    expect(s4.st.m.get("vo2:pull")).toMatchObject({ points: 2, runs: 1, moreErr: "vo2-max: vo2-max 500" });
    expect(s4.st.m.get("vo2")).toMatchObject({ "2026-10-07": { v: 44.2 } });
  });

  it("one of the night check's kinds failing is said, but the pull still counts and the others are kept", async () => {
    const { h, st } = setup(google({ failType: "daily-respiratory-rate" }));
    await connect(h);
    await h.alarm();
    expect(await status(h)).toMatchObject({ lastSync: T0, error: "daily-respiratory-rate 500" });
    expect(st.m.get("skin")).toEqual({ "2026-10-07": 34.1 });
    expect(st.m.has("breath")).toBe(false);
  });

  it("disconnect tells Google to forget it and deletes everything", async () => {
    const t = T0 - 60_000;
    const { h, st, g } = setup(google({ hr: [hrPoint(t, 60)] }));
    await connect(h);
    await h.alarm();
    await h.fetch(post("disconnect"));
    expect(g.calls.some((c) => c.url.pathname === "/revoke" && c.url.searchParams.get("token") === "rt")).toBe(true);
    expect([...st.m.keys()]).toEqual([]);
    expect(st.alarm()).toBeNull();
    expect((await status(h)).connected).toBe(false);
  });
});

describe("/api/band routes", () => {
  /** A fake Supabase (one user, token "good") and a fake namespace of BandHubs. */
  function world() {
    const g = google();
    const hubs = new Map<string, BandHub>();
    const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (new URL(req.url).pathname === "/auth/v1/user") return req.headers.get("authorization") === "Bearer good" ? Response.json({ id: "u1" }) : new Response("no", { status: 401 });
      return g.f(input, init);
    }) as typeof fetch;
    const BAND = {
      idFromName: (n: string) => n,
      get: (id: unknown) => { const k = String(id); if (!hubs.has(k)) hubs.set(k, new BandHub({ storage: fakeStorage() }, env, { fetch: g.f })); return hubs.get(k)!; },
    };
    const e = { ...env, BAND, ASSETS: { fetch: async () => new Response("") } };
    return { e, f, hubs, g };
  }
  const req = (path: string, method = "GET", token = "good") => new Request(`https://healthos.example${path}`, { method, headers: { authorization: `Bearer ${token}` } });

  it("start: signed in only; the link goes to Google with a state naming you and our callback", async () => {
    const { e, f } = world();
    expect((await handleBand(req("/api/band/start", "POST", "bad"), e, f)).status).toBe(401);
    const { url } = (await (await handleBand(req("/api/band/start", "POST"), e, f)).json()) as { url: string };
    const u = new URL(url);
    expect(u.searchParams.get("redirect_uri")).toBe("https://healthos.example/api/google/callback");
    expect(await readState(u.searchParams.get("state")!, "csecret")).toBe("u1");
  });

  it("callback: a good state + code connects that account and goes back to Settings", async () => {
    const { e, f, hubs } = world();
    const { url } = (await (await handleBand(req("/api/band/start", "POST"), e, f)).json()) as { url: string };
    const state = new URL(url).searchParams.get("state")!;
    const r = await handleBand(new Request(`https://healthos.example/api/google/callback?code=good-code&state=${encodeURIComponent(state)}`), e, f);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("https://healthos.example/#settings/band-ok");
    expect(await status(hubs.get("u1")!)).toMatchObject({ connected: true });
  });

  it("callback: a forged state, a 'no' on Google's page, or a bad code goes back saying it failed", async () => {
    const { e, f, hubs } = world();
    const forged = await handleBand(new Request("https://healthos.example/api/google/callback?code=good-code&state=u1.1.abc"), e, f);
    expect(forged.headers.get("location")).toMatch(/#settings\/band-failed\?why=/);
    expect(hubs.size).toBe(0);
    const { url } = (await (await handleBand(req("/api/band/start", "POST"), e, f)).json()) as { url: string };
    const state = encodeURIComponent(new URL(url).searchParams.get("state")!);
    const no = await handleBand(new Request(`https://healthos.example/api/google/callback?error=access_denied&state=${state}`), e, f);
    expect(decodeURIComponent(no.headers.get("location")!)).toContain("you said no");
    const bad = await handleBand(new Request(`https://healthos.example/api/google/callback?code=nope&state=${state}`), e, f);
    expect(bad.headers.get("location")).toMatch(/band-failed/);
    expect(await status(hubs.get("u1")!)).toMatchObject({ connected: false });
  });

  it("wake (PLAN 56): Tempo's key only; nothing until a connected band has synced; then the owner's morning", async () => {
    const { e, f } = world();
    const k = { ...e, TEMPO_KEY: "tk" as string | undefined, BAND_OWNER: undefined as string | undefined };
    const wake = (env2: typeof k, token = "tk") => handleBand(req("/api/band/wake?day=2026-10-07&tz=120", "GET", token), env2, f);
    // No key set on the server, or the wrong one: refused — even for a signed-in person's token.
    expect((await wake({ ...k, TEMPO_KEY: undefined })).status).toBe(401);
    expect((await wake(k, "good")).status).toBe(401);
    expect((await wake(k, "tk-")).status).toBe(401);
    // Right key, no band yet: no wake time, not an error.
    expect(await (await wake(k)).json()).toEqual({ wokeAt: null });
    // u1 connects and syncs: the fake Google's night ends 05:10Z = 07:10 in Budapest.
    const { url } = (await (await handleBand(req("/api/band/start", "POST"), e, f)).json()) as { url: string };
    const state = encodeURIComponent(new URL(url).searchParams.get("state")!);
    await handleBand(new Request(`https://healthos.example/api/google/callback?code=good-code&state=${state}`), e, f);
    await handleBand(req("/api/band/sync", "POST"), e, f);
    expect(await (await wake(k)).json()).toEqual({ wokeAt: "2026-10-07T05:10:00.000Z", asleepMin: 412 });
    // BAND_OWNER points elsewhere: that account's band, which has nothing.
    expect(await (await wake({ ...k, BAND_OWNER: "someone-else" })).json()).toEqual({ wokeAt: null });
  });

  it("your hub learns whose it is and your clock (for the reconnect alarm)", async () => {
    const { e, f, hubs } = world();
    await handleBand(new Request("https://healthos.example/api/band/status", { headers: { authorization: "Bearer good", "x-tz": "-60" } }), e, f);
    const m = (hubs.get("u1")!.storage as ReturnType<typeof fakeStorage>).m;
    expect([m.get("user"), m.get("tz")]).toEqual(["u1", -60]);
    await handleBand(new Request("https://healthos.example/api/band/status", { headers: { authorization: "Bearer good", "x-tz": "junk" } }), e, f);
    expect(m.get("tz")).toBe(-60);
  });

  it("status/data/sync/disconnect go to your own hub; unknown paths 404; no secrets → 503", async () => {
    const { e, f, hubs } = world();
    expect((await (await handleBand(req("/api/band/status"), e, f)).json())).toMatchObject({ connected: false });
    expect(hubs.has("u1")).toBe(true);
    expect((await handleBand(req("/api/band/data?from=1&to=2"), e, f)).status).toBe(200);
    expect((await handleBand(req("/api/band/nope"), e, f)).status).toBe(404);
    expect((await handleBand(req("/api/band/status", "GET", "bad"), e, f)).status).toBe(401);
    expect((await handleBand(req("/api/band/status"), { ...e, GOOGLE_CLIENT_SECRET: undefined }, f)).status).toBe(503);
  });
});

describe("how fine the heart rate is", () => {
  it("the typical gap between readings — every 5 s, every 15 min — ignoring band-off gaps", async () => {
    const { typicalGap } = await import("./band");
    const t0 = 1_800_000_000_000;
    expect(typicalGap(Array.from({ length: 100 }, (_, i) => t0 + i * 5000))).toBe(5);
    const every15 = Array.from({ length: 40 }, (_, i) => t0 + i * 900_000);
    expect(typicalGap(every15)).toBe(900);
    expect(typicalGap([...Array.from({ length: 30 }, (_, i) => t0 + i * 5000), t0 + 8 * 3600_000])).toBe(5); // a night off the wrist
    expect(typicalGap([t0, t0 + 5000])).toBeNull();
  });
  it("status reports it after a pull", async () => {
    const t = T0 - 3600_000;
    const { h } = setup(google({ hr: Array.from({ length: 60 }, (_, i) => hrPoint(t + i * 10_000, 70)) }));
    await connect(h);
    await h.alarm();
    expect((await status(h)).gapSec).toBe(10);
  });
});

describe("/api/health — Apple Health in (PLAN 184)", () => {
  function world() {
    const hubs = new Map<string, BandHub>();
    const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (new URL(req.url).pathname === "/auth/v1/user") return req.headers.get("authorization") === "Bearer good" ? Response.json({ id: "u1" }) : new Response("no", { status: 401 });
      return new Response("no", { status: 404 });
    }) as typeof fetch;
    const BAND = { idFromName: (n: string) => n, get: (id: unknown) => { const k = String(id); if (!hubs.has(k)) hubs.set(k, new BandHub({ storage: fakeStorage() }, env, { now: () => NOW })); return hubs.get(k)!; } };
    return { e: { BAND, ASSETS: { fetch: async () => new Response("") } }, f, hubs };
  }
  const NOW = Date.UTC(2026, 9, 29, 7, 0);
  const call = (path: string, method: string, auth: string, body?: unknown) => new Request(`https://healthos.example${path}`, { method, headers: { authorization: `Bearer ${auth}`, "content-type": "application/json" }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const POST = { weight: "82,4", weightUnit: "kg", weightAt: "2026-10-29T06:31:00Z", fat: 0.186, fatAt: "2026-10-29T06:31:00Z", walk: 4.9, walkUnit: "km/hr", walkAt: "2026-10-28T19:00:00Z" };

  it("a key for you (signed in only); the Shortcut posts with it; the app pulls what came, in kg / % / km/h", async () => {
    const { e, f, hubs } = world();
    expect((await handleHealth(call("/api/health/key", "POST", "bad"), e as never, f)).status).toBe(401);
    const { key, url } = (await (await handleHealth(call("/api/health/key", "POST", "good"), e as never, f)).json()) as { key: string; url: string };
    expect(key).toMatch(/^u1\.[0-9a-f]{48}$/);
    expect(url).toBe("https://healthos.example/api/health/in");
    expect(JSON.stringify([...(hubs.get("u1")!.storage as ReturnType<typeof fakeStorage>).m.values()])).not.toContain(key.split(".")[1]); // only its hash
    const r = await handleHealth(call("/api/health/in", "POST", key, POST), e as never, f);
    expect(await r.json()).toEqual({ ok: true, got: ["weight", "fat", "walk"] });
    const d = (await (await handleHealth(call("/api/health/data", "GET", "good"), e as never, f)).json()) as { samples: unknown[]; last: { at: number }; key: boolean };
    expect(d.samples).toEqual([{ type: "walk", at: Date.parse("2026-10-28T19:00:00Z"), value: 4.9 }, { type: "weight", at: Date.parse("2026-10-29T06:31:00Z"), value: 82.4 }, { type: "fat", at: Date.parse("2026-10-29T06:31:00Z"), value: 18.6 }]);
    expect([d.last.at, d.key]).toEqual([NOW, true]);
  });
  it("Siri (PLAN 262): what's said with the same key waits until the app takes it, once; JSON, Form or plain text", async () => {
    const { e, f } = world();
    const { key } = (await (await handleHealth(call("/api/health/key", "POST", "good"), e as never, f)).json()) as { key: string };
    expect(await (await handleHealth(call("/api/health/say", "POST", key, { text: "  had 2 eggs,\n tired " }), e as never, f)).json()).toEqual({ ok: true, reply: "Logged 2 eggs, 140 kcal; and energy 3." });
    const form = new Request("https://healthos.example/api/health/say", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/x-www-form-urlencoded" }, body: "text=slept+badly" });
    expect((await handleHealth(form, e as never, f)).status).toBe(200);
    const plain = new Request("https://healthos.example/api/health/say", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "text/plain" }, body: "weighed 81.9" });
    expect((await handleHealth(plain, e as never, f)).status).toBe(200);
    const took = (await (await handleHealth(call("/api/health/said", "POST", "good"), e as never, f)).json()) as { said: { id: string; at: number; text: string }[] };
    expect(took.said.map((x) => [x.text, x.at])).toEqual([["had 2 eggs, tired", NOW], ["slept badly", NOW], ["weighed 81.9", NOW]]);
    expect(new Set(took.said.map((x) => x.id)).size).toBe(3);
    expect(((await (await handleHealth(call("/api/health/said", "POST", "good"), e as never, f)).json()) as { said: unknown[] }).said).toEqual([]); // once
  });
  it("Siri works it out when it's said: a food it doesn't know goes to the AI, Siri says the calories, the app gets what was found", async () => {
    const { e, f: base } = world();
    const gem: string[] = [];
    const burger = { kind: "food", name: "Burger (Ler)", amount: "1 burger", per100: { kcal: 250, p: 13, c: 22, f: 12 }, unit: { name: "burger", g: 300 }, count: 1, confidence: "medium", note: "a typical smash burger" };
    const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (new URL(req.url).hostname === "generativelanguage.googleapis.com") {
        gem.push(JSON.stringify(await req.json()));
        return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify({ items: [burger], dropped: [] }) }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 800, candidatesTokenCount: 200 } });
      }
      return base(input, init);
    }) as typeof fetch;
    const ge = { ...e, GEMINI_FREE_KEY: "free-key" };
    // a wrong key spends nothing
    expect((await handleHealth(call("/api/health/say", "POST", `u1.${"0".repeat(48)}`, { text: "I ate a burger from Ler" }), ge as never, f)).status).toBe(401);
    expect(gem).toEqual([]);
    const { key } = (await (await handleHealth(call("/api/health/key", "POST", "good"), ge as never, f)).json()) as { key: string };
    // the app leaves its own foods: "protein breakfast" is read with them, no lookup
    const own = { id: "custom:pb", name: "Protein breakfast", per100: { kcal: 180, p: 20, c: 10, f: 6 }, source: "custom", units: [{ name: "plate", g: 350 }], servingG: 350 };
    expect((await handleHealth(call("/api/health/sayctx", "POST", "bad", { ctx: { foods: [], drinks: [], supps: [] } }), ge as never, f)).status).toBe(401);
    expect((await handleHealth(call("/api/health/sayctx", "POST", "good", { foods: [] }), ge as never, f)).status).toBe(400);
    expect((await handleHealth(call("/api/health/sayctx", "POST", "good", { ctx: { foods: [own], drinks: [], supps: [] }, tz: "Europe/Budapest" }), ge as never, f)).status).toBe(200);
    expect(await (await handleHealth(call("/api/health/say", "POST", key, { text: "had protein breakfast" }), ge as never, f)).json()).toEqual({ ok: true, reply: "Logged 1 plate Protein breakfast, 630 kcal." });
    expect(gem).toEqual([]);
    expect(await (await handleHealth(call("/api/health/say", "POST", key, { text: "I ate a burger from Ler" }), ge as never, f)).json()).toEqual({ ok: true, reply: "Logged a burger from Ler, about 750 kcal." });
    expect(gem).toHaveLength(1);
    expect(gem[0]).toContain("a burger from Ler");
    const took = (await (await handleHealth(call("/api/health/said", "POST", "good"), ge as never, f)).json()) as { said: { text: string; texts?: string[]; found?: { piece: string; via: string; lines: { food: { name: string; per100: { kcal: number } }; count: number }[] }[] }[] };
    expect(took.said.map((x) => x.texts)).toEqual([["had protein breakfast"], ["I ate a burger from Ler"]]);
    expect(took.said[0].found).toBeUndefined();
    const fd = took.said[1].found!;
    expect(fd.map((x) => [x.piece, x.via])).toEqual([["a burger from Ler", "ai"]]);
    expect([fd[0].lines[0].food.name, fd[0].lines[0].food.per100.kcal, fd[0].lines[0].count]).toEqual(["Burger (Ler)", 250, 1]);
    // the call is in the server's ledger
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" }).format(Date.now());
    const led = (await (await e.BAND.get("_ai").fetch(new Request(`https://band/ai-ledger?day=${day}`))).json()) as { users: Record<string, { calls: number }> };
    expect(led.users.u1.calls).toBe(1);
  });
  it("Siri with no AI and no database: the text waits for the app, and Siri says so", async () => {
    const { e, f } = world();
    const { key } = (await (await handleHealth(call("/api/health/key", "POST", "good"), e as never, f)).json()) as { key: string };
    expect(await (await handleHealth(call("/api/health/say", "POST", key, { text: "ate a burger from Ler, mood 7" }), e as never, f)).json()).toEqual({ ok: true, reply: "Logged mood 7. I'll work out a burger from Ler when HealthOS opens." });
  });
  it("Siri controls: wrong key, someone else's account, nothing said, too long, not signed in to take it", async () => {
    const { e, f } = world();
    const { key } = (await (await handleHealth(call("/api/health/key", "POST", "good"), e as never, f)).json()) as { key: string };
    for (const k of [`u1.${"0".repeat(48)}`, "u1", "", `u2.${key.split(".")[1]}`]) expect((await handleHealth(call("/api/health/say", "POST", k, { text: "hi" }), e as never, f)).status).toBe(401);
    expect((await handleHealth(call("/api/health/say", "POST", key, { text: "   " }), e as never, f)).status).toBe(400);
    expect((await handleHealth(call("/api/health/say", "POST", key, { text: "x".repeat(5000) }), e as never, f)).status).toBe(413);
    expect((await handleHealth(call("/api/health/say", "GET", key), e as never, f)).status).toBe(405);
    expect((await handleHealth(call("/api/health/said", "POST", "bad"), e as never, f)).status).toBe(401);
    expect((await handleHealth(call("/api/health/said", "GET", "good"), e as never, f)).status).toBe(405);
    expect(((await (await handleHealth(call("/api/health/said", "POST", "good"), e as never, f)).json()) as { said: unknown[] }).said).toEqual([]);
  });
  it("controls: a wrong key, no key, a key from before a new one, someone else's account → nothing kept", async () => {
    const { e, f } = world();
    const { key: old } = (await (await handleHealth(call("/api/health/key", "POST", "good"), e as never, f)).json()) as { key: string };
    const { key } = (await (await handleHealth(call("/api/health/key", "POST", "good"), e as never, f)).json()) as { key: string };
    for (const k of [old, `u1.${"0".repeat(48)}`, "u1", "", `u2.${key.split(".")[1]}`]) expect((await handleHealth(call("/api/health/in", "POST", k, POST), e as never, f)).status).toBe(401);
    const d = (await (await handleHealth(call("/api/health/data", "GET", "good"), e as never, f)).json()) as { samples: unknown[] };
    expect(d.samples).toEqual([]);
    expect((await handleHealth(call("/api/health/in", "POST", key, "not json"), e as never, f)).status).toBe(400);
    expect((await handleHealth(call("/api/health/in", "POST", key, "x".repeat(9000)), e as never, f)).status).toBe(413);
    expect((await handleHealth(call("/api/health/in", "GET", key), e as never, f)).status).toBe(405);
  });
  it("a Request Body left on Form works too (owner: \"now it says 400 bad request\"); an empty one says what's wrong", async () => {
    const { e, f } = world();
    const { key } = (await (await handleHealth(call("/api/health/key", "POST", "good"), e as never, f)).json()) as { key: string };
    const form = new URLSearchParams(POST as Record<string, string | number> as Record<string, string>).toString();
    const r1 = await handleHealth(new Request("https://healthos.example/api/health/in", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/x-www-form-urlencoded" }, body: form }), e as never, f);
    expect(await r1.json()).toEqual({ ok: true, got: ["weight", "fat", "walk"] });
    const fd = new FormData(); for (const [k, v] of Object.entries(POST)) fd.append(k, String(v));
    const r2 = await handleHealth(new Request("https://healthos.example/api/health/in", { method: "POST", headers: { authorization: `Bearer ${key}` }, body: fd }), e as never, f);
    expect(((await r2.json()) as { ok?: boolean }).ok).toBe(true);
    const r3 = await handleHealth(new Request("https://healthos.example/api/health/in", { method: "POST", headers: { authorization: `Bearer ${key}` }, body: "" }), e as never, f);
    expect(r3.status).toBe(400);
    expect(((await r3.json()) as { error: string }).error).toMatch(/^nothing readable came \(.*0 bytes\) — Get Contents of URL → Request Body should be JSON/);
    // what came is kept for Settings to show; a good post after clears it
    const d = (await (await handleHealth(call("/api/health/data", "GET", "good"), e as never, f)).json()) as { fail: { error: string } | null };
    expect(d.fail?.error).toMatch(/^nothing readable came/);
    await handleHealth(call("/api/health/in", "POST", key, POST), e as never, f);
    expect(((await (await handleHealth(call("/api/health/data", "GET", "good"), e as never, f)).json()) as { fail: unknown }).fail).toBeNull();
    // readable but nothing usable (a field named wrong): says which fields came
    const r4 = (await (await handleHealth(call("/api/health/in", "POST", key, { Weight: "82" }), e as never, f)).json()) as { ok: boolean; error: string };
    expect([r4.ok, r4.error]).toEqual([false, 'came, but nothing usable — fields: Weight; values: {"Weight":"82"}']);
  });
  it("the Shortcut running twice a day keeps one of each", async () => {
    const { e, f } = world();
    const { key } = (await (await handleHealth(call("/api/health/key", "POST", "good"), e as never, f)).json()) as { key: string };
    await handleHealth(call("/api/health/in", "POST", key, POST), e as never, f);
    await handleHealth(call("/api/health/in", "POST", key, POST), e as never, f);
    const d = (await (await handleHealth(call("/api/health/data", "GET", "good"), e as never, f)).json()) as { samples: unknown[] };
    expect(d.samples).toHaveLength(3);
  });
});

describe("/api/places — Overland in (PLAN 212)", () => {
  function world() {
    const hubs = new Map<string, BandHub>();
    const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (new URL(req.url).pathname === "/auth/v1/user") return req.headers.get("authorization") === "Bearer good" ? Response.json({ id: "u1" }) : new Response("no", { status: 401 });
      return new Response("no", { status: 404 });
    }) as typeof fetch;
    let now = Date.UTC(2026, 10, 3, 12, 0);
    const BAND = { idFromName: (n: string) => n, get: (id: unknown) => { const k = String(id); if (!hubs.has(k)) hubs.set(k, new BandHub({ storage: fakeStorage() }, env, { now: () => now })); return hubs.get(k)!; } };
    return { e: { BAND, ASSETS: { fetch: async () => new Response("") } }, f, hubs, later: (ms: number) => { now += ms; } };
  }
  const call = (path: string, method: string, auth: string, body?: unknown, tz?: string) => new Request(`https://healthos.example${path}`, { method, headers: { authorization: `Bearer ${auth}`, "content-type": "application/json", ...(tz ? { "x-tz": tz } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const pt = (t: string, lat: number, lng: number, motion: string[] = ["stationary"]) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] }, properties: { timestamp: t, horizontal_accuracy: 10, motion } });
  /** 2 Nov in Budapest (UTC+1): home till 08:30, a walk north, work till 17:00, back. A point every 2 minutes. */
  const DAY = (() => {
    const out = [], t0 = Date.parse("2026-11-02T00:00:00+01:00");
    for (let m = 0; m < 1440; m += 2) {
      const at = new Date(t0 + m * 60_000).toISOString();
      if (m < 510 || m >= 1050) out.push(pt(at, 47.4979, 19.0402));
      else if (m < 540) out.push(pt(at, 47.4979 + 0.027 * ((m - 510) / 30), 19.0402, ["walking"]));
      else if (m < 1020) out.push(pt(at, 47.5249, 19.0402));
      else out.push(pt(at, 47.5249 - 0.027 * ((m - 1020) / 30), 19.0402, ["walking"]));
    }
    return out;
  })();

  it("a key and Overland's setup link (signed in only); Overland posts with it; the app pulls the day's places in its time zone", async () => {
    const { e, f, hubs } = world();
    expect((await handlePlaces(call("/api/places/key", "POST", "bad"), e as never, f)).status).toBe(401);
    const k = (await (await handlePlaces(call("/api/places/key", "POST", "good"), e as never, f)).json()) as { key: string; url: string; setup: string };
    expect(k.key).toMatch(/^u1\.[0-9a-f]{48}$/);
    expect(k.setup).toBe(`overland://setup?url=${encodeURIComponent("https://healthos.example/api/places/in")}&token=${encodeURIComponent(k.key)}&device_id=healthos`);
    expect(JSON.stringify([...(hubs.get("u1")!.storage as ReturnType<typeof fakeStorage>).m.values()])).not.toContain(k.key.split(".")[1]); // only its hash
    // Overland posts in batches; the answer it waits for is { result: "ok" }
    for (let i = 0; i < DAY.length; i += 200) expect(await (await handlePlaces(call("/api/places/in", "POST", k.key, { locations: DAY.slice(i, i + 200) }), e as never, f)).json()).toEqual({ result: "ok" });
    const d = (await (await handlePlaces(call("/api/places/data", "GET", "good", undefined, "-60"), e as never, f)).json()) as { key: boolean; points: number; places: { days: Record<string, { places: number; km: number; awayH: number }>; top: { home: boolean }[] } };
    expect(d.key).toBe(true);
    expect(d.points).toBeGreaterThan(355); expect(d.points).toBeLessThan(362); // every other point of a 2-minute feed (3 minutes apart at least): 360
    expect(d.places.days["2026-11-02"]).toMatchObject({ places: 1 });
    expect(d.places.days["2026-11-02"].km).toBeGreaterThan(5.5);
    expect(d.places.days["2026-11-02"].awayH).toBeGreaterThan(8.5);
    expect(d.places.top[0].home).toBe(true);
  });
  it("controls: no key, a wrong key, someone else's account, not Overland's post — nothing kept", async () => {
    const { e, f, hubs } = world();
    const { key } = (await (await handlePlaces(call("/api/places/key", "POST", "good"), e as never, f)).json()) as { key: string };
    for (const bad of ["", "u1", `u1.${"0".repeat(48)}`, `u2.${key.split(".")[1]}`]) expect((await handlePlaces(call("/api/places/in", "POST", bad, { locations: DAY.slice(0, 10) }), e as never, f)).status).toBe(401);
    expect((await handlePlaces(call("/api/places/in", "POST", key, { foo: 1 }), e as never, f)).status).toBe(400);
    const d = (await (await handlePlaces(call("/api/places/data", "GET", "good"), e as never, f)).json()) as { points: number; last: unknown };
    expect([d.points, d.last]).toEqual([0, null]);
    expect([...(hubs.get("u1")!.storage as ReturnType<typeof fakeStorage>).m.keys()].some((x) => x.startsWith("places:pts:"))).toBe(false);
  });
});

describe("Claude's connector (PLAN 233)", () => {
  it("a wrong link is refused; the snapshot is served as MCP; a notification gets 202", async () => {
    const st = fakeStorage(); const now = Date.UTC(2026, 11, 1, 12, 0);
    const h = new BandHub({ storage: st }, env, { fetch: (async () => new Response("{}")) as typeof fetch, now: () => now });
    const call = (body: unknown) => h.fetch(new Request("https://band/claude-mcp", { method: "POST", body: JSON.stringify(body) }));
    await h.fetch(new Request("https://band/claude-key", { method: "POST", body: JSON.stringify({ hash: "kh" }) }));
    expect((await call({ hash: "no", msg: { jsonrpc: "2.0", id: 1, method: "tools/list" } })).status).toBe(401);
    await h.fetch(new Request("https://band/claude-snap", { method: "POST", body: JSON.stringify({ context: "## Today so far\ncoffee", notes: [{ at: now, text: "a walk calms me" }] }) }));
    const r = await (await call({ hash: "kh", msg: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "healthos_notes", arguments: {} } } })).json() as { result: { content: { text: string }[] } };
    expect(r.result.content[0].text).toMatch(/a walk calms me/);
    expect((await call({ hash: "kh", msg: { jsonrpc: "2.0", method: "notifications/initialized" } })).status).toBe(202);
    const batch = await (await call({ hash: "kh", msg: [{ jsonrpc: "2.0", id: 3, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }] })).json() as unknown[];
    expect(batch).toEqual([{ jsonrpc: "2.0", id: 3, result: {} }]);
  });
});

const lastNight = (now: number) => [{ id: "n", start: now - 9 * 3_600_000, end: now - 3_600_000, asleepMin: 450, awakeMin: 20, toFallAsleepMin: 10, nap: false, stageMin: {}, stages: [] }];

describe("reads on his Claude plan (PLAN 234)", () => {
  it("a question asked in the app; Claude lists it, answers it with healthos_post; the app sees the post and the question closed", async () => {
    const st = fakeStorage(); const now = Date.UTC(2026, 11, 1, 7, 30); await st.put("sleep", lastNight(now)); // last night is in: the morning read goes
    const h = new BandHub({ storage: st }, env, { fetch: (async () => new Response("{}")) as typeof fetch, now: () => now });
    const p = (path: string, body: unknown) => h.fetch(new Request(`https://band/${path}`, { method: "POST", body: JSON.stringify(body) })).then((r) => r.json() as Promise<Record<string, unknown>>);
    await p("claude-key", { hash: "kh" });
    await p("claude-snap", { context: "## Today so far\ncoffee", notes: [] });
    const asked = await p("claude-ask", { text: "is magnesium worth it for my sleep?" }) as { asks: { id: string }[] };
    const id = asked.asks[0].id;
    const list = await p("claude-mcp", { hash: "kh", msg: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "healthos_asks", arguments: {} } } }) as { result: { content: { text: string }[] } };
    expect(list.result.content[0].text).toContain(`[askId ${id}]`);
    await p("claude-mcp", { hash: "kh", msg: { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "healthos_post", arguments: { kind: "answer", title: "Magnesium and your sleep", text: "Your nights with it…", askId: id } } } });
    await p("claude-mcp", { hash: "kh", msg: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "healthos_post", arguments: { kind: "morning", title: "Morning", text: "Slept 7:32." } } } });
    const got = await p("claude-posts", {}) as { posts: { kind: string; title: string; askId?: string }[]; asks: { done?: number }[] };
    expect(got.posts.map((x) => [x.kind, x.title])).toEqual([["answer", "Magnesium and your sleep"], ["morning", "Morning"]]);
    expect(got.asks[0].done).toBe(now);
    const bad = await p("claude-mcp", { hash: "kh", msg: { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "healthos_post", arguments: { kind: "poem", title: "x", text: "y" } } } }) as { error?: unknown };
    expect(bad.error).toBeTruthy();
  });
});

describe("checkups through the day (PLAN 245)", () => {
  it("an important post, an answer and a read ping the phone, a plain checkup doesn't (PLAN 250, 259); healthos_today lists what was already posted today", async () => {
    const st = fakeStorage(), pushed: { title: string; body: string; tag: string }[] = []; const now = Date.UTC(2026, 11, 2, 14, 17); await st.put("sleep", lastNight(now));
    const PUSH = { idFromName: (n: string) => n, get: () => ({ fetch: async (r: Request) => { pushed.push(await r.json()); return Response.json({ devices: 1 }); } }) };
    const h = new BandHub({ storage: st }, { ...env, PUSH }, { fetch: (async () => new Response("{}")) as typeof fetch, now: () => now });
    const p = (path: string, body: unknown) => h.fetch(new Request(`https://band/${path}`, { method: "POST", headers: { "x-band-user": "u1" }, body: JSON.stringify(body) })).then((r) => r.json() as Promise<Record<string, unknown>>);
    await p("claude-key", { hash: "kh" });
    await p("claude-snap", { context: "## Today so far\nprotein 40 g", notes: [] });
    const say = (id: number, kind: string, title: string, text: string, important?: boolean) => p("claude-mcp", { hash: "kh", msg: { jsonrpc: "2.0", id, method: "tools/call", params: { name: "healthos_post", arguments: { kind, title, text, ...(important ? { important } : {}) } } } });
    await say(1, "morning", "Morning", "Slept 7:32.");
    await say(4, "checkup", "All on track", "Steps fine.");
    await say(2, "checkup", "Thesis is on — protein's behind", "**40 g** of 140 by 15:00. A shake with the next break gets you back on the line; the thesis block runs till 16:00.", true);
    expect(pushed).toEqual([{ title: "Morning", body: "Slept 7:32.", url: "/#today", tag: "claude-morning" }, { title: "Thesis is on — protein's behind", body: "40 g of 140 by 15:00. A shake with the next break gets you back on the line; the thesis block runs till 16:00.", url: "/#today", tag: "claude-checkup" }]);
    const today = await p("claude-mcp", { hash: "kh", msg: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "healthos_today", arguments: {} } } }) as { result: { content: { text: string }[] } };
    expect(today.result.content[0].text).toContain("## Claude's posts today (don't repeat them)\n- 14:17 UTC morning: Morning\n- 14:17 UTC checkup: All on track\n- 14:17 UTC checkup: Thesis is on — protein's behind");
  });
});

describe("/mcp with the secret in a header (a scheduled Claude task, PLAN 234)", () => {
  it("Authorization: Bearer <account>.<secret> works like the secret in the path; nothing at all is refused", async () => {
    const { handleClaude } = await import("./index");
    const seen: string[] = [];
    const BAND = { idFromName: (n: string) => n, get: (id: unknown) => ({ fetch: async (r: Request) => { seen.push(`${String(id)} ${new URL(r.url).pathname}`); return Response.json({ jsonrpc: "2.0", id: 1, result: {} }); } }) };
    const msg = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
    const s = "c".repeat(48);
    const a = await handleClaude(new Request("https://h/mcp", { method: "POST", headers: { authorization: `Bearer u1.${s}` }, body: msg }), { BAND } as never);
    expect(a.status).toBe(200); expect(seen).toEqual(["u1 /claude-mcp"]);
    expect((await handleClaude(new Request("https://h/mcp", { method: "POST", body: msg }), { BAND } as never)).status).toBe(401);
  });
});
