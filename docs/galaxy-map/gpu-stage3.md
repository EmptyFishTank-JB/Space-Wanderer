# The galaxy map on the card, stage 3: the whole map one card frame (2026-12-24)

The owner asked for the galaxy map on the graphics card. Stages 1 and 2 (the faction bubbles, then the grid, stems, footings, stars, lanes, route,
constellations and arrows) had put the geometry on the map's own WebGL2 canvas, but the map was still a sandwich: a processor layer under the card's frame
(the backdrop, the galaxy's own picture, the settled regions) and a processor layer over it (every label, emblem, name, the sight and the side panel), and it
was opt-in (`?mapgpu=1`). Stage 3 draws all of it on the card in one frame, laid on the UI layer with one `drawImage`: no readback, no processor picture, no
2D drawing on the map's context. The card path is on by default wherever the RENDERER row is on a real card (`?mapgpu=0` turns it off); a software card
keeps the processor's map, which is the quicker there.

## 1. Audit: what stage 2 still drew on the processor, each frame

Counts are per frame of a moving map (the camera turning a little each frame, so nothing is reused), measured by `node tools/galmap-stage3.mjs --cpu` on the
game's own `drawGalaxy` at the 1X picture (320 x 180 UI units), which wraps every WebGL and 2D call that moves pictures. Costs from `docs/galmap-perf/` (its
profile) where noted.

