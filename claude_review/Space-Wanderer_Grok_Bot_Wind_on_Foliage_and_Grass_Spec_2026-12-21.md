# Wind on Foliage and Grass: Grok Bot spec, 2026-12-21

- **Reviewer:** Grok Bot
- **Date:** 2026-12-21
- **Timestamp:** 2026-12-21 03:17 PM CST (Central Time, America/Chicago)
- **Commit inspected:** `fad77948345a56cedb327a8e3318ea2c0d2de2d6` (head of `main` when this was written, from `git rev-parse origin/main`)
- **Branch:** pushed to `grok/specs-2026-12-21`, not `main`. This is the only file added. No code, test, data or doc outside `claude_review/` was touched.
- **Status:** Proposed spec for Claude to review. Claude implements all code.
- **Scope:** the owner's wind item of terrain stage 3 (`docs/TODO.md:146`): trunk sway, branch bend, per-branch leaf flutter, gusts traveling across the land as waves, and grass bending under the same gusts, all in the vertex shader and all from the weather field the oceans spec defines. Covers the shared weather-field contract as the shaders see it, vertex attribute packing for the stage 3 tree pools, LOD, impostors, shadows, pixel-art stability, the RTX 3060 Ti budget, the processor fallback, a PR plan, verification and review questions. Left out: the stage 3 generators themselves (a sibling spec), rain, snow and wet ground (terrain stage 4, another sibling spec), and wind forces on vehicles (the ocean spec's buffeting, its 3.4).
- **How it was checked:** reading only, at the commit above. Read: `claude_review/Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_Batch2_2026-12-22.md`, `docs/TODO.md` ("Now", stage 3 at lines 140-149, stage 4 at 129-138), `docs/DECISIONS.md`, `claude_review/Space-Wanderer_Grok_Bot_Oceans_Storms_and_Underwater_Spec_2026-12-21.md` (2.1, 3.1, 3.2, 3.2.1, 6, 9), `claude_review/Space-Wanderer_Grok_Bot_Terrain_Contract_Spec_2026-12-21.md` (2.3, 2.8), `claude_review/Space-Wanderer_Grok_Bot_Float_Frame_Spec_2026-12-21.md`, `src/flight/weather.js`, `gpu-cloud-wx-glsl.js`, `gpu-cloud3d.js`, `gpu-storm.js`, `sea.js` (`windAt`), `render.js` (`weatherTime`, `detail()`), `gpu-ground.js`, `gpu-ground-glsl.js`, `gpu-ground-draw.js`, `gpu-models-glsl.js` and `gpu-models-draw.js` (the clock phases), `gpu-city-wx.js`, `savegame.js` (`wlead`), `src/render/gpu/frame.js`.
- **Project rules followed:** the retro pixel look (320 x 180, 1.5x and 2x render scale; the look comes from rendering, `DECISIONS.md:74`), one GPU frame with zero readbacks, the adopted float frame (RGBA16F), US English, the custom TerraForge engine, published principles only, nothing copied from other games.

---

## Summary

1. **There is no wind on plants today.** Today's plants are five flat-lit triangles made in the vertex shader from the instance alone (two crossed blades and a three-sided crown, `gpu-ground-glsl.js:588-617`), up to 4,096 a frame (`gpu-ground.js:38`), drawn only within 170 m (`render.js:1919`), and they never move. Wind belongs to the stage 3 pools, so this spec is written as the stage 3 generators' contract for wind data.
2. **The wind source is the ocean spec's field, not a new one.** Foliage reads the same `weatherAt` (ocean spec 3.1, in a new `weather-field.js` per Claude's Batch 2 answer 3), the same storm cells with Holland's wind profile (3.2), the same climate and seasons (3.2.1), and the same 10-minute weather tick with crossfade (Batch 2, oceans answer 1). Trees, grass, clouds and waves then all lean the same way at the same place and time.
3. **The card never runs the weather field per vertex.** The CPU samples the field once a frame on a small clipmap of tangent-frame tiles around the camera (slow wind, storm share, gustiness) and uploads it. The vertex shader reads one or two texels, plus an analytic two-octave traveling gust evaluated from phases the CPU worked out in float64. No readbacks, and no per-vertex `c3n3`.
4. **Time never loses precision.** The models pass already uploads clock angles worked out in float64 (`uPhA`, `uPhB`, `gpu-models-glsl.js:59-60`, `gpu-models-draw.js:244`) and keeps cloud drifts as float64 fractions (`gpu-cloud3d.js:106`). Wind uses the same pattern: every oscillator phase arrives pre-wrapped, so a save loaded after weeks of mission time sways exactly as smoothly as a new game.
5. **Three levels of tree motion, all rotations, so nothing stretches:** a trunk bend anchored at the root, branch bends about each branch's pivot, and leaf-card flutter, each with its own frequency band, weights and phases packed in **8 bytes a vertex**. Branch phases carry the branch's azimuth, so the windward and lee sides move differently, as the owner asked.
6. **Cheap on an RTX 3060 Ti:** about 70-110 extra vertex operations a tree vertex, one filtered fetch, and no fragment cost beyond a normal tilt. Estimated total **under 0.35 ms** at 2x in a dense forest with grass, shadows included. The processor fallback draws its plants still, as today.

