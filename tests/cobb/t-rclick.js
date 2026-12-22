const { open, check, summary } = require('./harness');
process.on('unhandledRejection', (e) => { console.log('FAIL', e); process.exit(2); });
(async () => {
  const h = await open({});
  const { page } = h;
  await page.waitForTimeout(2500);   // the pane frame has settled (it resizes the image once, about 1 s in)
  const mid = await h.at('p1', 256, 384);
  const menu = () => page.evaluate(() => { const m = document.querySelector('[data-prv-cobb-menu]'); return m ? [...m.querySelectorAll('button')].map((x) => x.textContent) : null; });
  const ring = async () => !!(await page.$('[data-ring-tool]'));
  const closeAll = async () => { await page.keyboard.press('Escape'); await page.mouse.move(5, 5); await page.evaluate(() => { const m = document.querySelector('[data-prv-cobb-menu]'); if (m) m.remove(); }); await page.waitForTimeout(100); };
  const rc = async (p) => { await page.mouse.click(p.x, p.y, { button: 'right' }); await page.waitForTimeout(500); };
  await rc(mid);
  const cb = await (await page.$('[data-ring-tool="Cobb"]')).boundingBox(); await page.mouse.click(cb.x + 30, cb.y + 30); await page.waitForTimeout(150);
  let [a, b] = await h.plateLine('p1', 1); await h.drag(a, b);
  let [c, d] = await h.plateLine('p1', 5); await h.drag(c, d);
  const m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  // tool still on (chain). 15 px off the line
  await rc({ x: m1.x, y: m1.y - 15 });
  check('tool on, 15 px off a line: Delete menu', !!(await menu()), await menu()); check('no ring', !(await ring()));
  await closeAll();
  // on the number
  const box = await page.evaluate(() => { const el = document.getElementById('p1'); const r = el.querySelector('canvas').getBoundingClientRect(); return { l: r.left, t: r.top, k: el.querySelector('canvas').width / r.width }; });
  const g = await page.evaluate(() => window.__cobbG ? window.__cobbG() : null);
  // a click starts a line that follows the mouse; a right click drops it
  await page.mouse.click(mid.x + 150, mid.y + 150); await page.mouse.move(mid.x + 180, mid.y + 200, { steps: 4 });
  await rc({ x: mid.x + 180, y: mid.y + 200 });
  check('right click while a line follows the mouse: no ring', !(await ring()));
  await page.mouse.move(mid.x + 100, mid.y + 220, { steps: 4 }); await page.mouse.click(mid.x + 100, mid.y + 220); await page.waitForTimeout(100);
  let rep = await h.cobb(); check('the unfinished line was dropped (still 1 pair)', /pairs 1: /.test(rep), rep);
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);   // tool off
  await page.keyboard.press('Escape');
  // tool off: far away still gives the ring
  await rc({ x: mid.x + 200, y: mid.y + 230 });
  check('far from any line: the ring', await ring()); await closeAll();
  // on a dashed line: halfway between the facing ends area. scan for menu along the dashed perpendicular from end b
  await page.screenshot({ path: 'shots/rclick.png' });
  await rc({ x: m1.x, y: m1.y + 18 });
  check('tool off, 18 px off a line: Delete menu', !!(await menu()), await menu()); await closeAll();
  console.log('errors:', h.errors.slice(0, 4)); check('no page errors', h.errors.length === 0);
  await h.browser.close(); process.exit(summary() ? 1 : 0);
})();
