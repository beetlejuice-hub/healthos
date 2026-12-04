// Missed, the rollover, reminders, planning tomorrow and the week (PLAN 240 items 4–5; owner, 2 Dec: "do 4"). A fake
// Tempo that keeps its rows, at 11:00: Thesis (09:00) and Stretch (10:00) were never started — red, answered in a tap; the
// 08:00 call is fixed (an event: never missed); Email Anna was left planned yesterday and an errand on Sunday (the
// rollover); a habit's copy from yesterday isn't (tomorrow has its own). Reminders: rent is due, the dentist is at 15:00,
// oats on Thursday. + Reminder makes one for tomorrow, quick add a block on Saturday; the day arrows show the days ahead (PLAN 250).
const { chromium, APP, OUT, handle, forYou } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  const D = '2026-12-02';
  const row = (id, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day: D, title, category: 'work', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur, state: 'planned', alongside: false, open_ended: false, locked: false, actual_start: null, actual_end: null, recurrence_id: null, parent_id: null, ...extra });
  // a Thursday-only habit (Gym 07:00): not today (Wed), there tomorrow when the arrow shows it (PLAN 250)
  const RECS = [{ id: 'h1', title: 'Gym', category: 'health', at_min: 420, dur_min: 60, pattern: 'weekly', weekdays: [4], active: true, locked: false, priority: 2 }];
  const items = [
    row('thesis', 'Thesis', 540, 60), row('stretch', 'Stretch', 600, 15, { category: 'health' }), row('call', 'Team call', 480, 30, { locked: true }), row('lunch', 'Lunch', 780, 40, { category: 'food' }),
    row('anna', 'Email Anna', 840, 20, { day: '2026-12-01' }), row('errand', 'Post office', 600, 30, { day: '2026-11-29' }), row('hab', 'Gym', 420, 60, { day: '2026-12-01', recurrence_id: 'h1' }),
    row('fri', 'Long run', 480, 60, { day: '2026-12-04', category: 'health' }), row('old', 'Old done', 600, 30, { day: '2026-12-01', state: 'done' }),
  ];
  const reminders = [
    { id: 'rent', user_id: 't-1', text: 'Pay rent', day: D, time_min: null, done_at: null }, { id: 'dent', user_id: 't-1', text: 'Dentist', day: D, time_min: 900, done_at: null },
    { id: 'oats', user_id: 't-1', text: 'Buy oats', day: '2026-12-03', time_min: null, done_at: null }, { id: 'gone', user_id: 't-1', text: 'Ticked one', day: D, time_min: null, done_at: '2026-12-02T08:00:00Z' },
  ];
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
    if (m === 'POST') { const body = req.postDataJSON(); const add = { id: 'n' + (table.length + 1), alongside: false, open_ended: false, recurrence_id: null, parent_id: null, done_at: null, ...body }; table.push(add); writes.push({ t, op: 'insert', body }); return json(201, one ? add : [add]); }
    return json(405, {});
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date(`${D}T11:00:00`) });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('.dcard');
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
  await pg.locator('#tempo').getByRole('button', { name: 'Sign in to Tempo' }).click(); await pg.waitForTimeout(500);
  await pg.goto(APP + '#today'); await pg.locator('.t3-calbar').click(); // PLAN 248: the day's bar opens the calendar, missed ones in it
  await pg.waitForSelector('.yd-pm'); await pg.waitForTimeout(400);
  const it = (id) => items.find((x) => x.id === id), rm = (id) => reminders.find((x) => x.id === id);
  // PLAN 243: missed sit in red on "Behind you"; a tap opens the edit sheet with Do it now / I did it / Drop and Tomorrow
  const miss = pg.locator('.yd-past'), sheet = pg.locator('section.es');
  const rows = async () => (await miss.locator('.yd-pm').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')))).map((a) => /^Missed: (.*?),/.exec(a)[1]);
  const pm = (title) => miss.locator('.yd-pm', { hasText: title });
  const open = async (title) => { await pm(title).click(); await sheet.waitFor(); };
  const shut = async () => { await pg.waitForTimeout(400); if (await sheet.count()) await sheet.locator('.es-x').click(); };

  // Missed: today's latest first, then the rollover; the fixed call, the habit's copy and done ones left out
  check('missed 4: two in view, 2 more a tap away', await miss.getByRole('button', { name: '2 more missed ›' }).count() === 1);
  check(`…the two latest, the rest a tap away (${JSON.stringify(await rows())})`, JSON.stringify(await rows()) === '["Stretch","Thesis"]');
  await miss.getByRole('button', { name: '2 more missed ›' }).click();
  check(`…then yesterday's and Sunday's leftovers (${JSON.stringify(await rows())})`, JSON.stringify(await rows()) === '["Stretch","Thesis","Email Anna","Post office"]' && /yesterday 14:00/.test(await pm('Email Anna').innerText()));
  check(`…Thesis says when it was (${await pm('Thesis').getAttribute('aria-label')})`, /was 09:00/.test(await pm('Thesis').getAttribute('aria-label')));
  await pg.screenshot({ path: OUT + 'dayplan-missed.png' });

  await open('Thesis'); await sheet.getByRole('button', { name: 'I did it' }).click(); await shut();
  check(`I did it: Thesis done (${it('thesis').state})`, it('thesis').state === 'done');
  await open('Stretch'); await sheet.getByRole('button', { name: 'Drop' }).click(); await shut();
  check(`Drop: Stretch skipped (${it('stretch').state})`, it('stretch').state === 'skipped');
  if (!(await pm('Post office').count())) await miss.getByRole('button', { name: /more missed/ }).click().catch(() => {});
  await open('Post office'); await sheet.getByRole('button', { name: 'Tomorrow' }).click(); await shut();
  check(`Tomorrow: Sunday's errand → tomorrow, no set time (${it('errand').day} ${it('errand').start_min})`, it('errand').day === '2026-12-03' && it('errand').start_min === null);
  await open('Email Anna'); await sheet.getByRole('button', { name: 'Do it now' }).click(); await shut();
  check(`Do it now: yesterday's Email Anna runs today from 11:00 (${it('anna').day} ${it('anna').start_min} ${it('anna').state})`, it('anna').day === D && it('anna').start_min === 660 && it('anna').state === 'running');
  check('…and Missed is gone', await pg.locator('.yd-pm').count() === 0);

  // reminders: due rent and the dentist later today; ticked, moved
  await forYou(pg, 'reminders'); // PLAN 248: today's reminders are a For you card
  const rem = pg.locator('.yd-rem');
  check(`Reminders: rent and the dentist at 15:00 (${(await rem.innerText()).replace(/\s+/g, ' ')})`, JSON.stringify(await rem.locator('b').allInnerTexts()) === '["Pay rent","Dentist"]' && /today · 15:00/.test(await rem.innerText()));
  const pushes = await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.remind') || '[]'));
  check(`…a push for the dentist at 15:00 and for Thursday's oats at the day's start (${pushes.map((p) => p.text).join(', ')})`, pushes.some((p) => p.text === 'Dentist' && new Date(p.at).getHours() === 15) && pushes.some((p) => p.text === 'Buy oats'));
  await rem.getByRole('button', { name: 'Done: Pay rent' }).click(); await pg.waitForTimeout(400);
  check(`✓ ticks it in Tempo (${rm('rent').done_at})`, !!rm('rent').done_at && JSON.stringify(await rem.locator('b').allInnerTexts()) === '["Dentist"]');
  await rem.getByRole('button', { name: 'Tomorrow' }).click(); await pg.waitForTimeout(400);
  check(`Tomorrow moves it (${rm('dent').day})`, rm('dent').day === '2026-12-03' && await pg.locator('.yd-rem').count() === 0);

  // + Reminder: one for tomorrow; quick add: a block on Saturday (PLAN 250)
  await pg.locator('.yd-line-add').getByRole('button', { name: '+ Reminder' }).click();
  const form = pg.locator('.dv-planform');
  await form.getByRole('radio', { name: 'Reminder' }).click();
  await form.getByLabel('Remind me to').fill('e2e call mum');
  await form.getByRole('button', { name: 'Tomorrow' }).click(); await form.locator('.yd-loose').click();
  await form.getByRole('button', { name: 'Remind me tomorrow' }).click(); await pg.waitForTimeout(400);
  const mum = reminders.find((x) => x.text === 'e2e call mum');
  check(`a reminder for tomorrow, no time (${mum && `${mum.day} ${mum.time_min}`})`, !!mum && mum.day === '2026-12-03' && mum.time_min === null);
  const qa = pg.locator('.qa');
  await pg.getByRole('textbox', { name: /^Add a task/ }).fill('e2e swim 1h at 07:30');
  await qa.getByLabel('Day', { exact: true }).fill('2026-12-05');
  await qa.getByRole('button', { name: 'Add', exact: true }).click(); await pg.waitForTimeout(400);
  const swim = items.find((x) => x.title === 'e2e swim');
  check(`a block on Saturday 07:30, an hour (${swim && `${swim.day} ${swim.start_min} ${swim.dur_min}`})`, !!swim && swim.day === '2026-12-05' && swim.start_min === 450 && swim.dur_min === 60);

  // the next days, one arrow at a time (PLAN 250; owner: "for next days i should be able to click a small arrow and it
  // should show the next day. tempo app had it nailed"): tomorrow's reminders and plan, then Friday's run, Saturday's swim
  const nav = pg.getByRole('group', { name: 'Which day' }).first();
  const body = async () => (await pg.locator('.t3-calbody').innerText()).replace(/\s+/g, ' ');
  await nav.getByRole('button', { name: 'The next day' }).click(); await pg.waitForTimeout(400);
  const tmr = await body();
  check(`› tomorrow: the errand, oats, the dentist, mum, and Thursday's habit (${tmr.slice(0, 200)})`, /Tomorrow/.test(tmr) && /Post office/.test(tmr) && /Buy oats/.test(tmr) && /Dentist/.test(tmr) && /e2e call mum/.test(tmr) && /Gym/.test(tmr));
  await pg.screenshot({ path: OUT + 'dayplan-tomorrow.png' });
  await nav.getByRole('button', { name: 'The next day' }).click(); await pg.waitForTimeout(400);
  const fri = await body();
  check(`› Friday: the long run (${fri.slice(0, 120)})`, /Fri/.test(fri) && /Long run/.test(fri));
  await nav.getByRole('button', { name: 'The next day' }).click(); await pg.waitForTimeout(400);
  const sat = await body();
  check(`› Saturday: the swim at 07:30 (${sat.slice(0, 120)})`, /Sat/.test(sat) && /e2e swim/.test(sat));
  await pg.screenshot({ path: OUT + 'dayplan-ahead.png' });
  await nav.getByRole('button', { name: 'Back to today' }).click(); await pg.waitForTimeout(300);
  check('the name takes you back to today', /^Today/.test(await nav.getByRole('button', { name: 'Back to today' }).innerText()));

  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
