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

## The second round (2026-12-29): the frame after the re-tune, the lightning and the superbolts

**The problem** (the owner's RTX 3060 Ti, main 9f540bc7, `node tools/redline-run.mjs --realgpu --only none --profile`): frame gap medians 13.4 to 20.0 ms (overall median 14.9, p90 18.7), against 12.7 and 14.9 before the giant re-tune, the lightning and the superbolts. The worst legs: deep40 (16.6 to 18.5) and storm68 held (19.3 to 20.0, p90 up to 27.5). Card time 10.4 to 14.1 ms; "waiting on the card" 0.3 ms; "post" 4 to 8 ms of processor time.

Every number below is SwiftShader on a shared 4-core container unless it says otherwise: it shows how the work is spread, not how long a real card takes.

### What the bisect found

Main was compared with 588abe5a (before the loading screen), e254fbda (before the lightning) and 51bc6814 (before the re-tune), each with today's profile tools copied in.

- **The processor did not regress.** The renderer's leftover (`other`) was 7 to 8.5 ms a frame and the HUD 2.6 to 3.5 ms at all four commits, within the noise of a shared machine. No readbacks and no sync frames at any of them.
- **The card: little that SwiftShader can see.** With the card's work split by part (`--finish`, below), the air's march at deep40 was 80 ms (51bc6814) against 98 ms (main), about +12% once the machine's load is allowed for (the models part, the same work at every commit, as the yardstick); storm68 and deep84 within the noise (24 to 31 ms at every commit). On the same views in `tools/giant-air-cost.mjs --base`, the re-tune's march +4% and its over pass +20% (4.6 → 5.6 ms): 2.7 ms of 98 a frame.
- **What the re-tune added to every step of the march is not where the time is.** Taking out the rings' soft shadow (`ringLight` back to the one-look `ringSun`), the lights in the cloud (the 12-light loop, bolts' lampshade included), or the star's shadow far above a deck changed deep40's march by less than the noise (±10% here). The star's shadow through the deck (`sunPast`, three looks at the deck a step) is about a fifth of the march, but it is not new.
- **The lights are always there.** The march carries 8 to 12 lights in every frame at all three places, with no bolt alive: the storm cells and the flickers. That was so before the lightning too (`MAX_FLASH` has been 12 since before 588abe5a).
- **The profile's "waiting on the card" missed the frame's real wait.** The page's picture is put on an OffscreenCanvas's 2D context (`card-picture.js`), and its `drawImage` is where the frame waits for the card. The profile only watched `CanvasRenderingContext2D`, so on SwiftShader the 100 ms a frame spent there showed as `post` processor time, and "waiting on the card" said 4 ms. Counted now, it says 55 to 130 ms here, and the frame's own JS is 15 to 24 ms. **On the RTX the 4 to 8 ms of `post` processor time is most likely the same wait**: the frame there is bound by the card (and the browser's GPU process), not by the game's JS.
- **The HUD sends 2,000 to 2,560 fills a frame.** Each `fillRect` on the UI layer is an op that the browser's GPU process replays, on the same thread that runs the card's WebGL calls. The Redline panel's labels and values (about 235 fills a frame) are new since the golden run.

So no one change explains the RTX's 2 ms. What it can see is spread thin: the re-tune's over pass and march a few per cent, the lightning's uploads, more HUD text. What it cannot see (the GPU process's own time, the card's per-pass costs) needs the RTX run with the new parts.

### What changed (the same pixels)

1. **The HUD's text and rings from pictures** (`src/render/gfx.js`: `textRunOf`, `pixelEllipse`, `ellipseRuns`). On the UI layer (a real 2D context with `gridContext`'s snapping, a whole number of texels to a unit, a whole-texel offset, nothing faded, no filter or shadow), a string or an ellipse's outline drawn in two frames is drawn once into a little canvas of its own and laid on with one `drawImage`, one texel to one texel. A faded string's picture is drawn in its faded color, so the picture holds the premultiplied pixels the rectangles would blend (drawing it through `globalAlpha` instead was 1 level off in some channels). Fills a frame: about 2,000 to 2,560 → 630 to 900. Strings seen once (numbers that change every frame) never make a picture; at most 384 are kept, the oldest go first. `tools/hud-text-runs-check.mjs` draws strings and rings both ways in Chromium and compares the bytes: the same in every case. Anywhere else (a fraction of a texel, a turned context, the finer font at 2X and up, a stand-in in the tests) it draws the rectangles as before.
2. **The air's stretches sent up only as far as they are used** (`gpu-air-draw.js sendRows`, used by the bolts, the wisps and the 3D flashes with the sprites and elves). Each pass sent its whole texture (4,096 × 2 RGBA32F, 128 KB, for the flashes and the bolts) from a buffer made new each frame; now two rows of n texels from a buffer kept between frames. `boltSegments` fills a kept buffer too: it made 128 KB every frame in a giant's air, bolts or none.
3. **The over pass's edge guides worked out once a ray** (`gpu-air-glsl.js`). The re-tune's edge-aware upsample reads a guide for each of the 12 outer rays round an edge pixel, three texels each. The rays' pass (APRAY) already holds those numbers, so it writes the guide into its third target's spare channel, and the over pass reads one texel. Over pass 6.27 → 6.14 ms here; the pictures within 1 level.
4. **The profile tools** (`tools/redline-profile.mjs`, `tools/redline-run.mjs`, `tools/drive-profile-parts.mjs`):
   - the page's OffscreenCanvas `drawImage` counted as waiting on the card;
   - the air's passes (`air march`, `air over`, `air fx`) and the picture's (`post fx`, `film look`, `present`, `compose`) are parts of their own, so a real card's timer queries give each its own card ms;
   - each leg reports its 2D ops a frame (`fillRect`, `drawImage`) and its lightning (frames lit, the lights in the march, the stretches drawn, the bolts alive, the air's layers);
   - `--finish` splits SwiftShader's card work by part, with a one-pixel read of the tool's own at every part's edge (`gl.finish` does not make Chrome's SwiftShader do the work);
   - `--opsites` gives the callers of the fills.

