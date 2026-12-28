# The deep-giant frame time, and the sky grid inside a giant

**The problem** (the owner's RTX 3060 Ti, Chrome on ANGLE, 1X HIGH): `node tools/redline-run.mjs --realgpu`, the whole game flown deep in Mavis 1102's air (40 to 85 km under the 1 bar level, the survey ship, the Redline Burn scenarios), ran at a frame median of 18 ms and a p90 of 26 ms (148 frames). That is over the 16.7 ms a frame that 60 fps allows. On their own the giant's air views draw in 2 to 6 ms on that card (`tools/giant-stages-shots.mjs --realgpu`), so most of the frame goes somewhere else.

**Also** (owner): inside a gas giant, with the navigation grid on, the grid's sky lines took over the view: long faint lines across the whole HUD.

Every number below is from SwiftShader on this 4-core container, which is shared with other agents. The card draws on the same cores as the game, so the frame times say nothing about a real card. The processor's game work (the HUD, the air, the burn) is real work that any machine does. It is several times faster on the owner's processor.

## Measuring it: `tools/redline-run.mjs --profile`

```
node tools/redline-run.mjs [--realgpu] --only none --profile [--seconds 8] [--spots deep40,storm68,deep84] [--grids off,on] [--modes held,live] [--cpuprofile DIR] [--pshots] [--out DIR]
```

`--only none` skips the scenarios; leave it out to run them first, as before. After the scenarios, `--profile` runs a series of legs (`tools/redline-profile.mjs`). It puts the survey ship at three of the scenarios' places: 40 km deep (`deep40`), 68 km under the storm's eyewall (`storm68`), and 84 km deep away from the storm (`deep84`). At each place it runs the navigation grid off and on, with two kinds of leg:

- **held**: the clock frozen inside each frame. This is how the scenarios measure their frame times (`frameMs` in `run.json`), and it is what the owner measured. The step still runs, but no time passes.
- **live**: the game's own clock. The flight steps by each frame's time, and the throttle is at 60%.

For every frame of a leg it records:

- **the renderer's parts**, on the section timer (`src/bench/section-timer.js`, with the parts `tools/drive-profile-parts.mjs` wraps): sky, worlds, models, clouds, weather, layers, post and the rest. Each part gets its processor ms. **On a card with timer queries (a real one), each part's card ms too.** SwiftShader has none.
- **the game's own processor work by function**: the self time and the calls a frame of each function listed in `FN_SECTIONS`. These are `atmosphere.js` sampleAir, airAt, turbulenceAt and windShear (`air`); `giant-gusts.js` gustAt (`gusts`); `redline.js` (`redline`; escapeMargin on its own as `margin`); `craft.js` flyStep (`craft`); `fauna.js` (`fauna`); `hudstyles` drawHudAny (`hud`) and `hud.js` gridSky (`grid`); `lightning.js`; `aerostat.js`; `world-prep.js` prepTick (`prep`). For this run only, the run's server hands the page those modules with the functions wrapped (`profileTransform`). The game's files are not touched, and the game never wraps them.
- the time spent waiting on the card (`readPixels`, `finish`, `getError`, syncs, `drawImage`), the readbacks, and the sync frames.
- with `--cpuprofile DIR`: V8's sampling profile of each leg, and the top functions by self time in the frame.
- with `--pshots`: each leg's last picture, and with the grid on, a picture with the nose pitched 60 degrees up.

The legs go into `run.json` under `profile`. Since the grid is now off by default, every leg sets it explicitly and puts it back off at the end.

### For the coordinator (the RTX)

```
node tools/redline-run.mjs --realgpu --only none --profile --pshots --cpuprofile docs/deep-giant-perf/rtx/cpu --out docs/deep-giant-perf/rtx
node tools/redline-run.mjs --realgpu --profile --out docs/deep-giant-perf/rtx-full
```

The first command gives the split: each leg's processor parts and card parts (timer queries), the game's functions, and the waits. The second repeats the owner's run with the scenarios first, so its `frameMs` compares directly with the 18 ms median.

For a before-and-after on the card, set up a worktree at the commit before these changes and copy in the two tools:

```
git worktree add ../sw-before cad1dfa6
cp tools/redline-run.mjs tools/redline-profile.mjs ../sw-before/tools/
cd ../sw-before
node tools/redline-run.mjs --realgpu --only none --profile --out ../before-rtx
```

How to read it:

- If the processor parts plus the game's functions come close to the frame on the RTX, these changes are the right ones.
- If the card's parts are most of it, the cost is on the card, in `post` (`present`, the film look) or `worlds`.
- If the frame is waiting (a large `waiting on the card`, or `post` processor ms far over its card ms), the frame is blocked on the card's queue, not on its own work.

## What it showed (SwiftShader, before)

12 legs (3 places × grid off/on × held/live), 6 s each. Each figure is self ms a frame, the mean over the leg. The full table is below, and the raw numbers are in `profile-before.json` and `profile-after.json`.

- **The HUD: 6 to 9 ms a frame**, the largest piece of the game's own work. Inside it, nearly all of the time went to the pixel font and lines, one `fillRect` for every lit pixel through the UI layer's snapping wrapper (`hudfont.js gridContext`). The message panel's text alone was a third of it.
- **The grid in the sky, when on: 3 to 4.5 ms.** Its lines run across the whole view, drawn one pixel at a time.
- **The air: 0.5 to 1 ms, with 210 to 240 `sampleAir` and 210 `windShear` calls a frame.** These come from the card's own air: `haze.js propsAt`, on the coarse grid of each ray's settings, which `GiantAir.prepare` works out for the card every frame. Each grid point took `windShear` and `sampleAir`, so the jets, the storm and the great storm were worked out twice, and the second call was only used for its wind. The flight itself takes one `airAt` a frame, already shared with the burn (craft.js `airStep` hands it to `gustStep` and `redlineAir`), and two `gustAt`.
- **The escape margin: 0.3 to 0.7 ms on average, in spikes.** It runs four times a second while in the danger zone, and each one climbs a simulated burn for up to 480 steps. Each step took a `sampleAir` at the place (winds, storm and great storm included, though the climb reads only pressure and density) and a copy of the whole craft for `deepAir`.
- **Small:** the flight step (0.1 to 0.3 ms), the burn's tick and view (under 0.1), the fauna (under 0.4), the aerostats, the lightning, the gusts. **World preparation** (`prepTick`) now and then took 2 to 3 ms in a frame. It is budgeted and its work is real.
- **The card's side on SwiftShader** (`post` 100 to 190 ms, mostly `present` and the film look) is SwiftShader drawing, not game work. The RTX run will show the card's real parts.
- **No readbacks and no sync frames** in any leg, before or after.

## What changed (same pixels, same numbers)

1. **The HUD's pixels drawn as runs** (`src/render/gfx.js`, `src/flight/hudfont.js`). A context that puts every rectangle on whole texels is one of two things: the UI layer's `gridContext` with no turn in its transform (the new `unturned()`), or the cab's `HiCtx` (`texSnap`). There, a straight run of a line's pixels (a row or a column of the Bresenham walk) is one `fillRect`, and so is each row's run of a glyph's strokes, joined with the same run in the rows under it (`glyphRects`, cached per glyph). The same goes for each row of an ellipse's outline. The rectangles never overlap and their edges round to the same texels the single pixels would, so the picture is the same pixel for pixel, alpha included. `tests/hud-runs.test.mjs` draws text, lines and ellipses at scales 1 to 3 both ways onto a raster and compares the buffers. Anywhere else (a turned transform, a plain canvas, the galaxy map's recorder) every pixel is still its own fill. A button's wide glyph, and the finer font's strokes two texels thick (which overlap), are left as they were.
2. **The deck's wind with its shear** (`atmosphere.js`). `windShear(W, lat, lon, mt, altKm)` with a height also returns `windENU`, the wind `sampleAir` gives there. It uses the same `windOf` and `envelopeAt` that `sampleAir` now calls, from the jets, storm and great storm worked out once. `haze.js propsAt` takes its wind from it, so the card's air setup no longer samples the whole air for every grid point. `sampleAir`'s results are unchanged bit for bit (checked over 9,000 random samples across three weathers, and in `tests/deep-giant-perf.test.mjs`).
3. **The margin's climb on the air's column** (`redline.js escapeMargin`, `atmosphere.js thermoAt`). `thermoAt(W, g, altKm)` is the part of `sampleAir` that depends only on height (pressure, temperature, density), and `sampleAir` uses it. The climb reads that column, and it keeps one light copy of the craft for `deepAir` instead of copying the whole craft at every step. The margin is the same: the test runs it against the old loop (written out in the test) over 180 states that reach several ends.
4. **`planet-grid.js`**: the page's address (`?navgrid=0`) is read once, not on every call.

