// v3.87.1 cleanup: the settings panel still opens every way it could and every page of it draws, the old
// button list and the step recorder are gone, a page that is not the viewer can still be marked as the
// viewer, and settings saved by early versions (recorded steps, a picked label) still load.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST, ALT_HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const KEY = 'gm:onepacs-pan-revert-config';

(async () => {
  const R = results();
  const browser = await launch();
  async function page(path, seed, host = HOST) {
    const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
    if (seed) { const s = await ctx.newPage(); await s.goto(HOST + '/mock/sender.html'); await s.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [KEY, seed]); await s.close(); }
    const vp = await ctx.newPage();
    const errs = [];
    vp.on('pageerror', (e) => errs.push(e.message));
    await vp.goto(host + path);
    await sleep(2500);
    return { ctx, vp, errs };
  }
  const panelOpen = (vp) => vp.evaluate(() => !!document.querySelector('[data-prv-panel]'));

  console.log('T12a every way into the settings panel still works');
  {
    const { ctx, vp, errs } = await page('/viewer/view/123456789', { openCurrentOnly: false });
    await vp.keyboard.press('Control+Alt+Shift+P'); await sleep(400);
    R.check('T12a the panel key opens it', await panelOpen(vp));
    await vp.keyboard.press('Control+Alt+Shift+P'); await sleep(300);
    R.check('T12a the panel key closes it', !(await panelOpen(vp)));
    await vp.evaluate(() => window.dispatchEvent(new Event('pan-revert-setup'))); await sleep(400);
    R.check('T12a the console event opens it', await panelOpen(vp));
    await vp.evaluate(() => window.dispatchEvent(new Event('pan-revert-setup'))); await sleep(300);
    const menu = await vp.evaluate(() => (window.__gmMenu || []).map((m) => m.n));
    await vp.evaluate(() => { const m = (window.__gmMenu || []).find((x) => /setup panel/i.test(x.n)); if (m) m.f(); }); await sleep(400);
    R.check('T12a the Tampermonkey menu command opens it', await panelOpen(vp), menu);
    R.check('T12a no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T12b every page of the panel draws, and the old button list is gone');
  {
    const { ctx, vp, errs } = await page('/viewer/view/123456789', { openCurrentOnly: false });
    await vp.evaluate(() => window.__T.togglePanel()); await sleep(400);
    const n = await vp.evaluate(() => document.querySelectorAll('[data-prv-panel] .prv-nv').length);
    const pages = [];
    for (let i = 0; i < n; i++) {
      await vp.evaluate((i) => document.querySelectorAll('[data-prv-panel] .prv-nv')[i].click(), i); await sleep(200);
      await vp.evaluate(() => { const P = '[data-prv-panel] '; const oa = document.querySelector(P + '.prv-oa'); if (oa && /Open all/.test(oa.textContent)) oa.click(); for (let i = 0; i < 20; i++) { const m = [...document.querySelectorAll(P + '.prv-mo')].find((b) => /More options/.test(b.textContent)); if (!m) break; m.click(); } }); await sleep(200);   // v4.33.0: the page is a list of cards
      pages.push(await vp.evaluate(() => document.querySelectorAll('[data-prv-panel] .prv-row').length));
    }
    R.check('T12b the panel has its pages (8 or more)', n >= 8, n);
    R.check('T12b every page shows settings', pages.length > 0 && pages.every((rows) => rows > 0), pages);
    R.check('T12b no page errors while paging through', errs.length === 0, errs);
    await vp.locator('[data-prv-panel] .prv-q').fill('button list'); await sleep(500);
    const hits = await vp.evaluate(() => [...document.querySelectorAll('[data-prv-panel] .prv-body *')].filter((e) => e.children.length === 0 && /old button list/i.test(e.textContent)).map((e) => e.textContent));
    R.check('T12b searching the settings finds no "Old button list"', hits.length === 0, hits);
    const src = fs.readFileSync(script, 'utf8');
    const left = ['toggleClassicPanel', 'startRecording', 'stopRecording', 'pickLabel', '__PAN_REVERT_TEST__'].filter((k) => src.includes(k));
    R.check('T12b the release file carries no old button list, step recorder or test hook', left.length === 0, left);
    await ctx.close();
  }

  console.log('T12c a page that is not the viewer can still be marked as the viewer');
  {
    // A viewer page on a site the script has no address for (the README's "another OnePacs site" case).
    const { ctx, vp, errs } = await page('/viewer/view/123456789', null, ALT_HOST);
    R.check('T12c the script is inactive there', (await vp.evaluate(() => window.__T.active())) === false);
    await vp.evaluate(() => window.dispatchEvent(new Event('pan-revert-setup'))); await sleep(400);
    const btn = vp.locator('[data-prv-panel] .prv-btn', { hasText: 'This page IS the viewer' });
    R.check('T12c the panel offers "This page IS the viewer"', (await btn.count()) === 1);
    if (await btn.count()) { await btn.first().click(); await sleep(1200); }
    R.check('T12c after the click the script is active on this page', (await vp.evaluate(() => window.__T.active())) === true, await vp.evaluate(() => window.__T.cfg.viewerPage));
    R.check('T12c no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T12d settings saved by early versions still load');
  {
    const { ctx, vp, errs } = await page('/viewer/view/123456789', { openCurrentOnly: false, panSteps: [{ type: 'key', key: 'p', code: 'KeyP' }], leftLabelSelector: '#no-such-label' });
    R.check('T12d no page errors with saved Pan steps and a saved label', errs.length === 0, errs);
    R.check('T12d the saved steps and label are kept', ((await vp.evaluate(() => window.__T.cfg.panSteps)) || []).length === 1 && (await vp.evaluate(() => window.__T.cfg.leftLabelSelector)) === '#no-such-label');
    await ctx.close();
  }

  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})();
