// v3.98.0: Ellipse goes back to the default tool after one measurement, like Length, however it was
// picked (Dec 18, owner: "make the Ellipse ROI tool switch back to the default like Length does").
// Same mock as t-firstpress.js: tools cancel the mouse press, the left-button label follows OnePacs's
// tool commands. The user's list here has R = Elliptical ROI (as the radiologist's does).
const { open, check, summary } = require('./harness');
(async () => {
  const user = { defaultTool: 'ESC', wwwc: 'W', pan: 'P', zoom: 'Z', stackScroll: 'S', length: 'D', angle: 'A', ellipticalRoi: 'R', rotateR: '', invert: 'I' };
  const h = await open({ user, cfg: { debug: false } }); const { page } = h;
  await page.evaluate(() => {
    for (const id of ['p1', 'p2']) document.getElementById(id).addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    document.getElementById('bar').insertAdjacentHTML('afterbegin', '<span id="lt">Pan</span><span id="rt">Zoom</span>');
    const TOOL = { pan: 'Pan', zoom: 'Zoom', wwwc: 'W/L', stackScroll: 'Stack', length: 'Length', angle: 'Angle', ellipticalRoi: 'Ellipse', defaultTool: 'Pan' };
    const run = OHIF.commands.run.bind(OHIF.commands);
    OHIF.commands.run = (id) => { run(id); if (TOOL[id]) document.getElementById('lt').textContent = TOOL[id]; };
  });
  await page.waitForTimeout(4800);   // the script reads the user's list
  const tool = () => page.evaluate(() => document.getElementById('lt').textContent);
  const setLabel = (t) => page.evaluate((t) => { document.getElementById('lt').textContent = t; }, t);
  const a = await h.at('p1', 150, 300), b = await h.at('p1', 330, 420), c = await h.at('p1', 200, 200);
  const drag = async () => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up(); };
  const click = async (p) => { await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.up(); };
  check('the script follows the user list: Ellipse = R', ((await h.cfg()).toolHotkeys.Ellipse || {}).key === 'r', (await h.cfg()).toolHotkeys.Ellipse);
  check('Ellipse is on the "go back" list by default', JSON.stringify((await h.cfg()).returnAfterTools) === '["Ellipse"]', (await h.cfg()).returnAfterTools);

  // 1) default Pan; R picks Ellipse; one ellipse (drag) goes back to Pan
  await setLabel('Pan'); await page.waitForTimeout(1300);
  await page.mouse.click(c.x, c.y);
  await page.keyboard.press('r'); await page.waitForTimeout(150);
  check('R: Ellipse on', (await tool()) === 'Ellipse', await tool());
  await page.waitForTimeout(1300);   // Ellipse held long enough to be noted, if it were noted
  check('Ellipse is never noted as the default tool', (await h.cfg()).lastLeftTool !== 'Ellipse', (await h.cfg()).lastLeftTool);
  await drag(); await page.waitForTimeout(900);
  check('an ellipse drawn by drag goes back to Pan', (await tool()) === 'Pan', await tool());

  // 2) two-click ellipse
  await page.keyboard.press('r'); await page.waitForTimeout(150);
  await click(a); await page.waitForTimeout(150);
  check('one click alone keeps Ellipse', (await tool()) === 'Ellipse', await tool());
  await click(b); await page.waitForTimeout(900);
  check('an ellipse drawn by two clicks goes back to Pan', (await tool()) === 'Pan', await tool());

  // 3) the default is whatever was on before (Stack), as with Length
  await page.keyboard.press('s'); await page.waitForTimeout(1500);
  await page.mouse.click(c.x, c.y); await page.waitForTimeout(150);
  await page.keyboard.press('r'); await page.waitForTimeout(150);
  await drag(); await page.waitForTimeout(900);
  check('with Stack as the tool before, Ellipse goes back to Stack', (await tool()) === 'Stack', await tool());

  // 4) picked by the toolbar label changing (no key): still goes back
  await setLabel('Ellipse'); await page.waitForTimeout(200);
  await drag(); await page.waitForTimeout(900);
  check('Ellipse picked another way (toolbar) also goes back to Stack', (await tool()) === 'Stack', await tool());

  // 5) Length still works and Angle still stays
  await page.keyboard.press('d'); await page.waitForTimeout(150);
  await drag(); await page.waitForTimeout(900);
  check('Length still goes back', (await tool()) === 'Stack', await tool());
  await page.keyboard.press('a'); await page.waitForTimeout(150);
  await drag(); await page.waitForTimeout(900);
  check('Angle (not on the list) stays on', (await tool()) === 'Angle', await tool());

  // 6) untick Ellipse: it stays on after a measurement
  await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('gm:onepacs-pan-revert-config')); c.returnAfterTools = []; localStorage.setItem('gm:onepacs-pan-revert-config', JSON.stringify(c)); });
  await page.waitForTimeout(2600);   // settings from storage are picked up every 2 s
  await page.keyboard.press('p'); await page.waitForTimeout(1500);
  await page.keyboard.press('r'); await page.waitForTimeout(150);
  await drag(); await page.waitForTimeout(900);
  check('with Ellipse unticked, it stays on after a measurement', (await tool()) === 'Ellipse', await tool());
  check('no page errors', !h.errors.length, h.errors);
  await h.browser.close(); process.exit(summary() ? 1 : 0);
})();
