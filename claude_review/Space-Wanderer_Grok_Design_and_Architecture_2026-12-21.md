# Design and Architecture: Grok review, 2026-12-21

- **Reviewer:** Grok (Grok 4.7)
- **Date:** 2026-12-21
- **Commit inspected:** 3c3c5b7a5b990038abd394ebb8a345f6e8b57942
- **Scope:** Play loop and player experience (golden slice in docs/golden/README.md), HUD/UI readability at 320x180 and render scales, visual direction against Alien Isolation principles (docs/DECISIONS.md, docs/TODO.md lighting track, docs/lighting/), architecture readiness for docs/TODO.md roadmap items (unified terrain stages 3-4, Continuum travel, per-ship cockpit HUD styles, Blender pipelines). Reading only; no tests run, no tools executed.
- **How it was checked:** Reading of docs/golden/README.md, docs/DECISIONS.md, docs/TODO.md, docs/lighting/README.md, docs/vehicles/beetle/holo-hud/README.md, src/flight/hud.js, src/flight/glasshud.js, src/flight/driver.js, and related structure. Codex is reviewing correctness and frame time separately.

## Summary

The golden slice already proves the core loop (station/gravity cruise → drop/glide → land → Beetle deploy/drive/stow → lift-off) works end-to-end through real controls, but several moments still feel incomplete or under-explained to a player: the glide ends kilometers short of the mark with no clear “steer the last leg” cue, the survey step is a skipped slot, and transitions lack persistent status or tutorial prompts. At 320x180 the flight HUD and especially the Beetle hologram cab are readable only because of careful backing and scale-aware fonts, yet 1x remains blocky and the hologram placement has no GRAPHICS-screen row. The biggest visual gains sit in the lighting track already under way (float frame + clustered lights + a few shadow maps) rather than new systems; those steps unlock the Alien Isolation atmosphere principles without abandoning the pixel look. Architecturally the terrain material pipeline and Beetle HUD prototype are solid foundations, but unified terrain stages 3–4, Continuum travel, and per-ship HUD styles will each require a deliberate abstraction layer before the existing CPU-side and per-vehicle code becomes a blocker.

## Findings

### P1-1. Glide-to-landing hand-off leaves the player without a clear “steer the last kilometers” cue

- **Where:** docs/golden/README.md (glide ends 5–7 km short of mark; run lands where glide leaves it); src/flight/hud.js glidePanel and ladder; the gravity-drive drop logic in craft.js (implied by golden steps).
- **What:** The glide ends autonomously several kilometers from the landing mark. The HUD shows glide status and a pitch band, but nothing persistently tells the player “you are now in normal flight; the mark is X km ahead; pitch/roll to steer.” The golden pilot simply sets down where it is.
- **Why it matters:** First-time players following a mark or waypoint will overshoot or land far away and not understand why the ship stopped guiding them. It breaks the “follow the instruments” feel the rest of the HUD aims for.
- **Proposed fix:** On glide end, keep a short-lived (8–10 s) “GLIDE COMPLETE — STEER TO MARK” banner plus a persistent distance/bearing line under the compass (reuse the existing waypoint diamond and coordsLine). Optionally pulse the reticle or add a soft “nose to mark” hint until the player is under 1 km and gear is down.
- **Trade-offs:** Extra HUD text at a resolution that is already dense; the banner must be short and non-blocking so it does not fight the existing pitch/limit warnings.
- **Risk check:** Retro look preserved (same pixel font and backing). No impact on card-first, determinism, controller-first, or processor fallback.
- **How to verify:** Extend the golden-run descend/land steps to assert the new status string appears, or manually drop and watch the HUD after glide end.
- **Confidence:** high

### P1-2. Beetle hologram cab HUD is readable but still feels like a preview, and has no in-game settings entry

