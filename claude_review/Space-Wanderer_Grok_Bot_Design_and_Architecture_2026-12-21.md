# Design and Architecture: Grok Bot review, 2026-12-21

- **Reviewer:** Grok Bot
- **Date:** 2026-12-21
- **Timestamp:** 2026-12-21 1:45 PM CST (Central Time, America/Chicago)
- **Commit inspected:** fba0c0b7942536570495e973af1be7eb06820339 (the head of main when this review was written, from `git rev-parse HEAD`; it is newer than 3c3c5b7a5b990038abd394ebb8a345f6e8b57942, and the only commits after that one add an earlier Grok review file, so the code is the same as at 3c3c5b7)
- **Scope:** design and architecture only, in this order: (1) the play loop from the station to the Beetle and back, plus controls and controller support; (2) HUD and UI readability at 320 x 180 and at 1.5x and 2x render scale; (3) visual direction against the "Alien Isolation fidelity, kept pixelated" target; (4) architecture for the roadmap in `docs/TODO.md` (unified terrain stages 3 and 4, Continuum travel, cockpit HUD styles per ship, the Blender pipelines). Left out: correctness bugs and frame time, which Codex is reviewing. This review does not replace `Space-Wanderer_Grok_Design_and_Architecture_2026-12-21.md` (an earlier, reading-only pass by a separate chat session). It complements that file with line-level evidence, and some findings here go further.
- **How it was checked:** reading only, at the commit above. Every `file:line` was read from that commit's raw file contents. The source files read include `src/ui/pilot.js`, `src/ui/controls.js`, `src/ui/gamepad.js`, `src/flight/hud.js`, `src/flight/hudfont.js`, `src/flight/hudstate.js`, `src/flight/glasshud.js`, `src/flight/craft.js`, `src/flight/wppanel.js`, `src/flight/render-post.js`, `src/flight/lighting.js`, `src/flight/rocks.js`, `src/flight/world-prep.js`, `src/flight/shiptypes.js`, `src/render/ui.js`, `src/render/graphics.js`, `src/render/gpu/compose-gl.js` and `src/flight/world3d.js`. The docs read include `docs/golden/README.md`, `docs/lighting/README.md`, `docs/vehicles/beetle/holo-hud/README.md`, `docs/terrain/unified/README.md`, `docs/TODO.md` and `docs/DECISIONS.md`. No tests, tools or measurements were run.

## Summary

There are no P0 findings in this scope. Nothing here is a crash, a lost save or a frame-time problem; those belong to the Codex review.

**Play loop.** The biggest player-facing gap is that the landing half of the loop gives no guidance toward its goal. During the whole approach, the only prompt tells the player to climb back above 11 km for the gravity drive. Slope and rock problems are reported only after contact. Once landed, nothing on screen says the Trailglass Beetle can be deployed.

**Controller.** Controller-first input has some rough edges: a square deadzone, the first pad found is always the one read, there is no check for the standard mapping, controls that do not exist yet hold real buttons, and one action needs a three-button chord.

**HUD.** Readability is held back by a structural split. The flight HUD's pixel grid follows the player's UI SIZE and the screen, the cab HUD's follows the RENDER SCALE, and the world has its own. That can put three different pixel sizes on screen at once, which works against the retro look and leaves render scale doing nothing for flight text.

**Visuals.** The best return on the next unit of work is the RGBA16F frame (the color target is RGBA8 today), which lighting step 3 is blocked on. A close second is putting the existing haze and light-shaft passes to work on local lights indoors.

**Architecture.** Three things block the roadmap and should be restructured first:
- `src/ui/pilot.js` is one 6,966-line closure.
- A jump rebuilds the whole session in one synchronous step.
- Stage 3's planned shader-displaced rocks would break the rule that the rocks you see are the rocks you collide with (`rocks.js`).

## Findings

Rank: **P0**: a crash, a wrong result, lost saves, or a serious frame-time problem. **P1**: a real bug or a clear improvement worth doing soon. **P2**: nice to have.

### P1-1. The landing half of the loop has no guidance toward its goal (wrong prompt, no ground check before touchdown, no help with the last km)

