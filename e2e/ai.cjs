const { chromium, APP, OUT, handle, openCard, forYou, tables } = require('./harness.cjs');
// The in-app AI against a fake /api/ai (no credits spent) and a fake food database:
// sentence → built-in, database median, then AI (saved, free next time); drink by description →
// "my usual"; supplement look-up; morning read → experiment; quick question; chat that writes first,
// memory; the AI-off state.
const calls = [];
const CHAT_CALLS = [
  { id: 'tu1', name: 'find', input: { text: 'salami' } },
  { id: 'tu2', name: 'show_chart', input: { measure: 'kcal', from: '2026-09-25', to: '2026-10-01', title: 'Calories this week' } },
  { id: 'tu3', name: 'remember', input: { text: 'Usual coffee is a long coffee, big cup' } },
];
const ANSWERS = {
  describe: (b) => /pityoka/i.test(b.text || '') ? { items: [{ kind: 'food', name: 'Pityókaleves', amount: '1 bowl', per100: { kcal: 62, p: 1.6, c: 7.5, f: 2.8 }, nutri: { sugar: 1, satFat: 1.2, salt: 0.7, fiber: 1.3, fvl: 55, redMeat: false, cheese: false }, micro: { sodium: 280, potassium: 260, magnesium: 14, calcium: 18, iron: 0.5, zinc: 0.3, vitC: 6, vitD: 0, b12: 0, folate: 10, omega3: 0.02 }, unit: { name: 'bowl', g: 350 }, count: 1, confidence: 'medium', note: 'typical home recipe · ciorbă de cartofi' }], dropped: [] }
    : /gogos/i.test(b.text || '') ? { items: [{ kind: 'food', name: 'Gogoașă cu cremă, Lidl', amount: '1 piece', per100: { kcal: 380, p: 6, c: 45, f: 19 }, unit: { name: 'piece', g: 80 }, count: 1, confidence: 'medium', note: 'Lidl bakery label' }], dropped: [] }
    : /mystery/i.test(b.text || '') ? { items: [{ kind: 'food', name: 'Mystery stew', amount: '1 bowl', per100: { kcal: 120, p: 8, c: 10, f: 5 }, unit: { name: 'bowl', g: 350 }, count: 1, confidence: 'medium', note: 'assumed a beef and potato stew' }], dropped: [] }
    : { items: [{ kind: 'drink', name: 'Long coffee, large', amount: '1 big cup', drink: { ml: 300, caffeineMg: 150, alcoholG: 0, kcal: 3 }, confidence: 'medium', note: 'assumed a double shot' }], dropped: [] },
  supplement: () => ({ name: 'Ashwagandha', what: 'an adaptogen herb', usualDose: '300–600 mg extract', timing: 'any regular time', evidence: 'moderate', uses: ['stress', 'sleep'], cautions: ['may raise thyroid hormone'], interactions: [{ with: 'psoriasis', verdict: 'caution', say: 'immune-stimulating; may worsen autoimmune conditions' }], sources: [{ title: 'NIH ODS', url: 'https://ods.od.nih.gov/factsheets/Ashwagandha-HealthProfessional/' }] }),
  digest: () => ({ greeting: 'Morning! Quiet night, two things worth a look.', items: [
    { type: 'study', title: 'Saffron and mood: new meta-analysis', text: 'Pooled trials found a small lift in mood at 30 mg.', source: { title: 'J Affect Disord 2026', url: 'https://example.org/saffron' } },
    { type: 'pattern', title: 'Afternoon dips', text: 'Your 4pm energy is lower on days with a big lunch.' },
    { type: 'protocol', title: 'Try a 14:00 caffeine cut-off', text: 'Two weeks, then we compare.', protocol: { name: 'Caffeine cut-off 14:00', how: 'No caffeine after 14:00', days: 14, measure: 'energy' } },
  ] }),
  questions: () => ({ questions: [{ id: 'q', text: 'Your energy dips around 4pm — big lunch today?', why: 'to see if lunch size explains the dip', options: ['Big', 'Normal', 'Skipped'], key: 'lunch_size', repeat: 'once', kind: 'tracking' }] }),
  // PLAN 67: the first round asks the app for data (as the worker relays it: the calls and the AI's raw turn); then it answers
  chat: (b) => (b.turn ? { reply: 'Hey! Your **afternoon energy** is the thing to watch:\n- the cut-off experiment will tell us\n- *one* coffee before noon', remember: [] }
    : { reply: '', remember: [], calls: CHAT_CALLS, turn: [{ role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'sig-1' }, ...CHAT_CALLS.map((c) => ({ type: 'tool_use', ...c }))] }] }),
};
// each call as the worker logs it (owner, 15 Oct: "i feel like u are waay underestimating cost") — a chat carrying the data summary
const logged = (i) => ({ at: Date.parse('2026-10-01T10:00:00') + i * 600_000, task: i % 2 ? 'chat' : 'questions', model: 'sonnet', in: 300, cached: 0, written: 11800, out: 1100, searches: 0, usd: 0.0414 });
const usage = (n) => ({ day: '2026-10-01', calls: n, dayUsd: n * 0.0414, month: '2026-10', monthUsd: n * 0.0414, byModel: { sonnet: n * 0.0414 }, recent: Array.from({ length: n }, (_, i) => logged(i)) });
const SALAMI = [['Salami', 380, 22, 1, 32], ['Salami', 400, 24, 1, 33], ['salami', 420, 25, 2, 35], ['Salami', 3900, 22, 1, 32]]
  .map(([name, kcal, p, c, f], i) => ({ id: `off:s${i}`, name, brand: `Brand ${i}`, per100: { kcal, p, c, f }, source: 'off' }));
