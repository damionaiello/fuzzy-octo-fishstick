// v3.95.0: in the series window's study list, hovering a prior's modality box shows its impression.
// The box is outlined when a report is available and dimmed when OnePacs says there is none.
// The ring's Impression chip is off by default and comes back with a setting.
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
    window.__sent = [];
    // Stand-in reporting window: holds both priors; the CT has a report, the chest film has none.
    try {
      const bc = new BroadcastChannel('onepacs-helper-compare');
      bc.onmessage = (e) => {
        const d = e.data || {};
        if (d.type === 'impression-ping') bc.postMessage({ type: 'impression-pong', id: d.id, have: (d.uids || []).map((uid) => ({ uid, reported: uid !== '1.2.3.4' })) });
        if (d.type === 'impression-request') {
          window.__sent.push(d.prior && d.prior.uid);
          bc.postMessage({ type: 'impression-reply', id: d.id, ok: true, impression: 'No acute cardiopulmonary process.', section: 'IMPRESSION', signer: 'Test Reader MD', signedAt: 'Nov 2, 2026, 3:10 PM', status: 'Final' });
        }
      };
    } catch (e) {}
  });
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  await vp.evaluate(() => { window.__T.cfg.impressionPrefetch = false; window.__T.cfg.impressionSr = false; });
  const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
  pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
  await pop.setViewportSize({ width: 1100, height: 800 });
  await sleep(11000);   // the script asks the reporting window what it holds every 8 s
  const rows = () => pop.evaluate(() => [...document.querySelectorAll('.study[data-key]')].map((n) => { const m = n.querySelector('.mod'); return { cur: n.classList.contains('cur'), rpt: n.dataset.rpt || '', ring: !!m.style.boxShadow, dim: m.style.opacity }; }));
  let r = await rows();
  console.log('T22a the marks on the list');
  R.check('T22a three studies are listed, the first is the current one', r.length === 3 && r[0].cur, r);
  R.check('T22a the current study has no mark', r[0].rpt === '' && !r[0].ring && !r[0].dim, r[0]);
  R.check('T22a the prior with a report has the outline', r[1].rpt === 'ok' && r[1].ring && !r[1].dim, r[1]);
  R.check('T22a the prior with no report is dimmed, with no outline', r[2].rpt === 'none' && !r[2].ring && r[2].dim === '0.4', r[2]);
  R.check('T22a nothing was fetched before a hover', (await vp.evaluate(() => window.__sent.length)) === 0);

  console.log('T22b hovering the modality box shows the impression');
  const mods = await pop.$$('.study[data-key] .mod');
  await mods[1].hover(); await sleep(1200);
  let box = await pop.evaluate(() => { const b = document.querySelector('[data-imp-box]'); if (!b) return null; const r = b.getBoundingClientRect(), m = document.querySelectorAll('.study[data-key] .mod')[1].getBoundingClientRect(); return { text: b.textContent, right: r.left >= m.right, inView: r.right <= innerWidth && r.bottom <= innerHeight && r.top >= 0 }; });
  R.check('T22b the box opened beside the modality box, inside the window', box && box.right && box.inView, box);
  R.check('T22b it shows the impression and who signed it', box && /No acute cardiopulmonary process/.test(box.text) && /Test Reader MD/.test(box.text) && /FINAL/.test(box.text), box && box.text);
  R.check('T22b the request carried that prior\u2019s study UID', JSON.stringify(await vp.evaluate(() => window.__sent)) === '["1.2.3.3"]', await vp.evaluate(() => window.__sent));
  R.check('T22b hovering did not tick the study', !(await pop.evaluate(() => document.querySelectorAll('.study[data-key]')[1].classList.contains('on'))));
  await pop.mouse.move(700, 700); await sleep(700);
  R.check('T22b the box goes away after the pointer leaves', !(await pop.$('[data-imp-box]')));
  await mods[1].hover(); await sleep(500);
  R.check('T22b a second hover uses the saved answer (no new request)', (await vp.evaluate(() => window.__sent.length)) === 1 && !!(await pop.$('[data-imp-box]')));
  await pop.mouse.move(700, 700); await sleep(700);

  await mods[1].hover(); await sleep(500);
  await mods[1].click(); await sleep(900);
  R.check('T22b a click on the box (ticking the study) closes the pop-up and it stays closed', !(await pop.$('[data-imp-box]')) && (await pop.evaluate(() => document.querySelectorAll('.study[data-key]')[1].classList.contains('on'))));
  await pop.mouse.move(700, 700); await sleep(300);
  await mods[1].hover(); await sleep(500);
  R.check('T22b hovering again brings it back', !!(await pop.$('[data-imp-box]')));
  await mods[1].click(); await pop.mouse.move(700, 700); await sleep(400);

  console.log('T22c a prior with no report says so at once; the current study shows nothing');
  await mods[2].hover(); await sleep(600);
  box = await pop.evaluate(() => { const b = document.querySelector('[data-imp-box]'); return b ? b.textContent : null; });
  R.check('T22c the no-report prior explains itself without a request', box && /No report/i.test(box) && (await vp.evaluate(() => window.__sent.length)) === 1, box);
  await pop.mouse.move(700, 700); await sleep(700);
  await mods[0].hover(); await sleep(700);
  R.check('T22c hovering the current study opens nothing', !(await pop.$('[data-imp-box]')));
  await pop.mouse.move(700, 700);

  console.log('T22d the setting turns the list hover off');
  await vp.evaluate(() => { window.__T.cfg.impressionList = false; }); await sleep(6000);
  r = await rows();
  R.check('T22d the marks are gone', r.every((x) => !x.ring && !x.dim), r);
  await mods[1].hover(); await sleep(700);
  R.check('T22d hovering opens nothing', !(await pop.$('[data-imp-box]')));
  await vp.evaluate(() => { window.__T.cfg.impressionList = true; });

  console.log('T22e the ring\u2019s Impression chip is off by default and comes back with the setting');
  await vp.bringToFront();
  await vp.evaluate(() => { window.__mock.load(2, 1, 0, 'test'); }); await sleep(2500);
  const pr = await vp.evaluate(() => { const r = document.querySelectorAll('.imageViewerViewport')[2].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await vp.mouse.click(pr.x, pr.y, { button: 'right' }); await sleep(500);
  R.check('T22e the ring opened without the Impression chip', (await vp.evaluate(() => !!document.querySelector('[data-ring-tool]'))) && !(await vp.$('[data-ring-impression]')));
  await vp.keyboard.press('Escape'); await vp.mouse.click(5, 5); await sleep(300);
  await vp.evaluate(() => { window.__T.cfg.impressionRing = true; });
  await vp.mouse.click(pr.x, pr.y, { button: 'right' }); await sleep(500);
  R.check('T22e with the setting on the chip is back', !!(await vp.$('[data-ring-impression]')));
  R.check('T22 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
