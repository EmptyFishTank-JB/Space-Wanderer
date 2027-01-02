# The job workers: heavy generation off the main thread

The smoothness push (owner, 2026-12-30: "making the engine stronger and ultra efficient"; the owner's PC has 16 cores). The game ran almost all of its
generation on the main thread, in slices between frames. This round adds a small job system (`src/jobs/`) and moves to it the two biggest pieces of deterministic
work that were left there: a generated world's preparation, and the ship's life caught up for a returning player. Each job runs the same code on the same inputs
as the main thread's way, so the result is the same bytes. The main thread's way stays: it is the fallback (no module workers, a worker that fails, `?jobs=0`)
and what the tests compare against.

## The pool (`src/jobs/pool.js`, `worker.js`, `kinds.js`)

- **Size:** `navigator.hardwareConcurrency - 2` workers (the main thread and the browser's own threads keep theirs), at most `MAX_WORKERS` (8), at least 1. On the
  owner's 16 cores that is 8. Each worker starts the first time a job needs it (`warmJobs()` starts them ahead). A worker loads `kinds.js`; a kind's module loads
  with its first job.
- **A job** is a kind (`kinds.js`: a module and an export) and its arguments: `submit(kind, args, { priority, affinity, transfer })` returns a handle
  `{ id, promise, cancel(), setPriority(p) }`, or `null` where there are no workers, and the caller then takes its main-thread way. `runJob(kind, args, mainFn)`
  wraps that.
- **Priorities:** the lowest number runs first; the same number, the oldest first. world-prep gives a world's job its distance in radii, so the nearest world goes
  first, and updates it each frame.
- **Affinity:** a job with an affinity key always runs on the same worker. A world's plates, its base and its fine map share one, so the later jobs find the
  earlier ones' plates still in that worker's caches. The ship's life uses `'sim'`.
- **Results** come back with every ArrayBuffer transferred (`buffersOf`: no copy). A kind that keeps something in its worker's caches sends a copy
  (`structuredClone` in the worker): a transferred buffer is gone from the sender. The worker caches are held small (`capTerrainCache(4)`, `capTextureCache(6)`).
- **Cancelling:** a queued job is dropped. A running job's promise rejects at once. With a SharedArrayBuffer, the worker's generator also reads its flag at each step
  and stops there. Without one, the job runs to its end and its result is let go.
- **SharedArrayBuffer** needs a cross-origin isolated page. The game's page now is one:
  - Electron: `electron/main.js serve()` sends COOP `same-origin` and COEP `require-corp` with `index.html`, and CORP `same-origin` and COEP with every other file
    (a dedicated worker's script must carry COEP to start under an isolated page). `SW_NO_COI=1` leaves the headers off.
  - The web build: `sw.js` adds the same headers to what it serves (`isolated()`). The very first visit, before the service worker controls the page, is not
    isolated, and the pool works there without the shared flags.
  - The developer pages load three.js and fonts from other sites, so they are left as they were. The game page loads nothing from other sites (`external: []` in
    the manifest).
  - Without isolation (a plain static server such as `python3 -m http.server`, the tools' servers) the pool still works, with transfers only.
- **Failure:** a worker that cannot load (a page or shell that serves no module workers) shuts the pool down, and every caller goes back to its main-thread way. A
  job that throws fails alone, and world-prep makes that world on the main thread from then on.
- **`?jobs=0`** keeps everything on the main thread, for measuring the difference. `setJobWorkers(false)` does the same from code.
- **Node:** `tests/fixtures/node-worker.mjs` puts Node's `worker_threads` behind the Web Worker shape, so the tests run the real worker module.

## What moved

### A generated world's preparation (`src/flight/world-prep.js`, `src/jobs/world-jobs.js`)

A plate world's plates (~50 ms), cube faces (~120 ms), drainage (~340 to 440 ms), 384 x 192 map (~290 ms) and 1024 x 512 fine map (~1.7 to 3 s) were jobs stepped
1.5 to 3 ms a frame, the nearest world first. Settling, for a player low over a world, built whatever was left at once. Now, where there are workers, prepTick posts
for every plate world in reach (the jump's target, within 2,500 radii, or asked for by the renderer), nearest first:
- `world-plates`: the plates and the cube faces, ahead of everything else. The renderer's first look at a world (its coarse stand-in map, its heights) reads
  them. Without them the lazy texture path builds the plates whole on the main thread, and the heights build the faces there one at a time. The first jumps
  measured without this job showed a 753 ms `planetGen` in a frame after the switch; with the plates alone, 292 ms of `fieldAt` (the faces) in one frame.
- `world-base`: faces, drainage and base map. The main thread takes them in with `terrain.js adoptTerrain` and `celestial.js adoptTexture`. adoptTerrain copies in
  only what this thread hasn't made yet (faces, drainage, climate), so plates already held elsewhere stay the same object. The drainage fades in over 2.5 s, as the
  sliced job leaves it.
- `world-hi`: the fine map, on the base's worker, once the world is near (`adoptHiTexture`).
- `plain-tex`: the maps of the plain worlds and the worlds with a look (50 ms each). Before, one a frame was sliced.

Settling stays on the main thread (the ground must not change under a landed ship). It cancels any job still out for that world. A world already made on the
main thread (as by a settle) is never posted. Taking a world in costs the main thread 0.1 to 0.5 ms (the message's reading and the adopt), measured in Chromium
by `tools/jobs-check.mjs`.

During a jump, the tunnel's `prepTick` on the staged destination posts its worlds at the start of the trip, so the workers build them over the ~10 s tunnel.
Before, that was what was left of a 1.5 to 3 ms budget a frame.

### The ship's life caught up (`src/sim/catchup.js`, `src/sim/boot.js`, `src/jobs/sim-jobs.js`, `src/main.js`)

A returning player's absence is lived second by second, up to `catchup.maxDays` (120 days: about 10.4 million steps, ~6.8 µs each here, ~71 s). It ran
before anything else mounted, in 50,000-step chunks on the main thread (~340 ms each, the first ones over a second while the code warmed up), with a dark
screen. Now:
- `catchUp`'s new `runChunk` option runs each chunk on the `'sim'` worker (`simChunk`: the same `step` loop and the same `drain`, on a copy of the state). The sim's
  data and the galaxy's density map go with the first chunk; the galaxy's model in use goes with every chunk. The state is replaced in place
  (`replaceState`) as each chunk lands, so whoever holds it holds the new one, and at every moment it is a consistent checkpoint. The events, checkpoints and
  progress are delivered chunk by chunk as before.
- `bootSimulation({ defer: true })` returns as soon as the traveler is restored, with the catch-up running (`catchingUp`). main.js then mounts the renderer and
  starts the loading screen at once. The runner holds play while `runner.catchingUp` is set. A new loading item, **SHIP LIFE**, keeps the screen up until the
  catch-up lands. `pilot.resume` waits for it (a new flight starts where the voyage has the ship).
- `app.js` draws the loading screen while catching up (the dark-screen return moved below the loading screen's branch).
- `LiveRunner`'s own long-gap catch-up (a laptop asleep, a tab hidden for long) uses the worker too (its `chunker` option).
- Without workers it is all as before.

One thing found on the way, not changed: the career's galaxy model is set when the pilot mounts (`world.js careerGalaxy`), after boot. So the catch-up has
always run on the default model (v2), even for an old career on v1. The worker path keeps exactly that (it takes the model in use when the catch-up starts).

## What did not move, and why

- **The system's bodies on a jump** (`continuum.js destinationJob`, `world3d.js systemScene`): 0.1 to 8 ms a system in Node, and its bodies carry closures (their
  height functions), so they cannot cross to a worker as they are. The worlds' preparation, the real cost, did move.
- **The galaxy map's lanes** (`route.js laneTree`): about 5 ms a call since the hitch round (the hitch note's 584 to 195 ms was over 40 trials), and made ahead
  while the map is shut.
- **The ground's rings and tiles, the plant and rock cell lists** (`ground.js warmGround`, `render.js warmCells`): their heights are `world3d.js relief(body, d)`,
  which reads the live body (terrain version and pins, craters, landforms, the cities' flattening, the seas). To move them, the worker rebuilds the scene from a
  snapshot (`systemScene(seed, systemId, space, mt)`, plus each body's `terrainVersion`), and a test checks that every input relief reads is in that snapshot
  (heights compared over many directions of every kind of world). The worker then fills the vertex caches (`ground.js vertexCache`) for the rings the eye is
  heading into. That is the next step (TODO). The descent's "tiles" are 2.8 ms a frame on average (71 ms worst) on SwiftShader (`docs/engine/surface-perf.md`).
- **HD mesh baking, the traffic's hulls, city generation:** already sliced at 1 ms a frame or made ahead (`hullsAhead`, the models' prefetch, `planCity` is pure).
  They are candidates for the same pool (inputs: a model id or a city record; outputs: typed arrays). They were left for a later round, so this one could
  prove the pool on the two big pieces.
- **Audio:** OfflineAudioContext does not exist in workers. A score's first play (50 to 150 ms, `docs/engine/hitches.md`) is mostly the browser's own
  ConvolverNode setup when its room is assigned (57 ms for a 10 s room), which only the main thread can do. A worker could make the room's samples
  (`synth.js makeImpulse`: ~28 ms of JS for a 10 s room, xorshift noise, deterministic), leaving `createBuffer` and `copyToChannel` here. That saves about a third
  of the stall. An OfflineAudioContext's rendering itself already runs on the audio thread; only its graph's construction costs the main thread.

## Measuring

```
node tools/jobs-check.mjs [--realgpu] [--no-coi]       # isolation, pool size, cancel; each world job's bytes against the main thread's, its times, the main thread's cost to take it in
node tools/startup-perf.mjs [--realgpu] --runs 2 --away 30 --no-flight --no-jump [--query jobs=0]   # a returning player 30 days away: launch to menu, long tasks
node tools/startup-perf.mjs [--realgpu] --runs 1 --no-flight [--query jobs=0]                         # a jump: the tunnel, the switch, frames to stable, long tasks
node --test tests/jobs.test.mjs                         # the guards
```

`--away DAYS` (new in `tools/startup-perf.mjs`) makes the later runs find the save DAYS old. `?jobs=0` (`--query jobs=0`) is the same build with everything on the
main thread: the before.

## Numbers (SwiftShader, this container: 4 cores, a load of other agents' runs; frame times are the software card's)

**The world jobs in Chromium** (`tools/jobs-check.mjs`; the page isolated, pool of 2 on 4 cores):

| world | worker, wall | the main thread's own build of the same | the main thread's cost to take it in | bytes |
|---|---|---|---|---|
| living (earth_like, 6,371 km): plates, faces, drainage, map, fine map | 3,410 ms | 2,332 ms | 0.3 ms (worst message 0.2) | the same: grid, river, valley, map, clouds, sea, fine |
| rocky (3,400 km): the same | 1,893 ms | 1,423 ms | 0.2 ms | the same |
| a plain moon's map | 107 ms | 144 ms | 0.1 ms | the same |

The worker's wall time is longer than the main thread's build (a cold worker, its base and fine map one after the other on one worker, and the container's
load), but none of it is on the main thread: before, each of those was 1.4 to 2.3 s of the main thread's time, a few milliseconds a frame. Without isolation
(`--no-coi`) the bytes are the same and taking a world in is 0.5 ms. A running job cancelled: its promise rejects in 0.1 ms; with the shared flags the worker is
free again 30 ms later (it stops at its next step).

**A jump** (`tools/startup-perf.mjs --runs 1 --no-flight --profile`, the jump to `mw1:0.-1.0.36`): the long tasks (over 50 ms) of the tunnel and of the frames
after the switch, and which of them name the worlds' generation (`planetGen`, `fieldAt`, `runWhole`, the drainage, the maps) among their hot functions:

| run | long tasks naming world generation | worst frame after the switch |
|---|---|---|
| `?jobs=0` (the main thread's slices: the before), 4 runs | 1 or 2 a jump: a 910 ms task (`runWhole`, the plates built whole), 367 ms (`planetGen`, `fieldAt`), 187 ms (`terrainUnit`) | 355 to 856 ms |
| workers, the base job alone (first try) | 1 a jump: 753 ms (`planetGen`, via the lazy coarse map) | 627 to 908 ms |
| workers, plates first (second try) | 1 a jump: 292 ms of `fieldAt` (the faces built one at a time for the heights) | 464 to 1,098 ms |
| workers, plates and faces first, the destination's plates sent for before its scene (final), 2 runs | **none** | **306 and 410 ms** |

The time to a stable frame after the switch swings 0.7 to 6.8 s between runs of the same build on this machine (its load from other agents' runs, and SwiftShader
drawing on the same 4 cores the workers use), so it can't tell the builds apart here. What is left in the long tasks after the switch is the frame's own drawing
and the garbage collector (`sphereFill`, `skyPoints`, the HUD, the film pass): other rounds' work.

**A returning player** (`tools/startup-perf.mjs --runs 2 --away 8 --no-flight --no-jump`: the second start finds the save 8 days old, 691,200 steps):

| | the catch-up (data in to caught up) | long tasks during it | the menu |
|---|---|---|---|
| `?jobs=0&loading=0` (the main thread: the before) | 7.37 s | 3,570 ms in the four listed, the worst 1,262 ms | 18.1 s |
| workers, `?loading=0` | 7.36 s | one, 102 ms | 19.5 s |
| workers, with the loading screen (the game's default) | 15.5 s | the loading screen's own frames | 22.2 s |
| `?jobs=0` with the loading screen (an earlier, lighter-loaded run) | 4.1 s, then the loading screen | 5,225 ms of long tasks in the launch, the worst 674 ms | 9.3 s |

On the worker the catch-up takes as long as on the main thread, and the main thread stays free. Beside the loading screen it took twice as long here, because
SwiftShader draws the loading screen's station every frame on the processor, on the same 4 cores. On a real card that drawing is the card's, and on 16 cores
the catch-up has a core of its own, so the catch-up and the loading screen's warm-up should overlap and the menu come sooner. That has to be confirmed on the
RTX (the commands below). In Node, 8 days cold: main thread 4.9 s, worker 5.3 s (with the galaxy's map sent along; 7.0 s before that, when the worker baked its
own); warm: 2.75 s and 2.66 s. 120 days, the cap: ~71 s here.

**The coordinator's runs on the owner's RTX 3060 Ti** (each under 8 minutes):

```
node tools/jobs-check.mjs --realgpu --json jobs-check.json
node tools/startup-perf.mjs --realgpu --runs 2 --away 30 --no-flight --no-jump --json away-workers.json
node tools/startup-perf.mjs --realgpu --runs 2 --away 30 --no-flight --no-jump --query jobs=0 --json away-main.json
node tools/startup-perf.mjs --realgpu --runs 1 --no-flight --profile --json jump-workers.json
node tools/startup-perf.mjs --realgpu --runs 1 --no-flight --profile --query jobs=0 --json jump-main.json
node tools/surface-perf.mjs --realgpu --views mavis --json mavis-workers.json
node tools/surface-perf.mjs --realgpu --views mavis --query jobs=0 --json mavis-main.json
```

**The desktop shell** (`xvfb-run node tools/jobs-check.mjs --electron`, Electron 33 on SwiftShader): the game's page under `app://` is cross-origin isolated, the
shared flags are on, the pool runs (2 here), a job goes there and back, and a plain world's map from a worker is the same bytes as the page's own build.

**Zero readbacks:** `tests/readback-free-frame.test.mjs` (a normal card frame over p4) passes with the workers on (0 getError calls in 40 frames). Under this
machine's load it sometimes counts more than the 10% getError allowance in its window (the first draws of parts that come in late, which gl-check asks about by
design). It did so with `?jobs=0` too (8 of 33 frames, in `gpu-worlds-draw` and `gpu-models-draw`), so the workers don't cause it. No readback or wait was
found in any run.

## Guards

`tests/jobs.test.mjs`: the pool (size, transfers, priorities, cancelling, off); every world job against the main thread's bytes (faces, rivers, valleys, base map,
clouds, sea, fine map, a plain map); world-prep's worker way against the golden hashes of `tests/world-prep.test.mjs`, the plates first, a prep tick held short;
the catch-up on a worker against `catchUpSync` (the same state and events, torpor included).
