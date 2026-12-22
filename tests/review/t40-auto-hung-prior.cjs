// v4.19.2: a chest film was ticked as a comparison by itself. OnePacs hangs a prior with the same
// description beside the current study when the viewer opens, and the script told the report about
// every prior on screen. Now a prior counts only once the radiologist has put it in a pane or
// worked on it there (scroll, drag, double-click). Hovering a prior in the series window never does.
// Study History also holds two films with the same time and name, told apart by study UID only.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const base = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const STUDIES = [
  { uid: '1.2.3.2', date: 'Dec 21, 2026 16:54:00 CST', dicomDate: '20261221', dicomTime: '165400', mod: 'DX', desc: 'CHEST-PORTABLE', series: [['AP', 1]] },
  { uid: '1.2.3.5', date: 'Nov 04, 2026 10:20:00 CST', dicomDate: '20261104', dicomTime: '102000', mod: 'CT', desc: 'CT CHEST WO CONTRAST', series: [['AX', 100], ['COR', 50]] },
  { uid: '1.2.3.7', date: 'May 26, 2026 19:47:00 CDT', dicomDate: '20260526', dicomTime: '194700', mod: 'DX', desc: 'CHEST-PORTABLE', series: [['AP', 1]] },
];
const ROWS = [
  { id: 'cur', stamp: '12/21 16:54 CST', text: 'DX - CHEST-PORTABLE', uid: '1.2.3.2', cur: true },
  { id: 'ct', stamp: '11/04 10:20 CST', text: 'CT - CT CHEST WO CONTRAST', uid: '1.2.3.5', link: 'unlinked' },
  { id: 'twin', stamp: '05/26 19:47 CDT', text: 'DX - CHEST-PORTABLE', uid: '1.2.3.8', link: 'unlinked' },
  { id: 'cxr', stamp: '05/26 19:47 CDT', text: 'DX - CHEST-PORTABLE', uid: '1.2.3.7', link: 'unlinked' },
];

