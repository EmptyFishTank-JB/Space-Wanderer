# Controller, landing, and terrain follow-up

**Written:** 2026-12-21 14:29 CST (Texas)
**Base commit inspected:** `23f91bf1d090d9537eb63a0f8286d2a10d4afd57`

This is a new follow-up note; earlier Codex review files were left untouched. This turn produced documentation only. No game code or tests were changed.

## 1. Controller handling

`src/ui/gamepad.js` currently chooses the first connected controller on every poll and applies an independent deadzone to each axis. When multiple controllers are connected, the game may select the wrong one. Independent axis deadzones also make diagonal movement behave differently from cardinal movement.

Recommended changes:

- Retain the selected controller by `Gamepad.index`; switch on disconnect or deliberate activity from another pad, and avoid selection oscillation when both are being used.
- Use a radial deadzone per stick: calculate vector magnitude, remove the deadzone, remap remaining travel to 0..1, and preserve direction.
- Check `Gamepad.mapping`. Keep raw input rebindable for unknown layouts, and tell the player when a controller needs its controls rebound. Do not claim a standard button layout for an unknown mapping.
- Add focused coverage for multiple pads, reconnects, unknown layouts, and cardinal/diagonal input before shipping the change.

This matches Microsoft's circular deadzone method and the browser's controller-index and mapping guidance:

- [Microsoft XInput: dead zones and thumbsticks](https://learn.microsoft.com/en-us/windows/win32/xinput/getting-started-with-xinput)
- [MDN: `Gamepad.index`](https://developer.mozilla.org/en-US/docs/Web/API/Gamepad/index)
- [MDN: `Gamepad.mapping`](https://developer.mozilla.org/en-US/docs/Web/API/Gamepad/mapping)

## 2. Landing guidance

The touchdown rule accepts landing based on gear, descent speed, and orientation. It does not currently warn about steep terrain or rocks near the landing gear.

Recommended addition: an advisory-only ground scan in the final kilometer of a geared approach. Use the shared terrain slope, water, and rock helpers, and sample the center plus a ring sized to the ship's footprint. Refresh the scan more frequently while moving and cache it briefly while nearly stationary. Show concise warnings for open water, excessive slope, or rocks under the gear. Keep the warning separate from touchdown physics.

The first suggested slope limit is around 22° as a conservative visual warning only; it is not a claim that existing touchdown physics supports a slope that steep. Tune the value from landing tests with several craft and terrain types. The spot check cannot guarantee that every part of the landing gear has clearance, so the HUD should present it as guidance rather than an assurance.

## 3. Terrain contract

The terrain recommendation is to keep the current tangent-warp cube-sphere quadtree, define CPU/GPU height and water parity, and require stable, versioned cube-lattice identities for scatter. Rover-collidable rocks should use the same seeded convex shape for shader rendering and CPU collision; ground weather should reuse the existing per-world weather field. This is a proposed contract for Claude to evaluate, not an implementation.

A critical boundary: `terrainAtRef()` covers the unified height shader but not settlement flats. It is not yet a complete replacement for `relief()` in gameplay. The proposal keeps the flag-off route unchanged, preserves version 1 placement, and puts changed scatter/collision semantics behind terrain version 2.

## Verification

No source files were changed, and no test suite was run. The contract and findings are proposals for the implementation pass.
