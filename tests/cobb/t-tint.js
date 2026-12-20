// v4.7.0: a subdued tint in the empty space around the image, so a prior pane is obvious (owner, Dec 20:
// "how easily I missed that I had a prior in my main/top-left window"). Only the space OUTSIDE the
// image's own rectangle is tinted; image pixels never change. ⚙ "Tinted background": priors only
// (default), current only, both, off. Here p1 holds the current study and p2 a prior.
const { open, check, summary } = require('./harness');
(async () => {
  const h = await open({ cfg: { debug: false } }); const { page } = h;
  await page.evaluate(() => {
    const uid = { 'mock://spine/1': '1.2.3.1', 'mock://spine/2': '1.2.3.2' };
    cornerstone.metaData.addProvider((type, id) => type === 'generalStudyModule' && uid[id] ? { studyInstanceUID: uid[id], studyDate: id.endsWith('1') ? '20261219' : '20250103' } : undefined);
    window.OHIF.viewer = { Studies: { all: () => [{ studyInstanceUid: '1.2.3.1', studyDate: '20261219', studyDescription: 'XR SPINE' }, { studyInstanceUid: '1.2.3.2', studyDate: '20250103', studyDescription: 'XR SPINE' }] } };
  });
  await page.waitForTimeout(3500);
  const tint = () => page.evaluate(() => window.__panRevertTint());
  let t = await tint();
  check('default: one tint layer, on the prior pane only', t.length === 1 && t[0].pane === 'p2' && t[0].kind === 'prior', t);
  check('prior tint is the subdued subdued purple', t[0] && t[0].color === '#352a4d', t[0] && t[0].color);
  // the layer sits exactly over the canvas and is cut out where the image is
  const geo = await page.evaluate(() => {
    const el = document.getElementById('p2'), d = el.querySelector('[data-prv-tint]'), cv = el.querySelector('canvas');
    const a = d.getBoundingClientRect(), b = cv.getBoundingClientRect();
    return { dx: a.left - b.left, dy: a.top - b.top, dw: a.width - b.width, dh: a.height - b.height, pe: getComputedStyle(d).pointerEvents, blend: getComputedStyle(d).mixBlendMode, after: d.previousElementSibling === cv };
  });
  check('the layer covers the canvas exactly', Math.abs(geo.dx) < 1 && Math.abs(geo.dy) < 1 && Math.abs(geo.dw) < 1 && Math.abs(geo.dh) < 1, geo);
  check('the layer never takes clicks and only lightens black', geo.pe === 'none' && geo.blend === 'lighten' && geo.after, geo);
  // pixels: the black margin of the prior is tinted, the image and the current pane are not
  const px = async (pane, ix, iy, outside) => {
    const p = await page.evaluate(([pane, ix, iy, outside]) => {
      const el = document.getElementById(pane), en = cornerstone.getEnabledElement(el), r = en.canvas.getBoundingClientRect();
      const c = cornerstone.pixelToCanvas(el, { x: ix, y: iy });
      return { x: r.left + c.x * r.width / en.canvas.width + (outside || 0), y: r.top + c.y * r.height / en.canvas.height };
    }, [pane, ix, iy, outside]);
    const b = await page.screenshot({ clip: { x: Math.round(p.x), y: Math.round(p.y), width: 1, height: 1 } });
    const raw = await page.evaluate(async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); }, b.toString('base64'));
    return raw;
  };
  const near = (a, b, tol = 3) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
  const outP = await px('p2', 0, 384, -20), inP = await px('p2', 20, 384), outC = await px('p1', 0, 384, -20), inC = await px('p1', 20, 384);
  check('prior pane: the empty space beside the image is subdued purple', near(outP, [0x35, 0x2a, 0x4d]), outP);
  check('prior pane: the image\u2019s own dark pixels are unchanged', near(inP, [0x16, 0x16, 0x16]), inP);
  check('current pane: no tint by default', near(outC, [0, 0, 0]) && near(inC, [0x16, 0x16, 0x16]), { outC, inC });
  // follows zoom and pan on the next render
  await page.evaluate(() => { const el = document.getElementById('p2'), v = cornerstone.getViewport(el); v.scale *= 0.6; v.translation.x += 40; cornerstone.setViewport(el, v); });
  await page.waitForTimeout(150);
  const out2 = await px('p2', 0, 384, -10), in2 = await px('p2', 10, 384);
  check('after zoom out + pan: the new margin is tinted, the image is not', near(out2, [0x35, 0x2a, 0x4d]) && near(in2, [0x16, 0x16, 0x16]), { out2, in2 });
  await page.evaluate(() => { const el = document.getElementById('p2'), v = cornerstone.getViewport(el); v.rotation = 30; cornerstone.setViewport(el, v); });
  await page.waitForTimeout(150);
  const in3 = await px('p2', 256, 20), out3 = await px('p2', 0, 0, -12);
  check('after rotating: the image corner area stays untouched, outside is tinted', near(in3, [0x16, 0x16, 0x16]) && near(out3, [0x35, 0x2a, 0x4d]), { in3, out3 });
  // modes, picked in the ⚙ panel (Most used page) as the radiologist would
  await page.mouse.click(5, 300);
  await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(400);
  const LABELS = { prior: 'Priors only', current: 'Current study only', both: 'Priors and current', off: 'Off' };
  const pick = (m) => page.evaluate((lab) => {
    const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.textContent === 'Priors and current') && x.offsetParent);
    if (!s) return false;
    s.value = [...s.options].find((o) => o.textContent === lab).value; s.dispatchEvent(new Event('change')); return true;
  }, LABELS[m]);
  for (const [m, want] of [['current', ['p1:current']], ['both', ['p1:current', 'p2:prior']], ['off', []], ['prior', ['p2:prior']]]) {
    check('⚙ panel shows the setting ("' + m + '")', await pick(m));
    await page.waitForTimeout(1300);
    const got = (await tint()).map((x) => x.pane + ':' + x.kind).sort();
    check('setting "' + m + '" tints ' + (want.join(' + ') || 'nothing'), JSON.stringify(got) === JSON.stringify(want), got);
    check('setting "' + m + '": the layers on the page match', (await page.evaluate(() => document.querySelectorAll('[data-prv-tint]').length)) === want.length);
  }
  await pick('both');
  await page.waitForTimeout(1300);
  const outC2 = await px('p1', 0, 384, -20);
  check('current pane in "both": subdued blue beside the image', near(outC2, [0x1c, 0x31, 0x50]), outC2);
  check('the mode is saved', (await h.cfg()).paneTint === 'both', (await h.cfg()).paneTint);
  check('no page errors', h.errors.length === 0, h.errors);
  await h.browser.close();
  process.exit(summary() ? 1 : 0);
})();
