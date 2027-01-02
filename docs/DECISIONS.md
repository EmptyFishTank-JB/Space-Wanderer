# Decisions

A log of design and engineering decisions: what was decided, why, and what was rejected. This covers what the owner decided and
what Claude decided on review suggestions (the reviews in `claude_review/`, written to
[`claude_review/REVIEW_TEMPLATE.md`](../claude_review/REVIEW_TEMPLATE.md)). Its purpose is to stop the same question from being
argued again later. The newest entries are at the top. Each entry gives the date, the decision, the reason, and its source (the
owner, a review file, or Claude).

To overturn a decision, add a new entry that names the old one. Never edit an old entry.

Reviews are listed with each one's outcome: **accepted** (done, or planned with a TODO entry), **rejected** (with the reason) or
**deferred** (with what it waits on).

---

## 2027-01-02: the exposure strip's WebGL error 1282: every unit a program samples holds a texture of its type or nothing; the near ground retries (Claude)

- **Cause** (`docs/engine/gl-probe.md`): the effects' and overlays' programs declare the air's fog map (`uAirL`, `uAirT`, units 2 and 3). With no giant's air their drawers left those units
  holding the near ground's R8UI grains, and a float sampler on an integer texture fails every draw with INVALID_OPERATION, read or not. The ground and the frame's readback reported it
  because they asked next (gl-check asks a pass only at its first draws). It reproduces on SwiftShader (`tools/grade-shots.mjs --only strip`).
- **Rule:** a pass binds every sampler its programs declare, its own texture or `null`, and never relies on what the pass before left on a unit. `bindAir` does it for the air's units.
- **One fault fails one pass:** a check that finds an error drains the flags left with it (gl-check.js). **The near ground is not given up until a reload:** after three failures the card
  is tried again after 120 frames, the wait doubling each time up to 3600. The other passes keep their three strikes.
- **The GL probe** (`?glprobe=1`, `grade-shots --probe`): dev only, costs nothing when off; names the failing call, its sampler table, the bindings on each unit, feedback loops and
  type mismatches.

## 2027-01-02: the realistic lightning is the default; gravity drive's altitude rule kept (the owner)

- **Lightning:** the owner, on the two looks: "the lightning, whatever makes it more real". `BOLT.real` now defaults to true (kinks at every scale, smooth light
  along the channel, diffuse inside cloud with its glow brightest where the channel enters, the cooling afterglow). `?bolt=classic` keeps the earlier look for
  comparison. This overturns the classic default in the lightning entry of the same day. Its packing cost (0.1-0.3 ms a bolt on screen, 0.44 ms at the budget)
  is accepted for now; the RTX run decides whether `RIBBON`'s budget needs trimming.
- **Gravity drive altitude:** the owner keeps the climb rule as it is (`dropAltitude` in craft.js: a giant's floor is 0.06% of its radius, at least 60 km, plus
  15%; Mavis about 99 km, the ice giant 69 km). Rejected: the top of each world's atmosphere as the limit.

## 2027-01-02: water reflections at about a millisecond: a second view keeps its own caches, draws at half rate where nothing moves, and borrows what the main view has (Claude)

- **What:** `docs/engine/water-reflect-perf.md`. The reflected view's ground records are its own (`frameRecords` `view.rec`, its own table and texture) and leave the seabed out; over open sea it draws no ground; the view drawn on one frame stands for the next where the camera moved under 25 cm and no model moved by half a texel (`REUSE`), the camera's turn taken out in the resolve; no view with no water on the picture or nothing in it; the sky light's cube, the planetshine, the ring rocks' pool and the far trees' list are the main view's; the memory of each model's level of detail is each view's own (`env.lodTag`). The records' texture goes up only when they change (main view too).
- **Why:** a second view of the same renderer that shares per-ring and per-model caches undoes them every frame (another eye, another focal length): the main view paid for the reflection too. The view's pixels cost little on the card; its plan cost the time.
- **Why half rate and not a cheaper view:** the look must stay (ships, stations, shores in the water). Reuse is exact when still and reprojected for turns; capped at one frame, so a moving ship or a flying eye is drawn every frame.
- **Rejected:** lowering the view's size or the ground's rings (the look); reusing the main view's plan of this frame (the reflection is drawn before the main view plans, and its instances are eye-relative); a depth-only reflection of the ground (loses the shore's colors).
- **Left for the owner:** the RTX numbers (`node tools/water-reflect-shots.mjs --realgpu --times --parts`, `node tools/ocean-pack-shots.mjs rework --realgpu --reps 30`). *Source: Claude, the coordinator's task of 2027-01-02 from the owner's RTX run.*

## 2027-01-02: water reflections: a planar reflected view clipped under the water, a march for far water, one texture the water reads (Claude)

