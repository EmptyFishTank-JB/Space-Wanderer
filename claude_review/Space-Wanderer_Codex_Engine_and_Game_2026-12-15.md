# Engine and Game: Codex review, 2026-12-15

- **Reviewer:** Codex (GPT-6)
- **Date:** 2026-12-15
- **Commit inspected:** `3c3c5b7a5b990038abd394ebb8a345f6e8b57942`, from `git rev-parse HEAD` in the current `main` checkout
- **Scope:** Flight, docking, rover, saves and drive migration; documented near-ground/rover processor cost; GPU frame/readback path; unified terrain, material conversion, tone mapping, cab HUD and FOV; architecture blockers in `docs/TODO.md`. I did not inspect every gameplay module or run a real-GPU parity session.
- **How it was checked:** Read the current-main source, roadmap and performance documentation; ran `node --test --test-concurrency=2 tests/*.test.mjs` (the command was still running when this review was written; see Open questions).

## Summary

The scoped save migration and the GPU frame’s deferred path are deliberate and have direct tests; I found no confirmed flight, docking or save-loss defect in the inspected code. Near-ground and rover processor work remains a material performance issue: the documented drive-out median is about 13.9 ms of JS per frame after optimization, above the stated “well under 8 ms” target, and several recurring costs remain. The lighting roadmap’s brighter-than-white stage cannot be delivered through the current RGBA8 color frame without changing its format or adding an HDR intermediate. Unified terrain is explicitly visual-only today, so future scatter and physical contact need a shared terrain contract; per-ship FOV/HUD presentation also lacks a configuration boundary.

## Findings

### P1-1. Near-ground processor work is still above target

- **Where:** `docs/perf/rover-drive/README.md:85-96,102-109`; `docs/golden/README.md:1-9`
- **What:** The latest documented optimization brings drive-out JS median from 42.1 ms to 13.9 ms and drive-back from 38.95 ms to 15.2 ms, but the same document says the target is well under 8 ms. Parked ground work remains about 14.9–16.6 ms. The remaining profile lists a moving sky gradient at 2.5 ms at 640x360 (6.4 ms at 960x540), ground frame records, repacking about 1,100 plants and 150 rocks per frame, and coarse cloud shade work. These are documentation measurements, not a fresh run on the owner’s RTX 3060 Ti.
- **Why it matters:** At a 60 Hz target, 16.7 ms is the whole frame budget. The documented software-card run is not directly transferable to the owner’s hardware, but the owner’s earlier drive-out median was 32.6 ms and the ground JS path had enough recurring work to warrant a new real-card profile. Spikes and the processor fallback can still make near-ground motion uneven.
- **Proposed fix:** Use the next `--realgpu --renderer gpu --step drive-out --profile ...` run to rank current costs on the owner’s card. Then move the sky gradient to a GPU pass, reuse ground/detail records by stable cell identity, and cache or incrementally refresh cloud shade. Keep the processor implementation as a behavior-matched fallback. Measure parked, drive-out, and deploy separately; do not accept a faster path without a 320x180 parity check.
- **Trade-offs:** A card-side sky pass adds pass and shader complexity; cached records need invalidation rules for camera movement and changing world inputs. The documented far-water update cadence already trades some distant wave motion for time and should remain an explicit visual trade-off.
- **Risk check:**
  - **Retro look:** Keep the final 320x180 palette and dither stage unchanged; compare golden screenshots and pixel diffs.
  - **Card-first rule:** A GPU sky pass should stay on the current frame and add no readback. Reuse should reduce CPU work without adding frame copies.
  - **Determinism:** Derive cache keys from stable world/cell identity and inputs; avoid random state in frame updates.
  - **Controller-first input:** No input changes are needed.
  - **Processor fallback:** Preserve the existing processor path and compare it against card output.
- **How to verify:** Run the documented real-GPU golden drive-out, drive-back and parked steps, recording JS median/p95, thread time, fallback/readback counts and frame spikes. Run the golden screenshot/parity checks at the reference 320x180 output and the processor fallback.
- **Confidence:** High for the documented numbers and remaining work; medium for how much of it is still limiting on the owner’s current card.

