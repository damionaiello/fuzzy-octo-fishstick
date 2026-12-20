// T28 (v4.6.0): double-click a thumbnail in the series window = that series in a floating viewer
// window (the owner, Dec 20: check a prior without touching the viewer's hanging). Behind the ⚙ switch
// "Double-click a thumbnail to open it in a floating viewer" (off by default). With it on, a single
// click still loads into the selected pane once the double-click time has passed.
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const REQ_ID = '0f6c2d0e-1111-2222-3333-444455556677';
const U = (n) => '1.2.840.78.' + n;
const SERVER = {};
for (let i = 1; i <= 3; i++) SERVER[U(i)] = { d: '2026' + String(13 - i).padStart(2, '0') + '14', desc: 'XR ELBOW 3 VIEWS RIGHT', mod: 'CR', pid: 'P1', time: '10' + i + '000' };
const OPENED = Object.keys(SERVER);
const prelude = (opt) => `
(() => {
  const SERVER = ${JSON.stringify(SERVER)};
  const OPENED = ${JSON.stringify(OPENED)};
  const OPT = ${JSON.stringify(opt)};
  const SER = ['AP', 'LAT', 'OBLIQUE'];
  localStorage.setItem('OPWEBV-studyMetadataRequests', JSON.stringify([{ requestId: ${JSON.stringify(REQ_ID)}, studyMetadataRequest: { userIdentity: { userId: 'u', token: 'tok' }, studyUids: [OPENED[0]], includeHistory: true, filterAISeries: true } }]));
  localStorage.setItem('gm:onepacs-pan-revert-config', JSON.stringify(Object.assign({ swExpandHow: 'date' }, OPT.cfg || {})));
  const list = []; const open = new Set([OPENED[0]]);
  window.__rer = []; window.__loads = [];
  const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const sb = document.createElement('div'); sb.className = 'studyBrowser'; sb.style.cssText = 'position:absolute;left:0;top:40px;width:200px;bottom:0;overflow:auto';
  const drawItem = (s) => {
    const it = document.createElement('div'); it.className = 'studyBrowserItem';
    const h = document.createElement('div'); h.className = 'studyItemHeader';
    h.innerHTML = '<div class="studyDescription">' + s.studyDescription + '</div><div class="studyModality">CR</div><div class="studyDate">' + MON[+s.studyDate.slice(4, 6) - 1] + ' ' + (+s.studyDate.slice(6)) + ', ' + s.studyDate.slice(0, 4) + ' 10:' + s.studyTime.slice(2, 4) + '</div>';
    h.addEventListener('click', () => { const u = s.studyInstanceUid; if (open.has(u)) open.delete(u); else { open.add(u); it.classList.add('sel'); } });
    it.appendChild(h);
    return it;
  };
  document.addEventListener('DOMContentLoaded', () => { document.body.appendChild(sb); for (const s of list) sb.appendChild(drawItem(s)); });
  for (const u of OPENED) {
    const v = SERVER[u];
    list.push({ studyInstanceUid: u, studyDescription: v.desc, patientId: v.pid, studyDate: v.d, studyTime: v.time, modalities: [v.mod], selected: true,
      displaySets: SER.map((n, k) => ({ displaySetInstanceUid: u + '.' + k + '.ds', seriesInstanceUid: u + '.' + k, seriesDescription: n, seriesNumber: k + 1, modality: 'CR', numImageFrames: 20 + k, images: Array.from({ length: 20 + k }, (_, i) => ({ imageId: 'wadouri:' + u + '.' + k + '/' + i })) })) });
  }
  window.OHIF = { viewerbase: { layoutManager: { viewportData: [], rerenderViewportWithNewDisplaySet: (i, ds) => window.__rer.push([i, ds.seriesInstanceUid]) } },
    viewer: { data: { studyInstanceUids: OPENED.slice() }, Studies: { all: () => list.slice() } } };
  // Images: 64 x 48, values 0..1023 left to right (a ramp), CT-like slope/intercept.
  const mk = (id) => { const W = 64, H = 48, px = new Int16Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px[y * W + x] = Math.round(x * 1023 / (W - 1)); return { imageId: id, columns: W, rows: H, width: W, height: H, color: false, minPixelValue: 0, maxPixelValue: 1023, slope: 1, intercept: -512, windowWidth: 1024, windowCenter: 0, rowPixelSpacing: 1, columnPixelSpacing: 1, getPixelData: () => px }; };
  const cache = new Map();
  window.cornerstone = { imageCache: { getImageLoadObject: (id) => cache.get(id) || null },
    loadAndCacheImage: (id) => { window.__loads.push(id); const p = new Promise((r) => setTimeout(() => r(mk(id)), 20)); cache.set(id, { promise: p }); return p; },
    renderToCanvas: (c) => { const x = c.getContext('2d'); x.fillStyle = '#888'; x.fillRect(0, 0, c.width, c.height); }, getEnabledElements: () => [], metaData: { get: () => null } };
})();`;

