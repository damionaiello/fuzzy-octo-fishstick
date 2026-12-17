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
