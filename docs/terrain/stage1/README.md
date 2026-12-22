# Terrain landforms, stage 1: version 3 and mountains

Built from `../landforms-plan.md` section 6, stage 1. Version 3 runs only with `?terrain=unified&terrainv=3`. The rules are in `../contract.md` section 3a. Versions 1 and 2 are bit for bit as they were.

## Pictures

`sheet-earth.png`, `sheet-mars.png`, `sheet-tamsin.png`: left version 2, right version 3, the same cameras (`views.json`). Shot on SwiftShader **without the terrain materials** (`--nomat`), clouds off.
To shoot them on a real card, with materials:

```
node tools/mountain-shots.mjs --stage1 --realgpu --from docs/terrain/stage1/views.json
node tools/terrain-v3-check.mjs --realgpu
```

## Measured (cloud container, SwiftShader as the card)

**Shape** (landforms only, Earth range cores, steepest slope over 30 m, held by `tests/terrain-v3.test.mjs`): median 20.7°, 90th percentile 36.7°, 99th 48.7°, 2.0 km of relief in a 10 km box.
The formulas review's harness measured the slope along one random direction; that reads lower than a slope map's steepest slope, and its median and 90th percentile targets cannot both hold that way.

**All land, with the broad shape** (slope over 10 m, median / 90th percentile; median relief in a 10 x 10 km box):

| world | drama | slope | relief |
|---|---|---|---|
| Earth | 1.00 | 2.0° / 18° | 215 m |
| Mars | 1.39 | 3.2° / 25° | 230 m |
| Moon | 1.56 | 3.3° / 32° | 240 m |
| Tamsin | 2.00 | 6.6° / 38° | 930 m |

**The stage's test:** a range rising 3 km or more within a 10 km circle with a 90th percentile slope of 30° or more: Tamsin 3.6 km and 53°, Mars 3.4 km and 47°.

**Card against processor** (`gpu-check.json`, the real height pass): 0.24 m worst at any level; on the finest vertices of ground at 30° or steeper, 2.2 cm worst.

**Frames** (`check.json`; SwiftShader, so only the ratios mean anything): standing at the four views, version 1 (the default path) 33 to 85 ms, version 2 200 to 550 ms, version 3 700 to 1,100 ms.
Version 3's own JavaScript hardly shows in a profile; the time is drawing (about 1.4 times version 2's patches, and mountains covering more of the screen). The owner's card has not measured it.

**Cold arrival** (every patch new): with 32 height passes a frame, the Tamsin valley view arrived in 15 frames, the worst 1.15 s; with no cap, one frame of 1.47 s.

**Pops:** a 39-step descent on Tamsin, film effects off: no step stands more than 1.02 times over its neighbors (version 2: 1.10).

**Golden run** (version 1, card): gravity cruise to deploy pass; the `mark` step fails ("the waypoint entry opens") exactly as it does on the base commit `32b8015`, so the steps after it did not run.

## Left rough

- Mid-range flanks look soft and pillowy in places: there are no gullies yet (stage 3's erosion, and card-only gully shading).
- Nothing reads the slope channel yet. There are no terrain shadows (stage 2), and the map seen from orbit does not show the new ground.
- On a cold arrival a coarser patch stands in for a few frames, then the finer one replaces it at once.
- Far trees and rocks stand on the finest ground while the patch drawn under them is coarser, so on steep ground some seem to float or sink (the Tamsin valley view).
- Under a busy machine SwiftShader twice stopped drawing the unified terrain for minutes partway through a version 3 shot run. It did not happen on a quiet machine, and no card error was logged. Not explained.
