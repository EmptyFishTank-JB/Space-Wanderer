# Unified terrain stage 3: rocks, craters and LODs

*Built 2026-12-27 by Claude (`docs/TODO.md` "Unified terrain, stage 3: world scatter and craters", the rocks and craters part, and the pinned item "LOD switching is too visible"). It is on the card only and was tested on SwiftShader, not on a real card. The trees, bushes, grass, wind and the plants chosen by biome are another session's work (`flora-*.js`, `gpu-flora*.js`). This work does not touch them.*

## What changed

- **Rocks are a pool of 96 shapes a world, not pyramids** (`src/flight/rock-pool.js`). There are 64 base shapes every world shares, plus 32 in the world's own look. Each shape is a lump on the cube-face lattice (the `cubesphere.js faceDir` tangent warp the patches and the scatter use): one radius for each lattice vertex. A shape comes from a parameter set. The kinds are pebble, cobble, boulder, slab, block, outcrop and cliff chunk. Each is an ellipsoid cut by fracture and joint planes (a soft minimum wears the edges), with a flat bed under some, strata steps on outcrops, and a low noise. The looks (`LOOKS`) change the world's own 32: regolith (rounded, dusty), basalt (jagged, vesicular, dark), ice (smooth, glassy, pale blue, frost in the cracks), bedded sediment (strata, joints), Mars's iron-oxide rock (rust, ventifact facets) and plain rock. `lookOf(body)` picks a world's look from its type, heat, volcanism, air, and the id for Mars.
- **Every rock is an instance:** a shape, a size, a turn about its up, the slope's lean and a depth sunk into the ground (`scatter.js PoolRock`). Nothing is stored per rock. The size follows a power law: many small, few large. The world's own shapes come up a third of the time.
- **LODs from one function.** A shape is sampled on lattices of 5, 3, 2 and 1 cells along a face's edge: 300, 108, 48 and 12 triangles. The middle LOD is 36% of the finest. Each LOD knows its error: the most either mesh strays from the finest along the lines out from the middle, sampled at both meshes' vertices.
- **What you see is what you collide with.** The card works out the vertices from the same radii (a table, sent once a world), the same lattice sums and the same warp (`gpu-rock-pool-glsl.js POOL_VS`; a test holds the GLSL's integer sums to `lodTri`'s). `scatter.js rockRadius` takes the touch's line into the shape's own frame: turned back, its lift taken off, divided by its size. It then tests the pool's finest triangles. That is the LOD the card draws once a rock is big enough to matter. Outcrops are felt along with the boulders (`world3d.js boulderTop`, `rockTop`). Pebbles are not felt.
- **Placement** stays on the version 2 lattice (cell names unchanged), deterministic from the world's seed. Stage 3 makes the density local (`scatter.js rockLocal`). Each cell's chance is raised by the layer's `boost` (3.5), then thinned by a draw of its own against:
  - clusters: two scales of noise on the ground's meters, about seven cells wide, with no face and no seam;
  - the slope: more on rough ground;
  - the height over the sea;
  - on version 4, the climate's biome (`BIOME_ROCK`): bare tundra, cold desert and desert have about 1.5 times as many, rainforests about 0.3 times.

  The mean stays about the world's old density.
- **New layers** (seed offsets 2931 + 977 k: the flora takes the first few k, the rocks take 8 and 9):
  - `outcrop` (k = 8): 60 m cells, 4 to 16 m, only on ground of 18 to 65 degrees. Sunk a third or more, leaning 88% with the slope, felt. The processor draws these too, with its own few facets, so the processor's picture does not hide rocks you can bump into.
  - `pebble` (k = 9): 2.5 m cells, 4 to 16 cm, within 32 m. On the card only, not felt.
- **Surface detail in the fragment shader** (`POOL_FS`), none of it in the silhouette. Voronoi cuts give plates of the rock, each with its own tone and a small turn of the normal, and darker seams between them. A finer Voronoi gives cracks. Two octaves of grain are added. Each look adds its own touch, and dust settles on whatever faces up. Each detail scale fades out once it is finer than about a pixel (`fwidth` of the rock's own meters), so nothing shimmers. The light is the processor's rocks' light (lighting.js `sunSoft`, the starlight floor, the terrain's long shadows), worked per pixel.
- **The processor keeps what it drew:** a pool rock gives it LOD 2 near and LOD 3 far (`PoolRock.cpu`, 48 and 12 facets) through the same facet loop as before. Pebbles are the card's only. Version 1 (the default path) is untouched: it never uses `scatter.js`.

## LODs: by size on the screen, under half a pixel, crossfaded

The owner's rule (`docs/DECISIONS.md`, "No visible LOD popping") is built the same way for the rocks and the racers:

