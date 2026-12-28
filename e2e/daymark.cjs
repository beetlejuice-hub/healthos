// The Day line (PLAN 263; owner, 25 Dec: "overall day-score thats always visible. today so far, if im behind or ahead, and
// also show prev days (like 7)" and "a note if im behind like what am i missing, what should i do"). A fake Tempo with two
// weeks behind it, Wed 2 Dec: the score, its gap to the usual and the plan, small notes, the line, the one thing to do next
// (Start, Done, "+n"), why sheets, day off, sick, the starred main thing, tomorrow's from 20:00, past midnight, no plan
// linked, a plan that fails. Switching tasks pauses the one before, fitting in names what it did, freed time brings one back,
// a sick day is made smaller (PLAN 265). The bar on every other page and the number in the tabs. 390 px and 1280 px.
const { chromium, APP, OUT } = require('./harness.cjs');
// scenes run side by side: each gets its own fake account, or one's star shows up in another
const fresh = () => { delete require.cache[require.resolve('./harness.cjs')]; return require('./harness.cjs').handle; };
const D = '2026-12-02';
const plus = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const at = (day, min) => new Date(`${day}T00:00:00`).getTime() + min * 60_000;
const iso = (day, min) => new Date(at(day, min)).toISOString();
const row = (id, day, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day, title, category: 'work', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur, state: 'planned', alongside: false, open_ended: false, locked: false, actual_start: null, actual_end: null, recurrence_id: null, parent_id: null, notes: null, steps: null, ...extra });
const done = (id, day, title, start, dur, extra = {}) => row(id, day, title, start, dur, { state: 'done', actual_start: iso(day, start), actual_end: iso(day, start + dur), ...extra });

// two weeks: weekdays he gets the edit and half the rest done, one blank day (-3), weekends one thing
function past() {
  const items = [], entries = [];
  for (let k = -14; k < 0; k++) {
    const day = plus(D, k), wd = new Date(day + 'T12:00:00Z').getUTCDay();
    if (k === -3) continue;
    if (wd === 0 || wd === 6) items.push(done('w' + k, day, 'Tidy the flat', 660, 60, { category: 'home' }));
    else items.push(done('a' + k, day, 'Client edit', 570, 120), done('b' + k, day, 'Write a script', 720, 60), row('c' + k, day, 'Film the intro', 840, 60), k % 2 ? done('d' + k, day, 'Send invoices', 960, 30) : row('d' + k, day, 'Send invoices', 960, 30));
    entries.push({ id: 'f' + k, kind: 'feel', at: at(day, 600), energy: 6, mood: 6 });
  }
  return { items, entries };
}
const TODAY = () => [
  done('mail', D, 'Inbox to zero', 540, 30), row('edit', D, 'Client edit for the shoe brand', 600, 120), row('script', D, 'Write the personal brand script', 780, 60),
  row('lunch', D, 'Lunch', 740, 40, { category: 'food' }), row('film', D, 'Film the intro', 900, 60), row('read', D, 'Read 20 pages', null, 30, { plan_start_min: null, category: 'health' }),
];
const TOMORROW = () => [row('t1', plus(D, 1), 'Cut the launch video', 540, 120), row('t2', plus(D, 1), 'Gym', 1020, 60, { category: 'health' })];

