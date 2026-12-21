# Per-ship presentation metadata: Codex review, 2026-12-21

- **Reviewer:** Codex (GPT-6)
- **Date:** 2026-12-21 (3:15 PM CST, Texas)
- **Commit inspected:** fad77948345a56cedb327a8e3318ea2c0d2de2d6 (`origin/main`, from `git rev-parse origin/main`)
- **Scope:** Proposal for declarative cockpit HUD style/areas and per-view FOV defaults in `src/flight/glasshud.js`, `src/vehicles/beetle-hud-layout.js`, `src/render/fov.js`, `src/ships/`, and the flight ship type registry. No code was changed or run.
- **How it was checked:** Read-only review of the ship type registry, glass HUD and Beetle layout APIs, FOV setting implementation, and the current TODO/Claude answers.

## Summary

Ship types already declare some cockpit identifiers, the HUD renderer accepts a layout and style, and the Beetle defines tile and hologram areas. FOV is currently a single browser-wide setting with a 71.62° default, so adding ship-specific defaults must preserve that unchanged-player experience while supporting per-view values. I recommend keeping declarative presentation metadata on each ship type, gathering semantic HUD data once in a ship-agnostic model, and letting HUD/FOV adapters resolve ship defaults plus explicit player overrides. Migration and fallback behavior should be specified before enabling different looks by default.

## Findings

### P1-1. Give every ship type a validated presentation contract

- **Where:** `src/flight/shiptypes.js` (`SHIP_TYPES` entries); `src/ships/`; `src/flight/glasshud.js`; `src/vehicles/beetle-hud-layout.js` (`DEFAULT_TILES`, `DEFAULT_HUD_AREA`, `HOLO.area`).
- **What:** Ship entries expose partial cockpit identifiers, while HUD geometry and rendering are separately selected. There is no single validated record describing style, default lens, per-view lens, or HUD/hologram placement.
- **Why it matters:** A new ship can silently inherit an unsuitable HUD area or FOV, and each cockpit-specific branch can start gathering different game state.
- **Proposed fix:** Add a `presentation` object to every `SHIP_TYPES[id]`, validated in one pure helper. Example:

  ```js
  presentation: {
    hud: {
      style: 'glass', // 'glass' | 'hologram' | 'physical-panels' | 'custom'
      layout: 'survey',
      glassArea: { rightDegrees: [-30, 30], upDegrees: [-9.5, 12.5] },
      hologramArea: { rightDegrees: [-26, 28], upDegrees: [-9.5, 11] },
    },
    fov: {
      defaultDeg: 71.62,
      views: { cockpit: 71.62, chase: 71.62, free: 71.62, walk: 71.62, rover: 71.62 },
    },
  }
  ```

  Use existing `hudArea()`/`holoArea()` validation conventions and define named shared layouts rather than duplicating geometry. Every currently supported ship gets explicit metadata, even when it points to a common default. `custom` should name a layout/render adapter with a documented fallback, not arbitrary inline code.
- **Trade-offs:** Explicit metadata adds repetition. Shared immutable presets and schema validation keep it manageable. Keep cockpit appearance changes opt-in until the owner approves per-ship defaults.
- **Risk check:** Retro look: preserve 320×180 pixel placement and one pixel grid. Card-first rule: HUD styling must not add frame passes/readbacks. Determinism: stable layout selection by ship type. Controller-first input: metadata does not change bindings. Processor fallback: HUD layout must work on both renderers.
- **How to verify:** Add pure tests that all ship types have valid styles, finite FOVs within 60–110°, valid area ranges, and a resolvable layout. Render each type in cockpit and verify 320×180 screenshots against its declared areas.
- **Confidence:** High

### P1-2. Make HUD data ship-agnostic and render it through style adapters

- **Where:** `src/flight/glasshud.js` (`glassData`, `drawGlassHud`, `newGlassHud`); `src/vehicles/beetle-hud-layout.js`; `src/ui/pilot.js` (pilot HUD option/data assembly).
- **What:** Presentation metadata only helps if the HUD’s data gathering is independent from its drawing style. The pilot currently prepares HUD options and data in the controller closure, while the glass renderer combines layout/style concerns. This encourages per-ship conditionals to spread into state gathering.
- **Why it matters:** A hologram, glass overlay, and physical panel should show the same speed, target, damage, navigation, and flight state where appropriate. Inconsistent gathering can make a display style look correct while omitting or stale-rendering a value.
- **Proposed fix:** Define a semantic `HudSnapshot` assembled once per frame by a ship-independent data function at the pilot boundary. Use named fields with units and validity, such as `{ flightMode, speedMps, altitudeM, target, waypoint, hull, shields, power, warnings, controls }`. Then route that snapshot through render adapters: `glass`, `hologram`, `physical-panels`, or a named custom adapter. Layout metadata chooses tiles/areas/visibility; adapters choose representation, not gameplay truth. Let the rover cab use the same snapshot subset and its own declared layout. Keep data collection separate from texture/draw work so invisible/off-screen styles can skip render work.
- **Trade-offs:** A semantic snapshot is an extra interface to maintain. Avoid copying the entire world state or constructing large nested objects per frame; use a small stable record and reuse storage where the current HUD already does so.
- **Risk check:** Retro look: adapters snap all positions and text to the same logical pixel grid. Card-first rule: no new frame or readback; any existing HUD texture upload remains accounted for. Determinism: snapshots reflect the current simulation tick. Controller-first input: show existing binding/glyph data without coupling HUD state to keyboard input. Processor fallback: style adapters should have an equivalent fallback draw path.
- **How to verify:** Tests feed the same snapshot to each adapter and assert the same semantic values are represented or intentionally hidden by declared layout. Add a golden HUD scene for each style and compare screenshots. Confirm switching ship type changes presentation only, not sampled game values.
- **Confidence:** Medium

