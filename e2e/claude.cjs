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
  const snaps = [], asks = []; let key = false; const bridge = { at: null, alive: false };
  const posts = [{ id: 'p1', at: new Date('2026-12-01T07:35:00').getTime(), kind: 'morning', title: 'Slept 7:32 — a thinking day', text: 'HRV a little under your band. **Deep work first**, legs another day.' }];
  await ctx.route('**/api/claude/**', (r) => {
    const op = new URL(r.request().url()).pathname.split('/').pop(), json = (o) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (op === 'status') return json({ key, at: null });
    if (op === 'key') { key = true; return json({ url: 'https://healthos.example/mcp/u-test.' + 'b'.repeat(48) }); }
    if (op === 'snap') { snaps.push(r.request().postDataJSON()); return json({ ok: true }); }
    if (op === 'posts') return json({ posts, asks });
    if (op === 'bridge') return json(bridge);
    if (op === 'bridgekey') { bridge.at = Date.now(); return json({ link: 'https://healthos.example/bridge/u-test.' + 'c'.repeat(48), cmd: "curl -fsSL https://healthos.example/mac/install.sh | sh -s -- 'https://healthos.example/bridge/u-test." + 'c'.repeat(48) + "'" }); }
    if (op === 'ask') { const t = r.request().postDataJSON().text; asks.push({ id: 'a1', at: Date.now(), text: t }); return json({ ok: true, asks }); }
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
  // PLAN 236: your Mac — the command to paste, then "Answering" once it asks
  const mac = pg.getByLabel('Your Mac');
  check("your Mac: off, and what it would do", /reads and research — on your Claude plan instead of the API/.test(await mac.innerText()));
  await mac.getByRole('button', { name: 'Set up on my Mac' }).click(); await pg.waitForTimeout(300);
  check(`the one command to paste (${(await mac.locator('code.ah-key').innerText().catch(() => '')).slice(0, 70)}…)`, /^curl -fsSL https:\/\/healthos\.example\/mac\/install\.sh \| sh -s -- 'https:\/\/healthos\.example\/bridge\/u-test\.c{48}'$/.test(await mac.locator('code.ah-key').innerText()));
  await mac.screenshot({ path: OUT + 'claude-mac.png' });
  bridge.alive = true; await pg.clock.runFor(21000); await pg.waitForTimeout(300);
  check('once it asks: Answering', /^Answering/.test(await mac.locator('.note').first().innerText()));
  // reads on his plan: the switch, then Day shows what Claude posted, and a question goes to its next run
  await pg.locator('#claude').getByLabel(/Reads on my Claude plan/).check(); await pg.waitForTimeout(200);
  const via = await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test')).settings.readsVia);
  check(`the switch: reads on his Claude plan (${via})`, via === 'claude');
  await pg.goto(APP + '#insights/week'); await pg.waitForSelector('.dv-claude', { timeout: 8000 }).catch(() => {});
  check('Insights → Week (PLAN 243: the reading cards left Today): the morning read Claude posted, folded to its title', /Morning read · 07:35[\s\S]*Slept 7:32 — a thinking day/.test(await pg.locator('.dv-claude').innerText().catch(() => '')));
  await pg.locator('.dv-claude li button').first().click();
  check('…opened: the read itself', /Deep work first/.test(await pg.locator('.dv-claude-body').innerText().catch(() => '')));
  await pg.getByLabel('Ask Claude').fill('is magnesium worth it for my sleep?'); await pg.locator('.dv-claude').getByRole('button', { name: 'Ask' }).click(); await pg.waitForTimeout(300);
  check('a question waits for the next run', asks.length === 1 && /answers it on its next run/.test(await pg.locator('.dv-claude').innerText()));
  await pg.locator('.dv-claude').screenshot({ path: OUT + 'fromclaude.png' });
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
