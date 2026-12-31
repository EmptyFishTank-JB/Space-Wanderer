# The main thread's JavaScript per frame in ordinary play (2026-12-30)

The smoothness push (owner, 2026-12-30: "work on getting some things running smoother"). This round is the processor's side of a frame with the GPU renderer on, in ordinary
play: on foot, flight by a station with its traffic, the hangar, gravitational cruise, a fight, low over a rocky world, the galaxy and system maps. Not the shaders, not the giants'
air and not the first-use hitches (other rounds took those): the steady frame's JavaScript and its garbage.

All numbers here are **SwiftShader on a 4-core cloud container that other agents were loading at the same time** (load average 11 to 15). The JS-side times leave out the calls that
wait for the card (SwiftShader draws inside them; a real card does not), but the processor itself was shared, so they are 2 to 4 times what a free machine gives. The before and after
columns were taken alternately, the same tool on both trees, so the load falls on both alike; the ratios are what carries over.

## The tool: `tools/cpu-frame.mjs`

```
node tools/cpu-frame.mjs [--scene onfoot,concourse,station,hangar,cruise,combat,rocky,galaxy,sysmap | all] [--realgpu] [--seconds 6] [--no-profile] [--no-heap] [--json out.json] [--keep dir] [--eval "expr"]
```

The real game (`index.html`, `?skipmenu=1`, the GPU renderer and the one card frame, the HIGH preset, render scale 1, 960 x 540) in system `mw1:0.-1.-1.4` (a station and a rocky
world, p4), put into each scene in turn. For each:

1. **The frames and the collector, together, nothing else listening**: every `requestAnimationFrame` callback timed minus the calls that wait for the card (`drawImage`, `getError`,
   `finish`, `readPixels`, ... as `tools/scene-perf.mjs` and `tools/golden-run.mjs` count them): median, p90, p99, worst, mean, frames over 16.7 ms; a CDP trace of V8's `MinorGC`
   and `MajorGC` events (each pause, and the heap before and after: the bytes allocated between collections, per second); and how many times a canvas's size was set (each one
   remakes its drawing buffer), with where.
2. **Where it allocates**, on its own afterwards: CDP `HeapProfiler.startSampling` with the objects later collected included, the top functions by KB/s. Never during the timing:
   the sampler itself made a 200 to 900 ms major collection in every scene, which the game alone does not have (the first version of this tool reported them; see below).
3. **Where the time goes**: a V8 sampling profile (0.25 ms) of the frame callback, the top 30 functions by self time, the waits and the collector left out.

The pure parts (`frameStatsOf`, `gcStatsOf`, `selfTop`, `allocTop`) are `tools/cpu-frame-lib.mjs`. The whole run is about 5 minutes here; one scene about 40 s after the page loads.

**For the coordinator, on the RTX 3060 Ti** (each well under 8 minutes):

```
node tools/cpu-frame.mjs --realgpu --no-heap --no-profile --json cpu-frame-rtx.json      # the table: every scene, timing and the collector (about 4 min)
node tools/cpu-frame.mjs --realgpu --scene station,combat,rocky --keep cpu-frame-rtx      # with allocation sites and profiles (about 3 min)
node tools/cpu-frame.mjs --realgpu --scene galaxy,sysmap,onfoot,concourse --keep cpu-frame-rtx
```

For a "before" on the card: `git worktree add ../sw-before 69ae4ddc`, copy `tools/cpu-frame.mjs` and `tools/cpu-frame-lib.mjs` into it, and run the same command there.

## What was found and fixed

