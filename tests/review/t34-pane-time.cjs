// v4.12.0 (v4.13.0: own line): the real viewer writes the pane's date and time as SEPARATE text nodes, so the time kept
// the overlay's own blue and read like a second year. The time is now muted orange (the pop-out
// list's time color), semi-bold, at the overlay's own size, also when split across nodes.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const shot = process.argv[3];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');

(async () => {
  const R = results();
  const browser = await launch();
  const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
  const vp = await ctx.newPage();
  const errs = [];
  vp.on('pageerror', (e) => errs.push(e.message));
  await vp.setViewportSize({ width: 1500, height: 900 });
  await vp.goto(HOST + '/viewer/view/123456789');
  await sleep(3500);
  await vp.evaluate(() => window.__mock.load(2, 1, 0, 'test')); await sleep(800);
  // Rebuild each pane's top-right block the way the real viewer does (React: one node per value).
  await vp.evaluate(() => {
    const L = [['CT CHEST W CONTRAST', ['Dec 17, 2026', ' ', '09:15:00', ' ', 'CST']], ['CT ABDOMEN PELVIS WO CON', ['Sep 15, 2026', ' ', '20:24:32', ' ', 'CST']], ['CT CHEST WO', ['Mar 1, 2024', ' ', '08:05:10', ' ', 'CST']], ['XR CHEST', ['Oct 5, 2026 11:11:00 CST']]];
    document.querySelectorAll('.imageViewerViewportOverlay .topright').forEach((tr, i) => {
      const [desc, parts] = L[i % L.length];
      tr.className = 'topright2 topRight'; tr.style.textAlign = 'right'; tr.style.font = '15px sans-serif';
      tr.textContent = '';
      const d0 = document.createElement('div'); d0.textContent = desc; tr.appendChild(d0);
      const d1 = document.createElement('div'); d1.dataset.line = 'date'; for (const p of parts) { const n = document.createTextNode(p); d1.appendChild(n); if (i === 1 && p === '20:24:32') window.__timeNode = n; } tr.appendChild(d1);
      const d2 = document.createElement('div'); d2.style.cssText = 'color:#ff0;font-style:italic;font-weight:700'; d2.textContent = '**Old study date**'; tr.appendChild(d2);
      const d3 = document.createElement('div'); d3.textContent = 'Acq: 20:26:08.97'; tr.appendChild(d3);
      const d4 = document.createElement('div'); d4.textContent = 'Loc: F204.0'; tr.appendChild(d4);
    });
  });
  await sleep(2500);
  const read = () => vp.evaluate(() => [...document.querySelectorAll('[data-line="date"]')].map((l) => {
    const t = l.querySelector('.prv-t'), d = l.querySelector('.prv-d');
    const tr = t && t.getBoundingClientRect(), dr = d && d.getBoundingClientRect();
    return { below: !!(tr && dr && tr.top >= dr.bottom - 2 && Math.abs(tr.right - dr.right) < 3), text: l.textContent.replace(/\s+/g, ' ').replace(/(\d{4})(\d{2}:)/, '$1 $2').trim(), t: t ? { txt: t.textContent, c: getComputedStyle(t).color, w: getComputedStyle(t).fontWeight, fs: getComputedStyle(t).fontSize } : null, d: d ? { c: getComputedStyle(d).color, fs: getComputedStyle(d).fontSize } : null };
  }));
  const a = await read();
  console.log('T34a split date/time nodes');
  R.check('T34a every pane\u2019s line still reads date then time', a.every((x) => /^\w{3} \d{1,2}, \d{4} \d{2}:\d{2}:\d{2} CST$/.test(x.text)), a.map((x) => x.text));
  R.check('T34a the time is wrapped on every pane (split and single-node lines)', a.every((x) => x.t && /^\d{2}:\d{2}:\d{2} CST$/.test(x.t.txt)), a);
  R.check('T34a v4.13.0: the time is on its own line under the date, right edges lined up', a.every((x) => x.below), a.map((x) => x.below));
  R.check('T34a the time is muted orange #c47f36', a.every((x) => x.t && x.t.c === 'rgb(196, 127, 54)'), a.map((x) => x.t && x.t.c));
  R.check('T34a the time is semi-bold, not bold', a.every((x) => x.t && x.t.w === '600'), a.map((x) => x.t && x.t.w));
  R.check('T34a the time is smaller than the date', a.every((x) => x.t && x.d && parseFloat(x.t.fs) <= parseFloat(x.d.fs)), a.map((x) => [x.t && x.t.fs, x.d && x.d.fs]));
  if (shot) {
    await vp.evaluate(() => { document.querySelectorAll('.imageViewerViewportOverlay').forEach((o) => { o.style.background = '#000'; }); });
    await vp.screenshot({ path: shot });
  }
  console.log('T34b viewer rewrites the time node');
  await vp.evaluate(() => { window.__timeNode.nodeValue = '21:00:00'; });
  await sleep(2600);
  const b = await read();
  R.check('T34b after the viewer changes the time, the line is redone with the new time once', b[1].text === 'Sep 15, 2026 21:00:00 CST' && b[1].t && /21:00:00/.test(b[1].t.txt), b[1]);
  console.log('T34c switch off puts the lines back');
  await vp.evaluate(() => { const T = window.__T; T.cfg.paneDatePill = false;  });
  await sleep(2600);
  const c = await vp.evaluate(() => [...document.querySelectorAll('[data-line="date"]')].map((l) => ({ text: l.textContent, spans: l.querySelectorAll('span').length })));
  R.check('T34c with the date line off, no spans and the text is as the viewer wrote it', c.every((x) => x.spans === 0) && c[0].text === 'Dec 17, 2026 09:15:00 CST', c);
  R.check('T34 no page errors', errs.length === 0, errs);
  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
