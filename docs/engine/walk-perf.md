# Frame time on foot (2026-12-30)

The smoothness push (owner, 2026-12-30: "work on getting some things running smoother"), on foot: the station's concourse, the aerostats' promenade and keel gallery, the ocean
station's moon pool, the survey ship's rooms, an infiltration fight. The CPU round (`docs/engine/cpu-frame.md`) found the concourse to be "the processor's own raster plus CPU FXAA and
bloom": walking with the GPU renderer on, wherever no glass was in view, the walk still filled its triangles on the processor, ran the picture's effects on the processor's copy, and
the film look sent the picture up to the card again.

All numbers here are **SwiftShader on a shared 4-core cloud container** (other agents' test suites held the load at 11 to 18). SwiftShader's "card" is the processor, so the whole
callback (`cb`) does not fall when work moves to the card here; the JS-side time (`js`: the callback less the calls that wait for the card) is the number that carries over. The
owner's RTX run decides (commands below).

## The tool: `tools/walk-perf.mjs`

```
node tools/walk-perf.mjs [--scene arrive,ship,duct,shipwin,concourse,gallery,fight,promenade,keel,moonpool,hangar | all] [--realgpu] [--seconds 5] [--warm 12000] [--settle 2500]
                         [--profile] [--shots dir] [--ab] [--noise] [--off] [--gfx "aa=off,bloom=0"] [--eval "expr"] [--json out.json]
```

The real game (`index.html`, the GPU renderer and the one card frame, HIGH, render scale 1, 960 x 540), each place walked in turn (three pages: the station's system, Mavis for the
aerostats, the ocean station's): `ship` (a survey-ship room with no glass), `shipwin` (at the bridge's glass), `concourse` (the hall, its crowd walking), `gallery` (the bay gallery's
glass over the hangar), `fight` (an infiltration site, the alarm up, guards shooting), `promenade`, `keel`, `moonpool`, and `hangar` (flight, free camera, for comparison). For each:
`cb`, `js` and `gap` (the time between frames: the pacing seen) as median, p90, p99, worst and frames over 16.7 ms; the readback watch's counts over the same frames (readPixels,
card-to-processor copies, getImageData of a card canvas, waits, getError); the walk's breakdown (the card's interior pass, the picture's end). `--profile` adds the top functions by
self time. `--shots dir --ab` takes a still of each place with the clock and `Math.random` pinned and the film grain off (its noise is drawn from `Math.random`, which the two ways
call a different number of times), then the same with the walk's card work off (`WALK_CARD.on = false`, the processor's picture as before), writes both and pixel-diffs them;
`--noise` takes both stills the same way (the comparison's floor: 0 bytes in every place tried). `--off` runs the old way for a whole run: the "before" in the same tree.

**For the coordinator, on the RTX 3060 Ti** (each well under 8 minutes):

```
node tools/walk-perf.mjs --realgpu --json walk-rtx.json                                  # every place, the card's way (about 3 min)
node tools/walk-perf.mjs --realgpu --off --json walk-rtx-off.json                        # the same, the old way (the "before")
node tools/walk-perf.mjs --realgpu --scene ship,concourse,fight --shots walk-rtx --ab    # stills and the A/B diff on the card
node tools/walk-perf.mjs --realgpu --scene concourse,fight --profile                     # where the time still goes
```

## What was done

| | where | what it was | what it is now |
|---|---|---|---|
| 1 | `src/walk/walk-card.js` (new), `src/walk/render.js` `interiorAlone` | No glass in view: the walk's raster filled every triangle (`tri()`, 25 to 30% of the concourse's JS), AO and fog on its bytes, `putImageData`, a canvas `drawImage`. | The triangles are recorded (raster.js record mode, as at the helm) and drawn by the card's interior pass (`interior-gl.js`: its AO, fog and tints), laid on black in a byte frame on the card, then the picture's effects there (below). Nothing filled on the processor, no picture sent up. |
| 2 | `src/walk/walk-card.js`, `src/render/app.js` | With no flight frame ending the picture, the app read the picture back from its canvas for bloom, FXAA and sharpening (`picturePasses`: 15%, 11% and 6.5% of the concourse's JS) and the film look sent it up again. | The card ends the walked picture itself: bloom, FXAA, sharpening, the motion blur's trail and the palette, the card's passes with the processor's options in the processor's order, presented, put on the frame's canvas by one `drawImage` and noted as the card's picture, so the film look reads the texture and sends nothing (`filmFrom.card`). Where the processor drew the picture anyway (a fight: its shots are pixels in the raster and its gun is drawn on the picture after the view; the ductwork; a material the card does not draw), app.js hands that picture to the same end: sent up once, the effects on the card. |
| 3 | `src/render/app.js` | A frame or two without a card end and the app moved the picture to a processor canvas, after which nothing on the card could take it again. | While the walk's card end can take the frame (on foot, not flying, no SSAA), the app keeps the card's canvas. |
| 4 | `src/walk/interior-gl.js` `planes` | The card's interior pass worked each pixel's weights, 1/z, u/z and v/z out of the corners in the shader's single floats. A wall cut at the near plane has a corner thousands of pixels off the screen; down a long hall about one pixel in a hundred took the next texel (6,476 pixels of the concourse's still, up to 77 levels). | Each triangle's weights and its 1/z, u/z, v/z as planes about a point on the screen near it, worked out in doubles on the processor; the shader only adds small terms. The same pixels and texels as `tri()`: the concourse's still differs by 416 pixels, 336 of them by one level (the effects' rounding). The helm (`tools/bridge-card-check.mjs`) still passes: mean 0, max 1 level. |
| 5 | `src/walk/interior-gl.js` depth | 1/z went into the depth buffer as `1 - (1/z) / 64`: near 1.0 a float tells 1/z apart only to about 4e-6, so faces nearly in one plane (a door's leaf in its wall) tied on the card where `tri()` saw the nearer; a door on the concourse showed the wrong face (3,088 pixels, up to 49 levels). | `(1/z) / 64` by GREATER (cleared to 0): a float's precision relative to 1/z, as `tri()`'s comparison is; the state put back to LESS after the pass. 364 pixels at the same moment, up to 23 levels. |
| 6 | `src/walk/textures.js` `back`, `interior-gl.js` `AtlasPlan.key` | A room's live back wall (the hall's is 1536 x 110) was a new texture object at every redraw (0.15 s); a big texture is known to the card's atlas by its object, so each took a new slot, the atlas filled in seconds and started over (`resets` counting up), and that frame sent every texture again: a hitch. | The picture goes into the same object, its `rev` bumped: sent again into its own slot. A small texture refilled in place is hashed again. 0 resets on the concourse. |
| 7 | `src/ui/walk.js` | | `cardEnd: !hooks.overlay`: with a fight's gun to draw on the picture after the view, the view leaves the end to the app (which runs after the gun). |

The processor path keeps what it draws: `?walkcard=0` (or `WALK_CARD.on = false`), no card, the card's passes failing (three times: the processor from then on), SSAA, or a
processor canvas: the old way, unchanged.

## Before and after

SwiftShader, loaded machine, JS-side ms a frame (`js`), `node tools/walk-perf.mjs --scene ship,concourse,fight --seconds 6 --warm 10000`, the card's way and `--off` alternately
(two pairs; the second pair ran under a heavier load, its concourse got 30 to 53 frames in 6 s):

| scene | median | p90 | p99 | worst | JS frames over 16.7 ms |
|---|---|---|---|---|---|
| ship, a room with no glass (pair 1) | 9.3 → **1.8** | 13.3 → 4.3 | 16.4 → 7.7 | 17.9 → 10.6 | 3/337 → 0/339 |
| ship (pair 2) | 11.6 → 2.1 | 18.6 → 5.1 | 23.0 → 8.5 | 29.7 → 11.3 | 46/268 → 0/298 |
| concourse (pair 1) | 11.8 → **3.7** | 17.3 → 6.9 | 28.2 → 27.8 | 34.2 → 203.3 * | 35/293 → 4/267 |
| concourse (pair 2, heavily loaded) | 30.4 → 14.3 | 48.3 → 29.0 | 83.8 → 406.9 * | | 29/30 → 20/53 |
| fight (pair 1) | 9.1 → **5.3** | 13.1 → 8.5 | 18.0 → 11.3 | 20.6 → 15.5 | 7/344 → 0/347 |
| fight (pair 2) | 12.6 → 8.9 | 19.7 → 13.9 | 25.4 → 18.9 | 34.2 → 21.1 | 60/246 → 6/236 |

\* Those runs were before fix 6: the atlas starting over (a re-send of every texture in one frame) every few seconds. After it, 0 resets; the concourse's worst frame after fix 6 has
not been measured on a quiet machine (the container's load swung from 4 to 70 frames a second within one run): the owner's RTX run is the number to take.

An earlier full run (every place, one pass each way, the load as it came): concourse median JS 19.3 → 7.6, p90 37.3 → 13.7, frames over 16.7 ms 90/139 → 9/139; the ship's room
9.8 → 2.4 (13 → 0 over 16.7 ms). The places with glass in view (the bridge, the bay gallery, the promenade, the keel gallery, the moon pool) already ended on the card through the
flight's frame (`render-post.js gpuTail` with the walk's cover); they change only by fixes 4 to 6 (the card's interior pass itself).

On a real card the whole frame should fall with the JS: the walk's raster, AO and fog, the effects' read-back and the film look's upload are gone; the card's added work is the
interior pass (4 passes, 7 with AO) and the end (about 12 passes at 320 x 180).

**Readbacks: 0** in every place (the tool counts them). getError: none in the steady frame; 8 to 28 in the run's first second on the concourse (its arrival: the passes' first draws,
the gl-check budget's).

## The picture

A/B stills from the same pinned instant, the card's way against the old way, all effects on (HIGH: bloom, FXAA, pixel fog), 960 x 540 page pixels (each picture pixel 3 x 3):

| place | pixels that differ (of 518,400) | most levels | note |
|---|---|---|---|
| ship, a room with no glass | 0 | 0 | |
| concourse | 364 to 416 | 23 to 24 | 336 of them by 1 level (bloom and FXAA rounding on the card), the rest a few single picture pixels |
| fight | 24 (inside a 24-pixel margin) | 1 | the whole still differed by 51,657 pixels: the hurt flash's red frame round the edges in one of the two (a guard's hit landed in the unpinned moment between the stills; `--noise` there: 0) |
| keel, hangar | 0 | 0 | (the flight's way, unchanged by the toggle) |

`--noise` (both stills the same way): 0 bytes differ on the concourse and the moon pool, so what the A/B shows is the change itself. The places with glass (`shipwin`, `gallery`,
`promenade`) show large A/B numbers that are not the change: their view outside animates on clocks the tool does not pin (traffic, clouds); the toggle does not touch them.

## Not done, and why

- *(Round 2, below: done.)* **A fight's raster** is still the processor's (`tri()` 28% of its JS): its shots and blasts (`drawFx`) are plotted pixel by pixel into the raster's color against its depth, and its
  gun is drawn on the picture after the view. The card's end takes its effects (fix 2). Moving the raster means a card pass for the shots, then the interior pass with the gun after it.
- *(Round 2: done.)* **The ductwork** keeps the processor's raster (`vent`: the card's interior pass is not used there); its effects are the card's (fix 2).
- **What is left of the concourse's JS** is mostly the worlds' maps made ahead (`noise3`, `hash`, `sampleFace`, `plateTextureGen`: `world-prep.js`, 1.5 ms a frame, another round's)
  and the card's own calls. The crowd is a pure function of time (`crowd.js walkerAt`): no avoidance, nothing O(n^2).
- *(Round 2: done.)* **The people's sprites** are new objects every frame with the same picture; the card's atlas hashes each one's texels a frame (5,120 texels each). Small, not measured on its own.
- *(Round 2: shortened.)* **The concourse's arrival** has a long first frame (the layout, its textures and the first draws), in both ways: a hitch round's.
- **A city street on foot** is the flight renderer's (the surface agent's area), not the walk's.

# Round 2 (2026-12-31)

The round-1 leftovers above, in the coordinator's order. All numbers are again **SwiftShader on the shared 4-core container**: `js` (the callback less the card's waits) is the
number that carries over to a real card, and `cb` there goes *up* on the card's way because SwiftShader's "card" is the same processor. The owner's RTX run decides (commands below).

