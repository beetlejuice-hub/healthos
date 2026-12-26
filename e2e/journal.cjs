// The journal (PLAN 239; owner, 2 Dec: "a small button … that opens a notes-like infinite big page where i can just jot,
// note, every part of the day, ai reads it and analyzes from time to tme"). Today's Journal button opens one long page:
// earlier days above, today below, saved as you type, the time put in when you come back to it. With enough written, the
// AI reads it on its own (once, not again within 12 h) and says what it noticed; its context carries the journal.
const { chromium, APP, OUT, handle, tables } = require('./harness.cjs');

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
  await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: null, cap: 50, on: true }) }));
  const calls = [];
  await ctx.route('**/api/ai?**', (r) => {
    const body = r.request().postDataJSON(); calls.push(body);
    if (body.task === 'chat' && /Read my journal/.test(body.messages[0].text)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ costUsd: 0, answer: { reply: 'The foggy afternoons keep coming up — **3 of 4** followed a night under 6 h.', remember: [] } }) });
    r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not in this test"}' });
  });
  const pg = await ctx.newPage();
  await pg.clock.install({ time: new Date('2026-12-02T08:05:00') });
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(APP + '#today');
  await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
  await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
  await pg.evaluate(() => { const k = 'healthos.v1:u-test', s = JSON.parse(localStorage.getItem(k) || '{}'); s.entries = [
    { id: 'j1', kind: 'journal', at: new Date('2026-11-30T09:00:00').getTime(), day: '2026-11-30', text: '— 09:00 —\nslept badly, foggy all afternoon' },
    { id: 'j2', kind: 'journal', at: new Date('2026-12-01T09:00:00').getTime(), day: '2026-12-01', text: '— 09:00 —\ngym felt great, focused after' }]; localStorage.setItem(k, JSON.stringify(s)); });
  await pg.reload(); await pg.waitForSelector('text=Settings');
  await pg.getByRole('link', { name: 'Journal' }).click(); await pg.waitForSelector('.journal');
  check('the Journal button opens the page', await pg.locator('.journal h1').innerText().then((t) => /journal/i.test(t)));
  const days = await pg.locator('.jr-day h2').allInnerTexts();
  check(`earlier days above, today at the bottom (${days.join(' | ')})`, days.length === 3 && /today/i.test(days.at(-1)) && /yesterday/i.test(days[1]));
  const box = pg.getByLabel("Today's journal");
  await box.click(); await pg.waitForTimeout(100);
  check(`the day's first words get the time (${JSON.stringify(await box.inputValue())})`, (await box.inputValue()) === '— 08:05 —\n');
  await box.pressSequentially('woke up ok, coffee at 8');
  await pg.waitForTimeout(900);
  const saved = () => pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test')).entries.find((e) => e.kind === 'journal' && e.day === '2026-12-02'));
  check(`saved as you type (${JSON.stringify((await saved()) && (await saved()).text)})`, (await saved())?.text === '— 08:05 —\nwoke up ok, coffee at 8');
  // later: back to it after a while — the time goes in again
  await box.blur(); await pg.clock.setFixedTime(new Date('2026-12-02T14:40:00')); await pg.waitForTimeout(100);
  await box.click(); await box.pressSequentially(' lunch heavy, foggy again by 2, scrolled instagram for 40 min instead of writing — the same thing as monday, maybe the short night? '.repeat(2));
  await pg.waitForTimeout(900);
  const t = (await saved()).text;
  check(`coming back after a while: the time in again (${JSON.stringify(t.slice(0, 60))}…)`, /coffee at 8\n\n— 14:40 —\n lunch heavy/.test(t));
  // the AI reads it on its own once there's enough new, and says what it noticed
  await pg.goto(APP + '#today'); await pg.waitForTimeout(1200); await pg.goto(APP + '#journal'); await pg.waitForTimeout(800);
  const reads = calls.filter((c) => c.task === 'chat' && /Read my journal/.test(c.messages[0].text));
  check(`read once on its own (${reads.length})`, reads.length === 1);
  check('…with the journal in its context', /## My journal[\s\S]*foggy all afternoon[\s\S]*today, so far[\s\S]*lunch heavy/.test(reads[0].context));
  check(`what it noticed, at the top (${(await pg.locator('.jr-ai').innerText()).replace(/\n/g, ' ').slice(0, 90)})`, /foggy afternoons keep coming up/.test(await pg.locator('.jr-ai').innerText()));
  await pg.reload(); await pg.waitForSelector('.journal'); await pg.waitForTimeout(800);
  check('not read again within 12 hours', calls.filter((c) => c.task === 'chat' && /Read my journal/.test(c.messages[0].text)).length === 1);
  await pg.evaluate(() => window.scrollTo(0, 0)); await pg.screenshot({ path: OUT + 'journal.png' });
  const wide = await pg.evaluate(() => document.documentElement.scrollWidth);
  check(`phone: nothing wider than the screen (${wide} px)`, wide <= 390);
  // two devices wrote on the same day before they synced: one page with both, and typing on leaves nothing out
  const mineRow = [...tables.entries.values()].find((r) => JSON.stringify(r).includes('lunch heavy')), swap = (o) => JSON.parse(JSON.stringify(o), (k, v) => (k === 'text' ? 'typed on the laptop' : k === 'id' ? 'zz' : k === 'at' && typeof v === 'number' ? v + 3600e3 : v));
  check('today\'s page is on the server', !!mineRow);
  tables.entries.set(`${mineRow.user_id}|zz`, { ...swap(mineRow), updated_at: new Date(Date.parse(mineRow.updated_at) + 60e3).toISOString() });
  await pg.reload(); await pg.waitForSelector('.journal'); await pg.waitForFunction(() => /typed on the laptop/.test(document.querySelector('.jr-day[data-today] textarea').value), null, { timeout: 8000 }).catch(() => {});
  const both = await box.inputValue(), top = await pg.locator('.jr-day[data-today] h2').boundingBox(), head = await pg.locator('.jr-head').boundingBox();
  check('a second page of the same day is in the same box', /lunch heavy/.test(both) && /typed on the laptop/.test(both));
  check(`opens on today, its title under the header (${Math.round(top.y)} after ${Math.round(head.y + head.height)})`, top.y >= head.y + head.height - 1 && top.y < 300);
  await box.click(); await box.evaluate((e) => e.setSelectionRange(e.value.length, e.value.length)); await box.pressSequentially(' and on'); await pg.waitForTimeout(900);
  const today = await pg.evaluate(() => JSON.parse(localStorage.getItem('healthos.v1:u-test')).entries.filter((e) => e.kind === 'journal' && e.day === '2026-12-02'));
  check(`written on: one page, both kept (${today.length})`, today.length === 1 && /lunch heavy[\s\S]*typed on the laptop[\s\S]*and on/.test(today[0].text));
  console.log('errors: ' + JSON.stringify(errs));
  check('no page errors', errs.length === 0);
  await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
