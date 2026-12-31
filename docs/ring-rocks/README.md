# The rings' rocks, and the rings themselves (2026-12-31)

The owner's request: "work on the rings of planets. Same treatment that planets got with flora, the rings need better space rocks with some nicer looking rings. Various sizes, shapes, colors, materials, etc."

Card only. The processor path draws what it drew before (its six pushed-in icosahedra for the solid rocks, the noise-band sheet). Built and checked on SwiftShader in the cloud container; **not yet run on a real card** (the RTX commands are at the end).

## What was there

- The sheet (`gpu-rings*.js`, GPU stage 2): one full-screen pass per ringed world, the profile as a one-row float texture. Sol's real rings had their bands and gaps; a generated ring (and Mavis 1102's, the Nyxar giant's) had the processor's noise bands. The sheet already had the opposition surge, the unlit face's transmission, the dust's forward scattering, the planet's shadow on it and its shadow on the planet. It faded out within 6 to 96 km of the eye, where "the rocks stand for it".
- The rocks (`rings.js rocksNear`): a few dozen within 5.5 km of your craft, 30 to 670 m across, laid out in 1.2 km cells, solid (a hull bounces off them), mined, on the radar. Drawn as six pushed-in icosahedra in one flat color.
- Belt clusters (`belts.js`) and resource extraction sites used the same rocks.

## What is new

### 1. The rocks: 64 shapes, five materials, a size law (`src/flight/ring-rock-shapes.js`, `src/flight/ring-matter.js`)

