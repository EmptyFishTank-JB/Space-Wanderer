# Texture snapping on the approach

The owner, watching the golden run on the RTX: "you can still see the snapping of textures as you get closer to the planet." This folder is the hunt: a tool that flies the
golden approach and flags the steps that change far more than their neighbors, what it found, what was fixed, and the pairs of pictures before and after.

## The tool

    node tools/approach-snaps.mjs [--realgpu] [--worlds golden,earth-coast,mars,gen,water] [--steps 320] [--from 30000] [--to 0.05] [--tag before|after]

It loads the real game on the card's path (`?gpureal=1` on SwiftShader here; `--realgpu` runs the machine's Chrome on its own card), puts the free camera over the run's
landing site and flies it down a fixed schedule: 320 heights from 30,000 km to 50 m, each 4% lower than the last (a log schedule), on a glide path toward the site (straight
down far out, the pitch easing to a few degrees under the horizon at the ground, `approach-snaps-lib.mjs` `pitchAt`, `glideBack`). The clock is held: each step draws three
frames 50 ms of game time apart, so a fade over time gets the time it would have. The heights are over the site's ground (not the ground under the eye, which jumps at a cliff).
The film grain is off, the orbit lines are off and the ship parks 5 km behind the eye (the free camera stays within 8 km of it).

Each picture is cut into 8 x 6 regions, and each region's change from the step before is measured (the mean absolute difference of 2 x 2 blocks of the 320 x 180 picture,
the larger of luma and color). A region is flagged where its change is over 2.6 times the median of the same region over the 6 steps each side and over that median by 1.2
levels of 255 (`flagSteps`). The renderer's own read-outs (`dev.stats()`) are kept each step, and the ones that changed at the flagged step and held still for two steps either
side are named as the system that switched (`discreteChanges`, `nameSystems`): a ring's grids, a pass coming on, the sea's levels. Both pictures of a flagged step are saved side
by side, the flagged regions outlined, with what switched written under them.

Diagnosis options: `--only-from km --only-to km` (a band of the schedule), `--keep` (every picture), `--dump km,km` (the read-outs at those steps), `--pick "x,y;x,y"` with
`--dump` (what the world is under those pixels: wet, relief, the floor, the river), `--off name,name` (the renderer's methods by those names do nothing), `--query "flag=0"`
(a page flag; a default flag set to 0 is taken out).

## What it found, and what was done

All on the card's path, all in `src/flight/gpu-ground-glsl.js` / `gpu-ground.js` (the near ground), `gpu-sea-glsl.js` (the near sea) and `gpu-ocean-glsl.js` (the ball of a world
with seas). Nothing in `gpu-worlds*`, `gpu-terrain*` (terrain version 3) or the processor's path was touched.

1. **The grain's seam that swept the ground** (golden world 15 km, generated world 22 km). The grain is two crossfaded scales; each 64-texel tile of a scale is a window at a
   random offset and turn hashed with a salt. The salt was the slot's (1 for the finer, 2 for the coarser), so where the footprint crossed a power of two and the finer slot handed
   its scale to the coarser one, the same scale's tiles were turned another way: a straight seam at a fixed distance, sliding across the ground as the eye came down. The salt is
   the scale's own now (`64 + lo`, `65 + lo`; broad `130 + lo`, `131 + lo`).
