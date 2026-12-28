// The Plan page (PLAN 258; owner, 9 Dec: "add a page before today, that only has the day as a calendar and all the habits,
// tasks i have lined up. ill do time blocking mostly so the specifics go into the block … keep it simple so i can follow
// easily … and so i can focus on one thing at a time"). A fake Tempo that keeps its rows, Wed 2 Dec 10:40: Run (07:00) done,
// Stretch (09:00) missed, Deep work 10:30–12:00 due with its notes, Lunch at 13:00, "Read 20 pages" with no time, a Long
// run tomorrow. Today is the first tab, Plan the second; the Now card holds the one thing — Start runs it, then Done / Break / Focus; Focus is
// only that block. Waiting: tap Read, then "Next free" places it. Tap free time on the day: a new block there. The strip
// shows tomorrow; #plan/<day> opens that day (the evening read's link). Today's one line says what's on and opens Plan. 390 px:
// one screen, only the hours scroll, open at now (PLAN 265, part 3). Then 1280 px: the week, its arrows, a waiting one dragged
// onto Friday.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch({ args: ['--mute-audio'] }); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  await ctx.route('**/api/ai?**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not in this test"}' }));
  const D = '2026-12-02', TOM = '2026-12-03';
  const row = (id, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day: D, title, category: 'work', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur, state: 'planned', alongside: false, open_ended: false, locked: false, actual_start: null, actual_end: null, recurrence_id: null, parent_id: null, notes: null, steps: null, ...extra });
  const RECS = [];
  const items = [
    row('run', 'Run', 420, 45, { category: 'health', state: 'done' }), row('stretch', 'Stretch', 540, 15, { category: 'health' }),
    row('deep', 'Deep work', 630, 90, { notes: 'Chapter 3 outline, then the two figures.' }), row('lunch', 'Lunch', 780, 40, { category: 'food' }),
    row('read', 'Read 20 pages', null, 30, { plan_start_min: null }), row('long', 'Long run', 480, 60, { day: TOM, category: 'health' }),
  ];
  const reminders = [];
  const intervals = [], writes = [];
  const match = (u, r) => [...u.searchParams.entries()].every(([k, v]) => ['select', 'columns', 'order', 'or'].includes(k) ? true
    : v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('in.(') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k])) : v === 'is.null' ? r[k] == null : true);
  await ctx.route('https://kimgduafvfmyrgxskqiu.supabase.co/**', async (r) => {
    const req = r.request(), u = new URL(req.url()), m = req.method(), one = /object/.test(req.headers()['accept'] || '');
    const json = (s, o) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    const user = { id: 't-1', email: 'me@tempo.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-01T00:00:00Z' };
    if (u.pathname === '/auth/v1/token') return json(200, { access_token: 'tt', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: 'tr', user });
    if (u.pathname === '/auth/v1/user') return json(200, user);
    if (u.pathname === '/rest/v1/rpc/apply_reflow') {
      const body = req.postDataJSON(), at = (id) => items.find((x) => x.id === id);
      (body.moves || []).forEach((x) => at(x.id) && (at(x.id).start_min = x.start)); (body.unplace || []).forEach((id) => at(id) && (at(id).start_min = null));
      writes.push({ t: 'apply_reflow', body }); return json(200, null);
    }
    const t = u.pathname.split('/').pop(), table = { items, intervals, reminders, recurrences: RECS, recurrence_exceptions: [] }[t];
    if (!table) return json(404, {});
    if (m === 'GET') return json(200, table.filter((x) => match(u, x)));
    if (m === 'PATCH') { const body = req.postDataJSON(); const hit = table.filter((x) => match(u, x)); hit.forEach((x) => Object.assign(x, body)); writes.push({ t, op: 'update', body }); return json(200, hit); }
    if (m === 'POST') { const body = req.postDataJSON(); const add = [body].flat().map((x, n) => ({ id: 'n' + (table.length + 1 + n), alongside: false, open_ended: false, recurrence_id: null, parent_id: null, done_at: null, ...x })); table.push(...add); writes.push({ t, op: 'insert', body }); return json(201, one ? add[0] : add); }
    if (m === 'DELETE') { table.filter((x) => match(u, x)).forEach((x) => table.splice(table.indexOf(x), 1)); writes.push({ t, op: 'delete' }); return json(200, []); }
    return json(405, {});
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date(`${D}T10:40:00`) });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|500/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
  await pg.locator('#tempo').getByRole('button', { name: 'Sign in to Tempo' }).click(); await pg.waitForTimeout(500);
  const it = (id) => items.find((x) => x.id === id);

  // Today's Day line (PLAN 263): what's on, and the way to Plan
  await pg.goto(APP + '#today'); await pg.waitForSelector('.dl-focus:has-text("Deep work")'); await pg.waitForTimeout(300);
  check(`Today: the Day line says what's on (${(await pg.locator('.dl-focus').innerText()).replace(/\n/g, ' ')})`, /Deep work/.test(await pg.locator('.dl-focus').innerText()));
  const tabs = await pg.locator('nav').last().locator('a, button').allTextContents();
  check(`Today first, then Plan (PLAN 270) (${JSON.stringify(tabs.map((x) => x.trim()))})`, /^Today/.test(tabs[0].trim()) && /^Plan/.test(tabs[1].trim()));
  await pg.locator('.dl a[href="#plan"]').first().click(); await pg.waitForSelector('.bp-now');
  check(`…and opens Plan (${await pg.evaluate(() => location.hash)})`, await pg.evaluate(() => location.hash) === '#plan');
  await pg.waitForTimeout(400);
  await pg.screenshot({ path: OUT + 'blocks-now.png' });

  // one screen (part 3): the page itself doesn't scroll, the hours do, and they open at now
  const see = () => pg.evaluate(() => { const g = document.querySelector('.pg').getBoundingClientRect(), n = document.querySelector('.pg-now').getBoundingClientRect(), p = document.querySelector('.pp').getBoundingClientRect(), nav = [...document.querySelectorAll('nav')].at(-1).getBoundingClientRect(); return { page: document.documentElement.scrollHeight - innerHeight, now: Math.round(n.top - g.top), room: Math.round(p.top - g.top), under: Math.round(nav.top - p.bottom), wide: document.documentElement.scrollWidth }; });
  const v = await see();
  check(`one screen: the page doesn't scroll, now is in sight, the panel ends above the tabs (${JSON.stringify(v)})`, v.page <= 0 && v.now > 0 && v.now < v.room * .6 && v.under >= 0 && v.wide <= 390);
  const fold = pg.locator('.ph-fold');
  check(`what's behind him is one line (${(await fold.innerText()).replace(/\n/g, ' ')})`, /Earlier: 1 done, 1 missed/.test(await fold.innerText()) && /Show/.test(await fold.innerText()));
  await fold.click(); await pg.waitForTimeout(700);
  check(`…a tap shows it, another comes back (${(await fold.innerText()).replace(/\n/g, ' ')})`, /Back to now/.test(await fold.innerText()) && await pg.evaluate(() => document.querySelector('.pg').scrollTop) < 20);
  await fold.click(); await pg.waitForTimeout(700); check('…back at now', Math.abs((await see()).now - v.now) < 3 && /Show/.test(await fold.innerText()));

  // Now: the one thing, its notes, Start
  const now = pg.locator('.bp-now');
  check(`Now: Deep work, due 10 min ago (${(await now.innerText()).replace(/\n/g, ' | ')})`, /Deep work/.test(await now.innerText()) && /Was at 10:30, 1 h 30/i.test(await now.innerText()));
  await now.getByRole('button', { name: 'Start' }).click(); await pg.waitForTimeout(700);
  check(`Start: it runs (${it('deep').state}, from ${it('deep').start_min})`, it('deep').state === 'running' && it('deep').start_min === 640);
  check(`…the card turns to Done / Break / Focus (${(await now.innerText()).replace(/\n/g, ' | ')})`, await now.getByRole('button', { name: 'Done' }).count() === 1 && await now.getByRole('button', { name: 'Focus' }).count() === 1);
  check('…with what goes in the block', /Chapter 3 outline/.test(await now.innerText()));
  await now.getByRole('button', { name: 'Focus' }).click(); await pg.waitForSelector('.bp-focus');
  check(`Focus: only this block (${(await pg.locator('.bp-focus').innerText()).replace(/\n/g, ' | ')})`, /Deep work/.test(await pg.locator('.bp-focus').innerText()) && await pg.locator('.bp-chip').count() === 0 && await pg.locator('.bp-b').count() === 0);
  await pg.screenshot({ path: OUT + 'blocks-focus.png' });
  await pg.getByRole('button', { name: 'Leave focus' }).click(); await pg.waitForSelector('.pg-col');

  // Lined up: no time and missed; tap one, Next free
  const wait = pg.locator('.pp-chip', { hasText: 'waiting' });
  await wait.click(); await pg.waitForSelector('.pp-wait');
  const chips = async () => pg.locator('.bp-chip b').allTextContents();
  check(`Lined up: the one with no time and the missed one (${JSON.stringify(await chips())})`, JSON.stringify((await chips()).slice().sort()) === '["Read 20 pages","Stretch"]');
  await pg.locator('.bp-chip', { hasText: 'Read 20 pages' }).click();
  const nf = pg.locator('.bp-pick').getByRole('button', { name: /Next free/ });
  check(`…a tap offers the next free time (${await nf.innerText().catch(() => 'none')})`, await nf.count() === 1);
  await nf.click(); await pg.waitForTimeout(700);
  check(`…placed (${it('read').start_min})`, it('read').start_min != null && it('read').start_min >= 640);
  await wait.click().catch(() => {}); await pg.waitForTimeout(200);
  check(`…and off the tray (${JSON.stringify(await chips())})`, !(await chips()).includes('Read 20 pages'));

  // the day: blocks with their times; free time tapped → a new block there
  const lunch = pg.getByRole('button', { name: 'Lunch, 13:00 to 13:40' });
  check('the day: Lunch 13:00–13:40 on the column', await lunch.count() === 1);
  check('…Run done, ticked', await pg.getByRole('button', { name: 'Run, 07:00 to 07:45, done' }).count() === 1);
  await pg.locator('.pp-wait').getByRole('button', { name: 'Close' }).click();
  const grid = pg.locator('.pg-col').first();
  const y16 = await pg.evaluate(() => { const h = [...document.querySelectorAll('.pg-hour')].find((x) => x.textContent === '16:00'); return h ? h.offsetTop : null; });
  check(`…16:00 is on it (${y16})`, y16 != null);
  await pg.evaluate((y) => { document.querySelector('.pg').scrollTop = y - 60; }, y16); await pg.waitForTimeout(200);
  await grid.click({ position: { x: 200, y: y16 + 2 } });
  const add = pg.getByRole('dialog', { name: 'New block' });
  await add.waitFor({ timeout: 3000 }).catch(() => {});
  check(`tap 16:00: a new block there (${await add.locator('h2').innerText().catch(() => 'no sheet')})`, /A block at 16:00/.test(await add.locator('h2').innerText().catch(() => '')));
  await add.locator('input').first().fill('Call mum'); await add.getByRole('button', { name: /^Add 16:00 to 16:30$/ }).click(); await pg.waitForTimeout(700);
  const mum = items.find((x) => x.title === 'Call mum');
  check(`…saved to Tempo (${mum && `${mum.day} ${mum.start_min}`})`, mum && mum.day === D && mum.start_min === 960);
  await pg.screenshot({ path: OUT + 'blocks-day.png' });

  // tomorrow: the arrow, and #plan/<day> straight to it
  await pg.locator(`.ph-day[data-day="${TOM}"]`).click(); await pg.waitForTimeout(800);
  check(`the strip shows tomorrow (${await pg.locator('.ph-say h1').innerText()})`, /^tomorrow$/i.test(await pg.locator('.ph-say h1').innerText()) && await pg.getByRole('button', { name: 'Long run, 08:00 to 09:00' }).count() === 1);
  await pg.goto(APP + '#today'); await pg.goto(APP + `#plan/${TOM}`); await pg.waitForSelector('.ph-say h1'); await pg.waitForTimeout(800);
  check(`#plan/${TOM} opens tomorrow (${await pg.locator('.ph-say h1').innerText()})`, /^tomorrow$/i.test(await pg.locator('.ph-say h1').innerText()));

  // the laptop: the week on one screen
  await pg.locator('.ph-back').click(); await pg.setViewportSize({ width: 1280, height: 800 }); await pg.goto(APP + '#today'); await pg.goto(APP + '#plan'); await pg.waitForSelector('.pg-col'); await pg.waitForTimeout(700);
  await pg.getByRole('button', { name: 'Week', exact: true }).click(); await pg.waitForTimeout(700);
  const cols = await pg.locator('.pg-col').count(), heads = await pg.locator('.ph-week b').allInnerTexts();
  check(`1280 px: seven days beside each other (${cols}: ${heads.join(', ')})`, cols === 7 && heads[0] === 'Mon 30' && heads[6] === 'Sun 6');
  const fits = await pg.evaluate(() => ({ page: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth }));
  check(`…the page doesn't scroll (${JSON.stringify(fits)})`, fits.page <= 0 && fits.wide <= 1280);
  await pg.screenshot({ path: OUT + 'blocks-week.png' });
  const chip = await pg.locator('.ph-wait .bp-chip', { hasText: 'Stretch' }).boundingBox(), fri = await pg.locator('.pg-col[data-day="2026-12-04"]').boundingBox();
  await pg.mouse.move(chip.x + 40, chip.y + 20); await pg.mouse.down(); for (let n = 1; n <= 8; n++) await pg.mouse.move(chip.x + 40 + (fri.x + 50 - chip.x - 40) * n / 8, chip.y + 20 + (400 - chip.y - 20) * n / 8);
  await pg.waitForTimeout(200); await pg.screenshot({ path: OUT + 'blocks-week-drag.png' });
  await pg.mouse.up(); await pg.waitForTimeout(800);
  check(`a waiting one dragged onto Friday (${it('stretch').day} ${it('stretch').start_min})`, it('stretch').day === '2026-12-04' && it('stretch').start_min != null && it('stretch').start_min % 5 === 0);
  await pg.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await pg.waitForTimeout(700);
  check(`…Undo: today again (${it('stretch').day} ${it('stretch').start_min})`, it('stretch').day === D);
  await pg.keyboard.press('ArrowRight'); await pg.waitForTimeout(600);
  check(`→ is the week after (${await pg.locator('.ph-week b').first().innerText()})`, await pg.locator('.ph-week b').first().innerText() === 'Mon 7');
  await pg.keyboard.press('ArrowLeft'); await pg.waitForTimeout(600);
  await pg.getByRole('button', { name: 'Open Thursday 3 December' }).click(); await pg.waitForTimeout(700);
  check(`a day's name opens the day (${await pg.locator('.ph-say h1').innerText()})`, /^Tomorrow$/i.test(await pg.locator('.ph-say h1').innerText()) && await pg.locator('.pg-col').count() === 1);

  console.log('errors: ' + JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
