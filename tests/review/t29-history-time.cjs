// T29 (v4.7.1): the pop-out list shows a prior's time as Study History SHOWS it. OnePacs draws
// Study History's date column in its own time zone; the raw studyDateTime value (and the image
// header's study time) can be hours off (real case: chest film 13:36 in the pop-out, 12/19 18:36 CST
// in Study History). Mocked: the column's renderer adds 5 hours to the raw value.
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const REQ_ID = '0f6c2d0e-1111-2222-3333-444455556666';
const U = (n) => '1.2.840.99.' + n;
// 1 = current CT head (header 18:27, matches), 2 = opened chest (header 13:36), 4 = Study History only chest (raw 13:36)
const SERVER = {
  [U(1)]: { d: '20261219', tm: '182700', desc: 'CT HEAD WO', mod: 'CT', h: 18, mi: 27, show: 18 },
  [U(2)]: { d: '20261219', tm: '091000', desc: 'XR CHEST PA', mod: 'CR', h: 9, mi: 10, show: 14 },
  [U(4)]: { d: '20261219', tm: '133600', desc: 'CHEST PORTABLE AP', mod: 'CR', h: 13, mi: 36, show: 18 },
  [U(5)]: { d: '20260827', tm: '153300', desc: 'CT ABD PELVIS WO', mod: 'CT', h: 15, mi: 33, show: 15 },
};
const prelude = (opened) => `
(() => {
  const SERVER = ${JSON.stringify(SERVER)};
  const OPENED = ${JSON.stringify(opened)};
  const mk = (uid) => { const s = SERVER[uid]; return { studyInstanceUid: uid, studyDescription: s.desc, patientName: 'MOCK^PATIENT', patientId: 'P1', studyDate: s.d, studyTime: s.tm, modalities: [s.mod], priorFor: null,
    seriesList: [{ seriesInstanceUid: uid + '.1', seriesDescription: 'AP', seriesNumber: '1', modality: s.mod, instances: [{ sopInstanceUid: uid + '.1.1', urls: { 0: '/wadop?studyUID=' + uid } }] }] }; };
  localStorage.setItem('OPWEBV-studyMetadataRequests', JSON.stringify([{ requestId: ${JSON.stringify(REQ_ID)}, studyMetadataRequest: { userIdentity: { userId: 'u', token: 'tok' }, studyUids: [OPENED[0]], includeHistory: true, filterAISeries: true } }]));
  const list = [];
  const sb = document.createElement('div'); sb.className = 'studyBrowser'; sb.style.cssText = 'position:absolute;left:0;top:40px;width:200px';
  const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const draw = () => { sb.textContent = ''; for (const s of list) { const it = document.createElement('div'); it.className = 'studyBrowserItem'; it.innerHTML = '<div class="hdr"><div>' + s.studyDescription + '</div><div>' + s.modalities[0] + '</div><div>' + MON[+s.studyDate.slice(4, 6) - 1] + ' ' + (+s.studyDate.slice(6)) + ', ' + s.studyDate.slice(0, 4) + '</div></div>'; sb.appendChild(it); } };
  document.addEventListener('DOMContentLoaded', () => { document.body.appendChild(sb); draw(); });
  window.__errors = window.__errors || [];
  window.OHIF = { metadata: { StudyMetadata: class { constructor(s) { this.s = s; } setDisplaySets() {} } }, viewerbase: { sortingManager: { getDisplaySets: () => [] }, updateMetaDataManager: () => {}, layoutManager: { viewportData: [], rerenderViewportWithNewDisplaySet: () => {} } },
    viewer: { data: { studyInstanceUids: OPENED.slice() }, StudyMetadataList: { insert: () => {} }, Studies: { all: () => list.slice(), findBy: (q) => list.find((s) => s.studyInstanceUid === q.studyInstanceUid), insert: (s) => { list.push(s); draw(); } } } };
  window.cornerstone = { loadAndCacheImage: () => Promise.resolve({}), renderToCanvas: () => {}, getEnabledElements: () => [], metaData: { get: () => null } };
  for (const u of OPENED) { const s = mk(u); s.displaySets = []; s.selected = true; list.push(s); }
  window.Meteor = { settings: { public: { OnePacsWADOUrl: '/wadop' } }, call: (n, r, w, cb) => setTimeout(() => cb({ error: 404 }), 10) };
})();`;

