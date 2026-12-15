# Concourses from Blender: walkable interiors

How to model a station's **inside** (a concourse, a promenade, a market deck, a lounge, the decks above and below) in Blender so
the game can walk it. It maps onto the game's walkable **mesh interior format**: the one the Latchwing proposal and the station
proposal use (`proposals/latchwing/geometry.json`, `proposals/station-concourse/geometry.json`), whose top-level lists are
`rooms`, `portals`, `windows`, `interior`, `interactions`, `ladders`, `spawn` and `landmarks`, read by `src/ships/build.js` (the
building of shells and doorways) and `src/walk/world.js` (`buildMeshWorld`: rooms as outlines, doorways as portals, solid
fittings as what you can't walk through).

**The importer for concourses is coming.** Until it lands, nothing here changes the game: the public deck of a station is still
`src/walk/concourse.js`'s `concourseLayout`. This guide is so your Blender session can model to the names and numbers now, and the
importer can read the file back later without a second round of questions. Stations' outsides: [STATIONS.md](STATIONS.md);
characters (who walk it): [CHARACTERS.md](CHARACTERS.md); the vehicle handover this follows: [README.md](README.md).

## 1. Units and axes

- Meters; **+X fore, +Y starboard, +Z up** in the export (Blender's +Y is to port: the exporter turns Y over, as for vehicles).
  A concourse's **+X runs the length of the main hall**.
- A room is a **floor outline** (a polygon, counterclockwise seen from above, in x and y) between a floor height and a ceiling height
  (both absolute z). Heights: deck pitch **4.2 m** floor to floor on the public deck (ceiling at 4.2, doors 3.0 m high), 3.4 m on service
  decks; a human is 1.76 m with eyes at 1.64, so nothing under 2.2 m can be walked upright and a ceiling under 1.9 m makes people stoop.
- The existing public deck's footprint is x from 0 to 68 and y from -11 to 15, with the hall along y from -2 to 8 (the pad gate at
  the x = 0 end, the bay gallery at the x = 68 end). **Do not move it**: its doors, its NPC places and the bay window are tied to
  the hangar behind it. New rooms and decks go **around and under** it (`proposals/station-concourse/bindings.json` states the same
  rule). A new station that is not this one may use any footprint.
- The origin is in the model's own frame; where the pad gate is the player arrives (`spawn`).

## 2. How Blender maps to the file

One **collection per deck**, named `deck_<id>` (custom properties `z0` and `z1`: the deck's floor and top, in meters). The whole
interior lives under a collection `concourse`. Names are the contract: the exporter reads the **object name** and **custom
properties** (Object properties > Custom Properties), nothing else.

| JSON list | In Blender | Notes |
|---|---|---|
| `rooms` | a mesh named `walk_<room>`: **the floor surface** | its boundary loop is the room's `outline` (counterclockwise from above; keep it a single simple polygon: a room with a pillar in the middle is one floor with the pillar a `solid_` object, not a hole). Properties: `name`, `role` (`concourse`, `dock`, `office`, `workshop`, `bar`, `lounge`, `medical`, `gallery`, `service`, `hab`), `info` (a sentence the game shows), `ceiling` (z; defaults to the deck's top), `floorMaterial`, `wallMaterial`, `ceilingMaterial` |
| (walls) | meshes named `wall_<room>_<n>` | the shell is built from the outline (`build.js` mitres and thickens it); a `wall_` object is only for **decoration** or a wall that is not on an outline edge (a half-height partition: property `height`). Do not model the doorway holes by hand |
| `portals` | an empty named `door_<a>__<b>` (two underscores between the rooms) | see 3 |
| `windows` | a quad mesh named `win_<room>_<n>` | the glazing; it must lie on a room's outline edge. Properties: `bottom`, `top` (z), `frame` (m), `shutter` (bool). A window onto space or the hangar: `outer` (true) |
| `interior` | any mesh in a collection `fit` (fittings: benches, counters, kiosks) | every object is a part; a box-like fitting is written as a `box` ([x0, y0, z0, x1, y1, z1]) with a `bevel`, anything else as polygons. Property `solid` (bool, default true): whether you walk through it. `room`: set automatically from where it stands |
| `interactions` | empties named `use_*` | see 4 |
| `spawn` | an empty named `spawn` (and `spawn_2`, ...) | position, and **its local +X is the facing** |
| `landmarks` | empties named `lm_<name>` | named points: `lm_pad_gate`, `lm_bay_window`, `lm_helm`; position and local +X |
| NPC places | empties named `npc_<role>_<n>` | where a person stands (bartender, clerk, traveler...): see 5 |
| NPC paths | curves named `path_<name>` | where walkers go: see 5 |
| lights | Blender lights named `light_<room>_<n>` | see 6 |
| `ladders` and stairs | see 7 | |

Nothing outside the `concourse` collection is exported. A mesh that is only there to look at (a skybox, a reference plan) goes in
a collection called `ref`.

## 3. Floors, doors, windows

- **Floors**: one `walk_<room>` per room. Coplanar. Its z is the room's `floor` (so a sunken lounge is just a `walk_` 0.4 m lower; the
  game steps up or down a rise of 0.45 m or less without stairs, and needs a `stairs_` or `ramp_` object for more, section 7). A walkway
  that is part of a room but narrower than 0.6 m is not walkable.
