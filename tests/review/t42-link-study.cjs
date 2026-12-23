// v4.19.0: linking a study on the report from the series window. The 🔗 on a prior's row opens a
// panel; "Link on the report" presses OnePacs's Link Study icon for that study UID, OnePacs's
// warning is repeated with its own buttons and never answered by the script, and nothing is ever
// unlinked. The warning here is a made-up ExtJS-style window: the real one's wording is OnePacs's.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2], shots = process.argv[3];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const Y = { id: 'Y', stamp: '12/17 09:15 CST', text: 'CT - CT CHEST W CONTRAST', uid: '1.2.3.2', cur: true };
const P = { id: 'P', stamp: '11/02 14:30 CST', text: 'CT - CT CHEST WO CONTRAST', uid: '1.2.3.3', link: 'unlinked' };
const Q = { id: 'Q', stamp: '10/05 11:11 CST', text: 'CR - XR CHEST 2 VIEWS', uid: '1.2.3.4', link: 'unlinked' };

// Runs in the reporting page: the link icon opens a warning; its first button links.
const fakeLink = () => {
  window.__presses = []; window.__answers = []; window.__mode = 'warn';
  const redraw = () => window.setRows(window.__report, window.__rows);
  window.__warn = (text, labels, run, extra) => {
    const w = document.createElement('div'); w.className = 'x-window x-message-box';
    w.style.cssText = 'position:fixed;left:200px;top:150px;width:360px;background:#eee;padding:8px';
    w.innerHTML = '<div class="x-window-header"><span>Link Studies</span><div class="x-tool" role="button">x</div></div><div class="x-window-body"></div><div class="tb"></div>';
    w.querySelector('.x-window-body').textContent = text;
    if (extra) w.querySelector('.x-window-body').insertAdjacentHTML('beforeend', extra);
    labels.forEach((l) => { const b = document.createElement('a'); b.className = 'x-btn'; b.setAttribute('role', 'button'); b.innerHTML = '<span class="x-btn-inner"></span>'; b.firstChild.textContent = l; b.addEventListener('click', () => { window.__answers.push(l); w.remove(); run(l); }); w.querySelector('.tb').appendChild(b); });
    document.body.appendChild(w);
  };
  document.addEventListener('click', (e) => {
    const i = e.target.closest && e.target.closest('.x-action-col-7'); if (!i) return;
    const r = window.__rows.find((x) => x.id === i.closest('tr').dataset.id);
    window.__presses.push(r.id);
    const link = () => { r.link = 'linked'; redraw(); };
    if (window.__mode === 'none') return;
    if (window.__mode === 'direct') return link();
    if (window.__mode === 'form') return window.__warn('Reason for linking?', ['OK'], link, '<input type="text" style="width:80px">');
    window.__warn('These studies will share one report.\nLink them?', ['Yes', 'No'], (l) => {
      if (l !== 'Yes') return;
      if (window.__mode === 'two') return window.__warn('The other study is assigned to another reader. Continue?', ['Continue', 'Cancel'], (m) => { if (m === 'Continue') link(); });
      link();
    });
  });
};

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const errs = [];
  const openReport = async () => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push('report: ' + e.message)); await p.goto(HOST + '/web/main/#report/2002'); await p.evaluate(fakeLink); return p; };
  const rp = await openReport();
  const setRows = (rows, pg) => (pg || rp).evaluate((rows) => { window.useExtRecords(); window.setRows(2002, rows); }, rows.map((r) => Object.assign({}, r)));
  const mode = (m) => rp.evaluate((m) => { window.__mode = m; window.__presses = []; window.__answers = []; document.querySelectorAll('.x-window').forEach((w) => w.remove()); }, m);
  const did = () => rp.evaluate(() => ({ presses: window.__presses, answers: window.__answers, open: document.querySelectorAll('.x-window').length, rows: window.__rows.map((r) => r.id + ':' + (r.link || '')) }));
  await setRows([Y, P, Q]);
  const vp = await ctx.newPage();
  vp.on('pageerror', (e) => errs.push(e.message));
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3000);
  const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
  pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
  await pop.setViewportSize({ width: 1100, height: 800 });
  await sleep(3000);
  const panel = () => pop.evaluate(() => { const b = document.querySelector('[data-link-panel]'); return b ? { text: b.innerText.replace(/\s+/g, ' '), warn: (b.querySelector('.w') || {}).innerText || '', btns: [...b.querySelectorAll('button')].map((x) => x.textContent), focus: b.contains(document.activeElement) } : null; });
  const open = async (i) => { await pop.evaluate(() => { const x = document.querySelector('[data-link-panel] .x'); if (x) x.click(); }); await (await pop.$$('.study[data-key]'))[i].hover(); await (await pop.$$('.study[data-key] .lkb'))[i].click(); await sleep(150); };
  const press = async (label, ms) => { await pop.locator('[data-link-panel] button', { hasText: label }).first().click(); await sleep(ms || 1800); };
  const shot = async (n) => { if (shots) await pop.screenshot({ path: shots + '/' + n + '.png' }); };
  let p, d;

  console.log('T42a opening the panel does nothing on the report');
  await open(1); p = await panel(); d = await did(); await shot('1-panel');
  R.check('T42a the panel names both studies and offers to link', p && /CT CHEST WO CONTRAST/.test(p.text) && /CT CHEST W CONTRAST/.test(p.text) && p.btns[0] === 'Link on the report', p);
  R.check('T42a nothing was pressed yet', d.presses.length === 0, d);

  console.log('T42b the warning is repeated and waits');
  await press('Link on the report'); p = await panel(); d = await did(); await shot('2-warning');
  R.check('T42b the icon of that study was pressed once', d.presses.join() === 'P', d);
  R.check('T42b OnePacs\u2019s own words and buttons are shown', p && /share one report/.test(p.warn) && p.btns.join() === 'Yes,No', p);
  R.check('T42b no button has the keyboard, so Enter or Space can\u2019t answer', p && !p.focus, p);
  await pop.keyboard.press('Enter'); await sleep(4000); d = await did();
  R.check('T42b left alone, the warning is not answered', d.answers.length === 0 && d.open === 1, d);
  await press('No', 7600); p = await panel(); d = await did();
  R.check('T42b "No" is pressed there and the study stays not linked', d.answers.join() === 'No' && d.rows[1] === 'P:unlinked' && /still shows the study as not linked/.test(p.text), { p, d });

  console.log('T42c "Yes" links it and it turns blue');
  await mode('warn'); await open(1); await press('Link on the report'); await press('Yes', 1200); p = await panel(); d = await did(); await shot('3-linked');
  R.check('T42c linked in OnePacs, one press, one answer', d.presses.join() === 'P' && d.answers.join() === 'Yes' && d.rows[1] === 'P:linked', d);
  R.check('T42c the panel says so', p && /Linked on the report/.test(p.text), p);
  await sleep(2500);
  R.check('T42c the row reads LINKED and the panel closed', await pop.evaluate(() => /LINKED/.test(document.querySelectorAll('.study[data-key]')[1].innerText) && !document.querySelector('[data-link-panel]')));

  console.log('T42d an already linked study is never pressed (the same icon unlinks)');
  await mode('direct'); await open(1); p = await panel();
  R.check('T42d no link button', p && /Already linked/.test(p.text) && !p.btns.includes('Link on the report'), p);
  await vp.evaluate(() => { const T = window.__T; T.swLinkRun({ prior: { uid: '1.2.3.3' }, current: { uid: '1.2.3.2' } }, (m) => { window.__m = m; }); }); await sleep(1500); d = await did();
  R.check('T42d asked anyway, the report answers "linked" without a press', d.presses.length === 0 && await vp.evaluate(() => window.__m.state) === 'linked', d);

  console.log('T42e two warnings in a row, and one that needs typing');
  await setRows([Y, P, Q]); await mode('two'); await sleep(2500);
  await open(2); await press('Link on the report'); await press('Yes'); p = await panel();
  R.check('T42e the second warning is shown too', p && /another reader/.test(p.warn) && p.btns.join() === 'Continue,Cancel', p);
  await press('Continue', 1200); d = await did();
  R.check('T42e linked the chosen study only', d.presses.join() === 'Q' && d.rows.join() === 'Y:,P:unlinked,Q:linked', d);
  await setRows([Y, P, Q]); await mode('form'); await sleep(2500);
  await open(1); await press('Link on the report'); p = await panel(); d = await did();
  R.check('T42e a warning with a box is left to the reporting window', p && /answered in the reporting window/.test(p.text) && d.answers.length === 0 && d.open === 1, { p, d });

  console.log('T42f a warning that changed is not answered with the old choice');
  await mode('warn'); await sleep(300); await open(1); await press('Link on the report');
  await rp.evaluate(() => { document.querySelector('.x-window-body').textContent = 'Something else entirely. Go on?'; });
  await pop.locator('[data-link-panel] button', { hasText: 'Yes' }).click(); await sleep(1200); d = await did(); p = await panel();
  R.check('T42f nothing pressed', d.answers.length === 0 && d.open === 1, d);
  R.check('T42f the new wording is shown', p && /Something else entirely/.test(p.warn), p);

  console.log('T42g the wrong report, a missing study, no reaction');
  await mode('warn'); await sleep(200);
  await setRows([Object.assign({}, Y, { cur: false, link: 'unlinked' }), P, Object.assign({}, Q, { cur: true, link: null })]); await sleep(300);
  await open(1); await press('Link on the report'); p = await panel(); d = await did();
  R.check('T42g the report of another study of the patient is refused', d.presses.length === 0 && /another study/.test(p.text), { p, d });
  await setRows([Y, Q]); await open(1); await press('Link on the report'); p = await panel();
  R.check('T42g a study not in Study History is refused', /not in the report/.test(p.text), p);
  await setRows([Y, P, Q]); await mode('none'); await open(1); await press('Link on the report', 8500); p = await panel();
  R.check('T42g no reaction is reported, not called linked', /did not react/.test(p.text), p);

  console.log('T42h two windows on one report: the icon is pressed once');
  await mode('direct'); const rp2 = await openReport(); await setRows([Y, P, Q], rp2); await rp2.evaluate(() => { window.__mode = 'direct'; });
  await open(1); await press('Link on the report'); const n2 = await rp2.evaluate(() => window.__presses.length); d = await did();
  R.check('T42h one press in total', d.presses.length + n2 === 1, { d, n2 });
  await rp2.close();

  console.log('T42j v4.25.2: the icon is grayed out until the study is ticked as a comparison');
  await mode('warn'); await setRows([Y, P, Q]); await sleep(2500);   // the pop-out hears that P is no longer linked
  // This page grays the link icon out on every row whose comparison folder is off, as OnePacs does.
  await rp.evaluate(() => {
    const paint = () => document.querySelectorAll('#hist tr').forEach((tr) => { const i = tr.querySelector('.x-action-col-7'), r = window.__rows.find((x) => x.id === tr.dataset.id); if (i && r) i.classList.toggle('x-item-disabled', !r.on && !window.__free || !!window.__stuck); });
    window.__grayT = setInterval(paint, 150); paint(); window.__clicks.length = 0;
    document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('.x-item-disabled')) e.stopImmediatePropagation(); }, true);
    document.head.insertAdjacentHTML('beforeend', '<style>.x-action-col-7{width:14px;height:14px}</style>');
  });
  const ticks = () => rp.evaluate(() => window.__clicks.map((c) => c.prior + ':' + c.nowOn).join());
  await sleep(300); await open(1);
  R.check('T42j opening the panel ticks nothing', (await ticks()) === '');
  await press('Link on the report', 2600); p = await panel(); d = await did();
  R.check('T42j ticked once, then the link icon pressed once, and the warning is shown', (await ticks()) === 'P:true' && d.presses.join() === 'P' && p && p.btns.join() === 'Yes,No', { t: await ticks(), p, d });
  await press('No', 7600); p = await panel();
  R.check('T42j after "No" the panel says it stays ticked as a comparison', /now ticked as a comparison/.test(p.text) && (await ticks()) === 'P:true', p);
  await press('Try again', 2000); await press('Yes', 1200); d = await did();
  R.check('T42j linked, without another tick', d.rows[1] === 'P:linked' && (await ticks()) === 'P:true', d);
  await rp.evaluate(() => { window.__stuck = true; window.__presses = []; }); await sleep(300);
  await open(2); await press('Link on the report', 7600); p = await panel(); d = await did();
  R.check('T42j an icon that stays gray is reported, never pressed', /kept its link icon grayed out/.test(p.text) && d.presses.length === 0, { p, d });
  await rp.evaluate(() => clearInterval(window.__grayT));

  console.log('T42i the switch off keeps the old color-only button');
  await setRows([Y, P, Q]); await mode('direct'); await sleep(2500);
  await vp.evaluate(() => { window.__T.cfg.reportLink = false; });
  await open(2); d = await did();
  R.check('T42i no panel, blue here only', !(await panel()) && d.presses.length === 0 && await pop.evaluate(() => document.querySelectorAll('.study[data-key]')[2].classList.contains('lnk')), d);
  R.check('T42 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
