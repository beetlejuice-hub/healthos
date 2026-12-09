// Habits and the day, in Settings (PLAN 236; owner, 1 Dec: "pls move all the habits and setting from it to here"). A fake
// Tempo that keeps its rows: his habits listed as Tempo has them (an ended and an inactive one not), a new one added (and
// today's block made at once), one changed (the habit and today's planned copy move; a copy already done stays), one
// ended (today's planned copy goes, the past stays), and the day's settings saved to Tempo's settings row.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  const rec = (id, title, at, dur, extra = {}) => ({ id, user_id: 't-1', title, category: 'health', at_min: at, dur_min: dur, pattern: 'daily', weekdays: [], locked: false, active: true, priority: 2, until_day: null, from_day: null, notes: null, ...extra });
  const recurrences = [rec('r1', 'Evening walk', 1140, 30), rec('r2', 'Stretch', 450, 15, { pattern: 'weekly', weekdays: [1, 2, 4] }), rec('r3', 'Read', 1290, 30, { category: 'rest' }),
    rec('r4', 'Old habit', 600, 30, { active: false }), rec('r5', 'Ended habit', 600, 30, { until_day: '2026-11-20' })];
  const item = (id, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day: '2026-12-01', title, category: 'health', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur, state: 'planned', alongside: false, open_ended: false, actual_start: null, actual_end: null, recurrence_id: null, ...extra });
  const items = [item('i-walk', 'Evening walk', 1140, 30, { recurrence_id: 'r1' }), item('i-stretch', 'Stretch', 450, 15, { recurrence_id: 'r2', state: 'done' }), item('i-read', 'Read', 1290, 30, { recurrence_id: 'r3', category: 'rest' }),
    item('i-read-y', 'Read', 1290, 30, { recurrence_id: 'r3', day: '2026-11-30', state: 'done' }), item('i-walk-y', 'Evening walk', 1140, 30, { recurrence_id: 'r1', day: '2026-11-29', state: 'done' })];
  const categories = [{ key: 'work', label: 'Work', color: '#7fd1b9', sort: 0 }, { key: 'health', label: 'Health', color: '#ffd166', sort: 1 }, { key: 'rest', label: 'Rest', color: '#b4bccb', sort: 2 }];
  const settings = [{ user_id: 't-1', day_start_min: 420, plan_end_min: 1320, buffer_min: 60, break_budget_min: 60, pom_work_min: 25, pom_break_min: 5, rules: '' }];
  const writes = [];
  const match = (u, r) => [...u.searchParams.entries()].every(([k, v]) => ['select', 'columns', 'order', 'on_conflict'].includes(k) ? true
    : v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('in.(') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k])) : v.startsWith('gte.') ? String(r[k]) >= v.slice(4) : v.startsWith('lte.') ? String(r[k]) <= v.slice(4)
    : v === 'is.null' ? r[k] == null : v === 'not.is.null' ? r[k] != null : true);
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
    const t = u.pathname.split('/').pop();
    const table = { items, recurrences, categories, settings, intervals: [], recurrence_exceptions: [] }[t];
    if (!table) return json(404, {});
    if (m === 'GET') { const rows = table.filter((x) => match(u, x)); return one ? (rows.length ? json(200, rows[0]) : r.fulfill({ status: 406, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST116', message: 'no rows' }) })) : json(200, rows); }
    if (m === 'PATCH') { const body = req.postDataJSON(); const hit = table.filter((x) => match(u, x)); hit.forEach((x) => Object.assign(x, body)); writes.push({ t, op: 'update', q: decodeURIComponent(u.search), body }); return json(200, hit); }
    if (m === 'POST') {
      const body = req.postDataJSON();
      if (t === 'settings') { Object.assign(settings[0], body); writes.push({ t, op: 'upsert', body }); return json(201, one ? settings[0] : [settings[0]]); }
      const add = { id: 'n' + (table.length + 1), state: 'planned', active: true, ...body }; table.push(add); writes.push({ t, op: 'insert', body }); return json(201, one ? add : [add]);
    }
    if (m === 'DELETE') { const hit = table.filter((x) => match(u, x)); hit.forEach((x) => table.splice(table.indexOf(x), 1)); writes.push({ t, op: 'delete', q: decodeURIComponent(u.search) }); return json(200, hit); }
    return json(405, {});
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-01T09:10:00') }); // a Tuesday
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  check('not connected: no habits card', await pg.locator('#habits').count() === 0);
  await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
  await pg.locator('#tempo').getByRole('button', { name: 'Sign in to Tempo' }).click();
  await pg.waitForSelector('#habits .th-row', { timeout: 5000 }).catch(() => {});
  const H = pg.locator('#habits');
  const rows = await H.locator('.th-row').evaluateAll((l) => l.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
  check(`his habits, by time, as Tempo has them; not the off or ended ones (${rows.join(' | ')})`, rows.length === 3 && /^Stretch 07:30 · 15 min · Mon, Tue, Thu/.test(rows[0]) && /done 1× this week/.test(rows[0]) && /^Evening walk 19:00 · 30 min · every day done 1× this week/.test(rows[1]) && /^Read 21:30 · 30 min · every day/.test(rows[2]));
  await H.screenshot({ path: OUT + 'habits-list.png' });

  // add: weekdays at 12:30, 20 min, Health — and today's block at once (a Tuesday)
  await H.getByRole('button', { name: '+ New habit' }).click();
  await H.getByLabel('Habit name').fill('Lunch walk');
  await H.getByLabel('Time', { exact: true }).fill('12:30');
  await H.getByLabel('Length').selectOption('20');
  await H.getByRole('group', { name: 'How often' }).getByRole('button', { name: 'Weekdays' }).click();
  await H.locator('.th-form').screenshot({ path: OUT + 'habits-new.png' });
  await H.getByRole('button', { name: 'Add habit' }).click(); await pg.waitForTimeout(600);
  const made = recurrences.find((x) => x.title === 'Lunch walk');
  check(`added to Tempo, starting today (${JSON.stringify(made && { at: made.at_min, dur: made.dur_min, p: made.pattern, from: made.from_day, cat: made.category })})`, made && made.at_min === 750 && made.dur_min === 20 && made.pattern === 'weekdays' && made.from_day === '2026-12-01' && made.category === 'health' && made.user_id === 't-1');
  const copy = items.filter((x) => x.recurrence_id === made.id);
  check(`today's block made at once (${copy.length}, ${copy[0] && copy[0].start_min})`, copy.length === 1 && copy[0].start_min === 750 && copy[0].day === '2026-12-01');
  check('listed', /Lunch walk 12:30 · 20 min · weekdays/.test((await H.innerText()).replace(/\s+/g, ' ')));

  // change Stretch (today's copy is done) and Read (today's copy planned): Read to 22:00, 45 min
  await H.getByRole('button', { name: 'Change Read' }).click();
  await H.getByLabel('Time', { exact: true }).fill('22:00'); await H.getByLabel('Length').selectOption('45');
  await H.getByRole('button', { name: 'Save' }).click(); await pg.waitForTimeout(600);
  const r3 = recurrences.find((x) => x.id === 'r3'), readToday = items.find((x) => x.id === 'i-read'), readY = items.find((x) => x.id === 'i-read-y');
  check(`the habit moved (${r3.at_min}, ${r3.dur_min})`, r3.at_min === 1320 && r3.dur_min === 45);
  check(`today's planned copy moved, plan too (${readToday.start_min}/${readToday.plan_start_min}, ${readToday.dur_min})`, readToday.start_min === 1320 && readToday.plan_start_min === 1320 && readToday.dur_min === 45);
  check(`yesterday's (done) stays as it happened (${readY.start_min})`, readY.start_min === 1290 && readY.dur_min === 30);
  const upd = writes.find((w) => w.t === 'items' && w.op === 'update');
  check(`only copies from today on that are still planned (${upd && upd.q})`, upd && /recurrence_id=eq\.r3/.test(upd.q) && /day=gte\.2026-12-01/.test(upd.q) && /state=eq\.planned/.test(upd.q));

  // end Evening walk: today's planned copy goes, the past stays, it leaves the list
  await H.getByRole('button', { name: 'Change Evening walk' }).click();
  await H.getByRole('button', { name: 'End this habit…' }).click();
  await H.getByRole('button', { name: 'End it from today' }).click(); await pg.waitForTimeout(600);
  const r1 = recurrences.find((x) => x.id === 'r1');
  check(`ended: its last day is yesterday (${r1.until_day})`, r1.until_day === '2026-11-30');
  check('today\'s planned copy gone, the past kept', !items.some((x) => x.id === 'i-walk') && items.some((x) => x.id === 'i-walk-y'));
  check('off the list', !/Evening walk/.test(await H.innerText()));

  // the day's settings
  const D = pg.getByRole('generic', { name: 'Your day' }).or(pg.locator('.th-day'));
  await D.getByLabel('Day starts').fill('06:45'); await D.getByLabel('Free time to keep').fill('45'); await D.getByLabel('Your rules').fill('No phone before 10\nGym before work');
  await D.getByRole('button', { name: 'Save' }).click(); await pg.waitForTimeout(500);
  check(`saved to Tempo's settings (${JSON.stringify(settings[0])})`, settings[0].day_start_min === 405 && settings[0].buffer_min === 45 && settings[0].rules === 'No phone before 10\nGym before work' && settings[0].plan_end_min === 1320);
  check('says Saved', /Saved/.test(await D.innerText()));
  await D.screenshot({ path: OUT + 'habits-day.png' });
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);
  console.log('errors: ' + JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
