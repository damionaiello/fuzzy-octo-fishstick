// T28 (v4.6.0): double-click a thumbnail in the series window = that series in a floating viewer
// window (the owner, Dec 20: check a prior without touching the viewer's hanging). Behind the ⚙ switch
// "Double-click a thumbnail to open it in a floating viewer" (off by default). With it on, a single
// click still loads into the selected pane once the double-click time has passed.
// v4.20.0: the window uses the radiologist's own mouse buttons (the viewer's toolbar), two-button
// drags, Reverse zoom, Flip scroll, OnePacs W/L preset keys and the right-click presets.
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
  // Toolbar: the left button's tool, then the right button's. A viewer pane whose W/L OnePacs's own commands set.
  window.__tools = (l, r) => { const tb = document.getElementById('toolbar'); if (!tb.children.length) for (let i = 0; i < 2; i++) { const d = document.createElement('div'); d.style.cssText = 'display:inline-block;padding:4px 12px'; tb.appendChild(d); } tb.children[0].textContent = l; tb.children[1].textContent = r; };
  document.addEventListener('DOMContentLoaded', () => { window.__tools((OPT.tools || ['W/L', 'Zoom'])[0], (OPT.tools || ['W/L', 'Zoom'])[1]); document.body.appendChild(sb); for (const s of list) sb.appendChild(drawItem(s)); });
  for (const u of OPENED) {
    const v = SERVER[u];
    list.push({ studyInstanceUid: u, studyDescription: v.desc, patientId: v.pid, studyDate: v.d, studyTime: v.time, modalities: [v.mod], selected: true,
      displaySets: SER.map((n, k) => ({ displaySetInstanceUid: u + '.' + k + '.ds', seriesInstanceUid: u + '.' + k, seriesDescription: n, seriesNumber: k + 1, modality: OPT.mod || 'CR', studyInstanceUid: u, numImageFrames: OPT.one ? 1 : 20 + k, images: Array.from({ length: OPT.one ? 1 : 20 + k }, (_, i) => ({ imageId: 'wadouri:' + u + '.' + k + '/' + i })) })) });
  }
  window.OHIF = { viewerbase: { layoutManager: { viewportData: [], rerenderViewportWithNewDisplaySet: (i, ds) => window.__rer.push([i, ds.seriesInstanceUid]) } },
    viewer: { data: { studyInstanceUids: OPENED.slice() }, Studies: { all: () => list.slice() } } };
  // Images: 64 x 48, values 0..1023 left to right (a ramp), CT-like slope/intercept.
  const mk = (id) => { const W = 64, H = 48, px = new Int16Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px[y * W + x] = Math.round(x * 1023 / (W - 1)); return { imageId: id, columns: W, rows: H, width: W, height: H, color: false, minPixelValue: 0, maxPixelValue: 1023, slope: 1, intercept: -512, windowWidth: 1024, windowCenter: 0, rowPixelSpacing: 1, columnPixelSpacing: 1, getPixelData: () => px }; };
  const cache = new Map();
  window.cornerstone = { imageCache: { getImageLoadObject: (id) => cache.get(id) || null },
    loadAndCacheImage: (id) => { window.__loads.push(id); const p = new Promise((r) => setTimeout(() => r(mk(id)), 20)); cache.set(id, { promise: p }); return p; },
    renderToCanvas: (c) => { const x = c.getContext('2d'); x.fillStyle = '#888'; x.fillRect(0, 0, c.width, c.height); }, getEnabledElements: () => (window.__pane ? [{ element: window.__pane }] : []), metaData: { get: () => null } };
  if (OPT.keys) {
    const C = window.cornerstone, en = { image: mk('wadouri:main/0'), viewport: { voi: { windowWidth: 400, windowCenter: 40 }, scale: 1, translation: { x: 0, y: 0 } } };
    document.addEventListener('DOMContentLoaded', () => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;left:220px;top:60px;width:300px;height:300px'; document.body.appendChild(d); window.__pane = d; });
    window.__mainSets = 0; window.__main = en;
    C.getEnabledElement = () => en; C.getViewport = () => ({ ...en.viewport, voi: { ...en.viewport.voi } });
    C.setViewport = (el, vp) => { window.__mainSets++; en.viewport = vp; };
    const set = (ww, wc) => () => { const vp = C.getViewport(window.__pane); vp.voi.windowWidth = ww; vp.voi.windowCenter = wc; C.setViewport(window.__pane, vp); };
    window.OHIF.hotkeys = { contexts: { viewer: { name: 'viewer', definitions: { WLPresetDefault: '9', WLPreset0: '1', WLPreset1: '2', WLPreset2: '3', pan: 'P', stackScroll: 'S', length: 'M', zoom: 'Z', invert: 'I' } } } };
    window.OHIF.commands = { contexts: { viewer: {
      WLPresetDefault: { name: 'W/L Preset: Default', action() {} }, WLPreset0: { name: 'W/L Preset: Soft Tissue', action: set(350, 50) },
      WLPreset1: { name: 'W/L Preset: Lung', action: () => { en.viewport.voi = { windowWidth: 1500, windowCenter: -600 }; } },      // sets it without setViewport
      WLPreset2: { name: 'W/L Preset: Late', action: () => setTimeout(() => { en.viewport.voi = { windowWidth: 90, windowCenter: 35 }; }, 60) } } } };
    // The real cornerstone library is read-only: its functions are getters that cannot be replaced.
    const ro = {}; for (const k of Object.keys(C)) Object.defineProperty(ro, k, { enumerable: true, get: () => C[k] });
    window.cornerstone = ro;
    document.addEventListener('keydown', (e) => { const t = { p: 'Pan', s: 'Stack', z: 'Zoom', m: 'Length' }[e.key]; if (t) window.__tools(t, document.getElementById('toolbar').children[1].textContent); });
  }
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
  // 3. The radiologist's own mouse buttons and presets (CT).
  {
    const { ctx, vp, pop, key } = await fresh({ mod: 'CT', keys: true, tools: ['Pan', 'Stack'], cfg: { swFloatDbl: true } });
    const pages = []; ctx.on('page', (p) => pages.push(p));
    await dbl(pop, key, 'LAT'); await sleep(1200);
    const fv = pages[0];
    const st = () => vp.evaluate(() => { const s = window.__T.FV.st, w = window.__T.fvWl(s); return { i: s.i, ww: Math.round(w.ww), wc: Math.round(w.wc), zoom: s.zoom, x: s.panX, y: s.panY, inv: s.invert, mag: !!s.mag }; });
    const drag = async (buttons, dx, dy) => { await fv.mouse.move(300, 300); for (const b of buttons) await fv.mouse.down({ button: b }); await fv.mouse.move(300 + dx / 2, 300 + dy / 2); await fv.mouse.move(300 + dx, 300 + dy); for (const b of buttons) await fv.mouse.up({ button: b }); await sleep(150); };
    const tools = (l, r) => vp.evaluate(([l, r]) => window.__tools(l, r), [l, r]);
    const foot = () => fv.evaluate(() => document.querySelector('footer').textContent);
    const menu = () => fv.evaluate(() => [...document.querySelectorAll('#wlm [data-preset]')].map((b) => b.dataset.preset));
    let a = await st(), b;
    R.check('T28.20 the footer names the buttons as the viewer has them', /Left: Pan .*Right: Stack .*Wheel\+Right: Zoom .*Left\+Right: W\/L/.test(await foot()), await foot());
    await drag(['left'], 40, 20); b = await st();
    R.check('T28.21 left = Pan in the viewer: a left drag pans here, W/L untouched', b.x === a.x + 40 && b.y === a.y + 20 && b.ww === a.ww, JSON.stringify(b));
    a = b; await drag(['right'], 0, 100); b = await st();
    R.check('T28.22 right = Stack: a right drag down moves forward through the images, no menu', b.i > a.i && b.zoom === 1 && !(await menu()).length, JSON.stringify([a.i, b.i]));
    a = b; await drag(['middle', 'right'], 0, 100); b = await st();
    R.check('T28.23 wheel + right drag zooms, down = in (the viewer\u2019s speed: 1.7x per 100 px)', Math.abs(b.zoom - 1.7) < 0.01 && b.i === a.i, JSON.stringify(b));
    a = b; await drag(['left', 'right'], 100, 0); b = await st();
    R.check('T28.24 left + right drag is W/L', b.ww > a.ww + 80 && b.i === a.i && Math.abs(b.x - a.x) < 1, JSON.stringify([a, b]));
    await vp.evaluate(() => { window.__T.cfg.invertZoom = true; });
    await tools('Zoom', 'W/L'); a = b; await drag(['left'], 0, 100); b = await st();
    R.check('T28.25 the toolbar changed to Zoom: the left button follows, and Reverse zoom applies', Math.abs(b.zoom - 1) < 0.01, JSON.stringify(b));
    await vp.evaluate(() => { window.__T.cfg.invertZoom = false; });
    a = b; await drag(['right'], 50, 0); b = await st();
    R.check('T28.26 ...and right = W/L', b.ww > a.ww + 30 && b.zoom === a.zoom, JSON.stringify(b));
    await vp.evaluate(() => { window.__T.cfg.lastLeftTool = 'Stack'; }); await tools('Length', 'Zoom');
    a = b; await drag(['left'], 0, 60); b = await st();
    R.check('T28.27 a measuring tool on the left counts as the usual tool (Stack)', b.i > a.i && b.x === a.x, JSON.stringify([a.i, b.i]));
    await tools('Mag', 'Zoom'); await fv.mouse.move(300, 300); await fv.mouse.down(); await fv.mouse.move(310, 310); a = await st(); await fv.mouse.up(); b = await st();
    R.check('T28.28 Mag shows only while the button is held', a.mag && !b.mag, JSON.stringify([a.mag, b.mag]));
    // OnePacs's numbered presets
    const main = () => vp.evaluate(() => JSON.stringify(window.__main.viewport.voi));
    const m0 = await main();
    await fv.keyboard.press('1'); await sleep(200); b = await st();
    R.check('T28.29 OnePacs preset key 1 sets that preset\u2019s W/L here', b.ww === 350 && b.wc === 50 && /Soft Tissue/.test(await foot()), JSON.stringify(b) + await foot());
    R.check('T28.30 ...and the viewer\u2019s pane has its own W/L back before anything is painted', (await main()) === m0 && (await vp.evaluate(() => { window.__T.fvAskPreset('WLPreset0'); return JSON.stringify(window.__main.viewport.voi); })) === m0, await main());
    await sleep(100);
    await vp.evaluate(() => { window.__main.viewport.voi = { windowWidth: 350, windowCenter: 50 }; window.__T.fvAsked.clear(); window.__T.fvSetWl(700, 70, 'x'); });
    await fv.keyboard.press('1'); await sleep(600); b = await st();
    R.check('T28.30b a preset the viewer\u2019s pane already has works too', b.ww === 350 && b.wc === 50 && (await main()) === '{"windowWidth":350,"windowCenter":50}', JSON.stringify(b) + await main());
    await vp.evaluate((v) => { window.__main.viewport.voi = JSON.parse(v); }, m0);
    await fv.keyboard.press('2'); await sleep(200); b = await st();
    R.check('T28.31 a preset OnePacs sets another way is read too, and the pane is put back', b.ww === 1500 && b.wc === -600 && (await main()) === m0, JSON.stringify(b) + await main());
    await fv.keyboard.press('3'); await sleep(500); b = await st();
    R.check('T28.32 the same when OnePacs answers late', b.ww === 90 && b.wc === 35 && (await main()) === m0, JSON.stringify(b) + await main());
    await fv.keyboard.press('ArrowDown'); await sleep(200);
    R.check('T28.33 the preset stays while moving through the images', (await st()).ww === 90);
    await fv.keyboard.press('9'); await sleep(200); b = await st();
    R.check('T28.34 the Default preset = the image\u2019s own W/L', b.ww === 1024 && b.wc === 0, JSON.stringify(b));
    // right-click presets
    await fv.mouse.click(300, 300, { button: 'right' }); await sleep(150);
    R.check('T28.35 a right click offers the ring\u2019s presets', (await menu()).join() === 'Abdomen,Bone,Lung,Brain,Vascular,Mediast.', (await menu()).join());
    if (process.env.SHOT) await fv.screenshot({ path: process.env.SHOT });
    await fv.click('#wlm button[data-preset="Bone"]'); await sleep(150); b = await st();
    R.check('T28.36 picking Bone sets 2000 / 500 and closes the menu', b.ww === 2000 && b.wc === 500 && !(await menu()).length, JSON.stringify(b));
    await fv.mouse.click(300, 300, { button: 'right' }); await sleep(100); await fv.keyboard.press('Escape'); await sleep(200);
    R.check('T28.37 Esc closes the menu first, not the window', !fv.isClosed() && !(await menu()).length);
    // tool keys
    await fv.keyboard.press('p'); await sleep(500);
    R.check('T28.38 the Pan key picks Pan for the left button, here and in the viewer', /Left: Pan/.test(await foot()) && (await vp.evaluate(() => document.getElementById('toolbar').children[0].textContent)) === 'Pan', await foot());
    await fv.keyboard.press('m'); await sleep(300);
    R.check('T28.39 a measuring key does nothing here', (await vp.evaluate(() => document.getElementById('toolbar').children[0].textContent)) === 'Pan');
    // v4.23.0: the viewer's own ring
    const ring = async () => { await fv.mouse.click(300, 300, { button: 'right' }); await sleep(120); };
    const click = async (sel) => { await fv.click(sel); await sleep(350); };
    await ring();
    const want = await vp.evaluate(() => { const c = window.__T.cfg; return c.radialTools.join(); });
    const got = await fv.evaluate(() => [...document.querySelectorAll('#wlm .tl[data-tool]')].map((b) => b.dataset.tool).join());
    R.check('T28.46 the menu has the ring\u2019s tools in the ring\u2019s order, plus More, settings, mouse and flip chips', got === want && (await fv.evaluate(() => !!document.querySelector('[data-more]') && document.querySelectorAll('#wlm .ch').length === 3)), got);
    // same places as the viewer's own ring, measured from the \u2715
    const at = (pg, sel, x) => pg.evaluate(([sel, x]) => { const mid = (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }; const o = mid([...document.querySelectorAll('button')].find((b) => b.textContent === '\u2715')); return [...document.querySelectorAll(sel)].map((e) => { const p = mid(e); return (e.dataset[x]) + ':' + Math.round(p[0] - o[0]) + ',' + Math.round(p[1] - o[1]); }).join(' '); }, [sel, x]);
    await vp.evaluate(() => { window.__T.openRadial(640, 400); });
    const p1 = await at(vp, 'button[data-ring-tool]', 'ringTool'), p2 = await at(fv, '#wlm .tl[data-tool]', 'tool');
    R.check('T28.47 each tool sits where the viewer\u2019s ring has it', p1 && p1 === p2, p1 + ' | ' + p2);
    await vp.evaluate(() => window.__T.closeRadial());
    if (process.env.SHOT) await fv.screenshot({ path: process.env.SHOT + '.ring.png' });
    await click('#wlm [data-tool="Length"]');
    R.check('T28.48 a measuring tool is gray and says why; the viewer\u2019s button is unchanged', /main viewer/.test(await foot()) && (await fv.evaluate(() => document.querySelector('[data-tool="Length"]').classList.contains('no'))) && (await vp.evaluate(() => document.getElementById('toolbar').children[0].textContent)) === 'Pan', await foot());
    await click('#wlm [data-tool="Stack"]');
    R.check('T28.49 Stack from the menu sets the left button in both windows', (await vp.evaluate(() => document.getElementById('toolbar').children[0].textContent)) === 'Stack' && /Left: Stack/.test(await foot()), await foot());
    await ring(); await click('#wlm [data-tool="Rotate"]');
    await vp.evaluate(() => { const s = window.__T.FV.st; s.panX = 0; s.panY = 0; });
    const c0 = await fv.evaluate(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await fv.mouse.move(c0[0] + 150, c0[1]); await fv.mouse.down(); await fv.mouse.move(c0[0] + 100, c0[1] + 100, { steps: 3 }); await fv.mouse.move(c0[0], c0[1] + 150, { steps: 3 }); await fv.mouse.up(); await sleep(150);
    const px = await fvState(fv), deg = await vp.evaluate(() => window.__T.FV.st.rot);
    R.check('T28.50 Free rotate: a quarter turn drags the image to 90\u00b0 (the ramp no longer runs left to right)', deg === 90 && Math.abs(px.left[0] - px.right[0]) < 3, deg + ' ' + JSON.stringify([px.left, px.right]));
    await fv.mouse.dblclick(c0[0], c0[1]); await sleep(150);
    R.check('T28.51 double-click = 0\u00b0, Esc ends Free rotate without closing the window', (await vp.evaluate(() => window.__T.FV.st.rot)) === 0 && (await fv.keyboard.press('Escape'), await sleep(150), !fv.isClosed()) && !(await vp.evaluate(() => window.__T.FV.st.rotOn)));
    await ring(); await click('[data-chip="flip"]');
    R.check('T28.52 Flip scroll from the menu', await vp.evaluate(() => { const T = window.__T, on = T.fvFlipped(T.FV.st); T.cfg.flipSeries = {}; return on; }), await foot());
    await ring(); await click('[data-chip="mouse"]');
    if (process.env.SHOT) await fv.screenshot({ path: process.env.SHOT + '.mouse.png' });
    R.check('T28.53 the mouse-button list marks the current tools', (await fv.evaluate(() => [...document.querySelectorAll('#wlm .mm .on')].map((b) => b.className[0] + b.parentNode.dataset.row).join())) === 'LStack,RZoom', await fv.evaluate(() => (document.querySelector('.mm') || {}).textContent));
    await fv.keyboard.press('Escape'); await sleep(100);
    // flipped scrolling
    await vp.evaluate(() => { const s = window.__T.FV.st; window.__T.cfg.flipSeries = { [s.studyUid + '|*']: 1 }; });
    a = await st(); await fv.mouse.move(300, 300); await fv.mouse.wheel(0, 100); await sleep(200); b = await st();
    R.check('T28.40 a series with Flip scroll scrolls backwards here too', b.i === a.i - 1, JSON.stringify([a.i, b.i]));
    const errs = await vp.evaluate(() => window.__errors.slice());
    R.check('T28.41 no page errors', !errs.length, JSON.stringify(errs));
    await ctx.close();
  }
  // 4. Plain films with one image per series: the wheel steps series; Auto / Original on right click.
  {
    const { ctx, vp, pop, key } = await fresh({ one: true, cfg: { swFloatDbl: true } });
    const pages = []; ctx.on('page', (p) => pages.push(p));
    await dbl(pop, key, 'AP'); await sleep(1200);
    const fv = pages[0], name = () => fv.evaluate(() => document.querySelector('#fn b').textContent);
    await fv.mouse.move(300, 300); await fv.mouse.wheel(0, 100); await sleep(500);
    const n1 = await name(); await fv.mouse.wheel(0, -100); await sleep(500);
    R.check('T28.42 one-image series: the wheel steps to the next series and back', n1 === 'LAT' && (await name()) === 'AP', n1 + ' ' + await name());
    await fv.mouse.click(300, 300, { button: 'right' }); await sleep(150);
    R.check('T28.43 an X-ray offers Auto and Original', (await fv.evaluate(() => [...document.querySelectorAll('#wlm [data-preset]')].map((b) => b.dataset.preset).join())) === 'Auto,Original');
    await fv.click('#wlm button[data-preset="Auto"]'); await sleep(150);
    R.check('T28.44 Auto sets a window', /Auto/.test(await fv.evaluate(() => document.querySelector('footer').textContent)), await fv.evaluate(() => document.querySelector('footer').textContent));
    const errs = await vp.evaluate(() => window.__errors.slice());
    R.check('T28.45 no page errors', !errs.length, JSON.stringify(errs));
    await ctx.close();
  }
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
