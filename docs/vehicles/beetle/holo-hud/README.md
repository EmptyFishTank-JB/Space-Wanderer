# The Beetle's cab HUD as a hologram, and at the render scale (2026-12-21, preview)

The glass HUD (`../glass-hud/`) was found blocky. This tries a second placement, **`CAB HUD: HOLOGRAM`** (the default for this preview; `GLASS` is the other), and makes both placements follow the game's RENDER SCALE.
Set it with `?cabhud=glass|hologram`, `setCabHud()` (`src/render/graphics.js`) or the key `space-wanderer.cabHud`; it has no row on the GRAPHICS screen yet (that screen's layout tests pin its rows; see `docs/TODO.md`).

## Pictures

(`node tools/beetle-shots.mjs --body p1 --scale 4 --render 2 --cabhud hologram --only holo-day-waypoint,...`: 1280 x 720 captures of the window, headless SwiftShader, so the film grain's color fringes are the picture's own look.)

| Picture | |
|---|---|
| `holo-day-1x.png`, `holo-day-1.5x.png`, `holo-day-2x.png` | hologram by day, a waypoint 160 m ahead and 22 m to starboard, at render scale 1x, 1.5x, 2x |
| `holo-night-1x.png`, `holo-night-1.5x.png`, `holo-night-2x.png` | the same by night |
| `glass-day-2x.png`, `glass-night-2x.png` | the glass placement at 2x, for comparison |
| `holo-day-left20-2x.png`, `holo-night-left20-2x.png` | the head turned 20 degrees left and 29 down: the panels' angles and the wheel, the pillar and the dash passing in front |

## How the hologram is placed

- Each HUD block (the owner's six tiles and the six text blocks) is its own **flat panel** at its angle from `driver_eye`, the glass layout's angles and angular sizes (`holoTiles`, `src/vehicles/trailglass.js`).
  It is turned so its normal points at the eye, then leaned back 5 degrees (its face looking a little up, its top away from the driver), as if it rose off a panel of the dash.
- Distance: 0.62 m horizontally at the horizon, **raked** with the windshield: `0.62 / (1 + tan(up))` (0.5 m at +12 degrees, 0.8 m at -12, never past 0.8), so the panel is nearer than the glass everywhere
  (the windshield comes down to about 0.55 m at the top of the HUD area; a plain cylinder of 0.7 m would have gone through it). The steering wheel's rim is within 0.4 m of the eye, so the panels are behind it;
  the card depth-tests them against the wheel, though in this layout the wheel (below -45 degrees) never overlaps a panel (the lowest is at -17).
- **Conformal markers** (waypoint diamond and distance, ship and lift, the target's brackets, the marks) are on a band behind the panels (0.67 m, same rake), 12 x 8 quads whose texels run in degrees from the eye:
  where the line from the eye to the target crosses the band. Where a panel is in front of a marker, the panel hides it.
- The HUD area for the markers is `[-26, 28]` x `[-9.5, 11]` degrees (`HOLO.area`, or the layout's `readouts.holo_area`): inside the A-pillars and under the header.

## The look

Emissive in the HUD color (the owner's six tiles keep their cyan palette); a panel backing of scanlines (one picture-pixel row in three near-black, tinted a hair with the HUD color; the world shows through the rest);
each text line on its own solid bar so the letters stay clean; a thin dim frame with bright corners; a shimmer for 0.8 s when it powers on (rows sweeping in from the middle, a few shifted, redrawn every tick),
and **none at rest** (the tiles are redrawn only when their numbers change, at 10 Hz at most). The card drops texels under half alpha and does not blend the models pass, so "slight transparency" is the scanlines' gaps,
not a blend. The optional projector line is not built.

## Resolution follows the render scale (both placements)

- Textures have `TEXELS_PER_M1 * scale` texels (`HiCtx`, `src/flight/hudfont.js`): the drawing code still thinks in the picture's pixels; a fill rounds to the finer texels. At 1x it is the plain context.
  The scale is the render scale (AUTO uses the scale it has picked, snapped to 1, 1.5, 2, 3), and the screens are made again when it or the placement changes.
- Fonts (`hudfont.js`): the game's 3 x 5 at 1x; from 1.5x a **stroke font** in the same style (pixel strokes, cut corners): **5 x 7** texels a glyph at 1.5x, **7 x 10** at 2x (and thicker strokes at 3x), the advance 4 and the height 5 picture pixels at every scale,
  so the text's physical size and a line's room do not change and each glyph has more pixels. Button glyphs (the controller's) stay the game's own, in blocks.
- Gauges: the compass tape's ticks one texel wide (and a tick every 2.5 degrees between the fives from 1.5x), the horizon ball a texel-thin circle with a pitch ladder, the markers' diamond, brackets and crosses texel-thin lines, the owner's wheel lines thin,
  the big speed digits drawn in the finer font at twice the size, the aft camera's picture sampled per texel.

## Honest comparison

- **Hologram vs glass.** The hologram reads as separate floating screens with frames and has a clear depth: it is easier to tell the HUD from the world, and it is not bent or cut by the glass. It is busier: the frames, the
  scanline gaps and the bright corners add lines, and the frames of twelve panels crowd the middle of the view more than the glass's checker did. The scanlines are not "faint" at 1x (a row in three is a whole picture pixel); at 2x they are finer
  and calmer. Over bright ground the text bars hold it up as well as the glass's; over the night's black ground both read. The panels are nearer than the glass, so in free look they slide against the sky by a little parallax; the markers' band is
  nearer than the targets, so only their direction is right (as with any HUD). The wheel never overlaps a panel in this layout, so the depth test is not what is seen.
- **1x.** The 3 x 5 font on 1x texels is what the owner found blocky; the hologram does not change that, and its scanline rows eat into the letters' neighbors. Readable at 320 x 180, no more.
- **1.5x.** 5 x 7 glyphs: letters have their curves, 0 and O, 8 and B, apart; the compass tape's finer ticks show. The step from 1x is the biggest.
- **2x.** 7 x 10 glyphs and texel-thin gauges: the clearest; the horizon ball, the diamond and the tape read as drawn lines. The cost is the tile textures: four times the texels (still small: a few hundred KB, 10 Hz, no readbacks).
- Rough: the owner's six tiles keep their cyan palette and the speed tile's big digit is small; the comms wrap cuts its first line; the cab glass's stripes at the upper left are the model's own.