### P1-2. The lighting track needs an HDR color frame

- **Where:** `src/render/gpu/frame.js:1-4,122`; `src/render/tone.js:5-10`; `docs/TODO.md:121-125`
- **What:** The GPU frame color texture is RGBA8, while the tone mapping comments say clustered lamps and emissive lights brighter than 1 are expected in a float frame. The roadmap lists brighter clustered lights as a later lighting step. The current tone curve therefore receives values already clamped to the 8-bit frame’s range and cannot recover highlights that were clipped before the curve.
- **Why it matters:** The lighting roadmap’s core bright-light range and roll-off cannot be represented end-to-end by the current frame format. Applying a curve after clipping can soften near-white values but cannot preserve intensity above white.
- **Proposed fix:** Add a capability-gated RGBA16F color mode to `GpuFrame` and the pass shaders, keeping RGBA8 for the processor/unsupported-card fallback. Carry linear light through the card passes, apply tone mapping before the existing 320x180 palette/dither compose, then quantize to the retro output. Define conversion behavior at the CPU boundary and test it explicitly.
- **Trade-offs:** Half-float targets use more bandwidth and memory and need renderability support; fallback must keep existing visuals and avoid a new synchronous readback. The format change touches pass shader declarations and parity tolerances.
- **Risk check:**
  - **Retro look:** Restrict HDR to the internal lighting range; retain the 320x180 palette and dither as the final output and compare established screenshots.
  - **Card-first rule:** Keep the float frame resident through post passes; confirm one frame and zero readbacks on supported scenes.
  - **Determinism:** Tone and conversion must be pure functions with fixed constants.
  - **Controller-first input:** No input changes are needed.
  - **Processor fallback:** Keep the current RGBA8 processor path and select it when float color targets are unavailable.
- **How to verify:** Extend `tests/gpu-frame.test.mjs` for format selection and fallback; add shader/CPU tone parity checks. Run `node tools/gpu-parity.mjs frame` and the lighting parity scenes on a real card, checking readback counters and 320x180 output.
- **Confidence:** High.

### P2-1. Unified terrain needs a shared scatter and contact contract before stages 3–4

- **Where:** `src/flight/gpu-terrain.js:1-2,15-16`; `docs/TODO.md:121-125`
- **What:** Unified terrain is explicitly “stage 1” and “visual only”; its height function is ported to the GPU. The roadmap’s later close-range stages include ground, rocks and rover, while existing rover/landing behavior is tied to the processor terrain path. Advancing the visual quadtree alone would leave rendered terrain, scattered objects and physical contact using different sources or different sampling rules.
- **Why it matters:** A rover wheel, landing gear or race deck can visibly float, sink or encounter a resource/rock at a position that disagrees with the unified surface. That is a correctness and determinism risk for ground interactions and saved discoveries.
- **Proposed fix:** Before adding unified scatter, define a pure CPU height/sample API with the same inputs and constants as the GPU height implementation, plus a stable direction/cell identity for scatter. Use that contract for rover collision, landing, race deck and item placement; retain the current terrain path behind the existing option until parity is demonstrated. Add seam, contact and seeded-scatter parity fixtures.
- **Trade-offs:** A shared contract adds a second implementation or requires generated shared constants; exact CPU/GPU agreement may need tolerances. Keeping the old path during migration increases temporary maintenance cost.
- **Risk check:**
  - **Retro look:** Surface sampling changes must not alter the final raster style; compare screenshots at 320x180 and seam views.
  - **Card-first rule:** The new sampler must not read GPU height layers back; generate equivalent deterministic CPU samples or data before draw.
  - **Determinism:** Stable seeds and identities are essential so procedural placements and saved discoveries persist.
  - **Controller-first input:** No input changes are needed.
  - **Processor fallback:** Keep the existing renderer and collision path available until the unified path passes parity.
