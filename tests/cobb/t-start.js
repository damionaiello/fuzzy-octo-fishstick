const { open, check, summary, SAFE } = require('./harness');
const USER = { defaultTool: 'ESC', wwwc: 'W', pan: 'P', zoom: 'Z', stackScroll: 'S', length: 'M', angle: 'A', ellipticalRoi: 'E', rectangleRoi: '', magnify: '', dragProbe: '', annotate: '', invert: 'G', flipH: 'X', flipV: 'V', rotateL: ',', rotateR: '.',
  toggleCinePlay: 'C', clearTools: '', toggleToolset: '=', toggleDownloadDialog: '', toggleScaleOverlay: 'SPACE', previousDisplaySet: 'PAGEUP', nextDisplaySet: 'PAGEDOWN', scrollFirstImage: 'HOME', scrollLastImage: 'END', panUp: 'UP', panDown: 'DOWN', panLeft: 'LEFT', panRight: 'RIGHT', WLPresetDefault: '`', WLPreset0: '1', WLPreset1: '2', WLPreset2: '3' };
(async () => {
  // A. a user whose own list differs from OnePacs's defaults (the viewer shows the defaults for a moment first).
  //    Their list has Invert on G, which is the script's 2x2 key. First time the script sees this user: nothing is given up.
  let h = await open({ user: USER });
  await h.page.waitForTimeout(6500);
  let cfg = await h.cfg();
  check('first look: no script key is given up (2x2 stays G)', cfg.layout4Key && cfg.layout4Key.key === 'g', cfg.layout4Key);
  check('the user list was taken, not the defaults (Ellipse = E, Rotate keys are , and .)', cfg.toolHotkeys.Ellipse && cfg.toolHotkeys.Ellipse.key === 'e' && cfg.opSeen && cfg.opSeen.d.rotateL === ',' && cfg.opSeen.d.invert === 'G', [cfg.toolHotkeys.Ellipse, cfg.opSeen && cfg.opSeen.d.rotateL]);
  check('nothing saved into OnePacs', (await h.page.evaluate(() => window.__server.saves)) === 0);
  const rep = await h.page.evaluate(() => window.__panRevertKeys());
  if (!SAFE) check('G shows as set twice, script uses it', /Set twice: .*G = 2x2 layout \+ Invert \(script uses it\)/.test(rep) && /C = Cobb angle \+ Toggle CINE Play \(OnePacs keeps it\)/.test(rep), rep.split('\n').find((l) => /^Set twice/.test(l)));
  else check('G shows as set twice, script uses it; C is not (safe build: no Cobb key)', /Set twice: .*G = 2x2 layout \+ Invert \(script uses it\)/.test(rep) && !/C = /.test(rep.split('\n').find((l) => /^Set twice/.test(l)) || ''), rep.split('\n').find((l) => /^Set twice/.test(l)));
  const saved = cfg;
  await h.browser.close();
  // B. next session, same settings; meanwhile the user gave Toggle Toolset the key T in Preferences (on any computer).
  h = await open({ user: Object.assign({}, USER, { toggleToolset: 'T' }), cfg: saved });
  await h.page.waitForTimeout(6500);
  cfg = await h.cfg();
  check('changed in Preferences since last time: Free rotate gives T up', cfg.rotateKey && cfg.rotateKey.key === '', cfg.rotateKey);
  check('2x2 still G (that one did not change)', cfg.layout4Key && cfg.layout4Key.key === 'g');
  check('told', (await h.toasts()).some((t) => /T is now .Toggle Toolset./.test(t)), await h.toasts());
  await h.browser.close();
  // C. the built-in list is used when the viewer shows none (older viewer): C still stays with Cine, and nothing breaks
  h = await open({});
  await h.page.evaluate(() => { delete window.OHIF.hotkeys; });
  await h.page.waitForTimeout(2500);
  const mid = await h.at('p1', 256, 384); await h.page.mouse.move(mid.x, mid.y);
  await h.page.keyboard.press('c'); await h.page.waitForTimeout(200);
  if (SAFE) {
    check('safe build, no list from the viewer: C is left to OnePacs, no Cobb, no hint', (await h.page.evaluate(() => document.documentElement.getAttribute('data-prv-cobb'))) === null && !(await h.toasts()).some((t) => /Cobb|Cine/.test(t)), await h.toasts());
    await h.page.keyboard.press('Control+Alt+Shift+P'); await h.page.waitForTimeout(300);
    await h.page.evaluate(() => [...document.querySelectorAll('[data-prv-panel] .prv-nv')].find((b) => /Keyboard/.test(b.textContent)).click());
    await h.page.waitForTimeout(200);
    const b2 = await h.page.evaluate(() => [...document.querySelectorAll('[data-prv-panel] .prv-clash button')].map((b) => b.textContent));
    check('safe build: no "Use C for Cobb angle" choice', !b2.some((t) => /Cobb/.test(t)), b2);
    check('no page errors', h.errors.length === 0, h.errors.slice(0, 3));
    await h.browser.close(); process.exit(summary() ? 1 : 0);
  }
  check('no list from the viewer: built-in list, C left to OnePacs', (await h.page.evaluate(() => document.documentElement.getAttribute('data-prv-cobb'))) === null && (await h.toasts()).some((t) => /C is .Cine. in your OnePacs shortcuts/.test(t)), await h.toasts());
  await h.page.keyboard.press('Control+Alt+Shift+P'); await h.page.waitForTimeout(300);
  await h.page.evaluate(() => [...document.querySelectorAll('[data-prv-panel] .prv-nv')].find((b) => /Keyboard/.test(b.textContent)).click());
  await h.page.waitForTimeout(200);
  const btns = await h.page.evaluate(() => [...document.querySelectorAll('[data-prv-panel] .prv-clash button')].map((b) => b.textContent));
  check('built-in list: the choice is "Use C for Cobb angle"', btns.length === 1 && /Use C for Cobb angle/.test(btns[0]), btns);
  await h.page.evaluate(() => document.querySelector('[data-prv-panel] .prv-clash button').click()); await h.page.waitForTimeout(300);
  await h.page.keyboard.press('Control+Alt+Shift+P'); await h.page.waitForTimeout(200);
  await h.page.mouse.move(mid.x, mid.y); await h.page.keyboard.press('c'); await h.page.waitForTimeout(200);
  check('after that choice C starts Cobb', (await h.page.evaluate(() => document.documentElement.getAttribute('data-prv-cobb'))) === 'on');
  check('no page errors', h.errors.length === 0, h.errors.slice(0, 3));
  await h.browser.close(); process.exit(summary() ? 1 : 0);
})();