- **Where:** `src/ui/pilot.js:4511`, `src/ui/pilot.js:4513`, `src/flight/craft.js:1058-1066`, `src/flight/hud.js:681-686`, `src/flight/hud.js:1090-1095`, and `docs/golden/README.md` ("the glide ends 5 to 7 km short of the mark").
- **What:**
  - In normal flight away from a station, `pilot.js:4511` always adds the prompt `CLIMB ABOVE <ceiling> FOR GRAVITY DRIVE` whenever the ship is below the gravity drive ceiling (11 km over Earth). So for the whole descent and approach, the one instruction on screen points away from what the player is doing. Nothing says "gear down", gives a touchdown limit, or says how far the mark is.
  - The glide's own prompt (`pilot.js:4513`, `GLIDE: PITCH AND YAW STEER`) says nothing about where the glide will end compared with the mark.
  - Whether the ground below can be landed on is only reported after contact. `craft.js:1058-1065` says `Too steep to set down: N°` or `Rock under the hull` once the ship is already sliding.
  - Holding up thrust at contact quietly stops a landing (`craft.js:1066`, `!(input.up > 0)`), with no message.
  - Station pads already have a good "what's left to do" readout (`hud.js:685`: GEAR DOWN, LEVEL, TURN, OFF PAD, ALIGNED). Landing on open ground has only the ALT, V/S and G box (`hud.js:1090-1095`). Its V/S turns red only below 1 km.
- **Why it matters:** this is the middle of the golden slice and the moment a new player is most likely to be lost: they have just left gravitational cruise, the world fills the screen, and the HUD tells them to climb. A failed touchdown on a slope reads as the game being arbitrary, because the reason arrives only after the attempt.
- **Proposed fix:** give the same "what's left to do" line that pads have to any landing over open ground. Pick the prompt by intent, not only by mode:
  ```js
  // pilot.js, near 4511: an approach is "below the ceiling, descending, with a ground target or the gear down"
  const approaching = c.mode === 'normal' && ceil.below && (al.vs < -0.002 || c.gear || targetOnThisWorld);
  if (approaching) o.prompts.push(groundLandLine(c, al, siteCheck)); // GEAR DOWN / SLOW TO 7 M/S / TOO STEEP 12° (GEAR 9°) / ROCK / CLEAR TO LAND
  else o.prompts.push(ceil.below ? 'CLIMB ABOVE ... FOR GRAVITY DRIVE' : ...);
  ```
  `siteCheck` would be `settleOn(body, c, hAt)` (craft.js already has it) sampled under the gear about 100 m ahead along the velocity, a few times a second. Also:
  - add a small slope tick to the ALT box: green when the gear can take it, amber at its limit, red past it;
  - show a "glide ends here" mark on the target's bearing during the glide, and the remaining km to the mark after it;
  - say `RELEASE UP THRUST TO SET DOWN` when `input.up > 0` is all that stops a landing.
- **Trade-offs:** one more line on a crowded 320 x 180 HUD, so it should replace the climb prompt, not join it. `settleOn` sampled a few times a second costs little on the processor.
- **Risk check:** retro look: text only, uses the existing font and colors. Card-first: processor-side HUD data, no readback. Determinism: none (read-only). Controller-first: the prompts name pad buttons through `K()`. Processor fallback: the same on both renderers.
- **How to verify:** add an assertion to the golden run's `descend` step that no `CLIMB ABOVE` prompt shows while descending with a ground target, plus a `tests/` case for the prompt chooser (approach versus climb-out).
- **Confidence:** high (the prompt logic and the after-contact messages were read directly).

### P1-2. Nothing tells the player they can deploy the Beetle after landing

- **Where:** `src/ui/pilot.js:4516` (the only prompt once landed is `LIFT OFF`), `src/ui/pilot.js:5287` (the "Deploy the Trailglass Beetle" row lives only in the role panel), `src/ui/pilot.js:5650`, `src/ui/controls.js:66` (role panel on the pad: X + D-DOWN), and `docs/golden/README.md` (the run reaches it with `SHIFT+C`, `E` for the tabs, the arrows, then `Enter`).
- **What:** landing is the payoff of the descent, and the next step of the loop (deploy the rover) cannot be found from the HUD. The player has to know there is a role panel, open it, find the vehicles tab, and pick the row. The return trip is well signposted: `STOW THE ROVER` (`pilot.js:4525`) and the far-away "recall the ship (twice)" (`controls.js:98`). The way out has no sign at all.
- **Why it matters:** it is the hinge of the golden slice, and a new player can miss it entirely. Without it, the rover, the map marks and the survey work never start.
- **Proposed fix:**
  ```js
  // pilot.js, next to 4516
  if (c.mode === 'landed' && (survey() || shipType().roverAt) && !session.rover && !roverBlocked())
    o.prompts.push(`${K('SHIFT+C', 'ship.role')} DEPLOY THE ${BEETLE_NAME.toUpperCase()}`);
  ```
  Also open the role panel straight on its vehicles tab with that row selected when this prompt is what brought the player there. Optionally add a direct action (for example, a long press of the role-panel combination) to deploy without the panel. Keep it the game's own design.
