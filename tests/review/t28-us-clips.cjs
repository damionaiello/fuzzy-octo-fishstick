// T28 (v4.6.0): Page Up/Down on ultrasound. The radiologist (Dec 20, US breast limited right): "it seems
// to think every series is the same, won't page up/down through the series". An ultrasound's cine clips
// are one multi-frame instance each; OnePacs (OHIF v1) gives each its own thumbnail (display set), but
// they all share ONE series UID. The script matched panes to thumbnails by any shared id, so every clip
// looked like the first one and Page Down kept loading the second. Now an id several thumbnails share
// is not used to tell them apart (the display set, or the picture's own instance, is).
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const base = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const US = [['US BREAST ULTRASOUND LIMITED RIGHT', 244], ['US BREAST ULTRASOUND LIMITED RIGHT', 219], ['US BREAST ULTRASOUND LIMITED RIGHT', 59], ['US BREAST ULTRASOUND LIMITED RIGHT', 17], ['Series', 2]];
const STUDIES = [
  { uid: '1.2.8.1', date: 'Dec 19, 2026 10:05:00 CST', dicomDate: '20261219', dicomTime: '100500', mod: 'US', desc: 'US BREAST ULTRASOUND LIMITED RIGHT', series: US, seriesNo: [7, 7, 7, 7, 8], multiframe: true },
  { uid: '1.2.8.2', date: 'Jun 02, 2026 09:00:00 CST', dicomDate: '20260602', dicomTime: '090000', mod: 'US', desc: 'US BREAST ULTRASOUND LIMITED RIGHT', series: US.slice(0, 3), seriesNo: [5, 5, 5], multiframe: true },
];

async function run(browser, paneIdx, panes, noOhif) {
  const prelude = (noOhif ? 'window.__MOCK_OHIF = false; ' : '') + 'window.__MOCK_STUDIES = ' + JSON.stringify(STUDIES) + '; window.__MOCK_PANES = ' + JSON.stringify(panes) + ';\n' + base;
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const vp = await ctx.newPage();
  const errs = []; vp.on('pageerror', (e) => errs.push(e.message));
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  // The script's own hanging may have filled pane 2 with the current study: put the prior there.
  if (!noOhif) for (const [i, [si, ki]] of panes.entries()) await vp.evaluate(([i, uid]) => { const lm = window.OHIF.viewerbase.layoutManager; if (lm.viewportData[i].displaySetInstanceUid !== uid) lm.rerenderViewportWithNewDisplaySet(i, { displaySetInstanceUid: uid }); }, [i, STUDIES[si].uid + '.' + ki + '.ds']);
  await sleep(500);
  const box = await vp.evaluate((i) => { const r = document.querySelectorAll('.imageViewerViewport')[i].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, paneIdx);
  await vp.mouse.click(box.x, box.y); await sleep(200);
  // Which display set (clip) the pane holds, and whether its pictures are that clip's.
  const at = () => vp.evaluate((i) => { const p = /:(\d+):\d+$/.exec(window.__mock.imageId(i)); const lm = window.OHIF.viewerbase && window.OHIF.viewerbase.layoutManager; const k = lm ? +/\.(\d+)\.ds$/.exec(lm.viewportData[i].displaySetInstanceUid)[1] : +p[1]; return { k, img: +p[1] }; }, paneIdx);
  const seen = [await at()];
  for (let n = 0; n < 4; n++) { await vp.keyboard.press('PageDown'); await sleep(900); seen.push(await at()); }
  for (let n = 0; n < 4; n++) { await vp.keyboard.press('PageUp'); await sleep(900); seen.push(await at()); }
  const diag = JSON.parse(await vp.evaluate(() => window.__panRevertSeriesDiag()));
  await ctx.close();
  return { seen, diag, errs };
}

(async () => {
  const R = results();
  const browser = await launch();
  const show = (r) => r.seen.map((s) => 'clip ' + (s.k + 1) + (s.img === s.k ? '' : ' (pictures of ' + (s.img + 1) + ')')).join(' > ');
  // a) the current study: 4 clips + the worksheet, all clips sharing one series UID
  let r = await run(browser, 0, [[0, 0], [1, 0]]);
  const down = r.seen.slice(0, 5).map((s) => s.k), up = r.seen.slice(4).map((s) => s.k);
  R.check('T28a current US: Page Down visits every clip and the worksheet once (no repeats)', new Set(down).size === 5, show(r));
  R.check('T28b Page Up walks back the same way to the first clip', JSON.stringify(up) === JSON.stringify(down.slice().reverse()), show(r));
  R.check('T28c the pane always shows the pictures of the clip it names', r.seen.every((s) => s.img === s.k), show(r));
  R.check('T28d the clips\u2019 shared series UID is not used to tell them apart', r.diag.studies[0].series.slice(0, 4).every((t) => !/(^|,)1\.2\.8\.1\.7(,|$)/.test(t.split(' = ')[1])), r.diag.studies[0].series);
  R.check('T28e no page errors', r.errs.length === 0, r.errs);
  // b) a prior US in pane 2 steps through its own clips too
  r = await run(browser, 1, [[0, 0], [1, 0]]);
  const pd = r.seen.slice(0, 3).map((s) => s.k);
  R.check('T28f prior US: Page Down visits clips 1 > 2 > 3, then Page Up returns', JSON.stringify(pd) === '[0,1,2]' && r.seen[r.seen.length - 1].k === 0 && r.seen.every((s) => s.img === s.k), show(r));
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
