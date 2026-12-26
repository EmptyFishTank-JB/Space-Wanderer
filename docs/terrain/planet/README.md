# The planet generator (terrain version 4)

*Built 2026-12-26 on terrain version 3's stages 1 to 5 (`../landforms-plan.md`, `../contract.md` section 3b). `?terrain=unified&terrainv=4`. Versions 1, 2 and 3 are unchanged; authored worlds keep their look.*

The ask: a generated rocky world's continents, ocean basins, mountain belts, rifts and island arcs follow from a seeded plate layout; the crust's age and the heights from it; then a climate from latitude, height, prevailing winds, rain shadows and the distance from the sea; then biomes from the climate, driving the deserts, the snow line, the rivers' flow and the ground's colors and materials. All deterministic from the world's seed, read cell-wise and lazily, any world-wide pass done once on first ask.

## What was there and what is new

The plates were already there (`terrain.js`, README "Plate-driven terrain", `tests/terrain-plates.test.mjs`): 5 to 28 plates a world on a warped weighted Voronoi, continents grown over them, each boundary's kind from the plates' relative motion (a folded range where continents close, a coastal range and trench where an ocean dives under a continent, an island arc where two oceans close, a rift or a mid-ocean ridge where plates part, a fault where they slide), all on a padded cube map the card reads. So were a climate and biome table for the map (`celestial.js climateGen`, by latitude, height and winds over a 384 x 192 map) and stage 3's aridity by latitude and rain shadows. What this adds, on version 4 only:

| | what | where |
|---|---|---|
| crust age | a sea floor's depth from its age: it is made at a spreading boundary and sinks as the root of its age as it moves off (Parsons and Sclater's curve, flattening when old; 180 million years at 0.75 rad from its ridge); a continent a little higher near the closing boundaries that built it, lower over its old cratons; the ridge's own bump smaller (its broad rise is the young crust's) | `terrain.js crustAdj`, in the cube map |
| hotspot tracks | a living world's island chains run along their plate's motion from the hotspot, the youngest and tallest island over it | `terrain.js trackDir` |
| climate | a 192 x 96 map of the yearly mean: the temperature at the sea's level, the winds, the rain (mm a year), the distance from the sea, the sea air's share; made once a world | `planet-climate.js` |
| biomes | thirteen from the temperature at the ground and the rain against the warmth's evaporation (the aridity index): ice, tundra, boreal forest, cold desert, cold steppe, grassland, temperate forest and rainforest, shrubland, desert, savanna, tropical seasonal forest and rainforest | `planet-climate.js biomeOf`, `BIOMES` |
| deserts | stage 3's dry regions placed where the climate is dry (aridity index under about 0.25) instead of by latitude and a guess at the rain shadow | `dry-regions.js dryRegions(..., arid)` |
| rivers | stage 5's flow: each level 0 cell's area times its runoff (the rain less what the warmth evaporates, against a temperate world's 450 mm), a finer node's own cell's likewise; a desert's streams are dry beds and its valleys canyons (the climate's dryness counts as stage 3's mark does); the old drainage raster's weights are the runoff too | `rivers.js`, `terrain3.js groundNoRiv`, `terrain.js riversGen` |
| colors and materials | the map painted from the biomes (alpine ground over the tree line, snow where it lies all year, sea ice where the sea freezes): the ball from orbit, the near ground and the ground's materials (which read the map's green, sand and white) all follow | `celestial.js pgTextureGen`, `planet-climate.js landColorPg` |
| snow line | the card's snow line from the climate's own sea-level temperature (milder coasts, colder continental interiors), carried in the map's alpha | `gpu-terrain-light.js snowLine`, `uSnowK` |

## The climate

Annual means, on a 192 x 96 map in the terrain's frame (about 210 km cells on an Earth-sized world), one pass a world:

