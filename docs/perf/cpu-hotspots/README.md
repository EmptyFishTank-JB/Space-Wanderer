# The processor side of the benchmark's heavy scenes (2026-12-21)

The report (a Windows desktop, RTX 3060 Ti, ANGLE on OpenGL, RENDERER = GPU, MEDIUM, render scale 1, 1211 x 681): the card is nearly idle in every scene, the processor is the
bottleneck in three of them.

| scene | frame mean | cpu mean | gpu mean | notes |
|---|---|---|---|---|
| cloud-descent (30 km to 60 m) | 152 ms (6.6 fps) | 142.7 ms | 20 ms | |
| city-night (Port Merrow) | 60 ms (16.6 fps) | 50 ms | 13.5 ms | |
| handoff-300km | median 16.7 ms | cpu p95 93.5 ms | | spikes, worst frame 623 ms |

Healthy for comparison: orbit 6.8 ms cpu, drum 8.2, hangar 10.4, Courser 9.2, deep space 6.3.

## How it was measured

`node tools/scene-perf.mjs --scene cloud-descent|city-night|handoff-300km --renderer gpu --gpureal --preset MEDIUM --seconds 14 [--profile f.cpuprofile] [--shots dir --marks 0.1,0.5 --freeze 0.8]`
runs one scene of the benchmark (headless Chromium, SwiftShader as the card, `?gpureal=1` so every GPU pass is on as on the real card, 1211 x 681, render scale 1) and prints, per frame, the
**JS-side time**: the benchmark's own `cpu` number minus the time spent inside the calls that make the page wait for the card (`drawImage` of the card's canvas, `getError`, `finish`,
`readPixels`, ...). SwiftShader draws inside those calls, a real card does not, so they are not the game's processor time. `tools/profile-summary.mjs f.cpuprofile --frame-only --spikes 20`
ranks the V8 sampling profile (self and inclusive time) over the samples inside the benchmark's `frame()` only, and lists the frames over a limit with what each spent its time on. `--query oceanball=0`
turns the main change below off for an A/B picture; `--freeze u` holds a scene's camera path at that fraction.

This machine's processor is not the player's: the player's `cpu` numbers are 1.6 to 3 times these before the changes (the descent's 143 ms against 42 to 69 here, the city's 50 against 31: a slower clock and the real driver's calls), so the ratios and the ranking
are what carry over; "under 10 ms" is read here as under 10 ms on this machine. Runs on this machine vary by 15 to 20% from one to the next.

## Where the time went (before; `*-before-flame.txt` are the full lists)

