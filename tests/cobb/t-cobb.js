const { open, check, summary } = require('./harness');
(async () => {
  const h = await open({});
  const { page } = h;
  await page.waitForTimeout(600);
  const attr = () => page.evaluate(() => document.documentElement.getAttribute('data-prv-cobb'));
  const ran = () => page.evaluate(() => window.__ran.slice());
  // the mouse lands on whole screen pixels, so a drawn line is within about 0.3 degrees of the endplate
  const near = (rep, pane, want) => { const m = new RegExp('pane ' + pane + ': .*pairs ' + want.length + ': (.*)').exec(rep); if (!m) return false; const got = m[1].split(', ').map((x) => parseFloat(x.replace('Cobb ', ''))); return got.length === want.length && got.every((g, i) => Math.abs(g - want[i]) <= 0.35); };
  // 1. C is Cine in this user's list: the key stays with OnePacs, and the user is told
  const mid = await h.at('p1', 256, 384);
  await page.mouse.move(mid.x, mid.y);
  await page.keyboard.press('c'); await page.waitForTimeout(200);
  check('C with Cine on C: Cobb stays off', (await attr()) === null);
  check('C with Cine on C: OnePacs ran Cine', (await ran()).includes('toggleCinePlay'), await ran());
  check('C: a hint is shown', (await h.toasts()).some((t) => /Toggle CINE Play.*does not start Cobb/s.test(t)), await h.toasts());
  // 2. pick Cobb from the ring
  await page.mouse.click(mid.x, mid.y, { button: 'right' }); await page.waitForTimeout(500);
  const ringTools = await page.evaluate(() => [...document.querySelectorAll('[data-ring-tool]')].map((b) => b.getAttribute('data-ring-tool')));
  check('ring lists Cobb after Angle', ringTools.indexOf('Cobb') === ringTools.indexOf('Angle') + 1 && ringTools.includes('Cobb'), ringTools);
  await page.screenshot({ path: 'shots/ring.png' });
  const cb = await page.$('[data-ring-tool="Cobb"]'); const bb = await cb.boundingBox();
  await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.waitForTimeout(200);
  check('ring pick turns Cobb on', (await attr()) === 'on', await attr());
  // 3. two lines along endplates 1 (20 deg) and 5 (-16 deg): 36.0
  let [a, b] = await h.plateLine('p1', 1); await h.drag(a, b);
  let rep = await h.cobb(); check('one line: no pair yet', /pane 1: .*pairs 0/.test(rep), rep);
  [a, b] = await h.plateLine('p1', 5); await h.drag(a, b);
  rep = await h.cobb(); check('two lines: Cobb 36 (within 0.35)', near(rep, 1, [36]), rep);
  // 4. the tool stays on: a third line (plate 7, +8 deg) is measured against the second: 24.0
  check('still on after the pair (chain)', (await attr()) !== null, await attr());
  [a, b] = await h.plateLine('p1', 7); await h.drag(a, b);
  rep = await h.cobb(); check('third line: second curve Cobb 24', near(rep, 1, [36, 24]), rep);
  await page.mouse.move(mid.x + 250, mid.y); await page.waitForTimeout(100);
  await page.screenshot({ path: 'shots/cobb-two-curves.png' });
  // 5. Esc ends it and does not reach OnePacs
  const before = (await ran()).length;
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  check('Esc ends Cobb', (await attr()) === null);
  check('that Esc did not reach OnePacs (Default Tool)', (await ran()).length === before, await ran());
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  check('the next Esc reaches OnePacs as usual', (await ran()).slice(-1)[0] === 'defaultTool', await ran());
  // 6. lines stay and follow zoom / rotate / flip (they are kept in image pixels)
  await page.evaluate(() => { const el = document.getElementById('p1'), v = cornerstone.getViewport(el); v.rotation = 90; v.hflip = true; v.scale *= 0.8; cornerstone.setViewport(el, v); });
  await page.waitForTimeout(200);
  rep = await h.cobb(); const repBefore = rep.split('\n')[1].replace(/.*pairs/, ''); check('rotate + flip + zoom: same numbers', near(rep, 1, [36, 24]) && (await h.cobb()).split('\n')[1].replace(/.*pairs/, '') === repBefore, rep);
  await page.screenshot({ path: 'shots/cobb-rotated-flipped.png' });
  // 7. with the tool off, a line end can still be dragged: the number follows
  const p5 = h.plates[5]; const e0 = await h.at('p1', p5.x2, p5.y2), e1 = await h.at('p1', p5.x2, p5.y2 + 40);
  await page.mouse.move(e0.x, e0.y); await page.waitForTimeout(120);
  check('hover on a line end: grab cursor', (await attr()) === 'grab', await attr());
  await h.drag(e0, e1);
  rep = await h.cobb(); check('dragging an end changes both pairs that share the line', !near(rep, 1, [36, 24]) && /pairs 2/.test(rep), rep);
  await page.evaluate(() => { const el = document.getElementById('p1'), v = cornerstone.getViewport(el); v.rotation = 0; v.hflip = false; cornerstone.setViewport(el, v); });
  await page.waitForTimeout(150);
  // 8. right click on a line: our Delete menu, not the ring
  const p1 = h.plates[1]; const m1 = await h.at('p1', (p1.x1 + p1.x2) / 2, (p1.y1 + p1.y2) / 2);
  await page.mouse.click(m1.x, m1.y, { button: 'right' }); await page.waitForTimeout(500);
  const menu = await page.evaluate(() => { const m = document.querySelector('[data-prv-cobb-menu]'); return m ? [...m.querySelectorAll('button')].map((x) => x.textContent) : null; });
  check('right click on a line: Delete menu', !!menu && menu[0] === 'Delete Cobb angle', menu);
  check('and no ring', !(await page.$('[data-ring-tool]')));
  await page.screenshot({ path: 'shots/cobb-delete-menu.png' });
  const mb = await (await page.$('[data-prv-cobb-menu] button')).boundingBox();
  await page.mouse.click(mb.x + 20, mb.y + 8); await page.waitForTimeout(200);
  rep = await h.cobb(); check('Delete removes that pair only', /pairs 1: /.test(rep), rep);
  // 9. Delete key on the line under the mouse
  const p7 = h.plates[7]; const m7 = await h.at('p1', (p7.x1 + p7.x2) / 2, (p7.y1 + p7.y2) / 2);
  await page.mouse.move(m7.x - 3, m7.y); await page.mouse.move(m7.x, m7.y); await page.waitForTimeout(150);
  await page.keyboard.press('Delete'); await page.waitForTimeout(150);
  rep = await h.cobb(); check('Delete key removes the pair under the mouse', /images with lines: 0/.test(rep), rep);
  // 10. a right click away from any line still opens the ring
  await page.mouse.click(mid.x + 200, mid.y + 200, { button: 'right' }); await page.waitForTimeout(500);
  check('right click elsewhere: the ring', !!(await page.$('[data-ring-tool]')));
  await page.keyboard.press('Escape');
  // 11. click, move, click also draws a line; the other pane is its own image
  await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('gm:onepacs-pan-revert-config') || '{}'); });
  await page.mouse.click(mid.x, mid.y, { button: 'right' }); await page.waitForTimeout(500);
  const cb2 = await (await page.$('[data-ring-tool="Cobb"]')).boundingBox(); await page.mouse.click(cb2.x + 30, cb2.y + 30); await page.waitForTimeout(150);
  let [c1, c2] = await h.plateLine('p2', 3);
  await page.mouse.click(c1.x, c1.y); await page.mouse.move(c2.x, c2.y, { steps: 5 }); await page.mouse.click(c2.x, c2.y); await page.waitForTimeout(100);
  [c1, c2] = await h.plateLine('p2', 4);
  await page.mouse.click(c1.x, c1.y); await page.mouse.move(c2.x, c2.y, { steps: 5 }); await page.mouse.click(c2.x, c2.y); await page.waitForTimeout(100);
  rep = await h.cobb(); check('click-move-click on pane 2: Cobb 10 (0 and -10 deg)', near(rep, 2, [10]), rep);
  // 12. double-click ends a chain
  await page.mouse.dblclick(c2.x + 60, c2.y + 120); await page.waitForTimeout(200);
  check('double-click ends the chain', (await attr()) === null, await attr());
  console.log('errors:', h.errors.slice(0, 6));
  check('no page errors', h.errors.length === 0, h.errors.slice(0, 3));
  await h.browser.close(); process.exit(summary() ? 1 : 0);
})();