(async () => {
  const b = await chromium.launch({ args: ['--mute-audio'] }), errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  async function open(time, { today = TODAY(), day = D, w = 390, plan = 'ok', entries = [], route = 'today', history = true, more = 'open', height = 844, installed = false } = {}) {
    const ctx = await b.newContext({ viewport: { width: w, height: w < 500 ? height : 900 }, deviceScaleFactor: w < 500 ? 2 : 1, isMobile: w < 500, hasTouch: w < 500, more });
    const p = history ? past() : { items: [], entries: [] }, items = [...p.items, ...today, ...TOMORROW()], intervals = [];
    let broken = plan === 'broken' ? false : null;
    await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', fresh());
    await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
    await ctx.route('**/api/ai?**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not in this test"}' }));
    const match = (u, r) => [...u.searchParams.entries()].every(([k, v]) => ['select', 'columns', 'order', 'or', 'limit'].includes(k) ? true
      : v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('gte.') ? String(r[k]) >= v.slice(4) : v.startsWith('gt.') ? String(r[k]) > v.slice(3) : v.startsWith('lte.') ? String(r[k]) <= v.slice(4) : v.startsWith('lt.') ? String(r[k]) < v.slice(3)
      : v.startsWith('in.(') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k])) : v === 'is.null' ? r[k] == null : true);
    await ctx.route('https://kimgduafvfmyrgxskqiu.supabase.co/**', async (r) => {
      const req = r.request(), u = new URL(req.url()), m = req.method(), one = /object/.test(req.headers()['accept'] || '');
      const json = (s, o) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
      const user = { id: 't-1', email: 'me@tempo.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-01T00:00:00Z' };
      if (u.pathname === '/auth/v1/token') return json(200, { access_token: 'tt', token_type: 'bearer', expires_in: 864000, expires_at: Math.floor(Date.now() / 1000) + 86400 * 400, refresh_token: 'tr', user });
      if (u.pathname === '/auth/v1/user') return json(200, user);
      if (broken) return json(500, { message: 'down' });
      if (u.pathname === '/rest/v1/rpc/apply_reflow') { const q = req.postDataJSON(), at0 = (id) => items.find((y) => y.id === id) || {}; (q.moves || []).forEach((x) => { at0(x.id).start_min = x.start; }); (q.shrinks || []).forEach((x) => { at0(x.id).dur_min = x.dur; }); (q.unplace || []).forEach((id) => { at0(id).start_min = null; }); return json(200, null); }
      const table = { items, intervals, reminders: [], recurrences: [], recurrence_exceptions: [] }[u.pathname.split('/').pop()];
      if (!table) return json(404, {});
      if (m === 'GET') return json(200, table.filter((x) => match(u, x)));
      if (m === 'PATCH') { const hit = table.filter((x) => match(u, x)); hit.forEach((x) => Object.assign(x, req.postDataJSON())); return json(200, hit); }
      if (m === 'DELETE') { table.filter((x) => match(u, x)).forEach((x) => table.splice(table.indexOf(x), 1)); return json(200, []); }
      if (m === 'POST') { const add = { id: 'n' + (table.length + 1), ended_at: null, ...req.postDataJSON() }; table.push(add); return json(201, one ? add : [add]); }
      return json(405, {});
    });
    const pg = await ctx.newPage();
    if (installed) await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|500/.test(m.text())) errs.push(m.text()); });
    await pg.clock.install({ time: at(day, time) });
    await pg.goto(APP);
    await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
    await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
    await pg.evaluate((add) => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}'); s.entries = add; s.settings = { ...s.settings, dayMarks: undefined }; localStorage.setItem(k, JSON.stringify(s)); }, [...p.entries, ...entries]);
    if (plan !== 'none') {
      await pg.goto(APP + '#settings'); await pg.reload(); await pg.waitForSelector('#tempo');
      await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
      await pg.locator('#tempo').getByRole('button', { name: 'Sign in to Tempo' }).click(); await pg.waitForTimeout(500);
      if (plan === 'broken') { broken = true; await pg.evaluate(() => Object.keys(localStorage).filter((k) => /tempo/i.test(k) && !/auth|token|sb-/i.test(k)).forEach((k) => localStorage.removeItem(k))); }
    }
    await pg.goto(APP + '#' + route); await pg.reload(); await pg.waitForSelector(route === 'today' ? '.dl' : route === 'plan' ? '.ph-pill' : '.daybar'); await pg.waitForFunction(() => !/Reading your day/.test(document.body.innerText), null, { timeout: 15_000 }).catch(() => {}); await pg.waitForTimeout(900);
    return { ctx, pg, items, num: async () => parseInt(await pg.locator('.dl-num').innerText(), 10), txt: async (s) => (await pg.locator(s).first().innerText()).replace(/\s*\n\s*/g, ' | ') };
  }
  const shot = (pg, name, full = true) => pg.screenshot({ path: `${OUT}daymark-${name}.png`, fullPage: full });
  const fits = (pg, w) => pg.evaluate((w) => document.documentElement.scrollWidth <= w, w);
  const scenes = {};

  scenes.midday = async () => {
    const { ctx, pg, items, num, txt } = await open(790), s0 = await num();
    check(`13:10: a score (${s0}) and it's behind the plan, said first (${await txt('.dl-gaps')})`, s0 > 0 && s0 < 60 && /^\d+ behind your plan/.test(await txt('.dl-gaps')) && /your usual/.test(await txt('.dl-gaps')));
    check('no "+n" for data that just loaded', await pg.locator('.dl-num em').count() === 0);
    const n = await pg.locator('.dl-notes li').allInnerTexts();
    check(`one or two small notes, each with what to do (${n.join(' / ')})`, n.length >= 1 && n.length <= 3 && /isn't started/.test(n.join()) && /10 minutes on it now counts/.test(n.join()));
    check(`the main thing is next (${await txt('#dl-focus')})`, /Client edit for the shoe brand/.test(await txt('#dl-focus')) && /2 h, was at 10:00/.test(await txt('#dl-focus')) && /Pick another/.test(await txt('#dl-focus')));
    check(`the goal is on the line (${await pg.locator('.dl-chart svg').getAttribute('aria-label')})`, /with Client edit for the shoe brand done/.test(await pg.locator('.dl-chart svg').getAttribute('aria-label')));
    check(`what follows, one without a time among it (${await txt('.dl-next')})`, /any/.test(await txt('.dl-next')));
    const bars = await pg.locator('.dl-bars button').evaluateAll((e) => e.map((x) => x.getAttribute('aria-label')));
    check(`7 days, the unopened one blank (${bars.join(', ')})`, bars.length === 7 && bars.filter((x) => /not opened/.test(x)).length === 1 && /^Today/.test(bars[6]));
    check(`the number is in the tabs too (${await pg.locator('.daytab').innerText()})`, +(await pg.locator('.daytab').innerText()) === s0);
    check('nothing scrolls sideways', await fits(pg, 390));
    await shot(pg, 'midday');
    // Start, 40 minutes, Done: the score goes up on its own, then at once
    await pg.locator('#dl-focus').getByRole('button', { name: 'Start' }).click(); await pg.waitForSelector('#dl-focus[data-on]', { timeout: 8000 }).catch(() => {});
    check(`Start: it runs (${items.find((x) => x.id === 'edit').state}; ${await txt('#dl-focus')})`, items.find((x) => x.id === 'edit').state === 'running' && /On now/.test(await txt('#dl-focus')));
    await pg.clock.fastForward(40 * 60_000); await pg.waitForTimeout(500);
    const s1 = await num();
    check(`40 minutes on it: the score went up while it ran (${s0} to ${s1})`, s1 > s0);
    check(`…and starting late isn't "ahead of plan" (${await txt('.dl-gaps')})`, /behind your plan/.test(await txt('.dl-gaps')));
    await shot(pg, 'running', false);
    await pg.locator('#dl-focus').getByRole('button', { name: 'Done' }).click(); await pg.waitForTimeout(600);
    const s2 = await num();
    check(`Done: ${s1} to ${s2}, and it says so (${await pg.locator('.dl-num em').allInnerTexts()})`, s2 > s1 && await pg.locator('.dl-num em').count() === 1);
    check(`…and the note turns good (${await txt('.dl-notes')})`, /is done/.test(await txt('.dl-notes')));
    await shot(pg, 'done', false);
    await ctx.close();
  };
  scenes.sheets = async () => {
    const { ctx, pg, num, txt } = await open(790);
    await pg.locator('.dl-top').click(); await pg.waitForSelector('.sheet.ds'); await pg.waitForTimeout(300);
    const pts = (await pg.locator('.ds-why .pts').allInnerTexts()).map((x) => parseInt(x, 10));
    check(`why: the parts add up to the score (${pts.join('+')} = ${await num()})`, pts.reduce((a, x) => a + x, 0) === await num());
    await shot(pg, 'why', false);
    await pg.keyboard.press('Escape'); check('Esc closes it', await pg.locator('.sheet.ds').count() === 0);
    await pg.locator('.dl-bars button').nth(3).click(); await pg.waitForTimeout(200);
    check(`the blank day says why it's blank (${await txt('.sheet.ds')})`, /Nothing opened or logged/.test(await txt('.sheet.ds')));
    await pg.locator('.sheet.ds').getByRole('button', { name: 'Day off' }).click(); await pg.getByRole('button', { name: 'Close' }).click();
    check('…and can be called a day off afterwards', /day off/.test(await pg.locator('.dl-bars button').nth(3).getAttribute('aria-label')));
    // another main thing, with a deadline
    await pg.locator('#dl-focus').getByRole('button', { name: 'Pick another' }).click(); await pg.waitForTimeout(200);
    check('lunch is no main thing', await pg.locator('.sheet.ds').getByRole('radio', { name: /Lunch/ }).count() === 0 && await pg.locator('.sheet.ds').getByRole('radio').count() === 4);
    await pg.locator('.sheet.ds').getByRole('radio', { name: /personal brand/ }).click();
    await pg.locator('.sheet.ds input[type=time]').fill('13:05'); await shot(pg, 'pick', false);
    await pg.locator('.sheet.ds').getByRole('button', { name: 'Set it' }).click(); await pg.waitForTimeout(200);
    check(`the star moves, its deadline shows (${await txt('#dl-focus')})`, /personal brand/.test(await txt('#dl-focus')) && /due 13:05/.test(await txt('#dl-focus')));
    check(`…and late is said plainly (${(await pg.locator('.dl-notes li').allInnerTexts()).join(' / ')})`, /was due 13:05/.test((await pg.locator('.dl-notes li').allInnerTexts()).join()));
    await pg.reload(); await pg.waitForSelector('#dl-focus h2'); await pg.waitForTimeout(500);
    check('…and is still there after a reload', /personal brand/.test(await txt('#dl-focus')));
    const before = await num();
    await pg.locator('.dl-kind').getByRole('button', { name: 'Sick' }).click(); await pg.waitForTimeout(200);
    check(`sick: still scored, moving left out (${before} to ${await num()})`, await num() >= 0 && await pg.locator('.dl-kind').getByRole('button', { name: 'Sick' }).getAttribute('aria-pressed') === 'true');
    await pg.locator('.dl-kind').getByRole('button', { name: 'Day off', exact: true }).click(); await pg.waitForTimeout(200);
    check(`day off: no score at all (${await txt('.dl-off')})`, await pg.locator('.dl-num').count() === 0 && await pg.locator('.daytab').count() === 0);
    await shot(pg, 'off');
    await pg.getByRole('button', { name: 'Score it after all' }).click(); check('…one tap back', await pg.locator('.dl-num').count() === 1);
    await ctx.close();
  };
  // PLAN 265: work isn't lost or faked
  const said = (pg) => pg.locator('.toast span').innerText().catch(() => 'no toast'), hm = (m) => (m == null ? 'none' : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`);
  const undo = async (pg) => { await pg.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await pg.waitForTimeout(900); };
  scenes.paused = async () => {
    const { ctx, pg, items, txt } = await open(600), it = (id) => items.find((x) => x.id === id), rest = () => items.find((x) => x.parent_id === 'edit');
    await pg.locator('#dl-focus').getByRole('button', { name: 'Start' }).click(); await pg.waitForSelector('#dl-focus[data-on]');
    await pg.clock.fastForward(35 * 60_000); await pg.waitForTimeout(500);
    const start = async () => { await pg.locator('.dl-next').getByRole('button', { name: /^Start .*personal brand/ }).click(); await pg.waitForTimeout(1000); };
    await start();
    check(`another one started: the first is paused, not done (${await said(pg)})`, /Client edit for the shoe brand paused, 1 h 2\d min left at \d\d:\d\d/.test(await said(pg)) && it('script').state === 'running');
    check(`…what's left is on the plan, 35 minutes are kept (${it('edit').state} ${it('edit').dur_min} min, rest ${rest() && `${hm(rest().start_min)} ${rest().dur_min} min`})`, it('edit').dur_min >= 35 && it('edit').dur_min < 40 && it('edit').estimate_min === 120 && rest()?.dur_min === 120 - it('edit').dur_min && rest().state === 'planned' && rest().start_min > 635);
    await pg.locator('.dl-top').click(); await pg.waitForSelector('.sheet.ds');
    check(`…and the main thing isn't done (${await txt('.ds-why li[data-id=main]')})`, /3[5-9] min in so far/.test(await txt('.ds-why li[data-id=main]')));
    await shot(pg, 'paused', false); await pg.keyboard.press('Escape');
    await undo(pg);
    for (let n = 0; n < 40 && !(it('edit').state === 'running' && it('script').start_min === 780); n++) await pg.waitForTimeout(200); // the writes go one after another
    check(`Undo: it runs on, no leftover (${it('edit').state} ${it('edit').dur_min} min, script ${it('script').state} ${hm(it('script').start_min)})`, it('edit').state === 'running' && it('edit').dur_min === 120 && !rest() && it('script').state === 'planned' && it('script').start_min === 780);
    await ctx.close();
  };
  scenes.fitin = async () => { // 18:50, everything slipped
    const bf = row('bf', D, 'Breakfast', 480, 20, { category: 'food' }), lost = row('walk', D, 'Tidy desk', null, 20, { plan_start_min: 1000, category: 'home' }), tt = row('tt', D, 'TikTok', 1000, 30, { category: 'slop', state: 'done', plan_start_min: null, actual_start: iso(D, 1000), actual_end: iso(D, 1030) });
    const e = await open(1130, { today: [bf, ...TODAY(), lost, tt], route: 'plan' }), at2 = (id) => e.items.find((x) => x.id === id);
    check(`scrolling nobody planned gets no tick (${(await e.pg.locator('.bp-b', { hasText: 'TikTok' }).innerText()).split('\n')[0]})`, !/✓/.test(await e.pg.locator('.bp-b', { hasText: 'TikTok' }).innerText()));
    await e.pg.locator('.bp-late').getByRole('button', { name: /missed in/ }).click(); await e.pg.waitForTimeout(900);
    check(`fit them in: work goes in, breakfast and lunch are left out, all named (${await said(e.pg)})`, /Client edit for the shoe brand 18:5\d/.test(await said(e.pg)) && /Breakfast and Lunch left out/.test(await said(e.pg)) && at2('bf').state === 'skipped' && at2('edit').start_min >= 1130 && at2('script').start_min >= 1130);
    await shot(e.pg, 'fitin', false);
    await undo(e.pg); check(`…Undo puts all of it back (${hm(at2('edit').start_min)}, Breakfast ${at2('bf').state})`, at2('edit').start_min === 600 && at2('bf').state === 'planned' && at2('bf').start_min === 480);
    await e.ctx.close();
  };
  scenes.freed = async () => { // done early: the one that lost its time is back
    const o = await open(840, { today: [row('edit', D, 'Client edit', 800, 240, { state: 'running', actual_start: iso(D, 800) }), row('desk', D, 'Tidy desk', null, 20, { plan_start_min: 900, category: 'home' })] }), desk = () => o.items.find((x) => x.id === 'desk');
    await o.pg.locator('#dl-focus').getByRole('button', { name: 'Done' }).click(); await o.pg.waitForTimeout(1000);
    check(`time comes free: Tidy desk has one again (${hm(desk().start_min)}; ${await said(o.pg)})`, desk().start_min >= 900 && /Tidy desk is back, at 15:0\d/.test(await said(o.pg)));
    await undo(o.pg); check(`…Undo: off again (${hm(desk().start_min)})`, desk().start_min === null && desk().plan_start_min === null);
    await o.ctx.close();
  };
  scenes.sick = async () => {
    const s = await open(790, { today: [...TODAY(), row('gym', D, 'Gym', 1020, 60, { category: 'health' })] }), si = (id) => s.items.find((x) => x.id === id);
    await s.pg.locator('.dl-kind').getByRole('button', { name: 'Sick' }).click(); await s.pg.waitForTimeout(300);
    check(`sick: no "behind" anywhere (${await s.txt('.dl-gaps')})`, /Sick day, take it easy/.test(await s.txt('.dl-gaps')) && !/behind|isn't started/.test(await s.pg.locator('.dl').allInnerTexts().then((x) => x.join())));
    await shot(s.pg, 'sick', false);
    await s.pg.getByRole('button', { name: 'Lighten today' }).click(); await s.pg.waitForTimeout(900);
    check(`lighter: gym off, other work tomorrow, main thing and reading stay (${await said(s.pg)})`, si('gym').state === 'skipped' && si('script').day === TOMORROW()[0].day && si('script').start_min === null && si('edit').day === D && si('read').day === D && /Gym left out/.test(await said(s.pg)) && /moved to tomorrow/.test(await said(s.pg)));
    check('…and the offer is gone', await s.pg.getByRole('button', { name: 'Lighten today' }).count() === 0);
    await undo(s.pg); check(`…Undo: the whole day back (${si('script').day} ${hm(si('script').start_min)}, gym ${si('gym').state})`, si('script').day === D && si('script').start_min === 780 && si('gym').state === 'planned');
    await s.ctx.close();
  };
  scenes.evening = async () => {
    const t = TODAY().map((i) => (['edit', 'script', 'film'].includes(i.id) ? { ...i, state: 'done', actual_start: iso(D, i.start_min), actual_end: iso(D, i.start_min + i.dur_min) } : i));
    const { ctx, pg, num, txt } = await open(1270, { today: t });
    check(`21:10 after a full day: ahead (${await num()}, ${await txt('.dl-gaps')})`, await num() > 55 && /ahead of your usual/.test(await txt('.dl-gaps')));
    check(`from 20:00 tomorrow's one thing (${await txt('.dl-tm')})`, /Pick tomorrow's main thing/.test(await txt('.dl-tm')));
    await pg.locator('.dl-tm').click(); await pg.waitForTimeout(200);
    check(`…the longest work block first, done by its end (${await pg.locator('.sheet.ds input').inputValue()})`, await pg.locator('.sheet.ds input').inputValue() === '11:00');
    await pg.locator('.sheet.ds').getByRole('button', { name: 'Set it' }).click(); await pg.waitForTimeout(200);
    check(`…set (${await txt('.dl-tm')})`, /Cut the launch video/.test(await txt('.dl-tm')) && /due 11:00/.test(await txt('.dl-tm')));
    await shot(pg, 'evening'); await ctx.close();
  };
  scenes.edges = async () => {
    let o = await open(465); // 07:45, just up
    check(`07:45: no nagging (${await o.pg.locator('.dl-notes .good, .dl-notes li').allInnerTexts()})`, await o.pg.locator('.dl-notes li:not(.good)').count() === 0);
    await shot(o.pg, 'morning'); await o.ctx.close();
    o = await open(40, { day: plus(D, 1) }); // 00:40 is still yesterday evening
    check(`00:40: still Wednesday's score (${await o.num()})`, await o.num() > 0 && /^Today/.test(await o.pg.locator('.dl-bars button').nth(6).getAttribute('aria-label')));
    check('…nothing new to start, no "+n" for the plan coming in', await o.pg.locator('.dl-go, .dl-next, .dl-num em').count() === 0 && /That's the day/.test(await o.pg.locator('.dl').first().innerText()));
    await shot(o.pg, 'midnight'); await o.ctx.close();
  };
  scenes.empty = async () => {
    let o = await open(790, { plan: 'none', history: false });
    check(`nothing at all: it asks for the plan, no gap made up (${await o.txt('.dl')})`, /Link your plan/.test(await o.txt('.dl')) && !/behind|ahead/.test(await o.txt('.dl')));
    await shot(o.pg, 'empty'); await o.ctx.close();
    o = await open(790, { plan: 'broken' });
    check(`the plan is down: said, not scored as zero (${await o.txt('.dl')})`, !/isn't started|behind your/.test(await o.txt('.dl')) && /didn't load/.test(await o.txt('.dl')) && (await o.pg.locator('.dl-bars button').first().getAttribute('aria-label')) === 'Thu: not loaded');
    await shot(o.pg, 'broken'); await o.ctx.close();
  };
  scenes.bar = async () => {
    const o = await open(790, { route: 'log' });
    for (const r of ['log', 'workout', 'insights/sleep', 'ai', 'journal']) {
      await o.pg.goto(APP + '#' + r); await o.pg.waitForTimeout(500);
      check(`${r}: the score bar (${(await o.pg.locator('.daybar').allInnerTexts()).join().replace(/\n/g, ' ')})`, await o.pg.locator('.daybar').count() === 1 && await fits(o.pg, 390));
      await shot(o.pg, 'bar-' + r.replace('/', '-'), false);
    }
    await o.pg.goto(APP + '#plan'); await o.pg.waitForSelector('.ph-pill');
    check(`plan: its own score pill, no bar (${(await o.pg.locator('.ph-pill').innerText()).replace(/\n/g, ' ')})`, await o.pg.locator('.daybar').count() === 0 && /\d/.test(await o.pg.locator('.ph-pill').innerText()));
    await o.pg.goto(APP + '#log'); await o.pg.locator('.daybar').click(); await o.pg.waitForSelector('.dl');
    check('…a tap opens Today, which has no bar of its own', await o.pg.locator('.daybar').count() === 0);
    await o.ctx.close();
  };
  scenes.wide = async () => {
    const o = await open(790, { w: 1280 });
    check('1280 px: fits', await fits(o.pg, 1280));
    await shot(o.pg, 'wide'); await o.ctx.close();
  };
  // PLAN 265: Today is one screen on his phone; the rest is one tap away
  for (const [name, time, o1] of [['morning', 465, {}], ['noon', 790, {}], ['evening', 1270, {}], ['noplan', 790, { plan: 'none' }], ['first', 790, { today: [], history: false }],
    // on his Home Screen: 844 less the clock (47) and the home bar (28 more than the browser's)
    ['installed', 790, { height: 769, installed: true }], ['installed-evening', 1270, { height: 769, installed: true }]]) scenes['one-' + name] = async () => {
    const { ctx, pg } = await open(time, { ...o1, more: 'closed' });
    const h = await pg.evaluate(() => document.documentElement.scrollHeight), end = await pg.evaluate(() => Math.round(document.querySelector('nav.tabs').getBoundingClientRect().top - document.querySelector('.t2-more').getBoundingClientRect().bottom));
    if (process.env.ROWS) console.log(name, h, end, JSON.stringify(await pg.evaluate(() => [...document.querySelectorAll('.t2-head, .dl > *, .dl > * > *, .t2-more')].filter((e) => e.offsetHeight > 20 && (e.parentElement.className === 'dl' || !e.closest('.dl') || e.parentElement.className !== 'dl')).filter((e) => /t2-head|dl-|say$|t3-top|t2-more/.test(e.className)).map((e) => `${e.className.replace('card ', '')} ${Math.round(e.getBoundingClientRect().top)}+${e.offsetHeight}`))));
    await shot(pg, 'one-' + name, false);
    check(`one screen, ${name}: nothing to scroll (${h} px of ${o1.height ?? 844}, ${end} px spare above the tabs)`, h <= (o1.height ?? 844) && end >= 0);
    await ctx.close();
  };
  scenes.more = async () => {
    const { ctx, pg, txt } = await open(790, { more: 'closed' }), fold = pg.locator('.t2-fold'), btn = pg.locator('.t2-more');
    check(`one line for the rest, saying what's in it (${await txt('.t2-more')})`, /More for today/.test(await txt('.t2-more')) && await btn.getAttribute('aria-expanded') === 'false' && !(await fold.isVisible().catch(() => false)));
    await btn.click(); await pg.waitForTimeout(300);
    check('…a tap opens it: notes, kind of day, the rest', await fold.isVisible() && await pg.locator('.dl-kind').isVisible() && await btn.getAttribute('aria-expanded') === 'true');
    await btn.click(); await pg.waitForTimeout(300); check('…and shuts it', !(await fold.isVisible().catch(() => false)));
    await pg.locator('.t3-top [data-card=feel]').click(); await pg.waitForTimeout(500);
    check('the feeling tile opens the check-in', await pg.locator('#feel').isVisible());
    await shot(pg, 'more-feel', false); await ctx.close();
  };
  scenes.followInsights = async () => {
    const entries=Array.from({length:7},(_,k)=>({id:'egg'+k,at:at(plus(D,-k-1),750),kind:'food',name:'Egg',grams:60,macros:{kcal:90,p:6,c:0,f:5}}));
    const {ctx,pg,items}=await open(840,{entries,route:'insights/three',w:320});
    pg.setDefaultTimeout(7500);
    const card=pg.locator('[data-kind=change]');
    await card.getByText('Another time').waitFor();
    const before=await card.locator('.fr-time').innerText();
    await card.getByText('Another time').click();
    check('Insights can change the proposed time',before!==await card.locator('.fr-time').innerText());
    await shot(pg,'follow-insight',false);
    await card.getByText('Add lunch prep').click();
    await pg.waitForSelector('.toast');
    check('prep scheduled once on the plan',items.filter(i=>i.day===plus(D,1)&&i.title==='Plan protein for lunch').length===1 && await fits(pg,320));
    await undo(pg);
    check('undo removes the follow-up as well',!items.some(i=>i.title==='Plan protein for lunch') && !await pg.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('healthos.v1:u-test.loop')).trials).flat().length));
    await ctx.close();
  };
  scenes.followFailed = async () => {
    const {ctx,pg,items}=await open(1270,{more:'closed',w:1280});
    pg.setDefaultTimeout(7500);
    const button = name=>pg.getByRole('button',{name,exact:true});
    await button('Save my day').click();
    const edit=items.find(i=>i.id==='edit');
    await pg.route('**/rest/v1/intervals**', r=>r.request().method()==='POST'?r.fulfill({status:500,json:{message:'unavailable'}}):r.fallback());
    await button('Start 10 minutes').click();
    await pg.waitForSelector('.follow [role=alert]');
    check('refused timer write restores everything',edit.day===D && edit.dur_min===120 && !items.some(i=>i.parent_id==='edit'));
    await pg.route('**/rest/v1/recurrences**', r=>r.fulfill({status:200,json:[{id:'early',active:true,title:'Daily meeting',at_min:420,dur_min:120,locked:true}]}));
    await button('Move to tomorrow').click();
    await pg.locator('.follow').getByText(/plan changed/i).waitFor();
    check('checking a conflicting habit creates no copies',edit.day===D && !items.some(i=>i.recurrence_id==='early'));
    await pg.unroute('**/rest/v1/recurrences**');
    items.push(row('newCall',plus(D,1),'New call',420,120,{locked:true}));
    await button('Move to tomorrow').click();
    await pg.locator('.follow').getByText(/plan changed/i).waitFor();
    check('a new meeting blocks the stale preview',edit.day===D && edit.dur_min===120);
    await ctx.close();
  };
  scenes.follow = async () => {
    const {ctx,pg,items,txt}=await open(1270,{more:'closed'});
    pg.setDefaultTimeout(7500);
    const button = name=>pg.getByRole('button',{name,exact:true});
    const edit = ()=>items.find(x=>x.id==='edit');
    const history=async()=>JSON.stringify([items.filter(i=>i.day<D),await pg.evaluate(()=>JSON.parse(localStorage.getItem('healthos.v1:u-test')).entries)]);
    const before=await history();
    await button('Save my day').click(); await shot(pg,'rescue',false);
    check('10 min now, 110 tomorrow', /1 h 50/.test(await txt('.follow')) && /Tomorrow/.test(await txt('.follow')));
    await button('Start 10 minutes').click(); await pg.waitForSelector('.toast');
    check('started with an open remainder',edit().day===plus(D,1) && edit().dur_min===110 && items.some(i=>i.state==='running'&&i.parent_id==='edit'));
    await undo(pg);
    check('undo restores the original and clears the starter',edit().day===D && edit().dur_min===120 && !items.some(i=>i.parent_id==='edit'));
    await button('Save my day').click(); await button('Move to tomorrow').click();await pg.waitForSelector('.toast');
    check('moved whole, other work stays fixed',edit().day===plus(D,1)&&edit().dur_min===120&&items.find(i=>i.id==='t1').start_min===540);
    await undo(pg);
    await button('Review day').click();await shot(pg,'evening-review',false);
    check('Evening preview fits',await fits(pg,390));
    await pg.getByLabel('New task').fill('Client edit');
    check('usual task already proposed, no duplicate', await pg.locator('.follow form button').isDisabled());
    check('learned two hours from tracked edits', /Usually 2 h across/.test(await txt('.follow')));
    await pg.getByLabel('New task').fill('Review new cut'); await pg.locator('.follow form button').click();
    await pg.getByRole('checkbox',{name:'Client edit for the shoe brand'}).uncheck();
    await button('Save tomorrow').click();await pg.waitForSelector('.toast');
    check('new task saved, unchecked task stays',items.some(i=>i.title==='Review new cut'&&i.day===plus(D,1)) && edit().day===D);
    await undo(pg);check('evening undo',!items.some(i=>i.title==='Review new cut') && items.find(i=>i.id==='film').day===D);
    await pg.goto(APP+'#insights/three');await pg.locator('.loop summary').click();await pg.waitForTimeout(250);
    check('counts actions locally',/1 evening plans saved/.test(await txt('.loop')));
    await button('Pause and clear').click();
    check('original entries and historical plan rows survive saves, undo and clearing feedback',before===await history());
    check('clear and pause counts',await pg.evaluate(()=>{const l=JSON.parse(localStorage.getItem('healthos.v1:u-test.loop'));return l.off&&!Object.keys(l.days).length;}));
    await ctx.close();
  };
  await Promise.all(Object.entries(scenes).filter(([k]) => !process.env.SCENES || k.startsWith(process.env.SCENES)).map(([k, f]) => f().catch((e) => { console.log(`CRASH ${k}: ${e.message}`); process.exitCode = 1; })));
  console.log('errors:', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
