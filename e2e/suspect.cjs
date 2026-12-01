// What it suspects (PLAN 235; owner: "like i have low recovery sleep it can ask if i was drinking, smoking etc.. what it
// suspects"). A fake band: 30 nights around HRV 52, then this morning 36 and a short night. Two beers were logged last
// night. "For you" asks: rough night by your numbers, you logged 2 drinks, anything else? — he taps "smoked"; last
// night's tags get drinks + smoked, and the morning goes on the app's list to look into.
const { chromium, APP, OUT, handle } = require('./harness.cjs');
const MIN = 60_000, DAY = 86_400_000, NOW = new Date('2026-12-01T08:30:00').getTime();

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const hrv = {}, rhr = {}, sleep = [];
  for (let d = 30; d >= 0; d--) {
    const day = new Date(NOW - d * DAY).toISOString().slice(0, 10), wake = new Date(`${day}T07:00:00`).getTime();
    hrv[day] = d === 0 ? 36 : 52 + ((d * 7) % 5) - 2; rhr[day] = d === 0 ? 64 : 56 + ((d * 3) % 3) - 1;
    const asleep = d === 0 ? 320 : 440 + ((d * 11) % 30) - 15;
    sleep.push({ id: `s${d}`, start: wake - (asleep + 20) * MIN, end: wake, asleepMin: asleep, awakeMin: 20, toFallAsleepMin: 10, nap: false, stageMin: {}, stages: [] });
  }
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  await ctx.route(/\/api\/band\//, (rt) => {
    const op = new URL(rt.request().url()).pathname.split('/').pop();
    const st = { connected: true, needsReconnect: false, connectedAt: NOW - 40 * DAY, lastSync: NOW - 3 * MIN, latest: NOW - 5 * MIN, error: null, gapSec: 60 };
    rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(op === 'data' ? { hr: [], steps: [], sleep, rhr, hrv, ...st } : st) });
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: NOW });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.evaluate(() => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}'), t = (x) => new Date(x).getTime();
    s.entries = [{ id: 'b1', kind: 'drink', at: t('2026-11-30T21:00:00'), name: 'Beer', ml: 500, caffeineMg: 0, alcoholG: 20, kcal: 210 }, { id: 'b2', kind: 'drink', at: t('2026-11-30T22:00:00'), name: 'Beer', ml: 500, caffeineMg: 0, alcoholG: 20, kcal: 210 }];
    localStorage.setItem(k, JSON.stringify(s)); });
  await pg.reload(); await pg.waitForSelector('.suspect', { timeout: 15000 }).catch(() => {});
  const txt = await pg.locator('.suspect').innerText().catch(() => '');
  check(`a rough night by his numbers (${txt.split('\n')[0]} ${txt.split('\n')[1] || ''})`, /Rough night/i.test(txt) && /HRV 36, under your normal/.test(txt) && /resting heart 64/.test(txt));
  check('…what the log says, told back; drinks not asked again', /You logged: 2 drinks \(40 g alcohol\)/.test(txt) && await pg.locator('.suspect button', { hasText: /^drinks$/ }).count() === 0);
  await pg.locator('.suspect').getByRole('button', { name: 'smoked' }).click();
  await pg.locator('.suspect').screenshot({ path: OUT + 'suspect.png' });
  await pg.locator('.suspect').getByRole('button', { name: 'Save' }).click(); await pg.waitForTimeout(300);
  const st = await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test')));
  const sl = st.entries.find((e) => e.kind === 'sleep');
  check(`last night's tags: drinks and smoked (${sl && sl.tags})`, sl && sl.tags.includes('drinks') && sl.tags.includes('smoked'));
  check(`…and the morning is on the list to look into (${(st.ai.threads || []).map((x) => x.text.slice(0, 40)).join(' | ')})`, (st.ai.threads || []).some((x) => /Rough morning 2026-12-01: HRV 36/.test(x.text) && /drinks, smoked/.test(x.text)));
  check('the card leaves', await pg.locator('.suspect').count() === 0);
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
