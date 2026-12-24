// T45 (v4.23.0): outline up/down arrows inside the right edge of every pane step that pane's series
// like Page Up/Down, without the keyboard. They stay off the text and side letter, let drags that
// start elsewhere through, pass the wheel on to the image, and go away with their setting.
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
  await vp.evaluate(() => {   // the viewer's own side letter at the right edge, mid-height, on pane 1
    const m = document.createElement('div'); m.id = 'side'; m.textContent = 'L'; m.style.cssText = 'position:absolute;top:50%;right:40px;font:14px/16px sans-serif;color:#fff';
    document.querySelector('.imageViewerViewportOverlay').appendChild(m);
  });
  await sleep(3500);
  const read = () => vp.evaluate(() => {
    const q = (r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom, h: r.height });
    return { side: q(document.getElementById('side').getBoundingClientRect()),
      panes: [...document.querySelectorAll('.imageViewerViewport')].map((p) => q(Element.prototype.getBoundingClientRect.call(p))),
      navs: [...document.querySelectorAll('[data-series-nav]')].map((n) => ({ ...q(n.getBoundingClientRect()), color: getComputedStyle(n).color, text: n.textContent, fill: getComputedStyle(n.querySelector('path')).fill, titled: !!n.querySelector('[title]'),
        up: q(n.querySelector('[data-dir="-1"]').getBoundingClientRect()), down: q(n.querySelector('[data-dir="1"]').getBoundingClientRect()) })) };
  });
  const mid = (q) => [(q.l + q.r) / 2, (q.t + q.b) / 2];
  const shows = () => vp.evaluate(() => window.OHIF.viewerbase.layoutManager.viewportData.map((v) => v.seriesInstanceUid));
  const sel = () => vp.evaluate(() => window.Session.get('activeViewport'));
  const clickAt = async (q) => { await vp.mouse.move(...mid(q)); await vp.mouse.click(...mid(q)); await sleep(600); };
  const inP = (n, p) => n.l >= p.l && n.r <= p.r && n.t >= p.t && n.b <= p.b;

  let s = await read();
  const of = (i) => s.navs.find((n) => inP(n, s.panes[i]));
  R.check('T45a one pair in each of the four panes, near the right edge', s.navs.length === 4 && [0, 1, 2, 3].every((i) => of(i) && s.panes[i].r - of(i).r >= 20 && s.panes[i].r - of(i).r < 40), s);
  R.check('T45a up above down, see-through, labeled, no tooltip', s.navs.every((n) => n.up.b <= n.down.t && /, 0\)$/.test(n.fill) && n.text === 'Series Nav' && !n.titled), s.navs);
  R.check('T45a the click area of each arrow is 54 px wide (1.5x the first version) and clear of the label', s.navs.every((n) => n.up.r - n.up.l === 54 && n.down.r - n.down.l === 54 && n.r - n.up.r >= 12), s.navs.map((n) => [n.up.r - n.up.l, n.r - n.up.r]));
  { const m = await vp.evaluate(() => { const c = window.__T.cfg, o = [c.historyW, c.histW427], r = []; for (const w of [480, 600]) { c.historyW = w; c.histW427 = false; window.__T.migrateCfg(); r.push(c.historyW); } [c.historyW, c.histW427] = o; window.__T.save(); return r; });
    R.check('T45a a saved old default History width moves to 530 once, a chosen one stays', m[0] === 530 && m[1] === 600, m); }
  R.check('T45a blue on the current study, purple on a prior', /10, 132, 255/.test(of(0).color) && /191, 90, 242/.test(of(2).color), s.navs.map((n) => n.color));
  R.check('T45a off the side letter', of(0).b <= s.side.t || of(0).t >= s.side.b, [of(0), s.side]);
  if (process.env.SHOT) await vp.screenshot({ path: process.env.SHOT });

  const start = await shows();
  R.check('T45b start', start[0] === '1.2.3.2.0' && start[2] === '1.2.3.3.0', start);
  const order = await vp.evaluate(() => { const T = window.__T; return T.swStepList(T.swStudies().find((x) => x.current)).map((x) => x.desc); });
  const nameOf = (id) => ['AX SOFT', 'AX LUNG', 'COR', 'SAG'][+id.split('.').pop()];
  await clickAt(of(0).down); let v = await shows();
  R.check('T45b down = next series in the Page Down order, on its own pane', nameOf(v[0]) === order[order.indexOf('AX SOFT') + 1] && v[1] === start[1], { order, v });
  await clickAt(of(0).up); v = await shows();
  R.check('T45b up = back to the series before', v[0] === start[0], v);
  await vp.evaluate(() => window.Session.set('activeViewport', 0));
  const p0 = (await shows())[0];
  await clickAt(of(2).down); v = await shows();
  R.check('T45c on a prior: only that prior pane steps, though another pane was selected', v[2] === '1.2.3.3.1' && v[0] === p0, v);
  R.check('T45c and that pane is selected for the next key', (await sel()) === 2, await sel());
  const used = await vp.evaluate(() => [...window.__T.CMPU.used]);
  R.check('T45c the prior counts as used, as with Page Down', used.includes('1.2.3.3'), used);
  await clickAt(of(2).down); v = await shows();
  R.check('T45c at the last series it stays', v[2] === '1.2.3.3.1', v);
  const foc = await vp.evaluate(() => document.activeElement === document.body);
  R.check('T45c the keyboard stays with the viewer', foc, foc);
  await vp.keyboard.press('PageUp'); await sleep(600); v = await shows();
  R.check('T45c Page Up then acts on the same pane', v[2] === '1.2.3.3.0', v);

  // Quick clicks while the page's own text moves: the arrow stays under the pointer.
  await vp.mouse.move(...mid(of(1).down)); const at = of(1);
  await vp.evaluate(() => { const m = document.createElement('div'); m.textContent = 'L'; m.style.cssText = 'position:absolute;top:48%;right:40px;font:14px/16px sans-serif'; document.querySelectorAll('.imageViewerViewportOverlay')[1].appendChild(m); });
  await sleep(2200); s = await read();
  R.check('T45d it does not move away while the pointer is on it', of(1).t === at.t, [at.t, of(1).t]);
  await vp.mouse.move(700, 100); await sleep(2200); s = await read();
  R.check('T45d it moves off the text once the pointer leaves', of(1).t !== at.t, [at.t, of(1).t]);

  // A drag that starts on the image passes through the arrows.
  const a = mid(of(0).down);
  await vp.evaluate(() => { window.__hits = []; for (const t of ['mousemove', 'mouseup']) document.addEventListener(t, (e) => window.__hits.push(t + ':' + (e.target.closest('[data-series-nav]') ? 'arrow' : 'image'))); });
  const before = await shows();
  await vp.mouse.move(a[0] - 200, a[1]); await vp.mouse.down(); await vp.mouse.move(a[0] - 60, a[1]); await vp.mouse.move(a[0], a[1]); await vp.mouse.up(); await sleep(400);
  const hits = await vp.evaluate(() => window.__hits);
  R.check('T45e a drag that ends over an arrow stays on the image and steps nothing', hits.includes('mouseup:image') && !hits.slice(1).includes('mousemove:arrow') && JSON.stringify(await shows()) === JSON.stringify(before), hits);
  await vp.mouse.move(a[0] - 200, a[1]); await vp.mouse.move(a[0], a[1]);
  R.check('T45e afterwards the arrow can be clicked again', await vp.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest('[data-series-nav]'), a));

  // The wheel over an arrow reaches the pane under it, once per notch; reversed scrolling is kept.
  await vp.evaluate(() => { window.__wh = []; document.querySelectorAll('.imageViewerViewport')[0].addEventListener('wheel', (e) => window.__wh.push(e.deltaY)); });
  await vp.mouse.wheel(0, 100); await sleep(200);
  await vp.evaluate(() => window.__T.toggleFlip(window.cornerstone.getEnabledElements()[0].element));
  await vp.mouse.wheel(0, 100); await sleep(200);
  const wh = await vp.evaluate(() => window.__wh);
  R.check('T45f the wheel over an arrow scrolls the pane, reversed when that series is', wh.length === 2 && wh[0] > 0 && wh[1] < 0, wh);
  const w0 = (await shows())[0];
  await vp.keyboard.down('Shift'); await vp.mouse.wheel(0, 100); await vp.keyboard.up('Shift'); await sleep(600);
  R.check('T45f Shift + wheel over an arrow still steps the series', (await shows())[0] !== w0, await shows());

  // Size sliders (v4.27.0): the real controls in the settings panel, then the elements on the panes.
  const slide = async (k, val) => {
    await vp.evaluate(([k]) => { const T = window.__T; if (!document.querySelector('[data-prv-panel]')) T.togglePanel(); const s = document.querySelector('[data-prv-panel] input[type=search], [data-prv-panel] input[type=text]'); s.value = T.SETTINGS.flatMap((g) => g.items).find((i) => i.k === k).label; s.dispatchEvent(new Event('input', { bubbles: true })); }, [k]);
    await sleep(500);
    return vp.evaluate(([val]) => { const r = document.querySelector('[data-prv-panel] input[type=range]'); if (!r) return false; r.value = String(val); r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); return true; }, [val]);
  };
  const sizes = () => vp.evaluate(() => { const w = (q) => { const e = document.querySelectorAll(q)[1], r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }; return { arrow: w('[data-series-nav] [data-dir="1"]'), hist: w('[data-hist-btn]') }; });
  await vp.mouse.move(700, 100); await vp.evaluate(() => window.__T.navTick());
  const z0 = await sizes();
  const okA = await slide('seriesArrowsSize', 150); await sleep(300); const z1 = await sizes();
  R.check('T45h the arrows slider resizes them at once, and only them', okA && z1.arrow[0] === 81 && z1.arrow[1] > z0.arrow[1] && z1.hist[0] === z0.hist[0], [z0, z1]);
  s = await read();
  R.check('T45h bigger arrows stay inside their pane', s.navs.length === 4 && s.navs.every((n) => s.panes.some((p) => inP(n, p))), s.navs);
  const okH = await slide('historySize', 130); await sleep(300); const z2 = await sizes();
  R.check('T45h the History slider resizes its button at once, and only it', okH && z2.hist[0] === 49 && z2.arrow[0] === 81, z2);
  const saved = await vp.evaluate(() => { const c = JSON.parse(localStorage.getItem('gm:onepacs-pan-revert-config')); return [c.seriesArrowsSize, c.historySize]; });
  R.check('T45h both sizes are saved for this user', saved[0] === 150 && saved[1] === 130, saved);
  await vp.evaluate(() => window.__T.togglePanel()); await sleep(300);
  const boxW = (pct) => vp.evaluate((pct) => { const T = window.__T; T.cfg.historySize = pct; T.histClose(); const u = T.histCurUid(), b = document.querySelector('[data-hist-btn]'); T.histOpen(true, T.histTargetOf(u, null), b); const x = document.querySelector('[data-hist-box]'), t = x.querySelector('[data-hist-note]'); const o = [Math.round(x.getBoundingClientRect().width), Math.round(t.getBoundingClientRect().height)]; T.histClose(); return o; }, pct);
  const b1 = await boxW(100), b2 = await boxW(130);
  R.check('T45h the box and its text follow the slider', b2[0] / b1[0] > 1.25 && b2[0] / b1[0] < 1.35 && b2[1] > b1[1], [b1, b2]);
  const okI = await slide('impressionSize', 140);
  const impAt = (pct) => vp.evaluate((pct) => { const T = window.__T; if (pct) T.cfg.impressionSize = pct; const p = T.swPanes()[2]; T.impBox(p, T.impPaneInfo(p), {}); const x = document.querySelector('[data-imp-box]'), r = x.getBoundingClientRect(), h = x.firstChild.getBoundingClientRect(); const o = { w: Math.round(r.width), head: h.height, fits: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, set: T.cfg.impressionSize }; T.impClose(); return o; }, pct);
  const i2 = await impAt(0), i1 = await impAt(100);
  R.check('T45h the Impression slider resizes that box and its text; 100% is the size it had', okI && i2.set === 140 && i1.w === 432 && Math.abs(i2.w - 604) <= 1 && i2.head / i1.head > 1.3 && i2.fits, [i1, i2]);
  if (await vp.evaluate(() => !!document.querySelector('[data-prv-panel]'))) await vp.evaluate(() => window.__T.togglePanel());
  await vp.evaluate(() => { window.__T.cfg.seriesArrowsSize = 100; window.__T.cfg.historySize = 100; window.__T.save(); });

  await vp.evaluate(() => { window.__T.cfg.seriesArrows = false; window.__T.navTick(); });
  R.check('T45g off in the settings: gone', (await read()).navs.length === 0);
  await vp.evaluate(() => { window.__T.cfg.seriesArrows = true; window.__T.navTick(); });
  R.check('T45g on again: back', (await read()).navs.length === 4);
  const listed = await vp.evaluate(() => window.__T.navResolve().some((p) => p.id === 'mouse' && JSON.stringify(p.sections.map((x) => x.items.map((i) => i.k))).includes('seriesArrows')));
  R.check('T45g the switch is on the Mouse page of the settings', listed);
  R.check('T45 no page errors', errs.length === 0 && (await vp.evaluate(() => window.__errors.length)) === 0, errs);
  await browser.close(); process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
