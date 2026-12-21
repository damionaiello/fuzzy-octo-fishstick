// v4.14.0: image-load guard and image-download watch (OnePacs incident report, Dec 18: one browser
// opened and dropped 200-300 image downloads in 2-3 minutes). Loads and pane swaps the script starts on
// its own stop past a per-minute limit; by-hand ones always go. The watch counts image downloads cut
// off in the window (XHR abort, fetch AbortError, websocket closed within 1 s), tells the script's from
// the viewer's, pauses the script's extra loading after a burst and shows it all in the slowdown check.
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

  console.log('T35a defaults and the watch');
  const d = await vp.evaluate(() => { const T = window.__T, c = T.cfg; return { on: c.loadGuard, loads: c.loadGuardLoads, swaps: c.loadGuardSwaps, trip: c.loadGuardTrip, net: c.netWatch, watching: T.lg().net, xhr: !!XMLHttpRequest.prototype.__lgHooked, wsOk: (() => { try { return WebSocket.OPEN === 1 && typeof WebSocket.prototype.send === 'function'; } catch (e) { return String(e); } })() }; });
  R.check('T35a guard on, 120 loads / 60 swaps a minute, pause after 40 cut off, watch on', d.on === true && d.loads === 120 && d.swaps === 60 && d.trip === 40 && d.net === true && d.watching === true && d.xhr === true, d);
  R.check('T35a WebSocket still looks like WebSocket (constants, prototype)', d.wsOk === true, d);
  const f = await vp.evaluate(async () => { try { const r = await fetch(location.href); return r.status; } catch (e) { return 'err ' + e.message; } });
  R.check('T35a page fetch still works through the watch', f === 200, f);

  console.log('T35b limits on loads and swaps the script starts on its own');
  const g = await vp.evaluate(() => {
    const T = window.__T, c = T.cfg; c.loadGuardLoads = 10; c.loadGuardSwaps = 4;
    const s = T.lg(); s.ev = { load: [], swap: [] }; s.paused = 0;
    const fake = () => Promise.resolve('img');
    const bg = []; for (let i = 0; i < 12; i++) bg.push(!!T.lgLoad('wadouri:https://x/wado?objectUID=1.' + i, 'tomo read-ahead', 'bg', fake));
    const user = !!T.lgLoad('wadouri:https://x/wado?objectUID=2.1', 'floating viewer', 'user', fake);
    const sw = []; for (let i = 0; i < 6; i++) sw.push(T.lgAllow('swap', 'priors follow', 'auto'));
    const swUser = T.lgAllow('swap', 'series step', 'user');
    c.loadGuard = false; const off = !!T.lgLoad('wadouri:https://x/wado?objectUID=3.1', 'tomo read-ahead', 'bg', fake) && T.lgAllow('swap', 'priors follow', 'auto'); c.loadGuard = true;
    const b = T.lgMinute();
    return { bg, user, sw, swUser, off, held: b.held, heldBy: b.heldBy };
  });
  R.check('T35b the first 10 background loads go, the 11th and 12th are held back', g.bg.slice(0, 10).every(Boolean) && !g.bg[10] && !g.bg[11], g.bg);
  R.check('T35b a load asked for by hand still goes past the limit', g.user === true, g);
  R.check('T35b 4 automatic pane swaps go, then held back; a swap by hand still goes', g.sw.join() === 'true,true,true,true,false,false' && g.swUser === true, g);
  R.check('T35b guard off: nothing held back', g.off === true, g);
  R.check('T35b held-back count by feature', g.held >= 4 && g.heldBy['tomo read-ahead'] === 2 && g.heldBy['priors follow'] === 2, g);

  console.log('T35c the watch tells the script\u2019s cut-off downloads from the viewer\u2019s');
  const w = await vp.evaluate(async () => {
    const T = window.__T, c = T.cfg; c.loadGuardLoads = 120; const s = T.lg(); s.ev = { load: [], swap: [] }; s.paused = 0; s.ab = [];
    const b0 = Object.assign({}, T.lgMinute());
    const cut = (u) => { const x = new XMLHttpRequest(); x.open('GET', u); x.send(); x.abort(); };
    for (let i = 0; i < 3; i++) T.lgLoad('wadouri:' + location.origin + '/wado?requestType=WADO&objectUID=9.' + i, 'tomo read-ahead', 'bg', (id) => { cut(id.replace(/^wadouri:/, '')); return Promise.resolve(); });
    for (let i = 0; i < 5; i++) cut(location.origin + '/wado?requestType=WADO&objectUID=8.' + i);
    cut(location.origin + '/settings.js');   // not an image: not counted
    await new Promise((r) => setTimeout(r, 300));
    const b = T.lgMinute();
    return { start: b.nStart - b0.nStart, mine: b.nMine - b0.nMine, cut: b.nCut - b0.nCut, cutMine: b.nCutMine - b0.nCutMine, short: b.nShort - b0.nShort };
  });
  R.check('T35c 8 image downloads started, 3 by the script', w.start === 8 && w.mine === 3, w);
  R.check('T35c 8 cut off, 3 of them the script\u2019s, all under 1 s; the .js request not counted', w.cut === 8 && w.cutMine === 3 && w.short === 8, w);
  const ws = await vp.evaluate(async () => {
    const T = window.__T, b0 = Object.assign({}, T.lgMinute());
    let inst = false; try { const s = new WebSocket('ws://127.0.0.1:9/'); inst = s instanceof WebSocket; } catch (e) { return 'err ' + e.message; }
    await new Promise((r) => setTimeout(r, 900));
    const b = T.lgMinute();
    return { inst, ws: b.nWs - b0.nWs, short: b.nWsShort - b0.nWsShort };
  });
  R.check('T35c a websocket is still a WebSocket, and one closed within 1 s is counted', ws && ws.inst === true && ws.ws === 1 && ws.short === 1, ws);

  console.log('T35d a burst pauses the script\u2019s extra loading and is saved for the slowdown check');
  const p = await vp.evaluate(async () => {
    const T = window.__T; const s = T.lg(); s.ab = []; s.paused = 0; localStorage.removeItem('onepacs-helper-net-log');
    for (let i = 0; i < 41; i++) { const x = new XMLHttpRequest(); x.open('GET', location.origin + '/wado?requestType=WADO&objectUID=7.' + i); x.send(); x.abort(); }
    await new Promise((r) => setTimeout(r, 300));
    const fake = () => Promise.resolve('img');
    const bg = !!T.lgLoad('wadouri:https://x/wado?objectUID=5.1', 'prior thumbnail', 'bg', fake);
    const user = !!T.lgLoad('wadouri:https://x/wado?objectUID=5.2', 'floating viewer', 'user', fake);
    const auto = T.lgAllow('swap', 'open defaults', 'auto');
    const log = JSON.parse(localStorage.getItem('onepacs-helper-net-log') || '[]');
    const text = window.__panRevertSlow();
    const toast = /paused its own extra image loading/.test((T.toastEl && T.toastEl.textContent) || '');
    return { paused: s.paused - Date.now(), why: s.pausedWhy, bg, user, auto, log, text, toast };
  });
  R.check('T35d 40 cut off in a minute: paused for about 3 minutes', p.paused > 170000 && p.paused <= 180000 && /cut off/.test(p.why), { paused: p.paused, why: p.why });
  R.check('T35d while paused: background loads and automatic swaps held back, by-hand loads go', !p.bg && !p.auto && p.user, p);
  R.check('T35d the burst minute is saved (numbers only) with PAUSED', p.log.length === 1 && p.log[0].trip === true && p.log[0].cut >= 40 && !/objectUID|wado/i.test(JSON.stringify(p.log)), p.log);
  R.check('T35d a toast says the script paused', p.toast, p.toast);
  R.check('T35d the slowdown check shows the image-download section, PAUSED, and the saved minute', /Image downloads in this window/.test(p.text) && /PAUSED now/.test(p.text) && /cut off \(\d+ by script/.test(p.text) && /VIEWER\u2019s own downloads/.test(p.text), p.text.split('\n').slice(-8));
  R.check('T35d the slowdown check has no study links', !/objectUID|wado\?/i.test(p.text));

  console.log('T35e settings page and console helper');
  const sp = await vp.evaluate(() => { const T = window.__T; return { page: JSON.stringify(T.SETTINGS_PAGES || T.SETTINGS_LAYOUT || '').includes('Image server safety') || null, net: typeof window.__panRevertNet === 'function' && /Image downloads/.test(window.__panRevertNet()) }; });
  R.check('T35e __panRevertNet() prints the image-download section', sp.net === true, sp);
  R.check('T35 no page errors', errs.length === 0 && (await vp.evaluate(() => window.__errors.filter((e) => !/WebSocket|127\.0\.0\.1/.test(e)))).length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
