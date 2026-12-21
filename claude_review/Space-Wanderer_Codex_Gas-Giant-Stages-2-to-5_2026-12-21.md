# Gas giant stages 2–5: Codex review, 2026-12-21

- **Reviewer:** Codex (GPT-6)
- **Date:** 2026-12-21 (3:15 PM CST, Texas)
- **Commit inspected:** fad77948345a56cedb327a8e3318ea2c0d2de2d6 (`origin/main`, from `git rev-parse origin/main`)
- **Scope:** Proposed follow-on stages 2–5 for gas giant rendering, building on `src/flight/gpu-giant*.js`, `src/flight/giantflow.js`, `docs/gpu-giants/`, `docs/gpu-giantair/`, the atmosphere handoff, the Milky Way and gas giant review, Continuum plans, and the float frame spec. Stage 1 is treated as complete. No code was changed or run.
- **How it was checked:** Read-only review of the cited docs and the latest main implementations, including the GPU giant planner and shared giant flow field. RTX 3060 Ti figures below are proposed acceptance measurements; I did not measure that card.

## Summary

The stage 1 GPU giant pass already evaluates giant surface flow and relief at pixels on the card, but its own source calls its RTX 3060 Ti cost a guess. Stages 2–5 should make the atmosphere a continuous, altitude-aware rendering volume with a single weather field shared from orbit to deep flight, including interior wisps and progressive loss of external light. The work should keep the established 320×180 image and single-frame/no-readback rules, and coordinate with the float frame and Continuum rather than adding a separate rendering path. I recommend four bounded stages with measurable pixel, frame-time, and entry-continuity gates.

## Findings

### P1-1. Define one cloud field and altitude contract before extending the air renderer

- **Where:** `src/flight/giantflow.js` (field definition and `G = 4` screen-pixel grid); `src/flight/gpu-giant.js` (stage 1 card pass); `docs/gpu-giants/`; `docs/gpu-giantair/`; `src/flight/atmosphere.js` (existing physical sampling, per `claude_review/Gas_Giant_Volumetric_Atmosphere_Handoff.md`).
- **What:** Orbit visuals, approach relief, and interior clouds need an explicit shared mapping from body-fixed position and altitude/pressure to the same weather field. Without that contract, each view can independently invent cloud coordinates or time evolution and visibly pop at a transition.
- **Why it matters:** A cloud band or storm needs to remain the same feature as the ship descends. This also prevents the presentation layer and flight physics from drifting into unrelated weather models.
- **Proposed fix:** Stage 2 should publish a pure mapping contract, retaining the existing seeded flow as the source of truth: `sampleGiantWeather(bodyId, bodyFixedPosition, altitudeKm, simTime) -> { fieldCoord, density, cloud, wind, phase }`. Use the same body-fixed longitude/latitude and flow phase for orbit paint, the approach envelope, and air wisps. Add a continuous altitude/pressure envelope that modulates opacity and detail, not a second cloud generator. Specify deterministic seams/poles and time wrap behavior. Keep `sampleAir` as physics authority; share its atmosphere/layer inputs or document the minimal shader twin and parity check.
- **Trade-offs:** A shared field coordinate contract constrains later artistic variation. Additional field uniforms or textures cost bandwidth; reuse stage 1 tables and pack only the altitude-dependent inputs actually needed.
- **Risk check:** Retro look: retain 320×180 as the logical image and quantize/dither once at the end. Card-first rule: reuse the existing frame and avoid a second full-screen frame or readback. Determinism: key all generated field data by stable body seed and simulation phase. Controller-first input: no input change. Processor fallback: preserve its existing renderer and use a matching pure field contract where practical.
- **How to verify:** Add pure tests for stable field coordinates at the same body-fixed position, longitude wrap and pole behavior, and parity of seeded cloud features across orbit/approach/air sampling. Capture an orbit-to-descent sequence at 320×180 and verify tracked storm/cloud landmarks do not jump at view/altitude boundaries.
- **Confidence:** High

### P1-2. Stage approach relief and interior lighting as bounded integrations with the float frame

