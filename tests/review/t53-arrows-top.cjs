// T53 (v4.31.0): the series arrows can sit at the top of every pane instead, left and right of center
// (a setting; the right side stays the default). Same steps, same size slider, off the text up there.
// Set SHOT=/path/file.png to save a picture of the mock.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
(async () => {
  const R = results(); const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const vp = await ctx.newPage(); const errs = []; vp.on('pageerror', (e) => errs.push(e.message));
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789'); await sleep(3500);
  await vp.evaluate(() => { window.__mock.load(2, 1, 0, 'test'); });   // a prior in pane 3
  await vp.evaluate(() => {
    const put = (i, id, css, t) => { const m = document.createElement('div'); m.id = id; m.textContent = t; m.style.cssText = 'position:absolute;font:14px/16px sans-serif;color:#fff;' + css; document.querySelectorAll('.imageViewerViewportOverlay')[i].appendChild(m); };
    put(0, 'letter', 'top:6px;left:0;right:0;text-align:center', 'AHL');   // the image's own top letters, in a full-width line
    put(1, 'long', 'top:8px;left:12px;white-space:nowrap', 'A long line of the viewer’s own text that reaches under the left arrow');
  });
  await sleep(3500);
  const read = () => vp.evaluate(() => {
    const q = (r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height });
    const words = (id) => { const g = document.createRange(); g.selectNodeContents(document.getElementById(id)); return q(g.getBoundingClientRect()); };
    return { letter: words('letter'), long: words('long'),
      panes: [...document.querySelectorAll('.imageViewerViewport')].map((p) => q(Element.prototype.getBoundingClientRect.call(p))),
      navs: [...document.querySelectorAll('[data-series-nav]')].map((n) => ({ ...q(n.getBoundingClientRect()), prev: q(n.querySelector('[data-dir="-1"]').getBoundingClientRect()), next: q(n.querySelector('[data-dir="1"]').getBoundingClientRect()), label: getComputedStyle(n.querySelector('span')).display })) };
  });
  const mid = (q) => [(q.l + q.r) / 2, (q.t + q.b) / 2];
  const hit = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
  const inP = (n, p) => n.l >= p.l && n.r <= p.r && n.t >= p.t && n.b <= p.b;
  const shows = () => vp.evaluate(() => window.OHIF.viewerbase.layoutManager.viewportData.map((v) => v.seriesInstanceUid));
  const clickAt = async (q) => { await vp.mouse.move(...mid(q)); await vp.mouse.click(...mid(q)); await sleep(600); };
  let s = await read();
  const of = (i) => s.navs.find((n) => inP(n, s.panes[i]));
  R.check('T53a the right side stays the default', (await vp.evaluate(() => window.__T.cfg.seriesArrowsPlace)) === 'side' && s.navs.length === 4 && s.navs.every((n) => n.prev.b <= n.next.t), s.navs);
  const side0 = s.navs.map((n) => [n.l, n.t, n.w, n.h]).join();

  console.log('T53b the setting moves them to the top');
  const row = (k) => vp.evaluate((k) => { const T = window.__T; if (!document.querySelector('[data-prv-panel]')) T.togglePanel(); const f = document.querySelector('[data-prv-panel] input[type=search], [data-prv-panel] input[type=text]'); f.value = T.SETTINGS.flatMap((g) => g.items).find((i) => i.k === k).label; f.dispatchEvent(new Event('input', { bubbles: true })); }, k);
  const pick = async (i) => { await row('seriesArrowsPlace'); await sleep(300); await vp.evaluate((i) => { const x = [...document.querySelectorAll('[data-prv-panel] select')].find((y) => /Top, left/.test(y.textContent)); x.value = String(i); x.dispatchEvent(new Event('change', { bubbles: true })); }, i); await sleep(300); };
  const slide = async (v) => { await row('seriesArrowsSize'); await sleep(300); await vp.evaluate((v) => { const r = document.querySelector('[data-prv-panel] input[type=range]'); r.value = String(v); r.dispatchEvent(new Event('input', { bubbles: true })); }, v); await sleep(300); };
  await pick(1); s = await read();
  R.check('T53b a pair at the top of each pane, left and right of center', s.navs.length === 4 && [0, 1, 2, 3].every((i) => { const n = of(i), p = s.panes[i]; return n && n.prev.r < n.next.l && Math.abs((n.l + n.r) / 2 - (p.l + p.r) / 2) < 8 && n.t - p.t < p.h * 0.22; }), s);
  R.check('T53b no label in between, where the image has its own letters', s.navs.every((n) => n.label === 'none') && !hit(of(0).prev, s.letter) && !hit(of(0).next, s.letter), s);
  R.check('T53b a full-width line with short words does not push them down', of(0).t - s.panes[0].t < 14, [of(0).t, s.panes[0].t]);
  R.check('T53b off the viewer’s own text', !hit(of(1).prev, s.long) && !hit(of(1).next, s.long), [of(1), s.long]);
  const saved = await vp.evaluate(() => JSON.parse(localStorage.getItem('gm:onepacs-pan-revert-config')).seriesArrowsPlace);
  R.check('T53b saved for this user', saved === 'top', saved);
  if (process.env.SHOT) { await vp.evaluate(() => window.__T.togglePanel()); await sleep(300); await vp.screenshot({ path: process.env.SHOT }); }

  console.log('T53c the size slider works there too');
  const a0 = of(0).prev; await slide(140); s = await read(); const a1 = of(0).prev;
  R.check('T53c 140% = 1.4 times as large, still inside the pane', Math.abs(a1.w / a0.w - 1.4) < 0.05 && Math.abs(a1.h / a0.h - 1.4) < 0.05 && s.navs.every((n) => s.panes.some((p) => inP(n, p))), [a0, a1]);
  await slide(200); s = await read();
  R.check('T53c the largest stays inside every pane and off the text', s.navs.every((n) => s.panes.some((p) => inP(n, p))) && !hit(of(1).prev, s.long) && !hit(of(0).prev, s.letter) && !hit(of(0).next, s.letter), s);
  await slide(100); if (await vp.evaluate(() => !!document.querySelector('[data-prv-panel]'))) await vp.evaluate(() => window.__T.togglePanel());
  await sleep(300); s = await read();

  console.log('T53d they step like the side arrows');
  const st = await shows();
  const order = await vp.evaluate(() => { const T = window.__T; return T.swStepList(T.swStudies().find((x) => x.current)).map((x) => x.desc); });
  const nameOf = (id) => ['AX SOFT', 'AX LUNG', 'COR', 'SAG'][+id.split('.').pop()];
  await clickAt(of(0).next); let v = await shows();
  R.check('T53d right = next series, on its own pane', nameOf(v[0]) === order[order.indexOf('AX SOFT') + 1] && v[1] === st[1], { order, v });   // the linked prior may follow, as with the keys
  const p0 = of(0); s = await read();
  R.check('T53d it holds still under the pointer', of(0).t === p0.t && of(0).l === p0.l, [p0, of(0)]);
  await clickAt(of(0).prev); v = await shows();
  R.check('T53d left = the series before', v[0] === st[0], v);
  await clickAt(of(2).next); v = await shows();
  R.check('T53d on a prior: that pane steps and is selected', v[2] === '1.2.3.3.1' && v[0] === st[0] && (await vp.evaluate(() => window.Session.get('activeViewport'))) === 2, v);
  const c = mid(of(0));
  R.check('T53d the space between the arrows belongs to the image', await vp.evaluate(([x, y]) => !document.elementFromPoint(x, y).closest('[data-series-nav]'), c));

  console.log('T53e back to the right side');
  await vp.mouse.move(700, 440); await pick(0); await vp.evaluate(() => window.__T.navTick()); s = await read();
  R.check('T53e exactly where they were', s.navs.map((n) => [n.l, n.t, n.w, n.h]).join() === side0, [side0, s.navs]);
  R.check('T53 no page errors', errs.length === 0 && (await vp.evaluate(() => window.__errors.length)) === 0, errs);
  await browser.close(); process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
