// v4.2.0: one setting sends EVERY measuring tool and Free rotate back to the default tool when let go
// (Dec 18, owner). Same mock as t-ellipse.js. Angle needs a drag then a click (or three clicks), Probe
// one click, Polygon a click back on its first point; Cobb ends after its pair; Free rotate after a turn.
const { open, check, summary } = require('./harness');
(async () => {
  const user = { defaultTool: 'ESC', wwwc: 'W', pan: 'P', zoom: 'Z', stackScroll: 'S', length: 'D', angle: 'A', ellipticalRoi: 'R', rectangleRoi: 'G', dragProbe: 'J', rotateR: '', rotateL: '', invert: 'I' };
  const h = await open({ user, cfg: { debug: false, allToolsReturn: true } }); const { page } = h;
  await page.evaluate(() => {
    for (const id of ['p1', 'p2']) document.getElementById(id).addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    document.getElementById('bar').insertAdjacentHTML('afterbegin', '<span id="lt">Pan</span><span id="rt">Zoom</span>');
    const TOOL = { pan: 'Pan', zoom: 'Zoom', wwwc: 'W/L', stackScroll: 'Stack', length: 'Length', angle: 'Angle', ellipticalRoi: 'Ellipse', rectangleRoi: 'Rectangle', dragProbe: 'Probe', defaultTool: 'Pan' };
    const run = OHIF.commands.run.bind(OHIF.commands);
    OHIF.commands.run = (id) => { run(id); if (TOOL[id]) document.getElementById('lt').textContent = TOOL[id]; };
  });
  await page.waitForTimeout(4800);
  const tool = () => page.evaluate(() => document.getElementById('lt').textContent);
  const setLabel = (t) => page.evaluate((t) => { document.getElementById('lt').textContent = t; }, t);
  const P = async (x, y) => h.at('p1', x, y);
  const a = await P(150, 300), b = await P(330, 420), c = await P(200, 200), d = await P(300, 250);
  const drag = async (p = a, q = b) => { await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(q.x, q.y, { steps: 5 }); await page.mouse.up(); };
  const click = async (p) => { await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(120); };
  const settle = () => page.waitForTimeout(900);
  await setLabel('Pan'); await page.waitForTimeout(1300); await page.mouse.click(c.x, c.y);

  for (const [k, nm] of [['', 'Rectangle'], ['r', 'Ellipse'], ['d', 'Length']]) {
    if (k) await page.keyboard.press(k); else await setLabel(nm);   // Rectangle picked in the toolbar
    await page.waitForTimeout(150);
    check(nm + ' on', (await tool()) === nm, await tool());
    await drag(); await settle();
    check(nm + ': one drag goes back to Pan', (await tool()) === 'Pan', await tool());
  }
  // Angle: the first arm alone must not switch back
  await page.keyboard.press('a'); await page.waitForTimeout(150);
  await drag(); await settle();
  check('Angle: the first arm (a drag) keeps Angle', (await tool()) === 'Angle', await tool());
  await click(c); await settle();
  check('Angle: the closing click goes back to Pan', (await tool()) === 'Pan', await tool());
  await page.keyboard.press('a'); await page.waitForTimeout(150);
  await click(a); await click(b); await settle();
  check('Angle by clicks: two clicks keep Angle', (await tool()) === 'Angle', await tool());
  await click(c); await settle();
  check('Angle by clicks: the third click goes back', (await tool()) === 'Pan', await tool());
  // Probe: one click
  await setLabel('Probe'); await page.waitForTimeout(150);
  await click(c); await settle();
  check('Probe: one click goes back', (await tool()) === 'Pan', await tool());
  // Polygon (picked in the toolbar): back only when closed on its first point
  await setLabel('Polygon'); await page.waitForTimeout(150);
  await click(a); await click(b); await click(d); await settle();
  check('Polygon: three points keep Polygon', (await tool()) === 'Polygon', await tool());
  await click(a); await settle();
  check('Polygon: a click back on the first point goes back', (await tool()) === 'Pan', await tool());
  // Cobb: off after its pair
  await page.keyboard.press('c'); await page.waitForTimeout(200);
  const cobb = () => page.evaluate(() => document.documentElement.getAttribute('data-prv-cobb'));
  check('Cobb on', (await cobb()) !== null, await cobb());
  let [l1, l2] = await h.plateLine('p1', 1); await h.drag(l1, l2);
  check('Cobb: one line keeps it on', (await cobb()) !== null);
  [l1, l2] = await h.plateLine('p1', 5); await h.drag(l1, l2); await page.waitForTimeout(200);
  check('Cobb: off after the pair', (await cobb()) === null, await cobb());
  // Free rotate: off after one turn
  const rotOn = () => page.evaluate(() => document.documentElement.hasAttribute('data-prv-rotate'));
  await page.keyboard.press('t'); await page.waitForTimeout(150);
  check('Free rotate on', await rotOn());
  await click(c);
  check('Free rotate: a click without a turn keeps it on', await rotOn());
  await drag(a, d); await page.waitForTimeout(200);
  check('Free rotate: off after one turn', !(await rotOn()));
  check('… and OnePacs\'s left tool is still Pan', (await tool()) === 'Pan', await tool());

  // switch off: Angle and Free rotate stay
  await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('gm:onepacs-pan-revert-config')); c.allToolsReturn = false; localStorage.setItem('gm:onepacs-pan-revert-config', JSON.stringify(c)); });
  await page.waitForTimeout(2600);
  await page.keyboard.press('a'); await page.waitForTimeout(150);
  await drag(); await click(c); await settle();
  check('setting off: Angle stays on', (await tool()) === 'Angle', await tool());
  await page.keyboard.press('p'); await page.waitForTimeout(150);
  await page.keyboard.press('t'); await page.waitForTimeout(150);
  await drag(a, d); await page.waitForTimeout(200);
  check('setting off: Free rotate stays on', await rotOn());
  await page.keyboard.press('Escape'); await page.waitForTimeout(1300);   // Pan held long enough to be his default again
  await page.keyboard.press('r'); await page.waitForTimeout(150);
  await drag(); await settle();
  check('setting off: Ellipse (ticked) still goes back', (await tool()) === 'Pan', await tool());
  check('no page errors', !h.errors.length, h.errors);
  await h.browser.close(); process.exit(summary() ? 1 : 0);
})();
