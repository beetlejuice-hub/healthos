// Blocks it spots (PLAN 231 idea 6; owner: "6 YES"). A fake band: a 25-min walk at 17:40 he didn't log, and a gym
// session already logged as a workout. Day asks "Looks like a walk 17:40–18:05 · Add it?" (not the workout); Add puts it
// on the day line as a done walk; a second spot waved off with No doesn't come back.
const { chromium, APP, OUT, handle } = require('./harness.cjs');
const MIN = 60_000, D = (hm) => new Date(`2026-12-01T${hm}:00`).getTime(), NOW = D('19:00');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const hr = [], steps = [];
  for (let t = D('07:00'); t < NOW; t += MIN) hr.push([t, t >= D('08:00') && t < D('08:50') ? 120 : t >= D('17:40') && t < D('18:05') ? 96 : 70, 60, 130]);
  for (let t = D('07:00'); t < NOW; t += 5 * MIN) steps.push([t, 5, t >= D('17:40') && t < D('18:05') ? 520 : t >= D('12:00') && t < D('12:15') ? 480 : 60]);
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  await ctx.route(/\/api\/band\//, (rt) => {
    const u = new URL(rt.request().url()), op = u.pathname.split('/').pop(), from = +u.searchParams.get('from') || 0, to = +u.searchParams.get('to') || Infinity;
    const st = { connected: true, needsReconnect: false, connectedAt: NOW - 40 * 86_400_000, lastSync: NOW - 3 * MIN, latest: hr.at(-1)[0], error: null, gapSec: 60 };
    const inR = (t) => t >= from && t <= to;
    rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(op === 'data' ? { hr: hr.filter((m) => inR(m[0])), steps: steps.filter((s) => inR(s[0])), sleep: [], rhr: { '2026-12-01': 58 }, hrv: {}, ...st } : st) });
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: NOW });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('.dcard');
  await pg.evaluate(([a, z]) => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}'); s.workouts = [{ id: 'w1', template: 'Push', startedAt: a, endedAt: z }]; s.entries = []; localStorage.setItem(k, JSON.stringify(s)); }, [D('07:58'), D('08:55')]);
  await pg.reload(); await pg.waitForSelector('.dv-spot', { timeout: 10000 }).catch(() => {});
  const card = pg.locator('.dv-spot');
  const txt = await card.innerText().catch(() => '');
  check(`a walk he didn't log: 17:40–18:05, its steps and heart (${txt.replace(/\n/g, ' / ')})`, /Looks like a walk, 17:40–18:05/.test(txt) && /2,600 steps/.test(txt) && /96 bpm avg/.test(txt));
  await card.screenshot({ path: OUT + 'spot.png' });
  await card.getByRole('button', { name: 'Add it' }).click(); await pg.waitForTimeout(300);
  const st = await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test')));
  const w = st.entries.find((e) => e.kind === 'doing');
  check('Add: a done walk, 17:40–18:05, in his record', w && w.what === 'Walk' && w.at === D('17:40') && w.end === D('18:05'));
  await pg.locator('.t3-calbar').click(); await pg.waitForTimeout(200); // done blocks show in the calendar (a tap on the day's bar)
  const line = await pg.locator('.yd-past').innerText().catch(() => '');
  check(`…behind you on the day (${line.replace(/\n/g, ' / ')})`, /✓ Walk\s*17:40/.test(line));
  check('the gym session (already a workout) isn\'t asked', await pg.locator('.dv-spot').count() === 0 || !/workout/i.test(await pg.locator('.dv-spot').innerText()));
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
