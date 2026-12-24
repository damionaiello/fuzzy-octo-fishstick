// v4.26.0: Call Results button in the series window. It sets or removes OnePacs's "requires results
// reporting" flag on the open report's study and the studies linked to it, through OnePacs's own menu
// function. The menu, controller and server below imitate what the live page showed on Dec 23.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2], shots = process.argv[3];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const Y = { id: 'Y', stamp: '12/17 09:15 CST', text: 'CT - CT CHEST W CONTRAST', uid: '1.2.3.2', cur: true, pk: 501, rr: false };
const P = { id: 'P', stamp: '11/02 14:30 CST', text: 'CT - CT CHEST WO CONTRAST', uid: '1.2.3.3', link: 'unlinked', pk: 502, rr: false };
const Q = { id: 'Q', stamp: '10/05 11:11 CST', text: 'CR - XR CHEST 2 VIEWS', uid: '1.2.3.4', link: 'unlinked', pk: 503, rr: false };

// Runs in the reporting page. window.__db is "the server"; rows only catch up when OnePacs reloads them.
const fakeOnePacs = () => {
  window.__db = {}; window.__calls = []; window.__reloads = 0; window.__mode = 'ok'; window.__pk = 501; window.__delay = 80;
  const recOf = (r) => ({ data: r, get: (k) => ({ studyInstanceUID: r.uid, studyLinkStatus: r.cur ? !!window.__curLinked : r.link === 'linked', pk: r.pk, requiresResultsReporting: r.rr, studyDescription: r.text, modalitiesInStudy: '' })[k] });
  const ctl = {
    getStudyPk() { return window.__pk; },
    onResultsReportingToggle(f) {
      const e = this, b = f.value, a = this.getStudyPk();
      window.__calls.push(a + ':' + b);
      const mode = window.__mode === 'fail-linked' ? (a === window.__pk ? 'ok' : 'fail') : window.__mode;
      setTimeout(() => { if (mode !== 'ok') return; window.__db[a] = b; e.reloadReportEntryDetails(); }, window.__delay);
    },
    reloadReportEntryDetails() { window.__reloads++; const r = window.__rows.find((x) => x.pk === window.__pk); r.rr = !!window.__db[r.pk]; sync(); },
  };
  const menu = { items: { items: [] } };
  const mi = (o) => Object.assign({ xtype: 'menuitem', lookupController: () => ctl, up: (x) => (x === 'menu' ? menu : null) }, o);
  menu.items.items = [mi({ handler: 'onResultsReportingBtnClick', hidden: false }), mi({ handler: 'onResultsReportingToggle', value: true, hidden: false }), mi({ handler: 'onResultsReportingToggle', value: false, hidden: true })];
  const sync = window.__sync = () => { const r = window.__rows.find((x) => x.pk === window.__pk); menu.items.items[1].hidden = !!(r && r.rr); menu.items.items[2].hidden = !(r && r.rr); };
  const grid = { getStore: () => ({ getRange: () => (window.__rows || []).map(recOf) }), getView: () => ({ findItemByChild: (el) => el && el.closest ? el.closest('tr') : null, getRecord: (tr) => { const r = (window.__rows || []).find((x) => tr && x.id === tr.dataset.id); return r ? recOf(r) : null; } }) };
  window.Ext = { ComponentQuery: { query: (x) => (x === 'priorsgrid' || x === 'tablepanel' ? [grid] : x === 'menuitem' ? menu.items.items : []) } };
};