(async () => {
  const R = results();
  const browser = await launch();
  async function fresh(opened, histUids, mode) {
    const { ctx } = await newContext(browser, { script, viewerPrelude: prelude(opened) });
    const rp = await ctx.newPage();
    await rp.goto(HOST + '/web/main/#report/555');
    await rp.evaluate(([SV, uids, mode]) => {
      const pad = (n) => String(n).padStart(2, '0');
      const rows = uids.map((u, i) => { const s = SV[u]; return { id: 'r' + i, cur: i === 0, uid: u, mod: s.mod, text: s.desc, stamp: s.d.slice(4, 6) + '/' + s.d.slice(6) + ' ' + pad(s.show) + ':' + pad(s.mi) + ' CST', t: new Date(+s.d.slice(0, 4), +s.d.slice(4, 6) - 1, +s.d.slice(6), s.h, s.mi).getTime(), show: s.show }; });
      window.setRows(555, rows);
      const recOf = (r) => ({ data: r, get: (k) => ({ studyInstanceUID: r.uid, studyDateTime: r.t, modalitiesInStudy: r.mod, studyLinkStatus: false, studyDescription: r.text })[k] });
      // the date column draws the time in OnePacs's own zone (here: shown hour, not the raw hour)
      const col = { dataIndex: 'studyDateTime', renderer: (v, meta, rec) => { const r = rec.data; const d = new Date(v); return '<span>' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(r.show) + ':' + pad(d.getMinutes()) + ' CST</span>'; } };
      const grid = { getStore: () => ({ getRange: () => rows.map(recOf) }), getView: () => ({ findItemByChild: (el) => el && el.closest ? el.closest('tr') : null, getRecord: () => null }) };
      if (mode !== 'nocol') grid.getColumns = () => [{ dataIndex: 'modalitiesInStudy' }, col];
      window.Ext = { ComponentQuery: { query: (x) => (x === 'priorsgrid' ? [grid] : []) } };
    }, [SERVER, histUids, mode]);
    const vp = await ctx.newPage();
    await vp.goto(HOST + '/viewer/view/' + REQ_ID);
    await sleep(3500);
    const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
    await sleep(4000);
    return { ctx, vp, pop };
  }
  const popList = (pop) => pop.evaluate(() => [...document.querySelectorAll('#list .study')].map((n) => ({ virt: n.classList.contains('virt'), text: n.querySelector('.n').textContent, time: (n.querySelector('.tml') || {}).textContent || '', date: (n.querySelector('.dp') || {}).textContent || '' })));
  const row = (L, d) => L.find((x) => x.text === d) || {};

  console.log('T29a Study History-only prior on the same day shows Study History\'s time, not the raw value');
  {
    const t = await fresh([U(1), U(2)], [U(1), U(2), U(4), U(5)]);
    const L = await popList(t.pop);
    R.check('T29a chest portable (Study History only) shows 18:36, as Study History does', row(L, 'CHEST PORTABLE AP').virt && row(L, 'CHEST PORTABLE AP').time === '18:36', L);
    const got = await t.vp.evaluate((u) => { const r = window.__T.AP.hist.find((x) => x.uid === u); return [r.shown.z, window.__T.histRowWhen(u)]; }, U(4));
    R.check('T29a v4.26.1: the time zone Study History shows comes along for the pane', got[0] === 'CST' && got[1].time === '18:36' && got[1].zone === 'CST', got);
    R.check('T29a its date stays 12/19/2026', row(L, 'CHEST PORTABLE AP').date === '12/19/2026', row(L, 'CHEST PORTABLE AP'));
    R.check('T29a a study opened with the viewer shows Study History\'s time too (14:10, header said 09:10)', row(L, 'XR CHEST PA').time === '14:10', row(L, 'XR CHEST PA'));
    R.check('T29a current CT head keeps 18:27', row(L, 'CT HEAD WO').time === '18:27', L);
    
    const errs = await t.vp.evaluate(() => (window.__errors || []).slice());
    R.check('T29a no page errors', errs.length === 0, errs);
    await t.ctx.close();
  }
  console.log('T29b where the column can\'t be read, the raw value is used as before');
  {
    const t = await fresh([U(1)], [U(1), U(4)], 'nocol');
    const L = await popList(t.pop);
    R.check('T29b falls back to the raw time 13:36', row(L, 'CHEST PORTABLE AP').time === '13:36', L);
    await t.ctx.close();
  }
  await browser.close();
  console.log('T29 done: ' + R.out.filter((x) => x.ok).length + ' pass, ' + R.failed() + ' fail');
  process.exit(R.failed() ? 1 : 0);
})();
