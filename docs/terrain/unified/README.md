# Unified planet terrain, stage 1 (`?terrain=unified`, visual only)

*Stage 2 (materials from Blender, converted to GLSL, baked on the card): `stage2/README.md`.*

One surface from orbit to the ground, on the card, replacing the world's ball and the near ground's rings. **Behind a flag**: without `?terrain=unified`
every pixel and every byte is as it was (`tests/gpu-terrain.test.mjs` checks the hooks are inert; the old path is untouched). Collision, saves, landing and gameplay still use
`relief()`. Needs the card's path with the near ground on (`?gpuground=1` on a software card) and the one GPU frame; a card that cannot build the shader keeps the old path.
`?terrainfar=1` keeps the surface full from orbit (for pictures: see "Known gaps", the cloud sheet).

## Design

- **Cube-sphere quadtree** (`src/flight/gpu-terrain.js`). Six faces, each a quadtree of patches; a patch is one shared 33 x 33 grid (32 cells) plus a ring of skirt vertices.
  **The mapping is the tangent warp** (`dir = normalize(face normal + s tan(u pi/4) + t tan(v pi/4))`, terrain.js's own `faceDir`), not a normalized cube point: the biggest cell is 1.41 times the
  smallest (a plain normalized cube point makes it 5.2; both measured in the test), so a patch near a cube corner is as dense as one at a face's middle. The sphere has **no poles**: the poles are the
  middle of two faces, a cell there is the size of one at the equator's face (tested to 1e-9), nothing pinches. **Heights, colors and every noise are read from the 3D unit-sphere position** (or the
  patch's own meters), never from a face's u, v, so nothing stretches at a corner or a seam.
- **Split / merge by screen-space error.** A patch splits when the eye is nearer than `r(L) = max(spacing(L) * focal / TAU, 2.2 * edge(L))` (TAU = 4 px, `focal` the picture's focal length in
  pixels, so the error is in pixels at the render scale in use: at 2x or 3x patches split farther out). The second term keeps neighbors within one level (tested on the shared corners). Distance is to a
  bounding sphere round the patch's own piece of ground (one `relief()` sample at its middle, kept with the patch, plus a share of its edge), so a small patch is tight; the horizon and the view's four
  planes cull. The finest patch has a 1 m vertex spacing (a float32 direction holds about half a meter of a world; level 18 on Earth). At most 640 patches a frame (past it TAU grows until it fits).
- **No popping: geomorphing.** A patch of level L is on screen while the eye is between `r(L)` and `r(L-1) = 2 r(L)`. Per vertex, by its own distance to the eye, its odd vertices slide from their
  height to the mean of the two (diagonal: two) even neighbors, the parent's own triangles, from 0.6 to 1.0 of `r(L-1)`; a child fully morphed IS its parent, and a neighbor's border vertices are fully
  morphed exactly where the coarser patch begins. Skirts (a ring dropped toward the middle of the world, 3% of an edge) hide what is left at a level change and a cube edge.
  Follows the LOD RULE: no hard switch anywhere, and the old ball is dither-faded (below).
- **Precision.** A patch's middle is eye-relative in float64 (`packInstance`), its vertices are offsets from that middle worked in float64 once a patch and sent as float32 (to a part in 1e7 of the
  patch's size), the noise lattice is the patch middle's cell (1024 m, mod 4096) plus the offset in it (the near ground's rings' scheme), so a meter is a meter on any world.
- **Heights on the card, same formula as JS** (`gpu-terrain-glsl.js` `HEIGHT_LIB`). Made once a patch by a height pass into a layer of a float texture array (35 x 35 samples: the 33 x 33 vertices and a
  border of one so normals agree across an edge) and cached (LRU, 768 layers: 15 MB of heights, 15 MB of offsets). Nothing is read back, the frame stays one GPU frame.
- **Shading without tiles.** The near ground's crisp look (`crispTint`) taken to every altitude, on the ball's own light and haze (`aerial-glsl.js`; `packGround`'s block is shared): the map's color read per
  pixel (the fine map where there is one; the lookup nudged by two smooth noises where the map is magnified past its texel, so no block shows), noise octaves from 25 cm to 16 km each worked only
  where a pixel can show it (so no shimmer), a bump on the normal from them, bare rock and strata on steep ground, a beach at the sea's level, the sky's fill. The normal the star reads is the sphere's
  up high and the relief's coming down, so the picture does not change as relief comes in. No texture repeats anywhere (the near ground's pebble grain textures are not used: they are the one tiled thing).
- **Seas.** Where the sea is, the mesh is not drawn (the fragment is discarded by the interpolated sign of the coastline) and the ocean pass's water (and, from the near ground's own hook, `SeaPass` /
  the card's sea, unchanged) shows through; land is at least 4 m above it as in `relief()`. A plate world's coast is the smooth ground's contour; a map world's (Earth) is the map's sea mask, bilinear.
- **Where it plugs in.** `render-post.js` `worlds()` = `worlds0()` (as it was) + `terrainDraw()` for a body above the near ground's handoff; `ground()`'s hook (`render.js`, `unifiedGround`) draws it for the
  near body *after* the ball, as the card's ground has always come, and then `ground()` skips its rings, rocks and plants (and keeps the sea/clouds pass that follows). Failure of any kind: the old path.
- **Altitude fade.** The surface is full below 400 km and dither-faded (4 x 4 ordered, per pixel, the pixel look) to nothing at 1600 km over the old ball, which keeps the clouds' sheet and the limb there
  (`coverAt`). Not a switch: a smooth dissolve over three octaves of altitude, with the same colors and light on both sides.

## What is ported, and what is not (`HEIGHT_LIB`, `src/flight/gpu-terrain-ref.js` is its JS twin)

Ported: the plates' padded cube map (bicubic, the two faces' cross-fade at an edge: `terrain.js` `sampleFace`/`sample`, uploaded as six 72 x 72 RGBA32F layers), all of `shape()` (fbm octaves, folded belts,
plateaus, basins, shelf and slope of the sea floor, ridged mountains, islands, the fine octaves 40 / 300 / 2500), the drainage's valley and lake raster (RG32F 1024 x 512, `carve`), the coast's blend, the
30000-per-radian bump, craters (`craterRelief`, up to 160), the sea's level and the land's 4 m floor, and `rawRelief`'s own formula for a world with no plates (Mars, the Moon, every authored world).
**Not ported**: a settlement's levelled flat (`body.flats`: a city's apron is flat in `relief()` and not in the card's mesh; the city and the streets are drawn by depth over it as before), and the sea's
own floor (the water's pass draws the sea). **Differs**: a map world's coast is the mask's bilinear 0.5 contour, `relief()`'s `wetAt` the nearest texel, so a coast is out by up to half a map texel
(1.5% of random points on Earth); a lake one texel wide is dropped (Earth's inland sea in the 300 km shot).

Agreement, **measured on the card** (`node tools/terrain-gpu-check.mjs`, SwiftShader, the real shader, 500 random directions a world, against `relief()`): worst difference 0.57 m (Mars, craters), 0.13 m
(Tamsin: plates, 32 islands, rivers, a sea), 0.57 m (a dry plate world with craters), 0.05 m (an icy plate world); the JS twin 0 (`tests/gpu-terrain.test.mjs`, `< 1e-9 km`). The meters are float32 at
a 30000-per-radian lattice. Earth (map seas): same away from coasts.

## Numbers (`tools/terrain-descent.mjs`: 60 frame-stepped steps, 4000 km to 30 m, log spacing, 320 x 180, SwiftShader as the card with `?gpureal=1`; `*.json` here)

| scene | JS-side ms a frame, flag off (mean / median / p95 / worst) | flag on | whole frame (incl. SwiftShader's drawing) off -> on |
|---|---|---|---|
| dry (Mars) | 5.3 / 5.8 / 8.4 / 21.4 | 5.6 / 4.3 / 12.2 / 54.7 | 47 -> 142 ms mean |
| seas (Earth) | 8.7 / 8.7 / 19.0 / 31.9 | 6.8 / 6.6 / 14.2 / 24.3 | (stalls of world builds in both runs) |

JS-side: the new path's own work is the quadtree pick (0.1 to 5.8 ms, the first sight of a node), the patch records and the block; it saves the old rings' work, so it is level or cheaper (the 54.7 ms
worst is the first frame at the first patch layers, 140 new patches). A frame has 19 to 303 patches (mean 126 / 143), one instanced draw, a descent makes about 140 new patches' worth of height
pass in all (a patch: 35 x 35 height evaluations). **Zero added readbacks** (0 in the dry run both ways; the seas run's 3 are the same 3 with the flag off). One GPU frame. The *card's* time is SwiftShader's, a
CPU: the whole-frame 47 -> 142 ms is the per-pixel noise in software (about a dozen noise octaves, a bump from screen derivatives) and says only that the pixel shader is the cost; no real card has been
tried, and it is where the next saving is (octaves as a texture, fewer at a distance).

## Pictures (`dry-*`, `seas-*`: off and on at 3000, 800, 300, 100, 30, 10, 3, 1, 0.3, 0.1 km; the strips put them side by side, off left, on right)

`strip-dry-off-vs-on.png`, `strip-seas-off-vs-on.png`. Judged by eye:

- **Blockiness:** none in the surface (no map texel blocks at 800 to 3 km on Earth, where the old ball's map shows its texels from 100 km). The horizon of the 320 x 180 picture steps in whole pixels as
  any silhouette does there.
- **Tiling:** none visible (every term is a noise of the point's meters or the map). The old near ground's crisp pebble/crack grain is *not* there: from 30 km to 3 km the old picture has more sharp
  small detail (cracks, pebbles), the new is softer, mottled, with correct relief shading. That is the stage 2 material work, not a flaw of the geometry.
- **Popping / seams:** none seen in the strips, and none by construction (geomorph weight tested to be 0 at a patch's own reach and 1 at its parent's; neighbors within one level; skirts). No frame-to-frame
  pop was measured (the old rings' were small too: `tools/near-pops.mjs`); a frame-difference measure of the geomorph is the first stage 2 check. No crack was seen at cube edges, patch edges or level changes.
- **Handoff:** no visible switch from 4000 km to the ground: the same color and light as the ball, the dither dissolve between 1600 and 400 km, the cloud volume (`SeaPass`, < 120 km) draws over it as before.

## Known gaps

- The ball's cloud sheet is under the surface where it is full (below 400 km): 400 to 120 km has no clouds with the flag on (the volume starts at 120 km); the dissolve between 1600 and 400 km shows the ball's through the dither. A stage 2 job: draw the sheet over the surface.
- Rocks, plants, herds' ground detail and the grain textures are not drawn on the new surface; collision, cities, rivers, roads are the old ones (a river is a valley now, not water); a city's apron is not flat.
- A map world's lakes narrower than a map texel are dropped; a coast is the map's (about 100 km blocky contour of the 384 map; the fine map has no sea).
- The surface has no shadows of its own; the clouds' shadow field of the ground's fx path is not used; lamps (racer lights) do not light it.
- Float32 limits: a vertex spacing finer than 1 m is not made (the shader's own octaves go to 25 cm); the heights of the finest octaves are as good as 0.6 m.
- Patch cache is one world's; a hitch of the first frame at a world (its tables: 0.5 MB plates, 4 MB rivers) and of a first sight of 100 patches (SwiftShader: 200 ms), none made ahead yet.
- SwiftShader only; the numbers are relative.

## Stage 2 and 3 proposal (how they plug in)

The pixel's color is already one function, `surface(SurfIn)` in `TERRAIN_FS` (the map's color, slope, height, the octaves' values and fades in; an albedo out), and the light, haze and depth after it
take what it returns, so:
- **Stage 2, materials:** Blender-baked swatches (regolith, rock, lava, grass, soot, dirt...) in a texture array (mips, 1k to 2k each, albedo + normal-height); `surface()` becomes a blend by slope, altitude and biome (the map's color picks the biome weights), the swatch read **triplanar** on cliffs and **anti-tiled** (stochastic / hex-tiled sampling with the per-patch lattice cell `vK + vLoc` as the seed, the near ground's `grainTiled` windows are the same idea), mip chosen by `foot` (the pixel's meters), the existing noise octaves keep the scales below the swatch's texel. No hard distance cutoff: texel size decides.
- **Stage 3, scatter and decals:** instanced trees, rocks, outcrops from a per-patch cell hash (the patch's lattice cell is already there), random yaw/scale/lean, impostors far out, a height read of the patch's layer to stand on; crater decals as a second layer in `surface()` reading a crater table (the height pass already holds one for the shape): semi-transparent overlays blended over rim and bowl.
- **Also:** collision on the new surface (a readback-free JS twin exists now: `terrainAtRef`), cities and rivers on it, the ball's cloud sheet drawn over it, per-patch height caches made ahead by `world-prep.js`, the processor ground and the ball removed once the card path is the only one.

## Measured on the owner's RTX 3060 Ti (2026-12-21)

Run on the owner's PC with `node tools/terrain-descent.mjs --realgpu ...`: installed Chrome, ANGLE OpenGL, vsync off, 640x360 window, render scale 1, 60 frame-stepped steps from 4,000 km to 30 m. Frame gap includes the tool's own per-step overhead, so the real frame is a bit shorter.

| run | JS-side ms mean / p95 | frame gap median / p95 (ms) | readbacks |
|---|---|---|---|
| dry, unified | 2.8 / 5.0 | 8.0 / 28.5 | 0 |
| dry, old path | 3.1 / 5.2 | 7.4 / 17.3 | 0 |
| seas, unified | 3.0 / 4.5 | 9.5 / 49.2 | 3 |
| seas, old path | 4.2 / 7.1 | 11.2 / 24.9 | 3 |

- **Speed:** on a real card the unified surface costs about the same as the old path, at roughly 100–150 fps in this window. SwiftShader's 3x slowdown was the software card, not the design.
- **Hitches:** the higher p95 with the flag on is the first-sight patch hitch noted under Gaps (nothing is made ahead yet).
- **Look:** at 10 km and below the surface is smooth and blurry where the old ground has crisp grain. This confirms that stage 2's materials are the next step.
