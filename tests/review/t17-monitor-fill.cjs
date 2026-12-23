// v3.90.0: with the viewer stretched over two monitors, a double-click on a pane fills only the
// monitor under the mouse; panes on the other monitor stay put. Double-click again to put it back.
// The mock viewer is 1280 x 800 with the image grid from x=190 to the right edge (two columns,
// split at about x=735). The "monitors" come from a stand-in for Chrome's getScreenDetails (or,
// without the permission, from window.screen). OnePacs's own maximise is stood in for by a
// double-click counter on each pane.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const KEY = 'gm:onepacs-pan-revert-config';

// Two monitors side by side, or one, as Chrome's Window management API reports them.
const screensPre = (list) => `
(() => {
  const L = ${JSON.stringify(list)};
  const mk = (s, i) => ({ left: s[0], top: 0, width: s[1], height: 800, availLeft: s[0], availTop: 0, availWidth: s[1], availHeight: 800, isPrimary: i === 0, devicePixelRatio: 1, label: 'mock ' + i });
  window.__screens = L.map(mk);
  window.getScreenDetails = async () => ({ screens: window.__screens, currentScreen: window.__screens[0] });
  const q = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = (d) => (d && /window-(management|placement)/.test(d.name) ? Promise.resolve({ state: 'granted' }) : q(d));
  window.moveTo = () => {}; window.resizeTo = () => {};
})();
`;

