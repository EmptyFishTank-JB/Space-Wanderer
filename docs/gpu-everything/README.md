# Everything on the graphics card: state and audit (2026-12-23)

## The rule and its check

In a flight frame with the one GPU frame on, nothing is read back (`readPixels`) and no processor-drawn picture is sent up (the raster, a layer of it, or a canvas of its size). Records
(points, instances, tables) do not count. `node tools/golden-run.mjs --renderer gpu` now checks this for every step (the step fails if any frame breaks it) and ends with one line:

```
CARD ONLY: PASS (5244 card frames, 0 with readPixels, 0 sending a processor picture)
```

(SwiftShader, on a machine at load 10 to 12, so the frame times of that run mean nothing. `mark` and `drive-out` fail their own checks here, the waypoint entry, as before this work; their
frames were still counted and were clean.) The golden run also raises the warm-up watchdog's limits now: on a busy machine SwiftShader left the sea on the processor, which is not the
game's fault. `stats.gpuFrame.sentPictures` names what went up.

Since 2026-12-29 `stats.gpuFrame.readbacks` and `readPixels` also count what anything else in the frame read back (`src/render/gpu/readback-watch.js`), and `tools/readback-hunt.mjs` looks for
readbacks and waits nothing in the page counts (the browser's own, by a trace): [readback-hunt.md](readback-hunt.md).

## What fell back, and what was done

The golden run on the owner's RTX logged `readPixels:2` in descend, land, drive-out, drive-back and liftoff. The sync reasons (`stats.gpuFrame.syncs`, now in the golden run's `fallbacks`)
show a list of worlds drawn by the processor, each sync 2 `readPixels`:

| why the worlds went to the processor | fix |
|---|---|
| a list with specks and no disc was no run (`planRun` started only at a disc), and specks before the first disc were drawn by the processor | in the one GPU frame a run starts at a speck, and runs follow one another until the list ends |
| a star's speck ended a run | drawn by the card (white point, then its 7 px glow) |
| a run, giant, water world or model scene "not worth the trip" (`worthSending`, `MIN_GIANT_PX`, `MIN_PX`) | in the one GPU frame there is no trip: always sent |
| a giant's disc under 4096 px (Saturn or Neptune far off) | the same |

