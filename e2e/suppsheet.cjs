// "Took which?" (PLAN 261; owner, 15 Dec: "connect it so i can just choose whic ones i took and it checks them done"): the
// stack reminder opens #supps/<slot> — that slot's open supplements, all ticked; untick a skipped one, Done logs the rest.
// After a meal, Today's For you asks "Vitamins with this?" and opens the same sheet.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-15T12:40:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_CERT|fonts|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  const K = 'healthos.v1:u-test';
  await pg.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k) || '{}'); s.entries = [];
    s.supplements = [{ id: 'd3', name: 'Vitamin D3', dose: '2000 IU', slot: 'midday', at: 780, active: true }, { id: 'fish', name: 'Fish oil', dose: '2 caps', slot: 'midday', at: 780, active: true },
      { id: 'mag', name: 'Magnesium', dose: '200 mg', slot: 'evening', at: 1290, active: true }];
    localStorage.setItem(k, JSON.stringify(s)); }, K);
  const supps = async () => { await pg.waitForTimeout(350); return ((await pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), K)).entries || []).filter((e) => e.kind === 'supp'); };
  const sheet = () => pg.getByRole('dialog', { name: /stack: took which\?/ });
  const row = (name) => sheet().getByRole('button', { name: new RegExp(`^${name}`) });

  // the push opens the app on #supps/midday
  await pg.goto(APP + '#supps/midday'); await pg.reload(); await pg.waitForSelector('[role=dialog]');
  check('the reminder\'s link opens "Midday stack · Took which?"', await sheet().count() === 1 && /Midday stack/i.test(await sheet().innerText()));
  check('…Today is underneath (the tabs show Today)', await pg.locator('nav.tabs a.on').getAttribute('href') === '#today');
  check('…the midday ones, both ticked; the evening one isn\'t there', await row('Vitamin D3').getAttribute('aria-pressed') === 'true' && await row('Fish oil').getAttribute('aria-pressed') === 'true' && await row('Magnesium').count() === 0);
  check(`…Done reads "Took all" (${await sheet().locator('.tk-foot .pri').innerText()})`, await sheet().locator('.tk-foot .pri').innerText() === 'Took all');
  await row('Fish oil').click();
  check('untick Fish oil: it\'s crossed out, Done reads "Took 1"', await row('Fish oil').getAttribute('aria-pressed') === 'false' && await sheet().locator('.tk-foot .pri').innerText() === 'Took 1');
  await sheet().screenshot({ path: OUT + 'suppsheet.png' });
  await sheet().getByRole('button', { name: 'Took 1' }).click();
  let s = await supps();
  check(`Done: Vitamin D3 ticked taken for midday, Fish oil left open (${JSON.stringify(s.map((e) => [e.suppId, e.status, e.slot]))})`, s.length === 1 && s[0].suppId === 'd3' && s[0].status === 'taken' && s[0].slot === 'midday');
  check('…the sheet closes, the address is back to #today', await sheet().count() === 0 && await pg.evaluate(() => location.hash) === '#today');
  check('…with Undo', await pg.getByRole('status').filter({ hasText: 'Vitamin D3 taken' }).count() === 1);

  // the app already open: the link changes the hash
  await pg.evaluate(() => { location.hash = 'supps/midday'; }); await pg.waitForSelector('[role=dialog]');
  check('open app + the link again: just Fish oil now', await row('Fish oil').count() === 1 && await row('Vitamin D3').count() === 0);
  await sheet().getByRole('button', { name: 'Not now' }).click();
  check('"Not now": closes, nothing logged', await sheet().count() === 0 && (await supps()).length === 1);

  // after a meal: For you asks
  await pg.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.entries.push({ id: 'f1', kind: 'food', at: new Date('2026-12-15T12:30:00').getTime(), name: 'Chicken rice', grams: 350, macros: { kcal: 520, p: 40, c: 60, f: 10 } }); localStorage.setItem(k, JSON.stringify(s)); }, K);
  await pg.goto(APP + '#today'); await pg.reload(); await pg.waitForSelector('text=Settings'); await pg.waitForTimeout(400);
  const ask = pg.locator('[data-row=mealstack]');
  check(`10 min after lunch: "Vitamins with this?" naming Fish oil (${(await ask.innerText().catch(() => '')).replace(/\s+/g, ' ')})`, await ask.count() === 1 && /Vitamins with this\?/.test(await ask.innerText()) && /Fish oil/.test(await ask.innerText()) && !/Vitamin D3/.test(await ask.innerText()));
  await ask.screenshot({ path: OUT + 'suppsheet-ask.png' });
  await ask.getByRole('button', { name: 'Tick them' }).click();
  check('"Tick them" opens the sheet', await sheet().count() === 1 && await row('Fish oil').getAttribute('aria-pressed') === 'true');
  await sheet().getByRole('button', { name: 'Took 1' }).click();
  s = await supps();
  check(`…Fish oil ticked (${s.map((e) => e.suppId)})`, s.length === 2 && s.some((e) => e.suppId === 'fish' && e.slot === 'midday' && e.status === 'taken'));
  await pg.waitForTimeout(300);
  check('…and the ask is gone (nothing open in midday)', await pg.locator('[data-row=mealstack]').count() === 0);

  // 40 min after: no ask
  await pg.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.entries = s.entries.filter((e) => e.kind !== 'supp' || e.suppId !== 'fish'); localStorage.setItem(k, JSON.stringify(s)); }, K);
  await pg.clock.setFixedTime(new Date('2026-12-15T13:10:00')); await pg.reload(); await pg.waitForSelector('text=Settings'); await pg.waitForTimeout(400);
  check('40 min after the meal: no ask', await pg.locator('[data-row=mealstack]').count() === 0);
  // nothing open: the sheet says so
  await pg.evaluate(() => { location.hash = 'supps/morning'; }); await pg.waitForSelector('[role=dialog]');
  check(`a slot with nothing open: "Nothing left to tick here." (${(await sheet().innerText()).replace(/\s+/g, ' ')})`, /Nothing left to tick/.test(await sheet().innerText()));
  await sheet().getByRole('button', { name: 'OK' }).click();
  check(`phone: nothing wider than the screen (${await pg.evaluate(() => document.documentElement.scrollWidth)} px)`, await pg.evaluate(() => document.documentElement.scrollWidth) <= 390);
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
