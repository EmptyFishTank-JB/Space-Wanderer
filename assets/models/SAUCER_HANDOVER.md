# The saucer (hover-saucer): side thrusters, opening canopy, cockpit, pilots

In `assets/models/hover-saucer/`, in the craft's own frame (meters, +X fore, +Y starboard, +Z up). Same formats as the racer's and the orb's (`COCKPIT_HANDOVER.md`, `ORB_HANDOVER.md`).
`node tools/model-import.mjs hover-saucer` (main at c27b1eb) takes every file as it is.

| File | Triangles | |
|---|---|---|
| `geometry.json`, `geometry-lod1.json` | 15,507 / 2,995 | replaces the old ones; new parts `side_thruster_fl/fr/rl/rr`; `seat` is now the pilot's eye |
| `cockpit.json`, `-lod1`, `-lod2` | 22,734 / 3,200 / 400 | card / processor / from outside |
| `pilot-m`, `pilot-f`, `-lod1`, `-lod2` | 10,350 and 10,399 / 1,424 / 272 | |
| `boarding.json` | | the canopy and the eject handle |

## To make it show
Add it to `KITS` in `src/vehicles/cockpit.js`, as the orb is (three imports and a line). Tried on main: the cockpit, pilots, screens, wheel, pedals, canopy and side jets all work with nothing else changed.
Some tests use the saucer as the craft *without* a cockpit and need another example or new numbers: `cockpit-view`, `opponent-cockpits`, `orb-cockpit` (its first test).

## Works today
- `moves`: `wheel` (steer, 36 degrees each way), `hand_brake` and `pedal_r` (drift), `pedal_l` (brake), `skid_lever`.
- **Canopy** (`boarding.json`): `canopy_lift` slides it up, `canopy_tip` (its child) tips it ahead. Hull parts `canopy_glass` and `canopy_frame`, and with them the rear screen, its mount, the rams and the dice.
- `sideJets`, the player's color (`orange` and `dice` are paint, `accent_light` is light).
- The cow (part `cow`, 1,976 triangles) is only in the full level.

## New: needs code, safe to leave out (the importer ignores these fields)
**`spins`** (`cockpit.json`): the drive ring behind the seat turns all the time about `point` and `axis`, at `degreesPerSecond` `idle`, up to `full` with the throttle, `boost` while boosting. It has nine vanes: past 1,200 a second (at 60 frames) it would seem to turn backward.

**`swings`**: each of the dice hangs from its `point`. Hang it along the pull the cabin feels (`up`, as for the orb's mug), by a spring [stiffness, damping], at most `max` degrees from straight down. They go up with the canopy.

**`holds`** (`pilot-*.json`): the right hand on the hand brake. While drifting, the `bones` listed leave the wheel and take these turns *instead of* their `steer_l`/`steer_r` ones:
`up` is the hand on the lever as it stands, `pulled` with it pulled. Over about 0.15 s go from the steering pose to `up` (blend as quaternions, not by scaling), then to `pulled` together with the lever's own angle; back the same way.
Until then the lever moves by itself while both hands stay on the wheel.

## Pilots
`poses` has the ten the game knows; `morePoses` has `skids` (right hand to the lever), `eject` (left hand to the striped handle) and `eject_pull`. In `eject` the pilot leans, so every bone moves.
`boost`: the thumb points at the wheel's red button but ends about 4 cm short of it.

## Checked
Against Blender with this repo's `turnAbout`: controls, canopy and poses at full travel within 0.15 mm. Known misses: between rest and full lock the hands are up to 12 mm off the rim (the poses blend in a straight line);
the female pilot's hand ends 2.4 cm short of the eject handle and 4 mm off the hand brake. Moving groups: cockpit 7 (more with `spins` and `swings`), pilot 19, of 24.
