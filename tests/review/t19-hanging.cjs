// v3.92.0: hanging protocol manager (⚙ > Hanging protocols) and "Set CT default" in the pop-out's
// Layout picker. Rules: modalities and/or study words, layout, a pick per pane; first fit wins.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const SHOTS = process.env.SHOTS || '';

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const vp = await ctx.newPage();
  await vp.setViewportSize({ width: 1500, height: 950 });
  const errs = [];
  vp.on('pageerror', (e) => errs.push(e.message));
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  const T = (fn, arg) => vp.evaluate(fn, arg);

  console.log('T19a rules built from the old layout settings until edited');
  {
    const r = await T(() => ({ saved: window.__T.cfg.hpRules, rules: window.__T.hpRules() }));
    R.check('T19a nothing saved until a rule is edited', r.saved == null, r.saved);
    R.check('T19a CT/MR/PT/NM rule at 2x2, then Everything else at 1x2', r.rules.length === 2 && r.rules[0].lay === '2x2' && r.rules[0].mods.join() === 'CT,MR,PT,NM' && r.rules[1].fb && r.rules[1].lay === '1x2', r.rules);
    const r2 = await T(() => { const c = window.__T.cfg; const old = c.openLayoutCtMr; c.openLayoutCtMr = '3x3'; const v = window.__T.hpRules()[0].lay; c.openLayoutCtMr = old; return v; });
    R.check('T19a an old CT/MR layout choice carries over', r2 === '3x3', r2);
  }

  console.log('T19b which rule fits');
  {
    const r = await T(() => {
      const T_ = window.__T;
      const rules = [{ name: 'CT chest', mods: ['CT'], words: 'chest, thorax', lay: '2x4' }, { name: 'MR brain', mods: ['MR'], words: 'brain', lay: '2x2' }, { name: 'CT and MR', mods: ['CT', 'MR'], lay: '2x4' }, { name: 'Words only', words: 'knee', lay: '1x1' }, { name: 'else', lay: '1x2' }].map((x, i, a) => T_.hpNormRule(x, i === a.length - 1));
      const m = (mods, text) => T_.hpMatch(new Set(mods), text, rules).name;
      return { chest: m(['CT'], 'ct chest w contrast'), abd: m(['CT'], 'ct abd pelvis'), mrSpine: m(['MR'], 'mr l spine'), mrBrain: m(['MR'], 'MR BRAIN WO'.toLowerCase()), knee: m(['CR'], 'xr knee 3 views'), cr: m(['CR'], 'xr chest'), sr: m(['SR', 'CT'], 'ct chest') };
    });
    R.check('T19b CT chest words win for a CT chest', r.chest === 'CT chest', r);
    R.check('T19b other CT goes to the CT and MR rule', r.abd === 'CT and MR' && r.mrSpine === 'CT and MR', r);
    R.check('T19b MR brain words win for an MR brain', r.mrBrain === 'MR brain', r);
    R.check('T19b a words-only rule fits any modality', r.knee === 'Words only', r);
    R.check('T19b nothing fits -> the last rule', r.cr === 'else', r);
    R.check('T19b a study with SR + CT still fits by CT', r.sr === 'CT chest', r);
  }

  console.log('T19c which series goes in each pane');
  {
    const r = await T(() => {
      const T_ = window.__T;
      const list = ['AX SOFT', 'AX LUNG', 'COR', 'SAG', 'SCOUT'];
      const g = { 'AX SOFT': 'AX', 'AX LUNG': 'LUNG', COR: 'COR', SAG: 'SAG', SCOUT: 'SCOUT' };
      const run = (panes, fill, n) => T_.hpAssign(T_.hpNormRule({ lay: '2x2', panes, fill }, false), list, n, (d) => g[d], (d) => d);
      return {
        picks: run(['SAG', 'COR', 'LUNG', 'AX'], true, 4),
        auto: run(['SAG'], true, 4),
        missFill: run(['MISC', 'SAG'], true, 2),
        missEmpty: run(['MISC', 'SAG'], false, 2),
        empty: run(['AX', 'empty', 'auto'], true, 3),
        name: run(['name:lung, flair', 'auto'], true, 2),
        tooFew: run([], true, 7),
      };
    });
    R.check('T19c each picked group goes in its pane', JSON.stringify(r.picks) === JSON.stringify(['SAG', 'COR', 'AX LUNG', 'AX SOFT']), r.picks);
    R.check('T19c "next series in order" skips series already placed', JSON.stringify(r.auto) === JSON.stringify(['SAG', 'AX SOFT', 'AX LUNG', 'COR']), r.auto);
    R.check('T19c a missing pick takes the next unused series when fill is on', JSON.stringify(r.missFill) === JSON.stringify(['AX SOFT', 'SAG']), r.missFill);
    R.check('T19c a missing pick leaves the pane empty when fill is off', r.missEmpty[0] === null && r.missEmpty[1] === 'SAG', r.missEmpty);
    R.check('T19c "Leave empty" stays empty', r.empty[0] === 'AX SOFT' && r.empty[1] === null && r.empty[2] === 'AX LUNG', r.empty);
    R.check('T19c "Series name has" matches any of its words', r.name[0] === 'AX LUNG' && r.name[1] === 'AX SOFT', r.name);
    R.check('T19c more panes than series: the rest are left for the extra-panes setting', r.tooFew.slice(5).every((x) => x === undefined) && r.tooFew[4] === 'SCOUT', r.tooFew);
  }

  console.log('T19d a study opens by the rule (mock CT chest: AX SOFT, AX LUNG, COR, SAG)');
  {
    await T(() => { window.__T.cfg.hpRules = [{ name: 'CT test', mods: ['CT'], lay: '2x2', panes: ['SAG', 'COR', 'LUNG', 'empty'] }, { name: 'Everything else', lay: '1x2' }]; window.__T.save(); });
    const why = await T(() => window.__panRevertOpenNow());
    const vd = await T(() => window.OHIF.viewerbase.layoutManager.viewportData.map((v) => v.displaySetInstanceUid || null));
    R.check('T19d the CT rule is used', /CT test/.test(why), why);
    R.check('T19d sagittal, coronal, lung in panes 1-3', vd[0] === '1.2.3.2.3.ds' && vd[1] === '1.2.3.2.2.ds' && vd[2] === '1.2.3.2.1.ds', vd);
    R.check('T19d pane 4 emptied (it showed a prior)', vd[3] === null, vd);
    await T(() => { window.__T.cfg.hpRules = [{ name: 'CT auto', mods: ['CT'], lay: '2x2' }, { name: 'Everything else', lay: '1x2' }]; window.__T.save(); });
    await T(() => window.__panRevertOpenNow());
    const vd2 = await T(() => window.OHIF.viewerbase.layoutManager.viewportData.map((v) => v.displaySetInstanceUid || null));
    R.check('T19d all "next series" fills in the series window order', vd2.every((x) => x && x.startsWith('1.2.3.2.')) && new Set(vd2).size === 4, vd2);
  }

  console.log('T19e the ⚙ Hanging protocols page');
  {
    await T(() => { window.__T.cfg.hpRules = null; window.__T.save(); window.__T.togglePanel(); });
    await sleep(400);
    await vp.evaluate(() => { const b = [...document.querySelectorAll('[data-prv-panel] .prv-nv')].find((x) => /Hanging protocols/.test(x.textContent)); b.click(); });
    await sleep(300);
    const rows = await vp.$$eval('[data-prv-panel] .prv-hpr', (x) => x.length);
    R.check('T19e the page lists the two built rules', rows === 2, rows);
    const now = await vp.$eval('[data-prv-panel] .prv-hpnow', (x) => x.textContent);
    R.check('T19e "This study" names the rule it fits', /fits CT, MR, PET and NM/.test(now), now);
    await vp.evaluate(() => [...document.querySelectorAll('[data-prv-panel] .prv-hp .prv-btn')].find((x) => /New rule/.test(x.textContent)).click());
    await sleep(200);
    let saved = await T(() => window.__T.cfg.hpRules);
    R.check('T19e "+ New rule" adds a rule above Everything else and saves', Array.isArray(saved) && saved.length === 3 && saved[2].name === 'Everything else' && saved[1].mods.includes('CT'), saved);
    // pick 2 rows x 4 across for the new (selected) rule
    await vp.evaluate(() => { const g = document.querySelectorAll('[data-prv-panel] .prv-hpgrid i'); g[(2 - 1) * 4 + (4 - 1)].click(); });
    await sleep(200);
    saved = await T(() => window.__T.cfg.hpRules);
    R.check('T19e the grid sets 2 rows x 4 across', saved[1].lay === '2x4', saved[1]);
    const ui = await vp.evaluate(() => ({ panes: document.querySelectorAll('[data-prv-panel] .prv-hppane').length, mon: (document.querySelector('[data-prv-panel] .prv-hpmon') || {}).textContent || '', div: document.querySelectorAll('[data-prv-panel] .prv-hppane.prv-hpdiv').length }));
    R.check('T19e 8 pane boxes with the two-monitor note and divider', ui.panes === 8 && /two monitors/.test(ui.mon) && ui.div === 2, ui);
    await vp.evaluate(() => { const ps = document.querySelectorAll('[data-prv-panel] .prv-hppane select'); const set = (i, v) => { ps[i].value = v; ps[i].dispatchEvent(new Event('change')); }; set(0, 'AX'); });
    await sleep(150);
    await vp.evaluate(() => { const ps = document.querySelectorAll('[data-prv-panel] .prv-hppane select'); ps[1].value = 'SAG'; ps[1].dispatchEvent(new Event('change')); });
    await sleep(150);
    await vp.evaluate(() => { const ps = document.querySelectorAll('[data-prv-panel] .prv-hppane select'); ps[4].value = 'name'; ps[4].dispatchEvent(new Event('change')); });
    await sleep(150);
    await vp.evaluate(() => { const i = document.querySelector('[data-prv-panel] .prv-hppane input[type=text]'); i.value = 'COR'; i.dispatchEvent(new Event('change')); });
    await sleep(150);
    saved = await T(() => window.__T.cfg.hpRules);
    R.check('T19e pane picks are saved', saved[1].panes[0] === 'AX' && saved[1].panes[1] === 'SAG' && saved[1].panes[4] === 'name:COR', saved[1].panes);
    await vp.evaluate(() => document.querySelectorAll('[data-prv-panel] .prv-hpr')[1].querySelector('.prv-hpb').click());   // move up
    await sleep(150);
    saved = await T(() => window.__T.cfg.hpRules);
    R.check('T19e ▲ moves the rule up', saved[0].lay === '2x4' && saved.length === 3, saved.map((x) => x.name));
    const ov = await vp.evaluate(() => { const b = document.querySelector('[data-prv-panel] .prv-body'); return b.scrollWidth <= b.clientWidth + 1; });
    R.check('T19e no sideways scrolling in the panel', ov);
    if (SHOTS) {
      await vp.evaluate(() => { const p = document.querySelector('[data-prv-panel]'); p.style.width = '820px'; p.style.height = '900px'; });
      await sleep(200);
      await vp.evaluate(() => { const h = [...document.querySelectorAll('[data-prv-panel] .prv-sec')].find((x) => /Rules/i.test(x.textContent)); if (h) h.scrollIntoView(); });
      await vp.screenshot({ path: SHOTS + '/hanging-protocols-v3.92.0.png' });
    }
    await vp.evaluate(() => document.querySelector('[data-prv-panel] .prv-hp').parentElement.querySelector('.prv-rs').click());
    await sleep(200);
    saved = await T(() => window.__T.cfg.hpRules);
    R.check('T19e ↺ goes back to the built rules', saved == null, saved);
    await T(() => window.__T.togglePanel());
  }

  console.log('T19f "Set CT default" from the Layout picker');
  {
    const r = await T(() => {
      const T_ = window.__T;
      T_.cfg.hpRules = [{ name: 'CT chest', mods: ['CT'], words: 'chest', lay: '2x2', panes: ['AX'] }, { name: 'CT, MR, PET and NM', mods: ['CT', 'MR', 'PT', 'NM'], lay: '2x2', panes: ['SAG'] }, { name: 'Everything else', lay: '1x2' }]; T_.save();
      const msg = T_.hpSetDefault('CT', '2x4');
      const a = T_.hpRules();
      T_.hpSetDefault('CT', '3x3');
      const b = T_.hpRules();
      return { msg, a: a.map((x) => x.name + ':' + x.lay), aPanes: a[1].panes, b: b.map((x) => x.name + ':' + x.lay), mr: T_.hpMatch(new Set(['MR']), '', b).lay, ctAbd: T_.hpMatch(new Set(['CT']), 'ct abd', b).lay, ctChest: T_.hpMatch(new Set(['CT']), 'ct chest', b).name };
    });
    R.check('T19f a CT rule is made below word rules, above the CT/MR rule', JSON.stringify(r.a) === JSON.stringify(['CT chest:2x2', 'CT:2x4', 'CT, MR, PET and NM:2x2', 'Everything else:1x2']), r.a);
    R.check('T19f it starts with that rule\'s pane picks', r.aPanes[0] === 'SAG', r.aPanes);
    R.check('T19f setting it again updates the same rule', JSON.stringify(r.b) === JSON.stringify(['CT chest:2x2', 'CT:3x3', 'CT, MR, PET and NM:2x2', 'Everything else:1x2']), r.b);
    R.check('T19f MR is not changed', r.mr === '2x2', r);
    R.check('T19f CT abdomen now opens 3x3; CT chest rule still wins for chest', r.ctAbd === '3x3' && r.ctChest === 'CT chest', r);
    R.check('T19f message names the modality and layout', r.msg === 'CT opens in 2 \u00d7 4', r.msg);
    await T(() => { window.__T.cfg.hpRules = null; window.__T.save(); });

    const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
    pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
    await pop.setViewportSize({ width: 1000, height: 800 });
    await sleep(2500);
    await pop.click('#lbtn'); await sleep(300);
    const d0 = await pop.$eval('#lp .lpd', (x) => ({ t: x.textContent, same: x.classList.contains('same') }));
    R.check('T19f picker shows the current layout as the CT default', d0.same && /CT default/.test(d0.t), d0);
    await pop.hover('#lp .lpg div[data-r="2"][data-c="4"]'); await sleep(100);
    await pop.mouse.move(5, 5); await sleep(100);   // mouse leaves: the pick stays highlighted
    const d1 = await pop.evaluate(() => ({ t: document.querySelector('#lp .lpd').textContent, on: document.querySelectorAll('#lp .lpg div.on').length, s: document.querySelector('#lp .lps').textContent }));
    R.check('T19f after hovering 2x4 and leaving: 8 cells stay lit, button offers "Set CT default"', d1.on === 8 && d1.t === 'Set CT default' && /2 × 4/.test(d1.s), d1);
    if (SHOTS) { await pop.hover('#lp .lpd'); await sleep(150); await pop.screenshot({ path: SHOTS + '/set-ct-default-v3.92.0.png', clip: await pop.evaluate(() => { const r = document.getElementById('lp').getBoundingClientRect(); return { x: Math.max(0, r.left - 40), y: Math.max(0, r.top - 50), width: r.width + 80, height: r.height + 70 }; }) }); }
    await pop.click('#lp .lpd'); await sleep(200);
    const after = await T(() => ({ rules: window.__T.hpRules().map((x) => x.name + ':' + x.lay), layNow: window.OHIF.viewerbase.layoutManager.layoutProps }));
    R.check('T19f the click saves a CT rule at 2x4', after.rules[0] === 'CT:2x4', after.rules);
    const d2 = await pop.$eval('#lp .lpd', (x) => ({ t: x.textContent, same: x.classList.contains('same') }));
    R.check('T19f the button then shows ✓ CT default, and the open study keeps its layout', d2.same && /✓ CT default/.test(d2.t) && after.layNow.columns === 2, { d2, lay: after.layNow });
    await T(() => { window.__T.cfg.hpRules = null; window.__T.save(); });

    console.log('T19g the 4x2 quick button under 2x2 in the pop-out');
    await pop.mouse.click(5, 5); await sleep(200);
    const q = await pop.evaluate(() => { const bs = [...document.querySelectorAll('#qlay button')]; return bs.map((b) => b.textContent.trim()); });
    R.check('T19g buttons read 1×2, 2×2, 4×2, Split in that order', q.length === 4 && /^1×2/.test(q[0]) && /^2×2/.test(q[1]) && /^4×2/.test(q[2]) && /^Split/.test(q[3]), q);
    await pop.click('#qlay button[data-g="8"]'); await sleep(1500);
    const lay = await T(() => window.OHIF.viewerbase.layoutManager.layoutProps);
    R.check('T19g it asks OnePacs for 2 rows x 4 across', lay.rows === 2 && lay.columns === 4, lay);
    if (SHOTS) await pop.screenshot({ path: SHOTS + '/quick-4x2-v3.92.0.png', clip: { x: 0, y: 0, width: 1000, height: 330 } });
  }
  console.log('T19h the Layout picker names the open study\'s modality, and has no Split row');
  {
    const pre = "window.__MOCK_STUDIES = [{ uid: '1.2.9.1', date: 'Dec 17, 2026 10:00:00 CST', dicomDate: '20261217', dicomTime: '100000', mod: 'US', desc: 'US ABDOMEN COMPLETE', series: [['LIVER', 30], ['KIDNEY', 20]] }, { uid: '1.2.9.2', date: 'Nov 01, 2026 10:00:00 CST', dicomDate: '20261101', dicomTime: '100000', mod: 'US', desc: 'US ABDOMEN LIMITED', series: [['LIVER', 10], ['GB', 10]] }];\n";
    const c2 = await newContext(browser, { script, viewerPrelude: pre + prelude });
    const v2 = await c2.ctx.newPage(); v2.on('pageerror', (e) => errs.push('US: ' + e.message));
    await v2.goto(HOST + '/viewer/view/123456789'); await sleep(3500);
    const [p2] = await Promise.all([c2.ctx.waitForEvent('page'), v2.evaluate(() => window.__T.swOpen())]);
    await p2.setViewportSize({ width: 1000, height: 800 }); await sleep(2500);
    await p2.click('#lbtn'); await sleep(300);
    await p2.hover('#lp .lpg div[data-r="1"][data-c="3"]'); await sleep(100);
    const t = await p2.evaluate(() => ({ btn: document.querySelector('#lp .lpd').textContent, split: !!document.querySelector('#lp .lpc'), txt: document.getElementById('lp').textContent }));
    R.check('T19h an ultrasound shows "Set US default"', t.btn === 'Set US default', t.btn);
    R.check('T19h no "Stacked left · split right" row in the picker', !t.split && !/Stacked left/.test(t.txt), t.txt);
    await p2.click('#lp .lpd'); await sleep(200);
    const rules = await v2.evaluate(() => window.__T.hpRules().map((x) => x.name + ':' + x.mods.join('/') + ':' + x.lay));
    R.check('T19h it saves a US rule at 1x3, above Everything else', rules[1] === 'US:US:1x3' && rules.length === 3, rules);
    if (SHOTS) await p2.screenshot({ path: SHOTS + '/set-us-default-v3.92.0.png', clip: await p2.evaluate(() => { const r = document.getElementById('lp').getBoundingClientRect(); return { x: Math.max(0, r.left - 40), y: Math.max(0, r.top - 50), width: r.width + 80, height: r.height + 70 }; }) });
    await c2.ctx.close();
  }
  R.check('T19 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
