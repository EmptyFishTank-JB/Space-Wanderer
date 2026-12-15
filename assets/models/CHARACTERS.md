# Characters from Blender: the sprite-set handover

People and aliens are drawn in the game as flat cards turned to the eye. Today every one of them is built from parts and drawn
in eight directions (`src/aliens/`, "Doom style"). A character modeled, rigged and animated in Blender is handed over as a
**sprite set** instead: you model, rig and animate it, and `tools/blender/render_sprites.py` renders every action from many
yaws (directions round it) **and several elevation bands** (camera heights), because the settlements have decks: you see people
from balconies above and from walkways below, not only level.

The set is a manifest and a few sheet PNGs in `assets/sprites/<id>/`. The game (`src/render/spritechar.js`) picks the frame by
where you stand and how high your eye is, animates it by action and time, and draws it through the walk's raster with the depth
test, as it draws the older sprites, which keep working unchanged: a character with no sprite set is drawn the old way.

Linked from [README.md](README.md). Stations: [STATIONS.md](STATIONS.md). Concourses: [CONCOURSES.md](CONCOURSES.md).

## 1. The model

| | |
|---|---|
| Units | meters. A human is 1.55 to 1.98 m, the other peoples 1.15 m (Oru) to 2.7 m (Selleth); the game's own heights are in `src/aliens/species.js` |
| Axes | Blender's own: **+Z up, +X the way the character faces** (the vehicles' +X fore), +Y to its left. Model it facing +X; nothing else is rotated for you |
| Origin | **on the ground between the feet**, so the soles are at z = 0 and the origin is the sprite's **anchor**. A character standing on tiptoe or crouching still has its origin on the floor |
| Eye height | an empty named `eye` (its z is the eye height), else 93% of the height. The game uses it for the camera when you look through someone's eyes, and for talking distance |
| Collection | everything in a collection named `char` (or pass `--collection`): the meshes and the armature. Anything not in it is hidden while rendering, so leave the floor, the lights of your own scene and reference images outside |
| Left out | meshes whose names begin `col_`, `proxy_` or `_` (collision proxies, helpers) |
| Pose | the rest pose is a relaxed A or T stance; it is not drawn, only the actions are |
| Materials | for the default renderer (Workbench), the **Viewport Display** color of each material, or a base-color image texture. For your Principled look use `--lighting scene` with EEVEE |
| Budget | any: it is rendered flat, at 32 pixels a meter. A figure is 56 pixels tall; 10,000 triangles is generous. What shows in the picture is silhouette and color blocks: strong shapes, 1 to 3 pixel details |

Keep the rig simple and the figure **inside a 1.2 m wide, 2.4 m tall box** in every action except where noted: the frame is one
size for every picture of every action, found from the largest extent of any of them, so one sprawling action makes every
frame of the set bigger (and the sheets heavier).

## 2. The rig and the actions

One armature (any bone names; there is no skeleton contract with the game: it only sees the pictures). Name the **actions** as
below. The script finds an action named exactly so, or with a suffix (`walk_01`, `walk.001`: the first by name), and skips what
is missing (a character with no `run` just has none; the game falls back to `idle`).

| Action | Loops | Length at 24 fps | What the game plays it for |
|---|---|---|---|
| `idle` | yes | 48 to 96 frames | standing about; breathing, a shift of weight. **Required** |
| `walk` | yes | 24 to 36 (one full stride: left and right) | walking at an easy pace, about 1.4 m/s. The first and last frame must not repeat; the script drops the last frame of a loop |
| `run` | yes | 16 to 24 | running, about 4 m/s |
| `talk` | yes | 48 to 96 | a person talking to you: gestures, the head and hands moving |
| `shoot` | no | 12 to 24 | raise, fire, recoil, and hold the last frame |
| `crouch` | no | 12 to 24 | go down and hold (to rise, the game plays it backward) |
| `hurt` | no | 8 to 16 | a flinch, returning to the standing pose |
| `die` | no | 24 to 48 | falls and **holds the last frame**. The body lies where it falls: keep it within the 2.4 m box, or accept a larger frame |

Today the game plays `idle`, `walk` and `talk`; the others are rendered and kept in the manifest for the fights and the
crouch (`src/walk/fight.js`) to use as they are wired.

- **Loops**: the table's defaults; an action's custom property `sprite_loop` (1 or 0) overrides them, `sprite_fps` its
  sprite frames a second (default 10: a 24-frame walk is one second long at 24 fps, so it is sampled as 10 sprite frames and
  plays back at 10 a second, the same speed; a slow walk or a long idle may want 6 to 8), and `sprite_skip` (1) leaves it out. A loop is sampled at `n` equal steps over its range and does not
  include the end (it is the start again); a one-shot includes both ends.
