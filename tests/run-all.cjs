// Runs every mock suite against one copy of the userscript and prints a total.
// Usage: node tests/run-all.cjs [path/to/onepacs-length-to-pan.user.js | path/to/onepacs-safe.user.js] [review|cobb]
// With no path it tests the release file at the repository root. Exit code 1 if anything failed.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const script = path.resolve(process.argv[2] || path.join(__dirname, '..', 'onepacs-length-to-pan.user.js'));
const only = process.argv[3] || '';
if (!fs.existsSync(script)) { console.error('No script at ' + script); process.exit(2); }

// The two groups print their results differently: review/ prints "PASS name" / "FAIL name",
// cobb/ prints "  ok   name" / "  FAIL name".
const GROUPS = [
  { name: 'review', dir: 'review', passRe: /^\s*PASS /gm, failRe: /^\s*FAIL /gm,
    suites: ['smoke.cjs', 'smoke-viewer.cjs', 't1-compare.cjs', 't2-report-settings.cjs', 't4-viewer.cjs', 't7-geom-popout.cjs', 't12-cleanup.cjs', 't13-settings.cjs', 't14-speed.cjs', 't15-ring.cjs', 't16-popout-narrow.cjs', 't17-monitor-fill.cjs', 't18-popout-keys.cjs', 't19-hanging.cjs', 't20-impression-button.cjs', 't21-impression-no-date.cjs', 't22-all-priors.cjs', 't23-impression-list-hover.cjs', 't24-same-modality.cjs', 't25-safe-build.cjs'],
    run: (file) => spawnSync(process.execPath, [file, script], OPTS) },
  { name: 'cobb', dir: 'cobb', passRe: /^\s*ok {3}/gm, failRe: /^\s*FAIL /gm,
    suites: ['t-start.js', 't-keys.js', 't-cobb.js', 't-rclick.js', 't-rclick2.js', 't-firstpress.js', 't-ellipse.js'],
    run: (file) => spawnSync(process.execPath, [file], Object.assign({}, OPTS, { env: Object.assign({}, process.env, { SCRIPT: script }) })) },
];
// The OnePacs-safe build has no Cobb tool, so the Cobb-only suites are left out for it. (The shortcut
// suites t-start and t-keys check there that no Cobb key is offered instead.)
const SAFE = /OnePacs-safe build/.test(fs.readFileSync(script, 'utf8'));
const SAFE_SKIP = ['t-cobb.js', 't-rclick.js', 't-rclick2.js'];
const SAFE_ONLY = ['t25-safe-build.cjs'];   // checks that the removed features are really gone
const OPTS = { encoding: 'utf8', timeout: 20 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 };

// The cobb/ mock viewer loads the real cornerstone and jQuery from tests/node_modules.
function libsReady() {
  if (fs.existsSync(path.join(__dirname, 'node_modules', 'cornerstone-core', 'dist', 'cornerstone.js'))) return true;
  console.log('Installing the mock viewer libraries (npm ci in tests/) ...');
  const r = spawnSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: __dirname, encoding: 'utf8', shell: process.platform === 'win32' });
  if (r.status !== 0) console.log((r.stdout || '') + (r.stderr || ''));
  return r.status === 0;
}

let pass = 0, fail = 0;
for (const g of GROUPS) {
  if (only && only !== g.name) continue;
  if (g.name === 'cobb' && !libsReady()) { fail++; console.log('cobb: could not install the libraries, so its suites did not run (counted as 1 fail)'); continue; }
  for (const s of g.suites) {
    if (!SAFE && SAFE_ONLY.includes(s)) continue;
    if (SAFE && SAFE_SKIP.includes(s)) { console.log(g.name + '/' + s + ': skipped (OnePacs-safe build has no Cobb tool)'); continue; }
    const t0 = Date.now();
    const r = g.run(path.join(__dirname, g.dir, s));
    const out = (r.stdout || '') + (r.stderr || '');
    const p = (out.match(g.passRe) || []).length;
    let f = (out.match(g.failRe) || []).length;
    const broke = (r.status !== 0 && f === 0) || (p + f === 0);   // the suite stopped before it could report
    if (broke) f = 1;
    pass += p; fail += f;
    console.log(g.name + '/' + s + ': ' + p + ' pass, ' + f + ' fail' + (broke ? '  (suite stopped early, exit ' + r.status + ')' : '') + '  ' + Math.round((Date.now() - t0) / 1000) + ' s');
    if (f) console.log(out.split('\n').filter((l) => /FAIL|Error|PAGEERROR/.test(l)).slice(0, 40).join('\n'));
  }
}
const ver = (/@version\s+(\S+)/.exec(fs.readFileSync(script, 'utf8')) || [])[1] || '?';
console.log('\nTOTAL: ' + pass + ' pass, ' + fail + ' fail (' + (pass + fail) + ' checks) on v' + ver + '  ' + script);
process.exit(fail ? 1 : 0);
