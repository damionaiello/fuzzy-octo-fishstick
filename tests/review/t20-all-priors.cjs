// T20 (v3.94.0): every Study History prior in the viewer. The viewer asks the reporting window
// for its Study History, fetches the missing priors through OnePacs's own 'getStudies' call (mocked
// here) with its saved opening request, and adds them to OHIF.viewer.Studies. Same patient only.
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
const hist = (uids) => uids.map((u, i) => ({ id: 'r' + i, cur: i === 0, stamp: '12/17 08:00 CST', text: (SERVER[u] || { desc: 'UNKNOWN' }).desc, uid: u, t: SERVER[u] ? Date.parse(SERVER[u].d.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')) : Date.parse('2024-01-01') }));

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
        const recOf = (r) => ({ data: r, get: (k) => ({ studyInstanceUID: r.uid, studyDateTime: r.t, modalitiesInStudy: 'X', studyLinkStatus: false, studyDescription: r.text })[k] });
        const grid = { getStore: () => ({ getRange: () => rows.map(recOf) }), getView: () => ({ findItemByChild: (el) => el && el.closest ? el.closest('tr') : null, getRecord: () => null }) };
        window.Ext = { ComponentQuery: { query: (x) => (x === 'priorsgrid' ? [grid] : []) } };
      }, hist(histUids));
    }
    const vp = await ctx.newPage();
    await vp.goto(HOST + '/viewer/view/' + REQ_ID);
    return { ctx, vp, rp };
  }
  const state = (vp) => vp.evaluate(() => ({ inserted: window.__inserted.slice(), calls: window.__calls.slice(), errors: window.__errors.slice(), diag: window.__panRevertAllPriorsDiag ? window.__panRevertAllPriorsDiag() : '', rows: document.querySelectorAll('.studyBrowserItem').length }));

  console.log('T20a missing priors of the same patient are fetched and added; another patient\'s study is not');
  {
    const t = await fresh([U(1), U(2), U(3)], [U(1), U(2), U(3), U(4), U(5), U(6), U(7)]);
    await sleep(4500);
    const s = await state(t.vp);
    R.check('T20a the 3 missing same-patient priors were added', JSON.stringify(s.inserted.slice().sort()) === JSON.stringify([U(4), U(5), U(6)]), s.inserted);
    R.check('T20a the other patient\'s study was NOT added', !s.inserted.includes(U(7)), s.inserted);
    R.check('T20a newest first', s.inserted[0] === U(4), s.inserted);
    const c = s.calls.filter((x) => x.name === 'getStudies');
    R.check('T20a only getStudies was called, with this viewer\'s own request (token tok), includeHistory off', c.length >= 1 && s.calls.every((x) => x.name === 'getStudies') && c.every((x) => x.req.userIdentity.token === 'tok' && x.req.includeHistory === false && x.req.filterAISeries === true && x.wado === '/wadop'), c.map((x) => [x.req.userIdentity.token, x.req.includeHistory, x.req.studyUids.length]));
    R.check('T20a already-opened studies were not asked for again', c.every((x) => !x.req.studyUids.some((u) => [U(1), U(2), U(3)].includes(u))), c.map((x) => x.req.studyUids));
    R.check('T20a the viewer\'s study list shows them (7 - 1 rows)', s.rows === 6, s.rows);
    R.check('T20a check text says 3 added, 1 skipped', /added 3, other patient skipped 1/.test(s.diag), s.diag);
    R.check('T20a no page errors', s.errors.length === 0, s.errors);
    R.check('T20a check text holds no UIDs or patient IDs', !/1\.2\.840\.99|P1|OTHER/.test(s.diag), s.diag);
    await sleep(5500);
    const s2 = await state(t.vp);
    R.check('T20a asks only once (no repeat loads)', s2.calls.length === s.calls.length && s2.inserted.length === 3, [s.calls.length, s2.calls.length]);
    await t.ctx.close();
  }

  console.log('T20b a reporting window for ANOTHER case (its Study History lacks this viewer\'s study) does not answer');
  {
    const t = await fresh([U(1), U(2)], [U(4), U(5), U(6)]);
    await sleep(4000);
    const s = await state(t.vp);
    R.check('T20b nothing fetched or added', s.inserted.length === 0 && s.calls.length === 0, s);
    R.check('T20b check text says it is waiting for the reporting window', /asking|waiting/.test(s.diag), s.diag);
    await t.ctx.close();
  }

  console.log('T20c switched off in settings: nothing asked, nothing added');
  {
    const t = await fresh([U(1), U(2)], [U(1), U(2), U(4), U(5)], { cfg: { allPriors: false } });
    await sleep(4000);
    const s = await state(t.vp);
    R.check('T20c nothing fetched or added when off', s.inserted.length === 0 && s.calls.length === 0, s);
    await t.ctx.close();
  }

  console.log('T20d most-priors limit');
  {
    const t = await fresh([U(1)], [U(1), U(2), U(3), U(4), U(5), U(6)], { cfg: { allPriorsMax: 2 } });
    await sleep(4000);
    const s = await state(t.vp);
    R.check('T20d only the 2 newest missing priors were added', JSON.stringify(s.inserted) === JSON.stringify([U(4), U(5)]), s.inserted);
    await t.ctx.close();
  }

  console.log('T20e server error: nothing added, no page errors, check text names it');
  {
    const t = await fresh([U(1)], [U(1), U(4), U(5)], { serverError: true });
    await sleep(4000);
    const s = await state(t.vp);
    R.check('T20e nothing added on a server error', s.inserted.length === 0, s.inserted);
    R.check('T20e no page errors', s.errors.length === 0, s.errors);
    R.check('T20e check text shows the error', /not loaded 2.*boom/.test(s.diag), s.diag);
    await t.ctx.close();
  }

  console.log('T20f no reporting window open: waits quietly');
  {
    const t = await fresh([U(1)], null);
    await sleep(3500);
    const s = await state(t.vp);
    R.check('T20f nothing fetched, no errors', s.calls.length === 0 && s.errors.length === 0, s);
    await t.ctx.close();
  }

  await browser.close();
  console.log('T20 done: ' + R.out.filter((x) => x.ok).length + ' pass, ' + R.failed() + ' fail');
  process.exit(R.failed() ? 1 : 0);
})();
