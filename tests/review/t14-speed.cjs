// v3.89.0 speed pass: the viewer's jobs share one clock, keep running, can be stopped, don't starve each
// other, and run 4x less often after a minute with no mouse or keyboard (the first touch wakes them).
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
  await sleep(6000);
  const runs = (name) => vp.evaluate((n) => (window.__T.PERF.t[n] || { n: 0 }).n, name);

  console.log('T14a the jobs run on one shared clock');
  {
    const info = await vp.evaluate(() => ({ jobs: window.__T.JOBS.length, names: [...new Set(window.__T.JOBS.map((j) => j.name))], ran: Object.keys(window.__T.PERF.t), clock: !!window.__T.jobClock }));
    R.check('T14a the viewer registered its jobs on the shared clock', info.clock && info.jobs >= 8, info.names);
    R.check('T14a the jobs ran', ['pane borders', 'default tool watch', 'OnePacs keys'].every((n) => info.ran.includes(n)), info.ran);
    R.check('T14a the performance check names the clock', /jobs on one clock/.test(await vp.evaluate(() => window.__T.perfReport())));
  }

  console.log('T14b two slow jobs both keep running, and a stopped job stops');
  {
    await vp.evaluate(() => {
      const busy = (ms) => { const t = performance.now(); while (performance.now() - t < ms) { /* work */ } };
      window.__slowA = window.__T.every(200, 'test slow A', () => busy(20));
      window.__slowB = window.__T.every(200, 'test slow B', () => busy(20));
    });
    await vp.mouse.move(300, 300); await sleep(3000);
    const a = await runs('test slow A'), b = await runs('test slow B');
    R.check('T14b neither slow job is starved', a >= 6 && b >= 6, { a, b });
    await vp.evaluate(() => { window.__T.stopEvery(window.__slowA); window.__T.stopEvery(window.__slowB); });
    const a1 = await runs('test slow A'); await sleep(1500);
    R.check('T14b a stopped job no longer runs', (await runs('test slow A')) === a1);
  }

  console.log('T14c after a minute without mouse or keyboard the jobs slow down, and wake on the first touch (about 75 s)');
  {
    await vp.evaluate(() => { window.__fast = window.__T.every(500, 'test 0.5 s job', () => {}); });
    await sleep(64000);
    R.check('T14c the window counts as idle', await vp.evaluate(() => window.__T.isIdle()));
    const i0 = await runs('test 0.5 s job'); await sleep(4000);
    const idleRuns = (await runs('test 0.5 s job')) - i0;
    R.check('T14c while idle a 0.5 s job runs about every 2 s', idleRuns >= 1 && idleRuns <= 3, idleRuns);
    await vp.mouse.move(400, 320); await sleep(150);
    R.check('T14c the first touch ends idle', !(await vp.evaluate(() => window.__T.isIdle())));
    const w0 = await runs('test 0.5 s job'); await sleep(4000);
    const busyRuns = (await runs('test 0.5 s job')) - w0;
    R.check('T14c after the touch it runs every 0.5 s again', busyRuns >= 6, busyRuns);
    R.check('T14c the performance check says idle or in use', /in use|idle/.test(await vp.evaluate(() => window.__T.perfReport())));
  }
  R.check('T14 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
