# The galaxy map on the card, stage 4: the processor's recording, cut down (2026-12-26)

Stage 3 (`gpu-stage3.md`) made the whole map one card frame. The owner's RTX 3060 Ti run (`node tools/galmap-stage3.mjs --realgpu --cpu --frames 30`, 1X)
showed the card taking 0.2 to 0.5 ms a frame and the processor's per-frame recording taking the rest: 49 ms in the route view, 27 in the bubble view,
73 in REALISTIC, slower than the old processor map and nowhere near 60 fps. The goal of this stage: every view's processor work well under a frame,
panning and orbiting included, with no readbacks and the same behavior.

## 1. Where the recording's time went (measured)

Two tools, both new:

- `node tools/galmap-rec.mjs [--cases ...] [--motion orbit,pan] [--territory bubbles|haze] [--stages] [--binning processor]`: the game's own
  `drawGalaxy` in **Node**, drawing into a stand-in WebGL2 that only counts what is sent up. The time is the recording alone, what a real card's
  frame leaves the processor (on SwiftShader the card's own work is the processor's too and muddles it). `--stages` adds a sampling profile of the
  measured frames. It uses the stage 3 views (now in `dev/galmap-cases.js` `STAGE3_CASES`), keeps the stars' records from frame to frame as the
  pilot does (`keepRecs`) and lets the fill work as the game does (spread over frames, or in its worker).
- `node tools/galmap-stage4.mjs [--realgpu] [--motion orbit,pan] [--territory ...] [--profile] [--cpu]`: the same views in the browser
  (`dev/galmap-stage3.html`), per motion: frame ms, rec ms (median and p90), card ms, readbacks, pictures, typed-array texture uploads and buffer
  uploads a frame; `--profile` a CDP sampling profile of the measured frames.

Stage 3's code in Node (the checkout of main, `72f6998`), ms a frame of `drawGalaxy`'s processor time, median:

| view | orbit | pan | sphere tables up a frame |
|---|---|---|---|
| route | 91 to 134 | 69 to 89 | 1.7 MB |
| bubble | 38 to 62 | 34 to 63 | 0.6 MB |
| REALISTIC | 106 to 147 | 81 to 118 | 1.6 MB |
| sector close | 17 to 22 | 23 to 28 | 67 kB |

(the machine was shared, load 7 to 15 on 4 cores, so the spread; the RTX machine's own numbers were about half of the worst of these.)

The profiles named, in order:

1. **The bubbles' scene, built for every moving picture** (`bubbles3d.js buildScene`): the spheres eye-relative, the neighbor sweep (a sweep along x,
   whose slab holds thousands of spheres in a dense cluster), each neighbor list sorted with two square roots per comparison, the walls, the live test,
   the smooth groups, then the binning to the screen's tiles; and `packScene` sending all of it up again: 42 ms of REALISTIC's frame, 1.6 to 1.8 MB.
   Only the binning depends on the camera.
2. **The filled territory** (`bubblefill.js`): its job stepped 5 ms (in practice 5 to 9) of every frame whenever a set settled; and while the set
   changed (a pan), its stale fill's likeness judged by building and comparing a 5,000-key set every frame.
3. **The haze's list** (`haze.js buildHaze`, the default territory): every sphere's silhouette and texel box on the processor, the list sent up,
   every frame.
