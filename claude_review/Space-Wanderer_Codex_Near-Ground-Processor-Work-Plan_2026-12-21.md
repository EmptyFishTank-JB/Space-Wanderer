# Near-ground processor work plan: Codex review, 2026-12-21

- **Reviewer:** Codex (GPT-6)
- **Date:** 2026-12-21 (14:46 CST, Texas)
- **Commit inspected:** `23f91bf1d090d9537eb63a0f8286d2a10d4afd57`, `origin/main` (`git rev-parse origin/main`)
- **Scope:** Near-ground processor work during Beetle driving and while parked on the ground. Read `docs/perf/rover-drive/README.md`, `docs/golden/README.md`, `src/flight/render.js`, `src/flight/gpu-ground.js`, and `src/flight/gpu-clouds.js`. No code or test changes.
- **How it was checked:** Read the existing profile notes, golden-run instructions and implementation. No tests were run and no new RTX measurements were taken.

## Summary

The owner’s RTX 3060 Ti golden run records 32.6 ms median for drive-out (564/1189 frames over 33 ms), 31.6 ms for drive-back, and 22.5 ms parked. The performance README’s later SwiftShader profile puts the remaining opportunities in a useful order: sky gradient, near-ground ring records, and coarse cloud shading; it also identifies dynamic detail and the processor-rendered aft camera. This plan first establishes repeatable RTX measurements, then moves the sky gradient into the existing card frame, reuses records by stable spatial identity, and caches cloud shade with explicit invalidation. Keep the frame at one GPU picture per presentation with zero readbacks, and judge JS time separately from GPU and driver time.

## Findings

### P1-1. Profile a stable ground baseline on the owner’s RTX

- **Where:** `docs/golden/README.md` (“On the owner’s RTX 3060 Ti”); `docs/perf/rover-drive/README.md` (“How it is measured” and “What is left”); `tools/golden-run.mjs`; `tools/profile-summary.mjs`.
- **What:** Existing owner numbers show a severe ground-side budget miss. A new baseline should capture JavaScript callback time, p95 and worst frames, main-thread CPU time, GPU sync/readback fallback counters, and the CPU profile for each representative activity. Run drive-out and drive-back; run land/module/stow for parked ground; include descend and mark to catch transition costs. Keep a matched existing scene, viewport, renderer, browser, and warm-up for all comparisons.
- **Why it matters:** The goal is less than 8 ms of game JS per frame while driving and parked. The current RTX table provides wall-frame medians and counts, but a targeted `--profile` run identifies which remaining JS stacks can meet that goal. Wall frame time alone cannot distinguish driver/GPU stalls from JS.
- **Proposed fix:** On the owner’s RTX, record clean runs such as `node tools/golden-run.mjs --realgpu --renderer gpu --step drive-out --profile drive-out.cpuprofile --json drive-out.json` and the equivalent `drive-back`, `land`, `module`, and `stow` runs. Summarize each with `node tools/profile-summary.mjs <profile> --frame-only --game --top 30`. Capture matching `--inspect "window.__pilot.dev.stats()"` data where available. Repeat each step at least three times; report median-of-run medians, p95, worst, over-8 ms count, JS time, thread time, `gpuFrame.syncs`, and fallback/readback counts. Pin browser version, 640×360 viewport, display/card, driver, game commit, scene seed, and step script in the report. Do not average a dirty run with clean runs; state the exclusion reason.
- **Trade-offs:** Profiling perturbs CPU timing; use it to rank stacks, then take the acceptance timing from unprofiled golden runs. Keep the profile and run JSON as evidence rather than relying on recollection.
- **Risk check:** Retro look: no intended change in this step. Card-first: assert no new sync/readback and one GPU picture per presentation. Determinism: use the golden run’s fixed inputs and world. Controller-first input: run the normal control layer. Processor fallback: explicitly record it and reject comparisons with unexpected fallback.
- **How to verify:** Three consecutive clean unprofiled runs per step. For both drive directions and all parked steps, JS median and p95 are each below 8 ms and fewer than 1% of steady-state frames exceed 8 ms; no unexplained frame exceeds 16.7 ms after warm-up. The existing golden assertions and screenshots still pass. The GPU frame shows zero readbacks and no new syncs.
- **Confidence:** High.

### P1-2. Move the sky gradient into the existing card frame

- **Where:** `src/flight/render.js` `SpaceRenderer.drawSky()`; the GPU frame/compositor path in `src/flight/`.
- **What:** The sky gradient still runs as a processor loop per pixel whenever the view moves. The performance README reports 2.5 ms at 640×360 and 6.4 ms at 960×540 on its SwiftShader host, versus 0.1 ms for a parked cached sky. The GPU path should generate the gradient as a full-screen card pass before the planetary ball and other geometry.
- **Why it matters:** A processor loop scales with output pixels and consumes the same JS budget needed by rover ground work. The current frame should already be produced by the card, so the gradient can become the card’s initial color without a CPU-generated canvas or an added readback.
- **Proposed fix:** Add the gradient to the current frame’s existing scene pass as a full-screen quad, sampling only the same inputs as `drawSky` (view direction, horizon/zenith colors, sun/star directions and any established sky terms). Preserve the current raster scale and quantization/dither contract. Do not create a second presentation frame. Compare screenshots over horizon, zenith, sunward and antisunward views, and include the parked view. Retain a processor fallback only if it is already part of the renderer selection contract; never read the GPU result back to the CPU.
- **Trade-offs:** Shader arithmetic may increase fragment work, though the target raster is only 320×180 under the retro presentation path. Differences in interpolation or quantization can alter the horizon gradient; preserve byte-level parity where feasible and otherwise review pixel diffs at the game’s native raster.
- **Risk check:** Retro look: compare fixed-view screenshots and gradient bands at the 320×180 presentation grid. Card-first: integrate into one card frame, zero readbacks. Determinism: shader inputs must derive from the same scene and clock values. Controller-first input: none. Processor fallback: retain its existing visual path and ensure fallback counters remain clear for the GPU run.
- **How to verify:** Existing GPU golden run and sky-related tests pass; compare before/after images for a set of fixed views. Repeat the RTX drive and parked measurements. Expected effect: remove most of the sky-gradient JS cost while introducing no additional GPU frame, sync, or readback.
- **Confidence:** Medium; integration location depends on the current frame composition path.

