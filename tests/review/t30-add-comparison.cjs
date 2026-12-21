// v4.8.0: "Add as comparison" (v4.11.0: "Add Prior", in the bottom row) in the prior impression box. The button asks the open reporting
// window to switch that prior's comparison toggle ON in Study History, shows when it is already
// on, explains when it can't, never switches a toggle off, and goes away with its setting.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
// Study History of the viewer's current study (Y, CT chest Dec 17) as the reporting window shows it.
const Y = { id: 'Y', stamp: '12/17 09:15 CST', text: 'CT - CT CHEST W CONTRAST', uid: '1.2.3.2', cur: true };
const P = { id: 'P', stamp: '11/02 14:30 CST', text: 'CT - CT CHEST WO CONTRAST', uid: '1.2.3.3', link: 'unlinked' };
const Q = { id: 'Q', stamp: '10/05 11:11 CST', text: 'CR - XR CHEST 2 VIEWS', uid: '1.2.3.4', link: 'unlinked' };

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const errs = [];
  const rp = await ctx.newPage();
  rp.on('pageerror', (e) => errs.push('report: ' + e.message));
  await rp.goto(HOST + '/web/main/#report/2002');
  const setRows = (rows) => rp.evaluate((rows) => { window.useExtRecords(); window.setRows(2002, rows); }, rows);
  await setRows([Object.assign({}, Y), Object.assign({}, P), Object.assign({}, Q, { on: true })]);
  // The automatic toggle is off here, so only the button can tick anything.
  await rp.evaluate(() => { localStorage.setItem('gm:panRevertCfg', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('gm:panRevertCfg') || '{}'), { reportCompare: false }))); });
  const vp = await ctx.newPage();
  vp.on('pageerror', (e) => errs.push(e.message));
  // A second stand-in "window" answers impressions only (the mock report page doesn't serve report text).
  await vp.addInitScript(() => {
    try {
      const bc = new BroadcastChannel('onepacs-helper-compare');
      bc.onmessage = (e) => {
        const d = e.data || {};
        if (d.type === 'impression-ping') bc.postMessage({ type: 'impression-pong', id: d.id, have: (d.uids || []).map((uid) => ({ uid, reported: true })) });
        if (d.type === 'impression-request') bc.postMessage({ type: 'impression-reply', id: d.id, ok: true, impression: 'No acute process.', section: 'IMPRESSION', signer: 'Test Reader MD', signedAt: 'Nov 2, 2026, 3:10 PM', status: 'Final' });
      };
    } catch (e) {}
  });
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  await vp.evaluate(() => { const c = window.__T.cfg; c.impressionPrefetch = false; c.impressionSr = false; c.reportCompare = false; });
  // Also set it where the reporting window reads its settings (the same storage in this mock).
  await vp.evaluate(() => { try { const k = Object.keys(localStorage).find((x) => x.startsWith('gm:') && /reportCompare/.test(localStorage.getItem(x) || '')); const key = k || 'gm:panRevertCfg'; const v = JSON.parse(localStorage.getItem(key) || '{}'); v.reportCompare = false; localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} });
  const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
  pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
  await pop.setViewportSize({ width: 1100, height: 800 });
  await sleep(4000);
  const clicks = () => rp.evaluate(() => window.__clicks.slice());
  const btn = () => pop.evaluate(() => { const b = document.querySelector('[data-imp-box] [data-cmp-btn]'); const n = document.querySelector('[data-imp-box] [data-cmp-note]'); return b ? { state: b.dataset.cmpBtn, text: b.textContent, title: b.title, note: n && n.style.display !== 'none' ? n.textContent : '' } : null; });
  const away = async () => { await pop.mouse.move(700, 760); await sleep(700); };
  let mods = await pop.$$('.study[data-key] .mod');

  console.log('T30a the button in the list hover box switches the prior on');
  await mods[1].hover(); await sleep(1800);
  let b = await btn();
  R.check('T30a the box has an "Add Prior" button', b && b.text === 'Add Prior' && b.state === '', b);
  const geo = await pop.evaluate(() => { const box = document.querySelector('[data-imp-box]'), b = box.querySelector('[data-cmp-btn]'), row = b && b.closest('[data-imp-actions]'); if (!b) return null; const r = b.getBoundingClientRect(), x = box.getBoundingClientRect(), bd = box.querySelector('[data-imp-body]').getBoundingClientRect(); return { inFoot: !!b.closest('[data-imp-foot]') && !!row, center: Math.abs((r.left + r.right) / 2 - (x.left + x.right) / 2), below: r.top >= bd.bottom, w: r.width }; });
  R.check('T30a v4.11.0: the button is in the bottom row, centered, below the text, wide', geo && geo.inFoot && geo.center < 3 && geo.below && geo.w >= 150, geo);
  R.check('T30a opening the box clicked nothing in Study History', (await clicks()).length === 0, await clicks());
  await pop.click('[data-imp-box] [data-cmp-btn]'); await sleep(1600);
  b = await btn();
  let c = await clicks();
  R.check('T30a the prior\u2019s toggle in Study History was switched ON, once', c.length === 1 && c[0].prior === 'P' && c[0].nowOn, c);
  R.check('T30a the button now reads "\u2713 Prior added"', b && b.state === 'on' && /Prior added/.test(b.text), b);
  R.check('T30a the box is still open after the click', !!(await pop.$('[data-imp-box]')));
  await pop.click('[data-imp-box] [data-cmp-btn]'); await sleep(1200);
  R.check('T30a clicking "\u2713 Prior added" again does not switch it off', (await clicks()).length === 1, await clicks());
  await away();

  console.log('T30b a prior already on shows "\u2713 Prior added" as soon as the box opens');
  mods = await pop.$$('.study[data-key] .mod');
  await mods[2].hover(); await sleep(2200);
  b = await btn();
  R.check('T30b the chest film (already on) shows \u2713 Prior added', b && b.state === 'on', b);
  R.check('T30b nothing was clicked', (await clicks()).length === 1, await clicks());
  await away();

  console.log('T30c a prior missing from the report\u2019s Study History is not added, and the box says why');
  await setRows([Object.assign({}, Y), Object.assign({}, Q, { on: true })]);
  await sleep(1300);
  mods = await pop.$$('.study[data-key] .mod');
  await mods[1].hover(); await sleep(1800);
  b = await btn();
  R.check('T30c the button offers to add (state unknown is not shown as on)', b && b.state !== 'on', b);
  if (b) { await pop.click('[data-imp-box] [data-cmp-btn]'); await sleep(3200); }
  b = await btn();
  R.check('T30c not added: the box says the prior is not in Study History', b && b.state === 'no' && /not in the report/i.test(b.note), b);
  R.check('T30c nothing was clicked', (await clicks()).length === 1, await clicks());
  await away();

  console.log('T30d with no reporting window for this case, the box says to open the report');
  await rp.evaluate(() => { location.hash = '#report/3003'; window.setRows(3003, [{ id: 'Z', stamp: '01/01 01:01 CST', text: 'MR - MR BRAIN', uid: '9.9.9', cur: true }]); });
  await sleep(1300);
  await mods[1].hover(); await sleep(1800);
  if (await btn()) { await pop.click('[data-imp-box] [data-cmp-btn]'); await sleep(3200); }
  b = await btn();
  R.check('T30d not added: "No reporting window answered"', b && b.state === 'no' && /reporting window/i.test(b.note), b);
  R.check('T30d nothing was clicked on the other patient\u2019s report', (await clicks()).length === 1, await clicks());
  await away();

  console.log('T30e the setting removes the button');
  await vp.evaluate(() => { window.__T.cfg.impressionCompare = false; });
  await mods[1].hover(); await sleep(1500);
  R.check('T30e the box opens without the button', !!(await pop.$('[data-imp-box]')) && !(await pop.$('[data-imp-box] [data-cmp-btn]')));
  await away();
  await vp.evaluate(() => { window.__T.cfg.impressionCompare = true; });

  console.log('T30f the pane\u2019s impression box has the button too');
  await vp.bringToFront();
  await rp.evaluate(() => { location.hash = '#report/2002'; });
  await setRows([Object.assign({}, Y), Object.assign({}, P, { on: false }), Object.assign({}, Q, { on: true })]);
  await sleep(1300);
  await vp.evaluate(() => { window.__mock.load(2, 1, 0, 'test'); }); await sleep(2500);
  await vp.evaluate(() => { const p = document.querySelectorAll('.imageViewerViewport')[2]; window.__T.impOpen(p); }); await sleep(1800);
  const pb = await vp.evaluate(() => { const b = document.querySelector('[data-imp-box] [data-cmp-btn]'); return b ? { state: b.dataset.cmpBtn, text: b.textContent } : null; });
  R.check('T30f the pane box shows the button', !!pb, pb);
  if (pb && pb.state !== 'on') { await vp.click('[data-imp-box] [data-cmp-btn]'); await sleep(1600); }
  c = await clicks();
  R.check('T30f clicking it switched the prior on', c.length >= 2 && c[c.length - 1].prior === 'P' && c[c.length - 1].nowOn, c);
  R.check('T30 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
