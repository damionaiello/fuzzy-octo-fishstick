// v3.97.0: in the series window's study list, priors with the current study's modality get a pink
// cue on their modality box (cfg.swSameMod: fill / letters / dot / off). The current study has none.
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
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  await vp.evaluate(() => { window.__T.cfg.impressionPrefetch = false; });
  const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
  pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
  await pop.setViewportSize({ width: 1100, height: 800 });
  await sleep(3000);
  const rows = () => pop.evaluate(() => ({ sm: document.querySelector('#list').dataset.sm, rows: [...document.querySelectorAll('.study[data-key]')].map((n) => { const m = n.querySelector('.mod'), cs = getComputedStyle(m), dot = getComputedStyle(m, '::after'); return { mod: m.textContent, cur: n.classList.contains('cur'), same: n.classList.contains('samemod'), bg: cs.backgroundColor, color: cs.color, dot: dot.content !== 'none' && dot.content !== '' ? dot.backgroundColor : '' }; }) }));
  const pinkBg = (c) => /rgba\(255, 55, 140/.test(c);
  let r = await rows();
  console.log('T24a default: off; with "fill" the prior CT gets a pink modality box');
  { const r0 = await rows(); R.check('T24a off by default: no pink anywhere', r0.sm === 'off' && r0.rows.every((x) => !/rgba\(255, 55, 140/.test(x.bg)), r0); }
  await vp.evaluate(() => { window.__T.cfg.swSameMod = 'fill'; window.__T.swRender && window.__T.swRender(); }); await sleep(1200);
  r = await rows();
  R.check('T24a three studies: current CT, prior CT, prior CR', r.rows.length === 3 && r.rows[0].cur && r.rows[0].mod === 'CT' && r.rows[1].mod === 'CT' && r.rows[2].mod === 'CR', r.rows);
  R.check('T24a the list style is "fill" once picked', r.sm === 'fill', r.sm);
  R.check('T24a the prior CT is marked and its box is pink', r.rows[1].same && pinkBg(r.rows[1].bg), r.rows[1]);
  R.check('T24a the current CT has no cue', !r.rows[0].same && !pinkBg(r.rows[0].bg), r.rows[0]);
  R.check('T24a the prior CR has no cue', !r.rows[2].same && !pinkBg(r.rows[2].bg), r.rows[2]);
  R.check('T24a the report outline is not replaced (box-shadow left to v3.95.0)', await pop.evaluate(() => !/255, 55, 140/.test(getComputedStyle(document.querySelectorAll('.study[data-key] .mod')[1]).boxShadow)));

  console.log('T24b the other looks and off');
  const setLook = async (v) => { await vp.evaluate((v) => { window.__T.cfg.swSameMod = v; window.__T.swRender && window.__T.swRender(); }, v); await sleep(1200); return rows(); };
  r = await setLook('letters');
  R.check('T24b letters: pink letters, gray box', r.sm === 'letters' && /255, 95, 168/.test(r.rows[1].color) && !pinkBg(r.rows[1].bg), r.rows[1]);
  r = await setLook('dot');
  R.check('T24b dot: pink corner dot on the prior CT only', r.sm === 'dot' && /255, 79, 160/.test(r.rows[1].dot) && !r.rows[0].dot && !r.rows[2].dot, r.rows);
  r = await setLook('off');
  R.check('T24b off: no pink anywhere', r.sm === 'off' && r.rows.every((x) => !pinkBg(x.bg) && !/255, 95, 168/.test(x.color) && !x.dot), r.rows);

  console.log('T24c modality matching');
  const m = await vp.evaluate(() => window.__T.swImageMods ? [window.__T.swImageMods('CT, KO'), window.__T.swImageMods('DX'), window.__T.swImageMods('SR'), window.__T.swImageMods('')] : null);
  R.check('T24c "CT, KO" counts as CT, DX as plain film, SR alone has none', m && JSON.stringify(m) === '[["CT"],["CR"],[],[]]', m);
  R.check('T24 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
