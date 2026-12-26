// Tempo moves in (PLAN 245; owner, 2 Dec: "WE SHOULDVE PULL ALL INFO FROM IT AND MOVE IT TO HEALTHOS TO BECOME ONE APP NOT
// 2"). HealthOS's database has Tempo's tables (0002_tempo.sql), nothing copied yet: Today says to bring it over; Settings
// signs in to Tempo one last time and copies every table, parents first, each row made the HealthOS user's (a fake that
// refuses a row whose parent isn't there, like Postgres). Then Tempo is signed out and never asked again: the day reads
// and writes HealthOS, and it stays that way after a reload.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  const D = '2026-12-01';
  const row = (id, title, start, dur, extra = {}) => ({ id, user_id: 't-1', day: D, title, category: 'work', kind: 'task', start_min: start, dur_min: dur, plan_start_min: start, plan_dur_min: dur, state: 'planned', alongside: false, open_ended: false, actual_start: null, actual_end: null, recurrence_id: null, parent_id: null, ...extra });
  // Tempo: listed child-first on purpose — the copy has to put the root (and a habit's "after") first
  const tempoT = {
    recurrences: [{ id: 'r2', user_id: 't-1', title: 'Stretch', after_id: 'r1', dur_min: 10, pattern: 'daily', weekdays: [], active: true }, { id: 'r1', user_id: 't-1', title: 'Walk', after_id: null, at_min: 1140, dur_min: 30, pattern: 'daily', weekdays: [], active: true }],
    items: [row('piece', 'Essay', null, 20, { day: '2026-11-30', parent_id: 'root' }), row('root', 'Essay', 480, 40, { day: '2026-11-30', state: 'done' }), row('deep', 'Deep work', 600, 90), row('walk', 'Walk', 1140, 30, { recurrence_id: 'r1' }), row('stretch', 'Stretch', 1170, 10, { recurrence_id: 'r2' })],
    intervals: [{ id: 'iv1', user_id: 't-1', item_id: 'root', kind: 'work', started_at: '2026-11-30T08:00:00Z', ended_at: '2026-11-30T08:20:00Z', planned_min: null }],
    settings: [{ user_id: 't-1', day_start_min: 420, plan_end_min: 1320 }],
    log_events: Array.from({ length: 1203 }, (_, k) => ({ id: 'l' + k, user_id: 't-1', at: '2026-11-01T00:00:00Z', day: '2026-11-01', text: 'line ' + k })),
  };
  let tempoAfter = 0, moved = false;
  const user = { id: 't-1', email: 'me@tempo.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-09-01T00:00:00Z' };
  await ctx.route('https://kimgduafvfmyrgxskqiu.supabase.co/**', async (r) => {
    const req = r.request(), u = new URL(req.url());
    const json = (s, o) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    if (u.pathname === '/auth/v1/token') return json(200, { access_token: 'tt', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: 'tr', user });
    if (u.pathname === '/auth/v1/user') return json(200, user);
    if (u.pathname === '/auth/v1/logout') return r.fulfill({ status: 204 });
    if (moved) tempoAfter++;
    const t = u.pathname.replace('/rest/v1/', '');
    const rows = tempoT[t] || [];
    const off = +(u.searchParams.get('offset') || 0), lim = +(u.searchParams.get('limit') || 1e9);
    return json(200, rows.slice(off, off + lim));
  });
  // HealthOS: the harness for entries/docs; Tempo's tables (and tempo_move) here, private to the signed-in user
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  const home = {}, refused = [];
  const PLAN = ['tempo_move', 'settings', 'categories', 'goals', 'day_hours', 'recurrences', 'recurrence_exceptions', 'items', 'intervals', 'reminders', 'musts', 'must_ticks', 'log_events'];
  const parentOf = { items: ['parent_id', 'items'], recurrences: ['after_id', 'recurrences'], intervals: ['item_id', 'items'] };
  const match = (u, r) => [...u.searchParams.entries()].every(([k, v]) => ['select', 'columns', 'order', 'limit', 'offset', 'on_conflict', 'or'].includes(k) || (v.startsWith('eq.') ? String(r[k]) === v.slice(3) : v.startsWith('in.(') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k])) : v === 'is.null' ? r[k] == null : true));
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/rest/v1/**', async (r) => {
    const req = r.request(), u = new URL(req.url()), m = req.method(), t = u.pathname.replace('/rest/v1/', '');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const json = (s, o) => r.fulfill({ status: s, contentType: 'application/json', headers: cors, body: o == null ? '' : JSON.stringify(o) });
    if (m === 'OPTIONS') return r.fulfill({ status: 200, headers: cors });
    if (t.startsWith('rpc/')) return json(200, null);
    if (!PLAN.includes(t)) return r.fallback();
    const uid = (req.headers()['authorization'] || '').replace('Bearer tok-', '');
    const tab = (home[t] ??= []), mine = tab.filter((x) => x.user_id === uid);
    const pk = (u.searchParams.get('on_conflict') || (t === 'settings' || t === 'tempo_move' ? 'user_id' : 'id')).split(',');
    const key = (x) => pk.map((c) => x[c]).join('|');
    if (m === 'GET') {
      const hit = mine.filter((x) => match(u, x)), off = +(u.searchParams.get('offset') || 0), lim = +(u.searchParams.get('limit') || 1e9);
      if (/object/.test(req.headers()['accept'] || '')) return hit.length ? json(200, hit[0]) : json(406, { code: 'PGRST116', message: 'no rows' });
      return json(200, hit.slice(off, off + lim));
    }
    if (m === 'POST') {
      const ignore = /ignore-duplicates/.test(req.headers()['prefer'] || ''), merge = /merge-duplicates/.test(req.headers()['prefer'] || '');
      const rs = [].concat(req.postDataJSON()).map((x) => ({ id: x.id ?? 'h' + Math.random().toString(36).slice(2, 8), ...x }));
      for (const x of rs) {
        if (x.user_id !== uid) return json(403, { message: 'RLS: not yours' });
        const p = parentOf[t];
        if (p && x[p[0]] && !(home[p[1]] || []).some((y) => y.id === x[p[0]]) && !rs.some((y) => y.id === x[p[0]] && p[1] === t)) { refused.push(`${t}:${x.id}`); return json(409, { code: '23503', message: `${t}.${p[0]} points at a row that isn't there` }); }
      }
      for (const x of rs) { const at = tab.findIndex((y) => key(y) === key(x)); if (at >= 0) { if (merge) tab[at] = { ...tab[at], ...x }; else if (!ignore) return json(409, { code: '23505' }); } else tab.push(x); }
      return /representation/.test(req.headers()['prefer'] || '') ? json(201, /object/.test(req.headers()['accept'] || '') ? rs[0] : rs) : json(201, null);
    }
    if (m === 'PATCH') { const v = req.postDataJSON(); const hit = mine.filter((x) => match(u, x)); hit.forEach((x) => Object.assign(x, v)); return json(200, hit); }
    if (m === 'DELETE') { const hit = mine.filter((x) => match(u, x)); hit.forEach((x) => tab.splice(tab.indexOf(x), 1)); return json(200, hit); }
    return json(405, {});
  });

  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date(D + 'T09:50:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP);
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.goto(APP + '#plan'); await pg.waitForTimeout(400);
  { const t = (await pg.locator('.pl-start').innerText().catch(() => '')).replace(/\n+/g, ' | '), a = pg.locator('.pl-start a');
    check(`Plan, before there is one: what it's for, start empty or bring Tempo over (${t.slice(0, 40)}…)`, /Start with an empty day/.test(t) && /plan in Tempo, bring it over/.test(t));
    await a.click(); await pg.waitForSelector('#tempo'); await pg.waitForTimeout(1000);
    const y = await pg.locator('#tempo').evaluate((e) => e.getBoundingClientRect().top); check(`its link opens Settings at the plan (${Math.round(y)} px from the top)`, y >= 0 && y < 200); }
  check('no "Connect Tempo" anywhere', await pg.getByText(/Connect Tempo/i).count() === 0);

  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  const card = pg.locator('#tempo');
  check(`Settings: "bring Tempo over, once", with a way to start fresh (${(await card.locator('h3').innerText()).replace(/\s+/g, ' ')})`, /bring Tempo over, once/.test(await card.locator('h3').innerText()) && await card.getByRole('button', { name: /start the plan here, empty/ }).count() === 1);
  await card.getByLabel('Tempo email').fill('me@tempo.test'); await card.getByLabel('Tempo password').fill('x');
  await card.getByRole('button', { name: 'Bring it over' }).click();
  await card.getByText(/Brought over from Tempo/).waitFor({ timeout: 15000 });
  moved = true;
  const said = (await card.innerText()).replace(/\s+/g, ' ');
  check(`it says what came over (${said.slice(0, 160)})`, /lives here/.test(said) && /5 blocks, 2 habits, 1 timed stretch, 1,203 log lines/.test(said) && /notifications off/.test(said));
  check(`every row came over, made the HealthOS user's (${PLAN.map((t) => t + ':' + (home[t] || []).length).join(' ')})`, home.items?.length === 5 && home.recurrences?.length === 2 && home.intervals?.length === 1 && home.settings?.length === 1 && home.log_events?.length === 1203 && Object.values(home).flat().every((x) => x.user_id === 'u-test'));
  check(`parents first: nothing refused (${refused.join()})`, refused.length === 0 && home.items.find((x) => x.id === 'piece').parent_id === 'root' && home.recurrences.find((x) => x.id === 'r2').after_id === 'r1');
  const mark = (home.tempo_move || [])[0];
  check(`marked moved, with the counts (${JSON.stringify(mark && mark.counts)})`, !!mark && mark.user_id === 'u-test' && mark.counts.items === 5 && mark.counts.log_events === 1203);
  check('Tempo signed out on this phone', await pg.evaluate(() => !localStorage.getItem('healthos.tempo-auth')));
  await pg.screenshot({ path: OUT + 'tempomove-settings.png' });

  // the day now reads and writes HealthOS
  await pg.goto(APP + '#plan'); await pg.waitForSelector('.bp-now'); await pg.waitForTimeout(500);
  const next = pg.locator('.bp-now');
  check(`Plan reads the day from HealthOS: Deep work next (${(await next.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 60)})`, /Deep work/.test(await next.innerText().catch(() => '')));
  await next.getByRole('button', { name: /^Start/ }).first().click(); await pg.waitForTimeout(600);
  const deep = home.items.find((x) => x.id === 'deep'), open = home.intervals.filter((x) => !x.ended_at);
  check(`Start writes HealthOS: Deep work running, its stretch open there (${deep.state}, ${open.map((x) => x.item_id)})`, deep.state === 'running' && open.length === 1 && open[0].item_id === 'deep' && open[0].user_id === 'u-test');
  check(`Tempo not asked again after the move (${tempoAfter} requests)`, tempoAfter === 0);

  await pg.reload(); await pg.waitForSelector('nav.tabs'); await pg.waitForTimeout(500);
  await pg.goto(APP + '#settings'); await pg.waitForSelector('#tempo');
  check('after a reload: still lives here, nothing to bring', /lives here/.test(await pg.locator('#tempo h3').innerText()) && await pg.locator('#tempo').getByLabel('Tempo email').count() === 0 && tempoAfter === 0);

  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
