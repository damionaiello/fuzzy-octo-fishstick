// Viewer size memory, pane colors when ids can't be read, and series pop-out drags.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const only = process.argv[3] || '';
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const KEY = 'gm:onepacs-pan-revert-config';

(async () => {
  const R = results();
  const browser = await launch();
  const run = (name) => !only || name.startsWith(only);
  const seedCtx = async (opt, seed, extra) => {
    const { ctx } = await newContext(browser, Object.assign({ script, viewerPrelude: (opt.pre || '') + prelude }, opt.ctx || {}));
    const s = await ctx.newPage(); await s.goto(HOST + '/mock/sender.html');
    await s.evaluate(([k, v, extra]) => { localStorage.setItem(k, JSON.stringify(v)); for (const [a, b] of Object.entries(extra || {})) localStorage.setItem(a, JSON.stringify(b)); }, [KEY, seed, extra]);
    return { ctx, opener: s };
  };
  const popupViewer = async (ctx, opener, feat) => { const [p] = await Promise.all([ctx.waitForEvent('page'), opener.evaluate((f) => { window.open('/viewer/view/123456789', 'viewerWin', f); }, feat)]); await p.waitForLoadState(); p.on('pageerror', (e) => console.log('   PAGEERROR ' + e.message)); return p; };
  const geomSaved = (p) => p.evaluate(() => localStorage.getItem('gm:viewerGeom'));

  if (run('T7')) {
    console.log('T7a a remembered viewer size exists, and a study opens where the window could not be placed (no monitor permission)');
    {
      const G0 = { x: 0, y: 40, w: 760, h: 540 };
      const { ctx, opener } = await seedCtx({ ctx: { screen: { w: 1920, h: 1080 } } }, { openCurrentOnly: false }, { 'gm:viewerGeom': G0 });
      const vp = await popupViewer(ctx, opener, 'popup,width=620,height=440,left=0,top=0');
      await sleep(9000);
      const perm = await vp.evaluate(async () => { try { return (await navigator.permissions.query({ name: 'window-management' })).state; } catch (e) { return 'err ' + e.message; } });
      const now = await vp.evaluate(() => ({ x: screenX, y: screenY, w: outerWidth, h: outerHeight }));
      R.check('T7a (setup) the window was not placed', now.w === 620, { perm, now });
      R.check('T7a the remembered size is still the one he chose', (await geomSaved(vp)) === JSON.stringify(G0), await geomSaved(vp));
      await ctx.close();
    }
    console.log('T7b the viewer is moved, then "Forget the remembered viewer size"');
    {
      const { ctx, opener } = await seedCtx({ ctx: { screen: { w: 1920, h: 1080 } } }, { openCurrentOnly: false });
      const vp = await popupViewer(ctx, opener, 'popup,width=620,height=440,left=0,top=0');
      await sleep(8500);
      await vp.evaluate(() => { window.moveTo(30, 20); window.resizeTo(700, 500); });
      await sleep(4500);
      const now = await vp.evaluate(() => ({ x: screenX, y: screenY, w: outerWidth, h: outerHeight }));
      const sv = JSON.parse((await geomSaved(vp)) || 'null');
      R.check('T7b moving the viewer is remembered', !!sv && sv.w === now.w && sv.h === now.h && sv.x === now.x && sv.y === now.y, { sv, now });
      await vp.evaluate(() => window.__T.togglePanel()); await sleep(300);
      await vp.evaluate(() => document.querySelectorAll('[data-prv-panel] .prv-nv')[1].click()); await sleep(200);
      await vp.evaluate(() => { const P = '[data-prv-panel] '; const oa = document.querySelector(P + '.prv-oa'); if (oa && /Open all/.test(oa.textContent)) oa.click(); for (let i = 0; i < 20; i++) { const m = [...document.querySelectorAll(P + '.prv-mo')].find((b) => /More options/.test(b.textContent)); if (!m) break; m.click(); } }); await sleep(200);   // v4.33.0: the page is a list of cards
      await vp.evaluate(() => [...document.querySelectorAll('[data-prv-panel] button')].find((b) => /Forget the remembered viewer size/.test(b.textContent)).click());
      await sleep(400);
      R.check('T7b right after Forget nothing is remembered', (await geomSaved(vp)) === null, await geomSaved(vp));
      await sleep(4500);
      R.check('T7b and it stays forgotten (not saved again by itself)', (await geomSaved(vp)) === null, await geomSaved(vp));
      await vp.evaluate(() => { window.resizeTo(660, 470); });
      await sleep(4500);
      const sv2 = JSON.parse((await geomSaved(vp)) || 'null');
      R.check('T7b the next move he makes is remembered again', !!sv2 && sv2.w === 660, sv2);
      await ctx.close();
    }
    console.log('T7c the viewer is moved 2 s after it opens (before the size memory starts watching), then left alone');
    {
      const { ctx, opener } = await seedCtx({ ctx: { screen: { w: 1920, h: 1080 } } }, { openCurrentOnly: false });
      const vp = await popupViewer(ctx, opener, 'popup,width=620,height=440,left=0,top=0');
      await sleep(2000);
      await vp.evaluate(() => { window.moveTo(50, 30); window.resizeTo(710, 520); });
      await sleep(8000);
      const now = await vp.evaluate(() => ({ x: screenX, y: screenY, w: outerWidth, h: outerHeight }));
      const sv = JSON.parse((await geomSaved(vp)) || 'null');
      R.check('T7c a move made right after opening is remembered', !!sv && sv.w === now.w && sv.h === now.h && sv.x === now.x && sv.y === now.y && now.w === 710, { sv, now });
      await ctx.close();
    }
    console.log('T7d two viewer windows open at different places');
    {
      const { ctx, opener } = await seedCtx({ ctx: { screen: { w: 1920, h: 1080 } } }, { openCurrentOnly: false }, { 'gm:viewerGeom': { x: 0, y: 40, w: 760, h: 540 } });
      const a = await popupViewer(ctx, opener, 'popup,width=620,height=440,left=0,top=0');
      const [b] = await Promise.all([ctx.waitForEvent('page'), opener.evaluate(() => { window.open('/viewer/view/987654321', 'viewerWin2', 'popup,width=700,height=480,left=60,top=40'); })]);
      await b.waitForLoadState();
      await sleep(9000);
      const writes = async () => (await a.evaluate(() => window.__gmWrites.viewerGeom || 0)) + (await b.evaluate(() => window.__gmWrites.viewerGeom || 0));
      const w1 = await writes(); await sleep(6000); const w2 = await writes();
      R.check('T7d the remembered size is not rewritten in turn (writes in 6 s)', w2 - w1 === 0, { first9s: w1, next6s: w2 - w1 });
      R.check('T7d and it is still the one he chose', (await geomSaved(a)) === JSON.stringify({ x: 0, y: 40, w: 760, h: 540 }), await geomSaved(a));
      await ctx.close();
    }
  }

  if (run('T11')) {
    console.log('T11a pane colors with OnePacs\'s ids readable (normal): current blue, prior purple');
    for (const [name, pre, label] of [['T11a', '', 'ids readable'], ['T11b', 'window.__MOCK_OHIF = false;', 'thumbnail ids NOT readable']]) {
      if (name === 'T11b') console.log('T11b the same when the list\'s thumbnail ids cannot be read');
      const { ctx, opener } = await seedCtx({ pre }, { openCurrentOnly: false });
      const vp = await ctx.newPage(); await vp.goto(HOST + '/viewer/view/123456789'); await sleep(4500);
      const cols = await vp.evaluate(() => [...document.querySelectorAll('.imageViewerViewport')].map((el) => { const c = getComputedStyle(el), m = /rgb\([^)]*\)/.exec(c.backgroundImage); return c.borderTopColor === 'rgba(0, 0, 0, 0)' && m ? m[0] : c.borderTopColor; }));
      const blue = (c) => /rgb\((10, 132, 255|124, 192, 255)\)/.test(c), purple = (c) => /rgb\((191, 90, 242|226, 179, 255)\)/.test(c);
      R.check(name + ' panes 1-2 (current study) have the blue frame (' + label + ')', blue(cols[0]) && blue(cols[1]), cols);
      R.check(name + ' panes 3-4 (prior) have the purple frame', purple(cols[2]) && purple(cols[3]), cols);
      const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
      await sleep(2500);
      const cur = await pop.evaluate(() => [...document.querySelectorAll('#map .cell')].map((c) => c.classList.contains('cur')));
      if (name === 'T11a') R.check('T11a the map agrees: 1-2 current, 3-4 prior', JSON.stringify(cur) === '[true,true,false,false]', cur);
      else R.check('T11b the map never calls a prior current', cur[2] === false && cur[3] === false, cur);
      await ctx.close();
    }
  }

  if (run('T9')) {
    console.log('T9 series pop-out: click, drag to the map, and drags that end without a release');
    const { ctx, opener } = await seedCtx({}, { openCurrentOnly: false, swAlign: false });
    const vp = await ctx.newPage(); vp.on('pageerror', (e) => console.log('   PAGEERROR ' + e.message));
    await vp.goto(HOST + '/viewer/view/123456789'); await sleep(2500);
    const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
    await sleep(2500);
    const loads = () => vp.evaluate(() => window.__mock.loads.map((l) => l.pane + ':' + l.si + ':' + l.ki));
    const center = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const th = (i) => pop.locator('#strips .th').nth(i);
    const cell = (i) => pop.locator('#map .cell[data-i="' + i + '"]');
    const state = () => pop.evaluate(() => ({ ghost: !!document.getElementById('ghost'), dragging: document.querySelectorAll('.th.dragging').length, hover: document.querySelectorAll('#map .cell.hover').length, cursor: document.body.style.cursor }));
    // a) click = load into the selected pane (pane 1)
    { const c = await center(th(2)); await pop.mouse.click(c.x, c.y); await sleep(1200); }
    R.check('T9a a click loads the series into the selected pane', JSON.stringify(await loads()) === JSON.stringify(['0:0:2']), await loads());
    // b) drag onto map cell 4
    { const a = await center(th(1)), b = await center(cell(3)); await pop.mouse.move(a.x, a.y); await pop.mouse.down(); for (let k = 1; k <= 8; k++) { await pop.mouse.move(a.x + (b.x - a.x) * k / 8, a.y + (b.y - a.y) * k / 8); await sleep(25); } await pop.mouse.up(); await sleep(1300); }
    R.check('T9b a drag onto the map loads it into that pane', JSON.stringify((await loads()).slice(-1)) === JSON.stringify(['3:0:1']), await loads());
    R.check('T9b nothing left behind after the drop', JSON.stringify(await state()) === JSON.stringify({ ghost: false, dragging: 0, hover: 0, cursor: '' }), await state());
    const n0 = (await loads()).length;
    // c) a drag whose release never reaches the window (another window took over), then he clicks a map pane to select it
    {
      const a = await center(th(3)), b = await center(cell(1));
      await pop.mouse.move(a.x, a.y); await pop.mouse.down();
      for (let k = 1; k <= 5; k++) { await pop.mouse.move(a.x + 12 * k, a.y - 6 * k); await sleep(25); }
      await pop.evaluate(() => window.addEventListener('pointerup', (e) => e.stopImmediatePropagation(), { capture: true, once: true }));   // the release is lost
      await pop.mouse.up(); await sleep(100);
      await pop.mouse.move(b.x - 40, b.y - 30); await sleep(60); await pop.mouse.move(b.x, b.y); await sleep(120);   // mouse comes back with no button down
      R.check('T9c the abandoned drag is cleared when the mouse comes back', JSON.stringify(await state()) === JSON.stringify({ ghost: false, dragging: 0, hover: 0, cursor: '' }), await state());
      await pop.mouse.click(b.x, b.y); await sleep(1300);
      R.check('T9c clicking a map pane afterwards only selects it (nothing loads)', (await loads()).length === n0, (await loads()).slice(n0));
    }
    // d) a cancelled pointer (the system interrupts the drag)
    {
      const n1 = (await loads()).length;
      const a = await center(th(0));
      await pop.mouse.move(a.x, a.y); await pop.mouse.down();
      for (let k = 1; k <= 5; k++) { await pop.mouse.move(a.x + 12 * k, a.y - 6 * k); await sleep(25); }
      await pop.evaluate(() => document.querySelector('#strips .th').dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1 })));
      await sleep(100);
      R.check('T9d a cancelled drag is cleared at once', JSON.stringify(await state()) === JSON.stringify({ ghost: false, dragging: 0, hover: 0, cursor: '' }), await state());
      await pop.mouse.up(); await sleep(900);
      R.check('T9d and nothing loads from it', (await loads()).length === n1, (await loads()).slice(n1));
    }
    // g) a press with no movement whose release is lost, then the mouse moves with no button down
    {
      const n2 = (await loads()).length;
      const a = await center(th(1)), b = await center(cell(3));
      await pop.evaluate(() => { window.__ghostSeen = 0; new MutationObserver(() => { if (document.getElementById('ghost')) window.__ghostSeen++; }).observe(document.body, { childList: true, subtree: true }); });
      await pop.mouse.move(a.x, a.y); await pop.mouse.down(); await sleep(60);
      await pop.evaluate(() => window.addEventListener('pointerup', (e) => e.stopImmediatePropagation(), { capture: true, once: true }));   // the release is lost
      await pop.mouse.up(); await sleep(100);
      for (let k = 1; k <= 6; k++) { await pop.mouse.move(a.x + (b.x - a.x) * k / 6, a.y + (b.y - a.y) * k / 6); await sleep(40); }
      R.check('T9g no drag starts from a press whose release was lost', (await pop.evaluate(() => window.__ghostSeen)) === 0 && JSON.stringify(await state()) === JSON.stringify({ ghost: false, dragging: 0, hover: 0, cursor: '' }), [await pop.evaluate(() => window.__ghostSeen), await state()]);
      await pop.mouse.click(b.x, b.y); await sleep(1300);
      R.check('T9g clicking a map pane afterwards only selects it (nothing loads)', (await loads()).length === n2, (await loads()).slice(n2));
    }
    // e) everything still works after those
    { const a = await center(th(0)), b = await center(cell(2)); await pop.mouse.move(a.x, a.y); await pop.mouse.down(); for (let k = 1; k <= 8; k++) { await pop.mouse.move(a.x + (b.x - a.x) * k / 8, a.y + (b.y - a.y) * k / 8); await sleep(25); } await pop.mouse.up(); await sleep(1300); }
    R.check('T9e a normal drag still works afterwards', JSON.stringify((await loads()).slice(-1)) === JSON.stringify(['2:0:0']), await loads());
    // f) map pane onto map pane (swap)
    { const a = await center(cell(0)), b = await center(cell(1)); const before = await vp.evaluate(() => [window.__mock.imageId(0), window.__mock.imageId(1)]); await pop.mouse.move(a.x, a.y); await pop.mouse.down(); for (let k = 1; k <= 8; k++) { await pop.mouse.move(a.x + (b.x - a.x) * k / 8, a.y + (b.y - a.y) * k / 8); await sleep(25); } await pop.mouse.up(); await sleep(2500); const after = await vp.evaluate(() => [window.__mock.imageId(0), window.__mock.imageId(1)]); R.check('T9f dragging map pane 1 onto pane 2 swaps them', after[0] === before[1] && after[1] === before[0], { before, after }); }
    R.check('T9 no script errors', (await vp.evaluate(() => window.__errors)).length === 0, await vp.evaluate(() => window.__errors));
    await ctx.close();
  }

  await browser.close();
  console.log(R.failed() ? R.failed() + ' FAILED' : 'all passed');
  process.exit(R.failed() ? 1 : 0);
})();
