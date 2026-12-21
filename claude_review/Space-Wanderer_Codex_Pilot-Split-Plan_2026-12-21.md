# Pilot module split plan: Codex review, 2026-12-21

- **Reviewer:** Codex (GPT-6)
- **Date:** 2026-12-21 (14:46 CST, Texas)
- **Commit inspected:** `23f91bf1d090d9537eb63a0f8286d2a10d4afd57`, `origin/main` (`git rev-parse origin/main`)
- **Scope:** Incremental extraction plan for the 6,966-line closure in `src/ui/pilot.js`, prioritizing HUD option building/prompts, jump arrival, the role panel, maps and waypoints. Read the current pilot, existing extracted pilot modules, `docs/golden/README.md`, and the Claude follow-up decisions. No code or test changes.
- **How it was checked:** Source and review-decision reading only. No tests or golden run were executed.

## Summary

Split `pilot.js` one subsystem at a time, keeping it as the composition root while moving cohesive logic into modules with explicit inputs and narrow effects. The adopted order begins with the HUD option builder and prompts, then jump arrival, role panel, maps and waypoints. Preserve each subsystem’s existing state shape and call order on its first extraction; do not combine extraction with behavior changes or a broad rename. After every step run the relevant unit tests and the full browser golden run, including the station end (undock, approach, request docking and dock join) as Claude’s follow-up specifies. Make each migration small enough to revert on its own if the golden behavior changes.

## Findings

### P1-1. Extract the HUD option builder and prompt selection first

- **Where:** `src/ui/pilot.js` HUD option construction and draw call around `hudOpts()`/`drawHudAny()` (around lines 4,300–4,600 and 6,200–6,250 at the inspected commit); HUD and prompt dependencies imported at the top of the file.
- **What:** Separate presentation-data assembly from drawing. First extract a pure HUD option builder, then a prompt resolver/formatter that returns the same selected prompt text, priority and timing for each current state.
- **Why it matters:** HUD data is assembled from many systems and is a useful first boundary: it can receive an immutable frame snapshot and return display options without owning flight state or save behavior. Prompts can later be tested against mode and control combinations without booting the whole pilot.
- **Proposed fix:** Add `src/ui/pilot-hud-options.js` for pure option construction and `src/ui/pilot-prompts.js` for prompt priority/format rules. Pass an explicit frame context (`craft`, `session`, active panel kind, input summary, `now`, and localized/text constants where currently used) and return plain values. In `pilot.js`, preserve existing call order and pass the same references/values. Neither module owns game state; the composition root owns source state and effects. Keep the HUD renderer and draw calls unchanged in this step.
- **Trade-offs:** A context object can become a disguised copy of the closure. Keep the fields minimal and split the snapshot by actual responsibility. Avoid modules importing back into `pilot.js`.
- **Risk check:** Retro look: the renderer, raster scale and option values remain unchanged. Card-first: no rendering path changes. Determinism: pure derived data gives identical values for the same snapshot. Controller-first input: include the same resolved input state; do not reread devices. Processor fallback: none.
- **How to verify:** Unit tests compare option-builder and prompt outputs for existing modes, panel states, control hints and timed prompts. Capture the same golden screenshots and run the full golden slice; no screenshot differences beyond established rendering noise, no state/assertion differences.
- **Confidence:** Medium.

### P1-2. Extract jump arrival while keeping the scene swap owned by the pilot

