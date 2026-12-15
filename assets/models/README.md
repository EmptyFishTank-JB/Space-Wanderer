# Models from Blender (handover format)

Each folder here is one model exported from Blender and handed over as plain JSON. The files are **never edited by hand and never
edited in the repo**: when the model changes, export it again over the old files and run the importer.

```
assets/models/<id>/
  geometry.json        the full model (about 10,000 triangles for a hover craft)
  geometry-lod1.json   the light model (a few thousand triangles), same frame, same landmarks, nozzles and pivots
  materials.json       plain colors, with emissive and alpha marked
```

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

## Running the importer

```bash
node tools/model-import.mjs                         # every folder here
node tools/model-import.mjs hover-racer             # one
node tools/sw-manifest.mjs                          # then the offline manifest, as for any new file
node --test tests/vehicles-*.test.mjs               # the import, the mesh and the race
```

It writes `src/vehicles/data/<id>.js` (the geometry welded and packed, about 400 KB each, with the SHA-1 of each export it was made
from: `tests/vehicles-import.test.mjs` fails when an export has changed and the importer has not been run). To add a model, put its
folder here, run the importer, and add it to `src/vehicles/model.js` (`MODELS` and `CRAFT`). The in-game editor that listed models is retired.
