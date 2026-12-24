# Everything on the graphics card: state and audit (2026-12-23)

## The rule and its check

In a flight frame with the one GPU frame on, nothing is read back (`readPixels`) and no processor-drawn picture is sent up (the raster, a layer of it, or a canvas of its size). Records
(points, instances, tables) do not count. `node tools/golden-run.mjs --renderer gpu` now checks this for every step (the step fails if any frame breaks it) and ends with one line:

```
CARD ONLY: PASS (5244 card frames, 0 with readPixels, 0 sending a processor picture)
```

(SwiftShader, on a machine at load 10 to 12, so the frame times of that run mean nothing. `mark` and `drive-out` fail their own checks here, the waypoint entry, as before this work; their
frames were still counted and were clean.) The golden run also raises the warm-up watchdog's limits now: on a busy machine SwiftShader left the sea on the processor, which is not the
game's fault. `stats.gpuFrame.sentPictures` names what went up.

## What fell back, and what was done

The golden run on the owner's RTX logged `readPixels:2` in descend, land, drive-out, drive-back and liftoff. The sync reasons (`stats.gpuFrame.syncs`, now in the golden run's `fallbacks`)
show a list of worlds drawn by the processor, each sync 2 `readPixels`:

| why the worlds went to the processor | fix |
|---|---|
| a list with specks and no disc was no run (`planRun` started only at a disc), and specks before the first disc were drawn by the processor | in the one GPU frame a run starts at a speck, and runs follow one another until the list ends |
| a star's speck ended a run | drawn by the card (white point, then its 7 px glow) |
| a run, giant, water world or model scene "not worth the trip" (`worthSending`, `MIN_GIANT_PX`, `MIN_PX`) | in the one GPU frame there is no trip: always sent |
| a giant's disc under 4096 px (Saturn or Neptune far off) | the same |

Also moved: **the sky** (`drawSky`: the air's gradient, nebulae, band, stars, halos, constellation lines, companion) is now `src/flight/gpu-sky.js`, a full-screen pass and one points draw.
It was the one processor picture uploaded every flight frame. The processor's `drawSky` costs 2.4 ms (space) to 5.9 ms (in air, moving view) in Node at 320x180; the card's is within 1
level on 100% of pixels (`node tools/gpu-sky-check.mjs [--realgpu] --shots docs/gpu-everything/sky`; pictures there, processor left, card right).

## Audit: what the processor still draws

Costs: "per frame" is what runs in the usual frame; times not marked were not measured here. The RTX numbers are from `docs/perf/cpu-hotspots/` (whole-frame processor time of the benchmark's
scenes, before this work).

| where | what the processor draws | when | cost | plan |
|---|---|---|---|---|
| flight | worlds the card refuses (`canDraw`: a seas world's disc that is neither the ocean pass's nor the ground's ball; detail too fine) | rare; not seen in the golden run | a readback and a `sphereFill` | widen the ocean pass (oceans' area: `gpu-ocean.js`) |
| flight | the sea, where `canDrawSea` says no or the warm-up skipped it | near water only | readback plus the `SeaPass` (tens of ms) | oceans' area |
| flight | the ground with a ring holding water (`canDrawGround`) | rare | readback plus the rings | terrain / oceans |
| flight | ships' shadows over processor sea; more than 6 casts without the card's effects | rare | readback | follows the sea |
| flight | creatures and specks with the leftovers off or in a processor giant air; a corona outside a run; night vision or a haze with no post passes; >12 streaks | fallbacks only | readback | none needed on a capable card |
| flight | herds the models pass did not take (`herdsCpu`), a lens-bent model, a shipyard cockpit when the pass is not sent | black hole, fallbacks | a layer upload | lens-bent models: draw them in the models pass and bend in the lens pass (one stage) |
| flight | detail scan (rocks, plants, herds records), ground ring records (`frameRecords`), models' instance records | every frame near ground | records, no picture; ground rings were 32% of a 30 ms city frame before the reuse of grid vertices | record reuse when the eye has not moved; not done |
| flight | ground cloud shade: the coarse field (`cloudShadeField`) where the full shadow volume is off | low settings only | a small upload a frame | cache by (cell of eye, time step); clouds' area |
| driving | the rear camera feed (`SpaceRenderer`, the processor, 80x45, up to 10 Hz), and a 2D `getImageData` of it for the cab's screen tiles | Beetle cockpit view, **with the real model's cab too**: the picture is read for the tiles | small picture; not measured | render the feed with the card into a second frame (`frame2`, as SSAA does) and sample that texture in the model's screen |
| helm and walking | the whole interior (`src/walk/render.js` on `raster.js`), people, fx, AO/fog, and the hull through the glass (`render/hull3d.js`), put over the card's flight canvas with `putImageData` + `drawImage`; the film look then uploads the whole canvas | every frame aboard | hangar 10.4 ms, drum 8.2 ms CPU on the RTX machine | the helm bridge below |
| stations, concourses, promenades | the same walk renderer | every frame | as above | the same |
| surface and voyage scenes behind glass (`drawSpaceScene`, `drawSurfaceScene`) | 2D canvas, when there is no live `outside` | some walk views | not measured | with the walk pass |
| speeder and races | the card's (stages 1 to 4), effects as records | | | |
| maps, menus, HUD, panels | 2D canvas UI layer (not the picture). The galaxy map is one card frame since 2026-12-24 (`docs/galaxy-map/gpu-stage3.md`: no readback, no processor picture, one `drawImage` into the layer); the system map, menus, HUD and panels are drawn on the layer | when open | | the rest on 2D for now (TODO, "Everything on the GPU") |

### The helm bridge (not done)

`TODO.md` asks for the helm bridge on the card to remove the last per-frame upload at the helm. It is not a small move: the bridge is `WalkView`'s software raster (textured polygons, people
sprites, live screen textures, crosshair picking from its depth), then `hull3d.js`'s own raster for the hull seen through the glass, composed by 2D canvas over the flight frame. Plan:

1. `Raster.poly` records triangles (screen x, y, 1/z, u/z, v/z, texture, shade) instead of filling them, picking tested per triangle at the center pixel only.
2. A card pass draws them inside the flight frame (where the cab art goes now, `cabOnCard`), textures uploaded when they change.
3. `hull3d.js` records the same way, drawn before the interior.
4. `post.js` AO and fog are passes that exist (`GpuPost.ao`, `haze`).

That covers the helm, walking, stations and concourses at once (TODO's stage 7), about two stages.
