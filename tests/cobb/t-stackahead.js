// v3.93.0: CT / MR read-ahead in the scroll direction (cfg.stackAhead). A 200-slice stack on pane p1,
// loaded by a counting mock loader; the script must ask only for slices AHEAD of the scroll direction.
const { open, check, summary } = require('./harness');
async function setup(h) {
  await h.page.evaluate(() => {
    const loads = window.__ctLoads = [];
    const ids = Array.from({ length: 200 }, (_, i) => 'ct://s/' + i);
    const sd = window.__sd = { imageIds: ids, currentImageIdIndex: 0 };
    const base = cornerstone.getEnabledElement(document.getElementById('p1')).image;
    cornerstone.registerImageLoader('ct', (imageId) => { loads.push(imageId); return { promise: new Promise((r) => setTimeout(() => r(Object.assign({}, base, { imageId })), 15)) }; });
    window.cornerstoneTools = { getToolState: (el, name) => (name === 'stack' && el.id === 'p1' ? { data: [sd] } : undefined) };
    window.__go = async (i) => { sd.currentImageIdIndex = i; const im = await cornerstone.loadAndCacheImage(ids[i]); cornerstone.displayImage(document.getElementById('p1'), im); };
  });
}
const ahead = (h) => h.page.evaluate(() => window.__ctLoads.map((x) => +x.split('/').pop()));
(async () => {
  let h = await open({ cfg: { stackAhead: 40 } });
  await setup(h); await h.page.waitForTimeout(2500);   // the 1 s loading tick hooks the stack pane
  await h.page.evaluate(() => window.__go(50)); await h.page.waitForTimeout(300);
  await h.page.evaluate(() => window.__go(51)); await h.page.waitForTimeout(1500);
  let L = await ahead(h);
  const fwd = L.filter((i) => i > 51);
  check('scrolling down: the next 40 slices are asked for', fwd.length === 40 && Math.min(...fwd) === 52 && Math.max(...fwd) === 91, L);
  check('nothing behind the scroll direction', !L.some((i) => i < 50), L);
  await h.page.evaluate(() => { window.__ctLoads.length = 0; });
  await h.page.evaluate(() => window.__go(30)); await h.page.waitForTimeout(1500);
  L = await ahead(h);
  const back = L.filter((i) => i < 30);
  check('scrolling up: slices above are asked for', back.length === 30 && Math.max(...back) === 29 && Math.min(...back) === 0, L);
  check('cached slices are not asked for again', !L.some((i) => i >= 50 && i <= 91), L);
  const rep = await h.page.evaluate(() => window.__panRevertTomoCheck());
  check('the loading check reports it', /CT\/MR read-ahead: 40 slices, 70 asked for/.test(rep), rep.split('\n').find((l) => /read-ahead/.test(l)));
  check('no page errors', h.errors.length === 0, h.errors.slice(0, 3));
  await h.browser.close();
  h = await open({ cfg: {} });
  await setup(h); await h.page.waitForTimeout(2500);
  await h.page.evaluate(() => window.__go(50)); await h.page.waitForTimeout(300);
  await h.page.evaluate(() => window.__go(51)); await h.page.waitForTimeout(1200);
  L = await ahead(h);
  check('off by default: only the shown slices load', L.length === 2, L);
  check('no page errors (off)', h.errors.length === 0, h.errors.slice(0, 3));
  await h.browser.close(); process.exit(summary() ? 1 : 0);
})();
