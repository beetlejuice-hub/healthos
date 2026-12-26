/**
 * Shared bits for the browser suites: Playwright, the app URL, where screenshots go, and a fake
 * Supabase (auth + the two tables, rows private per user like RLS) served by request interception,
 * so the suites run with no network and no real accounts. Run all suites: `bun run e2e`.
 */
const path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const APP = process.env.APP_URL || 'http://localhost:4321/';
const OUT = process.env.E2E_OUT || path.join(__dirname, 'out') + path.sep;
require('node:fs').mkdirSync(OUT, { recursive: true });
// ---- fake Supabase: auth + two tables, rows private per user (like RLS) ----
const users = { 'lukacsarnold9+healthtest@gmail.com': 'u-test', 'lukacsarnold9@gmail.com': 'u-me' };
const tables = { entries: new Map(), docs: new Map() };
let clock = 0; const stamp = () => new Date(Date.UTC(2026, 8, 29, 12, 0, 0) + (++clock)).toISOString();
const uidOf = (req) => { const t = (req.headers()['authorization'] || '').replace('Bearer ', ''); return t.startsWith('tok-') ? t.slice(4) : null; };
async function handle(route) {
  const req = route.request(), url = new URL(req.url()), p = url.pathname, m = req.method();
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: body == null ? '' : JSON.stringify(body) });
  if (m === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
  if (p === '/auth/v1/token') {
    const b = req.postDataJSON();
    // Token refresh (the app's clock may be moved ahead in a test): hand out a fresh token.
    const refreshed = url.searchParams.get('grant_type') === 'refresh_token' && b.refresh_token?.startsWith('r-') ? b.refresh_token.slice(2) : null;
    if (refreshed) { const email = Object.keys(users).find((k) => users[k] === refreshed); return json(200, { access_token: 'tok-' + refreshed, token_type: 'bearer', expires_in: 3600 * 24 * 365, expires_at: Math.floor(Date.now() / 1000) + 3600 * 24 * 365, refresh_token: 'r-' + refreshed, user: { id: refreshed, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-29T00:00:00Z' } }); }
    const id = users[b.email];
    // a suite's fresh sign-in is the same one device again: no read claimed yet (PLAN 215). e2e/oneread plants another
    // device's claim after signing in.
    if (id && b.password === 'secret123') for (const k of [...tables.docs.keys()]) if (k.startsWith(id + '|claim:')) tables.docs.delete(k);
    if (!id || b.password !== 'secret123') return json(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 'invalid_credentials' });
    return json(200, { access_token: 'tok-' + id, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r-' + id, user: { id, email: b.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-29T00:00:00Z' } });
  }
  if (p === '/auth/v1/user') { const id = uidOf(req); const email = Object.keys(users).find(k => users[k] === id); return json(200, { id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }); }
  if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });
  const tm = p.match(/^\/rest\/v1\/(entries|docs)$/);
  if (tm) {
    const t = tables[tm[1]], uid = uidOf(req); if (!uid) return json(401, { message: 'no auth' });
    const keyCols = tm[1] === 'entries' ? ['user_id', 'id'] : ['user_id', 'key'];
    if (m === 'POST') {
      // an upsert overwrites; a plain insert onto a key that's there is refused, as Postgres does (PLAN 215's claim)
      const up = /merge-duplicates/.test(req.headers()['prefer'] || '');
      const rs = [].concat(req.postDataJSON());
      for (const r of rs) { if (r.user_id !== uid) return json(403, { message: 'RLS violation' }); if (!up && t.has(keyCols.map(k => r[k]).join('|'))) return json(409, { code: '23505', message: 'duplicate key value violates unique constraint' }); }
      for (const r of rs) t.set(keyCols.map(k => r[k]).join('|'), { ...r, updated_at: stamp() });
      return json(201, null);
    }
    let rows = [...t.values()].filter(r => r.user_id === uid);
    for (const [k, v] of url.searchParams) { if (v.startsWith('gt.')) rows = rows.filter(r => r[k] > v.slice(3)); if (v.startsWith('eq.')) rows = rows.filter(r => String(r[k]) === v.slice(3)); if (v.startsWith('not.in.(')) { const l = v.slice(8, -1).split(','); rows = rows.filter(r => !l.includes(String(r[k]))); } }
    if (m === 'DELETE') { for (const r of rows) t.delete(keyCols.map(k => r[k]).join('|')); return json(204, null); }
    if (m === 'PATCH') { const v = req.postDataJSON(); for (const r of rows) t.set(keyCols.map(k => r[k]).join('|'), { ...r, ...v, updated_at: stamp() }); return json(204, null); }
    rows.sort((a, b) => a.updated_at < b.updated_at ? -1 : 1);
    const off = +(url.searchParams.get('offset') || 0), lim = +(url.searchParams.get('limit') || 1e9);
    return json(200, rows.slice(off, off + lim));
  }
  return json(404, { message: 'fake: ' + m + ' ' + p });
}

