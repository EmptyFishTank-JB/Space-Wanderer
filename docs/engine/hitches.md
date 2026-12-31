# Single-frame hitches in normal play

The smoothness push (owner, 2026-12-30): the frames that stand out during ordinary play, not the averages. A single 100 ms frame matters more than 0.3 ms on the
median. The loading screen and the shader warm-up, a giant's air and the ground belong to other rounds. This round is about the hitches left in between: the first
sight of a ship, the maps opening, the sound coming on, saves, a station's approach and dock, and the jobs that make things ahead but take too much of one frame.

## Measuring: `tools/hitch-run.mjs`

A scripted session from a cold start in Sol (the loading screen allowed to finish). Every frame is timed, and each frame over 16.7 ms is given its cause. The events
run in order, each a labeled window of frames:

| event | what happens |
|---|---|
| `cruise` | 4 s of steady flight (the baseline) |
| `audio` | the first key press (the browser lets sound start), then a few of the game's sounds played for the first time |
| `cam` | the view switched (V) three times |
| `sysmap` | the system map opened (2), then shut |
| `map` | the galaxy map opened (3), shut, opened again |
| `save` | the game saved five times (the autosave's own call) |
| `combat` | two pirates behind, the guns firing, then each destroyed (the explosions' first use) |
| `dock` | 7 km off Sol's station, docking asked for (B): the docking computer brings it in |
| `onfoot` | docked: out onto the concourse, then back to the seat |
| `undock` | launch (Shift+L) off the pad and out |
| `dock2` | the same approach and dock again |
| `drop` | gravitational cruise toward Mars, the drop, 12 s of the glide |
| `jump` | a jump to a settled system 7 to 15 ly away, 5 s after the switch |

Each event prints the rAF callback's time (`cb`), the same less the waits on the card (`cpu`: drawImage of the card's canvas, getError, finish, client waits),
and the time from the previous frame (`gap`: the pacing the player sees). Each gets median, p90, p99, the worst frame, and the frames over 16.7 and 25 ms. On a
card with timer queries it also prints the card's own time per frame. The slow frames are listed with their causes:
- uploads by site (`tools/arrival-lib.mjs`'s probe);
- shader links;
- saves (localStorage writes and JSON.stringify inside the frame);
- waits on the card;
- named sections: the game's parts wrapped with `src/bench/section-timer.js` (`tools/drive-profile-parts.mjs`'s list, plus the pilot's tick and frame);
- the game functions the DevTools sampling profiler saw in that frame, and the game's own JavaScript apart from the native calls it made (`game JS`).

`--tree` adds the two worst frames' functions with their inclusive times. Long tasks the browser reports outside any frame (timers, input) are listed too.

```
node tools/hitch-run.mjs --realgpu --json hitch-after.json                       # the whole session (~4 min on the RTX)
node tools/hitch-run.mjs --realgpu --only map,dock,dock2 --tree                   # some events, with call trees
git worktree add ../sw-main origin/main
node tools/hitch-run.mjs --realgpu --root ../sw-main --json hitch-before.json     # the same on main: the before numbers
```

`--no-profile` turns the profiler off for cleaner times (it costs a little in every frame), `--skip` leaves events out, and `--top N` sets how many slow frames
are listed. On SwiftShader (this container) `cb` includes the software card's drawing, so `cpu` and `game JS` are the numbers that carry over to a real card. On
the RTX, judge by `cb` and `gap`. Docking does not finish on SwiftShader within its 60 s wait (the frames are too slow), so `onfoot` there finds the ship
undocked. It runs on the RTX, where the dock takes about 20 s.

## What was found, and what was done

Each fix keeps its result exactly (the same pixels, faces, lanes or bytes, checked against main) and takes its work out of a single frame.

- **The first Latchwing seen** (the station's traffic): its hull was built in the frame that first drew it (`ships/latchwing.js hullMesh`: the room cut-outs and
  the texture projection of 2,676 faces, 150 to 310 ms here and about 20 ms on the owner's machine). It is now a job (`hullMeshJob`: the same faces in the same
  order, the frame handed back after each part and every 64 faces). `ships/index.js hullsAhead` runs it from `world-prep.js prepTick`, 1 ms a frame
  (`PREP.shipMs`), until the traffic's default hull is made (about 65 frames). `gpu-models.js planScene` then hands that mesh to the card's prefetch
  (`wantMesh`) in a scene with a station, so its bake and upload come ahead too. First sight: 0.06 ms instead of the whole build. The other hulls (kestrel,
  courser, linnet) take under 2 ms.
- **A model's first shadow** (`flight/render.js castTris`, once a mesh): the corners of its caster triangles were found by a string made for every corner. A
  Latchwing's 4,736 triangles took ~23 ms the first frame one cast a shadow (on the station's floor). Maps of numbers (x, then y, then z) find the same corners in
  the same order, 1 to 2 ms.
- **The moons' look textures** (`celestial.js lookTextureGen`, made ahead by `prepTick`'s plain-world job): a slice was eight rows of the 384-wide map. With the
  cratered or noisier faces (the Moon's ~90 µs a texel here) that was up to 70 ms in one frame, and it turned up during cruise, camera switches and the maps.
  Slices are now by time (1 ms, the clock read every 16 texels; median slice 1.0 ms). All 38 looks' textures are the same bytes as main's.
- **The dashboard's target hologram** (`flight/holo.js holoRaster`): a hull or station drawn as a hologram on the processor, cached by the view's turn a few
  degrees at a time. On an approach (a moving ship, a spinning station) it is drawn again every few degrees: a station took ~6.5 to 10 ms a raster here. It made
  garbage at every sample: an array of four arrays a sample in the edge pass, an array a point. Now it uses flat scratch arrays and constant neighbor tables.
  Each triangle row is tested only within two samples of where its edges cross it (the exact per-sample test still decides; a triangle under four samples' area
  is tested whole). 200 rasters (real meshes and random slivers and specks) are byte-identical to main's, in half the time: a station at 60×36 went from 6.5 to
  2.7 ms, at 180×108 from 8.7 to 4.4 ms, a small hull at 180×108 from 7.5 to 2.2 ms.
- **The sound coming on** (`audio/synth.js`): the engine and the flight's sound each made the same three 4 s noises (192,000 samples each, Math.random), and
  each score made its own noise. A noise or a room is now made once a context and shared (nobody writes into one; at most 32 a context, the least recent let go:
  the engine's room follows the place's size, a new length each change). The noise uses the module's xorshift. Three noises: 91 ms cold, now 30 ms, and nothing
  after that. In a Chromium page the flight sound's attach went from 44 to 16 ms.
- **The galaxy map's first frame:**
  - the jump lanes (`space/route.js laneTree`, a search over the 400 nearest stars): each star's distance from here is worked out once for the sort, the positions
    are in flat arrays, and a pair farther apart than the hop is turned away on its squared length before Math.hypot is called. The same lanes, pair for pair,
    3x faster (584 to 195 ms over 40 random trials here);
  - `mapPrewarm` (`ui/pilot/galaxy-map.js`), which already made the star field and the populations while the map is shut, now goes on to the records of the stars
    the field chose (`mwRec`: reach, fuel, whether settled), a slice a frame, under the key the map keeps them by. It then makes the lanes in an idle callback.
    The map takes them if nothing they depend on has changed (system, ship, reach, filter, mode, route settings, fuel to the percent), else it makes its own as
    before.
- **Saves** (`persist/write-behind.js`): the autosave (every 5 s, and after purchases, kills, drinks) turned the career and the flight into JSON and wrote them
  inside the frame that asked (1.7 to 9 ms seen here). Now a save is written in an idle period with room for it (requestIdleCallback; within 1.5 s whatever
  happens). The key's newest save wins, its JSON taken as the state is when it is written. Nothing can be lost or written over the wrong game:
  - `loadProfile`, `loadFlight` and the export flush first;
  - `clearFlight`, a new career (`clearCareer`) and an import (`applyGameExport`) drop what is waiting;
  - on `pagehide` (and when the page is hidden) what is waiting is written at once, and the pilot's own pagehide save is then written at once too;
  - without idle callbacks (Node, the tests) a save is written at once, as before.

- **The step down the gangway onto a station's concourse** (2026-12-31, `docs/engine/walk-perf.md` round 2): the layout, world and view were built in the frame E was pressed
  (20 to 39 ms cold on SwiftShader) and the first frame drew the rooms' plating and the people's figures. Docked and aboard, the concourse is now made ahead in idle moments
  (`onfoot.js concoursePrefetch`, `requestIdleCallback` with a timeout): the step 12.5 ms, its first frame's JS 25 → 21 ms. `node tools/walk-perf.mjs --scene arrive` measures it.

## What is left

- **A score's first play** (`audio/*-score.js`): each composed score builds its reverb (a 3 to 11 s room) when the music director first wants it. That costs
  50 to 150 ms here, mostly the browser's own ConvolverNode setup (a 10 s room: 57 ms native, 28 ms for the impulse in JS). That native setup cannot be sliced.
  The way out is to build the scores ahead at a calm moment (the main menu, a dock), at the cost of holding every score's room (about 50 to 75 MB). That is the
  owner's call. The engine's own first build (the context, its graph, its room) happens in the key press that turns sound on, usually on the main menu.
- **The sea's spectra** (`flight/sea-fft.js foamBiasGen`, warmed by `prepTick` near a world with seas, e.g. at Sol's station over Earth): its last step sorts
  every foam sample at once, 25 ms here. That belongs to the sea's round.
- **The galaxy map's copy of its card canvas onto the UI layer** (`mapgeo-gl.js present`, a drawImage a frame): 300 to 500 ms a frame on SwiftShader, a card copy
  on the RTX. The coordinator's run will show what remains of the 106 ms first frame there.
- **The RTX numbers:** the coordinator's runs of the tool on main and on this branch (above) give the per-event before and after on the owner's card.

## Guards

- `tests/hitches.test.mjs`:
  - the audio buffers made once a context, and still noise;
  - the lanes against the old search, pair for pair;
  - the hull job against the whole build's golden hash, slice times, and the ahead driver making it ready;
  - the hologram's golden hashes and a bound on a station's raster time;
  - the shadow casters' corners against the old string keys;
  - the hitch tool's stats and cause naming.
- `tests/write-behind.test.mjs`: saves wait for idle time, the newest wins, reads flush, a cleared or replaced game is never written back over, and the page
  going writes at once.
