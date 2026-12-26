// Say it, for the plan (PLAN 265, part 2; owner, 25 Dec: "it should be easy to change and add tasks, and move them around,
// start something else etc"). A fake Tempo that keeps its rows, Wed 2 Dec 10:40, 390 px. One box: move, push, skip, add
// tomorrow, remind, "what now" with a Start, done, and a sentence that's half food — each does it on the plan, says what
// happened (what it pushed too) and one Undo takes it all back. Lunch logged ticks Lunch; un-ticked it stays. Then tomorrow
// in two taps: Same as today and A usual Thursday, dashed on the day, one left out, Undo; an empty Thursday comes filled in
// and nothing is written before "Use this plan"; the waiting ones once each.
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
    row('old', 'Send invoice', 600, 20, { day: '2026-12-01' }), row('bank', 'Call the bank', 480, 10, { state: 'done' }),
    // the last two Thursdays, for "A usual Thursday"
    ...['2026-11-26', '2026-11-19'].flatMap((day) => [row('cl' + day, 'Client work', 540, 120, { day, state: 'done' }), row('gy' + day, 'Gym', 1080, 60, { day, category: 'health', state: 'done' })]), row('dent', 'Dentist', 780, 60, { day: '2026-11-26', state: 'done' }),
  ];
  const reminders = []; let refuse = false;
  const intervals = [], writes = [];
  const match = (u, r) => [...u.searchParams.entries()].every(([k, v]) => ['select', 'columns', 'order', 'or'].includes(k) ? true
    : /^(gte|gt|lte|lt)\./.test(v) ? (([o, x]) => (o === 'gte' ? r[k] >= x : o === 'gt' ? r[k] > x : o === 'lte' ? r[k] <= x : r[k] < x))([v.slice(0, v.indexOf('.')), v.slice(v.indexOf('.') + 1)]) : v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('in.(') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k])) : v === 'is.null' ? r[k] == null : true);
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
    if (m === 'POST') { const body = req.postDataJSON(), add = [body].flat().map((x, n) => ({ id: 'n' + (table.length + 1 + n), alongside: false, open_ended: false, recurrence_id: null, parent_id: null, done_at: null, ...x })); table.push(...add); writes.push({ t, op: 'insert', body }); return json(201, one ? add[0] : add); }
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
  const day = (d) => items.filter((x) => x.day === d && x.state !== 'skipped');
  await pg.goto(APP + '#today'); await pg.waitForSelector('.say-box');
  await pg.waitForTimeout(500);
  const box = pg.locator('.say-box input, .say-box textarea').first();
  const lines = async () => (await pg.locator('.say-got li:not(.say-end)').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  const tell = async (t) => { await box.fill(t); await box.press('Enter'); await pg.waitForSelector('.say-got li:not([data-busy]):not(.say-end)', { timeout: 6000 }).catch(() => {}); await pg.waitForFunction(() => !document.querySelector('.say-got [data-busy]'), null, { timeout: 6000 }).catch(() => {}); await pg.waitForTimeout(150); return lines(); };
  const undo = async () => { await pg.locator('.say-undo').click(); await pg.waitForTimeout(500); };
  const shut = async () => { await pg.locator('.say-x').click().catch(() => {}); await pg.waitForTimeout(100); };

  // 1. move, and Undo
  let l = await tell('move email to 4pm');
  check(`"move email to 4pm" (${l.join(' | ')}; ${say('email')})`, it('email').start_min === 960 && l.length === 1 && /Email → 16:00/.test(l[0]));
  await pg.screenshot({ path: OUT + 'sayplan-move.png' });
  await undo();
  check(`…Undo (${say('email')}), the list goes`, it('email').start_min === 900 && await pg.locator('.say-got').count() === 0);

  // 2. onto something else: it says what it pushed
  l = await tell('move email to 13:00');
  check(`onto Lunch: both land apart, and it's said (${l.join(' | ')}; ${say('email', 'lunch')})`, it('email').start_min === 780 && it('lunch').start_min >= 810 && /Lunch/.test(l[0]));
  await undo(); check(`…Undo puts both back (${say('email', 'lunch')})`, it('email').start_min === 900 && it('lunch').start_min === 780);

  // 3. half food, half plan: both happen, one Undo
  l = await tell('ate 2 eggs, move email to 17:00');
  check(`food and plan in one sentence (${l.join(' | ')})`, it('email').start_min === 1020 && l.length === 2 && l.some((x) => /^Food/i.test(x)));
  await pg.screenshot({ path: OUT + 'sayplan-mixed.png' });
  await undo(); check(`…one Undo for both (${say('email')})`, it('email').start_min === 900);

  // 4. everything later
  l = await tell('push everything back 30 min');
  check(`the whole rest later (${l.join(' | ')}; ${say('lunch', 'email')})`, it('lunch').start_min === 810 && it('email').start_min === 930);
  await undo(); check(`…and back (${say('lunch', 'email')})`, it('lunch').start_min === 780 && it('email').start_min === 900);

  // 5. skip, add for tomorrow, remind
  l = await tell('skip stretch'); check(`skip (${l.join(' | ')})`, it('stretch').state === 'skipped'); await undo(); check('…Undo', it('stretch').state === 'planned');
  l = await tell('add call the dentist tomorrow at 9:30 for 15 min');
  const den = items.find((x) => /call the dentist/i.test(x.title));
  check(`added tomorrow (${l.join(' | ')}; ${den && den.day} ${den && hm(den.start_min)} ${den && den.dur_min})`, !!den && den.day === TOM && den.start_min === 570 && den.dur_min === 15);
  await undo(); check('…Undo takes it off', !items.some((x) => /call the dentist/i.test(x.title)));
  l = await tell('remind me to buy milk at 18:00');
  check(`a reminder (${l.join(' | ')}; ${JSON.stringify(reminders.map((x) => [x.text, x.day, x.time_min]))})`, reminders.length === 1 && /buy milk/i.test(reminders[0].text)); await shut();
  l = await tell('move the zebra to 5pm');
  check(`a name it doesn't know changes nothing (${l.join(' | ')})`, day(D).every((x) => x.start_min !== 1020)); await shut();

  // 6. what now, Start, done
  l = await tell('what should I do now');
  check(`"what should I do now" (${l.join(' | ')})`, /Deep work/.test(l[0]) && await pg.locator('.say-start').count() === 1);
  await pg.screenshot({ path: OUT + 'sayplan-now.png' });
  await pg.locator('.say-start').click(); await pg.waitForTimeout(600);
  check(`…Start starts it (${it('deep').state})`, it('deep').state === 'running');
  await pg.clock.fastForward(20 * 60_000); await pg.waitForTimeout(300);
  l = await tell('done with deep work'); check(`done (${l.join(' | ')}; ${it('deep').state})`, it('deep').state === 'done');
  await undo(); check(`…Undo: running again (${it('deep').state})`, it('deep').state === 'running');
  l = await tell('finished deep work'); check(`finished (${it('deep').state})`, it('deep').state === 'done'); await shut();

  // 7. lunch logged is Lunch done, once
  await pg.clock.fastForward(2 * 3600_000 + 10 * 60_000); await pg.waitForTimeout(300); // 13:10
  l = await tell('ate 4 eggs and 3 bananas');
  for (let n = 0; n < 12 && it('lunch').state !== 'done'; n++) { await pg.clock.fastForward(2000); await pg.waitForTimeout(400); }
  check(`food at 13:10 ticks Lunch (${it('lunch').state}; ${l.join(' | ')})`, it('lunch').state === 'done');
  await undo(); for (let n = 0; n < 12 && it('lunch').state !== 'planned'; n++) { await pg.clock.fastForward(2000); await pg.waitForTimeout(400); }
  check(`…taken back, so is the tick (${it('lunch').state})`, it('lunch').state === 'planned');

  // 8. tomorrow: today's plan or the usual one, dashed on the day, one tap to take (part 3)
  await pg.goto(APP + `#plan/${TOM}`); await pg.waitForSelector('.pp-row'); await pg.waitForTimeout(700);
  const chip = (t) => pg.locator('.pp-chip', { hasText: t }), draft = pg.locator('.pp-draft'), offered = async () => (await pg.locator('.bp-b[data-draft]').evaluateAll((l) => l.map((e) => `${e.getAttribute('aria-label')}`)));
  check(`offered: ${(await pg.locator('.pp-chip').allInnerTexts()).join(' / ')}`, await chip('Same as today').count() === 1 && await chip('A usual Thursday').count() === 1);
  await chip('Same as today').click(); await draft.waitFor(); await pg.waitForTimeout(300);
  let of = await offered();
  check(`today's plan, the done one-off left out (${of.join(' | ')})`, of.some((x) => /Call the bank.*left out/.test(x)) && of.some((x) => /^Deep work, 10:30/.test(x) && !/left out/.test(x)) && of.some((x) => /^Lunch/.test(x) && !/left out/.test(x)));
  await pg.locator('.bp-b[data-draft]', { hasText: 'Stretch' }).click(); await pg.waitForTimeout(200);
  of = await offered(); check('a tap leaves one out', of.some((x) => /^Stretch.*left out/.test(x)));
  await pg.screenshot({ path: OUT + 'sayplan-same.png' });
  const had = day(TOM).length, n = of.filter((x) => !/left out/.test(x)).length;
  await pg.getByRole('button', { name: 'Use this plan' }).click(); await pg.waitForTimeout(900);
  check(`adds what's in, not Stretch (${day(TOM).map((x) => `${x.title} ${hm(x.start_min)}`).join(', ')})`, n > 1 && day(TOM).length === had + n && !day(TOM).some((x) => x.title === 'Stretch') && day(TOM).some((x) => x.title === 'Deep work' && x.start_min === 630));
  check('…and they show on the day', await pg.getByRole('button', { name: /^Deep work, 10:30/ }).count() === 1 && await draft.count() === 0);
  await pg.screenshot({ path: OUT + 'sayplan-tomorrow.png' });
  await pg.locator('.toast').getByRole('button', { name: /undo/i }).click(); await pg.waitForTimeout(900);
  check(`one Undo empties it again (${day(TOM).length})`, day(TOM).length === had && await pg.getByRole('button', { name: /^Deep work, 10:30/ }).count() === 0);
  await chip('A usual Thursday').click(); await draft.waitFor(); await pg.waitForTimeout(300); of = await offered();
  check(`a usual Thursday, not the one dentist (${of.join(' | ')})`, of.length === 2 && of.some((x) => /^Client work, 09:00 to 11:00/.test(x)) && of.some((x) => /^Gym, 18:00/.test(x)));
  await pg.getByRole('button', { name: 'Use this plan' }).click(); await pg.waitForTimeout(900);
  check('…added; then it is not offered again', day(TOM).some((x) => x.title === 'Client work' && x.start_min === 540) && await chip('A usual Thursday').count() === 0);
  // an empty day ahead: the usual one is there before he asks, nothing is written until he takes it
  const TH = '2026-12-10', wrote = writes.length;
  await pg.goto(APP + `#plan/${TH}`); await draft.waitFor(); await pg.waitForTimeout(400);
  check(`an empty Thursday: "${(await draft.locator('h2').innerText())}", dashed, not written`, /usual Thursday/i.test(await draft.innerText()) && (await offered()).length === 2 && writes.length === wrote && day(TH).length === 0);
  await pg.getByRole('button', { name: 'Start empty' }).click(); await pg.waitForTimeout(300);
  check(`Start empty: gone, still offered as a chip (${(await pg.locator('.pp-day').innerText()).replace(/\n/g, ' ')})`, (await offered()).length === 0 && await chip('A usual Thursday').count() === 1 && writes.length === wrote);
  await pg.goto(APP + `#plan/${TOM}`); await pg.waitForTimeout(700);
  await pg.locator('.pp-chip', { hasText: 'waiting' }).click(); await pg.waitForSelector('.pp-wait');
  const chips = (await pg.locator('.bp-chip b').allInnerTexts()).map((t) => t.toLowerCase());
  check(`waiting ones once each, no lunch (${chips.join(', ')})`, chips.length > 0 && new Set(chips).size === chips.length && !chips.includes('lunch'));
  await pg.locator('.pp-wait').getByRole('button', { name: 'Fit', exact: false }).first().click(); await pg.waitForTimeout(900);
  check(`Fit it in: Read has a time tomorrow (${it('read').day} ${say('read')})`, it('read').day === TOM && it('read').start_min != null);
  const w = await pg.evaluate(() => document.documentElement.scrollWidth); check(`fits a phone (${w} px)`, w <= 390);
  // Quick add says where the time came from
  await pg.locator('.pp-plus').click(); await pg.locator('.qa-in').fill('tidy the desk 15m');
  check(`Quick add: "${(await pg.locator('.qa-say').innerText()).replace(/\s+/g, ' ')}"`, /the next free time/.test(await pg.locator('.qa-say').innerText()));
  await pg.screenshot({ path: OUT + 'sayplan-quick.png' });

  console.log('errors:', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
