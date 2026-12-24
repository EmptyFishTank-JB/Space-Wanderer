# The golden run

A scripted, repeatable slice of the real game that checks it works and times it at each step. `tools/golden-run.mjs` boots `index.html` in headless
Chromium (Playwright, the way `tools/scene-perf.mjs` and the benchmark do), plays the slice through the browser's own keyboard and the game's own
control layer, asserts on real game state after each step, records the frame times of that step and saves a screenshot.

The slice: gravitational cruise toward **Earth** (the real Sol system, `?system=real:sol`: an Earth-like world with seas; the benchmark's scenes use it too), the
drop and glide, a descent through the air and a landing, a module fitted and the **Trailglass Beetle** deployed, a spot **marked on the planet map** and
driven to, driven back and stowed (`B`), and a lift-off and climb out into gravitational cruise.

## Run it

```
node tools/golden-run.mjs --shots                      # the card path (?gpureal=1): every step, screenshots in docs/golden/gpu/, numbers-gpu.json
node tools/golden-run.mjs --renderer software --shots  # the processor path (?renderer=cpu), docs/golden/software/
node tools/golden-report.mjs                           # writes the tables below and numbers.json from the two runs
node tools/golden-run.mjs --step land --json out.json  # one step (the steps before it are played first, unrecorded: each needs the one before)
node tools/golden-run.mjs --step mark --shortcut       # while developing a later step: the first four steps replaced by a placement on the ground (never for a report)
```

Other options: `--viewport 640x360` (the default), `--verbose` (every check, not only the failures), `--keep-going` (run on after a failure).
It takes 8 to 10 minutes per renderer on this machine (SwiftShader runs the card path at 5 to 30 frames a second, so the game's own clock is slower than the
wall clock). It exits 0 when every step passes, 1 when one fails, and prints `skipped` and exits 0 without Playwright (`$PLAYWRIGHT` points at its `index.mjs`).
The fast checks are `tests/golden-steps.test.mjs` (the step list and the pure helpers in `tools/golden-steps.mjs`); the browser run is not in `node --test`.

## What is scripted, and what is not

- **The one placement.** The system's arrival leaves the ship in gravitational cruise at the Sun; the run starts it 30,000 km above the landing site, nose to it, and
  drops the landing mark there (the call the map's mark button makes, `pilot.wp.drop`). Everything after that goes through keys: `W` (gravity drive speed), the
  drop and glide (the game does them by itself at the drop altitude with a target on the world), `L` (gear), `X`, `C` (thrust down), `SHIFT+C` (the role
  panel, `E` for its tabs, the arrows to swap the kit), `Enter` (deploy), `2` and `Space` and a tap of `G` (the map, the world, the waypoint entry), the
  typed coordinates and `Enter`, the Beetle's `W` `S` `A` `D`, `B` (stow), `SHIFT+L` (lift off), the arrows, `J`. No other teleporting.
- **The start's throttle.** The arrival is the developer's direct switch (`?system=`), which places the ship whole (`arrivalPlacement`: turned in, throttle 0.3).
  `W` alone is a sprung throttle (full ahead while held, back to the set throttle when let go), so gravitational cruise carries on at that 0.3 down to the drop
  altitude after the `W` hold. (From 2026-12-23 to 12-24 the direct switch also arrived at throttle 0, as a flown trip does, and the drop step timed out
  crawling at gravitational cruise's 30 km/s floor; `tests/continuum-direct-arrival.test.mjs`.)
- **No random encounters.** The run sets `session.noEncounters` (never saved): pirates and interdictions are dice rolls once the ship has flown a while, and
  an interdiction in gravitational cruise takes away the glide. The run checks the flight, not the dice.
- **The landing site** is picked by the script: sunlit, dry, flat ground (relief checked on rings of 400 m, 800 m and 3 km), so the gear can take it.
  It is not where the glide ends: the glide ends 5 to 7 km short of the mark, and the pilot sets down where it is (the report notes how far from the mark).
- **The pilot** is a small controller (the pure parts are in `tools/golden-steps.mjs`): thrust down until about 60 m, then no faster than the touchdown
  limit; the Beetle steered by the bearing to the mark, speed by distance.
- **"Orbit"**: the survey ship leaves a world by climbing over the gravity drive ceiling (11 km over Earth) and engaging gravitational cruise; there is no orbit
  mechanic to hold. The step asserts exactly that.
- **The survey slot.** Step `survey` is listed and skipped, with the reason, until the owner's survey module exists. The module the run fits now is the
  Beetle's rear *cargo pallet* with the roof *survey antenna* (`src/flight/beetle.js`), fitted from the helm's role panel as a player would.

## The steps

| step | what it does | asserts |
|---|---|---|
| `gravitational cruise` | In gravitational cruise toward the world | the ship is the survey ship; mode is gravitational cruise; the landing mark is the target; speed builds (km/s); the world gets closer |
| `drop` | Drop out of gravitational cruise into the glide | the glide begins by itself at the drop altitude; the glide ends in normal flight within a few km of the mark; normal flight, gravity drive speed gone |
| `descend` | Descend through the air, gear down | landing gear down; height over the ground falls to under 60 m; vertical speed under the touchdown limit |
| `land` | Set down on the surface | mode is landed; on the ground (height under 5 m); not moving; dry ground under the ship |
| `module` | Fit a module on the Beetle (the helm's role panel) | the rear kit is the cargo pallet; the roof kit is the survey antenna |
| `deploy` | Deploy the Trailglass Beetle | a rover craft exists and is the one flown; it is on the ground within 60 m of the ship; it carries the module fitted |
| `survey` | Survey module work (slot) | *skipped:* Skipped: the survey module is still being built by the owner. When it lands, add the step body in tools/golden-run.mjs (STEP_BODIES.survey) and delete `skip` here. |
| `mark` | Mark a spot on the planet map | the map opens on the world; a waypoint exists on the world 300 to 900 m from the Beetle; it is the target |
| `drive-out` | Drive the Beetle to the mark | the Beetle is within 12 m of the mark; it drove on its wheels (distance covered over 150 m) |
| `drive-back` | Drive back to the ship | the Beetle is within 12 m of the ship's lift |
| `stow` | Stow the Beetle (B) | no rover out; the helm is flown again; the ship is still landed |
| `liftoff` | Lift off, climb out and into gravitational cruise | mode is normal; the climb passes the gravity drive ceiling; the gravity drive engages above it (clear of the air: the survey ship's way out to orbit) |

Every step also records the frame intervals of its own span (`requestAnimationFrame` to `requestAnimationFrame`; the first two of a step are dropped):
median, p95, worst, and the counts over 16.7 ms and 33.3 ms. Screenshots: `docs/golden/<renderer>/NN-<step>.png` (taken at the end of each step), and
`extra-mark-entry.png` (the waypoint entry on the map).

## Numbers

These are **this machine's** (headless Chromium on SwiftShader, no real graphics card): compare runs on the same machine, not against a desktop GPU. The card
path here draws on the processor through SwiftShader, so a frame over 33 ms is the normal case in every step; what to read is the *shape*: which steps stall
(the drop and the descent: the ground, sea and cloud builds; the first Beetle frame), and which are steady.

<!-- numbers:start -->
### The card path (`?gpureal=1`, SwiftShader standing in for a card)

Earth, viewport 640x360, 2026-12-21, Intel(R) Xeon(R) Processor @ 2.30GHz x4, linux (headless Chromium, SwiftShader).

| step | result | frames | median ms | p95 ms | worst ms | >16.7 ms | >33 ms | wall s |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| gravitational cruise | PASS | 108 | 33.4 | 66.7 | 283.3 | 96 | 75 | 4.7 |
| drop | PASS | 1916 | 33.4 | 100 | 9466.3 | 1761 | 1515 | 96.5 |
| descend | PASS | 319 | 150 | 216.6 | 383.3 | 319 | 319 | 51.1 |
| land | PASS | 54 | 150 | 200 | 200.1 | 54 | 54 | 8.8 |
| module | PASS | 37 | 133.3 | 216.8 | 233.3 | 37 | 37 | 5.8 |
| deploy | PASS | 18 | 166.7 | 1266.6 | 1266.6 | 18 | 18 | 4.5 |
| survey | SKIPPED | 0 | - | - | - | - | - | 0 |
| mark | PASS | 76 | 200 | 266.7 | 350 | 76 | 76 | 16 |
| drive-out | PASS | 415 | 200.1 | 299.9 | 683.2 | 415 | 415 | 90 |
| drive-back | PASS | 454 | 216.7 | 300 | 633.3 | 454 | 454 | 101.8 |
| stow | PASS | 12 | 183.3 | 233.3 | 233.3 | 12 | 12 | 2.6 |
| liftoff | PASS | 1301 | 50 | 150 | 450.1 | 1301 | 1155 | 83 |

- **survey**: Skipped: the survey module is still being built by the owner. When it lands, add the step body in tools/golden-run.mjs (STEP_BODIES.survey) and delete `skip` here.

### The software path (`?renderer=cpu`)

Earth, viewport 640x360, 2026-12-21, Intel(R) Xeon(R) Processor @ 2.30GHz x4, linux (headless Chromium, SwiftShader).

| step | result | frames | median ms | p95 ms | worst ms | >16.7 ms | >33 ms | wall s |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| gravitational cruise | PASS | 129 | 33.3 | 50.1 | 216.6 | 96 | 60 | 4.3 |
| drop | PASS | 2252 | 33.3 | 66.7 | 266.7 | 1900 | 1485 | 83.9 |
| descend | PASS | 1189 | 33.3 | 33.5 | 250 | 777 | 587 | 32.8 |
| land | PASS | 240 | 33.3 | 50 | 66.6 | 214 | 149 | 8.1 |
| module | PASS | 54 | 33.3 | 66.7 | 250 | 53 | 36 | 2.3 |
| deploy | PASS | 39 | 50 | 100 | 250 | 39 | 36 | 2.4 |
| survey | SKIPPED | 0 | - | - | - | - | - | 0 |
| mark | PASS | 121 | 50 | 100 | 116.7 | 120 | 106 | 6.9 |
| drive-out | PASS | 905 | 49.9 | 83.3 | 266.5 | 874 | 716 | 42.2 |
| drive-back | PASS | 1669 | 33.4 | 66.7 | 216.7 | 1562 | 1138 | 68.5 |
| stow | PASS | 41 | 33.4 | 50.1 | 66.7 | 41 | 27 | 1.8 |
| liftoff | PASS | 3131 | 16.7 | 33.4 | 233.3 | 2012 | 481 | 68.8 |

- **survey**: Skipped: the survey module is still being built by the owner. When it lands, add the step body in tools/golden-run.mjs (STEP_BODIES.survey) and delete `skip` here.

<!-- numbers:end -->

## What the run found

- **A real bug, fixed: SHIFT+L did nothing on a slope** (`src/flight/craft.js`, `tests/launch-slope.test.mjs`). The launch put the ship into normal flight and the same step's
  ground contact set it down again whenever its feet rested a little under the ground's mean height, so the ship stayed landed unless the up thruster was held. 21 of 60
  landings in a node reproduction; in the browser it failed about one full run in three, showing only "Touchdown on Earth". Now a launch has a second's grace.
- **The card path's stalls are the first frames of new work**, not steady cost: the worst frame of `drop` (9.5 s here) is the ground, sea and cloud builds as the world comes
  up under the glide, and `deploy`'s worst (1.3 s) is the Beetle's first frame. After that the frames are SwiftShader's (150 to 200 ms at the surface). On a real card these
  are the numbers to read, and the reason the run is kept: a change that moves the stalls shows here.
- **The software path is faster than SwiftShader's card path on this machine** (33 ms against 150 to 200 ms at the surface): the card path here is the card's work done by the
  processor. The two are not comparable as speeds, only as the same slice done twice.
- **The Beetle stops at boulders, by design** (`rocks.js`): the drive backs off and goes round (`detours` in the numbers), once in a few runs.
- A harmless 404 at boot: `assets/racing/tube/track.json` (`src/main.js` fetches it for the tube track and ignores a miss).
- The glide ends 5 to 7 km from the landing mark, so the run lands where the glide leaves it (about 1.6 km over the sea, a slope of 7 to 9 degrees): a real approach to the mark
  would steer the last km. Not done: the run's job is to check the game, not fly it well.

## On the owner's RTX 3060 Ti (2026-12-22)

`node tools/golden-run.mjs --realgpu --renderer gpu --shots` (installed Chrome, ANGLE OpenGL, vsync off, 640x360). The terrain is the default path, not `?terrain=unified`. Every step passes.

| step | result | median ms | p95 ms | worst ms | frames >33 ms |
|---|---|---:|---:|---:|---:|
| gravity-cruise | PASS | 14.6 | 30.5 | 309.2 | 4 of 267 |
| drop | PASS | 11.9 | 21.5 | 116.9 | 209 of 6133 |
| descend | PASS | 19.7 | 33.8 | 70.2 | 83 of 1643 |
| land | PASS | 22.5 | 26.2 | 47.7 | 1 of 371 |
| module | PASS | 22.5 | 24.9 | 26.2 | 0 of 80 |
| deploy | PASS | 28.8 | 68.6 | 474.5 | 18 of 60 |
| survey | SKIPPED | - | - | - | - |
| mark | PASS | 30.0 | 50.1 | 52.9 | 65 of 185 |
| drive-out | PASS | 32.6 | 65.9 | 140.3 | 564 of 1189 |
| drive-back | PASS | 31.6 | 51.2 | 119.2 | 527 of 1231 |
| stow | PASS | 25.1 | 29.3 | 45.2 | 1 of 66 |
| liftoff | PASS | 21.3 | 34.0 | 129.1 | 168 of 3161 |

- **In space and the glide:** comfortably over 60 fps.
- **On the ground:** 40–45 fps parked.
- **Driving the Beetle:** about 30 fps, the weakest part of the slice and the next performance target. The next step is to profile drive-out on the card.
- **Hitches:** the Beetle's first frame on deploy, 475 ms, and the first frame of gravitational cruise, 309 ms.