Also moved: **the sky** (`drawSky`: the air's gradient, nebulae, band, stars, halos, constellation lines, companion) is now `src/flight/gpu-sky.js`, a full-screen pass and one points draw.
It was the one processor picture uploaded every flight frame. The processor's `drawSky` costs 2.4 ms (space) to 5.9 ms (in air, moving view) in Node at 320x180; the card's is within 1
level on 100% of pixels (`node tools/gpu-sky-check.mjs [--realgpu] --shots docs/gpu-everything/sky`; pictures there, processor left, card right).

## Audit: what the processor still draws

Costs: "per frame" is what runs in the usual frame; times not marked were not measured here. The RTX numbers are from `docs/perf/cpu-hotspots/` (whole-frame processor time of the benchmark's
scenes, before this work).

| where | what the processor draws | when | cost | plan |
|---|---|---|---|---|
| flight | worlds the card refuses (`canDraw`: a seas world's disc that is neither the ocean pass's nor the ground's ball; detail too fine) | rare; not seen in the golden run | a readback and a `sphereFill` | widen the ocean pass (oceans' area: `gpu-ocean.js`) |
| flight | the sea, where `canDrawSea` says no or the warm-up skipped it | near water only | readback plus the `SeaPass` (tens of ms) | oceans' area |
| flight | the ground with a ring holding water (`canDrawGround`) | rare | readback plus the rings | terrain / oceans |
| flight | ships' shadows over processor sea; more than 6 casts without the card's effects | rare | readback | follows the sea |
| flight | creatures and specks with the leftovers off or in a processor giant air; a corona outside a run; night vision or a haze with no post passes; >12 streaks | fallbacks only | readback | none needed on a capable card |
| flight | herds the models pass did not take (`herdsCpu`), a lens-bent model, a shipyard cockpit when the pass is not sent | black hole, fallbacks | a layer upload | lens-bent models: draw them in the models pass and bend in the lens pass (one stage) |
| flight | detail scan (rocks, plants, herds records), ground ring records (`frameRecords`), models' instance records | every frame near ground | records, no picture; ground rings were 32% of a 30 ms city frame before the reuse of grid vertices | record reuse when the eye has not moved; not done |
| flight | ground cloud shade: the coarse field (`cloudShadeField`) where the full shadow volume is off | low settings only | a small upload a frame | cache by (cell of eye, time step); clouds' area |
| driving | ~~the rear camera feed on the processor, read back for the cab's tile~~ **done 2026-12-26** (below, "The aft camera"): with the real model's cab and the one GPU frame the card draws the feed into a texture of its own and writes the tile on the card. Still the processor's: the old flat cab (the Beetle model off), which draws the processor's feed as before | Beetle cockpit view | | |
| helm and walking | the whole interior (`src/walk/render.js` on `raster.js`), people, fx, AO/fog, and the hull through the glass (`render/hull3d.js`). **Since 2026-12-26** (below, "The bridge's effects on the card"), where the view outside is seen (the helm, a window), they are drawn onto a clear canvas and laid over the view inside the card's frame, and the picture's own effects run there. **Since 2026-12-27** (below, "The helm's interior on the card") the card draws that interior itself there: the raster writes its triangles down, the hull its own, and the card draws, occludes, fogs and tints them inside its frame; nothing filled on the processor, no picture sent up. With no glass in view the picture is the processor's alone (its effects on the processor's own memory, uploaded by the film look) | every frame aboard | hangar 10.4 ms, drum 8.2 ms CPU on the RTX machine (before) | the rooms with no glass in view (below) |
| stations, concourses, promenades | the same walk renderer | every frame | as above | the same |
| surface and voyage scenes behind glass (`drawSpaceScene`, `drawSurfaceScene`) | 2D canvas, when there is no live `outside` | some walk views | not measured | with the walk pass |
| speeder and races | the card's (stages 1 to 4), effects as records | | | |
| maps, menus, HUD, panels | 2D canvas UI layer (not the picture). The galaxy map is one card frame since 2026-12-24 (`docs/galaxy-map/gpu-stage3.md`: no readback, no processor picture, one `drawImage` into the layer); the system map, menus, HUD and panels are drawn on the layer | when open | | the rest on 2D for now (TODO, "Everything on the GPU") |

### The helm bridge's interior on the card (done 2026-12-27, below)

The plan was: `Raster.poly` records triangles instead of filling them, picking tested at the center pixel only; a card pass draws them inside the flight frame; `hull3d.js` records the same
way, drawn before the interior; AO and fog as passes. That is what was built (below, "2026-12-27: the helm's interior on the card"), as a pass of its own rather than in the models'
pass: the interior's triangles are screen-space already (the walk's own lens and clipping), so drawing them as they are keeps the processor's picture pixel for pixel.

## 2026-12-26: the aft camera, the bridge's effects, the fallback, and the audit

All measured on SwiftShader (`?gpureal=1`: the software card taken as a real one for every pass), so frame times are for shape only; nothing here has run on the owner's RTX.

### The audit (`node tools/gpu-audit.mjs [--all] [--preset HIGH] [--realgpu]`)

The real game (index.html, RENDERER on GPU, the one GPU frame), one page, the main views in turn: on foot aboard, on foot on the station's concourse, flight (chase view over p4),
the helm's bridge, the galaxy map, the system map, the Beetle's cab (its aft camera tile on the glass), the station's hangar hall from inside; `--all` adds the Beetle at night, Earth's
land, its sea and a descent from 9 km. A probe put in the page before the game loads (`tools/gpu-audit-lib.mjs auditProbe`) counts, frame by frame, every way the picture can leave
the card: every WebGL `readPixels` (whoever makes it), every `getImageData` of a 2D canvas the browser may keep on the card, and every `drawImage` of the card's picture into a canvas
the game keeps in memory (`willReadFrequently`); reading a canvas that is the processor's own memory is counted apart (`cpuReads`), not a failure. Each count carries the line of the
game that made it. A view fails if any frame of it, after its settling time, has a readPixels or a readback, and the run prints one line, `GPU AUDIT: PASS|FAIL (...)`, and exits 1 on
FAIL. `tests/gpu-audit.test.mjs` runs the probe on stand-in browser objects and checks the counters, the verdict, the summary and the table (fast, no browser).

