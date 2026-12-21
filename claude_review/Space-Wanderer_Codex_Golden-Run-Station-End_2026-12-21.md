# Golden run station end: Codex review, 2026-12-21

- **Reviewer:** Codex (GPT-6)
- **Date:** 2026-12-21 (3:15 PM CST, Texas)
- **Commit inspected:** fad77948345a56cedb327a8e3318ea2c0d2de2d6 (`origin/main`, from `git rev-parse origin/main`)
- **Scope:** Specification for adding undock, station approach, docking request, and dock coverage to `tools/golden-run.mjs`, `tools/golden-steps.mjs`, and `docs/golden/README.md`, before later `pilot.js` extraction steps. No code was changed or run.
- **How it was checked:** Read-only review of the golden runner, its pure step/stat helpers, current golden documentation, and Claude’s answer that station-end coverage is pending and should be a separate job before later split steps.

## Summary

The existing golden run is a deterministic flight-to-rover-to-liftoff route, with step-local assertions and frame statistics, but it has no station loop at its end. Claude’s answer specifies station end as a separate job before later `pilot.js` split work. Add a distinct station scenario with its own known docked starting fixture and a four-step undock/approach/request/dock chain, while preserving the existing rover scenario. Assertions should cover both game-state transitions and frame costs, with the same 320×180 screenshot comparison rule used for the pilot split.

## Findings

### P1-1. Add a deterministic four-step station loop as a separate golden job

- **Where:** `tools/golden-run.mjs` (runner and step bodies); `tools/golden-steps.mjs` (step list and frame statistics); `docs/golden/README.md`; `tests/golden-steps.test.mjs`.
- **What:** The current sequence covers flight, landing, rover deployment/driving/stowing, and liftoff, but there are no station steps. Adding these states to the rover chain would entangle unrelated setup and make failures hard to isolate.
- **Why it matters:** Claude explicitly says station end is pending and should be added as its own job before later `pilot.js` split stages. Without it, extraction can preserve the ground loop but still break routine station departure/arrival.
- **Proposed fix:** Add a station job with `station-undock → station-approach → station-request-docking → station-dock`. Its fixture begins at a seeded known station pad/berth in a docked state; it should not teleport between steps. Every movement after fixture creation uses the same in-game control and physics path as normal play. Keep the existing rover job intact. Expose `--job station` (or an equivalent documented selector) alongside default/all and allow `--step station-dock` to run prerequisites unrecorded as current step semantics do. Persist run metadata identifying the fixture, system/station/port, renderer, viewport, and seed.
- **Trade-offs:** A station fixture needs a stable, documented setup hook and might expose missing dev harness capabilities. It should not silently bypass docking physics after initial setup.
- **Risk check:** Retro look: capture at 320×180 and retain current pixel rendering. Card-first rule: measure the same one-frame path and assert no readbacks. Determinism: fixed seed, station, port, and starting pose. Controller-first input: the scenario must use the production control layer. Processor fallback: run both GPU and software renderers where the job supports them.
- **How to verify:** Extend `tests/golden-steps.test.mjs` to check step IDs/order and job dependencies. Run the station job on GPU and software, and verify the four steps complete from the seeded fixture with no hidden state placement between them.
- **Confidence:** High

### P1-2. Assert docking state and geometry at each transition

- **Where:** `tools/golden-run.mjs` step execution/assertions; `docs/golden/README.md`; relevant docking/flight state APIs in `src/flight/` (implementation remains Claude’s responsibility).
- **What:** A screenshot alone cannot show whether the player is actually undocked, inside approach range, has requested a valid port, or is docked at the intended berth.
- **Why it matters:** A false-positive step can let a `pilot.js` split appear successful while changing docking state transitions or port selection.
- **Proposed fix:** Add named assertions at each station step: undock reports free-flight state and clears active docked-port state; approach records distance/orientation to the expected port and remains outside docked state; docking request resolves to the fixture port and enters the expected docking/request state; dock reports docked state with matching station and port IDs and a valid final pose. On failure, dump the relevant state snapshot, requested/selected port, distance, alignment error, and last control inputs. Do not assert transient prose strings as the only signal. Document thresholds from the actual docking contract (or add explicit tolerances if none exist).
- **Trade-offs:** Exposing structured state to the test harness can widen the dev API. Keep it read-only and scoped to golden diagnostics.
- **Risk check:** Retro look: assertions do not alter rendering. Card-first rule: read state through existing dev hooks without GPU readback. Determinism: assert IDs and tolerances, not wall-clock timing. Controller-first input: exercise the same dock request route as a player. Processor fallback: identical assertions should work with either renderer.
- **How to verify:** Deliberately induce wrong-port, misaligned approach, and failed docking cases in focused tests, confirming the runner fails at the correct step and produces an actionable diagnostic. Verify successful docking from both renderers.
- **Confidence:** Medium

