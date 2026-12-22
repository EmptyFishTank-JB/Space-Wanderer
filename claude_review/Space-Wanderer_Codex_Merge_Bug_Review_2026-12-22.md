# Recent merges: Codex bug review, 2026-12-22

- **Reviewer:** Codex (GPT-6)
- **Date:** 2026-12-22
- **Commit inspected:** `c9284c523cf055ec88a86f23473c20e077d95039`
- **Scope:** Beetle six-wheel ride, GPU checks and card picture, post-processing readbacks, golden-run waypoint input, pilot mode state, and unified terrain contract. Lower-priority HUD-grid overlap was not checked.
- **How it was checked:** Read the exact commit’s source and tests; started `node --test --test-concurrency=2 tests/*.test.mjs` from the exact commit snapshot. Many tests, including the Beetle ride tests, reported passing, but the full suite was still running at handoff, so no final suite status is claimed. No hardware GPU or live SwiftShader golden run was available in this review.

## Summary

The six-wheel spring integrator and fresh deploy state look sound in the code and the ride tests, but the known kneel issue is real: kneel is added to suspension travel in the model transform after the travel has already been clamped. The waypoint tap is classified by game-clock duration (`TAP_S = 0.35 s`), so the 90 ms golden-run press is valid in principle; the script still needs to record the actual press-to-release and panel state to distinguish input delivery from slow-frame timing under SwiftShader. The logged `readPixels:2` is the two-attachment GPU-frame readback in `cpuSync`; the tail can require it when GPU post effects, air layers, or overlay limits force processor composition, so the count alone does not identify a defect or prove the card-first contract was violated for an eligible frame. Terrain sampling and ride contacts share relief inputs, but the reviewed tests do not establish rendered-versus-driven parity for rock facets at cube seams and poles.

## Findings

### P1-1. Kneel pushes wheel rigs beyond their travel clamp

- **Where:** `src/vehicles/trailglass.js:207-213`; `src/flight/roverbody.js:14-18`; `src/flight/beetle-ride.js:113-115`
- **What:** The ride clamps each wheel’s `R.travel` against droop and bump. `btOf` passes that travel to the model, but `rigOf` computes the wheel station displacement as `st.travel[i] + st.drop`. With full kneel, the extra 0.25 m is added after the travel clamp. On an already compressed wheel, this can exceed the modeled travel range and misplace the wheel/arms relative to the contact plane. The code comment at `trailglass.js:182` confirms the intended “each station's travel is that much more” behavior, but no shared clamp is applied at the model boundary.
- **Why it matters:** On uneven ground or a slope, visible wheel contact and suspension geometry can diverge while boarding or exiting. This affects the rover’s ground-contact read, which is central to the new ride.
- **Proposed fix:** Incorporate kneel into the stance target before solving/clamping, or clamp the final station displacement to that station’s mechanical limits. Prefer a solver result that retains both `wheelTravel` and the kneel offset and guarantees the combined displacement is reachable; avoid silently clamping only the rendered wheel if the physics still assumes another position.
- **Trade-offs:** Clamping can reduce the requested body drop on extreme terrain. A joint solver is more involved but keeps model and ride contact consistent.
- **Risk check:** Retro look: no change to raster style; geometry may move slightly. Card-first rule: no GPU/readback effect. Determinism: deterministic arithmetic only. Controller-first input: no input change. Processor fallback: no effect.
- **How to verify:** Add sloped and one-wheel-over-rock tests that sweep kneel from 0 to 1 and assert every combined station displacement stays within its modeled travel and the wheel contact remains within tolerance. Run the rover golden route and inspect the boarding pose.
- **Confidence:** high

### P1-2. The waypoint golden step does not expose whether a tap was observed

- **Where:** `tools/golden-run.mjs:279-282`; `src/ui/pilot.js:1300-1326`; `src/ui/pilot.js:2514-2515`
- **What:** The game starts the waypoint hold on key-down, checks `keys.has('g')` each update, and opens the entry panel on release only if elapsed game time is below `TAP_S` (0.35 s). The script sends down, sleeps 90 ms, and sends up, then waits for `panel.wp`. That is a short tap under the game’s threshold, but the test records neither observed down/up nor the hold’s elapsed duration. If the event is missed or delayed by browser automation under SwiftShader, the failure is indistinguishable from a game-side hold classification or an unmet map precondition.
- **Why it matters:** A false negative blocks the golden run at waypoint marking and makes the later rover route untestable. Raising the press duration could instead cause a real long-hold mark on slower runs.
- **Proposed fix:** Make the step assert that the world map is focused and markable immediately before input; log `wpHold.t0`, key state and panel transition around the tap. Ensure key-up runs in `finally`. If evidence shows automation timing is the cause, dispatch a tap through the same input abstraction with an explicit release and a duration safely below 350 ms, rather than adding an arbitrary long delay.
- **Trade-offs:** Extra test instrumentation and checks; avoid adding timing that masks a genuine UI regression.
- **Risk check:** Retro look: none. Card-first rule: none. Determinism: test only. Controller-first input: preserve the same tap semantics for pad and keyboard. Processor fallback: none.
- **How to verify:** Run `node tools/golden-run.mjs --step mark --keep-going` under SwiftShader and the owner’s RTX. The report should show focused map, delivered press and release, elapsed time under 350 ms, then `panel.wp` opened in both runs.
- **Confidence:** medium