Not changed, and why:

- **The two `gustAt` a frame**: `gustStep` moves the ship by its gust before the burn's `roughAir` reads the air, so the two read slightly different places. Sharing them would change the flight. Together they cost about 0.05 ms.
- **The drives' plumes and trail** (`render.js plumes`, about 1 ms a frame here with the burn's trail): not specific to the giant, and the trail's puffs carry flight state.
- **The fauna's `sampleAir` calls**: already about one a group, only when groups are made or moved.
- **Nothing was moved to the card.** None of these costs is the card's to begin with.

## The grid inside a giant's air (owner: it took over the view)

Off by default stays (owner, 2026-12-28; the right panel's FUNCTIONS tab switches it on). With the grid on, inside a giant's air the dome over you is now **quiet** (`planet-grid.js giantAirShare`): fully below 40 km over the 1 bar level, and as before above 80 km (`GIANT_AIR_KM`). Quiet means:

- **fewer lines**: only the grid's coarse set. The finer set that fades in is left out, and the wider sets' lines, which used to reach down the sky toward the horizon, are cut off by the higher fade like the rest.
- **shorter**: every line is gone below 30 degrees of elevation and whole only above 48 (`AIR_FADE_DEG`; elsewhere 3 and 8), so the lines stay up in the sky over you.
- **fainter**: 60% of their strength (`AIR_ALPHA`).
- **nothing across the HUD's panels**: `hud.js gridSky` fades the lines out toward the middle of the screen. They are gone by 55% of the way from the middle to the corners (`GRID_AIR_EDGE` 0.3 to 0.55), measured at both ends of each piece. The panels down the sides, the messages, and the dashboard (already clear under `foot`) keep clean ground.

From above a giant's air (the grid on its cloud tops) and over any solid world, nothing changes. `tests/deep-giant-perf.test.mjs` checks the share, the fewer and fainter lines, that none is low in the sky, that the HUD draws none out toward the panels, and that nothing is drawn with NAV GRID off.

| | before | after |
| --- | --- | --- |
| level, 68 km under the storm | ![](shots/grid-level-before.png) | ![](shots/grid-level-after.png) |
| nose 60 degrees up, 68 km | ![](shots/grid-up-before.png) | ![](shots/grid-up-after.png) |
| nose 60 degrees up, 40 km | ![](shots/grid-up-deep40-before.png) | ![](shots/grid-up-deep40-after.png) |

Looking level, the quiet grid draws nothing (its lines are all up the sky). Looking up, a few short lines stay round the middle.

## Numbers (SwiftShader, before → after)

The game's processor sections, self ms a frame (each leg's mean, 6 s legs, `--seconds 6`). The before run used commit cad1dfa6 with the two profile tools copied in.

