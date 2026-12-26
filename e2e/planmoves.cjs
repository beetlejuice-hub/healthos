// Moving the plan around by hand (PLAN 264; owner, 25 Dec: "it should be easy to change and add tasks, and move them around,
// start something else etc"). A fake Tempo that keeps its rows, Wed 2 Dec 10:40, 390 px: Run done, Stretch (09:00) missed,
// Deep work 10:30–12:00 due, Lunch 13:00–13:40, Email 15:00–15:30, Read with no time, an invoice left from yesterday, a Long
// run tomorrow. Drag Email onto Lunch: while it's held Lunch already makes room; let go and both are written; Undo puts both
// back. The sheet: +15, swap, the star. Running late: +15 for the rest, fit the missed one in. Tomorrow: add there, what it
// lands on moves, Undo takes it away; yesterday's leftover can be lined up. Start it now. A refused write goes back.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch({ args: ['--mute-audio'] }); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  await ctx.route('**/api/ai?**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not in this test"}' }));
  const D = '2026-12-02', TOM = '2026-12-03';
  const row = (id, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day: D, title, category: 'work', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur, state: 'planned', alongside: false, open_ended: false, locked: false, actual_start: null, actual_end: null, recurrence_id: null, parent_id: null, notes: null, steps: null, ...extra });
  const RECS = [];
  const items = [
    row('run', 'Run', 420, 45, { category: 'health', state: 'done' }), row('stretch', 'Stretch', 540, 15, { category: 'health' }),
    row('deep', 'Deep work', 630, 90, { notes: 'Chapter 3 outline, then the two figures.' }), row('lunch', 'Lunch', 780, 40, { category: 'food' }),
    row('read', 'Read 20 pages', null, 30, { plan_start_min: null }), row('email', 'Email', 900, 30), row('long', 'Long run', 480, 60, { day: TOM, category: 'health' }),
    row('old', 'Send invoice', 600, 20, { day: '2026-12-01' }),
  ];
  const reminders = []; let refuse = false;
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
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date(`${D}T10:40:00`) });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|500/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  await pg.locator('#tempo').getByLabel('Tempo email').fill('me@tempo.test'); await pg.locator('#tempo').getByLabel('Tempo password').fill('x');
  await pg.locator('#tempo').getByRole('button', { name: 'Sign in to Tempo' }).click(); await pg.waitForTimeout(500);
  const it = (id) => items.find((x) => x.id === id), hm = (m) => m == null ? 'none' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const say = (...ids) => ids.map((i) => `${i} ${hm(it(i)?.start_min)}`).join(', ');
  const toast = async () => (await pg.locator('.toast span').innerText().catch(() => 'no toast'));
  const undo = async () => { await pg.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await pg.waitForTimeout(600); };
  const block = (t) => pg.locator('.bp-b', { hasText: t }).first();
  const boxes = () => pg.locator('.bp-b').evaluateAll((l) => Object.fromEntries(l.map((e) => [e.querySelector('b').textContent.replace(/^[✓★ ]+/, ''), Math.round(e.offsetTop)])));
  await pg.goto(APP + '#plan'); await pg.waitForSelector('.pg-col'); await pg.waitForTimeout(500);
  await pg.screenshot({ path: OUT + 'planmoves-top.png' });
  const wait = pg.locator('.pp-chip', { hasText: 'waiting' }), day = (d) => pg.locator(`.ph-day[data-day="${d}"]`).click();

  // held: the others make room before he lets go
  const drag = async (t, dy, drop = true) => {
    await block(t).evaluate((e) => e.scrollIntoView({ block: 'center' })); await pg.waitForTimeout(150);
    const r = await block(t).boundingBox(); await pg.mouse.move(r.x + 60, r.y + 10); await pg.mouse.down();
    for (let n = 1; n <= 8; n++) await pg.mouse.move(r.x + 60, r.y + 10 + (dy * n) / 8);
    await pg.waitForTimeout(300); if (drop) { await pg.mouse.up(); await pg.waitForTimeout(600); }
  };
  const PX = await pg.evaluate(() => { const h = [...document.querySelectorAll('.pg-hour')]; return (h[1].offsetTop - h[0].offsetTop) / 60; });
  const was = await boxes();
  await drag('Email', -120 * PX, false);
  const held = await boxes();
  check(`held over Lunch: Lunch makes room (${was.Lunch} → ${held.Lunch}), nothing written yet (${say('email', 'lunch')})`, held.Lunch > was.Lunch && held.Email < held.Lunch && it('email').start_min === 900);
  check(`…and says when it lands (${(await block('Email').innerText()).replace(/\n/g, ' ')})`, /13:00 to 13:30/.test(await block('Email').innerText()));
  await pg.screenshot({ path: OUT + 'planmoves-drag.png' });
  await pg.mouse.up(); await pg.waitForTimeout(700);
  check(`let go: Email 13:00, Lunch after it (${say('email', 'lunch')})`, it('email').start_min === 780 && it('email').plan_start_min === 780 && it('lunch').start_min === 815);
  check('…Lunch keeps its own plan (it was pushed, not moved)', it('lunch').plan_start_min === 780);
  check(`…it says so (${await toast()})`, /Email to 13:00 · Lunch now 13:35/.test(await toast()));
  check('…and the drop opened nothing', await pg.locator('.es').count() === 0);
  await pg.screenshot({ path: OUT + 'planmoves-toast.png' });
  await undo();
  check(`Undo: both back (${say('email', 'lunch')})`, it('email').start_min === 900 && it('email').plan_start_min === 900 && it('lunch').start_min === 780);

  // a refused write: the screen goes back and says it
  refuse = true; await drag('Email', -120 * PX); await pg.waitForTimeout(500);
  check(`refused: the message shows (${(await pg.locator('.bp-err').innerText().catch(() => 'none')).slice(0, 60)})`, await pg.locator('.bp-err').count() === 1 && !/object Object/.test(await pg.locator('.bp-err').innerText()));
  check('…no Undo for what didn\'t happen', await pg.locator('.toast').count() === 0);
  const row0 = it('email'); Object.assign(row0, { start_min: 900, plan_start_min: 900 }); await pg.locator('.bp-err button').click(); await pg.reload(); await pg.waitForSelector('.pg-col'); await pg.waitForTimeout(600);

  // the sheet: +15, swap, star
  const es = pg.locator('.es').first(), sel = pg.locator('.pp-sel'), sheet = async (t) => { await block(t).click(); await sel.getByRole('button', { name: /Steps, note, repeat/ }).click(); await pg.waitForSelector('.es'); };
  await block('Lunch').click(); await sel.waitFor();
  check(`tap: the panel is Lunch, its few buttons (${(await sel.innerText()).replace(/\n/g, ' ')})`, /Lunch/.test(await sel.innerText()) && await sel.getByRole('button').count() <= 10 && await pg.locator('.es').count() === 0);
  await pg.screenshot({ path: OUT + 'planmoves-panel.png' });
  await sel.getByRole('button', { name: 'Longer' }).click(); await pg.waitForTimeout(600);
  check(`+ makes it longer, Email had room (${it('lunch').dur_min} min, ${say('email')})`, it('lunch').dur_min > 40 && it('email').start_min === 900);
  await undo(); check(`…Undo (${it('lunch').dur_min} min)`, it('lunch').dur_min === 40);
  await block('Lunch').evaluate((e) => e.scrollIntoView({ block: 'center' })); await pg.waitForTimeout(200);
  { const g = await pg.locator('.pg-edge i').last().boundingBox(), x = g.x + g.width / 2, y = g.y + g.height / 2; await pg.mouse.move(x, y); await pg.mouse.down(); for (let n = 1; n <= 6; n++) await pg.mouse.move(x, y + 30 * PX * n / 6); await pg.waitForTimeout(200); await pg.mouse.up(); await pg.waitForTimeout(700); }
  check(`its edge pulled down half an hour (${it('lunch').dur_min} min, still ${say('lunch')})`, it('lunch').dur_min === 70 && it('lunch').start_min === 780);
  await undo();
  await sel.getByRole('button', { name: 'Tomorrow', exact: true }).click(); await pg.waitForTimeout(900);
  check(`Tomorrow: the same time there (${it('lunch').day} ${say('lunch')}; ${await toast()})`, it('lunch').day === TOM && it('lunch').start_min === 780 && await block('Lunch').count() === 0);
  await undo(); check(`…Undo: today again (${it('lunch').day})`, it('lunch').day === D && await block('Lunch').count() === 1);
  await sheet('Lunch');
  await es.getByRole('button', { name: /^More/ }).click(); await es.getByRole('button', { name: '15 min later' }).click(); await pg.waitForTimeout(600);
  check(`sheet +15 (${say('lunch')})`, it('lunch').start_min === 795);
  await pg.screenshot({ path: OUT + 'planmoves-sheet.png' });
  await es.getByRole('button', { name: '15 min earlier' }).click(); await pg.waitForTimeout(600);
  check(`sheet −15 (${say('lunch')})`, it('lunch').start_min === 780);
  await es.getByRole('button', { name: 'Swap with…' }).click(); await pg.waitForTimeout(150);
  const list = await es.locator('.es-swap button b').allTextContents();
  check(`Swap with…: what can move, no missed or done one (${JSON.stringify(list)})`, JSON.stringify(list) === '["Deep work","Email"]');
  await pg.screenshot({ path: OUT + 'planmoves-swap.png' });
  await es.locator('.es-swap').getByRole('button', { name: /Email/ }).click(); await pg.waitForTimeout(700);
  check(`…swapped (${say('email', 'lunch')}; ${await toast()})`, it('email').start_min === 780 && it('lunch').start_min === 890 && /Swapped Lunch and Email/.test(await toast()));
  await undo(); check(`…and back (${say('email', 'lunch')})`, it('email').start_min === 900 && it('lunch').start_min === 780);

  // the main thing
  if (await pg.locator('.es').count()) await es.getByRole('button', { name: 'Close' }).click(); await pg.waitForTimeout(200);
  check(`no main thing yet: it asks (${await pg.locator('.pp-main').getAttribute('aria-label')})`, /Pick today's main thing/.test(await pg.locator('.pp-main').getAttribute('aria-label')));
  await block('Deep work').click(); await sel.getByRole('button', { name: "Make it the day's main thing" }).click(); await pg.waitForTimeout(200);
  await sel.getByRole('button', { name: 'Close' }).click(); await pg.waitForTimeout(200);
  check(`starred from its panel (${(await pg.locator('.pp-main').innerText()).replace(/\n/g, ' ')})`, /Deep work, by 12:00/.test((await pg.locator('.pp-main').innerText()).replace(/\n/g, ' ')));
  check('…and on the block', await pg.getByRole('button', { name: 'Deep work, 10:30 to 12:00, main thing' }).count() === 1);

  // running late
  const late = pg.locator('.bp-late');
  check(`running late: the row is there (${(await late.innerText()).replace(/\n/g, ' ')})`, /Fit Stretch in/.test(await late.innerText()));
  await late.getByRole('button', { name: 'Everything after this 15 min later' }).click(); await pg.waitForTimeout(700);
  check(`+15: Deep work from 10:55, Lunch had room (${say('deep', 'lunch', 'email')}; ${await toast()})`, it('deep').start_min === 655 && it('lunch').start_min === 780);
  check(`…the main thing's time goes along (${(await pg.locator('.pp-main').innerText()).replace(/\n/g, ' ')})`, /by 12:25/.test(await pg.locator('.pp-main').innerText()));
  await undo(); check(`…back, its time too (${say('deep')})`, it('deep').start_min === 630 && /by 12:00/.test(await pg.locator('.pp-main').innerText()));
  await late.getByRole('button', { name: 'Fit Stretch in' }).click(); await pg.waitForTimeout(700);
  check(`fitted in after Deep work (${say('stretch')}; ${await toast()})`, it('stretch').start_min === 725 && it('deep').start_min === 630);

  // tomorrow: add there, it pushes, undo takes it away; what's left over is lined up
  await day(TOM); await pg.waitForSelector('.bp-b:has-text("Long run")'); await pg.waitForTimeout(400); await wait.click(); await pg.waitForSelector('.pp-wait');
  const chips = await pg.locator('.bp-chip').allInnerTexts();
  check(`tomorrow: no-time and left-over tasks are lined up (${JSON.stringify(chips.map((x) => x.replace(/\n/g, ' ')))})`, chips.some((x) => /Read 20 pages/.test(x)) && chips.some((x) => /Send invoice/.test(x)));
  const qa = pg.locator('.qa'), qin = qa.locator('.qa-in'), plus = pg.locator('.pp-plus');
  await pg.locator('.pp-wait').getByRole('button', { name: 'Close' }).click(); await plus.click(); await qin.waitFor();
  check('+ opens Add, ready to type', await qin.evaluate((e) => e === document.activeElement));
  await qin.fill('Client call 30m at 8:00'); await pg.waitForTimeout(200);
  check(`Add goes to the day on screen (${await qa.locator('.qa-say').innerText()})`, /Client call.*08:00–08:30 · tomorrow/.test(await qa.locator('.qa-say').innerText()));
  await pg.screenshot({ path: OUT + 'planmoves-tomorrow-add.png' });
  await qa.getByRole('button', { name: 'Add', exact: true }).click(); await pg.waitForTimeout(900);
  const call = () => items.find((x) => x.title === 'Client call');
  check(`…saved there, Long run after it (${call() && `${call().day} ${hm(call().start_min)}`}, ${say('long')}; ${await toast()})`, call()?.day === TOM && call().start_min === 480 && it('long').start_min === 515);
  await undo(); await pg.waitForTimeout(400);
  check(`Undo: gone, Long run back (${call() ? 'still there' : 'gone'}, ${say('long')})`, !call() && it('long').start_min === 480);
  await wait.click(); await pg.locator('.bp-chip', { hasText: 'Send invoice' }).click(); await pg.locator('.bp-pick').getByRole('button', { name: /Next free/ }).click(); await pg.waitForTimeout(800);
  check(`yesterday's invoice put on tomorrow (${it('old').day} ${say('old')})`, it('old').day === TOM && it('old').start_min === 420);
  check('…on the day at once, off the lined-up row', await block('Send invoice').count() === 1 && await pg.locator('.bp-chip', { hasText: 'Send invoice' }).count() === 0);
  await undo(); check(`…Undo sends it back (${it('old').day} ${say('old')})`, it('old').day === '2026-12-01' && it('old').start_min === 600);

  // start something else, now
  await pg.locator('.ph-back').click(); await pg.waitForSelector('.bp-now'); await pg.waitForTimeout(300);
  await plus.click(); await qin.fill('Fix the invoice bug'); await qa.getByRole('button', { name: /Start it now/ }).waitFor({ timeout: 2000 }).catch(() => {});
  await pg.screenshot({ path: OUT + 'planmoves-startnow.png' });
  await qa.getByRole('button', { name: /Start it now/ }).click(); await pg.waitForTimeout(1000);
  const bug = items.find((x) => /Fix the invoice bug/.test(x.title));
  check(`Start it now: it runs (${bug && `${bug.state} ${hm(bug.start_min)}`}); Now shows it`, bug?.state === 'running' && /Fix the invoice bug/.test(await pg.locator('.bp-now').innerText()));
  check(`…it says what that moved, if anything (${await toast()})`, /^Started Fix the invoice bug/i.test(await toast()));
  await pg.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await pg.waitForTimeout(900);
  check(`…Undo: not running any more, the day as it was (${say('deep', 'lunch', 'email')})`, !items.some((x) => x.state === 'running') && it('deep').start_min === 630 && it('lunch').start_min === 780);

  // Plan and Today name the same next thing
  const one = await pg.locator('.bp-now-title').innerText();
  await pg.goto(APP + '#today'); await pg.waitForSelector('#dl-focus h2'); await pg.waitForTimeout(400);
  check(`Today's next is Plan's (${one} · ${await pg.locator('#dl-focus h2').innerText()})`, one === await pg.locator('#dl-focus h2').innerText());
  await pg.goto(APP + '#plan'); await pg.waitForSelector('.pg-col');
  await pg.setViewportSize({ width: 1280, height: 860 }); await pg.waitForTimeout(400); await pg.screenshot({ path: OUT + 'planmoves-wide.png' });

  console.log('errors: ' + JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