- The reflected view is the flight renderer itself (a subclass, as the aft camera), drawn from the mirrored eye into its own frame before the main view: every pass the ground and the models have is reused, the mirrored axes line the picture up with the main view, and no pass culls by winding. It draws the ground and the models only; the sky, its clouds and the star's glint stay the water's own terms (they know its roughness and Fresnel).
- What is under the water is clipped by one zero-default uniform in the ground's projection and the models' vertex shader (not a depth trick: the passes test against the frame's depth the other way round). The ground's clip follows the water's sphere.
- The water reads one premultiplied, mipmapped texture: the drawn waves move the lookup, the waves under a pixel pick the mip (a wind sea smears the mirror, a calm lake keeps it sharp). Its alpha is the sky's share, so a unit with nothing bound changes nothing.
- The sea shaders carry four lines of it (the D3D rounds own the rest); the sampler is unit 26, the sea's programs hold 15 samplers.
- WATER REFLECTIONS: OFF, LOW (a quarter size, no march), HIGH (half size, the march); presets LOW off, MEDIUM low, HIGH and ULTRA high; HIGH to start (the card leads).

## 2026-12-31: the rings' rocks are one field, drawn and solid; what is solid is versioned, the look is not (Claude)

- **What:** the rings round (`docs/ring-rocks/README.md`, owner 2026-12-31: "same treatment that planets got with flora"). A pool of 64 space-rock shapes in five kinds (potato, elongated, contact binary, shard, rubble pile), made in code on the cube-face lattice as the ground's rock pool is, four LODs with the dithered crossfade; five materials (water ice, dirty ice, silicate, carbonaceous, iron-nickel) mixed by each ring's temperature and tint; a field streamed round the eye in twelve octave shells (0.5 m to 2 km) by a broken power law; a generated ring's structure as a band and gap table in Sol's form (Saturn-like or Uranus-like); sparkle, the layer's haze and a near carpet on the card's sheet. Card only; the processor keeps its rocks and sheet.
- **Why one field for the picture and the touch (ring version 2):** what is drawn is what a hull knocks into and a laser mines. A field drawn over the old solid list would show house-sized rocks you fly through and leave solid ones the picture does not match.
- **Why versioned:** version 2 moves the solid rocks (their density follows the made structure; the layer is the ring's own thickness; the field's bodies 20 m and up are the solid set). A ring a craft is in when saved keeps its version until no craft of yours is in it (save pins, as the terrain's). The look is not versioned, as with the terrain's materials.
- **Why the small octaves are thinned:** the true numbers (q 2.2 to the pebbles) would be hundreds of thousands of rocks a frame. Each octave is held to about 170 rows a frame; the big bodies follow the true law. The sheet and its haze stand for the rest.
- **Why the pool is made in code, not Blender:** the card rebuilds every vertex from a radius table (no vertex buffers, no per-rock data), so a shape must be a radial function on the lattice. A Blender mesh would have to be resampled to it anyway. Blender is the preview (`tools/blender/ring_rocks/ring_rocks_preview.py`), as for the ground's pool.
- **Rejected:** the gameplay `rocksNear` list drawn with new shapes and nothing more (no pebbles, no mountains, no layer); GPU-side LOD selection (WebGL2 has no compute shaders or base instance: the plan is the processor's, 0.3 ms); a time-based fade for new columns (a paused clock never filled the field: frames instead); changing `packProfile` for generated rings (the processor's twin tests pin it: the card's own look is applied in `gpu-rings-draw.js cardPlan`).
- **Left for the owner:** the RTX run; the radar showing about four times as many rocks on version 2; ice in full sun bright enough to catch the bloom. *Source: Claude, the owner's request of 2026-12-31.*

## 2026-12-31: a job pool of module workers for the deterministic generation; the game's page cross-origin isolated; the catch-up beside the loading screen (Claude)

- **What:** the smoothness push's workers round (`docs/engine/workers.md`). `src/jobs/pool.js`: `hardwareConcurrency - 2` module workers (at most 8), jobs by kind
  (`src/jobs/kinds.js`) with priorities, an affinity key, cancelling, transfers. A generated world's plates and faces, then its drainage and base map, then its fine
  map, and the plain worlds' maps are made there (`world-prep.js`, `src/jobs/world-jobs.js`), every world in reach at once; a jump's destination's plates are
  sent for from its records before its scene is built (`continuum.js`, `prefetchPlates`). A returning player's catch-up runs on a worker in the same chunks
  (`catchUp`'s `runChunk`, `src/jobs/sim-jobs.js`) while the page mounts and its loading screen runs (`bootSimulation({ defer })`, the SHIP LIFE item). The game's
  page is served cross-origin isolated (COOP/COEP from `electron/main.js` and `sw.js`, CORP on its files), so the workers share their cancel flags.
- **Why:** the owner's 16 cores sat idle while the main thread stepped seconds of world building a few milliseconds a frame, and up to two minutes of ship life
  before anything showed. The same code on the same inputs gives the same bytes (every job is checked against the main thread's result, `tests/jobs.test.mjs`);
  the main thread's way stays as the fallback and for `?jobs=0`.
- **Rejected:** moving `systemScene` (a few milliseconds, its bodies carry closures) and the lanes (5 ms); the ground's rings and plant cells for now (their heights
  read the live body: next, from a scene snapshot, TODO); the developer pages isolated (they load other sites' files); OfflineAudioContext work in a worker (it
  does not exist there: a room's samples could be, the ConvolverNode's setup cannot). *Source: the owner (2026-12-30: "making the engine stronger and ultra
  efficient"); Claude for how.*

---
## 2026-12-31: the system map's selector is locked at the middle of every view; target ahead goes by the reticle, not the camera's middle (owner, Claude)

- **What:** the owner, playing with a controller: "lock the round morphing selector to the center of the screen like how it behaves on the galaxy map. Same thing for when in planet zoom view", and
  "the targeting doesn't follow the dot and is more towards the nose of the ship". Every system map view but a port's own (which has nothing to pick) now holds the selector at the middle; the sticks,
  `Shift` and the arrows and a drag move the view under it; it picks what comes under the middle (snapping from 10 px, `src/flight/mapsight.js`); a pick made by a step, a click or a bookmark is
  brought to the middle, and what the selector rests on glides under it. Target ahead picks round the reticle's line of sight from the camera as drawn (`src/flight/aimpick.js`): the nose's line when
  the reticle is on the picture, else the picture's middle; the nearer of things the dot is on. Write-up and shots: `docs/hud/map-select/`.
- **Why:** the chase camera looks 7.7 degrees under the survey ship's nose line (about 30 px under the reticle), so picking round the camera's middle picked round the ship's nose. The reticle
  itself stays on the boresight: it is where fixed guns converge.
- **Rejected:** moving the reticle to the picture's middle instead (it would no longer show where the nose and the guns point); a free cursor kept on the chart for the mouse (the mouse
  still picks under the pointer, and the view then recenters on what it picked). *Source: the owner (2026-12-31); Claude for how.*

---
## 2026-12-31: Direct3D 11 warm-up, round 3 (docs/engine/d3d-shaders.md "Round 3", Claude)
- **The kicked programs are the ones the passes use**: every program is built through `shader-build.js buildProgram`, which takes the warm-up's kicked program with the same sources from a pool instead of compiling and linking again. Rejected: relying on the browser's program cache for the second build (about 6 MB in Chrome, least recently used out first; a miss was a whole FXC build with the page waiting, a pass at a time).
- **A program the browser is still building is never deleted**: ANGLE waits for the link to finish before deleting (on the GPU thread). Given-up programs are kept until COMPLETION_STATUS_KHR, then deleted (`retireProgram`). This was the freeze at RETRY SKIPPED GPU on main, and the driver reset after it.
- **Every pass and loading-screen item kicked in the first frames** (40 ms and 20 ms a frame for the captures), not one a frame after the card's warm-up.
- **Direct3D 11's draw-time pixel shaders are left as they are** (ANGLE builds a pixel shader for a program's lowest output alone at link time, and another, synchronously, at the first draw with two enabled targets: 20 programs during the loading screen). The ways out (one output a pass, or color and depth in one target) change the frame: the owner's call (docs/TODO.md).
- **Under the mean sea the shade pass is a clear to 1**: its point was NaN there; identical pictures, about a quarter of an under-water frame on SwiftShader.
- **The clouds' noise table stays**: it cannot reproduce the old billows (the old lattice repeats every 2^32 cells; the 128-cell table matches it only on lattice points 0..127, correlation 0.01 elsewhere). `?wxhash=2` draws the old noise for the owner's comparison; making it the default costs round 2's build time: the owner's call.
- **The giant cloud map's `compose()` call fixed** (an argument short since the ripples work, on every backend), and every exported shader compiled by glslangValidator under both loop rules in the tests.

## 2026-12-31: Direct3D 11 warm-up, round 2 (docs/engine/d3d-shaders.md "Round 2", Claude)
- **FXC is measured here now**: ANGLE's own D3D11 backend and Microsoft's `d3dcompiler_47.dll` (both from Electron 33) under Wine (`tools/fxc-wine.mjs`): the same HLSL and compiler as Chrome on Windows; its times rank like the owner's (about 1.8 times his on this machine).
- **The clouds' value noise reads its lattice from a texture** (`wx-noise.js`: the same hash on 128 cells a side, repeating, R16F, one filtered fetch). Same noise, frequencies and octaves; the cells (Worley, cumulus) keep the exact hash, so the clouds stay where they were and their billows and patches are the new lattice's. The processor's rain twin reads the same lattice.
- **No loop more than two deep once calls are put in** in the near sea's fragment shaders (FXC builds nested loops many times slower): one cell's work is a loop-free step walked by one flat loop; every flattening keeps the same values in the same order (or a maximum over the same set), pixel-checked. Not in the hot path where it bought no build time (the wind's grids and the swell's trains: taken back, slower to draw).
- **Passes split where a program held independent heavy work**: the fogs (`SEA_FS_CLOUDF`, before the march) and the nodes' shade (the shade pass's node mode). Exact: the same function at the same point, kept in float targets.
- **The near sea's programs are kicked at the warm-up's first step, the biggest first.**
- **`noUnroll` by the backend**: Direct3D (or an unknown card) hides every counted loop; other backends only a fragment shader's up-counts, as on main (round 1's hidden vertex loops are the likeliest cause of its 0.5 to 0.8 ms a frame on OpenGL). `?looprule=d3d|gl|none` to compare.
- **Not taken**: the sea pixel's `nearClouds` from the shade pass too (a row at the waterline changed by up to 23 levels for 3 s of FXC).

## 2026-12-30: shaders built for Direct3D 11 too (docs/engine/d3d-shaders.md, Claude)
- **The cause of the 241 s warm-up on Direct3D 11** (Chrome's and Electron's default on Windows; 6 s on OpenGL) is FXC's inlining: it puts a copy of a function in at every call site and its work grows much faster than the result's size. Measured on the owner's card with `tools/shader-build-times.mjs` and `tools/shader-variants.mjs`: the cloud stack's density (`wxDens` and its noise) is 75 to 90% of every slow sea program's build.
- **One call site per heavy function** in every shader: calls of the same function at several places are folded into a loop with one call (the sea's vertex shader, the swell's trains, the shore search, the cloud taps, the giant's relief taps, the air's `sampleAt`, the models' air light), always with the same points and the same sums in the same order. `tests/d3d-shader-budget.test.mjs` holds each shader's size with its calls put in under a cap; a change that needs a bigger cap should fold its calls instead.
- **`noUnroll` covers vertex shaders and down-counts too**, and the interior's shaders.
- **Every pass's programs are kicked at the start of the warm-up**, a pass a step (`context.js prefetchStep`, `warm-list.js prefetchItem`), so the browser builds them side by side; each pass still waits for its own and keeps its own time budget from its turn.
- **The volume's shade on the water near the horizon is a pass of its own** (`SEA_FS_SHADEPX`, an R32F texture of the picture's size, only the band of pixels whose nodes miss the sea): the mesh and the far sea read it instead of holding the cloud stack. The far sea's pixels get the same value; the mesh's pixels in that band take it at the mean sea's point on their ray, a few meters from the wave's (under a shade 700 m wide at least: 0.24% of one test view's pixels moved by up to 4 levels, all in the horizon band).
- **The cloud layers' march looks the clouds up once a turn** (the sample, or one of its light taps), so the density is in that program once.
## 2026-12-31: the drives' trails are ribbons on the card: a hot glow when boosting, a lit smoke or contrail always (Claude, from the owner's report)

- **What:** the owner (2026-12-31, RTX, ULTRA, chase view behind the survey ship by the ice giant): "the boosting trail is choppy and not a full trail. The trail that is left behind when not boosting needs to be more like a smoke or chem trail before it fades away." On the card (`src/flight/engine-trail.js`, `gpu-fx-glsl.js RIBBON_*`, `gpu-fx-draw.js ribbons`, `render.js plumes`/`drawTrails`), each cluster of touching nozzles (the survey ship's two banks of twelve: two trails) leaves one ribbon: the plume's end sampled 20 times a game second into a fixed ring buffer (16 trails of 320 samples, typed arrays made once), the samples a slow frame skipped laid along the way it came, kept in the craft's frame; drawn as instanced spans of a Catmull-Rom spline through the samples, six pieces each, turned to face the eye, never narrower than 0.75 retro pixel (thinner: wider and fainter). Two kinds: the **glow** while boosting or in a Redline Burn (added: white near the nozzles, blue, red in a Redline Burn, over 0.9 s), and the **smoke** whenever the drive burns (laid over, lit by the star, the worlds' planetshine and the sky, never glowing). In a giant's air the trails are laid after the air pass, with a fog of their own from the air's.
- **Vacuum and air (realism):** in vacuum exhaust spreads at once and nothing condenses, so the smoke is faint (0.3 at full burn, a contrail 1.0) and gone in 1.8 s, spreading fast. A contrail forms where the exhaust's water freezes, in cold air (on Earth from about 8 km up, the Schmidt-Appleman criterion): everywhere in a giant's air, and on a solid world only high in its air (from 15% of its air's depth, full by 45%; `contrailK`), so a racer on the ground leaves only its short haze. A contrail shows a moment (0.15 s) behind the nozzles, lingers up to 14 s, widens as (0.5 r + 1.5 m) x age^0.65, softens (its billows fixed along the length it was laid), drifts slowly and takes a little of its sky's color.
- **Why ribbons, not more puffs:** puffs spaced by the frame break into beads whenever the ship moves farther than a puff's size in a frame (the old trail capped them at 10 a frame and 1,600 in all: at 460 m/s and a slow frame, gaps). A spline through time-sampled points is one piece at any speed and frame rate (`tests/engine-trail.test.mjs` checks 10 to 144 fps), and costs a few hundred instances, about 0.1 to 0.5 ms of processor time a frame in the worst case measured in Node, no readback, two draws.
- **Kept:** the processor path draws its old puffs exactly as before (new visual work is card-only); the nozzles' plume discs and the bloom are untouched (the thrusters' glow is another branch's work, claude/wip-lamp-occlusion). `SpaceRenderer.oldTrails` brings the old puffs back on the card for before and after pictures.
- **Rejected:** a smoke made of the race smoke's puffs (gaps at speed again, and its density pass's pixelated heat blur is wrong for a contrail); a contrail in vacuum (not physical); the glow always on (the owner asked for smoke when not boosting).

## 2026-12-31: the models stay on the card next to a black hole and when none is on the picture; the shipyard's preview stays a panel picture (Claude)

- **What:** the smoothness push's models round (`docs/engine/models-card.md`, `tools/models-card.mjs`). With the GPU renderer on, a black hole's lens bending one model no longer sends every station and model of the frame to the processor: only the bent ones are drawn there, before the lens, as ever; and a card plan with nothing on the picture (`planScene` null) draws only its leftovers (`env.left`, `leftOnly`) instead of every model and station through `model()` and `station()`.
- **Why:** these were the only places in ordinary play where the processor still rasterized the models with the card on (2,691 triangles a frame by the hole; 3 ms for the survey ship behind the eye in orbit). The reported "traffic on the processor" was the far ships' points of light, which are the card's already.
- **The old fallbacks are kept behind a switch** (`SpaceRenderer.oldFallbacks`, false in the game) so a before/after picture can be taken in one page with the clock pinned; nothing else reads it.
- **Rejected: `occluder` without arrays** (no faster in Node: V8 keeps them off the heap). **Deferred: the shipyard's and the system map's previews on the card** (`src/flight/preview.js`: a 96 x 54 picture inside a 2D panel; the card would need its own small target and a quad over the panel, not the models pass into the panel's canvas, which would be a copy back): a TODO. **Left: the bent models themselves** (the lens draws over what came before it; points of light in play).
- The pending branch's `docs/DECISIONS.md` and `docs/DONE.md` had a merge's conflict markers in them: resolved by keeping both sides. *Source: Claude, the smoothness push (owner, 2026-12-30).*

## 2026-12-30: the surface frame's processor cuts keep the picture; the far trees wait for 6.4 km; Blackwater's block is left to the sea's rework (Claude)

- **What:** the smoothness push's surface round (`docs/engine/surface-perf.md`, `tools/surface-perf.mjs`): the texture's key kept with the body record, the close detail's empty cells never keyed and its cells worked out ahead of a descent, the near plants' records pooled, the flora's and the city's instance attributes pointed per draw (not set up), `pow2` from a table, a ring's table in locals.
- **Why these:** they were in every surface view's profile; each makes the same bytes (checked: the same instance buffers, tables and items, and before/after pictures), so the card's look is untouched.
- **The one behavior change:** the far trees' list is gathered only from 6.4 km over the ground down (`gpu-flora.js FAR_GATHER_K`): its trees fade out past 3.2 km of the eye in the shader, so from higher none can show; a descent gathered it every frame of the way down (2.5 to 7.5 ms a frame).
- **Rejected:** a WebGL state cache over the context (about 100 redundant binds a frame of 1,500 to 4,000 calls: not worth a shared wrapper's risk); dropping the post passes' unbinds (a guard against feedback loops, in a shared file); moving the ground's grids to a worker (they read the world's live state: rivers fading, the flats; the earlier round's reasons stand).
- **Blackwater's towers draw the "blocky clouds" over Damian 1020's coast:** found and left in `gpu-sea-glsl.js` (the D3D rework's file) with what was ruled out.


## 2026-12-30: the giants' frame pacing: lightning grown off the main thread, its programs on the loading screen (Claude)

- **What:** a flash's breakdown model is grown whole in a worker (`src/flight/lightning-worker.js`) and replayed on its own schedule, so the same tree shows at the same moments (steps owed only in a flash's first two frames, before anything of it shows; a late worker caught up 20 steps a frame); `boltGrow` faster to the bit; the 3D lightning's and the wisps' programs built by the loading screen ('giant-lightning'). The tool: `tools/giant-perf.mjs --realgpu` (`docs/engine/giant-perf.md`).
- **Why:** the RTX showed every giant view under 6 ms but spikes when lightning grew (2 to 4 ms of processor a frame) and the first strike's program build (6.5 ms; 20 ms on SwiftShader). The old 3 ms card "post" and 2 to 3 ms processor "other" were the tool's reading (the wait for the card), not the game.
- **Not done:** the march (1.4 to 3.3 ms on the RTX), every cheaper form of which changes pixels; generic world and plume spikes (the processor agent's).
## 2026-12-30: the main thread's garbage, round 2: the galaxy map, the worlds' maps, the foam, `pl` (Claude)

- **What:** the galaxy map's and the worlds' maps' garbage cut at the sources an exact heap counter found (`docs/engine/cpu-frame2.md`): `Math.hypot` replaced by `hypot2`/`hypot3` (V8's own steps, the same doubles), the map's 12,000-star loops indexed, its drawn list kept, its emblems' list built without the throwaway arrays; `noise3`/`fbm3` with their hashes and octaves written out, `sampleFace` without its closures, `rockColor`/`landColor` worked in numbers; the foam's quantile picked by selection; `pl` copied onto a plain object so V8 keeps it fast. Every output the same: maps by md5, noise, hypot and foam to the bit, the emblems call for call. *Source: Claude, the smoothness push (owner, 2026-12-30).*
- **No `Math.hypot`, no `for...of` over thousands of elements, no closure made per call, on the main thread's hot paths**: V8's `Math.hypot` makes an array and a box a call; a `for...of` in a function V8 leaves in its baseline tier (a once-a-frame function often is) makes an iterator result per element; a closure is an allocation. Use `hypot2`/`hypot3` (`src/render/gfx.js`), indexed loops, and functions made once. *Source: Claude, measured in Node and in the page.*
- **No object literal with many getters of its own** (round 1's rule, now for `pl` too): any such literal from about a hundred getters is in dictionary mode; copying its descriptors onto a plain object (`Object.defineProperties({}, Object.getOwnPropertyDescriptors(lit))`) keeps the same object, fast. *Source: Claude, `%HasFastProperties`.*
- **Rejected: the shield hologram's dots as ImageData writes**: not the same pixels (13,412 of 16,384 differ against a source-over in JavaScript, 6,009 over opaque pixels), and an exact blend would need the layer's pixels read back. It waits for the card. *Source: Claude, measured in Chromium.*

## 2026-12-30: the main thread's JavaScript per frame in ordinary play (Claude)

- **Measured in the real game, scene by scene, with the GPU renderer on** (`tools/cpu-frame.mjs`, `docs/engine/cpu-frame.md`): the frames' JS-side time (the card's waits left out), the collector from a trace, and only afterwards the allocation sampler, never during the timing: the sampler itself made a 200 to 900 ms major collection in every scene. *Source: Claude, the smoothness push (owner, 2026-12-30).*
- **No object literal with a getter of its own where there are many of them, or where they are read in a hot loop**: V8 makes such objects with dictionary properties. The galaxy map's 12,000 star records (`MwRec`) and the settlements' flats (`Flat`) are classes now, their getters on the prototype. *Source: Claude, found by `%HasFastProperties` in the page (0 of 3,001 records fast).*
- **The card's canvas grows and is never set back**: the frame's present and the film look draw in its bottom-left corner and the callers take that corner (`src/render/gpu/device-canvas.js`), except where the film look is drawn scaled with smoothing (SMOOTH, some SHARP), where the canvas is sized exactly as before, because the browser's filter reads past a corner's edge. *Source: Claude; checked in Chromium (0 bytes differ one to one and unsmoothed, up to 8,814 smoothed).*
- **Rejected: the HUD's per-pixel fill styles cached by the alpha's 255 levels** (the fight's shield hologram, `css()` 27% of the fight's JS), and `globalAlpha` in their place: neither is the same picture (Chromium keeps the alpha as a float; 3 bytes in a million, 1 in 500,000 differ). The shield goes to the card in a later round. *Source: Claude.*
- **Deferred: the pilot's `pl` object as a class** (it is a literal with hundreds of getters, so dictionary-mode too): a change to `pilot.js` beyond a line or two, for the pilot's next split pass. *Source: Claude.*

---
## 2026-12-30: the oceans rework: the sea's look on the card, the storm's towers and rain, under the water (Claude)

- **The look is the card's alone, over the shared physical light** (`src/flight/sea-look.js`, `gpu-sea-glsl.js` LOOK): the processor's sea draws as it did (the card leads; new visual work is card-only). The parity tool's sea pictures now differ by design.
- **Codex's Fresnel curve, not Schlick's** (5% looking down to 67% at grazing by (1 - cos)^3): with Schlick's flat 2% to 60 degrees, the sea's slopes made no picture at the angles it is seen at. *Source: Codex's `proposals/damian-helm/coast.frag`.*
- **The slopes' gain is on the light only** (3.2, to about 7 times where a pixel spans two meters), with the body brighter on faces turned to the star and on crests: what a pixel can show of a real calm sea is a small part of its slope, and it does not read at 320 x 180. The mesh, the flight, floating and the HUD keep the real sea. **Rejected:** taller waves (the felt sea would leave the drawn one).
- **Glitter from facets**: cells about a pixel across, world-anchored at power-of-two sizes, each a normal draw from the slopes the pixel can't show; their mean is the rough lobe's (tested), so the column's spread stays the sea's. A moon (the brightest lit world not the sea's own: the Moon, Mavis 1102 over Damian) glitters by a night eye's log brightness, none by day. **Rejected:** planetshine's moon (its threshold drops the Moon, 2e-6 of the Sun).
- **Haze by the weather**: a clear day's 60 km over the sea, the processor's 20 km in overcast, rain or snow, 2.5 times that in Blackwater. *Defaults chosen by Claude from the shots, for the owner to judge.*
- **The storm's "light shaft" was sky between two towers** that were footprints stood straight up: their walls now move with height and their edges are soft. **The stair-stepped band over the horizon was the march's undersampling** of the rain curtains and the towers' base (steps of 7.5% of the distance): finer steps, the curtains' noise taken at its mean where a step spans its cells, a fixed jitter. Not the clouds' low-resolution pass (checked with it off).
- **The rain's "blobs" were snow** (the sea day's weather is snow 0.49): flakes are held to 1.3 pixels across, fainter when near, their dash to 5 pixels; the rain's streak keeps its sizing by distance and speed (`gpu-precip.js spriteOf`).
- **A floating ship's shadow over the card's sea is the card's out of a race too** (`render-post.js shadowsByFx`): it was the processor's, with a readback every frame.
- **Under the water**: what stands in it is lit by the light at its depth (red first, none past the black depth), up to two lamps of the frame (`o.underLamps`) light it and show as beams, particles on the world's own lattice; `underwaterView()` is the interface for the navigation and the HUD (`docs/oceans/rework/README.md`); the rain's "under" is by the waves. The underwater navigation itself is another agent's (`claude/wip-underwater-nav`).
- **Not done:** a suit stepping off a floating ship (left to the navigation work, which owns the craft's code), the race water's processor cost, Damian's blocky clouds (the clouds' passes; a TODO entry).

## 2026-12-29: big Blender exports come in as .glb, read by our own loader, drawn by the models pass (Claude)

- **What:** the engine side of `assets/stations/SPIRE_HANDOVER.md`, built before the export arrives (`docs/engine/glb-loader.md`): our own glTF 2.0 binary
  reader (`src/models/glb/`), parsing and baking in a worker, the result drawn as instances of the card's models pass with the same lighting as every ship,
  the exterior's three levels crossfaded by size, the interior's zones streamed (the zone you are in and its neighbors, doorways as portals clipped by their
  screen boxes, far zones dropped past a memory budget), walking on the zones' `col_*` floors. The spire is not switched to it: `AERO_KINDS[kind].glb` is
  the hook, null today.
- **One record a material, the normal in the vertex.** A `.glb` face is flat and untextured, so its vertices carry its normal (octahedral) and plane, and the
  models pass reads them under a new flag (`F_GLB`): 84 bytes a triangle on the card where the pass's record per polygon makes 260. **Why:** the handover's
  budgets (300,000 a zone, two or three zones, the near exterior) come to about a million and a half triangles resident; the shader and the lighting stay
  the pass's own (one line in it). **Rejected:** a separate program for `.glb` meshes (two copies of the lighting to keep equal); indexed geometry with a
  provoking-vertex layout (half the bytes again, not needed at these budgets).
- **meshopt, not Draco.** The runtime reads EXT_meshopt_compression and KHR_mesh_quantization (meshoptimizer's decoder, MIT, 29 KB, vendored) and refuses
  Draco with a message; `tools/glb-pack.mjs` packs a Blender export (Blender's exporter offers only Draco). **Why:** Draco's decoder is a few hundred KB and
  decodes far slower, for files about as small; a streamed zone needs the fast decode. **Rejected:** a Draco decoder in the game; leaving files uncompressed.
- **Static meshes merged into chunks of 16,384 triangles; shared meshes and `kit_*` drawn as instances; doors, lifts and hatches kept as parts on their
  hinges.** **Why:** a Blender export is an object per node; a draw and a record table per object would be thousands; merged chunks cull well and upload in
  one step within the frame's budget (4 MB: SwiftShader copies about 0.6 ms a MB, so a frame's uploads stay a few milliseconds). Sub-pixel chunks and kit pieces are not drawn (0.3 px).
- **The axes:** `game = (X, Z, Y)` from a +Y-up file (Blender's default), `(X, -Y, Z)` from a +Z-up one; which, by `manifest.json`'s `up`, else the scene's
  custom property `up`, else +Y (glTF's rule). Both are mirrors of Blender's frame, as `tools/blender/hdlib.py` already has it.
- **Zones are lit as a hangar** (an even light and a light from above, no star through the walls) until `light_*` markers light them.

---
## 2026-12-29: the galaxy map's bubble view is removed; the haze stays (owner)

- **What:** the BUBBLES territory view (the glass spheres with rims and walls: `src/render/bubbles3d.js`, `bubbletex.js`, `src/render/gpu/bubbles-gl.js`,
  `bubbles-glsl.js`, `bubbles-pack.js`, `bubbles-world.js`, panels.js `drawBubbles`) is gone, with the TERRITORY picker, the BUBBLE JOIN and BUBBLE SMOOTHING rows
  (they shaped only the glass), `?territory=bubbles` and `?bubblesmooth=`, the loading screen's `map-bubbles` step, the bubbles section of `dev/gpu-parity.html`,
  the bubbles' GPU probe page and the tools made for the glass. The haze is kept exactly as it was, with the filled pockets (`src/render/bubblefill.js`), the
  spheres' rule (`galview.js bubbleSpheres`), POCKET FILL and `?bubbleclose=`. The VIEW row that turns territory on and off is FACTION TERRITORY now (it was
  FACTION BUBBLES; the record's key `galBubbles` is kept, so saves keep the setting). A record kept with `galTerritory: 'bubbles'` draws the haze.
- **Why:** the owner's call ("remove the bubble view from the galaxy map, keep the haze"). The haze was already the default (2026-12-24); two territory
  looks, two tolerance rows and a dear card path were upkeep for a view the owner does not want.
- **Rejected:** keeping the glass behind a developer switch (it would rot untested); folding the on/off into the TERRITORY picker as HAZE / OFF (the check
  also turns the emblems off, and the row would be a one-choice picker plus OFF).

## 2026-12-29: your own system is picked on the galaxy map like any other (owner)

- **What:** "fix not being able to select the current system in the galaxy map". It was never among the map's stars (`galaxy-map.js galaxyData`
  skipped it, `galview.js exemptIds` leaves it out), so nothing could pick it: the sight on your stem said "No star there", a click on its dot or foot
  picked nothing, the keys stepped past it, a search left the side panel empty. Now it is among the stars (last, `isHere`), placed for the sight and the
  mouse but drawn only as yours (its stem, foot, cross and name, as before). Picked, the side panel shows its facts with "You are here"; 2 opens its
  system map; B bookmarks it; a second tap lets it go. A held A or Enter, or J, plots nothing ("You are here: no route to plot"), with no PLOTTING ring.
- **Why:** the owner expects to pick their own system like any other, to read its facts and open its map from there.

## 2026-12-29: the Redline Burn can be lit at will in a giant's air (owner)

- **What:** the Redline Burn lights anywhere in a gas giant's air (the same gate as the ship being in the giant's atmosphere,
  `craft.js airStep`: up to 400 km over the 1-bar level), not only in the danger zone. Out of a giant's air it is refused with one line
  ("No redline burn here: only inside a gas giant's air"). Overturns the 2026-12-22 spec's "only in real danger" (`docs/redline/README.md`).
- **Why:** the owner wanted it as a fast way to climb out of the clouds when they choose, not only when it's needed; the old rule
  ("No redline burn here: only in real danger") read as the game refusing a clear request.
- **The costs stay physical:** the fuel (8 to 15 times the main drive's draw), the heat (the ship's duration to the damage line), part damage past
  it, the cooldown, the hull's fatigue deep down. Lit in the danger zone it is the rescue it was (the margin, the autopilot cutting it once clear);
  lit higher up it burns until the pilot cuts it (or the heat, the fuel, or leaving the air does). The boost is held off while it burns (the drive is
  already past its limit), and in calm air the veer allows more off the vector before a tumble (rough air, a pulling thruster or guidance failed: as
  before).
- **The controls and the HUD (the owner's other two points):** the wheel cut both functions' labels to "REDLINE BURN" (one with an O that read as a 0);
  they are REDLINE BURN and REDLINE VENT now, the vent only while it burns or the drive is hot. The ids and the combos (B+Y, B+X; R, SHIFT+R) are kept, so
  saved custom bindings stay. The bare vertical meter is replaced by a labeled panel (HEAT, time to damage, CLIMB, the ESCAPE verdict in words, the burn
  or cooldown; OPTIONAL out of danger), and a one-time explainer is said the first time it's lit.
- **Rejected:** moving the vent to a combo farther from B+Y (it would break muscle memory and saved bindings for a confusion the labels caused); an
  ignition kick or a stronger at-will burn (the thrust is the rescue's, pinned by its margins; it already beats the boost at every sampled depth).

---
## 2026-12-28, Claude: what a world keeps is let go when its system is left; caches named by size; a lost page is loaded again

- **Leaving a system lets go of what was made for it** (one hook, `src/render/resource-life.js` `onSystemLeft`, called by `continuum.js` `commitArrival`
  for every jump, gravity cross and direct switch): the worlds' own caches on their bodies (rivers, craters, version 3 heights, dry regions, cells),
  the world preparation's unfinished jobs and the left system's fine maps, the animal models' unfinished jobs. Made again from the seed, the same, if
  the system is visited again; a return costs the work of making them, as a first visit does (spread over frames by the existing jobs).
- **Long-lived caches are kept by count with an LRU**, not for the session: the animal models (24 species), the generated plant pools (4 worlds, the
  Earth-like one always). The others were already bounded (the planet maps 160, the plates 24, the fine maps 4, the models' meshes 288).
- **Rejected:** releasing a world's caches when the camera leaves the world (within a system): moving between a system's worlds is common and the
  caches are capped by count, so the cost of making them again would show as stalls; and dropping the high-detail models (a fixed set of seven).
- **The desktop build loads the game again when its page's process dies** (`render-process-gone`: not a clean exit, not the hang rescue, not twice in
  two minutes) with `?pagecrash=`, and the game says so. In a browser nothing can be done from inside a dead page.
- **The tools wait on booleans**: a `waitForFunction` that returns the scene leaves Playwright a handle that keeps that scene alive for the page's life.
*Source: Claude, on the coordinator's crash report from the owner's RTX run. Details: `docs/crash-memory/README.md`.*


## 2026-12-28, owner: the Beetle's HUD is a flat display on the screen; the hologram is parked

- **The owner:** "can you task an agent to redesign the hud for the rover? The hud used is horribly in the way of the entire view. Just make it a display on screen in lieu of the hologram that we were going for. We'll work on it again later."
- **Decided:** the cab HUD's placement gets a third value, `screen`, and it is the default (`CAB_HUDS = ['screen', 'glass', 'hologram']`, `src/render/graphics.js`). In the Beetle's cockpit view it draws everything the hologram and the glass said flat on the UI layer, in the ship HUD's look, kept to the edges and corners: the waypoint top left, the compass tape top middle, the status and flags top right, the message panel bottom left, the instruments bottom right (`src/flight/roverhud.js`). The middle of the view holds only a small reticle and the small marks on the world itself (the waypoint's diamond, the ship, the target's brackets). **Why:** the owner's call; the hologram's twelve panels covered the middle of the view.
- **The aft camera stays in the cab as a small monitor at the right edge** (`SCREEN_TILES`, `src/vehicles/beetle-hud-layout.js`), not a picture on the UI layer. **Why:** the card draws the aft camera's picture into the tile's texture (zero readbacks); putting it on the 2D layer would need a readback every few frames or a new screen-space pass. *Rejected:* dropping the aft camera (it is information the old HUD gave).
- **The hologram is parked, not deleted:** all of its code is kept and `?cabhud=hologram` brings it back (TODO: "Rover hologram HUD: parked (owner 2026-12-28), revisit later"). The glass placement stays too.
- **The chase view is left as it was:** the rover never had the hologram there; it keeps the flat flight HUD it always had, and the ship's flight HUD is not touched. The processor's flat cab (the Beetle model off, or no card frame) is unchanged too.
*Source: the owner (2026-12-28); the layout and the aft monitor are Claude's. Details: `docs/rover-hud/README.md`.*
## 2026-12-28: the Milky Way's map is a barred spiral (map version 2), old careers keep theirs unless nothing they know changes, field stars fill the middle zooms (Claude, on the owner's "looks more like a shell")
- **The cause, from the baked map itself:** each of Reid et al.'s arms was drawn only over its listed stretch of azimuth, so every arm's outer half was cut off and all of them wound inward on one side of the core. Two of them bent into near circles past their kinks. From above it was a snail shell. The middle zooms were hollow too: real systems are drawn only within the camera set, and beyond it there was only the dim 195 ly-a-texel glow. Details: `docs/galmap-mw/README.md`.
- **A new map version, `milky-way-v2`, not an edit of v1:** four arms at one 11° pitch, each crossing Sol's azimuth where Reid puts it (the major pair 182° apart), a smaller bulge and a flat-ended bar. Within 8,000 ly of Sol its texels are v1's to the byte, so every star within ~7,400 ly is the same in both. *Rejected:* fixing v1 in place (old careers' far stars would move); a picture-only fix with the stars left on v1 (the drawn arms would disagree with the stars and the sky's band).
- **Which careers get it:** new careers. A career already under way moves to v2 only if every star its saves name is in the shared region (its stars then do not change), otherwise it stays on v1. The version is kept per career (`terrarium.mw1.galaxy`), carried by the export, and cleared by NEW CAREER.
- **Field stars, card only:** made on the card from the vertex number (no buffer, no uploads, no readbacks) and drawn as point sprites. Quads cost 50-85 ms on SwiftShader and point sprites are within the noise. They fade in past the camera set's reach, so no drawn system is doubled. The camera set itself is kept as it was decided (2026-12 galmap camera set). The processor's map path is unchanged.

## 2026-12-27, Claude: stage 3's rocks are a pool on the cube-face lattice, LODs switch under half a pixel, crater decals shade only

- **A rock is a pool shape on the cube-face lattice** (`rock-pool.js`): a radius for each vertex of `cubesphere.js`'s tangent-warped cube, sampled at 5, 3, 2 and 1 cells a face edge (300, 108, 48 and 12 triangles; the middle LOD 36%). The card works the vertices out from the same radii and sums, and the touch tests the finest LOD in the shape's frame, so what is felt is what is drawn. **Why:** one function gives every LOD and its error, and nothing is stored per rock. **Rejected:** per-rock meshes in a table (the old `rockOf` shape table: a row per rock, unique shapes), and Blender-made meshes loaded from files (the owner's "generated, not stored"; `tools/blender/rock_pool_preview.py` only shows them).
- **The LOD rule as a number:** a coarser LOD is drawn alone only under 0.35 px of its error against the finest, crossfaded by a 4 x 4 dither from 0.5 px, never past it. The pixel is the actual picture's, so the render scale counts. The same rule drives the racers' three levels on the card (`src/vehicles/lod-plan.js`). The racers' middle level (about 40%) is made by vertex clustering part by part. The processor keeps its two levels and its hysteresis.
- **Rock density is local, inside version 2 (unfrozen):** each cell's chance is raised 3.5 times and thinned by clusters, slope, height and version 4's biome, keeping about the world's mean. New layers: outcrops (felt, also drawn by the processor so its picture shows what you bump into) and pebbles (card only, not felt). Version 1 is unchanged.
- **Crater decals are color and normal only** (`crater-decals.js`, `?craterdecals=0`), from the world's version 3 crater list, faded by the air. No terrain version is needed.
*Source: Claude, on the owner's stage 3 and pinned LOD items. Details: `docs/terrain/rocks/README.md`.*

## 2026-12-27: the rain's look at 320 x 180, and the clouds' sea share behind terrain version 4 (Claude, on the owner's report from the RTX 3060 Ti)

- **A streak is never shorter than a few pixels, and its light is added, not laid over.** At 320 x 180 a drop a pixel or two long is a speck, and a dim streak laid over a bright sky with its whole share darkens it: that was the gray specks. A shorter streak is drawn 3.5 pixels long (6 for the far sheets) and fainter by the square root of the shortfall; the blend takes away only a third of the streak's share of what is behind. Edges are smooth across the line (its share of the pixel), not a one-pixel quad's stair. *Rejected:* dropping the far drops (the sheets would go) and a screen-space rain texture (not anchored to the world, no slant with the eye's motion).
- **How heavy the rain is shows in how many streaks, in proportion; each streak about as plain in a drizzle as in a downpour.** Each streak's strength now runs 0.75 to 1 with the rain (was 0.55 to 1, and a long streak was dimmed to a quarter), so the field's own rain at 0.75 reads as rain.
- **Flakes are soft round spots 1.8 cm across, one under a pixel as faint as its share of it.** A hard one-pixel square, split by the color fringes, was the snow's specks.
- **Drops on glass are drawn 3 to 8 pixels across, bigger than real drops.** At the seat's distance a real drop is under a pixel, and a lone bright pixel is noise that the color fringes (on by default) turn blue and yellow. The screen glass's lens maps a drop's pixel to the far side of its middle (the view turned over, four taps averaged) instead of one pixel up to 15 away. The Beetle's pane draws the drop's sky and ground halves and its rim from its own place in the drop (the models' pass cannot read the frame behind it).
- **The clouds' sea share goes behind terrain version 4, not fixed for all.** The weather's column read the map's sea mask (a 0 or 1 byte) as 0 or 1/255; read as the share, Earth's open sea gets humidity 0.66 instead of 0.36 on average, more nimbostratus and more rain (numbers in the README). That changes the clouds and the rain over every world with seas, and the wet ground under them (the ground's state is the column's history), so it is a change to existing worlds' ground: versions 1 to 3 keep the old arithmetic to the byte (a uniform branch after the sums, which left the compiled arithmetic of the old path alone where a multiply by 1 did not: 104 pixels off by 2 levels), version 4 (opt-in, the planet generator's) reads it right. The JS twin (`wx-here.js`) follows the same version.

## 2026-12-26: the float frame, phases 2 to 4 (light above white, glare, the eye)

- **The phases are the brief's, not TODO item 6's:** phase 2 is the light sources above white, phase 3 the glare made of that light, phase 4 tone mapping with an eased exposure. These match the float frame spec's phases 3 and 4 (tone curve v2, emissive calibration) plus its optional card-side auto exposure. Clustered lights, the CRT material, failing lights, shafts, the shadow atlas and the froxel volume (what TODO item 6 calls phases 2 and 4) are **not** built. *Source: Claude, from the brief.*
- **The glare is made only of light over white** (`src/render/hdr-look.js`, `post-gl.js glare*`): a picture with nothing over white has no glare, so day landscapes, the sea and orbit views are the same to the byte as phase 1 (shots). It sits beside phase 1's bloom (byte threshold, kept so pictures under white glow as they always did); it does not replace it. Copies at 80 x 45 (the game's 320 x 180 in blocks of four) down a four-level chain, read back at the middle of each 320 x 180 pixel, so it steps in the picture's own pixels and the palette and dither after the boundary quantize it like the rest. *Source: Claude.*
- **A one-pixel cross on bright points** (over 1.6 linear: beacons, a star's disc and far point), not on lit lamp strips. Rejected: a cross from all light over white (every hall strip grew a cross and the hall got busy). Rejected: the cross on the 80 x 45 copy (four-pixel-thick blurry arms). *Source: Claude, from shots.*
- **The glare is laid on in the boundary pass**, not a frame pass of its own (one full-frame pass fewer), added to the encoded values as phase 1's bloom is, never past white by itself. *Source: Claude.*
- **The eye: a dead band round the game's tuned look, partial adaptation past it.** Measured on the card (16 x 9 cells, lit samples only, middle-weighted log average) into a 1 x 1 texture that the boundary reads, so there is no readback. Exposure 1 while the lit log-average is 0.025 to 0.22 (day land 0.17, sea 0.13, the hall 0.14, Earth's day side 0.10); above it exposure goes down as (0.22 / L)^0.7, to 0.35 at least; below it up as (0.025 / L)^0.4, to 1.2 at most; drawn toward 1 where under 40% of the view is lit (space). Eases in log with 0.55 s toward darker and 2.2 s toward brighter, and snaps after a gap over 1 s. Rejected: full auto exposure (black space would have lifted every star; the tuned scenes would all have moved). The spec's "off unless a scene asks" was dropped for this narrower always-on version (the brief asks for adaptation from a dark cockpit to a bright view). *Source: Claude, numbers for the owner to judge.*
- **The glare is taken at the eye's exposure:** a view the eye has stopped down for glares less. *Source: Claude.*
- **No new GRAPHICS row** (its layout tests pin the rows): the glare follows BLOOM (OFF: none, so the LOW preset has none; LOW: two levels, no cross; HIGH: all) and the eye follows TONE MAPPING (FILMIC; OFF: a plain clamp, no eye). The presets are unchanged. `?gpueye=0` holds exposure at 1, `?hdrlook=1` gives phase 1's float frame. *Source: Claude.*
- **Light sources:** the star's face is 2x paint (its limb darkening keeps it a disc; the eye brings a giant's cells back), a star too far for a disc 4x, a station's own lit lamps 1.3x (1.6 veiled the hall again). Phase 1's glare 2, lamp 1.4, beacon 2.5 and screen 1 are unchanged. *Source: Claude, from shots, for the owner to judge.*
- **The fallback (RGBA8 frame) is untouched:** none of this runs there; every new factor is 1 on a byte frame. *Source: the brief.*

## 2026-12-26, Claude: the ball-to-ground handoff is a dithered crossfade over a band of heights

- **The handoff at min(300 km, 8% of the radius) crossfades from the ball to the near world between it and half its height**, by a screen-door dither (a 4 x 4 ordered threshold, the
  unified terrain's own), not an alpha blend. Each pixel is wholly the ball's or wholly the near world's; the ground's rings, every pass of the near sea, the clouds' sheet and volume, the storm and the
  lakes leave the same pixels to the ball (`src/flight/handoff-fade.js`). Card only, no readback, no new pass.
- *Why not alpha:* the near world is several passes drawn by depth over each other into one color and one depth target; blending each over the ball counts the ball twice where the sea goes over a
  blended ground, needs one depth a pixel, and on cards whose depth is packed into RGBA8 the blend mixes the depth's bytes. A dither has none of those problems and is the owner's rule for LODs
  ("dithered crossfade, no popping").
- **In the band the ball is drawn as it was above the handoff** (radius R), its depth on the lowest the ground goes, so no picture of the ball changes at the handoff itself.
- **A map world on terrain version 1 (Earth) draws its ball's coast where the game's sea is** (`wetAt`: the mask's nearest texel, half a texel east of where the ball's contour was), from orbit down,
  leaning a third of the way toward the texel boxes through the band (what fits the mesh's own rounded coast best; the full boxes fit it worse). A change to the card's picture only: `wetAt`, the ground and saves are untouched. *Rejected:* changing `wetAt` (that is the ground of existing worlds,
  which goes behind a version). The unified surface (`?terrain=unified`) keeps its own fade; `?handfade=0` gives the old switch. *Source: Claude.* Details: `docs/approach-snaps/README.md`.

## 2026-12-26, owner: the Beetle's air controls as Elite's SRV

- **With no wheel touching,** the left stick pitches the Beetle (forward and back, not inverted: back lifts the nose, as the ship's pitch) and rolls it (left and right), as in the owner's Elite binds (BuggyPitchAxis, BuggyRollAxisRaw). Keys: Up and Down pitch, the steering keys (A, D, Left, Right) roll. The touch aim pad's up and down pitch.
- **The triggers (the throttle and reverse) no longer pitch it in the air**, which they did before. The throttle is still set from them, for when the wheels come down.
- **The turn rate is 1.1 rad/s at most and the tilt 45 degrees, both eased** (`src/flight/craft.js airTurn`). Thrown further over than 45 degrees, it can be brought back but not tipped further. It does not level itself; coming down more than 22 degrees off level is still a hard landing.
- **Two new axes, Pitch and Roll (in the air),** on the Controls screen. They share the steering's stick, so setting one does not move the steering.
- **On the ground driving is unchanged.** *Source: the owner; easing, keys and the touch mapping by Claude.*

## 2026-12-26, owner: giant stars at their real size, a giant's arrival in your face, and the star's heat by its surface temperature

- **The owner's direction (2026-12-26):** "for truly large stars like Betelgeuse, it would be cool to arrive and you have this massive star
  in your face", "tune the arrival distance"; then "I think heat depend on star surface temps would be good" and "If Betelgeuse's planets
  are that far out, leave them be. I like the realism. The more the game mirrors the real thing, the better."
- *The catalog's giants have their published size:* Betelgeuse 764 R☉ at 3,600 K, Antares 680 R☉ at 3,660 K, Rigel 78.9 R☉ at 12,100 K,
  Deneb 203 R☉ at 8,525 K, Canopus 71, Aldebaran 45.1, Polaris 37.5, Arcturus 25.4, Capella 12, Pollux 9 (`star` in
  `src/space/milkyway.js` CATALOG_SRC, with the papers the numbers are from; the luminosity from the two by Stefan-Boltzmann). They were
  drawn from their class's ranges before (Betelgeuse a 0.39 R☉ red dwarf). `src/space/system.js realStar` keeps the generated worlds'
  draws, ids and kinds (a save finds them) and moves each out by the square root of the luminosity's change, so each keeps the light and
  the temperature it had: Betelgeuse's worlds are 220 to 3,600 AU out, and stay so (the owner). No rare kind (a variant) is rolled over a
  catalog giant. *Source: the owner; built by Claude.*
- *The star's heat goes by the light it sends (the rule):* the flux at distance d from a star of radius R and surface temperature T is
  σT⁴ (R/d)². It is told as the Sun-equivalent distance, (d/R)(5,772 K / T)², and the heat's curve is the game's old one in those radii
  (`src/flight/craft.js starHeatIn`, `sunRadii`): a star at the Sun's temperature heats exactly as before at every distance (net heating from
  1.95 radii in, 0.04 a second at the emergency drop); a cool red supergiant is 2.6 times gentler in radii and never heats a ship outside its
  push; a 12,100 K blue supergiant heats from 8.5 radii; a hot white dwarf, an O star or a Wolf-Rayet star from tens to hundreds of radii.
  Inside the Sun's push (1.15 Sun-equivalent radii, which only a star hotter than the Sun reaches) the heat grows on as the flux does, up to
  25 times. The fuel scoop follows the same light for a star hotter than the Sun (scooped from farther out, where it heats); a cooler star
  is scooped where it always was, by radius (`scoopDepth`): the scoop takes the corona, which every star has close in, so no star that
  could be scooped stops being so, and a red giant or a red dwarf is scooped with little or no heat. The emergency drop (1.3 radii) and the
  star's push (1.15 radii) stay by radius. A black hole sends no heat. *Source: the owner ("heat depend on star surface temps"); the
  scoop's split and the 25 times cap are Claude's.*
- *The arrival's distance (`src/flight/arrival.js`, ARRIVE):* a star up to two of the Sun's radii is arrived at six radii and 200,000 km
  out, to the kilometer, as before; a giant closer in radii the bigger it is (eased by log radius) down to 1.7 radii at Betelgeuse's size and
  past it, its disc 72 degrees across, the default lens's width, so Betelgeuse and Antares fill the view wall to wall; a giant's drop is
  never past half its innermost world's orbit. Over all of that, the heat's limit: never where flying straight at the star at the arrival's
  30% throttle would heat the ship within 15 seconds (`coolSeconds`, `heatSafeRadii`), and never inside 1.45 radii (outside the star, its push
  and its emergency drop). So the cool giants come in close (Betelgeuse 1.7 radii, Aldebaran 3.8, Arcturus 4.1), and hot stars are
  arrived at farther out than before, whatever their size: Rigel 8.6 radii (was 6.0), Spica 9.4, Regulus 41, an O star about 80, a
  Wolf-Rayet star hundreds; Sirius 7.1 (was 6.2). Before, those arrivals would have been inside the heat the new rule gives them. A ship
  saved closer to a star than 1.45 radii (only a save from before the giants had their size) is moved back out along the same line to the
  arrival's distance when the game loads (`src/flight/savegame.js clearOfStar`). *Source: the owner ("tune the arrival distance"); the
  numbers are Claude's.*
- *The card's giant face (card-only, `src/flight/giantstar.js`):* a cool giant gets a handful of huge convection cells with dark lanes,
  finer cells inside, one brighter side, a deep limb and a less washed-out orange middle (after VLTI and ALMA's images of Betelgeuse and
  Antares); a red supergiant its corona as a soft red envelope and a weaker glare when its disc is large. A star hotter than 7,000 K takes
  its colors on the card from its temperature (Deneb white, not the orange-tan a large disc showed), and very large discs lose the granule
  contour lines. The processor draws what it drew. The HUD's target panels keep what kind a star is whole ("RED SUPERGIANT", not "RED":
  `hud.js fitKind`, `kindLines`). *Source: Claude, under the owner's graphics-card-leads rule.*

## 2026-12-26: the gravity cross to a near neighbor (Claude, the owner's Continuum TODO item)

- **The owner's item (2026-12-21):** "the in-system drive can carry the ship across to a close enough neighbor, with the target system
  loading in as you near it. Choose the range limit so a trip stays under a few minutes." Built in `docs/continuum/gravity-cross.md`.
- *The range is 6 ly, the cap between the stars 5 ly a minute.* The gravity drive's own law (a quarter of the distance to the nearest
  surface) makes the climb out and the fall in take about 115 s for any distance, so the cap sets how the trip grows with the distance.
  6 ly reaches a neighbor from 97% of the galaxy's systems (Sol: Proxima, Alpha Centauri, Barnard's). 5 ly a minute is the slowest
  whole number that keeps the standard trip to 6 ly within three minutes (176 s). A start deep in a world's well adds up to half a
  minute.
- *The jump's decisions carried over:* the jump's turbulence (halved), no turn on arrival (the attitude carried through the switch), the
  stars stretching out at the departure and back in before the switch (the jump's stretch at 40%: no warp), arrival in gravitational
  cruise at 30%, no encounters (none while a cross is under way or at rest in deep space).
- *The state contract kept:* one live system until the switch, 60 AU from the star ahead (the destination prepared a slice a frame from
  half way, `continuum.js destinationJob`); an atomic switch (`planArrival`, `commitArrival`); a save mid-trip is the pre-cross state,
  so no save holds a ship between the stars. After the switch the live state is saved. A cross counts a visit, not a jump.
- *Deep space, kept simple and safe:* a cancel there coasts the ship to rest, and it stays (no encounters, no fuel burned). J goes on;
  targeting the system left goes back. A leg begun from rest never fails for fuel, so the ship can't be stranded. A destination that
  can't be prepared turns the drive back by itself.
- *Fuel:* twice gravitational cruise's burn, with a 1% reserve to set off: under 5% of a tank at full range.
  *Source: Claude, for the owner to judge on the card.*

## 2026-12-23, owner: the live jump buffets, keeps its attitude, and stretches the sky out and in

- **The owner's direction (2026-12-23):** "for the live system jumps, add some jitter and turbulence to the camera view. When the ship
  lands in the new system, let's have it land with the star where the actual position it would be with the jitter and turbulence. If the
  star ends up on the lower left by the end of the flight, that's where it should be on screen. The stars and planets that are in view when
  jumping should stretch passed the screen as the jump commences instead of fading out. Stars that appear when landing in the new system
  should also stretch into and snap into place as the ship lands in the new system. Additionally, the rotating of the camera/ship when
  landing should be removed. It takes from the immersiveness." Built in `docs/continuum/README.md` ("Turbulence, no turn, the stretch").
- *No turn on arrival:* the trip's near-end turn to a planned attitude is gone (`CONTINUUM.turnFrom` removed). The ship arrives in the
  attitude the trip leaves it in, the turbulence's drift included, carried through the switch unchanged in the galaxy's frame; the
  arrival place is still six radii and 200,000 km from the star on the side it came from. Overturns the 2026-12-23 Continuum build's
  "near the end the ship turns to the attitude it will arrive in". The ship arrives at 30% throttle (owner, 2026-12-24: "30%"; the follow-up's
  throttle 0 is overturned; `ARRIVE_THROTTLE` in continuum.js).
- *Turbulence moves the ship's attitude, not the picture:* smooth seeded noise (drift that settles, buffeting by the trip's speed, a small
  positional shake of the chase camera), deterministic from the jump's seed and frame-rate independent. The arrival's picture shake is
  dropped and its flash halved (0.35), so the snap shows.
- *The stretch, card-only:* the stars stretch out from the point ahead and stay as streaks through the trip, then shrink back and snap
  to their exact places as it ends; the live picture (worlds, star disc, nebulae) is smeared out past the frame over the departure. After
  the switch the new system's worlds fade in under the snapped stars: smearing them in too was tried and dropped (a star's corona six
  radii off washed the whole picture). The orbit lines are not drawn in the jump (they smeared into walls). The processor keeps its old
  tunnel. *Source: the owner; the numbers (`TURB`, `STRETCH`) Claude's, for the owner to judge.*

## 2026-12-23: Version 3's dry land lives in regions; snow follows a climate's snow line (Claude, terrain stage 3)

**Decided:** terrain version 3's deserts are a short list of regions a world (circle, kind, wind, sizes, seed), authored at their true places for Earth, Mars and Titan and picked by climate elsewhere, read by both twins. Sand flattens the ranges under it, so a generated world's regions are placed clear of ranges. Dune slip faces stand at 35.5 degrees, just over the Beetle's 34; talus at 33. Snow lies over a line set by latitude and the world's mean temperature, lower on pole-facing slopes; the map's own white under that line is drawn as bare ground. **Why:** the owner's real-to-true-places answer; a list is exact on both twins and cheap; stage 2's noisy 4.5 km line read as camouflage on the owner's card. **Rejected:** a per-pixel climate field on the card (two copies of the climate rules), and fading ranges inside any region a generated world happened to get (it removed kilometers of mountain). *Source: Claude, `docs/terrain/stage3/README.md`.*

## 2026-12-22, owner: film grain, color fringes and dark corners are separate settings

**Decided:** FILM LOOK is split into FILM GRAIN, COLOR FRINGES and DARK CORNERS, each off, subtle or strong at the old levels' strengths. A saved FILM LOOK sets all three to it; a new player gets all three subtle. The speeder turns up only the parts that are on; presets leave all three alone; the main menu keeps all three at least subtle, as before. *Source: the owner (the split), Claude (the menu kept as it was).*

## 2026-12-22: The Beetle's body rides its six wheels on springs (owner's request; Claude's numbers)

**Decided:** one plane fitted to the ground under all six tires within the suspension's travel (in place of the three-point ground normal and the rocks' eased tilt), the body a damped spring toward it (heave 1.4 Hz at 0.45 of critical, pitch 1.3 Hz at 0.5, roll 1.5 Hz at 0.5), its own acceleration leaning it, the cab camera riding along with a third of the quick motion taken out and the chase camera eased to the ground alone (`src/flight/beetle-ride.js`, `docs/vehicles/beetle/suspension/`). The steep-slope limit reads the fitted ground, not the body, so a squat or a dive never counts as slope. *Source: the owner (the ask), Claude (the numbers).*

## 2026-12-22: The terrain contract: one sampler, the cube-face lattice as terrain version 2, pins for worlds a craft stands on (Claude, on Grok Bot's spec)

**Decided (Claude, building `docs/TODO.md` item 7's first step on `claude_review/Space-Wanderer_Grok_Bot_Terrain_Contract_Spec_2026-12-21.md` and the answers to it):** `docs/terrain/contract.md` is the rule.
- **`relief()` is the reference**, reached through `terrain-sample.js`. The card's heights now include the settlements' flats, so its ground matches `relief()` there too.
- **Version 2** (only with `?terrain=unified` or `?terrainv=2`): rocks, stones and plants on the cube-face lattice, the 70/30 slope pose with a 35 degree cull, and a map world's coast on the card's bilinear contour (it was up to half a map texel off). The default path stays version 1.
- **The unified surface now draws rocks and plants** (both versions), through the card's existing rock and plant pass with no ring in it.
- **Pins** follow the owner's rule; only worlds on a version over 1 are written, so a version 1 save is unchanged.
- **Choices beyond the spec:** shapes are still `rockOf`'s facets, not the spec's polytopes (the pool is stage 3); the cell hash is murmur3's finisher, not `gfx.js hash` (whose neighboring draws are related), for the new lattice only; settlements' heights stay on version 1's coast so ports don't move; version 2 may still change until it is the default.
- **Left:** cube-face drainage and the base mask in `carve`, the shape pool, the generators, per-patch instance buffers.
*Source: Claude, `docs/terrain/contract.md`.*

## 2026-12-22: Felt rocks are measured from the rock's own ground, in the renderer's own frame (Claude, terrain contract fix 0)

**Decided (Claude, on Grok Bot's terrain contract spec 1.3 and the answers to it, item 0):** the touch of a rock (`boulderTop`, `rockTop`, the Beetle's `rockMeters`) takes its height from the same ground and the same frame the renderer draws the facets in.
- **The bug.** The facets are drawn as offsets from the ground at the rock's center (`relief(nn)`, an east/north/up frame there). The touch measured `rockHeight` as a height over the ground at the query point, with small-angle latitude/longitude offsets. On a slope the two differ by about slope times distance from the center (3 to 5 m at 6 m out on 20 to 35 degrees, a boulder's far side floating or sunk).
- **The fix.** One shared helper in `world3d.js` (`rockFrame`, `rockOffsetM`, `rockSurfaceKm`, with `rocks.js` `tangentFrame` and `rockFacetZ`): the felt top is `max(0, relief(center) + facetZ - relief(query))`, the offsets are where the line from the world's center through the query meets the rock's tangent plane. `render.js detail()` takes its east/north from the same `rockFrame`. Placement (cells, positions, sizes, shapes) is unchanged.
- **Pole-safe.** Where `axis x nn` degenerates (exactly at a pole) a fixed fallback axis (x, else y) stands in; the picture and the touch share it. A rock within a nanoradian of the pole may sit turned from its neighbors; both agree on it.
- **The card needs nothing else:** `gpu-ground.js packRock` packs the same `it.east/north/nn` and rel from the renderer's cache, and its shader lays the facets out as `rel + east x + north y + up z`.
- **Left:** the contract's exact-polytope pool (fixes 1 and following) is not this change; the older test `tests/rocks.test.mjs` is untouched (it passes), the sloped cases are in `tests/rock-slope.test.mjs`.
*Source: Claude, `docs/terrain/rock-slope-fix/README.md`.*

## 2026-12-21: Driving the Beetle toward 60 fps: the frame's processor work, measured and cut (Claude, on the owner's golden-run report)

**Decided (Claude, from the owner's golden run on the RTX 3060 Ti: drive-out 32.6 ms median, parked 22-25 ms, deploy 475 ms, first gravitational-cruise frame 309 ms):** profile the driving frame with the golden run itself (`tools/golden-run.mjs --step drive-out --profile f.cpuprofile`, ranked by `tools/profile-summary.mjs --frame-only --game`) and fix what the profile ranks, without changing a picture. The numbers, rankings and the list of what is left are in `docs/perf/rover-drive/README.md`. What was decided on the way:
- **The Beetle's moving parts are posed by the card** (`F_XF` in `gpu-models-glsl.js`): a polygon of a moving part carries its part's number, the rig's map of each part goes up as one row of a small table, and the vertex shader poses the corners. Before, a wheel's travel moving by a millimeter re-posed up to 26,600 polygons on the processor and baked and sent 10 MB of records and vertices that frame. `?btxf=0` gives the old way back (for comparing). *Rejected:* caching a baked block a station and travel (memory for little: a travel is rarely the same twice); quantizing the travel (a visible change for a part of the gain).
- **Far water's waves are worked out less often** (`gpu-sea-draw.js windDue`): the nearest sea vertex of the ground's rings sets it (`ground.js seaDistance`): within 1.5 km every frame as before, to 8 km one grid in four a frame (staggered), farther or none, not again after the first. The wind sea's FFT was a tenth of the frame at a landing site a few kilometers from a shore, for water under a pixel. The swell's trains, the foam's age and the clouds are the frame's own. *Rejected:* skipping the sea pass when no ring has water (the pass also draws the cloud volume, and the horizon's sliver).
- **The aft camera is drawn less often where it is slow** (`rover-feed.js`): every 0.1 s as before up to 6 ms of cost, then in proportion to 0.5 s at the slowest. It is a second world render by the processor into an 80 x 45 picture: the biggest single cost a frame it is drawn in. *Not done:* drawing it on the card (a second GPU frame), or dropping its detail and sea (a visible change to the tile).
- **The close detail's cells are kept** (`render.js detailWindow`): the rocks, stones, plants and herds found round the eye are listed once and walked from the list, the list gathered again when the eye has gone three cells. The same cells in the same order (tested).
- **The sky is worked out from the row's and column's dot products with the ray lengths kept, and copied where the view has not moved** (`render.js drawSky`); module-level `let`s in the pixel loop cost a third of its time and are in locals.
- **The Beetle is made ready ahead of its deploy** (`beetle-warm.js`, called from the step while the ship comes down and sits landed): its polygons, baked meshes and card copies, a millisecond or two a frame, as the very objects the deploy frame would have made.
- **The ground's frame records are left alone while the eye has moved under a quarter percent of a ring's nearest distance** (`gpu-ground.js frameRecords`): the grain is laid on the world, so only a triangle's tile step and facing could change, at a ring's edge, which the depth test hides. The finest rings are still made every frame.
- Smaller: the music's 8 s room is made with a quick generator (60 ms to 12 ms, at the first gravitational cruise); the shadow casts' corners are projected once each, not once a triangle; the aft picture is read once each time it is drawn, not each frame.
*Source: Claude, `docs/perf/rover-drive/README.md`.*

## 2026-12-21: Terrain materials are procedural nodes from Blender, converted to GLSL and baked on the card (stage 2)

**Decided (Claude, on the owner's "generated, not stored" direction):** the unified terrain's 13 materials (regolith, rock, basalt, crust, lava, grass, dry grass, soot, dirt, sand, mud, snow, ice) are built in Blender from procedural nodes only (`assets/materials/terrain-materials.blend`, rebuilt by `tools/blender/materials/build_materials.py`); `tools/blender/mat2glsl` turns each node tree into a GLSL function (`src/flight/gen/terrain-materials-glsl.js`, generated, with Blender's own noise, Voronoi and Wave ported hash for hash, so the values agree); TerraForge bakes them on the card into two 512 x 512 mipmapped texture arrays at the first terrain draw (a slice a frame, no readback) and `surface()` blends the top three a pixel by slope, altitude, latitude, the map's color and the world's palette, with height blending, biplanar mapping and anti-tiling, as the detail over the planet's own large-scale color. **Why:** no image is stored, a material is edited in Blender and the converter rerun, one regolith serves many worlds by tint, and the match is checkable (`tools/mat-check.mjs`: mean difference under 0.004 a channel against Blender's own bake). **Left as it was:** flag off is unchanged; collision still uses `relief()`. The two `terrain-descent-*` bench scenes now measure altitude over the ground (`agl`), as the dry one's spot is 1.9 km up and the old path ended inside a mountain. *Source: the owner, 2026-12-21.*

## 2026-12-21: One planet surface on the card, behind `?terrain=unified` (stage 1)

**Decided (Claude, on the owner's goal of a descent from orbit with no ball-to-mesh switch):** the ball and the near ground's rings become one cube-sphere quadtree of 33 x 33 patches drawn by the card with the tangent-warp cube mapping (no pole, area ratio 1.41), per-vertex geomorphing and skirts, heights made on the card once a patch by a GLSL port of `relief()`; stage 1 is visual only (collision, saves and landing keep `relief()`) and behind the flag; the old ball is dither-faded under it between 1600 and 400 km so the cloud sheet and limb stay until stage 2. **Why:** the card agrees with `relief()` to 0.6 m (`tools/terrain-gpu-check.mjs`) so the same terrain can later replace the JS mesh; the geomorph is by construction (CDLOD), not measured. **Rejected:** a normalized cube point (cells 5.2 times uneven near corners), heights from a face's u, v (stretch at seams), a CPU-built mesh for the unified surface (the rings' cost is what the hot-spot work removed). Details: `docs/terrain/unified/README.md`.

## 2026-12-21

- **The golden end-to-end run is built** (it follows the 2026-12-20 entry "A golden end-to-end run"; the Beetle is in, the survey module is not, so that step is a
  skipped slot). `node tools/golden-run.mjs --shots [--renderer gpu|software] [--step name]` plays supercruise to Earth, the drop and glide, a descent and landing, a module
  fitted and the Beetle deployed, a spot marked on the planet map and driven to, back and stowed (`B`), and a lift-off, through the real keys and controls; it asserts on game
  state and records each step's frame times and a screenshot. Report, how to run it and this machine's numbers: `docs/golden/`; fast checks: `tests/golden-steps.test.mjs`.
  It found a real bug, fixed: SHIFT+L did nothing on a slope unless the up thruster was held (`craft.js`, a second's grace after a launch; `tests/launch-slope.test.mjs`).
  *Source: Claude, on the owner's request.*
- **Engine: stay with the current one** (JavaScript, WebGL2, in Electron), not Unreal. A move would mean rewriting every system,
  and Unreal's binary assets can't be built, run or tested from here. The path forward is to finish the GPU paths, fix the processor
  hotspots, then move the heaviest systems to WebGPU in place if needed. Godot or Bevy would be the fallbacks to consider, only if the
  browser engine hits a hard wall. *Source: the owner, on Claude's advice.*
- **VR on hold, possibly dropped.** The owner may drop VR altogether. Nothing is designed around it any more: no stereo path, no
  two-view frame budget. The target is a flat desktop game on Steam at 60 fps on a desktop GPU, keeping the fixed 320 x 180 look
  (which VR would have had to give up), controller first. This supersedes the PC VR entry above for planning; the WebXR/OpenXR
  options in `docs/TODO.md` "Shipping on Steam" stay only as notes. *Source: the owner.*
- **VR target: PC VR streamed to the headset, not standalone Quest.** The game runs on the PC and streams to the headset (Air Link,
  Virtual Desktop, SteamVR), so budgets are desktop GPU budgets. Large textures (8192) and high polygon counts are acceptable where
  they earn their place; for VR the concern is frame time (two views at 72-90 Hz), not memory. This supersedes the earlier
  "WebXR/Quest 2 later" note and the "compress before Quest" worries. *Source: the owner.*

## 2026-12-20

- **Reviews: dated Markdown files, Claude implements.** Codex, Grok and Gemini read the code and write findings to
  `claude_review/` in the template's format. Only Claude edits code that affects the game, and Claude records the outcome of each
  suggestion here. *Source: the owner.*
- **A "golden" end-to-end run, after the rover is done.** A scripted test and frame-time check would cover: drop out of
  gravity drive, land, deploy the Trailglass Beetle with a module, mark a spot (waypoints), and return to the ship. It waits until
  the owner finishes the Beetle and its survey module. *Source: the owner, from a Gemini suggestion.*
- **Rejected from the same Gemini notes:**
  - "a fixed-camera / room-switching loop" (the game has free cameras: bridge, chase, free);
  - planets named Kelvaris and Nyxar (not in the game). *Corrected 2026-12-22:* these are the owner's own concept worlds, from fauna field guide sheets that weren't in the repo then. They are now in `assets/concepts/kelvaris/` (ice world) and `assets/concepts/nyxar/` (methane world), so Gemini wasn't guessing;
  - "isolate the render stages" (already done: one GPU frame, separate measured passes, a HUD layer, one palette/dither pass at a
    locked resolution).
  *Source: Claude.*
- **Model quality bar: the hover racers.** New models aim for an exterior of about 15,000–25,000 triangles up close and about
  3,000 at mid range, with full cockpits where a vehicle has one, moving parts with pivots, player paint and light slots, and
  textures. The retro look comes from rendering (320 x 180, palette, dither), never from simpler models. Models follow the
  concept art in `assets/concepts/`. *Source: the owner.*
- **No visible LOD popping.** Detail levels switch only when a model is small on screen, measured at the actual render scale and
  with hysteresis. A switch is a dithered crossfade, and texture detail fades out by mip, never at a hard distance. *Source: the
  owner.*
- **Drum hangar: all 8 faces are working docks.** No pads are permanently taken. Visiting ships come and go, and the player
  queues when no fitting pad is free. *Source: the owner.*
- **Drum station redesign (direction, not yet built):**
  - **Shape:** a cube whose axial length equals the face width, with the 4 axial edges chamfered into a regular octagon. The
    rim edges are then chamfered with a setback, into both faces, of half the edge's span.
  - **Pads:** wider, at a 3:4 width-to-length ratio, and clear of obstacles.
  - **Hangar bays:** the space between the inner and outer hulls holds hangar bays that pads lower ships into.
  *Source: the owner.*
- **The Trailglass Beetle is modeled in the owner's Blender session.** Claude wires it in when it is done and does not model it.
  *Source: the owner.*
- **Drum station redesign: built (drum2).** The owner approved the shape and said "build the drum. Add the lane lighting that the old
  drum has as well." What was built, with the numbers chosen:
  - **Shape:** a cube 1800 m on a side (the length grew from 1100 to 1800 to equal the width), the four long edges chamfered to a
    regular octagon (apothem 900, side 745.6), every rim edge chamfered back half a side, 372.8 m, into both faces (end plates of
    apothem 527.2). The slot moved out to x = +900, the tunnel stays 150 m. The collision volume is that convex solid (`hullDepth`).
    `STATION.R` is now the corners' radius, 974 m. What the other station types build round the drum moved back 350 m with its rear
    face, and the reach of four kinds grew by as much (`EXTRAS_DX`).
  - **Hangar: lengthened.** It keeps its apothem 330 but runs 1510 m (x from -760 to the tunnel's end at 750, was 880 m), because the
    pads at 3:4 and the gaps for gantries between them want the room, and the front 670 m stay clear for the way in. Still 5 pads a
    face (40): L at x = -620, M at -420 and -250, S at -90 and 60.
  - **Pads: 3:4, width grown, length kept:** L 170 x 127.5, M 80 x 60, S 40 x 30. A ship of up to 56 m across now fits an M pad (was 46).
    Nothing stands over a pad or in the column above it (a test reads the built hangar); gantry arches and ribs stand in the gaps.
  - **Bays:** each pad is a lift over a bay 36, 48 or 66 m deep (S, M, L; the platform travels 4 m less) between the hangar wall and the
    outer hull. Docking takes the ship down in 11 s (hatch 2.5 s, platform 6 s, hatch 2.5 s); launching plays it backward; the launch button
    again skips it; `profile.padLift = false` skips it always. Collisions are off while it runs. The board's ships lower and rise too.
    The rest of the 570 m ring (corridors, tanks, the utilities spine) is modeled in the Blender source for the cutaway and is not
    in the game's meshes (nothing in the game can see it).
  - **Lights:** everything the old drum lit is kept (slot lamps, tunnel run, 12 approach rings, beacons, pad lights, hangar wall rings),
    placed for the new geometry and drawn from the landmarks in code; new guidance lanes in the hangar (subtle, cyan, the run pattern)
    and the status post at each pad (free, assigned, taken, from the pad board); lanes for traffic as polylines (`drumLanes()`).
  - **Model:** hull 33.5k / 10.3k / 0.7k triangles, hangar 32k, bays 2.0k to 4.5k, baked with AO through the hd pipeline (which gained
    32-bit indices for a LOD of over 65,535 vertices). The card draws the hull by LOD at 90 px and 16 px (crossfaded) and the hangar only
    within 7 km and in front of the slot or inside; the processor draws the hand-coded chamfered cube.
  *Source: the owner, built by Claude.*
- **Drum hull detail pass (drum3).** The owner asked for "drum hull detail": the hull is brought to the racers' bar, the approved shape and every collision and
  gameplay number unchanged (a test and the drum2 tests hold them). Chosen, with the numbers:
  - **Geometry:** LOD 0 is 141.8k triangles (was 33.5k), within the "up to 120k to 150k" the brief set, from `tools/blender/drumhull.py`: plates with thickness and
    beveled edges in layers (large plate, a second layer, sub-panels, hatches, louvers, tanks, clamp sockets, vents, domes, floodlights), a heavy beveled girder on every edge of the
    chamfered cube (56 runs, in segments with flanges and conduits) with corner nodes and RCS blocks, the front plate's deep rim, eight heavy buttresses, panel rings, the slot's
    frame with pockets for the game's lamps, light housings and guidance bars, the back plate's reactor face with trusses, gantries, heat exchangers, an interface flange for the other
    station kinds (attach point `mounts`) and a service port (`ports`). The twelve "corner facets" of the brief are the corner nodes at the junctions (the solid has no facets there:
    it is 2 plates, 8 sides and 16 chamfers). The bed under a plate is only made where it can be seen (the seams and borders), which more than halved the area to texture.
  - **Texture:** the LOD 0 atlas is 4096 square (was 2048); the average texel is 1.7 m over every surface (2.0 m before the unseen bed was dropped), denser on plate tops. The finer grain
    comes from a **detail layer in the card's shader** (a half-texel and a quarter-texel grain, 0.85 m and 0.43 m, faded by the texel's size on the screen like the mips) rather than from more
    unique atlases: eight 4096 atlases would have been 1 GB. The models' atlas on the card is 8192 square (256 MB) for it. Baked: occlusion, edge wear on every bevel, grime,
    the name HALCYON and STN-07 stenciled large, plate numbers, chevrons. An invented name, no real brands.
  - **LODs:** 1 and 2 are the big forms of the same geometry (14.5k and 0.6k triangles) with their atlases **baked from LOD 0** (a ray down each texel, read at the matching mip,
    one shared palette). The fly-away measure (`docs/models/drum3/lod-flyaway.json`, `.svg`): the biggest step between two frames is **1.54 with the crossfade** (drum2: 10.8), 10.1 for a
    hard switch at the same sizes (12.9). The hangar's drop-out at 7 km was the biggest step left, and is gone: it is drawn to 16 km (the slot is 3 px there).
  - **Load:** `preloadStation()` fetches the models and makes every LOD's polygons, a task each, when the save starts at a station or a station is within 600 km of the eye, so the
    hand-coded drum is not seen swapped. The module is 35.6 MB (was 9.9): the cost of a 4096 atlas as palette indexes in base64.
  - **Pylons:** the pylon kind's tips stand 870 m past the front plate again (they had stopped at 170 m when everything moved back 350 m): `PYLON` in `stationtypes.js`, the reach 3.0 km.
  *Source: the owner's request, built by Claude.*

## 2026-12-20: the clouds, polished (genus shapes, the ground's shade, speed)
- **Own noise for the genera.** `wxN` is a hash on the lattice; the library's table noise (`c3n3`) stays for the old deck (`?cloudlayers=low` must stay exact) and the broad weather fields (so the places of the first gallery are the same places).
- **The ground's shade is the card's, and the sea's function.** One function `c3SunLitG` (seven columns along the sun's ray; thin ice at a quarter of its depth) serves the sea's nodes and a new small R8 texture the ground reads as `uCloud`; the processor's 48 x 27 field is kept only as the fallback (`?cloudshadow=0`, the old deck, the sheet). It is on where the card's effects are (`raceFx`), as the old field was: on a software card pictures need `?gpufx=1`.
- **Speed over the extra approaches.** Taps reuse the cover, LOW takes one tap and a smaller budget and 90 km, longer broad-field reuse. Not built: occupancy texture, quarter size, reprojection (jitter and ghosting on fast turns would show at 320 x 180). The targets are met at 50 and 10 km, missed by 5 to 10% (LOW) among clouds and on the ground. The target is a flat desktop game at 60 fps on a desktop GPU (the user dropped VR); the software card's numbers are relative only.
- **The cockpit's fog** is a veil pass after the models' pass (pixels within 8 m, toward the cloud behind, up to 60%), HUD untouched.
- **A nimbostratus's top is over the ground**, not the sea.
  *Source: the owner's request, built by Claude.*

## 2026-12-20: the GPU freeze on a real card (warm-up in steps, parallel builds, watchdogs)
- **The cause, as far as a machine with no card can say.** Every GPU feature of the week had only ever run on SwiftShader, where `softwareGpu` keeps most passes off; on a real card they all switch on together, and `gpuDecide` built every drawer's programs and tried each with a draw and a `readPixels` in one frame, on the main thread. Measured with `?gpureal=1` (SwiftShader treated as a real card): 76 programs, the page blocked 42 s in one task (the first frame's `gpuDecide`), 78 s of first-draw pipeline builds in all, 60 s of them in the sea family: eleven programs that each carry the same 80,000-character library with 22 to 26 loops (the 7 x 7 wave grid, the 120-step march, the cloud march of 150 steps with its taps). On Windows the same shape meets ANGLE's Direct3D 11 and FXC, which unrolls constant-count loops and the loops inside them; that cost cannot be measured here, which is why the fix does not depend on it and the DIAGNOSTICS file measures it on the player's machine.
- **Warm-up a step a frame.** `onWarm(fn, label)` warmers run one step a frame (a generator warmer gives the frame back at each `yield`); `gpuDecide` answers `preparing` (the processor draws) until the last is done. `gpuDecide(setting, search, staged)`: only the game (app.js) stages, and only on a card that is not a software one (or `?warm=staged`); a software card standing in, the dev pages, the parity tools and `?warm=sync` build it all at once as before, so none of them changed. The GPU guard now counts only frames drawn after the warm-up, since the freeze it guards against can be in it.
- **Parallel builds.** `src/render/gpu/shader-build.js`: kick every program of a pass (compile and link, no query), poll `COMPLETION_STATUS_KHR` a frame at a time, then ask for the results. Done for the sea family (the biggest); the other drawers' programs are small and still build in their own step. Not done: a generic pre-kick for all of them (it needs each drawer's sources listed; the cost showed no other step over 2.4 s on SwiftShader).
- **Loops the compiler cannot unroll.** `withZ` rewrites every fragment shader's counted `for (int i = a; i < N; i++)` to `i < (N) + uNoUnroll` (a uniform never set: 0). Exact in meaning; ANGLE/FXC cannot see the count, so it keeps the loops. Skipped: loops whose condition has `&&`, `||`, down-counts, vertex shaders. A test checks that no loop of any shader string has a `texture()` or a derivative in it (those must unroll). `?unroll=1` gives the sources as written. SwiftShader's build time did not change (its cost is code size, not unrolling): the benefit is expected on Windows and unconfirmed.
- **Atlas.** The models' 8192 x 8192 atlas (256 MB) is allocated in the warm-up, halved to the card's `MAX_TEXTURE_SIZE`, to 4096 on a machine the browser says has 2 GB or less, and again on `GL_OUT_OF_MEMORY`; at 4096 some of the built drum's hull textures do not fit and the drum draws plain.
- **Watchdogs.** The whole warm-up over 150 s, one step that blocked 45 s, or four frames in a row over 1.5 s on the GPU: back to SOFTWARE with a notice (reason `slow`, until a reload; nothing is saved, the guard in graphics.js already covers a start). A context lost three times in five minutes is `errors` until a reload; a restored one rebuilds through the same stepped warm-up. The Electron shell restarts a page that does not answer for 45 s on `?renderer=software` (once), names `use-angle=d3d11` on Windows (`SW_ANGLE` tries another), leaves the shader disk cache on, and logs GPU and page process deaths to `reports/gpu-events.log`.
- **Diagnostics.** Every compile, link and the wait for the result is timed per program (the game's context only, no prototype patch); `DEVELOPER, GPU DIAGNOSTICS` saves `space-wanderer-gpu-diagnostics-<date>-<time>.txt` (limits, extensions, ANGLE backend, programs, steps, events, then the JSON); the benchmark's report gets `env.gpuDiag`.
  *Source: the owner's bug report (froze on switching to GPU on a Windows PC), built by Claude.*


## 2026-12-21: the GPU warm-up degrades a pass at a time (the sea stuck at 10/15)
- **The report.** Switching RENDERER to GPU on the real Windows build stuck on `PREPARING THE GPU SHADERS` at 10/15, then the options said GPU (OFF) and the next start and the benchmark were on SOFTWARE. By registration order (the import order of `render-post.js`: compose, post, rings, worlds, hole, giant, air, last, models, ocean, **sea**, overlays, fx, ground, under) ten warmers had finished and the 11th (index 10) was the **sea**; the note shows `done` = 10 and the label of the one running. Its 11 programs (82,000 to 93,000 characters each) are kicked in parallel and polled a frame at a time, so no single step is long, but the polling lasts as long as the Direct3D compiler needs, and the 150 s warm-up limit then killed the whole GPU (`giveUp`: reason `slow`), after which the card was distrusted for the session and the storage guard made later starts SOFTWARE. Not measured on that card (no card here): the cause is the order, the budget logic and the program sizes; the diagnostics file will say what FXC spent.
- **Per pass, not all or nothing.** `onWarm(fn, label, { core, heavy, budgetMs, sources })`: the label is the pass's feature id and `gpuFeatureOn(label)` its gate (the `gpu*Wanted` functions and each drawer's accessor ask it). A pass is *left on the processor* when its generator warmer passes its own 60 s budget (the generator is closed, its `finally` deletes the kicked programs), when one step blocks 45 s, or when it throws; the warm-up goes on. The old per-drawer `catch` blocks now rethrow after cleaning up, so the context records the reason. Only the core frame (`compose`, `worlds`) giving out gives the GPU up, as before. The total 150 s now leaves the *heavy* passes still to come (sea, sea clouds, ground, models, under...) on the processor and still builds the light ones; if it runs out before the core frame is built the GPU is given up as before.
- **Kept, and how.** `src/render/gpu/skips.js`: `localStorage` `space-wanderer.gpuSkips`, per renderer string (the true one, not `?gpureal=1`'s) and per feature, valid for a hash of the pass's shaders (the sea's own sources), else the game's build (`precache-manifest.js` version, fetched once; else a hash of the warmer's code). Reasons: `slow`, `blocked`, `error` (kept), `budget` (not kept: the pass was never tried). The last eight cards only. Abandoned builds are **not** retried in the background: a retry costs what the first try did (the driver keeps only finished programs) and nothing here can say it would be cheaper this time, so the pass stays skipped until the shader build changes or DEVELOPER, **RETRY SKIPPED GPU PASSES** is used (`retrySkippedGpuPasses`: forgets every kept skip, re-runs only the skipped warmers, the processor drawing meanwhile; with no card or a warm-up in progress it only forgets the kept ones). `?gpuskips=off` keeps and reads nothing (test pages), `?gpuwarm=sea:budget=1,ground:throw,models:slow=60000` and `setWarmerForTest` make a warmer misbehave.
- **Last resorts unchanged.** `armGpuGuard` (counted in frames after the warm-up) and the four-slow-frames watchdog are not touched and a clean skip does not trip them (`tests/gpu-warm-skip.test.mjs`).
- **The player is told.** RENDERER note `GPU · SEA ON PROCESSOR (TOO SLOW TO PREPARE)` (`WOULD NOT BUILD HERE`, `NO TIME LEFT TO PREPARE`; grouped; a long list is a count), a one-time game notice, the diagnostics file's section PASSES LEFT ON THE PROCESSOR, and `env.gpuDiag.skipped` in the benchmark's report.
- **The sea's cost.** (1) `glsl-strip.js` (a function-dependency strip, not a GLSL parser: it relies on the library's plain style, no macros) cut the 11 fragment sources from 787,454 to 320,463 characters (`sky` 82,985 to 10,312, `top` 82,773 to 12,811, `storm` 88,541 to 10,825, `nodes` 82,355 to 47,014, `mesh` 92,172 to 70,012, `far` 93,045 to 70,768): done at the first build and cached (about 5 ms a program), after the depth snippet is put in and before the loops are made un-unrollable; the depth snippet is a block comment, so it must go in first. (2) Two passes, **sea** (mesh, far, nodes, sky, top: 211,000 characters) and **sea clouds** (the volume, the layers, upsample, veil: 67,000), each with its own time. (3) `cloud shadow` and `storm` (42,000 characters together) are built when first wanted, polled a frame at a time through `GpuSea.lazy`; until then the ground keeps the coarse cloud shade and the storm is not drawn; they are skipped and kept like any pass when slow. Left as they were: `mesh` and `far` are still the two heavy ones (70,000 characters each of live code); merging them or moving their shading into a shared texture pass is the next cut. The cloud volume's program (`cloud3d`) stays at boot only because `cloud3dSteps` gates on it, though the layers draw instead of it.
- **What SwiftShader says (not a Direct3D number).** Isolated link + first draw of the 11 programs: 77.8 s before, 56.7 s after (the boot groups: 75.2 s to 54.0 s; the lazy two, 2.7 s, are no longer in it); `mesh` 36.4 to 22.3 s, `far` 19.0 to 14.0 s, `nodes` 7.5 to 5.6 s. In the game's own warm-up the `sea` step stayed 18 to 21 s on this machine in three runs (before 21.2 s, after 18.2 s and 21.0 s): the warm draw of `far` and `nodes` is most of it and run-to-run noise is as large as the change. The windows build, where the cost is the compiler's translation of text, should gain more from the 59% fewer characters than SwiftShader's JIT of the live code does; the diagnostics will tell.
  *Source: the owner's bug report (stuck at 10/15, then GPU OFF and SOFTWARE), built by Claude.*


## 2026-12-24: the galaxy map is one card frame, and the map's card is on by default
- **The ask.** The owner asked for the galaxy map on the graphics card. Stage 3 (`docs/galaxy-map/gpu-stage3.md`) draws the whole map in one card frame: the backdrop, the galaxy's own picture (now a card pass, marched through the disk's thickness and dust), the regions, every label, emblem and name, the sight and the side panel, laid on the UI layer with one `drawImage`. Per frame: 0 readbacks (the bubbles' 1-pixel timing sync is gone from the frame; without a timer query their step follows the frames' pace), 0 processor pictures (was 1), 0 canvas copies (was 2), 0 2D drawing ops on the map (was 2,300 to 5,000).
- **On by default (`?mapgpu=0` turns it off).** The 2026-12-21 rule below waited for a real card to beat the processor's 12 to 13 ms. It is replaced by the owner's 2026-12-22 rule (the card leads) now that nothing of the map is left on the processor: the card path runs wherever the RENDERER row is on a real card; a software card keeps the processor's map (bubblePath), which is quicker there. The card's look is ahead of the processor's (stars at their exact places with auras, smooth lines, the volumetric galaxy), and the processor's is unchanged.
- **Not measured on the RTX yet** (SwiftShader only: the processor's share of the card path fell 2 to 8 times; the card's share rose there by the galaxy's march, about 110 to 140 ms on SwiftShader, of the order of a hundredth of a millisecond on the RTX by its size). The commands are in the document; if the RTX shows the map under 60 fps at 1X HIGH, the march's steps (`DISK_STEPS`) and the star budget are the knobs, not the processor.
  *Source: the owner's request (2026-12-24, "the galaxy map on the GPU"), built by Claude.*

## 2026-12-21: the galaxy map's slowness was the benchmark's, and the map's card stays opt-in
- **The report.** The benchmark's galaxy-map scene ran at 4 to 5 fps on the owner's Windows PC (processor path: RENDERER was on SOFTWARE after the failed GPU warm-up), 200 to 224 ms a frame, every other scene 21 to 60 fps.
- **The cause (profiled, `docs/galmap-perf/`).** About 71% of the frame was the scene's own `recOf`, which built every drawn star's record anew each frame and, for each settled star, ran a whole `systemProfile` (economy, neighbors, bodies) for its population. The game's map keeps its records (`pilot.js` `mwRec`, `popOf`); the scene did not, so it timed something the game never does. The map's real drawing was about 12 ms. Fixed in `src/bench/live.js` (records kept per star id: the focus is fixed in the scene). 178 ms to 23 ms a frame at the owner's settings (43 fps; the draw itself 12.9 ms), headless on this machine; the scene's number in the owner's report should come down by the same factor.
- **Exact extras.** The haze raster's per-texel `a` and root are made once for the picture; the fill cache makes the sphere set's keys once while the set stands. Neither changes a pixel (`tests/galmap-perf.test.mjs`).
- **The map's card path stays opt-in (`?mapgpu=1` / `setMapGpu`).** Measured on SwiftShader with `?gpureal=1`, MEDIUM, 1211 x 681: the map on the processor, 13 ms of draw, 25 ms frame (40 fps); the map's card stages (geometry stages 1 and 2, bubbles and haze), 40 ms of draw, 48 ms frame (21 fps). SwiftShader is the processor pretending to be a card, so that says only that the card path is not free to submit (a canvas copy per pass, the recording of each star) and it is not evidence about an RTX: with the processor path now at 12 to 13 ms, the card path has to beat that on a real card to be worth the default, and no real-card benchmark of it exists. Rule: switch it on by default only when a real card's benchmark (`?mapgpu=1`, `node tools/galmap-perf.mjs --renderer gpu --mapgpu`, or the in-game benchmark with that address) shows a lower frame time than the processor's. The owner can run the benchmark both ways and send the files.
- **Dropped: reusing the haze picture while the camera creeps** (a pixel-fraction threshold). The benchmark's turn moves the farther spheres 1 to 2 UI px a frame, so it never held; a still map reuses its picture exactly already.
  *Source: the owner's benchmark report (galaxy-map 4 to 5 fps), built by Claude.*

## 2026-12-21: the Trailglass Beetle as the rover (the user's Blender model, at its real size)
- **Real size, no scale.** `BEETLE_SCALE` is 1: the model is 8.31 x 4.05 x 3.62 m (wider than a lane, taller than a bus), as the handover says, and the user knows ("much larger, fine for now"). The craft's origin is where the tires meet the ground (`SPEC.rover.clear` 2 cm), the box 8.4 x 4.1 x 3.7 m, the eye the layout's (2.317, -0.472, 2.70), the chase camera 18.5 m back and 6.5 m up (2.2 lengths). The old hand-coded mesh stays as the processor's fallback and `?beetle=classic`, drawn at `CLASSIC_SCALE` 1.22 of its design (about as long); its own stance moved to `beetle-classic.js` so the new gameplay numbers (`beetle-suspension.js`: axles -3.33 / -1.417 / 2.509, half track 1.688, radius 0.72, travel 0.25 front and 0.36 behind up and 0.25 down, kneel 0.25, lock 26 degrees, steering wheel x3.4) could replace them without touching it. The existing tests for the old numbers (`beetle`, `city-scale`, `rockdrive`) got commented line edits.
- **The model goes through the card's polygon path, not a new one.** The models pass takes polygon records, so 802,000 triangles are out of the question as they stand: the importer drops the faces too small to be seen from the cab at the game's own resolution (3 cm2 outside, 1.5 cm2 in the cabin, 10 cm2 on the tires, found by measuring the face-area distribution: 59,000 and 40,000 faces are left) and keeps the exports' lod1 and lod2 whole. The user's geometry is not edited; the pruning is the game's, repeatable, and `--check` says when the module is stale. The alternative (a decimating tool that merges faces) was rejected as slower to build and likely to damage hand-made panel lines.
- **LOD and glass.** The level comes from the length in picture pixels (64 and 24 px thresholds), a dithered crossfade across a quarter-size band either way with hysteresis: no pops. The card's glass is opaque, so the model's alpha paints are a mesh of their own drawn at half a screen door (a cabin seen through the windows) and left out from the cab; the cabin mesh is drawn from inside or within 6 m. Sheets are drawn two-sided as `two + noCull` polygons.
- **Moving parts without a new shader path.** A rig (`rigOf`) gives each part away from rest an affine map; the card's existing dynamic stream draws the posed polygons while the static draw masks the group (24 groups: 2 doors, hatch, 2 steps, flaps, lid, board, steering wheel, six wheel stations). The wheels keep the shader's roll and steer (one flag added: a knuckle steers but does not roll). The posed polygons are kept while the rig's state does not move, and the draw layer keeps the card's copy (without it, a held door or a kneeling rover would bake 28,000 polygons every frame). Found on the way: a stale dynamic stream was drawn again after the last pose went away (a door would have stayed drawn open); fixed in `gpu-models-draw.js`.
- **Lamps by mask.** `TAG.btsw`: a lamp polygon carries the index of its switch and of a second one that makes it glow low (the tail lamps: the brakes full, the headlights half); the instance carries the mask in a spare float. No per-lamp group, so the 24 group limit holds. The layout's `lights` are used for the three ground lamps the game already knows (headlights, roof searchlights at night, reverse), not as the cabin's area lights (listed in the TODO).
- **Cockpit and readouts.** The cockpit view is the model's cab drawn by the card round the eye (the 2D cab is only the processor's). The six readout tiles are live textures (the racers' screens' mechanism) on quads where the layout's angles meet the bent windshield (a ray against its polygons, 4 mm in front of the glass). The model's readout picture is never drawn.
- **Walking in the cab.** A walkable floor is a 5 cm grid worked out of the cabin's own faces (any face between the knees and the head blocks its cells; a 13 cm body radius; reachable from the aisle), plus the two door step wells and the seats' aisle, which the grid's greebles had closed (checked against the model's plan view). The walker is the suit craft with `inRover` (x, y in the rover's frame) so the camera, the lamps, the HUD and the saves see an ordinary walker; the rover is held parked (the handbrake and no throttle) while you are about. Leaving the seat needs the rover stopped (under 0.4 m/s); the alternative (keeping you in its frame while it moves) was rejected: no handrails, no physics for a body in a moving cab.
- **The airlock** is a pure state machine (`roverlock.js`): kneel 1.3 s, pump 3.4 s (red lamps), door 1.7 s, steps 1.2 s; the other way steps, door, fill 3.0 s (green), rise. One door at a time; an open door left behind shuts when you are 12 m away or off the ground. Outside, `E` at an open door steps in; the suit rules are unchanged outside (it is the existing on-foot suit, with its air). The old LEAVE button (Back, Escape) is the seat now when parked; stowing at the ship is still `B`.
- **Not built:** the passenger module (its own 14 MB export; the old pod, pallet and lab stand on the new flatbed, a fifth bigger), lit cabin walls, the roof kits' real antenna and lamp, the module port's leaves.
  *Source: the owner's request, built by Claude.*


## 2026-12-21: OpenGL is ANGLE's default backend in the Windows desktop build, with a recorded fallback
- **The evidence (the owner's RTX 3060 Ti, Electron 33 / Chrome 130).** On ANGLE's default D3D11 the switch to GPU stalled at the warm-up (the window stopped responding for 33 s, then past 45 s, the restart on software, the page crashed, then `GPU process gone: crashed (exit 2)`): Windows' FXC compiler choking on the huge shaders. With `SW_ANGLE=gl` (ANGLE on OpenGL 4.5, the NVIDIA driver's GLSL compiler) the warm-up took 20.7 s with nothing skipped (sea 11 s), every scene ran on the card, `MAX_TEXTURE_SIZE` 32768.
- **Decision.** `use-angle=gl` is the Windows default. The switch has to be set before `app.ready`, so the choice is a small file read synchronously: `<user data>/gpu-backend.json`. The logic is a pure module (`electron/backend.js`) so it is tested without Windows; `main.js` only does the IO, the Electron events and the relaunch.
- **The chain is gl, d3d11, software, per machine.** A failure is a GPU process crash in the first 90 s, a context the page cannot make (`webglcontextcreationerror`, no WebGL2, told over the preload IPC), or the 45 s hang rescue. One failure a run (a crash and the page's report of it are one event); the next start uses the next backend; a startup crash relaunches the app once. Alternatives not taken: probing every backend at the first start (each probe is a possible freeze of up to 45 s), and keeping d3d11 as the default with gl as the fix (the owner's log shows d3d11 is the broken one on the card we have evidence for).
- **Vendors.** AMD and Intel drivers' OpenGL can be worse than D3D11 on Windows, and we have no evidence either way. OpenGL is kept for NVIDIA; on another card the first run is a trial (vendor from `app.getGPUInfo('basic')` after ready): a failure, a warm-up over 60 s or a skipped pass moves the chain to d3d11 and remembers it; a good run proves OpenGL for that card. The measured rule is a guess to be corrected by the first AMD or Intel report.
- **Control.** `SW_SOFTWARE_GL`, `SW_ANGLE`, `--angle=<name>`, then the player's pick (DEVELOPER, GRAPHICS BACKEND: a press cycles AUTO, OPENGL, D3D11, D3D11ON12, VULKAN, SOFTWARE; applied on the next start). A pick that fails twice is ignored, so a bad pick is not a crash loop. Overrides never move the chain. Linux and macOS are unchanged.
- **Not verified.** Nothing here ran on Windows: the logic is unit-tested, the Electron wiring is syntax-checked, packaged on Linux and checked by reading. The Steam overlay's hook with OpenGL is untested (TODO).
  *Source: the owner's `gpu-events.log` and GPU diagnostics, built by Claude.*


## 2026-12-21: the processor side of the descent, the city and the handoff: the ball to the card, and everything else built ahead
- **The report.** On the owner's RTX 3060 Ti (ANGLE on OpenGL, MEDIUM, render scale 1) the card was idle and the processor took 143 ms (cloud-descent), 50 ms (city-night) and spiked to 623 ms (handoff-300km).
- **The cause (profiled, `docs/perf/cpu-hotspots/`).** About 75% of the descent and a quarter of the city was `sphereFill` of the ground's own world's ball: `canDraw` leaves worlds with seas to the processor (water, cloud sheet, haze per pixel), and the ground's world
  has seas, so the ball under the mesh was worked out per pixel by the processor every frame, hidden by the mesh nearly everywhere. Not the weather field, the cloud shade or `rawRelief` in hot loops, which the first guesses were: they were 1 to 3%.
- **The ball is the card's ocean pass's** (`canDrawOcean`: a meshed ball where the frame is the one GPU frame and the eye is over a kilometer from it, the detail check dropped: the pass keeps four octaves and the finer ones are under the mesh). Pictures at three
  altitudes of the descent, the same frozen camera, are the same (`docs/perf/cpu-hotspots/shots`). Rejected: skipping the ball's pixels where the mesh covers (needs the mesh's coverage per pixel, a readback); a coarser block for the ball (changes the picture).
- **Built ahead, a slice a frame, not a worker.** The sea's spectra, the ground's grids and the plain worlds' maps are generators (the same work in the same order, so the same result: tests compare them whole against sliced), run by `prepTick` with 2 ms
  each. A worker would have needed the world's terrain, plates and drainage on the other side (module state that does not cross), and the result is the same without it; the sea and ground are the places a worker would help if a slice is not enough.
- **A grid's heights are a function of the vertex's lattice place** (`ground.js`), not of the grid's middle: the same vertex in two grids is one number, kept, so a shifted grid costs its new edge. The mesh's heights move by under a nanometer; `relief()`, collision and saves are not touched.
- **The benchmark makes its worlds ready, as the game does** (version 2). Its 28 s and first-sight frames were a whole world's build inside the measured frames, which the game does between frames while the player is far off. Reports of version 1 and 2 are not comparable.
- **Not done: the city under 10 ms** (about 20 here, 30 before; `docs/TODO.md`). **Not measured: the real card**; this machine's processor is 1.6 to 3 times faster than the owner's, so the descent should be about 20 ms there, the city 35.
  *Source: the owner's real-card benchmark of 2026-12-20, built by Claude.*


- **The survey ship gets a remodel at the racers' and the Beetle's level of detail, built around boarding the rover.** The rover
  must either drive under the ship to a belly lift (the ship's ground clearance has to fit the Beetle: 8.3 m long, 4.05 m wide,
  about 3.6–4.1 m tall at BEETLE_SCALE 1) or drive up a ramp into a bay. The 3D layout (`data/ship3d.json`, 138 m long) already
  has a rover bay with a lowering platform, but the belly sits only about 3.2–3.4 m above the ground there (gear to z -9.8,
  belly at -6.4 to -6.6), less than the Beetle's height, so the Beetle can't drive out from under the hull yet.
  The owner will produce the concept with Gemini and the model with the Blender session; Claude wires it in, with the boarding
  path (lift or ramp, the drive-on, stowing) and the golden run's stow step using it. *Source: the owner, 2026-12-21.*
- **The replacement survey ship follows `assets/concepts/ships/large-human-survey-expedition-001.webp`** (truss bow, domed
  cockpit, ring-module spine, swept wing arms, stacked rear thrusters), built by the owner's Blender session to the requirements
  in `docs/briefs/survey-ship-gemini.md` (Blender handoff): belly lift or ramp for the Beetle, at least 5 m belly clearance on the
  rover's path. *Source: the owner, 2026-12-21.*
- **Terrain stages 2 and 3 use Blender-made assets** (planned 2026-12-21, owner): stage 2 adds baked material swatches blended in
  the terrain shader; stage 3 adds a scatter library (trees, rocks, outcrops) placed by GPU instancing with per-instance random yaw,
  scale and lean, plus crater decals with semi-transparent overlays. Details in `docs/TODO.md`. *Source: the owner.*
- **The engine is named TerraForge**, after the Latin *terra* (earth, land), since the engine's heart is its worlds. It is always
  written in full in code comments, docs and talk, never shortened to "Terra" (which could be confused with the Terra language).
  *Source: the owner, 2026-12-21.*
- **Continuum is the name of TerraForge's seamless-scale system**: one continuous space from the galaxy to the ground, with
  the unified terrain, the orbit-to-ground handoff, and jumps without a loading screen. *Source: the owner, 2026-12-21.*
- **Continuum's jump: the state contract and its defaults (Claude, 2026-12-23, from Codex's contract review, `claude_review/Space-Wanderer_Codex_Continuum-Travel-State-Contract_2026-12-21.md`; built, `docs/continuum/README.md`).**
  - *One live system:* the destination is staged (`session.destination`), never saved, never a second live system; the switch (`commitArrival`) is one step guarded by the jump's token.
  - *No saves mid-jump:* a save during the trip writes the pre-jump state (the ship where it went in, its fuel as it was, the target still set); after the switch, the arrived one. Not Codex's "resume in the tunnel": the owner asked for no saves mid-jump, and a reload into the tunnel would replay a trip the player has already seen.
  - *Defaults, for the owner to confirm:* the trip 10 s after the 6 s charge (as before); a destination not ready by 90% of it holds the tunnel, with no time limit; J aborts before the midpoint, or any time while waiting or failed; an abort drops the ship back where it went in with the fuel spent (no refund); a preparation that fails three times is marked failed and leaves only the abort.
  - *Card-only:* the trip's sky is a pass of the card; the processor keeps the old tunnel. *Source: Claude, following the owner's Continuum direction (2026-12-21) and the graphics-card-leads rule.*
- **The drives are renamed: supercruise becomes the gravity drive, the frame shift drive becomes the warp drive**, to set the
  game further apart from Elite. Jumps become seamless trips, and the gravity drive can reach near systems
  (`docs/TODO.md`). *Source: the owner, 2026-12-21.*
- **Drive terms (owner, 2026-12-21).**
  - *Warp drive:* jumps between systems. "Hyperjump", "jump" and "jump range" stay as they are.
  - *Gravity drive:* travel inside a system. It rides gravity wells, which is why a world's mass sets the ship's speed near it.
  - *Gravitational cruise:* the kind of travel the gravity drive gives.
  - *HUD and voice lines:* "Gravity Drive Engaged" and "Disengage Gravity Drives".
  - *Outfitting module:* the warp core, replacing the frame shift drive. *Source: the owner.*
  - *Done (2026-12-21):* the HUD, panels, binds, README and docs say gravity drive, gravitational cruise, warp drive and warp core; the flight mode string `'super'` is now `'gravity'` and the action ids `ship.sc` and `ship.sconly` are `ship.drive` and `ship.gravity`. Saves from before still load (`src/persist/rename-drives.js`, tested in `tests/rename-drives.test.mjs` against `tests/fixtures/pre-rename-flight.json`).
- **Terrain stage 4 is weather on the ground** (rain and snow, rain on glass, wet surfaces, puddles, flowing rivers, storm seas),
  after stage 3. Blender supplies procedural looks through the converter and designs the sea states; the motion stays live in
  the game. *Source: the owner, 2026-12-22.*
- **Claude makes the game's music, in place of Codex,** by hand in a score editor (seeing and editing every score, played through
  the game's own synth), not by a mood generator. Existing Codex scores are kept until Claude's pass reworks them. A ship-sound
  pass is planned too: principles from favorite games, nothing copied. *Source: the owner, 2026-12-22.*
- **The Beetle's HUD is on its windshield in the cockpit view** (2026-12-21, owner): the rover's screen HUD goes away there and the same facts are drawn onto the bent glass from the driver's eye (heading tape, nav, attitude and tip warning, comms, prompts, status, plus the six tiles), in one emissive HUD color, see-through (alpha 0 clear, a checker backing), a texel to a picture pixel at least, text tiles at 10 Hz and only when changed. The conformal markers (waypoint diamond, ship and lift, target brackets, marks) are one angular sheet over `hud_area`, drawn per move. The layout's tiles, `hud_area` and `hud_color` override the game-side defaults (`src/vehicles/beetle-hud-layout.js`), so the Blender update needs no code. The chase and free views keep the screen HUD. See `docs/vehicles/beetle/glass-hud/README.md`.
- **The survey ship's bridge is stripped for the helm view:** no helm, nav or scanner console blocks (the HUD carries what they showed),
  one plain bollard (a 11 cm post, 0.95 m, with a 20 cm ball) on the centerline instead, the seat moved onto the centerline 2.9 m back
  from the forward wall, and no mullions in the canopy glass (the outer frame stays). Shipyard ships' cockpits are untouched.
  *Source: the owner, 2026-12-22.*
- **Visual target: Alien Isolation-level atmosphere and fidelity, kept pixelated at 2x render scale.** The lighting track leads;
  volumetrics, shadowed local lights, particles and CRT-style screens follow. Cockpit HUDs vary per ship (panels, holograms,
  other designs) from shared HUD data. *Source: the owner, 2026-12-22.*
- **The Beetle's cab HUD can be a hologram, and its resolution follows the render scale** (2026-12-21, owner, preview): `CAB HUD` GLASS or HOLOGRAM (hologram is the default for this preview). In the hologram each HUD block is its own flat panel floating 0.5 to 0.8 m from the driver's eye at its angle (the glass's layout), turned to face the eye and leaning back 5 degrees as if it rose off a dash panel, in front of the glass and behind the wheel; the conformal markers sit on a band behind the panels, where the line from the eye crosses it. Look: emissive HUD color, scanline backing, a thin frame with bright corners, a power-on shimmer and none at rest. Both placements: the textures have the render scale's texels (`TEXELS_PER_M1 * scale`), the text uses a finer stroke font from 1.5x (5 x 7, 7 x 10 at 2x, the same physical size) and gauges and lines are a texel thin. The setting is not yet a row of the GRAPHICS screen (its layout tests pin the rows): `?cabhud=`, `setCabHud`. *Source: the owner, 2026-12-21.*
- **Lighting track, steps 1 and 2 (2026-12-22, owner's ask: lighting like the Blender renders of the Beetle, then better).** Card-only, in order: (1) a filmic tone curve in one pass of the GPU frame before the palette and dither (TONE MAPPING: off / filmic, filmic by default, in every preset); (2) the Trailglass Beetle's light baked in Blender and read by the models pass (BAKED LIGHTING). *Why these choices:*
  - *The curve is a knee and a shoulder, not ACES:* the frame is RGBA8, nothing in it is brighter than white, so an S-curve would only brighten the middle and crush the darks of a picture the game already tuned. The shadows and middle stay as drawn; the top rolls off to 0.93 and a bright saturated color goes toward white. A float frame comes with the clustered lights (step 3), and the same curve then takes real over-bright light.
  - *The bake is per corner, in the Beetle's own levels, not a lightmap:* the model is dense (a face's corner is a vertex of the card's mesh) and the game draws flat-shaded polygons, so a value per face corner needs no new texture, no UVs and no change to the vertex format (the five bytes travel as three floats in the instance and texel slots a plain polygon leaves empty: `src/vehicles/beetle-bake.js`). Where a face is big and flat a lightmap is the answer (asked of the Blender session).
  - *Three bakes, not one:* ambient occlusion (always on), the lamps' bounce (by the lamp switches, less by day) and a neutral sky (by daylight), so the cab reads right at night, by day and with the lamps on at noon.
  - *The export is only read:* the bake rebuilds the whole model in Blender from `geometry*.json`, and the importer's own rules find each game face's corners again (`tools/beetle-bake.mjs`); a bake that is not this model's (the fingerprint of each level) is not used.
- **FIELD OF VIEW is a setting (60-110 degrees across, steps of 5, default the exact 71.6), and every 3D view reads it.** It lives on the VIDEO screen
  (src/render/fov.js, key `space-wanderer.fov`; the presets do not carry it, a setting of taste). celestial.js `FOV`/`FOCAL` are now the frame's
  lens (live bindings, put there by `setLens` at the start of each flight or walk frame); `FOV_REF`/`FOCAL_REF` are the fixed reference lens for the
  menus, previews, hull cameras and the cab art's reference picture. Views with their own widening (the speeder's, the free camera's zoom) add it
  as an offset on the setting. The glass HUD's texels follow the lens (a texel to a picture pixel). Maps keep their own cameras. See docs/settings/fov/.
  *Source: the owner, 2026-12-21.*

- **The Beetle is drawn whole on the card (2026-12-21):** the importer kept only faces over an area threshold (a rule from the processor renderer), which dropped the thin trim strips, the steering wheel's rim and the cab glass. Owner's decision: `near` and `inside` keep every face of the export (`KEEP_ALL`); the old area/edge rules stay behind `keepFace(..., thin)` for a slower path. Cost: the cockpit view goes from 258k to 798k triangles; the module from 8.8 MB to 22 MB; see `docs/vehicles/beetle/trim-fix/README.md`.
- **Grok's and Codex's reviews of 2026-12-21 and 2026-12-15: every finding taken**, in this order:
  1. transition feedback;
  2. readability, including the CAB HUD row and controller glyphs;
  3. near-ground processor work, starting from a real-card profile;
  4. an HDR (RGBA16F) frame before clustered lights;
  5. a terrain contract (shared CPU sampler, stable scatter identity) before stages 3 and 4;
  6. per-ship presentation metadata;
  7. Continuum's state contract: one live system, destination prepared during the jump, an atomic switch, no saves mid-jump.

  Reply: `claude_review/Space-Wanderer_Claude_Reply_to_Grok_and_Codex_2026-12-22.md`. *Source: Claude, approved by the owner's request for the reviews.*
- **Follow-up reviews (Grok Bot design and research, Codex algorithms): taken.** Highlights:
  - rocks and scatter use seeded shapes shared by JS and GLSL on the cube-face lattice (`terrainVersion` 2), so what you see is what you collide with;
  - `src/ui/pilot.js` is split into modules one subsystem at a time;
  - HUD text uses one pixel grid that follows render scale;
  - controller fixes: radial deadzone, the active pad, the mapping check;
  - landing guidance and a deploy prompt;
  - the golden run covers docking;
  - the TODO is trimmed, with finished items moved to `docs/DONE.md`;
  - Codex's algorithm notes become engineering rules.

  Reply: `claude_review/Space-Wanderer_Claude_Reply_to_Grok_Bot_and_Codex_Followups_2026-12-22.md`. *Source: Claude.*
- **The Beetle can be left behind** (replaces the earlier "stow before a jump", same day):
  - The player can leave the rover parked, board the ship and take off.
  - The rover stays where it was left for as long as the player stays in the system.
  - Jumping out of the system with the rover still parked loses it, after a confirmation warning.
  - A replacement Beetle is bought at a station or settlement.
  - Terrain-version pins only need the current system.

  *Source: the owner, 2026-12-22.*
- **`docs/TODO.md` holds open work only (2026-12-22, review finding Grok Bot P2-4).** Finished items moved to `docs/DONE.md` under the same section headings, text and history as written; `TODO.md` went from about 200 KB to about 106 KB and now opens with a short "How this file works", the **Now** work order, one **Waiting on the owner or the Blender session** section and an **On hold** section for the parked VR and ocean items. The duplicate unified terrain stage 2 entries (three of them) are one "what is left" item. Stage 3's rocks are reworded from "every rock is unique" to a shape pool (64 + 32 shapes per world) with per-instance scale, rotation, tilt, depth and shader-only surface detail that does not change the silhouette. *Source: Claude, per the owner's confirmation of the pool.*
- **Owner decisions on oceans (recorded via Grok Bot's ocean spec, 2026-12-21):**
  - a wave can damage or sink a ship, by its strength against the ship's size;
  - ships hover over water by default, and a per-ship WATER LANDING setting lets them set down and float or sink by a float rating;
  - the deep is truly pitch black outside your own lights;
  - storms follow each world's storm climate and season.

  Claude's answers to Grok Bot's second batch of specs: `claude_review/Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_Batch2_2026-12-22.md`.
  - Built (Claude, 2026-12-22): `src/flight/rover-parked.js`. The parked rover is a waypoint, "Beetle (parked)"; *Recall the rover* works only with the ship landed within 300 m of it; the jump asks "The Beetle is parked on <body>. It will be left behind. Jump anyway?" (the jump button again within 6 s confirms); a confirmed jump sets `roverLost` on the ship's record in the career (an older save has none: rover aboard) and the deploy says "No rover aboard: buy one at a station or settlement". A station's or settlement's services have a ROVER entry: a new Beetle for 6,500 cr (under a Linnet at 9,000, over the insurer's 5,000 rebuy), **bare** (bare deck, survey antenna; kits are free to swap at the bay), sold only with the bay empty.
- **Controller input (2026-12-22, Grok Bot's controller spec with Claude's answers, `claude_review/Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_Batch2_2026-12-22.md`):** sticks use a radial deadzone (inner 0.16, outer 0.04, linear above); the ship's pitch and yaw then take the square gate so a corner reaches 1 on both axes, while the rover's steering stays radial; STICK RESPONSE is LINEAR (default) or FINE (exponent 1.6), on the options screen. The active pad is kept by `Gamepad.index` and changes only on unplug, or on use of another pad while the kept one has been idle 1.5 s, with a neutral latch so a held button at connect is no press. A pad whose `mapping` isn't `standard` gets a one-time notice, position-named buttons, never takes over from a standard pad, and has a per-pad USE ANYWAY (options, CONTROLLER LAYOUT); a remap wizard is for later. Freed (unbound, rows kept): `rover.fire`, `fire2`, `turret`, `groupNext`, `groupPrev`, `hudMode`, `rover.pipWep` and `ship.wingNav`. Night vision is RS + D-RIGHT for the ship and the Beetle. Saved bindings migrate through `MOVED` without a version bump; a function still on an old default follows, a player's own bind stays, and a clash with something already on RS+D-RIGHT keeps night vision on its old chord. *Source: Claude, adopting Grok Bot's spec and the owner's go-ahead.*
- **Landing and transition feedback (2026-12-22, Grok Bot's spec with Claude's answers, `claude_review/Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_Batch2_2026-12-22.md`; built, `docs/hud/landing-feedback/README.md`):** an always-on mode chip (GRAVITY CRUISE, GLIDE, FLIGHT within R x 3 of a world else NORMAL SPACE, LANDED, BEETLE; DOCKED, CHARGING, JUMP CHARGE, HYPERSPACE), transition banners from events the craft and the pilot raise (`c.event`, `src/flight/transitions.js`), a banner withholding a toast that says the same thing while the comms log keeps every sentence, the steer-to-mark cue under the compass from the glide through the approach, an approach prompt that points at the mark (never back up to the gravity drive line), an advisory ground check in the last kilometer of a geared approach (`src/flight/landing-scan.js`: it never says all-clear, only "no hazard seen"), a deploy prompt when landed and a direct Beetle key (SHIFT+B on the keyboard, RS+A on the pad), an idle next-action hint behind HINTS: ON/OFF on the GAME screen (default ON), the shift glyph in prompts, the where-line capped at 22 glyphs under the compass. Tuned from the spec: the ground check's slope warning is the craft's own gear limit (14 degrees for a ship, 20 for the skiff) with a caution from 75% of it, not the spec's first guess of 22 degrees (above what the legs take, so it would have stayed quiet on ground the ship slides off). The parked Beetle joins the target cycle as the waypoint "Beetle (parked)" that the leave-behind work already makes.
- **The owner's Elite binds are restored** (2026-12-22, overriding that part of the controller job):
  - night vision is back on B+RS+D-LEFT in the ship and the Beetle;
  - the Beetle's fire (RB, LB), turret (X), fire groups (X+RB, X+LB), HUD mode (Y+D-UP) and power to weapons (D-RIGHT), and the ship's wing nav lock (LB+RB+D-DOWN), keep their Elite chords for when those features exist;
  - a save from the short build with night vision on RS+D-RIGHT comes back.

  The rest of the controller work stays: the radial deadzone, the active pad, STICK RESPONSE, the layout check and RS+A for Beetle deploy. *Source: the owner.*
- **The whole UI is in-world holograms, not flat screen overlays** (owner, 2026-12-22): the flight HUD, menus, subtitles and the pause screen.
  - Pause is a floating "PAUSED" with its menu, in front of a lens-shaped dimming field that keeps darkening from an angle.
  - Camera mode can be entered from pause.
  - Prototyped first as the HOLOGRAPHIC style, after the HUD pixel grid and the per-ship presentation work. A menu redesign is planned.
- **Death means a clone and an insured ship** (owner, 2026-12-22): each respawn is a clone of the original pilot. The ship is insured and rebuilt at the respawn station from a configuration backup taken at every docking or landing at a station. The details and the proposed defaults are in `docs/TODO.md`, "Ideas planned". *Source: the owner.*
- **One HUD pixel grid (2026-12-21 spec, Claude's answers 1 to 4 and 10; built, `docs/hud/pixel-grid/README.md`):** the whole UI layer is on the picture's own texels, nearest-neighbor over the picture. UI SIZE is stepped by the render scale (texels a unit 1, 1.5, 2, 2.5, 3, never above the scale); a new player gets 100% at 1x and the finer font from 1.5x (75% at 2x). 1x has one FINE step, k = 0.5 (about half size; a saved 70% lands on it). AUTO holds the HUD at 2x. The flight HUD's strokes are a texel thick, its shapes are filled texels and its gradients go through the ordered dither. The HUD is built of elements that know only their own box (`src/flight/hudelements.js`), for the owner's later holographic HUD. *Source: Claude, adopting Grok Bot's spec.*
- **No fixed pixel size mode** (owner, 2026-12-22): the picture keeps a set resolution (render scale 1, 1.5 or 2) scaled to the window, rather than a fixed on-screen pixel size with the view growing with the window.
- **A flight frame in the one GPU frame reads nothing back and sends no processor picture (2026-12-23).** In it the card draws every run, giant, water world and model scene whatever its size (`worthSending` is for the trip, and there is none), runs may start at specks and draw a star's, and the sky is a card pass (`gpu-sky.js`). The golden run fails a step that breaks the rule (`cardVerdict`); audit: `docs/gpu-everything/README.md`.
- **Two per-frame costs removed (2026-12-22, profiled on the owner's RTX 3060 Ti at the survey helm).** (1) `gl.getError()` waits for the GPU process, so a pass now asks only for its first draws after it is made or changed, and always with `?glcheck=1` (`src/render/gpu/gl-check.js`); a lost card is still reported at once. (2) The film look's source: at render scale 1 the card's picture was copied onto a canvas kept in processor memory, a readback a frame. With the card's frame on, the picture's canvas is now one the browser keeps on the card; where nothing was drawn over the frame (flight seen from outside), the film look reads the frame's own texture and uploads nothing (`src/render/gpu/card-picture.js`). At the helm the processor draws the bridge over the frame, so that canvas is still uploaded once a frame. The gain at the helm is still to be measured on the real card.
- **Claude area agents** (owner, 2026-12-22): areas are also assigned to Claude agents in the main session, the way Codex and Grok are tasked. Terrain landforms: a Claude terrain agent writes the plan (`docs/terrain/landforms-plan.md`); worlds should get the full range of real landforms (tall mountains, cliffs, mesas and spires, dunes, canyons, volcanoes, craters, glacial valleys and more). Clouds: keep the current layered model and improve it (fuller, bigger masses that can engulf a ship) once the scale-check shots confirm the heights.
- **Terrain landforms: the owner's answers** (2026-12-22, to `docs/terrain/landforms-plan.md` section 7):
  1. Sol's worlds get their famous features in their true places (Olympus Mons, Valles Marineris, Tycho and the like): a short authored list on top of the generator.
  2. Earth is true to life in proportions and features. Other worlds can have more dramatic terrain than real (steeper, more frequent cliffs and peaks). Mars, the Moon, Venus and Mercury are mapped, so their big features stay where they really are (answer 1), with the drama in the generated detail between them. Generated worlds outside Sol take the full drama. This is one per-world number (`drama`, 1 = true to life).
  3. Nothing blocks driving off a cliff: the player may drive off one. The only limits are slopes too steep to climb (the existing 34 degree limit) and driving into a wall.
  4. Ground under settlements may rise and fall slightly with version 3, but stays mostly flat, as if graded: no dramatic features under or right around them.
  5. Order after mountains: the dry-land features first (desert: mesas, buttes, dunes), then craters and volcanoes, then rivers and other water. The plan's stage order (3 dry land, 4 impacts and volcanoes, 5 drainage) already matches.
- **Kelvaris and Nyxar: the owner's answers** (2026-12-22, to `docs/worlds/kelvaris-nyxar-plan.md` section 8). Both are in Mavis 1102's system: Kelvaris a moon of Mavis, Nyxar a moon of a new ringed outer giant.
  1. Nyxar's ringed giant always shows softly through the haze.
  2. Thin ice warns and refuses for now; breaking through comes later (in `docs/TODO.md`).
  3. Predators can damage the suit and the Beetle and are a real danger, like the Keelhook.
  4. No ports on either world's surface. Orbital stations are fine.
  5. Kelvaris first. Both worlds are built from the shared generators (landforms, weather, seas, fauna), so they improve as world generation improves; only their records and authored touches are fixed by hand.
- **Kelvaris fauna: the Thermal Falcon waits for a new rendering** (owner, 2026-12-22): its sheet shows a literal machine. That design becomes a drone-type utility for the player; Gemini will render an actual creature later.
- **The graphics card leads the design** (owner, 2026-12-22): maximize the GPU graphics and never lower them to match the processor renderer. The processor path stays a legacy fallback, drawing what it draws today; new visual work is card-only, with no processor version and no CPU/GPU picture parity requirement. The one place the CPU must still match the card is the ground you physically touch (heights for the rover, landing gear, walking and collision, within 0.6 m): that is physics, not graphics.
- **Higher fidelity: choose what looks better and more realistic** (owner, 2026-12-22). Applied to the Opus formulas review's questions:
  - card-only gully shading goes on all sloped ground (above about 10 degrees) on worlds with air, not only mountains and badlands;
  - airless worlds get no water-style erosion, but they do get what real airless bodies show: card-only slumping, terraces and talus on crater walls and steep slopes, and regolith-softened crests (the Moon's mass wasting);
  - the height-changing part of erosion stays limited to mountains and badlands (cost), with the visual part everywhere it is realistic.
  The general direction: aim for higher fidelity on the card wherever the frame budget allows.
- **Render scales 4× (1280×720) and 6× (1920×1080) in the game's settings** (owner, 2026-12-22, for higher fidelity): fixed choices beside 1×, 1.5×, 2× and 3×; AUTO still moves only up to 3×. `?rscale=N` (1 to 8) overrides the scale for one page, for screenshots, without being kept.
- **The target picture: 1X (320×180) at the HIGH graphics preset** (owner, 2026-12-22, after testing the higher render scales). The game is designed, judged and budgeted at 1X on HIGH: looks are tuned to read at 1X, and the 60 fps budget is set there. 1.5X and 2X stay in the game as options. (Whether 3X, 4X and 6X stay is the owner's call.)
- **Render scales past 2X disabled** (owner, 2026-12-22): 3X, 4X and 6X stay in the code (`RENDER_SCALES_ALL`) but the settings offer only 1X, 1.5X and 2X (`SCALE_MAX_ENABLED` = 2). A saved higher scale loads as 2X, AUTO stays at 2X or under, and `?rscale=N` still reaches any scale for screenshots.

## 2026-12-23: oceans pack 1: the sea's FFT on the card, floating, the shore from the drawn coast

- **The card works the wind sea's FFT** (`SEA_REV` 3: every wind wave's frequency a whole number of turns in a 1,000 s loop, for float32 time). The mesh moves its vertices sideways (Tessendorf's chop) and is indexed. The processor's FFT stays for the processor path only; the flight sums the same spectrum's biggest waves.
- **A water world's ball is dropped where the card's sea takes the frame** (the O0 storm readback).
- **WATER LANDING is per ship and off by default** (owner, 2026-12-21: hover by default). Float ratings are the spec's proposed starting values; a ship's mass follows from its rating in water, so another liquid changes how it floats (in methane at 450 kg/m3 every ship sinks).
- **The Beetle cannot float** (wade limit 1.2 m).
- **Shore depth comes from the drawn and felt coast** (`shore.js`), the coarse map only past 1.5 km (the processor's picture keeps the coarse map).
- **Whitecaps are held at their 28 m/s cover** (0.33): Blackwater unchanged.
- **Race water rides the flight's sea** (128 and 48 of each grid's biggest waves with the sway undone: 8 cm rms off, from 13).

## 2026-12-23: the clouds' heights, winds and murk

- Every world's weather stands on its own ground (`src/flight/wx-ground.js`), not on a climate map that Earth does not have. Cumulus base 0.6 to 1.5 km over it; stratus has a flat top over the sea level.
- Clouds drift at real winds (18 m/s at the surface level), by the mission clock, not the world's spin.
- Near the eye a cloud is as thick as a real one (130 m visibility, cumulonimbus 80 m); far looks and shadows are unchanged. What is drawn after the clouds fades into them; your own craft keeps 30%.
- Per-world fog knob: `body.weather.fogPool` (the W3 plan's). *Source: the weather review and research (Claude agents); defaults chosen by Claude, for the owner to judge.* Details: `docs/clouds/fullness/README.md`.


## 2026-12-23: Kelvaris and Nyxar's liquids (W4)

- **Their own module, not the sea machinery** (`src/flight/lakes.js`; `body.seas` stays false): leads are tens of meters wide, far under the map's texels, and no other world's picture, weather or physics changes. *Source: Claude.*
- **Methane floats by its real density, 450 kg/m3, so every ship sinks** with today's float ratings. The owner has been asked whether to keep that; `LIQUIDS.methane.floatRho` (null) set to 1025 makes ships float as on water.
- **Ground near a lake or an ice field is eased to the liquid's level** (lakes: within 60 km, flat liquid and a low shore; fields: within 35 km). Farther off it is unchanged. Not behind a terrain version: both worlds are days old and no save is expected to have a craft there.
- **Thin ice is 25 m either side of every crack**, open or frozen over. A ship may set down on open water only where its middle and all four feet are over water.

## 2026-12-23: the float frame

- The card's shared frame is RGBA16F where a probe passes (else RGBA8, unchanged), in the same gamma 2.2 encoding, ending in one tone pass into bytes; FXAA, sharpening, motion blur and the palette follow it. The curve is still the knee and shoulder, with a short tail above white: the frame now holds more than white, but the picture under the knee must stay as tuned, so still not ACES.
- Bloom keeps the byte threshold (passed as linear light) and luma, and the glow is added to the encoded values, capped at white: the spec's higher knee lost today's glow, its luminance weights made cyan panels glow, and linear adding veiled every star. Light source factors are lower than the spec's table (`src/render/emissive.js`). *Defaults chosen by Claude from the shots, for the owner to judge.* Details: `docs/float-frame/README.md`.

## 2026-12-26: Nyxar's own animals and the fog in its canyons

- **Four of the sheets' fifteen are built**: Tar Strider, Tarback Beetle and Mist Hound (herds, `herds.js`) and the Methane Skimmer (flocks). They replace the generated worlds' stand-in families on Nyxar (`src/fauna/nyxar.js`, `tools/blender/nyxar_fauna.py`), on the card only; the processor keeps the plain beasts. The Mist Hound shadows and backs off (the plan's question 3); no wading, attacking or calls yet. *Choice and sizes by Claude, for the owner to judge.*
- **Canyon fog is its own layer on the canyons the terrain lists** (`src/flight/canyon-fog.js`), not a change to Nyxar's weather record's `fogPool`: full from night through dawn, a tenth of it once the sun is 19 degrees up, about 200 m over each floor and well under the rims. It exists only where the canyons do (terrain version 3), so the default ground looks as it did.
- **Nyxar's herds keep off its lakes** (`herds.js nearLiquid` had passed them over, Nyxar having no sea).

## 2026-12-26: flora follow-ups (collision, ships in woods, grass, pine and agave)

- **Trunks, big shrubs and cacti are solid** for the Beetle and on foot; small plants and grass are not. Agaves and barrel cacti (under 0.8 m) stay passable. Only while the flora is what is drawn, so nothing invisible is ever hit.
- **A ship clears the trees under its hull instead of being refused a landing** (forests would be unlandable). They fade from 60 m down to 25 m and return on lift-off. Rocks and marks are unaffected. *Source: Claude; for the owner to judge.*
- **The grass takes its height from the ground's mesh as drawn**, not from finer samples of the relief.
- **Pine and agave regenerated** (fuller crown, about 1,660 triangles at the nearest level; a flat rosette, two-sided, so its middle no longer draws black). Details: `docs/flora/README.md`.

## 2026-12-26: the galaxy map's stars on the card (stage 5)

- **The ask.** The owner decided the galaxy map runs fully on the graphics card; the target is the processor's per-frame recording under about 4 ms in every view on the RTX, with no readbacks. Details and numbers: `docs/galaxy-map/gpu-stage5.md`.
- **Every star of the field is a slot of a buffer kept on the card** (`src/render/gpu/mapstars.js`), placed, sized, faded and drawn by its shader by stage 4's rules; a slot is written only when a star comes or its record changes, and a frame sends one float a slot (its strength) where it changed. The REALISTIC glint is one instance (the shader sums `lookPixels`' boxes), not a box a pixel.
- **Where the stars are on the screen stays the processor's**, in one lean pass: the pick, the sight's snap, the names and the marks need it, and the card is never read back. A coarse grid or only the stars near the cursor was weighed and not taken: the mouse's pick (`pilot/galaxy-map.js starAt`) can point anywhere and reads every star's place, and the lean pass (no array for a star off the screen, no drawing in it) costs about a millisecond on a loaded 4-core machine.
- **Names hold their places**: a star named last frame counts as 12 units nearer the middle when the names are chosen (`NAME_HOLD`), so a turning or panning map doesn't swap names at every step. A still map names the same stars as before. *Chosen by Claude, for the owner to judge.*
- **The filled territory's worker falls back to the frames** wherever it cannot load or work (the desktop build's `app://` may serve no module worker), and is not posted to again after an error.
- Pictures: the deck's are stage 4's but for rounding in REALISTIC (stage 4 added each of a glint's boxes into the frame's 8 bits separately; the sums are the same in float64; most such pixels differ by 1 level, a few dozen bright ones by up to 11 to 17 on SwiftShader). Every other view: no pixel differs from stage 4's code. *Source: the owner's decision; built by Claude.*

## 2026-12-26: terrain stage 5, rivers and canyons (terrain version 3)

- **Rivers are a hierarchy of the cube-face lattice's cells**, a level every two lattice levels (about 150 km, 39 km, 9.8 km, 2.4 km and 610 m cells on Earth), not a world raster: a sample looks only at the cells round it. Level 0 is the one world-wide pass, routed once a world (a priority flood from the sea, or from a dry world's closed basins), like stage 4's maria levels. *Source: Claude; the brief's "cells, no world-wide loops per sample".*
- **A bed is graded by Flint's law** (the steepest it runs is 0.25 A^-0.5 for A km² drained, five times steeper on a dry world) and never runs under what it flows into, so a river under high country cuts a gorge and a dry, high one a canyon with stepped walls. At the sample the cut is held to the piece's wall height and the bed to half a meter under the ground (a valley never deeper than its walls; a channel cut even over a hollow). *Source: Claude.*
- **Channel size from the area drained:** about 1.2 sqrt(A) m wide and 0.27 A^0.3 m deep (the Mississippi's 2 km, a 100 km² creek's 12 m). Rain is not modeled (the climate is the planet generator's later task); arid land (stage 3's mark) carries 60% less flow and its small streams are dry beds.
- **River water is the carved channel drawn wet on the card** (dark, a little blue-green, the sky over it at a grazing look, flat and glinting), not water drawn by the sea's passes: those draw at the sea's level only, and the brief keeps them untouched. The near ground (`gpu-ground*`) shows the carved channel without the wet look.
- **Mars's Valles Marineris and its outflow channels (Kasei, Simud) are authored at their true places with their real depths under their rims** (Coprates and Melas 8 km; Earth's and Mars's ground is not real elevation, so depths are measured from the ground there). A generated world grows rifts out from its volcanic rises (Valles from Tharsis). Kelvaris and Nyxar get nothing until their records ask (`landforms.rivers`). *Source: the brief.*
- **Not drawn as water: lakes in closed basins.** A river reaching one ends there (on a dry world) or passes through to its spill (with seas); only the living plate worlds' old drainage carves lakes.

## 2026-12-26: the planet generator (terrain version 4)

- **A version, not a knob.** The owner asked that the generator's changes to existing generated worlds' ground go behind a version bump or a knob in `body.b.landforms`. It took **terrain version 4** (`?terrain=unified&terrainv=4`): a save pins a world to the ground a craft stands on (`terrain: { pins: { ...: 4 } }`), which a knob could not, and versions 1 to 3 draw exactly what they drew. The knob is there too, for the other direction: `landforms.planet: false` keeps a generated world on version 3's ground, `true` lets an authored plate world (Tamsin) in. Details: `docs/terrain/planet/README.md`, `docs/terrain/contract.md` section 3b.
- **The same plates, made as their own object** (`terrainFor(b, sysSeed, pg)`): the layout, the continents and the boundaries' kinds were already plate-driven; version 4 puts the crust's age into the plates' base (the sea floor's depth as the root of its age, the cratons lower, the young belts higher) and runs the hotspot chains along the plates' motion. Everything is in the padded cube map, so the card's height function did not change for it.
- **The climate is one pass a world on a 192 x 96 map** (about 200 ms, in slices inside the old drainage's job ahead of arrival), read bilinearly by every sample: it needs the wind's path over whole continents, which no cell-wise rule can give. Rain is moisture carried on `windOf`'s bands, rained out by the rising and sinking belts and by the ground's climb, held back in the lee. *Chosen by Claude: the owner may want seasons or ocean currents later.*
- **The surface winds turn as the ground's do** (the trades toward the equator, the westerlies toward the pole), not as `windOf`'s (which is the clouds' level): with `windOf`'s turning the subtropics were fed by the equator's air and came out wetter than the tropics.
- **Biomes by Whittaker's chart with the dry side by the aridity index** (the rain against what the warmth evaporates), so a hot world's 600 mm is savanna and a cold one's is forest. The map's colors carry them to the ball, the near ground and the ground's materials, which already chose grass, dry grass and sand by the map's color.
- **The snow line rides in the map's alpha** (the climate's sea-level temperature against the latitude's, 128 + 4 a degree), not a new texture: the terrain shader reads the map anyway.
- **Two float32 fixes, version 4 only:** the coast's fade of the landforms is worked from the ground without the ranges' fine ridges (their mean put in), and an island's distance is its chord squared, not `2 - 2 dot`. Together they took a generated living world from 1.84 m to 0.18 m between the card and the processor. Version 3 keeps its forms (that world is 1.96 m off on version 3; left as it is, since version 3's heights are not to change here).

## 2026-12-26: the weather on the ground (terrain stage 4)

- **The weather at the eye is a JS twin of the card's column, not a read of the card.** The rain on the ground, the wet and the snow have to follow the clouds overhead, which the card works out per pixel. Reading them back is a readback; a probe pass the other passes sample would tie every consumer to a texture. The column is a few dozen noise taps, so the processor works it out once a frame in float64 from the same tables and slots (`wx-here.js wxColumn`), and the card gets four uniforms. `tools/wx-ground-shots.mjs --check` holds the twin to the card (mean differences under 0.01). The twin keeps a quirk of the card's: the column's sea share reads the aux texture's blue unscaled (the mask over 255), so the sea barely moistens the air. Fixing it changes the clouds' pictures, so it is left to a cloud change.
- **The ground's state comes from the column's history on a fixed lattice** (10-minute moments, 4 km corners blended to the eye), not from a running sum: a running sum would depend on the frame rate and the path the eye took. Same moment, same ground.
- **Clear and dry means no change at all**: every new uniform is 0, every new branch returns first, the rain pass is not drawn and the Beetle's cab draws no pane. Clear pictures are compared byte for byte with main.
- **No weather where there is no water cycle**: an airless, thin dry, hot or crushing world gets none (Venus's rain never reaches the ground); a thin air gets it only if its record names a liquid or weather (Kelvaris's snow, not Mars). Methane on the cold thick airs.

## 2026-12-27: the weather's ground on river worlds stays coarse

- **The owner kept the coarse reading.** Since the river settling fix, on worlds with rivers the weather's ground (`wx-ground.js`) is read at 10 km for the world map and 1 km for the near tile instead of the finest relief, which took minutes and likely crashed Titan on the real card. Both maps are smoothed far beyond that anyway, so only valleys under about 1 km are lost to the weather. Worlds without rivers are unchanged. Reading the exact ground from the card instead is in `docs/TODO.md` (unified terrain stage 4) as a later improvement.

## 2026-12-27: the material stripes on versions 1 to 3

- **The ground materials' ruled tiles (sand, snow) on versions 1 to 3 take their coarse scales from a noise tile** (dirt's brightness at a share of its contrast), so authored worlds' deserts, snowfields and poles lose the regular bands the repeated ripple tile drew (`docs/terrain/mat-stripes/`). This fixes the materials' look, not the ground: no heights, collision or saves change, so it is a default-on flag (`?matruled=0` gives the old look), not a terrain version. Version 4 keeps its own cut. The sand reads darker and duller at a low sun without the stripes' bright slopes; the owner has not judged it on the real card yet. *Chosen by Claude.*

## 2026-12-27: the tree line reads the land without its valleys

- **The owner accepted the small shift.** The flora's tree line reads the world's land heights (median and 85th percentile) from the ground without river valleys (`flora-place.js warmLand`, `world3d.js reliefNoRivers`), so finding the tree line no longer builds the river network across the whole world each frame (about 58 ms a frame in a v4 forest view, now about 1). Earth's median land height goes from 1,959 to 2,001 m and its 85th percentile from 3,668 to 3,781 m: the tree line sits a little lower, about 0.2 °C colder at a given height. Tamsin and the generated worlds move about as much. Valleys on version 4 worlds take the rounded "shape 2" walls; version 3's river heights are unchanged.

## 2026-12-28: gas giants, from the owner's flight in Mavis 1102

- **Nobody follows you down into a giant's clouds.** Random pirates thin out from 0.05 bar and stop by 0.3 bar (`src/flight/combat.js giantAirOdds`, `QUIET_BAR`); pirates and police chasing you break off past 0.6 bar, the top of the main cloud deck (`CHASE_BAR`), and called police wait for you to climb back over 0.3 bar.
- **Mavis's fauna spawn more often.** The owner asked for it, which lifts the earlier "leave the Mavis fauna alone" pin for the spawn numbers only (the creatures' looks and motion are unchanged): about twice the roaming groups, back about twice as fast, and met from farther above or below their bands (`fauna.js ROAM`, `SPAWN.margin` 1.4 to 2). The pins in `tests/mavis-fauna-pin.test.mjs` were updated with it.
- **The pitch ladder shows the minus sign on the rungs below the horizon** (`-10`, `-20`, ...).
- **The compass also sits on the pitch ladder's horizon line** (`hud.js horizonMarks`): heading ticks every 5 degrees, N/E/S/W and every 30 labeled, sliding as you turn; the compass tape at the top stays (owner: "keep it for now"). The rung numbers now sit outside the rung ends instead of over the left rungs.
- **The pitch ladder, reworked (owner, 2026-12-28).** The single PITCH box is now two markers riding the rung through the nose, one each side, so they turn round the reticle as the ship rolls: the arrows turn along the rung and point in at the nose, the numbers stay upright (`hud.js pitchMarkers`). Faint latitude lines carry each rung on round the view, starting past the rung's end and fading in (`latitudeFade`). Meridians every 30 degrees of heading run from the poles (straight up and down, each marked with a cross, UP and DOWN) toward the horizon and fade out well before it (`ladderMeridians`, `meridianFade`): the prime one (north) amber and solid, the opposite one (south) blue and dotted, the rest faint green and dashed. *(The latitudes, meridians and UP/DOWN crosses were replaced the same day by the world's real grid, below.)*
- **Mavis's fauna ride the wind.** Every roaming kind is carried by the air it lives in, its own flying on top, and swayed by the air's turbulence where it was met (gusts up to about 7 m/s through the air round them: `fauna.js SWAY`, `swayOf`); the pins updated again.
- **The world's navigational grid in place of the ladder's own lines (owner, 2026-12-28).** The world's real latitude and longitude (`geo.js`'s frame), the prime meridian amber and solid, the 180th blue and dotted, the poles marked. On a rocky world it lies **on the ground** from high up (the card alone: one pass over the frame by its depth once the worlds are drawn, `gpu-grid.js`), fading out from 25 km down to 3 km over the ground, while **the sky's** (the HUD, both renderers: the same grid projected up onto a dome over you, your own latitude and longitude crossing straight overhead, every line fading out before the horizon, the fine ones first where they crowd) fades in; a gas giant has only the sky's in its air and its cloud tops' from above it. The spacing follows the height (2.2 times it on the ground; 30 degrees far out to 0.001 low down, each finer set fading in). **NAV GRID** on the VIDEO screen, on by default. The rungs, the horizon compass and the pitch markers stay. **Departure from the brief:** the ground's lines are one pass over the finished frame rather than code in each of the six ground and sea shaders, so they lie over the clouds the frame holds (from orbit they read as a chart); putting them under the clouds is a TODO. *Source: the owner's words; Claude's build.* Details: `docs/planet-grid/README.md`.

## 2026-12-28: gas giant races are flown in racers

- **The cloud races (the Spire Drop, the Keel Run, and Crown Fall to come) are for racers, or small ships like them** (owner): not your own ship as built so far (`docs/cloud-racing/README.md`: "flown in your own ship"). The rivals fly racers too. To do with the Crown Fall import: a racer to take out from the aerostat (hired or your own), the rivals' models from the racer roster, and the handling tuned for the gas giant's air.
- **The navigation grid is off by default** (owner, 2026-12-28): switched on from the ship's right panel, FUNCTIONS tab, "Navigation grid" (also the VIDEO screen's NAV GRID). Saved with the graphics settings.
- **Inside a giant's air the navigation grid is quiet** (owner, 2026-12-28: its sky lines took over the view): with the grid switched on, deep in a giant's air (below 40 km over the 1 bar level, blending back by 80 km) the dome shows only its coarse set, from 30 to 48 degrees of elevation up, at 60% strength, faded out well before the HUD's panels. Off by default stays. `docs/deep-giant-perf/README.md`.
- **The HUD draws a straight run of its pixels as one rectangle** where rectangles snap to whole texels (the UI layer unturned, the cab's texel context): the same pixels, many fewer fills (2026-12-28, `docs/deep-giant-perf/README.md`).

## 2026-12-28: a gas giant's air at its true scale (docs/giant-scale/)

- **The decks are spaced by pressure (deck layout 2, every giant).** The ammonia (main) deck stays where every height in the game hangs off it (tops near 0.77 bar, Sagan Spire floating over them at 18 km, ~0.5 bar), its base raised from -21 to -14 km; the NH4SH deck sits at 2.7 bar (-33 km on Mavis 1102) and a new water deck at 5.7 bar (-64 km), 28 and 31 km apart with clear gaps and a thin haze between. Each giant's km are scaled by its scale height, so the pressures are the same on all. `atmosphere.js LAYOUTS` keeps layout 1 to compare against; nothing saved holds a deck height, so it is the world's look and feel rather than its data, and it is not behind a per-world version.
- **The water deck has no shear of its own yet:** the depths' gusts, and the Redline Burn tuned on them, stay as they were. Giving it shear is a gameplay call for later.
- **The card lays a physical aerial perspective over a giant's air:** H2/He Rayleigh (bluish) under a photochemical haze (yellow-brown on a gas giant, nearly white on an ice giant), both thinning by the giant's scale height. The palette's haze color sets half the scattered hue (`giant-scale.js AP.paletteK`). From the cloud tops you see a few hundred km (the haze thinner than Jupiter's real optical depth of ~1, for that); the horizon washes out flat; the decks' fine detail fades into soft bands past 70 to 240 km. Card only; the processor keeps its air.
- **Rings seen from inside are dimmed and reddened by the air's optical depth by color, opaque by their slant, and cast their shadow on the decks, the air and hulls**, from the ring pass's own profile (the C, B and A rings and the gaps as rings.js has them). Card only.

## 2026-12-29: the giant air's realism re-tune (docs/giant-scale/retune/)

- **The light under the decks follows the clouds' optical depth** (owner: a realism re-tune), not a fixed quarter of the star's: the two-stream transmission of a thick, nearly conservative, forward-scattering cloud (g 0.85, albedo 0.995), from the main deck's column and the rest's over the point (about 0.31 of the star's light between Mavis's decks). The photochemical haze lives over the tops only: none under the main deck's base. Card only.
- **The rings' shadow is softened and filled by physics, not a floor:** spread by the star's disc, the cloud's sideways reach (25 km) and the sky's (120 km), and filled by the ring's own diffuse light (its particles' albedo times their forward share). Deep under a dense ring it stays a dark band, as Saturn's B ring's shadow is.
- **The over pass's upsample between the rays follows edges** (a structure tensor over the sixteen rays round a pixel, where the four round it differ by 10 levels); flat and textured air keeps the bilinear read. No jitter and no history: one frame, zero readbacks. `post.giantEdge: false` turns it off.
- **The haze's glare toward a low star rolls off toward white** from 200 levels, its hue kept, instead of clipping; the aerial perspective runs on behind where a ray is half hidden, the light there hidden by the march's own cloud.
- **Lightning lights the whole cloud bank** (owner, 2026-12-29): a bolt's light in the cloud is not clamped and not dimmed by day; it diffuses through the deck as 1 / r over a deck's depth (the lampshade), in the cloud's white. The storm cells' and random flickers' glow stays modest. `gpu-air.js BOLT_GLOW`.
- **The palettes stay out of it** (owner): `AP.paletteK`, the haze's albedos and the giants' authored colors are unchanged; the owner handles Mavis's and the ice giant's palettes later.


## 2026-12-30: fence posts inside a giant's air (docs/air-ticks/)

- **The gravity drive's distance ticks come back inside a giant's air, reading meters and kilometers** (owner, 2026-12-30). They use the same tunnel, orange and fades. The spacing is 100 m, 1 km, 10 km or 100 km, picked for about 2 posts a second and crossfaded smoothly. Every fifth post is labeled with the distance run, on the left. In the air the gravity drive's light-second ticks give way to them.
- **The posts measure distance through the air:** velocity in the giant's turning frame minus the wind there, along the nose. Clouds drift with the wind, so drifting with it moves no posts, and the giant's spin adds nothing.
- **A height ladder on the right** (owner: wanted, not just optional). Ticks every 500 m, 2.5 km or 10 km, picked by the smoothed vertical speed through the air like the posts' spacing, with the scale zooming smoothly. Every second tick is labeled over the 1-bar level. It has the decks' tops and bases from `giant-scale.js deckPressures` as named lines. It sits above the nose's line (below it where the nose sits high) to stay clear of the pitch ladder's caret, and steps aside while the Redline panel is up in its place.
- **A setting in the ship's FUNCTIONS panel:** posts and height (the default), posts only, or off. It is not on the VIDEO screen, whose rows are full.

## 2026-12-30: the launch's time (docs/engine/startup-perf.md)

- **Generated worlds are made off the launch's way, never changed:** the Milky Way's density map is baked in a worker while the modules load (the same function, the same bytes; the main
  thread bakes it as before when the worker's map is not there), the flight's sky is made in idle time behind the loading screen and the menu (`sky.js skyLater`: any read
  finishes it at once, so nothing ever sees a part-made sky), the loading screen's station gets its empty sky directly. No world cache on disk was needed for these.
- **The desktop shell keeps V8's code cache for `app://`** and serves the game's files itself (`fs.promises.readFile`, its own type table), not through `net.fetch`.
- **The web's service worker is registered once the game is up**, not on the way to the menu (`?swnow` registers it at once).
- **A returning player's catch-up stays as it is for now:** the time away is simulated tick by tick before the menu (about 1 s a day away here); running it in a worker
  beside the card's warm-up, or not waiting for it in the game, is the owner's call (TODO, Waiting).
## 2026-12-30: single-frame hitches in normal play (docs/engine/hitches.md)

- **Saves are written between frames:** the autosave and the event saves are written in an idle period (`src/persist/write-behind.js`), the newest per key,
  within 1.5 s. Reads and exports flush first, a cleared or replaced game drops what is waiting, and leaving the page writes at once.
- **Work made ahead is sliced by time, about 1 ms a slice,** not by a fixed count of rows or parts: the moons' look textures, the traffic's built hulls.
- **Sound buffers (noises, rooms) are made once an audio context and shared.**
- **A score's reverb is still built when it is first wanted** (50 to 150 ms here, mostly the browser's own ConvolverNode setup). Building every score ahead
  would hold about 50 to 75 MB of rooms: left for the owner to decide.

## 2026-12-30: the ripples on the giants in gravity cruise (docs/ripples/README.md)

- **No noise's size follows the pixel on the card.** A detail too fine for the pixel fades out by octaves fixed on the world, or is crossfaded between two of them (a continuous
  level of detail, `src/flight/giant-lod.js lodNoise`); a lattice stretched to the pixel's km slides over the world as the distance changes (the giants' rings). New shaders
  follow this; `tests/giant-lod.test.mjs` guards the giant's.
- **The giants' streaks are filtered over each pixel on the card** (their value and slope the mean over the pixel's footprint along the streamline label), not sampled once.
- **The processor's giant keeps its picture** (`giantflow.js`: its `la1` and its one-sample streaks): the card leads. Giving it `lodNoise` is the owner's call.
## 2026-12-30: frame time on foot (docs/engine/walk-perf.md)

