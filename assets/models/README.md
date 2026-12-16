# Models from Blender (handover format)

Each folder here is one model exported from Blender and handed over as plain JSON. The files are **never edited by hand and never
edited in the repo**: when the model changes, export it again over the old files and run the importer.

```
assets/models/<id>/
  geometry.json        the full model (about 10,000 triangles for a hover craft)
  geometry-lod1.json   the light model (a few thousand triangles), same frame, same landmarks, nozzles and pivots
  materials.json       plain colors, with emissive and alpha marked
```

- **[SKIDS_HANDOVER.md](SKIDS_HANDOVER.md)**: the racers' retracting skids (`ship.gear`, below).
- **Tracks** (`assetType: "track"`, below): a tube track for the tube racing, in its own folder.

Other kinds of handover are specified in their own guides (written so Blender sessions can model to them now; their importers are coming):

- **[STATIONS.md](STATIONS.md)**: station **exteriors**: levels of detail, rotating rings and doors as pivots, pads, the docking slot, the approach
  corridor, lamps and beacons with their blink patterns, traffic lanes, scale and axes.
- **[CONCOURSES.md](CONCOURSES.md)**: **walkable interiors**: floors, doors, windows, interactions, spawn points, people's paths, lights and several
  decks, mapped onto the game's mesh interior format (`rooms`, `portals`, `windows`, `interior`, `interactions`, `spawn`, `landmarks`).
- **[CHARACTERS.md](CHARACTERS.md)**: **characters**: model, rig and animate in Blender, then render **sprite sets** (many yaws and several
  camera heights) with `tools/blender/render_sprites.py`; the set goes in `assets/sprites/<id>/` and the game draws it
  (`src/render/spritechar.js`) today.

Today: `hover-racer` (twin-hull racer) and `hover-saucer` (saucer-hulled speeder). The game uses them as the speeder
(`README.md`, "Speeders and racing").

## Conventions

- **Units and axes**: meters. **+X fore, +Y starboard, +Z up.** The origin is on the ground under the skids (so the lowest point is z = 0).
  Blender is right-handed with +Y to port, so the exporter turns Y over; the game's frame is the same as the export's (the model's Y is
  drawn along the game's right), so nothing is mirrored again on the way in. Parts named for port must have y < 0 and for starboard y > 0 (a test checks the ones it knows).
- **Winding**: every `exterior` polygon is wound outward, so that Newell's normal (the right-hand rule on the listed points, in these
  coordinates) points out of the solid. The importer and the game rely on it, and a test shoots rays at the model from six sides to check it.
- **Polygons** may have any number of corners; the game keeps a flat convex one whole and triangulates the rest. Coordinates have at most
  4 decimals (the importer refuses more: it stores them as integers of 0.1 mm).
- **Angles** (pivots) are Blender's: positive is counterclockwise seen from above, about the axis given (+Z). Degrees.

## geometry.json

```jsonc
{
  "schema": 1,
  "assetType": "vehicle",                 // the importer refuses anything else
  "ship": {
    "id": "hover-racer",                  // must be the folder's name
    "name": "Hover Racer", "role": "...", "sizeClass": "small",
    "axes": { "x": "fore", "y": "starboard", "z": "up" }, "units": "meters",
    "bounds": [[xmin, ymin, zmin], [xmax, ymax, zmax]],
    "dimensions": { "length": 10.888, "beam": 7.829, "height": 2.596 },
    "lod": 0,                             // 0 in geometry.json, 1 in geometry-lod1.json
    "landmarks": {
      "seat":  [x, y, z],                 // the pilot's eye: the hood camera
      "cog":   [x, y, z],                 // the center of gravity: it banks and pitches about this
      "hover": { "clearance": 1.6 },      // m: how high the skids float over the ground
      "chase": [x, y, z],                 // where a chase camera would hang: a hint to the game's camera
      "collision": { "boxes": [ { "name": "hull_port", "box": [x0, y0, z0, x1, y1, z1] } ] }   // the footprint for knocks, and the shadow
    },
    "nozzles": [ { "id": "nozzle_1", "p": [x, y, z], "d": [-1, 0, 0], "r": 0.26, "thruster": "thruster_1" } ],   // where a plume burns: mouth, direction it streams, radius
    "pivots":  [ { "id": "yaw_1", "point": [x, y, z], "axis": [0, 0, 1], "min": -15, "max": 15,
                   "parts": ["thruster_1"], "nozzles": ["nozzle_1"], "steerRight": -1 } ]            // the thrusters' swivel
  },
  "exterior": [ { "id": "hull_port_0", "material": "white", "vertices": [[x, y, z], ...] } ],   // the polygons
  "parts":    [ { "name": "hull_port", "list": "exterior", "faces": ["hull_port_0", ...] } ],   // every polygon is in exactly one part
  "rooms": [], "interior": []             // not used for a vehicle
}
```

