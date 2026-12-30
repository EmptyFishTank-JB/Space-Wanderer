# Launch to menu, menu to flight, jump to ready

How long the game takes from launch to the menu, from CONTINUE to flying, and from a jump to the new system being ready, what that time was spent on,
and what was cut (the smoothness push, 2026-12-30). The card's shader builds are left out: another round cuts those (the loading screen's warm-up).

## Measuring: `tools/startup-perf.mjs`

```
node tools/startup-perf.mjs [--realgpu] [--electron] [--gpu|--cpu] [--runs N] [--trace] [--profile] [--no-flight] [--no-jump] [--root <checkout>] [--json out.json]
```

| phase | from | to |
|---|---|---|
| `launch` | the navigation's start | first paint, every module run (`sw:main`), data in (`sw:data`), the sim caught up (`sw:sim`), the passes mounted (`sw:mounted`), the renderer started (`sw:started`), the first frame, the menu interactive (the menu up, the loading screen gone, a frame drawn after: `sp:menu`) |
| `flight` | CONTINUE (the menu's own key) | a stable frame: the first run of `--stable` (20) frames none over 1.6 times their median |
| `jump` | `pilot.continuum.go` to a settled system 7 to 15 ly off | the tunnel (the destination staged in it), then the switch to a stable frame |

Each phase prints its wall time, its frames (median, p90, p99, worst, over 16.7 and 33 ms), its long tasks (> 50 ms) biggest first and, with `--profile`, each long task's hot
functions (the DevTools sampling profiler over the whole run, put on the page's clock; the run's `.cpuprofile` is written beside `--json` and opens in DevTools).
`--trace` adds the page's **main-thread CPU time** from a Chrome trace: each boot mark carries the thread's own CPU clock, so the CPU between two marks is exact whatever else
the machine runs (this container's load average was 6 to 13 while measuring: wall times moved by 2x between identical runs; the CPU times by a few percent). It also counts the
compiles and the scripts V8 took from its code cache.

`--electron` runs the desktop shell (`electron/main.js`, Playwright's `_electron`, the binary from `electron/node_modules`: `cd electron && npm install`), one user data folder for all
`--runs`, so a later start finds the first one's caches as a player's does; the shell is asked to hold its page (`SW_HOLD_LOAD=1`) so the probes are in from the first byte.
`--runs N` in Chrome: the first start cold (no cache, no save), the others warm (the files served cacheable, the save kept). `--root` serves another checkout (the before numbers).

For the coordinator's RTX 3060 Ti (each under ~3 minutes):

```
node tools/startup-perf.mjs --realgpu --trace --runs 3 --json startup-chrome.json
node tools/startup-perf.mjs --realgpu --electron --trace --runs 4 --no-jump --json startup-electron.json
git worktree add ../sw-main <main>; node tools/startup-perf.mjs --realgpu --electron --trace --runs 4 --no-jump --root ../sw-main --json startup-electron-before.json
```

(`--root` on an older checkout: its shell has no `SW_HOLD_LOAD`, so it loads its page itself and the tool's load is its second; add the one line from this round's
`electron/main.js` to the old checkout for a fair before, as was done here.)

## What the launch spent (before, SwiftShader, Chrome, processor path, cold)

The main thread, from the trace's CPU clock: ~2,000 ms to the menu in the desktop shell on every start, ~1,000 ms in Chrome. The profile's biggest items, in order:

- **The Milky Way's density map** (`milkyway.js galaxyMap`: 512 x 512 texels of arm, bar and dust arithmetic), baked inside `bootSimulation` (`nearestStar` > `densityAt`):
  0.26 to 0.6 s.
- **The loading screen's station sky** (`loading-station.js`: `blackSky(skyFor(...))`): the whole sky of Sol made (its stars, the band's map and points), then emptied:
  0.3 to 0.5 s. Nothing of it but the band's presence was drawn.
- **The flight's sky** (`pilot.js start` / `restore`: `skyFor`), made at once although nothing draws the flight while the loading screen and the menu are up: 0.15 to 0.5 s.
- **Compiling 632 modules (20.6 MB)**: off the main thread in Chrome (streamed); in the desktop shell the `app://` scheme had no code cache, so every start compiled
  everything again.
- **The desktop shell's file serving**: `protocol.handle` answered each of the ~640 requests with `fs.existsSync` and `net.fetch(file://...)`: 1.5 to 2.7 s to serve the boot's
  modules (all at once, from inside the shell).
- Module-level work: the accretion disk's streak pattern (`accretion.js`, ~40 ms of every launch, read only near a black hole), the sea's tables (~18 ms: left).
- The race tracks (four tube tracks and the harbor course: `registerTubeFile`, 80 to 180 ms of tasks between the first frame and the menu), needed only to race.
- On the web: the service worker registered at once, its first install downloading the whole game six files at a time beside the game's own loading.

## What was cut

| change | where | how it stays the same |
|---|---|---|
| The density map baked in a **module worker** that `index.html` starts before the game's modules are fetched; `load.js` hands the bytes to `adoptGalaxyMap` before the sim boots | `src/space/galaxy-map-worker.js`, `index.html`, `src/load.js`, `milkyway.js` (`bakeGalaxyMap` split out of `galaxyMap`, unchanged) | the same function bakes the same bytes on either thread; a map not handed over (an old career's model, no worker, a slow worker past 3 s) is baked on the main thread as before |
| The loading station's sky made empty directly (`sky.js blankSky`) | `src/render/sky.js`, `src/ui/loading-station.js` | `blankSky` equals `blackSky(skyFor(...))` field for field but the band's map, which no renderer reads; the station's draw calls and raster are identical call for call (`tests/startup-perf.test.mjs`) |
| The flight's sky made in **idle time** (`sky.js skyLater`: a Proxy that is the sky to any reader, made by the jump's own `skyJob` a few ms at a time; a read before it is done finishes it there) | `src/render/sky.js`, `src/ui/pilot.js` (the two `skyFor` calls) | the same sky object (`skyFor` returns it from the cache after); a first frame that comes early pays what it always paid |
| Under the menu, **the worlds where the player is** prepared in idle time (`prepTick`, as the loading screen's THIS PLACE item does on the card's path) | `src/main.js` | the game's own preparation, run earlier |
| The race tracks loaded **one by one in idle moments** | `src/main.js` | the same registrations; `?speeder` still waits for them |
| The accretion pattern **built on first use** | `src/flight/accretion.js` | the same loop; `pattern()` and `GAS_TABLES.PAT` build it first |
| The desktop shell serves files with `fs.promises.readFile` and a `Response` (its own MIME table) instead of `existsSync` + `net.fetch` | `electron/main.js` | the same bytes and types; no Range requests are needed (no media elements) |
| The `app://` scheme gets **V8's code cache** (`codeCache: true`; `SW_CODE_CACHE_OFF=1` only to measure) | `electron/main.js` | Chromium checks the cache against the script; from the third start on the boot's scripts come compiled |
| The web's service worker registered **once the game is up** (a few seconds after the load, at an idle moment; `?swnow`: at once) | `src/platform.js` | a page it already serves loses only an early update check; a first visit gets its offline copy a few seconds later |