2. **The far sea over low land** (from 300 km down; the big pale lobes over the Ganges plain at the golden site). A ring's triangle is a flat chord, under the sphere by its sagitta
   (tens of meters on the outer rings' cells, over a km on the outermost), so ground a few meters over the sea's level lay under the far sea's exact sphere, and the sea was drawn
   over it: pale water lobes that came and went as the rings refined. Each fragment's depth is now taken on the surface its corners' heights make (the point lifted along the
   world's up by the sagitta, worked from small numbers only: the ring's middle, its height (`RING + 2 * MAXG`, `w`, new) and the point from it, in a form float32 keeps on rings
   hundreds of km across). A stitched ring's odd rim vertices are handed to the shader at the height they are drawn at (the middle of the two beside them: `crispVerts` `hD`, `hTD`),
   so the two rings' surfaces meet; `h` itself stays `relief()`.
3. **Beach sand on low ground far from the sea** (pale flat polygons). The crisp look laid a beach on any ground under 9 m; 15% of real:sol Earth's land is a plain 3 to 9 m up,
   most of it far inland. A beach now needs a corner of the triangle in the sea.
4. **The haze jumping at a coast** (Earth coast, 18 km: the whole land's haze in one frame, x36 its neighbors). The haze counted a point at no more than the ground's height *under
   the eye*: a plateau was held at the sea's level while the eye was over the water and let go once it crossed the coast. The point's own height is used (hazeFloor still eases it
   to the sea's level from high up, so the ball's look at the handoff is as it was).
5. **Rivers popping in at the handoff** (blue spots at 292 km): the ball has none. They grow in from nothing at the handoff to all of them a fifth of the way down.
6. **The near sea's parabola** (`SEA_VS`): the water lay at `r^2 / 2R` under the eye's tangent plane, over the sphere by `r^4 / 8R^3` (4 m at 300 km out, 30 m at 500). Now the
   sphere's own drop. (It was not the cause of the lobes, item 2 was, but it stood over low land far out.)
7. **A map world's coast from orbit** (Earth): the ball blended sea and land by the mask's bilinear share over a whole 104 km texel, a shore a hundred km wide. Now the mask's
   half-way contour, anti-aliased over the pixel's footprint (a pixel wider than a texel keeps the share as it was).

## Before and after (SwiftShader, 320 steps, flagged steps / worst ratio by band)

| world | | 30,000-300 km | 300-20 km | 20-2 km | 2 km-50 m |
|---|---|---|---|---|---|
| Earth (golden site) | before | 0 | 5, x19.8 | 2, x3.3 | 0 |
|  | after | 0 | 10, x7.5 | 0 | 0 |
| Earth, a coast | before | 3, x3.2 | 7, x36.5 | 1, x34.3 | 0 |
|  | after | 4, x3.5 | 6, x31.0 | 0 | 0 |
| Mars | before | 0 | 1, x5.6 | 0 | 0 |
|  | after | 0 | 1, x5.6 | 0 | 0 |
| a generated world (mw1:-1.-7.3.2 p4) | before | 0 | 3, x4.9 | 0 | 0 |
|  | after | 0 | 1, x4.9 | 0 | 0 |
| a water world (mw1:-8.-8.-3.1 p1) | before | 0 | 0 | 21, x17.9 | 31, x17.1 |
|  | after | 0 | 0 | 20, x18.2 | 31, x19.4 |

The golden site and Earth's coast were flown with the tool as it is (heights over the site's ground); Mars, the generated world and the water world with its earlier placement
(heights over the ground under the eye, which jumps at a cliff), before and after alike. "Before" is main at 72f69980 with the same tool.

Pairs: `before/<world>/stepNNN-<km>km.png`, `after/<world>/...` (both pictures of the step, the flagged regions in red, what switched under them); the numbers, the whole curve
and every flag's read-outs in `before/<world>.json`, `after/<world>.json`. The water world's pairs are its six worst only (it had 52).

## The handoff's crossfade (2026-12-26)

The biggest step left was the handoff itself, at min(300 km, 8% of the radius): the ball (`gpu-ocean*`, `gpu-worlds*`) gave way to the near world (the ground's rings, the near sea's passes,
the clouds' sheet, the lakes) in one frame. It is now a crossfade over a band of heights, card only (`src/flight/handoff-fade.js`, `tests/handoff-fade.test.mjs`; `?handfade=0` gives the old
switch for pictures).

- **A dithered fade, not alpha.** Every pass draws by depth into the frame's own color and depth targets and the near world is several passes over each other (the ground, the sea over it, the sheet
  over both): blending each over the ball would count the ball twice where the sea goes over a ground already blended, and a card whose depth is packed into RGBA8 would blend its bytes. Instead
  each pixel is wholly the ball's or wholly the near world's, by one 4 x 4 ordered threshold (the unified terrain's `bayer4`) against the band's share k: from 0 at the handoff to 1 at half its
  height (300 to 150 km on Earth), smooth in the logarithm of the height. The ground's rings, the far and near sea, the sheet from above and below, the cloud volume (and its half-size march's
  upsample), Blackwater's storm and the lakes all discard the same pixels (`hoBall`), so nothing doubles: the ball's own clouds stay on its pixels and the sheet is on the others. The threshold is a
  uniform holding the *ball's* share, so a program nobody set draws as before. No readback, no new pass.
