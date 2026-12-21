# The galaxy map's speed (2026-12-21)

The report: on a Windows desktop (RTX 3060 Ti, RENDERER = SOFTWARE because the GPU warm-up was failing then, render scale 1, MEDIUM, a 1211 x 681 canvas) the
benchmark's **THE GALAXY MAP** scene ran at 4 to 5 fps: frame mean 202 to 224 ms, all of it processor.

## What took the 200 ms (profile, `tools/galmap-perf.mjs --profile`, Chrome's sampling profiler)

Reproduced headless (software canvas, this machine's processor: absolute numbers are its own, the ratios are the point): 176 to 181 ms a frame at 1211 x 681, the
same ratio to the player's 202 to 224.

| rank | what | share of the frame |
|---|---|---|
| 1 | **the benchmark scene's own star records** (`src/bench/live.js` `recOf`): rebuilt every frame for every drawn star, and for each settled one a whole `systemProfile` (its economy, its neighbors within 9 ly, its bodies, `generateSystem`) for the population: `neighbors`, `dist3`, `hrng`, `bodyRecord`, `starsInCube`, `generateSystem`, GC | **about 71%** |
| 2 | the haze: `rasterHaze` and its resolve, the fill's job (`bubblefill.js`) | 8 to 10% |
| 3 | the galaxy's own picture (`renderMacro`) | 3% |
| 4 | the stars and lanes (`drawMwStars`, `drawMwLayer`) | 4% |
| 5 | the star field's per-frame selection (`galview.js` `update`, `drawn`, `starAlpha`, `starPriority`) | 3% |
| 6 | emblems, names, grid, text | 3% |
| 7 | the canvas copies (`drawImage`, the picture to the screen: every scene pays it, a software canvas here) | outside the map |

So the map's own drawing was never 200 ms: it was about 12 ms. The game's own map keeps its records (`pilot.js` `mwRec`, `popOf`); the benchmark's scene did not, so it
measured a cost the game never pays. Fix: the scene keeps each star's record (the scene's focus is fixed, so a record never changes).

## Before and after (frame ms, same machine and settings; `node tools/galmap-perf.mjs`)

| setting | before: frame / draw (ms) | after: frame / draw (ms) | after, fps |
|---|---|---|---|
| processor, 1211 x 681, render scale 1, MEDIUM (the player's) | 178 / 168 | 23 / 12.9 | 43 |
| processor, 960 x 540, default settings | 192 / 186 | 22 / 13.2 | 46 |
| GPU on, the map on the processor (the default), 1211 x 681, MEDIUM | not measured | 25 / 13.1 | 40 |
| GPU on, the map's own card stages (`?mapgpu=1`), SwiftShader as the card | n/a | 48 / 39.7 | 21 |

`draw` is the scene's own processor time; the rest of the frame is the picture's copy to the canvas (a software canvas here; deep space shows the same: 0.9 ms of
draw in a vsync-bound 16.7). The 30 fps minimum is met with a margin; 60 fps is met by the draw itself (12 to 13 ms here, under 16.7) and by the whole frame on a
canvas with hardware compositing.

Pictures: `before-cpu-1211x681.png` and `after-cpu-1211x681.png` (the same scene at 40% of its run: the camera is time driven, so the two differ by a
fraction of a degree of yaw; nothing in the drawing differs: grid and coordinates, haze, stars, emblems, labels, the sight). `numbers.json` has every run.

## Beyond the records

Two exact changes to the processor path: the haze raster works out each texel's `a` and its root once for the picture and not for every sphere that reaches the
texel (the same values, bit for bit: `tests/galmap-perf.test.mjs`), and the fill cache makes a sphere set's keys once while the set stands (a turning camera asked
for them every frame). Both are small (about 0.5 ms); the records were the finding.

Tried and dropped: keeping the haze picture while the camera moves less than a fraction of a pixel. The benchmark's turn moves the farther spheres 1 to 2 UI
pixels a frame, so it never held; a still map already reuses its picture exactly.

## Reproduce

    node tools/galmap-perf.mjs --renderer cpu --viewport 1211x681 --scale 1 --preset MEDIUM --seconds 8 [--profile out.cpuprofile] [--shots docs/galmap-perf --tag name]
    node tools/galmap-perf.mjs --renderer gpu --gpureal [--mapgpu] --preset MEDIUM
