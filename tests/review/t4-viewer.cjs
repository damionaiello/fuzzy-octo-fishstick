// Viewer-side checks: key capture, Reset, backup, W/L sync on a long drag, tool-key guard.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch, newContext, sleep, results, HOST, versionOf } = require('./harness.cjs');
const script = process.argv[2];
const only = process.argv[3] || '';
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const KEY = 'gm:onepacs-pan-revert-config';
const SAFE = /OnePacs-safe build/.test(fs.readFileSync(script, 'utf8'));   // no Auto W/L in it: its one-time moves are not checked
// T8c-e only need some plain settings to carry through an import. The safe build has no plain-film
// settings, so it uses two others; its backups carry the full script's version their settings match.
const PFK = SAFE ? 'swListDate' : 'plainFilmModalities', PFV = SAFE ? 'pill' : 'CR,DX';
const AWK = SAFE ? 'swMaxStudies' : 'autoWlHighPct';
const CUR_VER = SAFE ? (/const SETTINGS_BASE = '([\d.]+)'/.exec(fs.readFileSync(script, 'utf8')) || [])[1] : versionOf(script);

(async () => {
  const R = results();
  const browser = await launch();
  async function viewer(seed, opt = {}) {
    const { ctx } = await newContext(browser, Object.assign({ script, viewerPrelude: (opt.pre || '') + prelude }, opt.ctx || {}));
    if (seed) { const s = await ctx.newPage(); await s.goto(HOST + '/mock/sender.html'); await s.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [KEY, seed]); await s.close(); }
    const vp = await ctx.newPage();
    vp.on('pageerror', (e) => console.log('   PAGEERROR ' + e.message));
    await vp.goto(HOST + '/viewer/view/123456789');
    await sleep(opt.wait || 2500);
    return { ctx, vp };
  }
  const cfgOf = (vp, k) => vp.evaluate((k) => JSON.parse(JSON.stringify(window.__T.cfg[k] === undefined ? null : window.__T.cfg[k])), k);
  const panelOpen = (vp) => vp.evaluate(() => !!document.querySelector('[data-prv-panel]'));
  const nav = async (vp, i) => { await vp.evaluate((i) => document.querySelectorAll('[data-prv-panel] .prv-nv')[i].click(), i); await sleep(150); };
  const kbIndex = (vp, label) => vp.evaluate((label) => [...document.querySelectorAll('[data-prv-panel] .prv-kb')].findIndex((b) => ((b.closest('.prv-row') || b.parentElement.parentElement).textContent || '').includes(label)), label);
  const kbClick = async (vp, label) => { const i = await kbIndex(vp, label); await vp.locator('[data-prv-panel] .prv-kb').nth(i).click(); await sleep(120); return i; };
  const kbText = async (vp, label) => { const i = await kbIndex(vp, label); return vp.locator('[data-prv-panel] .prv-kb').nth(i).textContent(); };
  const run = (name) => !only || name.startsWith(only);

  if (run('T4')) {
    console.log('T4a a key box is clicked, then the panel is closed without pressing a key');
    {
      const { ctx, vp } = await viewer({ openCurrentOnly: false });
      await vp.evaluate(() => window.__T.togglePanel()); await sleep(300);
      await nav(vp, 4);   // Keyboard (v3.92: Hanging protocols is page 3)
      await kbClick(vp, 'Split layout on / off');
      R.check('T4a the box waits for a key', (await kbText(vp, 'Split layout on / off')) === 'Press a key…');
      await vp.evaluate(() => window.__T.togglePanel()); await sleep(200);          // closed (same as its ✕ or its key)
      R.check('T4a panel is closed', !(await panelOpen(vp)));
      await vp.keyboard.press('Control+Alt+Shift+P'); await sleep(400);
      R.check('T4a the panel\'s own key opens it again', await panelOpen(vp));
      R.check('T4a the Split layout key is still Q', ((await cfgOf(vp, 'layoutHotkey')) || {}).key === 'q', await cfgOf(vp, 'layoutHotkey'));
      await vp.evaluate(() => { if (document.querySelector('[data-prv-panel]')) window.__T.togglePanel(); }); await sleep(150);
      await vp.keyboard.press('x'); await sleep(250);
      R.check('T4a a later key press is not taken as a shortcut', ((await cfgOf(vp, 'layoutHotkey')) || {}).key === 'q', await cfgOf(vp, 'layoutHotkey'));
      await ctx.close();
    }
    console.log('T4b one key box is clicked, then another, then a key is pressed');
    {
      const { ctx, vp } = await viewer({ openCurrentOnly: false });
      await vp.evaluate(() => window.__T.togglePanel()); await sleep(300);
      await nav(vp, 4);   // Keyboard (v3.92: Hanging protocols is page 3)
      await kbClick(vp, '1x2 layout');
      await kbClick(vp, '2x2 layout');
      await vp.keyboard.press('j'); await sleep(250);
      R.check('T4b the first box keeps its key (F)', ((await cfgOf(vp, 'layout1Key')) || {}).key === 'f' && (await kbText(vp, '1x2 layout')) === 'F', [await cfgOf(vp, 'layout1Key'), await kbText(vp, '1x2 layout')]);
      R.check('T4b the second box gets the key (J)', ((await cfgOf(vp, 'layout4Key')) || {}).key === 'j' && (await kbText(vp, '2x2 layout')) === 'J', [await cfgOf(vp, 'layout4Key'), await kbText(vp, '2x2 layout')]);
      await kbClick(vp, '1x2 layout'); await vp.keyboard.press('Escape'); await sleep(200);
      R.check('T4b Escape cancels and keeps the key', ((await cfgOf(vp, 'layout1Key')) || {}).key === 'f' && (await kbText(vp, '1x2 layout')) === 'F');
      await kbClick(vp, '1x2 layout'); await vp.keyboard.press('h'); await sleep(200);
      R.check('T4b a normal capture still works (H)', ((await cfgOf(vp, 'layout1Key')) || {}).key === 'h' && (await kbText(vp, '1x2 layout')) === 'H');
      await ctx.close();
    }
  }

  if (run('T5')) {
    console.log('T5 Reset to defaults, then the ring is changed, then the next study opens');
    {
      const { ctx, vp } = await viewer({ openCurrentOnly: false });
      await vp.evaluate(() => window.__T.togglePanel()); await sleep(300);
      const rs = vp.locator('[data-prv-panel] .prv-btn.prv-danger');
      await rs.click(); await sleep(200); await vp.locator('[data-prv-panel] .prv-btn.prv-danger').click(); await sleep(500);
      const flags = await vp.evaluate((SAFE) => ['colors379', 'ellipseR333', 'lungOrder347', 'wlScope31', 'rotRing327', 'mapH3541', 'aw375', 'pfXray374', 'ellipseE367', 'ring343', 'ring370'].filter((f) => !(SAFE && /^(aw375|pfXray374)$/.test(f))).filter((f) => window.__T.cfg[f] !== true), SAFE);
      R.check('T5 after Reset every one-time move is marked done', flags.length === 0, flags);
      await vp.evaluate(() => { const T = window.__T; T.cfg.radialTools = ['Length', 'Angle']; T.cfg.swGroupOrder = 'asc'; T.save(); });
      await vp.reload(); await sleep(2500);
      R.check('T5 next study: the ring he set after the Reset is kept', JSON.stringify(await cfgOf(vp, 'radialTools')) === JSON.stringify(['Length', 'Angle']), await cfgOf(vp, 'radialTools'));
      R.check('T5 next study: the series order he set is kept', (await cfgOf(vp, 'swGroupOrder')) === 'asc', await cfgOf(vp, 'swGroupOrder'));
      await ctx.close();
    }
  }

  if (run('T8')) {
    console.log('T8a Export… (a file meant to be handed to another physician or computer)');
    {
      const { ctx, vp } = await viewer({ openCurrentOnly: false });
      await vp.evaluate(() => { const T = window.__T; T.cfg.flipSeries = { '1.2.840.99999.1|ax': 1 }; T.cfg.swOrders = { 'Dec 17, 2026 09:15:00 CST|CT CHEST W CONTRAST|CT': ['a', 'b'] }; T.cfg.invertZoom = true; T.save(); });
      await vp.evaluate(() => window.__T.togglePanel()); await sleep(300);
      const [dl] = await Promise.all([vp.waitForEvent('download'), vp.locator('[data-prv-panel] .prv-btn', { hasText: 'Export' }).click()]);
      const file = path.join(os.tmpdir(), 'export-' + Date.now() + '.json'); await dl.saveAs(file);
      const out = JSON.parse(fs.readFileSync(file, 'utf8'));
      R.check('T8a the file has the settings', out.app === 'onepacs-pan-revert' && out.settings.invertZoom === true);
      R.check('T8a no study ids in the file (scroll-reversed list)', !('flipSeries' in out.settings), Object.keys(out.settings.flipSeries || {}));
      R.check('T8a no study dates/descriptions in the file (dragged series order)', !('swOrders' in out.settings), Object.keys(out.settings.swOrders || {}));
      R.check('T8a they are still in this browser', Object.keys(await cfgOf(vp, 'flipSeries')).length === 1 && Object.keys(await cfgOf(vp, 'swOrders')).length === 1);
      await ctx.close();
    }
    console.log('T8b Import… of a file saved by an older version (before several one-time moves)');
    {
      const { ctx, vp } = await viewer({ openCurrentOnly: false });
      const old = { app: 'onepacs-pan-revert', version: '3.40.0', saved: '2026-12-15T00:00:00Z', settings: { invertZoom: true, autoWlKey: { key: 'e', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, plainFilmModalities: 'CR,DX', autoWlHighPct: 1, swGroupOrder: 'asc', wlScope31: true, wlSyncScope: 'priors', flipSeries: { '9.9.9|ax': 1 } } };
      const file = path.join(os.tmpdir(), 'old-backup-' + Date.now() + '.json'); fs.writeFileSync(file, JSON.stringify(old));
      await vp.evaluate(() => window.__T.togglePanel()); await sleep(300);
      const [fc] = await Promise.all([vp.waitForEvent('filechooser'), vp.locator('[data-prv-panel] .prv-btn', { hasText: 'Import' }).click()]);
      await fc.setFiles(file); await sleep(800);
      R.check('T8b the file\'s own choices are applied', (await cfgOf(vp, 'invertZoom')) === true && (await cfgOf(vp, 'wlSyncScope')) === 'priors', [await cfgOf(vp, 'invertZoom'), await cfgOf(vp, 'wlSyncScope')]);
      if (!SAFE) R.check('T8b Auto W/L is not left on E (E is Ellipse in OnePacs)', ((await cfgOf(vp, 'autoWlKey')) || {}).key === 'y', await cfgOf(vp, 'autoWlKey'));
      if (!SAFE) R.check('T8b plain-film detection is the current one', (await cfgOf(vp, 'plainFilmModalities')) === 'XRAY', await cfgOf(vp, 'plainFilmModalities'));
      if (!SAFE) R.check('T8b old default white point 1% moved to 0.5%', (await cfgOf(vp, 'autoWlHighPct')) === 0.5, await cfgOf(vp, 'autoWlHighPct'));
      R.check('T8b old default series order moved to the current one', (await cfgOf(vp, 'swGroupOrder')) === 'aslc', await cfgOf(vp, 'swGroupOrder'));
      R.check('T8b per-study lists in an old file are not imported', Object.keys((await cfgOf(vp, 'flipSeries')) || {}).length === 0, await cfgOf(vp, 'flipSeries'));
      await ctx.close();
    }
    const importFile = async (vp, obj) => {
      const file = path.join(os.tmpdir(), 'backup-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.json'); fs.writeFileSync(file, JSON.stringify(obj));
      await vp.evaluate(() => window.__T.togglePanel()); await sleep(300);
      const [fc] = await Promise.all([vp.waitForEvent('filechooser'), vp.locator('[data-prv-panel] .prv-btn', { hasText: 'Import' }).click()]);
      await fc.setFiles(file); await sleep(800);
    };
    console.log('T8c Import… of a file saved by the current version that carries no one-time marks (made by hand, or saved right after a Reset)');
    {
      const { ctx, vp } = await viewer({ openCurrentOnly: false });
      // "The current version" is whatever the script under test says it is, so a later one-time move never counts as newer than this file.
      await importFile(vp, { app: 'onepacs-pan-revert', version: CUR_VER, saved: '2026-12-17T00:00:00Z', settings: { radialTools: ['Pan', 'Length'], wlSyncScope: 'priors', swGroupOrder: 'asc', [AWK]: 1 } });
      R.check('T8c the ring in the file is kept (not put back to the default list)', JSON.stringify(await cfgOf(vp, 'radialTools')) === JSON.stringify(['Pan', 'Length']), await cfgOf(vp, 'radialTools'));
      R.check('T8c its other choices are kept as written', (await cfgOf(vp, 'wlSyncScope')) === 'priors' && (await cfgOf(vp, 'swGroupOrder')) === 'asc' && (await cfgOf(vp, AWK)) === 1, [await cfgOf(vp, 'wlSyncScope'), await cfgOf(vp, 'swGroupOrder'), await cfgOf(vp, AWK)]);
      await ctx.close();
    }
    console.log('T8d Import… of a file that does not say which version saved it: taken as it is');
    {
      const { ctx, vp } = await viewer({ openCurrentOnly: false });
      await importFile(vp, { app: 'onepacs-pan-revert', saved: '2026-12-17T00:00:00Z', settings: { radialTools: ['Pan', 'Zoom'], [PFK]: PFV } });
      R.check('T8d the file is applied as written', JSON.stringify(await cfgOf(vp, 'radialTools')) === JSON.stringify(['Pan', 'Zoom']) && (await cfgOf(vp, PFK)) === PFV, [await cfgOf(vp, 'radialTools'), await cfgOf(vp, PFK)]);
      await ctx.close();
    }
    console.log('T8e the next study after an import: nothing is moved again');
    {
      const { ctx, vp } = await viewer({ openCurrentOnly: false });
      await importFile(vp, { app: 'onepacs-pan-revert', version: '3.40.0', saved: '2026-12-15T00:00:00Z', settings: { [PFK]: PFV, swGroupOrder: 'asc' } });
      await vp.evaluate(([PFK, PFV]) => { const c = window.__T.cfg; c[PFK] = PFV; c.radialTools = ['Pan', 'Length']; window.__T.save(); }, [PFK, PFV]);   // changed by hand after the import
      await vp.reload(); await sleep(2500);
      R.check('T8e what was changed after the import stays at the next study', (await cfgOf(vp, PFK)) === PFV && JSON.stringify(await cfgOf(vp, 'radialTools')) === JSON.stringify(['Pan', 'Length']), [await cfgOf(vp, PFK), await cfgOf(vp, 'radialTools')]);
      await ctx.close();
    }
  }

  if (run('T6')) {
    console.log('T6 a slow W/L drag (3.6 s) with Link on: do the linked panes follow to the end?');
    {
      const { ctx, vp } = await viewer({ openCurrentOnly: false, wlSync: true, wlSyncToast: false });
      const box = await vp.locator('.imageViewerViewport').nth(0).boundingBox();
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      await vp.mouse.move(cx, cy); await vp.mouse.down();
      let ww = 400, wc = 40;
      for (let k = 1; k <= 36; k++) { ww += 10; wc += 2; await vp.mouse.move(cx + k, cy + k); await vp.evaluate(([ww, wc]) => window.__mock.setVoi(0, ww, wc), [ww, wc]); await sleep(100); }
      await vp.mouse.up(); await sleep(300);
      const v0 = await vp.evaluate(() => window.__mock.voi(0)), v1 = await vp.evaluate(() => window.__mock.voi(1)), v2 = await vp.evaluate(() => window.__mock.voi(2));
      R.check('T6 linked pane 2 (same study) ends at the same W/L', v1.windowWidth === v0.windowWidth && v1.windowCenter === v0.windowCenter, { source: v0, pane2: v1 });
      R.check('T6 linked pane 3 (the prior, same modality) ends at the same W/L', v2.windowWidth === v0.windowWidth && v2.windowCenter === v0.windowCenter, { source: v0, pane3: v2 });
      // not from a pane he isn't working in: a W/L change arriving 3 s after his last input is not copied
      await sleep(3000);
      await vp.evaluate(() => window.__mock.setVoi(3, 1500, -600)); await sleep(300);
      const v0b = await vp.evaluate(() => window.__mock.voi(0));
      R.check('T6 a W/L change he did not make (a series loading) is still not copied', v0b.windowWidth === v0.windowWidth, v0b);
      await ctx.close();
    }
  }

  if (run('T10')) {
    console.log('T10a a tool key is sent, and a new series arrives in the pane during the 0.2 s wait');
    {
      const { ctx, vp } = await viewer({ openCurrentOnly: false });
      await vp.evaluate(() => { window.__T.selectTool('Length'); setTimeout(() => { window.__mock.load(0, 2, 0, 'test'); window.__mock.rotate(0, 90); }, 60); });
      await sleep(900);
      const v = await vp.evaluate(() => window.__mock.viewport(0));
      R.check('T10a the new image keeps its own rotation', v.rotation === 90, v.rotation);
      R.check('T10a the Length key is not switched off', (await cfgOf(vp, 'toolHotkeys')).Length !== false, (await cfgOf(vp, 'toolHotkeys')).Length);
      await ctx.close();
    }
    console.log('T10b the guard itself: a tool key that really turns the image (same image)');
    {
      const { ctx, vp } = await viewer({ openCurrentOnly: false });
      await vp.evaluate(() => { window.addEventListener('keydown', (e) => { if (!e.isTrusted && e.key === 'm') window.__mock.rotate(0, 90); }); window.__T.selectTool('Length'); });
      await sleep(900);
      const v = await vp.evaluate(() => window.__mock.viewport(0));
      R.check('T10b the image is put back', v.rotation === 0, v.rotation);
      R.check('T10b that key is switched off', (await cfgOf(vp, 'toolHotkeys')).Length === false, (await cfgOf(vp, 'toolHotkeys')).Length);
      await ctx.close();
    }
  }

  await browser.close();
  console.log(R.failed() ? R.failed() + ' FAILED' : 'all passed');
  process.exit(R.failed() ? 1 : 0);
})();
