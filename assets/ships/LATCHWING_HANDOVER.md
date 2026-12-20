# Latchwing: the recovery tender rebuilt, for the game

`assets/ships/latchwing/`: the game's 17 m ship with the same rooms, a new canopy and a new cockpit. Nothing reads it yet: `tools/model-import.mjs` takes vehicles only, so it is kept out of `assets/models`.

Meters; **+X fore, +Y starboard, +Z up**. Corners are listed as the vehicles' are: Newell's normal points out of the solid.

## The files
- `geometry.json` (everything), `geometry-lod1.json`, `geometry-lod2.json` (the outside only, for far off): `{ assetType: "assembly", id, lod, bounds, scale, materials: [names], vertices: [x, y, z, ...], parts: [{ name, group, origin?, parent?, faces, sheets? }] }`.
  - `vertices` are whole numbers: divide by `scale`. A face is `[material, corner, corner, corner, ...]`, flat and convex.
  - `faces` are seen from their front. `sheets` are single sheets (linings, plates without a back) to be drawn **from both sides**.
  - `origin` is there when a part has a hinge or an axis of its own; `parent` when it rides on another part. Every corner is given at rest, in the model's own frame.
- `materials.json`: plain colors, with `emissive`, `alpha`, `metallic` and `roughness`. The wear and dirt of the Blender paints are not in it.
- `layout.json`: what is not its own geometry: `props` (kit pieces standing in it), `lights`.
  - A prop: `{ set, id, at, axes: [X, Y, Z], paint?, on? }`. The piece is `assets/props/<set>/<id>.json`; a point (x, y, z) of it lies at `at + x X + y Y + z Z` (the axes carry its size too). `on`: the part it rides on.
  - A light: `{ name, kind, at, aim?, cone?, size?, color, watts }`, watts as Blender counts them.

## Parts by group
- `hull`: the outside; the light versions have only this.
- `shutters`: `canopy_shutters`, over the glass. **Hide it** unless they are shut.
- `cockpit`, `interior`: the inside.

## Parts that move, each about its `origin`
`drive_port`, `drive_stbd` (90 degrees either way; less when landed, or the nozzles reach the ground), `collar_hatch`, `capture_forks` (slide 0.6 m fore), `jaw_arm`, `gear` (up 0.86 m), `gantry`, `clamp_aft`, `clamp_fore`, `pressure_door_port`, `pressure_door_stbd`, `stick`, `throttle`, and every hand lever.

## Kept as the game has it
Room outlines and ceilings, doorways, side and aft windows, the pilot's eye (6.05, 0, 1.55), the stick and throttle grips, the guns' muzzles, the utility mounts, the outer hatch and its hinge, the place of everything worked by hand.

## What the game's data must follow
| What | Was | Now |
|---|---|---|
| Canopy | nine upright panes | leaning hoops with glass overhead and one wide windshield: the shutters and the window records need redoing |
| Drives' pivot | (-5.6, 0, 0.7) | (-6.1, 0, 0.7) |
| Starboard drive | 2.95 m out | 3.45 m out (it passed through the hull) |
| Aft landing pads | x -5.4 | (-3.5, 2.55) to port, (-3.5, 2.0) to starboard |
| Survey radar | over the glass | on the solid roof, x 4.75 to 5.62 |