const GOGOSI = [['Gogosi', 330, 6, 48, 13], ['Gogosi', 350, 7, 50, 14]].map(([name, kcal, p, c, f], i) => ({ id: `off:g${i}`, name, brand: `Shop ${i}`, per100: { kcal, p, c, f }, source: 'off' }));

(async () => {
  const b = await chromium.launch(); const errs = [];
  const check = (label, ok) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) process.exitCode = 1; };
  async function open(aiOn) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route('https://ubfvaewfdbmecowoeuni.supabase.co/**', handle);
    await ctx.route(/openfoodfacts\.org/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ hits: [] }) }));
    await ctx.route('**/api/food?**', (r) => { const q = new URL(r.request().url()).searchParams.get('q'); r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ foods: /salami/i.test(q) ? SALAMI : /gogos/i.test(q) ? GOGOSI : [], sources: { off: 'ok', usda: 'ok' } }) }); });
    await ctx.route('**/api/ai/usage**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ usage: usage(calls.length), cap: 50, on: aiOn }) }));
    await ctx.route('**/api/ai?**', (r) => {
      const body = r.request().postDataJSON();
      if (!aiOn) return r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'no-key', message: 'The AI is off.' }) });
      calls.push(body);
      if (!ANSWERS[body.task]) return r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"not in this test"}' });
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ answer: ANSWERS[body.task](body), usage: usage(calls.length), costUsd: 0.02, model: 'opus' }) });
    });
    const pg = await ctx.newPage();
    await pg.clock.install({ time: new Date(2026, 9, 1, 15, 0) });
    pg.on('dialog', (d) => d.accept());
    pg.on('pageerror', e => errs.push('pageerror: ' + e.message));
    pg.on('console', m => { if (m.type() === 'error' && !/ERR_CERT|fonts|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
    await pg.goto(APP + '#today');
    await pg.fill('input[type=email]', 'lukacsarnold9+healthtest@gmail.com'); await pg.fill('input[type=password]', 'secret123');
    await pg.getByRole('button', { name: 'Sign in' }).click(); await pg.waitForSelector('text=Settings');
    return { ctx, pg };
  }

  // last night, rated this morning: the morning read waits for the night (PLAN 255), and with it in it's written at 15:00
  const night = { id: 'sl-e2e', kind: 'sleep', at: new Date(2026, 9, 1, 7, 30).getTime(), rating: 7 };
  tables.entries.set(`u-test|${night.id}`, { user_id: 'u-test', id: night.id, kind: night.kind, at: new Date(night.at).toISOString(), data: night, deleted: false, updated_at: '2026-09-29T11:00:00.000Z' });
  try {
    const { ctx, pg } = await open(true);
    await pg.waitForTimeout(600);

    // Background: the morning read and today's questions are written on open (it's 15:00).
    check('morning read and questions were asked for', calls.some((c) => c.task === 'digest') && calls.some((c) => c.task === 'questions'));
    check('the context is a summary, not the raw log', /## About me[\s\S]*## Last 14 days/.test(calls.find((c) => c.task === 'digest').context) && !/"kind"/.test(calls.find((c) => c.task === 'digest').context));
    await pg.goto(APP + '#today'); await pg.waitForTimeout(200); await forYou(pg, 'morning');
    // owner, 15 Oct: "the morning read looks a bit too big on front page, its at least should be collapsable"
    const mrH = await pg.locator('.morning').evaluate((e) => Math.round(e.getBoundingClientRect().height));
    check(`Today: the morning read folded — its greeting and a line per item (${mrH} px)`, /Quiet night, two things worth a look[\s\S]*Saffron and mood/.test(await pg.locator('.morning').innerText()) && mrH < 240 && await pg.locator('.morning .mr-body').count() === 0 && await pg.locator('.morning.open').count() === 0);
    await pg.locator('.morning .mr-head').click();
    check('opened: a line per item with its kind, each folded', await pg.locator('.morning .mr-row').count() === 3 && await pg.locator('.morning .mr-body').count() === 0 && /TRY THIS/i.test(await pg.locator('.morning .mr-protocol .mr-kind').innerText()));
    await pg.locator('.morning .mr-row', { hasText: 'caffeine cut-off' }).click();
    await pg.locator('.morning').screenshot({ path: OUT + 'ai-morning-open.png' });
    await pg.locator('.morning').getByRole('button', { name: 'Try it for 14 days' }).click();
    check('a protocol becomes a running experiment', /Running — see Insights/.test(await pg.locator('.morning').innerText()));
    // no read brought questions today, so the cheap call did after 13:00 (PLAN 156); a tracking one says it comes back reworded
    await forYou(pg, 'questions'); // For you: the read is done, the question is next
    check('a quick question with tappable answers', /^Tracking/i.test(await pg.locator('.question h3').innerText()) && /big lunch today\?[\s\S]*Why: to see if lunch size explains the dip · comes back now and then, in new words/.test(await pg.locator('.question').innerText()));
    // owner, 15 Oct: "for questions make sure i can write custom reply"
    await pg.locator('.question .q-own input').fill('a huge kebab, then sleepy'); await pg.locator('.question .q-own').getByRole('button', { name: 'Send' }).click(); await pg.waitForTimeout(200);
    const own = await pg.evaluate(() => (JSON.parse(localStorage.getItem('healthos.v1:u-test') || '{}').entries || []).find((e) => e.kind === 'answer'));
    check(`answered in your own words: saved as said (${own && own.answer})`, own && own.answer === 'a huge kebab, then sleepy' && /big lunch/.test(own.question));
    check('answered → gone for today', await pg.locator('.question').count() === 0);
    // owner, 16 Oct: the ☀️ chat message "only says good morning, rest i can find in today window" — not posted any more
    check('the morning read stays on Today: no red number on the AI tab for it', await pg.locator('nav.tabs a[href="#ai"] .tabbadge').count() === 0);
    await pg.screenshot({ path: OUT + 'ai-today.png', fullPage: true });

    // Food: built-in, database median, then the AI for the rest.
    await pg.goto(APP + '#log/food');
    await pg.getByLabel('Type what you ate').fill('one small apple, 2 normal toast w butter, 2 slices of salami, zzz mystery stew');
    await pg.getByRole('button', { name: 'Add', exact: true }).click();
    await pg.waitForSelector('.bline:has-text("Mystery stew")', { timeout: 4000 });
    const lines = await pg.locator('.basket .bline .bname').allTextContents();
    check('apple, toast, butter from the built-in foods', /Apple/.test(lines[0]) && /Toast/.test(lines[1]) && /Butter/.test(lines[2]));
    check('salami: median of 3 products (the 3900 kcal label left out), 2 slices ≈ 25 g', lines.some((l) => /Salami.*median of 3 products · a slice ≈ 25 g/.test(l)));
    check('the rest asked the AI once, saved as an estimate', calls.filter((c) => c.task === 'describe').length === 1 && lines.some((l) => /Mystery stew.*AI estimate · assumed a beef and potato stew/.test(l)));
    await pg.screenshot({ path: OUT + 'ai-basket.png', fullPage: true });
    await pg.locator('.basket').getByRole('button', { name: /^Log / }).click(); await pg.waitForTimeout(150);
    await pg.getByLabel('Type what you ate').fill('zzz mystery stew'); await pg.getByRole('button', { name: 'Add', exact: true }).click(); await pg.waitForTimeout(300);
    check('typed again → found as your food, no second AI call', calls.filter((c) => c.task === 'describe').length === 1 && /Mystery stew/.test(await pg.locator('.basket').innerText()));
    await pg.locator('.basket .x').first().click();

    // owner, 15 Oct: "when i type a dish, and it does not have in the database, app should give me the option to choose
    // ai lookup and it asks the ai, which either looks up on net or just from knoweledge, getst the macros and a plate/serving size"
    check('a typed dish the lists didn\'t know was looked up (the AI may search the web)', calls.find((c) => c.task === 'describe').lookup === true);
    await pg.getByLabel('Search food').fill('pityoka leves'); await pg.waitForTimeout(500);
    const ask = pg.locator('.ask-ai');
    check(`searching offers "Ask the AI" (${(await ask.innerText().catch(() => '')).replace(/\s+/g, ' ')})`, /Ask the AI: “pityoka leves”/.test(await ask.innerText().catch(() => '')));
    await pg.locator('.card', { has: pg.getByLabel('Search food') }).screenshot({ path: OUT + 'ai-lookup-search.png' });
    let before = calls.length;
    await ask.click();
    await pg.waitForSelector('.bline:has-text("Pityókaleves")', { timeout: 4000 });
    const soup = (await pg.locator('.bline', { hasText: 'Pityókaleves' }).innerText()).replace(/\s+/g, ' ');
    check(`asked once, as a lookup; back as one bowl ≈ 220 kcal, an AI estimate (${soup})`, calls.length === before + 1 && calls.at(-1).lookup === true && calls.at(-1).text === 'pityoka leves' && /≈ 220 kcal · AI estimate · typical home recipe/.test(soup) && /1 bowl/.test(soup));
    await pg.locator('.basket .x').first().click();
    await pg.getByLabel('Search food').fill('pityó'); await pg.waitForTimeout(400);
    check('next time it\'s in Your foods, no AI call', /Pityókaleves/.test(await pg.locator('.list').first().innerText()) && calls.length === before + 1);
    // PLAN 236: the AI's estimate keeps fibre and the micronutrients with the food, for What's in it
    const kept = await pg.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('healthos.v1:')) { const f = (JSON.parse(localStorage.getItem(k)).foods || []).find((x) => x.name === 'Pityókaleves'); if (f) return f; } return null; });
    check(`the saved food keeps fibre and micronutrients (${JSON.stringify(kept && { fiber: kept.nutri?.fiber ?? kept.fiber, micro: kept.micro })})`, kept && kept.micro && kept.micro.magnesium === 14 && kept.micro.potassium === 260 && JSON.stringify(kept).includes('"fiber":1.3'));
    await pg.getByLabel('Search food').fill('');
    // the database's guess for a typed name can be swapped for the AI's
    await pg.getByLabel('Type what you ate').fill('2 gogosi'); await pg.getByRole('button', { name: 'Add', exact: true }).click();
    await pg.waitForSelector('.bline:has-text("median of 2 products")', { timeout: 4000 });
    const guess = pg.locator('.bline', { hasText: 'median of 2 products' });
    check('a database guess offers "Ask the AI instead"', await guess.getByRole('button', { name: /Ask the AI instead/ }).count() === 1);
    before = calls.length;
    await guess.getByRole('button', { name: /Ask the AI instead/ }).click();
    await pg.waitForSelector('.bline:has-text("Gogoașă")', { timeout: 4000 });
    const bl = await pg.locator('.basket .bline .bname').allTextContents();
    check(`…and it replaces the guess, same words asked (${bl.join(' | ')})`, bl.length === 1 && /Gogoașă cu cremă, Lidl.*AI estimate · Lidl bakery label/.test(bl[0]) && calls.length === before + 1 && calls.at(-1).text === '2 gogosi' && calls.at(-1).lookup === true);
    await pg.locator('.basket .x').first().click();

    // Drink by description → saved → my usual.
    await pg.goto(APP + '#log/drink');
    await pg.getByLabel('Describe a drink to the AI').fill('my usual: a long coffee, big cup');
    await pg.getByRole('button', { name: 'Ask AI' }).click();
    await pg.waitForSelector('.made');
    check('the AI made a drink: 150 mg, says what it assumed', /Long coffee, large[\s\S]*150 mg caffeine · AI estimate — assumed a double shot/.test(await pg.locator('.made').innerText()));
    await pg.getByRole('button', { name: 'Make it my usual' }).click();
    await pg.goto(APP + '#today'); await openCard(pg, 'caffeine'); await openCard(pg, 'caffeine');
    check('Today\'s one-tap button is now that coffee', await pg.getByRole('button', { name: '+ Long coffee, large' }).count() === 1);

    // A new supplement is looked up.
    await pg.goto(APP + '#settings');
    await pg.getByLabel('Conditions').fill('psoriasis'); await pg.getByLabel('Conditions').press('Enter');
    await pg.goto(APP + '#log/stack');
    await pg.getByRole('button', { name: '+ Add supplement' }).click();
    await pg.getByLabel('Name').fill('Ashwagandha'); await pg.getByRole('button', { name: 'Done' }).click();
    await pg.waitForSelector('text=AI: an adaptogen herb');
    const sup = calls.find((c) => c.task === 'supplement');
    check('looked up with About me in the context', sup && sup.name === 'Ashwagandha' && /psoriasis/.test(sup.context));
    await pg.getByRole('button', { name: /AI: an adaptogen herb/ }).click();
    check('shows dose, the psoriasis caution and its source', /300–600 mg[\s\S]*caution with psoriasis[\s\S]*NIH ODS/i.test(await pg.locator('.research').innerText()));
    await pg.screenshot({ path: OUT + 'ai-stack.png', fullPage: true });

    // Chat: the morning read isn't repeated in it; ask; it remembers.
    await pg.goto(APP + '#ai'); await pg.waitForTimeout(150);
    check('the morning read isn\'t repeated in the chat', !/☀️|Quiet night/.test(await pg.locator('.chat').innerText()));
    await pg.getByLabel('Message the AI').fill('what should I try?'); await pg.getByRole('button', { name: 'Send' }).click();
    await pg.waitForSelector('text=cut-off experiment will tell us');
    const chat = calls.find((c) => c.task === 'chat');
    check('chat starts with your message, with the context', chat.messages[0].role === 'user' && chat.messages[0].text === 'what should I try?' && /## My stack/.test(chat.context));
    check('…which has the morning read, so "ask me about it" still works', /## On Today right now[^\n]*\n- Morning read \(this morning\): Morning! Quiet night[\s\S]*\[study\] Saffron and mood: new meta-analysis: Pooled trials/.test(chat.context));
    check('the chat gets the slim overview, told to ask the tools (no journal or band nights)', /## Last 7 days/.test(chat.context) && /## Ask the app for more/.test(chat.context) && !/## Mood journal|## My nights/.test(chat.context) && !/## Ask the app/.test(calls.find((c) => c.task === 'digest').context));
    // PLAN 67: the app ran the AI's calls on its own data and sent back its turn untouched, then every result in one message
    const rounds = calls.filter((c) => c.task === 'chat'), back = rounds[1]?.turn ?? [];
    const results = back[1]?.content ?? [];
    check(`one message, two rounds; the second carries the AI's turn as it came (${rounds.length} calls)`, rounds.length === 2 && JSON.stringify(back[0]) === JSON.stringify({ role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'sig-1' }, ...CHAT_CALLS.map((c) => ({ type: 'tool_use', ...c }))] }) && rounds[1].context === rounds[0].context);
    check(`…and the app's answers, all in one message (${results.map((r) => r.content.split('\n')[0].slice(0, 60)).join(' | ')})`, back[1]?.role === 'user' && results.length === 3 && results.map((r) => r.tool_use_id).join() === 'tu1,tu2,tu3'
      && /"salami": 1 time on 1 day[\s\S]*food: Salami/.test(results[0].content) && /^Chart attached under your reply: Calories eaten, 2026-09-25 to 2026-10-01/.test(results[1].content) && results[2].content === 'Saved to memory.');
    const cc = pg.locator('.msg.assistant .chat-chart').last();
    check(`the chart is under the reply, drawn from the app's numbers (${await cc.locator('circle').count()} dot, ${(await cc.locator('figcaption').innerText().catch(() => '')).replace(/\s+/g, ' ')})`, await cc.count() === 1 && await cc.getAttribute('data-measure') === 'kcal' && /Calories this week/.test(await cc.locator('figcaption').innerText()) && await cc.locator('circle[data-partial]').count() === 1);
    check('and says what it looked at', /looked at your log, numbers over time/.test(await pg.locator('.msg.assistant').last().innerText()));
    // owner, 16 Oct: "Should add a time stamp for ai sendning messages"
    const stamps = await pg.locator('.msg.assistant .ts').allTextContents();
    check(`each AI message has its time (${stamps.join(', ')})`, stamps.length === await pg.locator('.msg.assistant').count() && stamps.every((t) => /^\d\d:\d\d$/.test(t)) && stamps.at(-1) === '15:00');
    await pg.locator('.msg.assistant').last().screenshot({ path: OUT + 'ai-chat-tools.png' });
    // owner, 15 Oct: "make sure it can make text bold, etc" — drawn, not shown as stars
    const md = await pg.locator('.msg.assistant .md').last().evaluate((e) => [e.querySelector('b')?.textContent, e.querySelectorAll('li').length, e.querySelector('i')?.textContent, e.textContent.includes('*')]).catch(() => null);
    check(`the reply's Markdown is drawn: bold, a 2-item list, italic, no stars left (${md})`, md && md[0] === 'afternoon energy' && md[1] === 2 && md[2] === 'one' && md[3] === false);
    await pg.screenshot({ path: OUT + 'ai-chat.png', fullPage: true });
    await pg.goto(APP + '#settings'); await pg.waitForTimeout(200);
    const card = await pg.locator('#ai').innerText();
    check('Settings: on, calls today, model choice with a monthly estimate', /AI\s*on/.test(card) && /Today \d+ of 50 calls/.test(card) && /Claude Opus 5\.5 · ≈ \$/.test(card));
    const lc = await pg.locator('.ai-calls').evaluate((e) => { e.open = true; return e.innerText; }).catch(() => '');
    check(`Settings: the last calls, each with its tokens and cost (${lc.split('\n').slice(1, 3).join(' / ')})`, /chat · Sonnet 5\.5\s*12\.1k in · 1\.1k out\s*\$0\.041/.test(lc) && /mostly your data summary/.test(lc));
    check('Settings: the estimate says it comes from your calls', /from your last \d+ calls?/.test(await pg.locator('#ai').innerText()));
    check('memory shows what it learned', /Usual coffee is a long coffee, big cup/.test(card));
    await pg.getByRole('button', { name: 'Forget Usual coffee is a long coffee, big cup' }).click();
    check('…and you can delete it', !/Usual coffee is a long coffee/.test(await pg.locator('#ai').innerText()));
    await pg.getByRole('button', { name: 'What the AI sees about me' }).click();
    check('"What the AI sees" shows the exact context', /## About me[\s\S]*psoriasis/.test(await pg.locator('.ctx').innerText()));
    await pg.screenshot({ path: OUT + 'ai-settings.png', fullPage: true });

    await pg.goto(APP + '#insights/week'); await pg.waitForTimeout(300);
    check('Insights lists the experiment', /Caffeine cut-off 14:00[\s\S]*Day 0 of 16/.test(await pg.locator('#experiments').innerText()));
    await ctx.close();

    // No key: the app says how to turn it on, and nothing breaks.
    const off = await open(false);
    await off.pg.goto(APP + '#ai'); await off.pg.waitForTimeout(200);
    check('AI off: the steps to add the key', /The AI is off[\s\S]*ANTHROPIC_API_KEY/i.test(await off.pg.locator('.ai-screen').innerText()));
    await off.pg.goto(APP + '#log/food'); await off.pg.waitForTimeout(100);
    check('AI off: no photo button', await off.pg.getByRole('button', { name: '📷 Photo' }).count() === 0);
    await off.ctx.close();
  } catch (e) { console.log('CRASH ' + e.message); process.exitCode = 1; }
  console.log('errors: ' + JSON.stringify(errs));
  await b.close();
})();