- **Where:** `src/ui/pilot.js` `arrive(dest)` and `placeArrival(scene, sh, back)` (around lines 2,609–2,660), plus the existing `step()` hyperspace completion path (around line 2,778). Relevant flight/save behavior is in `src/flight/craft.js` and `src/flight/savegame.js`.
- **What:** Move arrival placement and arrival-state derivation behind a small module boundary before the later Continuum work.
- **Why it matters:** Claude explicitly orders the pilot split before the Continuum contract. A pure arrival plan reduces the large closure’s coupling and gives the future transition system a testable place to prepare the destination without prematurely changing behavior.
- **Proposed fix:** Add `src/ui/pilot-arrival.js` with pure helpers that accept `oldSystemPos`, destination system data, ship snapshot, route/arrival target data and scene metadata. Return a plan containing arrival position/orientation, initial target and the session fields that reset. Keep scene construction, `session` assignment, profile mutation, messages and `save()` in the pilot adapter for the initial extraction. In a follow-up, move only the atomic apply step behind an explicit `arrive(plan)` façade. Preserve exact ordering: calculate old position, create destination scene, place arrival, assign session state, update jump/visited/route state, message and save.
- **State ownership:** The helper owns no mutable state or timers. `pilot.js` continues owning live `session`, `profile`, current `ship`, route progression, effects, audio/messages and storage. A later Continuum director can own ephemeral prep lifecycle, but not a second saved live session.
- **Trade-offs:** A plan object is extra allocation and can be overdesigned. Keep it small and avoid duplicating the route/target rules.
- **Risk check:** Retro look: preserve `placeArrival()` vectors and current arrival flash/shake. Card-first: no renderer change. Determinism: same system positions and inputs produce the same arrival transform. Controller-first input: no input behavior change. Processor fallback: none.
- **How to verify:** Add pure tests for destination orientation and the presence/absence of station/world targets; run current save, jump, route and arrival tests plus the browser golden run. Add a deterministic golden checkpoint immediately after arrival; assert system ID, ship mode, target, route progression, jump counter and visited map.
- **Confidence:** Medium.

### P1-3. Extract the role panel with UI state isolated from gameplay state

- **Where:** `src/ui/pilot.js` role input around line 6,435 and role-panel draw/input branches around lines 4,884 and 5,632; role data and fitting effects in the relevant `src/flight/` modules.
- **What:** Move role panel navigation, selected tab/row, labels and drawing into a module while leaving purchases, fittings, crew changes and persistence as explicit commands.
- **Why it matters:** Panel UI is a coherent subsystem, but currently reaches across profile, ship and session state. An explicit boundary makes it possible to test keyboard/controller navigation without allowing a view module to mutate or save the game invisibly.
- **Proposed fix:** Add `src/ui/pilot-role-panel.js` with `createRolePanelState()`, `stepRolePanel(state, input, viewModel)` and `drawRolePanel(ctx, state, viewModel)`. The module owns only transient UI state: tab, selected row, scroll and any panel-local prompt. It receives a view model of available roles/loadout/crew and returns commands such as `fitSlot`, `buyModule`, `setCrewRole`, `close`, or `say`. The pilot validates and performs commands, updates profile/session, plays sound and saves. Keep the existing `panel` object adapter during migration so other panel logic still sees its current shape.
- **Trade-offs:** Returning commands adds plumbing and can create one-frame UI latency if the adapter is deferred. Apply commands in the current input tick and keep the existing action order.
- **Risk check:** Retro look: preserve coordinates and drawing routines byte-for-byte first. Card-first: no frame path change. Determinism: commands are applied in the original order. Controller-first input: test every row/tab path with `ctap`/navigation and keyboard. Processor fallback: none.
- **How to verify:** Panel-state tests cover wrap/limits, available and unavailable roles, tab changes, cancel and command ordering. Golden checkpoints at role panel open, fitted kit and close; the station/rover golden flow continues to pass.
- **Confidence:** Medium.

### P1-4. Extract maps and waypoints as separate UI modules, in small slices

