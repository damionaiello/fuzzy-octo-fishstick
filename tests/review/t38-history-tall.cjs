// v4.16.0: the History button is a tall see-through outline with the word sideways, at the left edge
// of each pane at mid-height. No browser tooltip covers the History box, and in the series window
// the current study's modality icon is outlined in blue only when a history was found.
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
  await vp.evaluate(() => window.__mock.load(2, 1, 0, 'test')); await sleep(800);
  await vp.evaluate(() => {
    for (const en of window.cornerstone.getEnabledElements()) { const d = en.image.data, o = d.string; if (o('x0020000d') === '1.2.3.2') d.string = (t) => (t === 'x001021b0' ? 'Shortness of breath' : o(t)); }
    const ov = document.querySelector('.imageViewerViewportOverlay');
    const tl = document.createElement('div'); tl.className = 'topleft dicomTag'; tl.style.cssText = 'position:absolute;top:10px;left:12px;font:11px sans-serif';
    tl.innerHTML = '<div style="color:#4fb4ff">DOE^JOHN</div><div style="color:#4fb4ff">MRN 20125196</div><div style="color:#4fb4ff">Shortness of breath - acute onset (Hx) / Shortness of breath (DICOM Hx)</div>';   // v4.13.1: OnePacs draws the whole block in blue
    ov.appendChild(tl);
  });
  // The viewer's own side letter at the left edge, mid-height, on pane 1.
  await vp.evaluate(() => {
    const ov = document.querySelector('.imageViewerViewportOverlay');
    const m = document.createElement('div'); m.id = 'side'; m.textContent = 'R'; m.style.cssText = 'position:absolute;top:50%;left:6px;font:14px/16px sans-serif;color:#fff'; ov.appendChild(m);
  });
  await sleep(3800);

  console.log('T38a tall outline at the left edge of every pane');
  const read = () => vp.evaluate(() => {
    const q = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
    return { panes: [...document.querySelectorAll('.imageViewerViewport')].map((p) => q({ getBoundingClientRect: () => Element.prototype.getBoundingClientRect.call(p) })), side: q(document.getElementById('side')),
      bs: [...document.querySelectorAll('[data-hist-btn]')].map((b) => { const c = getComputedStyle(b); return { ...q(b), uid: b.dataset.uid, st: b.dataset.st, title: b.title, bg: c.backgroundColor, bd: c.borderTopColor, bw: c.borderTopWidth, wm: c.writingMode, rad: c.borderTopLeftRadius, text: b.textContent }; }) };
  });
  const i1 = await read();
  const paneOf = (b) => i1.panes.find((p) => b.l >= p.l && b.r <= p.r && b.t >= p.t && b.b <= p.b);
  R.check('T38a four panes, four buttons, each inside its own pane', i1.bs.length === 4 && new Set(i1.bs.map((b) => i1.panes.indexOf(paneOf(b)))).size === 4, i1);
  R.check('T38a tall and narrow, at the left edge', i1.bs.every((b) => b.h > b.w * 2.3 && b.w === 38 && b.h <= 154 && b.l - paneOf(b).l <= 6), i1.bs);
  R.check('T38a see-through, rounded, word sideways', i1.bs.every((b) => b.bg === 'rgba(0, 0, 0, 0)' && b.wm === 'vertical-rl' && parseFloat(b.rad) > 10 && b.text === 'History'), i1.bs);
  const b1 = i1.bs.find((b) => paneOf(b) === i1.panes[0]), rest = i1.bs.filter((b) => b !== b1);
  R.check('T38a centered at mid-height where nothing is in the way', rest.some((b) => { const p = paneOf(b); return Math.abs((b.t + b.b) / 2 - (p.t + p.h / 2)) < 3; }), i1);
  R.check('T38a it moves off the image\u2019s side letter', b1.b <= i1.side.t || b1.t >= i1.side.b, { b1, side: i1.side });
  const pill = await vp.evaluate(() => { const b = [...document.querySelectorAll('[data-imp-btn]')].find((x) => x.style.display !== 'none'); if (!b) return null; const r = b.getBoundingClientRect(); return { w: r.width, h: r.height, fs: getComputedStyle(b).fontSize }; });
  const hfs = await vp.evaluate(() => getComputedStyle(document.querySelector('[data-hist-btn]')).fontSize);
  R.check('T38a as large as the Impression button, same letter size', pill && i1.bs.every((b) => b.w >= pill.h - 2 && b.h >= pill.w - 4) && hfs === pill.fs, { pill, hfs, bs: i1.bs.map((b) => [b.w, b.h]) });
  const clash = await vp.evaluate(() => { const o = []; for (const h of document.querySelectorAll('[data-hist-btn]')) for (const m of document.querySelectorAll('[data-imp-btn]')) { if (m.style.display === 'none') continue; const a = h.getBoundingClientRect(), b = m.getBoundingClientRect(); if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) o.push([a.top, b.top]); } return o; });
  R.check('T38a it does not overlap an Impression button', clash.length === 0, clash);
  const cur = i1.bs.find((b) => b.uid === '1.2.3.2'), pri = i1.bs.find((b) => b.uid === '1.2.3.3');
  R.check('T38a blue on the current study, purple on the prior', /10, 132, 255/.test(cur.bd) && /191, 90, 242/.test(pri.bd), [cur, pri]);

  console.log('T38b hover: the box opens beside it, with no browser tooltip');
  await vp.mouse.move((pri.l + pri.r) / 2, (pri.t + pri.b) / 2); await sleep(1700);
  const bx = await vp.evaluate(() => { const b = document.querySelector('[data-hist-box]'); if (!b) return null; const r = b.getBoundingClientRect(); return { text: b.textContent, l: r.left, t: r.top, b: r.bottom, titled: b.querySelectorAll('[title]').length }; });
  R.check('T38b the prior\u2019s history opens to the right of the button', bx && /Old prior reason/.test(bx.text) && bx.l >= pri.r && bx.l - pri.r < 12, bx);
  R.check('T38b the pointer can travel sideways into the box', bx && bx.t <= (pri.t + pri.b) / 2 && bx.b >= (pri.t + pri.b) / 2 - 40, { bx, pri });
  const tips = await vp.evaluate(() => [...document.querySelectorAll('[data-hist-btn]')].filter((b) => b.closest('[title]')).length);
  R.check('T38b no tooltip on the buttons or in the box', tips === 0 && bx && bx.titled === 0, { tips, bx });

  const sz = await vp.evaluate(() => { const b = document.querySelector('[data-hist-box]'); return { w: b.getBoundingClientRect().width, fs: parseFloat(getComputedStyle(b).fontSize), item: parseFloat(getComputedStyle(b.querySelector('[data-hist-item]')).fontSize) }; });
  R.check('T38b the box is 10% wider than the Impression box, with 17 px text', sz.w >= 473 && sz.w <= 530 && sz.fs === 17 && sz.item === 17, sz);
  console.log('T38d View full history: the detailed version in the same box');
  const link = () => vp.evaluate(() => { const a = document.querySelector('[data-hist-box] [data-hist-more]'); if (!a) return null; const r = a.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: a.textContent, body: document.querySelector('[data-hist-body]').textContent }; });
  const labels = /FROM THE ORDER.*Reason for study.*Old prior reason.*FROM THE IMAGES/;
  let k = await link();
  R.check('T38d the short box has the link and no labels', k && k.text === 'View full history' && !/FROM THE|Reason for study/.test(k.body), k);
  await vp.mouse.move(k.x, k.y); await vp.mouse.click(k.x, k.y); await sleep(300);
  k = await link();
  R.check('T38d a click shows sources and field names', k && k.text === 'Show less' && labels.test(k.body), k);
  await vp.mouse.move(900, 800); await sleep(900);
  k = await link();
  R.check('T38d it stays open while it is read', k && labels.test(k.body), k);
  await vp.mouse.click(k.x, k.y); await sleep(300);
  k = await link();
  R.check('T38d Show less goes back to the dot list', k && k.text === 'View full history' && !/FROM THE/.test(k.body), k);
  await vp.keyboard.press('Escape');
  await vp.mouse.move(900, 800); await sleep(800);

  console.log('T38c series window: blue outline only with a history, no tooltip on the icon');
  const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
  pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
  await sleep(4500);
  const marks = () => pop.evaluate(() => [...document.querySelectorAll('.study[data-key]')].map((n) => { const m = n.querySelector('.mod'); return { cur: n.classList.contains('cur'), out: m.style.outlineStyle === 'solid' ? m.style.outlineColor : '', tip: !!m.closest('[title]') }; }));
  let m = await marks();
  R.check('T38c the current study\u2019s icon is outlined in blue', m.length > 1 && m.some((x) => x.cur && /10, 132, 255/.test(x.out)), m);
  R.check('T38c priors do not get the blue outline', m.filter((x) => !x.cur).every((x) => !x.out), m);
  R.check('T38c no browser tooltip on any icon', m.every((x) => !x.tip), m);
  // Same study, now with nothing on the order and nothing in the images.
  await rp.close();
  await vp.evaluate(() => {
    for (const en of window.cornerstone.getEnabledElements()) { const d = en.image.data, o = d.string; d.string = (t) => (t === 'x001021b0' ? undefined : o(t)); }
    for (const d of document.querySelectorAll('.topleft div')) if (/\(Hx\)/.test(d.textContent)) d.remove();
    window.__T.HIST.order.clear(); window.__T.HIST.cnt.clear();
  });
  await sleep(7500);
  m = await marks();
  R.check('T38c no history: no outline', m.length > 1 && m.every((x) => !x.out), m);
  const gray = await read();
  R.check('T38c no history: the pane button turns gray', gray.bs.filter((b) => b.uid === '1.2.3.2').every((b) => /150, 150, 150/.test(b.bd)), gray.bs);
  R.check('T38 no page errors', errs.length === 0 && (await vp.evaluate(() => window.__errors.length)) === 0, errs.concat(await vp.evaluate(() => window.__errors)));
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