| part | stage 2 | per frame |
|---|---|---|
| the backdrop | processor `fillRect`, under the card's frame | 1 fill |
| the galaxy's own picture: the disk, its band and dust, the 24,000 proxy points (`galmacro.js renderMacro`) | processor, cast row by row into an `ImageData` whenever the camera moved, then `putImageData` and a `drawImage` ('lighter') under the card's frame | **1 processor picture sent up** (212 x 144 at 1X, 4 times that at 2X) and 1 canvas copy; about 3% of the processor map's frame in the profile |
| the grid plane | card (fine strokes) | in the instances |
| the grid's coordinates along the edges | processor, the layer over the card (text as one `fillRect` a pixel) | part of the 2D ops below |
| the sectors' boundaries / names | card / processor layer | |
| stems and footings | card | |
| stars (dots, settled marks, the REALISTIC glints) and the jump lanes | card, additive; every star snapped to a whole pixel and every lane a Bresenham line (both crawl and twinkle as the map turns) | |
| the settled regions zoomed out | processor canvas arcs (fill and stroke), under the card's frame | 2 ops a region |
| the faction bubbles / the haze | card (stages 1 and 2: the picture laid in the frame); the bubbles' ray step timed, on a card with no timer query, by a **1-pixel `readPixels` every 8 pictures** (400 ms apart at the least) | 0 to 1 readback |
| reach and fuel rings, the plotted route, the preview route, the jump line, where you are | card (Bresenham lines) | |
| emblems, bookmark ribbons, mission and ship marks | processor layer (a `fillRect` a pixel) | |
| names, your system's glyph, landmarks, region and arm names, constellation names, bookmarks' names | processor layer | |
| the sight (ring and brackets), its middle, the pick's ring, the hold-to-plot ring and its word | processor layer | |
| the movement arrows | card | |
| the header, the route line, the side panel (system info, filters and modes, route settings, search, bookmarks), the REALISTIC legend, the hints | processor layer | |
| the processor layer itself | a 2D canvas of the map's size, cleared and drawn each frame, then laid over with `drawImage` | 1 canvas copy |
| the card's frame | one `drawImage` into the map's context (a readback where that 2D canvas is on the processor: headless Chrome here logs "GPU stall due to ReadPixels") | 1 composite |
| the system map handover (`2`, the pick's system) | another panel (`sysmap.js`), not this frame | unchanged |

Measured, the card path of stage 2 (SwiftShader here):

| view | processor pictures | canvas copies | 2D ops (processor drawing) | readPixels | card draw calls | instances up (kB) | sphere tables up (kB) |
|---|---|---|---|---|---|---|---|
| the whole galaxy (120,000 ly out) | 1 | 2 | 3,157 | 0 | 4 | 20 | 0 |
| the disk edge-on | 1 | 2 | 2,813 | 0 | 4 | 20 | 0 |
| a sector close (900 ly) | 1 | 2 | 2,301 | 0 | 5 | 154 | 67 |
| a plotted route with lanes | 1 | 2 | 4,207 | 0 | 8 | 141 | 727 |
| a bubble (Thal 9258) | 1 | 2 | 3,659 | 0 | 9 | 127 | 663 |
| REALISTIC (Sol, 40 ly) | 1 | 2 | 5,067 | 0 | 7 | 535 | 1,827 |

(The median frame shows no `readPixels`: the bubbles' sync comes one picture in eight.) The processor path for comparison: 1 or 2 pictures, 1 or 2 copies,
2,300 to 19,800 2D ops a frame.

## 2. What stage 3 does

All in `src/render/gpu/mapgeo-gl.js` (the frame), `mapgeo-pack.js` / `mapgeo-glsl.js` (the instances), `galdisk-gl.js` / `galdisk-glsl.js` (the galaxy),
with small hooks in `src/flight/panels.js` (`drawGalaxy`), `galmw.js`, `territory.js`, `render/galmacro.js`, `render/gfx.js` and `render/gpu/bubbles-gl.js`.

- **The frame is the whole map** (`GeoFrame.full`, the real card's frame). It is cleared to the map's backdrop, its window opaque (as the processor's
  picture made it); everything else is passes, each scissored to the window it was drawn in (the map's window, or the whole UI for the header, panel and
  hints); `present` lays it on the UI layer with **one `drawImage`** after the 2D clip is gone. Nothing is drawn on the map's 2D context.
- **The galaxy's own picture is a card pass** (`galdisk-*.js`): the baked top-down map goes up once as a mipmapped texture and the proxy points once as a
  static buffer; a frame is two draw calls. Each pixel's ray is marched through the disk (24 steps; 8 where the galaxy is only a faint backdrop close in,
  under 0.35 strength, which the processor drew at half resolution): the stars' light held in a thin disk thickening into the bulge plus a thick disk
  (`milkyway.js heightFalloff`), the dust in a layer half as thick taking the light behind it. Each step's share of the height profile is the exact
  integral of the exponential between its two heights, so a 550 ly disk reads the same face-on whatever the step length and nothing bands or shimmers as
  the camera turns. Face-on it is the processor's picture (its strength, exposure and tone curve); tilted, the disk has thickness and the bulge stands out
  of it; edge-on it is a bright band (blue-white, the bulge warm: the tone curve keeps half the light's hue) with the bulge dome over it.
- **The labels and panels are instances** (`GeoFrame.top`): `gfx.js` `rect`, `px`, `line` and `text` already hand a recorder what they would draw; the text
  now does too (the 3 x 5 font's pixels at 1X, the finer stroke font's texels as boxes of 1/k units from 1.5X up, exactly the rectangles the UI layer
  draws), and a row of a glyph's pixels in one color is one instance (`merge`). The side panel and the hints match the processor's to the pixel at 1X and
  2X (`stage3.parity`, below).
- **The regions are rings** (one instance each: the disc's fill and its rim's stroke, each pixel's share by its distance), not canvas arcs.
- **No readback**: in the one frame the bubbles' 1-pixel sync is gone. With a timer query the card's own time moves the ray step as before; without one,
  the frames' own pace does (`bubbles-gl.js noteMapFrame`: the eased gap between moving pictures against the 60 fps budget; coarser when frames drop
  under about 37 fps, finer again after a hold that doubles if a finer step had to be given back soon after).
- **A processor picture goes up only as a fallback** (`GeoFrame.picture`: the processor's bubbles or haze where the card could not draw them), and only
  when it changed (`geoStats.pictures` counts them). A frame the card fails is drawn by the processor from the same recordings, with its backdrop and its
  own picture of the galaxy (`replayAll`); three failed frames in a row turn the card's map off until a reload, as before.

Behavior is the same: picking, the sight's snap, focus, routes, filters and modes, search, bookmarks, the hold-to-plot ring, the REALISTIC view, invert-Y and
the controller's sight are the processor's own computing (positions, boxes, hit lists), which the frame does not touch.

### The look on the card (1X HIGH)

- **Stars at their exact places**: a dot's light is a square half a pixel across, shared by the pixels it overlaps (`galmacro.js SPLAT`): crisp in one
  pixel most of the time, shared only while it crosses over, so the stars move smoothly and none twinkles as the map turns, and at 2X it is exactly one
  of the canvas's pixels. Larger systems keep the processor's soft-rimmed disc, at their exact centers. The REALISTIC glints keep their cross flares.
- **Soft auras by class**: a faint Gaussian round each star, wider and stronger for the hot bright classes (O, B, A) than for red dwarfs, larger for a
  larger disc (`galmw.js auraOf`), times the star's own brightness by depth and distance.
- **Smooth lines**: the lanes, the route, the preview, the constellations and the reach rings are fine strokes a pixel wide at their exact ends instead of
  Bresenham steps (no stair steps crawling as the map turns); a line running behind the camera is cut where it leaves the view instead of dropped
  (`panels.js NEAR_CUT`), so a route or a figure close in stays drawn. The grid, stems and footings were fine strokes already; the labels, panel, sight and
  marks keep their hard pixels (the UI's look).
- **The galaxy**: the volumetric disk above, its dust lanes darkening the inner arms, its proxy points as smooth as the stars.

The processor path is unchanged (`docs/DECISIONS.md`, 2026-12-22: no new work on it).

## 3. Numbers

### Per frame, after (`node tools/galmap-stage3.mjs`)

| view | processor pictures | canvas copies | 2D ops | readPixels | composites | card draw calls | instances up (kB) | sphere tables up (kB) |
|---|---|---|---|---|---|---|---|---|
| the whole galaxy | **0** (was 1) | **0** (was 2) | **0** (was 3,157) | 0 | 1 | 8 | 131 | 0 |
| the disk edge-on | 0 | 0 | 0 | 0 | 1 | 8 | 118 | 0 |
| a sector close | 0 | 0 | 0 | 0 | 1 | 10 | 256 | 67 |
| a plotted route | 0 | 0 | 0 | 0 | 1 | 12 | 244 | 727 |
| a bubble | 0 | 0 | 0 | 0 | 1 | 13 | 251 | 667 |
| REALISTIC | 0 | 0 | 0 | 0 | 1 | 11 | 808 | 1,827 |

Readbacks: 0 every frame, never one now (was 0 in the median frame and one 1-pixel sync in eight pictures). Uploads: the frame's instances (one buffer
upload, records) and, while the camera moves, the bubbles' sphere tables (records, as before); the galaxy's map and points once a context.

### Times (SwiftShader: the processor standing in for a card; these say nothing of the RTX)

Median ms of one frame drawn and waited for, at 1X, on this machine at a load of 13 to 16 (16 cores shared with other agents). "processor" is drawGalaxy's
own processor time on the card path (the recording, and in stage 2 its 2D layers), "card" the card's frame and the wait for it.

| view | stage 2 card path: total / processor / card | stage 3: total / processor / card | stage 3, bubbles held at step 3 | processor path (unchanged) |
|---|---|---|---|---|
| the whole galaxy | 37.8 / 30.0 / 8.1 | 143.0 / **4.0** / 137.1 | 120.5 / 5.4 / 117.8 | 13.0 |
| the disk edge-on | 11.0 / 8.4 / 2.6 | 143.6 / 1.6 / 137.9 | 119.3 / 1.3 / 117.0 | 7.1 |
| a sector close | 92.9 / 50.8 / 38.1 | 157.5 / **15.9** / 144.4 | 153.7 / 14.1 / 134.4 | 27.8 |
| a plotted route | 487.6 / 122.3 / 378.3 | 461.6 / **69.7** / 420.9 | 383.8 / 59.9 / 303.9 | 147.5 |
| a bubble | 355.8 / 125.5 / 230.3 | 431.9 / **59.4** / 358.6 | 310.3 / 72.6 / 258.3 | 52.3 |
| REALISTIC | 814.2 / 313.1 / 459.4 | 651.7 / **204.9** / 523.6 | 524.9 / 155.0 / 369.9 | 167.7 |

The processor's share of the card path fell 2 to 8 times (the layers of text, the galaxy's picture and the copies are gone). The card's share rose on
SwiftShader by the galaxy's march, about 110 to 140 ms there: 212 x 144 pixels x 24 steps, about 730,000 steps of a texture read and three exponentials. On
the RTX 3060 Ti that is of the order of a hundredth of a millisecond (16 TFLOPS; the whole map at 1X is 61,000 pixels), as are the 12,000 star instances; the
bubbles at 1X are 30,000 rays. Nothing in the frame waits for the card. The rest of the processor's part is the star field's choosing and the stars'
records (the pilot's, every frame) and the bubbles' binning when the camera moves (stage 1's design), which this stage did not change.

The in-game benchmark's map scene (`node tools/galmap-perf.mjs --renderer gpu --gpureal --viewport 1280x720 --scale 1 --preset HIGH`, the Sol view with the
haze, SwiftShader treated as a real card): see section 5.

**60 fps at 1X HIGH on the RTX** is not measured here (the owner's PC is offline). To measure it there:

    node tools/galmap-stage3.mjs --realgpu --cpu --frames 30 --json docs/galaxy-map/gpu-stage3/rtx.json
    node tools/galmap-perf.mjs --realgpu --renderer gpu --viewport 1920x1080 --scale 1 --preset HIGH --seconds 8
    node tools/galmap-perf.mjs --realgpu --renderer gpu --viewport 1920x1080 --scale 1 --preset HIGH --seconds 8 --mapgpu off

### Against the processor (a check for gross mistakes, not parity)

`stage3.parity(name)` on `dev/galmap-stage3.html` draws a case both ways (bubbles off, the same 3,000 stars). The side panel and the hints: 100% of pixels
within 8 levels at 1X and at 2X (the finer font). The map's window: 83 to 89% within 8 levels on the galaxy, route and REALISTIC views, 46 to 48% on the
sector view at 900 ly (inside the disk the volumetric galaxy is 1.3 times the processor's flat picture, and the stars sit at their exact places), the
card's mean brightness 1.02 to 1.3 times the processor's. They are not meant to be equal any more: the card leads.

## 4. Pictures

`docs/galaxy-map/gpu-stage3/before-<view>.png` (stage 2's card path) and `after-<view>.png` (stage 3), each at 1X (320 x 180) and `-3x` (the same frame at
deviceScaleFactor 3): `galaxy-whole`, `galaxy-tilt`, `galaxy-edge`, `sector-close`, `route`, `bubble` (Thal 9258), `realistic`. `game-1x-high-card.png` and
`game-1x-high-processor.png`: the game itself at 1280 x 720, 1X, HIGH, the benchmark's map scene, the card's map and the processor's.
Remake them with `node tools/galmap-stage3.mjs --shots docs/galaxy-map/gpu-stage3 --tag after` (add `--realgpu` on a real card).

## 5. The in-game benchmark scene

The game itself, its benchmark's THE GALAXY MAP scene (the dense Sol view, the territory as haze, the camera turning), 1280 x 720, render scale 1 (1X),
HIGH, `?gpureal=1` (SwiftShader treated as a real card, so the card's paths run), `node tools/galmap-perf.mjs --renderer gpu --gpureal --viewport 1280x720
--scale 1 --preset HIGH --seconds 6 [--mapgpu off]`:

| the map | frame median / p95 (ms) | the draw's processor time, median (ms) | fps |
|---|---|---|---|
| on the card (stage 3: the whole map one frame, haze and geometry on the card) | 265.2 / 456.7 | 227.2 | 2.7 |
| on the processor (`--mapgpu off`) | 100.4 / 184.2 | 61.0 | 9.4 |

On SwiftShader the card's work is the processor's too, and the benchmark's "processor time" includes waiting for it, so the card path loses here; this is
the measurement the RTX run replaces. Pictures: `game-1x-high-card.png`, `game-1x-high-processor.png` (the benchmark's banner over the map).

## 6. Left, and for the owner

- **The RTX run** (commands above). SwiftShader can only show that the frame has no readback and no picture and what the processor still spends.
- **The bubbles' binning** is still the processor's each time the camera moves, and their sphere tables go up then (67 kB to 1.8 MB a frame in these views):
  records, not pictures, but processor time. Binning on the card (a compute-like pass over the spheres) is the next stage.
- **The composite**: the map is one `drawImage` of the map's WebGL canvas into the UI layer, which is a 2D canvas. On a real card Chrome's 2D canvas is on
  the card and the copy is card to card; on a software 2D canvas (headless here) Chrome reads it back. Putting the UI layer itself on the card is the
  general UI item ("Everything on the GPU" in `docs/TODO.md`).
- **The step without a timer query** follows the frames' pace; on a card with a timer query, its own time as before.
- **The map's card path is on by default** on a real card (`docs/DECISIONS.md`, 2026-12-24); `?mapgpu=0` turns it off.