### P1-3. Resolve FOV with explicit player override precedence and view identity

- **Where:** `src/render/fov.js` (global `space-wanderer.fov`, 60–110° range, 71.62° default, `fovOffset()`); view setup in `src/flight/` and `src/ships/`.
- **What:** The current FOV module stores one value globally. Ship defaults and view-specific defaults need a resolution rule that does not reset a player’s chosen setting or change the lens of existing saves/profiles.
- **Why it matters:** A player who explicitly chose a lens expects it to override a ship’s authored preference. Conversely, a player who never chose should be able to receive a ship-appropriate cockpit lens without the global slider becoming incoherent.
- **Proposed fix:** Introduce one pure resolver with precedence: explicit player per-view override → explicit player global override → ship per-view default → ship default → current global default. Preserve the existing storage key for the global preference; add a versioned per-view override map only if the setting UI exposes it. Define which views are affected by global versus per-view controls, including rover cab/racing. Keep `fovOffset()` semantics by computing the selected baseline for the active view, then applying only view effects such as speed widening/free-camera zoom. Reset-to-default should remove overrides, not serialize the current ship default.
- **Trade-offs:** Per-view overrides add UI and migration complexity. Ship defaults should remain invisible to the player’s stored preferences and should not change unrelated views.
- **Risk check:** Retro look: FOV changes composition but keep the render resolution/palette unchanged. Card-first rule: no additional GPU pass. Determinism: active view and ship determine an exact resolver result. Controller-first input: setting navigation and reset are accessible through existing control paths. Processor fallback: FOV is renderer-independent.
- **How to verify:** Unit tests cover every precedence combination, legacy global storage, unset values, clamping, and reset behavior. Capture the same ship/view before and after with no stored setting and verify the intended default; verify an explicit player value wins across ship changes.
- **Confidence:** High

### P2-1. Roll metadata out incrementally with behavior-identical defaults

- **Where:** `src/flight/shiptypes.js`, `src/ships/`, `src/flight/glasshud.js`, `src/vehicles/beetle-hud-layout.js`, `src/render/fov.js`, `docs/TODO.md` (“Now” and “Cockpit HUD styles per ship”).
- **What:** Combining registry changes, data gathering, style adapters, and FOV storage in one step risks making it unclear whether a regression came from metadata, HUD drawing, or lens resolution.
- **Why it matters:** The project’s existing default lens is exactly 1.25 radians, and the default 320×180 presentation is a stable baseline. It should be possible to add metadata without unintentionally changing that baseline.
- **Proposed fix:** Stage the work in order: (1) define and validate metadata for every ship with current appearance/FOV values; (2) extract the shared semantic HUD snapshot while leaving the current style selected; (3) route Beetle/ship layouts through the new metadata and compare 320×180 captures; (4) add per-view FOV resolver/storage and UI; (5) enable distinct ship defaults only after owner review. Keep one rollback point per stage.
- **Trade-offs:** More small changes require a few extra reviews. The payoff is that any visual change can be traced to one stage.
- **Risk check:** Retro look: compare 320×180 captures and preserve pixel snapping. Card-first rule: no extra passes/readbacks. Determinism: metadata is static by ship type. Controller-first input: verify the setting UI and HUD on pad. Processor fallback: run the current renderer fallback in the same golden scenes.
- **How to verify:** Use focused metadata/FOV tests, HUD tests, and golden shots for every ship and view. Differences from current output should be zero for metadata-only stages; later intentional changes require owner approval.
- **Confidence:** High

## Things checked and found fine

- `src/render/fov.js` has a precise 71.62° default and preserves it exactly when unset; this is a good compatibility baseline.
- The glass HUD already accepts layout/style inputs, and Beetle layout helpers already validate and resolve display areas, so the metadata can refer to existing primitives.

## Review questions for Claude

1. Should `custom` be a presentation style value with a named renderer adapter, or should metadata only name an adapter while the style enum remains the three shared modes?
2. Should per-view FOV settings be exposed to the player immediately, or should only the global player preference override ship-authored per-view defaults initially?
3. Which HUD semantic fields should be common to all ship styles, and which should be optional layout capabilities?
4. Can the existing global FOV setting remain the explicit player override for all views, with per-view settings added later, or is per-view control required in the first metadata pass?
5. Which ships should receive distinct cockpit styles first, and should all other ships retain their exact current visual output until reviewed?
