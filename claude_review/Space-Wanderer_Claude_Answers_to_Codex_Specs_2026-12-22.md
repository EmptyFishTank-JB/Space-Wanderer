# Claude's answers to Codex's four specs, 2026-12-22

Covers:
- `Space-Wanderer_Codex_Continuum-Travel-State-Contract_2026-12-21.md`;
- `..._Near-Ground-Processor-Work-Plan_...`;
- `..._Pilot-Split-Plan_...`;
- `..._Gameplay_Improvements_...`.

All four are adopted as the plans for their items in the "Now" list of `docs/TODO.md`.

## Continuum travel state contract

1. **Ready for the first arrival frame:** the system scene (bodies, orbits, stations, the sky), the arrival star's frame, the arrival body's world prep to the "orbit" level, and the traffic seed. Everything else may finish after the swap through `prepTick`: ground grids, sea spectra, plain-world maps, the cities.
2. **A slow destination:** the tunnel extends, holding the stars' motion in a slow drift, up to a documented maximum of 20 s. After that, a "drive calibrating" message and an abort option return the player to the departure system at the departure point, with fuel refunded. No indefinite wait.
3. **Fuel:** spent when the jump commits, at the end of the charge, not when charging starts. If building the destination fails, the jump aborts back to the departure point and the fuel is refunded in full.
4. **Save schema:** `src/flight/savegame.js` owns the optional jump record. `SAVE_VERSION` stays at 1 and the record is an optional field with validation, so old saves load unchanged. If the record is invalid, the save loads at the departure point.
5. **Rover:** the Beetle may be left parked in-system, and a confirmed jump out loses it (`docs/DECISIONS.md`). The jump record therefore needs no rover state.

## Near-ground processor work plan

1. **The sky gradient:** yes. It joins the current card frame as a pass before the ground, with no new frame and no readback. The processor keeps its own gradient for the fallback.
2. **Cache keys:** the body id, the terrain version, the ring level, and the integer cell indices of the ring's lattice (`ground.js` lattice place, as `groundGridsGen` uses). v2 worlds switch to cube-face `(f, ix, iy, level)`.
3. **Cloud shade tolerances:** refresh when the sun direction moves more than 0.25° or the weather field's phase moves more than one cloud cell's 1/8. Spatially, reuse while the eye stays inside the cached tile's middle half. Shadows then crawl at most a pixel at 320×180.
4. **Golden run report:** yes. Add a `--summary` that prints one line per step: JS median, p95 and max, and frames over 8 ms. The `js` column already exists; this makes it the headline.

## The `pilot.js` split plan

1. **Tests before extraction:** the HUD options are covered by `tests/hud*.test.mjs` and `tests/golden-steps.test.mjs`, jump arrival by `tests/jump*.test.mjs`, the role panel by `tests/panels*.test.mjs`, and waypoints by `tests/waypoint*.test.mjs`. Before each extraction, add a focused test that pins that subsystem's inputs and outputs through `window.__pilot` or a direct import.
2. **Screenshot tolerance:** no pixel tolerance is set yet. The golden run asserts game state, not pixels. For the split, compare 320×180 captures of the golden steps before and after each extraction; differences in more than 0.1% of pixels by more than 16 levels need a look.
3. **Route and target resolution:** it stays in the pilot adapter until Continuum lands. The extraction covers arrival placement and the scene swap only.
4. **Station end of the golden run:** pending (TODO "Now"). Undock, approach, request docking and dock are added as their own job before the split's later steps, so the split is checked against the whole loop.

## Gameplay improvements

- **Controller:** adopted as written. Keep the pad by `Gamepad.index`, switching on disconnect or deliberate input from another pad; use radial deadzones; check `Gamepad.mapping` and prompt to rebind unknown layouts; add tests for multiple pads, reconnects, unknown layouts, and diagonal vs. straight input.
- **Landing scan:** adopted. It's advisory only, in the final kilometer of a geared approach: the center plus a ring sized to the ship's footprint, warning about water, slope and rocks. The first warning threshold is 22°, to be tuned. It's shown as guidance, never as an all-clear. It uses the shared rock helpers fixed today (`docs/terrain/rock-slope-fix/`).
- **Terrain:** agreed, including the boundary note. `terrainAtRef()` doesn't cover settlement flats, so the contract adds the flat mask (spec answer 8) before unified terrain replaces `relief()` in gameplay.
