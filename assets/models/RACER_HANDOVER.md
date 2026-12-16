# The tile (hover-racer): side thrusters, opening canopy, reworked cockpit, tilting level, the racer's color

In `assets/models/hover-racer/`, replacing the files there; same formats as the saucer's and the orb's. `node tools/model-import.mjs hover-racer` (main at e2a06b2) takes every file as it is.

| File | Triangles | |
|---|---|---|
| `geometry.json`, `geometry-lod1.json` | 16,580 / 2,974 | new parts `side_thruster_fl/fr/rl/rr`, `sideJets`; seat, nozzles and boxes unchanged |
| `cockpit.json`, `-lod1`, `-lod2` | 27,769 / 3,192 / 400 | card / processor / from outside |
| `pilot-m`, `pilot-f`, `-lod1`, `-lod2` | 10,348 and 10,391 / 1,424 / 272 | as before |
| `boarding.json` | | new: the canopy |

## The racer's color
`orange` (hull and cockpit) and `stitch` are `player: "paint"`; `accent_light` (light strips, needles, the level's lines) is `player: "light"`. main tints them already, for the rivals.
The player's own craft has tint 0 (as modeled: orange and cyan) until they can pick a color. On the light level's board textures these parts are gray, since a texture isn't tinted.

## New: the level on the dash (needs one line of code)
`swings` has `sight_level` (parts `sight_level`, `sight_glass`): a glass on a ball joint that stays with the horizon as the craft tilts, up to 22 degrees. It has `"follows": "gravity"`: the target is gravity's up
alone, without the acceleration. In `stepMotion` (`src/vehicles/motion.js`):
`target = limitCone(sw.follows === 'gravity' && cab ? unit(cab.up) : pull, sw.max)`
Without it the level follows the felt pull like the dice: on Mars it leans to its stop in every corner and on every start. With it, tried in a race: banked 17.6 degrees, the level 17.9.

## Also
- Canopy: `canopy_lift` (up and forward), then `canopy_tip` (its child, back). With it go `canopy_inside`, `canopy_pad`, `canopy_rams` and `screen_4`.
- `sight_glass` is a pane, so it is left out when seated; its rim and lines stay.
- The boost guard is now 53 degrees shut (was 62).
- Only in the full level: the rag.

## Tests that need new numbers or a new expectation
- Triangle counts (20,153 / 2,999 are now 27,769 / 3,192): `cockpit-import`, `cockpit-rig`, `saucer-cockpit`, `orb-cockpit`.
- `cockpit-import`: `hideWhenSeated` has `sight_glass`; 9 moving groups, not 7. `cockpit-rig`: the boost guard's 62; the order of a screen's corners. `vehicles-race`: 16 groups, not 14 (the canopy).
- `opponent-cockpits`: a rival parked with its canopy open keeps its shell, as the orb does. `orb-cockpit`: the racer now has a boarding and marked colors; this file ran out of memory here, I think while printing that difference.
