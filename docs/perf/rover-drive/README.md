# Driving the Beetle toward 60 fps (2026-12-21)

The owner's golden run on the RTX 3060 Ti (`docs/golden/README.md`, "On the owner's RTX 3060 Ti"): space and the glide are 12 to 15 ms; parked on the ground (land, module, stow) 22 to 25 ms;
**drive-out a 32.6 ms median** (p95 65.9, 564 of 1189 frames over 33 ms), drive-back 31.6; the **deploy** step's first frame 475 ms; the first **gravitational-cruise** frame 309 ms. That card is fast,
so the cost was the processor's JavaScript near the ground and the Beetle's own draw. This is what the profile found, what was changed (no picture is meant to change: the one place a look is
traded for time is called out), and what is left.

## How it is measured

- `node tools/golden-run.mjs --renderer gpu --step drive-out --profile out.cpuprofile` plays the steps before the chosen one unrecorded, then records a V8 sampling profile (CDP, 0.5 ms) of **that step only**.
  `node tools/profile-summary.mjs out.cpuprofile --frame-only --game [--spikes 30]` ranks it by self and inclusive time over the samples inside the game's own frame (`src/render/app.js`
  `frame`), the card-waiting calls (`drawImage`, `getError`, `readPixels`, ...) left out. `--frame-only` without `--game` is the benchmark's frame, as before (`docs/perf/cpu-hotspots/`).