- **Doors**: `door_<a>__<b>` is an empty placed **on the floor at the middle of the doorway**, in the shared wall of rooms `a` and
  `b`. Its local **X runs along the opening** (the portal's `segment` is the doorway, from `-width/2` to `+width/2` along it) and its
  local Y is the wall's normal. Custom properties:

  | Property | Meaning |
  |---|---|
  | `width` (m) | the opening, default 1.6; the hall's wide doors are 2.0 to 3.0 |
  | `height` (m) | default 2.14 (the Latchwing's); 3.0 on a public concourse (`doorH`) |
  | `kind` | `open` (a plain opening, default), `slide` (leaves slide into the wall along the opening: X), `swing` (one leaf hinged on one side), `seal` (a pressure door that shuts: `seal: true` in the file), `curtain` |
  | `hinge` | for `swing`: `a`-side or `b`-side post, and `open_angle` (default 90). The door leaf is a mesh named `door_<a>__<b>_leaf` **parented to the empty with its origin on the hinge axis** and its closed pose lying along the opening; its swing is about the hinge object's local Z |
  | `slide_axis` | for `slide`: `x` (default; along the opening), and `travel` (m each leaf moves, default `width/2`) |
  | `label` | what the game shows ("Pad gangway") |

  Rooms `a` and `b` are found from the two walk floors the empty sits between, so the names in the empty's name are a check, not
  a source: the exporter refuses a door that is not between the two it names. A door to the outside (the hull, a hangar) names `a` only:
  `door_<a>__out`.
- **Windows**: a quad on the room's boundary, looking out. A window in a wall between a room and the hangar or open space is `outer`
  and shows what is beyond (the game draws the station's hangar there; the existing gallery window is `cc_bay_glass`). A window
  between two rooms (an interior glass wall) is `between: <other room>`.
- Every wall edge not covered by a door is solid. A room needs at least one door or ladder, and the whole concourse must be one
  connected graph from `spawn` (the exporter reports unreachable rooms).

## 4. Interactions

An empty named `use_<what>`; its position is the point you stand near and press E (`point`), its **local +X is the way the user faces**,
and custom properties:

| Property | |
|---|---|
| `label` | the prompt ("Contracts terminal") |
| `action` | what happens; the game's station actions are `terminal` (the contracts board, with `board`: `contracts`), `outfit` (the outfitter), `market` (the stall), `bar` (a drink and the gossip), `crew` (hire), `medic`, `gate` (the pad gangway), `seat` (sit), `view` (look out of a window: names the window), `door` (work a panel) |
| `radius` | how close (m), default 1.5 |
| `parts` | optional: names of the objects that animate or highlight with it |

Naming by use: `use_terminal_<what>` (a terminal: `use_terminal_contracts`, `use_terminal_map`), `use_bar` (the counter),
`use_shop_<what>` (`use_shop_outfit`, `use_shop_market`), `use_seat_<n>`, `use_view_<window>`, `use_gate_<n>`. The `room` is set from where the
empty is. Put an interaction **in the room that serves it**: a terminal at the door of its office, not in the hall.

## 5. People: places and paths

- **`npc_<role>_<n>`** (empty): a standing person. Position on the floor, local +X the way they face. Properties `role` (`bartender`,
  `clerk`, `outfitter`, `stallholder`, `medic`, `traveler`, `crew`...), optionally `name`, `lines` (a text of what they say, one per
  line), and `sprites` (a sprite-set id from `assets/sprites/`: [CHARACTERS.md](CHARACTERS.md)). Without it the person is drawn from
  the game's own people (`src/aliens/`).
- **`path_<name>`** (curve): a walker's route, a loop through the rooms the way `src/walk/crowd.js` walks them: the curve's control
  points in order are the `route` waypoints `[x, y, wait]`. Properties: `speed` (m/s, default 1.2), `loop` (true: back to the
  start; false: ping-pong), and `wait_<k>`, a custom property on the curve for control point *k*: the seconds to stand there (reading a
  screen, leaning on a counter), 0 where unset. A path should pass through doorways
  (the path must stay on `walk_` floors and through `door_` empties) and keep to the hall's lanes (0.9, 2.8, 4.7 and 6.3 m off the
  port wall for the public hall, so people do not walk through each other).

## 6. Lights

Blender lights named `light_<room>_<n>`: point, spot or area, exported as a position, `color`, `energy` (the game turns it into its own
brightness; keep the scale between rooms sensible rather than physical), and for a spot its direction (local -Z) and cone. A property `flicker` (0 to 1) for a
failing tube; `emissive` fixtures (the lit panel itself) are meshes with an emissive material, as everywhere (a material named
`lamp`, `screen`, `neon`...). Eight or so lights a room is plenty: the game lights by room, not by the baked texel.

## 7. Several decks

A settlement has more than one level: the public concourse, a lower service deck, an upper gallery. The format already carries
this: **every room has its own absolute `floor` and `ceiling`** (the station proposal's service deck sits at -4.8 to 0, under the
public deck's 0 to 4.2), and rooms on different levels are joined by **`ladders`** (a well with a ladder or a lift between two
rooms: `proposals/station-concourse/geometry.json` has seven). To model them:

- **Floor heights.** Each `deck_<id>` collection has `z0` (its floor) and `z1` (its top). Give each `walk_` its z honestly; do not
  squash decks together. Decks stack at the pitch above. A mezzanine or a sunken area inside a deck is a `walk_` at its own z.
- **Ladders and lifts** (works today in the file format): an object named `ladder_<id>` or `lift_<id>`: a mesh box for the well
  (its footprint is the `outline`, 1.2 x 1.5 m at least; z from the lower floor to the upper ceiling), with properties `a` (the lower room),
  `b` (the upper room), `kind` (`ladder`, `lift`) and, for a ladder, `ladderWall` (`+x`, `-x`, `+y`, `-y`: which wall the rungs are on).
  A lift also has `lift_<id>_stop_<deck>` empties at each landing.
- **Stairs and ramps** (the **proposed** extension: the importer and the walk learn them with the importer): `stairs_<id>` or
  `ramp_<id>`, an empty at the **bottom** of the flight with its local +X up the slope, and properties `width`, `rise` (m, or
  taken from the matching `_top` empty), `run` (m), `a` (the room at the bottom), `b` (the room at the top), `landing` (m of level
  floor at each end, default 1.0). Stairs have 0.17 m risers; a ramp's slope is at most 1:12 (about 5 degrees) for a public
  way. Model the visible steps or slope as an ordinary mesh named `fit_stairs_<id>` (solid, decorative: the walkable surface
  is the one the empty describes).
- **Balconies and atria** (open between decks): an atrium is **one tall room**: its `walk_` floor on the lowest level and its
  `ceiling` at the top of the highest deck it opens through (so a 3-deck atrium has `ceiling` 12.6 above a floor of 0). The decks
  that look into it have, at the opening's edge, a **balcony**: its own `walk_<room>_balcony` on the upper deck's floor, with
  `overlooks: <atrium room id>` as a property and a `rail_<n>` mesh along the open edge (solid, 1.1 m high, so nobody walks off).
  The atrium's outline is the void: the upper deck's floor has no `walk_` inside it. People on a balcony are seen from the
  atrium floor from **below**, and the atrium's people from the balcony from **above**: that is what the character sprite sets'
  elevation bands are for ([CHARACTERS.md](CHARACTERS.md): -25 to 85 degrees), so give the interesting spaces real height.
- A room that spans decks (an atrium, a hangar view) is allowed; two rooms must not overlap in x, y **and** z.

## 8. Exporting and checking

Export one `geometry.json` for the interior: `{ schema: 1, ship: {...}, exterior: [], rooms, portals, windows, interior,
interactions, ladders, spawn, landmarks }`, plus `materials.json`, the same way you do the vehicle (the exporter flips Y,
winds the polygons outward, and keeps 4 decimals), into `assets/models/<id>/` with `"assetType": "concourse"`. The importer will
refuse, and tell you which object, for: a room whose outline is not a simple counterclockwise polygon; a door that is not
between the two rooms it names; a room not reachable from `spawn`; two rooms overlapping in x, y and z; an interaction outside
every room; a path off the floors; a ladder whose two rooms do not both touch it.

Until the importer lands, the ship editor's **File > Import from the game** opens an exported `geometry.json` and `materials.json`
from disk (it keeps rooms, portals, windows and interactions as they are and shows the fittings).
