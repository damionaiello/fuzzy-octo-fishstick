// v4.20.1: with the pane frame on, the point OnePacs gets for a mouse position is the point under the
// cursor. cornerstone measures from the pane's getBoundingClientRect(), which included the frame, so
// measurements landed a frame width right and down of the cursor, and "Delete" was offered only there.
// A stand-in for the viewer's Length tool uses cornerstone's own pageToPixel for drawing and hit tests.
const { open, check, summary } = require('./harness');
(async () => {
  const h = await open({ cfg: { debug: false, historyPaneBtn: false } }); const { page } = h;
  await page.addStyleTag({ content: '#grid{grid-template:minmax(0,1fr) / minmax(0,1fr) minmax(0,1fr)} .vp{min-height:0} .vp canvas{display:block}' });
  await page.evaluate(() => {
    const lines = window.__lines = []; window.__menus = [];
    window.cornerstoneTools = Object.assign(window.cornerstoneTools || {}, { getToolState: (el, t) => (t === 'length' && el.id === 'p1' ? { data: lines } : undefined) });
    const el = document.getElementById('p1'), img = (e) => cornerstone.pageToPixel(el, e.pageX, e.pageY);
    let cur = null;
    el.addEventListener('mousedown', (e) => { if (e.button === 0) { const p = img(e); cur = { visible: true, handles: { start: { ...p }, end: { ...p } } }; lines.push(cur); } });
    el.addEventListener('mousemove', (e) => { if (cur) cur.handles.end = { ...img(e) }; });
    el.addEventListener('mouseup', () => { cur = null; });
    // like cornerstoneTools: the menu opens only when the click is within a few px of the line
    el.addEventListener('contextmenu', (e) => {
      const c = cornerstone.pixelToCanvas(el, img(e));
      const hit = lines.some((l) => { const a = cornerstone.pixelToCanvas(el, l.handles.start), b = cornerstone.pixelToCanvas(el, l.handles.end), L = (b.x - a.x) ** 2 + (b.y - a.y) ** 2, t = Math.max(0, Math.min(1, ((c.x - a.x) * (b.x - a.x) + (c.y - a.y) * (b.y - a.y)) / L)); return Math.hypot(c.x - a.x - t * (b.x - a.x), c.y - a.y - t * (b.y - a.y)) <= 5; });
      window.__menus.push(hit); e.preventDefault();
    });
  });
  await page.waitForTimeout(3500);
  const area = () => page.evaluate(() => { const el = document.getElementById('p1'), c = el.querySelector('canvas').getBoundingClientRect(), r = el.getBoundingClientRect(), o = Element.prototype.getBoundingClientRect.call(el); return { border: getComputedStyle(el).borderTopWidth, c: [c.left, c.top], r: [r.left, r.top, r.width, r.height], o: [o.left, o.top], cw: c.width, ch: c.height }; });
  const setNum = (label, v) => page.evaluate(([label, v]) => {
    const r = [...document.querySelectorAll('input[type=number]')].find((n) => { for (let e = n, k = 0; e && k < 5; e = e.parentElement, k++) if (e.textContent.includes(label)) return e.querySelectorAll('input[type=number]').length === 1; return false; });
    if (!r) return false; r.value = v; r.dispatchEvent(new Event('change')); return true;
  }, [label, v]);
  const tryPane = async (name, border) => {
    const g = await area();
    check(name + ': the frame is ' + border, g.border === border, g);
    const a = { x: Math.round(g.c[0] + g.cw * 0.35), y: Math.round(g.c[1] + g.ch * 0.6) }, b = { x: Math.round(g.c[0] + g.cw * 0.6), y: Math.round(g.c[1] + g.ch * 0.4) };   // slopes across the offset, not along it
    await page.evaluate(() => { window.__lines.length = 0; window.__menus.length = 0; });
    await h.drag(a, b);
    const off = await page.evaluate(([a, b]) => { const el = document.getElementById('p1'), c = el.querySelector('canvas').getBoundingClientRect(), l = window.__lines[0]; if (!l) return null; const s = (p) => { const q = cornerstone.pixelToCanvas(el, p); return { x: c.left + q.x, y: c.top + q.y }; }, S = s(l.handles.start), E = s(l.handles.end); return [S.x - a.x, S.y - a.y, E.x - b.x, E.y - b.y].map((v) => Math.round(v * 10) / 10); }, [a, b]);
    check(name + ': both ends of the line are drawn under the cursor', off && off.every((v) => Math.abs(v) <= 1), off);
    // aim at the line where it is DRAWN, as a person does
    const m = { x: (a.x + b.x + off[0] + off[2]) / 2, y: (a.y + b.y + off[1] + off[3]) / 2 }, k = Math.hypot(b.x - a.x, b.y - a.y), n = { x: -(b.y - a.y) / k, y: (b.x - a.x) / k };
    // straight on the line, then within the 20 px halo on either side of it
    for (const d of [0, 12, -12]) {
      await page.evaluate(() => { window.__menus.length = 0; });
      await page.mouse.click(m.x + n.x * d, m.y + n.y * d, { button: 'right' }); await page.waitForTimeout(700);
      const r = await page.evaluate(() => window.__menus);
      check(name + ': a right click ' + (d ? Math.abs(d) + ' px ' + (d > 0 ? 'below' : 'above') : 'on') + ' the line reaches it', r.length > 0 && r[r.length - 1] === true, r);
    }
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  };
  await tryPane('fading frame', '15px');
  await page.mouse.click(5, 20);
  await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(400);
  await page.keyboard.type('fade to black'); await page.waitForTimeout(500);
  check('the fade setting is in the panel', await setNum('Frame fade to black', 0));
  await page.waitForTimeout(1300);
  await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(400);
  await tryPane('plain line', '3px');
  await h.browser.close();

  const h2 = await open({ cfg: { debug: false, paneBorders: false } });
  await h2.page.waitForTimeout(2500);
  check('frame off: the pane is left alone', await h2.page.evaluate(() => !Object.prototype.hasOwnProperty.call(document.getElementById('p1'), 'getBoundingClientRect')));
  check('no page errors', h.errors.concat(h2.errors).length === 0, h.errors.concat(h2.errors));
  await h2.browser.close();
  process.exit(summary() ? 1 : 0);
})();
