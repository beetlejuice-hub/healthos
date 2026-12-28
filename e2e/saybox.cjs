// Say it (PLAN 262; owner, 17 Dec: "resistance free … I can just type in like a sentence that I eat decent and it will log
// it"). One box on Today: a sentence is read and logged at once, one line per thing it understood, Undo takes it all back.
// Food it doesn't know is looked up after (the food database, then the AI); with neither, it's kept as a note.
const { chromium, APP, OUT, handle } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/food?**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ foods: [], sources: { off: 'ok', usda: 'ok' } }) }));
  let aiOn = true; const calls = []; let siri = [];
  // Siri's queue on the Worker (PLAN 262): handed over once
  await ctx.route('**/api/health/said', (r) => { const said = siri; siri = []; r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ said }) }); });
  const ctxSent = [];
  await ctx.route('**/api/health/sayctx', (r) => { ctxSent.push(r.request().postDataJSON()); r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: aiOn }) }));
  await ctx.route('**/api/ai?**', async (r) => {
    const body = r.request().postDataJSON();
    if (!aiOn) return r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'no-key', message: 'The AI is off.' }) });
    calls.push(body);
    const answer = body.task === 'describe'
      ? { items: [{ kind: 'food', name: 'Pityókaleves', amount: '1 bowl', per100: { kcal: 62, p: 1.6, c: 7.5, f: 2.8 }, unit: { name: 'bowl', g: 350 }, count: 1, confidence: 'medium', note: 'typical home recipe' }], dropped: [] }
      : body.task === 'say' ? { pieces: /landlord/.test(body.text) ? [{ kind: 'feel', text: 'energy 3, stress 7' }, { kind: 'note', text: 'rough meeting with the landlord' }, { kind: 'skip', text: 'gym' }] : [{ kind: 'note', text: body.text }] }
      : body.task === 'questions' ? { questions: [] } : body.task === 'chat' ? { reply: 'ok', remember: [] } : { greeting: 'Hi', items: [] };
    if (body.task === 'say') await new Promise((ok) => setTimeout(ok, 600));
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ answer, usage: null, costUsd: 0.01, model: 'opus' }) });
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-17T08:30:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/503|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  const KEY = 'healthos.v1:u-test', st = async () => { await pg.waitForTimeout(300); return pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY); };
  await pg.goto(APP + '#today'); await pg.waitForSelector('.say-box');
  const box = pg.getByLabel('Say what you ate, how you feel, anything');
  const today = (s) => (s.entries || []).filter((e) => e.at >= new Date('2026-12-17T00:00:00').getTime());

  // 1. one mixed sentence → food, a feeling, last night; logged with no confirm step
  await box.fill('had 2 eggs and toast, feeling tired and foggy, slept badly');
  check('typing turns the mic into Log', await pg.locator('.say-go').count() === 1);
  await box.press('Enter');
  await pg.waitForSelector('.say-got');
  let s = await st(), es = today(s);
  const kinds = es.map((e) => e.kind).sort().join(',');
  check(`logged at once: 2 foods, a feeling, last night (${kinds})`, kinds === 'feel,food,food,sleep');
  const feel = es.find((e) => e.kind === 'feel');
  check(`feeling read from the words (energy ${feel && feel.energy}, focus ${feel && feel.focus})`, feel && feel.energy <= 4 && feel.focus <= 4);
  const rows = await pg.locator('.say-got li:not(.say-end)').allInnerTexts();
  check(`one line per thing understood (${rows.map((r) => r.replace(/\s+/g, ' ')).join(' | ')})`, rows.length === 3 && /Food/.test(rows[0]) && /2 eggs, 1 slice Toast/.test(rows[0]) && !/Egg, whole/.test(rows[0]) && /Feeling/.test(rows[1]) && /^Sleep\s+last night 3\/10$/.test(rows[2].trim()));
  check('box empties after', await box.inputValue() === '');
  await pg.locator('.say').screenshot({ path: OUT + 'saybox-mixed.png' });
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);

  // 2. Undo takes the lot back and clears the lines
  await pg.getByRole('button', { name: /undo/i }).first().click();
  s = await st();
  check(`undo takes all of it back (${today(s).length} left today)`, today(s).length === 0);
  check('…and the lines go', await pg.locator('.say-got').count() === 0);

  // 3. a note stays a note, in his words
  await box.fill('went downstairs and forgot why'); await box.press('Enter'); await pg.waitForSelector('.say-got li:not([data-busy]):has-text("Note")');
  s = await st();
  const note = today(s).find((e) => e.kind === 'notice');
  check(`not food or a feeling → a note, his words (${note && note.text})`, note && note.text === 'went downstairs and forgot why' && today(s).length === 1);
  check(`…after asking the AI, which found only a note (${calls.filter((c) => c.task === 'say').length} asks)`, calls.filter((c) => c.task === 'say').length === 1);
  await pg.locator('.say-got').getByRole('button', { name: 'Close' }).click();
  check('× hides the lines', await pg.locator('.say-got').count() === 0);

  // 3b. a sentence the reader can't split: the AI cuts it into pieces, each logged as what it is
  const had = today(s).length;
  await box.fill('rough meeting with the landlord left me fried, gym was not happening'); await box.press('Enter');
  const reading = await pg.waitForSelector('.say-got li[data-busy]:has-text("Reading")', { timeout: 3000 }).then(() => true, () => false);
  check('while the AI reads, the line says so', reading);
  await pg.waitForSelector('.say-got li:has-text("Feeling")', { timeout: 5000 }).catch(() => {});
  s = await st();
  const split = today(s).slice(had);
  const fe = split.find((e) => e.kind === 'feel');
  check(`AI split → feeling, note, skipped (${split.map((e) => e.kind).join(',')}; energy ${fe && fe.energy}, stress ${fe && fe.stress})`,
    split.length === 3 && fe && fe.energy === 3 && fe.stress === 7 && split.some((e) => e.kind === 'notice' && e.text === 'rough meeting with the landlord'));
  const lines = (await pg.locator('.say-got li:not(.say-end)').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  check(`…one line each (${lines.join(' | ')})`, lines.length === 3 && /^Feeling/.test(lines[0]) && /^Note/.test(lines[1]) && /^Skipped/.test(lines[2]));
  await pg.screenshot({ path: OUT + '/saybox-ai-split.png' });
  await pg.getByRole('button', { name: 'Undo' }).click();
  check(`one Undo takes the split back (${today(await st()).length - had} left)`, today(await st()).length === had);

  // 3c. several foods at once → save them as a named meal, then say its name
  await pg.setViewportSize({ width: 390, height: 844 });
  await box.fill('ate 2 eggs and toast'); await box.press('Enter');
  await pg.waitForSelector('.say-got li:not([data-busy]):has-text("Food")');
  const offer = pg.getByRole('button', { name: /Save these 2 as a meal/ });
  check('two foods → "Save these 2 as a meal"', await offer.count() === 1);
  await offer.click();
  const nameBox = pg.getByLabel('Meal name');
  check('…asks for a name, Save off while empty', await nameBox.count() === 1 && await pg.locator('.say-meal .say-go').isDisabled());
  await nameBox.fill('Protein breakfast');
  await pg.screenshot({ path: OUT + '/saybox-meal-name.png' });
  await nameBox.press('Enter');
  const savedTxt = await pg.locator('.say-meal').innerText();
  s = await st();
  const mealF = (s.foods || []).find((f) => f.name === 'Protein breakfast');
  check(`saved as one food, in plates, with what's in it (${mealF && mealF.units && mealF.units[0].name}; ${mealF && mealF.parts && mealF.parts.map((p) => p.name).join(' + ')})`,
    !!mealF && mealF.units[0].name === 'plate' && mealF.parts.length === 2 && Math.round(mealF.per100.kcal * mealF.units[0].g / 100) > 150);
  check(`…and says how to use it (${savedTxt})`, /had protein breakfast/.test(savedTxt));
  const w390 = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`…fits a phone (${w390} px)`, w390 <= 390);
  await pg.locator('.say-got').getByRole('button', { name: 'Close' }).click();
  const n0 = today(await st()).length;
  await box.fill('had protein breakfast'); await box.press('Enter');
  await pg.waitForSelector('.say-got li:has-text("Protein breakfast")', { timeout: 3000 }).catch(() => {});
  const plate = today(await st()).slice(n0).find((e) => e.kind === 'food');
  check(`next time its name logs the plate (${plate && plate.name}, ${plate && plate.count} ${plate && plate.unit})`, !!plate && plate.name === 'Protein breakfast' && plate.unit === 'plate' && today(await st()).length === n0 + 1);
  check('one food: no meal offer', await pg.getByRole('button', { name: /as a meal/ }).count() === 0);
  await pg.locator('.say-got').getByRole('button', { name: 'Close' }).click();
  await pg.setViewportSize({ width: 1280, height: 900 });

  // 4. food nobody knows: the AI looks it up after, logged as an estimate
  await box.fill('ate pityoka soup for lunch'); await box.press('Enter');
  await pg.waitForSelector('.say-got li[data-busy], .say-got li:has-text("≈")');
  await pg.waitForSelector('.say-got li:has-text("≈")', { timeout: 5000 }).catch(() => {});
  s = await st();
  const soup = today(s).find((e) => e.kind === 'food' && /Pity/.test(e.name || (e.food && e.food.name) || ''));
  check(`unknown food asked the AI once, logged (${calls.filter((c) => c.task === 'describe').length} asks)`, !!soup && calls.filter((c) => c.task === 'describe').length === 1);
  check('…and the line says it\'s an estimate', /≈/.test(await pg.locator('.say-got').innerText()));

  // 5. AI off, database knows nothing: still kept, as a note, never lost
  aiOn = false; await pg.reload(); await pg.waitForSelector('.say-box');
  await box.fill('I ate a decent lunch'); await box.press('Enter');
  await pg.waitForSelector('.say-got li:has-text("kept as a note")', { timeout: 5000 }).catch(() => {});
  s = await st();
  check(`AI off: kept as a note (${today(s).filter((e) => e.kind === 'notice').map((e) => e.text).join(' / ')})`, today(s).some((e) => e.kind === 'notice' && /^Ate: a decent lunch$/.test(e.text)));
  const toast = await pg.locator('.say-got').innerText();
  check(`the list says what it became, not what was guessed first (${toast.replace(/\s+/g, ' ')})`, /Note/.test(toast) && !/Food: a decent lunch/.test(toast));
  await pg.locator('.say').screenshot({ path: OUT + 'saybox-note.png' });

  // 6. said to Siri while the app was shut: taken when the app comes back, each at the time it was said, one Undo
  await pg.locator('.say-got').getByRole('button', { name: 'Close' }).click().catch(() => {});
  siri = [{ id: 'siri-1', at: new Date('2026-12-17T07:10:00').getTime(), text: 'slept badly' }, { id: 'siri-2', at: new Date('2026-12-17T07:40:00').getTime(), text: 'had 2 eggs, feeling great' }];
  const before = today(await st()).length;
  await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await pg.waitForSelector('.say-head', { timeout: 5000 }).catch(() => {});
  s = await st(); const got = today(s).slice(before);
  const at = (k) => { const e = today(s).find((x) => x.kind === k && x.at >= new Date('2026-12-17T07:00:00').getTime() && x.at < new Date('2026-12-17T08:00:00').getTime()); return e && new Date(e.at).toTimeString().slice(0, 5); };
  check(`Siri: taken on coming back, at the times said (sleep ${at('sleep')}, food ${at('food')}, feeling ${at('feel')})`, got.length >= 3 && at('food') === '07:40' && at('feel') === '07:40' && !!at('sleep'));
  check('…headed "Said to Siri"', /Said to Siri/i.test(await pg.locator('.say-got').innerText()));
  await pg.locator('.say').screenshot({ path: OUT + 'saybox-siri.png' });
  await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await pg.waitForTimeout(400);
  check('…and only once', today(await st()).length === before + got.length);
  await pg.getByRole('button', { name: /undo/i }).first().click();
  check('one Undo takes all of Siri\'s back', today(await st()).length === before);

  // 6b. worked out on the server when it was said (owner, 17 Dec: "i ate a burger from ler, log it — right time right
  // calories, fires ai if it doesnt know"): the app saves what the server found — the calories Siri said — and asks nothing
  check(`your foods went up for Siri to read with (${ctxSent.length} sent, tz ${ctxSent[0] && ctxSent[0].tz})`, ctxSent.length >= 1 && Array.isArray(ctxSent[0].ctx.foods) && Array.isArray(ctxSent[0].ctx.supps) && !!ctxSent[0].tz);
  const sentBefore = ctxSent.length;
  await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await pg.waitForTimeout(300);
  check('…and not again while they\'re the same', ctxSent.length === sentBefore);
  aiOn = true; await pg.reload(); await pg.waitForSelector('.say-box'); await pg.waitForTimeout(500); // the AI on: it'd be asked if the app had to
  const burger = { id: 'custom:ai-sx00', name: 'Burger (Ler)', per100: { kcal: 250, p: 13, c: 22, f: 12 }, units: [{ name: 'burger', g: 300 }], servingG: 300, source: 'ai', aka: 'a burger from ler', note: 'a typical smash burger' };
  siri = [{ id: 'siri-3', at: new Date('2026-12-17T08:05:00').getTime(), text: 'I ate a burger from Ler and mood 7', texts: ['I ate a burger from Ler', 'mood 7'],
    found: [{ piece: 'a burger from Ler', via: 'ai', lines: [{ food: burger, count: 1, unit: 'burger' }], drinks: [] }] }];
  const aiBefore = calls.length, nB = today(await st()).length;
  await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await pg.waitForSelector('.say-got li:has-text("burger")', { timeout: 5000 }).catch(() => {});
  s = await st();
  const bg = today(s).find((e) => e.kind === 'food' && /Burger/.test(e.name));
  check(`Siri's burger saved as the server found it: 750 kcal at 08:05 (${bg && bg.macros.kcal} kcal at ${bg && new Date(bg.at).toTimeString().slice(0, 5)})`, !!bg && Math.round(bg.macros.kcal) === 750 && new Date(bg.at).toTimeString().slice(0, 5) === '08:05');
  check(`…the mood too (${today(s).length - nB} new entries)`, today(s).some((e) => e.kind === 'feel' && e.at === new Date('2026-12-17T08:05:00').getTime()));
  check(`…the app asked the AI nothing (${calls.length - aiBefore} calls)`, calls.length === aiBefore);
  check('…and kept the burger as your food, free next time', (s.foods || []).some((f) => f.id === 'custom:ai-sx00'));
  check(`…shown as an estimate (${(await pg.locator('.say-got').innerText()).replace(/\s+/g, ' ')})`, /burger from Ler ≈/.test(await pg.locator('.say-got').innerText()));
  await pg.locator('.say').screenshot({ path: OUT + 'saybox-siri-found.png' });

  // No linked plan. The same box still starts, ends and undoes a timer with no AI call.
  const callsBefore = calls.length;
  await box.fill('started reading 10 min ago'); await box.press('Enter');
  await pg.waitForSelector('#dl-focus:has-text("Reading")');
  check('unlinked start shows a timer and keeps the entry', today(await st()).some(e => e.kind === 'doing' && e.what === 'Reading' && !e.end));
  await box.fill('done'); await box.press('Enter'); await pg.waitForSelector('.say-got:has-text("Reading is done")');
  check('done closes that entry', today(await st()).some(e => e.what === 'Reading' && e.end > e.at));
  await pg.locator('.say-undo').click();
  await pg.locator('#dl-focus').getByRole('button', {name:'Done'}).click();
  check('undo reopens it and Done stops it locally', calls.length === callsBefore && !today(await st()).some(e => e.kind === 'doing' && !e.end));

  // 7. laptop width looks right too
  await pg.setViewportSize({ width: 1280, height: 900 }); await pg.waitForTimeout(200);
  await pg.screenshot({ path: OUT + 'saybox-1280.png' });

  console.log('errors:', JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
