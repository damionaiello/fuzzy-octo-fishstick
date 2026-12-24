// T51 (v4.29.0): the floating viewer scrolls together with the panes while OnePacs's Link is on (or
// while its own Link button is on), and a prior opened in it counts as used, so the report's
// comparison toggle goes on. Series of one exam meet at the same position; for another exam the
// images on screen when the link starts stay matched.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const base = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const STUDIES = [
  { uid: '1.2.3.2', date: 'Dec 21, 2026 16:54:00 CST', dicomDate: '20261221', dicomTime: '165400', mod: 'CT', desc: 'CT CHEST W CONTRAST', series: [['AX SOFT', 121], ['AX LUNG', 61], ['COR', 50]] },
  { uid: '1.2.3.5', date: 'Nov 04, 2026 10:20:00 CST', dicomDate: '20261104', dicomTime: '102000', mod: 'CT', desc: 'CT CHEST WO CONTRAST', series: [['AX OLD', 101], ['COR OLD', 50], ['NOPOS', 40]] },
  { uid: '1.2.3.7', date: 'May 26, 2026 19:47:00 CDT', dicomDate: '20260526', dicomTime: '194700', mod: 'CT', desc: 'CT CHEST LOW DOSE', series: [['AX LOW', 101]] },
];
const ROWS = [
  { id: 'cur', stamp: '12/21 16:54 CST', text: 'CT - CT CHEST W CONTRAST', uid: '1.2.3.2', cur: true },
  { id: 'old', stamp: '11/04 10:20 CST', text: 'CT - CT CHEST WO CONTRAST', uid: '1.2.3.5', link: 'unlinked' },
  { id: 'low', stamp: '05/26 19:47 CDT', text: 'CT - CT CHEST LOW DOSE', uid: '1.2.3.7', link: 'unlinked' },
];
// Slice positions, OnePacs's scrolling and its Link (position + offset, as in cornerstoneTools).
const extra = `
(() => {
  // [first position, step], along z for axials and y for coronals. The old exam runs feet to head at another table height.
  const GEO = { '1.2.3.2:0': [0, -2.5], '1.2.3.2:1': [0, -5], '1.2.3.2:2': [0, 4, 1], '1.2.3.5:0': [-1300, 3], '1.2.3.5:1': [0, 4, 1], '1.2.3.7:0': [-1300, 3] };
  const C = window.cornerstone, get0 = C.metaData.get;
  const pos = (id) => { const m = /^mock:([\\d.]+):(\\d+):(\\d+)$/.exec(id), g = m && GEO[m[1] + ':' + m[2]]; return g ? { v: g[0] + g[1] * m[3], cor: !!g[2], uid: m[1] } : null; };
  C.metaData.get = (t, id) => { if (t !== 'imagePlaneModule') return get0(t, id); const p = pos(id); if (!p) return undefined;
    return { imagePositionPatient: p.cor ? { x: -100, y: p.v, z: 0 } : { x: -100, y: -100, z: p.v }, rowCosines: { x: 1, y: 0, z: 0 }, columnCosines: p.cor ? { x: 0, y: 0, z: -1 } : { x: 0, y: 1, z: 0 }, rowPixelSpacing: 0.8, columnPixelSpacing: 0.8, rows: 256, columns: 256, frameOfReferenceUID: 'F' + p.uid }; };
  const show = C.displayImage;
  C.displayImage = (el, img, vp) => { show(el, img, vp); el.dispatchEvent(new CustomEvent('cornerstonenewimage', { detail: { element: el } })); };   // does not bubble
  window.__scrolls = [];
  const T = window.cornerstoneTools;
  T.scrollToIndex = (el, i) => { const sd = T.getToolState(el, 'stack').data[0]; window.__scrolls.push(sd.imageIds[i]); C.loadAndCacheImage(sd.imageIds[i]).then((im) => C.displayImage(el, im)); };
  const els = () => C.getEnabledElements().map((e) => e.element), link = document.getElementById('linkStackScroll');
  let off = null, busy = false;
  const z = (el) => { const p = pos(C.getEnabledElement(el).image.imageId); return p && !p.cor ? p.v : null; };
  window.__link = (on) => { link.classList.toggle('active', on); const g = els().filter((el) => z(el) != null); window.OHIF.viewer.stackImagePositionOffsetSynchronizer.syncedViewports = on ? g : []; off = on ? new Map(g.map((el) => [el, z(el)])) : null; };
  window.addEventListener('cornerstonenewimage', (e) => { if (!off || busy || !off.has(e.target)) return; busy = true;
    for (const el of off.keys()) if (el !== e.target) { const at = z(e.target) - off.get(e.target) + off.get(el), ids = T.getToolState(el, 'stack').data[0].imageIds; let b = 0; ids.forEach((id, k) => { if (Math.abs(pos(id).v - at) < Math.abs(pos(ids[b]).v - at)) b = k; }); C.displayImage(el, C.getEnabledElement(el).image.imageId === ids[b] ? C.getEnabledElement(el).image : { ...C.getEnabledElement(el).image, imageId: ids[b] }); }
    busy = false; }, true);
  window.__go = (i, n) => T.scrollToIndex(els()[i], n);
  window.__at = () => els().map((el) => +/(\\d+)$/.exec(C.getEnabledElement(el).image.imageId)[1]);
  window.__link(false);
})();`;

