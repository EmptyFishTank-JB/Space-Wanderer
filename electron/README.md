# Desktop build (Electron)

See the repo README, "Desktop build (Electron)", and `docs/TODO.md`, "Shipping on Steam".

## Packaging

`cd electron && npm install && npm run dist:linux` (also `dist:win`, `dist:mac`; unsigned, `dir` targets, output in `electron/dist/`, ignored by git).
`build-files.mjs` lists what the game loads (`precache-manifest.js` minus `dev/` and `proposals/`, plus the lazily fetched assets: `assets/props/trackside/`,
the harbor-run course, the tube track) and `--stage` copies it to `electron/stage/game/`, which electron-builder packs as `resources/game` (`main.js` serves that when packaged).
Run `node tools/sw-manifest.mjs` first if the game's files changed. `SW_DEV_PAGES=1` also carries `dev/` (the DEVELOPER menu's pages are otherwise absent from a packaged build).
## The ANGLE backend (Windows)

`main.js` picks the ANGLE backend before `app.ready` with `backend.js` (pure logic, tested by `tests/electron-backend.test.mjs`): **OpenGL (`use-angle=gl`) by default**, then `d3d11`, then software, per machine.
It reads `<user data>/gpu-backend.json` (`{ backend, pinned, triedAt, failures, proven, vendor, lastFailure }`) synchronously. A GPU process crash in the first 90 s, a page that cannot make a WebGL2 context
(reported over the preload's `electronAPI.gpu.report`), or the 45 s hang rescue records the backend as failed; the next start uses the next one, and a startup crash relaunches the app once (`--sw-relaunched`).
On a non-NVIDIA card the first OpenGL run is a trial (a warm-up over 60 s or a skipped pass counts as a failure; the vendor comes from `app.getGPUInfo('basic')`).
Overrides, strongest first: `SW_SOFTWARE_GL=1`, `SW_ANGLE=gl|d3d11|d3d11on12|vulkan`, `--angle=<name>` (`npm start -- --angle=d3d11`), the DEVELOPER page's GRAPHICS BACKEND pick (`pinned`), the chain.
Delete `gpu-backend.json` to start over. Every decision goes to `reports/gpu-events.log`. Linux and macOS keep ANGLE's own default (only an explicit override is followed).
The Steam overlay hooks the graphics API of the GPU process: with OpenGL it must be re-checked (see `docs/TODO.md`, "Shipping on Steam").

## The Windows build on every push

`.github/workflows/windows-build.yml` builds the desktop game for Windows on every push to `main` (and by hand from the Actions tab: "Run workflow") on `windows-latest` with Node 22:
`node tools/sw-manifest.mjs`, then `cd electron && npm ci && npm run dist:win`. The Windows target is an **unsigned x64 zip** (`electron-builder.json`: a folder to unpack and run, no installer,
no certificate); `signAndEditExecutable` is off, so no signing tools are downloaded. Steam stays off: the build needs no Steam SDK and no app ID (`steamworks.js` is not a dependency;
`main.js` starts Steam only with `SW_STEAM=1`, and a missing module only turns it off). The workflow also writes `build-info.json` (the commit) before packing, so the in-game benchmark's report says which commit it ran.

The job caches npm (`electron/package-lock.json`) and Electron's and electron-builder's downloads, and stops at 45 minutes. It packs what `build-files.mjs` lists: the game's files (about 60 MB: `src/models/hd/*.js` are the built
models; the Blender sources `assets/models/hd/*.glb` and the concept art are not in the package). A second job runs a fast subset of the unit tests on Linux (the platform, packaging and benchmark tests); the whole suite
(`node --test --test-concurrency=2 tests/*.test.mjs`, 20+ minutes) is run by hand.

**Getting the build:** open the repo's **Actions** tab, the latest **Windows build** run, scroll to **Artifacts**, download `space-wanderer-windows-<short sha>` (kept 14 days), unzip it anywhere and run
`Space Wanderer.exe`. It is unsigned, so **Windows SmartScreen will warn** ("Windows protected your PC"): choose **More info**, then **Run anyway**. The game's saves and benchmark reports are in
the app's user data folder under `%APPDATA%` (`saves.json`, and `reports\` for the benchmark; the benchmark's results screen shows the exact path and **A** opens it).

Check a build headless: `SW_SOFTWARE_GL=1 xvfb-run -a ./electron/dist/linux-unpacked/space-wanderer --no-sandbox --screenshot=out.png` (picture: `docs/electron/packaged.png`).
