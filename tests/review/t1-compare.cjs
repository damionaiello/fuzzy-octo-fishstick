// T1: the comparison toggle in the reporting window (the only place the script ACTS there).
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const X = { id: 'X', stamp: '12/17 08:02 CST', text: 'CT - CT ABDOMEN PELVIS W CONTRAST', uid: '1.2.3.1' };
const Y = { id: 'Y', stamp: '12/17 09:15 CST', text: 'CT - CT CHEST W CONTRAST', uid: '1.2.3.2' };
const P = { id: 'P', stamp: '11/02 14:30 CST', text: 'CT - CT CHEST WO CONTRAST', uid: '1.2.3.3' };
const Q = { id: 'Q', stamp: '10/05 11:11 CST', text: 'CR - XR CHEST 2 VIEWS', uid: '1.2.3.4' };
const st = (mo, d, h, mi) => ({ y: 2026, mo, d, h, mi });
const mX = { stamp: st(12, 17, 8, 2), desc: 'CT ABDOMEN PELVIS W CONTRAST', mod: 'CT' };
const mY = { stamp: st(12, 17, 9, 15), desc: 'CT CHEST W CONTRAST', mod: 'CT' };
const mP = { stamp: st(11, 2, 14, 30), desc: 'CT CHEST WO CONTRAST', mod: 'CT' };
const mQ = { stamp: st(10, 5, 11, 11), desc: 'XR CHEST 2 VIEWS', mod: 'CR' };
const rowsX = (o = {}) => [Object.assign({}, X, { cur: true }, o.X), Object.assign({}, Y, { link: 'unlinked' }, o.Y), Object.assign({}, P, { link: 'unlinked' }, o.P), Object.assign({}, Q, { link: 'unlinked' }, o.Q)];
const rowsY = (o = {}) => [Object.assign({}, Y, { cur: true }, o.Y), Object.assign({}, X, { link: 'unlinked' }, o.X), Object.assign({}, P, { link: 'unlinked' }, o.P), Object.assign({}, Q, { link: 'unlinked' }, o.Q)];

