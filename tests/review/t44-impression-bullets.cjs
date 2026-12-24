// v4.22.2: an impression written as separate lines without numbers shows each line as a bullet.
// The report's own wrapping (a line broken mid-sentence) is joined back, not made a bullet.
// Numbered impressions and single-line ones are unchanged. Fake report text only.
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
  const imp = (lines) => vp.evaluate((ls) => window.__T.parseReport('<p>IMPRESSION:<br>' + ls.join('<br>') + '</p><p>Electronically signed on Jan 2, 2024 by:</p><p>Doe, Jane MD</p>').impression, lines);

  // Three findings on their own lines, the second wrapped by the report (invented text).
  let t = await imp([
    'No acute intracranial hemorrhage or mass effect in the brain',
    '2 mm nodule in the left lower lobe measuring slightly larger than on the earlier film, which',
    'may be due to technique. Finding is likely benign; a one-year follow-up CT can be considered for',
    'confirmation if clinically indicated.',
    'Small sliding hiatal hernia.',
  ]);
  R.check('T44a three lines become three bullets', t.split('\n').length === 3 && t.split('\n').every((l) => l.startsWith('\u2022 ')), t);
  R.check('T44a the wrapped finding is one bullet', /\u2022 2 mm nodule in the left lower lobe .* can be considered for confirmation if clinically indicated\.$/m.test(t), t);
  R.check('T44a the first and last findings are their own bullets', /^\u2022 No acute intracranial hemorrhage or mass effect in the brain$/m.test(t) && /^\u2022 Small sliding hiatal hernia\.$/m.test(t), t);

  t = await imp(['No acute intracranial hemorrhage or mass effect in the', 'brain.', 'Mild chronic small vessel change.']);
  R.check('T44b a line broken before a lower-case word is joined', t === '\u2022 No acute intracranial hemorrhage or mass effect in the brain.\n\u2022 Mild chronic small vessel change.', t);

  t = await imp(['1. No acute fracture.', '2. Mild degenerative change at the first', 'carpometacarpal joint.']);
  R.check('T44c a numbered impression keeps its numbers (no bullets)', !/\u2022/.test(t) && /^1\. No acute fracture\.$/m.test(t) && /2\. Mild degenerative change at the first carpometacarpal joint\./.test(t), t);

  t = await imp(['No acute cardiopulmonary process.']);
  R.check('T44d a one-line impression has no bullet', t === 'No acute cardiopulmonary process.', t);

  t = await imp(['Mild cardiomegaly with small bilateral pleural effusions, likely related to fluid overload, and', 'Superimposed infection cannot be excluded.']);
  R.check('T44e a full-width line without a full stop is joined even if the next starts with a capital', !/\u2022/.test(t) && /fluid overload, and Superimposed/.test(t), t);

  // v4.26.3: SR pages put a blank line after every line; a sentence that wraps stays one bullet.
  t = await imp(['No acute hemorrhage.', '', 'The ventricles are mildly prominent and asymmetric,', '', 'follow-up imaging with contrast is suggested to', '', 'exclude an underlying lesion.']);
  R.check('T44g blank lines between wrapped lines do not split a sentence', t === '\u2022 No acute hemorrhage.\n\u2022 The ventricles are mildly prominent and asymmetric, follow-up imaging with contrast is suggested to exclude an underlying lesion.', t);
  t = await imp(['Mild degenerative change of the lumbar spine with', '', 'Grade 1 anterolisthesis at L4-5.', '', 'No acute fracture.']);
  R.check('T44g a line ending in a joining word continues, even before a capital', t === '\u2022 Mild degenerative change of the lumbar spine with Grade 1 anterolisthesis at L4-5.\n\u2022 No acute fracture.', t);
  await vp.evaluate(() => { window.__T.cfg.impressionBullets = false; });
  t = await imp(['No acute hemorrhage.', 'Mild chronic small vessel change.']);
  R.check('T44f the setting turns bullets off', !/\u2022/.test(t), t);
  R.check('T44 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
