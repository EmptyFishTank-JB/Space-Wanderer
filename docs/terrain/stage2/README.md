# Terrain landforms, stage 2: scale and light

Built from `../landforms-plan.md` section 6, stage 2. Terrain version 3 only (`?terrain=unified&terrainv=3`), card only, no height changes. Versions 1 and 2 draw as before. `?terrainlight=0` draws stage 1's picture; `?terrainshadow=0`, `?terrainair=0` and `?gullies=0` switch one part off.

## What it draws

- **Long shadows** (`gpu-terrain-shadow.js`). Windows of 384 x 384 points round the eye on the cube faces' own lattice, 16 m to 4 km apart, three kept at a time by the eye's height. Each gets the version 3 heights, then a 96-step march toward the star on the round world. A pixel reads the result. The work is one slice a frame; the march is made again when the star has turned 0.03 degrees. Rocks and plants stand in the shadows too.
- **Layered air** (`gpu-terrain-light.js`): a low haze and a tall blue air by height, so ridge stands behind ridge. It meets the ball's own haze between 12 and 60 km up.
- **Snow and rock by height** on living worlds, a warm low sun, and less flat fill light so relief reads.
- **Gullies** on every slope over about 10 degrees on worlds with air, running down the slope stage 1 exports, branching over three scales (1 km, 256 m, 64 m).
- **Airless worlds:** terraces, talus streaks and slump lobes on steep faces, and no water gullies.
- **From orbit:** above 400 km the new ground's light and color are laid over the world's ball, so the handoff has one source.

## Pictures

`sheet-tamsin.png`, `sheet-earth.png`, `sheet-mars.png`: left stage 1, right stage 2, the same cameras (`views.json`), the star about 10 degrees up, 1x, the HIGH preset's effects, clouds off, SwiftShader **without the terrain materials**. Rows: far, flank, valley, ridge, high (16 km over the range), orbit (1,800 km).

On a real card, with materials:

```
node tools/terrain-light-shots.mjs --realgpu
```

That writes the pictures and `check-realgpu.json` (frames, shadow lengths and slice times, the crawl measure).

## Measured (cloud container, SwiftShader as the card, shared and busy machine; `check.json`)

**Shadow lengths** (the longest unbroken run along the star's way in each map):

| world | 16 m map | 64 m map | 256 m map |
|---|---|---|---|
| Tamsin | 6.1 km | 16.7 km | 29.2 km |
| Earth | 6.1 km | 18.2 km | 24.1 km |
| Mars | 3.2 km | 12.9 km | 27.7 km |

**No crawl:** over 60 steps of an eye flying 2 km, the finest window was made again 3 times; 0.14% (Tamsin) and 0.08% (Mars) of its places changed their shadow by more than a tenth. The coarser windows did not move.

**Cost:** one slice a frame. On SwiftShader a march slice (24 rows) took 27 to 31 ms and a height slice (48 rows) 7 to 30 ms. A pixel adds at most 12 texture reads.
**Card estimate, not measured:** a march slice is 0.9 million steps and about 3.5 million texture reads. Taking a 3060 Ti as 50 to 100 times SwiftShader on pure shader work, that is 0.3 to 0.6 ms a frame while the maps are being refreshed, under the 1 ms budget. A whole level takes 24 frames, so the first three take about 1.2 s and then fade in.

**Frames** (640 x 360, median ms, Tamsin / Mars / Earth, before → after). Only the ratios mean anything, and the machine's load swung them by about a third.

| view | before | after |
|---|---|---|
| far | 1150 / 1017 / 600 | 1033 / 683 / 700 |
| flank | 1633 / 550 / 700 | 1800 / 450 / 567 |
| valley | 1833 / 817 / 867 | 1517 / 783 / 833 |
| ridge | 1133 / 1083 / 733 | 933 / 1017 / 817 |
| high | 517 / 500 / 533 | 517 / 500 / 450 |
| orbit | 150 / 133 / 83 | 333 / 217 / 333 |

Near the ground the difference is inside the noise. From orbit the terrain's patches are now drawn where only the ball was.

## Left rough

- The card has not run any of it: not the budget, not the look with materials.
- From orbit, version 3's ranges read as thin winding ridges, because that is what its belts are (noise lines, on Earth too, not Earth's real ranges). Above about 700 km their color is faded out.
- Between 400 and 1,600 km a faint checker shows where the surface and the overlay are dithered together. Below 400 km the ball's cloud sheet is still hidden, as before.
- A shaded valley at a 10 degree sun is dim.
- Water, craft, buildings and the Beetle take no terrain shadow.
- Airless shading was not photographed: no airless world is among the three.
- Far trees and rocks still float or sink over coarser patches (stage 1's note). Fixing it needs the drawn patch's height at each thing's place, which is not cheap.
- The airless slumping has no regolith softening of crests.
- Stage 1's pictures (`../stage1/`) are veiled by the jump's white flash, which the shot tool left up. The tools now clear it.