(async () => {
  const R = results(), errs = [];
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const openReport = async () => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push('report: ' + e.message)); await p.goto(HOST + '/web/main/#report/2002'); await p.evaluate(fakeOnePacs); return p; };
  const rp = await openReport();
  const setRows = (rows, o, pg) => (pg || rp).evaluate(([rows, o]) => { window.__db = {}; for (const r of rows) window.__db[r.pk] = r.rr; window.__curLinked = rows.some((r) => r.link === 'linked'); Object.assign(window, { __calls: [], __reloads: 0, __mode: 'ok', __pk: 501, __delay: 80 }, o || {}); window.setRows(2002, rows); window.__sync(); }, [rows.map((r) => Object.assign({}, r)), o]);
  const rep = (pg) => (pg || rp).evaluate(() => ({ calls: window.__calls, db: window.__db, reloads: window.__reloads }));
  // Another case in between, as in real use: what the script remembers belongs to one report.
  const fresh = async (rows, o) => { await setRows([Object.assign({}, Y, { cur: false, link: 'unlinked' }), P, Object.assign({}, Q, { cur: true, link: null })], { __pk: 503 }); await sleep(2000); await setRows(rows, o); };
  await setRows([Y, P, Q]);
  const vp = await ctx.newPage(); vp.on('pageerror', (e) => errs.push(e.message));
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789'); await sleep(3000);
  const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
  pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
  await pop.setViewportSize({ width: 1000, height: 760 });
  const btn = () => pop.evaluate(() => { const b = document.getElementById('crb'); return { cls: b.className, text: b.innerText.replace(/\s+/g, ' ').trim(), title: b.title, shown: !b.hidden && b.offsetWidth > 0 }; });
  const until = async (f, ms) => { const t = Date.now(); let b; do { b = await btn(); if (f(b)) return b; await sleep(100); } while (Date.now() - t < (ms || 7000)); return b; };
  const has = (b, c) => b.cls.split(' ').includes(c);
  const toast = () => pop.evaluate(() => { const t = document.getElementById('toast'); return t.classList.contains('on') ? t.textContent : ''; });
  const click = async () => { await sleep(1300); await pop.click('#crb'); };
  const shot = async (n) => { if (shots) { await sleep(300); await pop.screenshot({ path: shots + '/' + n + '.png' }); } };
  let b, r;

  console.log('T48a one study: flag, show red, remove');
  b = await until((x) => has(x, 'off'));
  R.check('T48a gray while nothing is flagged', has(b, 'off') && b.text === 'Call Results', b);
  R.check('T48a it sits right of the map', await pop.evaluate(() => document.getElementById('crb').getBoundingClientRect().left > document.getElementById('map').getBoundingClientRect().right));
  R.check('T48a showing the button changed nothing', (await rep()).calls.length === 0);
  await shot('call-results-off'); await click(); b = await until((x) => has(x, 'on') && !has(x, 'busy')); r = await rep(); await shot('call-results-on');
  R.check('T48a one click flags only the study being read', r.calls.join() === '501:true' && r.db[501] === true && !r.db[502], r);
  R.check('T48a the button is red and says so', has(b, 'on') && /Flagged/.test(b.text) && /remove/i.test(b.title), b);
  await click(); b = await until((x) => has(x, 'off')); r = await rep();
  R.check('T48a a second click removes the flag', r.calls.join() === '501:true,501:false' && r.db[501] === false && has(b, 'off'), { r, b });

  console.log('T48b a double-click does not undo itself');
  await setRows([Y, P, Q]); await until((x) => has(x, 'off')); await sleep(1300); await pop.dblclick('#crb'); await pop.click('#crb'); await sleep(900); r = await rep();
  R.check('T48b flagged once', r.calls.join() === '501:true', r);

  console.log('T48c changed in the reporting window');
  await setRows([Object.assign({}, Y, { rr: true }), P, Q]); b = await until((x) => has(x, 'on')); R.check('T48c a flag set there turns the button red', has(b, 'on'), b);
  await setRows([Y, P, Q]); b = await until((x) => has(x, 'off')); R.check('T48c removed there, the button is gray again', has(b, 'off'), b);

  console.log('T48d linked on the report: both studies');
  const PL = Object.assign({}, P, { link: 'linked' });
  await fresh([Y, PL, Q]); b = await until((x) => /2 linked/.test(x.text));
  R.check('T48d it says two linked studies', /2 linked studies/.test(b.text), b);
  await click(); b = await until((x) => has(x, 'on') && !has(x, 'busy')); r = await rep();
  R.check('T48d both flagged, the unlinked prior not', r.db[501] === true && r.db[502] === true && r.db[503] === false && r.calls.length === 2, r);
  R.check('T48d the report itself is re-read once, for its own study', r.reloads === 1, r);
  await sleep(9500); b = await btn();
  R.check('T48d still red although Study History shows the old value for the linked study', has(b, 'on') && /2 studies flagged/.test(b.text), b);
  await shot('call-results-linked'); await click(); await until((x) => has(x, 'off')); r = await rep();
  R.check('T48d a second click removes both', r.db[501] === false && r.db[502] === false, r);

  console.log('T48e only one of the two is flagged');
  await setRows([Object.assign({}, Y, { rr: true }), PL, Q]); b = await until((x) => has(x, 'part')); await shot('call-results-part');
  R.check('T48e it says 1 of 2', /1 of 2 flagged/.test(b.text) && !has(b, 'on'), b);
  await click(); await until((x) => has(x, 'on') && !has(x, 'busy')); r = await rep();
  R.check('T48e the click flags the other one and leaves the first alone', r.calls.join() === '502:true', r);

  console.log('T48f blue in the series window only is left out');
  await setRows([Y, P, Q]); await until((x) => has(x, 'off'));
  await vp.evaluate(() => { const T = window.__T; T.swToggleLinked(T.swStudies()[1].key); }); await sleep(400);
  await click(); await until((x) => has(x, 'on') && !has(x, 'busy')); r = await rep();
  R.check('T48f only the study being read', r.calls.join() === '501:true', r);

  console.log('T48g OnePacs refuses the linked study');
  await fresh([Y, PL, Q], { __mode: 'fail-linked' }); await until((x) => /2 linked/.test(x.text)); await click(); await sleep(11500); b = await btn(); const t = await toast();
  R.check('T48g it says 1 of 2, and points to the reporting window', has(b, 'part') && /1 of 2 flagged/.test(t) && /reporting window/.test(t), { b, t });

  console.log('T48h the links change between looking and clicking');
  // The click must land before the series window hears of the new link (the reporting window tells
  // it within 1.5 s, on its own clock). The look and the click are one step in the series window; a
  // try in which the button already showed the link is not this case, and is made again.
  let seenFirst = true;
  for (let k = 0; k < 6 && seenFirst; k++) {
    await setRows([Y, P, Q]); await until((x) => has(x, 'off') && !/linked/.test(x.text)); await sleep(1400);
    await rp.evaluate(() => { window.__rows[1].link = 'linked'; });
    seenFirst = await pop.evaluate(() => { const b = document.getElementById('crb'); if (/linked/.test(b.innerText)) return true; b.click(); return false; });
  }
  await sleep(500); r = await rep();
  R.check('T48h nothing is flagged unseen', !seenFirst && r.calls.length === 0 && /just changed/.test(await toast()), { seenFirst, r, t: await toast() });

  console.log('T48i the next case is opened during a change');
  await fresh([Y, PL, Q], { __delay: 700 }); await until((x) => /2 linked/.test(x.text)); await click(); await sleep(250);
  await rp.evaluate(() => { window.__pk = 503; window.__rows[0].cur = false; window.__rows[2].cur = true; window.setRows(2003, window.__rows); }); await sleep(1800); r = await rep();
  R.check('T48i the new report\u2019s study is not touched', r.calls.join() === '502:true', r);

  console.log('T48j another study\u2019s report, no report, two windows');
  await setRows([Object.assign({}, Y, { cur: false, link: 'unlinked' }), P, Object.assign({}, Q, { cur: true, link: null })], { __pk: 503 }); b = await until((x) => has(x, 'none'), 12000);
  await click(); await sleep(400); r = await rep();
  R.check('T48j the report of another study: dim, and a click changes nothing', has(b, 'none') && r.calls.length === 0 && /Open its report/.test(await toast()), { b, r });
  await setRows([Y, P, Q]); const rp2 = await openReport(); await setRows([Y, P, Q], null, rp2); await until((x) => has(x, 'off')); await click(); await sleep(900);
  const both = [...(await rep()).calls, ...(await rep(rp2)).calls];
  R.check('T48j two windows on one report: asked once', both.join() === '501:true', both);
  await rp2.close(); await rp.close(); b = await until((x) => has(x, 'none'), 13000);
  R.check('T48j report closed: dim', has(b, 'none') && /not open/.test(b.text), b);

  console.log('T48k sizes and the switch');
  for (const [w, c] of [[1000, ''], [700, 'mid'], [450, 'ico']]) {
    await pop.setViewportSize({ width: w, height: 760 }); await sleep(900);
    const g = await pop.evaluate(() => { const a = document.getElementById('crb').getBoundingClientRect(), m = document.getElementById('map').getBoundingClientRect(); return { cls: document.getElementById('crb').className, gap: a.left - m.right, right: a.right, W: innerWidth }; });
    R.check('T48k ' + w + ' px: beside the map, inside the window', g.gap >= 0 && g.right <= g.W && (!c || g.cls.split(' ').includes(c)), g);
  }
  await vp.evaluate(() => { window.__T.cfg.callResults = false; window.__T.crShow(); }); await sleep(300);
  R.check('T48k switched off, it is gone', !(await btn()).shown);
  R.check('T48 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
