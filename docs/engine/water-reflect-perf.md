# Water reflections: the cost brought down (the smoothness push, 2027-01-02)

The owner's RTX 3060 Ti run of `node tools/water-reflect-shots.mjs --realgpu --times` on main 242d78b3 (frame ms off / LOW / HIGH): hover 10.1 / 15.0 / 10.5, station 6.2 / 7.8 / 7.0,
coast 12.3 / 17.4 / 17.9, lake 7.6 / 13.7 / 14.0, with `stats.reflect.ms` (the reflected view's processor time) 2.4 to 5.3 ms. The budget is about 1 ms. The ocean pack's rework views ran
about 2 ms slower than before the reflections merged. What was found, what was done, and what is left. Built and measured on SwiftShader (the cloud container has no card): every time
below is SwiftShader's on a shared 4-core container, useful for processor time and for before/after on the same machine, not for the card.

## Where the time went

Measured with a CPU profile of the reflected view (CDP, 100 us sampling, after 20 to 40 warm frames) and the section timer (`src/bench/section-timer.js`) wrapped round the view's parts
(`--parts`: its ground, its models, the rest of it, the resolve, and the main view's ground and models; the card's time per part by `EXT_disjoint_timer_query_webgl2` where the browser has it).

1. **The two views undid each other's caches.** The near ground keeps each ring's frame records (the grain's phase and whether a triangle is drawn) and leaves them as they are while the eye
   moves under a quarter percent of the ring's distance (`frameRecords`' hold, the drive-out profile). The reflected view drew the same rings from another eye (the mirrored one) at another
   focal length (half) into the same record slots: every frame each view found the other's records and made every ring's again. The main view's ground went from 1.0 to 2.0 ms of processor
   time in `lake` with the reflections on (SwiftShader), and the reflected view paid its own in full. The records' texture (200 KB) was sent every frame by both.
2. **The reflected view planned everything the main view plans.** Over open sea (five of the seven views) its ground was all seabed, which its clip throws away pixel by pixel: the rings'
   plan, records, rocks and plants, the clouds' shade field were all made for nothing. It also worked out the worlds' planetshine again from a few meters away, kept its own sky light
   timer (so the shared sky cube was drawn again from the mirrored eye a few times a second), and, on a page opened without the loading screen, made the ring rocks' shape pool again in a
   job of its own, a shape a frame.
3. **LOW costing more than HIGH (hover +4.9 ms against +0.4) is the order, not LOW.** `--times` drew off, then LOW, then HIGH, seven frames each with no warm-up. The first frames of the
   reflected view carry its first-draw error checks (`gl-check.js`: each pass asks `getError` for its first eight draws of a new key, and the view's frame size is a new key; each ask waits
   for the GPU process), the new view's own rock-pool job (above) and the caches filling. Run in the order off, HIGH, LOW, HIGH, LOW on main, the first block costs 3.4 ms and the later ones
   2.1 to 2.4 ms whichever level it is. After this work the first block costs what the rest do (0.7 ms mean).
4. **The card's share is small.** The view is 160 x 90 at HIGH (80 x 45 at LOW); the ground's rings are 512 triangles each. Most of the measured frame time was the page's work: the view's
   plan, and the main view's lost holds.

## What was done (the picture unchanged)

- **Own records for the reflected view** (`gpu-ground.js frameRecords`: `view.rec` keeps a second view's records under `S.recBy[rec]`; `gpu-ground-draw.js`: its own table and texture).
  Both views hold their records again. The records' texture goes to the card only when a ring's records were made again (`out.changed`): a parked or slow eye sends none (200 KB a frame saved
  in the main view too).
- **No seabed in the reflected view** (`view.dry`): a triangle with all three corners in the sea is not drawn there (it would be clipped whole). Where no ring has a triangle out of the
  sea (`dryTris`, counted once a ring), the reflected view draws no ground at all (`openSea`).
- **Half rate with reprojection** (`water-reflect.js REUSE`, `reuseOk`): the view drawn on one frame stands for the next where nothing in it would move by a pixel: the camera moved under
  25 cm, turned under 0.03 rad, and every model's place seen from the eye moved under 0.004 rad (about half a texel of the view). The camera's turn is taken out in the resolve: it looks
  the view up where the camera's axes of the frame it was drawn in send the pixel's ray (`uQF`, `uQR`, `uQU`, the same pixel when they are this frame's). Never two frames in a row, so
  the view is at most a frame old; anything faster (a ship flying by, the eye flying) is drawn every frame.
- **No view without water on the picture** (`waterShare`: 33 x 19 rays, the resolve's own test; none meeting the water within 45 km, no reflection work at all) and **no view with
  nothing in it** (no model, no station within 300 km, open sea: the resolve reads "nothing covered" without it). The ocean pack's views without a ship are that case.
- **Shared with the main view:** the sky light's cube (the main view keeps it; the reflected view reads it with its axes and never draws it); the planetshine of the main view's last frame
  (where its eye has not jumped); the ring rocks' pool left to the main view; the far trees' list left to the main view (below, "Left open").
- **Each view's own memory of its models' levels of detail** (`env.lodTag`, `src/models/index.js planFor`): the level a built model is drawn at is remembered by the model's id with the size
  it was last picked at (hysteresis). The two views, at two focal lengths, moved that memory every frame, and near a level's edge the main view's pick with it. The reflected view keeps its
  own (`~reflect`). (Tried and dropped: picking the reflection's levels by the main view's focal length. It saved the coarser level's first bake but changed the reflected picture.)

Pictures: the reflected view and the resolve's texture are identical to main's in all seven views (`--debug`, pixel for pixel); the final pictures differ by at most one level in 0 to
2.7% of their pixels, which is what main differs by from one run to the next (1.6 to 4.5%, the same runs twice); `lake` has one 2 x 1 pixel spot near the horizon that moves between runs
with the reflections off too (a far creature). Readbacks: none, in every view, on and off. The `getError` budget is as before (each pass's first eight draws of a key, 64 a pass).

## Numbers (SwiftShader, processor ms; the RTX run decides)

`node tools/water-reflect-shots.mjs --times --parts --levels off,high --frames 16 --warm 12`, the reflected view's processor time (`reflect.ms`, mean of 16 frames) and the main
view's ground, main 242d78b3 against this branch:

| View | reflect.ms main | reflect.ms now | frames reused | main ground off / HIGH, main | main ground off / HIGH, now |
|---|---|---|---|---|---|
| pill | 2.99 | 0.61 | 8/16 | 1.8 / 1.6 | 2.2 / 1.8 |
| hover | 2.58 | 0.50 | 8/16 | 1.7 / 1.5 | 2.0 / 1.2 |
| station | 2.37 | 0.51 | 8/16 | 1.5 / 1.4 | 1.4 / 1.2 |
| station-night | 1.98 | 0.48 | 8/16 | 1.2 / 1.1 | 1.1 / 1.1 |
| coast | 3.68 | 1.50 | 8/16 | 3.9 / 3.8 | 4.3 / 3.9 |
| sunset | 2.42 | 0.62 | 8/16 | 1.4 / 1.4 | 1.6 / 1.6 |
| lake | 2.49 | 1.09 | 8/16 | 0.9 / 1.7 | 1.1 / 1.3 |

On the frames that draw the view (the others cost about nothing): p90 1.0 to 1.8 ms over open sea, 3.5 ms in coast, 2.5 ms in lake (SwiftShader's processor). LOW costs the same as HIGH
now (0.43 to 0.65 ms over open sea, 1.55 coast, 1.27 lake). The owner's processor measured about what this container does for the reflected view (coast 3.6 ms there on main, 3.7 here),
so expect about these numbers for the view's processor time on the RTX run; the card's share comes on top (small: 160 x 90).

The ocean pack's rework views (`node tools/ocean-pack-shots.mjs rework --reps 10`, the reflection's processor ms, mean of 10 frames, half of them reusing the last view): calmDay 4.69 to
1.68, calmHigh 3.84 to 0.86, windDay 3.07 to 0.98, sunset 2.02 to 0.84, moonNight 1.81 to 0.94, stormSea 2.21 to 0.72, stormAir 1.75 to 0.70, coastReef 2.30 to 0.89, coastBeach 1.99 to 0.85,
damianRings 1.80 to 0.63, damianNight 1.95 to 0.60, the cross views 1.4 to 1.6 to 0.66 to 0.78 (the underwater views have none). They have no models, but their outer rings reach land
tens of kilometers off, so the view still draws a far coast (it shows in the water: not left out).

## For the owner: the RTX commands

```
node tools/water-reflect-shots.mjs --realgpu --times --parts
node tools/ocean-pack-shots.mjs rework --realgpu --reps 30
```

The first prints, per view and level, the frame's median, p90, p99, worst and frames over 16.7 ms after 12 warm frames (`--warm`, `--frames 30`), the processor's median, the reflected
view's processor time and how many frames reused the last view, the per-part processor times, and the card's per-part times (ms, medians) where Chrome exposes the timer queries.
The second prints each rework view's frame time with the processor's median, the reflection's mean processor time (`reflectMs`) and how many frames reused the last view (`reflectReused`).

## Left open

- The card's own time of the view and the resolve: measured only where `EXT_disjoint_timer_query_webgl2` is exposed (not on SwiftShader): `--parts` prints it on the RTX.
- Frame pacing: at half rate the frames alternate between drawing the view and not (about 1 ms apart on SwiftShader's processor over open sea, 2 to 3 ms over the coast); p90 is the drawing frame's.
- The coast and the lake are still over a millisecond on the frames that draw the view (SwiftShader): its ground's rocks, pebbles and plants (`detail`, 1,300 of them on Tamsin's shore) and the
  herds are gathered and packed again from the mirrored eye (0.35 ms), the ground pass and its cloud shade (0.5 and 0.15 ms), the models' plan (0.4 to 0.6 ms). The next step would be to take
  the main view's lists of the last frame and move them by the eye's offset, as the planetshine is taken.
- The flora (Tamsin's trees) is not in the shots: the dev page asks for `assets/flora/` relative to `dev/`, so the old plants are drawn there, in both the before and after pictures. In the
  game the reflected view draws the flora too. Found by reading, not measured: the far trees' list is gathered round an eye and gathered again once the eye is 250 m from that point
  (`ANCHOR_MOVE`); the mirrored eye is twice the eye's height from the real one, so from 125 m up each view would have started the list again every frame. The reflected view now draws the
  main view's list and never gathers it (`gpu-flora.js`, `run.reflect`).
- A course's or a city's pieces and the clouds' volume are still not reflected (as before).
