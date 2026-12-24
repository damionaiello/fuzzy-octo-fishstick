// v4.34.0: fixes from the Dec 24 code review (the "deep dive" report). Small direct checks of the
// changed rules; the features around them have their own suites.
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
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(2500);

  console.log('T56a a report-only study and two same-named exams on one day');
  const sr = await vp.evaluate(() => {
    const T = window.__T, real = window.OHIF.viewer.Studies.all;
    const img = (uid, time) => ({ studyInstanceUid: uid, studyDate: '20260310', studyTime: time, studyDescription: 'XR CHEST PORTABLE', seriesList: [{ modality: 'CR', instances: [{}] }] });
    const rep = (uid, time) => ({ studyInstanceUid: uid, studyDate: '20260310', studyTime: time, studyDescription: 'XR CHEST PORTABLE', seriesList: [{ modality: 'SR', seriesDescription: 'Report', instances: [{ sopClassUid: '1.2.840.10008.5.1.4.1.1.88.11' }] }] });
    const prior = { uid: '9.1', desc: 'XR CHEST PORTABLE', stamp: { y: 2026, mo: 3, d: 10, h: 6, mi: 15 } };
    const run = (list) => { window.OHIF.viewer.Studies.all = () => list; try { const m = T.srFindFor(prior); return m ? { amb: m.ambiguous || 0, twins: m.twins || 0, basis: m.basis || '', how: m.how || '' } : null; } finally { window.OHIF.viewer.Studies.all = real; } };
    return {
      twins: run([img('9.1', '061500'), img('9.2', '141000'), rep('9.9', '150000')]),
      timed: run([img('9.1', '061500'), img('9.2', '141000'), rep('9.9', '061500')]),
      single: run([img('9.1', '061500'), rep('9.9', '150000')]),
      none: run([img('9.1', '061500')]),
    };
  });
  R.check('T56a two exams share the date and name: the report is not tied to either', sr.twins && sr.twins.amb > 0 && sr.twins.twins === 2 && !sr.twins.basis, sr.twins);
  R.check('T56a … unless the report\'s time matches this exam', sr.timed && !sr.timed.amb && sr.timed.basis === 'date, name and time', sr.timed);
  R.check('T56a one exam that day: matched, and the match says how', sr.single && !sr.single.amb && sr.single.basis === 'date and name', sr.single);
  R.check('T56a no report study: nothing', sr.none === null, sr.none);
  const box = await vp.evaluate(() => {
    const T = window.__T, E = document.createElement('div');
    E.innerHTML = '<div data-imp-title></div><div data-imp-body></div><div data-imp-foot></div>'; document.body.appendChild(E);
    T.impFill({ impression: 'Normal chest.', section: 'IMPRESSION', source: 'sr', how: 'SR study with the same date and description', basis: 'date and name', addendum: true, addendumText: 'Critical result called.' }, E);
    const b = E.querySelector('[data-imp-basis]'), a = E.querySelector('[data-imp-addendum]'); const out = { basis: b && b.textContent, add: a && a.textContent, body: E.querySelector('[data-imp-body]').textContent };
    E.remove(); return out;
  });
  R.check('T56a the box says "matched by date and name"', box.basis === 'matched by date and name', box);

  console.log('T56b an addendum keeps its own text');
  const top = '<p>ADDENDUM:</p><p>Additional prior now available.</p><p>IMPRESSION: Stable nodule.</p><p>Electronically signed by Sample MD, Ann on 01/02/2026</p><p>EXAM: CT CHEST</p><p>FINDINGS: Lungs clear.</p><p>IMPRESSION: Normal chest.</p><p>Electronically signed by Sample MD, Jon on 01/01/2026</p>';
  const bottom = '<p>FINDINGS: Lungs clear.</p><p>IMPRESSION: Normal chest.</p><p>Signed By: Sample MD, Jon</p><p>ADDENDUM: Critical result called to the ward.</p>';
  const pr = await vp.evaluate(([a, b]) => { const f = (h) => { const r = window.__T.parseReport(h); return { imp: r.impression, add: r.addendumText || '', flag: r.addendum }; }; return { top: f(a), bottom: f(b), plain: f('<p>IMPRESSION: Normal.</p><p>Signed By: Doe, Jane MD</p>') }; }, [top, bottom]);
  R.check('T56b addendum on top with its own impression: the report\'s impression is shown', pr.top.imp === 'Normal chest.' && pr.top.flag, pr.top);
  R.check('T56b … and the addendum text is kept apart', /Additional prior now available/.test(pr.top.add) && /Stable nodule/.test(pr.top.add) && !/Normal chest/.test(pr.top.add), pr.top);
  R.check('T56b addendum at the bottom', pr.bottom.imp === 'Normal chest.' && pr.bottom.add === 'Critical result called to the ward.', pr.bottom);
  R.check('T56b no addendum: as before', pr.plain.imp === 'Normal.' && !pr.plain.add && !pr.plain.flag, pr.plain);
  R.check('T56b the box shows the addendum above the impression, labelled', /^ADDENDUM/.test(box.add) && /Critical result called\./.test(box.add) && /Normal chest\.$/.test(box.body), box);

  console.log('T56c hanging rule words');
  const hp = await vp.evaluate(() => { const h = window.__T.hpHasWord; return [h('ct pelvis w contrast', 'pe'), h('mr spine', 'pe'), h('ct pe protocol', 'pe'), h('ct abdomen pelvis', 'abd'), h('xr chest 2 views', 'chest'), h('ct chest', 'hes'), h('ct angio chest', 'angio chest')]; });
  R.check('T56c "pe" fits "pe" only, a longer word fits a word\'s start, nothing fits mid-word', JSON.stringify(hp) === '[false,false,true,true,true,false,true]', hp);

  console.log('T56d floating viewer letters');
  const lt = await vp.evaluate(() => {
    const T = window.__T, s = (id, inst, o) => Object.assign({ img: { imageId: id }, insts: [inst], i: 0, rot: 0 }, o || {});
    const ax = { imageOrientationPatient: [1, 0, 0, 0, 1, 0] }, film = { patientOrientation: 'L\\F' };
    return { ax: T.fvEdgeLetters(s('t:ax', ax)), flip: T.fvEdgeLetters(s('t:ax', ax, { hflip: true })), turn: T.fvEdgeLetters(s('t:ax', ax, { rot: 90 })), film: T.fvEdgeLetters(s('t:film', film)), none: T.fvEdgeLetters(s('t:none', {})), obl: T.fvDirLetters([0.7, 0.7, 0]) };
  });
  R.check('T56d axial: L at the right, P at the bottom', lt.ax && lt.ax.right === 'L' && lt.ax.left === 'R' && lt.ax.bottom === 'P' && lt.ax.top === 'A', lt.ax);
  R.check('T56d flipped left to right: the letters swap', lt.flip.right === 'R' && lt.flip.left === 'L' && lt.flip.bottom === 'P', lt.flip);
  R.check('T56d turned a quarter: the letters turn with the picture', lt.turn.bottom === 'L' && lt.turn.top === 'R' && lt.turn.left === 'P', lt.turn);
  R.check('T56d a plain film\'s "L\\F" text gives L and F', lt.film && lt.film.right === 'L' && lt.film.bottom === 'F' && lt.film.top === 'H', lt.film);
  R.check('T56d no orientation in the image: no letters; oblique: two letters', lt.none === null && lt.obl.length === 2, lt);

  console.log('T56e settings file with a tampered color');
  const col = await vp.evaluate(() => {
    const T = window.__T, was = T.cfg.colorYear;
    T.applyBackup(JSON.stringify({ app: 'onepacs-pan-revert', version: '4.34.0', settings: { colorYear: 'red"><img src=x onerror=alert(1)>', colorAge: '#00ff00' } }));
    const out = { year: T.cfg.colorYear, was, age: T.cfg.colorAge };
    T.cfg.colorPillLine = 'url(x)'; out.cleaned = T.cfgCleanColors(); out.line = T.cfg.colorPillLine;
    return out;
  });
  R.check('T56e the bad color is refused, the good one applied', col.year === col.was && col.age === '#00ff00', col);
  R.check('T56e a bad saved color goes back to the default when read', col.cleaned === 1 && /^#[0-9a-f]{6}$/i.test(col.line), col);

  console.log('T56f a step while the last series loads');
  const bz = await vp.evaluate(async () => {
    const T = window.__T, out = {};
    T.swBusyOn(); T.swBusyOn(); T.swBusyOff(); out.stillBusy = T.swBusy;
    window.__ran = 0; T.swStepLater(() => { window.__ran += 10; }); T.swStepLater(() => { window.__ran += 1; });
    await new Promise((r) => setTimeout(r, 150)); out.ranWhileBusy = window.__ran;
    T.swBusyOff(); out.free = T.swBusy;
    await new Promise((r) => setTimeout(r, 200)); out.ran = window.__ran;
    return out;
  });
  R.check('T56f busy stays on until every load has ended', bz.stillBusy === true && bz.free === false, bz);
  R.check('T56f one step waits (the newest) and runs when the load ends', bz.ranWhileBusy === 0 && bz.ran === 1, bz);

  console.log('T56g shortcut memory per OnePacs user');
  const op = await vp.evaluate(() => { const T = window.__T, keep = T.cfg.opSeen; T.cfg.opSeen = { d: { pan: 'P' }, u: 'uA', by: { uA: { pan: 'P' } } }; const out = { other: T.opSeenFor('uB'), same: T.opSeenFor('uA'), unknown: T.opSeenFor('') }; T.cfg.opSeen = { d: { pan: 'P' } }; out.old = T.opSeenFor('uB'); T.cfg.opSeen = keep; return out; });
  R.check('T56g another user\'s list is not this user\'s "before"', op.other === null && op.same && op.same.pan === 'P' && op.unknown && op.unknown.pan === 'P' && op.old && op.old.pan === 'P', op);

  console.log('T56h PET units, thumbnail order, parts list');
  const misc = await vp.evaluate(() => {
    const T = window.__T, ds = (type) => ({ string: (t) => ({ x00541001: 'GML', x00541006: type })[t], elements: {} });
    const keep = T.cfg.swOrders, s = { key: 'Mar 10, 2026|XR CHEST|CR', uid: '7.7', series: [{ key: '7.7.1' }, { key: '7.7.2' }] };
    const ord = (memo) => { T.cfg.swOrders = memo; const r = T.swOrderOf(s); return r ? r.join() : ''; };
    const out = { lbm: T.suvFactorOf(ds('LBM')), bw: T.suvFactorOf(ds('BW')), bare: T.suvFactorOf(ds(undefined)),
      byUid: ord({ 'u:7.7': ['7.7.2', '7.7.1'], [s.key]: ['7.7.1', '7.7.2'] }), oldOwn: ord({ [s.key]: ['7.7.2', '7.7.1'] }), oldOther: ord({ [s.key]: ['d:PA', 'd:LAT'] }), oldStranger: ord({ [s.key]: ['8.8.2', '8.8.1'] }),
      parts: T.intCheck().text };
    T.cfg.swOrders = keep; return out;
  });
  R.check('T56h g/ml images of another SUV type are refused, body weight and "not given" are taken', !!misc.lbm.err && misc.bw.f === 1 && misc.bare.f === 1, misc);
  R.check('T56h a saved order is found by the study\'s id', misc.byUid === '7.7.2,7.7.1' && misc.oldOwn === '7.7.2,7.7.1', misc);
  R.check('T56h an old entry that names no series of this study is not used', misc.oldOther === '' && misc.oldStranger === '', misc);
  R.check('T56h the parts list is in the performance check', /^OnePacs parts this script uses: /.test(misc.parts) && /OnePacs parts this script uses/.test(await vp.evaluate(() => window.__T.perfReport())), misc.parts);

  R.check('T56 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