- **Shapes** are made in code from parameter sets, as the ground's rock pool is (`rock-pool.js`): a radius along each vertex of a cube-face lattice, so the card works the vertices out from a table and nothing per rock is stored. Five kinds after the small bodies we have seen up close:
  - lumpy **potatoes** (Phobos, Eros: 22 shapes),
  - **elongated** bodies (Itokawa's long axis: 10),
  - **contact binaries** (Arrokoth, 67P: two lobes touching at a neck: 9),
  - **shards** (fresh collisional fragments: flat fracture planes, sharp edges: 11),
  - **rubble piles** (Bennu, Ryugu: boulders held loosely round a core: 12).
  Each has big craters in its geometry (a bowl and a raised rim) and a second number per vertex, its **cavity** (how far it lies under the body before the craters and lumps), where the card puts fine regolith and frost.
- **LODs:** the same function on 12, 6, 3 and 1 cells per face edge (1,728, 432, 108 and 12 triangles). Each LOD knows how far it strays from the finest; a LOD is drawn only where that is under half a pixel, with the ground rock pool's crossfade band (two LODs, complementary screen doors). **No popping.**
- **Materials** (the shader reads the id): water ice (bright, bluish-white, glassy highlight, sparkle), dirty ice, silicate rock (gray-brown), carbonaceous (dark), iron-nickel (a metal: its highlight takes its own color). The real albedo span (ice ~0.6 to a C-type's ~0.05) is compressed into what the pixels can show: carbonaceous rock is a third of ice's brightness, not a twelfth.
- **A ring's mix** comes from its world's temperature (water ice is stable in vacuum below about 150 K: a cold giant's rings are nearly all ice, as Saturn's are; a warm world's are rock) and its tint (bluer and brighter means cleaner ice). Belt clusters follow the main belt's spectral classes (S, C, M) or, for an icy belt, dirty ice and dark organics.
- **The shader** (`gpu-ring-rocks-glsl.js`), per pixel: Lambert and Lommel-Seeliger mixed by material (dark regolith scatters with no limb darkening), the **opposition surge**, ice's **glints** (frost crystals a pixel's footprint across, each its own facet, glinting where it mirrors the star: they twinkle as the rock turns), small **craters** at two scales that fade out where finer than a pixel, **regolith** in the cavities, **frost** in the cold traps, the **world's shadow** (a cylinder along the light with a soft edge), the **light filtering down through the layer** to a rock deep in it (exp(-τ·path)), the **layer's own light** (inside a dense ring, particles light one another), the world's light on the side facing it, and the **haze** between rocks.

### 2. The field: pebbles to mountains, streamed in shells (`src/flight/ring-field.js`)

- **Twelve shells,** one octave of sizes each (0.5 m to 2 km across). Each shell's rocks are laid out in columns through the ring's layer, column size a quarter of the shell's reach. A column's rocks come from its seed (**the same rocks are always in the same places**). A column is kept while the eye is near and let go when it is not.
- **The size law** is a broken power law: the number larger than D falls as D^-2.2 below 16 m (Saturn's ring particles, centimeters to meters, have q about 2 to 2.5) and D^-3.2 above (large bodies are rare: the propeller moonlets of Saturn's A ring are a few hundred meters). Column densities are per km² of the ring at full density, so a thin ring is a dense layer and a thick one a looser cloud.
- **What a frame can hold:** the big bodies follow the true law. The small octaves are thinned to about 170 rows a frame each (the pebbles' true numbers would be hundreds of thousands); the sheet and its haze stand for the rest. A frame holds about 300 to 1,100 rocks in a ring, 2,850 at a resource site; the budget is 6,000 rows (past it, the smallest on the screen go first).
- **Each rock is drawn** out to where it is 1.2 px across at the 1X picture, fading in by a screen door between 1.2 and 2.4 px. The same rocks are drawn at every render scale (they are sharper at higher scales, not more numerous).
- **No hitches:** columns are made within 1.5 ms a frame, nearest shells first; the rest wait for the next frames. A new column's rocks fade in over 36 frames, so a column made late never pops. Columns wholly behind the eye or past their shell's reach are skipped before they are made. Planning a full field takes about 0.3 ms a frame once it is made (Node, this container).
- **Placement and look:** the vertical spread is roughly gaussian across the layer, the big bodies nearer the middle (they are stirred less). Small rocks spin fast and big ones slowly. Shapes depend on size: shards and potatoes among the small fragments, rubble piles and contact binaries among the big bodies. Rocks are thicker round resource sites (the same boost as `rocksNear`'s).
- **Thickness:** Sol's real rings 80 m (Saturn's main rings are about 10 m to 100 m thick locally; 80 m leaves a layer to fly through), Mavis 1102's 400 m, a generated ring 30 m to 1 km by its seed, a belt's cluster 7 km.

### 3. The rings themselves (`src/flight/ring-structure.js`, `gpu-rings-draw.js cardPlan`, `gpu-rings-glsl.js`)

- **A generated ring's structure** is now a band and gap table in exactly the form Sol's real rings use. Everything that reads Sol's rings (the card's sheet, its shadow on the ball, the field's density) reads a generated ring the same way. There are two families, chosen from the ring's seed:
  - **Saturn-like** (about three in four, and every ring made by hand: Mavis 1102's, the Nyxar giant's): a faint dusty inner ring (Saturn's C), a broad dense ring broken into irregular sub-bands (the B ring), a division with a gap at its inner edge and a ringlet or two in it (the Cassini Division: a moon's resonance clears it), a middle-density outer ring with a narrow gap held open by a small moon (Encke) and another near its edge (Keeler), and often a narrow dusty ringlet just outside (the F ring).
  - **Uranus-like:** narrow dense ringlets (a few km to a hundred across, kept narrow by shepherd moons) over a faint dusty sheet.
  Optical depth and color vary across the radius: dense parts are brighter and cleaner, thin ones grayer and dustier. Each band's dust fraction makes it forward-scatter when backlit, and dense ones show the opposition surge (both through the sheet's existing light, `scatter.js ringLight`). Mavis 1102 keeps its 2,023 ringlets on top.
- **Sparkle:** close up (under 6,000 km), ice crystals glint on the lit face. They sit in cells on the ring's plane a pixel's footprint across (a power of two in km, so they stay put as the eye moves), each a facet turned its own way.
- **The layer's haze from inside:** within a few thicknesses of the plane, the view along the layer hazes over by the layer's optical depth along the path, toward the layer's light there (the lit face's, or what comes through on the unlit side), brighter toward the star. The rocks get the same haze in their own shader.
- **The carpet:** outside the layer, the sheet near the eye keeps a third of its opacity (it used to fade to nothing within 6 km), so from just above the A ring you see the unresolved particles under the rocks, not empty space.
- `?ringlook=0` draws the sheet as the processor does (for comparing); the processor itself is unchanged.

### 4. Mining sites, hazard sites and belts

These use the same field. A belt cluster is ring-like (`belts.js`), so its rocks are the field's with the belt's materials, 7 km thick, densest at its middle. Resource sites thicken the field round them (the site record is on the cluster's ring, and on a world's ring through `sitesIn`).

### 5. What is solid: the ring version (`src/flight/ring-version.js`)

- **Version 1** is the rocks as they were: `rocksNear`'s own cells, 30 to 670 m across, a 0.9 km layer, a generated ring's noise bands for density.
- **Version 2** (the default): **the rocks the card draws are the rocks that are there.** Every field body 20 m across and up is solid (`fieldSolidsNear` returns `rocksNear`'s records with `field: true`), in the ring's own layer, with the ring's structure for density (the divisions and gaps are empty of rocks too). Version 2's sites take 24 tries for their place, not 6, because its rings have narrow dense parts.
- **Saves stay valid:** a ring a craft of yours is in when the flight is saved keeps its version, written as `rings: { pins: { "system:body": v } }`; a save from before has version 1. It moves to the default once no craft of yours is in it (`terrain-sync.js`, every frame), as the terrain's pins do. `?ringv=1` holds every ring on version 1.
- **The look is the same on either version.** On version 1 the old solid rocks are drawn by the field's drawer, each its shape from its seed and its look from the ring's mix.

## The card side (`gpu-ring-rocks.js`, `gpu-ring-rocks-glsl.js`, `gpu-ring-rocks-draw.js`)

- **One program and one instanced draw per LOD run.** The vertex shader rebuilds each triangle from the shape table by the vertex's index (no vertex buffers), spins it about the rock's axis and drops faces turned away. Facet normals are flat (the pixel style).
- **The shape table** (64 rows of 715 RGBA32F texels, 0.7 MB) is sent once through the **upload queue**. It is **prefetched**: the loading screen's warm list (`src/render/warm-list.js`, "RING ROCKS") builds the program, makes the pool a shape a frame (0.2 s at once) and queues the table. A page opened straight into flight makes the pool one shape a frame in `ringRocksPlan`; until it is on the card, the rocks are drawn as before.
- **Instances:** four texels a rock, 256 to a row, sent each frame (a full field is about 64 KB). **Zero readbacks:** it is a pass of the shared GPU frame, depth-tested against what is already drawn (the sheet, the ball, the ships), writing the depth the later passes read.
- **Order in the frame** (`render.js`): `ringRocksPlan` before the models' pass (which then leaves the ring's rocks to it), `ringRocksOnCard` after the city. Where the card does not draw them, the processor's `rocks()` draws as before.
- **The frame's numbers:** the star's direction, the ring's world (its place and size for the shadow, its lit share for its light), the layer (thickness, optical depth and height at the eye, its lit color and dust).

## Blender

`node tools/ring-rock-export.mjs` writes the pool as JSON (every LOD's vertices, triangles and cavities, and the materials). `tools/blender/ring_rocks/ring_rocks_preview.py` lays the 64 shapes out in Blender, each in one of the five materials in turn, the cavity as vertex color, faceted, for judging and tuning a kind's parameters (as `tools/blender/rock_pool_preview.py` does for the ground's rocks). The game makes the shapes itself; nothing is imported. Blender is not installed in the container: the script is syntax-checked only.

## Shots

`node tools/ring-rocks-shots.mjs [--realgpu] [--time] [--before] [--only ...] [--out docs/ring-rocks/shots]` takes the real game at 1X on the HIGH preset in the card's one frame, with the free camera still.

| scene | what |
|---|---|
| `saturn-orbit` | Saturn's rings from orbit, the lit face, the planet's shadow across them |
| `saturn-approach` | 600 m under the A ring's layer (the lit side), looking along it |
| `saturn-inside`, `saturn-b-ring` | in the A ring's and the B ring's layer, among the rocks |
| `saturn-backlit` | in the layer, looking at the Sun through it |
| `mavis-orbit`, `mavis-inside` | Mavis 1102's rings (made structure, the 2,023 ringlets) |
| `thal-orbit`, `thal-approach`, `thal-inside` | a generated ice giant's rings (Thal 3903 g, mw1:-1.0.0.15) |
| `ker-orbit`, `ker-site` | a generated giant at equinox (Ker 3867 h, mw1:-1.0.0.3), and its resource extraction site |
| `belt-cluster` | the main belt's Flora family cluster in Sol |
| `catalog` | the kinds in each material up close (8 kinds x 5 materials) |

`--before` adds each view with `?ringlook=0&ringrocks=0&ringv=1`: the sheet as the processor draws it and the old rocks. The pictures and `numbers.json` (rows, LODs, draws, triangles, frame times) are in `docs/ring-rocks/shots/`.

**Frame times** in `numbers.json` are **SwiftShader's** (the software card in this container): for shape only. The 2026-12-31 run (`--time --before`), median ms a frame:

| scene | rocks (rows) | draws | triangles | readbacks | ms (after) | ms (before) |
|---|---|---|---|---|---|---|
| saturn-orbit | - | - | - | 0 | 52 | 94 |
| saturn-approach | 396 | 4 | 36,924 | 0 | 46 | 94 |
| saturn-inside | 849 | 4 | 109,476 | 0 | 65 | 106 |
| saturn-backlit | 834 | 4 | 122,712 | 0 | 72 | 171 |
| saturn-b-ring | 1,108 | 4 | 132,804 | 0 | 69 | 105 |
| mavis-orbit | - | - | - | 0 | 85 | 159 |
| mavis-inside | 624 | 4 | 65,268 | 0 | 74 | 134 |
| thal-orbit | - | - | - | 0 | 69 | 119 |
| thal-approach | 284 | 4 | 23,196 | 0 | 65 | 110 |
| thal-inside | 910 | 4 | 99,024 | 0 | 87 | 128 |
| ker-orbit | - | - | - | 0 | 67 | 107 |
| ker-site | 2,851 | 4 | 343,044 | 0 | 141 | 270 |
| catalog | 40 | 1 | 69,120 | 0 | 131 | 283 |
| belt-cluster | 841 | 4 | 86,688 | 0 | 81 | 166 |

**Do not read the before and after columns as a speed-up.** Each "before" picture is a page opened fresh (its code not yet warm) while the "after" page was reused, and the full test suite was running on the same processor. They say only that nothing here is an order of magnitude off. The real numbers need the RTX run.

**The "before" pictures show no old rocks.** In these staged views the free camera holds the session still, so its solid-rock list (`rocksNear`) is never built; in play there would have been a few dozen of the old six icosahedra. The before pictures show the old sheet (`?ringlook=0`) and nothing else.

## Tests

- `tests/ring-rocks.test.mjs`: the pool, its kinds and LODs, materials and mixes, the generated structure.
- `tests/ring-field.test.mjs`: the shells and the law, determinism, the frame's plan (view, budget, LODs, crossfades, fade-ins, the making budget), version 2's solid rocks, the pins, `ringFieldAt`.
- `tests/gpu-ring-rocks.test.mjs`: the table and instance layouts as the shaders read them, the shaders' rules, the frame's numbers, the sheet's made structure and extra block slot, the warm list.

`tests/rings.test.mjs` and `tests/forward-scatter.test.mjs` pin ring version 1 with one commented line each (they test version 1's `rocksNear`). One literal in the sheet shader was kept as `tests/gpu-rings.test.mjs` reads it.

## Rough edges and what needs the owner

- **The real card:** `node tools/ring-rocks-shots.mjs --realgpu --time --before` on the RTX. The budget is designed for 1X HIGH at 60 fps (a few thousand rocks, 25k to 345k triangles, one pass: the most at a resource site), but it is untested there.
- **Entering a ring on version 2** makes the solid rocks' columns at once for the collision (about 2,500 rocks within 5.5 km: roughly 10 to 15 ms once, on arrival, if the drawer has not made them already).
- **The radar** shows every solid rock at its size, and on version 2 there are about four times as many (every body 20 m and up within 5.5 km).
- **Equinox:** a world whose Sun is in its ring plane (Ker 3867 h now) has nearly unlit rings, as in reality. The pictures use worlds that are not at equinox.
- **Ice glare:** clean ice in full sun is bright enough to catch the bloom. Its albedo and opposition surge were toned down once; the owner may want less (the starburst complaint).
- **The thinning** of the pebbles is a budget choice, not physics. The sheet's haze inside the layer is set gentle (`HAZE_K`) so the rocks can be seen; real dense rings are opaque along the plane within a few hundred meters.
