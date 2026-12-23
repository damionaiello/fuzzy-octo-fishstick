// v4.25.2: a prior fetched from Study History comes from OnePacs without a study date, so the pane's
// own date line stays empty. The script shows the date and time of its Study History row instead,
// top right, with OnePacs's text moved down to clear it. Fake data only.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const shot = process.argv[3];
const prelude = `window.__MOCK_STUDIES = [
  { uid: '1.2.3.2', date: 'Dec 17, 2026 09:15:00 CST', dicomDate: '20261217', dicomTime: '091500', mod: 'CT', desc: 'CT CHEST W CONTRAST', series: [['AX', 120], ['COR', 60]] },
  { uid: '1.2.3.9', date: '', dicomDate: undefined, dicomTime: undefined, mod: 'CT', desc: 'CT ABD PELVIS W/CONT', series: [['AX', 100], ['COR', 50]] },
  { uid: '1.2.3.8', date: '', dicomDate: undefined, dicomTime: undefined, mod: 'MR', desc: 'MRI BRAIN', series: [['AX', 100]] }];
window.__MOCK_PANES = [[0, 0], [1, 0], [2, 0], [0, 1]];
` + fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const vp = await ctx.newPage();
  const errs = [];
  vp.on('pageerror', (e) => errs.push(e.message));
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  await vp.evaluate(() => window.__mock.load(1, 1, 0, 'test'));   // the script's own hanging had put the current study there
  // The top-right block as OnePacs draws it: name, date line (empty for the fetched prior), Acq, Loc.
  await vp.evaluate(() => {
    const T = [['CT CHEST W CONTRAST', 'Dec 17, 2026 09:15:00 CST'], ['CT ABD PELVIS W/CONT', ''], ['MRI BRAIN', ''], ['CT CHEST W CONTRAST', 'Dec 17, 2026 09:15:00 CST']];
    document.querySelectorAll('.imageViewerViewportOverlay').forEach((o, i) => {
      const tr = o.querySelector('.topright'); tr.textContent = '';
      tr.style.cssText += ';text-align:right;font:15px sans-serif';
      for (const t of [T[i][0], T[i][1], 'Acq: 19:48:56.57', 'Loc: H76.1']) { const d = document.createElement('div'); d.textContent = t; tr.appendChild(d); }
      Object.defineProperty(tr, 'textContent', { set() {}, get() { return this.innerText; } });   // the mock's redraw leaves it alone
    });
  });
  const read = () => vp.evaluate(() => {
    const T = window.__T, panes = T.bigPanes();
    return panes.map((p) => {
      const own = T.ownPills.get(p), tr = p.querySelector('.topright'), r = p.parentElement.getBoundingClientRect();
      const d = own && own.querySelector('.prv-d'), t = own && own.querySelector('.prv-t');
      const q = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      return { own: !!own, date: d && d.textContent, time: t && t.textContent, dc: d && getComputedStyle(d).color, tc: t && getComputedStyle(t).color, box: own && q(own), first: q(tr.firstElementChild), pane: q(p.parentElement), when: T.paneStudyWhen ? T.paneStudyWhen(p) : {} };
    });
  });

  await sleep(2500);
  let a = await read();
  R.check('T48a no Study History answer and no date anywhere: nothing is made up', !a[1].own && !a[2].own, a.map((x) => x.date));

  await vp.evaluate(() => { window.__T.AP.hist = [
    { uid: '1.2.3.2', mod: 'CT', desc: 'CT CHEST W CONTRAST', t: new Date(2026, 11, 17, 9, 15).getTime(), shown: null },
    { uid: '1.2.3.9', mod: 'CT', desc: 'CT ABD PELVIS W/CONT', t: new Date(2026, 2, 25, 14, 49).getTime(), shown: { mo: 3, d: 25, h: 19, mi: 49, y: null } }]; });
  await sleep(2500);
  a = await read();
  console.log('T48b the fetched prior');
  R.check('T48b it shows its Study History date', a[1].date === 'Mar 25, 2026', a[1]);
  R.check('T48b and the time as Study History shows it', a[1].time === '19:49', a[1].time);
  R.check('T48b date orange, time muted orange', a[1].dc === 'rgb(255, 159, 10)' && a[1].tc === 'rgb(196, 127, 54)', [a[1].dc, a[1].tc]);
  R.check('T48b inside its own pane, at the top right', a[1].box && a[1].box.r <= a[1].pane.r && a[1].box.t >= a[1].pane.t && a[1].box.l > (a[1].pane.l + a[1].pane.r) / 2, a[1]);
  R.check('T48b OnePacs\u2019s text sits below it, not under it', a[1].box && a[1].first.t >= a[1].box.b - 1, [a[1].box, a[1].first]);
  R.check('T48b a study missing from Study History gets no date from another study', !a[2].own, a[2]);
  R.check('T48b panes with OnePacs\u2019s own date line keep it, no second date', !a[0].own && !a[3].own, a.map((x) => x.own));
  const kinds = await vp.evaluate(() => window.__T.histTargetOf('1.2.3.9', null).sub);
  R.check('T48b the History box header names the date too', /CT ABD PELVIS W\/CONT \u00b7 Mar 25, 2026/.test(kinds), kinds);
  if (shot) { await vp.evaluate(() => { document.querySelectorAll('.imageViewerViewportOverlay').forEach((o) => { o.style.background = '#000'; }); }); await vp.screenshot({ path: shot }); }

  console.log('T48c no Study History row, but the image header has a date');
  await vp.evaluate(() => { const cs = window.cornerstone, el = window.__T.bigPanes()[2]; const im = cs.getEnabledElement(el).image, s0 = im.data.string; im.data.string = (t) => (t === 'x00080020' ? '20250218' : t === 'x00080030' ? '220105' : s0(t)); });
  await sleep(1500);
  a = await read();
  R.check('T48c the header\u2019s date and time are shown', a[2].date === 'Feb 18, 2025' && a[2].time === '22:01', a[2]);

  console.log('T48d another series in the pane');
  await vp.evaluate(() => window.__mock.load(1, 0, 1, 'test'));
  await sleep(1500);
  const w = (await read())[1].when;
  R.check('T48d the date follows the study in the pane', w.date === 'Dec 17, 2026' && w.time === '09:15', w);

  console.log('T48e switched off');
  await vp.evaluate(() => { window.__T.cfg.paneDatePill = false; });
  await sleep(1500);
  a = await read();
  R.check('T48e no dates drawn, OnePacs\u2019s text back in place', a.every((x) => !x.own) && (await vp.evaluate(() => [...document.querySelectorAll('.topright')].every((t) => !t.style.translate))), a.map((x) => x.own));
  R.check('T48 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