| leg | hud | grid | air | margin | craft | fauna | prep | game sum | frame JS median |
|---|---|---|---|---|---|---|---|---|---|
| deep40 grid off, held | 6.72 → 4.95 | 0.02 → 0.00 | 0.71 → 0.38 | 0 → 0 | 0.09 → 0.06 | 0.20 → 0.24 | 0.10 → 0.12 | 7.99 → 5.83 | 201.7 → 163.3 |
| deep40 grid off, live | 6.69 → 4.97 | 0.03 → 0.00 | 0.79 → 0.44 | 0 → 0 | 0.26 → 0.22 | 0.17 → 0.04 | 2.19 → 2.29 | 10.23 → 8.20 | 199.8 → 179.0 |
| deep40 grid on, held | 5.20 → 4.22 | 4.02 → 0.45 | 0.51 → 0.22 | 0 → 0 | 0.19 → 0.16 | 0.03 → 0.04 | 0.08 → 0.39 | 10.12 → 5.56 | 202.0 → 174.8 |
| deep40 grid on, live | 5.75 → 5.08 | 3.40 → 0.08 | 0.70 → 0.17 | 0 → 0 | 0.22 → 0.09 | 0.10 → 0.23 | 0.29 → 0.30 | 10.71 → 6.59 | 181.9 → 188.6 |
| storm68 grid off, held | 8.23 → 5.91 | 0 → 0.01 | 0.55 → 0.25 | 0 → 0 | 0.25 → 0.07 | 0.03 → 0.02 | 0.08 → 0.11 | 9.25 → 6.54 | 123.6 → 128.8 |
| storm68 grid off, live | 8.56 → 5.35 | 0.01 → 0 | 0.82 → 0.35 | 0.61 → 0.14 | 0.12 → 0.33 | 0.29 → 0.11 | 0.09 → 0.19 | 10.58 → 6.68 | 143.5 → 107.1 |
| storm68 grid on, held | 7.81 → 4.72 | 3.46 → 0.17 | 0.81 → 0.29 | 0 → 0 | 0.35 → 0.09 | 0.03 → 0.02 | 0.10 → 0.11 | 12.70 → 5.55 | 122.4 → 97.5 |
| storm68 grid on, live | 7.18 → 3.83 | 3.09 → 0.10 | 0.67 → 0.26 | 0.32 → 0.01 | 0.10 → 0.11 | 0.04 → 0.03 | 0.15 → 0.07 | 11.67 → 4.69 | 134.4 → 101.0 |
| deep84 grid off, held | 7.45 → 4.68 | 0.04 → 0.04 | 0.58 → 0.14 | 0 → 0 | 0.09 → 0.09 | 0.02 → 0.03 | 0.20 → 0.13 | 8.57 → 5.24 | 108.1 → 92.8 |
| deep84 grid off, live | 6.63 → 4.14 | 0 → 0.01 | 0.47 → 0.24 | 0.58 → 0.06 | 0.28 → 0.14 | 0.06 → 0.09 | 0.07 → 0.10 | 8.20 → 5.06 | 126.4 → 104.1 |
| deep84 grid on, held | 6.72 → 4.60 | 3.14 → 0.10 | 0.76 → 0.28 | 0 → 0 | 0.10 → 0.19 | 0.05 → 0.05 | 0.24 → 0.06 | 11.16 → 5.46 | 113.0 → 115.4 |
| deep84 grid on, live | 6.93 → 5.15 | 3.23 → 0.08 | 1.01 → 0.47 | 0.72 → 0.03 | 0.20 → 0.08 | 0.37 → 0.20 | 0.07 → 0.06 | 12.62 → 6.33 | 113.3 → 117.5 |

