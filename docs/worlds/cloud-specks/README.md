# The clouds' thin edges, smoothed (the cloud-speck fix, 2026-12-27)

On the owner's RTX the sky showed **gray blocky specks** at the thin edges of broken cumulus, in every picture and every weather. They came from the layered clouds' march (`src/flight/gpu-cloud-layers-glsl.js` `SEA_FS_CLOUDL`), not the rain: the march runs at half the picture's size with a **fixed per-pixel jitter** of its first step (a white-noise hash). Where a cloud is thin, its lumps are smaller than a step, so each half-size pixel either hits one (a dense, often shaded, sample) or misses it, and two neighbors were as likely to agree as not. The upsample took the four nearest samples, so every hit became a 2 x 2 block: a speck. `?cloud3d=sheet` hid them only because it draws no volume.

## The fix (on by default; `?cloudsmooth=0` gives the old look)

1. **The jitter** (`SEA_FS_CLOUDL`): interleaved gradient noise (any 3 x 3 of pixels holds nine evenly spread offsets) plus four tenths of the old hash. Pure gradient noise drew a regular crosshatch where hits were sparse (thin cumulus from above); the share of the hash breaks the lattice and keeps most of the spread. Still fixed per pixel: no temporal noise.
2. **The soft filter** (`SEA_FS_CLOUDL_SOFT`, one draw between the march and the upsample, at the march's half size): each sample takes the 5 x 5 round it, each weighted by how near its surface's depth is to the sample's own (a hull's or a ridge's edge keeps its cloud on its side) and, where both are cloud, by how near the two clouds start (a near cumulus's edge over a far deck stays its own), under two Gaussians: sigma 0.7 of a sample where the cloud is opaque (its body's texture kept, the sparkle of the jitter in sunlit tops averaged) and 1.3 where it is thin (a broken edge's few hits become the soft veil they stand for). It writes a third half-size target (RGBA16F) that the upsample (unchanged: the four nearest, depth-aware at the full size) and the cockpit's veil read instead of the march's color.

The march is untouched (the jitter is a formula either way). The filter is 25 taps of the march's two targets at a quarter of the picture's pixels (14,400 at 1X): one draw more (4 for the layers, 3 with the switch off), one small target more, **no readback**. Its program has none of the sea's library and is built with the clouds' group outside the warm-up's staged list (`gpu-sea-draw.js` `addClouds`); where it will not build the march's own color is upsampled. `gpu-cloud3d.js` `cloudSmoothOn()` is the switch (`window.__cloudSmooth` wins where set: the tool's way to switch inside one held frame). The old full-size volume (`?cloudlayers=low`, `SEA_FS_CLOUD3D`) is not changed. (A first version filtered 6 x 6 samples at every full-size pixel inside the upsample: the same look, but 72 fetches at four times the pixels; on SwiftShader it doubled the layers' time, so the filter moved to the half size.)

The filter keeps the cloud's light: with bloom, light shafts, depth of field and FXAA off (`--plain`), the mean luma of the thin cloud's pixels is the old one's within 1.2% (cab 195.6 → 196.5, km10 138.8 → 140.5, orbit 111.0 → 110.4; `plain.json`), and the speckle's energy falls as at HIGH (to 0.6%, 6.3% and 3.0%). At HIGH the old specks were bright enough to bloom, so a broken field read brighter than its cloud; without them it reads 0.5 to 11% dimmer in luma (the `mean` column), which is the cloud as drawn.

## Pictures

`<view>-before.png` (`?cloudsmooth=0`), `<view>-after.png` (the default) and `<view>-pair.png` (the two side by side, 1.5 times the game's 320 x 180 at nearest): the same held frame (the clock frozen, real:sol's Earth, the rover put down where the star is 30 degrees up), HIGH preset at 1X, the film's grain off. SwiftShader.

| view | what |
| --- | --- |
| `ground` | the free camera 1.7 m up by the parked Beetle, a little up at the sky |
| `cab` | the Beetle's driver's seat |
| `cockpit` | a Kestrel's cockpit on the ground |
| `km1_5` | 1.5 km up, level: the cumulus's bases |
| `km4` | 4 km up, among the tops |
| `km10` | 10 km up, looking down on them |
| `km60` | 60 km up, oblique |
| `orbit` | 150 km up, looking down (the volume's share is small there, the sheet the rest) |

## Numbers (`numbers.json`, `plain.json`)

The metric (`tools/speck-metric.mjs`), at 320 x 180, over the thin cloud's pixels (the march's own half-size opacity read back by the tool, box-blurred over 5 x 5, between 0.03 and 0.9, and at least two pixels from anything nearer than 3 km in the finished frame's depth: the rover, a hull, a plant): **speckE**, the mean square of the luma less its 3 x 3 median (the high frequencies a median removes: isolated specks, not edges); **specks**, the share of those pixels more than 10 levels off their 3 x 3 median; **hf**, the mean square of the luma less its 3 x 3 mean (all high frequencies, the cloud's own edges too); **pre**, speckE on the frame before the film's look (no bloom, no HUD, no glass).