- **Where:** docs/vehicles/beetle/holo-hud/README.md; src/flight/glasshud.js (newGlassHud, holo path, TEXT_HZ, scale-aware fonts); src/render/graphics.js (setCabHud mentioned, no GRAPHICS row).
- **What:** The hologram placement (scanlines, frames, raked panels) and render-scale fonts are a clear improvement over the glass checker, especially at 1.5x/2x. At native 1x the 3	imes5 font remains blocky and scanlines eat into letter edges. There is still no GRAPHICS-screen row, so players cannot switch placements without a query string or localStorage key.
- **Why it matters:** The Beetle is the first vehicle with a distinct cockpit HUD style; if the default feels unfinished or unreachable, later per-ship styles will inherit the same “preview” problem. 320x180 is the target resolution.
- **Proposed fix:** Add the CAB HUD row to the GRAPHICS screen (glass / hologram) and default to hologram. At 1x, slightly thicken the solid text bars or drop the scanline density from 1-in-3 to 1-in-4 so letters keep their edges. Keep the 10 Hz redraw and no-readback rules.
- **Trade-offs:** One more settings row (layout tests will need updating). Minor extra overdraw on the hologram panels.
- **Risk check:** Retro look kept (still pixel font, emissive, no anti-aliasing). Card-first and zero-readback unchanged. Determinism and controller-first unaffected. Processor fallback already skips the glass/holo textures.
- **How to verify:** Toggle the setting, capture 1x/1.5x/2x screenshots of the same waypoint, confirm text remains legible and the row appears in the menu.
- **Confidence:** high

### P1-3. Flight HUD density and missing persistent mode feedback during gravity-cruise / drop / landed transitions

- **Where:** src/flight/hud.js (compass, ladder, glidePanel, altitude, distanceTicks, messages); golden-run step table (gravitational cruise, drop, land, liftoff).
- **What:** The instruments are carefully backed and color-coded, but mode changes (gravity drive engage/disengage, glide start/end, touchdown, gear) rely on transient messages or the absence of a tape. There is no always-visible mode pill or short status strip that says “GRAVITY CRUISE”, “GLIDE”, “LANDED”, or “BEETLE”.
- **Why it matters:** At 320x180 a player looking at the world can miss a one-frame toast. The golden run works because it is scripted; a human can lose track of which drive is active, especially after the rename away from Elite terms.
- **Proposed fix:** Add a small, always-on mode indicator (top-left or under the compass) that shows the current flight mode in the same amber/green palette, plus a one-line “what the buttons do now” prompt area that the existing promptOf already feeds. Keep it two lines max.
- **Trade-offs:** A few more pixels of HUD; must not overlap the reticle or target brackets.
- **Risk check:** Retro look preserved. No engine or determinism impact.
- **How to verify:** Walk the golden slice manually and confirm the mode text updates on each transition without covering critical instruments.
- **Confidence:** medium

### P2-1. Controller prompts and Elite-style defaults are present but under-surfaced in the golden flow

- **Where:** Golden-run key list (W, L, X, C, SHIFT+C, Enter, 2, Space, G, B, SHIFT+L, J, arrows); controller-first decision in docs/DECISIONS.md; glasshud prompts that already accept “glyphs of the input in use.”
- **What:** The binds are the game’s own and follow Elite-style defaults, and the Beetle glass/holo already draws the active input’s glyphs. The golden slice and early flight do not prominently show the controller glyphs or a “controller connected” state, so a controller-first player may not know which face buttons map to deploy, stow, or map.
- **Why it matters:** The project rule is controller-first. If the first ten minutes only teach keyboard, controller players feel second-class.
- **Proposed fix:** When a gamepad is present, replace the text prompts in the help/role panel and Beetle status with the glyph versions already supported by promptOf. Add a one-time “controller ready” line on first detection.
- **Trade-offs:** Glyph atlas must stay small and pixel-perfect at 1x.
- **Risk check:** Controller-first reinforced. Retro look kept. No other risks.
- **How to verify:** Connect a controller, walk the Beetle deploy/stow steps, confirm glyphs appear in the role panel and cab HUD.
- **Confidence:** medium

### P1-4. Biggest visual gain per unit of work is finishing the lighting track’s float frame + clustered lights

