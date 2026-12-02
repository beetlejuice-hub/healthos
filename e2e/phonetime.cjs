// The phone (PLAN 232; owner, 1 Dec: "when high screentime or it sees that I'm on my phone a lot it can nudge me like take a
// shower, go for a walk etc to reset" + idea 7). The Shortcut's opens and closes (faked /api/phone): Day shows phone time
// small, drifting gets the one slot — his own words, Reset / On purpose / Not now — and the pack the nudge may use is sent.
// Settings → Phone makes the key and shows the steps.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  const T = (hm) => new Date(`2026-12-01T${hm}:00`).getTime();
  let quiet = null; const packs = [], quiets = [];
  const evs = [{ t: T('09:00'), ev: 'open', app: 'YouTube' }, { t: T('09:20'), ev: 'close' }, { t: T('13:57'), ev: 'open', app: 'Instagram' }];
  await ctx.route('**/api/phone/**', async (r) => {
    const u = new URL(r.request().url()), op = u.pathname.split('/').pop(), body = r.request().postDataJSON?.() ?? null;
    const json = (o) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (op === 'data') return json({ evs, key: true, quiet });
    if (op === 'pack') { packs.push(body); return json({ ok: true }); }
    if (op === 'quiet') { quiet = body.until; quiets.push(body.until); return json({ ok: true }); }
    if (op === 'key') return json({ key: 'u-test.' + 'a'.repeat(48), url: 'https://x/api/phone/in' });
    return json({});
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-01T14:20:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('.dcard');
  await pg.evaluate(() => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}');
    s.entries = [{ id: 'n1', kind: 'notice', at: new Date('2026-11-03T09:00:00').getTime(), text: 'showering makes me refresh mentally' }, { id: 'n2', kind: 'notice', at: new Date('2026-11-20T09:00:00').getTime(), text: 'my knee hurts after squats' }];
    localStorage.setItem(k, JSON.stringify(s)); });
  await pg.reload(); await pg.waitForSelector('.dv-drift', { timeout: 8000 }).catch(() => {});

  const quietStrip = (await pg.locator('.tt-bar[data-id="phone"]').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(`phone time in Today so far, against the line (${quietStrip})`, /Phone 43 \/ 120 min/.test(quietStrip));
  const card = pg.locator('.dv-drift');
  check(`drifting takes the slot: 23 min on Instagram (${(await card.innerText().catch(() => '')).split('\n')[0]})`, /23 min on Instagram/.test(await card.innerText().catch(() => '')));
  check('…in his own words, the help — not the knee', /showering makes me refresh mentally/.test(await card.innerText()) && !/knee/.test(await card.innerText()));
  await card.screenshot({ path: OUT + 'phone-drift.png' });
  check(`the pack the nudge may use was sent (${JSON.stringify(packs.at(-1))})`, packs.length >= 1 && packs.at(-1).helps.includes('showering makes me refresh mentally') && packs.at(-1).line === 120);

  await card.getByRole('button', { name: 'Not now' }).click(); await pg.waitForTimeout(300);
  check(`Not now: quiet for 30 min (${quiets.length && Math.round((quiets.at(-1) - T('14:20')) / 60000)} min)`, quiets.length === 1 && Math.abs(quiets[0] - (T('14:20') + 30 * 60000)) < 60000);
  check('…and the card leaves', await pg.locator('.dv-drift').count() === 0);

  // Settings → Phone
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#phone');
  check(`Settings shows today by app (${await pg.locator('#phone > p.note').first().innerText()})`, /YouTube 20 min · Instagram 23 min|Instagram 23 min · YouTube 20 min/.test(await pg.locator('#phone > p.note').first().innerText()));
  pg.once('dialog', (d) => d.accept());
  await pg.locator('#phone').getByRole('button', { name: 'New key' }).click(); await pg.waitForTimeout(300);
  check('a new key and the steps', /Is Opened/.test(await pg.locator('#phone').innerText()) && /Is Closed/.test(await pg.locator('#phone').innerText()) && await pg.locator('#phone code.ah-key').count() === 1);
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
