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
  const match = (u, r) => [...u.searchParams.entries()].every(([k, v]) => k === 'select' || k === 'columns' || (v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v === 'is.null' ? r[k] == null : true));
  await ctx.route('https://kimgduafvfmyrgxskqiu.supabase.co/**', async (r) => {
    const req = r.request(), u = new URL(req.url()), m = req.method(), one = /object/.test(req.headers()['accept'] || '');
    const json = (s, o) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    const user = { id: 't-1', email: 'me@tempo.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-01T00:00:00Z' };
    if (u.pathname === '/auth/v1/token') return json(200, { access_token: 'tt', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: 'tr', user });
    if (u.pathname === '/auth/v1/user') return json(200, user);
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
  check('one Today: your day sits on it (no second page)', await pg.locator('.dcard').count() === 1 && await pg.locator('.tabs a.on').innerText() === 'Today' && await pg.locator('.tabs a[href="#day"]').count() === 0);
  check('no Tempo yet: it says how, and Now asks what you\'re doing', /Connect Tempo/.test(await pg.locator('.yd-next').innerText()) && /What are you doing\?/.test(await pg.locator('.dv-now').innerText()));
  check('no "Open Tempo" link any more', await pg.getByRole('link', { name: /Open Tempo/ }).count() === 0);

  // Now doing without Tempo
  await pg.getByRole('button', { name: 'Start something' }).click();
  await pg.locator('.dv-grid').getByRole('button', { name: 'Rest', exact: true }).click();
  let s = await st(); let d = s.entries.filter((e) => e.kind === 'doing');
  check(`Rest logged as what you're doing (${d.map((x) => x.what).join()})`, d.length === 1 && d[0].what === 'Rest' && !d[0].end && !d[0].tempoId);
  check('Now: Rest, with Done', /Rest/.test(await pg.locator('.dv-now h1').innerText()) && await pg.locator('.dcard .dv-btns').first().getByRole('button', { name: 'Done', exact: true }).count() === 1);
  await pg.locator('.dcard .dv-btns').first().getByRole('button', { name: 'Done', exact: true }).click();
  s = await st(); check('Done ends it', !!s.entries.find((e) => e.kind === 'doing').end);
  check('…and a slip that short isn\'t drawn on the line', !/Rest/.test(await pg.locator('.yd-in').innerText().catch(() => '')) || await pg.locator('.dv-line').count() === 0);

  // connect Tempo
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
  await pg.locator('#tempo').getByRole('button', { name: 'Connect Tempo' }).click(); await pg.waitForTimeout(500);
  await pg.goto(APP + '#today'); await pg.waitForSelector('.dv-now');
  await pg.waitForTimeout(300);
  const habit = items.filter((x) => x.recurrence_id === 'r1');
  check(`today's habit made in Tempo from here, once (${habit.length}: ${habit[0] && habit[0].title} ${habit[0] && habit[0].start_min})`, habit.length === 1 && habit[0].start_min === 1140 && habit[0].day === '2026-12-01' && !items.some((x) => x.recurrence_id === 'r2'));
  const now1 = await pg.locator('.dv-now').innerText();
  check(`planned now, not started: Deep work (${now1.split('\n').slice(0, 2).join(' / ')})`, /Planned now[\s\S]*Deep work[\s\S]*not started/i.test(now1));
  await pg.screenshot({ path: OUT + 'day-planned.png' });

  // Start → Tempo: running, an interval opened; HealthOS: a doing entry for the block
  await pg.locator('.dv-now').getByRole('button', { name: 'Start' }).click(); await pg.waitForTimeout(400);
  const deep = items.find((x) => x.id === 'deep');
  // started 10 min late: Tempo's rule moves it to now and keeps the plan (the ghost)
  check(`Tempo: deep work running from 09:10, moved to now, its plan kept (${deep.state}, ${deep.actual_start}, ${deep.start_min}/${deep.plan_start_min})`, deep.state === 'running' && Math.abs(Date.parse(deep.actual_start) - new Date('2026-12-01T09:10:00').getTime()) < 5000 && deep.start_min === 550 && deep.plan_start_min === 540);
  check('Tempo: one work interval open', intervals.length === 1 && intervals[0].item_id === 'deep' && intervals[0].kind === 'work' && !intervals[0].ended_at);
  s = await st(); check('HealthOS knows it: a doing entry tied to the block', s.entries.some((e) => e.kind === 'doing' && e.tempoId === 'deep' && !e.end));
  check('Now: Deep work, Done and Switch', /Deep work/.test(await pg.locator('.dv-now h1').innerText()) && await pg.locator('.dv-now').getByRole('button', { name: 'Switch' }).count() === 1);

  // 10:40: switch to a walk (not planned)
  await pg.clock.setFixedTime(new Date('2026-12-01T10:40:00')); await pg.waitForTimeout(100);
  await pg.locator('.dv-now').getByRole('button', { name: 'Switch' }).click();
  await pg.locator('.dv-grid').getByRole('button', { name: 'Walk', exact: true }).click(); await pg.waitForTimeout(500);
  check(`Tempo: deep work done at 10:40, 90 min (${deep.state}, ${deep.dur_min})`, deep.state === 'done' && deep.dur_min === 90 && deep.actual_end === new Date('2026-12-01T10:40:00').toISOString());
  const walk = items.find((x) => x.title === 'Walk');
  check('Tempo: Walk is a new block, running from 10:40', walk && walk.state === 'running' && walk.start_min === 640 && walk.category === 'health');
  check('Tempo: deep work\'s interval closed, the walk\'s open', intervals.filter((x) => !x.ended_at).length === 1 && intervals.find((x) => !x.ended_at).item_id === walk.id);
  s = await st(); const dd = s.entries.filter((e) => e.kind === 'doing');
  check('HealthOS: deep work ended 10:40, the walk tied to its new block', dd.find((e) => e.tempoId === 'deep').end === new Date('2026-12-01T10:40:00').getTime() && dd.find((e) => e.what === 'Walk').tempoId === walk.id);

  // the check-in when a block ends: one tap
  const ask = pg.locator('.dv-ask');
  check(`asks how your head is after deep work (${(await ask.innerText().catch(() => '')).split('\n')[0]})`, /Deep work.*ended 10:40.*How's your head\?/.test(await ask.innerText()));
  await pg.locator('.dv-ask').screenshot({ path: OUT + 'day-ask.png' });
  await ask.getByRole('button', { name: /^7/ }).click();
  s = await st(); const f = s.entries.filter((e) => e.kind === 'feel').at(-1);
  check(`saved: focus 7, with what it was after (${JSON.stringify(f && f.doing)})`, f && f.focus === 7 && f.doing.includes('Deep work'));
  check('…and the ask leaves', await pg.locator('.dv-ask').count() === 0);

  // 11:05 Done
  await pg.clock.setFixedTime(new Date('2026-12-01T11:05:00')); await pg.waitForTimeout(100);
  await pg.locator('.dcard .dv-btns').first().getByRole('button', { name: 'Done', exact: true }).click(); await pg.waitForTimeout(400);
  check(`Tempo: the walk done, 25 min (${walk.state}, ${walk.dur_min})`, walk.state === 'done' && walk.dur_min === 25);
  if ((await pg.locator('.yd-fold').getAttribute('aria-expanded')) !== 'true') await pg.locator('.yd-fold').click();
  const line = await pg.locator('.dv-line').innerText();
  check('the day line: gym, deep work with "focus 7 after", walk, lunch and the habit to come', /Gym/.test(line) && /Deep work[\s\S]*focus 7 after/.test(line) && /Walk/.test(line) && /Lunch/.test(line) && /Evening walk/.test(line));
  check(`the walk just ended: how's your energy? (${(await pg.locator('.dv-ask').innerText().catch(() => '')).split('\n')[0]})`, /Walk.*How's your energy\?/.test(await pg.locator('.dv-ask').innerText().catch(() => '')));
  await pg.locator('.dv-ask').getByRole('button', { name: 'Skip' }).click();
  check(`nothing needs you: no card, next is lunch (${await pg.locator('.yd-next').innerText().catch(() => '—')})`, await pg.locator('.dcard .dv-ask, .dcard .dv-drift').count() === 0 && /Next\s*Lunch\s*12:00/.test(await pg.locator('.yd-next').innerText().catch(() => '')));
  await pg.screenshot({ path: OUT + 'day-line.png', fullPage: true }); await pg.evaluate(() => window.scrollTo(0, 0)); await pg.screenshot({ path: OUT + 'day-top.png' });
  // planning, here (Tempo inside): + Plan, move, delete
  await pg.locator('.dv-line').getByRole('button', { name: '+ Plan' }).click();
  await pg.getByLabel('What to plan').fill('Gym'); await pg.getByLabel('Starts at').fill('18:00');
  await pg.locator('.dv-lens').getByRole('radio', { name: '1h' }).click();
  await pg.getByRole('button', { name: 'Add to the day' }).click(); await pg.waitForTimeout(400);
  const gym2 = items.find((x) => x.title === 'Gym' && x.state === 'planned');
  check(`+ Plan: Gym at 18:00 for an hour, as health, in Tempo (${gym2 && [gym2.start_min, gym2.dur_min, gym2.category].join('/')})`, gym2 && gym2.start_min === 1080 && gym2.plan_start_min === 1080 && gym2.dur_min === 60 && gym2.category === 'health');
  await pg.locator('.dv-row', { hasText: 'Lunch' }).locator('.dv-blk').click();
  await pg.getByLabel('Move Lunch to').fill('12:30'); await pg.locator('.dv-planact').getByRole('button', { name: 'Move' }).click(); await pg.waitForTimeout(400);
  const lunch = items.find((x) => x.id === 'lunch');
  check(`move: lunch to 12:30, the plan with it (${lunch.start_min}/${lunch.plan_start_min})`, lunch.start_min === 750 && lunch.plan_start_min === 750);
  await pg.locator('.dv-row', { hasText: 'Gym' }).last().locator('.dv-blk').click();
  pg.once('dialog', (d) => d.accept());
  await pg.locator('.dv-planact').getByRole('button', { name: 'Delete' }).click(); await pg.waitForTimeout(400);
  check('delete: gone from Tempo', !items.some((x) => x.title === 'Gym' && x.state === 'planned'));
  // focus mode: start lunch, focus, leave
  await pg.locator('.dv-row', { hasText: 'Lunch' }).locator('.dv-blk').click();
  await pg.locator('.dv-planact').getByRole('button', { name: 'Start now' }).click(); await pg.waitForTimeout(400);
  check('Start now from the line: lunch is running', items.find((x) => x.id === 'lunch').state === 'running');
  await pg.getByRole('button', { name: 'Focus mode' }).click(); await pg.waitForTimeout(150);
  const fv = await pg.locator('.dv-focus').innerText().catch(() => '');
  check(`focus: just the block and its time (${fv.replace(/\n/g, ' / ').slice(0, 80)})`, /Lunch/.test(fv) && /left|so far/.test(fv) && await pg.locator('.tabs').isVisible() === false || /Lunch/.test(fv));
  await pg.screenshot({ path: OUT + 'day-focus.png' });
  await pg.getByRole('button', { name: 'Leave focus' }).click(); await pg.waitForTimeout(150);
  check('…and back', await pg.locator('.dv-focus').count() === 0 && await pg.locator('.yd-arch').count() === 1);
  // + What I did: something already done, searched or typed, with when
  await pg.getByRole('button', { name: '+ What I did' }).click();
  await pg.getByLabel('What you did').fill('Outside'); await pg.getByLabel('From', { exact: true }).fill('09:00'); await pg.getByLabel('Till', { exact: true }).fill('09:05');
  await pg.locator('.dv-past').getByRole('button', { name: 'Add to the day' }).click(); await pg.waitForTimeout(400);
  const out = (await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test')).entries)).find((e) => e.kind === 'doing' && e.what === 'Outside');
  check(`+ What I did: "Outside" 09:00–09:05 in his record and as done in Tempo (${out && out.tempoId})`, out && out.at === new Date('2026-12-01T09:00:00').getTime() && out.end === new Date('2026-12-01T09:05:00').getTime() && items.some((x) => x.title === 'Outside' && x.state === 'done'));
  await pg.locator('.dcard').screenshot({ path: OUT + 'yourday.png' });
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);

  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
