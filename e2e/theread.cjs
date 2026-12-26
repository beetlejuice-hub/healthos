// The read on top of Today (PLAN 259; owner, 9 Dec: "if something happens, new research found, something that i should
// try, new protocol, new finding from my data, the app should send it to me, in clear text, maybe a visual. i shouldnt go
// to insights or lab page really often"). Wed 2 Dec 07:30: the morning read leads Today; under it "New for you" — a
// protocol the app researched (Try it starts it as an experiment), research about protein (two weeks of protein drawn),
// a finding from the data (Answer goes to the AI), an experiment's result. Got it puts each away for good (a reload keeps
// it away, and the store says seen). 13:00: nothing new left → no card at all. 22:30: the evening card — how the day went
// (food in kcal and protein, training, no "0 kcal" for a day with nothing). 390 px.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

const D = 86_400_000, KEY = 'healthos.v1:u-test', DAY = '2026-12-02';
const T = (h, m = 0, day = DAY) => new Date(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).getTime();

(async () => {
  const b = await chromium.launch({ args: ['--mute-audio'] }); const errs = [], ai = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: false }) }));
  await ctx.route('**/api/ai?**', (r) => { ai.push(r.request().postDataJSON()?.task); r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not in this test"}' }); });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: T(7, 30) });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|500/.test(m.text())) errs.push('console: ' + m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.waitForLoadState('networkidle');
  await pg.evaluate(([k, now, D, day]) => {
    const s = JSON.parse(localStorage.getItem(k) || '{}');
    // ten days of food, protein near 120 g; nothing yet today
    s.entries = Array.from({ length: 10 }, (_, i) => ({ id: 'f' + i, kind: 'food', at: now - (i + 1) * D + 4 * 36e5, name: 'Lunch', grams: 1, macros: { kcal: 2100, p: 110 + i * 3, c: 200, f: 70 } }));
    s.workouts = [];
    const found = (url) => [{ title: 'A trial', text: 'An RCT in 48 adults, 2024.', source: { title: 'PubMed', url, checked: true } }];
    s.ai = { ...(s.ai || {}), researchOff: true,
      digest: { day, at: now - 6e5, greeting: 'Morning — slept a little under your usual.', items: [] },
      researched: [
        { key: 'mine:late-coffee', area: 'mine', name: 'Coffee after 14:00', at: now - 2 * 36e5, day, usd: 0.06, title: 'Coffee after 2 pm and your deep sleep', known: 'Caffeine late in the day cuts deep sleep in lab studies.', forYou: 'On days with coffee after 14:00 you slept 25 min less.', tip: 'Last coffee by 13:00 for two weeks.', found: found('https://pubmed.ncbi.nlm.nih.gov/24235903/'), sure: 'moderate',
          protocol: { name: 'Coffee by 13:00', how: 'Last coffee by 13:00, every day.', days: 14, measure: 'sleep' } },
        { key: 'food:protein', area: 'food', name: 'Protein spread', at: now - 20 * 36e5, day: '2026-12-01', usd: 0.05, title: 'Protein spread over the day', known: 'Three or four meals of 30–40 g build a bit more muscle than one big one.', forYou: 'Your protein mostly lands at dinner.', tip: '', found: found('https://pubmed.ncbi.nlm.nih.gov/23459753/'), sure: 'strong' },
      ],
      inbox: [{ id: 'finding:g1:walk|mood|up', kind: 'finding', at: now - 30 * 36e5, title: 'A walk goes with a better mood', text: 'On 9 of 12 days with a walk before noon your mood was higher than on days without.' }],
      experiments: [{ id: 'x1', name: 'No screens after 22:00', how: 'Phone away at 22:00.', days: 14, measure: 'sleep', start: '2026-11-15', ended: '2026-11-29',
        verdict: { at: now - 3 * 36e5, state: 'better', text: 'You slept 20 min longer on average.', next: 'Keep it on weeknights.', found: [] } }],
    };
    localStorage.setItem(k, JSON.stringify(s));
  }, [KEY, T(7, 30), D, DAY]);
  await pg.goto(APP + '#today'); await pg.reload(); await pg.waitForSelector('.brf'); await pg.waitForTimeout(600);

  const rd = pg.locator('.brf'), cards = rd.locator('.brf-card');
  const titles = async () => cards.locator('h5').allTextContents();
  check(`morning: the read is first under More (${await rd.getAttribute('data-mode')})`, await rd.getAttribute('data-mode') === 'morning'
    // PLAN 263: the Day line (with the Say box in it) is on top; PLAN 265: the read is the first thing under More
    && await pg.evaluate(() => { const day = document.querySelector('.dl'), brf = document.querySelector('.brf'); return !!day?.querySelector('.say') && brf?.parentElement?.matches('.t2-fold') && brf.parentElement.firstElementChild === brf; }));
  check(`…the app's own read inside it (${(await rd.innerText()).slice(0, 90).replace(/\n/g, ' | ')})`, /slept a little under your usual/.test(await rd.innerText()));
  check(`new for you: 4, newest first (${JSON.stringify(await titles())})`, JSON.stringify(await titles()) === JSON.stringify(['Coffee after 2 pm and your deep sleep', 'No screens after 22:00: It helped', 'Protein spread over the day', 'A walk goes with a better mood']));
  const card = (t) => cards.filter({ has: pg.locator('h5', { hasText: t }) });
  check(`…each says what it is and from where (${await card('Coffee after').locator('.brf-card-top').innerText()})`, /Try this/i.test(await card('Coffee after').locator('.brf-type').innerText()) && /Found by the app · some evidence/.test(await card('Coffee after').locator('.brf-card-top').innerText()));
  check('…a finding from your data, answerable', /Your data/i.test(await card('A walk').locator('.brf-type').innerText()) && await card('A walk').getByRole('link', { name: 'Answer' }).getAttribute('href') === '#ai');
  check('…research links its source', await card('Protein spread').getByRole('link', { name: 'Source' }).getAttribute('href') === 'https://pubmed.ncbi.nlm.nih.gov/23459753/');
  const spark = card('Protein spread').locator('.brf-spark');
  check(`…and draws its number, two weeks (${await spark.locator('figcaption').innerText().catch(() => 'none')})`, await spark.count() === 1 && await spark.locator('rect').count() === 10 && /Protein/i.test(await spark.locator('figcaption').innerText()));
  check('…the result says how it went', /slept 20 min longer/i.test(await card('No screens').innerText()) && /Experiment result/i.test(await card('No screens').locator('.brf-type').innerText()));
  await pg.screenshot({ path: OUT + 'theread-morning.png', fullPage: true });

  // Try it: an experiment starts and the card goes
  await card('Coffee after').getByRole('button', { name: 'Try it · 14 days' }).click(); await pg.waitForTimeout(300);
  const st = () => pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}').ai, KEY);
  let a = await st();
  check(`Try it: "Coffee by 13:00" runs (${a.experiments.map((x) => x.name).join(', ')})`, a.experiments.some((x) => x.name === 'Coffee by 13:00' && !x.ended && x.measure === 'sleep'));
  check(`…and the card is put away (${JSON.stringify(await titles())})`, !(await titles()).includes('Coffee after 2 pm and your deep sleep'));
  // Got it on the rest
  for (const t of ['No screens', 'Protein spread', 'A walk']) { await card(t).getByRole('button', { name: 'Got it' }).click(); await pg.waitForTimeout(150); }
  a = await st();
  check('Got it: research seen, the finding closed, the result seen', a.researched.every((r) => r.seen) && a.inbox[0].closed === true && a.experiments.find((x) => x.id === 'x1').verdict.seen > 0);
  check(`…nothing new left (${await cards.count()})`, await cards.count() === 0 && await rd.locator('.brf-new').count() === 0);
  await pg.reload(); await pg.waitForSelector('.brf'); await pg.waitForTimeout(400);
  check('…and a reload keeps them away', await pg.locator('.brf-card').count() === 0);

  // midday, nothing new: the morning read has had its time (noon) — one line brings it back, nothing else
  await pg.clock.setSystemTime(T(13)); await pg.reload(); await pg.waitForSelector('text=Settings'); await pg.waitForTimeout(800);
  const mid = (await pg.locator('.brf').textContent().catch(() => '') || '').replace(/\s+/g, ' ');
  check(`13:00, nothing new: only "Read today: morning read ›" (${mid})`, await pg.locator('.brf').count() === 1 && await pg.locator('.brf-card, .brf-read, .brf .card').count() === 0 && /Read today: morning read ›/.test(mid));

  // evening: how the day went; nothing logged is "nothing logged", never 0 kcal
  await pg.clock.setSystemTime(T(22, 30)); await pg.reload(); await pg.waitForSelector('.brf'); await pg.waitForTimeout(600);
  const recap = pg.locator('.brf-recap');
  check(`22:30: the evening card (${await pg.locator('.brf').getAttribute('data-mode')})`, await pg.locator('.brf').getAttribute('data-mode') === 'evening');
  check(`…food today: nothing logged, not 0 kcal (${(await recap.innerText()).replace(/\n/g, ' ')})`, /Food\s*nothing logged/.test(await recap.innerText()) && !/0 kcal/.test(await recap.innerText()) && /rest day/.test(await recap.innerText()));
  await pg.evaluate(([k, now]) => { const s = JSON.parse(localStorage.getItem(k)); s.entries.push({ id: 'today1', kind: 'food', at: now - 5 * 36e5, name: 'Dinner', grams: 1, macros: { kcal: 1850, p: 132, c: 150, f: 60 } }); localStorage.setItem(k, JSON.stringify(s)); }, [KEY, T(22, 30)]);
  await pg.reload(); await pg.waitForSelector('.brf-recap'); await pg.waitForTimeout(400);
  check(`…with food: kcal and protein (${(await pg.locator('.brf-recap').innerText()).replace(/\n/g, ' ')})`, /1850 kcal · 132 g protein/.test(await pg.locator('.brf-recap').innerText()));
  await pg.screenshot({ path: OUT + 'theread-evening.png', fullPage: true });

  console.log('errors: ' + JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('CRASH ' + (e && e.stack || e)); process.exit(1); });
