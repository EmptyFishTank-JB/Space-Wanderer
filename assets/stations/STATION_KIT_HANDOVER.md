# Station kit, hand-over: ten parts (first five 2026-12-31, second five 2027-01-01)

After `PARAMETRIC_KIT_BRIEF.md` and the code side's answers of 2026-12-31. Made with Blender 5.3. The Sagan Spire's model does not use the kit yet; nothing in it was changed. A swap will be tried in a copy of the station.

- `kit/kit.glb`: 91 variants x 3 levels = 273 pieces. `kit/zone_kit_test.glb`: a small room of 32 placed copies, with floors, a ramp, a start, a link, a moving box, a sliding door and a clamp, to try the loader on.
- The Blender library and its scripts stay with the modeler; ask for other sizes or variants and they are exported from there.

## For the code side
- **Axes:** Blender's exporter as it is, +Y up on, scene property `up` = `"Y"`. Nothing was done to the axes and no faces were turned.
- **Names:** objects are `<part>__<variant>__L<detail>` as in the brief. Their **meshes** carry the same name with `kit_` in front, because the reader swaps a zone's piece for `kit.glb`'s by the mesh's name.
- **Placed copies** in the test room are plain copies sharing one mesh (level 2), not `kit:` empties: the reader does not look for those yet.
- **Read with the repo's own tools:** `glb-manifest.mjs --dry` gives no complaints, all 273 pieces are known as kit, all 19 kinds in the room find their match, `glb-pack.mjs` takes both. Not tried in the running game.
- `lamp_<color>_<n>` empties hang on the near level of each light. One pipe in the room is stretched 5 % on purpose.
- The moving box shows the properties agreed on: `move_axis`, `move_from`, `move_to`, `move_kind` ("slide" or "rotate"), `travel`. Moving kit pieces (door leaves, clamp jaws, the dish and its head) carry the same, in Blender's axes, and `sits_at`: where their hinge sits on the piece that holds them.
- **Name a placed door frame without `door_`** (the test room has `entry_frame`): the reader takes every `door_*` object for a moving leaf. The leaf itself is `door_<zone>_<n>`.
- **Doors slide into the wall.** Leave a pocket as wide as the leaf beside the opening, .13 m thick. A double door is one leaf piece used twice, the second turned 180 degrees about Z. The round hatch is one blade used eight times, 45 degrees apart about Y, the first at 22.5; its housing holds the open blades, so it needs no pocket; the housing is a square with cut corners.
- **Glass doors** (`door_glass_*`, for labs and offices) use one more material, `glass_clear` (16 % seen), beside the tinted `glass` of the windows. Draw it see-through, after the solid things.
- **Damaged hull panels** come in three kinds (a corner peeled, a side torn loose, burst along the middle), besides plates that are gone; panels side by side never get the same one. All are pulled from the same side, +X; turn the piece to change it. `Seed` deals them out again.
- **Dishes:** panels on a steel shell up close; at mid and far level the panels are only two tones of paint.
- **Panels, lights and small machinery** have their back on z = 0 and face +Z; turn them to stand on a wall. Curved hull panels are open at the back.
- **Clamps:** two jaws on a base, the second turned 180 degrees about Z. A pad's edge: 8 m pieces along each side (stretched to fit), a corner piece at each of the eight bends.

## Sliders
Every part also has `detail` (0 far, 1 mid, 2 near). Origin at the attach point, +X along the part. The pipe and the railing take a curve, or run straight.

