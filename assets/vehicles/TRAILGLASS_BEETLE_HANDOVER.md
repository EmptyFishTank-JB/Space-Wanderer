# Trailglass Beetle: the rover rebuilt, for the game

`assets/vehicles/trailglass-beetle/`: the six-wheeled rover by itself, with a bare flatbed, its whole inside and everything that moves. The rear modules follow later, each on its own. Nothing reads it yet.

Meters; **+X fore, +Y starboard, +Z up, the ground at z 0** (the game's Beetle has its origin 1.3 m up). Corners are listed as the vehicles' are: Newell's normal points out of the solid.

8.31 m long, 4.05 m wide on its wheels, 3.62 m high without antennas, the driver's eye at 2.70 m. This is its real size: **do not multiply it by `BEETLE_SCALE`** (`beetle-scale.js`). It is wider than a city lane (3.5 m).

## The files
- `geometry.json` (everything, 802,000 triangles), `geometry-lod1.json` (56,000) and `geometry-lod2.json` (19,000), the outside only, for far off: `{ assetType: "assembly", id, lod, bounds, scale, materials: [names], vertices: [x, y, z, ...], parts: [{ name, group, origin?, parent?, faces, sheets? }] }`.
  - `vertices` are whole numbers: divide by `scale`. A face is `[material, corner, corner, corner, ...]`, flat and convex.
  - `faces` are seen from their front. `sheets` are single sheets to be drawn **from both sides**.
  - `origin` is there when a part has a hinge or an axis of its own; `parent` when it rides on another part. Every corner is given at rest, in the model's own frame.
- `materials.json`: plain colors, with `emissive`, `alpha`, `metallic` and `roughness`. The wear of the Blender paints is not in it.
- `layout.json`:
  - `moves`: what each control moves, from shut to open: `{ part, axis, degrees }` about the part's `origin` (right-handed about `axis` in this frame), or `{ part, slide }` in meters. A part's children go with it. `module_port`: draw the two bolts first, then turn the leaves.
  - `switches`: which paints light up with which control (strength 0 to 1). `TailRed` glows low with the headlights and bright with the brakes; the turn signals' paints glow low with the markers. Blinking is the game's work. `cabin_air`: the green lamps at 1, the red ones below.
  - `lights`: what the lamps throw: `{ name, kind, at, aim?, cone?, size?, color, watts, switch? }`, watts as Blender counts them. The three with `fill` only stand for light sent back by the walls: leave them out if the game has that itself.
  - `points`, `suspension`, `readouts`: eyes, lamps, cameras, sockets, thruster mouths, the flatbed, the utility mount; the wheels' measures; where each readout lies on the windshield.

## Parts by group
- `outside`, `wheels`, `springs`: the rover from outside. The light versions have only these.
- `inside`: draw it only from inside or close by.
- `frit`: the black dots on the windows' edges (47,000 triangles). Leave them out from afar.
- `readouts`: a **picture** of what the windshield should show. Draw the real thing live in its place and hide this. Since 2026-12-21 each tile is placed by angle from the driver's eye (`layout.json` > `readouts.tiles`: right and up in degrees, size at arm's length) and carried along the line of sight onto the bent windshield: map, rear camera and ship distance above the horizon, speed, power, hull, signals and wheels below it.
- `hooks`: the flatbed's tie-downs. Hide them under a module.

## How it moves
- Springs and arms: each wheel hangs on two equal arms that turn on the frame (their `origin`), so it stays upright and goes up and down with a little sideways travel. `suspension` has the pivots and the travel: 0.25 m up in front, 0.36 m behind, 0.25 m down. The game's bump of 0.70 m would push the wheels into the body.
- Springs (`spring_...`) are stretched along their axis; `damper_body` and `damper_rod` point at each other; `lever_...` and `halfshaft_...` turn with the wheel's height.
- **Six driven wheels.** The front and the rear axle steer, opposite ways, up to 26 degrees; the steering wheel turns 3.4 times as far.
- It sinks 0.25 m (`lowered_by`) so that people can climb in, steps down; it rises before it drives.
- The whole cabin is the airlock: pump it empty (red lamps), open; shut, fill it (green lamps).

## What the game's data must follow
| What | Was | Now |
|---|---|---|
| Wheel radius | 0.64 m | 0.72 m |
| Axles, x | -2.34, -0.25, 2.22 | -3.33, -1.417, 2.509 |
| Half track | 1.62 m | 1.688 m |
| Wheel travel | 0.70 up, 0.38 down | 0.25 in front and 0.36 behind up, 0.25 down |
| Kneeling | 0.51 m | 0.25 m |
| Driver's eye | in the middle | (2.317, -0.472, 2.70), the port seat |
| Drive | | electric, motor under the flatbed, batteries by the steps |

## Changes on 2026-12-21
- **Windows**: the one-hoop design (the user's choice): the windshield runs from the ledge up over the brow and round both corners in one bent sheet, with one bar per side moved up and back like a roll hoop. The frames are rounded, inside and out.
- The cab's air comes in through a slim louver in each storage pod's diagonal face; the old intake under the brow is gone.
- **Passenger module** (`assets/vehicles/trailglass-beetle-passenger/`): a second asset, drawn in the rover's own frame, so it is placed by the same transform as the rover and sits on its flatbed (its plug at `module_connection`). 11 seats in three rows (`layout.json` > `seats`), luggage racks, rear lockers, a rear stair, its own lamps (`lights`, on the rover's switches). `moves`: `pax_exit` (0 to 1: stair, rails, doors in that order), `pax_front_door` (the sliding doors behind the bellows; open them before the rover's `hatch` swings in). With the module on, the rover's hatch also rises 3.8 cm as it opens (not in the rover's own `moves`).
- **Cargo module** (`assets/vehicles/trailglass-beetle-cargo/`): a third asset, placed like the passenger module (one module at a time). Two groups: `outside` (the rack and ramp) and `load` (8 cases and their straps, to show or leave off). `moves` > `cargo_ramp`: five parts turn in order, each between its own `from` and `to`; the leaves are children of one another, so apply them down the chain. The gate's angle depends on whether the rover is lowered (`degrees_with_the_rover_lowered`). `switches` says which glowing paints each of the rover's light controls works; lamps and paints marked `only_with_the_ramp_out` stay dark while the ramp is shut. 34 lamps are listed with their full strength: for a browser, the two `cargo_work_*` spots and one or two of the `cargo_bar_*` do most of it, and the glowing paints can stand for the rest.