### P1-3. Processor tail readbacks need a reason attached to each fallback sample

- **Where:** `src/flight/render-post.js:375-384`; `src/flight/render-post.js:1246-1260`; `src/flight/render-post.js:1264-1276`; `src/render/gpu/frame.js:241-265`
- **What:** `readPixels:2` corresponds to `GpuFrame.toCpu` reading the color and depth attachments once. The post tail intentionally calls `cpuSync('tail')` when `tailOnCard_ok` returns false; fog/DOF without a usable GPU depth snapshot can also call `cpuSync('haze')`. Other earlier CPU-only passes can likewise sync. This is a legitimate fallback path, but the brief’s aggregate `fallbacks {"readPixels:2":16}` does not say which reason fired or whether a processor-only effect was active. It therefore cannot establish whether the 16 frames were expected fallback frames or an avoidable rover-path fallback.
- **Why it matters:** Every such sync copies a full GPU frame back to CPU and can cost a substantial part of the frame near the ground. Without per-reason data, a recurring fallback can be hidden behind a count and regressions are hard to isolate.
- **Proposed fix:** Include `stats.gpuFrame.syncs` (already collected by `cpuSync`) alongside readback counts in the golden drive report, grouped by reason and frame. Then check the 16 frames against the active post settings and render options. If they are `tail` due to one unsupported post option, either use the card path when parity permits or explicitly mark those frames as an accepted processor fallback; do not remove the fallback without a parity check.
- **Trade-offs:** Small reporting change; retaining processor fallback may keep readbacks for scenes that need unsupported effects.
- **Risk check:** Retro look: preserve the processor path’s output and compare 320 x 180 captures. Card-first rule: use per-frame `tail` and readback counts to verify one GPU frame and zero readbacks on eligible frames. Determinism: diagnostic only. Controller-first input: none. Processor fallback: preserve it and report when selected.
- **How to verify:** Run the same `drive-back` golden step with post effects recorded, and confirm each readback is paired with a named sync reason. Eligible frames should show `tail: true`, zero readbacks and no CPU sync; fallback frames should name the cause and match processor output.
- **Confidence:** high

### P2-1. Terrain seam agreement is not covered by the ride tests

- **Where:** `src/flight/craft.js:1420-1430`; `src/flight/terrain-sample.js` (height/normal sampling); `src/flight/terrain-sync.js`; `tests/beetle-ride.test.mjs`
- **What:** The rover supplies six heights by sampling `relief()` at each wheel and adds `rockRide`’s per-wheel elevation; the same sampled ground normal is used to orient the contact frame. The ride tests exercise fitted planes and suspension, but they do not compare those six contacts against the rendered terrain at a cube-face edge or pole with terrain v2 enabled. I found no direct evidence of a mismatch in this review.
- **Why it matters:** A sampling/render disagreement could make the wheels float, clip, or react to a seam even while the solver tests pass.
- **Proposed fix:** Add a parity test or diagnostic fixture that samples v1 and v2 at wheel-sized offsets across each face seam and around both poles, including rock facets. Compare height and normal against the terrain renderer’s reference contract with explicit tolerances.
- **Trade-offs:** More test coverage and fixture setup; tolerance must allow the intended low-resolution pixel look while catching actual contact discontinuities.
- **Risk check:** Retro look: test only; do not smooth away intentional low-resolution facets. Card-first rule: CPU/reference test only. Determinism: seeded fixtures. Controller-first input: none. Processor fallback: none.
- **How to verify:** Run the terrain parity test under both default v1 and `?terrain=unified`; report max height and normal-angle deltas at seam/pole samples, including rock-on-ground cases.
- **Confidence:** medium

## Things checked and found fine

- `beetle-ride.js` caps `dt` at 0.1 s and integrates in substeps no larger than 1/240 s. It resets to rest when first set or after a large ground-height teleport. The ride suite passed its substep stability, long-frame, parking and slope checks in the run observed so far.
- `placeOnGround` clears the ride state. The rover is constructed afresh on deployment and stowed by removing the rover craft, so old spring state is not carried into the next deployment.
- The six wheel contact heights add the `rockRide` elevation once, and its `G` value is passed separately for airborne behavior. No remaining `rockTilt` caller was found.
- The GL checker’s per-owner/per-key counts naturally start over with new pass objects; a lost context is reported immediately by `isContextLost()`. The deliberate limitation is that an error which appears only after the first eight successful checks for a stable pass/key can go unseen unless `?glcheck=1` is used. I found no evidence in this review that the settings changes create a fresh key or owner.
- `card-picture.js` invalidates the card picture on canvas draws and dimension changes and checks generation, dimensions, and texture identity before reuse.

## Review questions for Claude

1. Can the kneel offset be incorporated into the ride/stance solve so that displayed wheel travel and the model’s mechanical limits agree on slopes?
2. Can the golden report capture the waypoint hold duration and each `cpuSync` reason so the SwiftShader failure and the 16 readbacks can be diagnosed from one run?
3. Can terrain v1/v2 rendered-versus-sampled contact parity be tested at cube seams and poles, including rock contacts?
