# The main thread's garbage and slow paths, round 2 (2026-12-30)

The smoothness push (owner, 2026-12-30), round 2 of `docs/engine/cpu-frame.md`: its leftovers. The galaxy map's 260 to 720 MB/s of garbage, the pilot's `pl` object
in dictionary mode, the worlds' maps' garbage in flight (`world-prep.js`), the sea foam's sort, and the fight's shield hologram. The rule is the same as round 1's:
the same picture, the same numbers, before and after numbers from the same tool with the two trees alternated, and a guard test (`tests/cpu-frame2.test.mjs`).

All numbers are **SwiftShader on a 4-core cloud container that other agents loaded at the same time** (load average 6 to 15), unless a line says Node. The before
tree is f86ba8f9 (main plus this round's merged startup, hitches and CPU work).

## How the garbage was found: the sampler was blind, an exact counter was not

Round 1's allocation sampler (CDP `HeapProfiler.startSampling`) saw about a sixth of what the collector's trace said the galaxy map allocated. Two other ways worked:

- **An exact heap counter around code**: Chromium with `--enable-precise-memory-info` makes `performance.memory.usedJSHeapSize` exact and live, and with a big young
  generation (`--js-flags=--min-semi-space-size=256 --max-semi-space-size=256`) a scavenge rarely falls inside a measured stretch. A scratch tool served the game with
  chosen functions rewritten as wrappers (`function f(` to a wrapper and `f__raw`), or with a probe call put at the start of chosen lines, each probe charging the
  bytes since the last one to that stretch. That split the map's frame statement by statement. (Wrapping the small functions called for every star distorts: each
  call's rest array and its boxed answer show up as garbage. Line probes outside the per-star loops do not.)
- **Node with its own sampler, on the pure parts**: the world maps' jobs run in Node, and Node's sampling profiler with `includeObjectsCollectedByMinorGC` counts
  every allocation: 357 MB for one barren world's 384 x 192 map, by site.

The V8 behaviors behind nearly all of it, each checked in Node:

1. **`Math.hypot` allocates.** V8's builtin (`src/builtins/math.tq`) copies its arguments into a new array and boxes its answer: 104 bytes a call in a warm loop
   (`hypot3` in the same loop: 16, its boxed answer). `labelAlpha` made 162 bytes a call with it.
2. **A `for...of` over an array, in a function V8 leaves in its baseline tier, makes an iterator result per element**: 470 KB for a 12,000-element loop, every pass, and
   a small function with such a loop, called 300 times, was still in Sparkplug in Node (`%GetOptimizationStatus`); in the page the map's once-a-frame loops showed the
   same garbage (about 15 to 40 bytes a star, by the line probes). An indexed loop makes nothing.
   (The same goes for `for (const [a, b] of list)`: array destructuring is the iterator protocol too.)
3. **A double passed to or returned from a function V8 did not inline is boxed.** `hash` returning its double to `noise3`, `noise3` to `fbm3`: inside a big caller
   (terrain.js `shape`, celestial.js `rockColor`) V8 spends its inlining budget early, and each of the 12 million hashes of a world's map was a 16-byte box.
4. **A closure made inside a hot function is an allocation per call**: terrain.js `sampleFace` made one for each of its four channels on every call.

## What was found and fixed

| | where | what it was | what it is now |
|---|---|---|---|
| 1 | `src/render/gfx.js` `hypot2`, `hypot3` | `Math.hypot`'s array and box (above), in the galaxy map's per-star code and the world maps' texel loops | The builtin's own steps written out (each \|x\| over the largest, the squares summed with Kahan's compensation, the root times the largest, an infinity winning over a NaN): **the same double to the bit**, held equal to `Math.hypot` on 400,000 random numbers and every pair and triple of the edge cases by the test (6,000,000 here), 5.8 times faster in Node. Used in `galview.js`, `galmw.js`, `galaxy-map.js`, `panels.js` (every 2- and 3-argument call there, by a script) and the world maps' loops. |
| 2 | `src/flight/galview.js` `starField().drawn` | A new 12,000-entry array a frame, and `for (const [id, e] of fade)` (an entry pair and an iterator result each) | `drawn(now, out)` fills the array it is given (the map's kept `galDrawn`; the prewarm, which holds on to its list, still takes a new one); the fades walked with `Map.forEach` (the same order and the same deletion semantics as the `for...of`). 1.36 MB to 15 KB a frame. |
| 3 | `galaxy-map.js` `galaxyData`, `countShown`; `ui/pilot/panels.js` (the population loops); `galmw.js` `drawMwStars` (the stars, the todo list, the lanes); `drawn()`'s chosen loop; `panels.js` `drawGalaxy` (the marks and flags) | `for...of` loops over the 12,000 stars in once-a-frame functions | Indexed loops (the same semantics on plain arrays: the length read each step, a hole read as `undefined`). |
| 4 | `src/flight/panels.js` `drawSystemEmblems` | For every settled star on the screen (thousands) a `[x, y, q]` array, a projected point and an entry, then `map`, `filter` and `sort`, to draw at most 40 | Stars whose faction has no emblem passed over before their place is asked (they were filtered out after it), an entry only where the emblem has a size, the caller's place given in one kept array that the function takes apart at once. The stable sort sees the same entries in the same order: the test draws 30 random sets both ways on a recording context and compares every call. |
| 5 | `src/render/gfx.js` `noise3`, `fbm3` | Each `hash` (and in `fbm3` each octave's `noise3`) a call whose double was boxed where V8 had not inlined it: half of a world's map's garbage | The eight corners' hashes written out in `noise3`, and `noise3`'s whole body written out per octave in `fbm3`: the same integer steps and the same expressions in the same order. Held to the old code (copied into the test) on 200,000 random points, every octave count, 2,000,000 here. |
| 6 | `src/flight/terrain.js` `sampleFace` | A closure made for each of its four channels on every call, and an array destructuring | The four columns written out in the order the arguments were evaluated. |
| 7 | `src/render/celestial.js` `rockColor`, `landColor`, `plateHiGen`, `plateTextureGen` | `mix` and `mul` making three to eight color arrays a texel; a `land` closure per texel of the fine map; a new direction array per texel for `terrainUnit` and `riverAt`; `Math.hypot` for the steepness | `rockColor` worked in numbers into one kept array (its three callers copy it into their map at once); `landColor` worked in numbers (biomeColor's lookup, the mixes and the snow, the same operations in the same order), one array made; the fine map's land color asked for straight; one direction array filled again (`terrainUnit` and `riverAt` read it at once); `hypot2`. `landColor` held to the arrays' way on 2,000,000 random inputs here; the maps' bytes held by golden md5s (below). |
| 8 | `src/flight/sea-fft.js` `foamBiasGen` | `need.sort()` on 65,536 doubles for one quantile (about 25 ms of one frame near a world with seas on the loaded machine) | `kthSmallest`: Hoare's selection, linear, giving the very number the typed array's sort put at that index (NaNs last, -0 before +0: counted, not compared), in a frame of its own (a `yield` before it). The test holds it to the sort on 2,500 random arrays full of ties, signed zeros and NaNs, and three seas' biases to the old code's. 5.4 ms to 1.3 ms in Node on 65,536 values. |
| 9 | `src/ui/pilot.js` `pl` | A literal with 230 getters and setters: V8 makes it with **dictionary properties** (any literal with getters of its own, from about a hundred: checked), so every `pl.x` in the pilot's modules was a hash lookup | `const pl = Object.defineProperties({}, Object.getOwnPropertyDescriptors({ ...the same literal... }))`: the same getters and setters, all own, enumerable and configurable as before, on a plain object that V8 keeps fast. Two lines of `pilot.js`; `tests/pilot-split.test.mjs`'s locator of the block edited to match (one line, commented). The test evaluates the block's own text in a child node with natives: the copy fast, the bare literal slow. In Node a `pl.x` read went from about 10.3 ns to 1.3 ns. |

### The world maps (Node, one world, the job run whole)

| | before | after |
|---|---|---|
| barren world, 384 x 192 map: garbage | 361 MB | 95 MB |
| living world, 384 x 192 map: garbage | 444 MB | 150 MB |
| barren world, 1024 x 512 fine map: garbage | 2,360 MB | 482 MB |
| living world, 1024 x 512 fine map: garbage | 2,812 MB | 1,057 MB |
| fine map build time, barren / living / icy / desert (ms, loaded machine) | 1,184 / 2,005 / 1,336 / 1,363 | 717 / 1,217 / 628 / 680 |
| 384 map build time, same order | 245 / 487 / 356 / 260 | 196 / 349 / 144 / 107 |

The maps are **the same bytes**: the md5s of the 384 map, its clouds and the fine map, for a barren, living, icy and desert world, are equal between the two trees,
and the test holds the barren and living ones to golden md5s taken from f86ba8f9 (as `tests/world-prep.test.mjs` already held its own). World preparation is finite
work (`prepStats` and `prepState` sampled every 8 s by p4 with a scratch script: the base map, then its fine map and the next world's map, done about two minutes
after a system is entered, after which a tick costs about 0.1 ms), so this is the first minutes in a system; it is also most of what a measuring window catches there.

## Before and after

### The galaxy map's "260 to 720 MB/s" was mostly a worker

Round 1's GC figure took every collection in the trace together. The trace holds every thread's, and the galaxy map runs the bubbles' fill in a worker
(`src/render/bubblefill-worker.js`, its own heap): 118 of the 150 collections in 6 s were the worker's, off the main thread, and taking the two heaps' sizes as one
(`usedHeapSizeBefore` of one minus `usedHeapSizeAfter` of the other) made most of the megabytes. `tools/cpu-frame.mjs` now reads **the page's main thread on
its own** (`mainThreadOf`, `gcStatsOf(events, s, thread)` in `tools/cpu-frame-lib.mjs`: its `CrRendererMain` from the trace's thread names) and prints the old
all-threads figure and each other thread beside it. On the main thread the galaxy map made 162 MB/s and 32 minor collections in 6 s before this round, not 600.

### The tool, main thread (alternated, `--no-profile --no-heap --seconds 6`, the per-thread tool in both trees)

(SwiftShader, loaded machine, JS-side ms a frame; "MB a frame" is the main thread's MB/s over the frame rate, steadier than either; two runs each way)

| scene | median | p90 | p99 | worst | frames over 16.7 ms | main thread MB/s | **MB a frame** | minor+major GCs (6 s) | GC pauses ms | all threads MB/s (round 1's figure) |
|---|---|---|---|---|---|---|---|---|---|---|
| galaxy | 25.9 / 56.0 → 33.2 / 41.1 | 44.4 / 93.4 → 48.3 / 68.0 | 70.7 / 535.9 → 58.1 / 370.2 | 75.0 / 535.9 → 386.6 / 370.2 | 120/131, 46/46 → 106/109, 61/61 | 162 / 83 → 73 / 62 | **7.5 / 11.0 → 4.1 / 6.1** | 32+0 / 17+1 → 15+1 / 13+1 | 127 / 222 → 102 / 157 | 604 / 304 → 460 / 228 |
| station | 16.1 / 70.3 → 16.3 / 49.7 | 28.0 / 101.6 → 31.5 / 106.7 | 44.5 / 439.8 → 39.8 / 192.6 | 44.5 / 439.8 → 39.8 / 192.6 | 20/45, 12/12 → 23/47, 17/17 | 37 / 11 → 25 / 13 | **5.0 / 5.9 → 3.3 / 4.6** | 7+0 / 4+1 → 5+0 / 5+0 | 37 / 281 → 27 / 367 | 37 / 164 → 25 / 215 |
| cruise | 19.9 / 25.1 → 17.2 / 27.6 | 30.3 / 32.7 → 29.7 / 49.7 | 91.1 / 38.8 → 39.4 / 56.4 | 91.1 / 38.8 → 39.4 / 56.4 | 36/50, 37/40 → 30/55, 36/38 | 30 / 26 → 20 / 5 | **3.7 / 4.0 → 2.2 / 0.8** | 7+0 / 6+0 → 5+0 / 2+0 | 27 / 10 → 29 / 10 | 59 / 63 → 56 / 46 |
| rocky | 24.6 / 38.8 → 20.7 / 39.0 | 38.1 / 52.3 → 32.0 / 60.0 | 41.3 / 58.8 → 43.1 / 71.9 | 41.3 / 58.8 → 43.1 / 71.9 | 41/44, 25/25 → 27/39, 27/27 | 39 / 21 → 12 / 17 | **5.5 / 5.3 → 1.9 / 3.9** | 8+0 / 5+0 → 3+0 / 4+0 | 31 / 48 → 14 / 37 | 39 / 21 → 12 / 17 |

### The first round of runs (round 1's all-threads figure, before the tool's fix; three galaxy runs and two of the flight scenes each way)

| scene | median | worst | all threads MB/s | **MB a frame** | minor+major GCs (6 s) | GC pauses ms |
|---|---|---|---|---|---|---|
| galaxy | 27.2 / 30.6 / 57.5 → 28.9 / 30.7 / 34.8 | 69.4 / 75.4 / 129.2 → 60.5 / 84.2 / 436.0 | 854 / 662 / 269 → 487 / 359 / 234 | **38.3 / 33.4 / 31.5 → 21.9 / 19.2 / 19.8** | 380+1 / 156+1 / 95+0 → 170+1 / 135+1 / 93+1 | 475 / 337 / 323 → 333 / 239 / 322 |
| station | 29.7 / 32.5 → 19.4 / 41.8 | 61.7 / 101.9 → 59.6 / 92.1 | 42 / 43 → 38 / 26 | **7.4 / 9.2 → 5.2 / 6.6** | 9+0 / 9+1 → 8+0 / 7+0 | 108 / 154 → 110 / 207 |
| cruise | 18.8 / 21.6 → 22.8 / 19.8 | 36.7 / 60.0 → 39.1 / 52.8 | 37 / 26 → 16 / 16 | **4.3 / 3.1 → 2.0 / 1.8** | 8+0 / 6+0 → 4+0 / 4+0 | 45 / 24 → 11 / 13 |
| combat | 28.8 / 30.0 → 44.3 / 30.7 | 70.1 / 70.4 → 75.5 / 64.3 | 54 / 32 → 22 / 21 | **6.3 / 4.7 → 3.6 / 3.0** | 11+0 / 7+0 → 5+0 / 5+0 | 70 / 27 → 26 / 37 |
| rocky | 31.1 / 36.9 → 28.9 / 48.0 | 189.1 / 263.5 → 394.8 / 148.3 | 38 / 28 → 23 / 12 | **7.0 / 6.1 → 4.5 / 3.1** | 8+0 / 6+0 → 4+1 / 3+0 | 71 / 56 → 67 / 24 |
| sysmap | 17.7 / 30.2 → 20.9 / 19.5 | 29.6 / 52.2 → 48.7 / 38.4 | 42 / 32 → 16 / 10 | **4.6 / 6.7 → 1.9 / 1.5** | 9+0 / 7+0 → 4+0 / 3+0 | 39 / 45 → 31 / 15 |

What the tables say, read with the load in mind (other agents' browsers and test suites ran beside these; one scene's median moves by 2x between two runs of one tree):

- **The garbage a frame is down by a third to two thirds in every scene**, on the main thread: the galaxy map 45%, the station 30%, the cruise 40 to 80%, low over the
  rock 25 to 65%; in the first round, by round 1's figure, the system map 60 to 80% and the fight 40%. **Minor collections fewer** in nearly every pair.
- **The flight scenes' share is the worlds' maps'** (world-prep): a measuring window in the first minutes in a system catches them (the base maps' garbage cut by 65 to
  75%, the fine maps' by 60 to 80%, above), so the drop there is what the first minutes in a new system get, and less once the maps are all made.
- **The frame's JS time** does not move outside the noise here: the collector's pauses were a few percent of the time, and SwiftShader shares the processor with the
  game. The real card's runs will say more (the commands below). Exactly the same pictures and numbers: see the tests.
- **The worst frames** (370 to 536 ms in the galaxy map, 190 to 440 ms by the station) are single frames in both trees, a world's map or a major collection in the frame
  on the loaded machine, as in round 1.

### For the coordinator, on the RTX 3060 Ti

```
node tools/cpu-frame.mjs --realgpu --scene galaxy --no-heap --no-profile --json cf2-gal-A1.json           # about 1 min; three times each way, alternated
node tools/cpu-frame.mjs --realgpu --scene station,cruise,combat,rocky,sysmap --no-heap --no-profile --json cf2-fl-A1.json   # about 4 min; twice each way
```

For a "before": `git worktree add ../sw-before f86ba8f9`, copy `tools/cpu-frame.mjs` and `tools/cpu-frame-lib.mjs` from this branch into it (the main thread's
figure needs the new lib), and run the same commands there, alternating. Read the "GC (the page's main thread)" line, and its MB/s over the frame rate.

## The picture

Every change gives the same numbers, so the same pixels, and the tests hold each to the old code: `hypot2`/`hypot3`, `noise3`, `fbm3` and the foam's quantile to
the bit; the emblems call for call on a recording context; `landColor` on 2,000,000 random inputs here; a barren and a living world's maps by golden md5 (an icy and
a desert one too, here). Shots of the galaxy map from both trees were taken (`Math.random` pinned, and then the clock too), but two runs of one tree already
differ by 72,000 to 1,000,000 bytes of 2,073,600 (the film's grain, the clock, the bubbles' worker answering when it does), as much as the two trees do, so they
cannot show a difference either way; round 1's A/B in one page was not repeated. Zero readbacks: no read was added. The gl-check budget: no `getError` added.

## Not done, and why

- **The fight's shield hologram** (`src/flight/hud.js` `drawShield`, about 1,300 one-unit fills a hit, each with its own `rgba(...)` style): an exact replacement
  with ImageData was tried and is not possible. Measured in Chromium, 1 x 1 `fillRect`s of random `rgba` colors over random backgrounds against a source-over in
  JavaScript (in floats, or the alpha made a byte first): 13,412 and 13,258 of 16,384 pixels differ on both a CPU-backed and a default canvas, 6,009 of them over fully
  opaque pixels. Beyond the rounding: the blend needs the layer's own premultiplied pixels, which only a read back gives (lossy where the alpha is low, and against the
  zero-readbacks rule), and laying a prepared buffer over the layer once composites the dots in a different order and rounding than one fill after another. It stays
  as it is until it is drawn on the card (new drawing, another round).
- **The galaxy map's last megabytes a frame** are the frame's own data: each on-screen star's place and foot (`s.at`, `s.foot`, two small arrays, read by about forty
  places in the picking, the names and the marks, so not reused: an old array kept by one of them would change meaning), its projected points and the deferred stem
  and footing draws. Making them free means restructuring the map's drawing and every reader; the round stopped at what keeps the code's shape.
- **The boxes that remain in the world maps**: a double passed to `fbm3` from `shape` or `rockColor` is boxed where V8 did not inline `fbm3` there; and one boxed
  answer can remain from `hypot2`/`hypot3` where V8 keeps it tagged (16 bytes; the builtin made about 100). Forcing the inlining is not in the code's hands.
- **`landColorPg`** (`src/flight/planet-climate.js`, terrain version 4's living worlds) still makes its arrays: the same rewrite as `landColor` would do, not done in
  this round.