Mean over the 12 legs: **HUD 6.99 → 4.80 ms, grid 1.70 → 0.09, air 0.70 → 0.29, margin 0.19 → 0.02** (its spikes: about 2 ms a call before, a tenth of that after, measured in Node: 0.60 → 0.34 ms a call on a warm loop). `sampleAir` calls went from 219 to 2 a frame. The game's own sum per leg dropped from 8.0–12.7 ms to 4.7–8.2 ms. The renderer's leftover (`other`) went from 15.8 to 11.5 ms. The frame's JS median (SwiftShader drawing included) averaged over the legs went from 147.5 to 130.8 ms, but on SwiftShader that is mostly the card's work and noise from a shared machine. Readbacks: 0, before and after. These numbers were taken before the ellipse outlines were also drawn as runs (the last part of change 1). That takes off a further share of the HUD: `pixelEllipse` was 14% of what was left of it.

What it means for the RTX: the processor work cut here, about 4 to 7 ms a frame on this container, is perhaps 1.5 to 3 ms on the owner's processor. That is enough to matter at 18 ms but probably not all of the gap. The `--profile` run on the RTX will say whether the rest is the card's (`post`, `worlds`, the air passes) or waiting on it.

## Files

- `tools/redline-profile.mjs` (new): the profile's legs, wraps and tables. `tools/redline-run.mjs`: `--profile`, `--cpuprofile`, `--pshots` (small).
- `src/render/gfx.js`: `snaps`, `glyphRects`; `line`, `text` and `pixelEllipse` draw runs where rectangles snap.
- `src/flight/hudfont.js`: `HiCtx.texSnap`, `gridContext`'s `unturned()`, `glyphRuns`; the finer font's text and `line` draw runs.
- `src/flight/atmosphere.js`: `thermoAt`, `windShear(…, altKm)`, `windOf`/`envelopeAt` shared with `sampleAir`.
- `src/flight/haze.js`: `propsAt` takes the wind from `windShear`.
- `src/flight/redline.js`: `escapeMargin`'s climb on `thermoAt`, with a light copy of the craft.
- `src/flight/planet-grid.js`: `giantAirShare`, `GIANT_AIR_KM`, `AIR_FADE_DEG`, `AIR_ALPHA`, `skyGrid(…, air)`; the address read once.
- `src/flight/hud.js`: `gridSky` quiet in a giant's air, `GRID_AIR_EDGE`.
- Tests: `tests/hud-runs.test.mjs`, `tests/deep-giant-perf.test.mjs` (new); `tests/hud-pixel-grid.test.mjs` (one line edited: an ellipse's row runs are a texel tall).