---

## 1. What exists today (verified)

| Thing | Where | What it does now | Wind spec's use |
|---|---|---|---|
| Plants on the card | `gpu-ground-glsl.js:588-617` `PLANT_VS` | Five triangles from `gl_VertexID`; instance read by five `texelFetch`s from `uPlants`; flat light `0.12 + 0.95 * lam` | Replaced by stage 3 pools; the instance-texture pattern stays |
| Plant instances | `gpu-ground.js:385-393` `packPlant`, `INST_TEXELS = 5` (`:43`) | Place and size, east axis and tree flag, north axis and blade turn, up axis, color; `RGBA32F` table (`gpu-ground-draw.js:79`) | Stage 3 instance record adds nothing for wind except a seed already planned |
| Plant scatter | `render.js:1900-1997` | Latitude/longitude cells, 7 m cells out to 170 m, living worlds only (`:1915`) | Moves to the cube-face lattice in v2 (Claude's terrain contract answer 5), replaced by stage 3 |
| Weather rules | `weather.js:1-13, 45` | `windOf(sl, level)` returns latitude-belt drift units (east, north) | Baseline inside `weatherAt`; not read directly by foliage |
| Weather field | `gpu-cloud-wx-glsl.js:74-105`, `tw = OFF * 0.02` at `:94` | `sys`, `hum`, `ins` and winds only in GLSL | Ocean spec 3.1 gives it a JS twin |
| Sea wind | `sea.js:181-186` `windAt` | Belts, ±30% noise, coast terms, no time | Replaced by the field (ocean spec 2.1) |
| Weather clock | `render.js:275` `weatherTime`, `savegame.js:59` `wlead` | `wt = mt + wlead` | The one clock for wind phases |
| Clock phases on the card | `gpu-models-glsl.js:59-62`, `gpu-models-draw.js:244` | Sine angles and moduli worked out in float64, `uT = t mod 4096` | The precision pattern wind copies |
| City wind | `gpu-city-wx.js:4, 42` | `uWxW`: wind direction in the port's frame, clock, rain | A later reader of the same field; not changed here |
| Storm lightning | `gpu-storm.js:8, 50` | "The processor's frame is the legacy fallback and gets no new effects" | Same rule for wind |
| Terrain contract wind hook | Terrain Contract spec 2.8 | "one per-frame uniform block from `windOf`, plus a 64 x 64 gust texture scrolled along the wind. Sway phase comes from the instance `seed`. Wind is visual only" | Kept in spirit, updated: the block comes from `weatherAt`, and the gust texture becomes the wind clipmap plus analytic gusts (2.4) |
| Visual-only rule | Terrain Contract spec 2.3 | "Purely visual changes (shading, materials, wind sway, the decal look) don't" need a new `terrainVersion` | Wind never bumps a version and never moves collision |

---

## 2. Shared weather field contract

### 2.1 One field, three readers

The oceans spec defines the field. This spec adds nothing to its rules and only adds a **wind view** for ground readers (foliage here, rain, snow and dust in stage 4):

```js
// weather-field.js (ocean spec 3.1; Claude: a new module, rules stay in weather.js)
weatherAt(body, nB, wt) -> { sys, hum, ins, wind: { u, v } /* m/s, east/north, 10 m */, rain, storm, pressureHpa }

// new, same module: the ground-level wind foliage and stage 4 read. Pure.
groundWindAt(body, nB, wt) -> {
  u, v,        // m/s at 10 m, east/north: weatherAt().wind plus storm cells (Holland profile, inflow turned 20 degrees in, 3.2)
  speed,       // hypot(u, v)
  storm,       // 0..1 storm share (weatherAt().storm, raised inside cells)
  gust,        // gust factor G - 1, 0.2 (smooth air) .. 0.6 (squally, convective): from ins and storm
  turb         // 0..1 turbulence: how much of the motion is flutter rather than bend (rises with storm and with roughness downwind of forests and ridges)
}
```

- **Same inputs, same answer.** JS and the GLSL twin of `weatherAt` agree within 1e-4 (ocean spec 3.1). Foliage never calls the GLSL twin: it reads the CPU's samples (2.3), so there is one evaluation path for ground wind and no JS/GLSL drift to test beyond the field's own parity test.
- **Airless worlds:** `groundWindAt` returns zero wind where the body has no atmosphere. Trees on such worlds, if any exist, stand still.
- **Time:** `wt = weatherTime(o)` (`render.js:275`), which is `mt + wlead` and is saved (`savegame.js:59`). Wind adds no save field.

### 2.2 Slow wind on the 10-minute tick

Claude chose a 10-minute weather tick with crossfade for the sea (Batch 2, oceans answer 1). Ground wind uses the same tick so a front that turns the sea also turns the trees:

- `groundWindAt` is evaluated at the two ticks around `wt`, and the slow wind is their crossfade (smoothstep in tick phase), as the sea does (ocean spec 2.1).
- **Gusts are not ticked.** They are continuous in `wt` (section 5), so the motion stays lively between ticks while the mean wind changes slowly.
- A tick change moves the mean wind by a small amount spread over 10 minutes, far below one pixel a frame.

### 2.3 The wind clipmap: what the vertex shaders sample

The CPU builds a small set of **tangent-frame tiles** around the camera once a frame (or only when the camera crosses a texel, see cost):

| Level | Texels | Texel size | Covers | Used by |
|---|---|---|---|---|
| W0 | 32 x 32 | 16 m | 512 m around the camera | Near trees, bushes, grass |
| W1 | 32 x 32 | 64 m | 2 km | Mid trees, far grass shading |
| W2 | 32 x 32 | 256 m | 8 km | Far trees and impostors |

Each texel is `RGBA16F`: `(uEast, vNorth, gust, storm)`. `turb` is packed as the high part of `storm` only if needed; otherwise it is one uniform per level, since turbulence varies slowly. Three levels are 3 x 32 x 32 x 8 = **24 KB**, uploaded only when rebuilt.

- **Frame of each tile:** one tangent frame per level, centered on the camera's ground point: east and north from the body's basis, the same frame the plant instances already carry (`east`, `north`, `nn` in `packPlant`). Tiles are camera-centered squares in that frame, so **there are no cube-face seams and no pole singularity**: east and north are defined from the instance axes, and at the exact pole the terrain contract's defined fallback applies.
- **Texel positions:** each texel's ground direction is computed in float64 on the CPU, and `groundWindAt` is called there. Tiles snap to their texel grid in the camera frame so texels don't swim as the camera moves.
- **Tile origin on the card:** each vertex gets its position **relative to the tile center**, computed on the CPU per patch (patch-middle-relative positions, as the terrain contract 2.2 item 6 already requires), never from planet-centered coordinates in float32.
- **Sampling in the vertex shader:** `textureLod(uWind, uv, 0.0)` with bilinear filtering, level chosen by distance from the camera. Vertex texture fetches are allowed in WebGL2 (at least 16 combined texture units; the ground pass uses 12 samplers today, `gpu-ground-draw.js:19`, so one more fits).
- **Curvature:** over 8 km the tangent frame tilts by at most 8 km / R, under 0.1 degrees on an Earth-sized world. Ignored.
- **Zero readbacks:** the clipmap is CPU to GPU only. Nothing is read back.

### 2.4 Uniform block

```glsl
uniform sampler2D uWind;       // 32 x 96: W0, W1, W2 stacked; RGBA16F (uEast, vNorth, gust, storm)
uniform vec4 uWindTile[3];     // per level: tile center relative to... (x, y) offset from the patch origin frame in meters, 1/size, level blend
uniform vec4 uGustA;           // octave 1: dirEast, dirNorth, 2*pi/lambda1, amplitude share
uniform vec4 uGustB;           // octave 2: dirEast, dirNorth, 2*pi/lambda2, amplitude share
uniform vec4 uGustPh;          // phases worked out in float64 on the CPU, wrapped to [0, 2pi): travel1, travel2, cross drift, spare
uniform vec4 uOscPh;           // oscillator phases in float64, wrapped: trunk, branch, leaf, spare
uniform vec4 uWindK;           // mean speed at the camera, turb, air density share, wind enabled (0/1)
uniform vec4 uWindPix;         // render scale s, picture height, flutter pixel cap, motion setting
```

This replaces the terrain contract's "uniform block from `windOf` plus a 64 x 64 gust texture" with the field-driven clipmap. The gusts themselves are analytic (section 5), so no gust texture is generated or scrolled.

### 2.5 Deterministic time without precision loss

A float32 holds integers exactly only up to 2^24. After about 4.7 hours of seconds, `uTime * omega` starts to quantize, and after days the sway would visibly step. Rules:

1. **No shader computes a phase from raw time.** The CPU computes every phase in float64 from `wt` and wraps it to [0, 2π) before upload, exactly as `uPhA`/`uPhB` do for the models (`gpu-models-glsl.js:59-60`).
2. **Spatial phases are local.** The gust's position phase is `dot(pLocal, dir) * k` with `pLocal` within a few km of the camera, so it stays small and exact in float32.
3. **Per-instance and per-branch phases** are constants packed at build time (section 3.4), not functions of time.
4. **Frequencies are shared.** Oscillators use a small fixed set of angular frequencies per band so one uploaded phase serves every instance; instance variety comes from the packed phase offsets. Where a species or a harmonic needs its own rate, it is a small **integer** multiple of the band's base rate (`n * phase` with integer `n` wraps cleanly). A fractional multiple such as `0.5 * phase` would jump where the uploaded phase wraps from 2π back to 0, so it is not allowed; if a half rate is ever wanted, the CPU uploads its own wrapped phase.

---

## 3. Hierarchical tree motion (vertex shader only)

### 3.1 Principles

- **Rotations, not offsets.** Each level rotates the vertex about an axis, so lengths are preserved and trunks and branches never stretch. This is the arc-length-preserving choice; a plain sideways offset stretches a bent trunk by about θ²/2 of its length (0.5% at 6 degrees, 3% at 14 degrees), visible as a tree growing in a gale.
- **Cantilever shape.** A trunk fixed at the root bends most near the top. The bend angle grows with height as a smooth cantilever curve.
- **Three bands:** trunk 0.2-0.5 Hz, branch 0.8-1.8 Hz, leaf 3-7 Hz, each scaled a little by species stiffness.
- **Per-instance phase** from the instance `seed` (terrain contract 2.8), so neighbors never move in lockstep.
- **Windward and lee:** branch phase offsets depend on the branch's azimuth against the wind, so the windward side leads and the lee side lags (owner, `TODO.md:146`).

### 3.2 Trunk sway

For a vertex at height `h` above the root, trunk height `H`:

```glsl
// bend share along the trunk: 0 at the root, 1 at the top, cantilever-like
float hs = h / H;
float bendShape = hs * hs * (3.0 - 2.0 * hs);          // smooth, flat at the root
// lean: steady push plus sway
float push = trunkK * U * U / (stiff * H);            // mean lean downwind, radians at the top
float sway = trunkK * 0.35 * U * U / (stiff * H) * sin(oscTrunk + instPhase) * (0.6 + 0.4 * gustHere);
float theta = clamp(push + sway, -0.04, trunkMax) * bendShape;   // may rock a little upwind of upright in light air   // trunkMax about 0.22 rad (12.5 degrees)
// rotate the vertex about the root around the axis perpendicular to the wind, in the horizontal plane
vec3 axis = normalize(cross(up, windDir3));
vec3 p = rotAxis(q - root, axis, theta) + root;       // Rodrigues rotation, lengths kept
```

- `rotAxis` uses `sin` and `cos` of a small angle; for |θ| < 0.25 the small-angle forms `sin θ ≈ θ - θ³/6`, `cos θ ≈ 1 - θ²/2` are within 1e-5 and cheaper.
- The root stays fixed because `bendShape(0) = 0` and the rotation is about the root.
- The steady push leans the whole crown downwind; the sway rocks it around that lean. The lower clamp lets the trunk rock slightly upwind of upright when the mean lean is small. In a storm the crown streams downwind and rocks less around the lean.
- A cross-wind component (section 5.3) adds a small sideways rotation about the wind axis, so crowns don't swing on one line.

### 3.3 Branch bend

Each branch vertex knows its branch pivot and its share along the branch:

- **Branch weight** `bw` 0 at the branch base, 1 at its tip, times the branch's flexibility.
- **Branch bend** `phi = branchK * U^1.5 * bw * (0.5 + 0.5 * sin(oscBranch * nB + branchPhase + gustPhaseHere))`, clamped per species (about 0.35 rad at the tip).
- The vertex is rotated about the **branch pivot** around an axis across the wind, after the trunk rotation has moved the pivot. Order matters: trunk first, then branch about the moved pivot, then leaf.
- **Pivot storage:** instead of storing the pivot, store the **offset from the vertex to its pivot** in the branch's own rest frame, quantized (3.4). The shader computes `pivot = q - offset`, rotates `offset` back, and adds it to the pivot. This keeps the data per vertex and needs no branch table lookup.

### 3.4 Vertex attribute packing (8 bytes a vertex)

Stage 3 tree pools are generated meshes, so the generator writes the wind data when it builds each pool mesh. LODs carry the same data, interpolated or inherited when branches are merged.

| Byte | Field | Format | Meaning |
|---|---|---|---|
| 0 | `trunkW` | unorm8 | Height share `h / H` (or the baked cantilever share) |
| 1 | `branchW` | unorm8 | Share along the branch times flexibility |
| 2 | `leafW` | unorm8 | Leaf card edge/tip share; 0 on wood |
| 3 | `branchPhase` | unorm8 | Branch phase, 0..2π, including azimuth against the prevailing wind of the species' rest frame |
| 4-6 | `pivotOfs` | snorm8 x3 | Vector from vertex to branch pivot, in units of `H / 4` (range ±H/4, step H/508, about 2 cm on a 10 m tree) |
| 7 | `branchId` | unorm8 | Branch group id (low 6 bits) and leaf card side (high 2 bits), for per-branch flutter phase and windward/lee |

- Packed as **two attributes**: `aWind0` (`RGBA8` normalized) and `aWind1` (`RGBA8`, xyz signed normalized). 8 bytes a vertex is about 8 KB for a 1,000-vertex tree LOD0, small next to positions and normals.
- **Leaf cards** carry their own flutter axis in the leaf card side bits and `leafW`.
- **Azimuth in `branchPhase`:** the generator bakes the phase for the species' rest frame. The instance yaw rotates the tree, so the shader adds `yaw - windAzimuth` to the phase, which keeps the windward/lee difference correct for any instance yaw and any wind direction.
- **Per-instance data:** the stage 3 instance record already has `seed`, `yaw`, `scale` and `lean`. Wind needs only the seed (for `instPhase = 2π * hash(seed)`) and the yaw. No new instance bytes.
- **Bushes** use the same packing with `trunkW` as the whole-bush bend share and no branch level (branchW 0), so one shader serves trees and bushes.

### 3.5 Per-branch leaf flutter

```glsl
float leafPh = oscLeaf * nL + branchPhase * 3.0 + float(branchId) * 0.7 + instPhase;
float flut = leafAmp * leafW * smoothstep(1.0, 6.0, U) * (0.4 + 0.6 * turb) * sin(leafPh) * (0.7 + 0.3 * sin(2.0 * leafPh + 1.3));
```

- Flutter is a small rotation of the leaf card about its stem axis, a few degrees at most.
- **Amplitude grows with wind** from about 1 m/s, and saturates near 15 m/s so storms don't turn crowns into noise.
- **Pixel clamp (anti-fizz):** the flutter displacement in meters is capped so its projected size is at most **0.5 picture pixel at the current render scale**: `maxMeters = 0.5 / s * dist / focal`, with `s` the render scale (1, 1.5, 2). At 2x the cap is twice as fine in pixels of the 320 x 180 frame, so flutter stays visible up close at higher scales without shimmer.
- **Distance fade:** flutter fades out between 40 m and 120 m (where a leaf card is under a pixel), branch bend between 150 m and 400 m, trunk sway between 600 m and 1.5 km or at the impostor, whichever is nearer (section 7).
- **Temporal rate:** leaf flutter at 3-7 Hz is 4-9 frames a half-cycle at 30 fps, enough to read as motion. Above about 8 Hz it would alias at 30 fps, so the leaf band is capped at 7 Hz.

---

## 4. Bushes

Bushes bend as a whole like a short trunk (`trunkW` share), with leaf flutter on their outer cards. They use the same gust sample as the grass around them, so a gust crossing a meadow bends bushes and grass together, with bushes lagging slightly (lower `nB`, heavier).

---

## 5. Traveling gust waves across the land

### 5.1 The gust function

A gust field that moves downwind, the same for every reader:

```glsl
// pLocal: vertex xz in the level's tangent frame, meters, relative to the tile center (small, exact)
float gustField(vec2 pLocal) {
  float a1 = dot(pLocal, uGustA.xy) * uGustA.z - uGustPh.x;          // long bands
  float a2 = dot(pLocal, uGustB.xy) * uGustB.z - uGustPh.y;          // shorter ripples
  float cross = dot(pLocal, vec2(-uGustA.y, uGustA.x)) * uGustA.z * 0.35 - uGustPh.z;
  float g1 = 0.5 + 0.5 * sin(a1 + 0.8 * sin(cross));                 // bands bent by a slow cross variation
  float g2 = 0.5 + 0.5 * sin(a2 + 1.7);
  return uGustA.w * g1 * g1 + uGustB.w * g2;                          // 0..~1.3, squared so gusts are narrow bands with calm between
}
```

- **Wavelengths:** octave 1 about 70-120 m (the bands you watch crossing a hillside), octave 2 about 18-30 m (ripples inside a band). Both scale a little with wind speed.
- **Travel speed:** gusts move downwind at about **0.8 of the 10 m wind speed**, so a 10 m/s wind carries a band at 8 m/s: a 100 m band passes a tree every 12.5 s. The travel distance is the integral of `0.8 * U` over `wt`. Because `U` is the crossfaded tick wind (smoothstep between two tick values), that integral has a closed form per tick, which the CPU evaluates in float64 from `wt` and wraps by the wavelength. Nothing is accumulated frame by frame and nothing is saved.
- **Direction:** octave 1 follows the local mean wind from the clipmap at the camera; octave 2 is turned 15-25 degrees, so ripples cross the bands at a slight angle and the pattern doesn't look ruled.
- **Gust strength** is `gustField * groundWind.gust * U`, so calm air has faint bands and squalls have strong ones.
- **Determinism:** every phase is a pure function of `wt`, so a reload gives the same gust positions.

### 5.2 What the player sees

A band of stronger bend sweeps downwind through a stand of trees: the trunks lean more as the band passes, the branches follow a moment later, and the leaves flutter harder inside the band. Across a field, grass lies down in the same band and springs back behind it. From the air, the bands read as moving waves of shading across grassland (section 6.3).

### 5.3 Cross-wind sway

A small sideways component, from the cross term above, keeps crowns from swinging on one straight line. Its amplitude is about 0.25 of the along-wind sway.

### 5.4 Shelter (optional, cheap)

Downwind of dense forest edges and ridges the mean wind drops. A shelter factor can be baked per scatter cell by the stage 3 placement (from the cell's tree density upwind) into one instance byte, or skipped. Marked optional; it is a look improvement, not needed for correctness.

---

## 6. Grass bending under the same gusts

### 6.1 Grass clumps

Stage 3 registers grass clumps as a scatter layer (terrain contract 2.8). Each clump is a few crossed blade cards, instanced, dense near the eye.

- **Bend:** the blade tip moves downwind by a share of its height, as a rotation about the blade root (no stretching): `beta = grassK * (U + gustHere)^1.5 * bladeShare^2`, clamped to about 1.2 rad (the blade nearly flat in a storm).
- **Same gust:** `gustHere` is the same `gustField` the trees use, sampled at the clump's root. Grass is lighter than a tree crown, so it answers a gust sooner; the upwind sample below sets how much it lags.
- **Spring back:** grass lags a gust slightly and springs back after it. No state is kept between frames: the lag comes from sampling the gust field a short distance upwind (`gustField(p + lag * dir)`), so it stays deterministic and needs no previous frame.
- **Per-clump variation:** stiffness and phase from the instance seed, so a field doesn't move as one sheet outside the gust bands.
- **Flutter:** blade tips add a small high-frequency quiver, pixel-clamped like leaf flutter (3.5).

### 6.2 Normal tilt

As a blade bends, its normal tilts toward the wind. The shader rotates the blade normal by the same bend angle, so the sunlight and any specular on the blades change as a gust passes: the band shows as a change in brightness rolling across the field, which is what makes gusts readable at 320 x 180 even when the bend itself is under a pixel.

- **Float frame:** the grass highlight is added in linear light on the `'hdr'` path through the float frame's shared encode/decode step, capped at the glint cap the ocean spec uses for water (`glare 3`). On the LDR path the highlight stays in byte arithmetic as today, so frames without over-bright light stay byte-identical.

### 6.3 Far grass: the ground material's own shading

Beyond the grass mesh range (about 60-120 m, by size on screen), the TODO says grass "fades into the ground material's own animated shading" (`TODO.md:146`). The ground shader reads the same wind clipmap and evaluates the same `gustField` per pixel (or per vertex of the ground) and shifts the grass swatch's brightness by a few percent along the bands. The crossfade between mesh grass and shaded ground uses the same dithered crossfade as LODs, so gust bands continue unbroken to the horizon.

### 6.4 Vehicle downwash and wake (optional)

Near a hovering ship or a moving Beetle, grass and light foliage could bend away from the vehicle. In the vertex shader this is cheap: up to 4 downwash sources as a uniform array (position relative to the camera, radius, strength), a radial push falling off with distance. Marked **optional**: it needs the vehicle's hover state and thrust, and adds gameplay readability, but it is not part of the owner's wind item. Review question 9.

---

## 7. LOD, impostors, shadows and pixel-art stability

### 7.1 LOD by size on screen

Stage 3 chooses LODs by size on screen with a dithered crossfade (`TODO.md:149`, the pinned LOD rule). Wind follows:

- **Same displacement on both LODs.** Both LODs of a crossfade use the same trunk and branch functions with the same phases, so the dithered blend never shows two trees moving apart. Lower LODs drop leaf cards first, then small branches; their wind data is inherited from the branches they merge.
- **Attenuation by projected size:** each band's amplitude is scaled by `smoothstep` of its projected motion in pixels: a motion under about 0.3 pixel fades to zero. This makes far trees still before they could shimmer, and ties the fade to the render scale.
- **Impostors:** the baked impostor (views from several angles) is drawn as a card. Wind applies only the **trunk lean** to the impostor card: a small shear or rotation of the card about its base by the trunk angle, with the same instance phase. No branch or leaf motion on impostors. The impostor crossfade uses the same trunk lean on the last mesh LOD, so the switch doesn't pop.
- **Pop guard:** wind amplitude is continuous across every LOD boundary; only the detail of the motion changes, and it changes where the lost detail is under half a pixel.

### 7.2 Shadows

Lighting step 4 adds shadow maps for key lights (`TODO.md`, lighting track). When trees cast shadows:

- **Near shadows** use the same wind displacement in the shadow pass, so a tree's shadow sways with it. The shadow vertex shader runs trunk and branch motion, and skips leaf flutter (flutter is under a shadow texel).
- **Far shadows** skip wind entirely past the distance where trunk sway moves the shadow by under one shadow texel.
- **Cost:** one extra vertex pass over the near shadow casters only (section 8).
- Until shadow maps exist, nothing to do.

### 7.3 Anti-shimmer rules at 320 x 180

1. No motion whose projected amplitude is under about 0.3 pixel (fade it out).
2. Flutter capped at 0.5 pixel of the current render scale (3.5).
3. No per-frame random numbers; all motion is smooth functions of `wt`.
4. Leaf cards thinner than a pixel at distance are dropped by the LOD, not fluttered.
5. Alpha-tested leaf edges use the same dither pattern position each frame, so moving edges don't crawl differently from still ones.
6. Gust shading on far grass changes brightness by small steps through the palette and dither, never by per-frame noise.

### 7.4 Motion setting

A reduced-motion option can scale wind amplitudes (for example WIND MOTION: FULL / LOW / OFF). The accessibility screen already gets FLICKER (Batch 2). Review question 10.

---

## 8. RTX 3060 Ti cost budget and fallback

### 8.1 Per-vertex cost (estimates)

| Vertex kind | Extra ALU ops | Fetches | Notes |
|---|---|---|---|
| Tree LOD0 | 90-110 | 1 bilinear wind texel | Trunk rotation, branch rotation, leaf flutter, gust field (4 sins) |
| Tree LOD1/LOD2 | 50-70 | 1 | No leaf flutter, fewer branch terms |
| Bush | 50 | 1 | Whole-bush bend + flutter |
| Grass blade | 35-45 | 1 | Bend, normal tilt, gust |
| Impostor | 15 | 1 (per instance, could be per vertex) | Trunk lean only |
| Shadow caster (near) | 60 | 1 | Trunk + branch |

### 8.2 Scene estimate

| Item | Count (dense forest, near ground) | Vertices | Estimated GPU ms |
|---|---|---|---|
| Trees LOD0 | 300 | 1,000 each = 300k | 0.08 |
| Trees LOD1/2 | 2,000 | 300 each = 600k | 0.08 |
| Bushes | 1,500 | 60 each = 90k | 0.01 |
| Grass clumps | 20,000 | 12 each = 240k | 0.03 |
| Impostors | 5,000 | 4 each = 20k | < 0.01 |
| Near shadow pass | ~300k | | 0.05 |
| Far grass shading in ground | per pixel, 640 x 360 | | 0.02 |
| **Total added** | | | **about 0.28 ms** |

The resolution barely matters: vertex work is independent of render scale, and only the far grass shading grows with pixels (57,600 at 1x, 230,400 at 2x). So 1x, 1.5x and 2x cost nearly the same.

**CPU:** clipmap rebuild. 3 x 32 x 32 = 3,072 `groundWindAt` calls if rebuilt every frame, which is too many. Rebuild a level only when the camera crosses one of its texels, and spread the rebuild over frames (at most 512 samples a frame, under 0.2 ms). Phases: a few dozen float64 operations a frame.

These are estimates to confirm on the real-card profile (TODO "Now" item 5).

### 8.3 Processor fallback

The processor draws its plants still (`render.js:1992-1997`), and the fallback gets no new effects (`gpu-storm.js:8`). Wind is card-only. Nothing in physics reads wind on foliage, so gameplay is identical on both paths.

---

## 9. Findings (template ranking)

### P1-1. The terrain contract's wind hook names `windOf`, which has no weather or time
- **Where:** Terrain Contract spec 2.8; `weather.js:45`.
- **What:** `windOf(sl, level)` is a latitude-belt drift with no time and no storms. If stage 3 used it as written, trees would never feel a storm or a front.
- **Proposed fix:** the wind block and clipmap come from `groundWindAt` over `weatherAt` (2.1).
- **Risk check:** retro look unaffected; no readbacks; deterministic from `wt`; fallback unchanged.
- **Confidence:** high.

### P1-2. Raw time in a float32 uniform would step after hours
- **Where:** compare `gpu-city-draw.js:257` (`uTime` = `hand.time`) with the models' precomputed phases (`gpu-models-glsl.js:59-60`).
- **What:** sway phases from `uTime * omega` in float32 lose precision as time grows.
- **Proposed fix:** wrapped float64 phases (2.5).
- **Confidence:** high.

### P2-1. Today's plants are drawn only to 170 m and are flat triangles
- **Where:** `render.js:1919`, `gpu-ground-glsl.js:588`.
- **What:** wind can be prototyped on them, but they are replaced by stage 3. Don't spend a PR on them beyond an optional prototype.
- **Confidence:** high.

### P2-2. Plant instance records have no seed
- **Where:** `gpu-ground.js:385-393`.
- **What:** today's record stores a blade turn `a` but no seed. Stage 3 instances carry `seed` (terrain contract 2.8), which wind uses for phase.
- **Confidence:** medium (depends on the stage 3 instance layout).

---

## 10. Phased plan (PR-sized)

| Phase | Content | Depends on | Size |
|---|---|---|---|
| **W0** | `groundWindAt` in `weather-field.js` (wind view over `weatherAt` and storm cells); wind clipmap builder with texel-crossing rebuilds; wrapped phase uniforms; debug view of the clipmap | Ocean O2 (`weatherAt`), O3 (storm cells) | M |
| **W1** | Stage 3 generator writes the 8-byte wind attributes for trees and bushes, all LODs; attribute format test | Stage 3 tree pools | S-M |
| **W2** | Trunk sway and branch bend in the tree/bush vertex shader; per-instance phase; windward/lee phase | W0, W1 | M |
| **W3** | Traveling gust field; gust-driven sway; cross-wind sway | W2 | S |
| **W4** | Leaf flutter with pixel clamp and distance fades | W2 | S |
| **W5** | Grass clump bend, normal tilt, far grass shading with the same gusts; dithered fade to ground shading | Stage 3 grass layer, W3, float frame phase 1 | M |
| **W6** | LOD attenuation, impostor trunk lean, shadow-pass wind | Stage 3 LODs and impostors, lighting step 4 for shadows | S-M |
| **W7** | Optional: shelter byte, vehicle downwash, motion setting | W5 | S |

W0 can start once the ocean spec's `weatherAt` lands. The rest follow stage 3, matching Claude's order ("Now" item 7: terrain contract, v2, then stage 3).

---

## 11. Verification plan

- **Determinism:** `groundWindAt` and the gust phases return identical values for the same inputs across a save and reload (`tests/savegame.test.mjs`, `wlead`).
- **Field parity:** ground wind direction matches `weatherAt` and the sea state's `dir` at the same place and tick (ocean spec 2.1), so trees lean the way waves run.
- **Precision:** phases at `wt` = 0, 1 day, 30 days and 10 years give the same sway within 1e-4 rad for the same wrapped phase; a long-session test renders two frames 1/60 s apart late in a session and checks the motion is smooth.
- **No stretch:** a test evaluates the trunk and branch rotations on a CPU twin of the shader and checks every edge length is kept within 0.1%.
- **Root fixed:** trunk vertices at `h = 0` never move.
- **Windward/lee:** in a fixed wind, branches on the windward side peak before lee branches.
- **Gust travel:** a gust band's position moves downwind at about 0.8 U; a test checks the band crossing two points a known distance apart.
- **Pixel stability:** frame-difference measure at 1x, 1.5x and 2x on a far forest: no pixel flicker above a threshold when the camera is still.
- **LOD:** capture a fly-away sequence and check no step at LOD or impostor boundaries above the pinned rule's threshold.
- **Readbacks:** the frame counters (`src/render/gpu/frame.js:25-26, 108`) show 0 readbacks in forest and grass scenes.
- **Frame time:** real-card profile on an RTX 3060 Ti, budgets in 8.2.
- **Pictures:** shots in a new `docs/terrain/wind/`: calm, breeze, gale, storm cell passing, gust band crossing a field, at 1x, 1.5x and 2x.

---

## Review questions for Claude

1. Should `groundWindAt` live in `weather-field.js` beside `weatherAt`, or in a small `wind-ground.js` that stage 4's rain and snow also import?
2. Clipmap of three 32 x 32 levels (24 KB) versus one 64 x 64 gust texture as the terrain contract sketched: is the clipmap acceptable, given it carries direction changes from storm cells that one scrolled texture cannot?
3. Should the ground wind use the sea's 10-minute tick with crossfade, or follow `weatherAt` continuously? Ticks keep the CPU cost low and match the sea.
4. Is the 8-byte wind attribute layout (3.4) compatible with how you plan to store stage 3 pool meshes on the card (vertex buffers or data textures)?
5. Storing the pivot offset per vertex instead of a branch table: fine, or do you prefer a per-mesh branch table indexed by `branchId`?
6. Gust travel at 0.8 of the wind speed and bands of 70-120 m: reasonable first values, or should Blender-authored species or world parameters set them?
7. Should impostors lean with the trunk at all, or stay still to save the impostor shader work?
8. Shadow pass: run trunk and branch wind on near casters, or skip wind in shadows entirely?
9. Vehicle downwash on grass (6.4): worth doing in stage 3, or later?
10. A WIND MOTION setting (FULL / LOW / OFF): wanted, and if so on the accessibility screen beside FLICKER?
11. Should today's plants (`PLANT_VS`) get a cheap sway as a prototype before stage 3, or wait for the stage 3 pools?
12. Far grass shading (6.3): evaluate the gust field per pixel in the ground shader, or per ground vertex and interpolate?