## Numbers

RESULTS

## Not done (and why)

- **A returning player's catch-up** (`sim/boot.js catchUp`): the time away is simulated a second at a time before anything is drawn, ~12 µs a tick here (about 1 s for a day away, 7 s
  for a week, 2 minutes at the 120-day cap; perhaps a third of that on the owner's PC). No single hot spot (traveler AI, physiology, ship systems, a little each), and the result
  sets the game's clock. Cutting it means running it in a worker beside the card's warm-up, or deciding the game need not wait for the wanderer's ship life before the menu:
  the owner's call.
- **Lazy-loading the vehicles' meshes** (12 MB of the boot's 20.6 MB of modules): their evaluation on the main thread is a few ms each (V8 builds literals lazily), their
  compile is off the main thread in Chrome and cached in the desktop shell now; the sync APIs that read them (`vehicles/model.js`, `cockpit.js`: module-level constants
  from the data) would need an async step at every race's entry. Not worth it now.
- **modulepreload / a bundle**: the boot's modules are fetched by ~0.4 s locally (the import graph is 8 deep); what follows is compile and evaluation, which the code cache
  cuts in the shell. Neither would help much on a local disk.
- **The card's first frame after CONTINUE** (`render-post.js gpuTail`, ~0.7 s on SwiftShader) is the frame's upload waiting behind the software card's shader builds:
  the shader round's.
- On the processor path, CONTINUE's first frame still makes the near world's coarse texture and its relief (`celestial.js coarseTexture`, `terrain.js planetGen`, ~0.1 s
  here): the idle prep above does not cover those two.
