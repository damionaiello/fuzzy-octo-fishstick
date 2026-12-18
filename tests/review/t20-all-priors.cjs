// T20 (v3.94.0): every Study History prior in the viewer. The viewer asks the reporting window for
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
    seriesList: [{ seriesInstanceUid: uid + '.1', seriesDescription: 'S1', seriesNumber: '1', modality: s.mod, instances: [{ sopInstanceUid: uid + '.1.1', urls: { 0: '/wadop?studyUID=' + uid, 1: 'websocket:x' } }] }] }; };
  localStorage.setItem('OPWEBV-studyMetadataRequests', JSON.stringify([
    { requestId: 'older-request', studyMetadataRequest: { userIdentity: { userId: 'u', token: 'old' }, studyUids: ['9.9.9.9.9'], includeHistory: true, filterAISeries: true } },
    { requestId: ${JSON.stringify(REQ_ID)}, studyMetadataRequest: { userIdentity: { userId: 'u', token: 'tok' }, studyUids: [OPENED[0]], includeHistory: true, filterAISeries: true } }]));
  const list = [];
  const sb = document.createElement('div'); sb.className = 'studyBrowser'; sb.style.cssText = 'position:absolute;left:0;top:40px;width:200px';
  const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const draw = () => { sb.textContent = ''; for (const s of list) { const it = document.createElement('div'); it.className = 'studyBrowserItem'; it.innerHTML = '<div>' + s.studyDescription + '</div><div>' + s.modalities[0] + '</div><div>' + MON[+s.studyDate.slice(4, 6) - 1] + ' ' + (+s.studyDate.slice(6)) + ', ' + s.studyDate.slice(0, 4) + '</div>'; sb.appendChild(it); } };
  document.addEventListener('DOMContentLoaded', () => { document.body.appendChild(sb); draw(); });
  class StudyMetadata { constructor(s, id) { this.s = s; this.id = id; } setDisplaySets(d) { this.ds = d; } }
  window.__inserted = []; window.__calls = [];
  window.OHIF = { metadata: { StudyMetadata }, viewerbase: { sortingManager: { getDisplaySets: (sm) => sm.s.seriesList.map((x) => ({ displaySetInstanceUid: x.seriesInstanceUid + '.ds', seriesDescription: x.seriesDescription })) }, updateMetaDataManager: () => {} },
    viewer: { data: { studyInstanceUids: OPENED.slice() }, StudyMetadataList: { insert: () => {} },
      Studies: { all: () => list.slice(), findBy: (q) => list.find((s) => s.studyInstanceUid === q.studyInstanceUid), insert: (s) => { list.push(s); window.__inserted.push(s.studyInstanceUid); draw(); } } } };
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

  console.log('T20a Study History priors are LISTED in the pop-out with no server call; one is fetched only when clicked');
  {
    const t = await fresh([U(1), U(2), U(3)], [U(1), U(2), U(3), U(4), U(5), U(6), U(7)]);
    await sleep(2500);
    let s = await state(t.vp);
    let L = await popList(t.pop);
    R.check('T20a no server call before any click', s.calls.length === 0, s.calls.length);
    R.check('T20a the pop-out lists the 4 missing priors as Study History rows', L.filter((x) => x.virt).length === 4 && L.length === 7, L.map((x) => (x.virt ? '*' : '') + x.text));
    R.check('T20a they sit in date order with the rest (CT Oct 2026 right after the current study)', L[1] && L[1].text === 'CT CHEST WO CONTRAST' && L[1].virt, L.map((x) => x.text));
    R.check('T20a modality shown for a Study History row', L[1] && L[1].mod === 'CT', L[1]);
    R.check('T20a nothing added to the viewer yet', s.inserted.length === 0, s.inserted);
    await clickRow(t.pop, 'CT CHEST WO CONTRAST');
    await sleep(2000);
    s = await state(t.vp);
    const c = s.calls.filter((x) => x.name === 'getStudies');
    R.check('T20a exactly ONE server call, for the clicked prior only', s.calls.length === 1 && c.length === 1 && c[0].req.studyUids.length === 1 && c[0].req.studyUids[0] === U(4), s.calls.map((x) => x.req.studyUids));
    R.check('T20a sent with this viewer\'s own request (token tok), includeHistory off, /wadop', c[0] && c[0].req.userIdentity.token === 'tok' && c[0].req.includeHistory === false && c[0].req.filterAISeries === true && c[0].wado === '/wadop', c[0] && c[0].req);
    R.check('T20a it was added to the viewer', JSON.stringify(s.inserted) === JSON.stringify([U(4)]), s.inserted);
    R.check('T20a the viewer\'s own list shows it', s.rows === 4, s.rows);
    await sleep(1500);
    L = await popList(t.pop);
    // (the mock list's rows read as "Study": the check uses the tick and the modality box instead)
    R.check('T20a the pop-out now shows it once, as OnePacs\'s own row, still ticked', !L.some((x) => x.virt && x.text === 'CT CHEST WO CONTRAST') && L.filter((x) => !x.virt && x.on).length === 2 && L.filter((x) => !x.virt).length === 4, L.map((x) => (x.virt ? '*' : '') + (x.on ? '+' : '') + x.text));
    R.check('T20a 3 Study History rows left', L.filter((x) => x.virt).length === 3, L.length);
    s = await state(t.vp);
    R.check('T20a check text: 1 server call, only on clicks', /server calls 1 \(only on clicks\)/.test(s.diag) && /added 1/.test(s.diag), s.diag);
    R.check('T20a check text holds no UIDs or patient IDs', !/1\.2\.840\.99|P1|OTHER/.test(s.diag), s.diag);
    R.check('T20a no page errors', s.errors.length === 0, s.errors);
    await sleep(5500);
    const s2 = await state(t.vp);
    R.check('T20a no further server calls while idle', s2.calls.length === 1, s2.calls.length);
    console.log('T20b another patient\'s study in the list is fetched on click but NOT added');
    await clickRow(t.pop, 'CT HEAD');
    await sleep(1500);
    const s3 = await state(t.vp);
    R.check('T20b one call for it, nothing added', s3.calls.length === 2 && !s3.inserted.includes(U(7)), [s3.calls.length, s3.inserted]);
    const st = await strips(t.pop);
    R.check('T20b its card says it was not the same patient', st.some((x) => /not the same patient/.test(x.text)), st.map((x) => x.text.slice(0, 80)));
    await t.ctx.close();
  }

  console.log('T20c a reporting window for ANOTHER case (its Study History lacks this viewer\'s study) does not answer');
  {
    const t = await fresh([U(1), U(2)], [U(4), U(5), U(6)]);
    await sleep(2000);
    const s = await state(t.vp); const L = await popList(t.pop);
    R.check('T20c no Study History rows in the pop-out, no calls', L.filter((x) => x.virt).length === 0 && s.calls.length === 0, L);
    R.check('T20c check text says it is waiting for the reporting window', /asking|waiting/.test(s.diag), s.diag);
    await t.ctx.close();
  }

  console.log('T20d switched off in settings: no Study History rows');
  {
    const t = await fresh([U(1), U(2)], [U(1), U(2), U(4), U(5)], { cfg: { allPriors: false } });
    await sleep(2000);
    const s = await state(t.vp); const L = await popList(t.pop);
    R.check('T20d nothing listed or fetched when off', L.filter((x) => x.virt).length === 0 && s.calls.length === 0, L);
    await t.ctx.close();
  }

  console.log('T20e server error on click: nothing added, card says so, no page errors');
  {
    const t = await fresh([U(1)], [U(1), U(4), U(5)], { serverError: true });
    await sleep(2000);
    await clickRow(t.pop, 'US RENAL TRANSPLANT');
    await sleep(1500);
    const s = await state(t.vp); const st = await strips(t.pop);
    R.check('T20e nothing added on a server error', s.inserted.length === 0 && s.calls.length === 1, s.inserted);
    R.check('T20e the card says it could not load', st.some((x) => /Couldn.t load: OnePacs answered: 500 boom/.test(x.text)), st.map((x) => x.text.slice(0, 90)));
    R.check('T20e no page errors', s.errors.length === 0, s.errors);
    await t.ctx.close();
  }

  console.log('T20f no reporting window open: waits quietly');
  {
    const t = await fresh([U(1)], null, { pop: false });
    const s = await state(t.vp);
    R.check('T20f nothing fetched, no errors', s.calls.length === 0 && s.errors.length === 0, s);
    await t.ctx.close();
  }

  await browser.close();
  console.log('T20 done: ' + R.out.filter((x) => x.ok).length + ' pass, ' + R.failed() + ' fail');
  process.exit(R.failed() ? 1 : 0);
})();
