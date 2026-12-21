# Terrain Generation and Retro Pixel Lighting: Grok Bot research for TerraForge, 2026-12-21

- **Author:** Grok Bot
- **Date:** 2026-12-21
- **Timestamp:** 2026-12-21 1:50 PM CST (Central Time, America/Chicago)
- **Commit inspected:** af8e604c50bd38bd536fd797af54076533b85642 (head of `main` when this was written; the commit that added `Space-Wanderer_Grok_Bot_Design_and_Architecture_2026-12-21.md`)
- **Brief:** "Explore procedural terrain generation algorithms and investigate retro pixel art lighting techniques," grounded in TerraForge as it is today and in the roadmap in `docs/TODO.md` (lighting track steps 3-5, unified terrain stages 3-4, Continuum travel).
- **How it was done:** reading only. Files were read at the commit above: `docs/DECISIONS.md`, `docs/TODO.md`, `docs/lighting/README.md`, `docs/terrain/unified/README.md`, `src/flight/terrain.js`, `world3d.js`, `rocks.js`, `world-prep.js`, `lighting.js`, `weather.js`, `gpu-terrain.js`, `gpu-terrain-glsl.js`, `gpu-terrain-ref.js`, `render-post.js`, `src/render/gfx.js`, `post.js`, `graphics.js`, `src/render/gpu/compose-gl.js`, `frame.js`, `post-gl.js` and `context.js`. Web sources are listed in the References section at the end. No code was run, no measurements were taken, and no other file was edited.
- **Companion:** builds on the Grok Bot review's P1-5 (the RGBA16F frame), P1-7 (Continuum), P1-8 (stage 3 collision parity) and P2-2 (cheap interior atmosphere), and is meant as input for `docs/terrain/contract.md` (item 5 of "Next up" in `docs/TODO.md`).
- **Project rules followed:** the retro pixel look stays (320 x 180, with 1.5x and 2x render scale), US English, the TerraForge engine stays (no engine switch), and other games are used for principles only. Every technique below is a published algorithm, not a copy of a game.

## Summary

**Terrain.** TerraForge's planet surface is already on the right foundation, so don't replace it. The unified path is a cube-sphere with the tangent warp, a quadtree of 33 x 33 patches, split by screen-space error, and geomorphed with no pops (`gpu-terrain.js:22-58, 94-128`). That is the same family as CDLOD [1] and the cube-to-sphere work in [2], with the same height formula in JS and GLSL and an integer hash that is bit-exact across the two (`gfx.js:90-95` and `gpu-terrain-glsl.js:52-56`). The gaps are elsewhere:

1. Everything generated outside the quadtree still uses a **latitude/longitude lattice**: the rocks the rover touches (`world3d.js:431-460`), the drainage and lake grid (`terrain.js:290, 337`) and the river raster. That lattice pinches toward the poles. It also isn't the patch lattice that stage 3's scatter is meant to come from.
2. Rocks are faceted pyramids (`rocks.js:16-46`). That is the right *contract* (one description drawn and collided), but the shape is too simple.
3. The noise is value noise (`gfx.js:104-117`). It is cheap and exact across JS and GLSL, but it looks grid-aligned and has no derivatives to fake erosion with.
4. Nothing makes patches ahead of the eye, which causes the first-sight hitch noted in the unified README.

**Lighting.** The single biggest unlock is still the float frame. The research adds three things:

1. The real blockers are in `frame.js`, not only `compose-gl.js:374`. The slot color is RGBA8 (`frame.js:122`), the processor raster is uploaded as bytes straight into that slot (`frame.js:167`), and readback and capture read bytes (`frame.js:246, 298`). All of these fail or need a new path on an RGBA16F target.
2. Once the frame is float, the post chain must be reordered: FXAA and sharpening move after the tone curve, and bloom's threshold moves from byte 190 (`post-gl.js:744`) to linear luminance. The pixel look then comes from three things: the tone curve, a stable screen-anchored dither, and a palette lookup in a perceptual space.
3. Clustered lights, shadows and volumetrics all fit WebGL2 at 320 x 180 if they are built on the small internal resolution, not against it. There are only 57,600 pixels at 1x, so a cluster grid, a froxel grid or a 256-pixel shadow tile costs very little.

**Top recommendations (details and file references below):**

| # | Area | Recommendation | Effort | Gain |
|---|---|---|---|---|
| L1 | Lighting | RGBA16F frame slots behind `zMode === 'float'`: upload the processor raster through the RGBA8 layer and a pass, and read back after the tone curve | M | Unblocks lighting steps 3-4, real bloom, fog in the dark without banding |
| L2 | Lighting | Reorder post for HDR: scene, haze/shafts, bloom (linear), exposure, tone, FXAA/sharpen, palette+dither, present with a half-LSB dither | S | Correct HDR, no banding in dark fog |
| T1 | Terrain | Put all scatter, rock collision and drainage on the cube-face patch lattice, in `docs/terrain/contract.md` | M | No pole distortion; stage 3 placement matches the surface |
| T2 | Terrain | Rocks as seeded convex polytopes (half-space cuts): exact height in JS, displaced mesh in GLSL, parity test | M | Real rocks with collision that matches the picture |
| L3 | Lighting | Clustered forward lights (step 3): CPU binning to a 16 x 9 x 16 grid, data textures, emissive strips as short line lights | M-L | The "Blender render" look in the Beetle and stations |
| T3 | Terrain | Predictive patch prefetch in `world-prep.js`'s budget (eye path at +1 s and +3 s) | S-M | Removes first-sight patch hitches on descent and driving |
| L4 | Lighting | Shadow atlas for the few `shadow` lights, texel-snapped and sized to the screen-pixel footprint, with dithered hard edges | M | "Heavy local lighting with real shadows" (the visual target) |
| L5 | Lighting | Local volumetrics: generalize the star-only shafts pass to spotlights, then a small froxel grid | M | Interior haze and light shafts (the visual target) |
| T4 | Terrain | Erosion via stream power on the drainage world-prep already computes, plus derivative-damped fbm for the fine octaves (new worlds or a terrain version only) | M | Eroded, believable mountains with no runtime cost |
| L6 | Lighting | Palette nearest-color in Oklab and pattern dithering for set palettes, in `post.js`'s one table builder | S | Cleaner 16-color and 64-color looks; CPU and card stay identical |

