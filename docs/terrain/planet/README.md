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

`node tools/planet-shots.mjs [--realgpu]`: three living worlds and a dry rocky one from orbit (3.2 and 1.25 radii out) and on the ground (a forest, a desert, a range at its snow line; rough ground on the rocky world), before (`?terrainv=3`) and after (`?terrainv=4`), the same cameras (`views.json`), 640 x 360 at render scale 1, HIGH effects, clouds off, orbit lines off. `sheet-orbit-views.png` and `sheet-ground-views.png` gather the seeds; `sheet-<world>.png` one world's views. Here on SwiftShader **without the terrain materials** (a software card takes many minutes to bake them; `--mats`, and always with `--realgpu`). With `--mats` on SwiftShader the page bakes a whole material a frame (`&matrows=512`, `--matrows N`) and every view waits until all 13 are baked (about 7 minutes a view here).

## Fixed: the deserts' stripes and the rivers from orbit

*2026-12-26, after the owner's first run on the card (`node tools/planet-shots.mjs --realgpu`). Versions 1 to 3 are unchanged (their heights and dry regions hash the same as before at a few hundred points a world, and the card's materials draw them as before).*

**The stripes.** Every version 4 desert seen from the ground had strong, evenly spaced parallel stripes across it (earth3, earth5 and earth6's desert views); version 3's views of the same spots had none. It was the ground materials, not the ground: the materials' coarser scales (`gpu-terrain-materials.js matEval`: the tile again at 16, 256, 4,096 and 65,536 times its size, each turned by an integer matrix) blow the sand's tile up, and sand's tile is a ruled ripple (a Blender wave, about 15 to a 2 m tile), so its ripples came back as "dunes" 10 m, 340 m and 5 km apart, every one the same spacing and heading (the cube face's axes, not the wind), the color swinging about 30% from stripe to stripe. Version 4 showed it everywhere because its map paints deserts in the biome's pale warm sand, which the materials read as sand (`matWeights`); version 3's map rarely reached that color. On version 4's ground (`uMatK.w`, set where the map carries the climate) the two ruled tiles, sand and snow (`MAT_RULED`), keep the finest two scales only (ripples to about a meter, the mips fading them by distance); every other material keeps all five. Before and after, version 4 with the materials on SwiftShader (`node tools/planet-shots.mjs --world earth3,earth5,earth6 --views desert,snowline --ways after --mats`, at main 4f692300 and here): `stripes/sheet-desert-materials.png` and its pictures. The other biomes: forest is grass and dirt (noise tiles, no ruled pattern); earth6's snow line looks the same before and after (its snow is mostly the card's snow line over rock, not the snow material), a faint banding in its far snowfield there either way; rock's tile has a wave too, as strata on cliffs, left as it is. *(2026-12-27: versions 1 to 3 had the same stripes, on Earth's deserts and every world's snow; fixed there with a noise tile's coarse scales, `?matruled=0` for the old look: `docs/terrain/mat-stripes/README.md`.)*

**The dunes** were ruled too, in the heights: a transverse dune field (stage 3, `drylands.js transverse`, the same on the card) repeats one crest exactly along the wind (its noises change along the crests only, so its faces keep their angles): the autocorrelation of the dunes' height along the wind is 1.00 at the field's spacing. On version 4 (`vary`, the region's spare float) the spacing wanders along the wind (the phase pushed by a slow noise 24 spacings across, the crest's own profile drawn to the local spacing so its faces stay at 10 and 35.5 degrees), and each crest breaks off here and there along its length (its height its own, changing only between crests where the sand is flat; a coarse grid carries the broken field's mean, `BREAK_MEAN`). Earth5's two fields: 0.32 and 0.49. Barchans and star dunes were never ruled (their cells are random); linear dunes wander already. The card against the processor on version 4's generated world (`tools/terrain-gpu-check.mjs`): 0.177 m worst, none over 0.6 m, as before.

**The rivers from orbit.** Version 3's orbit views had thin blue rivers on the continents and version 4's did not, but the drainage had not dried them out: on the land with over 700 mm of rain a year (version 4's climate) version 4 draws more river than version 3 (earth3 682 river texels against 352, earth5 304 against 204, earth6 464 against 295, every second texel of the 1024 x 512 raster). The map lost them: a map made whole (`textureNow`, which the shot tool calls to have the finished map at once) while the drainage was still being worked out in slices (started by the game's coarse stand-in map) found no rivers yet (`riverAt` reads none while it builds) and kept none. Version 4's drainage waits on the climate, so it lost the race more often (version 3 lost it too, now and then). A plate world's map now finishes a drainage under way first (`celestial.js plateTextureGen`); the game's own order (`world-prep.js`) already had it done, so in play nothing changes.

**The climate's slices** were 15 to 17 ms on a loaded machine (the shot tool's run; budget about 2). The longest were the first sweeps of the moisture (run before the engine had compiled them), the last (which writes the rain: a new path) and the first rows of heights. Those sweeps are now cut into bands of 16 rows (each row reads only the last sweep's air and writes its own, so the numbers are the same, checked to the bit on three worlds), the heights a sixth of a row a slice, the smoothing four rows a slice: the longest slice is 2.9 ms on earth5 and 1.8 ms on earth3 (`node tools/planet-cost.mjs`, Node, the machine quiet; 3 to 8 ms while shot runs shared its cores, where it had been 11 to 13), in 838 slices instead of 296, the whole the same (255 and 180 ms).

Tests: `tests/planet-rivers-dunes.test.mjs` (a map asked for during the drainage keeps its rivers; a wet world's rivers on its wet land as dense as version 3's; the transverse fields' regularity, slopes and mean; the sand's stripes measured on a processor model of the card's scale stack from a desert view's camera: the autocorrelation of the color along the ground, 0.4 to 0.7 along most headings before, 0 after).

## Fixed: the terraced valley walls and the river views' frame cost

*2026-12-27.* Earth5's forest view showed its river's valley wall as a row of regular terraces: the wall was a plane of one slope (0.400 m/m over a kilometer, a knife-edged rim) and the card's gullies, drawn downhill at 1,024 m, made identical lobes of it. Version 4's valleys now have walls of their own (a round foot, a rounded rim, the ground's relief on their upper parts, spurs; version 3's worlds the same to the bit), and on their walls the card leaves out the 1,024 m gullies: `../stage5/README.md`, "Valley walls (terrain version 4)"; `forest-after.png` of the three living worlds are this. The river views' extra frame cost on the owner's card was the flora's land heights making the river network at 600 places over each world, a frame at a time: `../stage5/README.md`, "A settled frame's cost with rivers". `node tools/planet-shots.mjs --profile` prints the JavaScript a settled frame by function (`--noshadow`, `--url '&gullies=0'` for comparing).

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
| its slices | - | 296 (now 838) | - | 296 (now 838) |
| its longest slice (ms, a loaded machine) | - | 17.5 (now 2.9, "Fixed") | - | 15.7 (now 1.8) |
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
- The biomes drive the map's colors (and through them the materials' choice), the dry regions, the snow line and the rivers. They drive the plants' kinds and densities since 2026-12-27 (`docs/flora/generated.md`); not yet the rocks, the clouds' cover (`weather.js` reads the map's own clouds) or the processor's raster.
- A dry rocky world's climate is not worked out (it has no seas: no rain to carry); its planet generator is the crust's age alone.
- In the shots, earth5's orbit view sits over its polar ice continent (the camera's picker took the most land in view), so before and after are both mostly ice; the ground views' before and after share a camera planned on version 4's ground, so where the ground moved (a coast, the crust's age) the two look at different relief.
- The card has not run version 4 (only SwiftShader here). Its cost there is version 3's: the height function is the same, the plates' cube map is the same size, and the snow line adds one texture read a pixel.
