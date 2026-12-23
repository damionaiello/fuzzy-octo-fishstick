// T46: OnePacs's documents, dialogs and menus come in front of the script's buttons on the panes
// (History, Series Nav, Impression, "scroll reversed"), which stay in the background.
// Set SHOT=/path/prefix to save pictures of the mock (invented report text).
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
(async () => {
  const R = results(); const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const vp = await ctx.newPage(); const errs = []; vp.on('pageerror', (e) => errs.push(e.message));
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789'); await sleep(3500);
  await vp.evaluate(() => { window.__mock.load(2, 1, 0, 'test'); window.__T.toggleFlip(window.cornerstone.getEnabledElements()[0].element); });
  await sleep(4000);
  const SEL = '[data-hist-btn],[data-series-nav],[data-imp-btn]';
  // For each button: is it what the user sees at its middle? (front), is it hidden?
  const read = () => vp.evaluate((sel) => [...document.querySelectorAll(sel)].concat([...document.querySelectorAll('[data-pan-revert-ui]')].filter((n) => /scroll reversed/.test(n.textContent) && !n.children.length)).filter((n) => n.style.display !== 'none').map((n) => {
    const m = (n.querySelector && n.querySelector('button')) || n, q = m.getBoundingClientRect();
    const pe = n.style.pointerEvents; n.style.pointerEvents = n.matches('[data-series-nav]') ? pe : 'auto';
    const t = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); n.style.pointerEvents = pe;
    return { k: n.dataset.histBtn ? 'hist' : n.dataset.seriesNav ? 'nav' : n.dataset.impBtn ? 'imp' : 'flip', front: !!t && (n === t || n.contains(t)), hidden: getComputedStyle(n).visibility === 'hidden', x: q.left, y: q.top };
  }), SEL);
  const fronts = (l) => l.filter((x) => x.front).length;
  const open = (css, html, inner) => vp.evaluate(([css, html, inner]) => { const d = document.createElement('div'); d.id = 'win'; d.style.cssText = css; d.innerHTML = html; (inner ? document.getElementById('viewer') : document.body).appendChild(d); }, [css, html, inner]);
  const close = async () => { await vp.evaluate(() => { const w = document.getElementById('win'); if (w) w.remove(); }); await vp.mouse.click(5, 895); await sleep(1700); };
  const DOC = '<div style="font:14px/20px sans-serif;color:#222">FINDINGS:<br><br>Invented sample text for a test page. Nothing here comes from a report.<br><br>IMPRESSION:<br><br>1. Sample line one.<br>2. Sample line two.</div>';
  const full = 'left:190px;top:40px;right:0;bottom:0;background:#fff;';

  let s = await read(); const N = s.length;
  R.check('T46a with nothing open every button is in front of its image', N === 12 && fronts(s) === N && ['hist', 'nav', 'imp', 'flip'].every((k) => s.some((x) => x.k === k)), s);
  if (process.env.SHOT) await vp.screenshot({ path: process.env.SHOT + '-images.png' });

  await open('position:fixed;z-index:1050;' + full, DOC); s = await read();
  R.check('T46b a document above the menus level: in front at once, without waiting for a check', fronts(s) === 0, s);
  await sleep(1700); s = await read();
  R.check('T46b the buttons are only behind it, not switched off', s.length === N && s.every((x) => !x.hidden && !x.front), s);
  if (process.env.SHOT) await vp.screenshot({ path: process.env.SHOT + '-document.png' });
  await close(); s = await read();
  R.check('T46b closed: all in front of the images again', fronts(s) === N, s);

  for (const [name, css, inner] of [['with no z-index', 'position:absolute;' + full, false], ['at a low z-index', 'position:fixed;z-index:50;' + full, false], ['drawn inside the viewer area', 'position:absolute;inset:0;z-index:5;background:#fff;', true]]) {
    await vp.mouse.click(5, 895); await open(css, DOC, inner); await sleep(400); s = await read();   // opened by a click, as in the viewer
    R.check('T46c a document ' + name + ': no button over it within 0.4 s', fronts(s) === 0, s);
    await close(); s = await read();
    R.check('T46c ' + name + ', closed: all back', fronts(s) === N && s.every((x) => !x.hidden), s);
  }

  const h0 = s.find((x) => x.k === 'hist');
  await open('position:fixed;z-index:1000;left:' + (h0.x - 5) + 'px;top:' + (h0.y - 20) + 'px;width:180px;height:220px;background:#222;', 'Menu'); await sleep(1700); s = await read();
  R.check('T46d a small menu covers only the button under it', fronts(s) === N - 1 && !s.find((x) => x.k === 'hist').front, s);
  await close();
  await open('position:fixed;inset:0;z-index:50;', ''); await sleep(1700); s = await read();
  R.check('T46d a clear layer over the page hides nothing', s.every((x) => !x.hidden), s);
  await close();
  await vp.evaluate((d) => { const p = document.querySelectorAll('.viewportContainer')[1], w = document.createElement('div'); w.id = 'win'; w.style.cssText = 'position:absolute;inset:0;background:#fff'; w.innerHTML = d; p.appendChild(w); });
  await sleep(1700); s = await read();
  R.check('T46d a document inside one pane: only that pane\u2019s own ones give way', fronts(s) === N - 3, s);
  await close();

  // An open History box closes, so Esc belongs to the document again.
  s = await read(); const h = s.find((x) => x.k === 'hist');
  await vp.mouse.click(h.x + 17, h.y + 40); await sleep(400);
  const had = await vp.evaluate(() => !!document.querySelector('[data-hist-box]'));
  await open('position:fixed;z-index:1050;' + full, DOC); await sleep(400);
  R.check('T46e an open History box closes when a document opens over it', had && !(await vp.evaluate(() => !!document.querySelector('[data-hist-box]'))), had);
  await close();

  const chip = await vp.evaluate(() => { window.__T.cfg.historyChip = true; window.__T.histTick(); const c = document.querySelector('[data-hist-chip]'); return !!c && getComputedStyle(c).visibility; });
  await open('position:fixed;inset:0;z-index:1040;background:rgba(0,0,0,.5);', ''); await sleep(400);
  const dim = await vp.evaluate(() => getComputedStyle(document.querySelector('[data-hist-chip]')).visibility);
  await close();
  const back = await vp.evaluate(() => getComputedStyle(document.querySelector('[data-hist-chip]')).visibility);
  R.check('T46f the toolbar chip gives way to a dialog over the toolbar and comes back', chip === 'visible' && dim === 'hidden' && back === 'visible', [chip, dim, back]);
  R.check('T46 no page errors', errs.length === 0 && (await vp.evaluate(() => window.__errors.length)) === 0, errs);
  await browser.close(); process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
