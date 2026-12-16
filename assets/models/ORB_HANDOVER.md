# The orb (hover-sphere): new hull, cockpit, pilots, boarding

In `assets/models/hover-sphere/`, in the craft's own frame (meters, +X fore, +Y starboard, +Z up). Same formats as the hover racer's (`COCKPIT_HANDOVER.md`).
`node tools/model-import.mjs hover-sphere` (main at b96f9fa) takes every file as it is; what is new here is in extra fields and files that it leaves alone.

| File | Triangles | |
|---|---|---|
| `geometry.json`, `geometry-lod1.json` | 21,088 / 5,092 | replaces the old ones: new parts `wing_tip_*`, `wing_lock_*` (`port`, `stbd`), `side_thruster_fl/fr/rl/rr` |
| `cockpit.json`, `-lod1`, `-lod2` | 33,079 / 3,299 / 400 | card / processor / from outside |
| `cockpit-level-ship.json`, `-lod1` | 3,182 / 391 | an option (below) |
| `pilot-m`, `pilot-f`, `-lod1`, `-lod2` | 10,339 and 10,390 / 1,424 / 272 | 21 bones, 16 that move |
| `boarding.json` | | doors, wings, locks, ladders, chair, eject handle |

## To make it show
- `src/vehicles/cockpit.js` knows one craft's cockpit; it needs a second.
- `replaces` is `["cockpit", "cabin"]`: the hull's `cabin` (the old plain inside) must go too, so `SKIP_GLASS` needs `cabin` for this craft.
- **Panes** (`panes`: `garden_bowl`, `garden_water`, `garden_ball_glass`, `gyro_glass`) are clear. The renderers draw glass solid, which would hide the plant and the little world, so they are listed in `hideWhenSeated` for now.
  Take them out of that list once glass blends. The light levels have none.
- The five plain `moves` work today: `stick_l` and `stick_r` (steer), `pedal_l` (brake), `pedal_r` (drift), `skid_lever`.

## The player's color
- Material `orange`, hull and cockpit (`"player": "paint"`): the paint. `vehicleMesh`'s tint already does this for the hull; do the same for the cockpit.
- Material `accent_light`, cockpit (`"player": "light"`): every light strip, the dial needles and the ship option's engines. It glows; use the player's color a shade brighter than the paint.
- Nobody has picked: leave both as they are (orange paint, cyan light).

## Throttle
`throttle`: both sticks lean `degrees` (4) ahead at full throttle, each about its own `point`, about `axis`, before its steer turn. The pilot's `morePoses.throttle` goes with it. With full steer as well the hands stay within 3 mm of the sticks.

## Things that float (`floats`)
`up` is the way up as the cabin feels it, `[fore, starboard, up]`, length 1. `turn(p, link, deg)` is `turnAbout(p, link, deg * Math.PI / 180)`. In a `chain`, turn a point by its own link first, then by its `parent`'s, and so on, as with bones.

**Mug** (`mug_fork` carries `mug_ring` carries `mug` carries `coffee`). It follows gravity and the craft's own push together: `up` = normalize(gravity's up + acceleration / g), in the cabin.
```
v = floats.mug.vectors                      // k, h, m, n
w = atan2(dot(v.n, up), dot(v.m, up)) in degrees; fork = w + 180 * round((fork_before - w) / 180)   // keep the old fork where up is within about 8 degrees of straight up or down; at most about 7 degrees a frame at 24
z = turnAbout(up, { point: [0, 0, 0], axis: [0, 0, 1] }, -fork)
plate = asin(dot(z, v.k));  q = z - v.k * dot(z, v.k);  ring = atan2(dot(q, v.h), q[2])
```
`mug_fork` turns by fork, `mug_ring` by ring, `mug` by plate. Any angle is clear. `springs`: [stiffness, damping] of two springs, the mug's lean after the felt pull, and the coffee's after the mug's.
`coffee` has two `axes` through its `point` (turn by the second, then the first), at most `max` degrees.

**Level** (`gyro_ring` carries `gyro_globe` and its glass; `gyro_you` stays still), true gravity only: `gyro_ring = atan2(-up[1], up[2])`, `gyro_globe = asin(up[0])`.
**Compass** (`gyro_compass`): turn by the heading in degrees, growing as the nose goes to starboard; the star is north.
**Garden** (`garden_ball`): a ball afloat, it may turn any way. From straight up: axis `[up[1], -up[0], 0]` made length 1, `acos(up[2])` degrees, about `point`. Better: keep its turn, and each frame add the shortest turn from its last up to the new one, with
up eased by `1 - exp(-rate * dt)`: it comes round gently and never flips.

`options.level`: the player may have the orb herself in the ring instead of the little world: draw `gyro_ship` from `cockpit-level-ship.json` and leave out the parts in `insteadOf`. It turns as `gyro_globe`.

## Pilots
`poses` has the ten the game knows. `morePoses`: `throttle`, `skids` (right hand to the lever), `eject` (left hand to the striped handle beside the left stick), `eject_pull`. In `skids` and `eject` the female pilot leans, so more bones move.

## Boarding (`boarding.json`)
Every move at 0 is as modeled (flying), at 1 parked and open: turn by `degrees` about `point` and `axis`, or `slide`. `hull` names parts of `geometry.json`, `cockpit` those of `cockpit.json`; do a move, then its `parent`'s. `pilot: true`: the pilot turns with the chair.
`sequence` is the launch in seconds, smoothstep, run backward to land: chair, ladder, door, engines, wings down, locks, lift, skids. One door is enough; both work. Keep the `rules`.

## Side thrusters (`ship.sideJets`)
Four small fixed jets for show, not `nozzles`: `p`, `d`, `r`, `part`, `firesWhen` (diagonal pairs: steer right fires fl and rr). A short pale puff; material `side_glow` is dark until then, `lit` is its burning color.

## Checked
With this repo's importer and `turnAbout`, against Blender: every control, float, door and pose within 0.11 mm; the sticks at full left 1.6 mm. Moving groups: 14 in flight, 19 with the boarding parts, of 24.
