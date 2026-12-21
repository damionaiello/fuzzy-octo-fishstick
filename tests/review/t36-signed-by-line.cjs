// v4.13.2: "Original Report Signed By LAST, FIRST on 04/20/2026 10:00" (words before "Signed By",
// date after "on") gives the signer and date, also when an earlier line looks like a signature.
// Also "read by", "interpreted by", "reported by" (owner: "signed by or read by or anything like that").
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
  const parse = (h) => vp.evaluate((x) => { const r = window.__T.parseReport(x); return { imp: r.impression, s: r.signer, at: r.signedAt }; }, h);
  const imp = '<p>IMPRESSION:</p><p>Expected postsurgical changes of right hip arthroplasty without periprosthetic fracture or malalignment.</p><p></p>';
  let r = await parse(imp + '<p>Original Report Signed By SAMPLE, PAT on 04/20/2026 10:00</p>');
  R.check('T36a one line: name and date', r.s === 'SAMPLE, PAT' && r.at === '04/20/2026 10:00' && /^Expected postsurgical/.test(r.imp), r);
  r = await parse('<p>Exam Signed On 04/19/2026</p>' + imp + '<p>Original Report Signed By SAMPLE, PAT on 04/20/2026 10:00</p>');
  R.check('T36b an earlier "Signed On" line does not hide it', r.s === 'SAMPLE, PAT' && r.at === '04/20/2026 10:00', r);
  r = await parse(imp + '<p>Original Report Signed By</p><p>SAMPLE, PAT on 04/20/2026 10:00</p>');
  R.check('T36c name on the next line', r.s === 'SAMPLE, PAT' && r.at === '04/20/2026 10:00', r);
  r = await parse(imp + '<p>Original Report Signed By SAMPLE, PAT on 04/20/2026 10:00</p><p>Signed By Unknown Unknown</p>');
  R.check('T36d a placeholder name after it is skipped', r.s === 'SAMPLE, PAT', r);
  r = await parse(imp + '<p>Electronically signed on Apr 20, 2026, 10:00:00 AM CDT by:</p><p>Doe, Jane MD</p>');
  R.check('T36e "Electronically signed on … by:" still works', r.s === 'Doe, Jane MD' && /Apr 20, 2026/.test(r.at), r);
  r = await parse(imp + '<p>Read by: SAMPLE, PAT MD on 04/20/2026 10:00</p>');
  R.check('T36f "Read by:" gives the signer', r.s === 'SAMPLE, PAT MD' && r.at === '04/20/2026 10:00', r);
  r = await parse(imp + '<p>Interpreted By Doe, Jane MD</p>');
  R.check('T36f "Interpreted By" gives the signer', r.s === 'Doe, Jane MD', r);
  r = await parse(imp + '<p>Dictated by: Roe, Sam</p><p>Final report reported by Doe, Jane MD on 04/21/2026 08:15</p>');
  R.check('T36f a sign/read line wins over "Dictated by"', r.s === 'Doe, Jane MD' && r.at === '04/21/2026 08:15', r);
  r = await parse('<p>IMPRESSION: The lesion was read by the prior radiologist as benign.</p><p>Signed By Doe, Jane MD</p>');
  R.check('T36f "read by" inside the impression text is not taken as the signer', r.s === 'Doe, Jane MD' && /read by the prior radiologist as benign/.test(r.imp), r);
  r = await parse('<p>IMPRESSION: The lesion was read by the prior radiologist as benign.</p>');
  R.check('T36f with no signature line, a sentence is not taken as a name', r.s === '', r);
  R.check('T36 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