### P1-3. Reuse near-ground records by stable cell identity

- **Where:** `src/flight/gpu-ground.js` `frameRecords()` and ring state; `src/flight/render.js` near-ground detail collection/packing (`detailWindow`, `packPlant`, `slot`).
- **What:** The nearest ring’s GPU records still require per-frame processor work, and roughly 1,100 plants plus 150 rocks are gathered and packed again each frame. The current eye-relative geometry changes with the camera, but the world-space records and object membership have stable spatial identities.
- **Why it matters:** The performance README ranks near-ground frame records and detail packing among the remaining processor costs. Caching by camera-relative positions would miss frequently and risk stale objects; cache entries should follow the stable terrain cell or ring identity and be invalidated when the data/version changes.
- **Proposed fix:** Keep an immutable cell item list and stable key derived from world seed, `terrainVersion`, body ID, face/cell coordinates, and LOD. Build or update an instance/record buffer only when membership or source cell data changes. Each frame, send only the current eye/frame transform and the small set of per-frame fields that truly vary; compute eye-relative positions, tile choice, and facing in the vertex shader where parity can be preserved. Use a bounded cache with explicit eviction when the eye leaves the active window. Keep GPU buffer capacity and typed arrays reusable. Do not quantize cache identity from camera position or alter ordering/culling semantics implicitly.
- **Trade-offs:** More persistent memory and invalidation complexity; an incorrect key can show stale objects or cross-contaminate worlds. Moving tile/facing calculations to GLSL risks edge differences, which should be masked only if the current depth/culling contract already masks them.
- **Risk check:** Retro look: compare exact ground/detail screenshots at ring boundaries and while crossing cell/face boundaries. Card-first: update existing buffers, no readback or extra frame. Determinism: cache identity includes all world and terrain version inputs; render output does not depend on cache insertion order. Controller-first input: none. Processor fallback: keep CPU behavior available and compare output.
- **How to verify:** Extend the existing movement and antimeridian coverage for `detailWindow` with face/cell crossings and version changes. Run GPU golden drive-out, drive-back, land, and parked steps; record retained buffer bytes and rebuild counts. Accept only if the RTX targets in P1-1 are met without stale or missing detail and GPU sync/readback counters remain zero.
- **Confidence:** Medium.

### P1-4. Cache coarse cloud shade with bounded, visible invalidation

- **Where:** `src/flight/gpu-clouds.js` `cloudShadeField()`; its frame caller and cloud/shadow state in `src/flight/`.
- **What:** When the card’s shadow texture is disabled, `cloudShadeField()` performs about 1,400 sun-ray taps per frame. The field changes with camera position, cloud drift and sun direction, but these inputs often move slowly at the relevant distance.
- **Why it matters:** Reusing a valid coarse shade field can lower steady JS work during surface driving and while parked. Reuse without a meaningful validity key can leave a visible stale shadow or make shade jump when an old field is replaced.
- **Proposed fix:** Cache the field by stable body/weather identity plus quantized sun direction, weather/cloud epoch, and a coarse camera tile or projected cloud-field footprint. Reuse only while the camera remains within a documented displacement threshold and the cloud state remains within the temporal threshold. Refresh the nearest/most visible region first and blend a refreshed field over a short bounded interval if necessary to avoid a hard pop. Reuse typed output storage. Prefer reusing the existing card shade texture when it is valid; don’t add a processor readback to populate the cache. Instrument hit, miss, refresh and invalidation reasons.
- **Trade-offs:** A coarser cache can lag moving shadows; finer cells increase memory and misses. Sun movement and weather updates need a stable invalidation rule, not an arbitrary frame count.
- **Risk check:** Retro look: test stationary and moving clouds against fixed screenshots and time-lapse; avoid persistent stale shapes. Card-first: no new presentation pass or readback. Determinism: cache is an optimization only and recomputes from deterministic world/weather inputs. Controller-first input: none. Processor fallback: test the CPU shade path separately and record whether its work is avoided.
- **How to verify:** Add focused tests for stable-key hits and each invalidation input. Run the same RTX golden steps and compare shade images over at least one full cloud drift interval. Require no visible discontinuity, stable results across repeated seeded runs, lower JS time, and zero GPU readbacks/syncs.
- **Confidence:** Medium.

## Things checked and found fine

The existing work already reuses a parked sky, holds most ground ring records while the eye is nearly still, keeps detail cells in a window, and reduces far-sea updates. These should remain intact. The profiler notes also identify the aft camera and dynamic detail as follow-on candidates if the three requested work items do not meet the target; no conclusion about those costs should be made without the owner-card profile.

## Review questions for Claude

1. Can the gradient be incorporated into the current card frame without changing the render path’s single-frame and zero-readback guarantees?
2. Which stable ground cell/ring identifiers and terrain-version fields should define record-cache keys?
3. What temporal and spatial tolerances preserve cloud-shadow motion while allowing measurable cache hits?
4. Can the golden-run harness expose a concise, comparable JS-only under-8-ms report for the owner’s RTX steps?