Per view, readbacks a frame (most / mean) and readPixels a frame, before (main at c73a949e, the audit tool copied in) and after this work, HIGH preset at 1X, `--all` (`audit/before.json`,
`audit/after.json`; the pictures of each view are `audit/<view>.png`):

| view | before: result | before: readbacks a frame (most / mean) | before: readPixels a frame | before: cause | after: result | after: readbacks a frame | after: readPixels a frame |
|---|---|---|---|---|---|---|---|
| onfoot (on foot inside the survey ship) | FAIL (23 frames) | 1 / 1 | 0 / 0 | flight/render-post.js:377 (23 of 23 frames) | PASS (32 frames) | 0 / 0 | 0 / 0 |
| concourse (on foot on the station's concourse) | PASS (31 frames) | 0 / 0 | 0 / 0 | - | PASS (31 frames) | 0 / 0 | 0 / 0 |
| flight (the ship in flight over p4, chase view) | PASS (26 frames) | 0 / 0 | 0 / 0 | - | PASS (26 frames) | 0 / 0 | 0 / 0 |
| bridge (the survey ship's bridge from the helm, p4 through the canopy) | FAIL (19 frames) | 1 / 1 | 0 / 0 | flight/render-post.js:377 (19 of 19 frames) | PASS (20 frames) | 0 / 0 | 0 / 0 |
| galaxy (the galaxy map) | PASS (21 frames) | 0 / 0 | 0 / 0 | - | PASS (18 frames) | 0 / 0 | 0 / 0 |
| sysmap (the system map) | PASS (26 frames) | 0 / 0 | 0 / 0 | - | PASS (29 frames) | 0 / 0 | 0 / 0 |
| beetle (the Beetle's cab by day, the aft camera's tile on the glass) | FAIL (19 frames) | 1 / 0.21 | 0 / 0 | ui/pilot/view.js:168 (4 of 19 frames) | PASS (17 frames) | 0 / 0 | 0 / 0 |
| station (the station's hangar hall from inside (flight renderer)) | PASS (17 frames) | 0 / 0 | 0 / 0 | - | PASS (19 frames) | 0 / 0 | 0 / 0 |
| night (the Beetle's cab at night on p4, its lamps on the ground) | FAIL (20 frames) | 1 / 0.5 | 0 / 0 | ui/pilot/view.js:168 (10 of 20 frames) | PASS (19 frames) | 0 / 0 | 0 / 0 |
| surface (Earth's land by day, 30 m up (ground, haze, the ship's shadow)) | PASS (19 frames) | 0 / 0 | 0 / 0 | - | PASS (20 frames) | 0 / 0 | 0 / 0 |
| sea (Earth's sea, the sun low, 20 m up) | PASS (17 frames) | 0 / 0 | 0 / 0 | - | PASS (17 frames) | 0 / 0 | 0 / 0 |
| descent (Earth from 9 km up (clouds, the air's haze)) | PASS (17 frames) | 0 / 0 | 0 / 0 | - | PASS (20 frames) | 0 / 0 | 0 / 0 |

The failing views before were the ones the brief named: at the helm (and on foot aboard where a window is in view) the card's picture was copied into the processor's canvas every frame for the app's bloom, FXAA, sharpening
and palette (`render-post.js` drawImage into the canvas `app.js` keeps in memory), and in the Beetle's cab the aft camera's 80 x 45 picture was read back from its canvas at the
tiles' rate (`ui/pilot/view.js`, about every fifth frame). On the ULTRA preset (SSAA, AO) the six views tried (flight, bridge, Beetle, station, surface, descent) are clean after too.

### The aft camera (`src/flight/card-feed.js`)

With the real model's cab and the one GPU frame, the aft camera is drawn by the card: a flight renderer of its own (`GraphicsRenderer`, the same passes as the view) draws the rear
view into a GpuFrame of its own, lent to every pass for that draw (`frame.js withFrame`: every pass asks `frameOf(dev)` and gets it), at the feed's old size, 80 x 45, as often as the
processor's feed was drawn (`rover-feed.js`: every 0.1 s, less often where it costs more), on the byte color mode, and ended without a page canvas, effects of the app or the eye
(`gpuTail` with `o.post.feed`). The tile on the glass (64 x 30 texels at 1X) is drawn once by the processor as its label over a key (`roverscreens.js FEED_KEY`, alpha 1 of 255),
and the models' own fragment shader shows the feed's picture where it reads the key (`feed-tiles.js`, `gpu-models-glsl.js texel()`: the picture on its own unit, `SAMPLERS.uFeed`,
the tile's entry marked in the rectangle table), scaled by the whole texel as the processor's tile did, the label elsewhere. Nothing read back; nothing sent but the label, once; and
nothing drawn into the atlas (since 2026-12-27, below). Without a feed picture `uFeedP` is 0 0 and the tile shows its own texels. Where the card cannot draw the feed (no card frame, a lost card) the processor's
feed and tile come back as they were; `?cardfeed=0` asks for them.

`node tools/aft-feed-check.mjs [--realgpu]`: the tile from the same state both ways (`aft/aft-tile.png`, the processor's left, the card's right, 6x): the same framing, label and
size; the card's picture is the card's look (its ground lit by the lamps as the card lights it), a mean of 15.9 levels from the processor's. Frames with a readback: 5 of 24 with the
processor's feed, 0 of 23 with the card's. The feed's last draw cost the processor 11.3 ms, one draw every 0.14 s, on SwiftShader on a loaded machine (its prep and the GL calls, much
of it SwiftShader's own; 6.7 ms in an earlier run); on a card the 80 x 45 frame's passes are tiny, but the draw's processor side (the scene's preparation for a second eye) lands in one
frame of about seven, as the processor's feed did. The frame times of the whole cab (216 against 219 ms) are SwiftShader's, within its noise.

### 2026-12-27: the aft feed's cost on the card

On the owner's RTX 3060 Ti the card's feed passed (no readback) but its frames took 9.5 ms against 6.1 ms with the processor's feed. Counting the GL calls of each frame both ways
(SwiftShader, the same placing as `tools/aft-feed-check.mjs`) showed two costs that only the card's feed had:

- **Every frame, not only the feed's**: the tile was written by a pass of its own into the models' atlas (`feedTiles`): an 8192 x 8192 RGBA8 texture (256 MB) attached to a framebuffer and
  drawn into, then sampled, and written by `texSubImage2D` the next frame (the glass HUD's texture goes up every frame). The processor's feed never made the atlas a render target. A
  frame without a feed draw had the same GL calls both ways but for that pass (two attachments, a switch of target and a draw), so the gap in the median frame was there. Now the
  models' shader reads the picture itself (above): no pass, no switch of target, the atlas only sent to and sampled, as with the processor's feed.
- **Each feed draw**: the targets a pass keeps at the frame's size were made again twice (80 x 45 for the feed, then the view's size): the shadows' mask here, and in other places the
  post passes' small copies (`post-gl.js small`), the depth snapshot, the compose layers, the smoke's density target, the sea's half-size targets; each new framebuffer's completeness
  asked of the GPU process (a round trip). They are now kept for two sizes (`src/render/gpu/size-pair.js`, `sizedPair`): the view's and the feed's swap, a third size lets the oldest go.

After (SwiftShader, GL calls a frame): a plain frame with the card's feed makes the same calls as with the processor's feed, and no frame attaches the atlas or makes a texture or a
framebuffer. `tools/aft-feed-check.mjs` now fails where either comes back (`tools/aft-feed-lib.mjs feedStructure`), and prints where the time goes: frames with and without a feed draw,
the processor's time a frame and, where the browser has `EXT_disjoint_timer_query_webgl2` (a real card), the card's, with the GL counts (`numbers.json` `cardBreakdown`,
`cpuBreakdown`). `tests/aft-feed.test.mjs` guards both on a stand-in context. On SwiftShader (`aft/numbers.json`): PASS, 0 of 22 card frames with a readback; a plain frame
37 target switches and 38 draws with either feed, a feed draw's frame 61 and 51 with the card's (its 10 passes at 80 x 45), none of them making a texture; the tile as it was (the
same picture, 17.07 levels from the processor's on average both before and after). SwiftShader's frame times say nothing here (its card is the processor). The RTX run decides how much of the 3.4 ms this was:
`node tools/aft-feed-check.mjs --realgpu`.

### The bridge's effects on the card (`src/walk/render.js`, `render-post.js gpuTail` `o.cover`)

Why the bridge had `frameState.fx` null and its bloom on the processor: the walk draws the view outside first (the flight renderer, through `outside`), then the hull and the interior
over it on the canvas. The card's frame ended before the interior existed, so it could not run the picture's effects (they must see the interior too), and `outside` did not pass the
app's `fx`; the app then saw no effects done on the card and kept its picture in memory, so the card's picture was copied back every frame and bloom, FXAA, sharpening and the palette
ran on the processor.

Now, where the view outside is seen and the card's frame is on, the walk draws the hull and the interior (with its AO and fog, the room's tint and the heat strobes) first, onto a clear
canvas of the picture's size, and hands it to `outside`, which passes it with the app's `fx` to the flight renderer. The card's frame ends the view outside as it would alone (its
tone curve; on the float frame its boundary, glare and eye), lays the canvas over it, and runs SSAA's average, bloom (the byte bloom: the picture is past the float frame's end there),
FXAA, sharpening, the motion blur and the palette on the whole, in the order the processor's effects had. `outside` says whether the card did; where it did not the walk draws the
canvas on the picture itself (source-over is associative: the same picture). `?cover=0` gives the old way.

`node tools/bridge-card-check.mjs [--realgpu]` (`bridge/bridge.png`, old left, card right): from the same state the two pictures differ by a mean of 0 levels, at most 1, on HIGH;
frames with a readback: 27 of 27 the old way, 0 of 20 now. The interior is still the processor's raster, uploaded once a frame (one canvas): drawing it on the card is the plan above.
On a frame where spaceView draws on the canvas after the card's picture (the old tunnel's way into a jump and the way out of one) the cover is not handed over: the old way serves those
frames (one readback each), so the tunnel never lands over the interior. Continuum's jump is the card's, inside the frame, and keeps the cover.

### The `readPixels:2` fallback: what still triggers it

`readPixels:2` is one `cpuSync` of the frame (`render-post.js`): the card's color and depth brought back because a processor drawer must draw into the frame. After the 2026-12-23
fixes the golden run on the RTX logged none (`docs/rtx-runs/2026-12-24.md`), and the audit finds none in any of its twelve views on HIGH (nor in the six tried on ULTRA). What can still call it, from the
code (each sync names its reason in `stats.gpuFrame.syncs`, which the audit prints):

| reason | when | done |
|---|---|---|
| `ground` | more than 8 lamps round the eye (`canDrawGround`, MAX_LAMPS): a speeders' race at its grid (a hover glow under each racer within 420 m, the headlight, the ship's landing light), the Beetle's four lamps with a race or the skiff | **removed**: the card's ground takes the 8 lamps whose pools come nearest the eye (`gpu-ground.js nearestLamps`), as the sea takes its first 8; the processor's ground, where it draws, keeps all |
| `ground` | a ring holding water, too many rings | rare; oceans and terrain areas |
| `sea` | `canDrawSea` refuses (more patches than the card holds with Blackwater's storm, the eye's patch not in the blend), or the warm-up skipped the sea | oceans area |
| `world` | a world the card refuses (`canDraw`) | rare |
| `giant air`, `air`, `bolts`, `creature` | a card without the air's buffers (`canMarchAir`), or the air pass skipped | not on a desktop card |
| `belt haze`, `lights`, `neutron star`, `shadows` | the post passes or the effects pass not built or skipped (`leftoverX`, `fxOn`), or more than 6 casts without the effects pass | not on a desktop card with every pass built |
| `tail`, `haze` | more than 64 ships in gravitational cruise in view, a depth effect without the post passes | rare |
| any | a pass the warm-up skipped (`src/render/gpu/skips.js`: too slow to build, would not build): it stays the processor's | by design; the options screen names the skipped passes |

So on a desktop card with every pass built, what is left is rare scenery and the capability fallbacks.

### What is rough (2026-12-26)

- **Nothing here has run on a real card.** The owner's run: `node tools/gpu-audit.mjs --all --realgpu`, `node tools/aft-feed-check.mjs --realgpu`, `node tools/bridge-card-check.mjs --realgpu`.
- The aft feed's frame is 80 x 45, the main one the picture's size: **2026-12-27** the compose layers, the post passes' small copies and snapshot, the smoke's density target and the
  sea's half-size targets are kept for both sizes (above). Still made again at each change of size: the air's ray targets (`gpu-air-draw.js targets`, a giant's air, where no Beetle drives).
- The feed's draw is a whole second flight frame on the processor's side (the scene prepared for a second eye) in one frame of about seven, as the processor's feed was.
- The old flat cab (the Beetle model off) still draws the processor's feed (its picture uploaded, not read back).
- With no glass in view (on foot deep inside, the concourse's walls) the picture is the processor's alone: its effects run on its own memory and the film look uploads it. Nothing is
  read back, but nothing is on the card either until the walk's raster is.
- The tone curve (and on the float frame the boundary: tone, glare, eye) is the view's alone at the bridge, before the interior is laid, as it was when the interior was drawn on the
  canvas after the card's picture; only bloom, FXAA, sharpening, the motion blur and the palette run over both. Bloom there is the byte bloom, not the float frame's.
- The audit's views are fixed placings (tools/gpu-audit.mjs); the golden run remains the check over a whole play-through.

## 2026-12-27: the helm's interior on the card

All measured on SwiftShader (`?gpureal=1`), so frame times are for shape only; the owner's run decides: `node tools/bridge-card-check.mjs --realgpu`.

What was still the processor's at the helm after 2026-12-26: the whole interior (walls, consoles and their live screens, the bridge's furniture, the lights' lamps, people) filled by the
walk's raster, the hull round the glass filled by `hull3d.js`, AO and fog on the raster's bytes, and the lot put on a canvas and sent up once a frame (`compose-gl.js overlay`). On the RTX
that frame was 16.4 ms against the old way's 18.6 ms.

### How (`src/walk/interior-gl.js`, `raster.js` record mode, `hull3d.js renderShip` `o.rec`, `render-post.js gpuTail` `cover.card`)

- **Record, don't fill.** Where the view outside takes a cover inside the card's frame (`m.outside.cover`, COVER on, the canvas the raster's size, no fight's flashes in the frame),
  `WalkView.render` gives the raster an `InteriorRecord`: `Raster.tri` writes each triangle down (the corners it would fill: screen x, y, 1/z, u/z, v/z, after the near clip, and its
  material) and works out the crosshair's pick at its one pixel as it would have (nearest there, a texture's hole not counted: `sampleTri`), so `lookAt` names the same thing.
  `renderShip` writes the hull's flat triangles down (`o.rec`) instead of filling its own picture.
- **The card draws them** in one pass of its own, inside the flight's GPU frame (the cover's `card()` is called by `gpuTail` at the moment the canvas was laid): the hull by its depth,
  then the interior by its own over it, into a color target and a 1/z target. Each triangle is an instance, drawn grown by a pixel round, and each pixel is tested in the fragment
  shader as `tri()` tests it (the three edge weights at the pixel's center, in down to -1e-4; -1e-6 for the hull, as `renderShip`), with 1/z, u/z and v/z from those weights: the
  card takes the very pixels the processor did, whatever its rasterizer's subpixel precision (SwiftShader's snapping put a whole row in that the processor left out before this).
  The texel is `tri()`'s (truncated, clamped or wrapped), a texel under half alpha is a hole, the shade its whole-number arithmetic.
- **The textures** go into one atlas (4096 x 2048 RGBA8), each sent once: by its object, the small ones (up to 16k texels) by a hash of their texels, since the people's sprites and the
  lift's panel are new objects every frame with the same picture. The live back walls are new pictures every 0.15 s: one texture sent then (32k texels at the render scale). A full
  atlas starts again with the frame's own.
- **The effects**: AO on the picture's grid, smoothed, applied (`post.js aoPass`, rule for rule, ULTRA); the fog toward the average color of the interior's pixels (every seventh, as
  `averageColor`), summed on the card in two small passes (16 x 16, then 1), applied in the end pass with the room's tint and the heat's strobe (source-over, premultiplied, as the
  canvas held them). `compose-gl.js overlayTex` lays the result where `overlay` laid the canvas: nothing sent up.
- **The processor keeps what it drew**: anywhere the card's frame does not take the cover (no card, `?cover=0`, `?interior=0`, a jump's old tunnel, the pass failing), and in rooms with
  no glass in view, the recorded triangles are filled after all (`Raster.replay`, the same picture and pick) and laid as before.

### Measured (`node tools/bridge-card-check.mjs`, SwiftShader, `bridge/numbers.json`)

The tool now runs three ways from the same state (card: the interior on the card; canvas: the 2026-12-26 way, `?interior=0`; old: `?cover=0`) and prints a breakdown and a structural test:

| | card | canvas | old |
|---|---|---|---|
| frames with a readback | 0 | 0 | all |
| triangles filled on the processor a frame | 0 | 310 | 310 |
| hull pictures filled on the processor | 0 | one a frame | one a frame |
| the walk's own time a frame (without the view outside), 1X HIGH | 1.4 ms | 7.8 ms | 10 ms |
| the same, 2X with AO (ULTRA's) | 1.6 ms | 17.1 ms | 23.6 ms |
| picture against old (mean / max levels) | 0 / 1 | 0 / 1 | - |

The card's pass: 310 interior and 1071 hull triangles, 4 passes (7 with AO), 0.3-0.7 ms to send. The 2X/AO row is from `--set renderScale=2,ao=true`. SwiftShader's whole-frame times say nothing about a card (its card is the
processor); on a real card the frame loses the walk's raster, the hull's raster, the canvas's upload and AO/fog on the processor. The tool fails if a readback comes back, if the
processor fills any triangle or hull picture of the helm with the card's interior on, if a frame's interior is not the card's, if the picture moves from the old one by a mean of a
level, or (`--realgpu` only) if the card's frame is not faster than the old one's. `tests/interior-card.test.mjs` holds the structural test in Node (a stand-in card): no processor
raster at the helm, every triangle handed over, the same pick, the fallbacks fill.

### What is rough (2026-12-27)

- Rooms with no glass in view (on foot deep inside the ship, a station's inner rooms) are still the processor's raster, uploaded by the film look: the same pass could draw them
  as the frame's whole picture (a frame with no view outside), not done. *(Done 2026-12-30: `docs/engine/walk-perf.md`, `src/walk/walk-card.js`.)*
- A fight's flashes (`drawFx`, pixels into the raster's color) keep a frame on the processor's raster; the duct crawl too.
- The card's own time for the pass is read where the card has `EXT_disjoint_timer_query_webgl2` (the tool turns it on); SwiftShader has none.

