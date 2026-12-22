# World generation code: Claude agent (Sonnet) review, 2026-12-22

- **Reviewer:** Claude agent (Sonnet)
- **Date:** 2026-12-22
- **Commit inspected:** `0687c912d98d96759ea39a6769062cb69f9959ea`
- **Scope:** galaxy and system generation, `world3d.js` (bodies, flats, craters, rocks), `terrain.js`, `ground.js`, `cubesphere.js`, `scatter.js`, the terrain version and sync files, `gpu-terrain*.js`. Left out: visuals, performance on the card, and the v1/v2 felt-versus-drawn check in item 5 of the Codex brief.
- **How it was checked:** reading, plus throwaway Node scripts against the game's own modules (not committed). The test suite, a browser and the card were not run.

## Summary

The plate field has real cliffs at the eight cube corners, up to 238 m between points 0.6 m apart, and they are in the default game's ground. A body's seed leaves out its system, so every system's `p1` has the same day length and tilt, and small worlds with the same id share their terrain. Port placement and port height can depend on whether drainage had been built when first asked. Before terrain version 3 lands, the version has to be in every ground cache key and in the pin restore, or old and new ground will mix.

## Findings

### P0-1. Cliffs along the cube-corner diagonals on plate worlds

- **Where:** `src/flight/terrain.js:242-252` (`sample`), twin at `src/flight/gpu-terrain-glsl.js:100-110` (`plateField`, the choice at line 104).
- **What:** near an edge, `sample` blends the face's grid with **one** neighbor, the face of the next largest axis. On the line where the two smaller axes are equal, the neighbor switches from one face to another. Both grids differ there and the blend weight is not zero, so the field jumps. The line runs from each corner inward over the blend band (u or v from 0.925 to 1).
- **Why it matters:** measured height step across 0.6 m on four plate worlds, after drainage, against a control line under 0.1 m:

  | world | largest step | total length of steps over 5 m |
  |---|---|---|
  | Mavis 1102 2 (icy) | 238 m | about 2,000 km |
  | Gauss 2724 d (rocky) | 224 m | about 570 km |
  | Mavis 1102 1 (rocky) | 32 m | about 120 km |
  | Gauss 2724 b (high metal) | 19 m | about 6 km |

  Collision and drawing share the function, so the wall is solid and visible. Under a sea it is hidden. The parity tests cannot see it, since both twins agree.
