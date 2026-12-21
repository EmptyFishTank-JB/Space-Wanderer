# Rocks on slopes: felt = drawn (terrain contract fix 0)

From `claude_review/Space-Wanderer_Grok_Bot_Terrain_Contract_Spec_2026-12-21.md` 1.3 and the answers (item 0).

## The bug

`render.js detail()` draws a rock's facets as offsets from `G = nn * (R + relief(nn))` in an east/north/up frame at the rock's center: a flat tangent plane through the center's ground.
The touch (`boulderTop`/`rockTop`, so the landing gear and the Beetle's wheels) took `rockHeight` as a height over the ground at the *query* point, with offsets from small-angle latitude/longitude deltas.
On a slope those are different surfaces: the gap grows as slope x distance from the center.

## The fix

One shared description in `world3d.js` / `rocks.js`:

- `tangentFrame(axis, nn)` (`rocks.js`): east = axis x nn, north = nn x east. At the exact pole (cross product ~ 0) a fixed fallback axis (x, else y if nn lies along x) stands in. Used by both sides through `rockFrame(body, nn)`.
- `rockOffsetM`: meters east/north of the center where the line from the world's center through the query meets the rock's tangent plane.
- `rockSurfaceKm`: felt top over the query's ground = `max(0, relief(center) + facetZ/1000 - relief(query))`; `rockFacetZ` is the unclamped facet height (a sunk foot over a downhill ground is felt too).
- `render.js` takes `east`/`north` from `rockFrame` (placement of rocks unchanged: same cells, positions, sizes, shapes).
- **GPU:** nothing to change. `gpu-ground.js packRock` packs the renderer's own `it.east/north/nn` and `rel`, and the shader draws `rel + east x + north y + up z`; it computes no offsets of its own. There is no separate rocks mesh.

`boulderTop`, `rockTop` and `rockdrive.js rockMeters` keep their meaning ("km over `relief(n)`"), so `craft.js` and `rockdrive.js` are untouched.

## Numbers

World p4-class rocky body, relief x4 or x5 so that 20 and 35 degrees are common (`tests/rock-slope.test.mjs`; `tools/rock-slope-shots.mjs` in the game).

| | before | after |
|---|---|---|
| felt vs drawn, 20 deg, 185 samples over 6 boulders | gap up to 2.9 m (v1 reading) | 0.0 cm (< 0.001 cm) |
| felt vs drawn, 35 deg, 156 samples over 6 boulders | gap up to 5.3 m (v1 reading) | 0.001 cm |

In the game, a 4.8 m boulder on 19.3 degrees, down the slope line through its center (m = meters from the center, heights over the ground below):

| m | facet z | drawn over ground | felt before | felt after |
|---|---|---|---|---|
| -6 | 2.06 | -0.03 | 2.06 (floats) | 0.00 |
| -4 | 3.40 | 2.00 | 3.40 | 2.00 |
| -2 | 3.87 | 3.17 | 3.87 | 3.17 |
| 0 | 4.35 | 4.35 | 4.35 | 4.35 |
| 2 | 4.37 | 5.08 | 4.37 (0.7 m inside) | 5.08 |
| 4 | 3.43 | 4.84 | 3.43 (1.4 m inside) | 4.84 |
| 6 | 1.62 | 3.74 | 1.62 (2.1 m inside) | 3.74 |

## Pictures

`rock-slope-before-*.png` and `rock-slope-after-*.png` (side and close): the Beetle driven at that boulder by the game's own `flyStep`.
Before, the wheels stop at a different place than the drawn rock face; after, it rides the surface it sees.
(Made by `node tools/rock-slope-shots.mjs --tag before|after`; the relief is scaled x4 in the page only, to get the slope.)

## Behavior checks

`tools/rover-rock-shots.mjs`: the Beetle still climbs a medium stone (pitch 2.4 deg, hull hit) and is stopped by a boulder (speed 1.5 m/s after a 16 m/s run, hull 15.8). `golden-run --step drive-out`: see the report.

## Tests

`tests/rock-slope.test.mjs` (new): felt = drawn within 1 cm on 20 and 35 degrees (and the v1 gap shown to be over 20 cm there, so the test has teeth); rockTop on a slope; the pole frame; a boulder at the pole. `tests/rocks.test.mjs` is untouched and passes.
