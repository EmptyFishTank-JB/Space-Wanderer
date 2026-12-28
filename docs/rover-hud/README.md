# The rover's HUD as a flat screen display (2026-12-28)

The owner (2026-12-28): "can you task an agent to redesign the hud for the rover? The hud used is horribly in the way of the entire view. Just make it a display on screen in lieu of the hologram that we were going for. We'll work on it again later."

The Trailglass Beetle's cockpit HUD was the hologram (`docs/vehicles/beetle/holo-hud/`): twelve framed panels floating in front of the windshield, most of them across the middle of the view.
It is now a flat display drawn on the UI layer, kept to the screen's edges and corners, in the ship HUD's own look (the pixel font, its green, amber and dim colors, its half-dark boxes).
This is the new default placement, **`CAB HUD: SCREEN`**. The hologram is parked: its code is all kept and `?cabhud=hologram` brings it back (TODO: "Rover hologram HUD: parked (owner 2026-12-28), revisit later").

## Pictures

Headless SwiftShader captures of the window (960 x 540: the game's 320 x 180 at 3 window pixels a pixel), the Beetle on Pell 2621 C with a waypoint 160 m ahead and 22 m to starboard. The film grain's color fringes are the picture's own look.
Made with `node tools/rover-hud-shots.mjs` (add `--realgpu` for the real card); the "before" pictures were made the same way at `d3512fdd`, where the hologram was the default.

| Picture | |
|---|---|
| `before-cockpit-day-2x.png` | before: the hologram in the cockpit, render scale 2x |
| `after-cockpit-day-2x.png` | after: the screen display, by day, 2x |
| `after-cockpit-night-2x.png` | after: by night, 2x |
| `after-cockpit-look-left-2x.png` | after: the head turned left and down (free look): the HUD stays put, the waypoint's arrow on the rim, the aft monitor turned out of view with the cab |
| `after-cockpit-day-1x.png`, `after-cockpit-day-1.5x.png`, `after-cockpit-day-3x.png` | after: render scale 1x, 1.5x and 3x (3x by the `?rscale=3` override, the settings stop at 2x) |
| `after-cockpit-day-2x-ui50.png` | after: 2x at UI SIZE 50%: everything smaller and further into the corners, the middle wider |
| `before-chase-2x.png`, `after-chase-2x.png` | the chase view, unchanged: the rover keeps the flat flight HUD it always had there |

## Where everything is

All in UI units (`src/render/ui.js`), so every piece follows the UI size and sits on the picture's pixel grid at every render scale. The layout is `roverHudLayout(W, H)` in `src/flight/roverhud.js`; the corner pieces are anchored to their corners, so a larger layer (a smaller UI size) only opens the middle wider.

| Where | What | Was (hologram tile) |
|---|---|---|
| top left | the mode chip (BEETLE) and where you are, the ship HUD's own box; under it the waypoint's name, distance and ETA, and your latitude and longitude | status, nav |
| top middle | the compass tape: ticks every 5 degrees, the quarters lettered, the waypoint's bearing as a diamond (an arrow at the end when it is off the tape), the heading under the caret | heading |
| top right | fuel; altitude and vertical speed when off the ground; gravity; heat; the hull when low; the flags (the lift's distance and bearing or the work light, the kit, the thrusters, drive assist, handbrake, warnings). More than seven rows page every 3 s, with dots | status |
| bottom left | the message panel (`src/flight/msgpanel.js`, as the ship's): the comms, the prompts with the input's own glyphs, the help | comms, prompts |
| bottom right | speed in km/h (R and amber in reverse) with its bar, the power distributor (SY, EN, WP: four pips each), the hull's bar | pips_speed_hull |
| bottom right, above | the map (heading up, the wave scanner's signals, the ship's lift as a green dot), the ship's distance and bearing | map, ship |
| bottom right, left | the wheels (each steered by its own angle, its travel as an amber bar), the attitude ball (pitch, roll, slope; TIP! flashing red past 32 degrees), the wave scanner's strip | wheels, attitude, waves |
| the middle | a small reticle (three short ticks round the nose's line) and the marks on the world itself: the waypoint's diamond and distance, the ship's box, the target's brackets, the marks | the marker band |
| the cab, right edge | the aft camera, a small monitor with a thin bezel, 28.5 degrees right of the nose and 5 down, 0.5 m from the eye (`SCREEN_TILES`) | aft_camera |

Nothing that the hologram showed was dropped; nothing had to go behind a toggle.

### Why the aft camera is a monitor in the cab

The card draws the aft camera's picture into the tile's own texture in the same frame (`src/flight/card-feed.js`, zero readbacks). The UI layer is a 2D canvas: showing that picture on it would need the picture read back from the card every few frames (the readback the GPU-everything work removed) or a new screen-space pass on the card.
So the tile stays a quad in the cab, as a small monitor at the right edge, outside the middle and clear of the pillar, the status and the map. It moves with the cab when you look round (free look), as a real monitor would.

## What did not change

- **The chase and free views:** the rover never had the hologram there; they keep the flat flight HUD (`drawHudAny`). The ship's flight HUD and its pitch ladder are not touched.
- **The processor's flat cab** (the Beetle model off, or no card frame): its own drawn cab with the aft camera and the wave scanner, and the screen HUD, as before.
- **Bindings and controller use:** nothing is new to press. The hold menu (a button held) still comes up in the middle, and the help gives way to it as on the ship's HUD.
- **The glass placement** (`?cabhud=glass`) and **the hologram** (`?cabhud=hologram`) work as before.

## Setting it

`?cabhud=screen|glass|hologram`, `setCabHud()` (`src/render/graphics.js`) or the key `space-wanderer.cabHud`. The GRAPHICS screen still has no row for it (its layout tests pin its rows). A saved `hologram` or `glass` is kept; a player who never set it gets `screen`.

## Code

- `src/flight/roverhud.js` (new): the layout, the status rows, the world's marks, the drawing.
- `src/ui/pilot/view.js`: `roverHud(ui, c, cam, wheel)`, called by the frame where the cab's own HUD holds the ship HUD off; `roverScreens` makes the screens with the placement in their key, and skips the glass tiles' drawing in the screen display.
- `src/ui/pilot.js`: two lines (the call, and `roverHud` from `viewOps`).
- `src/flight/roverscreens.js`: `opts.screen`, only the aft camera's tile drawn, with a bezel.
- `src/vehicles/beetle-hud-layout.js`: `SCREEN_TILES`, `SCREEN_MONITOR`; `src/vehicles/trailglass-draw.js`: the screen placement in `readoutPolys` (the aft monitor alone, no marker sheet); `src/vehicles/trailglass.js`: `holoTiles` takes `opts.tiles`.
- `src/render/graphics.js`: `CAB_HUDS` gains `screen`, the default.
- `tools/beetle-shots.mjs`: `--ui`, `--render 3` (by `?rscale=`), `screen` in its usage line; `tools/rover-hud-shots.mjs` (new).
- `tests/rover-hud.test.mjs` (new); `tests/holo-hud.test.mjs`: one line, the default is `screen` now.

## Numbers

- The draw's JavaScript: 0.32 ms a frame in Node with a stand-in canvas (about 2,000 fills, mostly the 3 x 5 font's pixels); the canvas's own work comes on top. The old hologram drew its tiles into textures at 10 Hz instead; the screen display is drawn every frame, as the ship HUD is.
- The aft camera: the same card feed as before, still zero readbacks; the other eleven tiles and the marker sheet are no longer drawn or sent to the card in the screen display.
- No frame times are given: on SwiftShader they would say nothing about the card.

## Rough, and for later

- At 1x the 3 x 5 font in the dense bottom-right block is busy (the pips' labels are two letters to fit); 1.5x and up read clearly.
- The aft monitor's place is fixed by angle at the default FIELD OF VIEW; at a much wider field of view it sits further in from the edge, at a narrower one it can leave the view.
- The waypoint's rim arrow can land near the top-right status block when the waypoint is behind and to the right.
- On SwiftShader the aft feed's picture is grainy (as in the hologram's pictures); a real-card look is in TODO, "The rover's screen HUD on the card".