## What was done

| | where | what it was | what it is now |
|---|---|---|---|
| 1 | `src/walk/render.js fxPrims`, `src/walk/raster.js plotFx`, `src/walk/interior-gl.js` (`FX_VS`/`FX_FS`, `fxDraw`) | A fight with anything in the air (`this.fx`) kept the whole frame on the processor: `drawFx` plotted its tracers, blasts, grenades and muzzle flashes pixel by pixel into the raster against its depth, so `tri()` filled every triangle (28 to 39% of a fight's JS). | The flashes are a list of primitives (a pixel, or a disc with plotFx's three rings), the same loops as before: the processor plots them exactly as `drawFx` did (`plotFx`, checked against the old function, pixel for pixel), and with the walk's card work on they are recorded beside the triangles and drawn by the card's interior pass right after the triangles (before its occlusion and fog, as the processor's plots came before its passes): one instanced draw, tested against the interior's depth by GEQUAL at plotFx's 1e-4, writing neither depth nor 1/z, later over earlier. |
| 2 | `src/ui/infiltrate.js picture`, `src/ui/walk.js`, `render.js overRects` | The gun in your hand was drawn on the picture after the view, so the view could not end the picture itself (`cardEnd: false`) and the frame went the processor's way. | The gun is a hook of its own (`walk.hooks.picture`) drawn by the view (`m.over`): on the card's way its `fillStyle`/`fillRect` calls become pixel rectangles drawn by the interior pass over its end (after the tints, before the picture's effects, as before); anything it cannot tell exactly (a render scale that is not whole, a color with alpha, another call) and the frame goes the processor's way. Elsewhere the view draws it on the picture after the view, as the overlay did. With no HUD layer, the overlay draws it as before. |
| 3 | `render.js` `IC`, `vent` | The ductwork never recorded its triangles (`!vent`). | Recorded like any room's with the walk's card work on; nothing outside is drawn in a duct (`outside = false`), so it ends on the card alone (black behind it, as the processor's fillRect was). |
| 4 | `interior-gl.js` `TIE_BITS` | Faces in exactly one plane (a site's trim flush with its wall; two guards on one spot, their cards in one plane) tie: `tri()`'s doubles split them by rounding noise (it changes along the face), the card's single floats by one rounding step the other way, so a strip of the later face showed on the card (158 pixels of a fight's still in an emulation, 465 on SwiftShader). | The depth written with its lowest 7 mantissa bits dropped (2^-16 of 1/z): such faces tie exactly and the first drawn keeps the pixel, `tri()`'s rule. The game's smallest deliberate offset (4 mm: a door's lamp, a lid over its well) still tells out to 270 m. In the emulation the fight's 158 pixels became 1 and the concourse's 1 stayed 1. |
| 5 | `src/walk/textures.js personSprite`, `spriteKey` | A person drawn by the feeds' figure routine (passengers, prisoners, a place's people with a `look` and no body) was drawn, read back from its canvas and hashed by the atlas every frame, a new object each time. | Its drawing calls are written down by a stand-in canvas (`spriteKey`: the routine draws with `fillStyle`, `fillRect` and `globalAlpha` alone, through `rect`/`px`, and leaves `globalAlpha` at 1) and the texture kept by that key: the same object while the picture is the same, so the atlas knows it by its object and hashes nothing. A standing figure: 5 pictures in 600 frames. A walker's stride is a new picture nearly every frame (496 of 600) and is drawn as before, no key. (None of these are on the station's concourse: its people have bodies, `spriteOf`, cached already.) |
| 6 | `src/ui/pilot/onfoot.js concoursePrefetch`, `src/ui/walk.js buildPlace`, `render.js prewarmSteps`, `pilot.js` (one line in `hooks.tick`) | The step down the gangway built the concourse (its layout, world and view: 20 to 39 ms cold) in the frame you pressed E, and its first frame drew its rooms' plating and its people's figures for the first time. | Docked at a station, still aboard, the concourse is made ahead in the browser's idle moments (`requestIdleCallback`, a 1.5 s timeout for a busy machine; as many steps as each idle moment has room for): its layout, then its world and view (`buildPlace`, kept, not walked into), then each room's plating, floor and ceiling and each person's body and standing figure from all eight sides. The step then finds the place made. The live back walls are left to the frame (they follow the game's state). |

**Views with glass** (the bridge, the bay gallery, the promenade, the keel gallery, the moon pool): they do not fall back to the processor. Round 1's cover path already has the
card draw the interior (and the hull at the bridge) inside the flight's own frame and lay it over the view outside (`render-post.js gpuTail`, `o.cover.card`): every glass view
reported `card: true` with 0 readbacks in this round's run (`--scene shipwin,gallery,promenade,keel,moonpool`). The interior is always nearer than what is behind its glass,
so laying it on by its alpha is the depth composite. What JS is left there (the promenade 22 ms, the moon pool 33 ms on SwiftShader) is the flight frame's own world, not the walk's.

The processor path keeps what it drew: `?walkcard=0` / `--off` turns all of this off (the flashes and the ductwork back on the processor's raster, the sprite key and the
prefetch off), as do no card, the card's passes failing, SSAA and a processor canvas.

## Before and after

SwiftShader, `node tools/walk-perf.mjs --scene arrive,ship,duct,concourse,fight --seconds 6 --warm 10000`: round 1 (the tree this round started from, `8cda9c2a`, the same tool) against
this round, two runs each, JS ms a frame (`js`):

| scene | median | p90 | p99 | worst | JS frames over 16.7 ms |
|---|---|---|---|---|---|
| fight (the alarm up, guards shooting, shots in view) | 9.5 / 9.4 → **3.7 / 3.7** | 12.2 / 12.1 → 5.3 / 5.0 | 14.3 / 14.3 → 6.4 / 6.5 | 16.1 / 15.0 → 6.8 / 8.8 | 0 → 0 |
| duct (crawling the survey ship's longest run) | 8.8 / 8.7 → **3.1 / 3.9** | 11.4 / 10.5 → 4.0 / 5.4 | 13.4 / 11.6 → 4.6 / 7.0 | 14.1 / 12.5 → 5.9 / 7.9 | 0 → 0 |
| ship (a room with no glass) | 3.6 / 3.7 → 3.5 / 3.7 | 4.3 / 4.4 → 4.1 / 4.4 | 5.4 / 5.3 → 5.1 / 5.3 | 5.8 / 6.4 → 5.9 / 6.0 | 0 → 0 |
| concourse (steady) | 2.4 / 2.5 → 3.0 / 2.3 | 3.8 / 4.4 → 5.4 / 4.1 | 5.1 / 5.6 → 8.1 / 7.2 | 5.9 / 7.6 → 11.4 / 13.9 | 0 → 0 |

The concourse is unchanged by this round's code (its people have bodies; nothing of 1 to 5 runs there): two more alternating runs of it alone gave p99 26.8 / 15.7 (round 1) against 9.3 / 9.9 (this
round), the round-1 ones with its cold arrival's frames in the window. Against the old way of round 0 (`--off`, both rounds off, the same runs): fight 9.7 / 9.3 → 3.7, worst 72.0 / 48.6 → 6.8 / 8.8;
duct 9.7 / 8.0 → 3.1 / 3.9; ship 8.8 / 7.5 → 3.5 / 3.7; concourse 8.0 / 7.3 → 3.0 / 2.3.

**The concourse's arrival** (`arrive`: docked, aboard 8 s, then E; the first callback is the step itself, then the frames that follow; cb/js ms):

| | the step (goConcourse) | first frame after | second | JS p99 over the 6 s |
|---|---|---|---|---|
| round 1 | 31.6 / 19.5 | 41/26, 43/25 | 21/7 | 23.9 / 13.3 |
| round 2 | **12.6 / 12.4** | 34/21, 36/22 | 20/6, 23/6 | 7.4 / 12.4 |
| round 0 (`--off`) | 38.7 / 18.1 | 79/68, 45/39 | 19/14, 12/8 | 37.9 / 12.2 |

What is left of the step is the crew's placing and the place's switch; of the first frame, the live back walls' first drawing (the hall's is 1536 px wide), the walkers' stride
figures and the card's first draws of the new atlas slots.

