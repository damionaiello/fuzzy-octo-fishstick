// ==UserScript==
// @name         OnePacs: return left click to Pan after a Length measurement + right-click tool menu
// @namespace    coaxion-radiology
// @version      4.25.0
// @description  After a Length measurement is drawn in the OnePacs WebViewer, switch the left mouse button back to the radiologist's default tool (Pan, Stack, W/L…).
// @match        https://coaxion.onepacs.com/viewer/*
// @match        https://concord.onepacs.com/viewer/*
// @match        https://coaxion.onepacs.com/web/*
// @match        https://concord.onepacs.com/web/*
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/damionaiello/fuzzy-octo-fishstick/main/onepacs-length-to-pan.user.js
// @downloadURL  https://raw.githubusercontent.com/damionaiello/fuzzy-octo-fishstick/main/onepacs-length-to-pan.user.js
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @grant        GM_info
// ==/UserScript==
//
// HOW IT WORKS
//   1. The script notices when the left mouse button tool is Length (by reading the
//      left-button label on the toolbar, or, if that is not set up, by watching
//      clicks on the "Length" tool and its hotkey).
//   2. When a measurement is finished on an image (left drag released, or the second
//      click of a click-click measurement), it waits a moment and then puts the default
//      tool back on the left button: with that tool's OnePacs shortcut (P for Pan), or
//      by picking it from the left-button tool row.
//   3. Everything is set in the in-page settings panel: in the viewer press
//      Ctrl+Alt+Shift+P (no code editing needed). The viewer opens as a Chrome popup
//      window with no extension toolbar, so everything is in-page.
//
// SAFETY: the viewer features only act on the viewer page (viewerPage below, default
// coaxion.onepacs.com/viewer/view/*). In the reporting window (v3.86.0: this text was
// out of date) the script does only these things, each with its own switch in the
// settings panel: it switches ON a prior's "comparing" toggle in Study History when
// the radiologist has used that prior there (v4.19.2); it reads, without clicking, which exams are
// linked on the open report and a prior's report text; it presses OnePacs's own
// "Link Study" icon for one study when the user asks for that in the series window
// (v4.19.0: OnePacs's warning is never answered by the script, only by the user; it
// never unlinks); and it remembers where that window was left. A slowdown recorder (numbers only) also runs there. Its clicks and
// keys are page events inside those browser windows, not system-wide keystrokes, so
// they cannot reach another application.
//
// v3.87.0: ONE thing is saved into OnePacs itself, and only when the user asks for it. When
// the user changes the key of an OnePacs function in this script's settings (Keyboard page), the
// script saves the user's OnePacs shortcut list with the viewer's own save, the same one the
// Save button in OnePacs Preferences > Keyboard Shortcuts uses. It never does so by itself.
// The Cobb angle lines (v3.87.0) are drawn in the viewer window only: they are not saved to the
// study and are gone when the window closes.
//
// Nothing is sent to any other site, and no images are stored. The script only reads
// from the OnePacs site the page came from (a prior's report page for the impression
// box, a CAD or SR file), when those features are on. (Only the optional PET volume
// SUV, off by default, reads pixel values and the SUV header fields, in the browser,
// to show one number. Plain-film Auto W/L reads pixel values in the browser to set
// the display only.) What is stored (v3.86.0: stated in full):
//   - In Tampermonkey's own storage: these settings, CSS selectors/button text for
//     toolbar controls, window positions, and two small per-study lists built by using
//     the features: which study planes scroll reversed (by study id) and the series
//     order dragged in the series window (by the study's date and description). Both
//     are capped and are left out of settings backups.
//   - In the OnePacs site's own browser storage: two short hand-off notes between the
//     viewer and the reporting window (date, time and description of priors viewed in
//     the last 2 hours; the exams linked on the open report) and a small log of slow
//     minutes (numbers only). Old hand-off notes are cleared when a viewer opens.

(function () {
  'use strict';
  // v3.88.0: the version, for builds that have no GM_info (the Chrome extension copy). A release
  // changes it together with the @version line above and the extension's manifest.json.
  const SCRIPT_VERSION = '4.25.0';
  function scriptVersion() { return (typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || SCRIPT_VERSION; }

  // ---------------------------------------------------------------------------
  // Defaults. Everything here can be overridden from the setup panel (Ctrl+Alt+Shift+P) or by
  // editing these values.
  // ---------------------------------------------------------------------------
  const DEFAULTS = {
    enabled: true,
    lengthToPan: true,          // v3.23: Length -> default tool on its own (enabled turns off everything). Key name kept for old backups.
    returnTool: 'auto',         // v3.25: tool the left button goes back to after Length: 'auto' (the tool it had before Length) or a tool name
    lastLeftTool: 'Pan',        // v3.25: learned: the last non-measurement tool seen on the left button
    // The viewer page, as host + path with wildcards (*), e.g. "acme.onepacs.com/webviewer/*".
    // Change it from the setup panel on another page ("This page IS the viewer").
    // Comma-separated. These defaults always apply, even if older settings were saved.
    viewerPage: 'coaxion.onepacs.com/viewer/*, concord.onepacs.com/viewer/*',
    // Opens the ⚙ settings panel (works in the popup viewer window). Rebind it in the panel's Keyboard page.
    panelHotkey: { key: 'P', ctrlKey: true, altKey: true, shiftKey: true },
    debug: false,               // show a small toast for every action
    showToast: true,            // brief "Pan" toast when the switch happens
    // Tool names that count as "Length". Matched case-insensitively.
    lengthPattern: 'length|ruler|distance',
    // v3.98.0 (owner, Dec 18): other tools that go back to the default tool after one measurement,
    // however they were picked (shortcut key, toolbar, ring), exactly like Length.
    returnAfterTools: ['Ellipse'],
    // v4.2.0 (owner, Dec 18): one switch: EVERY measuring tool (all of RETURN_AFTER_ALL, Cobb) and
    // Free rotate go back to the default left-button tool when the measurement / rotation is let go.
    allToolsReturn: false,
    // Element(s) that are the image viewports. Empty = any <canvas> or <svg> on the page.
    viewportSelector: '',
    // CSS selector of the toolbar element showing the left-button tool's name.
    // Set it with the setup panel button "Pick left-button label". Empty = use fallback tracking.
    leftLabelSelector: '',
    // Keyboard keys that select Length in OnePacs (fallback tracking), e.g. ["l"].
    lengthHotkeys: [],
    // How a measurement ends: 'auto' (drag OR two clicks), 'drag', or 'clicks'.
    completion: 'auto',
    minDragPx: 6,               // movement needed for a drag to count as a measurement
    clicksToComplete: 2,        // for click-click style measurements
    delayMs: 150,               // wait after the measurement before switching
    stepDelayMs: 120,           // pause between replayed fallback steps
    // OnePacs keyboard shortcut for Pan. Sent as a page event to the image area only.
    panKey: { key: 'p', code: 'KeyP', keyCode: 80 },
    // Right-click radial tool menu (right click without dragging on an image).
    radialMenu: true,
    radialIcons: true,          // show the WebViewer's own tool icons in the ring
    radialTools: ['Stack', 'Length', 'Angle', 'Cobb', 'Ellipse', 'ROI', 'Rotate'],   // v3.70: Stack back on the ring (the radiologist)
   // v3.43: measuring tools + Free rotate (mouse buttons have their own 🖱 menu)
    radialMore: ['Freehand', 'Polygon', 'Rectangle', 'Crosshairs', 'Probe'],   // v3.43: the ring's "More ▾" list
    ringOneShot: true,          // v3.43: Angle/Ellipse/ROI/Rectangle/Probe from the ring = one measurement, then back to the default tool
    wlPresetsOn: true,          // v3.43: W/L preset circle under the ring
    wlPresetModalities: 'CT',   // 'CT', 'CT,MR' or '*' (any grayscale image)
    wlPresets: [{ n: 'Abdomen', ww: 400, wc: 40 }, { n: 'Bone', ww: 2000, wc: 500 }, { n: 'Lung', ww: 1500, wc: -600 }, { n: 'Brain', ww: 80, wc: 40 }, { n: 'Vascular', ww: 600, wc: 150 }, { n: 'Mediast.', ww: 350, wc: 50 }],
    // v3.45 Plain films: Auto W/L (histogram).
    plainFilmModalities: 'XRAY',    // v3.74: any image that is not CT/MR/PET/NM/US (or 'CR,DX', ...). Ring Auto / Original
    plainFilmRing: true,
    autoWlKey: { key: 'y', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },   // was E until v3.67: E is Ellipse in his OnePacs Prefs
    // v3.70.0: mammography CAD marks (read from the study's Mammography CAD SR, drawn by the script)
    cadKey: { key: 'k', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },
    cadOnOpen: false,           // CAD marks start OFF (read the images first, then CAD)
    cadChip: true,              // "◎ CAD" chip in the toolbar row while a mammogram is on screen
    cadRing: true,              // "◎ CAD" chip at the bottom of the ring on a mammogram pane
    cadColor: '#ffd60a',        // mark color
    cadTomoNear: 2,             // tomo: dashed outline this many slices either side of the marked slice
    cadModalities: 'MG',
    cadMatchView: true,         // v3.70.3: CAD marked an image the viewer doesn't have (For Processing): show on the same laterality + view
    tomoNearOnly: false,        // v3.71.0: while a tomo is on screen, prefetch only slices near the shown one
    tomoNearSlices: 12,         //   ...this many either side
    tomoAhead: 20,              // v3.72.0: plus this many more in the scroll direction (0 = off)
    tomoFreeHidden: false,      // v3.71.0: drop a tomo series' slices from memory 15 s after it leaves every pane
    tomoCacheMB: 0,             // v3.71.0: cornerstone image cache limit in MB (0 = OnePacs's own)
    autoWlOnOpen: false,        // Auto W/L whenever a plain film first shows in a pane
    autoWlLowPct: 1,            // % of pixels left black / white by Auto W/L
    autoWlHighPct: 0.5,         // v3.75: was 1 (bone was clipping white)
    autoWlRemember: true,       // v3.76: an image given Auto W/L keeps it when you scroll away and back (this viewer window)
    mouseMenuTools: ['Stack', 'Pan', 'Zoom', 'W/L', 'Mag', 'Rotate'],   // v3.43: rows of the 🖱 mouse-button menu
    radialModifier: '',         // '' = plain right click; or 'ctrl' / 'shift' / 'alt' to require that key
    radialMaxMovePx: 4,         // more movement than this = a right-drag (left to OnePacs)
    radialMaxClickMs: 400,      // a longer press is not a "click"
    // OnePacs hotkeys for tools, used before the toolbar. Add more if he has them, e.g. Length: 'l'.
    // the radiologist's OnePacs shortcuts (Prefs). These set the LEFT button's tool.
    toolHotkeys: {
      Pan: { key: 'p', code: 'KeyP', keyCode: 80 },
      Zoom: { key: 'z', code: 'KeyZ', keyCode: 90 },
      'W/L': { key: 'w', code: 'KeyW', keyCode: 87 },
      Stack: { key: 's', code: 'KeyS', keyCode: 83 },
      Length: { key: 'm', code: 'KeyM', keyCode: 77 },
      Angle: { key: 'a', code: 'KeyA', keyCode: 65 },
      Ellipse: { key: 'e', code: 'KeyE', keyCode: 69 },   // v3.67: E set as Ellipse in his OnePacs Prefs (Dec 16). (R turns the image 90°.)
    },
    // Mouse chords: tool used while two buttons are held and dragged on an image ('' = off).
    chords: { 'middle+right': 'Zoom', 'left+right': 'W/L' },
    // Left + Right with a DRAWING tool on the left (Length, Freehand...): the left press is
    // held back this long to see if the right button follows. 0 = only right-then-left works.
    chordLeftHoldMs: 50,
    // v3.27 Free rotate: the ring's "Rotate" (or its key) makes a left drag turn the image to any angle.
    freeRotate: true,
    rotateKey: { key: 't', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },
    rotateSnapDeg: 15,          // Shift while rotating = steps of this many degrees
    rotateMagnet: true,         // sticks to 0/90/180/270 when within 3 degrees
    rotateDblReset: true,       // double-click an image while rotating = back to 0 degrees
    // v3.87 Cobb angle: the ring's "Cobb" (or its key) lets a left drag draw lines on an image; two lines show the angle between them.
    cobbTool: true,
    cobbKey: { key: 'c', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },   // C is Cine in OnePacs's default list: OnePacs keeps the key until the user chooses (⚙ > Keyboard)
    cobbAfter: 'chain',         // 'chain' = the tool stays on, every further line is measured against the one before; 'default' = one measurement, then the usual tool
    cobbLook: 'perp',           // 'perp' = classic perpendiculars, 'link' = dashed link between the lines, 'none' = the two lines only
    colorCobb: '#4dd2ff',
    // v3.87 the user's own OnePacs shortcut list is read from the viewer, and the two lists are kept in step (see "OnePacs's own keyboard shortcuts").
    opKeysSync: true,
    keyRescue: true,            // v3.91.0: OnePacs shortcuts work on the first press (focus taken back on an image click, pop-out keys passed on, no switch-back over a key)
    invertZoom: false,          // reverse Zoom drag direction (up = zoom out instead of in)
    flipSeries: {},             // study + plane whose scrolling is reversed, from the ring's "⇅ Flip scroll"
    // Right clicks this close (screen px) to an annotation go to it, so OnePacs's
    // "Delete Length" menu opens without pinpoint aim. 0 = off.
    annotationHaloPx: 20,
    // Leave OnePacs's own right-click menu on annotations ("Delete Length") alone.
    ringNativeMenuWaitMs: 150,
    // Custom 2x2: right half as two side-by-side columns. Toggle key: Q (change it in the settings panel).
    customLayout: false,
    // v3.90.0: viewer across 2+ monitors: double-click fills only the monitor under the mouse.
    monitorMax: true,
    // Window/level sync to the linked prior (same modality only). Display setting only.
    wlSync: true,
    wlSyncScope: 'all',         // 'all' = every displayed pane of the same modality; 'priors' = only panes of other studies
    wlSyncToast: true,          // brief "W/L … → 1 linked CT pane" message after each change
    layoutHotkey: { key: 'q', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },
    keepPanesOnGrow: true,      // growing the layout (1x2 -> 2x2) keeps what panes 1..n showed; only new panes get OnePacs's defaults
    layout1Key: { key: 'f', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },   // v3.21.0: 1x2 (was 1x1)
    layout4Key: { key: 'g', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },   // v3.16: 2x2
    rightTools: ['Stack', 'Zoom', 'Mag', 'W/L', 'Pan'],               // what OnePacs allows on the right button
    // Series / priors list in its own window (⧉ button on the toolbar's Series button).
    swButton: true,             // show the ⧉ button
    swHideInViewer: true,       // close the list in the viewer while the window is open
    swOn: false,                // window was open last time (it re-attaches to the next study)
    swPos: null,                // where the window was left {x,y,w,h}
    winPlace: true,             // v3.22: viewer fills the main monitor, series window takes half of another monitor
    reportRemember: true,       // v3.85: reporting/dictation window reopens where it was last left
    viewerSize: 'remember',     // v3.68: 'remember' (where the radiologist last left it), 'monitor' (fill the viewer monitor), 'span' (all monitors), 'leave' (don't move it)
    viewerScreen: 'primary',    // monitor for the viewer: 'primary' (main), 'leftmost', 'rightmost' or '1','2'… counted from the left
    swScreen: 'leftmost',       // monitor for the series window (same choices)
    swHalf: 'r',                // half of that monitor: 'r' (right, nearest the main monitor), 'l' (left) or 'full'
    swMapH: 252,                // pane map height (drag the grip under it); v3.54.1: bigger default (was 132)
    swMaxStudies: 6,
    priorSeriesKeys: true,      // Page Up/Down = Previous/Next Series also for priors (viewer only)
    currentSeriesKeys: true,    // Page Up/Down on the CURRENT study also follows the series window order (Align views); off = OnePacs's own order
    wheelSeries: true,          // v3.69: mouse wheel = Page Up/Down on a pane whose series has ONE image (plain films)
    seriesArrows: true,         // v4.23.0 (the radiologist's sketch): outline up/down arrows at the right side of every pane, one click = previous/next series
    wheelSeriesMod: 'shift',    // v3.69: hold this key + wheel to step series on ANY pane (stacks too): 'shift' | 'alt' | 'off'
    paneDatePill: true,         // orange pill on the study date in each viewer pane's overlay
    paneDateFallback: true,     // v4.3.0: only when the viewer shows no date line of its own, add a small one at the top right
    swDragToViewer: true,       // v3.73: drag a thumbnail out of the series window onto a viewer pane
    swFloatDbl: false,          // v4.6.0: double-click a thumbnail opens it in a floating viewer window (owner, Dec 20)
    swFloatPos: null,           // v4.6.0: where the floating viewer was left {x,y,w,h}
    swQBtn1: '1', swQBtn2: '2', swQBtn3: '8', swQBtn4: 'c',   // v4.1.0: what each of the four layout-button spaces left of the pop-out map shows ('' = blank space)
    swPaneDrag: 'swap',         // v3.82: drag one map pane onto another: 'swap' (the two trade places), 'copy' (both show it) or 'off'
    swRaise: true,              // clicking in the viewer brings the series window to the front (focus stays in the viewer)
    reportCompare: true,        // using a prior switches on its comparison toggle in the reporting window (only that)
    reportCompareUsed: true,    // v4.19.2: only priors the radiologist loaded or worked on; false = every prior on screen, also ones OnePacs hung by itself
    swAsideW: 260,              // pop-out: width of the study list (drag the divider)
    swShowSelected: false,      // pop-out map: white ring on the selected pane (the radiologist is trying it without)
    swTimeColor: '#c47f36',     // v3.79: muted orange (the radiologist's pick: secondary to the date, same family); was mint #64e0c8
    swDayBracket: true,         // v3.39: bracket + count beside studies from the same day in the pop-out list
    colorDayBracket: '#ff9f0a', // v3.39: that bracket's color (orange, like the pill outline)
    swListDate: 'soft',         // v3.46: left-list dates: 'soft' (amber text, chosen Dec 16), 'text' (bold orange), 'rect' (orange box, no outline), 'pill'
    colorListDate: '#e0a050',   // v3.46: color of the left-list dates (amber)
    swSameMod: 'off',           // v3.97.0: priors with the current study's modality get a pink cue on their modality box: 'fill', 'letters', 'dot', 'off' (off by default since v4.2.1, owner's choice)
    swPriorRows: 'pane',        // v3.46: prior rows in the list: 'pane' (soft purple while hung in a viewer pane, other ticked rows gray; chosen Dec 16), 'checked', 'off'
    colorTicked: '#b9a6e6',     // v3.83: ticked prior not in a pane: faint lavender check + row (was gray; owner's pick Dec 17)
    colorPriorRow: '#bf5af2',   // v3.46: that purple (same as the prior pane frame)
    swOpenedLinked: false,      // v3.49.0: (was swLinkedAuto, on in v3.46-3.48) guess links from the studies OHIF opened together. OFF: it marked every same-time study as linked. The reporting window's studyLinkStatus is the source now.
    ageHighlight: true,         // v3.46: patient age in OnePacs's own overlay text: bold, red, a bit larger
    colorAge: '#ff453a',
    cueFontPx: 16,              // v3.53: fixed text size of the orange pane date
    ageFontPx: 18,              // fixed text size of the red age, a size above the date
    dateStyle: 'text',          // v3.51.0: pane + pop-out card dates: 'text' (bold orange text, like the red age) or 'pill' (orange pill, as before)
    colorDateText: '#ff9f0a',   // v3.51.0: color of those dates as text
    reportLinked: true,         // v3.48.0: exams linked together in the REPORTING window (one report) count as current: blue. Read only there.        // v3.46: its color
    priorImpression: true,      // v3.55.0: J / ring chip on a prior's pane shows that prior's IMPRESSION + who signed it (read only from the reporting window)
    impressionKey: { key: 'j', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false },
    impressionW: 430,           // impression box width (px)
    impressionSr: true,         // v3.59.0: also read SR report objects in the viewer (separate SR studies matched by date + description)
    impressionList: true,       // v3.95.0 (the radiologist): hovering a prior's modality box in the series window's study list shows its impression; the box is outlined when a report exists
    reportLink: true,           // v4.19.0 (the radiologist): the 🔗 on a prior's row in the series window can press OnePacs's own Link Study icon in the open report. Off = 🔗 only colors the study blue here
    impressionCompare: true,    // v4.8.0 (the radiologist): "Add as comparison" button in the impression box switches that prior's comparison toggle ON in the reporting window
    impressionRing: false,      // v3.95.0 (owner): the ring's Impression chip is off now that the list hover exists; this brings it back
    impressionBullets: true,    // v4.22.2 (owner): an impression written as separate lines without numbers shows each line as a bullet
    impressionPrefetch: true,   // v3.61.3: read each shown prior's report in the background so hovering is instant and empty ones are crossed out
    impressionSide: 'left',     // v3.94.0 (the radiologist works from the left): which bottom corner of a prior pane holds the Impression button: 'left' | 'right'
    impressionBtnSize: 'large',  // v3.94.0: 'square' | 'large' | 'small' (small = the pill before v3.94.0)
    allPriors: true,            // v3.96.0: list every Study History prior in the pop-out; one the viewer lacks is fetched only when clicked (OnePacs's own viewer call; same patient only)
    clinicalHistory: true,      // v4.9.0: "📋 History" chip + box: the current study's order history (reporting window) and DICOM history, larger than OnePacs's blue top-left text
    historyChip: false,         // v4.9.0: the chip in the toolbar row (hover = read, click = keep open); off since v4.10.0 (pane buttons instead)
    historyPaneBtn: true,       // v4.10.0 (owner): "📋 History" button at the top left of every pane, where OnePacs's blue history line was
    historyBtnShape: 'tall',    // v4.16.0 (the radiologist): 'tall' = see-through outline with the word sideways, left edge of the pane at mid-height (a short sideways mouse move) | 'pill' = small button at the top left
    historyList: true,          // v4.9.0: hovering the CURRENT study's modality box in the series window shows the same box
    historyHideBlue: true,      // v4.9.0 (owner): hide OnePacs's small blue history line at the top left (the History box replaces it)
    popFont: 17,                // v4.21.0 (the radiologist): text size in the History and Impression pop-ups (px; was 15 and 14)
    historyW: 480,              // v4.9.0: history box width (px)
    impressionButton: true,     // v3.57.0: small "Impression" button above OnePacs's bottom-right text on each prior pane; hover = show, click = keep open
    // v3.24: every color-coded element (⚙ > Colors). Defaults = the colors used so far.
    colorPillFill: '#ff9500',   // date pills: fill (drawn at 48% strength)
    colorPillLine: '#ff9f0a',   // date pills: outline
    colorPillText: '#ffffff',   // date pills: text
    colorYear: '#8fd0ff',       // year of an earlier-calendar-year prior
    swColorCur: '#0a84ff',      // series window: current-study panes on the map, its thumbnail rings/badges
    swColorPrior: '#9b4dca',    // series window: prior panes on the map, their thumbnail rings/badges
    swColorCurStudy: '#0a84ff', // v3.79: blue like the viewer and linked studies (was green #30d158); // series window: CURRENT badge, brackets and outline of the current study     // v3.23.3: same-day time left of the list's date pill (soft mint; was white)
    swEarlyTiles: true,         // v4.4.0: a picked study lists its series at once, before OnePacs's thumbnails arrive
    swThumbNum: 'images',       // v3.78: number in a thumbnail's corner: 'images' (image count), 'both' (count + series #) or 'series' (OnePacs's series #)
    swDateStyle: 'big',         // pop-out study dates: 'big' (larger orange/gray pill before the name) or 'pill' (pill after the name)
    priorsFollow: 'link',       // Page Up/Down on the current study also moves panes showing a prior: 'link' (only while Link is on), 'always', 'off'
    swDateFmt: 'mdy',          // series window dates: 'mdy' (10/23/2026) or 'name' (Oct 23, 2026)
    swAutoPrior: false,         // v3.44: pop-out starts with ONLY the current study ticked (true = also the newest relevant prior)
    openCurrentOnly: true,      // v3.44: on open, fill every pane with the current study's own series (no priors)
    openLayoutCtMr: '2x2',      // v3.44: layout on open for CT/MR (and PET, NM)
    openLayoutOther: '1x2',     // v3.44: layout on open for every other modality
    hpRules: null,              // v3.92: hanging protocol rules (⚙ Hanging protocols); null = built from openLayoutCtMr/openLayoutOther
    openExtraPanes: 'empty',    // v3.44: panes beyond the current study's series: 'empty', 'keep' (OnePacs's prior), 'repeat'
    swAlign: true,              // sort series by group (swGroupOrder) so they line up across studies
    swGroupOrder: 'aslc',       // axial, sagittal, lung windows, coronal, MIPs/other, scouts, paperwork (see SW_GROUP_ORDERS)
    swViewOrder: null,          // his view order, learned when he drags thumbnails (null = AP, PA, LAT, OBL…)
    swOrders: {},               // his own order per study, used when Align views is off            // studies shown side by side at most
    closeDropdown: true,        // never leave the tool row open after switching
    hideToolRow: true,          // keep the tool row invisible while the script switches tools
    // v3.23: values that used to be fixed in the code. Defaults = the old fixed values.
    lightMode: false,           // background checks 3x less often
    loadGuard: true,            // v4.14.0: cap the image loads and pane swaps the script starts on its own (OnePacs incident report, Dec 18)
    loadGuardLoads: 120,        //   ...image loads a minute (read-ahead, thumbnails); loads asked for by hand always go
    loadGuardSwaps: 60,         //   ...pane swaps a minute (priors following, opening defaults, put-backs)
    loadGuardTrip: 40,          //   ...this many image downloads cut off in a minute pauses the script's extra loading for 3 minutes
    netWatch: true,             // v4.14.0: count this window's image downloads and the ones cut off, for the slowdown check (read only)
    paneBorders: true,          // colored frame around each pane's image area
    smoothSwitch: true,         // v4.25.0: dress a pane (frame, age, date) in the same moment OnePacs redraws it, not on the next timed check
    paneFramePx: 3,             // frame width (px); the image shrinks to fit, no pixels are covered
    paneFrameFade: 12,          // v4.15.0: the frame color fades to black over this many px, between the frame line and the image (0 = plain line)
    paneFrameRadius: 6,         // v3.26: rounded OUTER corners of the frame (px); the image's own corners stay square and uncut
    paneColorCur: '#0a84ff',    // frame: current study
    paneColorPrior: '#bf5af2',  // frame: prior
    paneColorCurSel: '#7cc0ff', // frame: selected pane, current study
    paneColorPriorSel: '#e2b3ff', // frame: selected pane, prior
    panelW: 440,                // settings panel size (drag its corner); panelH 0 = fits its content
    panelH: 0,
    splitLeftPct: 50,
    suvVolume: false,
    suvShowSphere: true,        // v3.50: dashed sphere cross-section on each slice it reaches (owner, 2026-12-16)
    suvLabelLine: true,         // v3.36: also a line under OnePacs's ellipse label (the owner's exception to never-cover-pixels, 2026-12-16)           // v3.28: PET volume SUVmax from an Ellipse (TEST ONLY; each radiologist validates first)           // Split layout: width of the stacked left column (%); the right half is two equal columns
    // Recorded steps that select Pan for the left mouse button. Each step is either
    //   { type:'click', selector:'...', text:'...', button:0 }  or
    //   { type:'key', key:'p', code:'KeyP', ctrlKey:false, shiftKey:false, altKey:false }
    panSteps: [],
  };

  const KEY = 'onepacs-pan-revert-config';
  const cfg = Object.assign({}, DEFAULTS, safeParse(GM_getValue(KEY, '{}')));
  // v3.86.0: the one-time moves below are a function. Reset marks them all as done (it used to
  // drop the marks, so the next study ran them again over whatever was changed after the Reset,
  // e.g. the ring went back to the default list once more), and a backup made by an older
  // version gets the moves that are newer than it when it is imported. A NEW one-time flag goes
  // in this list, with the version that made the move.
  const MIGRATIONS = { colors379: '3.79', ellipseR333: '3.33', lungOrder347: '3.47', wlScope31: '3.1', rotRing327: '3.27', mapH3541: '3.54.1', aw375: '3.75', pfXray374: '3.74', ellipseE367: '3.67', ring343: '3.43', ring370: '3.70', cobbRing387: '3.87', sameModOff421: '4.2.1', histPane410: '4.10.0', ageSize4193: '4.19.3' };
  const MIGRATION_FLAGS = Object.keys(MIGRATIONS);
  const verLt = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d < 0; } return false; };
  function migrateCfg() {
  if (!cfg.viewerPage) cfg.viewerPage = DEFAULTS.viewerPage;
  // Settings saved by older versions only knew the P shortcut: add the new defaults.
  cfg.toolHotkeys = Object.assign({}, DEFAULTS.toolHotkeys, cfg.toolHotkeys || {});
  // v3.33: R (Ellipse) also rotates the image in OnePacs. Drop that old default once; a key set in ⚙ later stays.
  // v3.79: new color defaults move over unless the radiologist had picked their own.
  if (!cfg.colors379) { if (String(cfg.swTimeColor || '').toLowerCase() === '#64e0c8') cfg.swTimeColor = '#c47f36'; if (String(cfg.swColorCurStudy || '').toLowerCase() === '#30d158') cfg.swColorCurStudy = '#0a84ff'; cfg.colors379 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (er) {} }
  if (!cfg.ellipseR333) { const e = cfg.toolHotkeys.Ellipse; if (e && (typeof e === 'string' ? e : e.key || '').toLowerCase() === 'r') delete cfg.toolHotkeys.Ellipse; cfg.ellipseR333 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (er) {} }
  // v3.47: lung-window group; the radiologist's order is axial, sagittal, lung windows, then the rest.
  if (!cfg.lungOrder347) { if (!cfg.swGroupOrder || cfg.swGroupOrder === 'asc') cfg.swGroupOrder = 'aslc'; cfg.lungOrder347 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (er) {} }
  // v3.0 saved 'priors' as the W/L scope; v3.1 syncs all linked panes by default.
  if (!cfg.wlScope31) { cfg.wlSyncScope = 'all'; cfg.wlScope31 = true; }
  // v3.11.4: icons copied by older versions lost OnePacs's colours; copy them again.
  if ((cfg.iconsVer || 0) < 3) { cfg.icons = {}; cfg.iconsVer = 3; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {} }
  // v2.6 saved Ctrl+Alt+Shift+L as the layout key; the new default is Q.
  { const h = cfg.layoutHotkey || {}; if (h.key === 'L' && h.ctrlKey && h.altKey && h.shiftKey) cfg.layoutHotkey = Object.assign({}, DEFAULTS.layoutHotkey); }
  // v3.27: put the new Rotate tool in a saved ring once (right after Pan); it can be unticked in ⚙.
  if (!cfg.rotRing327) { const rt = Array.isArray(cfg.radialTools) ? cfg.radialTools.slice() : DEFAULTS.radialTools.slice(); if (!rt.includes('Rotate')) { const i = rt.indexOf('Pan'); rt.splice(i >= 0 ? i + 1 : rt.length, 0, 'Rotate'); } cfg.radialTools = rt; cfg.rotRing327 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {} }
  // v3.54.1: the pane map's default height went from 132 to 252 px. A saved 132 is the old default (never resized), so it moves up once; any other saved height stays.
  if (!cfg.mapH3541) { if (cfg.swMapH === 132 || cfg.swMapH == null) cfg.swMapH = DEFAULTS.swMapH; cfg.mapH3541 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {} }
  // v3.43: new ring layout (measuring tools + Free rotate, rest in More ▾, mouse buttons in the 🖱 menu). Once.
  // v3.67: E is Ellipse in OnePacs now. Move Auto W/L off a plain E and add Ellipse = E (unless he set or cleared it).
  if (!cfg.aw375) { if (cfg.autoWlHighPct === 1) cfg.autoWlHighPct = 0.5; cfg.aw375 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {} }
  if (!cfg.pfXray374) { if (cfg.plainFilmModalities === 'CR,DX') cfg.plainFilmModalities = 'XRAY'; cfg.pfXray374 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {} }   // v3.74: widen plain-film detection
  if (!cfg.ellipseE367) {
    const ak = cfg.autoWlKey;
    if (ak && String(ak.key).toLowerCase() === 'e' && !ak.ctrlKey && !ak.altKey && !ak.shiftKey && !ak.metaKey) cfg.autoWlKey = Object.assign({}, DEFAULTS.autoWlKey);
    cfg.toolHotkeys = Object.assign({}, cfg.toolHotkeys || {});
    if (cfg.toolHotkeys.Ellipse === undefined) cfg.toolHotkeys.Ellipse = Object.assign({}, DEFAULTS.toolHotkeys.Ellipse);
    cfg.ellipseE367 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {}
  }
  if (!cfg.ring343) { cfg.radialTools = DEFAULTS.radialTools.slice(); cfg.radialMore = DEFAULTS.radialMore.slice(); cfg.ring343 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {} }
  // v3.70.0: Stack back on the ring (first on the arc), once; it can be unticked in ⚙.
  if (!cfg.ring370) { const rt = Array.isArray(cfg.radialTools) ? cfg.radialTools.slice() : DEFAULTS.radialTools.slice(); if (!rt.includes('Stack')) rt.unshift('Stack'); cfg.radialTools = rt; cfg.radialMore = (Array.isArray(cfg.radialMore) ? cfg.radialMore : DEFAULTS.radialMore).filter((t) => t !== 'Stack'); cfg.ring370 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {} }
  // v3.87: put the new Cobb tool in a saved ring once (right after Angle); it can be unticked in ⚙.
  if (!cfg.cobbRing387) { const rt = Array.isArray(cfg.radialTools) ? cfg.radialTools.slice() : DEFAULTS.radialTools.slice(); if (!rt.includes('Cobb') && !(Array.isArray(cfg.radialMore) && cfg.radialMore.includes('Cobb'))) { const i = rt.indexOf('Angle'); rt.splice(i >= 0 ? i + 1 : rt.length, 0, 'Cobb'); } cfg.radialTools = rt; cfg.cobbRing387 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {} }
  // v4.2.1: the pink same-modality cue is off by default now. A saved 'fill' was the old default, so it turns off once; a look picked in ⚙ later stays.
  // v4.10.0 (owner): the History button sits on each pane now; the toolbar chip is off unless switched back on.
  // The red age got its own size, 2 px above the date's. A shared size picked in ⚙ before moves along once.
  if (!cfg.ageSize4193) { if (cfg.cueFontPx && cfg.cueFontPx !== DEFAULTS.cueFontPx) cfg.ageFontPx = +cfg.cueFontPx + 2; cfg.ageSize4193 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {} }
  if (!cfg.histPane410) { cfg.historyChip = false; cfg.histPane410 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {} }
  if (!cfg.sameModOff421) { if (cfg.swSameMod === 'fill') cfg.swSameMod = 'off'; cfg.sameModOff421 = true; try { GM_setValue(KEY, JSON.stringify(cfg)); } catch (e) {} }
  }
  migrateCfg();
  const RETURN_AFTER_ALL = ['Ellipse', 'ROI', 'Rectangle', 'Angle', 'Probe', 'Arrow', 'Freehand', 'Polygon'];   // v3.98.0
  const RING_TOOLS_ALL = ['Length', 'Angle', 'Cobb', 'Ellipse', 'ROI', 'Rotate', 'Arrow', 'Freehand', 'Polygon', 'Rectangle', 'Crosshairs', 'Probe', 'Stack', 'Zoom', 'Mag', 'W/L', 'Pan'];
  // v3.88.0: settings safety. Each open window (viewer, reporting window, a second viewer, a frame)
  // keeps its own copy of the settings. save() used to write that whole copy, so a window opened
  // earlier could put back a setting that had been changed since in another window. Now a window
  // writes only what IT changed since it last read or wrote the settings, merged into the latest
  // saved copy, and takes over what other windows changed. Nested settings (key lists, colors) are
  // merged one entry at a time. Reset and Import write everything (that is their job), after first
  // taking over the latest copy. The viewer also takes over other windows' changes every 2 s.
  const cfgCopy = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const cfgSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const cfgIsObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  let cfgBase = cfgCopy(cfg);                               // the settings as this window last read or wrote them
  let cfgSeen = (() => { try { return GM_getValue(KEY, '{}'); } catch (e) { return ''; } })();   // the saved text at that moment
  function cfgMerge(into, base, cur) {                      // what changed from base to cur, written into `into`
    for (const k of new Set([...Object.keys(base), ...Object.keys(cur)])) {
      if (!(k in cur)) { delete into[k]; continue; }
      if (k in base && cfgSame(base[k], cur[k])) continue;
      if (k in base && cfgIsObj(base[k]) && cfgIsObj(cur[k]) && cfgIsObj(into[k])) { cfgMerge(into[k], base[k], cur[k]); continue; }
      into[k] = cfgCopy(cur[k]);
    }
    return into;
  }
  function cfgAdopt(latest) {                               // latest saved copy + this window's unsaved changes -> cfg
    let changed = false;
    for (const k of Object.keys(latest)) if (!cfgSame(cfg[k], latest[k])) { cfg[k] = cfgCopy(latest[k]); changed = true; }
    return changed;
  }
  function cfgPull() {                                      // take over what other windows saved; true if anything changed
    let s; try { s = GM_getValue(KEY, '{}'); } catch (e) { return false; }
    if (s === cfgSeen) return false;
    const latest = safeParse(s);
    const changed = cfgAdopt(cfgMerge(cfgCopy(latest), cfgBase, cfg));
    cfgBase = Object.assign(cfgCopy(cfgBase), latest);
    cfgSeen = s;
    return changed;
  }
  function cfgWrite(out) {
    const text = JSON.stringify(out);
    GM_setValue(KEY, text);
    cfgBase = cfgCopy(cfg); cfgSeen = text;
  }
  function save() {
    let s = '{}'; try { s = GM_getValue(KEY, '{}'); } catch (e) {}
    const out = s === cfgSeen ? cfgCopy(cfg) : cfgMerge(safeParse(s), cfgBase, cfg);
    cfgAdopt(out);
    cfgWrite(out);
  }
  function saveAll() { cfgWrite(cfgCopy(cfg)); }            // Reset and Import: this window's settings, whole
  const isTop = window.top === window;
  const frameTag = isTop ? '' : ' (frame)';

  function safeParse(s) { try { return JSON.parse(s) || {}; } catch (e) { return {}; } }
  const log = (...a) => { if (cfg.debug) console.log('[Pan-revert]', ...a); };
  // Viewer-page lock. Long or number-heavy path segments (study ids, UIDs) become *,
  // so the pattern covers every study without storing any identifiers.
  function currentPagePattern() {
    const segs = location.pathname.split('/').map((x) => (/\d/.test(x) && x.length >= 6) || x.length > 40 ? '*' : x);
    return location.host + segs.join('/');
  }
  function urlMatches(loc) {
    const pats = (DEFAULTS.viewerPage + ',' + (cfg.viewerPage || '')).split(',').map((x) => x.trim()).filter(Boolean);
    return pats.some((pat) => patternMatches(pat, loc));
  }
  function patternMatches(pat, loc) {
    const re = new RegExp('^' + pat.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^?#]*') + '$', 'i');
    return re.test(loc.host + loc.pathname);
  }
  // The viewer page itself, or a frame inside it (same site).
  function onViewerPage() {
    if (urlMatches(location)) return true;
    if (window.top !== window) {
      try { return urlMatches(window.top.location); } catch (e) { /* other site: no */ }
    }
    return false;
  }
  // v3.85: the reporting/dictation window goes back to where it was last left, like
  // the viewer and the series window. Only this top-level window moves itself; it
  // never touches any other window. Moving it onto another monitor uses the same
  // Chrome "Window management" permission the viewer already asked for (same site).
  function reportWindowMemory() {
    if (window.top !== window) return;
    const RKEY = 'reportGeom';
    const get = () => { try { const g = JSON.parse(GM_getValue(RKEY, 'null')); return g && g.w > 200 && g.h > 200 ? g : null; } catch (e) { return null; } };
    const now = () => ({ x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight });
    const fs = () => document.fullscreenElement || (screen.width === window.outerWidth && screen.height === window.outerHeight && window.innerHeight >= screen.height - 2);
    let quietUntil = Date.now() + 4000, seen = null, seenAt = 0, base = null, armTok = 0;
    const W = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;
    const keyOf = (g) => [g.x, g.y, g.w, g.h].join(',');
    // v3.86.0: "base" is the rectangle this window opened at, or the one this script put it
    // back to (read one second after, once the move has landed). Only a rectangle that differs
    // from it was chosen by hand, and only that is saved.
    const arm = () => { base = null; seen = null; const tok = ++armTok; setTimeout(() => { if (tok === armTok && base === null) base = keyOf(now()); }, 1000); };
    // v3.86.0: Chrome only lets a page move a popup or an installed-app window, never a normal
    // tab, and every tab of one Chrome window reports that window's rectangle. So only a window
    // that can be put back is remembered or restored (a worklist tab used to save its own
    // rectangle over the reporting popup's). Where Chrome can't say, it works as before.
    const movable = () => {
      try {
        if (window.toolbar && window.toolbar.visible === false) return true;
        if (window.matchMedia && ['standalone', 'minimal-ui', 'window-controls-overlay'].some((m) => window.matchMedia('(display-mode: ' + m + ')').matches)) return true;
        return !(window.toolbar && typeof window.toolbar.visible === 'boolean');
      } catch (e) { return true; }
    };
    async function restore() {
      if (cfg.reportRemember === false || !movable()) return;
      const g = get(); if (!g) return;
      const c = now();
      if (Math.abs(c.x - g.x) <= 8 && Math.abs(c.y - g.y) <= 8 && Math.abs(c.w - g.w) <= 16 && Math.abs(c.h - g.h) <= 16) return;
      // Only if a good part of it lands on a monitor that exists now.
      let ss = null;
      try {
        let st = 'prompt';
        for (const name of ['window-management', 'window-placement']) { try { st = (await navigator.permissions.query({ name })).state; break; } catch (e) {} }
        if (st === 'granted' && typeof W.getScreenDetails === 'function') ss = [...(await W.getScreenDetails()).screens];
      } catch (e) {}
      if (!ss) ss = [{ availLeft: screen.availLeft || 0, availTop: screen.availTop || 0, availWidth: screen.availWidth, availHeight: screen.availHeight }];
      const ok = ss.some((s) => Math.min(g.x + g.w, s.availLeft + s.availWidth) - Math.max(g.x, s.availLeft) > 150 && Math.min(g.y + g.h, s.availTop + s.availHeight) - Math.max(g.y, s.availTop) > 150);
      if (!ok) return;
      quietUntil = Date.now() + 2500; arm();
      try { window.moveTo(g.x, g.y); window.resizeTo(g.w, g.h); window.moveTo(g.x, g.y); } catch (e) {}
      setTimeout(() => { try { window.moveTo(g.x, g.y); window.resizeTo(g.w, g.h); } catch (e) {} }, 350);
      console.log('[Pan-revert] reporting window put back at ' + [g.x, g.y, g.w, g.h].join(','));
    }
    // v3.86.0: saved only when THIS window was moved or resized by hand (see "base" above).
    // Before, any window whose rectangle differed from the saved one wrote its own, so two open
    // windows rewrote the saved value once a second each, for as long as both were open, and
    // the last writer decided where the next one opened.
    function track(leaving) {
      if (cfg.reportRemember === false || !movable() || fs()) return;
      if (!leaving && (document.hidden || Date.now() < quietUntil)) return;
      const g = now(); if (!(g.w > 200 && g.h > 200) || g.x < -30000 || g.y < -30000) return;   // (a minimized window reports -32000)
      const k = keyOf(g);
      if (base === null) { if (leaving) return; base = k; }
      if (!leaving) {
        if (seen !== k) { seen = k; seenAt = Date.now(); return; }
        if (Date.now() - seenAt < 1500) return;
      }
      if (base === k) return;
      base = k;
      const o = get(); if (o && keyOf(o) === k) return;
      try { GM_setValue(RKEY, JSON.stringify(g)); } catch (e) {}
    }
    arm();
    setTimeout(restore, 800);
    setInterval(track, 1000);
    window.addEventListener('pagehide', () => { try { track(true); } catch (e) {} });
    try { W.__panRevertReportGeom = () => ({ on: cfg.reportRemember !== false, movable: movable(), saved: get(), now: now() }); } catch (e) {}
  }
  // v3.86.0: the reporting window stays open for hours while settings are changed in the
  // viewer's ⚙. It used to read them once, so switching "Tick the report's comparison" off
  // did nothing here until this window was reloaded. The few switches that matter here are
  // read again (at most once a second) before they are used.
  let reportCfgAt = 0;
  function reportCfgRefresh() {
    if (Date.now() - reportCfgAt < 1000) return;
    reportCfgAt = Date.now();
    try { const s = safeParse(GM_getValue(KEY, '{}')); for (const k of ['reportCompare', 'reportLinked', 'reportLink', 'priorImpression', 'reportRemember', 'clinicalHistory']) cfg[k] = k in s ? s[k] : DEFAULTS[k]; } catch (e) {}
  }
  // Reporting window: only the comparison-toggle helper runs there, nothing else.
  if (/^\/web\//i.test(location.pathname) && !onViewerPage()) {
    try { reportWindowMemory(); } catch (e) {}
    let bridgeOn = false;
    const bridgeStart = () => { if (!bridgeOn && (cfg.reportCompare !== false || cfg.reportLinked !== false || cfg.reportLink !== false || cfg.priorImpression !== false || cfg.clinicalHistory !== false)) { bridgeOn = true; reportBridge(); } };
    bridgeStart();
    setInterval(() => { if (document.hidden) return; reportCfgRefresh(); try { bridgeStart(); } catch (e) {} }, 4000);   // v3.86.0: a switch turned on later starts the helper without a reload
    slowMonitor('web');   // v3.81.0: slowdown recorder (read only)
    return;
  }
  const lengthRe = () => new RegExp(cfg.lengthPattern, 'i');
  // v3.98.0: Length plus cfg.returnAfterTools (Ellipse by default): the tools that send the left
  // button back to the default tool after one measurement. "Ellipse" also matches "Elliptical ROI".
  const RA_ALIAS = { ellipse: 'ellip(?:se|tical)' };
  let raMemo = { k: null, re: null };
  function returnRe() {
    const ra = cfg.allToolsReturn === true ? RETURN_AFTER_ALL : cfg.returnAfterTools, k = cfg.lengthPattern + '\u0000' + (Array.isArray(ra) ? ra.join(',') : String(ra || ''));
    if (raMemo.k === k) return raMemo.re;
    const extra = (Array.isArray(ra) ? ra : String(ra || '').split(/[,;]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean)
      .map((x) => RA_ALIAS[x] || x.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&'));
    let re;
    try { re = new RegExp(extra.length ? '(?:' + cfg.lengthPattern + ')|\\b(?:' + extra.join('|') + ')\\b' : cfg.lengthPattern, 'i'); }
    catch (e) { re = lengthRe(); }
    raMemo = { k, re };
    return re;
  }

  // ---------------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------------
  // Our UI goes on <html> and into the browser's "top layer" (popover), so the
  // viewer's own full-screen layers can't cover it or remove it.
  function mountUi(el) {
    el.setAttribute('data-pan-revert-ui', '1');
    if (!el.hasAttribute('popover')) el.setAttribute('popover', 'manual');
    if (!el.isConnected) document.documentElement.appendChild(el);
    try { if (el.showPopover && !el.matches(':popover-open')) el.showPopover(); } catch (e) {}
  }
  const UI_BASE = 'margin:0;inset:auto;overflow:visible;';
  let toastEl = null, toastTimer = null;
  // v3.88.0: say "copied" only when the copy worked. Chrome refuses the clipboard when the page
  // doesn't have the focus; the message then says so.
  function copyText(text, okMsg, ms, failMsg) {
    const fail = () => toast(failMsg || 'Not copied: Chrome blocked the clipboard. Click the page and try again.', Math.max(ms || 0, 4000));
    try {
      const p = navigator.clipboard && navigator.clipboard.writeText(String(text));
      if (!p || typeof p.then !== 'function') { fail(); return; }
      p.then(() => { if (okMsg) toast(okMsg, ms || 2500); }, fail);
    } catch (e) { fail(); }
  }
  const NOT_COPIED = '\n(not copied: Chrome blocked the clipboard; click the page and try again)';
  function toast(msg, ms = 1200) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.setAttribute('data-pan-revert-ui', '1');
      toastEl.style.cssText =
        UI_BASE + 'position:fixed;right:12px;bottom:12px;z-index:2147483647;padding:6px 10px;border:0;' +
        'background:rgba(20,20,20,.85);color:#fff;font:12px/1.4 system-ui,sans-serif;' +
        'border-radius:6px;pointer-events:none;max-width:420px;white-space:pre-wrap;';
    }
    mountUi(toastEl);
    toastEl.textContent = msg;
    toastEl.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.display = 'none'; try { toastEl.hidePopover(); } catch (e) {} }, ms);
  }
  const dbg = (msg) => { log(msg); if (cfg.debug) toast(msg, 1500); };

  // ---------------------------------------------------------------------------
  // Selector helpers
  // ---------------------------------------------------------------------------
  const cssEsc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^\w-]/g, '\\$&'));
  const looksGenerated = (s) => /\d{4,}|[a-f0-9]{8,}|^ext-|^gwt-|^ember\d|^react|^mui-|^:r/i.test(s);

  function labelOf(el) {
    if (!el) return '';
    const bits = [
      el.getAttribute && el.getAttribute('aria-label'),
      el.getAttribute && el.getAttribute('title'),
      el.getAttribute && el.getAttribute('data-tool'),
      el.getAttribute && el.getAttribute('alt'),
      (el.textContent || '').trim().slice(0, 60),
    ];
    const img = el.querySelector && el.querySelector('img[alt],img[title],img[src]');
    if (img) bits.push(img.getAttribute('alt'), img.getAttribute('title'), (img.getAttribute('src') || '').split('/').pop());
    if (el.tagName === 'IMG') bits.push((el.getAttribute('src') || '').split('/').pop());
    return bits.filter(Boolean).join(' | ');
  }

  // The element worth clicking: climb from the click target to the nearest
  // clickable-looking ancestor (button, link, menu item, element with id/title).
  function clickableAncestor(el) {
    let cur = el;
    for (let i = 0; cur && cur !== document.body && i < 6; i++, cur = cur.parentElement) {
      const t = cur.tagName;
      const role = cur.getAttribute && cur.getAttribute('role');
      if (t === 'BUTTON' || t === 'A' || t === 'LI' || t === 'OPTION' ||
          /button|menuitem|option|tab|radio/.test(role || '') ||
          (cur.id && !looksGenerated(cur.id)) || cur.getAttribute('title') ||
          cur.getAttribute('data-tool')) return cur;
    }
    return el;
  }

  function selectorFor(el) {
    if (el.id && !looksGenerated(el.id)) return '#' + cssEsc(el.id);
    for (const a of ['data-tool', 'data-action', 'data-command', 'aria-label', 'title', 'name']) {
      const v = el.getAttribute(a);
      if (v) {
        const sel = `${el.tagName.toLowerCase()}[${a}="${v.replace(/"/g, '\\"')}"]`;
        try { if (document.querySelectorAll(sel).length === 1) return sel; } catch (e) {}
      }
    }
    // Short path of tag.class segments, anchored to the nearest stable id.
    const parts = [];
    let cur = el;
    for (let i = 0; cur && cur.nodeType === 1 && i < 5; i++, cur = cur.parentElement) {
      if (cur.id && !looksGenerated(cur.id) && i > 0) { parts.unshift('#' + cssEsc(cur.id)); break; }
      let seg = cur.tagName.toLowerCase();
      const classes = [...cur.classList].filter((c) => !looksGenerated(c) && !/active|selected|hover|focus|pressed|open/i.test(c)).slice(0, 2);
      if (classes.length) seg += '.' + classes.map(cssEsc).join('.');
      parts.unshift(seg);
    }
    return parts.join(' > ');
  }

  // An element's true outer rectangle. A framed pane answers getBoundingClientRect() with its image
  // area instead (see frameAim), so the script's own layout code asks here.
  const outerRect = (el) => Element.prototype.getBoundingClientRect.call(el);
  const visible = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  };

  function findStepTarget(step) {
    let list = [];
    try { list = [...document.querySelectorAll(step.selector)]; } catch (e) { return null; }
    if (step.text) {
      const t = step.text.toLowerCase();
      const exact = list.filter((el) => labelOf(el).toLowerCase() === t);
      const partial = list.filter((el) => labelOf(el).toLowerCase().includes(t.split(' | ')[0]));
      if (exact.length) list = exact;
      else if (partial.length) list = partial;
      // Text changed (e.g. a mouse-button label that shows the current tool):
      // fall back to the element's position among the matches at recording time.
      else if (list[step.index || 0]) return list[step.index || 0];
    }
    return list.find(visible) || list[0] || null;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, timeout = 1200, every = 16) {
    const end = Date.now() + timeout;
    for (;;) {
      const v = fn();
      if (v || Date.now() > end) return v;
      await sleep(every);
    }
  }

  // ---------------------------------------------------------------------------
  // Replaying Pan steps
  // ---------------------------------------------------------------------------
  let replaying = false;

  function fireClick(el, button = 0) {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const base = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button, buttons: button === 2 ? 2 : 1 };
    el.dispatchEvent(new PointerEvent('pointerdown', { ...base, pointerType: 'mouse', isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mousedown', base));
    el.dispatchEvent(new PointerEvent('pointerup', { ...base, buttons: 0, pointerType: 'mouse', isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { ...base, buttons: 0 }));
    if (button === 0) el.dispatchEvent(new MouseEvent('click', { ...base, buttons: 0 }));
    else if (button === 2) el.dispatchEvent(new MouseEvent('contextmenu', { ...base, buttons: 0 }));
    else el.dispatchEvent(new MouseEvent('auxclick', { ...base, buttons: 0 }));
  }

  function fireKey(step) {
    // Send keys to the image area (or the page itself), never to a text box.
    let target = null;
    try { target = cfg.viewportSelector ? document.querySelector(cfg.viewportSelector) : document.querySelector('canvas'); } catch (e) {}
    target = target || document.body;
    const kc = step.keyCode || (step.key && step.key.length === 1 ? step.key.toUpperCase().charCodeAt(0) : step.key === 'Escape' ? 27 : 0);
    const init = { key: step.key, code: step.code, keyCode: kc, which: kc, ctrlKey: !!step.ctrlKey, shiftKey: !!step.shiftKey, altKey: !!step.altKey, metaKey: !!step.metaKey, bubbles: true, cancelable: true, composed: true };
    target.dispatchEvent(new KeyboardEvent('keydown', init));
    if (step.key && step.key.length === 1) target.dispatchEvent(new KeyboardEvent('keypress', { ...init, charCode: step.key.charCodeAt(0) }));
    target.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  // v3.29: a tool shortcut must only pick a tool. If sending it turns, flips or inverts an
  // image (the key means something else in this viewer, e.g. R = rotate 90° in OnePacs's
  // default shortcuts), the image is put back exactly as it was and that key is not
  // sent again: the script uses the toolbar for that tool instead (⚙ > Shortcuts).
  function viewSnap() {
    const out = [];
    try { for (const el of enabledEls()) { try { const v = cs().getViewport(el); if (v) out.push([el, v.rotation || 0, !!v.hflip, !!v.vflip, !!v.invert, imageIdOf(el)]); } catch (e) {} } } catch (e) {}
    return out;
  }
  function viewRestore(snap) {
    let n = 0;
    for (const [el, r, h, vf, inv, id] of snap) {
      try {
        // v3.86.0: another image arrived in this pane while we waited (scrolling, a series loading):
        // its rotation/flip/invert are its own, not something the key did. Leave it alone.
        if (imageIdOf(el) !== id) continue;
        const v = cs().getViewport(el);
        if (!v || ((v.rotation || 0) === r && !!v.hflip === h && !!v.vflip === vf && !!v.invert === inv)) continue;
        v.rotation = r; v.hflip = h; v.vflip = vf; v.invert = inv;
        cs().setViewport(el, v); n++;
      } catch (e) {}
    }
    return n;
  }
  const keyLabel = (hk) => { const k = typeof hk === 'string' ? hk : (hk && hk.key) || '?'; return k.length === 1 ? k.toUpperCase() : k; };
  async function fireToolKey(hk, tool, done, ms) {
    const step = typeof hk === 'string' ? { key: hk, code: 'Key' + hk.toUpperCase() } : hk;
    const snap = viewSnap();
    fireKey(step);
    const ok = !!(await waitFor(done, ms));
    const n = viewRestore(snap);
    if (!n) return ok;
    console.warn('[Pan-revert] key ' + keyLabel(hk) + ' for ' + tool + ' changed the image (rotate/flip/invert); undone, key no longer sent');
    if (tool === 'Pan') cfg.panKey = { key: '' };
    else { cfg.toolHotkeys = Object.assign({}, cfg.toolHotkeys || {}); cfg.toolHotkeys[tool] = false; }
    cfg.keyGuardLog = [{ key: keyLabel(hk), tool, at: new Date().toLocaleString() }].concat(cfg.keyGuardLog || []).slice(0, 10);   // v3.32: kept for ⚙ > Shortcuts
    save();
    toast('The ' + keyLabel(hk) + ' key does not pick ' + tool + ' in this viewer (it turned or flipped the image).\nImage put back. ' + tool + ' is now picked from the toolbar instead.\nCheck ⚙ > Shortcuts against your OnePacs Preferences.', 7000);
    return ok;
  }

  // A control is "shown" if it is laid out, inside the window and not covered.
  function shown(el) {
    if (!visible(el)) return false;
    const st = getComputedStyle(el);
    if (parseFloat(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
  }

  // The open tool row: tool names shown below the left-button label.
  function paletteItems() {
    const lbl = leftLabelEl();
    if (!lbl) return [];
    const bottom = lbl.getBoundingClientRect().bottom;
    return toolNameScan().filter((e) => e.getBoundingClientRect().top >= bottom - 2 && shown(e));
  }
  const paletteOpen = () => paletteItems().length >= 3;
  // The right button's row is short (Stack, Zoom, Mag, W/L, Pan); the left one has ~15 tools.
  const paletteSide = () => (paletteItems().length >= 7 ? 0 : 1);

  // Close the tool row quietly, without touching the images:
  //   1) click the dropdown again, 2) a click on the page's root element.
  async function closeDropdown() {
    await sleep(16);
    if (!paletteOpen() || document.querySelector('.modal.in, .modal.show, .select2-container--open')) return;   // v3.79.3: never click while a OnePacs dialog or dropdown is open
    const lbl = paletteSide() === 1 ? rightLabelEl() : leftLabelEl();
    if (lbl) { fireClick(clickableAncestor(lbl), 0); if (await waitFor(() => !paletteOpen(), 200)) { log('tool row closed (toggle)'); return; } }
    // (No Escape here: in OnePacs, Esc means "Default Toolset" and would reset his tools.)
    const root = document.documentElement;
    const init = { bubbles: true, cancelable: true, composed: true, clientX: 1, clientY: innerHeight - 1, button: 0 };
    root.dispatchEvent(new PointerEvent('pointerdown', { ...init, buttons: 1, pointerType: 'mouse', isPrimary: true }));
    root.dispatchEvent(new MouseEvent('mousedown', { ...init, buttons: 1 }));
    root.dispatchEvent(new PointerEvent('pointerup', { ...init, pointerType: 'mouse', isPrimary: true }));
    root.dispatchEvent(new MouseEvent('mouseup', init));
    root.dispatchEvent(new MouseEvent('click', init));
    await sleep(150);
    log(paletteOpen() ? 'tool row still open' : 'tool row closed (outside click)');
  }

  async function replaySteps() {
    for (const step of cfg.panSteps) {
      if (step.type === 'key') { fireKey(step); }
      else {
        const el = await waitFor(() => findStepTarget(step));
        if (!el) { console.warn('[Pan-revert] step not found', step); return false; }
        fireClick(el, step.button || 0);
      }
      await sleep(cfg.stepDelayMs);
    }
    return true;
  }

  const leftIsPan = () => { const t = readLeftTool(); return t === null ? null : /\bpan\b/i.test(t); };

  // v3.25: the left button goes back to the radiologist's own default tool, not always Pan.
  // 'auto' = the navigation tool the left button had before Length was picked.
  // v3.25.2: ANY left-button tool except Length counts (Angle, Crosshairs, Probe… too).
  function noteLeftTool(t) {
    t = (t || '').trim();
    if (!t || !TOOL_NAMES.test(t) || returnRe().test(t)) return;
    if (oneShot && t.toLowerCase() === oneShot.tool.toLowerCase()) return;   // v3.43: a one-measurement tool is not a default
    if (cfg.lastLeftTool !== t) { cfg.lastLeftTool = t; save(); }
  }
  // v3.25.1: watch the toolbar's left-button label itself, so the tool the viewer OPENS with
  // (the OnePacs Preferences default, e.g. Stack) counts too, not only tools clicked with.
  // A label must hold still for 1 s, and nothing is noted while the script or a chord is
  // switching tools, so temporary chord swaps never count.
  // (A quick pick right before Length is caught by notePaletteClick below.)
  let lblSeen = '', lblSince = 0;
  function watchLeftLabel() {
    if (replaying || radialBusy || (chord && !chord.done)) { lblSince = Date.now(); return; }
    const t = (readLeftTool() || '').trim();
    if (t !== lblSeen) {
      lblSeen = t; lblSince = Date.now(); return;
    }
    if (t && Date.now() - lblSince >= 600) noteLeftTool(t);
  }
  // A click in the LEFT button's tool row: picking Length notes the tool on the button right
  // now (the one in use before Length); picking any other tool notes that tool.
  function notePaletteClick(e) {
    if (!e.isTrusted || e.button !== 0 || replaying || radialBusy || !paletteOpen() || paletteSide() !== 0) return;
    const item = paletteItems().find((it) => { if (it === e.target || it.contains(e.target)) return true; const c = clickableAncestor(it); return !!(c && c.contains(e.target) && c.contains(it)); });
    if (!item) return;
    const picked = ownText(item);
    if (returnRe().test(picked)) noteLeftTool(readLeftTool());
    else noteLeftTool(picked);
  }
  function returnToolName() {
    const r = cfg.returnTool || 'auto';
    return r === 'auto' ? (cfg.lastLeftTool || 'Pan') : r;
  }
  async function switchToDefault(reason) {
    const t = returnToolName();
    if (/^pan$/i.test(t)) return switchToPan(reason);
    if (!onViewerPage()) return false;
    const ok = await selectTool(t, 0, true);
    if (ok) { log('Switched to ' + t + ' (' + reason + ')'); if (cfg.showToast) toast('Left click: ' + t, 700); }
    else console.warn('[Pan-revert] switch to ' + t + ' failed', reason);
    armedFallback = false;
    return ok;
  }

  async function switchToPan(reason) {
    if (!onViewerPage()) { toast('Pan-revert: this page is not the viewer page; nothing sent.', 3000); return false; }
    replaying = true;
    let how = '';
    const t0 = performance.now();
    try {
      // 1) OnePacs's own Pan shortcut, sent to the image area of this page only.
      if (cfg.panKey && cfg.panKey.key) {
        await fireToolKey(cfg.panKey, 'Pan', () => leftIsPan() !== false, 200);
        if (cfg.panKey && cfg.panKey.key && leftIsPan() !== false) how = 'P key';
      }
      // v3.91.0: he picked a tool with a key meanwhile: that tool stays.
      if (!how && userToolKeyAt > t0) { KR.gaveUp++; krNote('switch to Pan gave way to a tool key'); armedFallback = false; return false; }
      // 2) Fallback: the recorded toolbar clicks, if any.
      if (!how && cfg.panSteps.length) {
        await replaySteps();
        await sleep(100);
        if (leftIsPan() !== false) how = 'recorded clicks';
      }
      // 3) Never leave the tool row open.
      if (cfg.closeDropdown) await closeDropdown();
    } finally {
      replaying = false;
    }
    armedFallback = false;
    if (!how) {
      toast('Pan-revert: could not switch to Pan (left button shows "' + (readLeftTool() || '?') + '").', 3000);
      console.warn('[Pan-revert] switch failed', reason);
      return false;
    }
    log('Switched to Pan via ' + how + ' (' + reason + ')');
    if (cfg.showToast) toast('Left click: Pan', 700);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Is Length on the left button right now?
  // ---------------------------------------------------------------------------
  let armedFallback = false; // fallback tracking when no label selector is set

  // OnePacs shows the left button's tool name in the toolbar ("Pan ▾"). Find it
  // automatically: the top-most, left-most element whose own text is a tool name.
  const TOOL_NAMES = /^(stack|stack scroll|scroll|zoom|mag|magnify|w\/l|levels|window|pan|length|arrow|angle|roi|probe|crosshairs|ellipse|rectangle|polygon|freehand|annotate|text)$/i;
  const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').replace(/[▾▴▼▲⏷⏶]/g, '').trim();
  // v3.79.3: OnePacs's dialogs (Preferences > Toolsets uses select2 dropdowns that list
  // the same tool names) are never the toolbar. Without this, the script took the
  // Left / Middle dropdowns for the toolbar's tool labels and "closed" the open one with
  // clicks, which drew a second, broken copy of the list on top.
  const DIALOG_SEL = '.modal, .select2-container, .select2-dropdown, [role="dialog"], .x-window';
  const inDialog = (el) => !!(el && el.closest && el.closest(DIALOG_SEL));
  // v3.81.1: OnePacs puts each Toolsets dropdown inside a <label>. A click on the select2 box
  // then also "clicks" the hidden native <select> behind it (the label passes the click on),
  // and in the viewer that opened Chrome's own picker: the narrow white list on top of the
  // real one. Cancel only that pass-on (select2 opens on the press, so nothing else changes),
  // and never let a press or click reach a select2-hidden native <select>.
  const s2Hidden = (el) => !!(el && el.tagName === 'SELECT' && el.classList && el.classList.contains('select2-hidden-accessible'));
  function select2LabelGuard(e) {
    if (!e.isTrusted) return;
    const t = e.target;
    if (s2Hidden(t)) { e.preventDefault(); return; }
    if (e.type !== 'click' || !t || !t.closest) return;
    const box = t.closest('.select2-container');
    if (!box || /^(INPUT|TEXTAREA)$/.test(t.tagName)) return;
    const lab = box.closest('label');
    if (lab && lab.querySelector('select.select2-hidden-accessible')) e.preventDefault();
  }
  // v3.81.0: a full-page scan; when the toolbar labels can't be cached (layout change, only one
  // label showing) it ran every 400 ms and on every chord press. Now at most once per 1.5 s.
  let toolNameMemo = { t: 0, v: [] };
  function toolNameEls() {
    if (Date.now() - toolNameMemo.t < 1500) return toolNameMemo.v.filter((e) => e.isConnected);
    const v = toolNameScan();
    toolNameMemo = { t: Date.now(), v };
    return v;
  }
  function toolNameScan() {
    const out = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('[data-pan-revert-ui]') || inDialog(el)) continue;
      const t = ownText(el);
      if (t && t.length < 20 && TOOL_NAMES.test(t) && visible(el)) out.push(el);
    }
    return out;
  }
  // The toolbar row shows the left button's tool, then the right button's ("Pan ▾", "Zoom ▾").
  let cachedRow = [];
  const rowOk = (el) => el && el.isConnected && !inDialog(el) && visible(el) && TOOL_NAMES.test(ownText(el));
  function labelEls() {
    if (cachedRow.length === 2 && cachedRow.every(rowOk)) return cachedRow;
    const els = toolNameEls();
    if (!els.length) return (cachedRow = []);
    const minTop = Math.min(...els.map((e) => e.getBoundingClientRect().top));
    const row = els.filter((e) => e.getBoundingClientRect().top <= minTop + 8);
    row.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    if (cfg.leftLabelSelector) { try { const el = document.querySelector(cfg.leftLabelSelector); if (rowOk(el) && row[0] !== el) row.unshift(el); } catch (e) {} }
    return (cachedRow = row.slice(0, 2));
  }
  const leftLabelEl = () => labelEls()[0] || null;
  const rightLabelEl = () => labelEls()[1] || null;
  function readTool(side) {
    const el = side === 1 ? rightLabelEl() : leftLabelEl();
    return el ? ownText(el) || labelOf(el) : null;
  }
  const readLeftTool = () => readTool(0);

  function lengthIsActive() {
    const t = readLeftTool();
    if (t !== null) return returnRe().test(t);
    return armedFallback;
  }

  // Fallback: watch for the Length tool being chosen with the left mouse button.
  const OTHER_TOOLS = /\b(pan|zoom|stack|scroll|level|window|angle|annotat|ellipse|rectangle|polygon|freehand|probe|magnif|crosshair|roi)\b/i;
  function trackToolChoice(e) {
    if (cfg.leftLabelSelector || replaying) return;
    if (isViewport(e.target)) return;
    const txt = labelOf(clickableAncestor(e.target));
    if (!txt) return;
    if (returnRe().test(txt)) {
      if (e.button === 0) { armedFallback = true; dbg(txt.split(' | ')[0] + ' selected (left button)'); }
    } else if (OTHER_TOOLS.test(txt) && e.button === 0) {
      if (armedFallback) dbg('Other tool selected: ' + txt.split(' | ')[0]);
      armedFallback = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Detecting a finished measurement
  // ---------------------------------------------------------------------------
  function isViewport(el) {
    if (!el || !el.closest) return false;
    if (el.closest('[data-pan-revert-ui]')) return false;
    if (cfg.viewportSelector) { try { return !!el.closest(cfg.viewportSelector); } catch (e) { return false; } }
    return el.tagName === 'CANVAS' || !!el.closest('svg') || !!el.closest('canvas');
  }

  let down = null;       // {x,y,t,target}
  let clickCount = 0;
  let clickResetTimer = null;
  let pendingSwitch = null;

  function onPointerDown(e) {
    if (!cfg.enabled || cfg.lengthToPan === false || replaying) return;
    if (e.button !== 0 || e.pointerType === 'touch') return;
    if (!isViewport(e.target)) { notePaletteClick(e); trackToolChoice(e); return; }
    const lenOn = lengthIsActive();
    if (!lenOn && !oneShotActive()) { down = null; if (e.isTrusted && e.buttons === 1) noteLeftTool(readLeftTool()); return; }
    down = { x: e.clientX, y: e.clientY, t: Date.now(), os: !lenOn, tool: (readLeftTool() || '').toLowerCase() };   // os: a one-shot ring tool (v3.43)
  }
  // v4.2.0: tools that a single drag or two clicks don't finish. Angle = a drag then a click (or
  // three clicks); Probe = one click; Polygon / Freehand = closed by a click back on the first point
  // (from the 3rd point on) or, Freehand only, one long drawn drag.
  let meas = null;   // { tool, ups, drags, x0, y0 }
  const MULTI_STEP = /\b(angle|probe|polygon|freehand)\b/;
  function multiStepDone(tool, e, moved) {
    const kind = (tool.match(MULTI_STEP) || [])[1];
    if (!meas || meas.tool !== tool) meas = { tool, ups: 0, drags: 0, x0: e.clientX, y0: e.clientY };
    meas.ups++; if (moved >= cfg.minDragPx) meas.drags++;
    let done = false;
    if (kind === 'probe') done = true;
    else if (kind === 'angle') done = (meas.drags >= 1 && meas.ups >= 2) || meas.ups >= 3;
    else {
      if (kind === 'freehand' && moved >= cfg.minDragPx * 4) done = true;
      else if (meas.ups >= 3 && Math.hypot(e.clientX - meas.x0, e.clientY - meas.y0) <= 12) done = true;
    }
    if (done) meas = null;
    else dbg(kind + ' step ' + meas.ups);
    return done;
  }

  function onPointerUp(e) {
    if (!cfg.enabled || replaying || !down || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const os = down.os, dtool = down.tool || '';
    down = null;
    if (os) {   // v3.43: a ring-picked measuring tool goes back to the default after one measurement
      if (!oneShot) return;
      oneShot.ups++; if (moved >= cfg.minDragPx) oneShot.drags++;
      const t = oneShot.tool.toLowerCase();
      const done = MULTI_STEP.test(t) ? multiStepDone(t, e, moved) : (oneShot.drags >= 1 || oneShot.ups >= 2);
      if (done) { const tl = oneShot.tool; oneShot = null; clearTimeout(pendingSwitch); pendingSwitch = setTimeout(() => switchToDefault(tl + ' done'), cfg.delayMs); }
      return;
    }
    if (MULTI_STEP.test(dtool) && !lengthRe().test(dtool)) {   // v4.2.0
      if (multiStepDone(dtool, e, moved)) { clickCount = 0; clearTimeout(pendingSwitch); pendingSwitch = setTimeout(() => switchToDefault(dtool + ' done'), cfg.delayMs); }
      return;
    }
    const dragDone = moved >= cfg.minDragPx && cfg.completion !== 'clicks';
    let clickDone = false;
    if (!dragDone && cfg.completion !== 'drag') {
      clickCount++;
      clearTimeout(clickResetTimer);
      clickResetTimer = setTimeout(() => { clickCount = 0; }, 15000);
      if (clickCount >= cfg.clicksToComplete) clickDone = true;
      else dbg('Measurement click ' + clickCount + '/' + cfg.clicksToComplete);
    }
    if (dragDone || clickDone) {
      clickCount = 0;
      clearTimeout(pendingSwitch);
      pendingSwitch = setTimeout(() => switchToDefault(dragDone ? 'drag ' + Math.round(moved) + 'px' : 'clicks'), cfg.delayMs);
    }
  }

  function onKeyDown(e) {
    if (replaying) return;
    if (!cfg.leftLabelSelector && cfg.lengthHotkeys.length) {
      if (cfg.lengthHotkeys.map((k) => k.toLowerCase()).includes((e.key || '').toLowerCase())) { armedFallback = true; dbg('Length hotkey pressed'); }
    }
    if (e.key === 'Escape') { clickCount = 0; oneShot = null; meas = null; }
  }


  // ---------------------------------------------------------------------------
  // Status. (v3.87.2: the "Pan steps" recorder and the left-button label picker that
  // lived here had no button left in any panel and were removed. Steps or a label saved
  // by an early version are still used.)
  // ---------------------------------------------------------------------------
  function showStatus() {
    const s = [
      'Pan-revert ' + (cfg.enabled ? 'ON' : 'OFF') + frameTag,
      'Viewer page: ' + cfg.viewerPage,
      'Left button tool (auto-detected): ' + (readLeftTool() ?? 'not found — using fallback tracking'),
      'OnePacs Link: ' + (({ true: 'ON', false: 'OFF', null: 'not found' })[String(linkIsOn())]) + ' (read from ' + linkSource + ')' + ' · W/L sync ' + (cfg.wlSync ? 'ON (only while Link is on)' : 'OFF'),
      'Pan shortcut sent: ' + (cfg.panKey && cfg.panKey.key ? cfg.panKey.key.toUpperCase() : 'none'),
      'Length active now: ' + lengthIsActive(),
      'Pan steps: ' + (cfg.panSteps.length ? cfg.panSteps.map((p) => p.type === 'key' ? 'key ' + p.key : (p.text || p.selector)).join(' → ') : 'none recorded'),
      'Completion: ' + cfg.completion + ', debug: ' + cfg.debug,
    ].join('\n');
    console.log('[Pan-revert] config', JSON.parse(JSON.stringify(cfg)));
    toast(s, 7000);
  }

  // ---------------------------------------------------------------------------
  // Start-up: only the viewer page gets listeners and the setup panel.
  // On other OnePacs pages the only thing loaded is a check for the panel hotkey,
  // which can do nothing but offer to mark that page as the viewer.
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Mammography CAD marks on / off (v3.70.0, owner 2026-12-16).
  //   OnePacs's viewer (OHIF v1 + cornerstone) has no CAD SR display of its own that the
  //   script can switch, so the script reads the study's Mammography CAD SR
  //   (SOP 1.2.840.10008.5.1.4.1.1.88.50) itself, read only, with the same /wadop fetch as
  //   the prior-impression SR reader. While CAD is ON it draws each finding's outline on the
  //   image the SR points at (2D view, or the referenced tomo slice; slices within
  //   cfg.cadTomoNear get a thin dashed outline) plus a small open symbol just outside it
  //   (triangle = calcifications, asterisk = mass/density). Nothing else touches the pixels:
  //   no fill, no text on the image. OFF draws nothing. Default OFF when a study opens
  //   (read first, then CAD), unless cfg.cadOnOpen.
  //   Toggle: key (cfg.cadKey, K), the "CAD" chip in the toolbar row, the ring chip on an MG pane.
  // ---------------------------------------------------------------------------
  const CAD_SOP = '1.2.840.10008.5.1.4.1.1.88.50';
  const CAD = { on: !!cfg.cadOnOpen, studies: new Map(), hooked: new WeakSet(), chip: null, lastRef: new WeakMap() };
  const cadMods = () => String(cfg.cadModalities || 'MG').toUpperCase().split(/[^A-Z*]+/).filter(Boolean);
  function cadIsMammo(pane) {
    if (!pane || !cs()) return false;
    const info = imageInfo(pane);
    if (!info || info.color) return false;
    const m = cadMods();
    return m.includes('*') || m.includes(String(info.modality || '').toUpperCase());
  }
  const cadPanes = () => enabledEls().filter((el) => visible(el) && cadIsMammo(el));
  function cadSrInstances(uid) {
    const st = ohifStudies().find((s) => String(s.studyInstanceUid || s.studyInstanceUID || '') === String(uid));
    if (!st) return null;   // the viewer has not listed this study (yet)
    const out = [];
    for (const se of st.seriesList || []) {
      const sr = srIsSeries(se);
      for (const inst of se.instances || []) {
        const sop = String(inst.sopClassUid || inst.sopClassUID || '');
        if (sop === CAD_SOP || (!sop && sr)) out.push(inst);
      }
    }
    return out;
  }
  // SR content tree -> marks: [{ kind, cert, type, pts:[[x,y]..], sop, frames:[..], role:'center'|'outline' }]
  function cadParse(ds, stats) {
    // v3.70.3: real CAD SRs (the owner's test, Dec 16) read fine but gave 0 marks. Handled now:
    //  - SCOORD -> IMAGE by REFERENCE (Referenced Content Item Identifier into the Image Library),
    //    not only by value; findings referenced by the Composite Feature are counted once.
    //  - Image Library entries carry laterality / view / pixel spacing, kept on each mark so a
    //    mark on a "For Processing" image (not in the viewer) can go on the matching view.
    //  - stats: structure counts for the CAD check (code meanings only, no names or IDs).
    stats = stats || {};
    const s = (d, t) => { try { return d.string(t) || ''; } catch (e) { return ''; } };
    const first = (d, t) => { try { const q = d.elements[t]; return q && q.items && q.items[0] ? q.items[0].dataSet : null; } catch (e) { return null; } };
    const name = (d) => { const c = first(d, 'x0040a043'); return c ? s(c, 'x00080104') : ''; };
    const codeOf = (d) => { const c = first(d, 'x0040a043'); return c ? s(c, 'x00080100') : ''; };
    const value = (d) => { const c = first(d, 'x0040a168'); return c ? s(c, 'x00080104') : ''; };
    const kids = (d) => { const q = d && d.elements && d.elements.x0040a730; return q && q.items ? q.items.map((i) => i.dataSet) : []; };
    const num = (d) => { const m = first(d, 'x0040a300'); return m ? parseFloat(s(m, 'x0040a30a')) : NaN; };
    const vtOf = (d) => s(d, 'x0040a040').toUpperCase();
    const floats = (d) => { const el = d.elements.x00700022; if (!el) return []; const n = Math.floor(el.length / 4), out = []; for (let i = 0; i < n; i++) out.push(d.float('x00700022', i)); return out; };
    const refPath = (d) => { const el = d.elements.x0040db73; if (!el) return ''; const n = Math.floor(el.length / 4), out = []; for (let i = 0; i < n; i++) out.push(d.uint32('x0040db73', i)); return out.join('.'); };
    const bump = (o, k) => { o[k] = (o[k] || 0) + 1; };
    stats.vt = stats.vt || {}; stats.rel = stats.rel || {}; stats.gt = stats.gt || {}; stats.top = stats.top || [];
    stats.scoord = stats.scoord || 0; stats.byValue = stats.byValue || 0; stats.byRef = stats.byRef || 0; stats.noImage = stats.noImage || 0; stats.refs = stats.refs || 0;
    stats.template = s(first(ds, 'x0040a504') || ds, 'x0040db00') || stats.template || '';
    stats.title = name(ds) || stats.title || '';
    // 1. index every content item by its identifier (root = 1, its children 1.1, 1.2 ...)
    const byPath = new Map();
    const index = (d, path) => kids(d).forEach((c, i) => { const p = path + '.' + (i + 1); byPath.set(p, c); bump(stats.vt, vtOf(c) || '(ref)'); bump(stats.rel, s(c, 'x0040a010') || '?'); if (c.elements.x0040db73) stats.refs++; index(c, p); });
    byPath.set('1', ds); index(ds, '1');
    kids(ds).forEach((c) => { const n = name(c); if (n && stats.top.length < 12 && !stats.top.includes(n)) stats.top.push(n); });
    const deref = (c) => { const p = refPath(c); return p ? byPath.get(p) || null : null; };
    // 2. an IMAGE item -> { sop, frames, lat, view, spH, spV }
    const imgOf = (im) => {
      const ref = first(im, 'x00081199'); if (!ref) return null;
      const sop = s(ref, 'x00081155'); if (!sop) return null;
      const o = { sop, frames: s(ref, 'x00081160').split('\\').map((x) => parseInt(x, 10)).filter((x) => x > 0) };
      for (const k of kids(im)) {
        const c = codeOf(k), n = name(k).toLowerCase();
        if (c === '111027' || /laterality/.test(n)) o.lat = /right/i.test(value(k)) ? 'R' : /left/i.test(value(k)) ? 'L' : value(k);
        else if (c === '111031' || /^image view$|^view$/.test(n)) o.view = cadViewCode(value(k));
        else if (c === '111026' || /horizontal pixel spacing/.test(n)) o.spH = num(k);
        else if (c === '111066' || /vertical pixel spacing/.test(n)) o.spV = num(k);
      }
      return o;
    };
    const imagesOf = (sc) => {
      const out = [];
      for (const k of kids(sc)) {
        let t = k, how = 'value';
        if (!vtOf(k) && k.elements.x0040db73) { t = deref(k); how = 'ref'; }
        if (t && vtOf(t) === 'IMAGE') { const o = imgOf(t); if (o) { out.push(o); how === 'ref' ? stats.byRef++ : stats.byValue++; } }
      }
      return out;
    };
    // 3. walk, following references to findings too (a Composite Feature that points at its findings)
    const marks = [], seen = new Set(), doneFinding = new Set();
    const certOf = (c) => { const v = kids(c).map((k) => (!vtOf(k) && k.elements.x0040db73 ? deref(k) : k)).filter((k) => k && vtOf(k) === 'NUM' && (codeOf(k) === '111012' || /certainty/i.test(name(k)))).map(num).find((v) => isFinite(v)); return v == null ? null : v; };
    const walk = (d, ctx, depth) => {
      if (depth > 40) return;
      for (let c of kids(d)) {
        if (!vtOf(c) && c.elements.x0040db73) { const t = deref(c); if (!t || doneFinding.has(t) || !(vtOf(t) === 'CODE' && (codeOf(t) === '111059' || /single image finding/i.test(name(t))))) continue; c = t; }
        const vt = vtOf(c);
        let here = ctx;
        if (vt === 'CODE' && (codeOf(c) === '111015' || /composite feature/i.test(name(c)))) here = { comp: ++cadParse.n, compKind: value(c), compCert: certOf(c) };
        if (vt === 'CODE' && (codeOf(c) === '111059' || /single image finding/i.test(name(c)))) {
          if (doneFinding.has(c)) { const prev = marks.filter((m) => m.node === c); if (ctx && ctx.comp) prev.forEach((m) => { m.lid = ctx.comp; m.lkind = ctx.compKind || m.lkind; if (ctx.compCert != null) m.lcert = ctx.compCert; }); continue; }
          doneFinding.add(c);
          here = Object.assign({}, ctx || {}, { kind: value(c) || 'Finding', cert: certOf(c), id: ++cadParse.n, node: c });
        }
        if (vt === 'SCOORD') {
          stats.scoord++;
          const g = floats(c), pts = [];
          for (let i = 0; i + 1 < g.length; i += 2) pts.push([g[i], g[i + 1]]);
          const type = s(c, 'x00700023').toUpperCase(); bump(stats.gt, type || '?');
          const ims = imagesOf(c);
          if (!ims.length) stats.noImage++;
          for (const im of ims) {
            const key = im.sop + '|' + im.frames.join(',') + '|' + type + '|' + g.join(',');
            if (seen.has(key) || !pts.length) continue;
            seen.add(key);
            const h = here || {};
            marks.push(Object.assign({ kind: h.kind || h.compKind || 'Finding', cert: h.cert == null ? null : h.cert, fid: h.id || 0, lid: h.comp || h.id || 0, lkind: h.compKind || h.kind || 'Finding', lcert: h.compCert != null ? h.compCert : h.cert, type, pts, node: h.node || null, role: /center/i.test(name(c)) || codeOf(c) === '111010' ? 'center' : 'outline' }, im));
          }
        }
        walk(c, here, depth + 1);
      }
    };
    walk(ds, null, 0);
    marks.forEach((m) => { delete m.node; });
    return marks;
  }
  function cadViewCode(meaning) {
    const t = String(meaning || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
    if (!t) return '';
    if (/exaggerated/.test(t) && /lateral/.test(t)) return 'XCCL';
    if (/exaggerated/.test(t) && /medial/.test(t)) return 'XCCM';
    if (/cranio caudal|craniocaudal|^cc$/.test(t)) return /from below|caudo/.test(t) ? 'FB' : 'CC';
    if (/medio lateral oblique|mediolateral oblique|^mlo$/.test(t)) return 'MLO';
    if (/latero medial oblique|^lmo$/.test(t)) return 'LMO';
    if (/medio lateral|mediolateral|^ml$/.test(t)) return 'ML';
    if (/latero medial|lateromedial|^lm$/.test(t)) return 'LM';
    return t.toUpperCase().slice(0, 12);
  }
  cadParse.n = 0;
  const cadKindName = (k) => /density|mass/i.test(k) ? 'Mass / density' : /calc/i.test(k) ? 'Calcification cluster' : /distortion/i.test(k) ? 'Architectural distortion' : k;
  function cadLesions(e) {
    const f = new Map(); (e && e.marks || []).forEach((m) => { if (!f.has(m.lid)) f.set(m.lid, m); });
    return [...f.values()].map((m) => cadKindName(m.lkind) + (m.lcert != null ? ' ' + Math.round(m.lcert) + '%' : ''));
  }
  // v3.70.1: OnePacs's /wadop sends an SR as an HTML page (the owner's check, Dec 16), and the
  // plain &contentType=application/dicom did not change that. Try several standard ways to
  // ask for the DICOM file, stop at the first that is one, and keep what each answered for the
  // CAD check (status, type, size only: no UIDs, no content).
  const cadIsDicomBytes = (b) => b && b.length > 132 && b[128] === 68 && b[129] === 73 && b[130] === 67 && b[131] === 77;   // "DICM"
  async function cadFetchDicom(inst, sample, tries) {
    // v3.70.2 (the owner's probe, Dec 16): OnePacs's viewer loads objects over its "websocket:"
    // link; its loader parses the DICOM into the WADO loader's dataset cache, keyed by that
    // link, and only then fails (an SR has no pixels). So ask the viewer's own loader for the
    // SR's websocket link and read the parsed file from that cache. /wadop gives HTML or 400.
    const ws = Object.values(inst.urls || {}).map(String).find((u) => /^websocket:/i.test(u));
    const Lw = PAGE.cornerstoneWADOImageLoader, mw = Lw && Lw.wadouri && Lw.wadouri.dataSetCacheManager;
    if (ws && mw && cs()) {
      const t = { name: 'viewer websocket loader' };
      const keys = [ws.replace(/^websocket:/i, ''), ws];
      const got = () => { for (const k of keys) { try { let d = mw.get(k); if (d && d.dataSet) d = d.dataSet; if (d && d.elements && typeof d.string === 'function') return d; } catch (e) {} } return null; };
      let ds = got();
      if (!ds) {
        try { const lp = lgLoad(ws, 'CAD report', 'bg', (x) => cs().loadImage(x)); if (!lp) throw new Error('held back by the image-load guard'); const pr = lp && (lp.promise || lp); if (pr && pr.catch) pr.catch(() => {}); } catch (e) { t.err = String(e && e.message || e).slice(0, 80); }
        ds = await waitFor(got, 12000, 150);
      }
      t.dicom = !!ds; if (!ds && !t.err) t.err = 'nothing in the cache after 12 s';
      tries.push(t);
      if (ds) return ds;
    }
    const url = srUrlOf(inst);
    if (!url) throw new Error('the SR has no file link');
    const abs = new URL(url, location.href);
    const add = (u, kv) => { const x = new URL(u.href); for (const [k, v] of Object.entries(kv)) x.searchParams.set(k, v); return x; };
    const V = [];
    let img = null; try { if (sample && /^https?:/i.test(sample.replace(/^(wadouri|dicomweb):/, ''))) img = new URL(sample.replace(/^(wadouri|dicomweb):/, ''), location.href); } catch (e) {}
    if (img) {   // the extra settings an IMAGE link carries (OnePacs serves the images as DICOM)
      const b = new URL(abs.href);
      for (const [k, v] of img.searchParams) if (!/^(studyUID|seriesUID|objectUID|frame|frameNumber)$/i.test(k) && !b.searchParams.has(k)) b.searchParams.set(k, v);
      if (b.href !== abs.href) V.push(['image link settings', b, {}]);
      if (img.pathname !== abs.pathname) { const c = new URL(img.href); c.searchParams.delete('frame'); for (const k of ['studyUID', 'seriesUID', 'objectUID']) { const v = abs.searchParams.get(k); if (v) c.searchParams.set(k, v); } V.push(['image link path', c, {}]); }
    }
    V.push(['contentType=application/dicom', add(abs, { contentType: 'application/dicom' }), {}]);
    V.push(['requestType=WADO + contentType + transferSyntax', add(abs, { requestType: 'WADO', contentType: 'application/dicom', transferSyntax: '1.2.840.10008.1.2.1' }), {}]);
    V.push(['contentType=application/octet-stream', add(abs, { contentType: 'application/octet-stream' }), {}]);
    V.push(['Accept: application/dicom', abs, { headers: { Accept: 'application/dicom' } }]);
    for (const [name, u, opt] of V) {
      const t = { name };
      try {
        const res = await fetch(u.href, Object.assign({ credentials: 'include' }, opt));
        t.status = res.status; t.type = String(res.headers.get('content-type') || '').split(';')[0];
        const bytes = new Uint8Array(await res.arrayBuffer()); t.size = bytes.length;
        let ds = null;
        if (res.ok && (cadIsDicomBytes(bytes) || /dicom|octet|multipart/i.test(t.type))) ds = srParseBytes(bytes, String(res.headers.get('content-type') || ''));
        t.dicom = !!ds;
        if (!ds && /html|text/i.test(t.type)) { const h = new TextDecoder().decode(bytes); t.hint = ['SCOORD', 'POLYLINE', 'POINT', 'Outline', 'Center', 'Graphic'].filter((w) => h.includes(w)).join('/') || 'no coordinate words'; }
        tries.push(t);
        if (ds) return ds;
      } catch (e) { t.err = e.message; tries.push(t); }
    }
    // Last: OnePacs's own DICOM file loader (it may add headers the plain fetch lacks).
    const L = PAGE.cornerstoneWADOImageLoader;
    const m = L && L.wadouri && L.wadouri.dataSetCacheManager;
    if (m && typeof m.load === 'function') {
      for (const [name, u] of [['image loader', abs], ['image loader + contentType', add(abs, { contentType: 'application/dicom' })]]) {
        const t = { name };
        try { const ds = await m.load(u.href, L.internal && L.internal.xhrRequest, 'wadouri:' + u.href); t.dicom = !!(ds && ds.elements); tries.push(t); if (t.dicom) return ds; }
        catch (e) { t.err = String((e && (e.message || e.status || e.statusText)) || e).slice(0, 80); tries.push(t); }
      }
    } else tries.push({ name: 'image loader', err: 'not available' });
    return null;
  }
  function cadStudy(uid) {
    if (!uid) return null;
    let e = CAD.studies.get(uid);
    // v3.86.0: a CAD report that can't be read is tried again after 15 s, then 1 min, then every
    // 5 min. It used to be fetched again (several requests) every 15 s for as long as the
    // mammogram was on screen. Turning CAD on by hand tries again at once (cadSet).
    const wait = e && e.state === 'err' ? [15000, 60000, 300000][Math.min(2, (e.n || 1) - 1)] : 15000;
    if (e && (e.state === 'ok' || e.state === 'loading' || Date.now() - e.t < wait)) return e;
    e = { state: 'loading', marks: [], sr: 0, t: Date.now(), why: '', tries: [], n: e && e.state === 'err' ? (e.n || 1) + 1 : 1 };
    CAD.studies.set(uid, e); capMap(CAD.studies, 30);
    (async () => {
      try {
        const insts = cadSrInstances(uid);
        if (!insts) { e.state = 'none'; e.why = 'the viewer has not listed this study yet'; }
        else if (!insts.length) { e.state = 'none'; e.why = 'no CAD SR in this study'; }
        else {
          let readErr = '';
          for (const inst of insts) {
            try {
              let sample = ''; for (const el of cadPanes()) { const rf = cadImageRef(el); if (rf && rf.study === uid) { sample = String(rf.img.imageId || ''); break; } }
              const ds = await cadFetchDicom(inst, sample, e.tries);
              if (!ds) { readErr = 'the SR came back as a web page, not a DICOM file (' + e.tries.length + ' ways tried)'; continue; }
              let sop = ''; try { sop = ds.string('x00080016') || ''; } catch (er) {}
              if (sop !== CAD_SOP) continue;
              e.sr++; e.stats = e.stats || {}; e.marks.push(...cadParse(ds, e.stats)); e.listed = cadStudySops(uid);
            } catch (er) { readErr = er.message; }
          }
          e.state = e.sr ? 'ok' : readErr ? 'err' : 'none';
          e.why = e.sr ? '' : readErr || 'the SR in this study is not a CAD SR';
        }
      } catch (er) { e.state = 'err'; e.why = er.message; }
      e.t = Date.now();
      log('CAD ' + e.state + ': ' + e.sr + ' SR, ' + e.marks.length + ' marks' + (e.why ? ' (' + e.why + ')' : ''));
      cadRedraw(); cadChipRender();
    })();
    return e;
  }
  // The image in a pane: SOP Instance UID and 1-based frame number.
  function cadImageRef(el) {
    let en = null; try { en = cs().getEnabledElement(el); } catch (e) {}
    const img = en && en.image; if (!img) return null;
    const id = String(img.imageId || '');
    let sop = '';
    try { const m = cs().metaData.get('sopCommonModule', id); sop = (m && (m.sopInstanceUID || m.sopInstanceUid)) || ''; } catch (e) {}
    if (!sop && img.data && img.data.string) { try { sop = img.data.string('x00080018') || ''; } catch (e) {} }
    if (!sop) { const m = /[?&]objectUID=([\d.]+)/i.exec(id) || /\/instances\/([\d.]+)/.exec(id); if (m) sop = m[1]; }
    let frame = 0, how = '';
    try {   // a multi-frame object shown as a stack of its frames: frame = place in the stack
      const st = PAGE.cornerstoneTools.getToolState(el, 'stack'); const sd = st && st.data && st.data[0];
      const base = (x) => String(x).replace(/\/frames\/\d+/, '').replace(/([?&])frame=\d+&?/, '$1').replace(/[?&]$/, '');
      if (sd && sd.imageIds && sd.imageIds.length > 1 && sd.imageIds.every((x) => base(x) === base(sd.imageIds[0]))) { frame = (sd.currentImageIdIndex || 0) + 1; how = 'stack'; }
      else if (sd && sd.imageIds && sd.imageIds.length > 1 && sop) {   // v3.70.2: websocket ids differ per frame; same object at both ends = one multi-frame object
        const sopOf = (x) => { try { const m = cs().metaData.get('sopCommonModule', x); return (m && (m.sopInstanceUID || m.sopInstanceUid)) || ''; } catch (e) { return ''; } };
        const a = sopOf(sd.imageIds[0]), z = sopOf(sd.imageIds[sd.imageIds.length - 1]);
        if (a === sop && z === sop) { frame = (sd.currentImageIdIndex || 0) + 1; how = 'stack (one object)'; }
      }
    } catch (e) {}
    if (!frame) { let m = /\/frames\/(\d+)/.exec(id); if (m) { frame = +m[1]; how = 'wadors'; } else if ((m = /[?&]frame=(\d+)/.exec(id))) { frame = +m[1] + 1; how = 'wadouri'; } }
    let study = ''; try { study = (imageInfo(el) || {}).study || ''; } catch (e) {}
    return { sop, frame: frame || 1, how: how || 'single', study, en, img };
  }
  function cadRedraw() { for (const el of enabledEls()) { try { if (cadIsMammo(el)) cs().updateImage(el); } catch (e) {} } }
  function cadSet(on, quiet) {
    CAD.on = !!on;
    for (const el of cadPanes()) { const r = cadImageRef(el); if (r && r.study) { const e0 = CAD.studies.get(r.study); if (on && !quiet && e0 && e0.state === 'err') e0.t = 0; cadStudy(r.study); } cadHookPane(el); }
    cadRedraw(); cadChipRender();
    if (!quiet) {
      let n = 0, how = '';
      for (const el of cadPanes()) { const r = cadImageRef(el); const e = r && CAD.studies.get(r.study); if (e && e.state === 'ok') n = Math.max(n, cadLesions(e).length); else if (e && !how) how = e.state === 'loading' ? 'reading the CAD SR…' : e.why; }
      toast(CAD.on ? 'CAD ON' + (n ? ' · ' + n + ' finding' + (n === 1 ? '' : 's') + ' in the CAD SR' : how ? ' (' + how + ')' : '') : 'CAD off', 1600);
    }
    log('CAD ' + (CAD.on ? 'on' : 'off'));
  }
  function cadHookPane(el) {
    if (!el || CAD.hooked.has(el) || !cs()) return;
    CAD.hooked.add(el);
    const ev = (cs().EVENTS && cs().EVENTS.IMAGE_RENDERED) || 'cornerstoneimagerendered';
    el.addEventListener(ev, (e) => { try { cadDraw(el, e.detail); } catch (er) {} });
  }
  // SOP Instance UIDs the viewer lists for a study (to know if a CAD mark's image is shown at all).
  function cadStudySops(uid) {
    const st = ohifStudies().find((x) => String(x.studyInstanceUid || x.studyInstanceUID || '') === String(uid));
    const out = new Set();
    for (const se of (st && st.seriesList) || []) for (const i of se.instances || []) { const u = i.sopInstanceUid || i.sopInstanceUID; if (u) out.add(String(u)); }
    return out;
  }
  // Laterality + view of the image in a pane: its DICOM header (raw or the viewer's cached copy),
  // then cornerstone metadata, then the series description ("R CC", "LMLO").
  const CAD_VIEWS = new WeakMap();
  function cadPaneView(el, ref) {
    const key = ref.sop; const hit = CAD_VIEWS.get(el);
    if (hit && hit.key === key) return hit.v;
    const v = { lat: '', view: '', spH: NaN, spV: NaN, how: '' };
    const s = (d, t) => { try { return d.string(t) || ''; } catch (e) { return ''; } };
    let d = ref.img && ref.img.data && ref.img.data.string ? ref.img.data : null;
    if (!d) {
      try {
        const Lw = PAGE.cornerstoneWADOImageLoader, mw = Lw && Lw.wadouri && Lw.wadouri.dataSetCacheManager;
        let inst = null;
        for (const st of ohifStudies()) for (const se of st.seriesList || []) for (const i of se.instances || []) if (String(i.sopInstanceUid || i.sopInstanceUID || '') === key) inst = i;
        const ws = inst && Object.values(inst.urls || {}).map(String).find((u) => /^websocket:/i.test(u));
        if (ws && mw) for (const k of [ws.replace(/^websocket:/i, ''), ws]) { let x = mw.get(k); if (x && x.dataSet) x = x.dataSet; if (x && x.elements) { d = x; break; } }
      } catch (e) {}
    }
    if (d) {
      v.lat = (s(d, 'x00200062') || s(d, 'x00200060')).toUpperCase().slice(0, 1);
      const vc = d.elements.x00540220 && d.elements.x00540220.items && d.elements.x00540220.items[0];
      v.view = (vc && cadViewCode(s(vc.dataSet, 'x00080104'))) || cadViewCode(s(d, 'x00185101')) || '';
      const ps = (s(d, 'x00280030') || s(d, 'x00181164')).split('\\').map(parseFloat);
      if (isFinite(ps[0])) { v.spV = ps[0]; v.spH = isFinite(ps[1]) ? ps[1] : ps[0]; }
      v.how = 'header';
    }
    if (!v.lat || !v.view) {
      let desc = ''; try { const m = cs().metaData.get('generalSeriesModule', ref.img.imageId); desc = (m && m.seriesDescription) || ''; if (!v.lat && m && m.laterality) v.lat = String(m.laterality).toUpperCase().slice(0, 1); } catch (e) {}
      if (!desc) { try { desc = (imageInfo(el) || {}).desc || ''; } catch (e) {} }
      const m = /(?:^|[^a-z])(r|l|rt|lt|right|left)[\s_-]*(xccl|xccm|cc|mlo|ml|lm|lmo|fb)(?![a-z])/i.exec(desc);
      if (m) { v.lat = v.lat || m[1][0].toUpperCase(); v.view = v.view || m[2].toUpperCase(); v.how = v.how ? v.how + '+description' : 'description'; }
    }
    if (!isFinite(v.spH)) { try { v.spH = +ref.img.columnPixelSpacing; v.spV = +ref.img.rowPixelSpacing; } catch (e) {} }
    CAD_VIEWS.set(el, { key, v });
    return v;
  }
  // Marks for the image in a pane: its own (same SOP), else - when the CAD marked an image the
  // viewer does not have (e.g. the "For Processing" copy) - those with the same laterality + view,
  // scaled by pixel spacing when both are known.
  function cadMarksFor(el, ref, e) {
    const own = e.marks.filter((m) => m.sop === ref.sop);
    if (own.length) return { list: own, how: 'same image' };
    if (cfg.cadMatchView === false) return { list: [], how: '' };
    if (/^stack/.test(ref.how)) return { list: [], how: '' };   // never put 2D marks on every tomo slice
    const listed = e.listed || new Set();
    const pv = cadPaneView(el, ref);
    if (!pv.lat || !pv.view) return { list: [], how: '' };
    const list = e.marks.filter((m) => !m.frames.length && !listed.has(m.sop) && m.lat === pv.lat && m.view === pv.view).map((m) => {
      const kx = isFinite(m.spH) && m.spH > 0 && isFinite(pv.spH) && pv.spH > 0 ? m.spH / pv.spH : 1;
      const ky = isFinite(m.spV) && m.spV > 0 && isFinite(pv.spV) && pv.spV > 0 ? m.spV / pv.spV : kx;
      return kx === 1 && ky === 1 ? m : Object.assign({}, m, { pts: m.pts.map((q) => [q[0] * kx, q[1] * ky]) });
    });
    return { list, how: list.length ? 'same view (' + pv.lat + ' ' + pv.view + ')' : '' };
  }
  function cadDraw(el, det) {
    if (!CAD.on || !cfg.enabled || !det || !det.canvasContext || !cadIsMammo(el)) return;
    const ref = cadImageRef(el); if (!ref || !ref.sop) return;
    CAD.lastRef.set(el, ref);
    const e = cadStudy(ref.study); if (!e || e.state !== 'ok') return;
    const near = Math.max(0, +cfg.cadTomoNear || 0);
    const mine = cadMarksFor(el, ref, e).list.map((m) => {
      if (!m.frames.length || m.sop !== ref.sop) return { m, d: 0 };
      const d = Math.min(...m.frames.map((f) => Math.abs(f - ref.frame)));
      return d <= near ? { m, d } : null;
    }).filter(Boolean);
    if (!mine.length) return;
    const ctx = det.canvasContext, color = cfg.cadColor || '#ffd60a';
    const toC = (p) => cs().pixelToCanvas(el, { x: p[0], y: p[1] });
    const byF = new Map();
    for (const x of mine) { const k = x.m.fid + '|' + x.d; if (!byF.has(k)) byF.set(k, []); byF.get(k).push(x); }
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.strokeStyle = color; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 2;
      for (const list of byF.values()) {
        const solid = list[0].d === 0;
        ctx.globalAlpha = solid ? 1 : 0.6;
        ctx.setLineDash(solid ? [] : [5, 4]);
        ctx.lineWidth = solid ? 1.75 : 1.25;
        let box = null, centre = null;
        const grow = (q) => { box = box ? { x0: Math.min(box.x0, q.x), y0: Math.min(box.y0, q.y), x1: Math.max(box.x1, q.x), y1: Math.max(box.y1, q.y) } : { x0: q.x, y0: q.y, x1: q.x, y1: q.y }; };
        for (const { m } of list) {
          const P = m.pts.map(toC);
          if (m.type === 'POINT' || m.type === 'MULTIPOINT') { if (!centre) centre = P[0]; continue; }
          ctx.beginPath();
          if (m.type === 'CIRCLE' && P.length >= 2) {
            const r = Math.hypot(P[1].x - P[0].x, P[1].y - P[0].y);
            ctx.arc(P[0].x, P[0].y, r, 0, 2 * Math.PI);
            grow({ x: P[0].x - r, y: P[0].y - r }); grow({ x: P[0].x + r, y: P[0].y + r });
          } else if (m.type === 'ELLIPSE' && P.length >= 4) {
            const cx = (P[0].x + P[1].x) / 2, cy = (P[0].y + P[1].y) / 2;
            const a = Math.hypot(P[1].x - P[0].x, P[1].y - P[0].y) / 2, b = Math.hypot(P[3].x - P[2].x, P[3].y - P[2].y) / 2;
            ctx.ellipse(cx, cy, a, b, Math.atan2(P[1].y - P[0].y, P[1].x - P[0].x), 0, 2 * Math.PI);
            grow({ x: cx - a, y: cy - a }); grow({ x: cx + a, y: cy + a });
          } else {
            P.forEach((q, i) => { if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); grow(q); });
            if (m.type === 'POLYGON') ctx.closePath();
          }
          ctx.stroke();
        }
        // Symbol: just outside the outline (top right), or around the point if there is no outline.
        const calc = /calc/i.test(list[0].m.kind);
        const R = solid ? 6 : 5;
        const at = box ? { x: box.x1 + R + 5, y: box.y0 - R - 3 } : centre;
        if (!at) continue;
        ctx.setLineDash([]); ctx.beginPath();
        if (calc) { ctx.moveTo(at.x, at.y - R); ctx.lineTo(at.x + R * 0.87, at.y + R * 0.5); ctx.lineTo(at.x - R * 0.87, at.y + R * 0.5); ctx.closePath(); }
        else for (let i = 0; i < 3; i++) { const a = (Math.PI / 3) * i + Math.PI / 2; ctx.moveTo(at.x + R * Math.cos(a), at.y + R * Math.sin(a)); ctx.lineTo(at.x - R * Math.cos(a), at.y - R * Math.sin(a)); }
        ctx.stroke();
      }
    } finally { ctx.restore(); }
  }
  // Chip in the toolbar row (right of OnePacs's icons, and of the SUVmax strip when it shows).
  function cadChipRender() {
    const panes = cadPanes();
    if (!panes.length || cfg.cadChip === false || !cfg.enabled) { if (CAD.chip) CAD.chip.style.display = 'none'; return; }
    if (!CAD.chip) {
      const c = CAD.chip = document.createElement('button');
      c.type = 'button'; c.setAttribute('data-pan-revert-ui', '1'); c.setAttribute('data-cad-chip', '1');
      c.addEventListener('click', (e) => { e.stopPropagation(); cadSet(!CAD.on); });
      for (const t of ['pointerdown', 'mousedown', 'mouseup']) c.addEventListener(t, (e) => e.stopPropagation());
    }
    const c = CAD.chip;
    let st = 'none', n = 0, why = '', kinds = [];
    for (const el of panes) {
      const r = cadImageRef(el); const e = r && cadStudy(r.study); if (!e) continue;
      if (e.state === 'ok') { st = 'ok'; const l = cadLesions(e); if (l.length >= n) { n = l.length; kinds = l; } }
      else if (st !== 'ok' && e.state === 'loading') st = 'loading';
      else if (st === 'none' && e.state === 'err') { st = 'err'; why = e.why; }
      else if (!why) why = e.why;
    }
    const key = ((cfg.cadKey && cfg.cadKey.key) || '').toUpperCase();
    const col = cfg.cadColor || '#ffd60a';
    c.textContent = st === 'ok' ? (CAD.on ? '◎ CAD on · ' + n : '◎ CAD off') : st === 'loading' ? '◎ CAD …' : st === 'err' ? '◎ CAD ⚠' : '◎ CAD: none';
    c.title = (st === 'ok' ? 'Mammography CAD marks from this study’s CAD SR (read only). ' + n + ' finding' + (n === 1 ? '' : 's') + ': ' + kinds.join('; ') + '.\nClick: CAD ' + (CAD.on ? 'off' : 'on') + '.'
      : st === 'loading' ? 'Reading the CAD SR…' : st === 'err' ? 'Could not read the CAD SR: ' + why : 'No CAD marks for this study (' + (why || 'no CAD SR') + ').') + (key ? '  Key: ' + key : '');
    const on = CAD.on && st === 'ok';
    c.style.cssText = UI_BASE + 'position:fixed;z-index:2147483646;display:block;padding:3px 10px;border-radius:10px;cursor:pointer;white-space:nowrap;font:600 12px/1.4 system-ui,sans-serif;' +
      'border:1px solid ' + (st === 'err' ? '#ff453a' : st === 'ok' ? col : '#666') + ';background:' + (on ? hexRgba(col, 0.28) : 'rgba(20,20,20,.92)') + ';color:' + (st === 'ok' ? '#fff' : '#999') + ';';
    mountUi(c);
    const link = document.getElementById('linkStackScroll');
    let bar = link; while (bar && bar.parentElement && bar.getBoundingClientRect().width < innerWidth * 0.5) bar = bar.parentElement;
    const r = bar && bar.getBoundingClientRect();
    if (!r || !(r.height > 0 && r.height < 160)) { c.style.display = 'none'; return; }
    let right = r.left;
    for (const x of bar.querySelectorAll('*')) {
      if (x.closest('[data-pan-revert-ui]')) continue;
      const q = x.getBoundingClientRect();
      if (q.width > 0 && q.width < 240 && q.height > 0 && q.bottom > r.top && q.top < r.bottom && q.right > right) right = q.right;
    }
    if (suvChip && suvChip.style.display !== 'none' && suvChip.isConnected) { const q = suvChip.getBoundingClientRect(); if (q.width) right = Math.max(right, q.right - 16 + 8); }
    const left = Math.round(Math.min(right + 16, innerWidth - 130));
    c.style.left = left + 'px'; c.style.right = 'auto'; c.style.bottom = 'auto';
    c.style.top = Math.round(r.top + (r.height - c.offsetHeight) / 2) + 'px';
  }
  function cadKeyDown(e) {
    if (!e.isTrusted || capturingKey || isTyping(e.target) || !cfg.enabled || !cfg.cadKey) return;
    if (!keyIs(e, cfg.cadKey)) return;
    for (const hk of Object.values(cfg.toolHotkeys || {})) if (hk && keyIs(e, Object.assign({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, hk))) return;   // a OnePacs tool key wins
    if (!cadPanes().length) return;   // no mammogram on screen: leave the key alone
    block(e); if (e.repeat) return;
    cadSet(!CAD.on);
  }
  // ⚙ "Copy the CAD check": what the script sees (no names, IDs or dates).
  function cadCheck() {
    const ver = scriptVersion() || '';
    const L = ['CAD check v' + ver + frameTag + ' · CAD ' + (CAD.on ? 'ON' : 'off')];
    const panes = cadPanes();
    L.push('Mammo panes on screen: ' + panes.length + ' (of ' + enabledEls().length + ' panes)');
    let native = [];
    try { const all = PAGE.cornerstoneTools.globalImageIdSpecificToolStateManager.saveToolState() || {}; const names = new Set(); for (const id of Object.keys(all)) for (const k of Object.keys(all[id] || {})) names.add(k); native = [...names]; } catch (e) {}
    L.push('OnePacs tool-state types on images: ' + (native.join(', ') || 'none') + (native.some((n) => /cad|sr|mark|finding/i.test(n)) ? '  <- looks like OnePacs CAD marks' : ''));
    const studs = new Set();
    try { const r0 = panes[0] && cadImageRef(panes[0]); if (r0) { const id = String(r0.img.imageId || ''); let shape = id.replace(/[\d]+(\.[\d]+){3,}/g, '<uid>'); if (/^websocket:/i.test(id)) shape = 'websocket:<token>'; else try { const u = new URL(id.replace(/^(wadouri|dicomweb):/, ''), location.href); shape = u.pathname + ' ?' + [...u.searchParams.keys()].join('&'); } catch (er) {} L.push('Image link shape: ' + shape.slice(0, 200)); } } catch (er) {}
    try { const st = ohifStudies().find((x) => cadSrInstances(String(x.studyInstanceUid || x.studyInstanceUID || '')) && (cadSrInstances(String(x.studyInstanceUid || x.studyInstanceUID || '')) || []).length); const inst = st && cadSrInstances(String(st.studyInstanceUid || st.studyInstanceUID || ''))[0]; if (inst) { const u = new URL(srUrlOf(inst), location.href); L.push('SR link shape: ' + u.pathname + ' ?' + [...u.searchParams.keys()].join('&') + ' · other links: ' + Object.values(inst.urls || {}).map((x) => String(x).split(':')[0]).join(', ')); } } catch (er) {}
    panes.forEach((el, i) => {
      const r = cadImageRef(el); if (!r) { L.push('Pane ' + (i + 1) + ': no image'); return; }
      const e = cadStudy(r.study); studs.add(r.study);
      const mf = e && e.state === 'ok' ? cadMarksFor(el, r, e) : { list: [], how: '' };
      const here = mf.list;
      const fr = [...new Set(here.filter((m) => m.sop === r.sop).flatMap((m) => m.frames))].sort((a, b) => a - b);
      const pv = cadPaneView(el, r);
      L.push('Pane ' + (i + 1) + ': frame ' + r.frame + ' (' + r.how + '), SOP found ' + !!r.sop + ', view ' + (pv.lat || '?') + ' ' + (pv.view || '?') + ' (' + (pv.how || 'not found') + '), spacing ' + (isFinite(pv.spH) ? pv.spH.toFixed(3) : '?') + ', CAD marks for this image ' + here.length + (mf.how ? ' [' + mf.how + ']' : '') + (fr.length ? ' on frame' + (fr.length > 1 ? 's ' : ' ') + fr.join(',') : '') + ', imageId scheme ' + String(r.img.imageId).split(':')[0]);
    });
    let k = 0;
    for (const uid of studs) {
      const e = CAD.studies.get(uid); k++;
      const insts = cadSrInstances(uid);
      L.push('Study ' + k + ': SR objects listed ' + (insts ? insts.length : 'study not listed') + ', state ' + (e ? e.state : '-') + ', CAD SR read ' + (e ? e.sr : 0) + ', marks ' + (e ? e.marks.length : 0) + (e && e.why ? ', ' + e.why : ''));
      for (const t of (e && e.tries) || []) L.push('  try "' + t.name + '": ' + (t.err ? 'error ' + t.err : (t.status != null ? t.status + ' ' + (t.type || '?') + ' ' + t.size + ' bytes' : '') + (t.dicom ? ' -> DICOM OK' : t.hint ? ' (page: ' + t.hint + ')' : '')));
      if (e && e.stats) { const S = e.stats, o = (x) => Object.entries(x || {}).map(([k, v]) => k + ' ' + v).join(', ');
        L.push('  SR structure: template ' + (S.template || '?') + ', title "' + (S.title || '?') + '"; top sections: ' + (S.top || []).join(' | '));
        L.push('  items: ' + o(S.vt) + '; references ' + S.refs);
        L.push('  relationships: ' + o(S.rel));
        L.push('  SCOORD ' + S.scoord + ' (' + o(S.gt) + '): image by value ' + S.byValue + ', by reference ' + S.byRef + ', with no image ' + S.noImage);
        if (e.marks.length) { const sops = [...new Set(e.marks.map((m) => m.sop))]; const listed = e.listed || new Set(); L.push('  marked images: ' + sops.length + ', of them in the viewer: ' + sops.filter((x) => listed.has(x)).length + '; marked views: ' + [...new Set(e.marks.map((m) => (m.lat || '?') + ' ' + (m.view || '?') + (isFinite(m.spH) ? ' @' + m.spH.toFixed(3) : '')))].join(', ')); }
      }
      if (e && e.marks.length) L.push('  findings: ' + cadLesions(e).join('; ') + ' (' + new Set(e.marks.map((m) => m.fid)).size + ' per-image marks)');
    }
    return L.join('\n');
  }
  function activateCad() {
    window.addEventListener('keydown', cadKeyDown, true);
    every(1500, 'CAD chip', () => {
      const panes = cadPanes();
      for (const el of panes) { cadHookPane(el); const r = cadImageRef(el); if (r && r.study) cadStudy(r.study); }
      cadChipRender();
      try { histTick(); } catch (e) {}   // v4.9.0: same job, placed right of the CAD chip (no new timer)
      try { navTick(); } catch (e) {}    // v4.23.0: same job
    });
    try { PAGE.__panRevertCadCheck = () => { const t = cadCheck(); console.log(t); return t; }; } catch (e) {}
  }

  // ---------------------------------------------------------------------------
  // v3.91.0: OnePacs shortcuts that needed several presses (Dec 18, a radiologist: "D for Length
  // took several presses before it turned on; the same with A and Z").
  //   1) OnePacs's shortcut handler (OHIF v1, jquery.hotkeys on the page) ignores every key whose
  //      target is an <input> of any kind (a checkbox too), a <select> or a text box. And its image
  //      tools cancel the mouse press on an image, so clicking an image never takes the keyboard
  //      away from the control that had it. One click on a checkbox, dropdown or slider (OnePacs's
  //      own, or one in the ⚙ panel) left every shortcut dead until a click somewhere else.
  //      Now a press on an image takes the keyboard back (what any other web page does), and a
  //      OnePacs letter key that lands on a non-text control is handed to OnePacs anyway.
  //   2) Keys typed while the series pop-out had the keyboard (raising it takes focus for a
  //      moment, and clicking a thumbnail keeps it there) went nowhere. They go to the viewer now.
  //   3) A tool key pressed just after a measurement lost to the switch back to the default tool
  //      (that switch runs 0.15 s after the mouse is let go, then may take a moment). A tool key
  //      now cancels a waiting switch, and a switch under way gives up instead of undoing the key.
  //   Text boxes, OnePacs dialogs (Preferences) and the script's own keys are left alone.
  //   ⚙ switch: cfg.keyRescue. Counts in the key check (⚙ › Keyboard › Copy the key check).
  // ---------------------------------------------------------------------------
  let userToolKeyAt = 0;   // performance.now() of the last OnePacs TOOL key the user pressed
  const KR = { focus: 0, rescued: 0, popout: 0, cancelled: 0, gaveUp: 0, last: '' };
  const KR_TEXT = /^(text|search|email|url|tel|password|number|date|month|week|time|datetime|datetime-local)$/i;
  // A place where letters are typing, not shortcuts.
  function typesText(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
    return el.tagName === 'INPUT' && KR_TEXT.test(el.getAttribute('type') || 'text');
  }
  const krDesc = (el) => !el || el.nodeType !== 1 ? '?' : el.tagName.toLowerCase() + (el.type && el.tagName === 'INPUT' ? '[' + el.type + ']' : '') + (el.id ? '#' + el.id : '') + (el.closest && el.closest('[data-pan-revert-ui]') ? ' (script panel)' : '');
  const krNote = (what) => { KR.last = new Date().toLocaleTimeString() + ' ' + what; log(what); };
  const hkOfEvent = (e) => ({ key: e.key, ctrlKey: !!e.ctrlKey, altKey: !!e.altKey, shiftKey: !!e.shiftKey, metaKey: !!e.metaKey });
  // The OnePacs functions this key press runs (the user's own list), [] if none.
  function opFor(e) { try { return typeof e.key === 'string' && e.key.length ? opTaken(hkOfEvent(e)) : []; } catch (er) { return []; } }
  const scriptKeyHit = (e) => SCRIPT_KEYS.some(([ck]) => cfg[ck] && cfg[ck].key && keyIs(e, cfg[ck]));
  // A tool key was pressed: a switch back to the default tool that is waiting or under way must not undo it.
  function krToolKey(why) {
    userToolKeyAt = performance.now();
    if (pendingSwitch) { clearTimeout(pendingSwitch); pendingSwitch = null; KR.cancelled++; krNote('switch back to the default tool cancelled: ' + why); }
    clickCount = 0;
  }
  // Same press, sent to the viewer's image area (where OnePacs listens).
  function krSend(e) {
    const k = e.key, kc = e.keyCode || (k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0);
    fireKey({ key: k, code: e.code || (/^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : ''), keyCode: kc, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey });
  }
  // 1a) A press on an image takes the keyboard back from a control.
  function krPointerDown(e) {
    if (!e.isTrusted || cfg.keyRescue === false || !cfg.enabled) return;
    if (!isViewport(e.target)) return;
    const ae = document.activeElement;
    if (!ae || ae === document.body || ae === document.documentElement || ae.contains(e.target)) return;
    if (inDialog(ae)) return;   // a OnePacs dialog keeps its keyboard
    const d = krDesc(ae);
    try { ae.blur(); } catch (er) {}
    if (document.activeElement === ae && ae.tagName === 'IFRAME') { try { window.focus(); } catch (er) {} }
    KR.focus++; krNote('image click took the keyboard back from ' + d);
  }
  // 1b) + 3) Every key press in the viewer.
  function krKeyDown(e) {
    if (!e.isTrusted || capturingKey || cfg.keyRescue === false || !cfg.enabled) return;
    const t = e.target;
    if (typesText(t) || inDialog(t)) return;            // typing, or a OnePacs dialog
    if (scriptKeyHit(e)) return;                        // the script's own keys have their own handlers
    const ops = opFor(e);
    if (!ops.length) return;
    if (!e.repeat && ops.some((o) => o.tool || /^(defaultTool|key:escape)$/.test(o.id))) krToolKey(keyLabel(e.key) + ' = ' + ops[0].name);
    // jquery.hotkeys lets the key through unless it lands on an input / select. Arrows, Enter, Space
    // and the like belong to that control; letters, digits and signs are shortcuts.
    if (!t || t.nodeType !== 1 || !/^(INPUT|SELECT)$/.test(t.tagName)) return;
    if (typeof e.key !== 'string' || e.key.length !== 1 || e.key === ' ') return;
    if (t.closest && t.closest('[data-pan-revert-ui]')) {
      // the ⚙ panel keeps keys typed in it; a key on a panel switch while the pointer is over an image is a shortcut
      if (!lastPtr || !isViewport(document.elementFromPoint(lastPtr.x, lastPtr.y))) return;
    }
    e.preventDefault(); e.stopImmediatePropagation();
    const d = krDesc(t);
    try { t.blur(); } catch (er) {}
    krSend(e);
    KR.rescued++; krNote('key ' + keyLabel(e.key) + ' (' + ops[0].name + ') handed to OnePacs; it had landed on ' + d);
  }
  let lastPtr = null;
  // 2) In the series pop-out: OnePacs letter keys go to the viewer.
  function krPopoutKeys(doc) {
    doc.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || !e.isTrusted || cfg.keyRescue === false || !cfg.enabled) return;
      if (typesText(e.target)) return;
      if (typeof e.key !== 'string' || e.key.length !== 1 || e.key === ' ') return;   // Page Up/Down etc. have their own meaning there
      if (scriptKeyHit(e)) return;
      const ops = opFor(e);
      if (!ops.length) return;
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat && ops.some((o) => o.tool || o.id === 'defaultTool')) krToolKey(keyLabel(e.key) + ' from the series window');
      krSend(e);
      KR.popout++; krNote('key ' + keyLabel(e.key) + ' (' + ops[0].name + ') pressed in the series window, sent to the viewer');
    }, true);
  }
  function activateKeyRescue() {
    window.addEventListener('pointerdown', krPointerDown, true);
    window.addEventListener('pointermove', (e) => { lastPtr = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });
    window.addEventListener('keydown', krKeyDown, true);
  }
  const krReport = () => 'First-press keys (v3.91): ' + (cfg.keyRescue === false ? 'OFF' : 'on') + ' · keyboard taken back on image click ' + KR.focus + ', keys handed over from a control ' + KR.rescued + ', from the series window ' + KR.popout + ', switch-backs cancelled by a key ' + KR.cancelled + ', switches that gave way to a key ' + KR.gaveUp + (KR.last ? ' · last: ' + KR.last : '') + ' · keyboard now on ' + krDesc(document.activeElement) + (document.hasFocus() ? '' : ' (this window does not have the keyboard)');

  // v3.79.1: browser page translation (Chrome's "Translate this page", or a translate
  // extension) swaps OnePacs's live text for its own copies. OnePacs then can't replace
  // its overlay text, so W/L, zoom, slice and image lines pile up across the image, and
  // tool names stop reading right, so the Left + Right chord can't switch tools.
  // Mark the viewer "do not translate", and say so if a page got translated anyway.
  let xlWarned = 0;
  function pageTranslated() {
    const h = document.documentElement;
    if (h.classList.contains('translated-ltr') || h.classList.contains('translated-rtl')) return true;
    return !!document.querySelector('.imageViewerViewportOverlay font, .imageViewerViewportOverlay [_msttexthash]');
  }
  function activateNoTranslate() {
    try {
      const h = document.documentElement;
      h.setAttribute('translate', 'no'); h.classList.add('notranslate');
      if (document.body) { document.body.setAttribute('translate', 'no'); document.body.classList.add('notranslate'); }
      if (!document.querySelector('meta[name="google"][content="notranslate"]')) {
        const m = document.createElement('meta'); m.name = 'google'; m.content = 'notranslate';
        (document.head || h).appendChild(m);
      }
    } catch (e) {}
    every(3000, 'translate check', () => {
      if (!pageTranslated() || Date.now() - xlWarned < 60000) return;
      xlWarned = Date.now();
      log('page was translated by the browser: overlay text and tool names break');
      toast('This page was translated by the browser, which breaks OnePacs\u2019s overlay text and the Left + Right chord. Turn translation off (translate icon in the address bar: Show original, Never translate this site), then reload.', 12000);
    });
  }

  // v4.14.3 (the radiologist's Dec 21 video): Pan stopped working and the cursor showed a red "can't drop here"
  // circle. That is Chrome's own drag-and-drop: when a press on a pane lands on something the browser
  // can drag (a picture, a link, selected text), Chrome starts a drag, shows that sign over places that
  // take no drop, and sends the viewer no mouse moves and no release, so Pan does nothing. A browser drag
  // that starts on an image pane is now cancelled, so the press stays a normal tool drag. Drags that start
  // elsewhere (OnePacs's own series thumbnails, the script's panels) are left alone.
  let ndLogged = 0;
  function activateNoNativeDrag() {
    window.addEventListener('dragstart', (e) => {
      if (!cfg.enabled || !e.isTrusted) return;
      const t = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement);
      if (t && t.closest && t.closest('[data-pan-revert-ui]')) return;
      let onPane = isViewport(t);
      if (!onPane) {
        try {
          const x = e.clientX, y = e.clientY;
          onPane = swPanes().some((p) => { const r = outerRect(p); return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
        } catch (er) {}
      }
      if (!onPane) return;
      e.preventDefault();
      if (Date.now() - ndLogged > 10000) { ndLogged = Date.now(); log('browser drag on an image pane cancelled (' + ((t && t.tagName) || '?').toLowerCase() + '), so the tool drag goes on'); }
    }, true);
  }

  const menu = (name, fn) => { if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand(name + frameTag, fn); };
  let active = false;

  function activate() {
    if (active) return;
    active = true;
    slowMonitor('viewer'); // v3.81.0: slowdown recorder (read only)
    try { lgNetStart(); } catch (e) { log('image download watch: ' + e.message); }   // v4.14.0: counts image downloads cut off (read only)
    activateKeyRescue();   // v3.91.0: first, so no other handler can hide a press from it
    activateNoTranslate(); // v3.79.1: page translation breaks OnePacs's overlay text and tool labels
    activateNoNativeDrag(); // v4.14.3: a browser drag on a pane (red circle cursor) never takes over a tool drag
    cmpUseWatch();         // v4.19.2: before every handler that can stop a wheel or press (it only looks)
    activateWlSync();      // first, so it sees every press
    activateHalo();        // before the ring and chords, so a near-miss right click goes to the annotation
    activateRotate();      // v3.27: before chords, so a free-rotate drag never reaches OnePacs
    activateCobb();        // v3.87: Cobb angle lines, before chords for the same reason
    activatePlainFilm();   // v3.45: Auto W/L key
    for (const t of ['mousedown', 'click']) window.addEventListener(t, select2LabelGuard, true);   // v3.81.1
    activateChords();
    activateZoomInvert();
    activateWheelSeries(); // v3.69: before flip scroll, so a series step never also scrolls
    activateCad();         // v3.70.0: mammogram CAD marks on/off
    activateTomo();        // v3.71.0: tomo loading and memory (options off by default)
    activateFlip();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('keydown', onKeyDown, true);
    activateRadial();
    startLayoutWatch();
    activateSeriesWindow();
    activateSeriesKeys();
    activateCompareAnnounce();
    activatePriorImpression();   // v3.55.0: prior's impression box
    activateHistory();           // v4.9.0: clinical history chip + box
    activateAllPriors();         // v3.96.0: every Study History prior in the viewer
    activatePaneDates();
    activateSuv();         // v3.28: PET volume SUVmax (off unless ⚙ suvVolume)
    every(1000, 'pane borders', () => { paneBorderTick(); settleWatch(); });
    every(700, 'patient age', ageTick);   // v3.46
    activateWindowPlacement();
    activateMonitorFill();   // v3.90.0: double-click fills only its own monitor
    every(400, 'default tool watch', watchLeftLabel);
    every(2000, 'OnePacs keys', opTick);   // v3.87: the user's own OnePacs shortcut list
    every(2000, 'settings from other windows', () => { if (!capturingKey) cfgPull(); });   // v3.88.0
    window.addEventListener('keydown', (e) => {
      if (!e.isTrusted || capturingKey || e.repeat) return;
      const h = cfg.layoutHotkey;
      if (!h || !h.key || (e.key || '').toLowerCase() !== h.key.toLowerCase()) return;
      if (!!e.ctrlKey !== !!h.ctrlKey || !!e.altKey !== !!h.altKey || !!e.shiftKey !== !!h.shiftKey || !!e.metaKey !== !!h.metaKey) return;
      if (isTyping(e.target)) return;                // typing in a text box: leave the key alone
      e.preventDefault(); e.stopImmediatePropagation();
      toggleLayout();
    }, true);
    window.addEventListener('keydown', (e) => {
      if (!e.isTrusted || capturingKey || e.repeat || isTyping(e.target)) return;
      const g = quickLayoutFor(e); if (!g) return;
      e.preventDefault(); e.stopImmediatePropagation();
      qlSet(g);
    }, true);
    menu('Open setup panel', togglePanel);
    log('active on viewer page' + frameTag);
  }

  // Quick layouts: g=1 -> 1x2 (one row, two side by side; was 1x1 before v3.21.0), g=2 -> 2x2.
  function qlSet(g) { return g === 1 ? swSetLayout(1, 2, false) : swSetLayout(2, 2, false); }
  // v3.16: one-key 1x2 / 2x2 (F / G by default; rebind in ⚙). Returns 1, 2 or 0.
  function keyIs(e, h) {
    return !!(h && h.key && (e.key || '').toLowerCase() === h.key.toLowerCase() &&
      !!e.ctrlKey === !!h.ctrlKey && !!e.altKey === !!h.altKey && !!e.shiftKey === !!h.shiftKey && !!e.metaKey === !!h.metaKey);
  }
  function quickLayoutFor(e) { return keyIs(e, cfg.layout1Key) ? 1 : keyIs(e, cfg.layout4Key) ? 2 : 0; }
  // v3.19: every timer goes through here. It skips work while the viewer is hidden
  // (minimized / another tab), runs 3x less often in ⚙ Light mode, and records how
  // long each job takes (⚙ "Copy performance check").
  const PERF = { since: Date.now(), t: {} };
  function perfAdd(name, ms) { const r = PERF.t[name] || (PERF.t[name] = { n: 0, ms: 0, max: 0 }); r.n++; r.ms += ms; if (ms > r.max) r.max = ms; if (slowMonitor.api) slowMonitor.api.add(ms); }
  // v3.89.0 speed pass: every viewer job runs on ONE shared clock (it was one browser timer per job,
  // about 25 of them). Each job keeps its own interval; their first runs are spread out so they don't
  // all land in the same moment, and one tick runs at most about 25 ms of jobs (the rest go on the
  // next tick, 0.1 s later) so the viewer never stalls behind a pile-up. As before, nothing runs while
  // the page is hidden, and Light mode makes jobs 3x slower. NEW: when nobody has touched the mouse,
  // wheel or keyboard in this window for a minute, jobs run 4x less often; the first touch after that
  // runs them all at once. Jobs passed keepPace (report hand-offs, window memory, new-study checks)
  // and the series window's heartbeat (its clicks happen in the other window) keep their pace.
  const JOBS = [];
  const IDLE_MS = 60000, IDLE_SLOW = 4, TICK_MS = 100, TICK_BUDGET_MS = 25;
  const IDLE_EXEMPT = new Set(['pop-out heartbeat']);
  let jobClock = 0, jobSeq = 0, lastTouch = Date.now();
  const isIdle = () => Date.now() - lastTouch > IDLE_MS;
  function every(ms, name, fn, keepPace) {   // keepPace: not slowed by Light mode (v3.23.2) or while idle (v3.89.0)
    const j = { id: ++jobSeq, ms, name, fn, keepPace: !!keepPace || IDLE_EXEMPT.has(name), due: performance.now() + ms + ((jobSeq * 137) % Math.min(ms, 700)) };
    JOBS.push(j);
    if (!jobClock) jobClock = setInterval(runJobs, TICK_MS);
    return j.id;
  }
  function stopEvery(id) { const i = JOBS.findIndex((j) => j.id === id); if (i >= 0) JOBS.splice(i, 1); }
  function runJobs() {
    if (document.hidden) return;
    const now = performance.now(), idle = isIdle();
    let spent = 0;
    for (const j of JOBS.slice()) {
      if (now < j.due || !JOBS.includes(j)) continue;
      if (spent > TICK_BUDGET_MS) { j.due = now + TICK_MS; continue; }
      const slow = j.keepPace ? 1 : (cfg.lightMode ? 3 : 1) * (idle ? IDLE_SLOW : 1);
      j.due = now + j.ms * slow;
      const t0 = performance.now();
      try { j.fn(); } catch (e) {}
      const d = performance.now() - t0;
      spent += d;
      perfAdd(j.name, d);
    }
  }
  function touched() {
    const wasIdle = isIdle();
    lastTouch = Date.now();
    if (wasIdle) { const now = performance.now(); for (const j of JOBS) if (j.due > now) j.due = now; }
  }
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel']) window.addEventListener(ev, touched, { capture: true, passive: true });
  function perfReport() {
    const mins = Math.max(0.1, (Date.now() - PERF.since) / 60000);
    const L = ['v' + (scriptVersion() || '?') + ' performance, ' + mins.toFixed(1) + ' min, light mode ' + (cfg.lightMode ? 'ON' : 'off') + ', page ' + (document.hidden ? 'hidden' : 'visible') + ', ' + (isIdle() ? 'idle (jobs 4x slower)' : 'in use') + ', ' + JOBS.length + ' jobs on one clock',
      'DOM nodes: ' + document.getElementsByTagName('*').length + ', panes: ' + (() => { try { return bigPanes().length; } catch (e) { return '?'; } })() + ', pop-out: ' + (swDoc() ? 'open' : 'closed'),
      'watchers: list ' + (swObs ? 'on' : 'off') + ', right-click menu ' + (nativeWatch ? 'ON (should be off)' : 'off') + ', tool row ' + (hideObs ? 'ON' : 'off') + ', shifted overlays ' + shifted.size,
      'job: runs, avg ms, max ms, ms per minute'];
    for (const [k, r] of Object.entries(PERF.t).sort((a, b) => b[1].ms - a[1].ms)) L.push('  ' + k + ': ' + r.n + ', ' + (r.ms / r.n).toFixed(1) + ', ' + r.max.toFixed(1) + ', ' + (r.ms / mins).toFixed(0));
    // v4.4.0: how long a study picked in the pop-out took to show its series (newest last)
    try {
      const c = SWE.clicks.filter((x) => !x.had);
      L.push('pop-out picks: series listed early ' + SWE.shown + 'x, pictures from the cache ' + SWE.painted + (cfg.swEarlyTiles === false ? ' (early series OFF)' : '') + '; list watcher moved ' + SWE.moved + 'x, redraw missed ' + SWE.late + 'x, pictures asked for ' + SWE.asked + (SWE.err ? ', last picture error: ' + SWE.err : ''));
      for (const x of c.slice(-8)) L.push('  ' + Math.round((Date.now() - x.t) / 1000) + ' s ago: row reacted ' + (x.react != null ? x.react + ' ms (' + x.how + ')' : '-') + ', early series ' + (x.early != null ? x.early + ' ms' : '-') + ', OnePacs thumbnails ' + (x.list != null ? x.list + ' ms' : 'not yet'));
    } catch (e) {}
    return L.join('\n');
  }
  function copyPerfReport() {
    const t = perfReport();
    try { navigator.clipboard.writeText(t).then(() => toast('Performance check copied. Paste it to Claude.', 2500), () => prompt('Copy this:', t)); } catch (e) { prompt('Copy this:', t); }
    console.log('[Pan-revert] ' + t);
  }
  try { (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window).__panRevertPerf = () => { const t = perfReport(); console.log(t); return t; }; } catch (e) {}
  function isTyping(el) {
    el = el && el.nodeType === 1 ? el : document.activeElement;
    if (!el) return false;
    if (el.isContentEditable) return true;
    const t = el.tagName;
    if (t === 'TEXTAREA' || t === 'SELECT') return true;
    return t === 'INPUT' && !/^(button|checkbox|radio|range|color|submit|reset|image|file)$/i.test(el.type || '');
  }
  const keyName = (h) => !h || !h.key ? 'none' :
    [h.ctrlKey && 'Ctrl', h.altKey && 'Alt', h.shiftKey && 'Shift', h.metaKey && 'Win'].filter(Boolean).concat(h.key.length === 1 ? h.key.toUpperCase() : h.key).join('+');

  // "Press a key" capture for rebinding.
  // v3.86.0: only one capture can wait at a time, and closing the panel cancels it. Before, a
  // key box that was clicked and then left (panel closed, or another box clicked) kept waiting:
  // the next key pressed anywhere in the viewer was swallowed and saved as that shortcut, and
  // until then every shortcut of the script (the panel's own key too) stayed switched off.
  let capturingKey = false, captureCancel = null;
  function captureKey(onDone, onAbort) {
    if (captureCancel) captureCancel(false);
    capturingKey = true;
    const stop = () => { window.removeEventListener('keydown', h, true); capturingKey = false; captureCancel = null; };
    const h = (e) => {
      if (!e.isTrusted || typeof e.key !== 'string') return;              // only a real key press is taken
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;    // wait for the real key
      e.preventDefault(); e.stopImmediatePropagation();
      stop();
      if (e.key === 'Escape') { onDone(null); return; }
      onDone({ key: e.key.length === 1 ? e.key.toLowerCase() : e.key, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey });
    };
    // silent = the panel is gone; otherwise the box that was waiting shows its key again.
    captureCancel = (silent) => { stop(); if (!silent) { try { (onAbort || (() => onDone(null)))(); } catch (e) {} } };
    window.addEventListener('keydown', h, true);
  }

  function markViewerPage() {
    const pat = currentPagePattern();
    cfg.viewerPage = pat; save();
    toast('This page is now the OnePacs viewer:\n' + pat + '\n\nThe script stays inactive on every other page (e.g. reporting).', 6000);
    activate();
    if (panelEl) { if (captureCancel) captureCancel(true); panelEl.remove(); panelEl = null; togglePanel(); }
  }

  // --- In-page setup panel ---------------------------------------------------
  let panelEl = null;
  // ---------------------------------------------------------------------------
  // v3.23 settings panel: Ctrl+Alt+Shift+P (rebindable), or ⚙ in the right-click ring.
  //   Every customization is grouped in tabs, with one real control per setting. A
  //   change is saved at once (Tampermonkey storage, per Chrome profile) and applied
  //   to the open viewer; the few that apply later say so. Nothing here runs until
  //   the panel is opened: no timers, no observers. A user who never opens it gets
  //   exactly the defaults, which are the pre-v3.23 behavior.
  // ---------------------------------------------------------------------------
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const sameVal = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
  // Keys the radiologist's OnePacs Preferences already use (plain key, no modifiers).
  const ONEPACS_KEYS = { escape: 'Default Toolset', '+': 'Toggle Toolset', '=': 'Toggle Toolset', x: 'Flip', v: 'Flip', '.': 'Rotate', ',': 'Rotate', r: 'Rotate 90° (seen Dec 2026)', e: 'Ellipse (set Dec 2026)', i: 'Invert', b: 'Scroll', n: 'Scroll', c: 'Cine', u: 'Reference lines', l: 'Link', o: 'Overlay', pageup: 'Previous Series', pagedown: 'Next Series', home: 'First image', end: 'Last image', arrowup: 'Pan', arrowdown: 'Pan', arrowleft: 'Pan', arrowright: 'Pan' };
  const SCRIPT_KEYS = [['panelHotkey', 'this panel'], ['layoutHotkey', 'Split layout'], ['layout1Key', '1x2 layout'], ['layout4Key', '2x2 layout'], ['rotateKey', 'Free rotate'], ['autoWlKey', 'Auto W/L'], ['impressionKey', 'Prior impression'], ['cadKey', 'CAD on/off'], ['cobbKey', 'Cobb angle']];
  function keyClash(h, self) {
    if (!h || !h.key) return '';
    const k = h.key.toLowerCase();
    const out = [];
    // v3.87.0: the user's own OnePacs list (read from the viewer) when there is one, else the built-in list
    for (const x of opTaken(h)) if (!(x.tool && x.tool === self)) out.push('OnePacs ' + x.name);
    for (const [ck, nm] of SCRIPT_KEYS) if (ck !== self && keyIs(h, cfg[ck])) out.push(nm);
    if ((h.ctrlKey || h.metaKey) && !h.altKey && /^([a-z0-9]|tab|f4|pageup|pagedown)$/.test(k)) out.push('a Chrome shortcut');
    return [...new Set(out)].join(', ');
  }

  // ---------------------------------------------------------------------------
  // OnePacs's own keyboard shortcuts, per user, kept in step both ways (v3.87.0).
  //   Every user has their own list in OnePacs Preferences > Keyboard Shortcuts.
  //   The viewer holds it (OHIF.hotkeys, context "viewer": { function: 'KEY' }).
  //   READ: the script looks at that list every couple of seconds. ⚙ > Keyboard
  //   shows it, the tool keys the script presses follow it, and when the user
  //   gives a key to an OnePacs function in Preferences, the script function that
  //   had that key gives it up (the user is told).
  //   WRITE: only when the user changes an OnePacs shortcut in ⚙ > Keyboard, or
  //   picks "another key" / "no key" for a key that is set twice. The change goes
  //   through the viewer's own save (OHIF.hotkeys.store, the one the Preferences
  //   dialog's Save button uses), so Preferences shows it too. Nothing is written
  //   at any other time, and nothing but the shortcut list.
  //   If the viewer does not show the list (or cfg.opKeysSync is off), the script
  //   uses the list it was built with (ONEPACS_KEYS and the tool keys in ⚙) and
  //   only reads.
  // ---------------------------------------------------------------------------
  const OPK = { at: 0, list: null, live: false, prev: null, first: null, quiet: 0, saveErr: '', savedAt: 0, changed: 0 };
  // OnePacs function -> the name this script uses for that tool
  const OPK_TOOLS = { pan: 'Pan', zoom: 'Zoom', wwwc: 'W/L', stackScroll: 'Stack', length: 'Length', angle: 'Angle', ellipticalRoi: 'Ellipse', rectangleRoi: 'Rectangle', magnify: 'Mag', dragProbe: 'Probe', annotate: 'Arrow', crosshairs: 'Crosshairs', polygonalRoi: 'Polygon', freehandRoi: 'Freehand' };
  // Script keys added after people already had their OnePacs lists. While such a key is also an
  // OnePacs key and the user has not chosen who keeps it, OnePacs keeps it.
  const OPK_YIELD = ['cobbKey'];
  const OPK_SPECIAL = { esc: 'escape', escape: 'escape', space: ' ', spacebar: ' ', return: 'enter', enter: 'enter', del: 'delete', delete: 'delete', ins: 'insert', insert: 'insert',
    left: 'arrowleft', right: 'arrowright', up: 'arrowup', down: 'arrowdown', pageup: 'pageup', pagedown: 'pagedown', pgup: 'pageup', pgdn: 'pagedown', home: 'home', end: 'end', tab: 'tab',
    backspace: 'backspace', plus: '+', minus: '-', comma: ',', period: '.', dot: '.' };
  const OPK_CODES = { escape: 27, ' ': 32, enter: 13, tab: 9, backspace: 8, delete: 46, insert: 45, home: 36, end: 35, pageup: 33, pagedown: 34, arrowleft: 37, arrowup: 38, arrowright: 39, arrowdown: 40,
    ',': 188, '.': 190, '/': 191, ';': 186, '=': 187, '+': 107, '*': 106, '-': 189, '[': 219, ']': 221, '\\': 220, "'": 222, '`': 192 };
  // How OnePacs writes a key (the names its Preferences dialog saves), and how the settings panel shows it.
  const OPK_OUT = { escape: 'ESC', ' ': 'SPACE', enter: 'RETURN', delete: 'DEL', insert: 'INSERT', arrowleft: 'LEFT', arrowright: 'RIGHT', arrowup: 'UP', arrowdown: 'DOWN', pageup: 'PAGEUP', pagedown: 'PAGEDOWN', home: 'HOME', end: 'END', backspace: 'BACKSPACE' };
  const OPK_SHOW = { escape: 'Esc', ' ': 'Space', enter: 'Enter', delete: 'Delete', insert: 'Insert', arrowleft: 'Left arrow', arrowright: 'Right arrow', arrowup: 'Up arrow', arrowdown: 'Down arrow', pageup: 'Page Up', pagedown: 'Page Down', home: 'Home', end: 'End', backspace: 'Backspace', tab: 'Tab' };
  const OPK_SHIFTED = { '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '(': '9', ')': '0', _: '-', '{': '[', '}': ']', '|': '\\', ':': ';', '"': "'", '<': ',', '>': '.', '?': '/', '~': '`' };
  // Combinations the OnePacs Preferences dialog itself refuses (the browser owns them).
  const OPK_REFUSED = { ALT: ['SPACE', 'TAB'], CTRL: ['TAB', 'F4', 'F5', 'F11', 'W', 'R', 'T', 'O', 'P', 'A', 'D', 'F', 'G', 'H', 'J', 'L', 'Z', 'X', 'C', 'V', 'B', 'N', 'PAGEDOWN', 'PAGEUP'], 'CTRL+SHIFT': ['Q', 'W', 'R', 'T', 'P', 'A', 'H', 'V', 'B', 'N'] };
  // "CTRL+SHIFT+A", "ESC", "PAGEUP" (how the viewer writes a shortcut) -> { key, ctrlKey, altKey, shiftKey, metaKey }
  function opParseKey(s) {
    if (typeof s !== 'string') return null;
    s = s.trim().toLowerCase();
    if (!s) return null;
    const h = { key: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
    const parts = s === '+' ? ['+'] : s.replace(/\+\+$/, '+plus').split('+').map((p) => p.trim()).filter(Boolean);
    for (const p of parts) {
      if (p === 'ctrl' || p === 'control') h.ctrlKey = true;
      else if (p === 'alt' || p === 'option') h.altKey = true;
      else if (p === 'shift') h.shiftKey = true;
      else if (p === 'meta' || p === 'cmd' || p === 'command' || p === 'win') h.metaKey = true;
      else h.key = OPK_SPECIAL[p] || p;
    }
    return h.key ? h : null;
  }
  const opKeyId = (h) => (h.ctrlKey ? 'ctrl+' : '') + (h.altKey ? 'alt+' : '') + (h.shiftKey ? 'shift+' : '') + (h.metaKey ? 'meta+' : '') + String(h.key).toLowerCase();
  // A key with Shift written the way the keyboard reports it ("?") or the way OnePacs does ("SHIFT+/").
  // ("+" and "*" without Shift are the number-pad keys; with Shift they are "=" and "8".)
  function opNormKey(h) {
    let k = String(h.key).toLowerCase(), sh = !!h.shiftKey;
    if (OPK_SHIFTED[k]) { k = OPK_SHIFTED[k]; sh = true; }
    else if (sh && k === '+') k = '=';
    else if (sh && k === '*') k = '8';
    return { k, sh };
  }
  function opSame(a, b) {
    if (!a || !b || !a.key || !b.key) return false;
    if (!!a.ctrlKey !== !!b.ctrlKey || !!a.altKey !== !!b.altKey || !!a.metaKey !== !!b.metaKey) return false;
    const x = opNormKey(a), y = opNormKey(b);
    return x.k === y.k && x.sh === y.sh;
  }
  // A key from the settings panel -> how OnePacs writes it. '' = no key, null = OnePacs cannot use it.
  function opKeyStr(h) {
    if (!h || !h.key) return '';
    if (h.metaKey || (h.ctrlKey && h.altKey) || (h.altKey && h.shiftKey)) return null;
    const n = opNormKey(h);
    const base = OPK_OUT[n.k] || (/^f\d{1,2}$/.test(n.k) ? n.k.toUpperCase() : n.k.length === 1 && n.k.trim() ? n.k.toUpperCase() : null);
    if (!base) return null;
    const mod = [h.ctrlKey && 'CTRL', n.sh && 'SHIFT', h.altKey && 'ALT'].filter(Boolean).join('+');
    if ((OPK_REFUSED[mod] || []).includes(base)) return null;
    return (mod ? mod + '+' : '') + base;
  }
  const opKeyLabel = (h) => (!h || !h.key ? 'none' : [h.ctrlKey && 'Ctrl', h.altKey && 'Alt', h.shiftKey && 'Shift', h.metaKey && 'Win'].filter(Boolean).concat(OPK_SHOW[String(h.key).toLowerCase()] || (h.key.length === 1 ? h.key.toUpperCase() : h.key.replace(/^./, (c) => c.toUpperCase()))).join('+'));
  const opPretty = (id) => String(id).replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
  // The signed-in user's list as the viewer holds it right now, or null.
  function opLive() {
    if (cfg.opKeysSync === false) return null;
    try {
      const O = PAGE.OHIF, hk = O && O.hotkeys;
      if (!hk) return null;
      const ctx = (hk.contexts && hk.contexts.viewer) || (typeof hk.getCurrentContext === 'function' ? hk.getCurrentContext() : null);
      const defs = ctx && ctx.definitions;
      if (!defs || typeof defs !== 'object' || !Object.keys(defs).length) return null;
      const name = ctx.name || 'viewer';
      const cc = (O.commands && O.commands.contexts) || {};
      return { hk, ctx, name, defs, cmds: cc[name] || {} };
    } catch (e) { return null; }
  }
  const opName = (L, id) => String((L && L.cmds[id] && L.cmds[id].name) || opPretty(id)).slice(0, 40);
  const opFlat = (defs) => { const o = {}; for (const [id, v] of Object.entries(defs)) o[id] = Array.isArray(v) ? JSON.stringify(v) : String(v == null ? '' : v); return o; };
  // Every OnePacs function that has a key: [{ id, name, hk, str, tool }].
  function opKeys() {
    const now = Date.now();
    if (OPK.list && now - OPK.at < 1500) return OPK.list;
    const list = [], L = opLive();
    if (L) {
      for (const [id, v] of Object.entries(L.defs)) for (const s of Array.isArray(v) ? v : [v]) {
        const h = opParseKey(s);
        if (h) list.push({ id, name: opName(L, id), hk: h, str: s, tool: OPK_TOOLS[id] || '' });
      }
    } else {
      const plain = (key) => ({ key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false });
      for (const [k, name] of Object.entries(ONEPACS_KEYS)) list.push({ id: 'key:' + k, name, hk: plain(k) });
      for (let d = 0; d <= 9; d++) list.push({ id: 'key:' + d, name: 'W/L preset', hk: plain(String(d)) });
      for (const [t, th] of Object.entries(cfg.toolHotkeys || {})) if (th && th.key) list.push({ id: 'tool:' + t, name: t, hk: Object.assign(plain(''), th), tool: t });
    }
    OPK.live = !!L; OPK.list = list; OPK.at = now;
    return list;
  }
  // OnePacs functions that answer to this key.
  function opTaken(h) {
    if (!h || !h.key) return [];
    const seen = new Set(), out = [];
    for (const x of opKeys()) if (opSame(x.hk, h) && !seen.has(x.name)) { seen.add(x.name); out.push(x); }
    return out;
  }
  // A key of this script that is also an OnePacs key and has not been sorted out in ⚙ > Keyboard:
  // for the keys in OPK_YIELD, OnePacs keeps it. Says so the first few times the key is pressed.
  function opKeyYield(ck, what) {
    if (!OPK_YIELD.includes(ck)) return false;
    const h = cfg[ck];
    if (!h || !h.key) return false;
    if ((cfg.opTake || {})[ck] === opKeyId(h)) return false;          // the user chose: the script uses it
    const taken = opTaken(h);
    if (!taken.length) return false;
    const seen = Object.assign({}, cfg.opYieldHints || {});
    if ((seen[ck] || 0) < 3) {
      seen[ck] = (seen[ck] || 0) + 1; cfg.opYieldHints = seen; try { save(); } catch (e) {}
      toast(keyName(h) + ' is “' + taken[0].name + '” in your OnePacs shortcuts, so it does not start ' + what + ' yet.\nTo choose what ' + keyName(h) + ' does, open ⚙ settings › Keyboard (' + keyName(cfg.panelHotkey) + ').', 7000);
    }
    return true;
  }
  // Script keys that are also OnePacs keys: [{ ck, nm, h, ops, yields }].
  function opClashes() {
    const out = [];
    for (const [ck, nm] of SCRIPT_KEYS) {
      const h = cfg[ck];
      if (!h || !h.key) continue;
      const ops = opTaken(h);
      if (ops.length) out.push({ ck, nm, h, ops, yields: OPK_YIELD.includes(ck) && (cfg.opTake || {})[ck] !== opKeyId(h) });
    }
    return out;
  }
  // What to send OnePacs for a shortcut: the same press it would have got from the keyboard.
  function opStep(h) {
    const k = String(h.key), one = k.length === 1;
    const kc = OPK_CODES[k.toLowerCase()] || (one ? k.toUpperCase().charCodeAt(0) : /^f\d{1,2}$/i.test(k) ? 111 + +k.slice(1) : 0);
    const key = one ? k : k.replace(/^arrow(.)/, (m, c) => 'Arrow' + c.toUpperCase()).replace(/^page(.)/, (m, c) => 'Page' + c.toUpperCase()).replace(/^[a-z]/, (c) => c.toUpperCase());
    const o = { key, code: one && /[a-z]/i.test(k) ? 'Key' + k.toUpperCase() : one && /\d/.test(k) ? 'Digit' + k : key, keyCode: kc };
    for (const m of ['ctrlKey', 'altKey', 'shiftKey', 'metaKey']) if (h[m]) o[m] = true;
    return o;
  }
  // The tool keys this script presses (cfg.toolHotkeys, cfg.panKey) follow the user's list. A key is
  // only taken over when it changed in OnePacs since the last look, so a key the script switched off
  // itself (it turned the image) stays off.
  function opFollowTools(L) {
    L = L || opLive();
    if (!L) return false;
    const done = Object.assign({}, cfg.opFollowed || {});
    let ch = false;
    for (const [id, tool] of Object.entries(OPK_TOOLS)) {
      if (!(id in L.defs)) continue;
      const v = L.defs[id], s = Array.isArray(v) ? String(v[0] || '') : String(v == null ? '' : v);
      if (done[tool] === s) continue;
      done[tool] = s; ch = true;
      const h = opParseKey(s), step = h ? opStep(h) : null;
      cfg.toolHotkeys = Object.assign({}, cfg.toolHotkeys || {});
      if (step) cfg.toolHotkeys[tool] = step;
      else if (DEFAULTS.toolHotkeys[tool]) cfg.toolHotkeys[tool] = false;
      else delete cfg.toolHotkeys[tool];
      if (tool === 'Pan') cfg.panKey = step || { key: '' };
    }
    if (ch) cfg.opFollowed = done;
    return ch;
  }
  // The list changed in OnePacs (Preferences > Save). A function there that now has a key of this
  // script gets it: the script function gives the key up, and the user is told.
  function opChanged(prev, now, L) {
    let any = false;
    for (const id of Object.keys(now)) {
      if (!(id in prev) || now[id] === prev[id] || now[id].charAt(0) === '[') continue;
      const h = opParseKey(now[id]);
      if (!h) continue;                                                // its key was taken away: nothing to give up
      for (const [ck, nm] of SCRIPT_KEYS) {
        const sk = cfg[ck];
        if (ck === 'panelHotkey' || !sk || !sk.key || !opSame(sk, h)) continue;
        cfg.opNotes = Object.assign({}, cfg.opNotes || {}, { [ck]: keyName(sk) + ' went to OnePacs “' + opName(L, id) + '” (set in OnePacs Preferences).' });
        cfg[ck] = { key: '' };
        toast(keyName(sk) + ' is now “' + opName(L, id) + '” (set in OnePacs Preferences), so ' + nm + ' has no key.\nGive it another key in ⚙ settings › Keyboard.', 8000);
        log('key ' + keyName(sk) + ' given up by ' + nm + ' for OnePacs ' + id);
        any = true;
      }
    }
    return any;
  }
  function opRemember(now) { cfg.opSeen = { d: Object.assign({}, now) }; }
  // Every 2 s: follow the user's list.
  function opTick() {
    if (!cfg.enabled || cfg.opKeysSync === false) return;
    const L = opLive();
    if (!L || Date.now() < OPK.quiet) return;
    const now = opFlat(L.defs);
    let dirty = false;
    if (!OPK.prev) {
      // The viewer starts with OnePacs's default list and swaps in the user's own a moment later.
      // Wait until an image is up and two looks in a row agree before taking the list as the user's.
      if (!enabledEls().length || !OPK.first || !sameVal(OPK.first, now)) { OPK.first = now; return; }
      const seen = cfg.opSeen && cfg.opSeen.d;
      if (seen && !sameVal(seen, now)) dirty = opChanged(seen, now, L) || dirty;      // changed in Preferences since this viewer was last open
      OPK.prev = now;
      if (!seen || !sameVal(seen, now)) { opRemember(now); dirty = true; }
      OPK.at = 0;
    } else if (!sameVal(OPK.prev, now)) {
      // Changed while the viewer is open, and not from ⚙: the user saved OnePacs Preferences.
      opChanged(OPK.prev, now, L);
      OPK.prev = now; opRemember(now); dirty = true;
      OPK.at = 0; OPK.changed = Date.now();
      opPanelRefresh();
    }
    if (opFollowTools(L)) dirty = true;
    if (dirty) save();
  }
  // Put a new list in the open viewer, the way the viewer does it after loading one.
  function opApplyLive(L, nd) {
    const c = L.ctx;
    if (typeof c.destroy !== 'function' || typeof c.initialize !== 'function') return false;
    c.destroy(); c.definitions = nd; c.initialize();
    L.defs = nd;
    try { if (L.hk.changeObserver && typeof L.hk.changeObserver.changed === 'function') L.hk.changeObserver.changed(); } catch (e) {}
    return true;
  }
  // Change OnePacs shortcuts: { function: 'KEY' or '' }. Shows in the open viewer at once and is saved
  // with the viewer's own save. If OnePacs does not save it, the old keys are put back.
  function opWrite(changes) {
    const L = opLive();
    if (!L) return { ok: false, msg: 'OnePacs does not show its shortcut list on this page, so nothing was changed.' };
    if (typeof L.hk.store !== 'function') return { ok: false, msg: 'This viewer has no way to save a shortcut from here. Change it in OnePacs Preferences › Keyboard Shortcuts.' };
    const old = Object.assign({}, L.defs), nd = {};
    let n = 0;
    for (const id of Object.keys(old)) { nd[id] = id in changes ? changes[id] : old[id]; if (nd[id] !== old[id]) n++; }
    if (!n) return { ok: true, msg: '' };
    try { if (!opApplyLive(L, nd)) return { ok: false, msg: 'This viewer does not let the script change an OnePacs key. Change it in OnePacs Preferences › Keyboard Shortcuts.' }; }
    catch (e) { try { L.ctx.definitions = old; L.ctx.initialize(); } catch (er) {} return { ok: false, msg: 'OnePacs refused the key change (' + String(e && e.message).slice(0, 80) + ').' }; }
    const flat = opFlat(nd), seq = (OPK.seq = (OPK.seq || 0) + 1);
    OPK.prev = flat; OPK.first = flat; OPK.at = 0; OPK.quiet = Date.now() + 4000; OPK.saveErr = '';
    opRemember(flat); opFollowTools(L); save();
    const failed = (why) => {
      OPK.saveErr = String(why || 'not saved').slice(0, 100);
      const L2 = opLive();
      try { if (L2) opApplyLive(L2, old); } catch (e) {}
      const back = opFlat(old);
      OPK.prev = back; OPK.at = 0; OPK.quiet = Date.now() + 2000; opRemember(back); opFollowTools(L2); save();
      toast('OnePacs did not save the key change (' + OPK.saveErr + '), so the old keys are back.\nTry again, or change it in OnePacs Preferences › Keyboard Shortcuts.', 8000);
      opPanelRefresh();
    };
    let p;
    try { p = L.hk.store(L.name, Object.assign({}, nd)); } catch (e) { p = Promise.reject(e); }
    Promise.resolve(p).then(() => {
      OPK.savedAt = Date.now();
      log('OnePacs shortcut list saved (' + Object.keys(changes).join(', ') + ')');
      // After a save the viewer reads the list back from OnePacs. Check that the change is in it.
      setTimeout(() => {
        const L2 = opLive();
        if (!L2 || OPK.seq !== seq) return;                            // a newer change is on its way: that one checks
        const got = opFlat(L2.defs), lost = Object.keys(changes).filter((id) => id in flat && got[id] !== flat[id]);
        OPK.prev = got; OPK.at = 0; opRemember(got); opFollowTools(L2); save();
        if (lost.length) { OPK.saveErr = 'saved, but OnePacs gave back the old key for ' + lost.join(', '); toast('OnePacs did not keep the key change for ' + lost.map((id) => '“' + opName(L2, id) + '”').join(', ') + '.\nChange it in OnePacs Preferences › Keyboard Shortcuts.', 8000); }
        opPanelRefresh();
      }, 2500);
    }, (e) => failed((e && e.message) || e || 'OnePacs answered that it was not saved'));
    return { ok: true, msg: '' };
  }
  // The user set (k) or cleared (null) the key of an OnePacs function in ⚙ > Keyboard.
  function opSetKey(id, k) {
    const L = opLive();
    if (!L) return { ok: false, msg: 'OnePacs does not show its shortcut list on this page, so nothing was changed.' };
    let str = '';
    if (k && k.key) {
      str = opKeyStr(k);
      if (!str) return { ok: false, msg: 'OnePacs cannot use ' + opKeyLabel(k) + ' as a shortcut (its own Preferences refuse it too). Pick another key.' };
      const other = opKeys().find((x) => x.id !== id && opSame(x.hk, k));
      if (other) return { ok: false, msg: opKeyLabel(k) + ' is already “' + other.name + '” in OnePacs. Change or clear that one first.' };
      const sk = SCRIPT_KEYS.find(([ck]) => cfg[ck] && cfg[ck].key && opSame(cfg[ck], k));
      if (sk) return { ok: false, msg: opKeyLabel(k) + ' is already ' + sk[1] + ' in this script. Pick another key, or change that one first.' };
    }
    return opWrite({ [id]: str });
  }
  // Rows for ⚙ > Keyboard, made fresh each time the panel opens.
  function opDynItems(kind) {
    if (kind === 'opclash') {
      return opClashes().map((c) => ({ id: 'clash:' + c.ck, type: 'opclash', c,
        label: keyName(c.h) + ' is set twice: ' + c.nm.replace(/^./, (x) => x.toUpperCase()) + ' (this script) and ' + c.ops.map((o) => '“' + o.name + '”').join(', ') + ' (OnePacs)' }));
    }
    const L = kind === 'opkeys' ? opLive() : null;
    if (!L) return [];
    return Object.keys(L.defs).map((id) => {
      const name = opName(L, id), v = L.defs[id];
      if (Array.isArray(v)) return { id: 'op:' + id, label: name, type: 'info', text: () => v.join(', ') + ' (more than one key: change them in OnePacs Preferences)' };
      const get = () => { const LL = opLive(); return LL ? opParseKey(LL.defs[id]) : null; };
      return { id: 'op:' + id, label: name, type: 'key', allowNone: true, self: 'op:' + id, get, def: get, show: () => opKeyLabel(get()),
        set: (k) => { const r = opSetKey(id, k && k.key ? k : null); if (r.msg) toast(r.msg, 6000); setTimeout(opPanelRefresh, 0); },
        clash: () => { const h = get(); return h ? SCRIPT_KEYS.filter(([ck]) => cfg[ck] && cfg[ck].key && opSame(cfg[ck], h)).map(([, nm]) => nm + ' (this script)').join(', ') : ''; } };
    });
  }
  const opStatusText = () => {
    const L = opLive();
    if (cfg.opKeysSync === false) return 'Off: the script uses the list it was built with, and changes nothing in OnePacs.';
    if (!L) return 'OnePacs does not show its shortcut list on this page yet. Until it does, the script uses the list it was built with.';
    const n = Object.keys(L.defs).length, k = Object.values(L.defs).filter((v) => (Array.isArray(v) ? v.length : v)).length;
    return 'Read from your OnePacs Preferences: ' + n + ' functions, ' + k + ' with a key.' + (OPK.saveErr ? ' Last save: ' + OPK.saveErr + '.' : OPK.savedAt ? ' Last change saved into OnePacs at ' + new Date(OPK.savedAt).toLocaleTimeString() + '.' : '');
  };
  let panelScrollKeep = null;
  // Redraw the open settings panel in place (the lists above changed).
  function opPanelRefresh() {
    if (!panelEl || capturingKey) return;
    try { const b = panelEl.querySelector('.prv-body'); panelScrollKeep = b ? b.scrollTop : null; togglePanel(); togglePanel(); } catch (e) {}
  }
  function opKeysReport() {
    OPK.at = 0;
    const list = opKeys(), L = opLive();
    const R = ['OnePacs shortcuts: ' + (L ? 'read from the viewer (context "' + L.name + '", ' + Object.keys(L.defs).length + ' functions)' : 'NOT read from the viewer, built-in list used' + (cfg.opKeysSync === false ? ' (the setting is off)' : ' (OHIF.hotkeys ' + (() => { try { const h = PAGE.OHIF && PAGE.OHIF.hotkeys; return h ? 'exists, current context "' + h.currentContextName + '", contexts ' + Object.keys(h.contexts || {}).join('/') : 'missing'; } catch (e) { return 'unreadable'; } })() + ')'))];
    if (L) R.push('Save function: ' + (typeof L.hk.store === 'function' ? 'store' : 'none') + ', ' + (typeof L.hk.storeFunction === 'function' ? 'OnePacs storeFunction' : 'no storeFunction') + ', rebind ' + (typeof L.ctx.destroy === 'function' && typeof L.ctx.initialize === 'function' ? 'ok' : 'missing'));
    for (const x of list) R.push('  ' + opKeyLabel(x.hk) + ' = ' + x.name + (/^(key|tool):/.test(x.id) ? '' : ' [' + x.id + ']'));
    if (L) R.push('No key: ' + (Object.keys(L.defs).filter((id) => !L.defs[id] || (Array.isArray(L.defs[id]) && !L.defs[id].length)).join(', ') || 'none'));
    const cl = opClashes();
    R.push('Set twice: ' + (cl.length ? cl.map((c) => keyName(c.h) + ' = ' + c.nm + ' + ' + c.ops.map((o) => o.name).join('/') + (c.yields ? ' (OnePacs keeps it)' : ' (script uses it)')).join('; ') : 'none'));
    R.push('Script keys: ' + SCRIPT_KEYS.map(([ck, nm]) => nm + ' ' + keyName(cfg[ck])).join('; '));
    R.push('Tool keys followed: ' + (Object.entries(cfg.opFollowed || {}).map(([t, s]) => t + '=' + (s || 'none')).join(', ') || 'none yet'));
    if (FV.presetNote) R.push('Floating viewer, last preset key: ' + FV.presetNote);
    R.push('Last save: ' + (OPK.saveErr || (OPK.savedAt ? 'ok at ' + new Date(OPK.savedAt).toLocaleTimeString() : 'none this session')) + '. Last change seen from Preferences: ' + (OPK.changed ? new Date(OPK.changed).toLocaleTimeString() : 'none this session') + '.');
    const notes = Object.values(cfg.opNotes || {});
    if (notes.length) R.push('Given up: ' + notes.join(' '));
    R.push(krReport());
    return R.join('\n');
  }
  function copyOpKeysReport() {
    const t = opKeysReport();
    try { navigator.clipboard.writeText(t).then(() => toast('OnePacs key check copied. Paste it to Claude.', 2500), () => prompt('Copy this:', t)); } catch (e) { prompt('Copy this:', t); }
    console.log('[Pan-revert] ' + t);
  }
  try { (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window).__panRevertKeys = () => { const t = opKeysReport(); console.log(t); return t; }; } catch (e) {}


  // What the panel can change. get/set/def default to cfg[k] / DEFAULTS[k].
  //   when: 'now' (default) | text saying when it applies, shown under the label.
  const refreshPanes = () => { try { paneBorderTick(); } catch (e) {} try { paneDateTick(); } catch (e) {} try { ageTick(); } catch (e) {} };
  // v4.1.0: the layout buttons left of the pop-out map. Each of four spaces shows one of these, or stays blank.
  const QBTN_OPTS = [['1', '1\u00d72'], ['2', '2\u00d72'], ['8', '4\u00d72'], ['c', 'Split'], ['', 'Blank space']];
  const QBTN_HTML = {
    '1': '<button data-g="1" title="1 x 2 layout (two side by side)"><span class="g g1"><i></i><i></i></span><b class="lt">1\u00d72</b><kbd></kbd></button>',
    '2': '<button data-g="2" title="2 x 2 layout"><span class="g g4"><i></i><i></i><i></i><i></i></span><b class="lt">2\u00d72</b><kbd></kbd></button>',
    '8': '<button data-g="8" title="4 x 2 layout: 4 across, 2 rows (a 2 x 2 on each of two monitors)"><span class="g g8"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><b class="lt">4\u00d72</b><kbd></kbd></button>',
    'c': '<button data-g="c" title="Split: custom layout, left column stacked, right half split into two tall columns"><span class="g gc"><i></i><i></i><i></i><i></i></span><b class="lt">Split</b><kbd></kbd></button>',
  };
  function swQlayHtml() {
    return [1, 2, 3, 4].map((i) => { const v = cfg['swQBtn' + i]; return QBTN_HTML[v == null ? DEFAULTS['swQBtn' + i] : v] || '<span class="qblank" aria-hidden="true"></span>'; }).join('');
  }
  function swQlayBuild() {
    try { const doc = swDoc(); const q = doc && doc.getElementById('qlay'); if (!q) return; q.innerHTML = swQlayHtml(); swQlayMark(); swMapRender(true); } catch (e) {}
  }
  const swRefresh = () => { try { if (swDoc()) { swRender(); swMapRender(true); } } catch (e) {} };
  const swAside = () => { try { const d = swDoc(), m = d && d.querySelector('main'); if (m) m.style.setProperty('--asideW', (cfg.swAsideW || 260) + 'px'); if (d) swColorVars(d); } catch (e) {} };
  const recolor = () => { refreshPanes(); try { const d = swDoc(); if (d) { swColorVars(d); swRender(); swMapRender(true); } } catch (e) {} };
  const relayout = () => { try { if (cfg.customLayout) { removeLayout(); layoutTick(); } } catch (e) {} };
  const SCREENS = [['primary', 'Main monitor'], ['leftmost', 'Left-most'], ['rightmost', 'Right-most'], ['1', 'Monitor 1 (from left)'], ['2', 'Monitor 2'], ['3', 'Monitor 3']];
  const chordItem = (name, label) => ({
    label, type: 'select', help: 'Hold both buttons on an image and drag.',
    opts: () => [['', 'Off']].concat(cfg.rightTools.map((t) => [t, t])),
    get: () => (cfg.chords || {})[name] || '', def: () => DEFAULTS.chords[name] || '',
    set: (v) => { cfg.chords = Object.assign({}, cfg.chords, { [name]: v }); },
  });
  const toolKeyItem = (tool) => ({
    label: tool, type: 'key', allowNone: true, self: tool, help: '',
    get: () => (cfg.toolHotkeys || {})[tool] || null, def: () => DEFAULTS.toolHotkeys[tool] || null,
    set: (k) => { cfg.toolHotkeys = Object.assign({}, cfg.toolHotkeys || {}); if (!k) { if (DEFAULTS.toolHotkeys[tool]) cfg.toolHotkeys[tool] = false; else delete cfg.toolHotkeys[tool]; } else cfg.toolHotkeys[tool] = Object.assign({}, k, { code: k.key.length === 1 ? 'Key' + k.key.toUpperCase() : k.key }); },
  });
  // Align views group orders (used by the settings below and the series window).
  const SW_GROUP_ORDERS = {
    aslc: ['AX', 'SAG', 'LUNG', 'COR', 'MISC', 'SCOUT', 'DOC'],
    asc: ['AX', 'SAG', 'COR', 'LUNG', 'MISC', 'SCOUT', 'DOC'],
    acs: ['AX', 'COR', 'SAG', 'LUNG', 'MISC', 'SCOUT', 'DOC'],
    sasc: ['SCOUT', 'AX', 'SAG', 'COR', 'LUNG', 'MISC', 'DOC'],
    sacs: ['SCOUT', 'AX', 'COR', 'SAG', 'LUNG', 'MISC', 'DOC'],
  };
  const swGroups = () => SW_GROUP_ORDERS[cfg.swGroupOrder] || SW_GROUP_ORDERS.aslc;
  const SW_GROUP_NAMES = { SCOUT: 'scouts', AX: 'axial', COR: 'coronal', SAG: 'sagittal', LUNG: 'lung windows', MISC: 'MIPs and other', DOC: 'paperwork' };
  // v3.44: layouts a study can open in (⚙ > Layout > When a study opens).
  const OPEN_LAYOUTS = { off: null, '1x1': [1, 1, false], '1x2': [1, 2, false], '2x1': [2, 1, false], '2x2': [2, 2, false], split: [2, 2, true], '2x3': [2, 3, false], '3x3': [3, 3, false] };
  const OPEN_LAYOUT_OPTS = [['2x2', '2 × 2'], ['1x2', '1 × 2 (two side by side)'], ['1x1', '1 × 1'], ['2x1', '2 × 1 (one above the other)'], ['split', 'Split (stacked left, two tall right)'], ['2x3', '2 × 3'], ['3x3', '3 × 3'], ['off', 'Leave OnePacs’s layout']];
  // v3.92: hanging protocol rules (⚙ > Hanging protocols). A rule says which studies it
  // fits (modalities and/or body-part / description words), the layout, and what goes in
  // each pane. The first rule that fits wins; the last one ("Everything else") fits every
  // study. Rules live in cfg.hpRules (each radiologist's own, shared with Export/Import).
  // Until a rule is edited, the list is built from the v3.44 settings (openLayoutCtMr /
  // openLayoutOther), so nobody's layout changes on update.
  const HP_PICKS = [['auto', 'Next series in order'], ['AX', 'Axial'], ['SAG', 'Sagittal'], ['COR', 'Coronal'], ['LUNG', 'Lung windows'], ['MISC', 'MIPs and other'], ['SCOUT', 'Scout'], ['name', 'Series name has\u2026'], ['empty', 'Leave empty']];
  const HP_MODS = ['CT', 'MR', 'PT', 'NM', 'CR', 'DX', 'MG', 'US', 'XA', 'RF'];
  function hpLay(key) {
    if (key === 'split') return { rows: 2, cols: 2, split: true };
    const m = /^([1-4])x([1-4])$/.exec(String(key || ''));
    return m ? { rows: +m[1], cols: +m[2], split: false } : null;
  }
  const hpWords = (txt) => String(txt || '').split(/[,;]+/).map((w) => w.trim().toLowerCase()).filter(Boolean);
  function hpNormRule(r, fb) {
    r = r && typeof r === 'object' ? r : {};
    const lay = r.lay === 'off' || hpLay(r.lay) ? r.lay : '2x2';
    const panes = (Array.isArray(r.panes) ? r.panes : []).slice(0, 16).map((x) => {
      x = String(x || '');
      return /^name:/.test(x) ? x.slice(0, 120) : HP_PICKS.some(([k]) => k === x && k !== 'name') ? x : 'auto';
    });
    return {
      name: String(r.name || (fb ? 'Everything else' : 'New rule')).slice(0, 60),
      mods: fb ? [] : [...new Set((Array.isArray(r.mods) ? r.mods : []).map((m) => String(m).toUpperCase()).filter((m) => /^[A-Z]{2,3}$/.test(m)))].slice(0, 12),
      words: fb ? '' : String(r.words || '').slice(0, 200),
      lay, panes, fill: r.fill !== false, fb: !!fb,
    };
  }
  function hpRules() {
    let list = Array.isArray(cfg.hpRules) ? cfg.hpRules.filter((r) => r && typeof r === 'object') : null;
    if (!list || !list.length) {
      const lay = (k, d) => (k === 'off' || hpLay(k) ? k : d);
      list = [{ name: 'CT, MR, PET and NM', mods: ['CT', 'MR', 'PT', 'NM'], lay: lay(cfg.openLayoutCtMr, '2x2') }, { name: 'Everything else', lay: lay(cfg.openLayoutOther, '1x2') }];
    }
    return list.map((r, i) => hpNormRule(r, i === list.length - 1));
  }
  // The first rule that fits: a modality of the study (any, if none picked) and a word of the
  // study's description or body part (any, if none typed).
  function hpMatch(mods, text, rules) {
    rules = rules || hpRules();
    text = String(text || '').toLowerCase();
    const fits = (r) => {
      if (r.fb) return true;
      const ws = hpWords(r.words);
      return (!r.mods.length || r.mods.some((m) => mods.has(m))) && (!ws.length || ws.some((w) => text.includes(w)));
    };
    return rules.find(fits) || rules[rules.length - 1];
  }
  // Which series goes in each of n panes. Picked groups and names first, each taking the
  // first unused series that fits (in the series window's order); then "Next series in
  // order" panes, and picks that found nothing when rule.fill is on, take the next unused one.
  // Returns per pane: a series, null (leave empty), or undefined (nothing left for it).
  function hpAssign(rule, list, n, groupOf, descOf) {
    const used = new Set(), out = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = rule.panes[i] || 'auto';
      if (p === 'auto') continue;
      if (p === 'empty') { out[i] = null; continue; }
      let ds;
      if (/^name:/.test(p)) { const ws = hpWords(p.slice(5)); ds = ws.length ? list.find((d) => !used.has(d) && ws.some((w) => String(descOf(d) || '').toLowerCase().includes(w))) : undefined; }
      else ds = list.find((d) => !used.has(d) && groupOf(d) === p);
      if (ds) { out[i] = ds; used.add(ds); } else if (!rule.fill) out[i] = null;
    }
    for (let i = 0; i < n; i++) if (out[i] === undefined) { const ds = list.find((d) => !used.has(d)); if (ds) { out[i] = ds; used.add(ds); } }
    return out;
  }
  // v3.92: "Set CT default" in the pop-out's Layout picker. The study's main modality.
  function hpMainMod(mods) {
    const all = [...(mods || [])].map((m) => String(m).toUpperCase());
    for (const m of HP_MODS) if (all.includes(m)) return m;
    return all.find((m) => /^[A-Z]{2,3}$/.test(m) && !/^(SR|OT|KO|PR|DOC|SEG|REG|RTSTRUCT)$/.test(m)) || '';
  }
  // A one-modality rule (no words) gets the layout; with none, one is made, placed just above
  // the first rule without words that fits this modality (so "CT chest"-style rules above
  // keep winning), and starts with that rule's pane picks.
  function hpSetDefault(mod, lay) {
    if (!mod || !(lay === 'split' || hpLay(lay))) return '';
    const rules = hpRules();
    const own = rules.find((x) => !x.fb && x.mods.length === 1 && x.mods[0] === mod && !hpWords(x.words).length);
    if (own) own.lay = lay;
    else {
      let at = rules.findIndex((x) => x.fb || (!hpWords(x.words).length && (!x.mods.length || x.mods.includes(mod))));
      if (at < 0) at = rules.length - 1;
      const from = rules[at];
      rules.splice(at, 0, hpNormRule({ name: mod, mods: [mod], lay, panes: from.panes.slice(), fill: from.fill }, false));
    }
    cfg.hpRules = rules.map(({ fb, ...r }) => r);
    save();
    opPanelRefresh();
    return mod + ' opens in ' + (lay === 'split' ? 'Split' : hpLay(lay).rows + ' \u00d7 ' + hpLay(lay).cols);
  }
  const SETTINGS = [
    { id: 'layout', name: 'Layout', items: [
      { h: 'When a study opens' },
      { k: 'openCurrentOnly', label: 'Show only the current study (no priors) when a study opens', type: 'bool', when: 'next study', help: 'Every pane gets one of the current study\u2019s series, in the series window\u2019s order. Paperwork is skipped. Stops as soon as you click or type.' },
      { k: 'hpRules', label: 'Hanging protocols', type: 'hprules', when: 'next study', help: 'The first rule that fits the study wins. The last rule fits every study.' },
      { k: 'openExtraPanes', label: 'More panes than the current study has series', type: 'select', opts: [['empty', 'Empty'], ['keep', 'Keep OnePacs\u2019s prior'], ['repeat', 'Repeat current series']], when: 'next study' },
      { label: 'Last study opened', type: 'info', text: () => openWhy, action: ['Apply now', () => { openSince = Date.now(); openApply('by hand').then((r) => toast(r, 4000)); }] },
      { h: 'Split layout' },
      { k: 'customLayout', label: 'Split layout (left column stacked, right half as two tall columns)', type: 'bool', help: 'Applies whenever the viewer shows a 2x2. Key: Keyboard page.',
        set: (v) => { if (!!cfg.customLayout !== v) toggleLayout(); } },
      { k: 'splitLeftPct', label: 'Split: left column width', type: 'num', min: 30, max: 70, step: 5, unit: '%', help: 'The right part is split into two equal columns.', apply: relayout },
      { h: 'Windows and monitors' },
      { k: 'monitorMax', label: 'Double-click fills only its own monitor', type: 'bool', help: 'When the viewer is stretched over two or more monitors, a double-click on a pane fills just the monitor it is on; the other monitor keeps its panes. Double-click again to put it back.' },
      { k: 'winPlace', label: 'Open windows on set monitors', type: 'bool', help: 'Viewer fills its monitor; the series window takes half of another. Needs Chrome’s Window management permission.', when: 'next window open' },
      { k: 'reportRemember', label: 'Reporting window opens where I last left it', type: 'bool', help: 'The reporting/dictation window goes back to the size and place you last left it. Applies the next time it opens.', when: 'next window open' },
      { k: 'viewerSize', label: 'Viewer window size', type: 'select', opts: [['remember', 'Remember where I leave it (can span monitors)'], ['monitor', 'Fill the viewer monitor'], ['span', 'Stretch across all monitors'], ['leave', 'Don\u2019t move or resize it']], help: 'Remember: the viewer reopens at the size and place you last left it, even stretched over several screens. Until you move it, it fills the viewer monitor.', when: 'next window open' },
      { k: 'viewerScreen', label: 'Viewer monitor', type: 'select', opts: SCREENS, when: 'next window open' },
      { k: 'swScreen', label: 'Series window monitor', type: 'select', opts: SCREENS, when: 'next window open' },
      { k: 'swHalf', label: 'Series window size', type: 'select', opts: [['r', 'Right half'], ['l', 'Left half'], ['full', 'Full screen']], when: 'next window open' },
      { label: 'Put the windows on their monitors now', type: 'action', run: async () => { const r = await placeWindows(true, 'settings'); toast('Windows: ' + r, 4000); } },
      { label: 'Forget the remembered viewer size', type: 'action', run: () => { viewerGeomForget(); toast('Viewer size forgotten. It fills the viewer monitor until you move it.', 3500); } },
    ] },
    { id: 'mouse', name: 'Mouse & tools', items: [
      { h: 'Length → default tool' },
      { k: 'lengthToPan', label: 'After a Length measurement, go back to the default tool', type: 'bool' },
      { k: 'allToolsReturn', label: 'Every measuring tool and Free rotate go back to the default tool when let go', type: 'bool', help: 'Length, Ellipse, ROI, Rectangle, Angle, Probe, Arrow, Freehand, Polygon and Cobb after one measurement; Free rotate after one turn. While on, the list below is not used: all of them go back.' },
      { k: 'returnAfterTools', label: 'These tools also go back after one measurement (like Length, however they were picked: key, toolbar or ring)', type: 'tools', all: RETURN_AFTER_ALL, min: 0 },
      { k: 'returnTool', label: 'Default tool for the left button', type: 'select', opts: [['auto', 'Automatic: whatever tool was on before Length'], ['Pan', 'Pan'], ['Stack', 'Stack'], ['W/L', 'W/L'], ['Zoom', 'Zoom'], ['Mag', 'Mag']], help: 'Automatic: the left button goes back to the tool it had right before Length (any tool). When the viewer opens, that is your OnePacs Preferences default.' },
      { k: 'delayMs', label: 'Wait before switching back', type: 'num', min: 0, max: 1000, step: 25, unit: 'ms' },
      { k: 'completion', label: 'A measurement ends with', type: 'select', opts: [['auto', 'A drag or two clicks'], ['drag', 'A drag only'], ['clicks', 'Two clicks only']] },
      { k: 'showToast', label: 'Small messages ("Left click: Stack", tool changes)', type: 'bool' },
      { h: 'Right-click tool ring' },
      { k: 'radialMenu', label: 'Right-click tool ring', type: 'bool', help: 'A right click without dragging. Right-drag stays with OnePacs.' },
      { k: 'radialModifier', label: 'Ring needs a key held', type: 'select', opts: [['', 'No (plain right click)'], ['ctrl', 'Ctrl'], ['shift', 'Shift'], ['alt', 'Alt']] },
      { k: 'radialIcons', label: 'Use the viewer’s own tool icons', type: 'bool' },
      { k: 'radialTools', label: 'Tools on the ring (they set the left button)', type: 'tools', all: RING_TOOLS_ALL },
      { k: 'radialMore', label: 'Tools in the ring’s More ▾ list', type: 'tools', all: RING_TOOLS_ALL, min: 0 },
      { k: 'ringOneShot', label: 'Ring measuring tools: one measurement, then back to the default tool', type: 'bool', help: 'Angle, Ellipse, ROI, Rectangle, Probe picked from the ring. Length and the tools ticked under "go back" do this however they are picked. Needs "go back to the default tool" on.' },
      { k: 'radialMaxMovePx', label: 'Movement that still counts as a click', type: 'num', min: 1, max: 15, step: 1, unit: 'px' },
      { k: 'radialMaxClickMs', label: 'Longest press that counts as a click', type: 'num', min: 150, max: 1000, step: 50, unit: 'ms' },
      { k: 'ringNativeMenuWaitMs', label: 'Wait for OnePacs’s own annotation menu', type: 'num', min: 0, max: 500, step: 25, unit: 'ms', help: 'The ring stays closed if "Delete Length" opens.' },
      { k: 'annotationHaloPx', label: 'Easier right-click on annotations', type: 'num', min: 0, max: 40, step: 2, unit: 'px', help: 'A right click this close to a measurement goes to it. 0 = off.' },
      { h: 'W/L presets (circle under the ring)' },
      { k: 'wlPresetsOn', label: 'W/L preset circle', type: 'bool', help: 'Sets the pane you right-clicked. Linked panes follow while Link is on.' },
      { k: 'wlPresetModalities', label: 'Show presets on', type: 'select', opts: [['CT', 'CT only'], ['CT,MR', 'CT and MR'], ['*', 'Any grayscale image']] },
      { k: 'wlPresets', label: 'Presets: name, width, level', type: 'presets' },
      { h: 'Free rotate' },
      { k: 'freeRotate', label: 'Free rotate tool (Rotate in the ring, key on the Keyboard page)', type: 'bool', help: 'Left drag on an image turns it to any angle. Esc or any other tool stops it.', set: (v) => { cfg.freeRotate = v; if (!v) setRotateMode(false); } },
      { k: 'rotateSnapDeg', label: 'Shift while rotating: steps of', type: 'select', opts: [[5, '5°'], [10, '10°'], [15, '15°'], [30, '30°'], [45, '45°'], [90, '90°']] },
      { k: 'rotateMagnet', label: 'Stick to 0° / 90° / 180° / 270°', type: 'bool', help: 'Within 3° of a right angle it lands exactly on it.' },
      { k: 'rotateDblReset', label: 'Double-click an image while rotating = back to 0°', type: 'bool' },
      { label: 'Straighten every pane (0°)', type: 'action', run: () => { const n = rotateAll(0); toast(n ? n + ' pane' + (n > 1 ? 's' : '') + ' back to 0°' : 'No images found', 1800); } },
      { h: 'Cobb angle' },
      { k: 'cobbTool', label: 'Cobb angle tool (Cobb in the ring, key on the Keyboard page)', type: 'bool', help: 'Draw a line along each endplate: the angle between the lines shows beside them. A display aid you check yourself: the lines are not saved to the study.', set: (v) => { cfg.cobbTool = v; if (!v) { setCobbMode(false); cobbClearAll(); } } },
      { k: 'cobbAfter', label: 'After the second line', type: 'select', opts: [['chain', 'Stay on: each further line is measured against the one before'], ['default', 'Back to the usual tool']] },
      { k: 'cobbLook', label: 'How a Cobb measurement is drawn', type: 'select', opts: [['perp', 'Classic: perpendiculars that cross at the angle'], ['link', 'A dashed link between the lines'], ['none', 'The two lines only']], apply: () => { try { cobbRedrawAll(); } catch (e) {} } },
      { label: 'Remove every Cobb line', type: 'action', run: () => { const n = cobbClearAll(); toast(n ? n + ' Cobb measurement' + (n === 1 ? '' : 's') + ' removed.' : 'There are no Cobb lines.', 1800); } },
      { h: 'Mouse chords' },
      chordItem('middle+right', 'Wheel + right drag'),
      chordItem('left+right', 'Left + right drag'),
      { k: 'chordLeftHoldMs', label: 'Left + right with a drawing tool: hold the left press', type: 'num', min: 0, max: 150, step: 10, unit: 'ms', help: '0 = only right-then-left starts the chord.' },
      { k: 'invertZoom', label: 'Zoom drag direction', type: 'select', opts: [[false, 'Normal (OnePacs)'], [true, 'Reversed']] },
      { label: 'Flip scroll', type: 'info', text: () => { const n = Object.keys(cfg.flipSeries || {}).length; return n ? n + ' study plane' + (n > 1 ? 's' : '') + ' scroll reversed (set from ⇅ in the ring)' : 'None (set from ⇅ Flip scroll in the ring)'; },
        action: ['Clear all', () => { cfg.flipSeries = {}; save(); try { flipBadges(); } catch (e) {} }] },
      { h: 'OnePacs tool row' },
      { k: 'hideToolRow', label: 'Keep the tool row hidden while switching tools', type: 'bool' },
      { k: 'closeDropdown', label: 'Close the tool row after switching', type: 'bool' },
    ] },
    { id: 'keys', name: 'Shortcuts', items: [
      { h: 'This script’s keys (they no longer reach OnePacs in the viewer)' },
      { k: 'panelHotkey', label: 'Open / close this panel', type: 'key', self: 'panelHotkey' },
      { k: 'layoutHotkey', label: 'Split layout on / off', type: 'key', allowNone: true, self: 'layoutHotkey' },
      { k: 'layout1Key', label: '1x2 layout', type: 'key', allowNone: true, self: 'layout1Key' },
      { k: 'layout4Key', label: '2x2 layout', type: 'key', allowNone: true, self: 'layout4Key' },
      { k: 'keepPanesOnGrow', label: 'Keep my panes when the layout grows (1×2 → 2×2)', type: 'bool', help: 'Panes 1 and 2 keep their series, slice, zoom and W/L; only the new panes get OnePacs\u2019s choice.' },
      { k: 'rotateKey', label: 'Free rotate on / off', type: 'key', allowNone: true, self: 'rotateKey' },
      { k: 'cobbKey', label: 'Cobb angle tool on / off', type: 'key', allowNone: true, self: 'cobbKey' },
      { k: 'autoWlKey', label: 'Auto W/L (pane under the mouse)', type: 'key', allowNone: true, self: 'autoWlKey' },
      { k: 'impressionKey', label: 'Prior’s impression (pane under the mouse)', type: 'key', allowNone: true, self: 'impressionKey' },
      { k: 'cadKey', label: 'Mammogram CAD marks on / off', type: 'key', allowNone: true, self: 'cadKey' },
      { h: 'Page Up / Page Down' },
      { k: 'priorSeriesKeys', label: 'Page Up/Down steps through a prior’s series', type: 'bool' },
      { k: 'currentSeriesKeys', label: 'Page Up/Down on the current study follows the series window order', type: 'bool', help: 'The same order as the series window (Align views or your drags), so paperwork comes last. Off: OnePacs\u2019s own order.' },
      { k: 'priorsFollow', label: 'Priors follow Page Up/Down on the current study', type: 'select', opts: [['link', 'Only while Link is on'], ['always', 'Always'], ['off', 'Off']] },
      { k: 'seriesArrows', label: 'Up and down series arrows on every pane', type: 'bool', apply: () => { try { navTick(); } catch (e) {} }, help: 'Outline arrows inside the right edge. Up = previous series, down = next series, the same steps as Page Up / Page Down.' },
      { k: 'wheelSeries', label: 'Mouse wheel steps series on one-image series (plain films)', type: 'bool', help: 'Wheel down = Page Down (next series), wheel up = Page Up, on a pane whose series has only one image. Stacks keep scrolling slices.' },
      { k: 'wheelSeriesMod', label: 'Hold this key + wheel to step series on any pane (CT/MR too)', type: 'select', opts: [['shift', 'Shift'], ['alt', 'Alt'], ['off', 'Off']] },
      { h: 'Your OnePacs shortcuts' },
      { k: 'opKeysSync', label: 'Keep keys in step with OnePacs Preferences', type: 'bool', help: 'The script reads your own shortcut list from OnePacs. A key you change for an OnePacs function on this page is saved into OnePacs Preferences, and a key you change there shows here.', apply: () => { OPK.at = 0; OPK.prev = null; OPK.first = null; delete cfg.opFollowed; save(); setTimeout(opPanelRefresh, 0); } },
      { k: 'keyRescue', label: 'OnePacs shortcuts work on the first press', type: 'bool', help: 'A click on an image takes the keyboard back from a checkbox, dropdown or slider (OnePacs ignores its shortcuts while one of those has the keyboard). OnePacs letter keys pressed in the series window go to the viewer. A tool key pressed just after a measurement is not undone by the switch back to your default tool. Text boxes are never touched.' },
      { label: 'OnePacs shortcut list', type: 'info', text: () => opStatusText(), action: ['Copy the key check', () => copyOpKeysReport()] },
      { h: 'OnePacs tool shortcuts: must match OnePacs Preferences (the script sends them)' },
      { label: 'Keys switched off because they turned or flipped the image', type: 'info', text: () => { const l = cfg.keyGuardLog || []; return l.length ? l.map((x) => x.key + ' (sent for ' + x.tool + ', ' + x.at + ')').join('; ') : 'None'; },
        action: ['Clear list', () => { cfg.keyGuardLog = []; save(); }] },
      ...['Pan', 'Stack', 'Zoom', 'Mag', 'W/L', 'Length', 'Angle', 'Ellipse', 'Rectangle', 'Probe', 'Arrow'].map(toolKeyItem),
    ] },
    { id: 'display', name: 'Image display', items: [
      { h: 'Window / level' },
      { k: 'wlSync', label: 'Copy W/L to other panes while Link is on', type: 'bool', help: 'Same modality only.' },
      { k: 'wlSyncScope', label: 'Copy W/L to', type: 'select', opts: [['all', 'All panes, same modality'], ['priors', 'Only priors (other studies)']] },
      { k: 'wlSyncToast', label: 'Message after each W/L copy', type: 'bool' },
      { h: 'Plain films: Auto W/L (display only)' },
      { k: 'plainFilmModalities', label: 'Plain films are', type: 'select', opts: [['XRAY', 'Every X-ray (anything but CT, MR, PET, NM, US; incl. color/scanned)'], ['CR,DX', 'CR and DX'], ['CR,DX,MG', 'CR, DX and MG'], ['CR,DX,RF,XA', 'CR, DX, RF and XA'], ['*', 'Any grayscale image']] },
      { k: 'plainFilmRing', label: 'Ring on a plain film: Auto / Original circle', type: 'bool' },
      { k: 'autoWlRemember', label: 'Remember Auto W/L for each image while scrolling', type: 'bool', help: 'Auto on one image covers its whole series: each image gets its own Auto as it shows, and keeps it (and any tweak) when you scroll back. Original undoes it for the series. This viewer window only.' },
      { k: 'autoWlOnOpen', label: 'Auto W/L every plain film when it opens', type: 'bool', help: 'Otherwise only when you ask (ring or key).', apply: () => { try { pfHook(); } catch (e) {} } },
      { k: 'autoWlLowPct', label: 'Auto W/L: pixels left black', type: 'num', min: 0, max: 5, step: 0.5, unit: '%' },
      { k: 'autoWlHighPct', label: 'Auto W/L: pixels left white', type: 'num', min: 0, max: 5, step: 0.5, unit: '%' },
      { h: 'Mammograms: CAD marks (read from the study’s CAD SR)' },
      { k: 'cadOnOpen', label: 'CAD marks on when a mammogram opens', type: 'bool', help: 'Off by default: read the images first, then turn CAD on (key, toolbar chip or ring).' },
      { k: 'cadChip', label: '“◎ CAD” chip in the toolbar row', type: 'bool', apply: () => { try { cadChipRender(); } catch (e) {} }, help: 'Shows while a mammogram is on screen. Click: CAD on / off. Hover: the findings and their certainty.' },
      { k: 'cadRing', label: '“◎ CAD” chip at the bottom of the ring on a mammogram', type: 'bool' },
      { k: 'cadTomoNear', label: 'Tomo: dashed outline on nearby slices', type: 'num', min: 0, max: 10, step: 1, unit: 'slices', apply: () => { try { cadRedraw(); } catch (e) {} }, help: 'Solid on the slice the CAD marked, dashed this many slices either side. 0 = marked slice only.' },
      { k: 'cadMatchView', label: 'When the CAD marked an image the viewer doesn’t have, show its marks on the same side and view', type: 'bool', apply: () => { try { cadRedraw(); } catch (e) {} }, help: 'CAD often runs on the “For Processing” copy of each view. Its marks go on the shown image of the same laterality and view (e.g. R CC), scaled by pixel spacing.' },
      { k: 'cadModalities', label: 'CAD works on', type: 'select', opts: [['MG', 'MG (mammograms and tomo)'], ['MG,OT,SC', 'MG, plus tomo saved as OT/SC']], apply: () => { try { cadChipRender(); cadRedraw(); } catch (e) {} } },
      { label: 'Copy the CAD check (mammograms)', type: 'action', run: () => { const t = cadCheck(); copyText(t, t + '\n(copied)', 8000, t + NOT_COPIED); } },
      { h: 'Mammograms: tomo loading and memory (v3.71.0)' },
      { k: 'tomoNearOnly', label: 'Tomo: load only the slices near the one on screen', type: 'bool', apply: () => { try { tomoTick(); } catch (e) {} }, help: 'OnePacs loads every slice of every tomo pane at once. With this on, only the slices either side of the shown one load ahead; the window follows as you scroll, and slices further away load when you reach them. Other images go back to OnePacs’s own loading when no tomo is on screen.' },
      { k: 'tomoNearSlices', label: 'Tomo: slices to load ahead, each side', type: 'num', min: 2, max: 60, step: 1, unit: 'slices', apply: () => { try { tomoTick(); } catch (e) {} } },
      { k: 'tomoAhead', label: 'Tomo: extra slices to load ahead in the scroll direction', type: 'num', min: 0, max: 60, step: 2, unit: 'slices', help: 'Fewer “Decompressing…” waits while stacking. Loads one at a time and waits while the slice you’re on is still loading. Each slice is about 19 MB in memory, so 20 ahead is about 370 MB per pane. 0 = off.' },
      { k: 'tomoFreeHidden', label: 'Free the memory of a tomo series 15 s after it leaves the screen', type: 'bool', help: 'Its slices load again if you show it again.' },
      { k: 'tomoCacheMB', label: 'Image memory limit (0 = OnePacs’s own)', type: 'num', min: 0, max: 4096, step: 128, unit: 'MB', apply: () => { try { tomoApplyCache(); } catch (e) {} }, help: 'How much decoded image data the viewer keeps. Images share the browser tab’s memory (about 4 GB), so the script never sets more than about 1.8 GB. Suggested: 1536 MB.' },
      { label: 'Copy the tomo memory check', type: 'action', run: () => { const t = tomoCheck(); copyText(t, t + '\n(copied)', 8000, t + NOT_COPIED); } },
      { label: 'Free images and measure (10 s test)', type: 'action', run: async () => { toast('Freeing images not on screen and measuring for 10 s…', 3000); const t = await tomoFreeTest(); copyText(t, t + '\n(copied)', 10000, t + NOT_COPIED); } },
      { h: 'Pane frames (never drawn over the image: the image area shrinks to fit)' },
      { k: 'paneBorders', label: 'Colored frame: current vs prior', type: 'bool', apply: refreshPanes },
      { k: 'smoothSwitch', label: 'Smooth series changes', type: 'bool', apply: () => { try { settleWatch(); } catch (e) {} }, help: 'The frame, age and date are ready when a new series appears, so the image doesn\u2019t resize a moment later. Off: they follow within about a second.' },
      { k: 'paneFramePx', label: 'Frame width', type: 'num', min: 1, max: 6, step: 1, unit: 'px', apply: refreshPanes, help: 'Colors: Colors page.' },
      { k: 'paneFrameFade', label: 'Frame fade to black', type: 'num', min: 0, max: 20, step: 1, unit: 'px', apply: refreshPanes, help: 'The frame color fades out over this many pixels before the image starts. The image shrinks to make room, so nothing is drawn over it. 0 = a plain line.' },
      { k: 'paneFrameRadius', label: 'Frame corner rounding', type: 'num', min: 0, max: 12, step: 1, unit: 'px', apply: refreshPanes, help: 'Only the outside of the frame is rounded. The image corners stay square and are never cut off.' },
      { h: 'Patient age' },
      { k: 'ageHighlight', label: 'Patient age in bold red, a little larger', type: 'bool', apply: refreshPanes, help: 'Restyles OnePacs\u2019s own overlay text (top-left). Nothing new is drawn.' },
      { k: 'ageFontPx', label: 'Text size of the age', type: 'num', min: 10, max: 28, step: 1, unit: 'px', apply: refreshPanes },
      { h: 'Study date' },
      { k: 'cueFontPx', label: 'Text size of the pane date', type: 'num', min: 10, max: 24, step: 1, unit: 'px', apply: refreshPanes },
      { k: 'dateStyle', label: 'Study dates (panes and pop-out cards)', type: 'select', opts: [['text', 'Bold orange text'], ['pill', 'Orange pill']], apply: () => { recolor(); }, help: 'Earlier-year priors keep the blue year either way. The pop-out study list has its own setting (Series window page).' },
      { k: 'paneDatePill', label: 'Orange pill on each pane’s study date', type: 'bool', apply: refreshPanes, help: 'Colors the viewer\u2019s own date and time line. An earlier-year prior shows its year in blue.' },
      { k: 'paneDateFallback', label: 'Add a date when the viewer shows none', type: 'bool', apply: refreshPanes, help: 'Only for panes whose overlay has no date line: a small date at the top right. Off = never add one.' },
      { h: 'PET: volume SUVmax (test studies only until validated)' },
      { k: 'suvVolume', label: 'Ellipse on a PET pane → SUVmax in a sphere around it (one numbered chip per ellipse)', type: 'bool', apply: suvApply, help: 'Draw OnePacs’s Ellipse on a PET (PT) pane. The highest SUVbw in a sphere centred on it (radius = the ellipse’s mean radius, through every slice it reaches) shows in a chip on the toolbar; click it to go to that slice. Validate against a reference workstation before any diagnostic use.' },
      { k: 'suvShowSphere', label: 'Show the sphere while stacking', type: 'bool', apply: () => suvRedraw(), help: 'A thin dashed circle on each slice the sphere reaches; solid orange with “max” on the slice with the highest value. Drawn on the image (an agreed exception, like the label line).' },
      { k: 'suvLabelLine', label: 'Also show it under the ellipse’s own label', type: 'bool', apply: () => suvRedraw(), help: 'One line in the label’s font and color. It is drawn on the image, like OnePacs’s label (an agreed exception to the never-cover-pixels rule).' },
      { label: 'Copy the SUV check (send it if the number looks wrong)', type: 'action', run: () => { const t = suvCheck(); copyText(t, t + '\n(copied)', 8000, t + NOT_COPIED); } },
      { label: 'Copy the last SUV details', type: 'action', run: () => { const t = suvReport(); copyText(t, t + '\n(copied)', 6000, t + NOT_COPIED); } },
    ] },
    { id: 'colors', name: 'Colors', items: [
      { h: 'Dates (viewer panes and series window)' },
      { k: 'colorDateText', label: 'Date text (when dates are text, the default)', type: 'color', apply: recolor },
      { k: 'colorPillFill', label: 'Pill fill', type: 'color', apply: recolor, help: 'Drawn at 48% strength, like today.' },
      { k: 'cadColor', label: 'Mammogram CAD marks', type: 'color', apply: () => { try { cadRedraw(); cadChipRender(); } catch (e) {} } },
      { k: 'colorPillLine', label: 'Pill outline', type: 'color', apply: recolor },
      { k: 'colorPillText', label: 'Pill text', type: 'color', apply: recolor },
      { k: 'colorYear', label: 'Year of an earlier-year prior', type: 'color', apply: recolor },
      { k: 'swTimeColor', label: 'Same-day time in the study list', type: 'color', apply: recolor, help: 'Shown left of the date pill when studies share a date.' },
      { k: 'colorDayBracket', label: 'Same-day bracket in the study list', type: 'color', apply: recolor, help: 'Bracket and count beside studies from the same day.' },
      { h: 'Viewer pane frames' },
      { k: 'paneColorCur', label: 'Current study', type: 'color', apply: refreshPanes },
      { k: 'paneColorPrior', label: 'Prior', type: 'color', apply: refreshPanes },
      { k: 'paneColorCurSel', label: 'Selected pane, current study', type: 'color', apply: refreshPanes },
      { k: 'paneColorPriorSel', label: 'Selected pane, prior', type: 'color', apply: refreshPanes },
      { h: 'Series window' },
      { k: 'swColorCur', label: 'Map and thumbnails: current study', type: 'color', apply: recolor },
      { k: 'swColorPrior', label: 'Map and thumbnails: priors', type: 'color', apply: recolor },
      { k: 'swColorCurStudy', label: 'CURRENT badge, brackets and outline', type: 'color', apply: recolor, help: 'Its light tints follow this color.' },
      { k: 'colorListDate', label: 'Dates in the study list (left)', type: 'color', apply: recolor, help: 'Softer amber text by default.' },
      { k: 'colorTicked', label: 'Study-list row of a ticked prior NOT in a pane', type: 'color', apply: recolor, help: 'Faint lavender check and row; it turns purple once the prior is in a pane.' },
      { k: 'colorPriorRow', label: 'Study-list row of a prior shown in a pane', type: 'color', apply: recolor, help: 'Drawn at 20% strength.' },
      { h: 'Measurements' },
      { k: 'colorCobb', label: 'Cobb angle lines and number', type: 'color', apply: () => { try { cobbRedrawAll(); } catch (e) {} } },
      { h: 'Overlay text' },
      { k: 'colorAge', label: 'Patient age', type: 'color', apply: refreshPanes },
      { label: 'All colors back to the defaults', type: 'action', run: () => { for (const g of SETTINGS) if (g.id === 'colors') for (const it of g.items) if (it.k && it.type === 'color') cfg[it.k] = DEFAULTS[it.k]; save(); recolor(); togglePanel(); togglePanel(); toast('Colors back to the defaults.'); } },
    ] },
    { id: 'sw', name: 'Series window', items: [
      { label: 'Series window', type: 'info', text: () => (swDoc() ? 'Open' : 'Closed'), action: [() => (swDoc() ? 'Close it' : 'Open it'), () => { if (swDoc()) swClose(); else swOpen(); }] },
      { k: 'swButton', label: '⧉ button on the Series button', type: 'bool', apply: () => { try { swBadgeUpdate(); } catch (e) {} } },
      { k: 'swHideInViewer', label: 'Hide the viewer’s side list while the window is open', type: 'bool', when: 'next window open' },
      { k: 'swRaise', label: 'Clicking an image brings the window to the front', type: 'bool', help: 'Only clicks on an image, so toolbar menus aren\u2019t interrupted.' },
      { k: 'swPaneDrag', label: 'Drag one map pane onto another', type: 'select', opts: [['swap', 'Swap the two panes'], ['copy', 'Copy (both panes show it)'], ['off', 'Off']], help: 'Drag a pane in the map at the top of the series window onto another pane. Swap: the two series trade places, keeping slice, zoom and W/L. Copy: the target shows the same series and the source keeps it. Hold Shift as you let go to do the other one.' },
      { k: 'swDragToViewer', label: 'Drag thumbnails out of the window onto viewer panes', type: 'bool', help: 'Hold the button and drag a thumbnail across into the viewer; the pane under the pointer lights up. The map still works too.' },
      { k: 'swFloatDbl', label: 'Double-click a thumbnail to open it in a floating viewer', type: 'bool', help: 'Look at a prior in its own small window without changing the viewer\u2019s panes. Your mouse buttons, two-button drags and W/L presets work there as in the viewer; the next double-click shows its series in the same window. A single click still loads into the selected pane, after a short wait (about a third of a second) to tell it from a double-click.' },
      { h: 'Study list and thumbnails' },
      { k: 'swMaxStudies', label: 'Studies shown side by side (most)', type: 'num', min: 1, max: 10, step: 1, unit: '', apply: swRefresh },
      { k: 'swAutoPrior', label: 'Also tick the newest relevant prior when the window opens', type: 'bool', when: 'next window open', help: 'Off: only the current study is ticked; tick each prior you want.' },
      { k: 'swDayBracket', label: 'Bracket studies from the same day', type: 'bool', apply: swRefresh, help: 'An orange bracket in the list margin with the number of studies from that day.' },
      { k: 'swAlign', label: 'Align views (same series order in every study)', type: 'bool', apply: swRefresh },
      { k: 'swGroupOrder', label: 'Align views order', type: 'select', opts: Object.keys(SW_GROUP_ORDERS).map((k) => [k, SW_GROUP_ORDERS[k].map((g) => SW_GROUP_NAMES[g]).join(', ')]), apply: swRefresh, help: 'Paperwork (dose sheets, scanned documents, reports) is always last. Lung windows = CT series with a lung window or lung kernel. X-ray views (AP, LAT…) sit in \u201cMIPs and other\u201d. Your own drags in a study always win.' },
      { label: 'Learned view order', type: 'info', text: () => (cfg.swViewOrder ? 'Learned from your drags' : 'Default (AP, PA, LAT, OBL…)'), action: ['Forget', () => { cfg.swViewOrder = null; save(); swRefresh(); }] },
      { k: 'swEarlyTiles', label: 'Show a picked study\u2019s series right away', type: 'bool', apply: () => { swStudiesMemo.t = 0; swRefresh(); }, help: 'Lists the series (name and image count) as soon as you pick a study, from the viewer\u2019s own records, while OnePacs is still drawing its thumbnails. Pictures fill in when OnePacs has them. If it has drawn none after 3 seconds, one image per series is asked for.' },
      { k: 'swThumbNum', label: 'Number on each thumbnail', type: 'select', opts: [['images', 'Number of images'], ['both', 'Images and series number'], ['series', 'Series number (OnePacs)']], apply: swRefresh, help: 'Number of images helps pick the thicker slices (e.g. 150 images instead of the 600-image source). The series number is always in the thumbnail\u2019s tooltip.' },
      { k: 'swDateFmt', label: 'Date format in the series window', type: 'select', opts: [['mdy', 'Numbers (10/23/2026)'], ['name', 'Month name (Oct 23, 2026)']], apply: swRefresh, help: 'The study list, the cards and the list\u2019s impression box. The viewer panes keep OnePacs\u2019s own date line.' },
      { k: 'swDateStyle', label: 'Study dates', type: 'select', opts: [['big', 'Big pill before the name'], ['pill', 'Pill after the name']], apply: swRefresh },
      { k: 'swListDate', label: 'Dates in the study list (left)', type: 'select', opts: [['soft', 'Softer amber text'], ['text', 'Bold orange text'], ['rect', 'Soft orange box, no outline'], ['pill', 'Orange pill (as before)']], apply: swRefresh, help: 'The cards on the right and the viewer panes keep the pill.' },
      { k: 'swSameMod', label: 'Pink cue on priors of the same modality', type: 'select', opts: [['fill', 'Pink modality box'], ['letters', 'Pink letters'], ['dot', 'Pink corner dot'], ['off', 'Off']], apply: swRefresh, help: 'Spot every prior CT (or MR, US…) of a CT at a glance. The current study’s own box has none.' },
      { k: 'swPriorRows', label: 'Prior rows in the study list', type: 'select', opts: [['pane', 'Purple while shown in a viewer pane'], ['checked', 'Purple whenever ticked'], ['off', 'Blue when ticked (as before)']], apply: swRefresh },
      { k: 'swOpenedLinked', label: 'Also guess linked studies from what the viewer opened (not recommended)', type: 'bool', apply: () => { swStudiesMemo.t = 0; swCurMemo.t = 0; swRefresh(); refreshPanes(); }, help: 'Off: a study is LINKED (blue) only when the report shows it as linked, or you tap 🔗 on its row.' },
      { h: 'Pane map' },
      { k: 'swQBtn1', label: 'Layout button space 1 (from the top)', type: 'select', opts: QBTN_OPTS, apply: swQlayBuild, help: 'Each of the four spaces left of the map can show any layout button, or stay blank. Shortcut keys work either way.' },
      { k: 'swQBtn2', label: 'Layout button space 2 (from the top)', type: 'select', opts: QBTN_OPTS, apply: swQlayBuild },
      { k: 'swQBtn3', label: 'Layout button space 3 (from the top)', type: 'select', opts: QBTN_OPTS, apply: swQlayBuild },
      { k: 'swQBtn4', label: 'Layout button space 4 (from the top)', type: 'select', opts: QBTN_OPTS, apply: swQlayBuild },
      { k: 'swShowSelected', label: 'White ring on the selected pane', type: 'bool', apply: swRefresh },
      { k: 'swMapH', label: 'Map height', type: 'num', min: 80, max: 400, step: 4, unit: 'px', apply: swRefresh },
      { k: 'swAsideW', label: 'Study list width', type: 'num', min: 160, max: 600, step: 10, unit: 'px', apply: swAside },
    ] },
    { id: 'sys', name: 'Reporting & system', items: [
      { h: 'Reporting window' },
      { k: 'reportCompare', label: 'Switch ON the comparison toggle for priors I use', type: 'bool', when: 'within a few seconds, in an open reporting window too', help: 'Only ever switches ON, once per study per report.' },
      { k: 'reportCompareUsed', label: 'Only priors I load or work on', type: 'bool', help: 'A prior counts once you load it into a pane, scroll through it, drag on it (W/L, zoom, pan, measure) or double-click it. A prior OnePacs opened by itself, or one you only hover or select, does not. Off = every prior on screen counts.' },
      { k: 'reportLinked', label: 'Exams linked on the report show blue in the viewer', type: 'bool', apply: () => { swStudiesMemo.t = 0; swCurMemo.t = 0; swRefresh(); refreshPanes(); }, help: 'Read only: the reporting window is never clicked for this.' },
      { k: 'reportLink', label: '🔗 in the series window can link a study on the report', type: 'bool', when: 'within a few seconds, in an open reporting window too', help: 'Presses OnePacs’s own Link Study icon for that study in the open report’s Study History. OnePacs’s warning is shown to you with its own buttons and is never answered for you. It never unlinks: use the icon in Study History. Off: 🔗 only shows the study blue here.' },
      { k: 'priorImpression', label: 'Prior’s impression box (key or ring chip on a prior’s pane)', type: 'bool', when: 'within a few seconds, in an open reporting window too', help: 'Shows the prior’s IMPRESSION and who signed it, read from the reporting window (needs this case’s report open there). Nothing is saved or edited. The box covers part of the image only while open; drag it anywhere, close with ✕ or Esc.' },
      { k: 'impressionW', label: 'Impression box width', type: 'num', min: 280, max: 800, step: 10, unit: 'px' },
      { k: 'impressionSr', label: 'Also read SR reports in the viewer (when OnePacs has none)', type: 'bool', help: 'SR studies are matched to the prior by date and description; an SR inside the prior\u2019s own study counts first.' },
      { k: 'impressionList', label: 'Impression when hovering a prior\u2019s modality box in the series window', type: 'bool', help: 'Purple outline on the box = a report is available. Dimmed box = no report.' },
      { k: 'impressionCompare', label: '“Add Prior” button in the impression box (marks it as the report’s comparison)', type: 'bool', help: 'Switches that prior’s comparison toggle ON in the open report’s Study History. It never switches one off: to remove a comparison, use the toggle there.' },
      { k: 'impressionRing', label: 'Impression chip in the right-click ring', type: 'bool', help: 'Off by default: the series window list and the button on the pane show the same thing.' },
      { k: 'impressionBullets', label: 'Show an impression\u2019s separate lines as bullets (when it has no numbers)', type: 'bool' },
      { k: 'impressionPrefetch', label: 'Read shown priors\u2019 reports ahead of time (instant hover, \u2715 when there is none)', type: 'bool' },
      { k: 'impressionButton', label: 'Impression button on each prior pane', type: 'bool', help: 'Hover to read, click to keep open.' },
      { k: 'impressionSide', label: 'Impression button corner', type: 'select', opts: [['left', 'Bottom left'], ['right', 'Bottom right']], help: 'It sits just above OnePacs\u2019s own text in that corner.' },
      { k: 'impressionBtnSize', label: 'Impression button shape', type: 'select', opts: [['large', 'Large pill'], ['square', 'Square box'], ['small', 'Small pill']] },
      { k: 'clinicalHistory', label: 'Clinical history box (order + DICOM history of each pane\u2019s study)', type: 'bool', apply: () => { try { histTick(); } catch (e) {} }, when: 'within a few seconds, in an open reporting window too', help: 'Green dot = from the order, blue dot = from the images, both colors = the same text in both. The order\u2019s history is read (read only) from the open reporting window; the DICOM history from the current study\u2019s images.' },
      { k: 'historyChip', label: '\u201c\ud83d\udccb History\u201d chip in the toolbar row', type: 'bool', apply: () => { try { histTick(); } catch (e) {} }, help: 'Hover to read, click to keep open. Never on the image.' },
      { k: 'historyPaneBtn', label: '\u201c\ud83d\udccb History\u201d button on every pane', type: 'bool', apply: () => { try { histTick(); } catch (e) {} }, help: 'Hover to read that pane\u2019s study history, click to keep it open. Gray = no history found.' },
      { k: 'historyBtnShape', label: 'History button shape', type: 'select', opts: [['tall', 'Tall outline, left edge, mid-height'], ['pill', 'Small button, top left']], apply: () => { try { histTick(); } catch (e) {} }, help: 'Tall: a see-through outline with the word sideways. It moves up or down to stay off the image\u2019s own markers and text.' },
      { k: 'historyHideBlue', label: 'Hide OnePacs\u2019s small blue history text at the top left (the box replaces it)', type: 'bool', apply: () => { try { histTick(); } catch (e) {} }, help: 'Only hidden, never changed. Comes back when this or the History chip is off.' },
      { k: 'historyList', label: 'History when hovering the current study\u2019s modality box in the series window', type: 'bool', apply: () => { try { histListMark(); } catch (e) {} }, help: 'The box gets a blue outline only when there is a history to read.' },
      { k: 'popFont', label: 'Text size in the History and Impression pop-ups', type: 'num', min: 13, max: 24, step: 1, unit: 'px', when: 'next time a pop-up opens' },
      { k: 'historyW', label: 'History box width (at most)', type: 'num', min: 300, max: 800, step: 10, unit: 'px' },
      { label: 'Copy the history check', type: 'action', run: () => { const t = histCheck(); copyText(t, t + '\n(copied)', 8000, t + NOT_COPIED); } },
      { k: 'allPriors', label: 'List every Study History prior in the pop-out (loaded when clicked)', type: 'bool', when: 'on the next case', help: 'OnePacs opens the viewer with only the priors it rates related (about 10 with the same exam name). With this on, the pop-out also lists the rest of the reporting window’s Study History. A prior is asked from OnePacs only when you click it, through OnePacs’s own viewer call. Only studies of the same patient are added. Needs this case’s report open.' },
      { label: 'Copy the all-priors check', type: 'action', run: () => { const t = apDiag(); copyText(t, t + '\n(copied)', 8000, t + NOT_COPIED); } },
      { h: 'Whole script' },
      { k: 'enabled', label: 'Script on (off = every viewer change off)', type: 'bool', apply: refreshPanes },
      { k: 'lightMode', label: 'Light mode (background checks 3x less often)', type: 'bool' },
      { k: 'loadGuard', label: 'Limit the image loading the script does on its own', type: 'bool', help: 'Protects OnePacs\u2019s image servers. Read-ahead, thumbnails, priors following and opening defaults stop for the rest of a minute past the limits below. What you ask for by hand always loads.' },
      { k: 'loadGuardLoads', label: 'Most image loads a minute the script starts on its own', type: 'num', min: 10, max: 600, step: 10, unit: 'a minute' },
      { k: 'loadGuardSwaps', label: 'Most pane series swaps a minute the script makes on its own', type: 'num', min: 4, max: 300, step: 2, unit: 'a minute' },
      { k: 'loadGuardTrip', label: 'Pause the script\u2019s extra loading for 3 minutes after this many image downloads are cut off in a minute', type: 'num', min: 10, max: 300, step: 5, unit: 'downloads' },
      { k: 'netWatch', label: 'Count image downloads for the slowdown check', type: 'bool', when: 'on the next case', help: 'Read only: counts downloads started and cut off in this window (numbers only), so a burst can be traced.' },
      { k: 'debug', label: 'Debug messages', type: 'bool' },
      { h: 'Checks to send to Claude' },
      { label: 'Status', type: 'action', run: () => showStatus() },
      { label: 'Copy performance check', type: 'action', run: () => copyPerfReport() },
      { label: 'Copy slowdown check (after the computer was slow)', type: 'action', run: () => copySlowReport() },
      { label: 'Copy the pane date-pill check', type: 'action', run: () => copyOverlayDiag() },
      { label: 'Copy the reporting window’s comparison check', type: 'action', run: () => copyReportDiag() },
    ] },
  ];
  const itemGet = (it) => (it.get ? it.get() : cfg[it.k]);
  const itemDef = (it) => (it.def ? it.def() : DEFAULTS[it.k]);
  const itemChanged = (it) => (it.k || it.get) && it.type !== 'info' && it.type !== 'action' && !sameVal(itemGet(it), itemDef(it));
  function itemSet(it, v) {
    if (it.set) it.set(v); else cfg[it.k] = v;
    save();
    if (it.apply) { try { it.apply(v); } catch (e) {} }
  }
  // ---------------------------------------------------------------------------
  // v3.63: how the ⚙ panel is organized for someone with no background: a side menu
  // of plain-language pages, each split into short sections with a one-line "what
  // this is", plus a search box over everything. Items are picked from SETTINGS by
  // key (or 'L:' + label), so SETTINGS stays the one list of what can be changed.
  // Anything SETTINGS has that isn't placed here shows up under Advanced > Other,
  // so a new setting is never lost from the panel.
  // ---------------------------------------------------------------------------
  const NAV = [
    { id: 'common', icon: '★', name: 'Most used', desc: 'The settings people change most often. Each one also lives on its own page.', sections: [
      { t: 'Everyday', ids: ['enabled', 'lengthToPan', 'returnTool', 'radialMenu', 'wlSync', 'openCurrentOnly', 'customLayout', 'paneBorders', 'paneDatePill', 'ageHighlight', 'priorImpression', 'lightMode'] },
    ] },
    { id: 'layout', icon: '▦', name: 'Layout & monitors', desc: 'How the image panes are arranged and which monitor each window opens on.', sections: [
      { t: 'When a study opens', d: 'What the viewer shows first. Layouts and which series go where are on the Hanging protocols page.', ids: ['openCurrentOnly', 'openExtraPanes', 'L:Last study opened'] },
      { t: 'Split layout', d: 'A 2×2 with the right half as two tall columns.', ids: ['customLayout', 'splitLeftPct'] },
      { t: 'Layout keys', d: 'One key to switch layouts.', ids: ['layoutHotkey', 'layout1Key', 'layout4Key', 'keepPanesOnGrow'] },
      { t: 'Monitors', d: 'Where the viewer and the series window open.', ids: ['monitorMax', 'winPlace', 'viewerSize', 'reportRemember', 'viewerScreen', 'swScreen', 'swHalf', 'L:Put the windows on their monitors now', 'L:Forget the remembered viewer size'] },
    ] },
    { id: 'hp', icon: '▤', name: 'Hanging protocols', desc: 'How a study opens: which layout, and which series goes in each pane.', sections: [
      { t: 'Rules', d: 'Checked from the top: the first rule that fits the study wins. Click a rule to change it.', ids: ['hpRules'] },
      { t: 'When a study opens', ids: ['openCurrentOnly', 'openExtraPanes', 'L:Last study opened'] },
    ] },
    { id: 'mouse', icon: '⌖', name: 'Mouse & tools', desc: 'What the mouse buttons do, and the right-click tool menu.', sections: [
      { t: 'After measuring', d: 'Go back to your usual tool after a measurement.', ids: ['lengthToPan', 'allToolsReturn', 'returnAfterTools', 'returnTool', 'completion', 'ringOneShot'] },
      { t: 'Right-click tool menu (the ring)', d: 'A right click without dragging opens a ring of tools.', ids: ['radialMenu', 'radialModifier', 'radialIcons', 'radialTools', 'radialMore'] },
      { t: 'Brightness/contrast presets', d: 'The W/L preset circle under the ring.', ids: ['wlPresetsOn', 'wlPresetModalities', 'wlPresets'] },
      { t: 'Two-button drags', d: 'Hold two mouse buttons on an image and drag.', ids: ['L:Wheel + right drag', 'L:Left + right drag', 'invertZoom'] },
      { t: 'Rotate', d: 'Turn an image freely with the mouse.', ids: ['freeRotate', 'rotateSnapDeg', 'rotateMagnet', 'rotateDblReset', 'L:Straighten every pane (0°)'] },
      { t: 'Cobb angle', d: 'Lines along the endplates of a spine film, and the angle between them. A display aid: nothing is saved to the study.', ids: ['cobbTool', 'cobbAfter', 'cobbLook', 'L:Remove every Cobb line'] },
      { t: 'Series arrows', d: 'Change series with a click, without the keyboard or extra mouse buttons.', ids: ['seriesArrows'] },
      { t: 'Scrolling and annotations', d: 'Backwards scrolling and easier right-clicks on measurements.', ids: ['L:Flip scroll', 'annotationHaloPx'] },
    ] },
    { id: 'keys', icon: '⌨', name: 'Keyboard', desc: 'Keys this script adds, and your own OnePacs shortcuts. The two lists are kept in step.', sections: [
      { t: 'Keys set twice', d: 'The same key is set for a function of this script and for an OnePacs function. Choose who keeps it.', dyn: 'opclash', ids: [] },
      { t: 'Keys this script adds', d: 'Click a box, then press the key you want.', ids: ['panelHotkey', 'layoutHotkey', 'layout1Key', 'layout4Key', 'rotateKey', 'cobbKey', 'autoWlKey', 'impressionKey', 'cadKey'] },
      { t: 'Page Up / Page Down and the wheel', d: 'Step through series, including on priors. The mouse wheel does the same on plain films.', ids: ['priorSeriesKeys', 'currentSeriesKeys', 'priorsFollow', 'wheelSeries', 'wheelSeriesMod'] },
      { t: 'Your OnePacs shortcuts', d: 'The same list as OnePacs Preferences › Keyboard Shortcuts. A key changed here is saved there, and a key changed there shows here.', ids: ['opKeysSync', 'keyRescue', 'L:OnePacs shortcut list'], dyn: 'opkeys', tail: ['L:Keys switched off because they turned or flipped the image'] },
      { t: 'OnePacs tool keys', d: 'Must match OnePacs Preferences: the script presses these to switch tools.', notLive: true, ids: ['L:Pan', 'L:Stack', 'L:Zoom', 'L:Mag', 'L:W/L', 'L:Length', 'L:Angle', 'L:Ellipse', 'L:Rectangle', 'L:Probe', 'L:Arrow', 'L:Keys switched off because they turned or flipped the image'] },
    ] },
    { id: 'display', icon: '◐', name: 'Image display', desc: 'How images and the text on them look. Display only: the images themselves never change.', sections: [
      { t: 'Brightness/contrast (W/L) across panes', d: 'Copy W/L between panes while OnePacs Link is on.', ids: ['wlSync', 'wlSyncScope', 'wlSyncToast'] },
      { t: 'X-rays (plain films)', d: 'One-click Auto W/L.', ids: ['plainFilmModalities', 'plainFilmRing', 'autoWlRemember', 'autoWlOnOpen', 'autoWlLowPct', 'autoWlHighPct'] },
      { t: 'Mammograms: CAD marks', d: 'Show or hide the marks from the study’s CAD report (key K, toolbar chip, ring).', ids: ['cadOnOpen', 'cadChip', 'cadRing', 'cadTomoNear', 'cadMatchView', 'cadModalities', 'cadKey', 'L:Copy the CAD check (mammograms)'] },
      { t: 'Mammograms: tomo loading and memory', d: 'Make tomosynthesis load faster and use less memory. Off until you switch them on.', ids: ['tomoNearOnly', 'tomoNearSlices', 'tomoAhead', 'tomoFreeHidden', 'tomoCacheMB', 'L:Copy the tomo memory check', 'L:Free images and measure (10 s test)'] },
      { t: 'Current vs prior frames', d: 'A colored frame round each image. It never covers the image.', ids: ['paneBorders', 'smoothSwitch', 'paneFramePx', 'paneFrameFade', 'paneFrameRadius'] },
      { t: 'Text on the image', d: 'Patient age and study date in each pane.', ids: ['ageHighlight', 'ageFontPx', 'cueFontPx', 'dateStyle', 'paneDatePill', 'paneDateFallback'] },
    ] },
    { id: 'colors', icon: '●', name: 'Colors', desc: 'Every color the script uses. Changes show at once.', fromGroup: 'colors' },
    { id: 'sw', icon: '⧉', name: 'Series window', desc: 'The pop-out window that lists the studies and their series.', sections: [
      { t: 'The window', ids: ['L:Series window', 'swButton', 'swHideInViewer', 'swRaise', 'swDragToViewer', 'swFloatDbl'] },
      { t: 'Which studies are shown', ids: ['swMaxStudies', 'swAutoPrior', 'swPriorRows', 'swSameMod', 'swOpenedLinked'] },
      { t: 'Order of the series', d: 'Line up the same views across studies.', ids: ['swAlign', 'swGroupOrder', 'L:Learned view order'] },
      { t: 'Thumbnails', d: 'Series shown right away, and the number in each thumbnail\u2019s corner.', ids: ['swEarlyTiles', 'swThumbNum'] },
      { t: 'Dates', ids: ['swDateFmt', 'swDateStyle', 'swListDate', 'swDayBracket'] },
      { t: 'Layout buttons', d: 'The four spaces left of the pane map, top to bottom.', ids: ['swQBtn1', 'swQBtn2', 'swQBtn3', 'swQBtn4'] },
      { t: 'Pane map and sizes', ids: ['swPaneDrag', 'swShowSelected', 'swMapH', 'swAsideW'] },
    ] },
    { id: 'reports', icon: '☷', name: 'Reports & priors', desc: 'Prior reports in the viewer, and the reporting window.', sections: [
      { t: 'Prior’s impression', d: 'Read a prior’s IMPRESSION without leaving the viewer.', ids: ['priorImpression', 'impressionButton', 'impressionSide', 'impressionBtnSize', 'impressionList', 'impressionRing', 'impressionBullets', 'impressionPrefetch', 'impressionSr', 'popFont', 'impressionW', 'impressionKey'] },
      { t: 'Clinical history', d: 'The current study\u2019s history from the order and the images, in a readable box.', ids: ['clinicalHistory', 'historyPaneBtn', 'historyBtnShape', 'historyChip', 'historyHideBlue', 'historyList', 'popFont', 'historyW', 'L:Copy the history check'] },
      { t: 'Every prior in the viewer', d: 'Bring in the Study History priors OnePacs left out.', ids: ['allPriors', 'L:Copy the all-priors check'] },
      { t: 'Reporting window', d: 'The only things the script does in the reporting window.', ids: ['reportCompare', 'reportCompareUsed', 'reportLinked', 'reportLink'] },
    ] },
    { id: 'pet', icon: '☢', name: 'PET', desc: 'Volume SUVmax. Test studies only until it is validated.', sections: [
      { t: 'Volume SUVmax', ids: ['suvVolume', 'suvShowSphere', 'suvLabelLine', 'L:Copy the SUV check (send it if the number looks wrong)', 'L:Copy the last SUV details'] },
    ] },
    { id: 'adv', icon: '⚙', name: 'Advanced & help', desc: 'Timing, troubleshooting, and checks to send if something goes wrong.', sections: [
      { t: 'Whole script', ids: ['enabled', 'lightMode', 'showToast', 'debug'] },
      { t: 'Image server safety', d: 'Limits on the image loading the script does by itself (v4.14.0). The slowdown check shows the counts.', ids: ['loadGuard', 'loadGuardLoads', 'loadGuardSwaps', 'loadGuardTrip', 'netWatch'] },
      { t: 'Timing', d: 'Change these only if clicks or drags are misread.', ids: ['delayMs', 'radialMaxMovePx', 'radialMaxClickMs', 'ringNativeMenuWaitMs', 'chordLeftHoldMs'] },
      { t: 'OnePacs tool row', ids: ['hideToolRow', 'closeDropdown'] },
      { t: 'Checks to send to Claude', d: 'Each one copies a short report: paste it into the chat.', ids: ['L:Status', 'L:Copy performance check', 'L:Copy slowdown check (after the computer was slow)', 'L:Copy the pane date-pill check', 'L:Copy the reporting window’s comparison check'] },
      { t: 'Other settings', d: 'Settings not yet sorted into a page.', other: true, ids: [] },
    ] },
  ];
  // Plainer wording for a few labels (the setting itself is unchanged).
  const RELABEL = {
    enabled: 'Script on (turn off to see plain OnePacs)',
    wlSync: 'Copy brightness/contrast (W/L) to other panes while Link is on',
    wlSyncScope: 'Copy brightness/contrast to',
    wlSyncToast: 'Show a short message after each copy',
    radialMenu: 'Right-click menu of tools (the ring)',
    'L:Wheel + right drag': 'Hold the wheel + right button and drag',
    'L:Left + right drag': 'Hold the left + right buttons and drag',
    chordLeftHoldMs: 'Left + right with a drawing tool: wait for the second button',
    plainFilmRing: 'On X-rays, show the Auto / Original circle under the ring',
    autoWlOnOpen: 'Auto brightness/contrast on every X-ray when it opens',
    debug: 'Debug messages (for troubleshooting)',
    lightMode: 'Light mode (less background work on slow computers)',
  };
  // Extra words the search box understands for each page.
  const NAV_KW = { hp: 'hanging protocol protocols hang layout 2x2 4x2 2x4 1x2 pane panes series open opens ct mr mri axial sagittal coronal rule rules', layout: 'pane panes grid 2x2 1x2 split monitor screen window', mouse: 'click button right-click ring menu tool measure length drag rotate scroll zoom wheel cobb angle spine scoliosis endplate', keys: 'key keys shortcut hotkey keyboard page up down onepacs preferences clash twice', display: 'brightness contrast wl w/l window level xray x-ray plain film frame border age date overlay text tomo tomosynthesis dbt memory slow loading cache', colors: 'color colour', sw: 'priors pop-out popout series thumbnails list map', reports: 'report impression comparison prior', pet: 'pet suv suvmax sphere', adv: 'timing debug help performance slow check status' };

  // Everyday words → the words the settings use.
  const SYN = { brightness: ['w/l', 'auto w/l'], contrast: ['w/l'], xray: ['plain film', 'x-ray'], 'x-ray': ['plain film'], colour: ['color'], screen: ['monitor'], monitors: ['monitor'], shortcut: ['key'], hotkey: ['key'], menu: ['ring'], priors: ['prior'], border: ['frame'], measure: ['length', 'measurement'], popout: ['series window'], 'pop-out': ['series window'], report: ['impression', 'reporting'], scoliosis: ['cobb'], spine: ['cobb'], endplate: ['cobb'], curve: ['cobb'] };
  const itemId = (it) => (it.id ? it.id : it.k ? it.k : 'L:' + it.label);   // v3.87.0: rows made at run time (OnePacs shortcuts) carry their own id
  function navResolve() {
    const byId = new Map(); const order = [];
    for (const g of SETTINGS) for (const it of g.items) { if (it.h) continue; const id = itemId(it); if (!byId.has(id)) { byId.set(id, Object.assign(it, { __group: g.id })); order.push(id); } }
    const placed = new Set();
    const pages = NAV.map((p) => {
      let sections;
      if (p.fromGroup) {
        const g = SETTINGS.find((x) => x.id === p.fromGroup); sections = [];
        let cur = null;
        for (const it of (g ? g.items : [])) { if (it.h) { cur = { t: it.h, items: [] }; sections.push(cur); continue; } if (!cur) { cur = { t: '', items: [] }; sections.push(cur); } cur.items.push(it); placed.add(itemId(it)); }
      } else {
        // v3.87.0: a section can also hold rows made at run time (dyn), rows that follow those (tail), and can step aside while the user's OnePacs list is readable (notLive)
        sections = p.sections.map((s) => {
          const pick = (ids) => (ids || []).map((id) => byId.get(id)).filter(Boolean);
          const dyn = s.dyn ? opDynItems(s.dyn) : [];
          const hide = !!s.notLive && !!opLive();
          if (hide || s.tail) for (const id of (s.ids || []).concat(s.tail || [])) placed.add(id);
          return { t: s.t, d: s.d, other: s.other, items: hide ? [] : pick(s.ids).concat(dyn, dyn.length ? pick(s.tail) : []) };
        });
        if (p.id !== 'common') for (const s of sections) for (const it of s.items) placed.add(itemId(it));
      }
      return Object.assign({}, p, { sections });
    });
    const other = order.filter((id) => !placed.has(id)).map((id) => byId.get(id));
    const adv = pages.find((p) => p.id === 'adv'); const os = adv && adv.sections.find((s) => s.other);
    if (os) os.items = other;
    for (const p of pages) p.sections = p.sections.filter((s) => s.items.length);
    return pages;
  }

  let panelTab = 'common', panelPos = null, resetArm = 0, panelQuery = '', panelChangedOnly = false;

  const P_CSS = `
[data-prv-panel]{all:initial;position:fixed;z-index:2147483647;margin:0;inset:auto;width:440px;min-width:340px;max-width:calc(100vw - 8px);min-height:240px;max-height:calc(100vh - 8px);display:flex;flex-direction:column;resize:both;
 background:#1c1c1e;color:#f2f2f7;border:1px solid rgba(255,255,255,.14);border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.65);font:13px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden}
[data-prv-panel] *{box-sizing:border-box;font:inherit;color:inherit;margin:0;float:none;min-width:0;max-width:none;letter-spacing:normal;text-transform:none;text-align:left;position:static;white-space:normal;word-break:normal;overflow-wrap:anywhere}
[data-prv-panel] .prv-sw,[data-prv-panel] .prv-sw:after{position:relative}
[data-prv-panel] .prv-hd{display:flex;align-items:center;gap:8px;padding:10px 12px 8px;cursor:move;user-select:none;border-bottom:1px solid rgba(255,255,255,.08)}
[data-prv-panel] .prv-hd b{font-weight:650;font-size:14px}
[data-prv-panel] .prv-hd .prv-v{color:#98989d;font-size:11px;flex:1}
[data-prv-panel] .prv-x{cursor:pointer;border:0;background:#3a3a3c;border-radius:50%;width:22px;height:22px;line-height:22px;text-align:center;padding:0;color:#ddd}
[data-prv-panel] .prv-tabs{display:flex;flex-wrap:wrap;gap:4px;padding:8px 10px;border-bottom:1px solid rgba(255,255,255,.08)}
[data-prv-panel] .prv-tab{border:0;background:#2c2c2e;color:#d1d1d6;border-radius:7px;padding:4px 9px;cursor:pointer;font-size:12px}
[data-prv-panel] .prv-tab.prv-on{background:#0a84ff;color:#fff}
[data-prv-panel] .prv-tab i{font-style:normal;margin-left:4px;background:rgba(255,255,255,.22);border-radius:8px;padding:0 5px;font-size:10px}
[data-prv-panel] .prv-body{overflow-x:hidden;overflow-y:auto;min-height:0;overscroll-behavior:contain;padding:4px 12px 10px;flex:1}
[data-prv-panel] .prv-sec{margin:12px 0 4px;color:#64b5ff;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.03em}
[data-prv-panel] .prv-row{display:grid;grid-template-columns:minmax(0,1fr) auto 18px;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.05)}
[data-prv-panel] .prv-lab .prv-t{display:block}
[data-prv-panel] .prv-lab .prv-t.prv-ch:before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:#0a84ff;margin:0 6px 1px 0}
[data-prv-panel] .prv-lab .prv-s{display:block;color:#8e8e93;font-size:11px;margin-top:1px}
[data-prv-panel] .prv-lab .prv-w{color:#ff9f0a}
[data-prv-panel] .prv-clash{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
[data-prv-panel] .prv-clash .prv-btn{min-width:0}
[data-prv-panel] .prv-rs{border:0;background:none;color:#8e8e93;cursor:pointer;padding:0;font-size:14px;visibility:hidden}
[data-prv-panel] .prv-row.prv-changed .prv-rs{visibility:visible}
[data-prv-panel] .prv-rs:hover{color:#fff}
[data-prv-panel] .prv-sw{position:relative;width:38px;height:22px;border-radius:11px;background:#48484a;cursor:pointer;border:0;padding:0;transition:background .15s}
[data-prv-panel] .prv-sw:after{content:"";position:absolute !important;left:2px;top:2px;width:18px;height:18px;border-radius:50%;background:#fff;transition:left .15s}
[data-prv-panel] .prv-sw.prv-on{background:#30d158}
[data-prv-panel] .prv-sw.prv-on:after{left:18px}
[data-prv-panel] select,[data-prv-panel] input[type=number]{background:#2c2c2e;border:1px solid #48484a;border-radius:6px;padding:3px 6px;max-width:190px}
[data-prv-panel] input[type=number]{width:62px}
[data-prv-panel] input[type=range]{width:110px;accent-color:#0a84ff;vertical-align:middle}
[data-prv-panel] input[type=color]{width:44px;height:24px;border:1px solid #48484a;border-radius:6px;background:#2c2c2e;padding:1px;cursor:pointer}
[data-prv-panel] .prv-num{display:flex;align-items:center;gap:6px}
[data-prv-panel] .prv-num u{text-decoration:none;color:#8e8e93;font-size:11px;min-width:16px}
[data-prv-panel] .prv-kb,[data-prv-panel] .prv-btn{min-width:96px;padding:4px 9px;background:#2c2c2e;border:1px solid #48484a;border-radius:6px;cursor:pointer;text-align:center}
[data-prv-panel] .prv-kb{border-color:#0a84ff}
[data-prv-panel] .prv-kb.prv-cap{background:#0a4f99}
[data-prv-panel] .prv-btn:hover,[data-prv-panel] .prv-kb:hover{background:#3a3a3c}
[data-prv-panel] .prv-act{grid-column:1 / span 3;width:100%;text-align:left}
[data-prv-panel] .prv-tools{grid-column:1 / span 3;display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
[data-prv-panel] .prv-tools label{display:flex;align-items:center;gap:4px;background:#2c2c2e;border-radius:6px;padding:2px 7px;cursor:pointer;font-size:12px}
[data-prv-panel] .prv-tools input{accent-color:#0a84ff;margin:0}
[data-prv-panel] .prv-ft{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:9px 12px;border-top:1px solid rgba(255,255,255,.08);background:#232325}
[data-prv-panel] .prv-ft .prv-btn{min-width:0}
[data-prv-panel] .prv-ft .prv-grow{flex:1;color:#8e8e93;font-size:11px}
[data-prv-panel] .prv-ft .prv-danger{border-color:#ff453a;color:#ff6961}
[data-prv-panel] .prv-ft .prv-danger.prv-arm{background:#ff453a;color:#fff}
[data-prv-panel] .prv-note{color:#98989d;font-size:11px;margin:8px 0 0}
[data-prv-panel] .prv-hp{grid-column:1 / -1;display:flex;flex-direction:column;gap:6px;margin-top:4px}
[data-prv-panel] .prv-hpr{display:flex;align-items:center;gap:8px;background:#232325;border:1px solid #3a3a3c;border-radius:8px;padding:6px 8px;cursor:pointer}
[data-prv-panel] .prv-hpr.prv-on{border-color:#0a84ff;background:#13263d}
[data-prv-panel] .prv-hpr .prv-hpn{flex:1;min-width:0}
[data-prv-panel] .prv-hpr .prv-hpn span{display:block;color:#8e8e93;font-size:11px}
[data-prv-panel] .prv-hpmini{flex:none;display:grid;gap:2px;width:40px;height:24px}
[data-prv-panel] .prv-hpmini i{background:#5a5a5e;border-radius:1px}
[data-prv-panel] .prv-hpmini.prv-off{display:flex;align-items:center;justify-content:center;color:#8e8e93;font-size:10px;font-style:normal}
[data-prv-panel] .prv-hpb{border:0;background:#2c2c2e;border-radius:5px;padding:2px 6px;cursor:pointer;color:#d1d1d6;font-size:11px}
[data-prv-panel] .prv-hpb:hover{background:#3a3a3c}
[data-prv-panel] .prv-hpb[disabled]{opacity:.3;cursor:default}
[data-prv-panel] .prv-hpbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
[data-prv-panel] .prv-hpbar .prv-btn{min-width:0}
[data-prv-panel] .prv-hpnow{color:#8e8e93;font-size:12px}
[data-prv-panel] .prv-hpnow b{color:#f2f2f7;font-weight:600}
[data-prv-panel] .prv-hped{background:#232325;border:1px solid #3a3a3c;border-radius:10px;padding:8px 10px;display:flex;flex-direction:column;gap:6px;margin-top:2px}
[data-prv-panel] .prv-hpl{color:#64b5ff;font-size:11px;font-weight:600;letter-spacing:.03em;margin-top:4px}
[data-prv-panel] .prv-hped input[type=text]{width:100%;background:#1c1c1e;border:1px solid #48484a;border-radius:6px;padding:4px 8px}
[data-prv-panel] .prv-hpchips{display:flex;flex-wrap:wrap;gap:4px}
[data-prv-panel] .prv-hplay{display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap}
[data-prv-panel] .prv-hpgrid{display:grid;grid-template-columns:repeat(4,18px);gap:3px;flex:none}
[data-prv-panel] .prv-hpgrid i{width:18px;height:18px;border:1px solid #5a5a5e;border-radius:3px;cursor:pointer}
[data-prv-panel] .prv-hpgrid i.prv-on{background:#0a84ff;border-color:#0a84ff}
[data-prv-panel] .prv-hpgrid i.prv-hov{background:#0a84ff66}
[data-prv-panel] .prv-hplayt{display:flex;flex-direction:column;gap:6px;font-size:12px;color:#d1d1d6}
[data-prv-panel] .prv-hpmon{color:#ffb340;font-size:11px}
[data-prv-panel] .prv-hppanes{display:grid;gap:5px}
[data-prv-panel] .prv-hppane{background:#111;border:2px solid #3b6ea8;border-radius:6px;padding:4px 5px;display:flex;flex-direction:column;gap:3px;min-height:58px;justify-content:space-between}
[data-prv-panel] .prv-hppane.prv-hpdiv{box-shadow:4px 0 0 -1px #1c1c1e,5px 0 0 0 #ffb340}
[data-prv-panel] .prv-hppane span{color:#8e8e93;font-size:10px}
[data-prv-panel] .prv-hppane select{max-width:none;width:100%;font-size:11px;padding:2px}
[data-prv-panel] .prv-hppane input[type=text]{font-size:11px;padding:2px 5px}
[data-prv-panel] .prv-hpfill{display:flex;align-items:center;justify-content:space-between;gap:8px}
[data-prv-panel] .prv-hpfill span{display:block;color:#8e8e93;font-size:11px}
[data-prv-panel]{container-type:size}
[data-prv-panel] .prv-bar{display:flex;gap:6px;align-items:center;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,.08)}
[data-prv-panel] .prv-q{flex:1;height:30px;padding:4px 10px 4px 28px;border-radius:8px;border:1px solid #48484a;background:#2c2c2e url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 14 14'%3E%3Ccircle cx='6' cy='6' r='4.5' fill='none' stroke='%238e8e93' stroke-width='1.6'/%3E%3Cpath d='M9.5 9.5l3 3' stroke='%238e8e93' stroke-width='1.6' stroke-linecap='round'/%3E%3C/svg%3E") no-repeat 9px 50%;color:#f2f2f7;outline:none}
[data-prv-panel] .prv-q:focus{border-color:#0a84ff}
[data-prv-panel] .prv-chip{border:1px solid #48484a;background:#2c2c2e;border-radius:15px;padding:4px 10px;cursor:pointer;font-size:12px;white-space:nowrap}
[data-prv-panel] .prv-chip.prv-on{background:#0a84ff;border-color:#0a84ff;color:#fff}
[data-prv-panel] .prv-main{display:flex;flex:1;min-height:0}
[data-prv-panel] .prv-nav{flex:none;width:168px;overflow-y:auto;padding:8px 6px;border-right:1px solid rgba(255,255,255,.08);background:#19191b;display:flex;flex-direction:column;gap:2px}
[data-prv-panel] .prv-nv{display:flex;align-items:center;gap:8px;border:0;background:none;border-radius:7px;padding:7px 8px;cursor:pointer;color:#d1d1d6;width:100%}
[data-prv-panel] .prv-nv:hover{background:#2c2c2e}
[data-prv-panel] .prv-nv.prv-on{background:#0a84ff;color:#fff}
[data-prv-panel] .prv-nv .prv-ic{flex:none;width:18px;text-align:center;font-size:14px;opacity:.9}
[data-prv-panel] .prv-nv .prv-nm{flex:1;font-size:12.5px}
[data-prv-panel] .prv-nv i{font-style:normal;background:rgba(255,255,255,.22);border-radius:8px;padding:0 6px;font-size:10px}
[data-prv-panel] .prv-ph{margin:10px 0 2px}
[data-prv-panel] .prv-ph b{display:block;font-size:16px;font-weight:650}
[data-prv-panel] .prv-ph span{display:block;color:#98989d;font-size:12px;margin-top:2px}
[data-prv-panel] .prv-sec{margin:16px 0 2px}
[data-prv-panel] .prv-sd{color:#8e8e93;font-size:11.5px;margin:0 0 4px}
[data-prv-panel] .prv-where{display:block;color:#64b5ff;font-size:10.5px;margin-bottom:1px}
[data-prv-panel] .prv-empty{color:#98989d;margin:24px 4px;font-size:13px}
[data-prv-panel] .prv-empty button{margin:8px 6px 0 0}
@container (max-width: 560px){
 [data-prv-panel] .prv-main{flex-direction:column}
 [data-prv-panel] .prv-nav{width:auto;flex-direction:row;flex-wrap:wrap;border-right:0;border-bottom:1px solid rgba(255,255,255,.08);max-height:96px}
 [data-prv-panel] .prv-nv{width:auto;padding:4px 8px}
 [data-prv-panel] .prv-nv .prv-ic{width:auto}
}`;

  function togglePanel() {
    if (captureCancel) captureCancel(true);
    if (panelEl) { panelEl.remove(); panelEl = null; return; }
    capturingKey = false;
    const el = panelEl = document.createElement('div');
    el.setAttribute('data-pan-revert-ui', '1');
    el.setAttribute('data-prv-panel', '');
    if (!document.getElementById('prv-panel-css')) { const st = document.createElement('style'); st.id = 'prv-panel-css'; st.textContent = P_CSS; document.documentElement.appendChild(st); }
    // v3.23.1: drag the bottom-right corner to resize; the size is remembered (cfg.panelW/H).
    const W = Math.max(340, Math.min(innerWidth - 8, (+cfg.panelW === 440 ? 0 : +cfg.panelW) || 680));   // v3.63: wider by default (side menu); an old untouched 440 counts as default
    el.style.width = W + 'px';
    el.style.height = Math.min(innerHeight - 40, 640) + 'px';   // v3.63: fixed height so the side menu doesn't jump between pages
    if (+cfg.panelH > 0) el.style.height = Math.max(240, Math.min(innerHeight - 8, +cfg.panelH)) + 'px';
    const place = () => {
      const p = panelPos || { l: innerWidth - W - 16, t: 16 };
      const l = Math.max(0, Math.min(innerWidth - 340, p.l)), t = Math.max(0, Math.min(innerHeight - 120, p.t));
      el.style.left = l + 'px'; el.style.top = t + 'px'; el.style.right = 'auto';
      el.style.maxWidth = (innerWidth - l - 8) + 'px'; el.style.maxHeight = (innerHeight - t - 8) + 'px';   // the corner can't be dragged off screen
    };
    el.addEventListener('pointerup', () => {
      const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
      if (Math.abs(w - W) > 2 || Math.abs(h - (+cfg.panelH || Math.min(innerHeight - 40, 640))) > 2) { if (Math.abs(w - W) > 2) cfg.panelW = w; if (Math.abs(h - (+cfg.panelH || Math.min(innerHeight - 40, 640))) > 2) cfg.panelH = h; save(); }
    });
    place();
    // Keys typed in the panel stay in the panel (OnePacs uses digits, arrows, letters).
    for (const t of ['keydown', 'keyup', 'keypress']) el.addEventListener(t, (e) => e.stopPropagation());
    for (const t of ['wheel', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
    const mk = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };
    const ver = scriptVersion() || '';

    const hd = mk('div', 'prv-hd');
    hd.appendChild(mk('b', '', 'OnePacs helper settings'));
    hd.appendChild(mk('span', 'prv-v', 'v' + ver + frameTag + ' · ' + keyName(cfg.panelHotkey) + ' closes'));
    const x = mk('button', 'prv-x', '✕'); x.type = 'button'; x.title = 'Close'; x.onclick = () => togglePanel();
    hd.appendChild(x);
    hd.addEventListener('pointerdown', (e) => {
      if (e.target === x) return;
      const r0 = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
      const mv = (ev) => { panelPos = { l: Math.round(r0.left + ev.clientX - x0), t: Math.round(r0.top + ev.clientY - y0) }; place(); };
      const up = () => { removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); };
      addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true);
      e.preventDefault();
    });
    el.appendChild(hd);

    if (!active) {
      const b = mk('div', 'prv-body');
      const p = mk('p', 'prv-note', 'Inactive on this page. The viewer page is set to:\n' + cfg.viewerPage); p.style.whiteSpace = 'pre-wrap';
      const go = mk('button', 'prv-btn prv-act', 'This page IS the viewer: use it'); go.type = 'button'; go.onclick = markViewerPage;
      b.appendChild(p); b.appendChild(go); el.appendChild(b);
      mountUi(el); return;
    }

    const pages = navResolve();
    if (!pages.some((p) => p.id === panelTab)) panelTab = 'common';
    const bar = mk('div', 'prv-bar');
    const q = mk('input', 'prv-q'); q.type = 'search'; q.placeholder = 'Search settings (e.g. date, ring, color, monitor)'; q.value = panelQuery;
    q.oninput = () => { panelQuery = q.value; drawTabs(); drawBody(); body.scrollTop = 0; };
    const chg = mk('button', 'prv-chip' + (panelChangedOnly ? ' prv-on' : ''), 'Changed only'); chg.type = 'button'; chg.title = 'Show only the settings that differ from the default';
    chg.onclick = () => { panelChangedOnly = !panelChangedOnly; chg.classList.toggle('prv-on', panelChangedOnly); drawTabs(); drawBody(); body.scrollTop = 0; };
    bar.appendChild(q); bar.appendChild(chg);
    const main = mk('div', 'prv-main');
    const tabs = mk('div', 'prv-nav');
    const body = mk('div', 'prv-body');
    const ft = mk('div', 'prv-ft');
    main.appendChild(tabs); main.appendChild(body);
    el.appendChild(bar); el.appendChild(main); el.appendChild(ft);
    setTimeout(() => { try { if (panelEl === el) q.focus({ preventScroll: true }); } catch (e) {} }, 50);
    const uniq = (list) => { const seen = new Set(); return list.filter((it) => { const id = itemId(it); if (seen.has(id)) return false; seen.add(id); return true; }); };
    const pageItems = (p) => uniq(p.sections.flatMap((s) => s.items));
    const label = (it) => RELABEL[itemId(it)] || it.label;
    // The list the body shows: a page, search results, or "changed only".
    function currentList() {
      const words = panelQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const out = [];
      if (!words.length && !panelChangedOnly) {
        const p = pages.find((x) => x.id === panelTab) || pages[0];
        out.push({ page: p });
        for (const s of p.sections) { out.push({ h: s.t, d: s.d }); out.push(...s.items); }
        return out;
      }
      let wide = false;
      const found = () => {
      const seen = new Set();
      for (const p of pages) {
        if (p.id === 'common') continue;
        for (const s of p.sections) {
          const hits = s.items.filter((it) => {
            if (seen.has(itemId(it))) return false;
            if (panelChangedOnly && !itemChanged(it)) return false;
            const hay = [label(it), it.label, it.help, it.when, s.t, s.d, wide ? p.name + ' ' + NAV_KW[p.id] : ''].join(' ').toLowerCase();
            return words.every((w) => hay.includes(w) || (SYN[w] || []).some((x) => hay.includes(x)));
          });
          if (!hits.length) continue;
          hits.forEach((it) => seen.add(itemId(it)));
          out.push({ h: p.name + ' \u203a ' + (s.t || p.name), d: '' }); out.push(...hits);
        }
      }
      };
      found();
      if (!out.length && words.length) { wide = true; found(); }   // nothing by name: try the pages' topics too
      return out;
    }

    const drawTabs = () => {
      tabs.textContent = '';
      const browsing = !panelQuery.trim() && !panelChangedOnly;
      for (const p of pages) {
        const t = mk('button', 'prv-nv' + (browsing && p.id === panelTab ? ' prv-on' : '')); t.type = 'button'; t.title = p.desc || '';
        t.appendChild(mk('span', 'prv-ic', p.icon || '')); t.appendChild(mk('span', 'prv-nm', p.name));
        const n = p.id === 'common' ? 0 : pageItems(p).filter(itemChanged).length;
        if (n) { const i = mk('i', '', String(n)); i.title = n + ' changed from the default'; t.appendChild(i); }
        t.onclick = () => { panelTab = p.id; panelQuery = ''; q.value = ''; panelChangedOnly = false; chg.classList.remove('prv-on'); drawTabs(); drawBody(); body.scrollTop = 0; };
        tabs.appendChild(t);
      }
    };
    const drawFoot = () => {
      ft.textContent = '';
      const total = uniq(pages.flatMap(pageItems)).filter(itemChanged).length;
      ft.appendChild(mk('span', 'prv-grow', total ? total + ' changed from the default · saved in this browser' : 'All defaults · saved in this browser'));
      const ex = mk('button', 'prv-btn', 'Export…'); ex.type = 'button'; ex.title = 'Save these settings to a file (also copied), to set up another physician or computer'; ex.onclick = exportSettings;
      const im = mk('button', 'prv-btn', 'Import…'); im.type = 'button'; im.title = 'Load settings from an exported file'; im.onclick = importSettings;
      const rs = mk('button', 'prv-btn prv-danger' + (Date.now() < resetArm ? ' prv-arm' : ''), Date.now() < resetArm ? 'Click again to reset' : 'Reset to defaults'); rs.type = 'button';
      rs.title = 'Every setting back to the default. Keeps only what the script learned about the viewer itself (tool icons, which load method works).';
      rs.onclick = () => {
        if (Date.now() < resetArm) { resetArm = 0; resetAll(); return; }
        resetArm = Date.now() + 4000; drawFoot(); setTimeout(() => { if (panelEl === el) drawFoot(); }, 4100);
      };
      ft.appendChild(ex); ft.appendChild(im); ft.appendChild(rs);
    };
    const refreshMarks = () => { drawTabs(); drawFoot(); };

    function drawBody() {
      body.textContent = '';
      const list = currentList();
      if (!list.length) {
        const e = mk('div', 'prv-empty', panelChangedOnly && !panelQuery.trim() ? 'Nothing is changed: every setting is at its default.' : 'No setting matches \u201c' + panelQuery.trim() + '\u201d. Try a simpler word, or pick a page on the left.');
        const tries = mk('div'); for (const w of ['date', 'ring', 'color', 'monitor', 'key', 'prior']) { const b = mk('button', 'prv-chip', w); b.type = 'button'; b.onclick = () => { panelQuery = w; q.value = w; panelChangedOnly = false; chg.classList.remove('prv-on'); drawTabs(); drawBody(); }; tries.appendChild(b); }
        e.appendChild(tries); body.appendChild(e); return;
      }
      for (const it of list) {
        if (it.page) { const ph = mk('div', 'prv-ph'); ph.appendChild(mk('b', '', it.page.name)); if (it.page.desc) ph.appendChild(mk('span', '', it.page.desc)); body.appendChild(ph); continue; }
        if (it.h !== undefined && !it.k && !it.type) { if (it.h) body.appendChild(mk('div', 'prv-sec', it.h)); if (it.d) body.appendChild(mk('div', 'prv-sd', it.d)); continue; }
        const row = mk('div', 'prv-row');
        const lab = mk('div', 'prv-lab');
        const t = mk('span', 'prv-t', label(it)); lab.appendChild(t);
        const sub = mk('span', 'prv-s'); lab.appendChild(sub);
        const ctl = mk('div', 'prv-ctl');
        const rs = mk('button', 'prv-rs', '↺'); rs.type = 'button';
        const setSub = (warn) => {
          sub.textContent = '';
          const parts = [];
          if (it.help) parts.push(it.help);
          if (it.when) parts.push('Applies ' + it.when + '.');
          if (it.type !== 'info' && it.type !== 'action' && itemChanged(it)) parts.push('Default: ' + fmt(it, itemDef(it)) + '.');
          if (it.type === 'key' && it.k && (cfg.opNotes || {})[it.k] && !(itemGet(it) && itemGet(it).key)) parts.push(cfg.opNotes[it.k]);   // v3.87.0: why this key is empty
          sub.textContent = parts.join(' ');
          if (warn) { const w = mk('span', 'prv-w', ' ⚠ Also used by ' + warn + '.'); sub.appendChild(w); }
          sub.style.display = sub.textContent ? '' : 'none';
        };
        const mark = (warn) => { const ch = itemChanged(it); row.classList.toggle('prv-changed', !!ch); t.classList.toggle('prv-ch', !!ch); setSub(warn); refreshMarks(); };
        rs.title = 'Back to the default';
        rs.onclick = () => { itemSet(it, clone(itemDef(it))); drawBody(); refreshMarks(); };
        let draw;
        if (it.type === 'bool') {
          const b = mk('button', 'prv-sw'); b.type = 'button';
          draw = () => b.classList.toggle('prv-on', itemGet(it) !== false && itemGet(it) != null);
          b.onclick = () => { itemSet(it, !(itemGet(it) !== false && itemGet(it) != null)); draw(); mark(); };
          ctl.appendChild(b);
        } else if (it.type === 'num') {
          const w = mk('div', 'prv-num');
          const r = mk('input'); r.type = 'range'; r.min = it.min; r.max = it.max; r.step = it.step;
          const n = mk('input'); n.type = 'number'; n.min = it.min; n.max = it.max; n.step = it.step;
          const u = mk('u', '', it.unit || '');
          draw = () => { const v = +itemGet(it) || 0; r.value = v; n.value = v; };
          const put = (raw) => { let v = Math.round(+raw / it.step) * it.step; if (isNaN(v)) return; v = Math.max(it.min, Math.min(it.max, +v.toFixed(3))); itemSet(it, v); draw(); mark(); };
          r.oninput = () => put(r.value);
          n.onchange = () => put(n.value);
          w.appendChild(r); w.appendChild(n); w.appendChild(u); ctl.appendChild(w);
        } else if (it.type === 'select') {
          const s = mk('select');
          const opts = typeof it.opts === 'function' ? it.opts() : it.opts;
          opts.forEach(([v, l], i) => { const o = mk('option', '', l); o.value = String(i); s.appendChild(o); });
          draw = () => { const cur = itemGet(it); const i = opts.findIndex(([v]) => sameVal(v, cur === undefined ? itemDef(it) : cur)); s.value = String(Math.max(0, i)); };
          s.onchange = () => { itemSet(it, opts[+s.value][0]); mark(); };
          ctl.appendChild(s);
        } else if (it.type === 'color') {
          const c = mk('input'); c.type = 'color';
          draw = () => { c.value = itemGet(it) || itemDef(it); };
          c.oninput = () => { itemSet(it, c.value); mark(); };
          ctl.appendChild(c);
        } else if (it.type === 'key') {
          const kb = mk('button', 'prv-kb'); kb.type = 'button';
          kb.title = 'Click, then press the key or combination.' + (it.allowNone ? ' Backspace = no key.' : '') + ' Escape cancels.';
          const clashOf = () => (it.clash ? it.clash() : keyClash(itemGet(it), it.self));
          draw = () => { kb.textContent = it.show ? it.show() : keyName(itemGet(it)); kb.classList.remove('prv-cap'); };
          kb.onclick = (e) => {
            e.stopPropagation();
            kb.textContent = 'Press a key…'; kb.classList.add('prv-cap');
            captureKey((k) => {
              if (k && (k.key === 'Backspace' || k.key === 'Delete') && !k.ctrlKey && !k.altKey) { if (it.allowNone) itemSet(it, it.k ? { key: '' } : null); }
              else if (k) itemSet(it, it.k === 'panelHotkey' ? Object.assign(k, { key: k.key.length === 1 ? k.key.toUpperCase() : k.key }) : k);
              if (k && it.k && (cfg.opNotes || {})[it.k]) { const nt = Object.assign({}, cfg.opNotes); delete nt[it.k]; cfg.opNotes = nt; save(); }
              draw(); mark(k ? clashOf() : '');
              if (k && it.k && SCRIPT_KEYS.some(([ck]) => ck === it.k)) { OPK.at = 0; setTimeout(opPanelRefresh, 0); }   // v3.87.0: the "Keys set twice" rows follow
              if (it.k === 'panelHotkey') hd.querySelector('.prv-v').textContent = 'v' + ver + frameTag + ' · ' + keyName(cfg.panelHotkey) + ' closes';
            });
          };
          ctl.appendChild(kb);
        } else if (it.type === 'presets') {   // v3.43 W/L presets: up to 8 rows of name / width / level
          row.style.gridTemplateColumns = 'minmax(0,1fr) 18px';
          const box = mk('div', 'prv-presets');
          box.style.cssText = 'grid-column:1 / -1;min-width:0;width:100%;box-sizing:border-box;display:grid;grid-template-columns:minmax(0,1fr) 64px 64px 28px;gap:4px;margin-top:4px;';
          const ist = 'box-sizing:border-box;width:100%;min-width:0;height:26px;padding:2px 6px;background:#2c2c2e;color:#f2f2f7;border:1px solid rgba(255,255,255,.15);border-radius:6px;font:12px system-ui,sans-serif;';
          draw = () => {
            box.textContent = '';
            const list = clone(itemGet(it) || []);
            const put = () => { itemSet(it, list.filter((p) => p.n && +p.ww > 0)); mark(); };
            ['Name', 'Width', 'Level', ''].forEach((h) => { const e = mk('span', '', h); e.style.cssText = 'color:#999;font-size:11px;'; box.appendChild(e); });
            list.forEach((p, i) => {
              const nm = mk('input'); nm.type = 'text'; nm.value = p.n; nm.maxLength = 10; nm.onchange = () => { p.n = nm.value.trim(); put(); };
              const ww = mk('input'); ww.type = 'number'; ww.min = 1; ww.max = 5000; ww.value = p.ww; ww.onchange = () => { p.ww = Math.max(1, Math.min(5000, Math.round(+ww.value) || 1)); put(); };
              const wc = mk('input'); wc.type = 'number'; wc.min = -1500; wc.max = 3000; wc.value = p.wc; wc.onchange = () => { p.wc = Math.max(-1500, Math.min(3000, Math.round(+wc.value) || 0)); put(); };
              const del = mk('button', 'prv-btn', '\u2715'); del.type = 'button'; del.title = 'Remove'; del.onclick = () => { list.splice(i, 1); put(); draw(); };
              [nm, ww, wc].forEach((e) => { e.style.cssText = ist; }); del.style.cssText = 'box-sizing:border-box;min-width:0;width:28px;height:26px;padding:0;margin:0;';
              [nm, ww, wc, del].forEach((e) => box.appendChild(e));
            });
            if (list.length < 8) { const ad = mk('button', 'prv-btn', '+ Add preset'); ad.type = 'button'; ad.style.gridColumn = '1 / -1'; ad.onclick = () => { list.push({ n: 'New', ww: 400, wc: 40 }); put(); draw(); }; box.appendChild(ad); }
          };
          row.appendChild(lab); row.appendChild(rs); row.appendChild(box);
          draw(); mark(); body.appendChild(row);
          continue;
        } else if (it.type === 'hprules') {   // v3.92 hanging protocol manager
          row.style.gridTemplateColumns = 'minmax(0,1fr) 18px';
          const box = mk('div', 'prv-hp');
          row.appendChild(lab); row.appendChild(rs); row.appendChild(box);
          hpEditor(box, mk, (rules) => { itemSet(it, rules); mark(); });
          rs.onclick = () => { itemSet(it, null); hpSel = 0; drawBody(); refreshMarks(); };
          mark(); body.appendChild(row);
          continue;
        } else if (it.type === 'tools') {
          row.style.gridTemplateColumns = '1fr 18px';
          const box = mk('div', 'prv-tools');
          draw = () => {
            box.textContent = '';
            const on = new Set(itemGet(it) || []);
            for (const tool of it.all) {
              const l = mk('label'); const cb = mk('input'); cb.type = 'checkbox'; cb.checked = on.has(tool);
              cb.onchange = () => { const cur = new Set(itemGet(it) || []); if (cb.checked) cur.add(tool); else cur.delete(tool); const list = it.all.filter((x) => cur.has(x)); const min = it.min === undefined ? 2 : it.min; if (list.length < min) { cb.checked = true; toast('Keep at least ' + min + ' tools in the ring.'); return; } itemSet(it, list); mark(); };
              l.appendChild(cb); l.appendChild(document.createTextNode(tool)); box.appendChild(l);
            }
          };
          row.appendChild(lab); row.appendChild(rs); row.appendChild(box);
          draw(); mark(); body.appendChild(row);
          continue;
        } else if (it.type === 'opclash') {   // v3.87.0: a key set for a script function and for an OnePacs function
          const c = it.c, op = c.ops[0];
          row.style.gridTemplateColumns = 'minmax(0,1fr)';
          t.classList.add('prv-w');
          sub.textContent = c.yields ? 'For now OnePacs keeps ' + keyName(c.h) + ', so it does not start ' + c.nm + '.' : 'For now this script uses ' + keyName(c.h) + ', so OnePacs \u201c' + op.name + '\u201d does not get it.';
          const box = mk('div', 'prv-clash');
          const btn = (txt, title, fn) => { const b = mk('button', 'prv-btn', txt); b.type = 'button'; b.title = title; b.onclick = (e) => { e.stopPropagation(); fn(b); }; box.appendChild(b); return b; };
          const done = (r) => { if (r && r.msg) toast(r.msg, 6000); OPK.at = 0; opPanelRefresh(); };
          if (OPK.live && !/^(key|tool):/.test(op.id)) {
            btn('Give \u201c' + op.name + '\u201d another key\u2026', 'Click, then press the new key for ' + op.name + '. It is saved into OnePacs Preferences.', (b) => {
              const txt = b.textContent; b.textContent = 'Press the new key\u2026'; b.classList.add('prv-cap');
              const back = () => { b.textContent = txt; b.classList.remove('prv-cap'); };
              captureKey((k) => { back(); if (!k) return; done(opSetKey(op.id, (k.key === 'Backspace' || k.key === 'Delete') && !k.ctrlKey && !k.altKey ? null : k)); }, back);
            });
            btn('Turn off the key for \u201c' + op.name + '\u201d', op.name + ' will have no key. It is saved into OnePacs Preferences.', () => done(opSetKey(op.id, null)));
            sub.textContent += ' Either choice below is saved into OnePacs Preferences. Or give ' + c.nm + ' another key in the list under this one.';
          } else {
            if (c.yields) btn('Use ' + keyName(c.h) + ' for ' + c.nm, 'The script takes the key in the viewer. OnePacs no longer gets it while the script is on.', () => { cfg.opTake = Object.assign({}, cfg.opTake || {}, { [c.ck]: opKeyId(c.h) }); save(); done(); });
            sub.textContent += ' OnePacs does not show its shortcut list on this page, so its key cannot be changed from here: change it in OnePacs Preferences, or give ' + c.nm + ' another key in the list under this one.';
          }
          sub.style.display = '';
          lab.appendChild(box); row.appendChild(lab); body.appendChild(row);
          continue;
        } else if (it.type === 'info') {
          row.style.gridTemplateColumns = '1fr auto';
          draw = () => { sub.textContent = it.text(); sub.style.display = ''; };
          if (it.action) {
            const b = mk('button', 'prv-btn'); b.type = 'button';
            const lbl = () => (typeof it.action[0] === 'function' ? it.action[0]() : it.action[0]);
            b.textContent = lbl();
            b.onclick = async () => { try { await it.action[1](); } catch (e) {} setTimeout(() => { draw(); b.textContent = lbl(); }, 300); draw(); b.textContent = lbl(); };
            ctl.appendChild(b);
          }
          row.appendChild(lab); row.appendChild(ctl); draw(); body.appendChild(row);
          continue;
        } else if (it.type === 'action') {
          const b = mk('button', 'prv-btn prv-act', label(it)); b.type = 'button';
          b.onclick = () => { try { it.run(); } catch (e) { toast('Failed: ' + e.message, 3000); } };
          body.appendChild(b); b.style.margin = '4px 0';
          continue;
        }
        row.appendChild(lab); row.appendChild(ctl); row.appendChild(rs);
        draw();
        const ch = itemChanged(it); row.classList.toggle('prv-changed', !!ch); t.classList.toggle('prv-ch', !!ch);
        setSub(it.type === 'key' ? (it.clash ? it.clash() : keyClash(itemGet(it), it.self)) : '');
        body.appendChild(row);
      }
      if (panelTab === 'keys' && !panelQuery.trim() && !panelChangedOnly) body.appendChild(mk('p', 'prv-note', 'A key of this script is taken by the script in the viewer only (never in the reporting window). A key changed under \u201cYour OnePacs shortcuts\u201d is saved into OnePacs Preferences. ⚠ marks a key OnePacs, Chrome or another setting already uses.'));
    }
    drawTabs(); drawBody(); drawFoot();
    mountUi(el);
    if (panelScrollKeep != null) { const st = panelScrollKeep; panelScrollKeep = null; try { body.scrollTop = st; } catch (e) {} }   // v3.87.0: redrawn in place
  }
  // v3.92: the Hanging protocols editor (rule list, then the picked rule's details).
  let hpSel = 0;
  function hpNow() {
    // What the open study is, and which rule fits it (for "This study" in the editor).
    try {
      const st = openCurrentStudy(); if (!st) return null;
      const sets = openSetsOf(st); const mods = openModsOf(st, sets);
      if (!mods.size && !sets.length) return null;
      return { mods, text: hpStudyText(st, sets), desc: String(openDsAttr(st, 'studyDescription') || openDsAttr(st, 'StudyDescription') || '') };
    } catch (e) { return null; }
  }
  function hpEditor(box, mk, commit) {
    let rules = hpRules();
    if (hpSel >= rules.length) hpSel = 0;
    const save = (redraw) => { commit(rules.map(({ fb, ...r }) => r)); if (redraw !== false) draw(); };
    const layName = (k) => { if (k === 'off') return 'OnePacs\u2019s layout'; if (k === 'split') return 'Split'; const L = hpLay(k); return L.rows + ' \u00d7 ' + L.cols; };
    const mini = (k) => {
      const L = hpLay(k);
      if (!L) return mk('i', 'prv-hpmini prv-off', 'auto');
      const m = mk('div', 'prv-hpmini');
      m.style.gridTemplateColumns = 'repeat(' + L.cols + ',1fr)';
      if (L.split) { m.style.gridTemplateColumns = '1fr 1fr 1fr'; m.style.gridTemplateRows = '1fr 1fr'; for (let j = 0; j < 3; j++) { const c = mk('i'); if (j) c.style.gridRow = '1 / span 2'; else c.style.gridRow = '1 / span 2'; m.appendChild(c); } m.firstChild.style.gridRow = '1'; m.appendChild(mk('i')); m.lastChild.style.gridColumn = '1'; return m; }
      for (let j = 0; j < L.rows * L.cols; j++) m.appendChild(mk('i'));
      return m;
    };
    function draw() {
      box.textContent = '';
      // --- the rule list
      rules.forEach((r, i) => {
        const row = mk('div', 'prv-hpr' + (i === hpSel ? ' prv-on' : ''));
        const nm = mk('div', 'prv-hpn');
        nm.appendChild(document.createTextNode(r.name));
        const ws = hpWords(r.words);
        nm.appendChild(mk('span', '', r.fb ? 'Every study no rule above fits \u00b7 ' + layName(r.lay) : ((r.mods.length ? r.mods.join(', ') : 'Any modality') + (ws.length ? ' \u00b7 words: ' + ws.join(', ') : '') + ' \u00b7 ' + layName(r.lay))));
        row.appendChild(mk('span', '', r.fb ? '\ud83d\udd12' : (i + 1) + '.'));
        row.appendChild(nm); row.appendChild(mini(r.lay));
        if (!r.fb) {
          const up = mk('button', 'prv-hpb', '\u25b2'); up.type = 'button'; up.title = 'Move up (checked earlier)'; up.disabled = i === 0;
          const dn = mk('button', 'prv-hpb', '\u25bc'); dn.type = 'button'; dn.title = 'Move down'; dn.disabled = i >= rules.length - 2;
          const del = mk('button', 'prv-hpb', '\u2715'); del.type = 'button'; del.title = 'Delete this rule';
          up.onclick = (e) => { e.stopPropagation(); [rules[i - 1], rules[i]] = [rules[i], rules[i - 1]]; hpSel = i - 1; save(); };
          dn.onclick = (e) => { e.stopPropagation(); [rules[i + 1], rules[i]] = [rules[i], rules[i + 1]]; hpSel = i + 1; save(); };
          del.onclick = (e) => { e.stopPropagation(); rules.splice(i, 1); hpSel = Math.max(0, Math.min(hpSel, rules.length - 1)); save(); };
          row.appendChild(up); row.appendChild(dn); row.appendChild(del);
        }
        row.onclick = () => { hpSel = i; draw(); };
        box.appendChild(row);
      });
      const bar = mk('div', 'prv-hpbar');
      const add = mk('button', 'prv-btn', '+ New rule'); add.type = 'button'; add.title = 'A new rule above \u201cEverything else\u201d';
      add.onclick = () => { const now = hpNow(); const mods = now ? [...now.mods].filter((m) => HP_MODS.includes(m)).slice(0, 2) : []; rules.splice(rules.length - 1, 0, hpNormRule({ name: mods.length ? mods.join(' and ') + ' (new)' : 'New rule', mods: mods.length ? mods : ['CT'], lay: '2x2' }, false)); hpSel = rules.length - 2; save(); };
      const dup = mk('button', 'prv-btn', 'Copy this rule'); dup.type = 'button';
      dup.onclick = () => { const r = rules[hpSel]; const c = hpNormRule(Object.assign({}, r, { name: r.name + ' (copy)', mods: r.fb ? [] : r.mods }), false); rules.splice(Math.min(hpSel, rules.length - 1), 0, c); save(); };
      bar.appendChild(add); bar.appendChild(dup);
      box.appendChild(bar);
      // --- this study
      const now = hpNow();
      const nowEl = mk('div', 'prv-hpnow');
      if (now) {
        const r = hpMatch(now.mods, now.text, rules);
        nowEl.appendChild(document.createTextNode('This study (' + [...now.mods].join('/') + (now.desc ? ' \u00b7 ' + now.desc : '') + ') fits '));
        nowEl.appendChild(mk('b', '', r.name)); nowEl.appendChild(document.createTextNode('. '));
        const ap = mk('button', 'prv-btn', 'Apply to this study now'); ap.type = 'button'; ap.style.marginLeft = '4px';
        ap.onclick = () => { openSince = Date.now(); openApply('by hand').then((x) => toast(x, 4000)); };
        nowEl.appendChild(ap);
      } else nowEl.textContent = 'Open a study to see which rule fits it.';
      box.appendChild(nowEl);
      // --- the picked rule
      const r = rules[hpSel];
      const ed = mk('div', 'prv-hped');
      const lbl = (t) => ed.appendChild(mk('div', 'prv-hpl', t));
      lbl('RULE NAME');
      const nm = mk('input'); nm.type = 'text'; nm.value = r.name; nm.maxLength = 60;
      nm.onchange = () => { r.name = nm.value.trim() || (r.fb ? 'Everything else' : 'Rule'); save(); };
      ed.appendChild(nm);
      if (!r.fb) {
        lbl('FITS STUDIES WITH');
        const chips = mk('div', 'prv-hpchips');
        const allMods = [...new Set(HP_MODS.concat(r.mods))];
        for (const m of allMods) {
          const c = mk('button', 'prv-chip' + (r.mods.includes(m) ? ' prv-on' : ''), m); c.type = 'button';
          c.onclick = () => { r.mods = r.mods.includes(m) ? r.mods.filter((x) => x !== m) : r.mods.concat(m); save(); };
          chips.appendChild(c);
        }
        ed.appendChild(chips);
        const wd = mk('input'); wd.type = 'text'; wd.value = r.words; wd.maxLength = 200;
        wd.placeholder = 'Body part or study description words, with commas (optional): brain, spine, chest';
        wd.onchange = () => { r.words = wd.value; save(); };
        ed.appendChild(wd);
        ed.appendChild(mk('div', 'prv-hpnow', (r.mods.length ? 'Any of ' + r.mods.join(', ') : 'Any modality') + (hpWords(r.words).length ? ', and the description or body part has ' + hpWords(r.words).join(' or ') : '') + '.'));
      } else ed.appendChild(mk('div', 'prv-hpnow', 'This rule is always last and fits every study the rules above don\u2019t.'));
      // layout
      lbl('LAYOUT');
      const lay = mk('div', 'prv-hplay');
      const grid = mk('div', 'prv-hpgrid');
      const L = hpLay(r.lay);
      for (let y = 1; y <= 4; y++) for (let x = 1; x <= 4; x++) {
        const c = mk('i', L && !L.split && y <= L.rows && x <= L.cols ? 'prv-on' : '');
        c.title = y + ' row' + (y > 1 ? 's' : '') + ' \u00d7 ' + x + ' across';
        c.onmouseenter = () => { for (const o of grid.children) o.classList.toggle('prv-hov', +o.dataset.y <= y && +o.dataset.x <= x); };
        c.dataset.y = y; c.dataset.x = x;
        c.onclick = () => { r.lay = y + 'x' + x; save(); };
        grid.appendChild(c);
      }
      grid.onmouseleave = () => { for (const o of grid.children) o.classList.remove('prv-hov'); };
      lay.appendChild(grid);
      const lt = mk('div', 'prv-hplayt');
      lt.appendChild(mk('div', '', L ? (L.split ? 'Split: left column stacked, right half as two tall columns' : L.rows + ' row' + (L.rows > 1 ? 's' : '') + ' \u00d7 ' + L.cols + ' across (' + (L.rows * L.cols) + ' pane' + (L.rows * L.cols > 1 ? 's' : '') + ')') : 'OnePacs picks the layout and its own series.'));
      if (L && !L.split && L.cols >= 4 && L.cols % 2 === 0) lt.appendChild(mk('div', 'prv-hpmon', 'Viewer across two monitors: each gets ' + L.rows + ' \u00d7 ' + (L.cols / 2) + '.'));
      const chipRow = mk('div', 'prv-hpchips');
      const sp = mk('button', 'prv-chip' + (r.lay === 'split' ? ' prv-on' : ''), 'Split'); sp.type = 'button'; sp.onclick = () => { r.lay = 'split'; save(); };
      const off = mk('button', 'prv-chip' + (r.lay === 'off' ? ' prv-on' : ''), 'Leave OnePacs\u2019s layout'); off.type = 'button'; off.onclick = () => { r.lay = 'off'; save(); };
      chipRow.appendChild(sp); chipRow.appendChild(off); lt.appendChild(chipRow);
      lay.appendChild(lt);
      ed.appendChild(lay);
      // panes
      if (L) {
        lbl('WHAT GOES IN EACH PANE');
        const n = L.rows * L.cols;
        const pg = mk('div', 'prv-hppanes');
        if (L.split) { pg.style.gridTemplateColumns = 'repeat(3,minmax(0,1fr))'; }
        else pg.style.gridTemplateColumns = 'repeat(' + L.cols + ',minmax(0,1fr))';
        const half = !L.split && L.cols >= 4 && L.cols % 2 === 0 ? L.cols / 2 : 0;
        for (let i = 0; i < n; i++) {
          const cell = mk('div', 'prv-hppane' + (half && i % L.cols === half - 1 ? ' prv-hpdiv' : ''));
          if (L.split) { if (i === 0) cell.style.gridColumn = '1'; else if (i === 2) { cell.style.gridColumn = '1'; cell.style.gridRow = '2'; } else { cell.style.gridColumn = i === 1 ? '2' : '3'; cell.style.gridRow = '1 / span 2'; } }
          cell.appendChild(mk('span', '', 'Pane ' + (i + 1)));
          const cur = r.panes[i] || 'auto';
          const s = mk('select');
          for (const [k, t] of HP_PICKS) { const o = mk('option', '', t); o.value = k; s.appendChild(o); }
          s.value = /^name:/.test(cur) ? 'name' : cur;
          s.onchange = () => { while (r.panes.length < n) r.panes.push('auto'); r.panes[i] = s.value === 'name' ? 'name:' : s.value; save(); };
          cell.appendChild(s);
          if (/^name:/.test(cur)) {
            const w = mk('input'); w.type = 'text'; w.value = cur.slice(5); w.placeholder = 'e.g. FLAIR, DWI'; w.title = 'The first series whose name has any of these words (commas between words)';
            w.onchange = () => { while (r.panes.length < n) r.panes.push('auto'); r.panes[i] = 'name:' + w.value.trim(); save(false); };
            cell.appendChild(w);
          }
          pg.appendChild(cell);
        }
        ed.appendChild(pg);
        if (r.panes.length > n && r.panes.slice(n).some((p) => p !== 'auto')) ed.appendChild(mk('div', 'prv-hpnow', 'Picks for panes ' + (n + 1) + '\u2013' + r.panes.length + ' are kept in case you make the layout bigger again.'));
        const fl = mk('div', 'prv-hpfill');
        const ft = mk('div', '', 'If the series for a pane isn\u2019t in the study, use the next unused series');
        ft.appendChild(mk('span', '', 'Off: leave that pane empty. Series go in the series window\u2019s order (Align views and your drag order).'));
        const sw = mk('button', 'prv-sw' + (r.fill ? ' prv-on' : '')); sw.type = 'button';
        sw.onclick = () => { r.fill = !r.fill; save(); };
        fl.appendChild(ft); fl.appendChild(sw);
        ed.appendChild(fl);
      }
      box.appendChild(ed);
    }
    draw();
  }
  function fmt(it, v) {
    if (it.type === 'bool') return v === false || v == null ? 'off' : 'on';
    if (it.type === 'key') return keyName(v);
    if (it.type === 'num') return v + (it.unit ? ' ' + it.unit : '');
    if (it.type === 'select') { const opts = typeof it.opts === 'function' ? it.opts() : it.opts; const o = opts.find(([x]) => sameVal(x, v)); return o ? o[1] : String(v); }
    if (it.type === 'tools') return (v || []).length + ' tools';
    if (it.type === 'presets') return (v || []).map((p) => p.n).join(', ') || 'none';
    if (it.type === 'hprules') return Array.isArray(v) && v.length ? v.length + ' rules' : 'CT/MR/PET/NM and everything else, from the old layout settings';
    return String(v);
  }
  // Re-apply everything the open viewer shows (after import or reset).
  function liveApplyAll(prevLayout) {
    try {
      if (prevLayout && !cfg.customLayout) { stopEvery(layoutTimer); removeLayout(); }
      else if (cfg.customLayout) { removeLayout(); startLayoutWatch(); }
    } catch (e) {}
    refreshPanes(); swRefresh(); swAside();
    try { swBadgeUpdate(); } catch (e) {}
    try { flipBadges(); } catch (e) {}
  }
  // Learned facts about the viewer itself, not choices: kept by Reset.
  const RESET_KEEP = ['lastLeftTool', 'panelW', 'panelH', 'icons', 'iconsVer', 'iconTint', 'paletteSel', 'swHow', 'swExpandHow', 'swPos', 'swFloatPos', 'swOn', 'wlScope31'];
  function resetAll() {
    try { cfgPull(); } catch (e) {}   // v3.88.0: keep what Reset keeps from the latest saved copy
    const prevLayout = !!cfg.customLayout;
    const keep = {}; for (const k of RESET_KEEP) if (k in cfg) keep[k] = cfg[k];
    for (const k of Object.keys(cfg)) delete cfg[k];
    Object.assign(cfg, clone(DEFAULTS), keep);
    for (const f of MIGRATION_FLAGS) cfg[f] = true;   // v3.86.0: the defaults already include every one-time move
    saveAll();
    liveApplyAll(prevLayout);
    toast('All settings are back to the defaults.', 2500);
    if (panelEl) { togglePanel(); togglePanel(); }
  }

  // --- Settings backup -------------------------------------------------------
  //   Export: downloads onepacs-helper-settings-<date>.json and copies the same
  //   text. Import: pick that file (or paste the text). Only this script's own
  //   settings are in it: no patient data, no study ids. Copied icons are left out
  //   (they are re-copied from the tool row).
  //   v3.86.0: the two per-study lists (flipSeries: study ids whose scrolling is reversed;
  //   swOrders: series order by study date and description) were in the file until now, so
  //   the "no study ids" above was not true. They are working notes about single studies,
  //   not settings: they are no longer exported, and are skipped when an older file is imported.
  const BACKUP_SKIP = new Set(['icons', 'iconsVer', 'iconTint', 'swHow', 'swExpandHow', 'flipSeries', 'swOrders', 'opSeen', 'opFollowed', 'opNotes', 'opYieldHints', 'opTake']);   // v3.87.0: what was seen of one user's OnePacs keys is not a setting
  function exportSettings() {
    const out = { app: 'onepacs-pan-revert', version: scriptVersion() || '', saved: new Date().toISOString(), settings: {} };
    for (const k of Object.keys(cfg)) if (!BACKUP_SKIP.has(k)) out.settings[k] = cfg[k];
    const text = JSON.stringify(out, null, 1);
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = 'onepacs-helper-settings-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    } catch (e) {}
    copyText(text, 'Settings saved to Downloads (and copied).', 2500, 'Settings saved to Downloads. (Not copied: Chrome blocked the clipboard.)');
  }
  // v3.23: every key is checked against the defaults before anything is applied;
  // unknown keys and wrong types are skipped and counted. Applied live.
  const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
  function applyBackup(text) {
    let o; try { o = JSON.parse(text); } catch (e) { toast('That isn\u2019t a settings file.', 2500); return; }
    const st = o && o.app === 'onepacs-pan-revert' && o.settings ? o.settings : null;
    if (!st || typeof st !== 'object' || Array.isArray(st)) { toast('That isn\u2019t a settings file.', 2500); return; }
    try { cfgPull(); } catch (e) {}   // v3.88.0: start from the latest saved copy
    const prevLayout = !!cfg.customLayout;
    let ok = 0, skipped = 0;
    for (const k of Object.keys(st)) {
      if (BACKUP_SKIP.has(k)) continue;
      const ref = k in DEFAULTS ? DEFAULTS[k] : cfg[k];
      if (!(k in DEFAULTS) && !(k in cfg)) { skipped++; continue; }
      const a = typeOf(ref), b = typeOf(st[k]);
      const fits = a === b || ref === null || ref === undefined || (b === 'null' && (a === 'object' || a === 'array'));
      if (!fits) { skipped++; continue; }
      cfg[k] = st[k]; ok++;
    }
    // v3.86.0: a file saved by an older version has none of the one-time moves made since (e.g. Auto
    // W/L still on E, which is Ellipse in OnePacs). The moves that are newer than the file, and that
    // the file doesn't carry, are run on it. A file that doesn't say which version saved it is
    // taken as it is, as before.
    const fv = typeof o.version === 'string' && /^\d+(\.\d+){1,2}$/.test(o.version) ? o.version : '';
    if (fv) {
      const rerun = MIGRATION_FLAGS.filter((f) => !(f in st) && verLt(fv, MIGRATIONS[f]));
      if (rerun.length) { for (const f of rerun) delete cfg[f]; try { migrateCfg(); } catch (e) {} }
    }
    delete cfg.opFollowed;   // v3.87.0: the tool keys are taken again from this user's own OnePacs list, not from the file
    // Numbers outside what the panel allows are pulled back into range.
    for (const g of SETTINGS) for (const it of g.items) if (it.type === 'num' && it.k && typeof cfg[it.k] === 'number') cfg[it.k] = Math.max(it.min, Math.min(it.max, cfg[it.k]));
    saveAll();
    liveApplyAll(prevLayout);
    toast('Settings imported: ' + ok + ' applied' + (skipped ? ', ' + skipped + ' skipped (unknown or wrong type)' : '') + (o.version ? '\nFrom v' + o.version + '.' : '') + '\nWindow placement settings apply the next time a window opens.', 4500);
    if (panelEl) { togglePanel(); togglePanel(); }
  }
  function importSettings() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json,text/plain';
    inp.style.display = 'none';
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0]; inp.remove();
      if (!f) return;
      f.text().then(applyBackup);
    });
    document.body.appendChild(inp);
    inp.click();
  }

  // Backup way to open the panel: in the F12 console type
  //   dispatchEvent(new Event('pan-revert-setup'))
  window.addEventListener('pan-revert-setup', () => togglePanel());

  window.addEventListener('keydown', (e) => {
    if (capturingKey) return;
    const h = cfg.panelHotkey;
    if (!h || !h.key || (e.key || '').toLowerCase() !== String(h.key).toLowerCase()) return;
    if (!!e.ctrlKey !== !!h.ctrlKey || !!e.altKey !== !!h.altKey || !!e.shiftKey !== !!h.shiftKey) return;
    e.preventDefault(); e.stopImmediatePropagation();
    togglePanel();
  }, true);


  // ---------------------------------------------------------------------------
  // Tool icons for the ring, copied from the WebViewer's own tool row.
  //   We read how each icon is drawn (image, SVG, icon-font glyph or background
  //   image) and redraw it in the ring, so it matches the viewer exactly. The
  //   description is saved, so icons show even before the tool row is opened.
  // ---------------------------------------------------------------------------
  const stripQuotes = (c) => (c && c !== 'none' && c !== 'normal' && /^["'].*["']$/.test(c) ? c.slice(1, -1) : '');

  function iconDescriptor(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.tagName === 'IMG' && el.src) return { t: 'img', src: el.src };
    if (el.tagName.toLowerCase() === 'svg') { svgTint = ''; const html = svgWithStyles(el).slice(0, 30000); return { t: 'svg', html, color: getComputedStyle(el).color, tint: svgTint || getComputedStyle(el).color }; }
    for (const pseudo of ['::before', '::after']) {
      const cs = getComputedStyle(el, pseudo);
      const m = /url\(["']?(.*?)["']?\)/.exec(cs.content || '');
      if (m) return { t: 'img', src: m[1] };
      const ch = stripQuotes(cs.content);
      if (ch && ch.trim()) return { t: 'font', ch, family: cs.fontFamily, weight: cs.fontWeight, style: cs.fontStyle, size: parseFloat(cs.fontSize) || 20, color: cs.color, tint: cs.color };
    }
    const cs = getComputedStyle(el);
    if (cs.backgroundImage && cs.backgroundImage !== 'none' && !/gradient/.test(cs.backgroundImage)) {
      return { t: 'bg', image: cs.backgroundImage, size: cs.backgroundSize, position: cs.backgroundPosition, repeat: cs.backgroundRepeat, w: el.offsetWidth || parseFloat(cs.width) || 24, h: el.offsetHeight || parseFloat(cs.height) || 24 };
    }
    // Icon font where the glyph is the element's own text (e.g. Material Icons ligatures).
    const own = ownText(el);
    if (own && !TOOL_NAMES.test(own) && own.length <= 30 && /icon|material|fa-|glyph/i.test(el.className + ' ' + cs.fontFamily)) {
      return { t: 'font', ch: own, family: cs.fontFamily, weight: cs.fontWeight, style: cs.fontStyle, size: parseFloat(cs.fontSize) || 20, color: cs.color, liga: true };
    }
    return null;
  }

  // OnePacs colours its SVG icons from its own stylesheet (stroke/fill set on the
  // toolbar), which doesn't reach a copy in the ring, so stroked icons (Zoom, Pan,
  // Length, Arrow, Angle…) came out blank or half drawn. Bake the computed paint
  // into the copy; any real colour becomes currentColor so the ring can recolour it.
  let svgTint = '';
  function svgWithStyles(svg) {
    const copy = svg.cloneNode(true);
    const src = [svg, ...svg.querySelectorAll('*')], dst = [copy, ...copy.querySelectorAll('*')];
    const paint = (v) => { const none = !v || v === 'none' || /rgba\([^)]*,\s*0\)$/.test(v) || v === 'transparent'; if (none) return 'none'; if (/^url\(/.test(v)) return v; if (!svgTint) svgTint = v; return 'currentColor'; };
    src.forEach((n, i) => {
      const d = dst[i]; if (!d || !d.setAttribute) return;
      const tag = n.tagName.toLowerCase();
      if (/^(title|desc|defs|symbol|lineargradient|radialgradient|stop|clippath|mask)$/.test(tag)) return;
      let cs; try { cs = getComputedStyle(n); } catch (e) { return; }
      d.removeAttribute('class');
      d.setAttribute('fill', paint(cs.fill));
      d.setAttribute('stroke', paint(cs.stroke));
      for (const k of ['stroke-width', 'stroke-linecap', 'stroke-linejoin', 'fill-rule', 'opacity', 'fill-opacity', 'stroke-opacity']) {
        const v = cs.getPropertyValue(k); if (v) d.setAttribute(k, v.trim());
      }
      if (cs.display === 'none') d.setAttribute('display', 'none');
      if (tag === 'use') {                                   // make the sprite link absolute
        const h = n.getAttribute('href') || n.getAttribute('xlink:href');
        if (h) { try { const abs = new URL(h, location.href).href; d.setAttribute('href', abs); d.setAttribute('xlink:href', abs); } catch (e) {} }
      }
    });
    // Show the whole drawing: OnePacs lets some icons spill past their box (Freehand,
    // Angle), which our ring would clip. Grow the viewBox to cover what is drawn.
    try {
      const b = svg.getBBox();
      const vb = (copy.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
      if (b.width && b.height) {
        let [x, y, w2, h2] = vb.length === 4 && vb.every((v) => !isNaN(v)) ? vb : [b.x, b.y, b.width, b.height];
        const sw = parseFloat(getComputedStyle(svg).strokeWidth) || 0;
        const x1 = Math.min(x, b.x - sw), y1 = Math.min(y, b.y - sw), x2 = Math.max(x + w2, b.x + b.width + sw), y2 = Math.max(y + h2, b.y + b.height + sw);
        const side = Math.max(x2 - x1, y2 - y1), cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
        copy.setAttribute('viewBox', [cx - side / 2, cy - side / 2, side, side].map((v) => +v.toFixed(2)).join(' '));
      }
    } catch (e) {}
    copy.setAttribute('overflow', 'visible');
    copy.removeAttribute('style');
    return copy.outerHTML;
  }

  // From a tool's text label, find the icon drawn next to it (same tool button).
  function iconForLabel(textEl, name) {
    let box = textEl;
    for (let i = 0; i < 4 && box && box !== document.body; i++, box = box.parentElement) {
      const t = (box.textContent || '').replace(/[▾▴▼▲]/g, '').trim();
      if (t.toLowerCase() !== name.toLowerCase()) break;          // climbed into a neighbour's button
      const nodes = [box, ...box.querySelectorAll('*')].filter((n) => n !== textEl && !n.contains(textEl));
      for (const n of nodes) { const d = iconDescriptor(n); if (d) return d; }
      const d = iconDescriptor(textEl); if (d) return d;           // glyph drawn on the label itself
    }
    return null;
  }

  let harvestTimer = null;
  function harvestIcons() {
    try {
      const row = labelEls();
      const found = {};
      for (const el of document.body.querySelectorAll('*')) {
        if (row.includes(el) || el.closest('[data-pan-revert-ui]')) continue;
        const t = ownText(el);
        if (!t || t.length > 20) continue;
        const name = cfg.radialTools.find((n) => n.toLowerCase() === t.toLowerCase());
        if (!name || found[name]) continue;
        const d = iconForLabel(el, name);
        if (d) found[name] = d;
      }
      const before = JSON.stringify(cfg.icons || {}) + cfg.iconTint;
      cfg.icons = Object.assign({}, cfg.icons || {}, found);
      // OnePacs tints its tool icons (light blue): use the colour most of them share.
      const n = {};
      for (const d of Object.values(cfg.icons)) if (d && d.tint && !/^rgba?\(\s*(255,\s*255,\s*255|0,\s*0,\s*0)\b/.test(d.tint)) n[d.tint] = (n[d.tint] || 0) + 1;
      const top = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
      if (top) cfg.iconTint = top;
      if (JSON.stringify(cfg.icons) + cfg.iconTint !== before) { save(); log('icons copied: ' + Object.keys(found).join(', ')); }
    } catch (e) { log('icon copy failed: ' + e.message); }
  }
  const harvestSoon = (ms = 300) => { clearTimeout(harvestTimer); harvestTimer = setTimeout(harvestIcons, ms); };

  function renderIcon(d, px = 24) {
    if (!d) return null;
    const box = document.createElement('span');
    box.style.cssText = `display:flex;align-items:center;justify-content:center;width:${px}px;height:${px}px;margin:0 auto 2px;pointer-events:none;overflow:hidden;`;
    if (d.t === 'img') {
      const img = document.createElement('img');
      img.src = d.src; img.alt = '';
      img.style.cssText = `max-width:${px}px;max-height:${px}px;`;
      img.onerror = () => box.remove();
      box.appendChild(img);
    } else if (d.t === 'svg') {
      const tpl = document.createElement('template');
      tpl.innerHTML = d.html;
      const svg = tpl.content.firstElementChild;
      if (!svg) return null;
      svg.setAttribute('width', px); svg.setAttribute('height', px);
      svg.style.color = 'inherit';   // follow the ring's colours (readable on the highlighted button)
      box.appendChild(svg);
    } else if (d.t === 'font') {
      const s = document.createElement('span');
      s.textContent = d.ch;
      s.style.cssText = `font-family:${d.family};font-weight:${d.weight};font-style:${d.style};font-size:${Math.min(Math.max(d.size, 16), px)}px;` +
        `line-height:1;color:inherit;${d.liga ? 'font-feature-settings:"liga";' : ''}`;
      box.appendChild(s);
    } else if (d.t === 'bg') {
      const s = document.createElement('span');
      const scale = Math.min(1, px / Math.max(d.w, d.h));
      s.style.cssText = `display:block;width:${d.w}px;height:${d.h}px;background-image:${d.image};background-size:${d.size};` +
        `background-position:${d.position};background-repeat:${d.repeat};transform:scale(${scale});flex:none;`;
      box.appendChild(s);
    } else return null;
    return box;
  }

  // ---------------------------------------------------------------------------
  // Right-click radial tool menu
  //   A right click WITHOUT dragging on an image opens a ring of tools around the
  //   cursor. Right-DRAG still goes to OnePacs (e.g. Zoom) untouched. Picking a tool
  //   sets it on the LEFT mouse button: by hotkey if one is configured (P for Pan),
  //   otherwise through the toolbar's left-button dropdown, which is then closed.
  // ---------------------------------------------------------------------------
  let radialEl = null, rDown = null, radialBusy = false, suppressMenuUntil = 0;

  function closeRadial() { if (radialEl) { radialEl.remove(); radialEl = null; } try { impRingGone(); } catch (e) {} }

  // Hide the tool row while the script uses it, so switching is invisible.
  // We remember where each button's row lives after the first use; until then a
  // watcher hides the row as soon as it appears.
  let hideStyle = null, hideObs = null;
  const hidden = new Set();
  // v3.79.3: drop a tool-row selector learned from a OnePacs dialog (select2 / modal).
  try { const ps = cfg.paletteSel || {}; let bad = false; for (const k of Object.keys(ps)) if (/select2|modal|dialog/i.test(ps[k] || '')) { delete ps[k]; bad = true; } if (bad) save(); } catch (e) {}
  function rememberPalette(side) {
    const items = paletteItems().filter((e) => !labelEls().includes(e));
    if (items.length < 3) return;
    const box = commonAncestor(items);
    if (!box || box === document.body || labelEls().some((l) => box.contains(l))) return;
    const sel = selectorFor(box);
    try { if (document.querySelectorAll(sel).length > 2) return; } catch (e) { return; }   // too generic to hide safely
    cfg.paletteSel = Object.assign({}, cfg.paletteSel || {});
    if (cfg.paletteSel[side] !== sel) { cfg.paletteSel[side] = sel; save(); }
  }
  function hidePalette(on, side) {
    if (on) {
      if (!cfg.hideToolRow) return;
      const sels = Object.values(cfg.paletteSel || {}).filter(Boolean);
      if (sels.length && !hideStyle) {
        hideStyle = document.createElement('style');
        hideStyle.textContent = sels.map((x) => x + '{opacity:0 !important;transition:none !important;animation:none !important;}').join('\n');
        document.head.appendChild(hideStyle);
      }
      if (!hideObs) {
        hideObs = new MutationObserver((list) => {
          for (const m of list) {
            const nodes = m.type === 'childList' ? [...m.addedNodes] : [m.target];
            for (const n of nodes) {
              if (n.nodeType !== 1 || n.closest('[data-pan-revert-ui]') || inDialog(n) || labelEls().some((l) => n.contains(l))) continue;
              // A container of several tool names = the tool row. Never hide a single item.
              let count = 0;
              for (const e of n.querySelectorAll('*')) { const t = ownText(e); if (t && TOOL_NAMES.test(t) && ++count >= 3) break; }
              if (count >= 3 && !hidden.has(n)) { hidden.add(n); n.style.setProperty('opacity', '0', 'important'); }
            }
          }
        });
        hideObs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
        const me = hideObs; setTimeout(() => { if (hideObs === me) { hideObs.disconnect(); hideObs = null; } }, 5000);   // v3.19 safety
      }
    } else {
      if (hideObs) { hideObs.disconnect(); hideObs = null; }
      // Put things back after the row has closed, so it never flashes.
      setTimeout(() => {
        if (hideStyle) { hideStyle.remove(); hideStyle = null; }
        hidden.forEach((n) => n.style.removeProperty('opacity')); hidden.clear();
      }, 60);
    }
  }

  function paletteItem(name) {
    return paletteItems().find((e) => !labelEls().includes(e) && ownText(e).toLowerCase() === name.toLowerCase()) || null;
  }

  // side 0 = left mouse button, 1 = right mouse button.
  async function selectTool(name, side = 0, quiet = false) {
    if (!onViewerPage() || radialBusy) return false;
    const btn = side === 1 ? 'Right' : 'Left';
    if (side === 1 && !cfg.rightTools.some((t) => t.toLowerCase() === name.toLowerCase())) {
      toast(name + ' is not available on the right button.\nRight button: ' + cfg.rightTools.join(', '), 2500);
      return false;
    }
    const same = () => (readTool(side) || '').toLowerCase() === name.toLowerCase();
    if (same()) { if (paletteOpen()) closeDropdown(); return true; }
    radialBusy = true; replaying = true;
    let ok = false;
    try {
      const hk = side === 0 ? (cfg.toolHotkeys || {})[name] : null;
      const t0 = performance.now();
      if (hk) {
        ok = await fireToolKey(hk, name, same, 200);
      }
      // v3.91.0: a tool key pressed meanwhile wins over a switch the script started (never undo it with toolbar clicks).
      if (!ok && side === 0 && quiet && userToolKeyAt > t0) { KR.gaveUp++; krNote('switch to ' + name + ' gave way to a tool key'); return false; }
      if (!ok) {
        const lbl = side === 1 ? rightLabelEl() : leftLabelEl();
        if (!lbl) { toast('Tool menu: could not find the ' + btn.toLowerCase() + '-button tool box in the toolbar.', 3000); return false; }
        // Open this button's tool row (closing the other button's row first if it's open).
        if (paletteOpen() && paletteSide() !== side) { await closeDropdown(); }
        let item = paletteOpen() ? paletteItem(name) : null;
        hidePalette(true, side);                     // switch out of sight
        if (!item) { fireClick(clickableAncestor(lbl), 0); item = await waitFor(() => paletteItem(name), 1000); }
        if (!item) { toast('Tool menu: "' + name + '" is not in the ' + btn.toLowerCase() + '-button tool row.', 3000); return false; }
        if (cfg.radialIcons) harvestIcons();
        rememberPalette(side);
        fireClick(clickableAncestor(item), 0);
        ok = !!(await waitFor(same, 300));
      }
      if (cfg.closeDropdown) await closeDropdown();
    } finally { replaying = false; radialBusy = false; hidePalette(false); }
    if (side === 0) armedFallback = returnRe().test(name);
    if (cfg.showToast && !(quiet && ok)) toast(ok ? btn + ' click: ' + name : 'Tool menu: ' + btn.toLowerCase() + ' button shows "' + (readTool(side) || '?') + '"', ok ? 700 : 3000);
    return ok;
  }

  // v3.43 ring: measuring tools on an arc above, W/L preset circle below, rarely used tools
  // in "More ▾", and the mouse-button assignment in its own 🖱 menu (left/right per tool).
  // Picking a tool in the ring always sets the LEFT button (the radiologist, 2026-12-16: the ring is for
  // quick functions; the mouse-button menu assigns buttons). v3.89.1 (owner): the tool now on the RIGHT
  // button carries an orange R in the ring and in More, as before v3.43.
  const RING_ONE_SHOT = /^(angle|ellipse|roi|rectangle|probe)$/i;
  var oneShot = null;   // { tool, ups, drags }: a ring-picked measuring tool waiting for one measurement
  function oneShotActive() {
    if (!oneShot) return false;
    const t = (readLeftTool() || '').trim().toLowerCase();
    if (t && t !== oneShot.tool.toLowerCase()) { oneShot = null; return false; }   // he changed tools himself
    return true;
  }
  function ringPick(label) {
    if (label === COBB_TOOL) { setCobbMode(true, 'ring'); return; }
    setCobbMode(false);
    if (label === ROT_TOOL) { setRotateMode(true, 'ring'); return; }
    setRotateMode(false);
    if (cfg.lengthToPan !== false && returnRe().test(label)) {   // v3.98.0: Length, Ellipse…: the usual switch back handles it
      noteLeftTool(readLeftTool()); oneShot = null;
    } else if (cfg.ringOneShot !== false && RING_ONE_SHOT.test(label)) {
      noteLeftTool(readLeftTool());              // the tool to come back to
      oneShot = { tool: label, ups: 0, drags: 0 };
    } else { oneShot = null; noteLeftTool(label); }
    selectTool(label, 0);
  }
  function wlPresetsFor(pane) {
    if (!pane || !cs()) return [];
    if (cfg.wlPresetsOn === false && cfg.plainFilmRing === false) return [];
    const info = imageInfo(pane);
    if (!info) return [];
    if (cfg.plainFilmRing !== false && pfIsPlain(info)) return [   // v3.45
      { n: 'Auto', sub: 'histogram', run: (p) => pfAutoWl(p) },
      { n: 'Original', sub: 'from image', run: (p) => pfOriginal(p) },
    ];
    if (info.color) return [];
    const mods = String(cfg.wlPresetModalities || 'CT').toUpperCase();
    if (mods !== '*' && !mods.split(/[^A-Z]+/).includes(String(info.modality || '').toUpperCase())) return [];
    if (cfg.wlPresetsOn === false || !Array.isArray(cfg.wlPresets)) return [];
    return cfg.wlPresets.filter((p) => p && p.n && +p.ww > 0).slice(0, 8);
  }
  function applyWlPreset(pane, p) {
    try {
      const vp = cs().getViewport(pane);
      if (!vp) throw new Error('no viewport');
      vp.voi = vp.voi || {};
      vp.voi.windowWidth = +p.ww; vp.voi.windowCenter = +p.wc;
      if (vp.voiLUT) vp.voiLUT = undefined;
      lastInput = { els: [pane], t: Date.now() };   // so linked panes follow (only while Link is on)
      cs().setViewport(pane, vp);                    // display setting only
      if (cfg.showToast) toast('W/L ' + p.n + '  ' + p.ww + ' / ' + p.wc, 900);
      log('W/L preset ' + p.n + ' ' + p.ww + '/' + p.wc);
    } catch (e) { toast('W/L preset: could not set this pane (' + e.message + ').', 2500); }
  }

  function openRadial(x, y) {
    closeRadial();
    const ringHas = (t) => (t !== ROT_TOOL || cfg.freeRotate !== false) && (t !== COBB_TOOL || cfg.cobbTool !== false);
    const tools = cfg.radialTools.filter(ringHas);
    const more = (cfg.radialMore || []).filter((t) => !tools.includes(t) && ringHas(t));
    const arc = more.length ? tools.concat([MORE]) : tools.slice();
    const pane = paneOf(document.elementFromPoint(x, y) || document.body);
    const presets = wlPresetsFor(pane);
    const n = arc.length;
    const R = Math.max(95, Math.round((Math.max(n, 2) - 1) * 66 / Math.PI));
    // v3.58.1 (owner): the 📄 Impression chip always sits right under Flip scroll; the preset circle moves down for it.
    let impInf = null; if (pane && cfg.priorImpression !== false && cfg.impressionRing === true) { try { impInf = impPaneInfo(pane); } catch (e) {} if (impInf && impInf.isCurrent) impInf = null; }
    const cadPane = !!(pane && cfg.cadRing !== false && cadIsMammo(pane));   // v3.70.0
    const IMP_GAP = (impInf ? 32 : 0) + (cadPane ? 32 : 0);
    const PY = 142 + IMP_GAP, PRX = 88, PRY = 55;              // preset circle: centre below the ✕, radii
    const top = R + 40, bottom = presets.length ? PY + PRY + 34 : 72 + IMP_GAP, half = Math.max(R + 40, PRX + 50);
    const W = 2 * half, H = top + bottom;
    const ox = Math.min(Math.max(x, half), innerWidth - half);    // ✕ position, kept on screen
    const oy = Math.min(Math.max(y, top), innerHeight - bottom);
    radialEl = document.createElement('div');
    radialEl.style.cssText = UI_BASE + `position:fixed;left:${ox - half}px;top:${oy - top}px;width:${W}px;height:${H}px;` +
      'background:transparent;border:0;padding:0;z-index:2147483647;pointer-events:none;';
    const cx = half, cy = top;                                   // ✕ inside the box
    const curL = COBB.on ? COBB_TOOL.toLowerCase() : rot.on ? ROT_TOOL.toLowerCase() : (readTool(0) || '').toLowerCase();
    const curR = (readTool(1) || '').toLowerCase();   // v3.89.1
    const pick = (label) => { closeRadial(); ringPick(label); };
    const rBadge = () => { const s = document.createElement('span'); s.textContent = 'R'; s.setAttribute('data-ring-r', '1'); s.style.cssText = 'position:absolute;top:-4px;right:-4px;width:18px;height:18px;border-radius:50%;background:#f0a030;color:#000;font:700 11px/18px system-ui,sans-serif;text-align:center;pointer-events:none;'; return s; };
    const guard = (el) => { for (const t of ['pointerdown', 'mousedown', 'mouseup', 'contextmenu']) el.addEventListener(t, (e) => { e.stopPropagation(); if (t === 'contextmenu') e.preventDefault(); }); el.addEventListener('click', (e) => e.stopPropagation()); };
    const onUp = (el, fn) => el.addEventListener('pointerup', (e) => { e.stopPropagation(); if (e.button !== 0 && e.button !== 2) return; if (e.button === 2) suppressMenuUntil = Date.now() + 600; fn(e); });
    const add = (el) => { guard(el); radialEl.appendChild(el); return el; };
    let moreEl = null;
    const toolBtn = (label, px, py) => {
      const b = document.createElement('button');
      b.type = 'button';
      const isMore = label === MORE;
      if (!isMore) b.setAttribute('data-ring-tool', label); else b.setAttribute('data-ring-more', '1');
      const ic = !isMore && cfg.radialIcons ? (label === ROT_TOOL ? rotIcon() : label === COBB_TOOL ? cobbIcon() : renderIcon((cfg.icons || {})[label])) : null;
      const isL = !isMore && label.toLowerCase() === curL;
      const isR = !isMore && !!curR && label.toLowerCase() === curR;
      if (ic && !isL && cfg.iconTint) ic.style.color = cfg.iconTint;
      if (ic) { b.appendChild(ic); const t = document.createElement('span'); t.textContent = label; t.style.cssText = 'display:block;font-size:9.5px;pointer-events:none;'; b.appendChild(t); }
      else if (isMore) { b.innerHTML = '<span style="display:block;font-size:16px;line-height:12px;pointer-events:none">⋯</span><span style="display:block;font-size:10px;pointer-events:none">More ▾</span>'; }
      else b.textContent = label;
      const base = isL ? '#4aa3df' : 'rgba(25,25,25,.92)';
      b.title = isMore ? more.join(', ') : label === ROT_TOOL ? 'Free rotate: left drag on an image turns it to any angle' : label === COBB_TOOL ? 'Cobb angle: draw a line along each endplate, the angle shows beside them' : (cfg.ringOneShot !== false && RING_ONE_SHOT.test(label) ? label + ' for one measurement, then back to the default tool' : 'Left button: ' + label);
      b.style.cssText = `position:absolute;left:${px - 30}px;top:${py - 30}px;width:60px;height:60px;border-radius:50%;` +
        `pointer-events:auto;cursor:pointer;font:600 11px/1.1 system-ui,sans-serif;padding:2px;overflow:visible;` +
        `color:${isL ? '#000' : '#eee'};background:${base};border:${isR ? '2px solid #f0a030' : '1px solid #4aa3df'};box-shadow:0 2px 8px rgba(0,0,0,.6);`;
      if (isR) b.appendChild(rBadge());
      if (isL) { const s = document.createElement('span'); s.textContent = 'L'; s.style.cssText = 'position:absolute;top:-4px;left:-4px;width:18px;height:18px;border-radius:50%;background:#bfe3ff;color:#000;font:700 11px/18px system-ui,sans-serif;text-align:center;pointer-events:none;'; b.appendChild(s); }
      b.onmouseenter = () => { if (!isL) b.style.background = '#2f5f80'; };
      b.onmouseleave = () => { b.style.background = base; };
      onUp(b, () => {
        if (isMore) { if (moreEl) { moreEl.remove(); moreEl = null; } else openMore(px, py); return; }
        pick(label);
      });
      add(b);
    };
    const openMore = (px, py) => {
      const w = 124, right = px + 36 + w <= W || ox - half + px + 36 + w <= innerWidth;
      moreEl = document.createElement('div');
      moreEl.setAttribute('data-ring-morelist', '1');
      moreEl.style.cssText = `position:absolute;left:${right ? px + 36 : px - 36 - w}px;top:${py - 20}px;width:${w}px;pointer-events:auto;` +
        'background:rgba(22,22,22,.97);border:1px solid #4aa3df;border-radius:8px;padding:4px 0;box-shadow:0 4px 14px rgba(0,0,0,.7);';
      for (const t of more) {
        const it = document.createElement('button'); it.type = 'button'; it.textContent = (t === ROT_TOOL ? '⟳ ' : '') + t;
        it.setAttribute('data-ring-tool', t);
        const isL = t.toLowerCase() === curL;
        it.style.cssText = `display:block;width:100%;text-align:left;padding:5px 12px;margin:0;border:0;cursor:pointer;font:12px system-ui,sans-serif;color:${isL ? '#000' : '#eee'};background:${isL ? '#4aa3df' : 'transparent'};`;
        if (curR && t.toLowerCase() === curR) { it.style.position = 'relative'; it.style.boxShadow = 'inset 3px 0 0 #f0a030'; const r = rBadge(); r.style.top = '3px'; r.style.right = '6px'; it.appendChild(r); }   // v3.89.1
        it.onmouseenter = () => { if (!isL) it.style.background = '#2f5f80'; };
        it.onmouseleave = () => { it.style.background = isL ? '#4aa3df' : 'transparent'; };
        guard(it); onUp(it, () => pick(t));
        moreEl.appendChild(it);
      }
      add(moreEl);
    };
    arc.forEach((t, i) => {
      const a = Math.PI + (n > 1 ? (Math.PI * i) / (n - 1) : Math.PI / 2);
      toolBtn(t, cx + R * Math.cos(a), cy + R * Math.sin(a));
    });
    const chip = (txt, title, px, py, w, border, bg) => {
      const c = document.createElement('button'); c.type = 'button'; c.textContent = txt; c.title = title;
      c.style.cssText = `position:absolute;left:${px - w / 2}px;top:${py - 12}px;width:${w}px;height:24px;border-radius:12px;pointer-events:auto;cursor:pointer;` +
        `font:600 11px/1 system-ui,sans-serif;padding:0;color:#eee;background:${bg || 'rgba(40,40,40,.92)'};border:1px solid ${border || '#777'};box-shadow:0 2px 8px rgba(0,0,0,.6);`;
      return add(c);
    };
    // ✕ in the middle
    const x0 = document.createElement('button'); x0.type = 'button'; x0.textContent = '✕'; x0.title = 'Close';
    x0.style.cssText = `position:absolute;left:${cx - 22}px;top:${cy - 22}px;width:44px;height:44px;border-radius:50%;pointer-events:auto;cursor:pointer;` +
      'background:rgba(60,60,60,.85);color:#eee;border:1px solid #4aa3df;font:15px/1 system-ui;padding:0;box-shadow:0 2px 8px rgba(0,0,0,.6);';
    onUp(add(x0), () => closeRadial());
    const CY = cy + 46;
    const gear = chip('⚙', 'Settings', cx - 92, CY, 34);
    onUp(gear, () => { closeRadial(); if (!panelEl) togglePanel(); });
    const mouse = chip('🖱', 'Mouse buttons: choose the left and right button tools', cx + 92, CY, 34);
    mouse.setAttribute('data-ring-mouse', '1');
    onUp(mouse, () => openMouseMenu(ox, oy));
    // ⇅ Flip scroll for the series in the pane that was right-clicked.
    if (pane && flipKeyOf(pane)) {
      const on = isFlipped(pane);
      const fb = chip('⇅ ' + (on ? 'Scroll reversed' : 'Flip scroll'), on ? 'Series in this plane of this study scroll backwards. Click to make them normal again.' : 'Reverse wheel and Stack scrolling for this study’s series in this plane (priors and other planes stay normal)', cx, CY, 112, '#9b4dca', on ? '#9b4dca' : null);
      fb.setAttribute('data-ring-flip', '1');
      onUp(fb, () => { closeRadial(); toggleFlip(pane); });
    }
    // v3.55.0: 📄 Impression chip, only on a prior's pane, under everything else.
    if (pane && cfg.priorImpression !== false) {
      if (impInf) {
        const iy = CY + 32;   // directly under Flip scroll (v3.58.1)
        const ib = chip('📄 Impression', '', cx, iy, 112, hexRgba(cfg.paneColorPrior || '#bf5af2', 0.9));
        ib.setAttribute('data-ring-impression', '1');
        impRingChip(ib, pane);   // v3.93.0: hover = the impression itself, beside the ring; leaving hides it
        onUp(ib, () => { const keep = impRingPin(pane); closeRadial(); if (!keep) impToggle(pane); });
      }
    }
    // v3.70.0: ◎ CAD chip on a mammogram pane, at the bottom (under 📄 Impression when that shows).
    if (cadPane) {
      const col = cfg.cadColor || '#ffd60a';
      const cb = chip('◎ CAD ' + (CAD.on ? 'on' : 'off'), 'Mammogram CAD marks from this study’s CAD report: click to turn them ' + (CAD.on ? 'off' : 'on') + '. Key: ' + ((cfg.cadKey && cfg.cadKey.key) || 'none').toUpperCase(), cx, CY + 32 + (impInf ? 32 : 0), 112, col, CAD.on ? hexRgba(col, 0.4) : null);
      cb.setAttribute('data-ring-cad', '1');
      onUp(cb, () => { closeRadial(); cadSet(!CAD.on); });
    }
    // W/L preset circle
    if (presets.length) {
      const pcx = cx, pcy = cy + PY;
      const ring = document.createElement('div');
      ring.style.cssText = `position:absolute;left:${pcx - PRX - 35}px;top:${pcy - PRY - 26}px;width:${2 * PRX + 70}px;height:${2 * PRY + 52}px;border-radius:50%;` +
        'border:1px dashed rgba(240,160,48,.45);background:rgba(0,0,0,.25);pointer-events:none;';
      radialEl.appendChild(ring);
      const lbl = document.createElement('div'); lbl.textContent = 'W/L';
      lbl.style.cssText = `position:absolute;left:${pcx - 20}px;top:${pcy - 7}px;width:40px;text-align:center;font:600 10px system-ui,sans-serif;color:#f0a030;letter-spacing:.06em;pointer-events:none;`;
      radialEl.appendChild(lbl);
      presets.forEach((p, i) => {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / presets.length;
        const px = pcx + PRX * Math.cos(a), py = pcy + PRY * Math.sin(a);
        const b = document.createElement('button'); b.type = 'button';
        b.setAttribute('data-ring-preset', p.n);
        b.title = p.run ? (p.n === 'Auto' ? 'Auto W/L from this image’s histogram (this pane; linked panes follow while Link is on)' : 'Back to the W/L stored in the image') : p.n + ': width ' + p.ww + ', level ' + p.wc + ' (this pane; linked panes follow while Link is on)';
        b.innerHTML = '<span style="display:block;pointer-events:none"></span><small style="display:block;font:500 9px system-ui,sans-serif;color:#c9a46a;pointer-events:none"></small>';
        b.firstChild.textContent = p.n; b.lastChild.textContent = p.sub || (p.ww + ' / ' + p.wc);
        b.style.cssText = `position:absolute;left:${px - 33}px;top:${py - 20}px;width:66px;height:40px;border-radius:20px;pointer-events:auto;cursor:pointer;padding:0;` +
          `background:${p.on ? '#8a5a12' : 'rgba(40,28,8,.95)'};border:1px solid #f0a030;color:#ffd9a0;font:600 11px/1.1 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.6);`;
        b.onmouseenter = () => { b.style.background = '#6b4510'; };
        b.onmouseleave = () => { b.style.background = p.on ? '#8a5a12' : 'rgba(40,28,8,.95)'; };
        onUp(add(b), () => { closeRadial(); if (p.run) p.run(pane); else applyWlPreset(pane, p); });
      });
    }
    mountUi(radialEl);
  }
  const MORE = 'More ▾';

  // 🖱 Mouse-button menu: which tool each mouse button has (moved out of the ring in v3.43).
  function openMouseMenu(x, y) {
    closeRadial();
    const tools = (cfg.mouseMenuTools || DEFAULTS.mouseMenuTools).filter((t) => t !== ROT_TOOL || cfg.freeRotate !== false);
    const curL = rot.on ? ROT_TOOL.toLowerCase() : (readTool(0) || '').toLowerCase();
    const curR = (readTool(1) || '').toLowerCase();
    const rightOk = (t) => t !== ROT_TOOL && cfg.rightTools.some((r) => r.toLowerCase() === t.toLowerCase());
    const w = 290, h = 74 + tools.length * 28;
    radialEl = document.createElement('div');
    radialEl.setAttribute('data-mouse-menu', '1');
    radialEl.style.cssText = UI_BASE + `position:fixed;left:${Math.min(Math.max(x - w / 2, 4), innerWidth - w - 4)}px;top:${Math.min(Math.max(y - h / 2, 4), innerHeight - h - 4)}px;width:${w}px;` +
      'z-index:2147483647;pointer-events:auto;background:rgba(22,22,22,.97);border:1px solid #4aa3df;border-radius:10px;padding:10px 12px;box-sizing:border-box;' +
      'box-shadow:0 4px 18px rgba(0,0,0,.8);color:#eee;font:12px system-ui,sans-serif;';
    for (const t of ['pointerdown', 'mousedown', 'mouseup', 'contextmenu', 'click']) radialEl.addEventListener(t, (e) => { e.stopPropagation(); if (t === 'contextmenu') e.preventDefault(); });
    const head = document.createElement('div');
    head.style.cssText = 'display:grid;grid-template-columns:1fr 52px 52px 20px;align-items:center;margin-bottom:4px;white-space:nowrap;';
    head.innerHTML = '<b style="font:600 13px system-ui,sans-serif">🖱 Mouse buttons</b><span style="text-align:center;color:#aaa">Left</span><span style="text-align:center;color:#aaa">Right</span>';
    const x0 = document.createElement('button'); x0.type = 'button'; x0.textContent = '✕'; x0.title = 'Close';
    x0.style.cssText = 'border:0;background:transparent;color:#aaa;cursor:pointer;font:13px system-ui;padding:0;';
    x0.addEventListener('pointerup', (e) => { e.stopPropagation(); closeRadial(); });
    head.appendChild(x0); radialEl.appendChild(head);
    const dot = (on, color, enabled, title, fn) => {
      const c = document.createElement(enabled ? 'button' : 'span');
      if (!enabled) { c.textContent = '—'; c.style.cssText = 'text-align:center;color:#666;'; return c; }
      c.type = 'button'; c.title = title;
      c.style.cssText = `justify-self:center;width:18px;height:18px;border-radius:50%;padding:0;cursor:pointer;border:1.5px solid ${color};` +
        `background:${on ? color : 'transparent'};box-shadow:${on ? 'inset 0 0 0 3px #161616' : 'none'};`;
      c.addEventListener('pointerup', (e) => { e.stopPropagation(); if (e.button === 2) suppressMenuUntil = Date.now() + 600; closeRadial(); fn(); });
      return c;
    };
    for (const t of tools) {
      const row = document.createElement('div');
      row.setAttribute('data-mouse-row', t);
      row.style.cssText = 'display:grid;grid-template-columns:1fr 52px 52px 20px;align-items:center;height:28px;';
      const name = document.createElement('span'); name.textContent = t === ROT_TOOL ? 'Free rotate' : t; row.appendChild(name);
      const lOn = t.toLowerCase() === curL, rOn = t.toLowerCase() === curR;
      const l = dot(lOn, '#4aa3df', true, 'Left button: ' + t, () => { if (t === ROT_TOOL) { setRotateMode(true, 'mouse menu'); return; } setRotateMode(false); oneShot = null; noteLeftTool(t); selectTool(t, 0); });
      l.setAttribute('data-side', 'L'); row.appendChild(l);
      const r = dot(rOn, '#f0a030', rightOk(t), 'Right button: ' + t, () => selectTool(t, 1));
      r.setAttribute && r.setAttribute('data-side', 'R'); row.appendChild(r);
      radialEl.appendChild(row);
    }
    const foot = document.createElement('div');
    foot.textContent = 'Mouse chords (wheel+right, left+right) are in ⚙ Mouse & tools.';
    foot.style.cssText = 'margin-top:6px;color:#999;font:11px system-ui,sans-serif;';
    radialEl.appendChild(foot);
    mountUi(radialEl);
  }

  function radialPointerDown(e) {
    if (haloReplaying) { rDown = null; return; }
    if (radialEl && !e.target.closest('[data-pan-revert-ui]')) { closeRadial(); }
    const cobbHere = COBB.items.size > 0 && cfg.cobbTool !== false;   // v3.87.0: a right click on a Cobb line opens its Delete menu, ring or no ring
    const ringOk = !!cfg.radialMenu && !(cfg.radialModifier && !e[cfg.radialModifier + 'Key']);
    if ((!ringOk && !cobbHere) || !cfg.enabled || e.button !== 2 || !isViewport(e.target)) { rDown = null; return; }
    rDown = { x: e.clientX, y: e.clientY, t: Date.now(), target: e.target, ring: ringOk };
    watchNativeMenu();
  }
  // Watch for OnePacs's own right-click menu (e.g. "Delete Length" on an annotation).
  let nativeWatch = null;
  function watchNativeMenu() {
    if (nativeWatch) nativeWatch.obs.disconnect();
    const touched = new Set();
    const obs = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach((n) => { if (n.nodeType === 1) touched.add(n); });
        else if (m.target.nodeType === 1) touched.add(m.target);
      }
    });
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    nativeWatch = { obs, touched };
    // v3.19 safety: never leave this page-wide watcher running (e.g. a lost mouse-up).
    const me = nativeWatch;
    setTimeout(() => { if (nativeWatch === me) { obs.disconnect(); nativeWatch = null; } }, 3000);
  }
  function nativeMenuNear(x, y, target) {
    if (!nativeWatch) return false;
    const { obs, touched } = nativeWatch;
    obs.disconnect(); nativeWatch = null;
    for (const n of touched) {
      if (!n.isConnected || n.closest('[data-pan-revert-ui]') || n.closest('svg') || n.tagName === 'CANVAS') continue;
      // v3.62.3: a right click also selects the pane (OnePacs marks it active). That pane, or anything holding
      // an image, is not a menu; in a 2x2 each pane is small enough to pass the size check below.
      if ((target && n.contains(target)) || n.querySelector('canvas')) continue;
      if (!(n.textContent || '').trim() || !visible(n)) continue;
      const r = n.getBoundingClientRect();
      if (r.width > innerWidth * 0.6 || r.height > innerHeight * 0.6) continue;     // a panel or viewport, not a menu
      if (x >= r.left - 40 && x <= r.right + 40 && y >= r.top - 40 && y <= r.bottom + 40) return true;
    }
    return false;
  }

  function radialPointerUp(e) {
    if (!rDown || e.button !== 2) return;
    const moved = Math.hypot(e.clientX - rDown.x, e.clientY - rDown.y);
    const quick = Date.now() - rDown.t <= cfg.radialMaxClickMs;
    const rDown0 = rDown;
    rDown = null;
    if (!(moved <= cfg.radialMaxMovePx && quick)) { if (nativeWatch) { nativeWatch.obs.disconnect(); nativeWatch = null; } return; }
    const x = e.clientX, y = e.clientY, tgt = rDown0.target;
    // Give OnePacs a moment; if it showed its own menu here (on an annotation), stay out of the way.
    setTimeout(() => {
      if (nativeMenuNear(x, y, tgt)) { dbg('OnePacs menu shown: ring skipped'); return; }
      if (cobbMenuAt(x, y, tgt)) return;
      if (!rDown0.ring) return;
      openRadial(x, y);
    }, cfg.ringNativeMenuWaitMs);
  }
  function radialContextMenu(e) {
    // Suppress the browser's own menu on the images (OnePacs normally does this too).
    if (Date.now() < suppressMenuUntil || isViewport(e.target) || (radialEl && e.target.closest && e.target.closest('[data-pan-revert-ui]'))) e.preventDefault();
  }
  function radialKey(e) { if (radialEl && e.key === 'Escape') { closeRadial(); e.preventDefault(); e.stopImmediatePropagation(); } }   // Esc only closes the ring (never reaches OnePacs's "Default Toolset")

  function activateRadial() {
    window.addEventListener('pointerdown', radialPointerDown, true);
    window.addEventListener('pointerup', radialPointerUp, true);
    window.addEventListener('contextmenu', radialContextMenu, true);
    window.addEventListener('keydown', radialKey, true);
    window.addEventListener('wheel', () => closeRadial(), { capture: true, passive: true });
    // Copy the viewer's icons: now, once the viewer has loaded, and whenever a toolbar click opens a tool row.
    if (cfg.radialIcons) {
      harvestSoon(1500); setTimeout(harvestIcons, 6000);
      window.addEventListener('pointerup', (e) => { if (!replaying && !isViewport(e.target) && !(e.target.closest && e.target.closest('[data-pan-revert-ui]'))) setTimeout(() => { if (paletteOpen()) harvestIcons(); }, 300); }, true);
    }
  }

  // ---------------------------------------------------------------------------
  // Mouse chords: hold two buttons together on an image and drag.
  //   "middle+right" = wheel button + right button, "left+right" = both main buttons.
  //   While the chord is held, the real mouse events are kept from the viewer and a
  //   normal one-button drag with the chosen tool is played to it instead. On
  //   release, the buttons' usual tools are put back.
  // ---------------------------------------------------------------------------
  const MASK = { 0: 1, 1: 4, 2: 2 };                 // MouseEvent.button -> MouseEvent.buttons bit
  let chord = null;                                   // current chord state
  let blockClicksUntil = 0;

  function chordFor(buttons) {
    if ((buttons & 6) === 6 && cfg.chords['middle+right']) return 'middle+right';
    if ((buttons & 3) === 3 && cfg.chords['left+right']) return 'left+right';
    return null;
  }

  function synthMouse(type, button, x, y, buttons, mx = 0, my = 0) {
    let el = document.elementFromPoint(x, y);
    if (!el || el.closest('[data-pan-revert-ui]') || (chord && mirrorTool(chord.tool, chord.pane) && type !== 'mousedown')) el = (chord && chord.target && chord.target.isConnected) ? chord.target : (el || document.body);
    el.dispatchEvent(new MouseEvent(type, {
      bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y,
      screenX: x + (window.screenX || 0), screenY: y + (window.screenY || 0),
      movementX: mx, movementY: my, button, buttons,
    }));
  }

  // Pick the quickest way to get `tool` onto one mouse button.
  async function prepareDrive(tool) {
    const is = (side) => (readTool(side) || '').toLowerCase() === tool.toLowerCase();
    if (is(0)) return { button: 0 };
    if (is(1)) return { button: 2 };
    const prevL = readTool(0), prevR = readTool(1);
    const hk = (cfg.toolHotkeys || {})[tool];
    if (hk) {
      await fireToolKey(hk, tool, () => is(0), 150);
      if (is(0)) return { button: 0, restore: () => prevL && selectTool(prevL, 0) };
    }
    if (cfg.rightTools.some((t) => t.toLowerCase() === tool.toLowerCase())) {
      if (await selectTool(tool, 1, true)) return { button: 2, restore: () => prevR && selectTool(prevR, 1, true) };
    }
    if (await selectTool(tool, 0, true)) return { button: 0, restore: () => prevL && selectTool(prevL, 0, true) };
    return null;
  }

  // v3.88.0: a chord reads the tools to put back when it starts. If the previous chord's put-back
  // had not finished, it read the chord's own tool (W/L, Zoom) and left that on the button. Each
  // chord now waits (at most 1.5 s) for the previous put-back, and an old chord's late answer can no
  // longer take over a newer chord.
  let chordRestoreP = Promise.resolve();
  const chordRestore = (drive) => { chordRestoreP = Promise.resolve().then(() => drive.restore()).catch(() => {}); };
  function startChord(e, name, firstReachedViewer = true) {
    const tool = cfg.chords[name];
    const first = name === 'left+right'
      ? (e.button === 0 ? 2 : 0)
      : (e.button === 1 ? 2 : 1);                    // the button that was already down
    zoomDrag = null;
    chord = { name, tool, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, target: e.target, pane: paneOf(e.target), ready: false, done: false, drive: null };
    // The first button's own drag already started in the viewer: end it where it is.
    if (firstReachedViewer) synthMouse('mouseup', first, e.clientX, e.clientY, 0);
    rDown = null; down = null; closeRadial();
    if (nativeWatch) { nativeWatch.obs.disconnect(); nativeWatch = null; }
    dbg('Chord ' + name + ': ' + tool);
    const me = chord;
    Promise.race([chordRestoreP, new Promise((r) => setTimeout(r, 1500))]).then(() => (chord === me && !me.done ? prepareDrive(tool) : null)).then((drive) => {
      if (chord !== me || me.done) { if (drive && drive.restore) chordRestore(drive); return; }
      if (!drive) { toast('Chord: could not switch to ' + tool, 2500); chord.done = true; return; }
      chord.drive = drive;
      // Start where the chord began, then catch up with any movement made while switching.
      const m = MASK[drive.button];
      synthMouse('mousedown', drive.button, chord.x0, chord.y0, m);
      if (chord.x !== chord.x0 || chord.y !== chord.y0) synthMouse('mousemove', drive.button, chord.x, chordY(chord, chord.y), m, chord.x - chord.x0, chordY(chord, chord.y) - chord.y0);
      chord.ready = true;
    });
  }

  function endChord() {
    if (!chord || chord.done) return;
    chord.done = true;
    const c = chord;
    if (c.ready && c.drive) {
      synthMouse('mouseup', c.drive.button, c.x, chordY(c, c.y), 0);
      if (c.drive.restore) chordRestoreP = new Promise((res) => setTimeout(() => { chordRestore(c.drive); chordRestoreP.then(res); }, 60));
    }
  }

  function block(e) { e.stopImmediatePropagation(); if (e.type !== 'pointermove' && e.cancelable && !/^pointer/.test(e.type)) e.preventDefault(); }


  // ---------------------------------------------------------------------------
  // Reverse zoom direction (⚙ "Zoom direction"). Zoom drags are mirrored around
  // the point where the drag started, so dragging up does what dragging down did.
  // Applies to the Zoom tool on the left or right button and to chords set to Zoom.
  // ---------------------------------------------------------------------------
  const zoomInverted = (tool) => !!cfg.invertZoom && /zoom/i.test(tool || '');
  // Drags that run backwards: Zoom (if reversed in ⚙) and Stack on a series with flipped scrolling.
  const mirrorTool = (tool, pane) => zoomInverted(tool) || (/stack|scroll/i.test(tool || '') && isFlipped(pane));
  const chordY = (c, y) => (mirrorTool(c.tool, c.pane) ? 2 * c.y0 - y : y);
  let zoomDrag = null;          // { y0, target, button }
  function zoomInvDown(e) {
    if ((!e.isTrusted && !haloReplaying) || !cfg.enabled || chord) return;
    zoomDrag = null;
    if (!isViewport(e.target) || e.buttons !== MASK[e.button]) return;
    const side = e.button === 0 ? 0 : e.button === 2 ? 1 : -1;
    if (side < 0 || !mirrorTool(readTool(side), paneOf(e.target))) return;
    zoomDrag = { y0: e.clientY, target: e.target, button: e.button };
  }
  function zoomInvSend(type, e, buttons) {
    const y = 2 * zoomDrag.y0 - e.clientY;
    zoomDrag.target.dispatchEvent(new MouseEvent(type, {
      bubbles: true, cancelable: true, composed: true, clientX: e.clientX, clientY: y,
      screenX: e.screenX, screenY: e.screenY - e.clientY + y, movementX: e.movementX, movementY: -e.movementY,
      button: zoomDrag.button, buttons, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey,
    }));
  }
  function zoomInvMove(e) {
    if (!zoomDrag || !e.isTrusted || chord) return;
    if (!(e.buttons & MASK[zoomDrag.button])) { zoomDrag = null; return; }
    e.stopImmediatePropagation();
    zoomInvSend('mousemove', e, e.buttons);
  }
  function zoomInvUp(e) {
    if (!zoomDrag || !e.isTrusted || e.button !== zoomDrag.button) return;
    if (chord) { zoomDrag = null; return; }
    e.stopImmediatePropagation(); e.preventDefault();
    zoomInvSend('mouseup', e, e.buttons);
    zoomDrag = null;
  }
  function activateZoomInvert() {
    window.addEventListener('mousedown', zoomInvDown, true);
    window.addEventListener('mousemove', zoomInvMove, true);
    window.addEventListener('mouseup', zoomInvUp, true);
  }

  // --- Left press hold-back (only while a drawing tool is on the left button) ---
  let heldLeft = null;   // { x, y, target, timer }
  const isNavTool = (t) => !!t && cfg.rightTools.some((x) => x.toLowerCase() === t.toLowerCase());
  function releaseHeldLeft() {
    if (!heldLeft) return;
    const h = heldLeft; heldLeft = null;
    clearTimeout(h.timer);
    // Hand the press to OnePacs exactly where it happened; drawing starts normally.
    (h.target.isConnected ? h.target : document.elementFromPoint(h.x, h.y) || document.body).dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true, cancelable: true, composed: true, clientX: h.x, clientY: h.y,
      screenX: h.sx, screenY: h.sy, button: 0, buttons: 1, ctrlKey: h.ctrl, shiftKey: h.shift, altKey: h.alt,
    }));
  }

  function chordMouseDown(e) {
    if (!e.isTrusted || !cfg.enabled) return;
    if (chord) { block(e); return; }
    if (!isViewport(e.target)) { releaseHeldLeft(); return; }
    if (e.button === 1) e.preventDefault();          // no browser auto-scroll on the images
    // Right pressed while the left press is still held back: a clean chord, OnePacs never saw the left.
    if (heldLeft && e.button === 2 && chordFor(e.buttons) === 'left+right') {
      clearTimeout(heldLeft.timer); heldLeft = null;
      block(e); startChord(e, 'left+right', false);
      return;
    }
    releaseHeldLeft();
    const name = chordFor(e.buttons);
    if (name && e.buttons !== MASK[e.button]) {
      // Left-then-right with a drawing tool that already reached OnePacs: don't double up.
      if (name === 'left+right' && e.button === 2 && !isNavTool(readTool(0))) return;
      block(e); startChord(e, name);
      return;
    }
    // A lone left press with a drawing tool: hold it a moment in case the right follows.
    if (e.button === 0 && e.buttons === 1 && cfg.chords['left+right'] && cfg.chordLeftHoldMs > 0 && !isNavTool(readTool(0))) {
      block(e);
      heldLeft = { x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY, target: e.target, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey };
      heldLeft.timer = setTimeout(releaseHeldLeft, cfg.chordLeftHoldMs);
    }
  }
  function chordMouseMove(e) {
    if (e.isTrusted && heldLeft) releaseHeldLeft();   // movement: it's a normal drag, let it start now
    if (!e.isTrusted || !chord) return;
    block(e);
    const mx = e.clientX - chord.x, my = e.clientY - chord.y;
    chord.x = e.clientX; chord.y = e.clientY;
    if (chord.ready && !chord.done) synthMouse('mousemove', chord.drive.button, chord.x, chordY(chord, chord.y), MASK[chord.drive.button], mx, mirrorTool(chord.tool, chord.pane) ? -my : my);
  }
  function chordMouseUp(e) {
    if (e.isTrusted && heldLeft) releaseHeldLeft();   // quick click: deliver the press before the release
    if (!e.isTrusted || !chord) return;
    block(e);
    endChord();
    if (e.buttons === 0) { chord = null; suppressMenuUntil = Date.now() + 600; blockClicksUntil = Date.now() + 400; }
  }
  function chordPointer(e) { if (e.isTrusted && chord) block(e); }
  function chordClick(e) {
    if (!e.isTrusted) return;
    if (chord || Date.now() < blockClicksUntil) { e.stopImmediatePropagation(); e.preventDefault(); }
  }

  function activateChords() {
    // Registered before every other listener, so a chord is caught first.
    window.addEventListener('mousedown', chordMouseDown, true);
    window.addEventListener('mousemove', chordMouseMove, true);
    window.addEventListener('mouseup', chordMouseUp, true);
    for (const t of ['pointerdown', 'pointermove', 'pointerup']) window.addEventListener(t, chordPointer, true);
    for (const t of ['click', 'auxclick', 'contextmenu']) window.addEventListener(t, chordClick, true);
    window.addEventListener('blur', () => { if (chord) { endChord(); chord = null; } });
  }

  // ---------------------------------------------------------------------------
  // Custom 2x2 layout: left column stays stacked (top / bottom), the right half
  // becomes two side-by-side full-height columns.
  //    ┌─────┬──┬──┐
  //    │ TL  │  │  │
  //    ├─────┤TR│BR│
  //    │ BL  │  │  │
  //    └─────┴──┴──┘
  // Only the page's layout (CSS) is changed; the viewer then redraws each image
  // at its new size. Turning it off puts the normal 2x2 back.
  // ---------------------------------------------------------------------------
  const LAYOUT_STYLE_ID = 'pan-revert-layout-style';
  let layoutTimer = null;

  function bigCanvases() {
    const minArea = innerWidth * innerHeight * 0.03;
    return [...document.querySelectorAll('canvas')].filter((c) => {
      if (c.closest('[data-pan-revert-ui]')) return false;
      const r = c.getBoundingClientRect();
      return r.width * r.height >= minArea && visible(c);
    });
  }

  // One root element per image tile: the highest ancestor that holds only that tile's canvas.
  function tileRoot(canvas, all) {
    let el = canvas;
    while (el.parentElement && el.parentElement !== document.body) {
      const p = el.parentElement;
      if (all.filter((c) => p.contains(c)).length > 1) break;
      el = p;
    }
    return el;
  }

  function commonAncestor(els) {
    let a = els[0].parentElement;
    while (a && !els.every((e) => a.contains(e))) a = a.parentElement;
    return a;
  }

  function findQuad() {
    // Already arranged by us: reuse the tags.
    const tagged = ['tl', 'bl', 'tr', 'br'].map((k) => document.querySelector(`[data-prv-tile="${k}"]`));
    if (tagged.every((t) => t && t.isConnected && t.querySelector('canvas'))) return { tiles: tagged, already: true };
    const cs = bigCanvases();
    if (cs.length !== 4) return null;
    const roots = cs.map((c) => tileRoot(c, cs));
    if (new Set(roots).size !== 4) return null;
    const rects = roots.map(outerRect);
    const xs = [...new Set(rects.map((r) => Math.round(r.left / 8)))], ys = [...new Set(rects.map((r) => Math.round(r.top / 8)))];
    if (xs.length !== 2 || ys.length !== 2) return null;                 // not a 2x2 grid
    const order = roots.map((el, i) => ({ el, r: rects[i] })).sort((a, b) => (Math.round(a.r.left / 8) - Math.round(b.r.left / 8)) || (a.r.top - b.r.top));
    return { tiles: order.map((o) => o.el), already: false };           // tl, bl, tr, br
  }

  function nudgeResize() {
    // Most viewers redraw their images on a window resize.
    for (const ms of [0, 120, 400]) setTimeout(() => window.dispatchEvent(new Event('resize')), ms);
  }

  function applyLayout() {
    const q = findQuad();
    if (!q) return false;
    if (q.already) return true;
    clearLayoutTags();
    const [tl, bl, tr, br] = q.tiles;
    const box = commonAncestor(q.tiles);
    if (!box) return false;
    box.setAttribute('data-prv-grid', '');
    if (getComputedStyle(box).position === 'static') box.setAttribute('data-prv-grel', '');   // v3.90.0: an absolutely placed grid keeps its place
    for (const t of q.tiles) for (let p = t.parentElement; p && p !== box; p = p.parentElement) p.setAttribute('data-prv-mid', '');
    tl.setAttribute('data-prv-tile', 'tl'); bl.setAttribute('data-prv-tile', 'bl');
    tr.setAttribute('data-prv-tile', 'tr'); br.setAttribute('data-prv-tile', 'br');
    if (!document.getElementById(LAYOUT_STYLE_ID)) {
      const st = document.createElement('style');
      st.id = LAYOUT_STYLE_ID;
      const L = Math.max(20, Math.min(80, +cfg.splitLeftPct || 50)), R = (100 - L) / 2;   // v3.23: left column width is a setting (default 50)
      const pos = (l, t, w, h) => `left:${l}% !important;top:${t}% !important;width:${w}% !important;height:${h}% !important;`;
      st.textContent =
        '[data-prv-grid][data-prv-grel]{position:relative !important;}' +
        '[data-prv-mid]{position:static !important;overflow:visible !important;}' +
        '[data-prv-tile]{position:absolute !important;box-sizing:border-box !important;margin:0 !important;right:auto !important;bottom:auto !important;max-width:none !important;max-height:none !important;flex:none !important;}' +
        '[data-prv-tile="tl"]{' + pos(0, 0, L, 50) + '}' +
        '[data-prv-tile="bl"]{' + pos(0, 50, L, 50) + '}' +
        '[data-prv-tile="tr"]{' + pos(L, 0, R, 100) + '}' +
        '[data-prv-tile="br"]{' + pos(L + R, 0, R, 100) + '}';
      document.head.appendChild(st);
    }
    nudgeResize();
    log('custom layout applied');
    return true;
  }

  function clearLayoutTags() {
    for (const a of ['data-prv-grid', 'data-prv-grel', 'data-prv-mid', 'data-prv-tile']) document.querySelectorAll('[' + a + ']').forEach((e) => e.removeAttribute(a));
  }
  function removeLayout() {
    clearLayoutTags();
    const st = document.getElementById(LAYOUT_STYLE_ID); if (st) st.remove();
    nudgeResize();
  }

  // Keep it applied while on: re-check after the viewer redraws or the layout changes.
  function layoutTick() {
    if (!cfg.customLayout) return;
    const q = findQuad();
    if (q && !q.already) applyLayout();
    if (!q && document.querySelector('[data-prv-tile]')) clearLayoutTags();   // not a 2x2 any more
  }
  function startLayoutWatch() {
    stopEvery(layoutTimer);
    if (cfg.customLayout) { layoutTick(); layoutTimer = every(1000, 'custom layout', layoutTick); }
  }

  function toggleLayout() {
    cfg.customLayout = !cfg.customLayout; save();
    if (cfg.customLayout) {
      startLayoutWatch();
      toast(document.querySelector('[data-prv-tile]') ? 'Custom 2x2 layout ON' : 'Custom 2x2 layout ON\n(applies whenever the viewer shows a 2x2)', 2000);
    } else {
      stopEvery(layoutTimer); removeLayout(); toast('Custom 2x2 layout OFF', 1500);
    }
  }

  // ---------------------------------------------------------------------------
  // v3.90.0: double-click fills only its own monitor.
  //   With the viewer window stretched over two or more monitors, OnePacs's own
  //   double-click blows a pane up over the whole window, across every screen. With
  //   cfg.monitorMax on, a double-click on a pane makes it fill only the image area of
  //   the monitor under the mouse; panes on the other monitor(s) stay as they were.
  //   Double-click it again to put it back. Each monitor can hold one enlarged pane.
  //   OnePacs's layout itself is not changed: the pane tiles are pinned in place with
  //   CSS (as the split layout does) and the enlarged one is drawn on top of its
  //   neighbours. It is undone when OnePacs redraws its layout, when the window is
  //   moved or resized (and then put back on the same monitor), or when it is switched off.
  //   Left to OnePacs: a window on one monitor, a one-pane layout, a double-click on a
  //   measurement, and anything while free rotate or Cobb is on (they take the double-click).
  //   Monitor edges come from Chrome's Window management permission (the one window
  //   placement asks for). Without it, the monitors are taken to be the same width as the
  //   one the window is on, side by side.
  // ---------------------------------------------------------------------------
  const MON_STYLE_ID = 'pan-revert-monmax';
  const MON = { on: [], box: null, tiles: [], nat: [], n: 0, key: '', bx: null, by: null, toast: false };
  const monZoom = () => { const z = window.outerWidth / (window.innerWidth || 1); return z > 0.25 && z < 5 && Math.abs(z - 1) > 0.06 ? z : 1; };
  function monScreens() {
    const d = typeof screensCache !== 'undefined' ? screensCache : null;
    if (d && d.screens && d.screens.length > 0) return { how: 'chrome', list: [...d.screens].map((s) => ({ x: s.left, y: s.top, w: s.width, h: s.height })) };
    const s = window.screen, x0 = s.left ?? s.availLeft ?? 0, y0 = s.top ?? s.availTop ?? 0, list = [];
    for (let k = -3; k <= 3; k++) list.push({ x: x0 + k * s.width, y: y0, w: s.width, h: s.height });
    return { how: 'guess', list };
  }
  // Where the page's top-left corner is on the desktop (screen pixels). From a real mouse
  // event when there is one (exact), else from the window frame offsets noted then.
  function monOrigin(e) {
    const z = monZoom();
    if (e && e.isTrusted) { const ox = e.screenX - e.clientX * z, oy = e.screenY - e.clientY * z; MON.bx = ox - window.screenX; MON.by = oy - window.screenY; return { x: ox, y: oy, z }; }
    const bx = MON.bx ?? (window.outerWidth - window.innerWidth * z) / 2, by = MON.by ?? (window.outerHeight - window.innerHeight * z);
    return { x: window.screenX + bx, y: window.screenY + by, z };
  }
  // A monitor's part of the image area, in the box's own pixels (null if too small).
  function monRegion(scr, o, br) {
    const l = Math.max((scr.x - o.x) / o.z, br.left), t = Math.max((scr.y - o.y) / o.z, br.top);
    const r = Math.min((scr.x + scr.w - o.x) / o.z, br.right), b = Math.min((scr.y + scr.h - o.y) / o.z, br.bottom);
    if (r - l < 120 || b - t < 120) return null;
    return { l: l - br.left, t: t - br.top, w: r - l, h: b - t };
  }
  function monTileOf(pane, panes) {
    let el = pane;
    while (el.parentElement && el.parentElement !== document.body && !panes.some((q) => q !== pane && el.parentElement.contains(q))) el = el.parentElement;
    return el;
  }
  function monWinKey() { return [window.screenX, window.screenY, window.innerWidth, window.innerHeight, !!cfg.customLayout].join(','); }
  function monClear(why) {
    for (const a of ['data-prv-mon', 'data-prv-mbox', 'data-prv-mrel', 'data-prv-mmid']) document.querySelectorAll('[' + a + ']').forEach((x) => x.removeAttribute(a));
    const st = document.getElementById(MON_STYLE_ID); if (st) st.remove();
    const had = MON.on.length;
    MON.on = []; MON.box = null; MON.tiles = []; MON.nat = [];
    if (had) { nudgeResize(); if (why) log('monitor fill: put back (' + why + ')'); }
  }
  // Pin every pane tile where it is now, so one can be enlarged without the others moving.
  function monFreeze() {
    const panes = swPanes();
    if (panes.length < 2) return false;
    const tiles = panes.map((p) => monTileOf(p, panes));
    if (new Set(tiles).size !== tiles.length) return false;
    const box = commonAncestor(tiles);
    if (!box || box === document.body) return false;
    const br = box.getBoundingClientRect();
    MON.box = box; MON.tiles = tiles; MON.n = panes.length; MON.key = monWinKey();
    MON.nat = tiles.map((t) => { const r = outerRect(t); return { l: r.left - br.left - box.clientLeft, t: r.top - br.top - box.clientTop, w: r.width, h: r.height }; });
    MON.boxSize = { w: br.width, h: br.height };
    box.setAttribute('data-prv-mbox', '');
    if (getComputedStyle(box).position === 'static') box.setAttribute('data-prv-mrel', '');
    tiles.forEach((t, i) => { t.setAttribute('data-prv-mon', String(i)); for (let p = t.parentElement; p && p !== box; p = p.parentElement) p.setAttribute('data-prv-mmid', ''); });
    return true;
  }
  function monRender() {
    let st = document.getElementById(MON_STYLE_ID);
    if (!st) { st = document.createElement('style'); st.id = MON_STYLE_ID; document.head.appendChild(st); }
    const px = (v) => Math.round(v * 10) / 10 + 'px !important;';
    const rule = (i, g, top) => '[data-prv-mbox] [data-prv-mon="' + i + '"]{position:absolute !important;box-sizing:border-box !important;margin:0 !important;right:auto !important;bottom:auto !important;float:none !important;flex:none !important;max-width:none !important;max-height:none !important;min-width:0 !important;min-height:0 !important;transform:none !important;' +
      'left:' + px(g.l) + 'top:' + px(g.t) + 'width:' + px(g.w) + 'height:' + px(g.h) + (top ? 'z-index:30 !important;background:#000 !important;' : '') + '}';
    let css = '[data-prv-mbox][data-prv-mrel]{position:relative !important;}' +
      '[data-prv-mbox]{min-width:' + px(MON.boxSize.w) + 'min-height:' + px(MON.boxSize.h) + '}' +
      '[data-prv-mmid]{position:static !important;overflow:visible !important;transform:none !important;}';
    MON.tiles.forEach((t, i) => { const e = MON.on.find((o) => o.tile === t); css += rule(i, e ? e.reg : MON.nat[i], !!e); });
    st.textContent = css;
    nudgeResize();
  }
  // Enlarge `pane` over the monitor `scr` (desktop rect). Returns false when that makes no sense.
  function monEnlarge(pane, scr, o) {
    if (!MON.box || !MON.box.isConnected) { monClear(); if (!monFreeze()) return false; }
    const i = MON.tiles.findIndex((t) => t.contains(pane));
    if (i < 0) return false;
    const br = MON.box.getBoundingClientRect();
    const inner = { left: br.left + MON.box.clientLeft, top: br.top + MON.box.clientTop, right: br.left + MON.box.clientLeft + MON.box.clientWidth, bottom: br.top + MON.box.clientTop + MON.box.clientHeight };
    const reg = monRegion(scr, o, inner);
    if (!reg) return false;
    const key = [scr.x, scr.y, scr.w, scr.h].join(',');
    MON.on = MON.on.filter((x) => x.key !== key && x.tile !== MON.tiles[i]);
    MON.on.push({ tile: MON.tiles[i], key, scr, reg });
    monRender();
    return true;
  }
  // The monitors the image area is on (each holding a real part of it).
  function monSpan(o, inner) {
    const S = monScreens();
    const hit = S.list.filter((s) => monRegion(s, o, inner));
    return { how: S.how, list: S.list, hit };
  }
  function monDbl(e) {
    if (!e.isTrusted || !cfg.enabled || cfg.monitorMax === false || e.button !== 0) return;
    if (!isViewport(e.target)) return;
    const pane = paneOf(e.target);
    if (!pane) return;
    const own = MON.on.find((x) => x.tile.contains(pane));
    if (own) {   // enlarged by us: a double-click puts it back
      block(e);
      MON.on = MON.on.filter((x) => x !== own);
      if (MON.on.length) monRender(); else monClear('double-click');
      return;
    }
    try { const n = nearestAnnotation(pane, e.clientX, e.clientY); if (n && n.d <= 8) return; } catch (er) {}
    const panes = swPanes();
    if (panes.length < 2) return;
    const box = commonAncestor(panes.map((p) => monTileOf(p, panes)));
    if (!box) return;
    const br = box.getBoundingClientRect();
    const o = monOrigin(e);
    const sp = monSpan(o, br);
    if (sp.hit.length < 2) return;   // the image area is on one monitor: OnePacs's own double-click
    const scr = sp.hit.find((s) => e.screenX >= s.x && e.screenX < s.x + s.w && e.screenY >= s.y && e.screenY < s.y + s.h)
      || sp.hit.slice().sort((a, b) => Math.hypot(a.x + a.w / 2 - e.screenX, a.y + a.h / 2 - e.screenY) - Math.hypot(b.x + b.w / 2 - e.screenX, b.y + b.h / 2 - e.screenY))[0];
    if (MON.box && MON.box !== box) monClear('layout changed');
    if (!monEnlarge(pane, scr, o)) return;
    block(e);
    log('monitor fill: pane ' + (panes.indexOf(pane) + 1) + ' fills monitor at ' + scr.x + ',' + scr.y + ' (' + scr.w + 'x' + scr.h + ', ' + sp.how + ')');
    if (!MON.toast) { MON.toast = true; toast('▣ Filled this monitor only.\nDouble-click again to put it back.', 1800); }
  }
  function monTick() {
    if (!MON.on.length) return;
    if (!cfg.enabled || cfg.monitorMax === false) return monClear('switched off');
    const panes = swPanes();
    if (!MON.box || !MON.box.isConnected || panes.length !== MON.n || MON.tiles.some((t) => !t.isConnected) || MON.on.some((x) => !x.tile.isConnected)) return monClear('OnePacs changed the layout');
    if (monWinKey() === MON.key) return;
    // The window was moved or resized: measure again and put each pane back on its monitor.
    const keep = MON.on.map((x) => ({ idx: MON.tiles.indexOf(x.tile), scr: x.scr }));
    monClear('window moved or resized');
    if (!monFreeze()) return;
    const o = monOrigin(null), now = swPanes();
    for (const k of keep) if (now[k.idx]) monEnlarge(now[k.idx], k.scr, o);
    if (!MON.on.length) monClear();
  }
  function activateMonitorFill() {
    window.addEventListener('dblclick', monDbl, true);
    every(700, 'monitor fill', monTick);
    setTimeout(() => { try { if (typeof screenList === 'function') screenList(false); } catch (e) {} }, 1500);
    try { PAGE.__panRevertMonitorFill = () => { const o = monOrigin(null); return { on: cfg.monitorMax !== false, enlarged: MON.on.map((x) => ({ pane: MON.tiles.indexOf(x.tile) + 1, monitor: x.scr, area: x.reg })), origin: o, monitors: monScreens() }; }; } catch (e) {}
  }

  // ---------------------------------------------------------------------------
  // Window/level sync to the linked prior.
  //   Uses OnePacs's own image engine (Cornerstone) to copy the window width and
  //   centre from the pane the radiologist is adjusting to the linked pane(s). Only the
  //   display setting (viewport VOI) is changed, never the image data, and the
  //   result shows in each pane's own "W … L …" overlay.
  //   Safety rules: same modality only; skipped if either image's modality or
  //   study can't be read, for colour images, or when a VOI LUT is in use.
  //   Which panes are "linked": panes in the same OnePacs Link group if the
  //   script can see one, otherwise panes showing a different study (the prior).
  // ---------------------------------------------------------------------------
  const PAGE = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;
  const cs = () => PAGE.cornerstone;
  const syncGroups = [];                      // OnePacs Link groups, if OnePacs uses Cornerstone synchronizers
  const lastVoi = new WeakMap();              // element -> "ww/wc" last seen
  const expected = new WeakMap();             // element -> "ww/wc" we just set (ignore its echo)
  const hooked = new WeakSet();
  let lastInput = { els: [], t: 0 }, lastClickPane = null, wlToastTimer = null, wlSummary = null;

  function hookSynchronizer() {
    const ct = PAGE.cornerstoneTools;
    if (!ct || !ct.Synchronizer || ct.Synchronizer.__panRevertHooked) return;
    const Orig = ct.Synchronizer;
    try {
      const Wrapped = function (...args) { const s = new Orig(...args); syncGroups.push(s); return s; };
      Wrapped.prototype = Orig.prototype;
      Wrapped.__panRevertHooked = true;
      ct.Synchronizer = Wrapped;
    } catch (e) { log('could not watch Link groups: ' + e.message); }
  }

  const enabledEls = () => { try { return (cs().getEnabledElements() || []).map((e) => e.element).filter((el) => el && el.isConnected); } catch (e) { return []; } };
  const paneOf = (node) => enabledEls().find((el) => el === node || el.contains(node)) || null;

  function imageInfo(el) {
    try {
      const en = cs().getEnabledElement(el);
      const img = en && en.image;
      if (!img) return null;
      const md = cs().metaData;
      const series = md && md.get ? md.get('generalSeriesModule', img.imageId) : null;
      const study = md && md.get ? md.get('generalStudyModule', img.imageId) : null;
      const ds = img.data && img.data.string ? img.data : null;
      return {
        modality: (series && series.modality) || (ds && ds.string('x00080060')) || null,
        study: (study && study.studyInstanceUID) || (ds && ds.string('x0020000d')) || null,
        desc: String((series && series.seriesDescription) || (ds && ds.string('x0008103e')) || '').trim().toLowerCase(),
        color: !!img.color,
      };
    } catch (e) { return null; }
  }

  // Is OnePacs's Link (toolbar button / L key) on? Read from the button's look:
  // an "active"-type class or aria-pressed, or its colour turning blue like other
  // active toolbar buttons (e.g. Ref). Returns null if the button can't be found.
  const rgb = (c) => (c.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
  const isBlue = (c) => { const [r, , b] = rgb(c); return b - r > 60 && b > 150; };
  function toolbarItem(name) {
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('[data-pan-revert-ui]')) continue;
      if (ownText(el) === name && visible(el) && el.getBoundingClientRect().top < 160) return el;
    }
    return null;
  }
  // OnePacs's viewer is OHIF v1: its Link tool is OHIF.viewer.stackImagePositionOffsetSynchronizer.
  function ohifLink() {
    try {
      const s = PAGE.OHIF && PAGE.OHIF.viewer && PAGE.OHIF.viewer.stackImagePositionOffsetSynchronizer;
      if (!s) return null;
      const active = typeof s.isActive === 'function' ? !!s.isActive() : !!s.active;
      let els = [];
      if (Array.isArray(s.syncedViewports)) els = s.syncedViewports.map((v) => (v && v.element) || v);
      if (!els.length && s.synchronizer && s.synchronizer.getSourceElements) els = s.synchronizer.getSourceElements() || [];
      return { active, els: els.filter((e) => e && e.nodeType === 1) };
    } catch (e) { return null; }
  }
  let linkSource = '';
  function linkIsOn() {
    const o = ohifLink();
    if (o) { linkSource = 'OHIF'; return o.active; }
    const btn = document.getElementById('linkStackScroll');            // the toolbar Link button
    if (btn) { linkSource = 'button'; return btn.classList.contains('active') || btn.getAttribute('aria-pressed') === 'true'; }
    linkSource = 'look';
    const el = toolbarItem('Link');
    if (!el) return null;
    for (let a = el, i = 0; a && i < 4; a = a.parentElement, i++) {
      if (a.getAttribute('aria-pressed') === 'true') return true;
      const cls = typeof a.className === 'string' ? a.className : '';
      if (/(^|[\s_-])(active|selected|toggled|checked|pressed|linked)([\s_-]|$)/i.test(cls)) return true;
    }
    const icon = el.parentElement && el.parentElement.querySelector('svg,i,img,span:not(:empty)');
    const colors = [getComputedStyle(el).color].concat(icon && icon !== el ? [getComputedStyle(icon).color] : []);
    return colors.some(isBlue);
  }

  function linkedTargets(src, info) {
    const link = linkIsOn();
    if (link !== true) { dbg(link === null ? 'W/L sync: Link button not found, nothing synced' : 'W/L sync: Link is off'); return []; }
    const o = ohifLink();
    if (o && o.els.length >= 2 && o.els.includes(src)) {
      // Exactly the panes OnePacs linked (same modality still required).
      return enabledEls().filter((el) => el !== src && o.els.includes(el) && visible(el))
        .filter((el) => { const i = imageInfo(el); return i && !i.color && i.modality && i.modality === info.modality; });
    }
    const others = enabledEls().filter((el) => el !== src && visible(el));
    const groups = syncGroups.filter((g) => {
      try { return (g.getSourceElements ? g.getSourceElements() : []).concat(g.getTargetElements ? g.getTargetElements() : []).includes(src); } catch (e) { return false; }
    });
    let pool;
    if (groups.length) {
      const set = new Set();
      groups.forEach((g) => (g.getSourceElements() || []).concat(g.getTargetElements() || []).forEach((el) => set.add(el)));
      pool = others.filter((el) => set.has(el));
    } else if (cfg.wlSyncScope === 'all') {
      pool = others;
    } else {
      pool = others.filter((el) => { const i = imageInfo(el); return i && i.study && i.study !== info.study; });   // priors
    }
    // Every pane of the same modality, whatever the layout or series description.
    return pool.filter((el) => { const i = imageInfo(el); return i && !i.color && i.modality && i.modality === info.modality; });
  }

  function onRendered(ev) {
    if (!cfg.wlSync || !cfg.enabled) return;
    const src = ev.currentTarget;
    let vp;
    try { vp = cs().getViewport(src); } catch (e) { return; }
    if (!vp || !vp.voi) return;
    const key = Math.round(vp.voi.windowWidth * 100) / 100 + '/' + Math.round(vp.voi.windowCenter * 100) / 100;
    const prev = lastVoi.get(src);
    lastVoi.set(src, key);
    if (prev === undefined || prev === key) return;                 // first sight or nothing changed
    if (expected.get(src) === key) { expected.delete(src); return; } // our own change echoing back
    // Only follow changes the radiologist made in this pane in the last 2 s (not OnePacs loading a new series).
    if (!lastInput.els.includes(src) || Date.now() - lastInput.t > 2000) return;
    if (vp.voiLUT) return;
    const info = imageInfo(src);
    if (!info || !info.modality || info.color) return;
    const targets = linkedTargets(src, info);
    for (const t of targets) {
      try {
        const tv = cs().getViewport(t);
        if (!tv || !tv.voi || tv.voiLUT) continue;
        tv.voi.windowWidth = vp.voi.windowWidth;
        tv.voi.windowCenter = vp.voi.windowCenter;
        expected.set(t, key); lastVoi.set(t, key);
        cs().setViewport(t, tv);                                      // display setting only
      } catch (e) { log('W/L sync failed for a pane: ' + e.message); }
    }
    if (targets.length) {
      wlSummary = 'W/L ' + Math.round(vp.voi.windowWidth) + ' / ' + Math.round(vp.voi.windowCenter) + ' → ' + targets.length + ' linked ' + info.modality + ' pane' + (targets.length > 1 ? 's' : '');
      clearTimeout(wlToastTimer);
      wlToastTimer = setTimeout(() => { if (cfg.wlSyncToast) toast(wlSummary, 1500); log(wlSummary); }, 400);
    }
  }

  function noteInput(e) {
    // Remember which pane he is working in: the pane under the pointer, or for keys (W/L presets) the pane under the mouse.
    if (!cfg.wlSync || !cs()) return;
    if (!e.isTrusted) return;
    if (e.type === 'keydown') {
      // A preset key changes the selected pane: the one under the mouse or the one last clicked.
      const under = paneOf(document.elementFromPoint(lastXY.x, lastXY.y) || document.body);
      lastInput = { els: [under, lastClickPane].filter(Boolean), t: Date.now() };
      return;
    }
    const p = paneOf(e.target);
    if (!p) return;
    if (e.type === 'mousedown') lastClickPane = p;
    lastInput = { els: [p], t: Date.now() };
  }
  const lastXY = { x: 0, y: 0 };

  function hookPanes() {
    if (!cs()) return;
    const evName = (cs().EVENTS && cs().EVENTS.IMAGE_RENDERED) || 'cornerstoneimagerendered';
    for (const el of enabledEls()) {
      if (hooked.has(el)) continue;
      hooked.add(el);
      el.addEventListener(evName, onRendered);
      try { const vp = cs().getViewport(el); if (vp && vp.voi) lastVoi.set(el, Math.round(vp.voi.windowWidth * 100) / 100 + '/' + Math.round(vp.voi.windowCenter * 100) / 100); } catch (e) {}
    }
  }

  function activateWlSync() {
    hookSynchronizer();
    // Registered early so it sees presses before chords or the ring handle them.
    window.addEventListener('mousedown', noteInput, true);
    window.addEventListener('wheel', noteInput, { capture: true, passive: true });
    window.addEventListener('keydown', noteInput, true);
    // v3.86.0: while a button is held (a W/L drag, the Left+Right chord) the pane stays "the one being
    // worked in". Before, the linked panes stopped following 2 s into a long drag and were left behind.
    window.addEventListener('mousemove', (e) => { if (e.isTrusted) { lastXY.x = e.clientX; lastXY.y = e.clientY; if (e.buttons && lastInput.els.length) lastInput.t = Date.now(); } }, { capture: true, passive: true });
    hookPanes();
    every(1500, 'W/L hooks', () => { hookSynchronizer(); hookPanes(); });   // new panes after layout/series changes
  }


  // ---------------------------------------------------------------------------
  // Series window: the viewer's Series / priors list in a separate window.
  //   Left: OnePacs's study list (it already picks the relevant priors), newest first. Right: the series
  //   thumbnails of each picked study in its own horizontal row, so several
  //   priors can be seen at once. Top: a live map of the viewer's panes. Drag a
  //   thumbnail onto a pane on the map, or click it to load it into the selected
  //   pane. It is all read from the viewer's own Series list, which stays in the
  //   page (closed with OnePacs's "Series" button) because loading goes through it.
  //   Nothing is sent anywhere: the window belongs to this viewer tab and only
  //   shows what the viewer already shows.
  // ---------------------------------------------------------------------------
  const SW_NAME = 'onepacs-series-window';
  const SW_TOKEN = Math.random().toString(36).slice(2);
  let swWin = null, swObs = null, swObsRoot = null, swRoot = null, swClosedNative = false;
  let swRenderTimer = null, swTick = null, swBadge = null, swBusy = false, swRenderFirst = 0;
  const swStudiesMemo = { t: 0, v: null };

  // v3.21.0: numeric dates must use ONE separator throughout (12/13/2026, 2026-12-13,
  // 13.12.2026), so a description like "22.5-31.5 KG" is never taken for a date.
  const SW_DATE = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{4}\b|\b(?:\d{1,2}([\/-])\d{1,2}\2\d{2,4}|\d{4}([\/.-])\d{1,2}\3\d{1,2}|\d{1,2}\.\d{1,2}\.\d{4})\b/i;
  // Just the date part of a line (never the rest of the text), or '' if there is none.
  function swDateOnly(line) { const m = String(line || '').match(SW_DATE); return m ? m[0].replace(/\s+/g, ' ').trim() : ''; }
  const hasThumb = (el) => !!el.querySelector('canvas, img');
  const thumbsIn = (el) => el.querySelectorAll('canvas, img').length;

  // The viewer's own list: OHIF's study browser, or failing that the block of
  // dated study entries left of the images.
  function swFindRoot() {
    if (swRoot && swRoot.isConnected && SW_DATE.test(swRoot.textContent || '')) return swRoot;
    const panes = bigPanes();
    // Only a block that holds study dates and no image pane counts (OnePacs keeps
    // other, empty panels with similar class names in the page).
    const noPanes = (el) => !panes.some((p) => el.contains(p)) && !el.closest('[data-pan-revert-ui]') && SW_DATE.test(el.textContent || '');
    const sels = ['.studyBrowser', '[class*="studyBrowser"]', '[class*="study-browser"]', '[class*="StudyBrowser"]', '.sidebar-left', '[class*="sidebar-left"]', '[class*="sidebarLeft"]', '[class*="leftSidebar"]'];
    let best = null;
    for (const s of sels) {
      let list = [];
      try { list = [...document.querySelectorAll(s)]; } catch (e) {}
      for (const el of list) if (noPanes(el) && (!best || el.contains(best))) best = el;
    }
    if (!best && Date.now() - (swFindRoot.scanT || 0) > 4000) {
      swFindRoot.scanT = Date.now();   // v3.19: this whole-page scan runs at most every 4 s
      // Heuristic: common ancestor of the dated study rows on the left.
      const dated = [...document.body.querySelectorAll('*')].filter((el) => SW_DATE.test(ownText(el)) && !el.closest('[data-pan-revert-ui]') && el.getBoundingClientRect().left < innerWidth / 3);
      if (dated.length) {
        let a = dated.length > 1 ? commonAncestor(dated) : dated[0].parentElement;
        while (a && a.parentElement && a.parentElement !== document.body && noPanes(a.parentElement)) a = a.parentElement;
        if (a && noPanes(a)) best = a;
      }
    }
    swRoot = best || null;
    if (!swRoot && Date.now() - (swFindRoot.t || 0) > 5000) { swFindRoot.t = Date.now(); log('series list not found (' + panes.length + ' image panes)'); }
    return swRoot;
  }

  // Is this element (in the viewer's list) a series thumbnail entry? Returns the entry.
  function seriesEntryOf(el, root) {
    if (!el || !root || !root.contains(el)) return null;
    const known = el.closest('.thumbnailEntry, [class*="thumbnailEntry"], [class*="thumbnail-entry"], [class*="seriesThumbnail"], [class*="series-thumbnail"]');
    if (known && root.contains(known)) return known;
    let n = el;
    while (n && n !== root && !hasThumb(n)) n = n.parentElement;
    if (!n || n === root || SW_DATE.test(n.textContent || '')) return null;      // reached a study row, not a series
    while (n.parentElement && n.parentElement !== root && thumbsIn(n.parentElement) === 1 && !SW_DATE.test(n.parentElement.textContent || '')) n = n.parentElement;
    return n;
  }

  // Meteor globals (OHIF v1): window.X, or Meteor's package registry.
  function pkg(name) {
    try {
      if (PAGE[name]) return PAGE[name];
      const P = PAGE.Package || {};
      for (const k of Object.keys(P)) if (P[k] && P[k][name]) return P[k][name];
    } catch (e) {}
    return null;
  }
  // Image panes (cornerstone also draws the thumbnails, so skip small ones).
  // Always in document order (= OHIF's viewport index). cornerstone lists elements in
  // the order they were enabled, which changes when panes are reloaded (e.g. the panes
  // put back after a layout grows), and then the selected pane's index pointed at the
  // wrong pane (v3.62.3 fix: clicking pane 2 highlighted pane 4 and back).
  const bigPanes = () => enabledEls().filter((el) => { const r = outerRect(el); return r.height >= 180 && r.width >= 160 && r.width * r.height >= innerWidth * innerHeight * 0.03 && visible(el); })
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  // Panes in OHIF's order (document order = viewport index).
  // v3.49.3: EMPTY panes count too ("Please drag a stack here"). OnePacs doesn't
  // enable cornerstone on a pane with no series, so it isn't an enabled element; the
  // pane's own OHIF box (.imageViewerViewport) or the box around that text stands in,
  // so the map shows it and a series can be dropped or clicked into it.
  const SW_EMPTY_RE = /drag\s+(a\s+)?(stack|series)\s+here/i;
  let swEmptyMemo = { t: 0, v: [] };
  function swEmptySlots(en) {
    if (Date.now() - swEmptyMemo.t < 250 && swEmptyMemo.v.every((x) => x.isConnected)) return swEmptyMemo.v;
    const big = (el) => { const r = el.getBoundingClientRect(); return r.height >= 120 && r.width >= 120 && visible(el); };
    const free = (el) => !el.closest('[data-pan-revert-ui]') && !en.some((p) => p === el || p.contains(el) || el.contains(p));
    const out = [];
    for (const el of document.querySelectorAll('.imageViewerViewport, [class*="emptyViewport"], [class*="empty-viewport"]')) if (free(el) && big(el) && !out.some((o) => o.contains(el) || el.contains(o))) out.push(el);
    if (!out.length) {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue && n.nodeValue.length < 200 && SW_EMPTY_RE.test(n.nodeValue) ? 1 : 3) });
      for (let n = w.nextNode(), k = 0; n && k < 16; n = w.nextNode(), k++) {
        let el = n.parentElement;
        while (el && el.parentElement && el.parentElement !== document.body && !big(el)) el = el.parentElement;
        // Grow to the pane's box: the largest ancestor that holds no other pane or empty text.
        while (el && el.parentElement && el.parentElement !== document.body && free(el.parentElement) && (el.parentElement.textContent.match(new RegExp(SW_EMPTY_RE.source, 'gi')) || []).length === 1) el = el.parentElement;
        if (el && big(el) && free(el) && !out.some((o) => o.contains(el) || el.contains(o))) out.push(el);
      }
    }
    swEmptyMemo = { t: Date.now(), v: out };
    return out;
  }
  function swPanes() {
    const en = bigPanes();
    let all = en;
    try { const e = swEmptySlots(en); if (e.length) all = en.concat(e); } catch (er) {}
    return all.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  }
  function swActiveIndex(panes) {
    try { const v = pkg('Session') && pkg('Session').get('activeViewport'); if (typeof v === 'number' && panes[v]) return v; } catch (e) {}
    const i = panes.findIndex((p) => p.closest('.imageViewerViewport.active, [class*="viewport"].active, [class*="Viewport"].active'));
    if (i >= 0) return i;
    const j = panes.indexOf(lastClickPane);
    return j >= 0 ? j : 0;
  }
  const imageIdOf = (el) => { try { const en = cs().getEnabledElement(el); return (en && en.image && en.image.imageId) || ''; } catch (e) { return ''; } };

  function mouse(el, type, x, y, buttons) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, screenX: x + (window.screenX || 0), screenY: y + (window.screenY || 0), button: 0, buttons }));
  }

  // Load a series into pane `idx`. Tries OHIF's own call, then its double-click
  // (loads into the active pane), then a synthetic drag onto the pane. Each try is
  // checked by watching the pane's image change.
  let swLoadCounted = false;   // v4.14.0: the caller already counted this swap with the image-load guard
  async function swLoad(entry, idx, putBack) {
    if (!putBack && idx === NSG.watchIdx) nsgSeq++;   // v4.5.0: a load asked for here ends the watch on that pane
    if (entry && entry.__apDs) { try { cmpSoon(); } catch (e) {} return apLoadInto(entry.__apDs, idx); }   // v3.96.0: a study added from Study History
    try { cmpSoon(); } catch (e) {}
    const panes = swPanes();
    const pane = panes[idx];
    if (!pane) return false;
    // v4.14.0: counted (and, for a put-back, limited) by the image-load guard, once whatever way loads it
    if (!swLoadCounted && !lgAllow('swap', putBack ? 'put back' : 'pane load', putBack ? 'auto' : 'user')) return false;
    const before = imageIdOf(pane);
    // Loaded = OHIF now lists the wanted series for that pane (set at once, before
    // the images arrive), or the pane shows a different image. OHIF can swap the
    // pane's element, so the pane is looked up again.
    const want = entryIds({ entry });
    const vdIds = () => { try { const O = pkg('OHIF'); const vd = O.viewerbase.layoutManager.viewportData[idx]; return vd ? [vd.displaySetInstanceUid, vd.seriesInstanceUid].filter(Boolean).map(String) : []; } catch (e) { return []; } };
    const vdBefore = vdIds().join();
    const isNow = () => {
      const v = vdIds();
      if (want.length && v.length && v.join() !== vdBefore && v.some((x) => want.includes(x))) return true;
      if (want.length && v.length && v.some((x) => want.includes(x)) && vdBefore && vdBefore.split(',').some((x) => want.includes(x))) return true;   // already showing it
      const cur = swPanes()[idx] || pane;
      return [cur, pane].some((el) => imageIdOf(el) && imageIdOf(el) !== before);
    };
    const changed = (ms) => waitFor(isNow, ms, 30);
    const tries = [];
    // 1. OHIF v1: layoutManager.rerenderViewportWithNewDisplaySet(index, displaySet)
    tries.push(['OHIF', () => {
      const O = pkg('OHIF');
      const lm = O && O.viewerbase && O.viewerbase.layoutManager;
      const B = pkg('Blaze');
      if (!lm || typeof lm.rerenderViewportWithNewDisplaySet !== 'function' || !B || !B.getData) return false;
      for (const n of [entry, entry.querySelector('canvas, img'), ...entry.querySelectorAll('*')].filter(Boolean)) {
        let d = null; try { d = B.getData(n); } catch (e) {}
        const set = d && ((d.thumbnail && d.thumbnail.stack) || d.stack || d.displaySet);
        if (set) { lm.rerenderViewportWithNewDisplaySet(idx, set); return true; }
      }
      return false;
    }]);
    // 2. Make the pane active, then OHIF's double-click on the thumbnail.
    tries.push(['double-click', () => {
      try { if (pkg('Session')) pkg('Session').set('activeViewport', idx); } catch (e) {}
      const t = entry.querySelector('canvas, img') || entry;
      const r = t.getBoundingClientRect();
      t.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, detail: 2 }));
      return true;
    }]);
    // 3. Drag the thumbnail onto the pane, like a person would.
    tries.push(['drag', async () => {
      const t = entry.querySelector('canvas, img') || entry;
      const r = t.getBoundingClientRect(), p = pane.getBoundingClientRect();
      const sx = r.left + r.width / 2, sy = r.top + r.height / 2, ex = p.left + p.width / 2, ey = p.top + p.height / 2;
      mouse(t, 'mousedown', sx, sy, 1);
      for (let k = 1; k <= 6; k++) {
        const x = sx + (ex - sx) * k / 6, y = sy + (ey - sy) * k / 6;
        mouse(document.elementFromPoint(x, y) || document, 'mousemove', x, y, 1);
        await sleep(16);
      }
      mouse(document.elementFromPoint(ex, ey) || pane, 'mouseup', ex, ey, 0);
      return true;
    }]);
    // The way that worked last time goes first, with more time to finish.
    tries.sort((a, b) => (b[0] === cfg.swHow) - (a[0] === cfg.swHow));
    for (const [name, fn] of tries) {
      let ok = false;
      try { ok = await fn(); } catch (e) { log('series load (' + name + ') failed: ' + e.message); }
      if (ok && await changed(name === cfg.swHow ? 2500 : 700)) {
        log('series loaded via ' + name);
        if (cfg.swHow !== name) { cfg.swHow = name; save(); }
        return name;
      }
    }
    return false;
  }

  // --- What the viewer's list holds: studies (newest first) and their series ---
  const SW_STOP = new Set('CT MR MRI XR DX CR US NM PT PET MG RF XA OT SR W WO WITH WITHOUT AND OF THE CONTRAST CON IV TEST VIEW VIEWS VW 1 2 3 4 EXAM STUDY LEFT RIGHT LT RT BILAT BILATERAL LIMITED COMPLETE'.split(' '));
  const swWords = (s) => new Set(String(s || '').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 1 && !SW_STOP.has(w)));
  const textLines = (el) => String(el.innerText || el.textContent || '').split('\n').map((s) => s.trim()).filter(Boolean);


  // Body regions named in a study description. A word can belong to more than one
  // region so neighbours match (ankle ~ foot, ankle ~ tib/fib, hip ~ pelvis…).
  const SW_REGIONS = [
    [/\b(head|brain|skull|cranial|cranium|intracranial|iac|pituitary|sella|orbit|orbits|face|facial|sinus|sinuses|maxillofacial|mandible|tmj|cta head)\b/i, ['head']],
    [/\b(neck|soft tissue neck|thyroid|larynx|carotid)\b/i, ['neck']],
    [/\b(c[- ]?spine|cervical)\b/i, ['cspine', 'neck']],
    [/\b(t[- ]?spine|thoracic spine)\b/i, ['tspine']],
    [/\b(l[- ]?spine|lumbar|lumbosacral|ls spine|sacrum|sacral|coccyx|si joints?)\b/i, ['lspine']],
    [/\b(spine|scoliosis|whole spine)\b/i, ['cspine', 'tspine', 'lspine']],
    [/\b(chest|thorax|thoracic(?! spine)|lung|lungs|pulmonary|pe|rib|ribs|sternum|cardiac|heart|coronary|cxr|mediastin\w*)\b/i, ['chest']],
    [/\b(abdomen|abd|abdominal|liver|hepatic|pancrea\w*|spleen|renal|kidney|kidneys|urogram|kub|gallbladder|ruq|biliary|bowel|enterography|aorta)\b/i, ['abdomen']],
    [/\b(pelvis|pelvic|bladder|prostate|uterus|ovar\w*|rectum|hip|hips|sacroiliac)\b/i, ['pelvis']],
    [/\b(hip|hips|femur|femoral)\b/i, ['hip']],
    [/\b(knee|knees|patella|patellar)\b/i, ['knee']],
    [/\b(tib\/?fib|tibia|fibula|lower leg|leg)\b/i, ['leg', 'ankle', 'knee']],
    [/\b(ankle|ankles|mortise)\b/i, ['ankle', 'foot', 'leg']],
    [/\b(foot|feet|toe|toes|calcaneus|heel|metatarsal\w*|hallux)\b/i, ['foot', 'ankle']],
    [/\b(shoulder|shoulders|clavicle|scapula|ac joint|humerus)\b/i, ['shoulder']],
    [/\b(elbow|elbows|forearm|radius|ulna)\b/i, ['elbow']],
    [/\b(wrist|wrists|scaphoid|hand|hands|finger|fingers|thumb|carpal|metacarpal\w*)\b/i, ['hand']],
    [/\b(breast|breasts|mammo\w*)\b/i, ['breast']],
  ];
  function regionsOf(desc) {
    const out = new Set();
    for (const [re, rs] of SW_REGIONS) {
      if (!re.test(desc || '')) continue;
      // Plain "spine" only when no level (cervical / thoracic / lumbar) is named.
      if (rs.length === 3 && rs[0] === 'cspine' && (out.has('cspine') || out.has('tspine') || out.has('lspine'))) continue;
      rs.forEach((r) => out.add(r));
    }
    // "CT abdomen pelvis" etc. cover both.
    return out;
  }

  // v3.19: cached for 1 s (and dropped as soon as the list changes).
  // --- v3.46: linked studies -------------------------------------------------
  // A study is "linked" (read together with the current one) when OnePacs marks its row,
  // when OHIF opened it together with the current study, or when the radiologist taps
  // the 🔗 button on its row in the pop-out list. Linked studies are blue like the current.
  const swLinkedManual = new Map();   // study key -> true / false (set by hand); cleared when the current study changes
  let swLinkedFor = '', swLinkedInfo = '';
  // v3.48.0: exams linked in the reporting window (read there, sent here).
  function LNK_STORE_() { return 'onepacs-helper-linked-exams'; }
  let rptLinked = null;
  // v3.49.2: redraw the pop-out, map and pane frames right away when the report's links change.
  let rptLinkedSig = '';
  function rptLinkedTake(m) {
    if (!(m && m.type === 'linked-exams' && m.host === location.host)) return;
    rptLinked = m;
    const sig = JSON.stringify(m.rows || []);
    if (sig === rptLinkedSig) return;
    rptLinkedSig = sig;
    try { swStudiesMemo.t = 0; swCurMemo.t = 0; priorMemo.t = 0; } catch (e) {}
    try { if (swDoc()) { swRender(); swMapRender(true); } } catch (e) {}
    try { paneBorderTick(); } catch (e) {}
    try { paneDateTick(); } catch (e) {}
  }
  function rptLinkedAsk() { try { const b = new BroadcastChannel(CMP_CHANNEL_()); b.postMessage({ type: 'linked-request', t: Date.now() }); setTimeout(() => { try { b.close(); } catch (e) {} }, 500); } catch (e) {} }
  function rptLinkedListen() {
    try { rptLinkedTake(JSON.parse(localStorage.getItem(LNK_STORE_()) || 'null')); } catch (e) {}
    try { const bc = new BroadcastChannel(CMP_CHANNEL_()); bc.addEventListener('message', (e) => rptLinkedTake(e.data)); } catch (e) {}
    window.addEventListener('storage', (e) => { if (e.key === LNK_STORE_() && e.newValue) try { rptLinkedTake(JSON.parse(e.newValue)); } catch (er) {} });
    rptLinkedAsk();
    every(10000, 'ask report for links', () => { if (!rptLinked || Date.now() - rptLinked.t > 30000) rptLinkedAsk(); }, true);   // v3.52.0
  }

  // --- v3.96.0: every Study History prior in the viewer --------------------------
  // OnePacs opens the viewer with the current study plus the priors its server picks
  // (same exam name, about 10). The reporting window's Study History lists them all.
  // The viewer asks that window for its list (BroadcastChannel only, nothing stored) and the
  // pop-out lists the missing priors (no server work). Only when one is CLICKED there does the
  // viewer ask OnePacs for it, through OnePacs's own viewer call ('getStudies', the READ the
  // viewer makes when it opens, sent with this viewer's own saved request), and add it to the
  // viewer's study list the way the viewer adds its own. (Owner's ask, Dec 18: no needless load
  // on OnePacs's servers, so nothing is fetched ahead of time.)
  // Safety: only a reporting window whose Study History holds this viewer's current study
  // answers, and a study is added only if its patient ID matches the current study's.
  const AP = { state: 'off', why: '', asked: 0, hist: null, load: new Map(), added: [], skipped: [], failed: [], calls: 0, ms: 0, lastErr: '' };
  function apReq() {
    const id = (location.pathname.match(/\/view\/([^/?#]+)/) || [])[1];
    if (!id) return null;
    try {
      const all = JSON.parse(localStorage.getItem('OPWEBV-studyMetadataRequests') || 'null');
      const e = Array.isArray(all) ? all.filter((x) => x && x.requestId === id).pop() : all && all[id];
      const r = e && (e.studyMetadataRequest || e);
      return r && Array.isArray(r.studyUids) && r.studyUids.length ? r : null;
    } catch (e) { return null; }
  }
  function apViewerStudies() {
    try { const O = pkg('OHIF'); const c = O && O.viewer && O.viewer.Studies; const a = c && (typeof c.all === 'function' ? c.all() : null); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  const apUid = (s) => s && String(s.studyInstanceUid || s.studyInstanceUID || '');
  const apOn = () => cfg.allPriors !== false && cfg.enabled;
  function apAsk() {
    const req = apReq(); if (!req) { AP.state = 'waiting'; AP.why = 'this viewer\u2019s opening request was not found'; return; }
    AP.asked++; AP.askId = AP.askId || ('h' + Date.now().toString(36));
    try { const b = new BroadcastChannel(CMP_CHANNEL_()); b.postMessage({ type: 'history-request', id: AP.askId, uid: String(req.studyUids[0]), host: location.host, t: Date.now() }); setTimeout(() => { try { b.close(); } catch (e) {} }, 500); } catch (e) {}
    if (AP.state === 'off' || AP.state === 'waiting') { AP.state = 'asking'; AP.why = 'waiting for the reporting window (this case\u2019s report must be open)'; }
  }
  function apInsert(st) {
    const O = pkg('OHIF'); const v = O && O.viewer;
    if (!v || !v.Studies || typeof v.Studies.insert !== 'function') throw new Error('the viewer\u2019s study list is not reachable');
    const uid = apUid(st);
    if (apViewerStudies().some((s) => apUid(s) === uid)) return 'already there';
    const MD = (O.metadata && O.metadata.StudyMetadata) || (O.viewerbase && O.viewerbase.metadata && O.viewerbase.metadata.StudyMetadata);
    let sm = null;
    if (MD) {
      sm = new MD(st, uid);
      let ds = st.displaySets;
      if (!Array.isArray(ds) || !ds.length) { const SM = O.viewerbase && O.viewerbase.sortingManager; ds = SM && typeof SM.getDisplaySets === 'function' ? SM.getDisplaySets(sm) : []; st.displaySets = ds; }
      try { if (typeof sm.setDisplaySets === 'function') sm.setDisplaySets(ds); } catch (e) {}
    }
    const ref = apViewerStudies()[1] || apViewerStudies()[0];
    if (ref && 'selected' in ref && !('selected' in st)) st.selected = ref.selected;
    try { if (O.viewerbase && typeof O.viewerbase.updateMetaDataManager === 'function') O.viewerbase.updateMetaDataManager(st); } catch (e) {}
    v.Studies.insert(st);
    try { if (sm && v.StudyMetadataList && typeof v.StudyMetadataList.insert === 'function') v.StudyMetadataList.insert(sm); } catch (e) {}
    try { if (v.data && Array.isArray(v.data.studyInstanceUids) && !v.data.studyInstanceUids.includes(uid)) v.data.studyInstanceUids.push(uid); } catch (e) {}
    return 'added';
  }
  const apRedraw = () => { try { swStudiesMemo.t = 0; swCurMemo.t = 0; if (swDoc()) { swRender(); swMapRender(true); } } catch (e) {} };
  // One prior, on a click in the pop-out: the only time the server is asked.
  async function apFetchOne(uid) {
    const was = AP.load.get(uid);
    if (was && was.st !== 'failed') return;
    const done = (st, why) => { AP.load.set(uid, { st, why: why || '', t: Date.now() }); apRedraw(); };
    done('loading');
    const M = pkg('Meteor'); const req = apReq();
    if (!M || typeof M.call !== 'function' || !req) return done('failed', !req ? 'this viewer\u2019s opening request was not found' : 'OnePacs\u2019s server connection is not reachable');
    const cur = apViewerStudies();
    const main = cur.find((x) => apUid(x) === String(req.studyUids[0])) || cur[0];
    const pid = main && main.patientId != null ? String(main.patientId) : '';
    if (!pid) return done('failed', 'the current study has no patient ID to check against');
    const q = JSON.parse(JSON.stringify(req)); q.studyUids = [uid]; q.includeHistory = false;
    const wado = M.settings && M.settings.public && M.settings.public.OnePacsWADOUrl;
    const t0 = performance.now(); AP.calls++;
    const r = await new Promise((res) => {
      const timer = setTimeout(() => res({ err: 'no answer in 60 s' }), 60000);
      try { M.call('getStudies', q, wado, (e, n) => { clearTimeout(timer); res(e ? { err: String(e.error || '') + ' ' + String(e.reason || e.message || '') } : { n }); }); }
      catch (e) { clearTimeout(timer); res({ err: e.message }); }
    });
    AP.ms += performance.now() - t0;
    if (r.err) { AP.failed.push(uid); AP.lastErr = r.err.slice(0, 160); return done('failed', 'OnePacs answered: ' + r.err.slice(0, 80)); }
    const cases = r.n && Array.isArray(r.n.studiesToOpen) ? r.n.studiesToOpen : [];
    const c = cases.find((x) => x && String(x.primaryStudyUid) === uid);
    const st = c && Array.isArray(c.studies) ? c.studies.find((x) => apUid(x) === uid) : null;
    if (!st) { AP.failed.push(uid); return done('failed', 'OnePacs sent nothing for this study'); }
    if (String(st.patientId == null ? '' : st.patientId) !== pid) { AP.skipped.push(uid); return done('failed', 'not the same patient, so it was not added'); }   // never another patient's study
    try { apInsert(st); AP.added.push(uid); } catch (e) { AP.failed.push(uid); AP.lastErr = 'add: ' + e.message; return done('failed', 'the viewer did not take it: ' + e.message); }
    log('all priors: added one prior on click (' + Math.round(performance.now() - t0) + ' ms)');
    done('loaded');
    setTimeout(apRedraw, 600); setTimeout(apRedraw, 2500); setTimeout(apRedraw, 4500);
  }
  // Rows for the pop-out's list: Study History priors the viewer doesn't have (or loaded on
  // click but not shown in OnePacs's own list). real = the rows read from OnePacs's list.
  // v4.7.1: a Study History row's date/time as the reporting window SHOWS it (its time zone),
  // the year taken from the raw value (Study History shows "12/19 18:36"). Falls back to the raw value.
  function apShownOk(x) {
    if (!x || typeof x !== 'object') return null;
    const n = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
    const o = { mo: n(x.mo), d: n(x.d), h: n(x.h), mi: n(x.mi), y: n(x.y) };
    return o.mo && o.d && o.h != null && o.mi != null ? o : null;
  }
  function apHistDate(r) {
    const raw = r.t != null ? new Date(r.t) : null;
    const x = r.shown;
    if (!x) return raw;
    let best = null;
    const years = x.y ? [x.y] : raw && !isNaN(raw) ? [raw.getFullYear() - 1, raw.getFullYear(), raw.getFullYear() + 1] : [];
    for (const y of years) {
      const c = new Date(y, x.mo - 1, x.d, x.h, x.mi);
      if (!best || (raw && Math.abs(c - raw) < Math.abs(best - raw))) best = c;
    }
    return best || raw;
  }
  function apVirtualStudies(real) {
    if (!apOn() || !AP.hist || !AP.hist.length) return [];
    const all = apViewerStudies();
    const inViewer = new Set(all.map(apUid));
    const listed = new Set(); for (const s of real) { try { const u = ohifUidOf(s, all); if (u) listed.add(u); } catch (e) {} }
    const out = [];
    for (const r of AP.hist) {
      if (listed.has(r.uid)) continue;
      if (inViewer.has(r.uid) && !AP.load.has(r.uid)) continue;   // opened with the viewer: OnePacs lists it itself
      const d = apHistDate(r);
      const ok = d && !isNaN(d);
      const dateText = ok ? MON3[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() : '';
      const timeText = ok ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : '';
      const key = 'sh|' + r.uid;
      const L = AP.load.get(r.uid);
      const series = L && L.st === 'loaded' ? apSeriesOf(all.find((x) => apUid(x) === r.uid), key) : [];
      out.push({ i: 1000 + out.length, virtual: true, uid: r.uid, item: null, header: null, dEl: null, modEl: null, descEl: null, mod: String(r.mod || '').replace(/\\/g, ' ').trim(), desc: String(r.desc || 'Study'), dateText, timeText, when: ok ? d.getTime() : null, series, key });
    }
    return out;
  }
  // OnePacs's own list doesn't redraw for a study added later (seen on the real viewer, Dec 18),
  // so the pop-out shows that study's series itself, from the viewer's own display sets. Each
  // gets a stand-in "entry" (a detached element carrying the display set) so the usual click,
  // drag and Page Up/Down paths load it with OHIF's rerenderViewportWithNewDisplaySet, and one
  // small thumbnail drawn from the series' first image (only for a study he clicked).
  const AP_SER = new Map();
  function apSeriesOf(st, skey) {
    if (!st) return [];
    if (AP_SER.has(skey)) return AP_SER.get(skey);
    let sets = []; try { sets = typeof st.getDisplaySets === 'function' ? st.getDisplaySets() : st.displaySets; } catch (e) {}
    if (!Array.isArray(sets)) sets = [];
    const out = sets.map((ds, k) => {
      const g = (n) => { try { return typeof ds.getAttribute === 'function' ? ds.getAttribute(n) : ds[n]; } catch (e) { return ds[n]; } };
      const entry = document.createElement('div'); entry.__apDs = ds;
      const thumb = document.createElement('canvas'); thumb.width = 128; thumb.height = 128;
      const desc = String(g('seriesDescription') || ('Series ' + (g('seriesNumber') || k + 1))).trim();
      const x = { entry, thumb, desc, count: String(g('seriesNumber') || ''), shown: false, key: skey + '#' + k + '|' + desc };
      x._ids = [g('displaySetInstanceUid'), g('seriesInstanceUid')].filter(Boolean).map(String);
      apThumb(ds, thumb);
      return x;
    });
    dedupeIds(out);
    if (out.length) AP_SER.set(skey, out);
    return out;
  }
  async function apThumb(ds, canvas) {
    try {
      const C = cs(); if (!C || typeof C.loadAndCacheImage !== 'function') return;
      const im0 = ds.images && ds.images[Math.floor((ds.images.length - 1) / 2)];
      let id = null;
      try { id = im0 && typeof im0.getImageId === 'function' ? im0.getImageId() : null; } catch (e) {}
      if (!id) { try { const O = pkg('OHIF'); id = O.viewerbase.getImageId(im0); } catch (e) {} }
      if (!id && im0 && im0.imageId) id = im0.imageId;
      if (!id) return;
      const lp = lgLoad(id, 'prior thumbnail', 'bg', (x) => C.loadAndCacheImage(x)); if (!lp) return;   // v4.14.0 guard
      const image = await lp;
      if (typeof C.renderToCanvas === 'function') C.renderToCanvas(canvas, image);
      else if (typeof image.getCanvas === 'function') { const c = image.getCanvas(); canvas.width = c.width; canvas.height = c.height; canvas.getContext('2d').drawImage(c, 0, 0); }
      try { swThumbs(); } catch (e) {}
    } catch (e) { log('all priors: thumbnail: ' + e.message); }
  }
  // --- v4.4.0: a picked prior's series at once -------------------------------------
  // OnePacs's side list shows a prior's series only once their thumbnail pictures have come from
  // the server. While the viewer is busy downloading other images that takes seconds (the gray
  // boxes the radiologist waited on, Dec 18). The viewer already holds every opened study's series
  // records (OHIF display sets), so the pop-out lists them right away: name, image count, and
  // click, drag and Page Up/Down work (they load through OHIF, like a Study History prior). The
  // picture is drawn from an image OnePacs has already downloaded or is downloading; only if there is
  // none after 3 s is one image per series asked for (v4.23.1). OnePacs's own thumbnails replace these tiles when they arrive.
  const SW_EARLY = new Map();   // study key -> { uid, list }
  const SWE = { clicks: [], shown: 0, painted: 0, moved: 0, late: 0, asked: 0, err: '' };
  const SW_EARLY_ASK_MS = 3000;   // v4.23.1: OnePacs drew nothing by then: ask for the picture ourselves
  function swEarlyStudy(s, all) {
    const want = Date.parse(s.dateText); if (isNaN(want)) return null;
    const words = (t) => new Set(String(t || '').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 1));
    const sw = words(s.desc); let best = -1, pick = null, tie = false;
    for (const st of all) {
      const x = stampOfDicom(st.studyDate, st.studyTime); if (!x) continue;
      if (Date.parse(MON3[x.mo - 1] + ' ' + x.d + ', ' + x.y) !== want) continue;
      let n = [...words(st.studyDescription)].filter((w) => sw.has(w)).length;
      if (s.timeText && st.studyTime && String(st.studyTime).replace(/\D/g, '').slice(0, 4) === s.timeText.replace(':', '')) n += 5;
      if (n > best) { best = n; pick = st; tie = false; } else if (n === best) tie = true;
    }
    return pick && !tie ? pick : null;   // two equally good matches: wait for OnePacs's own thumbnails
  }
  function swEarlySeries(s) {
    if (cfg.swEarlyTiles === false || !cfg.enabled || s.virtual) return [];
    const mods = String(s.mod || '').split(/[^A-Z]+/).filter(Boolean);
    if (mods.length && mods.every((m) => SW_NONIMAGE.test(m))) return [];
    const all = ohifStudies(); if (!all.length) return [];
    const st = swEarlyStudy(s, all); if (!st) return [];
    const uid = String(st.studyInstanceUid || st.studyInstanceUID || '');
    const m = SW_EARLY.get(s.key);
    if (m && m.uid === uid) return m.list;
    let sets = []; try { sets = typeof st.getDisplaySets === 'function' ? st.getDisplaySets() : st.displaySets; } catch (e) {}
    if (!Array.isArray(sets) || !sets.length) return [];
    const list = sets.map((ds, k) => {
      const g = (n) => { try { return typeof ds.getAttribute === 'function' ? ds.getAttribute(n) : ds[n]; } catch (e) { return ds[n]; } };
      const entry = document.createElement('div'); entry.__apDs = ds;
      const thumb = document.createElement('canvas'); thumb.width = 128; thumb.height = 128;
      const desc = String(g('seriesDescription') || ('Series ' + (g('seriesNumber') || k + 1))).trim();
      const x = { entry, thumb, desc, count: String(g('seriesNumber') || ''), shown: false, early: true, painted: false, key: s.key + '#' + k + '|' + desc };
      x._ids = [g('displaySetInstanceUid'), g('seriesInstanceUid')].filter(Boolean).map(String);
      return x;
    });
    dedupeIds(list);
    SW_EARLY.set(s.key, { uid, list }); capMap(SW_EARLY, 40);
    return list;
  }
  // The picture, only from cornerstone's own cache (an image OnePacs downloaded or is downloading).
  function swEarlyPaint(x) {
    if (x.painted || Date.now() - (x.tried || 0) < 1000) return;
    x.tried = Date.now();
    const C = cs(); const ic = C && C.imageCache;
    const imgs = x.entry && x.entry.__apDs && x.entry.__apDs.images;
    if (!ic || typeof ic.getImageLoadObject !== 'function' || !Array.isArray(imgs) || !imgs.length) return;
    const idOf = (im) => {
      try { if (im && typeof im.getImageId === 'function') return im.getImageId(); } catch (e) {}
      try { const O = pkg('OHIF'); const id = O.viewerbase.getImageId(im); if (id) return id; } catch (e) {}
      return im && im.imageId;
    };
    const draw = (p) => {
      x.painted = 'waiting';
      p.then((image) => {
        if (typeof C.renderToCanvas === 'function') C.renderToCanvas(x.thumb, image);
        else if (typeof image.getCanvas === 'function') { const c = image.getCanvas(); x.thumb.width = c.width; x.thumb.height = c.height; x.thumb.getContext('2d').drawImage(c, 0, 0); }
        else throw new Error('no way to draw');
        x.painted = true; SWE.painted++;
      }).catch((e) => { x.painted = false; if (x.asked) x.noPic = true; SWE.err = String(e && e.message || (e && e.error && e.error.message) || 'image did not load').slice(0, 80); })
        .then(() => { try { swThumbs(); } catch (e) {} });
    };
    const mid = Math.floor((imgs.length - 1) / 2);
    for (const i of [...new Set([mid, 0, imgs.length - 1])]) {
      const id = idOf(imgs[i]); if (!id) continue;
      let lo = null; try { lo = ic.getImageLoadObject(id); } catch (e) {}
      if (lo && lo.promise) { draw(lo.promise); return; }
    }
    // v4.23.1: OnePacs neither drew nor started this picture: ask for ONE image of the series (only
    // for a study he picked, through the load guard). Never a clip or tomo: that is one huge file.
    if (!x.since) x.since = Date.now();
    if (x.asked || x.noPic || Date.now() - x.since < SW_EARLY_ASK_MS) return;
    const id = idOf(imgs[mid]);
    if (!id || typeof C.loadAndCacheImage !== 'function' || (imgs.length === 1 && Number(x.entry.__apDs.numImageFrames) > 1)) { x.noPic = true; return; }
    let p = null; try { p = lgLoad(id, 'prior thumbnail', 'bg', (y) => C.loadAndCacheImage(y)); } catch (e) { x.noPic = true; return; }
    if (!p) return;   // the guard says not now: try again at the next look
    x.asked = true; SWE.asked++;
    draw(Promise.resolve(p));
  }
  function apLoadInto(ds, idx) {
    const O = pkg('OHIF'); const lm = O && O.viewerbase && O.viewerbase.layoutManager;
    if (!lm || typeof lm.rerenderViewportWithNewDisplaySet !== 'function') return false;
    lgSwap(lm, idx, ds, 'pane load', 'user');
    return 'OHIF';
  }
  // A study clicked before its row came from OnePacs's list keeps its tick when the real row shows up.
  function apMigrateSel(studies) {
    if (!swSel || !AP.load.size) return;
    const all = apViewerStudies();
    for (const s of studies) {
      if (s.virtual) continue;
      let u = ''; try { u = ohifUidOf(s, all); } catch (e) {}
      if (!u || !AP.load.has(u) || !swSel.has('sh|' + u)) continue;
      swSel.delete('sh|' + u); swSel.add(s.key);
      try { swWaitSince.delete('sh|' + u); } catch (e) {}
      setTimeout(() => { try { swEnsureOpen(s); } catch (e) {} }, 0);
    }
  }
  function apStripText(s) {
    const L = AP.load.get(s.uid);
    if (!L) return { wait: false, text: 'In Study History, not opened with the viewer. Loading\u2026' };
    if (L.st === 'loading') return { wait: true, text: 'Loading from OnePacs\u2026' };
    if (L.st === 'failed') return { wait: false, text: 'Couldn\u2019t load: ' + L.why + ' (click the row twice to try again)' };
    if (Date.now() - L.t < 4000) return { wait: true, text: 'Loaded, waiting for the viewer\u2019s list\u2026' };
    return { wait: false, text: 'Loaded, but it has no series to show. Please send \u2699 \u201cCopy the all-priors check\u201d.' };
  }
  function activateAllPriors() {
    try {
      const bc = new BroadcastChannel(CMP_CHANNEL_());
      bc.addEventListener('message', (e) => {
        const m = e.data; if (!m || m.type !== 'history-reply' || m.host !== location.host || !apOn()) return;
        const req = apReq(); if (!req || String(req.studyUids[0]) !== String(m.uid) || !Array.isArray(m.rows)) return;
        const sig = JSON.stringify(m.rows.map((r) => r && r.uid));
        const changed = sig !== AP.histSig; AP.histSig = sig;
        AP.hist = m.rows.filter((r) => r && typeof r.uid === 'string' && /^\d+(\.\d+)+$/.test(r.uid)).map((r) => ({ uid: r.uid, mod: String(r.mod || '').slice(0, 20), desc: String(r.desc || '').slice(0, 90), t: typeof r.t === 'number' ? r.t : null, shown: apShownOk(r.shown) }));
        AP.state = 'listed';
        const have = new Set(apViewerStudies().map(apUid));
        AP.why = AP.hist.filter((r) => !have.has(r.uid)).length + ' Study History priors not opened with the viewer are listed in the pop-out (loaded on click)';
        if (changed) apRedraw();
      });
    } catch (e) { AP.state = 'failed'; AP.why = 'no BroadcastChannel'; return; }
    const tick = () => {
      if (!apOn()) { if (AP.state === 'asking') AP.state = 'off'; return; }
      if (AP.state === 'listed') { if (Date.now() - (AP.listedAsk || 0) > 60000) { AP.listedAsk = Date.now(); apAsk(); } return; }   // refresh now and then (cheap: asks the reporting window only)
      if (AP.asked > 120) { AP.state = 'waiting'; AP.why = 'no reporting window with this case answered'; return; }
      if (apViewerStudies().length) apAsk();
    };
    setTimeout(tick, 1500);
    every(5000, 'ask report for its Study History', tick, true);
  }
  // ⚙ "Copy the all-priors check" (no names, IDs or UIDs: counts only)
  function apDiag() {
    const O = pkg('OHIF');
    let real = null, virt = null; try { const v = swStudiesRead(); if (v) { real = v.filter((x) => !x.virtual).length; virt = v.filter((x) => x.virtual).length; } } catch (e) {}
    const st = (k) => [...AP.load.values()].filter((x) => x.st === k).length;
    return ['All-priors check, v' + SCRIPT_VERSION + ', ' + new Date().toISOString().slice(0, 16),
      'setting: ' + (cfg.allPriors === false ? 'OFF' : 'on'),
      'state: ' + AP.state + (AP.why ? ' (' + AP.why + ')' : ''),
      'opening request found: ' + !!apReq() + ', asked the reporting window ' + AP.asked + 'x',
      'Study History rows: ' + (AP.hist ? AP.hist.length : 'no answer yet') + ', viewer studies now: ' + apViewerStudies().length,
      'pop-out list: OnePacs rows ' + real + ', Study History rows added by the script ' + virt,
      'clicked: loading ' + st('loading') + ', loaded ' + st('loaded') + ', failed ' + st('failed') + '; added ' + AP.added.length + ', other patient refused ' + AP.skipped.length + (AP.lastErr ? ' (last error: ' + AP.lastErr.replace(/\d+(\.\d+){4,}/g, '<uid>') + ')' : ''),
      'server calls ' + AP.calls + ' (only on clicks), ' + Math.round(AP.ms) + ' ms',
      'viewer parts: StudyMetadata ' + !!(O && O.metadata && O.metadata.StudyMetadata) + ', sortingManager ' + !!(O && O.viewerbase && O.viewerbase.sortingManager) + ', updateMetaDataManager ' + !!(O && O.viewerbase && O.viewerbase.updateMetaDataManager)].join('\n');
  }
  try { PAGE.__panRevertAllPriorsDiag = () => { const t = apDiag(); console.log(t); return t; }; } catch (e) {}
  function stampOfStudy(s) {
    const x = stampOf(s.key); if (!x) return null;
    if (x.h == null && s.timeText) { const t = /^(\d{1,2}):(\d{2})/.exec(s.timeText); if (t) { x.h = +t[1]; x.mi = +t[2]; } }
    return x;
  }
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function ohifOpenedUids() {
    const out = new Set();
    const add = (v) => {
      if (Array.isArray(v)) v.forEach((x) => { const u = x && typeof x === 'object' ? (x.studyInstanceUid || x.StudyInstanceUID) : x; if (u) out.add(String(u)); });
      else if (typeof v === 'string' && v) v.split(/[,;]/).forEach((x) => { if (x.trim()) out.add(x.trim()); });
    };
    try { const O = pkg('OHIF'); const d = O && O.viewer && O.viewer.data; if (d) { add(d.studyInstanceUids); add(d.studyInstanceUIDs); } } catch (e) {}
    try { const S = pkg('Session'); if (S && typeof S.get === 'function') add(S.get('studyInstanceUids')); } catch (e) {}
    try { const R = pkg('Router'); const c = R && typeof R.current === 'function' && R.current(); if (c && c.params) add(c.params.studyInstanceUids); } catch (e) {}
    return out;
  }
  function ohifUidOf(s, all) {
    const want = Date.parse(s.dateText); if (isNaN(want)) return '';
    const words = (t) => new Set(String(t || '').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 1));
    const sw = words(s.desc); let best = -1, pick = null;
    for (const st of all) {
      const x = stampOfDicom(st.studyDate, st.studyTime); if (!x) continue;
      if (Date.parse(MON3[x.mo - 1] + ' ' + x.d + ', ' + x.y) !== want) continue;
      let n = [...words(st.studyDescription)].filter((w) => sw.has(w)).length;
      if (s.timeText && st.studyTime && String(st.studyTime).replace(/\D/g, '').slice(0, 4) === s.timeText.replace(':', '')) n += 5;
      if (n > best) { best = n; pick = st; }
    }
    return pick ? String(pick.studyInstanceUid || '') : '';
  }
  function swLinkedSet(studies, cur) {
    const out = new Set();
    if (!cur) return out;
    if (swLinkedFor !== cur.key) { swLinkedFor = cur.key; swLinkedManual.clear(); }
    const why = [];
    const clsOf = (el) => String(el && el.className && el.className.baseVal === undefined ? el.className : '');
    if (cfg.swOpenedLinked === true) for (const s of studies) if (s !== cur && /(^|[\s_-])(linked|merged)([\s_-]|$)/i.test(clsOf(s.item))) { out.add(s.key); why.push('row mark'); }
    let opened = new Set();
    if (cfg.swOpenedLinked === true) {
      opened = ohifOpenedUids();
      if (opened.size > 1 && opened.size < studies.length) {
        const all = ohifStudies();
        const cu = ohifUidOf(cur, all);
        if (!cu || opened.has(cu)) for (const s of studies) if (s !== cur && !out.has(s.key)) { const u = ohifUidOf(s, all); if (u && opened.has(u)) { out.add(s.key); why.push('opened together'); } }
      }
    }
    // v3.48.0: exams linked together in the reporting window (one report for both).
    let rptNote = 'report: nothing heard';
    if (cfg.reportLinked !== false && rptLinked && Date.now() - rptLinked.t < 12 * 3600e3) {
      // v3.49.0: a row matches a study only on date/time AND description (and modality when
      // both show one): many studies can share one date and time.
      // v3.52.0: each report row goes to its best-matching study: same DATE, then description
      // words (most of the list's words must be in the row), then modality; the time only
      // breaks ties (the report's time can differ from the study time). Every row OnePacs
      // marks as current or linked counts; the one matching the study being read
      // confirms the report is this one, the others are linked.
      const words = (t) => String(t || '').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 1);
      const score = (r, s) => {
        const ss = stampOfStudy(s); if (!r || !r.stamp || !ss) return 0;
        if (r.stamp.mo !== ss.mo || r.stamp.d !== ss.d || (r.stamp.y != null && ss.y != null && r.stamp.y !== ss.y)) return 0;
        const rw = new Set(words(r.text)), sw = [...new Set(words(s.desc))];
        if (!sw.length) return 0;
        const hit = sw.filter((w) => rw.has(w)).length / sw.length;
        if (hit < 0.6) return 0;
        let n = 10 * hit;
        const mods = String(s.mod || '').split(/[^A-Z]+/).filter(Boolean);
        if (mods.length && mods.some((x) => rw.has(x))) n += 2;
        if (r.stamp.h != null && ss.h != null && r.stamp.h === ss.h && r.stamp.mi === ss.mi) n += 3;
        return n;
      };
      const best = (r) => {
        const sc = studies.map((s) => ({ s, n: score(r, s) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
        return sc.length && (sc.length === 1 || sc[0].n > sc[1].n) ? sc[0].s : null;
      };
      const rows = rptLinked.rows || [];
      // v3.56.0: by study UID first (OnePacs's record), text only when there's no UID.
      const allO = ohifStudies(); const uidMemo = new Map();
      const uidOfS = (s) => { if (!uidMemo.has(s.key)) uidMemo.set(s.key, ohifUidOf(s, allO)); return uidMemo.get(s.key); };
      const byUid = (r) => (r.uid ? studies.find((s) => uidOfS(s) === r.uid) || null : null);
      const mapped = rows.map((r) => ({ r, s: byUid(r) || best(r) }));
      const curRow = rows.find((r) => r.cur);
      const mine = mapped.some((x) => x.s === cur && (x.r.cur || rows.filter((y) => y.cur).length === 0));
      if (mine) {
        const lk = mapped.filter((x) => x.s && x.s !== cur);
        rptNote = 'report shows ' + lk.length + ' linked exam' + (lk.length === 1 ? '' : 's') + ' (' + rows.length + ' rows heard, ' + mapped.filter((x) => !x.s).length + ' unmatched)';
        for (const x of lk) if (!out.has(x.s.key)) { out.add(x.s.key); why.push('linked in the report'); }
      } else rptNote = curRow ? 'report heard (' + rows.length + ' rows), but none matched the study being read' : 'report heard, no current row';
    }
    for (const [k, v] of swLinkedManual) { if (v) { out.add(k); why.push('by hand'); } else out.delete(k); }
    swLinkedInfo = 'opened together by OnePacs: ' + opened.size + ' of ' + studies.length + ' studies; ' + rptNote + '; linked: ' + out.size + (why.length ? ' (' + why.join(', ') + ')' : '');
    return out;
  }
  function swToggleLinked(key) {
    const st = swStudies() || [];
    const s = st.find((x) => x.key === key);
    if (!s || s.current) return;
    swLinkedManual.set(key, !s.linked);
    swStudiesMemo.t = 0; swCurMemo.t = 0; try { priorMemo.t = 0; } catch (e) {}
    try { swRender(); swMapRender(true); } catch (e) {}
    try { refreshPanes(); } catch (e) {}
    try { swToast(s.linked ? 'No longer linked: shown as a prior (purple)' : 'Linked: shown as current (blue)'); } catch (e) {}
  }
  // --- v4.19.0: link a study on the report from the series window -----------------
  // The 🔗 on a prior's row opens a small panel. "Link on the report" asks the open reporting
  // window to press OnePacs's own Link Study icon for that study. OnePacs then shows a warning:
  // its own words and its own buttons are repeated in the panel, and the button the radiologist
  // picks is pressed there. Nothing answers the warning by itself, no button is preselected, and
  // the script never unlinks. Studies are matched by study UID only, never by date or name.
  const LKP = { el: null, id: '', bc: null, t: 0, busy: false, off: null };
  function swLinkOnReport(uid) { return !!(uid && rptLinked && (rptLinked.rows || []).some((r) => !r.cur && r.uid === uid)); }
  function swLinkClose(note) {
    clearTimeout(LKP.t); clearTimeout(LKP.t2);
    if (LKP.off) { try { LKP.off(); } catch (e) {} LKP.off = null; }
    if (LKP.bc) { try { LKP.bc.close(); } catch (e) {} LKP.bc = null; }
    if (LKP.el) { try { LKP.el.remove(); } catch (e) {} LKP.el = null; }
    if (note && LKP.busy) swToast('OnePacs\u2019s warning may still be open in the reporting window');
    LKP.busy = false; LKP.id = '';
  }
  function swLinkOpen(n) {
    swLinkClose(); swImpHide();
    const doc = n.ownerDocument, win = doc.defaultView; if (!win) return;
    const studies = swStudies() || [];
    const s = studies.find((x) => x.key === n.dataset.key), cur = studies.find((x) => x.current);
    if (!s || s.current) return;
    const inf = swImpInf(s, studies), key = s.key;
    const box = el(doc, 'div', 'lkp', '<div class="t">Link studies</div><span class="x" title="Close (Esc)">✕</span><div class="pr"></div><div class="bd"></div>');
    box.setAttribute('data-link-panel', '1');
    const line = (x) => '<b>' + esc(x.desc || 'Study') + '</b>' + (x.dateText ? ' · ' + esc(swDateShow(x.dateText)) : '') + (x.timeText ? ' ' + esc(x.timeText) : '');
    box.querySelector('.pr').innerHTML = line(s) + (cur ? '<br>with ' + line(cur) : '');
    const bd = box.querySelector('.bd');
    const place = () => { const r = n.querySelector('.mod').getBoundingClientRect(), w = Math.min(340, win.innerWidth - 12); box.style.width = w + 'px'; box.style.left = Math.max(6, Math.min(Math.round(r.right + 8), win.innerWidth - w - 6)) + 'px'; box.style.top = Math.max(6, Math.min(Math.round(r.top), win.innerHeight - box.offsetHeight - 6)) + 'px'; };
    const fit = () => { const r = box.getBoundingClientRect(); if (r.bottom > win.innerHeight - 6) box.style.top = Math.max(6, Math.round(win.innerHeight - 6 - r.height)) + 'px'; };
    // msg: { text, cls } | { warn: { title, text } }; btns: [{ label, cls, off, run }]
    const show = (msg, btns) => {
      bd.textContent = '';
      if (msg && msg.warn) { const w = el(doc, 'div', 'w'); const h = doc.createElement('b'); h.textContent = 'OnePacs asks' + (msg.warn.title ? ': ' + msg.warn.title : ''); w.append(h, doc.createTextNode(msg.warn.text)); bd.appendChild(w); }
      else if (msg) { const m = el(doc, 'div', 'm' + (msg.cls ? ' ' + msg.cls : '')); m.textContent = msg.text; bd.appendChild(m); }
      if (btns && btns.length) {
        const row = el(doc, 'div', 'bs');
        for (const b of btns) { const x = doc.createElement('button'); x.type = 'button'; x.textContent = b.label; if (b.cls) x.className = b.cls; x.disabled = !!b.off; x.addEventListener('click', b.run); row.appendChild(x); }
        bd.appendChild(row);
      }
      fit();
    };
    const colorBtn = () => ({ label: s.linked ? 'Show it as a prior here' : 'Only show it blue here', cls: 'sub', run: () => { swLinkClose(); swToggleLinked(key); } });
    const start = () => {
      show({ text: 'Looking for this case\u2019s report\u2026' });
      swLinkRun(inf, (m) => {
        if (LKP.el !== box) return;
        if (m.state === 'working') { show({ text: 'Pressing Link Study in the report\u2026' }); return; }
        if (m.state === 'ask') {
          LKP.busy = true;
          const send = (i) => () => { show({ text: 'Sending your answer to OnePacs\u2026' }); m.answer(i); };
          show({ warn: m }, m.buttons.map((b, i) => ({ label: b.label, off: b.off, run: send(i) }))); return;
        }
        if (m.state === 'there') { LKP.busy = true; show({ text: m.why }); return; }
        LKP.busy = false;
        if (m.state === 'linked') {
          if (cfg.reportLinked === false) swLinkedManual.set(key, true); else swLinkedManual.delete(key);
          swStudiesMemo.t = 0; swCurMemo.t = 0; try { priorMemo.t = 0; } catch (e) {}
          try { swRender(); swMapRender(true); } catch (e) {} try { refreshPanes(); } catch (e) {}
          show({ text: '\u2713 Linked on the report', cls: 'good' }); LKP.t2 = setTimeout(() => { if (LKP.el === box) swLinkClose(); }, 2200); return;
        }
        show({ text: 'Not linked: ' + m.why, cls: 'bad' }, [{ label: 'Try again', run: start }, colorBtn()]);
      });
    };
    if (swLinkOnReport(inf.prior.uid)) show({ text: 'Already linked on the report. To unlink, use the link icon in the report\u2019s Study History.' }, [colorBtn()]);
    else show(null, [{ label: 'Link on the report', cls: 'go', run: start }, colorBtn()]);
    box.querySelector('.x').addEventListener('click', () => swLinkClose(true));
    const onDown = (e) => { if (!box.contains(e.target) && !LKP.busy) swLinkClose(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); swLinkClose(true); } };
    win.addEventListener('pointerdown', onDown, true); win.addEventListener('keydown', onKey, true);
    LKP.off = () => { win.removeEventListener('pointerdown', onDown, true); win.removeEventListener('keydown', onKey, true); };
    doc.body.appendChild(box); LKP.el = box; place();
  }
  // One link request. Step 1 finds the one reporting window that has this case open (two windows
  // on the same report must not both press the icon); step 2 tells only that window to press it.
  function swLinkRun(inf, cb) {
    if (LKP.bc) { try { LKP.bc.close(); } catch (e) {} LKP.bc = null; }
    clearTimeout(LKP.t);
    const end = (why) => cb({ state: 'no', why });
    if (!inf.prior.uid || !inf.current || !inf.current.uid) return end('the viewer could not read this study\u2019s ID. Use the link icon in Study History.');
    let bc = null; try { bc = new BroadcastChannel(CMP_CHANNEL_()); } catch (e) {}
    if (!bc) return end('the viewer could not reach the reporting window.');
    LKP.bc = bc;
    const id = LKP.id = Math.random().toString(36).slice(2);
    const base = { id, host: location.host, cur: inf.current.uid, uid: inf.prior.uid };
    let found = null, wid = '';
    const quiet = (ms) => { clearTimeout(LKP.t); LKP.t = setTimeout(() => cb({ state: 'there', why: 'OnePacs has not answered yet. Look at the reporting window: it may be asking something there.' }), ms); };
    bc.onmessage = (e) => {
      const d = e.data; if (!d || d.type !== 'link-reply' || d.id !== id) return;
      if (!wid) { if (d.state === 'here' || d.state === 'linked') { if (!found || found.state === 'no') found = d; } else found = found || d; return; }
      if (d.wid !== wid) return;
      clearTimeout(LKP.t);
      if (d.state === 'working') { cb(d); quiet(9000); return; }
      if (d.state === 'ask') { cb(Object.assign({}, d, { answer: (i) => { bc.postMessage(Object.assign({ type: 'link-answer', wid, step: d.step, i, label: d.buttons[i].label }, base)); quiet(9000); } })); return; }
      cb(d);
    };
    bc.postMessage(Object.assign({ type: 'link-find' }, base));
    LKP.t = setTimeout(() => {
      if (!found) return end('no reporting window answered. Open this case\u2019s report in OnePacs, then try again.');
      if (found.state !== 'here') return cb(found);
      wid = found.wid; bc.postMessage(Object.assign({ type: 'link-go', wid }, base)); quiet(9000);
    }, 700);
  }
  function swStudies() {
    if (swStudiesMemo.v !== undefined && Date.now() - swStudiesMemo.t < 1000 && (!swStudiesMemo.v || swStudiesMemo.root === swRoot)) return swStudiesMemo.v;
    const t0 = performance.now();
    const v = swStudiesRead();
    swStudiesMemo.t = Date.now(); swStudiesMemo.v = v; swStudiesMemo.root = swRoot;
    perfAdd('read study list', performance.now() - t0);
    return v;
  }
  function swStudiesRead() {
    const root = swFindRoot();
    if (!root) return null;
    const outer = (list) => list.filter((el) => !list.some((o) => o !== el && o.contains(el)));
    let items = outer([...root.querySelectorAll('.studyBrowserItem, [class*="studyBrowserItem"], [class*="study-browser-item"], [class*="studyItemContainer"]')].filter((el) => SW_DATE.test(el.textContent || '')));
    if (!items.length) {
      const dated = [...root.querySelectorAll('*')].filter((el) => SW_DATE.test(ownText(el)));
      const dates = (n) => dated.filter((d) => n.contains(d)).length;
      items = [...new Set(dated.map((d) => { let n = d; while (n.parentElement && n.parentElement !== root && dates(n.parentElement) === 1) n = n.parentElement; return n; }))];
    }
    const studies = items.map((item, i) => {
      const dEl = [...item.querySelectorAll('*')].find((el) => SW_DATE.test(ownText(el))) || item;
      let header = dEl;
      while (header.parentElement && header.parentElement !== item && !hasThumb(header.parentElement)) header = header.parentElement;
      const lines = textLines(header);
      const dateLine = lines.find((l) => /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{4}/i.test(l)) || lines.find((l) => SW_DATE.test(l)) || '';
      const modEl = [...header.querySelectorAll('*')].find((el) => /^[A-Z]{2,3}$/.test(ownText(el)));
      const mod = modEl ? ownText(modEl) : '';
      const desc = lines.filter((l) => l !== dateLine && l !== mod).join(' ');
      const t = Date.parse(dateLine.replace(/\s+[A-Z]{2,4}$/, '').replace(/(\d)(st|nd|rd|th)/, '$1'));
      const descEl = [...header.querySelectorAll('*')].find((x) => { const t = ownText(x); return t && x !== dEl && x !== modEl && !SW_DATE.test(t); }) || null;
      return { i, item, header, dEl, modEl, descEl, mod, dateText: swDateOnly(dateLine), timeText: swTimeOf(dateLine), when: isNaN(t) ? null : t, desc, series: [], key: dateLine + '|' + desc + '|' + mod };
    });
    // v3.84.2: OnePacs can list several studies with the same date/time, description and modality
    // (e.g. four "Study" SR rows at 16:45). Their keys must differ, or the list reuses one row for
    // all of them and the same-day brackets and counts go wrong. The first keeps its old key.
    { const seen = new Map(); for (const s of studies) { const c = (seen.get(s.key) || 0) + 1; seen.set(s.key, c); if (c > 1) s.key += '#' + c; } }
    // Series belong to the study that contains them, or else the last study above them.
    const entries = [...new Set([...root.querySelectorAll('canvas, img')].map((c) => seriesEntryOf(c, root)).filter(Boolean))];
    // v3.96.0: a study added from Study History shows in OnePacs's list WITHOUT a date, so it isn't
    // read as a row here (the pop-out lists it from Study History). Its thumbnails must not be
    // taken for the dated study above it.
    const undated = outer([...root.querySelectorAll('.studyBrowserItem, [class*="studyBrowserItem"], [class*="study-browser-item"], [class*="studyItemContainer"]')]).filter((el) => !studies.some((s) => s.item === el || el.contains(s.item) || s.item.contains(el)));
    for (const e of entries) {
      if (undated.some((u) => u.contains(e))) continue;
      let owner = studies.find((s) => s.item.contains(e));
      if (!owner) for (const s of studies) if (s.item.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) owner = s;
      if (!owner) continue;
      const lines = textLines(e);
      const thumb = e.querySelector('canvas, img');
      owner.series.push({
        entry: e, thumb,
        desc: lines.find((l) => !/^\d+$/.test(l) && !/^s:/i.test(l) && !/^(downloading|loading|caching|retrieving)\b|^\d+\s*%$/i.test(l)) || 'Series',
        count: (lines.find((l) => /^\d+$/.test(l)) || ''),
        shown: /\bactive\b/.test(e.className && e.className.baseVal === undefined ? e.className : ''),
      });
    }
    for (const s of studies) s.series.forEach((x, k) => { x.key = s.key + '#' + k + '|' + x.desc; x._sib = s.series; });
    // v4.4.0: a picked study whose thumbnails OnePacs hasn't drawn yet lists its series at once.
    try { for (const s of studies) if (!s.series.length && swSel && swSel.has(s.key)) { const e = swEarlySeries(s); if (e.length) { s.series = e; s.early = true; } } } catch (e) {}
    // Current study = first in OnePacs's list. Relevant = same body region as the
    // current study (from the description: chest, foot/ankle, lumbar spine…). If the
    // current study names no body region, same modality counts instead. If OnePacs
    // marks rows as relevant itself, that mark is used.
    const cur = studies[0];
    const cr = cur ? regionsOf(cur.desc) : new Set();
    const native = studies.some((s) => /relevant|related/i.test(String(s.item.className && s.item.className.baseVal === undefined ? s.item.className : '')));
    for (const s of studies) {
      s.current = s === cur;
      if (native) { s.relevant = s.current || /relevant|related/i.test(String(s.item.className)); continue; }
      const sr = regionsOf(s.desc);
      s.relevant = s.current || (!!cur && (cr.size ? [...sr].some((r) => cr.has(r)) : (!!s.mod && s.mod.split(/[^A-Z]+/).some((m) => m && cur.mod.includes(m)))));
    }
    // v3.17: studies that share a date also show their time (from OnePacs's list,
    // else from the study's own DICOM time).
    const perDay = new Map();
    for (const s of studies) perDay.set(s.dateText, (perDay.get(s.dateText) || 0) + 1);
    // v3.18: priors from the current study's calendar year get a slightly muted purple fill; older priors are gray.
    const curT = cur ? Date.parse(cur.dateText) : NaN;
    // v3.46: linked studies (opened with the current one, e.g. today's abd/pelvis read with
    // today's chest CT) count as current: blue in the panes and the map, LINKED in the list.
    let lk = new Set(); try { lk = swLinkedSet(studies, cur); } catch (e) {}
    for (const s of studies) s.linked = !s.current && lk.has(s.key);
    for (const s of studies) { const t = Date.parse(s.dateText); s.recent = !s.current && isRecentPrior(t, curT); }   // linked studies too: without it their year was colored like an earlier year's
    for (const s of studies) {
      s.showTime = perDay.get(s.dateText) > 1;
      if (s.showTime && !s.timeText) s.timeText = swOhifTime(s);
    }
    // v3.96.0: Study History priors the viewer wasn't opened with (fetched only when clicked).
    let virt = []; try { virt = apVirtualStudies(studies); } catch (e) {}
    for (const s of virt) {
      s.current = false; s.linked = false;
      const sr = regionsOf(s.desc);
      s.relevant = !!cur && (cr.size ? [...sr].some((r) => cr.has(r)) : (!!s.mod && s.mod.split(/[^A-Z]+/).some((m) => m && cur.mod.includes(m))));
      s.recent = isRecentPrior(Date.parse(s.dateText), curT);
      perDay.set(s.dateText, (perDay.get(s.dateText) || 0) + 1);
    }
    for (const s of virt) s.showTime = perDay.get(s.dateText) > 1;
    for (const s of studies) if (!s.showTime && perDay.get(s.dateText) > 1) { s.showTime = true; if (!s.timeText) s.timeText = swOhifTime(s); }
    // v4.7.1: a time shown on a row OnePacs listed comes from the image header (DICOM study time),
    // which can differ from Study History's time. Where Study History has the study, show its time.
    try {
      if (apOn() && AP.hist && AP.hist.some((r) => r.shown)) {
        const all = apViewerStudies(); const byUid = new Map(AP.hist.filter((r) => r.shown).map((r) => [r.uid, r]));
        for (const s of studies) {
          if (!s.showTime) continue;
          const r = byUid.get(ohifUidOf(s, all)); if (!r) continue;
          const d = apHistDate(r); if (!d || isNaN(d) || Date.parse(s.dateText) !== new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) continue;
          s.timeText = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        }
      }
    } catch (e) {}
    try { apMigrateSel(studies); } catch (e) {}
    const sorted = [...studies, ...virt].sort((a, b) => (b.when ?? -1) - (a.when ?? -1) || a.i - b.i);
    return sorted;
  }

  // --- v3.22: which monitor each window opens on ----------------------------
  // The viewer fills the main monitor; the series window takes half of the
  // left-most monitor. Chrome lets a page place windows on other monitors only with
  // its "Window management" permission (asked once per site). Without it, nothing
  // moves and the windows open where they did before.
  let screensCache = null, screensAskHooked = false;
  async function winMgmtState() {
    for (const name of ['window-management', 'window-placement']) {
      try { return (await navigator.permissions.query({ name })).state; } catch (e) {}
    }
    return 'unsupported';
  }
  async function screenList(ask) {
    const W = PAGE;
    if (typeof W.getScreenDetails !== 'function') return null;
    const st = await winMgmtState();
    if (st === 'denied' || (st !== 'granted' && !ask)) return null;
    try { screensCache = await W.getScreenDetails(); return screensCache; }
    catch (e) { log('monitors: ' + e.message); return null; }
  }
  function pickScreen(d, which) {
    const ss = d && d.screens ? [...d.screens] : [];
    if (!ss.length) return null;
    const byLeft = ss.slice().sort((a, b) => (a.availLeft ?? a.left) - (b.availLeft ?? b.left));
    if (which === 'leftmost') return byLeft[0];
    if (which === 'rightmost') return byLeft[byLeft.length - 1];
    if (/^\d+$/.test(String(which))) return byLeft[Math.min(byLeft.length, Math.max(1, +which)) - 1];
    return ss.find((s) => s.isPrimary) || d.currentScreen || ss[0];
  }
  function screenArea(s, half) {
    const L = s.availLeft, T = s.availTop, W = s.availWidth, H = s.availHeight, hw = Math.floor(W / 2);
    if (half === 'l') return { x: L, y: T, w: hw, h: H };
    if (half === 'r') return { x: L + hw, y: T, w: W - hw, h: H };
    return { x: L, y: T, w: W, h: H };
  }
  // v3.84.1: only ever move or resize OUR windows: the viewer page itself (top level,
  // a /viewer/ address) and the series pop-out. Never a window the viewer is framed in,
  // the reporting/dictation window, or any other window.
  function ownWindow(w) {
    try {
      if (w === swWin && w && !w.closed) return true;
      if (w !== window || !isTop) return false;
      return /^\/viewer\//i.test(location.pathname) && urlMatches(location);
    } catch (e) { return false; }
  }
  function placeWin(w, a) {
    if (!ownWindow(w)) { log('window placement: skipped a window that is not the viewer or series window'); return 'skipped (not a viewer window)'; }
    try {
      if (Math.abs(w.screenX - a.x) <= 8 && Math.abs(w.screenY - a.y) <= 8 && Math.abs(w.outerWidth - a.w) <= 16 && Math.abs(w.outerHeight - a.h) <= 16) return 'already there';
      w.moveTo(a.x, a.y); w.resizeTo(a.w, a.h); w.moveTo(a.x, a.y);
      // Moving onto a monitor with a different scale can need a second pass.
      setTimeout(() => { try { w.moveTo(a.x, a.y); w.resizeTo(a.w, a.h); } catch (e) {} }, 350);
      return 'moved';
    } catch (e) { return 'failed: ' + e.message; }
  }
  function swArea() {
    if (cfg.winPlace === false || !screensCache || (screensCache.screens || []).length < 2) return null;
    const s = pickScreen(screensCache, cfg.swScreen || 'leftmost');
    return s ? screenArea(s, cfg.swHalf || 'r') : null;
  }
  async function placeWindows(ask, why) {
    if (cfg.winPlace === false) return 'off';
    if (!ownWindow(window)) return 'off (not the viewer window)';
    const d = await screenList(ask);
    if (!d) {
      const st = await winMgmtState();
      if (st !== 'granted' && !screensAskHooked && st !== 'unsupported') {
        // Chrome may only ask after a click: ask on the first click in the viewer.
        screensAskHooked = true;
        window.addEventListener('pointerdown', function once(e) {
          if (!e.isTrusted) return;
          window.removeEventListener('pointerdown', once, true);
          placeWindows(true, 'first click');
        }, true);
      }
      log('window placement (' + why + '): no monitor access (' + st + ')');
      return 'no monitor access (' + st + ')';
    }
    const n = (d.screens || []).length;
    const vs = pickScreen(d, cfg.viewerScreen || 'primary');
    const out = [n + ' monitor(s)'];
    const va = viewerArea(d, vs);
    if (va) { geomQuietUntil = Date.now() + 2500; geomArm(); out.push('viewer ' + va.how + ' ' + placeWin(window, va)); }
    else out.push('viewer left as is');
    const a = swArea();
    if (a && swDoc()) out.push('series window ' + placeWin(swWin, a));
    log('window placement (' + why + '): ' + out.join(', '));
    return out.join(', ');
  }
  // v3.68: the viewer no longer always snaps to one monitor. By default it goes back
  // to the size and place the radiologist last left it (which may span several
  // monitors); 'monitor' keeps the old behavior, 'span' covers every monitor.
  const GEOM_KEY = 'viewerGeom';   // its own key: changes often, kept out of settings backups
  let geomQuietUntil = 0, geomSeen = null, geomSeenAt = 0, geomBase = null, geomArmTok = 0;
  // v3.86.0: geomBase is the rectangle the viewer opened at, or the one this script placed it at
  // (read one second after, once the move has landed). Only a rectangle that differs from it was
  // chosen by hand, and only that is remembered. Before, whatever rectangle the window settled at
  // was saved whenever it differed from the saved one: a study that opened without being placed
  // (no monitor permission yet) overwrote the remembered size, two viewer windows rewrote it in
  // turn every second, and "Forget the remembered viewer size" was undone two seconds later.
  function geomArm() { geomBase = null; geomSeen = null; const tok = ++geomArmTok; setTimeout(() => { if (tok === geomArmTok && geomBase === null) geomBase = [window.screenX, window.screenY, window.outerWidth, window.outerHeight].join(','); }, 1000); }
  function viewerGeomGet() { try { const g = JSON.parse(GM_getValue(GEOM_KEY, 'null')); return g && g.w > 200 && g.h > 200 ? g : null; } catch (e) { return null; } }
  function viewerGeomForget() { try { GM_deleteValue(GEOM_KEY); } catch (e) {} geomSeen = null; }
  function viewerArea(d, vs) {
    const mode = cfg.viewerSize || 'remember';
    if (mode === 'leave') return null;
    const ss = d && d.screens ? [...d.screens] : [];
    if (mode === 'span' && ss.length) {
      const L = Math.min(...ss.map((s) => s.availLeft)), T = Math.min(...ss.map((s) => s.availTop));
      const R = Math.max(...ss.map((s) => s.availLeft + s.availWidth)), B = Math.min(...ss.map((s) => s.availTop + s.availHeight));
      return { x: L, y: T, w: R - L, h: Math.max(200, B - T), how: 'spanning ' + ss.length + ' monitors' };
    }
    if (mode === 'remember') {
      const g = viewerGeomGet();
      // Use it only if a good part of it is still on a monitor that exists now.
      const onScreen = g && ss.some((s) => Math.min(g.x + g.w, s.availLeft + s.availWidth) - Math.max(g.x, s.availLeft) > 150 && Math.min(g.y + g.h, s.availTop + s.availHeight) - Math.max(g.y, s.availTop) > 150);
      if (onScreen) return { x: g.x, y: g.y, w: g.w, h: g.h, how: 'remembered' };
    }
    return vs ? Object.assign(screenArea(vs, 'full'), { how: 'monitor' }) : null;
  }
  function viewerGeomTrack(leaving) {
    if ((cfg.viewerSize || 'remember') !== 'remember' || !ownWindow(window)) return;
    if (leaving !== true && Date.now() < geomQuietUntil) return;
    if (document.fullscreenElement || (screen.width === window.outerWidth && screen.height === window.outerHeight && window.innerHeight >= screen.height - 2)) return;   // F11 / fullscreen
    const g = { x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight };
    if (!(g.w > 200 && g.h > 200) || g.x < -30000 || g.y < -30000) return;   // (a minimized window reports -32000)
    const k = [g.x, g.y, g.w, g.h].join(',');
    if (geomBase === null) { if (leaving === true) return; geomBase = k; }
    if (leaving !== true) {
      if (!geomSeen || geomSeen !== k) { geomSeen = k; geomSeenAt = Date.now(); return; }
      if (Date.now() - geomSeenAt < 1500) return;   // wait until it has stopped moving
    }
    if (geomBase === k) return;   // v3.86.0: not moved by hand since it opened or was placed
    geomBase = k;
    const old = viewerGeomGet();
    if (old && [old.x, old.y, old.w, old.h].join(',') === k) return;
    try { GM_setValue(GEOM_KEY, JSON.stringify(g)); log('viewer size remembered: ' + k); } catch (e) {}
  }
  function activateWindowPlacement() {
    if (!isTop) return;   // v3.84.1: a frame must never move the window it sits in
    geomQuietUntil = Date.now() + 4500;   // don't remember the size the window opened at before it is placed
    geomArm();
    setTimeout(() => { placeWindows(true, 'viewer opened'); }, 1200);
    every(1000, 'viewer size memory', viewerGeomTrack, true);
    window.addEventListener('pagehide', () => { try { viewerGeomTrack(true); } catch (e) {} });
    try { PAGE.__panRevertViewerGeom = () => ({ mode: cfg.viewerSize || 'remember', saved: viewerGeomGet(), now: { x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight } }); } catch (e) {}
  }

  // --- The window -----------------------------------------------------------
  // v3.24: the series window's colors, from ⚙ > Colors. Shades that are derived from
  // the current-study green are only set once it is changed, so the defaults stay exact.
  function swColorVars(doc) {
    const st = doc.documentElement.style;
    const set = (k, v) => { if (v) st.setProperty(k, v); else st.removeProperty(k); };
    set('--timeC', cfg.swTimeColor || '#c47f36');
    set('--dayb', cfg.colorDayBracket || '#ff9f0a');
    set('--ldate', cfg.colorListDate || '#e0a050'); set('--dtxt', cfg.colorDateText || '#ff9f0a');
    try { doc.body && doc.body.classList.toggle('dtext', (cfg.dateStyle || 'text') !== 'pill'); } catch (e) {} set('--prow', cfg.colorPriorRow || '#bf5af2'); set('--tick', cfg.colorTicked || '#b9a6e6');
    set('--pillFill', pillFill()); set('--pillLine', cfg.colorPillLine || '#ff9f0a'); set('--pillTxt', cfg.colorPillText || '#fff'); set('--yr', cfg.colorYear || '#8fd0ff');
    set('--cur', cfg.swColorCur || '#0a84ff'); set('--purple', cfg.swColorPrior || '#9b4dca');
    const g = cfg.swColorCurStudy || '#0a84ff', own = true;   // v3.79: tints always follow the setting
    set('--green', g);
    set('--g10', own ? hexRgba(g, 0.1) : ''); set('--g13', own ? hexRgba(g, 0.13) : ''); set('--g16', own ? hexRgba(g, 0.16) : ''); set('--g25', own ? hexRgba(g, 0.25) : '');
    set('--gTxt', own ? 'color-mix(in srgb, ' + g + ' 65%, #fff)' : '');
  }
  function swDoc() { try { return swWin && !swWin.closed ? swWin.document : null; } catch (e) { return null; } }

  function swOpen() {
    if (swDoc()) { try { swWin.focus(); } catch (e) {} return; }
    const area = swArea();     // v3.22: half of the chosen monitor, when Chrome allows it
    const p = area || cfg.swPos || {};
    const w0 = p.w || 980, h0 = p.h || Math.min(760, screen.availHeight - 80);
    const feat = 'popup=yes,width=' + w0 + ',height=' + h0 +
      (p.x != null ? ',left=' + p.x + ',top=' + p.y : ',left=' + Math.max(0, (window.screenX || 0) + 60) + ',top=' + ((window.screenY || 0) + 60));
    let w = null;
    try { w = window.open('', SW_NAME, feat); } catch (e) {}
    if (!w) { toast('Chrome blocked the series window.\nClick the ⧉ button (or the settings panel button) to open it.', 4000); return; }
    cfg.swOn = true; save();
    swAttach(w);
    if (area) placeWin(w, area);
    else if (cfg.winPlace !== false) screenList(false).then(() => { const a = swArea(); if (a && swWin === w) placeWin(w, a); });
  }

  function swClose() {
    cfg.swOn = false; save();
    try { if (swWin && !swWin.closed) swWin.close(); } catch (e) {}
    swDetach();
  }

  function swDetach() {
    swWin = null;
    if (swObs) { swObs.disconnect(); swObs = null; }
    if (swClosedNative) { swClosedNative = false; if (!swPanelOpen()) swToggleNative(); }
    swBadgeUpdate();
  }

  function swSeriesButton() {
    const el = toolbarItem('Series');
    return el ? (el.closest('.onepacsToolbarSectionButton, button, [role="button"]') || clickableAncestor(el)) : null;
  }
  function swPanelOpen() {
    const r = swFindRoot();
    if (!r) return false;
    const b = r.getBoundingClientRect();
    return b.width > 40 && b.right > 20 && visible(r);
  }
  function swToggleNative() { const b = swSeriesButton(); if (b) { fireClick(b); return true; } return false; }

  const SW_CSS = `
:root{color-scheme:dark;--purple:#9b4dca;--bg:#1c1c1e;--card:#2c2c2e;--line:rgba(255,255,255,.09);--txt:#f2f2f7;--sub:#98989d;--blue:#0a84ff;--ease:cubic-bezier(.25,.1,.25,1);--spring:cubic-bezier(.2,.9,.25,1.15)}
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:var(--bg);color:var(--txt);font:13px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased;user-select:none;overflow:hidden}
#app{display:grid;grid-template-rows:auto 1fr;grid-template-columns:minmax(0,1fr);height:100%}
header{position:relative;display:flex;flex-direction:column;gap:10px;padding:10px 18px 18px;background:rgba(28,28,30,.78);backdrop-filter:saturate(180%) blur(20px);border-bottom:.5px solid var(--line);z-index:5}
#map{position:relative;flex:none;border-radius:10px;background:#000;box-shadow:0 0 0 .5px var(--line),0 8px 24px rgba(0,0,0,.35)}
.cell{position:absolute;border-radius:6px;overflow:hidden;background:#0b0b0c;box-shadow:inset 0 0 0 1px rgba(255,255,255,.10);cursor:pointer;transition:transform .18s var(--ease),box-shadow .18s var(--ease)}
.cell canvas{position:absolute;inset:0;width:100%;height:100%;opacity:.9}
.cell .lbl{position:absolute;left:5px;right:5px;bottom:4px;font-size:10.5px;color:#fff;text-shadow:0 1px 2px #000;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cell .num{position:absolute;left:5px;top:4px;font-size:10px;font-weight:600;color:#fff;background:rgba(0,0,0,.45);border-radius:4px;padding:0 4px}
.cell{--c:var(--purple)}.cell.cur{--c:var(--cur,#0a84ff)}.cell.empty{--c:rgba(255,255,255,.35)}.cell.empty .edge{box-shadow:none;border:1.5px dashed var(--c)}.cell.empty canvas{opacity:0}
.cell .edge{position:absolute;inset:0;border-radius:6px;box-shadow:inset 0 0 0 2px var(--c);pointer-events:none;z-index:1}
.cell .num,.cell .lbl{z-index:2}
.showsel .cell.sel{box-shadow:0 0 0 2px #fff,0 0 12px 2px rgba(255,255,255,.45);z-index:1}
.showsel .cell.sel .edge{box-shadow:inset 0 0 0 3px var(--c)}
.showsel .cell.sel .num{background:#fff;color:#000;font-weight:700}
.cell.dragsrc{opacity:.45}
.cell.hover{transform:scale(1.045);box-shadow:inset 0 0 0 2px var(--blue),0 0 0 4px rgba(10,132,255,.35);z-index:2}
.cell.loading::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,rgba(255,255,255,.14) 50%,transparent 70%);background-size:220% 100%;animation:sheen 0.9s linear infinite}
.cell.done::before{content:"✓";position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:28px;color:#fff;background:rgba(10,132,255,.35);animation:pop .7s var(--spring) forwards;z-index:3}
.cell.fail{animation:shake .35s}
@keyframes sheen{from{background-position:120% 0}to{background-position:-120% 0}}
@keyframes pop{0%{opacity:0;transform:scale(.6)}30%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1)}}
@keyframes shake{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}
#lbtn{flex:none;display:inline-flex;align-items:center;gap:6px;border:0;border-radius:7px;padding:4px 10px;background:rgba(118,118,128,.24);color:var(--txt);font:500 12px/1.2 inherit;font-family:inherit;cursor:pointer;transition:background .15s}
#rbtn{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:7px;padding:3px 8px;background:rgba(118,118,128,.24);color:var(--txt);font:500 11px/1.2 inherit;font-family:inherit;text-transform:none;letter-spacing:0;cursor:pointer}
#rbtn:hover{background:rgba(118,118,128,.36)}
#rbtn .sw,#abtn .sw{position:relative;width:22px;height:13px;border-radius:7px;background:#48484a;transition:background .18s var(--ease)}
#rbtn .sw::after{content:"";position:absolute;left:1.5px;top:1.5px;width:10px;height:10px;border-radius:50%;background:#fff;transition:transform .18s var(--ease)}
#rbtn.on .sw{background:#30d158}
#rbtn.on .sw::after{transform:translateX(9px)}
.study.hide{display:none}
#abtn{flex:none;display:inline-flex;align-items:center;gap:6px;border:0;border-radius:7px;padding:4px 10px;background:rgba(118,118,128,.24);color:var(--txt);font:500 12px/1.2 inherit;font-family:inherit;cursor:pointer}
#abtn:hover{background:rgba(118,118,128,.36)}
#abtn .sw{position:relative;width:22px;height:13px;border-radius:7px;background:#48484a;transition:background .18s var(--ease)}
#abtn .sw::after{content:"";position:absolute;left:1.5px;top:1.5px;width:10px;height:10px;border-radius:50%;background:#fff;transition:transform .18s var(--ease)}
#abtn.on .sw{background:#30d158}
#abtn.on .sw::after{transform:translateX(9px)}
#snap{flex:none;display:inline-flex;gap:4px}
#snap button{width:26px;height:22px;border:0;border-radius:6px;background:rgba(118,118,128,.24);cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
#snap button:hover{background:rgba(118,118,128,.4)}
#snap i{display:block;width:14px;height:10px;border:1.5px solid #c7c7cc;border-radius:2px;position:relative}
#snap i::after{content:"";position:absolute;top:0;bottom:0;width:50%;background:#c7c7cc}
#snap i.hl::after{left:0}#snap i.hr::after{right:0}
#lbtn:hover{background:rgba(118,118,128,.36)}
.gi{display:grid;grid-template-columns:5px 5px;gap:1.5px}.gi i{width:5px;height:5px;border-radius:1px;background:currentColor;opacity:.9}
#lp{position:fixed;z-index:50;background:rgba(44,44,46,.96);backdrop-filter:blur(24px) saturate(180%);border-radius:12px;padding:12px;box-shadow:0 0 0 .5px rgba(255,255,255,.12),0 16px 40px rgba(0,0,0,.55);animation:lpin .16s var(--ease)}
@keyframes lpin{from{opacity:0;transform:translateY(-4px) scale(.98)}to{opacity:1;transform:none}}
.lpt{font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--sub);margin-bottom:8px}
.lpg{display:grid;grid-template-columns:repeat(4,30px);gap:4px}
.lpg div{height:22px;border-radius:4px;background:rgba(255,255,255,.08);cursor:pointer;transition:background .08s}
.lpg div.on{background:var(--blue)}
.lps{text-align:center;color:var(--sub);font-size:12px;margin:8px 0 10px;font-variant-numeric:tabular-nums}
.lpd{margin-top:8px;text-align:center;padding:6px 8px;border-radius:8px;cursor:pointer;font-size:12px;font-weight:600;color:#fff;background:var(--blue)}
.lpd:hover{filter:brightness(1.12)}.lpd.same{background:rgba(255,255,255,.06);color:var(--sub);cursor:default;font-weight:400}
#bar{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;min-width:0;min-height:26px;flex:none}
#bar .t{font-size:15px;font-weight:600;letter-spacing:-.01em}
#bar .s{flex:1 1 0;min-width:0;color:var(--sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}
#mapwrap{position:relative;display:grid;grid-template-columns:minmax(min-content,1fr) auto minmax(0,1fr);column-gap:16px;align-items:start;min-width:0}
#map{justify-self:center}
#qlay{justify-self:start;display:flex;flex-direction:column;gap:8px;z-index:2}
#qlay button{display:flex;align-items:center;gap:12px;min-width:132px;padding:10px 14px;border:0;border-radius:12px;background:rgba(118,118,128,.24);color:var(--txt);font:600 17px/1 inherit;font-family:inherit;cursor:pointer;transition:background .15s,transform .12s var(--ease)}
#qlay button:hover{background:rgba(118,118,128,.38)}
#qlay button:active{transform:scale(.96)}
#qlay button.on{background:rgba(10,132,255,.28);box-shadow:inset 0 0 0 1.5px var(--blue)}
#qlay .lt{font-weight:inherit}
#qlay .qblank{display:block;min-width:132px;height:46px}
body.mapnarrow #qlay .qblank{min-width:46px}
#qlay .g{display:grid;gap:2px;width:26px;height:26px;flex:none}
#qlay .g i{background:currentColor;border-radius:2px;opacity:.9}
#qlay .g1{grid-template-columns:1fr 1fr;height:20px;margin:3px 0}
#qlay .g4{grid-template-columns:1fr 1fr}
#qlay .g8{grid-template-columns:repeat(4,1fr);gap:1.5px;height:16px;margin:5px 0}
#qlay .gc{width:30px;height:20px;margin:3px 0;grid-template-columns:10px 1fr 1fr;grid-template-rows:1fr 1fr;gap:1.5px}
#qlay .gc i:nth-child(3),#qlay .gc i:nth-child(4){grid-row:1 / span 2}
#qlay .gc i:nth-child(3){grid-column:2}
#qlay .gc i:nth-child(4){grid-column:3}
#qlay kbd{margin-left:auto;font:600 11px/1 inherit;font-family:inherit;color:var(--sub);border:1px solid rgba(255,255,255,.18);border-radius:4px;padding:3px 5px}
#grip{position:absolute;left:0;right:0;bottom:-5px;height:12px;cursor:ns-resize;z-index:6;display:flex;align-items:center;justify-content:center}
#grip::after{content:"";width:44px;height:5px;border-radius:3px;background:rgba(255,255,255,.22);transition:background .15s,width .15s}
#grip:hover::after,#grip.on::after{background:var(--blue);width:64px}
body.resizing{cursor:ns-resize}
#bar b{font-weight:600;color:var(--txt)}
#hint .t{font-size:15px;font-weight:600;letter-spacing:-.01em;margin-bottom:3px}
#hint .s{color:var(--sub)}
main{display:grid;grid-template-columns:var(--asideW,260px) minmax(0,1fr);min-height:0;position:relative}
#vgrip{position:absolute;top:0;bottom:0;left:calc(var(--asideW,260px) - 5px);width:10px;cursor:ew-resize;z-index:6;display:flex;align-items:center;justify-content:center}
#vgrip::after{content:"";width:5px;height:44px;border-radius:3px;background:rgba(255,255,255,.22);transition:background .15s,height .15s}
#vgrip:hover::after,#vgrip.on::after{background:var(--blue);height:64px}
body.resizing-x{cursor:ew-resize}body.resizing-x *{user-select:none}
aside{border-right:.5px solid var(--line);display:flex;flex-direction:column;min-height:0}
.ah{display:flex;align-items:center;justify-content:space-between;padding:12px 12px 6px 18px;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--sub)}
.seg{display:flex;margin:12px;padding:2px;border-radius:8px;background:rgba(118,118,128,.24);position:relative}
.seg button{flex:1;position:relative;z-index:1;border:0;background:none;color:var(--txt);font:inherit;font-weight:500;padding:5px 0;border-radius:6px;cursor:pointer}
.seg .pill{position:absolute;top:2px;bottom:2px;left:2px;width:calc(50% - 2px);border-radius:6px;background:#636366;box-shadow:0 2px 6px rgba(0,0,0,.3);transition:transform .22s var(--ease)}
.seg.rel .pill{transform:translateX(100%)}
#list{overflow-y:auto;padding:0 8px 12px}
.study{display:flex;gap:10px;align-items:center;padding:8px;border-radius:9px;cursor:pointer;transition:background .15s var(--ease)}
.study:hover{background:rgba(255,255,255,.05)}
.study.on{background:rgba(10,132,255,.16)}
.check{flex:none;width:18px;height:18px;border-radius:50%;box-shadow:inset 0 0 0 1.5px #636366;display:flex;align-items:center;justify-content:center;font-size:11px;color:#fff;transition:background .15s var(--ease),box-shadow .15s}
.study.on .check{background:var(--blue);box-shadow:none}
.study.on .check::after{content:"✓"}
.mod{flex:none;width:34px;height:34px;border-radius:8px;background:#3a3a3c;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;color:#d1d1d6}
#list .study.samemod .mod{position:relative}
#list[data-sm="fill"] .study.samemod .mod{background:rgba(255,55,140,.42);color:#fff}
#list[data-sm="letters"] .study.samemod .mod{color:#ff5fa8;font-weight:800;font-size:12px}
#list[data-sm="dot"] .study.samemod .mod::after{content:"";position:absolute;top:-3px;right:-3px;width:10px;height:10px;border-radius:50%;background:#ff4fa0;box-shadow:0 0 0 2px var(--bg,#1c1c1e)}
.study .d{color:var(--sub);font-size:11.5px;display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;row-gap:2px;column-gap:6px}
.study .n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.study.virt .n{font-style:italic;opacity:.8}
.study.cur{position:relative;background:var(--g10,rgba(48,209,88,.1))}.study.cur.on{background:var(--g16,rgba(48,209,88,.16))}
.study.cur::before,.study.cur::after{content:"";position:absolute;top:2px;bottom:2px;width:7px;border:2.5px solid var(--green,#30d158);pointer-events:none}
.study.cur::before{left:0;border-right:0;border-radius:6px 0 0 6px}.study.cur::after{right:0;border-left:0;border-radius:0 6px 6px 0}
.strip.cur{background:linear-gradient(var(--g13,rgba(48,209,88,.13)),var(--g13,rgba(48,209,88,.13))),var(--card);box-shadow:inset 0 0 0 2px var(--green,#30d158)}
.strip .h .d.pill{display:inline-block;padding:1px 8px;border-radius:6px;font-weight:700;color:var(--pillTxt,#fff);font-size:12px;line-height:18px;align-self:center}
.strip .h .d.pill.new{background:var(--pillFill,rgba(255,149,0,.48));box-shadow:inset 0 0 0 2.5px var(--pillLine,#ff9f0a)}
.strip .h .d.pill.new.prior{background:var(--pillFill,rgba(255,149,0,.48))}
.pill .yr,.dp .yr{color:var(--yr,#8fd0ff)}
.strip .h .d.pill.new.prior.recent{color:var(--pillTxt,#fff)}
.strip .h .d.pill.new.prior.recent{background:var(--pillFill,rgba(255,149,0,.48))}
.dp .tm,.pill .tm{font-weight:600;opacity:.92;margin-left:5px}
.strip .h .d.pill.old{background:rgba(152,152,157,.16);box-shadow:inset 0 0 0 1.5px rgba(152,152,157,.5);color:#c7c7cc}
.strip.bigdate .h .d.pill{order:2;margin-left:auto;flex:none;min-width:128px;box-sizing:border-box;text-align:center;font-size:15px;line-height:22px;padding:1px 10px}
.strip.bigdate .h{align-items:center}
.strip.bigdate .h .n{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.strip.bigdate .h .x{order:3;margin-left:6px;flex:none}
.study .d .dp,.study .d .ctag{white-space:nowrap;flex:none}
.study .d .dp.prior{background:var(--pillFill,rgba(255,149,0,.48))}
.study .d .dp.prior.recent{color:var(--pillTxt,#fff)}
.study .d .dp.prior.recent{background:var(--pillFill,rgba(255,149,0,.48))}
.study .d .dp{display:inline-block;margin-top:2px;padding:0 6px;border-radius:5px;background:var(--pillFill,rgba(255,149,0,.48));box-shadow:inset 0 0 0 2.5px var(--pillLine,#ff9f0a);color:var(--pillTxt,#fff);font-weight:700;font-size:11px;line-height:16px;font-variant-numeric:tabular-nums}
.study .d .ctag{color:var(--green,#30d158);font-weight:700;font-size:10px;letter-spacing:.3px}
.study .meta{min-width:0;flex:1}
.study .d .tml{color:var(--timeC,#64e0c8);font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
.study .d .dp{min-width:84px;text-align:right;box-sizing:border-box}
#list.dayb{padding-left:22px}
.study{position:relative}
.study .gb{position:absolute;left:-15px;top:0;bottom:0;width:7px;border-left:2.5px solid var(--dayb,#ff9f0a);pointer-events:none}
.study .gb.first{top:6px;border-top:2.5px solid var(--dayb,#ff9f0a);border-top-left-radius:6px}
.study .gb.last{bottom:6px;border-bottom:2.5px solid var(--dayb,#ff9f0a);border-bottom-left-radius:6px}
.study .gb i{position:absolute;z-index:1;left:-1.25px;top:50%;transform:translate(-50%,-50%);width:16px;height:16px;border-radius:50%;background:var(--dayb,#ff9f0a);color:#1c1c1e;font:800 10px/16px system-ui,sans-serif;font-style:normal;text-align:center}
.study .gb i.even{top:100%}
#list[data-ds="soft"] .study .d .dp,#list[data-ds="text"] .study .d .dp{background:none!important;box-shadow:none!important;color:var(--ldate,#e0a050)!important;font-weight:700;padding:0;font-size:12px}
#list[data-ds="text"] .study .d .dp{color:#ff9f0a!important;font-weight:800}
#list[data-ds="rect"] .study .d .dp{background:color-mix(in srgb,var(--ldate,#e0a050) 30%,transparent)!important;box-shadow:none!important;color:#ffd9a6!important;border-radius:4px}
#list[data-pr="pane"] .study.on.pri{background:color-mix(in srgb,var(--tick,#b9a6e6) 10%,transparent)}
#list[data-pr="pane"] .study.on.pri .check{background:var(--tick,#b9a6e6)}
#list[data-pr="pane"] .study.pri.inpane,#list[data-pr="checked"] .study.on.pri{background:color-mix(in srgb,var(--prow,#bf5af2) 20%,transparent)}
#list[data-pr="pane"] .study.on.pri.inpane .check,#list[data-pr="checked"] .study.on.pri .check{background:var(--prow,#bf5af2)}
.study.lnk{background:color-mix(in srgb,var(--cur,#0a84ff) 12%,transparent)}.study.lnk.on{background:color-mix(in srgb,var(--cur,#0a84ff) 18%,transparent)}
.study.lnk::before,.study.lnk::after{content:"";position:absolute;top:2px;bottom:2px;width:7px;border:2.5px solid var(--cur,#0a84ff);pointer-events:none}
.study.lnk::before{left:0;border-right:0;border-radius:6px 0 0 6px}.study.lnk::after{right:0;border-left:0;border-radius:0 6px 6px 0}
.study .d .ltag{color:var(--cur,#0a84ff);font-weight:700;font-size:10px;letter-spacing:.3px;white-space:nowrap}
.study .lkb{position:absolute;left:56px;top:0;font-size:13px;line-height:19px;padding:0 4px;border-radius:4px;background:#2c2c2e;opacity:0;cursor:pointer;transition:opacity .15s}
.study:hover .lkb{opacity:.9}.study .lkb:hover{opacity:1}.study.lnk .lkb{opacity:1;background:var(--cur,#0a84ff)}.study.cur .lkb{display:none}
body.dtext .strip .h .d.pill,body.dtext .strip .h .d.pill.new,body.dtext .strip .h .d.pill.new.prior,body.dtext .strip .h .d.pill.new.prior.recent{background:none!important;box-shadow:none!important;color:var(--dtxt,#ff9f0a)!important;font-weight:800;padding-left:0;padding-right:0}
.study .d .tdp{display:inline-flex;align-items:center;gap:6px;flex:none;white-space:nowrap}
.study .d .ctag+.tdp,.study .d .ltag+.tdp{flex-basis:100%;justify-content:flex-end}
.strip .h .d .tm{color:var(--timeC,#64e0c8)!important;margin-left:0;margin-right:7px}
body.dtext .strip.bigdate .h .d.pill{text-align:right}
.strip.lnk,.strip.lnk.inview{box-shadow:inset 0 0 0 2px var(--cur,#0a84ff)}
.strip.lnk .tag.lt{background:color-mix(in srgb,var(--cur,#0a84ff) 30%,transparent);color:#cfe6ff}
.strip.lnk .th.inpane .im{box-shadow:0 0 0 2px var(--cur,#0a84ff)}
.strip.lnk .th .im .pn{background:var(--cur,#0a84ff)}
.tag{display:inline-block;margin-left:6px;padding:0 5px;border-radius:4px;background:var(--g25,rgba(48,209,88,.25));color:var(--gTxt,#7ef0a0);font-size:10px;font-weight:600;vertical-align:1px}
#strips{overflow-y:auto;padding:12px 16px 20px;display:flex;flex-direction:column;gap:10px}
.strip{background:var(--card);border-radius:12px;padding:8px 12px 8px;box-shadow:0 1px 0 rgba(255,255,255,.04) inset;animation:in .25s var(--ease)}
@keyframes in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.strip .h{display:flex;align-items:baseline;gap:8px;margin-bottom:6px}
.strip .h .n{font-weight:600}
.strip .h .d{color:var(--sub);font-size:12px}
.strip .h .x{margin-left:auto;color:var(--sub);cursor:pointer;padding:0 4px;border-radius:4px}
.strip .h .x:hover{color:var(--txt);background:rgba(255,255,255,.08)}
body.mapnarrow #mapwrap{column-gap:10px}
body.mapnarrow #qlay{gap:6px}
body.mapnarrow #qlay button{min-width:0;padding:10px 8px;gap:6px}
body.mapnarrow #qlay button .lt{display:none}
body.mapnarrow #qlay kbd{margin-left:0}
.th{max-width:100%}.th .im{max-width:100%}
.strip .h{min-width:0;flex-wrap:wrap}
@media (max-width:560px){
main{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,40%) minmax(0,1fr)}
aside{border-right:0;border-bottom:.5px solid var(--line)}
#vgrip{display:none}
.strip.bigdate .h .d.pill{min-width:0}
}
.row{display:flex;flex-wrap:wrap;gap:10px;padding:2px 2px 6px}
.th{flex:none;width:120px;cursor:grab;touch-action:none}
.th .im{position:relative;width:120px;height:90px;border-radius:8px;overflow:hidden;background:#000;box-shadow:0 0 0 .5px var(--line);transition:transform .16s var(--ease),box-shadow .16s var(--ease)}
.th:hover .im{transform:translateY(-2px);box-shadow:0 0 0 .5px var(--line),0 8px 18px rgba(0,0,0,.45)}
.th .im canvas,.th .im img{width:100%;height:100%;object-fit:contain;display:block}
.th.early .im{background:linear-gradient(100deg,#1c1c1e 30%,#2c2c2e 50%,#1c1c1e 70%);background-size:220% 100%;animation:sheen 1.1s linear infinite}
.th .im .c{position:absolute;right:5px;bottom:4px;font-size:10px;color:#fff;background:rgba(0,0,0,.55);border-radius:4px;padding:0 4px}
.th .im .c.n{font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;background:rgba(0,0,0,.7)}
.th .im .dot{position:absolute;left:6px;top:6px;width:7px;height:7px;border-radius:50%;background:var(--blue);box-shadow:0 0 0 2px rgba(0,0,0,.5)}
.th .l{margin-top:5px;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#e5e5ea}
.th.dragging{opacity:.35}
.strip.inview{box-shadow:inset 0 0 0 2px var(--purple)}
.strip.cur.inview{box-shadow:inset 0 0 0 2px var(--green,#30d158)}
.th.inpane .im{box-shadow:0 0 0 2px var(--purple)}
.strip.cur .th.inpane .im{box-shadow:0 0 0 2px var(--cur,#0a84ff)}
.th .im .pn{position:absolute;left:5px;top:4px;min-width:15px;height:15px;padding:0 3px;border-radius:4px;background:var(--purple);color:#fff;font:700 10px/15px system-ui,sans-serif;text-align:center}
.strip.cur .th .im .pn{background:var(--cur,#0a84ff)}
.wait{color:var(--sub);font-size:12px;padding:20px 4px;display:flex;gap:10px}
.sk{width:120px;height:90px;border-radius:8px;background:linear-gradient(100deg,#2c2c2e 30%,#3a3a3c 50%,#2c2c2e 70%);background-size:220% 100%;animation:sheen 1.1s linear infinite}
.none{color:var(--sub);font-size:12px;padding:6px 2px 4px}
.empty{color:var(--sub);text-align:center;padding:40px 10px}
#ins{position:fixed;left:0;top:0;width:3px;border-radius:2px;background:var(--blue);box-shadow:0 0 0 3px rgba(10,132,255,.25);z-index:98;pointer-events:none;transition:transform .08s var(--ease)}
#ghost{position:fixed;left:0;top:0;width:132px;height:99px;border-radius:9px;overflow:hidden;pointer-events:none;z-index:99;box-shadow:0 18px 40px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.15);transform-origin:0 0;will-change:transform}
#ghost canvas,#ghost img{width:100%;height:100%;object-fit:contain;background:#000}
.lkp{position:fixed;z-index:99998;box-sizing:border-box;padding:12px 14px 13px;border-radius:12px;background:#2c2c2e;border:1px solid rgba(255,255,255,.16);box-shadow:0 12px 36px rgba(0,0,0,.6);color:#eee;font:13px/18px system-ui,sans-serif;max-height:calc(100vh - 12px);overflow:auto}
.lkp .t{font-weight:700;font-size:13.5px;padding-right:22px}.lkp .x{position:absolute;right:8px;top:8px;width:22px;height:22px;line-height:22px;text-align:center;border-radius:6px;color:#aaa;cursor:pointer}.lkp .x:hover{background:rgba(255,255,255,.1);color:#fff}
.lkp .pr{margin:7px 0 0;color:#c7c7cc}.lkp .pr b{color:#fff;font-weight:600}
.lkp .m{margin:9px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}.lkp .m.bad{color:#ffb4a8}.lkp .m.good{color:#7ef0a0}
.lkp .w{margin:10px 0 0;padding:9px 11px;border-radius:8px;background:rgba(255,214,10,.1);border:1px solid rgba(255,214,10,.45);white-space:pre-wrap;overflow-wrap:anywhere}.lkp .w b{display:block;color:#ffd60a;margin-bottom:3px}
.lkp .bs{display:flex;flex-wrap:wrap;gap:8px;margin-top:11px}
.lkp button{font:600 12.5px/18px system-ui,sans-serif;padding:5px 13px;border-radius:7px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.09);color:#fff;cursor:pointer}.lkp button:hover{background:rgba(255,255,255,.17)}.lkp button:disabled{opacity:.45;cursor:default}
.lkp button.go{background:var(--cur,#0a84ff);border-color:transparent}.lkp button.sub{background:none;border-color:transparent;color:#9ab;padding-left:4px;padding-right:4px;font-weight:500}
#toast{position:fixed;left:50%;bottom:16px;transform:translateX(-50%) translateY(20px);opacity:0;background:rgba(44,44,46,.92);backdrop-filter:blur(20px);padding:8px 14px;border-radius:10px;font-size:12.5px;transition:all .25s var(--ease);pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,.4)}
#toast.on{opacity:1;transform:translateX(-50%) translateY(0)}
::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-thumb{background:rgba(255,255,255,.18);border-radius:10px;border:3px solid transparent;background-clip:content-box}
`;

  // Popup state (per viewer page).
  let swSel = null;              // Set of selected study keys
  // "Relevant only" lasts for the study it was switched on for and is never saved, so every new
  // study starts with all its priors listed (a saved switch hid priors on later studies).
  let swRelOnly = false, swRelUid = '';
  function swRelSet(on) { swRelOnly = !!on; swRelUid = on ? histCurUid() : ''; }
  function swRelCheck() {   // the viewer moved on to another study without reloading: show everything again
    if (!swRelOnly) return;
    const u = histCurUid(); if (!u) return;
    if (!swRelUid) swRelUid = u; else if (u !== swRelUid) swRelSet(false);
  }
  // A study date the way the series window shows it (cfg.swDateFmt); text that isn't a date stays as it is.
  function swDateShow(text) {
    if (cfg.swDateFmt === 'name' || !text) return text;
    const t = new Date(Date.parse(text)); if (isNaN(t)) return text;
    return String(t.getMonth() + 1).padStart(2, '0') + '/' + String(t.getDate()).padStart(2, '0') + '/' + t.getFullYear();
  }
  let swExpandedByUs = new Set();
  let swModel = [];
  const swWaitSince = new Map();      // study key -> when we started waiting for its thumbnails
  const SW_WAIT_MS = 6000;
  const SW_NONIMAGE = /^(SR|PR|KO|DOC|SEG|RWV|REG|AU|ECG|HD|PLAN|RTPLAN|RTSTRUCT|RTRECORD)$/;
  // v3.97.0: a study's image modalities ("CT, KO" → ["CT"]); CR and DX count as one (both plain film).
  function swImageMods(mod) { return [...new Set(String(mod || '').toUpperCase().split(/[^A-Z]+/).filter((m) => m && !SW_NONIMAGE.test(m)).map((m) => (m === 'DX' ? 'CR' : m)))]; }

  function swAttach(w) {
    swWin = w;
    const doc = w.document;
    doc.open();
    doc.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Series — OnePacs</title></head><body></body></html>');
    doc.close();
    doc.documentElement.dataset.swAttached = SW_TOKEN;
    const st = doc.createElement('style'); st.textContent = SW_CSS; doc.head.appendChild(st);
    // If this viewer page reloads (next study), the window finds the new page by itself.
    // v3.81.0: the pop-out window outlives the viewer page, so the old "hello" timer is stopped
    // first (before, every study added one more timer to the pop-out).
    try {
      const s = doc.createElement('script');
      s.textContent = "if(window.__swHello)clearInterval(window.__swHello);window.__swHello=setInterval(function(){try{var o=window.opener;if(!o||o.closed){window.close();return;}o.postMessage({onepacsSeriesWindow:'hello',attached:document.documentElement.getAttribute('data-sw-attached')||''},'*');}catch(e){}},1000);";
      doc.head.appendChild(s);
    } catch (e) {}
    doc.body.innerHTML =
      '<div id="app"><header><div id="bar"><span class="t">Series</span><button id="abtn" title="Sort every study\u2019s series the same way (axial, sagittal, coronal, MIPs and other, scouts, paperwork last; change it in \u2699). Drag a thumbnail to change that study\u2019s order; Page Up/Down follows it."><span class="sw"></span>Align views</button><button id="lbtn" title="Change the viewer layout"><span class="gi"><i></i><i></i><i></i><i></i></span>Layout</button><span class="s" id="hs"></span><span id="snap"><button data-h="l" title="Fill the left half of this screen"><i class="hl"></i></button><button data-h="r" title="Fill the right half of this screen"><i class="hr"></i></button></span></div><div id="mapwrap"><div id="qlay">' + swQlayHtml() + '</div><div id="map"></div></div><div id="grip" title="Drag to resize the pane map"></div></header>' +
      '<main><aside><div class="ah"><span>Studies</span><button id="rbtn" title="Show only priors of the same body region as the current study. Turns itself off for the next study."><span class="sw"></span>Relevant only</button></div><div id="list"></div></aside><div id="vgrip" title="Drag to resize the study list (double-click to reset)"></div>' +
      '<section id="strips"></section></main></div><div id="toast"></div>';
    swSel = null; swExpandedByUs = new Set(); swRelSet(false);
    // Fill the left or right half of the screen the window is on.
    doc.getElementById('snap').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const s = w.screen;
      const L = s.availLeft || 0, T = s.availTop || 0, W = Math.floor(s.availWidth / 2), H = s.availHeight;
      try { w.moveTo(b.dataset.h === 'l' ? L : L + W, T); w.resizeTo(W, H); } catch (er) { log('half screen: ' + er.message); }
    });
    const rbtn = doc.getElementById('rbtn');
    rbtn.addEventListener('click', () => { swRelSet(!swRelOnly); swRender(); swToast(swRelOnly ? 'Showing relevant priors only, for this study' : 'Showing all studies'); });
    const abtn = doc.getElementById('abtn');
    abtn.classList.toggle('on', cfg.swAlign !== false);
    abtn.addEventListener('click', () => { cfg.swAlign = cfg.swAlign === false; save(); abtn.classList.toggle('on', cfg.swAlign); swFlip(() => swRender()); swToast(cfg.swAlign ? 'Aligned: ' + swGroups().map((g) => SW_GROUP_NAMES[g]).join(', ') : 'Original order (or your own)'); });
    const lbtn = doc.getElementById('lbtn');
    lbtn.addEventListener('click', (e) => { e.stopPropagation(); swLayoutPicker(doc, lbtn); });
    // Drag the grip under the map to make the map bigger or smaller.
    const grip = doc.getElementById('grip');
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const y0 = e.clientY, h0 = cfg.swMapH || DEFAULTS.swMapH;
      grip.classList.add('on'); doc.body.classList.add('resizing');
      const mv = (ev) => {
        const max = Math.max(120, Math.round(w.innerHeight * 0.7));
        cfg.swMapH = Math.max(80, Math.min(max, h0 + ev.clientY - y0));
        swMapRender(true);
      };
      const upH = () => { doc.removeEventListener('pointermove', mv, true); doc.removeEventListener('pointerup', upH, true); grip.classList.remove('on'); doc.body.classList.remove('resizing'); save(); };
      doc.addEventListener('pointermove', mv, true);
      doc.addEventListener('pointerup', upH, true);
    });
    grip.addEventListener('dblclick', () => { cfg.swMapH = DEFAULTS.swMapH; save(); swMapRender(true); });
    // Divider between the study list and the thumbnails: drag left/right, double-click resets.
    const mainEl = doc.querySelector('main'), vgrip = doc.getElementById('vgrip');
    const setAside = (px) => mainEl.style.setProperty('--asideW', px + 'px');
    setAside(cfg.swAsideW || 260);
    swColorVars(doc);   // v3.24: colors from ⚙ > Colors
    vgrip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const x0 = e.clientX, w0 = cfg.swAsideW || 260;
      vgrip.classList.add('on'); doc.body.classList.add('resizing-x');
      const mv = (ev) => { cfg.swAsideW = Math.max(160, Math.min(Math.round(w.innerWidth * 0.6), w0 + ev.clientX - x0)); setAside(cfg.swAsideW); };
      const upH = () => { doc.removeEventListener('pointermove', mv, true); doc.removeEventListener('pointerup', upH, true); vgrip.classList.remove('on'); doc.body.classList.remove('resizing-x'); save(); };
      doc.addEventListener('pointermove', mv, true);
      doc.addEventListener('pointerup', upH, true);
    });
    vgrip.addEventListener('dblclick', () => { cfg.swAsideW = 260; save(); setAside(260); });
    // Page Up / Page Down in this window = Previous / Next Series in the selected pane
    // (priors step through the prior's own series).
    // The custom-layout key (Q by default) works here too.
    doc.addEventListener('keydown', (e) => {
      const h = cfg.layoutHotkey;
      if (e.repeat || !h || !h.key || (e.key || '').toLowerCase() !== h.key.toLowerCase()) return;
      if (!!e.ctrlKey !== !!h.ctrlKey || !!e.altKey !== !!h.altKey || !!e.shiftKey !== !!h.shiftKey || !!e.metaKey !== !!h.metaKey) return;
      const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault(); e.stopPropagation();
      toggleLayout();
      swToast('Custom 2x2 ' + (cfg.customLayout ? 'on' : 'off'));
      setTimeout(() => swMapRender(true), 350); setTimeout(() => swMapRender(true), 900);
    }, true);
    // v3.16: big 1x2 / 2x2 buttons beside the map, and their keys.
    // v4.1.0: one click handler on the column, since the buttons are rebuilt when their spaces change in the gear panel.
    const qcol = doc.getElementById('qlay');
    if (qcol) qcol.addEventListener('click', (ev) => {
      const b = ev.target && ev.target.closest && ev.target.closest('#qlay button'); if (!b) return;
      if (b.dataset.g !== 'c') { const g = +b.dataset.g; (g === 8 ? swSetLayout(2, 4, false) : qlSet(g)).then(() => swQlayMark()); return; }   // v3.92: 4x2 = 4 across, 2 rows
      // Toggle: on -> back to plain 2x2; off -> custom layout.
      swSetLayout(2, 2, !cfg.customLayout).then(() => { swQlayMark(); setTimeout(() => swMapRender(true), 350); setTimeout(() => swMapRender(true), 900); });
    });
    swQlayMark();
    doc.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const g = quickLayoutFor(e); if (!g) return;
      e.preventDefault(); e.stopPropagation();
      qlSet(g).then(() => swQlayMark());
    }, true);
    doc.addEventListener('keydown', (e) => {
      if (e.key !== 'PageUp' && e.key !== 'PageDown') return;
      e.preventDefault(); e.stopPropagation();
      swStep(e.key === 'PageDown' ? 1 : -1);
    }, true);
    doc.addEventListener('pointerdown', (e) => { if (e.isTrusted) nsgSeq++; }, true);   // v4.5.0: ends the watch after a step
    krPopoutKeys(doc);   // v3.91.0: OnePacs letter keys pressed here go to the viewer
    doc.addEventListener('contextmenu', (e) => e.preventDefault(), true);
    doc.addEventListener('dragstart', (e) => e.preventDefault(), true);
    swHint();
    vwTrack();
    swRender(); swMapRender(true);
    swWatch();
    // Hide the list in the viewer (OnePacs's own "Series" button), keeping it in the page.
    if (cfg.swHideInViewer && swPanelOpen()) {
      if (swToggleNative()) {
        swClosedNative = true;
        setTimeout(() => {
          if (!swFindRoot() || !swFindRoot().isConnected) {
            swRoot = null; swToggleNative(); swClosedNative = false;
            toast('The viewer needs its own Series list open for the window to work, so it was left open.', 4000);
          }
        }, 600);
      }
    }
    swBadgeUpdate();
    if (!swTick) swTick = every(700, 'pop-out heartbeat', swHeartbeat);
    log('series window attached');
  }

  let swBeat = 0;
  function swHeartbeat() {
    if (!swWin) return;
    if (swWin.closed) { cfg.swOn = false; save(); swDetach(); return; }
    swBeat++;
    if (swBeat % 2 === 0) {
      try {
        const p = { x: swWin.screenX, y: swWin.screenY, w: swWin.outerWidth, h: swWin.outerHeight };   // used when monitor placement is off or not allowed
        const o = cfg.swPos || {};
        if (p.w > 200 && (p.x !== o.x || p.y !== o.y || p.w !== o.w || p.h !== o.h)) { cfg.swPos = p; save(); }
      } catch (e) {}
      // Still showing "not found" (the list wasn't ready, or OnePacs swapped it out): look again.
      const d = swDoc();
      if (!swRoot || !swRoot.isConnected || (d && d.querySelector('#list .empty'))) { swRoot = null; swWatch(); swRender(); }
      else { swCatchUp(); swResort(); }
      swThumbs();
    }
    swMapRender();
  }

  // v4.23.1: a picked prior's tiles stayed gray until ANOTHER prior was opened. The list watcher
  // (swObs) sat on a list OnePacs had since rebuilt: any reader of the list moves swRoot to the new
  // one, so the "is it still in the page" check passed and nothing watched the new list. Now the
  // watcher moves too, and while a card still waits for pictures the list is simply read again.
  function swCatchUp() {
    const doc = swDoc(); if (!doc) return;
    const root = swFindRoot(), moved = !!root && root !== swObsRoot;
    if (moved) { SWE.moved++; swWatch(); }
    const waiting = [...doc.querySelectorAll('#strips .strip')].filter((n) => n.querySelector('.wait') || [...n.querySelectorAll('.th')].some((t) => t._series && t._series.early)).map((n) => n.dataset.key);
    if (!moved && !waiting.length) return;
    swStudiesMemo.t = 0;
    const ready = (swStudies() || []).some((s) => waiting.includes(s.key) && s.series.length && !s.early);
    if (ready && !moved && !swRenderFirst) SWE.late++;   // no redraw was on its way
    if (moved || ready) swRender(); else swThumbs();
  }
  // After a pick: a few looks on the pop-out's own clock (the viewer's timers stop while its window is covered).
  function swCatchUpSoon() {
    for (const ms of [1000, 2000, 3300, 5000, 8000, 13000]) try { swWin.setTimeout(() => { try { swCatchUp(); } catch (e) {} }, ms); } catch (e) {}
  }
  function swWatch() {
    if (swObs) swObs.disconnect();
    const root = swObsRoot = swFindRoot();
    if (!root) return;
    swObs = new MutationObserver(() => {
      swStudiesMemo.t = 0;   // the list changed: re-read it next time
      clearTimeout(swRenderTimer);
      const now = Date.now(); if (!swRenderFirst) swRenderFirst = now;
      // Wait for a quiet 250 ms, but never more than 1 s (OnePacs updates thumbnails a lot while loading).
      swRenderTimer = setTimeout(() => { swRenderFirst = 0; const t0 = performance.now(); swRender(); perfAdd('pop-out render', performance.now() - t0); }, now - swRenderFirst > 1000 ? 0 : 250);
    });
    swObs.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'src'] });
  }

  const el = (doc, tag, cls, html) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  // Keep existing nodes (no flicker): reuse by data-key, add new ones, drop old ones, keep order.
  function reconcile(parent, items, keyOf, make, update) {
    const old = new Map([...parent.children].filter((c) => c.dataset.key).map((c) => [c.dataset.key, c]));
    let prev = null;
    for (const it of items) {
      const k = keyOf(it);
      let n = old.get(k);
      if (n) old.delete(k); else { n = make(it); n.dataset.key = k; }
      update(n, it);
      const want = prev ? prev.nextSibling : parent.firstChild;
      if (n !== want) parent.insertBefore(n, want);
      prev = n;
    }
    for (const n of old.values()) n.remove();
    // Drop anything not placed this round (rows left over from duplicate keys, or without a key).
    if (prev) { while (prev.nextSibling) prev.nextSibling.remove(); } else parent.textContent = '';
  }

  function swRender() {
    try { swRenderInner(); } catch (e) { log('series window render failed: ' + e.message); }
  }
  // v4.22.1 (the radiologist's MR brain, Dec 22): the cards were sorted by series NAME before the images'
  // tags had loaded (ADC maps after the coronals), and nothing sorted them again. Page Up/Down sorted
  // afresh, by then with the tags (ADC maps with the axials), so it jumped around the window.
  // Now the order on screen is remembered and is the order the keys follow, and the window
  // sorts itself again when the tags change the order.
  const swShown = new Map();   // study key -> series keys, as the window shows them now
  function swStepList(s) {
    const keys = swDoc() ? swShown.get(s.key) : null;
    if (keys && keys.length === s.series.length) {
      const by = new Map(s.series.map((x) => [x.key, x]));
      const list = keys.map((k) => by.get(k));
      if (list.every(Boolean)) return list;
    }
    return swOrdered(s);
  }
  function swResort() {
    if (!swShown.size) return;
    for (const s of swStudies() || []) {
      const keys = swShown.get(s.key);
      if (keys && keys.length === s.series.length && swOrdered(s).some((x, i) => x.key !== keys[i])) { swFlip(() => swRender()); return; }
    }
  }
  function swRenderInner() {
    const doc = swDoc();
    if (!doc || !doc.getElementById('list')) return;
    swShown.clear();
    const studies = swStudies();
    const list = doc.getElementById('list'), strips = doc.getElementById('strips');
    if (!studies || !studies.length) {
      list.innerHTML = '<div class="empty">The viewer’s study list was not found.<br>Open it once with the viewer’s “Series” button.</div>';
      strips.innerHTML = ''; swModel = []; return;
    }
    swModel = studies;
    if (!swSel) {
      // v3.44: start with ONLY the current study; the radiologist ticks each prior.
      // (cfg.swAutoPrior brings back the old start: also the newest relevant prior.)
      swSel = new Set();
      const cur = studies.find((s) => s.current);
      if (cur) swSel.add(cur.key);
      const prior = cfg.swAutoPrior ? (studies.find((s) => !s.current && s.relevant) || studies.find((s) => !s.current)) : null;
      if (prior) swSel.add(prior.key);
      for (const s of studies) if (swSel.has(s.key)) swEnsureOpen(s);
    }
    swRelCheck();
    { const rb = doc.getElementById('rbtn'); if (rb) rb.classList.toggle('on', swRelOnly); }
    const shown = swRelOnly ? studies.filter((s) => s.relevant || swSel.has(s.key)) : studies;
    // v3.39: studies from the same day get a bracket in the left margin with their count (cfg.swDayBracket).
    const dayPos = new Map();
    if (cfg.swDayBracket !== false) {
      for (let i = 0; i < shown.length;) {
        let j = i;
        while (shown[i].dateText && j + 1 < shown.length && shown[j + 1].dateText === shown[i].dateText) j++;
        const n = j - i + 1;
        if (n > 1) for (let k = i; k <= j; k++) dayPos.set(shown[k].key, { k: k - i, n });
        i = j + 1;
      }
    }
    list.classList.toggle('dayb', dayPos.size > 0);
    list.dataset.ds = cfg.swListDate || 'soft';      // v3.46: left-list date style
    list.dataset.pr = cfg.swPriorRows || 'pane';     // v3.46: purple prior rows
    list.dataset.sm = cfg.swSameMod || 'off';       // v3.97.0: pink cue on same-modality priors
    const curMods = swImageMods((studies.find((x) => x.current) || {}).mod);
    reconcile(list, shown, (s) => s.key, (s) => {
      const n = el(doc, 'div', 'study', '<div class="check"></div><div class="mod"></div><div class="meta"><div class="n"></div><div class="d"></div></div><span class="lkb" title="Reading this study too? Link it with the current one">🔗</span>');
      n.addEventListener('click', () => swToggleStudy(n.dataset.key));
      { const m = n.querySelector('.mod'); m.addEventListener('mouseenter', () => { swImpEnter(n); swHistEnter(n); }); m.addEventListener('mouseleave', () => { swImpLeave(); swHistLeave(); });
        // v4.21.0: a click (ticking the study) closes the hover box, so it can't sit over that study's thumbnails with its Add Prior button under the next click. Hovering again brings it back.
        m.addEventListener('click', () => { swImpHide(); swHistHide(); }); }   // v3.95.0, v4.9.0 history on the current study
      n.querySelector('.lkb').addEventListener('click', (e) => { e.stopPropagation(); if (cfg.reportLink === false) swToggleLinked(n.dataset.key); else swLinkOpen(n); });
      return n;
    }, (n, s) => {
      n.classList.toggle('on', swSel.has(s.key));
      n.querySelector('.mod').textContent = s.mod || '—';
      n.classList.toggle('cur', !!s.current);
      n.classList.toggle('lnk', !!s.linked);
      n.classList.toggle('pri', !s.current && !s.linked);
      n.classList.toggle('virt', !!s.virtual);
      n.classList.toggle('samemod', !s.current && curMods.length > 0 && swImageMods(s.mod).some((m) => curMods.includes(m)));   // v3.97.0
      // v4.16.0 (the radiologist): the browser's white tooltip covered the boxes that open from the
      // modality icon, so it is on the study name only, never on the icon.
      n.querySelector('.n').title = s.linked ? 'Linked: read together with the current study' : s.virtual ? 'From Study History (not opened with the viewer). Click to load it from OnePacs.' : '';
      n.querySelector('.n').textContent = s.desc || 'Study';
      // v3.22.3: same-day time is plain text (soft mint since v3.23.3, cfg.swTimeColor) just LEFT of the pill (no dot); pills are right-justified, so the dates line up.
      n.querySelector('.d').innerHTML = (s.current ? '<span class="ctag">CURRENT</span>' : '') + (s.linked ? '<span class="ltag">LINKED</span>' : '') + '<span class="tdp">' + (s.showTime && s.timeText ? '<span class="tml">' + esc(s.timeText) + '</span>' : '') + (!s.dateText ? '' : '<span class="dp' + (s.current ? '' : ' prior') + (s.recent ? ' recent' : '') + '">' + yearHtml(swDateShow(s.dateText), !s.current && !s.recent) + '</span>') + '</span>';   // v3.62.2: time + date kept together, time LEFT of the date on every row (CURRENT/LINKED tag above)
      const p = dayPos.get(s.key);
      let gb = n.querySelector(':scope > .gb');
      if (!p) { if (gb) gb.remove(); }
      else {
        if (!gb) { gb = el(doc, 'span', 'gb'); n.appendChild(gb); }
        gb.className = 'gb' + (p.k === 0 ? ' first' : '') + (p.k === p.n - 1 ? ' last' : '');
        const mid = p.n % 2 ? (p.k === (p.n - 1) / 2 ? 'odd' : '') : (p.k === p.n / 2 - 1 ? 'even' : '');
        const h = mid ? '<i class="' + mid + '">' + p.n + '</i>' : '';
        if (gb.innerHTML !== h) gb.innerHTML = h;
      }
    });
    const picked = studies.filter((s) => swSel.has(s.key));
    if (!picked.length) { strips.innerHTML = '<div class="empty">Pick studies on the left to see their series side by side.</div>'; return; }
    reconcile(strips, picked, (s) => s.key, (s) => {
      const n = el(doc, 'div', 'strip', '<div class="h"><span class="n"></span><span class="d"></span><span class="x" title="Hide this study">✕</span></div><div class="row"></div>');
      n.querySelector('.x').addEventListener('click', () => swToggleStudy(n.dataset.key));
      return n;
    }, (n, s) => {
      n.classList.toggle('cur', !!s.current);
      n.classList.toggle('lnk', !!s.linked);
      n.querySelector('.n').innerHTML = esc((s.mod ? s.mod + ' · ' : '') + (s.desc || 'Study')) + (s.current ? '<span class="tag">CURRENT</span>' : s.linked ? '<span class="tag lt">LINKED</span>' : '');
      const dd = n.querySelector('.d');
      dd.innerHTML = (s.showTime && s.timeText ? '<span class="tm">' + esc(s.timeText) + '</span>' : '') + yearHtml(swDateShow(s.dateText), !s.current && !s.recent);   // v3.61.2: time LEFT of the date, so dates stay right-aligned
      // Dates stand out: an orange pill on every study (size and place set in ⚙ "Pop-out dates").
      // v3.17: priors get a purple fill (orange = date, purple = prior).
      dd.classList.add('pill', 'new');
      dd.classList.toggle('prior', !s.current && !s.linked);
      dd.classList.toggle('recent', !!s.recent);
      dd.style.display = s.dateText ? '' : 'none';   // no date found: no pill (never other text)
      n.classList.toggle('bigdate', (cfg.swDateStyle || 'big') === 'big');
      const row = n.querySelector('.row');
      { const ck = SWE.clicks.find((c) => c.key === s.key && c.list == null && !c.had); if (ck && s.series.length) { if (s.early) { if (ck.early == null) { ck.early = Date.now() - ck.t; SWE.shown++; } } else ck.list = Date.now() - ck.t; } }   // v4.4.0
      if (s.virtual && !s.series.length) {   // v3.96.0: a Study History prior: loaded only now that it was clicked
        const v = apStripText(s);
        const h = (v.wait ? '<div class="wait"><div class="sk"></div><div class="sk"></div><div class="sk"></div></div>' : '') + '<div class="none">' + esc(v.text) + '</div>';
        if (row.innerHTML !== h) row.innerHTML = h;
        return;
      }
      if (!s.series.length) {
        // Report-only studies (SR, PR, KO…) have no pictures: say so instead of "loading".
        const mods = String(s.mod || '').split(/[^A-Z]+/).filter(Boolean);
        const reportOnly = mods.length && mods.every((m) => SW_NONIMAGE.test(m));
        if (!swWaitSince.has(s.key)) { swWaitSince.set(s.key, Date.now()); setTimeout(swRender, SW_WAIT_MS + 100); }
        if (reportOnly || Date.now() - swWaitSince.get(s.key) > SW_WAIT_MS) {
          const txt = reportOnly ? 'No images \u00b7 report only (' + mods.join(', ') + ')' : 'No images to show';
          if (!row.querySelector('.none') || row.textContent !== txt) row.innerHTML = '<div class="none">' + esc(txt) + '</div>';
        } else if (!row.querySelector('.wait')) row.innerHTML = '<div class="wait"><div class="sk"></div><div class="sk"></div><div class="sk"></div></div>';
        return;
      }
      const shownList = swOrdered(s);
      swShown.set(s.key, shownList.map((x) => x.key));   // v4.22.1: Page Up/Down steps in exactly this order
      reconcile(row, shownList, (x) => x.key, (x) => {
        const t = el(doc, 'div', 'th', '<div class="im"></div><div class="l"></div>');
        t.addEventListener('pointerdown', (e) => swThumbDown(e, t));
        return t;
      }, (t, x) => {
        t._series = x;
        t.classList.toggle('early', !!x.early && x.painted !== true && !x.noPic);   // v4.4.0: listed before its picture came
        const im = t.querySelector('.im');
        const isImg = x.thumb && x.thumb.tagName === 'IMG';
        let pic = im.querySelector(isImg ? 'img' : 'canvas');
        if (!pic) { im.innerHTML = ''; pic = doc.createElement(isImg ? 'img' : 'canvas'); im.appendChild(pic); }
        if (isImg && pic.src !== x.thumb.src) pic.src = x.thumb.src;
        im.querySelector('.c')?.remove(); im.querySelector('.dot')?.remove();
        // v3.78: the corner shows the number of images (the radiologist picks thicker slices at a glance); series # stays in the tooltip.
        const nImg = swImageCount(x), mode = cfg.swThumbNum || 'images';
        const cTxt = mode === 'series' || !nImg ? (x.count ? (mode === 'series' ? x.count : 'S' + x.count) : '')
          : mode === 'both' && x.count ? 'S' + x.count + ' \u00b7 ' + nImg + ' img' : nImg + ' img';
        if (cTxt) { const c = el(doc, 'div', 'c' + (mode !== 'series' && nImg ? ' n' : ''), esc(cTxt)); im.appendChild(c); }
        if (x.shown) im.appendChild(el(doc, 'div', 'dot'));
        t.querySelector('.l').textContent = x.desc;
        t.title = x.desc + (x.count ? '\nSeries ' + x.count : '') + (nImg ? ' \u00b7 ' + nImg + ' image' + (nImg === 1 ? '' : 's') : '') + '\nDrag onto a pane above, or click to load into the selected pane.';
      });
    });
    swThumbs();
    swMarkInPane();
  }
  // Which thumbnails are on screen: purple ring + pane number on the thumbnail, and a
  // purple border on a prior's card that has a series in a pane (blue/green for current).
  function swMarkInPane() {
    const doc = swDoc(); if (!doc) return;
    const panes = swPanes();
    const where = new Map();                        // series id -> pane numbers
    panes.forEach((p, i) => { for (const v of paneIds(p, i).series) { if (!where.has(v)) where.set(v, []); where.get(v).push(i + 1); } });
    for (const strip of doc.querySelectorAll('.strip')) {
      let any = false;
      for (const t of strip.querySelectorAll('.th')) {
        const x = t._series; if (!x) continue;
        const nums = [...new Set(entryIds(x).flatMap((v) => where.get(v) || []))].sort((a, b) => a - b);
        t.classList.toggle('inpane', nums.length > 0);
        const im = t.querySelector('.im'); let pn = im && im.querySelector('.pn');
        if (nums.length) {
          any = true;
          if (!pn && im) { pn = doc.createElement('div'); pn.className = 'pn'; im.appendChild(pn); }
          if (pn) { pn.textContent = nums.join(','); pn.title = 'In pane ' + nums.join(', '); }
          im && im.querySelector('.dot')?.remove();
        } else if (pn) pn.remove();
      }
      strip.classList.toggle('inview', any);
    }
    // v3.46: list rows of studies with a series in a viewer pane (purple for priors, cfg.swPriorRows).
    const inKeys = new Set();
    for (const s of swModel || []) if (s.series.some((x) => entryIds(x).some((v) => where.has(v)))) inKeys.add(s.key);
    for (const r of doc.querySelectorAll('#list .study')) r.classList.toggle('inpane', inKeys.has(r.dataset.key));
  }

  // Expand a study in the viewer's list, as if he clicked it there. OnePacs listens on
  // an inner part of the row, so try the parts (date, name, modality box, whole row)
  // until the list reacts, and remember which one works.
  let swQueue = Promise.resolve();
  function swClickRow(s, toOpen) {
    swQueue = swQueue.then(async () => {
      // v4.23.1: OnePacs may have rebuilt its list since this row was read: click the row that is there now.
      swStudiesMemo.t = 0;
      const now = (swStudies() || []).find((x) => x.key === s.key && !x.virtual);
      if (now) { if (toOpen && now.series.length && !now.early) return true; s = now; }   // already open: a click would close it
      const cands = [['date', s.dEl], ['name', s.descEl], ['modality', s.modEl], ['row', s.header]].filter(([, e]) => e && e.isConnected);
      cands.sort((a, b) => (b[0] === cfg.swExpandHow) - (a[0] === cfg.swExpandHow));
      const ck = SWE.clicks.find((c) => c.key === s.key && c.react == null), t0 = Date.now();
      for (const [kind, e] of cands) {
        // v4.4.0: the way that worked before gets 2.5 s (OnePacs can be slow to react while it is
        // downloading); a second click too early would close the row again.
        if (await clickAndWatch(e, kind === cfg.swExpandHow ? 2500 : 500)) {
          if (ck) { ck.react = Date.now() - t0; ck.how = kind; }
          if (cfg.swExpandHow !== kind) { cfg.swExpandHow = kind; save(); }
          log('study row reacted to a click on its ' + kind);
          return true;
        }
      }
      log('study row did not react to any click');
      return false;
    });
    return swQueue;
  }
  function clickAndWatch(e, ms) {
    return new Promise((res) => {
      const root = swFindRoot() || e.parentElement;
      let hit = false;
      const mo = new MutationObserver(() => { hit = true; });
      mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
      fireClick(e);
      const end = Date.now() + ms;
      const tick = () => { if (hit || Date.now() > end) { mo.disconnect(); res(hit); } else setTimeout(tick, 30); };
      tick();
    });
  }
  function swEnsureOpen(s) {
    if (s.virtual) { apFetchOne(s.uid); return; }   // v3.96.0: the only time the server is asked for it
    if (s.series.length && !s.early) return;
    swExpandedByUs.add(s.key);
    swClickRow(s, true).then((ok) => { if (!ok) swToast('Couldn\u2019t open ' + (s.desc || 'that study') + ' in the viewer list.'); });
  }
  function swToggleStudy(key) {
    const s = swModel.find((x) => x.key === key);
    if (!s) return;
    if (swSel.has(key)) {
      swSel.delete(key);
      swWaitSince.delete(key);
      if (swExpandedByUs.has(key) && s.series.length) { swClickRow(s); swExpandedByUs.delete(key); }   // tidy up what we opened
    } else {
      // At most swMaxStudies rows: the one picked longest ago (never the current study) makes room.
      const max = cfg.swMaxStudies || 6;
      while (swSel.size >= max) {
        const cur = swModel.find((x) => x.current);
        const drop = [...swSel].find((k) => !cur || k !== cur.key) || [...swSel][0];
        swSel.delete(drop);
        swToast('Showing up to ' + max + ' studies');
      }
      swSel.add(key);
      SWE.clicks.push({ key, t: Date.now(), had: s.series.length > 0 }); if (SWE.clicks.length > 12) SWE.clicks.shift();   // v4.4.0: timing for the performance check
      swStudiesMemo.t = 0;   // re-read now, so a picked study's series show at once
      for (const x of (SW_EARLY.get(key) || { list: [] }).list) if (x.painted !== true) { x.since = 0; x.asked = x.noPic = false; }   // picked again: a fresh try
      swEnsureOpen(s);
      swCatchUpSoon();
    }
    swRender();
  }

  // Copy thumbnail pixels (OnePacs draws them into canvases).
  function drawInto(dst, src, cover) {
    if (!src || !src.width || !src.height) return;
    const r = dst.getBoundingClientRect();
    const W = Math.max(1, Math.round(r.width * 2)) || src.width, H = Math.max(1, Math.round(r.height * 2)) || src.height;
    if (dst.width !== W) dst.width = W;
    if (dst.height !== H) dst.height = H;
    const ctx = dst.getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    const k = cover ? Math.max(W / src.width, H / src.height) : Math.min(W / src.width, H / src.height);
    const w = src.width * k, h = src.height * k;
    try { ctx.drawImage(src, (W - w) / 2, (H - h) / 2, w, h); } catch (e) {}
  }
  function swThumbs() {
    const doc = swDoc();
    if (!doc || doc.visibilityState === 'hidden') return;
    for (const t of doc.querySelectorAll('.th')) {
      const x = t._series, c = t.querySelector('.im canvas');
      if (x && x.early && x.painted !== true) { swEarlyPaint(x); t.classList.toggle('early', !x.noPic); continue; }   // v4.4.0: no picture yet: keep the shimmer (v4.23.1: unless none will come)
      t.classList.remove('early');
      if (x && c && x.thumb && x.thumb.tagName === 'CANVAS') drawInto(c, x.thumb, false);
    }
  }


  // Which series a cornerstone element shows (SeriesInstanceUID, else its description).
  function seriesKeyOf(el) {
    try {
      const en = cs().getEnabledElement(el);
      const img = en && en.image;
      if (!img) return '';
      const md = cs().metaData;
      const s = md && md.get ? md.get('generalSeriesModule', img.imageId) : null;
      const ds = img.data && img.data.string ? img.data : null;
      return (s && s.seriesInstanceUID) || (ds && ds.string('x0020000e')) || ((s && s.seriesDescription) ? 'd:' + s.seriesDescription : '');
    } catch (e) { return ''; }
  }
  // The side panel's thumbnail canvas for a series (OnePacs draws thumbnails with cornerstone too).
  function thumbForSeries(sk) {
    const root = swFindRoot();
    if (!sk || !root) return null;
    for (const el of enabledEls()) {
      if (!root.contains(el)) continue;
      if (seriesKeyOf(el) === sk) return el.tagName === 'CANVAS' ? el : el.querySelector('canvas');
    }
    return null;
  }

  // --- Live layout map ----------------------------------------------------
  // Blue = pane shows the current study, purple = a prior (the radiologist). Decided by the
  // series ids of the current study's thumbnails, then by study UID.
  let swCurMemo = { t: 0, ids: null };
  // Same calendar year as the current study (the owner's choice, Dec 13).
  function isRecentPrior(t, curT) { return !isNaN(t) && !isNaN(curT) && new Date(t).getFullYear() === new Date(curT).getFullYear(); }
  function swTimeOf(line) {
    const m = String(line || '').match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?/i);
    if (!m) return '';
    let h = +m[1]; if (m[3]) { if (/pm/i.test(m[3]) && h < 12) h += 12; if (/am/i.test(m[3]) && h === 12) h = 0; }
    return String(h).padStart(2, '0') + ':' + m[2];
  }
  function swOhifTime(s) {
    try {
      const words = (t) => new Set(String(t || '').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 1));
      const sw = words(s.desc);
      let best = null, bestN = -1;
      for (const st of ohifStudies()) {
        const x = stampOfDicom(st.studyDate, st.studyTime);
        if (!x || !st.studyTime) continue;
        const d = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][x.mo - 1] + ' ' + x.d + ', ' + x.y;
        if (!String(s.dateText).replace(/\b0(\d)/, '$1').includes(d) && Date.parse(s.dateText) !== Date.parse(d)) continue;
        const n = [...words(st.studyDescription)].filter((w) => sw.has(w)).length;
        if (n > bestN) { bestN = n; best = st; }
      }
      if (!best) return '';
      const t = String(best.studyTime).replace(/[^0-9]/g, '');
      return t.length >= 4 ? t.slice(0, 2) + ':' + t.slice(2, 4) : '';
    } catch (e) { return ''; }
  }
  function swCurrentTest() {
    if (Date.now() - swCurMemo.t > 1000) {
      let ids = null; const uids = new Set();
      try {
        const st = swStudies(); const cur = st && st.find((x) => x.current);
        if (cur && cur.series.length) ids = new Set(st.filter((x) => x.current || x.linked).flatMap((x) => x.series).flatMap((x) => entryIds(x)));
        // v3.86.0: series are listed but none of their ids could be read: that means "the list can't
        // tell", not "nothing is current". An empty set made every pane a prior (purple frames and
        // map), the current study's panes included, and skipped the fallbacks below.
        if (ids && !ids.size) ids = null;
        // v3.46: linked studies count as current, also when their series aren't listed.
        const lk = st ? st.filter((x) => x.linked) : [];
        if (lk.length) { const all = ohifStudies(); for (const s of lk) { const u = ohifUidOf(s, all); if (u) uids.add(u); } }
      } catch (e) {}
      swCurMemo = { t: Date.now(), ids, uids };
    }
    const ids = swCurMemo.ids;
    const lu = swCurMemo.uids || new Set();
    // v3.86.0: when the list can't tell, the map goes by OnePacs's own study id, as the pane
    // frames already do (before, the map then drew every pane as a prior). Still "not current"
    // when that id isn't known either.
    if (!ids) return (pane, i) => { try { refreshPriorMemo(); const u = paneIds(pane, i).study; return !!u && !!priorMemo.curUid && (u === priorMemo.curUid || lu.has(u)); } catch (e) { return false; } };
    const panes = swPanes();
    const info = panes.map((p, i) => paneIds(p, i));
    const curStudies = new Set(info.filter((x) => x.study && x.series.some((v) => ids.has(v))).map((x) => x.study));
    return (pane, i) => { const x = info[i] || paneIds(pane, i); return x.series.some((v) => ids.has(v)) || (!!x.study && (curStudies.has(x.study) || lu.has(x.study))); };
  }
  let swMapHold = { key: '', since: 0 };
  function swMapRender(force) {
    try { swQlayMark(); } catch (e) {}
    const doc = swDoc();
    const map = doc && doc.getElementById('map');
    if (!map) return;
    const panes = swPanes();
    const act = swActiveIndex(panes);
    const rs = panes.map(outerRect);
    // While OnePacs swaps a series into a pane, that pane drops out for a moment.
    // Keep the map as it is unless the change lasts (a real layout change).
    const shapeKey = rs.map((r) => [r.left, r.top, r.width, r.height].map(Math.round).join(',')).join(';');
    if (!force && map.children.length && map.dataset.shape && shapeKey !== map.dataset.shape) {
      const now = Date.now();
      if (swMapHold.key !== shapeKey) { swMapHold = { key: shapeKey, since: now }; }
      if (now - swMapHold.since < 700) { clearTimeout(swMapHold.t); swMapHold.t = setTimeout(() => swMapRender(), 750); return; }
    }
    swMapHold = { key: '', since: 0 };
    map.dataset.shape = shapeKey;
    if (!rs.length) { map.replaceChildren(); map.style.width = '176px'; return; }
    const L = Math.min(...rs.map((r) => r.left)), T = Math.min(...rs.map((r) => r.top));
    const W = Math.max(...rs.map((r) => r.right)) - L || 1, H = Math.max(...rs.map((r) => r.bottom)) - T || 1;
    // v4.0.0 (the radiologist): all four layout buttons sit in ONE column on the map's left, so they no longer
    // take a row above or below the map. When the window is too narrow for the labelled column
    // (body.mapnarrow) the buttons keep their place but show only the icon and key, and the map shrinks.
    // The map stays centered in the window while there is room on both sides; otherwise it sits right of the buttons.
    const mh = cfg.swMapH || DEFAULTS.swMapH, room = Math.max(120, swWin.innerWidth - 36), want = Math.max(120, mh * W / H);
    const narrow = room - 148 < Math.min(want, 200);
    try { doc.body.classList.toggle('mapnarrow', narrow); } catch (e) {}
    const mw = Math.round(Math.max(60, Math.min(room - (narrow ? 90 : 148), want)));
    map.style.width = mw + 'px'; map.style.height = mh + 'px';
    const key = rs.map((r) => [r.left, r.top, r.width, r.height].map(Math.round).join(',')).join(';') + '|' + mw + 'x' + mh;
    if (force || map.dataset.key !== key || map.children.length !== rs.length) {
      map.dataset.key = key;
      const g = 3;
      map.replaceChildren(...rs.map((r, i) => {
        const d = el(doc, 'div', 'cell', '<canvas></canvas><div class="edge"></div><div class="num"></div><div class="lbl"></div>');
        d.dataset.i = i;
        d.style.cssText = `left:${(r.left - L) / W * mw + g / 2}px;top:${(r.top - T) / H * mh + g / 2}px;width:${r.width / W * mw - g}px;height:${r.height / H * mh - g}px;`;
        d.addEventListener('click', () => { if (d._dragged) { d._dragged = false; return; } swSelectPane(+d.dataset.i); });
        d.addEventListener('pointerdown', (e) => swCellDown(e, d));
        return d;
      }));
    }
    map.classList.toggle('showsel', cfg.swShowSelected === true);
    const curOf = swCurrentTest();
    [...map.children].forEach((d, i) => {
      d.classList.toggle('sel', i === act);
      const empty = !!panes[i] && !imageIdOf(panes[i]) && swEmptyMemo.v.includes(panes[i]);
      d.classList.toggle('empty', empty);
      d.classList.toggle('cur', !empty && !!(panes[i] && curOf(panes[i], i)));
      d.querySelector('.num').textContent = i + 1;
      const info = empty ? null : imageInfo(panes[i]);
      const lbl = empty ? 'Empty' : info ? [info.modality, info.desc && info.desc.toUpperCase()].filter(Boolean).join(' · ') : '';
      if (empty) { d.querySelector('.lbl').textContent = lbl; d._sk = ''; d._src = null; d._snap = false; return; }
      d.querySelector('.lbl').textContent = lbl;
      // A still picture of the series, not the live pane: the side panel's own
      // thumbnail of that series, or else one snapshot taken when the series changes.
      const sk = seriesKeyOf(panes[i]);
      if (sk && d._sk !== sk) { d._sk = sk; d._src = null; d._snap = false; }
      if (!d._src) d._src = thumbForSeries(sk);
      if (doc.visibilityState === 'hidden') return;
      const cv = d.querySelector('canvas');
      if (d._src) drawInto(cv, d._src, true);
      else if (!d._snap && imageIdOf(panes[i])) { drawInto(cv, panes[i].querySelector('canvas'), true); d._snap = true; }
    });
    swHint();
    try { swMarkInPane(); } catch (e) {}
  }
  function swSelectPane(i) {
    try { const S = pkg('Session'); if (S) S.set('activeViewport', i); } catch (e) {}
    swMapRender(); swHint();
  }
  function swHint() {
    const doc = swDoc(); const h = doc && doc.getElementById('hs');
    if (!h) return;
    const panes = swPanes();
    const txt = panes.length ? 'Drag a series onto a pane (here or straight into the viewer)' + (cfg.swPaneDrag === 'off' ? '' : ', or a pane onto another pane') + ', or click to load into <b>pane ' + (swActiveIndex(panes) + 1) + '</b>' : 'Waiting for the viewer…';
    if (h.innerHTML !== txt) h.innerHTML = txt;
  }
  function swToast(msg) {
    const doc = swDoc(); const t = doc && doc.getElementById('toast');
    if (!t) return;
    t.textContent = msg; t.classList.add('on');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 1600);
  }



  // Previous / Next Series (Page Up / Page Down) for priors.
  //   OnePacs's own Page Up/Down steps through the current study's series. When
  //   the selected pane shows a PRIOR, the script steps through that prior's
  //   series instead (in the order the series window shows them). For the current
  //   study the key is left to OnePacs. Only in the viewer: the reporting window
  //   never runs this script, so its Page Up/Down (bracketed fields) are untouched.
  // What a pane shows and what a thumbnail is, as ids. OHIF's own records first
  // (layoutManager.viewportData, the thumbnail's display set, OHIF's metadata
  // provider), then cornerstone metadata. OnePacs may not answer cornerstone's
  // generalSeriesModule, so no single source is relied on.
  function ohifMeta(imageId) {
    try {
      const O = pkg('OHIF'); const mp = O && O.viewer && O.viewer.metadataProvider;
      const m = mp && typeof mp.getMetadata === 'function' ? mp.getMetadata(imageId) : null;
      if (!m) return null;
      const g = (o, ...k) => { for (const x of k) if (o && o[x]) return String(o[x]); return ''; };
      return { series: g(m.series, 'seriesInstanceUid', 'seriesInstanceUID') || g(m, 'seriesInstanceUid', 'seriesInstanceUID'),
        study: g(m.study, 'studyInstanceUid', 'studyInstanceUID') || g(m, 'studyInstanceUid', 'studyInstanceUID'),
        iop: (m.instance && (m.instance.imageOrientationPatient || m.instance.ImageOrientationPatient)) || null };
    } catch (e) { return null; }
  }
  function paneIds(pane, idx) {
    const ids = { series: [], study: '' };
    const add = (v) => { if (v && !ids.series.includes(String(v))) ids.series.push(String(v)); };
    if (idx == null) idx = swPanes().indexOf(pane);
    try {
      const O = pkg('OHIF'); const lm = O && O.viewerbase && O.viewerbase.layoutManager;
      const vd = lm && lm.viewportData && idx >= 0 ? lm.viewportData[idx] : null;
      if (vd) { add(vd.displaySetInstanceUid); add(vd.seriesInstanceUid); ids.study = vd.studyInstanceUid || ''; }
    } catch (e) {}
    let imageId = '';
    try { imageId = cs().getEnabledElement(pane).image.imageId; } catch (e) {}
    const om = imageId ? ohifMeta(imageId) : null;
    if (om) { add(om.series); ids.study = ids.study || om.study; }
    add(seriesKeyOf(pane));
    add(sopIdOf(imageId));
    if (!ids.study && imageId) {
      try { const st = cs().metaData.get('generalStudyModule', imageId); if (st && st.studyInstanceUID) ids.study = st.studyInstanceUID; } catch (e) {}
      try { const ds = cs().getEnabledElement(pane).image.data; if (!ids.study && ds && ds.string) ids.study = ds.string('x0020000d') || ''; } catch (e) {}
    }
    return ids;
  }
  // v4.6.0: the picture's own instance (SOP) as an id, "img:<uid>". Ultrasound cine clips are
  //   one multi-frame instance each, and OnePacs (OHIF v1) makes each its own thumbnail, but they all
  //   share ONE series UID, so the series UID can't tell them apart; the instance can.
  const swNotImg = (v) => !/^img:/.test(v);   // the picture's id changes with every slice
  function sopIdOf(imageId) {
    if (!imageId) return '';
    try {
      const O = pkg('OHIF'); const mp = O && O.viewer && O.viewer.metadataProvider;
      const m = mp && typeof mp.getMetadata === 'function' ? mp.getMetadata(imageId) : null;
      const v = m && ((m.instance && (m.instance.sopInstanceUid || m.instance.sopInstanceUID)) || m.sopInstanceUid || m.sopInstanceUID);
      if (v) return 'img:' + v;
    } catch (e) {}
    try { const c = cs().metaData.get('sopCommonModule', imageId); if (c && c.sopInstanceUID) return 'img:' + c.sopInstanceUID; } catch (e) {}
    const base = String(imageId).replace(/[?&]frame=\d+/, '').replace(/\/frames\/\d+$/, '');
    return base ? 'img:' + base : '';
  }
  function entryRaw(x) {
    if (x._raw) return x._raw;
    const out = [];
    const add = (v) => { if (v && !out.includes(String(v))) out.push(String(v)); };
    const B = pkg('Blaze');
    if (B && B.getData) for (const n of [x.entry, ...x.entry.querySelectorAll('*')]) {
      let d = null; try { d = B.getData(n); } catch (e) {}
      const set = d && ((d.thumbnail && d.thumbnail.stack) || d.stack || d.displaySet);
      if (set) { add(set.displaySetInstanceUid); add(set.seriesInstanceUid); break; }
    }
    for (const el of enabledEls()) if (x.entry.contains(el)) {
      add(seriesKeyOf(el));
      try { const id = cs().getEnabledElement(el).image.imageId; const om = ohifMeta(id); if (om) add(om.series); add(sopIdOf(id)); } catch (e) {}
      break;
    }
    if (out.length) x._raw = out;
    return out;
  }
  // v4.6.0: an id that several thumbnails of one study share (the series UID of ultrasound clips,
  //   a shared description) says nothing about which one a pane shows, so it is left out
  //   whenever the thumbnail has an id of its own. Before, every clip matched the first one and
  //   Page Up/Down kept loading clip 2 (the radiologist: "thinks every series is the same").
  function entryIds(x) {
    if (x._ids) return x._ids;
    const raw = entryRaw(x);
    if (!raw.length) return raw;
    const sib = x._sib;
    if (!sib || sib.length < 2) { x._ids = raw; return raw; }
    let cnt = sib._cnt;
    if (!cnt) {
      cnt = new Map(); let all = true;
      for (const y of sib) { const r = y === x ? raw : entryRaw(y); if (!r.length) all = false; for (const v of r) cnt.set(v, (cnt.get(v) || 0) + 1); }
      if (all) sib._cnt = cnt;
    }
    const keep = raw.filter((v) => cnt.get(v) === 1);
    const out = keep.length ? keep : raw;
    if (sib._cnt) x._ids = out;
    return out;
  }
  // Same for lists whose ids are known up front (OHIF display sets).
  function dedupeIds(list, key) {
    key = key || '_ids';
    const cnt = new Map();
    for (const x of list) for (const v of new Set(x[key] || [])) cnt.set(v, (cnt.get(v) || 0) + 1);
    for (const x of list) { const keep = (x[key] || []).filter((v) => cnt.get(v) === 1); if (keep.length) x[key] = keep; }
    return list;
  }
  let stepWhy = '';
  function seriesStepPlan(dir, atIdx) {
    const panes = swPanes();
    const idx = atIdx != null && panes[atIdx] ? atIdx : swActiveIndex(panes);
    const pane = panes[idx];
    if (!pane) { stepWhy = 'no selected pane'; return null; }
    const ids = paneIds(pane, idx);
    if (!ids.series.length) { stepWhy = 'cannot tell which series pane ' + (idx + 1) + ' shows'; return null; }
    const studies = swStudies();
    if (!studies) { stepWhy = 'study list not found'; return null; }
    for (const s of studies) {
      const list = swStepList(s);
      const i = list.findIndex((x) => entryIds(x).some((v) => ids.series.includes(v)));
      if (i < 0) continue;
      if (s.current) {
        if (cfg.currentSeriesKeys === false) { stepWhy = 'current study (OnePacs handles it)'; return null; }
        stepWhy = 'current study, series window order: series ' + (i + 1) + '/' + list.length;
        return { s, list, i, j: i + dir, idx, current: true };
      }
      stepWhy = 'prior ' + s.dateText + ': series ' + (i + 1) + '/' + list.length;
      return { s, list, i, j: i + dir, idx };
    }
    // Not in the side panel (e.g. a prior OnePacs hung itself without expanding it):
    // use OHIF's own list of that study's series.
    const cur = studies.find((s) => s.current);
    const curIds = cur ? new Set(cur.series.flatMap((x) => entryIds(x))) : new Set();
    const o = ohifSeriesOf(ids);
    if (o && !o.list.some((x) => x.ids.some((v) => curIds.has(v)))) {
      stepWhy = 'prior (from OnePacs) ' + (o.date || '') + ': series ' + (o.i + 1) + '/' + o.list.length;
      return { list: o.list, i: o.i, j: o.i + dir, idx, ohif: true };
    }
    stepWhy = 'series in pane ' + (idx + 1) + ' not found among ' + studies.reduce((n, s) => n + s.series.length, 0) + ' thumbnails' + (o ? ' (OnePacs lists it under the current study)' : ', and OnePacs\u2019s study records were not readable');
    return null;
  }
  // OHIF v1 keeps every loaded study (current and priors) with its display sets.
  function ohifStudies() {
    try {
      const O = pkg('OHIF'); const v = O && O.viewer;
      if (!v) return [];
      for (const c of [v.Studies, v.StudyMetadataList, v.ViewerStudies]) {
        if (!c) continue;
        let all = null;
        if (typeof c.all === 'function') all = c.all();
        else if (typeof c.find === 'function') { const r = c.find(); all = r && typeof r.fetch === 'function' ? r.fetch() : r; }
        if (Array.isArray(all) && all.length) return all;
      }
    } catch (e) {}
    return [];
  }
  function ohifSeriesOf(ids) {
    for (const st of ohifStudies()) {
      let sets = null;
      try { sets = typeof st.getDisplaySets === 'function' ? st.getDisplaySets() : st.displaySets; } catch (e) {}
      if (!Array.isArray(sets) || !sets.length) continue;
      const list = sets.map((ds) => {
        const g = (k) => { try { return typeof ds.getAttribute === 'function' ? ds.getAttribute(k) : ds[k]; } catch (e) { return ds[k]; } };
        return { ds, desc: String(g('seriesDescription') || g('SeriesDescription') || ('Series ' + (g('seriesNumber') || ''))).trim(),
          ids: [g('displaySetInstanceUid'), g('displaySetInstanceUID'), g('seriesInstanceUid'), g('seriesInstanceUID'), ds.uid].filter(Boolean).map(String) };
      });
      dedupeIds(list, 'ids');
      const i = list.findIndex((x) => x.ids.some((v) => ids.series.includes(v)));
      if (i < 0) continue;
      const date = (() => { try { return st.studyDate || (typeof st.getAttribute === 'function' && st.getAttribute('studyDate')) || ''; } catch (e) { return ''; } })();
      return { list, i, date };
    }
    return null;
  }
  // Console check for the viewer window:  __panRevertSeriesDiag()
  try {
    // Align views check: each series' group and what decided it (tag or name). No patient text.
    try { (typeof PAGE !== 'undefined' ? PAGE : window).__panRevertAlignDiag = () => {
      const rows = [];
      for (const st of swStudies()) for (const x of swOrdered(st)) {
        const i = swGroupInfo(x, st.mod); const t = swSeriesTags(x);
        rows.push({ study: st.current ? 'current' : (st.dateText || ''), series: (x.desc || '').slice(0, 40), group: SW_GROUP_NAMES[i.g] || i.g, by: i.by,
          mod: t.mod, plane: swPlaneOf(t.iop) || (t.iop ? '?' : 'no IOP'), type: t.type.slice(0, 30), source: t.src || 'none' });
      }
      console.log('[Pan-revert] Align views is ' + (cfg.swAlign !== false ? 'ON' : 'OFF') + ', order: ' + swGroups().join(' > '));
      console.table(rows); return rows;
    }; } catch (e) {}
    PAGE.__panRevertSeriesDiag = () => {
      const panes = swPanes(); const idx = swActiveIndex(panes);
      const plan = seriesStepPlan(1);
      const st = swStudies() || [];
      return JSON.stringify({ selectedPane: idx + 1, panes: panes.map((p, i) => paneIds(p, i)), plan: stepWhy, hasPlan: !!plan,
        nativeStep: { hooked: NSG.hooked, skipped: NSG.skipped, ran: NSG.ran, keyupEaten: NSG.keyupEaten, putBack: NSG.putBack, last: NSG.last },
        studies: st.map((s) => ({ date: s.dateText, current: !!s.current, series: s.series.map((x) => x.desc + ' = ' + entryIds(x).join(',')) })),
        ohifStudies: ohifStudies().map((o) => { let n = -1; try { const d = typeof o.getDisplaySets === 'function' ? o.getDisplaySets() : o.displaySets; n = d ? d.length : -1; } catch (e) {} return (o.studyDate || '') + ' ' + (o.studyDescription || '') + ' sets:' + n; }) }, null, 1);
    };
    // Step the selected pane without the keyboard:  await __panRevertSeriesStep(1)
    PAGE.__panRevertSeriesStep = async (dir) => { const p = seriesStepPlan(dir === -1 ? -1 : 1); if (!p) return 'no plan: ' + stepWhy; return stepWhy + ' -> ' + await seriesStepRun(p); };
  } catch (e) {}
  async function seriesStepRun(p) {
    if (p.j < 0 || p.j >= p.list.length) { const m = (p.j < 0 ? 'First' : 'Last') + ' series of this ' + (p.current ? 'study' : 'prior'); swToast(m); toast(m, 900); return 'at the end of the list'; }
    if (swBusy) return 'busy';
    const x = p.list[p.j];
    swBusy = true;
    let how = null;
    try {
      if (p.ohif) {
        const O = pkg('OHIF'); const lm = O && O.viewerbase && O.viewerbase.layoutManager;
        if (lm && typeof lm.rerenderViewportWithNewDisplaySet === 'function') { lgSwap(lm, p.idx, x.ds, 'series step', 'user'); how = 'OHIF'; }
      } else how = await swLoad(x.entry, p.idx);
    } finally { swBusy = false; }
    console.log('[Pan-revert] series step: ' + x.desc + ' -> pane ' + (p.idx + 1) + ' via ' + (how || 'NOTHING (load failed)'));
    if (how) nsgWatch(p, x);
    toast((how ? '' : 'Could not load: ') + x.desc + '  (' + (p.j + 1) + '/' + p.list.length + ')', 900);
    swMapRender();
    return how ? 'loaded ' + x.desc + ' via ' + how : 'load failed for ' + x.desc;
  }
  function sendSeriesKeyToViewer(dir) {
    const panes = swPanes(); const pane = panes[swActiveIndex(panes)];
    const key = dir > 0 ? 'PageDown' : 'PageUp', kc = dir > 0 ? 34 : 33;
    const init = { key, code: key, keyCode: kc, which: kc, bubbles: true, cancelable: true, composed: true };
    const target = (pane && (pane.querySelector('canvas') || pane)) || document.body;
    target.dispatchEvent(new KeyboardEvent('keydown', init));
    target.dispatchEvent(new KeyboardEvent('keyup', init));
  }
  // From the series window: priors handled here, the current study via OnePacs's own key.
  function swStep(dir, atIdx) {
    const p = seriesStepPlan(dir, atIdx);
    if (p && p.current) {
      const before = paneIds(swPanes()[p.idx], p.idx).series.filter(swNotImg).join();
      seriesStepRun(p).then((r) => { if (/^loaded/.test(r || '')) priorsFollow(p.idx, before, dir); });
      return;
    }
    if (p) { seriesStepRun(p); return; }
    const panes = swPanes(); const ci = atIdx != null && panes[atIdx] ? atIdx : swActiveIndex(panes);
    const before = panes[ci] ? paneIds(panes[ci], ci).series.filter(swNotImg).join() : '';
    sendSeriesKeyToViewer(dir);
    if (panes[ci] && /^current study/.test(stepWhy) && cfg.priorSeriesKeys !== false) priorsFollow(ci, before, dir);
  }
  // Priors follow the current study (Page Up/Down on a CURRENT-study pane).
  //   OnePacs steps the current pane itself. Once it shows the new series, every
  //   pane holding a prior loads that prior's best match: same view (AP/LAT…) and
  //   the most shared words in the series name (AXIAL, SAG, LUNG, BONE…). With no
  //   match it moves one series the same way. Only while Link is on (default), as
  //   with W/L sync; ⚙ can set it to always or off.
  function priorMatch(list, desc, curIdx, dir) {
    const w = swWords(desc), v = viewOf(desc);
    let best = -1, bestScore = 0;
    list.forEach((x, k) => {
      const xw = swWords(x.desc);
      let sc = 0;
      for (const t of w) if (xw.has(t) && !/^\d+(\.\d+)?$/.test(t)) sc += 2;
      for (const t of w) if (xw.has(t) && /^\d+(\.\d+)?$/.test(t)) sc += 0.5;   // slice thickness etc.
      if (v && viewOf(x.desc) === v) sc += 3;
      if (sc > bestScore || (sc === bestScore && sc > 0 && k === curIdx)) { best = k; bestScore = sc; }
    });
    if (best >= 0 && bestScore >= 2) return { k: best, why: 'match' };
    const k = curIdx + dir;
    return k >= 0 && k < list.length ? { k, why: 'next' } : null;
  }
  let followRun = 0;
  async function priorsFollow(curIdx, before, dir) {
    try { await priorsFollowInner(curIdx, before, dir); } catch (e) { console.log('[Pan-revert] priors follow: error ' + (e && e.stack || e)); }
  }
  async function priorsFollowInner(curIdx, before, dir) {
    const mode = cfg.priorsFollow || 'link';
    if (mode === 'off') { console.log('[Pan-revert] priors follow: off in \u2699'); return; }
    let link = null;
    try { link = linkIsOn(); } catch (e) { console.log('[Pan-revert] priors follow: Link check failed: ' + e.message); }
    console.log('[Pan-revert] priors follow: Link ' + (link === true ? 'on' : link === false ? 'off' : 'not found') + ' (' + linkSource + '), mode ' + mode);
    if (mode === 'link' && link !== true) { console.log('[Pan-revert] priors follow: Link is off (or not found), priors left alone'); return; }
    const run = ++followRun;
    const panes0 = swPanes();
    const moved = await waitFor(() => { const ids = paneIds(swPanes()[curIdx] || panes0[curIdx], curIdx).series.filter(swNotImg); return ids.length && ids.join() !== before; }, 4000, 40);
    if (run !== followRun || !moved) { if (!moved) console.log('[Pan-revert] priors follow: current pane did not change'); return; }
    const studies = swStudies();
    if (!studies) { console.log('[Pan-revert] priors follow: study list not found'); return; }
    const findSeries = (ids) => { for (const s of studies) { const list = swStepList(s); const i = list.findIndex((x) => entryIds(x).some((v) => ids.includes(v))); if (i >= 0) return { s, list, i }; } return null; };
    const panes = swPanes();
    const cur = findSeries(paneIds(panes[curIdx], curIdx).series);
    if (!cur || !cur.s.current) { console.log('[Pan-revert] priors follow: pane ' + (curIdx + 1) + ' is not on the current study now (' + (cur ? 'found in a prior' : 'not found') + ')'); return; }
    const desc = cur.list[cur.i].desc;
    for (let i = 0; i < panes.length; i++) {
      if (i === curIdx) continue;
      const pid = paneIds(panes[i], i);
      let f = findSeries(pid.series);
      if (!f) {                                              // a prior not expanded in the side panel
        const o = ohifSeriesOf(pid);
        const curIds = new Set(cur.list.flatMap((x) => entryIds(x)));
        if (o && !o.list.some((x) => x.ids.some((v) => curIds.has(v)))) f = { s: { current: false }, list: o.list, i: o.i, ohif: true };
      }
      if (!f || f.s.current) continue;                       // only panes showing a prior
      const m = priorMatch(f.list, desc, f.i, dir);
      if (!m || m.k === f.i) { console.log('[Pan-revert] priors follow: pane ' + (i + 1) + ' stays on ' + f.list[f.i].desc); continue; }
      if (!lgAllow('swap', 'priors follow', 'auto')) { console.log('[Pan-revert] priors follow: held back by the image-load guard'); return; }   // v4.14.0
      const x = f.list[m.k];
      swBusy = true;
      let how = null;
      try {
        if (f.ohif) { const O = pkg('OHIF'); O.viewerbase.layoutManager.rerenderViewportWithNewDisplaySet(i, x.ds); how = 'OHIF'; }
        else { swLoadCounted = true; try { how = await swLoad(x.entry, i); } finally { swLoadCounted = false; } }
      } catch (e) { log('priors follow load failed: ' + e.message); } finally { swBusy = false; }
      console.log('[Pan-revert] priors follow: pane ' + (i + 1) + ' -> ' + x.desc + ' (' + m.why + ' for ' + desc + ') via ' + (how || 'NOTHING'));
      if (run !== followRun) return;
    }
    swMapRender();
  }
  // In the viewer itself.
  function activateSeriesKeys() {
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'PageUp' && e.key !== 'PageDown') return;
      try { nsgHook(); } catch (er) {}
      if (!e.isTrusted || !cfg.enabled || cfg.priorSeriesKeys === false || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || isTyping(e.target)) return;
      const dir = e.key === 'PageDown' ? 1 : -1;
      const p = seriesStepPlan(dir);
      if (!p && /^current study/.test(stepWhy)) {
        const panes = swPanes(); const ci = swActiveIndex(panes);
        if (panes[ci]) priorsFollow(ci, paneIds(panes[ci], ci).series.filter(swNotImg).join(), dir);
      }
      console.log('[Pan-revert] Page ' + (e.key === 'PageDown' ? 'Down' : 'Up') + ' in viewer: ' + (p ? stepWhy : stepWhy + ' -> left to OnePacs'));
      if (!p) { if (cfg.debug) dbg('Page Up/Down: ' + stepWhy); return; }   // not a prior (or unknown): OnePacs handles it
      e.preventDefault(); e.stopImmediatePropagation();
      nsgClaim();   // v4.5.0: OnePacs's own Next/Previous Series must not run too
      if (e.repeat && swBusy) return;
      if (p.current) {
        // The script steps the current pane in the series window order; priors follow it as before.
        const before = paneIds(swPanes()[p.idx], p.idx).series.filter(swNotImg).join();
        seriesStepRun(p).then((r) => { if (/^loaded/.test(r || '')) priorsFollow(p.idx, before, dir); });
      } else seriesStepRun(p);
    }, true);
    // v4.5.0: the key's keyup/keypress belong to the step too (OnePacs may listen to those).
    for (const t of ['keyup', 'keypress']) window.addEventListener(t, (e) => {
      if ((e.key === 'PageUp' || e.key === 'PageDown') && performance.now() - NSG.claimAt < 1500) { e.preventDefault(); e.stopImmediatePropagation(); NSG.keyupEaten++; }
    }, true);
    // Anything the radiologist does next (a click, a drag, another key) ends the watch below.
    const userAct = (e) => { if (!e.isTrusted) return; if (e.type === 'keydown' && (e.key === 'PageUp' || e.key === 'PageDown')) return; nsgSeq++; };
    for (const t of ['pointerdown', 'dblclick', 'drop', 'keydown']) window.addEventListener(t, userAct, true);
    // Hooked a few times while the viewer starts, and again at every Page Up/Down (cheap; no timer job).
    nsgHook(); for (const ms of [1000, 3000, 6000, 12000, 30000]) setTimeout(() => { try { nsgHook(); } catch (e) {} }, ms);
  }
  // ---------------------------------------------------------------------------
  // v4.5.0 (the radiologist's screen capture, Dec 19, Align views on, CT A/P): Page Down on the
  //   current study went AX > page > COR > SAG > scout while the series window shows SAG before COR,
  //   and a pane could show the sagittal pictures under the coronal's name. Both the script (series
  //   window order) and OnePacs (its own order) stepped the same pane, and whichever finished last
  //   won. Now, when the script steps a pane itself:
  //   1) OnePacs's own Next/Previous Series command is skipped (its command, found by the Page Up/
  //      Page Down keys in the user's OnePacs shortcut list, is wrapped: it runs as before unless the
  //      script has just taken that key). It waits one turn first, in case OnePacs hears the key
  //      before the script does.
  //   2) The key's keyup and keypress are kept from OnePacs too.
  //   3) For 1.5 s the pane is watched: if something other than the radiologist moves it off the
  //      series the script loaded, that series is put back (once).
  //   Console: __panRevertSeriesDiag() shows the counts in "nativeStep".
  // ---------------------------------------------------------------------------
  const NSG = { claimAt: -1e9, hooked: [], skipped: 0, ran: 0, keyupEaten: 0, putBack: 0, last: '', watchIdx: -1 };
  let nsgSeq = 0;
  function nsgClaim() { NSG.claimAt = performance.now(); }
  const nsgClaimed = () => performance.now() - NSG.claimAt < 700;
  const NSG_IDS = ['nextDisplaySet', 'previousDisplaySet', 'nextSeries', 'previousSeries', 'nextViewportDisplaySet', 'previousViewportDisplaySet'];
  function nsgHook() {
    if (!cfg.enabled) return;
    let cc = null;
    try { const O = PAGE.OHIF; cc = O && O.commands && O.commands.contexts; } catch (e) {}
    if (!cc || typeof cc !== 'object') return;
    const ids = new Set(NSG_IDS);
    try {
      const L = opLive();
      if (L) for (const [id, v] of Object.entries(L.defs)) for (const k of Array.isArray(v) ? v : [v]) {
        const h = opParseKey(k);
        if (h && /^page ?(up|down)$|^pg ?(up|dn|down)$/i.test(String(h.key))) ids.add(id);
      }
    } catch (e) {}
    for (const [cn, ctx] of Object.entries(cc)) {
      if (!ctx || typeof ctx !== 'object') continue;
      for (const id of ids) {
        const d = ctx[id];
        if (!d || typeof d !== 'object' || typeof d.action !== 'function' || d.action.__prvStep) continue;
        const orig = d.action;
        const w = function (...a) {
          const self = this;
          if (!cfg.enabled) return orig.apply(self, a);
          if (nsgClaimed()) { NSG.skipped++; NSG.last = id + ' skipped'; console.log('[Pan-revert] OnePacs ' + id + ' skipped: the script stepped the pane'); return undefined; }
          // OnePacs may hear the key before the script: look again once the key has gone round.
          setTimeout(() => {
            if (nsgClaimed()) { NSG.skipped++; NSG.last = id + ' skipped (late)'; console.log('[Pan-revert] OnePacs ' + id + ' skipped: the script stepped the pane'); return; }
            NSG.ran++; NSG.last = id + ' ran';
            try { orig.apply(self, a); } catch (e) { console.log('[Pan-revert] OnePacs ' + id + ' failed: ' + e.message); }
          }, 0);
          return undefined;
        };
        w.__prvStep = true; w.__orig = orig;
        try { d.action = w; if (d.action === w && !NSG.hooked.includes(cn + '.' + id)) NSG.hooked.push(cn + '.' + id); } catch (e) {}
      }
    }
  }
  const nsgVd = (idx) => {
    let out = [];
    try { const vd = PAGE.OHIF.viewerbase.layoutManager.viewportData[idx]; out = vd ? [vd.displaySetInstanceUid, vd.seriesInstanceUid].filter(Boolean).map(String) : []; } catch (e) { return []; }
    if (out.length) try { const im = imageIdOf(swPanes()[idx]); const sop = sopIdOf(im); if (sop) out.push(sop); } catch (e) {}   // v4.6.0: tells US clips apart
    return out;
  };
  async function nsgWatch(p, x) {
    if (!p || !x || cfg.enabled === false) return;
    const seq = ++nsgSeq;
    NSG.watchIdx = p.idx;
    const want = p.ohif ? (x.ids || []) : entryIds(x);
    if (!want.length || !nsgVd(p.idx).length) return;
    const t0 = performance.now();
    let put = false;
    while (performance.now() - t0 < 1500) {
      await sleep(50);
      if (seq !== nsgSeq) return;                 // another step, or the radiologist did something
      const v = nsgVd(p.idx);
      if (!v.length || v.some((id) => want.includes(id))) continue;
      if (put || swBusy) return;
      put = true; NSG.putBack++;
      console.log('[Pan-revert] pane ' + (p.idx + 1) + ' was moved off ' + x.desc + ' right after the step (OnePacs stepped too): putting it back');
      swBusy = true;
      try {
        if (p.ohif) lgSwap(PAGE.OHIF.viewerbase.layoutManager, p.idx, x.ds, 'put back', 'auto');
        else await swLoad(x.entry, p.idx, true);
      } catch (e) { console.log('[Pan-revert] put back failed: ' + e.message); } finally { swBusy = false; }
      if (seq !== nsgSeq) return;
      swMapRender();
    }
  }

  // Mouse wheel steps series (v3.69.0), like Page Up/Down:
  //   cfg.wheelSeries (on): on a pane whose series has ONE image (plain films,
  //   single-frame series) the wheel has no slices to scroll, so it steps series.
  //   cfg.wheelSeriesMod (Shift): Shift + wheel steps series on ANY pane, stacks too.
  //   Wheel down = next series (Page Down). It acts on the pane under the mouse,
  //   priors step in series window order and priors follow the current study, exactly
  //   like the keys. One step per wheel notch, with a short pause between steps.
  const stackSize = (pane) => { try { const sd = PAGE.cornerstoneTools.getToolState(pane, 'stack').data[0]; return sd && sd.imageIds ? sd.imageIds.length : null; } catch (e) { return null; } };
  let wheelAcc = 0, wheelAccAt = 0, wheelLast = -1e9;
  function wheelSeries(e) {
    if (!e.isTrusted || !cfg.enabled || e.ctrlKey || e.metaKey || e.buttons) return;   // Ctrl = browser zoom; buttons = a mouse chord
    if (cfg.priorSeriesKeys === false && cfg.currentSeriesKeys === false) return;
    const mod = cfg.wheelSeriesMod || 'shift';
    const modDown = mod === 'shift' ? e.shiftKey : mod === 'alt' ? e.altKey : false;
    if (!modDown && cfg.wheelSeries === false) return;
    if (isTyping(e.target)) return;
    const pane = paneOf(e.target) || navPaneOf(e.target);   // v4.23.0: also with the pointer on a series arrow
    if (!pane) return;
    if (!modDown) {
      if (e.shiftKey || e.altKey) return;
      const n = stackSize(pane);
      if (n == null || n > 1) return;          // a stack (or unknown): the wheel scrolls slices as usual
    }
    const d = e.deltaY || (e.shiftKey ? e.deltaX : 0);   // Chrome on Windows turns Shift+wheel into deltaX
    if (!d) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const now = performance.now();
    if (now - wheelAccAt > 300 || (wheelAcc && Math.sign(d) !== Math.sign(wheelAcc))) wheelAcc = 0;
    wheelAccAt = now;
    wheelAcc += e.deltaMode ? d * 40 : d;
    if (Math.abs(wheelAcc) < 40) return;      // trackpads send many tiny deltas: wait for a notch's worth
    const dir = wheelAcc > 0 ? 1 : -1;
    wheelAcc = 0;
    if (swBusy || now - wheelLast < 200) return;
    wheelLast = now;
    const panes = swPanes(); const idx = panes.indexOf(pane);
    console.log('[Pan-revert] wheel ' + (dir > 0 ? 'down' : 'up') + ' = Page ' + (dir > 0 ? 'Down' : 'Up') + ' on pane ' + (idx + 1) + (modDown ? ' (' + mod + ' held)' : ' (one-image series)'));
    swStep(dir, idx >= 0 ? idx : undefined);
  }
  function activateWheelSeries() {
    window.addEventListener('wheel', wheelSeries, { capture: true, passive: false });
  }

  // --- Thumbnail order ------------------------------------------------------
  // "Align views": every study's series are sorted by view (AP, LAT, OBL…) in the
  // order he prefers, so the same views line up across studies. Dragging a
  // thumbnail within its row teaches that order (with Align on) or just reorders
  // that study (with Align off).
  const SW_VIEWS = [
    [/\b(AP|A\/P)\b/i, 'AP'], [/\bPA\b/i, 'PA'], [/\b(LLAT|RLAT|LAT|LATERAL)\b/i, 'LAT'], [/\b(OBL|OBLIQUE|OBLQ)\b/i, 'OBL'],
    [/\bMORTISE\b/i, 'MORTISE'], [/\b(SUNRISE|MERCHANT)\b/i, 'SUNRISE'], [/\bFROG\b/i, 'FROG'], [/\b(SWIMMER|SWIMMERS)\b/i, 'SWIMMER'],
    [/\b(AXIAL|AX|TRANS(VERSE)?)\b/i, 'AX'], [/\b(CORONAL|COR)\b/i, 'COR'], [/\b(SAGITTAL|SAG)\b/i, 'SAG'],
    [/\b(SCOUT|LOCALIZER|TOPOGRAM)\b/i, 'SCOUT'],
  ];
  const SW_VIEW_DEFAULT = ['AP', 'PA', 'LAT', 'OBL', 'MORTISE', 'SUNRISE', 'FROG', 'SWIMMER', 'AX', 'COR', 'SAG', 'SCOUT'];
  const viewOf = (desc) => { for (const [re, v] of SW_VIEWS) if (re.test(desc || '')) return v; return ''; };
  // Align views groups. Default order (cfg.swGroupOrder 'aslc'): axial, sagittal,
  // lung windows, coronal, MIPs and everything else (X-ray views keep AP, PA, LAT, OBL… inside
  // it), scouts/topograms, and paperwork (dose sheets, scanned documents, SR,
  // reports) always last. Other orders are picked in the settings.
  // DICOM tags decide first (Modality, Image Type, Image Orientation); the series
  // name is the fallback when the tags can't be read.
  const SW_MIP_RE = /\b(MIP|MIPS|MINIP|MIN\s*IP|MAX\s*IP|VR|VRT|VOLUME\s*RENDER(ING)?|3D\s*(VR|RECON|RENDER(ING)?)|SSD|CPR|CURVED|ROTATING|SPIN)\b/i;
  const SW_DOC_RE = /\b(dose|patient\s*protocol|screen\s*(save|capture)|paperwork|requisition|req|scanned|documents?|docs?|worksheet|reports?|consent|history|forms?|exam\s*info|summary|tech\s*notes?|medrad|injector|stellant|certegra|empower\s*ct)\b/i;
  const SW_SCOUT_RE = /\b(scouts?|topo(grams?)?|locali[sz]ers?|locs?|surview|scanogram|tri[\s-]?pilot|3[\s-]?pl(ane)?\s*loc)\b/i;
  const SW_PROJ_MODS = /^(CR|DX|MG|XA|RF|US|IO|PX|ES|XC)$/;
  const swGroupMemo = new WeakMap();
  function swPlaneOf(o) {
    if (typeof o === 'string') o = o.split('\\').map(Number);
    if (!o || o.length !== 6 || ![...o].every((v) => v !== '' && !isNaN(Number(v)))) return '';
    const [a, b, c, d, e2, f2] = [...o].map(Number);
    const n = [Math.abs(b * f2 - c * e2), Math.abs(c * d - a * f2), Math.abs(a * e2 - b * d)];   // normal = row x col
    if (!(n[0] + n[1] + n[2])) return '';
    return n[2] >= n[0] && n[2] >= n[1] ? 'AX' : n[0] >= n[1] ? 'SAG' : 'COR';
  }
  // v3.78: number of images in a series (thumbnail corner). OHIF v1's display set has
  // numImageFrames (frames for a multi-frame object), else its images list; OnePacs's
  // own "frames" field is the last resort. Remembered per thumbnail entry.
  const swCountMemo = new WeakMap();
  function swDisplaySetOf(x) {
    if (x.entry && x.entry.__apDs) return x.entry.__apDs;   // v4.4.0: series from OHIF's own records
    const B = pkg('Blaze');
    if (B && B.getData && x.entry) for (const n of [x.entry, ...x.entry.querySelectorAll('*')]) {
      let d = null; try { d = B.getData(n); } catch (e) {}
      const set = d && ((d.thumbnail && d.thumbnail.stack) || d.stack || d.displaySet);
      if (set) return set;
    }
    const ids = entryIds(x);
    if (!ids.length) return null;
    try {
      const O = pkg('OHIF'); const S = O && O.viewer && O.viewer.Studies;
      const all = S ? (S.all ? S.all() : S.find().fetch()) : [];
      for (const st of all || []) for (const d of st.displaySets || []) if (ids.includes(String(d.displaySetInstanceUid)) || ids.includes(String(d.seriesInstanceUid))) return d;
    } catch (e) {}
    return null;
  }
  function swImageCount(x) {
    if (!x || !x.entry) return 0;
    const m = swCountMemo.get(x.entry);
    if (m && Date.now() - m.t < 5000) return m.n;
    let n = 0;
    try {
      const set = swDisplaySetOf(x);
      if (set) {
        n = Number(set.numImageFrames) || 0;
        if (!n && set.images) n = Number(set.images.length) || 0;
        if (!n && typeof set.getImageCount === 'function') n = Number(set.getImageCount()) || 0;
        if (n === 1 && set.images && set.images[0]) {   // one multi-frame object: count its frames
          const i0 = set.images[0]; let f = 0;
          try { f = Number((typeof i0.getRawValue === 'function' && i0.getRawValue('x00280008')) || (i0._data || i0.data || i0).numberOfFrames || (i0._data || i0.data || i0).NumberOfFrames) || 0; } catch (e) {}
          if (f > 1) n = f;
        }
      }
      if (!n) {
        const v = x.entry.querySelector('.item-frames .value, [class*="frames"] .value, [class*="image-count"], [class*="imageCount"]');
        if (v && /^\d+$/.test((v.textContent || '').trim())) n = Number(v.textContent.trim());
      }
    } catch (e) {}
    swCountMemo.set(x.entry, { t: Date.now(), n });
    return n;
  }
  function swSeriesTags(x) {
    const t = { mod: '', type: '', iop: null };
    let set = null;
    const B = pkg('Blaze');
    if (B && B.getData && x.entry) for (const n of [x.entry, ...x.entry.querySelectorAll('*')]) {
      let d = null; try { d = B.getData(n); } catch (e) {}
      set = d && ((d.thumbnail && d.thumbnail.stack) || d.stack || d.displaySet);
      if (set) break;
    }
    if (!set) {
      const ids = entryIds(x);
      try {
        const O = pkg('OHIF'); const S = O && O.viewer && O.viewer.Studies;
        const all = S ? (S.all ? S.all() : S.find().fetch()) : [];
        for (const st of all || []) {
          for (const d of st.displaySets || []) if (ids.includes(String(d.displaySetInstanceUid)) || ids.includes(String(d.seriesInstanceUid))) { set = d; break; }
          if (set) break;
        }
      } catch (e) {}
    }
    if (set) {
      t.src = 'displaySet' + (set.images ? '' : ' (no images)');
      t.mod = String(set.modality || '');
      let inst = null;
      // v4.22.1: the MIDDLE image, not the first. The first image of a CT reformat can be a reference
      // picture in another plane (a sagittal with the coronal cut lines), which made COR sort as SAG and SAG as COR.
      try { const im = set.images; inst = im && (im[Math.floor((im.length || 0) / 2)] || im[0] || (typeof im.getImage === 'function' && im.getImage(0))); } catch (e) {}
      // OHIF v1 keeps instance metadata under camelCase names (imageOrientationPatient…);
      // other builds use the tag or the DICOM keyword. Try all three.
      const NAMES = { x00080008: ['ImageType', 'imageType'], x00200037: ['ImageOrientationPatient', 'imageOrientationPatient'],
        x00281050: ['WindowCenter', 'windowCenter'], x00181210: ['ConvolutionKernel', 'convolutionKernel'], x00080060: ['Modality', 'modality'] };
      const raw = (tag) => {
        if (!inst) return '';
        for (const k of [tag, ...(NAMES[tag] || [])]) {
          let v = '';
          try { if (typeof inst.getRawValue === 'function') v = inst.getRawValue(k); } catch (e) {}
          if (!v) try { if (typeof inst.getTagValue === 'function') v = inst.getTagValue(k); } catch (e) {}
          if (!v) try { const d = inst._data || inst.data || inst; v = d[k]; } catch (e) {}
          if (v && typeof v === 'object' && !Array.isArray(v) && v.Value) v = v.Value;   // DICOM JSON
          if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) return v;
        }
        return '';
      };
      t.type = raw('x00080008');
      t.iop = raw('x00200037') || null;
      if (!t.iop || !t.type) {
        // OHIF v1: the instance knows its imageId; the metadata provider has the plane.
        try {
          const id = inst && (typeof inst.getImageId === 'function' ? inst.getImageId() : inst.imageId);
          const O = pkg('OHIF'); const mp = O && O.viewer && O.viewer.metadataProvider;
          const md = id && mp && typeof mp.getMetadata === 'function' ? mp.getMetadata(id) : null;
          const mi = md && (md.instance || md);
          if (mi) {
            if (!t.iop) t.iop = mi.imageOrientationPatient || mi.ImageOrientationPatient || null;
            if (!t.type) t.type = mi.imageType || mi.ImageType || '';
            if (!t.wc) t.wc = mi.windowCenter || mi.WindowCenter || '';
            if (t.iop || t.type) t.src = (t.src || '') + ' + OHIF metadata';
          }
        } catch (e) {}
      }
      t.wc = t.wc || raw('x00281050'); t.kernel = raw('x00181210');
      if (!t.mod) t.mod = String(raw('x00080060') || '');
    }
    if (!t.iop || !t.type || !t.mod) for (const el of enabledEls()) if (x.entry && x.entry.contains(el)) {
      try {
        const img = cs().getEnabledElement(el).image; const ds = img && img.data && img.data.string ? img.data : null;
        if (!t.iop) {
          let pl = null; try { pl = cs().metaData.get('imagePlaneModule', img.imageId); } catch (e) {}
          t.iop = (pl && (pl.imageOrientationPatient || (pl.rowCosines && pl.columnCosines && [...pl.rowCosines, ...pl.columnCosines]))) || (ds && ds.string('x00200037')) || null;
        }
        t.src = (t.src ? t.src + ' + ' : '') + 'cornerstone';
        if (!t.type && ds) t.type = ds.string('x00080008') || '';
        if (!t.wc && ds) t.wc = ds.string('x00281050') || '';
        if (!t.kernel && ds) t.kernel = ds.string('x00181210') || '';
        if (!t.mod && ds) t.mod = ds.string('x00080060') || '';
      } catch (e) {}
      break;
    }
    if (Array.isArray(t.type)) t.type = t.type.join('\\');
    t.type = String(t.type || '').toUpperCase();
    t.mod = t.mod.toUpperCase();
    return t;
  }
  // Which group a series belongs to, and what decided it ('tag' or 'name').
  // Lung windows (CT): a lung window (center at or below -300 HU) or a sharp lung
  // kernel in the tags, else lung words or kernel names in the series name.
  const SW_LUNG_RE = /\b(lungs?|parenchyma|hrct|lung\s*window|B[678]\d[fs]?|Br[56]\d|Bl\d\d|Hr[56]\d|I7\d[fs]?|YB|YC|FC5\d|FC8\d)\b/i;
  function swLungTag(t) {
    const wc = parseFloat(String(Array.isArray(t.wc) ? t.wc[0] : (t.wc || '')).split('\\')[0]);
    if (!isNaN(wc) && wc <= -300) return true;
    const k = String(Array.isArray(t.kernel) ? t.kernel.join(' ') : (t.kernel || ''));
    return !!k && /\b(lung|B[678]\d[fs]?|Br[56]\d|Bl\d\d|Hr[56]\d|I7\d[fs]?|YB|YC|FC5\d|FC8\d)\b/i.test(k);
  }
  // Plane words in a series name, in any of the ways sites write them
  // ("AX", "AXIAL", "AXL", "TRA", "2.5X1.25 SAGITTAL", "SAG_REFORMAT", "CORS"…).
  const SW_PLANE_NAMES = [
    [/(^|[^A-Z])(AX|AXI|AXL|AXIAL|AXIALS|TRA|TRANS|TRANSVERSE|TRANSAXIAL)([^A-Z]|$)/i, 'AX'],
    [/(^|[^A-Z])(SAG|SAGS|SAGT|SAGITTAL|SAGITAL|SAGITTALS)([^A-Z]|$)/i, 'SAG'],
    [/(^|[^A-Z])(COR|CORS|CORO|CORONAL|CORONALS|CRNL)([^A-Z]|$)/i, 'COR'],
  ];
  const swPlaneName = (desc) => { for (const [re, v] of SW_PLANE_NAMES) if (re.test(desc || '')) return v; return ''; };
  // Names that say nothing about the series.
  const SW_GENERIC_RE = /^\s*(series|image|images|unnamed|unknown|no\s*description|untitled)?[\s#:_-]*\d*\s*$/i;
  // Bone windows/kernels sort after the other series of the same plane.
  const SW_BONE_RE = /(^|[^A-Z])(BONE|BONES|OSSEOUS|B[67]0S|BR6\d|YD|FC3\d)([^A-Z]|$)/i;
  function swGroupInfo(x, studyMod) {
    const hit = x.entry && swGroupMemo.get(x.entry);
    if (hit && hit.desc === x.desc && (hit.by === 'tag' || Date.now() - hit.at < 5000)) return hit;
    const desc = x.desc || '';
    const t = swSeriesTags(x);
    let g = '', by = 'name';
    if (/^(SR|DOC|KO|PR)$/.test(t.mod) || /SCREEN SAVE/.test(t.type)) { g = 'DOC'; by = 'tag'; }
    else if (SW_DOC_RE.test(desc) || /^\s*other\s*$/i.test(desc)) g = 'DOC';
    else if (/LOCALIZER/.test(t.type)) { g = 'SCOUT'; by = 'tag'; }
    else if (SW_SCOUT_RE.test(desc) || viewOf(desc) === 'SCOUT') g = 'SCOUT';
    else if (t.mod === 'OT' && !viewOf(desc)) { g = 'DOC'; by = 'tag'; }
    else if (/\bMIP\b|MINIP|PROJECTION IMAGE/.test(t.type)) { g = 'MISC'; by = 'tag'; }
    else if (SW_MIP_RE.test(desc)) g = 'MISC';
    else if ((!t.mod || t.mod === 'CT') && swLungTag(t)) { g = 'LUNG'; by = 'tag'; }
    else if ((!t.mod || t.mod === 'CT') && SW_LUNG_RE.test(desc) && !/(^|[^A-Z])(BONE|BONES|OSSEOUS)([^A-Z]|$)/i.test(desc)) g = 'LUNG';
    else {
      const p = SW_PROJ_MODS.test(t.mod) ? '' : swPlaneOf(t.iop);
      if (p) { g = p; by = 'tag'; }
      else {
        // v3.80: on CT/MR the plane word wins ("A/P 2.5 AX STD" is an abdomen/pelvis
        // AXIAL, not an AP view), and X-ray view words (AP, PA, LAT…) are ignored.
        const cross = /^(CT|MR|PT|NM)$/.test(t.mod) || (!t.mod && /\b(CT|MR|PT|NM)\b/.test(studyMod || ''));
        const pn = swPlaneName(desc);
        const v = cross ? pn : viewOf(desc);
        g = v === 'AX' || v === 'COR' || v === 'SAG' ? v : 'MISC';
        // A plain CT series with no plane in its name ("ABDOMEN PELVIS 5.0 B30f") is the axial:
        // reformats are almost always named SAG/COR, and paperwork, scouts and MIPs were caught above.
        // Not for a name with nothing in it ("Series", "Series 3", blank): that is often a scanned page.
        if (g === 'MISC' && !pn && cross && /\bCT\b/.test(t.mod || studyMod || '') && !SW_GENERIC_RE.test(desc)) g = 'AX';
        // v4.5.0 (the radiologist's CT A/P, Dec 19): "CT ABDOMENPELVIS WITH CONTRAST", 2 images, was a scanned
        // page that came 2nd, right after the axial. An axial has many images: a CT series with no plane
        // word and 3 images or fewer is paperwork (always last).
        if (g === 'AX' && !pn && cross) { const n = swImageCount(x); if (n > 0 && n <= 3) g = 'DOC'; }
      }
    }
    const out = { g, by, desc: x.desc, at: Date.now() };
    if (x.entry) swGroupMemo.set(x.entry, out);
    return out;
  }
  const swOrderMemo = () => (cfg.swOrders && typeof cfg.swOrders === 'object' ? cfg.swOrders : (cfg.swOrders = {}));
  function swOrdered(s) {
    const list = s.series.slice();
    const manual = swOrderMemo()[s.key];
    if (cfg.swAlign !== false) {
      // His own drag order for this study always wins (a coronal dragged before the
      // axial stays there, and Page Up/Down follows it). Series he hasn't placed in
      // this study come after, by group (swGroupOrder), then his X-ray view order
      // (AP, LAT…), then OnePacs's order.
      const pref = cfg.swViewOrder && cfg.swViewOrder.length ? cfg.swViewOrder : SW_VIEW_DEFAULT;
      const pos = (x) => { const i = manual ? manual.indexOf(x.key) : -1; return i < 0 ? 999 : i; };
      const rank = (x) => {
        const g = swGroupInfo(x, s.mod).g;
        const v = g === 'MISC' ? viewOf(x.desc) : '';
        const i = v ? pref.indexOf(v) : -1;
        const bone = g !== 'MISC' && g !== 'DOC' && SW_BONE_RE.test(x.desc || '') ? 500 : 0;
        return swGroups().indexOf(g) * 1000 + bone + (i < 0 ? 499 : Math.min(i, 499));
      };
      return list.map((x, i) => [x, i, pos(x) < 999 ? pos(x) : 1e6 + rank(x)]).sort((a, b) => a[2] - b[2] || a[1] - b[1]).map((p) => p[0]);
    }
    if (manual) {
      const pos = (x) => { const i = manual.indexOf(x.key); return i < 0 ? 999 : i; };
      return list.map((x, i) => [x, i]).sort((a, b) => pos(a[0]) - pos(b[0]) || a[1] - b[1]).map((p) => p[0]);
    }
    return list;
  }
  function swReorder(studyKey, keys) {
    const s = swModel.find((x) => x.key === studyKey);
    if (!s) return;
    if (cfg.swAlign !== false) {
      // Learn his view order from this row: its views first, in his new order, then the rest.
      const byKey = new Map(s.series.map((x) => [x.key, x]));
      const seen = keys.map((k) => viewOf((byKey.get(k) || {}).desc)).filter(Boolean);
      const mine = [...new Set(seen)];
      if (mine.length) {
        const pref = cfg.swViewOrder && cfg.swViewOrder.length ? cfg.swViewOrder : SW_VIEW_DEFAULT;
        // Keep views not in this row where they were relative to each other; put this row's views in his order at the earliest of their old slots.
        const slots = pref.map((v, i) => (mine.includes(v) ? i : -1)).filter((i) => i >= 0);
        const out = pref.slice();
        if (slots.length === mine.length) slots.forEach((slot, j) => { out[slot] = mine[j]; });
        else { for (const v of mine) out.splice(out.indexOf(v), out.indexOf(v) >= 0 ? 1 : 0); out.unshift(...mine); }
        cfg.swViewOrder = out;
      }
      swToast('Your order is kept for this study (Page Up/Down follows it)');
    }
    const memo = Object.assign({}, swOrderMemo());   // v3.86.0: a copy (the saved-nothing-yet object is the shared default)
    memo[studyKey] = keys;
    const ks = Object.keys(memo);
    if (ks.length > 100) delete memo[ks[0]];
    cfg.swOrders = memo;
    save();
    swFlip(() => swRender());
  }
  // Smoothly slide thumbnails to their new places (FLIP).
  function swFlip(change) {
    const doc = swDoc();
    if (!doc) { change(); return; }
    const before = new Map([...doc.querySelectorAll('.th')].map((t) => [t, t.getBoundingClientRect()]));
    change();
    for (const t of doc.querySelectorAll('.th')) {
      const a = before.get(t); if (!a) continue;
      const b = t.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if (!dx && !dy) continue;
      t.style.transition = 'none'; t.style.transform = `translate(${dx}px,${dy}px)`;
      t.getBoundingClientRect();
      t.style.transition = 'transform .28s cubic-bezier(.2,.8,.2,1)'; t.style.transform = '';
      setTimeout(() => { t.style.transition = ''; }, 320);
    }
  }

  // --- v3.73.0: drag a thumbnail out of the series window onto a viewer pane ---
  // The pop-out is its own window, so the viewer never sees the drag. While the
  // button is held, Chrome keeps sending the pointer to the pop-out even outside
  // it, with screen coordinates. Those are turned into viewer coordinates, the pane
  // under them is lit up, and on release the series loads there (same load as a
  // map drop). The viewer's screen offset is learned from real mouse moves.
  let vwOff = null, vwHi = null;
  function vwTrack() {
    if (vwTrack.on) return; vwTrack.on = true;
    window.addEventListener('mousemove', (e) => {
      if (!e.isTrusted) return;
      vwOff = { x: e.screenX - e.clientX, y: e.screenY - e.clientY, wx: window.screenX, wy: window.screenY };
    }, { capture: true, passive: true });
  }
  function vwPoint(sx, sy) {
    let ox, oy;
    if (vwOff) { ox = vwOff.x + (window.screenX - vwOff.wx); oy = vwOff.y + (window.screenY - vwOff.wy); }
    else {
      const side = Math.max(0, (window.outerWidth - window.innerWidth) / 2);
      ox = window.screenX + side; oy = window.screenY + Math.max(0, window.outerHeight - window.innerHeight - side);
    }
    const x = sx - ox, y = sy - oy;
    if (document.hidden || x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return null;
    return { x, y };
  }
  function vwPaneAt(pt) {
    if (!pt) return -1;
    const panes = swPanes();
    for (let i = 0; i < panes.length; i++) {
      const r = outerRect(panes[i]);
      if (pt.x >= r.left && pt.x <= r.right && pt.y >= r.top && pt.y <= r.bottom) return i;
    }
    return -1;
  }
  // Drop-target light on the viewer pane. Only there while a drag is over it.
  function vwShow(idx, label) {
    const pane = idx >= 0 ? swPanes()[idx] : null;
    if (!pane) { vwHide(); return; }
    if (!vwHi) {
      vwHi = document.createElement('div');
      vwHi.setAttribute('data-pan-revert-ui', '');
      vwHi.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;box-sizing:border-box;border:3px solid #4aa3ff;border-radius:4px;background:rgba(74,163,255,.10);transition:left .08s,top .08s,width .08s,height .08s,opacity .2s;';
      const chip = document.createElement('div');
      chip.style.cssText = 'position:absolute;left:50%;top:10px;transform:translateX(-50%);max-width:90%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:5px 12px;border-radius:999px;background:rgba(20,30,45,.88);color:#fff;font:600 13px system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.4)';
      vwHi.appendChild(chip);
      document.body.appendChild(vwHi);
    }
    const r = outerRect(pane);
    Object.assign(vwHi.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', opacity: '1', borderColor: '#4aa3ff' });
    vwHi.firstChild.textContent = label;
    vwHi.dataset.i = idx;
  }
  function vwHide(ok) {
    const h = vwHi; vwHi = null;
    if (!h) return;
    if (ok) { h.style.borderColor = '#3ddc84'; h.style.background = 'rgba(61,220,132,.12)'; }
    h.style.opacity = '0';
    setTimeout(() => h.remove(), ok ? 450 : 220);
  }

  // --- Drag a thumbnail onto the map, or click it -------------------------
  let swDrag = null, swDragAbort = null;
  function swThumbDown(e, t) {
    if (e.button !== 0) return;
    const doc = t.ownerDocument;
    e.preventDefault();
    try { if (cfg.swDragToViewer !== false) t.setPointerCapture(e.pointerId); } catch (er) {}
    if (swDragAbort) swDragAbort();
    swDrag = { t, x: e.clientX, y: e.clientY, on: false, ghost: null, over: null, vw: -1 };
    const onDown = (ev) => { if (ev !== e) cancel(); };   // a new press while this drag is still open: its release never arrived
    const stop = () => {
      doc.removeEventListener('pointermove', move, true);
      doc.removeEventListener('pointerup', up, true);
      doc.removeEventListener('pointercancel', cancel, true);
      doc.removeEventListener('pointerdown', onDown, true);
      if (swDragAbort === cancel) swDragAbort = null;
    };
    // v3.86.0: a drag that ends without a release (the pointer is cancelled, or the mouse comes
    // back with no button down after another window took over) is dropped cleanly: nothing
    // loads, and the drop light on the viewer pane goes out. Before, the light stayed on and the
    // next click in this window finished the old drag (a series could load into a pane).
    const cancel = () => {
      stop();
      const d = swDrag; swDrag = null;
      if (!d) return;
      doc.body.style.cursor = '';
      t.classList.remove('dragging');
      for (const x of doc.querySelectorAll('#map .cell.hover')) x.classList.remove('hover');
      if (d.ghost) d.ghost.remove();
      { const bar = doc.getElementById('ins'); if (bar) bar.remove(); }
      vwHide();
    };
    const move = (ev) => {
      const d = swDrag; if (!d) return;
      if (ev.isTrusted && ev.pointerId === e.pointerId && ev.buttons === 0) { cancel(); return; }   // no button is down any more: the release was missed
      if (!d.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 5) {
        d.on = true;
        t.classList.add('dragging');
        const g = el(doc, 'div', null); g.id = 'ghost';
        const src = t.querySelector('.im canvas, .im img');
        if (src && src.tagName === 'CANVAS') { const c = doc.createElement('canvas'); c.width = src.width; c.height = src.height; try { c.getContext('2d').drawImage(src, 0, 0); } catch (er) {} g.appendChild(c); }
        else if (src) g.appendChild(src.cloneNode());
        doc.body.appendChild(g); d.ghost = g;
        doc.body.style.cursor = 'grabbing';
      }
      if (d.on) {
        d.ghost.style.transform = `translate(${ev.clientX + 10}px,${ev.clientY + 10}px) scale(.6) rotate(-1.5deg)`;
        // Outside the pop-out: is it over a viewer pane?
        const W = doc.defaultView;
        const outside = ev.clientX < 0 || ev.clientY < 0 || ev.clientX > W.innerWidth || ev.clientY > W.innerHeight;
        const vi = outside && cfg.swDragToViewer !== false ? vwPaneAt(vwPoint(ev.screenX, ev.screenY)) : -1;
        if (vi !== d.vw) {
          d.vw = vi;
          if (vi >= 0) vwShow(vi, (t._series && t._series.desc ? t._series.desc + '  →  ' : 'Drop → ') + 'pane ' + (vi + 1)); else vwHide();
          const c = doc.querySelector('#map .cell[data-i="' + vi + '"]');
          for (const x of doc.querySelectorAll('#map .cell.hover')) if (x !== c) x.classList.remove('hover');
          if (c) c.classList.add('hover');
        }
        if (outside) { if (d.over) d.over.classList.remove('hover'); d.over = null; d.ins = null; const bar = doc.getElementById('ins'); if (bar) bar.remove(); return; }
        const hit = doc.elementFromPoint(ev.clientX, ev.clientY);
        const cell = hit && hit.closest && hit.closest('.cell');
        if (cell !== d.over) { if (d.over) d.over.classList.remove('hover'); if (cell) cell.classList.add('hover'); d.over = cell; }
        // Over its own row: show where it would go.
        d.ins = null;
        const row = t.parentElement;
        const rr = row.getBoundingClientRect();
        if (!cell && ev.clientX >= rr.left - 10 && ev.clientX <= rr.right + 10 && ev.clientY >= rr.top - 6 && ev.clientY <= rr.bottom + 6) {
          const ths = [...row.querySelectorAll('.th')];
          let idx = ths.length, ref = null;
          for (let k = 0; k < ths.length; k++) {
            const r = ths[k].getBoundingClientRect();
            if (ev.clientY < r.top - 5) { idx = k; ref = r; break; }
            if (ev.clientY <= r.bottom + 5 && ev.clientX < r.left + r.width / 2) { idx = k; ref = r; break; }
          }
          const last = ths[ths.length - 1].getBoundingClientRect();
          const r = ref || last;
          const x = ref ? r.left - 6 : last.right + 4;
          d.ins = idx;
          let bar = doc.getElementById('ins');
          if (!bar) { bar = el(doc, 'div', null); bar.id = 'ins'; doc.body.appendChild(bar); }
          bar.style.transform = `translate(${x}px,${r.top}px)`; bar.style.height = (r.height - 26) + 'px';
        }
        if (d.ins == null) { const bar = doc.getElementById('ins'); if (bar) bar.remove(); }
      }
    };
    const up = async (ev) => {
      stop();
      const d = swDrag; swDrag = null;
      if (!d) return;
      doc.body.style.cursor = '';
      t.classList.remove('dragging');
      if (!d.on) { swThumbClick(t); return; }                                     // a click: selected pane (v4.6.0: a double-click floats it)
      try { t.releasePointerCapture(ev.pointerId); } catch (er) {}
      if (d.vw >= 0) {
        // Dropped on a viewer pane.
        for (const x of doc.querySelectorAll('#map .cell.hover')) x.classList.remove('hover');
        d.ghost.remove();
        { const bar = doc.getElementById('ins'); if (bar) bar.remove(); }
        vwHide(true);
        log('series dropped on viewer pane ' + (d.vw + 1));
        swLoadUi(t._series, d.vw);
        return;
      }
      vwHide();
      { const bar = doc.getElementById('ins'); if (bar) bar.remove(); }
      if (d.ins != null && !d.over) {
        // Dropped within its own row: reorder.
        d.ghost.remove();
        const row = t.parentElement;
        const keys = [...row.querySelectorAll('.th')].map((x) => x.dataset.key);
        const from = keys.indexOf(t.dataset.key);
        let to = d.ins;
        if (from >= 0 && to !== from && to !== from + 1) {
          keys.splice(from, 1);
          if (to > from) to--;
          keys.splice(to, 0, t.dataset.key);
          swReorder(t.closest('.strip').dataset.key, keys);
        }
        return;
      }
      const cell = d.over;
      if (cell) cell.classList.remove('hover');
      const g = d.ghost;
      if (cell) {
        const r = cell.getBoundingClientRect();
        g.style.transition = 'transform .24s cubic-bezier(.2,.8,.2,1), opacity .24s';
        g.style.transform = `translate(${r.left + r.width / 2 - 16}px,${r.top + r.height / 2 - 12}px) scale(.25)`;
        g.style.opacity = '0';
        setTimeout(() => g.remove(), 260);
        swLoadUi(t._series, +cell.dataset.i);
      } else {
        const r = t.getBoundingClientRect();
        g.style.transition = 'transform .28s cubic-bezier(.2,.9,.25,1.1), opacity .28s';
        g.style.transform = `translate(${r.left}px,${r.top}px) scale(1)`;
        g.style.opacity = '0';
        setTimeout(() => g.remove(), 300);
      }
    };
    doc.addEventListener('pointermove', move, true);
    doc.addEventListener('pointerup', up, true);
    doc.addEventListener('pointercancel', cancel, true);
    doc.addEventListener('pointerdown', onDown, true);
    swDragAbort = cancel;
  }

  // --- v3.82: drag one map pane onto another --------------------------------
  // Swap (default): the two panes trade series, each keeping its slice, zoom and W/L.
  // Copy: the target shows the source's series too. Shift on release does the other.
  // Dropping a map pane straight onto a viewer pane works the same way.
  function swCellDown(e, d) {
    if (e.button !== 0 || cfg.swPaneDrag === 'off') return;
    if (swDragAbort) swDragAbort();   // v3.86.0: a drag left over from before (it ended without a release) is cleared first
    if (swDrag) return;
    const doc = d.ownerDocument, from = +d.dataset.i;
    if (d.classList.contains('empty')) return;
    try { d.setPointerCapture(e.pointerId); } catch (er) {}
    const st = { x: e.clientX, y: e.clientY, on: false, ghost: null, over: null, vw: -1 };
    const label = (d.querySelector('.lbl') || {}).textContent || ('pane ' + (from + 1));
    const clearHover = () => { for (const x of doc.querySelectorAll('#map .cell.hover')) x.classList.remove('hover'); };
    const onDown = (ev) => { if (ev !== e) cancel(); };
    const stop = () => {
      doc.removeEventListener('pointermove', move, true);
      doc.removeEventListener('pointerup', up, true);
      doc.removeEventListener('pointercancel', cancel, true);
      doc.removeEventListener('pointerdown', onDown, true);
      if (swDragAbort === cancel) swDragAbort = null;
    };
    const cancel = () => {   // v3.86.0: see swThumbDown
      stop();
      doc.body.style.cursor = '';
      d.classList.remove('dragsrc');
      setTimeout(() => { d._dragged = false; }, 0);
      clearHover();
      if (st.ghost) st.ghost.remove();
      vwHide();
    };
    const move = (ev) => {
      if (ev.isTrusted && ev.pointerId === e.pointerId && ev.buttons === 0) { cancel(); return; }
      if (!st.on && Math.hypot(ev.clientX - st.x, ev.clientY - st.y) > 5) {
        st.on = true; d._dragged = true;
        d.classList.add('dragsrc');
        const g = el(doc, 'div', null); g.id = 'ghost';
        const src = d.querySelector('canvas');
        if (src) { const c = doc.createElement('canvas'); c.width = src.width; c.height = src.height; try { c.getContext('2d').drawImage(src, 0, 0); } catch (er) {} g.appendChild(c); }
        doc.body.appendChild(g); st.ghost = g;
        doc.body.style.cursor = 'grabbing';
      }
      if (!st.on) return;
      st.ghost.style.transform = `translate(${ev.clientX + 10}px,${ev.clientY + 10}px) scale(.6) rotate(-1.5deg)`;
      const W = doc.defaultView;
      const outside = ev.clientX < 0 || ev.clientY < 0 || ev.clientX > W.innerWidth || ev.clientY > W.innerHeight;
      let to = -1;
      if (outside) {
        const vi = cfg.swDragToViewer !== false ? vwPaneAt(vwPoint(ev.screenX, ev.screenY)) : -1;
        if (vi !== st.vw) { st.vw = vi; if (vi >= 0 && vi !== from) vwShow(vi, label + '  \u2192  pane ' + (vi + 1)); else vwHide(); }
        to = vi;
      } else {
        if (st.vw !== -1) { st.vw = -1; vwHide(); }
        const hit = doc.elementFromPoint(ev.clientX, ev.clientY);
        const cell = hit && hit.closest && hit.closest('#map .cell');
        to = cell ? +cell.dataset.i : -1;
      }
      const c = to >= 0 && to !== from ? doc.querySelector('#map .cell[data-i="' + to + '"]') : null;
      if (c !== st.over) { clearHover(); if (c) c.classList.add('hover'); st.over = c; }
    };
    const up = async (ev) => {
      stop();
      try { d.releasePointerCapture(ev.pointerId); } catch (er) {}
      if (!st.on) return;                                     // a plain click: the click handler selects the pane
      doc.body.style.cursor = '';
      d.classList.remove('dragsrc');
      setTimeout(() => { d._dragged = false; }, 0);
      const to = st.over ? +st.over.dataset.i : -1;
      clearHover();
      const g = st.ghost;
      if (to >= 0 && to !== from) {
        if (st.vw >= 0) vwHide(true); else vwHide();
        const r = st.over.getBoundingClientRect();
        g.style.transition = 'transform .24s cubic-bezier(.2,.8,.2,1), opacity .24s';
        g.style.transform = `translate(${r.left + r.width / 2 - 16}px,${r.top + r.height / 2 - 12}px) scale(.25)`;
        g.style.opacity = '0';
        setTimeout(() => g.remove(), 260);
        const mode = (cfg.swPaneDrag === 'copy') !== !!ev.shiftKey ? 'copy' : 'swap';
        swPaneMove(from, to, mode);
      } else {
        vwHide();
        const r = d.getBoundingClientRect();
        g.style.transition = 'transform .28s cubic-bezier(.2,.9,.25,1.1), opacity .28s';
        g.style.transform = `translate(${r.left}px,${r.top}px) scale(.5)`;
        g.style.opacity = '0';
        setTimeout(() => g.remove(), 300);
      }
    };
    doc.addEventListener('pointermove', move, true);
    doc.addEventListener('pointerup', up, true);
    doc.addEventListener('pointercancel', cancel, true);
    doc.addEventListener('pointerdown', onDown, true);
    swDragAbort = cancel;
  }
  // Move pane `from`'s series into pane `to` (swap or copy), keeping slice, zoom and W/L.
  async function swPaneMove(from, to, mode) {
    if (swBusy || from === to) return false;
    const doc = swDoc();
    const cells = [to, mode === 'swap' ? from : -1].map((i) => doc && doc.querySelector('#map .cell[data-i="' + i + '"]')).filter(Boolean);
    try { cmpUsePane(from); } catch (e) {}   // v4.19.2: this pane was picked up by hand
    const snap = layoutSnapshot();
    const plan = [];
    let how = '';
    swBusy = true;
    cells.forEach((c) => c.classList.add('loading'));
    try {
      if (snap[from]) {
        // OnePacs's own pane loader: hand each pane the other's display set.
        plan[to] = snap[from];
        if (mode === 'swap' && snap[to]) plan[from] = snap[to];
        await layoutRestore(plan, Math.max(from, to) + 1);
        how = 'OHIF';
      } else {
        // No OHIF record: load the matching thumbnail from the side list.
        const panes = swPanes();
        const find = (i) => {
          const ids = paneIds(panes[i], i);
          for (const s of swStudies() || []) for (const x of s.series) if (entryIds(x).some((v) => ids.series.includes(v))) return x;
          return null;
        };
        const a = find(from), b = mode === 'swap' ? find(to) : null;
        if (a && await swLoad(a.entry, to)) how = 'list';
        if (how && b) await swLoad(b.entry, from);
      }
    } catch (e) { log('pane move failed: ' + e.message); how = ''; }
    finally { swBusy = false; }
    cells.forEach((c) => { c.classList.remove('loading'); const k = how ? 'done' : 'fail'; c.classList.add(k); setTimeout(() => c.classList.remove(k), 700); });
    log('pane ' + (from + 1) + ' -> pane ' + (to + 1) + ' (' + mode + ') via ' + (how || 'NOTHING'));
    swToast(how ? (mode === 'swap' ? 'Swapped panes ' + (from + 1) + ' and ' + (to + 1) : 'Pane ' + (from + 1) + ' copied to pane ' + (to + 1)) : 'Could not move that pane.');
    setTimeout(() => swMapRender(true), 250); setTimeout(() => swMapRender(true), 900);
    return !!how;
  }
  try { PAGE.__panRevertPaneMove = (a, b, mode) => swPaneMove(a - 1, b - 1, mode === 'copy' ? 'copy' : 'swap'); } catch (e) {}

  // --- v4.6.0: double-click a thumbnail = a floating viewer window ------------------
  // The owner (Dec 20): check something on a prior (his example: an elbow) without touching the
  // current/prior hanging in the viewer. With ⚙ "Double-click opens a floating viewer" on, a
  // double-click on a series-window thumbnail opens that series in its own small window: scroll,
  // W/L, zoom and pan there, the viewer's panes stay as they were. One window, reused: the next
  // double-click shows the new series in it. It uses the viewer's own image loader (cornerstone),
  // so it reads the same images OnePacs would, through the same login. Our own drawing, nothing
  // goes into OnePacs's panes or its list of enabled elements. A single click waits for the
  // double-click time before it loads into the selected pane (only while the setting is on).
  // The window closes when the viewer page goes (next study), as its controls live in that page.
  const FV_NAME = 'onepacs-float-viewer';
  const FV_DBL_MS = 350;
  const FV = { win: null, st: null, opens: 0 };
  let swClickWait = null;
  function swThumbClick(t) {
    const series = t._series;
    if (!cfg.swFloatDbl) { swLoadUi(series, null); return; }
    if (swClickWait && swClickWait.t === t) {   // second click on the same thumbnail: float, no pane load
      clearTimeout(swClickWait.h); swClickWait = null;
      const strip = t.closest('.strip');
      fvOpen(series, strip ? strip.dataset.key : '');
      return;
    }
    if (swClickWait) { clearTimeout(swClickWait.h); const f = swClickWait.fn; swClickWait = null; f(); }   // a click on another thumbnail: the first one loads now
    const fn = () => swLoadUi(series, null);
    swClickWait = { t, fn, h: setTimeout(() => { swClickWait = null; fn(); }, FV_DBL_MS) };
  }
  function fvImageIds(set) {
    if (!set) return [];
    const O = (() => { try { return pkg('OHIF'); } catch (e) { return null; } })();
    const idOf = (im, f) => {
      try { if (im && typeof im.getImageId === 'function') { const v = im.getImageId(f); if (v) return v; } } catch (e) {}
      try { const v = O && O.viewerbase && O.viewerbase.getImageId(im, f); if (v) return v; } catch (e) {}
      if (im && im.imageId) return f == null ? im.imageId : im.imageId + (im.imageId.includes('?') ? '&' : '?') + 'frame=' + f;
      return null;
    };
    let imgs = set.images;
    try { if (imgs && !Array.isArray(imgs) && typeof imgs.length !== 'number' && typeof set.getImageCount === 'function') imgs = Array.from({ length: set.getImageCount() }, (_, i) => set.images.getImage(i)); } catch (e) {}
    imgs = imgs ? Array.from(imgs) : [];
    if (imgs.length === 1) {   // one multi-frame object (tomo, US cine): one id per frame
      const i0 = imgs[0]; let f = 0;
      try { f = Number((typeof i0.getRawValue === 'function' && i0.getRawValue('x00280008')) || (i0._data || i0.data || i0).numberOfFrames || (i0._data || i0.data || i0).NumberOfFrames) || 0; } catch (e) {}
      if (f > 1) { const ids = []; for (let k = 0; k < f; k++) { const v = idOf(i0, k); if (v) ids.push(v); } if (ids.length === f && new Set(ids).size === f) return ids; }
    }
    const ids = imgs.map((im) => idOf(im)).filter(Boolean);
    if (!ids.length && Array.isArray(set.imageIds)) return set.imageIds.slice();
    return ids;
  }
  const FV_CSS = `
:root{color-scheme:dark}*{box-sizing:border-box}
html,body{margin:0;height:100%;background:#000;color:#f2f2f7;font:13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;overflow:hidden;user-select:none}
#app{display:grid;grid-template-rows:auto 1fr auto;height:100%}
header{display:flex;align-items:center;gap:10px;padding:7px 12px;background:#1c1c1e;border-bottom:.5px solid rgba(255,255,255,.1);white-space:nowrap;min-width:0}
header .d{color:var(--date,#ff9f0a);font-weight:800}
header .d .yr{color:var(--yr,#8fd0ff)}
header .n{overflow:hidden;text-overflow:ellipsis;min-width:0;flex:1}
header .n b{font-weight:600}
header .i{color:#98989d;font-variant-numeric:tabular-nums}
header .i.busy::after{content:' \\2022 loading';color:#ff9f0a}
#mid{display:grid;grid-template-columns:1fr 12px;min-height:0}
#cv{position:relative;min-width:0;min-height:0;cursor:crosshair}
#cv canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
#bar{position:relative;background:#111;cursor:pointer}
#bar i{position:absolute;left:2px;right:2px;border-radius:4px;background:#0a84ff;min-height:6px}
footer{padding:4px 12px;background:#1c1c1e;color:#8e8e93;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-top:.5px solid rgba(255,255,255,.08)}
#msg{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);color:#98989d;font-size:14px;pointer-events:none}
#wlm{position:absolute;width:0;height:0;z-index:5}
#wlm button{position:absolute;cursor:pointer;color:#eee;padding:0;box-shadow:0 2px 8px rgba(0,0,0,.6);font:600 11px/1.1 system-ui,sans-serif}
#wlm .tl{width:60px;height:60px;margin:-30px 0 0 -30px;border-radius:50%;padding:2px;overflow:visible;background:rgba(25,25,25,.92);border:1px solid #4aa3df}
#wlm .tl .t{display:block;font-size:9.5px}
#wlm .tl.r{border:2px solid #f0a030}#wlm .tl.l{background:#4aa3df;color:#000}#wlm .tl:not(.l):hover{background:#2f5f80}
#wlm .no,#wlm .no:hover{opacity:.38;cursor:not-allowed;background:rgba(25,25,25,.92)}
#wlm .bg{position:absolute;top:-4px;width:18px;height:18px;border-radius:50%;color:#000;font:700 11px/18px system-ui,sans-serif;text-align:center}
#wlm .bg.L{left:-4px;background:#bfe3ff}#wlm .bg.R{right:-4px;background:#f0a030}
#wlm .x{width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(60,60,60,.85);border:1px solid #4aa3df;font:15px/1 system-ui}
#wlm .ch{height:24px;margin-top:-12px;border-radius:12px;background:rgba(40,40,40,.92);border:1px solid #777;font:600 11px/1 system-ui,sans-serif}
#wlm .rg{position:absolute;border-radius:50%;border:1px dashed rgba(240,160,48,.45);background:rgba(0,0,0,.25);pointer-events:none}
#wlm .c{position:absolute;width:40px;margin:-7px 0 0 -20px;text-align:center;font:600 10px system-ui,sans-serif;color:#f0a030}
#wlm .p{width:66px;height:40px;margin:-20px 0 0 -33px;border-radius:20px;background:rgba(40,28,8,.95);border:1px solid #f0a030;color:#ffd9a0}
#wlm .p:hover{background:#6b4510}#wlm .p small{display:block;font:500 9px system-ui,sans-serif;color:#c9a46a}
#wlm .ml{position:absolute;width:124px;background:rgba(22,22,22,.97);border:1px solid #4aa3df;border-radius:8px;padding:4px 0;z-index:2}
#wlm .ml button{position:static;display:block;width:100%;text-align:left;padding:5px 12px;border:0;background:none;box-shadow:none;font:12px system-ui,sans-serif}
#wlm .mm{position:absolute;width:290px;margin-left:-145px;background:rgba(22,22,22,.97);border:1px solid #4aa3df;border-radius:10px;padding:10px 12px;box-shadow:0 4px 18px rgba(0,0,0,.8);font:12px system-ui,sans-serif}
#wlm .mm>div{display:grid;grid-template-columns:1fr 52px 52px;align-items:center;height:28px}
#wlm .mm span{text-align:center;color:#888}#wlm .mm b{font-weight:600}
#wlm .mm button{position:static;justify-self:center;width:18px;height:18px;border-radius:50%;background:none;border:1.5px solid #4aa3df;box-shadow:none}
#wlm .mm button.R{border-color:#f0a030}#wlm .mm button.on{background:#4aa3df;box-shadow:inset 0 0 0 3px #161616}#wlm .mm button.R.on{background:#f0a030}`;

  // --- v4.20.0: the radiologist's own mouse buttons and W/L presets in the floating viewer ---
  // Mouse: the left and right buttons do what the viewer's toolbar says they do at that moment
  // (a measuring tool on the left counts as the usual tool it goes back to), the two-button drags
  // are the ones set in ⚙, and Reverse zoom / Flip scroll apply here too. Speeds follow the
  // viewer's own tools (cornerstoneTools).
  const fvTool = (t) => { t = String(t || ''); return /stack|scroll/i.test(t) ? 'stack' : /^zoom/i.test(t) ? 'zoom' : /^mag/i.test(t) ? 'mag' : /w\/l|level|window/i.test(t) ? 'wl' : /^pan/i.test(t) ? 'pan' : null; };
  const FV_TOOL_NAME = { rot: 'Free rotate', stack: 'Stack', zoom: 'Zoom', mag: 'Mag', wl: 'W/L', pan: 'Pan' };
  function fvButtonTool(button) {
    if (button === 1) return 'pan';
    if (button === 2) return fvTool(readTool(1)) || 'zoom';
    if (FV.st && FV.st.rotOn) return 'rot';
    return fvTool(readTool(0)) || (cfg.returnTool && cfg.returnTool !== 'auto' && fvTool(cfg.returnTool)) || fvTool(cfg.lastLeftTool) || 'pan';
  }
  function fvFooter(note) {
    const doc = fvDoc(); if (!doc) return;
    const s = FV.st, f = doc.querySelector('footer');
    clearTimeout(s.noteT);
    if (note) { f.textContent = note; f.style.color = '#ffd9a0'; s.noteT = setTimeout(() => fvFooter(), 2500); return; }
    f.style.color = '';
    const ch = cfg.chords || {}, L = ['Left: ' + FV_TOOL_NAME[fvButtonTool(0)], 'Right: ' + FV_TOOL_NAME[fvButtonTool(2)]];
    if (ch['middle+right']) L.push('Wheel+Right: ' + ch['middle+right']);
    if (ch['left+right']) L.push('Left+Right: ' + ch['left+right']);
    L.push('Right-click: menu', 'Dbl-click: ' + (s.rotOn && cfg.rotateDblReset ? '0\u00b0' : 'fit'), 'Esc: close');
    f.textContent = L.join(' \u00b7 ');
    f.title = 'The mouse buttons follow the viewer\u2019s toolbar. Wheel, arrow keys, Page Up/Down: images. Middle drag or Shift + left drag: pan. Your OnePacs W/L preset keys work here. R: reset. I: invert.';
  }
  function fvFlipKey(s) {
    if (!s.img) return '';
    let study = s.studyUid;
    try { if (!study) { const g = cs().metaData.get('generalStudyModule', s.img.imageId); study = g && g.studyInstanceUID; } } catch (e) {}
    try { return study ? flipKeyOfImage(s.img, study) : ''; } catch (e) { return ''; }
  }
  const fvFlipped = (s) => { const k = fvFlipKey(s); return !!(k && cfg.flipSeries && cfg.flipSeries[k]); };
  // One step of a drag with a tool. g = the drag in progress.
  function fvDrag(s, g, mode, dx, dy, ev) {
    if (mode === 'wl') {
      const w0 = fvWl(s); s.wl = { ww: Math.max(1, w0.ww + dx * w0.k), wc: w0.wc + dy * w0.k }; fvRebase();
    } else if (mode === 'zoom') {
      const z0 = s.zoom; s.zoom = Math.min(20, Math.max(0.1, z0 * Math.pow(1.7, (cfg.invertZoom ? -dy : dy) / 100)));
      s.panX *= s.zoom / z0; s.panY *= s.zoom / z0;     // the middle of the window stays put
    } else if (mode === 'pan') { s.panX += dx; s.panY += dy; }
    else if (mode === 'rot') {        // around the image's own middle, with the viewer's snapping
      const r = ev.currentTarget.getBoundingClientRect(), px = r.left + r.width / 2 + s.panX, py = r.top + r.height / 2 + s.panY;
      if (!g.rot) g.rot = { a0: Math.atan2(g.y0 - py, g.x0 - px), r0: s.rot || 0 };
      const deg = rotSnap(g.rot.r0 + (Math.atan2(ev.clientY - py, ev.clientX - px) - g.rot.a0) * 180 / Math.PI, ev.shiftKey);
      s.rot = normDeg(deg); g.turned = true; fvFooter('\u27f3 ' + degTxt(deg));
    } else if (mode === 'stack') {
      const per = Math.max(2, ev.currentTarget.clientHeight / Math.max(s.ids.length, 8));
      g.acc = (g.acc || 0) + (g.flip ? -dy : dy);
      const n = Math.trunc(g.acc / per);
      if (n) { g.acc -= n * per; fvShow(s.i + n); }
      return;
    } else if (mode === 'mag') s.mag = { x: ev.offsetX, y: ev.offsetY };
    fvDraw();
  }
  function fvSetWl(ww, wc, name) {
    const s = FV.st; if (!s || !s.img) return;
    if (s.img.color) { fvFooter('W/L presets do not apply to color images.'); return; }
    s.wl = ww == null ? null : { ww: +ww, wc: +wc };
    fvRebase(); fvDraw(); fvFooter('W/L ' + name + (ww == null ? '' : '  ' + Math.round(ww) + ' / ' + Math.round(wc)));
  }
  // The same presets the right-click ring shows for this kind of image.
  function fvPresets(s) {
    if (!s.img || s.img.color) return [];
    const own = { n: 'Original', sub: 'from image', run: () => fvSetWl(null, null, 'Original') };
    if (cfg.plainFilmRing !== false && pfIsPlain({ modality: s.modality })) return [{ n: 'Auto', sub: 'histogram', run: () => {
      const w = pfAutoWindow(s.img, !!s.invert !== fvImgInv(s.img)); if (w) fvSetWl(w.ww, w.wc, 'Auto'); else fvFooter('Auto W/L: this image is flat (one value).'); } }, own];
    const mods = String(cfg.wlPresetModalities || 'CT').toUpperCase();
    const on = cfg.wlPresetsOn !== false && Array.isArray(cfg.wlPresets) && (mods === '*' || mods.split(/[^A-Z]+/).includes(s.modality));
    return on ? cfg.wlPresets.filter((p) => p && p.n && +p.ww > 0).slice(0, 8) : [];
  }
  function fvMenuClose() { const d = fvDoc(), m = d && d.getElementById('wlm'); if (m) m.remove(); return !!m; }
  function fvRotate(on) {
    const s = FV.st; s.rotOn = !!on && cfg.freeRotate !== false;
    if (s.rotOn) s.rotLabel = readTool(0) || '';
    fvFooter(s.rotOn ? '\u27f3 Free rotate: drag to turn the image, Shift = ' + (+cfg.rotateSnapDeg || 15) + '\u00b0 steps' + (cfg.rotateDblReset ? ', double-click = 0\u00b0' : '') + '. Esc or any tool stops it.' : '');
  }
  // A tool from the menu or a shortcut key: the same button assignment as in the viewer.
  function fvPick(tool, side) {
    if (side === 0) {
      if (tool === ROT_TOOL) { fvRotate(!FV.st.rotOn); return; }
      if (FV.st.rotOn) fvRotate(false);
      setRotateMode(false); setCobbMode(false); oneShot = null; noteLeftTool(tool);
    }
    selectTool(tool, side, true).then((ok) => fvFooter(ok ? '' : tool + ' could not be set from here. Pick it in the viewer\u2019s toolbar.'));
  }
  // v4.24.0 (owner: match the main viewer's menu more closely): the viewer's ring, same tools in the
  // same places. Measuring tools stay visible but gray: this window cannot measure.
  function fvMenu(x, y) {
    fvMenuClose();
    const s = FV.st, doc = fvDoc(), cv = doc.getElementById('cv');
    const has = (t) => (t !== ROT_TOOL || cfg.freeRotate !== false) && (t !== COBB_TOOL || cfg.cobbTool !== false);
    const tools = cfg.radialTools.filter(has), more = (cfg.radialMore || []).filter((t) => !tools.includes(t) && has(t));
    const arc = more.length ? tools.concat([MORE]) : tools, presets = fvPresets(s), n = arc.length;
    const works = (t) => t === ROT_TOOL || !!fvTool(t);
    // Sizes as in openRadial.
    const R = Math.max(95, Math.round((Math.max(n, 2) - 1) * 66 / Math.PI)), PY = 142, PRX = 88, PRY = 55;
    const top = R + 40, bottom = presets.length ? PY + PRY + 34 : 72, half = Math.max(R + 40, PRX + 50);
    const cw = cv.clientWidth, chh = cv.clientHeight, k = Math.min(1, cw / (2 * half), chh / (top + bottom));   // small window: smaller ring
    const ox = Math.min(Math.max(x, half * k), cw - half * k), oy = Math.min(Math.max(y, top * k), chh - bottom * k);
    const m = doc.createElement('div'); m.id = 'wlm';
    m.style.left = ox + 'px'; m.style.top = oy + 'px'; if (k < 1) m.style.transform = 'scale(' + k + ')';
    for (const t of ['pointerdown', 'pointerup', 'dblclick']) m.addEventListener(t, (e) => e.stopPropagation());
    cv.appendChild(m);
    const curL = s.rotOn ? ROT_TOOL.toLowerCase() : (readTool(0) || '').toLowerCase(), curR = (readTool(1) || '').toLowerCase();
    const put = (cls, px, py, title, fn, parent) => {
      const b = doc.createElement('button'); b.type = 'button'; b.className = cls; b.title = title || '';
      if (px != null) { b.style.left = px + 'px'; b.style.top = py + 'px'; }
      b.addEventListener('pointerup', (e) => { e.stopPropagation(); if (e.button === 0 || e.button === 2) fn(); });
      (parent || m).appendChild(b); return b;
    };
    const NO = 'Measuring works in the main viewer, not in this window.';
    const pick = (t) => { if (!works(t)) { fvFooter(NO); return; } fvMenuClose(); fvPick(t, 0); };
    let ml = null;
    const openMore = (px, py) => {
      if (ml) { ml.remove(); ml = null; return; }
      ml = doc.createElement('div'); ml.className = 'ml';
      ml.style.left = (ox + (px + 160) * k <= cw ? px + 36 : px - 160) + 'px'; ml.style.top = py - 20 + 'px';
      for (const t of more) { const it = put(works(t) ? '' : 'no', null, null, works(t) ? '' : NO, () => pick(t), ml); it.dataset.tool = t; it.textContent = t; }
      m.appendChild(ml);
    };
    arc.forEach((t, i) => {
      const a = Math.PI + (n > 1 ? (Math.PI * i) / (n - 1) : Math.PI / 2), px = R * Math.cos(a), py = R * Math.sin(a);
      if (t === MORE) { const b = put('tl', px, py, more.join(', '), () => openMore(px, py)); b.dataset.more = '1'; b.innerHTML = '<span style="display:block;font-size:16px;line-height:12px">\u22ef</span><span class="t">' + MORE + '</span>'; return; }
      const l = works(t) && t.toLowerCase() === curL, r = t.toLowerCase() === curR;
      const b = put('tl' + (l ? ' l' : '') + (r ? ' r' : '') + (works(t) ? '' : ' no'), px, py, works(t) ? (t === ROT_TOOL ? 'Free rotate: left drag turns the image' : 'Left button: ' + t) : NO, () => pick(t));
      b.dataset.tool = t;
      const ic = cfg.radialIcons ? (t === ROT_TOOL ? rotIcon() : t === COBB_TOOL ? cobbIcon() : renderIcon((cfg.icons || {})[t])) : null;
      if (ic) { if (!l && cfg.iconTint) ic.style.color = cfg.iconTint; b.appendChild(ic); }
      const nm = doc.createElement('span'); nm.textContent = t; if (ic) nm.className = 't'; b.appendChild(nm);
      for (const [on, c] of [[l, 'L'], [r, 'R']]) if (on) { const g = doc.createElement('span'); g.className = 'bg ' + c; g.textContent = c; b.appendChild(g); }
    });
    put('x', 0, 0, 'Close', fvMenuClose).textContent = '\u2715';
    const chip = (txt, title, px, w, fn) => { const b = put('ch', px - w / 2, 46, title, fn); b.style.width = w + 'px'; b.textContent = txt; return b; };
    chip('\u2699', 'Settings (opens in the main viewer)', -92, 34, () => { fvMenuClose(); if (!panelEl) togglePanel(); try { PAGE.focus(); } catch (e) {} }).dataset.chip = 'gear';
    chip('\ud83d\uddb1', 'Mouse buttons: choose the left and right button tools', 92, 34, () => fvMouseMenu(m, k, oy, chh)).dataset.chip = 'mouse';
    const fk = fvFlipKey(s);
    if (fk) {
      const on = !!(cfg.flipSeries || {})[fk];
      const b = chip('\u21c5 ' + (on ? 'Scroll reversed' : 'Flip scroll'), 'Reverse wheel and Stack scrolling for this study\u2019s series in this plane, here and in the viewer', 0, 112, () => { fvMenuClose(); fvFooter(toggleFlipKey(fk)); });
      b.dataset.chip = 'flip'; b.style.borderColor = '#9b4dca'; if (on) b.style.background = '#9b4dca';
    }
    if (presets.length) {
      const rg = doc.createElement('div'); rg.className = 'rg';
      rg.style.cssText = `left:${-PRX - 35}px;top:${PY - PRY - 26}px;width:${2 * PRX + 70}px;height:${2 * PRY + 52}px`; m.appendChild(rg);
      const c = doc.createElement('div'); c.className = 'c'; c.textContent = 'W/L'; c.style.cssText = `left:0;top:${PY}px`; m.appendChild(c);
      presets.forEach((p, i) => {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / presets.length;
        const b = put('p', PRX * Math.cos(a), PY + PRY * Math.sin(a), '', () => { fvMenuClose(); if (p.run) p.run(); else fvSetWl(p.ww, p.wc, p.n); });
        b.dataset.preset = p.n; b.innerHTML = esc(p.n) + '<small>' + esc(p.sub || (p.ww + ' / ' + p.wc)) + '</small>';
      });
    }
  }
  // 🖱 The viewer's mouse-button list: a dot sets that button, here and in the viewer.
  function fvMouseMenu(m, k, oy, chh) {
    const doc = m.ownerDocument;
    const tools = (cfg.mouseMenuTools || DEFAULTS.mouseMenuTools).filter((t) => t !== ROT_TOOL || cfg.freeRotate !== false);
    const cur = [FV.st.rotOn ? ROT_TOOL : readTool(0) || '', readTool(1) || ''].map((t) => t.toLowerCase());
    const h = 50 + tools.length * 28, d = doc.createElement('div'); d.className = 'mm';
    d.style.left = '0'; d.style.top = Math.min(Math.max(-h / 2, 4 - oy / k), (chh - oy) / k - h - 4) + 'px';
    d.innerHTML = '<div><b>\ud83d\uddb1 Mouse buttons</b><span>Left</span><span>Right</span></div>';
    for (const t of tools) {
      const row = doc.createElement('div'); row.dataset.row = t; row.innerHTML = '<div>' + esc(t === ROT_TOOL ? 'Free rotate' : t) + '</div>';
      [0, 1].forEach((side) => {
        if (side === 1 && (t === ROT_TOOL || !cfg.rightTools.some((r) => r.toLowerCase() === t.toLowerCase()))) { const no = doc.createElement('span'); no.textContent = '\u2014'; row.appendChild(no); return; }
        const b = doc.createElement('button'); b.type = 'button'; b.className = (side ? 'R' : 'L') + (cur[side] === t.toLowerCase() ? ' on' : ''); b.title = (side ? 'Right' : 'Left') + ' button: ' + t;
        b.addEventListener('pointerup', (e) => { e.stopPropagation(); fvMenuClose(); if (!side && t === ROT_TOOL) fvRotate(true); else fvPick(t, side); });
        row.appendChild(b);
      });
      d.appendChild(row);
    }
    m.textContent = ''; m.appendChild(d);
  }
  // OnePacs's own numbered W/L presets (its shortcut keys). Their values live inside OnePacs, so its
  // own command is asked: it runs on the viewer's selected pane, the W/L it set is noted, and the pane
  // is put back in the same step, before the browser paints (or within 0.3 s if OnePacs is late).
  // v4.24.0: nothing in cornerstone is replaced for this. The real library is read-only, so the old
  // way (holding back its setViewport) failed there without a word.
  let fvAsking = false;
  const fvAsked = new Map();             // command id -> the values it gave last time
  async function fvAskPreset(id) {
    const L = opLive(), cmd = L && L.cmds[id], C = cs();
    if (!C || fvAsking) return null;
    if (!cmd || typeof cmd.action !== 'function') { FV.presetNote = id + ': no such OnePacs command'; return fvAsked.get(id) || null; }
    const snap = (el) => { try { const v = C.getViewport(el); return v && v.voi ? Object.assign({}, v, { voi: Object.assign({}, v.voi) }) : null; } catch (e) { return null; } };
    const before = enabledEls().map((el) => [el, snap(el), imageIdOf(el)]).filter((x) => x[1]);
    let got = null, err = '';
    const undo = () => {
      for (const [el, v, img] of before) {
        const n = snap(el);
        if (!n || imageIdOf(el) !== img || (+n.voi.windowWidth === +v.voi.windowWidth && +n.voi.windowCenter === +v.voi.windowCenter)) continue;
        got = got || { ww: +n.voi.windowWidth, wc: +n.voi.windowCenter };
        try { C.setViewport(el, Object.assign({}, v, { voi: Object.assign({}, v.voi) })); } catch (e) { err = e.message; }
      }
    };
    // A pane that already has this preset would show no change: nudge its W/L first (undone below).
    const nudge = () => { for (const [el, v] of before) { try { C.setViewport(el, Object.assign({}, v, { voi: Object.assign({}, v.voi, { windowWidth: +v.voi.windowWidth + 0.015625 }) })); } catch (e) {} } };
    const nudged = (g) => before.some(([, v]) => g.ww === +v.voi.windowWidth + 0.015625 && g.wc === +v.voi.windowCenter);
    fvAsking = true;
    lastInput = { els: [], t: 0 };       // nothing here may spread to linked panes
    try {
      try { cmd.action(cmd.params); } catch (e) { err = e.message; }
      undo();
      for (let k = 0; k < 10 && !got; k++) { await sleep(30); undo(); }
      if (!got && !err) {
        nudge();
        try { cmd.action(cmd.params); } catch (e) { err = e.message; }
        for (const [el] of before) { const n = snap(el), g = n && { ww: +n.voi.windowWidth, wc: +n.voi.windowCenter }; if (g && !nudged(g)) got = got || g; }
        const keep = got; undo(); got = keep;
      }
    } finally { fvAsking = false; }
    if (got && (!isFinite(got.wc) || !(got.ww > 0))) got = null;
    FV.presetNote = id + ': ' + (got ? got.ww + ' / ' + got.wc : 'no W/L change seen in ' + before.length + ' pane(s)') + (err ? ' (' + err + ')' : '');
    log('floating viewer: preset ' + FV.presetNote);
    if (got) fvAsked.set(id, got);
    return got || fvAsked.get(id) || null;
  }
  async function fvPresetKey(x) {
    const s = FV.st, gen = s.gen;
    if (/default/i.test(x.id) || /default/i.test(x.name)) { fvSetWl(null, null, 'Original'); return; }
    let v = null; try { v = await fvAskPreset(x.id); } catch (e) { FV.presetNote = x.id + ': ' + e.message; }
    if (FV.st !== s || s.gen !== gen) return;
    if (v) fvSetWl(v.ww, v.wc, String(x.name).replace(/^W\/L Preset:?\s*/i, '') || 'preset');
    else fvFooter('OnePacs did not give the values of ' + x.name + '. Right-click for the presets.');
  }
  // The user's OnePacs shortcuts that make sense here. True = handled.
  function fvUserKey(e) {
    if (e.key === 'Escape') return false;
    const hits = opTaken({ key: e.key, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey });
    const pre = hits.find((x) => /^WLPreset/i.test(x.id) || /w\/l preset/i.test(x.name));
    if (pre) { fvPresetKey(pre); return true; }
    const tl = hits.find((x) => fvTool(x.tool));       // Pan, Zoom, W/L, Stack, Mag: the left button, here and in the viewer
    if (tl) { fvPick(tl.tool, 0); return true; }
    if (hits.some((x) => x.id === 'invert')) { const s = FV.st; s.invert = !s.invert; fvRebase(); fvDraw(); return true; }
    return false;
  }
  // Wheel on a one-image series (plain films) steps to the next series of that study, as in the viewer.
  function fvStepSeries(dir) {
    const s = FV.st, S = s.study && fvStudyOf(s.study.key);
    if (!S || Date.now() - (s.stepAt || 0) < 200) return;
    s.stepAt = Date.now();
    const list = swStepList(S).filter((x) => { try { return fvImageIds(swDisplaySetOf(x)).length; } catch (e) { return false; } });
    const i = list.findIndex((x) => x.key === s.seriesKey), nx = i < 0 ? null : list[i + dir];
    if (nx) fvOpen(nx, S.key);
  }
  function fvStudyOf(key) {
    try { return (swStudies() || []).find((s) => s.key === key) || null; } catch (e) { return null; }
  }
  function fvOpen(series, studyKey) {
    const set = (() => { try { return swDisplaySetOf(series); } catch (e) { return null; } })();
    const ids = fvImageIds(set);
    if (!ids.length) { swToast('No images found for ' + (series && series.desc || 'that series') + '.'); return false; }
    const C = cs();
    if (!C || typeof C.loadAndCacheImage !== 'function') { swToast('The viewer\u2019s image loader isn\u2019t ready yet.'); return false; }
    let w = FV.win && !FV.win.closed ? FV.win : null;
    if (!w) {
      const p = cfg.swFloatPos || {};
      const sx = swWin && !swWin.closed ? swWin.screenX + 40 : (window.screenX || 0) + 80;
      const sy = swWin && !swWin.closed ? swWin.screenY + 40 : (window.screenY || 0) + 80;
      const feat = 'popup=yes,width=' + (p.w > 200 ? p.w : 640) + ',height=' + (p.h > 200 ? p.h : 720) + ',left=' + (p.x != null ? p.x : sx) + ',top=' + (p.y != null ? p.y : sy);
      try { w = window.open('', FV_NAME, feat); } catch (e) {}
      if (!w) { swToast('Chrome blocked the floating viewer window. Allow pop-ups for this site.'); return false; }
      fvAttach(w);
    }
    const s = fvStudyOf(studyKey);
    const st = FV.st;
    Object.assign(st, { ids, seriesKey: series.key, modality: String((set && set.modality) || (s && s.mod) || '').toUpperCase().split(/[^A-Z]/)[0], studyUid: String((set && set.studyInstanceUid) || ''), desc: series.desc || 'Series', study: s, i: Math.max(0, Math.floor((ids.length - 1) / 2)), img: null, base: null, baseKey: '', wl: null, invert: false, rot: 0, rotOn: false, zoom: 1, panX: 0, panY: 0, imgs: new Map(), gen: st.gen + 1 });
    if (ids.length > 1 && /^(CR|DX|MG|XA|RF|US|OT)$/i.test(String((set && set.modality) || ''))) st.i = 0;
    FV.opens++;
    fvMenuClose(); fvHeader(); fvFooter(); fvShow(st.i);
    try { w.focus(); } catch (e) {}
    log('floating viewer: ' + st.desc + ' (' + ids.length + ' images)');
    return true;
  }
  function fvAttach(w) {
    FV.win = w;
    const doc = w.document;
    doc.open();
    doc.write('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Floating viewer \u2014 OnePacs</title></head><body></body></html>');
    doc.close();
    const css = doc.createElement('style'); css.textContent = FV_CSS; doc.head.appendChild(css);
    try { doc.documentElement.style.setProperty('--date', cfg.colorDateText || '#ff9f0a'); doc.documentElement.style.setProperty('--yr', cfg.colorYear || '#8fd0ff'); } catch (e) {}
    try {   // closes itself if the viewer page is gone
      const s = doc.createElement('script');
      s.textContent = "setInterval(function(){try{var o=window.opener;if(!o||o.closed)window.close();}catch(e){}},1500);";
      doc.head.appendChild(s);
    } catch (e) {}
    doc.body.innerHTML = '<div id="app"><header><span class="d" id="fd"></span><span class="n" id="fn"></span><span class="i" id="fi"></span></header>' +
      '<div id="mid"><div id="cv"><canvas></canvas><div id="msg"></div></div><div id="bar" title="Drag to move through the images"><i></i></div></div>' +
      '<footer></footer></div>';
    FV.st = { gen: 0, ids: [], i: 0, imgs: new Map(), wl: null, zoom: 1, panX: 0, panY: 0, invert: false, wheel: 0 };
    const cv = doc.getElementById('cv'), bar = doc.getElementById('bar');
    const st = () => FV.st;
    cv.addEventListener('wheel', (e) => {
      e.preventDefault(); fvMenuClose();
      const s = st(), mod = cfg.wheelSeriesMod || 'shift';
      const modDown = mod === 'shift' ? e.shiftKey : mod === 'alt' ? e.altKey : false;
      const d0 = e.deltaY || (e.shiftKey ? e.deltaX : 0);   // Chrome on Windows turns Shift+wheel into deltaX
      s.wheel += d0;
      if (Math.abs(d0) < 50 && Math.abs(s.wheel) < 50) return;
      const d = Math.sign(s.wheel); s.wheel = 0;
      if (!d) return;
      if (modDown || (s.ids.length === 1 && cfg.wheelSeries !== false)) fvStepSeries(d);
      else fvShow(s.i + (fvFlipped(s) ? -d : d));
    }, { passive: false });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('dblclick', () => { const s = st(); if (s.rotOn && cfg.rotateDblReset) { s.rot = 0; fvDraw(); fvFooter('\u27f3 0\u00b0'); return; } s.zoom = 1; s.panX = 0; s.panY = 0; fvDraw(); });
    cv.addEventListener('pointerdown', (e) => {
      const s = st(); if (!s.img || e.button > 2) return;
      e.preventDefault(); try { w.focus(); } catch (er) {}
      const closed = fvMenuClose();
      try { cv.setPointerCapture(e.pointerId); } catch (er) {}
      const t0 = fvButtonTool(e.button), own = e.button === 0 && e.shiftKey && t0 !== 'rot' ? 'pan' : t0, bit = MASK[e.button];
      const g = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: Date.now(), chord: null, far: false, flip: fvFlipped(s), acc: 0 };
      if (own === 'mag') { s.mag = { x: e.offsetX, y: e.offsetY }; fvDraw(); }
      const mv = (ev) => {
        const dx = ev.clientX - g.x, dy = ev.clientY - g.y; g.x = ev.clientX; g.y = ev.clientY;
        if (Math.hypot(g.x - g.x0, g.y - g.y0) > cfg.radialMaxMovePx) g.far = true;
        // Two buttons held: the drag set for that pair in ⚙. After it, nothing until all are up.
        const ch = chordFor(ev.buttons);
        if (ch && ch !== g.chord) { g.chord = ch; g.acc = 0; if (s.mag) { s.mag = null; fvDraw(); } }
        const mode = ch ? fvTool(cfg.chords[ch]) : !g.chord && (ev.buttons & bit) ? own : null;
        if (mode && (dx || dy)) fvDrag(s, g, mode, dx, dy, ev);
        else if (!mode && s.mag) { s.mag = null; fvDraw(); }
      };
      const upf = (ev) => {
        cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', upf); cv.removeEventListener('pointercancel', upf);
        if (s.mag) { s.mag = null; fvDraw(); }
        if (g.turned && cfg.allToolsReturn === true) fvRotate(false);
        const m = cfg.radialModifier;
        if (ev.type === 'pointerup' && e.button === 2 && !closed && !g.far && !g.chord && cfg.radialMenu !== false && Date.now() - g.t0 <= cfg.radialMaxClickMs && (!m || ev[m + 'Key'])) {
          const r = cv.getBoundingClientRect(); fvMenu(ev.clientX - r.left, ev.clientY - r.top);
        }
      };
      cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', upf); cv.addEventListener('pointercancel', upf);
    });
    // The toolbar may have changed while the radiologist was in the viewer.
    w.addEventListener('focus', () => fvFooter()); cv.addEventListener('pointerenter', () => fvFooter());
    const barAt = (e) => { const s = st(); const r = bar.getBoundingClientRect(); fvShow(Math.round(Math.min(1, Math.max(0, (e.clientY - r.top) / Math.max(1, r.height))) * (s.ids.length - 1))); };
    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); try { bar.setPointerCapture(e.pointerId); } catch (er) {}
      barAt(e);
      const mv = (ev) => barAt(ev);
      const upf = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', upf); bar.removeEventListener('pointercancel', upf); };
      bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', upf); bar.addEventListener('pointercancel', upf);
    });
    doc.addEventListener('keydown', (e) => {
      const s = st(); const k = e.key;
      if (/^(Control|Shift|Alt|Meta)$/.test(k)) return;
      if (k === 'Escape' && fvMenuClose()) { e.preventDefault(); return; }
      if (cfg.freeRotate !== false && keyIs(e, cfg.rotateKey)) { if (!e.repeat) fvRotate(!s.rotOn); e.preventDefault(); return; }
      if (k === 'Escape' && s.rotOn) { fvRotate(false); e.preventDefault(); return; }
      if (!e.repeat && fvUserKey(e)) { e.preventDefault(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'ArrowUp' || k === 'PageUp' || k === 'ArrowLeft') fvShow(s.i - 1);
      else if (k === 'ArrowDown' || k === 'PageDown' || k === 'ArrowRight') fvShow(s.i + 1);
      else if (k === 'Home') fvShow(0);
      else if (k === 'End') fvShow(s.ids.length - 1);
      else if (k === 'r' || k === 'R') { s.zoom = 1; s.panX = 0; s.panY = 0; s.wl = null; s.invert = false; s.rot = 0; fvRebase(); fvDraw(); }
      else if (k === 'i' || k === 'I') { s.invert = !s.invert; fvRebase(); fvDraw(); }
      else if (k === 'Escape') { fvSavePos(); try { w.close(); } catch (er) {} }
      else return;
      e.preventDefault();
    });
    let rz = 0;
    w.addEventListener('resize', () => { fvDraw(); clearTimeout(rz); rz = setTimeout(fvSavePos, 800); });
    w.addEventListener('pagehide', fvSavePos);
    w.addEventListener('beforeunload', fvSavePos);
    // A move by hand fires no event: look every 2 s while the window is open (a one-off timer, not a shared job).
    const watch = () => { if (FV.win !== w || w.closed) return; fvSavePos(); setTimeout(watch, 2000); };
    setTimeout(watch, 2000);
    if (!FV.hooked) { FV.hooked = true; window.addEventListener('pagehide', () => { try { fvSavePos(); if (FV.win && !FV.win.closed) FV.win.close(); } catch (e) {} }); }
  }
  function fvSavePos() {
    const w = FV.win; if (!w || w.closed) return;
    try { const p = { x: w.screenX, y: w.screenY, w: w.outerWidth, h: w.outerHeight }; const o = cfg.swFloatPos || {}; if (p.w > 200 && (p.x !== o.x || p.y !== o.y || p.w !== o.w || p.h !== o.h)) { cfg.swFloatPos = p; save(); } } catch (e) {}
  }
  function fvDoc() { try { return FV.win && !FV.win.closed ? FV.win.document : null; } catch (e) { return null; } }
  function fvHeader() {
    const doc = fvDoc(); const s = FV.st; if (!doc || !s) return;
    const S = s.study;
    doc.getElementById('fd').innerHTML = S && S.dateText ? yearHtml(S.dateText, !S.current && !S.recent) : '';
    doc.getElementById('fn').innerHTML = (S ? esc((S.mod ? S.mod + ' \u00b7 ' : '') + (S.desc || 'Study')) + ' \u00b7 ' : '') + '<b>' + esc(s.desc) + '</b>';
    try { doc.title = (S && S.dateText ? S.dateText + ' \u00b7 ' : '') + s.desc + ' \u2014 Floating viewer'; } catch (e) {}
  }
  function fvInfo(busy) {
    const doc = fvDoc(); const s = FV.st; if (!doc || !s) return;
    const fi = doc.getElementById('fi');
    const wl = s.img ? fvWl(s) : null;
    fi.textContent = (s.i + 1) + ' / ' + s.ids.length + (wl && !s.img.color ? '   W ' + Math.round(wl.ww) + ' L ' + Math.round(wl.wc) : '') + (s.zoom !== 1 ? '   ' + Math.round(s.zoom * 100) + '%' : '');
    fi.classList.toggle('busy', !!busy);
    const bar = doc.getElementById('bar'), th = bar.firstChild, n = s.ids.length;
    bar.style.visibility = n > 1 ? '' : 'hidden';
    const h = Math.max(6, bar.clientHeight / Math.max(1, n));
    th.style.height = h + 'px'; th.style.top = (n > 1 ? (s.i / (n - 1)) * (bar.clientHeight - h) : 0) + 'px';
  }
  async function fvShow(i) {
    const s = FV.st; if (!s || !s.ids.length || !fvDoc()) return;
    i = Math.max(0, Math.min(s.ids.length - 1, i));
    s.i = i;
    const gen = s.gen, id = s.ids[i];
    fvInfo(true);
    const img = await fvLoad(id);
    if (FV.st !== s || s.gen !== gen || s.i !== i) return;   // moved on meanwhile
    const msg = fvDoc() && fvDoc().getElementById('msg');
    if (!img) { if (msg) msg.textContent = 'This image could not be loaded.'; fvInfo(false); return; }
    if (msg) msg.textContent = '';
    s.img = img;
    fvRebase(); fvDraw(); fvInfo(false);
    fvAhead(s, i);
  }
  async function fvLoad(id) {
    const s = FV.st;
    if (s.imgs.has(id)) return s.imgs.get(id);
    let img = null;
    try { img = await lgLoad(id, 'floating viewer', 'user'); } catch (e) { log('floating viewer: load failed: ' + (e && e.message || e)); }
    if (img && FV.st === s) {
      s.imgs.set(id, img);
      while (s.imgs.size > 24) { const k = [...s.imgs.keys()].find((x) => x !== s.ids[s.i]); s.imgs.delete(k); }   // keep only a handful; cornerstone's own cache holds the rest
    }
    return img;
  }
  // Load a few images ahead in the direction of travel (and one behind), a couple at a time.
  function fvAhead(s, i) {
    const dir = i >= (s.lastI == null ? i : s.lastI) ? 1 : -1; s.lastI = i;
    const want = []; for (let k = 1; k <= 6; k++) want.push(i + dir * k); want.push(i - dir);
    let n = 0;
    for (const j of want) {
      if (j < 0 || j >= s.ids.length) continue;
      const id = s.ids[j];
      try { const ic = cs().imageCache; if (ic && ic.getImageLoadObject && ic.getImageLoadObject(id)) continue; } catch (e) {}
      if (n++ >= 3) break;
      try { const p = lgLoad(id, 'floating read-ahead', 'bg'); if (!p) break; p.catch(() => {}); } catch (e) {}
    }
  }
  const fvFirst = (v) => { const x = Array.isArray(v) ? v[0] : v; const n = Number(String(x == null ? '' : x).split('\\')[0]); return isFinite(n) ? n : NaN; };
  function fvWl(s) {
    const im = s.img;
    const lo = Number(im.minPixelValue), hi = Number(im.maxPixelValue), sl = Number(im.slope) || 1, ic = Number(im.intercept) || 0;
    const range = isFinite(hi - lo) && hi > lo ? (hi - lo) * Math.abs(sl) : 1000;
    const k = Math.max(0.1, range / 1024);   // W/L per pixel dragged: the viewer's own W/L tool uses the same rule
    if (s.wl) return { ...s.wl, k };
    let ww = fvFirst(im.windowWidth), wc = fvFirst(im.windowCenter);
    if (!(ww > 0) || !isFinite(wc)) { ww = range || 1; wc = (isFinite(lo) ? lo * sl + ic : 0) + ww / 2; }
    return { ww, wc, k };
  }
  const fvImgInv = (im) => !!(im.invert || /MONOCHROME1/i.test(String(im.photometricInterpretation || '')));
  // Paint the image at its own size into an off-screen canvas, with the current W/L.
  function fvRebase() {
    const s = FV.st; const im = s && s.img; const doc = fvDoc(); if (!im || !doc) return;
    const wl = fvWl(s);
    const key = im.imageId + '|' + (im.color ? '' : Math.round(wl.ww * 100) + '/' + Math.round(wl.wc * 100)) + '|' + s.invert;
    if (s.baseKey === key && s.base) return;
    const W = im.columns || im.width, H = im.rows || im.height;
    let c = s.base; if (!c || c.width !== W || c.height !== H) { c = doc.createElement('canvas'); c.width = W; c.height = H; }
    const ctx = c.getContext('2d');
    let pd = null; try { pd = typeof im.getPixelData === 'function' ? im.getPixelData() : null; } catch (e) {}
    if (!pd) {
      const C = cs();
      try { if (typeof C.renderToCanvas === 'function') C.renderToCanvas(c, im); else if (typeof im.getCanvas === 'function') ctx.drawImage(im.getCanvas(), 0, 0); } catch (e) {}
      s.base = c; s.baseKey = key; return;
    }
    const out = ctx.createImageData(W, H), o = out.data, n = W * H;
    const inv = !!s.invert !== fvImgInv(im);
    if (im.color) {
      const step = pd.length >= n * 4 ? 4 : 3;
      for (let p = 0, q = 0; p < n; p++, q += step) { const r = pd[q], g = pd[q + 1], b = pd[q + 2]; const j = p * 4; o[j] = inv ? 255 - r : r; o[j + 1] = inv ? 255 - g : g; o[j + 2] = inv ? 255 - b : b; o[j + 3] = 255; }
    } else {
      const sl = Number(im.slope) || 1, icp = Number(im.intercept) || 0;
      let lo = Number(im.minPixelValue), hi = Number(im.maxPixelValue);
      if (!isFinite(lo) || !isFinite(hi) || hi < lo) { lo = Infinity; hi = -Infinity; for (let p = 0; p < n; p++) { const v = pd[p]; if (v < lo) lo = v; if (v > hi) hi = v; } }
      const span = hi - lo + 1;
      const lv = (sv) => { const mv = sv * sl + icp; let y = ((mv - (wl.wc - 0.5)) / (wl.ww - 1 || 1) + 0.5) * 255; y = y < 0 ? 0 : y > 255 ? 255 : y; return inv ? 255 - y : y; };
      if (span > 0 && span <= 1 << 20) {
        const lut = new Uint8ClampedArray(span); for (let v = 0; v < span; v++) lut[v] = lv(v + lo);
        for (let p = 0, j = 0; p < n; p++, j += 4) { const y = lut[pd[p] - lo] || 0; o[j] = o[j + 1] = o[j + 2] = y; o[j + 3] = 255; }
      } else for (let p = 0, j = 0; p < n; p++, j += 4) { const y = lv(pd[p]); o[j] = o[j + 1] = o[j + 2] = y; o[j + 3] = 255; }
    }
    ctx.putImageData(out, 0, 0);
    s.base = c; s.baseKey = key;
  }
  function fvDraw() {
    const s = FV.st; const doc = fvDoc(); if (!s || !doc) return;
    const cv = doc.getElementById('cv'), canvas = cv.querySelector('canvas');
    const dpr = FV.win.devicePixelRatio || 1;
    const cw = Math.max(1, Math.round(cv.clientWidth * dpr)), ch = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, ch);
    if (!s.base) { fvInfo(); return; }
    const im = s.img, W = s.base.width, H = s.base.height;
    const rs = Number(im.rowPixelSpacing) || 1, csp = Number(im.columnPixelSpacing) || 1, ay = rs / csp;   // non-square pixels
    const fit = Math.min(cw / W, ch / (H * ay));
    const z = fit * s.zoom;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(1, 0, 0, 1, cw / 2 + s.panX * dpr, ch / 2 + s.panY * dpr);
    if (s.rot) ctx.rotate(s.rot * Math.PI / 180);
    ctx.transform(z, 0, 0, z * ay, -(W * z) / 2, -(H * z * ay) / 2);
    ctx.drawImage(s.base, 0, 0);
    if (s.mag) {   // Mag tool: a square at twice the size under the pointer, while the button is held
      const mx = s.mag.x * dpr, my = s.mag.y * dpr, h = 100 * dpr, m = ctx.getTransform();
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.rect(mx - h, my - h, 2 * h, 2 * h); ctx.fillStyle = '#000'; ctx.fill(); ctx.clip();
      ctx.setTransform(2 * m.a, 2 * m.b, 2 * m.c, 2 * m.d, 2 * m.e - mx, 2 * m.f - my); ctx.drawImage(s.base, 0, 0);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.strokeStyle = '#8a8a8e'; ctx.lineWidth = 2 * dpr; ctx.strokeRect(mx - h, my - h, 2 * h, 2 * h); ctx.restore();
    }
    fvInfo();
  }
  try { PAGE.__panRevertFloat = (desc) => { const all = swStudies() || []; for (const s of all) for (const x of s.series || []) if (!desc || String(x.desc).toLowerCase().includes(String(desc).toLowerCase())) return fvOpen(x, s.key); return false; }; } catch (e) {}

  async function swLoadUi(series, idx) {
    if (!series || swBusy) return;
    const root = swFindRoot();
    if (!root || !(series.entry.__apDs || series.entry.isConnected)) { swRender(); swToast('The list changed, try again.'); return; }
    const panes = swPanes();
    if (idx == null) idx = swActiveIndex(panes);
    const doc = swDoc();
    const cell = doc && doc.querySelector('#map .cell[data-i="' + idx + '"]');
    swBusy = true;
    if (cell) cell.classList.add('loading');
    try { const ds = series.entry.__apDs; cmpPick(idx, ds ? [ds.displaySetInstanceUid, ds.seriesInstanceUid].filter(Boolean).map(String) : entryIds(series)); } catch (e) {}   // v4.19.2: loaded by hand
    let how = null;
    try { how = await swLoad(series.entry, idx); } catch (e) { log('series window load failed: ' + e.message); } finally { swBusy = false; }   // v3.86.0: never left "busy" by an error
    if (cell) {
      cell.classList.remove('loading');
      const cls = how ? 'done' : 'fail';
      cell.classList.add(cls); setTimeout(() => cell.classList.remove(cls), 700);
    }
    swToast(how ? series.desc + ' → pane ' + (idx + 1) : 'Already showing there, or it could not be loaded.');
    swMapRender();
  }


  // --- Layout picker in the series window ---------------------------------
  // Sets OnePacs's layout: OHIF's own layout call first, then its toolbar Layout
  // chooser (clicked out of sight) if that didn't work. The custom 2x2 (stacked
  // left, split right) is this script's own layout on top of a 2x2.
  function paneCountIs(n) { return swPanes().length === n; }
  function swQlayMark() {
    const doc = swDoc(); if (!doc) return;
    const n = (() => { try { return swPanes().length; } catch (e) { return 0; } })();
    for (const b of doc.querySelectorAll('#qlay button:not([data-g="c"])')) {
      const g = +b.dataset.g;
      b.classList.toggle('on', n === (g === 1 ? 2 : g === 8 ? 8 : 4) && !cfg.customLayout);
      const k = b.querySelector('kbd'); const h = g === 1 ? cfg.layout1Key : g === 8 ? null : cfg.layout4Key;
      if (k) { k.textContent = h && h.key ? keyName(h) : ''; k.style.display = h && h.key ? '' : 'none'; }
    }
    for (const cb of doc.querySelectorAll('#qlay button[data-g="c"]')) {
      cb.classList.toggle('on', !!cfg.customLayout);
      const k = cb.querySelector('kbd'), h = cfg.layoutHotkey;
      if (k) { k.textContent = h && h.key ? keyName(h) : ''; k.style.display = h && h.key ? '' : 'none'; }
    }
  }
  // Keep panes when the layout grows (1x2 -> 2x2): OnePacs re-hangs every pane on a
  // layout change. The series, slice, zoom and W/L of the panes that existed before
  // are put back; only the new panes keep what OnePacs chose.
  function layoutSnapshot() {
    const out = [];
    try {
      const O = pkg('OHIF'); const lm = O && O.viewerbase && O.viewerbase.layoutManager;
      const panes = swPanes();
      (lm && lm.viewportData || []).forEach((vd, i) => {
        if (!vd || !vd.displaySetInstanceUid) return;
        const el = panes[i];
        let idx = null, vp = null;
        try { const st = PAGE.cornerstoneTools.getToolState(el, 'stack'); idx = st && st.data && st.data[0] ? st.data[0].currentImageIdIndex : null; } catch (e) {}
        try { vp = cs().getViewport(el); vp = vp ? JSON.parse(JSON.stringify(vp)) : null; } catch (e) {}
        out[i] = { vd: Object.assign({}, vd), idx, vp };
      });
    } catch (e) {}
    return out;
  }
  async function layoutRestore(snap, n) {
    const O = pkg('OHIF'); const lm = O && O.viewerbase && O.viewerbase.layoutManager;
    if (!lm || !lm.viewportData) return 0;
    let put = 0;
    for (let i = 0; i < Math.min(snap.length, n); i++) {
      const s0 = snap[i]; if (!s0) continue;
      const now = lm.viewportData[i];
      if (now && now.displaySetInstanceUid === s0.vd.displaySetInstanceUid) continue;
      const vd = Object.assign({}, s0.vd, { viewportIndex: i });
      if (s0.idx != null) vd.currentImageIdIndex = s0.idx;
      try {
        if (typeof lm.rerenderViewportWithNewDisplaySet === 'function') lgSwap(lm, i, vd, 'layout restore', 'user');
        else { lm.viewportData[i] = vd; lm.updateViewports(); }
        put++;
      } catch (e) { log('layout: could not put pane ' + (i + 1) + ' back: ' + e.message); }
    }
    // Slice, zoom, pan and W/L once each pane shows its image again.
    await sleep(150);
    const panes = swPanes();
    for (let i = 0; i < Math.min(snap.length, n); i++) {
      const s0 = snap[i], el = panes[i]; if (!s0 || !el) continue;
      const ok = await waitFor(() => { try { const st = PAGE.cornerstoneTools.getToolState(el, 'stack'); return cs().getEnabledElement(el).image && st && st.data && st.data[0]; } catch (e) { return false; } }, 2500, 50);
      if (!ok) continue;
      try {
        const st = PAGE.cornerstoneTools.getToolState(el, 'stack').data[0];
        if (s0.idx != null && st.currentImageIdIndex !== s0.idx && st.imageIds && st.imageIds[s0.idx]) {
          const img = await lgLoad(st.imageIds[s0.idx], 'layout restore', 'user');
          st.currentImageIdIndex = s0.idx;
          cs().displayImage(el, img, cs().getViewport(el));
        }
        if (s0.vp) { const v = cs().getViewport(el); if (v) { v.scale = s0.vp.scale; v.translation = s0.vp.translation; if (s0.vp.voi) v.voi = s0.vp.voi; v.invert = s0.vp.invert; v.hflip = s0.vp.hflip; v.vflip = s0.vp.vflip; v.rotation = s0.vp.rotation; cs().setViewport(el, v); } }
      } catch (e) { log('layout: pane ' + (i + 1) + ' view not restored: ' + e.message); }
    }
    return put;
  }
  async function swSetLayout(rows, cols, custom, keep) {
    const n = rows * cols;
    const want = () => paneCountIs(n);
    const before = swPanes().length;
    const snap = keep !== false && cfg.keepPanesOnGrow !== false && n > before ? layoutSnapshot() : null;
    const setCustom = (on) => { if (!!cfg.customLayout !== on) toggleLayout(); };
    if (!want()) {
      let done = false;
      // 1. OHIF v1: layoutManager.layoutProps + updateViewports()
      try {
        const O = pkg('OHIF'); const lm = O && O.viewerbase && O.viewerbase.layoutManager;
        if (lm && typeof lm.updateViewports === 'function') {
          lm.layoutTemplateName = 'gridLayout';
          lm.layoutProps = { rows, columns: cols };
          lm.updateViewports();
          done = !!(await waitFor(want, 900, 30));
          if (done) log('layout set via OHIF');
        }
      } catch (e) { log('layout via OHIF failed: ' + e.message); }
      // 2. The toolbar's Layout chooser.
      if (!done) done = await swLayoutViaToolbar(rows, cols, want);
      if (!done) { swToast('Couldn’t change the layout. Use the viewer’s Layout button.'); return false; }
      if (snap && snap.length) {
        await sleep(120);   // let OnePacs finish hanging the new layout first
        const put = await layoutRestore(snap, before);
        log('layout grew ' + before + ' -> ' + n + ' panes: ' + put + ' pane(s) put back');
      }
    }
    setCustom(!!custom);
    setTimeout(() => swMapRender(true), 250);
    swToast(custom ? 'Layout: stacked left, split right' : 'Layout: ' + rows + ' × ' + cols);
    return true;
  }
  async function swLayoutViaToolbar(rows, cols, want) {
    const lbl = toolbarItem('Layout');
    const btn = lbl && (lbl.closest('.onepacsToolbarSectionButton, button, [role="button"]') || clickableAncestor(lbl));
    if (!btn) { log('Layout button not found'); return false; }
    const before = new Set(document.querySelectorAll('table'));
    const st = document.createElement('style');            // keep the chooser out of sight while we use it
    st.textContent = '.layoutChooser, [class*="layoutChooser"], [class*="layout-chooser"] { opacity: 0 !important; }';
    document.documentElement.appendChild(st);
    try {
      fireClick(btn);
      const grid = await waitFor(() => {
        for (const t of document.querySelectorAll('table')) {
          if (t.closest('[data-pan-revert-ui]')) continue;
          const trs = [...t.querySelectorAll('tr')];
          if (trs.length >= 2 && trs.every((tr) => tr.querySelectorAll('td').length >= 2) && (visible(t) || !before.has(t))) return trs;
        }
        // Not a table: a grid of equal cells (divs)
        return null;
      }, 800, 30);
      if (!grid || !grid[rows - 1] || !grid[rows - 1].querySelectorAll('td')[cols - 1]) { log('Layout chooser grid not found'); fireClick(btn); return false; }
      const td = grid[rows - 1].querySelectorAll('td')[cols - 1];
      td.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      td.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      fireClick(td);
      const ok = !!(await waitFor(want, 1200, 30));
      // Close the chooser if it is still open.
      await sleep(50);
      const still = grid[0].isConnected && visible(grid[0].closest('table'));
      if (still) fireClick(btn);
      if (ok) log('layout set via toolbar chooser');
      return ok;
    } finally { setTimeout(() => st.remove(), 150); }
  }
  function swLayoutPicker(doc, anchor) {
    const old = doc.getElementById('lp');
    if (old) { old.remove(); return; }
    const R = 4, C = 4;
    const lp = el(doc, 'div', null); lp.id = 'lp';
    lp.innerHTML = '<div class="lpt">Layout</div><div class="lpg"></div><div class="lps">1 × 1</div><div class="lpd" title="New studies of this modality open in the highlighted layout (⚙ › Hanging protocols)"></div>';
    const g = lp.querySelector('.lpg'), s = lp.querySelector('.lps');
    // v3.92: "Set CT default": the highlighted layout (it stays highlighted when the mouse leaves) becomes the layout new studies of this modality open in.
    const dflt = lp.querySelector('.lpd');
    let sel = null;
    let mod = '';
    try { const now = hpNow(); mod = now ? hpMainMod(now.mods) : ''; if (!mod) { const c = (swStudies() || []).find((x) => x.current); if (c) mod = hpMainMod(String(c.mod || '').split(/[^A-Z]+/)); } } catch (e) {}
    const selKey = () => (!sel ? '' : sel.split ? 'split' : sel.r + 'x' + sel.c);
    const dfltDraw = () => {
      if (!mod) { dflt.style.display = 'none'; return; }
      let now = '';
      try { const r = hpMatch(new Set([mod]), '', hpRules()); now = r.lay === 'off' ? '' : r.lay; } catch (e) {}
      const k = selKey();
      dflt.classList.toggle('same', !!k && k === now);
      dflt.textContent = !k ? '' : k === now ? '\u2713 ' + mod + ' default' : 'Set ' + mod + ' default';
      dflt.style.display = k ? '' : 'none';
    };
    dflt.addEventListener('click', () => { const k = selKey(); if (!k || dflt.classList.contains('same')) return; const msg = hpSetDefault(mod, k); if (msg) swToast(msg); dfltDraw(); });
    const panes = swPanes().length;
    for (let r = 1; r <= R; r++) for (let c = 1; c <= C; c++) {
      const cell = el(doc, 'div', null); cell.dataset.r = r; cell.dataset.c = c; g.appendChild(cell);
    }
    const mark = (r, c) => { for (const x of g.children) x.classList.toggle('on', +x.dataset.r <= r && +x.dataset.c <= c); s.textContent = r + ' × ' + c; sel = { r, c }; dfltDraw(); };
    g.addEventListener('mouseover', (e) => { const x = e.target.closest('[data-r]'); if (x) mark(+x.dataset.r, +x.dataset.c); });
    g.addEventListener('click', (e) => { const x = e.target.closest('[data-r]'); if (!x) return; lp.remove(); swSetLayout(+x.dataset.r, +x.dataset.c, false); });
    // v3.92: the Split (stacked left · split right) choice left this picker: it has its own button right of the map (key Q).
    // Show the current layout.
    const rs = swPanes().map(outerRect);
    const rows = new Set(rs.map((r) => Math.round(r.top / 8))).size, cols = new Set(rs.map((r) => Math.round(r.left / 8))).size;
    if (cfg.customLayout && panes === 4) mark(2, 2);
    else if (rs.length && rows * cols === rs.length) mark(rows, cols);
    doc.body.appendChild(lp);
    const a = anchor.getBoundingClientRect();
    lp.style.left = Math.max(8, Math.min(doc.documentElement.clientWidth - lp.offsetWidth - 8, a.left)) + 'px';
    lp.style.top = (a.bottom + 8) + 'px';
    const off = (e) => { if (!lp.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) { lp.remove(); doc.removeEventListener('pointerdown', off, true); } };
    doc.addEventListener('pointerdown', off, true);
  }

  // The window finds a reloaded viewer page (next study) by itself.
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.onepacsSeriesWindow !== 'hello' || !e.source || e.origin !== location.origin || !active) return;
    if (d.attached === SW_TOKEN && swWin) return;
    if (cfg.swOn === false) return;
    swAttach(e.source);
  });

  // Small ⧉ button on the toolbar's "Series" button.
  function swBadgeUpdate() {
    const b = swSeriesButton();
    if (!b || !cfg.swButton) { if (swBadge) { swBadge.remove(); swBadge = null; } return; }
    if (!swBadge) {
      swBadge = document.createElement('div');
      swBadge.textContent = '⧉';
      swBadge.style.cssText = UI_BASE + 'position:fixed;z-index:2147483646;width:16px;height:16px;line-height:15px;text-align:center;font:12px/15px system-ui,sans-serif;' +
        'border-radius:4px;border:1px solid #4aa3df;cursor:pointer;padding:0;';
      swBadge.addEventListener('pointerdown', (e) => e.stopPropagation(), true);
      swBadge.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (swDoc()) swClose(); else swOpen(); });
    }
    const on = !!swDoc();
    swBadge.title = on ? 'Series window is open — click to bring the list back into the viewer' : 'Open the Series list in its own window';
    swBadge.style.background = on ? '#4aa3df' : '#10202c';
    swBadge.style.color = on ? '#fff' : '#9cd';
    const r = b.getBoundingClientRect();
    swBadge.style.left = Math.round(r.right - 12) + 'px';
    swBadge.style.top = Math.round(r.top - 2) + 'px';
    mountUi(swBadge);
  }

  function activateSeriesWindow() {
    every(2000, 'series badge', swBadgeUpdate);
    swBadgeUpdate();
    // Bring the series window to the front whenever the viewer is clicked (so it
    // isn't left buried under the report). The viewer keeps the keyboard: focus is
    // handed straight back. ⚙ "Raise the series window…" turns it off.
    let lastRaise = 0;
    window.addEventListener('pointerup', (e) => {
      if (cfg.swRaise === false || !e.isTrusted || e.button !== 0 || !swWin || swWin.closed || radialEl) return;
      if (e.target && e.target.closest && e.target.closest('[data-pan-revert-ui]')) return;
      // v3.23.2: only clicks on an image raise the window. Raising moves focus away for a
      // moment, which closed OnePacs's Pan ▾ / Zoom ▾ tool lists as they opened.
      if (!isViewport(e.target) || paletteOpen()) return;
      const now = Date.now();
      if (now - lastRaise < 1200) return;
      lastRaise = now;
      setTimeout(() => {
        try { swWin.focus(); } catch (er) {}
        setTimeout(() => { try { window.focus(); } catch (er) {} }, 30);
        // v3.91.0: if the viewer did not get the keyboard back, ask once more (keys pressed meanwhile are passed on by the pop-out).
        setTimeout(() => { try { if (!document.hasFocus() && swWin && !swWin.closed) { window.focus(); krNote('viewer asked for the keyboard again after raising the series window'); } } catch (er) {} }, 250);
      }, 0);
    }, true);
  }



  // ---------------------------------------------------------------------------
  // Bigger "halo" for right-clicking annotations.
  //   OnePacs only shows its annotation menu ("Delete Length") when the right
  //   click lands almost exactly on the line. If a right click lands within
  //   annotationHaloPx of an annotation, the script moves that click onto the
  //   nearest point of the annotation, so OnePacs's own menu opens. A right DRAG
  //   (e.g. Zoom) near an annotation is passed through untouched.
  //   The measurement itself is only read, never changed.
  // ---------------------------------------------------------------------------
  const HALO_TOOLS = ['length', 'angle', 'simpleAngle', 'arrowAnnotate', 'ellipticalRoi', 'rectangleRoi', 'probe', 'freehand', 'freehandMouse', 'bidirectional', 'cobb', 'textMarker',
    'Length', 'Angle', 'ArrowAnnotate', 'EllipticalRoi', 'RectangleRoi', 'Probe', 'FreehandRoi', 'FreehandMouse', 'Bidirectional', 'CobbAngle', 'TextMarker'];
  let halo = null, haloReplaying = false, haloEatMenuUntil = 0;

  function segDist(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
    let t = L ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    return { d: Math.hypot(p.x - q.x, p.y - q.y), q };
  }
  // Nearest annotation outline to a screen point, in screen pixels.
  function nearestAnnotation(pane, x, y) {
    const ct = PAGE.cornerstoneTools, c = cs();
    if (!ct || !ct.getToolState || !c || !c.pixelToCanvas) return null;
    const canvas = pane.querySelector('canvas') || pane;
    const r = canvas.getBoundingClientRect();
    const sx = r.width / (canvas.width || r.width), sy = r.height / (canvas.height || r.height);
    const toScreen = (pt) => { const cp = c.pixelToCanvas(pane, pt); return { x: r.left + cp.x * sx, y: r.top + cp.y * sy }; };
    const p = { x, y };
    let best = null;
    const consider = (a, b) => { const s = segDist(p, a, b); if (!best || s.d < best.d) best = s; };
    for (const tool of HALO_TOOLS) {
      let st = null; try { st = ct.getToolState(pane, tool); } catch (e) {}
      if (!st || !st.data) continue;
      for (const d of st.data) {
        const h = d && d.handles;
        if (!h || d.visible === false) continue;
        const pts = (Array.isArray(h) ? h : Array.isArray(h.points) ? h.points : ['start', 'middle', 'end', 'perpendicularStart', 'perpendicularEnd'].map((k) => h[k])).filter((v) => v && typeof v.x === 'number');
        if (!pts.length) continue;
        const sp = pts.map(toScreen);
        if (/roi/i.test(tool) && !/freehand/i.test(tool) && sp.length >= 2) {
          // Ellipse / rectangle: the box outline.
          const [a, b] = sp, c1 = { x: a.x, y: b.y }, c2 = { x: b.x, y: a.y };
          consider(a, c2); consider(c2, b); consider(b, c1); consider(c1, a);
        } else if (sp.length === 1) consider(sp[0], sp[0]);
        else for (let i = 0; i < sp.length - 1; i++) consider(sp[i], sp[i + 1]);
        if (/freehand/i.test(tool) && sp.length > 2) consider(sp[sp.length - 1], sp[0]);
        if (!Array.isArray(h) && h.textBox && h.textBox.boundingBox) {
          const bb = d.handles.textBox.boundingBox;      // canvas coords
          const a = { x: r.left + bb.left * sx, y: r.top + bb.top * sy }, b = { x: a.x + bb.width * sx, y: a.y + bb.height * sy };
          if (x >= a.x && x <= b.x && y >= a.y && y <= b.y) best = { d: 0, q: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
        }
      }
    }
    return best;
  }
  function synthRight(target, x, y) {
    haloReplaying = true;
    try {
      const el = document.elementFromPoint(x, y) || target;
      const base = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, screenX: x + (window.screenX || 0), screenY: y + (window.screenY || 0), button: 2 };
      el.dispatchEvent(new PointerEvent('pointerdown', { ...base, buttons: 2, pointerType: 'mouse', isPrimary: true }));
      el.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 2 }));
      el.dispatchEvent(new PointerEvent('pointerup', { ...base, buttons: 0, pointerType: 'mouse', isPrimary: true }));
      el.dispatchEvent(new MouseEvent('mouseup', { ...base, buttons: 0 }));
      el.dispatchEvent(new MouseEvent('contextmenu', { ...base, buttons: 0 }));
    } finally { haloReplaying = false; }
  }
  function haloDown(e) {
    if (!e.isTrusted || haloReplaying) return;
    if (e.type === 'pointerdown') {
      halo = null;
      if (!cfg.enabled || !(cfg.annotationHaloPx > 0) || e.button !== 2 || e.buttons !== 2 || !isViewport(e.target)) return;
      const pane = paneOf(e.target);
      if (!pane) return;
      let n = null; try { n = nearestAnnotation(pane, e.clientX, e.clientY); } catch (er) { log('halo: ' + er.message); }
      if (!n || n.d > cfg.annotationHaloPx) return;
      halo = { x: e.clientX, y: e.clientY, target: e.target, snap: n.q, moved: false, dist: n.d };
    }
    // Not preventDefault on pointerdown: that would stop the browser from sending mousedown/mouseup.
    if (halo && !halo.moved) { if (e.type !== 'pointerdown') e.preventDefault(); e.stopImmediatePropagation(); }
  }
  function haloMove(e) {
    if (!halo || halo.moved || halo.done || !e.isTrusted) return;
    if (Math.hypot(e.clientX - halo.x, e.clientY - halo.y) <= cfg.radialMaxMovePx) return;
    // It's a right DRAG: give OnePacs the press we held back, then let it all through.
    halo.moved = true;
    haloReplaying = true;
    try {
      const base = { bubbles: true, cancelable: true, composed: true, clientX: halo.x, clientY: halo.y, button: 2, buttons: 2 };
      halo.target.dispatchEvent(new PointerEvent('pointerdown', { ...base, pointerType: 'mouse', isPrimary: true }));
      halo.target.dispatchEvent(new MouseEvent('mousedown', base));
    } finally { haloReplaying = false; }
  }
  function haloUp(e) {
    if (!halo || !e.isTrusted || e.button !== 2) return;
    if (halo.moved) { if (e.type === 'mouseup') halo = null; return; }
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.type === 'mouseup') { halo = null; return; }      // already handled at pointerup
    if (halo.done) return;
    halo.done = true;
    suppressMenuUntil = Date.now() + 600;
    haloEatMenuUntil = Date.now() + 400;          // Windows sends the real contextmenu after mouseup: keep it from OnePacs
    dbg('right click moved ' + Math.round(halo.dist) + 'px onto the annotation');
    synthRight(halo.target, halo.snap.x, halo.snap.y);
  }
  function haloContext(e) {
    if (!e.isTrusted || haloReplaying) return;
    if ((halo && !halo.moved) || Date.now() < haloEatMenuUntil) { haloEatMenuUntil = 0; e.preventDefault(); e.stopImmediatePropagation(); }
  }
  function activateHalo() {
    window.addEventListener('pointerdown', haloDown, true);
    window.addEventListener('mousedown', haloDown, true);
    window.addEventListener('pointermove', haloMove, true);
    window.addEventListener('mousemove', haloMove, true);
    window.addEventListener('pointerup', haloUp, true);
    window.addEventListener('mouseup', haloUp, true);
    window.addEventListener('contextmenu', haloContext, true);
  }


  // ---------------------------------------------------------------------------
  // Flip scroll direction for one series (reverse-scanned CTAs etc.).
  //   Toggled from the right-click ring ("⇅ Flip scroll") on the pane under the
  //   click. Applies to the mouse wheel and to Stack-tool drags in panes showing
  //   that study and plane only; everything else scrolls normally. Remembered per
  //   StudyInstanceUID + plane. OnePacs's Link follows image position, so linked
  //   panes stay in step.
  // ---------------------------------------------------------------------------
  // What gets flipped: every series of the same study in the same plane (all the
  // axials of a backwards CTA), not its sagittal/coronal reformats and not priors.
  function flipKeyOf(pane) {
    try {
      const ids = paneIds(pane);
      const img = cs().getEnabledElement(pane).image;
      if (!ids.study) return ids.series[0] || '';
      return flipKeyOfImage(img, ids.study);
    } catch (e) { return seriesKeyOf(pane); }
  }
  function flipKeyOfImage(img, study) {   // v4.20.0: also used by the floating viewer
    const md = cs().metaData;
    const ds = img.data && img.data.string ? img.data : null;
    let o = null;
    for (const t of ['imagePlaneModule', 'imagePlane']) {
      let pl = null; try { pl = md && md.get ? md.get(t, img.imageId) : null; } catch (e) {}
      if (pl && pl.rowCosines && pl.columnCosines) { o = [...pl.rowCosines, ...pl.columnCosines]; break; }
      if (pl && pl.imageOrientationPatient) { o = pl.imageOrientationPatient; break; }
    }
    if (!o) { const om = ohifMeta(img.imageId); if (om && om.iop) o = om.iop; }
    if (!o && ds && ds.string('x00200037')) o = ds.string('x00200037').split('\\').map(Number);
    if (typeof o === 'string') o = o.split('\\').map(Number);
    let plane = '*';
    if (o && o.length === 6 && [...o].every((v) => !isNaN(v))) {
      const [a, b, c, d, e2, f2] = [...o].map(Number);
      const n = [Math.abs(b * f2 - c * e2), Math.abs(c * d - a * f2), Math.abs(a * e2 - b * d)];   // normal = row x col
      plane = n[2] >= n[0] && n[2] >= n[1] ? 'ax' : n[0] >= n[1] ? 'sag' : 'cor';
    }
    return study + '|' + plane;
  }
  function isFlipped(pane) {
    if (!pane || !cfg.flipSeries) return false;
    const k = flipKeyOf(pane);
    return !!(k && cfg.flipSeries[k]);
  }
  function toggleFlip(pane) {
    const k = pane && flipKeyOf(pane);
    if (!k) { toast('Can’t tell which series this pane shows.', 2000); return; }
    toast(toggleFlipKey(k), 1800);
  }
  function toggleFlipKey(k) {   // v4.24.0: also the floating viewer's ring. Returns what to tell the user.
    const m = Object.assign({}, cfg.flipSeries || {});
    if (m[k]) delete m[k]; else m[k] = Date.now();
    const keys = Object.keys(m);
    if (keys.length > 300) keys.sort((a, b) => m[a] - m[b]).slice(0, keys.length - 300).forEach((x) => delete m[x]);
    cfg.flipSeries = m; save();
    const what = /\|ax$/.test(k) ? 'axial series of this study' : /\|sag$/.test(k) ? 'sagittal series of this study' : /\|cor$/.test(k) ? 'coronal series of this study' : 'series of this study';
    flipBadges();
    return m[k] ? '⇅ Scrolling reversed for all ' + what : 'Scrolling back to normal for all ' + what;
  }
  const stackIndex = (pane) => { try { return PAGE.cornerstoneTools.getToolState(pane, 'stack').data[0].currentImageIdIndex; } catch (e) { return null; } };
  let flipReplaying = false;
  function flipWheel(e) {
    if (!e.isTrusted || flipReplaying || !cfg.enabled || !e.deltaY) return;
    const pane = paneOf(e.target);
    if (!pane || !isFlipped(pane)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const i0 = stackIndex(pane);
    const ev = new WheelEvent('wheel', {
      bubbles: true, cancelable: true, composed: true, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
      deltaX: e.deltaX, deltaY: -e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey,
    });
    for (const [k, v] of [['wheelDelta', -e.wheelDelta], ['wheelDeltaY', -e.wheelDeltaY], ['wheelDeltaX', e.wheelDeltaX], ['detail', -e.detail]]) { try { Object.defineProperty(ev, k, { value: v }); } catch (er) {} }
    flipReplaying = true;
    try { e.target.dispatchEvent(ev); } finally { flipReplaying = false; }
    // If the viewer ignored the reversed wheel event, step the stack directly.
    const ct = PAGE.cornerstoneTools;
    if (i0 != null && stackIndex(pane) === i0 && ct && typeof ct.scroll === 'function') { try { ct.scroll(pane, e.deltaY > 0 ? -1 : 1); } catch (er) {} }
  }
  // Small "⇅ reversed" tag on panes whose series scrolls backwards. It sits on the image: an
  // approved exception to the never-cover-pixels rule (owner, 2026-12-17).
  const flipTags = new Map();
  function flipBadges() {
    const want = new Set(cfg.flipSeries && Object.keys(cfg.flipSeries).length ? bigPanes().filter(isFlipped) : []);
    for (const [p, tag] of flipTags) if (!want.has(p) || !p.isConnected) { tag.remove(); flipTags.delete(p); }
    for (const p of want) {
      let tag = flipTags.get(p);
      if (!tag) {
        tag = document.createElement('div');
        tag.textContent = '⇅ scroll reversed';
        tag.title = 'This series scrolls backwards (set from the right-click menu)';
        tag.style.cssText = UI_BASE + 'position:fixed;z-index:2147483640;padding:1px 7px;border:0;border-radius:9px;background:rgba(155,77,202,.85);color:#fff;font:600 10.5px/16px system-ui,sans-serif;pointer-events:none;';
        flipTags.set(p, tag);
      }
      const r = outerRect(p);
      tag.style.left = Math.round(r.left + r.width / 2 - 52) + 'px';
      tag.style.top = Math.round(r.top + 4) + 'px';
      mountUi(tag);
    }
  }
  function activateFlip() {
    window.addEventListener('wheel', flipWheel, { capture: true, passive: false });
    every(1500, 'flip badges', flipBadges);
  }

  // ---------------------------------------------------------------------------
  // Free rotate (v3.27): turn the image in one pane to any angle.
  //   Pick "Rotate" in the right-click ring (or press the Free rotate key, T by
  //   default). While it is on, a LEFT drag on an image turns that pane's image
  //   around its own center like a steering wheel. Shift = fixed steps
  //   (cfg.rotateSnapDeg); near 0/90/180/270 it sticks (cfg.rotateMagnet);
  //   double-click an image = back to 0°. It stops when another tool is picked
  //   (ring, toolbar, OnePacs tool key), with Esc, or the key again.
  //   Display only: it changes cornerstone's viewport.rotation, nothing else.
  //   OnePacs never sees the drag, so the tool on its left button stays as it was.
  // ---------------------------------------------------------------------------
  const ROT_TOOL = 'Rotate';
  const rot = { on: false, drag: null, label: '', styleEl: null };
  const ROT_ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/><path d="M9 12h6M12 9v6" stroke-width="1.4"/></svg>';
  const ROT_CURSOR = 'url("data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
    '<g stroke="#000" stroke-width="4.5"><path d="M23 14a9 9 0 1 1-2.64-6.36"/><path d="M23 5v5.5h-5.5"/></g>' +
    '<g stroke="#fff" stroke-width="2"><path d="M23 14a9 9 0 1 1-2.64-6.36"/><path d="M23 5v5.5h-5.5"/></g>' +
    '<circle cx="14" cy="14" r="1.6" fill="#fff" stroke="#000" stroke-width="1"/></svg>') + '") 14 14, alias';
  function rotIcon() {
    const s = document.createElement('span');
    s.innerHTML = ROT_ICON;
    s.style.cssText = 'display:block;width:24px;height:24px;margin:0 auto;pointer-events:none;';
    return s;
  }
  const normDeg = (d) => Math.round((((d % 360) + 360) % 360) * 10) / 10 % 360;
  function rotSnap(deg, shift) {
    if (shift) { const st = Math.max(1, +cfg.rotateSnapDeg || 15); return Math.round(deg / st) * st; }
    if (cfg.rotateMagnet) { const q = Math.round(deg / 90) * 90; if (Math.abs(deg - q) <= 3) return q; }
    return Math.round(deg * 10) / 10;
  }
  const degTxt = (d) => { const n = normDeg(d); const s = n > 180 ? n - 360 : n; return (Math.round(s * 10) / 10) + '°'; };
  function setRotateMode(on, why) {
    on = !!on && cfg.freeRotate !== false;
    if (rot.on === on) return;
    if (on) setCobbMode(false);
    rot.on = on; rot.drag = null;
    rot.label = on ? (readTool(0) || '') : '';
    if (!rot.styleEl) {
      rot.styleEl = document.createElement('style');
      rot.styleEl.textContent = 'html[data-prv-rotate] canvas:not([data-pan-revert-ui] *), html[data-prv-rotate] svg:not([data-pan-revert-ui] *) { cursor: ' + ROT_CURSOR + ' !important; }';
      (document.head || document.documentElement).appendChild(rot.styleEl);
    }
    if (on) document.documentElement.setAttribute('data-prv-rotate', '1');
    else document.documentElement.removeAttribute('data-prv-rotate');
    if (on) toast('⟳ Free rotate: drag on an image to turn it' + (cfg.rotateDblReset ? ', double-click = 0°' : '') + '.\nShift = ' + (+cfg.rotateSnapDeg || 15) + '° steps. Esc or any tool stops it.', 3500);
    else if (why) toast('Free rotate off' + (why === 'key' || why === 'ring' ? '' : ' (' + why + ')'), 1200);
    log('free rotate ' + (on ? 'on' : 'off') + (why ? ' (' + why + ')' : ''));
  }
  // Where the image's own center is on screen (it turns around that point).
  function rotPivot(pane) {
    const r = pane.getBoundingClientRect();
    try {
      const en = cs().getEnabledElement(pane);
      const cv = en.canvas, img = en.image;
      const p = cs().pixelToCanvas(pane, { x: img.width / 2, y: img.height / 2 });
      const cr = cv.getBoundingClientRect();
      if (cr.width && cv.width && isFinite(p.x) && isFinite(p.y)) return { x: cr.left + p.x * cr.width / cv.width, y: cr.top + p.y * cr.height / cv.height };
    } catch (e) {}
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  function rotApply(pane, deg) {
    try {
      const vp = cs().getViewport(pane);
      if (!vp) return false;
      vp.rotation = normDeg(deg);
      cs().setViewport(pane, vp);                       // display setting only
      return true;
    } catch (e) { return false; }
  }
  function rotStart(e) {
    const pane = paneOf(e.target);
    if (!pane) return false;
    let vp = null; try { vp = cs().getViewport(pane); } catch (er) {}
    if (!vp) return false;
    const pv = rotPivot(pane);
    rot.drag = { pane, pv, a0: Math.atan2(e.clientY - pv.y, e.clientX - pv.x), r0: +vp.rotation || 0, moved: false, x0: e.clientX, y0: e.clientY };
    return true;
  }
  const rotOwns = (e) => rot.on && e.isTrusted && cfg.enabled && isViewport(e.target) && !!paneOf(e.target);
  function rotMouseDown(e) {
    if (!rot.on || !e.isTrusted) return;
    if (rot.drag) { block(e); return; }
    if (e.button !== 0 || e.buttons !== 1 || !rotOwns(e)) return;   // right / middle presses stay with OnePacs
    if (rotStart(e)) block(e);
  }
  function rotMouseMove(e) {
    const d = rot.drag;
    if (!d || !e.isTrusted) return;
    block(e);
    if (!(e.buttons & 1)) { rot.drag = null; return; }
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 3) return;
    d.moved = true;
    const a = Math.atan2(e.clientY - d.pv.y, e.clientX - d.pv.x);
    const deg = rotSnap(d.r0 + (a - d.a0) * 180 / Math.PI, e.shiftKey);
    if (d.last !== deg && rotApply(d.pane, deg)) { d.last = deg; toast('⟳ ' + degTxt(deg), 900); }
  }
  function rotMouseUp(e) {
    if (!rot.drag || !e.isTrusted) return;
    block(e);
    if (e.button === 0) {
      const moved = rot.drag.moved; rot.drag = null;
      if (moved && cfg.allToolsReturn === true) setRotateMode(false, 'turned');   // v4.2.0: the left button was never taken from the default tool
    }
  }
  // Pointer events of our drags never reach OnePacs either (no preventDefault on them).
  function rotPointer(e) {
    if (!rot.on || !e.isTrusted) return;
    if (rot.drag || (e.type === 'pointerdown' && e.button === 0 && rotOwns(e))) block(e);
  }
  function rotClick(e) {
    if (!rotOwns(e) || e.button !== 0) return;
    block(e);                                           // no single/double-click actions from OnePacs (e.g. pane maximise) while rotating
    if (e.type === 'dblclick' && cfg.rotateDblReset) { const p = paneOf(e.target); if (p && rotApply(p, 0)) toast('⟳ 0°', 900); }
  }
  // Anything that picks another tool ends free rotate.
  function rotKey(e) {
    if (!e.isTrusted || capturingKey || isTyping(e.target)) return;
    if (keyIs(e, cfg.rotateKey)) {
      if (e.repeat) { block(e); return; }
      block(e);
      if (cfg.freeRotate === false) { toast('Free rotate is off in ⚙ settings.', 1800); return; }
      setRotateMode(!rot.on, 'key');
      return;
    }
    if (!rot.on) return;
    if (e.key === 'Escape') { setRotateMode(false, 'Esc'); return; }        // Esc still reaches OnePacs as usual
    for (const hk of Object.values(cfg.toolHotkeys || {})) if (hk && keyIs(e, Object.assign({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, hk))) { setRotateMode(false, 'tool key'); return; }
  }
  function rotToolbarDown(e) {
    if (!rot.on || !e.isTrusted || isViewport(e.target) || (e.target.closest && e.target.closest('[data-pan-revert-ui]'))) return;
    try { if (paletteOpen()) setTimeout(() => { if (rot.on && (readTool(0) || '') !== rot.label) setRotateMode(false, 'tool picked'); }, 400); } catch (er) {}
  }
  function rotWatch() { if (rot.on && !rot.drag) { const t = readTool(0) || ''; if (t && rot.label && t !== rot.label) setRotateMode(false, 'tool picked'); } }
  function rotateAll(deg) {
    let n = 0;
    for (const p of enabledEls()) if (rotApply(p, deg)) n++;
    return n;
  }

  // ---------------------------------------------------------------------------
  // Cobb angle (v3.87.0): draw lines on an image, read the angle between them.
  //   Pick "Cobb" in the right-click ring, or press the Cobb key (cfg.cobbKey).
  //   While it is on, a LEFT drag on an image draws a line (click, move, click
  //   works too). The second line shows the angle between the two, and it follows
  //   while the line is drawn. cfg.cobbAfter 'chain': the tool stays on and every
  //   further line is measured against the one before (three lines = two curves);
  //   Esc, the key again, a double-click or any other tool ends it. 'default': one
  //   measurement, then the mouse is back on the usual tool.
  //   Line ends can be dragged at any time. A right click on a line offers
  //   "Delete Cobb angle"; Delete does the same for the line under the mouse.
  //   A DISPLAY AID ONLY. The lines belong to this viewer window: they are not
  //   saved to the study, not sent anywhere and gone when the window closes.
  //   The radiologist places the lines and checks the number.
  //   OnePacs never sees the drags, so the tool on its left button stays as it was.
  // ---------------------------------------------------------------------------
  const COBB_TOOL = 'Cobb';
  const COBB = { on: false, items: new Map(), draft: null, drag: null, hover: null, label: '', hooked: new WeakSet(), styleEl: null, menu: null, eatClick: 0, hoverAt: 0, seq: 1 };
  const COBB_ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 5l18 4M3 19l18-4"/><path d="M18 9.5v5" stroke-width="1.4" stroke-dasharray="1.5 2.5"/></svg>';
  function cobbIcon() {
    const s = document.createElement('span');
    s.innerHTML = COBB_ICON;
    s.style.cssText = 'display:block;width:24px;height:24px;margin:0 auto;pointer-events:none;';
    return s;
  }
  // Angle between two lines (image pixels; sx / sy = size of one pixel across / down, 1 and 1 when unknown).
  // "deg" is the narrow angle between the lines (0-90). One exception, for curves past 90 degrees: when the
  // lines are stacked so that the link between their middles runs inside the narrow angle, and that angle
  // is 45 or more, "deg" is the wide angle and "other" the narrow one (shown in brackets).
  function cobbCalc(a, b, sx, sy) {
    const ax = (a.x2 - a.x1) * sx, ay = (a.y2 - a.y1) * sy, bx = (b.x2 - b.x1) * sx, by = (b.y2 - b.y1) * sy;
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (!(la > 0 && lb > 0)) return null;
    const acute = Math.acos(Math.min(1, Math.abs(ax * bx + ay * by) / (la * lb))) * 180 / Math.PI;
    const mx = ((b.x1 + b.x2) - (a.x1 + a.x2)) / 2 * sx, my = ((b.y1 + b.y2) - (a.y1 + a.y2)) / 2 * sy;
    let wide = false;
    if (acute >= 45 && Math.hypot(mx, my) > 0) {
      const s1 = Math.sign(mx * ay - my * ax) || 1, s2 = Math.sign(mx * by - my * bx) || 1;   // point both lines to the same side of the link
      wide = s1 * s2 * (ax * bx + ay * by) < 0;
    }
    return { acute, deg: wide ? 180 - acute : acute, other: wide ? acute : null };
  }
  const cobbText = (r) => 'Cobb ' + r.deg.toFixed(1) + '°' + (r.other != null ? ' (' + r.other.toFixed(1) + '°)' : '');
  // Canvas, image id, canvas-per-screen scale and pixel size of a pane (null while it shows no image).
  function cobbPane(pane) {
    try {
      const en = cs().getEnabledElement(pane), cv = en && en.canvas, img = en && en.image;
      if (!cv || !img) return null;
      const r = cv.getBoundingClientRect();
      if (!r.width || !r.height) return null;
      const sq = !(+img.columnPixelSpacing > 0 && +img.rowPixelSpacing > 0);
      return { cv, r, id: String(img.imageId || ''), k: (cv.width || r.width) / r.width, ky: (cv.height || r.height) / r.height, sx: sq ? 1 : +img.columnPixelSpacing, sy: sq ? 1 : +img.rowPixelSpacing };
    } catch (e) { return null; }
  }
  const cobbToC = (pane) => (p) => cs().pixelToCanvas(pane, p);
  // A mouse position as a canvas point and an image point of that pane.
  function cobbPos(pane, e, clamp) {
    const P = cobbPane(pane);
    if (!P) return null;
    let x = (e.clientX - P.r.left) * P.k, y = (e.clientY - P.r.top) * P.ky;
    if (clamp) { x = Math.max(0, Math.min(P.cv.width, x)); y = Math.max(0, Math.min(P.cv.height, y)); }
    let i = null; try { i = cs().canvasToPixel(pane, { x, y }); } catch (er) {}
    if (!i || !isFinite(i.x) || !isFinite(i.y)) return null;
    return { pane, id: P.id, c: { x, y }, i: { x: i.x, y: i.y }, k: P.k, P };
  }
  function cobbAt(e) {
    if (!isViewport(e.target)) return null;
    const pane = paneOf(e.target);
    return pane ? cobbPos(pane, e) : null;
  }
  const cobbList = (id) => COBB.items.get(id) || [];
  // What is under canvas point p: a line end (part 'h') or a line (part 'body').
  function cobbHit(items, toC, p, k) {
    let best = null;
    for (const it of items) it.l.forEach((ln, li) => {
      const a = toC({ x: ln.x1, y: ln.y1 }), b = toC({ x: ln.x2, y: ln.y2 });
      [a, b].forEach((q, end) => { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d <= 9 * k && (!best || best.part !== 'h' || d < best.d)) best = { it, li, end, part: 'h', d }; });
      if (!best || best.part !== 'h') { const d = segDist(p, a, b).d; if (d <= 6 * k && (!best || d < best.d)) best = { it, li, part: 'body', d }; }
    });
    return best;
  }
  // The two line ends that face each other on the side where the lines converge.
  function cobbNearEnds(A, B) {
    const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
    const straight = d(A[0], B[0]) + d(A[1], B[1]) <= d(A[0], B[1]) + d(A[1], B[0]);
    const pairs = straight ? [[A[0], B[0]], [A[1], B[1]]] : [[A[0], B[1]], [A[1], B[0]]];
    return d(pairs[0][0], pairs[0][1]) <= d(pairs[1][0], pairs[1][1]) ? pairs[0] : pairs[1];
  }
  // One or two lines, and for two the pairing and the number. Everything in canvas pixels; o.k scales
  // widths and text when the canvas has more pixels than the screen.
  function cobbDrawItem(ctx, toC, lines, o) {
    const S = lines.map((ln) => [toC({ x: ln.x1, y: ln.y1 }), toC({ x: ln.x2, y: ln.y2 })]);
    const k = o.k || 1;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = o.color; ctx.fillStyle = o.color;
    ctx.shadowColor = 'rgba(0,0,0,.9)'; ctx.shadowBlur = 2.5 * k;
    ctx.lineWidth = 1.6 * k;
    for (const s of S) { ctx.beginPath(); ctx.moveTo(s[0].x, s[0].y); ctx.lineTo(s[1].x, s[1].y); ctx.stroke(); }
    if (o.handles) { ctx.lineWidth = 1.3 * k; for (const s of S) for (const q of s) { ctx.beginPath(); ctx.arc(q.x, q.y, 4.5 * k, 0, 7); ctx.stroke(); } }
    const r = S.length === 2 ? cobbCalc(lines[0], lines[1], o.sx || 1, o.sy || 1) : null;
    const rec = o.rec;                                      // where the dashed lines and the number were drawn, for the right-click menu
    if (rec) { rec.segs = []; rec.box = null; }
    const dash = (p, q) => { ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); if (rec) rec.segs.push([p, q]); };
    if (r) {
      const [ea, eb] = cobbNearEnds(S[0], S[1]);
      const cen = { x: (S[0][0].x + S[0][1].x + S[1][0].x + S[1][1].x) / 4, y: (S[0][0].y + S[0][1].y + S[1][0].y + S[1][1].y) / 4 };
      let at = null, gapTxt = 10;                          // where the number goes, and how far from that point
      ctx.lineWidth = 1.1 * k; ctx.setLineDash([4 * k, 4 * k]);
      if (o.look === 'link') {
        dash(ea, eb);
        at = { x: (ea.x + eb.x) / 2, y: (ea.y + eb.y) / 2 };
      } else if (o.look === 'none') at = { x: eb.x, y: eb.y };
      else {
        // Classic drawing: a perpendicular from each facing end, toward the other line. They cross at the same angle.
        const nrm = (s, toward) => { let nx = -(s[1].y - s[0].y), ny = s[1].x - s[0].x; const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L; return nx * toward.x + ny * toward.y < 0 ? { x: -nx, y: -ny } : { x: nx, y: ny }; };
        const na = nrm(S[0], { x: eb.x - ea.x, y: eb.y - ea.y }), nb = nrm(S[1], { x: ea.x - eb.x, y: ea.y - eb.y });
        const den = na.x * nb.y - na.y * nb.x, gap = Math.hypot(eb.x - ea.x, eb.y - ea.y);
        let X = null;
        if (Math.abs(den) > 1e-4) { const t = ((eb.x - ea.x) * nb.y - (eb.y - ea.y) * nb.x) / den, u = ((eb.x - ea.x) * na.y - (eb.y - ea.y) * na.x) / den; if (t > 0 && u > 0 && t < gap * 3 && u < gap * 3) X = { x: ea.x + na.x * t, y: ea.y + na.y * t }; }
        if (X) {
          const ext = 12 * k;                               // a little past the crossing, so the angle itself shows
          dash(ea, { x: X.x + na.x * ext, y: X.y + na.y * ext });
          dash(eb, { x: X.x + nb.x * ext, y: X.y + nb.y * ext });
          ctx.setLineDash([]);
          const a0 = r.other != null ? Math.atan2(-na.y, -na.x) : Math.atan2(na.y, na.x), a1 = Math.atan2(-nb.y, -nb.x);
          let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
          ctx.beginPath(); ctx.arc(X.x, X.y, 9 * k, a0, a0 + da, da < 0); ctx.stroke();
          at = X; gapTxt = 16;
        } else {
          // Nearly parallel lines: the perpendiculars cross far away, so only their first part is drawn.
          for (const [e, n] of [[ea, na], [eb, nb]]) dash(e, { x: e.x + n.x * gap * 0.45, y: e.y + n.y * gap * 0.45 });
          at = { x: (ea.x + eb.x) / 2, y: (ea.y + eb.y) / 2 };
        }
      }
      ctx.setLineDash([]);
      let ox = at.x - cen.x, oy = at.y - cen.y; const L = Math.hypot(ox, oy) || 1; ox /= L; oy /= L;
      const right = ox >= 0, txt = cobbText(r);
      ctx.font = '600 ' + Math.round(13 * k) + 'px system-ui, -apple-system, "Segoe UI", Arial, sans-serif';
      ctx.textAlign = right ? 'left' : 'right'; ctx.textBaseline = 'middle';
      const tx = at.x + (right ? gapTxt : -gapTxt) * k, ty = at.y + oy * 6 * k;
      ctx.shadowColor = 'transparent'; ctx.lineWidth = 2.5 * k; ctx.strokeStyle = 'rgba(0,0,0,.8)';
      ctx.strokeText(txt, tx, ty); ctx.fillText(txt, tx, ty);
      if (rec) { const w = ctx.measureText(txt).width; rec.box = { x0: right ? tx : tx - w, x1: right ? tx + w : tx, y0: ty - 9 * k, y1: ty + 9 * k }; }
    }
    ctx.restore();
    return r;
  }
  // Runs right after OnePacs has drawn a pane (cornerstone's "image rendered").
  function cobbRendered(el, det) {
    if (!cfg.enabled || cfg.cobbTool === false || !det || !det.canvasContext) return;
    let d = COBB.draft && COBB.draft.pane === el ? COBB.draft : null;
    if (!COBB.items.size && !d) return;
    const P = cobbPane(el);
    if (!P) return;
    if (d && d.id !== P.id) { COBB.draft = null; d = null; }          // the pane moved on to another image: the unfinished pair is dropped
    const list = COBB.items.get(P.id);
    if (!(list && list.length) && !d) return;
    const ctx = det.canvasContext, toC = cobbToC(el);
    const o = { color: cfg.colorCobb || '#4dd2ff', look: cfg.cobbLook || 'perp', k: P.k, sx: P.sx, sy: P.sy };
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const it of list || []) {
        const hot = (COBB.hover && COBB.hover.it === it) || (COBB.drag && COBB.drag.it === it);
        cobbDrawItem(ctx, toC, it.l, Object.assign({ handles: COBB.on || hot, rec: it.g || (it.g = {}) }, o));
      }
      if (d) { const l = []; if (d.l0) l.push(d.l0); if (d.cur) l.push(d.cur); if (l.length) cobbDrawItem(ctx, toC, l, Object.assign({ handles: true }, o)); }
    } finally { ctx.restore(); }
  }
  function cobbHookPane(el) {
    if (!el || COBB.hooked.has(el) || !cs()) return;
    COBB.hooked.add(el);
    const ev = (cs().EVENTS && cs().EVENTS.IMAGE_RENDERED) || 'cornerstoneimagerendered';
    el.addEventListener(ev, (e) => { try { cobbRendered(el, e.detail); } catch (er) {} });
  }
  function cobbRedraw(pane) { try { if (pane && pane.isConnected) { cobbHookPane(pane); cs().updateImage(pane); } } catch (e) {} }
  function cobbRedrawAll() { for (const el of enabledEls()) cobbRedraw(el); }
  function cobbCursor() {
    const h = COBB.hover, g = COBB.drag;
    const v = g && (g.kind === 'handle' || g.kind === 'body') ? 'grabbing' : h && h.part === 'h' ? 'grab' : COBB.on ? (h && !(COBB.draft && COBB.draft.l0) ? 'move' : 'on') : '';
    if (!COBB.styleEl) {
      const sel = (a) => 'html[data-prv-cobb="' + a + '"] canvas:not([data-pan-revert-ui] *), html[data-prv-cobb="' + a + '"] svg:not([data-pan-revert-ui] *)';
      COBB.styleEl = document.createElement('style');
      COBB.styleEl.textContent = sel('on') + ' { cursor: crosshair !important; } ' + sel('grab') + ' { cursor: grab !important; } ' + sel('grabbing') + ' { cursor: grabbing !important; } ' + sel('move') + ' { cursor: move !important; }';
      (document.head || document.documentElement).appendChild(COBB.styleEl);
    }
    if (v) document.documentElement.setAttribute('data-prv-cobb', v);
    else document.documentElement.removeAttribute('data-prv-cobb');
  }
  const cobbChained = (d) => !!(d && d.l0 && cobbList(d.id).some((it) => it.l.includes(d.l0)));
  function setCobbMode(on, why) {
    on = !!on && cfg.cobbTool !== false && cfg.enabled !== false;
    if (COBB.on === on) return;
    if (on) setRotateMode(false);
    const d = COBB.draft;
    COBB.on = on; COBB.drag = null; COBB.draft = null;
    COBB.label = on ? (readTool(0) || '') : '';
    cobbCursor();
    if (on) {
      for (const el of enabledEls()) cobbHookPane(el);
      toast('Cobb angle: draw a line along each endplate (drag, or click, move, click).\n' +
        (cfg.cobbAfter === 'default' || cfg.allToolsReturn === true ? 'Esc cancels.' : 'Every further line is measured against the one before.\nEsc or a double-click ends it.'), 3800);
    } else if (why && why !== 'measured') {
      const cut = d && (d.cur || (d.l0 && !cobbChained(d)));
      toast((cut ? 'Cobb cancelled' : 'Cobb off') + (why === 'key' || why === 'ring' || why === 'Esc' || why === 'done' ? '' : ' (' + why + ')'), 1200);
    }
    cobbRedrawAll();
    log('cobb ' + (on ? 'on' : 'off') + (why ? ' (' + why + ')' : ''));
  }
  function cobbScreenLen(pane, ln) {
    try { const P = cobbPane(pane), a = cs().pixelToCanvas(pane, { x: ln.x1, y: ln.y1 }), b = cs().pixelToCanvas(pane, { x: ln.x2, y: ln.y2 }); return Math.hypot(a.x - b.x, a.y - b.y) / ((P && P.k) || 1); } catch (e) { return 0; }
  }
  // The line being drawn is finished (mouse released, or the second click).
  function cobbFinishLine() {
    const d = COBB.draft;
    if (!d || !d.cur) return;
    const line = d.cur; d.cur = null; d.mode = '';
    if (cobbScreenLen(d.pane, line) < 10) {              // a click with no line: a double-click
      if (cobbChained(d)) { setCobbMode(false, 'done'); return; }
      if (!d.l0) COBB.draft = null;
      cobbRedraw(d.pane); return;
    }
    if (!d.l0) { d.l0 = line; cobbRedraw(d.pane); return; }
    const it = { n: COBB.seq++, l: [d.l0, line] };
    COBB.items.set(d.id, cobbList(d.id).concat([it]));
    if (cfg.cobbAfter === 'default' || cfg.allToolsReturn === true) { COBB.draft = null; setCobbMode(false, 'measured'); }
    else { COBB.draft = { pane: d.pane, id: d.id, l0: line }; cobbRedraw(d.pane); }
  }
  function cobbRemove(id, it) {
    const list = cobbList(id).filter((x) => x !== it);
    if (list.length) COBB.items.set(id, list); else COBB.items.delete(id);
    if (COBB.hover && COBB.hover.it === it) COBB.hover = null;
    cobbCursor(); cobbRedrawAll();
  }
  function cobbClearAll() {
    const n = [...COBB.items.values()].reduce((s, l) => s + l.length, 0);
    COBB.items.clear(); COBB.draft = null; COBB.hover = null;
    cobbCursor(); cobbRedrawAll();
    return n;
  }
  // Does this left press belong to the Cobb tool? (asked at pointerdown and again at mousedown)
  function cobbWants(at) {
    if (!at || cfg.cobbTool === false || !cfg.enabled) return null;
    const d = COBB.draft;
    if (d && d.cur && d.mode === 'rubber') return { kind: 'rubber' };
    const hit = COBB.items.size ? cobbHit(cobbList(at.id), cobbToC(at.pane), at.c, at.k) : null;
    if (hit && hit.part === 'h') return { kind: 'handle', hit };       // a line end can be dragged with any tool
    if (!COBB.on) return null;
    if (hit && !(d && d.l0)) return { kind: 'body', hit };
    return { kind: 'line' };
  }
  function cobbMouseDown(e) {
    if (!e.isTrusted || cfg.cobbTool === false) return;
    if (COBB.drag) { block(e); return; }
    if (e.button !== 0 || e.buttons !== 1) return;                     // right / middle presses stay with OnePacs and the ring
    const at = cobbAt(e), w = cobbWants(at);
    if (!w) return;
    block(e);
    let d = COBB.draft;
    if (w.kind === 'rubber') {
      COBB.drag = { kind: 'wait', pane: d.pane };
      if (at.pane !== d.pane || at.id !== d.id) { d.cur = null; if (!d.l0) COBB.draft = null; cobbRedraw(d.pane); return; }   // clicked another image: that line is dropped
      d.cur.x2 = at.i.x; d.cur.y2 = at.i.y;
      cobbFinishLine(); return;
    }
    if (w.kind === 'handle') { COBB.drag = { kind: 'handle', pane: at.pane, id: at.id, it: w.hit.it, li: w.hit.li, end: w.hit.end }; cobbCursor(); return; }
    if (w.kind === 'body') { COBB.drag = { kind: 'body', pane: at.pane, id: at.id, it: w.hit.it, li: w.hit.li, from: at.i, orig: Object.assign({}, w.hit.it.l[w.hit.li]), sx: e.clientX, sy: e.clientY, moved: false }; return; }
    if (d && (d.pane !== at.pane || d.id !== at.id)) { const old = d.pane; COBB.draft = d = null; cobbRedraw(old); }           // a line on another image starts a new pair there
    if (!d) d = COBB.draft = { pane: at.pane, id: at.id, l0: null };
    d.cur = { x1: at.i.x, y1: at.i.y, x2: at.i.x, y2: at.i.y }; d.mode = 'drag'; d.sx = e.clientX; d.sy = e.clientY;
    COBB.drag = { kind: 'draw', pane: at.pane };
    cobbRedraw(at.pane);
  }
  function cobbEndDrag(e) {
    const g = COBB.drag, d = COBB.draft;
    COBB.drag = null; COBB.eatClick = Date.now() + 350;
    if (g.kind === 'draw' && d && d.cur) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) >= 6) cobbFinishLine();
      else d.mode = 'rubber';                                          // a click: the line follows the mouse until the next click
    } else if (g.kind === 'body' && !g.moved && COBB.on && !(d && d.l0)) {
      COBB.draft = { pane: g.pane, id: g.id, l0: g.it.l[g.li] };       // a click on a line: it becomes the first line of a new pair
      toast('Cobb: that line is the first of a new pair. Draw the next line.', 2000);
    }
    cobbCursor();
    if (g.kind === 'handle' || g.kind === 'body') cobbRedrawAll(); else cobbRedraw(g.pane);
  }
  function cobbMouseMove(e) {
    if (!e.isTrusted) return;
    const g = COBB.drag, d = COBB.draft;
    if (g) {
      block(e);
      if (!(e.buttons & 1)) { cobbEndDrag(e); return; }               // the release happened outside the window
      if (g.kind === 'wait') return;
      const at = cobbPos(g.pane, e, g.kind !== 'body');
      if (!at) return;
      if (g.kind === 'draw' && d && d.cur) { d.cur.x2 = at.i.x; d.cur.y2 = at.i.y; }
      else if (g.kind === 'handle') { const ln = g.it.l[g.li]; if (g.end) { ln.x2 = at.i.x; ln.y2 = at.i.y; } else { ln.x1 = at.i.x; ln.y1 = at.i.y; } }
      else if (g.kind === 'body') {
        if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 4) return;
        g.moved = true;
        const ln = g.it.l[g.li], dx = at.i.x - g.from.x, dy = at.i.y - g.from.y;
        ln.x1 = g.orig.x1 + dx; ln.y1 = g.orig.y1 + dy; ln.x2 = g.orig.x2 + dx; ln.y2 = g.orig.y2 + dy;
      }
      cobbRedraw(g.pane); return;
    }
    if (d && d.cur && d.mode === 'rubber') {                           // between the two clicks of a clicked line
      const at = cobbPos(d.pane, e, true);
      if (at) { d.cur.x2 = at.i.x; d.cur.y2 = at.i.y; cobbRedraw(d.pane); }
      return;
    }
    if (!COBB.items.size || cfg.cobbTool === false || !cfg.enabled) { if (COBB.hover) { COBB.hover = null; cobbCursor(); } return; }
    if (e.buttons) return;
    const now = Date.now();
    if (now - COBB.hoverAt < 30) return;
    COBB.hoverAt = now;
    const at = cobbAt(e), was = COBB.hover;
    const h = at ? cobbHit(cobbList(at.id), cobbToC(at.pane), at.c, at.k) : null;
    COBB.hover = h ? Object.assign({ pane: at.pane, id: at.id }, h) : null;
    if ((was && was.it) !== (h && h.it) || (was && was.part) !== (h && h.part)) {
      cobbCursor();
      if (!COBB.on && (was && was.it) !== (h && h.it)) { if (was) cobbRedraw(was.pane); if (h) cobbRedraw(at.pane); }   // show / hide the grab circles
    }
  }
  function cobbMouseUp(e) {
    if (!COBB.drag || !e.isTrusted) return;
    block(e);
    if (e.button === 0) cobbEndDrag(e);
  }
  // Pointer events of our presses never reach OnePacs either (no preventDefault on them).
  function cobbPointer(e) {
    if (!e.isTrusted || cfg.cobbTool === false) return;
    if (COBB.menu && e.type === 'pointerdown' && !(e.target.closest && e.target.closest('[data-prv-cobb-menu]'))) cobbCloseMenu();
    if (COBB.drag) { block(e); return; }
    if (e.type === 'pointerdown' && e.button === 0 && e.buttons === 1 && cobbWants(cobbAt(e))) block(e);
  }
  function cobbClick(e) {
    if (!e.isTrusted || e.button !== 0 || !isViewport(e.target)) return;
    if (Date.now() < COBB.eatClick || (COBB.on && cfg.enabled && paneOf(e.target))) block(e);   // no single / double-click actions from OnePacs (pane maximise) while measuring
  }
  function cobbKey(e) {
    if (!e.isTrusted || capturingKey || isTyping(e.target) || !cfg.enabled) return;
    if (COBB.menu && e.key === 'Escape') { cobbCloseMenu(); block(e); return; }
    if (keyIs(e, cfg.cobbKey)) {
      if (!COBB.on && opKeyYield('cobbKey', 'Cobb')) return;           // also one of the user's OnePacs keys, not sorted out in ⚙ yet: OnePacs keeps it
      block(e);
      if (e.repeat) return;
      if (cfg.cobbTool === false) { toast('The Cobb angle tool is off in ⚙ settings.', 1800); return; }
      setCobbMode(!COBB.on, 'key');
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && COBB.hover && !COBB.drag && cfg.cobbTool !== false) { block(e); cobbRemove(COBB.hover.id, COBB.hover.it); return; }
    if (!COBB.on) return;
    if (e.key === 'Escape') { block(e); setCobbMode(false, 'Esc'); return; }   // this Esc only ends Cobb (it does not reach OnePacs's "Default Toolset")
    for (const hk of Object.values(cfg.toolHotkeys || {})) if (hk && keyIs(e, Object.assign({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, hk))) { setCobbMode(false, 'tool key'); return; }
  }
  function cobbWatch() {
    if (!COBB.on && !COBB.items.size) return;
    for (const el of enabledEls()) if (!COBB.hooked.has(el)) { cobbHookPane(el); const P = cobbPane(el); if (P && COBB.items.has(P.id)) cobbRedraw(el); }   // a pane made by a layout change
    if (!COBB.on || COBB.drag) return;
    const d = COBB.draft;
    if (d && !d.pane.isConnected) COBB.draft = null;
    const t = readTool(0) || '';
    if (t && COBB.label && t !== COBB.label) setCobbMode(false, 'tool picked');
  }
  // Right click on a Cobb line: a small menu of our own instead of the ring.
  function cobbCloseMenu() { if (COBB.menu) { COBB.menu.remove(); COBB.menu = null; } }
  function cobbMenuAt(x, y, target) {
    if (cfg.cobbTool === false || !cfg.enabled) return false;
    // A right click while a line is still following the mouse drops that unfinished line.
    const d = COBB.draft;
    let dropped = false;
    if (d && d.cur && d.mode === 'rubber') { d.cur = null; d.mode = ''; if (!d.l0) COBB.draft = null; cobbRedraw(d.pane); cobbCursor(); dropped = true; }
    if (!COBB.items.size) return dropped;
    const pane = paneOf(target) || paneOf(document.elementFromPoint(x, y) || document.body);
    const at = pane ? cobbPos(pane, { clientX: x, clientY: y }) : null;
    if (!at) return dropped;
    // Easy to hit, like OnePacs's own measurements: within about 20 px of a line, on a dashed line, or on the number.
    const list = cobbList(at.id);
    let hit = cobbHit(list, cobbToC(pane), at.c, at.k * 3.4);
    if (!hit) {
      let bd = 14 * at.k;
      for (const it of list) {
        const g = it.g; if (!g) continue;
        const b = g.box, pad = 8 * at.k;
        if (b && at.c.x >= b.x0 - pad && at.c.x <= b.x1 + pad && at.c.y >= b.y0 - pad && at.c.y <= b.y1 + pad) { hit = { it }; break; }
        for (const sg of g.segs || []) { const dd = segDist(at.c, sg[0], sg[1]).d; if (dd <= bd) { bd = dd; hit = { it }; } }
      }
    }
    if (!hit) return dropped;
    cobbCloseMenu();
    const m = document.createElement('div');
    m.setAttribute('data-prv-cobb-menu', '1');
    m.style.cssText = UI_BASE + `position:fixed;left:${Math.max(4, Math.min(x, innerWidth - 230))}px;top:${Math.max(4, Math.min(y, innerHeight - 70))}px;z-index:2147483647;` +
      'background:rgba(22,22,22,.97);border:1px solid #4aa3df;border-radius:8px;padding:4px 0;box-shadow:0 4px 14px rgba(0,0,0,.7);';
    const row = (txt, fn) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = txt;
      b.style.cssText = 'display:block;width:100%;text-align:left;padding:6px 14px;margin:0;border:0;cursor:pointer;font:12px system-ui,sans-serif;color:#eee;background:transparent;white-space:nowrap;';
      b.onmouseenter = () => { b.style.background = '#2f5f80'; };
      b.onmouseleave = () => { b.style.background = 'transparent'; };
      for (const t of ['pointerdown', 'mousedown', 'mouseup', 'click', 'contextmenu']) b.addEventListener(t, (ev) => { ev.stopPropagation(); if (t === 'contextmenu') ev.preventDefault(); });
      b.addEventListener('pointerup', (ev) => { ev.stopPropagation(); if (ev.button !== 0 && ev.button !== 2) return; if (ev.button === 2) suppressMenuUntil = Date.now() + 600; cobbCloseMenu(); fn(); });
      m.appendChild(b);
    };
    row('Delete Cobb angle', () => cobbRemove(at.id, hit.it));
    if (list.length > 1) row('Delete all ' + list.length + ' on this image', () => { for (const it of list.slice()) cobbRemove(at.id, it); });
    COBB.menu = m;
    mountUi(m);
    return true;
  }
  // Console: __panRevertCobb() -> what the Cobb tool holds (send this if the lines or the number look wrong).
  try {
    (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window).__panRevertCobb = () => {
      const L = ['Cobb tool ' + (cfg.cobbTool === false ? 'OFF in settings' : COBB.on ? 'on' : 'ready') + ', look ' + (cfg.cobbLook || 'perp') + ', after ' + (cfg.cobbAfter || 'chain') + ', images with lines: ' + COBB.items.size];
      enabledEls().forEach((el, i) => {
        const P = cobbPane(el);
        if (!P) { L.push('pane ' + (i + 1) + ': no image'); return; }
        const list = cobbList(P.id);
        L.push('pane ' + (i + 1) + ': canvas ' + P.cv.width + 'x' + P.cv.height + ' on ' + Math.round(P.r.width) + 'x' + Math.round(P.r.height) + ' px, pixel size ' + (P.sx === 1 && P.sy === 1 ? 'square or unknown' : P.sx + ' x ' + P.sy) + ', hooked ' + COBB.hooked.has(el) + ', pairs ' + list.length +
          (list.length ? ': ' + list.map((it) => { const r = cobbCalc(it.l[0], it.l[1], P.sx, P.sy); return r ? cobbText(r) : '?'; }).join(', ') : ''));
      });
      return L.join('\n');
    };
  } catch (e) {}
  function activateCobb() {
    window.addEventListener('mousedown', cobbMouseDown, true);
    window.addEventListener('mousemove', cobbMouseMove, true);
    window.addEventListener('mouseup', cobbMouseUp, true);
    for (const t of ['pointerdown', 'pointermove', 'pointerup']) window.addEventListener(t, cobbPointer, true);
    for (const t of ['click', 'dblclick']) window.addEventListener(t, cobbClick, true);
    window.addEventListener('keydown', cobbKey, true);
    window.addEventListener('wheel', () => cobbCloseMenu(), { capture: true, passive: true });
    window.addEventListener('blur', () => { if (COBB.drag) { COBB.drag = null; cobbCursor(); } cobbCloseMenu(); });
    every(500, 'cobb watch', cobbWatch);
  }

  // ---------------------------------------------------------------------------
  // v3.45 Plain films: one-click Auto W/L.
  // Auto W/L reads the image's own pixel histogram (in the browser, nothing is
  // stored or sent) and sets the pane's window/level, like a preset: display only.
  // ---------------------------------------------------------------------------
  const PF = { downAt: new WeakMap(), series: new Set(), hold: new WeakMap(), mem: new Map(), lastId: new WeakMap(), lastVoi: new WeakMap(), autoSeen: new WeakMap(), hooked: false };
  const pfMods = () => String(cfg.plainFilmModalities || 'CR,DX').toUpperCase().split(/[^A-Z*]+/).filter(Boolean);
  const PF_NOT_XRAY = ['CT', 'MR', 'PT', 'NM', 'US', 'SR', 'PR', 'KO', 'SEG', 'RTSTRUCT', 'RTDOSE', 'RTPLAN', 'DOC'];
  function pfIsPlain(info) {
    if (!info) return false;
    const m = pfMods(), mod = String(info.modality || '').toUpperCase();
    // v3.74: XRAY = anything not cross-sectional (CR, DX, DR, RG, RF, XA, MG, OT, SC, unknown...), gray or color.
    if (m.includes('XRAY')) return !PF_NOT_XRAY.includes(mod);
    return m.includes('*') || m.includes(mod);
  }
  // Gray value of pixel i (color images: mean of R, G, B of the RGBA data).
  const pfVal = (px, i, col, s, b) => (col ? (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / 3 : px[i] * s + b);
  // Modality value (stored * slope + intercept) of every n-th pixel.
  function pfSample(img, max) {
    const px = img.getPixelData(), col = !!img.color, n = col ? Math.floor(px.length / 4) : px.length;
    const step = Math.max(1, Math.floor(n / (max || 300000)));
    const s = col || img.slope == null ? 1 : img.slope, b = col ? 0 : img.intercept || 0;
    const out = new Float64Array(Math.ceil(n / step));
    let k = 0;
    for (let i = 0; i < n; i += step) out[k++] = pfVal(px, i, col, s, b);
    return out.subarray(0, k);
  }
  // Window from the histogram (v3.75). Works in DISPLAY order (MONOCHROME1 / inverted panes flipped),
  // so "dark" always means what shows black. Steps: drop spikes at the very ends (padding, raw
  // collimation); if a big background peak (open air around a limb) sits at the dark end, put black
  // just past it, so air is black instead of mid-gray; white = all but the brightest autoWlHighPct %.
  function pfAutoWindow(img, invert) {
    const raw = pfSample(img);
    const sg = invert ? -1 : 1;
    const v = invert ? raw.map((x) => -x) : raw;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < v.length; i++) { const x = v[i]; if (x < lo) lo = x; if (x > hi) hi = x; }
    if (!(hi > lo)) return null;
    const NB = Math.max(64, Math.min(4096, Math.round(hi - lo) + 1)), h = new Uint32Array(NB), sc = (NB - 1) / (hi - lo);   // 8-bit images: one bin per value, no comb
    for (let i = 0; i < v.length; i++) h[Math.round((v[i] - lo) * sc)]++;
    const G = Math.max(1, Math.round(NB / 128)), grp = (gi) => { let c = 0; for (let i = gi * G; i < gi * G + G; i++) c += h[i]; return c; };
    let a = 0, z = NB - 1, total = v.length;
    const spike = total * 0.02, NG = Math.floor(NB / G);
    // The outermost spike within 4 groups of each end, and everything beyond it, is dropped (noise tails don't stop it).
    let cut = -1; for (let gi = 0; gi < 4; gi++) if (grp(gi) > spike) cut = gi;
    for (let gi = 0; gi <= cut; gi++) total -= grp(gi);
    if (cut >= 0) a = cut * G + G;
    cut = -1; for (let gi = NG - 1; gi >= NG - 4; gi--) if (grp(gi) > spike) cut = gi;
    if (cut >= 0) { for (let gi = cut; gi < NG; gi++) total -= grp(gi); z = cut * G - 1; }
    if (z <= a || total <= 0) return null;
    // Smoothed histogram (±R bins) between a and z.
    const R = Math.max(1, Math.round(NB / 340)), sm = new Float64Array(NB);
    const pLo = (cfg.autoWlLowPct == null ? 1 : +cfg.autoWlLowPct) / 100, pHi = (cfg.autoWlHighPct == null ? 0.5 : +cfg.autoWlHighPct) / 100;
    const pct = (from, to, p, n) => { let acc = 0; for (let i = from; i <= to; i++) { acc += h[i]; if (acc >= n * p) return i; } return to; };
    let i0 = pct(a, z, pLo, total), bg = false;
    // Background: a NARROW peak (open air is uniform) in the darker half of the range holding >= 12%
    // of the pixels. Lungs make a broad hump and are left alone.
    { let acc = 0, i = a; while (i < z && acc + h[i] < total * 0.001) acc += h[i++]; const a2 = i; acc = 0; i = z; while (i > a2 && acc + h[i] < total * 0.001) acc += h[i--]; a = a2; z = i; }   // skip empty stretches
    const span = Math.max(1, z - a), lim = a + Math.round(span * 0.5);
    { let run = 0; sm.fill(0); for (let i = a; i <= Math.min(z, a + R); i++) run += h[i];
      for (let i = a; i <= z; i++) { sm[i] = run; if (i + R + 1 <= z) run += h[i + R + 1]; if (i - R >= a) run -= h[i - R]; } }
    let pk = a; for (let i = a; i <= lim; i++) if (sm[i] > sm[pk]) pk = i;
    let mass = 0; const wdt = Math.max(R, Math.round(span * 0.04));
    for (let i = Math.max(a, pk - wdt); i <= Math.min(z, pk + wdt); i++) mass += h[i];
    let hl = pk, hr = pk; while (hl > a && sm[hl] > sm[pk] / 2) hl--; while (hr < z && sm[hr] > sm[pk] / 2) hr++;
    if (mass >= total * 0.12 && hr - hl <= span * 0.06) {
      let e = pk; while (e < z && sm[e] > sm[pk] * 0.15) e++;
      if (e < z - span * 0.1) { i0 = e; bg = true; }
    }
    let n = 0; for (let i = i0; i <= z; i++) n += h[i];
    let i1 = pct(i0, z, 1 - pHi, n);
    if (i1 <= i0) { i0 = a; i1 = z; bg = false; }
    const vLo = lo + i0 / sc, vHi = lo + i1 / sc;
    const ww = Math.max(1, vHi - vLo);
    return { ww: Math.round(ww * 100) / 100, wc: Math.round((sg * (vHi + vLo) / 2) * 100) / 100, bg };
  }
  // Which series an image belongs to: SeriesInstanceUID, else the pane's stack (its first image id).
  function pfSeriesKey(el, img) {
    try { const sm = cs().metaData.get('generalSeriesModule', img.imageId); if (sm && sm.seriesInstanceUID) return 'S:' + sm.seriesInstanceUID; } catch (e) {}
    try { const ds = img.data; const u = ds && ds.string && ds.string('x0020000e'); if (u) return 'S:' + u; } catch (e) {}
    try { const sd = PAGE.cornerstoneTools.getToolState(el, 'stack').data[0]; if (sd && sd.imageIds && sd.imageIds.length) return 'K:' + sd.imageIds[0]; } catch (e) {}
    return 'I:' + img.imageId;
  }
  function pfAutoWl(pane, quiet) {
    try {
      const en = cs().getEnabledElement(pane), img = en && en.image;
      if (!img) { if (!quiet) toast('Auto W/L: no image in this pane.', 1800); return false; }
      const w = pfAutoWindow(img, !!(cs().getViewport(pane) || {}).invert);
      if (!w) { if (!quiet) toast('Auto W/L: this image is flat (one value).', 1800); return false; }
      const vp = cs().getViewport(pane);
      vp.voi = vp.voi || {};
      vp.voi.windowWidth = w.ww; vp.voi.windowCenter = w.wc;
      if (vp.voiLUT) vp.voiLUT = undefined;
      if (!quiet) lastInput = { els: [pane], t: Date.now() };   // linked panes follow only while Link is on
      cs().setViewport(pane, vp);                               // display setting only
      const sk = pfSeriesKey(pane, img);
      PF.mem.set(img.imageId, { ww: w.ww, wc: w.wc, sk }); capMap(PF.mem, 4000); PF.series.add(sk); capMap(PF.series, 200); pfHook();   // v3.76/3.77: remembered; every image of this series gets Auto when shown
      PF.hold.set(pane, { id: img.imageId, until: Date.now() + 1500, t0: Date.now() });
      if (!quiet && cfg.showToast) toast('Auto W/L  ' + Math.round(w.ww) + ' / ' + Math.round(w.wc), 1000);
      log('Auto W/L ' + w.ww + '/' + w.wc + (quiet ? ' (on open)' : ''));
      return true;
    } catch (e) { if (!quiet) toast('Auto W/L: could not set this pane (' + e.message + ').', 2500); return false; }
  }
  // Back to the image's own DICOM window (or VOI LUT).
  function pfOriginal(pane) {
    try {
      const en = cs().getEnabledElement(pane), img = en && en.image;
      const def = cs().getDefaultViewportForImage(pane, img);
      const vp = cs().getViewport(pane);
      vp.voi = Object.assign({}, def.voi); vp.voiLUT = def.voiLUT;
      lastInput = { els: [pane], t: Date.now() };
      { const sk = pfSeriesKey(pane, img); PF.series.delete(sk); for (const [k, m] of PF.mem) if (m.sk === sk || k === img.imageId) PF.mem.delete(k); PF.hold.delete(pane); }
      cs().setViewport(pane, vp);
      toast('Original W/L (from the image)', 1000);
    } catch (e) { toast('Original W/L: ' + e.message, 2000); }
  }
  // Runs in the capture phase, so before OnePacs/cornerstoneTools draw annotations on top.
  function pfRendered(e) {
    const el = e.target, det = e.detail;
    if (!cfg.enabled || !det || !det.canvasContext || !el || el.nodeType !== 1) return;
    let en, img, vp;
    try { en = cs().getEnabledElement(el); img = en && en.image; vp = det.viewport || cs().getViewport(el); } catch (er) { return; }
    if (!img || !vp) return;
    // v3.77: remember Auto W/L per image, and Auto every image of a series once Auto was pressed in it.
    // OnePacs sets each image's own W/L again a moment after it is shown, so for 1.5 s after arriving
    // we keep putting ours back (unless the radiologist changes W/L in that pane himself).
    if (cfg.autoWlRemember !== false && (PF.mem.size || PF.series.size)) {
      const prev = PF.lastId.get(el), id = img.imageId;
      if (prev !== id) {
        PF.lastId.set(el, id);
        if (prev && PF.mem.has(prev) && PF.lastVoi.get(el)) PF.mem.set(prev, Object.assign({}, PF.mem.get(prev), PF.lastVoi.get(el)));
        let m = PF.mem.get(id);
        if (!m && PF.series.size) {
          const sk = pfSeriesKey(el, img);
          if (PF.series.has(sk)) { const w = pfAutoWindow(img, !!vp.invert); if (w) { m = { ww: w.ww, wc: w.wc, sk }; PF.mem.set(id, m); capMap(PF.mem, 4000); } }
        }
        if (m) { PF.lastVoi.set(el, { ww: m.ww, wc: m.wc }); PF.hold.set(el, { id, until: Date.now() + 1500, t0: Date.now() }); }
        else { PF.lastVoi.delete(el); PF.hold.delete(el); }
      }
      const m = PF.mem.get(id), hd = PF.hold.get(el);
      if (m && vp.voi) {
        const same = !vp.voiLUT && Math.abs(vp.voi.windowWidth - m.ww) < 0.01 && Math.abs(vp.voi.windowCenter - m.wc) < 0.01;   // a VOI LUT ("VOI LUT: NORMAL") overrides the window, so it doesn't count as ours
        const holding = hd && hd.id === id && Date.now() < hd.until && !((PF.downAt.get(el) || 0) > hd.t0);   // a mouse press in the pane (W/L drag) ends it; wheel scrolling doesn't
        if (!same && holding) {
          setTimeout(() => { try {
            const en2 = cs().getEnabledElement(el); if (!en2.image || en2.image.imageId !== id) return;
            const v2 = cs().getViewport(el); v2.voi = Object.assign({}, v2.voi, { windowWidth: m.ww, windowCenter: m.wc }); v2.voiLUT = undefined;
            cs().setViewport(el, v2);                      // display setting only
          } catch (er) {} }, 0);
        } else if (!holding || same) PF.lastVoi.set(el, { ww: vp.voi.windowWidth, wc: vp.voi.windowCenter });
      }
    } else PF.lastId.set(el, img.imageId);
    if (!cfg.autoWlOnOpen) return;   // v3.86.0: nothing below applies, so skip the look-ups on every image draw
    const info = imageInfo(el);
    if (!pfIsPlain(info)) return;
    // Auto W/L when a plain film first opens in a pane (⚙ option, off by default).
    if (cfg.autoWlOnOpen) {
      let seen = PF.autoSeen.get(el); if (!seen) PF.autoSeen.set(el, (seen = new Set()));
      if (!seen.has(img.imageId)) { seen.add(img.imageId); setTimeout(() => pfAutoWl(el, true), 0); }
    }
  }
  function pfHook() {
    if (PF.hooked || !cs()) return;
    PF.hooked = true;
    const ev = (cs().EVENTS && cs().EVENTS.IMAGE_RENDERED) || 'cornerstoneimagerendered';
    document.addEventListener(ev, pfRendered, true);
  }
  function pfPaneForKey() {
    const under = paneOf(document.elementFromPoint(lastXY.x, lastXY.y) || document.body);
    return under || lastClickPane || enabledEls()[0] || null;
  }
  function pfKeyDown(e) {
    if (!e.isTrusted || capturingKey || isTyping(e.target) || !cfg.enabled) return;
    // A OnePacs tool key always wins: never swallow it (v3.67, E = Ellipse).
    for (const hk of Object.values(cfg.toolHotkeys || {})) if (hk && keyIs(e, Object.assign({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, hk))) return;
    if (keyIs(e, cfg.autoWlKey)) {
      block(e); if (e.repeat) return;
      const p = pfPaneForKey(); if (p) pfAutoWl(p);
    }
  }
  // Console: __panRevertPlainDiag() -> what each pane is detected as (send this if Auto doesn't show).
  try { (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window).__panRevertPlainDiag = () => enabledEls().map((el, i) => { const inf = imageInfo(el) || {}; let im = null; try { im = cs().getEnabledElement(el).image; } catch (e) {} return 'pane ' + (i + 1) + ': modality ' + (inf.modality || '?') + (inf.color ? ' color' : ' gray') + (im ? ' ' + im.columns + 'x' + im.rows : '') + ' -> ' + (pfIsPlain(inf) ? 'plain film' : 'not plain film'); }).join('\n'); } catch (e) {}
  function activatePlainFilm() {
    window.addEventListener('mousedown', (e) => { if (e.isTrusted) { const p = paneOf(e.target); if (p) PF.downAt.set(p, Date.now()); } }, true);
    window.addEventListener('keydown', pfKeyDown, true);
    every(2000, 'plain-film hook', () => { if (cfg.autoWlOnOpen) pfHook(); });
  }

  function activateRotate() {
    window.addEventListener('mousedown', rotMouseDown, true);
    window.addEventListener('mousemove', rotMouseMove, true);
    window.addEventListener('mouseup', rotMouseUp, true);
    for (const t of ['pointerdown', 'pointermove', 'pointerup']) window.addEventListener(t, rotPointer, true);
    for (const t of ['click', 'dblclick']) window.addEventListener(t, rotClick, true);
    window.addEventListener('keydown', rotKey, true);
    window.addEventListener('pointerdown', rotToolbarDown, true);
    window.addEventListener('blur', () => { rot.drag = null; });
    every(500, 'free rotate watch', rotWatch);
  }

  // ---------------------------------------------------------------------------
  // Comparison toggle in the REPORTING window (v3.13).
  //   When a prior is used in a viewer pane (v4.19.2), the viewer tells the reporting
  //   window (same site) which study it is. There, and only there, the script
  //   finds that study's row in Study History and switches on its "Toggle to
  //   indicate if you are comparing the current study with this examination".
  //   It only ever turns it ON, once per study per report, and touches nothing
  //   else. Page events only. ⚙ "Tick the report's comparison…" turns it off.
  // ---------------------------------------------------------------------------
  // (Plain functions, not consts: the reporting window calls these before the rest of the script has run.)
  function CMP_CHANNEL_() { return 'onepacs-helper-compare'; }
  function CMP_STORE_() { return 'onepacs-helper-priors-viewed'; }
  function monthNo(m) { return { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }[String(m).toLowerCase()] || 0; }
  // "Dec 12, 2026 08:02:11 CST" -> { y, mo, d, h, mi }
  function stampOf(text) {
    const m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(text || '');
    if (!m || !monthNo(m[1])) return null;
    return { y: +m[3], mo: monthNo(m[1]), d: +m[2], h: m[4] == null ? null : +m[4], mi: m[5] == null ? null : +m[5] };
  }
  function stampOfDicom(date, time) {
    const d = /^(\d{4})(\d{2})(\d{2})/.exec(String(date || '')); if (!d) return null;
    const t = /^(\d{2})(\d{2})/.exec(String(time || ''));
    return { y: +d[1], mo: +d[2], d: +d[3], h: t ? +t[1] : null, mi: t ? +t[2] : null };
  }
  // Report rows look like "12/06 0:37 CST" (maybe with a year).
  function stampOfRow(text) {
    const m = /(?:^|\s)(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s+(\d{1,2}):(\d{2})\b/.exec(text || '');
    if (!m) return null;
    let y = m[3] ? +m[3] : null; if (y != null && y < 100) y += 2000;
    return { y, mo: +m[1], d: +m[2], h: +m[4], mi: +m[5] };
  }
  function sameStamp(a, b) {
    return !!a && !!b && a.mo === b.mo && a.d === b.d && (a.y == null || b.y == null || a.y === b.y) &&
      (a.h == null || b.h == null || (a.h === b.h && a.mi === b.mi));
  }
  // v3.82.2: a study with several modalities comes as "CR, SR XR ANKLE 3+ VIEWS RIGHT" (modality
  // list glued to the description, modality field empty). The list is dropped here too.
  function modList() { return /^([A-Z]{1,4}(?:\s*[,\\/]\s*[A-Z]{1,4})+)\s+/; }   // a function: the reporting window runs before consts here exist
  function normDesc(s) { return String(s || '').toUpperCase().replace(modList(), '').replace(/^[A-Z]{1,4}\s*[-·]\s*/, '').replace(/[^A-Z0-9]+/g, ' ').trim(); }
  function priorMod(p) { const m = String((p && p.mod) || '').toUpperCase() || ((modList().exec(String((p && p.desc) || '').toUpperCase()) || [])[1] || ''); return m.split(/[^A-Z]+/).filter((x) => x && x !== 'SR')[0] || m.split(/[^A-Z]+/)[0] || ''; }
  // Score a Study History row for a prior: whole description 2, modality 1, plus the share of the
  // description's words found in the row (0-1), so "XR ANKLE 3+ VIEWS RIGHT" beats the shoulder
  // and hip films taken the same minute even when the wording differs a little.
  function rowScore(want, mod, text) {
    const t = normDesc(text), T = String(text || '').toUpperCase();
    let sc = want && t.includes(want) ? 2 : 0;
    if (mod && new RegExp('\\b' + mod + '\\s*-').test(T)) sc += 1;
    const w = want ? want.split(' ').filter((x) => x.length > 1 || /\d/.test(x)) : [];
    if (w.length) { const tw = new Set(t.split(' ')); sc += w.filter((x) => tw.has(x)).length / w.length; }
    return sc;
  }

  // ---- Viewer side: say which priors are on screen --------------------------
  let cmpSent = new Set(), cmpBc = null;
  function studyInfoOfPane(pane, i, studies) {
    const ids = paneIds(pane, i);
    for (const s of studies) if (s.series.some((x) => entryIds(x).some((v) => ids.series.includes(v)))) {
      // v3.96.1: a prior added from Study History has no date in OnePacs's list (its key is 'sh|uid'),
      // so its date comes from the report's own Study History row, and its UID goes along.
      if (s.virtual) return { current: false, stamp: stampOf((s.dateText || '') + ' ' + (s.timeText || '')), desc: s.desc, mod: s.mod, uid: s.uid || ids.study };
      return { current: !!(s.current || s.linked), stamp: stampOf(s.key), desc: s.desc, mod: s.mod, uid: ids.study };
    }
    for (const st of ohifStudies()) {
      let sets = null; try { sets = typeof st.getDisplaySets === 'function' ? st.getDisplaySets() : st.displaySets; } catch (e) {}
      const has = Array.isArray(sets) && sets.some((ds) => [ds.displaySetInstanceUid, ds.seriesInstanceUid, ds.uid].filter(Boolean).map(String).some((v) => ids.series.includes(v)));
      if (has) return { current: null, stamp: stampOfDicom(st.studyDate, st.studyTime), desc: st.studyDescription || '', mod: String(st.modalities || st.modality || ''), uid: st.studyInstanceUid || ids.study };
    }
    return null;
  }
  // v4.19.2: a chest film ended up ticked in Study History though the radiologist never touched it.
  // OnePacs hangs a prior with the same description beside the current study when the viewer opens,
  // and every prior on screen was announced. Now a prior is announced only once it was USED: loaded
  // into a pane by hand, scrolled (also along with the current study by Link), dragged on (W/L, zoom,
  // pan, measure) or double-clicked. A plain click only selects the pane (often just before another
  // series is loaded over it), so it does not count, and neither does hovering anything.
  const CMPU = { used: new Set(), picks: new Map(), seen: new Map(), actAt: 0, down: null, last: { el: null, t: 0 } };
  const cmpUseKey = (info) => (info.uid ? String(info.uid) : info.desc + '|' + JSON.stringify(info.stamp));
  const cmpSeriesOf = (ids) => ids.series.filter(swNotImg).join();
  function cmpPaneAt(target) {
    if (!target || !target.closest || target.closest('[data-pan-revert-ui], [data-imp-box]')) return -1;
    return swPanes().findIndex((p) => (p.closest('.viewportContainer') || p).contains(target));
  }
  function cmpUsePane(i) {   // the prior shown in pane i now
    if (i < 0) return;
    let info = null; try { const p = swPanes()[i]; info = p && studyInfoOfPane(p, i, swStudies() || []); } catch (e) {}
    if (!info || info.current === true) return;
    const k = cmpUseKey(info);
    if (CMPU.used.has(k)) return;
    CMPU.used.add(k); capMap(CMPU.used, 500);
    cmpSoon();
  }
  // A series is on its way into pane i by the radiologist's hand. It counts once it is there: `want` =
  // its ids when known, else whatever series replaces the one showing now.
  function cmpPick(i, want) {
    const p = swPanes()[i], known = !!(want && want.length); if (!p && !known) return;
    CMPU.picks.set(i, { want: known ? want : null, was: p ? cmpSeriesOf(paneIds(p, i)) : '', until: Date.now() + 20000 });
    cmpSoon();
  }
  function cmpUseCheck(panes) {
    panes.forEach((p, i) => {
      const ids = paneIds(p, i), ser = cmpSeriesOf(ids), img = imageIdOf(p);
      const k = CMPU.picks.get(i);
      if (k) {
        if (Date.now() > k.until) CMPU.picks.delete(i);
        else if (k.want ? k.want.some((v) => ids.series.includes(v)) : ser && ser !== k.was) { CMPU.picks.delete(i); cmpUsePane(i); }
      }
      // Same series, another slice, right after a wheel, drag or scroll key: it was scrolled (Link included).
      const s = CMPU.seen.get(i);
      if (s && s.ser === ser && s.img && img && s.img !== img && Date.now() - CMPU.actAt < 6000) cmpUsePane(i);
      CMPU.seen.set(i, { ser, img });
    });
  }
  function cmpUseWatch() {
    const on = (t, fn) => window.addEventListener(t, (e) => { if (!e.isTrusted || !cfg.enabled || cfg.reportCompare === false) return; try { fn(e); } catch (er) {} }, { capture: true, passive: true });
    on('wheel', (e) => {
      CMPU.actAt = Date.now();
      if (CMPU.last.el === e.target && Date.now() - CMPU.last.t < 1000) return;   // one look a second is enough
      CMPU.last = { el: e.target, t: Date.now() };
      cmpUsePane(cmpPaneAt(e.target));
    });
    on('pointerdown', (e) => { CMPU.down = { i: cmpPaneAt(e.target), x: e.clientX, y: e.clientY, thumb: !!(e.target.closest && e.target.closest('.thumbnailEntry')) }; });
    on('pointerup', (e) => {
      const d = CMPU.down; CMPU.down = null;
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
      if (d.i >= 0) { CMPU.actAt = Date.now(); cmpUsePane(d.i); }
      else if (d.thumb) { const i = cmpPaneAt(document.elementFromPoint(e.clientX, e.clientY)); if (i >= 0) cmpPick(i); }   // OnePacs's side list, dragged onto a pane
    });
    on('drop', (e) => { const i = cmpPaneAt(e.target); if (i >= 0) cmpPick(i); });
    on('dblclick', (e) => {
      const i = cmpPaneAt(e.target);
      if (i >= 0) cmpUsePane(i);
      else if (e.target.closest && e.target.closest('.thumbnailEntry')) cmpPick(swActiveIndex(swPanes()));
    });
    on('keydown', (e) => {
      if (!/^(Arrow|Page|Home|End)/.test(e.key) || isTyping(e.target)) return;
      CMPU.actAt = Date.now();
      if (/^Page/.test(e.key)) cmpPick(swActiveIndex(swPanes()));
    });
  }
  function cmpAnnounceTick() {
    if (cfg.reportCompare === false || !cfg.enabled) return;
    let studies = null; try { studies = swStudies(); } catch (e) {}
    if (!studies || !studies.length) return;
    const cur = studies.find((s) => s.current);
    if (!cur) return;
    // v3.82.2: "CR, SR XR ANKLE…" with no modality: split the modality list off the description.
    const split = (desc, mod) => { const m = !mod && modList().exec(String(desc || '')); return m ? { desc: String(desc).slice(m[0].length), mod: m[1] } : { desc, mod }; };
    const curInfo = Object.assign({ stamp: stampOf(cur.key) }, split(cur.desc, cur.mod));
    const panesNow = swPanes();
    try { cmpUseCheck(panesNow); } catch (e) {}   // v4.19.2
    const infos = panesNow.map((p, i) => studyInfoOfPane(p, i, studies));   // v3.86.0: once per pane (was twice)
    let curUid = '';
    for (const x of infos) if (x && x.current === true && x.uid) curUid = x.uid;
    infos.forEach((info) => {
      if (!info) return;
      if (info.current === true) return;
      if (info.current === null && !(info.uid && curUid && info.uid !== curUid)) return;   // from OnePacs's records: must be another study
      if (!info.stamp) return;
      if (cfg.reportCompareUsed !== false && !CMPU.used.has(cmpUseKey(info))) return;   // v4.19.2: on screen, but not used
      const key = curInfo.desc + '|' + JSON.stringify(curInfo.stamp) + '>' + info.desc + '|' + JSON.stringify(info.stamp) + '|' + (info.uid || '') + '|' + (curUid || '');   // v3.88.0: + study ids
      if (cmpSent.has(key)) return;
      cmpSent.add(key); capMap(cmpSent, 500);
      // v3.88.0: each study's UID goes along, so the reporting window can match OnePacs's own records.
      const msg = { type: 'prior-viewed', host: location.host, t: Date.now(), current: Object.assign({ uid: curUid || '' }, curInfo), prior: Object.assign({ stamp: info.stamp, uid: info.uid ? String(info.uid) : '' }, split(info.desc, info.mod)) };
      try { if (!cmpBc) cmpBc = new BroadcastChannel(CMP_CHANNEL_()); cmpBc.postMessage(msg); } catch (e) {}
      try {
        const list = JSON.parse(localStorage.getItem(CMP_STORE_()) || '[]').filter((m) => Date.now() - m.t < 2 * 3600e3).slice(-30);
        list.push(msg); localStorage.setItem(CMP_STORE_(), JSON.stringify(list));
      } catch (e) {}
      console.log('[Pan-revert] comparison: told the report about prior ' + info.mod + ' ' + info.desc);
    });
  }
  // v3.23.2: announce right after a series is dropped or loaded into a pane, not only
  // on the 2 s check (6 s in Light mode, which made the report's toggle feel slow).
  let cmpSoonT = [];
  function cmpSoon() {
    cmpSoonT.forEach(clearTimeout);
    cmpSoonT = [250, 900, 2000, 4000].map((ms) => setTimeout(() => { const t0 = performance.now(); try { cmpAnnounceTick(); } catch (e) {} perfAdd('compare announce (after drop)', performance.now() - t0); }, ms));
  }
  // v3.86.0: the two hand-off notes are short-lived by design, but nothing removed them once
  // the day was over. Old ones are cleared when a viewer opens.
  function relayPrune() {
    try {
      const l = JSON.parse(localStorage.getItem(CMP_STORE_()) || '[]');
      const k = Array.isArray(l) ? l.filter((m) => m && Date.now() - m.t < 2 * 3600e3) : [];
      if (!Array.isArray(l) || k.length !== l.length) { if (k.length) localStorage.setItem(CMP_STORE_(), JSON.stringify(k)); else localStorage.removeItem(CMP_STORE_()); }
    } catch (e) {}
    try { const m = JSON.parse(localStorage.getItem(LNK_STORE_()) || 'null'); if (m && !(Date.now() - m.t < 12 * 3600e3)) localStorage.removeItem(LNK_STORE_()); } catch (e) {}
  }
  function activateCompareAnnounce() {
    try { relayPrune(); } catch (e) {}
    try { rptLinkedListen(); } catch (e) {}
    every(2000, 'compare announce', cmpAnnounceTick, true);
    const after = (e) => { if (cfg.reportCompare === false || !cfg.enabled || !e.isTrusted) return; if (e.type === 'pointerup' && isViewport(e.target)) return; cmpSoon(); };
    for (const t of ['drop', 'dragend', 'dblclick', 'pointerup']) window.addEventListener(t, after, true);
    window.addEventListener('keydown', (e) => { if (e.isTrusted && (e.key === 'PageUp' || e.key === 'PageDown')) after(e); }, true);
  }
  function copyReportDiag() {
    let bc = null; try { bc = new BroadcastChannel(CMP_CHANNEL_()); } catch (e) {}
    const id = Math.random().toString(36).slice(2), replies = [];
    if (bc) { bc.onmessage = (e) => { if (e.data && e.data.type === 'diag-reply' && e.data.id === id) replies.push(e.data.text); }; bc.postMessage({ type: 'diag-request', id }); }
    toast('Asking the reporting window\u2026', 1200);
    setTimeout(() => {
      try { bc && bc.close(); } catch (e) {}
      let mine = ''; try { mine = JSON.stringify(JSON.parse(localStorage.getItem(CMP_STORE_()) || '[]').slice(-3)); } catch (e) {}
      const text = replies.length ? replies.join('\n---\n') + '\n--- viewer sent: ' + mine
        : 'NO ANSWER from the reporting window: the script is not running there (not updated, or Tampermonkey not allowed on /web/). Viewer sent: ' + mine;
      copyText(text, replies.length ? 'Check copied: paste it to Claude.' : 'The reporting window did not answer (script not running there).\nDetails copied.', 4000,
        (replies.length ? 'Check ready' : 'The reporting window did not answer (script not running there)') + NOT_COPIED);
    }, 1500);
  }

  // ---------------------------------------------------------------------------
  // Prior impression box (v3.55.0, asked by the radiologist on 2026-12-16).
  //   A key (cfg.impressionKey, J) or the ring's "📄 Impression" chip, on a pane that
  //   shows a PRIOR, asks the reporting window for that prior's report. The reporting
  //   window finds the prior's Study History row, READS its report page (a plain GET,
  //   nothing is clicked or edited) and sends back only the IMPRESSION and the
  //   "Electronically signed … by …" line. Nothing is stored: report text travels on
  //   the BroadcastChannel only and is kept in memory until the viewer page closes.
  //   The box sits over the prior's pane: the owner's agreed exception to the
  //   never-cover-pixels rule (2026-12-16) because it only shows when asked for,
  //   can be dragged anywhere, and closes with ✕, Esc or the same key.
  // ---------------------------------------------------------------------------
  const IMP = { el: null, paneKey: '', pane: null, cache: new Map(), pos: null, waiting: null, pinned: false, hideT: 0, btns: new Map() };
  function impPaneInfo(pane) {
    if (!pane) return null;
    let studies = null; try { studies = swStudies(); } catch (e) {}
    studies = studies || [];
    const panes = swPanes();
    const i = panes.indexOf(pane);
    if (i < 0) return null;
    let info = studyInfoOfPane(pane, i, studies);
    if (!info) return null;
    // v3.94.2 (owner: "no study date" on a prior the reporting window does list): a list row with
    // no readable date gave no date, and its series could be counted under the study above it.
    // OnePacs's own study record for the pane's study UID now fills in a missing date, and wins
    // when it names another study than the list row did. The reporting window matches by study
    // UID first, so a prior with a UID and no date can still be looked up.
    if (info.uid) {
      try {
        const st = ohifStudies().find((x) => String(x.studyInstanceUid || x.studyInstanceUID || '') === String(info.uid));
        const dat = st && (st._data || (typeof st.getData === 'function' ? st.getData() : null)) || {};
        if (st) {
          const os = stampOfDicom(st.studyDate || dat.studyDate, st.studyTime || dat.studyTime) || null;
          const od = normDesc(st.studyDescription || dat.studyDescription || ''), ld = normDesc(info.desc);
          const descFits = !od || !ld || od === ld || ld.endsWith(' ' + od) || od.endsWith(' ' + ld);
          const dayFits = !os || !info.stamp || (os.mo === info.stamp.mo && os.d === info.stamp.d && (os.y == null || info.stamp.y == null || os.y === info.stamp.y));
          if (!descFits || !dayFits) info = { current: null, stamp: os, desc: st.studyDescription || dat.studyDescription || '', mod: String(st.modalities || st.modality || dat.modalities || ''), uid: info.uid };
          else if (!info.stamp) info.stamp = os;
        }
      } catch (e) {}
    }
    const cur = studies.find((s) => s.current);
    let isCur = info.current === true;
    if (info.current === null && cur) {   // from OnePacs's records: compare with the current study's stamp
      const cs0 = stampOf(cur.key);
      isCur = !!(cs0 && info.stamp && sameStamp(cs0, info.stamp) && normDesc(cur.desc) === normDesc(info.desc));
    }
    return { prior: { stamp: info.stamp, desc: info.desc, mod: info.mod, uid: info.uid || '' }, current: cur ? { stamp: stampOf(cur.key), desc: cur.desc, mod: cur.mod, uid: cmpCurUid(cur) } : null, isCurrent: isCur, key: info.desc + '|' + JSON.stringify(info.stamp) + '|' + (info.uid || '') };   // v3.94.2: + study UID, so two studies can never share a cached impression
  }
  function impClose() {
    if (IMP.el) { try { IMP.el.remove(); } catch (e) {} }
    IMP.el = null; IMP.pane = null; IMP.paneKey = ''; IMP.waiting = null; IMP.pinned = false; IMP.ring = false;
    clearTimeout(IMP.hideT);
  }
  // v3.57.0 hover: the box goes away shortly after the mouse leaves both the button and
  // the box, unless it was clicked (pinned) or dragged.
  function impHideSoon() { clearTimeout(IMP.hideT); IMP.hideT = setTimeout(() => { if (!IMP.pinned) impClose(); }, 350); }
  function impKeep() { clearTimeout(IMP.hideT); }
  // v3.93.0 (the radiologist): hovering the ring's 📄 Impression chip shows the prior's
  // impression and signer right beside the ring, with no click; it goes away when the
  // mouse leaves the chip (or the box). A click keeps it open after the ring closes.
  function impRingChip(ib, pane) {
    ib.addEventListener('mouseenter', () => {
      impKeep();
      if (IMP.el && IMP.pinned) return;                       // one is already kept open
      if (IMP.el && IMP.pane === pane && IMP.ring) return;
      const host = (ib.parentElement || ib).getBoundingClientRect(), a = ib.getBoundingClientRect();
      const W = Math.max(300, Math.min(+cfg.impressionW || 430, innerWidth - 20));
      const right = host.right + 6 + W <= innerWidth - 4;
      impOpen(pane, { hover: true, quiet: true, at: { left: right ? host.right + 6 : Math.max(4, host.left - 6 - W), top: Math.max(4, a.top - 40) } });
      if (IMP.el) IMP.ring = true;
    });
    ib.addEventListener('mouseleave', () => { if (IMP.el && IMP.ring && !IMP.pinned) impHideSoon(); });
  }
  function impRingPin(pane) { if (IMP.el && IMP.ring && IMP.pane === pane) { IMP.pinned = true; IMP.ring = false; impKeep(); return true; } return false; }
  function impRingGone() { if (IMP.el && IMP.ring && !IMP.pinned && !IMP.el.matches(':hover')) impClose(); }
  function impToggle(pane) {
    if (IMP.el) { impClose(); return; }
    impOpen(pane);
  }
  function impOpen(pane, opts) {
    opts = opts || {};
    if (cfg.priorImpression === false) return;
    const inf = impPaneInfo(pane);
    if (!inf) { toast('Impression: could not tell which study this pane shows.', 2200); return; }
    if (inf.isCurrent) { toast('This pane shows the current study. Point at a prior’s pane for its impression.', 2400); return; }
    if (!inf.prior.stamp && !inf.prior.uid) { toast('Impression: this prior has no study date or study ID to match in Study History.', 2400); return; }
    impBox(pane, inf, opts);
    const hit = IMP.cache.get(inf.key);
    if (hit) { impFill(hit); return; }
    const pre = impPrecheck(inf);
    if (pre.state === 'none') { impFill({ error: pre.why }); return; }   // v3.61.3: known ahead: no waiting
    impFill({ loading: true });
    const id = Math.random().toString(36).slice(2);
    IMP.waiting = id;
    impFetch(inf).then((r) => {
      if (IMP.waiting !== id) return;     // closed or reopened on another pane meanwhile
      IMP.waiting = null;
      impFill(r);
    });
  }
  // v3.61.3: one fetch per prior, shared by the hover box and the background check.
  // OnePacs's report (reporting window) wins; the viewer's SR is used when the reporting
  // window has none, says no, or has not answered 1.5 s after the SR is ready. Waits for the
  // reporting window only when it is known to hold this prior (or nothing is known yet).
  IMP.inflight = new Map(); IMP.fail = new Map();
  function impFetch(inf) {
    if (IMP.cache.has(inf.key)) return Promise.resolve(IMP.cache.get(inf.key));
    const f = IMP.fail.get(inf.key);
    if (f && Date.now() - f.t < 120e3) return Promise.resolve(f.r);
    if (IMP.inflight.has(inf.key)) return IMP.inflight.get(inf.key);
    const p = new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      let bc = null; try { bc = new BroadcastChannel(CMP_CHANNEL_()); } catch (e) {}
      if (!bc) bc = { postMessage() {}, close() {} };   // no channel: the viewer's SR can still answer
      const notes = [];
      let done = false, rep = null, sr = null, srAt = 0;
      const rwKnows = impRwHas(inf.prior.uid);          // true / false / null (unknown)
      const finish = (r) => {
        if (done) return; done = true;
        try { bc.close(); } catch (e) {}
        IMP.inflight.delete(inf.key);
        if (r.ok) { IMP.cache.set(inf.key, r); capMap(IMP.cache, 150); } else IMP.fail.set(inf.key, { t: Date.now(), r, uid: String(inf.prior.uid || '') }); capMap(IMP.fail, 150);
        resolve(r);
      };
      const decide = (final) => {
        if (done) return;
        if (rep && rep.ok) return finish(rep);
        if (sr && sr.ok && (rep || final || rwKnows === false || Date.now() - srAt >= 1500)) return finish(sr);
        if (final || (rep && sr) || (sr && rwKnows === false)) {
          const why = [];
          if (rep && !rep.ok) why.push('reporting window: ' + rep.why); else if (!rep) why.push(notes.length ? 'reporting window: ' + [...new Set(notes)].join('; ') : 'no answer from the reporting window (open this case\u2019s report there)');
          if (sr && !sr.ok) why.push('viewer: ' + sr.why);
          return finish({ error: 'No report found. ' + why.join('. ') + '.' });
        }
      };
      bc.onmessage = (e) => {
        const d = e.data;
        if (!d || d.type !== 'impression-reply' || d.id !== id) return;
        if (d.ok) { rep = d; decide(); } else { notes.push(d.why || 'no answer'); rep = { ok: false, why: d.why || 'no answer' }; decide(); }
      };
      if (rwKnows !== false) bc.postMessage({ type: 'impression-request', id, host: location.host, t: Date.now(), current: inf.current, prior: inf.prior });
      if (cfg.impressionSr !== false) {
        srImpression(inf.prior).then((r) => r, (er) => ({ ok: false, why: er.message })).then((r) => { sr = r; srAt = Date.now(); decide(); setTimeout(() => decide(), 1550); });
      } else sr = { ok: false, why: 'SR reading is off' };
      setTimeout(() => decide(true), rwKnows === false ? 2500 : 6000);
    });
    IMP.inflight.set(inf.key, p);
    return p;
  }
  // What can be known without waiting: OnePacs's own "has a completed report" flag on the
  // prior's study, an SR for it in the viewer, and whether a reporting window holds it.
  IMP.rw = { t: 0, have: new Map(), asked: 0 };
  function impRwHas(uid) {
    if (!uid || !IMP.rw.t || Date.now() - IMP.rw.t > 30e3) return null;
    return IMP.rw.have.has(String(uid));
  }
  function impRwPing(uids) {
    if (!uids.length || Date.now() - IMP.rw.asked < 8000) return;
    IMP.rw.asked = Date.now();
    let bc = null; try { bc = new BroadcastChannel(CMP_CHANNEL_()); } catch (e) { return; }
    const id = Math.random().toString(36).slice(2), have = new Map();
    bc.onmessage = (e) => { const d = e.data; if (d && d.type === 'impression-pong' && d.id === id) for (const x of d.have || []) have.set(String(x.uid), x); };
    bc.postMessage({ type: 'impression-ping', id, host: location.host, uids });
    setTimeout(() => { try { bc.close(); } catch (e) {} IMP.rw = { t: Date.now(), have, asked: IMP.rw.asked }; for (const [k, f] of IMP.fail) if (f.uid && have.has(f.uid)) IMP.fail.delete(k); }, 700);   // a reporting window now holds it: try again
  }
  function impPrecheck(inf) {
    if (IMP.cache.has(inf.key)) return { state: 'ok' };
    const f = IMP.fail.get(inf.key);
    if (f && Date.now() - f.t < 120e3) return { state: 'none', why: f.r.error || f.r.why || 'No report found.' };
    let st = null; try { st = inf.prior.uid ? ohifStudies().find((x) => String(x.studyInstanceUid || x.studyInstanceUID || '') === String(inf.prior.uid)) : null; } catch (e) {}
    let sr = null; try { sr = cfg.impressionSr !== false ? srFindFor(inf.prior) : null; } catch (e) {}
    const hasSr = !!(sr && !sr.ambiguous);
    const rw = impRwHas(inf.prior.uid), rwRec = rw ? IMP.rw.have.get(String(inf.prior.uid)) : null;
    if (hasSr) return { state: 'ok' };
    if (rwRec && rwRec.reported === false) return { state: 'none', why: 'No report: OnePacs shows this prior as not reported yet, and there is no SR for it in the viewer.' };
    if (st && st.hasCompletedReport === false) return { state: 'none', why: 'No report: OnePacs marks this prior as having no completed report, and there is no SR for it in the viewer.' };
    if (rw === false) return { state: 'away', why: 'The report is in OnePacs, but the reporting window doesn\u2019t have this case open. Open its report there.' };
    return { state: 'ok' };
  }
  // The study date in an impression box's top bar: colored like the other dates, and never cut off
  // (a long study name is shortened instead).
  // v4.21.0: one text size for both pop-ups; the smaller lines (title bar, signature) follow it.
  const popFs = () => Math.max(13, Math.min(24, Math.round(+cfg.popFont) || 17));
  const popFont = () => popFs() + 'px/' + Math.round(popFs() * 1.35) + 'px system-ui,sans-serif';
  const popSmall = () => (popFs() - 3.5) + 'px';
  function impHeadDate(doc, text, color) {
    const d = doc.createElement('span'); d.setAttribute('data-imp-date', '1');
    d.style.cssText = 'flex:none;font-weight:700;font-variant-numeric:tabular-nums;color:' + color + ';';
    d.textContent = text || ''; if (!text) d.style.display = 'none';
    return d;
  }
  function impBox(pane, inf, opts) {
    opts = opts || {};
    impClose();
    const r = outerRect(pane);
    const W = Math.max(300, Math.min(+cfg.impressionW || 430, innerWidth - 20));
    const box = document.createElement('div');
    box.setAttribute('data-imp-box', '1');
    let pos;
    if (opts.at) pos = 'left:' + Math.round(opts.at.left) + 'px;top:' + Math.round(Math.min(opts.at.top, innerHeight - 160)) + 'px;';   // v3.93.0: beside the ring
    else if (opts.anchor) {   // v3.57.0: from the pane's button: the box's bottom-right sits just above the button
      const a = opts.anchor.getBoundingClientRect();
      pos = 'left:' + Math.max(4, Math.min(opts.anchor.dataset.side === 'left' ? a.left : a.right - W, innerWidth - W - 4)) + 'px;bottom:' + Math.max(4, Math.min(innerHeight - a.top + 4, innerHeight - 80)) + 'px;';
    } else {
      const left = IMP.pos ? IMP.pos.x : r.left + 18, top = IMP.pos ? IMP.pos.y : null;
      pos = 'left:' + Math.max(4, Math.min(left, innerWidth - W - 4)) + 'px;' + (top != null ? 'top:' + Math.max(4, Math.min(top, innerHeight - 60)) + 'px;' : 'bottom:' + Math.max(4, innerHeight - r.bottom + 22) + 'px;');
    }
    box.style.cssText = UI_BASE + 'position:fixed;z-index:2147483646;width:' + W + 'px;max-height:' + Math.round(innerHeight * 0.6) + 'px;display:flex;flex-direction:column;' + pos +
      'background:rgba(22,22,26,.95);border:1px solid ' + hexRgba(cfg.paneColorPrior || '#bf5af2', 0.75) + ';border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.6);color:#eee;font:' + popFont() + ';padding:0;';
    for (const t of ['pointerdown', 'mousedown', 'mouseup', 'click', 'contextmenu', 'wheel', 'dblclick']) box.addEventListener(t, (e) => { e.stopPropagation(); if (t === 'contextmenu') e.preventDefault(); });
    const hd = document.createElement('div');
    hd.style.cssText = 'display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:1px solid rgba(255,255,255,.1);cursor:move;font-size:' + popSmall() + ';color:#bbb;user-select:none;white-space:nowrap;';
    const grip = document.createElement('span'); grip.textContent = '⋮⋮'; grip.style.cssText = 'color:#777;letter-spacing:-2px;';
    const ttl = document.createElement('b'); ttl.setAttribute('data-imp-title', '1'); ttl.textContent = 'IMPRESSION'; ttl.style.cssText = 'color:#fff;letter-spacing:.06em;font-size:12px;';
    const sub = document.createElement('span'); sub.style.cssText = 'overflow:hidden;text-overflow:ellipsis;';
    const s = inf.prior.stamp;
    const subDate = impHeadDate(document, s ? MONTHS3[s.mo - 1] + ' ' + s.d + (s.y ? ', ' + s.y : '') : '', cfg.colorDateText || '#ff9f0a');   // same orange as the pane's date
    sub.textContent = inf.prior.desc || 'Prior';
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.title = 'Close (Esc)';
    x.style.cssText = 'margin-left:auto;flex:none;width:20px;height:20px;border-radius:10px;border:0;padding:0;background:rgba(255,255,255,.12);color:#ddd;font:12px/20px system-ui;cursor:pointer;';
    x.addEventListener('click', (e) => { e.stopPropagation(); impClose(); });
    hd.append(grip, ttl, sub, subDate, x);
    const bd = document.createElement('div'); bd.setAttribute('data-imp-body', '1');
    bd.style.cssText = 'padding:9px 12px 8px;white-space:pre-wrap;overflow:auto;flex:1 1 auto;min-height:20px;';
    const ft = document.createElement('div'); ft.setAttribute('data-imp-foot', '1');
    ft.style.cssText = 'padding:7px 12px 9px;font-size:' + popSmall() + ';color:#aab;border-top:1px solid rgba(255,255,255,.08);display:none;gap:6px;align-items:center;flex-wrap:wrap;';
    box.append(hd, bd, ft);
    box._cmpBtn = cmpBtn(document, inf); box._cmpNote = cmpNoteEl(document);   // v4.8.0; v4.11.0: in the bottom row
    // Drag by the top bar; the spot is remembered until the viewer page closes.
    hd.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target === x) return;
      const b = box.getBoundingClientRect(), dx = e.clientX - b.left, dy = e.clientY - b.top;
      try { hd.setPointerCapture(e.pointerId); } catch (er) {}
      IMP.pinned = true;
      const mv = (ev) => { const nx = Math.max(4, Math.min(ev.clientX - dx, innerWidth - b.width - 4)), ny = Math.max(4, Math.min(ev.clientY - dy, innerHeight - 40)); box.style.left = nx + 'px'; box.style.top = ny + 'px'; box.style.bottom = 'auto'; IMP.pos = { x: nx, y: ny }; };
      const up = () => { hd.removeEventListener('pointermove', mv); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up); };
      hd.addEventListener('pointermove', mv); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
    });
    IMP.el = box; IMP.pane = pane; IMP.paneKey = inf.key; IMP.pinned = !opts.hover;
    box.addEventListener('mouseenter', impKeep);
    box.addEventListener('mouseleave', () => { if (!IMP.pinned) impHideSoon(); });
    box.addEventListener('click', () => { IMP.pinned = true; });   // a click inside keeps it open
    mountUi(box);
  }
  function impFill(r, target) {   // v3.95.0: target = another box (the series window's list hover)
    const E = target || IMP.el;
    if (!E) return;
    const bd = E.querySelector('[data-imp-body]'), ft = E.querySelector('[data-imp-foot]');
    bd.textContent = ''; ft.textContent = ''; ft.style.display = 'none';
    bd.style.color = '#eee';
    // v4.11.0 (the radiologist: "put the add prior button here, kinda wide, less mouse travel"):
    // the Add Prior button sits centered in the box's bottom row, with Full report at the right.
    const D = E.ownerDocument || document;
    const addRow = (url) => {
      if (!E._cmpBtn && !url) return false;
      const row = D.createElement('div'); row.setAttribute('data-imp-actions', '1');
      row.style.cssText = 'flex:1 0 100%;display:flex;align-items:center;justify-content:center;position:relative;min-height:26px;margin-top:3px;';
      if (E._cmpBtn) row.appendChild(E._cmpBtn);
      if (url) {
        const a = D.createElement('a'); a.textContent = 'Full report ↗'; a.href = '#'; a.title = 'Opens the report page (read only) in a new window';
        a.style.cssText = (E._cmpBtn ? 'position:absolute;right:0;' : 'margin-left:auto;') + 'color:#64d2ff;text-decoration:none;cursor:pointer;';
        a.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); try { window.open(url, '_blank', 'popup,width=900,height=1000'); } catch (er) {} });
        row.appendChild(a);
      }
      ft.appendChild(row);
      if (E._cmpNote) ft.appendChild(E._cmpNote);
      return true;
    };
    if (r.loading) { bd.textContent = 'Reading the report…'; bd.style.color = '#999'; if (addRow(null)) ft.style.display = 'flex'; return; }
    if (r.error) { bd.textContent = r.error; bd.style.color = '#ffb4a8'; if (addRow(null)) ft.style.display = 'flex'; return; }
    bd.textContent = r.impression || '(No report text found.)';
    const ttl = E.querySelector('[data-imp-title]');   // v3.58.0: which section is shown
    if (ttl) {
      const sec = r.section || 'IMPRESSION';
      ttl.textContent = sec;
      ttl.style.color = sec === 'IMPRESSION' ? '#fff' : '#ffd60a';
      ttl.title = sec === 'IMPRESSION' ? '' : 'No IMPRESSION in this report: showing ' + (sec === 'LAST SECTION' ? 'its last section' : 'its ' + sec) + ' instead';
      if (sec !== 'IMPRESSION' && sec !== 'CONCLUSION') ttl.textContent = sec + ' (no impression)';
    }
    const tag = (txt, color) => { const t = document.createElement('span'); t.textContent = txt; t.style.cssText = 'font-size:10.5px;font-weight:700;color:' + color + ';border:1px solid ' + color + ';border-radius:6px;padding:0 5px;'; ft.appendChild(t); };
    if (r.status) tag(String(r.status).toUpperCase(), /final/i.test(r.status) ? '#30d158' : '#ff9f0a');
    if (r.addendum) tag('ADDENDUM', '#ff9f0a');
    if (r.source === 'sr') { tag('SR', '#64d2ff'); const t = ft.lastChild; t.title = 'Read from the SR report object in the viewer (' + (r.how || '') + ')'; }
    const sg = document.createElement('span');
    if (r.signedAt || r.signer) {
      sg.append((r.sigKind === 'dictated' ? 'Dictated ' : 'Signed ') + (r.signedAt ? r.signedAt + ' ' : ''));
      if (r.signer) { sg.append('by '); const b = document.createElement('b'); b.textContent = r.signer; b.style.color = '#fff'; sg.appendChild(b); }
    } else sg.textContent = 'Signature line not found';
    ft.appendChild(sg);
    addRow(r.url || null);
    ft.style.display = 'flex';
  }
  // v3.95.0 (the radiologist): in the series window's study list, hovering a prior's modality box
  // shows that prior's impression in a box beside it (any listed prior, hung or not). The box is
  // outlined in the prior color when a report is available and dimmed when OnePacs says there
  // is none, so the two can be told apart at a glance. Nothing is fetched until the hover.
  const SWIMP = { el: null, t: 0, hideT: 0, uids: new Map() };
  function swImpInf(s, studies) {
    let uid = s.uid || SWIMP.uids.get(s.key) || '';
    if (!uid) { try { uid = ohifUidOf(s, ohifStudies()) || ''; } catch (e) {} if (uid) { SWIMP.uids.set(s.key, uid); capMap(SWIMP.uids, 400); } }
    const cur = (studies || []).find((x) => x.current);
    const stamp = stampOf(s.key);
    return { prior: { stamp, desc: s.desc, mod: s.mod, uid: String(uid || '') }, current: cur ? { stamp: stampOf(cur.key), desc: cur.desc, mod: cur.mod, uid: cmpCurUid(cur) } : null, isCurrent: !!s.current, key: s.desc + '|' + JSON.stringify(stamp) + '|' + (uid || '') };
  }
  function swImpOn() { return cfg.enabled && cfg.priorImpression !== false && cfg.impressionList !== false; }
  function swImpEnter(n) { clearTimeout(SWIMP.hideT); clearTimeout(SWIMP.t); SWIMP.t = setTimeout(() => swImpShow(n), 180); }
  function swImpLeave() { clearTimeout(SWIMP.t); clearTimeout(SWIMP.hideT); SWIMP.hideT = setTimeout(swImpHide, 300); }
  function swImpHide() { clearTimeout(SWIMP.t); if (SWIMP.el) { try { SWIMP.el.remove(); } catch (e) {} } SWIMP.el = null; }
  function swImpShow(n) {
    if (!swImpOn() || !n.isConnected) return;
    const doc = n.ownerDocument, win = doc.defaultView; if (!win) return;
    let studies = null; try { studies = swStudies(); } catch (e) {}
    const s = (studies || []).find((x) => x.key === n.dataset.key);
    if (!s || s.current || s.linked) return;
    const inf = swImpInf(s, studies);
    if (!inf.prior.stamp && !inf.prior.uid) return;
    swImpHide();
    const m = n.querySelector('.mod').getBoundingClientRect();
    const left = Math.round(m.right + 8), W = Math.max(240, Math.min(+cfg.impressionW || 430, win.innerWidth - left - 8));
    const box = doc.createElement('div');
    box.setAttribute('data-imp-box', 'list');
    box.style.cssText = 'position:fixed;z-index:99999;left:' + Math.max(4, Math.min(left, win.innerWidth - W - 4)) + 'px;top:' + Math.max(6, Math.round(m.top)) + 'px;width:' + W + 'px;max-height:' + Math.round(win.innerHeight * 0.7) + 'px;display:flex;flex-direction:column;box-sizing:border-box;' +
      'background:rgba(22,22,26,.97);border:1px solid ' + hexRgba(cfg.paneColorPrior || '#bf5af2', 0.75) + ';border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.6);color:#eee;font:' + popFont() + ';text-align:left;cursor:default;';
    const hd = doc.createElement('div');
    hd.style.cssText = 'display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:1px solid rgba(255,255,255,.1);font-size:' + popSmall() + ';color:#bbb;white-space:nowrap;';
    const ttl = doc.createElement('b'); ttl.setAttribute('data-imp-title', '1'); ttl.textContent = 'IMPRESSION'; ttl.style.cssText = 'color:#fff;letter-spacing:.06em;font-size:12px;';
    const sub = doc.createElement('span'); sub.style.cssText = 'overflow:hidden;text-overflow:ellipsis;';
    sub.textContent = s.desc || 'Prior';
    hd.append(ttl, sub, impHeadDate(doc, swDateShow(s.dateText), cfg.colorListDate || '#e0a050'));   // same amber as the list's dates
    const bd = doc.createElement('div'); bd.setAttribute('data-imp-body', '1');
    bd.style.cssText = 'padding:9px 12px 8px;white-space:pre-wrap;overflow:auto;flex:1 1 auto;min-height:20px;';
    const ft = doc.createElement('div'); ft.setAttribute('data-imp-foot', '1');
    ft.style.cssText = 'padding:7px 12px 9px;font-size:' + popSmall() + ';color:#aab;border-top:1px solid rgba(255,255,255,.08);display:none;gap:6px;align-items:center;flex-wrap:wrap;';
    box.append(hd, bd, ft);
    box._cmpBtn = cmpBtn(doc, inf); box._cmpNote = cmpNoteEl(doc);   // v4.8.0; v4.11.0: in the bottom row
    for (const t of ['click', 'mousedown', 'dblclick']) box.addEventListener(t, (e) => e.stopPropagation());
    box.addEventListener('mouseenter', () => { clearTimeout(SWIMP.hideT); });
    box.addEventListener('mouseleave', () => swImpLeave());
    doc.body.appendChild(box);
    SWIMP.el = box;
    const fit = () => { try { const r = box.getBoundingClientRect(); if (r.bottom > win.innerHeight - 6) box.style.top = Math.max(6, Math.round(win.innerHeight - 6 - r.height)) + 'px'; } catch (e) {} };
    const fill = (r) => { if (SWIMP.el !== box) return; impFill(r, box); fit(); };
    const hit = IMP.cache.get(inf.key);
    if (hit) { fill(hit); return; }
    const pre = impPrecheck(inf);
    if (pre.state === 'none') { fill({ error: pre.why }); return; }
    fill({ loading: true });
    impFetch(inf).then((r) => { fill(r); try { swImpMarks(true); } catch (e) {} });
  }
  // v4.8.0 (the radiologist, Dec 20): "Add as comparison" in the impression box (series window
  // list hover and the pane box), so a prior read there can be made the report's comparison
  // without the trip to the reporting window's Study History. It asks the reporting window, on
  // the same channel as the automatic toggle, to switch that prior's comparison toggle ON. It
  // never switches one off. On opening, the box asks whether the toggle is already on.
  function cmpCurUid(cur) {
    if (!cur) return '';
    if (cur.uid) return String(cur.uid);
    try { return String(ohifUidOf(cur, ohifStudies()) || ''); } catch (e) { return ''; }
  }
  function cmpAsk(inf, add) {
    return new Promise((resolve) => {
      let bc = null; try { bc = new BroadcastChannel(CMP_CHANNEL_()); } catch (e) {}
      if (!bc) { resolve({ state: 'none', why: 'The viewer could not reach the reporting window.' }); return; }
      const id = Math.random().toString(36).slice(2);
      let other = null, done = false;
      const end = (r) => { if (done) return; done = true; try { bc.close(); } catch (e) {} resolve(r); };
      bc.onmessage = (e) => {
        const d = e.data; if (!d || d.type !== 'compare-reply' || d.id !== id) return;
        if (d.state === 'on' || d.state === 'off') end(d); else other = other || d;   // a window that holds the prior wins over one that can't
      };
      bc.postMessage({ type: add ? 'compare-add' : 'compare-state', id, host: location.host, t: Date.now(), current: inf.current, prior: inf.prior });
      setTimeout(() => end(other || { state: 'none', why: 'No reporting window answered. Open this case\u2019s report in OnePacs, then try again.' }), add ? 2600 : 1400);
    });
  }
  function cmpWhy(w) {
    const m = { 'prior not in Study History': 'This prior is not in the report\u2019s Study History.', 'more than one row matches, left alone': 'Two Study History rows match this prior, so neither was switched on. Use the toggle in Study History.', 'that row is linked to this report, not a comparison': 'This exam is linked to the report (read together), so it is not a comparison.', 'that prior\u2019s row is not showing': 'This prior\u2019s row is not showing in Study History (scrolled away or filtered out). Show it there, then try again.', 'that row is the current study': 'That row is the study being read.', 'toggle not found in the row': 'The comparison toggle was not found in that Study History row.' };
    return m[w] || String(w || 'Not added.');
  }
  function cmpNoteEl(doc) {
    const n = doc.createElement('div'); n.setAttribute('data-cmp-note', '1');
    n.style.cssText = 'display:none;flex:1 0 100%;box-sizing:border-box;padding:5px 9px;border-radius:7px;font-size:12.5px;line-height:17px;color:#ffb4a8;background:rgba(255,69,58,.1);white-space:normal;text-align:center;';
    return n;
  }
  function cmpBtn(doc, inf) {
    if (cfg.impressionCompare === false || !inf || inf.isCurrent || (!inf.prior.uid && !inf.prior.stamp)) return null;
    const b = doc.createElement('button'); b.type = 'button'; b.setAttribute('data-cmp-btn', '');
    const base = 'flex:none;min-width:150px;height:25px;padding:0 16px;border-radius:7px;font:600 12.5px/23px system-ui,sans-serif;cursor:pointer;white-space:nowrap;';
    const pc = cfg.paneColorPrior || '#bf5af2';
    let state = '';
    const note = (t) => { const box = b.closest('[data-imp-box]'); const n = box && box.querySelector('[data-cmp-note]'); if (n) { n.textContent = t || ''; n.style.display = t ? 'block' : 'none'; } };
    const set = (st, why) => {
      state = st; b.dataset.cmpBtn = st;
      if (st === 'on') { b.textContent = '\u2713 Prior added'; b.title = 'This prior is the report\u2019s comparison (its toggle in Study History is on). To remove it, use that toggle.'; b.style.cssText = base + 'border:1px solid rgba(48,209,88,.8);background:rgba(48,209,88,.16);color:#30d158;cursor:default;'; }
      else if (st === 'busy') { b.textContent = 'Adding\u2026'; b.title = ''; b.style.cssText = base + 'border:1px solid ' + hexRgba(pc, 0.6) + ';background:transparent;color:#bbb;cursor:progress;'; }
      else { b.textContent = st === 'no' ? '\u21bb Add Prior' : 'Add Prior'; b.title = st === 'no' ? (why || '') + ' Click to try again.' : 'Switch this prior\u2019s comparison toggle ON in the open report\u2019s Study History'; b.style.cssText = base + 'border:1px solid ' + hexRgba(pc, 0.9) + ';background:' + hexRgba(pc, 0.22) + ';color:#fff;'; }
    };
    set('');
    b.addEventListener('mousedown', (e) => e.stopPropagation());
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (state === 'busy' || state === 'on') return;
      set('busy'); note('');
      cmpAsk(inf, true).then((r) => {
        if (!b.isConnected) return;
        if (r.state === 'on') { set('on'); console.log('[Pan-revert] comparison: added from the impression box: ' + (inf.prior.desc || '')); }
        else { const w = cmpWhy(r.why); set('no', w); note('Not added: ' + w); }
      });
    });
    cmpAsk(inf, false).then((r) => { if (state === '' && r.state === 'on') set('on'); });
    return b;
  }
  // The outline / dimming on each prior's modality box, from what is known without fetching.
  function swImpMarks(force) {
    const doc = swDoc(); if (!doc) return [];
    if (!force && Date.now() - (SWIMP.at || 0) < 4000) return SWIMP.last || [];   // light: every 4 s is plenty
    SWIMP.at = Date.now();
    const rows = [...doc.querySelectorAll('.study[data-key]')];
    const on = swImpOn();
    let studies = null; if (on) { try { studies = swStudies(); } catch (e) {} }
    const uids = [];
    for (const n of rows) {
      const m = n.querySelector('.mod'); if (!m) continue;
      const s = on && studies ? studies.find((x) => x.key === n.dataset.key) : null;
      let st = '';
      if (s && !s.current && !s.linked) {
        const inf = swImpInf(s, studies);
        if (inf.prior.uid) uids.push(inf.prior.uid);
        st = inf.prior.stamp || inf.prior.uid ? impPrecheck(inf).state : '';
      }
      if (n.dataset.rpt === st) continue;
      n.dataset.rpt = st;
      m.style.boxShadow = st === 'ok' ? 'inset 0 0 0 1.5px ' + hexRgba(cfg.paneColorPrior || '#bf5af2', 0.95) : '';
      m.style.opacity = st === 'none' ? '0.4' : '';
      m.style.cursor = st ? 'help' : '';
    }
    if (!on) swImpHide();
    SWIMP.last = uids;
    return uids;
  }
  // ---------------------------------------------------------------------------
  // v4.9.0 Clinical history (owner + the radiologist, Dec 20): OnePacs shows the DICOM history
  // in small blue text at the viewer's top left, and nothing at all when the history is only on
  // the order. A "📋 History" chip in the toolbar row (never on the image) opens a larger box
  // with both: the order's history, read from the open reporting window (same BroadcastChannel
  // as the impression; nothing is clicked there, nothing goes to localStorage: it is PHI), and
  // the history in the current study's own DICOM tags. Hover shows it, click keeps it open.
  // In the series window, hovering the CURRENT study's gray modality box shows the same box.
  // ---------------------------------------------------------------------------
  const HIST = { chip: null, el: null, pinned: false, hideT: 0, showT: 0, order: new Map(), asked: new Map(), lw: null, lwHideT: 0, lwT: 0, lastWhere: [] };
  const HIST_TAGS = [['x001021b0', 'Additional patient history'], ['x00321030', 'Reason for study'], ['x00401002', 'Reason for requested procedure'], ['x00081080', 'Admitting diagnoses'], ['x00401400', 'Requested procedure comments'], ['x00402400', 'Service request comments'], ['x00324000', 'Study comments']];
  const HIST_KEY_RE = /hist|reason|indicat|clinic|complaint|symptom|admitting|diagnos/i;
  const HIST_SKIP_KEY_RE = /uid|date|time|url|^id$|Id$|_id$|pk$|count|flag|include|study.?history|priors?/i;
  const histNorm = (t) => String(t == null ? '' : t).replace(/<[^>]{0,200}>/g, ' ').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  const histKeyLabel = (k) => String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.]+/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  function histOn() { return cfg.enabled && cfg.clinicalHistory !== false; }
  function histCurUid() { try { refreshPriorMemo(); } catch (e) {} return String(priorMemo.curUid || ''); }
  // v4.9.0 (owner): the chip follows the SELECTED pane, so a prior shows its own history too.
  function histTarget() {
    const cur = histCurUid();
    let uid = '';
    try { const ps = swPanes(); const i = swActiveIndex(ps); if (ps[i]) uid = String(paneIds(ps[i], i).study || ''); } catch (e) {}
    if (!uid) uid = cur;
    const isCur = !!uid && (uid === cur || !!(swCurMemo.uids && swCurMemo.uids.has(uid)));
    let sub = '';
    if (isCur) sub = histSubText();
    else {
      try { const st = ohifStudies().find((x) => String(x.studyInstanceUid || x.studyInstanceUID || '') === uid); if (st) { const d = stampOfDicom(st.studyDate, st.studyTime); sub = 'PRIOR \u00b7 ' + (st.studyDescription || '') + (d ? ' \u00b7 ' + MONTHS3[d.mo - 1] + ' ' + d.d + (d.y ? ', ' + d.y : '') : ''); } } catch (e) {}
      if (!sub) sub = 'PRIOR';
    }
    return { uid, isCur, sub };
  }
  function histTargetOf(uid, pane) {   // v4.10.0: a given pane's study
    const cur = histCurUid();
    const isCur = !!uid && (uid === cur || !!(swCurMemo.uids && swCurMemo.uids.has(uid)));
    let sub = '';
    if (isCur && uid === cur) sub = histSubText();
    else {
      try { const st = ohifStudies().find((x) => String(x.studyInstanceUid || x.studyInstanceUID || '') === uid); if (st) { const d = stampOfDicom(st.studyDate, st.studyTime); sub = (isCur ? '' : 'PRIOR \u00b7 ') + (st.studyDescription || '') + (d ? ' \u00b7 ' + MONTHS3[d.mo - 1] + ' ' + d.d + (d.y ? ', ' + d.y : '') : ''); } } catch (e) {}
      if (!sub) sub = isCur ? 'Current study' : 'PRIOR';
    }
    return { uid, isCur, sub, pane };
  }
  function histCount(uid) {   // items known for a study: images (memo 4 s) + order (when answered)
    HIST.cnt = HIST.cnt || new Map();
    let m = HIST.cnt.get(uid);
    if (!m || Date.now() - m.t > 4000) { let v = 0; try { v = histDicom(uid).list.length; } catch (e) {} m = { t: Date.now(), n: v }; HIST.cnt.set(uid, m); capMap(HIST.cnt, 40); }
    const o = HIST.order.get(uid);
    return { n: m.n + (o && !o.pending ? o.list.length : 0), known: !!(o && !o.pending && o.answered) };
  }
  // v4.10.0 (owner: "on the top left of every viewing pane, similar to where it's shown now but as a
  // button to hover over like the impression button instead of a paragraph of text"). Our own fixed
  // element over the pane (OnePacs's DOM untouched), placed where OnePacs's blue history line was,
  // else just below OnePacs's top-left text, else near the pane's top-left corner.
  HIST.btns = new Map();
  function histBtnFor(pane) {
    let b = HIST.btns.get(pane);
    if (b) return b;
    b = document.createElement('button'); b.type = 'button';
    b.setAttribute('data-pan-revert-ui', '1'); b.setAttribute('data-hist-btn', '1');
    b.addEventListener('mouseenter', () => { clearTimeout(HIST.hideT); clearTimeout(HIST.showT); HIST.showT = setTimeout(() => { const u = b.dataset.uid; if (u) histOpen(false, histTargetOf(u, pane), b); }, 120); });
    b.addEventListener('mouseleave', () => { clearTimeout(HIST.showT); if (HIST.el && !HIST.pinned) histHideSoon(); });
    b.addEventListener('click', (e) => { e.stopPropagation(); const u = b.dataset.uid; if (!u) return; if (HIST.el && HIST.anchor === b && HIST.pinned) histClose(); else if (HIST.el && HIST.anchor === b) HIST.pinned = true; else histOpen(true, histTargetOf(u, pane), b); });
    for (const t of ['pointerdown', 'mousedown', 'mouseup', 'dblclick', 'contextmenu', 'wheel']) b.addEventListener(t, (e) => e.stopPropagation());
    HIST.btns.set(pane, b);
    return b;
  }
  function histBtnSpot(pane, r) {
    let root = pane; for (let k = 0; k < 5 && root.parentElement && !root.querySelector('.imageViewerViewportOverlay'); k++) root = root.parentElement;
    const ov = root.querySelector('.imageViewerViewportOverlay');
    const inPane = (q) => q && q.width > 0 && q.height > 0 && q.left >= r.left - 4 && q.top >= r.top - 4 && q.bottom <= r.top + r.height * 0.5;
    if (ov) {
      const hid = ov.querySelector('.topleft .prv-hist-hide, [class*="topLeft"] .prv-hist-hide');
      const hq = hid && hid.getBoundingClientRect();
      if (inPane(hq)) return { left: hq.left, top: hq.top };
      let bottom = 0, left = Infinity;
      for (const bl of ov.querySelectorAll('.topleft, [class*="topLeft"]')) for (const x of bl.querySelectorAll('*')) {
        if (x.children.length || x.closest('[data-pan-revert-ui]') || x.classList.contains('prv-hist-hide') || !(x.textContent || '').trim()) continue;
        const q = x.getBoundingClientRect(); if (!inPane(q)) continue;
        bottom = Math.max(bottom, q.bottom); left = Math.min(left, q.left);
      }
      if (bottom) return { left, top: bottom + 3 };
    }
    return { left: r.left + 8, top: r.top + 8 };
  }
  // v4.16.0 (the radiologist: "a lateral mouse move to a vertical target"): a tall see-through
  // outline at the pane's left edge, centered at mid-height. It slides up or down (then shrinks) to
  // stay off anything already written there: the left/right side letter, corner text, the
  // Impression button.
  const HIST_TALL = { w: 34, h: 140, gap: 4 };   // v4.21.0: as large as the Impression pill (easier to hit)
  function histTallSpot(pane, r) { return sideSpot(pane, r, r.left, r.left + HIST_TALL.gap + HIST_TALL.w + 2, [HIST_TALL.h, 105, 76]); }
  // The free place nearest to mid-height in the strip x0..x1 of a pane, for the first height that fits.
  function sideSpot(pane, r, x0, x1, heights) {
    const busy = [];
    const add = (q) => { if (q.width > 0 && q.height > 0 && q.left < x1 && q.right > x0 && q.bottom > r.top && q.top < r.bottom) busy.push([q.top - 4, q.bottom + 4]); };
    let root = pane; for (let k = 0; k < 5 && root.parentElement && !root.querySelector('.imageViewerViewportOverlay'); k++) root = root.parentElement;
    for (const x of root.querySelectorAll('*')) {
      if (x.children.length || x.closest('[data-pan-revert-ui]') || x.classList.contains('prv-hist-hide') || !(x.textContent || '').trim()) continue;
      add(x.getBoundingClientRect());
    }
    for (const x of document.querySelectorAll('[data-imp-btn]')) if (x.style.display !== 'none') add(x.getBoundingClientRect());
    const mid = r.top + r.height / 2;
    for (const h of heights) {
      const lo = r.top + 4, hi = r.bottom - 4 - h, want = mid - h / 2;
      const ok = [want, ...busy.map((b) => b[0] - h), ...busy.map((b) => b[1])]
        .filter((t) => t >= lo && t <= hi && !busy.some((b) => t < b[1] && t + h > b[0]))
        .sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
      if (ok.length) return { top: ok[0], h };
    }
    const h = heights[heights.length - 1];
    return { top: mid - h / 2, h };
  }
  function histPaneTick() {
    const on = histOn() && cfg.historyPaneBtn !== false;
    const tall = cfg.historyBtnShape !== 'pill', shape = tall ? 'tall' : 'pill';
    const keep = new Set();
    if (on) {
      const panes = swPanes();
      panes.forEach((pane, i) => {
        if (!pane.isConnected || !paneOf(pane)) return;
        const r = outerRect(pane);
        if (r.width < 140 || r.height < 100) return;
        let uid = ''; try { uid = String(paneIds(pane, i).study || ''); } catch (e) {}
        if (!uid) return;
        const b = histBtnFor(pane);
        if (b.dataset.uid !== uid) { b.dataset.uid = uid; histOrder(uid).then(() => { try { histPaneTick(); } catch (e) {} }); }
        else { const o = HIST.order.get(uid); if (o && !o.pending && !o.answered && Date.now() - o.t > 15e3) histOrder(uid); }
        const c = histCount(uid), tg = histTargetOf(uid, pane);
        const col = tg.isCur ? cfg.paneColorCur || '#0a84ff' : cfg.paneColorPrior || '#bf5af2';
        const st = c.n ? 'ok' : c.known ? 'none' : 'wait';
        if (b.dataset.st !== st || b.dataset.cur !== String(tg.isCur) || b.dataset.shape !== shape) {
          b.dataset.shape = shape; b.dataset.st = st; b.dataset.cur = String(tg.isCur);
          // aria-label, not title: the browser's white tooltip covered the History box.
          b.setAttribute('aria-label', (tg.isCur ? 'Current study' : 'Prior') + ': ' + (st === 'none' ? 'no history found' : 'clinical history'));
          const base = UI_BASE + 'position:fixed;z-index:2147483645;cursor:pointer;white-space:nowrap;';
          if (tall) {
            b.textContent = 'History';
            b.style.cssText = base + 'display:flex;align-items:center;justify-content:center;box-sizing:border-box;width:' + HIST_TALL.w + 'px;padding:0;border-radius:999px;background:transparent;writing-mode:vertical-rl;transform:rotate(180deg);font:700 15px/1 system-ui,sans-serif;letter-spacing:.04em;text-shadow:0 0 3px #000,0 0 3px #000;' +
              'border:2px solid ' + (st === 'ok' ? col : 'rgba(150,150,150,.45)') + ';color:' + (st === 'ok' ? col : 'rgba(170,170,170,.6)') + ';';
          } else {
            b.textContent = '\ud83d\udccb History';
            b.style.cssText = base + 'display:block;padding:2px 9px;border-radius:9px;font:600 12px/1.35 system-ui,sans-serif;' +
              'border:1px solid ' + (st === 'ok' ? col : 'rgba(150,150,150,.6)') + ';background:' + (st === 'ok' ? hexRgba(col, 0.3) : 'rgba(20,20,20,.75)') + ';color:' + (st === 'ok' ? '#fff' : '#999') + ';';
          }
        }
        if (tall) {
          const sp = histTallSpot(pane, r);
          b.style.height = sp.h + 'px';
          b.style.left = Math.round(r.left + HIST_TALL.gap) + 'px';
          b.style.top = Math.round(sp.top) + 'px';
        } else {
          const sp = histBtnSpot(pane, r);
          b.style.left = Math.round(Math.max(r.left + 2, Math.min(sp.left, r.right - 110))) + 'px';
          b.style.top = Math.round(Math.max(r.top + 2, Math.min(sp.top, r.bottom - 30))) + 'px';
        }
        b.style.right = 'auto'; b.style.bottom = 'auto';
        mountUi(b);
        keep.add(pane);
      });
    }
    for (const [p, b] of HIST.btns) if (!keep.has(p)) { if (HIST.anchor === b) histClose(); b.remove(); HIST.btns.delete(p); }
    // A box opened from a pane closes when that pane shows another study now.
    if (HIST.el && HIST.from === 'pane' && HIST.anchor && (!HIST.anchor.isConnected || HIST.anchor.dataset.uid !== HIST.elUid)) histClose();
  }
  // ---------------------------------------------------------------------------
  // Series arrows (v4.23.0, the radiologist's sketch): most people have no left-hand device and no
  //   extra mouse buttons, and dragging a series over for every change is slow. Two see-through
  //   outline arrows inside the right edge of every pane: up = previous series, down = next, the
  //   same steps as Page Up/Down (swStep: series window order, priors follow by Link). They act on
  //   their own pane and select it. Like the History button they are the script's own fixed
  //   elements (OnePacs's DOM untouched) and stay off the side letters and corner text.
  //   They never get in the way of the image under them: a drag that starts elsewhere passes
  //   through, and the wheel scrolls the pane.
  // ---------------------------------------------------------------------------
  const SNV = { els: new Map(), css: false };   // pane number -> element (OHIF may swap a pane's element on a load)
  const SNAV = { w: 48, inset: 28, h: 132 };    // inset: OnePacs's slice slider sits at the pane's right edge
  function navPaneOf(t) {   // the pane an arrow belongs to, by where the arrow is now
    const n = t && t.closest && t.closest('[data-series-nav]'); if (!n) return null;
    const q = n.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2;
    return swPanes().find((p) => { const r = outerRect(p); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; }) || null;
  }
  function navCss() {
    if (SNV.css) return; SNV.css = true;
    const st = document.createElement('style');
    st.textContent = '[data-series-nav]{position:fixed;z-index:2147483644;width:' + SNAV.w + 'px;padding:0;border:0;background:transparent;pointer-events:none;color:var(--nav)}' +
      '[data-series-nav] button{all:unset;position:absolute;left:0;width:36px;height:calc(50% - 4px);cursor:pointer;pointer-events:auto;opacity:.85;transition:opacity .12s}' +
      '[data-series-nav] button[data-dir="-1"]{top:0}[data-series-nav] button[data-dir="1"]{bottom:0}' +
      '[data-series-nav] button:hover{opacity:1}[data-series-nav] svg{display:block;width:100%;height:100%;pointer-events:none;overflow:visible}' +
      '[data-series-nav] path{fill:transparent;stroke:currentColor;stroke-width:2;stroke-linejoin:round;filter:drop-shadow(0 0 1.5px #000)}' +
      '[data-series-nav] button:active path{fill:currentColor;fill-opacity:.45}' +
      '[data-series-nav] span{position:absolute;right:0;top:0;height:100%;width:12px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;white-space:nowrap;font:600 11px/12px system-ui,sans-serif;letter-spacing:.03em;opacity:.85;text-shadow:0 0 3px #000,0 0 3px #000}' +
      'html[data-nav-thru] [data-series-nav] button{pointer-events:none}';
    document.head.appendChild(st);
    // A press that starts anywhere else (a W/L or Pan drag, a thumbnail on its way to a pane) passes
    // through the arrows until the button is up. pointercancel is not the end: it also comes when a
    // browser drag begins.
    const thru = (on) => { const h = document.documentElement; if (on) h.setAttribute('data-nav-thru', '1'); else if (h.hasAttribute('data-nav-thru')) h.removeAttribute('data-nav-thru'); };
    window.addEventListener('pointerdown', (e) => { if (!(e.target.closest && e.target.closest('[data-series-nav]'))) thru(true); }, true);
    window.addEventListener('pointerup', (e) => { if (!e.buttons) thru(false); }, true);
    window.addEventListener('pointermove', (e) => { if (!e.buttons) thru(false); }, { capture: true, passive: true });
    for (const t of ['dragend', 'drop']) window.addEventListener(t, () => thru(false), true);
  }
  function navStep(el, dir) {
    const pane = navPaneOf(el), i = pane ? swPanes().indexOf(pane) : -1;
    if (i < 0 || !cfg.enabled) return;
    if (swActiveIndex(swPanes()) !== i) swSelectPane(i);
    console.log('[Pan-revert] series arrow ' + (dir > 0 ? 'down' : 'up') + ' on pane ' + (i + 1));
    if (swBusy) return;                      // the last step is still loading (same as the keys)
    try { cmpPick(i); } catch (e) {}         // a prior stepped by hand counts as used, as with Page Up/Down
    swStep(dir, i);
  }
  function navWheel(e) {   // the pane under the arrow scrolls as if the arrow were not there
    const pane = navPaneOf(e.target); if (!pane || e.ctrlKey) return;
    e.preventDefault(); e.stopPropagation();
    const f = isFlipped(pane) ? -1 : 1, i0 = stackIndex(pane);
    const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, deltaX: e.deltaX, deltaY: e.deltaY * f, deltaMode: e.deltaMode, shiftKey: e.shiftKey, altKey: e.altKey });
    for (const [k, v] of [['wheelDelta', e.wheelDelta * f], ['wheelDeltaY', e.wheelDeltaY * f]]) { try { Object.defineProperty(ev, k, { value: v }); } catch (er) {} }
    (pane.querySelector('canvas') || pane).dispatchEvent(ev);
    const ct = PAGE.cornerstoneTools;
    if (e.deltaY && i0 != null && stackIndex(pane) === i0 && ct && typeof ct.scroll === 'function') { try { ct.scroll(pane, e.deltaY * f > 0 ? 1 : -1); } catch (er) {} }
    try { CMPU.actAt = Date.now(); cmpUsePane(swPanes().indexOf(pane)); } catch (er) {}
  }
  function navFor(i) {
    let n = SNV.els.get(i);
    if (n) return n;
    navCss();
    n = document.createElement('div'); n.setAttribute('data-pan-revert-ui', '1'); n.setAttribute('data-series-nav', '1');
    n.style.cssText = UI_BASE;
    for (const dir of [-1, 1]) {
      const b = document.createElement('button'); b.type = 'button'; b.tabIndex = -1; b.dataset.dir = String(dir);
      b.setAttribute('aria-label', dir < 0 ? 'Previous series' : 'Next series');
      b.innerHTML = '<svg viewBox="0 0 36 62" preserveAspectRatio="xMidYMid meet"><path d="M18 2 L34 22 H25 V60 H11 V22 H2 Z"' + (dir > 0 ? ' transform="rotate(180 18 31)"' : '') + '/></svg>';
      b.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });   // the keyboard stays with the viewer
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); });
      for (const t of ['pointerdown', 'dblclick']) b.addEventListener(t, (e) => e.stopPropagation());
      b.addEventListener('wheel', navWheel, { passive: false });
      b.addEventListener('click', (e) => { e.stopPropagation(); navStep(n, dir); });
      n.appendChild(b);
    }
    const t = document.createElement('span'); t.textContent = 'Series Nav'; n.appendChild(t);
    SNV.els.set(i, n);
    return n;
  }
  function navTick() {
    const keep = new Set();
    if (cfg.enabled && cfg.seriesArrows !== false) {
      const cur = histCurUid();
      swPanes().forEach((pane, i) => {
        if (!pane.isConnected || !paneOf(pane)) return;   // empty slot
        const r = outerRect(pane);
        if (r.width < 200 || r.height < 160) return;
        let uid = ''; try { uid = String(paneIds(pane, i).study || ''); } catch (e) {}
        if (!uid) return;
        const n = navFor(i); keep.add(i);
        const isCur = uid === cur || !!(swCurMemo.uids && swCurMemo.uids.has(uid));
        n.style.setProperty('--nav', isCur ? cfg.paneColorCur || '#0a84ff' : cfg.paneColorPrior || '#bf5af2');
        // While the pointer is on an arrow it stays put, so repeated clicks land (the next series may
        // have a side letter in another place), unless the pane itself moved.
        const box = [r.left, r.top, r.right, r.bottom].map(Math.round).join();
        if (!(n.dataset.box === box && n.isConnected && n.querySelector('button:hover'))) {
          const x1 = r.right - SNAV.inset, sp = sideSpot(pane, r, x1 - SNAV.w - 2, x1 + 2, [SNAV.h, 104, 80]);
          n.dataset.box = box;
          n.style.height = sp.h + 'px'; n.style.left = Math.round(x1 - SNAV.w) + 'px'; n.style.top = Math.round(sp.top) + 'px';
          n.style.right = 'auto'; n.style.bottom = 'auto';
        }
        mountUi(n);
      });
    }
    for (const [i, n] of SNV.els) if (!keep.has(i)) { n.remove(); SNV.els.delete(i); }
  }
  function histTick() {
    try { histHideBlue(); } catch (e) {}
    try { histPaneTick(); } catch (e) {}
    try { histListMark(); } catch (e) {}
    histChipRender();
  }
  // v4.16.0 (the radiologist: "if there's no outline, no reason to look"): in the series window the
  // current study's modality icon has a blue outline only when a history was found. `outline`, so
  // the priors' purple report cue (box-shadow) is untouched.
  function histListMark() {
    const doc = swDoc(); if (!doc) return;
    const uid = histOn() && cfg.historyList !== false ? histCurUid() : '';
    if (uid) { const o = HIST.order.get(uid); if (!o || (!o.pending && !o.answered && Date.now() - o.t > 15e3)) histOrder(uid).then(() => { try { histListMark(); } catch (e) {} }); }
    const any = !!uid && histCount(uid).n > 0;
    for (const n of doc.querySelectorAll('.study[data-key]')) {
      const m = n.querySelector('.mod'); if (!m) continue;
      const v = any && n.classList.contains('cur') ? '1' : '';
      if ((m.dataset.hist || '') === v) continue;
      m.dataset.hist = v;
      m.style.outline = v ? '2.5px solid ' + (cfg.paneColorCur || '#0a84ff') : '';
      m.style.outlineOffset = v ? '1px' : '';
    }
  }
  // v4.9.0 (owner): the box replaces OnePacs's small blue history line at the top left of each
  // pane, so that line is hidden (visibility only; OnePacs's text is untouched and comes back
  // when the switch or the chip is off).
  // v4.13.1 (owner, real prior): OnePacs draws its WHOLE top-left block in blue (name, ID, history),
  // so color picked up the name and ID too. Only OnePacs's history line counts now: it ends in
  // "(Hx)" ("lymphoma (Hx)"), or starts with "Hx:" / "History:" / "Clinical history:".
  // v4.13.2 (owner): "(Hx)" = the ORDER history, "(DICOM Hx)" = the images' history; one line can hold
  // both: "A (Hx) / B (DICOM Hx)".
  const HX_LINE_RE = /\(\s*(dicom\s+)?hx\s*\)|^\s*hx\s*[:\-]|^\s*(clinical\s+)?history\s*:/i;
  function hxParts(t) {   // null = no tags; else [{ kind: 'order' | 'dicom', text }]
    t = String(t || '');
    if (!/\(\s*(dicom\s+)?hx\s*\)/i.test(t)) return null;
    const out = [], re = /([\s\S]*?)\(\s*(dicom\s+)?hx\s*\)/gi;
    let m, last = 0;
    while ((m = re.exec(t))) { const x = m[1].replace(/^\s*\/\s*/, '').trim(); if (x) out.push({ kind: m[2] ? 'dicom' : 'order', text: x }); last = re.lastIndex; }
    const rest = t.slice(last).replace(/^\s*\/\s*/, '').trim();
    if (rest) out.push({ kind: 'dicom', text: rest });
    return out;
  }
  const hxText = (t) => String(t || '').replace(/\s*\(\s*hx\s*\)\s*$/i, '').replace(/^\s*(hx|(clinical\s+)?history)\s*[:\-]\s*/i, '').trim();
  function histHideBlue() {
    const on = histOn() && (cfg.historyChip || cfg.historyPaneBtn !== false) && cfg.historyHideBlue !== false;
    if (!document.getElementById('prv-hist-css')) { const st = document.createElement('style'); st.id = 'prv-hist-css'; st.textContent = '.prv-hist-hide{visibility:hidden!important}'; (document.head || document.documentElement).appendChild(st); }
    if (!on) { for (const x of document.querySelectorAll('.prv-hist-hide')) x.classList.remove('prv-hist-hide'); return; }
    for (const ov of document.querySelectorAll('.imageViewerViewportOverlay')) for (const b of ov.querySelectorAll('.topleft, [class*="topLeft"]')) for (const x of b.querySelectorAll('*')) {
      if (x.children.length || x.closest('[data-pan-revert-ui]') || x.classList.contains('prv-age') || x.classList.contains('prv-hist-hide')) continue;
      const t = (x.textContent || '').trim();
      if (t.length >= 3 && HX_LINE_RE.test(t)) x.classList.add('prv-hist-hide');
    }
  }
  const histSide = (from) => (from === 'order' || from === 'overlay-order' ? 'o' : 'd');
  function histAdd(list, label, text, from) {
    const t = histNorm(text); if (!t || t.length < 2 || /^(none|n\/a|na|null|undefined|-+|\.+|unknown)$/i.test(t)) return;
    const ps = hxParts(t);   // v4.13.2: "A (Hx) / B (DICOM Hx)" -> A on the order side, B on the images side
    if (ps) { for (const q of ps) histAdd(list, 'History', q.text, q.kind === 'order' ? (from === 'overlay' ? 'overlay-order' : 'order') : (histSide(from) === 'o' ? 'dicom' : from)); return; }
    const k = t.toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!k) return;
    for (const x of list) { if (histSide(x.from) !== histSide(from)) continue; const xk = x.text.toLowerCase().replace(/[^a-z0-9]+/g, ''); if (xk === k || xk.includes(k)) return; if (k.includes(xk)) { x.text = t.slice(0, 2000); x.label = label; x.from = from; return; } }
    list.push({ label, text: t.slice(0, 2000), from });
  }
  // Objects scanned for history-like fields: string values under keys that look like history.
  function histScanObj(o, list, from, depth, seen) {
    if (!o || typeof o !== 'object' || depth > 2) return;
    seen = seen || new Set(); if (seen.has(o)) return; seen.add(o);
    let keys = []; try { keys = Object.keys(o).slice(0, 200); } catch (e) { return; }
    for (const k of keys) {
      let v; try { v = o[k]; } catch (e) { continue; }
      if (typeof v === 'string') { if (HIST_KEY_RE.test(k) && !HIST_SKIP_KEY_RE.test(k)) histAdd(list, histKeyLabel(k), v, from); }
      else if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Node) && depth < 2 && /data|meta|study|order|request|patient|info/i.test(k)) histScanObj(v, list, from, depth + 1, seen);
    }
  }
  function histDsRead(ds, list) {
    if (!ds || typeof ds.string !== 'function') return;
    for (const [tag, label] of HIST_TAGS) { try { histAdd(list, label, ds.string(tag), 'dicom'); } catch (e) {} }
    try { const sq = ds.elements && ds.elements.x00400275; for (const it of (sq && sq.items) || []) for (const [tag, label] of HIST_TAGS) { try { histAdd(list, label, it.dataSet.string(tag), 'dicom'); } catch (e) {} } } catch (e) {}   // Request Attributes Sequence
  }
  // History in the current study's images (DICOM tags), OnePacs's study record, and the blue
  // text OnePacs itself draws at the top left (whatever it is, so nothing it shows is lost).
  function histDicom(uid) {
    const list = [], where = [];
    if (!uid) return { list, where: ['current study not known yet'] };
    let panes = 0;
    for (const el of enabledEls()) {
      let ds = null; try { ds = cs().getEnabledElement(el).image.data; } catch (e) {}
      let su = ''; try { su = ds && ds.string ? ds.string('x0020000d') || '' : ''; } catch (e) {}
      if (!su) { try { su = paneIds(el).study || ''; } catch (e) {} }
      if (su !== uid) continue;
      panes++;
      const n0 = list.length; histDsRead(ds, list); if (list.length > n0) where.push('image tags');
      // OnePacs's own top-left text, the blue line(s)
      let root = el; for (let k = 0; k < 5 && root.parentElement && !root.querySelector('.imageViewerViewportOverlay'); k++) root = root.parentElement;
      const ov = root.querySelector('.imageViewerViewportOverlay');
      if (ov) for (const b of ov.querySelectorAll('.topleft, [class*="topLeft"]')) for (const x of b.querySelectorAll('*')) {
        if (x.closest('[data-pan-revert-ui]') || x.children.length) continue;
        const t = (x.textContent || '').trim(); if (t.length < 3 || !HX_LINE_RE.test(t)) continue;   // v4.13.1: the history line only, never the name or ID
        const n1 = list.length;
        histAdd(list, 'History', hxParts(t) ? t : hxText(t), 'overlay');
        if (list.length > n1) where.push('OnePacs top-left text');
      }
      if (panes >= 4) break;
    }
    try {
      const st = ohifStudies().find((x) => String(x.studyInstanceUid || x.studyInstanceUID || '') === uid);
      if (st) {
        const n0 = list.length;
        histScanObj(st, list, 'record', 0);
        try { histScanObj(st._data || (typeof st.getData === 'function' ? st.getData() : null), list, 'record', 0); } catch (e) {}
        try { const se = (st.seriesList || st.series || [])[0]; const inst = se && (se.instances || [])[0]; if (inst) histScanObj(inst._data || inst, list, 'record', 1); } catch (e) {}
        if (list.length > n0) where.push('OnePacs study record');
      }
    } catch (e) {}
    if (!panes) where.push('no pane shows the current study (image tags not read)');
    return { list, where };
  }
  // Order history from the reporting window: one question on the compare channel, answered only
  // by a reporting window whose Study History holds this study. Cached per study for 60 s.
  function histOrder(uid, force) {
    const c = HIST.order.get(uid);
    if (c && !force && (c.pending || Date.now() - c.t < (c.answered ? 60e3 : 15e3))) return c.pending || Promise.resolve(c);
    let bc = null; try { bc = new BroadcastChannel(CMP_CHANNEL_()); } catch (e) { return Promise.resolve({ answered: false, list: [], where: ['no channel'] }); }
    const id = Math.random().toString(36).slice(2);
    const ent = { t: Date.now(), answered: false, list: [], where: [], forThis: false, pending: null };
    ent.pending = new Promise((resolve) => {
      bc.onmessage = (e) => {
        const d = e.data; if (!d || d.type !== 'clinhist-reply' || d.id !== id || d.uid !== uid) return;
        ent.answered = true; ent.forThis = ent.forThis || !!d.forThis;
        for (const x of d.items || []) histAdd(ent.list, x.label || 'History', x.text, 'order');
        for (const w of d.where || []) if (!ent.where.includes(w)) ent.where.push(w);
      };
      bc.postMessage({ type: 'clinhist-request', id, uid, host: location.host, t: Date.now() });
      setTimeout(() => { try { bc.close(); } catch (e) {} ent.t = Date.now(); ent.pending = null; resolve(ent); }, 1200);
    });
    HIST.order.set(uid, ent); capMap(HIST.order, 30);
    return ent.pending;
  }
  function histBuild(doc, win, at, opts) {
    opts = opts || {};
    const W = Math.max(300, Math.min(+cfg.historyW || 480, win.innerWidth - 12));
    const box = doc.createElement('div');
    box.setAttribute('data-hist-box', opts.list ? 'list' : '1');
    box.style.cssText = (opts.list ? '' : UI_BASE) + 'position:fixed;z-index:' + (opts.list ? 99999 : 2147483646) + ';left:' + Math.round(Math.max(4, Math.min(at.left, win.innerWidth - W - 4))) + 'px;top:' + Math.round(Math.max(4, at.top)) + 'px;width:max-content;min-width:' + Math.min(W, Math.max(300, +cfg.impressionW || 430)) + 'px;max-width:' + W + 'px;max-height:' + Math.round(win.innerHeight * 0.7) + 'px;display:flex;flex-direction:column;box-sizing:border-box;' +
      'background:rgba(22,22,26,.97);border:1px solid ' + hexRgba(opts.prior ? cfg.paneColorPrior || '#bf5af2' : cfg.paneColorCur || '#0a84ff', 0.8) + ';border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.6);color:#eee;font:' + popFont() + ';text-align:left;cursor:default;padding:0;';
    const hd = doc.createElement('div');
    hd.style.cssText = 'display:flex;align-items:center;gap:8px;padding:7px 10px;border-bottom:1px solid rgba(255,255,255,.1);font-size:' + popSmall() + ';color:#bbb;white-space:nowrap;';
    const ttl = doc.createElement('b'); ttl.textContent = 'HISTORY'; ttl.style.cssText = 'color:#fff;letter-spacing:.06em;font-size:12px;';
    const sub = doc.createElement('span'); sub.style.cssText = 'overflow:hidden;text-overflow:ellipsis;'; sub.textContent = opts.sub || '';
    hd.append(ttl, sub);
    if (!opts.list) {
      const x = doc.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', 'Close');
      x.style.cssText = 'margin-left:auto;flex:none;width:20px;height:20px;border-radius:10px;border:0;padding:0;background:rgba(255,255,255,.12);color:#ddd;font:12px/20px system-ui;cursor:pointer;';
      x.addEventListener('click', (e) => { e.stopPropagation(); histClose(); });
      hd.appendChild(x);
    }
    const bd = doc.createElement('div'); bd.setAttribute('data-hist-body', '1');
    bd.style.cssText = 'padding:6px 12px 10px;overflow:auto;flex:1 1 auto;min-height:20px;';
    box.append(hd, bd);
    for (const t of ['pointerdown', 'mousedown', 'mouseup', 'click', 'contextmenu', 'wheel', 'dblclick']) box.addEventListener(t, (e) => { e.stopPropagation(); if (t === 'contextmenu') e.preventDefault(); });
    return box;
  }
  function histFill(box, dic, ord) {
    const bd = box && box.querySelector('[data-hist-body]'); if (!bd) return;
    const doc = box.ownerDocument;
    bd.textContent = '';
    // v4.13.2 (owner, real case): OnePacs writes "<order history> (Hx) / <DICOM history> (DICOM Hx)".
    // Any text carrying those tags is split, and each part goes to its own section.
    const oItems = [], dItems = [];
    for (const it of [...(ord ? ord.list : []), ...dic.list]) histAdd(histSide(it.from) === 'o' ? oItems : dItems, it.label, it.text, it.from);
    if (box._histFull) histFillFull(bd, oItems, dItems, ord);
    else histFillShort(bd, oItems, dItems, ord);
    // v4.18.0 (owner): the detailed version, with sources and field names, one click away in the same box.
    if (oItems.length || dItems.length) {
      const a = doc.createElement('a'); a.href = '#'; a.setAttribute('data-hist-more', '1'); a.textContent = box._histFull ? 'Show less' : 'View full history';
      a.style.cssText = 'display:block;width:max-content;margin:6px 0 0 auto;color:#64b5ff;font-size:' + popSmall() + ';line-height:1.4;text-decoration:none;cursor:pointer;';
      a.addEventListener('click', (e) => { e.preventDefault(); box._histFull = !box._histFull; histFill(box, dic, ord); });
      bd.appendChild(a);
    }
    try { const r = box.getBoundingClientRect(), win = doc.defaultView; if (r.bottom > win.innerHeight - 6) box.style.top = Math.max(4, Math.round(win.innerHeight - 6 - r.height)) + 'px'; } catch (e) {}
  }
  function histFillShort(bd, oItems, dItems, ord) {
    const doc = bd.ownerDocument;
    // v4.18.0 (the radiologist: "only the history as like a color-dot list"): no section or field
    // names. The dot tells the source: green = the order, blue = the images, both when the texts match.
    const rows = oItems.map((it) => ({ text: it.text, src: ['order'] }));
    const key = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');
    for (const it of dItems) { const same = rows.find((r) => key(r.text) === key(it.text)); if (same) same.src.push('dicom'); else rows.push({ text: it.text, src: ['dicom'] }); }
    const col = { order: '#30d158', dicom: '#64d2ff' };
    for (const r of rows) {
      const p = doc.createElement('div'); p.setAttribute('data-hist-item', r.src.join('+')); p.style.cssText = 'display:flex;align-items:flex-start;gap:9px;margin:4px 0;';
      const d = doc.createElement('span'); d.setAttribute('role', 'img'); d.setAttribute('aria-label', r.src.map((x) => (x === 'order' ? 'From the order' : 'From the images')).join(' and '));
      d.style.cssText = 'flex:none;width:9px;height:9px;margin-top:' + Math.round((popFs() * 1.35 - 9) / 2) + 'px;border-radius:50%;background:' + (r.src.length > 1 ? 'linear-gradient(90deg,' + col.order + ' 50%,' + col.dicom + ' 50%)' : col[r.src[0]]) + ';';
      const t = doc.createElement('div'); t.textContent = r.text; t.style.cssText = 'color:#fff;white-space:pre-wrap;min-width:0;overflow-wrap:anywhere;';
      p.append(d, t); bd.appendChild(p);
    }
    // Never let an unread order look like "no history".
    const note = !ord ? 'Checking the order\u2026' : !ord.answered ? 'Order not read: open this case\u2019s report to include it.' : rows.length ? '' : 'No history found.';
    if (note) { const p = doc.createElement('div'); p.setAttribute('data-hist-note', '1'); p.textContent = note; p.style.cssText = 'margin:4px 0 0;color:#8a8a92;font-size:' + popSmall() + ';line-height:1.35;'; bd.appendChild(p); }
  }
  function histFillFull(bd, oItems, dItems, ord) {
    const doc = bd.ownerDocument;
    const sec = (name, color, items, empty) => {
      const h = doc.createElement('div'); h.textContent = name; h.style.cssText = 'margin:8px 0 3px;font:700 11px/14px system-ui,sans-serif;letter-spacing:.07em;color:' + color + ';';
      bd.appendChild(h);
      if (!items.length) { const p = doc.createElement('div'); p.textContent = empty; p.style.cssText = 'color:#8a8a92;font-size:' + popSmall() + ';line-height:1.35;'; bd.appendChild(p); return; }
      for (const it of items) {
        const p = doc.createElement('div'); p.setAttribute('data-hist-item', it.from); p.style.cssText = 'margin:2px 0 6px;white-space:pre-wrap;overflow-wrap:anywhere;';
        if (items.length > 1 || !/history/i.test(it.label)) { const l = doc.createElement('div'); l.textContent = it.label; l.style.cssText = 'font-size:' + (popFs() - 4) + 'px;line-height:1.3;color:#9a9aa6;'; p.appendChild(l); }
        const t = doc.createElement('div'); t.textContent = it.text; t.style.cssText = 'color:#fff;'; p.appendChild(t);
        bd.appendChild(p);
      }
    };
    const oEmpty = !ord ? 'Asking the reporting window\u2026' : ord.answered ? 'None on the order.' : 'No reporting window answered. Open this case\u2019s report to see the order history.';
    sec('FROM THE ORDER', '#30d158', oItems, oEmpty);
    sec('FROM THE IMAGES (DICOM)', '#64d2ff', dItems, 'None in the images.');
  }
  function histSubText() {
    try { const st = swStudies(); const c = st && st.find((x) => x.current); if (c) return (c.desc || '') + (c.dateText ? ' \u00b7 ' + c.dateText : ''); } catch (e) {}
    return 'Current study';
  }
  function histShow(box, uid, force) {
    const dic = histDicom(uid);
    const c = HIST.order.get(uid);
    histFill(box, dic, c && !c.pending ? c : null);
    histOrder(uid, force).then((o) => { if (box.isConnected) histFill(box, histDicom(uid), o); try { histTick(); } catch (e) {} });
  }
  function histClose() {
    clearTimeout(HIST.hideT); clearTimeout(HIST.showT);
    if (HIST.el) { try { HIST.el.remove(); } catch (e) {} }
    HIST.el = null; HIST.pinned = false; HIST.anchor = null; HIST.from = ''; HIST.elUid = '';
  }
  function histOpen(pin, tgIn, anchor) {
    if (!histOn()) return;
    const tg = tgIn || histTarget(), uid = tg.uid;
    if (!uid) { toast('History: the study in this pane is not known yet.', 2000); return; }
    if (HIST.el && HIST.elUid === uid && HIST.anchor === (anchor || HIST.chip)) { if (pin) HIST.pinned = true; return; }
    if (HIST.el) histClose();
    const an = anchor || HIST.chip;
    const a = an && an.isConnected ? an.getBoundingClientRect() : { left: 20, bottom: 60 };
    const box = histBuild(document, window, an && an.dataset.shape === 'tall' ? { left: a.right + 6, top: a.top } : { left: a.left, top: a.bottom + 6 }, { sub: tg.sub, prior: !tg.isCur });
    HIST.elUid = uid; HIST.anchor = an; HIST.from = anchor ? 'pane' : 'chip'; HIST.pane = tg.pane || null;
    box.addEventListener('mouseenter', () => clearTimeout(HIST.hideT));
    box.addEventListener('mouseleave', () => { if (!HIST.pinned) histHideSoon(); });
    box.addEventListener('click', () => { HIST.pinned = true; });
    HIST.el = box; HIST.pinned = !!pin;
    mountUi(box);
    histShow(box, uid, !!pin);
  }
  function histHideSoon() { clearTimeout(HIST.hideT); HIST.hideT = setTimeout(() => { if (!HIST.pinned) histClose(); }, 350); }
  // The chip: toolbar row, right of OnePacs's icons (and of the SUV / CAD chips when they show).
  function histChipRender() {
    if (!histOn() || !cfg.historyChip) { if (HIST.chip) HIST.chip.style.display = 'none'; if (HIST.el && (HIST.from === 'chip' || !histOn())) histClose(); return; }
    const tg = histTarget(), uid = tg.uid;
    if (HIST.el && HIST.from === 'chip' && HIST.elUid && uid && HIST.elUid !== uid) { const pinned = HIST.pinned; histClose(); if (pinned) histOpen(true); }   // another pane picked: the box follows it
    if (!HIST.chip) {
      const c = HIST.chip = document.createElement('button');
      c.type = 'button'; c.setAttribute('data-pan-revert-ui', '1'); c.setAttribute('data-hist-chip', '1');
      c.addEventListener('mouseenter', () => { clearTimeout(HIST.hideT); clearTimeout(HIST.showT); HIST.showT = setTimeout(() => histOpen(false), 120); });
      c.addEventListener('mouseleave', () => { clearTimeout(HIST.showT); if (HIST.el && !HIST.pinned) histHideSoon(); });
      c.addEventListener('click', (e) => { e.stopPropagation(); if (HIST.el && HIST.pinned) histClose(); else if (HIST.el) HIST.pinned = true; else histOpen(true); });
      for (const t of ['pointerdown', 'mousedown', 'mouseup']) c.addEventListener(t, (e) => e.stopPropagation());
    }
    const c = HIST.chip;
    if (uid && HIST.last !== uid) { HIST.last = uid; histOrder(uid).then(() => histChipRender()); }   // a new case: ask the reporting window once now
    else if (uid) { const o = HIST.order.get(uid); if (o && !o.pending && !o.answered && Date.now() - o.t > 15e3) histOrder(uid).then(() => histChipRender()); }
    const o = uid ? HIST.order.get(uid) : null;
    let n = 0;
    if (uid) { if (!HIST.dm || HIST.dm.uid !== uid || Date.now() - HIST.dm.t > 4000) { let v = 0; try { v = histDicom(uid).list.length; } catch (e) {} HIST.dm = { uid, t: Date.now(), n: v }; } n = HIST.dm.n; }
    const no = o && !o.pending ? o.list.length : 0;
    const any = n + no > 0, known = o && !o.pending && o.answered;
    c.textContent = '📋 History' + (any ? '' : known ? ': none' : '');
    c.setAttribute('aria-label', (tg.isCur ? 'Current study' : 'Selected prior') + ': ' + (known && !any ? 'no history found' : 'clinical history'));   // no title: the browser's tooltip covered the box
    const col = tg.isCur ? cfg.paneColorCur || '#0a84ff' : cfg.paneColorPrior || '#bf5af2';
    if (!tg.isCur) c.textContent = c.textContent.replace('History', 'History \u00b7 prior');
    c.style.cssText = UI_BASE + 'position:fixed;z-index:2147483646;display:block;padding:3px 10px;border-radius:10px;cursor:pointer;white-space:nowrap;font:600 12px/1.4 system-ui,sans-serif;' +
      'border:1px solid ' + (any ? col : '#666') + ';background:' + (any ? hexRgba(col, 0.25) : 'rgba(20,20,20,.92)') + ';color:' + (any ? '#fff' : '#999') + ';';
    mountUi(c);
    const link = document.getElementById('linkStackScroll');
    let bar = link; while (bar && bar.parentElement && bar.getBoundingClientRect().width < innerWidth * 0.5) bar = bar.parentElement;
    const r = bar && bar.getBoundingClientRect();
    if (!r || !(r.height > 0 && r.height < 160)) { c.style.display = 'none'; return; }
    let right = r.left;
    for (const x of bar.querySelectorAll('*')) {
      if (x.closest('[data-pan-revert-ui]')) continue;
      const q = x.getBoundingClientRect();
      if (q.width > 0 && q.width < 240 && q.height > 0 && q.bottom > r.top && q.top < r.bottom && q.right > right) right = q.right;
    }
    for (const o2 of [suvChip, CAD.chip]) if (o2 && o2.style.display !== 'none' && o2.isConnected) { const q = o2.getBoundingClientRect(); if (q.width) right = Math.max(right, q.right - 8); }
    c.style.left = Math.round(Math.min(right + 16, innerWidth - 110)) + 'px'; c.style.right = 'auto'; c.style.bottom = 'auto';
    c.style.top = Math.round(r.top + (r.height - c.offsetHeight) / 2) + 'px';
  }
  // Series window: hover the current study's modality box.
  function swHistEnter(n) {
    clearTimeout(HIST.lwHideT); clearTimeout(HIST.lwT);
    HIST.lwT = setTimeout(() => {
      if (!histOn() || cfg.historyList === false || !n.isConnected) return;
      let studies = null; try { studies = swStudies(); } catch (e) {}
      const s = (studies || []).find((x) => x.key === n.dataset.key);
      if (!s || !s.current) return;
      const uid = histCurUid(); if (!uid) return;
      swHistHide();
      const doc = n.ownerDocument, win = doc.defaultView; if (!win) return;
      const m = n.querySelector('.mod').getBoundingClientRect();
      const box = histBuild(doc, win, { left: m.right + 8, top: m.top }, { list: true, sub: (s.desc || '') + (s.dateText ? ' \u00b7 ' + s.dateText : '') });
      box.addEventListener('mouseenter', () => clearTimeout(HIST.lwHideT));
      box.addEventListener('mouseleave', swHistLeave);
      doc.body.appendChild(box);
      HIST.lw = box;
      histShow(box, uid);
    }, 180);
  }
  function swHistLeave() { clearTimeout(HIST.lwT); clearTimeout(HIST.lwHideT); HIST.lwHideT = setTimeout(swHistHide, 300); }
  function swHistHide() { clearTimeout(HIST.lwT); if (HIST.lw) { try { HIST.lw.remove(); } catch (e) {} } HIST.lw = null; }
  function histCheck() {
    const uid = histCurUid();
    const L = ['History check v' + (scriptVersion() || '?') + ' · ' + (histOn() ? 'on' : 'OFF') + ', chip ' + (cfg.historyChip ? 'on' : 'off') + ', list hover ' + (cfg.historyList === false ? 'off' : 'on')];
    L.push('current study ' + (uid ? 'found' : 'NOT found'));
    if (uid) {
      const d = histDicom(uid);
      L.push('images: ' + d.list.length + ' item(s) [' + d.list.map((x) => x.label + ' ' + x.text.length + ' chars').join('; ') + '] from ' + (d.where.join(', ') || 'nothing'));
      const o = HIST.order.get(uid);
      L.push('order: ' + (!o ? 'not asked yet' : o.pending ? 'waiting' : !o.answered ? 'no reporting window answered' : o.list.length + ' item(s) [' + o.list.map((x) => x.label + ' ' + x.text.length + ' chars').join('; ') + ']') + (o && o.where.length ? ' · looked in: ' + o.where.join(', ') : ''));
    }
    return L.join('\n');
  }
  function activateHistory() {
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && HIST.el) histClose(); }, true);
    try { PAGE.__panRevertHistoryCheck = () => { const t = histCheck(); console.log(t); return t; }; } catch (e) {}
  }
  function impPaneUnderMouse() {
    const under = paneOf(document.elementFromPoint(lastXY.x, lastXY.y) || document.body);
    if (under) return under;
    if (IMP.btns.size === 1) return [...IMP.btns.keys()][0];   // v3.57.0: the only prior on screen
    const panes = swPanes();
    return panes[swActiveIndex(panes)] || lastClickPane || null;
  }
  function impKeyDown(e) {
    if (!e.isTrusted || capturingKey || isTyping(e.target) || !cfg.enabled) return;
    if (IMP.el && e.key === 'Escape') { block(e); impClose(); return; }   // only while the box is open; OnePacs keeps Esc otherwise
    if (cfg.priorImpression === false || !keyIs(e, cfg.impressionKey)) return;
    block(e); if (e.repeat) return;
    impToggle(impPaneUnderMouse());
  }
  // v3.57.0 (owner: J was unreliable): a small "Impression" button on every PRIOR pane,
  // just above OnePacs's bottom-right overlay text (facility, zoom, W/L). It is our own
  // element laid over that spot (OnePacs's overlay is not edited). Hover shows the box,
  // moving away hides it; a click keeps it open (click again or ✕ to close). The button sits
  // on the image: an approved exception to the never-cover-pixels rule (owner, 2026-12-17).
  function impOverlayBR(pane, left) {
    for (let host = pane.parentElement, k = 0; host && k < 4; host = host.parentElement, k++) {
      const br = host.querySelector(left ? '.bottomleft, [class*="bottomLeft"]' : '.bottomright, [class*="bottomRight"]');
      if (br && !br.contains(pane)) return br;
      if (host.classList && host.classList.contains('removable')) break;
    }
    return null;
  }
  function impBtnFor(pane) {
    let b = IMP.btns.get(pane);
    if (b) return b;
    b = document.createElement('button'); b.type = 'button';
    b.setAttribute('data-imp-btn', '1');
    b.innerHTML = '<span style="pointer-events:none">\u{1F4C4} Impression</span>';
    b.title = 'Hover: this prior\u2019s IMPRESSION and who signed it. Click: keep it open.';
    b.style.cssText = UI_BASE + 'position:fixed;z-index:2147483645;cursor:pointer;' + impBtnSizeCss() +
      'color:#e8d6ff;background:rgba(20,16,26,.78);border:1px solid ' + hexRgba(cfg.paneColorPrior || '#bf5af2', 0.85) + ';white-space:nowrap;';
    for (const t of ['pointerdown', 'mousedown', 'mouseup', 'contextmenu', 'dblclick', 'wheel']) b.addEventListener(t, (e) => { e.stopPropagation(); if (t === 'contextmenu') e.preventDefault(); });
    b.addEventListener('mouseenter', () => {
      impKeep();
      if (IMP.el && IMP.pane === pane) return;          // already showing this prior
      if (IMP.el && IMP.pinned) return;                 // another box is pinned: leave it
      impOpen(pane, { anchor: b, hover: true });
    });
    b.addEventListener('mouseleave', () => { if (IMP.el && !IMP.pinned) impHideSoon(); });
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (b.dataset.state === 'none' || b.dataset.state === 'away') { IMP.fail.delete(b.dataset.key); b.dataset.at = '0'; if (IMP.el) impClose(); }   // click on a crossed-out button = try again now
      if (IMP.el && IMP.pane === pane) { if (IMP.pinned) impClose(); else IMP.pinned = true; return; }
      impOpen(pane, { anchor: b, hover: false });
    });
    IMP.btns.set(pane, b);
    return b;
  }
  // v3.94.0: the button is bigger by default (an easier hover target); 'small' is the old size.
  function impBtnSizeCss() {
    const pill = 'width:auto;height:auto;white-space:nowrap;border-width:1px;';
    if (cfg.impressionBtnSize === 'square') return 'width:92px;height:66px;padding:4px 6px;border-radius:7px;border-width:2px;white-space:normal;text-align:center;font:700 14px/19px system-ui,sans-serif;';   // the radiologist's sketch: a square-ish box
    return pill + (cfg.impressionBtnSize === 'small' ? 'padding:1px 8px;border-radius:9px;font:600 12px/18px system-ui,sans-serif;' : 'padding:5px 14px;border-radius:14px;font:700 15px/22px system-ui,sans-serif;');
  }
  // v3.61.3 (owner): cross the button out when there is nothing to show, so nobody waits.
  function impBtnState(b, inf) {
    if (b.dataset.key === inf.key && Date.now() - (+b.dataset.at || 0) < 2500) return;   // light: re-check every 2.5 s
    b.dataset.at = String(Date.now());
    const pre = impPrecheck(inf);
    const st = pre.state;
    if (st === 'ok' && cfg.impressionPrefetch !== false && !IMP.cache.has(inf.key) && !IMP.inflight.has(inf.key) && !(IMP.fail.get(inf.key) && Date.now() - IMP.fail.get(inf.key).t < 120e3)) {
      if (!IMP.prefetchAt || Date.now() - IMP.prefetchAt > 1500) { IMP.prefetchAt = Date.now(); impFetch(inf); }   // one at a time, quietly
    }
    if (b.dataset.state === st && b.dataset.key === inf.key) return;
    b.dataset.state = st; b.dataset.key = inf.key;
    const label = b.firstChild;
    if (st === 'none') {
      label.innerHTML = '\u{1F4C4} <s>Impression</s> \u2715';
      b.style.opacity = '.55'; b.style.borderStyle = 'dashed'; b.style.color = '#b9b0c4';
      b.title = pre.why;
    } else if (st === 'away') {
      label.textContent = '\u{1F4C4} Impression \u2026';
      b.style.opacity = '.75'; b.style.borderStyle = 'dashed'; b.style.color = '#e8d6ff';
      b.title = pre.why;
    } else {
      label.textContent = '\u{1F4C4} Impression';
      b.style.opacity = ''; b.style.borderStyle = 'solid'; b.style.color = '#e8d6ff';
      b.title = 'Hover: this prior\u2019s IMPRESSION and who signed it. Click: keep it open.';
    }
  }
  function impBtnTick() {
    let listUids = []; try { listUids = swImpMarks(); } catch (e) {}   // v3.95.0: the series window's list marks, and its priors join the ping
    if (Date.now() - IMP.rw.asked >= 8000) try { const uids = new Set(listUids.map(String)); for (const pane of swPanes()) { const inf = impPaneInfo(pane); if (inf && !inf.isCurrent && inf.prior.uid) uids.add(String(inf.prior.uid)); } impRwPing([...uids]); } catch (e) {}
    const on = cfg.enabled && cfg.priorImpression !== false && cfg.impressionButton !== false;
    const keep = new Set();
    if (on) {
      for (const pane of swPanes()) {
        if (!pane.isConnected || !paneOf(pane)) continue;   // empty slot
        const r = outerRect(pane);
        if (r.width < 160 || r.height < 120) continue;
        let inf = null; try { inf = impPaneInfo(pane); } catch (e) {}
        if (!inf || inf.isCurrent || (!inf.prior.stamp && !inf.prior.uid)) continue;
        const b = impBtnFor(pane);
        impBtnState(b, inf);
        const onLeft = cfg.impressionSide !== 'right';   // v3.94.0: bottom left by default, above OnePacs's text there
        const sz = cfg.impressionBtnSize === 'small' || cfg.impressionBtnSize === 'square' ? cfg.impressionBtnSize : 'large';
        if (b.dataset.size !== sz) { b.dataset.size = sz; b.style.cssText += impBtnSizeCss(); }
        b.dataset.side = onLeft ? 'left' : 'right';
        const br = impOverlayBR(pane, onLeft), bb = br && br.getBoundingClientRect();
        const useBr = bb && bb.height && bb.top > r.top + r.height * 0.4 && bb.right <= r.right + 4 && bb.left >= r.left - 4;
        const bottom = Math.round(innerHeight - (useBr ? bb.top - 4 : r.bottom - 96));
        b.style.bottom = bottom + 'px'; b.style.top = 'auto';
        if (onLeft) { b.style.left = Math.round(useBr ? bb.left : r.left + 20) + 'px'; b.style.right = 'auto'; }
        else { b.style.right = Math.round(innerWidth - (useBr ? bb.right : r.right - 20)) + 'px'; b.style.left = 'auto'; }
        mountUi(b);
        keep.add(pane);
      }
    }
    for (const [p, b] of IMP.btns) if (!keep.has(p)) { b.remove(); IMP.btns.delete(p); }
  }
  function activatePriorImpression() {
    window.addEventListener('keydown', impKeyDown, true);
    every(1400, 'impression buttons', impBtnTick);   // v3.72.1: was 700 ms (top job in the perf check, 0.25 s/min)
    // While open: close it if its pane now shows another study (or is gone).
    every(1000, 'impression box', () => {
      if (!IMP.el) return;
      if (!IMP.pane || !IMP.pane.isConnected) { impClose(); return; }
      const inf = impPaneInfo(IMP.pane);
      if (inf && inf.key !== IMP.paneKey) impClose();
    });
  }

  // (v3.59.0: moved out of the reporting-window helper so the viewer can parse SR text too. Plain functions: the reporting window calls them before the rest of the script has run.)
  // Report page -> lines of text (block elements and <br> become line breaks).
  function reportLines(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script, style, noscript').forEach((n) => n.remove());
    doc.querySelectorAll('br').forEach((n) => n.replaceWith('\n'));
    doc.querySelectorAll('p, div, li, tr, h1, h2, h3, h4, h5, h6, pre, table, section, blockquote, dt, dd').forEach((n) => n.append('\n'));
    doc.querySelectorAll('li').forEach((n) => n.prepend('• '));
    const text = (doc.body ? doc.body.textContent : '') || '';
    return text.replace(/\u00a0/g, ' ').split(/\n/).map((l) => l.replace(/[ \t]+/g, ' ').trim());   // v3.86.0: the no-break space is written as an escape (it was a raw invisible character)
  }
  function RPT_HEAD_RE_() { return /^(IMPRESSION|IMPRESSIONS|CONCLUSION|CONCLUSIONS|FINDINGS|COMPARISON|COMPARISONS|HISTORY|CLINICAL HISTORY|INDICATION|INDICATIONS|TECHNIQUE|PROCEDURE|EXAM(INATION)?|RECOMMENDATIONS?|ADDENDUM|CONTRAST|DOSE|RADIATION DOSE|ATTESTATION|NOTE)\s*:?\s*(.*)$/i; }
  function RPT_SIG_RE_() { return /(electronically\s+signed|e-?signed|signed\s+by|signed\s+on|dictated\s+by|finali[sz]ed\s+by|verified\s+by|attested\s+by|verifying\s+observer|^\s*(?:[\w-]+\s+){0,2}(?:read|interpreted|reported|approved|authenticated)\s+by\b)/i; }   // v4.13.2: + "[Original report] read/interpreted/reported by …" at the start of a line (not mid-sentence)
  // v3.62.5 (owner): reports keep the typist's hard line wraps (and the page doubles them),
  // so one sentence came out split over "paragraphs". Wrapped lines are joined back; a new
  // paragraph starts only at a numbered/bulleted item, or after a line that ends a sentence
  // when a blank line follows it.
  // v3.62.6: lines after the impression that are not part of it (tech notes, contrast, workstation, "*****").
  function RPT_STOP_RE_() { return /^(tech(nologist)?\s+comments?|contrast\s+(amount|name|type|volume)|iv\s+contrast|dictated\s+on\s+workstation|transcribed\s+by|\*{3,})/i; }
  function rptOkName(n) { n = String(n || '').trim(); return !!n && /[a-z]{2}/i.test(n) && !/\bunk[a-z]*own\b|\bunknwn\b/i.test(n) && !/^s:/i.test(n) && !/\bverifying\s+(organi[sz]ation|observer)\b/i.test(n) && !/\d{4}-\d{2}-\d{2}/.test(n); }   // v4.2.2: also "s:-- - UNKOWN, Verifying Organization" (an SR's empty verifier)
  function tidyReportText(t) {
    const src = String(t || '').split('\n').map((l) => l.trim());
    const out = []; let blank = false;
    const item = /^(\(?\d{1,2}[.:)]|[-\u2022*\u25cf]|[A-Z][.)])\s/;
    for (const l of src) {
      if (!l) { blank = true; continue; }
      if (!out.length) { out.push(l); blank = false; continue; }
      const prev = out[out.length - 1];
      const ends = /[.:;!?)\]"]$/.test(prev);
      if (item.test(l)) out.push('', l);
      else if (/^[A-Za-z][A-Za-z .\/#()-]{1,30}:(\s|$)/.test(l) || /:$/.test(prev) || (prev.length < 40 && /^[A-Za-z][A-Za-z .\/#()-]{1,30}:\s/.test(prev))) out.push(l);   // v4.2.2: "MRN: …", "Comparison:" keep their own line
      else if (ends && blank) out.push('', l);
      else out[out.length - 1] = prev + (/-$/.test(prev) && !/\s-$/.test(prev) ? '' : ' ') + l;
      blank = false;
    }
    return out.join('\n');
  }
  // v4.22.2 (owner: "carriage returns were used in the original report but no numbers; turn returns into
  // dots"): split an un-numbered impression into its lines. A line break is a new item when the next
  // line starts with a capital or a digit and the line before ends a sentence or stops well short of
  // the report's line width. A break mid-sentence (the report's own wrapping: the next line starts in
  // lower case, or the line before runs to the full width without a full stop) joins the lines.
  // Numbered or bulleted impressions are left as they are.
  function bulletReportText(t) {
    const src = String(t || '').split('\n').map((l) => l.trim());
    const item = /^(\(?\d{1,2}[.:)]|[-\u2022*\u25cf]|[A-Z][.)])\s/;
    if (src.some((l) => item.test(l))) return null;
    const full = src.filter(Boolean);
    if (full.length < 2) return null;
    const W = Math.max(...full.map((l) => l.length));
    const out = []; let blank = false;
    for (const l of src) {
      if (!l) { blank = out.length > 0; continue; }
      const prev = out[out.length - 1];
      const ends = prev != null && /[.!?]["')\]]?$/.test(prev.split('\u0001').pop());
      const lastPiece = prev == null ? '' : prev.split('\u0001').pop();
      if (prev == null || blank || (/^["'(]?[A-Z0-9]/.test(l) && (ends || lastPiece.length < 0.7 * W))) out.push(l);
      else out[out.length - 1] = prev + (/-$/.test(prev) && !/\s-$/.test(prev) ? '' : ' ') + '\u0001' + l;
      blank = false;
    }
    if (out.length < 2) return null;
    return out.map((x) => '\u2022 ' + x.replace(/\u0001/g, '')).join('\n');
  }
  function parseReport(html) {
    html = String(html || '').replace(/This page was generated from a DICOM Structured Report\.?/gi, '');   // v3.79.2: SR page footer, not report text
    const HEAD_RE = RPT_HEAD_RE_(), SIG_RE = RPT_SIG_RE_();
    const lines = reportLines(html);
    const out = { impression: '', section: '', signer: '', signedAt: '', status: '', addendum: false };
    // v3.58.0 (owner): no IMPRESSION -> FINDINGS -> the last section before the signature.
    const si = lines.findIndex((l) => /electronically\s+signed/i.test(l)) >= 0 ? lines.findIndex((l) => /electronically\s+signed/i.test(l)) : lines.findIndex((l) => SIG_RE.test(l));
    const sig = si >= 0 ? lines[si] : '';
    const GEN_HEAD = /^([A-Z][A-Z0-9 \/&(),-]{2,40}):\s*(.*)$/;
    const isHead = (l) => { const h = HEAD_RE.exec(l); return (h && (l === l.toUpperCase() || /:/.test(l.slice(0, 30)))) || GEN_HEAD.test(l); };
    const grab = (i, nameRe, cap, loose) => {   // v4.2.2: loose = FINDINGS: keep going past "Label:" lines (MRN:, Comparison:, INDICATION:) down to the signature
      const first = lines[i].replace(new RegExp('^.*?\\b(' + nameRe + ')\\b\\s*:?\\s*', 'i'), '').replace(/\s*(Electronically\s+signed\b.*)$/i, '');
      const body = first ? [first] : [];
      for (let k = i + 1; k < lines.length && body.join('\n').length < cap; k++) {
        const l = lines[k];
        if (SIG_RE.test(l) || RPT_STOP_RE_().test(l)) break;                                 // signature
        if (loose ? /^(IMPRESSIONS?|CONCLUSIONS?)\b\s*:?/i.test(l) : isHead(l)) break;                   // next section heading
        if (loose && !body.filter(Boolean).length && new RegExp('^(' + nameRe + ')\\s*:?$', 'i').test(l)) continue;   // the heading repeated ("FINDING:" then "Finding:")
        if (!l && body.length && !body[body.length - 1]) continue;              // no double blank lines
        body.push(l);
      }
      return body.join('\n').replace(/^\n+|\n+$/g, '');
    };
    const find = (nameRe) => {
      let i = lines.findIndex((l) => new RegExp('^(' + nameRe + ')\\b\\s*:?', 'i').test(l));
      if (i < 0) i = lines.findIndex((l) => new RegExp('\\b(' + nameRe + ')\\s*:').test(l));   // heading inside a line
      return i;
    };
    let i = find('IMPRESSIONS?|CONCLUSIONS?');
    if (i >= 0) { out.impression = grab(i, 'IMPRESSIONS?|CONCLUSIONS?', 2500); out.section = /CONCLUSION/i.test(lines[i]) && !/IMPRESSION/i.test(lines[i]) ? 'CONCLUSION' : 'IMPRESSION'; }
    if (!out.impression) {
      const f = find('FINDINGS?');
      if (f >= 0) { out.impression = grab(f, 'FINDINGS?', 4000, true); out.section = 'FINDINGS'; i = f; }
    }
    if (!out.impression) {   // the lowest section: back from the signature to the nearest heading, else the last paragraph
      const end = si >= 0 ? si : lines.length;
      let k = end - 1; while (k >= 0 && !lines[k]) k--;
      let h = -1; for (let j = k; j >= 0 && k - j < 60; j--) if (isHead(lines[j])) { h = j; break; }
      if (h >= 0) {
        const name = (GEN_HEAD.exec(lines[h]) || HEAD_RE.exec(lines[h]) || [])[1] || 'LAST SECTION';
        const body = grab(h, name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 2500);
        if (body && !/^(MRN|DOB|PATIENT|NAME|ACCESSION)/i.test(name)) { out.impression = body; out.section = name.toUpperCase(); i = h; }
      }
      if (!out.impression && k >= 0) {
        let j = k; while (j > 0 && lines[j - 1]) j--;
        const body = lines.slice(j, k + 1).join('\n');
        if (body.length > 3 && body.length < 2500) { out.impression = body; out.section = 'LAST SECTION'; i = j; }
      }
    }
    if (sig) {
      const next = () => (lines.slice(si + 1).find((l) => l) || '');
      let m = /signed(?:\s+on)?\s+(.+?)\s+by\s*:?\s*(.*?)\s*\.?$/i.exec(sig);   // "Electronically signed on <date> by: <name>" (name may be on the next line)
      const vo = /verifying\s+observer(?:\s+name)?\s*:?\s*(.*)$/i.exec(sig);   // v3.59.0: SR pages
      if (vo) { const nm = vo[1] || next(); out.signer = /\^/.test(nm) ? nm.split('^').filter(Boolean).slice(0, 2).reverse().join(' ') : nm; }
      else if (m) { out.signedAt = m[1]; out.signer = m[2] || next(); }
      else if ((m = /by\s*:?\s*(.*?)(?:\s+on\s+(.+?))?\s*\.?$/i.exec(sig))) { out.signer = m[1] || next(); out.signedAt = m[2] || ''; }
      else out.signedAt = sig.slice(0, 120);
      if (/\s+on$/i.test(out.signer)) { out.signer = out.signer.replace(/\s+on$/i, ''); if (!out.signedAt) { const nl = next(); if (/\d/.test(nl)) out.signedAt = nl; } }   // v3.79.2: date on the next line
      out.signer = out.signer.replace(/^by\s*:?\s*/i, '').slice(0, 80); out.signedAt = out.signedAt.replace(/,\s*$/, '').slice(0, 60);
    }
    // v3.62.6 (owner): no usable "Electronically signed … by" -> "SIGNED BY:" (+ "SIGNED (ELECTRONIC
    // SIGNATURE): <date>"), then "DICTATED BY:" (+ "DICTATED DT/TM:"). Placeholder names ("Unknown") don't count.
    if (!rptOkName(out.signer)) { out.signer = ''; if (/^s:|unknown/i.test(out.signedAt)) out.signedAt = ''; }
    const generic = { signer: out.signer, signedAt: out.signedAt };
    if (sig && !/electronically\s+signed|e-?signed/i.test(sig)) { out.signer = ''; out.signedAt = ''; }   // labelled lines below are more precise
    const val = (re) => { for (const l of lines) { const mm = re.exec(l); if (mm && mm[1].trim()) return mm[1].trim(); } return ''; };
    if (!out.signer) {
      const n = val(/^signed\s+by\s*:?\s*(.+)$/i);   // v4.2.2: "Signed By Name" without a colon too
      if (rptOkName(n)) { out.signer = n.slice(0, 80); out.signedAt = (val(/^signed\s*\((?:electronic\s+signature|e-?sig\w*)\)\s*:\s*(.+)$/i) || val(/^signed\s+(?:dt\/tm|date(?:\/time)?|on)\s*:\s*(.+)$/i) || out.signedAt).slice(0, 60); out.sigKind = 'signed'; }
    }
    // v4.13.2 (owner: "Original Report Signed By LAST, FIRST on 04/20/2026 10:00" was missed; "any line
    // that contains signed by or read by or anything like that"): any line with "<verb> by <name> [on
    // <date>]", even with words before it. Signed/read/interpreted/… win over dictated/transcribed; the
    // last such line in the report wins within each group.
    if (!out.signer) {
      const BY_STRONG = /\b(?:e-?signed|signed|read|interpreted|reported|verified|approved|finali[sz]ed|attested|authenticated|reviewed|electronically\s+signed|signature)\s+by\s*:?\s*(.*?)(?:\s+on\s+(\d.*?))?\s*\.?$/i;
      const scan = (re, kind) => {
        for (let k = lines.length - 1; k >= 0; k--) {
          const mm = re.exec(lines[k]);
          if (!mm) continue;
          let nm = mm[1].trim(), at = mm[2] || '';
          if (!nm || /^on$/i.test(nm)) nm = (lines.slice(k + 1).find((l) => l) || '').trim();
          if (rptOkName(nm) && nm.length <= 70 && !/\b(the|a|an|as|was|were|is|are|of|and|to|with|for|this|that|prior|which|who|be|been)\b/.test(nm)) { out.signer = nm.slice(0, 80); out.signedAt = at.slice(0, 60) || out.signedAt; out.sigKind = kind; return true; }   // a name, not a sentence ("was read by the prior radiologist")
        }
        return false;
      };
      scan(BY_STRONG, 'signed');
    }
    if (!out.signer) {
      const n = val(/^dictated\s+by\s*:\s*(.+)$/i);
      if (rptOkName(n)) { out.signer = n.slice(0, 80); out.signedAt = val(/^dictated\s+(?:dt\/tm|date(?:\/time)?)\s*:\s*(.+)$/i).slice(0, 60); out.sigKind = 'dictated'; }
    }
    if (!out.signer && generic.signer) Object.assign(out, generic);
    if (!out.signer) {   // v4.13.2: last resort, "Dictated / Transcribed / Prepared by <name>" anywhere in a line
      const BY_WEAK = /\b(?:dictated|transcribed|prepared)\s+by\s*:?\s*(.*?)(?:\s+on\s+(\d.*?))?\s*\.?$/i;
      for (let k = lines.length - 1; k >= 0 && !out.signer; k--) { const mm = BY_WEAK.exec(lines[k]); if (mm && rptOkName(mm[1])) { out.signer = mm[1].trim().slice(0, 80); out.signedAt = (mm[2] || out.signedAt || '').slice(0, 60); out.sigKind = 'dictated'; } }
    }
    { const so = /^(.+?)\s+on\s+(\d[\d\/.-]+(?:\s+\d{1,2}:\d{2}.*)?)$/i.exec(out.signer || ''); if (so) { out.signer = so[1]; if (!out.signedAt) out.signedAt = so[2].slice(0, 60); } }   // "LAST, FIRST on 04/20/2026 10:00" on the name line
    out.addendum = lines.some((l) => /^ADDENDUM\b/i.test(l));
    const stl = lines.map((l) => /^(?:report\s+)?(?:status\s*:?\s*)?(preliminary|final|amended|corrected|wet read)(?:\s+report)?$/i.exec(l.replace(/^\*+\s*|\s*\*+$/g, ''))).find(Boolean);   // also "***** FINAL *****"
    out.status = stl ? stl[1].toLowerCase() : (sig ? 'final' : '');
    { const bl = /^(IMPRESSION|CONCLUSION)$/.test(out.section || '') && (typeof cfg === 'undefined' || cfg.impressionBullets !== false) ? bulletReportText(out.impression) : null;
      out.impression = bl || tidyReportText(out.impression); }   // v3.62.5 tidy; v4.22.2 bullets for un-numbered lines
    out.found = out.impression ? (out.section || 'IMPRESSION').toLowerCase() + ' at line ' + i + ' of ' + lines.length : 'no section found in ' + lines.length + ' lines';
    return out;
  }
  // ---------------------------------------------------------------------------
  // SR prior reports in the viewer (v3.59.0, owner 2026-12-16).
  //   OnePacs often keeps a prior's report as a separate small SR-only study (its own
  //   StudyInstanceUID) with the same description and date as the images it reports on.
  //   The impression box reads that SR here in the viewer (read only) when the reporting
  //   window has no report for the prior or does not answer. Matching: an SR series in
  //   the prior's own study first, else an SR-only study with the same date and
  //   description (same time wins; a 00:00 time counts as "no time"). Ties = no match.
  // ---------------------------------------------------------------------------
  const SR_SOP = /^1\.2\.840\.10008\.5\.1\.4\.1\.1\.88\.(11|22|33|34|35|50|65|67|68|69|70|71|72|73|74|75|76)$/;
  const srIsSeries = (se) => /^SR$/i.test(String(se && se.modality || '')) || SR_SOP.test(String(((se && se.instances) || [])[0] && (se.instances[0].sopClassUid || se.instances[0].sopClassUID) || ''));
  const srOnlyStudy = (st) => { const l = st.seriesList || []; return l.length > 0 && l.every((se) => srIsSeries(se) || /^(KO|PR|DOC)$/i.test(String(se.modality || ''))) && l.some(srIsSeries); };
  // v3.79.2 (the owner: wrong SR picked): text report SRs (Basic/Enhanced/Comprehensive) first;
  // dose, CAD and other machine SRs are never used as the report.
  const SR_NOT_REPORT = /^1\.2\.840\.10008\.5\.1\.4\.1\.1\.88\.(50|65|67|68|69|70|71|72|73|74|75|76)$/;
  const srSop = (se) => String(((se && se.instances) || [])[0] && (se.instances[0].sopClassUid || se.instances[0].sopClassUID) || '');
  const srIsReport = (se) => srIsSeries(se) && !SR_NOT_REPORT.test(srSop(se)) && !/\b(dose|radiation|cad|measurement|key\s*images?)\b/i.test(String(se.seriesDescription || ''));
  function srFindFor(prior) {
    const all = ohifStudies();
    const ymd = prior.stamp ? String(prior.stamp.y || '') + String(prior.stamp.mo).padStart(2, '0') + String(prior.stamp.d).padStart(2, '0') : '';
    const hm = prior.stamp && prior.stamp.h != null ? String(prior.stamp.h).padStart(2, '0') + String(prior.stamp.mi).padStart(2, '0') : '';
    // v3.61.1: the list's description can carry the modalities ("CT, KO CT ABDOMEN PELVIS W"):
    // use OHIF's own description of the prior's study when it has one, and accept a suffix match.
    const own = prior.uid ? all.find((st) => String(st.studyInstanceUid || st.studyInstanceUID || '') === String(prior.uid)) : null;
    const want = normDesc((own && own.studyDescription) || prior.desc);
    const sameDesc = (d) => { const x = normDesc(d); return !want || !x || x === want || want.endsWith(' ' + x) || x.endsWith(' ' + want); };
    const out = [];
    for (const st of all) {
      const srs = (st.seriesList || []).filter(srIsReport);
      if (!srs.length) continue;
      const uid = String(st.studyInstanceUid || st.studyInstanceUID || '');
      if (prior.uid && uid === String(prior.uid)) { srs.slice().reverse().forEach((se, k) => out.push({ st, se, score: 100 - k, how: 'SR inside the prior’s own study' })); continue; }
      if (!srOnlyStudy(st)) continue;                                   // an SR inside ANOTHER image study belongs to that study
      const d = String(st.studyDate || '').replace(/\D/g, '').slice(0, 8);
      if (!ymd || (prior.stamp.y ? d !== ymd : d.slice(4) !== ymd)) continue;
      if (!sameDesc(st.studyDescription)) continue;
      const t = String(st.studyTime || '').replace(/\D/g, '').slice(0, 4);
      out.push({ st, se: srs[srs.length - 1], score: 50 + (hm && t && t !== '0000' && t === hm ? 20 : 0), how: 'SR study with the same date and description' + (hm && t === hm ? ' and time' : '') });
    }
    out.sort((a, b) => b.score - a.score);
    if (!out.length) return null;
    if (out.length > 1 && out[0].score === out[1].score && out[0].score < 90) return { ambiguous: out.length };
    const list = out.filter((x) => x.score >= 90 || x === out[0] || x.score > (out[1] ? out[1].score : -1));
    return Object.assign({}, out[0], { all: out[0].score >= 90 ? out.filter((x) => x.score >= 90).concat(out.filter((x) => x.score < 90).slice(0, 1)) : list.slice(0, 1) });
  }
  function srUrlOf(inst) {
    if (!inst) return '';
    const u = inst.urls;
    const vals = !u ? [] : typeof u === 'string' ? [u] : Object.values(u);
    const fromUrls = (u && !Array.isArray(u) && typeof u === 'object' && (u.wadouri || u.wadoUri)) || vals.find((x) => typeof x === 'string' && /^https?:\/\/|^\//.test(x)) || '';   // OnePacs: { 0: '…/wadop?studyUID=…', 1: 'websocket:…' }
    return String(inst.wadouri || inst.wadorsuri || inst.url || fromUrls || '').replace(/^(wadouri|dicomweb):/, '').replace(/&amp;/g, '&');
  }
  // WADO-URI (OnePacs's /wadop) returns an SR as an HTML page by default (seen 2026-12-16:
  // 200 text/html); &contentType=application/dicom gives the DICOM file with the signer.
  async function srFetch(inst) {
    const url = srUrlOf(inst);
    if (!url) throw new Error('the SR has no file link');
    const out = {};
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (res.ok) {
        const ct = String(res.headers.get('content-type') || '');
        if (/html|text\/plain|xml/i.test(ct)) out.html = await res.text();
        else out.ds = srParseBytes(new Uint8Array(await res.arrayBuffer()), ct);
      } else out.err = 'the SR page answered ' + res.status;
    } catch (e) { out.err = e.message; }
    if (!out.ds) {
      try {
        const res = await fetch(url + (url.includes('?') ? '&' : '?') + 'contentType=application%2Fdicom', { credentials: 'include' });
        const ct = String(res.headers.get('content-type') || '');
        if (res.ok && !/html/i.test(ct)) out.ds = srParseBytes(new Uint8Array(await res.arrayBuffer()), ct);
      } catch (e) {}
    }
    if (!out.html && !out.ds) throw new Error(out.err || 'the SR could not be read');
    return out;
  }
  function srParseBytes(bytes, ct) {
    const dp = PAGE.dicomParser || pkg('dicomParser');
    if (!dp) return null;
    if (/multipart/i.test(ct)) { const s = new TextDecoder('latin1').decode(bytes); const i = s.indexOf('\r\n\r\n'); const b = /boundary="?([^";]+)/.exec(ct); if (i > 0 && b) { const e = s.indexOf('--' + b[1], i + 4); bytes = bytes.slice(i + 4, e > 0 ? e - 2 : bytes.length); } }
    try { return dp.parseDicom(bytes); } catch (e) { return null; }
  }
  const srPN = (v) => { const p = String(v || '').split('=')[0].split('^').map((x) => x.trim()); if (!p[0]) return ''; return [p[3], p[1], p[2], p[0]].filter(Boolean).join(' ') + (p[4] ? ', ' + p[4] : ''); };
  const srDT = (d, t) => {
    const m = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?/.exec(String(d || '') + String(t || '').replace(/^(\d{8})/, ''));
    if (!m) return '';
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] || m[2];
    let s = mon + ' ' + +m[3] + ', ' + m[1];
    if (m[4] != null) { const h = +m[4], ap = h >= 12 ? 'PM' : 'AM'; s += ', ' + ((h % 12) || 12) + ':' + (m[5] || '00') + ' ' + ap; }
    return s;
  };
  // SR content tree -> a plain report ("FINDINGS:" / "IMPRESSION:" headings + text), so the
  // same section picker as the reporting window's report page is used.
  function srToReport(ds) {
    const str = (d, t) => { try { return d.string(t) || ''; } catch (e) { return ''; } };
    const nameOf = (d) => { try { const cn = d.elements.x0040a043; return cn && cn.items && cn.items[0] ? str(cn.items[0].dataSet, 'x00080104') : ''; } catch (e) { return ''; } };
    const lines = []; let person = '';
    const GENERIC = /^(finding|text|report( text)?|narrative|observation|comment|paragraph|section)$/i;
    const walk = (d, depth, parentName) => {
      const el = d.elements.x0040a730; if (!el || !el.items) return;
      for (const it of el.items) {
        const c = it.dataSet, vt = str(c, 'x0040a040').toUpperCase(), nm = nameOf(c);
        if (vt === 'CONTAINER') { if (nm) lines.push('', nm.toUpperCase() + ':'); walk(c, depth + 1, nm); }
        else if (vt === 'TEXT') { const tx = str(c, 'x0040a160'); if (tx) { if (nm && !GENERIC.test(nm) && nm.toUpperCase() !== String(parentName || '').toUpperCase()) lines.push('', nm.toUpperCase() + ':'); lines.push(...tx.replace(/\r\n?/g, '\n').split('\n')); } walk(c, depth + 1, parentName); }
        else if (vt === 'PNAME' && !person) { person = srPN(str(c, 'x0040a123')); }
        else walk(c, depth + 1, parentName);
      }
    };
    walk(ds, 0, nameOf(ds));
    // Who signed and when: Verifying Observer, else the content tree's person, else Author Observer.
    let signer = '', when = '';
    try { const v = ds.elements.x0040a073; if (v && v.items && v.items.length) { const it = v.items[v.items.length - 1].dataSet; signer = srPN(str(it, 'x0040a075')); when = srDT(str(it, 'x0040a030')); } } catch (e) {}
    if (!signer) signer = person;
    if (!when) when = srDT(str(ds, 'x00080023'), str(ds, 'x00080033'));
    const verified = str(ds, 'x0040a493').toUpperCase(), complete = str(ds, 'x0040a491').toUpperCase();
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const p = parseReport('<html><body>' + lines.map((l) => esc(l)).join('<br>') + '</body></html>');
    if (!rptOkName(signer)) { signer = ''; when = ''; }   // v3.62.6: "Unknown Unknown"
    p.signer = signer || p.signer; p.signedAt = when || p.signedAt;
    p.status = verified === 'VERIFIED' ? 'final' : verified === 'UNVERIFIED' || complete === 'PARTIAL' ? 'preliminary' : (p.status || '');
    p.lines = lines.length;
    return p;
  }
  const SR_CACHE = new Map();
  async function srImpression(prior) {
    const m = srFindFor(prior);
    if (!m) return { ok: false, why: 'no SR report for this prior in the viewer' };
    if (m.ambiguous) return { ok: false, why: m.ambiguous + ' SR reports match this prior’s date and description' };
    let best = null;
    for (const c of (m.all || [m]).slice(0, 4)) {
      for (const inst of (c.se.instances || []).slice().reverse().slice(0, 3)) {
        let r = null;
        try { r = await srReadOne(inst, c); } catch (e) { r = { ok: false, why: e.message }; }
        if (r.ok && /^(IMPRESSION|CONCLUSION)$/.test(r.section || 'IMPRESSION')) { best = r; break; }
        if (r.ok && (!best || !best.ok)) best = r;
        else if (!best) best = r;
      }
      if (best && best.ok && /^(IMPRESSION|CONCLUSION)$/.test(best.section || 'IMPRESSION')) break;
    }
    const r = best || { ok: false, why: 'the SR has no report text' };
    const p = r;
    log('SR impression: ' + (r.ok ? (p.section || 'IMPRESSION') + ' via ' + r.how : r.why));
    return r;
  }
  async function srReadOne(inst, m) {
    const key = inst && (inst.sopInstanceUid || inst.sopInstanceUID) || '';
    if (key && SR_CACHE.has(key)) return SR_CACHE.get(key);
    const f = await srFetch(inst);
    let p = f.ds ? srToReport(f.ds) : null;
    if (f.html && (!p || !p.impression || !/^(IMPRESSION|CONCLUSION)$/.test(p.section || ''))) {
      const h = parseReport(f.html);
      if (h.impression && (!p || !p.impression || /^(IMPRESSION|CONCLUSION)$/.test(h.section || ''))) p = Object.assign({}, h, p ? (rptOkName(p.signer) ? { signer: p.signer, signedAt: p.signedAt || h.signedAt, sigKind: p.sigKind, status: p.status || h.status } : { signer: h.signer, signedAt: h.signedAt, sigKind: h.sigKind, status: p.status || h.status }) : {});
    }
    // v4.2.2 (owner: "s:-- - UNKOWN, Verifying Organization" while the page said "Signed By <name>"):
    // the SR's own fields had no usable signer, so take it from the report page's text.
    if (p && p.impression && !rptOkName(p.signer) && f.html) {
      try { const h = parseReport(f.html); if (rptOkName(h.signer)) { p = Object.assign({}, p, { signer: h.signer, signedAt: p.signedAt || h.signedAt, sigKind: h.sigKind }); } } catch (e) {}
    }
    if (p && p.signer && !rptOkName(p.signer)) p = Object.assign({}, p, { signer: '' });
    p = p || { impression: '', lines: 0 };
    const r = p.impression ? Object.assign({ ok: true, source: 'sr', how: m.how + (f.ds ? '' : ', HTML page') }, p) : { ok: false, why: 'the SR has no report text' + (f.html ? ' (HTML page, ' + f.html.length + ' chars)' : '') };
    if (key) { SR_CACHE.set(key, r); capMap(SR_CACHE, 150); }
    return r;
  }

  // ---------------------------------------------------------------------------
  // v3.81.0: slowdown recorder (read only; nothing on screen).
  //   The radiologist sees the whole computer crawl now and then. Every OnePacs page with the
  //   script (viewer and the web/worklist/report pages) keeps a per-minute record of:
  //   how much of the minute this page's main thread was busy (Chrome long tasks), how late a
  //   1 s timer fired (the page was waiting: another tab in the same Chrome process, another
  //   program, or memory swapping), how much of that was this script, and JS memory.
  //   A minute that is >= 1/3 busy or has a timer late by >= 3 s is saved to a shared list
  //   (localStorage, last 40), so it can be copied after the slowdown is over:
  //   ⚙ Checks > "Copy slowdown check", or __panRevertSlow() in the console.
  //   Pages also say hello on a channel once a minute, so the check counts open OnePacs tabs.
  // ---------------------------------------------------------------------------
  function capMap(m, n) {   // Map or Set: drop the oldest entries past n
    if (!m || m.size <= n) return;
    let k = m.size - n;
    for (const key of [...m.keys()]) { m.delete(key); if (--k <= 0) break; }
  }
  function slowMonitor(kind) {
    if (slowMonitor.api) return slowMonitor.api;
    const KEY = 'onepacs-helper-slow-log', CH = 'onepacs-helper-slow';
    const me = Math.random().toString(36).slice(2), born = Date.now();
    const B = [];          // last 30 minutes of this page
    const peers = new Map();   // other pages: id -> { kind, t, heap }
    let cur = null, wasHidden = document.hidden, last = performance.now();
    const ver = () => scriptVersion() || '?';
    const heapMB = () => { try { const m = performance.memory; return m ? Math.round(m.usedJSHeapSize / 1048576) : 0; } catch (e) { return 0; } };
    const limitMB = () => { try { const m = performance.memory; return m ? Math.round(m.jsHeapSizeLimit / 1048576) : 0; } catch (e) { return 0; } };
    function tabs() {
      const now = Date.now(), c = { viewer: 0, web: 0 };
      for (const [k, p] of peers) { if (now - p.t > 150e3) peers.delete(k); else c[p.kind] = (c[p.kind] || 0) + 1; }
      c[kind] = (c[kind] || 0) + 1;
      return c;
    }
    const tabsText = (c) => (c.viewer || 0) + ' viewer, ' + (c.web || 0) + ' worklist/report';
    function bucket() {
      const m = Math.floor(Date.now() / 60000);
      if (!cur || cur.m !== m) {
        if (cur) closeMinute(cur);
        cur = { m, lt: 0, ltN: 0, ltMax: 0, lag: 0, js: 0, heap: 0, vis: 0 };
        B.push(cur); if (B.length > 30) B.shift();
      }
      return cur;
    }
    function readLog() { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
    function closeMinute(b) {
      if (b.vis < 20) return;                       // page hidden most of that minute: timers are throttled, nothing to judge
      if (b.lt < 20000 && b.lag < 3000) return;
      const l = readLog().filter((x) => Date.now() - x.t < 7 * 864e5);
      l.push({ t: b.m * 60000, kind, ver: ver(), busy: Math.round(b.lt / 600), js: Math.round(b.js), lag: Math.round(b.lag / 100) / 10, freeze: Math.round(b.ltMax / 100) / 10, heap: b.heap, tabs: tabs() });
      try { localStorage.setItem(KEY, JSON.stringify(l.slice(-40))); } catch (e) {}
    }
    try {
      new PerformanceObserver((list) => { const b = bucket(); for (const e of list.getEntries()) { b.lt += e.duration; b.ltN++; if (e.duration > b.ltMax) b.ltMax = e.duration; } }).observe({ type: 'longtask', buffered: false });
    } catch (e) {}
    setInterval(() => {
      const now = performance.now(), late = now - last - 1000; last = now;
      const b = bucket(), hid = document.hidden;
      if (!hid && !wasHidden) { b.vis++; if (late > b.lag) b.lag = late; }   // hidden pages are throttled on purpose: not counted
      wasHidden = hid;
      const h = heapMB(); if (h > b.heap) b.heap = h;
    }, 1000);
    let bc = null;
    try {
      bc = new BroadcastChannel(CH);
      bc.onmessage = (e) => { const d = e.data; if (d && d.type === 'hello' && d.id !== me) peers.set(d.id, { kind: d.kind, t: Date.now() }); else if (d && d.type === 'bye') peers.delete(d.id); };
      const hello = () => { try { bc.postMessage({ type: 'hello', id: me, kind }); } catch (e) {} };
      hello(); setInterval(hello, 60000);
      window.addEventListener('pagehide', () => { try { bc.postMessage({ type: 'bye', id: me }); } catch (e) {} });
    } catch (e) {}
    const hm = (t) => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
    const day = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate(); };
    function verdict(x) {
      const busy = x.busy, js = x.js / 600;           // both in % of the minute
      if (busy >= 33 && js >= busy * 0.25) return 'SCRIPT busy (' + Math.round(js) + '% of the minute)';
      if (busy >= 33) return 'OnePacs busy in this page (script only ' + Math.round(js) + '%)';
      if (x.lag >= 3) return 'page was WAITING (another OnePacs tab in the same Chrome process, another program, or memory/disk)';
      return 'mild';
    }
    function text() {
      bucket();
      const L = ['Slowdown check v' + ver() + ', ' + (kind === 'viewer' ? 'viewer' : 'worklist/report') + ' page, open ' + Math.round((Date.now() - born) / 60000) + ' min, now ' + day(Date.now()) + ' ' + hm(Date.now()),
        'OnePacs pages with the script open now: ' + tabsText(tabs()) + '. JS memory (shared by OnePacs tabs in one Chrome process): ' + heapMB() + ' MB of ' + limitMB() + ' MB',
        'This page, last 10 minutes (time: busy %, longest freeze s, timer late s, script ms, memory MB):'];
      for (const b of B.slice(-10)) L.push('  ' + hm(b.m * 60000) + ': ' + Math.round(b.lt / 600) + '%, ' + (b.ltMax / 1000).toFixed(1) + ', ' + (b.lag / 1000).toFixed(1) + ', ' + Math.round(b.js) + ', ' + b.heap + (b.vis < 20 ? ' (hidden)' : ''));
      const l = readLog();
      L.push('Slow minutes saved (all OnePacs pages, last 7 days, newest last): ' + (l.length ? '' : 'none'));
      for (const x of l.slice(-20)) L.push('  ' + day(x.t) + ' ' + hm(x.t) + ' ' + (x.kind === 'viewer' ? 'viewer' : 'worklist/report') + ' v' + x.ver + ': busy ' + x.busy + '%, freeze ' + x.freeze + ' s, late ' + x.lag + ' s, script ' + x.js + ' ms, ' + x.heap + ' MB, tabs ' + tabsText(x.tabs || {}) + ' -> ' + verdict(x));
      if (kind === 'viewer') { try { L.push(...lgText()); } catch (e) { L.push('image download watch: ' + e.message); } }
      L.push('How to read: "SCRIPT busy" = this script; "OnePacs busy" = OnePacs\u2019s own work in that page (image decoding etc.); "WAITING" = that page was idle but late, so the time went elsewhere (check Chrome Task Manager, Shift+Esc).');
      return L.join('\n');
    }
    try { (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window).__panRevertSlow = () => { const t = text(); console.log(t); return t; }; } catch (e) {}
    slowMonitor.api = { add(ms) { bucket().js += ms; }, text };
    return slowMonitor.api;
  }
  function copySlowReport() {
    const t = slowMonitor.api ? slowMonitor.api.text() : 'slowdown recorder not running on this page';
    try { navigator.clipboard.writeText(t).then(() => toast('Slowdown check copied. Paste it to Claude.', 2500), () => prompt('Copy this:', t)); } catch (e) { prompt('Copy this:', t); }
    console.log('[Pan-revert] ' + t);
  }

  // ---------------------------------------------------------------------------
  // v4.14.0: image-load guard and image-download watch
  //   OnePacs's incident report of Dec 18 (Web Viewer 7 image servers stuck at "Downloading 0%"
  //   on Dec 9, 15 and 17): one browser opened and dropped 200-300 image downloads in 2-3
  //   minutes, each under a second, and each dropped download held a server connection for
  //   2 minutes. The script never aborts a download itself, but several features start image
  //   loads (read-ahead, thumbnails) or swap a pane's series (which can make the viewer drop
  //   the old series' downloads). Two safeguards:
  //   1. Guard: every image load and pane swap the script starts goes through lgAllow(). Loads
  //      and swaps it starts on its own (read-ahead, thumbnails, priors following, opening
  //      defaults, put-backs) stop for the rest of the minute once cfg.loadGuardLoads loads or
  //      cfg.loadGuardSwaps swaps were started in the last 60 s. What the radiologist asks for
  //      by hand (a click, a key) always goes, and is counted.
  //   2. Watch (read only): counts this page's image downloads that start, and those cut off
  //      before they finish (XHR abort, fetch AbortError, a websocket closed within 1 s), and
  //      how many of them the script asked for. If cfg.loadGuardTrip are cut off within 60 s,
  //      the script pauses its own extra loading for 3 minutes and saves the minute to a log
  //      (numbers only) that the slowdown check prints: whose browser, and whether it was the
  //      script or the viewer itself.
  // ---------------------------------------------------------------------------
  function lg() {
    return lg.s || (lg.s = { ev: { load: [], swap: [] }, ab: [], min: [], paused: 0, pausedWhy: '', mine: new Map(), inScript: 0, net: false, netWhy: '', held: 0, warned: 0 });
  }
  const LG_NET_KEY = 'onepacs-helper-net-log';
  function lgMinute() {
    const s = lg(), m = Math.floor(Date.now() / 60000);
    let b = s.min[s.min.length - 1];
    if (!b || b.m !== m) {
      if (b) lgCloseMinute(b);
      b = { m, load: 0, loadUser: 0, swap: 0, swapUser: 0, held: 0, heldBy: {}, by: {}, nStart: 0, nMine: 0, nCut: 0, nCutMine: 0, nShort: 0, nFail: 0, nWs: 0, nWsShort: 0, trip: false };
      s.min.push(b); if (s.min.length > 30) s.min.shift();
    }
    return b;
  }
  function lgReadNet() { try { const l = JSON.parse(localStorage.getItem(LG_NET_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
  function lgCloseMinute(b) {
    // Keep a minute with many cut-off downloads, a tripped pause, or loads held back.
    if (!(b.trip || b.nCut + b.nWsShort >= 20 || b.held)) return;
    const l = lgReadNet().filter((x) => Date.now() - x.t < 7 * 864e5 && x.t !== b.m * 60000);   // a minute saved early (at a pause) is replaced
    l.push({ t: b.m * 60000, ver: scriptVersion() || '?', start: b.nStart, mine: b.nMine, cut: b.nCut, cutMine: b.nCutMine, short: b.nShort, fail: b.nFail, ws: b.nWs, wsShort: b.nWsShort, load: b.load, swap: b.swap, held: b.held, trip: b.trip });
    try { localStorage.setItem(LG_NET_KEY, JSON.stringify(l.slice(-40))); } catch (e) {}
  }
  const lgOn = () => cfg.loadGuard !== false;
  // May the script start this? kind 'load' | 'swap'; who: a short name; prio 'user' (asked for by
  // hand: always allowed) | 'auto' | 'bg'.
  function lgAllow(kind, who, prio) {
    const s = lg(), now = Date.now(), b = lgMinute();
    const q = s.ev[kind] || (s.ev[kind] = []);
    while (q.length && now - q[0] > 60000) q.shift();
    if (prio !== 'user' && lgOn()) {
      const lim = kind === 'swap' ? Math.max(4, +cfg.loadGuardSwaps || 60) : Math.max(10, +cfg.loadGuardLoads || 120);
      const why = now < s.paused ? 'paused: ' + s.pausedWhy : q.length >= lim ? kind + ' limit ' + lim + ' a minute reached' : '';
      if (why) {
        s.held++; b.held++; b.heldBy[who] = (b.heldBy[who] || 0) + 1;
        if (now - s.warned > 60000) { s.warned = now; log('load guard: held back ' + kind + ' (' + who + '): ' + why); }
        return false;
      }
    }
    q.push(now); if (q.length > 2000) q.shift();
    b[kind] = (b[kind] || 0) + 1; if (prio === 'user') b[kind + 'User'] = (b[kind + 'User'] || 0) + 1;
    b.by[who] = (b.by[who] || 0) + 1;
    return true;
  }
  // The script's own image load: guarded, remembered for the watch. Returns the loader's promise, or
  // null when held back.
  function lgLoad(id, who, prio, fn) {
    if (!lgAllow('load', who, prio)) return null;
    const s = lg();
    try { const u = String(id).replace(/^[a-z][\w+.-]*:(?=(https?|wss?):)/i, ''); s.mine.set(u, Date.now()); if (s.mine.size > 3000) capMap(s.mine, 2000); } catch (e) {}
    s.inScript++;
    try { return fn ? fn(id) : (PAGE.cornerstone.loadAndCacheImage(id)); } finally { s.inScript--; }
  }
  // A pane swap the script starts (OHIF's rerenderViewportWithNewDisplaySet).
  function lgSwap(lm, idx, ds, who, prio) {
    if (!lgAllow('swap', who, prio)) return false;
    lm.rerenderViewportWithNewDisplaySet(idx, ds);
    return true;
  }
  // --- the watch (read only) ---
  const LG_IMG_URL = /wado|objectuid=|seriesuid=|\/frames?\b|\/instances\/|\/rendered|dicom|\.dcm\b|getimage|imageservlet|\/image[s]?\//i;
  const LG_NOT_IMG = /\.(js|css|svg|png|gif|ico|woff2?|html?)(\?|$)/i;
  function lgIsImg(u) { u = String(u || ''); return LG_IMG_URL.test(u) && (!LG_NOT_IMG.test(u) || /objectuid=/i.test(u)); }
  function lgIsMine(u) {
    const s = lg(); if (s.inScript > 0) return true;
    u = String(u || ''); if (s.mine.has(u)) return true;
    try { const a = new URL(u, location.href).href; if (s.mine.has(a)) return true; } catch (e) {}
    return false;
  }
  function lgCut(mine, ms, ws) {
    const s = lg(), b = lgMinute(), now = Date.now();
    if (ws) b.nWsShort++; else { b.nCut++; if (mine) b.nCutMine++; if (ms < 1000) b.nShort++; }
    s.ab.push([now, mine ? 1 : 0]); while (s.ab.length && now - s.ab[0][0] > 60000) s.ab.shift();
    const trip = Math.max(10, +cfg.loadGuardTrip || 40);
    if (s.ab.length >= trip && now >= s.paused) {
      const mineN = s.ab.filter((x) => x[1]).length;
      s.paused = now + 180000; s.pausedWhy = s.ab.length + ' image downloads cut off in this window within a minute (' + mineN + ' asked for by the script)';
      b.trip = true;
      log('load guard: ' + s.pausedWhy + '; the script\u2019s own extra loading is paused for 3 minutes');
      try { if (lgOn()) toast('Many image downloads were cut off in this window. The helper script paused its own extra image loading for 3 minutes.', 4000); } catch (e) {}
      try { lgCloseMinute(b); } catch (e) {}   // save now, in case the window closes (the minute's end saves it again, updated)
    }
  }
  function lgNetStart() {
    const s = lg(); if (s.net || cfg.netWatch === false) return;
    const W = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;
    s.net = true;
    try {
      const X = W.XMLHttpRequest && W.XMLHttpRequest.prototype;
      if (X && !X.__lgHooked) {
        const open0 = X.open, send0 = X.send;
        X.open = function (m, u) { try { this.__lgU = String(u || ''); } catch (e) {} return open0.apply(this, arguments); };
        X.send = function () {
          try {
            const u = this.__lgU;
            if (u && lgIsImg(u)) {
              const t0 = Date.now(), mine = lgIsMine(u), b = lgMinute();
              b.nStart++; if (mine) b.nMine++;
              this.addEventListener('abort', () => { try { lgCut(mine, Date.now() - t0, false); } catch (e) {} });
              this.addEventListener('error', () => { try { lgMinute().nFail++; } catch (e) {} });
            }
          } catch (e) {}
          return send0.apply(this, arguments);
        };
        X.__lgHooked = true;
      }
    } catch (e) { s.netWhy += 'xhr: ' + e.message + '; '; }
    try {
      const f0 = W.fetch;
      if (typeof f0 === 'function' && !f0.__lgHooked) {
        const f1 = function (input) {
          const p = f0.apply(this, arguments);
          try {
            const u = typeof input === 'string' ? input : (input && input.url) || String(input || '');
            if (lgIsImg(u)) {
              const t0 = Date.now(), mine = lgIsMine(u), b = lgMinute();
              b.nStart++; if (mine) b.nMine++;
              p.catch((e) => { try { if (e && e.name === 'AbortError') lgCut(mine, Date.now() - t0, false); else lgMinute().nFail++; } catch (er) {} });
            }
          } catch (e) {}
          return p;
        };
        f1.__lgHooked = true;
        W.fetch = f1;
      }
    } catch (e) { s.netWhy += 'fetch: ' + e.message + '; '; }
    try {
      const WS = W.WebSocket;
      if (typeof WS === 'function' && !WS.__lgHooked && typeof Proxy === 'function') {
        W.WebSocket = new Proxy(WS, {
          construct(target, args, nt) {
            const ws = Reflect.construct(target, args, nt);
            try {
              const t0 = Date.now(); lgMinute().nWs++;
              ws.addEventListener('close', () => { try { if (Date.now() - t0 < 1000) lgCut(false, Date.now() - t0, true); } catch (e) {} });
            } catch (e) {}
            return ws;
          },
          get(target, k, r) { if (k === '__lgHooked') return true; return Reflect.get(target, k, r); },
        });
      }
    } catch (e) { s.netWhy += 'websocket: ' + e.message + '; '; }
  }
  // For the slowdown check.
  function lgText() {
    const s = lg(), L = [];
    lgMinute();
    const hm = (t) => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
    const day = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate(); };
    L.push('Image downloads in this window (v4.14.0 watch ' + (s.net ? 'on' : 'off') + (s.netWhy ? ', ' + s.netWhy : '') + '; guard ' + (lgOn() ? 'on: script loads ' + (+cfg.loadGuardLoads || 120) + '/min, pane swaps ' + (+cfg.loadGuardSwaps || 60) + '/min, pause after ' + (+cfg.loadGuardTrip || 40) + ' cut off in a minute' : 'OFF') + ')' + (Date.now() < s.paused ? '. PAUSED now: ' + s.pausedWhy : ''));
    L.push('  per minute (time: started / by script, cut off / by script / under 1 s, failed, websockets opened / closed under 1 s; script loads, pane swaps (by hand), held back):');
    for (const b of s.min.slice(-10)) {
      const by = Object.entries(b.by).map(([k, v]) => k + ' ' + v).join(', ');
      L.push('  ' + hm(b.m * 60000) + ': ' + b.nStart + ' / ' + b.nMine + ', ' + b.nCut + ' / ' + b.nCutMine + ' / ' + b.nShort + ', ' + b.nFail + ', ' + b.nWs + ' / ' + b.nWsShort + '; ' + b.load + ' (' + b.loadUser + '), ' + b.swap + ' (' + b.swapUser + '), ' + b.held + (by ? '  [' + by + ']' : ''));
    }
    const l = lgReadNet();
    L.push('Minutes with 20+ cut-off image downloads, a pause, or held-back loads (all viewer windows, last 7 days): ' + (l.length ? '' : 'none'));
    for (const x of l.slice(-20)) L.push('  ' + day(x.t) + ' ' + hm(x.t) + ' v' + x.ver + ': ' + x.start + ' started (' + x.mine + ' by script), ' + x.cut + ' cut off (' + x.cutMine + ' by script, ' + x.short + ' under 1 s), ' + x.wsShort + ' websockets closed under 1 s, script ' + x.load + ' loads + ' + x.swap + ' swaps, ' + x.held + ' held back' + (x.trip ? ', PAUSED' : '') + ' -> ' + (x.cut + x.wsShort < 20 ? 'mild' : x.cutMine * 2 >= x.cut && x.cut ? 'SCRIPT\u2019s downloads' : 'the VIEWER\u2019s own downloads'));
    return L;
  }
  try { ((typeof unsafeWindow !== 'undefined' && unsafeWindow) || window).__panRevertNet = () => { const t = lgText().join('\n'); console.log(t); return t; }; } catch (e) {}

  // ---- Report side: tick the matching comparison toggle --------------------
  function reportBridge() {
    const RPAGE = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;
    const done = new Set();          // report + prior, clicked (or found on) already
    let pending = [];
    const say = (m) => console.log('[Pan-revert] comparison: ' + m);
    const TIP = /comparing the current study/i;
    const tipOf = (el) => ['data-qtip', 'title', 'data-original-title', 'oldtitle', 'aria-label', 'data-tooltip', 'data-title', 'data-tip', 'data-content', 'tooltip'].map((a) => el.getAttribute && el.getAttribute(a)).find((v) => v && TIP.test(v));
    // v3.81.0: rows() read every text cell of the page. It ran once per waiting message every
    // 1.5 s, and each hashchange (every OnePacs page change in this tab) added the last 2 hours
    // of viewed priors again, so on a big worklist page the waiting list could grow to hundreds
    // of full-page scans per tick. Now: one scan per second at most, only where Study History
    // can be (report page, its grid, or a current-study row), and no duplicate waiting messages.
    let rowsMemo = { t: 0, v: [] };
    function rows() {
      if (Date.now() - rowsMemo.t < 1000 && rowsMemo.v.every((r) => r.row.isConnected)) return rowsMemo.v;
      const v = studyHistoryHere() ? rowsScan() : [];
      rowsMemo = { t: Date.now(), v };
      return v;
    }
    function studyHistoryHere() {
      if (/report/i.test(location.hash)) return true;
      if (document.querySelector('.op-current-study')) return true;
      try { const X = RPAGE.Ext; return !!(X && X.ComponentQuery && X.ComponentQuery.query('priorsgrid').length); } catch (e) { return false; }
    }
    function rowsScan() {
      const out = [];
      for (const el of document.querySelectorAll('td, div, span')) {
        if (el.children.length > 2) continue;
        const t = (el.textContent || '').trim();
        if (t.length > 30 || !/^\d{1,2}\/\d{1,2}(\/\d{2,4})?\s+\d{1,2}:\d{2}(\s+[A-Z]{2,5})?$/.test(t)) continue;
        const row = el.closest('tr');                  // Study History is a grid; notes panels etc. are ignored
        if (row && !out.some((r) => r.row === row)) out.push({ row, stamp: stampOfRow(t), text: (row.innerText || row.textContent || '').replace(/\s+/g, ' ').trim() });
      }
      return out;
    }
    function findToggle(row) {
      for (const el of [row, ...row.querySelectorAll('*')]) if (tipOf(el)) return el;
      // Fallback: OnePacs's first action icon when it is the plain folder (never "Add case to folder").
      const f = row.querySelector('.x-action-col-0.fa-folder, .x-action-col-0.fa-folder-open');
      return f || null;
    }
    function isOn(tg) {
      const bits = [tg, ...tg.querySelectorAll('*')].map((n) => [typeof n.className === 'string' ? n.className : (n.className && n.className.baseVal) || '', n.getAttribute('src') || '', n.getAttribute('aria-pressed') === 'true' ? 'active' : '', n.getAttribute('aria-checked') === 'true' ? 'active' : '', n.checked ? 'checked' : ''].join(' ')).join(' ');
      return /folder-?open|\bopen\b|active|selected|checked|\bon\b/i.test(bits);
    }
    // OnePacs's grid (ExtJS) listens for pointer and mouse events: send the full click.
    function pressEl(tg) {
      const r = tg.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const ev = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true };
      try { tg.dispatchEvent(new PointerEvent('pointerdown', ev)); } catch (e) {}
      tg.dispatchEvent(new MouseEvent('mousedown', ev));
      try { tg.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, ev, { buttons: 0 }))); } catch (e) {}
      tg.dispatchEvent(new MouseEvent('mouseup', Object.assign({}, ev, { buttons: 0 })));
      tg.dispatchEvent(new MouseEvent('click', Object.assign({}, ev, { buttons: 0 })));
    }
    function apply(msg, opt) {   // v4.8.0: opt.force = asked by the radiologist's button (runs with the automatic switch off too); opt.dry = only read the toggle (apply.was = 'on' | 'off')
      const o = opt || {};
      apply.was = '';
      if ((cfg.reportCompare === false && !o.force) || msg.host !== location.host) return 'off';
      const rs = rows();
      if (!rs.length) return 'no study history rows yet';
      if (!rs.some((r) => findToggle(r.row))) return 'study history not loaded yet';
      if (!reportIsFor(rs, msg.current)) return 'this report is for another study';
      const want = normDesc(msg.prior.desc), mod = priorMod(msg.prior);
      // v3.88.0: OnePacs's own study id first: where the grid's records can be read and one row
      // carries the prior's UID, that row is the one. Otherwise date, time and description, as before.
      const byUid = rowOfUid(rs, msg.prior.uid);
      // v4.19.2: Study History holds that exact study, but its row is not drawn now (scrolled away or
      // filtered). Another study can have the same time and name, so wait rather than match by those.
      if (!byUid && msg.prior.uid) { const P = priorsRecords(); if (P && P.recs && P.recs.some((x) => { try { return String(x.get('studyInstanceUID') || '') === String(msg.prior.uid); } catch (e) { return false; } })) return 'that prior\u2019s row is not showing'; }
      const hits = byUid ? [{ r: byUid, score: 99 }] : rs.filter((r) => sameStamp(r.stamp, msg.prior.stamp) && !sameStamp(r.stamp, msg.current.stamp) || (sameStamp(r.stamp, msg.prior.stamp) && normDesc(r.text).includes(want)))
        .map((r) => ({ r, score: rowScore(want, mod, r.text) }))
        .sort((a, b) => b.score - a.score);
      if (!hits.length) return 'prior not in Study History';
      if (hits.length > 1 && hits[0].score === hits[1].score) return 'more than one row matches, left alone';
      const row = hits[0].r.row, tg = findToggle(row);
      // v3.86.0: the key names the study being read too. With the page address alone, the first check
      // after a page change (the grid still showing the last case) marked the prior as handled for
      // the NEW report, so the same prior was never ticked when the same patient's next study was read.
      const key = location.hash.replace(/\?.*$/, '') + '|' + JSON.stringify(msg.current.stamp) + normDesc(msg.current.desc) + '|' + hits[0].r.text.slice(0, 80);
      if (done.has(key) && !o.force && !o.dry) return 'done';
      if (!tg) return 'toggle not found in the row';
      if (tg.classList.contains('x-item-disabled') || row.classList.contains('op-current-study')) return 'that row is the current study';
      if (cfg.reportLinked !== false && isLinkedRow(row)) return 'that row is linked to this report, not a comparison';   // v3.56.0
      if (isOn(tg)) { apply.was = 'on'; if (!o.dry) { done.add(key); say('already on: ' + hits[0].r.text.slice(0, 60)); } return 'done'; }
      if (o.dry) { apply.was = 'off'; return 'done'; }
      done.add(key);                                   // never click the same toggle twice
      apply.was = 'clicked';
      pressEl(tg);
      lastNote = (o.force ? 'added from the viewer: ' : 'switched ON: ') + hits[0].r.text.slice(0, 40);
      say('switched ON for ' + hits[0].r.text.slice(0, 60));
      // Check it took; if OnePacs redraws the row, look the toggle up again.
      setTimeout(() => { const t2 = findToggle(row.isConnected ? row : document.body); say('after click, the toggle reads ' + (t2 && row.isConnected ? (isOn(t2) ? 'ON' : 'still off') : 'redrawn')); }, 800);
      return 'done';
    }
    // v3.48.0: exams linked together on this report (read only, nothing is clicked).
    // A row counts when OnePacs marks it as the current study (several rows = linked
    // exams), or when it carries a link mark (class or tooltip). If most rows carry the
    // mark, it is an action icon on every row, not a link, and is ignored.
    // v3.56.0: linked exams come from OnePacs's own Study History records (ExtJS 'priorsgrid'
    // store, field studyLinkStatus), matched by studyInstanceUID. Fallback: the row's
    // link icon (action column 7: 'op-study-unlinked' = not linked). The gold padlock is
    // NOT a link: it is the study lock ("Locked by …"), so it is ignored (v3.49–3.55 used it).
    // The current row has the green asterisk (action column 0) or 'op-current-study'.
    function priorsRecords() {
      try {
        const X = RPAGE.Ext; const g = X && X.ComponentQuery && X.ComponentQuery.query('priorsgrid')[0];
        if (!g || typeof g.getStore !== 'function') return null;
        return { g, view: typeof g.getView === 'function' ? g.getView() : null, recs: g.getStore().getRange() };
      } catch (e) { return null; }
    }
    // v4.7.1: the date and time exactly as Study History SHOWS them (e.g. "12/19 18:36 CST").
    // OnePacs draws that column in its own time zone, which can differ from the raw studyDateTime
    // value read in this browser (a chest film showed 13:36 in the pop-out but 18:36 CST here).
    // Uses the column's own renderer, else the drawn cell's text. Returns {mo, d, y?, h, mi} or null.
    function histTimeCol(P) {
      try {
        const g = P && P.g; if (!g) return null;
        const cols = typeof g.getColumns === 'function' ? g.getColumns() : g.headerCt && typeof g.headerCt.getGridColumns === 'function' ? g.headerCt.getGridColumns() : [];
        return (cols || []).find((c) => c && c.dataIndex === 'studyDateTime') || null;
      } catch (e) { return null; }
    }
    function histParseShown(txt) {
      const m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?/i.exec(String(txt || '').replace(/<[^>]*>/g, ' '));
      if (!m) return null;
      let h = +m[4]; if (m[6]) { if (/pm/i.test(m[6]) && h < 12) h += 12; if (/am/i.test(m[6]) && h === 12) h = 0; }
      const out = { mo: +m[1], d: +m[2], h, mi: +m[5] };
      if (m[3]) out.y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
      return out.mo >= 1 && out.mo <= 12 && out.d >= 1 && out.d <= 31 && h < 24 && out.mi < 60 ? out : null;
    }
    function histShownTime(P, col, rec, w) {
      if (!col) return null;
      try {
        if (typeof col.renderer === 'function') {
          const x = histParseShown(col.renderer.call(col.scope || col, w, {}, rec, 0, 0, P.g.getStore(), P.view));
          if (x) return x;
        }
      } catch (e) {}
      try {
        const v = P.view; const node = v && typeof v.getNode === 'function' ? v.getNode(rec) : null;
        const cell = node && col.getCellSelector ? node.querySelector(col.getCellSelector()) : null;
        if (cell) return histParseShown(cell.textContent);
      } catch (e) {}
      return null;
    }
    function recOfRow(P, row) {
      try { if (!P || !P.view) return null; const it = typeof P.view.findItemByChild === 'function' ? P.view.findItemByChild(row) : row; const r = it ? P.view.getRecord(it) : null; return r && typeof r.get === 'function' ? r : null; } catch (e) { return null; }
    }
    const rowIsCur = (row) => row.classList.contains('op-current-study') || !!row.querySelector('.fa-asterisk.op-green');
    const rowLinkedByIcon = (row) => { const i = row.querySelector('.x-action-col-7'); const c = i ? String(i.className) : ''; return /op-study-/.test(c) && !/op-study-unlinked/.test(c); };
    function isLinkedRow(row) {
      if (rowIsCur(row)) return false;
      const rec = recOfRow(priorsRecords(), row);
      const v = rec ? rec.get('studyLinkStatus') : undefined;
      return typeof v === 'boolean' ? v : rowLinkedByIcon(row);
    }
    // v3.86.0: is this window's report the one for the study being read in the viewer? Before, it
    // was enough for that study to be listed anywhere in Study History. With two studies of one
    // patient, a prior viewed while reading study B could then be ticked on study A's report (the
    // window still on A, or still drawing A's rows just after the page change). Now, where OnePacs
    // marks a current row: the row that fits the viewer's study best must be that current row, or
    // must not be a row OnePacs shows as NOT linked (linked exams share one report). Where the
    // current mark or the link status can't be read, the old rule stands. This only ever holds a
    // tick back; it never adds one.
    function linkState(row) {   // true = linked, false = shown as not linked, undefined = can't tell
      const rec = recOfRow(priorsRecords(), row);
      const v = rec ? rec.get('studyLinkStatus') : undefined;
      if (typeof v === 'boolean') return v;
      const i = row.querySelector('.x-action-col-7'); const c = i ? String(i.className) : '';
      return /op-study-unlinked/.test(c) ? false : /op-study-/.test(c) ? true : undefined;
    }
    function rowOfUid(rs, uid) {   // v3.88.0: the drawn row whose OnePacs record has this study UID
      if (!uid) return null;
      const P = priorsRecords();
      if (!P) return null;
      for (const r of rs) { const rec = recOfRow(P, r.row); if (rec && String(rec.get('studyInstanceUID') || '') === String(uid)) return r; }
      return null;
    }
    function reportIsFor(rs, cur) {
      // v3.88.0: by OnePacs's own study id first, where OnePacs marks a current row: the viewer's
      // study must be that row, or linked to this report.
      if (cur.uid && rs.some((r) => rowIsCur(r.row))) { const u = rowOfUid(rs, cur.uid); if (u) return rowIsCur(u.row) || linkState(u.row) === true; }
      const cand = rs.filter((r) => sameStamp(r.stamp, cur.stamp));
      if (!cand.length) return false;
      if (!rs.some((r) => rowIsCur(r.row))) return true;
      const want = normDesc(cur.desc), mod = priorMod(cur);
      const sc = cand.map((r) => ({ r, s: rowScore(want, mod, r.text) }));
      const top = Math.max(...sc.map((x) => x.s));
      const best = sc.filter((x) => x.s === top).map((x) => x.r);
      if (best.some((r) => rowIsCur(r.row))) return true;
      return !best.every((r) => linkState(r.row) === false);
    }
    // v4.19.0: link one study to this report, asked for from the series window. Presses OnePacs's
    // own Link Study icon (action column 7) on the row with that study UID, only when it reads
    // "not linked" (the same icon unlinks). OnePacs's warning is passed to the series window as it
    // stands and waits for the radiologist; only the button they picked is pressed, and only while
    // the very same warning is still showing. A warning that has boxes to fill in, or that can't be
    // read, is left for them to answer here. Nothing about it is stored.
    const LINK_WID = Math.random().toString(36).slice(2);
    const linkShown = (n) => { if (!n || !n.isConnected) return false; const r = n.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.right <= 0 || r.bottom <= 0) return false; const c = getComputedStyle(n); return c.visibility !== 'hidden' && c.display !== 'none'; };
    function linkDialogs() {
      const l = [...document.querySelectorAll('.x-window, .x-message-box, [role="dialog"], [role="alertdialog"]')].filter((n) => linkShown(n) && !n.closest('[data-pan-revert-ui]'));
      return l.filter((n) => !l.some((m) => m !== n && m.contains(n)));
    }
    function linkDialogRead(d) {
      const txt = (n) => String(n ? n.innerText || n.textContent || '' : '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
      let els = [...d.querySelectorAll('.x-btn, button, [role="button"]')].filter((b) => linkShown(b) && !b.closest('.x-tool, .x-window-header'));
      els = els.filter((b) => !els.some((m) => m !== b && m.contains(b)));
      const buttons = els.map((b) => ({ el: b, label: txt(b), off: /x-(btn|item)-disabled/.test(String(b.className)) || b.disabled === true || b.getAttribute('aria-disabled') === 'true' }));
      const head = d.querySelector('.x-window-header'); const title = txt(head && head.querySelector('.x-title-text, .x-window-header-title, .x-window-header-text')) || txt(head).split('\n')[0];
      let text = txt(d.querySelector('.x-window-body') || d);
      if (!text || !d.querySelector('.x-window-body')) { const lb = new Set(buttons.map((b) => b.label)); text = text.split('\n').filter((l) => !lb.has(l) && l !== title).join('\n'); }
      const form = [...d.querySelectorAll('input, textarea, select, [contenteditable="true"], .x-form-field')].some(linkShown);
      const ok = !form && text.length > 0 && text.length < 3000 && buttons.length > 0 && buttons.length < 6 && buttons.every((b) => b.label && b.label.length < 60) && new Set(buttons.map((b) => b.label)).size === buttons.length;
      return { ok, title, text, buttons, sig: JSON.stringify([title, text, buttons.map((b) => b.label)]) };
    }
    const linkIcon = (row) => [...row.querySelectorAll('.x-action-col-icon, [class*="op-study-"]')].find((n) => /op-study-unlinked/.test(String(n.className)) && !/x-(item|action-col)-disabled|x-hidden/.test(String(n.className))) || null;
    const linkRowNow = (uid) => { rowsMemo.t = 0; const r = rowOfUid(rows(), uid); return r ? r.row : null; };
    const linkRec = (uid) => { const P = priorsRecords(); return P && P.recs ? P.recs.find((x) => { try { return String(x.get('studyInstanceUID') || '') === uid; } catch (e) { return false; } }) : null; };
    const linkIsOn = (uid) => { const r = linkRec(uid); return !!r && r.get('studyLinkStatus') === true; };
    // null = this window is not for that case; else { state: 'here' | 'linked' | 'no', why, icon }
    function linkCheck(q) {
      if (!linkRec(q.cur)) return null;
      const no = (why) => ({ state: 'no', why });
      const curRow = linkRowNow(q.cur);
      if (!curRow || !(rowIsCur(curRow) || (linkState(curRow) === true && rows().some((r) => rowIsCur(r.row))))) return no('the open report is for another study of this patient. Open the report of the study you are reading.');
      if (!linkRec(q.uid)) return no('this study is not in the report\u2019s Study History.');
      if (linkIsOn(q.uid)) return { state: 'linked' };
      const row = linkRowNow(q.uid);
      if (!row) return no('its Study History row is not on screen in the reporting window. Scroll to it there, then try again.');
      if (rowIsCur(row)) return no('that is the study this report is for.');
      const icon = linkIcon(row);
      if (!icon) return no('OnePacs shows no link icon for this study, so it can\u2019t be linked from here.');
      if (linkDialogs().length && [...document.querySelectorAll('.x-mask')].some(linkShown)) return no('OnePacs already has a window open on the report. Close it there first.');
      return { state: 'here', icon };
    }
    let linkJob = null;
    function linkMsg(q, post) {
      if (cfg.reportLink === false || q.host !== location.host || !q.uid || !q.cur) return;
      const say2 = (m) => post(Object.assign({ type: 'link-reply', id: q.id, wid: LINK_WID }, m));
      if (q.type === 'link-find') { const c = linkCheck(q); if (c) say2({ state: c.state, why: c.why }); return; }
      if (q.wid !== LINK_WID) return;
      if (q.type === 'link-answer') {
        const j = linkJob;
        if (!j || j.id !== q.id || j.step !== q.step || !j.dlg) return say2({ state: 'no', why: 'that warning is no longer open. Check Study History.' });
        const now = linkShown(j.dlg) ? linkDialogRead(j.dlg) : null, b = now && now.buttons[q.i];
        if (!now || now.sig !== j.sig || !b || b.label !== q.label || b.off) return say2({ state: 'there', why: 'The warning changed before your answer arrived, so nothing was pressed. Answer it in the reporting window.' });
        j.picked = b.label; pressEl(b.el); j.since = Date.now(); return;
      }
      if (q.type !== 'link-go') return;
      const c = linkCheck(q);
      if (!c) return say2({ state: 'no', why: 'the report changed. Try again.' });
      if (c.state !== 'here') return say2({ state: c.state, why: c.why });
      if (linkJob) clearInterval(linkJob.timer);
      const j = linkJob = { id: q.id, step: 0, dlg: null, sig: '', picked: '', before: new Set(linkDialogs()), since: Date.now(), t0: Date.now(), timer: 0 };
      say2({ state: 'working' });
      const finish = (m) => { clearInterval(j.timer); if (linkJob === j) linkJob = null; say2(m); say('link: ' + m.state); };
      j.timer = setInterval(() => {
        if (linkIsOn(q.uid)) { lastNote = 'linked from the series window'; finish({ state: 'linked' }); lnkLast = ''; try { rowsMemo.t = 0; linkedTick(); } catch (e) {} badge(); return; }
        const open = linkDialogs().filter((d) => !j.before.has(d));   // a window that was open all along is not the warning
        if (j.dlg && open.includes(j.dlg) && linkDialogRead(j.dlg).sig === j.sig) { j.since = Date.now(); if (Date.now() - j.t0 > 15 * 60e3) finish({ state: 'no', why: 'OnePacs\u2019s warning is still waiting in the reporting window.' }); return; }
        if (open.length) {   // a new warning, or the next one
          const d = open[open.length - 1], x = linkDialogRead(d);
          if (!x.text && Date.now() - j.since < 1500) return;   // still drawing
          j.dlg = d; j.sig = x.sig; j.step++; j.since = Date.now();
          if (x.ok) say2({ state: 'ask', step: j.step, title: x.title, text: x.text, buttons: x.buttons.map((b) => ({ label: b.label, off: b.off })) });
          else say2({ state: 'there', why: 'OnePacs is asking something that has to be answered in the reporting window.' });
          return;
        }
        if (Date.now() - j.since > 6000) finish({ state: 'no', why: j.step ? 'the warning was closed' + (j.picked ? ' (you picked \u201c' + j.picked + '\u201d)' : '') + ' and OnePacs still shows the study as not linked.' : 'OnePacs did not react to the link icon. Use the icon in Study History.' });
      }, 200);
      pressEl(c.icon);
    }
    let lnkLast = '', lnkInfo = 'not checked yet';
    function linkedRows() {
      const rs = rows();
      const P = priorsRecords();
      const seen = new Set();
      for (const r of rs) {
        const rec = recOfRow(P, r.row);
        r.uid = rec ? String(rec.get('studyInstanceUID') || '') : '';
        if (r.uid) seen.add(r.uid);
        r.cur = rowIsCur(r.row);
        const v = rec ? rec.get('studyLinkStatus') : undefined;
        r.linked = !r.cur && (typeof v === 'boolean' ? v : rowLinkedByIcon(r.row));
        r.how = typeof v === 'boolean' ? 'record' : 'icon';
      }
      const cur = rs.filter((r) => r.cur);
      const marked = rs.filter((r) => r.linked);
      // Linked records whose row isn't drawn (scrolled out of the grid).
      if (P && P.recs) for (const rec of P.recs) {
        try {
          const uid = String(rec.get('studyInstanceUID') || '');
          if (!uid || seen.has(uid) || rec.get('studyLinkStatus') !== true) continue;
          const dt = rec.get('studyDateTime'); const d = dt instanceof Date ? dt : new Date(dt);
          const stamp = isNaN(d) ? null : { y: d.getFullYear(), mo: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes() };
          marked.push({ uid, stamp, text: String(rec.get('modalitiesInStudy') || '') + ' - ' + String(rec.get('studyDescription') || ''), how: 'record (not drawn)' });
        } catch (e) {}
      }
      lnkInfo = rs.length + ' rows, ' + cur.length + ' current, ' + marked.length + ' linked; OnePacs records ' + (P ? 'read (' + P.recs.length + ')' : 'NOT found, using the link icon');
      return { rs, cur, marked };
    }
    function linkedTick() {
      if (cfg.reportLinked === false) return;
      const { cur, marked } = linkedRows();
      if (!cur.length) return;   // v3.52.0: Study History not loaded yet
      const msg = { type: 'linked-exams', host: location.host, t: Date.now(), rows: [...cur.map((r) => ({ uid: r.uid || '', stamp: r.stamp, text: r.text.slice(0, 80), cur: true })), ...marked.map((r) => ({ uid: r.uid || '', stamp: r.stamp, text: String(r.text || '').slice(0, 80) }))] };
      const sig = JSON.stringify(msg.rows);
      if (sig === lnkLast && Date.now() % 30000 > 1600) return;   // resend now and then for viewers opened later
      lnkLast = sig;
      try { if (!lnkBc) lnkBc = new BroadcastChannel(CMP_CHANNEL_()); lnkBc.postMessage(msg); } catch (e) {}
      try { localStorage.setItem(LNK_STORE_(), JSON.stringify(msg)); } catch (e) {}
    }
    let lnkBc = null;
    let lastNote = 'waiting for a prior to be viewed';
    function run() {
      // v3.82.1: a prior viewed while this window still shows another case's Study History is
      // kept (20 min) instead of dropped. Before, opening the right report a moment later could
      // miss it: the first check after the page change still saw the previous case's rows.
      pending = pending.filter((p) => Date.now() - p.t0 < 1200e3);
      pending = pending.filter((p) => { const r = apply(p.msg); p.last = r; if (r !== 'this report is for another study') lastNote = r === 'done' ? lastNote : r; return r !== 'done' && r !== 'off'; });
      badge();
    }
    // Small status chip (bottom-left): shows the helper is running here and what it
    // last did. Click it to copy a check report to the clipboard (no console needed).
    let chip = null;
    function badge() {
      if (!document.body) return;
      if (!chip) {
        chip = document.createElement('div');
        chip.setAttribute('data-pan-revert-ui', '1');
        chip.title = 'OnePacs helper (comparison toggle). Click to copy a check report for Claude.';
        chip.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:2147483646;max-width:420px;padding:2px 8px;border-radius:9px;background:rgba(30,30,30,.85);color:#9fd;font:11px/16px system-ui,sans-serif;cursor:pointer;opacity:.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
        chip.addEventListener('click', () => {
          const t = diag();
          const ok = () => { chip.textContent = '\u21c4 check report copied: paste it to Claude'; };
          try { navigator.clipboard.writeText(t).then(ok, () => { prompt('Copy this:', t); }); } catch (e) { prompt('Copy this:', t); }
        });
      }
      if (!chip.isConnected) document.body.appendChild(chip);
      const txt = '\u21c4 Compare helper ' + (cfg.reportCompare === false ? 'OFF' : 'on') + ' \u00b7 ' + lastNote;
      if (chip.textContent !== txt && !/copied/.test(chip.textContent)) chip.textContent = txt;
    }
    function diag() {
      const rs = rows();
      return JSON.stringify({
        script: scriptVersion() || '?', page: location.pathname + location.hash.replace(/\d{4,}/g, '#'),
        frame: window.top === window ? 'top' : 'frame', on: cfg.reportCompare !== false, lastNote,
        rowsFound: rs.length,
        rows: rs.slice(0, 6).map((r) => { const tg = findToggle(r.row); return { stamp: r.stamp, text: r.text.slice(0, 60), toggle: tg ? tg.outerHTML.slice(0, 400) : null, on: tg ? isOn(tg) : null, html: r.row.outerHTML.replace(/\s+/g, ' ').slice(0, 900) }; }),
        recentFromViewer: (() => { try { return JSON.parse(localStorage.getItem(CMP_STORE_()) || '[]').slice(-3).map((m) => ({ current: m.current, prior: m.prior, ageMin: Math.round((Date.now() - m.t) / 60000) })); } catch (e) { return 'unreadable'; } })(),
        pending: pending.map((p) => ({ prior: p.msg.prior, last: p.last })),
        slowdown: slowMonitor.api ? slowMonitor.api.text().split('\n') : null,   // v3.81.0
        linked: (() => { try { const x = linkedRows(); return { info: lnkInfo, rows: [...x.cur, ...x.marked].map((r) => ({ stamp: r.stamp, text: r.text.slice(0, 50) })), currentRowHtml: x.cur[0] ? x.cur[0].row.outerHTML.replace(/\s+/g, ' ').slice(0, 900) : null, linkedRowHtml: x.marked[0] ? x.marked[0].row.outerHTML.replace(/\s+/g, ' ').slice(0, 900) : null, plainRowHtml: (() => { const p = x.rs.find((r) => !x.cur.includes(r) && !x.marked.includes(r)); return p ? p.row.outerHTML.replace(/\s+/g, ' ').slice(0, 900) : null; })() }; } catch (e) { return 'err ' + e.message; } })(),
      }, null, 1);
    }
    // v3.55.0: prior IMPRESSION for the viewer's box. Read only: finds the prior's row,
    // takes its studyPk from OnePacs's own grid record (or the row's HTML), GETs the
    // report page and sends back the IMPRESSION and signature line. Nothing is clicked,
    // nothing is stored; the reply goes on the BroadcastChannel only.
    function findPriorRow(msg) {
      const rs = rows();
      if (!rs.length) return { why: 'Study History is not showing' };
      if (msg.current && msg.current.stamp && !rs.some((r) => sameStamp(r.stamp, msg.current.stamp))) return { why: 'this report is for another study' };
      const want = normDesc(msg.prior.desc), mod = priorMod(msg.prior);
      const hits = rs.filter((r) => sameStamp(r.stamp, msg.prior.stamp) && !r.row.classList.contains('op-current-study'))
        .map((r) => ({ r, score: rowScore(want, mod, r.text) }))
        .sort((a, b) => b.score - a.score);
      if (!hits.length) return { why: 'that prior is not in Study History' };
      if (hits.length > 1 && hits[0].score === hits[1].score) return { why: 'more than one Study History row matches that prior' };
      return { row: hits[0].r.row };
    }
    function studyPkOf(row) {
      const Ext = RPAGE.Ext;
      try {
        if (Ext && Ext.ComponentQuery) {
          for (const g of Ext.ComponentQuery.query('tablepanel')) {
            let rec = null; try { rec = g.getView().getRecord(row); } catch (e) {}
            if (!rec || !rec.data) continue;
            const ks = Object.keys(rec.data);
            const k = ks.find((x) => /^studyPk$/i.test(x)) || ks.find((x) => x === 'pk') || ks.find((x) => /^study_?pk$/i.test(x));   // priorsgrid record: 'pk' (seen Dec 16; studyID is the DICOM Study ID, never used)
            if (k && rec.data[k] != null && /^\d+$/.test(String(rec.data[k]))) return { pk: String(rec.data[k]), from: 'record.' + k };
          }
        }
      } catch (e) {}
      const m = /studyPk\W{1,3}(\d+)/i.exec(row.outerHTML);
      if (m) return { pk: m[1], from: 'row html' };
      return null;
    }
    async function impressionFor(msg) {
      if (cfg.priorImpression === false || msg.host !== location.host) return null;
      // v3.57.0: OnePacs's own record by study UID first (no drawn row or date matching needed).
      let pk = null, rec = null;
      if (msg.prior.uid) {
        const P = priorsRecords();
        rec = P && P.recs ? P.recs.find((x) => { try { return String(x.get('studyInstanceUID') || '') === String(msg.prior.uid); } catch (e) { return false; } }) : null;
        if (rec) { const v = rec.get('pk'); if (v != null && /^\d+$/.test(String(v))) pk = { pk: String(v), from: 'record by UID' }; }
        else if (P && P.recs && P.recs.length) return null;   // records read, prior not among them: another patient's report window
      }
      if (!pk) {
        const f = findPriorRow(msg);
        if (!f.row) return f.why === 'this report is for another study' ? null : { ok: false, why: f.why };
        pk = studyPkOf(f.row);
      }
      if (!pk) return { ok: false, why: 'could not find the prior’s report link in Study History (send Claude the prior-report probe)' };
      const url = '/views/reports/ViewReport.action?studyPk=' + encodeURIComponent(pk.pk);
      let res; try { res = await fetch(url, { credentials: 'include', cache: 'no-store' }); } catch (e) { return { ok: false, why: 'the report page did not load (' + e.message + ')' }; }
      if (!res.ok) return { ok: false, why: 'the report page answered ' + res.status };
      const html = await res.text();
      let p = parseReport(html);
      if (!/^(IMPRESSION|CONCLUSION)$/.test(p.section || '')) {   // the report body may be in an iframe on that page
        const fr = new DOMParser().parseFromString(html, 'text/html').querySelector('iframe[src], frame[src]');
        let src = null; try { src = fr ? new URL(fr.getAttribute('src'), location.origin + url) : null; } catch (e) {}
        if (src && src.origin === location.origin) {
          try { const r2 = await fetch(src.href, { credentials: 'include', cache: 'no-store' }); if (r2.ok) { const p2 = parseReport(await r2.text()); if (p2.impression && (!p.impression || /^(IMPRESSION|CONCLUSION)$/.test(p2.section))) p = Object.assign({}, p, p2, { signer: p2.signer || p.signer, signedAt: p2.signedAt || p.signedAt, found: p2.found + ' (in the page\u2019s frame)' }); } } catch (e) {}
        }
      }
      say('impression: ' + p.found + ', pk from ' + pk.from);
      if (!p.impression && !p.signer) return { ok: false, why: 'the report page has no report text or signature line (not reported yet?)' };
      try { if (rec && rec.get('hasAddenda') === true) p.addendum = true; } catch (e) {}
      return Object.assign({ ok: true, url: location.origin + url }, p);
    }
    // v4.9.0: the current study's ORDER history, for the viewer's History box. Read only. Answers
    // only when this window's Study History holds the study. Looked for in: OnePacs's records for
    // that study (Study History and any other loaded list), then, when this report is for that
    // study, form fields and page text labelled History / Indication / Reason for exam.
    const CH_KEY_RE = /hist|reason|indicat|clinic|complaint|symptom|admitting|diagnos|order.?(note|comment)/i;
    const CH_SKIP_RE = /uid|date|time|url|^id$|Id$|_id$|pk$|Fk$|count|flag|include|status|study.?history|priors?|template|macro/i;
    const CH_LABEL_RE = /^\s*((clinical|patient|pertinent|order|exam|relevant)\s+)?(history|hx|indications?|reason(\s+for\s+(the\s+)?(exam|examination|study|visit|order|procedure))?|clinical\s+(info|information|notes?|indication)|order\s+(notes?|comments?)|admitting\s+diagnos[ie]s)\s*:?\s*/i;
    const chNorm = (t) => String(t == null ? '' : t).replace(/<[^>]{0,200}>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
    const chLabel = (k) => String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.]+/g, ' ').trim().toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
    function clinHistFor(uid) {
      const items = [], where = [];
      const add = (label, text, from) => {
        const t = chNorm(text); if (!t || t.length < 2 || t.length > 4000 || /^(none|n\/a|na|null|undefined|-+|\.+|unknown|false|true)$/i.test(t)) return;
        const k = t.toLowerCase().replace(/[^a-z0-9]+/g, ''); if (!k) return;
        for (const x of items) { const xk = x.text.toLowerCase().replace(/[^a-z0-9]+/g, ''); if (xk === k || xk.includes(k)) return; if (k.includes(xk)) { x.text = t.slice(0, 2000); x.label = label; return; } }
        items.push({ label, text: t.slice(0, 2000) });
        if (!where.includes(from)) where.push(from);
      };
      const scanRec = (rec, from) => {
        let d = null; try { d = typeof rec.getData === 'function' ? rec.getData() : rec.data; } catch (e) {}
        if (!d || typeof d !== 'object') return;
        for (const k of Object.keys(d).slice(0, 300)) { const v = d[k]; if (typeof v === 'string' && CH_KEY_RE.test(k) && !CH_SKIP_RE.test(k)) add(chLabel(k), v, from); }
      };
      const uidOf = (rec) => { try { return String(rec.get('studyInstanceUID') || rec.get('studyInstanceUid') || rec.get('studyUid') || rec.get('studyUID') || ''); } catch (e) { return ''; } };
      let holds = false;
      const P = priorsRecords();
      if (P && P.recs) for (const rec of P.recs) if (uidOf(rec) === uid) { holds = true; scanRec(rec, 'Study History record'); }
      try {   // other OnePacs lists loaded in this window (the case's own study record, the worklist)
        const X = RPAGE.Ext; const SM = X && X.data && X.data.StoreManager;
        if (SM && typeof SM.each === 'function') SM.each((st) => {
          try { if (!st || typeof st.getRange !== 'function' || (typeof st.getCount === 'function' && st.getCount() > 3000)) return; for (const rec of st.getRange()) if (uidOf(rec) === uid) { holds = true; scanRec(rec, 'OnePacs record (' + String(st.storeId || st.$className || 'store').slice(0, 40) + ')'); } } catch (e) {}
        });
      } catch (e) {}
      let forThis = false; try { forThis = reportIsFor(rows(), { uid }); } catch (e) {}
      if (forThis) {
        try {   // labelled fields of the open case (ExtJS forms)
          const X = RPAGE.Ext;
          for (const f of (X && X.ComponentQuery ? X.ComponentQuery.query('field') : []).slice(0, 600)) {
            const lb = String(f.fieldLabel || f.boxLabel || f.emptyText || f.name || ''); if (!lb || !CH_LABEL_RE.test(lb.replace(/<[^>]*>/g, '') + ':') && !(f.name && CH_KEY_RE.test(f.name) && !CH_SKIP_RE.test(f.name))) continue;
            let v = null; try { v = f.getValue(); } catch (e) {}
            if (typeof v === 'string') add(chLabel(lb.replace(/<[^>]*>/g, '').replace(/:\s*$/, '')), v, 'case form field');
          }
        } catch (e) {}
        try {   // page text: "History: …" or a "History" label beside its value (never inside the report editor or Study History)
          const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          let n = 0;
          for (let t = tw.nextNode(); t && n < 20000; t = tw.nextNode(), n++) {
            const v = t.nodeValue; if (!v || v.length > 3000) continue;
            const m = v.match(CH_LABEL_RE); if (!m || !m[0].trim()) continue;
            const el = t.parentElement; if (!el || el.closest('[contenteditable="true"], textarea, iframe, .x-grid-row, [data-pan-revert-ui], script, style')) continue;
            let val = v.slice(m[0].length).trim();
            if (!/:\s*$/.test(m[0]) && val) continue;    // "History of …" in a sentence, not a label
            if (!val) { let nx = el.nextElementSibling; if (!nx && el.parentElement && el.parentElement.children.length <= 3) nx = el.parentElement.nextElementSibling; val = nx ? (nx.innerText || nx.textContent || '') : ''; }
            if (val && val.length < 2000) add(chLabel(m[0].replace(/:\s*$/, '').trim()), val, 'case page text');
          }
        } catch (e) {}
      } else where.push('form/page skipped (this report is not for that study)');
      return { holds: holds || forThis, forThis, items, where };
    }
    const msgKey = (m) => { try { return JSON.stringify([(m.prior || {}).stamp, normDesc((m.prior || {}).desc), (m.current || {}).stamp, (m.prior || {}).uid || '', (m.current || {}).uid || '']); } catch (e) { return String(m.t); } };   // v3.82.2: same prior + same current = one entry
    const queue = (msg) => { const k = msgKey(msg); if (pending.some((p) => p.k === k)) return false; pending.push({ msg, k, t0: Date.now() }); if (pending.length > 60) pending.splice(0, pending.length - 60); return true; };
    const take = (msg) => { if (msg && msg.type === 'prior-viewed') { reportCfgRefresh(); if (queue(msg)) run(); } };   // v3.86.0: with the settings as they are now
    try {
      const bc = new BroadcastChannel(CMP_CHANNEL_());
      bc.onmessage = (e) => {
        reportCfgRefresh();
        if (e.data && e.data.type === 'diag-request') { bc.postMessage({ type: 'diag-reply', id: e.data.id, text: diag() }); return; }
        if (e.data && e.data.type === 'linked-request') { lnkLast = ''; try { linkedTick(); } catch (er) {} return; }   // v3.52.0: a viewer (re)connected: send the links now
        if (e.data && e.data.type === 'impression-ping') {   // v3.61.3: which of these priors does this report's Study History hold?
          const q = e.data; if (cfg.priorImpression === false || q.host !== location.host) return;
          const P = priorsRecords(); if (!P || !P.recs) return;
          const have = [];
          for (const rec of P.recs) { try { const u = String(rec.get('studyInstanceUID') || ''); if (u && (q.uids || []).includes(u)) { const done = rec.get('reportCompletedTime'); have.push({ uid: u, reported: done == null ? (/^(read|final|reported|complete)/i.test(String(rec.get('studyStatus') || '')) ? true : null) : true }); } } catch (er) {} }
          bc.postMessage({ type: 'impression-pong', id: q.id, have }); return;
        }
        if (e.data && e.data.type === 'history-request') {   // v3.96.0: the viewer asks for this report's whole Study History (UIDs + date/modality only)
          const q = e.data; if (cfg.allPriors === false || q.host !== location.host || !q.uid) return;
          const P = priorsRecords(); if (!P || !P.recs || !P.recs.length) return;
          const rows = [];
          const tc = histTimeCol(P);
          for (const rec of P.recs) { try { const u = String(rec.get('studyInstanceUID') || ''); if (!u) continue; const w = rec.get('studyDateTime'); const t = w instanceof Date ? w.getTime() : typeof w === 'number' ? w : Date.parse(w); rows.push({ uid: u, mod: String(rec.get('modalitiesInStudy') || ''), desc: String(rec.get('studyDescription') || '').slice(0, 90), t: isNaN(t) ? null : t, shown: histShownTime(P, tc, rec, w) }); } catch (er) {} }
          if (!rows.some((r) => r.uid === q.uid)) return;   // only the report whose Study History holds the viewer's own study answers
          bc.postMessage({ type: 'history-reply', id: q.id, uid: q.uid, host: location.host, rows }); return;
        }
        if (e.data && (e.data.type === 'compare-add' || e.data.type === 'compare-state')) {   // v4.8.0: the impression box's "Add as comparison" button
          const q = e.data, add = q.type === 'compare-add';
          if (!q.prior || !q.current || q.host !== location.host) return;
          const reply = (state, why, added) => bc.postMessage({ type: 'compare-reply', id: q.id, state, why: why || '', added: !!added });
          let r; try { r = apply(q, { force: true, dry: !add }); } catch (er) { r = 'error ' + er.message; }
          if (r === 'off' || r === 'this report is for another study' || r === 'no study history rows yet' || r === 'study history not loaded yet') return;   // another window, or none here: stay quiet
          if (r !== 'done') return reply('no', r);
          if (apply.was === 'on') return reply('on');
          if (apply.was === 'off') return reply('off');
          setTimeout(() => { let s2 = ''; try { rowsMemo.t = 0; apply(q, { force: true, dry: true }); s2 = apply.was; } catch (er) {} reply(s2 === 'on' ? 'on' : 'no', s2 === 'on' ? '' : 'OnePacs did not take the click (the toggle still reads off). Use the toggle in Study History.', true); badge(); }, 800);
          return;
        }
        if (e.data && /^link-(find|go|answer)$/.test(e.data.type)) { linkMsg(e.data, (m) => bc.postMessage(m)); return; }   // v4.19.0: link a study from the series window
        if (e.data && e.data.type === 'clinhist-request') {   // v4.9.0: the viewer's History box asks for the order's history
          const q = e.data; if (cfg.clinicalHistory === false || q.host !== location.host || !q.uid) return;
          let r = null; try { r = clinHistFor(String(q.uid)); } catch (er) { return; }
          if (!r.holds) return;
          bc.postMessage({ type: 'clinhist-reply', id: q.id, uid: q.uid, host: location.host, forThis: r.forThis, items: r.items, where: r.where }); return;
        }
        if (e.data && e.data.type === 'impression-request') { const q = e.data; impressionFor(q).then((r) => { if (r) bc.postMessage(Object.assign({ type: 'impression-reply', id: q.id }, r)); }, (er) => bc.postMessage({ type: 'impression-reply', id: q.id, ok: false, why: 'error ' + er.message })); return; }   // v3.55.0
        take(e.data);
      };
    } catch (e) {}
    window.addEventListener('storage', (e) => { if (e.key !== CMP_STORE_() || !e.newValue) return; try { const l = JSON.parse(e.newValue); take(l[l.length - 1]); } catch (er) {} });
    // A report opened after the prior was viewed: use the recent list.
    const loadRecent = () => { try { JSON.parse(localStorage.getItem(CMP_STORE_()) || '[]').filter((m) => Date.now() - m.t < 2 * 3600e3).forEach((m) => queue(m)); } catch (e) {} };
    loadRecent();
    window.addEventListener('hashchange', () => { rowsMemo.t = 0; loadRecent(); });   // v3.82.1: re-read the rows after a page change
    setInterval(() => { if (!document.hidden) { const t0 = performance.now(); run(); try { linkedTick(); } catch (e) {} if (slowMonitor.api) slowMonitor.api.add(performance.now() - t0); } }, 1500);
    try { RPAGE.__panRevertCompareDiag = diag; } catch (e) {}
    badge();
    console.log('[Pan-revert] reporting window: comparison toggle helper ' + (cfg.reportCompare === false ? 'OFF' : 'ON') + ' (nothing else runs here)');
  }

  // ---------------------------------------------------------------------------
  // Orange study-date pill in each viewer pane (v3.15), same look as the pop-out.
  //   OnePacs writes the overlay as page text: the line that is just a date
  //   ("Jul 8, 2026 16:02:10 CDT") gets the pill style. If a pane has no such text
  //   (overlay drawn on the canvas), the script adds its own small pill with the
  //   study date at the top right. ⚙ "Orange study date on the panes" turns it off.
  // ---------------------------------------------------------------------------
  const PANE_DATE_RE = /^(?:[A-Z][a-z]{2,8}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?(?:\s+[A-Z]{2,5})?)?$/;
  const hexRgba = (hex, a) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return hex; const n = parseInt(m[1], 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; };
  const pillFill = () => hexRgba(cfg.colorPillFill || '#ff9500', 0.48);
  const dateIsText = () => (cfg.dateStyle || 'text') !== 'pill';   // v3.51.0
  // v3.51.1: dates use exactly the red age's size and weight (the radiologist liked that size).
  // Measured from the age on screen; 1.15em until an age has been found.
  // v3.53: fixed sizes, never measured (the age can be missing or wrong). The age has its own size (cfg.ageFontPx).
  const cuePx = () => Math.max(10, Math.min(24, Math.round(+cfg.cueFontPx || 16))) + 'px';
  const agePx = () => Math.max(10, Math.min(28, Math.round(+cfg.ageFontPx || 18))) + 'px';
  const dateTextCss = () => 'background:none!important;box-shadow:none!important;color:' + (cfg.colorDateText || '#ff9f0a') + '!important;font-weight:800!important;font-size:' + cuePx() + '!important;padding:0!important;border-radius:0!important;';
  const pillCss = () => dateIsText() ? dateTextCss() : 'background:' + pillFill() + '!important;box-shadow:inset 0 0 0 2.5px ' + (cfg.colorPillLine || '#ff9f0a') + '!important;color:' + (cfg.colorPillText || '#fff') + '!important;' + PILL_REST;
  const PILL_REST = 'font-weight:700!important;border-radius:5px!important;padding:0 6px!important;display:inline-block!important;text-shadow:none!important;';
  const ownPills = new Map();
  const pillBg = () => pillFill();   // v3.20: one fill for every kind of pill
  function paneKind(pane, dateText) {
    if (!paneIsPrior(pane, dateText)) return 'cur';
    const a = Date.parse(String(dateText || '').replace(/\s+\d{1,2}:\d{2}.*$/, '')), b = Date.parse(priorMemo.curDate);
    return isRecentPrior(a, b) ? 'recent' : 'prior';
  }
  // Is this pane showing a prior? Uses the pop-out's current-study test; if that can't
  // tell, compares the pane's date with the current study's date. Unknown = not prior.
  // v3.21.0: decide current vs prior for each pane, in this order:
  //   1. the series list (when the current study's series are listed),
  //   2. OHIF's own study ids (pane's study UID vs the current study's UID) — works
  //      even with the side list closed or the pop-out shut,
  //   3. comparing the pane's date with the current study's date.
  let priorMemo = { t: 0, f: null, curDate: '', curUid: '' };
  const paneKindWhy = new WeakMap();   // v3.81.0: weak, so old panes can be freed
  const MONTHS3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function refreshPriorMemo() {
    if (Date.now() - priorMemo.t <= 2000) return;
    let curDate = '', curDesc = '';
    try { const st = swStudies(); const c = st && st.find((x) => x.current); if (c) { curDate = c.dateText; curDesc = c.desc; } } catch (e) {}
    let curUid = '';
    try {
      const all = ohifStudies();
      let pick = null;
      if (curDate) {
        const want = Date.parse(curDate);
        const words = (t) => new Set(String(t || '').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 1));
        const cw = words(curDesc); let best = -1;
        for (const st of all) {
          const x = stampOfDicom(st.studyDate, st.studyTime); if (!x) continue;
          if (Date.parse(MONTHS3[x.mo - 1] + ' ' + x.d + ', ' + x.y) !== want) continue;
          const n = [...words(st.studyDescription)].filter((w) => cw.has(w)).length;
          if (n > best) { best = n; pick = st; }
        }
      }
      if (!pick && all.length) pick = all[0];   // OHIF loads the study being read first
      if (pick) {
        curUid = String(pick.studyInstanceUid || '');
        if (!curDate) { const x = stampOfDicom(pick.studyDate, pick.studyTime); if (x) curDate = MONTHS3[x.mo - 1] + ' ' + x.d + ', ' + x.y; }
      }
    } catch (e) {}
    priorMemo = { t: Date.now(), f: swCurrentTest(), curDate, curUid };
  }
  function paneIsPrior(pane, dateText) {
    try {
      refreshPriorMemo();
      const panes = swPanes(); const i = panes.indexOf(pane);
      if (swCurMemo.ids && i >= 0) { const r = !priorMemo.f(pane, i); paneKindWhy.set(pane, 'series list'); return r; }
      const uid = i >= 0 ? paneIds(pane, i).study : '';
      if (uid && priorMemo.curUid) { paneKindWhy.set(pane, 'OHIF study id'); return uid !== priorMemo.curUid && !(swCurMemo.uids && swCurMemo.uids.has(uid)); }
      const a = Date.parse(String(dateText || '').replace(/\s+\d{1,2}:\d{2}.*$/, '')), b = Date.parse(priorMemo.curDate);
      paneKindWhy.set(pane, isNaN(b) ? 'unknown (no current study found)' : 'date compare');
      return !isNaN(a) && !isNaN(b) && a !== b;
    } catch (e) { paneKindWhy.set(pane, 'error ' + e.message); return false; }
  }
  // v3.20: the viewer's own pane border lines follow the pop-out map: blue = the
  // current study, purple = a prior. Drawn as an outline over OnePacs's border (no
  // layout change). The selected pane gets a thicker line. ⚙ "Pane borders: …".
  // v3.21.0: NEVER draw over image pixels. Only OnePacs's own pane border line
  // (the 1 px line around each pane, outside the image canvas) is recolored (black since v4.22.0).
  const paneBorderEls = new Map();   // element -> original inline border-color
  function paneBorderHost(pane, panes) {
    // The nearest wrapper of this pane (and of no other pane) that has a visible border.
    for (let el = pane.parentElement, k = 0; el && k < 5 && el !== document.body; el = el.parentElement, k++) {
      if (panes.some((p) => p !== pane && el.contains(p))) break;
      const c = getComputedStyle(el);
      if (parseFloat(c.borderTopWidth) > 0 || parseFloat(c.borderLeftWidth) > 0) return el;
    }
    return null;
  }
  // v3.21: a 4 px colored frame around each pane's IMAGE AREA (not over it). The
  // frame is a CSS border on the image element itself (box-sizing: border-box), so the
  // image area shrinks by 4 px per side and cornerstone redraws the whole image inside
  // it; nothing is ever drawn on top of image pixels. Blue = current, purple = prior;
  // the selected pane gets a lighter shade. ⚙ "Pane borders" turns it off.
  const paneFrames = new Map();   // pane -> { b, bs, br, ov, bg, bb }
  // v3.26: rounded corners. Only the frame's OUTER edge is rounded: the image element
  // gets overflow:visible, so its square canvas is never clipped and paints over the
  // frame's inner curve (the image corners stay square and whole). OnePacs's 1 px line
  // around it gets radius + 1 so the two curves match.
  const frameRadius = () => Math.max(0, Math.min(12, Math.round(+(cfg.paneFrameRadius ?? 6))));
  const hostRadius = new Map();   // host -> its own border-radius
  const framePx = () => Math.max(1, Math.min(8, Math.round(+cfg.paneFramePx || 3)));   // v3.23: setting (was FRAME_PX = 3)
  function csResize(pane) { try { cs().resize(pane); } catch (e) {} }
  // v4.15.0 (the radiologist, Dec 21: the outlines "fading to black over a dozen pixels or so"; replaces
  // the v4.7.0 background tint, which a CT filling the pane hides). The border is made wider and
  // transparent, and the pane's own background paints it: the solid line, then the fade. All of it
  // is in the border area, so the image shrinks beside it and no image pixel is covered.
  const frameFade = () => { const v = Math.round(+(cfg.paneFrameFade ?? 12)); return isNaN(v) ? 12 : Math.max(0, Math.min(20, v)); };
  function frameBackground(col, line, fade) {
    const n = line + fade;
    // [px from the outer edge, strength]: the line, a clear step down, then a soft tail
    const st = [[0, 1], [line, 1], [line, 0.55], [line + fade * 0.35, 0.27], [line + fade * 0.7, 0.08], [n, 0]];
    const m = /^#?([0-9a-f]{6})$/i.exec(col || ''), v = parseInt(m ? m[1] : 'bf5af2', 16);
    const mix = (a) => 'rgb(' + [v >> 16, (v >> 8) & 255, v & 255].map((c) => Math.round(c * a)).join(',') + ')';   // toward black
    const edge = st.map(([d, a]) => mix(a) + ' ' + Math.round(d * 100) / 100 + 'px').join(', ');
    const L = (dir, pos, size) => 'linear-gradient(' + dir + ', ' + edge + ') ' + pos + ' / ' + size + ' no-repeat border-box border-box';
    return [L('to right', 'left top', n + 'px 100%'), L('to left', 'right top', n + 'px 100%'), L('to bottom', 'left top', '100% ' + n + 'px'), L('to top', 'left bottom', '100% ' + n + 'px'), 'linear-gradient(#000, #000) border-box border-box'].join(', ');
  }
  // v4.21.1: cornerstone turns the mouse position into an image point by measuring from the pane's
  // getBoundingClientRect(), i.e. from OUTSIDE the frame, while the image starts inside it. Every
  // measurement was drawn, and every right click looked up, one frame width too far right and down
  // (3 px with the plain line, 15 px since the fade). A framed pane therefore reports the rectangle
  // of its image area, which is what it reports without a frame.
  function imageAreaRect() {
    const r = outerRect(this), s = getComputedStyle(this), px = (v) => parseFloat(v) || 0;
    const kx = this.offsetWidth ? r.width / this.offsetWidth : 1, ky = this.offsetHeight ? r.height / this.offsetHeight : 1;   // a scaled page
    const l = px(s.borderLeftWidth) * kx, t = px(s.borderTopWidth) * ky;
    return new DOMRect(r.left + l, r.top + t, Math.max(0, r.width - l - px(s.borderRightWidth) * kx), Math.max(0, r.height - t - px(s.borderBottomWidth) * ky));
  }
  const frameAim = (pane, on) => {
    if (on) { if (pane.getBoundingClientRect !== imageAreaRect) pane.getBoundingClientRect = imageAreaRect; }
    else if (pane.getBoundingClientRect === imageAreaRect) delete pane.getBoundingClientRect;
  };
  function paneBorderTick() {
    const restore = (h) => { h.style.borderColor = paneBorderEls.get(h) || ''; if (hostRadius.has(h)) { h.style.borderRadius = hostRadius.get(h); hostRadius.delete(h); } delete h.dataset.prvBorder; paneBorderEls.delete(h); };
    const unframe = (p) => { const f = paneFrames.get(p); if (!f) return; p.style.border = f.b; p.style.boxSizing = f.bs; p.style.borderRadius = f.br; p.style.overflow = f.ov; p.style.background = f.bg; p.style.backgroundBlendMode = f.bb; delete p.dataset.prvFrame; paneFrames.delete(p); frameAim(p, false); csResize(p); };
    if (cfg.paneBorders === false || !cfg.enabled) { for (const [h] of [...paneBorderEls]) restore(h); for (const [p] of [...paneFrames]) unframe(p); return; }
    const panes = bigPanes();
    const act = panes.length > 1 ? swActiveIndex(panes) : -1;
    const seen = new Set();
    panes.forEach((pane, i) => {
      const prior = paneIsPrior(pane, paneStudyDate(pane));
      const col = prior ? (i === act ? cfg.paneColorPriorSel || '#e2b3ff' : cfg.paneColorPrior || '#bf5af2') : (i === act ? cfg.paneColorCurSel || '#7cc0ff' : cfg.paneColorCur || '#0a84ff');
      // OnePacs's own 1 px line round the pane is black, so two neighboring frames never touch
      // (v4.22.0, the radiologist, Dec 22: "one pixel of black between these"; it had the frame's color).
      const h = paneBorderHost(pane, panes);
      if (h) {
        seen.add(h);
        if (!paneBorderEls.has(h)) paneBorderEls.set(h, h.style.borderColor);
        if (h.dataset.prvBorder !== '1') { h.dataset.prvBorder = '1'; h.style.setProperty('border-color', '#000', 'important'); }
        const hr = frameRadius() ? (frameRadius() + 1) + 'px' : '';
        if (!hostRadius.has(h)) hostRadius.set(h, h.style.borderRadius);
        if (h.style.borderRadius !== (hr || hostRadius.get(h))) h.style.borderRadius = hr || hostRadius.get(h);
      }
      // The 4 px frame.
      if (!paneFrames.has(pane)) paneFrames.set(pane, { b: pane.style.border, bs: pane.style.boxSizing, br: pane.style.borderRadius, ov: pane.style.overflow, bg: pane.style.background, bb: pane.style.backgroundBlendMode });
      frameAim(pane, true);
      const fade = frameFade(), line = framePx(), fpx = line + fade;
      const want = fpx + 'px solid ' + (fade ? 'transparent' : col);
      const key = want + '|' + col + '|' + line;
      const rad = frameRadius();
      const f0 = paneFrames.get(pane);
      const wantR = rad ? rad + 'px' : f0.br, wantOv = rad ? 'visible' : f0.ov;
      if (pane.style.borderRadius !== wantR) pane.style.borderRadius = wantR;
      if (pane.style.overflow !== wantOv) pane.style.overflow = wantOv;   // never let the rounding clip the image
      const fresh = !pane.dataset.prvFrame || pane.style.borderTopWidth !== fpx + 'px';   // new, or OnePacs reset its style
      if (fresh || pane.dataset.prvFrame !== key) {
        pane.dataset.prvFrame = key;
        pane.style.boxSizing = 'border-box';
        pane.style.border = want;
        pane.style.background = fade ? frameBackground(col, line, fade) : f0.bg;
        pane.style.backgroundBlendMode = fade ? 'lighten' : f0.bb;   // where two sides meet, the brighter one shows: an even line round the corner
        if (fresh) csResize(pane);   // only when the size changed, never for a color change
      }
    });
    for (const [h] of [...paneBorderEls]) if (!seen.has(h) || !h.isConnected) restore(h);
    for (const [p] of [...paneFrames]) if (!panes.includes(p) || !p.isConnected) { if (p.isConnected) unframe(p); else paneFrames.delete(p); }
  }
  // ---------------------------------------------------------------------------
  // v4.25.0 Smooth series changes (owner's screen capture, Dec 22). OnePacs builds a NEW pane element for
  // every series change. Its frame, age, date and hidden history line only came back on the next timed
  // check (0.7 to 1.5 s apart, each on its own clock), and the late frame made the image shrink in
  // front of the reader. Now one watcher on the pane grid does that work as OnePacs redraws the pane,
  // before the browser paints it. No timer and no image loads: while nothing is missing (scrolling
  // slices rewrites the overlay text too) a change costs a look at a handful of marks.
  // The timed checks stay as the safety net.
  // ---------------------------------------------------------------------------
  const SETTLE = { obs: null, root: null, until: 0, again: 0 };
  const SETTLE_SEL = '.imageViewerViewportOverlay, .imageViewerViewport, canvas';
  const SETTLE_MS = 5000;   // how long a rebuilt pane is followed when its text is slow to arrive
  function settleWatch() {   // called by the 1 s frame check: (re)attaches when the grid is another element
    const on = cfg.enabled && cfg.smoothSwitch !== false;
    let root = null;
    if (on) {
      const ps = bigPanes();
      if (!ps.length) return;   // mid-change: keep the watcher
      root = ps[0].parentElement;
      while (root && root !== document.body && !ps.every((p) => root.contains(p))) root = root.parentElement;
      for (let k = 0; k < 3 && root && root !== document.body; k++) root = root.parentElement;   // a new layout may replace the grid itself
    }
    if (root === SETTLE.root && (!root || root.isConnected)) return;
    if (SETTLE.obs) SETTLE.obs.disconnect();
    SETTLE.obs = null; SETTLE.root = root; SETTLE.until = 0;
    if (!root) return;
    SETTLE.obs = new MutationObserver(settleSeen);
    SETTLE.obs.observe(root, { childList: true, subtree: true });
  }
  // Something the script had put on a pane is gone.
  function settleLost() {
    for (const p of paneFrames.keys()) if (!p.isConnected || !p.style.borderTopWidth) return true;
    for (const m of dateMarks) if (!m.span.isConnected || !m.orig.isConnected || m.orig.nodeValue !== m.origVal) return true;
    for (const m of ageMarks) if (m.el ? !m.el.isConnected : !m.span.isConnected || !m.orig.isConnected || m.orig.nodeValue !== m.origVal) return true;
    return false;
  }
  // Every pane has its frame, and its text has been drawn and marked.
  function settleDone() {
    const ovs = ageOverlays();
    if (cfg.paneBorders !== false && [...paneFrames.keys()].filter((p) => p.isConnected).length < ovs.length) return false;
    if (cfg.paneDatePill === false && cfg.ageHighlight === false) return true;
    return ovs.every((ov) => ov.querySelector('.prv-date, .prv-age'));
  }
  function settleSeen(recs) {
    if (!cfg.enabled || cfg.smoothSwitch === false || document.hidden) return;
    const t0 = performance.now();
    const rebuilt = recs.some((r) => [...r.addedNodes].some((n) => n.nodeType === 1 && !n.closest('[data-pan-revert-ui]') && (n.matches(SETTLE_SEL) || n.querySelector(SETTLE_SEL))));
    if (rebuilt || settleLost()) {
      SETTLE.until = t0 + SETTLE_MS;
      // One more look once OnePacs has finished: colors by study, and the pane's buttons.
      clearTimeout(SETTLE.again);
      SETTLE.again = setTimeout(settleAgain, 250);
    }
    if (t0 > SETTLE.until) return;
    for (const f of [paneBorderTick, paneDateTick, ageTick, histHideBlue]) { try { f(); } catch (e) {} }
    if (settleDone()) SETTLE.until = 0;
    if (SETTLE.obs) SETTLE.obs.takeRecords();   // the script's own changes
    perfAdd('series change', performance.now() - t0);
  }
  function settleAgain() {
    if (!cfg.enabled || document.hidden) return;
    const t0 = performance.now();
    for (const f of [paneBorderTick, paneDateTick, histTick, navTick]) { try { f(); } catch (e) {} }
    if (SETTLE.obs) SETTLE.obs.takeRecords();
    perfAdd('series change, second look', performance.now() - t0);
  }
  function yearHtml(text, older) {
    const e = String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    return older ? e.replace(/\b(\d{4})\b/, '<span class="yr" style="color:' + (cfg.colorYear || '#8fd0ff') + '">$1</span>') : e;
  }
  // v4.3.0: the viewer's OWN date/time line ("Oct 15, 2025 10:28:44 CST") carries the
  // color code, the way the age does: the date bold orange (pill if chosen), the year
  // of an earlier-year prior blue, the time muted orange. Only that text is wrapped in
  // a span; if the viewer rewrites the line the wrap is undone and redone. The script's
  // own top-right date is no longer added when such a line exists.
  const DATE_LINE_RE = /^(\s*)((?:[A-Z][a-z]{2,8}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2}))(\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?(?:\s+[A-Z]{2,5})?)?\s*$/;
  const dateMarks = new Set();
  function paneOverlay(pane) {
    for (let host = pane.parentElement, k = 0; host && k < 4; host = host.parentElement, k++) {
      const ov = host.querySelector('.imageViewerViewportOverlay');
      if (ov && !ov.contains(pane)) return ov;
      if (host.classList && host.classList.contains('removable')) break;
    }
    return pane.querySelector('.imageViewerViewportOverlay') || null;
  }
  function dateUnmark(m) {
    const untouched = m.orig.isConnected && m.orig.nodeValue === m.origVal;
    try { m.span.remove(); } catch (e) {}
    try { if (m.after) m.after.remove(); } catch (e) {}
    if (untouched) m.orig.nodeValue = m.full;   // put the line back as the viewer wrote it
    if (m.tspan) { try { m.tspan.remove(); } catch (e) {} }
    for (const x of m.extra || []) if (x.n.isConnected && x.n.nodeValue === '') x.n.nodeValue = x.v;
  }
  function dateMarksCheck() {
    for (const m of [...dateMarks]) {
      const ok = m.span.isConnected && m.orig.isConnected && m.orig.nodeValue === m.origVal && m.span.textContent === m.val && (!m.after || (m.after.isConnected && m.after.nodeValue === m.afterVal)) &&
        (!m.tspan || (m.tspan.isConnected && (m.extra || []).every((x) => x.n.isConnected && x.n.nodeValue === '')));
      if (!ok) { dateUnmark(m); dateMarks.delete(m); }
    }
  }
  function dateMarkDraw(m, pane) {
    const kind = paneKind(pane, m.val);
    const key = kind + '|' + pillCss() + '|' + (cfg.colorYear || '#8fd0ff') + '|' + (cfg.swTimeColor || '#c47f36');
    if (m.span.dataset.k === key) return;
    m.span.dataset.k = key; m.span.dataset.prvKind = kind;
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    // v4.12.0: the time matches the pop-out list's time (muted orange cfg.swTimeColor, semi-bold, the
    // overlay's own smaller size), so it reads as a time and not as a second, blue year.
    // v4.13.0: the time sits on its OWN line under the date (the radiologist: the orange date stands alone).
    const tStyle = 'display:block;color:' + (cfg.swTimeColor || '#c47f36') + '!important;font-weight:600!important;font-variant-numeric:tabular-nums';
    m.span.innerHTML = '<span class="prv-d" style="' + pillCss() + '">' + yearHtml(m.date, kind === 'prior') + '</span>' +
      (m.time ? '<span class="prv-t" style="' + tStyle + '">' + esc(m.time.trim()) + '</span>' : '');
    if (m.tspan) m.tspan.innerHTML = '<span class="prv-t" style="' + tStyle + '">' + esc(m.tspan.dataset.val.trim()) + '</span>';
  }
  function dateMarkPane(pane) {
    const ov = paneOverlay(pane);
    const root = ov || pane.closest('.viewportContainer') || null;
    if (!root) return false;
    for (const m of dateMarks) if (root.contains(m.span)) { dateMarkDraw(m, pane); return true; }
    const blocks = [...root.querySelectorAll('.topright, [class*="topRight"]')];
    if (!blocks.length) blocks.push(root);
    for (const b of blocks) {
      const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      for (let t = tw.nextNode(); t; t = tw.nextNode()) {
        const par = t.parentElement;
        if (!par || par.closest('[data-pan-revert-ui]') || par.closest('.prv-age')) continue;
        const v = t.nodeValue; if (v.length > 60) continue;
        const x = DATE_LINE_RE.exec(v); if (!x) continue;
        if (/DOB|birth/i.test((par.textContent || '').slice(0, 80))) continue;   // never a birth date
        const val = x[2] + (x[3] || '');
        const mid = t.splitText(x[1].length);
        const after = val.length < mid.nodeValue.length ? mid.splitText(val.length) : null;
        const span = document.createElement('span'); span.className = 'prv-date';
        mid.replaceWith(span); span.textContent = val;
        const m = { orig: t, origVal: t.nodeValue, span, val, date: x[2], time: x[3] || '', after, afterVal: after ? after.nodeValue : null, full: v };
        if (!m.time) dateTimeNodes(m, span, tw, par);
        dateMarks.add(m); dateMarkDraw(m, pane);
        return true;
      }
    }
    return false;
  }
  // v4.12.0: the real viewer writes the date and the time as SEPARATE text nodes ("Sep 15, 2026", " ",
  // "20:24:32", " ", "CST"), so the time kept the overlay's own blue. Collect the text nodes right after
  // the date (same line) while they still read as a time; empty them (left in place for the viewer) and
  // show their text in one muted-orange span after the last one.
  const TIME_PART_RE = /^\s*(\d{1,2}(:\d{0,2}(:\d{0,2}(\.\d*)?)?)?)?(\s*[AP]M?)?(\s+[A-Z]{0,5})?\s*$/;
  const TIME_FULL_RE = /^\s*\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?(\s*[AP]M)?(\s+[A-Z]{2,5})?\s*$/;
  function dateTimeNodes(m, span, tw, par) {
    const line = par && /^(SPAN|B|I|EM|STRONG|FONT)$/.test(par.tagName) && par.parentElement ? par.parentElement : par;
    if (!line) return;
    tw.currentNode = m.after || span.lastChild || span;
    const nodes = []; let txt = '', best = 0;
    for (let n = tw.nextNode(), k = 0; n && k < 8; n = tw.nextNode(), k++) {
      if (!line.contains(n) || span.contains(n) || n === m.after) break;
      if (n.parentElement && n.parentElement.closest('[data-pan-revert-ui]')) break;
      const nt = txt + n.nodeValue;
      if (!TIME_PART_RE.test(nt)) break;
      nodes.push(n); txt = nt;
      if (TIME_FULL_RE.test(txt)) best = nodes.length;
    }
    if (!best) return;
    const use = nodes.slice(0, best);
    const val = use.map((n) => n.nodeValue).join('');
    if (!val.trim()) return;
    m.extra = use.map((n) => ({ n, v: n.nodeValue }));
    for (const x of m.extra) x.n.nodeValue = '';
    const ts = document.createElement('span'); ts.className = 'prv-date-t'; ts.dataset.val = val;
    const last = use[use.length - 1]; last.parentNode.insertBefore(ts, last.nextSibling);
    m.tspan = ts;
  }
  function dateDiag() {
    const shape = (t) => t.replace(/[A-Za-z]+/g, (w) => /^(Acq|Loc|AM|PM|[A-Z]{3})$/.test(w) ? w : 'a' + w.length).replace(/\d/g, '#');
    const L = ['date line: ' + (cfg.paneDatePill === false ? 'OFF' : 'on') + ', marked ' + dateMarks.size + ', own dates ' + ownPills.size + ', fallback ' + (cfg.paneDateFallback === false ? 'OFF' : 'on')];
    const pane = bigPanes()[0], ov = pane && paneOverlay(pane);
    L.push('  overlay for pane 1: ' + (ov ? 'found' : 'NOT found'));
    if (ov) for (const b of ov.querySelectorAll('.topright, [class*="topRight"]')) {
      const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); let n = 0;
      for (let t = tw.nextNode(); t && n < 10; t = tw.nextNode()) { if (!t.nodeValue.trim()) continue; n++; const pe = t.parentElement; L.push('  topright ' + pe.tagName.toLowerCase() + (typeof pe.className === 'string' && pe.className.trim() ? '.' + pe.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + ' "' + shape(t.nodeValue).slice(0, 60) + '"' + (DATE_LINE_RE.test(t.nodeValue) ? ' <- date' : '')); }
    }
    return L.join('\n');
  }
  function paneDateTick() {
    if (cfg.paneDatePill === false || !cfg.enabled) {
      for (const [, t] of ownPills) t.remove(); ownPills.clear();
      unshiftOverlays();
      for (const m of [...dateMarks]) { dateUnmark(m); dateMarks.delete(m); }
      for (const el of document.querySelectorAll('[data-prv-pill]')) { el.style.cssText = el.dataset.prvOrig || ''; delete el.dataset.prvPill; delete el.dataset.prvOrig; }
      return;
    }
    const panes = bigPanes();
    dateMarksCheck();
    for (const pane of panes) {
      const styled = dateMarkPane(pane);
      let own = ownPills.get(pane);
      if (styled) { if (own) { own.remove(); ownPills.delete(pane); unshiftOverlays(pane); } continue; }
      // No date text in this pane's overlay: show our own.
      const d = cfg.paneDateFallback === false ? '' : paneStudyDate(pane);
      if (!d) { if (own) { own.remove(); ownPills.delete(pane); unshiftOverlays(pane); } continue; }
      if (!own) {
        own = document.createElement('div');
        own.title = 'Study date';
        own.setAttribute('data-pan-revert-ui', '1');
        own.style.cssText = UI_BASE + 'position:fixed;z-index:900;pointer-events:none;font:700 13.8px/20.7px system-ui,sans-serif;padding:0 8px;border-radius:6px;border:0;' +
          '';
        ownPills.set(pane, own);
      }
      const kd = paneKind(pane, d), bg = (cfg.dateStyle || 'text') + '|' + cuePx() + '|' + (cfg.colorDateText || '') + '|' + pillBg() + '|' + (cfg.colorPillLine || '#ff9f0a') + '|' + (cfg.colorPillText || '#fff') + '|' + (cfg.colorYear || '#8fd0ff');
      // v3.21.0: white text; on earlier-year priors only the year is blue.
      const key = d + '|' + kd + '|' + (cfg.colorYear || '#8fd0ff');
      if (own.dataset.key !== key) { own.dataset.key = key; own.innerHTML = yearHtml(d, kd === 'prior'); }
      if (own.dataset.bg !== bg) {
        own.dataset.bg = bg;
        if (dateIsText()) { own.style.background = 'none'; own.style.boxShadow = 'none'; own.style.color = cfg.colorDateText || '#ff9f0a'; own.style.fontWeight = '800'; own.style.fontSize = cuePx(); own.style.lineHeight = '1.3'; own.style.textShadow = '0 0 3px #000, 0 0 2px #000'; own.style.padding = '0 2px'; }
        else { own.style.fontSize = '13.8px'; own.style.lineHeight = '20.7px'; own.style.background = pillFill(); own.style.boxShadow = 'inset 0 0 0 2.5px ' + (cfg.colorPillLine || '#ff9f0a'); own.style.color = cfg.colorPillText || '#fff'; own.style.fontWeight = '700'; own.style.textShadow = 'none'; own.style.padding = '0 8px'; }
      }
      const r = outerRect(pane);
      // v3.81.3: an ordinary page element (not the top layer, which floated over OnePacs's
      // dialogs; v3.81.2's spot inside the pane overlay wasn't shown on the real viewer).
      // z-index 900: above the panes, below OnePacs's menus (1000) and dialogs (1050).
      if (own.parentElement !== document.body) { try { if (own.matches(':popover-open')) own.hidePopover(); } catch (e) {} own.removeAttribute('popover'); document.body.appendChild(own); }
      own.style.right = Math.round(innerWidth - r.right + 8) + 'px';
      own.style.left = 'auto';
      own.style.top = Math.round(r.top + 6) + 'px';
      shiftOverlay(pane, r, r.top + 6 + (own.offsetHeight || 21) + 3);   // v3.21.0: push the top-right text below the pill
    }
    for (const [p, t] of ownPills) if (!panes.includes(p)) { t.remove(); ownPills.delete(p); unshiftOverlays(p); }
  }
  // v3.21.0: OnePacs's top-right overlay text (study name, date/time, Acq…) is moved
  // down just enough to clear the pill, with a CSS transform only (nothing else changes,
  // and it is put back when the pill goes away or the option is off).
  const shifted = new Map();   // element -> pane
  const noShift = new WeakSet();
  function overlayBlocks(pane, r) {
    const out = new Set();
    // OnePacs (OHIF v1): .removable > .imageViewerViewportOverlay > div.topright.dicomTag
    // (absolute, top/right 20px). Shift that block directly when it is there.
    for (let host = pane.parentElement, k = 0; host && k < 4; host = host.parentElement, k++) {
      const tr = host.querySelector('.topright');
      if (tr && !tr.contains(pane)) return [tr];
      if (host.classList && host.classList.contains('removable')) break;
    }
    let root = pane;
    for (let i = 0; i < 5 && root.parentElement; i++) root = root.parentElement;
    for (const el of root.querySelectorAll('div, span, p, td, li, text')) {
      if (el.closest('[data-pan-revert-ui]') || el.contains(pane)) continue;
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())) continue;
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2;
      if (cx < r.left + r.width * 0.5 || cx > r.right || cy < r.top || cy > r.top + r.height * 0.3) continue;
      // Climb to the corner block: the top ancestor still inside the pane's area.
      let blk = el;
      while (blk.parentElement && !blk.parentElement.contains(pane)) {
        const pb = blk.parentElement.getBoundingClientRect();
        if (pb.left < r.left - 2 || pb.right > r.right + 2 || pb.top < r.top - 2 || pb.bottom > r.bottom + 2) break;
        if (pb.width > r.width * 0.75 && pb.height > r.height * 0.75) break;
        if (!pb.height) break;   // zero-height wrapper (e.g. the overlay layer): stop below it
        blk = blk.parentElement;
      }
      out.add(blk);
    }
    return [...out];
  }
  // Uses the separate CSS 'translate' property, so OnePacs's own 'transform'
  // (e.g. a right-align translateX) is left alone. v3.15.5 overwrote it, which threw
  // the text off the pane.
  function shiftOverlay(pane, r, clearY) {
    try {
      const maxShift = Math.max(0, Math.ceil(clearY - r.top)) + 10;   // never more than pill height + a little
      for (const blk of overlayBlocks(pane, r)) {
        let nested = false;
        for (const [o] of shifted) if (o !== blk && (o.contains(blk) || blk.contains(o))) { nested = true; break; }
        if (nested || noShift.has(blk)) continue;
        const mine = shifted.has(blk);
        if (mine && blk.style.translate === '0px ' + blk.dataset.prvShift + 'px') continue;   // measured once; keep it
        if (mine) blk.dataset.prvShiftOrig = blk.style.translate || '';                      // OnePacs redrew it
        let top = textTop(blk);
        if (!(top >= r.top - 10 && top <= r.top + r.height * 0.3)) top = blk.getBoundingClientRect().top;
        const need = Math.min(maxShift, Math.ceil(clearY + 6 - top));   // 6 px clear gap under the pill
        if (need <= 0) { if (mine) restoreShift(blk); continue; }
        if (!mine) { blk.dataset.prvShiftOrig = blk.style.translate || ''; shifted.set(blk, pane); }
        blk.dataset.prvShift = String(need);
        blk.style.translate = '0px ' + need + 'px';
        // Safety: if the text is no longer on the pane, undo.
        const t2 = textTop(blk), b2 = blk.getBoundingClientRect();
        if (t2 > r.top + r.height * 0.5 || b2.right < r.left + 10 || b2.left > r.right - 10) { restoreShift(blk); noShift.add(blk); }
      }
    } catch (e) {}
  }
  function restoreShift(blk) {
    blk.style.translate = blk.dataset.prvShiftOrig || '';
    delete blk.dataset.prvShift; delete blk.dataset.prvShiftOrig; shifted.delete(blk);
  }
  // Top of the actual text (not the box around it, which can start higher).
  function textTop(blk) {
    let top = Infinity;
    try {
      const w = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT);
      const rg = document.createRange();
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.nodeValue.trim()) continue;
        rg.selectNodeContents(n);
        for (const q of rg.getClientRects()) if (q.height && q.top < top) top = q.top;
      }
    } catch (e) {}
    return top === Infinity ? blk.getBoundingClientRect().top : top;
  }
  function unshiftOverlays(pane) {
    for (const [blk, p] of [...shifted]) if (!pane || p === pane) restoreShift(blk);
  }

  // v3.21.0: one-click check of the top-right corner (layout only, no patient text:
  // words are reduced to their length, digits to #). ⚙ "Copy the pane date-pill check".
  // --- v3.46: patient age in bold red -----------------------------------------
  // Only OnePacs's own overlay text is restyled (bold, red, 1.15x). Nothing new is drawn.
  // When the age shares a text line with other words, that text is split around the age
  // and the age is wrapped in a span; if OnePacs rewrites the line, the split is undone
  // and redone on the next check.
  const AGE_RE = /\bAge[:\s]*0*\d{1,3}\b(?:\s?(?:Y|yrs?|years?))?|\b0*\d{1,3}\s?(?:Y|M|W|D|yo|y\/o|yrs?|years?(?: old)?)\b/;
  const ageMarks = new Set();
  function ageCss() {
    let st = document.getElementById('prv-age-css');
    const css = '.prv-age{color:' + (cfg.colorAge || '#ff453a') + '!important;font-weight:800!important;font-size:' + agePx() + '!important}';
    if (!st) { st = document.createElement('style'); st.id = 'prv-age-css'; (document.head || document.documentElement).appendChild(st); }
    if (st.textContent !== css) st.textContent = css;
  }
  function ageUnmark(m) {
    if (m.el) { m.el.classList.remove('prv-age'); return; }
    const untouched = m.orig.isConnected && m.orig.nodeValue === m.origVal;
    try { m.span.remove(); } catch (e) {}
    try { if (m.after) m.after.remove(); } catch (e) {}
    if (untouched) m.orig.nodeValue = m.full;   // put the line back as OnePacs wrote it
  }
  function ageOverlays() { return [...document.querySelectorAll('.imageViewerViewportOverlay')]; }
  function ageMarkIn(ov) {
    const blocks = [...ov.querySelectorAll('.topleft, [class*="topLeft"]'), ...ov.querySelectorAll('.topright, [class*="topRight"]')];
    for (const b of blocks) {
      const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      for (let t = tw.nextNode(); t; t = tw.nextNode()) {
        const par = t.parentElement;
        if (!par || par.closest('[data-pan-revert-ui]')) continue;
        const v = t.nodeValue; const m = v.match(AGE_RE); if (!m) continue;
        const own = [...par.childNodes].filter((x) => x.nodeType === 3).map((x) => x.nodeValue).join('').trim();
        if (!par.children.length && own === m[0].trim()) { par.classList.add('prv-age'); ageMarks.add({ el: par }); return true; }
        const mid = t.splitText(m.index);
        const after = m[0].length < mid.nodeValue.length ? mid.splitText(m[0].length) : null;
        const span = document.createElement('span'); span.className = 'prv-age';
        mid.replaceWith(span); span.appendChild(mid);
        ageMarks.add({ orig: t, origVal: t.nodeValue, span, ageVal: mid.nodeValue, after, afterVal: after ? after.nodeValue : null, full: v });
        return true;
      }
    }
    return false;
  }
  function ageTick() {
    const on = cfg.ageHighlight !== false && cfg.enabled;
    for (const m of [...ageMarks]) {
      const ok = on && (m.el ? m.el.isConnected && AGE_RE.test(m.el.textContent)
        : m.span.isConnected && m.orig.isConnected && m.orig.nodeValue === m.origVal && m.span.textContent === m.ageVal && (!m.after || (m.after.isConnected && m.after.nodeValue === m.afterVal)));
      if (!ok) { ageUnmark(m); ageMarks.delete(m); }
    }
    if (!on) return;
    ageCss();
    for (const ov of ageOverlays()) if (!ov.querySelector('.prv-age')) ageMarkIn(ov);
  }
  function ageDiag() {
    const ovs = ageOverlays();
    const shape = (t) => t.replace(/[A-Za-z]+/g, (w) => /^(Y|M|W|D|yo|yrs?|years?|Age|DOB|Sex|old)$/i.test(w) ? w : 'a' + w.length).replace(/\d/g, '#');
    const L = ['age: ' + (cfg.ageHighlight === false ? 'OFF' : 'on') + ', overlays ' + ovs.length + ', marked ' + ageMarks.size];
    const ov = ovs[0];
    if (ov) for (const b of ov.querySelectorAll('.topleft, [class*="topLeft"]')) {
      const lines = [...b.querySelectorAll('*')].filter((x) => [...x.childNodes].some((c) => c.nodeType === 3 && c.nodeValue.trim())).slice(0, 8);
      for (const x of lines) L.push('  topleft ' + x.tagName.toLowerCase() + (x.className && typeof x.className === 'string' ? '.' + x.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + ' "' + shape([...x.childNodes].filter((c) => c.nodeType === 3).map((c) => c.nodeValue.trim()).join(' / ')).slice(0, 70) + '"');
    }
    return L.join('\n');
  }
  function linkedDiag() {
    const L = ['linked: ' + (swLinkedInfo || 'not computed yet') + ', guess ' + (cfg.swOpenedLinked === true ? 'on' : 'OFF') + ', from report ' + (cfg.reportLinked === false ? 'OFF' : 'on') + (rptLinked ? ' (last heard ' + Math.round((Date.now() - rptLinked.t) / 1000) + ' s ago, ' + (rptLinked.rows || []).length + ' rows)' : ' (never heard)')];
    try { const O = pkg('OHIF'); const d = O && O.viewer && O.viewer.data; L.push('  OHIF.viewer.data keys: ' + (d ? Object.keys(d).slice(0, 20).join(',') : 'none')); } catch (e) {}
    try { const st = swStudies() || []; L.push('  list row classes: ' + st.slice(0, 4).map((s, i) => i + ':' + String(s.item.className || '').slice(0, 60)).join(' | ')); } catch (e) {}
    return L.join('\n');
  }
  function overlayDiag() {
    const R = (b) => [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)].join(',');
    const red = (t) => t.replace(/[A-Za-z]+/g, (w) => /^(Acq|Loc|CST|CDT|EST|EDT|PST|PDT|MST|MDT)$/.test(w) ? w : 'w' + w.length).replace(/\d/g, '#');
    const cssOf = (el) => { const c = getComputedStyle(el); return 'pos=' + c.position + ' top=' + c.top + ' right=' + c.right + ' tf=' + c.transform + ' tr=' + (c.translate || '') + ' disp=' + c.display + ' ovf=' + c.overflow + ' z=' + c.zIndex + ' pe=' + c.pointerEvents; };
    const nm = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 4).join('.') : '');
    const L = ['v' + (scriptVersion() || '?') + ' overlay check, ' + innerWidth + 'x' + innerHeight];
    const panes = bigPanes();
    L.push('panes: ' + panes.length + ', own pills: ' + ownPills.size + ', shifted: ' + shifted.size);
    try { L.push(ageDiag()); } catch (e) { L.push('age diag err ' + e.message); }
    try { L.push(dateDiag()); } catch (e) { L.push('date diag err ' + e.message); }
    try { L.push(linkedDiag()); } catch (e) { L.push('linked diag err ' + e.message); }
    for (const [blk, pn] of shifted) L.push('  shifted ' + nm(blk) + ' pane#' + panes.indexOf(pn) + ' shift=' + blk.dataset.prvShift + ' inlineTranslate=' + blk.style.translate + ' inlineTransform=' + blk.style.transform + ' rect=' + R(blk.getBoundingClientRect()));
    panes.slice(0, 2).forEach((pane, i) => {
      const r = outerRect(pane); const own = ownPills.get(pane);
      const pr = own ? own.getBoundingClientRect() : { left: r.right - 120, top: r.top + 6, right: r.right - 8, bottom: r.top + 27 };
      L.push('PANE ' + i + ' ' + nm(pane) + ' rect=' + R(r) + ' pill=' + (own ? R(pr) : 'none'));
      try { const d0 = paneStudyDate(pane); const k = d0 ? paneKind(pane, d0) : 'no date'; L.push('  pill kind: ' + k + ' (decided by ' + (paneKindWhy.get(pane) || '?') + '), pane study ' + (paneIds(pane, i).study ? 'found' : 'MISSING') + ', current study ' + (priorMemo.curUid ? 'found' : 'MISSING') + ', current year ' + (priorMemo.curDate ? new Date(Date.parse(priorMemo.curDate)).getFullYear() : '?')); } catch (e) { L.push('  pill kind err ' + e.message); }
      let root = pane; for (let k = 0; k < 5 && root.parentElement; k++) root = root.parentElement;
      L.push('  search root (5 up): ' + nm(root) + ' rect=' + R(root.getBoundingClientRect()));
      try { L.push('  blocks found: ' + overlayBlocks(pane, r).map((b) => nm(b) + (noShift.has(b) ? ' [gave up]' : '')).join(' | ')); } catch (e) { L.push('  blocks err ' + e.message); }
      const zone = { l: pr.left - 260, t: pr.top - 10, r: Math.max(r.right, pr.right) + 150, b: pr.bottom + 90 };
      let n = 0;
      for (const el of document.querySelectorAll('body *')) {
        if (n >= 25) break;
        if (el.closest('[data-pan-revert-ui]')) continue;
        const own2 = [...el.childNodes].filter((x) => x.nodeType === 3 && x.nodeValue.trim()).map((x) => x.nodeValue.trim()).join(' / ');
        const isCv = el.tagName === 'CANVAS' || el.tagName === 'svg';
        if (!own2 && !isCv) continue;
        const b = el.getBoundingClientRect();
        if (!b.width || b.right < zone.l || b.left > zone.r || b.bottom < zone.t || b.top > zone.b) continue;
        n++;
        L.push('  EL ' + nm(el) + ' rect=' + R(b) + ' text="' + red(own2).slice(0, 60) + '" inPane5=' + root.contains(el) + ' ' + cssOf(el) + ' style="' + (el.getAttribute('style') || '').slice(0, 160) + '"');
        let a = el.parentElement, d = 0;
        while (a && d < 6 && a !== document.body) { L.push('     ^' + d + ' ' + nm(a) + ' rect=' + R(a.getBoundingClientRect()) + ' ' + cssOf(a) + (a.contains(pane) ? ' [contains pane]' : '')); if (a.contains(pane)) break; a = a.parentElement; d++; }
      }
      if (!n) L.push('  no page text near the pill: the overlay is drawn inside the image');
    });
    return L.join('\n');
  }
  function copyOverlayDiag() {
    const t = overlayDiag();
    try { navigator.clipboard.writeText(t).then(() => toast('Pane check copied. Paste it to Claude.', 2500), () => prompt('Copy this:', t)); } catch (e) { prompt('Copy this:', t); }
    console.log('[Pan-revert] overlay check\n' + t);
  }
  try { PAGE.__panRevertOverlayDiag = () => { const t = overlayDiag(); console.log(t); return t; }; } catch (e) {}

  function paneStudyDate(pane) {
    try {
      const ids = paneIds(pane);
      for (const st of ohifStudies()) {
        if (!ids.study || String(st.studyInstanceUid || '') !== ids.study) continue;   // only the pane's own study
        const s = stampOfDicom(st.studyDate, st.studyTime);
        if (s) return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][s.mo - 1] + ' ' + s.d + ', ' + s.y;
      }
      const img = cs().getEnabledElement(pane).image;
      const g = cs().metaData.get('generalStudyModule', img.imageId);
      const s2 = g && stampOfDicom(g.studyDate, g.studyTime);
      if (s2) return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][s2.mo - 1] + ' ' + s2.d + ', ' + s2.y;
    } catch (e) {}
    return '';
  }
  function activatePaneDates() { every(1000, 'pane date pills', paneDateTick); }

  // ---------------------------------------------------------------------------
  // PET volume SUVmax (v3.28). OFF by default (⚙ Image display). TEST STUDIES ONLY
  // until the radiologist has validated it against a reference workstation.
  //   Draw OnePacs's own Ellipse on a PET (PT) pane. The script treats the ellipse
  //   as the middle of a ball: same size across the slices above and below (the
  //   depth is the mean of the two in-plane radii, so a circle gives a sphere).
  //   It reads the slices through the viewer's own image loader, converts each
  //   voxel to SUVbw and shows the highest value in a chip on the toolbar, never
  //   over the image. Clicking the chip goes to the slice with the max.
  //   The ellipse itself is only read, never changed. Nothing is stored or sent.
  //   SUVbw = activity (Bq/mL) x weight (g) / injected dose decayed to the scan start.
  // ---------------------------------------------------------------------------
  const SUV_ELLIPSE = ['ellipticalRoi', 'EllipticalRoi'];
  let suvLast = null, suvBusy = false, suvSigs = new WeakMap(), suvChip = null, suvButtonsDown = 0;

  const suvStr = (ds, t) => { try { const v = ds.string(t); return v == null ? '' : String(v).trim(); } catch (e) { return ''; } };
  const suvNum = (ds, t) => { try { const v = parseFloat(ds.string(t)); return Number.isFinite(v) ? v : NaN; } catch (e) { return NaN; } };
  const suvSecs = (t) => { const s = String(t || '').trim(); if (s.length < 4) return NaN; return (+s.slice(0, 2)) * 3600 + (+s.slice(2, 4)) * 60 + (parseFloat(s.slice(4)) || 0); };
  const suvDays = (d) => { const s = String(d || '').trim(); if (s.length < 8) return NaN; return Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)) / 86400000; };

  // v3.29: the DICOM header of an image, whichever loader the viewer uses: the raw
  // dataset (WADO-URI), else the DICOM JSON the WADO-RS loader keeps per image.
  function suvJsonDs(j) {
    const val = (t) => { const e = j && j[t.slice(1).toUpperCase()]; return e && e.Value; };
    return {
      string: (t) => { const v = val(t); if (!v || !v.length) return undefined; return v.map((x) => (x && typeof x === 'object') ? (x.Alphabetic || '') : x).join('\\'); },
      elements: new Proxy({}, { get: (o, t) => { const v = val(String(t)); return Array.isArray(v) && v.length && typeof v[0] === 'object' ? { items: v.map((it) => ({ dataSet: suvJsonDs(it) })) } : undefined; } }),
      json: true,
    };
  }
  function suvDs(img) {
    if (!img) return null;
    if (img.data && img.data.string) return img.data;
    const L = PAGE.cornerstoneWADOImageLoader;
    try { const j = L && L.wadors && L.wadors.metaDataManager && L.wadors.metaDataManager.get(img.imageId); if (j) return suvJsonDs(j); } catch (e) {}
    // v3.34: the WADO-URI loader keeps parsed headers by address, even when the image object has none.
    try {
      const m = L && L.wadouri && L.wadouri.dataSetCacheManager;
      if (m && m.get) {
        const uri = String(img.imageId).replace(/^(wadouri|dicomweb):/, '').replace(/[?&]frame=\d+$/, '');
        for (const u of [uri, img.imageId]) { const ds = m.isLoaded && !m.isLoaded(u) ? null : m.get(u); if (ds && ds.string) return ds; }
      }
    } catch (e) {}
    try { const lo = cs().imageCache.getImageLoadObject(img.imageId); const ci = lo && lo.image; if (ci && ci !== img && ci.data && ci.data.string) return ci.data; } catch (e) {}
    return null;
  }
  // Every ellipse-like annotation on a pane (OnePacs may name its tool differently).
  function suvEllipses(en) {
    const ct = PAGE.cornerstoneTools, out = [], seen = new Set();
    const take = (name, st) => { if (!st || !st.data) return; for (const d of st.data) { const h = d && d.handles; if (h && h.start && h.end && !seen.has(d)) { seen.add(d); out.push({ name, d }); } } };
    for (const t of SUV_ELLIPSE) { try { take(t, ct.getToolState(en.element, t)); } catch (e) {} }
    try {
      const all = ct.globalImageIdSpecificToolStateManager && ct.globalImageIdSpecificToolStateManager.saveToolState();
      const mine = all && all[en.image.imageId];
      if (mine) for (const k of Object.keys(mine)) if (/ellip|circle|sphere|oval/i.test(k)) take(k, mine[k]);
    } catch (e) {}
    return out;
  }

  // The factor that turns modality values (after rescale) into SUVbw, from one image's DICOM header.
  function suvFactorOf(ds) {
    if (!ds || !ds.string) return { err: 'no DICOM header on the image (viewer loader not supported yet)' };
    const units = suvStr(ds, 'x00541001').toUpperCase();
    if (units === 'GML') return { f: 1, how: 'pixels are already SUVbw (units GML)' };
    const w = suvNum(ds, 'x00101030');
    const seq = ds.elements && ds.elements.x00540016;
    const it = seq && seq.items && seq.items[0] && seq.items[0].dataSet;
    if (units === 'CNTS') {
      const pf = suvNum(ds, 'x70531000');
      if (pf > 0) return { f: pf, how: 'Philips SUV scale factor (7053,1000), units CNTS', warn: 'Philips CNTS: check against the reference workstation' };
      return { err: 'units CNTS without a Philips SUV factor' };
    }
    if (units !== 'BQML') return { err: 'units "' + (units || 'missing') + '" (need BQML)' };
    if (!(w > 0)) return { err: 'no patient weight (0010,1030)' };
    if (!it) return { err: 'no radiopharmaceutical information (0054,0016)' };
    const dose = suvNum(it, 'x00181074'), half = suvNum(it, 'x00181075');
    if (!(dose > 0)) return { err: 'no injected dose (0018,1074)' };
    if (!(half > 0)) return { err: 'no half-life (0018,1075)' };
    const corr = suvStr(ds, 'x00541102').toUpperCase();
    if (corr && corr !== 'START' && corr !== 'ADMIN') return { err: 'decay correction "' + corr + '" (need START or ADMIN)' };
    let dt = 0, warn = '';
    if (corr !== 'ADMIN') {
      // Seconds from injection to the series start. Injection date+time when present, else time of day.
      const sDate = suvStr(ds, 'x00080021'), sTime = suvStr(ds, 'x00080031');
      const aTime = suvStr(ds, 'x00080032');
      const injDT = suvStr(it, 'x00181078');
      const injT = suvStr(it, 'x00181072') || injDT.slice(8);
      if (!sTime || !injT) return { err: 'no series start or injection time' };
      if (injDT.length >= 12 && sDate) dt = (suvDays(sDate) - suvDays(injDT.slice(0, 8))) * 86400 + suvSecs(sTime) - suvSecs(injDT.slice(8));
      else { dt = suvSecs(sTime) - suvSecs(injT); if (dt < 0) dt += 86400; }
      if (!Number.isFinite(dt) || dt < 0 || dt > 86400) return { err: 'injection-to-scan time looks wrong (' + Math.round(dt / 60) + ' min)' };
      if (aTime && suvSecs(aTime) < suvSecs(sTime) - 1) warn = 'acquisition time is earlier than series time (some scanners rewrite the series time); check against the reference';
    }
    const decayed = dose * Math.pow(2, -dt / half);
    return { f: (w * 1000) / decayed, how: 'BQML, weight ' + w + ' kg, dose ' + (dose / 1e6).toFixed(1) + ' MBq, ' + Math.round(dt / 60) + ' min to scan, half-life ' + Math.round(half) + ' s, decay ' + (corr || 'START?'), warn, weight: w, doseMBq: dose / 1e6, minutes: dt / 60, halfLife: half };
  }

  // Slice geometry. v3.31: each value is taken from wherever it is usable (the viewer's
  // metadata may give vectors as {x,y,z} objects, strings or nothing), then the raw header.
  function suvVec(v, n) {
    if (v == null) return null;
    if (typeof v === 'string') v = v.split('\\');
    else if (typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v) && 'x' in v) v = [v.x, v.y, v.z];
    v = Array.from(v, Number);
    return v.length >= n && v.slice(0, n).every(Number.isFinite) ? v.slice(0, n) : null;
  }
  function suvPlaneParts(img, ds) {
    let pl = null;
    try { pl = cs().metaData.get('imagePlaneModule', img.imageId); } catch (e) {}
    const raw = (t, n) => (ds && ds.string ? suvVec(ds.string(t), n) : null);
    const ipp = suvVec(pl && pl.imagePositionPatient, 3) || raw('x00200032', 3);
    let row = suvVec(pl && pl.rowCosines, 3), col = suvVec(pl && pl.columnCosines, 3);
    if (!row || !col) { const io = suvVec(pl && pl.imageOrientationPatient, 6) || raw('x00200037', 6); if (io) { row = io.slice(0, 3); col = io.slice(3, 6); } }
    const ps = raw('x00280030', 2);
    const sp = (v) => { v = Number(v); return v > 0 ? v : null; };
    const rs = sp(pl && pl.rowPixelSpacing) || (ps && sp(ps[0])) || sp(img.rowPixelSpacing);
    const cspc = sp(pl && pl.columnPixelSpacing) || (ps && sp(ps[1])) || sp(img.columnPixelSpacing);
    return { ipp, row, col, rs, cspc, pl: pl ? Object.keys(pl).join(',') : 'none' };
  }
  function suvPlane(img, ds) {
    const { ipp, row, col, rs, cspc } = suvPlaneParts(img, ds);
    if (!ipp || !row || !col || !rs || !cspc) return null;
    const n = [row[1] * col[2] - row[2] * col[1], row[2] * col[0] - row[0] * col[2], row[0] * col[1] - row[1] * col[0]];
    return { ipp, n, rowSp: rs, colSp: cspc };   // rowSp = mm between rows (y), colSp = mm between columns (x)
  }
  function suvPlaneWhy(img) {
    const q = suvPlaneParts(img, suvDs(img));
    return 'position ' + (q.ipp ? 'ok' : 'MISSING') + ', orientation ' + (q.row && q.col ? 'ok' : 'MISSING') + ', pixel spacing ' + (q.rs && q.cspc ? q.rs + ' x ' + q.cspc + ' mm' : 'MISSING') + ' (viewer plane fields: ' + q.pl + ')';
  }

  // Core: highest SUV inside the ball. slices = [{ index, dz (mm from the drawn slice), px, slope, intercept, f, w, h }].
  // e = { cx, cy, a, b } in image pixels (x = column, y = row); depth semi-axis rz in mm.
  function suvBallMax(slices, e, rz) {
    let best = null, voxels = 0, drawn = null, sum = 0;   // v3.65: sum -> SUVmean over every voxel in the sphere
    for (const s of slices) {
      const k2 = 1 - (s.dz * s.dz) / (rz * rz);
      if (k2 < 0) continue;
      const k = Math.sqrt(k2), A = e.a * k, B = e.b * k;
      if (A <= 0 || B <= 0) continue;
      const x0 = Math.max(0, Math.floor(e.cx - A)), x1 = Math.min(s.w - 1, Math.ceil(e.cx + A));
      const y0 = Math.max(0, Math.floor(e.cy - B)), y1 = Math.min(s.h - 1, Math.ceil(e.cy + B));
      let sliceMax = -Infinity;
      for (let y = y0; y <= y1; y++) {
        const dy = (y + 0.5 - e.cy) / B, dy2 = dy * dy;
        if (dy2 > 1) continue;
        for (let x = x0; x <= x1; x++) {
          const dx = (x + 0.5 - e.cx) / A;
          if (dx * dx + dy2 > 1) continue;
          const v = (s.px[y * s.w + x] * s.slope + s.intercept) * s.f;
          voxels++; sum += v;
          if (v > sliceMax) sliceMax = v;
          if (!best || v > best.suv) best = { suv: v, index: s.index, x, y, dz: s.dz };
        }
      }
      if (s.dz === 0 && sliceMax > -Infinity) drawn = sliceMax;
    }
    return best && { ...best, voxels, mean: sum / voxels, drawnSliceMax: drawn, slices: slices.filter((s) => s.dz * s.dz <= rz * rz).length };
  }

  const suvIsPet = (img) => {
    const ds = suvDs(img);
    let m = ds ? suvStr(ds, 'x00080060') : '';
    if (!m) { try { const s = cs().metaData.get('generalSeriesModule', img.imageId); m = (s && s.modality) || ''; } catch (e) {} }
    return /^PT$/i.test(m);
  };

  async function suvMeasure(el, d) {
    const c = cs(), ct = PAGE.cornerstoneTools;
    const en = c.getEnabledElement(el); const img0 = en.image;
    const st = ct.getToolState(el, 'stack'); const sd = st && st.data && st.data[0];
    const ids = (sd && sd.imageIds) || [img0.imageId];
    const cur = sd && ids.indexOf(img0.imageId) >= 0 ? ids.indexOf(img0.imageId) : (sd ? sd.currentImageIdIndex : 0);
    const p0 = suvPlane(img0, suvDs(img0));
    if (!p0) return { err: 'slice geometry: ' + suvPlaneWhy(img0) };
    const h = d.handles;
    const e = { cx: (h.start.x + h.end.x) / 2, cy: (h.start.y + h.end.y) / 2, a: Math.abs(h.end.x - h.start.x) / 2, b: Math.abs(h.end.y - h.start.y) / 2 };
    if (e.a < 0.5 || e.b < 0.5) return { err: 'ellipse too small' };
    // v3.29: a true sphere. Radius = the mean of the ellipse's two radii (mm), same in every direction.
    const rz = (e.a * p0.colSp + e.b * p0.rowSp) / 2;
    e.a = rz / p0.colSp; e.b = rz / p0.rowSp;
    const ds0 = suvDs(img0);
    const fac0 = suvFactorOf(ds0);
    if (fac0.err) return { err: fac0.err };
    // v3.34: slices with no header of their own (OnePacs hands some over bare) are placed by
    // stack order x the slice spacing of the drawn slice; the SUV factor is the series' own.
    const gap = (() => { for (const t of ['x00180088', 'x00500018']) { const v = suvNum(ds0, t); if (v > 0) return v; } return NaN; })();
    let bare = 0, slopeOdd = 0;
    const slices = [];
    const add = (img, i, dz) => {
      const dsi = i === cur ? ds0 : suvDs(img);
      let f = i === cur ? fac0 : (dsi ? suvFactorOf(dsi) : fac0);
      if (f.err) throw new Error('slice ' + (i + 1) + ': ' + f.err);
      if (!dsi) { bare++; if ((img.slope == null || img.slope === 1) && img0.slope !== 1) slopeOdd++; }
      if (img.rows !== img0.rows || img.columns !== img0.columns) throw new Error('slice ' + (i + 1) + ' has a different size');
      const pre = img.preScale && img.preScale.scaled;   // newer loaders may hand over values already rescaled
      slices.push({ index: i, dz, px: img.getPixelData(), slope: pre ? 1 : (img.slope == null ? 1 : img.slope), intercept: pre ? 0 : (img.intercept || 0), f: f.f, w: img.columns, h: img.rows });
    };
    add(img0, cur, 0);
    for (const step of [-1, 1]) {
      for (let i = cur + step, n = 0; i >= 0 && i < ids.length && n < 200; i += step, n++) {
        const img = await lgLoad(ids[i], 'SUV', 'user', (x) => c.loadAndCacheImage(x));
        const p = suvPlane(img, suvDs(img));
        let dz;
        if (p) dz = (p.ipp[0] - p0.ipp[0]) * p0.n[0] + (p.ipp[1] - p0.ipp[1]) * p0.n[1] + (p.ipp[2] - p0.ipp[2]) * p0.n[2];
        else if (gap > 0) dz = (i - cur) * gap;
        else return { err: 'slice ' + (i + 1) + ' geometry: ' + suvPlaneWhy(img) + '; no slice spacing on the drawn slice either' };
        if (Math.abs(dz) > rz) break;
        add(img, i, dz);
      }
    }
    const r = suvBallMax(slices, e, rz);
    if (!r) return { err: 'no voxels inside the ellipse' };
    const warn = [fac0.warn, slopeOdd ? slopeOdd + ' slice(s) without a header have rescale slope 1 while the drawn slice has ' + img0.slope + ': values may be off' : ''].filter(Boolean).join('; ');
    let series = suvStr(ds0, 'x00200011');   // v3.38: series number, for the Copy text
    if (!series) { try { const g = c.metaData.get('generalSeriesModule', img0.imageId); series = g && g.seriesNumber != null ? String(g.seriesNumber) : ''; } catch (e) {} }
    const dzMap = {}; for (const sl of slices) if (sl.dz * sl.dz <= rz * rz) dzMap[sl.index] = sl.dz;   // v3.50: for the sphere outline
    return { ...r, series, ell: { ...e }, rz, dzMap, of: ids.length, current: cur, diameterMm: 2 * rz, how: fac0.how + (bare ? '; ' + bare + ' slice(s) placed by stack order x ' + gap + ' mm' : ''), warn, factor: fac0.f, el, imageIds: ids };
  }

  // v3.35: one numbered chip per ellipse, in the toolbar row just right of OnePacs's last
  // icon (never over the image). Hover a number: OnePacs highlights that ellipse (its own
  // active color). Click: go to the slice with the max. Copy: all values to the clipboard.
  let suvList = [], suvSeq = 0;   // [{ n, d, el, r }] in drawing order
  const SUV_CHIP = 'padding:3px 9px;border:1px solid #ff9f0a;border-radius:10px;background:rgba(20,20,20,.92);color:#fff;font:600 12px/1.4 system-ui,sans-serif;cursor:pointer;white-space:nowrap;';
  function suvChipEl() {
    if (suvChip) return suvChip;
    suvChip = document.createElement('div');
    suvChip.setAttribute('data-pan-revert-ui', '1');
    // v3.37: black strip (the popover's default white is overridden); the numbered chips scroll sideways.
    suvChip.style.cssText = UI_BASE + 'position:fixed;z-index:2147483646;display:flex;gap:6px;align-items:center;overflow:hidden;background:#000;border:0;border-radius:12px;padding:3px 4px;color:#fff;';
    suvChip.addEventListener('contextmenu', (e) => { e.preventDefault(); suvHide(); });
    return suvChip;
  }
  function suvHide() { if (!suvChip) return; suvChip.style.display = 'none'; try { suvChip.hidePopover(); } catch (e) {} }
  function suvHighlight(it, on) {
    try { it.d.active = !!on; cs().updateImage(it.el); } catch (e) {}
  }
  function suvCopyText() {
    const ok = suvList.filter((it) => it.r && !it.r.err);
    if (!ok.length) return '';
    return 'SUVmax (SUVbw, sphere; TEST, not validated): ' + ok.map((it) => it.n + ') SUVmax ' + it.r.suv.toFixed(1) + ' (' + (it.r.series ? 'series ' + it.r.series + ', ' : '') + 'image ' + (it.r.index + 1) + ', ' + Math.round(it.r.diameterMm) + ' mm sphere)').join('; ');
  }
  function suvRender() {
    if (!suvList.length) { suvHide(); return; }
    const box = suvChipEl();
    const oldScroll = box.querySelector('[data-suv-scroll]');
    const keepX = oldScroll ? oldScroll.scrollLeft : 0, grew = !oldScroll || oldScroll.children.length < suvList.length;
    box.textContent = '';
    const sc = document.createElement('div');
    sc.setAttribute('data-suv-scroll', '1');
    sc.style.cssText = 'display:flex;gap:6px;align-items:center;overflow-x:auto;overflow-y:hidden;min-width:0;flex:1 1 auto;scrollbar-width:thin;scrollbar-color:#555 #000;padding:1px 0;';
    sc.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { sc.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    let into = box;
    const chip = (html, title, border) => { const b = document.createElement('span'); b.style.cssText = SUV_CHIP + 'flex:0 0 auto;' + (border ? 'border-color:' + border + ';' : ''); b.innerHTML = html; b.title = title; into.appendChild(b); return b; };
    chip('SUVmax · TEST', 'Volume SUVmax (SUVbw) in a sphere around each Ellipse on a PET pane. TEST: validate before diagnostic use. Right-click: hide.', '#888');
    box.appendChild(sc); into = sc;
    for (const it of suvList) {
      const r = it.r;
      let b;
      if (!r) b = chip(it.n + ' · …', 'Measuring…', '#888');
      else if (r.err) b = chip(it.n + ' · error', r.err, '#ff453a');
      else {
        b = chip(it.n + ' · ' + r.suv.toFixed(2) + (r.warn ? ' ⚠' : '') + ' <small style="color:#ddd;font-weight:500">mean ' + r.mean.toFixed(2) + '</small> <small style="color:#aaa;font-weight:500">sl ' + (r.index + 1) + ' · ' + Math.round(r.diameterMm) + ' mm</small>',
          'SUVmax ' + r.suv.toFixed(3) + ', SUVmean ' + r.mean.toFixed(3) + ' (' + r.voxels + ' voxels) at ' + (r.series ? 'series ' + r.series + ', ' : '') + 'image ' + (r.index + 1) + ' of ' + r.of + ' (' + r.dz.toFixed(1) + ' mm from the drawn image), sphere ' + r.diameterMm.toFixed(1) + ' mm.' + (r.warn ? '\nWARNING: ' + r.warn : '') + '\nHover: highlight the ellipse. Click: copy this one for the report and go to the slice with the max.', r.warn ? '#ff453a' : null);
        b.addEventListener('click', () => {
          // v3.64: copy just this one, report style, then go to the slice with the max.
          const t = 'SUVmax ' + r.suv.toFixed(1) + ' ('   /* v3.66: SUVmean stays on screen only (owner) */ + (r.series ? 'series ' + r.series + ', ' : '') + 'image ' + (r.index + 1) + ')';
          copyText(t, 'Copied: ' + t, 2500, t + NOT_COPIED);
          try { PAGE.cornerstoneTools.scrollToIndex(it.el, r.index); } catch (e) {}
        });
      }
      b.addEventListener('mouseenter', () => suvHighlight(it, true));
      b.addEventListener('mouseleave', () => suvHighlight(it, false));
    }
    into = box;
    const cp = chip('Copy', 'Copy every value, for the report', '#888');
    cp.addEventListener('click', () => { const t = suvCopyText(); if (!t) return; copyText(t, 'Copied: ' + t, 3000, t + NOT_COPIED); });
    mountUi(box); box.style.display = 'flex';
    sc.scrollLeft = grew ? sc.scrollWidth : keepX;   // a new measurement scrolls into view
    const link = document.getElementById('linkStackScroll');
    let bar = link; while (bar && bar.parentElement && bar.getBoundingClientRect().width < innerWidth * 0.5) bar = bar.parentElement;
    const r = bar && bar.getBoundingClientRect();
    if (r && r.height > 0 && r.height < 160) {
      let iconsRight = r.left;   // just right of OnePacs's last toolbar icon (v3.34)
      for (const x of bar.querySelectorAll('*')) {
        if (x.closest('[data-pan-revert-ui]')) continue;
        const q = x.getBoundingClientRect();
        if (q.width > 0 && q.width < 240 && q.height > 0 && q.bottom > r.top && q.top < r.bottom && q.right > iconsRight) iconsRight = q.right;
      }
      const left = Math.round(Math.min(iconsRight + 16, innerWidth - 160));
      box.style.left = left + 'px'; box.style.right = 'auto'; box.style.bottom = 'auto';
      box.style.maxWidth = Math.max(150, innerWidth - left - 8) + 'px';
      box.style.top = Math.round(r.top + (r.height - box.offsetHeight) / 2) + 'px';
    } else { suvHide(); const t = suvCopyText(); if (t) toast(t, 8000); }   // toolbar not found: brief message only
  }
  // Drop entries whose ellipse OnePacs no longer has (deleted, Clear, new study).
  function suvPrune() {
    let all = null;
    try { all = PAGE.cornerstoneTools.globalImageIdSpecificToolStateManager.saveToolState(); } catch (e) {}
    if (!all) return false;
    const live = new Set();
    for (const id of Object.keys(all)) for (const k of Object.keys(all[id] || {})) { const s = all[id][k]; if (s && s.data) for (const d of s.data) live.add(d); }
    const before = suvList.length;
    suvList = suvList.filter((it) => live.has(it.d));
    suvList.forEach((it, i) => { it.n = i + 1; });   // v3.64: renumber after a delete, so there are no gaps
    suvSeq = suvList.length;
    return suvList.length !== before;
  }

  // v3.36: also one line under OnePacs's own ellipse label ("1 · SUVmax 8.81 · 23 mm sphere · sl 169").
  // Drawn on the canvas right after OnePacs draws its annotations, in the same font and color.
  // owner chose this on 2026-12-16 as an exception to the never-cover-pixels rule (like the label itself).
  const suvHooked = new WeakSet();
  function suvHookPane(el) {
    if (!el || suvHooked.has(el)) return;
    suvHooked.add(el);
    const ev = (cs().EVENTS && cs().EVENTS.IMAGE_RENDERED) || 'cornerstoneimagerendered';
    el.addEventListener(ev, (e) => { try { suvDrawLabels(el, e.detail); } catch (er) {} try { suvDrawSpheres(el, e.detail && e.detail.canvasContext); } catch (er) {} });
  }
  function suvDrawLabels(el, det) {
    if (!cfg.suvVolume || !cfg.suvLabelLine || !cfg.enabled || !suvList.length) return;
    const ctx = det && det.canvasContext; if (!ctx) return;
    const ct = PAGE.cornerstoneTools;
    let en = null; try { en = cs().getEnabledElement(el); } catch (e) {}
    if (!en || !en.image) return;
    const here = new Set(suvEllipses(en).map((x) => x.d));
    let font = '14px Arial'; try { font = ct.textStyle.getFont(); } catch (e) {}
    const lh = (parseInt(font, 10) || 14) + 4;
    for (const it of suvList) {
      if (!here.has(it.d) || !it.r) continue;
      const d = it.d, r = it.r;
      const txt = it.n + ' · ' + (r.err ? 'SUVmax: error' : 'SUVmax ' + r.suv.toFixed(2) + (r.warn ? ' ⚠' : '') + ' · SUVmean ' + r.mean.toFixed(2) + ' · ' + Math.round(r.diameterMm) + ' mm sphere · sl ' + (r.index + 1));
      let x, y;
      const bb = d.handles.textBox && d.handles.textBox.boundingBox;
      if (bb && bb.width) { x = bb.left; y = bb.top + bb.height + 2; }
      else { const p = cs().pixelToCanvas(el, { x: Math.max(d.handles.start.x, d.handles.end.x), y: Math.max(d.handles.start.y, d.handles.end.y) }); x = p.x + 6; y = p.y + 4; }
      let color = '#ffd60a';
      try { color = d.active ? ct.toolColors.getActiveColor() : ct.toolColors.getToolColor(); } catch (e) {}
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.font = font; ctx.textBaseline = 'top';
      ctx.shadowColor = '#000'; ctx.shadowBlur = 3;
      ctx.fillStyle = r.err || r.warn ? '#ff6961' : color;
      ctx.fillText(txt, x + 4, y + (lh - (parseInt(font, 10) || 14)) / 2);
      ctx.restore();
    }
  }
  // v3.50: the sphere while stacking. On each slice the sphere reaches, a thin dashed
  // outline of its cross-section (smaller toward the top and bottom), in the ellipse color;
  // on the slice with the max it is solid orange with "n · max 8.81". Not on the drawn slice
  // (OnePacs's own ellipse is there). owner asked for this on 2026-12-16 (setting suvShowSphere).
  function suvDrawSpheres(el, ctx) {
    if (!cfg.suvVolume || !cfg.suvShowSphere || !cfg.enabled || !suvList.length) return;
    const c = cs(), ct = PAGE.cornerstoneTools;
    let en = null; try { en = c.getEnabledElement(el); } catch (e) {}
    if (!en || !en.image) return;
    const id = en.image.imageId;
    let font = '14px Arial'; try { font = ct.textStyle.getFont(); } catch (e) {}
    let color = '#ffd60a'; try { color = ct.toolColors.getToolColor(); } catch (e) {}
    for (const it of suvList) {
      const r = it.r;
      if (!r || r.err || !r.ell || !r.imageIds) continue;
      const k = r.imageIds.indexOf(id);
      if (k < 0 || k === r.current || !(k in r.dzMap)) continue;
      const dz = r.dzMap[k], k2 = 1 - (dz * dz) / (r.rz * r.rz);
      if (k2 <= 0) continue;
      const s = Math.sqrt(k2), A = r.ell.a * s, B = r.ell.b * s;
      const isMax = k === r.index;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.beginPath();
      for (let j = 0; j <= 48; j++) {
        const t = (j / 48) * 2 * Math.PI;
        const p = c.pixelToCanvas(el, { x: r.ell.cx + A * Math.cos(t), y: r.ell.cy + B * Math.sin(t) });
        if (j) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
      }
      ctx.lineWidth = isMax ? 2 : 1;
      ctx.setLineDash(isMax ? [] : [4, 4]);
      ctx.strokeStyle = isMax ? '#ff9f0a' : color;
      ctx.stroke();
      const lab = c.pixelToCanvas(el, { x: r.ell.cx + A * 0.75, y: r.ell.cy - B * 0.75 });
      ctx.setLineDash([]);
      ctx.font = font; ctx.textBaseline = 'bottom'; ctx.shadowColor = '#000'; ctx.shadowBlur = 3;
      ctx.fillStyle = isMax ? '#ff9f0a' : color;
      ctx.fillText(it.n + (isMax ? ' · max ' + r.suv.toFixed(2) : ''), lab.x + 4, lab.y - 2);
      ctx.restore();
    }
  }
  function suvRedraw() {
    const els = new Set(suvList.map((it) => it.el).filter(Boolean));
    for (const el of els) { try { cs().updateImage(el); } catch (e) {} }
  }

  async function suvTick() {
    if (!cfg.suvVolume || !cfg.enabled || suvBusy || suvButtonsDown) return;
    const c = cs(), ct = PAGE.cornerstoneTools;
    if (!c || !ct || !c.getEnabledElements) return;
    if (suvPrune()) { suvRender(); suvRedraw(); }
    for (const en of c.getEnabledElements()) {
      if (!en || !en.image || !en.element || !suvIsPet(en.image)) continue;
      suvHookPane(en.element);
      for (const { d } of suvEllipses(en)) {
        const h = d.handles;
        if (d.active) continue;
        const sig = en.image.imageId + '|' + [h.start.x, h.start.y, h.end.x, h.end.y].map((v) => v.toFixed(2)).join(',');
        if (suvSigs.get(d) === sig) continue;
        suvSigs.set(d, sig);
        let it = suvList.find((x) => x.d === d);
        if (!it) { it = { n: ++suvSeq, d, el: en.element, r: null }; suvList.push(it); }
        it.el = en.element;
        suvBusy = true;
        try {
          const r = await suvMeasure(en.element, d);
          it.r = r.err ? { err: r.err } : r;
          suvLast = it.r;
          if (r.err) log('SUV: ' + r.err); else log('SUV', suvReport());
        } catch (e) { it.r = suvLast = { err: e.message }; }
        finally { suvBusy = false; }
        suvRender(); suvRedraw();
        return;   // one at a time; the next tick picks up the rest
      }
    }
  }
  function suvReport() {
    const r = suvLast;
    if (!r) return 'No volume SUV yet. Turn it on in ⚙ Image display, then draw an Ellipse on a PET pane.';
    if (r.err) return 'Volume SUV: ' + r.err;
    return ['Volume SUVmax ' + r.suv.toFixed(3) + ', SUVmean ' + r.mean.toFixed(3) + ' (TEST: validate against a reference before diagnostic use)',
      'max at slice ' + (r.index + 1) + ' of ' + r.of + ' (' + r.dz.toFixed(1) + ' mm from the drawn slice), pixel x ' + r.x + ' y ' + r.y,
      'drawn slice max ' + (r.drawnSliceMax == null ? '?' : r.drawnSliceMax.toFixed(3)) + ', sphere ' + r.diameterMm.toFixed(1) + ' mm across, ' + r.slices + ' slices, ' + r.voxels + ' voxels',
      'SUV factor ' + r.factor.toExponential(4) + ': ' + r.how, r.warn ? 'WARNING: ' + r.warn : ''].filter(Boolean).join('\n');
  }
  function activateSuv() {
    window.addEventListener('pointerdown', (e) => { suvButtonsDown = e.buttons; }, true);
    window.addEventListener('pointerup', (e) => { suvButtonsDown = e.buttons; }, true);
    every(700, 'volume SUV', () => { suvTick(); });
    try { PAGE.__panRevertSuv = () => { const t = suvReport(); console.log(t); return t; }; PAGE.__panRevertSuvCheck = () => { const t = suvCheck(); console.log(t); return t; }; } catch (e) {}
  }
  // ⚙ "Copy the SUV check": what the tool sees right now (no names, IDs or dates).
  function suvCheck() {
    const L = ['Volume SUV check, v' + (scriptVersion() || '?') + ', setting ' + (cfg.suvVolume ? 'ON' : 'OFF')];
    const c = cs(), ct = PAGE.cornerstoneTools;
    L.push('cornerstone ' + (c ? 'yes' : 'NO') + ', tools ' + (ct ? (ct.version || 'yes') : 'NO') + ', WADO loader ' + (PAGE.cornerstoneWADOImageLoader ? 'yes' : 'not global'));
    let i = 0;
    for (const en of (c && c.getEnabledElements ? c.getEnabledElements() : [])) {
      i++; if (!en || !en.image) { L.push('pane ' + i + ': no image'); continue; }
      const img = en.image, ds = suvDs(img);
      const names = []; try { const all = ct.globalImageIdSpecificToolStateManager.saveToolState(); const m = all && all[img.imageId]; if (m) for (const k of Object.keys(m)) names.push(k + ' x' + ((m[k].data || []).length)); } catch (e) { names.push('tool list unavailable'); }
      L.push('pane ' + i + ': ' + String(img.imageId).split(':')[0] + ', PET ' + (suvIsPet(img) ? 'yes' : 'no') + ', header ' + (ds ? (ds.json ? 'DICOM JSON' : 'raw') : 'NONE') +
        ', slope ' + img.slope + (img.preScale && img.preScale.scaled ? ' (prescaled)' : '') + ', ellipses ' + suvEllipses(en).length + ', annotations: ' + (names.join(', ') || 'none'));
      if (suvIsPet(img)) {
        L.push('  geometry: ' + suvPlaneWhy(img) + ', slice spacing ' + (ds ? (suvStr(ds, 'x00180088') || '-') + ' / thickness ' + (suvStr(ds, 'x00500018') || '-') : '?'));
        try {
          const sd = ct.getToolState(en.element, 'stack').data[0], k = sd.imageIds.indexOf(img.imageId);
          for (const j of [k - 1, k + 1]) {
            const id = sd.imageIds[j]; if (!id) continue;
            const lo = c.imageCache.getImageLoadObject(id), ci = lo && lo.image;
            L.push('  slice ' + (j + 1) + ': ' + (ci ? 'cached, raw header ' + !!(ci.data && ci.data.string) + ', any header ' + !!suvDs(ci) + ', slope ' + ci.slope : 'not cached yet'));
          }
        } catch (e) { L.push('  neighbours: ' + e.message); }
        L.push('  WADO-URI header cache: ' + !!(PAGE.cornerstoneWADOImageLoader && PAGE.cornerstoneWADOImageLoader.wadouri && PAGE.cornerstoneWADOImageLoader.wadouri.dataSetCacheManager)); const f = suvFactorOf(ds); L.push('  SUV factor: ' + (f.err ? 'ERROR ' + f.err : f.f.toExponential(4) + ' (' + f.how + ')' + (f.warn ? ' WARNING ' + f.warn : ''))); }
    }
    if (!i) L.push('no image panes found');
    L.push('last result: ' + suvReport().split('\n').join(' | '));
    return L.join('\n');
  }
  function suvApply() { suvRedraw(); if (!cfg.suvVolume) { suvHide(); suvList = []; suvSeq = 0; } suvSigs = new WeakMap(); }

  // --- v3.71.0: tomosynthesis loading and memory --------------------------------------
  // OnePacs (OHIF v1) asks cornerstoneTools' stackPrefetch to fetch EVERY slice of every
  // stack on screen (maxImagesToPrefetch = Infinity), each pane clearing the others' queue
  // as it scrolls, and keeps decoded slices in cornerstone's image cache until it is full,
  // then drops the oldest ones (which the prefetcher queues again). A tomo view is 40-90
  // full-size slices, so two to four tomo panes fill the cache and keep refilling it.
  // Three ⚙ options, all off until switched on (Image display > Mammograms: tomo loading):
  //   tomoNearOnly   while a tomo is on screen, prefetch only ±tomoNearSlices around the
  //                  slice shown (the window follows as he scrolls; scrolling past it loads
  //                  on demand). Restores OnePacs's own setting when no tomo is shown.
  //   tomoFreeHidden a tomo series off every pane (and every thumbnail) for 15 s has its
  //                  slices and loader copies dropped from memory. Showing it again reloads it.
  //   tomoCacheMB    cornerstone image cache limit (0 = leave OnePacs's own).
  // The script itself loads no tomo slices: the pop-out copies OnePacs's thumbnail
  // canvases, CAD reads only the small SR, SUV only runs on PET.
  // ⚙ "Copy the tomo memory check" / __panRevertTomoCheck(): sizes, counts and timings only.
  const TOMO = { orig: null, limited: false, limitN: 0, cacheOrig: null, cacheSet: 0, seen: new Map(), freed: 0, freedMB: 0, freedDs: 0,
    st: { since: Date.now(), n: 0, bytes: 0, evict: 0, full: 0, t: new Map(), recent: [] }, hookedEvents: false, stackMemo: new WeakMap() };
  const tomoMods = () => new Set(['MG'].concat(cadMods()));
  const tomoCt = () => PAGE.cornerstoneTools;
  function tomoStack(el) {
    let sd = null; try { const st = tomoCt().getToolState(el, 'stack'); sd = st && st.data && st.data[0]; } catch (e) {}
    return sd && Array.isArray(sd.imageIds) ? sd : null;
  }
  // Modality of a pane: cornerstone metadata, else OnePacs's study records (v3.71.1: the real
  // viewer loads tomo slices as plain https links that carry no metadata, so imageInfo gives none).
  function tomoModOf(el, sd) {
    const m0 = String(((imageInfo(el) || {}).modality) || '').toUpperCase(); if (m0) return m0;
    const id0 = String(sd.imageIds[0] || ''), uid = (/[?&]objectUID=([\d.]+)/i.exec(id0) || [])[1] || '';
    try {
      for (const st of ohifStudies()) for (const se of st.seriesList || []) for (const i of se.instances || []) {
        const u = String(i.sopInstanceUid || i.sopInstanceUID || '');
        if ((uid && u === uid) || Object.values(i.urls || {}).some((x) => String(x) === id0)) return String(se.modality || i.modality || st.modalities || '').toUpperCase().split(/[^A-Z]+/)[0] || '';
      }
    } catch (e) {}
    return '';
  }
  // A stack is a tomo when it has 10+ images, is not a known non-mammo modality (CT, MR…), and is
  // one multi-frame object, or a series named tomo/3D/DBT, or big images (1.5+ megapixels per slice).
  const TOMO_NOT = /^(CT|MR|PT|NM|US|XA|RF|CR|DX|SR|DOC)$/;
  function tomoIs(el, sd) {
    sd = sd || tomoStack(el);
    if (!sd || sd.imageIds.length < 10) return false;
    const memo = TOMO.stackMemo.get(sd);
    if (memo && memo.n === sd.imageIds.length) return memo.v;
    let v = false, why = '', mod = '';
    try {
      let img = null; try { img = cs().getEnabledElement(el).image; } catch (e) {}
      if (!img) return false;   // decide once the pane shows an image
      mod = tomoModOf(el, sd);
      if (mod && (TOMO_NOT.test(mod) || (!tomoMods().has(mod) && !/^(OT|SC)$/.test(mod)))) why = '';
      else {
        const sopOf = (x) => { try { const m = cs().metaData.get('sopCommonModule', x); return (m && (m.sopInstanceUID || m.sopInstanceUid)) || ''; } catch (e) { return ''; } };
        const base = (x) => String(x).replace(/\/frames\/\d+/, '').replace(/([?&])frame(Number)?=\d+&?/i, '$1').replace(/[?&]$/, '');
        const a = sopOf(sd.imageIds[0]), z = sopOf(sd.imageIds[sd.imageIds.length - 1]);
        const desc = (imageInfo(el) || {}).desc || '';
        if (a && a === z) why = 'one multi-frame object';
        else if (base(sd.imageIds[0]) === base(sd.imageIds[sd.imageIds.length - 1])) why = 'one object (links)';
        else if (/tomo|\bdbt\b|\b3d\b|tomosynth/i.test(desc)) why = 'series name';
        else if ((img.columns || 0) * (img.rows || 0) >= 1.5e6) why = 'big slices';
        v = !!why;
      }
    } catch (e) {}
    TOMO.stackMemo.set(sd, { n: sd.imageIds.length, v, why: why || (mod ? mod + ', no tomo sign' : 'no tomo sign'), mod });
    return v;
  }
  function tomoPanes() { const out = []; for (const el of enabledEls()) { const sd = tomoStack(el); if (sd && tomoIs(el, sd)) out.push({ el, sd }); } return out; }
  // Load and cache events: counts, sizes and times only.
  function tomoHookEvents() {
    if (TOMO.hookedEvents || !cs() || !cs().events || !cs().events.addEventListener) return;
    TOMO.hookedEvents = true;
    const E = cs().EVENTS || {}, S = TOMO.st;
    cs().events.addEventListener(E.IMAGE_LOADED || 'cornerstoneimageloaded', (ev) => {
      const img = ev && ev.detail && ev.detail.image; if (!img) return;
      const now = Date.now(); S.n++; S.bytes += img.sizeInBytes || 0;
      if (S.t.size < 20000) S.t.set(img.imageId, now);
      S.recent.push([now, img.sizeInBytes || 0]); while (S.recent.length && now - S.recent[0][0] > 60000) S.recent.shift();
      // A tomo just started loading: limit its prefetch now, not at the next 1 s tick.
      if (cfg.tomoNearOnly && !TOMO.limited && !TOMO.soon) TOMO.soon = setTimeout(() => { TOMO.soon = 0; try { tomoPrefetchTick(tomoPanes()); } catch (e) {} }, 30);
    });
    cs().events.addEventListener(E.IMAGE_CACHE_PROMISE_REMOVED || 'cornerstoneimagecachepromiseremoved', () => { S.evict++; });
    cs().events.addEventListener(E.IMAGE_CACHE_FULL || 'cornerstoneimagecachefull', () => { S.full++; });
  }
  // Near-only prefetch while a tomo is on screen.
  function tomoPrefetchTick(panes) {
    const sp = tomoCt() && tomoCt().stackPrefetch; if (!sp || !sp.getConfiguration || !sp.setConfiguration) return;
    const want = !!(cfg.enabled && cfg.tomoNearOnly && panes.length);
    if (want === TOMO.limited && (!want || TOMO.limitN === +cfg.tomoNearSlices)) return;
    const conf = sp.getConfiguration() || {};
    if (want) {
      if (!TOMO.limited) TOMO.orig = conf.maxImagesToPrefetch;
      const n = Math.max(2, Math.min(60, Math.round(+cfg.tomoNearSlices || 12)));
      sp.setConfiguration(Object.assign({}, conf, { maxImagesToPrefetch: n }));
      TOMO.limited = true; TOMO.limitN = +cfg.tomoNearSlices;
      // Drop the queued far-away slices now and restart each tomo pane's prefetch around its slice.
      try { const rp = tomoCt().requestPoolManager; if (rp && rp.clearRequestStack) rp.clearRequestStack('prefetch'); } catch (e) {}
      for (const p of panes) { try { const d = tomoCt().getToolState(p.el, 'stackPrefetch'); if (d && d.data && d.data.length) sp.enable(p.el); } catch (e) {} }
      log('tomo: prefetch limited to ±' + n + ' slices');
    } else {
      sp.setConfiguration(Object.assign({}, conf, { maxImagesToPrefetch: TOMO.orig == null ? Infinity : TOMO.orig }));
      TOMO.limited = false;
      for (const el of enabledEls()) { try { const d = tomoCt().getToolState(el, 'stackPrefetch'); if (d && d.data && d.data.length) sp.enable(el); } catch (e) {} }
      log('tomo: prefetch back to OnePacs’s own setting');
    }
  }
  // v3.71.1: OnePacs's slices live in the tab's JavaScript memory (the owner's check: heap 2.9 of
  // 4.1 GB). Past that limit Chrome stalls or kills the tab, so the cache limit is capped at 45%
  // of it (about 1.8 GB on a 4 GB tab), leaving room for OnePacs itself.
  function tomoCacheCapMB() { try { const m = performance.memory; if (m && m.jsHeapSizeLimit) return Math.max(256, Math.floor(m.jsHeapSizeLimit * 0.45 / 1048576)); } catch (e) {} return 2048; }
  function tomoApplyCache() {
    const ic = cs() && cs().imageCache; if (!ic || !ic.setMaximumSizeBytes || !ic.getCacheInfo) return;
    const mb = Math.round(+cfg.tomoCacheMB || 0), cur = ic.getCacheInfo().maximumSizeInBytes;
    if (!(mb > 0 && cfg.enabled)) {   // off: leave OnePacs's limit alone; put it back only if we changed it
      if (TOMO.cacheSet && TOMO.cacheOrig != null && cur === TOMO.cacheSet) { ic.setMaximumSizeBytes(TOMO.cacheOrig); log('image cache limit back to ' + Math.round(TOMO.cacheOrig / 1048576) + ' MB'); }
      TOMO.cacheSet = 0; return;
    }
    const want = Math.min(Math.max(256, mb), tomoCacheCapMB()) * 1048576;
    if (cur === want) return;
    if (!TOMO.cacheSet || cur !== TOMO.cacheSet) TOMO.cacheOrig = cur;   // OnePacs's own (or its later change)
    ic.setMaximumSizeBytes(want); TOMO.cacheSet = want; log('image cache limit ' + Math.round(want / 1048576) + ' MB' + (want < mb * 1048576 ? ' (capped: the browser tab would run out of memory above it)' : ''));
  }
  // The loader's own copy of an image's file (cornerstoneWADOImageLoader dataset cache), by imageId.
  const tomoDsMgr = () => { const L = PAGE.cornerstoneWADOImageLoader; return L && L.wadouri && L.wadouri.dataSetCacheManager; };
  function tomoDsKeys(id) {
    const s = String(id), out = [s];
    const m = /^[a-z][\w+.-]*:(.*)$/i.exec(s); if (m) out.push(m[1]);
    for (const k of out.slice()) { const b = k.replace(/([?&])frame=\d+&?/, '$1').replace(/[?&]$/, ''); if (b !== k) out.push(b); }
    return [...new Set(out)];
  }
  // Free tomo series that left the screen.
  function tomoFreeTick(panes) {
    const now = Date.now();
    for (const p of panes) { const k = p.sd.imageIds[0]; const r = TOMO.seen.get(k) || { ids: p.sd.imageIds }; r.ids = p.sd.imageIds; r.last = now; TOMO.seen.set(k, r); }
    if (!cfg.tomoFreeHidden || !cfg.enabled) return;
    const shown = new Set();
    for (const el of enabledEls()) {
      const sd = tomoStack(el); if (sd) for (const id of sd.imageIds) shown.add(id);
      try { const en = cs().getEnabledElement(el); if (en && en.image) shown.add(en.image.imageId); } catch (e) {}
    }
    const ic = cs().imageCache, mgr = tomoDsMgr();
    let sizes = null;
    for (const [k, r] of TOMO.seen) {
      if (r.ids.some((id) => shown.has(id))) { r.last = now; continue; }
      if (now - r.last < 15000) continue;
      let n = 0, bytes = 0, ds = 0;
      for (const id of r.ids) {
        if (shown.has(id)) continue;
        try { const ce = ic.imageCache && ic.imageCache[id]; if (ce && ce.loaded === false) continue; } catch (e) {}   // v4.14.0: never drop a slice still downloading
        try { const lo = ic.getImageLoadObject(id); if (lo) { if (!sizes) { sizes = new Map(); for (const x of ic.cachedImages || []) sizes.set(x.imageId, x.sizeInBytes || 0); } bytes += sizes.get(id) || 0; ic.removeImageLoadObject(id); n++; } } catch (e) {}
        if (mgr && mgr.isLoaded && mgr.unload) for (const key of tomoDsKeys(id)) { let g = 0; try { while (mgr.isLoaded(key) && g++ < 100) mgr.unload(key); if (g) ds++; } catch (e) {} }
      }
      TOMO.seen.delete(k);
      if (n || ds) { TOMO.freed += n; TOMO.freedMB += bytes / 1048576; TOMO.freedDs += ds; log('tomo: freed ' + n + ' slices (' + Math.round(bytes / 1048576) + ' MB) and ' + ds + ' loader copies of a series no longer on screen'); }
    }
  }
  // v3.72.0: read-ahead in the scroll direction. OnePacs's server sends about 0.7 tomo slices a
  // second, so a symmetric ±N window is outrun when stacking ("Decompressing…"). While near-only
  // is on, each slice change on a tomo pane also asks for the next tomoAhead slices in the
  // direction he is scrolling (2 at a time, nearest first; a new slice change replaces the list).
  const AHEAD = { hooked: new WeakSet(), last: new WeakMap(), dir: new WeakMap(), queue: [], busy: 0, el: null };
  function tomoAheadHook(el) {
    if (AHEAD.hooked.has(el) || !cs()) return;
    AHEAD.hooked.add(el);
    el.addEventListener((cs().EVENTS && cs().EVENTS.NEW_IMAGE) || 'cornerstonenewimage', () => { try { tomoAheadPlan(el); } catch (e) {} });
  }
  function tomoAheadPlan(el) {
    const n = Math.round(+cfg.tomoAhead || 0);
    if (!cfg.enabled || !cfg.tomoNearOnly || n <= 0) return;
    const sd = tomoStack(el); if (!sd || !tomoIs(el, sd)) return;
    const cur = sd.currentImageIdIndex || 0, prev = AHEAD.last.get(el);
    AHEAD.last.set(el, cur);
    if (prev == null || prev === cur) return;
    const dir = cur > prev ? 1 : -1; AHEAD.dir.set(el, dir);
    const ic = cs().imageCache, q = [];
    for (let k = 1; k <= n; k++) { const i = cur + dir * k; if (i < 0 || i >= sd.imageIds.length) break; const id = sd.imageIds[i]; try { if (!ic.getImageLoadObject(id)) q.push(id); } catch (e) {} }
    AHEAD.queue = q; AHEAD.el = el;
    tomoAheadRun();
  }
  // v3.72.2 (owner: "Downloading… 0%" stuck on the slice he jumped to): read-ahead never gets in
  // front of what he is looking at. One request at a time, and none while any tomo pane's shown
  // slice is still loading (the viewer's own request goes first).
  function tomoShownPending() {
    for (const p of tomoPanes()) { try { const id = p.sd.imageIds[p.sd.currentImageIdIndex || 0]; const lo = cs().imageCache.getImageLoadObject(id); const en = cs().getEnabledElement(p.el); if (!lo || !en.image || en.image.imageId !== id) return true; } catch (e) {} }
    return false;
  }
  function tomoAheadRun() {
    if (AHEAD.queue.length && !AHEAD.busy && tomoShownPending()) { clearTimeout(AHEAD.wait); AHEAD.wait = setTimeout(tomoAheadRun, 400); return; }
    while (AHEAD.busy < 1 && AHEAD.queue.length) {
      const id = AHEAD.queue.shift();
      try { if (cs().imageCache.getImageLoadObject(id)) continue; } catch (e) {}
      AHEAD.busy++;
      let p; try { p = lgLoad(id, 'tomo read-ahead', 'bg'); } catch (e) { AHEAD.busy--; continue; }
      if (!p) { AHEAD.busy--; AHEAD.queue = []; break; }   // v4.14.0: held back by the guard
      Promise.resolve(p).catch(() => {}).then(() => { AHEAD.busy--; tomoAheadRun(); });
    }
  }
  function tomoTick() {
    if (!cs() || !tomoCt()) return;
    tomoHookEvents();
    const panes = tomoPanes();
    for (const p of panes) tomoAheadHook(p.el);
    try { tomoPrefetchTick(panes); } catch (e) { log('tomo prefetch: ' + e.message); }
    try { tomoFreeTick(panes); } catch (e) { log('tomo free: ' + e.message); }
  }
  // ⚙ "Copy the tomo memory check": sizes, counts and times only (no names, IDs or dates).
  function tomoCheck() {
    const MB = (b) => (b / 1048576).toFixed(0) + ' MB', c = cs(), ct = tomoCt(), S = TOMO.st;
    const L = ['Tomo memory check, v' + (scriptVersion() || '?') + ', ' + ((Date.now() - S.since) / 60000).toFixed(1) + ' min since the page opened'];
    L.push('settings: near-only ' + (cfg.tomoNearOnly ? 'ON ±' + cfg.tomoNearSlices + ' +' + (+cfg.tomoAhead || 0) + ' ahead' : 'off') + ', free hidden ' + (cfg.tomoFreeHidden ? 'ON' : 'off') + ', cache limit ' + (+cfg.tomoCacheMB ? cfg.tomoCacheMB + ' MB' : 'OnePacs’s own'));
    try { const m = performance.memory; if (m) L.push('tab memory (JS heap) ' + MB(m.usedJSHeapSize) + ' used of ' + MB(m.totalJSHeapSize) + ', hard limit ' + MB(m.jsHeapSizeLimit) + (m.usedJSHeapSize > 0.8 * m.jsHeapSizeLimit ? '  << NEAR THE LIMIT: the tab will stall' : '') + '; cache limit cap ' + tomoCacheCapMB() + ' MB'); } catch (e) {}
    L.push('computer: ' + (navigator.deviceMemory ? '≥' + navigator.deviceMemory + ' GB RAM (browser rounds down, max 8)' : 'RAM ?') + ', ' + (navigator.hardwareConcurrency || '?') + ' CPU threads');
    if (!c) { L.push('cornerstone not found'); return L.join('\n'); }
    const ic = c.imageCache;
    try { const i = ic.getCacheInfo(); L.push('image cache: ' + MB(i.cacheSizeInBytes) + ' of ' + MB(i.maximumSizeInBytes) + ' limit (OnePacs’s own ' + (TOMO.cacheOrig == null ? 'not changed' : MB(TOMO.cacheOrig)) + '), ' + i.numberOfImagesCached + ' images'); } catch (e) { L.push('image cache info: ' + e.message); }
    try { const m = tomoDsMgr(); const i = m && m.getInfo && m.getInfo(); if (i) L.push('loader file cache: ' + MB(i.cacheSizeInBytes || 0) + ', ' + i.numberOfDataSetsCached + ' files'); else L.push('loader file cache: not found'); } catch (e) { L.push('loader file cache: ' + e.message); }
    try { const w = PAGE.cornerstoneWADOImageLoader && PAGE.cornerstoneWADOImageLoader.webWorkerManager; const s = w && w.getStatistics && w.getStatistics(); if (s) L.push('decode workers: ' + s.numWebWorkers + ' of max ' + s.maxWebWorkers + ', queued now ' + s.numTasksQueued + ', running ' + s.numTasksExecuting + ', waited ' + Math.round(s.totalTimeDelayedInMS || 0) + ' ms total'); } catch (e) {}
    try { const sp = ct.stackPrefetch.getConfiguration(); L.push('prefetch setting: max ' + sp.maxImagesToPrefetch + ' slices from the shown one, keep other panes’ queue ' + !!sp.preserveExistingPool + (TOMO.limited ? ' (limited by the script; OnePacs’s own ' + TOMO.orig + ')' : '')); } catch (e) {}
    try { const rp = ct.requestPoolManager.getRequestPool(); L.push('waiting requests: ' + Object.keys(rp).map((k) => k + ' ' + rp[k].length).join(', ') + (ct.getMaxSimultaneousRequests ? ', max at once ' + ct.getMaxSimultaneousRequests() : '')); } catch (e) {}
    const recent = S.recent.reduce((a, r) => a + r[1], 0);
    L.push('loaded since page opened: ' + S.n + ' images, ' + MB(S.bytes) + '; last 60 s ' + S.recent.length + ' images, ' + MB(recent) + '; dropped by a full cache ' + S.evict + ', cache-full events ' + S.full);
    L.push('freed by the script: ' + TOMO.freed + ' slices, ' + TOMO.freedMB.toFixed(0) + ' MB, ' + TOMO.freedDs + ' loader copies');
    // What the cache holds: tomo on screen, tomo seen before, everything else.
    let onB = 0, onN = 0, oldB = 0, oldN = 0, othB = 0, othN = 0;
    const tp = tomoPanes(), onIds = new Set(), oldIds = new Set();
    for (const p of tp) p.sd.imageIds.forEach((id) => onIds.add(id));
    for (const r of TOMO.seen.values()) r.ids.forEach((id) => { if (!onIds.has(id)) oldIds.add(id); });
    try { for (const x of ic.cachedImages || []) { const b = x.sizeInBytes || 0; if (onIds.has(x.imageId)) { onB += b; onN++; } else if (oldIds.has(x.imageId)) { oldB += b; oldN++; } else { othB += b; othN++; } } } catch (e) {}
    L.push('cache holds: tomo on screen ' + onN + ' slices ' + MB(onB) + ', tomo off screen ' + oldN + ' ' + MB(oldB) + ', other images ' + othN + ' ' + MB(othB));
    let k = 0;
    for (const el of enabledEls()) {
      const sd = tomoStack(el); let en = null; try { en = c.getEnabledElement(el); } catch (e) {}
      const img = en && en.image; if (!img || !sd || sd.imageIds.length < 2) continue;
      k++; const info = imageInfo(el) || {}, isT = tomoIs(el, sd), ids = sd.imageIds;
      let cached = 0, times = [];
      for (const id of ids) { try { if (ic.getImageLoadObject(id)) cached++; } catch (e) {} const t = S.t.get(id); if (t) times.push(t); }
      times.sort((a, b) => a - b);
      const scheme = String(img.imageId).split(':')[0];
      const colsQ = /[?&]columns=(\d+)/i.exec(String(img.imageId));
      let dsB = 0; try { const m = tomoDsMgr(); for (const key of tomoDsKeys(img.imageId)) { const d = m && m.isLoaded && m.isLoaded(key) && m.get(key); if (d && d.byteArray) { dsB = d.byteArray.length; break; } } } catch (e) {}
      const memo = TOMO.stackMemo.get(sd) || {}, bpp = img.sizeInBytes && img.columns && img.rows ? img.sizeInBytes / (img.columns * img.rows) : 0;
      L.push('pane ' + k + ': ' + (info.modality || memo.mod || tomoModOf(el, sd) || '?') + (isT ? ' TOMO' : ' not tomo') + ' (' + (memo.why || '-') + ')' + (bpp ? ', ' + bpp.toFixed(1) + ' bytes/pixel' + (img.color ? ' color' : '') : '') + ', ' + ids.length + ' images, showing ' + ((sd.currentImageIdIndex || 0) + 1) + ', in cache ' + cached + ', image ' + img.columns + 'x' + img.rows + ' ' + (img.sizeInBytes ? (img.sizeInBytes / 1048576).toFixed(1) + ' MB decoded' : '') + ', loader "' + scheme + '"' + (colsQ ? ', link asks columns=' + colsQ[1] : '') + (dsB ? ', its loader file copy ' + (dsB / 1048576).toFixed(1) + ' MB' : ''));
      if (times.length > 1) L.push('  ' + times.length + ' of its images loaded while watched, first to last ' + ((times[times.length - 1] - times[0]) / 1000).toFixed(1) + ' s (' + (times.length / Math.max(0.1, (times[times.length - 1] - times[0]) / 1000)).toFixed(1) + ' per s)');
      try { const inst = (ohifStudies() || []).flatMap((s0) => (s0.seriesList || []).flatMap((se) => se.instances || [])).find((i) => { const u = i.sopInstanceUid || i.sopInstanceUID; const m = c.metaData.get('sopCommonModule', img.imageId); return m && u && u === (m.sopInstanceUID || m.sopInstanceUid); }); if (inst && inst.urls) L.push('  its links: ' + Object.entries(inst.urls).map(([kk, u]) => kk + ' ' + String(u).split(':')[0] + (/[?&]columns=(\d+)/i.test(String(u)) ? ' columns=' + /[?&]columns=(\d+)/i.exec(String(u))[1] : '') + (/transferSyntax=([\d.]+)/i.test(String(u)) ? ' ts=' + /transferSyntax=([\d.]+)/i.exec(String(u))[1] : '')).join(' | ') + (inst.numberOfFrames || inst.numFrames ? ', frames ' + (inst.numberOfFrames || inst.numFrames) : '')); } catch (e) {}
      if (isT) { try { L.push('  ' + tomoImgAnatomy(img)); } catch (e) {} for (const x of tomoNetLines(ids)) L.push(x); }
      try { const ts = c.metaData.get('transferSyntax', img.imageId) || (img.data && img.data.string && img.data.string('x00020010')); if (ts) L.push('  transfer syntax ' + (ts.transferSyntaxUID || ts)); } catch (e) {}
    }
    if (!k) L.push('no image panes with a stack');
    for (const x of tomoDomLines()) L.push(x);
    if (TOMO.heap && TOMO.heap.length) { const t0 = TOMO.heap[0][0], step = Math.max(1, Math.ceil(TOMO.heap.length / 12)); L.push('heap over time (s: heap MB / images loaded / their MB): ' + TOMO.heap.filter((_, i) => i % step === 0 || i === TOMO.heap.length - 1).map((h) => Math.round((h[0] - t0) / 1000) + 's ' + h[1] + '/' + h[2] + '/' + h[3]).join(', ')); }
    L.push('Send this with: how long the tomo took to show and to scroll freely, and how many tomo panes were open.');
    return L.join('\n');
  }
  // v3.71.2: where the tab's memory goes. the owner's v3.71.1 check: heap 5.4 GB with only 472 MB
  // in the image cache, so something besides the cache holds it. These pieces tell what.
  function tomoHeapMB() { try { const m = performance.memory; return m ? m.usedJSHeapSize / 1048576 : NaN; } catch (e) { return NaN; } }
  const tomoMed = (a) => { if (!a.length) return NaN; const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
  // Download timing of the slices on screen (browser resource timing: sizes and ms only).
  function tomoNetLines(ids) {
    const want = new Set(ids.map(String)), E = [];
    try { for (const e of performance.getEntriesByType('resource')) if (want.has(e.name)) E.push(e); } catch (e) {}
    if (!E.length) return ['  downloads: none matched in the browser’s timing list (' + (() => { try { return performance.getEntriesByType('resource').length; } catch (e) { return '?'; } })() + ' entries)'];
    const kb = E.map((e) => (e.encodedBodySize || e.transferSize || 0) / 1024).filter((x) => x > 0);
    const dkb = E.map((e) => (e.decodedBodySize || 0) / 1024).filter((x) => x > 0);
    const wait = E.map((e) => e.responseStart - (e.requestStart || e.startTime)).filter((x) => x >= 0);
    const dl = E.map((e) => e.responseEnd - e.responseStart).filter((x) => x >= 0);
    const queue = E.map((e) => (e.requestStart || e.startTime) - e.startTime).filter((x) => x >= 0);
    const types = [...new Set(E.map((e) => e.contentType || '').filter(Boolean))].join(',');
    const proto = [...new Set(E.map((e) => e.nextHopProtocol || '').filter(Boolean))].join(',');
    return ['  downloads: ' + E.length + ' slices, each ' + tomoMed(kb).toFixed(0) + ' KB on the wire' + (dkb.length ? ' (' + tomoMed(dkb).toFixed(0) + ' KB unpacked)' : '') + (types ? ', type ' + types : '') + (proto ? ', ' + proto : '') +
      '; server wait ' + tomoMed(wait).toFixed(0) + ' ms, download ' + tomoMed(dl).toFixed(0) + ' ms, queued in browser ' + tomoMed(queue).toFixed(0) + ' ms (medians)'];
  }
  // What one decoded slice object holds besides its reported size.
  function tomoImgAnatomy(img) {
    const parts = [];
    for (const k of Object.keys(img)) {
      let v; try { v = img[k]; } catch (e) { continue; }
      if (!v || typeof v !== 'object') continue;
      if (ArrayBuffer.isView(v)) parts.push(k + ' ' + v.constructor.name + ' ' + (v.byteLength / 1048576).toFixed(1) + ' MB');
      else if (v instanceof ArrayBuffer) parts.push(k + ' ArrayBuffer ' + (v.byteLength / 1048576).toFixed(1) + ' MB');
      else if (v.tagName === 'CANVAS' || (typeof OffscreenCanvas !== 'undefined' && v instanceof OffscreenCanvas)) parts.push(k + ' canvas ' + v.width + 'x' + v.height);
      else if (v.tagName === 'IMG' || (typeof ImageBitmap !== 'undefined' && v instanceof ImageBitmap)) parts.push(k + ' picture ' + (v.naturalWidth || v.width) + 'x' + (v.naturalHeight || v.height));
      else if (v.byteArray) parts.push(k + ' DICOM file ' + (v.byteArray.length / 1048576).toFixed(1) + ' MB');
    }
    const fns = ['getPixelData', 'getCanvas', 'getImage'].filter((f) => typeof img[f] === 'function');
    return 'slice object: ' + (parts.join(', ') || 'no big buffers kept on it') + (fns.length ? '; has ' + fns.join(', ') : '');
  }
  function tomoDomLines() {
    const L = [];
    for (const [name, d] of [['viewer', document], ['series window', (() => { try { return swDoc(); } catch (e) { return null; } })()]]) {
      if (!d) continue;
      let n = 0, px = 0, big = 0; for (const c of d.querySelectorAll('canvas')) { n++; const a = c.width * c.height; px += a; if (a > 2e6) big++; }
      const imgs = d.querySelectorAll('img').length;
      L.push(name + ': ' + n + ' canvases, ' + (px * 4 / 1048576).toFixed(0) + ' MB of canvas pixels' + (big ? ' (' + big + ' over 2 MP)' : '') + ', ' + imgs + ' img tags');
    }
    let op = 'none'; try { if (window.opener) { op = 'open'; try { void window.opener.location.href; op += ', same site (shares this memory)'; } catch (e) { op += ', other site'; } } } catch (e) {}
    L.push('window that opened the viewer: ' + op);
    return L;
  }
  // ⚙ "Free images and measure": drop every cached image not on screen, wait, report the heap.
  async function tomoFreeTest() {
    const c = cs(); if (!c) return 'cornerstone not found';
    const before = tomoHeapMB(), ic = c.imageCache, keep = new Set();
    for (const el of enabledEls()) { try { const en = c.getEnabledElement(el); if (en && en.image) keep.add(en.image.imageId); } catch (e) {} }
    let n = 0, mb = 0; const mgr = tomoDsMgr(); let ds = 0;
    for (const x of (ic.cachedImages || []).slice()) { if (keep.has(x.imageId)) continue; mb += (x.sizeInBytes || 0) / 1048576; try { ic.removeImageLoadObject(x.imageId); n++; } catch (e) {} if (mgr && mgr.isLoaded) for (const k of tomoDsKeys(x.imageId)) { let g = 0; try { while (mgr.isLoaded(k) && g++ < 100) mgr.unload(k); if (g) ds++; } catch (e) {} } }
    const samples = [];
    for (let i = 0; i < 5; i++) { await sleep(2000); samples.push(tomoHeapMB().toFixed(0)); }
    const after = tomoHeapMB();
    return 'Free-and-measure test, v' + (scriptVersion() || '?') + ': removed ' + n + ' cached images (' + mb.toFixed(0) + ' MB by their own count) and ' + ds + ' loader files; kept ' + keep.size + ' on screen.\n' +
      'heap before ' + before.toFixed(0) + ' MB, every 2 s after: ' + samples.join(', ') + ' MB; change ' + (after - before).toFixed(0) + ' MB.\n' +
      'If the heap fell by much more than ' + mb.toFixed(0) + ' MB, each slice costs more memory than it reports. If it hardly fell, the memory is held outside the image cache.';
  }
  function activateTomo() {
    try { performance.setResourceTimingBufferSize(4000); } catch (e) {}   // v3.71.2: keep slice download timings (default keeps 250)
    TOMO.heap = []; const hs = () => { const h = tomoHeapMB(); if (isFinite(h)) { TOMO.heap.push([Date.now(), Math.round(h), TOMO.st.n, Math.round(TOMO.st.bytes / 1048576)]); if (TOMO.heap.length > 90) TOMO.heap.shift(); } };
    hs(); every(10000, 'tomo heap log', hs, true);
    every(1000, 'tomo memory', tomoTick);
    try { tomoApplyCache(); } catch (e) {}
    every(5000, 'tomo cache limit', () => { try { tomoApplyCache(); } catch (e) {} }, true);
    try { PAGE.__panRevertTomoCheck = () => { const t = tomoCheck(); console.log(t); return t; }; PAGE.__panRevertTomoFreeTest = async () => { const t = await tomoFreeTest(); console.log(t); return t; }; } catch (e) {}
  }

  // --- v3.44: studies open with ONLY the current exam ----------------------------
  // When a study opens, CT and MR get a 2x2 and every other modality a 1x2 (both set
  // in ⚙ > Layout), and every pane is filled with the current study's own series in
  // the series window's order (Align views / the radiologist's drag order), so no
  // prior is hung until the radiologist picks one. Paperwork (dose sheets, scanned
  // documents, SR/KO/PR) is skipped. Panes left over when the current study has
  // fewer series than panes are emptied (cfg.openExtraPanes) when OHIF allows it.
  // It runs once per study and stops as soon as the radiologist clicks or types.
  const OPEN_BIG_MODS = /^(CT|MR|PT|NM)$/;   // cross-sectional: the 2x2 group (PET-CT and NM follow CT)
  let openWhy = 'not run yet', openHref = '', openUserAt = 0, openSince = 0;
  function openDsAttr(ds, k) { try { return typeof ds.getAttribute === 'function' ? ds.getAttribute(k) : ds[k]; } catch (e) { return ds && ds[k]; } }
  function openCurrentStudy() {
    priorMemo.t = 0; refreshPriorMemo();
    const all = ohifStudies();
    return all.find((s) => String(s.studyInstanceUid || '') === priorMemo.curUid) || all[0] || null;
  }
  function openSetsOf(st) {
    let sets = null;
    try { sets = typeof st.getDisplaySets === 'function' ? st.getDisplaySets() : st.displaySets; } catch (e) {}
    return Array.isArray(sets) ? sets : [];
  }
  function openIsPaperwork(ds) {
    const mod = String(openDsAttr(ds, 'modality') || openDsAttr(ds, 'Modality') || '').toUpperCase();
    const desc = String(openDsAttr(ds, 'seriesDescription') || openDsAttr(ds, 'SeriesDescription') || '');
    if (/^(SR|DOC|KO|PR|SEG|RTSTRUCT)$/.test(mod)) return true;
    if (SW_DOC_RE.test(desc) || /^\s*other\s*$/i.test(desc)) return true;
    const n = Number(openDsAttr(ds, 'numImageFrames') || (ds.images && ds.images.length) || 1);
    return mod === 'OT' && n <= 1 && !viewOf(desc);
  }
  function openModsOf(st, sets) {
    const out = new Set();
    for (const ds of sets) { const m = String(openDsAttr(ds, 'modality') || '').toUpperCase(); if (m) out.add(m); }
    String(st.modalities || st.modalitiesInStudy || '').toUpperCase().split(/[^A-Z]+/).forEach((m) => m && out.add(m));
    if (!out.size) { try { const c = (swStudies() || []).find((s) => s.current); if (c) c.mod.split(/[^A-Z]+/).forEach((m) => m && out.add(m)); } catch (e) {} }
    return out;
  }
  // The current study's image series in the series window's order when its row is listed there.
  function openOrdered(sets, seen) {
    const real = sets.filter((ds) => !openIsPaperwork(ds));
    try {
      const cur = (swStudies() || []).find((s) => s.current);
      if (cur && cur.series.length) {
        const idsOf = (ds) => [openDsAttr(ds, 'displaySetInstanceUid'), openDsAttr(ds, 'displaySetInstanceUID'), openDsAttr(ds, 'seriesInstanceUid'), openDsAttr(ds, 'seriesInstanceUID'), ds.uid].filter(Boolean).map(String);
        const ents = swOrdered(cur);
        const order = ents.map((x) => entryIds(x));
        const pos = (ds) => { const ids = idsOf(ds); const i = order.findIndex((o) => o.some((v) => ids.includes(v))); if (seen && i >= 0) seen.set(ds, { x: ents[i], mod: cur.mod }); return i < 0 ? 999 : i; };
        return real.map((ds, k) => [ds, k]).sort((a, b) => pos(a[0]) - pos(b[0]) || a[1] - b[1]).map((a) => a[0]);
      }
    } catch (e) {}
    // Series window not listing the current study: keep OnePacs's order, but scouts go last.
    const scout = (ds) => (SW_SCOUT_RE.test(String(openDsAttr(ds, 'seriesDescription') || '')) ? 1 : 0);
    return real.map((ds, k) => [ds, k]).sort((a, b) => scout(a[0]) - scout(b[0]) || a[1] - b[1]).map((a) => a[0]);
  }
  // v3.92: the group of an OHIF display set (axial, sagittal…). The series window's own
  // reading (tags + name) when the series is listed there, else from the name.
  function hpGroupOf(ds, mods, seen) {
    const hit = seen && seen.get(ds);
    if (hit) { try { const g = swGroupInfo(hit.x, hit.mod || [...mods].join('/')).g; if (g) return g; } catch (e) {} }
    const desc = String(openDsAttr(ds, 'seriesDescription') || openDsAttr(ds, 'SeriesDescription') || '');
    const mod = String(openDsAttr(ds, 'modality') || openDsAttr(ds, 'Modality') || '').toUpperCase() || [...mods].find((m) => /^(CT|MR|PT|NM)$/.test(m)) || '';
    if (SW_SCOUT_RE.test(desc) || viewOf(desc) === 'SCOUT') return 'SCOUT';
    if (SW_MIP_RE.test(desc)) return 'MISC';
    if ((!mod || mod === 'CT') && SW_LUNG_RE.test(desc) && !/(^|[^A-Z])(BONE|BONES|OSSEOUS)([^A-Z]|$)/i.test(desc)) return 'LUNG';
    const pn = swPlaneName(desc); if (pn) return pn;
    if (mod === 'CT' && !SW_GENERIC_RE.test(desc)) return 'AX';
    return 'MISC';
  }
  // The study's description and body part, for rule words.
  function hpStudyText(st, sets) {
    const bits = [openDsAttr(st, 'studyDescription'), openDsAttr(st, 'StudyDescription'), openDsAttr(st, 'bodyPartExamined'), openDsAttr(st, 'BodyPartExamined')];
    for (const ds of (sets || []).slice(0, 40)) bits.push(openDsAttr(ds, 'bodyPartExamined'), openDsAttr(ds, 'BodyPartExamined'));
    try { const c = (swStudies() || []).find((s) => s.current); if (c) bits.push(c.desc); } catch (e) {}
    return bits.filter((b) => b && typeof b !== 'object').map(String).join(' | ').toLowerCase();
  }
  function openLayoutFor(mods) {
    const big = [...mods].some((m) => OPEN_BIG_MODS.test(m));
    return { key: big ? cfg.openLayoutCtMr : cfg.openLayoutOther, big };
  }
  function openClearPane(lm, i) {
    // OHIF v1 shows an empty pane when its viewportData has no display set.
    try {
      const vd = lm.viewportData && lm.viewportData[i];
      if (!vd || !vd.displaySetInstanceUid) return true;
      lm.viewportData[i] = { viewportIndex: i };
      lm.updateViewports();
      return true;
    } catch (e) { log('open: could not empty pane ' + (i + 1) + ': ' + e.message); return false; }
  }
  async function openApply(why) {
    if (cfg.openCurrentOnly === false) { openWhy = 'off in ⚙'; return openWhy; }
    const t0 = Date.now();
    // Wait for OnePacs to load the study, hang its panes and list its series.
    const st = await waitFor(() => { const s = openCurrentStudy(); return s && openSetsOf(s).length && swPanes().length && enabledEls().some((el) => imageIdOf(el)) ? s : null; }, 20000, 250);
    if (!st) { openWhy = 'study did not finish loading in 20 s'; log('open: ' + openWhy); return openWhy; }
    await sleep(700);   // let OnePacs finish its own hanging first
    if (openUserAt > openSince) { openWhy = 'skipped: the radiologist was already working'; return openWhy; }
    const sets = openSetsOf(st);
    const mods = openModsOf(st, sets);
    const rule = hpMatch(mods, hpStudyText(st, sets));   // v3.92: hanging protocol rules
    const L = rule.lay === 'off' ? null : hpLay(rule.lay);
    if (L) await swSetLayout(L.rows, L.cols, L.split, false);
    if (openUserAt > openSince) { openWhy = 'stopped after the layout: the radiologist started working'; return openWhy; }
    const O = pkg('OHIF'); const lm = O && O.viewerbase && O.viewerbase.layoutManager;
    const seen = new Map();
    const list = openOrdered(sets, seen);
    const panes = swPanes();
    const grp = new Map();
    const groupOf = (d) => { if (!grp.has(d)) grp.set(d, hpGroupOf(d, mods, seen)); return grp.get(d); };
    const plan = hpAssign(rule, list, panes.length, groupOf, (d) => openDsAttr(d, 'seriesDescription') || openDsAttr(d, 'SeriesDescription'));
    if (!lm || typeof lm.rerenderViewportWithNewDisplaySet !== 'function') { openWhy = 'rule \u201c' + rule.name + '\u201d: layout ' + rule.lay + ' set; OnePacs’s pane loader was not found, panes left as hung'; log('open: ' + openWhy); return openWhy; }
    const curUid = String(st.studyInstanceUid || '');
    let loaded = 0, cleared = 0;
    for (let i = 0; i < panes.length; i++) {
      if (openUserAt > openSince) break;
      const ds = plan[i];
      const vd = lm.viewportData && lm.viewportData[i];
      if (ds === null) {   // v3.92: the rule leaves this pane empty
        if (vd && vd.displaySetInstanceUid && openClearPane(lm, i)) cleared++;
      } else if (ds) {
        const want = String(openDsAttr(ds, 'displaySetInstanceUid') || '');
        if (vd && want && String(vd.displaySetInstanceUid) === want) { loaded++; continue; }
        try { if (!lgSwap(lm, i, ds, 'open defaults', 'auto')) { openWhy = 'stopped: image-load guard'; break; } loaded++; } catch (e) { log('open: pane ' + (i + 1) + ': ' + e.message); }
        await sleep(60);
      } else if (vd && vd.studyInstanceUid && curUid && String(vd.studyInstanceUid) !== curUid) {
        // A prior is still in this pane and the current study has no more series.
        if (cfg.openExtraPanes === 'repeat' && list.length) { try { if (lgSwap(lm, i, list[i % list.length], 'open defaults', 'auto')) loaded++; } catch (e) {} }
        else if (cfg.openExtraPanes !== 'keep' && openClearPane(lm, i)) cleared++;
      }
    }
    try { swCurMemo.t = 0; } catch (e) {}
    setTimeout(() => { try { refreshPanes(); swMapRender(true); } catch (e) {} }, 400);
    openWhy = (why || 'open') + ': ' + [...mods].join('/') + ' -> rule \u201c' + rule.name + '\u201d, ' + (L ? rule.lay : 'layout left alone') + ', ' + loaded + ' pane(s) current' + (cleared ? ', ' + cleared + ' emptied' : '') + ', ' + list.length + ' image series (' + (sets.length - list.length) + ' paperwork skipped), ' + (Date.now() - t0) + ' ms';
    log('open: ' + openWhy);
    return openWhy;
  }
  function openDefaultsStart() {
    const mark = () => { openUserAt = Date.now(); };
    // Only real input counts (synthetic events from this script have isTrusted false).
    for (const t of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(t, (e) => { if (e.isTrusted) mark(); }, { capture: true, passive: true });
    const check = () => {
      if (location.href === openHref) return;
      openHref = location.href; openSince = Date.now();
      openApply('study opened');
    };
    check();
    every(1500, 'open defaults (new study)', check, true);
    try { PAGE.__panRevertOpenDiag = () => openWhy; PAGE.__panRevertOpenNow = () => { openSince = Date.now(); return openApply('by hand'); }; } catch (e) {}
  }

  // Start (after everything above is defined).
  if (onViewerPage()) activate();
  if (active) try { openDefaultsStart(); } catch (e) { log('open defaults: ' + e.message); }
  else menu('Not the viewer page (inactive)', togglePanel);

  // Always logged (F12 → Console, filter "Pan-revert") to help troubleshooting.
  console.log('[Pan-revert] v' + SCRIPT_VERSION + ' loaded' + frameTag + ' — ' + (active ? 'ACTIVE (viewer page). Setup panel: Ctrl+Alt+Shift+P, or type  dispatchEvent(new Event(\'pan-revert-setup\'))' : 'inactive (not the viewer page: ' + location.host + location.pathname.replace(/[^/]{6,}/g, '*') + ')'));
})();
