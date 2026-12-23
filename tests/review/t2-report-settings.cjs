// T2: settings changed in the viewer reach a reporting window that is already open.
// T3: window-position memory with two reporting-site windows open.
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const st = (mo, d, h, mi) => ({ y: 2026, mo, d, h, mi });
const Y = { id: 'Y', stamp: '12/17 09:15 CST', text: 'CT - CT CHEST W CONTRAST' };
const P = { id: 'P', stamp: '11/02 14:30 CST', text: 'CT - CT CHEST WO CONTRAST' };
const Q = { id: 'Q', stamp: '10/05 11:11 CST', text: 'CR - XR CHEST 2 VIEWS' };
const mY = { stamp: st(12, 17, 9, 15), desc: 'CT CHEST W CONTRAST', mod: 'CT' };
const mP = { stamp: st(11, 2, 14, 30), desc: 'CT CHEST WO CONTRAST', mod: 'CT' };
const mQ = { stamp: st(10, 5, 11, 11), desc: 'XR CHEST 2 VIEWS', mod: 'CR' };
const rows = () => [Object.assign({}, Y, { cur: true }), Object.assign({}, P, { link: 'unlinked' }), Object.assign({}, Q, { link: 'unlinked' })];
const KEY = 'gm:onepacs-pan-revert-config';

