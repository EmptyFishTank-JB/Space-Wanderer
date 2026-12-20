# Geothermal Dome Spaceport: an ice world's station, for the game

`assets/stations/ice-dome/`: a dome over a fissure with a concourse inside, three landing pads, transit tubes, a rover garage and a steam plant. Nothing in the game reads it yet: there is no format for stations on a world's surface, so this is the model as it stands.

Meters; **+X east, +Y south, +Z up**; the dome's middle at 0, 0, the ice at z 0. Corners are listed as the vehicles' are: Newell's normal points out of the solid.

## The files
- `geometry.json` (everything), `geometry-lod1.json`, `geometry-lod2.json` (the outside and the ground only, for far off): `{ assetType: "assembly", id, lod, bounds, scale, materials: [names], vertices: [x, y, z, ...], parts: [{ name, group, origin?, parent?, faces, sheets? }] }`.
  - `vertices` are whole numbers: divide by `scale`. A face is `[material, corner, corner, corner, ...]`, flat and convex.
  - `faces` are seen from their front. `sheets` are single sheets (linings, plates without a back) to be drawn **from both sides**.
  - `origin` is there when a part has a hinge or an axis of its own; `parent` when it rides on another part. Every corner is given at rest, in the model's own frame.
- `materials.json`: plain colors, with `emissive`, `alpha`, `metallic` and `roughness`. The wear and dirt of the Blender paints are not in it.
- `layout.json`: what is not its own geometry: `props` (kit pieces standing in it), `lights` and `steam` (where the plumes rise).
  - A prop: `{ set, id, at, axes: [X, Y, Z], paint?, on? }`. The piece is `assets/props/<set>/<id>.json`; a point (x, y, z) of it lies at `at + x X + y Y + z Z` (the axes carry its size too). `on`: the part it rides on.
  - A light: `{ name, kind, at, aim?, cone?, size?, color, watts }`, watts as Blender counts them.

It uses pieces of `assets/props/trackside`, already in the game.

## Parts by group
- `outside`: the dome (208 m across, 115 m high), the pads at the game's sizes with a lift outline on each, the tubes, the garage, the steam plant.
- `inside`: the concourse: heat core, sunken garden, canteen, terrace, airlocks. 
- `ground`: 1,240 m of ice with the fissure, and the magma below it. Leave it out where the world's own terrain is drawn.

The hangars under the pads are placeholders. No people in it.
