# Continuum travel state contract: Codex review, 2026-12-21

- **Reviewer:** Codex (GPT-6)
- **Date:** 2026-12-21 (14:46 CST, Texas)
- **Commit inspected:** `23f91bf1d090d9537eb63a0f8286d2a10d4afd57`, `origin/main` (`git rev-parse origin/main`)
- **Scope:** State and persistence contract for seamless system jumps in Continuum, based on `docs/TODO.md`, `src/ui/pilot.js`, `src/flight/craft.js`, `src/flight/savegame.js`, and `src/flight/world-prep.js`. No code or test changes.
- **How it was checked:** Read current jump/arrival/save/preparation flow and Claude’s adopted follow-up decisions. No tests or runtime measurements were performed.

## Summary

Continuum should have one authoritative live system at all times and one ephemeral destination scene under preparation. The current `arrive(dest)` constructs a full new scene and mutates the live session at jump completion; the contract moves scene preparation into budgeted `prepTick` slices behind the visible hyperspace trip and makes `arrive()` the only atomic commit point. Persist the normal session with exactly one `systemId` plus a compact, versioned jump record; on reload, restore the source system and resume the jump rather than resolving directly into the destination. If the destination is late or preparation fails, remain in the tunnel and retry or offer an explicit safe abort; never synchronously finish expensive preparation on arrival.

## Findings

### P1-1. Define a single-live-system invariant and transient destination state

- **Where:** `src/ui/pilot.js` `session`, `step()`, `arrive(dest)` and `saveGame()`; `src/flight/savegame.js` session packing/unpacking; `src/flight/world-prep.js` `prepTick()`.
- **What:** There is a clear contract to preserve before adding a second scene: `session.systemId` and `session.scene.sys.id` must identify the same live system. The destination may be prepared concurrently but must not become a second live session or be serialized as a competing current system.
- **Why it matters:** Existing arrival code uses `session.scene` as the source for origin position, scene time and weather, then overwrites live state at arrival. A parallel transition needs a strict commit boundary to avoid mixed source/destination physics, duplicate route progression or saves that cannot be restored.
- **Proposed fix:** Define the runtime shape:

  ```js
  session = {
    systemId, scene, ship, sky, /* existing live fields */
    jump: null | {
      version: 1, fromSystemId, toSystemId, phase,
      phaseTime, elapsed, duration, startedAt, seed,
      destinationStatus, errorCode
    },
    destination: null | { systemId, scene, prep }
  };
  ```

  `jump` is the travel state; `destination` is ephemeral and never serialized as a live second system. During transit, the source `session.scene` remains authoritative for the existing live state and `session.systemId === session.scene.sys.id === jump.fromSystemId`. The destination scene is read-only staging state used by transition presentation and preparation. It may have its own map/texture/ring jobs, but no independent ship, mission, route or save state. At commit, `arrive()` swaps `scene`, `sky`, `systemId`, target and system-local collections together. Clear `destination` and `jump` in the same operation. If the destination equals the current system or a jump token has already been committed, reject it as stale/idempotent.
- **Trade-offs:** A second scene costs memory during transit. Bound it to one destination, release preparation resources on cancellation, and avoid retaining the old scene past the arrival blend unless the visual needs it.
- **Risk check:** Retro look: transition presentation can evolve, but all in-system raster passes remain unchanged. Card-first: continue one presented GPU frame; stage preparation must not cause readbacks. Determinism: both scenes are derived from the saved galaxy seed and stable destination ID. Controller-first input: existing jump/cancel mapping stays the same. Processor fallback: `prepTick` remains budgeted and no synchronous settle occurs in transit.
- **How to verify:** Add invariant tests over each jump phase and after restore: exactly one live `systemId`, `session.scene.sys.id` matches it, and a destination record cannot alter live ship/mission state. Repeated arrival calls for the same token commit route/jump counters exactly once.
- **Confidence:** High.

### P1-2. Use a versioned persisted jump record that resumes in the tunnel

