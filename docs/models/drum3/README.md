# The drum's hull, in detail (drum3)

The detail pass on the approved shape (the 1800 m chamfered cube, apothem 900, side 745.6, rim chamfer 372.8; collision and gameplay numbers unchanged). Built by
`tools/blender/drumhull.py` (the geometry), `drumdecals.py` (the stencils), `models/drum.py` (the config) and the hd pipeline (`hdlib.py`: edge-wear flag, LODs baked
from LOD 0); run `node tools/model-build.mjs drum` with bpy 5.3.1 (about 6 minutes: the occlusion bake at 4096 is most of it).
**Concept files followed:** `assets/concepts/ships/station-orbital-drum-001.webp` to `-004.webp`.

## Pictures

*Blender* (Cycles, from the built `drum.glb` with its baked atlas; full size and through the game's palette and dither at 320 x 180, x4, `*-px.png`; `tools/blender/drum_render.py --glb ... --what detail`):

| | |
|---|---|
| `d-hull-side` | the hull from 2.7 km: framing, the rim, the front plate |
| `d-front-300` | 300 m out along the front: the slot, its frame and lenses, the rings, the buttresses |
| `d-side-100` | a close pass 100 m off the +Y side, the stencil |
| `d-name` | the name and number stenciled, the plates' numbers, window rows, the seams with their conduits |
| `d-corner` | the rim at a corner: girders in blocks, the node with its RCS block, a buttress, the panel rings |
| `d-girder` | a hip girder close up |
| `d-slot` | the slot's frame, lamp pockets and hazard stripes |
| `d-back`, `d-back-close` | the back plate: engines, heat exchangers, trusses and gantries, the service port |
| `lod1-*`, `lod2-*` | the same cameras through LOD 1 and LOD 2 (baked from LOD 0) |

*In the game* (`tools/drum3-shots.mjs`, the card at 320 x 180 upscaled): `ingame/` is the new hull, `before/` the drum2 hull from the same cameras
(`--root` a tree at the commit before, c4fcda5): `approach-10km`, `approach-3km`, `approach-1km`, `front-300m`, `side-100m`, `hull-side`, `hull-back`, `corner`;
`ingame/lod-x-*.png` are frames of the crossfade, and `lod-flyaway.json` is the measure.

## Numbers

**The LOD fly-away** (a fly-away from 12 km to 1.8 km down the axis, 40 frames; the drum's pixels against the finest LOD's picture, of 255; `lod-flyaway.json`, chart `lod-flyaway.svg`):

| | the most it differs from the finest picture | the biggest step between two frames |
|---|---|---|
| drum3 crossfade (the game) | 10.58 | **1.54** (at 4115 m) |
| drum3 hard switch, same sizes | 13.87 | **10.13** (at 4762 m) |
| drum3 hard switch, the old sizes (120 and 24 px) | 19.24 | **14.15** (at 3388 m) |
| drum2 crossfade (before) | 17.58 | **10.84** (at 6694 m) |
| drum2 hard switch, same sizes (before) | 20.04 | **12.93** (at 6073 m) |

The crossfade's step is under the Courser's 2.9: LOD 1 and 2 carry LOD 0's color (baked), their silhouette is the same forms, and the hangar no longer drops out at 7 km.


| | drum2 | drum3 |
|---|---|---|
| hull triangles LOD 0 / 1 / 2 | 33,506 / 10,318 / 738 | 141,844 / 14,504 / 626 |
| atlases | 2048 / 1024 / 256 | 4096 / 1024 / 256 (texM 1.71 / 6.2 / 21 m) |
| module `src/models/hd/drum.js` | 9.9 MB | 35.6 MB (base64 of the arrays and the 4096 atlas as palette indexes) |
| card: polygons in the models table for the hull + hangar | about 65k | about 174k (176 bytes each: 31 MB) |
| card: models atlas | 4096 square, 64 MB | 8192 square, 256 MB |
| hangar drawn to | 7 km | 16 km (no drop-out in the fly-away) |

The cost on a real card was not measured here (the evidence was made with a software card): the vertex work is 174k triangles at the closest LODs and falls to 14.5k at 90 px
of the drum's diameter.

## The mirror fix (2026-12-21)

On the real Windows build the stenciled name read backwards (NOYCLAH): the station's own frame (`world3d.js stationFrame`, f x r = u) is the **mirror** of a ship's
(r = f x u), so a hull modeled in the game frame (+Y starboard) and drawn through it came out as in a mirror. The geometry's numbers were right (the service port at +Y +Z, green lenses
at +Y) and so was the paint: it was the drawing frame. Ships and the Courser are drawn through the flight's frame (nav lights: green starboard, checked in
`mirror-fix/courser/`), the control tower through the base's (`ortho`), and neither has a handed decal problem; the hangar, the bays and everything the game computes in the station's
frame (pads, lamps, the collision solid) stay as they are, so the hull alone is exported turned over in Y: `tools/blender/hdlib.py` (`CONFIG paint mirror_y`, set in
`models/drum.py`) flips the exported triangles and re-winds them, negates the attach points' Y, and leaves the atlas, the LOD transfer and the glb (kept as the designer sees
it) alone. The slot's lenses are built swapped in `drumhull.py` (`LENS_PLUS`/`LENS_MINUS`) so green stays on +Y with the game's lamps. The name is now down the station's -Y side.

Pictures (`mirror-fix/before`, `mirror-fix/after`; `node tools/drum3-shots.mjs --only name,back-close,slot,front-300m --out DIR`, `--name-y 1` for the old hull): `name` (HALCYON and STN-07 read
left to right; the camera is on -Y, half a spin later so that side is in the sun), `back-close` (the same view as the Blender render `d-back-close.png`: the engine cluster, ring and radiator
banks in the same places), `slot` and `front-300m` (the lamps and lenses unchanged). Test: `tests/drum-handedness.test.mjs` (winding, lens sides vs the game's lamps, attach points on the
hull, the name's L bar on the low-x side of its glyph).
