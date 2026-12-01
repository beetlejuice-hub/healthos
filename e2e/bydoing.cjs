// You, by what you do (PLAN 234; owner: "3 YES"). 30 fake days on the Day line — deep work, a walk, Instagram, each with
// the one-tap check-in at its end; the walk planted to lift what's felt after, Instagram to drop it. Trends shows them
// against his own average, the walk on top and Instagram at the bottom, and when work leaves him clearest.
const { chromium, APP, OUT, handle } = require('./harness.cjs');
const MIN = 60_000, DAY = 86_400_000;

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-01T20:00:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.evaluate(([MIN, DAY]) => {
    const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}'), D0 = new Date('2026-11-01T00:00:00').getTime(), es = [];
    let seed = 5; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const add = (d, what, h, m, len, shift) => { const at = D0 + d * DAY + (h * 60 + m) * MIN, end = at + len * MIN, v = Math.max(1, Math.min(10, Math.round(6 + shift + (r() - 0.5) * 3)));
      es.push({ id: `d${d}${what}`, kind: 'doing', at, what, end }, { id: `f${d}${what}`, kind: 'feel', at: end + 5 * MIN, mood: v, energy: v }); };
    for (let d = 0; d < 30; d++) { add(d, 'Deep work', 9, 0, 120, 0); add(d, 'Walk', 12, 30, 30, 1.5); add(d, 'Instagram', 21, 0, 40, -1.5); }
    s.entries = es; localStorage.setItem(k, JSON.stringify(s));
  }, [MIN, DAY]);
  await pg.goto(APP + '#insights/week'); await pg.reload(); await pg.waitForSelector('.bydoing', { timeout: 15000 }).catch(() => {});
  const names = await pg.locator('.bd-after .bd-name').allInnerTexts();
  check(`how you feel after, best first: the walk on top, Instagram last (${names.join(', ')})`, names[0] === 'Walk' && names.at(-1) === 'Instagram');
  const txt = await pg.locator('.bydoing').innerText().catch(() => '');
  check('work leaves you clearest in the mornings (only one band: no comparison line)', !/clearest/.test(txt) || /mornings/.test(txt));
  await pg.locator('.bydoing').scrollIntoViewIfNeeded(); await pg.locator('.bydoing').screenshot({ path: OUT + 'bydoing.png' });
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
