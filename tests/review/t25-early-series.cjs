// T25 (v4.4.0): a study picked in the pop-out lists its series at once, from the viewer's own
// records (OHIF display sets), while OnePacs's side list is still drawing its thumbnails (the
// radiologist's "few-second lag", Dec 18). Pictures come only from cornerstone's cache (nothing
// extra is downloaded); OnePacs's own thumbnails replace the stand-ins when they arrive. A row that
// OnePacs is slow to open is not clicked a second time (that closed it again).
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const REQ_ID = '0f6c2d0e-1111-2222-3333-444455556666';
const U = (n) => '1.2.840.77.' + n;
const SERVER = {};
for (let i = 1; i <= 8; i++) SERVER[U(i)] = { d: '2026' + String(13 - i).padStart(2, '0') + '14', desc: 'CT ABDOMEN/PELVIS W/CONTRAST', mod: 'CT', pid: 'P1', time: '211000' };
SERVER[U(8)].d = SERVER[U(7)].d;   // 7 and 8: same date, description and time = ambiguous
const OPENED = Object.keys(SERVER);
const prelude = (opt) => `
(() => {
  const SERVER = ${JSON.stringify(SERVER)};
  const OPENED = ${JSON.stringify(OPENED)};
  const OPT = ${JSON.stringify(opt)};
  const SER = ['AXIAL W', '5X5 COR', '5X5 SAG', 'SCOUT', 'DOSE REPORT', 'OTHER'];
  localStorage.setItem('OPWEBV-studyMetadataRequests', JSON.stringify([{ requestId: ${JSON.stringify(REQ_ID)}, studyMetadataRequest: { userIdentity: { userId: 'u', token: 'tok' }, studyUids: [OPENED[0]], includeHistory: true, filterAISeries: true } }]));
  if (OPT.how) localStorage.setItem('gm:onepacs-pan-revert-config', JSON.stringify(Object.assign({ swExpandHow: OPT.how }, OPT.cfg || {})));
  const list = []; const open = new Set([OPENED[0]]);
  window.__hdrClicks = {}; window.__csLoads = 0; window.__cache = new Map(); window.__rer = [];
  const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const sb = document.createElement('div'); sb.className = 'studyBrowser'; sb.style.cssText = 'position:absolute;left:0;top:40px;width:200px;bottom:0;overflow:auto';
  // OnePacs rebuilds its side list: a new element takes the old one's place.
  window.__rebuild = () => { const old = window.__sb || sb, nu = old.cloneNode(false); for (const s of list) nu.appendChild(drawItem(s)); old.replaceWith(nu); window.__sb = nu; };
  const drawItem = (s) => {
    const it = document.createElement('div'); it.className = 'studyBrowserItem';
    const h = document.createElement('div'); h.className = 'studyItemHeader';
    h.innerHTML = '<div class="studyDescription">' + s.studyDescription + '</div><div class="studyModality">CT</div><div class="studyDate">' + MON[+s.studyDate.slice(4, 6) - 1] + ' ' + (+s.studyDate.slice(6)) + ', ' + s.studyDate.slice(0, 4) + ' 21:10</div>';
    const fill = () => {
      it.querySelectorAll('.thumbnailEntry').forEach((e) => e.remove());
      if (!open.has(s.studyInstanceUid)) return;
      SER.forEach((n, k) => { const e = document.createElement('div'); e.className = 'thumbnailEntry'; e.innerHTML = '<canvas width="64" height="64"></canvas><div>' + n + '</div><div>' + (k + 1) + '</div>'; const c = e.querySelector('canvas').getContext('2d'); c.fillStyle = '#999'; c.fillRect(0, 0, 64, 64); it.appendChild(e); });
    };
    h.addEventListener('click', () => {
      const u = s.studyInstanceUid; window.__hdrClicks[u] = (window.__hdrClicks[u] || 0) + 1;
      if (open.has(u)) { open.delete(u); setTimeout(fill, OPT.react || 0); return; }
      open.add(u);
      s.displaySets.forEach((d) => { const id = d.images[Math.floor((d.images.length - 1) / 2)].imageId; if (!OPT.never) window.__cache.set(id, { promise: new Promise((r) => setTimeout(() => r({ columns: 64, rows: 64 }), OPT.pix || 600)) }); });
      if (!OPT.never) setTimeout(fill, OPT.thumbs || 2500);
      if (OPT.react) return;   // OnePacs changes nothing until its thumbnails are drawn
      it.classList.add('sel');
    });
    it.appendChild(h); fill();
    return it;
  };
  const draw = () => { sb.textContent = ''; for (const s of list) sb.appendChild(drawItem(s)); };
  document.addEventListener('DOMContentLoaded', () => { document.body.appendChild(sb); draw(); });
  for (const u of OPENED) {
    const v = SERVER[u];
    list.push({ studyInstanceUid: u, studyDescription: v.desc, patientId: v.pid, studyDate: v.d, studyTime: v.time, modalities: [v.mod], selected: true,
      displaySets: SER.map((n, k) => ({ displaySetInstanceUid: u + '.' + k + '.ds', seriesInstanceUid: u + '.' + k, seriesDescription: n, seriesNumber: k + 1, numImageFrames: 40 + k, images: Array.from({ length: 40 + k }, (_, i) => ({ imageId: 'wadouri:' + u + '.' + k + '/' + i })) })) });
  }
  window.OHIF = { viewerbase: { layoutManager: { viewportData: [], rerenderViewportWithNewDisplaySet: (i, ds) => window.__rer.push([i, ds.seriesInstanceUid]) } },
    viewer: { data: { studyInstanceUids: OPENED.slice() }, Studies: { all: () => list.slice() } } };
  window.cornerstone = { imageCache: { getImageLoadObject: (id) => window.__cache.get(id) || null }, loadAndCacheImage: (id) => { window.__csLoads++; (window.__csIds = window.__csIds || []).push(id); if (OPT.fail) return Promise.reject(new Error('404')); return Promise.resolve({ columns: 64, rows: 64 }); },
    renderToCanvas: (c) => { const x = c.getContext('2d'); x.fillStyle = '#0f0'; x.fillRect(0, 0, c.width, c.height); }, getEnabledElements: () => [], metaData: { get: () => null } };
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
    return { ctx, vp, pop };
  }
  const keyOf = (pop, i) => pop.evaluate((i) => [...document.querySelectorAll('#list .study')].filter((n) => !n.classList.contains('cur'))[i].dataset.key, i);
  const pick = (pop, key) => pop.evaluate((k) => document.querySelector('#list .study[data-key="' + CSS.escape(k) + '"]').click(), key);
  const strip = (pop, key) => pop.evaluate((k) => {
    const s = document.querySelector('#strips .strip[data-key="' + CSS.escape(k) + '"]'); if (!s) return null;
    const ths = [...s.querySelectorAll('.th')];
    return { n: ths.length, early: ths.filter((t) => t.classList.contains('early')).length, wait: !!s.querySelector('.wait'), labels: ths.map((t) => t.querySelector('.l').textContent), counts: ths.map((t) => (t.querySelector('.c') || {}).textContent || '') };
  }, key);
  const uidOfKey = (i) => OPENED[i + 1];

  // 1. Series at once, pictures from the cache, then OnePacs's own thumbnails.
  {
    const { ctx, vp, pop } = await fresh({ how: 'date', thumbs: 2500, pix: 600 });
    const key = await keyOf(pop, 0);
    await pick(pop, key);
    await sleep(250);
    const a = await strip(pop, key);
    R.check('T25.1 picked prior lists its 6 series within 250 ms (OnePacs still drawing)', a && a.n === 6 && !a.wait, JSON.stringify(a));
    R.check('T25.2 stand-ins carry the series names', a && a.labels.slice().sort().join() === ['AXIAL W', '5X5 COR', '5X5 SAG', 'SCOUT', 'DOSE REPORT', 'OTHER'].sort().join(), a && a.labels.join());
    R.check('T25.3 stand-ins carry the image count', a && a.counts.slice().sort().join() === '40 img,41 img,42 img,43 img,44 img,45 img', a && a.counts.join());
    R.check('T25.4 stand-ins shimmer until a picture is ready', a && a.early === 6, JSON.stringify(a));
    await sleep(1800);
    const b = await strip(pop, key);
    R.check('T25.5 pictures come from OnePacs\u2019s own downloads (cache), shimmer gone', b && b.n === 6 && b.early === 0, JSON.stringify(b));
    R.check('T25.6 nothing extra is downloaded (no loadAndCacheImage calls)', (await vp.evaluate(() => window.__csLoads)) === 0, String(await vp.evaluate(() => window.__csLoads)));
    // click a stand-in: loads through OHIF
    await pop.evaluate((k) => { const t = [...document.querySelectorAll('#strips .strip[data-key="' + CSS.escape(k) + '"] .th')].find((x) => x.querySelector('.l').textContent === '5X5 COR'); const r = t.getBoundingClientRect(); const o = { bubbles: true, clientX: r.x + 20, clientY: r.y + 20, button: 0, pointerId: 1 }; t.dispatchEvent(new PointerEvent('pointerdown', o)); t.dispatchEvent(new PointerEvent('pointerup', o)); document.dispatchEvent(new PointerEvent('pointerup', o)); t.dispatchEvent(new MouseEvent('click', o)); }, key);
    await sleep(900);
    const rer = await vp.evaluate(() => window.__rer.slice());
    R.check('T25.7 a click on a stand-in loads that series into a pane', rer.some((x) => x[1] === uidOfKey(0) + '.1'), JSON.stringify(rer));
    await sleep(1500);
    const st = await vp.evaluate((k) => { const s = window.__T.swStudies().find((x) => x.key === k); return { n: s.series.length, early: !!s.early }; }, key);
    R.check('T25.8 OnePacs\u2019s own thumbnails take over when they arrive', st.n === 6 && !st.early, JSON.stringify(st));
    const perf = await vp.evaluate(() => window.__T.perfReport());
    R.check('T25.9 performance check reports pick timing', /pop-out picks: series listed early 1x/.test(perf) && /row reacted \d+ ms \(date\), early series \d+ ms, OnePacs thumbnails \d+ ms/.test(perf), perf.split('\n').slice(-3).join(' | '));
    R.check('T25.10 the row was clicked once', (await vp.evaluate((u) => window.__hdrClicks[u], uidOfKey(0))) === 1);
    R.check('T25.11 no page errors', !(await vp.evaluate(() => window.__errors.length)), JSON.stringify(await vp.evaluate(() => window.__errors)));
    await ctx.close();
  }
  // 2. OnePacs slow to react to the click (nothing changes for 2 s): no second click closing it.
  {
    const { ctx, vp, pop } = await fresh({ how: 'date', react: 2000, thumbs: 2000 });
    const key = await keyOf(pop, 1);
    await pick(pop, key);
    await sleep(3500);
    const clicks = await vp.evaluate((u) => window.__hdrClicks[u], uidOfKey(1));
    const st = await vp.evaluate((k) => { const s = window.__T.swStudies().find((x) => x.key === k); return { n: s.series.length, early: !!s.early }; }, key);
    R.check('T25.12 a row slow to open is clicked only once', clicks === 1, 'clicks ' + clicks);
    R.check('T25.13 ...and its OnePacs thumbnails arrive', st.n === 6 && !st.early, JSON.stringify(st));
    await ctx.close();
  }
  // 3. Two studies with the same date, description and time: no guess, the usual wait.
  {
    const { ctx, vp, pop } = await fresh({ how: 'date', thumbs: 2500 });
    const keys = await pop.evaluate(() => [...document.querySelectorAll('#list .study')].map((n) => n.dataset.key));
    const key = keys[keys.length - 1];
    await pick(pop, key);
    await sleep(300);
    const a = await strip(pop, key);
    R.check('T25.14 ambiguous study: no stand-ins, loading boxes until OnePacs draws', a && a.n === 0 && a.wait, JSON.stringify(a));
    await ctx.close();
  }
  // 4. Setting off: the old wait.
  {
    const { ctx, vp, pop } = await fresh({ how: 'date', thumbs: 2500, cfg: { swEarlyTiles: false } });
    const key = await keyOf(pop, 0);
    await pick(pop, key);
    await sleep(300);
    const a = await strip(pop, key);
    R.check('T25.15 switch off: the loading boxes as before', a && a.n === 0 && a.wait, JSON.stringify(a));
    await sleep(2800);
    const b = await strip(pop, key);
    R.check('T25.16 switch off: OnePacs\u2019s thumbnails still show', b && b.n === 6 && b.early === 0, JSON.stringify(b));
    await ctx.close();
  }
  // 5. (v4.22.2) OnePacs rebuilt its list after the window opened: the first picked prior still gets
  // its pictures, with no other prior opened. (v4.22.1 left it gray: its watcher sat on the old list.)
  {
    const { ctx, vp, pop } = await fresh({ how: 'date', thumbs: 1500, pix: 60000 });
    await vp.evaluate(() => { window.__rebuild(); window.__T.swStudiesMemo.t = 0; window.__T.swRender(); });   // any redraw moves on to the new list
    const key = await keyOf(pop, 0);
    await pick(pop, key);
    await sleep(3000);
    const a = await strip(pop, key);
    // The same, but the row was read before the rebuild (its elements are gone by the time of the click).
    const key2 = await keyOf(pop, 1);
    await pop.evaluate((k) => { window.opener.__rebuild(); document.querySelector('#list .study[data-key="' + CSS.escape(k) + '"]').click(); }, key2);
    await sleep(3000);
    const a2 = await strip(pop, key2), c2 = await vp.evaluate((u) => window.__hdrClicks[u], uidOfKey(1));
    R.check('T25.23 list rebuilt just before the pick: the new row is clicked, once', c2 === 1 && a2 && a2.n === 6 && a2.early === 0, JSON.stringify([c2, a2]));
    R.check('T25.17 list rebuilt: thumbnails show without opening another prior', a && a.n === 6 && a.early === 0, JSON.stringify(a));
    const st = await vp.evaluate(() => ({ same: window.__T.swObsRoot === window.__sb, loads: window.__csLoads, perf: window.__T.perfReport() }));
    R.check('T25.18 the watcher sits on the new list, nothing extra downloaded', st.same && st.loads === 0 && /list watcher moved [1-9]/.test(st.perf), JSON.stringify([st.same, st.loads]));
    await ctx.close();
  }
  // 6. OnePacs never draws them, and the viewer window is covered (its own timers stop).
  {
    const { ctx, vp, pop } = await fresh({ how: 'date', never: true });
    await vp.evaluate(() => Object.defineProperty(document, 'hidden', { get: () => true }));
    const key = await keyOf(pop, 0);
    await pick(pop, key);
    await sleep(2200);
    const n0 = await vp.evaluate(() => window.__csLoads);
    await sleep(3800);
    const a = await strip(pop, key), ids = await vp.evaluate(() => window.__csIds || []);
    R.check('T25.19 OnePacs draws nothing: pictures come anyway, after 3 s', n0 === 0 && a && a.n === 6 && a.early === 0, JSON.stringify([n0, a]));
    R.check('T25.20 ...one image per series, of the picked prior only', ids.length === 6 && new Set(ids).size === 6 && ids.every((x) => x.includes(uidOfKey(0) + '.')), JSON.stringify(ids));
    await ctx.close();
  }
  // 7. The picture can't be loaded: the glow stops, the names stay, no endless retries.
  {
    const { ctx, vp, pop } = await fresh({ how: 'date', never: true, fail: true });
    const key = await keyOf(pop, 0);
    await pick(pop, key);
    await sleep(8500);
    const a = await strip(pop, key), n = await vp.evaluate(() => window.__csLoads);
    R.check('T25.21 failed pictures: no glow, asked once each', a && a.n === 6 && a.early === 0 && n === 6, JSON.stringify([n, a]));
    R.check('T25.22 no page errors', !(await vp.evaluate(() => window.__errors.length)));
    await ctx.close();
  }
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
