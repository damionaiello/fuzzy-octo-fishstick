// v4.22.0: neighboring pane frames never touch: OnePacs's own 1 px line round each pane is black, so there
// is black between a blue and a purple frame (it used to carry the frame color). p1 = current, p2 = prior.
const { open, check, summary } = require('./harness');
(async () => {
  const h = await open({ cfg: { debug: false } }); const { page } = h;
  // As in the real viewer: each pane sits in a box with its own 1 px line. The split is set per case.
  await page.addStyleTag({ content: '#grid{display:block;position:relative} .box{position:absolute;top:0;height:600px;box-sizing:border-box;border:1px solid #2c3e48} .box .vp{width:100%;height:100%;border:0;box-sizing:border-box} .vp canvas{display:block}' });
  await page.evaluate(() => {
    const uid = { 'mock://spine/1': '1.2.3.1', 'mock://spine/2': '1.2.3.2' };
    cornerstone.metaData.addProvider((t, id) => t === 'generalStudyModule' && uid[id] ? { studyInstanceUID: uid[id] } : undefined);
    window.OHIF.viewer = { Studies: { all: () => [{ studyInstanceUid: '1.2.3.1', studyDate: '20261219' }, { studyInstanceUid: '1.2.3.2', studyDate: '20250103' }] } };
    for (const id of ['p1', 'p2']) { const el = document.getElementById(id), b = document.createElement('div'); b.className = 'box'; b.id = 'b' + id; el.before(b); b.appendChild(el); }
    window.__split = (x) => { const a = document.getElementById('bp1').style, b = document.getElementById('bp2').style; a.left = '0px'; a.width = x + 'px'; b.left = x + 'px'; b.width = x + 'px'; for (const id of ['p1', 'p2']) cornerstone.resize(document.getElementById(id), true); };
    window.__split(500);
  });
  await page.waitForTimeout(3500);
  const row = async (x) => {
    const b = await page.screenshot({ clip: { x: x - 8, y: 344, width: 16, height: 1 } });
    return page.evaluate(async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = 1; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, i.width, 1).data, o = []; for (let k = 0; k < d.length; k += 4) o.push([d[k], d[k + 1], d[k + 2]]); return o; }, b.toString('base64'));
  };
  const black = (c) => c[0] + c[1] + c[2] < 12, strong = (c) => Math.max(...c) > 200;
  for (const x of [500, 500.25, 500.5, 500.75]) {
    await page.evaluate((x) => window.__split(x), x); await page.waitForTimeout(1300);
    const r = await row(500), l = r.findIndex(strong), e = r.length - 1 - [...r].reverse().findIndex(strong), mid = r.slice(l, e + 1), n = mid.filter(black).length;
    check('panes meeting at ' + x + ' px: 1 or 2 px of pure black between blue and purple', n >= 1 && n <= 2, r);
    check('   the frame lines on both sides are still there', r.slice(0, 8).filter(strong).length >= 2 && r.slice(8).filter(strong).length >= 2, r);
    if (process.env.V) console.log('   ' + x, JSON.stringify(mid));
  }
  // The gap must not move the mouse aim: a click lands on the image point drawn under it.
  const aim = await page.evaluate(() => ['p1', 'p2'].map((id) => {
    const el = document.getElementById(id), r = Element.prototype.getBoundingClientRect.call(el.querySelector('canvas'));
    const p = cornerstone.pageToPixel(el, r.left + 200, r.top + 150), c = cornerstone.pixelToCanvas(el, p);
    return [c.x - 200, c.y - 150].map((v) => Math.round(v * 100) / 100);
  }));
  check('mouse aim is exact in both panes', aim.flat().every((v) => Math.abs(v) < 0.6), aim);
  // Half a pixel off the screen grid (as measured in the radiologist's screenshot, where the two colors mixed
  // in one shared pixel): that pixel is now black.
  await page.evaluate(() => { window.__split(500); document.getElementById('grid').style.transform = 'translateX(0.5px)'; }); await page.waitForTimeout(1300);
  const hr = await row(500);
  if (process.env.V) console.log('   half pixel', JSON.stringify(hr));
  check('half a pixel off the grid: still black between them', hr.some((c, i) => i > 3 && i < 12 && black(c)), hr);
  // frames off: OnePacs's own line color comes back
  await page.mouse.click(5, 20); await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(400);
  await page.keyboard.type('colored frame'); await page.waitForTimeout(500);
  const off = await page.evaluate(() => { const i = [...document.querySelectorAll('button.prv-sw')].find((n) => { for (let e = n, k = 0; e && k < 5; e = e.parentElement, k++) if (e.textContent.includes('Colored frame')) return e.querySelectorAll('button.prv-sw').length === 1; return false; }); if (!i) return false; i.click(); return true; });
  await page.waitForTimeout(1300);
  check('frames off: OnePacs’s own line is back', off && (await page.evaluate(() => getComputedStyle(document.getElementById('bp1')).borderTopColor)) === 'rgb(44, 62, 72)', off);
  check('no page errors', h.errors.length === 0, h.errors);
  await h.browser.close();
  process.exit(summary() ? 1 : 0);
})();
