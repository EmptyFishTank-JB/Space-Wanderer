# Design and Architecture: Grok review, 2026-12-21

- **Reviewer:** Grok (xAI)
- **Date:** 2026-12-21
- **Commit inspected:** 172349fdef3553552e857b15b606e6452f9057e5
- **Scope:** Play loop and player experience (station → flight → gravity drive → landing → Trailglass Beetle → return, via `docs/golden/README.md` and related flight code); HUD/UI readability at 320×180 (and scales), focusing on flight HUD and Beetle glass HUD (`src/flight/glasshud.js`, `docs/vehicles/beetle/`); visual direction against Alien Isolation-level atmosphere while staying pixelated (`docs/DECISIONS.md`, lighting track in `docs/TODO.md` and `docs/lighting/`); architecture for the roadmap in `docs/TODO.md` (unified terrain stages 3–4, Continuum travel, per-ship cockpit HUD styles, Blender pipelines in `tools/blender/` and `tools/blender/mat2glsl`). Left out: correctness bugs and frame-time (Codex scope), full source of every system.
- **How it was checked:** Reading only (golden run docs, DECISIONS, TODO, lighting README, glasshud.js, terrain/unified notes, and related files via GitHub). No runs, tests, or measurements.

## Summary

The golden run proves the core loop (gravitational cruise → automatic drop/glide → descent/landing → module fit → Beetle deploy → map mark → drive → stow → liftoff) is mechanically complete and scriptable, but several hand-offs still feel thin on feedback or require precise key sequences that are easy to miss on a controller or at low resolution. The Beetle’s glass HUD is a strong model for readability at 320×180 (texel-matched fonts, conformal markers, holo scanlines, scale-aware). The lighting track is the correct backbone for the Alien Isolation atmosphere target while preserving the retro look via the final palette/dither pass; finishing clustered local lights + a float frame would give the largest visual gain. Architecture is well set for unified terrain stages 1–2 and Blender pipelines, but stage 3–4 generators and Continuum seamless loading need shared, deterministic designs now to avoid later rework.

## Findings

### P1-1. Thin feedback on key loop transitions (drop, role panel, waypoint entry, stow/liftoff)

- **Where:** `docs/golden/README.md` (step descriptions and key list); flight control layer and HUD prompt paths (referenced as `pilot.wp.drop`, role panel via `SHIFT+C` / `E` / arrows, map waypoint entry); `src/flight/hud.js` and glass HUD prompts.
- **What:** The golden run shows the sequence works when driven by exact keys, but several transitions are either fully automatic with little acknowledgment (drop at altitude, glide ending short of the mark) or require multi-key sequences (role panel for module fit, typed coordinates on the map for a waypoint, `B` to stow, `SHIFT+L` to lift). Prompts exist but are easy to miss at 320×180 or on a controller. The glide ending 5–7 km short of the mark and the need to land wherever the pilot ends up further reduce a sense of deliberate control.
- **Why it matters:** New players (or anyone returning after a break) can lose the thread between “I am in gravitational cruise” and “I have a rover on the ground and a clear next action.” Missing a prompt or a key combination turns a working system into a frustrating one. Controller users are especially exposed because Elite-style defaults must stay the game’s own and still feel discoverable.
- **Proposed fix:** Add short, high-contrast state banners or one-line toasts that appear for 2–3 s on the important transitions (gravity drive engage/disengage, drop initiated, glide ended, gear down, landed, module fitted, Beetle deployed, waypoint set, stowed, liftoff). Surface the next suggested action in the existing prompt system when the player is idle for a few seconds after a state change. For the map waypoint entry, add a controller-friendly “drop pin at crosshair / current position” option alongside typed coordinates. Keep the automatic drop, but make the altitude and remaining distance to the mark visible earlier.
- **Trade-offs:** Extra HUD elements cost a little screen space and drawing time; must stay readable at 1× and not fight the pixel aesthetic. Risk of over-prompting if not carefully gated.
- **Risk check:**
  - Retro look: low (text tiles and existing font; can reuse glass HUD style).
  - Card-first rule: none (HUD is already a separate layer).
  - Determinism: none.
  - Controller-first input: positive if new actions are bound and shown with the current input glyph.
  - Processor fallback: none (HUD drawing already works on both paths).
- **How to verify:** Extend the golden run assertions to check that the expected toast/banner appears after each transition, and manually drive the loop with a controller looking only at the HUD.
- **Confidence:** high

### P1-2. Flight HUD density and contrast at 320×180 (outside the Beetle glass)

