# Terrain Stage 3, the Generators: Grok Bot spec, 2026-12-21

- **Reviewer:** Grok Bot
- **Date:** 2026-12-21
- **Timestamp:** 2026-12-22 03:32 PM CST (Central Time, America/Chicago)
- **Commit inspected:** `fad77948345a56cedb327a8e3318ea2c0d2de2d6` (head of `main` when this was written: "Answers to Grok Bot's second spec batch; owner's ocean decisions recorded")
- **Branch:** pushed to `grok/specs-2026-12-21`, not `main`. This is the only file added. No code, test, data or doc outside `claude_review/` was touched.
- **Status:** Proposed spec for Claude to review. Claude implements all code. Nothing here changes a player's world until the terrain contract and v2 have landed: stage 3 builds on them (`docs/TODO.md:20`, "Now" item 7).
- **Scope:** terrain stage 3, world scatter and craters (`docs/TODO.md:140-149`): the rock shape pool, trees from a pool per species, bushes and grass clumps, outcrops and cliff chunks, clustering by biome, slope, altitude and moisture, LODs by size on screen with a dithered crossfade, impostors, and crater decals with overlays. It also defines the vertex attributes the separate **Wind on Foliage and Grass** spec animates, and the surface slot that the **Weather on the Ground** spec (stage 4) shares. Left out: wind motion itself, rain, snow, wet surfaces and river flow, fauna, and model or art work in Blender beyond the converter contract.
- **How it was checked:** reading only, at the commit above, in the local clone. Read: `claude_review/Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_Batch2_2026-12-22.md`, `claude_review/Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_2026-12-22.md` (the terrain contract answers), `docs/TODO.md` ("Now", stage 3, stage 4), `docs/DECISIONS.md`, `claude_review/Space-Wanderer_Grok_Bot_Terrain_Contract_Spec_2026-12-21.md`, `claude_review/Space-Wanderer_Grok_Bot_Float_Frame_Spec_2026-12-21.md` (§3.4), `claude_review/Space-Wanderer_Grok_Bot_Oceans_Storms_and_Underwater_Spec_2026-12-21.md` (§3.1), `src/flight/rocks.js`, `world3d.js` (craters, rocks, slopes), `render.js` (`detail()`), `gpu-ground.js` (caps and instance packing), `gpu-terrain.js`, `gpu-terrain-glsl.js` (`craterRelief`, `surface()`), `gpu-terrain-materials.js`, `src/models/hdm.js` (`lodPlan`), `gpu-models-glsl.js` (`bayer4`, `vDith`), `src/render/celestial.js` (`craterSpots`, `groundBiome`, `FOV_REF`), `weather.js`, `docs/terrain/unified/README.md`, `docs/terrain/unified/stage2/README.md`, `docs/terrain/rock-slope-fix/README.md` and `docs/perf/rover-drive/README.md`.
- **Project rules followed:** the retro pixel look (320 x 180, 1.5x and 2x render scale; the look comes from rendering, not simpler models, `DECISIONS.md:74`), one GPU frame with zero readbacks, the float frame, a processor fallback, the RTX 3060 Ti as the target card, US English, the custom TerraForge engine, published algorithms and principles only, nothing copied from other games.

---

## 0. Summary (for the reviewer in a hurry)

