// "Relevant only" in the series window lasts for one study: it is never saved, and it goes off when
// the study changes. Also: the date in the impression box is orange and never cut off, and the
// numeric date format (cfg.swDateFmt).
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const errs = [];
  await ctx.addInitScript(() => {
    const S = (n, date, mod, desc) => ({ uid: '1.2.3.' + n, date: date[0], dicomDate: date[1], dicomTime: date[2], mod, desc, series: [['AX', 40]] });
    window.__MOCK_STUDIES = [
      S(2, ['Dec 21, 2026 15:48:00 CST', '20261221', '154800'], 'CT', 'CT HEAD WO CONTRAST'),
      S(3, ['Nov 02, 2026 14:30:00 CST', '20261102', '143000'], 'MR', 'MR BRAIN WO CONTRAST WITH A VERY LONG STUDY DESCRIPTION THAT CANNOT FIT'),
      S(4, ['Oct 05, 2025 11:11:00 CST', '20251005', '111100'], 'CR', 'XR FOOT LEFT 3 VIEWS'),
    ];
    window.__MOCK_PANES = [[0, 0], [1, 0], [0, 0], [1, 0]];
  });
  const openViewer = async () => {
    const vp = await ctx.newPage();
    vp.on('pageerror', (e) => errs.push(e.message));
    await vp.setViewportSize({ width: 1500, height: 900 });
    await vp.goto(HOST + '/viewer/view/123456789');
    await sleep(3500);
    await vp.evaluate(() => { window.__T.cfg.impressionPrefetch = false; });
    const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
    pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
    await pop.setViewportSize({ width: 1100, height: 800 });
    await sleep(3000);
    return { vp, pop };
  };
  const look = (pop) => pop.evaluate(() => ({ on: document.getElementById('rbtn').classList.contains('on'), n: document.querySelectorAll('#list .study[data-key]').length, dates: [...document.querySelectorAll('#list .study .dp')].map((x) => x.textContent), years: document.querySelectorAll('#list .study .dp .yr').length, card: (document.querySelector('.strip .d') || {}).textContent }));

  console.log('T39a "Relevant only" is for one study');
  let { vp, pop } = await openViewer();
  let r = await look(pop);
  R.check('T39a starts off with all three studies', !r.on && r.n === 3, r);
  await pop.click('#rbtn'); await sleep(900);
  r = await look(pop);
  R.check('T39a on: the foot film is hidden', r.on && r.n === 2, r);
  await sleep(2500);
  r = await look(pop);
  R.check('T39a it stays on while the same study is read', r.on && r.n === 2, r);
  await vp.evaluate(() => { window.__T.save(); });
  await pop.close(); await vp.close();
  ({ vp, pop } = await openViewer());
  r = await look(pop);
  R.check('T39a the next viewer page starts with it off and every prior listed', !r.on && r.n === 3, r);
  await pop.click('#rbtn'); await sleep(900);
  R.check('T39a it can be switched on again', (await look(pop)).on);
  await pop.click('#rbtn'); await sleep(900);
  r = await look(pop);
  R.check('T39a a second click shows all again', !r.on && r.n === 3, r);
  // The same page moves on to another study: a different current study UID.
  await pop.click('#rbtn'); await sleep(900);
  await vp.evaluate(() => { const items = document.querySelectorAll('.studyBrowserItem'); items[0].parentNode.insertBefore(items[1], items[0]); });
  await sleep(6000);
  await vp.evaluate(() => window.__T.swRender()); await sleep(500);
  r = await look(pop);
  R.check('T39a another current study on the same page turns it off', !r.on && r.n === 3, r);
  await pop.close(); await vp.close();

  console.log('T39b a switch saved by an older version is ignored');
  ({ vp, pop } = await openViewer());
  await vp.evaluate(() => { window.__T.cfg.swRelevantOnly = true; window.__T.save(); });
  await pop.close(); await vp.close();
  ({ vp, pop } = await openViewer());
  r = await look(pop);
  R.check('T39b still off with every prior listed', !r.on && r.n === 3, r);

  console.log('T39c the date in the impression box');
  const head = (page) => page.evaluate(() => { const b = document.querySelector('[data-imp-box]'); const d = b && b.querySelector('[data-imp-date]'); if (!d) return null; const r = d.getBoundingClientRect(), q = b.getBoundingClientRect(); return { text: d.textContent, color: getComputedStyle(d).color, whole: r.width > 0 && r.right <= q.right }; });
  await (await pop.$$('.study[data-key] .mod'))[1].hover(); await sleep(900);
  let h = await head(pop);
  R.check('T39c list box: date in the list amber, whole beside a long study name', h && h.text === '11/02/2026' && h.color === 'rgb(224, 160, 80)' && h.whole, h);
  await pop.mouse.move(800, 750); await sleep(700);

  console.log('T39d numeric dates');
  r = await look(pop);
  R.check('T39d numbers by default, two digits each', JSON.stringify(r.dates) === '["12/21/2026","11/02/2026","10/05/2025"]', r.dates);
  R.check('T39d the earlier year keeps its color', r.years === 1, r.years);
  R.check('T39d the cards follow', /12\/21\/2026/.test(r.card || ''), r.card);
  await vp.evaluate(() => { window.__T.cfg.swDateFmt = 'name'; window.__T.swRender(); }); await sleep(900);
  r = await look(pop);
  R.check('T39d the setting brings month names back', r.dates[0] === 'Dec 21, 2026' && /Dec 21, 2026/.test(r.card || ''), r.dates);
  await (await pop.$$('.study[data-key] .mod'))[1].hover(); await sleep(900);
  h = await head(pop);
  R.check('T39d the impression box follows', h && /Nov 0?2, 2026/.test(h.text), h);
  console.log('T39e a linked study from the current year has no blue year; the red age is larger than the date');
  await vp.evaluate(() => { const T = window.__T; T.cfg.swDateFmt = 'mdy'; T.swToggleLinked(T.swStudies().find((s) => /MR BRAIN/.test(s.desc)).key); }); await sleep(900);
  const lk = await pop.evaluate(() => [...document.querySelectorAll('#list .study')].map((n) => ({ linked: n.classList.contains('lnk'), date: (n.querySelector('.dp') || {}).textContent, year: !!n.querySelector('.dp .yr') })));
  R.check('T39e the linked study\u2019s date is all one color', lk[1].linked && lk[1].date === '11/02/2026' && !lk[1].year, lk);
  R.check('T39e an earlier-year prior keeps its blue year', lk[2].year, lk);
  const px = await vp.evaluate(() => [window.__T.agePx(), window.__T.cuePx(), (document.getElementById('prv-age-css') || {}).textContent]);
  R.check('T39e the age is 18 px and the date stays 16 px', px[0] === '18px' && px[1] === '16px' && /font-size:18px/.test(px[2] || ''), px);
  const mig = await vp.evaluate(() => { const T = window.__T, c = T.cfg; c.cueFontPx = 20; delete c.ageSize4193; T.migrateCfg(); const v = c.ageFontPx; T.migrateCfg(); c.cueFontPx = 16; return [v, c.ageFontPx]; });
  R.check('T39e a size picked in Settings before is kept, a step up, once', mig[0] === 22 && mig[1] === 22, mig);
  R.check('T39 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
