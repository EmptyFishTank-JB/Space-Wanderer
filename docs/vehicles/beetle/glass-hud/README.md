# The Beetle's HUD on its windshield (2026-12-21)

In the Beetle's cockpit view on the card, the rover's screen HUD is no longer drawn over the picture. What it said is drawn on the bent glass, projected from the driver's eye,
in one emissive HUD color with the game's own pixel font. The chase and free views keep the screen HUD as before; menus and panels (map, role panel, the hold wheel) still open full screen.
(Where the card's frame or the model is not on, the cab is the flat one and the screen HUD stays: `glassHudOn`, `src/flight/rover-cab.js`.)

Pictures (`node tools/beetle-shots.mjs --body p1 --out docs/vehicles/beetle/glass-hud --only glass-day-ahead,...`; headless SwiftShader, so the film grain's color fringes are the picture's own look):

| Picture | |
|---|---|
| `glass-day-ahead.png`, `glass-night-ahead.png` | looking ahead, no waypoint: the tiles, "NO WAYPOINT" and where you are |
| `glass-day-waypoint.png`, `glass-night-waypoint.png` | a waypoint 160 m ahead and 22 m to starboard: its bearing on the heading tape, the diamond and its distance on the glass, the nav tile |
| `glass-day-left.png`, `glass-night-left.png` | free look 0.9 rad left: the HUD stays on the glass (it is the model's, not the camera's), the A-pillar passes in front of it |
| `pilot-chase.png` | the chase view: the screen HUD, as it was |

## What is on the glass

| Where | What |
|---|---|
| the owner's six tiles | speed, power pips and hull (`pips_speed_hull`), wave scanner (`waves`), wheels, map (the radar), aft camera, ship's distance and bearing (`ship`): unchanged, now redrawn at 10 Hz and only when their numbers moved |
| `heading` | the compass tape (every 5 degrees, lettered N E S W and every 30), the heading in digits, a diamond at the waypoint's bearing (an arrow at the tape's end when it is off the tape) |
| `nav` | waypoint name, distance over the ground, ETA at the present speed, latitude and longitude |
| `attitude` | an artificial horizon ball (roll tilts it, pitch moves it), P and R in degrees, the slope under the wheels, a flashing TIP! from 22 degrees (and faster from 32) |
| `comms` | the radio's last lines (the ship, companion, stations; older ones dimmer) and the game's messages (what the screen HUD put under "where you are") |
| `prompts` | the context prompts (LEAVE THE SEAT, STOW THE ROVER, SWAP ROOF KIT...) as `promptOf` words them: the key, or with a controller connected its button glyph; the help's lines while it is up. More than fit: paged every 2.5 s |
| `status` | where you are (NEAR PELL 2621), fuel (flashes under 20%), heat, hull under 40%, altitude and vertical speed when off the ground, gravity, then the flag list the screen HUD stacks (lift distance and bearing, work light, handbrake, drive assist, thrusters, kit, wanted...). Warnings blink in inverse |
| conformal markers | one sheet over the HUD area, drawn angle for angle: the waypoint's diamond with its distance, the ship and lift (box, "SHIP 211 M"), the target's brackets with its name and distance, other marks as small crosses with names. Clipped to the HUD area; a marker behind you or outside it is not drawn |

## How it is drawn

- **Textures.** Each text tile is a small live texture (`src/flight/glasshud.js`, a texel to a picture pixel at least: the tile's `width_at_1m` x 222 texels, since the picture is 320 px across
  71.6 degrees, so the 3 x 5 font is never smaller than on the screen HUD). They are redrawn when their key changed and at most 10 times a second (`TEXT_HZ`); the card sends a texture again only when its `rev` moves.
  The marker sheet (228 x 84 texels, 3.9 texels to a degree) is redrawn when a marker moved a texel. No readback of anything; the glass HUD is part of the one GPU frame (the quads go through the models pass as the six always did).
- **One color.** Amber `[240, 200, 120]` for the classic HUD and the console style, the style's own ink for the others (`visor` ice, `halo` mint, `cluster` green), or the layout's `readouts.hud_color`.
  Three strengths of it: lit, dim (72%) and bright (toward white, for what to look at). Warnings blink in inverse. Not a second hue.
- **See-through.** Texels with alpha under half are not drawn (the card drops them), so the HUD is its lit pixels and its dark bars; between the bars a 50% checker of near-black texels (a 25% one under the thin heading tape)
  darkens the world behind a little and holds the text up on bright ground, while sky and ground show through the rest. Each text line is on its own solid dark bar.
- **On the glass.** The quads are the model's: where the ray from the driver's eye at the tile's angles meets the windshield (a flat square-to-the-eye quad 4 mm off it, as the six always were).
  The marker sheet is a grid of 12 x 8 quads whose corners are on the rays from the eye at the grid's angles, at a smooth fit of the glass's distance (`glassFit`: the glass mesh has gaps where
  a ray finds nothing), so a texel at (right, up) degrees is exactly on the ray at those angles, whatever the glass's bend. Free look turns the camera in the cab, not the quads: the HUD stays on the glass and slides across the view with it.

## Where things go: `layout.json` and the defaults

The game reads the Blender session's `assets/vehicles/trailglass-beetle/layout.json` `readouts` first and fills what it lacks from `src/vehicles/beetle-hud-layout.js`:

- `readouts.tiles.<id>`: a tile's `right_degrees`, `up_degrees`, `width_at_1m`, `height_at_1m` from `seen_from`. For each of the six new ids (`heading`, `nav`, `attitude`, `comms`, `prompts`, `status`) the layout's fields
  override the default's one by one; a tile id the file does not have uses the default. A tile only the file knows (no texture) is placed but not drawn. The texture's size follows the tile's size (a texel to a pixel).
- `readouts.hud_area`: `{ right_degrees: [min, max], up_degrees: [min, max] }`, the markers' box; each axis it gives replaces the default (`[-30, 30]` x `[-9.5, 12.5]`). `hud_area` at the top of the file works too.
- `readouts.hud_color`: `'#rrggbb'` or `[r, g, b]`.
- The defaults sit in what the cab shows: the camera looks about 7 degrees below the cab's x axis, so with the picture's 71.6 x 44.8 degrees the visible window of angles is about right +-35.8, up -30 to +15.

So the Blender update drops in with no code change. Not read yet (no cab geometry to use them against): `mate_eye`'s box, `glass_tint`, the combiner strip, the obstruction part names.

## Gaps and things the owner's frame has

- The windshield (`cab_glass`, 1428 triangles) has no triangles over a band around the horizon and over the port half: rays from the eye there find nothing. The six tiles fall back to 0.9 m
  there (as before), and the marker sheet uses a smooth fit. The brief's "inner surface smooth, subdivided about 10 to 15 cm in the HUD area" would let the sheet sit on the real glass.
- The tile quads are flat and square to the eye: a wide tile on strongly bent glass floats a little off it at its ends.
- The six tiles' text was mirrored (the quad's right was port in a frame whose +y is starboard); fixed in `readoutTiles`.
- A waypoint's world position (`markPos`) is at the world's radius, not on the ground: a kilometer off in a basin. The marker uses the ground below it (pilot.js `groundPointOf`); the game's own beacon still floats.
- The aft camera's picture is read back (a 2D canvas) for its tile: that is the existing readback, now 10 Hz instead of every frame (the rover frame-rate job may change it).
