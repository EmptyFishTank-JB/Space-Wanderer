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
- **On the card.** The processor makes each new patch's list (at most 128, in order; the most seen 66, Titan; up to 111 in the shots' views since) ahead of its height pass, no more than 6 ms of them a frame (Settling), and sends it in a table (unit 13, one row a patch of the pass, beside stage 4's); the height pass evaluates the same profiles (`gpu-terrain-river-glsl.js`). The shadow maps' windows get their bigger records. The water and dry-bed marks are packed with stage 4's bright mark (`terrain3.js riverFlags` gives them to other code).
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

## Settling

On the owner's RTX 3060 Ti the first build of this stage took about 183 s for Earth's valley and delta views to settle (seconds with `?rivers=0`), cost 2 to 10 ms a settled frame, and crashed the page on Titan. The cause was not the card but
the processor asking the network for the finest streams at lone points of fresh ground, thousands of times over:

- **A lone point is dear.** A felt height (`relief()`, the finest grid's) at a point nobody has asked about makes every level's cell lists round it, and each node in them asks the ground round it and
  the coarser levels' lists round that: about 2,300 nodes and 2,400 ground samples, 70 to 100 ms in Node, for one point of Earth's land.
- **Many lone points were asked.** The patch selection's middle of every patch to the horizon (at the finest spacing, its corners at the patch's own: hundreds of points a view); the weather's ground
  map (`wx-ground.js`: 8,192 points over the world, every one of them land on Titan) and its near tile; the processor's ground rings (in the frames the card's ground is not ready yet); the flora's
  survey of the land's heights (600 points); the settlements' lights and flats.
- **And then made again.** Past 160,000 kept nodes the network clears them all (`trim`): a view needed more than that, so its nodes were cleared and made again over and over (5 million nodes for
  Earth's valley before it settled on SwiftShader, 10 million for Titan's).

What changed (the river paths and every record are the same; the lists are the same, in the same order: `tests/terrain-rivers-cost.test.mjs` checks them against a network that makes every node):

- **The patch selection** asks a patch's middle at the patch's own scale on a world with rivers, as it already asked its corners (`gpu-terrain.js patchMeta`, `slope.own`; `render-post.js`). Of the 15
  views' 230 to 480 patches, 13 select the same patches; Earth's valley draws one patch fewer (one at the edge now culled), Mars's Melas two more. A world without rivers (and `?rivers=0`) selects exactly as before.
