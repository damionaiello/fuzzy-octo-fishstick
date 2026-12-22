// v4.14.3: the radiologist's Dec 21 video. Pan did nothing and the cursor showed a red "can't drop here" circle:
// Chrome's own drag-and-drop had started on the pane, so the viewer got no mouse moves and no release.
// A browser drag that starts on an image pane is now cancelled; drags elsewhere are left alone.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const vp = await ctx.newPage();
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);

  // Something the browser can drag sits on pane 0 (a picture over the image), and one outside the panes.
  const at = await vp.evaluate((png) => {
    const p = window.__T.swPanes()[0]; const r = p.getBoundingClientRect();
    const img = document.createElement('img'); img.src = png; img.id = 'dragme';
    img.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;opacity:.01';
    p.style.position = p.style.position || 'relative'; p.appendChild(img);
    const out = document.createElement('img'); out.src = png; out.id = 'outside';
    const rs = window.__T.swPanes().map((q) => q.getBoundingClientRect());
    const free = [[2, 2], [innerWidth - 42, 2], [2, innerHeight - 42], [innerWidth - 42, innerHeight - 42]].find(([x, y]) => !rs.some((q) => x + 40 >= q.left && x <= q.right && y + 40 >= q.top && y <= q.bottom)) || [2, 2];
    out.style.cssText = 'position:fixed;left:' + free[0] + 'px;top:' + free[1] + 'px;width:40px;height:40px;z-index:99999';
    document.body.appendChild(out);
    window.__nd = { moves: 0, ups: 0, starts: [] };
    addEventListener('mousemove', (e) => { if (e.isTrusted && e.buttons) window.__nd.moves++; }, true);
    addEventListener('mouseup', (e) => { if (e.isTrusted) window.__nd.ups++; }, true);
    addEventListener('dragstart', (e) => { setTimeout(() => window.__nd.starts.push({ id: e.target.id, prevented: e.defaultPrevented }), 0); });
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, PNG);
  const drag = async (x, y) => {
    await vp.evaluate(() => { window.__nd.moves = 0; window.__nd.ups = 0; window.__nd.starts = []; });
    await vp.mouse.move(x, y); await vp.mouse.down();
    for (let i = 1; i <= 10; i++) { await vp.mouse.move(x + i * 12, y + i * 4); await sleep(10); }
    await vp.mouse.up(); await sleep(100);
    return vp.evaluate(() => JSON.parse(JSON.stringify(window.__nd)));
  };

  console.log('T37a without the guard (script off): the browser drag swallows the pan');
  await vp.evaluate(() => { window.__T.cfg.enabled = false; });
  const off = await drag(at.x, at.y);
  R.check('T37a script off: browser drag starts, viewer gets ~no moves and no release (the bug)', off.starts.length === 1 && !off.starts[0].prevented && off.moves <= 2 && off.ups === 0, off);

  console.log('T37b with the guard: the drag is cancelled and the tool drag goes on');
  await vp.evaluate(() => { window.__T.cfg.enabled = true; });
  const on = await drag(at.x, at.y);
  R.check('T37b script on: browser drag cancelled, viewer gets every move and the release', on.starts.length === 1 && on.starts[0].prevented && on.moves >= 9 && on.ups === 1, on);

  console.log('T37c a drag that starts off the panes is left alone');
  const o = await vp.evaluate(() => { const r = document.getElementById('outside').getBoundingClientRect(); return { x: r.left + 20, y: r.top + 20 }; });
  const outside = await drag(o.x, o.y);
  R.check('T37c drag outside the panes is not cancelled', outside.starts.length === 1 && outside.starts[0].id === 'outside' && !outside.starts[0].prevented, outside);
  R.check('T37 no page errors', (await vp.evaluate(() => window.__errors)).length === 0, await vp.evaluate(() => window.__errors));

  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})();
