// Opens the mock viewer at the real viewer address (so the script is active) and loads the userscript into it.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const SCRIPT = process.env.SCRIPT || path.join(__dirname, '..', '..', 'onepacs-length-to-pan.user.js');   // the release file at the repository root
const LIB = { '/lib/jquery.js': '../node_modules/jquery/dist/jquery.js', '/lib/jquery.hotkeys.js': '../node_modules/jquery.hotkeys/jquery.hotkeys.js', '/lib/cornerstone.js': '../node_modules/cornerstone-core/dist/cornerstone.js' };   // installed by `npm ci` in tests/
async function open(opts = {}) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1400, height: 900 }, deviceScaleFactor: opts.dsf || 1 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); if (opts.logs && /Pan-revert/.test(m.text())) console.log('   ' + m.text().slice(0, 200)); });
  await page.route('https://coaxion.onepacs.com/**', (route) => {
    const u = new URL(route.request().url());
    if (LIB[u.pathname]) return route.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(__dirname, LIB[u.pathname])) });
    if (u.pathname.startsWith('/viewer/view/')) return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'viewer.html')) });
    return route.fulfill({ status: 404, body: '' });
  });
  const q = opts.user ? '?user=' + encodeURIComponent(JSON.stringify(opts.user)) : '';
  await page.goto('https://coaxion.onepacs.com/viewer/view/test' + q);
  if (opts.cfg) await page.evaluate((c) => localStorage.setItem('gm:onepacs-pan-revert-config', JSON.stringify(c)), opts.cfg);
  await page.waitForFunction(() => window.cornerstone && cornerstone.getEnabledElements().every((e) => e.image));
  const src = fs.readFileSync(SCRIPT, 'utf8'); const ver = (/@version\s+(\S+)/.exec(src) || [])[1];
  await page.addScriptTag({ content: "var GM_getValue=(k,d)=>{const v=localStorage.getItem('gm:'+k);return v===null?d:v;};var GM_setValue=(k,v)=>localStorage.setItem('gm:'+k,v);var GM_deleteValue=(k)=>localStorage.removeItem('gm:'+k);var GM_registerMenuCommand=()=>{};var GM_info={script:{version:'" + ver + "'}};\n" + src });
  const cfg = () => page.evaluate(() => JSON.parse(localStorage.getItem('gm:onepacs-pan-revert-config') || '{}'));
  // screen position of an image point of a pane
  const at = (pane, x, y) => page.evaluate(([pane, x, y]) => { const el = document.getElementById(pane), en = cornerstone.getEnabledElement(el), r = en.canvas.getBoundingClientRect(), c = cornerstone.pixelToCanvas(el, { x, y }); return { x: r.left + c.x * r.width / en.canvas.width, y: r.top + c.y * r.height / en.canvas.height }; }, [pane, x, y]);
  const plates = await page.evaluate(() => window.__plates);
  const drag = async (a, b) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(60); };
  const plateLine = async (pane, i) => { const p = plates[i]; return [await at(pane, p.x1, p.y1), await at(pane, p.x2, p.y2)]; };
  const cobb = () => page.evaluate(() => window.__panRevertCobb());
  const toasts = () => page.evaluate(() => [...document.querySelectorAll('[data-pan-revert-ui]')].map((e) => e.textContent).filter((t) => t && t.length < 400));
  return { browser, page, errors, cfg, at, plates, drag, plateLine, cobb, toasts, ver };
}
// The OnePacs-safe build (onepacs-safe.user.js) has no Cobb tool: suites check that instead where Cobb comes in.
const SAFE = /OnePacs-safe build/.test(fs.readFileSync(SCRIPT, 'utf8'));
let pass = 0, fail = 0;
const check = (name, ok, extra) => { if (ok) pass++; else fail++; console.log((ok ? '  ok   ' : '  FAIL ') + name + (extra !== undefined && (!ok || process.env.V) ? '  -> ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : '')); };
const summary = () => { console.log('\n' + pass + ' passed, ' + fail + ' failed'); return fail; };
module.exports = { open, check, summary, SAFE };
