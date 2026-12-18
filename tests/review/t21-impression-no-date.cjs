// v3.94.2: a prior whose row in the viewer's list shows no date (seen on a study added after the
// viewer opened) still gets its Impression button, and the request goes out with the study UID so the
// reporting window can match OnePacs's own record. The date comes from the viewer's study record.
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
  await vp.addInitScript(() => {
    window.__MOCK_STUDIES = [
      { uid: '1.2.3.2', date: 'Dec 17, 2026 09:15:00 CST', dicomDate: '20261217', dicomTime: '091500', mod: 'CT', desc: 'CT CHEST W CONTRAST', series: [['AX SOFT', 120], ['AX LUNG', 120]] },
      { uid: '1.2.3.3', date: '', dicomDate: '20261016', dicomTime: '104500', mod: 'CT', desc: 'CT CHEST WO CONTRAST', series: [['AX', 100], ['COR', 50]] },   // listed with no date
      { uid: '1.2.3.4', date: '', dicomDate: '', dicomTime: '', mod: 'CR', desc: 'XR CHEST 2 VIEWS', series: [['PA', 1], ['LAT', 1]] },                     // no date anywhere
    ];
    window.__sent = [];
    try { const bc = new BroadcastChannel('onepacs-helper-compare'); bc.onmessage = (e) => { if (e.data && /^impression-request$/.test(e.data.type)) window.__sent.push(e.data);
      // stand-in reporting window: it says it holds every study asked about
      if (e.data && e.data.type === 'impression-ping') bc.postMessage({ type: 'impression-pong', id: e.data.id, host: e.data.host, have: (e.data.uids || []).map((uid) => ({ uid })) }); }; } catch (e) {}
  });
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(4000);
  await vp.evaluate(() => { window.__mock.load(2, 1, 0, 'test'); window.__mock.load(3, 2, 0, 'test'); });
  await sleep(10500);   // long enough for the script's 8 s check of what the reporting window holds
  const info = await vp.evaluate(() => window.__T.swPanes().map((p) => { const i = window.__T.impPaneInfo(p); return i && { cur: i.isCurrent, stamp: i.prior.stamp, uid: i.prior.uid, key: i.key }; }));
  R.check('T21 the dateless prior gets its date from the viewer\u2019s study record', info[2] && !info[2].cur && info[2].stamp && info[2].stamp.mo === 10 && info[2].stamp.d === 16 && info[2].uid === '1.2.3.3', info[2]);
  R.check('T21 a prior with no date anywhere keeps its study UID', info[3] && !info[3].cur && !info[3].stamp && info[3].uid === '1.2.3.4', info[3]);
  R.check('T21 the two priors have different cache keys', info[2] && info[3] && info[2].key !== info[3].key, [info[2] && info[2].key, info[3] && info[3].key]);
  const n = await vp.evaluate(() => document.querySelectorAll('[data-imp-btn]').length);
  R.check('T21 both prior panes show the Impression button', n === 2, n);
  const toasts = () => vp.evaluate(() => [...document.querySelectorAll('[data-pan-revert-ui]')].map((e) => e.textContent || '').filter((t) => t.length < 300).join(' | '));
  const btns = await vp.$$('[data-imp-btn]');
  let t = '';
  for (const b of btns) { await b.click(); await sleep(2600); t += ' ' + await toasts(); if (b !== btns[btns.length - 1]) { await vp.keyboard.press('Escape'); await sleep(300); } }
  R.check('T21 no "no study date" message', !/no study date/i.test(t), t);
  R.check('T21 the box opened', !!(await vp.$('[data-imp-box]')));
  const sent = await vp.evaluate(() => window.__sent.map((m) => m.prior && m.prior.uid));
  R.check('T21 the requests carry each prior\u2019s study UID', sent.includes('1.2.3.3') && sent.includes('1.2.3.4'), sent);
  R.check('T21 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