(async () => {
  const R = results();
  const browser = await launch();
  const open = async (pre, seed, ctxOpt) => {
    const { ctx } = await newContext(browser, Object.assign({ script, viewerPrelude: (pre || '') + prelude }, ctxOpt || {}));
    const s = await ctx.newPage(); await s.goto(HOST + '/mock/sender.html');
    await s.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [KEY, Object.assign({ winPlace: false, openCurrentOnly: false }, seed || {})]);
    const vp = await ctx.newPage();
    const errs = []; vp.on('pageerror', (e) => errs.push(e.message));
    await vp.goto(HOST + '/viewer/view/123456789');
    await sleep(3500);
    await vp.evaluate(() => { window.__nativeMax = 0; document.querySelectorAll('.imageViewerViewport').forEach((el) => el.addEventListener('dblclick', () => { window.__nativeMax++; })); });
    return { ctx, vp, errs };
  };
  const rects = (vp) => vp.evaluate(() => [...document.querySelectorAll('.viewportContainer')].map((b) => { const r = b.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) }; }));
  const centre = (r) => ({ x: (r.l + r.r) / 2, y: (r.t + r.b) / 2 });
  const near = (a, b, tol = 3) => Math.abs(a - b) <= tol;
  const same = (a, b) => near(a.l, b.l) && near(a.t, b.t) && near(a.r, b.r) && near(a.b, b.b);
  const dbl = async (vp, p) => { await vp.mouse.dblclick(p.x, p.y); await sleep(500); };
  const topAt = (vp, p) => vp.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); const b = el && el.closest('.viewportContainer'); return b ? [...document.querySelectorAll('.viewportContainer')].indexOf(b) : -1; }, p);
  const native = (vp) => vp.evaluate(() => window.__nativeMax);
  const tags = (vp) => vp.evaluate(() => document.querySelectorAll('[data-prv-mon],[data-prv-mbox],[data-prv-mmid]').length + (document.getElementById('pan-revert-monmax') ? 100 : 0));

  console.log('T17a two monitors, split exactly between the columns (left monitor 0-735, right 735-1280)');
  {
    const { ctx, vp, errs } = await open(screensPre([[0, 735], [735, 545]]));
    const n0 = await rects(vp);
    console.log('   panes: ' + JSON.stringify(n0));
    R.check('T17a (setup) 2x2 grid split at x=735', n0.length === 4 && near(n0[0].r, 735, 4) && near(n0[1].l, 735, 4), n0);
    // 1. top-left pane (left monitor)
    await dbl(vp, centre(n0[0]));
    let r = await rects(vp);
    R.check('T17a OnePacs\'s own whole-window maximise did not run', (await native(vp)) === 0, await native(vp));
    R.check('T17a top-left pane now fills the left monitor\'s image area (190-735, full height)', near(r[0].l, n0[0].l) && near(r[0].t, n0[0].t) && near(r[0].r, 735, 4) && near(r[0].b, n0[2].b), { now: r[0], want: { l: n0[0].l, t: n0[0].t, r: 735, b: n0[2].b } });
    R.check('T17a both right-monitor panes are untouched', same(r[1], n0[1]) && same(r[3], n0[3]), { r1: r[1], r3: r[3] });
    R.check('T17a the enlarged pane is on top where the bottom-left pane was', (await topAt(vp, centre(n0[2]))) === 0, await topAt(vp, centre(n0[2])));
    R.check('T17a the right monitor still shows its own panes', (await topAt(vp, centre(n0[1]))) === 1 && (await topAt(vp, centre(n0[3]))) === 3);
    const vpi = await vp.evaluate(() => { const c = document.querySelectorAll('.imageViewerViewport canvas')[0].getBoundingClientRect(); return { w: Math.round(c.width), h: Math.round(c.height) }; });
    R.check('T17a the image itself grew with the pane', vpi.w >= 505 && vpi.h >= 720, vpi);
    // 2. bottom-right pane (right monitor) while the left one stays enlarged
    await dbl(vp, centre(n0[3]));
    r = await rects(vp);
    R.check('T17a double-click on the right monitor fills that monitor too', near(r[3].l, 735, 4) && near(r[3].r, n0[3].r) && near(r[3].t, n0[1].t) && near(r[3].b, n0[3].b), r[3]);
    R.check('T17a ... and the left monitor keeps its enlarged pane', near(r[0].r, 735, 4) && near(r[0].b, n0[2].b), r[0]);
    R.check('T17a OnePacs\'s maximise still never ran', (await native(vp)) === 0);
    // 3. put the left one back
    await dbl(vp, centre(n0[0]));
    r = await rects(vp);
    R.check('T17a double-click again puts the left pane back', same(r[0], n0[0]) && same(r[2], n0[2]), { r0: r[0], r2: r[2] });
    R.check('T17a ... the right monitor stays enlarged', near(r[3].t, n0[1].t) && near(r[3].l, 735, 4), r[3]);
    // 4. window resized while enlarged: still the right monitor's area afterwards
    await vp.setViewportSize({ width: 1180, height: 800 }); await sleep(1800);
    r = await rects(vp);
    R.check('T17a after a window resize the right pane is re-fitted to the right monitor (735 to the new edge)', near(r[3].l, 735, 4) && near(r[3].r, 1180, 4) && near(r[3].t, n0[1].t), r[3]);
    R.check('T17a ... and the left panes sit at their new natural places', near(r[0].l, 190, 4) && r[0].r < 700 && near(r[0].b, r[2].t, 6), { r0: r[0], r2: r[2] });
    await vp.setViewportSize({ width: 1280, height: 800 }); await sleep(1800);
    // 5. put the right one back: everything as it was, nothing left behind
    await dbl(vp, centre(n0[1]));
    r = await rects(vp);
    R.check('T17a all four panes are back where they started', r.every((x, i) => same(x, n0[i])), r);
    R.check('T17a no tags or styles left behind', (await tags(vp)) === 0, await tags(vp));
    // 6. OnePacs redraws its layout while a pane is enlarged: the script lets go
    await dbl(vp, centre(n0[0]));
    R.check('T17a (setup) enlarged again', near((await rects(vp))[0].r, 735, 4));
    await vp.evaluate(() => { const b = document.querySelectorAll('.viewportContainer')[3]; b.remove(); });
    await sleep(1500);
    R.check('T17a when OnePacs changes the layout the script lets go (nothing left pinned)', (await tags(vp)) === 0, await tags(vp));
    R.check('T17a no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T17b monitor edge falls inside the left column (left monitor 0-900)');
  {
    const { ctx, vp, errs } = await open(screensPre([[0, 900], [900, 380]]));
    const n0 = await rects(vp);
    await dbl(vp, centre(n0[0]));
    const r = await rects(vp);
    R.check('T17b the pane fills up to the monitor edge at 900', near(r[0].l, n0[0].l) && near(r[0].r, 900, 4) && near(r[0].b, n0[2].b), r[0]);
    R.check('T17b the right column is not moved', same(r[1], n0[1]) && same(r[3], n0[3]));
    await dbl(vp, { x: 1100, y: centre(n0[3]).y });
    const r2 = await rects(vp);
    R.check('T17b double-click on the right monitor fills 900 to the edge', near(r2[3].l, 900, 4) && near(r2[3].r, 1280, 4) && near(r2[3].t, n0[1].t), r2[3]);
    R.check('T17b OnePacs\'s maximise never ran', (await native(vp)) === 0);
    R.check('T17b no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T17c one monitor: OnePacs\'s own double-click is left alone');
  {
    const { ctx, vp, errs } = await open(screensPre([[0, 1280]]));
    const n0 = await rects(vp);
    await dbl(vp, centre(n0[0]));
    R.check('T17c OnePacs\'s maximise ran', (await native(vp)) === 1, await native(vp));
    R.check('T17c the script moved nothing', (await rects(vp)).every((x, i) => same(x, n0[i])) && (await tags(vp)) === 0);
    R.check('T17c no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T17d two monitors but the setting is off');
  {
    const { ctx, vp, errs } = await open(screensPre([[0, 735], [735, 545]]), { monitorMax: false });
    const n0 = await rects(vp);
    await dbl(vp, centre(n0[0]));
    R.check('T17d OnePacs\'s maximise ran', (await native(vp)) === 1, await native(vp));
    R.check('T17d the script moved nothing', (await rects(vp)).every((x, i) => same(x, n0[i])) && (await tags(vp)) === 0);
    // switched on live from the settings: works without a reload
    await vp.evaluate(() => { window.__T.cfg.monitorMax = true; });
    await dbl(vp, centre(n0[0]));
    R.check('T17d switched on: the next double-click fills the left monitor', near((await rects(vp))[0].r, 735, 4) && (await native(vp)) === 1);
    await vp.evaluate(() => { window.__T.cfg.monitorMax = false; }); await sleep(1500);
    R.check('T17d switched off while enlarged: the pane goes back', (await rects(vp)).every((x, i) => same(x, n0[i])) && (await tags(vp)) === 0);
    R.check('T17d no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T17e no Window management permission: monitors taken as the width of the current one (735 px)');
  {
    const { ctx, vp, errs } = await open('', {}, { screen: { w: 735, h: 800 } });
    const n0 = await rects(vp);
    await dbl(vp, centre(n0[2]));
    const r = await rects(vp);
    R.check('T17e bottom-left pane fills the left monitor', near(r[2].l, n0[2].l) && near(r[2].r, 735, 4) && near(r[2].t, n0[0].t) && near(r[2].b, n0[2].b), r[2]);
    R.check('T17e OnePacs\'s maximise did not run', (await native(vp)) === 0);
    R.check('T17e no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T17f the split layout (custom 2x2) is on: left column stacked, right half two tall columns');
  {
    const { ctx, vp, errs } = await open(screensPre([[0, 735], [735, 545]]), { customLayout: true });
    await sleep(1500);
    const n0 = await rects(vp);
    console.log('   panes: ' + JSON.stringify(n0));
    R.check('T17f (setup) split layout: left column stacked, two tall columns on the right', near(n0[0].l, 190, 4) && near(n0[2].l, 190, 4) && near(n0[1].t, n0[3].t, 4) && n0[1].b - n0[1].t > 700 && near(n0[1].r, n0[3].l, 4), n0);
    await dbl(vp, centre(n0[3]));
    const r = await rects(vp);
    R.check('T17f a right-half column fills the right monitor', near(r[3].l, 735, 4) && near(r[3].r, 1280, 4), r[3]);
    R.check('T17f the left column is untouched', same(r[0], n0[0]) && same(r[2], n0[2]), { r0: r[0], r2: r[2] });
    await dbl(vp, centre(r[3]));
    R.check('T17f double-click again: the split layout is back as it was', (await rects(vp)).every((x, i) => same(x, n0[i])), await rects(vp));
    R.check('T17f no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T17g the image follows the pane back (canvas sized only on a window resize, as OnePacs does)');
  for (const [name, seed] of [['equal 2x2', {}], ['split layout', { customLayout: true }]]) {
    const { ctx, vp, errs } = await open(screensPre([[0, 735], [735, 545]]), seed);
    await sleep(1500);
    await vp.evaluate(() => {
      const fit = () => document.querySelectorAll('.imageViewerViewport').forEach((el) => { const c = el.querySelector('canvas'); c.style.width = el.clientWidth + 'px'; c.style.height = el.clientHeight + 'px'; });
      let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(fit, 100); }); fit();
    });
    const off = () => vp.evaluate(() => [...document.querySelectorAll('.imageViewerViewport')].map((el) => { const c = el.querySelector('canvas').getBoundingClientRect(); return [Math.round(c.width - el.clientWidth), Math.round(c.height - el.clientHeight)]; }));
    const fits = (o) => o.every(([w, h]) => Math.abs(w) <= 1 && Math.abs(h) <= 1);
    const n0 = await rects(vp);
    for (const i of [0, 3]) {
      await dbl(vp, centre(n0[i])); await sleep(300);
      R.check('T17g ' + name + ': pane ' + (i + 1) + ' enlarged, image fills it', fits(await off()) && !same((await rects(vp))[i], n0[i]), await off());
      await dbl(vp, centre(n0[i])); await sleep(300);
      R.check('T17g ' + name + ': pane ' + (i + 1) + ' put back, no image larger than its pane', fits(await off()) && (await rects(vp)).every((x, k) => same(x, n0[k])), await off());
    }
    R.check('T17g ' + name + ': no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
