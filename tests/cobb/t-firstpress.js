// v3.91.0: OnePacs shortcuts work on the first press (Dec 18 feedback: "D for Length took several presses").
// The mock gets what the real viewer has and the plain mock lacks: image tools that cancel the mouse press
// (cornerstoneTools pauseEvent), a checkbox and a dropdown in the toolbar, and a tool label that follows
// OnePacs's tool commands. The user's own list here has D = Length (as the radiologist's does).
const { open, check, summary } = require('./harness');
(async () => {
  const user = { defaultTool: 'ESC', wwwc: 'W', pan: 'P', zoom: 'Z', stackScroll: 'S', length: 'D', angle: 'A', invert: 'I', toggleCinePlay: 'C', clearTools: 'Q' };
  const h = await open({ user, cfg: { debug: false } }); const { page } = h;
  await page.evaluate(() => {
    for (const id of ['p1', 'p2']) document.getElementById(id).addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    const bar = document.getElementById('bar');
    bar.insertAdjacentHTML('afterbegin', '<span id="lt">Pan</span><span id="rt">Zoom</span>');
    bar.insertAdjacentHTML('beforeend', '<label><input type="checkbox" id="cb"> Sync</label><select id="sel"><option>1x1</option><option>2x2</option></select><input type="range" id="rng"><input type="text" id="txt" style="width:80px">');
    const TOOL = { pan: 'Pan', zoom: 'Zoom', wwwc: 'W/L', stackScroll: 'Stack', length: 'Length', angle: 'Angle', defaultTool: 'Pan' };
    const run = OHIF.commands.run.bind(OHIF.commands);
    OHIF.commands.run = (id) => { run(id); if (TOOL[id]) document.getElementById('lt').textContent = TOOL[id]; };
  });
  await page.waitForTimeout(4800);   // the script reads the user's list (two looks, 2 s apart)
  const runs = () => page.evaluate(() => window.__ran.slice());
  const clear = () => page.evaluate(() => { window.__ran.length = 0; });
  const tool = () => page.evaluate(() => document.getElementById('lt').textContent);
  const focusOn = () => page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName));
  const mid = await h.at('p1', 256, 384), mid2 = await h.at('p2', 256, 300);
  check('the script follows the user list: Length = D', ((await h.cfg()).toolHotkeys.Length || {}).key === 'd', (await h.cfg()).toolHotkeys.Length);

  // ---- 1) a focused control, then a click on the image, then the key --------------------------
  for (const [sel, nm] of [['#cb', 'checkbox'], ['#sel', 'dropdown'], ['#rng', 'slider']]) {
    await page.click(sel); if (sel === '#sel') await page.keyboard.press('Escape');
    await page.evaluate(() => { document.getElementById('lt').textContent = 'Pan'; });
    await page.mouse.click(mid.x, mid.y); await clear();
    check('after clicking the ' + nm + ' and then the image, the keyboard is back on the page', (await focusOn()) === 'BODY', await focusOn());
    await page.keyboard.press('d'); await page.waitForTimeout(80);
    check('… and D picks Length on the first press (once)', JSON.stringify(await runs()) === '["length"]' && (await tool()) === 'Length', await runs());
  }
  // ---- 1b) a control has the keyboard and no image was clicked: a letter key still reaches OnePacs ----
  await page.focus('#cb'); await clear();
  const cbBefore = await page.evaluate(() => document.getElementById('cb').checked);
  await page.keyboard.press('z'); await page.waitForTimeout(80);
  check('Z on a focused checkbox still runs Zoom (once)', JSON.stringify(await runs()) === '["zoom"]', await runs());
  check('… and the checkbox did not toggle', (await page.evaluate(() => document.getElementById('cb').checked)) === cbBefore);
  await page.focus('#sel'); await clear();
  const selBefore = await page.evaluate(() => document.getElementById('sel').selectedIndex);
  await page.keyboard.press('a'); await page.waitForTimeout(80);
  check('A on a focused dropdown runs Angle', JSON.stringify(await runs()) === '["angle"]', await runs());
  check('… and leaves the dropdown as it was', (await page.evaluate(() => document.getElementById('sel').selectedIndex)) === selBefore);
  await page.focus('#sel'); await clear();
  await page.keyboard.press('ArrowDown'); await page.waitForTimeout(80);
  check('an arrow key on a focused dropdown stays with the dropdown', (await runs()).length === 0, await runs());

  // ---- 2) typing in a text box is never touched ----------------------------------------------
  await page.click('#txt'); await clear();
  await page.keyboard.type('daz'); await page.waitForTimeout(80);
  check('letters typed in a text box stay text (no OnePacs command)', (await runs()).length === 0 && (await page.evaluate(() => document.getElementById('txt').value)) === 'daz', [await runs(), await page.evaluate(() => document.getElementById('txt').value)]);
  await page.mouse.click(mid.x, mid.y); await clear();
  await page.keyboard.press('d'); await page.waitForTimeout(80);
  check('after the text box, an image click and D picks Length', JSON.stringify(await runs()) === '["length"]', await runs());

  // ---- 3) the ⚙ panel: a switch clicked in it, then the image ---------------------------------
  await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(400);
  await page.mouse.move(5, 5);
  const boxed = await page.evaluate(() => { const b = document.querySelector('[data-prv-panel] button.prv-sw'); if (!b) return false; b.focus(); return document.activeElement === b; });
  check('a ⚙ panel switch has the keyboard', boxed);
  await clear(); await page.keyboard.press('d'); await page.waitForTimeout(80);
  check('… a key typed there (pointer over the panel) stays in the panel', (await runs()).length === 0, await runs());
  await page.mouse.click(mid2.x, mid2.y); await clear();
  await page.keyboard.press('d'); await page.waitForTimeout(80);
  check('… after a click on an image, D picks Length with the panel still open', JSON.stringify(await runs()) === '["length"]', await runs());
  await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(200);

  // ---- 4) a tool key right after a measurement is not undone by the switch back --------------
  const a = await h.at('p1', 150, 300), b = await h.at('p1', 330, 420);
  const measure = async () => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up(); };
  await page.evaluate(() => { document.getElementById('lt').textContent = 'Pan'; }); await page.waitForTimeout(1300);   // Pan noted as his default
  await page.keyboard.press('d'); await page.waitForTimeout(100);
  check('D: Length on', (await tool()) === 'Length');
  // The switch back runs on the script's own clock, so wait for it (up to 4 s), not a fixed time.
  const toolBecomes = async (name, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 4000)) { if ((await tool()) === name) return true; await page.waitForTimeout(60); } return false; };
  await measure(); await toolBecomes('Pan');
  check('a measurement still goes back to Pan by itself', (await tool()) === 'Pan', await tool());
  await page.keyboard.press('d'); await page.waitForTimeout(100);
  await measure(); await page.waitForTimeout(40); await page.keyboard.press('d'); await page.waitForTimeout(900);
  check('D pressed right after a measurement keeps Length (no switch back over it)', (await tool()) === 'Length', await tool());
  await measure(); await page.waitForTimeout(40); await page.keyboard.press('z'); await page.waitForTimeout(900);
  check('Z pressed right after a measurement gives Zoom', (await tool()) === 'Zoom', await tool());
  await page.keyboard.press('d'); await page.waitForTimeout(100);
  await measure(); await page.waitForTimeout(40); await page.keyboard.press('i'); await toolBecomes('Pan');
  check('a non-tool key (I = invert) does not stop the switch back', (await tool()) === 'Pan', await tool());

  // ---- 5) the switch can be turned off, and the key check reports it ---------------------------
  const rep = await page.evaluate(() => window.__panRevertKeys());
  check('the key check reports first-press keys', /First-press keys \(v3\.91\): on .*taken back on image click [1-9].*from a control [1-9].*cancelled by a key [1-9]/.test(rep), rep.split('\n').slice(-1)[0]);
  await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('gm:onepacs-pan-revert-config')); c.keyRescue = false; localStorage.setItem('gm:onepacs-pan-revert-config', JSON.stringify(c)); });
  await page.waitForTimeout(2600);   // settings from storage are picked up every 2 s
  await page.click('#cb'); await page.mouse.click(mid.x, mid.y); await clear();
  await page.keyboard.press('d'); await page.waitForTimeout(80);
  check('with the setting off, the old behavior is back (key lost on the checkbox)', (await runs()).length === 0 && (await focusOn()) === 'cb', [await runs(), await focusOn()]);
  check('no page errors', !h.errors.length, h.errors);
  await h.browser.close(); process.exit(summary() ? 1 : 0);
})();
