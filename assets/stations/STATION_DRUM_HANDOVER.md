# Station drum: the outside of the game's own orbital station

`assets/stations/drum/`: a detailed outside for the 900 m drum, made to the numbers of `STATION` in `src/flight/world3d.js` (radius 900, length 1100, slot 200 x 54), to go round the game's own hangar and tunnel. A first pass, not finished; nothing reads it yet.

Meters; **+X out of the docking slot, +Y starboard, +Z up**, as `STATIONS.md` asks; the axis is x. Corners are listed as the vehicles' are: Newell's normal points out of the solid.

## The files
- `geometry.json` (everything), `geometry-lod1.json`, `geometry-lod2.json` (for far off: 13,000 and 2,500 triangles): `{ assetType: "assembly", id, lod, bounds, scale, materials: [names], vertices: [x, y, z, ...], parts: [{ name, group, origin?, parent?, faces, sheets? }] }`.
  - `vertices` are whole numbers: divide by `scale`. A face is `[material, corner, corner, corner, ...]`, flat and convex.
  - `faces` are seen from their front. `sheets` are single sheets (linings, plates without a back) to be drawn **from both sides**.
  - `origin` is there when a part has a hinge or an axis of its own; `parent` when it rides on another part. Every corner is given at rest, in the model's own frame.
- `materials.json`: plain colors, with `emissive`, `alpha`, `metallic` and `roughness`. The wear and dirt of the Blender paints are not in it.
- `layout.json`: what is not its own geometry: `props` (kit pieces standing in it), `lights` (both empty here).
  - A prop: `{ set, id, at, axes: [X, Y, Z], paint?, on? }`. The piece is `assets/props/<set>/<id>.json`; a point (x, y, z) of it lies at `at + x X + y Y + z Z` (the axes carry its size too). `on`: the part it rides on.
  - A light: `{ name, kind, at, aim?, cone?, size?, color, watts }`, watts as Blender counts them.
