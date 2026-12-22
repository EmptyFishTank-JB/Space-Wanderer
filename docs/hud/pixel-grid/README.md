# One HUD pixel grid

The HUD half of "Now" item 4 (Grok Bot's spec, `claude_review/Space-Wanderer_Grok_Bot_One_HUD_Pixel_Grid_and_Controller_Spec_2026-12-21.md`, with Claude's answers in the batch 2 reply). Before it, flight text was 3 x 5 pixels in UI units that followed UI SIZE and ignored RENDER SCALE; now the whole UI layer is on the picture's own pixel grid.

## How it works

- **The layer is the picture's size in texels.** `src/render/ui.js` `layoutUi(w, h, s, rs)` makes it `W x 180` picture pixels at the render scale, and `src/render/app.js` scales it onto the screen nearest-neighbor, over the picture whatever UPSCALING does to the picture. `UK` (a picture pixel in UI units) is now `scale / K`.
- **A UI unit is `K` texels:** 1, 1.5, 2, 2.5 or 3, never more than the render scale. `gridContext` (`src/flight/hudfont.js`, the `HiCtx` idea over a real 2D context) snaps every rectangle and image to whole texels.
- **Text** at `K` of 1.5 and up is the finer font (5 x 7 texels at 1.5, 7 x 10 at 2) in the same 4 x 5 unit cell, so no layout moves. Menus and panels get it too.
- **UI SIZE is stepped by the render scale.** A new player gets the bold size; a saved value takes the nearest step (a saved 70% at 1x takes FINE).

| Render scale | Steps (share of a picture pixel) | Layer in UI units |
|---|---|---|
| 1x | FINE, **100%** | 640 x 360, 320 x 180 |
| 1.5x | 67%, **100%** | 480 x 270, 320 x 180 |
| 2x | 50%, **75%**, 100% | 640 x 360, 426 x 240, 320 x 180 |
| 2.5x | 40%, 60%, **80%**, 100% | |
| 3x | 33%, 50%, **67%**, 83%, 100% | |

- **FINE** is k = 0.5: a layer twice as fine as the picture, the 3 x 5 font at half size. It is the one place with two pixel sizes, and only when chosen. It is offered at 1x, on screens with at least two pixels to a picture pixel.
- **AUTO** render scale: the HUD's grid is fixed at 2x (less if the screen has fewer pixels), so nothing reflows as AUTO moves. While AUTO is below 2x, the HUD is finer than the world.
- **Thinner lines** (the flight HUD only, `ctx.hair`): one-unit strokes three units or longer, lines, ellipses, brackets and box outlines are one texel thick (brackets two from 2.75). Filled gauges and dots keep their size.
- **No soft shapes in the flight HUD:** canvas paths became `polyFill`, `disc`, `ovalFill` and pixel ellipses; the gradients (the dashboard's band, the console style's rail and desk, a star's glow) are painted through the palette's 4 x 4 ordered dither (`src/flight/hudgrid.js`). Holograms are rasterized at the layer's texels.
- Menus, maps and panels may still use canvas paths; those are anti-aliased at the texel size, not finer.
- The Beetle's cab HUD (`glasshud.js`) is unchanged: it already followed the render scale.

At 1x the default is now the full 320 x 180 layer, where it was about 70% of it before: the HUD is bigger, and the maps, which fill the layer, show less until FINE is picked.

## Elements (for the holographic HUD later)

`src/flight/hudelements.js`: an element is `{ id, x, y, w, h, draw(ctx, x, y) }`. `draw` is told only where its box's top left is. `drawElement` puts it on the screen; `elementCanvas(el, k, makeCanvas)` draws it alone at `k` texels a unit, with a 12-unit margin, which is what a 3D panel would texture itself with. Passing `hudSink(ctx, el)` in the HUD's options collects or redirects every element.

- Classic HUD: `mode`, `flags`, `vitals`, `comms`, `throttle`, `altitude`, `target`, `scanner`, `compass-tape`, `coords`, `gauge`, `glide`, `prompts`, `help`, `message`, `banner`; on the dashboard `band`, `radar`, `speed`, `power`, `ship`, `status`, `fuel`, `heat`, `compass`, `target`.
- The other styles: every tile (`hudtiles.js` `drawTiles`), and `banner`.
- Not elements (anchored to the world, drawn over the view): brackets and tags, rim arrows, the reticle, the pitch ladder, gravity drive ticks, the hardpoint arcs, the hit flash, the interdiction box. The visor's rim arcs and the other styles' `drawWorld` calls are also outside the tiles.
- Still to do for the 3D stage: the radar draws a flat ellipse and the compass a flat circle (a real disk and sphere would be new meshes fed by the same data); some style tiles draw in layer coordinates inside their box (`drawTiles` moves them as a whole); the speeder's HUD is not split.

## Pictures

`node tools/hud-pixel-grid-shots.mjs` (1920 x 1080, processor renderer; the HUD is the same canvas either way; the committed files have the film grain rounded to 32 levels a channel, for size): `docked`, `cruise`, `orbit`, `approach` (the ground check), `combat`, each at `-1x`, `-1x-fine`, `-1.5x`, `-2x`.

## Seen in the pictures

- On the approach, the ground check's word and the speed and heat figures over the radar overlap. The positions are as before this change.
- The `HOSTILE` / target text in the console style's small layout runs under the target's shield rings, and HALO's `GRP` label can meet the coordinates at 426 x 240.
- The big CONSOLE layout now needs 460 units of width, and big HALO 260 of height, so the 2x default (426 x 240) takes their small layouts.

## The golden run

On SwiftShader, `stow` and `liftoff` fail the same way with and without this change, and `mark` passes or fails from run to run on both (its tap must be seen within 0.35 s and a frame there takes 0.3 to 0.4 s). Every step before them passes, the landing banner, chip and prompt asserts included.

## Tests

`tests/hud-pixel-grid.test.mjs`.
