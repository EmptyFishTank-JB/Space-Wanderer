# Generated trees and version 4's biomes (unified terrain stage 3: the plants)

The plants half of `docs/TODO.md` "Unified terrain, stage 3" (trees, wind, placement) and item (2) of "The planet generator (terrain version 4), what is left" (the biomes choosing the
plants' kinds and densities). Card only, as the flora always was: the processor draws the old plants, as it does today. Rocks, outcrops and craters are another piece of work (not here).

## What it does

- **Generated trees** (`src/flight/flora-gen.js`): a branching generator builds a pool of meshes per species from seeds, in the game, a slice of 2 ms a frame (`gpu-flora.js GEN_MS`), kept
  for the session. Broadleaf crowns, the savanna's umbrella trees, the shrubs and the alien crowns grow by **space colonization** (attraction points filling the crown's envelope: an
  ellipsoid, a flat-bottomed dome, a disk, a ground hemisphere, a column, an open cup); the conifers and the succulents by an **L-system-like recursion** (whorls shorter toward the top,
  sprays drooping; a candelabra's arms turning up; an ocotillo's whips). Radii by the pipe model; branches drawn as tubes with the bark tiles, leaves as crossed cards with the atlas's
  pixel-art leaf tiles (the pixel style), their normals bent out from the crown's middle.
