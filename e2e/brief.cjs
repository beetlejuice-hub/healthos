// Today's brief and Sleep A (owner, 13 Nov: "A A A … make theese better and smarter"; canvas
// https://claude.ai/artifact/HLqpvYqyrUoW3hwV8n9cUC). On 60 days of the sample with a band that fits it, 21 Oct:
// 08:00 — the brief leads Today with last night, HRV against the usual and readiness, then the things to do now; Took all
// keeps its row, as taken, the same height (a vanishing row moved a tap onto Start); the check-in row scrolls to the
// check-in. 22:30 — no night line, the bedtime instead. The reading cards fold under "More about today". PLAN 243 (owner,
// 2 Dec, the new home: "more about today: i think this can be removed"): the brief keeps only its rows, under the log icons;
// last night is the body's numbers under it, and the reading cards are on Insights → Week. Sleep: the night
// in one line, its picture before the numbers, last night against your usual row by row, tonight's bedtime; the nights
// over time folded, and a fold left open stays open. PLAN 247 (owner, 2 Dec, the one sheet): last night, the numbers,
// then "Needs you" (the brief's rows, no check-in row: "How you are" is right under it), then the check-in. PLAN 248: the
// brief is the first card of For you, under How you are; last night is a card after it.
const { chromium, APP, OUT, handle } = require('./harness.cjs');
const { sampleBand, routeBand } = require('./tools/sampleband.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  async function open(time) {
    const now = new Date(`2026-10-21T${time}:00`).getTime();
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
    await ctx.route('**/api/ai**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not in this test"}' }));
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    await pg.clock.install({ time: now });
    await pg.goto(APP + '#today');
    await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
    await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
    await pg.goto(APP + '#dev'); await pg.getByRole('button', { name: '60 days of sample' }).click(); await pg.waitForTimeout(400);
    const s = await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test') || '{}'));
    await routeBand(ctx, sampleBand(s.entries || [], s.workouts || [], now), now);
    await pg.goto(APP + '#today'); await pg.reload(); await pg.waitForSelector('nav.tabs');
    await pg.waitForFunction(() => /Slept|Bed by/.test(document.querySelector('.brief')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
    return { ctx, pg };
  }

  let { ctx, pg } = await open('08:00');
  const brief = pg.getByRole('region', { name: 'Your brief' });
  const say = (await brief.locator('.brief-say').innerText().catch(() => '')).trim();
  // PLAN 235: your day (now, the arch) is the first card; the brief comes right after it
  // PLAN 237: the log row sits right under your day, then the brief
  const after = (a, b) => pg.evaluate(([a, b]) => { const x = document.querySelector(a), y = document.querySelector(b); return !!x && !!y && (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0; }, [a, b]);
  check('08:00: the day, the numbers, the check-in, then For you — the brief\'s rows first', await after('.t3-day', '.t3-sofar') && await after('.t3-sofar', '#feel') && await after('#feel', '.fy .brief') && await pg.locator('.fy-item[data-current][data-key="brief"]').count() === 1);
  const body = (await pg.locator('.fy-item[data-key="lastnight"] .t2-body').textContent().catch(() => '')).replace(/\s+/g, ' ');
  check(`…no reading lines in it: last night is the numbers, the card after it (${say} · ${body.slice(0, 80)})`, say === '' && /bpm/.test(body));
  const rows = await brief.locator('.brief-row').evaluateAll((els) => els.map((e) => e.dataset.row));
  check(`…then what to do now, no check-in row (${rows.join(', ')})`, !rows.includes('feel') && rows.includes('workout') && rows[0] === (rows.includes('stack') ? 'stack' : 'workout'));
  await pg.locator('.fy').screenshot({ path: OUT + 'brief-0800.png' });
  if (rows.includes('stack')) {
    const r = brief.locator('.brief-row[data-row="stack"]'), h0 = (await r.boundingBox()).height, y0 = (await brief.locator('.brief-row[data-row="workout"]').boundingBox()).y;
    await r.getByRole('button', { name: /Took/ }).click(); await pg.waitForTimeout(250);
    const h1 = (await r.boundingBox()).height, y1 = (await brief.locator('.brief-row[data-row="workout"]').boundingBox()).y;
    check(`Took all: the row stays, taken; nothing under it moves (${Math.round(h0)} → ${Math.round(h1)} px, Start ${Math.round(y0)} → ${Math.round(y1)})`, /✓ Taken/.test(await r.innerText()) && Math.abs(y1 - y0) <= 2);
  }
  check('the reading cards left Today', await pg.locator('details.t2-more').count() === 0 && await pg.getByRole('region', { name: 'Why today' }).count() === 0);
  check(`phone: nothing wider than the screen (${await pg.evaluate(() => document.documentElement.scrollWidth)} px)`, await pg.evaluate(() => document.documentElement.scrollWidth) <= 390);

  // Sleep A
  await pg.goto(APP + '#insights/sleep'); await pg.waitForSelector('.sl-head', { timeout: 15000 }).catch(() => {});
  const head = (await pg.locator('.sl-head').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  check(`Sleep: the night in one line (${head})`, /^\d+ [a-z]+ · \d+ h \d\d asleep, in bed \d\d:\d\d/.test(head));
  const order = await pg.evaluate(() => { const c = document.querySelector('.sl-chart'), n = document.querySelector('.sl-nums'); return c && n ? c.getBoundingClientRect().top < n.getBoundingClientRect().top : null; });
  check('…its picture before the numbers on a phone', order === true);
  const sf = (await pg.locator('.sl-score-fold > summary').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  check(`…the score's parts behind a tap, saying where they landed (${sf})`, await pg.locator('details.sl-score-fold').getAttribute('open') === null && /^How the \d+ is made: \d+ parts( · \d+ (ideal|fair|poor))+/.test(sf));
  await pg.locator('.sl-score').first().screenshot({ path: OUT + 'sleep-score-fold.png' }).catch(() => {});
  const rr = await pg.locator('.sl-rows tr').evaluateAll((els) => els.map((e) => `${e.dataset.row}:${e.dataset.tone}`));
  check(`…last night against your usual, row by row (${rr.join(' ')})`, rr.length >= 5 && rr.some((x) => x.startsWith('asleep:')) && rr.some((x) => x.startsWith('bed:')));
  const tn = (await pg.getByRole('region', { name: 'Tonight' }).innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(`…tonight (${tn})`, /Your best nights started by \d\d:\d\d\./.test(tn));
  check('…the nights over time folded', await pg.locator('details.sl-over').getAttribute('open') === null && !(await pg.locator('.sl-minis').isVisible().catch(() => false)));
  await pg.locator('details.sl-over > summary').click(); await pg.waitForTimeout(200);
  check('opened: the last nights are there', await pg.locator('.sl-minis').isVisible());
  await pg.reload(); await pg.waitForSelector('.sl-head', { timeout: 15000 }).catch(() => {});
  check('…and open after a reload', await pg.locator('details.sl-over').getAttribute('open') !== null);
  check(`Sleep fits the phone (${await pg.evaluate(() => document.documentElement.scrollWidth)} px)`, await pg.evaluate(() => document.documentElement.scrollWidth) <= 390);
  await pg.locator('.sl-b').screenshot({ path: OUT + 'sleep-a.png' }).catch(() => {});
  await ctx.close();

  ({ ctx, pg } = await open('22:30'));
  const b2 = pg.getByRole('region', { name: 'Your brief' });
  check(`22:30: no night line (${(await b2.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120)})`, await b2.locator('.brief-say').count() === 0);
  await ctx.close();
  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message.split('\n')[0]); process.exit(1); });
