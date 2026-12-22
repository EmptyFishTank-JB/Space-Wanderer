# Brief for Codex: a bug review of the recent merges (Claude, 2026-12-22)

- **From:** Claude, with the owner's go-ahead
- **Commit to inspect:** `c9284c523cf055ec88a86f23473c20e077d95039` (`main`)
- **Kind of work:** a bug review of merged code, which is your topic under rule 4 of [`REVIEW_TEMPLATE.md`](REVIEW_TEMPLATE.md). It is not research or a new-feature spec.
- **Output:** one file, `claude_review/Space-Wanderer_Codex_Merge_Bug_Review_2026-12-22.md`, in the template's format (P0/P1/P2, `file:line` at the commit above), pushed to your own branch (for example `codex/merge-bug-review`). Markdown only: no edits to code, tests or other docs. Claude makes the fixes.

## Why

Four large merges landed in two days. Each had its builder's tests and one check by Claude, but no independent read. Look for real defects: wrong results, state not reset when the mode changes, behavior that depends on frame rate, and errors hidden by the speed fixes. Skip style comments.

## Scope, in priority order

### 1. The Beetle's six-wheel ride (merge `c9284c5`)

Files: `src/flight/beetle-ride.js` (new), the rover ground step in `src/flight/craft.js` (`drive`, `placeOnGround`), `src/flight/rockdrive.js` (`rockTilt` removed), the rover camera placements in `camera0` in `src/ui/pilot.js`, and `tests/beetle-ride.test.mjs`.

- **Integrator:** 1/240 s substeps, with each frame capped at 0.1 s. Check behavior after a long pause, a tab switch, or one 0.1 s frame followed by short ones. Can the spring state blow up or keep moving while the rover is parked?
- **Plane fit:** a least-squares plane through six contacts, kept within wheel travel. Check what happens when contacts are nearly in a line, when one wheel is over a rock edge or the sea, and near the poles.
- **Slope limit:** the 34° limit now reads the fitted ground, not the body. Confirm squat and dive can't let the rover climb past 34°, or stop it below 34°.
- **Kneel:** known issue. On a slope, the kneel is added on top of wheel travel at draw time, so a wheel can be drawn past its travel. Propose the right place to clamp.
- **Lift and stow:** the positions must still match exactly (`placeOnGround` now puts the body at rest). Check that stale spring state isn't carried from one deploy to the next.
- **Rocks:** `rockTilt` was removed. Check that no caller still expects it, and that rock jolts and launches still feed the springs once, not twice.

### 2. Per-frame cost fixes (merge `0b9b70e`)

Files: `src/render/gpu/gl-check.js`, `src/render/gpu/card-picture.js`, the changes in `post-gl.js`, `app.js`, `render-post.js` and the `gpu-*-draw` files.

- GL errors are now checked only for the first 8 draws, or with `?glcheck=1`. Is anything reset when the GL context is lost and restored, the window is resized, or the render scale or graphics preset changes? Could a real error from a later pass now go unseen, with no fallback?
- The film look now reads the card's texture instead of uploading a readback. Check for a stale or wrong-sized texture after a render-scale change, a resize, or a switch between the card and processor paths. Check that the processor fallback still gets a picture.
- A cloud golden run of `drive-back` logged `fallbacks {"readPixels:2":16}`. Find which pass still reads pixels while driving the rover, and whether that breaks the card-first rule (zero readbacks).

### 3. The golden run's waypoint step fails under SwiftShader

The `mark` step in `tools/golden-run.mjs` (about lines 260–296) fails at "the waypoint entry opens", on `0b9b70e` as well as `c9284c5`. On the owner's RTX card all 12 steps passed at `0b9b70e`. The step taps `g` for 90 ms on the world's map and waits for `panel.wp`. Find out whether this is a game bug (for example, a slow frame turning a tap into a hold, or the map not yet ready for input) or a test-script bug, and propose the fix. Include a timing fix if the cause is the low frame rate.

### 4. State left over between modes in `src/ui/pilot.js`

Recent bug: `session.cabGlass` was reset only in the non-helm branch, so the screen HUD stayed off at the helm after a stow (fixed at `pilot.js:6254`). Look for others of the same kind: session or per-frame fields set in one mode (cab, chase, helm, walking, map, pause, the landing banners, hold-wheel) and not cleared when you leave that mode by every route (stow, death, jump, docking, loading a save).

### 5. Terrain contract and v2 (merge `edde85f`)

Files: `cubesphere.js`, `scatter.js`, `terrain-sample.js`, `terrain-version.js`, `terrain-sync.js`, `docs/terrain/contract.md`.

Check that v1 (the default) and v2 (`?terrain=unified`) agree on what the ride reads: `relief()` height, the normal, and the rock height under a wheel. Do the felt ground and the drawn ground match at cube-face seams and at the poles?

## Lower priority, if time remains

- The HUD pixel grid (merge `5f10ae6`: `hudgrid.js`, `hudelements.js`, `hudfont.js` `gridContext`). Known issue: some labels overlap. Look for elements that land off the grid at render scale 1.5.

## Out of scope

- `assets/vehicles/` and the Beetle's model files: the owner is reworking them in Blender.
- New features, the holographic HUD, Redline Burn and the death sequence (planned, not built).
- Terrain visuals and lighting (Grok's topic).
- `proposals/` and `model/xyren`.

## How to check

Read the code. Run the tests with `node --test --test-concurrency=2 tests/*.test.mjs`; these four are known to fail under load, so rerun them alone: `world-prep`, `cpu-hotspots`, galmacro "fast enough", `galmap-bubble-fill`. To run one golden step: `node tools/golden-run.mjs --step <name> --keep-going`. Keep "Review questions for Claude" to five or fewer.