- **Where:** Main flight HUD drawing (referenced alongside `src/flight/hud.js`, `hudfont.js`); menus and maps at the locked resolution; 1.5×/2× render scale path.
- **What:** The Beetle glass HUD is carefully designed for the resolution (texel-to-pixel, dark backing or scanlines, conformal markers). The broader flight HUD, role panel, and map waypoint entry appear denser and more reliant on small text. At pure 1× some labels and status lines risk becoming hard to parse, especially against bright terrain or in the hangar.
- **Why it matters:** The stated visual target keeps the 320×180 picture as the source of truth. If core flight information (speed, altitude, gravity-drive state, target, prompts) is hard to read, the otherwise solid loop feels worse than it is. Scale options help but should not be required.
- **Proposed fix:** Audit the main flight HUD against the same rules used for the glass HUD: minimum glyph size, dark backing or outline on every text element, and a clear hierarchy (bright for critical, dim for secondary). Add a short “HUD readability” checklist to the lighting/visual track so new elements inherit it. Prefer the existing prompt and status systems over adding more free-floating text.
- **Trade-offs:** Slightly larger HUD elements reduce free screen space; must be tested at both 1× and 2×.
- **Risk check:**
  - Retro look: positive if done with the existing pixel font and dither-friendly colors.
  - Card-first / determinism / controller / processor: none.
- **How to verify:** Capture 320×180 frames of the main flight HUD in space, on approach, landed, and in the hangar; check that every critical number remains legible without zooming.
- **Confidence:** medium

### P1-3. Biggest visual gain is completing the lighting track (clustered lights + float frame)

- **Where:** `docs/TODO.md` lighting track (steps 3–5); `docs/lighting/README.md` (steps 1–2 done); `docs/DECISIONS.md` visual target.
- **What:** The stated target is Alien Isolation-level atmosphere (heavy local lighting, real shadows, volumetric haze/shafts, steam/dust, flickering lights, CRT screens, filmic tone mapping) kept pixelated. Steps 1 (filmic tone mapping) and 2 (Beetle baked lighting) are in. The largest remaining jump is step 3 (clustered small lights from model light slots + emissive strips) plus the open item of a float (RGBA16F) frame so lights can exceed 1 and the tone curve can roll them off properly, followed by a few shadow maps.
- **Why it matters:** Local lights and contact shadows are what turn a correctly lit but flat scene into one that feels inhabited and atmospheric. Because the final palette and dither pass stays, the pixel look is protected. Doing this before more scatter or weather keeps the visual investment focused.
- **Proposed fix:** Prioritize the float frame and the clustered-light gather (nearest few lights per surface, from the existing `lights` slots and emissive paints). Keep it card-only and inside the one GPU frame. Once that is stable, add shadow maps for the handful of key lights already marked. Leave volumetric fog and particles for after the local lights read.
- **Trade-offs:** Float frame and light clustering add memory and shader cost; must stay inside the frame budget on a desktop GPU. Processor path remains unchanged (as already decided).
- **Risk check:**
  - Retro look: protected by the existing palette/dither pass after tone mapping.
  - Card-first rule: must stay one frame, zero readbacks (already the plan).
  - Determinism / controller / processor: none (card-only).
- **How to verify:** Before/after shots of the Beetle cab at night, hangar, and a dark city street; confirm bright lights roll off instead of clipping and that corners/recesses read as shapes.
- **Confidence:** high

### P1-4. Unified terrain stages 3–4 need a shared generator contract before implementation

- **Where:** `docs/TODO.md` (unified terrain stage 3: world scatter and craters; stage 4: weather on the ground); `tools/blender/mat2glsl` and the stage-2 material path; `docs/terrain/unified/`.
- **What:** Stages 1–2 are in good shape (cube-sphere surface, Blender procedural materials converted to GLSL and baked on the card). Stage 3 asks for generated trees/rocks/outcrops (parameter sets authored in Blender, same generator code in Python and JS, deterministic placement from world seed) plus wind in the vertex shader. Stage 4 adds weather-driven rain/snow, wet surfaces, rivers, etc., also fed by Blender nodes through the same converter. Without an explicit shared contract (seeded generators, LOD/impostor rules, wind field interface, collision subset for large rocks), the two implementations will drift.
- **Why it matters:** These stages are the largest remaining visual and gameplay additions for planetary surfaces. A mismatch between Blender preview and in-game result, or non-deterministic placement, would force rework and break the “generated, not stored” rule.
- **Proposed fix:** Before coding the generators, write a short contract document (or extend the existing terrain notes) that defines: (1) the parameter JSON schema for a species/rock type, (2) the exact seeding and placement rules (per ground cell, yaw/scale/lean ranges), (3) which instances also produce JS collision, (4) the wind field inputs the vertex shader will read, and (5) how LODs and impostors are generated from the same parameters. Implement the rock displacement and a minimal tree generator in both places against that contract first, then expand.
- **Trade-offs:** Up-front design time; the generators themselves will still be non-trivial.
- **Risk check:**
  - Retro look: positive if LODs and impostors respect the existing dithered-crossfade and size-on-screen rules.
  - Card-first: generators should feed GPU instancing; avoid per-frame CPU mesh rebuilds.
  - Determinism: must be exact from the world seed (already the stated intent).
  - Controller / processor: none for the generation itself.
