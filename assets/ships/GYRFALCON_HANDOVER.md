# Gyrfalcon: a large federal warship, for the game

`assets/ships/gyrfalcon/`: 113 m long, 123 m across the wings, standing on its gear with the ground at z 0; eight engines, a bridge and 34 rooms that can all be walked to. Nothing in the game reads it yet: `tools/model-import.mjs` takes vehicles only, so it is kept out of `assets/models`.

Meters; **+X fore, +Y starboard, +Z up**. Corners are listed as the vehicles' are: Newell's normal points out of the solid.

## The files
- `geometry.json` (everything), `geometry-lod1.json`, `geometry-lod2.json` (the outside only, for far off): `{ assetType: "assembly", id, lod, bounds, scale, materials: [names], vertices: [x, y, z, ...], parts: [{ name, group, origin?, parent?, faces, sheets? }] }`.
  - `vertices` are whole numbers: divide by `scale`. A face is `[material, corner, corner, corner, ...]`, flat and convex.
  - `faces` are seen from their front. `sheets` are single sheets (linings, plates without a back) to be drawn **from both sides**.
  - `origin` is there when a part has a hinge or an axis of its own; `parent` when it rides on another part. Every corner is given at rest, in the model's own frame.
- `materials.json`: plain colors, with `emissive`, `alpha`, `metallic` and `roughness`. The wear and dirt of the Blender paints are not in it.
- `layout.json`: what is not its own geometry: `props` (kit pieces standing in it), `lights`, `plumes` (the eight engines: mouth, way, radius, length) and `walk` (the floor of each room, as polygons).
  - A prop: `{ set, id, at, axes: [X, Y, Z], paint?, on? }`. The piece is `assets/props/<set>/<id>.json`; a point (x, y, z) of it lies at `at + x X + y Y + z Z` (the axes carry its size too). `on`: the part it rides on.
  - A light: `{ name, kind, at, aim?, cone?, size?, color, watts }`, watts as Blender counts them.

It needs two sets from their own branches: `assets/props/station` (291 props) and `assets/props/hardpoints` (the eight guns, in grey).

## Parts by group
- `hull`, `gear`: the outside. The light versions have only these (44,000 and 6,800 triangles; the full one 736,000 without its props).
- `bridge`: its door has two leaves, `bridge_door_port` and `bridge_door_stbd`, that slide into the wall.
- `rooms`: `room_<name>` is the shell of a room, `room_<name>_detail` and `fittings_<name>` what is fixed in it. Draw a room, its props and its lights only from inside or through a window: the whole inside at once is far too much.

## The rover lift
`rover_lift_platform` goes 6.8 m down to the ground, `rover_lift_masts` half as far, then `rover_lift_flap_fore` and `rover_lift_flap_aft` turn down on their hinges (their `origin`) as ramps. Props with `on: "rover_lift_platform"` ride on it. The rover standing there is a stand-in from the station props.
