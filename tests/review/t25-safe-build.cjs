// OnePacs-safe build (onepacs-safe.user.js): the five carved-out features are gone from the code and
// from every place a user could reach them, it installs as its own script, and the rest still starts.
// Run only for the safe build (run-all.cjs skips it for the full script).
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const src = fs.readFileSync(script, 'utf8');

(async () => {
  const R = results();
  console.log('T25a the file: its own script, no code of the removed features');
  const hdr = (k) => ((new RegExp('// @' + k + '\\s+(\\S.*)')).exec(src) || [])[1] || '';
  R.check('T25a own name and namespace', /OnePacs-safe build/.test(hdr('name')) && hdr('namespace') === 'coaxion-radiology-safe', [hdr('name'), hdr('namespace')]);
  R.check('T25a updates from onepacs-safe.user.js, not the full script', /\/onepacs-safe\.user\.js$/.test(hdr('updateURL')) && /\/onepacs-safe\.user\.js$/.test(hdr('downloadURL')), [hdr('updateURL'), hdr('downloadURL')]);
  const gone = ['activateSuv', 'suvMeasure', 'suvFactorOf', 'activateCad', 'CAD_SOP', '1.2.840.10008.5.1.4.1.1.88.50', 'cadSet', 'activatePlainFilm', 'pfAutoWindow', 'pfAutoWl',
    'activateCobb', 'cobbCalc', 'COBB_TOOL', 'swRelevantOnly', 'regionsOf', 'SW_REGIONS', 'id="rbtn"', 'suvVolume', 'cadKey', 'autoWlKey', 'cobbKey', 'plainFilmRing'];
  const left = gone.filter((w) => src.includes(w));
  R.check('T25a backups carry the full-script version their settings match', /const SETTINGS_BASE = '\d+\.\d+\.\d+'/.test(src) && /version: SETTINGS_BASE, safeBuild:/.test(src));
  R.check('T25a none of the removed functions, settings or the CAD SR type are in the file', left.length === 0, left);

  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const vp = await ctx.newPage();
  const errs = [];
  vp.on('pageerror', (e) => errs.push(e.message));
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  R.check('T25b the script is active on the viewer', await vp.evaluate(() => window.__T.active()), null);

  console.log('T25c the settings panel offers none of them');
  await vp.evaluate(() => window.__T.togglePanel()); await sleep(400);
  const pages = await vp.evaluate(() => [...document.querySelectorAll('[data-prv-panel] .prv-nv')].map((b) => b.textContent.trim()));
  R.check('T25c no PET page', pages.length > 5 && !pages.some((t) => /PET/.test(t)), pages);
  let text = '';
  for (let i = 0; i < pages.length; i++) {
    await vp.evaluate((i) => document.querySelectorAll('[data-prv-panel] .prv-nv')[i].click(), i); await sleep(200);
    text += ' ' + await vp.evaluate(() => document.querySelector('[data-prv-panel]').textContent);
  }
  const words = ['SUV', 'Cobb', 'CAD marks', 'Auto W/L', 'Relevant only', 'same body region'].filter((w) => text.includes(w));
  R.check('T25c no setting, key or button for SUV, CAD marks, Auto W/L, Cobb or the body-region filter on any page', words.length === 0, words);
  await vp.evaluate(() => window.__T.togglePanel()); await sleep(200);

  console.log('T25d the ring has no Cobb, even when a saved ring still lists it');
  await vp.evaluate(() => { window.__T.cfg.radialTools = ['Stack', 'Length', 'Angle', 'Cobb', 'Ellipse']; });
  await vp.mouse.click(520, 260, { button: 'right' }); await sleep(400);
  const ring = await vp.evaluate(() => ({ tools: [...document.querySelectorAll('[data-ring-tool]')].map((b) => b.getAttribute('data-ring-tool')), cad: !!document.querySelector('[data-ring-cad]'), auto: !!document.querySelector('[data-ring-preset="Auto"]') }));
  R.check('T25d the ring opened without Cobb', ring.tools.includes('Length') && !ring.tools.includes('Cobb'), ring.tools);
  R.check('T25d no CAD chip and no Auto preset on the ring', !ring.cad && !ring.auto, ring);
  await vp.keyboard.press('Escape'); await sleep(200);

  console.log('T25e the series window has no "Relevant only" switch and lists every study');
  await vp.evaluate(() => { window.__T.cfg.impressionPrefetch = false; window.__T.cfg.swRelevantOnly = true; });   // a setting left from the full script is ignored
  const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
  pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
  await sleep(3000);
  const pw = await pop.evaluate(() => ({ rbtn: !!document.getElementById('rbtn'), rows: document.querySelectorAll('.study[data-key]').length }));
  R.check('T25e no Relevant only switch', !pw.rbtn, pw);
  R.check('T25e all three mock studies listed (current CT, prior CT, prior CR)', pw.rows === 3, pw.rows);

  R.check('T25 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
