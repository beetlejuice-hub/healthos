// Look (PLAN 251): not a test — pictures of Today on an ordinary day, for judging the look before and after a restyle.
// A day at 10:20 with Tempo: gym and the morning done, a stretch missed, deep work running with steps, lunch, admin and
// a call ahead, the evening walk habit, oats with no set time. Shots go to e2e/out/look/<name>.png (390 px, 2x).
//   e2e/run.sh look        (not in the full run's list)
const { chromium, APP, OUT, handle } = require('./harness.cjs');
const DIR = OUT + 'look/';
require('node:fs').mkdirSync(DIR, { recursive: true });

(async () => {
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  const D = '2026-12-01';
  const row = (id, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day: D, title, category: 'work', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur,
    state: 'planned', alongside: false, open_ended: false, actual_start: null, actual_end: null, recurrence_id: null, parent_id: null, notes: null, steps: null, locked: false, priority: 2, estimate_min: dur, ...extra });
  const items = [
    row('gym', 'Gym', 420, 55, { state: 'done', category: 'health', actual_start: `${D}T07:00:00`, actual_end: `${D}T07:55:00` }),
    row('morn', 'Morning routine', 475, 30, { state: 'done', category: 'personal', actual_start: `${D}T07:55:00`, actual_end: `${D}T08:25:00` }),
    row('stretch', 'Stretch', 510, 15, { category: 'health' }),
    row('deep', 'Thesis chapter 3', 545, 120, { state: 'running', actual_start: `${D}T09:05:00`, notes: 'Start from the methods gap Anna flagged.',
      steps: [{ t: 'Reread Anna’s comments', done: true }, { t: 'Outline the methods part', done: false }, { t: 'Write 500 words', done: false }] }),
    row('lunch', 'Lunch', 750, 45, { category: 'rest' }),
    row('admin', 'Admin', 840, 30, { category: 'admin' }),
    row('bank', 'Call the bank', 900, 15, { category: 'admin', locked: true }),
    row('read', 'Read', 1260, 30, { category: 'personal' }),
    row('oats', 'Buy oats', null, 15, { day: '2026-11-30', category: 'personal' }),
  ];
  const intervals = [{ id: 'iv1', item_id: 'deep', kind: 'work', started_at: `${D}T09:05:00`, ended_at: null, planned_min: 120 }];
  const recurrences = [{ id: 'r1', title: 'Evening walk', category: 'health', at_min: 1140, dur_min: 30, pattern: 'daily', weekdays: [], locked: false, active: true, priority: 2 }];
  const reminders = [{ id: 'm1', user_id: 't-1', text: 'Dentist', day: '2026-12-02', time_min: 900, done_at: null }];
  const match = (u, r) => [...u.searchParams.entries()].every(([k, v]) => k === 'select' || k === 'columns' || k === 'order' || k === 'or' || k === 'limit'
    || (v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('neq.') ? String(r[k]) !== v.slice(4) : v.startsWith('in.(') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k]))
      : v === 'is.null' ? r[k] == null : v === 'not.is.null' ? r[k] != null : v.startsWith('gte.') ? String(r[k]) >= v.slice(4) : v.startsWith('lte.') ? String(r[k]) <= v.slice(4)
        : v.startsWith('lt.') ? String(r[k]) < v.slice(3) : v.startsWith('gt.') ? String(r[k]) > v.slice(3) : true));
  await ctx.route('https://kimgduafvfmyrgxskqiu.supabase.co/**', async (r) => {
    const req = r.request(), u = new URL(req.url()), m = req.method(), one = /object/.test(req.headers()['accept'] || '');
    const json = (s, o) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    const user = { id: 't-1', email: 'me@tempo.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-01T00:00:00Z' };
    if (u.pathname === '/auth/v1/token') return json(200, { access_token: 'tt', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: 'tr', user });
    if (u.pathname === '/auth/v1/user') return json(200, user);
    if (u.pathname.startsWith('/rest/v1/rpc/')) return json(200, null);
    const table = { '/rest/v1/items': items, '/rest/v1/intervals': intervals, '/rest/v1/recurrences': recurrences, '/rest/v1/recurrence_exceptions': [], '/rest/v1/reminders': reminders }[u.pathname];
    if (!table) return json(200, []);
    if (m === 'GET') { const hit = table.filter((x) => match(u, x)); return json(200, one ? hit[0] ?? null : hit); }
    if (m === 'PATCH') { const body = req.postDataJSON(); const hit = table.filter((x) => match(u, x)); hit.forEach((x) => Object.assign(x, body)); return json(200, hit); }
    if (m === 'POST') { const body = req.postDataJSON(); const add = { id: 'n' + (table.length + 1), ...body }; table.push(add); return json(201, one ? add : [add]); }
    if (m === 'DELETE') return json(200, []);
    return json(405, {});
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date(`${D}T10:20:00`) });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('.dcard');
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
  await pg.locator('#tempo').getByRole('button', { name: 'Sign in to Tempo' }).click(); await pg.waitForTimeout(500);
  await pg.goto(APP + '#today'); await pg.waitForSelector('.yd-nc'); await pg.waitForTimeout(600);
  const shot = async (name, full = false) => { await pg.waitForTimeout(250); await pg.screenshot({ path: DIR + name + '.png', fullPage: full }); console.log('shot ' + name); };

  await shot('1-top');
  await shot('2-full', true);
  // the calendar open
  if (!(await pg.locator('.dc[data-open]').count())) await pg.locator('.t3-calbar').click().catch(() => {});
  await pg.locator('.yd-col').scrollIntoViewIfNeeded().catch(() => {}); await shot('3-calendar');
  // quick add, typing
  const qa = pg.getByRole('textbox', { name: /^Add a task/ });
  await qa.scrollIntoViewIfNeeded(); await qa.fill('th 45m at 16:00'); await pg.waitForTimeout(200);
  await pg.evaluate(() => window.scrollBy(0, -120)); await shot('4-quickadd');
  await qa.press('Escape');
  // the edit sheet
  await pg.locator('.yd-nc').getByRole('button', { name: /: edit$/ }).click(); await pg.waitForTimeout(300); await shot('5-edit');
  await pg.locator('section.es .es-x').click().catch(() => {}); await pg.waitForTimeout(200);
  // tomorrow
  const nav = pg.getByRole('group', { name: 'Which day' }).first();
  if (await nav.count()) { await nav.scrollIntoViewIfNeeded(); await nav.getByRole('button', { name: 'The next day' }).click(); await pg.waitForTimeout(500); await shot('6-tomorrow');
    await nav.getByRole('button', { name: 'Back to today' }).click(); }
  // on a break
  await pg.evaluate(() => window.scrollTo(0, 0));
  await pg.locator('.yd-nc').getByRole('button', { name: /^Break/ }).click(); await pg.waitForTimeout(500); await shot('7-break');
  console.log('errors: ' + JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('CRASH ' + e.message.split('\n')[0]); process.exit(1); });
