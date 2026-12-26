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

BUBBLES_TABLE

### SwiftShader, the browser (`tools/galmap-stage4.mjs`)

BROWSER_TABLE

### Pictures

`docs/galaxy-map/gpu-stage4/after-<view>.png` at 1X and `-3x`, the stage 3 views on the card (SwiftShader), made with
`node tools/galmap-stage3.mjs --shots docs/galaxy-map/gpu-stage4 --tag after`. Against the processor's binning (stage 3's tiled shader, the same
frame, `setBubbleBinning('processor')`): PICTURE_DIFFS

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
