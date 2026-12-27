# Flora

Modeled trees, shrubs, cacti, grasses and flowers on the living worlds, in the place of the old crossed blades and cones. The graphics card's alone (the
processor draws the old plants, as it always has); `?flora=0` brings the old plants back on the card too, and `tools/gpu-parity.mjs` turns the flora off.

## What there is

31 species from Blender-ready scripts (`tools/blender/flora/`), two or three seeded variants each, three levels of detail and an impostor:

| family | species |
| --- | --- |
| conifers | spruce/fir (one species, its variants either), pine, krummholz (wind-flagged, at the tree line) |
| broadleaf | oak, maple, birch, kapok (buttress roots, emergent), acacia (flat umbrella), mangrove (stilt roots), snag (dead, silver) |
| palms | coconut (leaning, feather fronds), fan palm (skirt of dead leaves) |
| shrubs and ground | bush, desert scrub, tumbleweed, heather, fern, alpine cushion |
| succulents | saguaro (with arms), prickly pear, barrel, agave, yucca (Joshua-tree-like) |
| grasses and flowers | grass tuft, dry tussock, wildflowers (red, yellow, blue: heads big enough to read at 1X), reeds (with cattails) |
| alien | lantern tree (glowing pods at night), fan tree, spiral, cap: painted pale, the world's own hue laid on (from its seed) |

Pictures: `docs/flora/<sheet>/` (`tools/flora-shots.mjs`): `earth-temperate`, `earth-boreal`, `earth-tropic`, `life` (Tamsin), `life-alien`, `edge` (50 m, 500 m and 5 km up),
`closeups` (every species, `?floraonly=<species>`). `-new` is the flora, `-old` the same camera with `?flora=0`. `followups.png` and `followups/`: before (left) and after the fuller
pine, the flat-rosette agave (it was a dark little pyramid far off), the grass on rough ground and a ship landed in a wood (`--sheets fixes`; SwiftShader).

**Generated trees and version 4's biomes** (2026-12-27): on terrain version 4's worlds the climate's biomes choose the kinds and densities, with generated trees, each plant's own shape and a
gust field: `generated.md`. Versions 1 to 3 and Earth are as below.

## Where it grows (`src/flight/flora-place.js`)

