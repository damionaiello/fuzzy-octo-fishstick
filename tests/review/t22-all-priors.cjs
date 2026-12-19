// T22 (v3.96.0): every Study History prior in the viewer. The viewer asks the reporting window for
// its Study History and the pop-out lists the priors the viewer wasn't opened with. NOTHING is asked
// from the server until one is clicked; then only that one is fetched through OnePacs's own
// 'getStudies' call (mocked here) and added to OHIF.viewer.Studies. Same patient only.
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const REQ_ID = '0f6c2d0e-1111-2222-3333-444455556666';
const U = (n) => '1.2.840.99.' + n;
// Server's studies: 1 = current, 2-3 opened priors, 4-7 missing (7 = another patient), 8 = missing but unknown to the server
const SERVER = {
  [U(1)]: { d: '20261217', desc: 'XR CHEST PORTABLE', mod: 'DX', pid: 'P1' },
  [U(2)]: { d: '20260122', desc: 'XR CHEST PORTABLE', mod: 'DX', pid: 'P1' },
  [U(3)]: { d: '20260120', desc: 'XR CHEST PORTABLE', mod: 'DX', pid: 'P1' },
  [U(4)]: { d: '20261015', desc: 'CT CHEST WO CONTRAST', mod: 'CT', pid: 'P1' },
  [U(5)]: { d: '20260801', desc: 'US RENAL TRANSPLANT', mod: 'US', pid: 'P1' },
  [U(6)]: { d: '20250301', desc: 'NM BONE SCAN', mod: 'NM', pid: 'P1' },
  [U(7)]: { d: '20250101', desc: 'CT HEAD', mod: 'CT', pid: 'OTHER' },
};
const prelude = (opened, opt) => `
(() => {
  const SERVER = ${JSON.stringify(SERVER)};
  const OPENED = ${JSON.stringify(opened)};
  const mk = (uid) => { const s = SERVER[uid]; return { studyInstanceUid: uid, studyDescription: s.desc, patientName: 'MOCK^PATIENT', patientId: s.pid, studyDate: s.d, studyTime: '101500', modalities: [s.mod], priorFor: null,
    seriesList: [{ seriesInstanceUid: uid + '.1', seriesDescription: 'AXIAL 5MM', seriesNumber: '1', modality: s.mod, instances: [{ sopInstanceUid: uid + '.1.1', urls: { 0: '/wadop?studyUID=' + uid, 1: 'websocket:x' } }] }] }; };
  localStorage.setItem('OPWEBV-studyMetadataRequests', JSON.stringify([
    { requestId: 'older-request', studyMetadataRequest: { userIdentity: { userId: 'u', token: 'old' }, studyUids: ['9.9.9.9.9'], includeHistory: true, filterAISeries: true } },
    { requestId: ${JSON.stringify(REQ_ID)}, studyMetadataRequest: { userIdentity: { userId: 'u', token: 'tok' }, studyUids: [OPENED[0]], includeHistory: true, filterAISeries: true } }]));
  const list = [];
  const sb = document.createElement('div'); sb.className = 'studyBrowser'; sb.style.cssText = 'position:absolute;left:0;top:40px;width:200px';
  const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const draw = () => { sb.textContent = ''; for (const s of list) { if (s.__undated) { const it = document.createElement('div'); it.className = 'studyBrowserItem'; it.innerHTML = '<div>' + s.studyDescription + '</div><div>' + s.modalities[0] + '</div><div class="thumbnailEntry"><canvas width="40" height="40"></canvas><div>AP</div></div>'; sb.appendChild(it); continue; } const it = document.createElement('div'); it.className = 'studyBrowserItem'; it.innerHTML = '<div>' + s.studyDescription + '</div><div>' + s.modalities[0] + '</div><div>' + MON[+s.studyDate.slice(4, 6) - 1] + ' ' + (+s.studyDate.slice(6)) + ', ' + s.studyDate.slice(0, 4) + '</div>'; sb.appendChild(it); } };
  document.addEventListener('DOMContentLoaded', () => { document.body.appendChild(sb); draw(); });
  class StudyMetadata { constructor(s, id) { this.s = s; this.id = id; } setDisplaySets(d) { this.ds = d; } }
  window.__inserted = []; window.__calls = [];
  window.OHIF = { metadata: { StudyMetadata }, viewerbase: { sortingManager: { getDisplaySets: (sm) => sm.s.seriesList.map((x) => ({ displaySetInstanceUid: x.seriesInstanceUid + '.ds', seriesInstanceUid: x.seriesInstanceUid, seriesDescription: x.seriesDescription, numImageFrames: 3, images: [0, 1, 2].map((k) => ({ getImageId: () => 'wadouri:' + x.seriesInstanceUid + '/' + k })) })) }, updateMetaDataManager: () => {} },
    viewer: { data: { studyInstanceUids: OPENED.slice() }, StudyMetadataList: { insert: () => {} },
      Studies: { all: () => list.slice(), findBy: (q) => list.find((s) => s.studyInstanceUid === q.studyInstanceUid), insert: (s) => { if (${opt && opt.undated ? 'true' : 'false'}) s.__undated = true; list.push(s); window.__inserted.push(s.studyInstanceUid); if (!${opt && opt.noRedraw ? 'true' : 'false'}) draw(); } } } };
  window.__rer = [];
  window.OHIF.viewerbase.layoutManager = { viewportData: [], rerenderViewportWithNewDisplaySet: (i, ds) => window.__rer.push([i, ds.seriesDescription]) };
  window.__thumbLoads = [];
  window.cornerstone = { loadAndCacheImage: (id) => { window.__thumbLoads.push(id); return Promise.resolve({ columns: 64, rows: 64 }); }, renderToCanvas: (c) => { const x = c.getContext('2d'); x.fillStyle = '#888'; x.fillRect(0, 0, c.width, c.height); }, getEnabledElements: () => [], metaData: { get: () => null } };
  for (const u of OPENED) { const s = mk(u); s.displaySets = []; s.selected = true; list.push(s); }
  window.Meteor = { settings: { public: { OnePacsWADOUrl: '/wadop' } }, call: (name, req, wado, cb) => {
    window.__calls.push({ name, req: JSON.parse(JSON.stringify(req)), wado });
    setTimeout(() => { if (name !== 'getStudies') return cb({ error: 404, reason: 'Method not found' });
      if (${opt && opt.serverError ? 'true' : 'false'}) return cb({ error: 500, reason: 'boom' });
      cb(null, { userPermissions: {}, studiesToOpen: req.studyUids.filter((u) => SERVER[u]).map((u) => ({ primaryStudyUid: u, studies: [mk(u)] })) }); }, 30); } };
})();`;
// Study History in the reporting window: current + all, studyDateTime as ms
const hist = (uids) => uids.map((u, i) => ({ id: 'r' + i, cur: i === 0, stamp: '12/17 08:00 CST', text: (SERVER[u] || { desc: 'UNKNOWN' }).desc, uid: u, mod: (SERVER[u] || {}).mod || '', t: SERVER[u] ? Date.parse(SERVER[u].d.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')) : Date.parse('2024-01-01') }));

(async () => {
  const R = results();
  const browser = await launch();
  async function fresh(opened, histUids, opt = {}) {
    const { ctx } = await newContext(browser, { script, viewerPrelude: prelude(opened, opt) });
    if (opt.cfg) await ctx.addInitScript((c) => { localStorage.setItem('gm:onepacs-pan-revert-config', JSON.stringify(c)); }, opt.cfg);
    let rp = null;
    if (histUids) {
      rp = await ctx.newPage();
      await rp.goto(HOST + '/web/main/#report/555');
      await rp.evaluate((rows) => {
        window.setRows(555, rows);
        const recOf = (r) => ({ data: r, get: (k) => ({ studyInstanceUID: r.uid, studyDateTime: r.t, modalitiesInStudy: r.mod, studyLinkStatus: false, studyDescription: r.text })[k] });
        const grid = { getStore: () => ({ getRange: () => rows.map(recOf) }), getView: () => ({ findItemByChild: (el) => el && el.closest ? el.closest('tr') : null, getRecord: () => null }) };
        window.Ext = { ComponentQuery: { query: (x) => (x === 'priorsgrid' ? [grid] : []) } };
      }, hist(histUids));
    }
    const vp = await ctx.newPage();
    await vp.goto(HOST + '/viewer/view/' + REQ_ID);
    await sleep(3500);
    let pop = null;
    if (opt.pop !== false) { [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]); await sleep(1500); }
    return { ctx, vp, rp, pop };
  }
  const state = (vp) => vp.evaluate(() => ({ inserted: window.__inserted.slice(), calls: window.__calls.slice(), errors: window.__errors.slice(), diag: window.__T.apDiag(), rows: document.querySelectorAll('.studyBrowserItem').length }));
  const popList = (pop) => pop.evaluate(() => [...document.querySelectorAll('#list .study')].map((n) => ({ key: n.dataset.key, virt: n.classList.contains('virt'), on: n.classList.contains('on'), text: n.querySelector('.n').textContent, mod: n.querySelector('.mod').textContent })));
  const strips = (pop) => pop.evaluate(() => [...document.querySelectorAll('#strips .strip')].map((n) => ({ key: n.dataset.key, text: n.textContent })));
  const clickRow = (pop, desc) => pop.evaluate((d) => { const n = [...document.querySelectorAll('#list .study')].find((x) => x.querySelector('.n').textContent === d); if (n) n.click(); return !!n; }, desc);

  console.log('T22a Study History priors are LISTED in the pop-out with no server call; one is fetched only when clicked');
  {
    const t = await fresh([U(1), U(2), U(3)], [U(1), U(2), U(3), U(4), U(5), U(6), U(7)]);
    await sleep(2500);
    let s = await state(t.vp);
    let L = await popList(t.pop);
    R.check('T22a no server call before any click', s.calls.length === 0, s.calls.length);
    R.check('T22a the pop-out lists the 4 missing priors as Study History rows', L.filter((x) => x.virt).length === 4 && L.length === 7, L.map((x) => (x.virt ? '*' : '') + x.text));
    R.check('T22a Study History rows have no outline on their modality box (italic text is the cue)', (await t.pop.evaluate(() => [...document.querySelectorAll('#list .study.virt .mod')].every((m) => getComputedStyle(m).borderTopStyle === 'none'))));
    R.check('T22a they sit in date order with the rest (CT Oct 2026 right after the current study)', L[1] && L[1].text === 'CT CHEST WO CONTRAST' && L[1].virt, L.map((x) => x.text));
    R.check('T22a modality shown for a Study History row', L[1] && L[1].mod === 'CT', L[1]);
    R.check('T22a nothing added to the viewer yet', s.inserted.length === 0, s.inserted);
    await clickRow(t.pop, 'CT CHEST WO CONTRAST');
    await sleep(2000);
    s = await state(t.vp);
    const c = s.calls.filter((x) => x.name === 'getStudies');
    R.check('T22a exactly ONE server call, for the clicked prior only', s.calls.length === 1 && c.length === 1 && c[0].req.studyUids.length === 1 && c[0].req.studyUids[0] === U(4), s.calls.map((x) => x.req.studyUids));
    R.check('T22a sent with this viewer\'s own request (token tok), includeHistory off, /wadop', c[0] && c[0].req.userIdentity.token === 'tok' && c[0].req.includeHistory === false && c[0].req.filterAISeries === true && c[0].wado === '/wadop', c[0] && c[0].req);
    R.check('T22a it was added to the viewer', JSON.stringify(s.inserted) === JSON.stringify([U(4)]), s.inserted);
    R.check('T22a the viewer\'s own list shows it', s.rows === 4, s.rows);
    await sleep(1500);
    L = await popList(t.pop);
    // (the mock list's rows read as "Study": the check uses the tick and the modality box instead)
    R.check('T22a the pop-out now shows it once, as OnePacs\'s own row, still ticked', !L.some((x) => x.virt && x.text === 'CT CHEST WO CONTRAST') && L.filter((x) => !x.virt && x.on).length === 2 && L.filter((x) => !x.virt).length === 4, L.map((x) => (x.virt ? '*' : '') + (x.on ? '+' : '') + x.text));
    R.check('T22a 3 Study History rows left', L.filter((x) => x.virt).length === 3, L.length);
    s = await state(t.vp);
    R.check('T22a check text: 1 server call, only on clicks', /server calls 1 \(only on clicks\)/.test(s.diag) && /added 1/.test(s.diag), s.diag);
    R.check('T22a check text holds no UIDs or patient IDs', !/1\.2\.840\.99|P1|OTHER/.test(s.diag), s.diag);
    R.check('T22a no page errors', s.errors.length === 0, s.errors);
    await sleep(5500);
    const s2 = await state(t.vp);
    R.check('T22a no further server calls while idle', s2.calls.length === 1, s2.calls.length);
    console.log('T22b another patient\'s study in the list is fetched on click but NOT added');
    await clickRow(t.pop, 'CT HEAD');
    await sleep(1500);
    const s3 = await state(t.vp);
    R.check('T22b one call for it, nothing added', s3.calls.length === 2 && !s3.inserted.includes(U(7)), [s3.calls.length, s3.inserted]);
    const st = await strips(t.pop);
    R.check('T22b its card says it was not the same patient', st.some((x) => /not the same patient/.test(x.text)), st.map((x) => x.text.slice(0, 80)));
    await t.ctx.close();
  }

  console.log('T22g as on the real viewer, OnePacs lists the added study WITHOUT a date: the pop-out shows its series itself and loads them');
  {
    const t = await fresh([U(1), U(2)], [U(1), U(2), U(4), U(5)], { undated: true });
    await sleep(2000);
    await clickRow(t.pop, 'CT CHEST WO CONTRAST');
    await sleep(2500);
    let s = await state(t.vp);
    R.check('T22g added to the viewer (OnePacs list shows it undated)', s.inserted.length === 1 && s.rows === 3, [s.inserted, s.rows]);
    const others = await t.pop.evaluate(() => [...document.querySelectorAll('#strips .strip')].filter((n) => !/CT CHEST WO CONTRAST/.test(n.textContent)).map((n) => [...n.querySelectorAll('.th .l')].map((x) => x.textContent)));
    R.check('T22g its OnePacs thumbnail is NOT given to the dated study above it', others.every((l) => !l.includes('AP')), others);
    const card = await t.pop.evaluate(() => { const st = [...document.querySelectorAll('#strips .strip')].find((n) => /CT CHEST WO CONTRAST/.test(n.textContent)); return st ? { th: st.querySelectorAll('.th').length, label: (st.querySelector('.th .l') || {}).textContent, text: st.textContent.slice(0, 120) } : null; });
    R.check('T22g its card shows its series thumbnail', card && card.th === 1 && card.label === 'AXIAL 5MM', card);
    const tl = await t.vp.evaluate(() => window.__thumbLoads.slice());
    R.check('T22g one image read for the thumbnail (middle image of the series), none for unclicked priors', tl.length === 1 && /99\.4\.1\/1$/.test(tl[0]), tl);
    await t.pop.evaluate(() => { const st = [...document.querySelectorAll('#strips .strip')].find((n) => /CT CHEST WO CONTRAST/.test(n.textContent)); const th = st.querySelector('.th'); const r = th.getBoundingClientRect(); const o = { bubbles: true, clientX: r.left + 5, clientY: r.top + 5, pointerId: 1, button: 0, buttons: 1, isPrimary: true }; th.dispatchEvent(new PointerEvent('pointerdown', o)); th.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 }))); window.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 }))); });
    await sleep(1200);
    const rer = await t.vp.evaluate(() => window.__rer.slice());
    R.check('T22g clicking the thumbnail loads it into a pane through OHIF', rer.length === 1 && rer[0][1] === 'AXIAL 5MM', rer);
    s = await state(t.vp);
    R.check('T22g still only one server call, no page errors', s.calls.length === 1 && s.errors.length === 0, [s.calls.length, s.errors]);
    // v3.96.1: once in a pane, the report is told about it (date from Study History + its UID), so the Comparison toggle switches on
    await t.vp.evaluate((u) => { const el = document.createElement('div'); el.className = 'imageViewerViewport'; el.style.cssText = 'position:absolute;left:220px;top:60px;width:400px;height:400px;background:#111'; document.body.appendChild(el); window.cornerstone.getEnabledElements = () => [{ element: el }]; const lm = window.OHIF.viewerbase.layoutManager; const i = 0; lm.viewportData[i] = { studyInstanceUid: u, seriesInstanceUid: u + '.1', displaySetInstanceUid: u + '.1.ds' }; }, U(4));
    await sleep(3500);
    const told = await t.vp.evaluate(() => JSON.parse(localStorage.getItem('onepacs-helper-priors-viewed') || '[]').filter((m) => m.type === 'prior-viewed').map((m) => m.prior));
    const pv = told.find((p) => p.uid === U(4));
    R.check('T22g the report is told this prior is viewed, with its UID and Study History date', !!pv && pv.stamp && pv.stamp.y === 2026 && pv.stamp.mo === 10, told);
    await t.ctx.close();
  }

  console.log('T22c a reporting window for ANOTHER case (its Study History lacks this viewer\'s study) does not answer');
  {
    const t = await fresh([U(1), U(2)], [U(4), U(5), U(6)]);
    await sleep(2000);
    const s = await state(t.vp); const L = await popList(t.pop);
    R.check('T22c no Study History rows in the pop-out, no calls', L.filter((x) => x.virt).length === 0 && s.calls.length === 0, L);
    R.check('T22c check text says it is waiting for the reporting window', /asking|waiting/.test(s.diag), s.diag);
    await t.ctx.close();
  }

  console.log('T22d switched off in settings: no Study History rows');
  {
    const t = await fresh([U(1), U(2)], [U(1), U(2), U(4), U(5)], { cfg: { allPriors: false } });
    await sleep(2000);
    const s = await state(t.vp); const L = await popList(t.pop);
    R.check('T22d nothing listed or fetched when off', L.filter((x) => x.virt).length === 0 && s.calls.length === 0, L);
    await t.ctx.close();
  }

  console.log('T22e server error on click: nothing added, card says so, no page errors');
  {
    const t = await fresh([U(1)], [U(1), U(4), U(5)], { serverError: true });
    await sleep(2000);
    await clickRow(t.pop, 'US RENAL TRANSPLANT');
    await sleep(1500);
    const s = await state(t.vp); const st = await strips(t.pop);
    R.check('T22e nothing added on a server error', s.inserted.length === 0 && s.calls.length === 1, s.inserted);
    R.check('T22e the card says it could not load', st.some((x) => /Couldn.t load: OnePacs answered: 500 boom/.test(x.text)), st.map((x) => x.text.slice(0, 90)));
    R.check('T22e no page errors', s.errors.length === 0, s.errors);
    await t.ctx.close();
  }

  console.log('T22f no reporting window open: waits quietly');
  {
    const t = await fresh([U(1)], null, { pop: false });
    const s = await state(t.vp);
    R.check('T22f nothing fetched, no errors', s.calls.length === 0 && s.errors.length === 0, s);
    await t.ctx.close();
  }

  await browser.close();
  console.log('T22 done: ' + R.out.filter((x) => x.ok).length + ' pass, ' + R.failed() + ' fail');
  process.exit(R.failed() ? 1 : 0);
})();
