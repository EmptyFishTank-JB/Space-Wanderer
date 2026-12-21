# Mountains as the game draws them now (old path, unified stage 1, unified stage 2)

Four worlds, one range each, four views of its peak, three ways of drawing the ground. Made by `tools/mountain-shots.mjs` (pure helpers in `tools/mountain-shots-lib.mjs`, tested in
`tests/mountain-shots.test.mjs`). **No game code was changed**: the camera is the game's own free camera (`session.fcam`, the HUD off, the game held still), the clock is set through
`session.mt0`. Pictures are 640 x 360 at render scale 1 on SwiftShader (`?gpureal=1`), film grain and all; the owner's RTX run will be cleaner.

## Run it

```
node tools/mountain-shots.mjs                                   # everything, into docs/terrain/mountains/ (hours on a loaded SwiftShader box, mostly stage 2's bake)
node tools/mountain-shots.mjs --realgpu                         # the machine's Chrome on its card (tools/browser-launch.mjs), minutes
node tools/mountain-shots.mjs --only tamsin,far --ways old,s2   # one world / one view / some ways (names: tamsin earth mars icy; far flank valley ridge; old s1 s2)
node tools/mountain-shots.mjs --plan                            # only the planning, no browser: views.json
```

Options: `--out dir`, `--viewport 640x360`, `--scale 1` (render scale), `--from views.json` (reuse a plan), `--replan` (plan the chosen worlds again), `--resume` (skip shots already on disk; a crashed
browser is relaunched and the way resumed by itself), `--settle ms`, `--wait s` (stage 2's bake), `--viewwait s` (a view's settling), `--query a=b` (extra page flags), `--clouds` (leave the clouds on, see below),
`--verbose`. Playwright from `$PLAYWRIGHT` (an `index.mjs`) or `/opt/node-tools/node_modules/playwright`; without it the plan is written and nothing else.

How a picture is made: the plan (Node, on `relief()` itself) finds the range and picks a mission time when the star stands about 27 degrees over the peak (`pickSunTime`; the table has the elevation each got); the page loads `?skipmenu=1&hudshot=1&renderer=gpu&gpuframe=1&gpuground=1&gpusea=1&gputrack=1&gpureal=1&system=<id>` plus the way's flags (`old`: none; `s1`:
`terrain=unified&terrainmat=0`; `s2`: `terrain=unified`), enters the free camera, sets the clock and the camera, and takes the picture once the unified surface's patches are made (and, for `s2`, all 13
materials are baked: first in a 192 x 108 window, because a software card bakes a few rows a frame and small frames bake sooner; a fifteen-minute wait on SwiftShader, once a page) and a few seconds more.
The clouds are switched off near the ground (`nearcloud=0&cloud3d=0&cloudlayers=low&cloudshadow=0`): at 8 km the deck covered the whole picture. `--clouds` keeps them.

The views, the sun behind the camera's shoulder (the camera looks 110 degrees round from the star's bearing) so faces are lit and shadows fall across them:

| view | where |
|---|---|
| `far` | 30 km from the peak, 8 km over the plain the range stands on (the lowest ground within 30 km; never nearer than 1.5 km to the ground under it), looking at the middle of the peak |
| `flank` | 3 km from the peak, 1.5 km over the ground there, looking at the face just under the summit |
| `valley` | on the ground (1.8 m up) in a level spot 2 to 11 km out with the summit in sight, looking at the summit |
| `ridge` | 5 km back along the crest the highest way from the peak, 500 m over it (raised in steps of 100 m where the crest between rises into the line of sight), looking at the peak |

