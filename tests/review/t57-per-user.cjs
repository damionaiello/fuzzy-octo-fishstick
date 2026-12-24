// v4.35.0: on a shared PC every OnePacs user has their own settings, picked by the user id OnePacs
// saves with the request each viewer was opened with. All users and ids here are made up.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const SHARED = 'gm:onepacs-pan-revert-config', GEOM = 'gm:viewerGeom', REQ = 'OPWEBV-studyMetadataRequests';

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const errs = [];
  // A blank page on the site, to set the storage up before any script runs.
  const desk = await ctx.newPage(); await desk.goto(HOST + '/mock/desk');
  const signIn = (req, user) => desk.evaluate(([K, req, user]) => {
    const l = JSON.parse(localStorage.getItem(K) || '[]');
    l.push({ requestId: req, studyMetadataRequest: { userIdentity: { userId: user, token: 'tok-' + req }, studyUids: ['1.2.3'], includeHistory: true, filterAISeries: true } });
    localStorage.setItem(K, JSON.stringify(l));
  }, [REQ, req, user]);
  const view = async (req) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await p.goto(HOST + '/viewer/view/' + req); await sleep(1800); return p; };
  const cfg = (p, ...ks) => p.evaluate((ks) => ks.map((k) => window.__T.cfg[k]), ks);
  const set = (p, o) => p.evaluate((o) => { Object.assign(window.__T.cfg, o); window.__T.save(); }, o);
  const item = (k) => desk.evaluate((k) => localStorage.getItem(k), k);
  const keys = () => desk.evaluate((S) => Object.keys(localStorage).filter((k) => k.startsWith(S + ':')), SHARED);

  console.log('T57a first sign-in starts from the settings this PC had');
  await desk.evaluate(([S, G]) => {
    localStorage.setItem(S, JSON.stringify({ swMapH: 211, invertZoom: true, toolHotkeys: { Probe: 'u' }, opSeen: { d: { pan: 'P' } }, opFollowed: { Pan: 'P' } }));
    localStorage.setItem(G, JSON.stringify({ x: 5, y: 6, w: 900, h: 700 }));
  }, [SHARED, GEOM]);
  const sharedBefore = await item(SHARED);
  await signIn('req-a1', 'reader-alpha');
  const A = await view('req-a1');
  R.check('T57a the first person has the PC\'s settings', JSON.stringify(await cfg(A, 'swMapH', 'invertZoom')) === '[211,true]' && await A.evaluate(() => window.__T.cfg.toolHotkeys.Probe === 'u'));
  await set(A, { swMapH: 180, lightMode: true });
  await signIn('req-b1', 'reader-beta');
  const B = await view('req-b1');
  R.check('T57a the second person starts from the PC\'s settings, not the first person\'s changes', JSON.stringify(await cfg(B, 'swMapH', 'invertZoom', 'lightMode')) === '[211,true,false]', await cfg(B, 'swMapH', 'invertZoom', 'lightMode'));
  R.check('T57a the shared settings are left as they were', await item(SHARED) === sharedBefore);
  const seeded = await desk.evaluate((ks) => ks.map((k) => JSON.parse(localStorage.getItem(k))), await keys());
  R.check('T57a one set each', seeded.length === 2, seeded.length);
  R.check('T57a the remembered viewer place is copied too', await B.evaluate(() => { const g = window.__T.viewerGeomGet(); return !!g && g.w === 900; }));

  console.log('T57b changes stay with the person who made them, also with both viewers open');
  await set(B, { swMapH: 240 });
  await sleep(2400);
  R.check('T57b the first person\'s open viewer keeps their value', (await cfg(A, 'swMapH'))[0] === 180, await cfg(A, 'swMapH'));
  R.check('T57b the second person\'s value is theirs', (await cfg(B, 'swMapH'))[0] === 240);
  await B.evaluate(() => { window.__T.viewerGeomForget(); });
  R.check('T57b forgetting the viewer place is for one person', await A.evaluate(() => !!window.__T.viewerGeomGet()) && await B.evaluate(() => window.__T.viewerGeomGet() === null));
  await signIn('req-a2', 'reader-alpha');
  const A2 = await view('req-a2');
  R.check('T57b signing in again brings the first person\'s settings back', JSON.stringify(await cfg(A2, 'swMapH', 'lightMode')) === '[180,true]', await cfg(A2, 'swMapH', 'lightMode'));
  await A2.evaluate(() => window.__T.resetAll());
  await sleep(300);
  await B.reload(); await sleep(1800);
  R.check('T57b Reset puts back only that person\'s settings', (await cfg(A2, 'invertZoom'))[0] === false && (await cfg(B, 'swMapH'))[0] === 240 && (await cfg(B, 'invertZoom'))[0] === true && await item(SHARED) === sharedBefore);

  console.log('T57c nobody recognized: the shared settings, as before');
  const N = await view('req-unknown');
  R.check('T57c a viewer whose request is not found does not take the last person\'s settings', await N.evaluate(() => window.__T.cfgUser === '') && (await cfg(N, 'swMapH'))[0] === 211);
  const foot = (p) => p.evaluate(async () => { window.__T.togglePanel(); await new Promise((r) => setTimeout(r, 200)); const t = [...document.querySelectorAll('.prv-grow')].map((x) => x.textContent).join('|'); return t; });
  R.check('T57c the settings panel says they are shared', /shared by everyone on this PC/.test(await foot(N)));
  R.check('T57c and says "your own" for a known person', /your own, saved on this PC/.test(await foot(B)));

  console.log('T57d the user becomes known after the viewer has started');
  await signIn('req-unknown', 'reader-beta');
  await sleep(2600);
  R.check('T57d the open viewer changes over to that person\'s settings', (await cfg(N, 'swMapH'))[0] === 240, await cfg(N, 'swMapH'));
  R.check('T57d the open settings panel follows', /your own, saved on this PC/.test(await N.evaluate(() => [...document.querySelectorAll('.prv-grow')].map((x) => x.textContent).join('|'))));
  await set(N, { panelW: 533 });
  R.check('T57d a change after that is saved for that person only', JSON.parse(await item(SHARED)).panelW !== 533 && JSON.parse(await item('gm:' + (await N.evaluate(() => window.__T.KEY)))).panelW === 533 && (await keys()).length === 2);

  console.log('T57e the reporting window follows the person who opened the last viewer');
  await set(B, { reportCompare: false });
  await signIn('req-b2', 'reader-beta');
  const W = await ctx.newPage(); W.on('pageerror', (e) => errs.push(e.message)); await W.goto(HOST + '/web/main/'); await sleep(800);
  const names = async () => W.evaluate((S) => { const l = window.__reads || []; return l.filter((k) => k.startsWith(S.slice(3))); }, SHARED);
  await W.evaluate(() => { const g = window.GM_getValue; window.__reads = []; window.GM_getValue = (k, d) => { window.__reads.push(k); return g(k, d); }; });
  await sleep(4300);
  const readB = [...new Set(await names())];
  await signIn('req-a3', 'reader-alpha');
  await W.evaluate(() => { window.__reads = []; }); await sleep(4300);
  const readA = [...new Set(await names())];
  R.check('T57e it reads one person\'s settings, then the other\'s once they open a study', readB.length === 1 && readA.length === 1 && readA[0] !== readB[0] && [readA[0], readB[0]].every((k) => k.includes(':u')), { readB, readA });

  console.log('T57f what is stored');
  const all = await desk.evaluate((K) => Object.keys(localStorage).filter((k) => k !== K).map((k) => k + '=' + localStorage.getItem(k)).join('\n'), REQ);
  R.check('T57f no user id and no sign-in token is kept by the script', !/reader-|tok-/.test(all));
  R.check('T57f no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})();