- **Where:** `src/ui/pilot.js` `saveGame()`, `restore(o)`, `start()` and jump step; `src/flight/savegame.js` pack/unpack; `src/flight/craft.js` jump charge and `HYPER_S` transition.
- **What:** A save taken mid-jump must resume the jump with its destination and elapsed progress. Persisting only `systemId = destination` would reload straight into arrival; persisting both as two peer current IDs would violate the single-system rule.
- **Why it matters:** The current save is created from `packSession(session, ...)` and saves through the game’s existing flight slot. It already serializes craft flight state, including a hyperjump. Continuum must extend that save without turning an in-progress transition into a completed arrival or resetting the jump timer.
- **Proposed fix:** Keep the saved live `systemId` at the source until `arrive()` commits. Extend the packed session with an optional `jump` value (versioned, JSON-safe and validated) containing `fromSystemId`, `toSystemId`, phase, `phaseTime`, elapsed/duration and the destination’s deterministic seed inputs. Do not serialize generator objects, textures, typed buffers or the destination scene. On load, validate that `jump.fromSystemId === systemId`; rebuild the source scene and ship with the existing unpack path, reconstruct the destination from the saved seed/destination ID, and recreate its prep jobs. Recompute progress from bounded elapsed simulation time rather than trusting wall-clock time across suspension. Unknown jump versions should safely fall back to the existing hyperjump restore behavior or an explicit recoverable notice, never silently place the player in the destination.
- **Data rules:** The saved `systemId` is the only persisted current-system ID. `toSystemId` is a target inside the jump record. A completed jump is saved only after the atomic arrival commit, with `jump: null` and the destination as `systemId`. Keep the currently chosen route and arrival target in their existing authoritative fields; never copy them into both `session` and `jump` as separately mutable values.
- **Trade-offs:** Saves gain a schema field and validation path. Destination prep is restarted after reload, which can extend transit on slow devices, but avoids persisting large or nondeterministic caches.
- **Risk check:** Retro look: restoration should render the same transition phase from the same saved elapsed time and seed. Card-first: no card data in saves. Determinism: seed and IDs reconstruct the same scene; elapsed time is clamped. Controller-first input: save/resume does not require a new binding. Processor fallback: slow devices stay in the existing preparation path.
- **How to verify:** Add migration/round-trip tests for no jump, charging, mid-transit, destination-ready wait, completed transition and malformed/unknown versions. Save and reload at multiple progress points; assert same source ID and phase, then exactly one destination arrival. Check existing flight save/export/import tests.
- **Confidence:** High.

### P1-3. Make the jump timeline explicit and prep work budgeted

- **Where:** `src/flight/craft.js` (`JUMP_CHARGE_S = 6`, `HYPER_S = 10`); `src/ui/pilot.js` jump state/arrival; `src/flight/world-prep.js` `PREP` budget and `prepTick(scene, camP, dt, opts)`.
- **What:** The visible jump and destination preparation need independent but coordinated clocks. Current code charges for six seconds, then holds hyperspace for ten seconds before `arrive()`. That gives a clear 16-second minimum window to prepare the next system, but the preparation must not depend on reaching 100% exactly at a hard arrival frame.
- **Why it matters:** New systems’ plate terrain, cube faces, drainage, maps, textures, sea and ground resources have generator-based jobs with an existing 1.5 ms default frame budget and a near-ground multiplier. Destination preparation can use this existing cooperative scheduler rather than an unbudgeted `systemScene()` finishing work on the critical arrival frame.
- **Proposed fix:** Keep the existing sequence and times initially: `charging` (6 s, alignment can cancel as today) → `hyper`/tunnel (10 s minimum) → `arrive-ready` blend. At hyper start, create one destination staging scene from the deterministic seed/system ID. Each frame call `prepTick(destination.scene, transitCameraPoint, dt, { targetId: destinationPrimaryTarget, budgetMs: 1.5 })`, using the same existing generator/cache path; never pass the live ship’s source camera as if it were in the destination. Mark readiness by explicit required resource set, not merely an empty global job queue. Define minimum ready for safe arrival: system bodies/station metadata, required coarse world textures, the star/primary target and any world assets needed by the first view. Continue optional hi maps and distant content after arrival. If the minimum set is not ready at the end of 10 s, remain in the tunnel with bounded progress feedback and keep budgeting work; reveal the destination only after ready. Do not call `settleWorld()` as a shortcut because it completes jobs synchronously.
- **Timeline data:** `phase` transitions monotonically `charging → tunnel → waiting-ready (only when prep misses the target time) → arriving → live`. Keep `phaseTime` and `elapsed` simulation seconds; the visual interpolation can be a normalized curve for source/destination star field and drive streaks. It must be derived from this explicit phase, not from renderer time or wall clock. Clamp `dt` on tab resume so a background pause cannot skip all phases or arrive before prep.
- **Trade-offs:** A slow machine can extend the tunnel beyond ten seconds. That is preferable to a frame hitch or showing incomplete terrain; give the player a clear “charting destination”/progress cue and keep the trip feeling continuous. More staged objects consume memory while the trip is active.
- **Risk check:** Retro look: keep the 320×180 presentation and existing star palette; transition interpolation can be tuned separately. Card-first: destination build is JS prep, but actual frame drawing remains a single GPU picture and no CPU readbacks. Determinism: simulation-based timeline and fixed system identity/seed; do not use wall-time-only timing. Controller-first input: cancellation/interaction semantics stay as currently defined. Processor fallback: per-frame prep stays within the existing budget; measure worst `prepTick.ms` and maintain its current budget contract.
- **How to verify:** Test prep jobs interleaved with a simulated jump at normal and slow budgets, including hidden-tab `dt` spikes. Assert no `arrive()` before the required readiness set, no > configured prep slice on normal frames, and no synchronous completion path. On the owner’s RTX, profile transition and first destination frames; report `prepTick.ms` max/p95 and frame times. Verify no readbacks or extra GPU frame.
- **Confidence:** Medium.