- **On foot with the GPU renderer on, the card ends the walked picture whether or not a flight frame is drawn** (`src/walk/walk-card.js`): with no glass in view, the card draws the
  interior alone (the helm's interior pass, `interior-gl.js`) and runs the picture's effects (bloom, FXAA, sharpening, the trail, the palette) itself, in the processor's order with its
  options; where the processor drew the picture anyway (a fight, the ductwork) it is sent up once and the card ends it. The film look reads the card's texture. The processor path
  keeps what it draws (`?walkcard=0`, no card, a failure, SSAA, a processor canvas).
- **The card's interior pass takes tri()'s pixels and texels to the precision of doubles where it matters:** each triangle's weights and 1/z, u/z, v/z are planes about a point on the
  screen, worked out on the processor; the depth is 1/z itself (by GREATER), not 1 - 1/z.
- **A texture refilled in place bumps its `rev`** (the live back walls): the card's atlas sends it into its own slot and hashes a small one again; a new object each redraw is not
  made for a picture redrawn every frame or two.

## 2026-12-31: frame time on foot, round 2 (docs/engine/walk-perf.md "Round 2")

- **A fight is drawn by the card on foot** (`render.js fxPrims`, `raster.js plotFx`, `interior-gl.js` fx): its flashes are primitives the processor plots exactly as before and the
  card draws after the interior's triangles against their depth (plotFx's 1e-4), writing neither depth nor 1/z; the gun in your hand is a hook of its own (`walk.hooks.picture`), its
  rectangles drawn by the card over the interior's end, before the picture's effects. Anything the card cannot tell exactly: the processor's way, as before.