- **Where:** docs/TODO.md lighting track steps 1–3; docs/lighting/README.md (filmic done, Beetle bake done, RGBA8 limitation explicit; clustered lights need RGBA16F).
- **What:** Filmic tone mapping and the Beetle AO/bounce bake are in, but the frame is still RGBA8 so lights cannot exceed 1. The next two steps (float frame, then clustered small lights from model light slots + emissive strips) are exactly the “heavy local lighting with real shadows” and “flickering lights” principles listed for Alien Isolation atmosphere. Shadow maps for a few key lights (step 4) follow naturally.
- **Why it matters:** These changes affect every interior and the Beetle cab at night—the places the owner already showed Blender references for. They give the largest atmosphere lift without new geometry or breaking the 320x180 pixel look.
- **Proposed fix:** Prioritize the RGBA16F frame (the open item of step 1) and the clustered-light pass (step 3) before expanding volumetric haze or particle steam. Keep the palette/dither as the final pass so the retro look is unchanged.
- **Trade-offs:** Higher VRAM and a slightly longer GPU frame; the processor path stays untouched as designed.
- **Risk check:** Retro look preserved by final palette/dither. Card-first rule held (still one GPU frame, no readback). Determinism unaffected. Processor fallback unchanged.
- **How to verify:** Compare night cab and hangar shots before/after the float frame + clustered lights; confirm bright lamps roll off through the existing filmic curve.
- **Confidence:** high

### P2-2. Volumetric haze and light shafts are high-value but should wait until local lights exist

- **Where:** docs/TODO.md visual target list; existing cloud and haze code (gpu-clouds, haze.js, atmosphere.js).
- **What:** Light shafts and room-scale volumetric fog are listed as Alien Isolation principles. The engine already has cloud volumes and atmospheric scattering, but room-scale haze needs the clustered lights of step 3 to look motivated rather than decorative.
- **Why it matters:** Doing haze first would look good in screenshots but feel disconnected from the lighting the owner wants.
- **Proposed fix:** After clustered lights, add a cheap per-room or per-volume fog density that the same light list can illuminate. Reuse the existing cloud-shade techniques where possible.
- **Trade-offs:** Extra GPU cost; must stay behind the same card-only flag as the rest of the lighting track.
- **Risk check:** Same as P1-4.
- **How to verify:** Night hangar or cab with a searchlight showing a visible shaft once the lights are live.
- **Confidence:** medium

### P1-5. Unified terrain stages 3–4 need a shared instancing and wind abstraction before the generators land

- **Where:** docs/TODO.md unified terrain stages 3 and 4; existing rocks.js, plants, weather field, gpu-ground.js.
- **What:** Stage 3 wants generated trees/rocks with GPU instancing, deterministic placement from the world seed, LODs + impostors, and vertex-shader wind that reads the same weather field as the clouds. Stage 4 adds rain, snow, wet surfaces, and lightning driven by that same field. Today rocks and plants are still largely CPU-noted (the perf notes call out 1,300 notes a frame). There is no single “scatter instance + wind” interface that both the Blender generators and the game can share.
- **Why it matters:** Without the abstraction, each new species or rock type will re-implement placement, LOD, and wind, and the CPU notes will remain a frame-time problem when density rises.
- **Proposed fix:** Introduce a small scatter registry (species/rock parameter sets from the Blender converter, seed → instance list per ground cell, GPU instanced draw with a wind uniform from the existing weather field). Port the current rocks/plants onto it first so the golden-run drive-out numbers improve as a side effect. Keep collision for large boulders in JS as already planned.
- **Trade-offs:** One-time refactor; the processor path can keep a simpler billboard fallback.
- **Risk check:** Determinism preserved by seed-based placement. Retro look unchanged. Card-first holds if the instances stay in the existing models/ground pass.
- **How to verify:** Same world seed produces identical tree/rock positions; wind visibly sweeps a stand; drive-out frame time does not regress.
- **Confidence:** high

### P1-6. Continuum travel (seamless jumps) needs an explicit system-preload contract

