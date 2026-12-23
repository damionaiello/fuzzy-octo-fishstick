// v4.15.0: the current/prior frame fades to black over about a dozen pixels, beside the image and never
// over it (this replaces the v4.7.0 background tint). p1 holds the current study, p2 a prior.
const { open, check, summary } = require('./harness');
(async () => {
  // historyPaneBtn off: since v4.16.0 the History button sits on the left edge at mid-height, exactly where this suite samples the frame.
  const h = await open({ cfg: { debug: false, paneTint: 'both', historyPaneBtn: false } }); const { page } = h;
  // The real viewer's panes have fixed heights; the mock's row would otherwise grow with its canvas.
  await page.addStyleTag({ content: '#grid{grid-template:minmax(0,1fr) / minmax(0,1fr) minmax(0,1fr)} .vp{min-height:0} .vp canvas{display:block}' });
  await page.evaluate(() => {
    const uid = { 'mock://spine/1': '1.2.3.1', 'mock://spine/2': '1.2.3.2' };
    cornerstone.metaData.addProvider((type, id) => type === 'generalStudyModule' && uid[id] ? { studyInstanceUID: uid[id] } : undefined);
    window.OHIF.viewer = { Studies: { all: () => [{ studyInstanceUid: '1.2.3.1', studyDate: '20261219' }, { studyInstanceUid: '1.2.3.2', studyDate: '20250103' }] } };
  });
  await page.waitForTimeout(3500);
  const geo = (id) => page.evaluate((id) => {
    const el = document.getElementById(id), a = Element.prototype.getBoundingClientRect.call(el), c = el.querySelector('canvas').getBoundingClientRect(), s = getComputedStyle(el);
    return { x: a.left, y: a.top, w: a.width, h: a.height, gaps: [c.left - a.left, c.top - a.top, a.right - c.right, a.bottom - c.bottom].map(Math.round), border: s.borderTopWidth };
  }, id);
  const row = async (id, side = 'left', len = 16) => {   // the colors from the outer edge inward, halfway along a side
    const g = await geo(id), mx = Math.round(g.x + g.w / 2), my = Math.round(g.y + g.h / 2), R = Math.round(g.x + g.w), B = Math.round(g.y + g.h);
    const clip = { left: { x: g.x, y: my, width: len, height: 1 }, right: { x: R - len, y: my, width: len, height: 1 }, top: { x: mx, y: g.y, width: 1, height: len }, bottom: { x: mx, y: B - len, width: 1, height: len } }[side];
    const b = await page.screenshot({ clip });
    const px = await page.evaluate(async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, i.width, i.height).data, o = []; for (let k = 0; k < d.length; k += 4) o.push([d[k], d[k + 1], d[k + 2]]); return o; }, b.toString('base64'));
    return side === 'right' || side === 'bottom' ? px.reverse() : px;
  };
  const sum = (c) => c[0] + c[1] + c[2];
  const setNum = (label, v) => page.evaluate(([label, v]) => {
    const r = [...document.querySelectorAll('input[type=number]')].find((n) => { for (let e = n, k = 0; e && k < 5; e = e.parentElement, k++) if (e.textContent.includes(label)) return e.querySelectorAll('input[type=number]').length === 1; return false; });
    if (!r) return false; r.value = v; r.dispatchEvent(new Event('change')); return true;
  }, [label, v]);

  check('the old background tint is gone, even with it saved as on', (await page.evaluate(() => document.querySelectorAll('[data-prv-tint]').length)) === 0);
  for (const id of ['p1', 'p2']) {
    const g = await geo(id);
    check(id + ': the image sits inside the line + fade on all four sides (nothing over it)', g.gaps.every((v) => v === 15) && g.border === '15px', g);
    for (const side of ['left', 'right', 'top', 'bottom']) {
      const r = await row(id, side);
      const down = r.slice(3, 15).every((c, i, a) => !i || sum(c) <= sum(a[i - 1]) + 1);
      check(id + ' ' + side + ': solid line, then fades to black before the image', sum(r[1]) > 300 && down && sum(r[3]) > 80 && sum(r[14]) < 12, r);
    }
  }
  const cur = (await row('p1'))[5], pri = (await row('p2'))[5];
  check('current fades from blue, prior from purple', cur[2] > cur[0] * 1.5 && pri[0] > pri[1] * 1.3 && pri[2] > pri[1] * 1.3, { cur, pri });
  const fit = await page.evaluate(() => { const el = document.getElementById('p2'), en = cornerstone.getEnabledElement(el); return [en.canvas.width - el.clientWidth, en.canvas.height - el.clientHeight]; });
  check('cornerstone redrew the image at the smaller size', fit.every((v) => Math.abs(v) <= 1), fit);

  await page.mouse.click(5, 20);
  await page.keyboard.press('Control+Alt+Shift+P'); await page.waitForTimeout(400);
  await page.keyboard.type('fade to black'); await page.waitForTimeout(500);
  check('the setting is in the panel', await setNum('Frame fade to black', 0));
  await page.waitForTimeout(1300);
  let g = await geo('p2');
  check('0 = the plain 3 px line, as before', g.gaps.every((v) => v === 3) && (await page.evaluate(() => document.getElementById('p2').style.background)) === '', g);
  await setNum('Frame fade to black', 12); await page.waitForTimeout(1300);
  g = await geo('p2');
  check('back to 12: the fade returns', g.gaps.every((v) => v === 15), g);
  check('the choice is saved', (await h.cfg()).paneFrameFade === 12, (await h.cfg()).paneFrameFade);
  check('no page errors', h.errors.length === 0, h.errors);
  await h.browser.close();
  process.exit(summary() ? 1 : 0);
})();