---

## Part 1. Procedural terrain generation

### 1.1 What TerraForge has today (and keeps)

- **Mapping and LOD.** Six cube faces, each a quadtree of 33 x 33 patches with skirts, mapped with the tangent warp `dir = normalize(n + s tan(u pi/4) + t tan(v pi/4))`. The largest cell is 1.41x the smallest, against 5.2x for a plain normalized cube (unified README, "Design"). Zucker and Higashi compare exactly these projections and rate the tangent warp as close to the best area balance for its cost [2]. Patches split when `dn < reachM(...)` (`gpu-terrain.js:58, 115-117`), with TAU = 4 px at the render scale in use (`:22`) and at most 640 patches (`:28`). The geomorph weight `morphWeight` (`:49`) is the CDLOD morph in all but name: odd vertices slide to the parent's edge between 0.6 and 1.0 of the parent's reach [1].
- **Heights.** `terrain.js shape()` (`:254-281`) stacks plate fields from a padded cube map, then fbm, folded belts, plateaus, basins, ridged mountains (`1 - |2 fbm - 1|`), river carving, and fine octaves at 40, 300 and 2500 per radian. The GLSL twin (`gpu-terrain-glsl.js HEIGHT_LIB`) agrees within 0.57 m worst case on the card, and `gpu-terrain-ref.js terrainAtRef` agrees to 1e-9 km in JS.
- **Noise.** 3D value noise with a smoothstep fade over an integer hash (`gfx.js:90-117`; GLSL `gpu-terrain-glsl.js:52-70`). The hash is integer arithmetic in both languages (`Math.imul` and `uint`), so lattice values are bit-identical. Only the float interpolation differs between float64 and float32.
- **Precision.** Patch middles are eye-relative in float64, and the lattice is patch-local (1024 m cells mod 4096), so a meter is a meter on any world.
- **World preparation.** `world-prep.js prepTick` (`:49`) runs generators within `PREP.budgetMs = 1.5` (`:18`): plates, faces, drainage, maps. The drainage carve fades in over 2.5 s, so the ground never pops.

**Verdict.** Keep the mapping, the LOD scheme and the twin-implementation discipline. They already match the literature's best practice for a custom planetary engine. Algorithm work should go into *what feeds the height function* and *what stands on it*.

### 1.2 Finding: the second lattice (latitude/longitude) under rocks and rivers

- **Where:** `world3d.js:431-460` (`ROCK_LAYERS` and `layerTop`: a 40 m latitude grid with `dph = dth / max(0.15, cos(rowLat))`), `terrain.js:290, 337` (drainage on a 384 x 192 equirectangular grid, `dirOf` from latitude and longitude), and the 1024 x 512 river and lake raster that `carve` samples (`terrain.js:293-307`).
- **What goes wrong:**
  - Near the poles, a rock cell's longitude span grows until the `0.15` clamp. Rocks thin out, then stretch east-west.
  - The drainage grid's cells shrink toward the poles. Its 8-neighbor flow is anisotropic there, which is why rivers above 78 degrees of latitude and lakes above 72 degrees are skipped outright (`terrain.js` river and lake loops).
  - Stage 3's README plan places scatter from "the patch's lattice cell", which is a third lattice. If rocks for the picture come from patch cells and rocks for the wheels come from latitude and longitude, P1-8's "what you see is what you collide with" breaks.