The peak: of 40000 even points the dry ones over 30% of the highest are scored by height + 5 x (how far they stand over the lowest ground 8 km round, up to 3 km), the best of each region is climbed
to its summit, and the best summit of a few, with the clearest sun time, is taken. Poles are left out; Every world is held to under 52 degrees of latitude (Tamsin's highest ground further out is a polar snow plateau, and the sun never gets high there).

## The worlds and where (`views.json` has every camera, to the meter, in the body's own frame, for repeating a shot)

| world | system / body | peak (lat, lon) | height | drop over 8 km | slope within 10 km (mean / 90% / max, degrees) | sun (sin elevation, bearing) |
|---|---|---|---|---|---|---|
| `tamsin`: Earth-like plate world, seas | `mw1:-1.0.0.11` `pw` (Tamsin) | -45.102, -104.204 | 6.75 km | 1.28 km | 7.0 / 12.5 / 19.6 | 0.45, 284 |
| `earth`: real:sol, the map's Earth | `real:sol` `earth` | 39.611, 54.424 (the Caspian's south shore) | 5.42 km | 5.42 km (down to the sea) | 6.8 / 11.5 / 87.8 (the coast's mask) | 0.45, 167 |
| `mars`: dry rocky | `real:sol` `mars` | -47.584, -34.204 | 3.00 km | 1.14 km | 7.0 / 11.4 / 77.3 (a crater rim) | 0.45, 339 |
| `icy`: an icy plate world (a moon) | `mw1:9.0.4.4` `p5m0` | -17.690, -88.318 | 2.35 km | 0.63 km | 3.5 / 6.1 / 10.0 | 0.44, 288 |

Camera spots (lat, lon; bearing from the peak, degrees): see `views.json` (`views.<view>.at`, `.bearing`, `.distKm`, `.altKm`).

## What the pictures show (honest)

Sheets: `sheet-tamsin.png`, `sheet-earth.png`, `sheet-mars.png`, `sheet-icy.png`; single shots `<world>/<view>-<old|s1|s2>.png`.

**What was not captured here.** Stage 2 (`s2`) exists for Tamsin (all four views) and Earth (`far`, `flank`) only. Every other stage 2 cell in the sheets is empty. On this shared SwiftShader box the page lost
its card (`PAGE CRASHED`, an out-of-memory kill, or the unified terrain's stats going silent) several times during the quarter-hour bake of the 13 materials and a rebake never finished. The
tool now relaunches a dead browser and resumes (`--resume`), and refuses to keep a stage 2 picture taken while the unified terrain is not drawing (three such pictures, a plain old-path look, were
deleted). Rerun on the RTX: `node tools/mountain-shots.mjs --realgpu --ways s2 --resume`.

### The mountains themselves are the weak part, not the surface

- **They are broad, low-sloped highlands, not peaks.** The highest 5 km of Tamsin and Earth is a ramp: 7 degrees mean slope within 10 km of the "peak", 12 at the 90th percentile, 20 at most (Tamsin).
  The best cliff-scoring ground anywhere on Tamsin drops 1.3 km in 8 km (about 9 degrees on average). From 30 km out and 8 km up the range reads as a gentle rise to a flat skyline; from 3 km it is a slope
  filling the screen with no summit in view; from the ridge at 500 m it is a flat horizon. The silhouette that makes a mountain does not exist in the height field: the relief is spread over hundreds of km and the
  highest values are soft-clipped (`terrain.js` tanh above 0.7). Mars (3 km, 1.1 km drop) and the icy world (2.3 km, 0.6 km drop, 3.5 degrees mean slope) are flatter. Earth's Elburz-like range
  has the one real wall (5.4 km down to the sea in 8 km, a coast), but its steep side is the map's coast (slope max 88 degrees in the stats), not a mountain face.
  **Whoever wants mountains in the game has to change the height field first** (steeper ridged belts, less clipping, narrower ranges); no surface work will make these ranges dramatic.
- **Icy worlds are the gentlest:** across five generated icy worlds the best 8 km drop was 0.13 to 0.54 km. The real icy worlds (Pluto, Ganymede, Callisto) are no better (0.2 to 0.5 km).
- **Snow.** The highest ground on Tamsin is under white-grey snow/ice, hazy and low contrast, even with the sun at 27 degrees; at 7 km up the haze eats most of the shading. Earth's range is plain green grass to
  the summit (5.4 km, no snow line); Mars is one orange regolith.
- **Cloud deck.** With the clouds on (`--clouds`) the 8 km views are inside or above a grey sheet and show nothing; the shots here have them off.

### The three ways

- **Old path:** at 30 km the ground is the near ground's coarse faceted mesh with visible 8-tile blocks (Tamsin `far`, Mars `far`, `flank`): flat-shaded triangles in the distance, and near the camera a grid of
  rectangular patches with hard edges (a brick-like pattern on Mars `flank`, a visible step at the bottom of Earth and icy `flank`). It has the things the unified path does not: **trees (Tamsin, Earth), boulders and rocks (Mars valley, icy valley), a Mars rock at the camera's feet, the cloud/sea pass**. On the ground it
  is the more convincing picture, because of those props.
- **Unified, stage 1:** one smooth surface from the horizon to the feet, no block seams, soft and blurry (the colors smeared by two smooth noises), nothing crisp up close. **No trees, no rocks**
  (the card's ground skips its rocks and plants under the unified path, as documented): the valley views are bare slopes. Defects, in the pictures: **Mars `valley` s1** has a row of tall vertical
  slabs along the skyline (they look like the far patches' skirts), **Mars `far` s1** a dark wavy line across the ground (a patch seam or skirt; not investigated), **icy `valley` s1** a wall of
  vertical stripes and a gray cloudy-looking ceiling where the sky should be (it looks like the camera on the ground sees skirts and the ball's sheet; not investigated), and stair-stepped silhouettes against the sky everywhere (the
  pixel look at 640 x 360: a one-pixel step is a few meters of height at 3 km). These show up at the ground level and far out, not from altitude.
- **Unified, stage 2 (materials):** a clear step up in variety where it exists: Tamsin's highlands become rock, scree, and blue ice patches instead of one grey (`valley`, `flank`); Earth's grass becomes a
  tufted grass with a real grain (`far`, `flank`), but the grass is brighter and more regular than the old path's dark turf, and on slopes its grain stretches into parallel streaks (a combed look on Earth `flank`).
  On the steeper faces the streaks run down the fall line, which reads as erosion rather than as a seam. No seam between materials was seen in the six pictures there are.
- **How far detail holds** (by eye, 640 x 360): the old path's texture is crisp near the camera and breaks into facets and blocks at distance; stage 1 is smooth and soft everywhere; stage 2 keeps grain on
  the ground out to the 30 km views (Earth `far`, Tamsin `far`) with no visible switch from near to far material.

### What is good

Seen from the ground the unified surface has no tiling and no tile seams; the horizon is clean; the sun and haze match the old path's; stage 2's rock/ice/grass materials are real material variety,
the first time the game's ground has had any. The tool itself: the free camera, the clock and the planner work and repeat from `views.json`.
