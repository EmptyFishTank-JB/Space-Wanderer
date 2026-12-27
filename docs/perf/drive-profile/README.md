# The Beetle's drive-out profile (2026-12-27)

The TODO's "Now" item 5 and "Rover driving" in Next up: driving the Trailglass Beetle ran at about 30 fps on the owner's RTX 3060 Ti (golden run: drive-out a 32.6 ms median, parked 22 to 25 ms;
`docs/perf/rover-drive/README.md` cut the processor's JavaScript a frame from 42 to 14 ms here, never rerun on the card). This job builds the profile to run on the real card, a breakdown of each
driving frame by part, processor and card, and cuts the biggest processor costs it found while driving. No picture is meant to change.

## The tool

```
node tools/drive-profile.mjs --realgpu [--terrain v1,v3] [--views chase,cab] [--seconds 20] [--profile DIR] [--json out.json]
```

- **The drive.** Earth (`real:sol`), the ship set down on a dry sunlit site with some rise and fall round it (the golden run's kind of site), the Beetle put out by the game's own lift
  (`dev.boardRover`), then driven with the keys through the browser's keyboard (W, S, A, D: the game's own controls and physics) at up to 14 m/s on a weave of plus or minus 40 degrees about its
  first heading, 14 s a swing, so it crosses slopes, rocks and plants. A boulder stops the Beetle by design: it backs off turning and goes round. Each view (the chase camera, the cab) is one leg
  of `--seconds`, after `--warm` seconds of the same drive unrecorded; each terrain (`v1`, the default ground; `v3`, the unified surface's version 3, `?terrain=unified&terrainv=3`) is its own page.
  The system's worlds are made ready first (`world-prep.js prepTick` until nothing is pending, as a session that flew down from orbit has them), so the far worlds' maps are not made in the legs.
- **Per frame** it records the wall time between the game's frames, the JavaScript of the frame (the `requestAnimationFrame` callback less the calls that wait on the card), the main thread's own CPU
  time (CDP `ThreadTime`), the time spent waiting on the card, the readbacks (`readPixels`), and whether the frame was the card's at all (`stats.gpuFrame.tail`; a leg with processor frames is flagged).
- **By part** (`src/bench/section-timer.js`, the methods wrapped listed in `tools/drive-profile-parts.mjs`): the sky, the worlds' balls, the ground (rings, statics, records; the unified surface),
  the scatter (rocks, plants, the flora), the models (the Beetle and the ship; the wheels' posing is the models' vertex shader), shadows, clouds, sea, lights, weather, the cab, the layers, the post
  passes, the aft camera's feed (the second view, with everything it calls), the flight renderer's own (`render`), and `other` (the game's step, the HUD, the audio, the page). A part's processor time is
  its own (the innermost part open takes the moment); its **card time** comes from timer queries (`EXT_disjoint_timer_query_webgl2`) laid end to end through the frame, one ending and the next
  beginning at every part's entry and exit, so the card's work is split by what asked for it and a frame's queries add up to the frame. A query result is a number read once the card says it is ready:
  nothing waits on the card, nothing is read back. **SwiftShader has no timer queries: here the card column is empty**; the owner's Chrome on the RTX has them.
- `--profile DIR` adds a V8 sampling profile of each leg (0.5 ms), its samples inside the game's frame (the card's waits left out) sorted into the same parts by file and function, with each
  part's top functions (`ground records` is `frameRecords`, `ground statics` the rings' tables, `gl calls` the WebGL calls themselves, `gc` the collector). `--glcalls` times every WebGL and 2D call by
  name (what a frame waits in: on SwiftShader it was the offscreen canvas's `drawImage` of the card's picture, the software card drawing). `--inspect "expr"` prints a page expression first.
- On a software card the tool leaves the unified surface's material swatches out (`terrainmat=0`, as the terrain shot tools do) and lifts the frame watchdog's 1.5 s in the served copy of
  `context.js` (a busy machine's SwiftShader frames passed it and the card was given up for the processor); neither is done with `--realgpu`.

## What the profile found (SwiftShader, this machine: absolute numbers do not transfer)

This machine's "card" is SwiftShader on the same four cores, shared with other jobs (load 15 to 22 while these ran), so a frame is 0.6 to 1 s of wall time, nearly all of it the software card drawing
(the waits); the legs have 25 to 40 frames, and the part table's per-frame numbers are noisy. The profiles' totals over a leg are steadier. Ranked by the profile of the default ground's legs before the
cuts (the samples inside the game's frame, the waits and the far worlds' maps left out), the driving frame's own processor work was:

| part | what | per frame here, before |
|---|---|---:|
| ground records | `gpu-ground.js frameRecords`: every finest ring's records made again each frame as the eye drives (`tileFor` with it) | 2.3 to 3.1 ms |
| scatter | the near grass (`flora.js grassFrame`: a template-string key and a map lookup for every corner of every patch, every frame) and the near plants (`nearFrame`) | 1.3 to 3.6 ms |
| shadows | `render.js shadowCasts`: the Beetle's 6,900 cast triangles, an array a corner and a triangle every frame (not cut: see 6) | 0.3 to 2 ms |
| clouds | the ground's cloud shade (`gpu-clouds.js cloudShadeField`, with the volume: four `sunTau` taps a node, 1,372 nodes, each tap the map's cover, the cumulus and the column) | 0.9 ms |
| ground statics | the rings' grids (`groundGrids`, asked twice a frame), their pinned rims copied every frame, and a ring's tables (`staticTris`) made in the frame that crosses into it | 0.5 to 1.2 ms, spikes of 8 ms |
| gl calls | `bindTexture`, `activeTexture`, `texSubImage2D`, `drawBuffers`: the passes' binds and the tables sent | 4 to 6 ms (SwiftShader's; the card's driver is the real number) |
| feed | the aft camera's second view: `checkFramebufferStatus` from the post passes' targets made again at the feed's size and back (the aft feed job's size-paired targets fix it: not touched here) | 2 to 4 ms in the cab |

