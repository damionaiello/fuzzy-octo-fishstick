// v4.9.0: the "📋 History" chip in the toolbar row opens a readable box with the current study's
// history from the order (read from the reporting window) and from the images (DICOM tags and
// OnePacs's blue top-left text). The series window shows the same box on the current study's
// modality box. Order text from the page is used only when the open report is for that study.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const rp = await ctx.newPage();
  const errs = [];
  rp.on('pageerror', (e) => errs.push('report: ' + e.message));
  await rp.goto(HOST + '/web/main/#report/777');
  const setReport = (curUid) => rp.evaluate((curUid) => {
    const rows = [
      { id: 'a', cur: curUid === '1.2.3.2', stamp: '12/17 09:15 CST', text: 'CT CHEST W CONTRAST', uid: '1.2.3.2', reasonForStudy: 'Cough and fever for 2 weeks', studyDescription: 'CT CHEST W CONTRAST' },
      { id: 'b', cur: false, stamp: '11/02 14:30 CST', text: 'CT CHEST WO CONTRAST', uid: '1.2.3.3', reasonForStudy: 'Old prior reason' },
    ];
    if (curUid !== '1.2.3.2') rows.unshift({ id: 'z', cur: true, stamp: '12/18 10:00 CST', text: 'MR BRAIN', uid: curUid });
    window.setRows(777, rows);
    const recOf = (r) => ({ data: r, getData: () => r, get: (k) => ({ studyInstanceUID: r.uid, studyLinkStatus: false, studyDescription: r.text })[k] });
    const grid = { getStore: () => ({ getRange: () => rows.map(recOf) }), getView: () => ({ findItemByChild: (el) => el && el.closest ? el.closest('tr') : null, getRecord: (tr) => { const r = rows.find((x) => tr && x.id === tr.dataset.id); return r ? recOf(r) : null; } }) };
    window.Ext = { ComponentQuery: { query: (x) => (x === 'priorsgrid' ? [grid] : []) } };
    let d = document.getElementById('ordpanel');
    if (!d) { d = document.createElement('div'); d.id = 'ordpanel'; d.innerHTML = '<div><span>Clinical History:</span> <span>Rule out pneumonia</span></div><p>History of smoking is noted in a sentence.</p>'; document.body.appendChild(d); }
  }, curUid);
  await setReport('1.2.3.2');
  const vp = await ctx.newPage();
  vp.on('pageerror', (e) => errs.push(e.message));
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  // DICOM history in the current study's images, and OnePacs's blue top-left line on pane 1.
  await vp.evaluate(() => {
    for (const en of window.cornerstone.getEnabledElements()) {
      const d = en.image.data, orig = d.string;
      if (orig('x0020000d') === '1.2.3.2') d.string = (t) => (t === 'x001021b0' ? 'Shortness of breath' : t === 'x00321030' ? 'Cough and fever for 2 weeks' : orig(t));
    }
    const ov = document.querySelector('.imageViewerViewportOverlay');
    const tl = document.createElement('div'); tl.className = 'topleft dicomTag'; tl.innerHTML = '<div style="color:#fff">DOE^JOHN</div><div style="color:#4fb4ff">Hx: Shortness of breath</div>';
    ov.appendChild(tl);
  });
  await vp.evaluate(() => { window.__T.cfg.historyChip = true; window.__T.cfg.historyPaneBtn = false; });   // v4.10.0: the chip is off by default now; this suite tests the chip alone
  await sleep(3500);   // the chip asks the reporting window once the current study is known

  console.log('T32a the chip sits in the toolbar row');
  const chip = await vp.evaluate(() => { const c = document.querySelector('[data-hist-chip]'); if (!c) return null; const r = c.getBoundingClientRect(), v = document.querySelector('.imageViewerViewport').getBoundingClientRect(); return { text: c.textContent, shown: c.style.display !== 'none', top: r.top, bottom: r.bottom, aboveImages: r.bottom <= v.top + 1, x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  R.check('T32a the History chip shows', chip && chip.shown && /History/.test(chip.text), chip);
  R.check('T32a it is in the toolbar row, above the images (never on them)', chip && chip.aboveImages, chip);
  R.check('T32a it says there is history (no "none")', chip && !/none/.test(chip.text), chip && chip.text);
  const blue = await vp.evaluate(() => { const x = [...document.querySelectorAll('.topleft div')].find((d) => /Hx:/.test(d.textContent)); return x && { cls: x.className, vis: getComputedStyle(x).visibility }; });
  R.check('T32a OnePacs\u2019s small blue history line is hidden (the box replaces it)', blue && blue.vis === 'hidden', blue);
  const name = await vp.evaluate(() => { const x = [...document.querySelectorAll('.topleft div')].find((d) => /DOE/.test(d.textContent)); return x && getComputedStyle(x).visibility; });
  R.check('T32a the white patient-name line is left alone', name === 'visible', name);

  console.log('T32b hovering opens the box with the order and the images\u2019 history');
  await vp.mouse.move(chip.x, chip.y); await sleep(1700);
  const box = () => vp.evaluate(() => { const b = document.querySelector('[data-hist-box]'); if (!b) return null; const it = [...b.querySelectorAll('[data-hist-item]')].map((x) => x.dataset.histItem + ': ' + x.textContent); return { text: b.textContent, items: it, font: parseFloat(getComputedStyle(b).fontSize) }; });
  let b = await box();
  R.check('T32b the box opened', !!b, b);
  R.check('T32b no section or field names; the green-dot items hold the record\u2019s reason and the page\u2019s Clinical History', b && !/from the order|reason for study|clinical history|from the images|additional patient/i.test(b.text) && b.items.some((x) => /^order[^:]*: .*Cough and fever/.test(x)) && b.items.some((x) => /^order[^:]*: .*Rule out pneumonia/.test(x)), b && b.items);
  R.check('T32b a sentence starting with "History of" is not taken as a label', b && !/smoking/.test(b.text), b && b.text);
  R.check('T32b the blue-dot items show the DICOM history once (tag and blue line merged)', b && b.items.filter((x) => /Shortness of breath/.test(x)).length === 1, b && b.items);
  R.check('T32b the same text in the order and the images is one line with both colors', b && b.items.filter((x) => /Cough and fever/.test(x)).join() === 'order+dicom: Cough and fever for 2 weeks', b && b.items);
  R.check('T32b the prior\u2019s reason is not shown', b && !/Old prior reason/.test(b.text));
  R.check('T32b the text is larger than OnePacs\u2019s overlay (15 px)', b && b.font >= 15, b && b.font);
  await vp.mouse.move(800, 600); await sleep(800);
  R.check('T32b leaving closes it', !(await box()));

  console.log('T32c click keeps it open; Esc closes');
  await vp.mouse.click(chip.x, chip.y); await sleep(1600);
  await vp.mouse.move(800, 600); await sleep(800);
  R.check('T32c clicked box stays after the pointer leaves', !!(await box()));
  await vp.keyboard.press('Escape'); await sleep(300);
  R.check('T32c Esc closes it', !(await box()));

  console.log('T32d a report open for another study: its page text is not used');
  await setReport('9.9.9');
  await vp.mouse.click(chip.x, chip.y); await sleep(1700);
  b = await box();
  R.check('T32d the record for the study is still read', b && b.items.some((x) => /^order[^:]*: .*Cough and fever/.test(x)), b && b.items);
  R.check('T32d the other report\u2019s Clinical History text is not shown', b && !/Rule out pneumonia/.test(b.text), b && b.items);
  await vp.keyboard.press('Escape'); await sleep(300);

  console.log('T32h a selected prior pane: the chip shows that prior\u2019s own history');
  {
    await vp.evaluate(() => window.__mock.load(2, 1, 0, 'test')); await sleep(1500);
    const p3 = await vp.evaluate(() => { const r = document.querySelectorAll('.imageViewerViewport')[2].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await vp.mouse.move(p3.x, p3.y); await vp.mouse.down(); await vp.mouse.up(); await sleep(2200);
    const ct = await vp.evaluate(() => document.querySelector('[data-hist-chip]').textContent);
    R.check('T32h the chip says it is showing a prior', /prior/.test(ct), ct);
    await vp.mouse.click(chip.x, chip.y); await sleep(1700);
    const pb = await box();
    R.check('T32h the box shows the prior\u2019s order reason, not the current one\u2019s', pb && /Old prior reason/.test(pb.text) && !/Cough and fever/.test(pb.text) && /PRIOR/.test(pb.text), pb && pb.text);
    await vp.keyboard.press('Escape'); await sleep(300);
    const p1 = await vp.evaluate(() => { const r = document.querySelectorAll('.imageViewerViewport')[0].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await vp.mouse.move(p1.x, p1.y); await vp.mouse.down(); await vp.mouse.up(); await sleep(2200);
    R.check('T32h back on the current pane the chip drops "prior"', !/prior/.test(await vp.evaluate(() => document.querySelector('[data-hist-chip]').textContent)));
  }

  console.log('T32e no reporting window: the images\u2019 history still shows, and the box says why the order is missing');
  await rp.close(); await sleep(300);
  await vp.mouse.click(chip.x, chip.y); await sleep(1700);
  b = await box();
  R.check('T32e the box explains the order is read from the reporting window', b && /Order not read/.test(b.text), b && b.text);
  R.check('T32e the DICOM history still shows', b && b.items.some((x) => /Shortness of breath/.test(x)), b && b.items);
  await vp.keyboard.press('Escape'); await sleep(300);

  console.log('T32f series window: the current study\u2019s modality box shows the history, a prior\u2019s does not');
  const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
  pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
  await pop.setViewportSize({ width: 1100, height: 800 }); await sleep(2500);
  const mods = await pop.$$('.study[data-key] .mod');
  await mods[0].hover(); await sleep(1800);
  let lb = await pop.evaluate(() => { const x = document.querySelector('[data-hist-box]'); return x ? x.textContent : null; });
  R.check('T32f hovering the current study opens the History box', lb && /HISTORY/.test(lb) && /Shortness of breath/.test(lb), lb);
  await pop.mouse.move(900, 700); await sleep(800);
  R.check('T32f it closes after leaving', !(await pop.$('[data-hist-box]')));
  await mods[1].hover(); await sleep(900);
  R.check('T32f a prior\u2019s modality box does not open the History box', !(await pop.$('[data-hist-box]')));
  await pop.mouse.move(900, 700);

  console.log('T32g the setting hides the chip');
  await vp.bringToFront();
  await vp.evaluate(() => { window.__T.cfg.clinicalHistory = false; }); await sleep(2000);
  R.check('T32g chip hidden when off', await vp.evaluate(() => { const c = document.querySelector('[data-hist-chip]'); return !c || c.style.display === 'none'; }));
  R.check('T32g the blue line is shown again when off', await vp.evaluate(() => { const x = [...document.querySelectorAll('.topleft div')].find((d) => /Hx:/.test(d.textContent)); return getComputedStyle(x).visibility === 'visible'; }));
  await vp.evaluate(() => { window.__T.cfg.clinicalHistory = true; });
  const chk = await vp.evaluate(() => window.__T.histCheck());
  R.check('T32g the history check has no patient text', /History check/.test(chk) && !/Shortness|Cough|pneumonia/.test(chk), chk);
  R.check('T32 no page errors', errs.length === 0 && (await vp.evaluate(() => window.__errors.length)) === 0, errs.concat(await vp.evaluate(() => window.__errors)));
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