- **A cell's list passes by the nodes that cannot reach it** (`rivers.js cellRecs`, `mayReach`), without making them: from where the node lies (a hash) and how far its target can be (a junction within
  2.2 cells or its farthest neighbor, never past the block of nine cells round it), the bounds of `recordsOf`, `pathOf` and `shapeOf` say how far any of its pieces can reach. A node's search for a
  junction leaves out, likewise, the nodes none of whose pieces can pass within 2.2 of its cells (`coarserNear`, `mayPass`). A lone point: 2,300 nodes before, about 500 after (Earth's land), 70 to 100
  ms before, about 25 ms after (Node). Making a node first checks the nearest-point search by the piece's middle (`nearestOn`).
- **New patches' river lists** are made ahead of their height pass, no more than `RIV_LIST_MS` (6 ms) of them a frame (always the first); the rest wait for the next frame, a coarser patch standing in
  (`gpu-terrain-draw.js rivAhead`; the frame's time is in `stats.terrain.rivMs`). A shadow window's list is kept for its slices, not made again each slice.
- **The weather's ground** (`wx-ground.js`) on a world with rivers is read at its own scale (the map at 10 km, the near tile at 1 km), carrying the valleys those spacings show: Earth's map 134 s
  before, 0.45 s after (0.48 s without rivers); Titan's 324 s before (9.6 million nodes, 757 MB of memory at its peak in Node), 0.6 s after. The clouds' ground on a world with rivers changes by
  what the finest streams and the finest relief added at those points; a world without rivers reads it as before.
- **The flora's survey of the land** (`flora-place.js warmLand`) reads one height a slice past its budget, not eight: the worst slice 486 ms before, 110 ms after, the same heights.

Measured (cloud container, SwiftShader; JavaScript in Node unless named):

| | before | after | `?rivers=0` |
|---|---|---|---|
| Earth valley, first frame's selection (Node) | 6.4 s, 190,000 nodes | 0.23 s, 4,400 nodes (the whole view) | 0.24 s |
| Earth delta, first frame's selection (Node) | 14 s, 437,000 nodes | 0.12 s | |
| Titan methane river, first frame's selection (Node) | 8.2 s, 280,000 nodes | 0.2 s | |
| Earth valley, the processor's ground rings (Node) | 20.6 s, 551,000 nodes | 7.6 s, 164,000 nodes | 0.2 s |
| Earth valley, settled from placing the camera (SwiftShader page) | 192 s, 5 million nodes | 109 s, 0.27 million | 83 s |
| Earth delta, settled (SwiftShader page) | | 95 s | 61 s |
| Titan methane river, settled (SwiftShader page) | 396 s with the materials, 10.4 million nodes | 69 s without them | 53 s without them |

| `terrain-river-shots.mjs`, placing the camera to the picture taken: Earth's four views | 246 to 323 s | 89 to 104 s | 74 to 100 s |
| the same, Titan's methane river | 429 s | 87 s | 70 s |

(The shots' runs before were made beside a full test run, so they are a little slow; the probe's 192 s for the valley was made alone.) The pictures after are the same as before: Earth's big
river, low river and delta to the pixel, the valley within 2 levels of 255 over its lower half (its one patch fewer, or the sun's move over the longer wait before), Titan's in 952 pixels (0.4%).

The SwiftShader page's settling is mostly its shader compiles (about 60 s whichever way); the rest after is the processor's rings in the frames before the card's ground is ready (about 10 s here),
the settlements' lights and flats (about 5 s) and the flora's survey (3.6 s over 178 frames). To measure on a real card: `node tools/terrain-river-shots.mjs --realgpu --out <dir>` (each view's `settleS`
and `medianMs` in `<dir>/check-realgpu.json`, the cameras taken from this folder's `views.json`).

**Titan's crash** did not happen here on SwiftShader (with and without the materials, with the card's watchdogs on and off, on the processor's renderer). Before the change Titan's view was the
dearest of all: its weather map alone ran 5.4 minutes in one frame in Node and peaked at 757 MB, its view made 10.4 million nodes before it settled; on a real card that is the likeliest way to the
renderer running out of memory or being killed hung. After it, Titan's view settles in the same budgets as Earth's (`tests/terrain-rivers-cost.test.mjs`).

## Valley walls (terrain version 4)

*2026-12-27. The planet generator's worlds only (`?terrain=unified&terrainv=4`, rivers.js `shape: 2`, set by terrain3.js riversOf where `planetOn(body)`); version 3's worlds, Earth, Mars, Titan and Tamsin among them, are the same to the bit (`tests/terrain-valley-walls.test.mjs` holds their heights by their biggest rivers as they were at main bed159ed).*

**What was wrong.** Earth5's forest view (`docs/terrain/planet`) showed its big river's valley wall as a row of regular terraces. Two things together, measured across the wall (`heightSmooth3`, 25 m steps, 6 km along the river):

- *The wall was a plane.* A version 3 valley caps the ground with its profile (`min` of the ground and the bed plus a straight wall, softened by `sk`, at most 30 m): the wall was 0.400 m/m to the third decimal over 1.25 km, with none of the ground's relief left on it, its rim turning from 0.40 to 0.04 m/m within one or two 25 m steps (the slope jumping by 0.39 between neighbors) and its foot as sharp. Its side valleys hung on it as flat benches.
- *The card's gullies striped it.* `gpu-terrain-light.js slopeShade` draws gullies on every slope over about 10 degrees where there is air, at 1,024, 256 and 64 m, downhill. On real slopes the downhill way turns and they read as gullies; on a plane of one slope and one heading the 1,024 m scale is a row of identical lit lobes and dark grooves, about a kilometer apart on a wall a kilometer high: the terraces. With `&gullies=0` they were gone; the heights on the card matched the processor's (0.18 m worst, `tools/terrain-gpu-check.mjs --near`), so it was not the card's twin, and there was no quantized depth (the river has no strata: `ter` 0; a canyon's strata steps are only where the ground is dry) nor a blend between levels (the river is level 0, its band weight 1 at every spacing).

**Shape 2** (`capOf`, `applyRivers`, the GLSL twin line for line):

- The wall rises from the floor on a round foot (a hyperbola of radius `sk`: 6% of its span in a young, steep valley, 20% in a broad old one) toward its slope, which is 0.65 of version 3's.
- The cut is eased out from full on the floor to none where the wall meets the ground, by how far up the wall it is (`u`, a smoothstep): the wall is steepest in its lower half (about 1.7 times its slope, so the steepest is a little under version 3's) and rounds over into the ground at the rim with no break; the ground's own relief stays on the upper wall.
- The upper walls wander in and out along the river at two scales (spurs and the hollows between, 10 to 20% of the span, more in a young valley), tapering to nothing at the piece's ends so pieces meet.
- Each valley is measured from the ground the bigger streams left; the pieces of one size do not cut under one another (the lowest kept), and where one meets what is there (a bigger valley's wall, a hanging side valley's floor, a piece of its own at a bend) the two are joined by a smooth minimum inside its own walls only.
- A stream's bed is held as version 3's is (measured from the ground before any river): held to the ground the bigger valleys left instead, a side stream running along a big valley's wall cut a broad bench at its bed's height.
- The budget that keeps a piece's reach within its cell counts the foot and spurs (`1.5` in place of `1.28`; `reachOf`'s bound with it), so the pruned cell lists stay exact.
- Canyons (strata steps, `ter > 0`) keep version 3's shape.

Across the same wall now: the slope changes by at most 0.21 between neighboring 25 m steps (where a hanging side valley's floor meets the wall), 0.51 m/m at the steepest, 0.42 halfway up on average. On the card a shape 2 wall carries a mark (16 more in the slope texture's river value; there the bright mark is kept to a 32nd) and the gullies leave out their 1,024 m scale on it (only the 256 and 64 m ones, its own spurs besides). Card against processor on earth5 version 4: 0.20 m worst over 208,000 vertices, the patches on the valley wall 0.004 m (`node tools/terrain-gpu-check.mjs --v3only --only '0.-6.-2.3 p2 v4' --near '-0.373034,-0.927341,0.029735'`).

Pictures (SwiftShader, no materials), before and after: `../planet/earth5/forest-after.png` against `valley-walls/forest-before.png` (main bed159ed) and `valley-walls/forest-nogullies.png` (bed159ed with `&gullies=0`); the processor's ground there, shaded, 16 by 8 km at 25 m along the river: `valley-walls/relief-before.png` and `relief-after.png`. On a real card:

```
node tools/planet-shots.mjs --world earth5,earth3,earth6 --views forest --ways after --realgpu --profile
```

## A settled frame's cost with rivers

*2026-12-27.* On the owner's card a settled river view cost much more with rivers than without (Earth's low river 8 against 16 ms, its valley 8 against 17, Tamsin's valley 7 against 23; the planet generator's forests 4 to 5 against 12 to 27). A profile of the page's main thread over settled frames (`tools/frame-profile-lib.mjs`, the shot tools' `--profile`: the JavaScript a frame by function, and the call chains into rivers.js) found the processor, not the card: the flora's land heights (`flora-place.js warmLand`, the median and 85th percentile of the world's land, 600 places spread over the whole world, read a slice a frame before any plant is picked) read the felt ground with its rivers, and each read of fresh ground made the river network round it (about 10 ms each here, at least one a call and several calls a frame): 58 ms of JavaScript a frame in earth5's forest view on this machine, for about 600 frames, the network's memory cleared and made again on the way. They now read the ground the rivers are cut in (`world3d.js reliefNoRivers`, `terrain3.js heightNoRivers3`): the rivers' share of a settled frame there is about 1 ms. The tree line moves with it (the land's median a few tens of meters higher: Earth 1,959 to 2,001 m, its 85th percentile 3,668 to 3,781 m; Tamsin 2,111 to 2,133; earth5 2,863 to 2,978), about 0.2 C at a given height on Earth.

