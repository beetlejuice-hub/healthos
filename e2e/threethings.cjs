// Insights' first screen (PLAN 265, part 3b; owner, 26 Dec, picked on the canvas: "Insights 1"; 25 Dec: "doesnt look at insights
// that often, theres a lot of everything there maybe we can simplify it"). A fake Tempo with two planted weeks, Wed 2 Dec 10:40:
// Deep work planned 09:30 every weekday and begun around 11:00 on the last seven, the main thing done most days, check-ins daily.
// One thing going well, one to change ("Work starts at 11:00"), one not sure yet, five lines that open their page. "Put Edit
// first tomorrow" writes tomorrow's plan and Undo puts it back; Why unfolds the 14 days. No Trends wall on it. An empty
// account keeps its one line. 390 and 1280 px.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch({ args: ['--mute-audio'] }); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const D = '2026-12-02', TOM = '2026-12-03', KEY = 'healthos.v1:u-test';
  const back = (n) => { const d = new Date(`${D}T12:00:00`); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const row = (id, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day: D, title, category: 'work', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur, state: 'planned', alongside: false, open_ended: false, locked: false, actual_start: null, actual_end: null, recurrence_id: null, parent_id: null, notes: null, steps: null, ...extra });
  const at = (day, min) => new Date(`${day}T${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`).toISOString();
  const run = async (name, viewport, phone, empty) => {
  const ctx = await b.newContext({ viewport, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  await ctx.route('**/api/ai?**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not in this test"}' }));
  const items = [], intervals = [], reminders = [], writes = [], RECS = []; let refuse = false;
  for (let n = 14; n >= 1; n--) {
    const day = back(n), wd = new Date(`${day}T12:00:00`).getDay(); if (wd === 0 || wd === 6) continue;
    const from = n <= 7 ? 660 : 575; // late this week, about on time the one before
    items.push(row(`w${n}`, 'Deep work', 570, 60, { day, state: 'done', actual_start: at(day, from), actual_end: at(day, from + 60) }));
    intervals.push({ id: `i${n}`, user_id: 't-1', item_id: `w${n}`, kind: 'work', started_at: at(day, from), ended_at: at(day, from + 60) });
  }
  items.push(row('lunch', 'Lunch', 780, 40, { category: 'food' }), row('run', 'Run', 480, 45, { day: TOM, category: 'health' }), row('mail', 'Mail', 540, 30, { day: TOM }), row('edit', 'Edit video', 660, 90, { day: TOM }));
  const match = (u, r) => [...u.searchParams.entries()].every(([k, v]) => ['select', 'columns', 'order', 'or'].includes(k) ? true
    : v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('in.(') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k])) : v === 'is.null' ? r[k] == null
    // the look-back asks for the days before today: a fake that ignores that hands it tomorrow too, and every block is there twice
    : /^(gte|gt|lte|lt)\./.test(v) && r[k] != null ? { gte: (a, b) => a >= b, gt: (a, b) => a > b, lte: (a, b) => a <= b, lt: (a, b) => a < b }[v.split('.')[0]](String(r[k]), v.slice(v.indexOf('.') + 1)) : true);
  await ctx.route('https://kimgduafvfmyrgxskqiu.supabase.co/**', async (r) => {
    const req = r.request(), u = new URL(req.url()), m = req.method(), one = /object/.test(req.headers()['accept'] || '');
    const json = (s, o) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    const user = { id: 't-1', email: 'me@tempo.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-01T00:00:00Z' };
    if (u.pathname === '/auth/v1/token') return json(200, { access_token: 'tt', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: 'tr', user });
    if (u.pathname === '/auth/v1/user') return json(200, user);
    if (u.pathname === '/rest/v1/rpc/apply_reflow') {
      const body = req.postDataJSON(), at = (id) => items.find((x) => x.id === id);
      if (refuse) { refuse = false; return json(500, { message: 'no' }); }
      (body.moves || []).forEach((x) => at(x.id) && (at(x.id).start_min = x.start)); (body.unplace || []).forEach((id) => at(id) && (at(id).start_min = null));
      (body.shrinks || []).forEach((x) => at(x.id) && (at(x.id).dur_min = x.dur));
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
  ctx.setDefaultTimeout(15000);
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date(`${D}T10:40:00`) });
  pg.on('pageerror', (e) => errs.push(`${name} pageerror: ` + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|500/.test(m.text())) errs.push(`${name}: ` + m.text()); });
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  if (empty) {
    await pg.goto(APP + '#insights'); await pg.waitForSelector('.needs').catch(() => {});
    check(`${name}: nothing logged: one line says so, no cards (${(await pg.locator('.needs').innerText().catch(() => '')).slice(0, 20)})`, /Nothing logged yet/.test(await pg.locator('.needs').innerText().catch(() => '')) && await pg.locator('.tt').count() === 0);
    await ctx.close(); return;
  }
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
  await pg.locator('#tempo').getByRole('button', { name: 'Sign in to Tempo' }).click(); await pg.waitForTimeout(500);
  await pg.evaluate(([k, days]) => {
    const s = JSON.parse(localStorage.getItem(k) || '{}');
    s.entries = days.map((d, n) => ({ id: 'f' + n, kind: 'feel', at: new Date(`${d}T09:10:00`).getTime(), mood: 6 + (n % 2), energy: 6 }));
    localStorage.setItem(k, JSON.stringify(s));
  }, [KEY, Array.from({ length: 15 }, (_, n) => back(n))]);
  await pg.goto(APP + '#insights'); await pg.reload(); await pg.getByRole('button', { name: /Put .* first tomorrow/ }).waitFor({ timeout: 15000 }).catch(() => {}); await pg.waitForTimeout(400);
  const card = (k) => pg.locator(`.tt-c[data-kind="${k}"]`), txt = async (l) => (await l.innerText().catch(() => 'none')).replace(/\s+/g, ' ');
  const secs = () => pg.evaluate(() => [...new Set([...document.querySelectorAll('.inst [data-sec]')].filter((e) => e.offsetParent !== null && e.childElementCount).map((e) => e.dataset.sec))]);
  await pg.screenshot({ path: OUT + `threethings-${name}.png`, fullPage: true });
  check(`${name}: only the front page is on it (${await secs()})`, JSON.stringify(await secs()) === '["three"]');
  check(`${name}: one going well (${await txt(card('good'))})`, await card('good').count() === 1);
  check(`${name}: the planted late starts are what to change (${await txt(card('change'))})`, /Work starts at 11:00/.test(await txt(card('change'))) && /You plan it for 09:30/.test(await txt(card('change'))));
  check(`${name}: five lines and the way to the rest`, (await pg.locator('.tt-rows button').evaluateAll((l) => l.map((e) => e.dataset.row))).join() === 'sleep,work,food,training,mood,all');
  check(`${name}: work a day, from the plan (${await txt(pg.locator('[data-row="work"]'))})`, /43 min a day, steady/.test(await txt(pg.locator('[data-row="work"]'))));
  check(`${name}: no food logged isn't a low day (${await txt(pg.locator('[data-row="food"]'))})`, !/0 of|low/.test(await txt(pg.locator('[data-row="food"]'))));
  check(`${name}: nothing blames or claims a cause`, !/caus|fail|bad|streak/i.test(await txt(pg.locator('.tt'))));
  check(`${name}: nothing scrolls sideways`, await pg.evaluate((w) => document.documentElement.scrollWidth <= w, viewport.width));
  const small = await pg.locator('.tt button').evaluateAll((l) => l.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent));
  check(`${name}: every button is a thumb high (${small.join()})`, !small.length);
  // Why: the 14 days behind it
  const why = card('change').getByRole('button', { name: 'Why' }); await why.click(); await pg.waitForTimeout(150);
  check(`${name}: Why unfolds the last two weeks (${await txt(card('change').locator('.tt-key'))})`, await card('change').locator('.tt-bars > span').count() === 14 && await why.getAttribute('aria-expanded') === 'true');
  await pg.screenshot({ path: OUT + `threethings-why-${name}.png`, fullPage: true });
  await why.click();
  // the change, done from here
  const e = () => items.find((x) => x.id === 'edit').start_min, m = () => items.find((x) => x.id === 'mail').start_min, r = () => items.find((x) => x.id === 'run').start_min;
  const put = card('change').getByRole('button', { name: /first tomorrow/ });
  check(`${name}: it offers tomorrow's main thing first (${await txt(put)})`, await txt(put) === 'Put Edit video first tomorrow');
  await put.click(); await pg.waitForTimeout(800);
  check(`${name}: one tap: Edit video takes the first work spot, Mail after it, the run stays (edit ${e()}, mail ${m()}, run ${r()})`, e() === 540 && m() >= 630 && r() === 480);
  check(`${name}: …and the card says so (${await txt(card('change').locator('.tt-done'))})`, /Edit video is tomorrow's first work, 09:00/.test(await txt(card('change').locator('.tt-done'))));
  await pg.screenshot({ path: OUT + `threethings-put-${name}.png` });
  await pg.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await pg.waitForTimeout(800);
  check(`${name}: Undo puts tomorrow back (edit ${e()}, mail ${m()})`, e() === 660 && m() === 540 && await put.count() === 1);
  refuse = true; await put.click(); await pg.waitForTimeout(800);
  check(`${name}: a save that fails says so and changes nothing (${await txt(card('change').locator('.tt-err'))})`, /didn't save/.test(await txt(card('change').locator('.tt-err'))) && e() === 660);
  // the lines open their page, and Back comes home
  for (const [id, sec] of [['work', 'week'], ['mood', 'mind'], ['all', 'week']]) {
    await pg.locator(`[data-row="${id}"]`).click(); await pg.waitForTimeout(900);
    const seen = await secs();
    check(`${name}: ${id} opens its page (${seen})`, seen.includes(sec) && !seen.includes('three'));
    await pg.goBack(); await pg.waitForTimeout(500);
    check(`${name}: …Back is the front page again (${await secs()})`, JSON.stringify(await secs()) === '["three"]');
  }
  await ctx.close();
  };
  await Promise.all([run('phone', { width: 390, height: 844 }, true), run('laptop', { width: 1280, height: 900 }, false), run('empty', { width: 390, height: 844 }, true, true)]);
  console.log('errors: ' + JSON.stringify(errs)); await b.close();
})().catch((e) => { console.log('CRASH ' + e.message); process.exit(1); });
