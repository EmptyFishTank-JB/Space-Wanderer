# The clouds' thin edges, smoothed (the cloud-speck fix, 2026-12-27)

On the owner's RTX the sky showed **gray blocky specks** at the thin edges of broken cumulus, in every picture and every weather. They came from the layered clouds' march (`src/flight/gpu-cloud-layers-glsl.js` `SEA_FS_CLOUDL`), not the rain: the march runs at half the picture's size with a **fixed per-pixel jitter** of its first step (a white-noise hash). Where a cloud is thin, its lumps are smaller than a step, so each half-size pixel either hits one (a dense, often shaded, sample) or misses it, and two neighbors were as likely to agree as not. The upsample took the four nearest samples, so every hit became a 2 x 2 block: a speck. `?cloud3d=sheet` hid them only because it draws no volume.

## The fix (on by default; `?cloudsmooth=0` gives the old look)

1. **The jitter** (`SEA_FS_CLOUDL`): interleaved gradient noise (any 3 x 3 of pixels holds nine evenly spread offsets) plus four tenths of the old hash. Pure gradient noise drew a regular crosshatch where hits were sparse (thin cumulus from above); the share of the hash breaks the lattice and keeps most of the spread. Still fixed per pixel: no temporal noise.
2. **The soft filter** (`SEA_FS_CLOUDL_UP` `c3Soft`): the upsample's color takes 6 x 6 half-size samples instead of four, each weighted as before by how near its surface's depth is to the pixel's (a hull's or a ridge's edge keeps its cloud on its side) and, where both are cloud, by how near the two clouds start (a near cumulus's edge over a far deck stays its own), under two Gaussians: sigma 0.8 of a half-size sample where the cloud is opaque (its body's texture kept, the sparkle of the jitter in sunlit tops averaged) and 1.4 where it is thin (a broken edge's few hits become the soft veil they stand for). The depth draw (the four nearest's pick) is unchanged.

The march is untouched (the jitter is a formula either way). The upsample reads the march's second target (already made, now bound on unit 14 for the color draw too): 72 fetches a pixel at the picture's size instead of 8, one draw as before, **no readback**. `gpu-cloud3d.js` `cloudSmoothOn()` is the switch (`window.__cloudSmooth` wins where set: the tool's way to switch inside one held frame). The old full-size volume (`?cloudlayers=low`, `SEA_FS_CLOUD3D`) is not changed.

The filter keeps the cloud's light: with bloom, light shafts, depth of field and FXAA off (`--plain`), the mean luma of the thin cloud's pixels is the old one's within 1% (cab 195.1 → 195.7, km10 138.8 → 140.0, orbit 110.9 → 110.2; `plain.json`), and the speckle's energy falls as at HIGH (to 1.4%, 8.7% and 3.8%). At HIGH the old specks were bright enough to bloom, so a broken field read brighter than its cloud; without them it reads 1 to 12% dimmer in luma (the `mean` column), which is the cloud as drawn.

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

## Numbers (`numbers.json`; `timing.json`, `plain.json`)

The metric (`tools/speck-metric.mjs`), at 320 x 180, over the thin cloud's pixels (the march's own half-size opacity read back by the tool, box-blurred over 5 x 5, between 0.03 and 0.9, and at least two pixels from anything nearer than 3 km in the finished frame's depth: the rover, a hull, a plant): **speckE**, the mean square of the luma less its 3 x 3 median (the high frequencies a median removes: isolated specks, not edges); **specks**, the share of those pixels more than 10 levels off their 3 x 3 median; **hf**, the mean square of the luma less its 3 x 3 mean (all high frequencies, the cloud's own edges too); **pre**, speckE on the frame before the film's look (no bloom, no HUD, no glass).

| view | speckE before → after | specks before → after | pre speckE | hf |
| --- | --- | --- | --- | --- |
| ground | 3.73 → 0.34 (0.09) | 1.05% → 0% | 4.93 → 0.14 | 3.91 → 0.47 |
| cab | 14.89 → 0.78 (0.05) | 4.58% → 0.07% | 21.74 → 0.85 | 11.95 → 0.91 |
| cockpit | 128.3 → 123.1 (0.96) | 5.73% → 3.90% | 10.93 → 2.14 | 166.7 → 160.8 |
| km1_5 | 12.04 → 3.55 (0.29) | 2.90% → 0.41% | 15.37 → 3.93 | 26.9 → 11.1 |
| km4 | 33.74 → 12.65 (0.37) | 8.31% → 2.55% | 52.59 → 18.75 | 51.2 → 18.8 |
| km10 | 65.4 → 8.43 (0.13) | 15.1% → 1.49% | 106.3 → 10.1 | 90.8 → 11.5 |
| km60 | 81.9 → 5.2 (0.06) | 17.9% → 0.41% | 124.9 → 6.4 | 99.2 → 6.6 |
| orbit | 113.2 → 4.9 (0.04) | 20.9% → 0.32% | 171.8 → 6.0 | 133.2 → 5.6 |

The cockpit's screenshot numbers are dominated by the HUD's lines and the glass, drawn after the frame (not in its depth); its frame before the film's look (pre) drops 5 times. At 1.5 and 4 km the remaining energy is mostly the cumulus's real sunlit edges at the horizon.

Cost: the march is the same; the upsample's color draw alone, timed by the tool over the held frame (SwiftShader, so only the ratio means anything): see `timing.json` (`upsampleMs`: old, soft). On the owner's card the draw is 57,600 pixels of 72 fetches: well under a tenth of a millisecond against the march's several. The whole frame's time on SwiftShader (`frameMs`) moves by its own noise.

## Commands

```
node tools/cloud-speck-shots.mjs [--only ground,cab,...] [--time] [--plain] [--json file] [--out dir]
node tools/cloud-speck-shots.mjs --realgpu --time --json docs/worlds/cloud-specks/numbers-rtx.json --out docs/worlds/cloud-specks/rtx
```

`--realgpu` runs the machine's Chrome on its own card (tools/browser-launch.mjs). The test is `tests/cloud-speck.test.mjs` (the switch, the shaders' structure, no readback in the draw, and a model of the fix on the processor cutting a thin edge's speckle energy to under 15% with its mean kept).

## What is left

- The filter is spatial only. Temporal accumulation with reprojection (the TODO's) would converge the thin edges further without the softening, at the cost of history targets and ghosting on fast motion; not built.
- At 1.5 to 4 km some sparkle stays inside sunlit tops near the horizon (the narrow Gaussian where the cloud is opaque). A wider kernel there would soften the tops' texture too.
- The specks' source is undersampling: thin lumps smaller than a step. A density prefiltered by the step's length (in `gpu-cloud-wx-glsl.js`'s density) would fix it at the source; left alone here (that file is the weather work's).
