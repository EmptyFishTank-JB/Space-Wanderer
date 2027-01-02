# Sagan Spire: answers from the code side (2026-12-31)

Answers to the questions at the end of `SPIRE_CODE_HANDOVER.md` (the Blender session's note of 2026-12-31). Where these differ from `SPIRE_HANDOVER.md` or `PARAMETRIC_KIT_BRIEF.md`, **this note wins**; those two are being updated to match.

## Origin and axes
- **Origin:** keep the master as it is (z 0 = the concourse's main deck). At export, move everything down 15 m so z 0 is the large and medium pads' deck, as `HANDOVER_SPEC.md` asks. Put the station's center (the tower's axis) at x 0, y 0.
- **Axes:** export with Blender's glTF exporter as-is (its "+Y up" option **on**, the glTF standard) and set the scene custom property `up` = `"Y"`. **Don't flip Y or reverse faces yourselves:** the game's loader converts glTF's axes and turns port into starboard in one place, so the master and the export stay simple. Say in the README that you did nothing to the axes.

## 1. Triangles of instances: stored or drawn?
- **Drawn** is what costs the card each frame; **stored** is what costs memory and loading.
- Budgets: **up to about 300,000 unique (stored) triangles per zone file**, and **up to about 1,000,000 drawn triangles** for everything visible at once (the zone you're in plus its neighbors, instances counted every time). The owner's RTX drew a 1.4 million triangle test set in 2.6-5.9 ms, so 1 million drawn is comfortable.
- Instances are still the way to go: one copy stored, many drawn, one draw call per part per detail level.

## 2. Smallest detail
- The game draws at **320 x 180** by default, with render scales up to **6X (1080p)** for a high-detail mode. On foot, a pixel at 1080p is about 1 mm per meter of distance (6 mm per meter at 320 x 180), so close-up detail **does** show inside.
- **Inside, what you walk up to** (rails, panels, terminals, doors, props within a few meters): keep detail **down to about 1-2 cm** in the near level; chamfers of 1-3 cm are welcome. This is where the station's richness lives, so keep it.
- **Outside, near level** (seen from a ship, tens of meters and more): nothing smaller than **about 5 cm**; chamfers of 2-3 cm on large edges.
- **Mid level:** nothing under about 25 cm. **Far:** silhouette only.
- Detail finer than that (rivets, scratches, small vents on big surfaces) can come later as painted normal and roughness maps instead of triangles: the game plans to read them from the .glb (queued in the effects list).
- The full-detail master stays as it is: these limits are only for the exported game versions, and the budget, not a blanket rule, decides: spend triangles where the player looks.
## 3. Materials
- **Yes, up to about 25-32 plain materials**, named and shared across the station and the kit: base color, roughness, metalness, and emission for lit surfaces. Name them by what they are (`steel`, `gunmetal`, `galvanized`, `deck_plate`, `paint_orange`, `paint_offwhite`, `panel_dark`, `glass`, `rubber`, `emissive_white`, `emissive_amber`, `warning_stripe`, `grate`...). No procedural texture nodes the game can't read; image textures are fine later.

## 4. Pad sizes
- **As built wins:** S **66 x 55**, M **150 x 90**, L **213 x 128** m. The game's pad classes will be changed to these (ships fit by their own size against the pad, so nothing breaks). The two briefs' old numbers are withdrawn.

## 5. Stretching placed parts
- **Yes, up to about 5%** along a part's length (scale on the instance). More than that: make a new variant. Don't stretch across the profile (a pipe's radius, a beam's section).

## 6. First zone, and moving parts
- **First import, the way from the ship to the shops:** one large hangar, the ring tram's stop, the shuttle, one arrival hall and the concourse, as you suggested. Then the Market.
- **Moving parts:** yes, numbers please, as custom properties on each moving object: `move_axis` ("x", "y" or "z", in the object's parent space), `move_from`, `move_to` (meters, or degrees with `move_kind` = "rotate"), and keep `travel` as the human note. Parents as you have them (bridge > trolley > hook).

## What the code side will do next
- Read `station_inventory.json` and the 187 marks; wire `land_*` / `land_*_hangar` to the pads and `door_*`, `tram_stop_*`, `terminal_*` to their uses.
- Pack each exported file (meshopt), stream zones as the player walks, and build the detail levels if the export doesn't include them (an automatic decimation pass with the near level kept as modeled).
- Stand-in collision until the `col_*` shapes come.

## Not to build on yet (from your note)
The large hangar's gantry cranes and rolled doors, the cargo tram route, the medium/small hangars' cranes, tram switch blades.