Not changed, and why:

- **The rings' shadow taps, the lights' loop, the AP steps**: each measured below the noise here, and each touches the look; without the RTX's per-pass numbers there is no case for trading picture for them.
- **The star's shadow through the deck (`sunPast`)**: a fifth of the march, but every cheaper form tried changes the pixels; it is the next card cut if the RTX run says the march is the cost.
- **The HUD's other fills** (the compass's dots, the hull's arc, lines and boxes: about 650 a frame): they are drawn by each element's own code; a picture of a whole element would need a recorder for every element.

### Before and after (SwiftShader)

All 12 legs, 5 s each, before (f1d697aa's tools on 939d6068, which is main with only the tools changed) → after. `waiting on the card` counts the page's `drawImage` now, in both columns.

| leg | frame gap median | gap p90 | JS median | waiting on the card | HUD ms | fillRect / drawImage a frame |
|---|---|---|---|---|---|---|
| deep40 grid off held | 126.8 → 117.8 | 136.2 → 122.2 | 16.1 → 13.4 | 112.5 → 104.7 | 2.5 → 1.8 | 2004 / 5 → 630 / 51 |
| deep40 grid off live | 128.7 → 121.5 | 141.2 → 133.5 | 17.4 → 13.8 | 113.7 → 107.0 | 2.4 → 2.1 | 2065 / 5 → 899 / 48 |
| deep40 grid on held | 128.6 → 126.8 | 150.9 → 134.5 | 15.6 → 14.0 | 116.0 → 110.9 | 2.4 → 1.8 | 2025 / 5 → 652 / 51 |
| deep40 grid on live | 129.5 → 124.6 | 171.1 → 138.0 | 16.7 → 14.8 | 119.1 → 107.4 | 2.7 → 2.3 | 2332 / 5 → 783 / 52 |
| storm68 grid off held | 76.8 → 72.9 | 90.3 → 80.3 | 15.3 → 12.5 | 62.1 → 59.0 | 2.6 → 1.8 | 2918 / 5 → 655 / 68 |
| storm68 grid off live | 76.2 → 75.0 | 78.9 → 79.3 | 13.8 → 12.4 | 61.0 → 59.9 | 2.3 → 1.8 | 2562 / 5 → 679 / 64 |
| storm68 grid on held | 70.7 → 68.9 | 78.0 → 73.1 | 13.5 → 12.1 | 55.5 → 54.8 | 2.4 → 1.7 | 2815 / 5 → 658 / 68 |
| storm68 grid on live | 72.8 → 75.1 | 75.2 → 80.4 | 12.8 → 13.4 | 58.5 → 60.6 | 2.2 → 1.9 | 2575 / 5 → 677 / 65 |
| deep84 grid off held | 65.4 → 66.4 | 70.8 → 74.6 | 13.7 → 13.2 | 51.4 → 52.7 | 2.5 → 1.9 | 2968 / 5 → 671 / 68 |
| deep84 grid off live | 67.6 → 68.7 | 71.3 → 77.5 | 12.7 → 13.7 | 54.4 → 55.2 | 2.2 → 2.2 | 2630 / 5 → 802 / 62 |
| deep84 grid on held | 65.9 → 65.6 | 73.9 → 68.4 | 12.9 → 12.1 | 52.2 → 52.0 | 2.4 → 1.7 | 2865 / 5 → 660 / 67 |
| deep84 grid on live | 67.6 → 66.9 | 72.3 → 70.1 | 12.8 → 12.1 | 53.3 → 53.3 | 2.2 → 2.0 | 2626 / 5 → 786 / 63 |
| mean | 89.7 → 87.5 | 100.8 → 94.3 | 14.4 → 13.1 | 75.8 → 73.1 | 2.4 → 1.9 | 2532 → 713 |

The frame's own JS 14.4 → 13.1 ms a frame (-9%), the HUD 2.4 → 1.9 ms (-21%), the fills 2,532 → 713 a frame (-72%); the frame gap's p90 100.8 → 94.3 ms. The card's work (the wait) moves by the noise only: 75.8 → 73.1 ms. The rest of each frame here is SwiftShader drawing.

The pictures (320 x 180, before | after): the re-tune's views and the lightning's are within 1 level of 255 everywhere (26 lightning pictures: mean of means 0.014, worst 1, no pixel over 8 levels; 8 re-tune views: mean of means 0.002, worst 1).

| view | before | after |
| --- | --- | --- |
| deep (48 km down) | ![](shots/round2/retune-deep-before.png) | ![](shots/round2/retune-deep-after.png) |
| tops25 (the glare band) | ![](shots/round2/retune-tops25-before.png) | ![](shots/round2/retune-tops25-after.png) |
| archhigh (the deck's edge across the ring arch) | ![](shots/round2/retune-archhigh-before.png) | ![](shots/round2/retune-archhigh-after.png) |
| rshadowgap (the rings' shadow) | ![](shots/round2/retune-rshadowgap-before.png) | ![](shots/round2/retune-rshadowgap-after.png) |
| a superbolt from over the tops | ![](shots/round2/lightning-night-tops-super-before.png) | ![](shots/round2/lightning-night-tops-super-after.png) |
| a deep flash in the water deck | ![](shots/round2/lightning-night-water-deep-before.png) | ![](shots/round2/lightning-night-water-deep-after.png) |
| a superbolt between the decks | ![](shots/round2/lightning-night-between-super-before.png) | ![](shots/round2/lightning-night-between-super-after.png) |
| a flash by day | ![](shots/round2/lightning-day-flash-before.png) | ![](shots/round2/lightning-day-flash-after.png) |

### For the coordinator (the RTX)

```
node tools/redline-run.mjs --realgpu --only none --profile --out docs/deep-giant-perf/rtx2
node tools/redline-run.mjs --realgpu --only none --profile --spots deep40,storm68 --grids off --modes held --cpuprofile docs/deep-giant-perf/rtx2/cpu --out docs/deep-giant-perf/rtx2-cpu
node tools/hud-text-runs-check.mjs --realgpu
node tools/giant-air-cost.mjs --realgpu mavis:deep mavis:between mavis:tops25 mavis:archhigh
```

For the before, the same run on main 9f540bc7 with the new tools copied in (they work there):

```
git worktree add ../sw-9f540bc7 9f540bc7
cp tools/redline-run.mjs tools/redline-profile.mjs tools/drive-profile-parts.mjs ../sw-9f540bc7/tools/
cd ../sw-9f540bc7 && node tools/redline-run.mjs --realgpu --only none --profile --out ../rtx2-before
```

How to read it:

- `waiting on the card` now holds the page's `drawImage`. If it is several ms and `post`'s processor ms drops to match, the frame is bound by the card and the GPU process, as SwiftShader says.
- The card ms of `air march`, `air over`, `air fx`, `post fx`, `film look` and `present` say which pass is the cost. If it is `air march`, the star's shadow through the deck (`sunPast`) is the next cut; if `post fx` or `film look`, the picture's passes; if the card's parts add up to much less than the frame gap, the rest is the GPU process (the 2D ops: the `2D ops a frame` line).
- `hud-text-runs-check.mjs --realgpu` must print "the same pixels, every case" on the card's own 2D canvas.

### Files (second round)

- `src/render/gfx.js`: `pictureOf`, `textRunOf`, `TEXT_RUNS`; `pixelEllipse` by `ellipseRuns` (and `ellipsePixels`), its runs kept by radii.
- `src/flight/gpu-air-draw.js`: `sendRows`; the bolts' and the wisps' rows through it.
- `src/flight/gpu-lightning-draw.js`: the flashes' and the sprites' rows through `sendRows`.
- `src/flight/gpu-air.js`: `boltSegments(bolts, cap, out)`.
- `src/flight/render-post.js`: the bolts' buffer kept.
- `src/flight/gpu-air-glsl.js`: APRAY writes the guide; `guideAt` reads it.
- Tools: `tools/redline-profile.mjs`, `tools/redline-run.mjs` (`--finish`, `--opsites`), `tools/drive-profile-parts.mjs` (the air's and the picture's passes as parts), `tools/hud-text-runs-check.mjs` (new).
- Tests: `tests/deep-perf2.test.mjs` (new).
