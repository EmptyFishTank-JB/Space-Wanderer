# The gas giant air's cost (2026-12-27)

The owner's RTX run of 2026-12-24 (`docs/rtx-runs/2026-12-24.md`) had the giant's air at 11 to 16 ms a frame inside the air, and about the same with the stage 2 to 5 features off and fewer rays: the cost did not follow the rays or the work a point, so it was mostly the march's own overhead. This pass cuts that overhead and the work a point, with the picture kept: every view within 4 levels of before, under 0.1 level on average, no pixel over 8.

Built and measured on SwiftShader; **untested on a real card**.

## Measuring

`node tools/giant-air-cost.mjs` times the air's parts in each view (approach: `alt600`, `alt250`, `storm200`; inside the upper air: `alt80`, `tops25`, `dusk`; low over and in the clouds: `inside`, `speed`, `gap`; and the generated giant's `alt250`, `tops25`, `inside`):

- `march` the rays' steps, `over` the pass laying the air over the frame, each by the card's own timer where the browser has one (a real card), else by a wall clock round a wait of the tool's own (SwiftShader); `setup` the processor's side (`haze.js prepare`); and the whole frame.
- `--base DIR` runs another tree (e.g. main before this pass) in a second page of the same browser, the two turn about each view, and compares this tree's pictures to the base's.
- `--ab 'X|Y'` does the same for two sets of the march's defines in this tree: `--ab '|AIR_NT8'` is the noise read as stage 5 read it (eight fetches a point) against the 3D table (one filtered fetch), the one change whose gain only a real card can show.

## What was found (SwiftShader, 320 x 180, the march is 107 x 60 rays)

- The march is about 80% of the frame in the air; the pass over the frame 3%.
- Per layer, stage 5 bound six textures, drew, then copied the three records into the layer's place (147 copies a frame) with a read buffer switched for each: 21 calls a layer, 49 layers.
- No ray takes more than 41 layers unless its settings have the storm's towers: the last eight layers were drawn for nothing in every other frame. Most rays end well before that (45 to 75% of the layers' ray steps are live).
- Ended rays still blended their settings from four grid points, worked out the way's look from above and wrote six float targets every layer.
- A running ray blended its settings (24 texels) at every step though they are the same for the whole ray.
- The star's shadow through the cloud (`sunPast` and the tops' slope) is about a third of the work a point; the noise is eight texel reads a call, some 25 calls a point.

## What changed

- **Records drawn, not copied:** two sets of record arrays, the even layers' and the odd ones'; each layer draws straight into its own layer of one set while it reads the layer before from the other (no texture is read where it is drawn).
- **Four calls a layer:** every texture of the rays has its own unit for the whole march, and the march is two programs of one source (the even layers' and the odd ones', their samplers on different units), so a layer is a program, a framebuffer, its number and a draw.
- **41 layers without a storm tower** (`gpu-air.js layersFor`); the passes after are told how many.
- **Ended rays draw nothing:** the layer after a ray ends copies its state into the other state, then it discards; the layer it ended at is kept in the state and the passes after search a ray's records only up to it. The floor flag is packed with how it ended.
- **Each ray's settings once a frame** (`RAYSET_FS`, one draw of six layers before the march), read by each layer (six texels).
- **The noise one filtered fetch:** the table is a 3D texture (R8, 32 on a side, linear, repeating); the smoothed fraction goes through the card's own trilinear filter, the same blend as the eight reads.
- `tests/gpu-giantair-cost.test.mjs` guards all of this on a stand-in card that tracks the bindings and attachments (no copies, four calls a layer, no feedback loop in any draw, 41 or 49 layers, the discard, the settings pass, the 3D noise).

Not changed: the rays (3 px at 1x), the steps' rules and caps, the star's shadow, the processor's side. Tried and dropped: reusing the star's shadow a step or two along a ray (no gain on SwiftShader).

## Numbers (SwiftShader, `node tools/giant-air-cost.mjs --base <main bed159ed> --reps 5`, the two turn about; a loaded 4-core machine)

| view | march before | march after | frame before | frame after | picture (levels) |
|---|---|---|---|---|---|
| mavis alt250 | 154.1 | 110.9 | 181.5 | 135.8 | mean 0.00, worst 1 |
| mavis storm200 | 157.3 | 125.8 | 189.1 | 159.1 | mean 0.00, worst 1 |
| mavis alt80 | 155.0 | 105.4 | 178.5 | 128.5 | mean 0.00, worst 1 |
| mavis tops25 | 171.4 | 127.5 | 190.4 | 154.7 | mean 0.00, worst 4 |
| mavis inside | 194.9 | 161.4 | 219.1 | 187.6 | mean 0.00, worst 2 |
| mavis speed | 136.7 | 94.4 | 158.0 | 117.6 | mean 0.00, worst 1 |
| mavis gap | 259.9 | 239.5 | 282.4 | 257.7 | mean 0.00, worst 1 |
| mavis dusk | 111.6 | 98.0 | 140.9 | 126.0 | mean 0.06, worst 2 |
| gen alt250 | 143.2 | 114.8 | 165.1 | 135.6 | mean 0.03, worst 2 |
| gen tops25 | 116.8 | 90.1 | 129.4 | 103.1 | mean 0.00, worst 2 |
| gen inside | 91.5 | 78.4 | 110.0 | 103.2 | mean 0.06, worst 1 |
| **mean of 12** (with alt600, no air) | **141.0** | **112.2** | **179.6** | **150.3** | no pixel over 8 |

ms; SwiftShader's times say how the work is spread, not a card's. The overhead removed here (copies, calls, empty layers) is a larger share on a real card, where the 2026-12-24 run showed the march's cost not following its work; the 3D noise is no faster on SwiftShader (software filtering) and should be on a card. 0 syncs, 0 readbacks in every view.

Pictures (3x, before and after): `mavis-alt250-*.png`, `mavis-storm200-*.png`, `mavis-tops25-*.png`, `mavis-inside-*.png`.

## On the owner's card

```
git worktree add ../sw-before bed159ed
node tools/giant-air-cost.mjs --realgpu --base ../sw-before --reps 9
node tools/giant-air-cost.mjs --realgpu --ab "|AIR_NT8" --reps 9
```

The first is before against after, view by view, by the card's timer; the second the 3D noise against the eight reads. Also still left: the processor's side (`setup`, 0.5 to 4.5 ms here a frame: `propsAt` over the 209 points of the settings' grid, half of it the painting's field, `giantflow.js unlitAt`).
