# Frame pacing in and around the giants (the smoothness push, 2026-12-30)

The area: frame time inside and around the gas and ice giants (Mavis 1102, the ice giant, generated giants, their rings), the air's march, the lightning. The deep-perf rounds 1 and 2 are in `docs/deep-giant-perf/README.md`; this round does not redo them.

## The tool: `tools/giant-perf.mjs`

```
node tools/giant-perf.mjs --realgpu --only air   --out DIR    # 13 views inside and just over the air
node tools/giant-perf.mjs --realgpu --only light --out DIR    # flashes grown live from their first frame, and the storm's own strikes for 600 frames
node tools/giant-perf.mjs --realgpu --only orbit --out DIR    # orbit, high views, the rings and their shadow
   [--frames 40] [--diff DIR] [--cpuprofile] [--finish 'air march,post,...'] [--json FILE]
```

`dev/giant-shots.js run()` renders a view frame after frame with the clock running (1/60 s a frame), into a card-backed canvas as the game's own (the shots' canvas is a `willReadFrequently` one, which reads back every pixel it is given). A flash is born at the first timed frame and grown by the renderer itself, as in flight. For each view: the frame (render plus the wait for the card) as median, p90, p99, worst and the count over 16.7 ms; render's own processor ms; the wait for the card apart; and the frame in parts (`tools/drive-profile-parts.mjs`'s, plus the air's setup, the lightning's growth and passes, the rings in the air, the overlays, the raster upload, and the copy of the picture onto the page's canvas), each with its processor ms and, on a real card, its card ms by timer queries. `--finish` splits SwiftShader's card work by waits at the parts' edges (its times are then the measuring's). The tool builds what the loading screen builds before play, so a first flash is timed as in the game. A full set is a few minutes on the RTX.

## What the RTX said (owner's RTX 3060 Ti, coordinator's runs)

Before (main 69ae4ddc with the tool): zero frames over 16.7 ms in all 32 views (0/520, 0/1860, 0/360), zero readbacks; worst medians 4.7 ms (ice:inside), 5.0 (mavis:nbetween+bolt), 5.5 (mavis:alt250). Three things looked large and were the tool's reading, not the game:

- **card "post" 3.0 to 3.9 ms** in the orbit and tops views. On SwiftShader the frame's end passes (everything gpuTail draws) are 3 to 6 ms of the card's ~100: the 3 ms was the frame waiting to copy the card's picture onto the page's canvas, counted in the open timer window. With the copy a part of its own ("canvas copy") and the wait printed apart, the RTX shows the copy at 0.1 to 0.9 ms and the wait 1.9 to 4.2 ms.
- **processor "other" 2 to 3 ms**: the tool closed its frame after its own one-pixel wait for the card. It closes after render now; "other" is gone.
- **a 404 on every run**: `context.js` fetched `precache-manifest.js` relative to the page, so a page under `dev/` missed it. It is fetched from the app's root by the module's own address now (the same file for the game).

After (branch at d72dcbf2): still zero frames over 16.7 ms (0/520, 0/1860, 0/360), zero readbacks; medians 3.1 to 6.0 ms. The spikes the round went after: mavis:nbetween+bolt js worst 9.7 → 7.8 ms; ice:inside js worst 6.7 → 3.9. The lightning set's medians read 0.5 to 1 ms higher and the march a little higher in some views (alt250 1.99 → 3.29): nothing on the branch touches the march or its shaders; the tool's canvas changed (card-backed now), so the like-for-like is main with the new tool (below).

## What changed (the same pictures)

