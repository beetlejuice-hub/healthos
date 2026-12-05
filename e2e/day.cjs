// Day — the first screen (PLAN 231; owner, 1 Dec: "so i can just use one app … day planning and very easily logging what
// i do … app knows context of what i am doing, and it can add it to how i feel, bpm"). Lands on Day. Without Tempo: Now
// doing logs on its own. With Tempo (a fake that keeps what's written): Start a planned block, Switch to something
// unplanned (a new Tempo block, the first one done), the one-tap check-in when a block ends — saved with what it was —
// and Done. Tempo gets exactly Tempo's own writes.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  // a fake Tempo that keeps its rows
  const row = (id, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day: '2026-12-01', title, category: 'work', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur, state: 'planned', alongside: false, open_ended: false, actual_start: null, actual_end: null, ...extra });
  const items = [row('gym', 'Gym', 420, 60, { state: 'done', category: 'health', actual_start: '2026-12-01T07:00:00', actual_end: '2026-12-01T07:55:00' }), row('deep', 'Deep work', 540, 120), row('lunch', 'Lunch', 720, 45, { category: 'rest' })];
  const intervals = [], writes = [];
  // a daily habit Tempo hasn't made for today (the Tempo app wasn't opened), and one that's off
  const recurrences = [{ id: 'r1', title: 'Evening walk', category: 'health', at_min: 1140, dur_min: 30, pattern: 'daily', weekdays: [], locked: false, active: true, priority: 2 }, { id: 'r2', title: 'Old habit', category: 'work', at_min: 600, dur_min: 30, pattern: 'daily', weekdays: [], locked: false, active: false, priority: 2 }];
  const match = (u, r) => [...u.searchParams.entries()].every(([k, v]) => k === 'select' || k === 'columns' || (v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('in.(') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k])) : v === 'is.null' ? r[k] == null : true));
  await ctx.route('https://kimgduafvfmyrgxskqiu.supabase.co/**', async (r) => {
    const req = r.request(), u = new URL(req.url()), m = req.method(), one = /object/.test(req.headers()['accept'] || '');
    const json = (s, o) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    const user = { id: 't-1', email: 'me@tempo.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-01T00:00:00Z' };
    if (u.pathname === '/auth/v1/token') return json(200, { access_token: 'tt', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: 'tr', user });
    if (u.pathname === '/auth/v1/user') return json(200, user);
    if (u.pathname === '/rest/v1/rpc/apply_reflow') { // Tempo's re-flow write (PLAN 241)
      const b = req.postDataJSON(), at = (id) => items.find((x) => x.id === id);
      (b.moves || []).forEach((x) => at(x.id) && (at(x.id).start_min = x.start)); (b.shrinks || []).forEach((x) => at(x.id) && (at(x.id).dur_min = x.dur)); (b.unplace || []).forEach((id) => at(id) && (at(id).start_min = null));
      writes.push({ t: 'apply_reflow', op: 'rpc', body: b }); return json(200, null);
    }
    const table = u.pathname === '/rest/v1/items' ? items : u.pathname === '/rest/v1/intervals' ? intervals : u.pathname === '/rest/v1/recurrences' ? recurrences : u.pathname === '/rest/v1/recurrence_exceptions' ? [] : null;
    if (!table) return json(404, {});
    if (m === 'GET') return json(200, table.filter((x) => match(u, x)));
    if (m === 'PATCH') { const body = req.postDataJSON(); const hit = table.filter((x) => match(u, x)); hit.forEach((x) => Object.assign(x, body)); writes.push({ t: u.pathname.split('/').pop(), op: 'update', q: u.search, body }); return json(200, hit); }
    if (m === 'POST') { const body = req.postDataJSON(); const add = { id: 'n' + (table.length + 1), ...body }; table.push(add); writes.push({ t: u.pathname.split('/').pop(), op: 'insert', body }); return json(201, one ? add : [add]); }
    if (m === 'DELETE') { const hit = table.filter((x) => match(u, x)); hit.forEach((x) => table.splice(table.indexOf(x), 1)); writes.push({ t: u.pathname.split('/').pop(), op: 'delete', q: u.search }); return json(200, hit); }
    return json(405, {});
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-01T09:10:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('.dcard');
  const KEY = 'healthos.v1:u-test', st = async () => { await pg.waitForTimeout(250); return pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY); };
  check('one Today: your day sits on it (no second page)', await pg.locator('.yd-top').count() === 1 && await pg.locator('.tabs a.on').innerText() === 'Today' && await pg.locator('.tabs a[href="#day"]').count() === 0);
  check('no Tempo yet: it says how, and offers to start something', /Tempo in Settings/i.test(await pg.locator('.yd-col').innerText()) && await pg.locator('.yd-top').getByRole('button', { name: 'Start something' }).count() === 1);
  check('no "Open Tempo" link any more', await pg.getByRole('link', { name: /Open Tempo/ }).count() === 0);

  // Now doing without Tempo
  await pg.getByRole('button', { name: 'Start something' }).click();
  await pg.locator('.dv-grid').getByRole('button', { name: 'Rest', exact: true }).click();
  let s = await st(); let d = s.entries.filter((e) => e.kind === 'doing');
  check(`Rest logged as what you're doing (${d.map((x) => x.what).join()})`, d.length === 1 && d[0].what === 'Rest' && !d[0].end && !d[0].tempoId);
  check(`Doing now: Rest, so far (no end set), with Done (${(await pg.locator('.yd-nc .yd-big').innerText().catch(() => '')).replace(/\s+/g, ' ')})`, await pg.locator('.yd-nc h1').innerText() === 'Rest' && /so far/.test(await pg.locator('.yd-nc .yd-big').innerText()) && await pg.locator('.dcard .dv-btns').first().getByRole('button', { name: 'Done', exact: true }).count() === 1);
  await pg.locator('.dcard .dv-btns').first().getByRole('button', { name: 'Done', exact: true }).click();
  s = await st(); check('Done ends it', !!s.entries.find((e) => e.kind === 'doing').end);

  // connect Tempo
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
  await pg.locator('#tempo').getByRole('button', { name: 'Sign in to Tempo' }).click(); await pg.waitForTimeout(500);
  await pg.goto(APP + '#today'); await pg.waitForSelector('.dv-now');
  await pg.waitForTimeout(300);
  const habit = items.filter((x) => x.recurrence_id === 'r1');
  check(`today's habit made in Tempo from here, once (${habit.length}: ${habit[0] && habit[0].title} ${habit[0] && habit[0].start_min})`, habit.length === 1 && habit[0].start_min === 1140 && habit[0].day === '2026-12-01' && !items.some((x) => x.recurrence_id === 'r2'));
  const next = pg.getByRole('region', { name: 'Start next' }), now1 = (await next.innerText()).replace(/\s+/g, ' ');
  check(`planned now, not started: Deep work first in Start next, 10 min late (${now1.slice(0, 80)})`, await next.locator('.tt-title').innerText() === 'Deep work' && /10 min late/.test(await next.locator('.tt-why').innerText()));
  await pg.screenshot({ path: OUT + 'day-planned.png' });

  // Start → Tempo: running, an interval opened; HealthOS: a doing entry for the block
  // PLAN 238: a timer on every start; PLAN 243 (owner, 2 Dec: "whats the timer for??"): one Start, at its planned length
  check('no Doing now card till something runs', await pg.getByRole('region', { name: 'Doing now' }).count() === 0);
  await next.getByRole('button', { name: 'Start · 2 h' }).click(); await pg.waitForTimeout(400);
  const deep = items.find((x) => x.id === 'deep');
  // started 10 min late: Tempo's rule moves it to now and keeps the plan (the ghost)
  check(`Tempo: deep work running from 09:10, moved to now, its plan kept (${deep.state}, ${deep.actual_start}, ${deep.start_min}/${deep.plan_start_min})`, deep.state === 'running' && Math.abs(Date.parse(deep.actual_start) - new Date('2026-12-01T09:10:00').getTime()) < 5000 && deep.start_min === 550 && deep.plan_start_min === 540);
  check('Tempo: one work interval open', intervals.length === 1 && intervals[0].item_id === 'deep' && intervals[0].kind === 'work' && !intervals[0].ended_at);
  s = await st(); check('HealthOS knows it: a doing entry tied to the block', s.entries.some((e) => e.kind === 'doing' && e.tempoId === 'deep' && !e.end));
  check(`Tempo: the timer is the planned length (${deep.dur_min}, plan ${deep.plan_dur_min})`, deep.dur_min === 120 && deep.plan_dur_min === 120);
  const dc = (await pg.locator('.yd-nc .yd-big').innerText()).replace(/\s+/g, ' ');
  // PLAN 250 (owner, 3 Dec: "keep done, change not finished to break … remove +10 min … remove edit … remove switch"): Done and Break, nothing else
  const ncb = await pg.locator('.yd-nc .dv-btns button').allInnerTexts();
  check('…and Something else under them (PLAN 254)', await pg.locator('.yd-nc .yd-else').innerText() === 'Something else');
  check(`Doing now: Deep work, its time left, just Done / Break (${dc} · ${ncb.join(' | ')})`, await pg.locator('.yd-nc h1').innerText() === 'Deep work' && /^2:00 left of 2:00$/.test(dc) && ncb.join('|') === 'Done|Break' && await pg.locator('.yd-nc').getByRole('button', { name: /^(Switch|Focus|\+10 min|Not finished|Edit)$/ }).count() === 0);
  check(`the timer's ping is set for 11:10 (${JSON.stringify(await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.timer') || 'null')))})`, await pg.evaluate(() => { const t = JSON.parse(localStorage.getItem('healthos.timer') || 'null'); return t && t.title === 'Deep work' && t.at === new Date('2026-12-01T11:10:00').getTime(); }));
  await pg.locator('.yd-nc').screenshot({ path: OUT + 'day-now.png' });

  // 10:40: Done (owner: "if i hit done its done"), then a walk, not planned, from Start something
  await pg.clock.setFixedTime(new Date('2026-12-01T10:40:00')); await pg.waitForTimeout(100);
  await pg.locator('.yd-nc').getByRole('button', { name: 'Done', exact: true }).click(); await pg.waitForTimeout(400);
  check(`Tempo: deep work done at 10:40, 90 min (${deep.state}, ${deep.dur_min})`, deep.state === 'done' && deep.dur_min === 90 && deep.actual_end === new Date('2026-12-01T10:40:00').toISOString());
  check('…and done is done: no piece of it left waiting', !items.some((x) => x.title === 'Deep work' && x.parent_id === 'deep'));
  check('no "How\'s your head?" after the block (owner: "delete ts, just keep the original check in")', await pg.locator('.dv-ask').count() === 0);
  await pg.locator('.yd-top').getByRole('button', { name: /Something else|Start something/ }).first().click();
  await pg.locator('.dv-grid').getByRole('button', { name: 'Walk', exact: true }).click(); await pg.waitForTimeout(500);
  const walk = items.find((x) => x.title === 'Walk');
  check('Tempo: Walk is a new block, running from 10:40', walk && walk.state === 'running' && walk.start_min === 640 && walk.category === 'health');
  check('Tempo: deep work\'s interval closed, the walk\'s open', intervals.filter((x) => !x.ended_at).length === 1 && intervals.find((x) => !x.ended_at).item_id === walk.id);
  s = await st(); const dd = s.entries.filter((e) => e.kind === 'doing');
  check('HealthOS: deep work ended 10:40, the walk tied to its new block', dd.find((e) => e.tempoId === 'deep').end === new Date('2026-12-01T10:40:00').getTime() && dd.find((e) => e.what === 'Walk').tempoId === walk.id);

  // 11:05 Done
  await pg.clock.setFixedTime(new Date('2026-12-01T11:05:00')); await pg.waitForTimeout(100);
  await pg.locator('.dcard .dv-btns').first().getByRole('button', { name: 'Done', exact: true }).click(); await pg.waitForTimeout(400);
  check(`Tempo: the walk done, 25 min (${walk.state}, ${walk.dur_min})`, walk.state === 'done' && walk.dur_min === 25);
  // the day under the card (PLAN 248): a bar — what's done, what's next; a tap opens the calendar, with what's done
  const folded = (await pg.locator('.t3-calw').innerText()).replace(/\s+/g, ' ');
  check(`the day, folded: a bar, what's done and next (${folded})`, /3 done/.test(folded) && /next /.test(folded) && await pg.locator('.dc').count() === 0);
  await pg.locator('.t3-calbar').click(); await pg.waitForTimeout(200);
  const line = await pg.locator('.yd-col').innerText();
  check(`the day, open: done behind you (deep work, walk, one more), lunch and the evening in the calendar (${line.replace(/\n/g, ' / ').slice(0, 160)})`, /✓ 1 more/.test(line) && /✓ Deep work/.test(line) && /✓ Walk/.test(line) && await pg.locator('.dc-b', { hasText: 'Lunch' }).count() === 1 && await pg.locator('.dc-b', { hasText: 'Evening walk' }).count() === 1);
  check(`the walk ended: no block ask, Start next offers what's next (${(await next.innerText()).replace(/\n/g, ' / ').slice(0, 60)})`, await pg.locator('.dv-ask').count() === 0 && await next.locator('.tt-title').count() === 1 && await pg.locator('.yd-nc').count() === 0);
  await pg.screenshot({ path: OUT + 'day-line.png', fullPage: true }); await pg.evaluate(() => window.scrollTo(0, 0)); await pg.screenshot({ path: OUT + 'day-top.png' });
  // planning, here (Tempo inside): quick add (PLAN 250, Tempo's smart line), move, delete
  // quick add: a few letters bring up the tasks like it; picking one fills in its name and length (owner: "it brings up similar
  // of theres any, if i select it prefills data i can change")
  await pg.getByRole('textbox', { name: /^Add a task/ }).fill('lun tmr'); await pg.waitForTimeout(150);
  const likes = await pg.locator('.qa-like [role=option] b').allInnerTexts();
  check(`…a few letters: the tasks like it (${likes.join(', ')})`, likes.includes('Lunch'));
  await pg.locator('.qa-like [role=option]', { hasText: 'Lunch' }).first().click(); await pg.waitForTimeout(150);
  const said = await pg.locator('.qa-say').innerText();
  check(`…picked: its name, the day typed kept (${said})`, /^Lunch · .* · tomorrow/.test(said));
  await pg.locator('form.qa').screenshot({ path: OUT + 'day-quickadd.png' });
  await pg.getByRole('textbox', { name: /^Add a task/ }).press('Escape');
  await pg.getByRole('textbox', { name: /^Add a task/ }).fill('Gym 1h at 18:00');
  const say = await pg.locator('.qa-say').innerText().catch(() => '');
  check(`quick add reads the line: Gym, 18:00–19:00, today (${say})`, /^Gym · 18:00–19:00 · today/.test(say));
  await pg.locator('.qa').getByRole('button', { name: 'Add', exact: true }).click(); await pg.waitForTimeout(400);
  const gym2 = items.find((x) => x.title === 'Gym' && x.state === 'planned');
  check(`quick add: Gym at 18:00 for an hour, as health, in Tempo (${gym2 && [gym2.start_min, gym2.dur_min, gym2.category].join('/')})`, gym2 && gym2.start_min === 1080 && gym2.plan_start_min === 1080 && gym2.dur_min === 60 && gym2.category === 'health');
  // PLAN 243: a tap on a block opens the edit sheet (Tempo's 1A): Starts → its time → Put it there
  const sheet = pg.locator('section.es');
  await pg.locator('.dc-b', { hasText: 'Lunch' }).click();
  await sheet.getByRole('group', { name: 'Starts' }).getByRole('button', { name: '12:00' }).click();
  await sheet.getByLabel('Starts at').fill('12:30'); await sheet.getByRole('button', { name: 'Put it there' }).click(); await pg.waitForTimeout(400);
  if (await sheet.count()) await sheet.locator('.es-x').click();
  const lunch = items.find((x) => x.id === 'lunch');
  check(`move: lunch to 12:30, the plan with it (${lunch.start_min}/${lunch.plan_start_min})`, lunch.start_min === 750 && lunch.plan_start_min === 750);
  await pg.screenshot({ path: OUT + 'day-plan.png', fullPage: true });
  // the calendar is the whole day (open since the ribbon tap above): 18:00 is in it
  await pg.getByRole('button', { name: /^Gym, 18:00–19:00: edit/ }).click();
  pg.once('dialog', (d) => d.accept());
  await sheet.getByRole('button', { name: 'Delete' }).click(); await pg.waitForTimeout(400);
  check('delete: gone from Tempo', !items.some((x) => x.title === 'Gym' && x.state === 'planned'));
  // focus mode: start lunch, focus, leave
  await pg.locator('.dc-b', { hasText: 'Lunch' }).click();
  await sheet.getByRole('group', { name: 'Do it' }).getByRole('button', { name: 'Start' }).click(); await pg.waitForTimeout(400);
  const L = items.find((x) => x.id === 'lunch');
  check('Start from the sheet, with its timer: lunch is running', L.state === 'running' && L.dur_min === 45);
  // PLAN 238: everything a running task needs — a break and back, more time, "I started earlier"
  await pg.locator('.yd-nc').getByRole('button', { name: 'Break, 10 min' }).click(); await pg.waitForTimeout(300);
  const brk = intervals.find((x) => x.item_id === 'lunch' && x.kind === 'break' && !x.ended_at);
  check(`Break: a 10-min break opened in Tempo, the work closed (${brk && brk.planned_min})`, brk && brk.planned_min === 10 && !intervals.some((x) => x.item_id === 'lunch' && x.kind === 'work' && !x.ended_at));
  check(`…Doing now says so, with Back to it (${await pg.locator('.yd-nc-top .dv-lab').innerText().catch(() => '')})`, /^On a break · 0 of 10 min$/i.test(await pg.locator('.yd-nc-top .dv-lab').innerText().catch(() => '')) && await pg.locator('.yd-nc').getByRole('button', { name: 'Back to it' }).count() === 1);
  await pg.locator('.yd-top').screenshot({ path: OUT + 'day-break.png' });
  const kw = await pg.evaluate(() => { const k = document.querySelector('.yd-nc-top .dv-lab'); return k ? [Math.round(k.getBoundingClientRect().height), k.scrollWidth, k.clientWidth] : null; });
  check(`…on one line, not cut (${kw})`, !!kw && kw[0] < 20 && kw[1] <= kw[2]);
  await pg.locator('.yd-nc').getByRole('button', { name: 'Back to it' }).click(); await pg.waitForTimeout(300);
  check('Back: the break closed, work open again', !intervals.some((x) => x.item_id === 'lunch' && x.kind === 'break' && !x.ended_at) && intervals.some((x) => x.item_id === 'lunch' && x.kind === 'work' && !x.ended_at));
  const more = async () => { await sheet.locator('.es-more').getByRole('button', { name: /^(Notes|More)/ }).click(); };
  // the task's name opens its edit sheet (owner: "if i click on name of task it should bring up edit")
  await pg.locator('.yd-nc').getByRole('button', { name: 'Lunch: edit' }).click(); await more();
  await pg.locator('.ts').getByRole('group', { name: 'More time' }).getByRole('button', { name: '+15m' }).click(); await pg.waitForTimeout(300);
  check(`+15 min: the timer is 60 (${L.dur_min})`, L.dur_min === 60);
  await pg.locator('.ts').getByRole('group', { name: 'Started earlier' }).getByRole('button', { name: '−10m' }).click(); await pg.waitForTimeout(300);
  check(`started 10 min earlier: 10:55 (${L.actual_start})`, L.actual_start === new Date('2026-12-01T10:55:00').toISOString());
  await pg.locator('.ts').screenshot({ path: OUT + 'day-sheet-running.png' }).catch(() => {});
  await sheet.locator('.es-x').click();
  // Done at 11:35: done is done, nothing left waiting
  await pg.clock.setFixedTime(new Date('2026-12-01T11:35:00')); await pg.waitForTimeout(150);
  await pg.locator('.yd-nc').getByRole('button', { name: 'Done', exact: true }).click(); await pg.waitForTimeout(400);
  check(`Done: lunch done, no rest piece (${L.state})`, L.state === 'done' && !items.some((x) => x.title === 'Lunch' && x.parent_id === 'lunch' && x.state === 'planned'));
  // a 2nd run: open the done lunch, Continue
  await pg.locator('.yd-past .yd-pd', { hasText: 'Lunch' }).first().click(); await more();
  await pg.locator('.ts').getByRole('button', { name: /^Continue · 2nd run/ }).click(); await pg.waitForTimeout(400);
  if (await sheet.count()) await sheet.locator('.es-x').click();
  const run2 = items.find((x) => x.title === 'Lunch' && x.state === 'running');
  check(`Continue: a 2nd run, running now, a piece of the same task (${run2 && [run2.parent_id, run2.start_min].join('/')})`, run2 && run2.parent_id === 'lunch' && run2.start_min === 695);
  check(`…Doing now says 2nd run (${await pg.locator('.yd-nc-top .dv-lab').innerText().catch(() => '')})`, /^Doing now · 2nd run$/i.test(await pg.locator('.yd-nc-top .dv-lab').innerText().catch(() => '')));
  await pg.clock.setFixedTime(new Date('2026-12-01T11:50:00')); await pg.waitForTimeout(150);
  await pg.locator('.yd-nc').getByRole('button', { name: 'Done', exact: true }).click(); await pg.waitForTimeout(400);
  // fix times on a done block
  await pg.locator('.yd-past .yd-pd', { hasText: 'Lunch' }).last().click(); await more();
  await pg.locator('.ts').getByRole('button', { name: 'Fix times' }).click();
  await pg.getByLabel('It started at').fill('11:36'); await pg.getByLabel('It ended at').fill('11:48');
  await pg.locator('.ts form').getByRole('button', { name: 'Save' }).click(); await pg.waitForTimeout(400);
  if (await sheet.count()) await sheet.locator('.es-x').click();
  check(`Fix times: 11:36–11:48, 12 min, its tracked time one stretch (${run2.actual_start} ${run2.dur_min})`, run2.actual_start === new Date('2026-12-01T11:36:00').toISOString() && run2.actual_end === new Date('2026-12-01T11:48:00').toISOString() && run2.dur_min === 12 && intervals.filter((x) => x.item_id === run2.id).length === 1);
  // started by mistake: undo
  await pg.locator('.yd-top').getByRole('button', { name: /Something else|Start something|Switch/ }).first().click();
  await pg.locator('.dv-grid').getByRole('button', { name: 'Admin', exact: true }).click(); await pg.waitForTimeout(400);
  const adm = items.find((x) => x.title === 'Admin');
  check(`a new task gets the timer picked (25 min default) (${adm && adm.dur_min})`, adm && adm.state === 'running' && adm.dur_min === 25);
  await pg.locator('.yd-nc').getByRole('button', { name: 'Admin: edit' }).click(); await more();
  await pg.locator('.ts').getByRole('button', { name: 'Undo start' }).click(); await pg.waitForTimeout(400);
  if (await sheet.count()) await sheet.locator('.es-x').click();
  s = await st();
  check('Undo start: back to planned, its tracked time and record gone', adm.state === 'planned' && !adm.actual_start && !intervals.some((x) => x.item_id === adm.id) && !s.entries.some((e) => e.kind === 'doing' && e.tempoId === adm.id));
  await pg.evaluate(() => window.scrollTo(0, 0)); await pg.screenshot({ path: OUT + 'day-top2.png' });
  // focus: start what the Now card offers, then focus
  await pg.locator('.yd-top .dv-btns .pill-btn.hi').first().click(); await pg.waitForTimeout(400);
  const focusOn = (items.find((x) => x.state === 'running') || {}).title || '';
  await pg.getByRole('button', { name: 'Focus mode' }).click(); await pg.waitForTimeout(150);
  const fv = await pg.locator('.dv-focus').innerText().catch(() => '');
  check(`focus: just the block and its time (${fv.replace(/\n/g, ' / ').slice(0, 80)})`, !!focusOn && fv.includes(focusOn) && /left|so far/.test(fv));
  await pg.screenshot({ path: OUT + 'day-focus.png' });
  await pg.getByRole('button', { name: 'Leave focus' }).click(); await pg.waitForTimeout(150);
  check('…and back', await pg.locator('.dv-focus').count() === 0 && await pg.getByRole('region', { name: 'Doing now' }).count() === 1);
  // What I did (PLAN 255: no button with Tempo on — an empty stretch already gone by on the calendar is the way in)
  await pg.locator('.dc-was').first().click();
  await pg.getByLabel('What you did').fill('Outside'); await pg.getByLabel('From', { exact: true }).fill('09:00'); await pg.getByLabel('Till', { exact: true }).fill('09:05');
  await pg.locator('.dv-past').getByRole('button', { name: 'Add to the day' }).click(); await pg.waitForTimeout(400);
  const out = (await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test')).entries)).find((e) => e.kind === 'doing' && e.what === 'Outside');
  check(`+ What I did: "Outside" 09:00–09:05 in his record and as done in Tempo (${out && out.tempoId})`, out && out.at === new Date('2026-12-01T09:00:00').getTime() && out.end === new Date('2026-12-01T09:05:00').getTime() && items.some((x) => x.title === 'Outside' && x.state === 'done'));
  await pg.locator('.yd-top').screenshot({ path: OUT + 'yourday.png' });
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);

  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