The unified surface (v3) could not be measured on the card's path here: on SwiftShader its frames passed the frame watchdog (now lifted in the tool's served copy) and, with it lifted, the page ran out
of memory twice on this shared machine (the tool skips a terrain that crashes twice). The legs that did run were the processor's fallback (the tool flags those frames: `WARNING: only 0 of the frames
were the card's`), not this profile's subject. v3 is for the real card's run.

## What changed

1. **The volume's cloud shade from a lattice kept between frames** (`src/flight/gpu-clouds.js CloudShadeCache`, passed by `render-post.js groundCard`). A node's shade is a function of the point of the
   cloud field over its ground (the field moves with the clouds, not the eye), so it is worked out on a lattice of the field's own coordinates (texel u with the drift, v) 160 m apart, each point once,
   and a node reads the four round it. The field there is smoothed to a 700 m footprint at the least, so the lattice is several times finer than anything in it: over a drive the bytes are the direct
   sums' within one level (mean difference 0.000, tested). Only for the volume's shade (the sheet's one tap costs no more than the reading), for nodes at the footprint floor (every one from the ground)
   and without Blackwater's storm; laid again when the world, its cloud map or climate change, when the star has turned 1 mrad, or 40 km on. From the ground: 2.9 ms to 0.74 ms a frame in Node.
2. **A near ring's frame records kept where they hold** (`gpu-ground.js frameRecords`). A triangle's record is its grain laid on the world, its tile's step and whether it is drawn; where the last
   records were made with the same numbers but for the eye, a triangle whose tile and facing are unchanged keeps its record, and only the rest are worked out (into the ring's own copy, `S.rec`,
   copied into the table's rows). The same records as a fresh ring's (tested over a drive). 0.28 ms to 0.10 ms a ring in Node; the finest rings are the ones made every frame.
3. **The near rings made ahead of the eye by its speed** (`render-post.js groundAhead`, `ground.js groundGridsAhead`, `gpu-ground.js staticsAhead` and `staticTrisGen`): where the eye has moved, the
   grids for where it will be half a second on and their tables, 1.2 ms a frame, a row of cells a slice, kept where the frame that crosses into them finds them (it makes none: tested). Nothing when
   parked or flying fast (over 400 m in the half second), nor for the aft camera's view.
4. **The grids made once a frame** (`ground.js groundGrids`: the card's plan before the world's ball and `ground()` after it asked for the same eye's grids; the second call is the first's list) and
   **a ring's pinned rim kept with its grid** (`stitched`: worked out once, not copied every frame).
5. **The near grass's keys as numbers** (`flora.js grassFrame`: a patch's corners and cells by `(face, i, j)` as one number, not a string, in the two maps read four and one times a patch).
6. **A rock's shape key kept on its cell's thing** (`render.js detail`: one string a rock, not one a frame). Tried and dropped: reusing the cast shadows' corner and triangle arrays
   (`shadowCasts`) measured no faster in Node (the young collector takes them cheaply); the shadows are left as they were (the test that they follow the eye is kept).

Not touched: the river files (another job's), the aft feed's (`feed-tiles.js`, the post passes' size-paired targets: another job's), `pilot.js`.

## Before and after (SwiftShader, this machine, 640 x 360 at render scale 1, HIGH)

**In Node, interleaved** (the base tree `ba29aa0c` and this one in one process, three rounds of 300 frames each, the medians; the rover's ground shot of the parity set driven at 14 m/s:
the grids asked twice, the card's plan and every ring's records; the volume's cloud shade on Earth from 2 m; this machine under load 17 to 20, so the rounds vary by a factor of two):

| a frame's work (ms) | before | after |
|---|---:|---:|
| the grids, asked twice (`groundGrids`) | 0.40 | 0.19 |
| the plan and every ring's records (`planGround`, `frameRecords`) | 2.36 | 1.89 |
| the volume's cloud shade (`cloudShadeField`) | 2.99 | 1.05 |
| one finest ring's records alone (`frameRecords`, 1,000 calls) | 0.28 | 0.10 |

**In the game** (`node tools/drive-profile.mjs --terrain v1 --profile`, before and after, the default ground): the per-frame totals of the frame's JavaScript are not comparable between the runs
(the machine's load moved between them: the same legs' JS a frame went from 50 to 63 ms in one run to 72 to 106 in the next, with frames of 0.8 to 1.5 s); what the profiles do show is the cut
functions' share: the records 2.5 to 3.4 ms a frame before, 1.3 to 1.9 after; the cloud map's own taps (`cloudParts`, `sunTau`) from 0.6 to nearly none (the lattice reads); the grids' rims and the
twice-asked grids (`stitched`, `groundGridsGen`, `groundMemo`) 0.3 to 0.6 ms to under 0.3. Readbacks: 0 in every frame of every leg, before and after.
Frame times here are SwiftShader's and this machine's; the owner's processor is faster and the card does not draw on it.

## What is left

- **The card's own numbers**: run `node tools/drive-profile.mjs --realgpu --profile drive-prof --json drive.json` on the owner's RTX. Its card column is the first look at where the card's time goes
  while driving (the Beetle's 139,000 posed triangles in the models' vertex shader, the ground, the flora, the post passes), and its `gl calls` part the driver's cost of the binds and uploads.
- The sky's gradient as a card pass (the TODO's item 5): still the processor's loop over every pixel while the view moves.
- The aft camera's second view: the post passes' targets made again at its size (`checkFramebufferStatus`): the aft feed job's size-paired targets, when merged.
- The finest rings' records' remaining work is the facing and tile test a triangle a frame: the vertex shader could take it (the grain's phase is world-fixed), as the rover-drive README said.
- The near plants (`flora.js nearFrame`): an object or two a plant a frame for 1,000 plants.
- The HUD's hologram (`holo.js holoRaster`) in the chase view: drawn each frame.
