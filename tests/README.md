# Mock checks for the OnePacs helper script

These run the userscript against stand-in viewer and reporting-window pages inside a headless
Chrome and check its behavior. **Run them before every release.** A release goes to `main` only
when the total line shows 0 fail.

## Run

```
node tests/run-all.cjs
```

That tests the release file at the repository root. To test another copy, or one group only:

```
node tests/run-all.cjs path/to/onepacs-length-to-pan.user.js
node tests/run-all.cjs path/to/onepacs-length-to-pan.user.js review
node tests/run-all.cjs path/to/onepacs-length-to-pan.user.js cobb
```

It prints one line per suite and a total, and exits with 1 if anything failed. A full run takes
about 6 minutes. After a failure, fix it and re-run only the suite that failed:

```
node tests/review/t4-viewer.cjs path/to/script            # review suites take the script as an argument
SCRIPT=path/to/script node tests/cobb/t-keys.js          # cobb suites take it from SCRIPT
```

`t4-viewer.cjs` and `t7-geom-popout.cjs` also take a test-name prefix as a second argument
(for example `T9`) to run a single group of checks.

Needs: Node 18 or newer, and Playwright with its Chromium already on the machine
(`require('playwright')` must resolve; it is not installed from here). The `cobb` group loads the
real cornerstone and jQuery; the first run installs them into `tests/node_modules` with `npm ci`.
The `cobb` suites also save a few screenshots of the mock viewer into a `shots/` folder where they
are run from; it is ignored by git.

## What is covered

`review/` (188 checks): a hand-built fake viewer and a fake reporting window on the real host names.

