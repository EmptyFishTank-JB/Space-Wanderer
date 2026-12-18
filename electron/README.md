# Desktop build (Electron)

See the repo README, "Desktop build (Electron)", and `docs/TODO.md`, "Shipping on Steam".

## Packaging

`cd electron && npm install && npm run dist:linux` (also `dist:win`, `dist:mac`; unsigned, `dir` targets, output in `electron/dist/`, ignored by git).
`build-files.mjs` lists what the game loads (`precache-manifest.js` minus `dev/` and `proposals/`, plus the lazily fetched assets: `assets/props/trackside/`,
the harbor-run course, the tube track) and `--stage` copies it to `electron/stage/game/`, which electron-builder packs as `resources/game` (`main.js` serves that when packaged).
Run `node tools/sw-manifest.mjs` first if the game's files changed. `SW_DEV_PAGES=1` also carries `dev/` (the DEVELOPER menu's pages are otherwise absent from a packaged build).
Check a build headless: `SW_SOFTWARE_GL=1 xvfb-run -a ./electron/dist/linux-unpacked/space-wanderer --no-sandbox --screenshot=out.png` (picture: `docs/electron/packaged.png`).
