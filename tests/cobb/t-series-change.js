// Smooth series changes: OnePacs builds a new pane element for every series change. The script's frame,
// age and date colors and hidden history line must be on it by the time it is painted, so nothing pops
// in later and the image is never resized in front of the reader; and scrolling slices must stay cheap.
const { open, check, summary } = require('./harness');
(async () => {
  const h = await open({ cfg: { debug: false } }); const { page } = h;
  await page.evaluate(() => {
    const st = document.createElement('style');
    st.textContent = '#grid{grid-template:minmax(0,1fr) minmax(0,1fr) / minmax(0,1fr) minmax(0,1fr)!important}.viewportContainer{position:relative;min-height:0;min-width:0;border:1px solid #333;overflow:hidden}.removable,.imageViewerViewport{position:absolute;inset:0}.imageViewerViewport canvas{display:block}.imageViewerViewportOverlay{position:absolute;inset:0;pointer-events:none;color:#9ccef9}.topleft,.topright,.bottomright{position:absolute;top:20px}.topleft{left:20px}.topright{right:20px;text-align:right}.bottomright{right:20px;top:auto;bottom:20px}';
    document.head.appendChild(st);
    for (const e of cornerstone.getEnabledElements().slice()) cornerstone.disable(e.element);
    const grid = document.getElementById('grid'); grid.innerHTML = '';
    cornerstone.metaData.addProvider((type, id) => type === 'generalStudyModule' && /^mock/.test(id) ? { studyInstanceUID: /prior/.test(id) ? '1.2.3.2' : '1.2.3.1' } : undefined);
    window.OHIF.viewer = { Studies: { all: () => [{ studyInstanceUid: '1.2.3.1', studyDate: '20261218' }, { studyInstanceUid: '1.2.3.2', studyDate: '20250103' }] } };
    const line = (p, t, c) => { const d = document.createElement('div'); if (c) d.className = c; d.textContent = t; p.appendChild(d); return d; };
    // As the recording shows it: an empty pane with only "Img: false/72", then image and text together.
    window.__put = (i, img, wait) => {
      const vc = grid.children[i]; const old = vc.querySelector('.imageViewerViewport'); if (old) cornerstone.disable(old);
      vc.innerHTML = '';
      const rem = document.createElement('div'); rem.className = 'removable';
      const el = document.createElement('div'); el.className = 'imageViewerViewport';
      const ov = document.createElement('div'); ov.className = 'imageViewerViewportOverlay';
      const [tl, tr, br] = ['topleft', 'topright', 'bottomright'].map((c) => { const d = document.createElement('div'); d.className = c; ov.appendChild(d); return d; });
      const n = line(br, 'Img: false/72', 'img');
      rem.append(el, ov); vc.appendChild(rem); cornerstone.enable(el);
      return new Promise((res) => setTimeout(() => cornerstone.loadImage(img).then((im) => {
        cornerstone.displayImage(el, im);
        line(tl, 'TEST, PATIENT'); line(tl, 'M 075Y'); line(tl, 'cough (Hx)', 'hx'); line(tr, 'CT CHEST WO'); line(tr, (/prior/.test(img) ? 'Jan 3, 2025' : 'Dec 18, 2026') + ' 09:40:33 CST'); n.textContent = 'Img: 1/72'; res();
      }), wait));
    };
    for (let i = 0; i < 4; i++) { const v = document.createElement('div'); v.className = 'viewportContainer'; grid.appendChild(v); window.__put(i, 'mock://ax/' + i, 0); }
    // What each painted frame shows for a pane, sampled just after the frame.
    window.__film = (i, ms) => new Promise((res) => {
      const out = [], t0 = performance.now(), ch = new MessageChannel();
      const look = () => {
        const el = grid.children[i].querySelector('.imageViewerViewport'), ov = grid.children[i].querySelector('.imageViewerViewportOverlay');
        const en = cornerstone.getEnabledElement(el), hx = ov.querySelector('.hx');
        out.push({ t: Math.round(performance.now() - t0), text: !!hx, frame: parseFloat(el.style.borderTopWidth) > 0, col: el.dataset.prvFrame || '', date: !!ov.querySelector('.prv-date'), age: !!ov.querySelector('.prv-age'), hid: !!hx && hx.classList.contains('prv-hist-hide'), scale: en.image && en.viewport ? +en.viewport.scale.toFixed(4) : 0 });
        if (performance.now() - t0 < ms) requestAnimationFrame(() => ch.port2.postMessage(0)); else res(out);
      };
      ch.port1.onmessage = look; requestAnimationFrame(() => ch.port2.postMessage(0));
    });
  });
  await page.waitForTimeout(3500);

  const film = async (i, img, wait, ms = 2200) => page.evaluate(([i, img, wait, ms]) => { window.__put(i, img, wait); return window.__film(i, ms); }, [i, img, wait, ms]);
  const judge = (f) => { const s = f.filter((x) => x.text), bad = s.filter((x) => !(x.frame && x.date && x.age && x.hid)); return { painted: s.length, bad: bad.length, badMs: bad.length ? bad[bad.length - 1].t - s[0].t : 0, scales: [...new Set(s.map((x) => x.scale).filter(Boolean))] }; };
  let worst = 0, sizes = 1;
  for (const [k, wait] of [40, 180, 0, 90].entries()) {
    const j = judge(await film(0, 'mock://step/' + k, wait));
    worst = Math.max(worst, j.badMs); sizes = Math.max(sizes, j.scales.length);
    check('step ' + (k + 1) + ' (image after ' + wait + ' ms): dressed in every painted frame', j.painted > 5 && j.bad === 0, j);
    check('step ' + (k + 1) + ': the image keeps one size', j.scales.length === 1, j.scales);
  }
  console.log('  longest undressed: ' + worst + ' ms, most image sizes in one step: ' + sizes);
  const pf = await film(0, 'mock://prior/1', 60);
  const cols = [...new Set(pf.filter((x) => x.text).map((x) => x.col.split('|')[1]))];
  check('a prior loaded into the pane has the prior color from its first painted frame', cols.length === 1 && /^#(e2b3ff|bf5af2)$/i.test(cols[0]), cols);
  check('its date is marked as a prior', await page.evaluate(() => document.querySelector('.prv-date').dataset.prvKind === 'prior'));

  // Fast stepping
  const fast = await page.evaluate(async () => { for (let k = 0; k < 15; k++) { window.__put(0, 'mock://fast/' + k, 20); await new Promise((r) => setTimeout(r, 70)); } return window.__film(0, 600); });
  check('fifteen quick steps end dressed', judge(fast).bad === 0 && fast.at(-1).text, judge(fast));

  // Scrolling rewrites the image number: next to no work. Counted from the script's own performance check.
  await page.waitForTimeout(600);
  const job = () => page.evaluate(() => { const l = window.__panRevertPerf().split('\n'); const n = (k) => { const x = l.find((s) => s.startsWith('  ' + k + ': ')); if (!x) return { n: 0, avg: 0 }; const v = x.slice(k.length + 4).split(', '); return { n: +v[0], avg: +v[1], max: +v[2] }; }; return { a: n('series change'), b: n('series change, second look') }; });
  const before = await job();
  await page.evaluate(async () => { const t = document.querySelector('.img'); for (let k = 0; k < 200; k++) { t.replaceChildren(document.createTextNode('Img: ' + k + '/200')); await new Promise((r) => setTimeout(r, 4)); } });
  const after = await job();
  console.log('  cost per run: ' + JSON.stringify(after));
  check('scrolling 200 slices starts none of this work', after.a.n === before.a.n && after.b.n === before.b.n, { before, after });

  // A new layout replaces the whole grid: still followed
  await page.evaluate(() => { const g = document.getElementById('grid'); for (const el of g.querySelectorAll('.imageViewerViewport')) cornerstone.disable(el); });
  await page.evaluate(() => { const g = document.getElementById('grid'); g.innerHTML = ''; for (let i = 0; i < 2; i++) { const v = document.createElement('div'); v.className = 'viewportContainer'; g.appendChild(v); window.__put(i, 'mock://lay/' + i, 0); } });
  const lay = judge(await page.evaluate(() => window.__film(1, 600)));
  check('panes of a new layout are dressed at once too', lay.bad === 0 && lay.painted > 5, lay);

  // Off: as before, the timed checks do it
  await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('gm:onepacs-pan-revert-config') || '{}'); c.smoothSwitch = false; localStorage.setItem('gm:onepacs-pan-revert-config', JSON.stringify(c)); });
  await page.waitForTimeout(4500);
  const off = judge(await film(0, 'mock://off/1', 40, 3000));
  check('switched off: the timed checks still dress the pane', off.bad > 0 && off.bad < off.painted, off);
  check('no page errors', h.errors.length === 0, h.errors);
  await h.browser.close();
  process.exit(summary() ? 1 : 0);
})();