### P1-3. Report station-step frame time and compare behavior before/after pilot extraction

- **Where:** `tools/golden-run.mjs` and `tools/golden-steps.mjs` (`frameStats` already reports mean/median/p95/worst and threshold counts); `docs/golden/README.md`; `tests/golden-steps.test.mjs`.
- **What:** Frame timing is already gathered per step, but station work needs explicit high-level reporting and visual comparison so later extraction regressions are easy to spot.
- **Why it matters:** Docking may change camera, HUD, station scene, or UI layers. State assertions alone miss visible differences; average timing alone hides stalls.
- **Proposed fix:** Reuse current per-step frame stats and add station rows to `docs/golden/README.md`. For each step, report JS median, p95, max and frames over 8 ms (matching Claude’s adopted near-ground summary request), plus total frame median/p95/max and >16.7/>33 ms counts if already collected. Capture each step at 320×180 and retain baseline images/metadata. For pilot split comparison, compare each station screenshot pre/post extraction; flag when more than 0.1% of pixels differ by more than 16 channel levels for review. Keep those differences review flags, not automatic behavioral failures, until the owner approves a visual tolerance.
- **Trade-offs:** Screenshot diffs can flag intentional time-varying lighting or minor raster differences. Fix the seed/time snapshot and distinguish review warnings from hard assertions.
- **Risk check:** Retro look: compare at logical 320×180. Card-first rule: capture the presented frame via existing capture; do not add readbacks per subpass. Determinism: fixed seed and comparable simulation states. Controller-first input: no input changes. Processor fallback: publish renderer-specific numbers without comparing unlike renderer speeds as if equivalent.
- **How to verify:** Run the station job with `--shots --json` on GPU and software, ensure each station step produces the documented row and capture, and compare before/after pilot-split captures under the stated threshold. Include at least one owner RTX 3060 Ti run for real-card figures; identify SwiftShader separately.
- **Confidence:** High

### P2-1. Keep setup, job selection, and failure recovery explicit

- **Where:** `tools/golden-run.mjs` command help, fixture initialization, result JSON; `docs/golden/README.md`.
- **What:** The existing runner has options such as `--step`, `--shortcut`, `--profile`, and `--inspect`; a station job needs clear semantics so it does not accidentally run the whole rover route or report a shortcut run as a full golden.
- **Why it matters:** If setup and job selection are implicit, reviewers can misread coverage and benchmark numbers.
- **Proposed fix:** Document station job invocation and fixture limitations. Reject incompatible combinations such as station job plus rover-only shortcut. Include `job`, `fixtureVersion`, and `setupDuration` in JSON. On failure, stop later station steps by default while preserving prior results and captures; keep `--keep-going` behavior explicit. Make `--step` run only its prerequisite station steps unrecorded, as it does for the current chain.
- **Trade-offs:** More CLI options and JSON fields need maintenance. Reuse current conventions and add only fields needed to disambiguate runs.
- **Risk check:** Retro look: none. Card-first rule: no render changes. Determinism: version fixtures. Controller-first input: none. Processor fallback: keep renderer selection explicit.
- **How to verify:** Add CLI/step-helper tests for job selection, prerequisites, invalid combinations, and JSON metadata. Run one successful and one deliberately failed station job and verify stored results remain understandable.
- **Confidence:** Medium

## Things checked and found fine

- `tools/golden-run.mjs` already supports per-step checks, screenshots, JSON output, GPU/software selection, profiling, and inspection hooks.
- `tools/golden-steps.mjs` already contains reusable frame-stat and step-planning helpers; station timing should reuse them instead of adding an unrelated measurement format.

## Review questions for Claude

1. Which existing dev hook can initialize a deterministic docked station fixture without skipping any behavior under test after the first step?
2. Should the station job be included in the default full golden run, or selected explicitly with `--job station` to keep the current ground run duration stable?
3. Which structured docking state fields and pose tolerances are stable enough to assert, and should they be exposed through an existing dev snapshot or a new read-only diagnostic?
4. Should station capture diffs use the adopted 0.1% / 16-level review threshold as a warning only, or is there an existing golden image convention to follow?
5. Which station scenes should be covered first: a small outpost, a planetary concourse, or both?
