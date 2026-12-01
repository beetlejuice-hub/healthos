// Questions from patterns (PLAN 236; owner, 1 Dec, "2 is good": "Your focus dropped 3 days running, same days as 2 h+
// phone — notice that?"). 60 days planted: focus 5–8 on check-ins, late coffee on about half the days (60–140 mg); the
// last 3 days focus 3, each after 250 mg of coffee at 16:00 the day before. For you asks: focus low 3 days running, all 3
// after late caffeine — notice that? "Something else…" keeps the answer and a note; it doesn't ask about these days again.
// A control: the same days without the coffee — no question about caffeine.
const { chromium, APP, OUT, handle, tables } = require('./harness.cjs');

const NOW = new Date('2026-12-01T18:00:00').getTime(), D = 864e5, KEY = 'healthos.v1:u-test';

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  async function open(planted) {
    tables.entries.clear(); tables.docs.clear();
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
    await ctx.route('**/api/ai**', (rt) => rt.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not in this test"}' }));
    const pg = await ctx.newPage();
    await pg.clock.install({ time: NOW });
    pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_CERT|fonts|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
    await pg.goto(APP + '#today');
    await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
    await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
    await pg.evaluate(([k, now, D, planted]) => {
      let x = 9; const r = () => { x = (x * 16807) % 2147483647; return x / 2147483647; };
      const s = JSON.parse(localStorage.getItem(k) || '{}'); s.entries = []; s.workouts = []; s.supplements = []; s.scout = {};
      for (let i = 60; i >= 0; i--) {
        const d0 = new Date(new Date(now - i * D).setHours(0, 0, 0, 0)).getTime(), low = i <= 2;
        s.entries.push({ id: 'm' + i, kind: 'feel', at: d0 + 15 * 36e5, mood: 6 + Math.round(r()), energy: 6 + Math.round(r()), focus: low ? 3 : 5 + Math.round(r() * 3) });
        // the coffee the afternoon before a low day (i = 1..3 → days 0..2); otherwise half the days, a small one
        const before = i >= 1 && i <= 3;
        if (planted && before) s.entries.push({ id: 'c' + i, kind: 'drink', at: d0 + 16 * 36e5, name: 'Coffee', ml: 300, caffeineMg: 250, alcoholG: 0, kcal: 5 });
        else if (!before && r() < 0.5) s.entries.push({ id: 'c' + i, kind: 'drink', at: d0 + 16 * 36e5, name: 'Coffee', ml: 150, caffeineMg: 60 + Math.round(r() * 80), alcoholG: 0, kcal: 5 });
      }
      s.ai = { ...(s.ai || {}), digest: { day: '2026-12-01', at: now, greeting: 'Hi.', items: [] }, night: null, chat: [], experiments: [], researched: [] };
      localStorage.setItem(k, JSON.stringify(s));
    }, [KEY, NOW, D, planted]);
    await pg.reload(); await pg.waitForSelector('nav.tabs'); await pg.waitForTimeout(1500);
    return { ctx, pg };
  }
  const flat = (t) => t.replace(/\s+/g, ' ').trim();

  let { ctx, pg } = await open(true);
  const card = pg.locator('.pattern-ask');
  await card.waitFor({ state: 'attached', timeout: 8000 }).catch(() => {});
  // For you shows one ask at a time: step to it
  for (let k = 0; k < 12 && !(await pg.locator('.fy-item[data-key=pattern][data-current]').count()); k++) await pg.locator('.fy .fy-skip').click().catch(() => {});
  const t = flat(await card.innerText().catch(() => ''));
  check(`asked: focus low 3 days running, all after late caffeine (${t})`, /Your focus has been low 3 days running \(Sun–Tue\)\./.test(t) && /All 3 also had late caffeine the day before — 250 mg late caffeine each time\./.test(t));
  check('says it only goes with it', /only goes with it/.test(t));
  await card.evaluate((el) => el.scrollIntoView({ block: 'center' })); await card.screenshot({ path: OUT + 'patternask.png' });
  await card.getByRole('button', { name: 'Something else…' }).click();
  await card.getByLabel('What it was').fill('exam week'); await card.getByRole('button', { name: 'Save' }).click(); await pg.waitForTimeout(300);
  const st = await pg.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  const ans = st.entries.find((e) => e.kind === 'answer' && e.key.startsWith('pattern:'));
  check(`the answer kept (${ans && ans.key} = ${ans && ans.answer})`, ans && ans.key === 'pattern:focus:lateCaf:high:2026-11-29' && ans.answer === 'something else: exam week');
  check('…and a note the AI reads', st.entries.some((e) => e.kind === 'notice' && /exam week/.test(e.text)));
  check('…and on its list to look into', (st.ai.threads || []).some((x) => /exam week/.test(x.text)));
  await pg.reload(); await pg.waitForSelector('nav.tabs'); await pg.waitForTimeout(1500);
  check('not asked again about these days', await pg.locator('.pattern-ask').count() === 0);
  check(`phone: fits (${await pg.evaluate(() => document.documentElement.scrollWidth)} px)`, await pg.evaluate(() => document.documentElement.scrollWidth) <= 390);
  await ctx.close();

  ({ ctx, pg } = await open(false));
  const t2 = flat(await pg.locator('.pattern-ask').innerText().catch(() => ''));
  check(`control, no late coffee: nothing about caffeine (${t2 || 'no card'})`, !/caffeine/.test(t2));
  await ctx.close();
  console.log('errors: ' + JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
