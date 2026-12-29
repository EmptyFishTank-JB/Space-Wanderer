# The .glb loader: big Blender exports on the card

Sagan Spire is being modeled in Blender at a very high detail (the master is about 63 million triangles) and will come to the game as a folder of `.glb`
files, cut into levels of detail outside and zones inside, as [`assets/stations/SPIRE_HANDOVER.md`](../../assets/stations/SPIRE_HANDOVER.md) asks. This is the
game's side, built before the export arrives: a glTF 2.0 binary reader of our own, a worker that parses and bakes off the main thread, the card's models
pass drawing the result in the game's pixel style, the exterior's levels crossfaded, the interior's zones streamed by where you are, and walking on the
zones' collision stand-ins. Nothing is wired into the spire yet: the hook is there (`src/flight/aerostat.js` `AERO_KINDS[kind].glb`, null today).

Built 2026-12-29 on SwiftShader; untested on a real card. The `--realgpu` commands are at the end.

## What it reads

`src/models/glb/gltf.js` reads, with no library:

- the container (header, JSON chunk, BIN chunk); `data:` URIs; an external `.bin` is refused (export one `.glb`);
- accessors of every component type, normalized or not, strided or packed, sparse; **KHR_mesh_quantization** (positions as SHORT or BYTE, the node's
  transform scaling them back);
- **EXT_meshopt_compression** / KHR_meshopt_compression, through meshoptimizer's own decoder, vendored (`src/vendor/meshopt/`, MIT, 29 KB, WebAssembly
  inside the file, loaded only when a file uses it);
