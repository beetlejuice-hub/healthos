const { chromium, APP, OUT, handle, openFindings } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = []; const out = OUT;
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  for (const [name, vp] of [['phone', { width: 390, height: 844 }], ['laptop', { width: 1440, height: 900 }]]) {
    const ctx = await b.newContext({ viewport: vp });
    await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
    const pg = await ctx.newPage();
    // a fixed day: the sample data is made from today, and on some days (5 Nov) its only lead is the one the pattern
    // card above already draws, so Today rightly doesn't say it twice
    await pg.clock.install({ time: new Date('2026-11-04T12:00:00').getTime() });
    const nline = () => pg.locator('.noticed-line').filter({ hasText: /^noticed/i });
    pg.on('pageerror', e => errs.push('pageerror: ' + e.message));
    pg.on('console', m => { if (m.type() === 'error' && !/ERR_CERT|fonts|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
    await pg.goto(APP + '#today');
    await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
    await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.evaluate(() => localStorage.setItem('healthos.ui.tmore', '1')); await pg.reload(); await pg.waitForSelector('nav.tabs'); // Today's \"More about today\", open
    if (name === 'phone') {
      await pg.goto(APP + '#insights'); await pg.waitForTimeout(300);
      await pg.goto(APP + '#today'); await pg.waitForTimeout(300);
      check('new account: no Noticed line', await nline().count() === 0);
      await pg.goto(APP + '#settings'); await pg.getByRole('button', { name: /Load sample/ }).click(); await pg.waitForTimeout(300);
    }
    await pg.goto(APP + '#today'); await pg.waitForTimeout(400);
    // reform T4 (owner, 29 Oct: Yes to "One line, the newest thing worth knowing"): "From your data" says one thing —
    // a lead you haven't seen comes first; seen on Insights, Noticed's line is what's left
    const lines = () => pg.locator('section.t2-data').locator('.noticed-line, .nextanswer');
    if (name === 'phone') {
      check(`phone: From your data says one thing, the new lead first (${(await lines().allInnerTexts()).join(' | ').replace(/\s+/g, ' ').slice(0, 140)})`, await lines().count() === 1 && /^new lead/i.test(await lines().first().innerText()));
      await pg.goto(APP + '#insights/connections'); await pg.waitForTimeout(800);
      await pg.goto(APP + '#today'); await pg.waitForTimeout(400);
      check('phone: leads seen → still one line, now Noticed', await lines().count() === 1 && await nline().count() === 1);
    }
    const line = await nline().innerText().catch(() => '');
    check(name + ': Today shows one Noticed line', /NOTICED|Noticed/.test(line) && /You burn about [\d,]+ kcal a day/.test(line));
    await pg.screenshot({ path: out + `n-today-${name}.png` });
    await nline().click(); await pg.waitForTimeout(800);
    check(name + ': tapping it opens Insights at Noticed', /#insights(\/connections)?$/.test(pg.url()) && await pg.locator('.ncard').count() >= 2);
    await openFindings(pg); // each finding a row that opens (PLAN 197)
    const cards = await pg.locator('#noticed').innerText(); // its Clear and About you grids (PLAN 195)
    check(name + ': weight card has evidence', /weigh-ins over \d+ days · 95% range/.test(cards));
    check(name + ': caffeine habit card learned from data', /You take about \d+ mg of caffeine a day — (light|moderate|high) for your weight/.test(cards) && /mg per kg/.test(cards));
    await pg.screenshot({ path: out + `n-insights-${name}.png`, fullPage: false });
    await pg.locator('#noticed').screenshot({ path: out + `n-cards-${name}.png` });
    if (name === 'phone') {
      await pg.goto(APP + '#today'); await pg.waitForTimeout(300);
      await nline().locator('button').click(); await pg.waitForTimeout(100);
      check('✕ hides the line', await nline().count() === 0);
      await pg.reload(); await pg.waitForTimeout(500);
      check('stays hidden after reload', await nline().count() === 0);
    }
    await ctx.close();
  }
  console.log('errors:', JSON.stringify(errs));
  await b.close();
})().catch(e => { console.log('CRASH', e.message); process.exit(1); });
