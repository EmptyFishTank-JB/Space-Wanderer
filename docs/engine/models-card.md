# The flight's 3D models and the card: what the processor still drew (2026-12-31)

The smoothness push (owner, 2026-12-30). The surface round's note (`docs/engine/surface-perf.md`, "Not done") reported that with the GPU renderer on, Earth's 14 to 20 traffic ships
were "drawn by `render.js model()` into the opaque layer by the processor's rasterizer, not by the card's models pass". This round looked for every place in ordinary play where
3D things (traffic, ships in cruise, a fight's ships, wrecks and canisters, the stations' parts, rocks, the hangar's parked ships, the shipyard's preview; the holograms are the HUD's)
are still rasterized on the processor with the card on, and moved what it found to the card.

All numbers are **SwiftShader on a 4-core cloud container other agents were loading at the same time** (load average 8 to 17): the JS columns are what carries over (the card's waits
are left out), the card's own times need the owner's RTX (`tools/models-card.mjs --realgpu`, below).

## What was found

Counted in the real game with the probe now in `tools/models-card.mjs`: the walk raster's triangles filled per frame (a triangle recorded for the card left out), and every call
of `render.js model()`, by kind and distance.

**The finding as reported was not the case: near Earth's station all 19 traffic ships are the card's** (66 card instances a frame, 0 processor triangles). What `model()` was doing
for them is their *points of light*: a ship farther than 40 km is a point, and the point is the card's too (`this.PT.dot`, GPU stage 5g); the processor's part is finding out
whether a world hides it (`occluder`) and the pixel's place: 0.02 to 0.06 ms a frame for Earth's 19 in cruise here. (Made without arrays, `occluder` was no faster in Node: V8
already keeps those arrays off the heap, 0.47 against 0.49 us a call with 12 worlds, 5.8 against 5.3 with 200; left as it was.) The same in every
scene looked at: the busy station (51 instances), the hangar from inside (40), a fight (the pirates, the wrecks and the canisters are models like any), gravitational cruise near
Earth (the traffic far points), the cockpit view turned away from the station (the drum's box still covers the picture: on the card).

What the processor still did with the GPU renderer on:

| | where | what | now |
|---|---|---|---|
| 1 | `render.js` render, the lens | **A black hole's lens bending any one model sent every station and every model of the frame to the processor**: `if (bent.length \|\| !this.sceneOnCard(...))`. A bent *shape* needs a ship within ~80 km of the hole (shapes end at 40 km, the lens bends from half the hole's distance in), so in play it is a far traffic point near the hole that does it, and your own ship, the station and its traffic then went through the processor's rasterizer: **2,691 triangles a frame** in the tool's scene, `model()` 1.42 ms. | The bent ones are drawn on the processor before the lens, as ever (the lens bends what is drawn before it, on the card too: `holeOnCard` lays the layers in first); the rest are the card's as anywhere. They were drawn after the lens either way, so the order is the same. 0 triangles, `model()` 0.02 ms. |
| 2 | `render-post.js` sceneOnCard, `gpu-models.js` planScene | **A card plan with nothing on the picture fell back to the processor for everything**: where every model and station the card would draw is off the picture or behind the eye (the free camera turned from the ship, the ship behind the eye in orbit), `planScene` returned null and `render.js` drew every model and station with `model()` and `station()`, walking each polygon only to find it off the picture: 3.1 ms a frame for the survey ship behind the eye in the probe's Earth orbit view. | `planScene` hands back its leftovers in `env.left` (the points of light, the far stations' specks, the models it would have drawn and their rocks), and `leftOnly` draws just those, with the flashes and the creatures' light as a drawn plan does (`stats.gpuLeft` counts them). Without `env.left` a null plan is as it was (15 test files call `planScene`). |

Left on the processor, and why:

- **The models a black hole's lens bends** (a far point near the hole, in play): the lens is drawn over what is drawn before it, on the card as on the processor. Drawing them on the
  card before the lens would need the models pass twice in a frame (before and after the hole). They are points of light in play, so it is a pixel each. (TODO's "Everything on the GPU".)
- **The shipyard's turning ship and the system map's port views** (`src/flight/preview.js`, from `port.js`, `pilot-racinghub.js` and `sysmap.js`): a 96 x 54 picture drawn into a
  2D panel each frame the tab is open, docked. Measured in Node: 0.2 ms (a hand-coded hull, about 120 faces) to 2.1 ms (the Latchwing, 2,676 faces) here. It is part of the panel's
  2D canvas, which the HUD's own pass takes to the card; a card picture in it would have to be copied back into that canvas (a readback risk) or the panel drawn on the card. A
  follow-up in `docs/TODO.md` (a small target of its own and a quad over the panel, as the cockpit's feed tiles do).
- **The concourse on foot**: 144 triangles a frame filled by the walk raster (`Raster.replay` where the room's record has a material the card does not draw, the doors' frames,
  the people's sprites). The walk renderer's, not the models' (cpu-frame.md: "the processor's own picture").
- **The survey ship's interior and its hull through the glass** are recorded for the card (`interior-gl.js`): not processor fills.

## The tool: `tools/models-card.mjs`

```
node tools/models-card.mjs [--realgpu] [--scene earth,orbit,cruise,station,combat,hole | all] [--seconds 6] [--warm 3] [--shots DIR] [--json out.json] [--root CHECKOUT] [--eval "expr"]
```

Six scenes (one page a system): **earth** (Sol, 2.5 km off the Earth station's slot, its 19 traffic ships, chase view), **orbit** (the free camera 250 m ahead of the ship 1,200 km over
Earth, turned from it: the card has nothing on the picture), **cruise** (gravitational cruise 60 km out from the Earth station: the traffic as far points), **station** (cpu-frame's busy
station), **combat** (four pirates put ahead, two loot canisters), **hole** (mw1:-1.-1.-1.32's black hole from 150,000 to 200,000 km in cruise, chase view, a ship put near the hole so
the lens bends it). For each: the frame's JS (callbacks less the card's waits) median, p90, p99, worst and frames over 16.7 ms; the models' part on the processor and, with timer
queries, on the card, and the card's whole frame; the processor's triangle fills a frame; `model()` calls and ms; card instances; readbacks; meshes uploaded.

`--shots DIR`: the clock pinned (`performance.now`, `Date.now` and `Math.random` held, so every frame draws the same moment), then the same frame as the game draws it (`<scene>-B.png`),
with the old fallbacks back (`SpaceRenderer.oldFallbacks = true`: `<scene>-A.png`) and as now again (`<scene>-B2.png`, the noise floor), and their differences printed.

**For the coordinator, on the RTX 3060 Ti** (each about 3 to 4 minutes):

```
node tools/models-card.mjs --realgpu --json models-card-rtx.json --shots models-card-rtx
git worktree add ../sw-before 6c6a6a4b
node tools/models-card.mjs --realgpu --root ../sw-before --json models-card-rtx-before.json
```

(`--root` serves the before tree's game with this checkout's tool helpers; its shots have no A.)

## Before and after

SwiftShader, loaded machine, 640 x 360, HIGH, render scale 1; two alternating runs of each tree (`--seconds 6 --warm 3`), the same tool. Columns: the frame's JS median (each run),
the models' part on the processor (median), processor triangle fills a frame, `model()` ms a frame.

| scene | JS median, each run | p90 (mean of runs) | p99 | worst | frames over 16.7 ms | models part median | models part p99 | processor fills a frame | `model()` ms a frame | card instances | readbacks | mesh uploads |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| earth | 21.5 / 28.5 -> 27.8 / 28.9 | 37.6 -> 44.1 | 52.4 -> 56.5 | 57.3 -> 64.3 | 36/39, 36/36 -> 24/27, 30/30 | 3.35 -> 1.6 | 16.0 -> 7.7 | 0 -> 0 | 0.04 -> 0.11 | 65.9 -> 63.8 | 0 -> 0 | 0 -> 1 |
| orbit | 9.4 / 8.6 -> 6.9 / 9.2 | 13.8 -> 15.3 | 19.8 -> 22.5 | 24.1 -> 34.3 | 3/112, 3/129 -> 9/105, 5/116 | **0.8 -> 0.4** | 3.9 -> 5.6 | 0 -> 0 | **0.53 -> 0.08** | 0 -> 0 | 0 -> 0 | 0 -> 0 |
| cruise | 90.6 / 71.2 -> 70.8 / 104.5 | 121.7 -> 150.3 | 121.7 -> 150.3 | 135.1 -> 182.2 | 5/5, 4/4 -> 4/4, 4/4 | 0.95 -> 0.95 | 1.2 -> 3.4 | 0 -> 0 | 0.04 -> 0.11 | 1 -> 1 | 0 -> 0 | 0 -> 0 |
| station | 13.2 / 13.2 -> 11.7 / 14.2 | 17.8 -> 24.0 | 23.9 -> 26.6 | 24.8 -> 29.0 | 4/37, 4/34 -> 9/36, 10/30 | 1.05 -> 1.05 | 4.9 -> 6.6 | 0 -> 0 | 0 -> 0 | 51 -> 51 | 0 -> 0 | 0 -> 0 |
| combat | 19.6 / 15.9 -> 16.2 / 19.4 | 25.5 -> 29.3 | 32.8 -> 67.3 | 33.3 -> 91.8 | 56/80, 37/95 -> 43/93, 53/79 | 0.7 -> 0.7 | 7.4 -> 3.2 | 0 -> 0 | 0.01 -> 0.03 | 2.2 -> 2.1 | 0 -> 0 | 0 -> 0 |
| hole | 12.0 / 11.7 -> **8.0 / 8.7** | 20.4 -> 11.7 | 25.5 -> 27.5 | 26.2 -> 37.5 | 4/26, 3/22 -> 2/28, 1/30 | **1.25 -> 0.4** | 6.4 -> 2.3 | **2,691 -> 0** | **1.55 -> 0.02** | 0 -> 1 | 0 -> 0 | 0 -> 0 |

What it says, read with the load in mind (the same scene's median moves by up to 1.5 times between two runs of one tree here, and a p99 or worst is one or two frames of 4 to 130):

- **Where the code changed what runs, it shows**: next to the black hole the processor no longer rasterizes your ship (2,691 triangles a frame to 0, `model()` 1.55 to 0.02 ms,
  the models' part 1.25 to 0.4 ms, the frame's JS median 11.85 to 8.35 ms, -30%); in orbit with the ship behind the eye `model()` is 0.53 to 0.08 ms and the models' part halves.
- **Earth's station, the busy station, the fight and cruise were the card's already** (0 processor triangles before and after; the same instances): their differences are the load's.
  Cruise gave 4 or 5 frames in 6 s on both trees (70 to 105 ms of JS a frame, none of it the models': the cruise's own work, another round's).
- The after runs' first pair had an `occluder` without arrays in it, since taken back (no faster: above); it touched only the far points (0.02 to 0.11 ms a frame either way).

**Readbacks: 0 in every scene, before and after.** Mesh uploads during the measured seconds: 0, except one in one run by Earth (a hull of the traffic sent through the upload queue's
budget, ahead of being drawn; first-time model uploads are prefetched as before: `planScene` wants every traffic hull ahead, `docs/engine/hitches.md`). No `getError` added.

## The picture

The same frame, the clock pinned, old way against new in one page (`--shots`):

| scene | B against B2 (the noise floor) | A (old) against B (new) |
|---|---|---|
| earth | 60 pixels differ, at most 1 level | 44 pixels, at most 1 level |
| orbit, cruise, station, combat | 0 | 0 |
| hole | 0 | 616 pixels (232 by more than 2 levels, at most 177), all in your own ship's box (272..369, 192..261 of 640 x 360) |

`docs/engine/models-card/`: `earth-B.png` (the Earth station and its traffic, the card's), `orbit-B.png` (the ship behind the eye: nothing of the models on the picture), `combat-B.png`
(a pirate ahead, the card's), `hole-A.png` and `hole-B.png` (the old and the new frame), `hole-crop.png` (your ship, the processor's left, the card's right, 3x).

- Wherever the old fallback drew nothing visible (the plan off the picture) or the card already drew everything, the new picture is the old one to the bit, or within the noise
  floor of two pictures of the new way.
- **The hole**: the only difference is your own ship, drawn by the card now (equal or better: the card's crisp window edges against the processor's stray row of pixels under them;
  `docs/engine/models-card/hole-crop.png`, processor left, card right). The bent point and the lens are the same.

## Files

`src/flight/render.js` (the lens's line; `SpaceRenderer.oldFallbacks`), `src/flight/render-post.js` (`sceneOnCard` asks for the leftovers; `leftOnly`), `src/flight/gpu-models.js`
(`planScene`'s `env.left`), `tools/models-card.mjs`, `tools/models-card-lib.mjs`, `tests/models-card.test.mjs`.