1. **Stage 3 is a set of generator registrations on the terrain contract's scatter registry**, not a new placement system. Every tree, bush, grass clump, rock, outcrop and cliff chunk is a pure function of `(worldSeed, layer, face, ix, iy)` on the cube-face lattice (`K = N·2^Ls`), with stage 3 layer offsets `2931 + 977k` (Terrain Contract spec §2.2, §2.8). Nothing is stored per instance.
2. **Rocks:** a per-world pool of 64 boulder and 32 stone polytopes, built by the same generator in JS and in the Blender preview, instanced with per-instance yaw, tilt to the slope (the contract's 70/30 pose), anisotropic scale and sink depth. Surface detail (pits, strata, Voronoi cuts, cracks) is shading only and never moves the silhouette or the collision. Collision stays the contract's plane test, exact under affine transforms, **< 1 cm** drawn vs. felt, slopes included (Fix 0, `docs/DECISIONS.md:16-24`).
3. **Trees:** **space colonization** as the one generator, because the crown envelope is authored in Blender (an artist draws the shape a species grows into), the skeleton is plain geometry, and it is easy to reproduce exactly in JS. An L-system is kept only as an optional mode for spires and alien columns. 8 meshes per species, 2-4 species per biome, from a JSON parameter set exported by a new `tools/blender/scatter2json`. Vertex attributes carry the branch hierarchy (parent pivot, branch order, phase) for the wind spec.
4. **Bushes and grass:** clump meshes sized so a blade is at least one picture pixel wide where it is drawn, clumped by a shared noise so fields have patches, with the same gust attributes grass and trees share.
5. **Outcrops and cliff chunks** stand where the slope passes the rock cull limit (Claude's answer 6 to the contract). They are convex polytopes too, so collision is the same exact plane test. A chunk is embedded so every edge that meets the ground is buried, with a polygon offset to stop Z-fighting on the buried faces.
6. **LODs** follow the pinned rule: switch only where the two levels differ by under 0.5 render pixel, with a middle level at about 40% of LOD0, hysteresis `LOD_DEAD` 0.04 and a dithered crossfade through the existing `lodPlan` / `bayer4` / signed `vDith` path. Far trees, outcrops and cliffs become octahedral impostors with depth, so they sit correctly in the depth buffer and take haze. **LOD never changes collision.**
7. **Craters:** the height stays `craterRelief` (JS `world3d.js:412-420`, GLSL `gpu-terrain-glsl.js:163-176`). Decals add only color, normal and material through the reserved slot in `surface()` (`gpu-terrain-glsl.js:369-371`), so physics and picture share one height. Small per-cell craters join the big `craterSpots` list (`src/render/celestial.js:441`) as a decal-only layer capped per pixel.
8. **Cost target on the RTX 3060 Ti:** stage 3 scatter at or under 3.0 ms GPU and 1.5 ms CPU per frame at 2x, zero readbacks, all instance buffers built in JS from the seed.

---

## 1. What exists today, and what stage 3 builds on

### 1.1 Decisions already made (binding)

| Decision | Where |
|---|---|
| Terrain contract first, then v2 on the unified path, then stage 3 on the cube-face lattice | `docs/TODO.md:20` |
| Rocks and scatter use seeded shapes shared by JS and GLSL on the cube-face lattice (`terrainVersion` 2) | `docs/DECISIONS.md:286` |
| Rock pool 64 + 32 shapes per world, per-instance scale, rotation, tilt, depth, shader-only surface detail that does not change the silhouette (owner confirmed) | `docs/DECISIONS.md:304`, `docs/TODO.md:144` |
| Generated, not stored; Blender designs and previews; parameters exported to JSON; the same generator in Blender (Python) and the game (JS), checked against each other | `docs/TODO.md:143` |
| No visible LOD popping: by size on screen at the actual render scale, hysteresis, dithered crossfade | `docs/DECISIONS.md:86-87` |
| Pinned: switch only under about 0.5 px of difference; add a middle LOD at about 40% of LOD0 | `docs/TODO.md:149` |
| Plants move with rocks in v2; the default path is frozen at v1 apart from Fix 0; v2 runs only with `?terrain=unified` | Claude's contract answers 5 and 9 |
| Scatter rocks culled above a slope limit; steep ground gets outcrops and cliff chunks; keep the 70/30 slope pose | Claude's contract answer 6 |
| `rockCleared` clears scatter around surface marks, probe points and landing sites | Claude's contract answer 11 |
| The v2 cube-face lattice removes the date-line seam Fix 0 left | `docs/TODO.md:15` |
| Weather sampling goes in a new `weather-field.js`, rules stay in `weather.js`, 10-minute tick with a crossfade | Batch 2 answers, oceans 1 and 3 |

### 1.2 Today's code

- **Rocks:** `rockOf` (`rocks.js:16`) makes a faceted lump per cell (feet, shoulders, crown). Collision is `rockFrame` / `rockOffsetM` / `rockSurfaceKm` (`world3d.js:442-454`) on the latitude/longitude `ROCK_LAYERS` (`world3d.js:431`: boulder 40 m cells, density 0.32; stone 7 m, 0.45). Fix 0 made felt and drawn agree from the rock center's ground (`docs/terrain/rock-slope-fix/README.md`). `rockCleared` (`world3d.js:433-440`) drops rocks in the sea on a living world and inside city flats.
- **Plants:** crossed blades; a plant with `h2 > 0.8` is a "tree" with a 3-face crown (`render.js:1993-1994`). Stage 3 replaces these on v2 worlds.
- **Card caps:** `MAX_ROCKS` 4096, `MAX_PLANTS` 4096, `MAX_SHAPES` 1536, `INST_TEXELS` 5 per instance (`gpu-ground.js:38-44`). `packRock` / `packPlant` (`gpu-ground.js:376-392`) write position, frame, size, color.
- **Unified surface:** it does not draw rocks or plants yet (`docs/terrain/unified/README.md:81`). Stage 2 materials are Blender nodes converted by `tools/blender/mat2glsl`, baked on the card (`gpu-terrain-materials.js:1-8`). The stage 2 notes say `SurfIn` carries the patch lattice cell and that stage 3 wants a per-patch cell hash and the material weights (`docs/terrain/unified/stage2/README.md:97`).
- **Craters:** `craterSpots` (`src/render/celestial.js:441`) returns none for gas and ice giants, ammonia, earth-like, water and icy worlds, and 9 craters of angular radius 0.06-0.18 otherwise, or a look's own list. `craterRelief` stamps each as a bowl 1/20 of its width deep, capped by relief, with a raised rim (`world3d.js:412-420`, `gpu-terrain-glsl.js:163-176`). The crater table holds `MAX_CRATERS` 160 (`gpu-terrain.js:190`). `surface()` reserves the stage 3 crater decal slot (`gpu-terrain-glsl.js:369-371`).
- **LOD:** `lodPlan` with `LOD_DEAD` 0.04 and band 0.25 (`src/models/hdm.js:75-92`); `vDith` (`gpu-models-glsl.js:79`), `bayer4` (`:343`) and the screen-door discard (`:365`).
- **Lens:** `FOV_REF` 1.25, so `FOCAL_REF` = 160 / tan(0.625) ≈ **221.8 px** at 320 wide (`src/render/celestial.js:14-15`). Render scales 1, 1.5, 2, 3.
- **Performance:** RTX 3060 Ti drive-out median 32.6 ms, parked 22-25 ms (`docs/perf/rover-drive/README.md:3`). The processor work near the ground is the bottleneck, and "the rocks' and plants' notes a frame (`render.js detail`, `gpu-ground.js packPlant`: 1,300 a frame)" is on the list of what is left (`docs/TODO.md:125` area).
- **Contract files** (`cubesphere.js`, `scatter.js`, `terrain-version.js`, `docs/terrain/contract.md`) do not exist yet. Every phase below assumes they land first.

---

## 2. Common ground: registries, layers and instance records

### 2.1 Stage 3 layers on the contract's registry

`scatter.js` (contract §2.8) gets these registrations. Offsets follow `2931 + 977k`.

| k | Layer id | Offset | Requested cell | Collider | Notes |
|---|---|---|---|---|---|
| 0 | `tree` | 2931 | 9 m | trunk cylinder | living worlds and worlds with bio signals |
| 1 | `bush` | 3908 | 4 m | none | |
| 2 | `grass` | 4885 | 1.5 m | none | near the eye only; card and processor both |
| 3 | `outcrop` | 5862 | 28 m | polytope | slope above the rock cull limit |
| 4 | `cliff` | 6839 | 60 m | polytope | steep faces, escarpments |
| 5 | `craterSmall` | 7816 | 120 m | none (decal only) | airless and thin-air worlds |
| 6 | `spire` | 8793 | 22 m | polytope | per-planet looks: ice spires, lava rock columns |

Boulder (offset 0), stone (977) and plant (1954) are v2's layers. On a v2 world stage 3 keeps boulder and stone (new pool shapes, §3) and retires the plant layer in favor of `tree`, `bush` and `grass`.

**Sub-draws.** The contract fixes k = 11-15 for jitter u, jitter v, size, shape and yaw. Stage 3 adds, per layer, k = 16 lean, 17 tilt direction, 18 sink, 19 species or look, 20-23 anisotropic scale and variation, 24 wind phase seed. Shape planes keep 300+.

### 2.2 The instance record

`instanceAt(body, layer, f, ix, iy)` (contract §2.8) returns, for stage 3 layers:

    { layer, f, ix, iy,
      dir,                     // unit, body-fixed; jittered inside the cell (contract §2.2 rule 4)
      yaw, lean, tiltDir,      // radians
      scale: [sx, sy, sz],     // 0.6-1.4 overall, anisotropic per axis within 0.75-1.3 (TODO placement)
      sink,                    // meters sunk into the ground
      shapeId, species, variant, // pool indices
      seed,                    // 32-bit; drives shader variation and wind phase
      lodKey }                 // stable id for per-instance LOD hysteresis

All fields come from integer hashes of `(ix, iy, layerSeed)`. Floats only scale probabilities and positions, never decide existence (contract §2.2 rule 2).

**Stable identity.** `lodKey` is `hash(ix, iy, layerSeed + 31)`. The LOD hysteresis memory (`last` in `lodPlan`) is keyed by it, so an instance keeps its crossfade state when its patch is rebuilt or the eye crosses a patch or face edge.

### 2.3 Instance buffers per patch

- When a unified patch first appears, JS enumerates its cells with `cellsInPatch` for each layer whose cell size is not smaller than the patch's own screen-driven detail needs, evaluates `instanceAt`, and packs the result into an instance buffer owned by the patch.
- Positions are **patch-local meters** computed in float64 (contract §2.2 rule 6). The card never gets lattice u/v.
- Buffers are built in `world-prep.js` slices (the contract's predicted-path prefetch, §2.8) with a per-frame budget of **1.0 ms** for scatter, and freed with the patch.
- One draw call per (layer, shape or species variant, LOD) per frame, gathered across patches into a shared instance range. Target: at most **120 scatter draw calls** a frame (§9).
- **Zero readbacks:** nothing the card computes decides placement, LOD lists or culling of colliders. LOD selection can run in the vertex shader from the instance's size, or per instance on the CPU; either way no pixel or buffer is read back.

### 2.4 Instance packing (card)

Keep `INST_TEXELS` 5 (20 floats) per instance so the existing table layout holds. Proposed layout:

| Texel | xyz | w |
|---|---|---|
| 0 | patch-local position (m) | shape / variant index |
| 1 | e axis (yaw and scale x) | scale z (height) |
| 2 | w axis (yaw and scale y) | sink (m) |
| 3 | up axis (tilted pose) | seed (24 bits as float, exact) |
| 4 | color tint rgb | packed: lean (8 bits), LOD hint and flags (species kind, wind class) |

The frame axes carry the anisotropic scale, as `packRock` already carries a frame (`gpu-ground.js:376-385`). A shader reads scale from the axis lengths. This keeps the pose exactly the JS pose: the same three axes JS uses for collision.

---

## 3. The rock shape pool

### 3.1 Pool contents

- **Per world:** 64 boulder shapes and 32 stone shapes, generated once from the world seed when the world is prepared (`world-prep.js` slice), cached with the body, freed on a version change (`setBodyVersion`).
- **Per-planet looks:** a look may pick a **shape family** (rounded, slabby, columnar, spiky, blocky) and a detail family (pitted, striated, vesicular lava, fractured ice). Families only change the generator's parameter ranges, so the pool size stays 64 + 32.
- **Size ranges** keep today's `rockOf` ranges (`rocks.js:20`): boulder foot 2-11 m, stone 0.2-0.8 m, scaled per instance.
- **Pool index:** `shapeId = floor(h14 * 64)` for boulders, `floor(h14 * 32)` for stones.

### 3.2 Shape generation (shared JS and Blender Python)

1. Start with a seeded ellipsoid: axes from `s0`, `peak` (0.3-0.75 of `s0`), elongation 0.68-1.38, as in `rockOf`.
2. Bound it with **8-14 planes**: face normals from a jittered Fibonacci sphere, offsets from the ellipsoid's support.
3. Add **2-6 cut planes** through seeded points (the Voronoi cuts the TODO names).
4. Intersect half-spaces to get the exact faces (`rockMesh`, contract §2.5). Keep the result convex and closed; reject and reseed a shape with fewer than 6 faces or a degenerate face.
5. Record `s0`, `peak`, `reach`, and a low-poly hull for far LOD.
6. **Quantize** plane normals and offsets to 1e-6 relative units after generation, so the JS and Python generators, which may differ in the last bits of `sin`/`cos`, produce identical planes. The hash is integer, so only trigonometry can differ.

**Blender side.** A new `tools/blender/scatter2json` add-on previews the pool from the exported parameters (Python port of steps 1-5, same integer hash), and exports a rock family JSON:

    {
      "format": "sw-scatter", "version": 1, "kind": "rockFamily",
      "id": "rounded_basalt",
      "planes": { "min": 8, "max": 14, "jitter": 0.22 },
      "cuts": { "min": 2, "max": 6, "depth": [0.08, 0.25] },
      "peak": [0.30, 0.75], "elong": [0.68, 1.38],
      "instance": { "scale": [0.6, 1.4], "aniso": [0.75, 1.3], "sinkFrac": [0.12, 0.35] },
      "detail": { "family": "pitted", "pitScaleM": 0.35, "strataM": 0.8, "crackScaleM": 1.2, "strength": 0.6 },
      "material": "rock_basalt"
    }

The game reads these JSON files as data; the pool itself is generated at runtime, never stored as meshes.

### 3.3 Per-instance transform and pose

- **Yaw** `2π·h15`.
- **Tilt:** the contract's pose. `up` blends 70% ground normal and 30% radial (contract §2.5), plus a small seeded lean of up to 4° for irregularity. Tilt to the slope means a slab lies with the slope.
- **Scale:** overall 0.6-1.4 times the shape's size draw, times per-axis 0.75-1.3.
- **Sink:** `sink = max(sinkFrac · s0, 0.6 m)` with `sinkFrac` 0.12-0.35, never below the contract's 0.6 m floor that covers the card's 0.57 m height difference.
- **Slope cull:** scatter rocks are left out where the slope at the cell center (from `fine = false` heights, `slopeAt` pattern `world3d.js:485`) exceeds **32°**. From 26° to 32° density fades linearly, so the edge of a rock field is not a line. Outcrops take over above 26° (§6).

### 3.4 Collision parity (< 1 cm)

- An affine transform maps planes to planes: for `x' = A x + b`, a plane `n·x = d` becomes `(A⁻ᵀ n)·x' = d + (A⁻ᵀ n)·b`. JS transforms the pool shape's planes once per instance (or per query from cached transformed planes) and runs the contract's O(M) slab test along the radial ray. Because the transform is affine and the mesh is the transformed exact faces, the drawn and felt surfaces are the same set, to float precision.
- **Float32 on the card:** instance axes are uploaded as float32. The worst error from float32 axes at patch-local coordinates within a few km is far under 1 mm, so the 1 cm budget holds. The test in §11 checks it.
- **Shader-only detail:** pits, strata, cracks and grain perturb the normal and albedo in the fragment shader. They are faded by the pixel footprint (mip-style) so they don't shimmer at 1x, and they are clamped so the lit result never suggests a silhouette change: no alpha cutout on rocks, and the depth written is the mesh's.
- **Far LOD:** the convex hull of the top vertices with the feet kept (contract §2.5). Collision always uses the full shape. A far LOD may differ from the full shape by at most the LOD rule's 0.5 px on screen, which at the switch distance is more than 1 cm in meters only when far away; the collision is never taken from the LOD mesh.
- **Stones** under about 0.3 m are not felt by the rover's wheels as obstacles in practice, but they stay in `rockTop` as today so nothing changes in behavior.

### 3.5 Pebbles

The stage 2 note asks for 5-50 cm stones (`docs/terrain/unified/stage2/README.md:93`). Those are smaller than a picture pixel beyond a few meters, so stage 3 draws them as **material detail** (a stochastic stone pattern in the ground material) and not as instances, except within about 8 m of the eye where a stone is over a pixel. This keeps instance counts down and avoids speckle.

---

## 4. Trees: a pool per species

### 4.1 Generator choice: space colonization

**Recommendation: space colonization** (Runions, Lane and Prusinkiewicz, 2007) as the tree generator, with an L-system mode only for shapes that grow by rule (spires, coral-like alien columns).

| Criterion | Space colonization | L-system |
|---|---|---|
| Artist control in Blender | High: the artist models a crown envelope mesh (or paints attraction volume); the tree grows to fill it | Indirect: rule strings and angles; envelope needs extra pruning rules |
| Determinism JS vs Python | Same attraction points from the integer hash; growth is nearest-neighbor geometry with ties broken by index | Same, but string rewriting order and stochastic rules need care |
| Mesh output | Nodes and parent links: a skeleton ready for tubes, LODs and wind hierarchy | Same after interpretation |
| Species variety | Envelope + a few growth parameters | Rules per species, more authored text |
| Cost | O(points × nodes) per iteration; hundreds of nodes, fine in the background | Cheap |

Space colonization fits "parameters authored in Blender" best: the envelope is a Blender object, exported as a small convex or closed mesh in the JSON.

### 4.2 Growth algorithm (normative, so JS and Python agree)

1. **Attraction points:** `P` points (default 600-1,500 per species) inside the envelope, from the integer hash mapped to floats, kept if inside the envelope mesh (ray parity test with a fixed tie rule on faces).
2. **Trunk start:** nodes along the trunk to `trunkFrac · height`.
3. **Iterate:** each point attracts its nearest node within `influenceRadius` if within `killRadius` it is removed. A node grows a child of length `stepLen` in the mean direction of its attracted points, plus tropism (gravity/light bias) and a seeded jitter. Ties for nearest node go to the lowest node index.
4. **Stop** when no points remain, after `maxIter`, or when node count passes `maxNodes`.
5. **Radii:** pipe model, `r_parent^n = Σ r_child^n` with `n` 2-2.5, leaf tips `tipRadius`.
6. **Mesh:** tubes with `sides` 5-7 for LOD0, 4 for LOD1, 3 for LOD2; leaves as cards or small clusters at tips, `leafCount` per tip, card size from `leafSizeM`.
7. **Quantize** node positions to 1 mm after growth, so JS and Python outputs match bit for bit after quantization.

**Pool:** 8 variants per species (seeds 0-7 of the species seed), generated in the background in `world-prep.js` slices, cached per world. Instance `variant = floor(h14 · 8)`. Per-instance shader variation (bend, lean, crown squash, leaf color jitter; `docs/TODO.md:145`) makes 8 variants read as many.

### 4.3 Species and biomes

| Biome (from climate) | Species (suggested) | Variants |
|---|---|---|
| Tropical wet | broadleaf canopy, palm-like | 8 each |
| Temperate wet | broadleaf, conifer | 8 each |
| Temperate dry / savanna | flat-crown, shrub-tree | 8 each |
| Boreal / cold | conifer, sparse | 8 |
| Alien flora (bio-signal worlds) | 2-3 alien species per look | 8 each |
| Ice | none (ice spires use `spire`) | |

A world's species list is picked from its type and look. Trees need `life` as `detail()` defines it today (`render.js:1916`).

### 4.4 JSON schema (species)

    {
      "format": "sw-scatter", "version": 1, "kind": "treeSpecies",
      "id": "temperate_broadleaf",
      "generator": "spaceColonization",          // or "lsystem"
      "heightM": [7, 14],
      "envelope": { "verts": [[x,y,z], ...], "faces": [[i,j,k], ...], "units": "m" },
      "growth": {
        "attractionPoints": 900, "influenceRadiusM": 4.0, "killRadiusM": 0.9,
        "stepLenM": 0.35, "trunkFrac": 0.28, "tropism": [0, 0, 0.15],
        "jitter": 0.08, "maxIter": 220, "maxNodes": 1400
      },
      "radii": { "tipRadiusM": 0.025, "pipeExp": 2.3, "trunkRadiusM": 0.28 },
      "tube": { "sides": [7, 4, 3] },
      "leaves": { "mode": "cards", "perTip": 3, "sizeM": [0.35, 0.6], "cluster": "broadleaf" },
      "wind": { "trunkStiffness": 0.8, "branchStiffness": [0.6, 0.35, 0.2], "leafFlutter": 0.5 },
      "collision": { "trunkRadiusM": 0.3, "trunkHeightFrac": 0.9 },
      "lod": { "midFrac": 0.4, "lowFrac": 0.15 },
      "material": { "bark": "bark_oak", "leaf": "leaf_broadleaf" },
      "lsystem": null
    }

For `generator: "lsystem"`, `lsystem` holds `{ axiom, rules: {..}, angleDeg, iterations, stochastic: false }`; stochastic rules are not allowed, so results stay deterministic.

### 4.5 Vertex attributes for the wind spec

Every tree vertex carries, in addition to position, normal and uv:

| Attribute | Type | Meaning |
|---|---|---|
| `aBranch` | vec4 | xyz: pivot of the branch this vertex belongs to (model space, m); w: branch order (0 trunk, 1, 2, 3+) |
| `aHier` | vec4 | x: distance along the branch from its pivot (m); y: branch length (m); z: phase seed 0-1 (per branch, hashed from branch id); w: stiffness 0-1 |
| `aLeaf` | vec2 | x: leaf flag and card coordinate along the leaf 0-1; y: per-leaf phase 0-1 |

This lets the wind spec bend the trunk (order 0), bend each branch about its own pivot, and flutter leaves with a per-branch and per-leaf phase, all in the vertex shader. Attributes are packed as normalized 16-bit where range allows (pivot in model space within ±32 m at 1 mm).

### 4.6 Tree collision

A JS-only trunk cylinder `{ dir, radius, height }` from the same instance record (contract §2.5). Radius = species `collision.trunkRadiusM` × instance scale xy. Branches and crowns never reach physics. Trunks are obstacles for the Beetle and on foot; the collision registry exposes them through `collidersNear`.

### 4.7 Per-instance variation

Yaw full range, scale 0.6-1.4, lean a few degrees (`docs/TODO.md:147`), crown squash ±10% in height, leaf color jitter ±8% from the seed. None of this changes the trunk collider beyond the scaled radius.

---

## 5. Bushes and grass clumps

### 5.1 Pools

- **Bushes:** 6 shapes per species, 1-3 species per biome, generated as small space-colonization shrubs (height 0.4-2.0 m) or as card clusters for dry scrub. No collision.
- **Grass clumps:** 4 clump meshes per grass type. A clump is 5-9 blades, each blade a tapered strip of 2-3 segments, clump footprint 0.3-0.8 m, height 0.15-0.7 m.
- **Per-planet looks:** alien ground cover (fronds, fungal caps, crystal tufts) uses the same clump slots with different meshes.

### 5.2 Pixel clarity at 320 x 180

A blade drawn thinner than one picture pixel shimmers as the camera moves, because coverage flips between frames. Rules:

1. **Minimum blade width on screen: 1.0 render pixel.** Blade width in meters is `max(authoredWidth, dist / (FOCAL_REF · scale) · 1.0)`. The vertex shader widens blades with distance up to 2.5x, and fades alpha-tested coverage so the widened blade keeps its average brightness. At 1x, one pixel is `d / 221.8` m: at 30 m, 13.5 cm.
2. **Clumps, not single blades.** Beyond about 25 m (1x) clumps drop to 3 blades, then to a single crossed card, then fade into the ground material's own animated shading (the TODO's wind note: "fades into the ground material's own animated shading farther out", `docs/TODO.md:146`).
3. **Alpha test, not alpha blend,** with a coverage threshold that keeps the same share of pixels across mips (alpha-to-coverage is not assumed). The threshold is adjusted by mip so distant clumps don't thin out.
4. **No sub-pixel motion from placement:** clump positions come from the lattice, so they don't crawl when patches change LOD.

### 5.3 Placement and density

- Grass uses the 1.5 m cell, so up to about 0.44 clumps per m² at density 1. Density follows the ground material weights (`matWeights`, stage 2 note) for grass and soil, moisture, slope (none above 25°) and altitude (none above the tree line plus a margin).
- Bushes use the 4 m cell, denser at forest edges and under sparse trees, rarer in dense forest (light), following §7.
- Grass is drawn only within **60 m** of the eye at 1x (90 m at 2x), bushes within 250 m. Beyond that, the ground material carries the look.

### 5.4 Wind attributes

| Attribute | Meaning |
|---|---|
| `aBend` | x: height fraction 0 at root, 1 at tip; y: stiffness; z: per-clump phase; w: per-blade phase |
| `aRoot` | root position in clump space, so a blade bends about its root |

The gust texture and wind uniforms are the wind spec's. This spec only guarantees the attributes exist and are identical on both paths.

---

## 6. Outcrops and cliff chunks for steep ground

### 6.1 Where they stand

- **Slope source:** slope at the cell center from `fine = false` heights (contract §2.2 rule 2), so placement doesn't depend on patch LOD.
- **Outcrops:** slope 26-50°. Density rises from 26° and peaks near 38°.
- **Cliff chunks:** slope above 45°, on faces where the terrain drops steeply over at least 8 m of height. On worlds with no natural steep faces (the TODO notes no generated world has a face over about 20°, `docs/TODO.md:188`), cliff chunks appear only where a settlement's level or a future cliff generator makes one, so this layer costs nothing on most worlds today.
- **Aspect clustering:** outcrops prefer faces aligned with the local strata direction (a per-world seeded direction), so they form bands, not dots.

### 6.2 Shape

- Outcrops and cliff chunks are **convex polytopes** from the same generator as rocks (§3.2), with families that are elongated and slab-like: 16 outcrop shapes and 8 cliff chunk shapes per world, generated with the rock pool.
- Size: outcrops 3-14 m, cliff chunks 8-40 m wide.
- Pose: aligned to the ground normal (the 70/30 blend), yaw free, tilted so the long axis follows the contour.

### 6.3 No floating edges

A chunk that meets the terrain must have every boundary edge buried. Rule:

1. Compute the ground height under the chunk's footprint at the footprint's vertices and center, from `relief()` in JS (the same height the card draws, within the 0.6 m card tolerance).
2. Set `sink` so the chunk's lowest footprint edge is at least `max(0.6 m, 0.1 · height)` below the **lowest** ground sample under the footprint, plus the slope drop across the footprint.
3. The part below ground is never visible; faces that cross the ground do so below the surface.
4. Test (§11): sample the chunk's boundary loop; every boundary point must be below `relief()` at that point by at least 0.1 m.

### 6.4 No Z-fighting

- Buried faces can be coplanar with nothing visible; where a chunk face is nearly coplanar with the terrain and crosses it at a shallow angle, depth precision can flicker. Use `gl.polygonOffset(1.0, 1.0)` for outcrop and cliff draws, pushing them slightly toward the eye, or keep the sink margin above so crossings are clean.
- The card's depth is the unified surface's; scatter draws into the same depth buffer in scene step 1.

### 6.5 Collision parity

Outcrops and cliff chunks are polytopes, so `collidersNear` tests them with the same plane test as rocks, with the same affine transform rule. Drawn vs felt < 1 cm. The Beetle can climb a low outcrop as it climbs a boulder; a cliff chunk is a wall. LOD never changes the collider.

---

## 7. Clustering by biome, slope, altitude and moisture

### 7.1 Inputs, sampled at the cell center

| Input | Source | Notes |
|---|---|---|
| Biome | climate: temperature and rain (`groundBiome`, `src/render/celestial.js:600`), or the world type for worlds without climate | sampled at the cell center direction |
| Moisture | climate rain, plus distance to rivers and lakes from the v2 drainage raster, plus the ground's wetness | static climate; stage 4 weather wetness is visual only and never moves scatter |
| Altitude | `relief()` with `fine = false`, over the sea level | tree line from temperature |
| Slope | `slopeAt` pattern on `fine = false` heights | |
| Material weights | stage 2 `matWeights` equivalent in JS | rock, soil, sand, grass |

All inputs are JS functions of direction, so placement is identical on both paths and on reload.

### 7.2 Probability

    p = min(0.95, dens · typeK · cellAreaM2 / cellM² · biomeK · slopeK · altK · moistK · clusterK · assocK)

Each K is in [0, 1.5]. Existence: `hash(ix, iy, layerSeed) < p`.

- **clusterK:** a low-frequency seeded noise on the unit sphere (about 150-400 m wavelength) mapped to 0.3-1.5, so stands and clearings form. Because it is a smooth field sampled at cell centers, not a threshold on noise for existence, the integer-hash rule holds.
- **assocK, associations:**
  - stones denser near boulders and outcrops (talus): `assocK` up to 1.5 within 12 m of an outcrop cell that holds one, checked by looking at the coarser outcrop layer's cells near the stone's cell.
  - bushes under and around trees: bushes denser near tree cells, up to 1.4.
  - grass thinner under dense tree canopy (shade), down to 0.3.
  - Associations only read coarser or equal layers, so there is no cycle and evaluation order is fixed.

### 7.3 Exclusions (`rockCleared`, extended)

The contract's `rockCleared(body, dir)` becomes `scatterCleared(body, dir, layer)`, keeping its rules (no scatter in the sea on living worlds, none in city flats) and adding Claude's answer 11:

- **Surface marks:** clear radius 6 m for trees and outcrops, 3 m for rocks.
- **Probe landing points:** 8 m.
- **Landing sites** (where the ship last touched down, and bases): 25 m for trees and outcrops, 10 m for rocks; bases already have flats.
- Grass and bushes may stay inside the small radii if they don't hide a marker; review question.

Clearing is a JS test used by both drawing and collision, so what is drawn is what is felt.

### 7.4 Determinism and readbacks

- Same seed, same spot, same instance, across sessions and machines (quantized generators).
- Instance lists are built in JS; the card receives buffers. No readback.

---

## 8. LODs by screen size, dithered crossfade, impostors

### 8.1 Screen size

Projected height in **render pixels**:

    px = H_m · FOCAL_REF · renderScale · lensK / dist_m,    FOCAL_REF ≈ 221.8

`lensK` is the field-of-view factor (`glasshud.js:26`). Because `px` is in render pixels, a higher render scale makes an object more pixels tall, so LOD switches happen farther away, as the pinned rule asks.

### 8.2 Levels

| Level | Content | Triangles relative to LOD0 |
|---|---|---|
| LOD0 | full mesh | 100% |
| LOD1 (middle) | reduced | about 40% (pinned) |
| LOD2 | coarse | about 15% |
| Impostor | octahedral multi-view | 2 triangles (quad) |
| Culled | under 0.75 px projected height | 0 |

LOD1 and LOD2 are generated by the same generators (fewer tube sides, merged branches, fewer leaves), not by a generic simplifier, so silhouettes stay.

### 8.3 Thresholds from the 0.5 px rule

Switch from level A to B when the maximum silhouette difference between A and B, projected, is under **0.5 render px**. For a level whose silhouette error is `ε` meters:

    dist_switch = ε · FOCAL_REF · renderScale · lensK / 0.5

Example: a 12 m tree whose LOD1 differs from LOD0 by at most 0.12 m switches at 0.12 · 221.8 · 1 / 0.5 ≈ **53 m** at 1x, 80 m at 1.5x, 106 m at 2x. Each pool mesh stores its measured `ε` against the next level (computed offline when the pool is generated, by comparing silhouettes from 16 view directions), so thresholds are per shape, not guessed. Where `ε` is unknown, use the fallback table:

| Kind | LOD0 → LOD1 at px height | LOD1 → LOD2 | LOD2 → impostor |
|---|---|---|---|
| Tree | 64 | 28 | 10 |
| Rock (boulder) | 40 | 16 | 6 |
| Outcrop / cliff | 56 | 24 | 8 |
| Bush | 24 | 10 | (card) |

These fallback numbers are starting values to be checked against the measured `ε` in the PR.

### 8.4 Crossfade and hysteresis

- Reuse `lodPlan` (`src/models/hdm.js:84-92`): band 0.25 of the threshold, hysteresis `LOD_DEAD` 0.04.
- The finer level writes `vDith = +t`, the coarser `-t`; the fragment shader discards by `bayer4` (`gpu-models-glsl.js:343, 365`). The two levels' kept pixels are complementary, so coverage is full.
- **Per instance, not per patch:** each instance has its own size and distance. The LOD share is computed in the vertex shader from the instance's distance and size, with hysteresis stored per instance in a small CPU-side map keyed by `lodKey` only if CPU selection is used. Preferred: compute LOD in the vertex shader without hysteresis state, and rely on the wide band (0.25) so small camera motion doesn't flip levels; add hysteresis only if tests show flicker.
- **Dither and the float frame:** the screen door is a discard in scene step 1, before haze, bloom, tone and the final palette dither (Float Frame spec §3.4). It does not interact with the palette dither except that both are ordered patterns; the 4 x 4 Bayer is the same one the models use, so the patterns align.
- **Impostor crossfade** uses the same screen door.

### 8.5 Impostors

- **Octahedral impostors:** for each pool mesh, render the mesh from views on a hemi-octahedral grid, **6 x 6 views** for trees (upper hemisphere plus a little below), **4 x 4** for rocks and outcrops. Each view stores albedo, normal and depth in an atlas tile of **32 x 32** texels for trees, 16 x 16 for rocks.
- **Runtime:** a camera-facing quad (or the octahedral frame), picking the 3 nearest views and blending them by barycentric weights with depth-aware correction, so parallax is small.
- **Depth:** the impostor writes depth from its stored depth, so it is occluded correctly by terrain and other scatter and receives haze.
- **Generation:** impostors are baked **on the card** at pool build time into atlas textures (render to texture, no readback), like stage 2 material baking (`gpu-terrain-materials.js:2-4`). Nothing is stored on disk.
- **Wind on impostors:** far trees sway as a whole by a small quad shear from the wind spec; leaf flutter is not visible at impostor size.
- **Memory:** 8 tree variants × 36 views × 32² × (albedo RGBA8 + normal+depth RGBA8) ≈ 8 × 36 × 1024 × 8 B ≈ 2.4 MB per species; 4 species ≈ 9.4 MB. Rocks: 64 × 16 × 16² × 8 B ≈ 2.1 MB. Total stage 3 impostor memory under **16 MB**.

### 8.6 Draw calls and budgets

- Instances grouped by (layer, pool mesh, LOD). With 8 variants × 3 mesh LODs per species and 4 species, trees are at most 96 groups, but most frames see far fewer; merge variants into one buffer with the variant index per instance, so **one draw per (species, LOD)**.
- Target: ≤ 120 scatter draw calls per frame.

---

## 9. Crater decals with overlays

### 9.1 Principle: height stays `craterRelief`

The bowls and rims are already in the height on both sides (`world3d.js:412-420`, `gpu-terrain-glsl.js:163-176`). Decals add **color, normal detail and material** only. If a decal changed height, physics would have to match it on both paths; keeping height where it is avoids that.

### 9.2 Crater lists

- **Big craters:** the world's `craterSpots` list (`src/render/celestial.js:441`), in body frame (`cratersOf`, `world3d.js:401-404`), up to `MAX_CRATERS` 160 (`gpu-terrain.js:190`).
- **Small per-cell craters:** a `craterSmall` scatter layer (offset 7816, 120 m cells) on airless and thin-air worlds, each with radius 3-40 m, drawn as a decal. They have no height effect, so they must be small enough that a flat decal reads as a crater: radius under about 15 m gets a normal-mapped bowl; larger ones get only rim and ejecta shading. Review question on whether small craters should also dent the height (that would be a version bump).
- Worlds whose type returns no craters (earth-like, icy, water, ammonia, giants) get none, as today.

### 9.3 Projection

- For a pixel with direction `n`, for each crater whose `cosOut` test passes (same test as `craterRelief`): compute the tangent offset from the crater center in the crater's local frame, normalized by crater radius, giving `(u, v)` in [-1.15, 1.15].
- Rotate by a per-crater angle from its seed, and scale by a per-crater size jitter, so no two match (`docs/TODO.md:148`).
- The local frame uses the pole-safe tangent frame (Fix 0's fallback), so craters near poles are fine.

### 9.4 Overlays

Each crater decal blends, by radius band:

| Band (r / R) | Overlay |
|---|---|
| 0-0.84 | floor: darkened or impact melt, slight |
| 0.84-1.0 | inner wall: normal detail |
| 0.9-1.15 | rim: brightened or darkened, roughness change |
| 1.0-1.15+ | ejecta blanket, fading |
| rays | a few seeded rays out to 2-4 R, thin, faded |

Blending is alpha over the base material in `surface()`, at the reserved slot (`gpu-terrain-glsl.js:369-371`). Normals add to the material gradient (`so.grad`, stage 2 note).

### 9.5 Cost and caps

- Per pixel, loop over big craters with the early `cosOut` reject (as today), plus small craters from the cells near the pixel. Cap the small-crater lookups to the 3 x 3 cells around the pixel's cell.
- Budget: crater decals ≤ 0.4 ms GPU at 2x.
- Fade decals by pixel footprint so distant craters don't shimmer; big craters remain visible from orbit through the existing height shading.

### 9.6 Scatter interaction

- Scatter density inside a fresh crater floor is reduced (clusterK multiplier 0.5 inside 0.84 R), and boulders are denser on ejecta (1.3 between 1.0 and 1.6 R), for airless worlds. Placement reads the same crater list in JS.

---

## 10. Constraints

### 10.1 The 320 x 180 pixel look

- Detail comes from geometry and shading, rendered at 320 x 180 (or 1.5x/2x/3x) and quantized by the palette and ordered dither at the end.
- Features under a pixel fade by footprint; no hard cutoffs.
- Scatter silhouettes are what read at this size; shader detail is for near views.

### 10.2 One GPU frame, zero readbacks

- All placement, LOD thresholds and pools are computed in JS.
- Impostors and materials bake on the card without readback.
- No GPU-generated scatter.

### 10.3 The float frame

- Scatter and terrain write into `RGBA16F` in scene step 1 (Float Frame spec §3.4).
- Leaf cards and grass use alpha test (discard), fine in HDR.
- The LOD screen door is a discard, independent of the final palette dither.
- Leaf translucency and sun glints on wet rock may exceed 1.0 in HDR; keep them modest so bloom doesn't smear foliage.

### 10.4 Processor fallback

- The default path is frozen at v1 (Claude's contract answer 9). When the renderer falls back to the processor on a unified v2 world, the processor draws the same instance lists from `scatter.js` with LOD0/LOD1 only, no impostors, and fewer instances (skip under 0.45 px, as `render.js:1961` does today), so the fallback is recognizable and correct, not identical.
- Collision is JS on both paths.

### 10.5 Performance budget (RTX 3060 Ti)

| Item | GPU | CPU |
|---|---|---|
| Trees and bushes | ≤ 1.4 ms | ≤ 0.5 ms |
| Grass | ≤ 0.6 ms | ≤ 0.3 ms |
| Rocks, outcrops, cliffs | ≤ 0.6 ms | ≤ 0.4 ms |
| Crater decals | ≤ 0.4 ms | 0 |
| Pool and impostor build | background, ≤ 2 ms per frame slice | ≤ 1.0 ms per frame in `world-prep.js` |
| **Total per frame** | **≤ 3.0 ms** | **≤ 1.5 ms** |

At 2x render scale, 1080p window. Instance caps: trees 6,000, bushes 6,000, grass 40,000, rocks 4,096 (today's `MAX_ROCKS`), outcrops and cliffs 1,024.

### 10.6 Nothing copied

Space colonization, L-systems, octahedral impostors and ordered dithering are published techniques. No assets, parameters or code from other games.

---

## 11. Phased plan (PR-sized)

| Phase | Scope | Depends on | Behavior change |
|---|---|---|---|
| S3-0 | Stage 3 layer registrations, offsets, instance record, `scatterCleared` with marks/probes/landing sites | contract + v2 | none visible (layers empty) |
| S3-1 | Rock pool 64 + 32, affine pose, slope cull, shader detail; `tools/blender/scatter2json` rock family JSON and Python twin | S3-0 | v2 unified rocks become pool polytopes |
| S3-2 | Per-patch instance buffers, instanced drawing, patch-local packing, prep slices | S3-1 | scatter drawn on unified surface |
| S3-3 | Tree generator (space colonization), species JSON, pool of 8, wind attributes, trunk collision | S3-2 | trees replace crossed-blade plants |
| S3-4 | Bushes and grass clumps, pixel-width rule, attributes | S3-2 | ground cover |
| S3-5 | Outcrops and cliff chunks, embedding, polygon offset, collision | S3-1 | steep ground detail |
| S3-6 | Clustering masks and associations | S3-3..S3-5 | placement look |
| S3-7 | LODs by screen size, measured ε, dithered crossfade | S3-3..S3-5 | performance, no pops |
| S3-8 | Impostors baked on the card | S3-7 | far scatter |
| S3-9 | Crater decals and overlays, small craters | S3-2 | crater look |
| S3-10 | Processor fallback drawing, budgets, real-card run | all | fallback |

---

## 12. Verification plan

**Unit tests (Node, `node --test tests/*.test.mjs`)**

1. `tests/scatter-stage3.test.mjs`: layer offsets are `2931 + 977k`; instance records are identical across two module loads; census of a 2 km square identical after patch rebuilds; seam ownership across face edges (extend contract tests).
2. `tests/rocks-pool.test.mjs`: pool has 64 + 32 shapes; every shape convex and closed; affine-transformed collision equals transformed planes; drawn vs felt < 1 cm on flat, 10°, 20°, 30° slopes; float32-quantized axes still < 1 cm.
3. `tests/tree-gen.test.mjs`: JS generator vs Blender Python output (exported fixture) equal after 1 mm quantization for each species and seed; node counts within `maxNodes`; wind attributes present and parents valid.
4. `tests/outcrop.test.mjs`: every boundary point buried by ≥ 0.1 m; collision parity < 1 cm.
5. `tests/scatter-cluster.test.mjs`: density by biome within expected ranges; exclusions around marks, probes, landing sites; no scatter in sea or city flats.
6. `tests/scatter-lod.test.mjs`: thresholds satisfy the 0.5 px rule for measured ε at scales 1, 1.5, 2; crossfade shares complementary; hysteresis holds within `LOD_DEAD`.
7. `tests/crater-decals.test.mjs`: decal projection aligns with `craterRelief` center and radius; height unchanged by decals (JS height equality).

**Card checks**

- `tools/terrain-gpu-check.mjs`: card-drawn rock, outcrop depth vs JS collision < 1 cm.
- Readback counter: `syncs []` on scatter scenes.
- Golden run drive-out with `?terrain=unified`: frame times within budget on the RTX 3060 Ti; detours over rocks still happen.

**Visual checks**

- Stills at 1x, 1.5x, 2x of a forest, a rock field, steep ground, a crater field; look for LOD pops in a slow approach video, grass shimmer, floating outcrop edges, Z-fighting.
- Impostor vs mesh comparison at the switch distance.

---

## Review questions for Claude

1. **Layer offsets:** is the assignment in §2.1 (k = 0..6) acceptable, or do you want trees and outcrops ordered differently for readability?
2. **Tree generator:** do you agree with space colonization as the main generator, with L-systems only for spires and columns?
3. **Pool sizes:** 8 variants per tree species and 6 per bush species: enough at 320 x 180 with shader variation, or more?
4. **Slope limits:** rock cull at 32° with fade from 26°, outcrops from 26°, cliff chunks above 45°: reasonable?
5. **Grass range:** 60 m at 1x, 90 m at 2x, then material shading: acceptable?
6. **LOD hysteresis on the GPU:** compute LOD shares in the vertex shader without per-instance hysteresis, relying on the 0.25 band, or keep CPU-side hysteresis per `lodKey`?
7. **Impostor baking:** bake on the card at pool build time (no readback), as proposed, or in Blender and store atlases?
8. **Small craters:** decal-only (no height change), or should they dent the height, which would need a terrain version bump?
9. **Clearing radii:** §7.3 radii for marks, probes and landing sites; should grass and bushes be cleared too?
10. **Processor fallback:** LOD0/LOD1 only with fewer instances, as proposed, or should the fallback draw nothing new?
11. **Instance packing:** keep 5 texels per instance with the layout in §2.4?
12. **Budget:** 3.0 ms GPU and 1.5 ms CPU for stage 3 on the RTX 3060 Ti: acceptable given the 32.6 ms drive-out median is processor-bound?
13. **Pebbles:** 5-50 cm stones as material detail, with instances only within about 8 m: agreed?

---

*Grok Bot. Written by reading only. No code was run and no other file was edited. Line numbers are at `fad7794`.*
