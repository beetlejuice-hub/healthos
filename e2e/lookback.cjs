// The look-back (PLAN 243; owner, 2 Dec: "Look back is good", for "see where i slacked the most, if i was really productive
// or just performative"). Insights → Week, from two weeks of a fake Tempo: the plan against what got done day by day (tap
// a day), real work against ticked routines, the part of the day that leaks, the habits that never happen (Move writes the
// habit's new time, Drop ends it), and a day with a plan and nothing logged gets asked about (It was a rest day).
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  const day = (k) => { const d = new Date('2026-12-02T12:00:00'); d.setDate(d.getDate() - k); return d.toISOString().slice(0, 10); };
  const row = (id, d, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day: d, title, category: 'work', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur, state: 'planned', alongside: false, open_ended: false, actual_start: null, actual_end: null, recurrence_id: null, parent_id: null, locked: false, ...extra });
  const items = [], intervals = [], writes = [];
  const iso = (d, min) => `${d}T${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`;
  // 14 past days: the gym always happens; deep work most days (less this week); the evening study once; reading never;
  // 29 Nov had a plan and nothing logged
  for (let k = 1; k <= 14; k++) {
    const d = day(k), blank = d === '2026-11-29';
    const gym = row(`gym${k}`, d, 'Gym', 420, 60, { category: 'health', recurrence_id: 'rGym' });
    const deep = row(`deep${k}`, d, 'Deep work', 540, 120);
    const study = row(`study${k}`, d, 'Evening study', 1140, 60, { category: 'education', recurrence_id: 'rStudy' });
    const read = row(`read${k}`, d, 'Read', 1260, 30, { category: 'education', recurrence_id: 'rRead' });
    if (!blank) {
      Object.assign(gym, { state: 'done', actual_start: iso(d, 420), actual_end: iso(d, 475) });
      if (k > 7 || k % 3 === 0) { Object.assign(deep, { state: 'done' }); intervals.push({ id: `iv${k}`, user_id: 't-1', item_id: deep.id, kind: 'work', started_at: new Date(iso(d, 545)).toISOString(), ended_at: new Date(iso(d, 640)).toISOString(), planned_min: null }); }
      if (k === 9) Object.assign(study, { state: 'done', actual_start: iso(d, 1140), actual_end: iso(d, 1190) });
    }
    items.push(gym, deep, study, read);
  }
  const recurrences = [['rGym', 'Gym', 'health', 420, 60], ['rStudy', 'Evening study', 'education', 1140, 60], ['rRead', 'Read', 'education', 1260, 30]]
    .map(([id, title, category, at, dur]) => ({ id, title, category, at_min: at, dur_min: dur, pattern: 'daily', weekdays: [], locked: false, active: true, priority: 2, until_day: null }));
  const match = (u, r) => [...u.searchParams.entries()].every(([k, v]) => k === 'select' || k === 'columns' || k === 'limit' || k === 'order' || (v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('in.(') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k])) : v === 'is.null' ? r[k] == null : v.startsWith('gte.') ? String(r[k]) >= v.slice(4) : v.startsWith('lt.') ? String(r[k]) < v.slice(3) : true));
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
    if (m === 'DELETE') { const hit = table.filter((x) => match(u, x)); hit.forEach((x) => table.splice(table.indexOf(x), 1)); writes.push({ t: u.pathname.split('/').pop(), op: 'delete', q: u.search }); return json(200, hit); }
    return json(405, {});
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-02T09:00:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  pg.on('dialog', (d) => d.accept());
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');

  // without Tempo connected there's no look-back at all
  await pg.goto(APP + '#insights/week'); await pg.waitForTimeout(800);
  check('no Tempo: no look-back', (await pg.locator('.lb').count()) === 0);

  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
  await pg.locator('#tempo').getByRole('button', { name: 'Sign in to Tempo' }).click(); await pg.waitForTimeout(500);
  await pg.goto(APP + '#insights/week');
  const plan = pg.getByRole('region', { name: 'Plan against done' });
  await plan.waitFor({ timeout: 10000 }).catch(() => {});
  check('look-back shows on Insights → Week', await plan.isVisible());
  const head = await pg.locator('.lb-head').innerText().catch(() => '');
  check(`headline: planned against done (${head})`, /You planned .+ for every hour you did/.test(head));
  check('seven days in the strip', (await pg.locator('.lb-day').count()) === 7);
  check('the newest day is picked', /Tue 1 Dec/.test(await pg.locator('.lb-line').innerText()));
  await pg.locator('.lb-day').nth(2).click();
  const line = await pg.locator('.lb-line').innerText();
  check(`tap a day: its line (${line})`, /Fri 27 Nov/.test(line) && /planned 4½ h, did/.test(line) && /Gym/.test(line));
  check('the blank day is flagged', (await pg.locator('.lb-day').nth(4).locator('.lb-flag').innerText()) === '•');

  // real or busy: timed work against routines, each with last week's number
  const split = await pg.getByRole('region', { name: 'Real or busy' }).innerText();
  check(`real or busy has three numbers with "was" (${split.replace(/\n/g, ' | ')})`, /timed work/.test(split) && /routines ticked/.test(split) && /was /.test(split));

  // the evening leaks
  check('Evening is the leak', (await pg.locator('.lb-part[data-leak]').innerText()).startsWith('Evening'));
  check('leak says so', /The evening is the slack/.test(await pg.getByRole('region', { name: 'Where it leaks' }).innerText()));

  // never happens: Read and Evening study, not the gym
  const never = pg.getByRole('region', { name: 'Never happens' });
  const nv = await never.innerText();
  check(`never happens lists Read and Evening study, not Gym (${nv.split('\n').slice(0, 6).join(' | ')})`, /Read/.test(nv) && /Evening study/.test(nv) && !/Gym/.test(nv));
  await pg.screenshot({ path: OUT + '/lookback.png', fullPage: true });
  const readRow = never.locator('.lb-nv', { hasText: 'Read' });
  await readRow.getByRole('button', { name: 'Move' }).click();
  await readRow.getByLabel('New time for Read').fill('07:30');
  await readRow.getByRole('button', { name: 'Move' }).click(); await pg.waitForTimeout(600);
  check('Move writes the habit\'s new time', writes.some((w) => w.t === 'recurrences' && w.op === 'update' && /rRead/.test(w.q) && w.body.at_min === 450));
  await never.locator('.lb-nv', { hasText: 'Evening study' }).getByRole('button', { name: 'Drop' }).click(); await pg.waitForTimeout(600);
  check('Drop ends the habit', writes.some((w) => w.t === 'recurrences' && /rStudy/.test(w.q) && w.body.until_day === '2026-12-01'));

  // a planned day with nothing logged is asked about, not judged
  const gap = pg.getByRole('region', { name: 'Not logged' });
  check('the blank day is asked about', /Sun 29 Nov/.test(await gap.innerText().catch(() => '')));
  await gap.getByRole('button', { name: 'It was a rest day' }).click(); await pg.waitForTimeout(300);
  check('a rest day: the ask goes, the day says rest', (await gap.count()) === 0 && (await pg.locator('.lb-day').nth(4).locator('.lb-flag').innerText()) === 'rest');

  // the readings moved here from Today (none on an empty account): never above the look-back
  check('readings, when any, sit under the look-back', (await pg.locator('.lb ~ .ins-reads').count()) === (await pg.locator('.ins-reads').count()));
  console.log('errors:', JSON.stringify(errs));
  if (errs.length) process.exitCode = 1;
  await b.close();
})();
