# Unified Terrain Contract: implementation spec for TerraForge, by Grok Bot (2026-12-21)

- **Author:** Grok Bot
- **Date:** 2026-12-21
- **Timestamp:** 2026-12-21 2:08 PM CST (Central Time, America/Chicago)
- **Commit inspected:** `6f1c24d80dca7fd46b94e3f7b99c08df827b46ab` (head of `main` when this was written)
- **Status:** Proposed specification for Claude to review. No code was changed. Only this file was added.
- **Owner decision locked in (2026-12-21):** existing worlds **migrate automatically whenever the player is not landed.** A world where a craft of yours stands (the ship landed or at a base, or the Beetle, skiff or suit on the surface) keeps its existing `terrainVersion` until all of them leave it (liftoff, stow, undock, orbit). Rocks, rivers and heights never shift under a parked ship or rover.
- **Feeds:** Claude's planned `docs/terrain/contract.md` (item 5 of "Next up", `docs/TODO.md:14`; item 5 of `claude_review/Space-Wanderer_Claude_Reply_to_Grok_and_Codex_2026-12-22.md`). This spec gives that doc concrete numbers, function signatures, a save schema and tests. It builds on `Space-Wanderer_Grok_Bot_Terrain_and_Pixel_Lighting_Research_2026-12-21.md` (T1, T2, T3, §1.5) and on P1-8 of `Space-Wanderer_Grok_Bot_Design_and_Architecture_2026-12-21.md`. Where it differs from that research, it says so.
- **Read for this spec, at the commit above:** `src/flight/world3d.js`, `terrain.js`, `rocks.js`, `world-prep.js`, `gpu-terrain.js`, `rockdrive.js`, `craft.js`, `savegame.js`, `render.js` (`detail()`), `weather.js`, `src/render/gfx.js`, `src/ui/pilot.js` (save, restore, prep hook), `docs/DECISIONS.md`, `docs/TODO.md`, `docs/terrain/unified/README.md`, `tests/rocks.test.mjs`, `tests/savegame.test.mjs`, `tests/gpu-terrain.test.mjs` and `tests/world-prep.test.mjs`.
- **Project rules followed:** the retro pixel look stays (320 x 180 at 1.5x and 2x render scale; the look comes from rendering, not simpler models, `DECISIONS.md:74`). US English. The custom TerraForge engine stays. Published algorithms only, no copying of other games.

---

## 0. Summary (for the reviewer in a hurry)

1. **One lattice.** Every generated thing on a planet surface (boulders, stones, plants, stage 3 trees and outcrops, drainage, stage 4 masks) is placed on the **cube-face lattice** the unified terrain already uses: face `f` 0-5, tangent warp, integer cell `(ix, iy)` at a per-layer level. This replaces today's latitude/longitude grids. Those grids pinch at the poles and do not match the stage 3 patch lattice.
2. **One version per world.** `terrainVersion` is a per-body number. **v1** is today's ground, bit for bit. **v2** is the cube-face lattice, polytope rocks on a slope-aware pose, and cube-face drainage. **v3** is reserved for stream-power erosion. The save keeps only the bodies **pinned** to an older version because a craft of yours stands on them. Every other body is built at `TERRAIN_CURRENT`. `SAVE_VERSION` does **not** change, because `validSave` rejects any other value (`savegame.js:80-84`).
3. **One rock description, exact on both sides.** A rock is a seeded convex polytope (a set of planes) with a pose that JS computes once. Collision ray-tests the planes. The drawn mesh is the polytope's own exact faces. Felt and drawn surfaces agree to **< 1 cm** by construction, and on slopes too. They do not today (see 1.3).
4. **Hooks for stages 3-4.** A scatter-layer registry, per-patch instance enumeration, a collision registry, wind and weather mask inputs, a drainage and erosion output, and predicted-path patch prefetch in `world-prep.js`. Each has a stable function signature, so stage 3-4 work adds data, not plumbing.

---

## 1. Problem and goals

### 1.1 Three lattices today, two of them latitude/longitude

| What | Where | Lattice | Pole behavior |
|---|---|---|---|
| Rocks felt by wheels and legs | `world3d.js:441-460` (`layerTop`), `:428-431` (`BOULDER_CELL_M = 40`, `ROCK_LAYERS`) | 40 m (boulder) and 7 m (stone) **latitude rows**; column width `dph = dth / max(0.15, cos(rowLat))` (`:447`) | Columns widen until the `0.15` clamp (about 81.4°), then rocks stretch east-west and thin out. Columns don't tile 2π evenly, so the antimeridian column is partial |
| Rocks and plants drawn | `render.js:1918-1919` (layers), `:1940` (jitter), `:100-114` (`detailWindow`, same clamp at `:109`) | Same latitude/longitude cells (kept in sync by hand) | Same |
| Drainage (flow, lakes) | `terrain.js:290` (`HW = 384, HH = 192`), `:337` (`dirOf` from latitude/longitude), `:350` (8-neighbor `nb` that wraps only in longitude) | Equirectangular | Cells shrink toward the poles and flow is anisotropic. Rivers above 78° are skipped (`:395`), and so are lakes above 72° (`:376`) |
| River and lake carve raster | `terrain.js:290-298` (`RW x RH = 1024 x 512`, `rasterAt`), `:403` (blur wraps in longitude only), `gpu-terrain.js:188, 208` (uploaded as an equirectangular RG32F texture) | Equirectangular | Texels collapse at the poles |
| Unified surface (picture) | `gpu-terrain.js:33-47` (`FACES`, `faceDir`, `dirToFace`), `:94` (`selectPatches`), `:130` (`patchKey`) | Cube face, tangent warp, quadtree of 33 x 33 patches | None ("the sphere has no poles at all", `gpu-terrain.js:6`) |

