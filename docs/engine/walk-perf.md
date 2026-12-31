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
node tools/walk-perf.mjs [--scene ship,shipwin,concourse,gallery,fight,promenade,keel,moonpool,hangar | all] [--realgpu] [--seconds 5] [--warm 12000] [--settle 2500]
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

- **A fight's raster** is still the processor's (`tri()` 28% of its JS): its shots and blasts (`drawFx`) are plotted pixel by pixel into the raster's color against its depth, and its
  gun is drawn on the picture after the view. The card's end takes its effects (fix 2). Moving the raster means a card pass for the shots, then the interior pass with the gun after it.
- **The ductwork** keeps the processor's raster (`vent`: the card's interior pass is not used there); its effects are the card's (fix 2).
- **What is left of the concourse's JS** is mostly the worlds' maps made ahead (`noise3`, `hash`, `sampleFace`, `plateTextureGen`: `world-prep.js`, 1.5 ms a frame, another round's)
  and the card's own calls. The crowd is a pure function of time (`crowd.js walkerAt`): no avoidance, nothing O(n^2).
- **The people's sprites** are new objects every frame with the same picture; the card's atlas hashes each one's texels a frame (5,120 texels each). Small, not measured on its own.
- **The concourse's arrival** has a long first frame (the layout, its textures and the first draws), in both ways: a hitch round's.
- **A city street on foot** is the flight renderer's (the surface agent's area), not the walk's.
