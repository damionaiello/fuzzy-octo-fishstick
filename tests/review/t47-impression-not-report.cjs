// v4.23.x: two things that are not a report no longer show as one in the impression box:
// an SR holding CT dose / acquisition details, and the page's "OnePacs version x.y.z" footer.
// Invented text only.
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
  await sleep(2500);
  const viaSr = (h) => vp.evaluate(async (html) => {
    const real = window.fetch;
    window.fetch = async (u) => /contentType=application/.test(String(u)) ? new Response('no', { status: 404 }) : new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
    try { const x = await window.__T.srReadOne({ sopInstanceUid: 'x.' + Math.random(), urls: { 0: '/wadop?studyUID=1&seriesUID=2&objectUID=' + Math.random() } }, { how: 'test' }); return { ok: x.ok, why: x.why || '', imp: x.impression || '' }; }
    finally { window.fetch = real; }
  }, h);
  const dose = '<p>KVP:</p><p>120 kV</p><p>Rotation Time:</p><p>0.30 s</p><p>Identification of the X-Ray Source:</p><p>A</p><p>Tin Filter:</p><p>False</p><p>Tube Type:</p><p>-</p><p>Scan Number:</p><p>501</p><p>Nominal Single Collimation Width:</p><p>0.60 mm</p><p>X-Ray Filter Material:</p><p>None</p>';
  let r = await viaSr(dose);
  R.check('T47a a CT dose SR is not taken as a report', r.ok === false && /dose details/.test(r.why), r);
  r = await viaSr('<p>FINDINGS:</p><p>Technique: 120 kVp, CTDIvol 8 mGy, DLP 300.</p><p>The lungs are clear.</p><p>IMPRESSION:</p><p>No acute findings.</p><p>Signed By Sample MD, Pat</p>');
  R.check('T47b a real report that mentions dose numbers still reads', r.ok === true && r.imp === 'No acute findings.', r);
  r = await viaSr('<p>FINDINGS:</p><p>Technique: 120 kVp, CTDIvol 8 mGy, DLP 300 mGy-cm.</p><p>The lungs are clear.</p><p>Signed By Sample MD, Pat</p>');
  R.check('T47b a FINDINGS-only report that mentions dose numbers still reads', r.ok === true && /lungs are clear/.test(r.imp), r);
  const p = await vp.evaluate(() => { const x = window.__T.parseReport('<div>OnePacs version 17.7.44.779</div>'); return { imp: x.impression, sec: x.section }; });
  R.check('T47c a page with only the "OnePacs version" footer has no report text', p.imp === '', p);
  const p2 = await vp.evaluate(() => window.__T.parseReport('<p>Lumbar spine, two views.</p><p>No acute fracture.</p><div>OnePacs version 17.7.44.779</div>').impression);
  R.check('T47c the footer is left out of the last section', p2 && !/OnePacs version/.test(p2) && /No acute fracture/.test(p2), p2);
  // v4.23.x: an impression read from an SR offers Full report, which opens that SR's own page.
  const full = await vp.evaluate(async () => {
    const real = window.fetch, opened = [];
    const realOpen = window.open; window.open = (u) => { opened.push(String(u)); return null; };
    window.fetch = async (u) => /contentType=application/.test(String(u)) ? new Response('no', { status: 404 }) : new Response('<p>IMPRESSION:</p><p>No acute findings.</p><p>Signed By Sample MD, Pat</p>', { status: 200, headers: { 'content-type': 'text/html' } });
    try {
      const x = await window.__T.srReadOne({ sopInstanceUid: 'full.1', urls: { 0: '/wadop?studyUID=1&seriesUID=2&objectUID=77' } }, { how: 'test' });
      const box = document.createElement('div'); box.innerHTML = '<div data-imp-title></div><div data-imp-body></div><div data-imp-foot></div>'; document.body.appendChild(box);
      window.__T.impFill(x, box);
      const a = box.querySelector('[data-imp-full]');
      if (a) a.click();
      const out = { url: x.url || '', kind: x.urlKind || '', link: !!a, title: a ? a.title : '', opened };
      box.remove(); return out;
    } finally { window.fetch = real; window.open = realOpen; }
  });
  R.check('T47d an SR impression carries the SR page address', /\/wadop\?studyUID=1&seriesUID=2&objectUID=77$/.test(full.url) && full.kind === 'sr', full);
  R.check('T47d the box shows Full report for it, and a click opens that page', full.link && /SR report/.test(full.title) && full.opened.length === 1 && /objectUID=77$/.test(full.opened[0]), full);
  R.check('T47 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