(async () => {
  const R = results();
  const browser = await launch();
  const send = (sender, current, prior) => sender.evaluate(([current, prior]) => {
    const msg = { type: 'prior-viewed', host: location.host, t: Date.now(), current, prior };
    const bc = new BroadcastChannel('onepacs-helper-compare'); bc.postMessage(msg); setTimeout(() => bc.close(), 50);
    const list = JSON.parse(localStorage.getItem('onepacs-helper-priors-viewed') || '[]'); list.push(msg);
    localStorage.setItem('onepacs-helper-priors-viewed', JSON.stringify(list));
  }, [current, prior]);
  const setCfg = (page, patch) => page.evaluate(([KEY, patch]) => { const c = JSON.parse(localStorage.getItem(KEY) || '{}'); Object.assign(c, patch); localStorage.setItem(KEY, JSON.stringify(c)); }, [KEY, patch]);

  console.log('T2a "Tick the report\'s comparison" switched OFF in the viewer while the reporting window is open');
  {
    const { ctx } = await newContext(browser, { script });
    const sender = await ctx.newPage(); await sender.goto(HOST + '/mock/sender.html');
    const rp = await ctx.newPage(); await rp.goto(HOST + '/web/main/#report/1002');
    await rp.evaluate((rows) => window.setRows(1002, rows), rows());
    await send(sender, mY, mP); await sleep(2600);
    let c = await rp.evaluate(() => window.__clicks.slice());
    R.check('T2a while ON: prior ticked', c.length === 1 && c[0].prior === 'P', c);
    await setCfg(sender, { reportCompare: false });          // what the viewer's ⚙ does when the switch is turned off
    await sleep(300);
    await send(sender, mY, mQ); await sleep(6000);
    c = await rp.evaluate(() => window.__clicks.slice());
    R.check('T2a after OFF: nothing more is ticked', c.length === 1, c);
    const chip = await rp.evaluate(() => (document.querySelector('[data-pan-revert-ui]') || {}).textContent || '');
    R.check('T2a the chip says OFF', /OFF/.test(chip), chip);
    await ctx.close();
  }

  console.log('T2b all four reporting-window switches OFF (v4.9.0: + clinical history) when it opened, comparison switched ON later');
  {
    const { ctx } = await newContext(browser, { script });
    const sender = await ctx.newPage(); await sender.goto(HOST + '/mock/sender.html');
    await setCfg(sender, { reportCompare: false, reportLinked: false, reportLink: false, callResults: false, priorImpression: false, clinicalHistory: false });
    const rp = await ctx.newPage(); await rp.goto(HOST + '/web/main/#report/1002');
    await rp.evaluate((rows) => window.setRows(1002, rows), rows());
    await sleep(1500);
    R.check('T2b nothing shown while all are off', await rp.evaluate(() => !document.querySelector('[data-pan-revert-ui]')));
    await setCfg(sender, { reportCompare: true });
    await sleep(5500);
    await send(sender, mY, mP); await sleep(3000);
    const c = await rp.evaluate(() => window.__clicks.slice());
    R.check('T2b after ON: the helper starts and ticks the prior', c.length === 1 && c[0].prior === 'P', c);
    await ctx.close();
  }

  console.log('T3a two reporting-site popups open at different places (e.g. worklist and report)');
  {
    const { ctx } = await newContext(browser, { script, screen: { w: 1920, h: 1080 } });
    const opener = await ctx.newPage(); await opener.goto(HOST + '/mock/sender.html');
    const open = async (name, hash, feat) => { const [p] = await Promise.all([ctx.waitForEvent('page'), opener.evaluate(([n, h, f]) => { window.open('/web/main/' + h, n, f); }, [name, hash, feat])]); await p.waitForLoadState(); return p; };
    const a = await open('wA', '#worklist', 'popup,width=600,height=500,left=0,top=0');
    const b = await open('wB', '#report/1002', 'popup,width=720,height=460,left=120,top=90');
    await sleep(11000);
    const writes = async () => (await a.evaluate(() => window.__gmWrites.reportGeom || 0)) + (await b.evaluate(() => window.__gmWrites.reportGeom || 0));
    const w1 = await writes();
    await sleep(6000);
    const w2 = await writes();
    R.check('T3a no steady rewriting of the saved position (writes in 6 s)', w2 - w1 === 0, { first11s: w1, next6s: w2 - w1 });
    R.check('T3a nothing saved before a window is moved', w1 === 0, w1);
    await b.evaluate(() => { window.moveTo(40, 30); window.resizeTo(640, 420); });
    await sleep(4500);
    const saved = await b.evaluate(() => JSON.parse(localStorage.getItem('gm:reportGeom') || 'null'));
    const nowB = await b.evaluate(() => ({ x: screenX, y: screenY, w: outerWidth, h: outerHeight }));
    R.check('T3a moving a window saves its new place once', saved && saved.w === nowB.w && saved.h === nowB.h && saved.x === nowB.x, { saved, nowB });
    const w3 = await writes(); await sleep(5000); const w4 = await writes();
    R.check('T3a and then it stays put (no more writes)', w4 - w3 === 0 && (await b.evaluate(() => JSON.parse(localStorage.getItem('gm:reportGeom')).w)) === nowB.w, { w3, w4 });
    await ctx.close();
  }

  console.log('T3b a popup reporting window reopens where it was left');
  {
    const { ctx } = await newContext(browser, { script, screen: { w: 1920, h: 1080 } });
    const opener = await ctx.newPage(); await opener.goto(HOST + '/mock/sender.html');
    await opener.evaluate(() => localStorage.setItem('gm:reportGeom', JSON.stringify({ x: 0, y: 40, w: 760, h: 540 })));
    const [p] = await Promise.all([ctx.waitForEvent('page'), opener.evaluate(() => { window.open('/web/main/#report/1002', 'wC', 'popup,width=600,height=400,left=0,top=0'); })]);
    await p.waitForLoadState(); await sleep(2500);
    const g = await p.evaluate(() => ({ x: screenX, y: screenY, w: outerWidth, h: outerHeight }));
    R.check('T3b restored to the saved size', g.w === 760 && g.h === 540, g);
    await sleep(6000);
    R.check('T3b the saved place is unchanged afterwards', (await p.evaluate(() => localStorage.getItem('gm:reportGeom'))) === JSON.stringify({ x: 0, y: 40, w: 760, h: 540 }), await p.evaluate(() => localStorage.getItem('gm:reportGeom')));
    await ctx.close();
  }

  console.log('T3d a reporting popup is moved 1.5 s after it opens (before the memory starts watching), then left alone');
  {
    const { ctx } = await newContext(browser, { script, screen: { w: 1920, h: 1080 } });
    const opener = await ctx.newPage(); await opener.goto(HOST + '/mock/sender.html');
    const [p] = await Promise.all([ctx.waitForEvent('page'), opener.evaluate(() => { window.open('/web/main/#report/1002', 'wD', 'popup,width=600,height=400,left=0,top=0'); })]);
    await p.waitForLoadState(); await sleep(1500);
    await p.evaluate(() => { window.moveTo(40, 30); window.resizeTo(690, 470); });
    await sleep(8000);
    const g = await p.evaluate(() => ({ x: screenX, y: screenY, w: outerWidth, h: outerHeight }));
    const sv = await p.evaluate(() => JSON.parse(localStorage.getItem('gm:reportGeom') || 'null'));
    R.check('T3d a move made right after opening is remembered', !!sv && sv.w === g.w && sv.h === g.h && sv.x === g.x && g.w === 690, { sv, g });
    await ctx.close();
  }

  console.log('T3c a normal tab on the reporting site (cannot be moved by a page)');
  {
    const { ctx } = await newContext(browser, { script, screen: { w: 1920, h: 1080 } });
    const opener = await ctx.newPage(); await opener.goto(HOST + '/mock/sender.html');
    await opener.evaluate(() => localStorage.setItem('gm:reportGeom', JSON.stringify({ x: 0, y: 40, w: 760, h: 540 })));
    const tab = await ctx.newPage(); await tab.goto(HOST + '/web/main/#worklist');
    await sleep(8000);
    R.check('T3c the tab does not overwrite the popup\'s saved place', (await tab.evaluate(() => localStorage.getItem('gm:reportGeom'))) === JSON.stringify({ x: 0, y: 40, w: 760, h: 540 }), await tab.evaluate(() => localStorage.getItem('gm:reportGeom')));
    R.check('T3c diag says it is not movable', (await tab.evaluate(() => { const d = window.__panRevertReportGeom && window.__panRevertReportGeom(); return d ? d.movable : 'n/a'; })) === false, await tab.evaluate(() => JSON.stringify(window.__panRevertReportGeom && window.__panRevertReportGeom())));
    await ctx.close();
  }

  await browser.close();
  console.log(R.failed() ? R.failed() + ' FAILED' : 'all passed');
  process.exit(R.failed() ? 1 : 0);
})();