- **A coarser LOD is drawn alone only where it strays from the finest by under 0.35 px** (`HALF_PX * (1 - BAND)`). Between 0.35 and 0.5 px it is crossfaded with the next finer LOD by a 4 x 4 screen-door dither. Past 0.5 px it is never drawn. The pixel is the actual picture's (`view.focal`), so at 2X render scale every switch is twice as far away.
- **Rocks** (`rock-pool.js lodPlan`, `gpu-rock-pool.js planPool`): the card draws one instanced draw for each LOD, with the rows sorted by LOD. A rock in a band is in two runs, at +t and -t of the dither. The errors are large against a rock's size (a typical base boulder: 0.16, 0.26 and 0.55 of its reach for LODs 1 to 3), so the rule keeps detail far out. At 1X (focal 277 px), a boulder of 2 m reach starts fading to LOD 1 at 179 m. It has LOD 1 alone from 256 m, LOD 2 from 413 m and LOD 3 from 872 m, which is past its 700 m reach. A 30 cm stone has LOD 1 from 38 m, LOD 2 from 62 m and LOD 3 from 131 m. Every switch is twice as far at 2X.
- **The racers** (`src/vehicles/lod-plan.js`): a middle level is made from the full model at about 40% of its triangles (vertex clustering part by part, so the pivots' parts still turn alone; 6,200 to 10,200 triangles). It sits between the full model (15,500 to 25,200) and Blender's light model (3,000 to 5,100). The errors against the full model are in `src/vehicles/lod-table.js` (`node tools/craft-lod-table.mjs`; a test checks one craft against the work):

  | craft | full | middle | light | middle's error | light's error | middle from (1X) | light from (1X) |
  |---|---|---|---|---|---|---|---|
  | hover-racer | 16,580 | 6,615 | 2,974 | 6.6 cm | 45.5 cm | 52 m | 360 m |
  | hover-saucer | 15,507 | 6,196 | 2,995 | 17.0 cm | 44.3 cm | 134 m | 350 m |
  | hover-sphere | 21,088 | 8,424 | 5,092 | 8.0 cm | 34.4 cm | 63 m | 272 m |
  | hover-talon | 25,054 | 9,996 | 4,600 | 6.3 cm | 45.9 cm | 50 m | 363 m |
  | hover-outrigger | 22,194 | 8,887 | 4,641 | 11.0 cm | 90.4 cm | 87 m | 715 m |
  | hover-eleven | 16,334 | 6,487 | 3,700 | 13.4 cm | 44.4 cm | 106 m | 352 m |
  | hover-pill | 25,182 | 10,169 | 3,622 | 5.6 cm | 37.3 cm | 44 m | 295 m |

  ("from" is where the level is drawn alone at 1X with the race camera's 277 px focal length; the crossfade band starts 30% nearer.) Before, the light model was switched in at 100 px of length (about 30 m for a 10.9 m racer), at once, with no crossfade. The card now draws rivals in more detail at middle range, and their switches cannot be seen. The middle level is made in a task of its own the first time a craft is in a race (about 100 ms). Until then the plan skips it. The processor keeps its own pair and its hysteresis (`model.js pickLod`). `tubesession.js` keeps `pickLod` too: its triangle budget works on those two levels.

## Craters

`src/flight/crater-decals.js` picks the craters a frame can show from the world's own list (`impacts.js`: the world's own features and the cell craters, version 3 and up). Each must be at least 20 px across its ejecta at the picture's focal length; smaller ones keep stage 4's per-vertex marks. The biggest-looking come first, up to 64. Each class of cell craters is searched only within the distance at which its largest could still look that big. A crater whose rim is past the horizon is left out. The pick is a job spread over frames (at most 1.5 ms a frame). It runs again when the eye has moved a fiftieth of its height, or every 12 frames. The offsets go up every frame, measured from the eye in float64. The terrain's fragment shader (`gpu-terrain-decal-glsl.js`, in `TERRAIN_FS` after stage 4's marks) lays each one over the color:

- the rim: fresh rock thrown up bright when the crater is young, a worn darker lip when old;
- the inner wall's fresh exposures, streaky;
- the floor: impact melt pooled dark and smooth in a young complex crater, pale ponded dust in an old bowl;
- the ejecta blanket with streaks, and a dark halo of dust round a middle-aged crater;
- the rays of a young crater. Each crater's seed sets how many there are and how they turn, so no two match.