(async () => {
  const R = results();
  const browser = await launch();
  // Panes 1 and 3 hold the current film, 2 and 4 the May film, as OnePacs hung them.
  async function fresh(opt = {}) {
    const prelude = 'window.__MOCK_STUDIES = ' + JSON.stringify(STUDIES) + '; window.__MOCK_PANES = [[0,0],[2,0],[0,0],[2,0]];\n' + base;
    const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
    const errs = [];
    const rp = await ctx.newPage(); rp.on('pageerror', (e) => errs.push('report: ' + e.message));
    await rp.goto(HOST + '/web/main/#report/enter/1001');
    if (opt.cfg) await rp.evaluate((c) => localStorage.setItem('gm:onepacs-pan-revert-config', JSON.stringify(c)), opt.cfg);
    await rp.evaluate((rows) => { window.useExtRecords(); window.setRows(1, rows); }, opt.rows || ROWS);
    const vp = await ctx.newPage(); vp.on('pageerror', (e) => errs.push(e.message));
    await vp.setViewportSize({ width: 1500, height: 900 });
    await vp.goto(HOST + '/viewer/view/123456789');
    await sleep(6500);
    const clicks = () => rp.evaluate(() => window.__clicks.map((c) => c.prior + (c.nowOn ? '+' : '-')));
    const mid = async (i) => { const b = await (await vp.$$('.imageViewerViewport'))[i].boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const openPop = async () => {
      const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
      pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
      await pop.setViewportSize({ width: 1100, height: 800 }); await sleep(3500);
      return pop;
    };
    return { ctx, rp, vp, errs, clicks, mid, openPop };
  }

  console.log('T40a a prior OnePacs hung by itself is not ticked; neither is one that is only hovered');
  {
    const t = await fresh();
    R.check('T40a the May film on screen, untouched: nothing ticked', (await t.clicks()).length === 0, await t.clicks());
    const pop = await t.openPop();
    const mods = await pop.$$('.study[data-key] .mod');
    R.check('T40a the list shows the three studies', mods.length === 3, mods.length);
    await mods[1].hover(); await sleep(3500);
    R.check('T40a hovering the CT (impression box open): nothing ticked', !!(await pop.$('[data-imp-box]')) && (await t.clicks()).length === 0, await t.clicks());
    await pop.mouse.move(700, 760); await sleep(600);
    await t.vp.bringToFront();
    await t.vp.mouse.click(...(await t.mid(1))); await sleep(4500);
    R.check('T40a a plain click that only selects the film\u2019s pane: nothing ticked', (await t.clicks()).length === 0, await t.clicks());
    // The CT goes into the selected pane from the series window.
    const th = await pop.evaluateHandle(() => { const s = [...document.querySelectorAll('#strips .strip')].find((n) => /CT CHEST WO/.test(n.textContent)); return s && s.querySelector('.th'); });
    if (!th.asElement()) { await pop.bringToFront(); await mods[1].click(); await sleep(1500); }
    await pop.bringToFront();
    await pop.evaluate(() => { const st = [...document.querySelectorAll('#strips .strip')].find((n) => /CT CHEST WO/.test(n.textContent)); const n = st.querySelector('.th'); n.setAttribute('data-t39', '1'); });
    await pop.click('[data-t39]'); await sleep(5500);
    R.check('T40a the CT he loaded is ticked, the film it replaced is not', JSON.stringify(await t.clicks()) === '["ct+"]', await t.clicks());
    R.check('T40a no page errors', t.errs.length === 0, t.errs);
    await t.ctx.close();
  }

  console.log('T40b working on the hung film ticks it, and the right one of the two same-time rows');
  for (const how of ['scroll', 'drag', 'double-click']) {
    const t = await fresh();
    const [x, y] = await t.mid(1);
    await t.vp.bringToFront(); await t.vp.mouse.move(x, y);
    if (how === 'scroll') await t.vp.mouse.wheel(0, 120);
    else if (how === 'drag') { await t.vp.mouse.down(); await t.vp.mouse.move(x + 40, y + 30, { steps: 5 }); await t.vp.mouse.up(); }
    else await t.vp.mouse.dblclick(x, y);
    await sleep(4500);
    R.check('T40b ' + how + ': that film is ticked once, its same-time twin is not', JSON.stringify(await t.clicks()) === '["cxr+"]', await t.clicks());
    await t.ctx.close();
  }

  console.log('T40c a series loaded from OnePacs\u2019s own side list counts');
  {
    const t = await fresh();
    await t.vp.bringToFront();
    await t.vp.mouse.click(...(await t.mid(1)));
    await t.vp.evaluate(() => { const e = document.querySelector('.thumbnailEntry[data-si="1"][data-ki="0"]'); e.scrollIntoView(); });
    await t.vp.dblclick('.thumbnailEntry[data-si="1"][data-ki="0"]'); await sleep(5000);
    R.check('T40c the CT is ticked, the film is not', JSON.stringify(await t.clicks()) === '["ct+"]', await t.clicks());
    await t.ctx.close();
  }

  console.log('T40d the prior\u2019s own row is not drawn: its same-time twin is left alone');
  {
    const t = await fresh();
    await t.rp.evaluate(() => { document.querySelector('tr[data-id="cxr"]').remove(); });
    await t.vp.bringToFront(); await t.vp.mouse.move(...(await t.mid(1))); await t.vp.mouse.wheel(0, 120); await sleep(5000);
    R.check('T40d nothing ticked', (await t.clicks()).length === 0, await t.clicks());
    await t.ctx.close();
  }

  console.log('T40e the setting brings back "every prior on screen"');
  {
    const t = await fresh({ cfg: { reportCompareUsed: false } });
    R.check('T40e the hung film is ticked without a touch', JSON.stringify(await t.clicks()) === '["cxr+"]', await t.clicks());
    await t.ctx.close();
  }

  console.log('T40f a prior CT that scrolls along with the current one by Link counts; a single film beside it does not');
  {
    const t = await fresh();
    await t.vp.evaluate(() => window.__mock.load(3, 1, 0, 'test')); await sleep(3000);
    R.check('T40f the CT hung by OnePacs, untouched: nothing ticked', (await t.clicks()).length === 0, await t.clicks());
    await t.vp.bringToFront(); await t.vp.mouse.move(...(await t.mid(0))); await t.vp.mouse.wheel(0, 120);
    await t.vp.evaluate(() => window.__mock.scroll(3, 12)); await sleep(4500);
    R.check('T40f the scrolled CT is ticked, the film is not', JSON.stringify(await t.clicks()) === '["ct+"]', await t.clicks());
    await t.ctx.close();
  }

  await browser.close();
  console.log(R.failed() ? R.failed() + ' FAILED' : 'all passed');
  process.exit(R.failed() ? 1 : 0);
})();