- **Species** (`GEN_SPECIES`), 3 variants each unless said: `g_emergent` (tropical rainforest emergent, its foot flared), `g_tropical` (the forest's middle story), `g_oakish` and `g_mapleish`
  (temperate deciduous: broad and ovoid crowns), `g_fir` and `g_pine` (boreal conifers: narrow cone, high open crown), `g_umbrella` (savanna acacia-like, forking low), `g_shrub` (dry
  shrubland and desert), `g_tundra` (2: low willow scrub), `g_candelabra` and `g_ocotillo` (2 each: desert succulents). 30 species-variants. An alien living world gets **three species of its
  own** from its seed (`alienSpecies`: a weeping, spire, umbrella, orb or chalice crown, alien leaf tiles, the world's hue laid on by the card; a pod-leaved one glows at night), 2 variants each.
- **Levels**: three meshes per species-variant, each within its budget (lod0 at most 3,000 triangles, lod1 1,100, lod2 220; built again coarser while over it): lod1 keeps the thicker
  branches and clusters the leaves on a grid into fewer, bigger cards; lod2 is the trunk, the main limbs and a dozen big cards over the same crown. The impostor (8 x 8 views) is baked on the
  card from lod1, like the Blender species'. They are chosen by size on screen with the dithered crossfade (`flora.js`, DECISIONS' LOD rule), unchanged.
- **Wind** (vertex shader, the weather's direction and strength at the eye): the trunk's sway by the square of the height share, the bend growing out along each branch from where it leaves
  the trunk, the leaves' flutter, and **each branch its own phase** (its leaves take it), so the windward and lee sides of a crown move apart. On version 4's worlds a **gust field** is added
  (`gpu-flora-glsl.js gustAt`): two octaves of value noise (36 m and 18 m cells, repeating every 1,152 m) carried down the wind at up to 11 m/s, over the old 70 m wave, so a gust sweeps
  visibly through a stand and rolls over a field; the grass reads the same field. The carry is summed frame by frame on the processor and wrapped in float64 (a change of the wind's way turns
  the field, never jumps it).
- **Each plant its own shape** (version 4's worlds; `varyOf`): the crown squashed or stretched (plus or minus 13%), a lean of up to about 4 degrees, a bend carrying the crown further down its
  way, the leaves' color a little lighter, darker, yellower or bluer, and each branch's leaves a shade apart. The impostor takes the same lean and squash (no jump at the crossfade).
- **Version 4's biomes choose the kinds and densities** (`flora-place.js biomeV4`, `V4_BIOMES`): the climate's Whittaker biome at the plant (`terrain3.js planetFlags`, its temperature
  at the plant's own height) picks from a table of generated and Blender species, then the biome's density keeps a share of the cells: the woody plants (trees and shrubs) by `keepW`, in
  **clumps** (`clumpAt`: noise of about 90 m and 35 m from the world's seed; `clump` 0 evenly to 1 in stands with open ground between), the ground cover by `keepG`, a little thinner inside
  the stands. A tropical rainforest is closed (emergents over the middle story over ferns and bushes), a temperate forest closed broadleaf, a boreal forest conifers with birch, a savanna open
  grass with stands of umbrella trees, a tundra low scrub and cushions with no trees, a desert bare with a succulent or a shrub here and there, ice bare. Warm low shores (under 6 m, within
  40 km of the sea on the climate's map) keep the palms and mangroves. The near grass's share and color follow the same biomes (`GRASS_V4`).
- **An alien living world under the planet generator** (version 4; no seas, so no climate): its own three generated species take the alien families' place in its table (lantern, fan
  tree, spiral and cap no longer grow there), without the biomes' densities.
- **Deterministic per cell**: the cells, their seeds and draws are the scatter's (`scatter.js`, contract section 2); the pick and the keep are pure functions of the cell's draws, the
  climate and the clump noise, so the same spot has the same tree from any eye, on every visit (`tests/flora-gen.test.mjs`).

## What is untouched

- **Terrain versions 1 to 3 and every Sol world** (Earth included, on any version): `floraGenOn(body)` is true only on version 4 under the planet generator (`planet-gen.js planetOn`), on a
  living plate world with its climate or an alien living world. Elsewhere the picks, the species and the shaders' look are exactly as before (`uVary.x` 0: the old gust wave alone, no per-plant shape). `?floravary=1` turns the per-plant
  shape and the gust field on everywhere, to look at them.
- **`?floragen=0`**: version 4's plants as they were (version 3's picks, no generated trees, no per-plant shape). The contract's rule for a change to placement on existing worlds is met by the
  version: version 4 is not frozen (contract section 3), and the flag gives the old look back for comparing.
- The processor's plants, the near list's cells, the far list's thinning, the levels' thresholds and the crossfade.

## Solid things

The generated trees' trunks stop the Beetle and a suit on foot like the Blender species' (`flora-collide.js`, `flora-gen.js genSolid`): the trunk radius and each variant's height and reach
come from the species' parameters (no mesh needed, so collision works without a card and before the pool is built). The low tundra scrub is passable.

## The pool on the card

`gpu-flora.js` keeps `GEN_SLOTS` (32) more species-variant rows and impostor layers than the files have. When a version 4 world's pool is built it is laid beside the files' species
(`flora-assets.js installGen`: one vertex and index buffer pair, its rows), its impostors baked six a frame, and the far list gathered again. Till then each generated species is drawn as
its nearest Blender species (`GEN_FALLBACK`). The Earth-like pool is built once a session and shared by every such world; an alien world's is its own.

## Cost

Measured 2026-12-27 in the cloud container (4 shared cores at a load of 15 to 20 from other work, SwiftShader as the card). A software card's frame times say little about a real one,
and the processor's numbers here run slow; the real card's are still to take (`--realgpu`, below). The golden run's budget is 7 to 12 ms a frame on the owner's RTX 3060 Ti at 1X on HIGH.

| what | before | after | notes |
| --- | --- | --- | --- |
| the pool's building (Earth-like set, 30 species-variants), once a session | none | 170 ms of processor time warm, 380 ms cold (Node); 420 to 560 ms of wall time in the page here | in 2 ms slices a frame (`GEN_MS`); median piece 0.02 ms, 99th percentile 2.2 ms, worst piece 4 to 8 ms warm (17 ms cold) |
| an alien world's pool (6) | none | about 70 ms | |
| card memory | the flora's 77 impostor layers (~54 MB), 2.2 MB of meshes | + 32 impostor layers (~22 MB) + 3.7 MB of meshes (2.7 vertices, 1.0 indices) | the 32 layers are reserved whatever the world |
| near meshes' triangles, a dense forest | Blender trees: earth5's tundra under the old picks (a broadleaf and spruce wood, 4 m up) 565 meshes, 197,000 triangles; Earth's forest (28 m up) 417 meshes, 145,000 | generated trees: earth5's forest (30 m up) 551 meshes, 401,000; its boreal forest (28 m up) 694 meshes, 534,000 | about twice the triangles a mesh: the generated levels are fuller (lod0 up to 3,000, lod1 up to 1,100 against the Blender trees' ~1,300 and ~360) |
| draws, a forest | 44 (Earth) | 30 to 42 | one instanced draw a mesh level in use, as before |
| the flora's processor time a frame (picks, levels, packing, far slice, grass) | 0.9 to 5.3 ms | 0.7 to 3.6 ms | on this loaded box; a version 4 pick asks the climate and two noise reads, once a plant |
| the far list's gathering, a forest spot (Node, all slices) | 2.9 s (old picks, first call includes the climate) | 0.49 s for 34,000 trees | savanna 0.93 to 0.37 s, desert 0.88 to 0.39 s |
| SwiftShader frame, earth5 forest view | 2,700 ms (old picks: open ground) | 2,550 ms (closed forest) | the dense forest costs no more on a software card than the old sparse picks |
| SwiftShader frame, Earth's forest (version 1, unchanged) | 900 ms | 1,150 ms | the same picture: the difference is this box's load |
| shaders | | the gust field: 16 hashes a vertex (two octaves); each plant's shape: a few multiplies | version 4 only (`uVary`); no texture reads added, no readbacks, no new passes |

So, against the golden run's budget: on the processor nothing a frame once the pool is built (a 2 ms slice a frame for a few seconds after arriving on a version 4 world); on the card, up to
about half a million near-tree triangles in a dense forest (about twice the Blender trees' for the same number of trees) and the gust field's arithmetic. A 3060 Ti draws half a million
instanced triangles in well under a millisecond (an estimate, not measured here); if the real card's run shows the forest over budget, lowering `LOD_TRIS` (flora-gen.js) is the knob.
Per-view numbers: `docs/flora/v4/check.json`.

## Pictures

`node tools/flora-v4-shots.mjs [--views forest,rainforest,boreal,savanna,desert,tundra,grove,alien,earth-forest,earth-savanna] [--realgpu]` writes `docs/flora/v4/<view>-before.png` (`?floragen=0`)
and `-after.png`, `sheet.png`, `check.json`. The cameras are planned from version 4's climate on earth5 (`mw1:0.-6.-2.3 p2`) and earth3 (`mw1:6.-4.6.4 p2`), an alien living world (`mw1:10.-2.-8.2 p3`), and Earth on
version 1 (no change expected: the same picture before and after). The "before" of a version 4 view is a different stand of plants, not only different trees: the old rule (version 3's
generated-world climate) and the planet generator's climate disagree about many places (the old picks put a broadleaf forest on earth5's tundra and a jungle on its boreal forest). On the owner's card: `node tools/flora-v4-shots.mjs --realgpu --out docs/flora/v4-realgpu`.

## Left

- The generator runs in JS only; the TODO's "same generator in Blender (Python), checked against each other" is not built (the Blender species are the old scripts').
- Dense rainforests are as dense as the plant lattice allows (7 m cells, about 60% filled): an understory denser than that would need a second plant layer (contract section 5's hook).
- Version 4's dry regions (dunes, playas) stay bare (`scatter.js dryBare`, unchanged); the desert's succulents stand on the desert biome's other ground.
- The bushes and grass "fading into the ground material's shading" farther out is the old grass (shader blades to 42 m) over the ground's materials; no new far grass shading.
- An alien world's umbrella crown reads as flat, table-like layers from the ground (`alien-after.png`): a smaller card or a curved layer would read better.
- Shots are SwiftShader's without the terrain materials; the real card has not run it.