- A **pivot** turns the named `parts` (and the `nozzles`) about `point` and `axis`. The angle is the steer (-1 left .. 1 right) times
  `steerRight` times the game's gain, clamped to `min`..`max` degrees. `steerRight: -1` means steering right gives a negative angle, which
  swings the exhaust to port (the tail pushed left, the nose to the right). Every nozzle belongs to one pivot; a nozzle with no pivot does not move.
- The **light model** (`geometry-lod1.json`) must carry the same `landmarks`, `nozzles` and `pivots` (the importer refuses otherwise) and
  have every part a pivot turns (the importer refuses otherwise).
- A polygon is in one **part**; parts group what moves together (the pivots name them) and what the editor shows as one piece.

## materials.json

```jsonc
{ "format": "hover-racer-materials", "version": 1,
  "materials": { "white": { "label": "White hull enamel", "color": "#ced0d2", "palette": {".": "#ced0d2"}, "tile": ["."], "tileMeters": 1 },
                 "thrust_glow": { "...": "...", "emissive": true },
                 "glass": { "...": "...", "alpha": 0.22 } } }
```

Plain colors (`color`). `emissive: true` marks a light; `alpha` below 1 marks glass. The game draws them by name and by those marks:
`thrust_glow` is the thrusters' glow (it brightens with the throttle and the boost), `lamp` a steady lamp, `screen` a glowing screen, any other
emissive material a steady lamp; a material with an alpha is glass, drawn as the game draws a canopy. `orange` is the marking the game
repaints in a rival's color. Keep these names; others are drawn plain, by `color`.

## Retracting skids: `ship.gear`

A craft may carry `ship.gear` in `geometry.json` and, the same, in `geometry-lod1.json` (the importer refuses otherwise): its skid parts and how
they move from down (t = 0) to stowed (t = 1). Details and the formula are in [SKIDS_HANDOVER.md](SKIDS_HANDOVER.md); the importer carries it into the module
as `MODEL.gear` and refuses a part that is missing from either model, named twice, or also a steering pivot's, keys that do not run from t = 0 to 1, or a
point or axis that is not three numbers. The game poses the parts (`src/vehicles/model.js`: `gearPose`, `gearPoint`) and uses them in the race
(`src/vehicles/skids.js`). Name the collision boxes of the skids `gear_*` (the sphere's `gear_port`, `gear_stbd`): they are left out once the skids are stowed.

## Tracks (`assetType: "track"`)

A tube track for the tube racing. The importer (`tools/model-import.mjs`, which hands it to `tools/track-import.mjs`) takes it from `geometry.json`'s `assetType`:

```
assets/models/<track-id>/
  track.json       the ride line and the markers
  geometry.json    the visual mesh, in chunks
  materials.json   role-named materials
  textures/*.png   optional pixel textures, up to 64 x 64
```

`geometry.json` and `materials.json` may be left out for now: a folder with only a `track.json` is imported as a ride line (no mesh: the game draws its own tube along it), as `lava-noodle` is.

Meters; **+X fore, +Y starboard, +Z up**; the origin is on the ride line at the start gate. Every file carries the track's id (the folder's name).

**track.json**

```jsonc
{ "schema": 1, "assetType": "track", "id": "<track-id>", "name": "...", "units": "meters", "closed": true,
  "points": [ { "x": 0, "y": 0, "z": 0, "up": [0, 0, 1], "tilt": 0, "section": "tube", "hw": 30, "hh": 24, "n": 2, "cage": false } ],
  "markers": { "start": [0, 0, 0], "check_1": [x, y, z], "pickup_boost_a": [x, y, z], "pickup_overcharge_a": [x, y, z], "grid_1": [x, y, z] } }
```

