# OnePacs viewer userscript

Release channel for `onepacs-length-to-pan.user.js` (Tampermonkey). Installed copies check
the raw file on `main` for updates; each release bumps `@version`.

Internal use only. Each radiologist validates the tools before diagnostic use.

## Before a release

1. Bump the version in the script's `// @version` line and in its `SCRIPT_VERSION` constant (since v3.88.0 the
   "loaded" log line and the Chrome extension copy take it from there).
2. Run the mock checks: `node tests/run-all.cjs`. The total line must show 0 fail. See
   [tests/README.md](tests/README.md) for what they cover and how to add one.
3. `node --check onepacs-length-to-pan.user.js`.
4. No personal names or patient data anywhere in the repository. It is public.
5. Push to `main`, then open the raw file on `main` and confirm it shows the new version.

The checks run on mock pages. A pass shows the script's logic holds; anything new still needs a
look on a test study in the real viewer.

## OnePacs-safe build

`onepacs-safe.user.js` is a separate script made from the full script for a pilot with OnePacs. It has
its own name ("OnePacs helper (OnePacs-safe build)"), namespace and update address (the raw file
`onepacs-safe.user.js` on `main`), and its own version numbers starting at 1.0.0. Installing it does
not change what installs of the full script receive. Install one of the two, not both.

Taken out of its code entirely (no setting, key, ring chip or menu entry is left): PET volume SUV,
mammography CAD marks (and reading the CAD SR), plain-film Auto W/L, the Cobb angle tool, and the
"Relevant only" body-region study filter. Everything else works as in the full script version it
was made from (`SETTINGS_BASE` in the file).

Checks: `node tests/run-all.cjs onepacs-safe.user.js`. The runner sees the safe build, skips the
three Cobb-only suites, adapts the shortcut and backup checks, and adds `t25-safe-build.cjs`, which
checks that the removed features are gone.
