# The ground materials' ruled stripes on terrain versions 1 to 3

*2026-12-27. Follows the planet generator's fix (`docs/terrain/planet/README.md`, "Fixed: the deserts' stripes"), which fixed version 4's generated ground only.*

## What was wrong

The ground materials (`src/flight/gpu-terrain-materials.js matEval`) repeat each material's 512 x 512 tile at four coarser scales (16, 256, 4,096 and 65,536 times its size, each turned by an integer matrix). Two tiles are ruled patterns (`MAT_RULED`): sand's ripples (a Blender wave, in its color and its height) and snow's sastrugi (a wave in its height only; its color is an fbm). Blown up, their waves came back as evenly spaced stripes tens of meters to kilometers apart, all at one spacing and one heading (the cube face's axes, not the wind). Sand shows them in color and in the light; snow shows them as bands of light and shade, from the tilt its height gives.

Found on versions 1 and 3 (the pictures below, materials baked; without the materials there is nothing to see):

- **Earth's deserts** (sand, a living world): the Great Sand Sea on version 3 and version 1. Strong diagonal bands running to the horizon over the real dunes, with ripples over them. The Rub' al Khali view is not sand on the map's color (dirt and dry grass), so it has none.
- **Earth's Antarctic plateau** (snow), versions 3 and 1: regular bands across the whole view.
- **Mars by its north cap**: Olympia Undae (81 degrees north; Mars is no living world, so its ground is regolith and dirt, but the pole's snow weight reaches it): material stripes converging on the horizon over the real transverse dunes. The cap itself: faint ruled lines on its flat parts.
- **Titan's south polar land** and **Europa**: next to nothing (Titan's snow is thin under the polar weight; on Europa ice outweighs snow). The Himalaya view is mostly rock and patchy snow: unchanged.

Any world's poles and white ground carry snow (`matWeights`: the map's near-white color or a latitude over about 66 degrees), so the icy moons, Pluto and the like had the same bands wherever snow led the blend.

## The fix

On every ground that is not version 4's generated ground (`uMatK.w` = 2, `ruledMode`), a ruled tile keeps its own finest two scales (the tile and 16 times it: sand's ripples to about a meter, as version 4 keeps them), and its scales from k = 2 come from a **noise tile** instead (`MAT_COARSE_SUB`): dirt's (a smooth fbm and soft blobs, no line and no cell wall), its **brightness only** (no hue of its own: sand stays sand-colored), at a share of its contrast in color, height and tilt: sand 0.5, snow 0.35 (snow's own color varies little). The same integer turns and offsets as every material's coarse scales, so nothing seams. Where dirt is not baked yet, the ruled tile draws its finer two scales only. Heights are untouched (the materials are color and light only).

Rejected:

- **Dropping the coarse scales** (version 4's cut): flattens the ground's large-scale variation (under 2% far off on the processor model), and on versions 1 to 3 the map's color is coarser than version 4's climate-made one, so a desert would read as one flat color past a kilometer.
- **Turning or offsetting each scale**: a turned ruled tile is still ruled; per-scale turns change the heading, not the regularity. Per-cell random turns at coarse scales would need a stochastic blend there (more taps, ghosting).
- **A Blender variant of sand and snow without the wave**: two more layers to bake (memory and the first frames' bake time), and the generated materials file is Blender's to make.

Cost: on the card, two texture reads more (the noise tile's mean, color and gradient) for a ruled material in a pixel's top three; the tap count per scale is the same.

## Gating

`?matruled=0` draws versions 1 to 3 as before (every scale of a ruled tile). **On by default**, because `tests/mat-ruled-coarse.test.mjs` proves the stripes gone (below). Version 4's generated ground keeps its own cut either way.

**Why a flag and not a terrain version:** a terrain version exists so the ground a craft stands on never changes under it (saves pin it). The materials are color and light only: no height, no collision, no save changes, so there is nothing to pin, and a fifth version would fork every world's ground for a picture fix. The flag keeps the old picture one address away for comparisons. **Proposed for the owner (`docs/DECISIONS.md` is not this change's to edit):** "The ground materials' ruled tiles (sand, snow) on versions 1 to 3 take their coarse scales from a noise tile; a fix to the materials' look, not to the ground, so it goes behind a default-on flag (`?matruled=0`), not a terrain version."

## Measured

`tests/mat-ruled-coarse.test.mjs` models the card's scale stack on the processor (the tiles' patterns: sand's ripple, 15 to a tile; snow's height, a slow fbm with a quarter of a wave, 11 to a tile; dirt's fbm and blobs, its brightness ratio's spread matched to the baked tile's at each mip, 0.08 at the tile's size to 0.02 at its 64th) and measures each signal along the ground from a desert view's camera (2 to 14 km out from 1,500 m up, 12 headings; and near, 150 m to 2 km from 300 m up): the share of its variance in its strongest narrow band and the autocorrelation's peak past its first dip.

| signal (far) | narrow-band share, median: before -> after (dirt's own ground) | autocorrelation peak, median |
| --- | --- | --- |
| sand's color | 0.76 -> 0.40 (0.40) | 0.42 -> 0.00 (0.00) |
| sand's tilt | 0.70 -> 0.22 (0.22) | 0.38 -> 0.20 (0.20) |
| snow's tilt | 0.63 -> 0.22 (0.22) | 0.37 -> 0.20 (0.20) |

After, every heading is as regular as dirt's own ground at most (the repeats the lattice of tiles leaves on every material), near and far; sand's color still varies about 4% far off (before about 13%; version 4's cut leaves under 2%).

In the pictures (SwiftShader, the lower half of each frame, grey levels): the Great Sand Sea's mean 88 before, 78 after, 77 with no materials at all (the stripes' sunlit faces had brightened it at the low sun); spread 34.5 -> 13.9. Antarctica's spread 14.8 -> 8.3 at the same mean. Views without sand or snow leading are unchanged (Europa, the Himalaya: 0.0 mean difference; the Rub' al Khali 0.4). Frame times on SwiftShader (`check.json`) move by more than this change could between runs of the same picture (the unchanged Rub' al Khali view: 2,450 ms then 3,416 ms); the card's cost wants a real run.

## Pictures

`node tools/mat-stripes-shots.mjs [--views ...] [--ways before,after] [--realgpu] [--resume] [--sheet]`: eleven views of Earth, Mars, Titan and Europa on versions 3 and 1, before (`?matruled=0`) and after, the same cameras (`views.json`), 640 x 360 at render scale 1, HIGH effects, clouds off, the 13 materials baked before each picture. `sheet.png` is all of them side by side; `earth-sahara-v3-nomat.png` is the same view without materials (the dunes are the ground's own). `--ways nomat` makes more of those.
