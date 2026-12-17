// Mock harness for the OnePacs helper userscript (written for the Dec 17 code review).
// Serves a fake reporting window (/web/main/) and a fake viewer page (/viewer/view/…)
// on the real host names, with Tampermonkey stand-ins, so the script under test runs
// unmodified. Nothing here talks to the real site: every request is answered locally.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const HOST = 'https://coaxion.onepacs.com';
// A OnePacs site the script does not know: it runs there (a user can add a @match line) but stays
// inactive until the page is marked as the viewer in the settings panel.
const ALT_HOST = 'https://othersite.onepacs.com';

// The script's own version, read from its header (Tampermonkey reports the same through GM_info).
const versionOf = (file) => (/@version\s+(\S+)/.exec(fs.readFileSync(file, 'utf8')) || [])[1] || '';

// Since v3.87.1 the script carries no test hook. The harness adds one to the copy it serves: one line,
// placed before the script's last statement and so inside its own scope, that hands the tests any
// internal they ask for by name (T.cfg, T.togglePanel() ...). It is never part of a release.
const HOOK = "  if (window.__PAN_REVERT_TEST__) window.__PAN_REVERT_TEST__(new Proxy({}, { get: (_, k) => { " +
  "if (typeof k !== 'string' || !/^[A-Za-z_$][\\w$]*$/.test(k)) return undefined; " +
  "if (k === 'active') return () => active; " +
  "if (k === 'swState') return () => ({ win: swWin, sel: swSel && [...swSel] }); " +
  "try { return eval(k); } catch (e) { return undefined; } } }));\n";
function withHook(src) {
  if (src.includes('__PAN_REVERT_TEST__')) return src;   // v3.87.0 and older bring their own
  const at = src.lastIndexOf("  console.log('[Pan-revert] v");
  if (at < 0) throw new Error('harness: the "[Pan-revert] vX loaded" line was not found, so the test hook has no place to go');
  return src.slice(0, at) + HOOK + src.slice(at);
}

const gmShim = (version) => `
(() => {
  const W = window;
  W.__gmWrites = W.__gmWrites || {};
  W.GM_getValue = (k, d) => { const v = localStorage.getItem('gm:' + k); return v === null ? d : v; };
  W.GM_setValue = (k, v) => { W.__gmWrites[k] = (W.__gmWrites[k] || 0) + 1; localStorage.setItem('gm:' + k, v); };
  W.GM_deleteValue = (k) => { W.__gmWrites[k] = (W.__gmWrites[k] || 0) + 1; localStorage.removeItem('gm:' + k); };
  W.__gmMenu = [];
  W.GM_registerMenuCommand = (n, f) => { W.__gmMenu.push({ n, f }); };
  W.GM_info = { script: { version: ${JSON.stringify(version)} } };
  W.unsafeWindow = W;
  W.__errors = [];
  W.addEventListener('error', (e) => W.__errors.push(String(e.message)));
  W.addEventListener('unhandledrejection', (e) => W.__errors.push('rejection: ' + String(e.reason && e.reason.message || e.reason)));
  W.__PAN_REVERT_TEST__ = (api) => { W.__T = api; };
})();
`;

