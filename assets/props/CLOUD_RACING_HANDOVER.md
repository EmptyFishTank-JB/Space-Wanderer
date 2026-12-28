# Gas giant race: gates, drogues, start box, markers, and a third course

Models to replace the placeholders in `src/flight/cloudmesh.js`, and a new course, **Crown Fall**, round Sagan Spire. Files: `assets/props/cloud-racing/` (one JSON a piece, `materials.json`, `index.json`) and `assets/models/crown-fall/course.json`. Nothing reads them yet.

## Format
Asset type `"prop"`. The same file format, frame and winding as the trackside kit (`assets/props/TRACKSIDE_HANDOVER.md`): whole millimeters, +X the way the racers go, +Y to their right, +Z up, faces flat and convex. A ring's middle is its origin, so it goes straight onto a gate's `{ p, n }`. Added keys:
- `attach`: where cables go, in the piece's frame (meters).
- `pivots`: the point a moving part turns about.
- `bore` (clear radius) and `ring` (`inner`, `outer`, `halfDepth`) for collisions.

Three levels each. Suggested switch: level 0 to 700 m, level 1 to 2 km, level 2 beyond. At 640 x 360 the far level still reads as a ring with its bands at 4 km; at 6 km it is a ring about 25 pixels across.

## Pieces
| Piece | For | Triangles by level |
|---|---|---|
| `ring_start` | start and finish, R 150, checkered crown | 31,855 / 8,808 / 3,244 |
| `ring_platform` | 'arms' gates, R 125, marshals' deck | 39,546 / 7,768 / 944 |
| `ring_funnel` | 'funnel' gates, R 150, crown of petals | 31,278 / 7,356 / 1,400 |
| `ring_drogue`, `ring_drogue_tight` | 'drogue' gates, R 150 and 125 | 32,539 / 7,872 / 1,064 |
| `ring_storm` | gates in the cloud deck, lightning catchers | 44,883 / 16,752 / 1,008 |
| `ring_twin` | steep gates, slung between two drogues | 31,352 / 8,280 / 1,480 |
| `drogue` | the gasbag, 192 x 88 m; origin at its keel, bag's middle 50 m up | 9,304 / 2,040 / 1,220 |
| `cable_run`, `cable_socket` | a cable, 100 m along +X (scale X to length), and its end | 1,752 / 16 / 8; 288 / 96 / 32 |
| `arm_bracket`, `funnel_bracket` | what cables hang from on the aerostat | 328 / 132 / 132; 276 / 100 / 100 |
| `start_slot_1` to `_6` | a berth each, 84 m clear across, ship's middle at the origin | about 6,900 / 2,600 / 1,620 |
| `finish_pylon` | one each side of the start gate, 285 m out | 1,688 / 896 / 752 |
| `stream_chevron` | wind stream marker, 60 m, points +X | 1,192 / 412 / 252 |

## Parts that move or change
- `state_lamps` on every gate, slot and pylon (material `StateGlow`): recolor for next / later / done / start.
- `light_1` to `light_5` on `ring_start`: the start lights, one part each.
- `fan_left`, `fan_right` on `drogue`: spin about X. `fan_*` on the slots: spin about Z.
- `red_light` on `drogue` and `finish_pylon`: blink.
- `hanger_left`, `hanger_right` on `ring_twin`: turn them about Y by minus the gate's pitch, so they hang straight.
- `glow` on `stream_chevron`.

## Hanging a gate
- **One drogue:** its keel 200 m over the rim (`r * 1.085 + 200` over the gate's middle), upright, facing the gate's way. Cables from `cable_left` / `cable_right` on the ring to the same names on the drogue. For the drift, move the drogue and aim the cables again.
- **Steeper than 40 degrees:** use `ring_twin` and two drogues, keels `r * 1.085 + 95` m to either side and 130 m up (`drogues` in `course.json`). A single bag over a steep gate would be close to the racers' line. The Spire Drop and Keel Run have gates this steep too.
- **Funnel gate:** a drogue carries it; two cables from the `tether_*` pair on the funnel's side steady it. Cables from the two top shackles to the funnel would cross the gate's mouth on Crown Fall. Check this on the Spire Drop's own funnel gate, which I have not laid out.

## Crown Fall
Starts above the envelope's crown, spirals once round the outside of the Spire, passes the funnel, dives into the decks, runs one stream downwind, three storm gates, one stream upwind, and climbs back. 22 gates, 64.9 km, from 20.3 km altitude down to 1.25 km.

`course.json` has `authored` (the `near` / `deep` / `back` lists, ready for `COURSES`), and the laid-out result: each gate's point, direction, radius, prop and drogues, the slots, and the line. `COURSES` holds one course per aerostat today, so a second one at Sagan needs a course id there.

Measured with the game's own `cloudTrack`, contact and race code (commit 9c53ac3):
- line never touches the Spire (nearest 179 m); tightest bend 254 m;
- a scripted lap at skill 1 takes 4:02, every gate taken, none missed;
- nothing crosses any gate's mouth; no piece cuts into another or into the Spire.

**To decide in the game:** the line back to the finish runs through the start box, 7 m from slot 3. The slots have fans: have them fly clear after GO.

Not tried in the game itself.
