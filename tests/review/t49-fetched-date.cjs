// v4.26.1: a prior fetched from Study History comes from OnePacs without a study date, so the pane's
// own date line stays empty. The script shows the date and time of its Study History row instead,
// under the study description, where OnePacs writes it for the other studies. Fake data only.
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
      const own = (T.dateLines && T.dateLines.get(p)) || T.ownPills.get(p), tr = p.querySelector('.topright'), r = p.parentElement.getBoundingClientRect();
      const d = own && own.querySelector('.prv-d'), t = own && own.querySelector('.prv-t');
      const q = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      return { own: !!own, date: d && d.textContent, time: t && t.textContent, dc: d && getComputedStyle(d).color, tc: t && getComputedStyle(t).color, box: own && q(own), lines: [...tr.children].map((c) => c.innerText.trim()).filter(Boolean), sep: T.ownPills.has(p), fs: t && [getComputedStyle(d).fontSize, getComputedStyle(t).fontSize, getComputedStyle(d).fontWeight, getComputedStyle(t).fontWeight].join(), like: (() => { const o = panes[0].querySelector('.prv-date'); const x = o && o.querySelector('.prv-d'), y = o && o.querySelector('.prv-t'); return x && y && [getComputedStyle(x).fontSize, getComputedStyle(y).fontSize, getComputedStyle(x).fontWeight, getComputedStyle(y).fontWeight].join(); })(), pane: q(p.parentElement), when: T.paneStudyWhen ? T.paneStudyWhen(p) : {} };
    });
  });

  await sleep(2500);
  let a = await read();
  R.check('T49a no Study History answer and no date anywhere: nothing is made up', !a[1].own && !a[2].own, a.map((x) => x.date));

  await vp.evaluate(() => { window.__T.AP.hist = [
    { uid: '1.2.3.2', mod: 'CT', desc: 'CT CHEST W CONTRAST', t: new Date(2026, 11, 17, 9, 15).getTime(), shown: null },
    { uid: '1.2.3.9', mod: 'CT', desc: 'CT ABD PELVIS W/CONT', t: new Date(2026, 2, 25, 14, 49, 3).getTime(), shown: { mo: 3, d: 25, h: 19, mi: 49, y: null, z: 'CST' } }]; });
  await sleep(2500);
  a = await read();
  console.log('T49b the fetched prior');
  R.check('T49b it shows its Study History date', a[1].date === 'Mar 25, 2026', a[1]);
  R.check('T49b and the time in OnePacs\u2019s format, zone as Study History shows it', a[1].time === '19:49:03 CST', a[1].time);
  R.check('T49b date orange, time muted orange', a[1].dc === 'rgb(255, 159, 10)' && a[1].tc === 'rgb(196, 127, 54)', [a[1].dc, a[1].tc]);
  R.check('T49b inside its own pane, at the top right', a[1].box && a[1].box.r <= a[1].pane.r && a[1].box.t >= a[1].pane.t && a[1].box.l > (a[1].pane.l + a[1].pane.r) / 2, a[1]);
