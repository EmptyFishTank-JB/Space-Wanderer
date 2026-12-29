# Arrivals without a hitch

The loading screen (`src/ui/loading.js`, `src/render/warm-list.js`) took shader builds out of the first frames somewhere new. What was left on the owner's RTX 3060 Ti
(`node tools/first-use-probe.mjs --realgpu`) was a long first frame from data: uploads to the card and tables built on the processor, with no shader links and no build
waits (galaxy map 218 ms, a rocky world's descent 251 ms, a giant's air 160 ms, the station's first frames 10.9 ms median). The target is no frame over ~25 ms during
an arrival (16.7 ms ideally), no readbacks, and nothing visibly missing: what is still on its way is drawn with what is ready and streams in.

## Measuring: `tools/arrival-sequence.mjs`

The game from a cold start (the loading screen let finish), then arrivals made the game's own way, each twice (the second time: the same place again):

| arrival | how | frames measured |
|---|---|---|
| `map` | the galaxy map opened in flight (key 3), shut, opened again | `--seconds` from the key |
| `dock` | the ship 7 km off Sol's station, docking asked for (B): the docking computer brings it in | until docked |
| `drop` | gravitational cruise from 30,000 km over a mark on Mars, the throttle up: the game's own drop and glide | `--drop-seconds` (30) from the drop |
| `jump` | `pilot.continuum.go`: the tunnel, the destination staged in it, the switch, into a settled system 7 to 15 ly off (then back, then in again) | `--seconds` from the switch |
| `bench:<id>` | a benchmark scene as `first-use-probe.mjs` enters it (a teleport: no prefetch time) | the scene's warm-up and measure |

Each prints the worst frame, the 99th percentile, the median, the frames over 16.7 and 25 ms, readbacks, links, MB uploaded, the worst frame's uploads by site
(`tools/arrival-lib.mjs`: a chunk is counted as its own bytes, not its source array's), and with `--profile` the hot functions of the worst frame and of the first five frames
(the DevTools sampling profiler). `--draws` adds the worst frame's draws by site (calls and megapixels). `--root <checkout>` serves another tree (a worktree of main: the
before numbers). `--realgpu`: the machine's Chrome on its card.

```
node tools/arrival-sequence.mjs --realgpu --profile --json arrivals-after.json
git worktree add ../sw-main origin/main && node tools/arrival-sequence.mjs --realgpu --profile --root ../sw-main --json arrivals-before.json
```

On SwiftShader (this container) a first frame's time is mostly the software card's own first use of each pipeline (its shaders are compiled lazily at the first draw: the
worst frames make the same draws as the frames after them), which the RTX does not have; the processor's share and the bytes are what carry over.

## What was in those frames

- **The galaxy map:** each visible settled star's population came from `systemProfile`, a whole economy that reads every settled neighbor's worlds (`economyFor`):
  ~560 ms of the first frames on SwiftShader's processor. Then the field's cubes and the populations for the stars it chose, a few frames' worth.
- **The station's traffic:** the first Latchwing drawn found its drives' swing ranges (~0.4 s).
- **The station:** the first frame that drew LOD0 sent its 4096-square atlas and its mips (85 MB), its poly table (24 MB) and its vertex buffer (11 MB) at once, plus
  the bake of its 141,920 polygons (~230 ms); the hangar another 30 MB near the slot.
- **A world's descent and a giant's air:** on the processor, a giant's flow field (`giantflow.js makeField`, ~30 ms on first sight), the static triangles of the near
  ground (`gpu-ground.js staticTrisGen`, ~20 ms, made ahead in the game), the moons' look textures in a teleported scene (world-prep makes them ahead in the game). The
  rest of those first frames on SwiftShader is the software card.

## The upload queue: `src/render/gpu/upload-queue.js`

One queue a WebGL2 context (`queueOf(gl)`). A job is a region of a 2D or 3D texture or a run of a buffer's bytes; it is cut into chunks (whole rows; a 3D texture's
never span two layers) and sent `UPLOAD.budgetBytes` (6 MB) a frame across every pump of that frame, the most urgent first (lower `priority`, then first come), with a
ms limit beside it. At least one chunk goes each frame, so a job always moves, and only that first chunk may go over the budget. `uploadFrame()` (called once a frame
by `src/render/app.js`) starts a new budget. The owner makes the storage (`texStorage2D`, `bufferData` with a size) and draws from a resource only when
`ready(key)`; when a frame must draw it, `finish(key)` sends the rest now (never worse than before, and counted: `stats.finished`, `late`). Buffers go through
`COPY_WRITE_BUFFER` (no vertex array's state touched), textures are bound and unbound on the active unit, `UNPACK_ALIGNMENT` is 1 for a chunk and put back to 4.
It is a shared utility: any pass can hand it its uploads.

## The models (`gpu-models-draw.js`, `gpu-models.js`, `drumhd.js`)

- A new mesh's vertex buffer and poly table and the atlas's new textures go through the queue. A mesh's card copy is ready when its buffer, its table and the atlas
  textures its polygons read (found as `writeRecord` finds them) are all in; a mesh a frame draws that is not ready is finished then (`finishMesh`), so nothing is
  ever drawn from a half-sent resource. Another mesh's textures on their way neither hold it nor get sent with it.
- **Prefetch:** every station the pass is handed (a speck too, within `preloadStation`'s 600 km) goes to `prefetchStation`: once `preloadStation` has made its
  polygons, its LODs coarsest first and its hangar are baked a slice a frame (`store.meshJob`, `PREFETCH_MS` 1.5 ms) and queued at a low priority. An approach
  from 600 km has them on the card long before it needs them.
- **Stream in:** a station whose wanted LOD is not on the card yet is drawn with the finest coarser LOD that is (the coarsest if none is: 702 polygons and a 256
  atlas, sent at once), and the wanted one crossfades in over `STREAM_FADE_S` (0.5 s) with the models' screen-door dither once it has arrived, as a LOD switch does
  (`streamParts`). Seen close at once (a teleport, the dock flow's start), the frame sends LOD1 (about 4 MB) instead of LOD0 (120 MB).

## The galaxy map (`pilot/galaxy-map.js`, `space/atlas.js`)

- `systemPopulation(seed, id, space)`: the profile's own dice up to the population (its government, then how many), the same number as `systemProfile(...).population`
  for every star, without the economy, security or factions (both share `peopleOf`, so they cannot drift apart). The map's `popOf` uses it: ~7 times cheaper.
- `mapPrewarm()` (one call in `pilot.js step`): while the map is shut, its star field is brought to the view it opens on (round where you are; in a jump's tunnel round
  where you are going), the cubes `ms` a frame by the field's own budget, then the populations of the settled stars it chose, a slice a frame. Opened, the map finds
  them made, and its stars are there at full strength from the first frame.

## A giant's flow field (`giantflow.js`, `world-prep.js`)

`makeField` is a generator now (the same field, handed back every 24 rows of the painting): `giantField` runs it whole as before, `giantFieldJob` a slice at a time.
`prepTick` makes the field of a giant within `PREP.giantR` (100,000) radii, in practice every giant of the system, `PREP.giantMs` (1.5 ms) a frame, once its real map is in (never the coarse stand-in: the field
keeps the map it was made from), keyed as the renderer keys it. The first frame that draws the giant as a disc (`render.js flowFor`) finds it made.

## A ship's first sight (`ships/latchwing.js`)

The station's traffic: the first frame a Latchwing was drawn found its drives' swing ranges, ~0.4 s of segment-against-hull sweeps (`driveRange`), once a session. The four
ranges are kept with the ship (`DRIVE_STEPS`, in the sweep's own steps, built to the same bits); `tests/arrival-prefetch.test.mjs` finds them again from the geometry
and names the new numbers if the hull's data moves.

## Not done yet

- A ship type's hull (`ships/build.js hullFaces` and its kin) is still made on its first sight (~20 ms for a Latchwing); the traffic's types could be made ahead
  (`GpuModels.wantMesh`) as a system's stations are.

- The near ground's static triangles are made ahead already (`gpu-ground.js staticsAhead`); only a teleport (the benchmark's scenes) meets them unmade.
- The other passes' uploads (terrain tiles, the sea, the flora) are a megabyte or two a frame and were left as they are; they can adopt the queue as they are touched.
- The real card's numbers: the coordinator's `--realgpu` runs (above).
