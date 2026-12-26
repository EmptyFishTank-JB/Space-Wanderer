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
- **On the card.** The processor makes each new patch's list (at most 128, in order; the most seen 66, Titan) and sends it in a table (unit 13, one row a patch of the pass, beside stage 4's); the height pass evaluates the same profiles (`gpu-terrain-river-glsl.js`). The shadow maps' windows get their bigger records. The water and dry-bed marks are packed with stage 4's bright mark (`terrain3.js riverFlags` gives them to other code).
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

Cloud container, SwiftShader as the card; frame times are SwiftShader's, not a real card's. The machine was shared with other sessions' test runs, so the processor timings are rough.

- **Card against processor** (`gpu-check.json`: the game's own height pass with its per-patch lists, patches placed on the biggest rivers, the streams by them, deltas, fans and canyons, at the finest, a middle and a coarse level): 0.355 m worst at any level (Earth, as before this stage: its heights are the biggest), Tamsin 0.26 m, the generated rift world 0.08 m (0.14 m on the parent grid), Titan 0.05 m, Mars 0.05 m; none over 0.6 m. Finest vertices against what is felt on ground at 30 degrees or steeper: 17 cm worst (Earth), 1 to 6 cm on the others. A patch's list: at most 66 records (Titan; Mars 63), never past the 128 the card takes.
- **The JS twin** agrees with `heightSmooth3` to under 1e-9 km at 1.5 m, 30 m, 500 m and 4 km spacings on rivers, fans and canyons (`tests/terrain-rivers.test.mjs`).
- **The network** (`tests/terrain-rivers.test.mjs`): on Earth no level 0 bed runs uphill and every land cell reaches the sea; the biggest basin is between 1 and 30 million km² (11 million: the Amazon's is 7); finer streams' beds never lie under what they run into (over a fifth join a coarser river directly; under a tenth are held over a hollow); Coprates and Melas Chasmata over 4 km under their rims, Kasei Valles shallower; a generated rift kilometers under the ground beside it; deltas on Earth, alluvial fans on Tamsin.
- **Slopes:** Earth's land at drama 1 keeps a median slope of 2.6 degrees (1.7 without rivers) and a 90th percentile of 24 (19 without; the test's limit is 25): the valleys' walls are capped at about 24 degrees past the ground's own slope on a wet world, and no valley cuts deeper than 0.3 of the relief round its node. Mars's walks stay under 8 m in a 1 m step.
- **A sample of the ground** in Node: a felt-height query warm 33 microseconds with the rivers, 20 without (Earth); 160 to 260 cold, while the cells' nodes are first made. A patch's list: 0.1 to 0.3 ms warm, up to 2.7 ms cold. Making a world's level 0: 0.4 s on Earth (24,576 ground samples), 0.7 s on Tamsin, on first ask. The network's memory: about 250 MB at its cap (300,000 nodes and ground samples, then cleared and made again as asked).
- **Frames** (SwiftShader, 640 x 360; `check.json`, 15 views): 0.37 to 0.85 s a frame before, 0.37 to 0.90 s after (means 0.54 and 0.58 s); SwiftShader's, on a machine shared with other test runs. No real card has run it.

## Left rough

- In the shots the alluvial fan on Tamsin barely reads (a gentle cone under haze), Earth's low river view shows its river only near the horizon, and many of the cameras sit in a low sun's dim light.
- The card has not run any of it: the look of the wet channels with materials, the frame budget (the height pass now loops its patch's rivers, up to 70, after its impacts).
- The processor's cost: a new patch's list takes 0.1 to 0.3 ms warm and up to 2.7 ms while its cells' nodes are first made, so a frame making 32 patches over fresh ground can spend tens of milliseconds there; a world's level 0 (0.4 to 0.7 s) is made on first ask, not sliced into the arrival's preparation.
- Rain is not modeled (the planet generator's climate is a later task): a world's flow is its area, less on arid land. Earth's rivers are not its real ones (its ground is not real elevation); they end at its real coasts.
- Lakes in closed basins are not drawn as water; a dry world's rivers end in its basins, a wet world's pass through to the spill. Deltas do not build land out into the sea (the sea's mask is untouched).
- Water is the carved channel drawn wet, on the card only: a river narrower than about a quarter of a vertex spacing shows no water; the near ground and the processor's raster show the channel without the wet look; the map from orbit does not show the rivers.
- Meanders are a sine inside the floodplain (no oxbows, no cutoffs); a course wanders by a smooth noise of 7% of its piece's length; tributaries of the finer levels can still read as straight from high up.
- Rocks and plants are not cleared from the channels (`scatter.js`).
- A young crater keeps the rivers off its bowl only where they would cut less than about its depth; older craters and the volcanoes are cut through where the network crosses them.
- Valles Marineris's floors are a depth under the ground there, not its real elevations; its interior layered deposits, chaos terrain and landslides are not built. Venus's canali and the Moon's rilles are not built; nor are the plan's fjords, glacial U troughs, coastal cliffs and karst.
