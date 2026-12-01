// Your day from Tempo (PLAN 230; owner, 1 Dec: "integrate the tempo app … w a simple day overview, what comes next, what i
// am doing rn"). Not connected: a hint pointing at Settings. Settings → Tempo signs in to Tempo's own project (faked
// here); Today then shows Now · Next · what's left and the day's strip.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  // Tempo's project
  const asked = [];
  await ctx.route('https://kimgduafvfmyrgxskqiu.supabase.co/**', async (r) => {
    const u = new URL(r.request().url()), json = (s, o) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    const user = { id: 't-1', email: 'me@tempo.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-01T00:00:00Z' };
    if (u.pathname === '/auth/v1/token') {
      const body = r.request().postDataJSON() || {};
      if (body.password && body.password !== 'right') return json(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' });
      return json(200, { access_token: 'tt', token_type: 'bearer', expires_in: 3600 * 24, expires_at: Math.floor(Date.now() / 1000) + 3600 * 24, refresh_token: 'tr', user });
    }
    if (u.pathname === '/auth/v1/user') return json(200, user);
    if (u.pathname === '/rest/v1/items') {
      asked.push(u.search);
      const row = (id, title, start, dur, extra = {}) => ({ id, title, category: 'work', kind: 'task', start_min: start, dur_min: dur, state: 'planned', alongside: false, open_ended: false, actual_start: null, ...extra });
      return json(200, [row('a', 'Gym', 420, 60, { state: 'done' }), row('b', 'Deep work: thesis', 540, 120), row('c', 'Buffer', 660, 15, { kind: 'buffer' }), row('d', 'Lunch', 720, 45), row('e', 'Emails', 840, 30), row('f', 'Call mum', null, 15)]);
    }
    return json(404, {});
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-01T10:00:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.goto(APP + '#today'); await pg.waitForTimeout(600);
  check('not connected: a hint pointing at Settings', /connect it in Settings/.test(await pg.locator('.tempo-hint').innerText().catch(() => '')));
  check('…and no day card', await pg.locator('.tempo-day').count() === 0);

  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  const card = pg.locator('#tempo');
  await card.getByLabel('Tempo email').fill('me@tempo.test'); await card.getByLabel('Tempo password').fill('wrong');
  await card.getByRole('button', { name: 'Connect Tempo' }).click(); await pg.waitForTimeout(400);
  check('a wrong password says so', /Invalid login credentials/.test(await card.innerText()));
  await card.getByLabel('Tempo password').fill('right');
  await card.getByRole('button', { name: 'Connect Tempo' }).click(); await pg.waitForTimeout(500);
  check('connected', /Connected as me@tempo\.test/.test(await card.innerText()));

  await pg.goto(APP + '#today'); await pg.waitForSelector('.tempo-day');
  const day = pg.locator('.tempo-day'), txt = await day.innerText();
  check(`today's blocks were asked for (${asked.at(-1)})`, /day=eq\.2026-12-01/.test(asked.at(-1) || ''));
  check(`Now: deep work, planned till 11:00, not started (${txt.split('\n').slice(0, 2).join(' / ')})`, /Now\s*Deep work: thesis\s*planned till 11:00 · not started/i.test(txt));
  check('Next: lunch at 12:00, in 2 h', /Next\s*Lunch\s*12:00 · in 2 h/i.test(txt));
  check('1 of 5 done · 3 to come · 1 with no set time', /1 of 5 done · 3 to come · 1 with no set time/.test(txt));
  check('the strip has the 4 timed blocks (no buffer) and the minute', await day.locator('.td-strip span').count() === 4 && await day.locator('.td-strip em').count() === 1);
  await pg.locator('.t2-head').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await pg.screenshot({ path: OUT + 'tempo-today.png' });

  await pg.clock.setFixedTime(new Date('2026-12-01T11:05:00')); await pg.reload(); await pg.waitForSelector('.tempo-day');
  check('in a gap: free, and how long', /Free · 55 min till the next/.test(await pg.locator('.tempo-day').innerText()));
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);

  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
