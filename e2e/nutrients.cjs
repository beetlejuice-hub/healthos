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
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: true }) }));
  // PLAN 236: "Fill them in" — one describe call for his usual foods; everything else the AI is asked isn't in this test
  const calls = [];
  await ctx.route('**/api/ai?**', (r) => {
    const body = r.request().postDataJSON(); calls.push(body);
    if (body.task !== 'describe') return r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not in this test"}' });
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ costUsd: 0.01, model: 'haiku', answer: { dropped: [], items: [{ kind: 'food', name: 'White bread', amount: '100 g', per100: { kcal: 999, p: 8, c: 50, f: 3 }, unit: { name: 'g', g: 100 }, count: 1, confidence: 'medium',
      nutri: { sugar: 5, satFat: 0.7, salt: 1.2, fiber: 2.7, fvl: 0, redMeat: false, cheese: false }, micro: { sodium: 480, potassium: 120, magnesium: 25, calcium: 150, iron: 3.6, zinc: 0.8, vitC: 0, vitD: 0, b12: 0, folate: 110, omega3: 0.05 } }] } }) });
  });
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
      { id: 's', kind: 'supp', at: t('08:00'), suppId: 'd3', status: 'taken', slot: 'morning' },
      { id: 'b0', kind: 'food', at: t('13:00') - 864e5, foodId: 'br', name: 'White bread', grams: 54, macros: { kcal: 140, p: 4, c: 27, f: 1.6 } }];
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
  // the usual foods without minerals: white bread, eaten twice — filled in by one AI call, its calories untouched
  const fill = pg.locator('.nu-fill');
  check(`offers to fill in the usual foods (${(await fill.innerText().catch(() => '')).replace(/\s+/g, ' ')})`, /1 food you eat often has no minerals or fibre yet: White bread/.test(await fill.innerText().catch(() => '')));
  await fill.getByRole('button', { name: 'Fill them in' }).click(); await pg.waitForTimeout(600);
  const d = calls.find((c) => c.task === 'describe');
  check(`asked once, as 100 g of each (${d && d.text.split('\n')[1]})`, calls.filter((c) => c.task === 'describe').length === 1 && /1\. White bread — per 100 g: 260 kcal/.test(d.text));
  const br = await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test')).foods.find((f) => f.id === 'br'));
  check(`white bread now carries fibre and minerals, its calories its own (${JSON.stringify({ kcal: br.per100.kcal, fiber: br.nutri && br.nutri.fiber, mg: br.micro && br.micro.magnesium })})`, br.per100.kcal === 260 && br.nutri.fiber === 2.7 && br.micro.magnesium === 25);
  check(`and today's coverage is all of it (${(await pg.locator('.nutrients').innerText()).match(/All of today's food has this data|\d+% of today's calories/)})`, /All of today's food has this data/.test(await pg.locator('.nutrients').innerText()));
  check('done: says so', /Filled in 1 of your usual foods/.test(await pg.locator('.nutrients').innerText()));
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