// ---- Reporting window mock ---------------------------------------------------
// Study History as an ExtJS-like grid: tr.x-grid-row, current row with op-current-study
// and the green asterisk in action column 0, priors with the folder toggle (data-qtip
// "Toggle to indicate if you are comparing…"), link icon in action column 7.
const REPORT_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>mock report</title>
<style>body{font:13px sans-serif} td{padding:2px 8px;border-bottom:1px solid #ddd} .fa-folder-open{color:green}</style></head>
<body>
<h3 id="title">Report</h3>
<table class="x-grid"><tbody id="hist"></tbody></table>
<script>
  window.__clicks = [];
  window.__report = null;
  const TIP = 'Toggle to indicate if you are comparing the current study with this examination';
  // rows: [{ id, cur, stamp, text, on, link: 'unlinked' | 'linked' | null, noMark }]
  window.setRows = (reportId, rows, opt) => {
    window.__report = reportId;
    window.__rows = rows;
    document.getElementById('title').textContent = 'Report ' + reportId;
    const tb = document.getElementById('hist');
    tb.textContent = '';
    for (const r of rows) {
      const tr = document.createElement('tr');
      tr.className = 'x-grid-row' + (r.cur && !r.noMark ? ' op-current-study' : '');
      tr.dataset.id = r.id;
      const c0 = document.createElement('td');
      const a0 = document.createElement('div');
      if (r.cur) { if (!r.noMark) a0.className = 'x-action-col-icon x-action-col-0 fa fa-asterisk op-green'; }
      else {
        a0.className = 'x-action-col-icon x-action-col-0 fa ' + (r.on ? 'fa-folder-open' : 'fa-folder');
        a0.setAttribute('data-qtip', TIP);
        a0.addEventListener('click', () => {
          r.on = !r.on;
          a0.className = 'x-action-col-icon x-action-col-0 fa ' + (r.on ? 'fa-folder-open' : 'fa-folder');
          window.__clicks.push({ report: window.__report, prior: r.id, nowOn: r.on });
        });
      }
      c0.appendChild(a0); tr.appendChild(c0);
      const c1 = document.createElement('td'); c1.textContent = r.stamp; tr.appendChild(c1);
      const c2 = document.createElement('td'); c2.textContent = r.text; tr.appendChild(c2);
      const c7 = document.createElement('td');
      if (r.link && !(opt && opt.noLinkIcons)) { const a7 = document.createElement('div'); a7.className = 'x-action-col-icon x-action-col-7 ' + (r.link === 'unlinked' ? 'op-study-unlinked' : 'op-study-linked'); a7.setAttribute('data-qtip', r.link === 'unlinked' ? 'Link Study' : 'Unlink Study'); c7.appendChild(a7); }
      tr.appendChild(c7);
      tb.appendChild(tr);
    }
  };
  // Optional fake of OnePacs's own grid records (ExtJS priorsgrid store).
  window.useExtRecords = () => {
    const recOf = (r) => ({ data: r, get: (k) => ({ studyInstanceUID: r.uid || '', studyLinkStatus: r.cur ? false : r.link === 'linked', pk: r.pk || '', studyDescription: r.text, modalitiesInStudy: '' })[k] });
    const grid = {
      getStore: () => ({ getRange: () => (window.__rows || []).map(recOf) }),
      getView: () => ({
        findItemByChild: (el) => el && el.closest ? el.closest('tr') : null,
        getRecord: (tr) => { const r = (window.__rows || []).find((x) => tr && x.id === tr.dataset.id); return r ? recOf(r) : null; },
      }),
    };
    window.Ext = { ComponentQuery: { query: (x) => (x === 'priorsgrid' || x === 'tablepanel' ? [grid] : []) } };
  };
</script>
<script src="/__gm.js"></script>
<script src="/__user.js"></script>
</body></html>`;

// ---- Viewer mock ---------------------------------------------------------------
// A bare page on the viewer address: enough for the settings panel, hotkeys and the
// parts of the script that do not need OnePacs's own objects.
const VIEWER_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>mock viewer</title>
<style>html,body{margin:0;height:100%;background:#000;color:#ccc;font:13px sans-serif}</style></head>
<body>
<div id="toolbar" style="height:40px"></div>
<div id="viewer" style="position:absolute;inset:40px 0 0 0"></div>
<script src="/__gm.js"></script>
<script>__VIEWER_PRELUDE__</script>
<script src="/__user.js"></script>
</body></html>`;

async function launch() {
  const browser = await chromium.launch();
  return browser;
}

// opts: { script: path to the userscript, viewerPrelude: JS run before the script on viewer pages, reportPrelude }
async function newContext(browser, opts) {
  const ctx = await browser.newContext(opts.noViewport ? { viewport: null } : { viewport: { width: 1280, height: 800 } });
  const state = { script: opts.script };
  // The headless browser reports a "screen" exactly as big as each window, which looks like
  // full screen to the script. Tests of the window memory give it a real monitor size instead.
  if (opts.screen) await ctx.addInitScript((sc) => {
    for (const [k, v] of Object.entries({ width: sc.w, height: sc.h, availWidth: sc.w, availHeight: sc.h, availLeft: 0, availTop: 0 })) { try { Object.defineProperty(window.screen, k, { get: () => v, configurable: true }); } catch (e) {} }
  }, opts.screen);
  const serve = async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/__gm.js') return route.fulfill({ contentType: 'application/javascript', body: gmShim(versionOf(state.script)) });
    if (u.pathname === '/__user.js') return route.fulfill({ contentType: 'application/javascript', body: withHook(fs.readFileSync(state.script, 'utf8')) });
    if (u.pathname.startsWith('/mock/')) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body>mock sender</body></html>' });
    if (u.pathname.startsWith('/web/')) return route.fulfill({ contentType: 'text/html', body: REPORT_HTML });
    if (u.pathname.startsWith('/viewer/')) return route.fulfill({ contentType: 'text/html', body: VIEWER_HTML.replace('__VIEWER_PRELUDE__', () => opts.viewerPrelude || '') });
    if (u.pathname.startsWith('/views/reports/')) return route.fulfill({ contentType: 'text/html', body: '<html><body><b>IMPRESSION:</b><p>No acute findings.</p><p>Electronically signed by: Mock Reader MD 12/01/2026 10:00</p></body></html>' });
    return route.fulfill({ status: 404, body: 'mock: not found' });
  };
  for (const h of [HOST, ALT_HOST]) await ctx.route(h + '/**', serve);
  return { ctx, state };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function results() {
  const out = [];
  const check = (name, ok, detail) => { out.push({ name, ok: !!ok, detail }); console.log((ok ? '  PASS ' : '  FAIL ') + name + (detail !== undefined ? '  [' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) + ']' : '')); };
  return { out, check, failed: () => out.filter((x) => !x.ok).length };
}

module.exports = { launch, newContext, sleep, results, HOST, ALT_HOST, path, versionOf };
