// v4.36.0: the settings menu review (rows S1 to S11 and the five improvements).
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const KEY = 'gm:onepacs-pan-revert-config';
const P = '[data-prv-panel] ';

(async () => {
  const R = results();
  const browser = await launch();
  async function viewer(seed) {
    const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
    if (seed) { const s = await ctx.newPage(); await s.goto(HOST + '/mock/sender.html'); await s.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [KEY, seed]); await s.close(); }
    const vp = await ctx.newPage(); const errs = [];
    vp.on('pageerror', (e) => errs.push(e.message));
    await vp.setViewportSize({ width: 1400, height: 950 });
    await vp.goto(HOST + '/viewer/view/123456789'); await sleep(2500);
    return { ctx, vp, errs };
  }
  const T = (p, fn, arg) => p.evaluate(fn, arg);
  const stored = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);
  const open = async (vp) => { await T(vp, () => { if (!document.querySelector('[data-prv-panel]')) window.__T.togglePanel(); }); await sleep(300); };
  const nav = async (vp, re) => { await T(vp, (re) => [...document.querySelectorAll('[data-prv-panel] .prv-nv')].find((b) => new RegExp(re).test(b.textContent)).click(), re); await sleep(200); };
  const openAll = async (vp) => { await T(vp, () => { const o = document.querySelector('[data-prv-panel] .prv-oa'); if (o && /Open/.test(o.textContent)) o.click(); }); await sleep(150); await T(vp, () => { for (const b of document.querySelectorAll('[data-prv-panel] .prv-mo')) if (/More/.test(b.textContent)) b.click(); }); await sleep(150); };
  const box = async (vp) => T(vp, () => { const r = document.querySelector('[data-prv-panel]').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), l: Math.round(r.left), t: Math.round(r.top) }; });

  console.log('T58a a click right after typing is not lost (S1)');
  {
    const { ctx, vp, errs } = await viewer(); await open(vp); await nav(vp, 'Hanging');
    const nm = await vp.$(P + '.prv-hped input[type=text]'); await nm.click(); await nm.fill('My rule');
    const chip = await vp.evaluateHandle(() => [...document.querySelectorAll('[data-prv-panel] .prv-hped .prv-chip')].find((c) => c.textContent === 'Split'));
    await chip.evaluate((c) => c.scrollIntoView({ block: 'center' })); await sleep(100);
    R.check('T58a the name box still has the keyboard before the click', await T(vp, () => document.activeElement && document.activeElement.type === 'text' && document.activeElement.value === 'My rule'));
    const cb = await chip.boundingBox(); await vp.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2); await sleep(400);
    let s = await stored(vp);
    R.check('T58a the typed rule name is saved', s.hpRules && s.hpRules[0].name === 'My rule', s.hpRules && s.hpRules[0]);
    R.check('T58a the click on Split right after typing the name works', s.hpRules && s.hpRules[0].lay === 'split', s.hpRules && s.hpRules[0].lay);
    R.check('T58a the rule list shows the new name', await T(vp, () => /My rule/.test(document.querySelector('[data-prv-panel] .prv-hpr').textContent)));
    await nav(vp, 'Series window'); await openAll(vp);
    const n = await vp.$(P + 'input[type=number]'); await n.click(); await n.fill('3');
    const tab = await vp.$(P + '.prv-nv:nth-child(2)'); const tb = await tab.boundingBox();
    await vp.mouse.click(tb.x + tb.width / 2, tb.y + tb.height / 2); await sleep(400);
    R.check('T58a the click on a page right after typing a number works', await T(vp, () => /Layout/.test((document.querySelector('[data-prv-panel] .prv-nv.prv-on') || {}).textContent || '')));
    s = await stored(vp);
    R.check('T58a and the typed number is saved', s.swMaxStudies === 3, s.swMaxStudies);
    R.check('T58a the side menu counts the change afterwards', await T(vp, () => [...document.querySelectorAll('[data-prv-panel] .prv-nv')].some((b) => /Series window/.test(b.textContent) && b.querySelector('i'))));
    R.check('T58a no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T58b the menu keeps its size at the screen edge, and remembers its place (S2, SU5)');
  {
    const { ctx, vp, errs } = await viewer(); await open(vp);
    const b0 = await box(vp);
    const hd = await vp.$(P + '.prv-hd b'); const hb = await hd.boundingBox();
    await vp.mouse.move(hb.x + 5, hb.y + 5); await vp.mouse.down(); await vp.mouse.move(hb.x + 500, hb.y + 400, { steps: 6 }); await vp.mouse.up(); await sleep(300);
    const b1 = await box(vp); let s = await stored(vp);
    R.check('T58b dragged to the edge, the menu keeps its width and height', Math.abs(b1.w - b0.w) <= 2 && Math.abs(b1.h - b0.h) <= 2, { b0, b1 });
    R.check('T58b it stays on the screen', b1.l + b1.w <= 1400 && b1.t + b1.h <= 950, b1);
    R.check('T58b no size is saved by a move', (s.panelW === undefined || s.panelW === 440) && !s.panelH, { w: s.panelW, h: s.panelH });
    await vp.mouse.move(hb.x + 5 + (b1.l - b0.l), hb.y + 5 + (b1.t - b0.t)); await vp.mouse.down(); await vp.mouse.move(300, 200, { steps: 6 }); await vp.mouse.up(); await sleep(300);
    const b2 = await box(vp); s = await stored(vp);
    R.check('T58b the place is saved', s.panelPos && Math.abs(s.panelPos.l - b2.l) <= 2 && Math.abs(s.panelPos.t - b2.t) <= 2, { pos: s.panelPos, b2 });
    await vp.reload(); await sleep(2500); await open(vp);
    const b3 = await box(vp);
    R.check('T58b after a reload the menu opens where it was left', Math.abs(b3.l - b2.l) <= 2 && Math.abs(b3.t - b2.t) <= 2, { b2, b3 });
    // a real resize by the corner is still saved
    await vp.mouse.move(b3.l + b3.w - 3, b3.t + b3.h - 3); await vp.mouse.down(); await vp.mouse.move(b3.l + b3.w - 83, b3.t + b3.h - 63, { steps: 5 }); await vp.mouse.up(); await sleep(300);
    const b4 = await box(vp); s = await stored(vp);
    R.check('T58b a drag of the corner still resizes and saves the size', b4.w < b3.w - 40 && Math.abs(s.panelW - b4.w) <= 2, { b3, b4, w: s.panelW });
    R.check('T58b no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T58c a plain-letter menu key is left alone in text boxes (S3)');
  {
    const { ctx, vp } = await viewer({ panelHotkey: { key: 'g', ctrlKey: false, altKey: false, shiftKey: false } }); await open(vp);
    const q = await vp.$(P + '.prv-q'); await q.click(); await vp.keyboard.type('ring'); await sleep(300);
    const r = await T(vp, () => ({ panel: !!document.querySelector('[data-prv-panel]'), q: (document.querySelector('[data-prv-panel] .prv-q') || {}).value }));
    R.check('T58c typing the letter in the search box keeps the menu open and types it', r.panel && r.q === 'ring', r);
    await T(vp, () => { document.activeElement.blur(); }); await vp.mouse.click(5, 940); await vp.keyboard.press('g'); await sleep(300);
    R.check('T58c outside a text box the key still closes the menu', await T(vp, () => !document.querySelector('[data-prv-panel]')));
    await ctx.close();
  }

  console.log('T58d Reset keeps what was learned and saves a backup first (S4, SU2)');
  {
    const { ctx, vp } = await viewer({ viewerPage: 'coaxion.onepacs.com/viewer/*, 127.0.0.1*/viewer/*', keyGuardLog: [{ key: 'R', tool: 'Ellipse', at: 'x' }], toolHotkeys: { Ellipse: false }, swViewOrder: ['LAT', 'AP'], lightMode: true, delayMs: 300 });
    const before = await stored(vp);
    const dl = vp.waitForEvent('download', { timeout: 5000 }).catch(() => null);
    await T(vp, () => window.__T.resetAll()); const d = await dl; await sleep(500);
    const s = await stored(vp);
    R.check('T58d Reset still puts ordinary settings back', s.lightMode === false && s.delayMs !== 300, { l: s.lightMode, d: s.delayMs });
    R.check('T58d the viewer page address is kept', s.viewerPage === before.viewerPage, s.viewerPage);
    R.check('T58d the list of keys that turned the image is kept', (s.keyGuardLog || []).length === 1, s.keyGuardLog);
    R.check('T58d and such a key stays switched off', s.toolHotkeys && s.toolHotkeys.Ellipse === false, s.toolHotkeys && s.toolHotkeys.Ellipse);
    R.check('T58d the learned view order is kept', JSON.stringify(s.swViewOrder) === '["LAT","AP"]', s.swViewOrder);
    R.check('T58d a backup file is saved first', !!d && /before-reset/.test(d.suggestedFilename()), d && d.suggestedFilename());
    if (d) { const path = await d.path(); const o = JSON.parse(fs.readFileSync(path, 'utf8')); R.check('T58d the backup holds the settings from before', o.settings && o.settings.lightMode === true && o.settings.delayMs === 300, o.settings && { l: o.settings.lightMode, d: o.settings.delayMs }); R.check('T58d the backup leaves out what belongs to one computer', o.settings && !('viewerPage' in o.settings) && !('swPos' in o.settings) && !('panelPos' in o.settings), Object.keys(o.settings || {}).filter((k) => /viewerPage|swPos|panelPos/.test(k))); }
    await ctx.close();
  }

  console.log('T58e Import checks each value and names what it skipped (S5, SU4)');
  {
    const { ctx, vp, errs } = await viewer({ radialTools: ['Length', 'Angle', 'Pan'] }); await open(vp);
    const before = await stored(vp);
    await T(vp, () => { window.__toasts = []; const W = window.__T; W.applyBackup(JSON.stringify({ app: 'onepacs-pan-revert', version: '4.35.0', settings: { panelHotkey: {}, radialTools: [], swThumbNum: 'nonsense', swGroupOrder: 'zzz', wlPresets: [{ x: 1 }, 5, { n: 'Liver', ww: 150, wc: 60 }], hpRules: 'x', toolHotkeys: { Pan: 7, Zoom: { key: 'z' } }, viewerPage: 'example.com/*', swPos: { x: 9000, y: 9000, w: 500, h: 500 }, lightMode: true, swMaxStudies: 4, layoutHotkey: { key: '' }, cobbLook: 'link' } })); });
    await sleep(600);
    const s = await stored(vp);
    R.check('T58e good values are applied', s.lightMode === true && s.swMaxStudies === 4 && s.cobbLook === 'link' && s.layoutHotkey && s.layoutHotkey.key === '', { l: s.lightMode, n: s.swMaxStudies, c: s.cobbLook, k: s.layoutHotkey });
    R.check('T58e an empty menu key is refused', s.panelHotkey && !!s.panelHotkey.key, s.panelHotkey);
    R.check('T58e an empty ring list is refused', JSON.stringify(s.radialTools) === JSON.stringify(before.radialTools), s.radialTools);
    R.check('T58e choices that do not exist are refused', s.swThumbNum !== 'nonsense' && s.swGroupOrder !== 'zzz', { a: s.swThumbNum, b: s.swGroupOrder });
    R.check('T58e broken presets are dropped, good ones kept', Array.isArray(s.wlPresets) && s.wlPresets.length === 1 && s.wlPresets[0].n === 'Liver', s.wlPresets);
    R.check('T58e hanging rules that are not a list are refused', s.hpRules !== 'x', s.hpRules);
    R.check('T58e a bad tool key is dropped, a good one kept', s.toolHotkeys && s.toolHotkeys.Pan !== 7 && s.toolHotkeys.Zoom && s.toolHotkeys.Zoom.key === 'z', s.toolHotkeys);
    R.check('T58e the viewer page address and window places are not taken from a file', s.viewerPage !== 'example.com/*' && !(s.swPos && s.swPos.x === 9000), { v: s.viewerPage, p: s.swPos });
    const toast = await T(vp, () => [...document.querySelectorAll('[data-pan-revert-ui]')].map((e) => e.textContent).find((t) => /Settings imported/.test(t)) || '');
    R.check('T58e the message names what was skipped', /skipped/.test(toast) && /panelHotkey/.test(toast) && /swThumbNum/.test(toast), toast.slice(0, 300));
    R.check('T58e no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T58f Reset and Import run each setting\'s own apply step (S6)');
  {
    const { ctx, vp } = await viewer({ seriesArrows: false }); await sleep(800);
    const n0 = await T(vp, () => document.querySelectorAll('[data-prv-nav], .prv-navarrow, [data-pan-revert-nav]').length);
    const r = await T(vp, () => { const W = window.__T; let ran = 0; const it = W.SETTINGS.flatMap((g) => g.items).find((x) => x.k === 'tomoCacheMB'); const old = it.apply; it.apply = (v) => { ran++; window.__applied = v; }; W.applyBackup(JSON.stringify({ app: 'onepacs-pan-revert', version: '4.35.0', settings: { tomoCacheMB: 1024 } })); it.apply = old; return { ran, v: window.__applied }; });
    R.check('T58f Import runs the image memory limit\'s apply step with the new value', r.ran === 1 && r.v === 1024, r);
    const r2 = await T(vp, () => { const W = window.__T; let ran = 0; const it = W.SETTINGS.flatMap((g) => g.items).find((x) => x.k === 'cadChip'); const old = it.apply; it.apply = () => { ran++; }; W.resetAll(); it.apply = old; return ran; });
    R.check('T58f Reset runs the apply steps too', r2 === 1, r2);
    await ctx.close();
  }

  console.log('T58g rows shown twice, odd drop-down values, number boxes, the Colors page (S7, S8, S9, S11)');
  {
    const { ctx, vp, errs } = await viewer({ swThumbNum: 'gone-choice' }); await open(vp); await nav(vp, 'Reports'); await openAll(vp);
    const pf = await T(vp, () => { const rows = [...document.querySelectorAll('[data-prv-panel] .prv-row')].filter((r) => /Text size in the History and Impression/.test(r.textContent)); return rows.length; });
    R.check('T58g the pop-up text size is on the Reports page twice', pf === 2, pf);
    await T(vp, () => { const rows = [...document.querySelectorAll('[data-prv-panel] .prv-row')].filter((r) => /Text size in the History and Impression/.test(r.textContent)); const n = rows[0].querySelector('input[type=number]'); n.value = '20'; n.dispatchEvent(new Event('change')); });
    await sleep(200);
    const both = await T(vp, () => [...document.querySelectorAll('[data-prv-panel] .prv-row')].filter((r) => /Text size in the History and Impression/.test(r.textContent)).map((r) => r.querySelector('input[type=number]').value + (r.classList.contains('prv-changed') ? '*' : '')));
    R.check('T58g changing one copy updates the other', both.length === 2 && both[0] === '20*' && both[1] === '20*', both);
    // number box emptied
    await T(vp, () => { const rows = [...document.querySelectorAll('[data-prv-panel] .prv-row')].filter((r) => /Text size in the History and Impression/.test(r.textContent)); const n = rows[0].querySelector('input[type=number]'); n.value = ''; n.dispatchEvent(new Event('change')); });
    await sleep(150);
    let s = await stored(vp);
    R.check('T58g an emptied number box keeps the value (it does not jump to the lowest)', s.popFont === 20, s.popFont);
    // a number still being typed when the menu closes
    const n = await vp.evaluateHandle(() => [...document.querySelectorAll('[data-prv-panel] .prv-row')].filter((r) => /Text size in the History and Impression/.test(r.textContent))[0].querySelector('input[type=number]'));
    await n.click(); await n.fill('18'); await T(vp, () => window.__T.togglePanel()); await sleep(200);
    s = await stored(vp);
    R.check('T58g a number typed just before the menu closes is saved', s.popFont === 18, s.popFont);
    await open(vp); await nav(vp, 'Series window'); await openAll(vp);
    const sel = await T(vp, () => { const r = [...document.querySelectorAll('[data-prv-panel] .prv-row')].find((x) => /Number on each thumbnail/.test(x.textContent)); const s = r.querySelector('select'); return s.options[s.selectedIndex].textContent; });
    R.check('T58g a saved value that is not in a drop-down is shown as such', /Not in this list: gone-choice/.test(sel), sel);
    await T(vp, () => { const r = [...document.querySelectorAll('[data-prv-panel] .prv-row')].find((x) => /Number on each thumbnail/.test(x.textContent)); const s = r.querySelector('select'); s.value = '0'; s.dispatchEvent(new Event('change')); }); await sleep(150);
    const sel2 = await T(vp, () => { const r = [...document.querySelectorAll('[data-prv-panel] .prv-row')].find((x) => /Number on each thumbnail/.test(x.textContent)); const s = r.querySelector('select'); return { n: s.options.length, t: s.options[s.selectedIndex].textContent }; });
    s = await stored(vp);
    R.check('T58g picking a real choice saves it and drops the odd entry', s.swThumbNum === 'images' && !/Not in this list/.test(sel2.t) && sel2.n === 3, { v: s.swThumbNum, sel2 });
    await nav(vp, 'Colors');
    const col = await T(vp, () => { let h = ''; for (const e of document.querySelectorAll('[data-prv-panel] .prv-body > *')) { if (e.classList.contains('prv-sec')) h = e.textContent; if (e.classList.contains('prv-row') && /CAD marks/.test(e.textContent)) return h; } return ''; });
    R.check('T58g the CAD marks color sits under "Measurements and marks"', /Measurements and marks/i.test(col), col);
    R.check('T58g no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T58h the open menu follows another window, lists dim switched-off features, a deleted rule can be undone (S10, SU3, SU1)');
  {
    const { ctx, vp, errs } = await viewer({ priorImpression: false, impressionW: 500 }); await open(vp); await nav(vp, 'Advanced'); await openAll(vp);
    // another window saves a change
    const other = await ctx.newPage(); await other.goto(HOST + '/viewer/view/123456789'); await sleep(2500);
    await T(other, () => { window.__T.cfg.lightMode = true; window.__T.save(); }); await sleep(3500);
    const lm = await T(vp, () => { const r = [...document.querySelectorAll('[data-prv-panel] .prv-row')].find((x) => /Light mode/.test(x.textContent)); return !!r && r.querySelector('.prv-sw').classList.contains('prv-on'); });
    R.check('T58h a change saved by another window shows in the open menu', lm === true, lm);
    await other.close();
    // changed only: rows of a feature that is off are dimmed with a note
    await T(vp, () => document.querySelector('[data-prv-panel] .prv-chip').click()); await sleep(250);
    const dim = await T(vp, () => { const r = [...document.querySelectorAll('[data-prv-panel] .prv-row')].find((x) => /Impression box width/.test(x.textContent)); return r ? { dim: r.classList.contains('prv-dimrow'), note: /Takes effect once/.test(r.textContent) } : null; });
    R.check('T58h in "Changed only" a row of a switched-off feature is dimmed and says why', dim && dim.dim && dim.note, dim);
    const notDim = await T(vp, () => { const r = [...document.querySelectorAll('[data-prv-panel] .prv-row')].find((x) => /Light mode/.test(x.textContent)); return r ? r.classList.contains('prv-dimrow') : null; });
    R.check('T58h other rows are not dimmed', notDim === false, notDim);
    await T(vp, () => document.querySelector('[data-prv-panel] .prv-chip').click()); await sleep(200);
    // hanging rule: delete and undo
    await nav(vp, 'Hanging');
    const names0 = await T(vp, () => [...document.querySelectorAll('[data-prv-panel] .prv-hpr .prv-hpn')].map((x) => x.firstChild.textContent));
    await T(vp, () => { const row = document.querySelector('[data-prv-panel] .prv-hpr'); [...row.querySelectorAll('.prv-hpb')].find((b) => b.title === 'Delete this rule').click(); }); await sleep(250);
    const names1 = await T(vp, () => [...document.querySelectorAll('[data-prv-panel] .prv-hpr .prv-hpn')].map((x) => x.firstChild.textContent));
    R.check('T58h deleting a rule removes it and offers Undo', names1.length === names0.length - 1 && await T(vp, () => !!document.querySelector('[data-prv-panel] .prv-hpundo button')), { names0, names1 });
    await T(vp, () => document.querySelector('[data-prv-panel] .prv-hpundo button').click()); await sleep(250);
    const names2 = await T(vp, () => [...document.querySelectorAll('[data-prv-panel] .prv-hpr .prv-hpn')].map((x) => x.firstChild.textContent));
    const s = await stored(vp);
    R.check('T58h Undo puts the rule back in its place, saved', JSON.stringify(names2) === JSON.stringify(names0) && Array.isArray(s.hpRules) && s.hpRules.length === names0.length, { names2, n: s.hpRules && s.hpRules.length });
    R.check('T58h no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