- **The ductwork records its triangles** like any room's: on the card alone, black behind it.
- **The card's interior depth drops its lowest 7 mantissa bits** (2^-16 of 1/z): faces in exactly one plane tie and the first drawn keeps the pixel, tri()'s rule; the processor's
  own choice there is rounding noise. The game's smallest offset (4 mm) still tells out to 270 m.
- **The feeds' figures are kept by what they draw** (`textures.js spriteKey`: their drawing calls written down by a stand-in canvas): the same texture object while the picture is the
  same. Walkers' strides are drawn as before (a new picture nearly every frame).
- **Docked at a station, the concourse is made ahead in idle moments** (`onfoot.js concoursePrefetch`): its layout, world and view, then its rooms' plating and its people's
  figures; the step down the gangway finds it made. The live back walls stay the frame's.
- **Views with glass need nothing new:** round 1's cover path already has the card draw the interior inside the flight's frame over the view outside (`card: true` in every glass view).
- `?walkcard=0` / `--off` turns all of this off with round 1's card end: the processor's picture and the old arrival, the "before".

## 2026-12-31: lamps behind hulls, and the starbursts (docs/lamp-occlusion/README.md)

- **A lamp's halo is laid only as much as the lamp's own point is seen** (`gpu-fx.js HALO_OCC`, `haloSeen`; the card's `DISC_VS`): the frame's depth at the lamp's pixel, a 3 x 3 tent of taps
  a game pixel apart, a margin of 0.4 m + its half width + 1.5 game pixels' footprint, fading over twice that. In the vertex shader: no pass, no readback. The processor's own halo loop
  uses the same test (exact and cheap); where it only records for the card, nothing changes.
- **The survey ship throws no halos** (`render.js modelMeshOf`: it fell through to the marker's mesh, whose green beacon floated 15 m over the ship). Nav lights on it are a model change.
- **On the float frame the card's particle discs saturate at white** (a screen blend, `GLOW_HDR`), as the byte frame's sum is clamped there. Stacked glows (a thruster's stream, a halo
  over its own lamp, rows of far lamps) no longer pass white, so the glare's glow and cross come only from light that is really over white: the star first, a near beacon's face a little.
  The glare's own numbers (`hdr-look.js`) are unchanged; the byte frame and the processor are as they were.

## 2026-12-31: the hull's voice, the GC label, finding the storms (docs/storm-finder/README.md)

- **The hull's sounds are set against the engines by measurement**: `tools/hull-voice-levels.mjs` renders the flight bed and each sound and reports their loudness against it;
  `HULL_GAIN` in `flightsound.js` comes from it (a creak about 4 LU under the engines at the cloud tops, level with them past the rating). A sound added to the flight is measured the same way.
- **On screen the drive is GC, gravity cruise**. The code's names and the saves' keys keep `sc` (`ship.drive`, `sconly`, mode `'gravity'`).
- **The system map draws a giant from the flight's own field at the game's clock**, not its texture (`giant-mapface.js`). What the map shows of the weather is what the flight
  has. A world whose look paints storms the weather doesn't have keeps them in its texture (the flight's face and the processor's still read it for the band colors).
- **A storm is a target** (`storm:<body>:storm|great`, `storm-finder.js`), resolved from the weather at the moment it is read. A great storm's target is its eyewall, where its lightning
  is, not its calm eye.


## 2026-12-31: color grading by place and mood, and auto exposure (docs/color-grade/README.md)

- **One grade pass, parametric, after the tone curve and before the palette** (`grade.js`, `compose-gl.js FS.grade`): white balance, contrast, a shadow tint, lift/gamma/gain by
  channel, saturation; no 3D lookup tables (a dozen numbers a frame blend exactly and cost no uploads). Every step keeps black black. Neutral is no pass (OFF the same to the byte).
- **The grades are data per context and laid in layers**: space under all, then the night side, a sunset, a giant's air (by depth), the water (by depth), an interior on foot
  (by the walk's place), the jump; the combat alert added at half weight over whatever holds. Eased over 1.2 s. At the helm the ship's interior grade is not used.
- **COLOR GRADING (OFF / SUBTLE / FULL) and AUTO EXPOSURE (OFF / ON) are GRAPHICS rows**, FULL and ON in every preset and by default; AUTO EXPOSURE needs TONE MAPPING FILMIC.
- **The eye's meter is a downsample chain to 1 x 1** counting every pixel (80 x 45 blocks, at most 16 x 9, the eye), not sparse samples.
- **The eye adapts to the light, not only to the picture**: a light key per place (1 sunlight and space, 0.12 interiors on foot and a station's hangar, dimmer at night, under
  water and deep in a giant), because the art draws a lit hall and a sunlit plain at one brightness (measured L 0.139 and 0.101). The exposure taken is the light now against
  the light adapted to (power 0.6, 0.3 to 2.5): 1 when settled, so the game's look is kept and only changes of light show (a dazzle that settles in about a second, a dark
  that opens over a few). Frozen where little is lit, so space stays black.
- **Where the walk's cover or a byte frame ends the picture, the grade pass carries the exposure** (metered on the finished picture). The aft camera's frames leave the eye alone.
## 2026-12-31: the card frame's architecture (docs/engine/gpu-frame-map.md)

- **One state cache on each WebGL context** (`src/render/gpu/state-cache.js`, put on in `context.js` and `mapgl.js`): passes keep setting the state they need without knowing what came
  before, and the cache drops the calls that change nothing. A new pass need not track state itself. The active texture unit is sent only when something depends on it (a bind that
  goes through, a texture upload or parameter, a query). Code that changes GL state behind the context object (another object for the same context) must call `dropShadow(gl)`.
- **A texture unit let go (`bindTexture(t, null)`) is held until something could see it**, and dropped when the unit is bound again first. Passes go on letting their inputs go after
  each draw (the guard against sampling what a pass draws into); the cache makes that free.
- **In a frame's chain, `begin` copies only where the two slots differ** (`GpuFrame.dirty`), and the whole picture whenever that is not certain: after a full pass, a pass that touched
  the scissor, a slot made newest by hand (`F.cur = ...`), an upload of everything. A pass that draws outside its scissor box must touch the scissor to do it (all do today), or call
  `begin` with `full`.
- **Every frame-architecture change has a switch in `ENGINE`** (`state-cache.js`: cache, unbind, boxes, streams), on by default, so `tools/gpu-frame-audit.mjs --ab` compares the
  pictures byte for byte in one page. A change that alters a byte of the picture is a bug in this layer.
- **No uniform buffer, no pass merging, no narrower targets for now**: measured (83 to 134 uniform calls a frame; the post's passes read the neighbors of the one before; the targets'
  formats are the float frame's and the processor's own) and left as they are. The real card's per-pass GPU times (`--realgpu`) decide what comes next.
## 2026-12-31: sky light on ships, stations and models (docs/skylight/README.md)

- **The hulls are lit by the game's own drawn surroundings**, never a photo sky: stars and band, the worlds' disks (lit and night sides, their air's rim), a world's ring, the air you are in,
  drawn into a 32 px cube on the card a few times a second (`gpu-skylight.js`), with SH9 for the diffuse light and four blurred levels for the reflections. No readbacks. The star's light stays the hulls' direct light.
- **With it on, deep space is dark on a shadowed side**: the flat ambient in space is `SKY.amb` 0.03 instead of 0.14 (realism). Hangar, cockpit and drum interiors keep their own lights. In a giant's air the air's per-pixel light stays the diffuse light.
- **Planetshine keeps the diffuse light of the worlds it picks**. The cube marks their share and the SH projection leaves it out, so nothing is counted twice. Both use the same colors (`planetshine.js albedoAt`).
- **The SKY LIGHT row**: OFF / LOW (diffuse) / HIGH (with reflections). LOW and MEDIUM presets take LOW, HIGH and ULTRA take HIGH.
- **A `.glb` material's roughness and metalness reach the shader** (record texel 10). Other faces take a roughness by kind (hull 0.75, built 0.6, station 0.7, glass 0.06).


## 2026-12-31: temporal anti-aliasing and temporal upscaling (docs/taa/README.md)

- **The jitter is a turn of the camera, not a shift of each pass's projection**: every pass, the card's and the processor's, is jittered alike with nothing
  changed in any of them, and the resolve undoes the turn exactly (a homography). A new pass needs nothing to take part.
- **Motion from depth plus up to 16 rigid spheres** (the models by their frames, the cockpit by the craft's, stations by their spin, the near worlds by
  their spin and orbit), written P' = P + E P + t from doubles; no velocity buffer in any pass. Particles, the sea's waves, flora's sway and the herds
  rely on the clip box.
- **TAA at 1X is the still mode** (no jitter, no resampling, no sharpening): the pixel look stays. No preset sets TAA; the presets are as they were.
- **The upscale is a RENDER SCALE choice** for each offered scale over 1X (half the scale, to a half step); the scales past 2X stay disabled (owner,
  2026-12-22), and appear with their FROM choices when `SCALE_MAX_ENABLED` is raised.
- **Flight views only**: walking (the interior is a screen-space cover with no depth), an upscale draws at its output scale and TAA falls back to FXAA.
- *Source: Claude, built on SwiftShader; numbers and look for the owner to judge on the RTX.*

## 2026-12-31: the card's memory and compressed textures (docs/engine/memory.md)

- **The card's memory is budgeted per category from an estimate of the card's size** (`src/render/gpu/residency.js`): WebGL does not report it, so the renderer's name is
  looked up in a table of common cards, else 2 GB; the setting `space-wanderer.vramMb` (or `?vram=`) overrides. The game takes 60% of it. Under budget nothing is evicted, and
  nothing used in the last 300 frames ever is, so the picture does not change; an evicted resource comes back through the upload queue when next wanted.
- **The models' atlas is no longer the whole 8192 square from the start**: it grows on the card as its shelves fill (a copy on the card, no readback). Rejected: a free-list
  atlas that lets textures go (the shelves' places are baked into the meshes' records; growing is enough while the station's atlases are the big ones).
- **Palette-baked model atlases go to the card as indices and a palette** (lossless: the same bytes for a quarter of the memory), not BC7. **BC7 (our own encoder, checked
  against the card's decoder) is for textures with more than 256 colors**: Blender exports and the `.glb` loader's textures; a flat block is exact, the rest within a few
  levels (47 to 51 dB on the drum's atlases). Only UNORM formats: the game's colors are sRGB bytes read as they are.
- **Basis Universal is not built in**: its transcoder is Apache-2.0 and could go in a worker, but its encoder could not be run to make a test file, and an untested
  transcoder was not shipped. A Basis file is refused with a message, as Draco is. BC7 needs no transcoder on desktop cards (every one since about 2012, and SwiftShader).
## 2026-12-31: the giants' storms as real storms (docs/giant-storms/README.md)

- **A giant's storm is an oval the bands flow round, not a swirl on top** (the owner: the great storm "looks like a swirl that was just overlaid"). The card reads the bands'
  label at the far-field streamline through each point (the flow past an obstacle), colors the storm by its kind from its own band's colors (a red oval, a white oval, a dark spot,
  a cyclone's folded region), gives it a turbulent wake on its strongest-sheared flank and convective puffs, and lights it as the bands. Spiral arms are for rocky worlds' hurricanes
  (and a giant's polar cyclone clusters, not drawn yet). `src/flight/giant-storm.js`.
- **Card only**: the processor's giant keeps its wall, eye and arms. The system map's giants are painted with the card's storms (the float64 twin) whichever renderer flies.
- **The weather is unchanged**: the storms' places, sizes and winds, the great storm's eye and bands in the air's settings and its lightning stay `greatstorm.js`'s, so the map's
  ring, the lightning and the targets sit on the drawn storm. Turning the great storm's weather into an anticyclone too is left to the owner.
- **A painted storm keeps its paint** (Jupiter's red spot), **except a dark spot**, which is a hole in the deck and is drawn over the paint.

## 2027-01-02: the effects and the far ships in a giant's air (docs/air-occlusion/README.md)

- **In a giant's air the card's effects go in after the air's pass, not before it.** The beams, the plumes' discs, the lamps' halos and the trails are dimmed by the air between each
  and the eye, at each fragment's own distance. They were laid in first and fogged by whatever stood behind them, which painted them out over the giant's disk and in deep cloud.
- **The air's fog map is the one source for that fog**: the march's records and the clear air's aerial perspective, asked once a frame per ray at 12 log-spaced distances
  (`gpu-air.js FOG`), combined as the air's pass combines them. An effect that covers what is behind it (a beam, the trails' smoke) also gets back the air's light before it; added
  light is only dimmed. The single reach and color the trails had is kept only where there is no map.
- **A streak of a ship in gravitational cruise is seen through the air** by the same ray the star's glare and the flashes take (`A.through`).
- The processor's frame is unchanged (card only, per the owner's direction). `SpaceRenderer.oldAirFx` is the old order, for before and after pictures.
- **On the card, what the air lets through to a far thing is read from the card's own air, never from a ray the processor marches.** The streaks of ships in gravitational cruise, the flashes and
  the star's glare carry their distance, and the card's shaders dim each pixel by the fog map. The processor's one ray (`airProbe`) is its own air: in Mavis 1102's great storm it let 0.82 through to
  a ship 300 km off where the card's air let 0.15, and the streak and its starburst sat on the decks (the owner's report). The processor's ray is kept only for what is still drawn on a canvas, and for
  the processor's own frame. `SpaceRenderer.oldGcAir` is the old way, for before and after pictures.
- **The fog map reaches past the end of every ray's way through a giant's air** (40,000 km, 14 distances): a grazing ray in Mavis's air runs about 26,000 km.

## 2027-01-02: the gravity drive seen engaging (docs/gc-fx/README.md)

- **GC is a field drive: it engages by handing over from thrust to the field.** The charge spools the engines up and builds a faint field shell on the hull. At the engage the
  nozzles flash and the engines cut: the plumes go out in under half a second, the nozzles cool from white-blue to a dull red over a few seconds, and the trail is left behind. The
  field flares, then shows as a faint steady shimmer for the whole cruise. Dropping out, the field collapses in a ripple nose to tail and the engines relight in a few stutters. In
  GC a ship's nozzles are dark (they were drawn at full thrust before). NPC traffic does the same.
- **One state machine for the picture and the sound** (`src/flight/gc-fx.js`): the card's plumes, nozzles, hull and the flight's audio read the same clocks. The processor keeps
  what it drew before.
- **The effect's tier is the preset's BLOOM**, with no setting of its own: LOW keeps the engines' part and drops the field shell and the ripple.
- **The model instance record is 13 texels** (texel 12: the field, the ripple, the nozzles' heat, the hull's length).
## 2027-01-02: the giants' storms as lives (docs/storm-life/README.md)

- **Storms form where the physics lets them, chance picks among that** (the owner: "naturally form the storms or ... rng?"): birth rates by latitude from the band shear (anticyclones
  in the anticyclonic shear, cyclones in the cyclonic, none at the equator), the water deck's moist convection (the outbreaks, the lightning) and the giant's internal heat.
  `src/flight/storm-life.js`.
- **Each storm lives**: born an outbreak (bright, a lightning hotspot), grows, drifts with its band, may merge, fades back into the band and dies. **Lifetimes are a twelfth of the
  real ones** (a small oval 3-10 game days, a medium one 20-80, an ice giant's dark spot 60-200; Saturn's great white storm every game year), so weeks of play see change.
- **A function of mission time, never stepped**: epochs and cells with their own seeds, each life a closed form, mergers settled by mutual earliest meeting (local, so any chunk
  and any jump give the same storms). At most 12 lifecycle storms at once.
- **Painted storms are permanent landmarks, the painting the base**: Mavis 1102's white spot and great storm, Jupiter's Great Red Spot, Saturn's polar storm, the ice giant's and
  Uranus's spots. Neptune's Great Dark Spot and a generated giant's storm cycle (`storm.life: 'cycle'`). A great storm is permanent. A look can thin its storms (`life.rate`).
- **Card only for the look**: the card's frame (`FR.card`) carries the lives; the processor's giant keeps its field's seeded ovals. The weather (air, lightning, storm finder) is
  shared, so both renderers' air and lightning follow the lives.

- **One color output a program on Direct3D 11** (*Claude, 2027-01-02, the owner approved restructuring the outputs; `docs/engine/d3d-outputs.md`*). Where the loop rule is Direct3D, a frame pass's program writes one RGBA32UI texel (the color as half floats and as bytes, the depth's float bits) into a target beside the frame's own depth buffer, and two one-output programs unpack it into the slot; a depth-alone draw and the sea's nodes use one-output halves. Not `gl_FragDepth` into a depth texture: the passes' own depth tests (the sea's mesh and far triangle, the models' sorting) and the early depth test stay as they were. The OpenGL backend and every other card draw both targets as before (`?outpack=1/0` forces it). Programs with more outputs than fit (the air's march) are drawn once in the warm-up instead.
- **No state query that waits in a pass's per-frame path** (*Claude, 2027-01-02, `docs/engine/d3d-outputs.md` "The frame cost"*). The packing cost 3 to 5 ms a frame on the owner's card because `packBegin`/`packEnd` asked `getParameter(COLOR_WRITEMASK)` and `getParameter(SCISSOR_BOX)`, which Chrome answers from the GPU process after everything queued (about 0.1 ms each, idle): they read the state cache's shadow now (`state-cache.js shadowState`). The packing stays (it keeps the loading screen's and the hitches' win); dropping it in play for a loading-screen warm-up of each layout was weighed and not taken (it puts the sea's second builds, 10 to 13 s each on the card, back on the GPU thread one after another). New per-frame code saves and restores state through the shadow, not `getParameter`; `tools/d3d-pack-cost.mjs` lists any call that waits, with its line.
