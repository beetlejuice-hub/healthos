// Today, one sheet (PLAN 247; owner, 2 Dec: "PLS REDO THE TODAY PAGE, it looks like its put together from diff blocks,
// doesnt have a main style, looks cheap" — he picked A, "One sheet"). The task card is the only raised box; under it, the
// day, then sections on one surface — a small label left, one action right, a hairline above: So far (one row of
// numbers; a tap opens its card under the row, its "+" logs one), Needs you, For you (one ask at a time), How you are
// (one row of cells, a tap opens that slider), Notes. Kept from Today A (28 Oct): one card at a time, For you cycles.
// PLAN 248 (owner, 3 Dec: "a million stuff staring at me … put all questions or stuff to see in one place"): sections are
// soft cards; the day is a bar that opens the calendar; Needs you, the reads and last night went into the For you stack.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const open = async (time, setup) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
    const pg = await ctx.newPage();
    await pg.clock.install({ time: new Date(time) });
    pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_CERT|fonts|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
    await pg.goto(APP + '#today');
    await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
    await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
    if (setup) { await pg.waitForLoadState('networkidle'); await pg.evaluate(setup); /* after the first sync, which saves over it (harness seed) */ await pg.reload(); await pg.waitForSelector('text=Settings'); }
    await pg.waitForTimeout(400);
    return { ctx, pg };
  };
  const st = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test') || '{}'));
  const sideways = (pg) => pg.evaluate(() => document.documentElement.scrollWidth > 390); // not innerWidth: a mobile viewport widens itself to the content
  const caf = (pg) => pg.locator('.t2-tile[data-card="caffeine"]');
  const cafAria = async (pg) => (await caf(pg).getAttribute('aria-label')) ?? '';

  // Morning: one raised card, then sections in order
  let { ctx, pg } = await open('2026-10-06T07:45:00');
  const labels = async () => (await pg.locator('.t3 .t3-sec > .t3-sh > .t3-lab').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.firstChild.textContent))).join(' / ');
  const L = await labels();
  check(`07:45: the sections, in order (${L})`, /^Also today \/ How you are$/.test(L));
  // PLAN 265: Today is one screen — the day and its numbers; the rest is under More (kept open in these suites), the read first in it
  // PLAN 259: the read leads, then soft cards (24 px) — So far, How you are, For you, notes (the day itself is the Plan tab's, PLAN 258)
  const cardsNow = await pg.locator('.t3 > *, .t3 > .t2-fold > *').evaluateAll((els) => els.filter((e) => e.offsetParent !== null && !e.matches('.t2-head, .t2-links')).map((e) => `${e.className.split(' ').find((c) => /^(brf|dl|t2-status|t2-more|t3-feel|fy|notice-box)$/.test(c)) ?? e.className}:${getComputedStyle(e).borderTopLeftRadius}`));
  // PLAN 263: the Day line is on top, with the Say box (PLAN 262) inside it, above the read
  check('the Say box is in the Day line', await pg.locator('.dl .say').count() === 1);
  check(`under the day: More, the read first in it when there is one (PLAN 266: no empty card), then soft cards (${cardsNow.join(' | ')})`, /^t2-more:22px \| (brf:\S+ \| )?t2-status:22px \| t3-feel:22px \| fy:22px/.test(cardsNow.join(' | ')));
  check('the day is not drawn on Today (Plan has it)', await pg.locator('.t3-calbar, .t3-hero, .t3-rib, .t3-strip').count() === 0);
  check('no Brief feel row on Today: the check-in is in How you are', await pg.locator('.brief-row[data-row="feel"]').count() === 0);
  // the numbers in one row (PLAN 243 kept: "for coffe it should show how much mg is in me")
  const tl = (await pg.locator('.t3-tiles .t3-tl').allInnerTexts()).join(',');
  check(`the numbers: protein, kcal, caffeine, stack (${tl}; ${await cafAria(pg)})`, tl === '/ 160 g protein,/ 2,600 kcal,Caffeine,How are you?,stack' && /^Caffeine: 0mg · 0 mg in you now · none at bed$/.test(await cafAria(pg)));
  // How you are: one row of cells (sleep in the morning), a tap opens just that one slider
  check('How you are: a cell each, sleep first in the morning', JSON.stringify(await pg.locator('#feel [data-feel]').evaluateAll((els) => els.map((e) => e.dataset.feel))) === '["sleep","energy","mood","focus","stress"]' && await pg.locator('#feel [role=slider]').count() === 0);
  await pg.locator('#feel [data-feel="mood"]').click(); await pg.waitForTimeout(150);
  check('…a tap opens that one slider', await pg.locator('#feel [role=slider]').count() === 1 && await pg.locator('#feel [role=slider][data-name="mood"]').count() === 1 && await pg.locator('#feel [data-feel="mood"][aria-pressed="true"]').count() === 1);
  await pg.locator('#feel [data-feel="sleep"]').click(); await pg.waitForTimeout(150);
  check('…the sleep cell asks about last night', await pg.locator('#feel [role=slider][data-name="sleep"]').count() === 1);
  check('07:45: nothing scrolls sideways', !(await sideways(pg)));
  check('no readiness line (owner, 28 Oct: cut)', await pg.locator('.rd').count() === 0);
  // no detail cards until a tile is tapped; the card opens right under the row, one at a time; a second tap or its head closes it
  const cards = () => pg.locator('#stack, #caffeine, #fuel').count();
  const tap = async (id) => { await pg.locator(`.t2-tile[data-card="${id}"]`).first().click(); await pg.waitForTimeout(150); };
  check('no detail cards until a tile is tapped', await cards() === 0);
  await tap('fuel');
  const under = (id) => pg.evaluate((id) => { const s = document.querySelector('.t2-status'), c = document.getElementById(id), n = document.getElementById('feel'); return !!c && !!(s.compareDocumentPosition(c) & 4) && !!(c.compareDocumentPosition(n) & 4); }, id);
  check('the kcal tile opens the Food card, under the row', await pg.locator('#fuel.open .fuel-open').count() === 1 && await under('fuel') && await cards() === 1);
  check('…and its tile says so', await pg.locator('.t2-tile[data-card="fuel"][aria-expanded="true"]').count() >= 1);
  await pg.screenshot({ path: OUT + 'today2-morning.png', fullPage: true });
  await tap('caffeine');
  check('the Caffeine tile swaps it for the Caffeine card: one at a time', await pg.locator('#caffeine.open').count() === 1 && await pg.locator('#fuel').count() === 0 && await under('caffeine'));
  await tap('caffeine');
  check('a second tap closes it', await cards() === 0);
  await tap('fuel'); await pg.locator('#fuel .fold-head').click(); await pg.waitForTimeout(150);
  check('…and so does its head', await cards() === 0);

  // Coffee without a usual drink: the tile's "+" asks for one, then it's one tap with Undo, and the number moves.
  const plus = () => pg.locator('.t3-cell[data-id="caf"] .t3-plus');
  await plus().click(); await pg.waitForTimeout(150);
  check('Coffee "+" with no usual asks for one', await pg.locator('.t2-usual').count() === 1);
  await pg.locator('.t2-usual .drinks button', { hasText: 'Double espresso' }).click(); await pg.waitForTimeout(150);
  check('…which the "+" then names', /126 mg caffeine/.test(await plus().getAttribute('aria-label')) && await pg.locator('.t2-usual').count() === 0);
  await plus().click(); await pg.waitForTimeout(250);
  let drinks = (await st(pg)).entries.filter((e) => e.kind === 'drink');
  check('one tap logs it', drinks.length === 1 && drinks[0].caffeineMg === 126);
  // sipped and absorbed over the next hour (PLAN 86): rising now, and counted for bedtime at once
  const ct = await cafAria(pg), cm = ct.match(/(\d+) mg in you now(, rising)? · (\d+) mg at bed/);
  check(`the caffeine number moves (${ct})`, !!cm && (+cm[1] > 0 || !!cm[2]) && +cm[3] > 0);
  check('Undo is offered', await pg.getByRole('button', { name: 'Undo' }).count() === 1);
  await pg.getByRole('button', { name: 'Undo' }).click(); await pg.waitForTimeout(250);
  check('…and takes it back', (await st(pg)).entries.filter((e) => e.kind === 'drink').length === 0 && /0 mg in you now · none at bed$/.test(await cafAria(pg)));
  await pg.locator('.t3-cell[data-id="p"] .t3-plus').click(); await pg.waitForTimeout(200);
  check('the protein "+" opens Log → Food', await pg.evaluate(() => location.hash) === '#log/food');
  await ctx.close();

  // Afternoon: the check-in, blue; at most two due items, the rest one tap away.
  ({ ctx, pg } = await open('2026-10-06T14:20:00', () => {
    const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}');
    s.supplements = [{ id: 'crea', name: 'Creatine', dose: '5 g', slot: 'morning', at: 480, active: true }, { id: 'd3', name: 'Vitamin D3', dose: '2000 IU', slot: 'morning', at: 480, active: true }, { id: 'saf', name: 'Saffron', dose: '30 mg', slot: 'evening', at: 1290, active: true, status: 'low' }];
    localStorage.setItem(k, JSON.stringify(s));
  }));
  check('14:20: How you are, four cells, no sleep cell after the morning', await pg.locator('#feel [data-feel]').count() === 4 && await pg.locator('#feel [data-feel="sleep"]').count() === 0);
  // "For you": one ask at a time, counted, the next one named; the rest out of sight
  const fy = pg.getByRole('region', { name: 'For you' }), cur = pg.locator('.fy-item[data-current]');
  const count = async () => (await fy.locator('.fy-k').textContent().catch(() => '')).replace(/\s+/g, ' '); // as written, not as styled (capitals)
  const visible = () => pg.locator('.fy-item').evaluateAll((els) => els.filter((e) => e.offsetParent !== null).length);
  const c1 = await count(), nxt = await fy.locator('.fy-foot .fy-next').innerText().catch(() => '');
  const total = +((c1.match(/of (\d+)/) || [])[1] || 0);
  check(`one ask at a time, counted, the next one named (${c1} · ${nxt})`, /^For you · 1 of \d+$/.test(c1) && total >= 2 && await visible() === 1 && /^next: \S/.test(nxt));
  // the renovated Today (13 Nov, canvas A): the stack that's due leads the brief, and isn't asked again in For you
  const brow = pg.locator('.brief-row[data-row="stack"]');
  // PLAN 248: the brief is For you's first card now, tagged "Now"
  check(`the missed morning stack leads For you, in the brief (${(await brow.innerText().catch(() => '')).split('\n')[0]} · ${await cur.getAttribute('data-key')} · ${await fy.locator('.fy-tag').innerText()})`, /Morning stack/.test(await brow.innerText().catch(() => '')) && await cur.getAttribute('data-key') === 'brief' && await fy.locator('.fy-tag').innerText() === 'Now');
  // "Pick…" on a due stack opens the Stack card under the tiles, at its list
  // from further down the page, as on a phone with more on it: the card opens up top and the page goes to it
  await pg.setViewportSize({ width: 390, height: 600 }); await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await pg.waitForTimeout(100);
  await brow.getByRole('button', { name: 'Pick…' }).click(); await pg.waitForTimeout(700);
  const top = await pg.locator('#stack').evaluate((el) => Math.round(el.getBoundingClientRect().top)).catch(() => null);
  check(`"Pick…" opens the Stack card under the tiles, at its list, and shows it (top at ${top} px)`, await pg.locator('#stack.open .stack-row').count() > 0 && await under('stack') && top != null && top >= -2 && top < 300);
  await pg.setViewportSize({ width: 390, height: 844 });
  await tap('stack');
  check('the check-in is not repeated as a "Rate it" ask', !/How was today|Rate it/.test(await fy.evaluate((e) => e.textContent)));
  const stackTile = () => pg.locator('.t2-tile[data-card="stack"]').getAttribute('aria-label');
  const before = await stackTile();
  await brow.getByRole('button', { name: 'Took all' }).click(); await pg.waitForTimeout(200);
  check(`ticking the stack moves its number (${before} → ${await stackTile()})`, /0 of 3 taken/.test(before) && /2 of 3 taken/.test(await stackTile()));
  check(`…the brief says it's taken, in place (${(await brow.innerText()).replace(/\s+/g, ' ')})`, /✓ Taken/.test(await brow.innerText()));
  const n = total;
  check(`…and For you is as it was (${await count()})`, await count() === `For you · 1 of ${n}` && await visible() === 1 && await cur.getAttribute('data-key') === 'brief');
  // a cycle (owner, 28 Oct: "i should be able to cycle through it - rn i said skip to a couple items and they disappeared")
  const k2 = await cur.getAttribute('data-key'), key = () => cur.getAttribute('data-key');
  await fy.locator('.fy-skip').click(); await pg.waitForTimeout(150);
  check(`Skip moves on (${k2} → ${await key()}, ${await count()})`, await key() !== k2 && await count() === `For you · 2 of ${n}`);
  await pg.reload(); await pg.waitForSelector('.t2-status'); await pg.waitForTimeout(400);
  check(`…and a reload keeps your place (${await count()})`, await key() !== k2 && await count() === `For you · 2 of ${n}`);
  await fy.locator('.fy-back').click(); await pg.waitForTimeout(150);
  check(`‹ Back brings the skipped one back (${await key()}, ${await count()})`, await key() === k2 && await count() === `For you · 1 of ${n}`);
  for (let k = 0; k < n; k++) { await fy.locator('.fy-skip').click(); await pg.waitForTimeout(100); }
  check(`skipping all the way round comes back to it: nothing disappears (${await key()})`, await key() === k2 && await count() === `For you · 1 of ${n}`);
  check('14:20: nothing scrolls sideways', !(await sideways(pg)));
  await pg.screenshot({ path: OUT + 'today2-day.png' });
  await ctx.close();

  // Evening: before bed — the stack first, caffeine at bed in words, the day in numbers (only what was logged).
  ({ ctx, pg } = await open('2026-10-06T21:20:00', () => {
    const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}'), t = (h, m) => new Date(2026, 9, 6, h, m).getTime();
    s.entries = [
      { id: 'e1', kind: 'food', at: t(9, 30), name: 'Eggs', grams: 200, macros: { kcal: 520, p: 32, c: 30, f: 28 } },
      { id: 'e2', kind: 'food', at: t(13, 10), name: 'Rice bowl', grams: 450, macros: { kcal: 720, p: 46, c: 90, f: 18 } },
      { id: 'e3', kind: 'drink', at: t(8, 10), name: 'Espresso', ml: 30, caffeineMg: 63, alcoholG: 0, kcal: 1 },
      { id: 'e4', kind: 'feel', at: t(12, 40), mood: 6, energy: 6 }, { id: 'e5', kind: 'feel', at: t(18, 30), mood: 8, energy: 5 },
    ];
    localStorage.setItem(k, JSON.stringify(s));
  }));
  const aria = (id) => pg.locator(`.t3-cell[data-id="${id}"] [aria-label]`).first().getAttribute('aria-label');
  check(`21:20: caffeine at bed on its tile (${await cafAria(pg)})`, /· (none|\d+ mg) at bed$/.test(await cafAria(pg)));
  check(`the day in numbers (${await aria('kcal')} · ${await aria('p')})`, /^Kcal: 1,241 of/.test(await aria('kcal')) && /^Protein: 78g of/.test(await aria('p')));
  const restRow = pg.locator('.t3-row[data-row="rest"]');
  check(`a rest day from the plan, no workout today (${await restRow.innerText().catch(() => 'none')})`, /Rest day\s*walking, abs/i.test(await restRow.innerText().catch(() => '')));
  const ask = await pg.locator('.fy-item[data-current]').innerText().catch(() => '');
  check(`the evening stack is the first ask (${ask.split('\n')[0]})`, /^(due:|brief$)/.test(await pg.locator('.fy-item[data-current]').getAttribute('data-key').catch(() => '')) && /stack|Saffron/i.test(ask));
  check('21:20: nothing scrolls sideways', !(await sideways(pg)));
  await pg.screenshot({ path: OUT + 'today2-evening.png', fullPage: true });
  // Trained this evening: no rest-day line.
  await pg.evaluate(() => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k)); s.workouts = [...(s.workouts || []), { id: 'wk', template: 'Push + Quads', startedAt: new Date(2026, 9, 6, 19, 30).getTime(), endedAt: new Date(2026, 9, 6, 20, 30).getTime() }]; localStorage.setItem(k, JSON.stringify(s)); });
  await pg.reload(); await pg.waitForSelector('text=Settings'); await pg.waitForTimeout(400);
  check('after a workout today, no rest-day line', await pg.locator('.t3-row[data-row="rest"]').count() === 0);
  await ctx.close();
  console.log('errors: ' + JSON.stringify(errs)); await b.close();
})().catch((e) => { console.log('CRASH ' + e.message); process.exit(1); });
