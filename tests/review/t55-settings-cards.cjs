// v4.33.0: the ⚙ panel's pages are short lists of cards (one per feature) instead of long lists.
// Nothing may be lost on the way: every setting still has a place, saved settings still load,
// and search, "Changed only", Reset and the backup file work as before.
const fs = require('fs');
const { launch, newContext, sleep, results, HOST } = require('./harness.cjs');
const script = process.argv[2];
const prelude = fs.readFileSync(__dirname + '/viewer-prelude.js', 'utf8');
const KEY = 'gm:onepacs-pan-revert-config';
const P = '[data-prv-panel] ';

(async () => {
  const R = results();
  const browser = await launch();
  async function viewer(seed) {
    const { ctx } = await newContext(browser, { script, viewerPrelude: prelude });
    if (seed) { const s = await ctx.newPage(); await s.goto(HOST + '/mock/sender.html'); await s.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [KEY, seed]); await s.close(); }
    const vp = await ctx.newPage(); const errs = [];
    vp.on('pageerror', (e) => errs.push(e.message));
    await vp.setViewportSize({ width: 1400, height: 950 });
    await vp.goto(HOST + '/viewer/view/123456789'); await sleep(2500);
    return { ctx, vp, errs };
  }
  const T = (p, fn, arg) => p.evaluate(fn, arg);
  const nav = async (vp, re) => { await T(vp, (re) => [...document.querySelectorAll('[data-prv-panel] .prv-nv')].find((b) => new RegExp(re).test(b.textContent)).click(), re); await sleep(200); };
  const card = (vp, re) => T(vp, (re) => { const c = [...document.querySelectorAll('[data-prv-panel] .prv-card')].find((x) => new RegExp(re).test(x.querySelector('.prv-sec').textContent)); if (!c) return null; return { open: c.classList.contains('prv-open'), rows: c.querySelectorAll('.prv-row').length, dim: c.querySelectorAll('.prv-dimrow').length, sw: !!c.querySelector('.prv-ch .prv-sw'), on: !!c.querySelector('.prv-ch .prv-sw.prv-on'), badge: (c.querySelector('.prv-n') || {}).textContent || '', more: (c.querySelector('.prv-mo') || {}).textContent || '', off: !!c.querySelector('.prv-offn') }; }, re);
  const clickCard = async (vp, re, sel) => { await T(vp, ([re, sel]) => { const c = [...document.querySelectorAll('[data-prv-panel] .prv-card')].find((x) => new RegExp(re).test(x.querySelector('.prv-sec').textContent)); c.querySelector(sel).click(); }, [re, sel]); await sleep(200); };
  const stored = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '{}'), KEY);

  console.log('T55a every setting has a place, on a page of cards');
  {
    const { ctx, vp, errs } = await viewer();
    const map = await T(vp, () => {
      const W = window.__T, pages = W.navResolve();
      const ids = new Set(); for (const g of W.SETTINGS) for (const it of g.items) if (!it.h) ids.add(W.itemId(it));
      const placed = new Set(); let other = 0, dup = [];
      for (const p of pages) for (const s of p.sections) {
        if (s.other) other += s.items.length;
        const here = new Set();
        for (const it of W.secAll(s)) { const id = W.itemId(it); if (here.has(id)) dup.push(p.id + '/' + s.t + ': ' + id); here.add(id); if (p.id !== 'common') placed.add(id); }
      }
      // every id a page names must be a real setting (a typo would silently drop a row)
      const bad = [];
      for (const p of W.NAV) for (const s of (p.sections || [])) for (const id of [].concat(s.master || [], s.ids || [], s.more || [], s.tail || [], s.free || [])) if (!ids.has(id)) bad.push(p.id + '/' + s.t + ': ' + id);
      const freeBad = [];
      for (const p of W.NAV) for (const s of (p.sections || [])) for (const id of (s.free || [])) if (!(s.ids || []).concat(s.more || []).includes(id)) freeBad.push(id);
      const masters = [];
      for (const p of pages) for (const s of p.sections) if (s.master) masters.push(s.master.type);
      return { total: ids.size, missing: [...ids].filter((id) => !placed.has(id)), other, dup, bad, freeBad, masters, pages: pages.map((p) => p.name) };
    });
    R.check('T55a every setting is on a page (none missing)', map.missing.length === 0, map.missing);
    R.check('T55a nothing is left in "Other settings"', map.other === 0, map.other);
    R.check('T55a every name a page lists is a real setting', map.bad.length === 0, map.bad);
    R.check('T55a no setting is listed twice in one card', map.dup.length === 0, map.dup);
    R.check('T55a a card\'s own switch is always an on/off setting', map.masters.length >= 15 && map.masters.every((t) => t === 'bool'), map.masters);
    R.check('T55a "works while off" rows belong to their card', map.freeBad.length === 0, map.freeBad);
    R.check('T55a the script has well over 200 settings and actions to place', map.total > 200, map.total);
    R.check('T55a no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T55b a page is a short list of cards; a card opens to its settings');
  {
    const { ctx, vp, errs } = await viewer();
    await T(vp, () => window.__T.togglePanel()); await sleep(400);
    await nav(vp, 'Mouse');
    const closed = await T(vp, () => { const b = document.querySelector('[data-prv-panel] .prv-body'); return { cards: b.querySelectorAll('.prv-card').length, open: b.querySelectorAll('.prv-card.prv-open').length, rows: b.querySelectorAll('.prv-row').length, h: b.scrollHeight, view: b.clientHeight }; });
    R.check('T55b Mouse & tools shows its features as cards', closed.cards >= 8, closed);
    R.check('T55b the cards start folded: no long list of rows', closed.open === 0 && closed.rows === 0, closed);
    R.check('T55b the folded page is at most two screens tall (it was about five)', closed.h <= closed.view * 2, closed);
    let c = await card(vp, 'After measuring');
    R.check('T55b a feature with one main switch shows it on the card', c && c.sw && c.on, c);
    await clickCard(vp, 'After measuring', '.prv-ch');
    c = await card(vp, 'After measuring');
    R.check('T55b a click opens the card', c.open && c.rows >= 4, c);
    R.check('T55b rarely used settings wait behind "More options"', /More options \(2\)/.test(c.more), c.more);
    const before = c.rows;
    await clickCard(vp, 'After measuring', '.prv-mo');
    c = await card(vp, 'After measuring');
    R.check('T55b "More options" shows them', c.rows === before + 2 && /Fewer options/.test(c.more), c);
    await nav(vp, 'Reports'); await nav(vp, 'Mouse');
    c = await card(vp, 'After measuring');
    R.check('T55b the card is still open after visiting another page', c.open && c.rows === before + 2, c);
    await clickCard(vp, 'After measuring', '.prv-ch');
    c = await card(vp, 'After measuring');
    R.check('T55b a second click folds it', !c.open && c.rows === 0, c);
    await T(vp, () => document.querySelector('[data-prv-panel] .prv-oa').click()); await sleep(250);
    const all = await T(vp, () => ({ open: document.querySelectorAll('[data-prv-panel] .prv-card.prv-open').length, cards: document.querySelectorAll('[data-prv-panel] .prv-card').length, btn: document.querySelector('[data-prv-panel] .prv-oa').textContent }));
    R.check('T55b "Open all" opens every card', all.open === all.cards && all.btn === 'Close all', all);
    await T(vp, () => document.querySelector('[data-prv-panel] .prv-oa').click()); await sleep(250);
    R.check('T55b "Close all" folds them again', await T(vp, () => document.querySelectorAll('[data-prv-panel] .prv-card.prv-open').length) === 0);
    await nav(vp, 'Keyboard');
    const kb = await T(vp, () => ({ open: document.querySelectorAll('[data-prv-panel] .prv-card.prv-open').length, cards: document.querySelectorAll('[data-prv-panel] .prv-card').length, kbs: document.querySelectorAll('[data-prv-panel] .prv-kb').length }));
    R.check('T55b the Keyboard page starts with its cards open', kb.cards >= 3 && kb.open === kb.cards && kb.kbs >= 9, kb);
    await nav(vp, 'Most used');
    const mu = await T(vp, () => ({ cards: document.querySelectorAll('[data-prv-panel] .prv-card').length, rows: document.querySelectorAll('[data-prv-panel] .prv-row').length }));
    R.check('T55b Most used stays one plain list', mu.cards === 0 && mu.rows === 12, mu);
    R.check('T55b no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T55c the switch on a card turns the feature on and off');
  {
    const { ctx, vp, errs } = await viewer();
    await T(vp, () => window.__T.togglePanel()); await sleep(400);
    await nav(vp, 'Reports');
    await clickCard(vp, 'impression', '.prv-ch .prv-sw');
    let c = await card(vp, 'impression');
    R.check('T55c the switch works without opening the card', !c.open && !c.on && (await T(vp, () => window.__T.cfg.priorImpression)) === false, c);
    R.check('T55c the card says 1 changed', /^1 changed/.test(c.badge), c.badge);
    R.check('T55c the change is saved', (await stored(vp)).priorImpression === false);
    await clickCard(vp, 'impression', '.prv-ch');
    c = await card(vp, 'impression');
    R.check('T55c open while off: its settings are dimmed and a note says why', c.open && c.off && c.dim >= 5, c);
    const rs = await T(vp, () => { const c = [...document.querySelectorAll('[data-prv-panel] .prv-card')].find((x) => /impression/.test(x.querySelector('.prv-sec').textContent)); const r = c.querySelector('.prv-mrow'); return { text: r.textContent, changed: r.classList.contains('prv-changed'), sw: r.querySelectorAll('.prv-sw').length }; });
    R.check('T55c the first line explains the switch, shows the default and has no second switch', /Default: on/.test(rs.text) && rs.changed && rs.sw === 0, rs);
    await clickCard(vp, 'impression', '.prv-mrow .prv-rs');
    c = await card(vp, 'impression');
    R.check('T55c its ↺ puts the feature back on; nothing stays dimmed', c.on && c.open && c.dim === 0 && !c.off && c.badge === '' && (await T(vp, () => window.__T.cfg.priorImpression)) === true, c);
    // a setting changed inside the card shows on the card and in the side menu
    await T(vp, () => { const c = [...document.querySelectorAll('[data-prv-panel] .prv-card')].find((x) => /impression/.test(x.querySelector('.prv-sec').textContent)); const r = [...c.querySelectorAll('.prv-row')].find((x) => /Impression button corner/.test(x.textContent)); const s = r.querySelector('select'); s.value = '1'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(200);
    c = await card(vp, 'impression');
    const side = await T(vp, () => { const b = [...document.querySelectorAll('[data-prv-panel] .prv-nv')].find((x) => /Reports/.test(x.textContent)); return (b.querySelector('i') || {}).textContent || ''; });
    R.check('T55c a change inside shows on the card and the side menu', /^1 changed/.test(c.badge) && side === '1' && (await T(vp, () => window.__T.cfg.impressionSide)) === 'right', { badge: c.badge, side });
    R.check('T55c no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T55d search still finds everything, and leads to the card');
  {
    const { ctx, vp, errs } = await viewer();
    await T(vp, () => window.__T.togglePanel()); await sleep(400);
    const find = async (w) => { await vp.locator(P + '.prv-q').fill(w); await sleep(350); return T(vp, () => ({ rows: [...document.querySelectorAll('[data-prv-panel] .prv-row .prv-t')].map((x) => x.textContent), cards: document.querySelectorAll('[data-prv-panel] .prv-card').length, heads: [...document.querySelectorAll('[data-prv-panel] .prv-sec')].map((x) => x.textContent) })); };
    let f = await find('wait before');
    R.check('T55d a setting behind "More options" is found by search', f.cards === 0 && f.rows.some((t) => /Wait before going back/.test(t)), f);
    f = await find('free rotate tool');
    R.check('T55d a card\'s own switch is found as a row with its switch', f.rows.some((t) => /Free rotate tool/.test(t)) && (await T(vp, () => !![...document.querySelectorAll('[data-prv-panel] .prv-row')].find((r) => /Free rotate tool/.test(r.textContent)).querySelector('.prv-sw'))), f);
    f = await find('counts as a click');
    R.check('T55d the timing settings moved beside their feature and are still found', f.rows.length >= 2 && f.heads.some((h) => /Mouse & tools/.test(h)), f);
    f = await find('wait before');
    await T(vp, () => document.querySelector('[data-prv-panel] .prv-sec.prv-go').click()); await sleep(400);
    const at = await T(vp, () => { const c = document.querySelector('[data-prv-panel] .prv-card.prv-open'); const b = document.querySelector('[data-prv-panel] .prv-body'); const r = c && [...c.querySelectorAll('.prv-row')].find((x) => /Wait before going back/.test(x.textContent)); const cr = c && c.getBoundingClientRect(), br = b.getBoundingClientRect(); return { page: (document.querySelector('[data-prv-panel] .prv-nv.prv-on') || {}).textContent, card: c && c.querySelector('.prv-sec').textContent, row: !!r, inView: !!c && cr.top >= br.top - 2 && cr.top < br.bottom, q: document.querySelector('[data-prv-panel] .prv-q').value }; });
    R.check('T55d a click on a result\'s heading opens its card on its page', /Mouse/.test(at.page) && at.card === 'After measuring' && at.row && at.inView && at.q === '', at);
    // Changed only
    await T(vp, () => { const W = window.__T; W.cfg.delayMs = 300; W.cfg.swMapH = 200; W.save(); W.togglePanel(); W.togglePanel(); }); await sleep(300);
    await T(vp, () => [...document.querySelectorAll('[data-prv-panel] .prv-chip')].find((b) => /Changed only/.test(b.textContent)).click()); await sleep(300);
    const ch = await T(vp, () => [...document.querySelectorAll('[data-prv-panel] .prv-row .prv-t')].map((x) => x.textContent));
    R.check('T55d "Changed only" lists exactly the changed settings', ch.length === 2 && ch.some((t) => /Wait before going back/.test(t)) && ch.some((t) => /Map height/.test(t)), ch);
    R.check('T55d no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T55e settings saved by an older version load unchanged, and a backup keeps them');
  {
    const seed = { version: '4.32.0', lengthToPan: false, returnTool: 'Stack', returnAfterTools: ['Ellipse', 'Angle'], swMapH: 212, priorImpression: false, impressionSide: 'right', delayMs: 275, panelW: 700, wlPresets: [{ n: 'Mine', ww: 350, wc: 45 }], cobbKey: { key: 'u' }, historySize: 120, seriesArrowsPlace: 'top' };
    const { ctx, vp, errs } = await viewer(seed);
    const got = await T(vp, (keys) => { const o = {}; for (const k of keys) o[k] = window.__T.cfg[k]; return o; }, Object.keys(seed).filter((k) => k !== 'version'));
    const same = Object.keys(got).filter((k) => JSON.stringify(got[k]) !== JSON.stringify(seed[k]));
    R.check('T55e every saved value is used as it was saved', same.length === 0, same.map((k) => [k, got[k]]));
    await T(vp, () => window.__T.togglePanel()); await sleep(400);
    const foot = await T(vp, () => document.querySelector('[data-prv-panel] .prv-ft .prv-grow').textContent);
    R.check('T55e the panel counts them as changed', /^1[0-9] changed/.test(foot), foot);
    await nav(vp, 'Mouse');
    const c = await card(vp, 'After measuring');
    R.check('T55e the card shows the saved switch (off) and its changed settings', c.sw && !c.on && /^4 changed/.test(c.badge), c);
    const [dl] = await Promise.all([vp.waitForEvent('download'), vp.locator(P + '.prv-btn', { hasText: 'Export' }).click()]);
    const file = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    const body = file.settings || file.cfg || file;
    const lost = Object.keys(seed).filter((k) => k !== 'version' && JSON.stringify(body[k]) !== JSON.stringify(seed[k]));
    R.check('T55e the backup file holds the same values under the same names', lost.length === 0, lost);
    R.check('T55e no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('T55f long help folds to three lines with a "more" link');
  {
    const { ctx, vp, errs } = await viewer();
    await T(vp, () => window.__T.togglePanel()); await sleep(400);
    await nav(vp, 'Series window');
    await clickCard(vp, 'Floating viewer', '.prv-ch');
    const h = await T(vp, () => { const c = [...document.querySelectorAll('[data-prv-panel] .prv-card')].find((x) => /Floating viewer/.test(x.querySelector('.prv-sec').textContent)); const hl = c.querySelector('.prv-hl'); const lh = parseFloat(getComputedStyle(hl).lineHeight) || 15; return { folded: hl.classList.contains('prv-cl'), lines: Math.round(hl.clientHeight / lh), more: (c.querySelector('.prv-rm') || {}).textContent, full: hl.textContent.length }; });
    R.check('T55f a long explanation shows three lines and "more"', h.folded && h.lines <= 3 && h.more === 'more' && h.full > 200, h);
    await clickCard(vp, 'Floating viewer', '.prv-rm');
    const h2 = await T(vp, () => { const c = [...document.querySelectorAll('[data-prv-panel] .prv-card')].find((x) => /Floating viewer/.test(x.querySelector('.prv-sec').textContent)); const hl = c.querySelector('.prv-hl'); return { folded: hl.classList.contains('prv-cl'), more: (c.querySelector('.prv-rm') || {}).textContent, fits: hl.scrollHeight <= hl.clientHeight + 2 }; });
    R.check('T55f "more" shows all of it, with "less" to fold it again', !h2.folded && h2.more === 'less' && h2.fits, h2);
    await nav(vp, 'Layout');
    await clickCard(vp, 'Split layout', '.prv-ch');
    const short = await T(vp, () => { const c = [...document.querySelectorAll('[data-prv-panel] .prv-card')].find((x) => /Split layout/.test(x.querySelector('.prv-sec').textContent)); return { hl: c.querySelectorAll('.prv-hl').length, rm: c.querySelectorAll('.prv-rm').length, cl: c.querySelectorAll('.prv-hl.prv-cl').length }; });
    R.check('T55f short help is left alone', short.hl >= 1 && short.rm === 0 && short.cl === 0, short);
    R.check('T55f no page errors', errs.length === 0, errs);
    await ctx.close();
  }

  await browser.close();
  process.exit(R.failed() ? 1 : 0);
})().catch((e) => { console.log('FAIL suite crashed: ' + (e && e.stack || e)); process.exit(1); });
