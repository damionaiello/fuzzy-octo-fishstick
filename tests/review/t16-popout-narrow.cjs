// v3.89.2: the series pop-out fits any width. Nothing runs off the right edge when the window is made narrow:
// below 560 px the study list sits above the cards. v4.0.0: the four layout buttons stay in one column on the
// map's LEFT at every width (labels drop to icon + key when narrow), so they never cost a row of thumbnails.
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
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
  pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
  await sleep(2000);
  await pop.evaluate(() => { [...document.querySelectorAll('#list .study')].slice(1).forEach((x) => x.click()); });
  await sleep(1500);
  const measure = () => pop.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    // Text clipped on purpose by an ellipsis parent doesn't count.
    const clippedByParent = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.overflowX !== 'visible' && p.getBoundingClientRect().right <= W + 1) return true; } return false; };
    const over = [...document.querySelectorAll('body *')].filter((e) => vis(e) && e.getBoundingClientRect().right > W + 1 && !clippedByParent(e))
      .map((e) => (e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0]));
    const btns = [...document.querySelectorAll('#qlay button')].filter(vis);
    const map = document.querySelector('#mapwrap canvas, #mapwrap svg, #map');
    const dates = [...document.querySelectorAll('.strip .h .d')].filter(vis);
    return {
      W, scrollW: document.documentElement.scrollWidth, over: [...new Set(over)].slice(0, 8),
      btns: btns.length, btnsIn: btns.every((b) => { const r = b.getBoundingClientRect(); return r.left >= -1 && r.right <= W + 1; }),
      mapIn: !map || map.getBoundingClientRect().right <= W + 1,
      dates: dates.length, datesIn: dates.every((d) => d.getBoundingClientRect().right <= W + 1),
      narrow: document.body.classList.contains('mapnarrow'),
      // v4.0.0: every button left of the map, stacked top to bottom, none below the map's bottom edge
      leftOfMap: (() => { const m = document.querySelector('#map').getBoundingClientRect(); return btns.every((b) => b.getBoundingClientRect().right <= m.left + 1); })(),
      centered: (() => { const m = document.querySelector('#map').getBoundingClientRect(), w = document.querySelector('#mapwrap').getBoundingClientRect(); return Math.abs((m.left + m.right) / 2 - (w.left + w.right) / 2) <= 2; })(),
      stacked: btns.every((b, i) => !i || b.getBoundingClientRect().top >= btns[i - 1].getBoundingClientRect().bottom - 1),
      noRow: (() => { const m = document.querySelector('#map').getBoundingClientRect(); return btns.every((b) => b.getBoundingClientRect().bottom <= m.bottom + 1 && b.getBoundingClientRect().top >= m.top - 1); })(),
    };
  });
  const widths = [1100, 800, 600, 450, 320, 200];
  const seen = {};
  for (const w of widths) {
    await pop.setViewportSize({ width: w, height: 900 }); await sleep(900);
    const m = await measure(); seen[w] = m;
    console.log('T16 at ' + w + ' px');
    R.check('T16 ' + w + ' px: page is no wider than the window', m.scrollW <= m.W + 1, m);
    R.check('T16 ' + w + ' px: nothing runs off the right edge', m.over.length === 0 || (w <= 200 && m.over.every((x) => /tag/.test(x))), m.over);
    R.check('T16 ' + w + ' px: layout buttons inside the window', m.btns > 0 && m.btnsIn, m);
    R.check('T16 ' + w + ' px: all four layout buttons in one column left of the map', m.btns === 4 && m.leftOfMap && m.stacked && m.noRow, m);
    R.check('T16 ' + w + ' px: map and card dates inside the window', m.mapIn && m.dates > 0 && m.datesIn, m);
  }
  R.check('T16 the pane map stays centered in a wide window', seen[1100].centered && seen[800].centered, [seen[1100], seen[800]]);
  R.check('T16 wide window keeps the buttons beside the map', !seen[1100].narrow, seen[1100]);
  R.check('T16 narrow window switches the buttons to icon + key only', seen[320].narrow && seen[200].narrow, seen[320]);
  if (process.env.SHOTS) {
    for (const w of [1100, 800, 450]) { await pop.setViewportSize({ width: w, height: 760 }); await sleep(900); await pop.screenshot({ path: process.env.SHOTS + '/layout-buttons-left-v4.0.0-' + w + '.png' }); }
  }
  await pop.setViewportSize({ width: 1100, height: 900 }); await sleep(900);
  const back = await measure();
  // v4.1.0: each of the four spaces can show any button or stay blank (gear panel > Series window > Layout buttons).
  const before = await pop.evaluate(() => [...document.querySelectorAll('#qlay > *')].map((e) => ({ g: e.dataset.g || 'blank', top: Math.round(e.getBoundingClientRect().top) })));
  await vp.evaluate(() => { window.__T.cfg.swQBtn3 = ''; window.__T.cfg.swQBtn4 = 'c'; window.__T.swQlayBuild(); });
  await sleep(500);
  const slots = await pop.evaluate(() => [...document.querySelectorAll('#qlay > *')].map((e) => ({ g: e.dataset.g || 'blank', top: Math.round(e.getBoundingClientRect().top), h: Math.round(e.getBoundingClientRect().height) })));
  R.check('T16 default spaces read 1×2, 2×2, 4×2, Split', before.map((x) => x.g).join() === '1,2,8,c', before);
  R.check('T16 a blank third space keeps its room: Split stays in the fourth spot', slots.map((x) => x.g).join() === '1,2,blank,c' && slots[2].h >= 40 && Math.abs(slots[3].top - before[3].top) <= 2, { before, slots });
  if (process.env.SHOTS) await pop.screenshot({ path: process.env.SHOTS + '/layout-buttons-blank-space-v4.1.0.png', clip: { x: 0, y: 0, width: 1100, height: 320 } });
  await pop.click('#qlay button[data-g="c"]'); await sleep(1200);
  R.check('T16 a rebuilt button still works (Split turns on)', await pop.evaluate(() => document.querySelector('#qlay button[data-g="c"]').classList.contains('on')), null);
  await pop.click('#qlay button[data-g="c"]'); await sleep(1200);
  await vp.evaluate(() => { window.__T.cfg.swQBtn3 = '8'; window.__T.swQlayBuild(); });
  await sleep(500);
  R.check('T16 widening again restores the side buttons', !back.narrow && back.scrollW <= back.W + 1, back);
  R.check('T16 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