1. **The flashes' growth off the main thread** (`src/flight/lightning-worker.js`, `lightning3d.js growAhead`, `lightning.js growAll`, `boltReplay`). A flash's breakdown model (the field relaxed over its whole grid every step) was its one big processor cost: 2 to 4 ms in a frame while a leader stepped out (Node here, per kind's worst frame: crawl 3.3, down 3.7, gap 4.0, spider 3.3, super 3.1; a megaflash's first frame 3.6, its first 30 steps relaxing four times over). A module worker now grows the same tree whole as the flash is made (the same `boltStart` and `boltGrow`, so the same tree to the bit), and `flashStep` takes its steps from it on the flash's own schedule (`boltReplay`: a cell a step, done at the same step). Until the worker answers, the steps are grown here as before; during the flash's first two frames, in the glow before its leader when nothing of the tree shows, they are owed instead, then caught up 20 a frame if the worker is late (a machine whose cores are all busy), never all at once. The answer is kept in a box the game's copy of the flash shares (`{ ...newFlash(), doneAt }`). The worker is started as the eye comes into a giant's air (`warmGrowWorker`), before the first flash. Where there is no worker (Node, the tests, a page that serves none) everything is as before. In the page, `flashStep` is now about 0.1 ms a frame, the layout frame at most 1.2 ms (SwiftShader's machine). Checked equal: 336 runs (8 kinds, 6 seeds, the tree in at frame 0, 1, 2, 4, 9, 30 or never, 60 and 144 fps): every frame's phase, lights, lit stretches and strike time the same.
2. **`boltGrow` faster to the bit** (`lightning.js`): φ^η worked out once per cell a step (up to eight channel cells touch it), the candidates in typed arrays kept on the state, the channel cells that are shut in (every neighbor already channel) skipped, and the relax's middle cells without the edge tests, all in the same order and the same sums, so the same pick and the same field. 240 bolts in Node: 3.8 to 4.3 s → 2.7 to 3.0 s (1.4x); every tree and field identical (`tests/giant-perf.test.mjs` runs it against the old loop, written out).
3. **The 3D lightning's and the wisps' programs on the loading screen** (`render/warm-list.js` 'giant-lightning', `gpu-lightning-draw.js warmFlashes`, `GpuAir.wispProg`). They were built on the first flash, the first wisps, in a giant's air: 19.6 ms stopped on a strike's frame on SwiftShader, the RTX's 6.5 ms "lightning" spike.

Pictures (SwiftShader, 320 x 180): the lightning views against the before run within 1 level of 255 (bolt 0.017 mean, intra 0.004 to 0.054, mega 0.143, the far deep flash and the gap channel 0), the same as two runs of one tree differ (intra 0.051, worst 1), and the before run drew into the old canvas. Readbacks 0 everywhere.

## Not changed, and why

- **The march (1.4 to 3.3 ms on the RTX)**, now the one big card part. Every view is under 6 ms a frame on the tool and none over 16.7 ms, the target with room; each cheaper march tried in round 2 changed the pixels.
- **A first flash's one-off processor ms** (the RTX's "lightning cpu" worst 3 to 4 ms on a view's first flash): the flash's code running for the first time (layout, thunder, the stretches packed); warm, a megaflash's thunder is 0.2 to 1 ms and its layout under 2.
- **The worlds' and the plumes' spikes** (ice:inside worlds 4.6, ice:orbit 3.4, layers 2.5 before): the giant's look and the drives' trail, generic world work (the processor agent's).

## Like-for-like on the RTX

```
git worktree add ../sw-main 69ae4ddc
cp tools/giant-perf.mjs ../sw-main/tools/ && cp dev/giant-shots.js ../sw-main/dev/
cd ../sw-main && node tools/giant-perf.mjs --realgpu --only light --out ../giant-main-newtool/light
```

The tool runs on main as it is (the warm-list item it asks for is skipped where it is not listed).

## Files

- `tools/giant-perf.mjs` (new), `dev/giant-shots.js` (`run()`, a card-backed canvas of its own).
- `src/flight/lightning-worker.js` (new), `src/flight/lightning.js` (`boltGrow`, `relax`, `growAll`, `boltReplay`), `src/flight/lightning3d.js` (`growAhead`, `growSome`, `warmGrowWorker`, `setGrowWorker`, `flashStep`'s owed steps), `src/flight/render.js` (one line: the worker started in `storm`).
- `src/flight/gpu-air-draw.js` (`wispProg`), `src/flight/gpu-lightning-draw.js` (`warmFlashes`), `src/render/warm-list.js` ('giant-lightning').
- `src/render/gpu/context.js` (one line: the manifest from the app's root).
- `tests/giant-perf.test.mjs` (new).