- **How to verify:** Add tests for all six cube-face seams, CPU/GPU height tolerances, repeated scatter identity from a seed, and rover/landing contact against the rendered height. Run the existing terrain and rover golden cases with `?terrain=unified` and without it.
- **Confidence:** Medium; the divergence is an explicit architectural boundary in the source, while the exact consequences depend on how later stages are integrated.

### P2-2. Per-ship HUD and FOV behavior needs a ship-level presentation contract

- **Where:** `src/flight/glasshud.js:36-45`; `src/ui/pilot.js:4030-4043`; `docs/TODO.md:1338-1341`
- **What:** The cab HUD builder accepts layout/style options, and the current pilot path supplies Beetle layout and one global `hudStyle()`/`fovRad()`. The roadmap explicitly says cockpit/chase-specific FOV and per-ship defaults are not built. As more ship layouts replace the flat cab art, the global setting will not express ship-specific defaults or view-specific behavior cleanly.
- **Why it matters:** Each ship can require different glass bounds, HUD placement and view defaults. Extending the current global values risks hard-coded ship checks in the render loop and layout regressions as the fleet grows.
- **Proposed fix:** Add declarative presentation metadata to the ship/layout definition: default FOV, optional per-view FOV, HUD style and glass/hologram areas. Resolve these once when constructing the cab/view configuration, with the user setting as an override and current values as compatibility defaults.
- **Trade-offs:** Ship metadata needs validation and UI behavior for defaults versus user overrides. Additional combinations increase the layout test matrix.
- **Risk check:**
  - **Retro look:** Keep the same pixel grid, font and palette; validate each layout at 320x180.
  - **Card-first rule:** HUD texture updates should remain on the existing path and not introduce frame readbacks.
  - **Determinism:** Static metadata is deterministic and should not affect saved world state.
  - **Controller-first input:** Keep the setting operable through the existing graphics/settings controls and pad navigation.
  - **Processor fallback:** The metadata should be consumed by both render paths without requiring WebGL.
- **How to verify:** Add tests for default/override resolution across ship and view types, then render representative glass layouts at 320x180 in both card and processor modes.
- **Confidence:** High.

## Things checked and found fine

- `src/persist/rename-drives.js` performs idempotent rekeying for craft module maps, saved controls and profile outfitting/wear. `savegame.js` calls migration before unpack and on load; the migration test covers old drive identifiers and old control keys. I did not find a migration defect in this pass.
- `GpuFrame.end()` leaves deferred pixels on the card; `toCpu()` is explicit, and `needCpu()` invokes it when the processor takes over. `tests/gpu-frame.test.mjs` checks ping-pong order and upload/readback accounting. The roadmap reports zero readbacks at HIGH/ULTRA in six parity cases, but those results are untested on a real card and the visible page still presents the card canvas through a 2D canvas copy.
- The Blender material converter is constrained to its supported node set and fails on unsupported graphs rather than silently emitting an unknown shader. Its Blender-backed checks still need an environment with Blender available.
- FOV has a bounded setting and dedicated tests for default, clamping, persistence, view offsets and HUD lens scaling. No correctness issue was confirmed in the inspected path.
- The drive migration, flight save/load and terrain test files were part of the requested suite. I found no demonstrated flight, docking, rover or save-loss bug in this review; this is not a claim that every state transition was exhaustively exercised.

## Open questions for Claude or the owner

- The full test command had not exited when this file was prepared, so I cannot state the suite’s final pass/fail count. The command was `node --test --test-concurrency=2 tests/*.test.mjs`.
- Can the owner run the documented golden drive-out profile on the RTX 3060 Ti against this commit? The latest near-ground figures in the docs are a SwiftShader/software-machine run, and absolute numbers are explicitly non-transferable.
- Does the planned Continuum travel require two live system scenes at once, or can a transition stage serialize the current system and prepare the destination before an atomic switch? Current flight saves keep one `systemId` and reconstruct one `scene` (`src/flight/savegame.js:58,86-96`); deciding this state contract early will prevent travel-specific state from being bolted onto ordinary flight saves later.