- **Proposed fix (T1).** Name one placement lattice in `docs/terrain/contract.md`: **cube face, level and integer cell**, using the same `faceDir` tangent warp as the patches. Then:
  1. A scatter layer is `{ face, level, cellM, density(biome, slope, alt, moisture), kinds }`. An instance is a pure function `(worldSeed, face, level, ix, iy, k) -> { dir, yaw, scale, lean, shapeSeed }` that uses only integers to choose (the `hash` already in both languages) and floats only to place.
  2. `world3d.js layerTop` finds candidate cells with `dirToFace` (`gpu-terrain.js:43`) instead of latitude and longitude, and checks the 3 x 3 neighbors on the same face. A cell on a face edge also checks the neighbor face, which the patch skirts already handle for the picture.
  3. Move drainage to a cube-face grid (6 x 128 x 128 = 98,304 cells, close to today's 73,728). Priority flood and flow accumulation work unchanged on any graph. Neighbors across face edges come from the same adjacency table the patch quadtree uses. Removing the pole special cases is the gain.
  4. **Save compatibility:** changing where rocks stand moves rocks under a saved rover. Gate it behind a per-world `terrainVersion` in `terrainParams` (`gpu-terrain.js:196`): saved worlds keep version 1 until the owner decides otherwise.
- **References:** cube-to-sphere area balance [2]; CDLOD quadtree [1].

### 1.3 Rocks: from facets to seeded convex polytopes (T2)

`rocks.js` already has the contract stage 3 needs: one description that the renderer draws and `world3d.js boulderTop` stands on (`rocks.js:1-5`, `rockHeight` at `:48`). The shape (N feet, N shoulders, one crown) is why "the rocks are pyramids" (`docs/TODO.md`, stage 3).

**Proposal.** A rock is the **intersection of half-spaces**: a seeded convex polytope.

- **Shape.** Start from a seeded ellipsoid's bounding planes (8 to 14 planes with jittered normals), then add 2 to 6 "Voronoi cuts" (planes through seeded points, so faces look fractured, not faceted). Sink the result by `0.15 s0`, as today.
- **Collision (JS):** the top surface at local (x, y) is `min over upward planes of (d - a x - b y) / c`, clamped to the ground. This is exact, O(planes), and has no triangle search, so it is cheaper than today's per-facet barycentric test (`rocks.js:48-60`).
- **Picture (GLSL):** an instanced low-poly sphere (an icosphere of 42 or 162 vertices) whose vertices are projected onto the polytope: each vertex moves inward to the nearest plane along its ray, `t = min_i (d_i / dot(n_i, v))`. Flat-shade per face with `dFdx`/`dFdy` normals, which reads well at 320 x 180. The same planes are sent as a per-instance texture row, or regenerated in GLSL from `shapeSeed` with the shared integer hash.
- **Parity test:** like `tests/gpu-terrain.test.mjs`, compare `rockTopJS(x, y)` with a GLSL height read at 500 seeded points per kind. Target: under 1 cm, because both are the same plane set.
- **Ground fit:** tilt by the slope from `slopeAt` (`world3d.js`) and sink by at least the measured GPU-versus-JS ground difference (0.57 m worst case, unified README). The base of a rock is then never seen floating, whichever side is lower.
- **Noise detail** (pits, strata) goes only into the *shading*, as normal perturbation, never into collision.

**Trees** stay as the TODO describes: a space-colonization generator [8] building a small pool of meshes per species in the background (the `prepTick` pattern), with per-instance variation in the vertex shader. For collision, trees are a trunk cylinder in JS only. The branch geometry never reaches physics, so drift between the picture and the wheels can only come from placement, and T1 makes placement exact.

### 1.4 Heightfield algorithms worth adopting (and the ones to skip)

| Technique | What it gives | Fit for TerraForge | Recommendation |
|---|---|---|---|
| **Gradient or simplex-style noise** (instead of value noise) | Fewer grid-aligned artifacts and a better spectrum; cheap analytic derivatives | High. Keep the integer hash, so JS and GLSL still agree bit-exactly on the lattice | New octaves only (fine octaves, scatter density, crater jitter). Leave existing coarse octaves alone unless `terrainVersion` moves |
| **Ridged multifractal** (Musgrave [7]) | Sharp crests with weights fed back across octaves (smooth valleys, rough ridges) | Today's ridge term is `1 - |2 fbm - 1|` without the cross-octave weight | Add the weight to the ridge octaves for mountain belts (`m > 0.02` branch of `shape()`) |
| **Derivative-damped fbm** ("eroded" fbm, Quilez [4]) | Erosion-like gullies at almost no cost: each octave is scaled by `1 / (1 + |grad|^2)` of the octaves so far | High, and pure arithmetic, so the twins stay in sync | Use it for the fine octaves (40 / 300 / 2500 per radian). This is the cheapest "eroded" look available |
| **Domain warping** (Quilez [3]) | Folded, sheared, organic shapes | Already used once (the stripe `warp` in the belts) | Warp the plate boundary input and the biome or moisture field; keep the warp octaves low (2 to 3) so float32 parity holds |
| **Stream-power erosion on a drainage graph** (Cordonnier et al. [6]) | Valleys and dendritic ridges at the scale of the continent, from uplift and incision | Very high: `riversGen` already does priority flood plus flow accumulation (`terrain.js:334-406`). Incision `dh = -k A^m S^n dt` is a few more O(n) passes in topological order | Add 10 to 30 implicit iterations to `riversGen` on the cube-face grid (T1), and store an "erosion delta" next to the valley raster. Sliced like today's job, done once per world, nothing at runtime |
| **Thermal erosion** (talus slump) | Scree slopes, softened cliffs | Analytic version: clamp the fine-octave slope above a talus angle | Do it as a shading and material blend (scree material on slopes above the talus angle in stage 2's `surface()`), not as a simulation |
| **Particle or droplet erosion** (Lague [9]) | Beautiful local gullies | Order-dependent, unbounded cost, needs a stored map, and doesn't scale to a planet | Skip at runtime. Use it offline only for authored hero sites, baked into a small stored delta |
| **GPU pipe-model erosion** (Mei et al. [5]) | Fast, interactive erosion | Needs many float passes and a readback for collision, which breaks "one GPU frame, no readback" | Skip, except as an offline baking tool |
| **Craters as a per-cell layer** | Size-frequency craters below the map's craters, continuing to rover scale | `craterRelief` loops over every crater (`world3d.js:412-425`; up to 160 in GLSL) and stops at the map's size | Add a hashed per-cell crater layer (power-law sizes) on the cube lattice. Morphology from planetary science [12]: simple bowls below a diameter threshold; central peaks and terraces above; ejecta as noise-modulated falloff |

**Craters (more).** Bucket the map's crater list by cube face and coarse cell, so a sample checks a few craters, not 160. In the per-cell layer, size follows a power law (many small, few large). Each crater is the existing bowl-and-rim profile with 2 to 3 octaves of radial noise on the rim, so no two match (the stage 3 TODO asks for this). Stage 3's decal overlay (ejecta rays, darkened rims) then reads the same descriptors in `surface()`.

**Float32 guardrails for anything new.** New octaves above about 3000 per radian must use the patch-local lattice, like the 30,000-per-radian bump. Warps must stay low-frequency. Every term must have a JS twin with a test against `terrainAtRef` (the unified README's 500-direction check is the model).

### 1.5 Deterministic CPU/GPU parity: the contract to write down

Put the following in `docs/terrain/contract.md`, from what TerraForge already does well plus T1 and T2:

1. **Choosing uses integers only.** Whether a cell holds an instance, which kind, which seed: always `hash(int, int, int)` (bit-exact in JS and GLSL). Never compare a float noise value to a threshold to decide *existence*. Float noise may only scale a probability that is then compared to a hash.
2. **Placing may use floats; heights come from the twins.** A position comes from integer cell plus hashed jitter. The ground height under it is `terrainAtRef` in JS (collision) and the patch height layer on the card (picture). The documented gap (up to 0.57 m) is absorbed by sinking: every instance's base goes at least 0.6 m into the ground.
3. **Collision shapes are analytic and shared.** Rocks are polytope planes (T2); trees are cylinders; nothing is GLSL-only. A shape the wheels can feel is generated by a JS function the shader mirrors, with a parity test.
4. **Visual-only motion never feeds physics.** Wind sway, grass bend and snow cover are vertex-shader only. Gusts are a function of (time, position) from `weather.js windOf` (`:45`) with a shared seed, so they are deterministic but never consulted by collision.
5. **The lattice is cube face, level and cell** (T1), and the version is per world (`terrainVersion`).
6. **Tests:** JS against GLSL height (exists), JS against GLSL rock top (new), a scatter census per cell (same instance list from the JS descriptor and from a GPU-side readback in a test only), and a golden-run `drive-out` with `?terrain=unified` and boulders present.

### 1.6 Streaming, LOD and generation in slices

- **Keep CDLOD-style patches.** Clipmaps (fixed rings around the eye) are a good fit for flat worlds and for the sea, which TerraForge already does as a camera-centered clipmap. A planet descent from 4000 km to 30 m is a better fit for the quadtree, which TerraForge already has [1].
- **T3: predictive patch prefetch.** The unified README's known gap is "a first sight of 100 patches (SwiftShader: 200 ms), none made ahead yet". Proposal:
  1. In `prepTick`, call `selectPatches` for the eye predicted at +1 s and +3 s along its velocity (descent, glide, rover drive), with the same focal length and TAU.
  2. Queue the missing patch layers and run at most N height passes per frame (start at 8; a height pass is 35 x 35 evaluations on the card) under `PREP.budgetMs`.
  3. On a new world, run a coarse warm-up (levels 0-6 of the faces facing the approach) while the world is still far away, which is when `baseJob` already builds its tables.
  - The LRU of 768 layers (15 MB of heights) is enough for one world plus a prefetch margin.
- **Continuum (P1-7).** A jump should prepare the destination's *terrain parameters* (plates, faces, drainage, tables) on the `prepTick` pattern while the jump plays, and should not touch the current world's patch cache until arrival. Split the cache by world (key prefix `body:` already exists in `patchKey`, `gpu-terrain.js:130`), so the destination's level 0-4 patches can be made during the last seconds of the jump.
- **Scatter streaming.** Instances are generated per patch when a patch first appears (CPU, from the descriptor), into a per-patch instance buffer released with the patch. LOD by size on screen with the dithered crossfade (DECISIONS' LOD rule); impostors beyond the last mesh LOD.

### 1.7 Wind and weather on the terrain (stage 4 prerequisites)

- One **wind uniform block** per frame from `weather.js windOf(sl, level)` (direction and strength), plus a low-resolution **gust texture** (for example 64 x 64) scrolled along the wind. Gusts then travel across the landscape as waves (the TODO's requirement), at one texture read per vertex.
- Vegetation animation follows the principles in GPU Gems 3, chapter 16 [10]: a main bend of the whole plant from the wind, plus detail flutter with phase per branch from vertex attributes. Phase comes from the instance hash, so a stand of trees never moves in lockstep.
- **Wet, snow and puddle looks** are `surface()` terms driven by a per-world precipitation history (a few floats per coarse cell), not simulations.

---

## Part 2. Retro pixel art lighting

### 2.1 What TerraForge has today

- **Post chain on the card** (`render-post.js:317-331`): SSAA downsample, then bloom, FXAA, sharpen, motion blur, then the filmic tone curve (`compose-gl.js:135-151`, numbers in `src/render/tone.js`), then palette and dither (`compose-gl.js:111-133`).
- **Palette and dither are one table builder** for both the processor and the card (`post.js quantTables`, `:450-500`). The dither is 2 x 2 or 4 x 4 Bayer, anchored to screen pixels (`post.js:389`). The thresholds are scaled to 0.8 so near-flat shades stay solid (`post.js:465-468`), and set palettes use a red-weighted RGB distance (`post.js:391-405`). Palette and dither are off by default, as a matter of taste (`graphics.js:37-38, 49`).
- **Depth effects:** haze, star-only screen-space shafts (`post-gl.js:237-273`), DOF, SSAO on ULTRA (`graphics.js:56`). A small blur in RGBA16F already exists (`post-gl.js:832`), so float targets are already used for side buffers.
- **Lighting library twins:** `lighting.js` has `sunSoft`, the cone and range falloffs, and `bayer`, with the GLSL twin `GLSL_LIGHT` (`:54-79`).
- **Baked Beetle lighting:** per-corner AO, lamp bounce and sky (`docs/lighting/README.md` step 2).

### 2.2 L1: the RGBA16F frame, and what really blocks it

`zModeFor` (`frame.js:87-95`) already turns on `EXT_color_buffer_float` and calls the result 'float' mode. That extension makes RGBA16F, RGBA32F and R11F_G11F_B10F color-renderable [16] and is broadly available on WebGL2 [16]. So the capability check is done. The code changes are:

| Where | Today | Problem on RGBA16F | Fix |
|---|---|---|---|
| `frame.js:122` | slot `color: tex(gl.RGBA8)` | none (the change) | `mode === 'float' ? gl.RGBA16F : gl.RGBA8` |
| `frame.js:167` | the processor raster uploaded with `UNSIGNED_BYTE` straight into the slot | `texSubImage2D` with bytes is not a valid source type for an RGBA16F texture | Upload into the existing RGBA8 layer texture (`compose-gl.js:374` `lc`), then draw it into the slot with a pass that decodes display gamma to linear. One extra draw, only on frames where the processor drew |
| `frame.js:246` (readback), `:298` (capture) | `readPixels(..., RGBA, UNSIGNED_BYTE)` | Reading bytes from a float attachment isn't guaranteed | Read back only from the post-tone RGBA8 target (add one RGBA8 slot that the tone pass writes), or read as `FLOAT` and convert. Prefer the first: readbacks are already rare |
| `post-gl.js:744` | bloom `threshold = 190` (bytes) | Meaningless on linear HDR | Threshold on linear luminance (for example 1.0), with a soft knee; emissive materials above 1 then bloom on purpose |
| `compose-gl.js:135-151` tone | Decodes with `pow(base, 2.2)` because the input is display-encoded bytes | On a linear frame, decoding twice darkens everything | Two shader variants: `LINEAR_IN` for 'float' mode (no decode), and today's for 'bytes' mode |
| `tests/tone-mapping.test.mjs` | Checks the shader against `toneRgb` | Needs the linear-input variant | Add cases above 1.0 (the shoulder is already defined there) |

**Fallback.** 'bytes' mode and the processor path stay exactly as today, matching the lighting track's "card-only" rule. The tone curve already treats over-bright input correctly, so step 3's lights have headroom on day one.

### 2.3 L2: the HDR post order that keeps pixels crisp

Recommended order on the card in 'float' mode:

1. Scene in linear HDR (models, terrain, ground, sea, sky).
2. Haze, fog and shafts (linear, depth-aware).
3. Bloom (linear; threshold on luminance; 2 to 3 small levels at 320 x 180, which is cheap).
4. Exposure: a fixed value per scene, or slow auto-exposure from a 1 x 1 or 8 x 8 reduction of the bloom chain's smallest level (no readback: the value stays in a texture the tone pass samples).
5. Tone curve (today's knee and shoulder) to display gamma, **into an RGBA8 target**.
6. FXAA and sharpen (LDR, as they were designed). Today they run before the tone curve (`render-post.js:322-325`), which is fine on RGBA8 but wrong on HDR: FXAA's luma edges and sharpen's halos explode on values above 1.
7. Palette and ordered dither (`quant`), unchanged and still one table for both paths.
8. When the palette is off (the default), add **a half-LSB dither at the 8-bit step** (a 4 x 4 Bayer or a 64 x 64 blue-noise tile, static, screen-anchored). Dark, smooth gradients, like haze in a dim corridor or the night-side terminator, otherwise band at 8 bits once lights and fog are richer. At half an LSB the pattern can't be seen as texture; it only removes contour lines.
9. Nearest upscale to the window, as today.

**Why this keeps the look.** All the fine detail is made at the internal resolution and quantized once, at the end. Bloom and fog add soft light, but the palette and dither step turns the soft gradient back into crisp pixels in a stable pattern. That is the "pixelated Alien Isolation" balance.

### 2.4 L6 and dithering: what to use where

| Use | Pattern | Why |
|---|---|---|
| Final palette quantization (PALETTE on) | **Bayer 4 x 4, screen-anchored** (keep); optionally an 8 x 8 Bayer or a 64 x 64 blue-noise tile as a third DITHER option | Static on a still view, so nothing shimmers. Blue noise [9b] has no visible grid but looks "noisier" at 320 x 180; offer it, don't impose it |
| Final 8-bit step (PALETTE off) | Half-LSB Bayer or blue noise, static | Removes banding invisibly (see 2.3) |
| Stochastic sampling inside effects (fog march offsets, PCF taps, SSAO directions) | **Interleaved 4 x 4 Bayer offsets, or spatiotemporal blue noise** [9a], followed by a 4 x 4 depth-aware blur at the internal resolution | Noise is resolved *before* quantization, so the palette never sees it |
| Never | Temporal noise in the final quantization | At 320 x 180 each pixel is 3-6 screen pixels wide; changing the pattern every frame reads as flicker, not smoothness |

**Palette quality (L6).** `post.js setTable` (`:391-405`) picks the nearest set color by a red-weighted RGB distance. Two upgrades, both inside `quantTables`, so the processor and card stay identical by construction:

1. **Nearest color in Oklab** [13]. It is perceptually uniform, so dark blues and rust tones in `c16` stop snapping to the wrong neighbor. It only changes how the table is built (once per palette): zero runtime cost.
2. **Pattern dithering for set palettes** (Yliluoma or Knoll-style [14]). For each 32^3 color and each of the 16 Bayer cells, precompute which palette color to emit, so the cells mix two or three palette colors in proportions that reproduce the target. That is a 512 KB table (32,768 x 16 bytes) and the same single texture fetch as today. Today's approach (nudge each channel by a fixed `spread = 56`, then take the nearest) gives uneven ramps on irregular palettes like `c16`.

### 2.5 Camera stabilization and texel-snapped shadows (no pixel crawl)

TerraForge mostly uses perspective cameras (cockpit, chase, cab, walking), so the orthographic "snap the camera to the texel grid, then shift the output back by the error" technique [11] doesn't apply to rotation. Where it helps, and what to do instead:

- **Shadow maps (step 4): snap the light's projection to shadow texels** [15]. For the sun or any directional light, fit the light frustum with a bounding sphere (so its size doesn't change as the camera turns) and round its origin to whole shadow texels in light space. Shadow edges then stop crawling as the camera moves. For spot lights attached to the Beetle (headlamps, searchlights), the light moves rigidly with the geometry it lights, so crawl is small. Size these maps so one shadow texel is about one screen pixel at the distances that matter (a 256 x 256 tile is often enough at 320 x 180).
- **Pixel-crisp penumbras:** one hardware-compare tap, or a 2 x 2 PCF, with the result **thresholded by the screen Bayer cell** instead of blended. Shadow edges become a stable 1-2 pixel dither band instead of a blur, matching the palette's look.
- **Chase camera:** an optional *translation* snap in camera space to a whole internal pixel at the subject's depth, with the screen-shift compensation [11]. It removes crawl on the Beetle's body while driving straight. Treat it as an experiment on `drive-out`; it can't fix rotation.
- **Already right, so keep it:** the terrain's detail octaves fade in only where they span a few pixels (`gpu-terrain-glsl.js:353, 429-434`), the screen-anchored dither, and the dithered LOD crossfade. These are the main reasons TerraForge doesn't shimmer today.
- **Sun motion:** keep `sunSoft`'s eased terminator (`lighting.js:30-41`). The same principle (smooth the directional light's attenuation) is the published fix for shadow flicker under a slowly moving sun [11].

### 2.6 L3: clustered forward lights for WebGL2 at 320 x 180 (lighting step 3)

Olsson et al.'s clustered shading [10b] assigns lights to 3D cells of the view frustum, so each pixel loops only over its cell's lights. At TerraForge's resolution it gets cheap:

- **Grid:** 16 x 9 tiles (20 x 20 px at 1x, 40 x 40 at 2x) x 16 exponential depth slices = 2,304 clusters.
- **Binning on the CPU in JS** each frame: the Beetle's layout has 63 night lights (lighting README), and a station has tens to low hundreds. Sphere or cone against cluster AABB tests over 2,304 cells cost well under a millisecond. Upload two data textures, because WebGL2 has no storage buffers: a light texture (RGBA32F: position and range, color and intensity, direction and cone), and a cluster texture (RG32UI: offset and count into an index texture, R16UI).
- **Shading:** in `gpu-models-glsl.js` (and later the ground and the terrain), loop over at most 8 to 16 lights per cluster using today's `lsRange` and `lsCone` falloffs from `GLSL_LIGHT`. The bake stays the bounce and AO term (step 2), and clustered lights add the direct light and the pools.
- **Emissive strips** (the README's "floor strips and console glow are the main light"): treat each flagged strip as a **short line light** with the representative-point method for diffuse [17]. One extra light per strip gives the pool of light on the floor that the per-corner bake can't.
- **Light units:** move `layout.json` intensities to one physical-ish unit (lumens or candela, as in Frostbite's PBR notes [17]). Exposure, not per-light fudge, then balances day and night, and HDR lets a headlamp's pool be ten times brighter than the cab glow without clipping.
- **Processor parity:** the processor path keeps today's bake-only look (card-only rule). Document it as an accepted visual gap in `DECISIONS.md`, like steps 1 and 2.

### 2.7 L5: volumetric fog and local light shafts

Two steps, both card-only:

1. **Generalize the existing shafts pass to spotlights (cheap, P2-2).** `post-gl.js shaftsGather/shaftsSmear` (`:237-273`) already smears light toward one screen point (the star). Run it for the 1 to 4 brightest spotlights in view: the screen position of the light's origin, an occlusion mask from depth, 20 steps. That gives hangar floods, the cab's searchlights and lamp posts their shafts in days, not weeks.
2. **A small froxel grid (the proper version)** per Wronski [11b] and Hillaire [11c]: 40 x 23 x 32 froxels (8 x 8 px tiles at 1x). WebGL2 has no compute shaders or 3D render targets, so store the volume as a 2D atlas (32 slices side by side) written by one fullscreen fragment pass. Each froxel gathers density (a haze value per room plus a noise term for dust and steam) and in-scattering from the clustered lights (with shadow-map lookups for `shadow` lights). A second pass integrates front to back along z. The main pass then reads it with one trilinear fetch per pixel.
   - Jitter the sample position per froxel with the 4 x 4 Bayer cell, and resolve with the depth-aware blur from 2.4.
   - Indoors only at first (stations, hangar, the Beetle's cabin); outside, the existing haze and clouds stay.

### 2.8 Emissive, CRT and failing lights

- **CRT screens in the world:** a material with emissive above 1 (so it blooms in HDR), with scanlines and pixel structure at the *texel* level of the screen surface (not the screen pixel, which would alias at 320 x 180), plus a faint curvature vignette. The pixel grid of the internal frame does the rest.
- **Flickering and failing lights:** a per-light curve from a seeded hash (deterministic, so replays and screenshots match), drive the clustered light's intensity and the emissive together, so the pool and the source flicker in step. Add an accessibility setting that caps flicker frequency below about 3 Hz.
- **Lens flares and bloom on lights:** with HDR bloom from L2, flares are a small post pass from the same bright-light list as the clusters.

### 2.9 Ambient occlusion and baked light beyond the Beetle

- **Keep the per-corner bake** and extend it (lighting step 5) with the lightmap UV set the README asks for. The bake already proved itself (0.3 to 0.7 ms with or without; under the noise).
- **Analytic contact AO for scatter:** darken the ground under each rock and tree with an ellipse occluder term per instance. The closed form for sphere and ellipsoid occlusion is a few multiplies (Quilez [4b]), deterministic, and runs on the descriptor (T1), so CPU and card agree.
- **Screen-space AO:** at 320 x 180, GTAO [18] costs little (57,600 pixels), but screen-space AO halos are large in *pixels* at this resolution. Keep it on ULTRA only, with a short radius, and let the bake and contact AO carry the look.
- **Heightfield sun shadows on terrain:** for mountains and crater rims, march along the sun direction in the patch's own height layer (35 x 35, already on the card) for 8 to 16 taps. That gives long dusk shadows without a planet-sized shadow map.

---

## Part 3. Adoption roadmap for TerraForge (prioritized)

Effort: S (days), M (one to two weeks), L (more). Every item keeps the processor fallback as it is, follows the LOD rule and the one-GPU-frame rule, and adds a parity or regression test in the style of the existing ones.

### Phase 0: write the contracts (S)
1. `docs/terrain/contract.md` (TODO "Next up" item 5) with section 1.5 above: integer choosing, the cube-face lattice, analytic collision shapes, visual-only motion, a per-world `terrainVersion`, and the test list.
2. A `DECISIONS.md` entry for the HDR post order (2.3) and the card-only accepted gaps.

### Phase 1: the float frame (M); blocks everything in lighting
1. L1: RGBA16F slots in 'float' mode, the raster through `lc` and a pass, readback after the tone curve (`frame.js:122, 167, 246, 298`; `compose-gl.js:374`).
2. L2: post reorder, a linear bloom threshold, and the half-LSB final dither.
3. Verify: the tone tests above 1.0; `node tools/lighting-track-shots.mjs --step tone` mean brightness unchanged at exposure 1; no change in 'bytes' mode (`?gpuz=bytes`).

### Phase 2: lights that light (M-L)
1. L3: clustered forward lights from the models' light slots and emissive strips (lighting step 3).
2. The CRT material and failing-light curves (2.8), and the spotlight shafts generalization (L5 step 1).
3. Verify: the Beetle night shots (cab, cabin, outside) against the step 2 pictures; the cost on the RTX 3060 Ti with `tools/terrain-descent.mjs --realgpu`-style runs.

### Phase 3: stage 3 on a sound lattice (M-L), in parallel with Phase 2
1. T1: the cube-face lattice for scatter and rock collision (behind `terrainVersion` 2).
2. T2: polytope rocks with the JS/GLSL parity test; trees from the space-colonization pool; contact AO.
3. T3: predictive patch prefetch in `world-prep.js`.
4. Verify: golden-run `drive-out` on `?terrain=unified` (detours still reported); no first-sight hitch above the measured p95 on the descent.

### Phase 4: shadows and volumes (M-L)
1. L4: a shadow atlas for `shadow`-flagged lights, texel-snapped, with dithered hard edges (lighting step 4).
2. L5 step 2: the froxel volume indoors.
3. Heightfield sun shadows on terrain.

### Phase 5: richer worlds (M)
1. T4: stream-power erosion in the drainage job (cube-face grid) and derivative-damped fine octaves, for new worlds or `terrainVersion` 2.
2. Crater buckets and a per-cell crater layer with simple and complex morphology.
3. Stage 4: wind uniforms and the gust texture, then rain, snow and wet looks on `surface()`.

### Phase 6: palette polish (S)
1. L6: Oklab nearest color and pattern dithering for set palettes, plus an optional blue-noise DITHER row.

**What not to do.** Don't swap the LOD scheme (it is already CDLOD-grade). Don't run erosion simulations at runtime. Don't put temporal noise in the final quantization. Don't make any collision shape GLSL-only. Don't switch engines.

---

## Risks and open questions

- **Saves and terrain changes.** Anything that moves the ground or rocks needs `terrainVersion`. Open question for the owner: should existing generated worlds stay on version 1 forever, or migrate when the player is not landed?
- **Float frame memory and bandwidth.** RGBA16F doubles color bandwidth. At 640 x 360 (2x) that is about 1.8 MB per slot, which is negligible on desktop cards; still measure on the owner's RTX run.
- **WebGL2 limits.** No compute and no storage buffers, so clusters and froxels live in data textures and 2D atlases. That works, but keep counts bounded (16 lights per cluster).
- **Untested here.** Nothing in this document was run. The effort labels are judgment, not measurement.

## References

1. F. Strugar, "Continuous Distance-Dependent Level of Detail for Rendering Heightmaps (CDLOD)," *Journal of Graphics, GPU, and Game Tools* 14(4), 2009. https://aggrobird.com/files/cdlod_latest.pdf ; code: https://github.com/fstrugar/CDLOD
2. M. Zucker, Y. Higashi, "Cube-to-sphere Projections for Procedural Texturing and Beyond," *JCGT* 7(2), 2018. https://jcgt.org/published/0007/02/01/
3. I. Quilez, "Domain warping." https://iquilezles.org/articles/warp/
4. I. Quilez, "Value noise derivatives" (the derivative-damped, eroded-looking fbm). https://iquilezles.org/articles/morenoise/ ; 4b. "Sphere ambient occlusion" and related analytic occlusion articles: https://iquilezles.org/articles/
5. X. Mei, P. Decaudin, B.-G. Hu, "Fast Hydraulic Erosion Simulation and Visualization on GPU," Pacific Graphics 2007. https://inria.hal.science/file/index/docid/402079/filename/FastErosion_PG07.pdf
6. G. Cordonnier, J. Braun, M.-P. Cani, B. Benes, E. Galin, A. Peytavie, E. Guérin, "Large Scale Terrain Generation from Tectonic Uplift and Fluvial Erosion," *Computer Graphics Forum* 35(2), 2016. https://www.cs.purdue.edu/homes/bbenes/papers/Cordonier16CGF.pdf
7. D. Ebert, F. K. Musgrave, et al., *Texturing & Modeling: A Procedural Approach* (ridged multifractal terrain). https://userpages.cs.umbc.edu/ebert/book_toc.html
8. A. Runions, B. Lane, P. Prusinkiewicz, "Modeling Trees with a Space Colonization Algorithm," Eurographics Workshop on Natural Phenomena, 2007. https://algorithmicbotany.cpsc.ucalgary.ca/papers/colonization.egwnp2007.html
9. S. Lague, "Hydraulic Erosion" (droplet erosion). https://github.com/SebLague/Hydraulic-Erosion ; 9a. A. Wolfe et al., "Spatiotemporal Blue Noise Masks," EGSR 2022. https://research.nvidia.com/publication/2022-07_spatiotemporal-blue-noise-masks ; 9b. C. Peters, "Free blue noise textures." https://momentsingraphics.de/BlueNoise.html
10. T. Sousa, "Vegetation Procedural Animation and Shading in Crysis," *GPU Gems 3*, chapter 16. https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis ; 10b. O. Olsson, M. Billeter, U. Assarsson, "Clustered Deferred and Forward Shading," HPG 2012. https://www.cse.chalmers.se/~uffe/clustered_shading_preprint.pdf
11. D. Holland, "3D Pixel Art Rendering" (camera snap plus screen-shift compensation; smoothing directional light against shadow flicker). https://www.davidhol.land/articles/3d-pixel-art-rendering/ ; 11b. B. Wronski, "Volumetric Fog: Unified compute shader based solution to atmospheric scattering," SIGGRAPH 2014. https://advances.realtimerendering.com/s2014/wronski/bwronski_volumetric_fog_siggraph2014.pdf ; 11c. S. Hillaire, "Physically Based and Unified Volumetric Rendering in Frostbite," SIGGRAPH 2015. https://advances.realtimerendering.com/s2015/
12. Cratermaker documentation, "Morphology" (simple and complex craters, ejecta). https://cratermaker.readthedocs.io/en/latest/user-guide/morphology.html
13. B. Ottosson, "A perceptual color space for image processing" (Oklab). https://bottosson.github.io/posts/oklab/
14. J. Yliluoma, "Arbitrary-palette positional dithering algorithm." https://bisqwit.iki.fi/story/howto/dither/jy/
15. Microsoft, "Common Techniques to Improve Shadow Depth Maps" (texel snapping, stable frustum fitting). https://learn.microsoft.com/en-us/windows/win32/dxtecharts/common-techniques-to-improve-shadow-depth-maps
16. MDN, "EXT_color_buffer_float extension" (RGBA16F, RGBA32F and R11F_G11F_B10F color-renderable on WebGL2). https://developer.mozilla.org/en-US/docs/Web/API/EXT_color_buffer_float ; Khronos spec: https://registry.khronos.org/webgl/extensions/EXT_color_buffer_float/
17. S. Lagarde, C. de Rousiers, "Moving Frostbite to Physically Based Rendering" (light units, area and line lights, representative point). https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/course-notes-moving-frostbite-to-pbr-v32.pdf
18. J. Jimenez, X. Wu, A. Pesce, A. Jarabo, "Practical Realtime Strategies for Accurate Indirect Occlusion" (GTAO). https://www.activision.com/cdn/research/PracticalRealtimeStrategiesTRfinal.pdf

*Written by Grok Bot. Reading only; no code was edited.*