(async () => {
  const R = results();
  const browser = await launch();
  async function fresh(reportId, rows, opt = {}) {
    const { ctx } = await newContext(browser, { script });
    const sender = await ctx.newPage();
    await sender.goto(HOST + '/mock/sender.html');
    const rp = await ctx.newPage();
    await rp.goto(HOST + '/web/main/#report/' + reportId);
    await rp.evaluate(([id, rows, opt]) => { if (opt.ext) window.useExtRecords(); window.setRows(id, rows, opt); }, [reportId, rows, opt]);
    await rp.bringToFront();
    const send = async (current, prior) => sender.evaluate(([current, prior]) => {
      const msg = { type: 'prior-viewed', host: location.host, t: Date.now(), current, prior };
      const bc = new BroadcastChannel('onepacs-helper-compare'); bc.postMessage(msg); setTimeout(() => bc.close(), 50);
      const list = JSON.parse(localStorage.getItem('onepacs-helper-priors-viewed') || '[]'); list.push(msg);
      localStorage.setItem('onepacs-helper-priors-viewed', JSON.stringify(list));
    }, [current, prior]);
    const clicks = () => rp.evaluate(() => window.__clicks.slice());
    const setRows = (id, rows, o) => rp.evaluate(([id, rows, o]) => window.setRows(id, rows, o), [id, rows, o || opt]);
    const hash = (id) => rp.evaluate((id) => { location.hash = '#report/' + id; }, id);
    const chip = () => rp.evaluate(() => (document.querySelector('[data-pan-revert-ui]') || {}).textContent || '');
    return { ctx, rp, sender, send, clicks, setRows, hash, chip };
  }

  console.log('T1a viewer on study Y while the reporting window still shows study X (same patient)');
  {
    const t = await fresh(1001, rowsX());
    await t.send(mY, mP); await sleep(2600);
    let c = await t.clicks();
    R.check('T1a prior is NOT ticked in the other study\'s report', c.length === 0, c);
    await t.hash(1002); await t.setRows(1002, rowsY()); await sleep(3600);
    c = await t.clicks();
    R.check('T1a prior is ticked once the report for Y is showing', c.filter((x) => x.report === 1002 && x.prior === 'P' && x.nowOn).length === 1 && c.filter((x) => x.report === 1002).length === 1, c);
    await t.ctx.close();
  }

  console.log('T1b same patient read back-to-back: X then Y, same prior, grid still showing X for 2 s after the page change');
  {
    const t = await fresh(1001, rowsX());
    await t.send(mX, mP); await sleep(2600);
    let c = await t.clicks();
    R.check('T1b prior ticked for X', c.length === 1 && c[0].report === 1001 && c[0].prior === 'P' && c[0].nowOn, c);
    await t.hash(1002); await sleep(2200);                      // stale rows (P shown ON) under the new address
    await t.setRows(1002, rowsY()); await sleep(300);
    await t.send(mY, mP); await sleep(3600);
    c = await t.clicks();
    R.check('T1b prior ticked for Y too', c.filter((x) => x.report === 1002 && x.prior === 'P' && x.nowOn).length === 1, c);
    R.check('T1b no other clicks', c.length === 2, c);
    await t.ctx.close();
  }

  console.log('T1c normal flow: report and viewer on the same study');
  {
    const t = await fresh(1002, rowsY());
    await t.send(mY, mP); await sleep(2600);
    let c = await t.clicks();
    R.check('T1c prior ticked once', c.length === 1 && c[0].prior === 'P' && c[0].nowOn, c);
    await t.send(mY, mP); await sleep(2600);
    c = await t.clicks();
    R.check('T1c same prior again: not clicked twice', c.length === 1, c);
    await t.rp.evaluate(() => document.querySelector('tr[data-id="P"] .x-action-col-0').click());   // radiologist unticks it by hand
    await t.send(mY, mP); await sleep(2600);
    c = await t.clicks();
    R.check('T1c unticked by hand stays unticked', c.length === 2 && c[1].nowOn === false, c);
    await t.send(mY, mQ); await sleep(2600);
    c = await t.clicks();
    R.check('T1c a second prior is ticked', c.length === 3 && c[2].prior === 'Q' && c[2].nowOn, c);
    await t.ctx.close();
  }

  console.log('T1d linked exams: report X with Y linked to it, viewer lists Y as current');
  {
    const t = await fresh(1001, rowsX({ Y: { link: 'linked' } }));
    await t.send(mY, mP); await sleep(2600);
    const c = await t.clicks();
    R.check('T1d prior ticked (Y is linked on this report)', c.length === 1 && c[0].prior === 'P' && c[0].nowOn, c);
    await t.ctx.close();
  }

  console.log('T1e page without OnePacs\'s current-study mark or link icons: behaves as before');
  {
    const t = await fresh(1002, rowsY({ Y: { noMark: true } }), { noLinkIcons: true });
    await t.send(mY, mP); await sleep(2600);
    const c = await t.clicks();
    R.check('T1e prior ticked', c.length === 1 && c[0].prior === 'P' && c[0].nowOn, c);
    await t.ctx.close();
  }

  console.log('T1f same as T1a, link status read from OnePacs\'s own grid records (no icons)');
  {
    const t = await fresh(1001, rowsX(), { ext: true, noLinkIcons: true });
    await t.send(mY, mP); await sleep(2600);
    let c = await t.clicks();
    R.check('T1f prior is NOT ticked in the other study\'s report', c.length === 0, c);
    await t.hash(1002); await t.setRows(1002, rowsY(), { ext: true, noLinkIcons: true }); await sleep(3600);
    c = await t.clicks();
    R.check('T1f prior ticked once the report for Y is showing', c.filter((x) => x.report === 1002 && x.prior === 'P' && x.nowOn).length === 1, c);
    await t.ctx.close();
  }

  console.log('T1g two studies from the same minute (X2 and Y2), report on X2');
  {
    const X2 = { id: 'X', stamp: '12/17 08:02 CST', text: 'CR - XR ANKLE 3+ VIEWS RIGHT' };
    const Y2 = { id: 'Y', stamp: '12/17 08:02 CST', text: 'CR - XR FOOT 3+ VIEWS RIGHT' };
    const mX2 = { stamp: st(12, 17, 8, 2), desc: 'XR ANKLE 3+ VIEWS RIGHT', mod: 'CR' };
    const mY2 = { stamp: st(12, 17, 8, 2), desc: 'XR FOOT 3+ VIEWS RIGHT', mod: 'CR' };
    const rows = [Object.assign({}, X2, { cur: true }), Object.assign({}, Y2, { link: 'unlinked' }), Object.assign({}, P, { link: 'unlinked' }), Object.assign({}, Q, { link: 'unlinked' })];
    const t = await fresh(1001, rows);
    await t.send(mY2, mQ); await sleep(2600);
    let c = await t.clicks();
    R.check('T1g viewer on the foot: nothing ticked in the ankle report', c.length === 0, c);
    await t.send(mX2, mP); await sleep(2600);
    c = await t.clicks();
    R.check('T1g viewer on the ankle: its prior is ticked', c.length === 1 && c[0].prior === 'P' && c[0].nowOn, c);
    await t.ctx.close();
  }

  console.log('T1h current study worded differently in the viewer and in Study History');
  {
    const t = await fresh(1002, rowsY());
    await t.send({ stamp: st(12, 17, 9, 15), desc: 'CHEST CT WITH IV CONTRAST', mod: '' }, mP); await sleep(2600);
    const c = await t.clicks();
    R.check('T1h prior ticked', c.length === 1 && c[0].prior === 'P' && c[0].nowOn, c);
    await t.ctx.close();
  }

  await browser.close();
  console.log(R.failed() ? R.failed() + ' FAILED' : 'all passed');
  process.exit(R.failed() ? 1 : 0);
})();