- **points**: the ride line, a closed loop (the last point joins the first; a last point that repeats the first is dropped), a point every 2 to 5 m. Each is a
  superellipse cross-section `|X/hw|^n + |Y/hh|^n = 1` centered at x, y, z, in the plane square to the line, where **`up` is local +Y** (a unit vector, square to the line)
  and **local +X is starboard** (`up` x forward). `tilt` is kept but not used: `up` carries the whole roll of the cross-section about the line (when `up` is there, up wins), `section` is `tube` (closed),
  `half` or `trough`, `hw` and `hh` are the half width and half height in meters, `cage` (optional) marks a point inside a cage.
- **markers**: an object `{ name: [x, y, z] }`: `start`, `check_1` ... `check_N` (numbered without gaps), `pickup_boost_*`, `pickup_overcharge_*`, `grid_1` ... `grid_8`. `start` and the checkpoints are points on the ride line. **A grid slot and a pickup may be anywhere inside the ride space** (inside the cross-section at its place along the line: the floor of the start section for the slots, four across 11 m apart in two staggered rows; on or over the wall within a few meters for the pickups: the craft takes one within 6.5 m); the importer stores them as `{ s, theta, h }` as well as x, y, z. A track with no `grid_*` or no `pickup_*` markers gets the game's own: the grid on the floor of the start section, a power-up every 460 m.
- **Rules** the importer enforces: the loop closed in position (the closing segment is as long as the others), tangent and up (no turn over 20 degrees from one segment to the next, up turning
  no more than 12 degrees a point, the seam included); `up` a unit vector (within 0.002) and square to the line (within 0.05); `hh >= 24` and `hw >= hh` (ovals never lower than
  the round tube); the line never bends tighter than a 16 m radius (the circle through three neighbors); `start` and every checkpoint within 0.25 m of the line, every grid slot and pickup inside the cross-section; `start` at the origin (within 5 cm); `n >= 1`.

**geometry.json**: the vehicle's `exterior` and `parts` lists, with a `track` header in place of `ship` (`{ "id", "name", "units", "axes" }`) and `"assetType": "track"`.
A face may carry `"uv": [[u, v], ...]`, one a corner, in repeats of the texture (1 is once across); it is needed on the faces of a textured material.
Coordinates have at most 4 decimals. Each **part is a chunk**, named
`seg_000` (the near mesh of segment 0), `seg_000_lod1` (its light mesh, for the distance: warned about if missing), `seg_000_out` (outside parts: skipped while the camera is inside a closed
tube; `seg_000_lod1_out` is the light one of these). Segments are numbered from 0 without gaps and each has its `seg_NNN`. Budgets, as warnings: about 3,000 triangles in a near chunk (an `_out`
chunk is a near one) and 800 in a light one.

**materials.json**: `{ "materials": { "<role>": { "label", "color": "#rrggbb", "texture"?: "wall.png", "emissive"?, "transparent"?, "tint"?: "#rrggbb", "alpha"?: 0..1 } } }`.
The roles: `wall`, `floor_guide`, `frame`, `glass` (`transparent: true` with a `tint`), `rail`, `light_strip` (`emissive: true`); another name is kept with a warning.
A texture is a PNG (8-bit RGB or RGBA, not interlaced) of at most 64 x 64 in `textures/`, drawn by the nearest texel and repeating; the importer converts it into the hulls' texel format
(`{ w, h, data: packed RGBA words, wrap }`, as `src/ships/materials.js` has it) and keeps its average as `avg` for far chunks.

The output is `src/tracks/data/<id>.js`; its shape is in the README, "Importing a track". The importer's tests make a synthetic track with `tests/fixtures/track-fixture.mjs`.

## Running the importer

```bash
node tools/model-import.mjs                         # every folder here
node tools/model-import.mjs hover-racer             # one (a track folder, assetType "track", goes to src/tracks/data/<id>.js)
node tools/sw-manifest.mjs                          # then the offline manifest, as for any new file
node --test tests/vehicles-*.test.mjs tests/track-import.test.mjs   # the import, the mesh, the skids, the race, the tracks
```

It writes `src/vehicles/data/<id>.js` (the geometry welded and packed, about 400 KB each, with the SHA-1 of each export it was made
from: `tests/vehicles-import.test.mjs` fails when an export has changed and the importer has not been run). To add a model, put its
folder here, run the importer, and add it to `src/vehicles/model.js` (`MODELS` and `CRAFT`). The in-game editor that listed models is retired.
