# To do

What's left to build, gathered in one place. Ticked items are done and kept for a while so the list shows what moved.
Newest requests near the top of each section. (Finished work is written up in `docs/ideas.md` and the README.)
Items tagged *(done, untested)* are built and waiting for you to try; once tried they lose the tag (or come back
open with what's wrong).

## Next up
- **From Grok's and Codex's reviews (2026-12-22), in order** (details in `claude_review/Space-Wanderer_Claude_Reply_to_Grok_and_Codex_2026-12-22.md`):
  1. transition banners, an always-on mode indicator and a glide "steer to mark" cue;
  2. the CAB HUD row, 1x scanlines, a flight HUD readability audit and controller glyphs;
  3. a real-card drive-out profile, then the sky as a card pass, record reuse and cloud-shade caching;
  4. an RGBA16F frame, then clustered lights, then shadows;
  5. `docs/terrain/contract.md` before stages 3 and 4;
  6. per-ship presentation metadata;
  7. Continuum's state contract.
- **Cockpit HUD styles per ship (owner, 2026-12-22):** if the Beetle's hologram dash works, use it as one of several cockpit HUD designs. Some ships get physical panel readouts (screens in the dash), others hologram panels, others their own designs. Each ship type declares its style and its blocks' placement, from the same HUD data, so the content is shared and only the presentation differs.
- **Visual target: Alien Isolation's fidelity, at our pixel resolution (owner, 2026-12-22).** Taking principles only:
  - heavy local lighting with real shadows;
  - volumetric haze and light shafts;
  - steam, smoke and dust particles;
  - flickering and failing lights;
  - CRT-style screens with scanlines and bloom;
  - film grain and chromatic aberration (already in);
  - lens flares and bloom on lights;
  - industrial retro-futurist detail in interiors;
  - filmic tone mapping.

  The lighting track is the backbone. Next steps after it:
  - volumetric fog and lights per room;
  - shadowed local lights;
  - screen-space AO;
  - particle steam and dust;
  - CRT screen material for in-world displays;
  - a render scale of 2x so detail reads.
- **Lighting track (owner, 2026-12-22): in-game lighting like the Blender renders of the Beetle (cab by day and night, the cabin, the cargo ramp at night), then better.** Steps in order; each is card-only (the processor's path stays as it is):
  - [x] **1. Filmic tone mapping before the palette and dither** *(done, untested by the owner: `tests/tone-mapping.test.mjs`, `docs/lighting/README.md`)*: a TONE MAPPING setting (off / filmic, filmic by default, in every preset), one pass of the GPU frame (`FS.tone` in `src/render/gpu/compose-gl.js`, the numbers in `src/render/tone.js`). The frame is RGBA8 today, so the curve can only roll off what is already near white and take bright colors toward white; the shadows and middle are left as drawn. **Open:** a float (RGBA16F) frame, so lights brighter than 1 reach the curve (needed by step 3).
  - [x] **2. Baked lighting for the Trailglass Beetle** *(done, untested by the owner: `tests/beetle-bake.test.mjs`)*: `tools/blender/bake_beetle_light.py` bakes ambient occlusion, the lamps' "lights on" bounce and a daylight sky bounce with Cycles, per corner, for the model's four levels; `tools/beetle-bake.mjs` packs it into `src/vehicles/data/trailglass-beetle-bake.js`; the card multiplies the occlusion in and adds the bounce by the lamp switches and daylight. A BAKED LIGHTING setting turns it off. **Open:** the posed doors and steps and the rolling wheels carry no bake while they are away from rest (or, for a wheel, a static one); big flat panels only have a ramp between their corners (a lightmap would give a pool of light: the second UV set asked of the Blender session in `docs/briefs/lighting-blender.md`).
  - [ ] **3. Clustered small lights from the models' light slots, and emissive strips lighting what is near them.** The game collects each model's named light slots (`lights` in `layout.json`) and its emissive paints flagged `light` into a short list near the camera, and lights each surface from the nearest few. Needs the float frame of step 1's open item.
  - [ ] **4. Shadow maps for a few key lights** (the searchlights, the headlamps, the hangar's floods, the lamp posts): the lights marked `shadow`.
  - [ ] **5. The same treatment for the survey bridge, the stations and the hangar:** the bake script generalized from the Beetle (its model-specific parts are the scene's ground, the switch gating and the level names), the lightmap (second UV set) for big flat areas.
  - The Blender session's brief for all of it: `docs/briefs/lighting-blender.md`.
- **Music: Claude writes and maintains the game's scores, in place of Codex (owner, 2026-12-22).** Not a mood-and-instrument generator that turns out similar pieces. Instead, a score editor where the owner and Claude see the music and keep working on each score by hand:
  - *The tool (dev page):* every score in the game in one list (today's `src/audio/*-score.js`, `improved/*-v2.js`, the arrangements, `dev/scores.json`, `data/score-presets.json`). Each score is shown as a piano roll or tracker per voice: notes, chords, drums, sections and loops, tempo and key, the instruments with their synth settings. It plays through the game's own synth (`src/audio/synth.js`, `mix.js`) with play/loop/solo/mute per voice. Notes and sections can be edited by hand. It saves back to one readable score format the game loads, diff-friendly so changes can be reviewed and committed.
  - *Moods and stems:* scores keep the music director's situations (exploring, combat, stations, mining, planets, giants, and so on) and their intensity layers. The tool can preview the transitions between them.
  - *Then:* a pass over every existing score: keep what works, rewrite what doesn't, and more variety per situation, written rather than generated.
  - `dev/score-generator.html` and `src/audio/generator/` stay as a sketching aid only.
- **Ship sounds (owner, 2026-12-22):** a pass on the ships' sounds, using principles from favorite games but nothing copied: engine hum and throttle, thrusters, boost, gravity drive spool and engage, warp drive charge, jump and exit, the drop out of gravitational cruise, landing gear, docking clamps, hull stress, alarms, the cockpit's ambient. The owner will name the sounds and moments to start with.
- **Rover driving runs at about 30 fps on the owner's RTX** (golden run, `docs/golden/README.md`): drive-out has a 32.6 ms median and 564 of 1189 frames over 33 ms; parked on the ground is 22–25 ms. Profile drive-out on the card. Suspects are near-ground processor work (ground rings, statics, records) and the Beetle's draw. Also prepare the Beetle ahead so deploy's 475 ms first frame goes away.
  - **Done 2026-12-21 (perf job, `docs/perf/rover-drive/README.md`, `tests/rover-drive-perf.test.mjs`):** drive-out profiled with `tools/golden-run.mjs --step drive-out --profile`; the Beetle's moving parts posed by the card, far water's waves worked out less often, the aft camera adaptive, the close-detail cells kept, the sky cheaper and cached, the ground's records held for a still eye, the Beetle made ready ahead of its deploy (`src/flight/beetle-warm.js`), the music's room made quickly. *(done, untested on the owner's card: rerun `node tools/golden-run.mjs --realgpu --renderer gpu --step drive-out --profile out.cpuprofile`, then `node tools/profile-summary.mjs out.cpuprofile --frame-only --game`.)*
  - **Left (ranked by the profile, in the README):** the sky's gradient is still a processor loop over every pixel (a card pass would take it: the frame's color is then the card's from its first pass); the ground's frame records (`gpu-ground.js frameRecords`) for the nearest rings, which change every frame (port the tile choice and facing to the vertex shader); the coarse cloud-shade field (`gpu-clouds.js cloudShadeField`, 1,400 sun-ray taps a frame where the card's own shade texture is not on); the aft camera is still a second world render by the processor when it is drawn (draw it on the card, or smaller); the rocks' and plants' notes a frame (`render.js detail`, `gpu-ground.js packPlant`: 1,300 a frame); the game's own step (about 3 ms), the HUD (1.5 ms). The first gravitational-cruise frame: its music score and a first-draw shader build are what the profile here shows; the card's own first-draw costs (driver shader builds) are only on the card.
- **Continuum travel (owner, 2026-12-21): seamless jumps, no loading screen.**
  - *The jump as a live trip:* the jump plays from the cockpit. Stars stream past, and the sky's stars move to where they sit seen from the destination, interpolated along the jump, while the next system loads behind it (systems are still built per system, `prepTick`-style). Arrival blends into the new system with no cut.
  - *Gravity drive between near systems:* the in-system drive can carry the ship across to a close enough neighbor, with the target system loading in as you near it. Choose the range limit so a trip stays under a few minutes.
- [x] **Rename the drives (owner, 2026-12-21), to set the game further apart from Elite.** *(done, tested: `tests/rename-drives.test.mjs`)*
  - Supercruise becomes the **gravity drive**, and the travel itself is **gravitational cruise**. The frame shift drive (FSD) becomes the **warp drive**, with the warp core as its module. Hyperjump, jump and jump range stay. HUD lines: "Gravity Drive Engaged" and "Disengage Gravity Drives". See `docs/DECISIONS.md`.
  - This touches code identifiers, the HUD, binds, the docs and the README. About 280 "supercruise" and 90 "FSD" mentions.
  - The flight mode string `'supercruise'` is in saves, so it needs a save migration: keep reading the old value and write the new one, with a test.
  - Elite bind-file import keeps mapping Elite's own action names to our new ones.
- **Unified terrain, stage 2: Blender materials (owner, 2026-12-21).** Seamless material swatches baked in Blender: albedo, normal, height and roughness, about 512–1024 px. Regolith, rock, basalt, cooled and glowing lava, grass, dry grass, soot, dirt, sand, mud, snow, ice. All go in one texture array. The terrain shader blends them by slope, altitude, latitude, biome and moisture, with height-based blending, triplanar mapping on cliffs, and anti-tiling (two or three scales, random offset and rotation, under the planet's large-scale color).
  - *Generated, not stored (owner, 2026-12-21):* the materials are built procedurally in Blender (noise, Voronoi, wave, color ramps, mixes, bump), and `tools/blender/mat2glsl` converts each material's node tree to GLSL. The game bakes them into the texture array on the graphics card at load, a few milliseconds, then caches them. To update a material, edit it in Blender and rerun the converter. Converted nodes are checked against Blender's own bake (pixel difference within tolerance). Materials that need painted or photo input stay as compressed images (KTX2, 512²). Defaults: 512², compressed format, materials shared and tinted per world.
- **Unified terrain, stage 4: weather on the ground (owner, 2026-12-22), after stage 3.** All driven by the planet's weather field, the same one that moves the clouds and the wind in the trees:
  - rain and snow falling around the camera, with wind-driven sheets;
  - rain streaks and drops on the Beetle's windshield and the cockpit glass;
  - wet-surface looks while it rains, drying afterward, and puddle ripples;
  - snow building up on surfaces;
  - rivers that flow as water, not just valleys;
  - storm sea states with foam and spray;
  - splash and impact flipbooks;
  - lightning shapes.

  Procedural looks come from Blender shader nodes through the stage 2 converter (`tools/blender/mat2glsl`). Blender's ocean modifier, the same FFT method as `sea-fft.js`, is used to design the sea states. Everything moving runs live in the game's shaders and particles.
- **Unified terrain, stage 3: world scatter and craters (owner, 2026-12-21).** Today's trees are too simple and the rocks are pyramids.
  - *Asset library from Blender:* several tree species per biome; bushes and grass clumps; rocks from pebbles to boulders; outcrops and cliff chunks; per-planet looks (alien flora, ice spires, lava rock). Each gets LODs chosen by size on screen, with dithered crossfade, plus a baked impostor (billboards seen from several angles) for far away.
  - *Generated, not stored (owner, 2026-12-21):* trees, rocks and outcrops come from generators in the game, with Blender as the place to design and preview them. Each species or rock type is a parameter set authored in Blender, exported to JSON by a converter, and run by the same generator code in Blender (Python) and the game (JS), checked against each other.
    - *Rocks:* a base shape displaced in the vertex shader by noise and Voronoi cuts seeded per instance, so every rock is unique and nothing is stored.
    - *Trees:* a branching generator (space colonization or L-system) builds a pool of meshes per species from seeds, in the background like `prepTick`, cached. Per-instance shader variation on top (bend, lean, crown squash, branch sway, leaf color jitter) keeps instancing fast while making every tree look different.
    - *Generated LODs and impostors:* lower detail levels and impostors are generated the same way.
  - *Wind (owner, 2026-12-21):* foliage and grass move with the world's wind field (the weather's direction and strength), all in the vertex shader. Trees: trunk sway, branch bend, and leaf flutter with per-branch phase, so the windward side and the lee side move differently. Gusts travel across the landscape as waves, so a gust visibly sweeps through a stand of trees. Grass: dense instanced blades or clumps near the eye, bent by the same traveling gusts, so wind visibly rolls across a field. It fades into the ground material's own animated shading farther out.
  - *Placement:* GPU instancing, placed deterministically from the world seed per ground cell, so the same spot always has the same tree. Each instance gets a random yaw and a scale of about 0.6–1.4. Trees stay near upright with a few degrees of lean. Rocks and outcrops tilt with the slope and sink partly into the ground. Density and species come from biome, slope, altitude and moisture, with clustering, not uniform sprinkling. Boulders big enough to matter also go into JS collision for the rover.
  - *Craters:* Blender-baked crater sets (bowl and rim height, normal, albedo), applied by the terrain shader as decals from the world's crater list. Semi-transparent overlays (ejecta rays, darkened or brightened rims, impact melt, dust) blend over the base material, at varying size and rotation so no two match.
- **Pinned (owner, 2026-12-21): LOD switching is too visible (the racers).** Keep LODs for performance, but choose them by size on screen instead of distance. Switch only when lod0 and lod1 differ by under about half a pixel at the current render scale, which at 320x180 means much farther out. Add a middle LOD (about 40% of lod0) so no step is big, and use the dithered crossfade per `docs/DECISIONS.md`'s LOD rule.
- **Survey ship remodel (waiting on the owner's concept and Blender model):** the Beetle boards by driving under the ship to a belly lift or up a ramp into a bay. Needs ground clearance or a ramp sized for the Beetle (8.3 x 4.05 x ~4 m); today the belly sits about 3.3 m above the ground at the rover bay. Brief for Gemini: `docs/briefs/survey-ship-gemini.md`. See `docs/DECISIONS.md`.
- [ ] **Unified planet terrain, stage 2** *(stage 1 done 2026-12-21, untested on a real card: `?terrain=unified`, `docs/terrain/unified/README.md`)*: Blender-baked material swatches in a texture array blended by slope, altitude and biome, triplanar cliffs and anti-tiling, into the `surface()` function of `gpu-terrain-glsl.js`; then (stage 3) instanced scatter (trees, rocks, outcrops with random yaw, scale and lean, impostors) and crater decals. Left from stage 1: the ball's cloud sheet over the surface below 400 km, collision/cities/rivers on it, rocks and plants, a settlement's flat, lakes under a map texel, the first frames' hitches (tables and patches made ahead), a frame-difference measure of the geomorph, a real card.
- [ ] **The golden run: fill the `survey` slot when the survey module lands** (built 2026-12-21: `tools/golden-run.mjs`, report and numbers in `docs/golden/`, `tests/golden-steps.test.mjs`). The run covers supercruise to Earth, the drop and glide, descent, landing, a module on the Beetle, a map mark driven to and back, stow, lift-off; the `survey` step is listed and skipped until the owner's module exists (delete `skip` in `tools/golden-steps.mjs`, write `STEP_BODIES.survey`). Also open: run it on a real card and a desktop GPU for real frame times (this machine's are SwiftShader's); the glide ends 5 to 7 km short of the landing mark and the run lands where it ends (no steering to the mark yet); the Beetle's drive stops at boulders (the run backs off and goes round: `detours` in the report).
- [x] **Unified planet terrain, stage 2** *(done 2026-12-21 on SwiftShader, real-card run pending: `docs/terrain/unified/stage2/README.md`; kept below for what is left)*: Blender-baked material swatches in a texture array blended by slope, altitude and biome, triplanar cliffs and anti-tiling, into the `surface()` function of `gpu-terrain-glsl.js`; then (stage 3) instanced scatter (trees, rocks, outcrops with random yaw, scale and lean, impostors) and crater decals. Stage 2 is in: Blender materials, converter, card bake, blend (left from it: tune on the real card with `node tools/terrain-descent.mjs --realgpu --prebake`, a lava and an ice look on the worlds that use them, KTX2 not needed so far). Left from stage 1: the ball's cloud sheet over the surface below 400 km, collision/cities/rivers on it, rocks and plants, a settlement's flat, lakes under a map texel, the first frames' hitches (tables and patches made ahead), a frame-difference measure of the geomorph, a real card.
- [ ] **The city at night is still over 10 ms on the processor** (2026-12-21, `docs/perf/cpu-hotspots/`: 30 to about 20 ms headless, the descent 42 to 8, the handoff's spikes gone). What is left, in order: the ground's rings' statics and per-frame records (`staticTris`, `groundMemo`, `crispVerts`, `frameRecords`: make the next rings ahead of the eye by its speed, as `warmGround` does the grids), the city's life (`CityLife.frame`: `pedestrians` re-walks every door in 550 m each frame; a worker for the far tier), the streets' cells (`genCell` on the frame the eye reaches a cell: make ahead). Then repeat the three scenes on the RTX with the version-2 benchmark and send the file.
- [ ] **Galaxy map on a real card: benchmark the map's GPU path** (2026-12-21: the benchmark's map scene was slow because of its own per-frame star records, fixed: 178 to 23 ms headless, `docs/galmap-perf/`, `docs/DECISIONS.md`). The map's card stages (`?mapgpu=1`) stay off by default until a real card's benchmark beats the processor's 12 to 13 ms draw: ask the owner to run the benchmark twice (once with `?mapgpu=1` on the address / `mapgpu` set) on the RTX and send both files. The processor path's remaining cost, in order: the haze raster (`render/haze.js`), the star field's per-frame selection (`galview.js`), the galaxy's own picture (`galmacro.js`).
- [ ] **The Trailglass Beetle as the rover** *(done, untested on a real card: 2026-12-21)*: the user's Blender model (`assets/vehicles/trailglass-beetle/`, handover `TRAILGLASS_BEETLE_HANDOVER.md`) is the rover on the card, at its real size (8.31 x 4.05 x 3.62 m, BEETLE_SCALE 1), the default; `?beetle=classic` and the processor draw the old hand-coded mesh (README "The Trailglass Beetle"; `docs/vehicles/beetle/`). Built: the importer (`tools/beetle-import.mjs`), three levels with the LOD rule's crossfade, the cabin and glass as their own passes, the rig (doors, steps, steering wheel, six stations on the suspension, kneeling), lamps by switch mask, the cockpit view from the real cab with six live windshield readouts, leaving the seat, walking the cabin over a floor grid made of its inside, the airlock (kneel, pump down red, door, steps; and back, fill green), out onto the ground and in again, saved in the rover's frame. Still to do:
  - [ ] the passenger module (`assets/vehicles/trailglass-beetle-passenger/`, 11 seats, a rear stair, `pax_exit`, `pax_front_door`) on the flatbed as a kit: its own importer pass and a `BEETLE_KITS` entry (the old pod, pallet and lab stand there, drawn a fifth bigger);
  - [ ] the roof kits are plain boxes at the utility mount (the model has the mount, not the antenna or the lamp); the exports' `module_port` leaves and bolts do not move yet;
  - [ ] the full 802,000-triangle model is drawn pruned (faces under 1.5 to 10 cm2 dropped, `KEEP_AREA` in the importer: 59,000 outside + 40,000 cabin faces): a texture-less retro look hides it from the cab at 320 x 180, a higher render scale will want the threshold lower (a card with the headroom could take 2x the faces);
  - [ ] the cabin's lamps (`layout.json` `lights`) do not light the walls: the cab is lit by one ambient (0.62) while you are in it; the area lamps (ceiling strips, amber floor guides) as the card's own lights are next;
  - [ ] the walk's collision is a floor grid with a hunched walk's radius (13 cm): the aisle past the seats and the bench gaps are right as the plan shows them, but there is no stooping, no sitting in the passenger seats, no stairs in the model (the step wells are a ramp);
  - [ ] the aft camera tile is the old rear picture at 80 x 45; the map tile is a heading-up radar of the signals, not the terrain map.

- [ ] **ANGLE on OpenGL by default (Windows), with fallback: confirm on the card** (built 2026-12-21 from the owner's `gpu-events.log`: D3D11 stalled in FXC, `SW_ANGLE=gl` warmed up in 20.7 s; `electron/backend.js`, README "The GPU warm-up and the watchdogs"). Needs the user's machine: (1) a fresh start on Windows should say `backend decision: gl (default)` in `reports/gpu-events.log` and warm up with nothing skipped; (2) DEVELOPER, GRAPHICS BACKEND shows OPENGL and a press picks the next (RESTART TO APPLY); (3) an AMD or Intel card's first run is a trial (check the log's `GPU vendor` line); (4) the Steam overlay with OpenGL. Not testable here (no Windows).
- [ ] **GPU freeze on a real Windows card: confirm on the card** (found 2026-12-20: RENDERER to GPU froze the Electron build, and the next start hung on "catching up on ship life"; README "The GPU warm-up and the watchdogs", `docs/DECISIONS.md` 2026-12-20, `docs/gpu-warmup/`). Built without a real card, on SwiftShader with `?gpureal=1`: the warm-up a step a frame while the processor draws, the sea's programs kicked together and polled (KHR_parallel_shader_compile), loops the Direct3D compiler cannot unroll, the atlas capped by the card and the memory, a watchdog on the warm-up and the frames, context loss that does not loop, the Electron shell's ANGLE backend and a hang rescue, and a GPU DIAGNOSTICS file. Needs the user's machine: (1) switch RENDERER to GPU in the desktop build: it should say PREPARING THE GPU SHADERS n/15 and then draw on the card with no freeze; (2) DEVELOPER, GPU DIAGNOSTICS, and send the file (the per-program compile / link / wait times on that driver say whether FXC was the cost, and which shader); (3) if a step is still long, the diagnostics name it. **Update 2026-12-21:** the warm-up now degrades a pass at a time (the user's report: stuck at 10/15 on the sea, then GPU OFF): README "The GPU warm-up and the watchdogs", `docs/DECISIONS.md` 2026-12-21; check on the card that the sea builds in its 60 s (else the note says `GPU · SEA ON PROCESSOR (TOO SLOW TO PREPARE)` and DEVELOPER, GPU DIAGNOSTICS has its time), and that DEVELOPER, RETRY SKIPPED GPU PASSES prepares it again. Still open: `mesh` and `far` (70,000 characters of live code each) are the heavy sea programs; the cloud volume's program is only at boot because its steps gate on it; background retry of abandoned builds was judged not cheap and is not done. Not done: the other drawers' programs are still built one after another inside their own step (only the sea's are kicked together); the near ground's seamless shader and the cloud march's step counts are untouched; a TDR from a shader that runs long on a card is only caught after the fact (the context loss handler, three strikes).
- [ ] **The drum, what is still weak** (drum2 built 2026-12-20, the hull's detail pass drum3 the same day; README "The station", `docs/models/drum2/`, `docs/models/drum3/`, `tests/drum2.test.mjs`, `tests/drum3.test.mjs`): drum3 did the hull (geometry at 142k triangles, a 4096 atlas with baked wear and stencils, a detail layer in the shader, LODs baked from LOD 0 with the crossfade's biggest step 1.5, the hangar's drop-out, the preload, the pylons' tips). Still weak: (1) the unique texel is 1.7 m on average (the plate tops are denser); the finer grain is the shader's procedural half- and quarter-texel layer, not painted content, and a station seen from 100 m is geometry first; (2) the hull's module is 35.6 MB (the 4096 atlas as indexes in base64) and the card's atlas 256 MB: it wants a compressed texture path or a streamed atlas before Quest; the cost of 174k polygons on a real card was not measured (the evidence used a software card); (3) LOD 2 has no corner nodes and a plain girder (within 18 m of LOD 0's silhouette, under a pixel at its sizes); (4) the stencil's letters are cut by the seams between plates (they are painted on the plate tops) and the plate numbers are 6 texels tall; (5) the bays are rooms with arms, a gantry, a booth and tanks, not yet a ship being serviced; the service arms do not reach the ship; (6) the ring between the hulls (corridors, tanks, the spine) exists only in the cutaway renders, nothing in the game can look into it; (7) the chase camera in a small bay is kept inside the room but is close; (8) a settings-menu toggle for the lift skip (`profile.padLift`) is not in the menu yet; (9) the other station kinds were moved back 350 m but their structures were not redrawn for the longer drum (only the pylons' reach was restored); (10) the hangar and the bays are still at the drum2 detail bar.
- [ ] **Models from Blender: what to upgrade next** (the pipeline, the Courser and the settlement's control tower are built 2026-12-20, README "Models from Blender"; `?models=classic` gives the hand-coded meshes back). In this order (most seen first):
      (1) the other shipyard ships: the Linnet (the starter you are given back), the Kestrel, the Latchwing (already Blender-made but low), then the built hulls of `src/ships/` (Wren, Tern, Mule, Heron, Barrow) and NPC classes in `traffic.js`, by the same recipe (`tools/blender/models/<id>.py`, attach points held to `shiptypes.js`; concepts in `assets/concepts/ships/`);
      (2) the stations' exteriors: the drum (`stationMesh`, MODE.station: it needs its slot, pads, doors and lamp tags carried in the format first: STATIONS.md), the aerostats and the ocean rigs (`assets/concepts/stations/`), the settlement's domes, habitats, pads and apron (the tower is done);
      (3) the survey ship (`hull3d.js`, 138 m, the one you start in): its triangles are the card's MODE.ship, so it needs a mode of the format of its own; (4) city buildings (`src/city/`: a kit of towers and shopfronts behind a flag, coordinated with `gen.js` and the city pass, which draws boxes today);
      (5) props and people: the canister, the markers, the skiff, the settlers (sprite sets exist: `tools/blender/render_sprites.py`); (6) the Beetle, when its own session is done (wheels and suspension arms are attach points the format already has room for).
      Done since: smooth shading, mips and the LOD crossfade for every built model; the Courser is rebuilt racer-level (16k triangles; README). Next for the Courser: its racer-level cockpit (20k-30k triangles, textured boards, free look with the panels' screen positions kept), animating the canopy, the ramp and the turrets through their pivots, a chunkier body closer to the concept. Pipeline gaps: a texel density chosen per part (small parts waste atlas margin), a second UV set or a trim sheet for repeated parts, turntables of every LOD, an animated-part type (doors, gantries, turrets), the processor drawing the HD LOD 1 for the shipyard only (done) and nowhere else, and loading the models ahead of the first frame (the hand-coded mesh draws until the module has loaded).
- [ ] **Drum station pads, what is still weak** (built 2026-12-20, README "Every pad is a guest pad", `src/flight/padboard.js`, `tests/padboard.test.mjs`, pictures `docs/stations/pads/`; card path only for the pictures, untested on a real card). (1) The ships *ahead of you in the queue* are numbers, not ships: the pads they are given are not shown taken. (2) Visitors give way to *you* (eased aside within 90 m), but two visitors can still cross in the tunnel: arrivals are only spread by each pad's own phase. (3) A pad's load is its system's people and a seeded trade, not the economy's tier (`padLoad`); an `?padsfull=1` station is a developer's. (4) Traffic is flown for `scene.station` only (the nearest drum): a second station in the system has its board (own key and load) but no ships drawn until it is the nearest. (5) The clearance's ten minutes (`CLEAR_S`) are new: there was no timeout before. (6) `models.js` `visitor()` (the old static parked ship) is dead code now; it was left because the model pass edits that file. (7) `assets/models/STATIONS.md` says nothing of parked ships or guest pads, so it was left as it is.
- [ ] **World generator, what round 3 left** (round 3 is built and tested: continents grouped from plates, shelves, island chains, plateaus and basins, drainage with rivers and lakes, temperature-driven ice and snow, smooth near-ground biomes, orbit shots; README *Plate-driven terrain*, `docs/worlds/`, *(done, untested)* by eye in a game). **Done 2026-12-19 (world-prep round, README *From orbit, crisp* and *No arrival hitch*, `src/flight/world-prep.js`, `tests/world-prep.test.mjs`, `tests/world-hi-texture.test.mjs`, `docs/worlds/orbit/*-before.png`):** (a) the card's ball now reads a 1024 x 512 fine map with the shore as a height contour, and (d) the drainage, faces, plates and maps are built in slices ahead of arrival (worst frame 403 ms -> 5.7 ms). Left of (a): the fine map costs ~1.7 s of work (spread over ~9 s of approach, so a fast arrival gets the 384 map first and the fine one pops in), (the fine map is one shared texture on the card now: `gpu-fine-map.js`), a lake's shore is a sandy flat, the card's own timings are SwiftShader's (a real card is untested), a jump's target system is not prepared (its worlds are made on arrival, in slices, behind the coarse stand-in), the near ground's colors (`gpu-ground*`) still read the 384 map's biome texels and show tiles below ~300 km. Left: (b) lakes are basins cut below the flat sea level (the game has one sea), not lakes at their own height; (c) rocky and icy worlds' continents read as blocks with a bright rim, and have no craters scaled by age or tectonic provinces of their own; (e) near-ground rivers are 40 km-wide rasters wobbled by noise, so a river seen from 14 m up is a blue band with noisy banks, no real channel; (f) the equirectangular map pinches at the poles (the ice caps look right from orbit, but the texture's texels are narrow there); (g) cold and hot extremes of `earth_like` (tempK below 250 or above 400) are mostly ice or mostly desert by design: the star's warmth is the only input, no greenhouse or albedo.
- [ ] **Score generator, stage 2** (stage 1 is built: `src/audio/generator/`, `dev/score-generator.html`, `data/score-presets.json`,
      `tools/score-render.mjs`; README: *The score generator*, *(done, untested)*: it has not been heard by the user yet). Next: wire
      the presets into the music director (a preset per situation, played through `createMusicBus` with the `generated` level id, each
      plan's own gain from `planLoudness`), a seed per star system (from the system's id, with the system's character nudging the axes:
      a quiet dim star calmer and darker, a binary or a hazard tenser) so every place has its own score, crossfades between generated
      and composed pieces, `setIntensity` driven by what is happening (a quiet cruise to a fight), more presets from the user's
      ears, and the generator's loudness model refitted when its voices change (`node tools/score-render.mjs --fit 16 --gain 17`,
      then `--all <dir> --measure`). Not yet: other time signatures, a melody that follows the player's actions, saving the user's own
      presets inside the game.
- [ ] After the HUD styles (CONSOLE, VISOR, CLUSTER, HALO) are in: the in-game menus. The pause menu, options,
      station services, ship panels and the rest read plain; clear up their layout (grouping, spacing, what's on
      which page) and give them a style of their own that matches the HUD look the user settles on. Start with
      mockups of two or three directions over real frames, as with the HUD concepts, before building.

- [ ] **Coordinates: what is still weak** (built 2026-12-20, README "Coordinates on the worlds"). The HUD line is on the classic layout and the four HUD styles' world layer, but its place under the heading box is only photographed in the classic one. Bookmarks and the target's panel carry no coordinates (bookmarks name ports, not ground; a ground target would want them). The map's cursor reads the point under the locked reticle, not a free mouse hover. The map's grid has no degree labels. The "go to coordinates" target is built (README "Waypoints on the ground").
- [ ] **Waypoints on the ground: what is still weak** (built 2026-12-20, README "Waypoints on the ground"). The marks are not in the bookmarks list (those are of ports, by system) and a mark is kept per flight save, not with the record. The beacon is placed on the world's coarse `relief()`, so where the near ground adds detail it can sit a meter or two off the surface, and it is one color for the target and the others. The panel is only photographed with the keyboard's entry (the controller's keys are drawn, not photographed), and there is no free mouse hover to place at. A mark in another system is kept but not shown until you are there.
- [ ] **The clouds as a volume: what is still weak** (built 2026-12-19, README "The clouds as a volume"; `?cloud3d=0` gives the flat sheet back, the graphics screen's CLOUDS row picks the quality). Done from "The clouds at the switch": a deck with a thickness grown from the coverage field (stratus, cumulus towers, a storm's base), raymarched on the card, above, in and below, the underside from the ground replaces `SEA_FS_SKY`'s, worlds with clouds and no seas get it (`GpuSea.drawClouds`), the sea's and ground's shade from the volume's sun optical depth, the ball's `fsBack` in the near air. Left: (1) no half or quarter resolution with a depth-aware upsample: full resolution, the cost is the step budget (SwiftShader: 1.3 to 2.8x the sheet's frame; a real card and a Quest 2 are unmeasured, and two eyes of it would want the upsample); (2) **earth1 at low sun still steps +7,+9,+12 on its land-cloud pixels at the switch** with `fsBack` in: that term was not the cause (about one level there); the ball's land under a partly clear sheet is shaded by the clouds' shadow, the mesh's frame under the sheet is not looked at; (3) a tower's light is the analytic column plus one tap, not a light march (canyons too bright), and each cumulus cell's own size does not set its height; (4) Blackwater's volume is its dark base only, the towers above stay the storm pass's; (5) the ground's shadow field is still the JS 48 x 27 nodes (now of the volume's sun optical depth, `sunTau`): a GPU node pass for the ground is not built (the sea's nodes are the card's); (6) the sunset's tint is by the star's height only; the billows' noise does not drift with the map; (7) a rocky world's deck uses the ball's map cover as is (no per-world humidity or climate beyond `climateOf`'s thick-air and cumulus look).
- [ ] **The weather and the ten genera: what is still weak** (built 2026-12-20, polished the same day: README "The weather and the ten genera in three layers", "The clouds, polished"; `docs/worlds/clouds2/`). Done in the polish: a shape function a genus, the ground's shade from the full volume (the sea's function), lightning, the cockpit's veil, speed. Left: (1) **the speed targets are met only at 50 and 10 km**: VOLUME LOW is 5 to 10% over the old deck among the clouds and on the ground, HIGH 1.2 to 1.35 times; a coarse per-frame occupancy texture of the weather field, quarter size at LOW with an edge-aware upsample and temporal reprojection are not built (the lever left is the broad fields' work per ray); (2) cirrocumulus is never alone in the field (it needs the same system as cirrus), so its picture is cirrus fibers with grains among them; cirrus hooks are faint at 320 x 180; (3) the cumulonimbus is still blocky in the pictures (the half-size march gives it 2 px blocks at 800 x 450) and its lightning is seen only on the cell's own tower, not on its neighbors; (4) a cloud shadow on the ground is a 49 x 28 field, so its edge is soft and 20 pixels wide, and dark patches from clouds toward the sun can be far from any cloud in the picture; the ground's shade is on only where the card's effects are (`raceFx`: a real card, `?gpufx=1` on a software one); (5) the cockpit's veil is a blend toward the cloud behind, not a real fog of its glass; (6) the weather map is still the 384 map's height (104 km a texel; the fine map's height code saturates), so only broad ranges show orographic banks, and the evidence ranges are in calm systems found by the grid; (7) a black speck or two remained at a far tower's top in the gallery before the lightning fix (a negative or non-finite flash term; guarded now), not seen after; (8) a city shares the rule, not the field; the moon's halo, the dusk color of high ice, and a Venus-like total deck remain as before.
- [ ] **The near ground, crisp: what is still weak** (built 2026-12-19, README "The near ground, crisp"). (1) The coast is a mesh edge at the ring's cell (4 km at the 300 km handoff, 4 m on the ground): a per-pixel coast on the ground (the ball's height contour, from the fine map plus the fine terms, with the ground writing its own depth where the contour puts land over a sunk cell) is not done. (2) The handoff's step in brightness is fixed over land (README "The handoff, matched") and over the sea (README "The sea's shelf": the near sea reads the ball's own fine-map shelf through the same GLSL, and takes the ball's haze from high up; `?nearshelf=0` gives the old sea back); what is left is the ball's clouds, which the mesh has no twin of (the pictures take them off), and **earth1 at low sun: the land under the mesh is 10 levels brighter at 295 km than the ball's at 305** (flat pale-gray lobes on 400 m land near the coast, `tools/near-handoff.mjs --suns low --full low`; it is NOT the shallows counted as land (the game's `wetAt` says land there and `relief()` 400 m) and not the beach tint (`sandK`, tried off: no change); the cause is not found: the mesh's color for that ground differs from the ball's, and the ball's looks darker). (3) *(done: one fine-map texture on the card, `gpu-fine-map.js`, read by the ball, the near ground, the near sea and the worlds' pass.)* (4) Snow and alpine rock come from the map's color and the pixel's slope, not from the pixel's own height against a snow line; rivers are the drainage raster at its resolution (a vertex-interpolated share), so a river narrower than a cell is lost until the cells are fine. (5) The processor's `ground()` and the parity scenes still draw the old per-triangle look.
- [ ] **The near ground, seamless: what is still weak** (built 2026-12-20, README "The near ground, seamless", `docs/worlds/near/seamless/`; `?seamless=0` gives the crisp look back). (1) The coast is the mesh's contour, continuous now (it morphs with the rest) but not a per-pixel contour from the terrain function; a shore vertex's sea depth is each ring's own rule, so a coast vertex still differs a little between two rings. (2) The pops the old meshes made were small in the measure (`tools/near-pops.mjs`), so what the geomorph buys is by construction and by the tests more than by a big measured drop; no real card has been tried (SwiftShader only; a frame's ms there are relative). (3) The outer eighth of each ring is the coarser lattice (half the detail), the price of the nested morph. (4) The map's shift is under a texel: biome edges stay where the 1024 x 512 map has them (a finer source of color, per-pixel biome from height and rain, would break the texels for real). (5) The bump has no shadow; rocks and plants grow out at their reach but plants are still flat triangles; a stone's growth is the card's drawing only (collision is full size). (6) The shallows' flat pale patches seen from 125 km to 2 km on earth1 are the sea's own job ("Fix sea shallows"), not this one. (7) The processor's `ground()` is as it was.
- [ ] **Cliff faces and the seabed: what is still weak** (built 2026-12-20, README "Cliff faces and the seabed", `docs/worlds/near/seabed/`; `?nearfill=0` and `?seabed=0` give the old looks back). (1) No generated world has a natural face over about 20 degrees (the plates' relief is 8 km over hundreds of km), so the black-face evidence is a mesa made with a settlement's level; a real cliff generator (escarpments from the plates' boundaries, sea cliffs at a coast) is not done, and a world with one would show the sky's fill working on faces nothing here has met. (2) From just above the surface the sea is the shelf's look (the map's depth to 90 m), not the mesh's floor: where the mesh and the map disagree about the shallows (the mesh follows `rawRelief`, the map the fine texture) a pale patch can sit over deep floor and the other way; the sea does not read the floor's depth. (3) The underwater view is the mean sea's level seen from below (no waves, no wave-shaped shafts, no surface foam from below), one set of optics a kind of world (no turbidity at a river's mouth or a coast, no plankton color, no bioluminescence), and the pass fogs what is in the frame once, so an eye in the water sees the sky only through the window; a hull in the water is fogged but not lit by it. Under ~150 m it is near black by design (the pictures at 200 m are black). (4) The floor's color is sand, silt, ooze, rock by slope: no kelp, coral, shells or sea-floor plants, no creatures, no rocks on the floor (detail() scatters none under water), no vents. (5) A water world's floor is noise (a swell, ridges, trenches), not plates; a sea with no plates has a shelf from the coast's distance, which cannot make a trench. (6) Cost: a ring's statics over sea are 3 to 7 x the old (`bedDepthM` per vertex: `rawRelief` twice), rebuilt as the eye moves over the water; it should be spread over frames (world-prep's slices) and the coarse rings' floor sampled at the finer ring's lattice only where it is near. (7) The near ground over water is drawn in full under the sea (1.7 x the ground pass in SwiftShader over sea scenes; a real card is untested): rings beyond the sea pass's own range could be left out when the eye is above the water. (8) The processor's `ground()` and the parity scenes are unchanged: an eye under the water on the processor sees the ball from inside it.
- **GPU roadmap (decided 2026-12-13, from the user's RTX 3060 Ti benchmark):** one stage at a time, each with a CPU fallback, a
  parity check and a benchmark case: (1) gas giant faces (done); (2) rings and ringed worlds (done: `gpu-rings*.js`, ball and rings one read-back; untested on a real card); (3) seas, clouds and air, split in two: **3a, from orbit and a medium range, is done** (`gpu-ocean*.js`: the water, glint, clouds, storms, haze, limb and air at every pixel, from 300 km of altitude up; untested on a real card), **3b, the near surface, is split**: the near sea is done (races stage 2, below); the ground's mesh is done (stage 3) and, with **stage 3b, job 1 done (2026-12-18)**, so are coasts and rivers on the card, and (job 2) a cube's corner's patches; **stage 3b, job 3 done (2026-12-18): Blackwater's storm** (its sea as a patch of the coast's anchor, the wind's gale at the pixel, the towers, rain curtains and lightning as the card's own pass: `gpu-storm.js`, `node tools/gpu-parity.mjs stormair stormsea stormnight`, `docs/gpu-sea/`); flying in the air (a giant's) is still the processor's;
  (4) ships, stations, rocks and the rover (**4a is done**: `gpu-models*.js`; 4b is later); (5) post effects and a GPU-resident final frame, no readbacks (**5a is done, 2026-12-13**: `src/render/gpu/frame.js` + `compose-gl.js`, every pass on the one frame, the processor's layers laid in by depth, palette, dither and presenting on the card, 0 readbacks a frame with the effects off, 1 to 2 with the haze, shafts and depth of field on; untested on a real card; **5b is done, 2026-12-13**: `src/render/gpu/post-gl.js`, the haze, light shafts, ambient occlusion, depth of field, bloom, FXAA, sharpening, SSAA's average, the motion blur, night vision, the ships' shadows near ground, gravity drive streaks and the film look as passes of the one frame, 0 readbacks a frame at HIGH and ULTRA in all six parity cases; untested on a real card; **not done of 5b**: drawing straight to the visible canvas (the page's canvas keeps its 2D context for the HUD, the held picture, the menu's look and the screenshots, so it stays one `drawImage` of the card's canvas: see the README's GPU section for why), and what is listed under 5b below); (6) close
  range (a giant's air, the ground, the sea); (7) interiors. The galaxy map's GPU path is being rebuilt (it was 3-5x slower
  than the CPU: one readback per pass).
  **Races on the GPU (2026-12-16), stage 1 done:** the track's geometry (tube chunks with their levels and outsides, a built raceway's deck chunks, gates, buoys, pylons, chevrons, crystals; a Blender track's chunks too) is static GPU data, baked
  and uploaded once per race (`src/flight/gpu-track.js`, `gpu-track-src.js`; README: *Races on the card*), culled per chunk, leveled by distance, the `_out` parts skipped in a closed tube, the card's own budgets (450,000 triangles, levels to 350 m and
  1.3 km), the CPU path and its budgets untouched as the fallback (`node tools/gpu-parity.mjs races`; `tests/gpu-track.test.mjs`; untested on a real card).
  **Stage 2, the near sea, done (2026-12-16):** the water's surface as a mesh in the one GPU frame, its waves in the vertex shader on a camera-centered clipmap (the swell's trains and the wind's FFT grids, the processor's own function), shaded per pixel
  with the far ocean's light, the clouds' underside over the sky, the lamps' pools on the water, a far-sea pass past the mesh (`src/flight/gpu-sea*.js`; README: *Races on the card, stage 2*; `node tools/gpu-parity.mjs sea`; `tests/gpu-sea.test.mjs`; `?gpusea=1` on a
  software card; pictures `docs/gpu-sea/`; untested on a real card). Left of the sea, still the processor's (the surveyed coast's reef, surf and the shallows are the card's since stage 3b, job 1; Blackwater's storm and its towers since job 3; a cube's corner's patches since job 2): the wind sea's FFT (13 to 21 ms a frame
  in Node for two patches: a GPU FFT would take it), the ships' shadow share over water (a constant), the ground's contact with the sea.
  **Stage 3, the near ground, done (2026-12-16):** the processor's own rings (`groundGrids`: the same height function the rover, the landing gear and the race deck stand on) as triangles in the one GPU frame, drawn by depth after the world's ball (no trip back: 0 readbacks
  in a rover frame), the light per triangle in the vertex shader (`sunSoft`, the lamps, the haze toward the star) and the two grains per pixel, the boulders, stones and plants as instanced draws from the same seeded cells `detail()` finds (`src/flight/gpu-ground*.js`; README: *Races on the card, stage 3*;
  `node tools/gpu-parity.mjs ground`; `tests/gpu-ground.test.mjs`; `?gpuground=1` on a software card; pictures and frame times `docs/gpu-ground/`; untested on a real card). Same triangles as the processor in every parity scene, 98.7 to 99.9% of the pixels within 8 levels, mean error 0.04 to 0.41 levels.
  Left of the ground, still the processor's (a ring with water in it is the card's since stage 3b, job 1): the world's ball past the horizon (drawn first, by the processor), the herds grazing (drawn into the opaque layer), the sea pass over a world with seas, a card that fails; the cloud shadows on the ground are the card's only (stage 4); the per-frame records (370 KB: the grain's phase of every triangle, worked out in float64) are a candidate for a GPU-side phase with a double-single origin. **Stage 4, the effects, done (2026-12-16), the card's only** (the user's direction: the game is GPU-first, the processor's frame is the legacy fallback and gets no new effects): the lamps' pools per pixel on the ground, the clouds' shadows on the ground (the sky's and the sea's cloud field, softened, from a coarse node grid), dust, sprays, streaks and burns as
  particles in world space projected on the card from the camera's axes (no picture size in them: ready for two eyes), the racers' shadows without the six limit and over the water, the belt haze as a frame pass, the water race's ball first (`src/flight/gpu-fx*.js`, `gpu-clouds.js`, `post-gl.js`; README: *Races on the card, stage 4*; `node tools/gpu-parity.mjs fx`; `tests/gpu-fx.test.mjs`;
  `?gpufx=1` on a software card; pictures and times `docs/gpu-fx/`; SwiftShader only: no real card was available). Race frames: `syncs: []` and 0 readbacks in the built raceway, the circuit, the water race and the tube (before: `[belt haze]` 1 readback, and `[world, shadows]` 2).
  **What a race frame still does on the processor, and what each would take to move** (the user's list; `stats.gpuFrame.syncs` is empty, so none of it brings the frame back, but it is processor work every frame or an upload):
  1. **The sky** (`drawSky`: the stars, the nebula, the galaxy band, rasterized into the 320 x 180 raster and uploaded once a frame as the frame's first layer): a full-screen sky pass reading the same star list as a texture or points (the stars as instanced points with the card's depth 0), the band and nebula as a cube or equirect texture sampled by view direction. Resolution-independent by construction; about a day's work.
  2. **(done 2026-12-16, stage 4b: `gpu-worlds.js canDraw` takes the meshed ball, README *Races on the card, stage 4b*; left: terrain relief at the limb, water worlds' balls, off-axis eyes)** **The ground's own world, the ball past the horizon** (`sphere(b, o, meshed)`: drawn first by the processor, every pixel of it shaded in JS): `gpu-worlds.js canDraw` refuses a meshed ball (`S.meshed`, and the detail test `DETAIL_MAX` that a ball close to its ground fails: ground-level eyes would want more octaves than the shader's table). It would take letting the card draw the meshed ball with the detail's octaves capped (the pixels that need them are under the mesh and overwritten) and putting the ball into the first run (`planRun`) ahead of the card's ground. The biggest single piece of processor drawing left in a race frame.
  3. **Lamp halos** (`halos()`: a soft glow round each lit lamp, racers' headlamps and the track's posts: a loop of pixels per halo recording `BL.add` points, laid by the card from a blend list): a disc kind in `FxList` with the halo's falloff `a 0.7 (1 - q)^2 / (1 + 3 q)` and its radius floor and ceiling in render scale (pass the scale as a uniform).
  4. **The rocks' specks and the shapes the models' pass doesn't take** (`rocks()` under 1.2 pixels, creatures `fauna`, far stations' specks, the herds grazing: drawn into the opaque layer, a Raster of its own, uploaded and laid in by depth): the specks as instanced points (an `FxList` point kind); creatures and herds need their meshes as model instances (`gpu-models.js` has no animated skins).
  5. **The cockpit** (`cockpit()`, the opaque layer) and its screens: another agent's orb cockpit (`src/vehicles/cockpit.js`, `occupants.js`, `screens.js`) is arriving; moving it is the cockpit's meshes as a `gpu-models` instance set with the screens' canvases as textures, per eye in the headset.
  6. **The 2D overlays and the HUD** (`overlays()`: the star's glare, explosions, flashes, tints, gravity drive streaks, each a 2D canvas uploaded and laid by the card; the HUD and the film's canvas operations): the canvases are uploads, not readbacks; a shader for each (glare, tint, flash) removes the canvas; a headset needs the HUD as a world-space quad.
  7. **Particle state** (`plumes()`' aging trail of up to 1,600 puffs, `racesession.cues()` building 100 to 1,000 lines and 160 puffs a frame, the card now projecting and drawing them): the state is data, the cost small; a transform-feedback pass over a puff buffer would age and spawn them on the card, and the streaks' lattice (hash of a cell) is closed-form in a shader.
  8. **The clouds' shadow nodes** (`gpu-clouds.js`: about 1,400 evaluations of `cloudAt` a frame, JS): the sea's own `nodes` program over the same grid (the OCEAN library and the ground's units are the plumbing: 2 to 7 are the ocean maps', 0 to 9 the ground's).
  9. **The racers' shadow casts** (`shadowCasts()`: each racer's triangles projected on the ground plane, a few dozen a racer, JS): the cast triangles in world space with the plane and the star as uniforms, projected in the vertex shader; the shadow's strength over water is a constant (28/255) where the processor had the sea's own sunlit share by pixel: the sea's fragment shader could write its sun share into a second target.
  10. **The ground's per-frame records** (370 KB: the grain's phase of every triangle, float64): a double-single origin and the phase in the vertex shader.
  11. **The water**: the wind sea's FFT (13 to 21 ms in Node a frame for two patches: a GPU FFT). *(Done, stage 3b job 1, 2026-12-18: the ground's water side, rivers as water, the shore's wet sand, the shallows' colors and cut, the wash, Damian's reef and surf on the card: `node tools/gpu-parity.mjs coast`, `docs/gpu-coast/`, `tests/gpu-coast.test.mjs`; Earth lowland low flight and the beach `syncs: []`, 0 readbacks; Damian's coast the same at 1x, one named `worlds p4d (cpu)` readback at 2x: Damian's own ball.)* *(Done, stage 3b job 2, 2026-12-18: up to four patches on the card (a cube's corner's three, four cells' corners' four: the texture array holds 8 layers), the floor across a patch seam, `coastCorner` and `coastSeam` in the coast group, `tests/gpu-sea-patches.test.mjs`; the corner went from `syncs [sea]`, 1 readback to `syncs []`, 0.)* *(Done, stage 3b job 3, 2026-12-18: Blackwater's storm on the card: its sea (trains and spectrum, by its reach, a patch of the coast's anchor), the gale's whitecaps, streaks and spume at the pixel, the towers as a march in a full-screen pass over the sea and the sky, rain curtains, lightning (the schedule, the bolt, the flash on the cloud and the water): `tests/gpu-storm.test.mjs`, `docs/gpu-sea/storm*.png`, frame times in `docs/gpu-sea/frame-times-storm.txt`; SwiftShader only.)* **Left of stage 3b:** the wind-sea FFT on the card, the grain's phase on the card (item 10), a water world's ball as the ground's own world (Damian's own ball still brings the frame back once in every storm and reef frame: `worlds p4d (cpu)`), a real card's frame times; **left of the storm:** a 3D cumulus (the cumulus is the sheet's cover only), rain splashes and drops near the eye, forked bolts, thunder (the audio's), the towers' flat base (the processor's shape, kept), the storm seen from above the sheet (the card's pass draws the towers there too, the processor does not: not looked at in a picture).
  12. **Not racing, still bringing a frame back**: a giant's air and lightning, the lights' spotlights, a neutron star's jets, creatures and specks that blend with the pixel under them, more than four ships in gravitational cruise; the interiors.
  Rocks and plants take no cloud shadow yet (the rings only) and no per-pixel lamps; Earth's cloud shadows wait on the ground's rivers.
  Frame times on a real card are still to be taken (`node tools/gpu-fx-frame-times.mjs`, `gpu-ground-frame-times.mjs`, `gpu-sea-frame-times.mjs`, `gpu-races-frame-times.mjs`).
  **Stage 5b, what is left (2026-12-13):** still the processor's, each bringing the frame back once (`stats.gpuFrame.syncs` names which): the ground's own world and a
  giant you are down in (`drawSteps` of a world the card did not take); a giant's air and its lightning (`giantAir`, `airOver`, `drawBolts`: the tail is then the
  processor's, effects and all); the lights' spotlights (`spotlight`) and a belt's haze (`beltHaze`); a neutron star's jets (`exotic`); creatures and specks
  (`model` of a `fauna` or `speck`, which blend with the pixel under them); the ships' shadows over water (the sea's own sun share is the processor's) and past six at
  once; more than four ships in gravitational cruise; on foot, the interior's ambient occlusion and fog (the pass exists: `GpuPost.ao`, parity-checked on the flight frame's depth;
  the interior's raster is the processor's until stage 7) and the picture's effects over a walking view (read back from the canvas). With a cockpit's struts, the visor or the
  rover's cab drawn on the canvas after the flight frame, bloom, FXAA, sharpening and the palette do not see them (as the 5a palette did not). A picture that is not the
  flight frame's own (the camera feeds, the interior) still takes `app.js picturePasses` through a canvas read back. Next for the visible canvas: if the HUD ever moves to a
  canvas of its own above the page's, the film pass could draw to it from WebGL with no `drawImage`.
  **Stage 5c, the flight frame's leftovers (2026-12-16):** a belt's haze, the lights' spotlights, a neutron star's jets, creatures and specks (and a creature partly out of the haze),
  and 5 to 12 ships in gravitational cruise are no longer a trip back to the processor: each is a pass or a layer of the one GPU frame (`src/render/gpu/leftovers-glsl.js`, `post-gl.js`
  `beltHaze`/`spotlight`/`jets`, `compose-gl.js` `fade`; the gate in `render-post.js`: the frame has the post passes, `o.post.leftovers` is not false, and the leftovers' own
  programs built; else the processor's loop as before, the frame brought back once). `tests/gpu-leftovers.test.mjs`, `node tools/gpu-parity.mjs leftovers`, pictures `docs/gpu-leftovers/`.
  Syncs and readbacks per scene (SwiftShader, 1x and 2x alike): beltBelt, beltRocks, lightsStation, creatures and creaturesFaded 1 sync, 1 readback, 2 readPixels -> 0, 0, 0;
  lightsStorm 2 -> 1 (the moon's ground is still `worlds ... (cpu)`); gravity drive with six ships: the tail came back once -> none; jetsPulsar was already on the card's side of the frame
  (nothing drawn there before it), so 0 -> 0 (the pass is what is checked). Against stage 5b's frame of the same scene: at most 1 level apart, 100% within 2. **Left of the brief:** a giant's
  air and its lightning (`giantAir`, `airOver`, `drawBolts`: the haze march is a volume of its own, too big for this step; the tail is still the processor's there: done in stage 5d, above), and the
  ground's own world (`drawSteps` of a world the card did not take). **Still processor work, though no longer a readback:** a creature's *shape* is
  rasterized by the processor into the opaque layer (and its dots and glow are recorded as blends); moving the creatures' meshes into the models pass is the next step for them (a
  blend mode with an alpha in that pass would also do the faded ones there). Ships past six at once and their shadows over water stay as stage 5b left them.
  **Stage 5g, the last processor-drawn parts of the flight frame (2026-12-16):** explosions (`boom`), a streak bent by a black hole's lens, specks and far points and a creature's dots and glow, the herds, a shipyard ship's cockpit, the
  skiff's struts, the visor and the rover's cab are the card's, inside the one GPU frame (`src/flight/gpu-last*.js`, `cab-art.js`, `gpu-overlays*.js`, `gpu-models*.js`, hooks in `render.js`, `render-post.js`, `pilot.js`; the README has the design;
  `tests/gpu-last.test.mjs` (21), `node tools/gpu-parity.mjs last`, pictures `docs/gpu-last/`). Gate `o.post.last` (parts by name in `o.post.lastOff`), each with the processor's drawer as the fallback. The racer's, orb's and saucer's cockpit views were
  already models of the models' pass with live screens: the group checks them (no sync, no readback, before or after). SwiftShader, 1x / 2x, stage 5f -> now: syncs and readbacks none in every scene (the herd's has Earth's own `sea` sync, 1 -> 1, and its 1 readback);
  KB uploaded a frame: explosion 1,003 -> 754 / 3,139 -> 2,119; lens 1,356 -> 457 / 5,406 -> 1,807; specks 640 -> 506 / 2,414 -> 1,864; herd 1,360 -> 1,392 / 4,060 -> 4,092 (a beast is a 48-byte instance); Kestrel's cockpit 1,193 -> 744 / 3,904 -> 2,104;
  struts 778 -> 744, visor 778 -> 799, rover cab 778 -> 797 (the cab's triangles and the aft picture against nothing: the page's canvas was not counted); the racer, orb and saucer unchanged (already on the card). The processor's ms in the layers, overlays and the cab's recorder:
  explosion 4.8 -> 1.6 / 11.5 -> 1.8, lens 2.9 -> 1.0 / 5.3 -> 1.2, Kestrel 2.5 -> 1.6 / 5.1 -> 0.9, herd 1.4 -> 0.2 / 1.1 -> 0.2, specks level (0.6). Within 8 levels of the processor's: 94.4 to 99.9% (the racer, orb and saucer 94.4 to 97.5%: the processor draws their light model of the cockpit),
  the explosion 99.5% at 1x; at 2x the processor's own radii double (render.js `glowS` of a radius already in render pixels: left as it is), so the card's 2x frame is judged averaged down against its 1x (93%). Frame times are SwiftShader's only.
  **Left:** a `lensFor`-bent *model* (ships near a black hole), points and smudges in a giant's air (still blends fogged by one ray each), the far worlds' own specks (the worlds' pass), the cab and cockpit when the frame's end or its models are the processor's.
  **Decisions for the user:** (1) the processor's 2x explosions are twice too wide; the card's look is the 1x look at any scale: keep it? (2) a far station's speck is now depth tested (the processor showed it through nearer worlds); (3) the cab is fixed in the view's angles, so a wider lens widens it: pin it to the reference lens instead?
  **Stage 5f, the air's light on ships and creatures, per pixel (2026-12-16):** in a giant's air the models' fragment shader (`gpu-models-glsl.js`) takes each plainly lit pixel's light from the air at the surface point
  the pixel is: the star's light through the cloud over it (`AIRLIGHT.sunSteps` = 4 points up the star's way over 6 km of the air's scale, each a `sampleAt` of the march's own GLSL, then the tables' column from there),
  the glow of the cloud round it (the point's own scatter and the steps') and the lightning by each bolt's own place (`boltLights`: a segment in the camera's axes, `exp(-d / 5 km)`), so a hull is lit unevenly:
  the top brighter, shadowed under a thick lump, the side toward a flash brighter. `gpu-air-glsl.js` splits the march's text into `SAMPLE` (shared by both shaders), `PROPS` (the march's) and `AIR_LIGHT`; the tables, noise
  and frame block are the march's, bound again in the models' pass (units 16 to 18, nothing sent per model; the eye's place in the air and the bolts are 15 vec4s of uniforms); the instance record carries sun0, amb0
  and the flag in texels that were spare (IT stays 12). Gate: `airCard` and `o.post.airLight` not false (the parity page's `pre` frame is stage 5e's one sample); the processor's path is as it was. Resolution
  independent (the center and focal length are the block's, the depth the frame's) and stereo-ready (a second eye is another block and another set of bolt lights). `tests/gpu-airlight.test.mjs` (6), `node tools/gpu-parity.mjs
  giantair airHull` (three new scenes: `airHull`, `airHullFlash`, `airHullDeep`; the hull scenes also in `airDeep` and `airFlash`), pictures and table `docs/gpu-airlight/`. Results (SwiftShader): zero
  readbacks, `syncs` empty, the frame ends on the card in all twelve scenes at 1x and 2x; the hull's top third 12% brighter than the one sample and the bottom 0.5% (`airHull`); a bolt's light on a hull falls with
  its distance (29.6 levels at 0.25 to 4 km, 27.0 at 8, 23.0 at 12, the one sample's 30.9 at all of them); a hull deep in thick cloud level with the one sample (the processor's ambient saturates at 0.6: a thick, bright cloud
  lights a hull evenly, so there the per-pixel light adds only the top light and the flash); the aerostat in a storm 20 levels brighter than the one sample has it. Frame times SwiftShader only (a processor for a card, noisy): up to
  +35 ms at 1x and +63 ms at 2x with a hull of 2,000 to 40,000 pixels; a real card's number is still to be taken. **Decisions for the user:** (1) the 0.6 cap on the cloud's ambient (a processor number kept) makes
  hulls deep in bright cloud flat; a softer cap would show their unevenness and darken them against the processor; (2) the cost on a Quest 2 (six points of the air a hull pixel, each a few dozen texture reads)
  wants `sunSteps` 2 or the light worked out once a polygon or at half resolution when it is timed there. **Left:** glass, lamps and windows keep the one sample; the cockpit's own mesh.
  **Stage 5e, the flight frame's remaining processor-drawn layers (2026-12-16):** gravity drive streaks (one record a ship, an instanced quad, depth-tested per pixel), creatures' shapes (instances of
  the models' pass; the faded ones mixed in on the card by their share, the depth left alone; the giant's air's per-model light as before), lamp halos (a disc kind of `FxList`), orbit lines and wells
  (rings: centre and two vectors), beams and tracers and dust (world segments, mixed or added), the star's glare, flashes and a charging glow (glows in the world, the glare tested by the frame's depth)
  and the tints (one pass from their numbers) are the card's, projected from the camera's axes in uniforms (nothing 320 x 180; a second eye is another set), zero readbacks. Gate: the one GPU frame,
  `o.post.overlays` / `o.post.creatures` not false (the parity page's before), the drawers built; else the same drawers record blends and canvases. `src/flight/gpu-overlays*.js`, `gpu-fx*.js` (rings,
  mixed lines, halos), `gpu-models*.js` (fauna, fade), `tests/gpu-overlays.test.mjs` (12), `node tools/gpu-parity.mjs overlays`, pictures and the table `docs/gpu-overlays/`. SwiftShader 1x / 2x: KB
  uploaded a frame 3,053 / 11,384 -> 779 / 2,239 (nine streaks), 4,554 -> 2,760 (glare, 2x), 2,974 -> 1,891 (orbits, 2x), 3,416 -> 2,240 (beams, 2x), 693 -> 634 (creatures), halos 1,116 -> 1,163 (even);
  processor ms in the layers and overlays 12.9 / 27.3 -> 0.8 / 0.7 (streaks), 7.7 -> 0.6 (orbits, 2x), 11.8 -> 5.6 (glare, 2x), 2.1 -> 0.5 (creatures); syncs and readbacks none either way; within 8 levels
  of the processor's over 97 to 99.9% (glare 89 to 93%: the processor's tint canvas loses the bands' color to 8-bit alpha). Frame times SwiftShader only. **Left:** the explosions' canvas (`boom`), a streak
  bent by a lens (a canvas), the specks and far points, the cockpit, the herds; the halos' records (48 bytes a disc) could be 16 for a halo; a real card's times untaken.
  **Stage 5d, a giant's air and its lightning on the card (2026-12-16):** any frame in a gas giant's air (Mavis 1102 from 600 km down through the deck, aerostat, ships, creatures and storm) stays
  on the card: `stats.gpuFrame.syncs` is empty and nothing is read back. The volume march is haze.js's own volume in GLSL (`src/flight/gpu-air-glsl.js`; `gpu-air.js` packs what it reads,
  `gpu-air-draw.js` draws: a draw a step layer over the grid of rays, 49 layers, each layer's steps copied on the card into array textures, then one pass over the frame reading its depth;
  `GiantAir.prepare` in `haze.js` is `march`'s first half, the processor's work of the tables, the slow settings and the eye's light, no ray marched there); the lightning is the bolts'
  segments as instanced quads dimmed by the same steps (`boltSegments`, `GpuAir.bolts`); a ringed giant's rings seen alone through its air are the card's ring pass over the frame; the glare's
  `through`, a creature's glow and the specks are answered by one ray marched on its own (`airProbe`) and recorded as blends laid in after the air. The gate is the one GPU frame's
  (`o.post.gpu` and `frame`) with the drawer built (6 draw buffers, 49 array layers, float targets), `o.post.air: false` the stage-5c frame, and a trouble in the march or the pass has the
  processor march and lay the air the same frame. `tests/gpu-giantair.test.mjs` (17), `node tools/gpu-parity.mjs giantair`, pictures `docs/gpu-giantair/`.
  Syncs / readbacks / readPixels per scene, stage 5c's frame -> now (SwiftShader, 1x and 2x alike): airDeep (the aerostat with a hauler and creatures) and airFlash (a bolt struck) 1 `creature`, 1, 2 -> 0, 0, 0;
  airShip (two hulls in the deck's top) 2 (`worlds p4 (cpu)`, `air`), 2, 4 -> 0, 0, 0; airDusk 1 (`worlds p4 (cpu)`), 1, 2 -> 0, 0, 0; airDescent, airHigh (the sphere crossfading), airCrawl, airInside
  and airUp: the 5c frame never reached the card (the giant's step is the processor's, so the whole picture was the processor's and `tail` false: no sync counted) -> 0, 0, 0 and the frame ends on the card
  (`tail` true) in all nine. Against the processor's own frame: within 2 levels over 94.6 to 100% of the picture, within 8 over 97.5 to 100%, within 24 over 98.1 to 100%; mean color within 1.4 levels
  (the differences are the lightning's softer line, the models' light at a hull's edge and float rounding; the card's rays are the same volume with the first step's own jitter). Frame times, SwiftShader only
  (a processor standing in for a card, so these say where the work is and not what a card takes; one run, medians of two): at 1x the card's frame is slower than the processor's (38 to 90 ms against 19 to 66,
  the 49 layers' draws emulated), at 2x about level in the busy scenes (airDeep 91 against 113, airFlash 103 against 98) and up to 3 times slower in a plain one (airHigh 254 against 78); a real card's numbers are still to be taken
  (`stats.gpuAir` has the processor's share, the prepare and the calls). **Left of the brief:** the light the air gives a ship or creature was `lightAt` at the model's middle (a processor sample handed to the
  models' pass as uniforms, no readback); per pixel since stage 5f, above; the stereo layout of a bolt (it is laid out on one view,
  `spawnBolt`: a second eye wants it as a place in the giant's air); a giant whose ring the ring pass cannot hold (over 32 bands) keeps a sync for its rings; the ray grid is the processor's (a block of 4 px
  at 1x, 80 x 45 rays at any scale): finer rays and a half-resolution march are one number each when a real card is timed. Mavis 1102 is the one giant with the scenes (Cinnabar is not in this game); Sol's giants have the same code.
  **Stage 3a is ported as it was (2026-12-13):** next the user improves the water's surfaces and the storms (above all from afar) on the
  GPU: the shader is `src/flight/gpu-ocean-glsl.js`, its parity page `dev/gpu-parity.html`'s water worlds section (`node tools/gpu-parity.mjs ocean`).
- **A 1080p option, later (the user's intent, not scheduled):** after stage 5. Build every GPU stage resolution-independent now
  (W and H from the renderer, nothing tied to 320x180, sampling ready for sharper textures, nearest by default for the retro
  look). Retro 320x180 stays the default; 640x360 and 960x540 come first; 1080p needs sharper textures and decals, alien
  sprites, more model detail, anti-aliasing, and the pixel-tuned effects (grain, dither, palette, 2-pixel rules) made scalable.

- [x] **The old galaxy is removed; the Milky Way is the only one.** The earlier seeded, infinite procedural galaxy (its
      10 ly cells, its own density noise and settled cores, its sky, its map with the faction regions and density haze,
      the pause menu's OLD GALAXY CAREER / MILKY WAY CAREER switch, the seed's galaxy choice) is gone, and every
      `isMw1` branch with it. New careers start in the Milky Way, docked at its starting station. A career saved in the
      old galaxy (and an exported file from it) moves into the Milky Way when it loads (`src/persist/legacy.js`): credits,
      rank and progress, the ships and their fit, cargo, crew, settings and bindings kept; missions that led to old
      systems, bookmarks, charts, visited marks, bounties, bonds and vouchers there dropped; a stored ship (or a payment
      plan's issuer) at an old port put at the starting station; the old flight dropped, so the ship starts docked; a
      one-line notice, "Your career moved to the Milky Way". A career already in the Milky Way loads as it was.
      *(done, untested in the browser by hand)*
- [x] **A real accretion disk for black holes** (`src/flight/accretion.js`, `render.js` `blackHole`): a volume, not a
      texture, traced through bent light: a thin flared slab of gas from 3 to about 16 Schwarzschild radii, each pixel's ray
      followed past the hole along a Schwarzschild photon path (a table by impact parameter, made once), so edge-on it
      is a bright band with the far side arched over and under the shadow, and a thin photon ring; hotter and whiter
      inward, Doppler beaming (the near-moving side brighter and bluer), streaks and clumps orbiting at Keplerian
      speeds. A lone black hole has no disk, one with a companion star a bright one, Sagittarius A* and other catalog
      holes a faint dim ring. Black holes can now have companion stars (`data/space.json` `binary.primaries`).
      Traced a few rows a frame on the hole's own grid. *(done, untested: checked in Chromium by screenshots and frame
      times only; the companion's stream of gas into the disk is not drawn; the lens stays drawn 3,000 times the
      hole, the rays taken as parallel)*
- [x] **Menu scene 16, Sagittarius A\* (true disk)**: scene 6's shot with the flight's own disk; scene 6 and its painted
      disk are unchanged to compare. *(done, untested: Sagittarius A\* is fed here, as scene 6's was painted; in the
      flight it is the quiet ring)*
- [x] **The menu scene selector stays open**: DEVELOPER, MENU SCENES: choosing a scene no longer returns to the menu's
      first page; the list stays open, the backdrop behind it fades to black and into the chosen scene, and the pick can
      step on and choose again; BACK leaves. *(done, untested: checked by Playwright screenshots)*
- [x] **An audio test page** (`dev/audio.html`; the main menu's Developer page, built on another branch, is to link to
      it): every music track and every sound in the game, each with a play/stop button and a line on where it is
      used or "not in the game yet: meant for ...". The game's score in its three moods, Codex's ten scores (Crush
      Depth with its depth slider), Cosmic Sirens, the original WAV picked from disk; every `FlightAudio.play`
      sound, thunder, the scanner ping, the flight layers held steady, the ship's bed and `synth.js`'s recipes. One
      thing at a time per group, Stop all, a master volume, a dark page in the HUD's colors. *(done, untested: 123
      entries; `tests/audiopage.test.mjs` fails if the audio code gains a sound the page doesn't list)*
- [x] **Music levels, small speakers and four improved tracks** (the player: "in headphones they vary in volume; on
      speakers you can't hear some of them, or the details"): every track measured offline in Chromium
      (`tools/measure-audio.mjs`, K-weighted loudness: 29 LU apart), one table of gains to -17 LUFS-eq
      (`src/audio/levels.js`; now within 1 LU of each other, final peaks under -0.5 dBFS) with a glue compressor, a
      limiter and a bass reinforcement (harmonics of the bass line above 150 Hz) on the bus every track plays through,
      on the audio page and in the game's score; improved explore, Unbounded, Last Stand and Ore Run as separate
      "(improved)" entries beside the originals (`src/audio/improved/`). *(done, untested: by ear; measured by
      `tests/levels.test.mjs` against `data/audio-levels-measured.json`)*
  - [ ] Hear the four improved versions against the originals and say which should replace them (the originals stay the
        default until then), and whether the levels and the small-speaker bass sound right on a laptop speaker.
- [x] **Delivered scores on the audio test page**: every folder in `proposals/scores/` (`score.js`, `score.json`,
      `README.md`) is listed under "Delivered scores" with its name and use, play/stop and a slider per declared input,
      from `dev/scores.json` (`node tools/scores-index.mjs` writes it; `tests/scores-index.test.mjs` fails while it is
      stale). The first is the newer Far Shore (`proposals/scores/far-shore/`; the older one on the page is labeled
      "the first"). *(not yet heard by a person)*
- [x] **Menu polish: the game's name, headings, the Controls frame, nothing outside a frame.** The title reads
      EMPTYFISHTANK over DEEP-SPACE WANDERER (page title too); page headings are underlined as the HUD underlines a
      name; CONTROLS has a bordered frame over the dimmed game (main and pause menus); every option screen's text is
      wrapped or cut to its frame (GAME's note, CONTROLS' help line, the pause lines), the UI layer is never smaller
      than 320×180 (a large UI SIZE on a non-whole scale used to cut the panels off). `tests/menu-layout.test.mjs`.
- [x] **A Back row on the Controls screen** (pad, mouse and keyboard, as on the other option screens).
- [x] **Cosmic Sirens, rebuilt as code** (`src/audio/sirens-score.js`, the arrangement in
      `src/audio/sirens-arrangement.js`): the player's 3 min 15 s recording, section by section (fifteen sections with
      their times from it), as parts that can be switched off, turned up or down, removed or reordered, with a
      seamless loop, mono-safe stereo (the recording's was out of phase; this is not), a dark tone, scheduled on the
      audio clock ahead. On the test page the edited arrangement is kept in the browser and exported/imported as
      JSON. *(done, untested: not heard by an ear yet; the offline render follows the recording's loudness contour
      and its sirens line up in time)*
  - [ ] Hear it against the recording and say what to change (levels of the sirens against the drone, the bass lift,
        which parts to drop), then hand back the exported arrangement JSON to be made the default.
  - [ ] Wire the scores into the game (they are only on the test page): Codex's routing in
        `proposals/audio-score-handoff.md` (explore, planet, mining, giant, combat), and where Last Stand, Far Shore
        and Cosmic Sirens belong (a bigger fight; the edge of the known; the loneliest stretches of deep space).
- [x] **The Huygens Carrier's interior has missing textures** (seen in play): faces inside it (the Keel Gallery and
      the ways in from the pads) drawn without their finishes. Find which and give them their textures.
      *(done: they weren't missing a texture, they were wound the wrong way and culled: both end walls with their
      departure boards, the five lifts' doors and PAD signs, the core's pad 3 door and crew board; tests/keel-textures.test.mjs)*
- [ ] **Landing that follows the ground.** Every vehicle (the ship, the skiff, the rover, and other ships setting
      down) settles at the angle of the ground under it, not level to the world: the terrain decides the landing.
  - [x] A landing angle each vehicle accepts (by its gear: a ship's legs take less slope than the rover's wheels);
        trying to set down on ground steeper than that doesn't work. Say so, and keep the craft from settling, or let
        it slide or tip as the slope demands. *(done, untested: a ship 14°, the skiff 20°, the rover 34°; too steep, it
        says so and slides off downhill)*
  - [ ] What's on the ground counts too: buildings and pads at settlements, fauna, and every terrain element (rocks,
        boulders, outcrops). A craft can't land through or on top of something it doesn't fit on, and rests on what
        it can. *(the boulders count now: a foot on one tips the craft; buildings, fauna and outcrops still to do)*
  - [x] Each leg or wheel finds its own ground, so a craft rests on uneven ground as it would (the hull tilted to
        the contact points, the gear compressing). *(done, untested: four feet each on its own ground, the hull
        tilted to the plane through them, the landing assist leveling to it near the ground; the gear's compressing
        not drawn yet)*
- [x] Controller button styles: Xbox, PlayStation (✕ ○ □ △, L1/R1/L2/R2), Switch (the face buttons as a diamond of
      rings, the one meant filled; L/R/ZL/ZR), generic (the diamonds by position, L1/R1); auto by the pad's name.
- [x] The galaxy map names systems in full; hints and controls set apart with dots.

## Cities that feel alive (planned 2026-12-18, from the user's references; our own style, nothing copied)

**The full plan is `docs/cities-plan.md`** (milestones A to F, costs, open questions); the five items below are its first pass.

Detailed but seen at 320x180; life from systems more than art. Hybrid: a few hand-made hero places, the rest generated from a kit.
- [x] **1. City generator** (v1 done 2026-12-18, `src/city/`, README "Tamsin and the city generator"; Port Merrow on Tamsin first; the street graph and doors are hooks, the alien-script signs' translation takes `o.translate` and is not wired to the player's Parley yet) for settled worlds: districts of towers, blocks and industrial yards round the ports (size by population and economy), instanced on the card; seeded lit-window patterns in a palette per world, faction or colony (a mining colony's own colors, a capital's), roof trims, beacons, signs in several languages and scripts mixed, as real cities have (human languages, and the peoples' own scripts where they live; the translation device reads those).
- [x] **2. City life** (done 2026-12-18, `src/city/life.js`, `src/flight/gpu-city-life-draw.js`, README "City life", `tests/city-life.test.mjs`, pictures `docs/cities/life*.png`; card only, one instanced draw, zero readbacks added; untested on a real card): ground traffic that queues at signals and jams in the rush hours (simulated within 330 m of the player, statistical beyond), cars stopping for the player's rover, flying cars and shuttles on stacked sky lanes (kept off the player's ship), ships landing and leaving on the pads, an elevated monorail on a timetable, pedestrians with a day's routine to the doors (within 170 m), workers and cranes in the yard and at the port, ad blimps with screens in the signs' scripts. *Left:* pedestrians as real sprites (the pilots' sets), turn signals and wheels, giving way inside intersections, the blimps' separate ads on each side, workers at solar arrays, shopfronts' interiors (job 5), and a real card's timings.
- [x] **3. City lights from orbit** (done 2026-12-18, `src/city/lights.js`, `src/flight/gpu-lights-draw.js`, README "City lights, smog and haze", `tests/city-lights.test.mjs`, pictures `docs/cities/lights*.png`, `smogDay.png`, `hazeDusk.png`, `hazeInside.png`, `earthNight.png`; card only, zero readbacks added; untested on a real card): the night side lit from a short list of sites (a generated city, any port by its people and economy, a seeded scatter of towns over the land with highways; Tamsin and Earth), continuous from orbit to the ground (the far level is a box a block, its windows an impostor with the near windows' own lit share), industrial smoke plumes lit by the star, a haze dome over big cities (glow by night, brown by day, thicker inside). *Left:* towns generated on demand (`townPlan` is the hook), clouds hiding the lights, the smoke's sorting, a real card's timings.
- [x] **4. Ambient city sound** (done 2026-12-18, `src/audio/city-ear.js`, `city-sound.js`, `city-synth.js`, README "City sound", `tests/city-sound.test.mjs`, scenes `docs/cities/sound/`, `tools/city-sound-render.mjs`): a distant roar from orbit down, beds by district and hour (traffic, crowd murmur, signs' hum, yard machinery, quiet stacks with a TV through the wall, clubs' bass bleeding at night, rain on the `o.post.wet` hook), 24 spatial voices from the sim (cars with doppler and horns in queues, buses' air brakes and chimes at their stops, the monorail, sky lanes and blimps, people's babble, footsteps and laughter, club doors, lamps, crossing ticks), a street-canyon reverb, the music ducked in dense streets, through the ambience slider. *Left:* nobody has listened to it (measures and spectrograms only), interiors' room tone and door muffling (stage E), real weather, speech tied to stage B2's lines, a real card's browser.
- [x] **A3. City conditions and weather** (done 2026-12-18, `src/city/conditions.js`, `src/flight/gpu-city-wx.js`, README "City conditions and weather", `tests/city-conditions.test.mjs`, pictures `docs/cities/wx*.png`, `docs/cities/sound/storm.wav`): a seeded climate per city and fronts on the clock, wet streets with the neon smeared, rain streaks, fog and low cloud over the towers, grayer daylight, wind in trees and smoke, lightning and thunder, people sheltering and umbrellas, slower traffic, lower sky traffic, the wet hook set, clouds hiding city lights from orbit. *Left:* snow and heat shimmer unseen, slanted rain, cockpit glass, a real card's numbers.
- [x] **City scale from the rover** (done 2026-12-19, `src/flight/beetle-scale.js`, README "City scale", `tests/city-scale.test.mjs`, pictures `docs/cities/scale/`): measured, the city's meters and the lens were right; the Beetle was too big (6.8 x 3.9 x 4.4 m, eye 3.9 m over the road). Now 0.65 of that (4.4 x 2.6 x 2.9 m, eye 2.5 m). *Left:* the rover's chase camera distance (15 m back, 5 m up) is unchanged; the rover bay's hangar and the stow animation were not re-looked at.
- [ ] **5. Later:** hero places hand-built from a Blender building kit (like the trackside kit); walkable shop interiors; taxis and shuttles the player can hire.

## Shipping on Steam

The user's goal (2026-12-16): the game ships on Steam. VR on a Quest 2 comes later. The decided route, in order:

- **Flat Steam game: Electron + steamworks.js**, everything routed through `src/platform.js` (the first spike is `electron/`, see the README's "Desktop build (Electron)").
  The renderer is the game's own page, unchanged; the shell serves the repo over an `app://` protocol (ES modules don't load from `file://`), with `contextIsolation`, no
  `nodeIntegration`, and a sandboxed preload that exposes `window.electronAPI` (saves, fullscreen, quit, Steam hooks). `platform.js` picks its Electron backend only when that exists.
- **Overlay caveats.** The Steam overlay hooks the graphics API of the process; in Electron that is Chromium's GPU process, and it works best with GPU acceleration on (the shell sets
  it) and with the window's graphics on a normal path (ANGLE on OpenGL by default on Windows since 2026-12-21, D3D11 as its fallback: `electron/backend.js`; **re-check the overlay with the OpenGL backend**, and with `--angle=d3d11` if it does not hook). Steam may treat the app as software-rasterized if acceleration is off, and then shows no overlay.
  Test the overlay per OS (Windows first, then Linux/Steam Deck, then macOS), with the game launched from Steam, not from a terminal, and check Shift+Tab, the achievement toast and the
  screenshot key. steamworks.js has its own notes on overlay and Electron (`electron-fix` for the overlay); read them when the first Steam test is made.
- **Background throttling off** (done in the spike: the window's `backgroundThrottling: false` plus Chromium's renderer-backgrounding and timer-throttling switches), so the game and
  its audio don't stall when the overlay or another window takes focus.
- **Saves, achievements, cloud saves through `platform.js`.** Saves: a file in the user data folder, written atomically through IPC (done in the spike; the same `getItem/setItem`
  store the game already uses, so no save code changes). Achievements: `platform.steam.unlockAchievement(id)`, a safe no-op without Steam, so the game can call it everywhere
  (not wired to any game event yet: the list of achievements and their triggers is a design decision). Cloud saves: `platform.steam.cloudSave/cloudLoad` (Steam Auto-Cloud on the
  `saves.json` in the user data folder is the simpler alternative, no code: set it in the Steamworks app config, and decide between the two before launch; conflicts between a
  cloud copy and a local one need a rule, newest wins is the likely one, with the older kept as the backup slot the snapshots already have).
- **Controller first (Steam Input).** The game is controller-first now through the Gamepad API, which Chromium reads. On Steam, Steam Input wraps the pad (and the Deck's controls) and
  presents it as an Xbox pad, so the Gamepad API keeps working; a Steam Input action-set config (menus, flight, walking, vehicles) would give players rebinding and the right glyphs
  (the button styles in the options already switch by pad name; Steam's pad reports as Xbox). Native Steam Input calls through steamworks.js are limited: start with the
  Gamepad API route, add a default controller configuration in the Steamworks partner site, and only go native if rumble or glyphs need it (`platform.rumble` is the swap point).
- **The Windows build on every push (done).** `.github/workflows/windows-build.yml`: an unsigned x64 zip as the artifact `space-wanderer-windows-<sha>` (14 days), Steam off, npm and Electron downloads cached, a fast Linux test job beside it
  (see `electron/README.md`). Still to do: code signing (a certificate: SmartScreen warns until the file has reputation or a signature), a tagged release that attaches the zip, a Linux and a macOS job, and the Steam depot build
  (steamcmd and the app ID as repository secrets) once the app exists.
- **The in-game benchmark (done, first version).** VIDEO, RUN BENCHMARK (`src/bench/`, README "Benchmark"): a nine-scene tour, a JSON report with the card, settings, per-scene frame statistics and the card's timer queries, saved through
  `platform.saveFile` (the desktop build: `<user data>/reports/`; a browser: a download). Weak or missing: the descent through the clouds and the galaxy map were only checked on a software card (SwiftShader), never on a real one;
  the card's time is one number for the whole frame (the renderer's per-pass times are the processor's side of each pass: per-pass card timers would need a query round each pass, which the frame does not do in normal play);
  the drum scenes' lamps blink in a 2D overlay the menu draws and the tour does not; no scene for a race, the ground at night away from a city, or a fight; the report is not yet read by anything but `tools/bench-read.mjs`.
- **VR later.** Stock Electron has **no working WebXR sessions** (Chromium's XR runtime isn't built into it). Options and costs:
  1. **WebXR in the Quest's own browser** (the cheap first test): the game served over HTTPS (GitHub Pages already is), `immersive-vr`, two views from the GPU renderer. No Steam, no
     build work beyond the stereo path. Cost: the stereo layer in the GPU frame (two views, no fixed 320x180), plus VR input. This tells us if a Quest 2 can hold the frame rate at all.
  2. **A custom Electron (Chromium) build linked to OpenXR**: Chromium has an OpenXR backend on Windows; stock Electron's build leaves it out. Cost: maintaining a Chromium/Electron
     build (hours of compiling, a CI machine, every security update re-done). Highest effort, the web code stays as it is.
  3. **A native host**: a small C++ or Rust program (or Unity/Godot shell) that owns the OpenXR session and runs the renderer itself; the game's GPU path would have to be ported off
     WebGL2 (wgpu or Vulkan). Largest rewrite, best control and performance; the sensible end state if the Quest 2 standalone build is wanted too.
  4. **Quest standalone via the browser or a Wolvic/PWA wrapper**: cheapest way to be "on the Quest", not on Steam VR.
  Recommendation: do (1) when the stereo layer exists, ship the flat Steam game first, and decide between (2) and (3) from what (1) measures.
- **What needs the user's own accounts (none done, no account steps taken):** a Steamworks partner account (identity, tax and bank forms, the one-time app fee per game) and the
  **app ID** it issues (put it in `steam_appid.txt` for development, or `SW_STEAM_APPID`); the store page (capsule art in Valve's sizes, trailer, screenshots, description, tags,
  age ratings) and its review; build depots (SteamPipe, `steamcmd` with a build account) and a release branch; **code signing** (a Windows Authenticode certificate, an Apple Developer
  account and notarization for macOS, nothing for Linux); the achievement and Steam Input definitions on the partner site; and a decision on the name, which Steam checks.
  Packaging itself (electron-builder or electron-forge, with the game's files bundled and `electron/` as the app) is the next code step and needs none of these.
- **Open items from the spike:** *(done 2026-12-18: packaging, `electron/build-files.mjs` + `electron/electron-builder.json`, `npm run dist:linux`; F11 reported back, `fullscreen.onChange` in `electron/preload.js` and `src/platform.js`)*
  the shell serves the whole repo folder (a packaged build should bundle only the files the game loads, the same list as `precache-manifest.js`); `window.open` is denied.

- [ ] **A field-of-view setting** (PC players on Steam expect one): when it is added, switch the flat cab and strut art to the reference lens in the same change (`gpu-last.js CABOPT.cabPinned`, built and off; the user's call 2026-12-17), so the rover cab, the ship struts and the visor keep their size on screen instead of shrinking to a window. Today only the free camera's zoom changes the lens, and the cab is never drawn there (comparison: `docs/cab-lens/`).

## Everything on the GPU (for the Quest)

The user's direction (2026-12-16): the game is GPU-first and is to run on a Quest 2 (stereo, high resolution: no processor drawing, no readbacks). **The processor renderer is
now a legacy fallback, kept only while it costs nothing**: it is left working as it is, not extended and not made to match new card work; new effects are card-only; parity
against it is kept only where it is cheap and catches a card bug. The aim is a GPU-only game with WebGL2 as the minimum and WebXR later. What is still drawn by the processor
in the whole game, and what each would take (sizes are rough, a *step* being about what one of the stages above was):

- **The flight frame** (`src/flight/render.js`, `render-post.js`). On the card now: worlds, giants, water worlds, rings, black holes, models and rocks, the race track, the near sea and
  ground, the post effects, the frame's end, and (stage 5c) belt haze, lights, neutron jets, specks and dots, gravity drive streaks. Still the processor's: **worlds the card did not take** (the ground's own
  world: `drawSteps`); **a giant's air** is the card's too (stage 5d: the march, the lightning and the fog by depth), what is left of it is the rings the ring pass cannot hold (the per-model light from the air is per pixel on the card since stage 5f); **the layers' own drawers**: the far stations' and ships' specks, the cockpit's struts and visor, the rocks' far points and the herds are *recorded* by the processor
  (`inOpaque`, `inBlend`) and replayed by the card (the creatures' shapes, the orbit lines and wells, the thrusters' glow, the beams, the dust, the halos, the streaks, the glare, the flashes and the tints are
  the card's own since stage 5e, below); what is left is in the stage 5g note below (a `lensFor`-bent *model*, points in a giant's air); ships' shadows over water and past six at once. One bug-class to keep in mind: every pass that reads the processor's raster first (`F.upload`) is a processor
  frame in disguise; `stats.gpuFrame.syncs` and `readbacks` must stay at 0 for a flight frame, and a test should say so per scene.
- **The interiors and the walking raster (stage 7)** (`src/walk/raster.js`, `render.js`, the rooms, crowd, furniture): a software rasterizer at the picture's size; the biggest piece left.
  Needs the models pass taking the interiors' meshes (they are polygon lists already), the lights as shader data (`lighting.js` has GLSL twins), ambient occlusion (`GpuPost.ao` exists
  and is checked on the flight frame's depth), fog; then no readback on foot. About two stages.
- **The HUD and the panels** (`src/flight/hud*.js`, `hudtiles.js`, `panels.js`, the menus: 2D canvas, text and vector drawing): the cheapest way to the Quest is to keep them on 2D canvases
  and put each on a quad in the world (a texture upload a frame or when it changes), which needs no new drawing code; the real work is making them legible at the headset's
  pixel density and placing them in the cockpit. A full GPU HUD (glyph atlas, vector pass) is a later luxury.
- **The galaxy and system maps** (`galview.js`, `sysmap`, `panels.js`): the faction bubbles' rays and the map geometry already have a card path (`src/render/gpu/bubbles-gl.js`,
  `mapgeo-gl.js`) that reads the picture back into the map's canvas; the labels, lines and markers are canvas drawing. Take the rest of the map the same way as the HUD (a canvas as a
  texture) first, then the lines and discs as instanced draws.
- **`app.js picturePasses` and the page's canvas `drawImage`/readbacks** (`src/render/app.js`): the flight frame's picture effects are on the card inside the frame and its end is one
  `drawImage` of the card's canvas; what still reads a canvas back is any picture that is not the flight frame's own (the camera feeds, the interior, the menu), where bloom,
  FXAA, sharpening and the palette take `getImageData`. With the interior and the feeds on the card these go; the last `drawImage` goes when the picture is presented from WebGL
  to the page or, on the Quest, to the XR layer's framebuffer.
- **The camera feeds** (`src/render/feed.js`, the switcher): a second view of the world drawn to a canvas for a screen in the cockpit. Each is a flight frame at a small size: render it
  with the card into a texture and use the texture on the screen (no canvas at all): this needs the frame to be more than one (below).
- **Coasts and rivers on the ground and the sea** (`coast.js`, ground rings with water in them; the sea over a surveyed coast or shallows): the card's ground refuses a ring with
  water in it and its sea does not draw over a surveyed coast, so Earth's lowlands are the processor's. A coast mask as a texture (a signed distance, made once per cell and kept)
  read by both shaders; about one stage for the ground and one for the sea.
- **The sea's wave spectrum** (FFT): the open sea's waves are worked out by the processor's spectrum and the card draws the mesh with them in its vertex shader; moving the spectrum
  itself (an FFT in a few passes into a displacement texture) is the way to stop that, and is also what makes a long, high-resolution sea cheap. (The details are the sea stage's: to be
  confirmed with its author before it is scheduled.)

**Stereo and VR readiness** (to be checked off before the first WebXR frame):
- *Two views.* `SpaceRenderer.render(ctx, o)` draws one camera into one raster, with module-level `W`, `H` and `FOCAL` (render.js `setScale`) and a single centered principal point:
  a headset's eyes have an off-center projection and a different one each. Make the view a value handed to every pass (size, focal x and y, the principal point, the eye's pose) and
  draw the frame twice (or once into a two-layer target with `OVR_multiview2` where there is one; a Quest 2 browser has it). The shaders already take the picture's size from the
  frame and the focal length from a uniform, but several assume the middle of the picture is the axis (`W / 2`, `n * 0.5`): those become uniforms. Passes that gather a screen-space
  neighbourhood (bloom, shafts, depth of field, occlusion) are per eye and must not read across the two.
- *No 320 x 180 assumptions.* The GPU stages are written for any size (tests check a 1920 x 1080 frame); the processor's side and some canvases (the HUD, the overlays' canvases made at the
  picture's size and uploaded each frame) are not. A Quest 2's eye is 1832 x 1920: the overlay canvases and layers that are uploaded each frame are the first cost, and the passes that sweep the
  whole picture (every `framePass` ping-pongs two float targets) are a lot of bandwidth on a tile GPU: merge passes that can be merged (haze + shafts + fog in one), scissor each to its box,
  and keep the depth as 16 bits where the encoding allows, before counting on 72 Hz. Fixed foveation will help the far field, not the full-screen passes.
- *WebXR.* An `XRWebGLLayer`'s framebuffer replaces `present()`'s canvas (the last pass writes to it, no `drawImage`); the frame loop is `XRSession.requestAnimationFrame`, not the page's; the
  head pose becomes `o.cam` for each eye, so the flight's camera (shake, camera lag, free cam) is a head-relative offset and its screen-space shake is turned off in VR; the 2D canvases (HUD,
  panels) go on quads; the palette and film look are a flat-screen choice and drop out (the film look reads a canvas now). Input is the controllers' first (the game is controller-first: the
  mapping exists), with hand tracking later.
- *Where the cost is.* Everything the card draws costs per eye twice; the passes with a `for` over a march or a grid (giants' air, the sea, the black hole's gas) need a quality tier for VR.

## The main menu and the editor (planned 2026-12-08, in this order)

> **The ship editor is retired (2026-12-15).** Modeling is done in Blender now, brought into the game with
> `tools/model-import.mjs` (exports in `assets/models/<id>/`, see `assets/models/README.md`). `editor/index.html`,
> `src/editor/` and the `tests/editor-*.test.mjs` files are gone, and so is Ship editor on the DEVELOPER page. The
> editor items below are kept as a record of what was built; the open ones are marked retired and will not be done.
>
> **Four developer pages are retired (2026-12-16):** Feed gallery, Ship tester, Ocean preview and Ship layout (`dev/gallery.html`, `dev/tester.html`, `dev/ocean-preview/`, `dev/ship3d.html` with `tools/ship3d-viewer.mjs`), and the staged scenarios they shared (`src/dev/scenarios.js`). `data/ship3d.json`, `src/ship3d/` and the `tools/ship3d*.mjs` checker and DXF stay. The items below that mention them are a record.

- [x] **The main menu and the options reorganized, with real volume settings.** The main menu is Continue, New career,
      Options, Developer; Options is Audio, Video (the old Graphics screen plus the UI's size, the screen fit and the FPS
      counter), Game (the old general options: controller, inverts, reticle, version), Controls, Save data (export and
      import progress), Fullscreen, the same in the main menu and the pause menu; Developer links Audio tests, Ship
      editor, the feed gallery, the ship tester, the fauna calls, the ocean preview, the ship layout, the alien gallery and
      GPU parity (the feed gallery, ship tester, ocean preview and ship layout are retired, 2026-12-16; Speeder racing was added), each with a line while picked, dimmed with a note when its page isn't in the build. Audio has Master,
      Music, Effects and Ambience (0 to 100 in steps of 5, 100 the gains the game always had, a squared taper) and a Mute
      the M key and the SND button agree with, each level kept in the browser and applied to the audio graph live.
      *(done, untested: in a browser by script only: every page and back, the pause menu's options, the gain nodes' values
      per slider, levels kept over a reload; `dev/audio.html` comes from another branch, so its item is dimmed here;
      the score files not yet wired into the game (`src/audio/*-score.js`) will need routing to the music bus
      (`FlightAudio.bus.music`) when they are)*

- [x] **A main menu** when the game loads: Continue, New career, Ship editor, Options (the graphics and controls
      screens), exporting and importing progress; pad, mouse and keyboard as the pause menu. Behind it, a station small
      in the distance with a planet beyond, its lights blinking, under film effects (grain, color fringing, scan lines,
      a slight flicker), in the mood of Alien Isolation's menu but the game's own. A trailer (an attract mode flying
      through the game's places) maybe later. *(done, untested: a spire station 60 km off in front of Mavis 1102, the
      camera drifting; New career asks with No picked and offers the export first, and starts over in the same
      galaxy; Ship editor opens `editor/index.html`, dimmed with a note while the build has no such page; the walk's
      touch controls out of the way under it; Main menu on the pause screen; `?skipmenu` straight aboard)*
- [x] **Five main-menu backdrops, one picked at random each time the game opens** (never the same twice running; the
      last in localStorage), the film look, the title and the items as they were, the slow drift in each: 1 Sagan Spire in
      front of Mavis 1102 (as it was); 2 Tsiolkovsky Station over Earth's lit limb, Africa below; 3 an outpost at Pluto
      with Charon and the Sun a bright point beyond; 4 Earthrise over the Moon's cratered ground, black sky, Earth half
      lit; 5 the air at Sagan Spire, its pads' traffic arriving and leaving, Aero-glints and Vesper Rays about.
      `?menuscene=1..5` (or an id) picks one for testing; the scene showing is on `<html data-menu-scene>` and
      `window.__menuScene`, not on the menu. *(done, untested: checked by Playwright screenshots only; Charon is drawn
      three times its size and Earth in scene 4 six times, to read at 320×180; scene 5's 3D is drawn eight times a
      second, about 30 ms a frame; the Huygens Carrier was tried for it and left, its envelopes hiding its deck)*
- [x] **Ten more main-menu backdrops (15 in all) and a scene selector.** 6 Sagittarius A* (the lens bending a core's
      crowd of stars and a hot disk into a ring, a ship for scale); 7 a station at a generated black hole, a companion
      star lensed into arcs; 8 Saturn's real rings in perspective, a refinery orb in front; 9 the deep of Mavis 1102,
      Knockbells glowing green, lightning webbing across now and then; 10 an asteroid belt outpost, a miner working a
      rock; 11 Sirius, a station silhouetted against A, B a point beside it; 12 a ship in a hangar, the camera circling
      it; 13 Jupiter with Io crossing, a habitat cylinder; 14 Luna's drum and a queue of ships slipping into its slot; 15
      Earth eclipsing the Sun, the ring of light through its air (the flight's worlds draw none round a disc lit from
      behind: added for the menu in `menurender.js`, no other view changed). DEVELOPER, MENU SCENES: the numbered list,
      choosing one fades the backdrop to black and the new scene in (half a second each way, no reload); `?menuscene=1..15`
      and the random pick (never twice running) take all fifteen. *(done, untested: checked by Playwright screenshots
      and frame times only; liberties with scale: Sirius B brought in from 20 AU, Jupiter 3 times and Io 3.5 times their size,
      the Knockbells a few hundred meters off, Saturn's station 21,000 km over the ring plane; scene 12's 3D is about
      28 ms a frame at 8 a second, scene 5's older cost being about 30)*
- [x] **The editor, with a prefab library at its core** (`dev/` page, linked from the main menu): objects made of parts
      (boxes, wedges, cylinders, hull sections from outlines), moved, rotated, scaled, mirrored and grouped; any object
      saved as a prefab and reused, every copy following its prefab unless unlinked; snap points on objects to join
      them; whether each is solid (collision) and its mass. Your designs in their own folder (`designs/`), not
      `proposals/`; drafts kept in the browser, Export writing the files. *(done, untested: the page is
      `editor/index.html`; Export downloads the files, for you to put in `designs/<id>/`)*
  - [x] Its core (`src/editor/`, no page yet): designs of parts, groups and prefab instances; the primitives, sweeps
        (a profile along a path, scaled and twisted) and chamfers; moving, turning, scaling and mirroring in world,
        object or camera space about a pivot; coordinates typed in, rounded to a chosen tolerance, and the snap nudge
        (exactly the snap increment, nothing rounded); snap points and joins; solid and mass; prefabs (nested,
        unlinked, carried between designs); undo and redo; saving, and the export as a ship proposal. *(done,
        untested: the page is built on it next)*
  - [x] Its page (`editor/index.html`, `src/editor/ui/`): perspective, top, front and side views (one or four) drawn
        by the game's own rasterizer and finishes, at the window's resolution or the game's 320×180; a grid, the axes
        and gizmos (move, rotate, scale, by axis, in world, object or camera space); objects, faces and edges picked;
        positions typed in to a tolerance, the snap nudge (buttons and keys), turns by an angle about X, Y or Z in any
        space and pivot; primitives, the sweep (a profile picked or drawn, a path of points, scale, twist, caps), the
        chamfer; duplicate, delete, group, mirror; snap points and joins; solid and mass; prefabs made, placed, edited
        (every copy following) and unlinked; undo and redo; drafts autosaved in the browser, Open, Save, Export and
        Import, Export for the game; a help overlay. *(done, untested)*
  - [x] **Reference images** under the Top, Front and Side views (a picture per view from disk or from the concept
        art in `assets/concepts/ships/`; position, scale with a two-point set-scale helper, turn, opacity, flip, show,
        lock, behind or in front; saved with the design, kept out of Export for the game). *(done, untested)*
        - [-] RETIRED: A reference as a camera-facing plane in the perspective view (optional, not built).
  - [-] RETIRED: Left from its review (minor): Stop after an undo or redo during Play leaves the axes at the played angle (and
        it's saved); Export for the game names the folder and finishes after the design's first name, not its
        current one; a fresh page shows "saving…" while nothing is being saved; the README says camera-space Z
        points toward you (it points the way the view looks).
- [x] **Textures in the editor:** the ship finishes are 16×16 palette tiles, so a pixel painter: add, paint, recolor,
      delete a finish, and apply it to a part or a face.
  - [x] Its core: finishes in the game's own format, pixels painted and filled, palettes edited, a finish applied to
        a part or a face; a texture library exported to a file and imported elsewhere; the game's own finishes
        brought in from a ship's `materials.json`. *(done, untested)*
  - [x] On the page: the design's finishes and the texture library (kept in the browser), new, duplicate, rename,
        delete; a pixel painter (pencil, fill, picker; palette colors by hex, added, removed; a tiled preview;
        tileMeters, glow, glass); applied to parts or faces and seen in the views; the library exported to a file and
        imported in another browser; the game's own finishes copied in. *(done, untested)*
- [x] **Everything in the proposal format opens in the editor, and Codex's pack with it** (`proposals/codex-editor-assets/`:
      fourteen models, 114 finishes, Codex's own editor for reference). *(done, untested)*
  - [x] Import (core, `src/editor/proposal.js`): a proposal's geometry and materials as a design, turned into the
        editor's frame (Y over, loops turned round, outward kept); the exterior gathered into named parts by its ids'
        stems, names or editorId and by what touches, points welded; every fitting the pack uses a part (beveled and
        plain boxes, panels with a depth, flat polygons), the interior's in a group for each room; each face's finish
        kept and the finishes added; rooms, portals, windows, interactions, ladders, shafts, landmarks, spawn, every
        other field, unread records, actions and wiring kept untouched and written back by the export, which writes a
        fitting still its shape as its record. Tested on all fourteen models and the game's proposals: import, export,
        the same records within rounding, the same finishes, the kept data back, the frame turned the right way.
        *(done, untested)*
  - [x] The Catalog on the page: one click opens any of the pack's models or the game's own proposals as a new design
        (the current one kept); Import from the game picks a geometry.json and its materials.json from disk. Big ones
        stay usable (the tree makes only the rows in sight; each part's polygons kept between redraws); a draft too big
        for the browser's storage is said to be and the other drafts are left alone. The Latchwing, the biggest, opens
        in about a quarter of a second and redraws in under a tenth. *(done, untested)*
  - [x] **Game assets in the Catalog:** every 3D thing the game builds in code (ships and cockpits, the eight station
        kinds, the aerostats, the bastion, the settlement, the skiff and the Beetle, the fauna at four frames, the loose
        objects and ground details) opens as an editable copy (editing it doesn't change the game), in meters, Y turned
        over, plain colors as plain finishes, lamps and glass kept; Spar's own `spar.json` opens too. The review's fixes
        with it: drafts seen across tabs, a lost texture library said so, an empty room's group, every proposal file
        kept, the catalog's drafts named by source, the missing-materials message kept. *(done, untested)*
  - [x] The pack's finishes: one action adds them all to the texture library (the same one not doubled, a different
        one of a taken name kept under a new name), to paint and apply. *(done, untested)*
  - [x] Cutaway and deck views: the rooms drawn as the game builds them, seen from inside; a cut along any axis
        (clipped, the hull opened, its outline drawn), picking and editing what's inside; the deck view, the top view
        looking down into a deck's rooms. *(done, untested)*
- [-] RETIRED: **Union and cut:** parts merged into one object, the faces buried inside removed and the seams joined; one part
      cut out of another (windows, door openings, intakes).
- [-] RETIRED: **Axes:** an object's rotation axes shown in the editor and working in the game: a station turning on its axis,
      a thruster gimballing on its own within limits.
  - [x] Axes as data on objects, with limits, a speed and a preview angle (`src/editor/axes.js`), and in the export.
        *(done, untested; shown in the editor's page and working in the game still to come)*
  - [x] Shown in the editor's page: a ring and an arrow on the axis, its limits drawn, its turn previewed with a slider
        or played at its speed. *(done, untested; working in the game still to come)*
  - [-] RETIRED: When this stage comes, read Codex's format for the same thing first: the `drives` in
        `proposals/codex-editor-assets/catalog-assets/*/editor-wiring.json` (the Latchwing's twin drives: pivot, hinge
        axis, travel limits by gear, the parts that move, the exhaust) and its editor's
        `proposals/codex-editor-assets/editor-source/ship-editor/drives.js` and `wiring.js`. The editor already keeps
        each proposal's `editor-wiring.json` and writes it back untouched.
- [-] RETIRED: **Wiring:** switches, buttons and panels (prefabs too) wired to what they work: lights on and off, a door or the
      rear hatch opening, a thing activated; with interlocks (a hatch that won't open unless another is shut) and
      sequences (cycling the airlock: the inner hatch shut, the chamber emptied, the outer hatch opened), each step
      timed. Written as the hull controls the game already runs (`src/ships/controls.js`, as the Latchwing's), so a
      wired ship works on board as soon as it's in. Read Codex's wiring format first, as the reference:
      `proposals/codex-editor-assets/catalog-assets/*/editor-wiring.json` (nodes, links, surfaces, drives, components;
      the rover bay's is the fullest) and its editor's `editor-source/ship-editor/wiring.js` and `drives.js`; a
      proposal's `editor-wiring.json` is already kept by the editor and written back as it was.
- [-] RETIRED: **Parts from CAD:** import DXF meshes (3DFACE, polyface meshes, MESH), STL and OBJ (solids converted to a mesh
      in the CAD program on export, kept coarse), the units read and scaled to meters, points welded, faces turned
      outward and flat triangles merged back into faces; 2D polylines as sweep profiles; re-importing a revised part
      keeps its place and finishes. And parts exported back out as DXF.
- [-] RETIRED: **Stairs and ramps:** floors that slope, walked smoothly (stairs drawn as steps), headroom kept, the crowds
      using them; drawn into floor plans in the editor. Ladders and lifts already work.
- [-] RETIRED: **Interiors in the editor:** floor plans per deck (rooms, floor and ceiling heights, doors, windows), fittings
      placed from the prefab library, and a walk-through. (A proposal's rooms are shown, kept and written back now,
      the deck view looks down into them, and its fittings are parts in a group for each room; editing the rooms
      themselves is still to come.)
- [-] RETIRED: **Test flight:** from the editor, the game opens on a sandbox with the ship as it stands (at a station or near a
      world, the career untouched), Escape back to the editor; the ship's mass, thrust, cockpit eye point, gear and
      weapon mounts set in the editor.

## From Codex's December review (2026-12-02)

Checked against the code: see `claude_review/Space-Wanderer_Claude_Reply_to_Codex_2026-12-02.md`. In this order.

### Correctness bugs (confirmed)
- [x] The Wanderer sandbox writes the playable career (`save()` and the page-hide save ignore `game`). *(done, untested)*
- [x] Stowing the rover saves mid-way: the flight saved with the rover still out, the cargo already in the hold.
      Save once, after the whole stow. *(done, untested)*
- [x] The terrain cache keys a body by its local ID (`p0`), so another system's ground can be drawn. Key it by
      system, body and terrain revision; check the dressing and texture caches the same way. *(done, untested)*
- [x] A ship can set down on a water world: make it all sea to the flight, as the map says. *(done, untested)*
- [x] A few settlements stand on open water (about 1 in 300): pick a dry site, keeping the port's ID. *(done, untested)*
- [x] The atlas counts `earthlike` (the generator says `earth_like`), so earth-like worlds don't count as water. *(done, untested)*
- [x] The Beetle's leftovers are a bare number: a pallet's minerals become lab samples after a refit. Keep them by
      kit or commodity, with the fraction. *(done, untested)*
- [x] A hovering lab gathers: gathering needs the wheels on the ground. *(done, untested)*

### Resuming
- [x] Probes in flight, the coverage so far, a ship on its way to the rover and the rover's return to the helm are
      lost on reload: save them, or cancel them plainly on loading. *(done, untested)*
- [x] Reloading inside a job on foot drops the encounter: a checkpoint at entry. *(done, untested)*
- [x] An export of the real game's progress (career, flight, fleet, discoveries), with the same checkpoint. *(done, untested)*

### The Beetle as a vehicle you sit in
- [x] Six-wheel steering from one curvature: front and rear axles in counter-phase, the middle straight; the
      path and the wheels agree. *(done, untested)*
- [ ] The cab drawn in 3D through the lit cockpit pass (seat, wheel, console, canopy pillars), from the model's
      own eye point; the wheel turns with the steering.
- [x] The aft camera from the model's lens (now 0.30 m, the housing ~1.1–1.2 m up), on its own monitor. *(done, untested)*
- [ ] The suspension solver in the game: each wheel on its own ground; parked entry kneels, opens, boards,
      seals and rises.

### Water, fauna, the giant, the galaxy
- [ ] **The oceans, reworked toward Codex's** *(on hold; to come back to)*. Today's sea reads as a blur of moving blue
      haze: the water can hardly be seen. Codex's ocean (`proposals/damian-helm/` and `proposals/ocean-world/`; the fly-over page `dev/ocean-preview/` is retired)
      is the look to start from: the sea plainly visible, its wave textures there across a wide
      stretch of it, and looking like it belongs to the game. Bring its textures and wave trains into the sea we have,
      with far less haze, and keep from ours the waves glowing where the star or a moon shines through their crests (as
      in Sea of Thieves). Your notes on the preview first, then the work. Still open from Damian's sea as built: the
      frame time near the surface (on a real card: SwiftShader only so far) and the cumulus (a 3D one); the Blackwater storm is the card's (stage 3b, job 3).
- [ ] A test coast: one shoreline field (height, sea level, depth, distance from shore) for the map, the
      landing and the renderer; swell, foam and run-up at rover height.
- [ ] A habitat and one coastal animal that forages, rests and shies from headlights; a lab objective to find it.
- [ ] The painted red gas giant: an atmosphere (pressure, wind, cloud layers) shared by the renderer and the
      flight, a guided entry, a climb-out corridor. Then the first atmospheric sampling contract. *(the sampling
      contract done, untested: down to a band (1, 3 or 6-ish bar), the scoop out, held there; aerostat boards offer it
      most)*
- [x] The finite Milky Way as a versioned world model in its own profile (see the finite galaxy item below). *(done, untested; its saves keep the `terrarium.mw1.` keys and the `milky-way-v1` tag)*
- [x] Split `src/ui/pilot.js`: the rover's entry, stow and sampling first. *(done, untested: its fit, kits, gathering,
      the ship's recall, unloading and the wave scanner are in `src/ui/pilot-rover.js`; boarding and stowing stay, as they
      change what you're flying and the panel)*

## Decided 2026-12-05 (the galaxy, terrain, HUD)

### The new galaxy (replaces the galaxy-map items you listed; following the galaxy map spec and the density file)
- [x] A new galaxy, the Milky Way, for new careers. Z is height (the
      third coordinate); Sol at (0, 0, 0) on the grid; the core 26,000 ly away; the bar's near end at +28°
      galactic longitude; arms placed from published maps (two major, two minor, the Orion Spur through Sol);
      a thin and a thick disk and a sparse halo. *(done, untested)*
- [x] Star counts per ~20 ly cube drawn at random around the density (seeded), scaled by the cube's volume; the
      project's own integer hash, not Math.sin, so every browser builds the same galaxy. *(done, untested)*
- [x] The galaxy map per the spec: 140,000 ly zoom-out, the zoom tiers of stars, labels, stems and footprints, the
      powers-of-ten grid, Sol and the selected system exempt from culling, the grid 1 ly under a selected system.
      *(done, untested: src/flight/galview.js works it out, src/flight/galmw.js and src/render/galmacro.js draw it, on
      the Canvas 2D; a budget of 3,000 stars loaded a few cubes a frame; the whole galaxy cast from its density map on
      the plane plus 24,000 proxy points, faded in from 150 to 1,000 ly; the arms, Sol, Sagittarius A* and the settled
      regions named zoomed out; every catalog star found by the search at any distance, the map flying there)*
- [ ] Real star systems, added in passes (nearest and best known first): ~~Alpha Centauri, Sirius, Barnard's Star,
      Wolf 359~~ ~~Lalande 21185, Luyten 726-8, Ross 154, Epsilon Eridani, Lacaille 9352, Ross 128, Epsilon Indi, 61 Cygni,
      Procyon, Tau Ceti, Luyten's Star, Teegarden's Star~~ *(second pass done: values from the papers' published numbers, uncertain ones
      named in the data; none settled; screenshots in docs/real-systems/)* Still to come: Ross 248, EZ Aquarii, Struve 2398,
      Groombridge 34, DX Cancri, GJ 1061, YZ Ceti, Kapteyn's Star, Lacaille 8760, Kruger 60, Wolf 1061, Van Maanen's Star, Altair, Vega,
      Fomalhaut ... *(first pass done: Alpha Centauri A and B, Proxima Centauri with b, c and d, Sirius A and the white
      dwarf B, Barnard's four worlds, Wolf 359: data/realsystems.json, src/space/realsys.js, the binaries on their
      published orbits; stations at Alpha Centauri and Proxima only; screenshots in docs/real-systems/)* ... then
      Betelgeuse, Polaris, Sagittarius A*. Zeta² Reticuli with LV-426 in it, where it really is.
- [x] The Milky Way in the sky of its systems: the band from the galaxy's light as seen from where you are (the
      density summed to the galaxy's edge through the dust: bright toward Sagittarius, a dark rift along the plane,
      dimmer toward the anticenter, a glow over one side from the rim), the core in its true direction, the
      catalog's stars by their real magnitudes from anywhere (Sirius the brightest from Sol), and a system's own
      frame (Sol's ecliptic) turning all of it. *(done, untested)*
- [ ] The Milky Way's sky, what's left from review: along the plane the band is flat away from the core, the
      anticenter brighter than Aquila or Centaurus (the dust's inward boost makes inner sight lines opaque early: tune
      it, and give the arms' tangents more young starlight); in surface scenes the band sits below the horizon from
      every world (give each world a sky orientation); the first sky in a crowded region takes up to about half a
      second on arrival (warm it while the jump charges); the catalog lacks Achernar, Hadar, Acrux, Mimosa and
      Orion's belt.
- [x] The flight view is drawn mirrored (its camera takes right as up × forward, a left-handed frame; the system
      map's 3D views are right-handed): Earth's continents, the real sky and the planets' turning all show as in a
      mirror. Make the flight camera right-handed throughout. *(done, untested)*
- [x] Mavis 1102 in a system of its own: not Sol, not a well known star. *(so it is: the nearest settled generated
      system to the start with a gas giant (`mavisAt`, src/space/authored.js). When the Milky Way comes, keep it to a
      generated star, clear of the real ones.)*
- [ ] Permits, as Elite has them: some systems need one to enter (Sol among them), earned or bought; the galaxy
      map shows which, and a jump without one is refused.
- [ ] Careers start in one of a few chosen systems (not Sol): real or generated, settled, with plenty to do (a
      station or two, settlements, worlds to land on, a belt or rings, work on the boards).
- [ ] The renderer on the GPU (WebGL) if it can be done, keeping the pixel look. *(stage 1 done, untested on real
      graphics cards (tried only on SwiftShader, the processor standing in for one): GRAPHICS → RENDERER: GPU, by
      hand only, SOFTWARE the default; the stars, the solid worlds without rings, their air and the specks among them
      drawn by WebGL2, the same pixels, where it's quicker than the processor; no WebGL2, a lost card or a failure and
      the processor draws the frame. Stages 1 (the giants) and 2 (rings and ringed worlds) are done too; next the seas and
      clouds from orbit, then proving it all on real cards and an AUTO.)*

### Terrain and the rover (the terrain/SRV spec, adapted to the 3D planets the game already has)
- [x] Ridged spines and stamped craters in the height function, the craters the texture draws; a shared slope;
      seeded by system and body. *(done, untested)*
- [ ] The six-wheel chassis as data: counter-steering, grip by gravity, a slope limit, each wheel on its own ground.
      *(counter-steering, grip by gravity and the slope limit (34°) done, untested; each wheel on its own ground is the
      suspension solver's, above)*
- [x] The rover rolls and pitches in the air (thrusters), the player leveling it before touchdown. *(done, untested)*
- [x] The wave scanner on the rover's dash, with directional sound. *(done, untested)*

### HUD and controls
- [x] The radar: check the flip (it looked flipped top to bottom and turned 90° anticlockwise). *(done, untested: it read the blips against the ship's axes in the frame it flies in, a world's turning frame or a station's, so it turned with that frame; now the world's axes)*
- [x] Automatic leveling near the ground: a switch on the ship's panel (FUNCTIONS). *(done, untested)*
- [x] Chase view: the reticle, the horizon line and the speed fence placed for the chase camera, along the way
      the ship is moving. *(done, untested)*
- [x] The hardpoint dots orange. *(done, untested)*
- [x] Hardpoints out and in with X; a setting for whether the fire triggers put them out. *(done, untested)*
- [x] A compass for flying near worlds (a heading tape along the top of the view, as Elite's). *(done, untested)*
- [x] The hardpoints' HUD when they're out, as Elite's: curved brackets either side of the reticle, the primary
      group's weapons down one side and the secondary's down the other, each with its ammunition or charge. *(done, untested)*
- [x] Hardpoints sized (small, medium, large, huge) and slots sized the same; a weapon fits a slot its size or
      bigger; more than one kind of weapon on a ship; weapons bought, sold and moved between slots at a station's
      outfitting. *(done, tested: each ship type's hardpoints have sizes and places; each holds its own weapon (src/flight/loadout.js); old saves' one laser is made over onto each hardpoint; the OUTFIT tab is folders: hardpoints, utilities, and the other slots, each a level down, with the controller, keys and mouse on one model (src/flight/outfitmenu.js), docs/outfitting/. Left: the mounts are still ship-wide; fire groups still hold "the weapons" and "the mining laser" as two items; no ship has a huge hardpoint yet)*
- [x] A fire groups panel, as Elite's: each weapon set to the primary trigger, the secondary or neither, in groups. *(done, untested)*
- [x] Weapons fire with a little jitter and spread rather than dead straight (to be gone over). *(done, untested)*

### Flora
- [ ] Plants on worlds with life at a larger, livelier scale than Elite's, toward No Man's Sky's in time: whole
      biomes (forests, fields, reefs), plants of every size, made from rules per world.

### Mavis 1102's fauna (from your sheets, once the giant is in a good spot)
- [x] Aero-glint, Vesper Ray, Keelhook, Knockbell, each from its sheet (`assets/concepts/fauna/<creature>/<creature>-sheet.webp`), at its
      pressure: the Aero-glint's adults huge (56 m) with their spawn as swarms of specks round them; the Keelhook gripping
      hulls in the storm; the Knockbell's double knock its vanes snapping shut. *(done, untested)*
- [x] **The Knockbell from your Blender model** (`assets/fauna/knockbell/`, `KNOCKBELL_HANDOVER.md`): imported (`tools/fauna-import.mjs`: bones, morphs, motion), both levels
      by distance, posed on the processor and drawn by the models' pass on the card (`src/flight/gpu-skin.js`), your motion, height formula, spine, glow; its double knock is
      the two snaps a second apart (no other call). The procedural one is archived (`src/flight/fauna/archive/knockbell-procedural.js`, `?knockbell=procedural`).
      *(done; pictures in `docs/fauna/knockbell/`; `tests/knockbell-model.test.mjs`)* Left rough: a creature coming out of the haze is not faded (drawn whole at its edge,
      where it is under four pixels, so it shows as its dot first); the glow's lights on the processor are placed by its rest shape, not the swaying spine; the posing is on
      the processor (a full level about 0.8 ms and 1 MB a frame): the bones and morphs could move into the vertex shader for the Quest's two eyes.
- [ ] More fauna from the Blender session, by the same importer: copy a folder into `assets/fauna/<id>/` with `assetType: "fauna"` and run `node tools/model-import.mjs <id>`; a new
      creature needs its own pose and motion module (as `src/fauna/knockbell-*.js`).
- [ ] Shapes made before the sheets were found, kept to reuse for more fauna (`src/flight/fauna/`): a manta-like
      flyer, 9 m (`mantaMesh`, the first Vesper Ray); a hooked beetle-like hanger, 3 m (`hookbeetleMesh`, the first
      Keelhook); a jellyfish-like drifting bell, 4 m (`driftbellMesh`, the first Knockbell); a great ribbed bell, 56 m
      (`veilbellMesh`, the first Aero-glint adult).
- [ ] **The Crush-Anchor** (your sheet and canopy view, `assets/concepts/fauna/crush-anchor/`; Mavis 1102's deep crush fauna): 12 m, in the dark at 20–45 bar (about
      150–200 km below the cloud tops, past the light), reached only with a deep-atmosphere or abyssal hull. A long
      armored body, a heavy wedge head, curved gravitational anchor arms, glowing pressure sensors and pulsed jet
      vents down its flanks. Drifts, then strikes; it clamps onto a hull with its arms, its weight and the pressure
      working on the ship together. Heard before it's seen: a low-frequency pulse. Seen through the canopy in the
      storm's lightning, debris whirling round it.

## Places made by hand

- [ ] **Mavis 1102** (the painted red gas giant): built and bookmarked; flying in its clouds (the air and its cloud
      layers drawn, done, untested in play); an aerostat, Sagan Spire (built, solid, its pads landable, done, untested
      in play; docking, its boarding tube and services done, untested in play; its traffic and its ring promenade
      concourse done, untested in play); a second aerostat, the Huygens Carrier (the twin-envelope carrier, with
      its traffic and the Keel Gallery concourse: done, untested in play); lightning and its thunder (done, untested); then an aerostat
      station in its atmosphere once the giant works properly.
- [ ] **An ice giant beside Mavis 1102**: the next world out from Mavis 1102, in every galaxy, as an ice giant:
      light blue and turquoise with white bands and touches of other colors here and there. It keeps the generated
      system's name for it. (One like it was seen in Codex's preview, whose galaxy is new at every load, so that one is
      lost; the pause menu now shows the galaxy's seed, so a world seen again can be found.) A close match found since:
      Wren 4061 g, an ice giant of 10.61 Earth masses, 29,113 km across its radius, 0.51 g, 161 K, a day of 16.1 hours,
      tilted 16°, no rings, one moon; pale blue with white streaks and bands.
- [ ] **The family system, Acqueline-0910** (named for its star), the one you customize in full, with more worlds
      and features to come. Agreed so far:
      - Near where careers start, not hundreds of light-years out.
      - A bright, massive white A-type star (as Elite's GD 140; scoopable), with a white dwarf companion inside
        its planetary nebula (the painting's haze: oxygen green toward the middle, red-purple hydrogen at the
        rim), as Sirius A and B but with the nebula still glowing. The A star is **Acqueline-0910** (1.999
        solar masses); the white dwarf is **Sevryn-1101** (0.993 solar masses).
      - Mavis 1102 in the A star's habitable zone; the four creatures from your sheets live in its air.
      - **Damian 1020** *(placed and drawn, its swells, done, untested in play; its life, port and concourses to
        come)*, a water world, a moon of Mavis 1102 on a tilted orbit so the rings show open from its
        seas, with flora and fauna of its own (seeded life, as a mystery), and the ocean spaceport from your
        concepts. Its numbers to settle.
      - The stations named for people who changed humanity (names to choose together).
- [x] **Sol**: the Solar System made in full, everything in it. The Sun; all eight planets; the dwarf planets
      (Ceres, Pluto and Charon, Eris, Haumea, Makemake and the rest); every major moon and the many small ones;
      Saturn's rings and the other giants' ring systems; the asteroid belt, the Trojans and Hildas, the near-Earth
      asteroids; the Kuiper belt and the scattered disc; the Oort cloud far out. Real sizes, orbits (their
      eccentricities and inclinations, at an epoch) and looks, placed where Sol is in the galaxy (with the finite
      Milky Way, or as a named system until then). *(done, untested: the Sun; the eight planets; the dwarf planets;
      sixty-odd moons, the major ones and many small; Saturn's real bands and gaps, and Jupiter's, Uranus's, Neptune's,
      Haumea's, Chariklo's and Quaoar's rings; the main belt's families clear of the Kirkwood gaps, the Trojans and
      Hildas with Jupiter, the near-Earth asteroids, the Kuiper belt with its plutinos, the scattered disc, the Oort
      cloud's near edge (2,000 to 5,000 AU; beyond, the sky); real sizes, Kepler orbits and IAU poles, the planets where
      they are on 2026-12-06 when a career begins; at the Milky Way's origin, its frame the ecliptic; its ports placed
      by hand. The looks done too: every look sol.json names, in a registry of looks (`src/render/looks.js`) that
      Mavis 1102 and Damian 1020 are in too, unchanged; the giants' real bands, storms and weather, Venus's and Titan's
      hazes, Earth's real continents and seas from Natural Earth's map (`tools/earth-map.mjs`), the Moon's maria, Mars's
      markings and caps, the moons' and dwarfs' own faces, the real craters stamped in the ground. Haumea is drawn
      round: its elongated shape waits for the renderer and the ground to take ellipsoids.)*

## Requested (the latest list)

### 2026-12-06
- [x] **Oriented to the pad to dock, and the pad in the radar's place:** manual docking asks the ship to lie along the
      pad and be level with it, within a tolerance; within a distance of the pad given, the radar morphs into it, the pad
      held still and the ship shown over it in 3D, live, as it hovers and lines up. *(done, untested)*
- [x] **Holograms that show only what faces you:** the target's and your ship's holograms drawn as solid holograms,
      only the side toward the viewpoint; a targeted world's hologram without the scan-line look, its north up. *(done, untested)*
- [x] **The rover deployed only at ports on the ground:** not from a station in space, an ocean port or one on the
      water, or an aerostat in a giant's air; only from a port standing on terrain (a settlement, a surface station). *(done, untested)*
- [x] **The glide after dropping from gravity drive at a world:** dropping out toward a target on a world (a port, a
      settlement, a marked spot), the ship glides on down toward it in its own fast, steep descent, the controls
      limited to steering it; the glide ends by itself once it's come near the target. Worlds only. *(done, untested)*
- [x] **Asteroid belts to go to:** now they're only on the system map (not in the 3D system: nothing to drop to). Make
      each a place: clusters along it to drop out at from gravity drive, the rocks to fly among and mine (ice, or rock and
      metal, as the map says), resource extraction sites and pirates as in the rings, and an outpost in a hollowed rock. *(done, untested)*
- [ ] **A hurricane ocean world:** one ocean the whole way round under a storm that never ends: a world-wide cyclone,
      its spiral bands and a calm eye to come down into, lightning everywhere, swells hundreds of meters high, spray and
      rain on the canopy, the wind shoving the ship about (the giants' wind and buffeting, brought down to the sea).
      Ports: platforms anchored in the sea (your ocean platform concepts), or a station in the eye.
- [ ] **More kinds of world** (suggested): a lava world, tidally heated (a cracked black crust over glowing rivers,
      eruptions, heat that limits how long you stay low; your geothermal dome); a tidally locked world (a burning day
      side, a frozen night side, settlements along the twilight band between); an ice moon with geysers (an ocean
      under its crust, plumes jetting into orbit to scoop from); a spore jungle world (a living canopy, drifting spores,
      bioluminescent nights); a dune world (sand seas, storms that close the view; your canyon spaceport); a crystal
      world (glassy plains fused by impacts, light split into colors); a shattered world (a planet broken into pieces
      orbiting together, stations on the pieces).
- [ ] **Space elevators** (a concept): a tether from a port on the ground up to a counterweight station in orbit,
      climber cars running up and down it with cargo and people, lights along it into the sky; to fly alongside, dock
      at its stations top and bottom, ride a car. On a gas giant, the tether's foot an aerostat in its air (Sagan
      Spire's kind), hauling up what's skimmed and sampled from the clouds without a ship having to.
- [ ] **Methane worlds:** a new kind of world, its air and seas methane (orange haze, hydrocarbon lakes), for the
      fauna and the ports below to live on.
- [ ] **The Voraxis as chitinous creatures** (from your Voraxis sheet): armored, chitin-plated, to be met on such worlds.
- [ ] **A ground station, the octagon bastion** (your design): an octagonal industrial barrier wall; from the top of each
      side a faceted energy shield rising and curving inward to an upper octagon frame, a mechanical door in it for
      ships to come in through; four evenly spaced pillars from that frame up to a watch tower; a turret on each of the
      wall's corners against hostile fauna. A military base's size (2 km across, a base inside: pads, hangars,
      barracks, a command block, tank farms, radar, roads); small outposts a single bulb, 300 m. Two styles of tower: the
      pillars climbing in to the watch tower; or straight up, the tower a canopy over the opening, a small station
      of its own over the canopy's whole width (decks of lit windows, a roof pad, a comms mast), a ship coming in under it
      between the pillars and down through the iris once it's been given clearance. *(the models built:
      `src/flight/bastion.js`; to place on methane worlds, ships landing in through the door, the turrets firing on fauna)*
- [ ] **Touch controls, redone to your layout.** Waiting on the layout you're drawing up.
- [x] **A cursor on the system map and the world view.** A round cursor moved with the stick picks things on
      screen, instead of cycling through them one by one. Over something, it splits and morphs into the four corner
      brackets used now. Plotting a course to a world or station from the system map is a hold of A, with the
      filling ring the galaxy map uses. *(done, untested)*
- [x] **Controller prompts everywhere while a pad is connected.** Every function shown on screen names the
      controller's button, not the key. *(done, untested)*
- [x] **Up to 10 lettered fire groups (A–J).** In each, any weapon or utility fitted (guns, the mining laser,
      chaff, shield cells, the heat sink launcher, the ECM) goes on 1 (the right trigger), 2 (the left) or neither. *(done, untested)*
- [x] **The Vesper Ray in game,** to look at (see Mavis 1102's fauna). *(done, untested)*

### Controls
- [x] Invert free look, X and Y each, apart from the ship's own aim inversion (and both axes of the ship's aim). *(done, untested)*
- [x] **The sticks' buttons as modifiers, like A/B/X/Y held.** LS held shows the A/B/X/Y functions on screen; RS
      held shows the D-pad functions. LS also works with the D-pad for players who don't mind reaching over. While
      a stick is held, A/B/X/Y take the D-pad's place in the middle, and the D-pad's functions show as single
      direction buttons farther out, clear of them. Every overlay a modifier brings up is translucent. Clicked and
      let go, each stick button still does its own job; held, it doesn't (as A/B/X/Y behave now). *(done, untested)*

### HUD
- [x] The reticle can be turned off, or drawn as a dot. The weapons' aim dots show either way. *(done, untested)*
- [x] Radar contacts keep one shape whichever way the ship faces: a hostile is a triangle pointing up (north). *(done, untested)*
- [x] Targeted planets, moons and stars as holograms in the target panel (their texture kept, but holographic, like
      ships and stations). *(done, untested)*
- [x] Name the star ("Achebe A"), never "the star". *(done, untested)*
- [x] Messages from the middle of the screen move to the upper left, clear of the modifier overlays. *(done, untested)*
- [x] A meter like the gravity drive drop's when coming up on a star's drop radius. *(done, untested)*
- [x] The pitch ladder's degree lines fade out at the edges, as the gravity drive fence posts do. *(done, untested)*

### System map
- [x] Stars pixelated like the planets and moons, with their own texture showing. *(done, untested)*
- [x] A body with a settlement shows only the orbit dots: no house icon on a stem (that's for orbiting stations). *(done, untested)*
- [x] The map as a tree: stations orbiting the primary hang south of it; anything orbiting a body that isn't the
      primary stems out to its right; a body's stations come first on its stem, then its bodies. *(done, untested)*
- [x] Station icons by station type (to be drawn), and a settlement icon that looks like a ground settlement. *(done, untested)*
- [x] More than one station and settlement in a system (now each has one station and one settlement at most). *(done, untested)*

### Galaxy map
- [x] The plotted route updates as you travel: jumps made shown as a gray dashed line back to where the route was
      plotted from; the jumps left solid, turning dashed past where the fuel runs out (if none is scooped on the
      way). *(done, untested)*
- [x] **A finite galaxy, the Milky Way's real size:** its real diameter and thickness, Sagittarius A* (a
      supermassive black hole) at its center, real star data and well known systems where they really are (Sol,
      Betelgeuse, Polaris and more), with real body sizes, rings and belts (and the Oort cloud). No endless
      faction spheres. *(done, untested)*

- [x] Galaxy map: the stems and footprints read clearly in both views (brighter, the footprint larger), and the
      realistic view draws each star as it really is: its spectral type's color (O to M, white dwarfs, neutron
      stars, black holes; real stars by their catalog type, giants and supergiants included, a pair by its
      brighter star), a size by its radius on a compressed log scale (a dot for a red dwarf up to an 8 pixel disc for
      a red supergiant, the same at every zoom), and a small legend of the types and sizes. *(done, untested)*
- [x] Galaxy map: the far cutoff of the stars in front of the camera (150 ly, 200 from 500 ly out) is the star's
      distance from the camera's eye, not its depth along the view axis. *(done, untested)* At the default tip a map
      zoomed out past about 300 ly has the camera well over the plane, so few plane stars are within reach: the
      foreground stars come back as the camera is tipped low.
- [x] Galaxy map: only systems within a radius of the grid's center (the focus, where the selection sits) get a stem
      and footprint, the rest are just stars, the stems fading out toward the radius's edge. A slider in the map's
      filter panel (VIEW group, "Stems out to": off, 2 to 100 ly) sets it, kept with the record; it starts at 10 ly
      (`STEM_RADIUS_DEFAULT`, `src/flight/galview.js`; the player will choose the default). *(done, untested)*
- [x] Galaxy map: five other ways to mark a settled system, each live behind a setting (the filter panel's "Settled
      mark" row, kept with the record; `docs/galmap-markers/` has a sheet of the same view in each): slow, faint
      dots; a steady ring; a soft halo; a station glyph; a stem tick; a colored footprint. Today's orbiting dots stay
      the default. *(done, untested)* **Open:** the player picks one (or none, and the rest are then removed).
      The player has picked: the colored footprint (by the main faction's color) is now the default, and with no stem
      a system shows just its star (the pale mark beside it is gone); the others stay. *(done, untested)*
- [x] Galaxy map: the controller's Y combinations (search, bookmarks, clear route, system map, view, recenter) work with
      the filters, the route settings or the bookmarks open (they came after the panels' own D-pad steps, which
      swallowed them; Y+D-DOWN also moved the panel's row). *(done, untested)*
- [x] Galaxy map: system names in the realistic view as in the standard; a System names row (VIEW group, on, both
      views). Your own system shows its name with a ship icon on a rule under it instead of "YOU" (stem kept).
      *(done, untested)*
- [x] Galaxy map: Faction bubbles (VIEW group row, on to start): a transparent bubble round each settled system in its
      main faction's color, radius by population on a log scale, each faction's bubbles one union (no seams), a rim on
      its outer edge only. *(done, untested)* Tests: `tests/galmap-names-bubbles.test.mjs`.
- [x] Galaxy map: **Territory: HAZE or BUBBLES** (a VIEW row on the DISPLAY page, a picker like the settled mark's, kept with
      the record as `galTerritory`; `?territory=bubbles|haze` overrides it for testing; **HAZE is the default**, BUBBLES is
      exactly what was). The haze is the bubbles' territory without the surface: the same spheres, faction colors, filters,
      visibility and zoom, the same filled pockets, drawn as a volume glow (the line integral through each sphere, a soft ball
      of density), no shell, wall or rim. One faction's overlapping spheres are a smooth max (a p-norm, P = 4: two on top of each
      other are 1.19 of one, not 2), two factions blend softly by how much glow each puts on the ray, a foreign sphere in a pocket
      keeps its own color, the pockets get a few extra balls of their faction (`hazeBlobs`, from the fill's atlas). Cheap: the
      processor rasterizes a 80..128-texel-wide buffer (1 to 3 ms at 320 x 180 on the dense views, 2 to 6 ms at 1280 x 720; the
      bubbles take 30 to 160 ms there) and scales it up; the card does one instanced splat draw into two float targets, a resolve and a
      bilinear blit (`src/render/haze.js`, `src/render/gpu/haze-gl.js`, `src/flight/territory.js`). The two match within 8 levels
      on 100% of the pixels. The benchmark has `map-sol-haze`, `map-thal-haze` and `map-route-haze` beside the bubbles' rows
      (`hz` in the report). Screenshots: `docs/territory-haze/` (`node tools/galmap-haze.mjs --shots`). *(done, untested on a real
      card)* Tests: `tests/galmap-haze.test.mjs`. **Open:** the card's real timing (only SwiftShader here); a slow drift or noise in
      the haze (optional: sampled by place in space with the bubbles' cloud volume, on both paths) is not done; the player picks
      the default and whether the bubbles stay.
- [x] Galaxy map: MAP MODE page (Tab pages, `O`; RB/LB on the pad): Default, Allegiance (None, Independent, the four
      factions), Economy (None and the ten), Government (the full list), Security (the seven tiers), Star class
      (O to M, giants, supergiants, L, T, white dwarfs, neutron stars, black holes) and Visited (from the record):
      each recolors every star by its category with its own legend (Toggle all, each category with a swatch,
      Apply filter to route, which makes the route planner go round the hidden systems). Kept with the record.
      *(done, untested)* Tests: `tests/galmap-modes.test.mjs`, `tests/galmap-modes-data.test.mjs`.
- [x] Galaxy map: DISPLAY page: display grid, system names, region names, constellations (the real constellations'
      lines between the catalog's real stars, in 3D), system lanes, navigation route, previous route path, mission
      marker, ship locations and bookmarks, each on or off, kept with the record; the old view rows and the names
      moved there, the filter rows stay on the FILTERS page. *(done, untested)*
- [x] Galaxy map fixes: Criminal as its own government (own weights, criminal security tiers, own legend color);
      A toggles a legend row, Toggle all, Apply filter to route and the DISPLAY switches both ways; the D-pad only
      navigates (left and right step only rows with several values or a slider, in the map's panels, the options,
      graphics, audio and the ship's panels); Visited cyan, backfilled from the charts, where you are and where you began;
      what a mode or filter hides is hidden (Sol, here, the pick too; only the plotted route's stops stay drawn); the
      picked name keeps a constant gap from its star's marks; stems and footings drawn fine. Tests:
      `tests/galmap-fixes-data.test.mjs`, `tests/galmap-fixes-modes.test.mjs`, `tests/dpad-rule.test.mjs`.
      **Open:** the user's report that faction bubbles and the modes' colors fail in their own game could not be
      reproduced on the Milky Way seed, fresh or saved, reloaded and seated at Gauss 2724 (every mode colors its settled
      systems, the bubbles draw); see claude_review notes if it turns up again.
- [x] Systems' data: Tourism, Service, Refinery, High Tech, Military and Terraforming economies beside Extraction,
      Industrial, Agriculture and Colony; the full government list weighted per faction (Criminal its own government beside Anarchy,
      mostly on the frontier and in outposts); Security as High, Medium, Low, Unpoliced and the three Criminal tiers from government and population;
      Independent allegiance for frontier outposts. *(done, untested)*
- [x] **Markets by the new economies**: Military makes Munitions and Armor Plating and wants fuel, grain, medicines,
      titanium, superconductors and robotics; Terraforming makes Atmospheric Processors and Soil Cultures and wants
      purifiers, mining and farm machinery, fuel and robotics; Colony makes Algae and Handicrafts and wants Prefab
      Habitats (made by Industrial), purifiers, medicines, clothing, grain and fuel. Mixed economies blend as before.
      *(`src/flight/market.js`, tests/market-new-economies.test.mjs)*
- [x] **Map mode: State** (a mode with the minor factions' states, and the states themselves reaching the map's
      legend): None, Retreat, War, Lockdown, Civil Unrest, Civil War, Boom, Expansion, Bust, Outbreak, Famine,
      Election, Investment, Civil Liberty, Incursion, Blight, Natural Disaster, Infrastructure Failure, Drought,
      Terrorist Attack, Public Holiday, Counterstrike. (Today a system's factions have None, Boom, Expansion,
      Investment, Election, Civil unrest, Bust, Lockdown, Outbreak, War, Famine and Retreat.) *(done: all 22 in
      `STATE_WEIGHTS` (`src/space/atlas.js`), seeded per system, faction and period (`systemProfile`'s `period`, 0 for now: nothing
      turns it yet); the State mode colors a star by its ruling faction's state (None for empty systems); the sale price reads
      the new troubles and disasters (`STATE_EFFECTS`, `resale.js`); Civil War is a war for the combat zones. Left for later:
      Lockdown and Civil War raising a system's security, Famine, Drought and Blight touching the market's food prices, Election
      and Public Holiday on the boards, and a period that turns with the game's calendar. docs/galaxy-map/state-mode.png)*
- [x] **Galactic sectors and sector names** on the galaxy map (a DISPLAY switch for each: the sectors drawn, and their
      names): 1,300 ly cubes on the galaxy's frame (Sol and Sagittarius A* each at a sector's center), named from
      their index, the 26 round Sol by constellation; the pick's sector in its info.
- [ ] **The whole-galaxy view should look like the real Milky Way** (zoomed out it looks like a snail shell now; its
      shape is not to be changed until this is planned): a central bar, two major arms (Scutum-Centaurus and
      Perseus), the minor arms and spurs (Norma, Sagittarius, the Local Arm, the Outer Arm), and the dust lanes.
      First a plan and its cost (what in the density file and the arm model has to change, what it does to the
      stars the budget draws and to the settled regions' places, the work and the risk), to be agreed before any work.

### Systems and exploration
- [ ] **Speeders carried and launched from the ship, like the SRV:** a hangar bay for a speeder (the racer, the
      saucer, the sphere or the slab), bought or won and kept like a rover; deployed from orbit-landed or hovering
      ship onto a world's surface, recalled and docked back in the bay, with its own fuel, hull and repairs; then
      races, deliveries and scouting anywhere, not only with a hired craft at a venue.
- [ ] **More race disciplines, to slot into the racing hub** (`docs/racing-hub/`, README "Racing hub": its DISCIPLINES page lists them as COMING; events and
      track records already carry a `discipline` field, and a license level, so each is a new kind of event and track with no change to the pages). **The
      user is making the assets for these**; the work here is the track and physics side when they arrive.
      - [ ] **Gas giant cloud racing:** gates hung through a giant's cloud decks (from the Spire platforms), the wind as a current to ride, lightning to dodge.
        Entered from an aerostat's port (`spire:` ports have no venue yet: `racingOffered` in `src/flight/racinghub.js` is where they get one).
      - [x] **Water surface racing** (built: the ocean station's WATER SURFACE events, `src/flight/watertrack.js`): hover racers skimming an ocean world's sea (`src/flight/sea*.js` has the waves), buoy gates, spray, swell as the course.
      - [ ] **Underwater racing (maybe):** sealed racers through reefs and trenches under the surface; buoyancy and drag rather than hover.
      - [ ] **Orbital / space racing from orbiting stations:** zero-g gate runs round a station and its ring, entered from the station's menu (the RACING row is
        built to appear there: stations are "later" in `racingOffered`), thrusters not hover.
      - [ ] **Tube racing** is the item below; its hub card is TUBE.
      - Hub follow-ups: owned speeders in the garage (with "Speeders carried and launched from the ship" above: the YOUR OWN SPEEDER row is held for it), hire costs for
        better crafts, wagers, a ghost of your best lap on the track map, standings per faction, a second license ladder for the coming disciplines.
      - **Concepts (the user's ideas to choose from, not yet planned work):**
        - **Race variant worlds:**
          - *Volcanic / basalt caldera:* circuits across cooled basalt flats, lava-tube tunnels and thermal updraft fissures, where heat management and
            the lift of hot air pockets change the handling.
          - *Methane / cryo-liquid seas:* dense, cold liquid basins with heavy mist, ice-floe chicanes and a thick atmosphere whose drag changes thruster efficiency.
          - *Tidally locked twilight rim:* high-contrast runs straddling a scorching dayside and a freezing nightside, with thermal crosswinds, long shadows
            and traction that shifts with the surface.
          - *Low-gravity crater and canyon rims:* moon and asteroid terrain with huge jump airtime, low downforce and banking on the canyon walls, where
            momentum carries much farther.
          - *Crystalline / salt-flat mirror basins:* wide reflective expanses with few depth cues, wind-swept ridges and fast straights broken by sudden
            clusters of obstacles.
          - *Dense jungle / canopy industrial:* tight, multi-tiered corridors through giant timber or industrial struts, with overhead cables and pockets
            of low-visibility mist.
        - **Course types and track mechanics:**
          - *Point-to-point endurance runs:* long, non-looping hauls between outer extraction rigs, relay pylons or orbital elevators, with checkpoint gates instead of laps.
          - *Split-lane and dynamic switch circuits:* forks, movable gates or hazard states that open and close riskier or faster lines mid-race.
          - *Vertical elevator and drop shafts:* tracks built around tall lift towers, spiral ramps and near-vertical chutes, trading the climb for dive speed.
          - *Figure-eight and multi-level crossovers:* intersecting ribbons with over-and-under bridges and shared merge zones that keep the pack tense.
          - *Slalom and hazard-gate gauntlets:* tightly weaving courses lined with buoys, pylons, storm arcs or pressure vents that reward late braking and clean lines.
          - *Station-to-surface transit circuits:* hybrid courses that start on raised pads or concourses, drop into open terrain or tubes, and finish back in a docking bay.
- [ ] **Tube racing** (a new race type and its tracks, in the spirit of the anti-gravity tube racers the user
      remembers, our own design): tracks that close into tubes and half-pipes, the craft riding the walls and the
      ceiling as the floor wherever its hover finds a surface (gravity toward the tube's wall, not the world's),
      corkscrews and loops, tubes that open into banked troughs and back, transparent tube sections over the
      world's view. The camera stays locked to the racer, not the world: it rolls and turns with the craft's own
      up (the surface it rides), so the wall or ceiling under the craft always reads as the floor and the world
      spins around it. Not a copy of any game's tracks or look.
      - [x] **Stage 1, the tube and the ride** *(done, untested on a controller; README "Tube racing")*: the seeded generator (`src/flight/tubetrack.js`:
        sweepers, S-bend, loop, corkscrew, pinch, hills, closed tube / half-pipe / trough, superellipse sections 48 m across, a wide low start),
        the tube-frame physics (`tubephys.js`), the three looks as chunked meshes (`tubemesh.js`), the camera locked to the craft's up, power-ups
        (boost refill, overcharge), the time trial (the hub's TUBE card is open; `dev/speeder.html`), the `track.json` loader for the Blender-made
        track, pictures in `docs/speeder/tube/`.
      - [x] **Stage 2: AI rivals and real tube races** *(done, untested on a controller; README "Rivals in tubes")*: the racing line per craft (`src/flight/tubeline.js`: up the outside wall in
        a bend, the floor in a loop and on a drop, the speed from the pad load, detours to power-ups), the driver (`tubedriver.js`: the real `stepTube` physics, the ROOKIE / PRO / ACE tiers and the RACE
        DIFFICULTY of the ground races, the rubber band, overtaking up and down the walls, slips), contact between racers (`tubepack.js`, swept in (s, theta)), the race of eight (`tuberace.js`: the grid on
        skids, positions, laps, finish order, DNF on three falls, respawns, results into the career and the license points), the board's TUBE races (the generated tube and the Lava Noodle), the HUD
        (standings, gaps to the racer ahead and behind, the cross-section gauge), the minimaps, `dev/speeder.html` (rivals to 7, DIFFICULTY), the pictures in `docs/speeder/tube/race/`.
      - [ ] **Stage 3, polish:** the **glass that shows the planet** below, the **tube sounds**, the **ring gates and ramps from the kit**, **tube-trough transitions** (a tube that opens into a banked trough and
        back, drawn and driven as one), **chunk mesh drawing for the Blender-made tracks** (below), and a field's play-testing on a controller (the tiers' pace is set by the numbers in `tools/tube-gap.mjs`).
      - [ ] **Glass that shows the planet in detail** (the clear sections show what the renderer draws behind them; a lit, refracting look, reflections).
      - [x] **Tube-specific sounds** (done: `flightsound.js` layers `hollow` (by section and speed), `grind` (the wall's press, `c.wall`), `surge` (the overcharge's whine), one-shots `chime` (crystal) and `ringpass` (ring gates); driven by `pilot-race.js` `audio()`; on the audio test page).
      - [ ] **The Blender-made track in the game** (`assets/racing/tube/track.json` and its meshes: the loader takes the line, markers and sections; its own seg_NNN meshes are not read yet), skids and lift-off on the grid, collisions with ring frames (optional), a tube venue that is not a settlement's ground (a station, an arcade).
- [ ] **Race circuits with more variety:** today's seeded circuits are loose loops; give them real shapes: hairpins,
      chicanes, sweepers and S-bends, long straights into braking zones, elevation (crests, dips, jumps where the
      ground allows), banked turns (graded or built-up berms the hover rides up), crossovers or figure-eights, and
      sections between a settlement's domes or through canyons; a track's character from a few seeded templates
      (technical, fast, mixed) so circuits feel different from each other, the racing line and rivals' AI following.
      - [x] **Part delivered by the BUILT track** (`src/flight/builttrack.js`, README "Built tracks"): a raised raceway with three seeded
        templates (technical, mixed, fast) of sweepers, hairpins on banked bends and a chicane; crests and dips; banked turns the hover rides
        (the inside edge down, the craft in the deck's plane, a banked bend holds more); ramp jumps with ballistic flight and landings
        (gravity per world); a fork between a high deck and a ground shortcut that rejoin (a gate that takes either); the 3D minimap that
        shows the height and the branches (`racemap3d.js`). *Still to do for the ground circuits and runs:* the same shapes on the natural
        ground (graded berms, jumps where the terrain gives a crest), crossovers or figure-eights (the 3D map is ready for them), a track
        between a settlement's domes and through canyons, a built run between two settlements, and tube tracks that loop and corkscrew
        (the 3D map's camera and ribbon already handle a track that overlaps itself).
- [ ] **Ground and low-air vehicles and their missions** (the user's concepts, `assets/concepts/vehicles/hover/`):
      hover craft that skim the ground on worlds (and ride the winds in gas giants), launched from a ship's bay or
      hired at a settlement. Our own designs from the pictures, the film-like ones (twin-engine racer, speeder
      bike) reshaped to be their own; the pods' faceted canopies are the user's design and stay.
      - [x] **First stage: the surface speeder and its races** *(done, untested)*: a hired hover speeder (a simple
        tile-like slab, `src/flight/speedermesh.js`), hover physics that feel fast (`speeder.js`: 150 m/s, a boost
        meter, drifting), circuit and point to point tracks laid over a settlement's ground from a seed
        (`racetrack.js`), races with 3 to 5 rivals, laps, gates, splits, best times and prizes (`race.js`,
        `racemission.js`, on the settlement's board), the speed-feel effects with a SPEED EFFECTS setting
        (`speedfx.js`, `render/speedpost.js`), a racing HUD and sounds, and `dev/speeder.html` to iterate on the
        feel. See the README's "Speeders and racing". The feel is still to be judged on a real controller; what's
        rough is listed there.
      - **Races, next:** wagers; a speeder carried in the ship (like the rover) instead of hired; the track's
        terrain walls and canyons with real collision against the ground's own boulders (`boulderTop`); a ghost of
        your best lap; two settlements' real pairs on a world (the generated systems rarely have two near);
        race standings per faction; in a gas giant, gates hung between the Spire's platforms through the cloud
        decks, the wind as a current to ride and lightning to dodge.
      - **Deliveries (next):** cargo from a settlement to an outpost or a landed ship in a time window; fragile or
        hot goods, rough ground, weather. The speeder and its track finder (`racetrack.js` p2pTrack) are the base.
      - **Interception (next):** another faction's ground convoy to stop (disable it, take its cargo), or an escort job
        to keep one safe; piracy and bounty sides, standing with the factions moving with it.
      - **Traffic (next):** convoys on the roads between a settlement's domes and outposts, air traffic in lanes over
        ports and between the Spire's platforms, so the ground feels lived in and convoys have somewhere to be.
      - Builds on landing that follows the ground and the rover's handling (above); start with one craft, one
        race and one delivery on one moon before more.
- [ ] Our own physically based system generator, in the spirit of the published ideas behind Elite's Stellar Forge
      (Frontier's own engine, private and not licensable, so built from the science, not copied):
      - the galaxy: star density, ages and metallicity from the Milky Way's structure (thin and thick disk, bulge,
        arms; the world model in src/space has part of it);
      - the stars: masses from the initial mass function, binary and multiple fractions by mass, ages, so red dwarfs
        dominate and blue giants are rare;
      - the planets: grown from each young star's disk (disk mass from the star and metallicity, the frost line,
        accretion and migration), deciding gas giants, rocky and icy worlds, moons, belts and rings and their orbits;
        then each world's air, water, climate and biomes from its star, orbit and makeup (ties in with the generated
        rocky worlds: plates, mountain chains, climate);
      - real stars near Sol from the catalogs (Hipparcos, Gaia), generated systems filling in between, all seeded so
        every system is the same for every player.
- [ ] **Water worlds** (a reminder to work on them). Now each is one ocean the whole way round with no ground to
      land on: no seas to fly low over as the earth-like worlds have, nothing to set down on, and little to see close
      in. To work out together: their seas and weather up close, islands or floating platforms to land on, what
      lives there, and what the rover and the suit can do.
- [ ] **Concourses by world** from your concepts (`assets/concepts/concourses/`), each with its own outlook on
      its world through the glass:
      - water worlds: an undersea dome with a bar on two levels, a deep-sea view, subs going by and vents
        glowing below; a transit corridor under the sea; a sub pen with a moon pool in the ocean platform;
      - gas giants: aerostat galleries over the clouds (a storm with lightning; a gondola deck under its
        envelope with a landing platform slung beside it), and a storm gallery with a great turbine in the wind;
      - an airless moon: a survey room over a crater, a holo table of it, the SRV bay;
      - an icy world: a geodesic dome with aurora overhead, a canteen, hydroponics, steam stacks outside;
      - a desert canyon: a canteen with the pad and the garage (SRV access) below the windows.
      More concepts to come (submerged concourses, terrain).
- [ ] **Surface and atmospheric stations** from your concepts (`assets/concepts/stations/`, a view and a plan of each;
      what each is for and its matching concourse in `assets/concepts/docs/concepts-info-gemini.md`):
      - water worlds:
        - the ocean rig (`ocean-rig/`): a rusted platform on braced columns, big and small decks, tower, tanks,
          cranes, a cargo yard;
        - an offshore ring with a moon pool harbor inside a wave-breaker skirt, a leaning control tower,
          cantilevered pads, gantry cranes, a docking bay below;
        - a refinery platform on submerged caissons, a flight deck, refinery and propellant tanks, a shuttle pad;
      - in the air (gas giants and stormy worlds):
        - a sky carrier held up by four ducted lift turbines, two pads, a control island, a hangar bay;
        - an aerostat carrier, a flight deck slung between two armored lifting-gas envelopes, vectored
          ducted-fan pods, cables and a sampler hanging below;
        - an aerostat tower under one great envelope, four pads round its middle, gas tanks, an intake
          funnel reaching down into the clouds;
      - an icy world: a geothermal dome over a glowing fissure, steam stacks, transit tubes to octagonal pads
        and a rover garage;
      - an airless moon: a research hub on a crater rim, tubes to two pads, a rover garage, solar arrays and a dish;
- [ ] **A sheltered way from the ship to the concourse** at every port where the outside would kill you: never a
      walk across an open deck in vacuum, cloud tops or a blizzard.
      - As Elite does: once you're down, the pad lowers the ship into a pressurized hangar bay below it, and you
        walk from the ship into the concourse. For the space stations (from the docking hangar), the airborne
        stations (aerostats, sky carriers) and the ports on hostile worlds (airless, icy, storm-swept).
      - Where a pad can't drop, a sealed boarding tube runs out to the ship's airlock.
      - On worlds with air you can breathe (water worlds, earth-likes), the open deck can be enough.
      - Spaceport concepts to come.
- [ ] **Terrain** from your concepts (`assets/concepts/stations/surface/canyon-spaceport/`): a desert canyon, layered sandstone walls, scree and
      blowing dust, with a spaceport set into it (a tower, a ship pad and a rover pad, a garage ramp). More to come.
- [x] Points of interest: satellites, debris fields from faction wars, combat zones, escape pods, SOS signals (for
      missions too) and more, seen in gravitational cruise and within some range in normal space. *(done, untested)*
- [x] A new system starts uncharted: bodies are found by coming within range of them, or with the FSS scanning
      the system. Surface detail later, with a specialized module. *(done, untested: in a system no one lives in, a world's
      in the Navigation list and on the system map once it's resolved, by the scanner or by coming within 30 radii
      (200,000 km at least), which resolves it; a settled system's nav beacon has them all. The orrery still shows
      everything.)*
- [x] Constellations: faint lines and names on the sky while flying in a system. *(done, untested)*

### Graphics
- [x] Higher resolutions and graphics settings with presets: bloom, upscalers (DLSS, FSR, XeSS), refresh rate and
      VSync, global illumination, volumetric lighting, fog, ray tracing where there is any, depth of field, motion
      blur, anti-aliasing and post-processing. (Most of these need the picture drawn on the GPU, by WebGL or
      WebGPU in the browser, instead of the software rasterizer.) *(done, untested: the pause menu's GRAPHICS
      screen, LOW to ULTRA presets; render scale up to 3× for flying and walking, and AUTO; FXAA and SSAA; bloom;
      fog per pixel; light shafts; ambient occlusion in its place of global illumination; shadows and ground detail
      on or off; depth of field in the chase view; motion blur; PIXEL, SHARP and SMOOTH upscaling; sharpening; a 30,
      60 or uncapped frame rate. Still in software, but for RENDERER: GPU's worlds (above). DLSS, XeSS, FSR 2+,
      hardware ray tracing, real-time global illumination, VSync off and a choice of refresh rate can't be done in a
      browser; the screen and the README say so.)*
- [x] **Planet surface textures less repetitive; rocks with real surfaces** (`render.js` ground() and detail(),
      `rocks.js`, `grain.js`, `walk/raster.js`; pictures in `docs/surfaces/`, `tools/surface-shots.mjs`): the ground's
      grain turned, mirrored and shifted cell by cell, a second broader grain at 3.7 times its tile over it, macro
      patches of tone and tint, dust in hollows, scree on slopes; boulders and stones faceted, seeded, per-facet lit
      and tinted with a rock grain near, two levels of detail, and the rover's wheels and the landing gear standing
      on the same facets. The GPU path has nothing to change: the near ground is the processor's raster, which both
      paths show.
- [ ] Nebulae in flight, built from the menu's nebula scene (scene 20, menurender.js nebulaHaze): a system inside a
      nebula gets layered haze round the ship (lit by its star and its neighbors, glowing near them and dark away
      from them, sliding with parallax as you fly, veiling ships and stations at range), where today the flight sky
      leaves an enclosing nebula out entirely; and nebulae seen from outside get a cloudier, layered look in place
      of the one soft glow on the sky. On the card's frame first, with the processor's version kept.
      Start with the Pleiades (the user's pick): the young blue cluster about 440 ly out, not in the game's data
      yet, placed by hand with its bright stars and the faint blue reflection dust round them (the glow by Merope).

## Long-term goals

- [x] **The saucer's cockpit, canopy, jets and pilots** *(done, 2026-12-16)*: `hover-saucer` is in `KITS` (the wheel, hand brake, pedals and skid lever; the canopy by the boarding clock; the side jets; the player's color) with the handover's new fields: the drive ring's `spins` (alias-guarded: nine vanes), the dice's `swings`, the pilot's `holds` (the right hand to the hand brake while drifting, a quaternion blend), `src/vehicles/motion.js`; `docs/saucer/`, `tests/saucer-cockpit.test.mjs`.
      Still to do: the card shows glass opaque (the canopy glass is left out wherever the cockpit is drawn, so a closed canopy has only its frame in the cockpit view); the hand blend is a straight line between rest and full lock (up to 12 mm off the rim, the handover's known miss) and the female pilot's hand ends 2.4 cm short of the eject handle (nothing ejects yet: `eject` is posable only); the ring, the dice and the screens stand as modeled seen from outside.
- [x] **Opponents' cockpits only for the nearest two** *(done, 2026-12-16)*: of the rivals at least 56 px long only the nearest two (`INTERIOR_MAX`) draw the cockpit and the pilot; the others have the opaque canopy glass and a hull
      without the parts behind it (`SKIP_HIDDEN`: `cockpit`, `cabin`), on both rasters. Timed over a whole fixed-step race on SwiftShader (`node tools/opponent-cockpits-times.mjs`; `docs/opponent-cockpits/`): the rivals' models are
      about 10% of the processor's frame and 2% of the card path's at the median, so the full-hull switch (`LOD.up` 120 px) is unchanged. Still to do: the same timing on a real card.
- [x] **A gloss on opaque canopy glass** *(done, 2026-12-16)*: a sun glint (Blinn-Phong, feathered by `sunSoft`) and a faint sky rim on `glass` faces, `GLASS_SPEC` in `lighting.js`, on the processor and the card with the same numbers; `docs/glass-spec/`.
      Still to do, if wanted: the same on the survey ship's and the stations' glass (they have their own light), and per-vertex normals so a curved canopy glints smoothly rather than a facet at a time.
- [ ] **VR on the Meta Quest 2 (and other headsets)**: the game in stereo 3D with head tracking, the cockpit a place you
      sit in and look around. Today it already plays on the Quest as a big flat screen (the Quest Browser, a Bluetooth pad).
      For real VR:
      - **Everything on the graphics card**: two views (one per eye) at 72–90 fps can't come from the processor's 320x180
        raster. The ground, the walk interiors, the HUD and the effects still drawn by the processor move to the card (the
        same work the 1080p option needs). The pixel look stays: each eye drawn small (around 640x640) and scaled up
        crisp, a "retro VR" look.
      - **WebXR** (the browser's VR, which the Quest Browser has): the camera follows the head; the HUD and the menus
        become panels in the cockpit instead of flat overlays; the cockpit's 3D layout matters.
      - **Comfort**: a dimmed edge of view in hard turns, a steady-horizon option; the rover and tube racing need it most.
      - **Where it runs**: standalone on the Quest (its mobile chip: a simpler look, shorter draw distances), or from the PC
        over Quest Link / Air Link (far more headroom), which also fits the Steam / Electron route through SteamVR.
      - **First step**: a test scene (the cockpit in space, stars and a planet) to judge the feel and the frame rate early.

## Characters: 3D models and sprites together

- [ ] **The character approach:** 3D models for what is seen close, from every angle, or animated by your inputs (racers,
      ships, rovers, the cockpit and the seated pilots, anyone you stand beside for long); 2D sprites for what is many, far
      or in the background (concourse crowds, track spectators, pit crews, walking NPCs and the standing pilots on foot,
      distant fauna, plants); and both for one thing at different distances (a 3D model near that turns into a sprite of
      itself farther off, faded over a short distance so it doesn't pop). Rules: sprites are rendered from the same Blender
      model as the 3D version (same light angle, same colors: `tools/blender/render_sprites.py`), both go through the game's
      palette and dither, and sprites have 8 directions and the height bands `spritechar.js` picks from.
- [x] **Speeders keep racing after the finish:** once you cross the line, the AI takes over your speeder and keeps it racing
      (a cool-down lap or more, among the rivals still racing) while you're in the results, the menus or the UI; you take it
      back or leave when you choose.
      *done:* `AFTER`, `handOver`, `afterInput` and `afterDrive` in `src/flight/race.js` (a cool-down lap at the AI's pace, taken back when the player lets go and then moves), and `afterDrive` in `src/flight/tuberace.js` for tube races.

## Side activities (a change of pace, never the game's focus)

- [ ] **A zero-g sport of the user's own invention** (the user's favorite of these): an entirely new sport played
      on foot in a station's spinning hub or a zero-g arena, magboots, jetpacks and pushing off the walls; the
      rules, the ball (or whatever is played with), the arena and the teams designed with the user, not borrowed
      from an existing sport; leagues at stations, crowds in the stands, a season, rival teams of the peoples.
- [ ] **A vehicle ball sport** (in the spirit of car-football games, our own design): hover craft or rovers in an
      enclosed arena pushing an oversized ball into goals, boost, jumps off the walls, the arena low gravity; the
      speeders' physics and the rumble reused; matches against NPC teams, a league at some settlements.
- [ ] **Concourse tabletop games:** original two-player games (cards, dice, tiles) played against NPCs at bars and
      lounges, with wagers and collectible pieces from the different peoples, each people with its own game
      in time; a framework so more games drop in easily.
- [ ] **Arcade cabinets** in concourses: small playable retro games (an asteroid-belt shooter, a lander), high
      scores against named NPCs. Among them **Bytefall**, the user's own game (its own repo), as a cabinet: a nod
      to the user's other work, playable in the concourse.
- [ ] **Photography contracts:** a photo mode and bounties for shots of rare fauna, phenomena (a pulsar's beam, a
      ring's shadow, a storm cell) and landmarks, judged by what's in frame.
- [ ] **Drone piloting:** a small camera or salvage drone flown through wreck interiors, station ducts and caves
      against the clock; ties in with salvage and infiltration.
- [ ] **Wildlife sampling:** catching samples of Mavis's aerial fauna at the cloud tops, tagging sea life on water
      worlds; calm, and part of exploration and science.

## Stories

- [ ] **A story framework** for stories told inside the game: chapters and beats, characters, dialogue, cutscenes
      in the game's own renderer, objectives that use the game's systems (flying, on foot, infiltration, racing),
      choices and their consequences, journal entries, and stories that start from a place, a person or a
      signal; several stories side by side, each its own thread, added over time.
- [ ] **The Charon, a story of its own** (from the user's Echoes setting; the novel and board game live in their
      own repos): the game tells a new story about the derelict colony ship DSCF Charon, separate from the novel,
      so the game gives nothing of the novel away. In the game the Charon is a relic in Sol's Kuiper belt, dark,
      at rest at 40.96 AU from the Sun, with a faint beacon. The story, its people and whatever waits aboard are
      written with the user; no plot of the novel goes into the game, its text or its comments. Models by the
      user in Blender when ready. More of the user's stories after it.

## Waiting on a decision

- [ ] **The Latchwing's role:** stay a salvage tender (as built: the recovery jaw, the bay's gantry and clamps, the
      docking collar for boarding derelicts), or become a passenger taxi (it has one bunk and no seats, so its
      inside would need rework first).
- [ ] **The fighter orders' default buttons:** the Elite binds put them on the D-pad held with a bumper, which here
      would delay the power pips to their release (or catch them while a bumper's held for the throttle). They
      start unbound; pick buttons when fighters exist.
- [ ] **The sensors' 8 km lock:** ships and canisters farther off show gray and can't be targeted. Keep it, widen
      it, or make it a module to upgrade.

## Ships and peoples

- [ ] The Linnet rebuilt at the Latchwing's level of detail (textured hull, gear, lights, cockpit, interior).
- [ ] (On hold, left out for now.) The N'elys, Zythari, Voraxis and Xyren Accord peoples (models in eight views,
      factions, speech), after the Kra'thul.
- [ ] (On hold, left out for now.) Homeworlds for the five new peoples.

## From the Elite binds, not in the game yet

Their buttons are on the Controls screen already where noted; pressing them says they're not in yet.

- [x] **Ship:** subsystem targeting (A+RB, A+LB). *(done, tested: drives, power plant, shields, weapons and sensors of another ship, cycled with the target locked; the target panel and hologram show the pick; a hit's side of the hull and the pick decide what's damaged; the other ship reacts (src/flight/subsys.js, docs/subsystems/). Left: the player's own ship has none; no cargo hatch or warp drive subsystems; traffic ships and ships in gravitational cruise can't be picked)*
- [ ] **Ship:** wings (wingmen 1 to 3, the target's target, wing nav lock);
      HUD combat and analysis modes; the codex; a fighter bay and its eight orders; multicrew (its mode and fire).
- [x] **Cameras, the free camera:** move, rise and sink, look, roll, speed (steps and fast), level, the HUD off, depth of
      field and the film look kept, the game held while it roams, 8 km from the ship; the pad as the ship's with the
      gear down, the keyboard and mouse, all bindable (the FREE CAMERA page); in by its binding or the view key, out
      back to where you were. *(done, untested)*
- [ ] **Cameras:** the camera suite (vanity cameras on the numpad, scrolling between them) and photo mode; and the
      game running while the free camera roams, which is what would show its fixed to the ship or the world (both
      are built and bound, with the zoom and the rotation lock: D-pad left and right, RS, Back; Z X, K, G; but with
      the game held they look alike); the HUD does not follow a zoom.
- [x] **The rover:** drive assist, the jump thrusters, the power distributor, recalling the ship, the comms, role
      and right panels, the galaxy map from the rover. *(done, untested)*
- [ ] **The rover:** the turret (its mode and aim) and a weapon for it, fire groups, the cargo scoop (and things on
      the ground to scoop), dismissing the ship to orbit, the codex, HUD modes, the camera suite, jettisoning
      cargo, and pitch and roll in the air on the left stick.
- [ ] **On foot:** melee, aiming down the sights, the item, emote and utility wheels, picking a weapon by slot and
      holstering, the previous grenade type, the flashlight, the suit's shield on and off, energy cells, the tools
      (energy link, profile analyser, genetic sampler) and their modes, the mission help panel, the access panel,
      comms and the galaxy map on foot, emotes.
- [x] **Exploration:** the full-spectrum scanner's zoom, targeting a signal and its help. *(done, untested)*
- [x] **Exploration:** surface mapping probes (mapping is by orbit now). *(done, untested)*

## Flight and HUD

- [x] The system map's world close-up shows where you are over it: a small pointer down to the spot, zoomed out; an
      arrowhead turned the way you're heading, zoomed in; set to one side and faded where it would sit on a port's icon;
      round the far side, a faint caret at the edge. *(done, untested)*
- [x] Supercruising into a world's rings should drop you out when you come too close to them, as coming too close
      to a world or the station does (now you can gravity drive straight through the ring plane). *(done, untested)*
- [x] The engines' trail sometimes streams off in a direction the ship isn't coming from (seen near a station).
      Likely cause: the trail's puffs are kept in the system's world coordinates, while the ship near a world or a
      station flies in that body's moving frame, so the puffs are left behind at the body's orbital speed. Keep
      them in the frame the ship flies in. *(done, untested)*
- [x] A true widescreen view: FILL SCREEN draws the picture wider on a wider screen (up to 21:9) while walking or
      flying, more of the world to the sides, nothing stretched. *(done, untested)* Still to do: the ship's cameras
      (16:9 still), and a taller picture on a screen narrower than 16:9.
- [ ] **Authority stations and prisons**: where you're taken when you're arrested or your ship is destroyed with a
      bounty on you (your respawn point then): a holding facility, fines and sentences to work off or pay, your ship
      impounded until they're settled. Station security that acts on an uncleared ship that won't lift off (now:
      warned, fined, then a bounty and the police called).
- [x] Ships in gravitational cruise show through worlds. Anything drawn as a marker or speck (ships, their labels and
      brackets, stations far off) should be hidden by whatever is between it and you: a world, a moon, rings, the
      station. *(done, untested)*
- [x] Touch controls for flying (walking has them already). *(done, untested)*
- [x] The X-hold wheel: on a narrow screen the bumpers' labels run into each other (the fire groups' "previous"
      and "next"); wrap or shorten them. *(done, untested)*
- [x] The target's hologram as big as your ship's where the screen has room. *(done, untested)*
- [x] The dashboard for the rover (it keeps the old layout: bars down the left, the throttle on the right). *(done, untested)*
- [x] Hardpoints as Elite has them: weapons fire only deployed (firing deploys them now), and deploying them in
      gravity drive drops you out. *(done, untested)*
- [x] Bolder shield ripples, if they read too faint in play. *(done, untested)*
- [x] The walking view's caption (what you look at) grows downward in more lines to hold all its text, beside the
      prompts' box and never under it, at every UI size and FILL SCREEN on or off. *(done, untested)*
- [x] Every menu and list scrolls with the mouse wheel (the main menu's pages, the option screens, CONTROLS, the pause
      menu, the nav, contacts, services, ship and role panels), and W/S or Up/Down held keep stepping through it
      (a step, then again after a short delay, as the D-pad does). *(done, untested)*
- [x] The menus keep the filled green selection bar. The mouse pointer there is the system map's morphing cursor in
      place of the arrow: a round sight that follows the mouse and, over an item, morphs into corner brackets round its
      label and value, back to the ring between items; hidden with the keys or a pad, back when the mouse moves, on
      the main menu, every option screen, CONTROLS and the pause menu. *(done, untested)* The main menu showed the
      browser's arrow too (the walking and passive menu rules out-ranked the hiding one); fixed in `src/ui/cursor.js`.
      *(done, untested)*

- [x] The orb's new hull, cockpit, pilots and boarding (`assets/models/ORB_HANDOVER.md`): a second craft with a cockpit; floats, player color, boarding and side jets; on the card and the processor. *(done, untested on a real card; pictures in docs/orb/)*
- [ ] The orb's clear panes (`hideWhenSeated`: garden bowl, water, ball glass, gyro glass) stay hidden until glass blends; then take them out of the list.
- [ ] The orb has no eject action: `eject` and `eject_pull` poses (and the handle) are posable only; wire them when the game has one.
- [ ] A menu row for the level option (`occ.level = 'ship'`), and for the player's craft color (the cockpit takes any tint the hull is given).
- [x] The boarding runs at 2.2 times real time to fit the grid's countdown; a longer grid (or a pre-race parked scene) would play it as modeled. *done: a race's grid is parked first (`RACE.park`, `RACE.board`, `gridLead()` in `src/flight/race.js`) and `stepBoard` in `src/vehicles/boarding.js` times the launch to end at the go at about real time (`st.untilGo`); `BOARD.launchRate` 2.2 is only the fallback for a clock outside a race; `tests/board-long.test.mjs`.*

- [x] The racer's rework (`assets/models/RACER_HANDOVER.md`): canopy boarding, side jets, the gravity-following level, player colors; grid pictures in `docs/racer/`. *(done, untested in the real window; the card path was checked in software on the grid)*
- [x] The racer's canopy is closed before the lift-off by the 2.2x launch clock; with the canopy modeled to 3 s it would show open for the first ~1.4 s of the countdown only. Check the pace against the lights by eye. *done (superseded): the grid now sits parked with canopies open for `RACE.park` s and the boarding runs at about real time to the go (see the entry above); the by-eye check of the pace against the lights is still worth one look in the real window.*

## World generator: plates (round 2 done)
- Done: plates and boundary types (src/flight/terrain.js, lazy per-face cube map), plate-driven heights and tectonic seas, climate and biome map (celestial.js plateTexture), near-ground biome at the ground's own height (ground.js), before/after maps in docs/worlds/ (tools/world-maps.mjs, `--legacy` for before), in-game shots there (surface-*.png). Authored worlds (Sol, Mavis, Damian) keep the old generator; Tamsin gets plates since 2026-12-20 (README "Tamsin's ground and its coast").
- Weak: continents are still few and large; rivers and lakes are not tectonic; the near ground's biome uses the 384 x 192 map's rain, so it is coarse; no orbit shot tool; icy and barren worlds only have the dichotomy and maria.

## Beetle glass HUD
- Done: the HUD on the windshield in the cockpit view (`docs/vehicles/beetle/glass-hud/`), defaults in `src/vehicles/beetle-hud-layout.js`, `layout.json` overrides.
- [ ] When the Blender session's layout arrives (`heading`, `nav`, `attitude`, `comms`, `prompts`, `status`, `hud_area`, `hud_color`): look at the pictures again (`node tools/beetle-shots.mjs --body p1 --out docs/vehicles/beetle/glass-hud --only glass-day-ahead,glass-night-ahead,glass-day-left,glass-night-left,glass-day-waypoint,glass-night-waypoint`); read `mate_eye`'s box, the glass tint and the combiner strip; keep clear of the pillars it lists.
- [ ] The `cab_glass` mesh has gaps in front of the driver (no triangles to hit): the tiles use a 0.9 m plane and the marker sheet a fit; ask for the smooth subdivided inner surface the brief names.
- [ ] The aft camera's tile still reads a 2D canvas back (now 10 Hz): a render-to-texture of the rear camera on the card would remove the last readback (with the rover frame-rate job).
- [ ] The markers' sheet is not shown for a second observer (`mate_eye`); the passenger's side readouts are not built.
- [ ] Waypoints: `markPos` puts a waypoint at the world's radius, not on the ground (a kilometer off in a basin); the beacon in the world floats there.

## Survey ship's bridge (simplified for the helm view)
- Done: consoles, their screens and the canopy's center rib and mullions gone; a bollard on the centerline (docs/ship/bridge-simplify/).
- Open: the bridge still draws the log terminal; a real helm model for the high-detail pass (concept art in assets/concepts/interiors/) will replace the bollard later.

## Beetle holo HUD
- [ ] `CAB HUD` GLASS / HOLOGRAM has no row on the GRAPHICS screen yet (`src/render/graphics.js` `cabHud`, `?cabhud=`): the screen's layout tests pin its rows; add the row with a scroll or a second page.
- [ ] The hologram's transparency is a scanline backing (the card drops texels under half alpha and the models pass does not blend): a real blended, glowing panel needs a blended pass for these quads.
- [ ] The optional projector line from a dash emitter is not built.
- [ ] The hologram's HUD area (`HOLO.area`) was chosen by eye against the pillars and header; the Blender layout could state it (`readouts.holo_area`, read now).
- [ ] The owner's six tiles keep their cyan palette in the hologram (not the HUD color).
## Field of view (docs/settings/fov/)
- Done: the FIELD OF VIEW row (VIDEO screen), the live lens for flight, chase, free, the helm and walk views, the Beetle's cab and glass HUD, racing (as an offset), the HUD's markers and picks.
- [ ] The flat cab art on the processor (the suit's visor, the old rover cab) is drawn in view angles, so a wider lens makes it smaller on screen; `CABOPT.cabPinned` pins it. Decide per ship once the HUD hologram panels replace it.
- [ ] A separate value for cockpit and chase views, and a per-ship default, are not built (one value for all views).
- [ ] The menus' backdrops and the hull cameras stay on the reference lens on purpose; a wide setting does not widen them.

- [ ] Beetle drawn whole (`docs/vehicles/beetle/trim-fix/`): look for sub-pixel shimmer at 1x render scale in motion; if the dynamic wheels (139k triangles posed on the processor each frame) or the 129 MB cockpit upload bite, thin only the moving parts or ask for a thinned copy for the processor renderer (`keepFace(..., true)`).
- [ ] The hologram's panels (`aft_camera`, `ship`: 0.55 m out) have corners beyond the whole cab glass (0.48 to 0.50 m from the eye at the sides): move them in or onto the dash; `tests/holo-hud.test.mjs` has the glass check off meanwhile (commented).

- [x] The Beetle can be left behind (2026-12-22): parked on its world while you take off, kept in the save, marked "Beetle (parked)", recalled from within 300 m, lost on a confirmed jump, bought again at a port for 6,500 cr (`src/flight/rover-parked.js`, `tests/rover-parked.test.mjs`).
- [ ] The parked Beetle: no pictures yet of it on a world seen from orbit (a glint at distance), and the golden run has no step that leaves it parked, lifts off, lands and boards it again.
- [ ] A lost Beetle's gathered samples are lost with it; the replacement's kit choice (a free swap at the bay) could cost something later.