**cloud-descent** (JS median 42 ms here, 143 ms on the player's): about 75% was the world's ball. The ground's own world, Earth, is a world with seas, and `gpu-worlds.js` `canDraw`
refuses those ("its water, its clouds' sheet and their light are the processor's own"), so the ball under the mesh was filled by the processor's `sphereFill`: `seaFar`, `cloudSheet`
(`cloudCover`, `cloudAt`), `hazeOver`, the ground's detail noise (`noise3`, `h`, `hash`), `hgRel` (`scatter.js`), for every pixel of the raster, in every frame of the descent, though from
a few km down the mesh hides nearly all of it. Next: the ground's plan and records (`planGround`, `frameRecords`, `staticTris`), 8%; `drawSky` and the rest 10%. The 28 s frame a software
card showed at the end of every run was the world's own build (rivers, faces, map) done inside the measured frames at the "player is low" settle.

**city-night** (JS median 30 ms): the same ball, 25% (`sphereFill`, Tamsin has seas); the ground's rings, 32%: `groundGrids` rebuilding a grid whenever the eye crosses a cell of a ring
(the finest rings every few frames at the street's speed: 289 heights of the world's relief each, six noises a height), `groundMemo`'s sea bits (`wetAt` a vertex), `staticTris`, `crispVerts`
(its ghost points' heights again, off the lattice) and `frameRecords` (`Math.hypot` and a closure per triangle, every ring, every frame); the city's life, 9% (`CityLife.frame`: traffic,
pedestrians: `pedestrians`, `tripsOf`, `pedAt`, `near`); the streets' cells, 7% (`genCell`, `cellOf`); the rest the frame's own passes.

**handoff-300km** (JS median 2.5 ms here, p95 93 ms on the player's): the steady frames were cheap here. The spikes were the first frames of the near sea and the ground: the sea's wind
spectra (`makeOcean`, 55 to 90 ms each, one for the patch under the eye and up to three more where cells meet, all in the frame the near sea first draws: `sea-fft.js`
`Cascade`, `foamBias`), the first seven rings of the ground (`groundGrids` + `staticTris`, 60 ms), a plain world's map built on its first sight (`lookTexture`, 50 ms each: the Moon, the
planets, as each comes into view), the near sea's first surface, and the one-time build of the world's plates, faces and drainage which the benchmark ran inside the measured frames
(the game runs it while the player is still far off: `world-prep.js`).

## What changed

1. **The ground's own world's ball is the card's ocean pass's** (`gpu-ocean.js` `canDrawOcean` takes a meshed ball where `view.meshed` says the frame is the one GPU frame; `render-post.js`
   `worlds()` makes it an ocean step and `oceanPass` lays the ground over it with `groundAfter`, as `worldsSpan` does for the other balls). The same shader that draws Earth from orbit, per pixel.
   Under the mesh it is not seen; past the horizon it is the picture it was (`docs/perf/cpu-hotspots/shots/*-before.png` and `*-after.png`, three altitudes of the descent, same frozen camera: the same
   frame to the eye). `?oceanball=0` keeps the old way for a comparison. Zero added readbacks.
2. **Worlds are made ready as the game makes them** (the benchmark only): `src/bench/live.js` `readyWorld` runs `prepTick` until nothing is pending before the handoff, descent and city scenes
   start, and every frame, as the game's own frame does. The 28 s frames of the descent and the first-sight stalls were the benchmark paying for a world's whole build that a player, coming
   down from orbit over minutes, never does. `BENCH_VERSION` is 2: reports of the two are not comparable.
3. **The sea's spectra are made ahead, a slice at a time** (`sea-fft.js` `makeOceanGen`, `foamBiasGen`: the same work in the same order, 23 slices of 1 to 4 ms and one of 10, the typed sort of the foam's
   quantile; `sea.js` `warmOcean`, `warmSea`; `world-prep.js` `prepTick` runs the patch under the eye and the neighbors it is within 0.4 of a cell of, from 4 radii out). `oceanOf` finishes
   whatever is left whole, so the result is bit for bit the one it was (`tests/cpu-hotspots.test.mjs`).
4. **The ground's grids are made ahead and reuse their vertices** (`ground.js`: a level's vertices' heights and sea/river bits kept by their lattice place, so a grid the eye's move shifted by
   a cell or two works out only its new edge (289 heights down to about 34); `groundGridsGen`/`warmGround`, a slice of four rows at a time, run by `prepTick` from 4 times the handoff altitude down;
   `latticeVertex` for `crispVerts`' ghost points). A height is now a function of the vertex's lattice place alone, so the mesh no longer depends on the path the eye took (it was a function of
   the grid's middle, which differs in the last bit): collision, `relief()` and saves are untouched, and the mesh's heights move by under a nanometer.
5. **Plain worlds' maps are made ahead** (`celestial.js` `plainTextureJob`, `lookTextureGen`: 50 ms whole, 4 ms slices; `prepTick` takes the biggest apparent world not yet made, 2 ms a frame).
6. **Per-frame trims**: `frameRecords` without a closure and an array per triangle and with `sqrt` for `Math.hypot`; `staticTris` without a closure per triangle.

Moved to a worker: nothing. The two jobs that would suit it (the ground's grids, the sea's spectra) both read module state that does not cross a worker (the world's terrain, plates and
drainage; the anchors' seeds), and slicing them on the frame, with a time budget, gave the result without a second copy of the terrain. A worker for the city's far tier and the
weather field is the next step if the city's frame is still wanted under 10 ms.

## Before and after (JS-side ms a frame on this machine, 14 s runs; `numbers.json`, `*-after-flame.txt`)

| scene | before: median / mean / p95 / worst, frames over 33 ms | after |
|---|---|---|
| cloud-descent | 42.1 / 68.9 / 302.3 / 302.3, 15 of 15 | 8.4 / 11.2 / 25.5 / 74.2, 2 of 71 |
| city-night | 30.4 / 31.5 / 49.7 / 70.1, 9 of 37 | 22.7 / 24.6 / 40.3 / 52.6, 4 of 25 |
| handoff-300km | 2.5 / 3.5 / 3.5 / 333.8, 1 of 350 | 2.2 / 2.8 / 4.1 / 118.6, 1 of 379 |

(The handoff's worst frame, in both columns, is always the run's last frame and is not in the profile: it is not the sea, the ground or a texture; not found.)

## What is not done

- **city-night is not at 10 ms here: 17 to 23 ms (30 before).** What is left, from `city-night-after-flame.txt`: the ground's rings and their records 25% (the rings still rebuild with the eye at a street's
  speed: the heights are cheap now, `staticTris`, `groundMemo`, `crispVerts` and the per-frame `frameRecords` are not), the city's life 13% (`pedestrians` re-walks every door within 550 m each frame: its
  candidates could be kept while the eye stays in a cell, which changes which far doors are looked at, so the seeded city would change; a worker for the far tier would not), the streets' cells 11%
  (`genCell`, cell buffers made on the frame the eye reaches them: they could be made ahead like the grids), the card's own call time the rest. All three have the same fix as the grids (make ahead, a slice a frame).
- **One or two frames in a descent are still 30 to 75 ms** here: a world's map not asked for ahead (`looks.js`, a look the system scene does not list) and the first frame of a ground ring set.
- The real card's numbers: not measured (no card here); the three runs should be repeated with the benchmark on the RTX (BENCH_VERSION 2).
