// v4.28.0: a small sizing bead at the corner of the History and Impression buttons. It shows while the
// pointer is on the button; dragging it sets the same per-user size as the slider in the settings.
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
  await vp.evaluate(() => { window.__mock.load(2, 1, 0, 'test'); window.__mock.load(3, 1, 1, 'test'); });
  await sleep(3500);
  await vp.evaluate(() => { window.__seen = []; for (const t of ['mousedown', 'mousemove', 'mouseup', 'click']) document.querySelector('.imageViewerViewport').parentElement.parentElement.addEventListener(t, () => window.__seen.push(t)); });

  const rect = (q, i = 0) => vp.evaluate(([q, i]) => { const e = document.querySelectorAll(q)[i]; if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }, [q, i]);
  const bead = () => rect('[data-size-bead]');
  const cfgOf = (k) => vp.evaluate((k) => [window.__T.cfg[k], (JSON.parse(localStorage.getItem('gm:onepacs-pan-revert-config')) || {})[k]], k);
  const away = async () => { await vp.mouse.move(700, 5); await sleep(900); };
  const H = '[data-hist-btn]', I = '[data-imp-btn]';
  const dragBead = async (dx, dy, hold) => { const b = await bead(); await vp.mouse.move(b.cx, b.cy); await vp.mouse.down(); await vp.mouse.move(b.cx + dx / 2, b.cy + dy / 2); await vp.mouse.move(b.cx + dx, b.cy + dy); await sleep(120); if (!hold) { await vp.mouse.up(); await sleep(150); } };

  console.log('T50a the bead shows only while the pointer is on the button');
  await away();
  R.check('T50a no bead at rest', !(await bead()));
  let h0 = await rect(H);
  await vp.mouse.move(h0.cx, h0.cy); await sleep(400);
  let b = await bead();
  R.check('T50a on the History button: a small bead at its lower right corner', b && Math.abs(b.cx - h0.r) < 8 && Math.abs(b.cy - h0.b) < 8 && b.w <= 18, { b, h0 });
  const top = await vp.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest('[data-size-bead]')); }, [b.cx, b.cy]);
  R.check('T50a it can be grabbed with the History box open beside it', top && !!(await rect('[data-hist-box]')), top);
  await away();
  R.check('T50a it goes away with the pointer', !(await bead()));

  console.log('T50b dragging it resizes the History button on every pane, and is saved');
  const imp0 = await rect(I);
  await vp.mouse.move(h0.cx, h0.cy); await sleep(300);
  await dragBead(0, 0);
  R.check('T50b a plain click on it changes nothing', (await cfgOf('historySize'))[0] === 100 && Math.abs((await rect(H)).w - h0.w) < 1);
  await vp.mouse.move(h0.cx, h0.cy); await sleep(300);
  await dragBead(12, 24, true);
  let h1 = await rect(H), h1b = await rect(H, 1); b = await bead();
  R.check('T50b it follows the pointer while dragging', h1.w > h0.w * 1.2 && Math.abs(h1.w / h0.w - h1.h / h0.h) < 0.06 && b && Math.abs(b.cx - h1.r) < 8, { h0, h1, b });
  R.check('T50b the other panes follow, the Impression button does not', Math.abs(h1b.w - h1.w) < 1 && Math.abs((await rect(I)).w - imp0.w) < 1, h1b);
  R.check('T50b the box is out of the way during the drag', !(await rect('[data-hist-box]')));
  await vp.mouse.up(); await sleep(200);
  let v = await cfgOf('historySize');
  R.check('T50b saved for this user, in steps of 5%', v[0] === v[1] && v[0] > 115 && v[0] % 5 === 0, v);
  R.check('T50b the viewer never saw a press or a click', !(await vp.evaluate(() => window.__seen)).some((t) => t !== 'mousemove'), await vp.evaluate(() => window.__seen));
  await away();
  h1 = await rect(H); await vp.mouse.move(h1.cx, h1.cy); await sleep(300);
  await dragBead(-300, -300);
  R.check('T50b it stops at the smallest size', (await cfgOf('historySize'))[1] === 60 && (await rect(H)).w < h0.w * 0.65, await cfgOf('historySize'));
  await away();
  h1 = await rect(H); await vp.mouse.move(h1.cx, h1.cy); await sleep(300);
  await dragBead(400, 400);
  R.check('T50b and at the largest', (await cfgOf('historySize'))[1] === 180, await cfgOf('historySize'));
  await away();
  await vp.evaluate(() => { window.__T.cfg.historySize = 100; window.__T.save(); window.__T.histTick(); });

  console.log('T50c the same bead on the Impression button');
  let i0 = await rect(I);
  await vp.mouse.move(i0.cx, i0.cy); await sleep(500);
  b = await bead();
  R.check('T50c bead at its upper right corner (the button grows from the lower left)', b && Math.abs(b.cx - i0.r) < 8 && Math.abs(b.cy - i0.t) < 8, { b, i0 });
  await dragBead(40, -8, true);
  let i1 = await rect(I);
  R.check('T50c it grows under the pointer, from its fixed corner', i1.w > i0.w * 1.2 && i1.h > i0.h * 1.2 && Math.abs(i1.l - i0.l) < 1.5 && Math.abs(i1.b - i0.b) < 1.5, { i0, i1 });
  R.check('T50c both priors follow, History stays', Math.abs((await rect(I, 1)).h - i1.h) < 1 && Math.abs((await rect(H)).w - h0.w) < 1);
  await vp.mouse.up(); await sleep(200);
  v = await cfgOf('impressionSize');
  R.check('T50c saved', v[0] === v[1] && v[0] > 115, v);
  await away();
  i1 = await rect(I); await vp.mouse.move(i1.cx, i1.cy); await sleep(900);
  const bw = await rect('[data-imp-box]');
  R.check('T50c its box opens at the same size', bw && Math.abs(bw.w - 432 * v[0] / 100) < 6, { bw, v });
  await away();
  await vp.evaluate(() => { window.__T.cfg.impressionSide = 'right'; window.__T.impBtnTick(); });
  i0 = await rect(I); await vp.mouse.move(i0.cx, i0.cy); await sleep(400); b = await bead();
  R.check('T50c button on the right: the bead is on its left', b && Math.abs(b.cx - i0.l) < 8, { b, i0 });
  await dragBead(30, 6);
  R.check('T50c and dragging inward makes it smaller', (await cfgOf('impressionSize'))[1] < v[0], await cfgOf('impressionSize'));
  await away();
  await vp.evaluate(() => { const T = window.__T; T.cfg.impressionSide = 'left'; T.cfg.impressionSize = 100; T.save(); T.impBtnTick(); });

  console.log('T50d bead and slider are one setting');
  await vp.evaluate(() => { const T = window.__T; T.togglePanel(); const s = document.querySelector('[data-prv-panel] input[type=search], [data-prv-panel] input[type=text]'); s.value = 'Size of the Impression button'; s.dispatchEvent(new Event('input', { bubbles: true })); });
  await sleep(500);
  const slider = () => vp.evaluate(() => { const r = document.querySelector('[data-prv-panel] input[type=range]'); return r && +r.value; });
  i0 = await rect(I);
  await vp.evaluate(() => { const r = document.querySelector('[data-prv-panel] input[type=range]'); r.value = '130'; r.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(200);
  i1 = await rect(I);
  R.check('T50d the slider resizes the Impression button at once', Math.abs(i1.h / i0.h - 1.3) < 0.06, { i0, i1 });
  // The panel may lie over the buttons here, so the drag is sent to the bead itself.
  await vp.evaluate(() => { const q = document.querySelector('[data-imp-btn]'); q.dispatchEvent(new MouseEvent('mouseenter')); const n = document.querySelector('[data-size-bead]'), p = (t, x, y) => n.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, clientX: x, clientY: y })); p('pointerdown', 300, 300); p('pointermove', 330, 300); p('pointerup', 330, 300); });
  await sleep(300);
  v = await cfgOf('impressionSize');
  R.check('T50d the open slider follows the bead', v[1] > 130 && (await slider()) === v[1], [v, await slider()]);
  await vp.evaluate(() => { const T = window.__T; T.togglePanel(); T.cfg.impressionSize = 100; T.cfg.priorImpression = false; T.save(); T.impBtnTick(); });
  await sleep(500);
  R.check('T50d no bead is left behind when its button goes', !(await bead()));

  R.check('T50 no page errors', errs.length === 0 && (await vp.evaluate(() => window.__errors.length)) === 0, errs.concat(await vp.evaluate(() => window.__errors)));
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