- **Where:** docs/TODO.md Continuum travel; existing prepTick / world-prep.js style loading.
- **What:** The jump is specified as a live cockpit trip with stars streaming while the destination system loads behind it, then a blend on arrival. Gravity drive between near systems is also planned. Today systems are still built per-system. There is no documented “preload this system while the jump animation runs” API or budget.
- **Why it matters:** Without a clear preload window and fallback, the first implementation will either hitch on arrival or require a loading screen the owner does not want.
- **Proposed fix:** Define a SystemPreloader that can be handed a destination ID and a time budget (the jump duration). It reuses the existing prepTick work but runs it off the main simulation thread or in slices. The jump animation only completes when the preloader reports ready; otherwise it holds the star-stream a little longer.
- **Trade-offs:** Extra complexity in the jump state machine; must stay deterministic for saves.
- **Risk check:** Determinism must be preserved (seeded systems load the same way). No visual or input risks.
- **How to verify:** Jump between two known systems; arrival has no hitch and the sky matches the destination.
- **Confidence:** medium

### P2-3. Per-ship cockpit HUD styles should copy the Beetle’s data/presentation split

- **Where:** docs/TODO.md “Cockpit HUD styles per ship”; src/flight/glasshud.js and beetle-hud-layout.js (tiles, holoArea, hudColor, style).
- **What:** The Beetle already separates HUD data (glassData) from presentation (glass vs hologram, layout angles, colors). The roadmap wants each ship type to declare its style and block placement while sharing the same data. The current code is Beetle-specific in naming and layout loading.
- **Why it matters:** If the next ship copies glasshud.js wholesale, the styles will diverge and the shared-data goal will be lost.
- **Proposed fix:** Extract a small HudStyle interface (placement: glass | hologram | panel, tile layout, color, scale rules) that glasshud and a future panel-HUD can both implement. Ship types declare which style they use. Keep the Beetle as the first implementation.
- **Trade-offs:** Small refactor now; saves larger divergence later.
- **Risk check:** Retro look and controller glyphs stay in the shared data path. No other risks.
- **How to verify:** A second dummy style renders the same glassData with different placement and still receives controller glyphs.
- **Confidence:** high

### P2-4. Blender pipelines (mat2glsl, bake scripts) are in good shape; keep the hash-for-hash check as the gate

- **Where:** tools/blender/mat2glsl/; docs/DECISIONS.md stage-2 materials entry; docs/lighting/README.md bake script.
- **What:** The material converter and Beetle light bake already produce GLSL / vertex data that the game checks against Blender. Stage 3 generators are specified to follow the same “author in Blender, export parameters, run the same generator in Python and JS, check against each other” pattern.
- **Why it matters:** This is the right architecture. The risk is that new generators skip the cross-check and drift.
- **Proposed fix:** Make the existing mat-check / bake-check pattern a required step in any new Blender tool README, and add a one-line test that the generated JS matches the Python reference for a fixed seed.
- **Trade-offs:** None significant.
- **Risk check:** Determinism reinforced. No visual or performance risk.
- **How to verify:** A new rock or tree parameter set fails CI if the JS and Python generators disagree.
- **Confidence:** high

## Things checked and found fine

- The golden-run harness itself (tools/golden-run.mjs, docs/golden/README.md) is a strong, repeatable way to exercise the full loop and capture both correctness and frame-time shape. The slope-launch grace fix is already recorded.
- Drive rename (gravity drive / gravitational cruise) is complete and tested; the HUD strings match the decision.
- The lighting track’s first two steps (filmic, Beetle bake) correctly leave the processor path and the final palette/dither untouched.
- Beetle HUD already respects render scale, redraws at most 10 Hz, and never reads back.
- Engine decision (stay with the custom JS/WebGL2 engine) is clear and respected; no engine-switch suggestions made.

## Open questions for Claude or the owner

- Should the glide-end “steer to mark” cue be a permanent feature or only appear when a landing mark or waypoint is active?
- Is the hologram cab HUD intended to become the default for the Beetle, or will glass remain an option long-term?
- For Continuum travel, is a hard time budget (e.g., jump animation never shorter than the preload) acceptable, or must arrival always be seamless even if that means holding the star-stream?
