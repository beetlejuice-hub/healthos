// The top of Today, remade (PLAN 244; owner, 2 Dec: "at morning when i wake up and open the app i should see the morning
// routine ready to start, below that the stats from sleep, whats recommended for today" · "habits that i am missing a lot
// are going higher up the list" · "even if i just see that i am not hitting protein goal … or overeating a lot" · "dial is
// 2+3" — then "lets just scrap this dial idea … doing now: TASK … a collapsable calendar-like view … custom numbers").
// A fake Tempo with two weeks behind it: 07:32 the morning card (its steps, how often it happens, one tap starts it) →
// Doing now and the day as a calendar, a typed length → 14:10 Start next puts the habit skipped most on top, the rest one tap each → the bars: protein behind
// the line, then calories over after a big meal.
const { chromium, APP, OUT, handle, forYou } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  const D = '2026-12-02', day = (k) => { const d = new Date(`${D}T12:00:00`); d.setDate(d.getDate() - k); return d.toISOString().slice(0, 10); };
  const row = (id, d, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day: d, title, category: 'work', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur, state: 'planned', alongside: false, open_ended: false, actual_start: null, actual_end: null, recurrence_id: null, parent_id: null, locked: false, priority: 2, steps: null, ...extra });
  const items = [], intervals = [], writes = [];
  // two weeks behind: the morning routine done once, the wall-stare never, reading most nights
  for (let k = 1; k <= 14; k++) {
    const d = day(k);
    items.push(row(`m${k}`, d, 'Morning routine', 450, 30, { category: 'health', recurrence_id: 'rM', state: k === 3 ? 'done' : 'planned' }));
    items.push(row(`w${k}`, d, 'Wall-stare', null, 10, { category: 'rest', recurrence_id: 'rW' }));
    items.push(row(`r${k}`, d, 'Reading', 1320, 30, { category: 'education', recurrence_id: 'rR', state: k % 4 ? 'done' : 'planned' }));
  }
  const steps = [{ t: 'Water', done: false }, { t: 'Stretch 10 min', done: false }, { t: 'Cold shower', done: false }];
  items.push(
    row('morning', D, 'Morning routine', 450, 30, { category: 'health', recurrence_id: 'rM', steps }),
    row('deep', D, 'Deep work', 540, 120, { priority: 1 }),
    row('lunch', D, 'Lunch', 780, 45, { category: 'rest' }),
    row('wall', D, 'Wall-stare', null, 10, { category: 'rest', recurrence_id: 'rW' }),
    row('gym', D, 'Gym', null, 60, { category: 'health' }),
    row('thesis', D, 'Thesis chapter 3: the long literature review', 1020, 90, { category: 'education' }),
    row('read', D, 'Reading', 1320, 30, { category: 'education', recurrence_id: 'rR' }),
  );
  const recurrences = [['rM', 'Morning routine', 'health', 450, 30], ['rW', 'Wall-stare', 'rest', null, 10], ['rR', 'Reading', 'education', 1320, 30]]
    .map(([id, title, category, at, dur]) => ({ id, title, category, at_min: at, dur_min: dur, pattern: 'daily', weekdays: [], locked: false, active: true, priority: 2, until_day: null }));
  const match = (u, r) => [...u.searchParams.entries()].every(([k, v]) => ['select', 'columns', 'limit', 'order'].includes(k) || (v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('in.(') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k])) : v === 'is.null' ? r[k] == null : v.startsWith('gte.') ? String(r[k]) >= v.slice(4) : v.startsWith('lt.') ? String(r[k]) < v.slice(3) : true));
  await ctx.route('https://kimgduafvfmyrgxskqiu.supabase.co/**', async (r) => {
    const req = r.request(), u = new URL(req.url()), m = req.method(), one = /object/.test(req.headers()['accept'] || '');
    const json = (s, o) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    const user = { id: 't-1', email: 'me@tempo.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-01T00:00:00Z' };
    if (u.pathname === '/auth/v1/token') return json(200, { access_token: 'tt', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: 'tr', user });
    if (u.pathname === '/auth/v1/user') return json(200, user);
    if (u.pathname.startsWith('/rest/v1/rpc/')) return json(200, null);
    const table = u.pathname === '/rest/v1/items' ? items : u.pathname === '/rest/v1/intervals' ? intervals : u.pathname === '/rest/v1/recurrences' ? recurrences : u.pathname === '/rest/v1/recurrence_exceptions' ? [] : null;
    if (!table) return json(404, {});
    if (m === 'GET') return json(200, table.filter((x) => match(u, x)));
    if (m === 'PATCH') { const body = req.postDataJSON(); const hit = table.filter((x) => match(u, x)); hit.forEach((x) => Object.assign(x, body)); writes.push({ t: u.pathname.split('/').pop(), op: 'update', q: u.search, body }); return json(200, hit); }
    if (m === 'POST') { const body = req.postDataJSON(); const add = { id: 'n' + (table.length + 1), ...body }; table.push(add); writes.push({ t: u.pathname.split('/').pop(), op: 'insert', body }); return json(201, one ? add : [add]); }
    if (m === 'DELETE') { const hit = table.filter((x) => match(u, x)); hit.forEach((x) => table.splice(table.indexOf(x), 1)); return json(200, hit); }
    return json(405, {});
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date(`${D}T07:32:00`) });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('.dcard');
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
  await pg.locator('#tempo').getByRole('button', { name: 'Sign in to Tempo' }).click(); await pg.waitForTimeout(500);
  // breakfast: 30 g protein so far
  await pg.evaluate((at) => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}');
    s.goals = { kcal: 2600, p: 160, c: 300, f: 80 }; s.entries = [...(s.entries || []), { id: 'bf', kind: 'food', at, name: 'Oats and eggs', grams: 400, macros: { kcal: 620, p: 30, c: 70, f: 22 } }];
    localStorage.setItem(k, JSON.stringify(s)); }, new Date(`${D}T07:10:00`).getTime());
  await pg.goto(APP + '#today'); await pg.reload();
  const morning = pg.getByRole('region', { name: 'Your morning' });
  await morning.locator('.tt-tag').waitFor({ timeout: 10000 }).catch(() => {});

  // 07:32 · the morning card on top, before anything else
  const mt = (await morning.innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(`07:32: the morning routine, ready (${mt.slice(0, 120)})`, /Your morning · ready/i.test(mt) && /Morning routine/.test(mt) && /Start · 30 min/.test(mt));
  check('…how often it really happens, quietly', /done 1 of the last 14/.test(mt) && await morning.locator('.tt-tag[data-low]').count() === 1);
  check('…its steps to tick', await morning.locator('.tt-steps button').count() === 3);
  check('no Start next card in the morning', await pg.getByRole('region', { name: 'Start next' }).count() === 0);
  // PLAN 248: the routine, the day's bar, the numbers, then For you — the habit you skip is one of its cards now
  const order = await pg.evaluate(() => [...document.querySelectorAll('[aria-label="Your morning"], [aria-label="The day"], [aria-label="Today so far"], [aria-label="For you"]')].map((e) => e.getAttribute('aria-label')));
  check(`morning order: routine, the day, the numbers, For you (${order.join(' → ')})`, order.join('|') === 'Your morning|The day|Today so far|For you');
  const recCard = pg.locator('.fy-item[data-key^="rec:"]').filter({ hasText: 'Wall-stare' }), recs = (await recCard.textContent().catch(() => '')).replace(/\s+/g, ' ');
  check(`For you: the habit you skip, with a slot to plan it (${recs.slice(0, 140)})`, /Wall-stare/.test(recs) && /done 0 of the last 14 · \d\d:\d\d–\d\d:\d\d is free/.test(recs) && await recCard.locator('button', { hasText: 'Plan it' }).count() === 1);
  await pg.locator('.yd-top').screenshot({ path: OUT + 'todaytop-morning.png' });
  await morning.locator('.tt-steps button').first().click(); await pg.waitForTimeout(400);
  const ms = items.find((x) => x.id === 'morning').steps;
  check(`ticking a step writes it to Tempo (${JSON.stringify(ms && ms.map((x) => x.done))})`, !!ms && ms[0].done === true && ms[1].done === false);

  // Start → Doing now: the name, the time left, of how long — no dial
  await morning.getByRole('button', { name: 'Start · 30 min' }).click(); await pg.waitForTimeout(600);
  check('Start: the routine is running in Tempo', items.find((x) => x.id === 'morning').state === 'running');
  const now = pg.getByRole('region', { name: 'Doing now' });
  await now.waitFor({ timeout: 5000 }).catch(() => {});
  const big = (await now.locator('.yd-big').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(`Doing now: the name, the time left, of how long (${await now.locator('h1').innerText().catch(() => '')} · ${big})`, await now.locator('h1').innerText().catch(() => '') === 'Morning routine' && /^0:30 left of 0:30$/.test(big));
  check('…and no dial anywhere', await pg.locator('.dd, .dd-c').count() === 0);
  check(`…the kicker says what it is (${await now.locator('.yd-nc-top').innerText().catch(() => '')})`, /Doing now/i.test(await now.locator('.yd-nc-top .dv-lab').innerText().catch(() => '')) && /07:32/.test(await now.locator('.yd-nc-range').innerText().catch(() => '')));
  // the calendar: the running block filled up to now, the amber line, a block's tap opens its sheet
  // folded, the day is a bar (PLAN 248; owner, 3 Dec: "remove the day line … the calendar … hiding behind a small text, make
  // it more visible"): the date in a ring of how much is done, how many blocks, what's next; a tap opens the calendar
  const rib = pg.locator('.t3-calbar'), cal = pg.locator('.dc');
  const nx = (await rib.locator('.t3-calw').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(`folded: a bar — the blocks, what's next (${nx})`, /^Your day · \d+ blocks/.test(nx) && /next Deep work \d\d:\d\d/.test(nx) && await rib.getAttribute('aria-expanded') === 'false' && await pg.locator('.t3-strip, .t3-next').count() === 0 && await cal.count() === 0);
  await pg.locator('.yd-col').screenshot({ path: OUT + 'todaytop-cal.png' });
  await rib.click(); await pg.waitForTimeout(200);
  check('the ribbon opens the calendar: the running block, the now line, Reading at 22:00, the fold remembered', await cal.locator('.dc-b[data-s="running"]', { hasText: 'Morning routine' }).count() === 1 && await cal.locator('.dc-now').count() === 1 && await cal.locator('.dc-b', { hasText: 'Reading' }).count() === 1 && await pg.evaluate(() => localStorage.getItem('healthos.day.cal')) === '1' && await rib.getAttribute('aria-expanded') === 'true');
  await pg.locator('.yd-col').screenshot({ path: OUT + 'todaytop-cal-open.png' });
  await cal.locator('.dc-b', { hasText: 'Deep work' }).click(); await pg.waitForTimeout(300);
  check('tap a block: its edit sheet', await pg.getByRole('dialog', { name: 'Edit Deep work' }).count() === 1);
  // custom numbers: type 50 in the length, it's set
  const ln = pg.getByRole('dialog', { name: 'Edit Deep work' }).getByLabel('Length, minutes');
  await ln.fill('50'); await ln.press('Enter'); await pg.waitForTimeout(500);
  check(`a typed length writes it (${items.find((x) => x.id === 'deep').dur_min})`, items.find((x) => x.id === 'deep').dur_min === 50);
  await pg.getByRole('dialog', { name: 'Edit Deep work' }).screenshot({ path: OUT + 'todaytop-edit.png' });
  await pg.getByRole('dialog', { name: 'Edit Deep work' }).getByRole('button', { name: 'Close', exact: true }).click(); await pg.waitForTimeout(200);

  // a long name: two lines at most, nothing spilling
  await pg.locator('.yd-nc').getByRole('button', { name: 'Done', exact: true }).click(); await pg.waitForTimeout(500);
  await pg.clock.setFixedTime(new Date(`${D}T17:02:00`)); await pg.reload(); await pg.waitForSelector('.tt-next');
  await pg.getByRole('region', { name: 'Start next' }).getByRole('button', { name: /^Start · / }).first().click().catch(() => {}); await pg.waitForTimeout(600);
  const fit = await pg.evaluate(() => {
    const h = document.querySelector('.yd-nc h1'), card = document.querySelector('.yd-nc');
    if (!h || !card) return null;
    const lh = parseFloat(getComputedStyle(h).lineHeight), lines = Math.round(h.getBoundingClientRect().height / lh);
    const wide = [...card.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > card.getBoundingClientRect().right + 1).length;
    return { text: h.textContent, lines, wide, fs: parseFloat(getComputedStyle(h).fontSize) };
  });
  check(`a long name sits in two lines, nothing out of the card (${JSON.stringify(fit)})`, !!fit && /Thesis/.test(fit.text) && fit.lines <= 2 && fit.wide === 0 && fit.fs >= 20);
  await pg.locator('.yd-top').screenshot({ path: OUT + 'todaytop-now.png' });
  await pg.locator('.yd-col').screenshot({ path: OUT + 'todaytop-cal-run.png' });
  await pg.locator('.yd-nc').getByRole('button', { name: 'Done', exact: true }).click(); await pg.waitForTimeout(500);

  // 14:10 · nothing running: Start next, the habit skipped most on top
  items.push(row('walk', D, 'Walk', 960, 30, { category: 'health' }));
  await pg.clock.setFixedTime(new Date(`${D}T14:10:00`)); await pg.reload(); await pg.waitForSelector('.tt-next'); await pg.waitForTimeout(500);
  const next = pg.getByRole('region', { name: 'Start next' });
  await next.waitFor({ timeout: 5000 }).catch(() => {});
  const nt = (await next.innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(`14:10: Start next, the one you skip most (${nt.slice(0, 120)})`, /Wall-stare/.test(await next.locator('.tt-title').innerText().catch(() => '')) && /the one you skip most: done 0 of 14/.test(nt));
  check('no morning card after noon', await pg.getByRole('region', { name: 'Your morning' }).count() === 0);
  check('only the card up top: Start, then Swap and Something else', await next.getByRole('button', { name: /^Start · / }).count() === 1 && await next.getByRole('button', { name: /^Swap/ }).count() === 1 && await next.locator('.tt-row').count() === 0);
  await next.getByRole('button', { name: /^Swap/ }).click(); await pg.waitForTimeout(100);
  const rows = await next.locator('.tt-row b').allInnerTexts();
  check(`…then the rest as chips (${rows.join(', ')})`, rows.length >= 2 && rows.includes('Gym') && await next.getByRole('listitem').filter({ hasText: 'Gym' }).count() === 1);
  check('Deep work went by: missed, not offered', !rows.includes('Deep work') && !/Deep work/.test(await next.locator('.tt-title').innerText()));
  const prot = pg.locator('.t3-cell[data-id="p"]'), ariaOf = (c) => c.locator('[aria-label]').first().getAttribute('aria-label');
  check(`protein: behind the line, by how much (${await ariaOf(prot)})`, await prot.getAttribute('data-tone') === 'warn' && /\d+g behind$/.test(await ariaOf(prot)) && await prot.locator('.t3-tb .pc').count() === 1);
  check(`…and the row's head names it (${await pg.locator('.t3-sofar .t3-lab').innerText()})`, /protein \d+g behind/i.test(await pg.locator('.t3-sofar .t3-lab').innerText()));
  const kc0 = pg.locator('.t3-cell[data-id="kcal"]');
  check(`calories: on the line (${await ariaOf(kc0)})`, await kc0.getAttribute('data-tone') === null && /on the line$/.test(await ariaOf(kc0)));
  await next.getByRole('button', { name: /^Swap/ }).click(); await pg.waitForTimeout(100);
  await pg.locator('.yd-top').screenshot({ path: OUT + 'todaytop-next.png' });
  await pg.getByRole('region', { name: 'Today so far' }).screenshot({ path: OUT + 'todaytop-bars.png' });
  // custom numbers where you start something and where you plan it
  await next.getByRole('button', { name: 'Something else' }).click(); await pg.waitForTimeout(200);
  check('Something else: any number of minutes, typed', await pg.getByLabel('Timer, minutes').count() === 1);
  await pg.getByLabel('Timer, minutes').fill('40'); await pg.waitForTimeout(100);
  check('…the typed one is the one chosen', await pg.locator('.ts-lens .min-in[data-on]').count() === 1 && await pg.locator('.ts-lens [aria-checked="true"]').count() === 0);
  await pg.locator('.yd-top').screenshot({ path: OUT + 'todaytop-sheet.png' });
  await next.getByRole('button', { name: 'Close' }).click(); await pg.waitForTimeout(100);
  // quick add (PLAN 250), always there: a name, then any length typed
  const qa = pg.getByRole('textbox', { name: /^Add a task/ });
  await qa.fill('Read'); await pg.waitForTimeout(150);
  await pg.locator('form.qa').getByLabel('How long, minutes').fill('35'); await pg.waitForTimeout(100);
  check(`quick add: a typed length is the one it says (${await pg.locator('.qa-say').innerText()})`, /–/.test(await pg.locator('.qa-say').innerText()) && await pg.locator('form.qa .min-in[data-on]').count() === 1);
  await pg.locator('form.qa').screenshot({ path: OUT + 'todaytop-plan.png' });
  await qa.press('Escape'); await pg.waitForTimeout(100);
  // drag a block to move it (owner: "do 1"): Walk 16:00 → 16:30, on the 5 minutes
  const th = pg.locator('.dc-b', { hasText: 'Walk' });
  await th.evaluate((el) => el.scrollIntoView({ block: 'center' })); // clear of the tab bar
  const tb = await th.boundingBox();
  await pg.mouse.move(tb.x + 40, tb.y + 12); await pg.mouse.down(); await pg.mouse.move(tb.x + 40, tb.y + 24, { steps: 4 }); // the whole day: 0.8 px a minute
  check(`…while dragged it says where it lands (${await th.locator('small').innerText()})`, /^16:1\d–/.test(await th.locator('small').innerText()) && await th.getAttribute('data-drag') !== null);
  await pg.mouse.move(tb.x + 40, tb.y + 12 + 24, { steps: 4 }); await pg.mouse.up(); await pg.waitForTimeout(600);
  check(`drag Walk down half an hour: it starts 16:30 (${items.find((x) => x.id === 'walk').start_min})`, items.find((x) => x.id === 'walk').start_min === 990 && await pg.getByRole('dialog').count() === 0);
  await next.getByRole('button', { name: /^Swap/ }).click(); await next.getByRole('listitem').filter({ hasText: 'Gym' }).click(); await pg.waitForTimeout(200);
  check('…and the list folds away again', await next.locator('.tt-row').count() === 0);
  await next.getByRole('button', { name: /^Swap/ }).click(); await pg.waitForTimeout(100);
  check(`a chip lifts that one into the card, it doesn't start it (${await next.locator('.tt-title').innerText()})`, await next.locator('.tt-title').innerText() === 'Gym' && items.find((x) => x.id === 'gym').state === 'planned' && await next.getByRole('listitem').filter({ hasText: 'Wall-stare' }).count() === 1);
  await next.getByRole('button', { name: 'Start · 1 h' }).click(); await pg.waitForTimeout(600);
  check(`its Start starts that one, at its own length (${items.find((x) => x.id === 'gym').dur_min})`, items.find((x) => x.id === 'gym').state === 'running' && await pg.locator('.yd-nc h1').innerText().catch(() => '') === 'Gym' && items.find((x) => x.id === 'gym').dur_min === 60);
  await pg.locator('.yd-nc').getByRole('button', { name: 'Done', exact: true }).click(); await pg.waitForTimeout(500);

  // Line up (owner: "click on no set time and planned task to make it in order, which is going to start the 1st item, and add the
  // others below it"): Inbox zero (no set time), then Lunch (missed) → Inbox runs now, Lunch right after it
  items.push(row('box', D, 'Inbox zero', null, 20, { category: 'admin' }));
  await pg.reload(); await pg.waitForSelector('.dc'); await pg.waitForTimeout(500);
  await pg.locator('.yd-line-add').getByRole('button', { name: 'Line up' }).click(); await pg.waitForTimeout(200);
  const bar = pg.getByRole('group', { name: 'Line up' });
  check('Line up: a bar asks for the order, the whole day shows', /in the order/.test(await bar.innerText().catch(() => '')) && await pg.locator('.dc[data-open][data-pick]').count() === 1);
  await pg.getByRole('button', { name: 'Inbox zero, no set time: line up' }).click();
  await pg.getByRole('button', { name: /^Lunch, 13:00–13:45, missed: line up/ }).click(); await pg.waitForTimeout(150);
  const bt = (await bar.innerText()).replace(/\s+/g, ' ');
  check(`…each tap gets its number (${bt})`, /1 Inbox zero .*2 Lunch/.test(bt) && await pg.locator('.dc .dc-n').count() === 2 && /Start Inbox zero/.test(bt));
  await pg.locator('.yd-col').screenshot({ path: OUT + 'todaytop-lineup.png' });
  await bar.getByRole('button', { name: /^Start Inbox zero/ }).click(); await pg.waitForTimeout(900);
  const bx = items.find((x) => x.id === 'box'), lu = items.find((x) => x.id === 'lunch');
  check(`…the first starts now, the next one right after (Inbox ${bx.state} · Lunch ${lu.start_min})`, bx.state === 'running' && lu.start_min === 870 && await pg.locator('.yd-nc h1').innerText().catch(() => '') === 'Inbox zero');
  await pg.locator('.yd-nc').getByRole('button', { name: 'Done', exact: true }).click(); await pg.waitForTimeout(500);

  // 16:40 · a big late lunch: calories over, said in numbers, no scolding
  await pg.evaluate((at) => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}');
    s.entries = [...s.entries, { id: 'big', kind: 'food', at, name: 'Burger, fries, shake', grams: 1200, macros: { kcal: 2450, p: 60, c: 280, f: 110 } }];
    localStorage.setItem(k, JSON.stringify(s)); }, new Date(`${D}T16:00:00`).getTime());
  await pg.clock.setFixedTime(new Date(`${D}T16:40:00`)); await pg.reload(); await pg.waitForSelector('.t3-tiles');
  const kc = pg.locator('.t3-cell[data-id="kcal"]');
  check(`calories over: the tile says by how much, no scolding (${await ariaOf(kc)})`, await kc.getAttribute('data-tone') === 'over' && /470 over$/.test(await ariaOf(kc)));

  // PLAN 247 (owner, 2 Dec: "it should ask when ihave gaps in the day what was i doing. i also can just skip it"): a stretch
  // with nothing logged is hatched on the ribbon and asked about under it, one at a time; a chip logs it, Skip never asks again
  // a workout at 12:00–12:30 and Gym, Inbox zero ticked at 14:10 split the day: since 14:15 (asked first, newest), 12:30–14:10, waking to 12:00
  await pg.evaluate(([a, z]) => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}'); s.workouts = [...(s.workouts || []), { id: 'gw', template: 'Push', startedAt: a, endedAt: z }]; localStorage.setItem(k, JSON.stringify(s)); }, [new Date(`${D}T12:00:00`).getTime(), new Date(`${D}T12:30:00`).getTime()]);
  await pg.reload(); await pg.waitForSelector('.t3-day'); await pg.waitForTimeout(400);
  await forYou(pg, 'gap');
  const gapQ = pg.getByRole('group', { name: 'What were you doing' });
  const gq = async () => (await gapQ.locator('.t3-gap-q b').innerText().catch(() => '')).replace(/\s+/g, ' ');
  const g1 = await gq();
  check(`a gap: the newest first, how long, nothing logged; a card in For you, the bar counts it (${g1})`, g1 === 'Since 14:15 · 2 h 25, nothing logged' && /gap/.test(await pg.locator('.t3-calw').innerText()));
  await gapQ.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await pg.locator('.fy').screenshot({ path: OUT + 'todaytop-gap.png' });
  await gapQ.getByRole('button', { name: 'Skip' }).click(); await pg.waitForTimeout(200);
  await pg.reload(); await pg.waitForSelector('.t3-day'); await pg.waitForTimeout(400);
  await forYou(pg, 'gap');
  const g2 = await gq();
  check(`Skip: not asked again, after a reload either; the one before it is next (${g2})`, g2 === '12:30–14:10 · 1 h 40, nothing logged');
  const pick = gapQ.locator('.t3-chip:not(.t3-chip-q)').first(), what = (await pick.innerText().catch(() => '')).trim();
  check(`…with what you usually do, one tap each (${(await gapQ.locator('.t3-chip').allInnerTexts()).join(', ')})`, !!what && await gapQ.getByRole('button', { name: '+ type' }).count() === 1);
  await pick.click(); await pg.waitForTimeout(500);
  const hm = (t) => new Date(t).toTimeString().slice(0, 5);
  const d = (await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test')))).entries.find((e) => e.kind === 'doing' && e.what === what && e.end && hm(e.at) === '12:30');
  check(`a chip logs it: "${what}", 12:30–14:10; then the morning's is next (${d && `${hm(d.at)}–${hm(d.end)}`} · ${await gq()})`, !!d && hm(d.at) === '12:30' && hm(d.end) === '14:10' && /^07:\d\d–12:00/.test(await gq()));

  console.log('errors:', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('CRASH ' + e.message); process.exit(1); });