- **Temperature at the sea's level:** the latitude's curve (`tempAtLat`: the world's mean temperature from its star, flat across the tropics, steep toward the poles; the same curve the card's snow line had), plus where the sea's air reaches: the share of maritime air is carried on the wind from the sea and fades over land (1,400 km), and a place the sea's air does not reach is 3 deg C warmer at the equator and up to 11 colder at the poles (continentality); a slow wobble of 2.5 deg C. At the ground: 6.5 deg C a kilometer colder.
- **Winds:** `weather.js windOf`'s bands (easterly trades, westerlies, polar easterlies) so the climate agrees with the clouds' drift and the dunes; the ground's own turning (toward the equator in the trades, toward the pole in the westerlies), which windOf's clouds' level does not have.
- **Rain:** water vapor over the sea relaxes to what warm air holds (grows 5% a degree), is carried a step along the wind each sweep (a semi-Lagrangian step of one cell, at least a third of a cell where the wind is weak) and stirred a little every way (the seasons' shifts, the monsoons, eddies: so a lee coast is not bone dry); over land it rains out at a rate set by where air rises and sinks (the equator's convergence, the storm tracks near 50 degrees wet; the subtropical highs and the poles dry), more where the ground climbs up the wind (about a tenth of the water a kilometer, past the first 300 m, less under the subtropical highs' lid), much less where it falls away in the lee; 55% of what falls is given back to the air by the land. As many sweeps as a wind needs to cross the widest continent (about 96). Rain is what the air sheds over a cell, in mm a year, smoothed twice over land and over sea.
- **The distance from the sea** by a chamfer over the map, round the date line.

What it gives (`maps/maps.json`, the land's share of each biome): a temperate world (earth5, 300 K) 27% ice, 9% tundra, 6% boreal forest, 10% temperate forest, 7% temperate rainforest, 7% shrubland, 8% desert, 20% savanna, 4% tropical forests; a warm one (earth3, 324 K) 20% ice (its poles and peaks), 12% temperate forest, 16% savanna, 13% tropical forests, 8% desert; cold worlds (244 K, 241 K) are ice and tundra. Over the sea the circulation's belts are clean (earth5: about 2,000 mm a year under the equator, 180 in the subtropical highs, 1,000 in the storm tracks); over land the windward side of a range gets about twice what its lee gets (`tests/planet-gen.test.mjs`).

## Maps

`node tools/planet-maps.mjs` (Node only): `maps/sheet-<world>.png` for six worlds (five living, one dry rocky: the plates and crust age alone), each the plates and their boundaries by kind, the crust's age, the heights, the temperature at the ground, the rain and the winds, the biomes, and the map the game paints; `maps/maps.json` the numbers.

## Pictures

`node tools/planet-shots.mjs [--realgpu]`: three living worlds and a dry rocky one from orbit (3.2 and 1.25 radii out) and on the ground (a forest, a desert, a range at its snow line; rough ground on the rocky world), before (`?terrainv=3`) and after (`?terrainv=4`), the same cameras (`views.json`), 640 x 360 at render scale 1, HIGH effects, clouds off, orbit lines off. `sheet-orbit-views.png` and `sheet-ground-views.png` gather the seeds; `sheet-<world>.png` one world's views. Here on SwiftShader **without the terrain materials** (a software card takes many minutes to bake them; `--mats`, and always with `--realgpu`).

## Measured

Cloud container (four cores shared with other sessions' test runs: the processor's timings are rough), SwiftShader as the card: frame times are a software card's, not a real card's.

- **Card against processor** (`tools/terrain-gpu-check.mjs`, `gpu-check.json`): the generated living world `0.-6.-2.3 p2` on version 4, 0.18 m worst at any level, none over 0.6 m (186,000 vertices); Tamsin on version 4 is version 3's ground (0.26 m, as on version 3). That same world on version 3 is 1.96 m off (3 vertices over 0.6 m) and was 1.84 m on version 4's first build (61 over): a coastal range's fade (`kc`) moves 72 m per unit of the broad ground, and an island's flank 0.07% of its height per float32 step of `2 - 2 dot`. Version 4 fades the landforms by the ground without the ranges' fine ridges (their mean put in) and takes an island's distance as its chord squared; versions 1 to 3 keep their forms (the same world on version 3 is unchanged: 1.96 m).
- **The JS twin** agrees with `heightSmooth3` to under 1e-9 km on version 4's plates (`tests/planet-gen.test.mjs`).
- **Processor cost** (`node tools/planet-cost.mjs`, `cost.json`; two worlds, version 3 against 4): see the table below.

| | earth5 v3 | earth5 v4 | earth3 v3 | earth3 v4 |
|---|---|---|---|---|
| the plates (ms) | 89.4 | 80.8 | 29.1 | 117.4 |
| the cube map's six faces (ms; in slices ahead of arrival) | 78 | 234.3 | 75.4 | 513.4 |
| the climate, whole (ms; in slices) | - | 312.6 | - | 247.9 |
| its slices | - | 296 | - | 296 |
| its longest slice (ms, a loaded machine) | - | 17.5 | - | 15.7 |
| a climate read (us) | - | 0.82 | - | 1.04 |
| the old drainage raster (ms) | 636.8 | 442.2 | 439.2 | 474.2 |
| the 384 x 192 map (ms) | 409.4 | 491.2 | 445.6 | 396.4 |
| stage 3's dry regions (ms) | 91.6 | 29.9 | 36.9 | 18.3 |
| stage 5's level 0 (ms) | 439.8 | 317.4 | 305.6 | 211.2 |
| a height sample near a spot, cold (us) | 898 | 410 | 616 | 402 |
| the same, warm (us) | 19 | 25 | 24 | 28 |
| planetFlags (us) | - | 7.7 | - | 6.8 |

The faces cost 3 to 7 times version 3's (the crust's age asks every pair of plates at each of the 31,000 texels); they are made in slices (a slice every two rows on version 4). The climate is the one new world-wide pass, about 0.2 to 0.3 s, in about 300 slices inside the old drainage's job. Samples cost what version 3's do (the climate is read only when a river node or a dry region is first made).

## Left rough

- The climate is a yearly mean on 210 km cells: no seasons, no monsoon reversal, no ocean currents (a cold current's coastal desert, a warm current's mild coast), no sea ice feeding back. A rain shadow narrower than a cell is smeared; the windward and lee rain are by the cell's climb.
- Generated worlds are mountainous (drama 1.6 to 2.2; their land stands 2 to 3.5 km on average on the worlds measured), so much tropical land is temperate forest or savanna by height, and rain is dominated by ranges.
- The map is painted for the scenes' default version: a world pinned to version 3 by a craft standing on it, in a version 4 flight, shows version 4's colors and coasts over version 3's ground until the craft leaves (visual only; the ground under the craft is the saved one).
- The biomes drive the map's colors (and through them the materials' choice), the dry regions, the snow line and the rivers. They do not yet drive the plants' kinds and densities (`flora.js`), the rocks, the clouds' cover (`weather.js` reads the map's own clouds) or the processor's raster.
- A dry rocky world's climate is not worked out (it has no seas: no rain to carry); its planet generator is the crust's age alone.
- In the shots, earth5's orbit view sits over its polar ice continent (the camera's picker took the most land in view), so before and after are both mostly ice; the ground views' before and after share a camera planned on version 4's ground, so where the ground moved (a coast, the crust's age) the two look at different relief.
- The card has not run version 4 (only SwiftShader here). Its cost there is version 3's: the height function is the same, the plates' cube map is the same size, and the snow line adds one texture read a pixel.
