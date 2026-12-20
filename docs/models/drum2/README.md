# The drum station, redesigned (drum2)

The owner's direction (2026-12-20): a cube whose length equals its width, the four long edges chamfered to an octagon, every rim edge chamfered back half
its span; pads at 3:4 and clear of obstacles; the space between the hulls used for hangar bays the pads lower their ships into; and the old drum's lane
lighting kept. Built: `tools/blender/drumlib.py` and `tools/blender/models/drum.py`, `drum-hangar.py`, `drum-bay-s.py`, `-m`, `-l`
(`node tools/model-build.mjs drum drum-hangar drum-bay-s drum-bay-m drum-bay-l`, bpy 5.3.1 headless), wired in by `src/flight/drumhd.js`, `bays.js`,
`drumlamps.js`, `drumshape.js`. **Concept files followed:** `assets/concepts/ships/station-orbital-drum-001.webp` to `-004.webp` (the segmented hull of
panels with dark ribs and orange trim, the armored rim, the hangar with gantries, the radial back wall, the engine cluster at the rear).

## Pictures

Blender (Cycles; full size and at 320x180 through the game's palette and dither, x4, `*-px.png`; `tools/blender/drum_render.py`):

| | |
|---|---|
| `exterior-1.png` .. `exterior-6.png` | the exterior turntable |
| `front.png`, `front-close.png` | the front with the slot and the approach corridor's lights lit |
| `cutaway.png`, `cutaway-end.png` | a quarter of the hull taken away: the hangar, its pads, a bay under each pad, the ring of corridors, tanks and trunks between the hulls |
| `hangar.png`, `hangar-wall.png` | inside the hangar: the clear wide pads, the gantry arches in the gaps |
| `bay.png`, `bay-2.png` | a bay with a ship lowered into it |

In the game (`tools/drum2-shots.mjs`, the card at 320x180 upscaled; `ingame/`): `landing`, `approach-10km`, `approach-3km`, `approach-1km`, `slot`, `hangar`,
`hangar-ceiling`, `hull-side`, `hull-back`, `lowering-1` to `lowering-5` (the hatch opening, the platform going down, the hatch closing, shut),
`bay`, `bay-menu` (docked in the bay with the docked menu), `lod-x-*.png` (the crossfade's frames) and `lod-flyaway.json` (the measure). `before/` has the
old drum from the same cameras (`--root` a tree of main, `--xoff -350`).

## Numbers

| | triangles | atlas | |
|---|---|---|---|
| hull lod0 / lod1 / lod2 | 33,506 / 10,318 / 738 | 2048 / 1024 / 256 | LOD at 90 px and 16 px of the drum's diameter, crossfaded over +-25 % |
| hangar and tunnel | 32,128 | 2048 | drawn within 7 km, in front of the slot or inside |
| bay S / M / L | 2,044 / 2,932 / 4,520 | 1024 | drawn for the pad being used |
| the pads' lifts | about 700 a pad (JS) | | 40, one model each |

Modules: `src/models/hd/drum.js` 9.9 MB, `drum-hangar.js` 7.8 MB (base64 of the arrays), the bays 1.5 MB each; loaded when a station is first drawn.
The card's poly table for the hull and hangar together is about 65k triangles. LOD fly-away (the biggest step in the drum's distance from the finest picture
between two frames, of 255): see `lod-flyaway.json`.