- **The ball in the band is the ball from above the handoff.** Under the handoff the ground's world's ball is set up at the lowest the ground goes (R - 1.15 x the relief: `sphereSetup` meshed),
  ten kilometers of parallax away from the picture it was a frame before. In the band it is set up at R as above, and only its depth is taken on the lower sphere (`zR`, both balls' shaders), so its
  pixels are the old ball's and the near world still lies in front of it. Should the card not draw it, the processor draws the ground's own ball and there is no band that frame.
- **A map world's coast (Earth, terrain version 1).** The game's sea (`wetAt`, what the mesh's vertices find) is the mask's nearest texel, its column by floor and its row by round: a box half a texel
  east of the texel's middle the ball's bilinear contour was centered on (52 km on Earth's equator). The ball now reads the mask half a texel west, from orbit down (its smooth contour agrees with
  `wetAt` at 94% of coastal samples, the old read at 76%; read as boxes it is `wetAt` exactly), and through the band its contour leans toward the boxes, a third of the way and a bit at the band's
  foot, because that is what the mesh's coast is (`wetAt`'s boxes at its vertices, rounded by its outer rings' cells). Measured on Earth's coast, ball alone (`?handk=0`) against mesh alone
  (`?handk=1`), the share of pixels where one has water and the other land: 5.5% -> 2.5% at 300 km, 8.4% -> 4.1% at 160 km (the boxes themselves: 3.2% and 4.6%; the contour moved but not
  sharpened: 2.5% and 4.4%). Version 2 and up and the plate worlds keep their read (theirs is `wetAt`'s contour already). `?handcoast=0` gives the old read.

| world (SwiftShader, 320 steps) | | 30,000-300 km | 300-20 km | 20-2 km | 2 km-50 m |
|---|---|---|---|---|---|
| Earth (golden site) | before | 0 | 10, x7.5 | 0 | 0 |
|  | after | 0 | 7, x3.4 | 0 | 0 |
| Earth, a coast | before | 4, x3.5 | 6, x31.0 | 0 | 0 |
|  | after | 5, x5.2 | 5, x3.7 | 0 | 0 |
| a generated world (mw1:-1.-7.3.2 p4) | before | 0 | 1, x4.9 | 0 | 0 |
|  | after | 0 | 0 | 0 | 0 |

"Before" is main at b5071633, "after" this change, the same tool and the same day. The handoff's step itself is no longer flagged on any of the five worlds (golden x7.5, Earth's coast x31, the generated world x4.9 before). What is left over 300 km on Earth's coast (830 to 1,020 km, worst x5.2) was there before (x3.5, at twice the change: 9.2 levels against 4.2 now; its neighbors are quieter now, so the ratio is higher); under 300 km every flag left is one region of two to four levels, the lake wedges and the 20 km and 47 to 68 km ones listed below, as before. Mars and the water world were flown over 1,500 to 15 km
only: no flags (Mars x5.6 before, with the tool's older placement). Pairs: `handoff-fade/before/<world>/`, `handoff-fade/after/<world>/`, the numbers in `handoff-fade/<tag>/<world>.json`. The band
itself, before and after, every few steps: `handoff-fade/band-golden.png`, `handoff-fade/band-earth-coast.png` (the dither shows only where the two pictures differ: the mesh's lakes and rivers).

## What is left (and why)

- **The handoff at 300 km**: crossfaded since 2026-12-26 (above). What the band still shows is what only the mesh has: its rivers (growing in from the handoff), its lakes of less than a texel
  and, on Earth, a coast that still differs from the ball's on 2.5 to 4% of the pixels (the outer rings' cells round wetAt's boxes by their own size, which the ball can only approximate). They come in a sixteenth of the pixels at a time over 150 km instead of at once.
  The 4 x 4 pattern is visible in those places for the band's length at 320 x 180; no real card has flown it.
- **Lake wedges below the handoff** (golden x2.6 to x3.6, one region each, from 280 to 21 km; there are more of these small flags after than before, 9 against 6, because the big lobes that covered them all the way down are gone): the same small waters sampled by each ring's vertices, coming and going as the rings
  refine. A per-pixel water contour (the mask's, as the ball has it) would cure them; terrain version 2 has one for wetAt.
- **The water world** is flagged where the eye flies through its cloud layers (from 10 km down): entering and leaving a cloud, not a level switching. The layers' half-size march
  shows as blocks in the pairs; not looked at here.
- Frame times here are SwiftShader's; no real card has flown this tool.