### P1-4. Make arrival an atomic, idempotent scene swap with explicit failure recovery

- **Where:** `src/ui/pilot.js` `arrive(dest)`; `src/flight/savegame.js`; route and visited bookkeeping in the pilot.
- **What:** Current `arrive()` constructs a scene, places the ship, mutates many session fields, updates route/profile data, messages and saves. For Continuum this must behave as one logical transaction, so observers never see a source scene with destination fields or the reverse.
- **Why it matters:** Any exception or repeated event partway through the current mutation sequence can leave inconsistent `session.scene`, `systemId`, ship frame or route/save state. A ready staged scene makes it possible to calculate a full arrival result before changing the live session.
- **Proposed fix:** Build an immutable `arrivalPlan` before commit from the staged destination and the old system position. Validate destination ID, scene identity, arrival transform, station/target selection, route action and jump token. Then perform one synchronous commit at the simulation tick boundary: apply the ship placement and destination session fields, set the single `systemId`, increment jump/visited exactly once, consume the matching arrival target/route state, clear transition/staging references, issue arrival messages and save. Guard with `jumpToken`/`committedToken` so duplicate callbacks are no-ops. If plan construction or readiness fails, leave source state and jump record intact; expose an error, retry preparation, and permit a safe abort before commit. Do not mutate the ship before plan validation. A save triggered during commit must observe either the complete pre-arrival jump state or complete post-arrival live state, never an intermediate combination.
- **Slow-load policy:** If prep is merely slow, stay in the tunnel and report status. If it fails, retain the source scene and serialized jump, allow bounded retries, then present an explicit retry/abort choice. Abort restores the source ship to its saved pre-jump safe state and refunds only if the current jump code has not already consumed fuel; define this against the existing charge-start point and test it. Never “solve” failure by switching system ID while leaving the scene behind.
- **Trade-offs:** A transaction plan duplicates some current arrival calculations and requires rollback decisions for fuel and jump charge. Document which values are consumed at jump start and which at commit; do not improvise refunds during implementation.
- **Risk check:** Retro look: preserve arrival side/orientation and flash/shake. Card-first: swap only session/scene references; first GPU picture after swap remains the normal one. Determinism: plan derives only from seed, destination ID and saved jump state; token prevents duplicate side effects. Controller-first input: a retry/abort uses existing menu input conventions and remains fully navigable by pad. Processor fallback: no expensive synchronous preparation at commit.
- **How to verify:** Fault-inject scene construction and prep failures before commit; assert all source state remains valid and save round-trips. Call commit twice and assert one fuel consumption, one jump counter increment, one visited update and one route advance. Run existing jump/route/save tests, the complete golden run, and a specific mid-jump save/reload scenario.
- **Confidence:** Medium.

## Things checked and found fine

`world-prep.js` already has generator-based work, an explicit budget, a target-first priority and a near-ground multiplier. `craft.js` already distinguishes six-second jump charging from the ten-second hyperspace segment. The proposal reuses those systems and preserves a single in-game save system identifier.

## Review questions for Claude

1. What exact destination assets must be ready for the first arrival frame, and which may continue preparing after the swap?
2. Should a slow destination extend the tunnel indefinitely with retry/abort, or use a documented maximum wait before offering abort?
3. Where does the current jump consume fuel relative to the six-second charge, and what is the intended refund rule if destination construction fails?
4. Which existing save schema/version helper should own the optional jump record and its validation?
