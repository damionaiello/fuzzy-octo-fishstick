// v3.94.0: the Impression button on a prior pane is a large pill and sits bottom LEFT by default, just above
// OnePacs's own text in that corner. Settings choose the corner (left / right) and the shape (square box / large pill / small pill).
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const vp = await ctx.newPage();
  const errs = [];
  vp.on('pageerror', (e) => errs.push(e.message));
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(4000);
  await vp.evaluate(() => { window.__mock.load(2, 1, 0, 'test'); window.__mock.load(3, 1, 1, 'test'); });   // two panes show a prior
  await sleep(3500);
  const snap = () => vp.evaluate(() => [...document.querySelectorAll('[data-imp-btn]')].map((b) => {
    const r = b.getBoundingClientRect();
    const p = [...document.querySelectorAll('.imageViewerViewport')].map((e) => e.getBoundingClientRect()).find((q) => r.left >= q.left && r.right <= q.right && r.top >= q.top && r.bottom <= q.bottom);
    const own = p && [...document.querySelectorAll('.bottomleft')].map((e) => e.getBoundingClientRect()).find((q) => q.left >= p.left && q.right <= p.right && q.top >= p.top && q.bottom <= p.bottom);
    return { inPane: !!p, h: Math.round(r.height), fromLeft: p && Math.round(r.left - p.left), fromRight: p && Math.round(p.right - r.right), overText: own ? !(r.bottom <= own.top || r.top >= own.bottom || r.right <= own.left || r.left >= own.right) : null, font: parseFloat(getComputedStyle(b).fontSize) };
  }));

  console.log('T20a bottom left and the large pill by default');
  let s = await snap();
  R.check('T20a one button per prior pane, none on the current study', s.length === 2 && s.every((b) => b.inPane), s);
  R.check('T20a the button is on the left side of its pane', s.every((b) => b.fromLeft < 60 && b.fromRight > 200), s);
  R.check('T20a the button is the large pill', s.every((b) => b.font >= 15 && b.h >= 30 && b.h < 40), s);
  R.check('T20a the button does not cover OnePacs\u2019s own corner text', s.every((b) => b.overText === false), s);

  console.log('T20b hovering opens the box above the button, lined up with its left edge');
  {
    const b = await vp.$('[data-imp-btn]'); await b.hover(); await sleep(900);
    const g = await vp.evaluate(() => { const x = document.querySelector('[data-imp-box]'), b = document.querySelector('[data-imp-btn]'); if (!x) return null; const r = x.getBoundingClientRect(), a = b.getBoundingClientRect(); return { dx: Math.round(r.left - a.left), gap: Math.round(a.top - r.bottom) }; });
    R.check('T20b the box opened on hover', !!g, g);
    const fs1 = await vp.evaluate(() => { const b = document.querySelector('[data-imp-box] [data-imp-body]'); return b ? getComputedStyle(b).fontSize : null; });
    R.check('T20b the text is 17 px, as in the History box', fs1 === '17px', fs1);
    R.check('T20b the box sits just above the button, left edges aligned', g && Math.abs(g.dx) <= 2 && g.gap >= 0 && g.gap <= 12, g);
    await vp.mouse.move(5, 5); await sleep(900);
    R.check('T20b the box goes away after the pointer leaves', !(await vp.$('[data-imp-box]')));
  }

  console.log('T20c the settings move it to the right and make it small');
  await vp.evaluate(() => { window.__T.cfg.impressionSide = 'right'; window.__T.cfg.impressionBtnSize = 'small'; });
  await sleep(3200);
  s = await snap();
  R.check('T20c the button is on the right side of its pane', s.length === 2 && s.every((b) => b.fromRight < 60 && b.fromLeft > 200), s);
  R.check('T20c the button is the small size', s.every((b) => b.font <= 12.5 && b.h <= 24), s);
  {
    const b = await vp.$('[data-imp-btn]'); await b.hover(); await sleep(900);
    const g = await vp.evaluate(() => { const x = document.querySelector('[data-imp-box]'), b = document.querySelector('[data-imp-btn]'); if (!x) return null; const r = x.getBoundingClientRect(), a = b.getBoundingClientRect(); return { dx: Math.round(r.right - a.right) }; });
    R.check('T20c on the right the box lines up with the button\u2019s right edge', g && Math.abs(g.dx) <= 2, g);
    await vp.mouse.move(5, 5); await sleep(700);
  }
  console.log('T20d the square box shape');
  await vp.evaluate(() => { window.__T.cfg.impressionSide = 'left'; window.__T.cfg.impressionBtnSize = 'square'; });
  await sleep(3200);
  {
    const q = await vp.evaluate(() => [...document.querySelectorAll('[data-imp-btn]')].map((b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; }));
    s = await snap();
    R.check('T20d the button is a square-ish box', q.length === 2 && q.every((b) => b.h >= 60 && b.w / b.h < 1.6), q);
    R.check('T20d it sits bottom left, clear of OnePacs\u2019s corner text', s.every((b) => b.fromLeft < 60 && b.overText === false), s);
    await vp.evaluate(() => { window.__T.cfg.impressionBtnSize = 'large'; });
    await sleep(3200);
    const q2 = await vp.evaluate(() => [...document.querySelectorAll('[data-imp-btn]')].map((b) => Math.round(b.getBoundingClientRect().height)));
    R.check('T20d switching back to the pill restores its size', q2.every((h) => h < 40), q2);
  }
  R.check('T20 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