- **Trade-offs:** none of note: one prompt line, while landed only.
- **Risk check:** none of the five are affected (UI only; the pad glyph comes from `K()`).
- **How to verify:** a golden-run check after `land` that the prompt is present, and that the `deploy` step works with a single confirm once it is.
- **Confidence:** high.

### P1-3. Controller input rough edges: square deadzone, first pad only, no mapping check, dead buttons, a three-button chord

- **Where:** `src/ui/gamepad.js:10`, `src/ui/gamepad.js:13`, `src/ui/gamepad.js:30`, `src/ui/controls.js:101`, `src/ui/controls.js:109-113`.
- **What:**
  - **Square deadzone.** `dz()` is applied to each axis on its own (`gamepad.js:13`, with `DEAD = 0.16` at `:10`). The deadzone is a square, not a circle, so a stick pushed slightly off an axis snaps to it. That shows in fine pitch and yaw near the ground and in the Beetle's steering (`rover.steer` is `LX`).
  - **First pad only.** `gamepad.js:30` takes the first connected pad. With two pads (a Steam Deck plus an external pad, or a racing wheel plus a pad), the one read can be the wrong one.
  - **No mapping check.** `gp.mapping` is never checked. A pad that does not report `'standard'` gets its buttons silently mislabeled.
  - **Dead buttons.** Rover actions marked "not in the game yet" hold real buttons: RB and LB fire, X for the turret, X + RB and X + LB for fire groups, Y + UP for the HUD mode (`controls.js:109-113`). On the Beetle those presses do nothing, with no word why.
  - **Three-button chord.** Night vision in the Beetle is B + RS + D-LEFT (`controls.js:101`).
- **Why it matters:** the project is controller-first (`docs/TODO.md`, Steam section). These are the details a pad player feels in the first minutes of the slice. The Elite-style layout itself is fine, and the bindings stay the game's own.
- **Proposed fix:**
  ```js
  // gamepad.js: a radial deadzone per stick, with a small outer one
  const stick = (x, y) => { const m = Math.hypot(x, y); if (m < DEAD) return [0, 0]; const k = Math.min(1, (m - DEAD) / (1 - DEAD - 0.04)) / m; return [x * k, y * k]; };
  // pick the pad that was pressed last (or a chosen one), and prefer gp.mapping === 'standard'
  ```
  - Leave placeholder actions unbound by default (keep them listed, with no button, on the Controls screen) until they exist. Or show "NOT ON THE BEETLE YET" for a moment when one is pressed.
  - Move night vision to a two-button combination (for example, a long press of the headlights combination).
  - If no pad reports `'standard'`, show a one-line notice ("CONTROLLER NOT RECOGNIZED: CHECK THE CONTROLS SCREEN").
- **Trade-offs:** a change of feel for anyone used to the axial deadzone, so make it a choice on the Controls screen (RADIAL or AXIAL, RADIAL by default). Changing the default bindings needs the `VERSION` and `MOVED` migration that `controls.js` already has.
- **Risk check:** controller-first: improved. Determinism, saves: none (bindings are stored apart from saves). The other three: none.
- **How to verify:** a unit test for the radial deadzone (a 45-degree push at 0.3 stays at 45 degrees). Then a pass with two pads connected, and a check that the Controls screen shows no button on the placeholder actions.
- **Confidence:** high for the deadzone, single pad and placeholders; medium for how much the deadzone is felt.

### P1-4. The HUD has three pixel grids: the flight HUD follows UI SIZE, the cab HUD follows RENDER SCALE, and the world has its own

