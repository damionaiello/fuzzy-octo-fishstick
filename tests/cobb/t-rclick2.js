const { open, check, summary } = require('./harness');
process.on('unhandledRejection', (e) => { console.log('FAIL', e); process.exit(2); });
(async () => {
  const h = await open({}); const { page } = h; await page.waitForTimeout(600);
  const mid = await h.at('p1', 256, 384);
  const rc = async (p) => { await page.mouse.click(p.x, p.y, { button: 'right' }); await page.waitForTimeout(500); };
  await rc(mid);
  const cb = await (await page.$('[data-ring-tool="Cobb"]')).boundingBox(); await page.mouse.click(cb.x + 30, cb.y + 30); await page.waitForTimeout(150);
  let [a, b] = await h.plateLine('p1', 1); await h.drag(a, b);
  let [c, d] = await h.plateLine('p1', 5); await h.drag(c, d);
  await page.keyboard.press('Escape'); await page.mouse.move(5, 5); await page.waitForTimeout(300);
  // cyan pixels more than 30 px from both drawn lines = dashed lines and the number
  const pts = await page.evaluate(([a, b, c, d]) => {
    const cv = document.querySelector('#p1 canvas'), r = cv.getBoundingClientRect(), k = cv.width / r.width;
    const im = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, out = [];
    const sd = (p, a, b) => { const vx = b.x - a.x, vy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy))); return Math.hypot(p.x - a.x - vx * t, p.y - a.y - vy * t); };
    for (let y = 0; y < cv.height; y += 2) for (let x = 0; x < cv.width; x += 2) { const i = (y * cv.width + x) * 4; if (im[i] < 120 && im[i + 1] > 180 && im[i + 2] > 220) { const p = { x: r.left + x / k, y: r.top + y / k }; if (sd(p, a, b) > 30 && sd(p, c, d) > 30) out.push(p); } }
    return out;
  }, [a, b, c, d]);
  console.log('cyan points away from the lines:', pts.length);
  let ok = 0; const pick = [pts[0], pts[Math.floor(pts.length / 2)], pts[pts.length - 1]];
  for (const p of pick) { await rc(p); const m = await page.evaluate(() => { const m = document.querySelector('[data-prv-cobb-menu]'); if (m) { m.remove(); return true; } return false; }); if (m) ok++; await page.keyboard.press('Escape'); await page.waitForTimeout(100); }
  check('right click on a dashed line or the number: Delete menu (3 spots)', ok === 3, ok);
  check('no page errors', h.errors.length === 0, h.errors.slice(0, 3));
  await h.browser.close(); process.exit(summary() ? 1 : 0);
})();