(async () => {
  const R = results();
  const browser = await launch();
  // Panes: current AX SOFT, current AX LUNG, current COR, old AX.
  async function fresh(cfg) {
    const prelude = 'window.__MOCK_STUDIES = ' + JSON.stringify(STUDIES) + '; window.__MOCK_PANES = [[0,0],[0,1],[0,2],[1,0]];\n' + base + '\n' + extra;
    const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
    const errs = [];
    const rp = await ctx.newPage(); rp.on('pageerror', (e) => errs.push('report: ' + e.message));
    await rp.goto(HOST + '/web/main/#report/enter/1001');
    await rp.evaluate((c) => localStorage.setItem('gm:onepacs-pan-revert-config', JSON.stringify(c)), Object.assign({ swFloatDbl: true }, cfg));
    await rp.evaluate((rows) => { window.useExtRecords(); window.setRows(1, rows); }, ROWS);
    const vp = await ctx.newPage(); vp.on('pageerror', (e) => errs.push(e.message));
    await vp.setViewportSize({ width: 1500, height: 900 });
    await vp.goto(HOST + '/viewer/view/123456789');
    await sleep(5000);
    const open = async (name) => {
      const wait = (await vp.evaluate(() => !!(window.__T.FV.win && !window.__T.FV.win.closed))) ? null : ctx.waitForEvent('page');
      await vp.evaluate((n) => window.__panRevertFloat(n), name);
      const p = wait ? await wait : null; if (p) p.on('pageerror', (e) => errs.push('float: ' + e.message));
      await sleep(700); return p;
    };
    const f = () => vp.evaluate(() => window.__T.FV.st.i), at = () => vp.evaluate(() => window.__at());
    const go = async (i, n) => { await vp.evaluate(([i, n]) => window.__go(i, n), [i, n]); await sleep(250); };
    const link = async (on) => { await vp.evaluate((o) => window.__link(o), on); await sleep(1200); };
    const clicks = () => rp.evaluate(() => window.__clicks.map((c) => c.prior + (c.nowOn ? '+' : '-')));
    return { ctx, rp, vp, errs, open, f, at, go, link, clicks };
  }

  {
    const t = await fresh({});
    const { vp } = t;
    R.check('T51.1 nothing is ticked before a prior is opened', (await t.clicks()).length === 0, await t.clicks());
    const fv = await t.open('AX LOW');
    const chip = () => fv.evaluate(() => { const b = document.getElementById('lk'); return b.className + ':' + b.textContent; });
    const i0 = await t.f();
    await t.go(0, 20); await t.go(1, 10); await t.go(3, 50);
    R.check('T51.2 Link off: the window stays where it is', i0 === 50 && (await t.f()) === 50 && /Link$/.test(await chip()), [i0, await t.f(), await chip()]);
    await fv.mouse.move(300, 300); await fv.mouse.wheel(0, 100); await sleep(250);
    R.check('T51.3 Link off: scrolling it leaves the panes alone', (await t.f()) === 51 && (await t.at())[0] === 20 && !(await vp.evaluate(() => window.__scrolls.length > 3)), [await t.f(), await t.at()]);
    await sleep(4000);
    R.check('T51.4 the prior opened in the window is ticked as a comparison, once, and no other', JSON.stringify(await t.clicks()) === '["low+"]', await t.clicks());
    // OnePacs's Link on. Pane 1 at z -50, the window at -1147: these two stay matched.
    await t.link(true);
    R.check('T51.5 OnePacs\u2019s Link on: the window says Linked', /^on:.*Linked/.test(await chip()), await chip());
    R.check('T51.6 linking moves nothing by itself for another exam', (await t.f()) === 51 && (await t.at())[0] === 20, [await t.f(), await t.at()]);
    await t.go(0, 32);      // 30 mm toward the feet = 10 slices of 3 mm, numbered the other way
    R.check('T51.7 scrolling a pane moves the window by the same distance, whatever the slice order', (await t.f()) === 41, await t.f());
    const n0 = await vp.evaluate(() => window.__scrolls.length), a0 = await t.at();
    await fv.mouse.wheel(0, 100); await sleep(150); await fv.mouse.wheel(0, 100); await sleep(400);   // +6 mm
    const a1 = await t.at();
    R.check('T51.8 scrolling the window moves its pane by the same distance', (await t.f()) === 43 && (a1[0] === 29 || a1[0] === 30), [await t.f(), a0, a1]);
    R.check('T51.9 ...and OnePacs\u2019s Link brings the other axial panes along, not the coronal', a1[1] !== a0[1] && a1[3] !== a0[3] && a1[2] === a0[2], [a0, a1]);
    R.check('T51.10 one pane is moved per step, nothing bounces back', (await vp.evaluate(() => window.__scrolls.length)) - n0 === 2, await vp.evaluate(() => window.__scrolls));
    await t.go(1, 0);       // another linked pane: OnePacs moves pane 1, the window follows
    const top = await t.f(); await t.go(1, 60); const low = await t.f();
    R.check('T51.11 scrolling any linked pane moves the window too, and it stops at its ends', top > 60 && low === 0, [top, low]);
    await t.go(0, 32);
    R.check('T51.12 running past an end does not shift the match', (await t.f()) === 41, await t.f());
    // the window's own button
    await fv.click('#lk'); await sleep(200); await t.go(0, 50);
    R.check('T51.13 its Link button unlinks only this window', (await t.f()) === 41 && /^:/.test(await chip()) && (await vp.evaluate(() => document.getElementById('linkStackScroll').classList.contains('active'))), [await t.f(), await chip()]);
    await fv.keyboard.press('Home'); await sleep(200);
    R.check('T51.14 ...so it can be brought to another level without the panes', (await t.at())[0] === 50, await t.at());
    await fv.click('#lk'); await sleep(200); await t.go(0, 38);     // 30 mm toward the head
    R.check('T51.15 linked again, the new match holds', (await t.f()) === 10, await t.f());
    // Link off in OnePacs, own button on: partner = the selected pane
    await t.link(false);
    R.check('T51.16 OnePacs\u2019s Link off unlinks it', /^:/.test(await chip()), await chip());
    await vp.evaluate(() => window.Session.set('activeViewport', 3));
    await fv.click('#lk'); await sleep(200);
    const b0 = await t.at(); await t.go(3, b0[3] > 50 ? b0[3] - 5 : b0[3] + 5);
    R.check('T51.17 its own button alone links it with the selected pane', (await t.f()) === (b0[3] > 50 ? 5 : 15) && (await t.at())[0] === b0[0], [b0, await t.at(), await t.f()]);
    await fv.click('#lk'); await sleep(200);
    // OnePacs's Link key (L), pressed in the window
    await vp.evaluate(() => { const b = document.getElementById('linkStackScroll'); b.addEventListener('click', () => { if (!window.__noLink) window.__link(!b.classList.contains('active')); }); });
    const lit = () => vp.evaluate(() => document.getElementById('linkStackScroll').classList.contains('active'));
    await fv.keyboard.press('l'); await sleep(400); const l1 = [await lit(), await chip()]; await fv.keyboard.press('l'); await sleep(400); const l2 = [await lit(), await chip()];
    R.check('T51.17b the Link key works from the window: OnePacs\u2019s Link on, then off', l1[0] && /^on:/.test(l1[1]) && !l2[0] && /^:/.test(l2[1]), [l1, l2]);
    await vp.evaluate(() => { window.__noLink = true; }); await fv.keyboard.press('l'); await sleep(400); const l3 = [await lit(), await chip()]; await fv.keyboard.press('l'); await sleep(400);
    R.check('T51.17c when OnePacs has nothing to link, the key links just the window', !l3[0] && /^on:/.test(l3[1]) && /^:/.test(await chip()), l3);
    // same exam: same position
    await t.link(true); await t.go(0, 40);
    await t.open('AX LUNG');
    R.check('T51.18 a series of the same exam opens at the position of the pane', (await t.f()) === 20, await t.f());
    await t.go(0, 60);
    R.check('T51.19 ...and stays there', (await t.f()) === 30, await t.f());
    // another exam opened while linked: same relative height, then matched
    await t.go(0, 30); await vp.evaluate(() => window.Session.set('activeViewport', 0)); await t.open('AX LOW');
    R.check('T51.20 another exam opened while linked begins at the same relative height', (await t.f()) === 75, await t.f());
    // coronal goes with the coronal pane only
    await t.open('COR OLD'); const c0 = await t.f(); await t.go(0, 80); const c1 = await t.f(); await t.go(2, 5);
    R.check('T51.21 a coronal does not follow axial panes', c0 === c1 && c1 !== (await t.f()), [c0, c1, await t.f()]);
    await t.open('NOPOS'); const p0 = await t.f(); await t.go(0, 10);
    R.check('T51.22 images without positions are not linked, and it says so', p0 === (await t.f()) && /^none:.*No match/.test(await chip()), [p0, await t.f(), await chip()]);
    if (process.env.SHOT) { await t.open('AX OLD'); await fv.setViewportSize({ width: 640, height: 720 }); await sleep(300); await fv.screenshot({ path: process.env.SHOT }); }
    await sleep(2500);
    R.check('T51.23 the second prior opened there is ticked too, the current exam never', JSON.stringify((await t.clicks()).sort()) === '["low+","old+"]', await t.clicks());
    R.check('T51.24 no page errors', !t.errs.length && !(await vp.evaluate(() => window.__errors.length)), t.errs);
    await t.ctx.close();
  }
  {
    const t = await fresh({ swFloatLink: false, reportCompare: false });
    await t.link(true); const fv = await t.open('AX LOW'); const i = await t.f(); await t.go(0, 60);
    R.check('T51.25 setting off: it does not follow OnePacs\u2019s Link', (await t.f()) === i, [i, await t.f()]);
    await fv.click('#lk'); await sleep(200); await t.go(0, 72);
    R.check('T51.26 ...but its own button still links it', (await t.f()) === i - 10, [i, await t.f()]);
    await sleep(3500);
    R.check('T51.27 comparison ticking off: nothing is ticked', (await t.clicks()).length === 0, await t.clicks());
    await t.ctx.close();
  }
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