**Readbacks: 0** in every place and every run. getError: none in the steady frame (the glass places' first second: 8 to 12, the passes' first draws, as in round 1).

## The picture

A/B stills from one pinned instant, the card's way against the processor's (`--shots dir --ab`), all effects on, 960 x 540 page pixels:

| place | pixels that differ (of 518,400) | most levels | note |
|---|---|---|---|
| ship, a room with no glass | 24 | 5 | |
| duct | 132 | 8 | |
| concourse | 444 | 24 | as round 1's (364 to 416): this round changes nothing there |
| fight, flashes in view | 7,321 to 7,365 | 55 | of the first, 5,227 bytes over 4 levels; the rest thin vertical strips where two faces lie in exactly one plane (the processor's own picture z-fights there, by rounding noise; the card keeps the first drawn) and their bloom. In the page, the card's interior pass against `replay()` of the same record: 458 pixels with the flashes, 465 without, all on those strips: the flashes themselves match exactly (an emulation: 6,033 flash pixels, none on one side only). `--noise`: 0. |

For the fight's stills the tool now holds the fight still (its step stopped, the hurt and blast screen flashes cleared), stands the guards apart down the room (closing on you
they end up in one spot, their two cards in one plane: the processor's choice between them is rounding noise, a striped face), settles the doors by them, and puts a fixed set of
flashes in front of the eye: tracers into the walls, blasts of each kind at several ages, muzzle flashes (`window.__fxShow`).

## The tool, round 2

Two scenes added: `duct` (aboard, crawling the longest duct run) and `arrive` (docked and aboard, never on the concourse yet in the page; the step down the gangway taken inside a
frame's callback once the frames are being measured: its first frames listed one by one, `--profile` over them). The fight's stills hold the scene still (above).

**For the coordinator, on the RTX 3060 Ti** (each well under 8 minutes):

```
node tools/walk-perf.mjs --realgpu --scene arrive,ship,duct,concourse,fight --json walk2-rtx.json            # this round's places, the card's way
node tools/walk-perf.mjs --realgpu --scene arrive,ship,duct,concourse,fight --off --json walk2-rtx-off.json  # the same, the old way (both rounds off)
node tools/walk-perf.mjs --realgpu --scene ship,duct,fight --shots walk2-rtx --ab                             # stills and the A/B diff on the card
node tools/walk-perf.mjs --realgpu --scene fight --shots walk2-rtx-noise --ab --noise                         # the fight's noise floor (should be 0)
node tools/walk-perf.mjs --realgpu --scene arrive,fight --profile                                            # where the time still goes
```

For round 1 against round 2 on the card: check out `8cda9c2a` and run the first command there too (the `arrive` and `duct` scenes are this round's tool: copy
`tools/walk-perf.mjs` over first).

## Not done, and why

- **Faces in exactly one plane** in a site's layout (trims flush with their walls): the processor's picture z-fights there itself; the layout could push them out by a few
  millimeters (a change to the processor's picture too: the owner's call, or the sites' agent's).
- **The arrival's first frame** still draws the live back walls for the first time (they follow the game's state: drawn ahead they would need the state the frame has) and the
  walkers' stride figures (`spriteOf`'s budget, 3 new a frame).
- **The back walls' redraw** (every 0.15 s, every visible room's on the same clock) is a periodic cost in the steady frame worth spreading over frames; not measured on its own.
- **The doors' nearness check** (`render.js animate`: every door against every person, every frame) showed at 3% of the concourse's arrival profile: a grid would make it cheap.
- **The glass places' remaining JS** is the flight frame's (the aerostats' and the ocean's worlds), not the walk's.
