// Smoke test: the script loads without exceptions in the reporting window and on the viewer page.
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
(async () => {
  const script = process.argv[2];
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script });
  const logs = [];
  const rp = await ctx.newPage();
  rp.on('console', (m) => logs.push('report: ' + m.text()));
  rp.on('pageerror', (e) => logs.push('report PAGEERROR: ' + e.message));
  await rp.goto(HOST + '/web/main/#report/1001');
  await sleep(2500);
  R.check('report page: no errors', (await rp.evaluate(() => window.__errors)).length === 0, await rp.evaluate(() => window.__errors));
  R.check('report page: chip shown', await rp.evaluate(() => !!document.querySelector('[data-pan-revert-ui]')));
  const vp = await ctx.newPage();
  vp.on('console', (m) => logs.push('viewer: ' + m.text()));
  vp.on('pageerror', (e) => logs.push('viewer PAGEERROR: ' + e.message));
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3000);
  R.check('viewer page: no errors', (await vp.evaluate(() => window.__errors)).length === 0, await vp.evaluate(() => window.__errors));
  R.check('viewer page: active', await vp.evaluate(() => !!(window.__T && window.__T.active())));
  console.log(logs.filter((l) => /Pan-revert|ERROR/.test(l)).slice(0, 12).join('\n'));
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})();
