// Today, calmer (PLAN 248; owner, 3 Dec: "There is like a million stuff staring at me in the first page … put all questions
// or stuff to see in one place where i can check one after another … remove the day line, i need the collapseble calendar
// view … make it more visible … Also in ai chat add a part where it lists what it found of me, always showing newer ones
// first, rest collapsed"). For you: one card at a time, a coloured tag says what it is, Later moves on; the coffee cut-off
// draws the caffeine in you through the day. The day is a bar that opens the calendar, and stays how you left it. AI: what
// it has learned, newest first, the newest three open with "new" on what came since you last looked, the rest folded; ✕ forgets.
const { chromium, APP, OUT, handle, forYou } = require('./harness.cjs');

const KEY = 'healthos.v1:u-test';
(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: true }) }));
  await ctx.route('**/api/ai?**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not in this test"}' }));
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-10-06T07:45:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_CERT|fonts|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.waitForSelector('.fy'); await pg.waitForTimeout(400);

  // For you: one card, its tag, where you are; Later moves on and the tag follows
  const cur = () => pg.locator('.fy-item[data-current]').getAttribute('data-key');
  const tag = () => pg.locator('.fy-tag').innerText();
  const k0 = await cur(), t0 = await tag(), pos0 = (await pg.locator('.fy-k').innerText()).replace(/\s+/g, ' ');
  check(`For you: one card shown, a tag on it, "1 of N" (${k0} · ${t0} · ${pos0})`, await pg.locator('.fy-item[data-current]').count() === 1 && t0.length > 0 && /^For you · 1 of \d+$/.test(pos0));
  await pg.locator('.fy-skip').click(); await pg.waitForTimeout(150);
  const k1 = await cur(), pos1 = (await pg.locator('.fy-k').innerText()).replace(/\s+/g, ' ');
  check(`…Later: the next card, its own tag (${k1} · ${await tag()} · ${pos1})`, k1 !== k0 && /· 2 of \d+$/.test(pos1));
  // the coffee cut-off, with the caffeine curve under it
  const hasCoffee = await forYou(pg, 'rec:coffee');
  check(`the coffee cut-off is a card, tagged (${await tag().catch(() => '')})`, hasCoffee && await tag() === 'Coffee cut-off');
  const curve = pg.locator('.fy-item[data-current] svg.caf-curve');
  check(`…the caffeine in you through the day, drawn (${await curve.getAttribute('aria-label').catch(() => '')})`, await curve.count() === 1 && (await curve.boundingBox()).height > 30);
  await pg.locator('.fy').screenshot({ path: OUT + 'calm-foryou.png' });

  // the day's bar opens the calendar, and stays open after a reload
  const bar = pg.locator('.t3-calbar');
  // (no Tempo and nothing planned on this account: the calendar says how to fill it; "+ What I did" sits under the add box since PLAN 252)
  const body = pg.locator('.t3-calbody');
  check('the day: a bar, folded', await bar.getAttribute('aria-expanded') === 'false' && await body.count() === 0);
  await bar.click(); await pg.waitForTimeout(250);
  check(`…a tap opens the calendar (${(await body.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 60)})`, await bar.getAttribute('aria-expanded') === 'true' && await body.count() === 1 && /Nothing on the calendar yet/.test(await body.innerText()));
  await pg.reload(); await pg.waitForSelector('.t3-calbar'); await pg.waitForTimeout(300);
  check('…and it stays open after a reload', await pg.locator('.t3-calbar').getAttribute('aria-expanded') === 'true' && await body.count() === 1);
  await pg.locator('.t3-calbar').click(); await pg.waitForTimeout(250);
  check('…a tap folds it again', await pg.locator('.t3-calbar').getAttribute('aria-expanded') === 'false' && await body.count() === 0);
  await pg.screenshot({ path: OUT + 'calm-today.png', fullPage: true });

  // AI: what it has learned
  const d = (day) => new Date(`2026-10-0${day}T09:00:00`).getTime();
  await pg.evaluate(([k, m]) => { const s = JSON.parse(localStorage.getItem(k) || '{}');
    s.ai = { ...(s.ai || {}), seenAt: m.seen, memory: m.mem }; localStorage.setItem(k, JSON.stringify(s)); }, [KEY, { seen: d(4), mem: [
    { id: 'a', text: 'e2e Usual coffee is a long coffee', at: d(1) }, { id: 'b', text: 'e2e Trains in the evening', at: d(2) },
    { id: 'c', text: 'e2e Sleeps badly after late screens', at: d(3) }, { id: 'e', text: 'e2e Walks to work', at: d(5) },
    { id: 'f', text: 'e2e Prefers short answers', at: d(6) },
  ] }]);
  await pg.goto(APP + '#ai'); await pg.reload(); await pg.waitForSelector('.learned');
  const L = pg.getByRole('region', { name: "What I've learned about you" });
  const top = () => L.locator(':scope > .lr-list > .lr-item .lr-tx > b').allInnerTexts();
  const t1 = await top();
  check(`AI: what it learned, newest first, three open (${t1.join(' | ')})`, t1.length === 3 && /Prefers short/.test(t1[0]) && /Walks to work/.test(t1[1]) && /Sleeps badly/.test(t1[2]));
  check(`…"new" on what came since you last looked (${await L.locator('.lr-item[data-new]').count()})`, await L.locator('.lr-item[data-new]').count() === 2 && /^new/i.test(t1[0]) && !/^new/i.test(t1[2]));
  const more = L.locator('details.lr-more');
  check(`…the rest folded (${await more.locator('summary').innerText()})`, await more.locator('summary').innerText() === '2 older' && !(await more.evaluate((e) => e.open)));
  await more.locator('summary').click(); await pg.waitForTimeout(150);
  check('…open, by month', /october 2026/i.test(await more.locator('.lr-mo').first().innerText()) && await more.locator('.lr-item').count() === 2);
  await L.screenshot({ path: OUT + 'calm-learned.png' });
  await L.getByRole('button', { name: 'Forget: e2e Prefers short answers' }).click(); await pg.waitForTimeout(200);
  const mem = await pg.evaluate((k) => JSON.parse(localStorage.getItem(k)).ai.memory.map((m) => m.id), KEY);
  check(`✕ forgets it (${mem.join(',')})`, !mem.includes('f') && mem.length === 4 && await L.locator('.lr-item', { hasText: 'Prefers short' }).count() === 0);

  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})();
