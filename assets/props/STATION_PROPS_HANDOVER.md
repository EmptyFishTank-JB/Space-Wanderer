# Station props: 394 pieces, for the game

`assets/props/station/`: one file a piece, `index.json` (id, group, bounds, triangles of each level), `materials.json`. The same format as the trackside pieces (`TRACKSIDE_HANDOVER.md`). Nothing in the game reads them yet.

Meters; **+X fore, +Y starboard, +Z up**. Corners are listed as the vehicles' are: Newell's normal points out of the solid.
Each piece stands on z 0 about its own origin, its length along x, its face toward +y. Human-sized: cargo, pipes, tanks, power, consoles, furniture, plants, seats, bar and canteen, signs, lamps, kiosks, medical, security, engineering, cranes, masts, containers, vehicles, small buildings.

Screens to draw on have the material `ScreenGlass`. A sheet seen from both sides is in the faces twice, once each way. `footprint` is not given: take the bounds.
