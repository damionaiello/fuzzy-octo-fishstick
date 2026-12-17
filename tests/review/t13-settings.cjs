// v3.88.0: settings safety (two windows no longer undo each other's changes), the version in builds
// without GM_info, honest copy messages, and the comparison toggle matched by OnePacs's own study id.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST, versionOf } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const KEY = 'gm:onepacs-pan-revert-config';

(async () => {
  const R = results();
  const browser = await launch();
  const stored = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
  const T = (p, fn, arg) => p.evaluate(fn, arg);
  // Two viewer windows of one browser (they share the saved settings, as two Tampermonkey tabs do).
  async function twoViewers() {
    const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
    const errs = [];
    const open = async () => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await p.goto(HOST + '/viewer/view/123456789'); return p; };
    const A = await open(); await sleep(2500);
    const B = await open(); await sleep(2500);
    return { ctx, A, B, errs };
  }

  console.log('T13a a window opened earlier no longer puts back what another window changed');
  {
    const { ctx, A, B, errs } = await twoViewers();
    await T(A, () => { window.__T.cfg.lightMode = true; window.__T.cfg.panelW = 520; window.__T.save(); });
    // B still holds the old settings and saves a change of its own straight away (before its 2 s look).
    await T(B, () => { window.__T.cfg.swMapH = 210; window.__T.save(); });
    let s = await stored(A);
    R.check('T13a the change made in window A is still saved', s.lightMode === true && s.panelW === 520, { lightMode: s.lightMode, panelW: s.panelW });
    R.check('T13a the change made in window B is saved too', s.swMapH === 210, s.swMapH);
    R.check('T13a window B now uses A\'s change', await T(B, () => window.__T.cfg.lightMode === true && window.__T.cfg.panelW === 520));
    // A stale window that saves again and again (as the key watch does) still changes nothing else.
    await T(A, () => { window.__T.cfg.invertZoom = true; window.__T.save(); });
    for (let i = 0; i < 4; i++) await T(B, (i) => { window.__T.cfg.panelH = 300 + i; window.__T.save(); }, i);
    s = await stored(A);
    R.check('T13a repeated saves in B keep A\'s later change', s.invertZoom === true && s.panelH === 303, { invertZoom: s.invertZoom, panelH: s.panelH });
    R.check('T13a no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T13b settings inside a setting (key lists) are merged one entry at a time');
  {
    const { ctx, A, B } = await twoViewers();
    await T(A, () => { window.__T.cfg.toolHotkeys.Probe = 'u'; window.__T.save(); });
    await T(B, () => { window.__T.cfg.toolHotkeys.Crosshairs = 'j'; window.__T.save(); });
    const s = await stored(A);
    R.check('T13b both new keys are saved', s.toolHotkeys && s.toolHotkeys.Probe === 'u' && s.toolHotkeys.Crosshairs === 'j', s.toolHotkeys);
    // A setting removed in one window stays removed.
    await T(A, () => { delete window.__T.cfg.toolHotkeys.Probe; window.__T.save(); });
    await T(B, () => { window.__T.cfg.panelW = 480; window.__T.save(); });
    const s2 = await stored(A);
    R.check('T13b a key removed in A is not put back by B', s2.toolHotkeys && !('Probe' in s2.toolHotkeys) && s2.toolHotkeys.Crosshairs === 'j', s2.toolHotkeys);
    await ctx.close();
  }

  console.log('T13c the viewer takes over other windows\' changes by itself, and keeps its own unsaved ones');
  {
    const { ctx, A, B } = await twoViewers();
    await T(B, () => { window.__T.cfg.swMapH = 222; });            // changed in B, not saved yet
    await T(A, () => { window.__T.cfg.invertZoom = true; window.__T.cfg.swMapH = 150; window.__T.save(); });
    await sleep(2600);
    R.check('T13c B picked up A\'s change within a few seconds', await T(B, () => window.__T.cfg.invertZoom === true));
    R.check('T13c B kept its own unsaved change', await T(B, () => window.__T.cfg.swMapH === 222));
    await T(B, () => window.__T.save());
    const s = await stored(A);
    R.check('T13c B\'s change, saved last, is the one kept', s.swMapH === 222 && s.invertZoom === true, { swMapH: s.swMapH, invertZoom: s.invertZoom });
    await ctx.close();
  }

  console.log('T13d Reset in one window resets everything, including what another window changed');
  {
    const { ctx, A, B } = await twoViewers();
    await T(A, () => { window.__T.cfg.lightMode = true; window.__T.cfg.panelW = 520; window.__T.save(); });
    await T(B, () => window.__T.resetAll()); await sleep(300);
    const s = await stored(A);
    R.check('T13d Reset puts a setting changed in A back to the default', s.lightMode === false, s.lightMode);
    R.check('T13d Reset keeps what it always keeps (panel size), taken from the latest copy', s.panelW === 520, s.panelW);
    await ctx.close();
  }

  console.log('T13e the version shows in builds without GM_info (the Chrome extension copy)');
  {
    const { ctx, A } = await twoViewers();
    const want = versionOf(script);
    R.check('T13e with GM_info: the header version', await T(A, () => window.__T.scriptVersion()) === want);
    const v = await T(A, () => { delete window.GM_info; return window.__T.scriptVersion(); });
    R.check('T13e without GM_info: the same version, from the script itself', v === want, { v, want });
    await ctx.close();
  }

  console.log('T13f "copied" shows only when the copy worked');
  {
    const { ctx, A } = await twoViewers();
    const toastAfter = async (ok) => {
      await T(A, (ok) => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => (ok ? Promise.resolve() : Promise.reject(new Error('NotAllowedError'))) } });
        window.__T.copyText('text', 'IT WORKED', 2500, 'IT FAILED');
      }, ok);
      await sleep(200);
      return T(A, () => [...document.querySelectorAll('[data-pan-revert-ui]')].map((e) => e.textContent).filter((t) => /IT (WORKED|FAILED)/.test(t)).join('|'));
    };
    R.check('T13f a refused copy says it failed', /IT FAILED/.test(await toastAfter(false)));
    R.check('T13f a copy that worked says so', /IT WORKED/.test(await toastAfter(true)));
    await ctx.close();
  }

  console.log('T13g the comparison toggle goes by OnePacs\'s own study id when the grid\'s records can be read');
  {
    const { ctx } = await newContext(browser, { script });
    const sender = await ctx.newPage(); await sender.goto(HOST + '/mock/sender.html');
    const rp = await ctx.newPage(); await rp.goto(HOST + '/web/main/#report/2001');
    const st = (mo, d, h, mi) => ({ y: 2026, mo, d, h, mi });
    // Two films taken the same minute with the same description: text alone can't tell them apart.
    const rows = [
      { id: 'X', cur: true, stamp: '12/17 08:02 CST', text: 'CT - CT CHEST W CONTRAST', uid: '9.1' },
      { id: 'P1', stamp: '11/02 14:30 CST', text: 'CR - XR CHEST 1 VIEW', uid: '9.2', link: 'unlinked' },
      { id: 'P2', stamp: '11/02 14:30 CST', text: 'CR - XR CHEST 1 VIEW', uid: '9.3', link: 'unlinked' },
      { id: 'Z', stamp: '12/17 08:02 CST', text: 'CT - CT CHEST W CONTRAST', uid: '9.4', link: 'unlinked' },
    ];
    await rp.evaluate((rows) => { window.useExtRecords(); window.setRows(2001, rows, {}); }, rows);
    await rp.bringToFront();
    const send = (current, prior) => sender.evaluate(([current, prior]) => {
      const msg = { type: 'prior-viewed', host: location.host, t: Date.now(), current, prior };
      const bc = new BroadcastChannel('onepacs-helper-compare'); bc.postMessage(msg); setTimeout(() => bc.close(), 50);
    }, [current, prior]);
    const clicks = () => rp.evaluate(() => window.__clicks.slice());
    const cur = { stamp: st(12, 17, 8, 2), desc: 'CT CHEST W CONTRAST', mod: 'CT' };
    const pri = { stamp: st(11, 2, 14, 30), desc: 'XR CHEST 1 VIEW', mod: 'CR' };
    await send(cur, pri); await sleep(2600);
    R.check('T13g without study ids, two same rows are left alone (as before)', (await clicks()).length === 0, await clicks());
    // The viewer is reading Z (same time and description as X), not X: this report is not Z's.
    await send(Object.assign({ uid: '9.4' }, cur), Object.assign({ uid: '9.3' }, pri)); await sleep(2600);
    R.check('T13g with study ids, a prior is not ticked on another study\'s report', (await clicks()).length === 0, await clicks());
    await send(Object.assign({ uid: '9.1' }, cur), Object.assign({ uid: '9.3' }, pri)); await sleep(2600);
    const c = await clicks();
    R.check('T13g with study ids, exactly the right one of the two rows is ticked', c.length === 1 && c[0].prior === 'P2' && c[0].nowOn, c);
    await ctx.close();
  }

  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