| | where | what it was | what it is now |
|---|---|---|---|
| 1 | `src/ui/pilot/galaxy-map.js` `mwRec` | The galaxy map's star records (12,000 of them, a dozen fields read and written each frame) were object literals with a getter of their own (`get station()`, a closure a record). V8 makes such an object with **dictionary (slow) properties**: every field read on every record was a hash lookup, in `galaxyData`, `changed()`, `passes()`, `drawMwStars`. Checked in the page with `%HasFastProperties`: 0 of 3,001 records fast. | A class, `MwRec`, its `station` a getter on the prototype, every field the map and its drawing add later declared in its constructor in one order: 3,001 of 3,001 fast, one shape. |
| 2 | `src/ui/pilot/galaxy-map.js` `galaxyData`, `src/flight/galview.js` `drawn` | Each frame a `Map` of the 12,000 stars (to look up the handful that are always shown) and a `Set` of the 12,000 chosen ids. | A stamp on each record and on each fade entry: the same answers, nothing made a frame. |
| 3 | `src/render/gpu/compose-gl.js` `present`, `post-gl.js` `filmLook` | The card's own canvas was sized to the picture by the frame's present, then to the look's size by the film look: **its size set four times a frame**, its drawing buffer made again each time (on any card). | `src/render/gpu/device-canvas.js`: the canvas only grows, each pass draws in its bottom-left corner as before, and the callers `drawImage` that corner. 0 resizes a frame. |
| 4 | `src/render/gfx.js` `noise3` | A closure made on every call: the biggest allocation in flight (43 MB/s by the station), from the ground's and the maps' noise. | The eight corners written out, the same integers: bit for bit the same values (tested on 20,000 random points, and 2,000,000 here), 2.2 times faster in Node. |
| 5 | `src/ui/pilot/hud.js` | The survey ship's hologram: `shipModel().tris.filter().map()`, thousands of objects, every frame, thrown away (the hologram was kept by its id after the first). | `holoOf` takes a function for its mesh, called only when the hologram is not kept yet. |
| 6 | `src/flight/gpu-models.js` `bakeDynamic`, `writeRecord` | The posed polygons' stream (the lifts' ships, gear and doors): two new `Float32Array`s a frame and a 44-number array for each polygon's record. | `bakeDynamic(list, env, { scratch: true })` from the draw layer: the arrays kept and grown (as it already did with creatures in the stream); a record through one kept buffer. A caller without `scratch` still gets its own arrays (the tests hold two). |
| 7 | `src/flight/hudfont.js` `gridContext` | Every `save()` and `restore()` threw away the HUD grid's cached transform, so the next rectangle asked for `getTransform()` again (a new `DOMMatrix`): 9% of the fight's frame, 6% low over the rock. | A stack of the matrices beside the context's own: `save` changes nothing, `restore` puts back the one of its save (read again if the canvas's size changed since, or with no save of ours to match). The same pixels: 6,000 random saves, restores, moves, scales and fills drawn both ways, 0 bytes differ. |
| 8 | `src/render/hull3d.js` `renderShip` | Walking, the hull's every triangle every frame: an offset array per corner, `poly`, `clip` and a mapped array per triangle, the glass parts' names made again. | A triangle wholly in front of the near plane (nearly all) is projected straight away (the clip gave the same three); no offset array; the names made once. |
| 9 | `src/flight/world3d.js` flats | The settlements' leveled flats were literals with a getter of their own (dictionary properties) and `relief()` reads each one's `n`, `r` and `h` at every height. | A class, `Flat` (fast: tested in a child node with `%HasFastProperties`). |
| 10 | `src/flight/render.js` lamps' halos, `src/flight/hud.js` the shield | Six arrays for each lamp's world point; the shield's 590-point grid made at every hit drawn. | The sums written out in the same order (the same doubles); the grid made once. |

## Before and after

