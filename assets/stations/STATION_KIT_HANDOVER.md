# Station kit, hand-over: the first five parts (2026-12-31)

After `PARAMETRIC_KIT_BRIEF.md` and the code side's answers of 2026-12-31. Made with Blender 5.3. The Sagan Spire's model does not use the kit yet; nothing in it was changed. A swap will be tried in a copy of the station.

- `kit/kit.glb`: 41 variants x 3 levels = 123 pieces. `kit/zone_kit_test.glb`: a small room of 20 placed copies, with floors, a ramp, a start, a link and a moving box, to try the loader on.
- The Blender library and its scripts stay with the modeler; ask for other sizes or variants and they are exported from there.

## For the code side
- **Axes:** Blender's exporter as it is, +Y up on, scene property `up` = `"Y"`. Nothing was done to the axes and no faces were turned.
- **Names:** objects are `<part>__<variant>__L<detail>` as in the brief. Their **meshes** carry the same name with `kit_` in front, because the reader swaps a zone's piece for `kit.glb`'s by the mesh's name.
- **Placed copies** in the test room are plain copies sharing one mesh (level 2), not `kit:` empties: the reader does not look for those yet.
- **Read with the repo's own tools:** `glb-manifest.mjs --dry` gives no complaints, all 123 pieces are known as kit, all 10 kinds in the room find their match, `glb-pack.mjs` takes both (the files here are not packed yet). Not tried in the running game.
- `lamp_<color>_<n>` empties hang on the near level of each light. One pipe in the room is stretched 5 % on purpose.
- The moving box shows the properties agreed on: `move_axis`, `move_from`, `move_to`, `move_kind` ("slide" or "rotate"), `travel`.

## Sliders
Every part also has `detail` (0 far, 1 mid, 2 near). Origin at the attach point, +X along the part. The pipe and the railing take a curve, or run straight.

| Part | Sliders |
|---|---|
| Truss | Length, Width, Section (Square, Triangle), Bracing (X, N, K), Bracing Spacing, Chord, Brace, End Plates |
| Pipe | Length or curve, Radius, Flange Spacing, Support Spacing, Support Height, Valve Count, Elbow Radius, Insulation, Color |
| Railing and walkway | Length or curve, Height, Post Spacing, Rails, Toe Board, Floor Width (0: a rail alone), Start Bend, End Bend, Shape (Square, Round) |
| Stairs and ladder | Type, Rise, Run, Width, Step Height, Rails (a ladder's cage), Shape (Square, Round) |
| Light | Type (Strip, Flood, Beacon, Nav), Size, Housing Depth, Color |

**Square is the standard** for rails, posts and rungs (the user's choice, 2026-12-31): chamfered edges, corners cut at an angle; no exported variant uses the round shape.

**Railings:** `_whole` stands alone, both ends turned down. For a long run: `_start`, then plain pieces, then `_end`. A plain piece begins with a post and stops open where the next one begins.

## Triangles
| Variant | near | mid | far |
|---|---|---|---|
| `truss_square_x__2m` | 912 | 176 | 48 |
| `truss_square_x__4m` | 1,328 | 304 | 48 |
| `truss_square_x__8m` | 2,160 | 560 | 48 |
| `truss_square_x_w2__8m` | 1,328 | 304 | 48 |
| `truss_square_n__4m` | 1,200 | 176 | 48 |
| `truss_square_k__4m` | 1,328 | 304 | 48 |
| `truss_triangle_x__4m` | 1,392 | 252 | 36 |
| `truss_square_x_w05__4m` | 2,160 | 560 | 48 |
| `pipe_r008__2m` | 452 | 96 | 16 |
| `pipe_r008__4m` | 560 | 120 | 16 |
| `pipe_r008__elbow` | 600 | 136 | 36 |
| `pipe_r015__2m` | 452 | 96 | 16 |
| `pipe_r015__4m` | 560 | 120 | 16 |
| `pipe_r015__elbow` | 600 | 136 | 36 |
| `pipe_r030__2m` | 452 | 96 | 16 |
| `pipe_r030__4m` | 560 | 120 | 16 |
| `pipe_r030__elbow` | 600 | 136 | 36 |
| `pipe_r015_valve__2m` | 1,024 | 272 | 28 |
| `pipe_r015_lagged__4m` | 920 | 288 | 32 |
| `railing_h110__1m` | 204 | 56 | 20 |
| `railing_h110__2m` | 204 | 56 | 20 |
| `railing_h110__4m` | 268 | 68 | 32 |
| `railing_h110_start__2m` | 208 | 72 | 20 |
| `railing_h110_end__2m` | 272 | 84 | 32 |
| `railing_h110_whole__2m` | 276 | 100 | 32 |
| `walkway_w125__2m` | 756 | 148 | 52 |
| `walkway_w125__4m` | 1,136 | 172 | 76 |
| `walkway_w125_whole__4m` | 1,280 | 260 | 100 |
| `stairs_w125_r3__4m` | 776 | 392 | 20 |
| `stairs_w125_r15__2m` | 504 | 260 | 20 |
| `stairs_w250_r3__4m` | 776 | 392 | 20 |
| `ladder_caged__4m` | 1,200 | 392 | 24 |
| `ladder_plain__2m` | 428 | 156 | 24 |
| `light_strip_white__1m2` | 104 | 48 | 24 |
| `light_strip_amber__0m6` | 92 | 48 | 24 |
| `light_flood_white__0m5` | 268 | 72 | 24 |
| `light_beacon_amber__0m2` | 304 | 112 | 48 |
| `light_beacon_red__0m2` | 304 | 112 | 48 |
| `light_nav_red__0m1` | 140 | 56 | 32 |
| `light_nav_green__0m1` | 140 | 56 | 32 |
| `light_nav_white__0m1` | 140 | 56 | 32 |

Two 8-bay trusses are a little over the 2,000 of the brief (2,160). Stairs, ladders and railings keep more than a quarter at mid level.

Nothing in the game reads these files yet. Still to build: hull panels, hatches and doors, docking clamps and pad edge, antennas, small surface parts.
