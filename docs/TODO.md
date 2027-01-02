# To do

## How this file works

- This file holds **open work only**. Finished work, with its history as it was written, is in `docs/DONE.md` (same section headings); decisions are in `docs/DECISIONS.md`; the write-ups are in the README and `docs/ideas.md`.
- **Now** is the current work order. **Waiting** collects what only the owner or the Blender session can unblock. **On hold** is what the owner has parked. The sections after them are the open backlog, newest requests near the top of each.
- A partly finished item keeps its open part here and says in one line where the finished part went. Items tagged *(done, untested)* live in `DONE.md` until the owner has tried them; if one comes back wrong, it returns here open with what's wrong.
- When an item is finished, move it to `DONE.md` under the same heading; when something is decided, add a line to `DECISIONS.md` instead of leaving it here.

## Now

The work order (from `claude_review/Space-Wanderer_Claude_Reply_to_Grok_Bot_and_Codex_Followups_2026-12-22.md` and `claude_review/Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_2026-12-22.md`, which replace the shorter list in the first reply, `claude_review/Space-Wanderer_Claude_Reply_to_Grok_and_Codex_2026-12-22.md`):

1. **The TODO trim** (review finding Grok Bot P2-4): done 2026-12-22, this file and `docs/DONE.md`.
2. **[x] Done 2026-12-22 (`docs/terrain/rock-slope-fix/`): the terrain slope rock fix.** Left over: a date-line seam (cells past longitude π are never drawn or felt), which the v2 cube-face lattice removes. drawn and felt rocks disagree on slopes (about 1.8 m, 5 m from the center of a 10 m boulder on a 20° slope). Both sides measure from the rock center's ground, in the same frame; a sloped-ground case goes into `tests/rocks.test.mjs`; the east/north frame gets a defined fallback at the poles. Small, so it goes first among the code work.
3. **[x] Done 2026-12-22 (`docs/hud/landing-feedback/`): transitions and landing guidance:** transition banners, an always-on mode indicator, a glide "steer to mark" cue, landing guidance and a deploy prompt.
4. **[x] Done (`docs/hud/pixel-grid/`): controller fixes and one HUD pixel grid.** Left over: the pad binding for direct Beetle deploy, once the `ship.rover` action exists; the AXIAL deadzone row and the pad-trust LAYOUT row on the Controls screen itself, the placeholder "not on the Beetle yet" message, and a button remap wizard for non-standard pads. Also still open, the review's readability items: the CAB HUD row (Beetle holo HUD, below), 1x scanlines and thinner hologram scanlines with fewer frames (merge small blocks), a flight HUD readability audit and controller glyphs.
5. **The real-card profile and near-ground speed:** a real-card drive-out profile first (see "Rover driving" in Next up), then the sky as a card pass, record reuse for the near rings and cloud-shade caching. *(2026-12-27, `docs/perf/drive-profile/README.md`: the profile tool built (`node tools/drive-profile.mjs --realgpu`: the Beetle driven over varied ground, chase and cab, v1 and v3, processor and card time a frame by part), record reuse for the near rings, cloud-shade caching, the near rings made ahead of the eye and four smaller cuts done on SwiftShader; moved to `docs/DONE.md`. Still open: the owner's real-card run of the tool, then the sky as a card pass.)*
6. **Float frame phases 1 to 4** (`claude_review/Space-Wanderer_Grok_Bot_Float_Frame_Spec_2026-12-21.md`; lighting steps 1 to 4 in Next up): phase 1, RGBA16F slots in float mode, post reordered with a linear bloom threshold, the tone curve, then the final dither at half an LSB; phase 2, clustered forward lights, the CRT material, failing-light curves and generalized spotlight shafts; phase 4, a texel-snapped shadow atlas and an indoor froxel volume. The cheap indoor atmosphere wins (local haze and shafts, failing lights, CRT screens) start with phase 2. **Phase 1 built 2026-12-23** (`docs/float-frame/README.md`). **2026-12-26: the light above white, its glare and the eased exposure built** (`docs/float-frame/README.md`, "Phases 2 to 4"; the brief's phases, the spec's 3 and 4 and its card-side eye). Still open: the clustered lights, the CRT material, failing lights and shafts, the shadow atlas and the froxel volume; the owner has not judged the light sources', glare's and eye's numbers or run any of it on the real card (`node tools/hdr-look-shots.mjs --realgpu --time`).
7. **The terrain contract, then v2 and stage 3:** *(first step done 2026-12-22: `docs/terrain/contract.md`, the shared CPU sampler with the settlements' flats on the card, and version 2's cube-face lattice for rocks, stones and plants on the unified path, with save pins. Still open: cube-face drainage with the base mask in `carve`, then stage 3.)* `docs/terrain/contract.md` first (`claude_review/Space-Wanderer_Grok_Bot_Terrain_Contract_Spec_2026-12-21.md`: one height contract, a shared CPU sampler, stable scatter identity, `terrainVersion` 2 on the cube-face lattice, plants moving with rocks, a `rockCleared` rule round marks, probes and landing sites); then v2 on the unified path; then stage 3 (world scatter and craters, Next up) on that lattice.
8. **The `pilot.js` split,** one subsystem at a time, running alongside the rest. *(first pass done 2026-12-24, `docs/engine/pilot-split.md`: thirteen subsystems moved as they were into `src/ui/pilot/`, `pilot.js` from 7,107 to 2,514 lines, the hooks' places described there. Still open: the menus, the saves, traffic and missions, `command`, the listeners and the frame hooks; then the reviews' narrow boundaries (a pure HUD option builder, a prompt chooser, an arrival plan, role panel commands), each module's `pl` list shrinking.)*
9. **Per-ship presentation:** presentation metadata per ship type, including the cockpit HUD styles (see "Cockpit HUD styles per ship" in Next up).
10. **Continuum:** *(built 2026-12-23, `docs/continuum/README.md`: the state contract, the live jump on the card with the real stars, the real catalog stars' color and brightness on approach. Open: the owner's calls listed there (trip length, abort rule, refund), a real-card frame-time run (`node tools/continuum-shots.mjs --realgpu`), jump audio beyond the existing two cues, and the gravity drive to near systems.)* the state contract (one live system, the destination prepared during the jump, an atomic switch, no saves mid-jump), then the seamless jump itself (Next up).

Also in progress, outside the numbered order: **[x] Done 2026-12-22: the Beetle leave-behind** (park it in-system, a confirmation when jumping out loses it, a replacement for 6,500 cr at stations and settlements). Open: pictures of it parked, seen from orbit; a golden-run step that leaves it, lifts off and comes back; a lost Beetle's samples are lost with it.

**Wave 2026-12-23 (owner: "work on improving the game", usage doubled until early January).** Running in parallel, one agent an area:
- Continuum jump with the real stars: state contract, then the live jump (Opus).
- Gas giants stages 2-5.
- Terrain stage 2: shadows, haze, orbit view, gully shading.
- Clouds: Earth's cloud bases, flat-topped stratus, drift, inside-cloud murk and wisps, ships fading into cloud, valley fog, bigger cumulus.
- Oceans: storm readback, wind FFT on the card, index buffer, buoyancy and floating, the Beetle at the shore, splash, shores, per-liquid record.
- GPU-everything: the readPixels:2 fallback, the helm bridge on the card, the sky pass, an audit with a pass/fail check. **2026-12-26: the audit built (`node tools/gpu-audit.mjs [--all] [--realgpu]`, PASS in all twelve views on SwiftShader), the Beetle's aft camera drawn by the card into its tile, the bridge's effects on the card (the interior laid over the view in the card's frame), the ground no longer sent to the processor by more than 8 lamps; the rest of the fallback's causes listed (`docs/gpu-everything/README.md`, 2026-12-26). Open: a real-card run of the audit; the walk's interior itself on the card.** **2026-12-27: the aft feed's extra cost on the card (9.5 against 6.1 ms on the RTX) taken at its two causes: the tile's pass into the 8192-square models' atlas every frame (the models' shader reads the picture now) and the targets made again at each feed draw (kept for two sizes); `tools/aft-feed-check.mjs` prints the breakdown and fails if either comes back. Open: the owner's `node tools/aft-feed-check.mjs --realgpu` to confirm.** **2026-12-27: the helm's interior itself on the card: the walk's raster and the hull's write their triangles down where the view outside takes the cover, and the card draws, occludes, fogs and tints them inside its frame (`src/walk/interior-gl.js`), pixel for pixel the processor's picture; no triangle of the helm filled on the processor, no picture sent up. `node tools/bridge-card-check.mjs` prints the breakdown (three ways) and the structural test. Open: the owner's `node tools/bridge-card-check.mjs --realgpu`; rooms with no glass in view still the processor's (docs/gpu-everything/README.md, 2026-12-27).**

Next wave:
- the `pilot.js` split and the float frame (engine);
- terrain stage 3 (desert: mesas, dunes);
- Kelvaris W2-W5;
- a real-card pass on the owner's RTX once it is back online.

## Ideas planned (owner)

- **A loading screen that warms the game up before play** (owner, 2026-12-28). Our own design, not a copy of any game's.
  - **Why:** the first frames in a new place stall while shaders compile and tables upload (the galaxy map's first frames take 20–33 ms on the RTX, for example). The loading screen does that work up front, before the player gets control.
  - **The main version (owner, 2026-12-29, replacing the "small graphic" of 2026-12-28): a black screen with a rotating station in the center.** Tsiolkovsky Station turning slowly on black, about the size it is in menu scene 2 ("Tsiolkovsky Station and Earth": the same station, 14 km off, at the menu's lens), with no Earth or backdrop; under it the game's name, a "loading and preparing" notice and a bar that shows real progress through the shaders and tables being warmed up behind it. The station is drawn with the game's own model on the card (its first card frame is one of the warm-up's items); on the SOFTWARE renderer the processor's drawer draws it.
    - **Built (2026-12-29):** `src/ui/loading.js` (the progress plan, the screen, the controller), `src/ui/loading-station.js` (the station), `src/render/warm-list.js` (the passes once built on first use: flora, cities, city life, streets, lights, trackside, rain and snow, the unified terrain where it is on, the galaxy map's geometry, stars, Milky Way, territory and haze), `src/render/gpu/shader-capture.js` (a pass's programs found without building them, so they are kicked on the card with KHR_parallel_shader_compile and polled: the card's synchronous warm-up steps get the same). It is up in the game unless `?skipmenu` (the tools'); `?loading=1` asks for it anyway, `?loading=0` never. A or START (Enter, Space, Escape) skips it once it has run to its end before on this card and build; what is left goes on behind the game. Shots and numbers: `tools/loading-shots.mjs`, `tools/first-use-probe.mjs` (both take `--realgpu`).
  - **Later options, as polish:**
    - **A galaxy hologram:** a light, slowly turning hologram of the barred-spiral Milky Way (the card already draws it), with the progress readout.
    - **A flythrough:** a short flight past a few systems (a rocky world, a gas giant, a station). Drawing those scenes compiles their shaders as it goes, so the loading itself is what the player watches.
    - **Combined:** start on the galaxy hologram, then zoom into a system or two as things finish loading.
  - The screen ends only when every shader and table the game uses is ready, so they must be listable first. Zero readbacks; skippable once it has run before on this machine.

- **Death and respawn: clones and insured ships** (owner, 2026-12-22).
  - **The character:** each respawn is a literal clone of the original pilot, not the same person.
  - **The ship:** insured and reproduced at the respawn station.
  - **Backups:** each time the player docks or lands at a station, the ship's configuration is backed up (hull type, modules and outfitting, paint, weapons, the Beetle and its kits), so it can be rebuilt exactly on respawn.
  - **Proposed defaults, for the owner to confirm:**
    - **Lost on death:** cargo, the samples and exploration data not yet sold, and anything bought or fitted since the last backup.
    - **Kept:** credits, reputation, missions, the galaxy and system maps, bookmarks, crew contracts, and owned ships stored elsewhere.
    - **Rebuild cost:** the existing insurance rebuy.
    - **The Beetle:** comes back with the ship if it was aboard at the last backup.
  - **The lost screen:** shows the clone number, which counts the pilot's deaths ("CLONE 7 ACTIVATED"), where the pilot died, the backup ("SHIP RESTORED FROM BACKUP: <station>, <date>"), and the rebuy cost. The word "respawn" never appears. Two choices (owner, 2026-12-22):
    1. **GENERATE CLONE 8 AT <station>:** the normal path. The ship is rebuilt from its last backup for the insurance rebuy, and progress is kept as the defaults say.
    2. **GENERATE NEW CLONE:** a full wipe (owner, 2026-12-22). Start over with 0 credits and the base ship, and lose everything in the game: maps, bookmarks, discoveries, codex, reputation, missions and owned ships. The "memories intact" are the real player's own memories and know-how of the game, not anything the game keeps. Only the clone count goes on. The pilot has no real peace in death and lives on without a choice; a deliberately grim note.
    
    If the rebuy is unaffordable, choice 1 is shown but disabled, with the reason, so choice 2 is the way on. Grim, and on purpose.
  - **The respawn:** wake in a clone bay at the station (a short sequence, later), then walk to the hangar where the rebuilt ship waits.
  - **Flavor, optional:** a clone counter in the pilot profile. A small text note says memories are restored from the last neural backup taken with the ship's backup. No story beyond that.
  - **Fits with:** the black hole death sequence, Redline Burn, waves sinking ships, and the existing rebuy and repossession rules.

- **Holographic HUD in the world** (owner, 2026-12-22): every HUD element becomes a hologram placed around the ship, like the gravity cruise distance ticks and the hardpoint aim dots already are. It reads correctly from the chase view behind the ship and can be seen from other angles with the free camera. Nothing is drawn flat on the screen.
  - **The radar:** a real disk under or ahead of the ship, with blips standing on stems.
  - **The compass:** a hologram sphere with the target marked on its surface.
  - **Readouts:** panels around the ship.
  - **The cockpit view:** uses the per-ship cab HUD styles (the hologram dash, panels, glass).
  - **What has to work:**
    - readability at 320×180 under perspective (panels turned to face the default chase camera, minimum texel sizes, backing behind text);
    - text never reads mirrored from the front in free camera;
    - critical warnings stay readable when the view swings.
  - **Menus, subtitles and the pause screen are holographic too** (owner decision, 2026-12-22), with a menu redesign planned anyway.
    - **Pause:** a big floating "PAUSED" hologram with the pause menu floating beside it.
    - **The dimming behind it:** a lens-shaped dark field placed just behind the menu, darkening the world around it and fading out past the edges of the view. It's lens-shaped (curved, with depth), so it still darkens when seen from an angle instead of vanishing edge-on.
    - **Camera mode from pause:** the player can enter camera mode from the pause screen and fly around the frozen scene, with the holographic pause menu visible in it.
    - **Subtitles:** a hologram band, readable from the default view.
  - **When:** after the one HUD pixel grid (which structures the elements so they can render onto 3D panels) and the per-ship presentation work. Prototype it first as a HUD style (HOLOGRAPHIC) for comparison.

- [ ] **Gas giant stages 2–5** *(built on the card, untested in play, 2026-12-23: light inside, approach relief, one cloud field from orbit in, wisps; `docs/gpu-giants/stages2-5/`)*. Left: measure on the owner's card at 1X HIGH (the air's cost pass, 2026-12-27, `docs/gpu-giantair-cost/`: the march's overhead and work a point cut, the picture kept; its check is in Waiting, "Checks on the owner's real card"); the hull's light in the cloud still takes the eye's settings, not the map's; `c.air.depth` is still unread (the Redline Burn works from the pressure and the drive's grip: `docs/redline/`).

- **Redline Burn** (owner, 2026-12-22): pushing the main drive past its limit to escape a gravity well or a gas giant's depths.
  - **Built for a gas giant's depths** *(2026-12-28 on SwiftShader, untested in play and on a real card: `docs/redline/README.md`, the entry in `docs/DONE.md`)*: the deep air (the drive losing its grip, the ship sinking), the burn with its costs, the honest margin and the vector, the autopilot, veer, tumble and break-up, the vent, the cooldown, named damage that changes the handling, the hull's fatigue and the seals under the pressure, the keys (pad B+Y, B+X; R, SHIFT+R), the HUD, sound and rumble, `tools/redline-run.mjs`. **Left:** the other danger zones (low and heavy in a strong well, a storm swell, near a black hole) wait for gravity in normal flight, which flight assist hides everywhere outside a giant's deep air;  the numbers want playing; the real-card check (`node tools/redline-run.mjs --realgpu`).
  - **Lit at will in a giant's air** *(2026-12-29, the owner; built on SwiftShader, untested in play and on a real card: the entry in `docs/DONE.md`, `docs/DECISIONS.md`)*: the burn anywhere in a giant's air, the burn and the vent named apart, the labeled panel, the explainer. **Left:** play it (the burn's rhythm against the heat, whether the clouds' optional prompt helps or nags, whether the pad's vent should move farther from B+Y); the HUD shots on the owner's card at 1X HIGH (`node tools/redline-run.mjs --realgpu --only escape,deep,atwill,climb`).
  - **Who has it:** only ships with a suitable drive. Strength and duration vary by ship; a heavy survey ship gets a weaker, shorter burn than a light hull.
  - **Cost:** fuel use jumps sharply (about 8–15× while it runs) and heat climbs fast. Past a threshold, systems take damage (thrusters, power plant, drive coils), with the risk growing the longer it's held. Gas giant depths add pressure stress on the hull and seals. A cooldown follows.
  - **No guarantee:** whether it gets you out depends on where you are (gravity, depth, pressure, mass and thrust).
  - **On the HUD:**
    - a live **escape margin** (green, amber, red) from the ship's thrust against gravity and drag at its position;
    - an **escape vector**, the best direction to burn, as a steering cue.
  - **Autopilot and manual steering:** the autopilot holds the escape vector up to a point. Turbulence, gas giant storms, damage or a guidance failure overwhelm it, and the ship starts veering, so the player must take over and steer against it, guided by the vector cue. Left uncorrected past a limit, the ship loses control: it tumbles and spins like an unbalanced bottle rocket, and with heat and stress it can tear itself apart.
  - **Feel:** a straining engine sound, a redline glow and heat warnings on the HUD, camera shake, vibration, and pad rumble.
  - **Fits with:** the gravity drive, boost, the gas giant stages 2–5 (Codex's spec), and the ocean storms (escaping a giant swell).
  - **Refinements (owner approved, 2026-12-22):**
    1. **Recoverable at first:** veering past the limit causes a tumble you can still recover from (cut the burn, counter-steer, let the autopilot catch it). Only sustained neglect plus high heat tears the ship apart.
    2. **Readable, specific damage** ("THRUSTER 2 OVERHEATING"), so the player can back off before it fails. Damaged parts change handling afterward, for example a weak thruster pulling to one side.
    3. **An honest margin:** green means a clean, well-steered burn gets out. The uncertainty comes from turbulence and steering, never a hidden dice roll.
    4. **Rare and situational:** only in real danger zones (deep in a gas giant, low and heavy in a strong well, a storm swell, near a black hole), never a general speed boost.
    5. **Controller-first turbulence:** steering feels good on a stick, with directional rumble showing which way the ship is being pushed.
    6. **Emergency abort:** cut the burn and vent heat at a cost (a brief loss of thrust, some damage), so there's always a last decision.
  - **Black holes** (owner, 2026-12-22): the same mechanic near black holes. The key case: you fly too close in gravitational cruise, the black hole's pull drops you out (as massive bodies already do), and you're in normal flight being dragged in. Warnings start well before the drop. After it, the escape margin and the escape vector show whether a Redline Burn can still get you out before the point of no return. Strong tidal forces and frame dragging are the turbulence. The escape margin includes a hard line, the point of no return, past which no burn can escape; it's drawn on the HUD and the map, and the warnings start well before it. Gravitational lensing already bends the view (the black hole lens). Inside that line the run ends, unless a far-future story mechanic says otherwise.
    - **Crossing the point of no return** (owner, 2026-12-22): a death sequence designed to induce panic, with physics as the starting point and drama where it serves the moment. All of it runs as post-processing on the card at the pixel resolution.
      1. **The approach:**
         - the black hole lens grows to fill the view;
         - the outside universe squeezes into a shrinking, brightening, blue-shifted disk ahead, with the sky behind dimming and reddening;
         - stars streak;
         - the radial stretch builds (tidal forces), the camera shakes, and the hull groans and creaks;
         - alarms stack;
         - comms garble and distort, then drop out.
      2. **Past the line:**
         - **Stretching:** the picture stretches harder toward the hole, accelerating (spaghettification shown as the image pulling apart).
         - **Freezing:** distant things freeze in place, as time dilation seen from the outside, while the near cockpit still shakes. Then the whole picture freezes.
         - **Audio:** music cuts at the line. Ship sounds warp and slow, then die. The last thing heard is the hull, then silence.
      3. **The end:** a sudden cut to black and complete silence for several seconds (about 4 to 6), held long enough to feel like death. Then a slow fade to the "lost" screen: what happened, where, and the respawn or rebuy options.
      4. **Accessibility:** the FLICKER / REDUCED setting tones down the shake and the strobing light. The stretch, freeze and black still play, since they're the point.
      5. **Physics notes for the design:**
         - **The freeze:** a falling observer wouldn't see their own time freeze; that's how an outside observer sees them. The freeze is used deliberately as the final beat.
         - **The sky:** the bright blue-shifted patch of sky is real for a ship hovering near the horizon, but it appears directly away from the hole. A freely falling ship sees the sky behind it redshifted. The game puts the blue disk ahead as dramatic license.
         - **The stretch:** tidal stretching is real. Around a stellar-mass hole it would kill the pilot well before the horizon; a supermassive one lets a ship cross intact.
         - **The storyboard:** `docs/concepts/blackhole-death/`.

**Kelvaris and Nyxar** (owner, 2026-12-22; `docs/worlds/kelvaris-nyxar-plan.md`): Kelvaris first, stages W1-W11 and L1-L5 in the plan. Later: **breaking through thin ice** (the Beetle or a landed ship can fall through and be lost), replacing the warn-and-refuse rule.

**Kelvaris and Nyxar's liquids, left after W4** (2026-12-23): frame times on a real card (`node tools/kn-liquids-shots.mjs --times --realgpu`); lakes from above 300 km (the pass runs with the near ground only: orbit faces should paint them); no liquid under `?terrainv=3`; no view from under the liquid; no rivers (terrain stage 5); messages in the flight still say "water" over methane.

**Thermal Falcon** (owner, 2026-12-22): (1) the machine on its sheet (`assets/concepts/kelvaris/kelvaris-aerial-fauna.jpg`) becomes a drone-type utility for the player (design its role first: scouting, scanning or carrying); (2) Gemini renders an actual creature for the Thermal Falcon, then it joins Kelvaris's fauna.

## Waiting on the owner or the Blender session
- [ ] **The system map's locked selector and target ahead from the reticle, in play** (`docs/hud/map-select/README.md`, built 2026-12-31 on SwiftShader): does the glide that brings what the selector rests on under the middle help or fight the stick (`GLIDE_RATE`, `SIGHT_MOVING_S` in `src/flight/mapsight.js`; or keep the glide only for steps and clicks), and does `T` / A pick what's on the dot in the chase view. The coordinator's shots: `node tools/map-select-shots.mjs --realgpu`.
- [ ] **The giants' ripples on the RTX and in play** (`docs/ripples/README.md`, built 2026-12-30 on SwiftShader): the coordinator's `node tools/ripple-sweep.mjs --realgpu --worlds ice,mavis,gen --n 240 --back --tag rtx-after --out docs/ripples` and `--alt0 1500 --alt1 500 --frames --tag rtx-close` (no rings in the frames) and `node tools/giant-perf.mjs --realgpu --only orbit` (the frame time); then the owner's gravity cruise in and out over Gauss 2724 f and Mavis 1102. Open choices: the same fix for the processor's giant (`giantflow.js`), and a look at Tamsin's and the water world's faint residual (the seas' shaders, not touched).
- [ ] **The giants' march on the RTX (1.4 to 3.3 ms)**: the one big card part left in a giant's air (`docs/engine/giant-perf.md`). The like-for-like for the lightning set's medians (main with the new tool): the doc's last section's commands.

- **A returning player's catch-up before the menu** (`docs/engine/startup-perf.md`, "Not done"): the wanderer's ship life is simulated a second at a time for the time away before
  anything is drawn, about 1 s for a day here (a week 7 s, the 120-day cap 2 minutes; perhaps a third of that on the RTX PC's processor). Options: run it in a worker beside the
  card's warm-up (the boot order changes), or let the game reach its menu without waiting for the wanderer. Which one, if any?
Nothing here moves until the owner answers or the Blender session delivers. (Entries are kept as written.)

**The smoothness push (2026-12-30):**
- [ ] **The card frame's architecture on the real card** (2026-12-31, `docs/engine/gpu-frame-map.md`): `node tools/gpu-frame-audit.mjs --realgpu --ab --json docs/engine/gpu-frame-map/rtx-ab.json --shots docs/engine/gpu-frame-map/rtx` (or `--only deep,station,rocky,galaxy` then `--only coast,mavis`): per scene the calls off and on, the pixels (must be identical), the pacing both ways, and each pass's GPU time. Then pick the next cut from the GPU times (the passes that cost), and say whether the coast's 2 readbacks a frame (SwiftShader: `render-post.js` flushLayers and lensFor uploads) happen on the card too.
- [ ] **The job workers, next** (2026-12-31, `docs/engine/workers.md`): the RTX numbers (the commands are in the note: a jump and a 30-day return, workers against `?jobs=0`), and
  the desktop shell checked isolated with its workers running (`tools/startup-perf.mjs --electron`: `crossOriginIsolated`, `jobLoad().shared`); the ground's rings
  and the plant and rock cells' heights on the workers from a scene snapshot (rebuild the body in the worker, test every input `relief()` reads, fill
  `ground.js vertexCache` ahead of the eye); the traffic's hulls, the HD meshes' bakes and the cities on the same pool; a score's room samples made on a worker
  (`synth.js makeImpulse`, a third of a score's first-play stall).
- [ ] **Single-frame hitches on the card** (2026-12-30, `docs/engine/hitches.md`): `node tools/hitch-run.mjs --realgpu --json hitch-after.json` on this branch, and `git worktree add ../sw-main <main before the merge>` then `node tools/hitch-run.mjs --realgpu --root ../sw-main --json hitch-before.json`: per event (cruise, audio, cam, sysmap, map, save, combat, dock, onfoot, undock, dock2, drop, jump) the worst frame, the frames over 16.7 ms and the p99, each slow frame with its cause (`--only` for some events, `--tree` for call trees). Then decide whether the scores' rooms are built ahead (about 50 to 75 MB held).

**Sagan Spire from Blender** (`assets/stations/SPIRE_HANDOVER.md`; the game side is built: `docs/engine/glb-loader.md`):
- [ ] When the export arrives: `node tools/glb-pack.mjs` (if uncompressed) and `node tools/glb-manifest.mjs assets/stations/sagan-spire --name sagan-spire`, read its warnings, look at it in `dev/glb-viewer.html?dir=assets/stations/sagan-spire`, then set `AERO_KINDS.spire.glb` and wire the pads (`land_N`), contact (`pushSphere`), the walk from the hangars and the lifts, one at a time (the doc's last section).
- [ ] The owner's real-card run of the loader: `node tools/glb-export.mjs`, then `node tools/glb-shots.mjs --realgpu`, `--realgpu --scene mavis --quick`, `--realgpu --budget 3 --zonemb 64` (no frame over budget while streaming, zero readbacks, no level popping in the fly-in).

- [ ] **The galaxy map: your own system picked, and the bubble view gone: try in play** (2026-12-29, `docs/DECISIONS.md` 2026-12-29, `docs/DONE.md`): pick the system you're in with the pad's A over your stem, a click on its dot, the down arrow after H, and the search; its facts in the side panel, 2 for its system map, B to bookmark it, a second tap to let it go. On the DISPLAY page: FACTION TERRITORY (was FACTION BUBBLES) turns the haze on and off; no TERRITORY picker. Shots on the card: `node tools/galmap-mw-shots.mjs --realgpu` and `--realgpu --perf 24`.
- [ ] **The Milky Way map fix on the real card** (2026-12-28, `docs/galmap-mw/README.md`): shots and timing with `node tools/galmap-mw-shots.mjs --realgpu --out docs/galmap-mw/rtx` and `--realgpu --perf 24`; the owner to judge the arms' pitch and width, the bar, and the field stars' density and brightness (the 3,000 and 12,000 ly views are still grid-heavy).

### Models and layouts

**The survey ship model (and its bridge)** — what the work is waiting on is the owner's concept and the Blender model:
- **Nav lights on the survey ship (the owner's call, 2026-12-31):** its hull (`data/ship3d.json`, `hull3d.js`) has no lamps; the green light seen over it until now was the fallback marker's (`docs/lamp-occlusion/README.md`). If it should carry nav lights and a beacon, they go into the layout as lamps with a tag (nav, beacon), and the halos and the card's blink follow.
- **Survey ship remodel (waiting on the owner's concept and Blender model):** the Beetle boards by driving under the ship to a belly lift or up a ramp into a bay. Needs ground clearance or a ramp sized for the Beetle (8.3 x 4.05 x ~4 m); today the belly sits about 3.3 m above the ground at the rover bay. Brief for Gemini: `docs/briefs/survey-ship-gemini.md`. See `docs/DECISIONS.md`.
- Open: the bridge still draws the log terminal; a real helm model for the high-detail pass (concept art in assets/concepts/interiors/) will replace the bollard later.

**The survey module:** the golden run's `survey` step is listed and skipped until the owner's module exists (delete `skip` in `tools/golden-steps.mjs`, write `STEP_BODIES.survey`; the rest of that item is in Next up, "The golden run").

**The Beetle's cargo and passenger modules** (the Blender session's `model/trailglass-beetle` work):
  - [ ] the passenger module (`assets/vehicles/trailglass-beetle-passenger/`, 11 seats, a rear stair, `pax_exit`, `pax_front_door`) on the flatbed as a kit: its own importer pass and a `BEETLE_KITS` entry (the old pod, pallet and lab stand there, drawn a fifth bigger);
  - [ ] the roof kits are plain boxes at the utility mount (the model has the mount, not the antenna or the lamp); the exports' `module_port` leaves and bolts do not move yet;

**The Beetle glass and HUD placements** (the Blender session's layout):
- [ ] When the Blender session's layout arrives (`heading`, `nav`, `attitude`, `comms`, `prompts`, `status`, `hud_area`, `hud_color`): look at the pictures again (`node tools/beetle-shots.mjs --body p1 --out docs/vehicles/beetle/glass-hud --only glass-day-ahead,glass-night-ahead,glass-day-left,glass-night-left,glass-day-waypoint,glass-night-waypoint`); read `mate_eye`'s box, the glass tint and the combiner strip; keep clear of the pillars it lists.
- [ ] The `cab_glass` mesh has gaps in front of the driver (no triangles to hit): the tiles use a 0.9 m plane and the marker sheet a fit; ask for the smooth subdivided inner surface the brief names.
- [ ] The hologram's HUD area (`HOLO.area`) was chosen by eye against the pillars and header; the Blender layout could state it (`readouts.holo_area`, read now).
- [ ] **Rover hologram HUD: parked (owner 2026-12-28), revisit later.** The owner found the Beetle's hologram HUD "horribly in the way of the entire view"; the cab HUD is now a flat screen display at the edges (`docs/rover-hud/README.md`, `CAB HUD: SCREEN`, the default). The hologram's code is all kept and reachable with `?cabhud=hologram` (or `setCabHud('hologram')`, the key `space-wanderer.cabHud`). When it comes back: fewer, smaller panels kept out of the middle, and the tidy-ups listed in `docs/vehicles/beetle/holo-hud/README.md`.

**Concourse layout ideas** (the owner's concepts, more to come):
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

### Checks on the owner's real card

- **The rings' rocks on the RTX** (`docs/ring-rocks/README.md`, 2026-12-31): `node tools/ring-rocks-shots.mjs --realgpu --time --before` (Saturn, Mavis 1102, Thal 3903 g, Ker 3867 h's resource site, the main belt's cluster, the catalog). Check 60 fps at 1X HIGH inside a ring and at a site (up to about 2,900 rocks, 345k triangles at Ker 3867 h's site), the shape table's prefetch (no hitch the first time a ring is in view) and the look of ice in full sun (bloom).

Everything built on SwiftShader and marked untested on a real card is waiting for the RTX; these are the checks, with the rerun commands:

- [ ] **TAA and the upscale on the card** (2026-12-31, `docs/taa/README.md` "On the RTX"): `node tools/taa-shots.mjs --realgpu --shots plants,rover,station,dogfight,giant --modes off,fxaa,taa,up --n 40 --tag rtx --out docs/taa/rtx` and `--realgpu --times-only --time-shots plants,giant,station --time-scales 2,4,6 --time-modes off,taa,up --tag rtx-times --out docs/taa/rtx` (the resolve's cost at 1080p: target well under 1 ms; 6X FROM 3X against 6X). In play: TAA at 2X and 2X FROM 1X low over the plateau and among traffic (trails behind ships, the cockpit soft, lamps' pinpricks, stair-steps on edges in the upscale). Open after it: the drives' plumes on fast ships show comb-like stripes under TAA (dogfight, `docs/taa/README.md`); the layered clouds' jitter offset by the frame while TAA is on and fewer steps (`gpu-cloud-layers-glsl.js` ign, `gpu-sea-draw.js`, `context.js gpuCloud3dSteps`), measured with `--ab`; the cover (walking) has no TAA.

- [ ] **The giants' storms on the card** (2026-12-31, `docs/giant-storms/README.md`): `node tools/giant-storms-shots.mjs --realgpu --tag rtx` (twelve shots: Mavis 1102's great storm and storm, the ice giant's dark storm, the generated giant's storm, each from far orbit, close orbit and the map's world view), and the cost: `node tools/giant-perf.mjs --realgpu --only orbit --frames 60` and `--only air` against the same on `git worktree add ../sw-before f1810048` (the giant pass's card ms within ~0.3 ms; the air now reads its cloud map again, which it hadn't since 2026-12-30). Do the storms look like storms (an oval the bands flow round, its wake, its puffs), at every distance, with no shimmer in GC?
- [ ] **The effects and the far ships in a giant's air** (2027-01-02, `docs/air-occlusion/README.md`: lasers, plumes, halos and trails laid in after the air's pass and fogged by their own distance; streaks dimmed by the air): `node tools/air-occlusion-shots.mjs --realgpu --out docs/air-occlusion/rtx` (five scenes, before and after each, about 5 minutes; `run.json` has the frame times at 71.7 km and the fog map's own time, `fogMapMs`). Then in play: the great storm with traffic about, lasers and the Redline Burn at 100 to 500 km over the ice giant with its disk behind. The far ships in gravitational cruise seen from inside Mavis 1102's air (the owner's report, clarified): `node tools/air-occlusion-shots.mjs --realgpu --high --out docs/air-occlusion/rtx-gc --only mavis-storm-15,mavis-storm-72,mavis-gap-15,mavis-gap-72` (four scenes, about 3 minutes; `run.json` has what each far ship is let through, by the processor's ray and by the card's map); in play, deep in the great storm with ships crossing the system overhead.
- [ ] **Lamps behind hulls and the starbursts on the card** (2026-12-31, `docs/lamp-occlusion/README.md`): `node tools/lamp-occlusion-shots.mjs --realgpu --preset ULTRA --time --out docs/lamp-occlusion/rtx-ultra` and `--preset HIGH --out docs/lamp-occlusion/rtx-high` (each picture before and after from one state; about 2 minutes). Look that no glare shows through the survey ship from below or behind, the thrusters' streams sit on the nozzles with no blob, the canisters throw no starburst, the star still has its cross; the frame's time before and after in `numbers.json`. In play: a lamp sliding behind a hull fades out over a few pixels, and races' dust and spray still read on HIGH.
- [ ] **The storms' lives on the card** (2027-01-02, `docs/storm-life/README.md`): `node tools/storm-life-strip.mjs --realgpu --tag rtx` (the map strips every 30 game days and the flight's view every 60 across a game year, for Mavis 1102, the ice giant, Jupiter, Saturn, Neptune and a generated giant) and the giant pass's cost with up to 14 vortices (`node tools/giant-perf.mjs --realgpu --only mavis:orbit,ice:orbit,gen:orbit --frames 60` here and on c7fde9ec).
- [ ] **The storm finder's pictures on the card** (2026-12-31): `node tools/storm-finder-shots.mjs --realgpu` (six shots: the flight's view and the map's of the ice giant and of Mavis 1102 from the same side, and the targeted storm low over the clouds).
- [ ] **The surface frame on the card** (2026-12-30, `docs/engine/surface-perf.md`): `node tools/surface-perf.mjs --realgpu --views sol --json sol.json` and `--views mavis --json mavis.json` (about 5 and 4 minutes; the before: `git worktree add ../sw-main <a main from before the round>` and the same with `--root ../sw-main`). Read each view's frame interval (median, p90, p99, worst, frames over 16.7 ms), the card's own time and its parts (which pass is dear on the real card: SwiftShader cannot say), and the descent's worst frames and their parts; the target is every view under ~10 ms and no descent frame over 16.7 ms. `--profile DIR` for the views that miss it.
- [ ] **The card's memory on the card** (2026-12-31, `docs/engine/memory.md`: the residency manager, the models' atlas grown as it fills, the index atlas, the interior's atlas let go while flying): `node tools/memory-run.mjs --realgpu` on this branch and with `--root` on a worktree of main, then `node tools/memory-report.mjs main.json branch.json` (the `nvidia-smi` column beside the ledger's GL bytes; LEAKS should be none), and `node tools/drum3-shots.mjs --realgpu --still` against main's (the drum close up: the same pixels).
- [ ] **Memory, what is left** (2026-12-31, `docs/engine/memory.md`): draw a `.glb`'s textures (they are read: `gltf.js texturesOf`, KTX2 through `src/render/gpu/ktx2.js`); a Basis Universal transcoder in a worker once its encoder can be run for a test file; the built drum's mips (21 MB on the card, box averages, not palette colors) as BC7; the drum's polygons (76 MB of objects) and the baked meshes' copies kept for a lost card (55 MB) let go when Sol is left and made again on the way back.
- [ ] **The page crashes across worlds, on the card** (2026-12-28, `docs/crash-memory/README.md`: what a system's worlds keep let go when it is left, the animal models and plant pools kept to a few worlds, a lost page loaded again by the desktop build): `node tools/world-soak.mjs --realgpu --visits 30 --buffers --stay 600 --step 100` (the GL bytes, the heap and `nvidia-smi` should level off after the first round; if the card's memory climbs while the GL bytes are flat, the growth is the driver's or ANGLE's), then `node tools/flora-v4-shots.mjs --realgpu --ledger` (every view should be taken). Also open: 53 other tools still wait on `… && window.__pilot.session.scene` and so keep their first scene alive (harmless in a short run; make the predicate a boolean when a tool is next touched).
- [ ] **ANGLE on OpenGL by default (Windows), with fallback: confirm on the card** (built 2026-12-21 from the owner's `gpu-events.log`: D3D11 stalled in FXC, `SW_ANGLE=gl` warmed up in 20.7 s; `electron/backend.js`, README "The GPU warm-up and the watchdogs"). Needs the user's machine: (1) a fresh start on Windows should say `backend decision: gl (default)` in `reports/gpu-events.log` and warm up with nothing skipped; (2) DEVELOPER, GRAPHICS BACKEND shows OPENGL and a press picks the next (RESTART TO APPLY); (3) an AMD or Intel card's first run is a trial (check the log's `GPU vendor` line); (4) the Steam overlay with OpenGL. Not testable here (no Windows).
- [ ] **GPU freeze on a real Windows card: confirm on the card** (found 2026-12-20: RENDERER to GPU froze the Electron build, and the next start hung on "catching up on ship life"; README "The GPU warm-up and the watchdogs", `docs/DECISIONS.md` 2026-12-20, `docs/gpu-warmup/`). Built without a real card, on SwiftShader with `?gpureal=1`: the warm-up a step a frame while the processor draws, the sea's programs kicked together and polled (KHR_parallel_shader_compile), loops the Direct3D compiler cannot unroll, the atlas capped by the card and the memory, a watchdog on the warm-up and the frames, context loss that does not loop, the Electron shell's ANGLE backend and a hang rescue, and a GPU DIAGNOSTICS file. Needs the user's machine: (1) switch RENDERER to GPU in the desktop build: it should say PREPARING THE GPU SHADERS n/15 and then draw on the card with no freeze; (2) DEVELOPER, GPU DIAGNOSTICS, and send the file (the per-program compile / link / wait times on that driver say whether FXC was the cost, and which shader); (3) if a step is still long, the diagnostics name it. **Update 2026-12-21:** the warm-up now degrades a pass at a time (the user's report: stuck at 10/15 on the sea, then GPU OFF): README "The GPU warm-up and the watchdogs", `docs/DECISIONS.md` 2026-12-21; check on the card that the sea builds in its 60 s (else the note says `GPU · SEA ON PROCESSOR (TOO SLOW TO PREPARE)` and DEVELOPER, GPU DIAGNOSTICS has its time), and that DEVELOPER, RETRY SKIPPED GPU PASSES prepares it again. Still open: `mesh` and `far` (70,000 characters of live code each) are the heavy sea programs; the cloud volume's program is only at boot because its steps gate on it; background retry of abandoned builds was judged not cheap and is not done. Not done: the other drawers' programs are still built one after another inside their own step (only the sea's are kicked together); the near ground's seamless shader and the cloud march's step counts are untouched; a TDR from a shader that runs long on a card is only caught after the fact (the context loss handler, three strikes).
- [ ] **Galaxy map on a real card: benchmark the map's GPU path** (2026-12-26, stage 5, `docs/galaxy-map/gpu-stage5.md`: the stars on the card's deck, placed by its shader, the REALISTIC glint one instance; run `node tools/galmap-stage4.mjs --realgpu --cpu --frames 30` (the territory is the haze: the bubble view was removed 2026-12-29, `--territory` is moot), `node tools/galmap-rec.mjs` and `--deck off` for stage 4's way, and `node tools/galmap-stage5.mjs --realgpu` for the pictures with and without the deck.) (2026-12-26, stage 4, `docs/galaxy-map/gpu-stage4.md`: the processor's recording cut down (the bubbles' world scene binned on the card, the fill in a worker, the haze kept); run `node tools/galmap-stage4.mjs --realgpu --cpu --frames 30` and again with `--territory haze`. Left: a REALISTIC glint as one instance, `drawMwStars`' per-star work.) (2026-12-24: the whole map is now one card frame and on by default on a real card, `docs/galaxy-map/gpu-stage3.md`: run `node tools/galmap-stage3.mjs --realgpu --cpu --frames 30` and `node tools/galmap-perf.mjs --realgpu --renderer gpu --viewport 1920x1080 --scale 1 --preset HIGH` (and again with `--mapgpu off`); the target is 60 fps at 1X HIGH with the whole galaxy in view. What follows is the 2026-12-21 state.) (2026-12-21: the benchmark's map scene was slow because of its own per-frame star records, fixed: 178 to 23 ms headless, `docs/galmap-perf/`, `docs/DECISIONS.md`). The map's card stages (`?mapgpu=1`) stay off by default until a real card's benchmark beats the processor's 12 to 13 ms draw: ask the owner to run the benchmark twice (once with `?mapgpu=1` on the address / `mapgpu` set) on the RTX and send both files. The processor path's remaining cost, in order: the haze raster (`render/haze.js`), the star field's per-frame selection (`galview.js`), the galaxy's own picture (`galmacro.js`).
- [ ] **Flying inside the gas giants on the card** (2026-12-28, `docs/giant-polish/README.md`: gusts, the great storm, auroras): `git worktree add ../sw-before 1fd6eef1`, `cp docs/giant-polish/giant-shots-base.js ../sw-before/dev/giant-shots.js && cp src/flight/greatstorm.js src/flight/aurora.js ../sw-before/src/flight/` (the same cameras in main's tree), then `node tools/giant-air-cost.mjs --realgpu --base ../sw-before --reps 9` and `node tools/giant-air-cost.mjs --realgpu --base ../sw-before --reps 9 mavis:great200 mavis:greateye mavis:greatwall mavis:aurin gen:great200 gen:aurin` (the air's march and over pass by the card's timer: the auroras in the sky cost the over pass most, SwiftShader 4 to 40 ms there); `node tools/giant-stages-shots.mjs --realgpu great aur --out docs/giant-polish/rtx --tag rtx` for the look. In play: fly into Mavis 1102's great storm (south, between the dark belts), coast with flight assist on and off in its wall and in calm air, and fly to a pole on the night side.
- [ ] **The gas giant air's cost on the card** (2026-12-27, `docs/gpu-giantair-cost/README.md`: records drawn into two sets of arrays, no copies; four calls a layer; 41 layers without a storm tower; ended rays draw nothing; each ray's settings once a frame; the noise one filtered fetch of a 3D table. SwiftShader: the march 141 to 112 ms over twelve views, pictures within 4 levels): `git worktree add ../sw-before bed159ed`, then `node tools/giant-air-cost.mjs --realgpu --base ../sw-before --reps 9` (before against after, by the card's timer, view by view) and `node tools/giant-air-cost.mjs --realgpu --ab "|AIR_NT8" --reps 9` (the 3D noise against stage 5's eight reads). The 2026-12-24 run had the air at 11 to 16 ms inside it.
- [ ] **The weather on the ground on the card** (2026-12-26, unified terrain stage 4, README "The weather on the ground"): `node tools/wx-ground-shots.mjs --realgpu --time` (rain, storm, snow, the wet ground after rain, the Beetle's cab and a Kestrel's cockpit in rain; the frame's time with the weather and clear), `--realgpu --real` (the field's own rain and snow), `--realgpu --terrain 3`; the look of the streaks, the flakes, the puddles' sky and glint and the water on the glass at 1X on the card.
- [ ] **The rain's look fixed** (2026-12-27, README "The look, fixed": the owner saw gray specks, many-colored pixels from the cab, real rain barely visible): `node tools/wx-ground-shots.mjs --realgpu --preset high --out docs/terrain/weather/rtx --tag rtx-fix --only rain,snow,rain-cab,rain-cockpit --time` and `--realgpu --preset high --real --out docs/terrain/weather/rtx --tag rtx-fix`, against `docs/terrain/weather/*-high-fix.png` (SwiftShader): thin slanted streaks, soft flakes, drops a few pixels across; the rain pass and the screen glass under 0.4 ms. The gray blocky specks over broken cumulus in every picture, clear ones too, are the cloud volume's jitter: to look at separately if the card shows them.
- [ ] **The ice giant beside Mavis 1102 on the card** (2026-12-28, `docs/ice-giant/README.md`: its look from orbit, its air with methane's blue light deep down): `node tools/giant-stages-shots.mjs ice:far ice:orbit ice:alt250 ice:tops25 ice:gap ice:deep ice:dusk --realgpu --out docs/ice-giant/rtx` and `node tools/planetshine-shots.mjs --only ice-giant --realgpu --out docs/ice-giant/planetshine-rtx`; fly to Gauss 2724 f and down into it.
- [ ] **A gas giant's air at its true scale on the card** (2026-12-28, `docs/giant-scale/README.md`: the haze and distance, the rings' arch and shadow from inside, the decks by pressure): `git worktree add ../sw-before 0256f32a`, then `node tools/giant-air-cost.mjs --realgpu --base ../sw-before --reps 9 mavis:alt250 mavis:tops25 mavis:inside mavis:gap mavis:dusk gen:tops25 ice:tops25` (the frame budget: SwiftShader had the march 123 to 109 ms and the over pass 4 to 6 ms) and `node tools/giant-stages-shots.mjs --realgpu mavis:horizon mavis:tops25 mavis:arch mavis:rshadowgap mavis:between mavis:water ice:horizon ice:between nyxar:archhigh --out docs/giant-scale/rtx --tag rtx`. In play: fly from Sagan Spire to the horizon, look up at the rings from 25 deg north, cross the ring shadow in the south (3 to 14 deg), and drop into the gap under the main deck. The numbers to tune are listed in the README (`giant-scale.js AP`, `atmosphere.js LAYOUTS[2]`).
- [ ] **The giant air's re-tune on the card** (2026-12-29, `docs/giant-scale/retune/README.md`: the light under the decks by the clouds' optical depth, the rings' shadow softened and filled, the edge-aware upsample, the glare band rolled off): `git worktree add ../sw-before 539f5cb3`, then `node tools/giant-air-cost.mjs --realgpu --base ../sw-before --reps 9 mavis:alt250 mavis:tops25 mavis:inside mavis:gap mavis:dusk gen:tops25 ice:tops25 mavis:archhigh mavis:between mavis:rshadowgap` (SwiftShader: the over pass +2 ms, the march +4%), `node tools/giant-stages-shots.mjs --realgpu mavis:horizon mavis:tops25 mavis:arch mavis:archhigh mavis:rshadowgap mavis:between mavis:water ice:horizon ice:tops25 ice:between nyxar:archhigh --out docs/giant-scale/retune/rtx --tag rtx`, and the upsample alone: `node tools/giant-air-cost.mjs --realgpu --reps 9 --ab '|' --post '{"giantEdge":false}' mavis:archhigh mavis:tops25 nyxar:archhigh`. Lightning: `node tools/lightning-shots.mjs --realgpu --only views --out docs/giant-scale/retune/lightning/rtx`. Look for: the deck's edge across the ring arch smooth, the glare band soft, the lower deck seen between the decks, a flash lighting the whole cloud bank (by day too, with less contrast). The ice giant's gap reads darker (the README's rough edges); the numbers to tune are in the README.
- [ ] **The rover's screen HUD on the card** (2026-12-28, `docs/rover-hud/README.md`: the Beetle's HUD a flat display at the screen's edges, the aft camera a small monitor at the right edge): `node tools/rover-hud-shots.mjs --realgpu --out /tmp/rover-hud-real`; look that the aft monitor's picture shows and sits clear of the pillar, and that the text reads at 1X.
- [ ] **The coast blur fix on the card** (2026-12-28, `docs/coast-blur/README.md`: the near sea's floor at the pixel's own size, one pattern for the near and far seas, shallows per pixel): `node tools/coast-blur-shots.mjs --realgpu --spots tamsin1,tamsin2 --alts 0.03,3,40,300 --sweep both --steps 13 --tag rtx --time --out docs/coast-blur/rtx` (and `--root <main checkout> --tag rtx-before`). Look for the floor clear at every angle and height with no switch, and for the 0.03 km pictures, which measured a little softer here.
- [ ] **The deep-giant frame on the card, second round** (2026-12-29, `docs/deep-giant-perf/README.md`, the second round): on the RTX, `node tools/redline-run.mjs --realgpu --only none --profile --out docs/deep-giant-perf/rtx2` (the wait now counted; each air and picture pass its own card ms; 2D ops a frame) and `node tools/hud-text-runs-check.mjs --realgpu` (must say the same pixels). Then cut what it names: the air's march (the star's shadow through the deck, `sunPast`, a fifth of it on SwiftShader), the picture's passes, or the HUD's remaining 650 fills (a picture per element).
- [ ] **The deep-giant frame on the card** (2026-12-28, `docs/deep-giant-perf/README.md`: the HUD's pixels as runs, the card air's setup and the escape margin cheaper, the same pixels and numbers; the grid quiet in a giant's air): `node tools/redline-run.mjs --realgpu --only none --profile --pshots --cpuprofile docs/deep-giant-perf/rtx/cpu --out docs/deep-giant-perf/rtx` (each part's processor and card ms, grid off and on) and `node tools/redline-run.mjs --realgpu --profile --out docs/deep-giant-perf/rtx-full` (the owner's 18 ms run again). If the card's parts are most of what's left, `post` (present, the film look) or the air's passes are next.
- [ ] **Superbolts, sprites and elves on the card** (2026-12-29, `docs/lightning/README.md`): `node tools/lightning-shots.mjs --realgpu --only super`, `--only tle`, `--only tlestrip` (writes into `docs/lightning/`). Judge the blaze inside the deck, the sprites' color and faintness, the elf ring, and the rarity (`SUPER.roll`).
- [ ] **The oceans rework on the card** (2026-12-30, `docs/oceans/rework/README.md`: the open sea's look, the storm's soft towers and smooth horizon, the snow's flakes, under the water with lamps and particles): `node tools/ocean-pack-shots.mjs rework --realgpu` (writes into `docs/oceans/rework/`; the before set: `git worktree add ../sw-before c58afb1f`, copy `dev/ocean-pack.js`, `dev/ocean-rework-views.js` and `tools/ocean-pack-shots.mjs` in, `node tools/ocean-pack-shots.mjs rework --realgpu --out <here>/docs/oceans/rework/before`). Judge the look at 1X; the frame times next to the README's; zero syncs and readbacks on every row, the floating row too.
- [ ] **Damian 1020's clouds by day look blocky** (seen 2026-12-30 in the rework's `damianRings` view, before and after: big squarish cloud shapes with hard steps over the sea, and Mavis 1102 hidden behind them): the clouds' passes, not the sea; not looked into.
  Traced (2026-12-30/31, the surface agent and the D3D round 2): Blackwater's towers (`gpu-sea-glsl.js SEA_FS_STORM`): gone with the storm pass off. Read from the shader, not the march (its binary search narrows a wall to about 40 m even at 2 to 3 km steps): a tower is the storm cover's footprint stood up between a base and a top; the wall's threshold (`twEdge`) wobbles with the height by only +-0.08 of cover, which moves the wall some 5% of the core's radius on the cover's ramp, so from 40 km its silhouette is straight; the base (`TW_BASE` x 0.72 to 0.88) and the top (`twTop`) vary slowly, so they read flat; and `edge` is opaque a short way inside the wall. The fix is a look change (walls billowed by a 3D displacement of a km or two, a rounded top, the opacity by the depth into the cloud): picture work for the owner's eye, not done in the D3D round.
  - (2026-12-30, the surface round: it is **Blackwater's towers**, `gpu-sea-glsl.js SEA_FS_STORM`, seen from the coast: the block goes with the storm pass off and stays with the volume off or the old deck; not the ray's ellipse (1.35 to 1.5 times the core changed nothing) nor the storm's cover grid. Left for the sea's rework, whose file it is: `docs/engine/surface-perf.md`, "Not done"; `node tools/surface-perf.mjs --views coast --shots DIR --shots-only` shows it.)
- [ ] **The giant air's fence posts on the card and in play** (2026-12-30, `docs/air-ticks/README.md`): `node tools/air-ticks-shots.mjs --realgpu` and `--realgpu --off`. Check that the posts' pace reads well when actually flying (cruise, a glide in, the gravity drive in the air), that the ladder and deck names stay clear of the pitch ladder, the gauge and the Redline panel deep down, and the chase view.
- [ ] **Frame time on foot on the card, round 2** (2026-12-31, `docs/engine/walk-perf.md` "Round 2"): `node tools/walk-perf.mjs --realgpu --scene arrive,ship,duct,concourse,fight --json walk2-rtx.json` and the same with `--off --json walk2-rtx-off.json` (before), then `--realgpu --scene ship,duct,fight --shots walk2-rtx --ab`. In play: a firefight in an infiltration site (the tracers, blasts, grenades and muzzle flashes, and the gun in your hand, should look as before), crawl the survey ship's ductwork, and step down the gangway onto a station's concourse for the first time after docking (no long frame).
- [ ] **Frame time on foot on the card** (2026-12-30, `docs/engine/walk-perf.md`): `node tools/walk-perf.mjs --realgpu --json walk-rtx.json` and `--realgpu --off --json walk-rtx-off.json` (the old way: before), then `--realgpu --scene ship,concourse,fight --shots walk-rtx --ab` (stills, the card's way against the old). Walk the concourse, a cabin of the survey ship with no window and an infiltration site: the look should be as before (bloom, FXAA, fog), the frames smoother; say if a door, a poster or the far end of the hall looks different.
- [ ] **The main thread's garbage, round 2, on the card** (2026-12-30, `docs/engine/cpu-frame2.md`): `node tools/cpu-frame.mjs --realgpu --scene galaxy --no-heap --no-profile` three times on main and three on the branch, alternated (the GC line: MB/s and the pauses), then `--realgpu --scene station,cruise,combat,rocky,sysmap --no-heap --no-profile` twice each way. Also open a new system and fly near its worlds for the first two minutes (their maps are made then): no change in their look.
- [ ] **The models on the card, on the card** (2026-12-31, `docs/engine/models-card.md`): `node tools/models-card.mjs --realgpu --json models-card-rtx.json --shots models-card-rtx` (six scenes: Earth's station and traffic, orbit with the ship behind the eye, cruise, a busy station, four pirates, a black hole; about 3 to 4 minutes); the before: `git worktree add ../sw-before 6c6a6a4b` and `--realgpu --root ../sw-before --json models-card-rtx-before.json`. Read the models' part on the card and the card's frame per scene (SwiftShader has no timer queries), the hole's JS (the processor no longer rasterizing the ship there), and that readbacks stay 0; look at `models-card-rtx/hole-A.png` against `hole-B.png` (your ship by the processor and by the card).
- [ ] **The main thread's JS per frame on the card** (2026-12-30, `docs/engine/cpu-frame.md`): `node tools/cpu-frame.mjs --realgpu --no-heap --no-profile --json cpu-frame-rtx.json` (every scene, about 4 min), then `--realgpu --scene station,combat,rocky --keep cpu-frame-rtx` and `--scene galaxy,sysmap,onfoot,concourse` for the profiles. For a before: `git worktree add ../sw-before 69ae4ddc`, copy `tools/cpu-frame.mjs` and `tools/cpu-frame-lib.mjs` there, run the same.
- [ ] **Frame times on a real card** for the stages that only have SwiftShader numbers: `node tools/gpu-fx-frame-times.mjs`, `gpu-ground-frame-times.mjs`, `gpu-sea-frame-times.mjs`, `gpu-races-frame-times.mjs`; the golden run (`node tools/golden-run.mjs --realgpu --renderer gpu --step drive-out --profile out.cpuprofile`, then `node tools/profile-summary.mjs out.cpuprofile --frame-only --game`); the unified terrain (`node tools/terrain-descent.mjs --realgpu --prebake`); the city and the descent on the version-2 benchmark (see "The city at night" in Next up); the Beetle's drawing and the drum's 174k polygons; the volume clouds at LOW and HIGH; opponents' cockpits (`node tools/opponent-cockpits-times.mjs`).

### Listening checks (the owner's ears)
- [ ] **Hull creaks, groans, pops and ticks in the ice giant** (2026-12-30, `src/audio/hull-voice.js`; **2026-12-31: made audible, the owner had heard none: about 4 LU under the engines at the cloud tops, level past the rating, a stick-slip creak and a swelling groan; hear them first on `dev/audio.html`, "Flight layers", The hull ...; `docs/storm-finder/README.md`**): thin creaks near the tops, deeper and more often toward the water deck with groans and a rumble there; pops on a fast dive at the lower decks, settling ticks after leveling off; the submersible's creaks at depth. Right sound? Too often or too rare?
- [ ] **Thunder from the hidden cloud flashes** (2026-12-30, `docs/lightning/README.md`): a soft rolling bed in storms (169 thunders for 42 bolts in the play test). Too busy?
- [ ] **The spider lightning's and megaflash's long rolling rumble** (2026-12-30): does it fit the walking channel overhead?

  - [ ] Hear the four improved versions against the originals and say which should replace them (the originals stay the
        default until then), and whether the levels and the small-speaker bass sound right on a laptop speaker.
  - [ ] Hear it against the recording and say what to change (levels of the sirens against the drone, the bass lift,
        which parts to drop), then hand back the exported arrangement JSON to be made the default.

- [ ] **The giants' storms as real storms** (2026-12-31, card, `docs/giant-storms/README.md`): open the map (2) on Mavis 1102: its great storm a red oval with a pale collar, the bands bent round it and a turbulent wake on one flank, not a spiral; fly to it, far and close. The ice giant's storm a dark spot with white companions on its equatorward edge. Right colors and size? Wake long enough? Should the great storm's weather (its eye and spiral bands in the air, its lightning in an eyewall) become an anticyclone's too?
- [ ] **Storms coming and going** (2027-01-02, card, `docs/storm-life/README.md`): over a few days of play, Mavis 1102 looks as painted with a few small storms over it that come and go (an outbreak's bright puffs growing into an oval, later fading into its band); the storm finder lists them by kind with their age; Saturn's great white storm once a game year; Neptune's Great Dark Spot gone for a while and back elsewhere. Are the lifetimes (a twelfth of real) and Mavis 1102's number of storms (2.8 on average) right? Polar cyclone clusters (Jupiter's, Saturn's hexagon's) are not drawn yet; the great storms do not slowly shrink.
- [ ] **Find a storm in a giant and fly into its lightning** (2026-12-31, `docs/storm-finder/README.md`): open the system map (2), zoom into the ice giant or Mavis 1102: the storm is ringed in violet with its flashes a minute; Q/E to it, hold Enter, then fly or drop from GC toward the target. Does the map's giant look like the one you fly into? Is the storm where the map says? The first map face takes about a second on the card (the texture shows until then).

### Decisions for the owner
- **Owner's review, 2026-12-31 (answers so far):**
  - Latchwing: small for now; may grow a little and likely stays a salvage ship for mission-specific work ("go here, look for this, obtain and deliver"). Its future form is open.
  - The 8 km sensor lock: the owner wants to test it in play before deciding.
  - The ripples over the giants in gravity cruise: gone (confirmed in play).
  - Deep lightning in the ice giant: seen once out of gravity cruise.
  - Hull creaks and groans: not heard in play: being investigated (claude/wip-review-fixes).
  - The cruise meter still says SC: to read GC (gravity cruise).
  - Storms: the planet map doesn't seem to match the storms in play, so storms are hard to find: map and play to share one storm model, and storms markable as targets.
  - Fence posts and the altitude ladder: work; the ladder may need work or a redesign.
  - The Redline burn: works; its button text and HUD layout may need a redesign soon.

- [ ] **The Latchwing's role:** stay a salvage tender (as built: the recovery jaw, the bay's gantry and clamps, the
      docking collar for boarding derelicts), or become a passenger taxi (it has one bunk and no seats, so its
      inside would need rework first).
- [ ] **The fighter orders' default buttons:** the Elite binds put them on the D-pad held with a bumper, which here
      would delay the power pips to their release (or catch them while a bumper's held for the throttle). They
      start unbound; pick buttons when fighters exist.
- [ ] **The sensors' 8 km lock:** ships and canisters farther off show gray and can't be targeted. Keep it, widen
      it, or make it a module to upgrade.
- [ ] **From the GPU stages (2026-12-16, full text in `docs/DONE.md`, "Next up"):** (1) the processor's 2x explosions are twice too wide; the card's look is the 1x look at any scale: keep it? (2) a far station's speck is now depth tested (the processor showed it through nearer worlds); (3) the cab is fixed in the view's angles, so a wider lens widens it: pin it to the reference lens instead (`CABOPT.cabPinned`, built and off)? (4) the 0.6 cap on the cloud's ambient in a giant's air (a processor number kept) makes hulls deep in bright cloud flat; a softer cap would show their unevenness and darken them against the processor.

## Next up

- **Effects queued by the owner (2026-12-30), after the smoothness round.** Card only; the processor path keeps what it draws. Each starts with shots and a frame-time budget on the RTX:
  - *(Built 2026-12-31 on SwiftShader, `docs/skylight/README.md`; left: the RTX shots and timing `node tools/skylight-shots.mjs --realgpu --time`, a better camera on Saturn's rings, tuning `SKY.rough`/`SKY.amb` on the real card. Planetshine stays the diffuse light of the worlds it picks, sharing the cube's colors, without counting them twice.)*
  - **Sky lighting on ships and stations (image-based light from the drawn sky):** the procedural sky (stars, Milky Way band, atmosphere scattering, the nearby planet's disk and its lit side) rendered into a small cube map a few times a second, filtered for diffuse and a few blur levels for shine, and used to light hulls: ambient from the sky's color, a sheen from what's around. Planetshine becomes part of it. No photo skies.
  - **Water reflections of ships, stations and the shore:** built on SwiftShader (2027-01-02, `docs/water-reflect/README.md`, `docs/DONE.md`). Left open: its frame time on the RTX (`node tools/water-reflect-shots.mjs --realgpu --times`), the night lamps' streaks and the reflections in play looked at on the card; not reflected yet: the clouds' volume, the city, a course's trackside pieces, the unified terrain.
  - **Color grading per place and mood:** one grading pass (a 3D lookup table or lift/gamma/gain), set per place: colder in ice giants, warmer at sunset, each station's own mood, underwater, the jump. Blends between places; works before the palette/dither options.
  - **Water reflections of ships, stations and the shore:** the sea, lakes and rock pools mirror what stands over them, not only the sky. Planar reflection for the sea near you (one reflected pass at low resolution), screen-space reflection where cheaper; ripples bend the reflection; Fresnel kept.
  - **Color grading per place and mood:** one grading pass (a 3D lookup table or lift/gamma/gain), set per place: colder in ice giants, warmer at sunset, each station's own mood, underwater, the jump. Blends between places; works before the palette/dither options. **Built 2026-12-31 on SwiftShader** (`docs/color-grade/README.md`, in DONE); waiting for the owner's look at the grades and an RTX run (`node tools/grade-shots.mjs --realgpu --time`).
  - **Painted material maps on models:** normal, roughness, metalness and occlusion maps from Blender exports (the Sagan Spire first) read by the .glb loader (`src/models/glb/`) and lit by the sky lighting above; still in the pixel style at 1X, sharper at higher render scales.
- **More effects, to be worked on gradually once the four above are done (owner, 2026-12-30).** Aimed at a high-fidelity 1080p mode: tie each to the render-scale and preset settings, so the 1X pixel look stays as it is. Card only. In rough order of value:
  - **Temporal anti-aliasing and upscaling:** draw lower, rebuild a sharp 1080p picture from earlier frames; also smooths the ray-march and cloud noise. The enabler for 1080p at 60 fps.
  - **Auto-exposure (eye adaptation):** the eye adjusting between a dark hangar and sunlight, a night side and the star. **Built 2026-12-31 on SwiftShader** with the grading (`docs/color-grade/README.md`: a meter chain to 1 x 1, a light key per place); the keys and speeds are for the owner to judge.
  - **Temporal anti-aliasing and upscaling:** draw lower, rebuild a sharp 1080p picture from earlier frames; also smooths the ray-march and cloud noise. The enabler for 1080p at 60 fps. *Built 2026-12-31 on SwiftShader (`docs/taa/README.md`, DONE.md): the RTX check is under Checks on the owner's real card.*
  - **Auto-exposure (eye adaptation):** the eye adjusting between a dark hangar and sunlight, a night side and the star.
  - **Shadow maps:** soft shadows from every object onto every other (cascades outdoors, local lights' shadows in hangars and stations), plus contact shadows.
  - **Ambient occlusion everywhere:** ships, stations and the ground, not just on foot.
  - **Bounce lighting from light probes:** colored light off walls and the ground (a red-lit hangar tints the ship red).
  - **Volumetric fog lit by local lights:** floodlight beams in hangars, headlights in a giant's haze, smoky interiors.
  - **Heat haze and distortion:** behind engines, the Redline burn, over lava and deserts, jump space.
  - **Lens glare and lens flare ghosts:** soft glow round stars and bright lights, flares from the cockpit glass, star spikes, and the line of colored orbs and rings (lens flare ghosts, with a halo ring) that runs from a bright light through the picture's center, as the owner showed in a photo of the sun (2026-12-31). Card only; faded by how much of the light is hidden; tied to the presets.
  - **Cockpit glass:** dust, scratches, frost in cold air, rain streaks, the dash reflected at night.
  - **Decals:** scorch marks, hull damage, pad wear, bullet holes, the rover's tracks.
  - **Ground parallax and displacement:** rocks and cracks with real depth on foot and in the rover.
  - **Underwater light patterns (caustics), foam and spray.**
  - **Aurora** on worlds with magnetic fields.

- **On foot, round 2 (left open 2026-12-30, `docs/engine/walk-perf.md` "Not done"):** a fight's raster on the card (its shots and blasts are pixels plotted into the raster against its depth, and the gun is drawn on the picture after the view: a card pass for the shots, the interior pass with the gun after it); the ductwork's raster; the people's sprites hashed every frame by the card's atlas (new objects with the same picture); the concourse's long first frame on arrival.
- **The shipyard's turning ship and the system map's port views on the card (left open 2026-12-31, `docs/engine/models-card.md` "Left on the processor"):** `src/flight/preview.js` draws a 96 x 54 picture into the panel each frame the tab is open (0.2 to 2.1 ms here, the Latchwing dearest). On the card: its own small target drawn by the models pass and a quad over the panel where the picture goes (as the cockpit's feed tiles, `feed-tiles.js`), never the card's picture copied into the panel's 2D canvas (a readback).
- **On foot, round 3 (left open 2026-12-31, `docs/engine/walk-perf.md` round 2, "Not done"):** the live back walls' redraw (every visible room's on one 0.15 s clock: spread it over frames, and draw the concourse's ahead with the state at hand); the doors' nearness check (every door against every person, every frame: a grid); a site's faces in exactly one plane with their walls (the processor z-fights there too: push them out a few millimeters, a change to its picture: the owner's call).
- **The main thread's JS, round 2 (left open 2026-12-30, `docs/engine/cpu-frame.md` "Not done"):** the galaxy map's 260 to 720 MB/s of garbage (100 to 190 minor collections in 6 s; the sampler sees a sixth of it: find its sites); the fight's shield hologram on the card (its 1,300 fill styles a hit are 27% of the fight's JS); the pilot's `pl` object as a class (dictionary properties); flight's last 5 to 14 MB/s (the constellations' lines, the halos' list, array growth).
- **The main thread's JS, round 3 (left open 2026-12-30, `docs/engine/cpu-frame2.md` "Not done"; round 2 took the galaxy map's sites, the worlds' maps, the foam and `pl`, `docs/DONE.md`):** the fight's shield hologram on the card (its 1,300 fill styles a hit are 27% of the fight's JS; no exact ImageData way exists); the galaxy map's last megabytes a frame (each star's place and foot arrays, read in about forty places); `landColorPg` (terrain version 4) worked in numbers as `landColor` is; flight's other per-frame lists (the constellations' lines, the halos' list).
- **Coast blur, part 2 (left open 2026-12-28, `docs/coast-blur/README.md` "Still open"):** the breakers on beach shelves are written but not yet seen in a shot; foam lines and wet-sand run-up on the land side are not done. Also seen there: a saguaro standing in shallow water off Tamsin's shore (plants seem to be placed by the land's height and not the sea mask).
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

  The lighting track below is the backbone (its steps 3 and 4 are the clustered lights and the shadows). Also wanted after it:
  - volumetric fog and lights per room;
  - screen-space AO;
  - particle steam and dust;
  - CRT screen material for in-world displays;
  - a render scale of 2x so detail reads.
- **Lighting track (owner, 2026-12-22): in-game lighting like the Blender renders of the Beetle (cab by day and night, the cabin, the cargo ramp at night), then better.** Steps in order; each is card-only (the processor's path stays as it is):
  - Steps 1 (filmic tone mapping) and 2 (baked lighting for the Trailglass Beetle) are done and untested by the owner: `docs/DONE.md`, "Next up". The float (RGBA16F) frame that lets lights brighter than 1 reach the curve is built (`docs/float-frame/README.md`). **Open from step 2:** the posed doors and steps and the rolling wheels carry no bake while they are away from rest (or, for a wheel, a static one); big flat panels only have a ramp between their corners (a lightmap would give a pool of light: the second UV set asked of the Blender session in `docs/briefs/lighting-blender.md`).
  - [ ] **3. Clustered small lights from the models' light slots, and emissive strips lighting what is near them.** The game collects each model's named light slots (`lights` in `layout.json`) and its emissive paints flagged `light` into a short list near the camera, and lights each surface from the nearest few. Adds into the float frame (`docs/float-frame/README.md`).
  - [ ] **4. Shadow maps for a few key lights** (the searchlights, the headlamps, the hangar's floods, the lamp posts): the lights marked `shadow`.
  - [ ] **5. The same treatment for the survey bridge, the stations and the hangar:** the bake script generalized from the Beetle (its model-specific parts are the scene's ground, the switch gating and the level names), the lightmap (second UV set) for big flat areas.
  - The Blender session's brief for all of it: `docs/briefs/lighting-blender.md`.
- **Music: Claude writes and maintains the game's scores, in place of Codex (owner, 2026-12-22).** Not a mood-and-instrument generator that turns out similar pieces. Instead, a score editor where the owner and Claude see the music and keep working on each score by hand:
  - *The tool (dev page):* every score in the game in one list (today's `src/audio/*-score.js`, `improved/*-v2.js`, the arrangements, `dev/scores.json`, `data/score-presets.json`). Each score is shown as a piano roll or tracker per voice: notes, chords, drums, sections and loops, tempo and key, the instruments with their synth settings. It plays through the game's own synth (`src/audio/synth.js`, `mix.js`) with play/loop/solo/mute per voice. Notes and sections can be edited by hand. It saves back to one readable score format the game loads, diff-friendly so changes can be reviewed and committed.
  - *Moods and stems:* scores keep the music director's situations (exploring, combat, stations, mining, planets, giants, and so on) and their intensity layers. The tool can preview the transitions between them.
  - *Then:* a pass over every existing score: keep what works, rewrite what doesn't, and more variety per situation, written rather than generated.
  - `dev/score-generator.html` and `src/audio/generator/` stay as a sketching aid only.
- [ ] Wire the scores into the game (they are only on the test page): Codex's routing in
      `proposals/audio-score-handoff.md` (explore, planet, mining, giant, combat), and where Last Stand, Far Shore
      and Cosmic Sirens belong (a bigger fight; the edge of the known; the loneliest stretches of deep space).
- **Ship sounds (owner, 2026-12-22):** a pass on the ships' sounds, using principles from favorite games but nothing copied: engine hum and throttle, thrusters, boost, gravity drive spool and engage, warp drive charge, jump and exit, the drop out of gravitational cruise, landing gear, docking clamps, hull stress, alarms, the cockpit's ambient. The owner will name the sounds and moments to start with.
- **Rover driving runs at about 30 fps on the owner's RTX** (golden run, `docs/golden/README.md`): drive-out has a 32.6 ms median and 564 of 1189 frames over 33 ms; parked on the ground is 22–25 ms. Profile drive-out on the card. Suspects are near-ground processor work (ground rings, statics, records) and the Beetle's draw. Also prepare the Beetle ahead so deploy's 475 ms first frame goes away.
  - **Done 2026-12-21 (perf job, `docs/perf/rover-drive/README.md`, `tests/rover-drive-perf.test.mjs`):** moved to `docs/DONE.md`, "Next up" (rerun on the owner's card is in Waiting).
  - **Done 2026-12-27 (`docs/perf/drive-profile/README.md`, `tests/drive-profile.test.mjs`):** the drive-out profile tool and the cuts it led to (the near rings' records kept where they hold, the volume's cloud shade from a lattice kept between frames, the near rings made ahead of the eye by its speed, the grids made once a frame, the grass's keys as numbers): moved to `docs/DONE.md`, "Next up". Run it on the owner's card: `node tools/drive-profile.mjs --realgpu --profile drive-prof --json drive.json`.
  - **Left (ranked by the profile, in the README):** the sky's gradient is still a processor loop over every pixel (a card pass would take it: the frame's color is then the card's from its first pass); the ground's frame records (`gpu-ground.js frameRecords`) for the nearest rings: now only the triangles whose tile or facing changed are worked out, the test itself still a triangle a frame (port the tile choice and facing to the vertex shader); the coarse cloud-shade field: done for the volume's shade (2026-12-27), the sheet's one tap a node is as it was; the aft camera is still a second world render by the processor when it is drawn (draw it on the card, or smaller); the rocks' and plants' notes a frame (`render.js detail`, `gpu-ground.js packPlant`: 1,300 a frame); the game's own step (about 3 ms), the HUD (1.5 ms). The first gravitational-cruise frame: its music score and a first-draw shader build are what the profile here shows; the card's own first-draw costs (driver shader builds) are only on the card.
- **Continuum travel (owner, 2026-12-21): seamless jumps, no loading screen.**
  - *The jump as a live trip (built 2026-12-23, `docs/continuum/README.md`):* the jump plays from the cockpit. Stars stream past, and the sky's stars move to where they sit seen from the destination, interpolated along the jump, while the next system loads behind it (systems are still built per system, `prepTick`-style). Arrival blends into the new system with no cut.
  - *Gravity drive between near systems:* the in-system drive can carry the ship across to a close enough neighbor, with the target system loading in as you near it. Choose the range limit so a trip stays under a few minutes. **Built 2026-12-26, untested on the owner's card (`docs/continuum/gravity-cross.md`, `tests/gravity-cross.test.mjs`):** a neighbor within 6 ly targeted from the galaxy map (J) or the navigation list, J in gravitational cruise; the drive's own well law out of the wells, 5 ly a minute between the stars (the standard trip to 6 ly: 2:56), the destination prepared from half way, the system handed over 60 AU out, the drop at the jump's arrival distance at 30%. Cancel in deep space rests the ship there; saves mid-trip are the pre-cross state. Left: the owner's judgment of the look on the card (`node tools/gravity-cross-shots.mjs --realgpu`).
- **Unified terrain, stage 4: weather on the ground (owner, 2026-12-22), after stage 3.** All driven by the planet's weather field, the same one that moves the clouds and the wind in the trees:
  - *Built 2026-12-26 on SwiftShader, untested on a real card (README "The weather on the ground", `docs/terrain/weather/`, `tests/ground-weather.test.mjs`; the done part is in `docs/DONE.md`, "Next up"):* rain and snow round the camera with wind-driven sheets; water on the Beetle's windshield and a cockpit's glass; the wet ground, drying after, puddles and their ripples; fresh snow building on the ground (versions 1 to 4). **Open from it:** snow on rocks, plants and the models, and wet models (the bastion's roads, the pads); the ground's state is the eye's column's out to its reach (a ring from high up).
  - *The weather's ground on river worlds from the card (owner, 2026-12-27, later):* since the river settling fix, `wx-ground.js` reads the ground at 10 km (world map) and 1 km (near tile) on worlds with rivers, so valleys narrower than about 1 km don't shape the weather (pooled fog in a narrow gorge sits as if its floor were higher). The card already works out the exact ground with its rivers every frame: let it write the weather's heights into a small texture the cloud and fog passes read (no readback), giving full detail without the processor cost. Small gain, about the size of the settling fix; not urgent.
  - rivers that flow as water, not just valleys;
  - storm sea states with foam and spray;
  - splash and impact flipbooks;
  - lightning shapes.

  Procedural looks come from Blender shader nodes through the stage 2 converter (`tools/blender/mat2glsl`). Blender's ocean modifier, the same FFT method as `sea-fft.js`, is used to design the sea states. Everything moving runs live in the game's shaders and particles.
- **Unified terrain, stage 3: world scatter and craters (owner, 2026-12-21).** Today's trees are too simple and the rocks are pyramids. **Rocks and craters built 2026-12-27** (`docs/terrain/rocks/README.md`, SwiftShader only): the pool of 64 + 32 shapes on the cube-face lattice with four LODs, its per-planet looks and fragment detail, local clustered density (version 4's biomes), outcrops on steep ground and pebbles, felt where drawn; crater decals (color and normal, `?craterdecals=0`). Left for the rocks: run on a real card (`node tools/rock-crater-shots.mjs --realgpu`); impostors are not needed for rocks (the 12-triangle LOD covers far); version 1 and 2 worlds get no crater decals (no crater list on the card); a quadric simplifier would give better middle LODs than clustering.
  - *Asset library from Blender:* several tree species per biome; bushes and grass clumps; rocks from pebbles to boulders; outcrops and cliff chunks; per-planet looks (alien flora, ice spires, lava rock). Each gets LODs chosen by size on screen, with dithered crossfade, plus a baked impostor (billboards seen from several angles) for far away.
  - *Generated, not stored (owner, 2026-12-21):* trees, rocks and outcrops come from generators in the game, with Blender as the place to design and preview them. Each species or rock type is a parameter set authored in Blender, exported to JSON by a converter, and run by the same generator code in Blender (Python) and the game (JS), checked against each other.
    - *Rocks (reworded 2026-12-22: a pool, not unique shapes):* a pool of base shapes (64 + 32 shapes per world, built on the cube-face lattice that JS and GLSL share, so what you see is what you collide with), each instance placed with its own scale, rotation, tilt to the slope and depth sunk into the ground, plus surface detail (noise and Voronoi cuts, cracks) in the fragment shader that does not change the silhouette. Nothing stored per rock. The owner confirmed the pool is what they wanted (`docs/DECISIONS.md`, `claude_review/Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_2026-12-22.md`).
    - *Trees:* a branching generator (space colonization or L-system) builds a pool of meshes per species from seeds, in the background like `prepTick`, cached. Per-instance shader variation on top (bend, lean, crown squash, branch sway, leaf color jitter) keeps instancing fast while making every tree look different. *(2026-12-27, version 4 only: built in JS, `src/flight/flora-gen.js`, 11 species plus three per alien world, three levels and an impostor each, a pool built in 2 ms slices and kept for the session; per-plant lean, bend, crown and leaf color on the card; `docs/flora/generated.md`. Left: the Blender (Python) twin checked against it; versions 1 to 3 keep the Blender species.)*
    - *Generated LODs and impostors:* lower detail levels and impostors are generated the same way.
  - *Wind (owner, 2026-12-21):* foliage and grass move with the world's wind field (the weather's direction and strength), all in the vertex shader. Trees: trunk sway, branch bend, and leaf flutter with per-branch phase, so the windward side and the lee side move differently. Gusts travel across the landscape as waves, so a gust visibly sweeps through a stand of trees. Grass: dense instanced blades or clumps near the eye, bent by the same traveling gusts, so wind visibly rolls across a field. It fades into the ground material's own animated shading farther out. *(2026-12-27: trunk sway, branch bend and per-branch leaf flutter were there; a gust field carried down the wind, shared by trees and grass, added on version 4's worlds (`?floravary=1` everywhere): `docs/flora/generated.md`. The far grass fading into the ground's own animated shading is not built.)*
  - *Placement:* GPU instancing, placed deterministically from the world seed per ground cell, so the same spot always has the same tree. Each instance gets a random yaw and a scale of about 0.6–1.4. Trees stay near upright with a few degrees of lean. Rocks and outcrops tilt with the slope and sink partly into the ground. Density and species come from biome, slope, altitude and moisture, with clustering, not uniform sprinkling. Boulders big enough to matter also go into JS collision for the rover. *(2026-12-27, the plants on version 4: the climate's biome chooses species and density per cell, woody plants clumped by a seeded noise; `?floragen=0` the old picks. Rocks, outcrops and boulder collision: separate work.)*
  - *Craters:* Blender-baked crater sets (bowl and rim height, normal, albedo), applied by the terrain shader as decals from the world's crater list. Semi-transparent overlays (ejecta rays, darkened or brightened rims, impact melt, dust) blend over the base material, at varying size and rotation so no two match.
- **Pinned (owner, 2026-12-21): LOD switching is too visible (the racers).** *Built 2026-12-27 for the racers on the card and the rock pool* (`src/vehicles/lod-plan.js`, `docs/terrain/rocks/README.md` "LOD"): a generated middle level (~40%), each level's error against the full model, drawn alone under 0.35 px and crossfaded by dither up to 0.5 px at the real render scale. Left: `tubesession.js` (its triangle budget) and the processor keep their two-level switch; untested on a real card. Keep LODs for performance, but choose them by size on screen instead of distance. Switch only when lod0 and lod1 differ by under about half a pixel at the current render scale, which at 320x180 means much farther out. Add a middle LOD (about 40% of lod0) so no step is big, and use the dithered crossfade per `docs/DECISIONS.md`'s LOD rule.
- [ ] **Unified planet terrain: what is left** (stages 1 and 2 are done on SwiftShader and untested on a real card: `?terrain=unified`, `docs/terrain/unified/README.md`, `docs/terrain/unified/stage2/README.md`; the text as first written, with the stage 2 entries merged here, is in `docs/DONE.md`, "Next up"). Left from stage 1: the ball's cloud sheet over the surface below 400 km, collision/cities/rivers on it, lakes under a map texel, the first frames' hitches (tables and patches made ahead), a frame-difference measure of the geomorph, a real card. Left from stage 2: tune on the real card with `node tools/terrain-descent.mjs --realgpu --prebake`, a lava and an ice look on the worlds that use them (KTX2 not needed so far). The terrain contract's first step is built (2026-12-22, `docs/terrain/contract.md`): rocks, plants and the settlements' flats are on the unified surface. Next: cube-face drainage, then stage 3 (instanced scatter: trees, rocks, outcrops with random yaw, scale and lean, impostors; crater decals) and stage 4, below.
- [ ] **The golden run: fill the `survey` slot when the survey module lands** (built 2026-12-21: `tools/golden-run.mjs`, report and numbers in `docs/golden/`, `tests/golden-steps.test.mjs`). The run covers supercruise to Earth, the drop and glide, descent, landing, a module on the Beetle, a map mark driven to and back, stow, lift-off; the `survey` step is listed and skipped until the owner's module exists (delete `skip` in `tools/golden-steps.mjs`, write `STEP_BODIES.survey`). Also open: run it on a real card and a desktop GPU for real frame times (this machine's are SwiftShader's); the glide ends 5 to 7 km short of the landing mark and the run lands where it ends (no steering to the mark yet); the Beetle's drive stops at boulders (the run backs off and goes round: `detours` in the report). Also open (review P2-3): the golden slice covers the station end: undock, approach, request docking and dock join the run. The `survey` step waits on the survey module (see Waiting).
- [ ] **The city at night is still over 10 ms on the processor** (2026-12-21, `docs/perf/cpu-hotspots/`: 30 to about 20 ms headless, the descent 42 to 8, the handoff's spikes gone). What is left, in order: the ground's rings' statics and per-frame records (`staticTris`, `groundMemo`, `crispVerts`, `frameRecords`: make the next rings ahead of the eye by its speed, as `warmGround` does the grids), the city's life (`CityLife.frame`: `pedestrians` re-walks every door in 550 m each frame; a worker for the far tier), the streets' cells (`genCell` on the frame the eye reaches a cell: make ahead). Then repeat the three scenes on the RTX with the version-2 benchmark and send the file.
- [ ] **The Trailglass Beetle as the rover: what is left** (done 2026-12-21, untested on a real card, full text in `docs/DONE.md`, "Next up"; README "The Trailglass Beetle"; `docs/vehicles/beetle/`). **In progress: the Beetle can be left behind** (owner, 2026-12-22; `docs/DECISIONS.md`): the player can leave the rover parked, board the ship and take off; it stays where it was left while the player stays in the system; jumping out of the system with it still parked loses it, after a confirmation warning; a replacement is bought at a station or settlement; terrain-version pins only need the current system. Still to do:
  - [ ] the full 802,000-triangle model is drawn pruned (faces under 1.5 to 10 cm2 dropped, `KEEP_AREA` in the importer: 59,000 outside + 40,000 cabin faces): a texture-less retro look hides it from the cab at 320 x 180, a higher render scale will want the threshold lower (a card with the headroom could take 2x the faces);
  - [ ] the cabin's lamps (`layout.json` `lights`) do not light the walls: the cab is lit by one ambient (0.62) while you are in it; the area lamps (ceiling strips, amber floor guides) as the card's own lights are next;
  - [ ] the walk's collision is a floor grid with a hunched walk's radius (13 cm): the aisle past the seats and the bench gaps are right as the plan shows them, but there is no stooping, no sitting in the passenger seats, no stairs in the model (the step wells are a ramp);
  - [x] **done 2026-12-26:** the aft camera tile is drawn by the card (`src/flight/card-feed.js`: the rear view at 80 x 45 into a texture of its own, the tile written on the card, nothing read back; `node tools/aft-feed-check.mjs`, `docs/gpu-everything/README.md`); the old flat cab (Beetle model off) keeps the processor's feed. Still open: the map tile is a heading-up radar of the signals, not the terrain map;
  - [ ] drawn whole (`docs/vehicles/beetle/trim-fix/`): look for sub-pixel shimmer at 1x render scale in motion; if the dynamic wheels (139k triangles posed on the processor each frame) or the 129 MB cockpit upload bite, thin only the moving parts or ask for a thinned copy for the processor renderer (`keepFace(..., true)`).
- [ ] **The drum, what is still weak** (drum2 built 2026-12-20, the hull's detail pass drum3 the same day; README "The station", `docs/models/drum2/`, `docs/models/drum3/`, `tests/drum2.test.mjs`, `tests/drum3.test.mjs`): drum3 did the hull (geometry at 142k triangles, a 4096 atlas with baked wear and stencils, a detail layer in the shader, LODs baked from LOD 0 with the crossfade's biggest step 1.5, the hangar's drop-out, the preload, the pylons' tips). Still weak: (1) the unique texel is 1.7 m on average (the plate tops are denser); the finer grain is the shader's procedural half- and quarter-texel layer, not painted content, and a station seen from 100 m is geometry first; (2) the hull's module is 35.6 MB (the 4096 atlas as indexes in base64) and the card's atlas 256 MB: it wants a compressed texture path or a streamed atlas before Quest; the cost of 174k polygons on a real card was not measured (the evidence used a software card); (3) LOD 2 has no corner nodes and a plain girder (within 18 m of LOD 0's silhouette, under a pixel at its sizes); (4) the stencil's letters are cut by the seams between plates (they are painted on the plate tops) and the plate numbers are 6 texels tall; (5) the bays are rooms with arms, a gantry, a booth and tanks, not yet a ship being serviced; the service arms do not reach the ship; (6) the ring between the hulls (corridors, tanks, the spine) exists only in the cutaway renders, nothing in the game can look into it; (7) the chase camera in a small bay is kept inside the room but is close; (8) a settings-menu toggle for the lift skip (`profile.padLift`) is not in the menu yet; (9) the other station kinds were moved back 350 m but their structures were not redrawn for the longer drum (only the pylons' reach was restored); (10) the hangar and the bays are still at the drum2 detail bar.
- [ ] **Models from Blender: what to upgrade next** (the pipeline, the Courser and the settlement's control tower are built 2026-12-20, README "Models from Blender"; `?models=classic` gives the hand-coded meshes back). In this order (most seen first):
      (1) the other shipyard ships: the Linnet (the starter you are given back), the Kestrel, the Latchwing (already Blender-made but low), then the built hulls of `src/ships/` (Wren, Tern, Mule, Heron, Barrow) and NPC classes in `traffic.js`, by the same recipe (`tools/blender/models/<id>.py`, attach points held to `shiptypes.js`; concepts in `assets/concepts/ships/`);
      (2) the stations' exteriors: the drum (`stationMesh`, MODE.station: it needs its slot, pads, doors and lamp tags carried in the format first: STATIONS.md), the aerostats and the ocean rigs (`assets/concepts/stations/`), the settlement's domes, habitats, pads and apron (the tower is done);
      (3) the survey ship (`hull3d.js`, 138 m, the one you start in): its triangles are the card's MODE.ship, so it needs a mode of the format of its own; (4) city buildings (`src/city/`: a kit of towers and shopfronts behind a flag, coordinated with `gen.js` and the city pass, which draws boxes today);
      (5) props and people: the canister, the markers, the skiff, the settlers (sprite sets exist: `tools/blender/render_sprites.py`); (6) the Beetle, when its own session is done (wheels and suspension arms are attach points the format already has room for).
      Done since: smooth shading, mips and the LOD crossfade for every built model; the Courser is rebuilt racer-level (16k triangles; README). Next for the Courser: its racer-level cockpit (20k-30k triangles, textured boards, free look with the panels' screen positions kept), animating the canopy, the ramp and the turrets through their pivots, a chunkier body closer to the concept. Pipeline gaps: a texel density chosen per part (small parts waste atlas margin), a second UV set or a trim sheet for repeated parts, turntables of every LOD, an animated-part type (doors, gantries, turrets), the processor drawing the HD LOD 1 for the shipyard only (done) and nowhere else, and loading the models ahead of the first frame (the hand-coded mesh draws until the module has loaded).
- [ ] **Drum station pads, what is still weak** (built 2026-12-20, README "Every pad is a guest pad", `src/flight/padboard.js`, `tests/padboard.test.mjs`, pictures `docs/stations/pads/`; card path only for the pictures, untested on a real card). (1) The ships *ahead of you in the queue* are numbers, not ships: the pads they are given are not shown taken. (2) Visitors give way to *you* (eased aside within 90 m), but two visitors can still cross in the tunnel: arrivals are only spread by each pad's own phase. (3) A pad's load is its system's people and a seeded trade, not the economy's tier (`padLoad`); an `?padsfull=1` station is a developer's. (4) Traffic is flown for `scene.station` only (the nearest drum): a second station in the system has its board (own key and load) but no ships drawn until it is the nearest. (5) The clearance's ten minutes (`CLEAR_S`) are new: there was no timeout before. (6) `models.js` `visitor()` (the old static parked ship) is dead code now; it was left because the model pass edits that file. (7) `assets/models/STATIONS.md` says nothing of parked ships or guest pads, so it was left as it is.
- [ ] **The planet generator (terrain version 4), what is left** (built 2026-12-26: crust age in the heights, hotspot tracks along the plates' motion, a climate of temperature, winds, rain, rain shadows and the sea's distance, thirteen biomes from it driving the deserts, the snow line, the rivers' flow and the map's colors and materials; `?terrain=unified&terrainv=4`, `docs/terrain/planet/README.md`, `tests/planet-gen.test.mjs`). Left: (1) the climate is a yearly mean on ~200 km cells: no seasons, monsoon reversal or ocean currents; (2) the biomes do not yet choose the rocks or the clouds' cover (the plants' kinds and densities: done 2026-12-27, `docs/flora/generated.md`); (3) a dry rocky world has no climate (no seas: no rain to carry), only the crust's age; (4) the map is painted for the scenes' default version, so a world pinned to version 3 in a version 4 flight shows version 4's colors and coasts (visual only); (5) the real card has not run it (SwiftShader only), and the shots here are without the terrain materials; (6) version 3's own float32 weak spots (a coastal range's fade: 1.96 m on `mw1:0.-6.-2.3 p2`; an island's flank) are fixed on version 4 only.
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
      *Note (2026-12-22): the owner moved the music to hand-written scores (the Music item in Next up); the generator stays a sketching aid, so wiring its presets into the director is no longer planned.*
- [ ] After the HUD styles (CONSOLE, VISOR, CLUSTER, HALO) are in: the in-game menus. The pause menu, options,
      station services, ship panels and the rest read plain; clear up their layout (grouping, spacing, what's on
      which page) and give them a style of their own that matches the HUD look the user settles on. Start with
      mockups of two or three directions over real frames, as with the HUD concepts, before building.
- [ ] **Coordinates: what is still weak** (built 2026-12-20, README "Coordinates on the worlds"). The HUD line is on the classic layout and the four HUD styles' world layer, but its place under the heading box is only photographed in the classic one. Bookmarks and the target's panel carry no coordinates (bookmarks name ports, not ground; a ground target would want them). The map's cursor reads the point under the locked reticle, not a free mouse hover. The map's grid has no degree labels. The "go to coordinates" target is built (README "Waypoints on the ground").
- [ ] **Waypoints on the ground: what is still weak** (built 2026-12-20, README "Waypoints on the ground"). The marks are not in the bookmarks list (those are of ports, by system) and a mark is kept per flight save, not with the record. The beacon is placed on the world's coarse `relief()`, so where the near ground adds detail it can sit a meter or two off the surface, and it is one color for the target and the others. The panel is only photographed with the keyboard's entry (the controller's keys are drawn, not photographed), and there is no free mouse hover to place at. A mark in another system is kept but not shown until you are there. Also: `markPos` puts a waypoint at the world's radius, not on the ground (a kilometer off in a basin), and the beacon in the world floats there.
- [ ] **The clouds as a volume: what is still weak** (built 2026-12-19, README "The clouds as a volume"; `?cloud3d=0` gives the flat sheet back, the graphics screen's CLOUDS row picks the quality). Done from "The clouds at the switch": a deck with a thickness grown from the coverage field (stratus, cumulus towers, a storm's base), raymarched on the card, above, in and below, the underside from the ground replaces `SEA_FS_SKY`'s, worlds with clouds and no seas get it (`GpuSea.drawClouds`), the sea's and ground's shade from the volume's sun optical depth, the ball's `fsBack` in the near air. Left: (1) no half or quarter resolution with a depth-aware upsample: full resolution, the cost is the step budget (SwiftShader: 1.3 to 2.8x the sheet's frame; a real card and a Quest 2 are unmeasured, and two eyes of it would want the upsample); (2) **earth1 at low sun still steps +7,+9,+12 on its land-cloud pixels at the switch** with `fsBack` in: that term was not the cause (about one level there); the ball's land under a partly clear sheet is shaded by the clouds' shadow, the mesh's frame under the sheet is not looked at; (3) a tower's light is the analytic column plus one tap, not a light march (canyons too bright), and each cumulus cell's own size does not set its height; (4) Blackwater's volume is its dark base only, the towers above stay the storm pass's; (5) the ground's shadow field is still the JS 48 x 27 nodes (now of the volume's sun optical depth, `sunTau`): a GPU node pass for the ground is not built (the sea's nodes are the card's); (6) the sunset's tint is by the star's height only; the billows' noise does not drift with the map; (7) a rocky world's deck uses the ball's map cover as is (no per-world humidity or climate beyond `climateOf`'s thick-air and cumulus look).
- [ ] **The weather and the ten genera: what is still weak** (built 2026-12-20, polished the same day: README "The weather and the ten genera in three layers", "The clouds, polished"; `docs/worlds/clouds2/`). Done in the polish: a shape function a genus, the ground's shade from the full volume (the sea's function), lightning, the cockpit's veil, speed. Left: (1) **the speed targets are met only at 50 and 10 km**: VOLUME LOW is 5 to 10% over the old deck among the clouds and on the ground, HIGH 1.2 to 1.35 times; a coarse per-frame occupancy texture of the weather field, quarter size at LOW with an edge-aware upsample and temporal reprojection are not built (the lever left is the broad fields' work per ray; the half-size march's upsample got a soft edge-aware filter for the thin edges' specks on 2026-12-27, `docs/worlds/cloud-specks/`, which is not the quarter-size speed lever; temporal reprojection would also converge the thin edges without the filter's softening); (2) cirrocumulus is never alone in the field (it needs the same system as cirrus), so its picture is cirrus fibers with grains among them; cirrus hooks are faint at 320 x 180; (3) the cumulonimbus is still blocky in the pictures (the half-size march gives it 2 px blocks at 800 x 450) and its lightning is seen only on the cell's own tower, not on its neighbors; (4) a cloud shadow on the ground is a 49 x 28 field, so its edge is soft and 20 pixels wide, and dark patches from clouds toward the sun can be far from any cloud in the picture; the ground's shade is on only where the card's effects are (`raceFx`: a real card, `?gpufx=1` on a software one); (5) the cockpit's veil is a blend toward the cloud behind, not a real fog of its glass; (6) the weather map is still the 384 map's height (104 km a texel; the fine map's height code saturates), so only broad ranges show orographic banks, and the evidence ranges are in calm systems found by the grid; (7) a black speck or two remained at a far tower's top in the gallery before the lightning fix (a negative or non-finite flash term; guarded now), not seen after; (8) a city shares the rule, not the field; the moon's halo, the dusk color of high ice, and a Venus-like total deck remain as before.
- [ ] **The clouds, fuller: what is left** (2026-12-23, `docs/clouds/fullness/README.md`, "Rough"): frame times on the real card (SwiftShader: up to 1.4 times dearer from above); the white glow sunward inside a cloud; flat-white sunlit stratus; the blue patch under trees at one Earth lake (the card's coast against `wetAt`, not the clouds').
- [ ] **The near ground, crisp: what is still weak** (built 2026-12-19, README "The near ground, crisp"). (1) The coast is a mesh edge at the ring's cell (4 km at the 300 km handoff, 4 m on the ground): a per-pixel coast on the ground (the ball's height contour, from the fine map plus the fine terms, with the ground writing its own depth where the contour puts land over a sunk cell) is not done. (2) The handoff's step in brightness is fixed over land (README "The handoff, matched") and over the sea (README "The sea's shelf": the near sea reads the ball's own fine-map shelf through the same GLSL, and takes the ball's haze from high up; `?nearshelf=0` gives the old sea back); what is left is the ball's clouds, which the mesh has no twin of (the pictures take them off), and **earth1 at low sun: the land under the mesh is 10 levels brighter at 295 km than the ball's at 305** (flat pale-gray lobes on 400 m land near the coast, `tools/near-handoff.mjs --suns low --full low`; it is NOT the shallows counted as land (the game's `wetAt` says land there and `relief()` 400 m) and not the beach tint (`sandK`, tried off: no change); the cause is not found: the mesh's color for that ground differs from the ball's, and the ball's looks darker). (3) *(done: one fine-map texture on the card, `gpu-fine-map.js`, read by the ball, the near ground, the near sea and the worlds' pass.)* (4) Snow and alpine rock come from the map's color and the pixel's slope, not from the pixel's own height against a snow line; rivers are the drainage raster at its resolution (a vertex-interpolated share), so a river narrower than a cell is lost until the cells are fine. (5) The processor's `ground()` and the parity scenes still draw the old per-triangle look.
- [ ] **Approach snapping: what is left** (2026-12-26, `docs/approach-snaps/README.md`, `node tools/approach-snaps.mjs`). Fixed: the grain's seam that swept the ground, the far sea over low plains (the chord's sagitta), beach sand far inland, the haze jumping as the eye crosses a coast, rivers popping in at the handoff, the near sea's parabola, the blurred coast of a map world's ball. Left: (1) the 300 km handoff is a dithered crossfade over 300 to 150 km since 2026-12-26 (`src/flight/handoff-fade.js`; no flag left at the handoff on golden, Earth's coast, Mars, the generated world, the water world; Earth's ball coast read where wetAt puts it, half the pixels of disagreement with the mesh's); what the band still shows is what only the mesh has (rivers, lakes under a texel, Earth's coast within 2.5 to 4% of the pixels), a 4 x 4 pattern in those places for the band's length, and the unified surface (`?terrain=unified`) keeps its own fade and the old switch for its sea and sheet. (2) Lake wedges below the handoff (x2.6 to x3.5, one region each): small waters sampled by each ring's vertices; a per-pixel water contour would cure them. (3) The water world's flags are its cloud layers flown through. (4) Not tried on a real card.
- [ ] **The near ground, seamless: what is still weak** (built 2026-12-20, README "The near ground, seamless", `docs/worlds/near/seamless/`; `?seamless=0` gives the crisp look back). (1) The coast is the mesh's contour, continuous now (it morphs with the rest) but not a per-pixel contour from the terrain function; a shore vertex's sea depth is each ring's own rule, so a coast vertex still differs a little between two rings. (2) The pops the old meshes made were small in the measure (`tools/near-pops.mjs`), so what the geomorph buys is by construction and by the tests more than by a big measured drop; no real card has been tried (SwiftShader only; a frame's ms there are relative). (3) The outer eighth of each ring is the coarser lattice (half the detail), the price of the nested morph. (4) The map's shift is under a texel: biome edges stay where the 1024 x 512 map has them (a finer source of color, per-pixel biome from height and rain, would break the texels for real). (5) The bump has no shadow; rocks and plants grow out at their reach but plants are still flat triangles; a stone's growth is the card's drawing only (collision is full size). (6) The shallows' flat pale patches seen from 125 km to 2 km on earth1 are the sea's own job ("Fix sea shallows"), not this one. (7) The processor's `ground()` is as it was.
- [ ] **Cliff faces and the seabed: what is still weak** (built 2026-12-20, README "Cliff faces and the seabed", `docs/worlds/near/seabed/`; `?nearfill=0` and `?seabed=0` give the old looks back). (1) No generated world has a natural face over about 20 degrees (the plates' relief is 8 km over hundreds of km), so the black-face evidence is a mesa made with a settlement's level; a real cliff generator (escarpments from the plates' boundaries, sea cliffs at a coast) is not done, and a world with one would show the sky's fill working on faces nothing here has met. (2) From just above the surface the sea is the shelf's look (the map's depth to 90 m), not the mesh's floor: where the mesh and the map disagree about the shallows (the mesh follows `rawRelief`, the map the fine texture) a pale patch can sit over deep floor and the other way; the sea does not read the floor's depth. (3) The underwater view (round two, 2026-12-26, README "The underwater view, round two"): the waves from below are the sea's sixteen biggest (the shader's sum, not the FFT grids the sea pass draws: the small chop the sea shows from above is a procedural ripple from below, and the drawn mesh can stand a few cm off the processor's surface, so at the waterline the frame over the line is the sky where the drawn mesh would be met from under it); the caustics and the shafts are a procedural net (not the waves' own focusing); no surface foam from below, no plankton color, no bioluminescence, no turbidity at a river's mouth (only a shallow floor's murk); the deep is pitch black past the blue's depth (about 500 m with these optics) but the ground pass's own floor shading still keeps a faint glow under it; a hull in the water gets the caustics but no fill from the water; no droplets on the lens after a crossing; the processor draws none of it. (4) The floor's color is sand, silt, ooze, rock by slope: no kelp, coral, shells or sea-floor plants, no creatures, no rocks on the floor (detail() scatters none under water), no vents. (5) A water world's floor is noise (a swell, ridges, trenches), not plates; a sea with no plates has a shelf from the coast's distance, which cannot make a trench. (6) Cost: a ring's statics over sea are 3 to 7 x the old (`bedDepthM` per vertex: `rawRelief` twice), rebuilt as the eye moves over the water; it should be spread over frames (world-prep's slices) and the coarse rings' floor sampled at the finer ring's lattice only where it is near. (7) The near ground over water is drawn in full under the sea (1.7 x the ground pass in SwiftShader over sea scenes; a real card is untested): rings beyond the sea pass's own range could be left out when the eye is above the water. (8) The processor's `ground()` and the parity scenes are unchanged: an eye under the water on the processor sees the ball from inside it.
- **GPU roadmap, what is left** (stages 1 to 5g, the races' stages 1 to 4 and the near sea and ground are done and untested on a real card: the whole record, with the per-scene tables of stages 5c and 5d, is in `docs/DONE.md`, "Next up"). What a frame still does on the processor, and what moving it would take:
  1. **The sky** (`drawSky`: the stars, the nebula, the galaxy band, rasterized into the 320 x 180 raster and uploaded once a frame as the frame's first layer): a full-screen sky pass reading the same star list as a texture or points, the band and nebula as a cube or equirect texture sampled by view direction. Resolution-independent by construction; about a day's work (Now 5).
  2. **The ground's per-frame records** (370 KB: the grain's phase of every triangle, float64): a double-single origin and the phase in the vertex shader (Now 5).
  3. **The clouds' shadow nodes** (`gpu-clouds.js`: about 1,400 evaluations of `cloudAt` a frame, JS): the sea's own `nodes` program over the same grid (the OCEAN library and the ground's units are the plumbing: 2 to 7 are the ocean maps', 0 to 9 the ground's).
  4. **The racers' shadow casts** (`shadowCasts()`, a few dozen triangles a racer, JS): the cast triangles in world space with the plane and the star as uniforms, projected in the vertex shader; the shadow's strength over water is a constant (28/255) where the processor had the sea's own sunlit share by pixel: the sea's fragment shader could write its sun share into a second target.
  5. **Particle state** (`plumes()`' aging trail of up to 1,600 puffs, `racesession.cues()` building 100 to 1,000 lines and 160 puffs a frame): a transform-feedback pass over a puff buffer would age and spawn them on the card; the streaks' lattice is closed-form in a shader.
  6. **The water:** the ships' shadow share over water, the ground's contact with the sea. (The GPU FFT is done, 2026-12-23.)
  7. **Still bringing a frame back** (`stats.gpuFrame.syncs` names which): the ground's own world of a world the card did not take (`drawSteps`; a water world's ball high over it; near the sea it is dropped since 2026-12-23); ships' shadows past six at once and over water; on foot, the interior's ambient occlusion and fog (the pass exists: `GpuPost.ao`) and the picture's effects over a walking view; the camera feeds and the interiors, which still take `app.js picturePasses` through a canvas.
  8. **Left from stages 5d to 5g:** a `lensFor`-bent *model* (ships near a black hole), points and smudges in a giant's air, the far worlds' own specks, the cab and cockpit when the frame's end or its models are the processor's, a giant whose ring has over 32 bands (it keeps a sync for its rings), the giant's ray grid (3 px blocks at 1x since stages 2 to 5; finer rays and a half-resolution march are one number each; the march's own cost cut 2026-12-27, `docs/gpu-giantair-cost/`: what is left of it is the work a point, a third of it the star's shadow, and the processor's `propsAt`), glass, lamps and windows that keep the one sample of the air's light, the halos' records (48 bytes a disc could be 16).
  9. **Left of the storm (stage 3b, job 3):** a 3D cumulus (the cumulus is the sheet's cover only), rain splashes and drops near the eye, forked bolts, thunder (the audio's), the towers' flat base, the storm seen from above the sheet (not looked at in a picture).
  10. Rocks and plants take no cloud shadow yet (the rings only) and no per-pixel lamps; Earth's cloud shadows wait on the ground's rivers.
  Frame times on a real card are still to be taken (`node tools/gpu-fx-frame-times.mjs`, `gpu-ground-frame-times.mjs`, `gpu-sea-frame-times.mjs`, `gpu-races-frame-times.mjs`): see Waiting.
- **A 1080p option, later (the user's intent, not scheduled):** after stage 5. Build every GPU stage resolution-independent now
  (W and H from the renderer, nothing tied to 320x180, sampling ready for sharper textures, nearest by default for the retro
  look). Retro 320x180 stays the default; 640x360 and 960x540 come first; 1080p needs sharper textures and decals, alien
  sprites, more model detail, anti-aliasing, and the pixel-tuned effects (grain, dither, palette, 2-pixel rules) made scalable.
- [ ] **Landing that follows the ground.** Every vehicle (the ship, the skiff, the rover, and other ships setting
      down) settles at the angle of the ground under it, not level to the world: the terrain decides the landing.
  - [ ] What's on the ground counts too: buildings and pads at settlements, fauna, and every terrain element (rocks,
        boulders, outcrops). A craft can't land through or on top of something it doesn't fit on, and rests on what
        it can. *(the boulders count now: a foot on one tips the craft; buildings, fauna and outcrops still to do)*
  - *Done parts of this item: `docs/DONE.md`, "Next up".*

## Cities that feel alive (planned 2026-12-18, from the user's references; our own style, nothing copied)

**The full plan is `docs/cities-plan.md`** (milestones A to F, costs, open questions); its first pass (the city generator, city life, city lights from orbit, ambient sound, conditions and weather, and the scale from the rover) is done: `docs/DONE.md`, "Cities that feel alive".
Detailed but seen at 320x180; life from systems more than art. Hybrid: a few hand-made hero places, the rest generated from a kit.
- [ ] **5. Later:** hero places hand-built from a Blender building kit (like the trackside kit); walkable shop interiors; taxis and shuttles the player can hire.

## Shipping on Steam

The user's goal (2026-12-16): the game ships on Steam. VR is on hold (2026-12-21: it may be dropped; see On hold at the end). The decided route, in order:
- **Flat Steam game: Electron + steamworks.js**, everything routed through `src/platform.js` (the first spike is `electron/`, see the README's "Desktop build (Electron)").
  The renderer is the game's own page, unchanged; the shell serves the repo over an `app://` protocol (ES modules don't load from `file://`), with `contextIsolation`, no
  `nodeIntegration`, and a sandboxed preload that exposes `window.electronAPI` (saves, fullscreen, quit, Steam hooks). `platform.js` picks its Electron backend only when that exists.
- **Overlay caveats.** The Steam overlay hooks the graphics API of the process; in Electron that is Chromium's GPU process, and it works best with GPU acceleration on (the shell sets
  it) and with the window's graphics on a normal path (ANGLE on OpenGL by default on Windows since 2026-12-21, D3D11 as its fallback: `electron/backend.js`; **re-check the overlay with the OpenGL backend**, and with `--angle=d3d11` if it does not hook). Steam may treat the app as software-rasterized if acceleration is off, and then shows no overlay.
  Test the overlay per OS (Windows first, then Linux/Steam Deck, then macOS), with the game launched from Steam, not from a terminal, and check Shift+Tab, the achievement toast and the
  screenshot key. steamworks.js has its own notes on overlay and Electron (`electron-fix` for the overlay); read them when the first Steam test is made.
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
- **What needs the user's own accounts (none done, no account steps taken):** a Steamworks partner account (identity, tax and bank forms, the one-time app fee per game) and the
  **app ID** it issues (put it in `steam_appid.txt` for development, or `SW_STEAM_APPID`); the store page (capsule art in Valve's sizes, trailer, screenshots, description, tags,
  age ratings) and its review; build depots (SteamPipe, `steamcmd` with a build account) and a release branch; **code signing** (a Windows Authenticode certificate, an Apple Developer
  account and notarization for macOS, nothing for Linux); the achievement and Steam Input definitions on the partner site; and a decision on the name, which Steam checks.
  Packaging itself (electron-builder or electron-forge, with the game's files bundled and `electron/` as the app) is the next code step and needs none of these.

## Everything on the GPU

The user's direction (2026-12-16): the game is GPU-first (no processor drawing, no readbacks; the Quest 2 target and stereo were put on hold on 2026-12-21, see On hold at the end). **The processor renderer is
now a legacy fallback, kept only while it costs nothing**: it is left working as it is, not extended and not made to match new card work; new effects are card-only; parity
against it is kept only where it is cheap and catches a card bug. The aim is a GPU-only game with WebGL2 as the minimum. **2026-12-23: a flight frame reads nothing back and sends no processor picture (the golden run fails a step that does), the sky included: audit and what is left in `docs/gpu-everything/README.md`.** What is still drawn by the processor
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
- **The galaxy and system maps** (`galview.js`, `sysmap`, `panels.js`): the territory haze and the map geometry already have a card path (`src/render/gpu/haze-gl.js`; the bubbles' was removed 2026-12-29,
  `mapgeo-gl.js`) that reads the picture back into the map's canvas; the labels, lines and markers are canvas drawing. Take the rest of the map the same way as the HUD (a canvas as a
  texture) first, then the lines and discs as instanced draws.
- **`app.js picturePasses` and the page's canvas `drawImage`/readbacks** (`src/render/app.js`): the flight frame's picture effects are on the card inside the frame and its end is one
  `drawImage` of the card's canvas; what still reads a canvas back is any picture that is not the flight frame's own (the camera feeds, the interior, the menu), where bloom,
  FXAA, sharpening and the palette take `getImageData`. With the interior and the feeds on the card these go; the last `drawImage` goes when the picture is presented from WebGL
  to the page or, on the Quest, to the XR layer's framebuffer.
- **The camera feeds** (`src/render/feed.js`, the switcher): a second view of the world drawn to a canvas for a screen in the cockpit. Each is a flight frame at a small size: render it
  with the card into a texture and use the texture on the screen (no canvas at all): this needs the frame to be more than one (below).
- **Sea, left after oceans pack 1** (2026-12-23): the card's FFT, floating and the drawn-coast shore are done; left: a real card's frame times (`node tools/ocean-pack-shots.mjs times --realgpu`); foam's memory on the card depends on its history (cosmetic); the race water's cost (about 3 to 6 ms a frame of the race sim in Node, from 1); a suit can step off a floating ship; the under-water pass still takes the mean sea as the waterline. *(2026-12-30, the oceans rework: the floating ship's shadow readback is gone (`render-post.js shadowsByFx`) and the rain's and the HUD's "under" now come from the waves (`gpu-under.js underwaterView`; the underwater pass already did); still left: a suit stepping off a floating ship (the walk's code meets the craft's, which the underwater navigation work owns now), the race water's cost, foam's memory)*
- [ ] A test coast: one shoreline field (height, sea level, depth, distance from shore) for the map, the
      landing and the renderer; swell, foam and run-up at rover height.
- [ ] A habitat and one coastal animal that forages, rests and shies from headlights; a lab objective to find it.
- [ ] The painted red gas giant: an atmosphere (pressure, wind, cloud layers) shared by the renderer and the
      flight, a guided entry, a climb-out corridor. Then the first atmospheric sampling contract. *(the sampling
      contract: down to a band (1, 3 or 6-ish bar), the scoop out, held there; aerostat boards offer it most. Tested in
      play 2026-12-28, every band taken, flown, sealed and handed in: `docs/mavis/playtest.md`)*

- **The warm-up on Direct3D 11** (*Claude, 2026-12-30, `docs/engine/d3d-shaders.md`*): main took 241 s on the owner's card (6 s on OpenGL); the call-site work, the shade pass, the single-call cloud march and the early kick are in (done, see `DONE.md`). Open: the measured whole warm-up on D3D11 after them (`SW_ANGLE=d3d11 node tools/loading-shots.mjs --realgpu`), and whether Chrome builds the early-kicked passes in parallel there. If it is still over about 15 s: the cloud density function itself (`wxDens`: about 40 noise call sites; a cheap noise cut its build by about 40% on the card) is the next lever, a frame-time trade the card must measure. The kept skip (`skips.js`) never retries a pass on the next start, though Chrome's disk cache would then build it in a moment: worth a second look.
  Round 3 (2026-12-31, `docs/engine/d3d-shaders.md` "Round 3"): the double builds, the deletion that froze the GPU thread and the late kicks fixed; open: (1) the owner's loading screen, build times and sea frame times after it (the commands are in the note); (2) **Direct3D 11 builds a second pixel shader in the first draw of every pass with two enabled outputs** (20 programs during the loading screen, the sea's about 11 s each on the card, one after another): only a change of the frame removes it (one output a pass: the depth as `gl_FragDepth` into a depth texture or a pass of its own; or color and depth packed in one target), the owner's call; the sea clouds' march is first drawn in play, so it hitches there once; (3) the old billows (`?wxhash=2`) at round 2's build cost, or the table's, the owner's call; (4) the staging copy (`frame-hdr.js`, 197 characters) is still built and asked at once when the context is made.
  One output a program (2027-01-02, `docs/engine/d3d-outputs.md`): (2) of round 3 done on Direct3D (packed frame passes, one-output halves); open: the owner's numbers (`SW_ANGLE=d3d11 node tools/d3d-pack-exact.mjs --realgpu`, the loading screen, the sea's and the air's frame times with `--q "&outpack=0"` against without); the air's march keeps six outputs (its second build in the loading screen, about 2.6 s on the card); version 3's height pass is built cold at the first version 3 world; the temporal AA (merged after this work) keeps its resolve's three outputs and is not drawn in the loading screen: draw it once in its warm-up.
  Round 2 (2026-12-31, `docs/engine/d3d-shaders.md` "Round 2"): the noise from a lattice texture, flat loops, the fogs' pass, the nodes without the cloud stack, the near sea kicked first, `noUnroll` by the backend; a local FXC under Wine (`tools/fxc-wine.mjs`). Open: the owner's measured warm-up and frame times after it (the commands are in the note); `wxBroad` as a texture and `cloudAt` folded in the sea pixel if the warm-up is still over about 15 s; the mesh's vertex shader (about 7 s of FXC here).

## Decided 2026-12-05 (the galaxy, terrain, HUD)

### The new galaxy (replaces the galaxy-map items you listed; following the galaxy map spec and the density file)

- [ ] Real star systems, added in passes (nearest and best known first): ~~Alpha Centauri, Sirius, Barnard's Star,
      Wolf 359~~ ~~Lalande 21185, Luyten 726-8, Ross 154, Epsilon Eridani, Lacaille 9352, Ross 128, Epsilon Indi, 61 Cygni,
      Procyon, Tau Ceti, Luyten's Star, Teegarden's Star~~ *(second pass done: values from the papers' published numbers, uncertain ones
      named in the data; none settled; screenshots in docs/real-systems/)* Still to come: Ross 248, EZ Aquarii, Struve 2398,
      Groombridge 34, DX Cancri, GJ 1061, YZ Ceti, Kapteyn's Star, Lacaille 8760, Kruger 60, Wolf 1061, Van Maanen's Star, Altair, Vega,
      Fomalhaut ... *(first pass done: Alpha Centauri A and B, Proxima Centauri with b, c and d, Sirius A and the white
      dwarf B, Barnard's four worlds, Wolf 359: data/realsystems.json, src/space/realsys.js, the binaries on their
      published orbits; stations at Alpha Centauri and Proxima only; screenshots in docs/real-systems/)* ... then
      Betelgeuse, Polaris, Sagittarius A*. Zeta² Reticuli with LV-426 in it, where it really is.
- [ ] The Milky Way's sky, what's left from review: along the plane the band is flat away from the core, the
      anticenter brighter than Aquila or Centaurus (the dust's inward boost makes inner sight lines opaque early: tune
      it, and give the arms' tangents more young starlight); in surface scenes the band sits below the horizon from
      every world (give each world a sky orientation); the first sky in a crowded region takes up to about half a
      second on arrival (warm it while the jump charges); the catalog lacks Achernar, Hadar, Acrux, Mimosa and
      Orion's belt.
- [ ] Permits, as Elite has them: some systems need one to enter (Sol among them), earned or bought; the galaxy
      map shows which, and a jump without one is refused.
- [ ] Careers start in one of a few chosen systems (not Sol): real or generated, settled, with plenty to do (a
      station or two, settlements, worlds to land on, a belt or rings, work on the boards).

### Flora

- [x] **Modeled trees in the place of the cones and pyramids (owner, 2026-12-25: "trees, shrubs, other flora")** *(done on SwiftShader, untested by the owner and on a real card:
      `docs/flora/README.md`, `tests/flora.test.mjs`)*: 31 species from `tools/blender/flora/`, variants, three levels and impostors, by biome, far trees to 3.2 km, grass blades,
      wind. Left: frame times on the real card (`node tools/flora-shots.mjs --realgpu`), the owner's own plants through `export_owner.py`, collision for the big trunks (the Beetle drives
      through them, as through the old cones).
- [ ] Plants on worlds with life at a larger, livelier scale than Elite's, toward No Man's Sky's in time: whole
      biomes (forests, fields, reefs), plants of every size, made from rules per world.

### Mavis 1102's fauna (from your sheets, once the giant is in a good spot)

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
      layers drawn: tested in play); an aerostat, Sagan Spire (built, solid, its pads landable: tested in play; docking,
      its boarding tube and services: tested in play; its traffic and its ring promenade concourse: tested in play); a
      second aerostat, the Huygens Carrier (the twin-envelope carrier, with its traffic and the Keel Gallery concourse:
      tested in play); lightning and its thunder (tested in play); a great storm, polar auroras and gusts that move a drifting ship (done
      2026-12-28, untested: `docs/giant-polish/`). The aerostat station in its atmosphere "once the giant
      works properly" that this entry planned is Sagan Spire (with the Huygens Carrier a second): met, no third built.
      *(Play-tested end to end 2026-12-28 on SwiftShader, processor renderer: `tools/mavis-playtest.mjs`, checklist,
      bugs fixed and pictures in `docs/mavis/playtest.md`. On the owner's RTX 2026-12-28/29: lightning passes (51 bolts, thunder for each); the cloud dive passes
      (2.52 bar at -30 km, hull whole); the climb alone passes on OpenGL and Direct3D (`tools/climb-probe.mjs --realgpu`, -30 to 45 km at about 200 fps, no audio errors).
      The "page crash" partway up the climb was the coordinator's own 570 s time limit on PC commands: Playwright closes the browser when its process is told to stop,
      which logs two AudioContext errors and "Target crashed". The whole clouds step takes about 10 minutes on the card, so run it where it can take longer than that.
      Still open: the Sagan, Huygens, walks and sampling steps on the card.)*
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

## Requested (the latest list)

### 2026-12-06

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

### Galaxy map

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
      - Gas giant cloud racing is built (`docs/DONE.md`, `docs/cloud-racing/`). Its follow-ups: a Blender-made gate and drogue to replace the hand-coded ones once
        the user has drawn them; courses round other giants' aerostats when there are any (`cloudtrack.js` COURSES); the rivals' ships with the player's own
        flight model rather than flown along the line; a sound of their own for a strike cell charging.
        - **Racers in the cloud races (owner, 2026-12-28):** the cloud races are flown in racers or small ships like them, not your own ship; the rivals in racers too (the racer roster); a racer to take out from the aerostat; handling tuned for the giant's air. With the Crown Fall import (the Blender session's course and gate kit, `CLOUD_RACING_HANDOVER.md`): import the kit as props, Crown Fall as a second course at Sagan Spire (the start slots fly clear after the start; the Spire holds more than one course).
      - [ ] **Underwater racing (maybe):** sealed racers through reefs and trenches under the surface; buoyancy and drag rather than hover.
      - [ ] **Orbital / space racing from orbiting stations:** zero-g gate runs round a station and its ring, entered from the station's menu (the RACING row is
        built to appear there: stations are "later" in `racingOffered`), thrusters not hover.
      - [ ] **Tube racing** is the item below; its hub card is TUBE.
      - Hub follow-ups: owned speeders in the garage (with "Speeders carried and launched from the ship" above: the YOUR OWN SPEEDER row is held for it), hire costs for
        better crafts, wagers, a ghost of your best lap on the track map, a second license ladder for the coming disciplines; the faction leagues (built:
        `src/flight/racestandings.js`, on the cloud race's finish card) shown on the hub's CAREER page too.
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
      - *Done parts of this item: `docs/DONE.md`, "Systems and exploration".*
- [ ] **Tube racing** (a new race type and its tracks, in the spirit of the anti-gravity tube racers the user
      remembers, our own design): tracks that close into tubes and half-pipes, the craft riding the walls and the
      ceiling as the floor wherever its hover finds a surface (gravity toward the tube's wall, not the world's),
      corkscrews and loops, tubes that open into banked troughs and back, transparent tube sections over the
      world's view. The camera stays locked to the racer, not the world: it rolls and turns with the craft's own
      up (the surface it rides), so the wall or ceiling under the craft always reads as the floor and the world
      spins around it. Not a copy of any game's tracks or look.
      - [ ] **Stage 3, polish:** the **glass that shows the planet** below, the **tube sounds**, the **ring gates and ramps from the kit**, **tube-trough transitions** (a tube that opens into a banked trough and
        back, drawn and driven as one), **chunk mesh drawing for the Blender-made tracks** (below), and a field's play-testing on a controller (the tiers' pace is set by the numbers in `tools/tube-gap.mjs`).
      - [ ] **Glass that shows the planet in detail** (the clear sections show what the renderer draws behind them; a lit, refracting look, reflections).
      - [ ] **The Blender-made track in the game** (`assets/racing/tube/track.json` and its meshes: the loader takes the line, markers and sections; its own seg_NNN meshes are not read yet), skids and lift-off on the grid, collisions with ring frames (optional), a tube venue that is not a settlement's ground (a station, an arcade).
      - *Done parts of this item: `docs/DONE.md`, "Systems and exploration".*
- [ ] **Race circuits with more variety:** today's seeded circuits are loose loops; give them real shapes: hairpins,
      chicanes, sweepers and S-bends, long straights into braking zones, elevation (crests, dips, jumps where the
      ground allows), banked turns (graded or built-up berms the hover rides up), crossovers or figure-eights, and
      sections between a settlement's domes or through canyons; a track's character from a few seeded templates
      (technical, fast, mixed) so circuits feel different from each other, the racing line and rivals' AI following.
      - Still to do (the built track's part is in DONE.md): the same for the ground circuits and runs: the same shapes on the natural ground (graded berms, jumps where the terrain gives a crest), crossovers or figure-eights (the 3D map is ready for them), a track between a settlement's domes and through canyons, a built run between two settlements, and tube tracks that loop and corkscrew (the 3D map's camera and ribbon already handle a track that overlaps itself).
      - *Done parts of this item: `docs/DONE.md`, "Systems and exploration".*
- [ ] **Ground and low-air vehicles and their missions** (the user's concepts, `assets/concepts/vehicles/hover/`):
      hover craft that skim the ground on worlds (and ride the winds in gas giants), launched from a ship's bay or
      hired at a settlement. Our own designs from the pictures, the film-like ones (twin-engine racer, speeder
      bike) reshaped to be their own; the pods' faceted canopies are the user's design and stay.
      - **Races, next:** wagers; a speeder carried in the ship (like the rover) instead of hired; the track's
        terrain walls and canyons with real collision against the ground's own boulders (`boulderTop`); a ghost of
        your best lap; two settlements' real pairs on a world (the generated systems rarely have two near);
        (race standings per faction and the gas giant's cloud racing are built: `docs/DONE.md`).
      - **Deliveries (next):** cargo from a settlement to an outpost or a landed ship in a time window; fragile or
        hot goods, rough ground, weather. The speeder and its track finder (`racetrack.js` p2pTrack) are the base.
      - **Interception (next):** another faction's ground convoy to stop (disable it, take its cargo), or an escort job
        to keep one safe; piracy and bounty sides, standing with the factions moving with it.
      - **Traffic (next):** convoys on the roads between a settlement's domes and outposts, air traffic in lanes over
        ports and between the Spire's platforms, so the ground feels lived in and convoys have somewhere to be.
      - Builds on landing that follows the ground and the rover's handling (above); start with one craft, one
        race and one delivery on one moon before more.
      - *Done parts of this item: `docs/DONE.md`, "Systems and exploration".*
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

### Graphics

- **The rings' rocks, next steps** (`docs/ring-rocks/README.md`): the radar on ring version 2 (about four times as many solid rocks; show the big ones, or fade by size); the solid rocks' columns made ahead of a drop into a ring (10 to 15 ms once on arrival now); propeller-like wakes round the biggest moonlets and the ring's spokes; frost and the sparkle on the field's rocks tuned on the RTX; the Blender preview run once to judge the kinds (`tools/blender/ring_rocks/ring_rocks_preview.py`).

- [ ] **Diffraction of sunlight in the atmosphere** (owner note, 2026-12-27, for later): the optics light makes passing
      small drops and ice in the air: coronas (colored rings close round the sun or a moon through thin cloud), glories
      (rings round the craft's shadow on a cloud below), cloud iridescence at thin edges near the sun; with the ice
      crystal halos and sun dogs (refraction) as their neighbors. Driven by the weather's cloud kinds and drop sizes.
- [ ] Nebulae in flight, built from the menu's nebula scene (scene 20, menurender.js nebulaHaze): a system inside a
      nebula gets layered haze round the ship (lit by its star and its neighbors, glowing near them and dark away
      from them, sliding with parallax as you fly, veiling ships and stations at range), where today the flight sky
      leaves an enclosing nebula out entirely; and nebulae seen from outside get a cloudier, layered look in place
      of the one soft glow on the sky. On the card's frame first, with the processor's version kept.
      Start with the Pleiades (the user's pick): the young blue cluster about 440 ly out, not in the game's data
      yet, placed by hand with its bright stars and the faint blue reflection dust round them (the glow by Merope).

## Long-term goals

- [ ] **The saucer's cockpit, canopy, jets and pilots** *(done 2026-12-16, text in `docs/DONE.md`, "Long-term goals")*: Still to do: the card shows glass opaque (the canopy glass is left out wherever the cockpit is drawn, so a closed canopy has only its frame in the cockpit view); the hand blend is a straight line between rest and full lock (up to 12 mm off the rim, the handover's known miss) and the female pilot's hand ends 2.4 cm short of the eject handle (nothing ejects yet: `eject` is posable only); the ring, the dice and the screens stand as modeled seen from outside.
- [ ] **Opponents' cockpits only for the nearest two** *(done 2026-12-16, text in `docs/DONE.md`, "Long-term goals")*: Still to do: the same timing on a real card.
- [ ] **A gloss on opaque canopy glass** *(done 2026-12-16, text in `docs/DONE.md`, "Long-term goals")*: Still to do, if wanted: the same on the survey ship's and the stations' glass (they have their own light), and per-vertex normals so a curved canopy glints smoothly rather than a facet at a time.

## Characters: 3D models and sprites together

- [ ] **The character approach:** 3D models for what is seen close, from every angle, or animated by your inputs (racers,
      ships, rovers, the cockpit and the seated pilots, anyone you stand beside for long); 2D sprites for what is many, far
      or in the background (concourse crowds, track spectators, pit crews, walking NPCs and the standing pilots on foot,
      distant fauna, plants); and both for one thing at different distances (a 3D model near that turns into a sprite of
      itself farther off, faded over a short distance so it doesn't pop). Rules: sprites are rendered from the same Blender
      model as the 3D version (same light angle, same colors: `tools/blender/render_sprites.py`), both go through the game's
      palette and dither, and sprites have 8 directions and the height bands `spritechar.js` picks from.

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

## Ships and peoples

- [ ] The Linnet rebuilt at the Latchwing's level of detail (textured hull, gear, lights, cockpit, interior).
- [ ] (On hold, left out for now.) The N'elys, Zythari, Voraxis and Xyren Accord peoples (models in eight views,
      factions, speech), after the Kra'thul.
- [ ] (On hold, left out for now.) Homeworlds for the five new peoples.

## From the Elite binds, not in the game yet

Their buttons are on the Controls screen already where noted; pressing them says they're not in yet.
- [ ] **Ship:** wings (wingmen 1 to 3, the target's target, wing nav lock);
      HUD combat and analysis modes; the codex; a fighter bay and its eight orders; multicrew (its mode and fire).
- [ ] **Cameras:** the camera suite (vanity cameras on the numpad, scrolling between them) and photo mode; and the
      game running while the free camera roams, which is what would show its fixed to the ship or the world (both
      are built and bound, with the zoom and the rotation lock: D-pad left and right, RS, Back; Z X, K, G; but with
      the game held they look alike); the HUD does not follow a zoom.
- [ ] **The rover:** the turret (its mode and aim) and a weapon for it, fire groups, the cargo scoop (and things on
      the ground to scoop), dismissing the ship to orbit, the codex, HUD modes, the camera suite, jettisoning
      and cargo. (Pitch and roll in the air on the left stick are done, 2026-12-26.)
- [ ] **On foot:** melee, aiming down the sights, the item, emote and utility wheels, picking a weapon by slot and
      holstering, the previous grenade type, the flashlight, the suit's shield on and off, energy cells, the tools
      (energy link, profile analyser, genetic sampler) and their modes, the mission help panel, the access panel,
      comms and the galaxy map on foot, emotes.

## Flight and HUD

- [ ] **Authority stations and prisons**: where you're taken when you're arrested or your ship is destroyed with a
      bounty on you (your respawn point then): a holding facility, fines and sentences to work off or pay, your ship
      impounded until they're settled. Station security that acts on an uncleared ship that won't lift off (now:
      warned, fined, then a bounty and the police called).
- [ ] The orb's clear panes (`hideWhenSeated`: garden bowl, water, ball glass, gyro glass) stay hidden until glass blends; then take them out of the list.
- [ ] The orb has no eject action: `eject` and `eject_pull` poses (and the handle) are posable only; wire them when the game has one.
- [ ] A menu row for the level option (`occ.level = 'ship'`), and for the player's craft color (the cockpit takes any tint the hull is given).
- [ ] **The world's grid under the clouds** (`docs/planet-grid/README.md`): the ground's lines are one pass over the finished frame, so they lie over the clouds the ball and the near sea draw. Put the pass between the near sea's water and its cloud passes (`gpu-sea-draw.js draw`, after the far sea, before `drawCloud3d`/`drawTop`) and give the ocean ball's cloud sheet (`gpu-ocean-glsl.js cloudSheet`) the lines under it, if the owner wants them hidden by cloud.
- [ ] **The world's grid on the real card** *(built 2026-12-28 on SwiftShader, untested by the owner)*: `node tools/planet-grid-shots.mjs --realgpu` for the views, and `node tools/scene-perf.mjs --scene handoff-300km --renderer gpu --preset HIGH --scale 1 --realgpu` against `--query navgrid=0` for the pass's cost at 1X HIGH.
- [ ] **The drives' trails on the real card** *(built 2026-12-31 on SwiftShader, untested by the owner)*: `node tools/trail-shots.mjs --realgpu` for the before and after pictures and the frame times (`docs/trails/README.md`); the owner's look at the boost glow's brightness and the contrail's thickness by the ice giant.
- [ ] **The plumes vanish in a giant's air on the card** (found 2026-12-31 with the trails, `docs/trails/README.md`): the burns' discs (and the old trail's puffs) are laid into the frame before the giant's air pass, which fogs each pixel by the frame's depth (the sky's, behind them) and so paints over them. The trails are laid after the air now (`render.js trailsLate`); the plume discs should be too, fogged by their own distance. Left for the thrusters' glow work (claude/wip-lamp-occlusion) so the two don't collide.
- [ ] **The gravity drive's engage and drop on the real card** *(built 2027-01-02 on SwiftShader, untested by the owner: `docs/gc-fx/README.md`)*: `node tools/gc-shots.mjs --realgpu` for the strips and the frame times; the owner's look at the flash's size, the field shell's strength (steady 0.14, flare 1.0) and the cooling time (dark by about 7 s). Seen from the seat it is the sound, the shake and the charge glow only: a faint field shimmer on the canopy's frame, or the nose seen through the glass, would carry it into the cockpit.
- [ ] **The ships crossing a system in GC** (`gravityCruiseAt`, shooting stars) and the fighters jumping have no engage or drop look; a fleet dropping in near you (interdiction, missions) would want the ripple and relight.
- [ ] **The contrail in the wind** (the trails, 2026-12-31): a contrail drifts at a slow made-up 0.6 m/s; the giant's own wind (`atmosphere.js airAt`) relative to the craft's frame would carry and shear it. The trails' fog in a giant's air is one reach and color for the frame (from the air's fog 300 m down the middle of the picture); the air pass's own per-ray fog would be truer looking up or down.

## Beetle glass HUD

- [ ] The markers' sheet is not shown for a second observer (`mate_eye`); the passenger's side readouts are not built.

## Beetle holo HUD

- [ ] `CAB HUD` GLASS / HOLOGRAM has no row on the GRAPHICS screen yet (`src/render/graphics.js` `cabHud`, `?cabhud=`): the screen's layout tests pin its rows; add the row with a scroll or a second page.
- [ ] The hologram's transparency is a scanline backing (the card drops texels under half alpha and the models pass does not blend): a real blended, glowing panel needs a blended pass for these quads.
- [ ] The optional projector line from a dash emitter is not built.
- [ ] The owner's six tiles keep their cyan palette in the hologram (not the HUD color).

## Field of view (docs/settings/fov/)

- [ ] The flat cab art on the processor (the suit's visor, the old rover cab) is drawn in view angles, so a wider lens makes it smaller on screen; `CABOPT.cabPinned` pins it. Decide per ship once the HUD hologram panels replace it.
- [ ] A separate value for cockpit and chase views, and a per-ship default, are not built (one value for all views).
- [ ] The menus' backdrops and the hull cameras stay on the reference lens on purpose; a wide setting does not widen them.
- [ ] The hologram's panels (`aft_camera`, `ship`: 0.55 m out) have corners beyond the whole cab glass (0.48 to 0.50 m from the eye at the sides): move them in or onto the dash; `tests/holo-hud.test.mjs` has the glass check off meanwhile (commented).

## On hold

The owner parked these (VR on 2026-12-21: it may be dropped altogether, so no design work for stereo or a headset's frame budget). The oceans rework is no longer on hold: Grok Bot is writing an ocean, storm and underwater spec (2026-12-22), and Claude implements from it. Kept as written.

- **VR later.** Stock Electron has **no working WebXR sessions** (Chromium's XR runtime isn't built into it). Options and costs:
  1. **WebXR in the Quest's own browser** (the cheap first test): the game served over HTTPS (GitHub Pages already is), `immersive-vr`, two views from the GPU renderer. No Steam, no
     build work beyond the stereo path. Cost: the stereo layer in the GPU frame (two views, no fixed 320x180), plus VR input. This tells us if a Quest 2 can hold the frame rate at all.
  2. **A custom Electron (Chromium) build linked to OpenXR**: Chromium has an OpenXR backend on Windows; stock Electron's build leaves it out. Cost: maintaining a Chromium/Electron
     build (hours of compiling, a CI machine, every security update re-done). Highest effort, the web code stays as it is.
  3. **A native host**: a small C++ or Rust program (or Unity/Godot shell) that owns the OpenXR session and runs the renderer itself; the game's GPU path would have to be ported off
     WebGL2 (wgpu or Vulkan). Largest rewrite, best control and performance; the sensible end state if the Quest 2 standalone build is wanted too.
  4. **Quest standalone via the browser or a Wolvic/PWA wrapper**: cheapest way to be "on the Quest", not on Steam VR.
  Recommendation: do (1) when the stereo layer exists, ship the flat Steam game first, and decide between (2) and (3) from what (1) measures.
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
