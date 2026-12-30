# Frame time at and near the worlds' surfaces (2026-12-30)

The owner's smoothness push ("get the game running smoother"): this round is the frame near a rocky or an ocean world's ground on the card (the near ground, rocks,
plants, cities, lakes, weather, the air, the rover, on foot), the world from orbit and the descent from orbit to the ground. Target: every surface view under ~10 ms
on the owner's RTX 3060 Ti and no frame over 16.7 ms during the descent.

**Built and measured on SwiftShader** (this container: a software card on four shared cores, load 13 to 15 from other jobs). Its frame intervals are the emulator's
drawing (0.1 to 2.5 s a frame), not the RTX's; the frame's own JavaScript (the requestAnimationFrame callback less the calls that wait on the card) and the processor
cuts measured in Node are what carry over. The RTX numbers are the coordinator's runs (below).

## The tool: `tools/surface-perf.mjs`

```
node tools/surface-perf.mjs --realgpu --views sol   --json sol.json     # Earth from orbit, a forest, Mars, the Moon, the descent, the Beetle (about 5 min)
node tools/surface-perf.mjs --realgpu --views mavis --json mavis.json   # Damian 1020's coast, Blackwater, Port Merrow from the air and on foot (about 4 min)
node tools/surface-perf.mjs --realgpu --views descent --profile prof    # one view, with a V8 profile ranked by part
git worktree add ../sw-main origin/main && node tools/surface-perf.mjs --realgpu --views sol --root ../sw-main --json sol-before.json   # the before
```

The views (`tools/surface-perf-views.mjs`), each in the real game (index.html), the clock moved on to a morning there:

| view | what |
|---|---|
| `orbit` | Earth from 1,200 km over its day side, toward the horizon, drifting at 3 km/s |
| `forest` | a temperate forest on Earth (50.5 N, 10 E) from 28 m, drifting at 12 m/s |
| `desert` | Mars from 25 m, drifting at 12 m/s |
| `moon` | the Moon's craters and rocks from 12 m, drifting at 6 m/s |
| `rover` | the Trailglass Beetle driven by the keys at up to 14 m/s on a weave over dry ground on Earth (the chase view) |
| `descent` | from 100 km to 100 m over 20 s, even in the logarithm of the height, over an Earth coast, looking forward and down (near-descent.mjs's path) |
| `coast` | Damian 1020's coast (Tideglass reef) from 30 m, drifting toward it |
| `storm` | Blackwater from 900 m inside its reach, looking into it, drifting at 40 m/s |
| `city` | Port Merrow on Tamsin by day along a street at 40 m, drifting at 15 m/s |
| `foot` | on foot in Port Merrow by day, walking along a street |

The place views use the free camera (it holds the game's clock still but draws the whole frame) moved a little every frame, so the ground's rings, the plants' cells and
the rocks move as in play. Before measuring, each view's worlds are made ready where it is (`world-prep.js prepTick` until nothing is pending, as a session that came
down from orbit has them); the descent is made ready at 100 km only, so its streaming is measured. Then `--warm` seconds unmeasured, then the measure.

Per view it prints: the **frame interval** (rAF to rAF: median, p90, p99, worst, frames over 16.7 ms and 33.3 ms), the **JS** of the frame (same statistics), the
**card's own time** where the browser has timer queries (a real card's Chrome; SwiftShader has none), the **world preparation's** ms a frame (`prepStats`: terrain, maps,
the sea's spectra, the ground's grids made ahead: "tiles") and its worst frame, readbacks, the frame's **parts** by processor and card time (the methods
`tools/drive-profile-parts.mjs` wraps), and the five worst frames with their top parts. After each system: the cost of the game's own save (it runs every 5 s in a frame).

Options: `--profile DIR` (a V8 profile a view, ranked by part), `--shots DIR` (a still picture of each place view at its start and of the descent at 100 km, 10 km, 1 km
and 100 m, the film's grain off: for before/after differences; `--shots-only` skips the measure), `--glcalls` (WebGL calls a frame by name, the redundant binds, and where
the calls come from), `--cardsplit` (diagnostic: the card finished at every part's edge), `--pagejs 'code'` (page code before the views; `window.__spDump()` printed after
each), `--serve-replace 'path|from|to'` (a change in the served copy only, the file untouched: a fix tried in the picture), `--root CHECKOUT` (serve another tree).
On SwiftShader the views move by frames (1/60 s a frame, the descent 1/20 s), not the clock, so a second-long frame moves the eye as far as a player's frame does
(`--realtime` for the clock), and measure `--frames` frames (90; the descent its 20 s at 20 a second).

## What it found (SwiftShader, before)

The frame's JS on this machine (load 13 to 15; the owner's processor runs these perhaps 2 to 3 times faster): orbit 7.5 ms, Mars 14, the Moon 10, the forest 29, the
Beetle 42, the descent 31 (p99 154), Damian's coast 38, Blackwater 39, Port Merrow 40. The card's work SwiftShader shows (its frame interval) is 15 to 20 times the
desert's in the forest, the coast, the storm and the city: the plants, the sea and the clouds, the city's boxes. The RTX's earlier runs had the sea at 1.6 ms and the
ground views at 2 to 7 ms, so on the real card the processor is the larger share, as the earlier rounds found.

What the profiles named, again and again, across the views:

- **A world's texture looked up by building its key.** `celestial.js texture()` built the cache key's strings (`lookKey`, `texKey`, and for a generated world
  `defaultVersion()`, which read `location.search`, a string the DOM builds each time) and moved the entry to the cache's end, on every call. A map world's sea test
  (`world3d.js wetAt`: Earth) calls it per sample: every ground vertex, every shore lattice point (65,536 a region), every plant and rock cell. 6 ms in one descent frame.