The plants stand where they always did: the same cells and seeds (`render.js detail()` on terrain version 1's latitude grid, `scatter.js` on 2 and 3), so saves, marks' clearings and
the plant list are untouched (`tests/flora.test.mjs` checks the list against main's digest on versions 1 and 2). Only what each plant is changes, from its own draws (`h1` size, `h2`
species, `h3` variant and tint) and the climate where it stands:

- **Earth**: its map's classes (`earthmap.js`): jungle, forest, taiga, tundra, grass, savanna, arid, desert; its mountains by latitude and height (wooded low, alpine above the top
  15% of the world's land), its peaks alpine; warm coasts (low ground, growing season over 19 C) palms and mangroves.
- **A generated Earth-like world**: a growing-season temperature from its own `tempK`, the latitude and the height above where its land usually lies (4.5 C a km, gentler than the air's 6.5 since the game's relief stands taller: a tree line on its
  ranges), and a wetness from its seed's broad noise and the rain belts; too hot (over 42 C) is desert, over 56 C (or under -14 C) bare.
- **Terrain version 3**: its deserts are bare (`scatter.js dryBare`, stage 3), as before.
- **Any other living world**: the alien families and low cover, in its hue.
- **Kelvaris** (its own herds) and **Nyxar** grow none, as `detail()` already leaves their plants out.

A biome's table can say `none`: a desert's open ground stays open (the cell is still there; only nothing is drawn in it).

## Solid things and ships (`src/flight/flora-collide.js`)

- **Solid**: tree trunks, krummholz, big bushes and scrub, saguaro, prickly pear, yucca and the alien trees stop the Beetle and a suit on foot (a trunk radius per species, `SOLID`, at the
  plant's own scale). Grass, flowers, ferns, heather, cushions, reeds, tumbleweed, barrel cacti and agaves (half a meter tall) stay passable.
- **The same plants as drawn**: the same cells, seeds and picks as the near list; only the cells within a few meters are asked. Solid only while the flora is what is drawn (not the
  processor's plants, not `?flora=0`).
- The Beetle is pushed out of a trunk and meets it as it meets a rock's face (head-on it stops with a small bounce, at a glance it turns along it, damage by the speed into it). Walking,
  you are pushed out; a jump over a low shrub clears it.
- **Ships clear, they are never blocked**: landing is allowed anywhere it was, and the plants taller than 1.2 m under the ship's (or skiff's) hull box, 1.5 m and 0.6 of their crown past
  it, are not drawn and not solid. They go on the crossfade's dither from 60 m over the ground down to 25 m, and come back as it lifts. Nothing is saved: it follows from where the craft
  is. Only the craft nearest the eye clears on the card (one box of uniforms).

## The levels (`src/flight/flora.js`)

- **Near**: the plants `detail()` finds within 170 m (about 1,500 a frame) are drawn at a level by their height on screen at the real focal length: level 0 over 56 px tall (1X),
  level 1 over 26, level 2 over 16, else the impostor (a shrub or ground plant wider than it is tall goes by its width); 15% of hysteresis. A change of level is a dithered crossfade of 0.35 s (both levels drawn on complementary halves of a 4 x 4
  pattern, each plant's own offset), so nothing pops. The near list fades out over its last 20 m on the pattern the far list fades in on.
- **Far**: trees from there out to 3.2 km, impostors only, a list on the card relative to an anchor, gathered again a slice a frame once the eye is 250 m from it. Thinned as
  (360 / d)^1.5 by each tree's rank: cells on a stride-4 lattice rank first, then stride 2, then the rest, so the thinning is the same whatever the anchor and fades rather than pops.
  An impostor fades out between 1.2 and 0.5 px tall. Only meshes are the processor's per frame; the far list is uploaded once a gathering.
- **Impostors**: baked on the card from each species-variant's level 1 when the flora first draws (a few a frame): 8 x 8 views on the hemi-octahedron, 32 px each, albedo with
  coverage and normal with occlusion (two RGBA8 texture arrays, a layer a species-variant, mipmapped). The four views nearest the way a tree is seen are blended, so circling a tree
  shows no step. Lit like the meshes.
- **Grass**: shader blades on the cube lattice's cells of about 4 m out to 42 m, 224 blades a patch, one triangle each; fewer the farther (none at the reach), widened to a pixel when
  thinner, their corners on the ground's heights.
- **Grass on the drawn ground** (`src/flight/flora-ground.js`): the near ground's two finest rings are coarser than the patches' 4 m samples and morph toward the next ring, so their
  vertex heights as drawn go to the card each frame and every blade's root is put on the triangle under it. The unified terrain (`?terrain=unified`) has no rings: the blades stand on their own
  samples there.

## Light and wind (`src/flight/gpu-flora-glsl.js`)

Light: the star through the ground's own feathered terminator at the plant's foot, the terrain's long shadows on version 3 (`INSTANCE_SHADOW`), wrapped diffuse on foliage,
light through the leaves from behind (warmer), baked crown occlusion, leaf normals bent out from the crown's middle, the sky's light from above, the ground's haze (the ball's aerial
haze where the frame has it). The alpha test is eased by the mip level, so a far crown keeps its body.

Wind: the trunk sways down the wind by the square of the height share, branches bend, leaves flutter on their branch's own phase, gusts travel down the wind (70 m long, every 12 s).
The direction and strength are `weather.js windOf` (or `sea.js windAt` on a world with seas) at the eye. Every clock is a whole number of turns of a 600 s loop, reduced on the
processor in float64 (`card-time.js wrap`), so a career's mission clock never steps.

## Files

| file | what |
| --- | --- |
| `assets/flora/flora.json` | the species, variants, levels (index ranges), sizes, the atlas's tiles, the vertex layout |
| `assets/flora/flora.bin` | the vertices (28 bytes each, below), then the indices (uint32) |
| `assets/flora/flora-tex.png` | the atlas: 512 x 512, 8 x 8 tiles of 64 px (bark opaque, foliage with a hard alpha) |
| `assets/flora/owner/` | the owner's own plants (same format), taking the place of generated species of the same name |

Vertex attributes (28 bytes): position (3 x float32, m), normal (4 x snorm8), uv (2 x unorm16, into the atlas, v from the top), ao and material (unorm8: occlusion 0..1, flags), wind
(4 x unorm8: trunk sway, branch bend, leaf flutter, phase). Material flags: 1 alpha-tested, 2 foliage (two-sided, translucent, wrap light), 4 the world's hue, 8 glows at night.

## Building and the owner's plants

`python3 tools/blender/flora/build_flora.py` writes the three files (pure Python with numpy and Pillow; deterministic). Inside Blender,
`blender -b -P tools/blender/flora/build_flora.py -- --blend flora.blend` also builds every mesh as an object named `<species>_v<n>_lod<k>`, with `ao` and `wind` attributes.

To drop in your own: model in a .blend, objects named `<species>_v<n>_lod<k>` (a game species id, every variant with lod0, lod1 and lod2), then
`blender -b my_trees.blend -P tools/blender/flora/export_owner.py` writes `assets/flora/owner/`. Rules:

- **Scale and pivot**: meters, +Z up, the foot of the trunk at the object's origin (transforms are applied on export). Keep the species' size class (a tree 5 to 45 m, ground cover under 1.5 m).
- **Levels**: lod0 the full plant (up to about 3,000 triangles), lod1 about a third, lod2 a few dozen to a hundred and fifty, the same silhouette (the crossfade blends them, and the
  impostor is baked from lod1).
- **Materials**: one UV map into the atlas (`--atlas my.png` replaces it: keep the tiles you still use). Slot names starting `leaf` or `foliage` are alpha-tested foliage; `alien`
  takes the world's hue; `glow` lights at night; anything else is bark.
- **Wind and occlusion**: point attributes `wind` (color: trunk, branch, leaf, phase, 0..1) and `ao` (float 0..1). Without them the exporter gives the trunk's sway by height and a
  full flutter on foliage, no occlusion.

## Measuring

`node tools/flora-shots.mjs [--sheets ...] [--closeups] [--old] [--realgpu]` takes the pictures and writes `check.json` (frame times, the flora's counts: meshes, groups, impostors, far
list, grass patches, baked layers, the processor's milliseconds). SwiftShader unless `--realgpu`.

Measured (2026-12-26, SwiftShader in the cloud container, 1X on HIGH; a software card's frame times say little about a real one: `--realgpu` on the owner's card is still to do):

- a forest view from 30 m: about 415 to 520 meshes in 30 to 40 draws, 250 to 500 near impostors, 28,000 to 35,000 far trees (one draw), 200 to 380 grass patches (one draw); a
  grassland: 55 meshes, about 1,000 near impostors, 2,500 far trees;
- the processor's share a frame (the near list's picks, levels and packing, a slice of the far list, the grass): 0.5 to 1.5 ms typically, up to 7 ms on a frame a far gathering or new
  grass cells land in;
- the far list's gathering in Node: about 0.6 s of work on terrain version 1 and 1.5 to 1.8 s on version 3, spread over frames of 2.5 ms (7.5 ms while nothing stands yet); its first
  slices no longer run long: the world's land heights (the one-time cost) are sampled a few ms a frame before anything is picked (a dozen frames on arriving), and the list is packed as
  it is gathered (in Node, under load: the first eight slices 2 to 7 ms; later single slices of up to about 20 ms are the garbage collector's);
- the impostors' bake: 77 layers, six a frame (13 frames), once a card; their two arrays take about 54 MB of the card's memory.

Per-view numbers are in `docs/flora/check.json`.