| Suite | Checks | Covers |
|---|---|---|
| `smoke.cjs` | 4 | The script loads without errors on the reporting window and on a bare viewer page |
| `smoke-viewer.cjs` | 5 | Study list read, four panes found, the series window opens and draws |
| `t1-compare.cjs` | 16 | Comparison toggle: a prior is ticked only in the report of the study being read, in each of two reports for one patient, once per study per report, and not again after it is unticked by hand |
| `t2-report-settings.cjs` | 14 | Reporting window follows switches changed in the viewer; its place is saved only after a move by hand, and only in a popup |
| `t4-viewer.cjs` | 33 | Key boxes, Reset, backup export and import with the one-time moves, W/L sync during a long drag, tool-key guard |
| `t7-geom-popout.cjs` | 27 | Viewer size memory, series-window drags that lose their mouse release, pane colors when the side list is unreadable |
| `t12-cleanup.cjs` | 16 | The settings panel opens by key, by event and from the Tampermonkey menu; all ten pages draw; an unknown site stays inactive until the user says "this page is the viewer"; saved pan steps and label still load; the removed old button list, step recorder and test hook are gone from the release file |
| `t13-settings.cjs` | 19 | Two windows saving settings no longer undo each other's changes (also inside key lists, removals kept, Reset still resets all); a window picks up other windows' changes by itself; the version shows without GM_info; "copied" only when the copy worked; the comparison toggle goes by OnePacs's study id when the grid's records can be read |
| `t14-speed.cjs` | 11 | The viewer's jobs share one clock, keep running, can be stopped, two slow jobs don't starve each other, and jobs slow down after a minute without mouse or keyboard and wake on the first touch (this suite takes about 90 s) |
| `t15-ring.cjs` | 9 | The right-click ring marks the right-button tool with an orange R (on the ring and in More), and a ring pick, left or right click, still sets the left button (the mouse-button menu sets the right one) |
| `t16-popout-narrow.cjs` | 28 | The series pop-out fits any width (1100 down to 200 px): nothing runs off the right edge, the layout buttons move off the map's sides when narrow and come back when wide, and below 560 px the study list sits above the cards |
| `t17-monitor-fill.cjs` | 50 | With the viewer over two monitors, a double-click fills only the monitor under the mouse (edge between or inside a column, both monitors at once, back on a second double-click, re-fitted after a window resize, let go when OnePacs redraws its layout, with the split layout on); one monitor or the setting off leaves OnePacs's own double-click alone; works without the monitor permission |
| `t18-popout-keys.cjs` | 6 | OnePacs shortcut letters pressed while the series pop-out has the keyboard go to the viewer once; other keys and Page Up/Down keep their pop-out meaning; counted in the key check |
| `t27-native-step.cjs` | 8 | Page Up/Down on the current study with Align views on: the pane steps in the series window's order and OnePacs's own Next/Previous Series does not step it too (its command is skipped, its keyup is kept from it, and a pane it moves anyway is put back); OnePacs's own order when the setting is off; a 2-image CT page with no plane word sorts with the paperwork |
| `t28-float-viewer.cjs` | 54 | Double-click on a series-window thumbnail opens that series in a floating viewer window (switch off by default): a single click still loads into the selected pane after the double-click wait; the window names study, date and series, draws with the image's W/L, wheel/arrow/End step, left drag changes W/L, the viewer's panes are untouched, the next double-click reuses the window, Esc closes, place and size remembered. Also (v4.20.0): left and right buttons follow the toolbar of the viewer, two-button drags, Reverse zoom, Flip scroll, OnePacs W/L preset keys (read without touching the pane in the viewer), the right-click ring (same tools in the same places as in the viewer, measuring tools gray), Free rotate, the mouse-button list, tool keys, wheel steps one-image series |
| `t30-add-comparison.cjs` | 17 | "Add as comparison" in the prior impression box (series-window list hover and the pane box): switches that prior's Study History comparison toggle ON in the open reporting window (with the automatic toggle off), shows ✓ Comparison when it is already on, never switches it off, explains when the prior is not in Study History or no reporting window answers, and goes away with its setting |
| `t35-load-guard.cjs` | 19 | Image-load guard and download watch (v4.14.0): loads and pane swaps the script starts on its own stop past the per-minute limits while by-hand ones go; the watch counts image downloads cut off (XHR, fetch, websocket under 1 s) and tells the script's from the viewer's; 40 cut off in a minute pauses the script's extra loading for 3 minutes, saves the minute (numbers only) and shows it in the slowdown check; fetch and WebSocket keep working |
| `t42-link-study.cjs` | 26 | Linking a study on the report from the series window (v4.19.0): the 🔗 panel presses OnePacs's Link Study icon for that study UID once, repeats OnePacs's warning with its own buttons and never answers it, passes on only the picked button while the same warning is showing, leaves warnings with boxes to the reporting window, never unlinks, refuses another study's report, presses once with two windows on one report; says when the exam is already reported (OnePacs grays the icon out) and presses nothing; the switch off keeps the color-only 🔗 |
| `t40-auto-hung-prior.cjs` | 14 | A prior OnePacs hung by itself, or one only hovered or selected, is not ticked as a comparison; loading, scrolling (Link included), dragging on or double-clicking a prior ticks that one, never its same-time twin; the setting brings back "every prior on screen" |
| `t43-window-order.cjs` | 6 | Page Up/Down always goes to the neighboring card of the series window, also when the images' tags arrive after the window was drawn (the window then sorts itself again); a CT reformat whose first image is a reference picture in another plane keeps its own plane |
| `t45-series-arrows.cjs` | 31 | Series arrows inside the right edge of every pane (v4.23.0): up/down step that pane in the Page Up/Down order and select it, a stepped prior counts as used, they stay off the text and side letter but hold still under the pointer, drags that start on the image pass through, the wheel reaches the pane (reversed series and Shift + wheel too), and the setting removes them. Also (v4.27.0): the size sliders for the arrows, the History button and box, and the Impression box |
| `t46-behind-windows.cjs` | 16 | Documents, dialogs and menus open in front of the script's buttons on the panes; the buttons come back in front of the images when they close (v4.24.2). `SHOT=/path/prefix` saves pictures |
| `t49-fetched-date.cjs` | 18 | A prior fetched from Study History, which OnePacs hands over without a date, shows its date and time under the study description (v4.26.1); no row and no date in the image: nothing shown |
| `t50-size-bead.cjs` | 23 | The sizing bead at the corner of the History and Impression buttons (v4.28.0): shows only while the pointer is on the button, dragging it resizes that button on every pane between 60% and 180%, saves the same setting as the slider in the settings (each follows the other), and the viewer never sees the drag |
| `t51-float-link.cjs` | 46 | The floating viewer scrolls together with the panes (v4.29.0) while OnePacs's Link or its own Link button is on, both ways, by position in the patient; same exam = same place, another exam = the images on screen at linking stay matched; other planes and images without positions are left alone. A prior opened there is ticked as a comparison once, the current exam never. Also (v4.30.2): linked at once for a series the viewer has no positions for (axial and coronal), and W/L copied both ways while linked |
| `t53-arrows-top.cjs` | 15 | The series arrows at the top of every pane, left and right of center (v4.31.0, a setting; the right side is the default): off the text and the image's own top letters, the size slider works there too, the same steps, and switching back restores the side arrows exactly |
| `t55-settings-cards.cjs` | 45 | The settings panel's pages as cards: every setting still has a place and none sits in "Other settings"; cards open, fold and remember it; a card's switch turns its feature on and off and dims what depends on it; "More options"; search and "Changed only" still list plain rows and a result's heading opens its card; settings saved by an older version load unchanged and the backup file keeps them; long help folds to three lines |
| `t56-deep-dive.cjs` | 25 | Fixes from the Dec 24 code review (v4.34.0): a report-only study is not tied to one of two same-named exams of one day, and the box says how a report was matched; an addendum keeps its own text; hanging rule words fit whole words or a word's start; side and orientation letters in the floating viewer follow flips and turns; a tampered color in a settings file is refused; a step asked for while a series loads waits and runs; shortcut memory per OnePacs user; PET g/ml images of another SUV type are refused; a saved thumbnail order goes by the study's id. |
| `t57-per-user.cjs` | 19 | Settings per OnePacs user (v4.35.0): a first sign-in copies the PC's settings; changes, Reset and the remembered viewer place stay with one person, also with two viewers open; an unrecognized user gets the shared settings; a user recognized late is changed over to; the reporting window follows the last viewer's user; no user id or token is stored |
| `t58-settings-fixes.cjs` | 51 | Settings menu review (v4.36.0): a click right after typing is not lost; the menu keeps its size at the screen edge and remembers its place; a plain-letter menu key is left alone in text boxes; Reset keeps what was learned and saves a backup first; Import checks each value and names what it skipped; Reset and Import run each setting's apply step; rows shown twice follow each other; odd drop-down values; number boxes; the open menu follows another window; dimmed rows in lists; undo for a deleted hanging rule |

