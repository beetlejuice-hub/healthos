// HealthOS in Claude (PLAN 233; owner: "connect the app to this claude app so if i ask smth it comes through here not
// api"). Settings → Claude makes the connector link and shows the steps; the app then leaves its snapshot (the AI's
// context and his notes) for the connector.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  const snaps = []; let key = false;
  await ctx.route('**/api/claude/**', (r) => {
    const op = new URL(r.request().url()).pathname.split('/').pop(), json = (o) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (op === 'status') return json({ key, at: null });
    if (op === 'key') { key = true; return json({ url: 'https://healthos.example/mcp/u-test.' + 'b'.repeat(48) }); }
    if (op === 'snap') { snaps.push(r.request().postDataJSON()); return json({ ok: true }); }
    return json({});
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-01T15:20:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.evaluate(() => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}'); s.entries = [{ id: 'n1', kind: 'notice', at: new Date('2026-11-03T09:00:00').getTime(), text: 'showering makes me refresh mentally' }]; localStorage.setItem(k, JSON.stringify(s)); });
  await pg.goto(APP + '#settings'); await pg.reload(); await pg.waitForSelector('#claude');
  check('nothing sent before there is a link', snaps.length === 0);
  await pg.locator('#claude').getByRole('button', { name: 'Make the link' }).click(); await pg.waitForTimeout(500);
  const card = await pg.locator('#claude').innerText();
  check('the link and the steps', /\/mcp\/u-test\./.test(card) && /Add custom connector/.test(card));
  const s = snaps.at(-1);
  console.log((s && s.context.slice(0, 160)) || ''); check(`the snapshot: the AI's context and his notes (${s ? s.context.length : 0} chars)`, s && s.context.length > 500 && s.notes.some((n) => /showering/.test(n.text)));
  await pg.locator('#claude').screenshot({ path: OUT + 'claude.png' });
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