- **Where:** `src/flight/gpu-giant.js` (stage 1 ball pass and estimated card cost); `src/flight/giantflow.js` (the existing surface flow/relief field); `src/flight/atmosphere.js`; `claude_review/Space-Wanderer_Grok_Bot_Float_Frame_Spec_2026-12-21.md`.
- **What:** The requested approach relief and light inside the atmosphere depend on consistent scale, visibility, and color treatment. The current GPU giant cost comment says the 3060 Ti value is an estimate, not a measured result. Adding full-resolution volumetric marching without staged budgets risks unacceptable GPU time and a distinct look from the game’s retro pixel frame.
- **Why it matters:** Relief should become legible as the player approaches, and external light should attenuate progressively with depth while local/scattered light still makes cloud structures readable. A hard dark cutoff or an independently clamped LDR pass would undermine that depth cue.
- **Proposed fix:** Stage 3: add a low-cost approach relief signal driven by existing flow/weather coordinates, with distance/altitude-controlled amplitude and a fixed logical-pixel sampling pattern. Stage 4: add interior optical depth and in-scattering/local cloud illumination in a bounded air volume; early out once transmittance is negligible, and add sparse wisps sampled from the same cloud field. Composite into the existing GPU frame; if the float frame is available, keep the atmosphere in its specified HDR range until the tone boundary. Keep an explicit low-cost step count/quality tier and a no-volume orbit path. Do not implement the earlier handoff’s CPU-first per-pixel march as a new default when the current stage is GPU-based.
- **Trade-offs:** More depth samples improve volume but increase fragment cost and can soften or muddy the crisp 320×180 image. Sparse wisps can alias; they need deliberate pixel-scale design instead of higher render resolution.
- **Risk check:** Retro look: march at logical resolution or a documented reduced grid, then quantize/dither through the shared final chain. Card-first rule: one GPU frame per presented picture; no readbacks or separate post frame. Determinism: derive wisps from body seed, field coordinates, and simulation time. Controller-first input: no change. Processor fallback: keep it available; do not force GPU-only atmosphere semantics on fallback.
- **How to verify:** Synthetic tests should show monotonic transmittance with depth and bounded outputs. Golden 320×180 shots should cover orbit, approach, cloud tops, deep interior, and a dark/wispy region. On RTX 3060 Ti, report GPU time for each stage, at 320×180 logical output and any supported upscale, plus total frame p50/p95/max and hitch counts.
- **Confidence:** Medium

### P1-3. Make cloud continuity and Continuum entry an explicit no-cut acceptance gate

- **Where:** `src/flight/gpu-giant*.js`, `src/flight/giantflow.js`, `docs/gpu-giants/`, `docs/gpu-giantair/`, and the Continuum state contract in `docs/TODO.md`.
- **What:** Continuum system swaps can otherwise replace the atmosphere state while the player is entering it. A scene swap, duplicate cloud field, or reset time phase can read as a cut even when each scene renders correctly on its own.
- **Why it matters:** The giant must feel like one body the player approaches and enters, not a sphere replaced by an air scene. The user requirement explicitly calls for no cut on the way in.
- **Proposed fix:** Treat the atmosphere render descriptor as part of the destination system’s prepared scene data: stable body id/seed, body transform, giant field identity, weather phase origin, and entry altitude thresholds. During Continuum preparation, construct and warm the destination’s required field tables before `arrive()`; the first destination frame must use the same descriptor values as subsequent frames. Define a transition band in altitude where orbit limb/relief and air density/lighting crossfade using one shared scalar, with no fade-to-black or new frame. If preparation is incomplete, retain the departure scene/tunnel behavior already specified for Continuum rather than showing a partially prepared giant.
- **Trade-offs:** Warming field data earlier spends memory and preparation time; serializing more descriptor inputs increases contract complexity. Avoid storing per-frame samples in save data.
- **Risk check:** Retro look: verify at 320×180. Card-first rule: transitions remain inside one existing frame. Determinism: keep seed/time origin stable across the atomic swap. Controller-first input: transition must not steal input. Processor fallback: the same transition scalar and descriptor should be available to both renderers.
- **How to verify:** Record a deterministic orbit-to-deep-entry capture sequence with Continuum enabled. Track several cloud landmarks and limb/relief edges across the swap; there must be no frame of black/clear discontinuity, coordinate jump, or texture replacement. Test slow destination preparation and abort paths without producing a half-initialized atmosphere.
- **Confidence:** Medium

