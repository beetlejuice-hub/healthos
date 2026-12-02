// Owner, 9 Oct: "i logged my sleep score (1-10) at start of day now it asks again when i click log again (mental)".
// Last night's sleep is asked once a morning: once rated, "Rate again" opens the feelings only, with last night's
// rating as one line you can tap to change — never the sleep question again.
const { chromium, APP, OUT, handle, feel } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-10-09T07:30:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_CERT|fonts|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  const saved = async (k) => (await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test') || '{}'))).entries?.filter((e) => e.kind === k) ?? [];
  const cell = () => pg.locator('#feel [data-feel="sleep"]');
  const tap = async (n, v) => { const sl = await feel(pg, n); await sl.evaluate((el) => el.scrollIntoView({ block: 'center' })); const bb = await sl.boundingBox(); await pg.mouse.click(bb.x + ((v - 1) / 9) * bb.width, bb.y + bb.height / 2); await pg.waitForTimeout(200); };

  // 07:30: the morning check-in asks about last night (a Sleep cell first), and how you feel.
  check(`morning: the check-in asks about last night (${await cell().getAttribute('aria-label').catch(() => '')})`, await cell().getAttribute('aria-label') === "Last night's sleep, not rated");
  await tap('sleep', 7); await tap('mood', 6);
  check('sleep 7 and mood 6 saved', (await saved('sleep'))[0]?.rating === 7 && (await saved('feel'))[0]?.mood === 6);

  // 08:10, back to log how you feel again: the sleep cell holds the answer, it isn't asked again
  await pg.clock.setSystemTime(new Date('2026-10-09T08:10:00')); await pg.reload(); await pg.waitForSelector('#feel');
  check(`08:10: last night shows as answered, no slider open (${await cell().innerText().then((t) => t.replace(/\n/g, ' '))})`, await cell().getAttribute('aria-label') === "Last night's sleep: 7 of 10" && await pg.locator('#feel [role=slider]').count() === 0);
  await pg.locator('#feel').screenshot({ path: OUT + 'sleeponce-again.png' });
  // It can still be changed, on purpose.
  await tap('sleep', 5);
  const s = await saved('sleep');
  check(`changing it updates the one rating, no second one (${s.map((x) => x.rating).join(', ')})`, s.length === 1 && s[0].rating === 5);

  // Next morning, nothing rated yet: asked again — it's a new night.
  await pg.clock.setSystemTime(new Date('2026-10-10T07:45:00')); await pg.reload(); await pg.waitForSelector('#feel');
  check('the next morning asks about the new night', await cell().getAttribute('aria-label') === "Last night's sleep, not rated");

  console.log('errors:', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
