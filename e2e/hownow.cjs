// How now? — the check-in at the top of Today: 1–10 taps, what you were up to (pre-ticked from logs,
// your own word), the small reward. PLAN 247: Today's "How you are" is one row of cells, a tap opens that one slider;
// what you were up to waits behind one line.
const { chromium, APP, OUT, handle, rate } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-10-02T13:00:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_CERT|fonts|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  const local = () => pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test') || '{}'));
  const feels = async () => ((await local()).entries || []).filter((e) => e.kind === 'feel');

  // 13:00 — the first check-in: top of Today, a tap per feeling.
  // PLAN 237: the log row moved up under your day; PLAN 243: the brief's rows sit under the icons, the check-in under both
  // PLAN 248: under the tiles, For you (the brief first) after it
  const box = await pg.locator('#feel').boundingBox(), pad = await pg.locator('.t2-status').first().boundingBox(), fy = await pg.locator('.fy').boundingBox().catch(() => null);
  check(`How now? sits under the tiles, For you after it (y ${box && Math.round(box.y)}, tiles end ${pad && Math.round(pad.y + pad.height)})`, box && pad && box.y > pad.y && box.y - (pad.y + pad.height) < 600 && (!fy || fy.y > box.y));
  await rate(pg, 'mood', 4);
  await rate(pg, 'stress', 7);
  await pg.waitForTimeout(250);
  let f = await feels();
  check('two taps → one check-in with exactly mood 4 and stress 7', f.length === 1 && f[0].mood === 4 && f[0].stress === 7 && f[0].energy == null);
  const cellSays = (n) => pg.locator(`#feel [data-feel="${n}"]`).getAttribute('aria-label');
  check(`the cells show the words: 4 · flat, 7 · high (${await cellSays('mood')} | ${await cellSays('stress')})`, await cellSays('mood') === 'Mood: 4, flat' && await cellSays('stress') === 'Stress: 7, high' && await pg.locator('#feel [role=slider]').count() === 1);
  await pg.clock.setFixedTime(new Date('2026-10-02T13:20:00')); await pg.waitForTimeout(150); await pg.reload(); await pg.waitForSelector('#feel');
  check(`later: the row stays, last values faint, no slider open (${await pg.locator('#feel .t3-lab').innerText()})`, /last 13:00/.test(await pg.locator('#feel .t3-lab').innerText()) && await cellSays('mood') === 'Mood, last 4' && await pg.locator('#feel [role=slider]').count() === 0);

  // A gym session at 15:00, logged.
  // after the first sync, or its save writes over the planted workout
  await pg.waitForLoadState('networkidle'); await pg.waitForTimeout(300);
  await pg.evaluate(() => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k)); s.workouts = [...(s.workouts || []), { id: 'gw', template: 'Upper A', startedAt: new Date('2026-10-02T15:00:00').getTime(), endedAt: new Date('2026-10-02T16:00:00').getTime() }]; localStorage.setItem(k, JSON.stringify(s)); });
  // 17:10 — more than 2 h later: it asks again.
  await pg.clock.setFixedTime(new Date('2026-10-02T17:10:00')); await pg.reload(); await pg.waitForSelector('text=Settings');
  check('2 h later: the four cells, last values shown faintly', await pg.locator('#feel [data-feel]').count() === 4 && await cellSays('mood') === 'Mood, last 4');
  await rate(pg, 'mood', 8);
  await rate(pg, 'stress', 3); await pg.waitForTimeout(250);
  await pg.locator('#feel .t3-more').click();
  const tags = pg.getByRole('group', { name: 'What were you up to' });
  check('gym pre-ticked from the logged workout', await tags.getByRole('button', { name: 'gym', exact: true }).getAttribute('aria-pressed') === 'true');
  check('not cluttered: at most 6 tags + "more"', await tags.locator('button').count() <= 7);
  await tags.getByRole('button', { name: 'outside', exact: true }).click();
  await tags.getByRole('button', { name: /more|your own/ }).click();
  await pg.getByLabel('Your own words').fill('Sauna time'); await pg.getByRole('button', { name: 'Add', exact: true }).click(); await pg.waitForTimeout(200);
  f = await feels();
  const latest = f.sort((a, z) => z.at - a.at)[0];
  check(`what you were up to saved (${(latest.doing || []).join(', ')})`, ['gym', 'outside', 'sauna-time'].every((t) => (latest.doing || []).includes(t)));
  const reward = await pg.locator('.hn-reward').innerText();
  check(`the small reward: changes since 13:00 and what was in between (${reward})`, /Since 13:00: mood \+4, stress −4 · .*the gym/.test(reward) && /time outside/.test(reward) && /sauna/.test(reward));
  await pg.screenshot({ path: OUT + 'hownow-open.png', fullPage: false });

  // Owner, 2 Oct: the log should say what you were up to, your own word included.
  await pg.goto(APP + '#log/food'); await pg.waitForTimeout(150);
  check('the log line names what you were up to, your own word too', /mood 8 · stress 3 · [^\n]*gym[^\n]*sauna/.test(await pg.locator('text=Logged today').locator('..').innerText()));
  const tabBg = await pg.evaluate(() => getComputedStyle(document.querySelector('nav.tabs')).backgroundColor);
  check(`the tab bar is solid, not see-through (${tabBg})`, /^rgb\(/.test(tabBg));
  await pg.goto(APP + '#today'); await pg.waitForTimeout(150); await pg.locator('#feel .t3-more').click();
  // Untick works; own word comes back first next time (most used).
  await tags.getByRole('button', { name: 'gym', exact: true }).click();
  // the save is debounced 150 ms: wait for it, not a fixed 150 ms (lost that race under a full run's load)
  await pg.waitForFunction(() => { const fs = (JSON.parse(localStorage.getItem('healthos.v1:u-test') || '{}').entries || []).filter((e) => e.kind === 'feel').sort((a, z) => z.at - a.at); return fs[0] && !(fs[0].doing || []).includes('gym'); }, null, { timeout: 3000 }).catch(() => {});
  f = await feels();
  check('untick removes it', !(f.sort((a, z) => z.at - a.at)[0].doing || []).includes('gym'));

  // Insights reads the stress line too (the log line shows stress).
  await pg.goto(APP + '#log/food'); await pg.waitForTimeout(200);
  check('log line shows mood and stress', /mood 8 · stress 3/.test(await pg.locator('body').innerText()));

  // PLAN 151 (Today review): next morning the last check-in was yesterday's — it said "last 17:10", read as today's
  await pg.clock.setFixedTime(new Date('2026-10-03T08:00:00')); await pg.goto(APP + '#today'); await pg.reload(); await pg.waitForSelector('#feel');
  const head = await pg.locator('#feel .t3-lab').innerText();
  check(`next morning it says the last check-in was yesterday (${head})`, /last yesterday 17:1\d$/i.test(head));
  console.log('errors:', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