- **Where:** `src/render/ui.js:1-12` (the UI layer, `UI_DEFAULT = 0.7`), `src/render/ui.js:109-114` (`U = round(s * size)`), `src/flight/hud.js:5`, `src/flight/hud.js:14` (the flight HUD draws the gfx.js 3 x 5 font in UI units), `src/flight/hudfont.js:1-6`, `src/flight/hudfont.js:29-31` (the cab HUD's `HiCtx` stroke font follows the render scale), `src/render/graphics.js:53-56` (presets set render scale 1, 1.5 or 2).
- **What:** three rules decide how big a "pixel" is on screen:
  - the world's pixel is the screen scale divided by the render scale;
  - the flight HUD's pixel is one UI unit, `round(screen scale x UI size)` screen pixels (0.7 of the picture's pixel by default), whatever the render scale;
  - the cab HUD's texel is the picture pixel divided by the render scale (`fontAt(k)`: 3 x 5, then 5 x 7, then 7 x 10).
  On a 1920 x 1080 window (screen scale 6) at render scale 1.5, the world's pixels are 4 screen pixels, the flight HUD's are round(6 x 0.7) = 4, and the cab HUD's are 4. At render scale 2, they are 3, 4 and 3. At 1x, they are 6, 4 and 6. In the Beetle, the flight HUD's comms, prompts and combination wheel sit next to the cab HUD, so two grids are side by side. Render scale also does nothing for flight HUD text, so the step the cab HUD's README calls the biggest one (1x to 1.5x) never reaches the main HUD.
- **Why it matters:** a mixed pixel size is the clearest way to make a pixel-art game look like a mock-up. The owner also judges HUD readability per render scale, and the flight HUD does not answer that setting.
- **Proposed fix:** make one rule. The HUD's grain is either the picture's grain at the render scale, or a whole-number multiple of it.
  - Express the UI layer's unit in picture pixels at the render scale: `U = screenScale / renderScale * m` with whole-number `m`. The UI SIZE slider then picks among whole multiples instead of free 5% steps.
  - Move the flight HUD's text onto the same `HiCtx` stroke font, so 1.5x and 2x give it the 5 x 7 and 7 x 10 glyphs.
  - Keep `fineAt(k)` and the "same physical size at every scale" metrics (`hudfont.js:29`), so layouts made for 320 x 180 do not move.
- **Trade-offs:** fewer UI SIZE steps. Some panels laid out on a 320 x 180 grid will need a check at 1.5x (5 x 7 glyphs in a 4-pixel advance).
- **Risk check:** retro look: improved (one grain). Card-first: the cab HUD's textures already work this way, and the flight HUD stays a 2D layer. Determinism, controller: none. Processor fallback: `HiCtx` is a canvas path already.
- **How to verify:** take `tools/beetle-shots.mjs --render 1|1.5|2` plus a flight-HUD shot at the same scales, and check that glyph stems and gauge ticks have one width per scale across both HUDs.
- **Confidence:** high on the mechanism (read in code); medium on how strongly it shows at the owner's window sizes.

### P1-5. Biggest visual gain per unit of work: the RGBA16F frame, then lighting step 3

