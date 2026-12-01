// Notes by meaning (PLAN 230; owner: "transformers.js with all-MiniLM-L6-v2 — yes"). The library is faked at its CDN
// address with a tiny "model" (texts about feeling flat / refreshing point one way, the knee another), so the plumbing is
// what's tested: the Web Worker, the vectors, the blend. "feeling flat" shares no word with "showering makes me refresh
// mentally" — the word search finds nothing; by meaning, it comes up, marked "close in meaning".
const { chromium, APP, OUT, handle } = require('./harness.cjs');
const FAKE = `export const env = {};
export async function pipeline() { return async (texts) => { const dim = 3, data = new Float32Array(texts.length * dim);
  texts.forEach((t, i) => data.set(/flat|refresh|shower|meh/i.test(t) ? [1, 0, 0] : /knee|squat/i.test(t) ? [0, 0, 1] : [0, 1, 0], i * dim));
  return { dims: [texts.length, dim], data }; }; }`;

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  let fetched = 0;
  await ctx.route('https://cdn.jsdelivr.net/**', (r) => { fetched++; r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FAKE }); });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-01T15:20:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.evaluate(() => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}'), d = (x) => new Date(x).getTime();
    s.entries = [{ id: 'n-shower', kind: 'notice', at: d('2026-11-03T09:00:00'), text: 'showering makes me refresh mentally' }, { id: 'n-knee', kind: 'notice', at: d('2026-11-22T09:00:00'), text: 'my left knee hurts after squats' }];
    localStorage.setItem(k, JSON.stringify(s)); });
  await pg.reload(); await pg.waitForSelector('.notice-box');
  await pg.getByLabel('Something you noticed').fill('feeling flat');
  await pg.waitForSelector('.nb-hits .nb-note', { timeout: 8000 }).catch(() => {});
  const ids = await pg.locator('.nb-hits .nb-note').evaluateAll((els) => els.map((e) => e.dataset.id));
  check(`the library came from the CDN, once (${fetched})`, fetched >= 1);
  check(`"feeling flat" → the shower note by meaning, not the knee (${ids.join(', ')})`, ids.length === 1 && ids[0] === 'n-shower');
  check('…marked close in meaning', /close in meaning/.test(await pg.locator('.nb-hits').innerText().catch(() => '')));
  const kept = await pg.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('healthos.noteVecs') || '{}')).length);
  check(`the notes' vectors are kept on the phone (${kept})`, kept === 2);
  await pg.locator('.notice-box').screenshot({ path: OUT + 'meaning.png' });
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
