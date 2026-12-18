const { open, check, summary, SAFE } = require('./harness');
(async () => {
  const h = await open({});
  const { page } = h;
  const ran = () => page.evaluate(() => window.__ran.slice());
  const server = () => page.evaluate(() => window.__server);
  const live = () => page.evaluate(() => Object.assign({}, OHIF.hotkeys.getContext('viewer').definitions));
  const attr = () => page.evaluate(() => document.documentElement.getAttribute('data-prv-cobb'));
  const rows = () => page.evaluate(() => [...document.querySelectorAll('[data-prv-panel] .prv-row')].map((r) => ({ t: (r.querySelector('.prv-t') || {}).textContent || '', s: (r.querySelector('.prv-s') || {}).textContent || '', k: (r.querySelector('.prv-kb') || {}).textContent || '', b: [...r.querySelectorAll('.prv-clash button')].map((b) => b.textContent) })));
  const row = async (re) => (await rows()).find((r) => re.test(r.t));
  const clickIn = async (rowRe, btnRe) => { const ok = await page.evaluate(([a, b]) => { const r = [...document.querySelectorAll('[data-prv-panel] .prv-row')].find((r) => new RegExp(a).test((r.querySelector('.prv-t') || {}).textContent || '')); if (!r) return false; const btn = [...r.querySelectorAll('button')].find((x) => new RegExp(b).test(x.textContent) || (b === 'KB' && x.classList.contains('prv-kb'))); if (!btn) return false; btn.click(); return true; }, [rowRe.source, btnRe === 'KB' ? 'KB' : btnRe.source]); return ok; };
  const mid = await h.at('p1', 256, 384);
  await page.mouse.move(mid.x, mid.y);
  await page.waitForTimeout(6500);     // two looks at the list, 2 s apart, after the job's first-run offset (up to 0.7 s)
  let cfg = await h.cfg();
  check('tool keys follow the user list (Length = M, Zoom = Z)', cfg.toolHotkeys.Length.key === 'm' && cfg.toolHotkeys.Zoom.key === 'z' && cfg.toolHotkeys.Pan.key === 'p', cfg.toolHotkeys);
  check('a tool with no OnePacs key is picked from the toolbar (Ellipse off)', cfg.toolHotkeys.Ellipse === false, cfg.toolHotkeys.Ellipse);
  check('nothing was saved into OnePacs by reading', (await server()).saves === 0);

  // ---- the panel ---------------------------------------------------------------
  await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(300);
  await page.evaluate(() => [...document.querySelectorAll('[data-prv-panel] .prv-nv')].find((b) => /Keyboard/.test(b.textContent)).click());
  await page.waitForTimeout(200);
  let R = await rows();
  const twice = R.filter((r) => /is set twice/.test(r.t));
  if (SAFE) check('Keys set twice lists Q and T (safe build: no Cobb key on C)', twice.length === 2 && /^Q /.test(twice[0].t) && /^T /.test(twice[1].t), twice.map((r) => r.t));
  if (!SAFE) {
  check('Keys set twice lists Q, T and C', twice.length === 3 && /^Q /.test(twice[0].t) && /^T /.test(twice[1].t) && /^C .*Cobb angle.*Toggle CINE Play/.test(twice[2].t), twice.map((r) => r.t));
  check('C row says OnePacs keeps it, and offers both choices', /OnePacs keeps C/.test(twice[2].s) && twice[2].b.length === 2 && /another key/.test(twice[2].b[0]) && /Turn off/.test(twice[2].b[1]), twice[2]);
  }
  check('Q row says the script uses it', /this script uses Q/.test(twice[0].s), twice[0].s);
  check('the OnePacs list is shown (Toggle CINE Play = C, Elliptical ROI = none)', (await row(/^Toggle CINE Play$/)).k === 'C' && (await row(/^Elliptical ROI$/)).k === 'none' && (await row(/^Toggle Scale Overlay$/)).k === 'Space', [await row(/^Toggle CINE Play$/), await row(/^Elliptical ROI$/)]);
  check('the old "OnePacs tool keys" rows are hidden while the list is read', !R.some((r) => r.t === 'Pan' && r.k) || R.filter((r) => r.t === 'Pan').length === 1, R.filter((r) => r.t === 'Pan'));
  await page.screenshot({ path: 'shots/keys-set-twice.png' });

  // ---- C: turn off Cine's key -> saved into OnePacs, Cobb gets C (not in the safe build) ---
  let n0 = 0;
  const S0 = SAFE ? 0 : 1;   // saves made by the C part
  if (!SAFE) {
  check('click "Turn off the key for Toggle CINE Play"', await clickIn(/^C is set twice/, /Turn off/));
  await page.waitForTimeout(3200);
  check('saved into OnePacs Preferences (server copy)', (await server()).hotKeys && (await server()).hotKeys.toggleCinePlay === '' && (await server()).saves === 1, (await server()).hotKeys && (await server()).hotKeys.toggleCinePlay);
  check('the rest of the list is untouched on the server', (await server()).hotKeys.zoom === 'Z' && (await server()).hotKeys.defaultTool === 'ESC' && Object.keys((await server()).hotKeys).length === 34);
  check('the C clash row is gone', !(await rows()).some((r) => /^C is set twice/.test(r.t)));
  await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(200);
  n0 = (await ran()).length;
  await page.mouse.move(mid.x, mid.y); await page.keyboard.press('c'); await page.waitForTimeout(200);
  check('C now starts Cobb, and Cine does not run', (await attr()) === 'on' && (await ran()).length === n0, [await attr(), await ran()]);
  await page.keyboard.press('c'); await page.waitForTimeout(100);
  check('C again ends Cobb', (await attr()) === null);
  } else { await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(200); }   // close the panel, as the C part does

  // ---- Q: give Clear Tools another key ---------------------------------------------
  await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(300);
  check('click "Give Clear Tools another key"', await clickIn(/^Q is set twice/, /another key/));
  await page.keyboard.press('g'); await page.waitForTimeout(400);       // G is the script's 2x2 key: refused
  check('a key of this script is refused', (await h.toasts()).some((t) => /G is already 2x2 layout in this script/.test(t)), await h.toasts());
  check('nothing saved for the refused key', (await server()).saves === S0);
  await clickIn(/^Q is set twice/, /another key/);
  await page.keyboard.press('z'); await page.waitForTimeout(400);       // Z is Zoom in OnePacs: refused
  check('a key another OnePacs function has is refused', (await h.toasts()).some((t) => /Z is already .Zoom. in OnePacs/.test(t)), await h.toasts());
  await clickIn(/^Q is set twice/, /another key/);
  await page.keyboard.press('x'); await page.waitForTimeout(3200);
  check('Clear Tools moved to X on the server', (await server()).hotKeys.clearTools === 'X' && (await server()).saves === S0 + 1, (await server()).hotKeys.clearTools);
  check('row in the OnePacs list shows X', ((await row(/^Clear Tools$/)) || {}).k === 'X', await row(/^Clear Tools$/));

  // ---- change an OnePacs key from the list: Zoom -> Y?? (Y is the script's Auto W/L) -> refused; -> U ----
  await clickIn(/^Zoom$/, 'KB'); await page.keyboard.press('u'); await page.waitForTimeout(3200);
  cfg = await h.cfg();
  check('Zoom = U saved into OnePacs, and the script presses U for Zoom now', (await server()).hotKeys.zoom === 'U' && cfg.toolHotkeys.Zoom.key === 'u' && cfg.toolHotkeys.Zoom.code === 'KeyU', [(await server()).hotKeys.zoom, cfg.toolHotkeys.Zoom]);
  await clickIn(/^Zoom$/, 'KB'); await page.keyboard.press('Control+w').catch(() => {}); await page.waitForTimeout(500);
  check('Ctrl+W is refused, as in OnePacs Preferences', (await server()).hotKeys.zoom === 'U' && (await h.toasts()).some((t) => /cannot use Ctrl\+W/.test(t)), await h.toasts());
  await clickIn(/^Elliptical ROI$/, 'KB'); await page.keyboard.press('Shift+E'); await page.waitForTimeout(3200);
  cfg = await h.cfg();
  check('Elliptical ROI = Shift+E saved, script follows', (await server()).hotKeys.ellipticalRoi === 'SHIFT+E' && cfg.toolHotkeys.Ellipse && cfg.toolHotkeys.Ellipse.shiftKey === true, [(await server()).hotKeys.ellipticalRoi, cfg.toolHotkeys.Ellipse]);
  n0 = (await ran()).length; await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(200);
  await page.mouse.move(mid.x, mid.y); await page.keyboard.press('Shift+E'); await page.waitForTimeout(100);
  check('OnePacs itself answers Shift+E now', (await ran()).slice(n0).includes('ellipticalRoi'), (await ran()).slice(n0));
  await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(300);
  await clickIn(/^Elliptical ROI$/, 'KB'); await page.keyboard.press('Backspace'); await page.waitForTimeout(3200);
  check('Backspace clears an OnePacs key', (await server()).hotKeys.ellipticalRoi === '' && (await h.cfg()).toolHotkeys.Ellipse === false, (await server()).hotKeys.ellipticalRoi);
  await page.screenshot({ path: 'shots/keys-onepacs-list.png' });

  // ---- the other way: the user saves OnePacs Preferences --------------------------------
  // "Invert" gets F (the script's 1x2 layout key) and Length gets N
  await page.evaluate(() => window.__prefsSave({ invert: 'F', length: 'N' }));
  await page.waitForTimeout(3000);
  cfg = await h.cfg();
  check('set in Preferences: the script gives F up', cfg.layout1Key && cfg.layout1Key.key === '', cfg.layout1Key);
  check('and says so', (await h.toasts()).some((t) => /F is now .Invert. \(set in OnePacs Preferences\), so 1x2 layout has no key/.test(t)), await h.toasts());
  check('Length follows Preferences (N)', cfg.toolHotkeys.Length.key === 'n', cfg.toolHotkeys.Length);
  check('⚙ shows the new keys without reopening', ((await row(/^Invert$/)) || {}).k === 'F' && ((await row(/^Length Measurement$/)) || {}).k === 'N', [await row(/^Invert$/), await row(/^Length Measurement$/)]);
  const l1 = await row(/^1x2 layout$/);
  check('the 1x2 row shows why it is empty', l1 && l1.k === 'none' && /F went to OnePacs .Invert./.test(l1.s), l1);
  n0 = (await ran()).length; await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(200);
  await page.mouse.move(mid.x, mid.y); await page.keyboard.press('f'); await page.waitForTimeout(100);
  check('F reaches OnePacs (Invert)', (await ran()).slice(n0).includes('invert'), (await ran()).slice(n0));

  // ---- OnePacs refuses a save: the old key comes back, and the user is told ----------------
  await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(300);
  await page.evaluate(() => { window.__server.fail = true; });
  await clickIn(/^Pan$/, 'KB'); await page.keyboard.press('b'); await page.waitForTimeout(1200);
  check('failed save: told, and Pan is P again', (await h.toasts()).some((t) => /OnePacs did not save the key change/.test(t)) && (await live()).pan === 'P' && (await h.cfg()).toolHotkeys.Pan.key === 'p', [(await live()).pan, await h.toasts()]);
  await page.evaluate(() => { window.__server.fail = false; });

  // ---- the setting off: built-in list, nothing read or written -------------------------------
  const saves = (await server()).saves;
  await page.evaluate(() => { const r = [...document.querySelectorAll('[data-prv-panel] .prv-row')].find((r) => /Keep keys in step/.test(r.textContent)); r.querySelector('.prv-sw').click(); });
  await page.waitForTimeout(400);
  R = await rows();
  check('sync off: the OnePacs rows are gone and the old tool-key rows are back', !R.some((r) => r.t === 'Toggle CINE Play') && R.some((r) => r.t === 'Length' && r.k), R.filter((r) => /Length|CINE/.test(r.t)));
  check('sync off: nothing more saved', (await server()).saves === saves);
  console.log('errors:', h.errors.slice(0, 6));
  check('no page errors', h.errors.length === 0, h.errors.slice(0, 3));
  console.log(await page.evaluate(() => window.__panRevertKeys()).then((t) => t.split('\n').filter((l) => !/^  /.test(l)).join('\n')));
  await h.browser.close(); process.exit(summary() ? 1 : 0);
})();