- **Where:** `src/ui/pilot.js` surface-waypoint block around lines 1,227–1,355; map state and interaction blocks around lines 2,135–2,620; map drawing/call sites around lines 4,900–5,600 and `mapStepClose()` around line 2,767. Pure data helpers already live in `src/flight/waypoint.js`, `src/flight/sysmap.js`, `src/flight/mapmode.js`, and related modules.
- **What:** Start with waypoint panel/hold interactions, then system-map UI state, then galaxy-map search/pick/hold/camera UI. Keep their existing pure domain modules as the source of truth.
- **Why it matters:** Map and waypoint behaviors combine a lot of transient cursor state, input holds and navigation, while saves/marks themselves are persisted elsewhere. Separating these responsibilities prevents accidental duplication of the authoritative waypoint records.
- **Proposed fix:** Add `src/ui/pilot-waypoints.js` first, owning only transient waypoint panel state (`sel`, `wpHold`, entry text/edit mode) and returning commands to call `placeMark`, `removeMark`, `setTarget`, message and save. Next add `src/ui/pilot-system-map.js` for camera/focus/cursor/hold/search presentation state, using existing `sysmap.js`/`mapmode.js` helpers. Then add `src/ui/pilot-galaxy-map.js` for galaxy camera, search keyboard, pick and route-plot intents, delegating route and map math to the existing flight modules. Pass `session.scene`, active target and profile data as read-only view inputs; expose route/mark/save effects as command callbacks or returned intent records. Preserve modal input precedence and one-frame update order.
- **State ownership:** New UI modules own transient panel/camera/hold/search state only. `session` owns active system/target; `profile` owns visited/bookmark state; `wpMarks()` and waypoint helpers remain authoritative for marks; route helpers own route data; `pilot.js` owns save and side effects.
- **Trade-offs:** Maps are tightly coupled to `panel` and cursor state. A staged adapter may temporarily mirror the old shape, but avoid two sources of truth; add assertions in development if both representations exist.
- **Risk check:** Retro look: preserve raster coordinates, map layers and cursor smoothing. Card-first: map draw flow remains the existing renderer. Determinism: stable map and mark ordering. Controller-first input: explicitly test stick, button hold/release, repeat, back and keyboard parity. Processor fallback: no impact.
- **How to verify:** Add tests for state transitions and command sequences; retain existing route/map/waypoint tests. Capture golden screenshots for system map, galaxy map and waypoint entry, then run the whole browser golden, including station end and rover drive. Each extraction must pass before the next begins.
- **Confidence:** Medium.

## Migration order and guardrails

1. Record a clean baseline from `node --test --test-concurrency=2 tests/*.test.mjs` and the full `node tools/golden-run.mjs --realgpu --renderer gpu --shots` run when the owner’s card is available. Keep commit, browser, resolution, scene seed and screenshots with the baseline.
2. Extract the HUD option builder, then prompts. Keep the same call and side-effect timing.
3. Extract pure jump arrival planning; only after its golden checkpoint is stable, introduce an apply façade that Continuum can later call.
4. Extract role-panel transient state and command dispatch.
5. Extract waypoint UI, system-map UI and galaxy-map UI as separate changes. Do not combine them into one large move.
6. At each step run the relevant test files, the full Node test suite, and the full golden slice, including undock/approach/request docking/dock join. Compare screenshots and state assertions; check save/export/restore, keyboard and controller paths.

A step is accepted only if the tests and golden assertions pass, seeded state and saves remain equivalent, screenshots stay within the agreed pixel tolerance, and there are no new console errors. Do not fold behavior fixes into a move-only extraction; land those separately with their own tests and expected golden changes.

## Things checked and found fine

`pilot-rover.js`, `pilot-race.js`, and `pilot-racinghub.js` already demonstrate that selected groups of pilot operations can be moved behind narrow factories. Existing domain modules hold waypoint, map, route and save helpers; preserve those boundaries rather than copying their logic into UI modules.

## Review questions for Claude

1. Which existing test files already cover each proposed UI subsystem, and which focused tests should be added before extraction?
2. What screenshot comparison tolerance is currently accepted for the owner’s real-GPU golden run?
3. Should jump-arrival planning include all route/target resolution, or should that remain exclusively in the pilot adapter until Continuum lands?
4. Can the full golden run reliably include the station end now, or is its requested undock/approach/dock coverage still pending?
