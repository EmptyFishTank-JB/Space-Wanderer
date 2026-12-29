# Sagan Spire: handover for the Blender session

Sagan Spire floats in the air of Mavis 1102, a gas giant. It is the most detailed place in the game: an aerostat city with
landing pads, hangars under them, and the walk from the ship to the concourse with its shops, markets and recreation areas.
This note says how to build and export it so the game can draw it at 60 frames a second on the owner's RTX 3060 Ti.

The game's picture is **320 x 180 pixels** (about 58,000 pixels), drawn in a pixel-art style that reads shapes and flat color,
not fine surface detail. Detail far below a pixel is never seen but still costs the card, so the export is split into
**levels of detail** for the outside and **zones** for the inside. The full-detail `.blend` stays the master; the game gets
versions made from it.

## 1. Units, axes, origin

- **Meters.** One Blender unit = 1 m.
- **Axes: +X fore, +Y starboard (right), +Z up.** (Blender's default is +Y forward and +Z up: rotate or set the export axes so
  the game's fore is +X. Say in your notes which way you exported.)
- **Origin:** on the spire's center line, at the level of the pad decks.
- Note these sizes in your notes: the overall height, the lifting envelope's width, each pad's diameter and its height above
  the origin.

## 2. Pads, hangars and ship sizes

The game's ships come in three pad classes (`src/flight/world3d.js PAD_SIZES`), length x width of the footprint, with a few
meters to spare each way:

| class | pad footprint (m) |
|---|---|
| small (S) | 40 x 30 |
| medium (M) | 80 x 60 |
| large (L) | 170 x 127.5 |

- Say which class each pad (and its hangar) is for. A pad must take the whole footprint; a hangar must take the ship plus room
  to walk round it.
- Each pad lowers into a hangar under it (a lift). Model the lift platform, the hatch leaves and the hangar room as separate
  objects (see 4). The lift and hatch timing is the game's; just model them at rest, open and closed positions noted.
- Number the pads `pad_1`, `pad_2`, ... counterclockwise seen from above, starting fore-right, and paint the same numbers on them.

## 3. Budgets: levels of detail outside, zones inside

These are triangle counts **after** every modifier is applied (subdivision, bevels, arrays, mirrors). Viewport counts with
subdivision on are often 10 to 50 times the real mesh, so check with modifiers applied.

### The outside (seen while flying), three levels, swapped by distance

| level | used from | triangles | notes |
|---|---|---|---|
| `exterior_far` | past ~15 km | 2,000 - 5,000 | the silhouette: envelope, cables as a few lines, tower, deck ring, pads as discs |
| `exterior_mid` | ~2 - 15 km | 30,000 - 50,000 | main shapes, pads with markings as color, no small parts |
| `exterior_near` | under ~2 km (around the pads) | 150,000 - 300,000 | the detail you fly past; still no sub-pixel bevels or screws |

Each level is the whole outside on its own (not added to the others). The game crossfades between them.

### The inside (walked), split into zones

Each zone is one export, loaded when you're in it or next to it, and drawn only then. Doors, walls and corners between zones
hide the rest. A sensible split:

- `zone_pad_N` / `zone_hangar_N`: each pad's lift and the hangar room under it (one per pad, or one shared design repeated).
- `zone_corridor_*`: the walk from the hangar to the concourse (split long runs at doors or turns).
- `zone_concourse_*`: the concourse, split by area (e.g. market hall, shops ring, recreation, viewing gallery).

**Budget per zone: up to about 300,000 triangles.** Two or three zones are drawn at once.

### Repeated parts: model once, place many times

Railings, lights, seats, tables, shop fittings, crates, tanks, signs, plants, pipes: model each **once** as its own object
and place copies as **linked duplicates** (Alt+D) or collection instances. They count once in memory, however many there are.
Keep a list of these "kit pieces" with names (`kit_railing_2m`, `kit_light_wall`, ...).

### What to leave out

- Bevels, screws, rivets, panel seams, cable twists and anything smaller than about 5 cm inside or 50 cm outside: these vanish
  at 320 x 180. Put them in color instead (a darker line, a stripe), or leave them out.
- Faces nobody can see (insides of solid parts, backs against walls).

## 4. Names (objects, collections, empties)

Name things by what they are, so the game can find them:

- Collections: `EXTERIOR_FAR`, `EXTERIOR_MID`, `EXTERIOR_NEAR`, `ZONE_<name>` (one per zone), `KIT` (the kit pieces' originals).
- Outside parts: `envelope`, `cables`, `tower`, `deck`, `promenade`, `arm_1` ..., `pad_1` ..., `tank_*`, `intake`.
- Moving parts, each its own object **with its origin on its hinge or axis**: `pad_1_lift`, `pad_1_hatch_L`, `pad_1_hatch_R`,
  doors (`door_<zone>_<n>`), anything that turns or slides.
- **Empties** (markers, no geometry), where the game needs a spot:
  - `land_1` ... at each pad's touchdown center, its X axis pointing the way a ship should face.
  - `spawn_<zone>`: where a walker appears in a zone; `link_<zoneA>_<zoneB>` at each doorway between zones.
  - `door_*` for walk-through doors; `npc_*` spots where people stand or work (shopkeepers, bar staff); `seat_*` where they sit.
  - `light_*` for lamps, or real Blender lights (point, spot, area): give each a color and strength.
  - `cam_*` for any views you'd like the game to use (a hangar shot, a concourse overview).

## 5. Collision (what you can't walk or fly through)

- Add simple stand-in shapes for everything solid, named `col_*`: boxes, cylinders, a sphere or capsule for the envelope,
  flat slabs for floors, boxes for walls. Keep them simple (tens of faces each). The game keeps ships and walkers out of
  these, never the detailed mesh.
- Inside, walkable floors as `col_floor_*`, stairs and ramps as `col_ramp_*`.
- Cables can be left out of collision.

## 6. Materials and color

- A small set of named materials with **plain colors** (base color), plus `emissive` for anything that glows (windows,
  signs, lights, pad lamps). Roughness and metallic are fine to set; they're read where the game can use them.
- Worn and dirty paint can't be carried over as textures yet: if wear matters, show it as color areas in the mesh.
- Keep the palette fairly small (dozens of materials, not hundreds), and reuse the same material across zones.

## 7. Export

Keep the `.blend` as the master. For the game, export **one file per piece**:

- Format: **glTF binary (`.glb`)**, Blender's built-in exporter, with:
  - +Y up off (keep +Z up; or note what you chose), apply modifiers on, custom properties on (for notes on objects);
  - "Use GPU instancing" on (so linked duplicates stay instances), compression (Draco or meshopt) on if offered.
- Files: `exterior_far.glb`, `exterior_mid.glb`, `exterior_near.glb`, `zone_<name>.glb` for each zone, `kit.glb` for the kit
  pieces, and `markers.glb` (or the empties inside each zone file).
- Put them in a folder `assets/stations/sagan-spire/` with a short `README.md`: sizes, axes, each file's triangle count,
  which pad is which class, the zone list and how the zones connect (A to B through `link_A_B`).

(The game currently reads models as a JSON format, `assets/stations/STATION_DRUM_HANDOVER.md`. That's fine for small pieces,
but at this size `.glb` is far smaller and faster, so the game side will add a `.glb` importer and a zone loader for the
spire. You don't need to produce the JSON.)

The game side is built (`docs/engine/glb-loader.md`: what it reads and how). Three notes from it for the export:
- Set a custom property `up` on the **scene** to `"Z"` if you export with "+Y up" off (or `"Y"` if on), so the files say which they are.
- Blender's exporter offers Draco compression, which the game does not read: export with compression **off**; the game side packs the files
  (`node tools/glb-pack.mjs`: quantization and meshopt, as small and faster to load).
- `node tools/glb-manifest.mjs <folder> --dry` reads the folder as the game does and lists what is over budget or missing (spawns, links, floors).

## 8. A checklist before handing over

- [ ] Triangle counts per file within the budgets above, counted with modifiers applied.
- [ ] Axes and origin as in 1; sizes noted.
- [ ] Pads numbered and classed; hangars fit their class.
- [ ] Moving parts separate, origins on hinges; doors named.
- [ ] Markers placed: `land_N`, `spawn_*`, `link_*`, `door_*`, `npc_*`.
- [ ] Collision shapes for everything solid; floors and ramps marked.
- [ ] Kit pieces instanced, not copied.
- [ ] Files exported as `.glb`, with a README listing them.

Questions the game side will want answered in the README: how many pads and of which classes, where the boarding paths run
from each hangar to the concourse, which shops and areas there are (for the game to give them services), and any part of the
spire meant to move (a rotating section, elevators, trams).
