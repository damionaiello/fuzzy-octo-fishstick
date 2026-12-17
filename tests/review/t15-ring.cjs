// v3.89.1: the right-click ring marks the right-button tool with an orange R (on the ring and in More),
// and a ring pick, left or right click, still sets the LEFT button (the radiologist's Dec 16 decision).
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const vp = await ctx.newPage();
  const errs = [];
  vp.on('pageerror', (e) => errs.push(e.message));
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3000);
  // The mock toolbar's first two tool names stand for OnePacs's left and right tool boxes.
  const setButtons = async (left, right) => {
    await vp.evaluate(([l, r]) => { const s = document.querySelectorAll('#toolbar .toolbarSectionButton > span'); s[0].textContent = l; s[1].textContent = r; }, [left, right]);
    await sleep(1700);   // the script re-reads the toolbar at most every 1.5 s
  };
  const openRing = async () => { await vp.keyboard.press('Escape').catch(() => {}); await vp.mouse.click(520, 260, { button: 'right' }); await sleep(400); };
  const ring = () => vp.evaluate(() => {
    const out = {};
    for (const b of document.querySelectorAll('[data-ring-tool]')) out[b.getAttribute('data-ring-tool')] = { r: !!b.querySelector('[data-ring-r]'), l: [...b.querySelectorAll('span')].some((s) => s.textContent === 'L') };
    return out;
  });
  const toasts = () => vp.evaluate(() => [...document.querySelectorAll('[data-pan-revert-ui]')].map((e) => e.textContent || '').filter((t) => t.length < 300).join(' | '));

  console.log('T15a the right-button tool carries an R on the ring');
  {
    await setButtons('Length', 'Stack');
    await openRing();
    const r = await ring();
    R.check('T15a the ring opened', Object.keys(r).length >= 5, Object.keys(r));
    R.check('T15a Stack (right button) has the R', r.Stack && r.Stack.r, r.Stack);
    R.check('T15a Length (left button) has the L and no R', r.Length && r.Length.l && !r.Length.r, r.Length);
    R.check('T15a only one tool has an R', Object.values(r).filter((x) => x.r).length === 1);
  }

  console.log('T15b a right-button tool in the More list carries the R there');
  {
    await vp.mouse.click(5, 5); await sleep(200);
    await setButtons('Length', 'Probe');
    await openRing();
    await vp.evaluate(() => { const m = document.querySelector('[data-ring-more]'); m.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 })); });
    await sleep(300);
    const more = await vp.evaluate(() => { const it = document.querySelector('[data-ring-morelist] [data-ring-tool="Probe"]'); return it ? !!it.querySelector('[data-ring-r]') : null; });
    R.check('T15b Probe in More has the R', more === true, more);
    R.check('T15b no ring button has an R', !(await vp.evaluate(() => [...document.querySelectorAll('button[data-ring-tool]')].some((b) => !b.closest('[data-ring-morelist]') && b.querySelector('[data-ring-r]')))));
  }

  console.log('T15c a right click on a ring tool still sets the left button (the mouse-button menu sets the right one)');
  {
    await vp.mouse.click(5, 5); await sleep(200);
    await setButtons('Length', 'Pan');
    await openRing();
    await vp.evaluate(() => { const b = document.querySelector('button[data-ring-tool="Stack"]'); b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 2 })); });
    await sleep(1600);
    let t = await toasts();
    R.check('T15c right click on Stack picks it for the left button', /left/i.test(t) && !/right-button/i.test(t), t);
    await sleep(3200);
    await openRing();
    await vp.evaluate(() => { const b = document.querySelector('button[data-ring-tool="Angle"]'); b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 2 })); });
    await sleep(1600);
    t = await toasts();
    R.check('T15c right click on Angle still picks it for the left button', /left/i.test(t) && !/not available on the right/i.test(t), t);
  }
  R.check('T15 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