(SwiftShader, loaded machine, JS-side ms a frame; two alternating runs of each tree, `tools/cpu-frame.mjs --no-profile --no-heap --seconds 6`; the GC columns are the trace's over the same 6 s.)

| scene | median, each run | median, mean of runs | p90 | p99 | worst | frames over 16.7 ms | allocated MB/s | GCs minor+major (6 s) | worst GC pause ms |
|---|---|---|---|---|---|---|---|---|---|
| onfoot | 97.5 / 116.7 → 57.1 / 90.9 | **107.1 → 74.0** (-31%) | 158.1 → 115.6 | 419.4 → 170.7 | 649.4 → 200.7 | 22/22, 17/17 → 26/26, 14/14 | 26.0 → 15.6 | 7+1, 6+0 → 6+0, 3+0 | 87.7 → 91.5 |
| concourse | 14.2 / 29.8 → 17.7 / 25.6 | **22.0 → 21.6** (-2%) | 37.3 → 35.2 | 54.1 → 57.8 | 99.5 → 78.0 | 49/210, 89/102 → 90/162, 113/123 | 76.9 → 54.5 | 19+0, 12+1 → 12+0, 12+0 | 253.8 → 16.7 |
| station | 53.6 / 65.1 → 27.0 / 40.5 | **59.4 → 33.7** (-43%) | 91.3 → 44.8 | 102.8 → 60.6 | 117.1 → 74.9 | 22/22, 20/20 → 25/26, 19/19 | 19.0 → 14.2 | 5+0, 4+0 → 4+0, 3+0 | 15.8 → 11.4 |
| hangar | 35.1 / 43.5 → 33.1 / 20.9 | **39.3 → 27.0** (-31%) | 57.3 → 38.7 | 68.1 → 45.5 | 75.1 → 55.8 | 18/18, 23/23 → 13/15, 22/28 | 11.3 → 11.2 | 2+0, 4+0 → 2+0, 4+0 | 14.7 → 16.2 |
| cruise | 67.2 / 73.7 → 43.9 / 28.4 | **70.5 → 36.2** (-49%) | 90.5 → 48.5 | 99.5 → 67.1 | 100.2 → 74.0 | 28/28, 22/22 → 21/22, 31/34 | 15.6 → 10.2 | 5+0, 3+0 → 2+0, 4+0 | 19.4 → 18.4 |
| combat | 57.6 / 72.0 → 52.4 / 37.2 | **64.8 → 44.8** (-31%) | 78.6 → 70.8 | 100.3 → 89.1 | 112.7 → 97.5 | 28/28, 25/25 → 23/23, 29/29 | 21.0 → 12.9 | 5+0, 5+0 → 3+0, 4+0 | 17.4 → 14.6 |
| rocky | 72.2 / 124.2 → 67.9 / 51.5 | **98.2 → 59.7** (-39%) | 115.7 → 100.0 | 439.4 → 622.5 | 729.1 → 1165.4 | 18/18, 11/11 → 12/12, 22/22 | 13.4 → 10.5 | 4+1, 2+0 → 3+1, 4+0 | 82.2 → 215.5 |
| sysmap | 73.3 / 83.3 → 44.1 / 41.2 | **78.3 → 42.6** (-46%) | 109.6 → 60.1 | 563.3 → 317.0 | 578.5 → 559.5 | 22/22, 20/20 → 24/24, 25/25 | 19.3 → 20.1 | 3+1, 7+0 → 7+0, 30+1 | 69.0 → 237.2 |
| galaxy (alone, 3 runs) | 71.6 / 100.0 / 117.4 → 37.3 / 62.9 / 58.3 | **96.3 → 52.8** (-45%) | 142.5 → 88.8 | 181.0 → 339.2 | 201.5 → 458.8 | 61/61, 44/44, 30/30 → 102/106, 49/49, 47/47 | 403.4 → 434.4 | 158+2, 100+1, 108+1 → 186+2, 102+0, 97+1 | 97.1 → 40.9 |

What the table says, read with the load in mind (the same scene varies by up to 2x between two runs of one tree here):

- **The median JS a frame is down 31 to 49% in every scene but the concourse**: the station 43%, gravitational cruise 49%, the system map 46%, the galaxy map 45% (alone: in the
  full run it comes after the rocky scene and both trees gave it only 5 to 10 frames in 6 s), low over the rock 39%, on foot aboard, the hangar and the fight 31%. The target was half
  in the heaviest scenes: the galaxy and system maps and the cruise are at 45 to 49%, the fight at 31% (the shield's pixels, below).
- **The concourse is the processor's own picture** (the walk raster and the CPU picture effects), unchanged by this round; its garbage is down (77 to 55 MB/s).
- **The collector**: the 200 to 900 ms major collections the first version of the tool showed in every scene were its own allocation sampler's, not the game's (the tool keeps them apart
  now). Without it, flight makes 2 to 4 minor collections in 6 s, each 5 to 18 ms here; allocation in flight is 10 to 14 MB/s in this table and 5 to 6 MB/s by the station and in the
  cruise in a quieter run (it was 13 to 21), most of what is left being the worlds' maps made ahead (`world-prep.js`), the constellations' lines and the halos' lists. Not yet near zero.
- **The worst frames** are single hitches of 0.5 to 1.2 s in the rocky, system map and galaxy scenes, in both trees, each with a major collection or a world's map made in the frame;
  they move from run to run and are not this round's change (first-use work, another round's).
- *(Round 2, `docs/engine/cpu-frame2.md`: most of this figure was the bubbles' worker's collections, taken together with the page's; the page's main thread made 162 MB/s. The tool reads the main thread alone now.)* **The galaxy map allocates 260 to 720 MB/s** in both trees (100 to 190 minor collections in 6 s, 6% of the time in their pauses), and the allocation sampler sees only about a sixth of it,
  so its sites are not known yet: the map's drawing (the panel, the stars' layer, the haze and the bubbles' fill) is where the sampler points. The next round for the map.

## The picture

- The card's canvas: the corner is put on the page by `drawImage` with a source rectangle. Drawn one to one (the frame's present) or scaled without smoothing (the PIXEL upscaling, the
  default) that is the same to the bit: checked in Chromium, a pattern drawn on an exact canvas and in the corner of a bigger one over a magenta fill, 0 bytes differ at four sizes. Scaled
  **with** smoothing the browser's filter reads a texel past the corner's edge (2,861 to 8,814 bytes differ in the same check), so there the film look still sizes the canvas exactly
  (`fitDevice`'s `exact`, from `app.js`'s `plan.smoothOut`). In the game, A/B in one page with the clock and `Math.random` pinned: the new way against the old way patched back in differs by
  636 bytes of 2,073,600, at most 2 levels, the same as two frames of the new way against each other (490 bytes, at most 2: something still moves with the clock pinned).
