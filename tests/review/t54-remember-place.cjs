// v4.32.0: "Remember where I leave it" in the Viewer monitor, Series window monitor and Series window size drop-downs.
// Two mock monitors side by side (0..1000 and 1000..2000, 800 high) from a stand-in for Chrome's
// getScreenDetails; window.moveTo / resizeTo are recorded instead of moving anything.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const KEY = 'gm:onepacs-pan-revert-config';

const screensPre = `
(() => {
  const mk = (l, i) => ({ left: l, top: 0, width: 1000, height: 800, availLeft: l, availTop: 0, availWidth: 1000, availHeight: 800, isPrimary: i === 0, devicePixelRatio: 1, label: 'mock ' + i });
  window.__screens = [mk(0, 0), mk(1000, 1)];
  window.getScreenDetails = async () => ({ screens: window.__screens, currentScreen: window.__screens[0] });
  const q = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = (d) => (d && /window-(management|placement)/.test(d.name) ? Promise.resolve({ state: 'granted' }) : q(d));
  window.__moves = [];
  window.moveTo = (x, y) => { window.__moves.push('m' + x + ',' + y); }; window.resizeTo = (w, h) => { window.__moves.push('r' + w + ',' + h); };
})();
`;

(async () => {
  const R = results();
  const browser = await launch();
  const open = async (seed, geom) => {
    const { ctx } = await newContext(browser, { script, viewerPrelude: screensPre + prelude });
    const s = await ctx.newPage(); await s.goto(HOST + '/mock/sender.html');
    await s.evaluate(([k, v, g]) => { localStorage.setItem(k, JSON.stringify(v)); if (g) localStorage.setItem('gm:viewerGeom', JSON.stringify(g)); }, [KEY, Object.assign({ openCurrentOnly: false }, seed), geom || null]);
    const vp = await ctx.newPage();
    const errs = []; vp.on('pageerror', (e) => errs.push(e.message));
    await vp.goto(HOST + '/viewer/view/123456789');
    await sleep(3500);
    return { ctx, vp, errs };
  };
  const moves = (vp) => vp.evaluate(() => window.__moves.slice(0, 2).join(' '));

  console.log('T54a Viewer monitor = Remember, size = Fill: fills the monitor it was last left on');
  {
    const { ctx, vp, errs } = await open({ viewerScreen: 'last', viewerSize: 'monitor' }, { x: 1100, y: 10, w: 600, h: 500 });
    R.check('T54a fills the second monitor', (await moves(vp)) === 'm1000,0 r1000,800', await moves(vp));
    R.check('T54a the last place is being kept in this mode', await vp.evaluate(() => window.__T.geomWanted()) === true);
    R.check('T54a no script errors', errs.length === 0, errs);
    await ctx.close();
  }
  console.log('T54b Viewer monitor = Remember, size = Remember: exact last size and place');
  {
    const { ctx, vp } = await open({ viewerScreen: 'last', viewerSize: 'remember' }, { x: 1100, y: 10, w: 600, h: 500 });
    R.check('T54b goes back to the exact place', (await moves(vp)) === 'm1100,10 r600,500', await moves(vp));
    await ctx.close();
  }
  console.log('T54c Monitor = Remember with nothing remembered yet: the monitor it is on now');
  {
    const { ctx, vp } = await open({ viewerScreen: 'last', viewerSize: 'monitor' }, null);
    R.check('T54c fills the current monitor', (await moves(vp)) === 'm0,0 r1000,800', await moves(vp));
    await ctx.close();
  }
  console.log('T54d a set monitor still wins over the remembered place when size = Fill, and is not tracked');
  {
    const { ctx, vp } = await open({ viewerScreen: 'rightmost', viewerSize: 'monitor' }, { x: 20, y: 10, w: 600, h: 500 });
    R.check('T54d fills the right-most monitor', (await moves(vp)) === 'm1000,0 r1000,800', await moves(vp));
    R.check('T54d the last place is not kept in this mode', await vp.evaluate(() => window.__T.geomWanted()) === false);
    await ctx.close();
  }
  console.log('T54e Series window: Remember where I leave it');
  {
    const P = { x: 1200, y: 50, w: 700, h: 600 };
    const { ctx, vp } = await open({ swScreen: 'leftmost', swHalf: 'remember', swPos: P }, null);
    const area = () => vp.evaluate(() => window.__T.swArea());
    const set = (o) => vp.evaluate((o) => { Object.assign(window.__T.cfg, o); }, o);
    R.check('T54e size = Remember: its last size and place, whatever the monitor choice', JSON.stringify(await area()) === JSON.stringify(P), await area());
    await set({ swPos: { x: 5000, y: 50, w: 700, h: 600 } });
    R.check('T54e a last place that is off every monitor: right half of its monitor', JSON.stringify(await area()) === JSON.stringify({ x: 500, y: 0, w: 500, h: 800 }), await area());
    await set({ swPos: null });
    R.check('T54e nothing remembered yet: right half of its monitor', JSON.stringify(await area()) === JSON.stringify({ x: 500, y: 0, w: 500, h: 800 }), await area());
    await set({ swPos: P, swScreen: 'last', swHalf: 'l' });
    R.check('T54e monitor = Remember, size = Left half: left half of the monitor it was last on', JSON.stringify(await area()) === JSON.stringify({ x: 1000, y: 0, w: 500, h: 800 }), await area());
    await set({ swPos: null });
    R.check('T54e monitor = Remember with nothing remembered: the left-most monitor', JSON.stringify(await area()) === JSON.stringify({ x: 0, y: 0, w: 500, h: 800 }), await area());
    await set({ swPos: P, swScreen: 'leftmost', swHalf: 'r' });
    R.check('T54e a set monitor and half are unchanged', JSON.stringify(await area()) === JSON.stringify({ x: 500, y: 0, w: 500, h: 800 }), await area());
    await ctx.close();
  }
  console.log('T54f the settings panel offers Remember where I leave it in the three drop-downs');
  {
    const { ctx, vp } = await open({}, null);
    await vp.evaluate(() => window.__T.togglePanel()); await sleep(300);
    await vp.evaluate(() => { const q = document.querySelector('[data-prv-panel] .prv-q'); q.value = 'monitor'; q.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(600);
    const n = await vp.evaluate(() => [...document.querySelectorAll('[data-prv-panel] select')].filter((s) => [...s.options].some((o) => o.textContent === 'Remember where I leave it')).length);
    R.check('T54f both monitor drop-downs and Series window size have it', n === 3, n);
    await ctx.close();
  }
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