- **How to verify:** A small test that runs the same seed through the Blender Python generator and the JS generator and checks vertex positions / placement within tolerance; visual check that wind moves foliage without popping.
- **Confidence:** high

### P1-5. Continuum travel (seamless warp) needs a hitch-free system load path

- **Where:** `docs/TODO.md` Continuum travel entry; existing system preparation (`prepTick`-style loading mentioned).
- **What:** The goal is a live jump from the cockpit (stars streaming and interpolating to the destination sky) with the next system loading behind it and no cut on arrival, plus gravity-drive travel between near systems. Systems are still built per system. A hitch or a visible load will break the “seamless” promise.
- **Why it matters:** This is a signature travel fantasy. If the jump stutters or the arrival pops, the feature fails even if the interpolation looks good.
- **Proposed fix:** Design the jump as a timed sequence that starts the destination system’s background preparation the moment the jump is committed, using the existing preparation machinery but with a hard budget and progress reporting into the jump animation. Keep the visual interpolation independent of load completion so the stars can finish even if the system is a few frames late (then blend). Cap the gravity-drive inter-system range so a trip stays short enough that loading can finish in the background.
- **Trade-offs:** More complex loading state; must not regress the current per-system determinism or save compatibility.
- **Risk check:**
  - Retro look: none if the star field stays pixelated.
  - Card-first: the interpolation should be a shader or existing star path, not a CPU readback.
  - Determinism: the destination system must be identical to a normal load.
  - Controller / processor: none.
- **How to verify:** A test jump between two known systems that measures frame time during the jump and confirms no visible pop on arrival; golden-run style check that the ship ends in the correct system with matching state.
- **Confidence:** medium

### P2-1. Per-ship cockpit HUD styles should reuse the glass HUD data model

- **Where:** `docs/TODO.md` “Cockpit HUD styles per ship”; `src/flight/glasshud.js` and `src/vehicles/beetle-hud-layout.js`.
- **What:** The Beetle hologram dash is a working example of shared HUD data rendered in a ship-specific style (glass vs hologram panels, layout from JSON). The roadmap wants other ships to declare their own style and block placement while sharing the same data.
- **Why it matters:** Avoids duplicating HUD logic per ship and keeps the pixel-resolution constraints consistent.
- **Proposed fix:** Extract the data-gathering side of `glassData` / `hudOpts` into a ship-agnostic source, then let each craft type supply only a style flag and a layout (as the Beetle already does). Physical panel readouts become another style that draws into screen textures instead of glass.
- **Trade-offs:** Small refactor; must not break the current Beetle HUD.
- **Risk check:** All low; stays inside existing HUD drawing.
- **How to verify:** A second ship style that consumes the same data and produces a different presentation without changing flight code.
- **Confidence:** high

### P2-2. Blender pipelines are in good shape; keep the converter as the single source of procedural truth

- **Where:** `tools/blender/`, `tools/blender/mat2glsl`, stage-2 materials, Beetle bake scripts.
- **What:** The material converter and bake tools already demonstrate the desired workflow (author in Blender, convert or bake, check against reference, use in the card path). This is the right foundation for stage 3 generators and future weather nodes.
- **Why it matters:** Prevents the “generated, not stored” rule from becoming two divergent implementations.
- **Proposed fix:** When adding tree/rock generators or weather shaders, route them through the same converter/check pattern rather than hand-writing matching GLSL. Document the expected node subset the converter supports.
- **Trade-offs:** Converter may need modest extensions; worth it.
- **Risk check:** None material.
- **How to verify:** Existing mat-check style tolerance test extended to any new procedural assets.
- **Confidence:** high

## Things checked and found fine

- The golden run itself as a regression and timing harness (steps, assertions, screenshots, both render paths).
- Beetle glass HUD design (texel matching, conformal markers, holo scanlines, scale and lens awareness) as a model for low-resolution readability.
- Lighting track steps 1–2 (tone mapping before palette/dither; baked AO + bounce on the Beetle) and the decision to keep the processor path unchanged.
- Unified terrain stages 1–2 architecture (cube-sphere, card-baked materials via mat2glsl, flag-gated).
- Project rules respected throughout: retro 320×180 look, custom engine, US English, principles only from other games.

## Open questions for Claude or the owner

- How aggressive should the new state-transition toasts be? Prefer always-on for the first few sessions, or only after idle time?
- For Continuum, is a short, intentional “jump tunnel” visual acceptable if it buys hitch-free loading, or must the star field stay continuous with no special effect?
- Should the shared generator contract for stage 3 be a short markdown in `docs/terrain/` before any code, or is an interface comment in the existing files enough?