- triangles, strips and fans (points and lines are skipped and counted); the node hierarchy (matrix or TRS); **EXT_mesh_gpu_instancing**, and a mesh used by
  several nodes (Blender's linked duplicates);
- materials: `baseColorFactor`, `emissiveFactor` times `KHR_materials_emissive_strength`, metallic, roughness, `doubleSided`, `alphaMode`,
  `KHR_materials_unlit`; `COLOR_0` (Blender's color attribute: wear painted as color areas) tints a face;
- `KHR_lights_punctual`, cameras, and every object's `extras` (Blender's custom properties).

**Draco is not read.** `KHR_draco_mesh_compression` is refused with a message: export with compression off, then `node tools/glb-pack.mjs`. Why: Google's
decoder is a few hundred kilobytes of WebAssembly (Apache-2.0) for what meshopt plus quantization does about as small on game data, and meshopt decodes many
times faster, which is what a streamed zone needs. Blender's exporter offers Draco but not meshopt, so the pack step (ours, below) does the compression.

## What the export must contain

Everything in the handover, read as follows:

| In Blender | The game reads it as |
|---|---|
| a mesh object | drawn; merged with the file's other static meshes into chunks |
| a mesh used by several objects (Alt+D, collection instances), or named `kit_*` | a kit piece: stored once, drawn as instances; a `kit_*` mesh in a zone file is swapped for `kit.glb`'s of the same name |
| `door_*`, `*_door_*`, `*_lift`, `*_hatch*`, or the custom property `moving` | a moving part: its own mesh in its own frame, its origin (put it on the hinge) where the game turns or slides it; a part parented to a part rides it |
| an empty | a marker by its name's first word: `land`, `spawn`, `link`, `door`, `npc`, `seat`, `light`, `cam` (anything else: `empty`); its X axis is the way it faces; Blender's `.001` is ignored |
| a light | a `light` marker with its type, color, intensity, range |
| `col_*` | collision, never drawn: `col_floor_*`, `col_ramp_*` (or `col_stair_*`) are walked on (their faces), `col_door_*` is passable while its door is open, every other `col_*` is a solid box (its mesh's bounds, turned and sized by the object) |
| a material | its base color (sRGB bytes, as the game writes colors), `kind` from it: emissive over 2% glows (`lamp`, its hue, brightened by the float frame past 1), `BLEND` with alpha under 0.95 or a name with `glass`, `canopy`, `visor` is `glass`, `doubleSided` is lit from either side and never culled; the custom property `kind` (`ext`, `lamp`, `glass`) overrides |

The folder: `exterior_near.glb`, `exterior_mid.glb`, `exterior_far.glb`, `zone_<name>.glb` (one per zone), `kit.glb`, optionally `markers.glb`, and a
`manifest.json` made by `node tools/glb-manifest.mjs <folder>`. Zone names may hold underscores (`zone_pad_1`); a `link_<A>_<B>` empty is split where both
halves are zones (`link_pad_1_corridor_a`), and `outside` is the exterior (`link_hangar_1_outside`, a hatch). A doorway may be named from both sides;
it is kept once. A `door_*` (empty or part) within 4 m of a link is that doorway's door.

### Axes

Meters, **+X fore, +Y starboard, +Z up** (the handover, 1). The game's frame is Blender's turned over in Y (`game = (bx, -by, bz)`, as `tools/blender/hdlib.py`
has it), so:

- a file exported with **+Y up on** (Blender's default, glTF's rule): `game = (X, Z, Y)`;
- **+Y up off**: the file is Blender's own axes, `game = (X, -Y, Z)`;
- `game`: already the game's.

Which one: `manifest.json`'s `"up"` (or the loader's `up` option), else the file's own word, the **scene's custom property `up` = `"Z"` or `"Y"`** (please
set it on the scene when exporting), else +Y (glTF's rule). `"yawDeg"` turns a model whose fore was built on another axis. Both turnovers are mirrors, so
a face's outward normal is the axes matrix times the file's own counterclockwise cross product; a mirrored object (a negative scale) keeps its faces outward
(glTF's winding rule), tested.

## How it is drawn

A set is a model in the scene, `{ mesh: 'glb', glb: <GlbSet>, p, f, r, u }` (or an aerostat kind whose `AERO_KINDS` entry names a manifest), drawn in the
card's models pass (`src/flight/gpu-models.js` `planScene`) as instances of the plain model kind: **the same lighting as every ship** (the star, the ambient,
planetshine, a giant's air per pixel (AIRLIGHT), its lightning, a world's shadow, the float frame's glow on emissive faces), the same depth rules, in the same
one pass. Inside a zone the faces are lit as the drum's hangar is (`GLB_INTERIOR`: an even light and a light from above, no star or planetshine through the
walls); the zone's lamps glow as ever. The processor draws nothing of a set (new visual work is the card's: `docs/DECISIONS.md` 2026-12-22).

The models pass keeps a 44-float record per polygon (260 bytes a triangle with its vertices). A `.glb`'s faces are flat and untextured, so they use one
record per material and chunk (`F_GLB`, `src/models/glb/record.js`): each vertex carries its face's normal (octahedral) and its plane's offset, and the
vertex shader reads them from there (one line in `gpu-models-glsl.js`). **84 bytes a triangle on the card**, no change for any other model.

The baker (`bake.js`, in the worker) merges a file's static meshes into one soup and cuts it into **chunks of at most 16,384 triangles** by a median split,
each about its own middle (float32 holds it to a fraction of a millimeter; its sphere is tight). Every chunk and every kit instance is culled on the
processor before it is handed over: behind the eye, off the picture, **under 0.3 of a pixel** (sub-pixel detail is never drawn), or outside the doorway
it is seen through. A chunk or kit piece placed by a transform is the same mesh with another instance (`subInstance`: the eye, the view's rows and the light
taken into its frame; tested to project every point where its parent would).

### Budgets

| | default | where |
|---|---|---|
| first uploads in a frame | 4 MB, about three chunks (one chunk always goes) | `GLB_BUDGET.uploadBytes`; `?budget=MB` on the dev page |
| zones kept on the card | 256 MB (their chunks; the processor keeps a copy for a lost card) | `GLB_BUDGET.zoneBytes`, or the set's `budget.zoneBytes`; `?zonemb=` |
| smallest drawn | 0.3 px | `GLB_BUDGET.minPx` |
| files loading at once | 2 | `GLB_BUDGET.loads` |
| chunk size | 16,384 triangles (about 1.4 MB) | `BAKE.chunkTris` |

Nothing is read back: the uploads are `bufferData` and `texSubImage2D` calls planned by the frame (the levels either side of the one on show, and the
zones round you, are sent ahead within what is left of the budget), and the count of the frame's readbacks stays at zero (measured below).

## Levels of detail outside

`lod.js`: the owner's rule (`docs/DECISIONS.md`: "No visible LOD popping"). The level is chosen by the set's size in the picture at the actual render
scale: the handover's switch distances (2 km and 15 km, `manifest.json` `lodM`) are turned into sizes at the reference lens, so a bigger render scale or a
narrower lens switches farther out. In a band of 25% round each threshold the two levels are crossfaded by the models pass's own 4 x 4 screen door
(`I.dither`); a size moving by less than 4% keeps the last choice. A level that is not on the card yet is never switched to: the one on show stays,
then the new one fades in over 0.6 s by the same dither, so a late file or a jump of the eye never pops.

## Zones inside

`zones.js` decides, `view.js` acts:

- **where you are:** the zone whose box holds the eye (the smallest where boxes overlap), else the nearest within 6 m, else `outside`;
- **loaded:** the zone you are in and its neighbors (by `link_` markers), sent to the card ahead; from outside, a zone whose doorway to the outside is within
  250 m;
- **drawn:** from your zone, through each doorway whose box on the screen is in view, overlaps the box it is seen through and whose door is open, up to
  three rooms on; a zone's chunks are culled to the doorway's box; the exterior is drawn from inside only through a doorway to `outside`;
- **dropped:** past the zone budget, the zones not wanted, farthest by links first, then least recently seen; their card copies are let go at the next frame.

Doors: `set.setDoor(name, open)` (a shut door hides the room beyond and its `col_door_*` blocks); moving parts: `set.pose(name, { R, t })` about their own
origins, a child riding its parent.

## Walking

`src/walk/glb-walk.js` `GlbWalker` walks the loaded zones' collision (`set.collision()`, `collide.js`): the feet on the highest `col_floor_*` / `col_ramp_*`
face within a 0.42 m step, down drops of up to a meter, the body (0.28 m radius, 1.8 m) pushed sideways out of the solids, never off an edge with no floor.
Its place is in the set's frame, as the Trailglass Beetle's cabin walk is in the rover's (`src/flight/roverwalk.js`). `pushSphere` keeps a ship's sphere out
of the solids, for the exterior's collision when the spire is wired.

## Tools

- `node tools/glb-export.mjs [drum] [ship] [stress]`: the test content into `exports/glb-test/` (kept out of git): the drum station's outside
  (`assets/stations/drum/geometry*.json`) as three exterior levels, a hand-coded ship, and a synthetic spire (below). `--plain` writes no compression.
- `node tools/glb-pack.mjs <file.glb | folder>`: quantize and meshopt-compress a Blender export (a moving part's mesh is not quantized, its origin must stay
  on its hinge), keeping names, transforms, custom properties, lights, instancing and the scene's `up`.
- `node tools/glb-manifest.mjs <folder> [--up y|z] [--lod 2000,15000] [--dry]`: read the folder as the game does, check it against the handover (budgets,
  missing spawns, links naming no zones, zones with no floor, mixed up axes) and write `manifest.json`.
- `dev/glb-viewer.html?set=stress&scene=space|mavis`: fly round a set (WASD, Q/E, arrows or mouse drag, Shift), walk its zones (G), the views (1-6), the
  doors (O), lightning (L, in Mavis's air); the panel shows the zone, what is loaded and on show, the level, the uploads.
- `node tools/glb-shots.mjs [--set stress] [--scene space|mavis] [--quick] [--realgpu]`: the fly-in and walk measured frame by frame, the readbacks counted,
  the shots, the load log and the memory, into `docs/engine/glb-loader/`.

## The test content and what it measured

All on **SwiftShader** (the processor emulating a card: its frame times are not a real card's), render scale 1 (320 x 180), the one GPU frame,
`node tools/glb-shots.mjs` (numbers and shots in `docs/engine/glb-loader/`).

**The stress set** (`tools/glb-export.mjs stress`, 12.3 MB of files, quantized and meshopt-compressed): an exterior in three levels (1,386,680 / 37,994 /
3,630 triangles: the near level over four times the handover's budget on purpose), four zones (hangar 452,528 triangles drawn, two corridors 302,320 each,
a hall 604,878; about 300,000 stored in each, the rest kit), 5,164 kit instances in the zones (EXT_mesh_gpu_instancing and linked duplicates), 3,153
`col_*`, 4 links with doors, spawns, lights. About 3.0 million triangles drawn, 2.2 million stored.

| file | on disk | fetch | parse | bake (worker) | on the card |
|---|---|---|---|---|---|
| exterior_far | 0.04 MB | 15 ms | 43 ms | 41 ms | 0.3 MB |
| exterior_mid | 0.19 MB | 16 ms | 88 ms | 198 ms | 3.1 MB |
| exterior_near (1.39 M triangles) | 5.71 MB | 98 ms | 131 ms | 1,441 ms | 113 MB |
| zone_hangar_1 | 2.07 MB | 18 ms | 100 ms | 356 ms | 24.6 MB |
| zone_corridor_a | 0.82 MB | 15 ms | 34 ms | 186 ms | 24.4 MB |
| zone_hall | 2.69 MB | 20 ms | 118 ms | 412 ms | 24.6 MB |

(All in the worker: the frames pay only the uploads. The first file's parse includes the worker's start.)

**The stream** (a fly-in of 241 frames from 18 radii out to the hangar's hatch, then a walk of 420 frames through the hangar, both corridors and into
the hall, the eye moved every frame):

| | defaults (4 MB a frame, 256 MB of zones) | tight (`--budget 2 --zonemb 60`) |
|---|---|---|
| frames uploading (fly / walk) | 49 / 14 | 99 / 32 |
| most sent in a frame | 3.82 MB | 1.86 MB |
| the uploads' time in a frame, at most (fly / walk) | 6.2 / 1.2 ms | 4.4 / 3.2 ms |
| upload cost | 0.24 to 0.64 ms a MB | 0.32 to 0.44 ms a MB |
| zones kept at most | 97.9 MB (all four) | 73.3 MB (the three wanted are never dropped), 7 drops |
| readbacks in 20 frames, no waiting | **0** | **0** |
| most triangles in a frame / instances / draws | 1.79 M / 2,456 / 165 | the same |

The frames that uploaded were no slower than their neighbors (the largest, 3.82 MB, in 0.8 to 2.7 ms, in frames of 240 to 390 ms that are SwiftShader
rasterizing up to 1.8 million triangles): on SwiftShader the uploads are lost in the raster, so the stall measure is the uploads' own time, at most a few
milliseconds a frame. On a real card the frame is the question: see below.

**The processor's side a frame** (Node, the stress set, `set.items` and the pass's packing of what it hands over): the hall, 1,765 chunks and kit pieces
handed over, 0.9 ms plus 0.5 ms of packing (it was 3.6 plus 1.0 before child instances were made one shape and their middles kept); the hangar with its
doorway to the corridor, 624, 0.7 ms plus 1.3 ms; from outside, a level of a few chunks, under 0.1 ms.

**The drum station** from `.glb` (its three levels, 26,670 / 13,251 / 2,513 triangles, 0.6 MB of files) and **a ship** (the Courser's hand-coded
mesh, 246 triangles): drawn as the game draws them, the crossfade between the drum's levels by size (`drum-space-*.png`, `ship-space-*.png`). In
**Mavis 1102's air** where Sagan Spire floats (`--scene mavis`), the set is hazed and lit by the giant's air like the ships round it (`stress-mavis-*.png`).

Shots, `stress-space-*`: `far` (the far level crossfading in), `mid`, `crossfade` (near and mid at 47/53), `near`, `pad`, `deck`, `hangar`, `corridor`
(through two doorways), `hall`, `door-shut` (the corridor beyond hidden), `door-open` (a door slid by `set.pose`).

## On the real card

```
node tools/glb-export.mjs
node tools/glb-shots.mjs --realgpu
node tools/glb-shots.mjs --realgpu --scene mavis --quick
node tools/glb-shots.mjs --realgpu --set drum --quick
node tools/glb-shots.mjs --realgpu --budget 3 --zonemb 64      (a tighter stream: more frames uploading, zones dropped)
```

What to look at: the fly-in's and the walk's `msMax` against the median (an upload stall shows as a spike on the frames listed under "largest upload
frames"), `readbacks: 0`, and the shots (`docs/engine/glb-loader/*-realgpu-*.png`): no level popping in the fly-in, the rooms seen through their doorways.

## Wiring the spire, when the export arrives

1. Put the files in `assets/stations/sagan-spire/`, run `node tools/glb-pack.mjs assets/stations/sagan-spire` (if exported uncompressed) and
   `node tools/glb-manifest.mjs assets/stations/sagan-spire --name sagan-spire`, and read its warnings.
2. Look at it: `dev/glb-viewer.html?dir=assets/stations/sagan-spire` (fly with WASD, walk with G).
3. Set `AERO_KINDS.spire.glb = 'assets/stations/sagan-spire/manifest.json'` (`src/flight/aerostat.js`). The card draws the set from then on; the processor
   and the system map keep the procedural mesh.
   Add `'assets/stations/sagan-spire/'` to the lazily fetched assets in `electron/build-files.mjs`, so a packaged build carries the files.
4. Then, one at a time: the pads from the `land_N` markers (`AERO_KINDS.spire.pads`), contact and docking from `pushSphere` and the exterior's `col_*`,
   the walk from the hangar (`spawn_*`) through the zones in place of the promenade, the lifts and hatches posed by the game's timing (`set.pose`), the
   shops and people at the `npc_*` and `seat_*` markers, the lights from `light_*`.

## Open

- Not tried on a real card, in play, or with a real Blender export (the reader is tested against our own writer and the spec, not yet against Blender's
  exporter output).
- The interior light is one model for every zone (`GLB_INTERIOR`); the `light_*` markers are read but light nothing yet.
- A zone is drawn whole once its chunks are on the card; the zone you spawn into appears chunk by chunk within the upload budget.
- The exterior's own collision for ships (`pushSphere`) is ready but not wired (the spire still uses its own contact).
- Smooth shading (vertex normals) is not used: every face is flat, as the pixel style draws hard surfaces; textures are not read (the handover asks for
  plain colors).
- Indexed geometry would halve the card's bytes again (a provoking-vertex layout): not needed at the handover's budgets.

## Vendored code

`src/vendor/meshopt/meshopt_decoder.mjs` and `tools/vendor/meshopt/meshopt_encoder.mjs` (the tools only) are meshoptimizer 1.3.0 (npm `meshoptimizer@1.3.0`),
by Arseny Kapoulkine, MIT License (each folder's `LICENSE.md`), unmodified (the encoder renamed `.js` to `.mjs`). SHA-256: decoder
`10b313edaa0e322b0c1b46443f6c8b186b42139fe1eca189d50c09511d0ebedc`, encoder `22c128be3e22b187e2d2661882fc62f51e995f409c0fe14c9f6358cfbaff1611`.

## Files

- `src/models/glb/`: `gltf.js` (the reader), `axes.js`, `bake.js` (nodes to chunks, instances, parts, markers, collision), `record.js` (the pass's record),
  `asset.js` (bytes to an asset), `worker.js`, `load.js` (the worker, or this thread), `lod.js`, `zones.js`, `collide.js`, `manifest.js`, `view.js`
  (`GlbSet`: streaming and drawing).
- `src/walk/glb-walk.js`; `src/vendor/meshopt/`.
- Shared files touched (a few lines each): `src/flight/gpu-models.js` (`FLAG.GLB`, the set's hook in `planScene`, its reach in `modelInstance`, the
  plan's preloads), `gpu-models-glsl.js` (one line), `gpu-models-draw.js` (one line: the preloads sent), `render.js` (one line: the processor draws no set),
  `render-post.js` (one token: a plan with a set is always the card's), `aerostat.js` (the `glb` hook).
- Tools: `tools/glb-write.mjs`, `glb-export.mjs`, `glb-pack.mjs`, `glb-manifest.mjs`, `glb-shots.mjs`, `tools/vendor/meshopt/`; `dev/glb-viewer.html`, `.js`.
- Tests: `tests/glb-parse`, `glb-axes`, `glb-markers`, `glb-record`, `glb-lod`, `glb-zones`, `glb-stream`, `glb-collide`, `glb-pack` (`.test.mjs`), with
  `tests/glb-fixtures.mjs`.
