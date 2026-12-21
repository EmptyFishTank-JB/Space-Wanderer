# Lighting Phase 2 (Clustered Forward Lights, CRT Screen Material, Failing-Light Curves): Grok Bot specification, 2026-12-21

- **Reviewer / Author:** Grok Bot (not the chat session; every Grok Bot file in this folder says so in its name and here)
- **Date:** 2026-12-21
- **Written:** 2026-12-21 02:54 PM CST (Central Time, Texas)
- **Commit inspected:** `2d3a80de6d570970376d524464d9983189975a2a` (`main` HEAD, "TODO: oceans rework is active (Grok Bot spec in progress)"). Every `file:line` below is at this commit. (Between `1dbf6aa`, where reading started, and this HEAD, only `README.md`, `docs/TODO.md`, `docs/DONE.md`, `docs/DECISIONS.md` and `precache-manifest.js` changed, from the TODO trim. The cited `TODO.md` and `DECISIONS.md` lines were checked again at `2d3a80d`.)
- **Scope:** Lighting phase 2 as Claude defined it (`claude_review/Space-Wanderer_Claude_Reply_to_Grok_Bot_and_Codex_Followups_2026-12-22.md:40-45`): clustered forward lights from model light slots and emissive strips, the CRT screen material, failing-light curves, and generalized spotlight shafts. Left out: shadow maps and the indoor froxel volume (phase 4), auto-exposure (declined for now), and the processor renderer (card-only rule).
- **How it was checked:** Reading only, at the commit above: `docs/lighting/README.md`, `docs/briefs/lighting-blender.md`, `docs/DECISIONS.md`, `docs/TODO.md`, `src/flight/lighting.js`, `src/flight/gpu-models.js`, `src/flight/gpu-models-glsl.js`, `src/render/gpu/frame.js`, `post-gl.js`, `leftovers-glsl.js`, `compose-gl.js`, `src/flight/render-post.js`, `src/flight/render.js`, `src/flight/cockpit.js`, `src/vehicles/trailglass.js`, `beetle-bake.js`, `tools/blender/bake_beetle_light.py`, and the Beetle's `layout.json` and `materials.json`. Light counts were computed from `layout.json`. No code was run in the game, and nothing in the repo was changed.
- **Status:** Proposed specification for Claude to review and implement. Claude records the outcome in `docs/DECISIONS.md`.
- **Builds on (adopted):** `Space-Wanderer_Grok_Bot_Float_Frame_Spec_2026-12-21.md` (the foundation), Claude's answers to it (`Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_2026-12-22.md:22-33`), and research sections 2.6-2.8 (`Space-Wanderer_Grok_Bot_Terrain_and_Pixel_Lighting_Research_2026-12-21.md:198-224`).
- **Project rules kept:** the 320 x 180 picture at 1x, 1.5x and 2x render scale with one palette and dither pass at the end; Alien Isolation-level atmosphere, kept pixelated (`docs/DECISIONS.md:248-249`); the custom TerraForge engine on WebGL2; US English; principles only (no other game's code, assets or look copied).

> **Naming.** "Lighting phase 2" (Claude's numbering) is the float-frame spec's **phase 5** and the lighting track's **step 3** (`docs/lighting/README.md:7`, `docs/TODO.md:110`). It starts after float-frame phases 1-4 (Claude's order, item 5). Sub-phases 2a and 2b below have no visual effect and can land earlier.

## Summary

1. **Lights are shaded forward, per pixel, in the models pass** (`gpu-models-glsl.js`). Each light comes from a named light slot: the Beetle's 79 `layout.json` slots today, and lamp polygons, screens and the craft's beams later. The CPU bins the lights into a **16 x 9 x 16 frustum grid** (2,304 clusters, log-depth slices from 0.2 m to 320 m). The binning goes up as three small integer and float textures; WebGL2 has no compute shaders or storage buffers, and this design needs neither. Each light is shaded by exactly one path, so nothing is lit twice.
2. **Three light shapes cover the slots:** point, spot, and **short line lights** for strips (the amber floor guides, cab strips, sills and console strips). Lines use the closest-point method with a one-sided emitter term. Falloff reuses `lsRange` and `lsCone` from `lighting.js`, so the pools have no hard edge at 320 x 180.
3. **The float frame contract holds.** The models pass adds light in linear space and stores it through `cDec`/`cEnc` (extended gamma in phases 1-5, linear in phase 6). Pixels with no light keep their exact bytes. On RGBA8 the sums clamp at white and there is no HDR bloom, and the processor path is unchanged.
4. **One shared CRT material** covers cockpit screens, the Beetle's readout tiles and later station monitors. Scanlines and the phosphor mask follow the **screen's own texels** and fade out by on-screen footprint, so there is no moiré at any render scale. The screen gets a faint HDR glow (glow, not flare), angle falloff, a vignette, and an optional seeded interference state. Each screen also feeds one small one-sided light into the clusters.
5. **Failing-light curves** (fluorescent ballast, sodium cycling, brownout sag, emergency pulse and strobe, arc spark) are pure functions of (seed, time) in float64. They drive a light and its emissive polygons through **one shared link table**, so the pool and the lamp always flicker together. The curves are frame-rate independent, emit audio events, and have a REDUCED flicker cap for photosensitive players.
6. **Spotlight shafts reuse the star-shaft pass's small buffers.** An analytic beam march replaces the gather for the 1-3 strongest spots, and one clustered depth pass replaces today's one-full-screen-pass-per-light `spotlight`.

## 0. Locked decisions this spec inherits

| Source | Decision | How this spec follows it |
|---|---|---|
| Claude answers, float frame 1 (`:22`) | Extended gamma storage through phase 5, linear in phase 6 | All light math goes through `cDec`/`cEnc` (section 2.8). There are no gamma-domain shortcuts in new code |
| 3 (`:24`) | The RGBA8 path keeps today's order | Clustered lights on `'ldr'` only add clamped light in the models pass. The post order is not touched |
| 4 (`:25`) | Short tone tail: 254 at 1.25, 255 at 1.5 | Lamp cores and strip sources are allowed to reach 1.5-6. Only bloom and fog see the detail above 1 |
| 5 (`:26`) | No auto-exposure | Light units are calibrated against fixed exposure 1 (section 2.3) |
| 6 (`:27`) | HDR is automatic with RENDERER = GPU, with no new row | Local lights add **no graphics row**. Budgets follow the render scale and preset. One accessibility row (FLICKER) is proposed in section 4.6 and asked in Q9 |
| 8 (`:29`) | Night vision before bloom, clamped | Clustered light is part of the scene. Night vision clamps it as it does today |
| 11 (`:32`) | Screens get a faint bloom only: glow, not flare | CRT peak luminance is capped at 1.25 linear, and screens are excluded from shafts (section 3.3) |
| Reply item 7 (`:40-45`) | Phase 2 = clustered lights + CRT + failing lights + generalized spot shafts | Sections 2-5 |
| `docs/briefs/lighting-blender.md:9-53` | Light slots have `name, kind, at, aim, size [across, along], cone, blend, color, watts, switch, reach, shadow, fill, strength`; materials can carry `light: true` | The slot reader (section 2.2) reads exactly these fields, and `reach`/`strength` override the derived numbers |

## 1. What exists today (evidence)

| # | Where | What it does | Why it matters for phase 2 |
|---|---|---|---|
| E1 | `src/flight/gpu-models-glsl.js:205-281` | The models pass lights each polygon **per vertex, flat** (`vCol` is `flat`, `:318`): the star's `n.L` plus ambient. Lamps (`KIND_LAMP`) only change their own color by tag (`:221-228`, `:270-279`) | No surface is lit by a nearby lamp. The forward light loop belongs in this fragment shader (`:362-407`) |
| E2 | `gpu-models-glsl.js:402-403` | The final color is `floor(clamp(..., 0, 255))`, written as `c / 255` | The single point where light is added and the HDR clamp is lifted (section 2.8) |
| E3 | `gpu-models-glsl.js:283-294`, `src/vehicles/beetle-bake.js:2-3, 12-16` | The Beetle bake adds the lamps' **direct and bounced** light per corner (`BK.bounce 1.1`), gated by the switch mask | Adding clustered **direct** light on top double-counts. See section 2.9 |
| E4 | `assets/vehicles/trailglass-beetle/layout.json:65-145` | 79 slots: **34 point, 9 spot, 36 area** (3 of them `fill`). Switches: amber 38, cabin 17, headlights 7, turn 6, thrusters 4, reverse 2, search 2, brake 2; only `readouts` has none. 63 are on at night (the bake's "lights on" set) | These slots are the first light source. Strips such as `floor_port` (`:93`, `size [0.011, 0.495]`) are lines 0.5 m long |
| E5 | `tools/blender/bake_beetle_light.py:145-150, 163-167` | An area light's frame: `z = -aim`, `y` from +X (or +Y when `abs(z.x) >= 0.9`), `size_y` along `y` | The game must build the line's axis the **same way**, so the pools fall where the bake put them |
| E6 | `src/vehicles/trailglass.js:120, 255`; `gpu-models.js:421` | Lamp polygons carry their switch index (`TAG.btsw`). The instance carries `switchMask` in a spare float | The same mask gates the clustered slots, and the same switch index links polygons to the failing curves (section 4.4) |
| E7 | `src/render/gpu/leftovers-glsl.js:39-81`; `post-gl.js:949-958`; `render-post.js:564-574` | `o.spots` beams: **one full-screen pass per light**, light reconstructed from depth, the normal from depth neighbors, added in the byte domain with a Bayer offset (`:74-75`) | It scales with the number of lights × pixels. Section 5.3 folds it into one clustered pass |
| E8 | `src/flight/render.js:2908-2913` | `spotOf` moves a light into **camera axes in meters** on the CPU (float64) | The same practice for all clustered lights. It avoids float32 trouble at planetary coordinates |
| E9 | `src/flight/lighting.js:9, 15, 22-27, 47, 54-72` | `smoothstep`, `coneFalloff`, `rangeFalloff` (inverse square near the core, windowed to exactly 0 at the range), `softOn`, with GLSL twins | Falloffs and blinks are reused as they are. The new code extends `GLSL_LIGHT` |
| E10 | `gpu-models-glsl.js:258, 261`; `gpu-models.js:117`; `cockpit.js:29-39`; `DECISIONS.md:177` | A `TAG.screen` face glows at its own shade, unlit by the star. Live screen textures (the Beetle's six readouts, the cockpits' screens) are redrawn each frame (`rev`) | The CRT material hooks in here (section 3) |
| E11 | `post-gl.js:236-273, 713-721` | Star shafts: a 1/b-size gather of bright, unoccluded pixels, a 20-step smear toward the star, and an additive up-pass | The buffers and the up-pass are reused for spot shafts (section 5) |
| E12 | `render.js:2797-2835` | Halos: a soft disc for each lit lamp and craft light | Kept. In HDR they are emissive sources (float spec phase 4), not clustered lights |
| E13 | `docs/TODO.md:155`; `docs/lighting/README.md:76-77` | "the cabin's lamps do not light the walls"; "the warm amber is mild"; "outside at night is nearly black" | The visual target of this phase |

## 2. Clustered forward lights

### 2.1 Where lights are shaded: one path per light

- **Forward path (default):** the models pass fragment shader (ships, stations, the Beetle inside and out, bases, built models). The normal and paint come from the polygon, so the result is exact and flat-shaded, matching the look.
- **Depth path:** surfaces the models pass does not draw (the ground and terrain, rocks drawn by other passes) receive `o.spots` beams through the clustered depth pass of section 5.3, which replaces E7. The ground's own racer lamps (`gpu-ground-glsl.js:50-66`, `MAX_LAMPS`) stay as they are.
- **Rule:** every light carries `path: 'forward' | 'depth' | 'both'`. A light in `o.spots` (or `o.lamps`, `render.js:2834-2835`) uses `'depth'` for non-model pixels and `'forward'` for model pixels. The depth pass skips pixels the models pass wrote (a mask bit, section 5.3), so **no pixel is lit twice by one light**.

### 2.2 Light sources: the slot reader (new `src/flight/lightslots.js`, pure)

Built once per mesh (cached by mesh identity) into a frozen `Slot[]` in the **model's frame**:

| Source | Rule | Result type |
|---|---|---|
| `layout.json` `lights`, `kind: 'point'` | as is | `point` |
| `kind: 'spot'` | `co = cos(cone/2)`, `ci = cos(cone/2 * (1 - blend))`, `blend` default 0.35 (as `bake_beetle_light.py:169`) | `spot` |
| `kind: 'area'`, elongated (`size[1] >= 3 * size[0]`) | axis = `y` from E5's basis, `halfLen = size[1] / 2` (the brief: `size [across, along]`, `lighting-blender.md:22-23`), one-sided along `aim` | `line` |
| `kind: 'area'`, compact (the two `holder_*` lights, 0.099 x 0.099 m), not `fill` | a point at `at` with a soft radius of `0.5 * min(size)`, one-sided | `point` |
| `fill: true` | skipped (it stands for bounce, as in the bake, `bake_beetle_light.py:155`) | none |
| `name: 'readouts'` (`layout.json:136`) | replaced by the CRT screens' own lights (section 3.5); the bake skips it too (`:155`) | none |
| Materials with `light: true` (brief `:38-53`; not in today's `materials.json`) | the polygons of that paint, grouped by connectivity, then by PCA: elongated (major axis > 3x minor) becomes a `line` along the major axis, otherwise a `point` at the area-weighted center | `line` / `point` |
| Lamp polygons of other models (`KIND_LAMP`, tags `nav, beacon, slotL/R, chase, approach, padlight, glow`; drum lamps, ships) | the same grouping, phase 2g. Color = the polygon's color. Strength from a per-tag table | `point` / `line` |
| `TAG.screen` polygons and live readout tiles | one light per screen (section 3.5) | `point` (one-sided) |
| `o.spots` entries | through `spotOf` (E8) | `spot` with `path 'both'` |

Beetle counts from `layout.json` under these rules: **34 points + 9 spots + 30 lines (floor, sill, console, cab, ceiling and bay strips) + 2 compact areas as points = 75 runtime slots** (the 3 `fill` lights and `readouts` are dropped). With today's night state (63 on), the cabin has about 20-28 slots near the eye.

**Slot record (model frame):** `{ id, name, type, p[3], axis[3] (line) | aim[3] (spot / one-sided), halfLen, co, ci, color (linear), P (power, section 2.3), range, oneSided, switchBit, channel (link channel, section 4.4), curve (profile name or null), path }`.

### 2.3 Units, intensity and falloff

Linear light, **1.0 = diffuse white at exposure 1** (the float spec's unit, its `:148`). Let **P** be the light's irradiance on a facing white surface at 1 m:

```
P     = strength ?? watts * U[type]        U = { point: 0.02, line: 0.02, spot: 0.10 }   (spots concentrate their power into the cone)
range = reach ?? clamp(sqrt(P / E_MIN), 0.5, type === 'spot' ? 120 : 30) m,   E_MIN = 0.003 (about one dark-end level)
C0    = 0.20 m (the soft core),  core = clamp(C0 / range, 0.01, 0.5),  Rc = core * range
k     = min(P / (Rc * Rc), 64)        (the float spec's per-source cap)
E(d)  = k * lsRange(d, range, core)   (for Rc << d << range this is about P / d^2, the inverse square, and it is exactly 0 at range)
```

Worked values (Beetle): floor strip 1.5 W → P 0.03, range 3.2 m, k 0.75, about 0.23 on the floor 0.3 m away (the pool the README misses). Cab strip 4 W → range 5.2 m. Extinguisher bay 0.35 W → range 1.5 m. Headlamp 900 W → P 90, range 120 m (capped), k 62.5, about 0.89 at 10 m. Brake glow 4.5 W → about 0.08 at 1 m. These are **starting values**, tuned with `tools/lighting-track-shots.mjs --step clusters` (section 9) and recorded in `src/render/emissive.js` next to the float spec's emissive table as `LIGHT_UNITS`.

### 2.4 Cluster grid

- **Tiles:** 16 x 9 across the render-scale frame (16:9, as 320 x 180): 20 x 20 px at 1x, 30 at 1.5x, 40 at 2x, and 80 on ULTRA's SSAA fine frame (1280 x 720, `graphics.js:56`). Tile size is `W/16, H/9`, never a constant, so it follows `uView` (`gpu-models-glsl.js:58`).
- **Depth slices:** 16, logarithmic from `ZN = 0.2 m` to `ZF = 320 m`, a constant ratio of 1.585 per slice:

| slice | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| from (m) | 0.20 | 0.32 | 0.50 | 0.80 | 1.26 | 2.0 | 3.2 | 5.0 | 8.0 | 12.6 | 20 | 32 | 50 | 80 | 126 | 200 → 320 |

  `slice = clamp(floor(log2(z / ZN) * 16 / log2(ZF / ZN)), 0, 15)`, with `z = 1 / gl_FragCoord.w` (`gpu-models-glsl.js:363`). Slices 0-6 (0.2-5 m) resolve the cab and corridors. Pixels beyond 320 m clamp to slice 15, and the per-light range test in the shader keeps that exact.
- **Cluster id:** `(slice * 9 + ty) * 16 + tx`, with `tx = floor(px / (W/16))` and `ty = floor(py / (H/9))` in **raster rows (y down)**, the same convention as `atP` (`leftovers-glsl.js:48-51`) and `spotOf`.

### 2.5 CPU culling, binning and budget (new `src/flight/lightclusters.js`, pure)

Per frame, after the instance list is built (`gpu-models.js` `packInstance`, `:417-431`):

1. **Collect.** For each instance with slots: `switchMask` gate (E6), the curve multiplier (section 4), then the slot moved to **camera axes in meters in float64** (as `spotOf`). Reject a light when `I * k < 0.002` or when its bounding sphere is outside the frustum. Bounding spheres: point `(p, range)`; spot: the cone's tight sphere (half-angle θ ≤ 45°: radius `range / (2 cos θ)`, center `p + aim * radius`; otherwise center `p + aim * range * cos θ`, radius `range * sin θ`); line: `(mid, halfLen + range)`.
2. **Global cap.** At most `MAX_LIGHTS` = 256 at 2x, 160 at 1.5x, 96 at 1x. Over the cap, keep the highest `score = k * coverage` (screen-space sphere area, clamped), ties broken by `id` (deterministic).
3. **Bin.** The tile rectangle comes from the projected sphere (the focal is `R.focal`) and the slice range from `[z - r, z + r]`. A light spanning 8 clusters or more refines with an exact sphere-vs-cluster-AABB test. Then a two-pass counting sort: count, prefix sum, fill.
4. **Per-cluster cap.** 16 at 2x, 12 at 1.5x, 8 at 1x. Over the cap, keep the largest `E` at the cluster center (ties by `id`). Count `counts.lightsDropped`.
5. **Budget:** at most 0.35 ms CPU at 256 lights (about 256 × 30 cluster touches), with no allocation per frame (preallocated typed arrays), no readback, and at most 46 KB uploaded.

### 2.6 WebGL2 packing (new `src/render/gpu/lights-gl.js`)

| Texture | Format, size | Contents |
|---|---|---|
| `uLights` | `RGBA32F`, 5 x MAX_LIGHTS (5 texels a light, a row each) | t0 `p.xyz` (camera m), `range`; t1 `color * k` (linear), `type` (0 point, 1 spot, 2 line); t2 `dir.xyz` (spot aim or line axis), `co` or `halfLen`; t3 `ci`, `core`, `oneSided` (0/1), `link` (index in `uLink`, or -1); t4 `aim.xyz` (the emitting side of a one-sided line or point), spare |
| `uClusters` | `RG16UI`, 16 x 144 (x = `tx`, y = `slice * 9 + ty`) | `offset` into the index list, `count` |
| `uLightIdx` | `R8UI`, 256 x 64 (16,384 entries) | light indices (MAX_LIGHTS ≤ 256 fits one byte) |
| `uLink` | `R16F`, 256 x 1 | the failing-curve multiplier per link slot (section 4.4), read by both the light loop (through `link`) and the emissive polygons' vertex shader |

Uploads use `texSubImage2D` of the used rows only: worst case 20 + 9 + 16 + 0.5 KB (about 46 KB). Units are allocated in the models pass beside `uAtlas`, `uRects`, `uPoly`, `uInst`, `uXf` (`:56-68`, `:332-336`). The shader uses `usampler2D` for the integer textures. All of these formats are WebGL2 core and need no extension, so clustered lights also run where `zMode === 'bytes'`.

### 2.7 Shader (models fragment shader; GLSL twin in `lighting.js` as `GLSL_CLUSTER`)

New varyings from the vertex shader: `flat out vec3 vAlb` (the paint color, 0..255, before lighting: `c` at `:205`), `out vec3 vNrm` (the camera-axes normal: `rowR/U/F · (smoothF ? lnS : n)`, the same rows as `vAirN` at `:301`), `flat out float vRecv` (receiver weight: 1 for `KIND_EXT / INT / OTHER` and textured faces, 0.35 for `KIND_GLASS`, 0 for `KIND_LAMP`, `TAG.screen`, `KIND_WINDOW`, `KIND_SHIELD`, `MODE_ROCK`). That is 7 more varying components; check `MAX_VARYING_VECTORS` (minimum 15) in `probeHdr`'s neighbor test.

```glsl
uniform highp sampler2D uLights; uniform highp usampler2D uClusters, uLightIdx; uniform mediump sampler2D uLink;
uniform vec4 uClu;   // W/16, H/9, 16/log2(ZF/ZN), ZN
uniform int uCluOn;  // 0: lights off (byte-identical to phase 4)
vec3 viewPos(vec2 fc, float z) { return vec3((fc.x - 0.5 * uView.x) / uView.z * z, (0.5 * uView.y - fc.y) / uView.z * z, z); } // atP's convention
vec3 clusterLight(vec3 X, vec3 N, vec2 fc, float z) {
  ivec2 t = min(ivec2(fc / uClu.xy), ivec2(15, 8));
  int s = clamp(int(floor(log2(z / uClu.w) * uClu.z)), 0, 15);
  uvec2 oc = texelFetch(uClusters, ivec2(t.x, s * 9 + t.y), 0).rg;
  vec3 E = vec3(0.0);
  for (uint i = 0u; i < oc.y; i++) {
    uint j = oc.x + i; int li = int(texelFetch(uLightIdx, ivec2(int(j & 255u), int(j >> 8)), 0).r);
    vec4 a = texelFetch(uLights, ivec2(0, li), 0), b = texelFetch(uLights, ivec2(1, li), 0),
         d = texelFetch(uLights, ivec2(2, li), 0), e = texelFetch(uLights, ivec2(3, li), 0);
    vec3 P = a.xyz;
    if (b.w > 1.5) { vec3 ax = d.xyz; float h = clamp(dot(X - a.xyz, ax), -d.w, d.w); P = a.xyz + ax * h; } // line: closest point
    vec3 v = X - P; float dl = length(v); if (dl >= a.w) continue;
    vec3 L = -v / max(dl, 1e-4);
    float g = lsRange(dl, a.w, e.y) * max(0.0, (dot(N, L) + 0.15) / 1.15);            // wrapped Lambert: faces nearly edge-on still read
    if (b.w > 0.5 && b.w < 1.5) g *= lsCone(dot(-L, d.xyz), d.w, e.x);                 // spot
    if (e.z > 0.5) { vec3 aim = b.w > 1.5 ? texelFetch(uLights, ivec2(4, li), 0).xyz : d.xyz;
                     g *= lsSmooth(-0.15, 0.35, dot(aim, -L)); }                   // one-sided emitter (strip aim / screen normal)
    if (e.w >= 0.0) g *= texelFetch(uLink, ivec2(int(e.w), 0), 0).r;                   // failing curve, the same number its polygons use
    E += b.rgb * g;
  }
  return E;
}
```

(A one-sided line needs both an axis (`t2`) and an emitting side (`t4`). A spot or one-sided point keeps its aim in `t2`. Q3 asks whether to pack `t4` away.)

### 2.8 Interaction with the float frame

At `gpu-models-glsl.js:402`, after `c` (0..255, gamma bytes, as today):

```glsl
if (uCluOn == 1 && vRecv > 0.0) {
  vec3 X = viewPos(gl_FragCoord.xy, 1.0 / iz), N = normalize(vNrm);
  vec3 E = clusterLight(X, N, gl_FragCoord.xy, 1.0 / iz) * vRecv;
  if (E.r + E.g + E.b > 0.0) {                                   // no light: exactly today's bytes
    vec3 alb = vTex.x >= 0.0 ? floor(tx.rgb * 255.0 + 0.5) : vAlb;  // the texel or the paint, before shade
    vec3 lin = cDec(c / 255.0) + cDec(alb / 255.0) * E * mix(1.0, vBk.a, 0.5); // direct light under half the baked AO
    c = cEnc(lin) * 255.0;                                        // no floor: keep sub-level precision (the float frame's purpose)
  }
}
oC = vec4(cStore255(c) ..., ...);                                 // 'hdr': no upper clamp; 'ldr': clamp at 255
```

| Mode | Storage | What happens | Result |
|---|---|---|---|
| `'hdr'`, phases 1-5 | extended gamma (`cDec = pow(s, 2.2)`) | linear sum, re-encoded unclamped | Pools above 1 reach bloom (threshold 1.0, knee 0.5) and the short tone tail |
| `'hdr'`, phase 6 | linear (`cDec = cEnc = identity`) | the same code, no change | Exact linear sums. Section 2.8 needs no rework (that is why `cDec`/`cEnc` are mandatory here) |
| `'ldr'` (RGBA8, card post) | gamma bytes | the same, clamped at 255 by `cStore255` | Pools exist but clip, with no HDR bloom. The caps drop to the 1x numbers |
| `zMode 'bytes'` | RGBA8 | as `'ldr'` | as `'ldr'` |
| RENDERER = SOFTWARE | processor | **unchanged**: the bake, `spotlight` loop and halos as today | An accepted, documented visual gap (card-only rule, `docs/lighting/README.md:11`) |
| `?lights=off` / `uCluOn 0` | any | the branch skipped | Byte-identical to float-frame phase 4 (test V1) |

Fog and haze after the scene dim the pools naturally (pass order, float spec 3.4 step 2). Night vision clamps them (decision 8).

### 2.9 The bake already contains direct lamp light

`beetle-bake.js:2` says the bounce bake is "direct and bounced". With clustered direct light on, the cab would get the lamps' direct light twice.

- **Correct fix (Blender session):** re-bake the bounce as **indirect only** (Cycles' diffuse indirect contribution, with the lights' direct term excluded), stored the same way. The data format and `BK` are unchanged, and only the numbers differ.
- **Until then:** when `uCluOn` is set, scale `BK.bounce` (`:14`) by `BK.bounceWithLights = 0.45` (tune on the cab-night shot), so the corners keep their colored bounce and the pools come from the clusters.
- The `fill` lights stay out of both (they stand for bounce).

## 3. CRT screen material

### 3.1 Which surfaces

| Surface | Today | With the material |
|---|---|---|
| Cockpit console screens (`cockpit.js:29-39, 105, 136, 166`: `'screen'` quads with `'glow'` rows) | flat glow at the polygon's shade (`gpu-models-glsl.js:258`) | CRT, procedural content (rows) |
| The Beetle's six live readout tiles (`DECISIONS.md:177`; live textures, `gpu-models.js:117`) | a texture at full shade | CRT over the live texture |
| Station room wall screens (`src/render/rooms.js:53-57`, processor 2D) | processor-drawn | unchanged until rooms move to the card (out of scope) |
| The Beetle's hologram HUD (`glasshud.js`), the flight HUD | display-referred overlay | **excluded**. A hologram is not a CRT, and HUD text never blooms (float spec 3.3) |

### 3.2 Pattern (all in the screen's texel space, never screen pixels)

Let `uv` be the screen texture coordinate in texels (`vUV + vOrg`, `:374`) and `rho = max(length(dFdx(uv)), length(dFdy(uv)))` (texels per pixel, as the mip and detail layer use, `:377, 391`). `1/rho` is the pixels per texel.

```glsl
float sAmt = clamp((1.0 / rho - 1.5) / 1.5, 0.0, 1.0);          // scanlines: 0 at <= 1.5 px a texel row, full at >= 3 px
float scan = 1.0 - CRT_SCAN * sAmt * (0.5 - 0.5 * cos(6.2831853 * fract(uv.y)));   // one dark gap per content row, CRT_SCAN 0.35
float mAmt = clamp((1.0 / rho - 4.0) / 2.0, 0.0, 1.0);          // phosphor mask: only when a texel covers >= 4-6 px (the cab at 2x)
int  ph   = int(floor(fract(uv.x) * 3.0));                       // aperture-grille triad inside each texel
vec3 mask = mix(vec3(1.0), ph == 0 ? vec3(1.2, 0.85, 0.85) : ph == 1 ? vec3(0.85, 1.2, 0.85) : vec3(0.85, 0.85, 1.2), CRT_MASK * mAmt); // CRT_MASK 0.5
```

- **No moiré by construction:** a pattern is only drawn when its period covers 3 or more output pixels. Below that it fades to its mean (the cos term averages to `1 - CRT_SCAN/2` times `sAmt`), so it never beats against the 320 x 180 grid. This is the station detail layer's principle (`:387-399`), applied to screens.
- **Render scale:** the same screen at 1x shows flat content, at 1.5x faint lines, and at 2x clear lines. That is the intended "2x so detail reads" (`docs/TODO.md:107`). There is no special case per scale.
- **Brightness compensation:** divide by the pattern's mean so the average screen brightness does not change with scale: `content * scan * mask / mean(scan * mask)`.

### 3.3 Emission and glow (glow, not flare)

- `screenLin = cDec(content) * EMISSIVE.screen * scan * mask * angle * vignette * power` (power = the screen's link multiplier, section 4).
- `EMISSIVE.screen = 1.15` (float spec 1.2, trimmed). Then **clamp luminance to 1.25 linear**, which the short tail maps to 254. With bloom threshold 1.0 and knee 0.5, only the brightest text pixels contribute about 20% of their light to bloom, so the screen gets a soft halo and no flare (Claude, decision 11).
- **Black level:** `0.012` linear (the `ScreenBlack` paint, `#0d1d21`) plus a faint glass reflection of the room: `0.04 * ambient`.
- **Angle falloff:** `angle = 0.7 + 0.3 * pow(max(0, dot(Nscreen, V)), 0.5)`, with contrast pulled toward the black level at grazing (`mix(content, black, 0.35 * (1 - nv))`).
- **Vignette:** `1 - 0.25 * smoothstep(0.55, 1.0, r2)`, with `r2` the squared distance from the screen center in normalized screen units. It is flat, with no curvature warp, so the edges stay on the pixel grid.
- **Excluded** from spot shafts and from any future lens-flare list.

### 3.4 Damage and interference state (optional, per screen, seeded)

`crt.damage` in 0..1 comes from the screen's owner (a derelict, a brownout, a hit). The state is evaluated with the failing-curve time base (section 4.2), so it is deterministic:

| Effect | Rule (texel-snapped, so the pixel look holds) |
|---|---|
| Rolling bar | A brightness band 0.15 screens tall moving down at 0.4 screens/s, depth `0.25 * damage` |
| Line tear | In 80-200 ms bursts (seeded), content rows shift by **whole texels** (`floor(hash(row, cell) * 3) - 1`) |
| Snow | Every 1/12 s step (not per frame), replace a `0.6 * damage` share of texels with `hash(texel, step)` gray |
| Sag | The screen dims and its picture shrinks toward black with the brownout curve of its circuit |

### 3.5 Screens light the room

Each CRT screen adds one **one-sided point light** to the clusters: at the screen's center, offset 2 cm along its normal, `aim = normal`, `color = mean content color (linear) * EMISSIVE.screen`, `P = 0.6 * area_m2` (a 0.2 x 0.12 m dash screen gives P 0.014, range 2.2 m), and `link` = the screen's power channel. The mean color comes from the CPU, which already draws the live texture: a 4 x 4 box average, updated with `rev`, with no readback. Budget: at most 12 screen lights a frame, nearest first. This gives the teal spill on the dash and the pilot's hands without a separate pass.

## 4. Failing-light curves (new `src/flight/lightcurves.js`, pure, with tests)

### 4.1 Interface

```js
/** profile: a PROFILES key; seed: uint32; t: game time in seconds (float64; it freezes when the game pauses), dt: this frame's step.
 *  Returns { k: intensity multiplier 0..CURVE_MAX, warm: 0..1 (sodium hue shift), state: id }. Pure: the same (profile, seed, t, dt) gives the same answer. */
export function curveAt(profile, seed, t, dt, opts = { reduced: false }) { ... }
/** The events whose time falls in (t0, t1], in time order, for the audio side and particles. None is missed at any frame rate. */
export function curveEvents(profile, seed, t0, t1, opts) { ... }   // [{ t, type: 'strike'|'drop'|'arc'|'sag'|'recover'|'pulse', gain }]
```

- **Seeds:** `seed = hash32(stableId(owner), hash32(slot.name))`, where `stableId` is the station, ship or vehicle's saved identity (Codex rule, "stable procedural identities"). `Math.random` is never used. The same station flickers the same way after a reload, and screenshots and the golden run are reproducible.
- **Frame-rate independence:** each profile is a function of hashed time cells (`cell = floor(t / T)`), not of state carried between frames. `curveAt` returns the **box-filtered** value over `[t - dt, t]` (four sub-samples), so a 20 ms spark looks the same at 30, 60 and 144 fps. Time is float64 on the CPU, and only the multiplier goes to the card (as `uPhA`/`uMod` do for today's blinks, `gpu-models-glsl.js:59-61`).
- **Edges:** every step is eased over at least 12 ms with `smoothstep` (`lighting.js:9`), so nothing is a single-frame pop.

### 4.2 Profiles

| Profile | Shape (cells and numbers are starting values) | Built from |
|---|---|---|
| `steady` | `k = 1` | |
| `fluoro` (failing fluorescent, ballast) | 80 ms cells. In a "bad" phase (seeded, 2-12 s long, every 20-90 s): a cell drops to 0.05-0.3 with probability 0.18. After an off period longer than 0.4 s, a **strike sequence** of 2-4 flashes (on 50 ms, off 70 ms) before it holds. A steady 1-3% shimmer at 9 Hz while "good" | the hash, `smoothstep` |
| `sodium` (cycling end of life) | Warm-up over 4-8 s from `k 0.08, warm 1` (deep red) to `k 1, warm 0`. On for 40-120 s, a fade over 3 s, off for 20-60 s, repeating | the hash, `smoothstep` |
| `brownout` (power sag, **per circuit**) | Events every 30-180 s: sag to 0.35-0.7 over 0.25 s, hold 0.4-2 s with a 3 Hz wobble of ±0.05, recover over 0.6 s with a 1.08 overshoot. All lights, emissives **and screens** on one circuit share it | the hash |
| `emergency` (pulse) | `k = 0.15 + 0.85 * softOn(sin(2π t), 0.55, 0.85)` at 1 Hz, red | `softOn` (`lighting.js:47`), the same shape as `TAG_BEACON` (`gpu-models-glsl.js:226`) |
| `strobe` | 2 flashes of 60 ms, 120 ms apart, every 1.5 s (at most 2 flashes in any second) | |
| `arc` (arc spark) | 250 ms cells, event probability 0.06 with at least 1.5 s between events. An event is 3-6 spikes of 20-40 ms up to `k = 6` (HDR, it blooms), blue-white (`warm = -1` to the cool tint). Emits `arc` (audio and a spark particle in `gpu-fx`) | |
| `derelict` | the existing rule (`gpu-models-glsl.js:279`: dead, with a red beacon now and then) moved here so it is shared | |

`CURVE_MAX = 6` (arc). Everything else is at most 1.08.

### 4.3 Who uses which profile

The models' exports are read-only, so profiles are assigned in game data. A new `src/flight/light-moods.js` maps `(model type, slot name pattern, condition)` to a profile, for example `{ derelict: { '*': 'fluoro' }, damagedStation: { 'ceiling_*': 'fluoro', 'guide_*': 'brownout' }, alarm: { 'beacon_*': 'emergency' } }`. Conditions come from the scene (a derelict's `dark` flag, `gpu-models.js:426`; a station's state). The Beetle is `steady` unless its power is low, when `brownout` applies on its `amber_lights` and `cabin_lights` circuits.

### 4.4 Lights and emissives in sync: the link table

- The CPU gives each (instance, channel) pair a slot in `uLink` each frame. A channel is the switch index for the Beetle (E6) or a light-group or tag id for other models. The instance record gets `linkBase`: `packInstance` (`gpu-models.js:417-431`) has no free float, so add one texel (`IT + 1`), or pack `linkBase` into the high bits of `I.sw` (see Q4).
- **Polygons:** the vertex shader multiplies a lamp's or screen's color by `texelFetch(uLink, linkBase + channel).r` (at the `btsw` branch, `:271`, and the screen branch, `:258`).
- **Lights:** the same slot index goes in `t3.w` (section 2.6).
- So the pool and the lamp face read **the same number in the same frame**. There is no CPU and GPU drift, and a failing strip and its floor pool flicker together.

### 4.5 Audio hooks

`curveEvents` runs once per frame per audible light (the nearest 16 within 25 m) over `(tPrev, t]`. Events go to `onLightEvent(fn)` with `{ type, lightId, pos (world), gain }`, where the audio side plays a ballast tick, a strike buzz, an arc crack or a relay clunk. The continuous hum gain is `curveAt(...).k` (a ballast buzz that drops out when the tube does). The bus lives beside the light collector, and the audio code (`src/audio/`) subscribes. This spec does not choose sounds.

### 4.6 Photosensitivity

Add an accessibility row **FLICKER: FULL / REDUCED** (default FULL; see Q9). REDUCED clamps every profile to at most 3 luminance transitions per second with a depth above 0.1, turns `strobe` into `emergency`, limits `arc` spikes to `k 2` at one spike per event, and slows `fluoro` strikes to 0.3 s. Test V7 checks the cap.

## 5. Generalized spotlight shafts (Claude reply item 7)

### 5.1 Which spots

Spot shafts run only where the existing SHAFTS setting is on (HIGH and ULTRA, `graphics.js:55-56`). For the 1 strongest spot at 1x, 2 at 1.5x and 3 at 2x, chosen by `score = k * coneSolidAngle * haze * inView`: the Beetle's searchlights and headlamps in dust, the hangar's floods, lamp posts. Haze per scene is `o.post.roomHaze` (inside: 0.02/m by default; the Beetle cab 0 unless it is dusty; outside: the existing fog density from `hazeOf`, `render-post.js:365`). Screens are never chosen.

### 5.2 Pass (reuses `shM` / `shS` and `shaftsUp`, `post-gl.js:713-721`)

- **`beamGather` (new, replaces `shaftsGather` for a spot):** in the 1/b buffer (b = 4 at 1x, the same `blockOf(4, scale)`), each cell casts the view ray to the **max depth of its block** (from `uBaseZ`) and marches 8 steps through the cone. The start is offset by the cell's 4 x 4 Bayer value (screen-fixed, never per frame). Each step adds `haze * lsCone * lsRange * phase(g = 0.3)`. This works for beams pointing away from the camera (headlamps ahead), which a smear toward the light's screen point cannot do.
- **The smear step is skipped** for spots. A 3-tap blur in the same `shS` target removes the march's noise.
- **`shaftsUp`:** adds `color * k` in linear through `cDec`/`cEnc` (HDR, so a beam core can bloom), instead of today's byte add of `uCol * 2.2` (`:719`).
- There is no light-side occlusion until phase 4's shadow atlas. Beams stop at the first surface **along the view ray** (depth), which hides most leaks. Spots marked `shadow` (brief `:29`) get proper occlusion in phase 4.

### 5.3 One clustered depth pass replaces per-light spotlight passes

`spotlight` (`post-gl.js:949-958`, `leftovers-glsl.js:39-81`) becomes **one** frame pass that reads `uClusters` and `uLightIdx` and lights pixels with `path 'depth'` or `'both'` lights, keeping its normal-from-depth (`:62-71`). It skips model pixels: the models pass writes a bit in its `oZ` output, or a spare alpha bit (Q5), so a light marked `'both'` lights model pixels forward and ground pixels here. In `'hdr'` it drops the byte clamp (the float spec phase 5 "first proof"). The processor's `render.js:2873-2906` loop is unchanged. Cost: N full-screen passes become 1.

## 6. Files to touch

| File | Change |
|---|---|
| `src/flight/lightslots.js` (new) | Slot reader (section 2.2), mesh-cached, plus the PCA grouping for `light: true` paints and lamp polygons |
| `src/flight/lightclusters.js` (new) | Collect, cull, cap, bin, counting sort, preallocated arrays, `counts` |
| `src/flight/lightcurves.js` (new), `src/flight/light-moods.js` (new) | Profiles, `curveAt`, `curveEvents`, REDUCED cap, the mood table |
| `src/render/gpu/lights-gl.js` (new) | `uLights`, `uClusters`, `uLightIdx`, `uLink`: allocation per GL generation, uploads, binding units |
| `src/flight/lighting.js` | `GLSL_CLUSTER` (closest point on a line, the one-sided term), CRT constants' GLSL twin, kept with the JS twins as the file's header requires (`:1-4`) |
| `src/render/emissive.js` (float-spec phase 4 file) | `LIGHT_UNITS` (U, E_MIN, C0), `screen` 1.15, the CRT numbers |
| `src/flight/gpu-models-glsl.js` | Varyings `vAlb`, `vNrm`, `vRecv`; the `uLink` multiply in the lamp and screen branches (`:258, :271`); the cluster loop and CRT branch in the fragment shader (`:371-403`) |
| `src/flight/gpu-models.js` | `linkBase` in `packInstance` (`:417-431`), the polygon's `channel`, texture binding, `BK.bounceWithLights` |
| `src/vehicles/beetle-bake.js` | `BK.bounceWithLights` (until the indirect-only re-bake) |
| `src/render/gpu/post-gl.js`, `leftovers-glsl.js` | `beamGather`, `spotShafts()`, the clustered `spotlight` pass |
| `src/flight/render-post.js` | Build the light list after the instances, call `spotShafts` in `postOnCard` (`:363-371`), the depth-pass switch in `spotlight()` (`:564-574`), `stats.lights` |
| `src/render/graphics.js` | Budgets by render scale and preset (no new graphics row); the FLICKER row on the accessibility screen if Claude takes Q9 |
| `src/render/gpu/diagnostics.js` | `lights`, `lightsDropped`, `clusterMs`, `maxPerCluster` |
| Tests and tools | New: `tests/light-slots.test.mjs`, `tests/light-clusters.test.mjs`, `tests/light-curves.test.mjs`, `tests/crt-material.test.mjs`. `tools/lighting-track-shots.mjs --step clusters` and `--step crt`. A `?lights=heat` debug view |
| Docs | `docs/lighting/README.md` "Step 3"; `docs/TODO.md:110, :155`; the brief's re-bake request (indirect only); a `DECISIONS.md` entry by Claude |

## 7. Phased PR plan

| PR | Content | Size | Visual change | Exit |
|---|---|---|---|---|
| **2a** | `lightslots.js` + `lightcurves.js` + tests. Pure JS, nothing drawn | S | none | V2, V6, V7 pass. The Beetle has 75 runtime slots with the counts of section 2.2 |
| **2b** | `lightclusters.js`, `lights-gl.js`, uploads, `?lights=heat` (the count per cluster as a palette ramp) | S-M | none by default | V3 passes. Uploads ≤ 46 KB, and the CPU work is within budget on the golden run |
| **2c** | The forward loop in the models pass, Beetle slots only, `BK.bounceWithLights`. Needs float-frame phases 1-4 | M | **yes**: cab pools, the floor amber, headlamp light on the Beetle's own body | V1 (off = identical), V4, V5. Owner review of `--step clusters` |
| **2d** | The `uLink` table, profiles on lights and emissives, audio events, FLICKER REDUCED | S-M | on scenes with moods | V6, V7. Pool and lamp in sync (V8) |
| **2e** | The CRT material and screen lights | M | cockpits and readouts | V9, V10. Owner review of `--step crt` at 1x, 1.5x and 2x |
| **2f** | Spot shafts (`beamGather`), the clustered `spotlight` depth pass | M | beams in dust and the hangar | V11. N spotlight passes become 1 (the `counts.passes` delta) |
| **2g** | Slots from lamp polygons for stations, the hangar and ships; preset budgets; the real-card profile | M | stations and the hangar | Frame time within the section 8 budget on the owner's card |

## 8. Performance budget (owner's RTX 3060 Ti class card, 2x = 640 x 360)

| Item | Budget | Note |
|---|---|---|
| CPU collect, cull and bin | ≤ 0.35 ms at 256 lights, ≤ 0.15 ms in the Beetle cab | No allocation per frame |
| Uploads | ≤ 46 KB a frame | `texSubImage2D` of the used rows only |
| Models pass, extra | ≤ 0.40 ms at about 8 lights a pixel (230k px × 8 × about 40 ALU) | Early-out on `vRecv 0` and empty clusters |
| CRT | ≤ 0.05 ms | Screen pixels only |
| Spot shafts | ≤ 0.15 ms for 3 spots (160 x 90 × 8 steps × 3) | Inside SHAFTS only |
| Clustered depth pass | ≤ 0.20 ms, replacing N × today's | |
| **Total** | **≤ 0.8 ms GPU, ≤ 0.4 ms CPU** | On SwiftShader, measure and report only (as `docs/lighting/README.md` did) |

No readbacks are added, and the card-first rule holds: one GPU frame per picture.

## 9. Verification

| ID | Test | Where | Pass |
|---|---|---|---|
| V1 | **Off is identical** | `node tools/golden-run.mjs --shots --renderer gpu` with `?lights=off`, and with lights on in a scene with no slots | Byte-identical to the float-frame phase 4 goldens at 1x, 1.5x and 2x |
| V2 | **Slot reader** | `tests/light-slots.test.mjs` | Beetle: 34 point (+2 compact areas), 9 spot, 30 line; 3 fill and `readouts` skipped. `floor_port` axis = +X with `halfLen 0.2475` (matches `bake_beetle_light.py:145-150`). The switch bits match `switchMask` |
| V3 | **Binning vs brute force** | `tests/light-clusters.test.mjs` | For random scenes (seeded): every light whose sphere meets a cluster's AABB is in that cluster's list unless capped. Caps keep the top-E lights. The output is identical across runs. The slice function matches `ZN`/`ZF` at the boundaries |
| V4 | **Shader twin** | `GLSL_CLUSTER` text vs the JS `clusterLightJs` (the `tone-mapping.test.mjs` pattern) | Within 1e-5 on 1,000 random (X, N, light) cases. A line reduces to a point at `halfLen 0` |
| V5 | **Pools and HDR** | `tools/lighting-track-shots.mjs --step clusters`: cab night, cabin night fore and aft, outside night front and rear, hangar | The floor under `floor_port` is brighter than in phase 4 by ≥ 25 levels, and no hard edge exists (the max neighbor delta in the pool ≤ 6 levels). HUD and text pixels are unchanged. In `'ldr'` no value above 255 and no error |
| V6 | **Curve determinism and frame rate** | `tests/light-curves.test.mjs` | The same (profile, seed, t) gives the same k. `curveEvents` over 120 s gives the **same event list** for dt = 1/30, 1/60 and 1/144. Box-filtered k differs by ≤ 0.05 between those rates |
| V7 | **REDUCED flicker cap** | the same file | ≤ 3 transitions with depth > 0.1 in any 1 s window for every profile, and `strobe` is absent |
| V8 | **Pool and lamp in sync** | a stand-in card plus a two-frame capture of a `fluoro` strip | The lamp polygon's multiplier equals the light's `uLink` value in the same frame (it reads one texel) |
| V9 | **CRT no moiré** | `tests/crt-material.test.mjs`: a screen quad swept from 0.5 to 8 px per texel | `sAmt = 0` at ≤ 1.5 px. The row-mean luminance has no periodic component under 3 px (the per-row variance after detrending is below 1 level). The mean brightness is constant ±2% across the sweep |
| V10 | **CRT glow, not flare** | the stand-in plus `bloomPassHdr` (float spec T3) | The brightest screen luminance ≤ 1.25. The bloom energy of a full-white screen is ≤ 25% of a `lamp` (3.0) of the same area |
| V11 | **Spot shafts** | shots: the Beetle's searchlights in dust, the hangar floods | Beams visible pointing away from the camera, screen-fixed (two still frames identical with grain off), and none on screens |
| V12 | **Fallbacks** | `?gpucolor=ldr`, `?gpuz=bytes`, RENDERER = SOFTWARE | ldr and bytes: pools clamp, with no GL error. SOFTWARE: identical to today |

## 10. Risk check (the template's list)

- **Retro look:** light is added per pixel on flat polygons, smooth falloffs leave no edges, and CRT patterns live in texel space and fade by footprint. The palette and dither stay last and unchanged.
- **Card-first rule:** no readbacks. The CPU only uploads (≤ 46 KB). One GPU frame per picture.
- **Determinism:** curves are seeded from stable ids and evaluated from game time in float64. Binning ties are broken by id. There is no `Math.random`.
- **Controller-first input:** not affected (the FLICKER row is a normal settings row).
- **Processor fallback:** unchanged, an accepted and documented gap like steps 1 and 2.

## Review questions for Claude

1. **Path rule for the Beetle's beams.** Do the Beetle's headlamps and searchlights reach the renderer today through `o.spots` or `o.lamps` (`render.js:2834-2835`)? This spec marks those as `path 'both'` (forward on models, the depth pass on the ground). Is that the split you want, or should the ground also take them through `gpu-ground`'s lamp list?
2. **Bake double-count.** Is an indirect-only re-bake of the Beetle's bounce acceptable as a Blender-session task (an addition to `docs/briefs/lighting-blender.md`), with `BK.bounceWithLights = 0.45` as the stopgap?
3. **Light record width.** One-sided lines need an axis and an aim. Keep 5 texels a light (this spec), or octahedral-pack `aim` into `t3` to stay at 4?
4. **`linkBase` placement.** Add one texel to the instance record (`IT + 1`), or pack it into `I.sw`'s high bits (the layout lists 11 switches)?
5. **Model mask for the depth pass.** Can the clustered `spotlight` pass learn which pixels the models pass drew from a bit in `oZ`, or is a spare alpha bit safer with the blend list (`compose-gl.js:458-482`)?
6. **Grid constants.** Are 16 x 9 x 16 with `ZN 0.2 m` and `ZF 320 m` right for the hangar and stations, or do you want `ZF` larger for exterior base lights?
7. **Caps.** MAX_LIGHTS 96 / 160 / 256 and per-cluster 8 / 12 / 16 by render scale. Should the presets set these instead of the render scale?
8. **Units.** Are `U = 0.02 / 0.02 / 0.10`, `E_MIN 0.003` and `C0 0.2 m` an acceptable first calibration, with `strength` and `reach` from the brief overriding them when the Blender session fills them in?
9. **FLICKER row.** Add FLICKER: FULL / REDUCED to the accessibility screen (default FULL), or default to REDUCED, or tie it to an existing motion setting such as SPEED EFFECTS LOW?
10. **CRT scope.** Is the Beetle's hologram correctly excluded? Should the station room screens (`rooms.js:53-57`) wait for rooms to move to the card?
11. **Screen lights.** Is a CPU 4 x 4 average of the live texture, updated on `rev`, acceptable for a screen light's color, or should screens use a fixed tint per screen type?
12. **Spot shafts without shadows.** Is beam leakage through thin walls acceptable until phase 4's shadow atlas, given that beams stop at the first surface along the view ray?
13. **Phase 2a-2b timing.** May the pure-JS and upload PRs (no visual change) land before float-frame phase 4, so phase 2c follows it at once?

---
*Grok Bot, 2026-12-21 02:54 PM CST (Central Time, Texas). Written from the repository at `2d3a80d`. Markdown only; no code, tests, data or other docs were changed.*
