// v3.90.0: OnePacs shortcut letters pressed while the series pop-out has the keyboard reach the viewer
// (before, they went nowhere and the radiologist had to press again after clicking the viewer).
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
  await sleep(3500);
  await vp.evaluate(() => { window.__keys = []; document.addEventListener('keydown', (e) => window.__keys.push(e.key + (e.isTrusted ? '' : '*'))); });
  const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
  pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
  await sleep(2000);
  const keys = () => vp.evaluate(() => window.__keys.slice());
  const loads = () => vp.evaluate(() => (window.__mock.loads || []).length);
  await pop.bringToFront(); await pop.mouse.click(5, 5);
  await pop.keyboard.press('z'); await sleep(150);
  R.check('T18a Z (an OnePacs tool key) pressed in the pop-out reaches the viewer, once', JSON.stringify(await keys()) === '["z*"]', await keys());
  await pop.keyboard.press('a'); await sleep(150);
  R.check('T18b A too', JSON.stringify(await keys()) === '["z*","a*"]', await keys());
  await vp.evaluate(() => { window.__keys.length = 0; });
  await pop.keyboard.press('k'); await pop.keyboard.press('Shift+Z'); await sleep(150);
  R.check('T18c keys that are not OnePacs shortcuts (K, Shift+Z) are not sent', (await keys()).length === 0, await keys());
  const l0 = await loads();
  await pop.keyboard.press('PageDown'); await sleep(600);
  R.check('T18d Page Down keeps its pop-out meaning (next series) and is not sent as a key', (await keys()).length === 0 && (await loads()) > l0, [await keys(), l0, await loads()]);
  const rep = await vp.evaluate(() => (window.__panRevertKeys ? window.__panRevertKeys() : ''));
  R.check('T18e the key check counts the keys from the series window', /from the series window 2\b/.test(rep), rep.split('\n').slice(-1)[0]);
  R.check('T18f no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