/** Rate a feeling on the How now? slider the way a finger does: one tap at that value's spot on the track. */
// Today's one-sheet check-in (PLAN 247) shows one slider at a time: a tap on its cell opens it. Returns the slider.
async function feel(pg, name) {
  const t = pg.locator(`#feel [role=slider][data-name="${name}"]`);
  if (await t.count() === 0) { const cell = pg.locator(`#feel [data-feel="${name}"]`); if (await cell.count()) { await cell.click(); await t.waitFor({ timeout: 3000 }); } }
  return t;
}

async function rate(pg, name, v) {
  const t = await feel(pg, name);
  // to the middle of the screen: "if needed" leaves it under the sticky tab bar at the bottom, and the click lands there
  await t.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const b = await t.boundingBox();
  await pg.mouse.click(b.x + ((v - 1) / 9) * b.width, b.y + b.height / 2);
}
/**
 * Write test data straight into the app's saved state, open `url`, and make sure the app kept it. A raw localStorage write
 * isn't a change the app knows about: its first sync after signing in can save its own state over it (Compare lost every
 * entry 1 in 2 runs, Mind timed out under load — 16 Oct). Seeds, reloads, checks there are entries; up to 3 times.
 */
async function seed(pg, url, write, arg) {
  for (let k = 0; k < 3; k++) {
    await pg.waitForLoadState('networkidle');
    await pg.evaluate(write, arg);
    await pg.goto(url); await pg.reload(); await pg.waitForLoadState('networkidle'); await pg.waitForTimeout(200);
    if (await pg.evaluate(() => (JSON.parse(localStorage.getItem('healthos.v1:u-test') || '{}').entries || []).length > 0)) return;
    console.log(`seed lost to the app's sync, seeding again (${k + 1})`);
  }
}

/** Open one of Today's cards — Stack, Caffeine, Food: since 28 Oct (Today A) a tap on its tile opens it under the tiles. */
async function openCard(pg, id) {
  if (await pg.locator(`#${id}`).count() === 0) {
    await pg.waitForSelector('.t2-status');
    await pg.locator(`.t2-status .t2-tile[data-card="${id}"]`).first().click();
    await pg.locator(`#${id}`).waitFor({ timeout: 3000 }).catch(() => {});
  }
  const head = pg.locator(`#${id}.fold:not(.open) > .fold-head`);
  if (await head.count()) { await head.click(); await pg.locator(`#${id}.fold.open`).waitFor({ timeout: 3000 }).catch(() => {}); }
}
/**
 * Today's "For you" shows one ask at a time (28 Oct, Today A): skip, as a person would, until the ask is the one shown —
 * by its key ("morning", "smoke", "foodgap", "due:…" a prefix) or by a selector inside it (".weighin"). False when it
 * isn't there at all.
 */
async function forYou(pg, key) {
  await pg.waitForSelector('.t2-status');
  const bySel = /^[.#[]/.test(key), seen = new Set();
  for (let i = 0; i < 20; i++) {
    const cur = await pg.locator('.fy-item[data-current]').getAttribute('data-key', { timeout: 1500 }).catch(() => null);
    if (cur && (bySel ? await pg.locator(`.fy-item[data-current] ${key}`).count() > 0 : cur === key || cur.startsWith(key))) return true;
    // a cycle since 28 Oct: back where it started means it isn't there
    if (!cur || seen.has(cur)) return false;
    seen.add(cur);
    const skip = pg.locator('.fy-foot .fy-skip');
    if (!(await skip.count())) return false;
    await skip.click(); await pg.waitForTimeout(120);
  }
  return false;
}
/** The asks For you has right now, in its order (PLAN 248: the brief — what to do now — leads the one stack). */
async function fyKeys(pg) {
  return pg.locator('.fy-item').evaluateAll((els) => els.filter((x) => x.childElementCount > 0 && (x.textContent || '').trim()).map((x) => x.dataset.key));
}
/** Insights → Findings shows each finding as a row that opens (PLAN 197): open them all, to read or use what's inside. */
async function openFindings(pg) {
  for (let i = 0; i < 40; i++) {
    const shut = pg.locator('#findings .fl-h button[aria-expanded="false"]');
    if (!(await shut.count())) return;
    await shut.first().click(); await pg.waitForTimeout(30);
  }
}
// Today is one screen, the rest under "More for today" (PLAN 265). The suites look at what's in there, so here it's open
// from the start; newContext({ more: 'closed' }) sees Today as he does.
const launch = chromium.launch.bind(chromium);
chromium.launch = async (opts) => {
  const b = await launch(opts), context = b.newContext.bind(b), page = b.newPage.bind(b);
  const open = () => { try { localStorage.setItem('healthos.today.more', 'always'); } catch { /* no storage on this page */ } };
  b.newContext = async ({ more, ...o } = {}) => { const c = await context(o); if (more !== 'closed') await c.addInitScript(open); return c; };
  b.newPage = async (o) => { const p = await page(o); await p.addInitScript(open); return p; };
  return b;
};
module.exports = { feel, rate, chromium, APP, OUT, handle, users, tables, seed, openCard, forYou, fyKeys, openFindings };
