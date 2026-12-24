// The CT / XR / US / MR / MG / NM buttons over the series window's study list: which priors each one shows,
// several at once, together with "Relevant", what always stays listed, and that they last for one
// study only. Also: the list's dates are 13 px and share a baseline with the time beside them.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const errs = [];
  await ctx.addInitScript(() => {
    const S = (n, date, day, time, mod, desc) => ({ uid: '1.2.3.' + n, date, dicomDate: day, dicomTime: time, mod, desc, series: [['AX', 40]] });
    window.__MOCK_STUDIES = [
      S(2, 'Dec 23, 2026 15:48:00 CST', '20261223', '154800', 'DX, PR', 'XR CHEST AP PORTABLE'),
      S(3, 'Nov 05, 2026 12:31:00 CST', '20261105', '123100', 'US, SR', 'RENAL'),
      S(4, 'Nov 02, 2026 07:51:00 CST', '20261102', '075100', 'CT, OT', 'CTA CHEST'),
      S(5, 'Jul 23, 2026 12:41:00 CDT', '20260723', '124100', 'MR', 'MRA NECK'),
      S(6, 'Jul 23, 2026 12:27:00 CDT', '20260723', '122700', 'RF', 'ESOPHAGRAM'),
      S(7, 'Aug 13, 2025 14:45:00 CDT', '20250813', '144500', 'OT', 'OUTSIDE STUDY'),
      S(9, 'May 06, 2025 08:00:00 CDT', '20250506', '080000', 'PT, CT', 'SKULL TO THIGH'),
      S(10, 'Apr 02, 2025 08:00:00 CDT', '20250402', '080000', 'MG', 'MAMMO SCREENING'),
      S(11, 'Apr 01, 2025 08:00:00 CDT', '20250401', '080000', 'NM', 'WHOLE BODY'),
      S(12, 'Mar 01, 2025 08:00:00 CST', '20250301', '080000', 'BMD', 'AXIAL SKELETON'),
      S(8, 'Mar 04, 2024 09:10:00 CST', '20240304', '091000', 'CT', 'CT SPINE LUMBAR'),
    ];
    window.__MOCK_PANES = [[0, 0], [0, 0], [0, 0], [0, 0]];
  });
  const open = async () => {
    const vp = await ctx.newPage();
    vp.on('pageerror', (e) => errs.push(e.message));
    await vp.setViewportSize({ width: 1500, height: 900 });
    await vp.goto(HOST + '/viewer/view/123456789');
    await sleep(3500);
    await vp.evaluate(() => { window.__T.cfg.impressionPrefetch = false; });
    const [pop] = await Promise.all([ctx.waitForEvent('page'), vp.evaluate(() => window.__T.swOpen())]);
    pop.on('pageerror', (e) => errs.push('pop-out: ' + e.message));
    await pop.setViewportSize({ width: 1100, height: 800 });
    await sleep(2500);
    return { vp, pop };
  };
  const NAMES = ['CHEST AP', 'RENAL', 'CTA', 'MRA', 'ESOPHAGRAM', 'OUTSIDE', 'SKULL', 'MAMMO', 'WHOLE', 'AXIAL', 'SPINE'];
  const look = async (pop) => {
    const r = await pop.evaluate(() => {
      const h = document.getElementById('hidn');
      return {
        names: [...document.querySelectorAll('#list .study .n')].map((n) => n.textContent),
        on: [...document.querySelectorAll('.mbtn.on')].map((b) => b.dataset.m).join(' '),
        rel: document.getElementById('rbtn').classList.contains('on'),
        hidden: h.offsetHeight ? h.textContent : '',
      };
    });
    r.list = r.names.map((t) => NAMES.find((x) => t.includes(x)) || t).join('|');
    delete r.names;
    return r;
  };
  const press = async (pop, sel) => { await pop.click(sel); await sleep(500); return look(pop); };
  const mod = (pop, m) => press(pop, '.mbtn[data-m="' + m + '"]');
  const ALL = NAMES.join('|');

  console.log('T52a the buttons');
  let { vp, pop } = await open();
  let r = await look(pop);
  R.check('T52a all off at the start, every study listed', r.list === ALL && r.on === '' && r.hidden === '', r);
  const row = () => pop.evaluate(() => {
    const box = (x) => x.getBoundingClientRect();
    const b = [...document.querySelectorAll('.mbtn')].filter((x) => x.offsetWidth), rel = document.getElementById('rbtn'), right = box(document.querySelector('aside')).right;
    const look = (x) => { const c = getComputedStyle(x); return [c.backgroundColor, c.fontSize, c.fontWeight, c.borderRadius, x.offsetHeight].join(); };
    return { text: b.map((x) => x.textContent).join(), oneRow: b.every((x) => box(x).top === box(b[0]).top), relSameRow: box(rel).top === box(b[0]).top,
      alike: look(rel) === look(b[0]) && !rel.children.length, inside: [...b, rel].every((x) => box(x).right <= right && x.scrollWidth <= x.clientWidth + 1) };
  });
  let w = await row();
  R.check('T52a a button for each modality among the priors, in one row; Relevant looks the same', w.text === 'CT,XR,US,MR,MG,NM' && w.oneRow && w.alike && w.inside, w);
  r = await mod(pop, 'CT');
  R.check('T52a CT: also "CT, OT"; the current study and the unknown modality stay', r.on === 'CT' && r.list === 'CHEST AP|CTA|OUTSIDE|SKULL|SPINE' && r.hidden === '6 priors hidden \u00b7 Show all', r);
  r = await mod(pop, 'US');
  R.check('T52a CT and US together, "US, SR" counts as US', r.on === 'CT US' && r.list === 'CHEST AP|RENAL|CTA|OUTSIDE|SKULL|SPINE', r);
  await mod(pop, 'CT'); await mod(pop, 'US'); r = await mod(pop, 'XR');
  R.check('T52a XR covers fluoroscopy', r.on === 'XR' && r.list === 'CHEST AP|ESOPHAGRAM|OUTSIDE|AXIAL', r);
  await mod(pop, 'XR'); r = await mod(pop, 'MR');
  R.check('T52a MR', r.on === 'MR' && r.list === 'CHEST AP|MRA|OUTSIDE', r);
  await mod(pop, 'MR'); r = await mod(pop, 'MG');
  R.check('T52a MG', r.on === 'MG' && r.list === 'CHEST AP|OUTSIDE|MAMMO|AXIAL', r);
  await mod(pop, 'MG'); r = await mod(pop, 'NM');
  R.check('T52a NM also lists the PET exam, as CT does', r.on === 'NM' && r.list === 'CHEST AP|OUTSIDE|SKULL|WHOLE', r);
  r = await press(pop, '#hidn');
  R.check('T52a "Show all" switches everything off', r.list === ALL && r.on === '' && r.hidden === '', r);

  const only = async (n) => { await vp.evaluate((n) => { document.querySelectorAll('.studyBrowserItem').forEach((it, i) => { if (!n.includes(i)) it.remove(); }); }, n); await sleep(5000); await vp.evaluate(() => window.__T.swRender()); await sleep(400); };
  console.log('T52b with Relevant, and a ticked prior');
  await press(pop, '#rbtn'); r = await mod(pop, 'CT');
  R.check('T52b Relevant + CT: only the chest CT', r.rel && r.list === 'CHEST AP|CTA', r);
  await press(pop, '#hidn');
  await (await pop.$$('#list .study'))[3].click(); await sleep(900);
  r = await mod(pop, 'CT');
  R.check('T52b a ticked MR stays listed', r.list === 'CHEST AP|CTA|MRA|OUTSIDE|SKULL|SPINE', r);

  console.log('T52c one study only');
  await vp.evaluate(() => window.__T.save());
  await pop.close(); await vp.close();
  ({ vp, pop } = await open());
  r = await look(pop);
  R.check('T52c the next viewer page starts with the buttons off', r.list === ALL && r.on === '', r);
  await mod(pop, 'CT');
  await vp.evaluate(() => { const it = document.querySelectorAll('.studyBrowserItem'); it[0].parentNode.insertBefore(it[1], it[0]); });
  await sleep(5000); await vp.evaluate(() => window.__T.swRender()); await sleep(400);
  r = await look(pop);
  R.check('T52c another current study on the same page turns them off', r.on === '' && r.list.split('|').length === NAMES.length, r);

  // left: US (now the current study, so no button for it), XR, CT, MR, RF
  await only([0, 1, 2, 3, 4]); w = await row();
  R.check('T52c only the modalities among the priors have a button, all in one row with Relevant', w.text === 'CT,XR,MR' && w.relSameRow && w.inside, w);
  console.log('T52d which button a study belongs to');
  const CASES = [['CR', '', 'XR'], ['DX', '', 'XR'], ['DR', '', 'XR'], ['RG', '', 'XR'], ['RF', '', 'XR'], ['XA', '', 'XR'], ['', 'DX, PR XR CHEST AP', 'XR'], ['PT, CT', 'PET', 'CT+NM'], ['PT', 'SKULL TO THIGH', 'CT+NM'], ['CT', 'PET/CT WHOLE BODY', 'CT+NM'], ['', 'PT, CT SKULL TO THIGH', 'CT+NM'], ['', 'PET WHOLE BODY', 'CT+NM'], ['NM, CT', 'SPECT', 'CT+NM'], ['MG, SR', '', 'MG'], ['', 'MAMMO SCREENING', 'MG'], ['', 'NM BONE SCAN', 'NM'], ['BMD', '', 'MG+XR'], ['DX', 'DEXA AXIAL SKELETON', 'MG+XR'], ['OT', 'BONE DENSITY STUDY', 'MG+XR'], ['', 'BONE MINERAL DENSITOMETRY', 'MG+XR'], ['ES', 'COLONOSCOPY', ''], ['XC', 'WOUND PHOTO', ''], ['ECG', 'RESTING', ''],
    ['US', 'BREAST LIMITED LEFT', 'MG+US'], ['', 'US, SR BREAST COMPLETE', 'MG+US'], ['MR', 'BREASTS W/ + W/O', 'MG+MR'], ['', 'MRI BREAST BILATERAL', 'MG+MR'], ['CT', 'BREAST', 'CT'],
    ['CT', 'CT ANGIOGRAPHY CHEST', 'CT'], ['CT, XA', 'CTA HEAD', 'CT'], ['', 'CT, XA CT ANGIO ABDOMEN', 'CT'], ['XA', 'ANGIOGRAM CT RUNOFF', 'CT'], ['', 'CTA NECK', 'CT'], ['XA', 'RENAL ANGIOGRAM', 'XR'], ['', 'CT, XA RENAL ANGIOGRAM', 'CT+XR'], ['MR', 'MR ANGIOGRAM NECK', 'MR'], ['IVUS', 'CORONARY', 'US'], ['PT, MR', 'PET/MR BRAIN', 'CT+MR+NM'], ['', 'CT, SR HEAD^TRAUMA', 'CT'], ['SR', 'CT ABDOMEN', 'CT'], ['', 'CHEST, PA AND LATERAL 2 VIEWS', 'XR'], ['MG', 'MAMMO', 'MG'], ['NM', 'BONE SCAN', 'NM'], ['', 'MR ARTHROGRAM', 'MR'], ['OT', 'SCAN', ''], ['', '', '']];
  const got = await vp.evaluate((cs) => cs.map(([m, desc]) => [...window.__T.swModGroups({ mod: m, desc })].sort().join('+')), CASES);
  R.check('T52d codes, combined codes and names', got.every((g, i) => g === CASES[i][2]), got);

  console.log('T52e the dates');
  const d = await pop.evaluate(() => {
    const n = [...document.querySelectorAll('#list .study')].find((x) => x.querySelector('.tml'));
    const dp = n.querySelector('.dp'), t = n.querySelector('.tml');
    const base = (e) => { const k = document.createElement('span'); k.style.cssText = 'display:inline-block;width:0;height:0'; e.appendChild(k); const y = k.getBoundingClientRect().bottom; e.removeChild(k); return y; };
    return { px: getComputedStyle(dp).fontSize, off: Math.abs(base(dp) - base(t)), apart: dp.getBoundingClientRect().left - t.getBoundingClientRect().right, inside: t.getBoundingClientRect().left >= n.querySelector('.meta').getBoundingClientRect().left };
  });
  R.check('T52e 13 px, on the time\u2019s baseline, nothing overlapping', d.px === '13px' && d.off < 0.6 && d.apart > 0 && d.inside, d);
  R.check('T52 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