## Left rough

- In the shots the alluvial fan on Tamsin barely reads (a gentle cone under haze), Earth's low river view shows its river only near the horizon, and many of the cameras sit in a low sun's dim light.
- The card has not run any of it: the look of the wet channels with materials, the frame budget (the height pass now loops its patch's rivers, up to 70, after its impacts).
- The processor's cost (see Settling): a lone point of fresh ground still costs about 25 ms in Node, so what asks the finest heights at many far points is still dear: the processor's ground rings (7.6 s for Earth's valley, built in the frames the card's ground is not ready), the settlements' lights (about 3 s once a world); a frame's new patches' lists are held to 6 ms, but one patch's can be 20 to 70 ms while a new region's coarser cells are made; a world's level 0 (0.4 to 0.7 s) is made on first ask, not sliced into the arrival's preparation.
- Rain is not modeled (the planet generator's climate is a later task): a world's flow is its area, less on arid land. Earth's rivers are not its real ones (its ground is not real elevation); they end at its real coasts.
- Lakes in closed basins are not drawn as water; a dry world's rivers end in its basins, a wet world's pass through to the spill. Deltas do not build land out into the sea (the sea's mask is untouched).
- Water is the carved channel drawn wet, on the card only: a river narrower than about a quarter of a vertex spacing shows no water; the near ground and the processor's raster show the channel without the wet look; the map from orbit does not show the rivers.
- Meanders are a sine inside the floodplain (no oxbows, no cutoffs); a course wanders by a smooth noise of 7% of its piece's length; tributaries of the finer levels can still read as straight from high up.
- Rocks and plants are not cleared from the channels (`scatter.js`).
- A young crater keeps the rivers off its bowl only where they would cut less than about its depth; older craters and the volcanoes are cut through where the network crosses them.
- Valles Marineris's floors are a depth under the ground there, not its real elevations; its interior layered deposits, chaos terrain and landslides are not built. Venus's canali and the Moon's rilles are not built; nor are the plan's fjords, glacial U troughs, coastal cliffs and karst.