- `noise3`, the lamps' points, the hull's projection, the posed records: the same numbers (tested, or the same expressions in the same order).
- The HUD grid: 0 bytes differ (above).

Zero readbacks: unchanged (no read was added; the card's canvas is still only drawn from by `drawImage`, as before). The gl-check budget: no `getError` added.

## Not done, and why

- **The shield's hologram in a fight** (`src/flight/hud.js` `drawShield`) is still the fight's biggest cost: about 1,300 single pixels a hit, each with its own `rgba(...)` fill
  style, and the canvas parsing each one is most of it (`css()` 27% of the fight's JS here). Strings kept by the alpha's 255 levels would cut it by a quarter but are not the same picture
  (Chromium keeps the alpha as a float: 3 bytes in a million differ by a level); `globalAlpha` instead is not the same either (1 byte in 500,000). The fix is drawing it on the card, which is
  new drawing, not this round's.
- **On foot in the station** the picture is the processor's own: the walk raster's `tri` (24%) and the picture effects on the processor (FXAA 14%, its buffers 8%, bloom). That is the
  render path, not per-frame waste: the processor path keeps what it draws (owner).
- **World preparation** (`typeTextureGen`, `plateTextureGen`, `sampleFace`, `rockColor`, `hash`, `fbm3`) is still a share of most scenes: the worlds' maps made ahead a slice at a time
  (`src/flight/world-prep.js`, 1.5 ms a frame), which is what it is meant to cost; `hash` and `noise3` show up as "allocating" there only where their callers have not been optimized yet.
- **The pilot's `pl` object** (`src/ui/pilot.js`) is a literal with hundreds of getters, so it too has dictionary properties, and every `pl.x` in the pilot's modules is a hash lookup.
  Making it a class is a change to `pilot.js` beyond a line or two (house rule), left for the pilot's next split pass.
- `bakePolysGen` and `writeRecord` in the on-foot profile are the station's high-detail meshes baked the first time they are drawn: first-use work, another round's.
