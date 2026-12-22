// T43 (v4.22.1): Page Up/Down follows the order the series window SHOWS. The radiologist's MR brain
// (Dec 22): the cards were sorted by name before the images' tags loaded (ADC maps after the
// coronals) and stayed so, while the keys sorted afresh with the tags (ADC maps with the axials).
// Also the CT A/P of Dec 19: the first image of a reformat is a reference picture in another plane.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const base = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const AX = [1, 0, 0, 0, 1, 0], SAG = [0, 1, 0, 0, 0, -1], COR = [1, 0, 0, 0, 0, -1];
// [name, images, plane of the images, plane of the first image if different]
const MR = [['LOCALIZER', 18, SAG], ['AX DWI', 62, AX], ['SAG T1 FLAIR', 21, SAG], ['AX T2 FLAIR', 27, AX], ['AX T2 PROPELLER', 27, AX], ['AX GRE', 27, AX], ['COR T2 FSE', 30, COR], ['AX T1 FLAIR', 27, AX], ['APPARENT DIFFUSION COEFFICIENT', 31, AX], ['EXPONENTIAL APPARENT DIFFUSION', 31, AX]];
const CT = [['AX W PED', 136, AX], ['COR 5X5', 40, COR, SAG], ['SAG 5X5', 53, SAG, COR], ['SCOUT ABD/PEL PED', 2, COR], ['DOSE REPORT', 1, null]];
const prelude = (mod, ser) => 'window.__MOCK_STUDIES = ' + JSON.stringify([{ uid: '1.2.9.1', date: 'Dec 22, 2026 15:16:00 CST', dicomDate: '20261222', dicomTime: '151600', mod, desc: mod + ' TEST', series: ser.map((x) => [x[0], x[1]]) }]) + '; window.__MOCK_PANES = [[0, ' + ser.findIndex((x) => /^AX/.test(x[0])) + ']];\n' + base + `
window.__giveTags = () => { const S = ${JSON.stringify(ser)}; window.OHIF.viewer.Studies.all()[0].getDisplaySets().forEach((d, k) => d.images.forEach((im, n) => { if (S[k][2]) { im.imageOrientationPatient = n === 0 && S[k][3] ? S[k][3] : S[k][2]; im.imageType = 'DERIVED'; } })); };`;

async function run(browser, mod, ser, waitAfterTags) {
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude(mod, ser) });
  const vp = await ctx.newPage(); const errs = []; vp.on('pageerror', (e) => errs.push(e.message));
  await vp.goto(HOST + '/viewer/view/123456789'); await sleep(3500);
  const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
  pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
  await sleep(1500);
  const cards = () => pop.evaluate(() => [...document.querySelectorAll('.strip .th .l')].map((e) => e.textContent));
  const at = () => vp.evaluate(() => { const id = window.OHIF.viewerbase.layoutManager.viewportData[0].seriesInstanceUid; return window.__mock.studies[0].series[+/\.(\d+)$/.exec(id)[1]][0]; });
  const before = await cards();
  await sleep(5200);                                   // the name-based reading has expired
  await vp.evaluate(() => window.__giveTags());
  if (waitAfterTags) await sleep(4500 + 5200);         // the window has had time to sort itself again
  const first = await cards();
  await vp.bringToFront();
  const b = await vp.evaluate(() => { const r = document.querySelector('.imageViewerViewport').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await vp.mouse.click(b.x, b.y);
  const steps = [];
  for (const [key, n] of [['PageDown', ser.length - 1], ['PageUp', ser.length - 1]]) for (let k = 0; k < n; k++) {
    const c0 = await cards(), a0 = await at();
    await vp.keyboard.press(key); await sleep(450);
    steps.push({ from: a0, to: await at(), want: c0[c0.indexOf(a0) + (key === 'PageDown' ? 1 : -1)] || a0 });
  }
  await ctx.close();
  return { before, first, steps, errs };
}
(async () => {
  const R = results(); const browser = await launch();
  const bad = (r) => r.steps.filter((s) => s.to !== s.want);
  let r = await run(browser, 'MR', MR, false);
  R.check('T43a MR, tags just arrived: every Page Down/Up goes to the neighboring card', !bad(r).length, bad(r));
  R.check('T43b no page errors', !r.errs.length, r.errs);
  r = await run(browser, 'MR', MR, true);
  R.check('T43c MR: the window sorts itself again once the tags are in (diffusion maps with the axials)', r.before.indexOf('APPARENT DIFFUSION COEFFICIENT') > r.before.indexOf('COR T2 FSE') && r.first.indexOf('APPARENT DIFFUSION COEFFICIENT') < r.first.indexOf('SAG T1 FLAIR'), [r.before, r.first]);
  R.check('T43d and the keys follow it both ways', !bad(r).length, bad(r));
  r = await run(browser, 'CT', CT, true);
  R.check('T43e CT: a reference picture first in a reformat does not swap SAG and COR', JSON.stringify(r.first) === JSON.stringify(['AX W PED', 'SAG 5X5', 'COR 5X5', 'SCOUT ABD/PEL PED', 'DOSE REPORT']), r.first);
  R.check('T43f and the keys follow the cards', !bad(r).length, bad(r));
  await browser.close(); process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