### P2-1. Deliver stages as four reviewable PR-sized changes with RTX gates

- **Where:** `src/flight/gpu-giant.js` comments for the 3060 Ti estimate; `docs/gpu-giants/`; `docs/gpu-giantair/`; `claude_review/Space-Wanderer_Grok_Bot_Float_Frame_Spec_2026-12-21.md`.
- **What:** The scope spans field identity, relief, volumetric illumination, and a scene-transition contract. Combining these in one change would make a visual regression or frame-time spike hard to attribute.
- **Why it matters:** Stage 1’s card-cost estimate is not evidence of end-to-end behavior on the owner’s card, and volumetric work can dominate over the existing surface shader.
- **Proposed fix:** Use this order:
  1. **Stage 2 — shared weather coordinates and altitude contract:** pure functions/data contract, deterministic seam tests, baseline orbit/air captures; no new march.
  2. **Stage 3 — approach relief:** add altitude-controlled relief and capture tests, preserving stage 1 far-orbit output within an owner-reviewed image diff.
  3. **Stage 4 — interior light and wisps:** add bounded depth integration and sparse field-derived wisps; verify transmittance, cost tiers, and deep-region readability.
  4. **Stage 5 — Continuum handoff and card profile:** prepared descriptor, continuous entry test, failure/slow-load test, and RTX 3060 Ti profile with each stage enabled/disabled.

  Each change should state its logical-resolution GPU time, full frame p50/p95/max, memory delta, and 320×180 capture set. Suggested initial owner-card budget: no more than **1.0 ms additional GPU time at 320×180** for stages 2–4 combined, with p95 frame time no more than 10% above the stage 1 baseline in the same scene. Treat these as review targets, not measured claims; if the chosen march cannot meet them, reduce sample count/coverage before increasing resolution. Keep zero readbacks and one GPU frame as hard gates. Include a processor-path smoke run for every stage.
- **Trade-offs:** Conservative budgets may require fewer wisps or lower sample counts. Requiring owner-card measurements lengthens feedback but avoids treating SwiftShader estimates as GPU performance.
- **Risk check:** Retro look: fixed logical resolution and review captures. Card-first rule: one frame and no readbacks. Determinism: tests pin seeds and field phases. Controller-first input: unchanged. Processor fallback: mandatory smoke coverage and no removal.
- **How to verify:** For each stage, run focused pure/render tests and the applicable golden captures; profile on the RTX 3060 Ti with warm-up and at least 300 measured frames per scene. Report median, p95, maximum and frames above 16.7 ms, alongside GPU timer queries for the giant pass. Verify no readPixels/readback calls are introduced.
- **Confidence:** Medium

## Things checked and found fine

- Stage 1 already keeps the giant’s seeded field and surface relief on the GPU path and has a planner for deciding whether the pass is worthwhile. Its own source notes that the 3060 Ti estimate has not yet been measured.
- `giantflow.js` documents its 4-pixel logical field grid and keeps the weather field seeded, both useful foundations for a shared orbit-to-interior contract.

## Review questions for Claude

1. Which altitude/pressure measure should be canonical for blending orbit, approach, and interior rendering: altitude above the reference radius, pressure, or both with a documented conversion?
2. Can the existing GPU giant field be sampled directly for interior density/relief, or should a compact shader twin be generated from the same pure contract and tested against `sampleAir`?
3. Does the float frame phase need to land before stage 4 so atmosphere scattering can use HDR, or should the first implementation target the current frame encoding and defer HDR integration?
4. Is a 1.0 ms added GPU budget at 320×180 a reasonable first RTX 3060 Ti review target, and should the owner-card gate also specify 640×360 viewport behavior?
5. Which existing Continuum preparation hook should own giant descriptor warm-up so the first arrival frame is continuous without blocking or adding a frame?