- **Where:** `src/render/gpu/compose-gl.js:373-374` (the frame's color layer `lc` is `gl.RGBA8`), `src/flight/render-post.js:317-331` (bloom, FXAA, sharpening and motion blur, then tone, then palette and dither, in that order), `docs/lighting/README.md` (step 1's open item, "step 3's clustered lights want a float frame (RGBA16F)"), and `docs/TODO.md:31` (step 3 "needs the float frame").
- **What:** the filmic curve is in place (step 1), but the frame cannot hold light brighter than white, so the shoulder only ever sees clipped input. The README measures mean brightness as unchanged to a tenth. Every item of the Alien Isolation target that sells the look leans on overbright local light: lamps that bloom, emissive strips that light their surroundings, and light shafts in haze. Today they all clip at 255 before bloom sees them.
- **Why it matters:** it is the one foundation that steps 3 and 4, real bloom on lamps, CRT glow and volumetric light shafts all share. Without it each of those is tuned against a clipped picture and gets tuned again later.
- **Proposed fix:**
  1. Allocate `lc` (and the bloom chain's targets) as RGBA16F where `EXT_color_buffer_float` exists, and keep RGBA8 as the fallback.
  2. Let the passes write linear light above 1.
  3. Keep tone, then quant, as the last two passes, so the palette and dither still decide every final color.
  4. Then do step 3: a short list of the nearest lights (`layout.json` light slots plus emissive paints flagged `light`), lit per fragment from the nearest four to eight, with a smooth falloff from `src/flight/lighting.js` (already resolution-free and twinned in GLSL).
  ```glsl
  // after the lit color, before the frame write
  vec3 L = vec3(0); for (int i = 0; i < NEAR_LIGHTS; i++) L += lampLight(uLight[i], wpos, nrm); // lighting.js reach/cone twins
  frag = vec4(base * (sunAmb + L) + emissive * uEmis, 1.0); // may exceed 1.0 now; tone + palette resolve it
  ```
- **Trade-offs:** about twice the memory for the frame and bloom targets (small at 320 x 180 to 640 x 360). Some mobile and Quest-class cards lack float color buffers, hence the RGBA8 fallback.
- **Risk check:**
  - Retro look: kept. Palette and dither stay last, and tone maps HDR into the same palette.
  - Card-first: same single frame, no readback.
  - Determinism: none.
  - Controller: none.
  - Processor fallback: card-only, as steps 1 and 2 were. The processor path stays as it is, so the two paths will drift further apart visually. Name that as accepted in `docs/DECISIONS.md`.
- **How to verify:** `node tools/lighting-track-shots.mjs --step tone --measure` should show the 99.5th percentile rolling off from values above 255, rather than the identical means of today, in the hangar and city-night scenes. Run `tests/tone-mapping.test.mjs` on a float input.
- **Confidence:** high.

### P1-6. `src/ui/pilot.js` is one 6,966-line closure, and it blocks Continuum, ship-specific HUDs and testing

- **Where:** `src/ui/pilot.js:204` (`export function mountPilot(...)` is the file's only top-level export, and it runs to the end of the file at line 6966, with about 444 nested functions sharing its closure). Examples of what it holds: the HUD option builder and every prompt (`:4325-4527`), the role panel (`:5275-5310`), jump arrival (`:2609-2647`), and the map and waypoint handling (`:1239-1320`, `:2600-2606`).
- **What:** flight, docking, the rover, the maps, the panels, the HUD data, saving and the free camera all share one closure's variables (`session`, `panel`, `profile`). None of it can be imported or tested alone. Every roadmap item in scope has to edit this file: the per-ship HUD changes the option builder, Continuum changes `arrive()` and the `session` shape, and stage 4 weather adds HUD lines. The file is also past 512 KB, so some tools and viewers truncate it.
- **Why it matters:** this is the main structural risk to the roadmap. Each new system costs more and collides with every other change in flight.
- **Proposed fix:** pull out, without changing behavior and one module per commit, the parts with clear inputs:
  1. `hud-options.js` (build `o` from session state; `hudstate.js` already shows the pattern);
  2. `prompts.js` (the prompt chooser of P1-1 and P1-2, which can then be tested);
  3. `travel.js` (jump charge, tunnel, `arrive`, `placeArrival`);
  4. `panels/role.js`;
  5. `maps/waypoints.js`.
  Each takes a small `ctx` object (session, scene, profile, say, comm) instead of reaching into the closure.
- **Trade-offs:** churn in a file other branches touch. Land it as small mechanical commits, and run the golden run on both renderers after each one.
- **Risk check:** none of the five if each move is mechanical. Determinism is unchanged; saves go through the same `save()`.
- **How to verify:** the golden run passes unchanged on both renderers after each extraction, and new unit tests cover the extracted prompt chooser and HUD options.
- **Confidence:** high.

### P1-7. Continuum: a jump rebuilds the whole session in one synchronous step, and there is room for only one scene

- **Where:** `src/ui/pilot.js:2609-2618` (`arrive()` calls `systemScene(...)` at the tunnel's end and then `Object.assign(session, { scene, sky, systemId, traffic: [], phases: {}, fighters: [], ... })`), `src/ui/pilot.js:2640-2646` (`placeArrival`: the ship is placed at the new star in its frame, `sh.fr = { kind: 'star' }`), `src/flight/world-prep.js:1-10`, `:49` (`prepTick` budgets world work, but for the current scene only), and `docs/TODO.md:44-46`.
- **What:** the tunnel today is a timed cover for a cut. The next system is built at the end, and every per-system list is swapped in one assignment. Continuum asks for the opposite:
  - the next system builds behind a live trip;
  - the star field moves to the destination's view during the jump;
  - for the gravity drive between near systems, two systems are relevant at once.
  The engine has no idea of a scene being prepared beside the current one, and no coordinate frame above the system's own. Positions are per-system frames, and `sysDir` converts directions only at the boundary.
- **Why it matters:** it decides whether Continuum is a polish item or a rewrite. Adding it on top of `arrive()` as it stands gives a seamless-looking tunnel with a hitch at the end (the golden run already records a 309 ms first frame of gravitational cruise on the owner's RTX).
- **Proposed fix:**
  - Add a `SystemStreamer` that owns at most two scenes, `current` and `next`. It builds `next` in slices with the same budget idea as `prepTick`, starting when a jump is plotted or charging.
  - At arrival, swap only the pointer. The per-system session lists become fields of the scene (`scene.traffic`, `scene.fighters`), so nothing has to be cleared by hand.
  - For travel between near systems, add a galaxy frame (float64 light-seconds, the same as `sys.pos`) to `craft.fr`. The ship changes frame at a boundary sphere (`fr: { kind: 'galaxy' }`) and changes again inside the target's.
  - Sky interpolation: star positions for "seen from" a point between `sys.pos` values come from the same catalog the sky uses (`skyFor`).
  ```js
  streamer.plan(destId);               // start sliced build
  streamer.tick(budgetMs);             // each frame, during charge + tunnel
  if (streamer.ready && tunnelDone) session.scene = streamer.swap();   // no Object.assign reset
  ```
- **Trade-offs:** memory for two scenes during a jump; more save-state fields (the scene-owned lists, and the galaxy frame for a save made mid-crossing).
- **Risk check:**
  - Determinism: `systemScene(seed, id, ...)` is already a pure function of seed and id, so building it ahead gives the same scene.
  - Saves: they need the galaxy-frame case and a migration test, like the drive renaming had.
  - Card-first: the sky moves on the card, with no readback.
  - Processor fallback: the sky interpolation needs a processor version.
- **How to verify:** a golden-run step that jumps and records the worst frame from the jump's start to the first frame of the new system (target: no frame over 2x the median). A unit test checks that a streamed scene is equal to a directly built one.
- **Confidence:** medium-high (the arrival code was read; the cost of building the scene was not measured).

### P1-8. Unified terrain stage 3: decide the ground path first, and keep "what you see is what you collide with"

- **Where:** `docs/terrain/unified/README.md` (unified terrain is "behind a flag", and with it on, `ground()` "skips its rings, rocks and plants", while "collision, saves, landing and gameplay still use `relief()`"), `src/flight/rocks.js:1-5` ("one description serves both the picture ... and the touch (world3d.js boulderTop())"), `src/flight/world3d.js:323`, `src/flight/world3d.js:461`, and `docs/TODO.md:65-73` (stage 3: rocks "displaced in the vertex shader by noise and Voronoi cuts", trees from "space colonization or L-system", generated in Python and in JS and "checked against each other").
- **What:**
  - **Two ground paths.** Stage 3 is planned for the unified path, but the default path (rings, `rocks.js` facets, plants) is still the one the game and the golden run use. On the owner's RTX run, "The terrain is the default path, not `?terrain=unified`".
  - **Collision.** Rocks displaced only in the vertex shader break the current contract. Today the Beetle climbs exactly the facets it draws (`boulderTop` at `world3d.js:461`, the drive in `rockdrive.js`). TODO line 72 adds "boulders big enough to matter also go into JS collision", which needs the same shape in JS.
  - **Three copies.** Each generator would exist in three implementations: Blender Python, game JS and GLSL. The terrain already has two (`HEIGHT_LIB` and its JS twin `gpu-terrain-ref.js`).
- **Why it matters:** if stage 3 starts on a path that is not the default, it is either built twice or ships only behind a flag. If rock shapes live only in GLSL, the rover drives through rocks it can see, or bumps into rocks it cannot see.
- **Proposed fix:**
  1. Decide in `docs/DECISIONS.md` that unified terrain becomes the default after its real-card run, and that stage 3 targets only that path (the old rings path keeps its pyramids until it is retired).
  2. Define each scatter type as a **pure descriptor in JS**, `(worldSeed, cell, i) -> {pos, yaw, scale, lean, shapeSeed, params}`, with the shape as a small analytic function (base shape plus N seeded Voronoi cuts). JS evaluates it for collision near the rover, and GLSL evaluates the same function for the picture, with a parity test like `gpu-terrain-ref.js`.
  3. For trees, make the JS generator the reference and Blender a viewer that calls the same parameters (export JSON parameters, then Blender reads the JS output mesh, or the reverse with golden vectors in `tests/`). That leaves two implementations checked by test, not three.
- **Trade-offs:** fewer shader-only tricks for rock shape. Rock silhouettes stay simple enough to evaluate in JS for the few rocks near the rover.
- **Risk check:**
  - Determinism: improved; it is per-cell seeding.
  - Retro look: kept; the LOD by on-screen size follows the LOD rule.
  - Card-first: instanced, no readback.
  - Processor fallback: the processor path needs a cheap drawing of the same descriptors, or an accepted visual gap.
  - Controller: none.
- **How to verify:** a JS-versus-GLSL parity test of the rock height function (tolerance in cm). A golden-run `drive-out` on `?terrain=unified` with boulders present still reports its `detours`.
- **Confidence:** high on the conflict; medium on the exact split.

### P1-9. Cockpit HUD styles per ship: the style is a global player setting, and the cab HUD is wired to the Beetle

- **Where:** `src/render/ui.js:57-72` (the `HUD_STYLES` classic, console, visor, cluster and halo are one global choice, kept under `space-wanderer.hudStyle` and cycled by F8), `src/render/graphics.js:111-119` (the cab HUD placement, glass or hologram, is another global), `src/flight/glasshud.js:17` (imports `beetle-hud-layout.js` directly), `src/flight/shiptypes.js:27-63` (ship types declare `cockpit` but no HUD style or placement), `src/flight/hudstate.js:1-2` (a shared plain-data view for the styles), and `docs/TODO.md:9`.
- **What:** the TODO asks for "each ship type declares its style and its blocks' placement, from the same HUD data". Three things are missing. There is no per-ship declaration. The player's global style has no defined relation to a ship-specified style. The placement code (glass, hologram, flat overlay) is not behind one interface: `hud.js` reads `o` directly, `glasshud.js` reads `glassData(o)`, and the styles read `hudstate.js`.
- **Why it matters:** each new cockpit would otherwise add a special case in the renderer and in `pilot.js`. That is the cost the TODO's "content shared, presentation differs" is meant to avoid.
- **Proposed fix:**
  ```js
  // shiptypes.js
  courser: { ..., hud: { placement: 'panels', layout: 'courser-dash', styles: ['console','cluster'] } }
  beetle:  { ..., hud: { placement: 'holo', layout: 'trailglass', styles: ['classic'] } }
  // a HudSurface interface: overlay | glass | holo | panels; all take hudstate(o) + a layout of blocks (angles or rects)
  ```
  - Make `hudstate.js` the only data source for every presentation, `glassData` included.
  - Make the per-ship layout a data file like `beetle-hud-layout.js`.
  - Keep the player's global style as an override only where the ship allows it (`styles`).
  - Pair this with P1-4, so all surfaces share one font and grain rule.
- **Trade-offs:** a refactor of three HUD paths before any new cockpit is drawn.
- **Risk check:** retro look: improved by one grain rule. Card-first: the cab surfaces already render to textures. Saves: the player's style key stays as it is. Controller: none. Processor fallback: the overlay surface remains the fallback for every ship.
- **How to verify:** a test checks that every surface renders from the same `hudstate` snapshot (snapshot text per block). `cockpit-shots.mjs` covers two ships with different placements.
- **Confidence:** high.

### P2-1. Hologram cab HUD at 1x: the scanlines eat letters, and 12 frames crowd the view

- **Where:** `src/flight/glasshud.js:139-148` (one picture row in three dark, one in four on the tape), `src/flight/glasshud.js:152` (the solid text bars), and `docs/vehicles/beetle/holo-hud/README.md` ("Honest comparison": "its scanline rows eat into the letters' neighbors" and "the frames of twelve panels crowd the middle of the view").
- **What:** at 1x a scanline is a whole picture pixel, so it cuts a 5-pixel-tall glyph's neighborhood. The text bars help, but tile frames and corners add lines at the center of a 320 x 180 view.
- **Proposed fix:** at `k < 1.5`, skip the scanlines inside a tile and keep them only on the frame margin, or use period 4. Merge adjacent tiles into one frame per cluster (left cluster, right cluster, tape), and draw bright corners only on the cluster's outer corners. At 1x, consider the glass placement as the default.
- **Trade-offs:** a little less "hologram" character at 1x.
- **Risk check:** retro look: kept. None of the others.
- **How to verify:** `holo-day-1x.png` and `holo-night-1x.png` from `tools/beetle-shots.mjs`, before and after.
- **Confidence:** medium (judged from the README and the code, not from viewing the pictures).

### P2-2. Cheap atmosphere wins before step 3: local haze and shafts indoors, failing lights, CRT screens

- **Where:** `src/flight/render-post.js:1-6` (the light shafts are "round the star"), `src/flight/render-post.js:362-368` (haze, shafts and depth of field run as card passes), `src/flight/lighting.js:1-4` (smooth light shapes, including a beacon's blink, each with a GLSL twin), `src/flight/glasshud.js:139-148` (scanline code), and `docs/TODO.md:10-27`.
- **What:** several target items need no new pipeline:
  - feed the shafts pass a light in a room (the hangar floods, the Beetle's searchlights) instead of only the star;
  - add a "failing" curve next to the beacon's blink in `lighting.js`, so lamps can stutter (seeded, so deterministic);
  - reuse the hologram's scanline and frame code as the in-world CRT screen material.
- **Proposed fix:** a `localShafts` option on the existing pass (light position from the model's light slot, plus a cone), a `flicker(seed, t)` function with a GLSL twin, and a `crtScreen()` helper shared with `glasshud.js`.
- **Trade-offs:** the shafts' cost per light, so cap it at one or two lights near the camera.
- **Risk check:** retro look: kept (it all lands before palette and dither). Determinism: the flicker must come from a seed, not `Math.random`. Processor fallback: shafts already exist on the processor (`post.js shaftsPass`).
- **How to verify:** before and after hangar and cargo-ramp-at-night shots with `tools/lighting-track-shots.mjs`.
- **Confidence:** medium.

### P2-3. The golden slice does not cover the station end of the loop

- **Where:** `docs/golden/README.md` ("The one placement": the run starts in gravitational cruise 30,000 km above the site, and its last step is `liftoff` into gravitational cruise), and `src/ui/pilot.js:4493-4498` (the docked, launch, docking-computer and request-docking prompts exist).
- **What:** the brief's loop is station, flight, gravity drive, landing, Beetle and back, but the slice never undocks or docks, so the station half has no regression or timing check.
- **Proposed fix:** add an `undock` step (`SHIFT+L`, the docking computer flies out, then the gravity drive) at the start and a `dock` step (request with `B`, approach, the docking computer) at the end, asserting the pad readout's states (`hud.js:685`).
- **Trade-offs:** about 2 to 3 more minutes per golden run.
- **Risk check:** none (test only).
- **How to verify:** the new steps pass on both renderers.
- **Confidence:** high.

### P2-4. `docs/TODO.md` is 198 KB and lists unified terrain stage 2 twice

- **Where:** `docs/TODO.md:76` (stage 2 as `[ ]`) and `docs/TODO.md:78` (the same entry as `[x]`). The file has 1,343 lines.
- **What:** the roadmap this review was asked about is spread through one very long file, with duplicate and stale entries. Some owner entries are dated 2026-12-22, a day after this commit.
- **Proposed fix:** split the file into `docs/roadmap/<track>.md` (lighting, terrain, travel, HUD, audio), keep `TODO.md` as a one-page index of what is next, and delete line 76.
- **Risk check:** none (docs only).
- **Confidence:** high.

## Things checked and found fine

- **Docking and launch prompts** (`pilot.js:4493-4498`) and the pad alignment readout (`hud.js:681-686`) are clear and complete. They should be the model for ground landing (P1-1).
- **Return trip:** `STOW THE ROVER` at the lift and "recall the ship (twice)" when far away are well signposted (`pilot.js:4525`, `controls.js:98`). Gear (ship) and stow (rover) share B + D-DOWN, a good consistency.
- **Marking on a controller:** hold-to-mark at the map cursor (`pilot.js:2602-2605`) means typed coordinates are optional. The on-screen key rows (`wppanel.js:8`) are a fine fallback.
- **Prompts on a controller:** prompts name pad buttons through `K()` and `promptOf`. Xbox, PlayStation and Switch glyph styles exist (`controls.js:217`). The bindings are the game's own layout in the Elite spirit, with a migration path for changes (`controls.js:23`, `:257`).
- **Pipeline order:** tone mapping before palette and dither, as one card pass with a JS twin under test (`render-post.js:327-331`), is the right order and should stay last after any HDR change.
- **The Beetle's baked lighting:** it rides in existing vertex slots (no new format) and carries a model fingerprint so a stale bake is never applied. That is a good template for lighting step 5.
- **World prep:** `world-prep.js` (sliced, budgeted world builds) is the right pattern to extend into a system streamer (P1-7).
- **The cab HUD's stroke font** (`hudfont.js`) keeps glyph advance and height fixed in picture pixels across scales. It is the right base for P1-4.

## Open questions for Claude or the owner

1. For P1-4, should the UI SIZE setting stay free (5% steps) at the cost of a mixed pixel grain, or step in whole multiples of the picture's pixel?
2. Is a visual gap between the card path and the processor path acceptable for lighting steps 3 to 5 and the local shafts, or must the processor path get at least a cheap version of each?
3. For Continuum between near systems, is a galaxy-scale frame on the ship acceptable in saves, or should a crossing be impossible to save mid-way?
4. Should the placeholder rover bindings (fire, turret, fire groups, HUD mode) be unbound until they exist, or kept bound with a "not yet" notice?
5. Some owner entries in `docs/TODO.md` and the RTX section of `docs/golden/README.md` are dated 2026-12-22, a day after this commit. Is that intended?
