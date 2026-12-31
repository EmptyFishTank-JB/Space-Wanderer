# The ripples on the giants in gravity cruise (2026-12-30)

The owner, on the RTX with the card renderer, over the ice giant Gauss 2724 f beside Mavis 1102: "the ripples that are visible on the planet surface as you get closer or
further away in gravity cruise. Those ripples need to be eliminated."

Built on SwiftShader; **untested on a real card and in play**. All numbers below are SwiftShader pictures (the card's arithmetic is the same; its times are not measured here).

## Found

Rings round the point under the eye, slightly flattened ellipses, sliding in or out as the distance changed: plainest from about 3,000 km down to 300 km over the ice giant,
fainter on Mavis 1102 (whose bands are busier), strongest of all on a generated giant. They were drawn by the giants' card shader (`src/flight/gpu-giant-glsl.js`), and the A/B runs (`tools/ripple-sweep.mjs --ab`)
pinned them to one line:

```glsl
la1 = max(250.0 * kx, kmPx * 30.0)
```

The fine amplitude noise under the ridged streaks (`A1`: how strongly the fine streaks show) was sampled at a size tied to each pixel's km, never finer than 30 pixels. A pixel's km
grows with its distance from the point under the eye, so the noise's lattice was stretched in rings round that point, and every change of distance moved them: the ripples.
(Turning the streaks off removed them; the relief's light, the billows, the air's volume and the footprint floor did not change them. With `la1` held still the rings were gone.)

The streaks themselves also beat a little against the pixel grid: thin ridged hairs sampled once at each pixel's middle (their creases have detail at every size).

The other world types (a rocky world, the water world, Tamsin) are drawn by other shaders (`gpu-worlds-glsl.js`, `gpu-ocean-glsl.js`) and their numbers did not change; nothing
like the rings shows in their pictures (see "Left").

## Fixed (card only)

`src/flight/giant-lod.js` (GLSL and its float64 twins), used by `gpu-giant-glsl.js`:

- **The amplitude noise at a continuous level of detail (`lodNoise`).** Its octaves are fixed on the world (250 kh times 2^k km); the two either side of the size the pixel wants
  (30 pixels, as before) are crossfaded by where it falls between them, the contrast kept (divided by the root of the weights' squares). The pattern stays put on the clouds
  however the ship moves; close in (where the pixel wants 250 kh or less) it is exactly the noise it was. Both places it was used (the band's air and a vortex's) take it.
- **The streaks filtered over each pixel (`streakOct`).** Each streak octave's value and slope (for the ridges' light) are the mean over the pixel's footprint along the
  streamline label: a tent of 8 taps, its half-width the pixel's span in the label (|dchi/dx| + |dchi/dy|). An octave whose cell is 64 times the footprint or more takes one tap
  (the difference is under a hundredth of its range). What a pixel can show is as sharp as before; what it cannot no longer folds back.

The processor's picture keeps its own streaks and `A1` (`giantflow.js`; the owner's rule: the card leads, the processor draws what it drew).

## Measured

`node tools/ripple-sweep.mjs [--realgpu]`: a smooth approach over each world, 200,000 km to the cloud tops (or the ground) in 240 frames spaced evenly in log distance and back
up, the clock held, through `dev/giant-shots.html` (the game's own flight renderer, 320 x 180). For each frame, **the residual**: each pixel's point on the ball found in the last
frame through its camera and its color there compared. A pattern fixed on the world gives about 0 however the view moves; one that swims, slides or pops does not.
Levels of 255, the mean over the ball's pixels (away from its limb).

| ice giant, km | before | after |   | Mavis 1102, km | before | after |
|---|---|---|---|---|---|---|
| 10,000-30,000 | 0.71 | 0.67 | | 10,000-30,000 | 1.03 | 0.87 |
| 3,000-10,000 | 0.89 | 0.65 | | 3,000-10,000 | 1.13 | 0.92 |
| 1,000-3,000 | 0.95 | 0.61 | | 1,000-3,000 | 1.08 | 0.88 |
| 300-1,000 | 0.97 | 0.67 | | 300-1,000 | 1.47 | 1.41 |

A generated giant (Brask 9622 j, p9 of mw1:0.0.0.14; the owner, 2026-12-31: the ripples are over the gas giants, check them all): 10,000-30,000 km 1.26 to 0.92,
3,000-10,000 km 1.47 to 0.85, 1,000-3,000 km **1.73 to 0.85**, 300-1,000 km 1.56 to 1.00; the whole approach 1.517 to 1.163 (`before-gen.png`, `after-gen.png`).

(`before-*.json`, `after-*.json` here; the whole approach: ice giant 0.995 to 0.867, Mavis 1102 1.236 to 1.139, the far disc's limb pixels and the air close in weighing on both.)
Over 1,500 to 500 km in 40 frames (`before-close-ice.json`, `after-close-ice.json`): **1.058 to 0.586**. In the A/B runs (80 frames over the same span, the streak filter in
place first) the filter alone gave 0.67, the level of detail alone 0.59, both 0.43.

Pictures: `before-ice.png`, `after-ice.png`, `before-mavis.png`, `after-mavis.png` (every 40th frame down and back up; under each frame its residual, x8), and
`before-close-ice/`, `after-close-ice/` (1,500 to 500 km, 3x: the rings in `before-close-ice/026-721km.png`, none in `after-close-ice/026-721km.png`).

Below about 100 km over the ice giant the residual is mostly parallax (the cloud tops stand over the ball the measure reprojects onto) and the air's screen-fixed dither; nothing
ring-shaped shows there. The ball's handover to the air's volume near 500 km over Mavis runs a little higher (0.75-0.92 against 0.43 round it, in 0.6% steps) but with no step.

Guard: `tests/giant-lod.test.mjs` (the level of detail is the old noise close in, has no step at an octave's edge and keeps its contrast mid-blend; the streak filter is the one
sample at a nil footprint, has no step at its one-tap threshold and folds back less; the shader carries both and no noise sized by the pixel's km).

## On the RTX (the coordinator)

```
node tools/ripple-sweep.mjs --realgpu --worlds ice,mavis,gen --n 240 --back --tag rtx-after --out docs/ripples
node tools/ripple-sweep.mjs --realgpu --worlds ice --n 40 --every 13 --alt0 1500 --alt1 500 --frames --tag rtx-close --out docs/ripples
node tools/giant-perf.mjs --realgpu --only orbit
```

The first two should show no rings in the frames and residuals near this table's "after"; the third is the frame time from orbit and high up (the shader does up to 8 more hash
lookups per streak octave near the pixel's limit and one more value noise a pixel). Then in play: gravity cruise in and out over Gauss 2724 f and Mavis 1102.

## Left

- **The processor's picture** keeps the rings (`giantflow.js` cornerAt's `la1`, its streaks sampled once a pixel). Giving it `lodNoise` is a two-line change if the owner wants it.
- **Tamsin and the water world:** their residual (1.3-1.8) did not change; it is mostly the sea's light changing with the angle of view (which runs round the point under the eye)
  and 8-bit steps of smooth gradients sliding; x32 it shows faint fringes near the point under the eye, invisible in the pictures. Their shaders (`gpu-ocean-glsl.js`, the seas)
  were not touched.
- **A rocky world in the harness** switches from the ball to a blocky ground at min(300 km, 0.08 R) (`render.js groundBody`): the harness has no card ground. In the game (card
  ground on) the same approach shows no step (checked at 150, 145, 141, 138 km over Gauss 2724 d).
- The tool's harness has the giants' scenes and the bodies of Mavis 1102's system only; other systems' worlds need a scene added in `dev/giant-shots.js`.
