# Temporal anti-aliasing (TAA) and temporal upscaling (TAAU)

Built 2026-12-31 on SwiftShader (no real card here); **untested on the owner's RTX and in play**. Card only: the processor path draws what it drew.
Code: `src/render/taa.js` (the numbers, Node-testable), `src/render/gpu/taa-gl.js` (the two passes), `src/flight/render-post.js` (`taaBegin`, `taaOnCard`,
`taaThings`, `taaVolume`, and where the resolve sits in `gpuTail`), `src/render/app.js` (the drawn scale, `fx.taa`), `src/render/graphics.js` (the settings).
Tests: `tests/taa.test.mjs`. Measuring: `dev/taa-shots.html`, `node tools/taa-shots.mjs [--realgpu]`.

## Settings

- **ANTI-ALIASING** gains **TAA**. At a render scale over 1X: jitter, the full resolve and a light sharpening. **At 1X it is the still mode**: no jitter,
  the history fetched pixel for pixel (no resampling blur), the new frame a quarter of the mix, no sharpening: only the shimmer between frames is calmed and
  the hard pixel look stays. No preset sets TAA (the presets are the owner's; 1X stays as it was by default).
- **RENDER SCALE** gains an upscale choice for each offered scale over 1X: **1.5X FROM 1X** and **2X FROM 1X** (with the scales past 2X disabled by the owner,
  2026-12-22, `SCALE_MAX_ENABLED`). The 3D is drawn at half the output scale (to a half step: `taa.js upScaleOf`) and rebuilt at the output's size from the
  jittered frames before. Raise `SCALE_MAX_ENABLED` and **4X 720P FROM 2X** and **6X 1080P FROM 3X** appear by themselves. For measurements at any scale:
  `?rscale=6&taau=0.5` (or `0.67` for 1080p from 720p); never kept.
- Where it applies: the pilot's flight views (the card's flight frame, `walk.hooks.flying()`). Walking (the interior is drawn on the screen as a cover, with no
  depth and no jitter of its own) an upscale draws at its output scale as before and TAA falls back to FXAA. A frame the card can't end (the processor's
  effects) also ends without it; an upscale then scales its smaller picture up smoothly.
- Dev: `?taa=0` off, `?taa=1` on at any scale, `?taajitter=0` (no jitter: a measurement), `?taasharp=0..1`.

## How it works

**The jitter is a turn of the camera.** Each frame the camera's axes are turned by a Halton (2, 3) point inside a drawn pixel (`jitterCam`: jx / focal,
jy / focal; 8 points native, 16 when upscaling). Every pass of the frame, the card's and the processor's, the sky's points, the models, the cab's cockpit, is
jittered the same way with no change to any of them: there are dozens of passes with their own projections, and a turn reaches all of them. A turn about the
eye moves the picture by the same homography whatever the depth, so the resolve undoes it exactly (`resolveMats` MJ). The move is the jitter at the picture's
middle and grows as 1 + x²/F² toward the edges (a hair more in the corners): harmless.

**The resolve** (`taa-gl.js RESOLVE_FS`, one pass at the output size, after the world, the cab and the overlays, before bloom, the float frame's tone pass,
sharpening, motion blur and the palette): for each output pixel
1. its ray found in this frame's jittered picture; the 3 x 3 drawn pixels round it gathered: a Gaussian in output pixels (exp(-2.29 d²), Blackman-Harris's
   width) for the new sample, their mean and spread in YCoCg for the clip box, the nearest depth (a thin thing's edge moves with the thing);
2. its point found from the depth (1/z, m) and carried back to the last frame: the static world by the camera's move; anything inside one of up to 16
   **motion spheres** by that sphere's rigid move (`taaThings`, `motionList`: the scene's models by their world frames, radii from the card's own plan; the
   cockpit by the craft's frame round the eye; the stations near by their spin; the worlds near by their spin and orbit, so the ground under a camera that
   turns with a world, its clouds and its air, are not seen as moving). Written P' = P + E P + t with E and t worked out in doubles, so a world's center
   millions of meters off keeps a centimeter in float32. The sky (depth 0) moves by the camera's turn; the cab's 2D art (depth 1000) stays put;