Where the crater is smaller than the mesh can carry (under about 3 to 8 pixels' spacing), its bowl and rim go on the normal. **Color and normal only, no height:** no new terrain version is needed, and `?craterdecals=0` draws the old picture. A world's air fades them (`decalStrength`): full on the Moon, about half on Mars, none on Earth or Titan. Versions 1 and 2 have no crater list on the card, so they get none.

## Cost

**Not measured on a real card.** The golden run uses version 1 (the default path), which this work does not touch: its rocks are still `rocks.js rockOf`, drawn as before, so its frame budget cannot have changed. On `?terrain=unified` the card's new work is:

- **The rock pool's triangles:** 15,000 to 88,000 in the shot views (the table below), in four draws (one a LOD).
- **The rock pixels' detail:** three or four 27-cell Voronoi lookups, two noise octaves and the light, only where a rock is drawn.
- **The decal loop:** up to 64 craters per terrain pixel. Most are rejected after one texel fetch and a distance test.

On a 3060 Ti at 320 x 180 (57,600 pixels) that should be well under a millisecond. That is an estimate, not a measurement.

The frame times below are SwiftShader's on this container (a 640 x 360 window at 1X, the median of 3 frames). **They are noisy:** other sessions held the load average near 20 on 4 cores. They show that nothing broke badly. They say nothing about what the real card will cost:

| view | before (main) | after | rocks the card drew (instances, rows with crossfades, by LOD) | pool triangles | decals |
|---|---|---|---|---|---|
| Earth, the Colorado Plateau, 2 m | 5,816 ms | 10,250 ms | 145, 188, [27, 33, 56, 72] | 15,216 | 0 (air) |
| Mars, Gale, 2 m | 2,783 ms | 6,133 ms | 383, 515, [81, 100, 157, 177] | 44,760 | 64 |
| Moon, Descartes, 2 m | 3,450 ms | 4,367 ms | 790, 1,011, [166, 178, 295, 372] | 87,648 | 64 |
| version 4 world, 2 m | 3,467 ms | 3,067 ms | 353, 476, [70, 90, 143, 173] | 39,660 | 0 (air) |
| Moon, 2.5 km | 1,233 ms | 2,800 ms (no decals: 2,233) | none (too high) | 0 | 64 |
| Mars, 2.5 km | 1,333 ms | 2,983 ms (no decals: 2,067) | none | 0 | 64 |

The processor's side (Node on this container, also loaded):

| work | before | after |
|---|---|---|
| the pool | none | 130 ms the first time (the 64 base shapes), then about 25 ms a world |
| the near window gathered again (every 3 cells moved) | 9 to 14 ms a layer | 10 to 17 ms a layer |
| the first window at a new place (every cell new) | boulders 0.6 s | boulders 1.0 s, outcrops 0.17 s |
| a wheel's or foot's rock height (`rockTop`) | 50 us | 52 us |
| the decals' pick | none | 8 to 29 ms in all, spread over frames at no more than 1.5 ms each; run again once the eye has moved 2% of its height, or every 12 frames |
| a racer's middle level | none | about 250 ms once per craft, in a task of its own (the errors come from the table and cost nothing) |
| the frame's pool plan and rows | none | under 1 ms for 1,000 rocks |

There are no readbacks. The pool table is uploaded once per world, and the rows and decals every frame. Nothing is read back from the card.

## Pictures and commands

`node tools/rock-crater-shots.mjs [--views ...] [--ways after,nodecal,before --root <a main checkout>] [--realgpu] [--sheet]` takes the views in `views.json`: Earth, Mars, the Moon and a version 4 world (`mw1:0.-6.-2.3 p2`). Each is shot close to the ground and from 2.5 km. For the close views it picks the levelest spot within 3 km and puts the sun to the side and behind. On the owner's card: `node tools/rock-crater-shots.mjs --realgpu --ways after,nodecal`.

The pictures in `shots/` (SwiftShader, 1X, HIGH, all 13 materials baked):

- `sheet.png`: before and after side by side.
- `*-before.png`: main at cef425e3, with the pyramids.
- `*-after.png`: this work.
- `*-nodecal.png`: with `?craterdecals=0`.
- `*-decal-diff.png`: what the decals change, six times brighter. On the Moon 28% of pixels change by more than 6 levels (mean 4.6). On Mars it is 0.2%: the decals are at half strength and its craters are older.

The 2.5 km views show the decals are subtle there. Stage 4's per-vertex marks already carry the big young craters' rays. The decals show most near the ground, on rims and walls finer than the mesh (`moon-rocks2-after.png`).

The pool's shapes are in `pool-sheet.png` (a plain world) and `pool-sheet-ice.png` (an icy one), drawn by `node tools/rock-pool-sheet.mjs`. There are 16 shapes to a row, and each band of 6 rows is one LOD (300, 108, 48 and 12 triangles).

## Tests

`tests/rock-pool.test.mjs`, `tests/crater-decals.test.mjs`, `tests/craft-lod.test.mjs`. `tests/terrain-contract.test.mjs` had three lines edited, each commented: a pool rock's crown, its top facets, and the cells' boosted chance.

## Rough, or for the owner

- Untested on a real card. Run `node tools/rock-crater-shots.mjs --realgpu --ways after,nodecal`.
- On SwiftShader, a page that had been to one world crashed now and then on the next ("Target crashed"), so the tool now opens a page for each view. Main's code did three worlds on one page without a crash. I could not find a leak in this work, but it is not ruled out: worth a look on the real card by flying between worlds.
- The version 4 view is in a snowy valley's shadow: the rocks are there (353) but hard to see. A sunnier spot would show the biome density better.
- The pool's shapes are generated in JS. `tools/blender/rock_pool_preview.py` shows them in Blender from `node tools/rock-pool-export.mjs`. It does not author them: a parameter set is edited in `rock-pool.js KINDS` / `LOOKS`.
- Rock density changes inside version 2 (still unfrozen per the contract), and so does what is felt there. Version 1, the default path and the golden run, is unchanged.
- The racers' middle level is plain vertex clustering: good enough where it is drawn, because the rule only lets a level in under half a pixel of error. A quadric simplifier would give a better middle level that could be drawn nearer.