4. The map's own passes over the field's 12,000 stars, several a frame: a map of every star by id (for a route stop's radius), the bookmark and
   flag marks set on every star, the names' and the drawn ids' filters, the bubbles' stars filtered twice, the pick's search over every star.
5. The frame's arrays: three recorders and the instance array made fresh each frame (~0.8 MB) and grown, and the frame kept for the next one's
   comparison copied afresh (another 0.8 MB in REALISTIC).
6. `drawMwStars`' per-star projection (a scratch array per point).

## 2. What stage 4 does

### The bubbles: a world scene, binned on the card (`render/gpu/bubbles-world.js`, `bubbles-glsl.js`, `bubbles-gl.js`)

- **The scene is kept in the world** (`BubbleWorld`): every settled system's sphere has a slot, its numbers relative to an origin near the camera
  (moved only when the camera is 256 ly from it), so nothing in it changes as the camera moves; the card subtracts the eye as it reads a place
  (`uE`, the world ray shader's `fetchSph`, `fetchWall`, `fetchReg`).
- **It is updated, not rebuilt**: a sphere that leaves the set leaves its neighbors' lists and takes its walls; one that comes finds its neighbors
  and walls through a grid of cells; only what that touches is worked out again (the touched lists sorted, which spheres show, the smooth groups,
  walked only where a partnership changed; a group a removed sphere may have split is renumbered within 30 updates, its pieces meanwhile sharing a
  number, which draws the same: pieces of a group are farther apart than the blend, where the smooth union is the hard one). Every texture is kept
  here as a copy whose changed texels are sent as runs (`WorldTex.take`), so **a frame with only the camera moving sends nothing up but uniforms**,
  and a panning frame a few kB (6 to 15 kB in the views measured, was 0.6 to 1.8 MB every frame). A full build (the first set, another blend, the
  origin moved, a third of the set changed) is `buildScene(..., { world: true })`'s very scene, sphere k in slot k (tested).
- **The card bins it** each frame in two passes before the rays: `BOX_FS` writes each item's screen box (a sphere's silhouette, its reach's, a
  region's corners, the floats' bits in an RGBA32UI texel), `BIN_FS` each tile's bit masks (a row a tile, 32 items a word, four words a texel:
  spheres, blended spheres, walls, regions). The rules are buildScene's: a sphere by its box when it shows, a blended one (a sphere one of whose
  blend partners shows, as buildScene joins only the spheres in its list) by its reach's box, a lens wall by the smaller of its two spheres' boxes,
  a region's wall by the region's. The world ray shader is the tiled one with its lists rewritten as walks over the set bits, in the items' order
  (`worldFragment`); the tiled shader stays as it was for `setBubbleBinning('processor')` (stage 3's way, kept for the probe page and the tests).
  `binWorldCPU` is the same rules on the processor in float64, and gives buildScene's tile lists exactly (tests).
- buildScene's own neighbor search is a grid of cells now, and its lists' depths worked out once (the same lists and walls, in the same order):
  the processor's path and the world's full build are faster for it.

### The fill in a worker (`render/bubblefill-worker.js`)

A FillCache with a frame's budget sends its job to a module worker once the set has settled, and keeps showing the last fill until the worker's comes
back; nothing of it runs in the map's frame. The answer names its spheres by their places (`posOf`), so a fill made for a set of a few frames ago,
shown while a pan settles, is read for the right spheres (it was read by index into the new set: the wrong spheres, briefly, before). Where there is
no worker (Node, or one that fails to start) the job steps in the frames as before. The stale fill's likeness is judged once in 15 frames while the
set's size stays within 2%, not every frame; both of a request's signatures are made in one pass.

### The haze's list kept in the world (`render/haze.js HazeWorld`, `gpu/haze-gl.js`)

The default territory's instances are buildHaze's list before the camera is applied (each sphere's place relative to an origin, its radius, color and
weight), kept slot by slot as the set changes (only the written slots sent); the splat's vertex shader works out each one's camera-axes place,
silhouette and texel box (haze.js `silhouette`, rule for rule). Pixel for pixel the same picture in the views measured (`stage4` comparison below).

### The map's frame

- The stars drawn this frame and those with a foot are listed by `drawMwStars` (`gal.mwAt`, `gal.mwFoot`, in the stars' order); the pick, the names,
  the marks and the drawn ids look through them instead of all 12,000 (the same results: the same order, the same rules).
- A route stop's radius looks its star up in one pass over the stars for the stops alone; the bubbles' stars are filtered once a frame.
- The projection works without a scratch array a point (`proj.xyz` for a foot on the plane).
- The frame's recorders and instance array are the last frame's, emptied; the frame kept for comparison is copied into one array kept for it.

## 3. Numbers

### The processor's recording, Node (`tools/galmap-rec.mjs`), median ms a frame, before (main) and after, same runs interleaved

Load 11 to 15 on 4 cores throughout (other agents): the numbers are inflated two to three times and noisy; read them as ratios.

| view (territory) | motion | before: rec median / p90 | after: rec median / p90 | before: up kB a frame | after: up kB a frame |
|---|---|---|---|---|---|
| galaxy-whole (bubbles) | orbit | 1.5 / 6.7 | **1.4** / 8.6 | 135 (textures 0) | 135 (textures 0.0) |
| galaxy-whole (bubbles) | pan | 1.1 / 3.9 | **0.9** / 5.0 | 126 (textures 0) | 126 (textures 0.0) |
| galaxy-edge (bubbles) | orbit | 1.6 / 5.0 | **0.9** / 5.7 | 116 (textures 0) | 116 (textures 0.0) |
| galaxy-edge (bubbles) | pan | 1.1 / 3.4 | **0.8** / 0.9 | 119 (textures 0) | 119 (textures 0.0) |
| sector-close (bubbles) | orbit | 22.3 / 33.1 | **13.6** / 30.2 | 327 (textures 67) | 260 (textures 0.0) |
| sector-close (bubbles) | pan | 23.4 / 51.8 | **10.7** / 16.0 | 340 (textures 67) | 272 (textures 0.1) |
| route (bubbles) | orbit | 91.3 / 281.7 | **12.6** / 36.3 | 2005 (textures 1711) | 294 (textures 0.0) |
| route (bubbles) | pan | 69.1 / 101.1 | **29.1** / 51.2 | 1982 (textures 1695) | 293 (textures 6.5) |
| bubble (bubbles) | orbit | 61.6 / 137.9 | **20.4** / 42.9 | 866 (textures 615) | 251 (textures 0.0) |
| bubble (bubbles) | pan | 46.8 / 85.9 | **23.6** / 44.9 | 878 (textures 623) | 256 (textures 1.3) |
| realistic (bubbles) | orbit | 139.7 / 423.3 | **24.1** / 54.5 | 2403 (textures 1595) | 808 (textures 0.0) |
| realistic (bubbles) | pan | 80.8 / 177.4 | **34.4** / 65.5 | 2437 (textures 1623) | 824 (textures 10.6) |
| route (haze) | orbit | 27.4 / 90.5 | **28.6** / 90.0 | 364 (textures 0) | 294 (textures 0.0) |
| route (haze) | pan | 26.6 / 68.4 | **29.4** / 52.8 | 355 (textures 0) | 287 (textures 0.0) |
| bubble (haze) | orbit | 23.9 / 47.8 | **22.1** / 41.7 | 264 (textures 0) | 251 (textures 0.0) |
| bubble (haze) | pan | 23.7 / 50.5 | **20.9** / 38.6 | 267 (textures 0) | 255 (textures 0.0) |
| realistic (haze) | orbit | 46.9 / 70.4 | **38.8** / 99.4 | 888 (textures 0) | 808 (textures 0.0) |
| realistic (haze) | pan | 31.9 / 74.6 | **28.2** / 55.1 | 894 (textures 0) | 814 (textures 0.0) |

The uploads left are the frame's instances (the stars, lines, labels: one buffer) and, in a pan, the world's changed texels; the haze's list goes up once a set and then only its changed slots (0 to 0.5 kB a frame). Readbacks: 0 in every frame of every view, before and after.

### SwiftShader, the browser (`tools/galmap-stage4.mjs`)

SwiftShader stands in for the card, so its "card ms" is the processor's too (the two binning passes and the bits walked are slow there, 0.4 to 0.9 s a frame; on the RTX they are of the order of the bubbles' own 0.2 to 0.5 ms), and rec ms carries the harness's own garbage (its stars' records made afresh each frame). Load 10 to 14. ms a frame, rec median:

| view | stage 3 (`galmap-stage3.mjs`, main) | stage 4 orbit | stage 4 pan | sphere tables up a frame: stage 3, stage 4 orbit, pan |
|---|---|---|---|---|
| the whole galaxy | 8.5 | 1.2 | 0.9 | 0, 0, 0 |
| a sector close | 24.5 | 18.6 | 8.3 | 67 kB, 0.1 kB, 0.1 kB |
| a plotted route | 67.0 | 17.2 | 26.1 | 727 kB, 0, 0 |
| a bubble | 38.0 | 15.5 | 23.7 | 663 kB, 0, 1.9 kB |
| REALISTIC | 310.7 | 37.9 | 63.9 | 1,827 kB, 0, 8.8 kB |

The haze (`--territory haze`): route 15.1 / 17.3, bubble 22.3 / 41.2, REALISTIC 60.9 / 70.0 (orbit / pan), no texture uploads.

### Pictures

`docs/galaxy-map/gpu-stage4/after-<view>.png` at 1X and `-3x`, the stage 3 views on the card (SwiftShader), made with
`node tools/galmap-stage3.mjs --shots docs/galaxy-map/gpu-stage4 --tag after`. Against the processor's binning (stage 3's tiled shader, the same
frame, `setBubbleBinning('processor')`): bubble view 318 of 57,600 pixels differ (the smooth groups' numbers, section 4), REALISTIC 11 (none past 8 levels), route 9 (a sphere blended in stage 3 only through a region's off-screen candidate), the sector view none. The haze: no pixel differs in any view. The world's binning gives buildScene's own tile lists exactly in the bubble view (read back from the card on SwiftShader and compared, every tile), and in REALISTIC but for walls whose second sphere does not show (stage 3 listed them through a region's candidates; their lens is off the screen).

## 4. Left, and for the owner

- **The RTX run.** `node tools/galmap-stage4.mjs --realgpu --cpu --frames 30` (and `--territory haze`, the game's default), and
  `node tools/galmap-stage3.mjs --realgpu --cpu --frames 30` for stage 3's table. The Node tool needs no card: `node tools/galmap-rec.mjs`.
- **What the processor still does each frame**: the per-star projection and records of `drawMwStars` (every star's place and foot are needed for
  picking and names, which stay the processor's: no readbacks), the grid's layout when the camera moves, the labels' placement, the stars' instances
  (0.3 to 0.8 MB a frame: the REALISTIC glints are a box instance a pixel; a glint as one instance with its cross worked out in the shader would cut
  that to a tenth and is the next step), and in a pan the world's update (2 to 6 ms here under load, about half on a quiet machine).
- **A blended group's number**: the world's smooth groups are the whole set's, not only the view's, so two of buildScene's groups that meet only off
  the screen are one group on the card. A ray marches at most 32 members of a group and 4 groups (both paths), so where a ray meets that many the
  members kept can differ: 300 to 570 of the bubble view's 57,600 pixels differ from stage 3's picture, none elsewhere beyond 8 levels.
- The map's static per-star data on the card (positions, classes) with the stars placed by a shader, which the brief asked for, is not done: the
  processor needs every star's place each frame anyway (the pick, the sight's snap, the names, with no readback), so it would save only the
  instances' writing and upload.

## 5. Pans: the worst frame (2026-12-27)

On the RTX 3060 Ti `tools/galmap-stage4.mjs --realgpu` had the card's map ahead of the processor's (route 13 against 55 ms, REALISTIC 31 against
63), but a REALISTIC pan had a 146 ms worst frame. What a pan did, frame by frame (SwiftShader, `dev/galmap-stage3.js` now counts each frame's
program links, texture and buffer allocations and upload calls; the tool prints the worst frame and, with `--worst`, every frame):

- **The tool, not the game, made most of it.** The harness made every star's record afresh each frame, where the pilot keeps them
  (`src/ui/pilot/galaxy-map.js mwRec`). To the star deck (stage 5) every star was then a newcomer every frame: all 12,000 slots written and
  sent again (576 kB a frame), the deck's buffer grown (0.8, 1.5, then 3.1 MB made afresh on the card) and compacted every few frames, and
  12,000 records made and dropped a frame for the garbage collector (175 ms a frame of collection in the profile). The tool now keeps the records,
  as the game does (`--recs fresh` for the old way). On main, SwiftShader, median recording ms (the processor's share): REALISTIC orbit 16.6 to
  8.5, pan 38.2 to 16.6; route orbit 8.0 to 3.1, pan 8.5 to 5.9; buffers up a frame 872 kB to 223 / 253 kB (REALISTIC), 380 kB to 216 kB (route).
- **The bubbles' world in a pan** (`render/gpu/bubbles-world.js`, `bubbles-gl.js`): 100 to 380 texture upload calls a frame (each run of texels
  written, by itself), and every dozen frames the whole neighbor lists (1.3 MB) or the whole spheres' table (0.4 MB) sent at once: past 256 runs
  the copy went whole, the lists' copy outgrew its storage a few seconds into the pan (a new texture on the card, 1.6 MB up), and a relabel of the
  smooth groups (every 30 updates after a split) gave every group a new number, so every sphere's texels changed. Now:
  - `WorldTex.takeRects`: a row's runs go as one span, rows near each other as one band of whole rows where the texels between cost less than a
    call (`CALL_BYTES`, 8 kB), at most `MAX_RECTS` (16) a texture: 15 to 28 calls a frame, 150 to 550 kB (it was 8 to 14 kB in 200 calls, and
    1.3 to 1.6 MB in the frames that went whole);
  - a full build leaves the lists' copy half as much room again (`IDX_ROOM`), so a pan does not outgrow it;
  - a relabel keeps the groups' numbers (each group takes its first sphere's number unless a group walked before took it): only a split-off
    piece is numbered afresh, only its spheres go up.
- **The haze** (`gpu/haze-gl.js`, the game's default territory) sent each run of its instances by itself, up to 256 calls: now joined across
  small gaps into at most 16 (`joinRuns`).
- `bubblefill.js fillSigs` (a new set's signatures, every panning frame) no longer makes an array a sphere.
- **Every 256 ly of a pan** (`REBASE_LY`: at 40 ly out the map pans 36 ly a second, so every 7 seconds) the world was built afresh round the
  camera (every sphere linked again, 2 MB up) and the star deck wrote all 12,000 slots again (each star's numbers worked out afresh, 576 kB up).
  Now the origin moves under them: `BubbleWorld.rebase` shifts the slots' places and the walls' planes and writes the regions again (the
  neighbors, walls, groups and lists stand: none depends on the origin), and `StarDeck.begin` puts each slot's place again from its star's own
  (no record worked out again); what goes up is the spheres' table and the deck's places.
- **A cell of the star field coming in** (every dozen frames of the REALISTIC pan, 43 to 58 settled systems at once where a frame has 2 to 7)
  is placed `ADD_MAX` (24) a frame, the nearest to the eye first; the rest the next frames (`drawBubbles` draws again while the world has some
  waiting, the map still or not).
- **The first panning frames** after the map opened cost 60 to 90 ms more than the same pan run again (SwiftShader's processor): the browser
  runs a function interpreted until it has run a while, and the world's update path first runs in the first pan. `prewarmWorld` runs it (a
  made-up field: a build, 16 updates, a relabel, a rebase; about 50 ms cold in Node) once, when the page is idle after the map's first build
  (`requestIdleCallback`). Part of that first-frame cost in the harness was its own: its views' targets are whole numbers (Sol at 0, 0, 0), and a
  pan's first fractional one made the browser throw away code compiled for whole numbers (the grid's layout alone, 66 ms in that frame); the
  game's camera is fractional from its first glide.

No program is built during a pan (0 links in every measured frame after the warm-up), nothing is read back. `tests/galmap-hitch.test.mjs` pans
a 20,000-system field 120 frames through the world: built once, no full upload and no new storage after the first build, at most 16 calls a
texture, and the card's copies (the rectangles applied) equal to the world's every frame; a second pan of 400 ly past `REBASE_LY` with a batch
of newcomers: never built again, at most `ADD_MAX` placed a frame, and at its end the same neighbors, live spheres, places and wall planes as a
fresh build; the deck's rebase writes no record; it also holds the tool to the kept records.

Node (`tools/galmap-rec.mjs --motion pan --frames 60`, the processor's recording with a stand-in card, which now prints the worst frame; this
machine was busy, so the clock's numbers wander and the processor-time column, cpu, is the steadier), main against this branch:

| view, pan | cpu med | rec med | rec max | upload calls a frame | uploaded a frame |
|---|---|---|---|---|---|
| REALISTIC | 11.9 / 10.5 | 24.9 / 19.5 | 103.6 / 66.2 | 235 / 26 | 258 / 562 kB |
| route | 9.3 / 10.6 | 17.2 / 17.2 | 52.0 / 43.4 | 164 / 26 | 243 / 535 kB |
| bubble | 5.3 / 5.4 | 10.2 / 11.9 | 40.4 / 29.7 | 43 / 10 | 232 / 290 kB |

The trade: about a tenth of the calls for about twice the bytes (a few hundred kB a frame is nothing to the card's bus; a call is a copy and a
command in the browser and in the driver, and on some drivers a texture the last frame still reads, updated piecemeal).

SwiftShader's frame times are its own (a second a frame for the card's share); the real card's worst frame and steady cost are for the owner's
run: `node tools/galmap-stage4.mjs --realgpu --cpu --frames 60 --worst` (and `--territory haze`). Before and after on the same card:
`--recs fresh` gives the old harness's way.
