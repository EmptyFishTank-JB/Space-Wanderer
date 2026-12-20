# Hardpoints: 60 weapons and mounts, for the game

`assets/props/hardpoints/`: one file a piece, `index.json`, `materials.json`. The same format as the trackside pieces (`TRACKSIDE_HANDOVER.md`): three levels each, 0 everything, 1 about half, 2 for far off. Nothing in the game reads them yet.

Meters; **+X fore, +Y starboard, +Z up**. Corners are listed as the vehicles' are: Newell's normal points out of the solid.
+X is where a piece shoots. What stands on a hull stands on z 0, what hangs (`mount` says which) hangs from z 0. Every piece is drawn at the **medium** size, its ring 2 m across: multiply by 0.67 for small, 1.43 for large, 2.0 for huge.

Beyond the trackside format:
- Parts: `base`, `yaw`, `pitch`, `spin_1`... Each is a part of its own in every level.
- `pivots`: `{ part: [x, y, z] }`, the point each turns about. `turns`: `{ part: { axis, parent } }`: yaw about z, pitch about y, the barrels about x; each rides on its parent.
- `tiltDegrees`: how far it can tilt down and up before it meets its own base (measured on the model).
- `muzzles`: `{ at, aim, part }`, where shots leave, at rest.
- `weapon`: the game's weapon it suits (pulse, burst, beam, multicannon, cannon), where there is one. Missiles, mines, the dish and the sensors have none yet.
- `materials.json` > `paints.grey`: which paints to swap for the warship grey (the pieces are filed in white).