Stage 3 plans to place scatter "from a per-patch cell hash (the patch's lattice cell is already there)" (`docs/terrain/unified/README.md:93`). If drawn rocks come from patch cells while felt rocks come from latitude/longitude cells, the rule "what you see is what you collide with" (`rocks.js:1-3`) breaks. That is P1-8 of the Grok Bot review.

### 1.2 The cube face mapping exists twice

`terrain.js:151-155` (the plates' private `faceDir`) and `gpu-terrain.js:36-41` (the exported `faceDir`) compute the same tangent warp from the same `FACES` table (`terrain.js:17` and `gpu-terrain.js:33`). The contract needs one module that owns the mapping.

### 1.3 Drawn and felt rocks disagree on slopes (a new finding)

- **Felt:** contact height is `relief(n) + boulderTop(n)` (`craft.js:1163` `groundUnderLegs`, `craft.js:1032`). For the Beetle it is `rockTop(n) * 1000` over the ground (`rockdrive.js:26`). `rockHeight` is measured from the ground **at the query point**, with the offset taken as small-angle latitude/longitude deltas from the query's own latitude (`world3d.js:451`).
- **Drawn:** the rock's vertices are offsets from `G = nn * (R + relief(nn))` in a flat east/north/up frame **at the rock's center** (`render.js:1943-1945, 1962`).
- **Result:** on a slope, felt height = `relief(n) + z` but drawn height = `relief(nn) + z`. The gap is about `slope x distance from center`. On a 20° slope, 5 m from the center of a 10 m boulder, that is about 1.8 m: the wheel rides 1.8 m above or below the facet it is drawn touching. `tests/rocks.test.mjs:71` ("boulderTop stands on the facets the renderer draws") can't catch this unless it runs on sloped ground. The east/north frame is also undefined at the exact pole (`cross(axis, nn)` goes to zero).

### 1.4 Nothing records which terrain a save was made on

`packSession` (`savegame.js:53-76`) stores no terrain version. `unpackSession` rebuilds the scene from `systemScene(seed, systemId, space, mt)` (`savegame.js:86-110`). Any change to the ground generator therefore lands under a saved landed ship on the next load. Caches that must be keyed by version:
- the plates and drainage cache `terrainFor` / `peekTerrain`, keyed `<sysSeed>:<bodyId>` (`terrain.js:25-36`);
- `body._terr` (`world3d.js:470-473`);
- the settlement flats' memoized height (`hv ??=` at `world3d.js:174`);
- the `world-prep.js` job key (`:41`);
- `render.js` detail cache keys (`<li>:<i>:<j>`, `:1935`);
- the card's `patchKey` (`gpu-terrain.js:130`);
- `terrainParams` (`gpu-terrain.js:196-215`).

### 1.5 Goals

- **G1:** one placement lattice (cube face, level, integer cell) for everything generated on a surface. No pole special cases.
- **G2:** a per-world `terrainVersion`, with v1 reproduced bit for bit, so old saves load exactly as they were until migration is allowed.
- **G3:** automatic, idempotent migration of every world no craft of yours stands on, following the owner's rule.
- **G4:** rock collision and rock picture from the same planes and pose, parity under 1 cm, on any slope and at any latitude.
- **G5:** stable hooks for stage 3 (generated trees, rocks, outcrops, craters), stage 4 (wind, weather, wet and snow masks, rivers as water), erosion output, and patch prefetch.
- **Non-goals:** changing the quadtree, the geomorph, the height formula's coarse octaves under v1, or the default (rings) path's look beyond the rocks and plants moving to the new lattice under v2. Herds (`render.js:1919`, 110 m cells) stay out of scope.

---

## 2. Contract specification

### 2.1 The cube-sphere module (single owner of the mapping)

New file `src/flight/cubesphere.js` (pure, no DOM). `gpu-terrain.js` and `terrain.js` import from it, and the GLSL twin is generated from its constants.

    export const FACES            // moved from gpu-terrain.js:33 (terrain.js:17 deleted)
    export function faceDir(f, u, v, out)        // tangent warp, from gpu-terrain.js:36
    export function dirToFace(d)                 // from gpu-terrain.js:43
    export function projectToFace(d, f)          // (u, v) of d on face f even off the face (|u| > 1), valid while dot(d, n_f) > 0
    export function cellsPerEdge(Rm, cellM)      // K = N * 2^Ls, Ls = round(log2(Rm*PI/2 / (N*cellM))), N = 32
    export function cellCenterUV(K, ix, iy)      // u = -1 + (2*ix + 1)/K, same for v
    export function cellAreaM2(Rm, K, ix, iy)    // analytic tangent-warp cell area (below)
    export function cellsNear(d, Rm, K, reachM, visit)  // visits (f, ix, iy) of every cell whose instance could reach d, across face edges
    export function faceNeighbor(f, edge)        // adjacency table shared with the quadtree's skirts

**Why `K = N * 2^Ls`.** Scatter cells then nest exactly inside quadtree patches. A patch `(f, L, ix, iy)` with `L <= Ls` owns the cell block `[ix*N*2^(Ls-L), (ix+1)*N*2^(Ls-L))` on each axis, so stage 3 can enumerate one patch's instances without searching. The cost is that the cell's true size is within a factor of `sqrt(2)` of the requested size. This is made up for in density (2.2), so the expected rocks per km² match v1.

Worked sizes:

| World radius | Layer (requested) | Ls | K | Cell at face center |
|---|---|---|---|---|
| 3,000 km | boulder (40 m) | 12 | 131,072 | 35.95 m |
| 3,000 km | stone (7 m) | 14 | 524,288 | 8.99 m |
| 6,371 km | stone (7 m) | 15 | 1,048,576 | 9.54 m |

**Integer range:** `ix, iy < K <= 2^21` for any world in the catalog up to about 12,000 km at 7 m. This fits `hash`'s `| 0` (`gfx.js:90-94`) with room to spare. `cellsPerEdge` asserts `K <= 2^24`.

**Cell area (tangent warp).** With `a = tan(u*PI/4)` and `c = tan(v*PI/4)`, the area element on the unit sphere is `dA = (PI/4)^2 * (1 + a^2) * (1 + c^2) / (1 + a^2 + c^2)^(3/2) du dv`. `cellAreaM2` evaluates it at the cell center times `(2/K)^2 * Rm^2`. Its maximum-to-minimum ratio is about 1.41 (largest at a face's center, smallest at its edge midpoints), the figure `gpu-terrain.js:5` gives.

**Seams.** `cellsNear` runs the 3 x 3 (or wider, `ceil(reachM/cellM)`) neighborhood on the face from `dirToFace(d)`. If the neighborhood crosses a face edge, it repeats the search on the neighbor face using `projectToFace(d, f')` and keeps only cells inside `[0, K)`. **Ownership rule:** a cell belongs to exactly one face (the face of its integer grid). Its instance is generated only from `(f, ix, iy)`, and its jittered point may land up to one cell across the edge, which is allowed. Every rock therefore exists once and is found from both sides.

### 2.2 Deterministic seeding (choose with integers, place with floats)

These rules carry over from research §1.5 and are now binding.

1. **Layer seed:** `layerSeed(worldSeed, layerOff, f) = (worldSeed + layerOff + 7919 * f) | 0`. Layer offsets: boulder `0`, stone `977` (today's `off`, `world3d.js:431`), plant `1954`, and stage 3 layers from `2931` in steps of 977.
2. **Existence:** `hash(ix, iy, s) < p`, where `p = min(0.95, dens * typeK(body) * cellAreaM2(...) / cellM_requested^2)`. Floats may scale the probability. Existence is never decided by comparing float noise to a threshold.
   - Stage 3 biome, slope, altitude and moisture inputs enter only as multipliers on `p`, evaluated at the **cell center** with `fine = false` heights, so the result doesn't depend on LOD.
3. **Sub-draws:** `h_k = hash(ix, iy, s + k)` for k = 11 (jitter u), 12 (jitter v), 13 (size), 14 (shape), 15 (yaw), and 300+ (shape planes). The k indices match today's `rocks.js:17` and `world3d.js:450` for readability, but the values differ because the lattice differs. v2 doesn't try to reproduce v1 rock positions.
4. **Placement:** `dir = faceDir(f, uC + (h11 - 0.5) * 2/K * J, vC + (h12 - 0.5) * 2/K * J)` with jitter span `J = 0.9` (a cell's instance stays inside its cell plus 5% margin, so the `cellsNear` reach is exact).
5. **Clearing:** `rockCleared` (`world3d.js:433-440`) takes the direction instead of `(la, lo)` and keeps its rules (no rock in the sea on a living world, none inside a city's flat). The renderer calls the **same** function instead of its own copy (`render.js:1941-1942`).
6. **Float64 in JS, patch-local on the card.** A level 15+ cell index isn't exact in float32 u/v. The card never gets u/v for scatter. It gets instance positions relative to the patch middle (the `patchOffsets` pattern, `gpu-terrain.js:136`), worked out in float64 in JS.

### 2.3 `terrainVersion`: the schema

New file `src/flight/terrain-version.js` (pure):

    export const TERRAIN_V1 = 1;          // today's ground, bit for bit (lat/lon rocks, faceted rocks, equirect drainage)
    export const TERRAIN_V2 = 2;          // cube-face lattice, polytope rocks on a slope pose, cube-face drainage
    export const TERRAIN_CURRENT = 2;     // 1 until phase 6 flips it (section 3)
    export const TERRAIN_FEATURES = {
      1: { lattice: 'latlon', rocks: 'facets', drainage: 'equirect', erosion: false },
      2: { lattice: 'cube',   rocks: 'polytope', drainage: 'cube', erosion: false },
      // 3: { ..., erosion: 'stream-power' }   reserved: any change to heights or placement bumps the version
    };
    export function versionOf(body)        // body.terrainVersion ?? TERRAIN_CURRENT
    export function pinsFor(session)       // { [bodyId]: version } for bodies a craft of yours stands on (2.4)
    export function reconcilePins(session, camP)  // applies the migration rule; returns the bodies it migrated (idempotent)
    export function setBodyVersion(body, v)       // sets body.terrainVersion and invalidates every per-body cache (list below)

**Rule:** any change that moves a height, a rock, a plant or a river by more than the parity tolerances (2.6) needs a new version number and a `TERRAIN_FEATURES` row. Purely visual changes (shading, materials, wind sway, the decal look) don't.

**Where the version lives at runtime:** `body.terrainVersion`, set in `systemScene` (`world3d.js:72`, next to where `texSeed` is assigned at `:98`) to `TERRAIN_CURRENT`. `unpackSession` then overrides it **before any height is asked** (before `advance(scene, mt)` at `savegame.js:90`) for each pinned body.

**`setBodyVersion` invalidates:**
- `body._terr`;
- the flats' memo (`siteOf` gets a `reset()` that clears `hv`, `world3d.js:174`);
- the render detail cache and window for that body (key gains the version);
- the `world-prep.js` jobs for `keyOf(body)` (key gains `:v<version>`);
- the card's patch layers for the body (`patchKey` gains the version: `<body>@<v>:<f>:<L>:<ix>:<iy>`);
- `terrainParams`.

`terrainFor(b, sysSeed, version)` keys its cache `<sysSeed>:<bodyId>:v<version>` (`terrain.js:25-36`). The 24-entry LRU stays.

**Legacy switch:** `SW_LEGACY_TERRAIN=1` (`terrain.js:9`) still means "no plates" and is independent of the version. A dev URL flag `?terrainv=1` forces v1 for A/B pictures and the golden run.

### 2.4 Save fields and the migration rule

**Save field (optional, additive):** `packSession` writes `terrain: { pins: { "<bodyId>": <version> } }` only when at least one pin exists. Pins are for the current `systemId` only, because a craft can only stand on a body in the live system. `validSave` is unchanged. `SAVE_VERSION` stays 1.

**Which bodies are pinned (`pinsFor`).** A body `B` with `relief > 0` (a `terrainBody`, `gpu-terrain.js:180`, or anything `hasRocks` accepts, `rockdrive.js:24`) is pinned if any of these hold:
- `ship.mode === 'landed'` and `ship.fr.kind === 'spin'` and `ship.fr.id === B.id`. This includes `atBase` landings, because the settlement flats' heights come from `reliefOver` (`world3d.js:389-400`) and change with the drainage version.
- `session.rover` exists with `fr.id === B.id` (deployed, including left on the surface while the ship flies, the `recall` / `roverFromHelm` flow, `savegame.js:66`).
- `session.suit` is on `B` (EVA), or `session.skiff` is landed on `B`.

The set is exactly `savegame.js:20` `MINE = ['ship', 'skiff', 'rover', 'suit']`, so the rule follows that list if it grows.

**Version assigned to a pinned body:**
- An **old save with no `terrain` field:** every pinned body gets `TERRAIN_V1` (the ground it was saved on).
- A save **with pins:** the saved version.
- Nothing else is pinned. Every other body is built at `TERRAIN_CURRENT` (this is the automatic migration the owner chose).

**When a pin is released (`reconcilePins`).**
1. **Eligibility (owner rule):** `pinsFor(session)` no longer includes the body, meaning no craft of yours stands on it.
2. **Application time:** at once if the scene hasn't been drawn yet (load, a new session). At runtime, once the eye is beyond `PREP.fadeLowR` (3 radii, `world-prep.js:18`) of that body. This uses the same "never change the ground near the player" logic as `settleWorld` (`world-prep.js:64-66, 145-155`), so no rock or river pops into view. While eligible but not yet applied, `world-prep.js` pre-builds the new version's jobs in the leftover budget, so the switch costs only a cache swap.
3. **Idempotent:** calling it again with the same state changes nothing. A pin re-asserted before application (land again on the same world) cancels the pending migration.

**Call sites:**
- `restore()` after `unpackSession` (`src/ui/pilot.js:547-576`);
- every mode transition already tracked through `lastMode` (`pilot.js:559`);
- the `prepTick` hook each frame (`pilot.js:2667`; `reconcilePins` is O(bodies) and cheap);
- `saveGame()` (`pilot.js:540-545`), so the written pins are always current;
- a system jump, which drops every pin.

### 2.5 Shared flat-plane rock geometry (v2)

**Description (`rocks.js`, new exports):**

    rockShape(kind, seed32)  -> { planes: Float64Array(4*M), s0, peak, reach }   // M = 8..14 base planes + 2..6 "Voronoi cuts"
    rockMesh(shape)          -> { verts, faces }   // the polytope's exact faces: half-space intersection, triangulated fans
    rockPose(body, inst)     -> { G, e, w, up, sink }   // body-fixed float64 km; computed once per instance in JS
    rockSurfaceKm(body, n, inst) -> number | -Infinity // highest exit of the radial ray at n through the posed polytope

- **Shape.** Bounding planes of a seeded ellipsoid (axes from `s0`, `peak` and elongation, as in today's `rockOf` ranges, `rocks.js:16-46`) with jittered normals, plus 2-6 cut planes through seeded points. Plane normals use the shared integer `hash`. Then sink the whole thing by `sink`.
- **Pose (fixes 1.3).**
  - `G = dir * (R + relief(dir))`.
  - `up` = the ground normal from `relief` at three points, a fixed `0.5 * s0` apart (the `slopeAt` pattern, `world3d.js:464-468`), blended 70% toward the ground normal and 30% toward radial. That follows the TODO's "tilt with the slope" (`docs/TODO.md:80`) and keeps slabs from standing at odd angles on cliffs.
  - `e` = the face's s-axis projected onto the tangent plane, rotated by `yaw = 2*PI*h15`. This has no pole singularity. `w = cross(up, e)`.
  - `sink = max(0.15 * s0, 0.6 m)`. The 0.6 m covers the card's documented 0.57 m height difference (`docs/terrain/unified/README.md:49-50`), so no rock base floats on the unified path.
- **Collision.** For query direction `n`, the ray is `q(t) = n * (R + t)`. In the rock frame each plane gives a bound on `t`, and the intersection of the bounds is `[t0, t1]`. If that is not empty, the surface is `t1`. Cost is O(M), with no triangle search. It replaces the barycentric loop in `rockHeight` (`rocks.js:48-61`).
- **API kept.** `boulderTop(body, n)` and `rockTop(body, n)` (`world3d.js:461-463`) keep their meaning, "km over `relief(n)`": `max(0, max over cellsNear of rockSurfaceKm - relief(n))`. So `craft.js:1032, 1163` and `rockdrive.js:26` don't change.
- **Picture.** Both paths draw `rockMesh(shape)` transformed by the pose, and nothing else.
  - The processor path draws it in `render.js detail()` in place of `rk.hi` / `rk.lo` (`:1967`).
  - The card path uses `sink.rocks` instancing (`:1970`).
  - Far LOD is the convex hull of the polytope's top vertices with its feet kept, so the silhouette tops match within the LOD rule. Collision always uses the full shape.
- **Correction to the research doc.** Research §1.3 proposed projecting an icosphere's vertices onto the planes. Triangles between vertices on different planes cut corners, so the mesh would sit inside the polytope by up to several cm at sharp edges, which breaks the < 1 cm promise. The exact face mesh avoids this and is cheap: at most 20 faces, built once per shape.
- **Uniqueness vs. instancing.** The card path uses a **per-world shape pool** (64 boulder and 32 stone shapes, chosen by `h14`) with per-instance yaw, tilt and anisotropic scale (0.75-1.3 per axis). Affine transforms map planes to planes, so collision stays exact. The processor path may build per-instance shapes, but it must use the pool too, so both paths match. See review question Q3.
- **Noise detail** (pits, strata, scree grain) is shading only, as normal perturbation, never in collision (research §1.5 rule 3).
- **Trees (stage 3).** Collision is a JS-only trunk cylinder `{ dir, radius, height }` from the same instance record. Branches never reach physics.

### 2.6 Parity tolerances (binding numbers)

| Pair | Tolerance | Where it is checked |
|---|---|---|
| JS twin height (`gpu-terrain-ref.js terrainAtRef`) vs `relief()` | < 1e-9 km (today) | `tests/gpu-terrain.test.mjs:131` |
| Card height vs `relief()` | <= 0.6 m worst over 500 directions per world (today 0.57 m) | `tools/terrain-gpu-check.mjs` |
| `rockSurfaceKm` vs ray-cast of the posed `rockMesh` (JS) | < 1 cm (target 1e-6 m) | new `tests/rocks-v2.test.mjs` |
| Card-drawn rock depth vs `rockSurfaceKm` | < 1 cm at 500 points per kind | extend `tools/terrain-gpu-check.mjs` |
| Scatter census JS vs card instance list | identical sets of `(f, ix, iy, k)` | new `tests/terrain-contract.test.mjs` |

### 2.7 Drainage on the cube-face lattice (v2)

- **Flow graph:** 6 faces x 128 x 128 = 98,304 cells (today 73,728, `terrain.js:290`). Cell direction comes from `cellCenterUV` plus `faceDir`. 8-neighbors come from the face grid and wrap through `faceNeighbor` at the edges. At a cube corner a cell has 7 neighbors, and the graph code takes a variable list. Priority flood, flow accumulation and lake detection (`terrain.js:345-370`) run unchanged on the graph.
  - The latitude **cuts** at `:376` (lakes > 72°) and `:395` (rivers > 78°) are removed.
  - The latitude **rain weighting** at `:343` stays, because it is climate, not lattice.
- **Carve raster:** 6 faces x (320 + 2*4)² RG32F, padded and blended across seams the way the plates' cube map already is (`terrain.js:228-252`, `SEAM = 0.075` at `:239`). That is 645 k texels against 524 k today. Line drawing (`seg`) and the blur (`:403`) run per face with padding exchange. `carve`, `rasterAt` and `riverAt` keep their signatures (direction in) and switch on `versionOf`.
- **Card:** `terrainParams` sends `riv` as a 6-layer `TEXTURE_2D_ARRAY` with a format tag. `gpu-terrain-glsl.js` `HEIGHT_LIB` gets a `carveCube` branch selected by a uniform. The JS twin in `gpu-terrain-ref.js` mirrors it. The v1 path stays for pinned worlds.
- **Slices:** `riversGen` keeps yielding about every 128 cells (`terrain.js:340`), so `tests/world-prep.test.mjs:45` ("each slice of every job is short") still holds.
- **Erosion output (v3, reserved):** `riversGen` will also emit `P.erosion`, a cube raster of height deltas (km) from 10-30 implicit stream-power iterations (`dh = -k A^m S^n dt`, Cordonnier et al.), added in `shape()` like `carve`. It is built once per world and costs nothing per frame. It needs its own version number because it moves heights.

### 2.8 Stage 3-4 extensibility hooks

    // src/flight/scatter.js (new, pure)
    registerScatterLayer({ id, off, cellM, dens, kinds, biomeK(body, dir, sample) -> 0..n, collide: 'polytope' | 'cylinder' | null, reachM, minVersion: 2 })
    cellsInPatch(body, layer, f, L, ix, iy, visit)   // exact block enumeration (K = N * 2^Ls nesting, 2.1)
    instanceAt(body, layer, f, ix, iy) -> null | { dir, yaw, scale:[sx,sy,sz], lean, shapeId, kind, seed }   // pure, cached per patch
    collidersNear(body, n, reachM, visit)            // every layer with collide != null, through cellsNear

- **Layers at v2:** boulder, stone, plant (today's three, now on the cube lattice). Stage 3 adds trees, outcrops, cliff chunks, per-cell craters and grass clumps as new registrations. None of them changes a lattice rule.
- **Per-patch instance buffers** are built in JS when a patch first appears and freed with it. LOD is chosen by size on screen with a dithered crossfade (`DECISIONS.md:76-78`), with impostors past the last mesh LOD.
- **Wind input (stage 3-4):** one per-frame uniform block from `weather.js windOf(sl, level)` (`weather.js:45`), plus a 64 x 64 gust texture scrolled along the wind. Sway phase comes from the instance `seed`. Wind is **visual only** and never read by collision.
- **Weather masks (stage 4):** per-world precipitation, wetness and snow history as a coarse cube raster (6 x 32 x 32 floats, a few channels), stepped on the weather clock (`wlead`, `savegame.js:59`). `surface()` reads it for wet, snow and puddle looks. Saves keep only the weather clock: the mask is recomputed, not stored.
- **Rivers as water (stage 4):** the v2 river raster's flow direction (a third channel) lets the water pass scroll along downstream.
- **Predicted-path prefetch (T3) in `world-prep.js`:** a new step in `prepTick` (`:49`) after the base jobs.
  1. Call `selectPatches` (`gpu-terrain.js:94`) for the eye extrapolated +1 s and +3 s along its velocity.
  2. Queue missing height layers and scatter instance lists.
  3. Run at most 8 height passes per frame within `PREP.budgetMs` (`:18`).

  Patch keys carry the version, so prefetching v2 for a world about to migrate is safe. This addresses the "first sight of 100 patches" hitch (`docs/terrain/unified/README.md:85`).

---

## 3. Files to touch and phased plan (PR-sized)

Each phase passes `node --test tests/*.test.mjs` and leaves the game playable. Phases 1-5 ship with `TERRAIN_CURRENT = 1`, so nothing changes for players until phase 6.

| Phase | Scope | Files | Behavior change |
|---|---|---|---|
| 0 | Contract doc | `docs/terrain/contract.md` (from sections 2.1-2.8), a `docs/DECISIONS.md` entry ("one lattice; per-world terrainVersion; migrate when not landed") | None |
| 1 | One cube-sphere module | new `src/flight/cubesphere.js`; `gpu-terrain.js` re-exports `FACES / faceDir / dirToFace` from it; `terrain.js:17, 151-155` import it | None (golden hashes unchanged) |
| 2 | Version plumbing and migration | new `src/flight/terrain-version.js`; `world3d.js` (`systemScene` sets the version; `terrainOf` passes it; `siteOf` memo reset); `terrain.js` (`terrainFor` / `peekTerrain` / `terrainJob` take the version, cache key); `world-prep.js` (`keyOf` + version, pre-build for a pending migration); `gpu-terrain.js` (`patchKey`, `terrainParams`); `savegame.js` (`packSession` / `unpackSession` `terrain.pins`); `src/ui/pilot.js` (`restore`, `lastMode` transitions, prep hook, `saveGame`) | None (every version is 1) |
| 3 | v2 scatter lattice | new `src/flight/scatter.js`; `world3d.js layerTop` v2 branch through `collidersNear`; `rockCleared(body, dir)`; `render.js detail()` v2 branch with a cube-cell `detailWindow` (keep the cached-window idea, `DECISIONS.md:22`) for boulder, stone and plant | v2 only |
| 4 | Polytope rocks on a slope pose | `rocks.js` (`rockShape`, `rockMesh`, `rockPose`, `rockSurfaceKm`, shape pool); `world3d.js boulderTop / rockTop` v2; `render.js` draws `rockMesh` (both paths); card rock instancing reads pose and pool | v2 only |
| 5 | Cube-face drainage | `terrain.js` (`riversGen` v2 graph and cube raster; `carve` / `rasterAt` / `riverAt` by version); `gpu-terrain.js terrainParams` (texture array + tag); `gpu-terrain-glsl.js` (`carveCube`); `gpu-terrain-ref.js` twin; the map painters read `riverAt` and don't change | v2 only |
| 6 | Flip | `TERRAIN_CURRENT = 2`; new v2 golden hashes beside the v1 goldens (both kept); README and TODO notes; real-card run of the drive-out | **Yes.** Unpinned worlds migrate |
| 7 | Stage 3 hooks live | `scatter.js` registry used by the unified path's instancing; T3 prefetch in `world-prep.js`; `docs/terrain/unified/README.md` "Known gaps" updated | Unified path only |
| 8 (later) | v3 erosion and wind | `riversGen` erosion delta, eroded fine octaves (JS and GLSL twins), gust texture and wind uniform block | v3 |

---

## 4. Verification and parity test plan

All tests are Node tests in `tests/`, matching the repo's `node --test tests/*.test.mjs`.

**New `tests/terrain-contract.test.mjs`**
1. *Cube lattice round trip:* for 10,000 seeded directions, `cellCenterUV(dirToFace(d))` contains `d`. `projectToFace(faceDir(f, u, v), f) == (u, v)` within 1e-12. Every `faceNeighbor` edge is symmetric.
2. *Nesting:* for random patches `(f, L <= Ls, ix, iy)`, `cellsInPatch` returns exactly the cells whose centers lie in the patch, and the union over the four children equals the parent.
3. *Ownership at seams:* place a query 0.2 cells from every face edge and cube corner. `cellsNear` finds each candidate instance exactly once, and the result matches a brute-force scan of all six faces' cells within reach.
4. *Pole check (G1):* count boulders per km² in latitude bands of 5° (including 80-90°) on three worlds (rocky 3,000 km, icy, earth_like).
   - v2: every band within ±10% of the global mean.
   - Mean nearest-neighbor east/north spacing ratio within 0.9-1.1.
   - v1 recorded as the "before" numbers: expected to fail above about 80°, documented, not asserted.
5. *Determinism:* `instanceAt` for the same `(seed, layer, f, ix, iy)` is equal across two fresh module loads. The census of a 2 km square is identical before and after a `setBodyVersion(2) -> (1) -> (2)` cycle.
6. *Existence uses integers:* a static check that `scatter.js` never compares `noise3` / `fbm3` output to a threshold (a grep-style assertion, like the shader-constant tests).

**New `tests/rocks-v2.test.mjs`**
1. *Exact mesh:* for 200 shapes per kind, every `rockMesh` vertex satisfies all planes within 1e-9 m, every face lies on one plane, and the mesh is closed and convex.
2. *JS collision vs mesh (< 1 cm):* for 500 seeded points per kind, on flat ground and on 10°, 20° and 30° slopes, `rockSurfaceKm` equals the radial ray-cast against the posed mesh triangles within 1 cm (expected about 1e-6 m).
3. *Slope fix (1.3):* the same test against the v1 path reproduces today's gap on a 20° slope (documented size), proving the test catches it.
4. *API kept:* `boulderTop` / `rockTop` is 0 away from rocks, equals `rockSurfaceKm - relief` on them, and `groundUnderLegs` (`craft.js:1163`) is unchanged in form.
5. *Pool and transform:* an anisotropic-scaled pool shape's collision equals that of the explicitly transformed planes.
6. *Rover:* port `tests/rocks.test.mjs:94` ("the rover drives over a rock") to v2 on a slope; the wheel heights follow the drawn faces.

**New `tests/terrain-version.test.mjs` (migration, pure, from fixture sessions)**
1. Old save (no `terrain`), ship `mode: 'landed'` on body X: after unpack, X is v1, every other body is v2, and `relief` / `rockTop` at the ship's six leg points equal v1 values exactly (compare with a `?terrainv=1` build).
2. Old save, ship in `normal` / `gravity` / `glide` / `docked` at a station: no pins, all bodies v2.
3. Rover deployed on X with the ship in orbit (`recall` / `roverFromHelm`): X is pinned. Suit on EVA on X: pinned. Landed at a base (`atBase`) on X: pinned.
4. Liftoff from pinned X with the rover stowed: while eye distance < 3 R the pin holds, and `relief` under the old landing spot doesn't change. Past 3 R, X migrates to v2 exactly once. A second `reconcilePins` is a no-op.
5. Lift off and land again on X below 3 R: no migration ever happens.
6. Save, load, save round trip: pins are kept, `validSave` is still true, and `v === 1`.
7. System jump: all pins are dropped; the destination's bodies are v2.
8. Bodies without relief (gas giants, water worlds) are never pinned, even when "landed" at a spire.

**Extended existing tests**
- `tests/savegame.test.mjs`: "a flight packed and unpacked through JSON is the same flight" (`:37`) also covers `terrain.pins`. "a broken or old save is turned down" (`:71`) still accepts a pre-terrain save.
- `tests/gpu-terrain.test.mjs`: the JS twin agrees with `relief()` (`:131`) for v1 **and** v2 worlds, at < 1e-9 km, including 500 directions above 80° latitude and 500 within 0.01 of a face edge.
- `tests/world-prep.test.mjs`: "built in slices is built whole" (`:23`), "each slice is short" (`:45`) and the golden map hashes (`:59`) for both versions. "The ground does not change under the player once low" (`:134`) also runs across a pending migration.
- `tools/terrain-gpu-check.mjs` (card, SwiftShader and the owner's RTX): v2 heights within 0.6 m, and card rock depth vs `rockSurfaceKm` within 1 cm.
- Golden run `drive-out` with `?terrain=unified` and boulders present, v2: it still reports its detours (P1-8's check).

---

## 5. Review questions and edge cases for Claude

1. **Migration timing.** The owner's rule makes a world *eligible* as soon as nothing of yours stands on it. This spec *applies* the change only when the eye is past 3 radii (or on load), so nothing pops near the player. Alternative: apply at liftoff and hide the change with the existing 2.5 s fade (`fadeRivers`, `terrain.js:323`), though rocks would still move. Which do you prefer?
2. **Rover left behind in another system.** Can the Beetle stay deployed on a world while the ship jumps out (`recall` flow)? If yes, pins must be keyed `<systemId>:<bodyId>` and kept across jumps. If a jump requires the rover stowed, current-system pins are enough.
3. **Rock uniqueness vs. exact parity.** A shape pool (64 + 32 per world) with affine variation keeps collision exact and instancing cheap. The TODO's "every rock unique" (`docs/TODO.md:76`) would need per-instance planes on the card (a texture row of up to 20 planes, about 80 floats each). Is the pool acceptable at 320 x 180, or should the card get per-instance planes (still exact, more upload)?
4. **`K = N * 2^Ls` vs exact cell size.** Power-of-two nesting makes cells 0.71x-1.41x the requested size per world, with density made up for. Is that variation OK for the look (rock *spacing* changes slightly between worlds), or do you want non-power-of-two `K` and a search-based `cellsInPatch`?
5. **Plants on the default path.** Moving plants to the cube lattice in v2 changes every living world's vegetation layout (visual only, no collision). Keep plants on latitude/longitude until stage 3 replaces them, or move them with rocks in v2?
6. **Slope pose blend.** 70% ground normal and 30% radial is a look call. Should cliff-adjacent rocks be culled above a slope limit instead, since stage 3 adds outcrops and cliff chunks for steep ground?
7. **Drainage resolution.** A 6 x 128² graph keeps today's cost. Is the 6 x 320² carve raster (645 k texels, about 5 MB RG32F) acceptable on the card next to the 4 MB equirect raster it replaces for v2 worlds, given a pinned v1 world and a v2 world can be live at once during migration?
8. **Settlement flats at migration.** `reliefOver` heights for *other* bases on a migrating world change (rivers move). Should base sites be excluded from carve (a flat mask in `carve`) so ports are stable across versions regardless?
9. **Default path retirement.** P1-8 recommended making unified terrain the default after its real-card run, with stage 3 targeting only that path. Phases 3-4 here update the default path's rocks too (needed for parity while it is still what the game uses). Confirm that, or freeze the default path at v1 rocks and run v2 only with `?terrain=unified`?
10. **Erosion as v3 vs. folded into v2.** Shipping stream-power erosion inside v2 avoids a second migration but makes phase 5 larger and its parity work harder. This spec keeps it separate. Do you agree?
11. **Waypoints and probes on migrating worlds.** Surface marks (`marks`, `savegame.js:60`) and probe landing points keep their directions. A rock may now stand on a mark. Fine as is, or should a mark clear a small radius of scatter (a `rockCleared` rule)?

---

*Grok Bot. Written by reading only. No code was run and no other file was edited. Line numbers are at `6f1c24d`.*