`cobb/` (103 checks): a mock viewer with the real cornerstone, a copy of the viewer's hotkey manager and a fake preferences server.

| Suite | Checks | Covers |
|---|---|---|
| `t-start.js` | 11 | The user's own OnePacs shortcut list is read at start; script keys follow it |
| `t-keys.js` | 35 | Two-way shortcut sync: keys set twice, saving through the viewer's own store, rejected saves put back, keys OnePacs cannot use |
| `t-cobb.js` | 23 | Cobb angle: drawing by drag and by clicks, chaining, moving ends, the angle shown, delete, Esc |
| `t-rclick.js` | 7 | Right click near a Cobb line, its dashed lines or its number offers "Delete Cobb angle" |
| `t-rclick2.js` | 2 | Right click while a line still follows the mouse drops that line instead of opening the ring |
| `t-ellipse.js` | 13 | Ellipse (and any tool ticked under "go back") returns to the default tool after one drag or two clicks, however it was picked; never noted as the default; Length still returns; unticked it stays |
| `t-alltools.js` | 24 | The "every measuring tool and Free rotate go back" switch: Rectangle, Ellipse, Length after a drag; Angle only after its closing click (or third click); Probe after one click; Polygon when closed on its first point; Cobb after its pair; Free rotate after one turn; with the switch off Angle and Free rotate stay |
| `t-aim.js` | 13 | With the pane frame on (15 px fading, 3 px plain) a measurement is drawn exactly under the cursor, and a right click on or near the drawn line reaches it; with the frame off the pane is left alone |
| `t-series-change.js` | 15 | Smooth series changes (v4.25.1): a pane OnePacs rebuilds has its frame, age, date and hidden history line in every painted frame and the image keeps one size, also with quick steps, a prior and a new layout; scrolling slices starts none of this work; switched off, the timed checks do it as before |
| `t-firstpress.js` | 25 | OnePacs shortcuts work on the first press: an image click takes the keyboard back from a checkbox, dropdown, slider, text box or ⚙ panel button; a letter key on a non-text control still reaches OnePacs; typing in a text box is untouched; a tool key right after a measurement is not undone by the switch back; the setting turns it all off |

## What it is not

- The pages are mocks built from the project notes. A pass shows the script's logic is right. It
  does not show that the real OnePacs pages look the way the notes say, so a feature still needs a
  look on a test study in the real viewer.
- Not covered at all: most of the right-click ring (only its L/R marks and which button a pick sets are), mouse chords, Length to default tool, PET SUV,
  CAD marks, tomo loading, Auto W/L, the impression box, hanging on open, Page Up/Down stepping.
  Add a suite when one of those is changed.

## How the tests reach inside the script

The release file has no test hook. `review/harness.cjs` adds one line to its own in-memory copy of
the script, just before the final "loaded" log line, that hands the tests the script's internals by
name (`withHook`). Nothing is written to disk, and the file under test is otherwise unmodified.
`cobb/` uses only what the script already exposes on the page (`__panRevertCobb()` and the DOM).

## Adding a check

- `review/harness.cjs` serves the pages (`REPORT_HTML`, `VIEWER_HTML`) and stands in for
  Tampermonkey's storage, menu and `GM_info` (which reports the script's own `@version`).
  `review/viewer-prelude.js` builds the fake viewer: toolbar, side list, panes, a small cornerstone
  and OHIF. A suite opens pages with `newContext(browser, { script, viewerPrelude })`, drives them,
  and records results with `R.check(name, ok, detail)`. `ALT_HOST` is a site the script does not
  know, for checks of the inactive state.
- `cobb/harness.js` opens `cobb/viewer.html` at the real viewer address; `open({ user, cfg })`
  takes a user's OnePacs shortcut list and saved settings. Results go through `check(name, ok)`.
- Add the new suite's file name to the list in `run-all.cjs`.
- Test data must be made up. No patient data, no real names: this repository is public.
