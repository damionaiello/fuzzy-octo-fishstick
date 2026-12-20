// T27 (v4.5.0): Page Up/Down on the CURRENT study with Align views on. The radiologist's screen capture
// (Dec 19, CT A/P): the script stepped the pane in series-window order while OnePacs ALSO stepped it in its
// own order, so the pane went AX > page > COR > SAG (the window shows SAG first) and could show one
// series' pictures under another's name. Now OnePacs's own Next/Previous Series is skipped when the
// script steps, its keyup is kept from OnePacs, and a pane moved off right after a step is put back.
// Also: a 2-image CT series with no plane word ("CT ABDOMENPELVIS WITH CONTRAST", a scanned page) is
// paperwork (last), not the axial.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const base = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const SER = [['AX W PED', 136], ['CT ABDOMENPELVIS WITH CONTRAST', 2], ['COR 5X5', 40], ['SAG 5X5', 53], ['SCOUT ABD/PEL PED', 2], ['DOSE REPORT', 1]];
const STUDIES = [{ uid: '1.2.9.1', date: 'Dec 19, 2026 09:15:00 CST', dicomDate: '20261219', dicomTime: '091500', mod: 'CT', desc: 'CT ABDOMENPELVIS WITH CONTRAST', series: SER }];
// OnePacs's own Next/Previous Series, in ITS order (the display sets' order), answering the key
// BEFORE the script does (its listener is older) and loading a moment later, like the real viewer.
const native = (mode) => `
(() => {
  const MODE = ${JSON.stringify(mode)};
  const lm = window.OHIF.viewerbase.layoutManager;
  window.__native = { asked: 0, loads: 0 };
  const step = (dir) => {
    window.__native.asked++;
    const i = window.Session.get('activeViewport') || 0;
    const m = /\\.(\\d+)$/.exec(lm.viewportData[i].seriesInstanceUid); const k = +m[1] + dir;
    if (k < 0 || k >= ${SER.length}) return;
    setTimeout(() => { window.__native.loads++; lm.rerenderViewportWithNewDisplaySet(i, { seriesInstanceUid: '1.2.9.1.' + k }); }, 150);
  };
  window.OHIF.hotkeys = { currentContextName: 'viewer', contexts: { viewer: { name: 'viewer', definitions: { nextDisplaySet: 'PAGEDOWN', previousDisplaySet: 'PAGEUP' } } } };
  window.OHIF.commands = { contexts: { viewer: { nextDisplaySet: { name: 'Next Series', action: () => step(1) }, previousDisplaySet: { name: 'Previous Series', action: () => step(-1) } } },
    run(id) { const d = this.contexts.viewer[id]; return d.action(d.params); } };
  if (MODE === 'none') return;
  window.addEventListener(MODE === 'keyup' ? 'keyup' : 'keydown', (e) => {
    if (e.key !== 'PageDown' && e.key !== 'PageUp') return;
    if (MODE === 'direct') step(e.key === 'PageDown' ? 1 : -1);
    else window.OHIF.commands.run(e.key === 'PageDown' ? 'nextDisplaySet' : 'previousDisplaySet');
  }, true);
})();`;
const prelude = (mode) => 'window.__MOCK_STUDIES = ' + JSON.stringify(STUDIES) + '; window.__MOCK_PANES = [[0, 0], [0, 0]];\n' + base + '\n' + native(mode);

