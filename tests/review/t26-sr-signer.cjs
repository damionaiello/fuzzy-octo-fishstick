// v4.2.2: an SR prior whose own signer field is a placeholder ("s:-- - UNKOWN, Verifying Organization")
// shows the name from the report text instead ("Signed By <name>", with or without a colon).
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
  const ok = (n) => vp.evaluate((x) => window.__T.rptOkName(x), n);
  R.check('T26a the SR placeholder "s:-- - UNKOWN, Verifying Organization" is not a name', !(await ok('s:-- - UNKOWN, Verifying Organization')));
  R.check('T26a "Unknown Unknown" is still not a name', !(await ok('Unknown Unknown')));
  R.check('T26a a real name with credentials is a name', await ok('Sample M.D., F.A.C.R., Pat A'));
  const page = '<p>This is not a cyst or fluid collection.</p><p>Impression:</p><p>Solid mass right chest may represent lipoma.</p><p>Signed By Sample M.D., F.A.C.R., Pat A</p><p>This page was generated from a DICOM Structured Report</p>';
  const p = await vp.evaluate((h) => { const r = window.__T.parseReport(h); return { imp: r.impression, signer: r.signer }; }, page);
  R.check('T26b "Signed By <name>" (no colon) gives the signer', p.signer === 'Sample M.D., F.A.C.R., Pat A', p);
  R.check('T26b the impression is read', p.imp === 'Solid mass right chest may represent lipoma.', p);
  const p2 = await vp.evaluate(() => window.__T.parseReport('<p>IMPRESSION: Normal.</p><p>SIGNED BY: Doe, Jane MD</p>').signer);
  R.check('T26b "SIGNED BY: <name>" still works', p2 === 'Doe, Jane MD', p2);
  // The SR read path with the page only (the DICOM copy is not available here).
  const r = await vp.evaluate(async (h) => {
    const real = window.fetch;
    window.fetch = async (u) => /contentType=application/.test(String(u)) ? new Response('no', { status: 404 }) : new Response(h, { status: 200, headers: { 'content-type': 'text/html' } });
    try { const x = await window.__T.srReadOne({ sopInstanceUid: '9.9.9', urls: { 0: '/wadop?studyUID=1&seriesUID=2&objectUID=3' } }, { how: 'test' }); return { ok: x.ok, signer: x.signer, imp: x.impression }; }
    catch (e) { return { err: e.message }; } finally { window.fetch = real; }
  }, page);
  R.check('T26c the SR box gets the signer from the report page', r.ok && r.signer === 'Sample M.D., F.A.C.R., Pat A', r);
  // v4.2.2: no impression -> the whole FINDINGS block down to the signature, label lines included.
  const fpage = '<p><b>Finding</b>:</p><p>MRN: 12345</p><p>Date of Exam: 10/17/2022 02:32</p><p>Exam Description: XR Chest Portable</p><p>Exam:</p><p></p><p>Portable chest upright 2:12 AM:</p><p>INDICATION: Chest pain</p><p></p><p>Comparison:</p><p>6/18/2012</p><p>NUMBER OF IMAGES: 1</p><p>The lungs are clear.</p><p>The cardiac silhouette is at the upper normal.</p><p>No acute findings.</p><p>Location: 62</p><p></p><p>Signed By Sample MD, Jon</p>';
  const f = await vp.evaluate((h) => { const r = window.__T.parseReport(h); return { imp: r.impression, sec: r.section, signer: r.signer }; }, fpage);
  R.check('T26d no impression: FINDINGS runs from "Finding:" to the signature', f.sec === 'FINDINGS' && /^MRN: 12345/.test(f.imp) && /INDICATION: Chest pain/.test(f.imp) && /The lungs are clear\./.test(f.imp) && /Location: 62$/.test(f.imp) && !/Signed/.test(f.imp), f);
  R.check('T26d label lines keep their own line', /MRN: 12345\nDate of Exam/.test(f.imp) && /NUMBER OF IMAGES: 1\nThe lungs/.test(f.imp), f.imp);
  R.check('T26d signer from "Signed By"', f.signer === 'Sample MD, Jon', f.signer);
  // The SR's own text: a "FINDING" container whose text repeats the heading.
  const f2 = await vp.evaluate(() => window.__T.parseReport('<p>FINDING:</p><p>Finding:</p><p>MRN: 1</p><p>The lungs are clear.</p><p>Signed By Sample MD, Jon</p>').impression);
  R.check('T26d a repeated "Finding:" heading is not the whole answer', /MRN: 1/.test(f2) && /lungs are clear/.test(f2) && !/^Finding:/.test(f2), f2);
  const f3 = await vp.evaluate(() => window.__T.parseReport('<p>FINDINGS: Normal heart.</p><p>Lungs clear.</p><p>IMPRESSION: Normal chest.</p>').impression);
  R.check('T26d an IMPRESSION still wins over FINDINGS', f3 === 'Normal chest.', f3);
  R.check('T26 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