- **The close detail's cells keyed whether or not they hold anything.** `render.js detail()`: a template-string key and a map lookup for every cell of every layer's
  window (about 6,000) each time the window is gathered, though most cells' dice say empty.
- **The close detail gathered all at once when a layer comes into reach.** Coming down, the boulders' layer appears at 980 m, the herds' at 730 m, the plants' at 240 m:
  that frame worked out the whole window, a thousand of the ground's heights.
- **The near plants' list made objects.** `flora.js nearFrame`: an object of eleven numbers a plant a frame, then a copy of it with the fade (two in a crossfade).
- **The far trees gathered from orbit.** `gpu-flora.js prepare` ran the far list's gather (2.5 ms a frame, 7.5 while nothing stands) all the way down, though its trees
  fade out past 3.2 km of the eye in their shader (`gpu-flora-glsl.js`): from higher none of them can show.
- **WebGL calls**: 1,500 a frame on Mars, 2,700 to 3,100 in the forest, 3,700 to 4,100 in Port Merrow. Of those, the flora set its four instance attributes three calls
  each per mesh group (`enableVertexAttribArray`, `vertexAttribPointer`, `vertexAttribDivisor`: 600 a frame), the city per tile (1,300 a frame), though the vertex array
  keeps the enable and the divisor. Redundant binds (the same texture, program, framebuffer, vertex array) are only about 100 a frame.
- Smaller, every frame: `gpu-ground.js pow2` (the grain's tile, per triangle: `2 ** Math.round(Math.log2(v))`), the ring tables' corners and faces as arrays per triangle
  (`staticTrisGen`: a ring's table is made as the eye moves).
- Not the problem: the game's save every 5 s (0.1 to 1.9 ms), the world preparation's slices in steady flight (0.2 to 1.6 ms a frame).

## What changed (the same picture: see "Pictures")

1. **The texture's key kept with the body record** (`celestial.js texture()`, `texMemo`): the key, the texture and what it was made for (the seed, the look, the address's
   version for a world without a look), so a texture already made is found with one map read and no strings; the long way (`texStats.slow`) only when it misses.
   **The address read at most every 200 ms** (`terrain-version.js defaultVersion()` with no argument). `wetAt` on Earth: 131 ms to 85 ms for 200,000 calls in Node;
   a ring's static table 2.85 ms to 1.93 ms.
2. **The close detail's dice first** (`render.js detail()`): a cell whose dice say empty returns at once, no key, nothing kept; only the cells with something are keyed and kept
   (the same items, in the same order).
3. **The close detail's cells worked out ahead** (`render.js warmCells`, `DETAIL_WARM`): from three times a layer's reach-height down, the window's cells round the eye are put
   through the same cell function a slice a frame (0.6 ms of the frame for all layers), so the frame the layer comes into reach gathers the window from cells already made.
   Begun again when the eye has moved past the kept cells.
4. **The near plants' records pooled** (`flora.js nearFrame`, `packRec`): what does not change with the eye (the plant's frame, size, yaw, phase, tint, stiffness, the variant)
   kept with the plant; a frame's record is one of a pool kept between frames. The same instance buffer, byte for byte (checked over 120 frames of a moving eye).
5. **The far trees gathered from 6.4 km over the ground down** (`gpu-flora.js FAR_GATHER_K` = 2 times `FAR_REACH`).
6. **The instance attributes pointed, not set up, per draw** (`gpu-flora.js instPointers`, `gpu-city-draw.js draw`): enable and divisor once (the vertex array keeps them),
   four (flora) or three (city) `vertexAttribPointer` calls a group or tile; the city's tiles whose runs follow one another in the buffer are one draw. Forest 3,110 calls a
   frame to 2,665.
7. **`pow2` from a table** (`gpu-ground.js`): the same numbers (0 differences over 2 million values), 3 times faster. **A ring's static table in locals** (`staticTrisGen`):
   the corners, edges and normal as numbers, not arrays, the sums in the same order (the same table: a checksum over every ring of two ground sets).

## Pictures

## Numbers

## Not done, and for the owner

- **Damian 1020's clouds by day as big blocks** (the TODO): it is **Blackwater's towers** (`gpu-sea-glsl.js SEA_FS_STORM`), seen from the coast 42 km south of the squall: a
  gray mass with a flat base and hard vertical sides and a seam. With the storm pass off (`--pagejs` making `GpuSea.stormBlockOn` false) the block is gone and the sky is the
  cumulus deck; with the clouds' volume off (`?cloud3d=0`) or the old deck (`?cloudlayers=low`) it stays. Not the ray's reach through the storm's ellipse (widened from 1.35 to
  1.5 times the core in the served copy: unchanged) and not the storm's cover grid (bypassed for the analytic cover: unchanged). The shader is the D3D rework's file, so it is
  left there: the next look is the march's hit and its binary search at the walls (`twInside`, `edge`) from far off, where the steps are 2 to 3 km.
  Pictures: `docs/engine/surface-perf/storm-block-*.png`.
- **Card time on the RTX**: the tool's card column and parts need the owner's run; SwiftShader cannot say which pass is dear on a real card.
- The post passes bind and unbind every input per pass (200 to 430 bind calls a frame, `post-gl.js smallPass`): a shared file and a guard against feedback loops; left.
- The shore's lattice for the near sea (`shore.js`, through `gpu-sea-draw.js sendShore`): 1.4 ms a frame of the descent here, now cheaper through the texture's key; its
  driver is the sea's file (the D3D rework's), so its pacing is left as it is.
