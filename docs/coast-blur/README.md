# Coast blur: shallow coastal water and the seabed under it

The owner's report (most likely on Tamsin): the sea near the coast is a blurry mess at most camera angles and heights, even high in the atmosphere and near orbit. At a few angles the water's texture and the floor under it snap clear, "as if flipping a switch from blurry mess to clear".

Card only (the processor's sea is unchanged). Zero readbacks. Frame times here are SwiftShader numbers.

## The tool

`tools/coast-blur-shots.mjs` runs the real game in headless Chromium on the HIGH preset at 1X (FXAA, bloom, light shafts, depth of field, filmic tone). For each picture it holds the clock still, places the eye over the sea a set distance out from a coast it finds, and sweeps the pitch (2 to 60 degrees down) or the heading (from along the coast to straight at it). It writes a strip of the 320 x 180 cells with a sharpness bar under each cell, plus `metrics-<tag>.json`. The metrics are the mean absolute difference between neighboring water pixels, and for each sweep the spread (least over most) and the largest jump between neighboring angles. Use `--realgpu` on a real card. Other flags:

- `--root DIR` serves another checkout (main, for the before pictures).
- `--set dof=false,...` switches a setting off over the preset.
- `--cam chase|free` picks the camera.
- `--pitches a,b,...` and `--steps n` set the sweep.
- `--back km` sets how far out the eye is.
- `--time` prints the held frame's median milliseconds.
- `--full` also saves the full-size pictures.

Spots: Tamsin (`tamsin1`, `tamsin2`, `tamsin3`: shelves a few to 20 m deep near Port Merrow), Earth (`bahamas`, `redsea`, `northsea`), and a generated living world on terrain v1, v3 and v4 (`gen1`, `gen3`, `gen4`, each on a shelf a few meters deep).

## What causes it

Each suspect was switched off on its own and compared on Tamsin at 3 and 40 km, pitches 6, 14, 22 and 30:

| Suspect | Result |
| --- | --- |
| Depth of field over the water (HIGH turns it on, chase camera) | **Not the cause.** With `--set dof=false` the chase pictures are identical to the byte. The sea is drawn before the depth snapshot (`lensFor`), so the depth of field keeps it sharp as one of "the worlds". |
| The far sea's 80 x 45 nodes (one every 4 pixels, four-cell bilinear) over the 384 map's shallows | **A small part.** Shading those pixels one by one moves the mean sharpness up by about 5% (1.60 to 1.70 at 3 km, 2.12 to 2.22 at 40 km). Kept: shallow water by either depth map is now shaded per pixel. |
| The low-res depth maps (bilinear 384 map and 1024 x 512 fine map) | **Not what makes it blurry.** A test that steepened the drop from a bank to deep water at the pixel's size (a ridged relief at five scales, from 4.8 km down to 19 m) changed almost nothing. The deep water's soft blue edges are a real slope from about 5 m down to hundreds of meters, shaded by the water's absorption. Dropped. |
| **The near sea had no floor at the pixel's size** | **The cause.** The near sea's floor pattern was a single 9 m blot, faded to nothing once a pixel covered more than 8 m, so from about 1 km up the shallow floor was one flat smeared beige. The far sea (the ball's maps) still showed the land's map texture. Turning the camera moves the boundary between the near sea and the far sea across the screen, so the floor read "clear" while the far sea filled the view and "blurry mess" once the near sea took over. That is the switch. |

The switch, shown: on Tamsin 2 at 3 km, pitches 14 to 38 in 4-degree steps.

- Before (`tamsin2-3km-finepitch-before.png`): sharpness 1.18, 1.19, 1.20, 1.24, 1.20, 1.00, 0.31; spread 0.25, largest jump 0.56; a flat beige sheet wherever the near sea is.
- After (`tamsin2-3km-finepitch-after.png`): 1.77, 1.88, 2.14, 2.79, 2.39, 2.45, 2.22; spread 0.64, largest jump 0.23; the floor's patches crisp at every angle.

The earlier 9-step sweeps (`tamsin2-3km-pitch-before-o.png` and `-after-o.png`) show the same thing: the before jumps by 0.64 between 20 and 30 degrees, and the after has no step.

## The fix (`src/flight/gpu-ocean-glsl.js`, `src/flight/gpu-sea-glsl.js`)

- **The floor's own pattern at the pixel's size** (`bedOct`, `bedRockFar`): sand with rock and weed in patches of 2.4 km, 480 m and 96 m, each edge broken up by the next finer noise. The near sea adds 24 m and 6 m patches and the sand's 0.9 m ripples. Each octave has a crisp edge about a pixel wide while its cell spans several pixels. As the cell shrinks under three pixels the octave fades smoothly to its mean share, so nothing shimmers and nothing switches. With every octave under a pixel the mean is 0.35, the share the far sea and the ball always had, so the ball from orbit is unchanged.
- **One pattern for both seas**: the near mesh and the far sea read `bedRockFar` at the same point, so there is no step where one hands over to the other. The 9 m blot is gone.
- **Shallows per pixel**: wherever either depth map is shallower than `SHELF_M`, the far sea is worked out per pixel, not taken from the nodes' blend. The nodes flag those pixels.
- **Breakers on beach shelves** (`BED.BEACH` coasts: Tamsin and the generated worlds): where the water is shallower than the waves can stand, bores of foam run in to the beach, one per wash period and the shallow water's wavelength apart. Each has a sharp front with a fading wake and is broken up along the shore. Where the lines are under a few pixels they fade to their mean coverage. Not yet seen in a shot: with the calm sea in the test frames they covered too few pixels to show (`shore-close-after.png`, 8 m up, 60 m off the shore).

Cost: the held frame on Tamsin 2 at 3 km measured 439 ms before and 388 ms after (SwiftShader, median of 8). That is within SwiftShader's noise, so no increase was measured. The per-pixel work added is 3 value noises (the far sea's patches) plus 4 more and a sine in the near sea, only over water shallower than 60 m.

## Pictures (all SwiftShader)

- `tamsin1-<h>km-<pitch|heading>-<before|after>.png`: Tamsin 1 at 0.03, 3, 40 and 300 km, both sweeps. Mean sharpness before → after: 3 km pitch 1.36 → 2.10, 3 km heading 1.64 → 2.09, 40 km pitch 2.22 → 2.41, 40 km heading 2.25 → 2.62. At 300 km nothing changed (3.17 / 3.08; the ball unchanged, as intended). At 0.03 km the sharpness went down (1.79 → 1.44 pitch, 1.94 → 1.58 heading), most likely because the 9 m blot's noise read as sharpness down there. Worth a look on the card.
- `*-o.png`: the same sweeps on Tamsin 2 and Earth (Bahamas, Red Sea, North Sea). The Earth spots the coast finder chose are deep water by an island or a steep coast (the bed is 28 to 90 m at 1 to 10 km out), so they show little of the shelf. The North Sea run ended early (its later cells are empty).
- `tamsin2-3km-finepitch-*.png`: the switch, before and after.
- `shore-close-after.png`: Tamsin 1 (top) and the terrain-v1 world (bottom), 8 m up and 60 m off the shore.

## Still open

- **The owner's card.** The coordinator should run:
  `node tools/coast-blur-shots.mjs --realgpu --spots tamsin1,tamsin2 --alts 0.03,3,40,300 --sweep both --steps 13 --tag rtx --time --out docs/coast-blur/rtx`
  and the same with `--root <a main checkout> --tag rtx-before` for the before.
- **Part 2, unfinished:**
  - Breakers: written, not yet seen in a shot (see above).
  - Foam lines and wet-sand run-up on the land side: not done.
  - The underwater pass (`src/flight/gpu-under.js`) already takes the surface from the sea's real local waves at the mission's time (`seaSample`, the sixteen biggest trains), so nothing was changed there.
- **Seen in passing:** a saguaro standing in shallow water off Tamsin 1's shore (`shore-close-after.png`, top). Plants seem to be placed by the land's height and not the sea mask there.