| Part | Sliders |
|---|---|
| Truss | Length, Width, Section (Square, Triangle), Bracing (X, N, K), Bracing Spacing, Chord, Brace, End Plates |
| Pipe | Length or curve, Radius, Flange Spacing, Support Spacing, Support Height, Valve Count, Elbow Radius, Insulation, Color |
| Railing and walkway | Length or curve, Height, Post Spacing, Rails, Toe Board, Floor Width (0: a rail alone), Start Bend, End Bend, Shape (Square, Round) |
| Stairs and ladder | Type, Rise, Run, Width, Step Height, Rails (a ladder's cage), Shape (Square, Round) |
| Hull panels | Length, Width, Panel Size, Seam Width, Seam Depth, Bolt Spacing, Vent Density, Damage, Seed; or a surface to clad, one panel for each of its faces |
| Door and hatch | Leaves (Single, Double, Iris), Width, Height, Frame Depth, Style (Solid, Glass), Warning Stripes, Window, Open, Piece (Whole, Frame, Leaf) |
| Pad edge and clamps | Piece (Edge, Corner, Clamp, Clamp Base, Clamp Jaw, Whole Pad), Pad Class (S 66 x 55, M 150 x 90, L 213 x 128 m), Length, Light Ring, Clamp Count, Clamp Open |
| Antenna | Type (Dish, Whips), Dish Diameter, Mast Height, Strut Count, Elevation, Piece (Whole, Mast, Head, Dish) |
| Small machinery | Type (Mixed, Boxes, Conduits, Tanks), Length, Width, Density, Scale Min, Scale Max, Base Plate, Seed |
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
| `hull_plain__4x3m` | 844 | 108 | 12 |
| `hull_vents__4x3m` | 1,332 | 204 | 12 |
| `hull_damaged__4x3m` | 1,212 | 184 | 12 |
| `hull_small__2x2m` | 796 | 156 | 12 |
| `hull_curved_r10__4m` | 612 | 108 | 18 |
| `door_single_shut__1m25` | 1,280 | 216 | 56 |
| `door_single_frame__1m25` | 828 | 132 | 44 |
| `door_single_leaf__1m25` | 452 | 84 | 12 |
| `door_double_shut__2m5` | 1,904 | 280 | 68 |
| `door_double_frame__2m5` | 1,000 | 112 | 44 |
| `door_double_leaf__2m5` | 452 | 84 | 12 |
| `door_cargo_shut__4m` | 1,952 | 280 | 68 |
| `door_cargo_frame__4m` | 1,000 | 112 | 44 |
| `door_cargo_leaf__4m` | 476 | 84 | 12 |
| `door_glass_single_shut__1m25` | 868 | 216 | 56 |
| `door_glass_single_frame__1m25` | 636 | 132 | 44 |
| `door_glass_single_leaf__1m25` | 232 | 84 | 12 |
| `door_glass_double_shut__2m5` | 1,072 | 264 | 68 |
| `door_glass_double_frame__2m5` | 616 | 112 | 44 |
| `door_glass_double_leaf__2m5` | 228 | 76 | 12 |
| `door_iris_shut__1m5` | 1,984 | 672 | 12 |
| `door_iris_frame__1m5` | 1,760 | 512 | 48 |
| `door_iris_leaf__1m5` | 28 | 20 | 8 |
| `padedge_lit__8m` | 668 | 184 | 16 |
| `padedge_plain__4m` | 252 | 64 | 16 |
| `padedge_corner__1m` | 84 | 66 | 26 |
| `clamp_shut__s` | 804 | 396 | 36 |
| `clamp_base__s` | 532 | 228 | 12 |
| `clamp_jaw__s` | 136 | 84 | 12 |
| `clamp_shut__m` | 804 | 396 | 36 |
| `clamp_base__m` | 532 | 228 | 12 |
| `clamp_jaw__m` | 136 | 84 | 12 |
| `clamp_shut__l` | 804 | 396 | 36 |
| `clamp_base__l` | 532 | 228 | 12 |
| `clamp_jaw__l` | 136 | 84 | 12 |
| `antenna_dish_d1__2m` | 1,924 | 372 | 36 |
| `antenna_dish_d2__3m` | 1,924 | 372 | 36 |
| `antenna_dish_d4__5m` | 1,924 | 372 | 36 |
| `antenna_part_mast_d4__5m` | 572 | 112 | 16 |
| `antenna_part_head_d4__5m` | 168 | 80 | 68 |
| `antenna_part_dish_d4__5m` | 1,184 | 180 | 20 |
| `antenna_whips__4m` | 908 | 256 | 24 |
| `antenna_whips__8m` | 1,020 | 280 | 24 |
| `greeble_mix_a__1m` | 988 | 336 | 36 |
| `greeble_mix_b__1m` | 1,364 | 432 | 36 |
| `greeble_mix_c__1m` | 948 | 312 | 36 |
| `greeble_mix_d__2m` | 1,788 | 580 | 48 |
| `greeble_boxes__1m` | 492 | 208 | 24 |
| `greeble_tanks__1m` | 860 | 292 | 24 |
| `greeble_conduits__1m` | 820 | 480 | 36 |

A little over the 2,000 of the brief: `truss_square_x__8m` (2,160), `truss_square_x_w05__4m` (2,160). Stairs, ladders, railings and clamps keep more than a quarter at mid level; a few far levels are a little over 50.

Cut corners of the pads (4, 8 and 15 m): only the large one is measured from the station, the other two are an assumption.

Nothing in the game reads these files yet.
