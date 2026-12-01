// Notes that come back (PLAN 230; owner, 1 Dec: "if i saved that showering makes me refresh mentally, if i type in that i
// feel not good mentally or sum like this, it should bring up this note"). Typing in the Notes box searches his notes;
// "All notes" lists them by what they are; a low check-in shows what helped before, in his own words.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-01T15:20:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  const KEY = 'healthos.v1:u-test';
  await pg.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k) || '{}'), d = (x) => new Date(x).getTime();
    s.entries = [
      { id: 'n-shower', kind: 'notice', at: d('2026-11-03T09:00:00'), text: 'showering makes me refresh mentally' },
      { id: 'n-gel', kind: 'notice', at: d('2026-11-20T09:00:00'), text: 'bought a new shower gel, smells like pine' },
      { id: 'n-knee', kind: 'notice', at: d('2026-11-22T09:00:00'), text: 'my left knee hurts after squats' },
      { id: 'n-walk', kind: 'notice', at: d('2026-11-25T09:00:00'), text: 'a walk outside calms me down when stressed' },
      { id: 'n-idea', kind: 'notice', at: d('2026-11-26T09:00:00'), text: 'idea: try magnesium before bed?' },
      { id: 'n-ill', kind: 'notice', at: d('2026-11-26T08:00:00'), text: 'feeling ill' },
      { id: 'n-tired', kind: 'notice', at: d('2026-12-01T11:00:00'), text: 'so tired today' },
      { id: 'f-low', kind: 'feel', at: d('2026-12-01T15:15:00'), energy: 3, mood: 4 },
    ];
    localStorage.setItem(k, JSON.stringify(s)); }, KEY);
  await pg.goto(APP + '#today'); await pg.reload(); await pg.waitForSelector('.notice-box');

  // a low check-in: what helped before
  const wh = pg.locator('.what-helped');
  check('a low check-in shows what helped before', await wh.count() === 1 && /showering makes me refresh mentally/.test(await wh.innerText()));
  check('…only notes that help (not the knee, the gel, the idea)', !/knee|gel|magnesium/.test(await wh.innerText()));
  await pg.locator('.hownow').evaluate((el) => el.scrollIntoView({ block: 'start' })); await pg.waitForTimeout(150);
  await pg.locator('.hownow').screenshot({ path: OUT + 'notes-helped.png' });

  // the owner's case
  const box = pg.getByLabel('Something you noticed');
  await box.fill('i feel not good mentally');
  await pg.waitForTimeout(150);
  const hits = pg.locator('.nb-hits .nb-note');
  const first = await hits.first().getAttribute('data-id');
  check(`"not good mentally" → the shower note first (${first})`, first === 'n-shower');
  const ids = await hits.evaluateAll((els) => els.map((e) => e.dataset.id));
  check(`…and not the shower gel or the knee (${ids.join(', ')})`, !ids.includes('n-gel') && !ids.includes('n-knee'));
  await pg.locator('.notice-box').evaluate((el) => el.scrollIntoView({ block: 'start' })); await pg.waitForTimeout(150);
  await pg.locator('.notice-box').screenshot({ path: OUT + 'notes-search.png' });

  await box.fill('knee');
  await pg.waitForTimeout(100);
  check('a word search finds it', (await pg.locator('.nb-hits .nb-note').evaluateAll((els) => els.map((e) => e.dataset.id))).join() === 'n-knee');
  await box.fill('');
  check('nothing typed, nothing listed', await pg.locator('.nb-hits').count() === 0);

  // all notes, by what they are
  await pg.getByRole('button', { name: /All notes \(7\)/ }).click();
  const all = await pg.locator('.nb-all').innerText();
  check(`All notes: What helps 2, About me 2, Ideas 1, How you felt 2 (${all.replace(/\s+/g, ' ').slice(0, 200)})`, /What helps\s*2/i.test(all) && /About me\s*2/i.test(all) && /Ideas\s*1/i.test(all) && /How you felt\s*2/i.test(all));
  // PLAN 236: "feeling ill" 5 days ago is how he felt then; "so tired today" is now
  check('feeling ill, 5 days ago: then, not now', await pg.locator('.nb-all [data-id=n-ill]').getAttribute('data-now') === 'then');
  check('so tired today: now', await pg.locator('.nb-all [data-id=n-tired]').getAttribute('data-now') === 'now' && /NOW/i.test(await pg.locator('.nb-all [data-id=n-tired] small').innerText()));
  await pg.locator('.notice-box').screenshot({ path: OUT + 'notes-all.png' });

  // saved as before: still a notice
  await box.fill('cold water on my face wakes me up');
  await pg.locator('.notice-box').getByRole('button', { name: 'Save' }).click();
  await pg.waitForTimeout(300);
  const saved = await pg.evaluate((k) => JSON.parse(localStorage.getItem(k)).entries.find((e) => e.text === 'cold water on my face wakes me up'), KEY);
  check('Save keeps it as a note', saved && saved.kind === 'notice');
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);

  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