async function run(R, browser, mode, label, cfg) {
  const { ctx } = await newContext(browser, { script, viewerPrelude: (cfg ? `localStorage.setItem('gm:onepacs-pan-revert-config', ${JSON.stringify(JSON.stringify(cfg))});\n` : '') + prelude(mode) });
  const vp = await ctx.newPage();
  const errs = []; vp.on('pageerror', (e) => errs.push(e.message));
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  const box = await vp.evaluate(() => { const r = document.querySelectorAll('.imageViewerViewport')[0].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await vp.mouse.click(box.x, box.y); await sleep(200);
  const at = () => vp.evaluate(() => { const lm = window.OHIF.viewerbase.layoutManager; const k = +/\.(\d+)$/.exec(lm.viewportData[0].seriesInstanceUid)[1]; const p = /:(\d+):\d+$/.exec(window.__mock.imageId(0)); return { vd: window.__mock.studies[0].series[k][0], img: window.__mock.studies[0].series[+p[1]][0] }; });
  const seen = [];
  for (let n = 0; n < 5; n++) { await vp.keyboard.press('PageDown'); await sleep(1100); seen.push(await at()); }
  for (let n = 0; n < 5; n++) { await vp.keyboard.press('PageUp'); await sleep(1100); seen.push(await at()); }
  const diag = JSON.parse(await vp.evaluate(() => window.__panRevertSeriesDiag()));
  const nat = await vp.evaluate(() => window.__native);
  await ctx.close();
  return { seen, diag, nat, errs };
}

(async () => {
  const R = results();
  const browser = await launch();
  const WANT = ['SAG 5X5', 'COR 5X5', 'SCOUT ABD/PEL PED', 'CT ABDOMENPELVIS WITH CONTRAST', 'DOSE REPORT', 'CT ABDOMENPELVIS WITH CONTRAST', 'SCOUT ABD/PEL PED', 'COR 5X5', 'SAG 5X5', 'AX W PED'];
  const ok = (r) => r.seen.every((s, i) => s.vd === WANT[i] && s.img === WANT[i]);
  const show = (r) => r.seen.map((s) => s.vd === s.img ? s.vd : s.vd + ' (pictures: ' + s.img + ')').join(' > ');

  // a) OnePacs steps through its command, answering the key first
  let r = await run(R, browser, 'cmd', 'command');
  R.check('T27a with Align views the pane steps AX > SAG > COR > scout > page > dose report and back, as the series window shows', ok(r), show(r));
  R.check('T27b OnePacs\u2019s own Next/Previous Series was skipped every time (never loaded)', r.nat.loads === 0 && r.diag.nativeStep.skipped >= 10, [r.nat, r.diag.nativeStep]);
  R.check('T27c its command was found and wrapped', r.diag.nativeStep.hooked.includes('viewer.nextDisplaySet') && r.diag.nativeStep.hooked.includes('viewer.previousDisplaySet'), r.diag.nativeStep.hooked);
  R.check('T27d no page errors', r.errs.length === 0, r.errs);
  // b) OnePacs answers the keyup instead
  r = await run(R, browser, 'keyup', 'keyup');
  R.check('T27e OnePacs listening to the keyup does not step the pane too', ok(r) && r.nat.asked === 0 && r.diag.nativeStep.keyupEaten >= 10, [show(r), r.nat, r.diag.nativeStep]);
  // c) OnePacs loads by itself, not through a command the script can find: the pane is put back
  r = await run(R, browser, 'direct', 'direct');
  R.check('T27f OnePacs stepping by itself: the pane is put back on the series-window step every time', ok(r) && r.diag.nativeStep.putBack >= 8, [show(r), r.nat, r.diag.nativeStep]);
  // d) setting off: OnePacs's own order, untouched
  r = await run(R, browser, 'cmd', 'off', { currentSeriesKeys: false });
  R.check('T27g with "Page Up/Down follows the series window" off, OnePacs steps in its own order as before', r.seen[0].vd === 'CT ABDOMENPELVIS WITH CONTRAST' && r.seen[1].vd === 'COR 5X5' && r.nat.loads >= 9 && r.diag.nativeStep.skipped === 0, [show(r), r.nat, r.diag.nativeStep]);
  // e) the script's own steps without OnePacs in the way (no regression)
  r = await run(R, browser, 'none', 'none');
  R.check('T27h with no OnePacs key handler the script alone steps the same way, nothing put back', ok(r) && r.diag.nativeStep.putBack === 0, [show(r), r.diag.nativeStep]);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