- **Frame ranges** are each action's own (`Action > Manual Frame Range`, or the keys' extent). Put the actions on the armature
  as plain actions; the script turns the NLA off and assigns each in turn.
- Root motion is not wanted: the character animates **in place** (the game moves the card). The feet slide on the floor by the
  stride the game sets; a walk made for 1.4 m/s looks right.
- A character with no armature (a prop figure) is rendered once, as `idle`, one frame.

## 3. Rendering a set

```bash
blender -b character.blend -P tools/blender/render_sprites.py -- --out assets/sprites/<id> --id <id> [options]
```

or open the script in Blender's Text editor and Run Script (no `--`: it writes `//sprites/<blend name>/`). It needs Blender 3.6 or
newer (4.x is fine) and nothing else (it uses Blender's own numpy and writes the PNGs itself). The arguments are documented at the
top of the script; the ones that matter:

| Option | Default | |
|---|---|---|
| `--yaws N` | 8 | 8 or 16 directions round the figure. 8 is the old games' number; 16 for a figure whose silhouette reads badly at 45 degrees |
| `--elevations=LIST` | `-25,0,30,60,85` | camera height angles in degrees: negative looks up at the figure (a walkway under a balcony), 0 level, 30 and 60 down from a mezzanine or a gantry, 85 nearly straight down (an atrium well). Write it with an equals sign |
| `--ppm N` | 32 | pixels a meter. 32 is the density of the old sprites; on the 320 x 180 picture, 1 texel is 1 screen pixel at about 7 m. A hero figure may use 48 |
| `--fps N`, `--max-frames N` | 10, 24 | sprite frames a second when an action has no `sprite_fps`; a cap on an action's frame count |
| `--symmetric --half-yaws` | off | the figure is left-right symmetric (no bag, no held item on one side, no asymmetric hair or markings): only yaws 0 to N/2 are rendered, and the game mirrors the rest. Halves the sheets. Declared only here: the game **never** mirrors anything else |
| `--lighting studio\|flat\|scene` | studio | `studio`: Workbench with a neutral key light that moves with the camera, so the shading is the same from every view; `flat`: no shading at all (paint the shading into the textures); `scene`: your own engine, lights and materials (film transparent) |
| `--outline` | off | a dark outline round the figure and between its parts (Workbench) |
| `--alpha-threshold F` | 0.5 | alpha at or above is solid, below is clear: crisp edges, no blur. Anti-aliasing is off whatever the engine |
| `--palette P` | none | quantize to `c16`, `c64`, `c256`, `gray`, `amber`, `green` (the game's own palettes, read from `src/render/post.js`) or a palette file (JSON, `.hex`, `.gpl`). Leave it off unless the character should look like the game's lowest palette setting: the game's PALETTE option already quantizes the whole picture |
| `--normals`, `--depth` | off | extra sheets for dynamic lighting: camera-space normals (rgb = n x 0.5 + 0.5; x right, y up, z toward the camera), and an 8-bit depth (0.5 at the anchor's plane, 1 nearer the eye). The game does not light with them yet; they are in the manifest for when it does |
| `--dry-run` | | prints the frame size and frame count and renders nothing: run it first |

**How the frames are made.** For each action, band and yaw, an **orthographic camera** is placed on a sphere round the figure's
anchor, looking at it, and every frame is rendered at the **same scale** (`--ppm`) into the **same frame size**: the largest
extent of the posed mesh over every action from every view, plus a margin. The camera is shifted so the origin (the feet) lands
on the same pixel, the **anchor**, in every frame: horizontally in the middle, vertically a fixed row down. So switching frames
never makes the figure jump, grow or slide. The background is transparent, the edges are hard, and the picture is
optionally palettized.

### Yaw and elevation, exactly

```
            seen from above, the figure faces up the page (+X)

                        yaw 0   the camera in FRONT, looking at its face
                           |
        yaw 6 (left)  ---- O ----  yaw 2 (its RIGHT side)       yaw k: the camera is k x 360/N degrees round,
                           |                                    from the front toward the figure's RIGHT hand
                        yaw 4   its back                        (N = 8: 0 front, 1 front-right, 2 right, 3 back-right, 4 back ...)
```

- **Elevation** is the camera's height angle over the horizon, looking down at the figure: 0 is level, +30 looks down from above,
  -25 looks up from below. It is measured at the figure's anchor, with an orthographic camera, so there is no perspective in a frame.
- Seen from the front at level (yaw 0, elevation 0) the figure's own **left** is on the right of the picture, as in a mirror: nothing is
  flipped. That is how the pictures are drawn and how the game reads them.

## 4. The set on disk

```
assets/sprites/<id>/
  manifest.json
  sheet-0.png  sheet-1.png ...                 the color sheets (RGBA, transparent background)
  sheet-0-normal.png, sheet-0-depth.png ...    only with --normals / --depth: same layout
```

### manifest.json (format `space-wanderer-sprite-char`, version 1)

```jsonc
{
  "format": "space-wanderer-sprite-char", "version": 1,
  "id": "test-figure", "name": "Test figure",
  "height": 1.76, "eye": 1.64,           // meters
  "ppm": 32,                             // pixels a meter, the same in every frame
  "facing": "+x",                        // the figure faces its own +X; the game refuses anything else
  "frame": { "w": 36, "h": 77 },         // every frame is this size
  "anchor": { "x": 18, "y": 60 },        // the feet, in pixels from the frame's top left: the same in every frame
  "yaws": 8,                             // directions round the figure (8 or 16)
  "yawsRendered": 8,                     // all of them, or yaws/2 + 1 for a symmetric set (see below)
  "symmetric": false,                    // true only if the figure is left-right symmetric
  "yawZero": "front", "yawDirection": "right",   // (documentation: yaw 0 is the camera in front; yaw k goes round toward the figure's right hand)
  "elevations": [-25, 0, 30, 60, 85],    // degrees, ascending
  "sheets": [ { "color": "sheet-0.png", "w": 1008, "h": 1001 } ],   // (+ "normal", "depth" names when rendered)
  "actions": {
    "walk": {
      "frames": 6, "fps": 8, "loop": true,
      "rects": [ [0, 0, 0], [0, 36, 0], ... ]   // [sheet, x, y] of each frame's top left
    }
  }
}
```

A frame's rect is `rects[(elevationIndex * yawsRendered + yaw) * frames + frame]`, with the elevation index into `elevations`, the yaw in
`0 .. yawsRendered-1` and the frame in `0 .. frames-1`. Every rect lies wholly inside its sheet, and the game checks it. The sheets
are at most 2048 px a side. Extra keys (`generator`, `blender`, `palette`, `lighting`, `normals`, `depth`, ...) are kept and ignored.

**Mirroring.** If and only if `symmetric` is true **and** `yawsRendered` is `yaws/2 + 1`, yaws `yawsRendered .. yaws-1` are drawn by
flipping yaw `yaws - k` horizontally (the anchor's column flips with it). A manifest that renders fewer yaws without declaring itself
symmetric is refused. A symmetric set that renders every yaw is never flipped.

## 5. How the game uses a set

(`src/render/spritechar.js`; the old eight-view path in `src/aliens/sprite.js` is untouched.)

1. **Which yaw.** The viewer's angle round the figure is `atan2(eye - figure) - figure's facing`, positive toward the figure's right
   hand. The frame is the nearest of the set's `yaws`, wrapping at the seam, and the last one drawn is kept until the angle is
   closer to another by more than 0.12 of a step, so a viewer standing on a boundary sees no flicker.
2. **Which band.** The viewer's elevation is the height angle of the eye seen from the middle of the figure (half its `height`). The
   nearest of `elevations`, the ends held for angles past them, kept until another is nearer by more than 4 degrees.
3. **Which frame.** From the action (`walk` when it is moving, `idle` standing, `talk` while you talk to it; one it lacks falls back
   to `idle`), the time and the action's `fps`: a loop wraps, anything else holds its last frame.
4. **Where it stands.** A card of `frame` pixels at `ppm` pixels a meter, with the **anchor on the figure's feet**, turned to the eye
   and tipped back square to the viewing ray so a picture already foreshortened by its band is not foreshortened twice. Drawn
   through the walk's raster with its depth test (people stand behind pillars and in front of walls) and alpha test (the hard edge).
5. **Who has one.** For now a person in a layout (an NPC of a concourse or a settlement) names its set: `npc.sprites = '<id>'`; the
   walk draws it that way as soon as the set has loaded (the old picture until then, or if it fails to load).

To look at a set: `dev/sprite-char.html?set=<id>` (drag to orbit the camera in yaw and pitch and watch the band switch).
`node tools/make-test-sprites.mjs` writes a procedural set, `test-figure`, in exactly this format (a simple figure with a yellow
visor on the front, a red pack on the back, a blue left arm and an orange right arm), for testing without Blender;
`tests/spritechar.test.mjs` covers the reading and choosing.

## 6. Checklist before handing a character over

- Facing +X, feet on z = 0, the origin between them; scale in meters (check a human is about 1.76).
- The actions named as in section 2, at least `idle`, in place, loops that close.
- `--dry-run` first: a frame wider than about 64 or taller than 128 pixels (at 32 ppm) means something sprawls (a held item, a `die` pose).
- Render, then open `dev/sprite-char.html?set=<id>` and orbit: the feet should not jump between bands, and no frame should be cut off.
- Keep the .blend and the set together in your repo; the set is generated, and the game never edits `assets/sprites/<id>/`.
