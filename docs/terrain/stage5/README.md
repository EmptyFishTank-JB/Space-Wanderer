# Terrain landforms, stage 5: rivers and canyons

Built from `../landforms-plan.md` section 6, stage 5 (drainage), with Valles Marineris, which stage 4 left for this stage. Terrain version 3 only (`?terrain=unified&terrainv=3`). Versions 1 and 2 are unchanged (they never ask for the rivers). It changes version 3's heights (version 3 is not frozen). `?rivers=0` draws stage 4's ground.

## What it builds

| feature | shape | where |
|---|---|---|
| river networks | streams at five levels of the cube-face lattice (cells of about 150 km, 39 km, 9.8 km, 2.4 km and 610 m on Earth), each running to a coarser river, down its own level, or into a pit; level 0 routed once a world to the sea or a dry world's basins | every world with air (wet with a liquid, dry beds without one); none airless |
| channels | about 1.2 sqrt(A) m wide and 0.27 A^0.3 m deep for A km² drained (Earth's biggest river about 4 km wide; a level 4 stream about a meter) | all rivers |
| valleys | the ground capped by bed + profile: a flat floodplain 12 channel widths wide with gentle sides on low ground, V-walls at about 36 degrees where the bed lies hundreds of meters under the ground | by how deep the bed lies under the ground (its graded profile against the country) |
| meanders | a wave of 24 channel widths, up to a tenth of it either way, inside the floodplain | low, flat ground |
| canyons | steep walls (slope 2.4) in strata steps 40 to 160 m, a narrow floor, walls that wander | where the ground is dry (a dry world, or stage 3's arid land) and the bed lies deep under it |
| deltas | a fan of low ground laid flat toward the sea from the last land node, 3 to 5 distributaries spread over it | where a river of over 20,000 km² meets the sea |
| alluvial fans | a cone built over the ground where a stream leaves steep country for gentle (2.4 to 4.9 km at level 2) | by the ground's own steepness at levels 1 and finer |
| Valles Marineris | Noctis Labyrinthus (four troughs, 3 to 4.5 km deep), Tithonium, Ius, Melas, Candor, Ophir, Coprates (8 km), Eos and Capri Chasmata, at their true places, walls in strata steps | Mars |
| outflow channels | Kasei Valles (out of Echus Chasma to Chryse, 40 to 120 km wide, 1 to 3 km deep), Simud Valles (from Eos's end north into Chryse) | Mars |
| rifts | 1 to 3 troughs out from a generated world's volcanic rise (or one on its own on a dry, active world), 1.5 to 8 km deep (deeper where gravity is low) | generated worlds with air |

- **Cells, not a world-wide loop.** Level 0 is routed once a world (a priority flood from the sea or from every closed basin of a dry world; each cell drains to the one it was reached from; a basin under its rim is filled to it; the flow is summed downstream; the bed is graded downstream first). A finer node is made on first ask: it runs to the nearest coarser river within 2.2 of its cells (lying below it), else to its lowest neighbor, else nowhere; its bed lies a stream's depth under its ground, never under the bed it runs into, never steeper than its flow allows (Flint's law: 0.25 A^-0.5). A cell's list of the records that reach it is made once and kept; a sample visits one merged list (its finest carried level's cell, the coarser cells over it, the world's canyons), so its cost does not grow with the world. Making Earth's level 0: about 0.4 s (24,576 ground samples) on first ask.
- **The order.** Last of the height function, after the impacts and the playas, before the sea's floor clamp and the settlements' flats: fans first, then the pieces, biggest first. At the sample a piece's bed is held within its wall height under the ground there and at least half a meter under it, so a valley is never deeper than its walls and a channel is cut even where its bed runs over a hollow (the graded bed is not monotone in the sample's own ground).
- **On the card.** The processor makes each new patch's list (at most 128, in order; the most seen 69, Titan) and sends it in a table (unit 13, one row a patch of the pass, beside stage 4's); the height pass evaluates the same profiles (`gpu-terrain-river-glsl.js`). The shadow maps' windows get their bigger records. The water and dry-bed marks are packed with stage 4's bright mark (`terrain3.js riverFlags` gives them to other code).
- **Water.** The sea's passes (`gpu-sea*`) draw water at the sea's level only and are not to be touched, so a river's water is its carved channel drawn wet on the card (`gpu-terrain-river-look.js`): dark and a little blue-green, the sky laid over it, flat (the ground's up) and smooth (the sun's glint through the materials' sheen), with a darker wet bank. The near ground and the processor's raster show the carved channel without the wet look.
- **Knobs** for a world's record (`body.b.landforms`): `rivers`, `riverKind`, `canyons`, `fans`, `deltas` (see `../contract.md` 3a).

## Pictures

`sheet-*.png`: left `?rivers=0` (stage 4's ground), right this stage, the same cameras (`views.json`), 640 x 360 at render scale 1, HIGH effects, clouds off, orbit lines off, SwiftShader **without the terrain materials**. On a real card, with materials:

```
node tools/terrain-river-shots.mjs --realgpu
node tools/terrain-river-shots.mjs --pops --realgpu --world earth --views river-low
node tools/terrain-gpu-check.mjs --v3only
```

## Measured

MEASURED

## Left rough

ROUGH
