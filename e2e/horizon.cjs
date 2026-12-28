// The Horizon frame every page shares (PLAN 270): the same header under the sky, five tabs with only the current one lit,
// one Settings link per width (phone: the header, laptop: the side bar), one + for everything, a neutral + (yellow is for
// the main action, now and the current tab), nothing under 12 px, nothing wider than the screen from 320 px up, and the sky
// follows the clock.
const { chromium, APP, OUT } = require('./harness.cjs');
// scenes run side by side, each with its own fake account
const fresh = () => { delete require.cache[require.resolve('./harness.cjs')]; return require('./harness.cjs').handle; };

(async () => {
  const b = await chromium.launch({ args: ['--mute-audio'] }), errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  async function open(w, time = '15:00') {
    const ctx = await b.newContext({ viewport: { width: w, height: w < 500 ? 844 : 900 }, isMobile: w < 500, hasTouch: w < 500 });
    await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', fresh());
    await ctx.route('**/api/ai**', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"off"}' }));
    const pg = await ctx.newPage(); pg.on('pageerror', (e) => errs.push(e.message));
    await pg.clock.install({ time: new Date(`2026-10-21T${time}:00`) });
    await pg.goto(APP);
    await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
    await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('nav.tabs');
    return { ctx, pg };
  }
  const go = async (pg, r) => { await pg.goto(APP + '#' + r); await pg.waitForTimeout(400); };

  await Promise.all([320, 390, 1280].map(async (w) => {
    const { ctx, pg } = await open(w), side = w > 900;
    await go(pg, 'dev'); await pg.getByRole('button', { name: '60 days of sample' }).click(); await pg.waitForTimeout(400);
    const wide = [], lit = [], gears = [], tiny = [];
    for (const r of ['today', 'plan', 'log', 'workout', 'insights', 'journal', 'settings']) {
      await go(pg, r);
      const s = await pg.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        on: [...document.querySelectorAll('nav.tabs a.on')].map((e) => e.getAttribute('href')),
        gears: document.querySelectorAll('.t2-gear').length, inNav: document.querySelectorAll('nav.tabs .t2-gear').length,
        tiny: [...document.querySelectorAll('main *, nav *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && e.getClientRects().length && !e.closest('svg') && parseFloat(getComputedStyle(e).fontSize) < 11.9).map((e) => e.className || e.tagName),
      }));
      if (s.sw > w) wide.push(`${r} ${s.sw}`);
      if (s.on.join() !== (r === 'journal' || r === 'settings' ? '' : '#' + r)) lit.push(`${r}: ${s.on}`);
      if (s.gears !== (side ? 1 : r === 'plan' || r === 'settings' ? 0 : 1) || s.inNav !== (side ? 1 : 0)) gears.push(`${r}: ${s.gears}/${s.inNav}`);
      if (s.tiny.length) tiny.push(`${r}: ${s.tiny.slice(0, 3)}`);
    }
    check(`${w}: nothing wider than the screen (${wide})`, !wide.length);
    check(`${w}: only the current tab is lit (${lit})`, !lit.length);
    check(`${w}: one Settings link, ${side ? 'in the side bar' : 'in the header'} (${gears})`, !gears.length);
    check(`${w}: no text under 12 px (${tiny})`, !tiny.length);
    await go(pg, 'log');
    check(`${w}: five tabs, in order`, (await pg.locator('nav.tabs a:not(.t2-gear)').evaluateAll((els) => els.map((e) => e.getAttribute('href')).join())) === '#today,#plan,#log,#workout,#insights');
    const plus = pg.locator('.task-trigger');
    const [plusBg, box] = [await plus.evaluate((e) => getComputedStyle(e).backgroundColor), await plus.boundingBox()];
    check(`${w}: the + is neutral, not yellow, and 44 px or more (${plusBg}, ${Math.round(box.height)})`, plusBg === 'rgb(48, 53, 62)' && box.height >= 44);
    await plus.click(); await pg.waitForSelector('.task-sheet');
    const sheet = await pg.locator('.task-sheet').innerText();
    check(`${w}: + has a meal, mood, a note and a task (${sheet.replace(/\s+/g, ' ').slice(0, 90)})`, ['meal', 'mood', 'note', 'task'].every((x) => new RegExp(x, 'i').test(sheet)));
    await pg.screenshot({ path: `${OUT}horizon-plus-${w}.png` });
    await ctx.close();
  }));

  // the sky: another picture at dawn, midday, dusk and night
  const skies = await Promise.all(['06:50', '13:00', '18:10', '22:30'].map(async (t) => {
    const { ctx, pg } = await open(390, t); await go(pg, 'today');
    const bg = await pg.evaluate(() => getComputedStyle(document.querySelector('.app'), '::before').backgroundImage);
    await pg.screenshot({ path: `${OUT}horizon-sky-${t.replace(':', '')}.png` }); await ctx.close(); return bg;
  }));
  check(`four times of day, four skies (${skies.map((s) => s.length)})`, new Set(skies).size === 4 && skies.every((s) => s.length > 200));
  console.log('errors:', JSON.stringify(errs)); await b.close();
})().catch((e) => { console.log('CRASH', e.message); process.exit(1); });