- **Proposed fix:** blend every face that is in range, with weights that are continuous functions of the point. For each axis `a`, `r = |d[a]| / max|d|` and `w[a] = smooth(1 - 0.11, 1, r)`; then `G = Σ w·G_face / Σ w`. One face mid-face, half and half on an edge, a third each at a corner. Same change in GLSL and `gpu-terrain-ref.js`. Put it in **version 3** (terrain stage 1's core); versions 1 and 2 keep the old `sample`.
- **Trade-offs:** up to three bicubic samples near corners only. Ground inside the blend bands changes slightly everywhere, hence the version gate.
- **Risk check:** look: removes walls. Card-first: a few more texel fetches in the once-a-patch height pass. Determinism: v1 ground stays bit for bit, so the cliffs stay on v1 until v3 is the default. Input and processor path: none.
- **How to verify:** a new test stepping 1e-7 across the `|y| = |z|` lines (and the other two pairs) at all eight corners on a v3 plate world, step under 1 m.
- **Confidence:** high (measured).

### P1-1. A body's seed does not include its system

- **Where:** `src/flight/world3d.js:86` (`strHash(`${seed}:${b.id}`)`), used for tilt, day length and `body.seed` (lines 88-94); `src/flight/scatter.js` `layerSeed`; `rawRelief`'s plate-less branch and the fine bump.
- **What:** `seed` is the galaxy's and `b.id` is local (`p1`, `p1m0`), so the hash is the same in every system.
- **Why it matters:** 24 systems' `p1` had **one** seed, one day length and one axis among them. Two `p1m0` moons in different systems matched at 2,000 of 2,000 points (normalized height), with the same axis and period. Rocks and stones use the same seed, so they repeat too (read, not measured). Plate worlds' large shapes are safe (keyed by system).
- **Proposed fix:** two steps. (1) With version 3, terrain and scatter take a new `body.seed3 = strHash(`${seed}:${systemId}:${b.id}`)`; do this in stage 1, before `geology.js` draws anything from the seed. (2) Separately, tilt and day length from the same new hash. Step 2 has no terrain effect (ground is body-fixed) but turns skies and generated moons' orbit planes, so see question 1.
- **Trade-offs:** hand-made worlds with no `pole` or `rotS` also get new values unless given fixed ones.
- **Risk check:** determinism: step 1 is behind the version. Step 2 changes what an existing save sees overhead, and could move a moon away from a craft parked beside it in space. Others: none.
- **How to verify:** a test over 20 systems: distinct `seed3` for equal ids; v1 heights unchanged.
- **Confidence:** high (measured).

### P1-2. Version 3 will meet caches and pins that ignore the version

- **Where:** `src/flight/ground.js:60,63` (grid and vertex keys; `wetCache` too); `src/flight/gpu-terrain.js` `terrainParamsOf` (keyed by drainage state only); `src/flight/gpu-terrain-draw.js:225` (tables key); `src/flight/render-post.js:928` (`patchMeta` tag `body.id:body.seed`); `src/flight/scatter.js` `cacheOf`; `src/flight/terrain-version.js:16,51`.
- **What:** none of these keys holds `terrainVersion`, and `reconcilePins` changes it in flight. `?terrainv=` accepts only 1 or 2. `applyPins` restores any pin that is not exactly 2 as **1**, so a craft saved on version 3 ground would load on version 1.
- **Why it matters:** today the effect is small (map worlds' coasts differ between 1 and 2, and kept sea bits can be stale). With version 3 every height differs: stale rings, patch bounds and rocks next to new collision, or a ship buried on load.
- **Proposed fix (stage 1):** one `groundKey(body)` (system, id, version, flats, drainage state) used by all of them. `applyPins` keeps the saved number if it is a known version, and the address accepts 3. The plan already lists the `=== TERRAIN_V2` comparisons; add these keys and this restore. Also tag `patchMeta` with `texSeed`, which closes a cross-system collision from P1-1.
- **Trade-offs:** a one-time rebuild when a pin is released, far from the world by design.
- **Risk check:** determinism: this protects saves. Others: none.
- **How to verify:** save a landed craft on v3, load, compare `packPins`; flip a body's version and assert the heights from `groundGrids` match `relief()`.
- **Confidence:** high (read).

### P1-3. Ground asked for while drainage is still being built

- **Where:** `src/render/celestial.js:376` (`coarseTexture` calls `startRivers`, so `P.riv = null`); `src/flight/world3d.js:152-157` (port placement by `dryApron` and `portGround`), `:179` (a flat's height, kept forever at first read).
- **What:** asked of a fresh world, the height function builds drainage at once. Once a sliced job has started, it answers **without** rivers and lakes. A scene made or a port height first read in that window gets different ground from the same call later or in another session.
- **Why it matters:** on Tamsin, over 20,000 points (7,764 land), 285 changed wet or dry and 1,246 differed by more than 1 m (worst 2.9 km, a lake). Port Merrow itself came out the same in my run. Another living world, or a lake under a flat, could move a port or leave it on a pillar, differently between sessions.
- **Proposed fix:** in `systemScene`'s placement loop and in `H()`, call `settleRivers(P)` first. That gives the fresh-process answer saves already hold. No version bump.
- **Trade-offs:** where a job was half done, it finishes in one go (a hitch, on a path that would have built it at once on a fresh start).
- **Risk check:** determinism: improves it. A save written from the other order could see its port height change back. Others: none.
- **How to verify:** test: `startRivers` then `systemScene`; positions and `h` equal those from a fresh process.
- **Confidence:** medium (the dependence is measured; I did not reproduce it through the game's own call order).

### P2-1. A plate world with a sea computes its smooth ground twice per height

- **Where:** `src/flight/world3d.js` `reliefOver` → `wetAt` (coarse), then `rawRelief` → fine and coarse again (line 513 area).
- **What / why:** coarse is about 3 µs and fine 4-5.5 µs in Node, so roughly a third of such a `relief()` call is repeat work. It serves collision, `ground.js` and one sample per new patch.
- **Proposed fix:** pass the coarse value from `reliefOver` to `rawRelief`. Bit-identical.
- **Trade-offs:** one more argument. **Risk:** none expected. **Verify:** heights equal before and after at 20,000 points, then time it. **Confidence:** high.

### P2-2. Small leftovers

- `src/flight/gpu-terrain-glsl.js:8` says settlements' flats are **not** ported; they are (end of `terrainAt`).
- `src/flight/terrain.js:206` adds zero under a condition: dead.
- `MAX_FLATS` 32 and `MAX_CRATERS` 160 truncate on the card only. The most seen was 2 flats and 14 craters (Sol and Mavis), so fine today; an assert would keep it so.

## Feed to terrain stage 1 and W1

- v3 core: P0-1, P1-1 step 1 and P1-2 belong in it. Add the corner diagonals to the plan's "seam and continuity tests".
- W1 (Kelvaris, Nyxar): a body's tilt, day and seed come from its id alone today. Set `rotS`, a pole and unique ids in the authored records, so a later seed fix doesn't change them.

## Things checked and found fine

- No `Math.random` in the world-generation modules read; sorts and floods are stable for the same input.
- Plain face edges (away from corners): steps under 0.1 m. The river raster and sea mask wrap the date line.
- Craters are no hot loop (at most 14 spots; `relief()` 3.5-7.5 µs on Sol and Mavis worlds).
- Version 2 rocks use the cube lattice (no date line or pole case). Version 1's latitude-longitude grid is frozen and was not rechecked.

## Open questions for Claude or the owner

1. Fix tilt and day length now too (P1-1 step 2)? Recommended: yes, for unauthored worlds, while saves are few.
2. Should the corner cliffs also be fixed on version 1, breaking bit-for-bit once? Recommended: no, leave v1 frozen and ship it with v3.