| view | speckE before → after | specks before → after | pre speckE | hf | mean luma |
| --- | --- | --- | --- | --- | --- |
| ground | 3.73 → 0.28 (0.08) | 1.05% → 0% | 4.93 → 0.07 | 3.91 → 0.38 | 239.9 → 238.9 |
| cab | 15.7 → 0.37 (0.02) | 4.43% → 0% | 23.0 → 0.22 | 12.3 → 0.54 | 224.6 → 222.2 |
| cockpit | 126.9 → 121.4 (0.96) | 5.71% → 3.91% | 10.8 → 1.91 | 166.4 → 159.9 | 204.8 → 202.5 |
| km1_5 | 12.0 → 2.59 (0.22) | 2.90% → 0.22% | 15.4 → 2.88 | 26.9 → 12.3 | 177.4 → 171.3 |
| km4 | 33.7 → 10.2 (0.30) | 8.31% → 1.83% | 52.6 → 12.9 | 51.2 → 20.7 | 189.2 → 179.2 |
| km10 | 80.2 → 6.29 (0.08) | 16.8% → 0.62% | 128.2 → 7.31 | 99.7 → 11.0 | 157.4 → 139.4 |
| km60 | 81.9 → 4.39 (0.05) | 17.9% → 0.21% | 124.9 → 5.10 | 99.2 → 5.78 | 139.8 → 125.6 |
| orbit | 113.2 → 4.12 (0.04) | 20.9% → 0.18% | 171.8 → 4.90 | 133.2 → 4.73 | 121.7 → 109.2 |

The cockpit's screenshot numbers are dominated by the HUD's lines and the glass, drawn after the frame (not in its depth); its frame before the film's look (pre) drops 5.6 times. At 1.5 and 4 km the remaining energy is mostly the cumulus's real sunlit edges at the horizon.

Cost (`numbers.json`, `upsampleMs`; SwiftShader on four processor cores, a software card that pays for every texture fetch, so these overstate the filter against the march): the upsample's color draw alone 1.5 to 2.7 ms; the soft filter and the same upsample 4.8 to 7.3 ms (+3.2 to +4.7); the layers' draws whole (march, filter, upsample, depth) 7 to 33 ms before and 10 to 38 after, +3 to +6 ms, within this card's run-to-run noise in some views (km60's came out lower). The whole frame (`frameMs`, 100 to 650 ms here) moves by its own noise. On the owner's card the filter is 14,400 pixels of 50 fetches from two targets that fit in its cache, against the march's thousands of noise taps a pixel: a few hundredths of a millisecond is the expectation, to be confirmed with `--realgpu --time`. If it is not flat there, the next cut is to skip the filter where the 3 x 3 round a sample is empty sky, or to split it into two 5-tap passes.

## Commands

```
node tools/cloud-speck-shots.mjs [--only ground,cab,...] [--time] [--plain] [--json file] [--out dir]
node tools/cloud-speck-shots.mjs --realgpu --time --json docs/worlds/cloud-specks/numbers-rtx.json --out docs/worlds/cloud-specks/rtx
```

`--realgpu` runs the machine's Chrome on its own card (tools/browser-launch.mjs). The test is `tests/cloud-speck.test.mjs` (the switch, the shaders' structure, no readback in the draw, and a model of the fix on the processor cutting a thin edge's speckle energy to under 15% with its mean kept).

## What is left

- The filter is spatial only. Temporal accumulation with reprojection (the TODO's) would converge the thin edges further without the softening, at the cost of history targets and ghosting on fast motion; not built.
- At 1.5 to 4 km some sparkle stays inside sunlit tops near the horizon (the narrow Gaussian where the cloud is opaque): the speckle there falls to a fifth to a third, not a twentieth. A wider kernel there would soften the tops' texture too.
- The cost on the owner's card is not measured here (see Cost).
- The specks' source is undersampling: thin lumps smaller than a step. A density prefiltered by the step's length (in `gpu-cloud-wx-glsl.js`'s density) would fix it at the source; left alone here (that file is the weather work's).
