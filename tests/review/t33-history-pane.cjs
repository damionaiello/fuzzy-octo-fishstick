// v4.10.0: a "📋 History" button at the top left of every pane, where OnePacs's blue history line
// was. Hover shows that pane's study history (current or prior), click keeps it open. The toolbar
// chip is off by default.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const rp = await ctx.newPage();
  const errs = [];
  rp.on('pageerror', (e) => errs.push('report: ' + e.message));
  await rp.goto(HOST + '/web/main/#report/777');
  await rp.evaluate(() => {
    const rows = [
      { id: 'a', cur: true, stamp: '12/17 09:15 CST', text: 'CT CHEST W CONTRAST', uid: '1.2.3.2', reasonForStudy: 'Cough and fever for 2 weeks' },
      { id: 'b', cur: false, stamp: '11/02 14:30 CST', text: 'CT CHEST WO CONTRAST', uid: '1.2.3.3', reasonForStudy: 'Old prior reason' },
    ];
    window.setRows(777, rows);
    const recOf = (r) => ({ data: r, getData: () => r, get: (k) => ({ studyInstanceUID: r.uid, studyLinkStatus: false, studyDescription: r.text })[k] });
    const grid = { getStore: () => ({ getRange: () => rows.map(recOf) }), getView: () => ({ findItemByChild: (el) => el && el.closest ? el.closest('tr') : null, getRecord: (tr) => { const r = rows.find((x) => tr && x.id === tr.dataset.id); return r ? recOf(r) : null; } }) };
    window.Ext = { ComponentQuery: { query: (x) => (x === 'priorsgrid' ? [grid] : []) } };
  });
  const vp = await ctx.newPage();
  vp.on('pageerror', (e) => errs.push(e.message));
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  await vp.evaluate(() => { window.__T.cfg.historyBtnShape = 'pill'; });   // v4.16.0: the tall outline is the default now (t38); this suite tests the small button
  await vp.evaluate(() => window.__mock.load(2, 1, 0, 'test')); await sleep(800);
  await vp.evaluate(() => {
    for (const en of window.cornerstone.getEnabledElements()) { const d = en.image.data, o = d.string; if (o('x0020000d') === '1.2.3.2') d.string = (t) => (t === 'x001021b0' ? 'Shortness of breath' : o(t)); }
    const ov = document.querySelector('.imageViewerViewportOverlay');
    const tl = document.createElement('div'); tl.className = 'topleft dicomTag'; tl.style.cssText = 'position:absolute;top:10px;left:12px;font:11px sans-serif';
    tl.innerHTML = '<div style="color:#4fb4ff">DOE^JOHN</div><div style="color:#4fb4ff">MRN 20125196</div><div style="color:#4fb4ff">Shortness of breath - acute onset (Hx) / Shortness of breath (DICOM Hx)</div>';   // v4.13.1: OnePacs draws the whole block in blue
    ov.appendChild(tl);
  });
  await sleep(3800);

  console.log('T33a one button per pane, top left, where the blue line was');
  const info = await vp.evaluate(() => {
    const panes = [...document.querySelectorAll('.imageViewerViewport')].map((p) => Element.prototype.getBoundingClientRect.call(p));
    const bs = [...document.querySelectorAll('[data-hist-btn]')].filter((b) => b.style.display !== 'none').map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, t: r.top, b: r.bottom, uid: b.dataset.uid, st: b.dataset.st, x: r.left + 20, y: r.top + r.height / 2 }; });
    const blue = [...document.querySelectorAll('.topleft div')].find((d) => /\(Hx\)/.test(d.textContent)).getBoundingClientRect();
    const mrn = [...document.querySelectorAll('.topleft div')].find((d) => /MRN/.test(d.textContent)).getBoundingClientRect();
    const chip = document.querySelector('[data-hist-chip]');
    return { panes, bs, blue: { l: blue.left, t: blue.top }, mrnB: mrn.bottom, chip: !!chip && chip.style.display !== 'none' };
  });
  R.check('T33a four panes, four History buttons', info.bs.length === 4, info.bs);
  R.check('T33a each button is in the top half of its own pane, at its left', info.bs.every((b) => info.panes.some((p) => b.l >= p.left && b.l < p.left + 80 && b.t >= p.top && b.b <= p.top + p.height / 2)), info);
  const b0 = info.bs.find((b) => Math.abs(b.l - info.blue.l) < 4 && Math.abs(b.t - info.blue.t) < 4);
  R.check('T33a pane 1\u2019s button sits where the hidden blue line was, under the name lines', !!b0 && b0.t >= info.mrnB - 1, { b: info.bs[0], blue: info.blue, mrnB: info.mrnB });
  R.check('T33a the toolbar chip is off by default', !info.chip);
  const lines = await vp.evaluate(() => [...document.querySelectorAll('.topleft div')].map((d) => d.textContent + '=' + getComputedStyle(d).visibility));
  R.check('T33a the blue name and ID lines stay visible; only the (Hx) line is hidden', lines.join('|') === 'DOE^JOHN=visible|MRN 20125196=visible|Shortness of breath - acute onset (Hx) / Shortness of breath (DICOM Hx)=hidden', lines);
  R.check('T33a the prior pane\u2019s button carries the prior\u2019s study', info.bs.some((b) => b.uid === '1.2.3.3'), info.bs.map((b) => b.uid));

  const box = () => vp.evaluate(() => { const b = document.querySelector('[data-hist-box]'); if (!b) return null; return { text: b.textContent, border: getComputedStyle(b).borderTopColor }; });
  const btn = (uid) => info.bs.find((b) => b.uid === uid);
  console.log('T33b hover the current pane\u2019s button');
  await vp.mouse.move(btn('1.2.3.2').x, btn('1.2.3.2').y); await sleep(1700);
  let bx = await box();
  R.check('T33b the name and ID are not in the box, and the (Hx) / (DICOM Hx) tags are dropped', bx && !/DOE|20125196|Hx\)/.test(bx.text), bx && bx.text);
  const secs = await vp.evaluate(() => { const t = (k) => [...document.querySelectorAll('[data-hist-box] [data-hist-item]')].filter((x) => x.dataset.histItem.includes(k)).map((x) => x.textContent).join('\n'); return { order: t('order'), images: t('dicom') }; });
  R.check('T33b "(Hx)" part gets the green (order) dot', /Shortness of breath - acute onset/.test(secs.order) && /Cough and fever/.test(secs.order), secs);
  R.check('T33b "(DICOM Hx)" part gets the blue (images) dot, once', (secs.images.match(/Shortness of breath/g) || []).length === 1 && !/acute/.test(secs.images), secs);
  R.check('T33b the box shows the current study\u2019s order and image history', bx && /Cough and fever/.test(bx.text) && /Shortness of breath/.test(bx.text) && !/Old prior/.test(bx.text), bx);
  await vp.mouse.move(900, 800); await sleep(800);
  R.check('T33b leaving closes it', !(await box()));

  console.log('T33c hover the prior pane\u2019s button');
  const pb = btn('1.2.3.3');
  await vp.mouse.move(pb.x, pb.y); await sleep(1700);
  bx = await box();
  R.check('T33c the box shows the prior\u2019s own history, marked PRIOR, purple border', bx && /Old prior reason/.test(bx.text) && /PRIOR/.test(bx.text) && !/Cough/.test(bx.text) && /191, 90, 242/.test(bx.border), bx);
  await vp.mouse.click(pb.x, pb.y); await sleep(300);
  await vp.mouse.move(900, 800); await sleep(800);
  R.check('T33c a click keeps it open', !!(await box()));
  await vp.evaluate(() => window.__mock.load(2, 0, 1, 'test')); await sleep(2600);
  R.check('T33c it closes when that pane switches to another study', !(await box()));
  R.check('T33c the button follows the pane\u2019s new study', await vp.evaluate(() => [...document.querySelectorAll('[data-hist-btn]')].filter((b) => b.dataset.uid === '1.2.3.3').length === 0));

  console.log('T33d the setting removes the buttons and shows the blue line again');
  await vp.evaluate(() => { window.__T.cfg.historyPaneBtn = false; }); await sleep(2000);
  const off = await vp.evaluate(() => ({ n: document.querySelectorAll('[data-hist-btn]').length, vis: getComputedStyle([...document.querySelectorAll('.topleft div')].find((d) => /\(Hx\)/.test(d.textContent))).visibility }));
  R.check('T33d buttons gone and blue line visible', off.n === 0 && off.vis === 'visible', off);
  R.check('T33 no page errors', errs.length === 0 && (await vp.evaluate(() => window.__errors.length)) === 0, errs.concat(await vp.evaluate(() => window.__errors)));
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
