# The Beetle's cab trim renders whole (2026-12-21)

The dash's top trim, seen from the driver's seat, was broken into fragments (`before` pictures). It was the importer, not TerraForge: `tools/beetle-import.mjs` packed the `near` and `inside` levels
without the faces under an area threshold (`KEEP_AREA`: 3e-4 m2 outside, 1.5e-4 m2 inside, 1e-3 m2 wheels), a rule from when the processor drew the model. The export is complete; nothing under `assets/vehicles/trailglass-beetle/` changed.

## The cause

Counted from the export: of the faces the rule dropped, 58 000 outside and 16 000 inside have an edge of 1.5 cm or more, and 11 000 and 4 000 an edge over 3 cm. The trim is made of them: the `shell` and `window_frames` parts'
strips and bevels (`ShellWhite` strips up to 54 cm long and almost no area; `FrameInner`, `FrameDark`, `FramePale` lips 3 to 9 cm long), plus the steering wheel's rim and spokes (`steering_wheel`: 817 of 929 `BrushedAlloy` faces gone,
so the wheel was missing in the pictures). A thin long face has a tiny area but is a line on screen.

The other suspects, checked and cleared: **backface culling** is off in the models pass (`gl.disable(gl.CULL_FACE)`, `src/flight/gpu-models-draw.js`); the **near plane** is 5 cm (`NEAR`), the dash is 60 cm or more from the eye;
**z-fighting** with the glass: the pass keeps the first surface at an equal depth (`iz <= baseIz` is discarded), and the cab glass was among the dropped faces anyway (22 000 small tiles).

## The rule change

First a long-edge rule (keep a face if its longest edge is 1.5 cm or more, glass tiles excluded: 111 000 near faces, 56 000 inside). Then the owner's decision: **draw the Beetle whole on the card, no thinning.**
`KEEP_ALL = true` in the importer: `near` and `inside` hold every face of the export. The area and edge rules stay in `keepFace(..., thin)` for a slower path (the processor renderer) to ask for a thinned copy;
nothing uses it today (the processor renderer reads the same module: not measured, see below). `lod1` and `lod2` are the exports' own levels, unchanged. The Blender bake (`tools/blender/bake_beetle_light.py`) bakes every face too.

## Numbers (`node tools/beetle-cost.mjs`; frame times from `tools/beetle-shots.mjs --measure`, SwiftShader, 2x render scale, whole frame, the models pass is not timed apart)

| | faces near / inside | cockpit view: polygons / triangles / MB | chase view (near): triangles | module | bake module |
|---|---|---|---|---|---|
| before | 59 242 / 39 773 | 97 591 / 258 205 / 38.9 | 158 308 | 8.8 MB | 2.1 MB |
| long edge (intermediate) | 110 857 / 55 871 | 165 284 / 388 207 / 61.8 | 257 791 | 12.0 MB | |
| **whole (now)** | **227 107 / 150 082** | **353 343 / 798 492 / 129.4** | **483 114** | 22.3 MB | 5.5 MB |

Frame time on SwiftShader (median ms, before to now): holo-day-waypoint 167 to 300, holo-day-left20 183 to 317, trim-cabin 183 to 333, trim-close 250 to 400. That is the software card: roughly 1.8x the frame, nearly all of it
in the models pass (triangles 3.1x in the cockpit). The owner's RTX has the headroom; the card's upload is 129 MB in the cockpit (vertex tables and streams): watch it on smaller cards. Walking in the cabin with the door open poses 139 000
dynamic triangles each frame (CPU, 70 000 before): the wheels, springs and hooks are the cost; if that bites, thin only the moving parts (`keepFace(..., true)` for `wheels`).

## Pictures (hologram HUD, 2x render scale, `--scale 4`)

`holo-day-left20-before.png` / `-after.png`: the 20 degrees left view; the trim is one band, the wheel is back. `holo-day-waypoint-*`: ahead from the seat. `trim-cabin-*`: the cabin looking at the dash. `trim-close-*`: the exterior up close
(the cab glass is drawn now: it was 22 000 tiles under the threshold, so the cab was open to the eye; it shows as the glass's dither). `holo-day-left20-1x-after.png`, `trim-cabin-1x-after.png`: the same at 1x render scale.

At 1x the small faces (the dash's vent slots, the wheel's buttons) are a few pixels and read as a fine grain in the still pictures; shimmer in motion was not tested here (no moving capture): check it on the card at 1x while driving.
It is the first thing to look at if the whole model looks noisy. The glass tile dither is steady, being screen-door.

## Rebuild

`node tools/beetle-import.mjs`; then the bake: `bpyenv/bin/python tools/blender/bake_beetle_light.py -- --lod 0 --out DIR` (lod 1 and 2 are unchanged; about 5 minutes for lod 0 on 4 cores) and `node tools/beetle-bake.mjs --dir DIR`.
Tests: `tests/beetle-trim.test.mjs` (new), `tests/beetle-import.test.mjs` (the face-count bounds raised, commented).
