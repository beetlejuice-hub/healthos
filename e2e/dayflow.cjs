// The day re-flows, and No set time (PLAN 241; owner, 2 Dec: "lets add reflow and no set times to healthos … somewhat
// plan the day and it reminding me if im behind"), on C's Now card ("i like c in particular"). A fake Tempo that keeps its
// rows: Thesis due at 10:00, started at 10:10 — the Walk after it moves (Lunch, with room before it, stays); +10 min moves
// it again; a task waiting from Monday gets 13:00 and Lunch moves after it; a plan with no time waits; running over and
// Done moves what follows. The Now card takes the running block's colour (its label and bar), time left as its biggest thing; the log tiles
// show today's numbers.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  const D = '2026-12-02';
  const row = (id, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day: D, title, category: 'work', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur, state: 'planned', alongside: false, open_ended: false, locked: false, actual_start: null, actual_end: null, recurrence_id: null, parent_id: null, ...extra });
  const items = [
    row('thesis', 'Thesis', 600, 90), row('walk', 'Walk', 690, 20, { category: 'outside' }), row('lunch', 'Lunch', 780, 40, { category: 'food' }), row('read', 'Read', 1260, 30, { category: 'rest' }),
    row('bank', 'Call the bank', null, 20, { day: '2026-11-30', plan_start_min: null }), row('desk', 'Tidy desk', null, 15, { plan_start_min: null }),
    row('old', 'Old done one', null, 30, { day: '2026-11-29', state: 'done' }),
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
      (body.moves || []).forEach((x) => at(x.id) && (at(x.id).start_min = x.start)); (body.shrinks || []).forEach((x) => at(x.id) && (at(x.id).dur_min = x.dur)); (body.unplace || []).forEach((id) => at(id) && (at(id).start_min = null));
      writes.push({ t: 'apply_reflow', body }); return json(200, null);
    }
    const t = u.pathname.split('/').pop(), table = { items, intervals, recurrences: [], recurrence_exceptions: [] }[t];
    if (!table) return json(404, {});
    if (m === 'GET') return json(200, table.filter((x) => match(u, x)));
    if (m === 'PATCH') { const body = req.postDataJSON(); const hit = table.filter((x) => match(u, x)); hit.forEach((x) => Object.assign(x, body)); writes.push({ t, op: 'update', body }); return json(200, hit); }
    if (m === 'POST') { const body = req.postDataJSON(); const add = { id: 'n' + (table.length + 1), alongside: false, open_ended: false, recurrence_id: null, parent_id: null, ...body }; table.push(add); writes.push({ t, op: 'insert', body }); return json(201, one ? add : [add]); }
    if (m === 'DELETE') { const hit = table.filter((x) => match(u, x)); hit.forEach((x) => table.splice(table.indexOf(x), 1)); return json(200, hit); }
    return json(405, {});
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date(`${D}T10:10:00`) });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('.dcard');
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
  await pg.locator('#tempo').getByRole('button', { name: 'Sign in to Tempo' }).click(); await pg.waitForTimeout(500);
  await pg.goto(APP + '#today'); await pg.waitForSelector('.tt-next'); await pg.waitForTimeout(400);
  const it = (id) => items.find((x) => x.id === id);

  // behind: Thesis was due at 10:00
  const next = pg.getByRole('region', { name: 'Start next' }), due = (await next.innerText()).replace(/\s+/g, ' ');
  check(`behind: Thesis first in Start next, 10 min late (${due.slice(0, 80)})`, await next.locator('.tt-title').innerText() === 'Thesis' && /Late/.test(await next.locator('.tt-tag').innerText()) && /10 min late/.test(await next.locator('.tt-why').innerText()));
  const lines = (await pg.locator('.t3-calw').innerText()).replace(/\s+/g, ' ');
  check(`the day under the card: a bar with what's next (${lines})`, /^Your day · \d+ blocks/.test(lines) && /next (Thesis|Walk) \d\d:\d\d/.test(lines));
  await pg.screenshot({ path: OUT + 'dayflow-due.png' });

  // start 10 min late: Walk (right after) moves; Lunch (room before it) stays
  await next.getByRole('button', { name: 'Start · 1 h 30 min' }).click(); await pg.waitForTimeout(500);
  check(`started at 10:10: Thesis at 10:10, Walk 11:30 → 11:45 (5 min air), Lunch stays 13:00 (${it('thesis').start_min} ${it('walk').start_min} ${it('lunch').start_min})`, it('thesis').start_min === 610 && it('walk').start_min === 705 && it('lunch').start_min === 780);
  check('…written with Tempo\'s own apply_reflow', writes.some((w) => w.t === 'apply_reflow' && w.body.moves.some((x) => x.id === 'walk')));
  const shift = await pg.locator('.yd-shift').innerText().catch(() => '');
  check(`…and said once, quietly: "${shift.trim()}"`, /Walk → 11:45/.test(shift));
  // PLAN 251: the block's colour is in the label and the bar; Done is the one flat ink button, no sheen
  const hc = await pg.locator('.t3-hero').evaluate((e) => { const b = e.querySelector('.yd-nc .pill-btn.hi'), cs = getComputedStyle(b);
    return [e.style.getPropertyValue('--c'), getComputedStyle(e.querySelector('.yd-nc .dv-lab')).color, cs.backgroundColor, cs.backgroundImage, cs.boxShadow]; });
  check(`the card takes the running block's colour in its label (${hc[0]} · ${hc[1]}); Done is flat ink (${hc[2]})`, !!hc[0] && hc[1] !== 'rgb(243, 243, 241)'
    && hc[2] === 'rgb(243, 243, 241)' && hc[3] === 'none' && hc[4] === 'none');
  const left = (await pg.locator('.yd-nc .yd-big').innerText()).replace(/\s+/g, ' ');
  check(`time left is the biggest thing: ${left}`, /^1:30 left of 1:30$/.test(left) && await pg.locator('.yd-nc h1').innerText() === 'Thesis');
  await pg.screenshot({ path: OUT + 'dayflow-running.png' });

  // more time moves it again — from its sheet, which its name opens (PLAN 250: no +10 on the card)
  await pg.locator('.yd-nc').getByRole('button', { name: 'Thesis: edit' }).click();
  await pg.locator('section.es .es-more').getByRole('button', { name: /^(Notes|More)/ }).click();
  await pg.locator('.ts').getByRole('group', { name: 'More time' }).getByRole('button', { name: '+15m' }).click(); await pg.waitForTimeout(500);
  if (await pg.locator('section.es').count()) await pg.locator('section.es .es-x').click();
  check(`+15 min: Walk to 12:00 (${it('walk').start_min})`, it('thesis').dur_min === 105 && it('walk').start_min === 720 && it('lunch').start_min === 780);
  await pg.locator('.yd-shift button').click(); await pg.waitForTimeout(150);
  check('the note closes', await pg.locator('.yd-shift').count() === 0);

  // running over, then Done: what follows moves after it (Thesis 10:10 + 100 min = 11:50; done at 12:10)
  await pg.clock.fastForward('02:00:00'); await pg.waitForTimeout(300);
  check(`over: Doing now says so (${(await pg.locator('.yd-nc .yd-big').innerText()).replace(/\s+/g, ' ')})`, /^0:15 over · planned 1:45$/.test((await pg.locator('.yd-nc .yd-big').innerText()).replace(/\s+/g, ' ')) && await pg.locator('.yd-nc[data-state="over"]').count() === 1);
  await pg.locator('.yd-nc').getByRole('button', { name: 'Done', exact: true }).click(); await pg.waitForTimeout(500);
  check(`Done at 12:10, 15 min over: Walk to 12:15 (${it('walk').start_min})`, it('thesis').state === 'done' && it('walk').start_min === 735);

  // No set time: Monday's task and today's in Start next, the done one left out; a tap opens the edit sheet, Starts → At…
  // puts it in the day
  const swapOpen = async () => { const b = next.getByRole('button', { name: /^Swap/ }); if (await b.count() && await b.getAttribute('aria-expanded') !== 'true') await b.click(); };
  const rowNames = async () => { await swapOpen(); return next.locator('.tt-row b').allInnerTexts(); };
  const rowOf = (title) => next.getByRole('listitem').filter({ hasText: title });
  const said = async (title) => `${await rowOf(title).getAttribute('aria-label', { timeout: 1000 }).catch(() => '')} ${await next.innerText()}`;
  const names = await rowNames();
  check(`Start next: Walk now, then Tidy desk and Call the bank fit before Lunch (${await next.locator('.tt-title').innerText()} · ${names.join(' | ')})`, await next.locator('.tt-title').innerText() === 'Walk' && names.includes('Tidy desk') && names.includes('Call the bank') && !names.includes('Old done one') && /fits before Lunch/.test(await rowOf('Call the bank').getAttribute('aria-label')));
  await swapOpen(); await rowOf('Call the bank').click(); await pg.waitForTimeout(150);
  check('a chip lifts it into the card', await next.locator('.tt-title').innerText() === 'Call the bank');
  await next.getByRole('button', { name: 'Call the bank: edit' }).click();
  const sheet = pg.locator('section.es');
  await sheet.getByRole('group', { name: 'Starts' }).getByRole('button', { name: 'At…' }).click();
  await sheet.getByLabel('Starts at').fill('13:00');
  await pg.screenshot({ path: OUT + 'dayflow-nosettime.png' });
  await sheet.getByRole('button', { name: 'Put it there' }).click(); await pg.waitForTimeout(500);
  if (await sheet.count()) await sheet.locator('.es-x').click();
  check(`Call the bank at 13:00 today; Lunch moves after it to 13:25 (${it('bank').day} ${it('bank').start_min}, lunch ${it('lunch').start_min})`, it('bank').day === D && it('bank').start_min === 780 && it('lunch').start_min === 805);
  check(`…and it says its time now (${(await said('Call the bank')).replace(/\s+/g, ' ').slice(0, 140)})`, /at 13:00/i.test(await said('Call the bank')));

  // a plan with no time (PLAN 248: in the calendar, which the day's bar opens)
  if (await pg.locator('.t3-calbar[aria-expanded="false"]').count()) await pg.locator('.t3-calbar').click();
  await pg.getByRole('textbox', { name: /^Add a task/ }).fill('e2e errand');
  await pg.locator('.qa').getByRole('button', { name: 'No set time' }).click();
  await pg.locator('.qa').getByRole('button', { name: 'Add', exact: true }).click(); await pg.waitForTimeout(500);
  const errand = items.find((x) => x.title === 'e2e errand');
  check(`quick add, no set time: in Tempo with no time, waiting in Start next (${errand && errand.start_min})`, !!errand && errand.start_min === null && (await rowNames()).includes('e2e errand'));

  // the log tiles: today's numbers, names in order
  const tiles = await pg.locator('.t3-tiles .t3-cell [aria-label]:not(.t3-plus)').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  check(`the numbers in one row, each saying what it is (${tiles.join(' | ')})`, tiles.length === 4 && tiles.every((t) => /^\w+: \S/.test(t)));
  await pg.locator('.t3-sofar').screenshot({ path: OUT + 'dayflow-tiles.png' });
  await pg.screenshot({ path: OUT + 'dayflow-after.png' });
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);

  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