3. hidden last frame? The last frame's depth (kept on the card, a blit) at that point against the depth the point would have had (12%): if not, or off the
   picture, it starts again from this frame (the upscale: the drawn picture's own smooth upsample);
4. the last output read there (Catmull-Rom, five bilinear taps; still mode: the texel), clipped into the box (mean ± 1.25 σ, tighter as the picture moves,
   inside the nine's min and max), mixed with the new sample by its share (alpha 0.1 at a native scale; scaled by how near a drawn sample fell when upscaling,
   so it averages 0.1; 0.06 with the eye in a giant's air or a cloud deck; more when the picture moves fast, less smear). All mixing on tone-mapped colors
   (c / (1 + luma), undone after): a single bright pixel does not flicker the average.

Then **the sharpening** (0.3 native, 0.5 upscaled, none at 1X): the pixel less the mean of its four neighbors, kept inside their range (no halos), on the
output only, never fed back. The night vision's grain and the camera's shake are put on after the resolve (neither is in the world).

**Zero readbacks**: two passes and a blit a frame; the textures are two history textures (RGBA16F, linear) at the output size, the last depth (R32F) at the
drawn size and the output frame (the frame's color mode). Programs built on the loading screen's warm list (`taa`). FXC-friendly: the 3 x 3 loops and the
sphere loop are made un-unrollable (`noUnroll`), with only `texelFetch` inside them (`tests/taa.test.mjs`); both shaders pass glslangValidator as ES 3.00.

## Measured (SwiftShader, 2026-12-31: a software renderer, its times are not a card's)

`node tools/taa-shots.mjs --shots plants,rover,station,dogfight,giant --modes off,fxaa,taa,up --n 24 --warm 8` at 2X (640x360; `up` is 2X FROM 1X).
**res** is ripple-sweep.mjs's change the motion does not explain (each pixel's point, from the reference's depth, found in the last frame; over the pixels
whose motion the reference itself explains): shimmer, crawling, swimming. **err** is the mean difference from a reference drawn at 4X and averaged down
(blur, ghosts and aliasing together), **ghost** the share of pixels more than 32 levels off it. Lower is better in all three. TAA and the upscale are the
final code's (`--tag t6`); off and FXAA are unchanged by it (`--tag t2`).

| shot | off res / err / ghost | FXAA | TAA | 2X FROM 1X |
|---|---|---|---|---|
| plants (Earth, trees, the camera sliding) | 1.18 / 7.75 / 9.64% | 0.94 / 7.27 / 8.76% | **0.42 / 6.78 / 7.49%** | 0.61 / 7.21 / 8.06% |
| rover (driving among boulders, followed) | 1.00 / 3.70 / 1.36% | 0.87 / 3.54 / 1.06% | **0.77 / 3.39 / 0.77%** | 0.98 / 3.68 / 1.20% |
| station (drum turning, traffic) | 0.53 / 2.54 / 2.40% | 0.48 / 1.97 / 1.46% | **0.22 / 1.82 / 0.84%** | 0.30 / 2.71 / 1.58% |
| dogfight (seven ships at 80 m/s; rerun 2027-01-02 on the merged main) | 0.96 / 3.27 / 3.08% | 0.86 / 3.33 / 2.56% | 0.83 / 4.00 / 2.37% | 0.95 / 5.49 / 3.45% |
| giant (Mavis 1102's tops, 300 m/s) | 0.30 / 0.09 / 0% | 0.30 / 0.09 / 0% | 0.30 / 0.28 / 0% | 0.32 / 0.39 / 0% |

At **1X** (`--scale 1`, the still mode against off): plants 1.18 / 8.41 / 10.65% to **0.63 / 7.96 / 9.74%**, station 0.47 / 3.21 / 3.21% to
**0.26 / 2.51 / 1.96%**, the squares as hard as before (`shots/x1-*.png`: off, TAA, the reference). Single-pixel stars and lamps come out a little dimmer.

- TAA roughly halves the shimmer on the plants and the station and comes closest to the reference everywhere it ran. The motion spheres held the rover and
  the turning drum and its traffic without trails. Sheets: `shots/t6-*.png` (TAA, 2X FROM 1X, the reference, each with a 3x middle under it),
  `shots/off-fxaa-plants.png` (off, FXAA, TAA, upscale, the reference, before the two fixes below).
- The upscale draws a quarter of the pixels. Its shimmer is lower than off's on the plants and the station, its error about off's. Two fixes made it
  converge: the hidden-last-frame test now looks at the same 3 x 3 reach as the nearest-of-nine depth (a 2 x 2 rejected edge pixels nearly every frame, so they
  showed the drawn picture's stair-steps: held still, res 0.97 to 0.70, `shots/hold2-plants.png`), and its own share (0.07, a longer window). TAA itself
  gained too (plants 0.47 to 0.42).
- The giant's air: no change in shimmer, and a higher "error" only because the reference is as blocky as the picture (the air is marched in blocks) while
  TAA softens the blocks' edges. **There is no ray-march noise to smooth there**: the giant air's march has no per-pixel jitter (its rays step in layers).
  The layered clouds (rocky worlds) do: a fixed interleaved-gradient-noise jitter, "stable, no temporal noise" by design, averaged by an edge-aware filter
  (`gpu-cloud3d.js cloudSmoothOn`). TAA cannot integrate a fixed pattern; offsetting it by the frame index while TAA is on, and then fewer steps, is the
  follow-up (in `gpu-cloud*` and `gpu-sea-draw.js`, files another session was working in: not touched here, TODO). Not measured.
- The dogfight (`shots/dogfight.png`): TAA lowers the shimmer and the trails (ghost 3.08% to 2.37%, all seven ships followed by their spheres) but its mean
  error is higher than off's: the drives' plumes (additive glows riding fast ships) come out with comb-like stripes in TAA and more in the upscale, and the
  small ships' edges are softer. **Open**: the plumes want their own handling (a lower history share where the pixel is a glow, or the plume drawn after
  the resolve). The reference there also shows the new engine smoke trails that the measured renderers had not yet built up: a harness effect on every mode.
- **Frame times** (`--times-only --time-shots plants,station --time-scales 2,4,6`, median ms, `shots/times-swiftshader.json`): plants 4X off 424 / TAA 718 /
  4X FROM 2X 465, 6X 1046 / 1797 / 1207; station 4X 829 / 1318 / 741, 6X 1439 / 1918 / 1439. On SwiftShader the resolve (about 30 fetches an output pixel)
  runs on the processor and costs hundreds of ms at 1080p, so these say nothing of the card: the RTX run below is the measurement. Zero readbacks added
  (the frame's own counts with TAA on: 0 on the station; the plants' 1 is there with TAA off too).

## On the RTX (the coordinator's)

    node tools/taa-shots.mjs --realgpu --shots plants,rover,station,dogfight,giant --modes off,fxaa,taa,up --n 40 --tag rtx --out docs/taa/rtx
    node tools/taa-shots.mjs --realgpu --times-only --time-shots plants,giant,station --time-scales 2,4,6 --time-modes off,taa,up --tag rtx-times --out docs/taa/rtx
    node tools/taa-shots.mjs --realgpu --shots plants --modes off,taa --scale 1 --tag rtx-1x --out docs/taa/rtx      (the 1X still mode: hard pixels kept)
    node tools/taa-shots.mjs --realgpu --shots plants --modes up --hold --tag rtx-hold --out docs/taa/rtx           (the upscale's convergence, view held)
    node tools/golden-run.mjs --realgpu --storage '{"space-wanderer.graphics": {"aa": "taa", "renderer": "gpu"}}'   (the game flown with TAA: 0 readbacks)

`time` reports each mode's median and 90th percentile frame at 2X, 4X (720p) and 6X (1080p), the upscale drawn at 1X, 2X and 3X; the resolve's own cost is
the difference between `taa` and `off` at the same scale (target: well under 1 ms at 1080p on the 3060 Ti). In play: fly low over the plateau and among
traffic with TAA at 2X and with 2X FROM 1X; look for trails behind ships, a soft cockpit, the lamps' pinpricks, and the stair-steps above.