- Every step line of the golden run now also gives, per frame of the step: the **JS side** (`js median / p95 / worst`: each `requestAnimationFrame` callback's time less the calls that make the page wait for the card;
  SwiftShader draws inside those, a real card does not; `over8` the callbacks over 8 ms), the **main thread's CPU time** a frame (`thread`: the thread's own run time from CDP `Performance.ThreadTime`, not wall time, so
  not inflated by SwiftShader and the page sharing this machine's four cores; it counts the card's command encoding as well as the game's JS, as a real card's driver does), and `fallbacks`: the frames in which the card's sea or ground
  was not what drew, or the frame was read back, and why (`sea:none readPixels:4`: the processor drew the sea; the `ground:none` and `sea:none` of the first two steps are space and the high drop, where there is
  neither). `--inspect "expr"` prints a page expression after the step (`window.__pilot.dev.stats()` is the last frame's numbers). `--realgpu` works as it did (the installed Chrome on the real card): rerun the same commands with it.
- This machine's processor is not the owner's and the "card" is SwiftShader on the same four cores; **absolute numbers do not transfer, the ratios and the ranking do.** Runs vary by 15 to 25% from one to the next,
  and the machine was shared with other jobs while these were taken: the table below is the quietest pair of runs of several, with a note where a run was not clean.
- A step that was run with a pass of the card left on the processor (the warm-up's time ran out on a busy machine) says so: `WARNING: the warm-up left these passes on the processor`, and its `fallbacks` show it. Those runs were thrown away and repeated.

## Where the time went (before: `drive-out-before-flame.txt`, the profile of the step, ranked)

The driving frame's JS (17.4 s over 417 frames, 42 ms a frame here with the profiler on), by inclusive time:

| share | what | notes |
|---:|---|---|
| 27% | **the aft camera** (`rearView`, `pilot.js`): a second world render by the processor into an 80 x 45 picture, every 0.1 s | in a frame it is drawn, its ground rings, rocks and plants, sea and shadows are most of a frame; the picture was also read back from its canvas (`getImageData`) every frame |
| 17% | the close detail (`render.js detail`): the rocks, stones, plants and herds round the eye, **a template-string key and a map lookup for each of about 4,400 cells of the scan, every frame**, for the card's rocks and plants and again for the herds, and again in the aft camera's render | the same cells every frame |
| 14% | the **wind sea's FFT** (`gpu-sea-draw.js sendWind` -> `sea-fft.js surface`): two 128 x 128 transforms, their slopes, Jacobians, foam and four mips, every frame, for water 3 to 7 km off | the landing site is chosen dry and flat, 3 km clear of any water |
| 11% | **the ships' shadows** (`render.js shadowCasts`, `proj`): the Beetle's 6,900 cast triangles projected, three corners each, with an array a corner, each frame (and again in the aft camera) | |
| 8% | `drawSky`: the sky's gradient per pixel, with a square root a pixel | the card takes the frame's color from this, so it is every pixel, every frame |
| 7% | the ground's frame records (`gpu-ground.js frameRecords`) and the card's ground draw | per triangle of 15 rings, per frame |
| 5% | the Beetle's moving parts: `bakeDynamic`, `writeRecord`, `posePoly` | **when a wheel's travel is not zero (rocks, slopes): up to 26,600 polygons re-posed on the processor, baked into records and 1.4 M vertex floats, and sent (10 MB) that frame**: 70 to 200 ms of the frame in Node |
| 3% | the HUD; 6% the game's own step (`flyStep`, `rockRide`) | not touched |

Parked (land, module): the same list less the Beetle's parts and the aft camera: the sky, the detail, the wind sea and the ground's records, every frame, for a picture that is not changing.

The **deploy** step's first frame (1.5 s here, 475 ms on the card): the Beetle's model unpacked into 57,000 polygons for the full level and 39,000 for the cabin, the levels baked (13 MB of vertices
for the full one) and sent, all in that frame; a garbage collection (about 300 ms in the profile of the step) of the 100,000 small polygon objects follows it. The first **gravitational-cruise** frame: the music director builds the cruise score
the moment the drive engages (`SirensScore`: its 8 s reverb room is 700,000 random numbers made with `Math.random` and `Math.pow`, 60 to 90 ms), the first draws of each pass, and the world maps still in `prepTick`'s queue.

## What changed

1. **The Beetle's moving parts are posed by the card** (`src/flight/gpu-models-glsl.js` `F_XF`, `gpu-models.js` `xfRow`, `gpu-models-draw.js` the `uXf` table, `src/vehicles/trailglass.js` `partIds`, `trailglass-draw.js` `beetlePosed`).
   Each polygon of a moving part carries its part's number (90 parts: the arms, dampers, springs, half shafts, knuckles, wheels, tie rods and levers of six stations, the doors, steps, hatch, flaps, lid, board and steering wheel), the rig's map of each part goes up
   as one row of a small float table (three texels a part, 16 KB), and the vertex shader poses the corners, the normals and the cull points. The static draw no longer leaves any group out, and nothing is baked or sent when a wheel moves. The sums are posePoly's
   (tested: `tests/rover-drive-perf.test.mjs`; a wheel's own roll and steer, the shader's already, come first and the part's map after, which for a wheel (a translation of the hub) is the same as turning about the moved center). `?btxf=0` gives the processor's posing back
   (the polygon as `{ xf: { p, A } }` in the dynamic stream, written straight into it with no polygon made: 135 ms to 65 ms for all six stations in Node), for comparing. The stream's buffer and table are now kept and written over, not made and let go of each frame.
   Photographed before and after (`tools/rover-rock-shots.mjs --gpu`, a wheel on a stone): the same picture (`shots/`).
2. **Far water's waves are worked out less often** (`gpu-sea-draw.js` `windDue`, `ground.js` `seaDistance`, `render.js ground()` passes `seaD` in the sea's numbers): within 1.5 km of the nearest sea vertex of the rings every frame as before; to 8 km one of the two grids a frame in
   four, staggered; beyond, or with none in any ring, not again after the first. The swell's trains, the foam's age and the clouds are the frame's own. *This is the one change of a look:* a wave field 1.5 km or farther
   from the eye (a pixel is 5 m there or more) moves at 15 updates a second, not 60. `WIND_FAR_KM`, `WIND_FAR_EVERY`, `WIND_STILL_KM` at the top of `gpu-sea-draw.js`.
3. **The close detail's cells are kept** (`render.js detailWindow`): the cells with something in them, in the scan's own order, gathered once for a window three cells wider than the scan on each side and walked from the list until the eye leaves it. The same cells as the
   scan in the same order (tested against the whole-square scan over 400 frames of a moving eye, at three cell sizes, and across the antimeridian). For the processor's own render (the aft camera) a rock, stone or plant under half a pixel across is left out: its triangles cover no pixel's middle.
4. **The aft camera** (`pilot.js rearView`, `src/flight/rover-feed.js`): drawn every 0.1 s as before while its cost is under 6 ms, then less often in proportion, to every 0.5 s; its picture read once each time it is drawn, not each frame; its detail and shadows are the cheaper ones above.
5. **The sky** (`render.js drawSky`): a pixel's dots with the up and star directions come from its row's and column's own and its ray's `1/length` kept for the picture's size (`skyTable`); the pixel loop's size and tables are locals (module-level `let`s are read again every
   time round: 3.4 times slower at 640 x 360); and a view that has not moved since the last frame (parked) is copied from the last sky, not worked out. 6.4 ms to 2.5 ms at 640 x 360, 13.4 to 6.4 at 960 x 540, 0.1 ms parked. Bit for bit the formula's (tested).
6. **The ships' shadows' corners are projected once each** (`render.js shadowCasts`, `castTris`): the 6,906 triangles have 4,176 distinct corners: 20,700 projections a frame down to 4,200; the sums are v3's written out, no array a step.
7. **The ground's frame records** (`gpu-ground.js frameRecords`): the corners' grain coordinates once a call, the loop's arrays in locals, no closure; and a ring whose eye has moved under 0.25% of its nearest distance since its records were made (`HOLD_K`) keeps them (the grain is laid on the world; only a triangle's tile step and
   facing could change, at an edge, which the depth test hides): all but the finest rings, most frames, and every ring when parked. The finest rings are made every frame.
8. **The Beetle made ready ahead of its deploy** (`src/flight/beetle-warm.js`, `pilot.js step` through `renderer.warmBeetle(2)` while the ship is in the glide or landed and has a Beetle): the model's load, each level's polygons (`beetlePolysGen`), each baked mesh
   (`ModelStore.meshJob`, `bakePolysGen`) and its card copy, a millisecond or two a frame (the whole of it is 400 to 650 ms, over 70 to 80 frames, the longest slice the one card upload, 60 to 90 ms), as the very objects and labels the deploy frame asks for (tested: the deploy frame bakes nothing new).
9. **The first gravitational cruise's music** (`src/audio/synth.js impulse`): the score's 8 s room with a xorshift generator and a cube without `Math.pow`: 55 ms to 12 ms. (Everything else the profile shows in that frame is one-off JIT and `prepTick`'s queue.)
10. Smaller: the HUD's readout tiles' aft picture is read once a draw; `dev.stats()` on the pilot for the golden run's `--inspect`.

Not touched: `src/flight/roverscreens.js`, `rover-cab.js`, `readoutTiles`/`readoutPolys` and the readout drawing (the HUD job's). `src/vehicles/trailglass.js` changed in `decode` (the part numbers), `beetlePolys` (now a loop over `beetlePolysGen`, the same polygons plus `xf`) and
two exports (`applyAffine`, `applyAffineN`); `trailglass-draw.js` only in `beetlePosed`; `pilot.js` in `roverScreens` (the aft picture read once a draw), `rearView`, the step's one `warmBeetle` line and `dev.stats`.

## Pictures

`tools/rover-rock-shots.mjs --gpu` (the Beetle by the card, a wheel on a stone: the suspension's travel the posing is for) from HEAD and from this tree, `shots/*-before.png`, `*-after.png` and `*-before-after-diff.png` (before, after, and their difference times four): of 518,400 pixels, 116, 56 and 48 differ by more than 16 levels in the three; the rest is the pictures' own dither. The wheel is on the stone, the arms and dampers where they were.

## Before and after, per step (this machine, SwiftShader, 640 x 360)

| step | JS side, ms a frame: median | p95 | worst | main thread CPU, ms a frame | the owner's card before (median) |
|---|---|---|---|---|---|
| gravity-cruise | 16.1 -> **16.65** | 35.8 -> 32.2 | 158.6 -> 123.5 | 22.27 -> 22.43 | 14.6 |
| drop | 9.9 -> **11.7** | 22.9 -> 22.8 | 242.1 -> 344.6 | 13.88 -> 15.97 | 11.9 |
| descend | 22.7 -> **15.2** | 35.2 -> 21.4 | 175.9 -> 65.9 | 25.44 -> 18.92 | 19.7 |
| land | 27.1 -> **16.55** | 41.5 -> 28 | 75.8 -> 30.5 | 28.66 -> 19.73 | 22.5 |
| module | 27.2 -> **14.9** | 31.8 -> 21.1 | 33.4 -> 30.3 | 28.91 -> 19.86 | 22.5 |
| deploy | 30.4 -> **14.25** | 127.4 -> 97.6 | 996.8 -> 275.5 | 66.3 -> 30.75 | 28.8 (first frame 474.5) |
| mark | 41.1 -> **13.75** | 83.9 -> 43.2 | 157.6 -> 104.5 | 36.99 -> 22.32 | 30.0 |
| drive-out | 42.1 -> **13.9** | 85.7 -> 31.1 | 252.8 -> 42.1 | 38.8 -> 21.59 | 32.6 |
| drive-back | 38.95 -> **15.2** | 70.9 -> 37.7 | 446.9 -> 264.8 | 36.14 -> 20.83 | 31.6 |
| stow | 25.9 -> **16.35** | 53.9 -> 44.8 | 53.9 -> 44.8 | 27.97 -> 20.92 | 25.1 |
| liftoff | 18.1 -> **12.7** | 34.4 -> 22.8 | 236.6 -> 71.8 | 20.07 -> 15.62 | 21.3 |

Both columns of each cell are the same run of the golden run (`--renderer gpu --verbose`, 640 x 360, HEAD `d673e58` against this tree, the same `tools/golden-run.mjs`), one after the other on a machine with other jobs running (load 4 to 6),
every pass on the card (the `fallbacks` of both are empty but the first two steps' space and `drive-back`'s 560 read-back frames before). The JS side excludes the calls that wait for the card; it is the wall time of the
rest, so the other jobs' load is in it. The software "card" draws on the same cores, so a frame here is 130 to 280 ms: the golden run's own frame-time columns say nothing about the owner's card, and are not given.
`gravity-cruise` and `drop` are space and the high glide: nothing was changed there that shows (the near ground and sea are not on); their small differences are the run's noise. **Drive-out 42 -> 14 ms of JS a frame, parked 27 -> 16 ms, mark and drive-back 40 -> 14 to 15 ms.**
The first frame of the Beetle's deploy: **997 ms -> 276 ms of JS** (the step's thread time 66 -> 31 ms a frame); its remainder is the garbage collection after the warm-up's 100,000 objects, the first draw of the cab and its readouts, and (here) SwiftShader's own first draws. The first
gravitational-cruise frame is within the run's noise in this table (a worst frame of 160 and 120 ms): what the profile showed in it was the music's score (60 ms, now 12), the first draws of each pass and `prepTick`'s queue of world maps (a 38 ms slice).
**The target "well under 8 ms" is not reached on this machine: the JS side is about 14 ms a frame on the ground**; the owner's processor is faster than this one's, and its frames were 22 to 32 ms with the card nearly idle, so what is left (below) is the next job, not a long way off.

## What is left, in the order the profile ranks it (`drive-out-after-flame.txt`)

Ranked by the after profile of the step (8.8 s in the frame over 448 frames, 19.6 ms a frame with the profiler on; before 17.4 s over 417, 41.7 ms; ranked in `drive-out-after-flame.txt`):

1. **The sky's gradient** (`render.js drawSky`, 12%): now 2.5 ms at 640 x 360 and 6.4 ms at 960 x 540, still a processor loop over every pixel every frame the view moves (0.1 ms parked). Take it to a card pass (a full-screen quad before the ball), or to a half-resolution gradient with a filtered
   copy up; the first is the right one, the frame's color is then the card's from its first pass. Needs the frame's base layer to start on the card.
2. **The aft camera** (`rearView`, 22% of the profile: that is inflated here, because the slow software card runs the game's clock slower than the wall's and so it is drawn more often per second of wall; on a card at 60 fps it is one frame in six to twelve, a spike of 10 to 15 ms): still a second render of the world by the
   processor, its ground rings, its sea's per-pixel shading and its rocks. Draw it on the card (a second frame to a small target) or render it at a smaller size and a lower detail; both change the tile.
3. **The ground's frame records** (`frameRecords`, 5%; its `drawGround` 10.6%): the finest rings change every frame. The tile choice and the facing test are the only parts that depend on the eye: port them to the vertex shader (the grain's phase is laid on the world), and nothing is made on the processor each frame.
4. **The close detail's notes** (`render.js detail` 4.4%, `packPlant`, `slot`): 1,100 plants and 150 rocks a frame are listed and packed again each frame for the card; the card could take the cells' item lists once (an instance buffer per window, positions taken from the eye in the shader) and the frame would send the eye.
5. **The coarse cloud-shade field** (`gpu-clouds.js cloudShadeField`, 4%): 1,400 sun-ray taps a frame where the card's own shade texture is off (`shadowOnCard`); it moves only with the camera and the clouds' slow drift (reuse for a still view, or the card's pass).
6. The HUD (4.6%), the game's step (7%: `flyStep`, `drive`, `rockRide`), the film's pass (2.4%) and the audio's update: each small; the step's 2 ms is the crew and traffic life as well as the drive.
7. On the owner's card: the profile there will say which of these is the card's driver (`texSubImage2D`, `bindTexture` and `activeTexture` are 3% here: the ground's and the sea's tables go up every frame; the frame's passes bind and rebind).

To see it on the card: `node tools/golden-run.mjs --realgpu --renderer gpu --step drive-out --profile drive.cpuprofile` and `node tools/profile-summary.mjs drive.cpuprofile --frame-only --game --top 30`; the step lines now carry `js`, `thread` and `fallbacks`.