R.check('T49b in order: description, date, time, Acq, Loc', JSON.stringify(a[1].lines) === JSON.stringify(['CT ABD PELVIS W/CONT', 'Mar 25, 2026\n19:49:03 CST', 'Acq: 19:48:56.57', 'Loc: H76.1']), a[1].lines);
  R.check('T49b same sizes and weights as a pane with OnePacs\u2019s own date, no separate corner date', a[1].fs && a[1].fs === a[1].like && !a[1].sep, [a[1].fs, a[1].like]);
  await sleep(2200);
  R.check('T49b still one date after more checks', await vp.evaluate(() => document.querySelectorAll('.prv-own-date').length) === 1);
  await vp.evaluate(() => { const tr = document.querySelectorAll('.imageViewerViewportOverlay')[1].querySelector('.topright'); tr.lastElementChild.textContent = 'Loc: H80.0'; tr.querySelector('.prv-own-date').remove(); });
  await sleep(100);
  R.check('T49b OnePacs redraws its text: the date is back at once', await vp.evaluate(() => document.querySelectorAll('.prv-own-date').length) === 1);
  R.check('T49b a study missing from Study History gets no date from another study', !a[2].own, a[2]);
  R.check('T49b panes with OnePacs\u2019s own date line keep it, no second date', !a[0].own && !a[3].own, a.map((x) => x.own));
  const kinds = await vp.evaluate(() => window.__T.histTargetOf('1.2.3.9', null).sub);
  R.check('T49b the History box header names the date too', /CT ABD PELVIS W\/CONT \u00b7 Mar 25, 2026/.test(kinds), kinds);
  if (shot) { await vp.evaluate(() => { document.querySelectorAll('.imageViewerViewportOverlay').forEach((o) => { o.style.background = '#000'; }); }); await vp.screenshot({ path: shot }); }

  console.log('T49c no Study History row, but the image header has a date');
  await vp.evaluate(() => { const cs = window.cornerstone, el = window.__T.bigPanes()[2]; const im = cs.getEnabledElement(el).image, s0 = im.data.string; im.data.string = (t) => (t === 'x00080020' ? '20250218' : t === 'x00080030' ? '220105' : s0(t)); });
  await sleep(1500);
  a = await read();
  R.check('T49c the header\u2019s date and time are shown', a[2].date === 'Feb 18, 2025' && a[2].time === '22:01:05', a[2]);

  const vary = await vp.evaluate(() => { const T = window.__T, r = T.AP.hist[1], p = T.bigPanes()[1], im = window.cornerstone.getEnabledElement(p).image, s0 = im.data.string, out = [], t0 = r.t;
    const go = () => out.push(T.paneStudyWhen(p).time);
    r.t = new Date(2026, 2, 25, 14, 49).getTime(); go();
    im.data.string = (t) => (t === 'x00080030' ? '144937.120' : s0(t)); go();
    im.data.string = (t) => (t === 'x00080030' ? '145237' : s0(t)); go();
    im.data.string = s0; r.shown = { mo: 3, d: 25, h: 19, mi: 49, y: null, z: '' }; r.t = t0; go();
    r.shown = T.apShownOk({ mo: 3, d: 25, h: 19, mi: 49, z: '<b>x</b>' }); go(); r.shown.z = 'CST'; r.t = null; r.shown.y = 2026; go(); r.t = t0; return out; });
  R.check('T49g seconds: from the row, else the image header when its minutes agree; no zone is guessed', JSON.stringify(vary) === JSON.stringify(['19:49:00 CST', '19:49:37 CST', '19:49:00 CST', '19:49:03', '19:49:03', '19:49:00 CST']), vary);

  console.log('T49f OnePacs\u2019s text hidden: the separate corner date takes over');
  await vp.evaluate(() => { document.querySelectorAll('.imageViewerViewportOverlay')[2].querySelector('.topright').style.display = 'none'; });
  await sleep(1500);
  a = await read();
  R.check('T49f date and time shown in the corner', a[2].sep && a[2].date === 'Feb 18, 2025' && a[2].time === '22:01:05', a[2]);

  console.log('T49d another series in the pane');
  await vp.evaluate(() => window.__mock.load(1, 0, 1, 'test'));
  await sleep(1500);
  const w = (await read())[1].when;
  R.check('T49d the date follows the study in the pane', w.date === 'Dec 17, 2026' && w.time === '09:15:00', w);

  console.log('T49e switched off');
  await vp.evaluate(() => { window.__T.cfg.paneDatePill = false; });
  await sleep(1500);
  a = await read();
  R.check('T49e no dates drawn, OnePacs\u2019s text back in place', a.every((x) => !x.own) && (await vp.evaluate(() => [...document.querySelectorAll('.topright')].every((t) => !t.style.translate))), a.map((x) => x.own));
  R.check('T49 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
