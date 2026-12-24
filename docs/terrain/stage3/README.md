# Terrain landforms, stage 3: dry land and wind

Built from `../landforms-plan.md` section 6, stage 3. Terrain version 3 only (`?terrain=unified&terrainv=3`). Versions 1 and 2 are unchanged. It changes version 3's heights (version 3 is not frozen). `?drylands=0` draws stage 2's ground.

## What it builds

A world has a short list of **dry regions** (at most 96: a circle, a kind, a wind, sizes, a seed), read by both twins (`src/flight/drylands.js`, `gpu-terrain-dry-glsl.js`).

| kind | what | sizes |
|---|---|---|
| barchan | single crescents, horns downwind | 220 to 600 m cells, 10 to 35 m tall |
| transverse | wavy crests square to the wind, gentle windward side (10 to 15°), slip face 35.5° | 350 to 900 m apart, to 80 m tall |
| linear (seif) | long crests along the wind | 450 to 2800 m apart, 15 to 130 m tall, kilometers long |
| star | three or four sharp arms from a massif | 1 to 1.5 km apart, 90 to 220 m tall |
| mesas and buttes | flat caprock, a 72° face with ledges, a talus apron at 33° | 90 to 420 m |
| escarpments | a plateau's cliff and talus, alluvial fans below | 120 to 600 m |
| yardangs | streamlined ridges along the wind, blunt head into it | 14 to 70 m |
| badlands | gully networks at three scales | 30 to 80 m |
| playas | dead level | 4 to 55 km across |
| desert pavement | color only | |

- **The Beetle** (limit 34°) climbs a windward face and a talus apron, and cannot climb a slip face or a caprock's face (`tests/terrain-dry.test.mjs` drives it).
- **Sand fills and lies flat:** in a region the ranges, scarps and rolling detail give way to it.
- **Wind:** the weather's bands (`weather.js windOf`) with a little scatter; where the air is still, the region's seed. Sol's authored places have their real directions.
- **Where:** Earth, Mars and Titan have authored places (ergs, yardang fields, mesa lands, playas, badlands) at their true latitudes and longitudes. A living generated world picks them by climate (dry belts, rain shadows, continent middles), a dry rocky world everywhere, a methane world linear dunes and yardangs. Airless worlds, Venus-like worlds and ice worlds have none unless their record asks.
- **Knobs** for a world's record (`body.b.landforms`): see `../contract.md` section 3a. `terrain3.js dryFlags()` gives the marks to other code.
- **Card only:** sand color and ripples square to the wind, pavement stones, the playa's cracked crust, strata on faces, and loose rocks in the dry country's color.
- Plants stay off dry country (and off Earth's mapped deserts), and rocks off sand and playas.

## Also in this change (from the first run on the owner's card)

- **Snow** (`gpu-terrain-light.js`): stage 2's line was near 4.5 km with about 475 m of fine noise on it, so high valleys broke into patches. The line now follows latitude and the world's mean temperature (about 5.2 km in the tropics, 3 km at 45°), is lower on pole-facing slopes, leaves steep rock bare and wanders over kilometers only. The map's own white below the line is taken back to bare ground.
- **The pop sweep** (`tools/terrain-v3-check.mjs --pops`) compares pictures in the game's own window, waits for every patch and shadow map, marks frames that did not move on, and keeps the pictures of any large step.

## Pictures

`sheet-earth.png`, `sheet-mars.png`, `sheet-desert.png` (a generated dry world, mw1:9.0.4.4 p2), `sheet-tamsin.png`: left `?drylands=0`, right this stage, the same cameras (`views.json`), 640 x 360 at render scale 1, HIGH effects, clouds off, SwiftShader **without the terrain materials**. On a real card, with materials:

```
node tools/terrain-desert-shots.mjs --realgpu
node tools/terrain-desert-shots.mjs --pops --realgpu --world earth --views transverse
node tools/terrain-gpu-check.mjs
```

## Measured (cloud container, SwiftShader as the card)

- **Card against processor** (`gpu-check.json`, the game's own height pass, every kind of region): 0.24 m worst at any level; on the finest vertices of ground at 30° or steeper, 2.3 cm worst (felt against drawn: 4.1 cm worst anywhere, on Titan's dunes). The card's marks agree with the processor's at every vertex.
- **Driving** (`tests/terrain-dry.test.mjs`): the Beetle goes up a windward face and over its crest, and stops on the slip face.
- **Pops:** a 16-step descent over a transverse erg: no step stands more than 1.36 times over its neighbors (stage 2's ground: 1.39).
- **A sample of the ground** costs about 0 to 20 µs more in Node where regions are (a busy shared machine; 25 to 80 µs a cold sample in all).
- **A world's regions** are placed once: 10 to 100 ms where its drainage and faces are already made, up to 0.6 s on a first ask that has to make them.
- **Frames** (SwiftShader, 640 x 360, a shared machine at load 12 to 25, so only rough ratios mean anything; `check.json`): most views 1.0 to 2.0 s before and after. Where the camera looks at many cliffs or gullies (mesas, yardangs, badlands) 2.9 to 4.1 s against 1.8 to 2.3 s. No real card has run it.
- **Snow** (`snow-tamsin.png`, `tools/terrain-light-shots.mjs`: left stage 1, right this change): the 5 to 8.5 km range is bare rock with snow on its gentler ground. Not seen with materials.

## Left rough

- The card has not run any of it: the look with materials, the frame budget, the snow with materials.
- Sand drifted round single rocks and formations is not built (the plan's stage 6 places the formations).
- A region damps the ranges under it. A generated world's regions are placed clear of ranges; Sol's authored places flatten whatever the noise put there (Earth's heights are not real elevation).
- Star dunes and mesas are tidier than real ones. Alluvial fans are too gentle to read from afar.
- Ripples lie to the wind of the dune region nearest the eye, one direction for the whole picture.
- From orbit the map does not show sand seas or playas.
- Stage 1's ground at Monument Valley shows a straight-edged step (with `?drylands=0` too). Not looked into.
- Placing a world's regions is not sliced into the arrival's preparation (`world-prep.js`), so a first ask can take up to 0.6 s.
- The pop on Tamsin seen on the owner's card (15 times its neighbors) is not reproduced: on SwiftShader nothing stands over 1.5. The old sweep compared pictures in a second window laid over the game's, which on a real card can leave the game undrawn (stale pictures: that run's median difference was 0). Rerun `node tools/terrain-v3-check.mjs --pops --world tamsin --ways v3 --realgpu`: it now prints what stood at any large step and keeps both pictures.
