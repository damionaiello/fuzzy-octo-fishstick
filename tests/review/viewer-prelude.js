// A stand-in for the OnePacs WebViewer page (OHIF v1 style), just enough for the helper
// script's settings panel, W/L sync, the series pop-out and window memory. Fake data only.
(() => {
  const STUDIES = window.__MOCK_STUDIES || [
    { uid: '1.2.3.2', date: 'Dec 17, 2026 09:15:00 CST', dicomDate: '20261217', dicomTime: '091500', mod: 'CT', desc: 'CT CHEST W CONTRAST', series: [['AX SOFT', 120], ['AX LUNG', 120], ['COR', 60], ['SAG', 60]] },
    { uid: '1.2.3.3', date: 'Nov 02, 2026 14:30:00 CST', dicomDate: '20261102', dicomTime: '143000', mod: 'CT', desc: 'CT CHEST WO CONTRAST', series: [['AX', 100], ['COR', 50]] },
    { uid: '1.2.3.4', date: 'Oct 05, 2026 11:11:00 CST', dicomDate: '20261005', dicomTime: '111100', mod: 'CR', desc: 'XR CHEST 2 VIEWS', series: [['PA', 1], ['LAT', 1]] },
  ];
  const PANES = window.__MOCK_PANES || [[0, 0], [0, 1], [1, 0], [1, 1]];   // [study index, series index] per pane
  window.__mock = { loads: [], studies: STUDIES };
  const imageId = (si, ki, n) => 'mock:' + STUDIES[si].uid + ':' + ki + ':' + n;
  // Ultrasound-style studies: a study's seriesNo (one entry per display set) lets several display sets
  // share ONE series UID, and multiframe makes each display set a single instance (one SOP for all frames).
  const serUid = (st, ki) => st.uid + '.' + (st.seriesNo ? st.seriesNo[ki] : ki);
  const sopUid = (st, ki, n) => st.uid + '.' + ki + (st.multiframe ? '.mf' : '.' + n);
  const parse = (id) => { const m = /^mock:([\d.]+):(\d+):(\d+)$/.exec(id || ''); if (!m) return null; const si = STUDIES.findIndex((s) => s.uid === m[1]); return { si, ki: +m[2], n: +m[3], st: STUDIES[si] }; };
  const tiny = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  // ---- toolbar -------------------------------------------------------------------
  const tb = document.getElementById('toolbar');
  tb.style.cssText = 'height:40px;display:flex;gap:6px;align-items:center;padding:0 8px;background:#111';
  for (const name of ['Stack', 'Pan', 'Zoom', 'W/L', 'Length', 'Angle', 'Ellipse', 'Series', 'Layout']) {
    const b = document.createElement('div'); b.className = 'toolbarSectionButton'; b.style.cssText = 'padding:4px 8px;color:#ccc;cursor:pointer';
    const s = document.createElement('span'); s.textContent = name; b.appendChild(s); tb.appendChild(b);
  }
  const link = document.createElement('div'); link.id = 'linkStackScroll'; link.className = 'toolbarSectionButton active'; link.style.cssText = 'padding:4px 8px;color:#4af';
  { const s = document.createElement('span'); s.textContent = 'Link'; link.appendChild(s); } tb.appendChild(link);

  // ---- side list (study browser) ------------------------------------------------------
  const sb = document.createElement('div'); sb.className = 'studyBrowser';
  sb.style.cssText = 'position:absolute;left:0;top:40px;width:190px;bottom:0;overflow:auto;background:#181818;font:12px sans-serif';
  STUDIES.forEach((st, si) => {
    const it = document.createElement('div'); it.className = 'studyBrowserItem'; it.style.cssText = 'border-bottom:1px solid #333;padding:4px';
    const h = document.createElement('div'); h.className = 'studyItemHeader';
    const d = document.createElement('div'); d.className = 'studyDate'; d.textContent = st.date;
    const m = document.createElement('div'); m.className = 'studyModality'; m.textContent = st.mod;
    const ds = document.createElement('div'); ds.className = 'studyDescription'; ds.textContent = st.desc;
    h.appendChild(d); h.appendChild(m); h.appendChild(ds); it.appendChild(h);
    st.series.forEach(([name, count], ki) => {
      const e = document.createElement('div'); e.className = 'thumbnailEntry'; e.dataset.si = si; e.dataset.ki = ki; e.style.cssText = 'margin:3px 0;display:block';
      const img = document.createElement('img'); img.src = tiny; img.style.cssText = 'width:48px;height:48px;background:#333;display:block';
      const t = document.createElement('div'); t.textContent = name;
      const c = document.createElement('div'); c.textContent = String(ki + 1);
      e.appendChild(img); e.appendChild(t); e.appendChild(c);
      e.addEventListener('dblclick', () => window.__mock.load(window.Session.get('activeViewport') || 0, si, ki, 'dblclick'));
      it.appendChild(e);
    });
    sb.appendChild(it);
  });
  document.body.appendChild(sb);

  // ---- panes + a fake image engine ------------------------------------------------------
  const vw = document.getElementById('viewer');
  vw.style.cssText = 'position:absolute;left:190px;top:40px;right:0;bottom:0;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:2px;background:#000';
  const enabled = [];
  const EV = 'cornerstoneimagerendered';
  const render = (en) => {
    const ctx = en.canvas.getContext('2d');
    en.element.dispatchEvent(new CustomEvent(EV, { bubbles: true, detail: { canvasContext: ctx, viewport: JSON.parse(JSON.stringify(en.viewport)), element: en.element, image: en.image, enabledElement: en } }));
    const p = parse(en.image.imageId);
    const ov = en.element.querySelector('.topright'); if (ov && p) ov.textContent = p.st.date;
    const wl = en.element.querySelector('.bottomleft'); if (wl) wl.textContent = 'W ' + Math.round(en.viewport.voi.windowWidth) + ' L ' + Math.round(en.viewport.voi.windowCenter);
  };
  const mkImage = (si, ki, n) => {
    const st = STUDIES[si];
    const tags = { x00080060: st.mod, x0020000d: st.uid, x0008103e: st.series[ki][0], x0020000e: st.uid + '.' + ki, x00080018: st.uid + '.' + ki + '.' + n };
    return { imageId: imageId(si, ki, n), columns: 256, rows: 256, width: 256, height: 256, color: false, minPixelValue: 0, maxPixelValue: 4095, slope: 1, intercept: 0, windowWidth: 400, windowCenter: 40, data: { string: (t) => tags[t], elements: {} }, getPixelData: () => new Int16Array(256 * 256) };
  };
  PANES.forEach(([si, ki], i) => {
    const box = document.createElement('div'); box.className = 'viewportContainer'; box.style.cssText = 'position:relative;border:1px solid #444;min-height:0;min-width:0';
    const el = document.createElement('div'); el.className = 'imageViewerViewport' + (i === 0 ? ' active' : ''); el.style.cssText = 'position:absolute;inset:0';
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; cv.style.cssText = 'width:100%;height:100%;display:block';
    const ov = document.createElement('div'); ov.className = 'imageViewerViewportOverlay'; ov.style.cssText = 'position:absolute;inset:0;pointer-events:none;color:#9cf;font:12px sans-serif';
    const tr = document.createElement('div'); tr.className = 'topright dicomTag'; tr.style.cssText = 'position:absolute;top:20px;right:20px';
    const bl = document.createElement('div'); bl.className = 'bottomleft dicomTag'; bl.style.cssText = 'position:absolute;bottom:20px;left:20px';
    ov.appendChild(tr); ov.appendChild(bl); el.appendChild(cv); el.appendChild(ov);
    const rm = document.createElement('div'); rm.className = 'removable'; rm.style.cssText = 'position:absolute;inset:0'; rm.appendChild(el);
    box.appendChild(rm); vw.appendChild(box);
    const en = { element: el, canvas: cv, image: mkImage(si, ki, 0), viewport: { scale: 1, translation: { x: 0, y: 0 }, voi: { windowWidth: 400, windowCenter: 40 }, invert: false, pixelReplication: false, rotation: 0, hflip: false, vflip: false }, stack: { si, ki, idx: 0 } };
    enabled.push(en);
    el.addEventListener('mousedown', () => { document.querySelectorAll('.imageViewerViewport.active').forEach((x) => x.classList.remove('active')); el.classList.add('active'); window.Session.set('activeViewport', i); }, true);
  });
  const enOf = (el) => { const en = enabled.find((x) => x.element === el); if (!en) throw new Error('element not enabled'); return en; };
  window.cornerstone = {
    EVENTS: { IMAGE_RENDERED: EV, NEW_IMAGE: 'cornerstonenewimage' },
    getEnabledElements: () => enabled,
    getEnabledElement: enOf,
    getViewport: (el) => JSON.parse(JSON.stringify(enOf(el).viewport)),
    setViewport: (el, vp) => { const en = enOf(el); en.viewport = JSON.parse(JSON.stringify(vp)); render(en); },
    getImage: (el) => enOf(el).image,
    getDefaultViewportForImage: () => ({ scale: 1, translation: { x: 0, y: 0 }, voi: { windowWidth: 400, windowCenter: 40 }, invert: false, rotation: 0, hflip: false, vflip: false }),
    updateImage: (el) => render(enOf(el)),
    resize: () => {},
    draw: (el) => render(enOf(el)),
    setToPixelCoordinateSystem: () => {},
    loadAndCacheImage: (id) => { const p = parse(id); return Promise.resolve(mkImage(p.si, p.ki, p.n)); },
    displayImage: (el, img, vp) => { const en = enOf(el); en.image = img; const p = parse(img.imageId); if (p) en.stack.idx = p.n; if (vp) en.viewport = JSON.parse(JSON.stringify(vp)); render(en); },
    pixelToCanvas: (el, p) => p, canvasToPixel: (el, p) => p,
    metaData: { get: (type, id) => {
      const p = parse(id); if (!p || p.si < 0) return undefined;
      if (type === 'generalSeriesModule') return { modality: p.st.mod, seriesInstanceUID: serUid(p.st, p.ki), seriesDescription: p.st.series[p.ki][0], seriesNumber: p.ki + 1 };
      if (type === 'generalStudyModule') return { studyInstanceUID: p.st.uid, studyDescription: p.st.desc, studyDate: p.st.dicomDate, studyTime: p.st.dicomTime };
      if (type === 'sopCommonModule') return { sopInstanceUID: sopUid(p.st, p.ki, p.n) };
      return undefined;
    } },
    imageCache: { getCacheInfo: () => ({ maximumSizeInBytes: 1e9, cacheSizeInBytes: 0, numberOfImagesCached: 0 }), getImageLoadObject: () => null, cachedImages: [] },
  };
  window.cornerstoneTools = {
    getToolState: (el, name) => { if (name !== 'stack') return undefined; const en = enOf(el); const n = STUDIES[en.stack.si].series[en.stack.ki][1]; return { data: [{ imageIds: Array.from({ length: n }, (_, k) => imageId(en.stack.si, en.stack.ki, k)), currentImageIdIndex: en.stack.idx }] }; },
  };
  const sess = { activeViewport: 0 };
  window.Session = { get: (k) => sess[k], set: (k, v) => { sess[k] = v; } };
  window.OHIF = { viewer: { stackImagePositionOffsetSynchronizer: { isActive: () => link.classList.contains('active'), syncedViewports: [] } } };

  // OnePacs's own objects (OHIF v1 / Meteor), unless a test turns them off to see the fallbacks.
  if (window.__MOCK_OHIF !== false) {
    const dsMemo = new Map();
    const dsOf = (si, ki) => {
      const k = si + ':' + ki;
      if (!dsMemo.has(k)) { const st = STUDIES[si]; dsMemo.set(k, { displaySetInstanceUid: st.uid + '.' + ki + '.ds', seriesInstanceUid: serUid(st, ki), studyInstanceUid: st.uid, seriesDescription: st.series[ki][0], modality: st.mod, numImageFrames: st.series[ki][1], images: Array.from({ length: st.series[ki][1] }, (_, n) => ({ imageId: imageId(si, ki, n) })), _si: si, _ki: ki }); }
      return dsMemo.get(k);
    };
    for (const e of sb.querySelectorAll('.thumbnailEntry')) e.__blaze = { thumbnail: { stack: dsOf(+e.dataset.si, +e.dataset.ki) } };
    window.Blaze = { getData: (n) => (n && n.__blaze) || null };
    const meta = STUDIES.map((st, si) => ({ studyInstanceUid: st.uid, studyDate: st.dicomDate, studyTime: st.dicomTime, studyDescription: st.desc, modalities: st.mod, getDisplaySets: () => st.series.map((_, ki) => dsOf(si, ki)) }));
    window.OHIF.viewer.Studies = { all: () => meta };
    window.OHIF.viewer.metadataProvider = { getMetadata: (id) => { const p = parse(id); return p && p.si >= 0 ? { study: { studyInstanceUid: p.st.uid }, series: { seriesInstanceUid: serUid(p.st, p.ki) }, instance: {} } : null; } };
    const vdOf = (si, ki, i) => ({ viewportIndex: i, studyInstanceUid: STUDIES[si].uid, seriesInstanceUid: serUid(STUDIES[si], ki), displaySetInstanceUid: STUDIES[si].uid + '.' + ki + '.ds' });
    window.OHIF.viewerbase = { layoutManager: {
      viewportData: PANES.map(([si, ki], i) => vdOf(si, ki, i)),
      layoutProps: { rows: 2, columns: 2 },
      // OHIF v1 takes a display set or a viewportData record (study / series / display set ids).
      rerenderViewportWithNewDisplaySet(i, ds) {
        let si = ds._si, ki = ds._ki;
        if (si == null) { const m = /^([\d.]+)\.(\d+)\.ds$/.exec(String(ds.displaySetInstanceUid || '')) || /^([\d.]+)\.(\d+)$/.exec(String(ds.seriesInstanceUid || '').trim()); if (!m) throw new Error('mock: unknown display set'); si = STUDIES.findIndex((s) => s.uid === m[1]); ki = +m[2]; }
        this.viewportData[i] = vdOf(si, ki, i); window.__mock.load(i, si, ki, 'OHIF');
        if (ds.currentImageIdIndex != null) window.__mock.scroll(i, ds.currentImageIdIndex);
      },
      updateViewports() {},
    } };
    window.__mock.vdOf = vdOf;
  }

  // What OnePacs would do: load a series into a pane (the thumbnail's double-click).
  window.__mock.load = (pane, si, ki, how) => {
    const en = enabled[pane]; if (!en) return;
    en.stack = { si, ki, idx: 0 }; en.image = mkImage(si, ki, 0);
    try { const lm = window.OHIF.viewerbase && window.OHIF.viewerbase.layoutManager; if (lm && how !== 'OHIF') lm.viewportData[pane] = window.__mock.vdOf(si, ki, pane); } catch (e) {}
    window.__mock.loads.push({ pane, si, ki, how });
    render(en);
  };
  // The radiologist changes W/L in a pane (OnePacs's W/L tool would do this on each mouse move).
  window.__mock.setVoi = (pane, ww, wc) => { const en = enabled[pane]; en.viewport.voi = { windowWidth: ww, windowCenter: wc }; render(en); };
  window.__mock.voi = (pane) => enabled[pane].viewport.voi;
  window.__mock.scroll = (pane, idx) => { const en = enabled[pane]; en.stack.idx = idx; en.image = mkImage(en.stack.si, en.stack.ki, idx); render(en); };
  window.__mock.rotate = (pane, deg) => { enabled[pane].viewport.rotation = deg; render(enabled[pane]); };
  window.__mock.viewport = (pane) => JSON.parse(JSON.stringify(enabled[pane].viewport));
  window.__mock.imageId = (pane) => enabled[pane].image.imageId;
  setTimeout(() => enabled.forEach(render), 0);
})();