(async () => {
  const R = results();
  const browser = await launch();
  async function fresh(opt) {
    const { ctx } = await newContext(browser, { script, viewerPrelude: prelude(opt || {}) });
    const vp = await ctx.newPage();
    await vp.goto(HOST + '/viewer/view/' + REQ_ID);
    await sleep(3000);
    const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
    await sleep(1500);
    const key = await pop.evaluate(() => [...document.querySelectorAll('#list .study')].filter((n) => !n.classList.contains('cur'))[0].dataset.key);
    await pop.evaluate((k) => document.querySelector('#list .study[data-key="' + CSS.escape(k) + '"]').click(), key);
    await sleep(1200);
    return { ctx, vp, pop, key };
  }
  const press = (pop, key, name) => pop.evaluate(([k, name]) => {
    const t = [...document.querySelectorAll('#strips .strip[data-key="' + CSS.escape(k) + '"] .th')].find((x) => x.querySelector('.l').textContent === name);
    if (!t) return false;
    const r = t.getBoundingClientRect(); const o = { bubbles: true, clientX: r.x + 20, clientY: r.y + 20, button: 0, pointerId: 1 };
    t.dispatchEvent(new PointerEvent('pointerdown', o)); t.dispatchEvent(new PointerEvent('pointerup', o)); document.dispatchEvent(new PointerEvent('pointerup', o));
    return true;
  }, [key, name]);
  const dbl = async (pop, key, name) => { const a = await press(pop, key, name); await sleep(120); const b = await press(pop, key, name); return a && b; };
  const fvState = (fv) => fv.evaluate(() => {
    const c = document.querySelector('#cv canvas'); const x = c.getContext('2d');
    const px = (fx, fy) => [...x.getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data].slice(0, 3);
    return { title: document.title, name: document.getElementById('fn').textContent, info: document.getElementById('fi').textContent, date: document.getElementById('fd').textContent, left: px(0.3, 0.5), mid: px(0.5, 0.5), right: px(0.7, 0.5), cw: c.width };
  });

  // 1. Switch off (default): a double-click is two ordinary clicks, no floating window.
  {
    const { ctx, vp, pop, key } = await fresh({});
    let opened = 0; ctx.on('page', () => opened++);
    R.check('T28.1 the switch is off by default', (await vp.evaluate(() => window.__T.cfg.swFloatDbl)) === false);
    R.check('T28.2 switch off: thumbnails are there to click', await dbl(pop, key, 'LAT'));
    await sleep(800);
    const rer = await vp.evaluate(() => window.__rer.slice());
    R.check('T28.3 switch off: the click loads into a pane at once, no floating window', rer.length >= 1 && opened === 0, JSON.stringify({ rer, opened }));
    await ctx.close();
  }
  // 2. Switch on.
  {
    const { ctx, vp, pop, key } = await fresh({ cfg: { swFloatDbl: true } });
    // single click: loads after the double-click wait, no window
    let pages = []; ctx.on('page', (p) => pages.push(p));
    await press(pop, key, 'AP');
    await sleep(100);
    const early = await vp.evaluate(() => window.__rer.length);
    await sleep(600);
    const late = await vp.evaluate(() => window.__rer.slice());
    R.check('T28.4 switch on: a single click still loads into the selected pane (after the double-click wait)', early === 0 && late.length === 1 && /\.0$/.test(late[0][1]) && pages.length === 0, JSON.stringify({ early, late, pages: pages.length }));
    // double click: floating window, no pane load
    await dbl(pop, key, 'LAT');
    await sleep(1200);
    const rer2 = await vp.evaluate(() => window.__rer.length);
    const fv = pages.find((p) => /about:blank/.test(p.url()));
    R.check('T28.5 a double-click opens a floating window and loads nothing into the viewer', !!fv && rer2 === 1, JSON.stringify({ pages: pages.length, rer2 }));
    if (fv) {
      let s = await fvState(fv);
      R.check('T28.6 the window names the study and the series', /XR ELBOW 3 VIEWS RIGHT/.test(s.name) && /LAT/.test(s.name) && /Floating viewer/.test(s.title), JSON.stringify(s));
      R.check('T28.7 the study date is shown (orange date like the panes)', /2026/.test(s.date), s.date);
      R.check('T28.8 it starts on the first image of an X-ray series, count shown', /^1 \/ 21/.test(s.info), s.info);
      R.check('T28.9 the image is drawn with its own W/L (ramp: dark left, bright right)', s.left[0] < s.mid[0] && s.mid[0] < s.right[0] && s.right[0] > 100, JSON.stringify(s));
      await fv.mouse.move(300, 300); await fv.mouse.wheel(0, 100); await sleep(300);
      s = await fvState(fv);
      R.check('T28.10 the wheel steps to the next image', /^2 \/ 21/.test(s.info), s.info);
      await fv.keyboard.press('End'); await sleep(300);
      s = await fvState(fv);
      R.check('T28.11 End jumps to the last image', /^21 \/ 21/.test(s.info), s.info);
      await fv.keyboard.press('ArrowUp'); await sleep(300);
      s = await fvState(fv);
      R.check('T28.12 arrow up steps back', /^20 \/ 21/.test(s.info), s.info);
      const w0 = /W (\d+)/.exec(s.info);
      await fv.mouse.move(300, 300); await fv.mouse.down(); await fv.mouse.move(360, 300, { steps: 4 }); await fv.mouse.up(); await sleep(200);
      const s2 = await fvState(fv);
      const w1 = /W (\d+)/.exec(s2.info);
      R.check('T28.13 a left drag changes the window width', w0 && w1 && +w1[1] > +w0[1], s.info + ' -> ' + s2.info);
      const rer3 = await vp.evaluate(() => window.__rer.length);
      R.check('T28.14 working in the window leaves the viewer\u2019s panes alone', rer3 === 1, String(rer3));
      // another double-click: same window, new series
      await dbl(pop, key, 'OBLIQUE'); await sleep(1000);
      const s3 = await fvState(fv);
      R.check('T28.15 the next double-click reuses the same window with the new series', pages.length === 1 && /OBLIQUE/.test(s3.name) && /^1 \/ 22/.test(s3.info), JSON.stringify({ n: pages.length, s3 }));
      const errs = await vp.evaluate(() => window.__errors.slice());
      R.check('T28.16 no page errors', !errs.length, JSON.stringify(errs));
      try { await fv.keyboard.press('Escape'); } catch (e) {} await sleep(400);
      R.check('T28.17 Esc closes the window', fv.isClosed(), String(fv.isClosed()));
      await dbl(pop, key, 'AP'); await sleep(1200);
      R.check('T28.18 a double-click after closing opens it again', pages.length === 2 && !pages[1].isClosed(), String(pages.length));
      const pos = await vp.evaluate(() => window.__T.cfg.swFloatPos);
      R.check('T28.19 the window\u2019s place and size are remembered', pos && pos.w > 200, JSON.stringify(pos));
    }
    await ctx.close();
  }
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
