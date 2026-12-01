// What's in it (PLAN 234; owner: "track micronutrients and food data more throrough, fiber too, w the help of ai food
// logging and estimates"). Today: a lentil soup the AI estimated (with micronutrients), white bread without any, and
// vitamin D3 from the stack. Fuel shows fibre and minerals against the reference, the stack's part, and how much of the
// day's food had the data.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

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
  await pg.evaluate(() => {
    const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}'), t = (hm) => new Date(`2026-12-01T${hm}:00`).getTime();
    s.foods = [{ id: 'len', name: 'Lentil soup', per100: { kcal: 80, p: 5, c: 12, f: 1 }, source: 'ai', nutri: { sugar: 1, satFat: 0.1, salt: 0.6, fiber: 3 }, micro: { magnesium: 25, potassium: 250, iron: 1.5, folate: 60, sodium: 240 } },
      { id: 'br', name: 'White bread', per100: { kcal: 260, p: 8, c: 50, f: 3 }, source: 'basic' }];
    s.supplements = [{ id: 'd3', name: 'Vitamin D3', dose: '2000 IU', slot: 'morning', at: 480, active: true }];
    s.entries = [{ id: 'a', kind: 'food', at: t('13:00'), foodId: 'len', name: 'Lentil soup', grams: 350, macros: { kcal: 280, p: 17.5, c: 42, f: 3.5 } },
      { id: 'b', kind: 'food', at: t('13:00'), foodId: 'br', name: 'White bread', grams: 54, macros: { kcal: 140, p: 4, c: 27, f: 1.6 } },
      { id: 's', kind: 'supp', at: t('08:00'), suppId: 'd3', status: 'taken', slot: 'morning' }];
    localStorage.setItem(k, JSON.stringify(s));
  });
  await pg.goto(APP + '#insights/intake'); await pg.reload(); await pg.waitForSelector('.nutrients', { timeout: 15000 }).catch(() => {});
  const row = async (k) => (await pg.locator(`.nu-list li[data-key="${k}"]`).innerText().catch(() => '')).replace(/\n/g, ' ');
  check(`fibre: 10.5 g of 30, 35 % (${await row('fiber')})`, /35%/.test(await row('fiber')) && /11 g of 30 g/.test(await row('fiber')));
  check(`magnesium from the soup's estimate: 88 mg, 22 % (${await row('magnesium')})`, /22%/.test(await row('magnesium')) && /88 mg/.test(await row('magnesium')));
  check(`vitamin D from the stack: 50 µg (${await row('vitD')})`, /50 µg from your stack/.test(await row('vitD')));
  check(`B12: no data in today's food, not called low (${await row('b12')})`, /—/.test(await row('b12')) && /no data/.test(await row('b12')));
  check('coverage said: 67 % of the calories', /67% of today's calories/.test(await pg.locator('.nutrients').innerText()));
  await pg.locator('.nutrients').scrollIntoViewIfNeeded(); await pg.locator('.nutrients').screenshot({ path: OUT + 'nutrients.png' });
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
