# World generation formulas: Claude agent (Opus) review, 2026-12-22

- **Reviewer:** Claude agent (Opus)
- **Date:** 2026-12-22
- **Commit inspected:** `25c9368a5069cd8394618aa6cad337b909f4b753` (main). Terrain stage 1's work is not committed; I read it read-only in its worktree (`src/flight/landforms.js`, sha1 of my copy `486a229f…`, `terrain3.js`, `geology.js`, `gpu-terrain-glsl.js` `LAND_LIB`). Lines marked "stage 1" refer to those files as they stood at 18:17 UTC and may move.
- **Scope:** exact, twin-safe math for the v3 terrain stages 1 to 6: lattice noise, ridged multifractal with damping, domain warp, the erosion filter, the three-face cube blend, seeding, and slope targets. Builds on the two Sonnet passes (`..._WorldGen_Techniques_Research_...`, `..._WorldGen_Code_Review_...`) without repeating them. Oceans, weather and stage 1's non-noise parts (pins, caches, felt mesh) are left out.
- **How it was checked:** I read the original articles on iquilezles.org (value noise derivatives, gradient noise derivatives, fBM, domain warping) and decarpentier.nl (Scape procedural extensions: Swiss and Jordan turbulence). `blog.runevision.com` and `80.lv` are blocked from this session, so I could not read Rune Skovbo Johansen's erosion filter post. What I say about it comes from search-result summaries and is marked. The DEM papers are paywalled or blocked, so their numbers come from search summaries of the abstracts ("search") or from memory ("recalled"). Seven throwaway Node prototypes in my scratch space (not committed) ran against a copy of stage 1's `landforms.js`; the numbers in section 7 come from them. Nothing ran on a graphics card.

## Summary

Stage 1's noise core is right and parity-safe. Its gradient noise, quintic fade and analytic derivative check out against central differences (worst 1.9e-7 per cell). Its split of the patch middle into a 1024 m integer cell plus a fraction keeps float32 within millimeters of float64 at every octave that a near patch uses. Its three-face cube blend is continuous, and it is C1 as well (proof in section 4). Four things should change before v3 is frozen:
1. Anything that feeds a **gradient of the ridged sum** into later math (warp, erosion, slope masks) must use a smooth absolute value. With the hard `abs`, the erosion prototype jumped **300 m across a crest**; with the smooth one, 0.000 m.
2. `seed3` keeps only 10^6 values. Among 10,000 bodies there were **47 seed pairs**; use a 128-bit body seed.
3. Earth's range cores come out far gentler than real mountains: median slope **8.5°** at 30 m, against roughly 20–30° in DEMs of active ranges.
4. Pass the octave cutoff as an integer and per-octave gains as uniforms, so no float comparison or `exp2` decides anything differently in the two twins.

The erosion filter splits cleanly along the band limit, following the owner's "card leads" direction. Octaves the mesh can carry are height and need the JS twin (about 3 noise evaluations an octave in JS). Everything finer, plus all the gully, spur and sediment masks, is card-only shading with no CPU match.

## Owner direction applied: what needs the JS twin and what is card-only

| part | needs JS twin (0.6 m) | card-only, at the best the RTX 3060 Ti affords |
|---|---|---|
| lattice noise, ranges, scarps, warp, region weights | yes: they are the height | — |
| erosion octaves with cell ≥ 2 × the finest vertex spacing (Earth: ≥ 2.4 m) | yes: the wheels feel them | — |
| erosion octaves finer than that, down to 2 px of footprint | no | per-pixel normal from the analytic stripe derivative |
| gully / spur / carve-depth / flow masks, sediment and scree tint, wet gully lines, snow kept in gullies | no | written by the height pass into spare channels, read by the surface shader |
| normals at mesh resolution | no (collision uses the felt triangles) | analytic derivatives instead of finite differences |
| strata bands, crater rays, dune ripples | no | discontinuous functions are fine here (no parity) |

## Findings

No P0.

### P1-1. A gradient of the ridged sum must come from a smooth abs, or erosion and warp break at every crest

- **Where:** stage 1 `landforms.js:103` (`Math.abs(gnoise(...))`), GLSL `LAND_LIB` `r0 = max(0, 1 - 1.55 * abs(...))`. Stage 1 is safe today: its damping sums the signed noise's gradient (`:106`), as Quilez does. The problem arrives with the first technique that needs the height's own slope (the erosion filter, slope masks, Swiss-style warp).
- **What:** `d|n|/dp = sign(n) ∇n` flips at a crest. If the flipped vector is added to anything (a running gradient, a warp), the result jumps, and so does every octave that reads it. Quilez says the same: derivatives combine "unless you have a discontinuous shaping function like a fabsf()". De Carpentier avoids it by summing `-n ∇n` instead of `-sign(n) ∇n`.
- **Measured:** 1,698 crests found by bisection on a Mars-size test world, with height compared 2e-5 m either side. With hard abs feeding the erosion gradient, the worst jump was **299.7 m**. With smooth abs, it was **0.000 m** over 1,718 crests.
- **Proposed fix:** `sabs(n) = sqrt(n² + ε²) - ε`, `sabs'(n) = n / sqrt(n² + ε²)`, ε = 0.04. Use it in the ridge itself (`r0 = max(0, 1 - k·sabs(n))`) so value and gradient agree. Crests round over about ε/|∇n| of a wavelength (about 3% of λ: 30 m on the 1 km octave), which finer octaves then sharpen. The gradient noise has rms 0.262 (measured), so ε = 0.04 barely moves the profile. Do this in stage 1 while v3 is unfrozen.
- **Trade-offs:** one `sqrt` an octave; marginally softer crests.
- **Risk check:** look: a sub-pixel change at 320 x 180. Card-first: none. Determinism: v3 only, unfrozen. Controller and processor path: none.
- **How to verify:** a test that bisects crests of each ridge octave and asserts |Δh| < 1 cm across 1e-5 m (my prototype p3 does this).
- **Confidence:** high (measured).

### P1-2. `seed3 % 1e6` repeats across the galaxy; derive a 128-bit body seed

- **Where:** stage 1 `geology.js:14` (`strHash(...) % 1000000`); `world3d.js:94` (`seed: h % 100000`); `scatter.js:45` (`layerSeed` adds the seed, layer offset and `7919 f`).
- **What and why:** stars are named `mw1:cx.cy.cz.i` over a whole Milky Way, so players meet tens of thousands of bodies. Over simulated ids, stage 1's seed gave 1 equal pair in 1,000 bodies, **47 in 10,000** and 4,774 in 100,000 (birthday expectations 0.5, 50 and 5,000). Plain 32-bit FNV gave 0, 0 and 1; 64 bits gave 0. Two bodies with the same seed and similar radius slice nearly the same 3D noise, so their kilometer-scale ranges match.
- **Proposed fix:** section 5. A 128-bit sponge (pcg4d) over `` `${galaxySeed}:${systemId}:${bodyId}` ``, sent as a `uvec4` uniform. Per-layer 32-bit keys come from it. Per-feature cell keys are pcg4d of (ix, iy, packed layer/level/face, layer key), which is provably free of collisions within a body.
- **Trade-offs:** about 20 lines; every v3 world changes once (v3 is unfrozen).
- **Risk check:** determinism: v3 only; v1/v2 keep `body.seed`. Others: none.
- **How to verify:** a test over 20,000 generated body ids: no equal 64-bit seeds. A pcg4d test vector shared by both twins (section 5).
- **Confidence:** high (measured).

### P1-3. Earth's range cores are too gentle for "true to life"

- **Where:** stage 1 `landforms.js:9-13` and `:97-112` (ridged sum 16 km down to 32 m, Hurst 1, square profile, damping 0.04), with geology `rangeM` 3.2 km for Earth.
- **What:** measured as a DEM of spacing b sees it (prototype p4, `mount = 1`, the base shape left out): median / p90 / p99 slope of **8.5 / 24.4 / 40.1°** at 30 m and 6.9 / 18.9 / 30.3° at 1 km. The median relief of a 10 x 10 km box was 1.78 km. The relief is right; the slopes are not. Active ranges hold most hillslopes near the 30–40° threshold (section 6), so the median there should be about 20–30°.
- **Sweep (p6, p7):** lowering Hurst to 0.85 raises p90 to 31.5° but leaves the median at 10.6°. A linear profile plus damping 0.01 gives a median of 13.4°. No single knob reaches 20°+. The energy sits at 16 km wavelengths. Real ranges have a preferred valley spacing of a few kilometers (recalled: Perron et al., *Nature* 2009). The 3–8 km octaves need about 2x the amplitude, and the gullies from section 3 add the rest.
- **Proposed fix:** (a) Earth Hurst 0.85 (DEMs give H ≈ 0.75–0.95; section 6), generated worlds 0.75–0.8; (b) ridge profile power 1–1.3 for Earth, 2 for "alpine" drama; (c) a spectral bump: weight e = 12 and 13 by about 1.8; (d) damping 0.01–0.02. Keep my p4 harness as a test that holds Earth range cores at median 20–28°, p90 34–40°, p99 ≤ 50° at 30 m.
- **Trade-offs:** tuning time; Mars and generated worlds scale up with drama and may need capping (p4 gave p90 47° on a drama 2 range core).
- **Risk check:** v3 heights only; none of the others.
- **How to verify:** the slope harness (p4) in a test, plus `mountain-shots` before and after.
- **Confidence:** medium. The targets are partly recalled; the measurement is solid.

### P1-4. Decide octave cutoffs and gains in integers or uniforms, not per twin

- **Where:** GLSL `LAND_LIB` `float lim = 2.0 * gS` with `gS` a float uniform (`gpu-terrain-draw.js:215`), JS `lim = 2 * s` in float64; `stp = exp2(-hurst)` in GLSL against `2 ** -G.hurst` in JS.
- **What:** if 2^e lies within 6e-8 of 2·spacing, the twins keep different octaves: a whole octave, tens of meters. It is unlikely per body (spacing is irrational in meters), but nothing guards it. GLSL `exp2` and `pow` are not correctly rounded (spec allowances of a few ULP, recalled), and repeated `amp *= stp` compounds that; the effect is millimeters, but it is free to remove.
- **Proposed fix:** the CPU computes `eMin = ceil(log2(2 · spacing))` per patch level as an integer uniform (JS uses the same integer), and sends `stp` and any `pow` gain as float uniforms that JS rounds to float32 (`Math.fround`) before use.
- **Risk check:** parity only. **Verify:** the parity tool at spacings chosen to lie within 1e-7 of a power of two. **Confidence:** high.

### P2-1. Coarse patches: float32 offsets cost up to about 0.6 m of position at the 512 km octave

- **Where:** stage 1's offsets texture ("float32 to millimeters" holds only near the eye) and `q = (b·1024 + loc) / 2^e`.
- **Measured (p1b):** shader emulated op by op with `Math.fround`, patch middles as far as the coarsest patch that keeps the octave (offsets up to 2,000 km). Worst |Δn| × λ, an upper bound on the position-equivalent error: e ≤ 12: under 1 cm; e = 15: 9 cm; e = 17: 20 cm; e = 19: **59 cm**. Through the belt's smoothstep, I estimate it moves heights by about 0.2 m on far patches (estimate). Near patches are exact to millimeters.
- **Proposed fix:** none needed while parity stays under 0.6 m. If `terrain-gpu-check` shows coarse levels over 0.3 m, store offsets as float32 hi + lo and add `lo / 2^e` after the division, or apply the 0.6 m tolerance only to levels a craft can touch (question 4).
- **Confidence:** medium.

### P2-2. Damping and slope masks should use the tangent gradient

- **Where:** stage 1 `landforms.js:106-107`: `dx, dy, dz` sum the full 3D gradient, including its radial part, which is not slope.
- **Proposed fix:** project once: `g -= dot(g, n) n` with n the unit direction (float32 is fine: n only scales a correction). Damping then responds to slope alone, as in Quilez's 2D original. **Cost:** 6 flops. **Confidence:** medium (a look change, not a bug).

### P2-3. Hash: keep it; two notes

- Stage 1's `lhash = hmix(hmix(hmix(s·HS + x) + y) + z)` passed my tests. No exact repeat under 160,000 lattice shifts, including the old `(7919, 0, -1)`. Gradient picks were even (9,724–10,146 per 10,000). Full avalanche was 0.495–0.525 per output bit; 32-bit collisions over 2^21 cells were 108 against a birthday 512 (each stage is a bijection). For +1 neighbor steps the per-bit flip rate is 0.40–0.63, weaker but fine for gradient choice. Cost: 14 `hmix` for 8 corners, cheaper than pcg3d per corner.
- Seed s + 1 is exactly seed s shifted by HS = 374,761,393 cells (measured 10,000 of 10,000). That is harmless (out of range at every octave) once layer keys come from section 5 instead of `seed + 200 + e`.

## 1. Lattice noise: the exact spec (stage 1's, adopted)

Constants: `HS = 0x165667b1`, `HC = 0x5bd1e995`, all arithmetic uint32 with wraparound (`Math.imul` and `>>> 0` in JS).

```
hmix(v)        = m ^ (m >> 13),  m = (v ^ (v >> 15)) * HC
lhash(X,Y,Z,K) = hmix(hmix(hmix(K*HS + X) + Y) + Z)            // K: the layer key (section 5)
grad(h): k = h & 15; a = (k&1)?-1:1; b = (k&2)?-1:1
         g = k<8 ? (a,0,0) : (0,a,0);  if k<4: g.y += b  elif k==12||k==14: g.x += b  else: g.z += b
fade w(t) = t³(t(6t − 15) + 10),   w'(t) = 30 t²(t − 1)²
noise   n = trilerp_w(dot(g_c, t − c)) over the 8 corners c ∈ {0,1}³
∂n/∂t   = trilerp_w(g_c) + w'(t) ⊙ (x: lerp_wz(lerp_wy(b−a, d−c), lerp_wy(f−e, h−g)); y: lerp_wz(cd−ab, gh−ef); z: m − l)
```
(corners a..h in x-fastest order; the value and derivative follow Quilez's gradient noise derivatives, checked to 1.9e-7 per cell). The derivative in meters is `∂n/∂t / 2^e`.

**Coordinates, so float32 and float64 hash the same integers.** The noise point is P = R·n in meters on the sea-level sphere. JS uses float64 P directly: X = floor(P·2^-e), which is exact (power-of-two scale). The card gets the patch middle C as `Ci = floor(C/1024)` (int) and `Cf = C − 1024·Ci`, worked in float64, plus each sample's float32 offset `off = P − C`. Per octave:
- e ≤ 10: q = (Cf + off)/2^e, cell = Ci·2^(10−e) + floor(q)
- e > 10: a = Ci >> (e−10) (arithmetic shift), b = Ci − (a << (e−10)), q = (1024·b + Cf + off)/2^e, cell = a + floor(q)

t = q − floor(q). A floor that falls differently in the two twins is harmless, since the noise is C2 across cell faces; the prototype found no outliers.

**Every place float32 can beat 0.6 m, and the cure:**

| place | risk | cure |
|---|---|---|
| any `n·R·freq` or `sin(k·x)` on absolute coordinates | ulp 0.5 m at R; phases of 10^5 rad | never; phases from the cell-local t only (dunes, strata, gully stripes) |
| offsets of coarse patches | P2-1, ≤ 0.6 m bound at e = 19 | hi/lo offsets or level-dependent tolerance |
| `normalize(vec3(Ci)·1024 + loc)` for base fields, craters and flats | 6e-8 rad = 0.4 m × local slope (crater walls ~0.6) | stage 4: feature centers sent relative to the patch middle in meters |
| `R + h` in the height pass | ulp 0.5 m | output h only (stage 1 does) |
| octave cutoff and gain | P1-4 | integer `eMin`, uniform gains |
| smoothsteps of noise values (belts, masks) | error × S' | keep transitions ≥ 0.05 noise units wide |
| `uint(int)` of negative cells; `>>` on negative ints | bit pattern preserved and sign-extended in GLSL ES 3.00 (recalled), and already relied on by today's parity-passing shader | keep the parity test at negative coordinates |
| `abs`, `max(0, ·)`, `floor` used as inputs to later math | discontinuities the twins can land on different sides of | smooth versions (P1-1); floors only in card-only shading |

## 2. Ridged multifractal with derivative damping (exact loop) and level-of-detail rules

Sources as read: Quilez's 2008 terrain loop is `n = noised(p); d += n.yz; a += b·n.x/(1 + dot(d,d)); b *= 0.5; p = m·p·2` (a rotation m between octaves). His fBM article gives gain G = 2^−H and argues H = 1 from mountain silhouettes. De Carpentier's Swiss turbulence (exact): `n = perlinNoiseDeriv((p + warp·dsum)·freq); sum += amp·(1 − |n.x|); dsum += amp·n.yz·(−n.x); amp *= gain·saturate(sum)`, gain 0.6 and warp 0.15 suggested. The v3 form, with stage 1's numbers and the P1/P2 changes:

```
g = 0 (tangent, m/m); D = 0; w = 1; damp = 1; sum = 0; norm = 0; amp = 1
for e = E_HI down to E_LO:                        // coarse to fine
  norm += amp
  if e < eMin: rem += amp; continue               // dropped: mean put in after the loop
  (n, ∇n) = gnoised(q, e, K_ridge(e))             // q: the warped point; ∇n per cell
  s  = sqrt(n² + ε²) − ε;  r0 = max(0, 1 − k·s);  r = r0^p
  c  = amp·r·w·damp;  sum += c
  ∇n_t = tangent(∇n)
  g += (M/norm_final)·amp·w·damp·p·r0^(p−1)·(−k)·(n/sqrt(n²+ε²))·∇n_t / 2^e   // for erosion (w, damp held constant)
  w = clamp(r·w·GAIN, 0, 1);  D += ∇n_t;  damp = 1/(1 + kd·|D|²)           // read by finer octaves only
  amp *= stp
h = uplift + M·(sum + MEAN·w·damp·rem)/norm
```
`norm_final` = Σ amp over all octaves, a constant. Using a constant keeps g independent of eMin.

**Level-of-detail stability (the rule):** an input to octave e may come only from octaves e′ > e (strictly coarser), or from fixed coarse fields. Whenever e is kept, every e′ > e is kept too, so the input never changes when a patch refines. Applied:
- the warp (e15 noises) and region weights (e16–e19): fixed coarse fields;
- `w`, `damp` and `D`: from earlier (coarser) loop steps only;
- erosion octave c reads g only from range octaves with 2^e ≥ 2c and from coarser erosion octaves;
- dropped octaves contribute their mean (stage 1's `RIDGE_MEAN·w·damp·rem`), using the w and damp of the last kept octave;
- fades by spacing multiply an octave's output, never its inputs.

The geomorph then blends two heights at fixed (u, v), so nothing slides sideways. Prototype p3(2) evaluated the octaves kept at 32 m spacing inside a 4 m pass and got a difference of 0.0 m.

## 3. The erosion filter

**Sources.** Clay John's 2018 erosion noise and Felix Westin's (Fewes) refinement, credited by Rune Skovbo Johansen's "Fast and Gorgeous Erosion Filter" (blog.runevision.com, 30 March 2026). All of this comes from search summaries, as the blog is blocked here. Per those summaries, the filter is a special noise of branching gullies and ridges, every point evaluated alone, applied as a layer over any height function. A Blender port is MPL 2.0 "with his permission"; the original shader's license is not verified. Shadertoy's default is CC BY-NC-SA 3.0 (recalled). Either way, we write our own. The formulation below is mine, from the shared idea (stripes laid along the slope, octave over octave), designed for our 3D lattice and the twin.

**Our formulation (height part, both twins), per octave of cell c = 2^e m from E_HI down to eMin:**
```
fade  = smoothstep(0.05, 0.25, |g|)                  // no slope, no direction: summits and floors get none
if fade == 0 or regionW == 0: skip                   // exact in both twins: the term is 0 there
t     = normalize(cross(n, g))                       // across-slope; stripes run downhill
(cell, f) = lattice split of P at 2^e (section 1)    // f in [0,1)^3
u     = fade_quintic(f)
wave = 0; dwave = 0; W2 = 0
for corner o in {0,1}^3:
  W   = Π_axis (o ? u : 1 − u)
  φ   = (lhash(cell + o, K_ero(e)) >> 8) · 2^−24     // exact in float32
  ph  = 2π·(dot(f − o, t)·F + φ)                     // cell-local phase: float32-safe
  wave += W·cos(ph);  dwave += −W·sin(ph);  W2 += W²
wave /= sqrt(W2); dwave /= sqrt(W2)
A     = regionW · drama_e · fade · min(0.6, 0.6·|g|) · c/(π F)   // the gully's own slope stays under 0.6|g|: never uphill
h    += A·(wave − 1)/2                               // carves only: spurs stay sharp between gullies
g    += A·π F/c · dwave · t                          // the next octave runs down the gully walls: branching
```
F = 1 stripe a cell. `regionW` = smoothstep of the mountain belt and badlands masks × `fadeK` (coasts, flats, rivers), × 0 on airless worlds: the owner's default, with smooth fades. Height octaves for Earth run from 1,024 m down to the band limit (finest felt spacing 1.2 m, so cells ≥ 2.4 m). There the deepest gully is about 0.8 m. Below that, see the card part.

**Measured (p3):** continuous across crests when g uses the smooth abs (P1-1). Coarse octaves are identical at any spacing. Mean carve was −50 m and the deepest −348 m (Mars-size test, 1.5 km ridges, octaves 1,024 to 32 m). Cost: **5.5 µs a sample for 6 octaves in JS**, which is 2.9–3.6 plain `gnoise` calls an octave (V8's `cos` and `sin` are the bulk). On the card I estimate about 1.5 noise evaluations an octave (8 hashes plus 8 `sincos` on the special-function units; not measured).

**Card-only part (no twin), at full quality:**
1. *Finer gullies as normals:* the surface shader continues the same loop per pixel, from the height pass's last octave down to a 2 px footprint (as stage 1's 25 cm–256 m normal bump does). It starts from g at the vertex: the height pass writes g's two tangent components into a second render target (RG16F) next to `oH`. It perturbs the normal by the analytic `−A·πF/c·dwave·t`. Cost at 640 x 360 with about 8 octaves: some 1.8 M octave evaluations a frame, a small share of the 3060 Ti (estimate, unmeasured).
2. *Masks for materials:* gully floor (`wave < −0.6`), spur (`wave > 0.6`), summed carve depth / A, and |g|. These go into `oH.w` (free today) and the new target, and feed sediment and scree in floors, bare rock on spurs, dark wet lines after rain, and snow kept in gullies. Card-only, so it can use noisier, richer math than the twin.
3. *Optional richer card variant:* 27 cells with jittered points, or 2 stripes a cell, for normals only.

**Where to limit it:** region weight above 0 only (mountain belts, badlands); none on airless worlds; height octaves only down to the band limit; skip the loop when `regionW · fade == 0`. JS budget: felt tiles cache heights (three samples a cold query), so the rise in `landforms()` cost is paid only on cold tiles in eroded regions. Measured: stage 1's `landforms()` costs 13.9 µs a sample in a range core at 1.2 m spacing. Nine erosion octaves (1,024 m to 4 m) add about 8 µs, about 1.6x (estimated from the 6-octave measurement).

## 4. The three-face cube-corner blend (stage 1's `sample3` / `plateField3`)

**Weights:** M = max(|d_x|, |d_y|, |d_z|). For each axis k, φ_k = (4/π)·atan(|d_k|/M) and w_k = S((φ_k − (1 − σ))/σ), with S the smoothstep and σ = SEAM = 0.075. Face k is sampled on the side of sign(d_k), and the result is G = Σ w_k G_k / Σ w_k.

**Proof sketch of continuity (C0 and C1):**
1. M > 0 and is continuous, so each φ_k is continuous, and so is each w_k.
2. Where w_k > 0, |d_k| ≥ tan((1 − σ)π/4)·M > 0, so the sign of d_k, and with it the face, is constant on that region.
3. On that region, face k is read at |u|, |v| ≤ 1 + σ exactly, because (4/π)·atan(1/tan((1 − σ)π/4)) = 1 + σ. The padded grid holds the true field there (`buildFace` evaluates `fieldAt` on the padding), and bicubic G_k is C1.
4. The largest axis has φ = 1, so w = 1 and Σ w ≥ 1: no division blow-up. G is therefore continuous.
5. M has a kink only where two axes tie for the largest. There both φ = 1, and S′(1) = 0, so the kink is multiplied by zero: G is C1.

**Measured (p2), with deliberately different fields per face to expose any switch:** the old one-neighbor blend stepped by **1.07** (field units) across the corner diagonals. The three-face blend's worst change over 2e-7 rad was **3.8e-6**, which is the field's own slope times the step. The slope jump across an edge was 0.000. The farthest read was |u| = 1.0750, which lands exactly on the last padded texel (`i0 + 2 = 71`).

**Constraint for the code:** σ ≤ (2·PAD − 3)/N = 5/64 = 0.078. At σ = 0.08 the bicubic reads past the grid and clamps, a discontinuity. Add a test that asserts it.

**Test to add (both twins):** at all 8 corners, step 1e-7 across |d_b| = |d_c| on each of the three faces, and across every edge; assert |Δh| < 1 cm on a v3 plate world.

## 5. Seeding

pcg4d (Jarzynski and Olano, JCGT 2020, recalled):
```
v = v*1664525u + 1013904223u
v.x += v.y*v.w; v.y += v.z*v.x; v.z += v.x*v.y; v.w += v.y*v.z      // in this order
v ^= v >> 16u
v.x += v.y*v.w; v.y += v.z*v.x; v.z += v.x*v.y; v.w += v.y*v.z
```
It is a bijection on 128 bits: I wrote the inverse, and 100,000 of 100,000 random keys round-tripped. Test vector: pcg4d(1,2,3,4) = (0x3622cd16, 0xf11471d8, 0xe1109b3f, 0x02b94c2f).

- **Body seed:** s = (0x9e3779b9, 0x85ebca6b, 0xc2b2ae35, 0x27d4eb2f); for each UTF-16 unit c of `` `${galaxySeed}:${systemId}:${bodyId}` ``: s.x ^= c, s = pcg4d(s). Then s.y ^= length and s = pcg4d(pcg4d(s)). The result (A, B, C, D) is computed once in JS and sent as a `uvec4`. Test vector: "1337:mw1:1.2.3.4:p1m0" gives (0x41a55b01, 0xe624cd31, 0x78150e96, 0xcb677085).
- **Layer key** for noise layer `tag` (a fixed table: detail 1, ridge 2, warp 3–5, belt 6–7, scarp 8–12, erosion 13, dunes 14…) at octave e: K = pcg4d(A, B, tag, e).x. This replaces `seed + 200 + e`.
- **Feature cell key** for (layer, face, level, ix, iy): r = pcg4d(ix, iy, (layer << 8) | (level << 3) | face, K_layer(layer)). Within a body, distinct cells give distinct 128-bit r (the packing is injective for ix, iy < 2^32, level < 32, face < 8). Measured: 153,600 cells, 1 collision in the first word alone (birthday 2.75), 0 in the full output. Use `r.x >> 8 < p·2^24` for existence (an integer compare, identical in both twins), `float(r.y >> 8)·2^-24` and the same with `r.z` for jitter, and r.w for size and shape.
- **Not changed:** v1/v2 `body.seed`, `layerSeed` and `cellHash` stay as they are (frozen ground). Tilt and day length are the Sonnet code review's separate question.

## 6. Targets from real DEMs

| world | what to hold | figure | status |
|---|---|---|---|
| Earth, active ranges | mean hillslope saturates near the threshold | 30–40° (Montgomery and Brandon 2002; Binnie et al. 2007 ~30°) | search |
| Earth, active ranges | median / p90 / p99 slope at 30 m | 20–28° / 34–40° / ≤ 50° | recalled; my targets |
| Earth, active ranges | relief in a 10 km window | 1.5–3 km (Himalaya to 4+ km) | recalled |
| Earth, all land | median slope at 90 m | about 2–4° (mostly plains) | recalled |
| Earth | talus and dry sand | 30–37°; slip faces 33° | well known |
| Earth | Hurst exponent, 0.1–10 km | 0.75–0.95 | recalled |
| Moon | Hurst exponent | highlands median 0.95, maria 0.76 (Rosenburg et al. 2011, LOLA) | search |
| Moon | steep tail at 25 m | Early Imbrian and older: almost nothing over 35° (Kreslavsky and Head 2016) | search |
| Moon | median slope at ~25–60 m | highlands 7–10°, maria 2–4° | recalled |
| Mars | northern plains | slopes typically under 0.5° (Aharonson et al. 2001, MOLA) | search |
| Mars | Hurst exponent | 0.76 under ~10 km, 0.52 over (study not confirmed) | search |
| Mars | total range | about 30 km (Olympus Mons to Hellas) | well known |

Drama = 1 (Earth) means hitting the first rows; drama > 1 may exceed them (steeper p90, more scarps), capped by the 34° drive limit only where the owner's "graded" rule applies (settlements). Stage 1 today, measured: Earth range core 8.5 / 24.4 / 40.1° at 30 m; Earth belts-only 0.8 / 8.4 / 30.4°; generated Mars-like drama 2 range core 19.1 / 46.7 / 64.4°, with 10 km relief median 3.7 km.

## 7. Prototype measurements (Node 22, cloud container, scratch only)

| check | result |
|---|---|
| gradient noise derivative vs central difference | worst 1.87e-7 per cell |
| float32 shader emulation vs float64, Earth, all octaves | worst |Δn| 1.4e-5; position-equivalent ≤ 1 cm for e ≤ 12, 59 cm at e = 19 on 2,000 km patches |
| lhash repeats under 160,000 lattice shifts | 0 |
| lhash collisions in 2^21 cells | 108 (birthday 512) |
| pcg4d inverse round trip | 100,000 / 100,000 |
| seed pairs among 10,000 bodies: stage 1 / 32-bit / 64-bit | 47 / 0 / 0 |
| cube blend step at corner diagonals: old / three-face | 1.07 / 3.8e-6 |
| crest jump, erosion fed by hard / smooth abs | 299.7 m / 0.000 m |
| erosion LOD (coarse octaves at 32 m vs inside a 4 m pass) | 0.0 m |
| `gnoise` cost: plain / with derivative | 237–319 ns / 504 ns |
| erosion, 6 octaves | 5.5 µs a sample (≈ 3 `gnoise` an octave) |
| stage 1 `landforms()` at 1.2 m spacing: belts only / range core | 10.7 / 13.9 µs a sample |

## Hand to stage 1 now

1. Smooth abs (ε = 0.04) in the ridge, so its gradient is continuous (P1-1).
2. 128-bit body seed, `uvec4` uniform, layer keys from pcg4d (P1-2, section 5); drop `% 1e6`.
3. Integer `eMin` and uniform gains (P1-4).
4. Earth range tuning toward the section 6 targets, with the slope harness as a test (P1-3).
5. Tangent-projected damping gradient (P2-2).
6. Assert SEAM ≤ (2·PAD − 3)/N, and add the corner-diagonal step test (section 4).
7. Export the range gradient g from the height pass now (RG16F), so stage 3's erosion and the card's shading layers have it.

## Later stages

- **Stage 2 (light):** analytic normals from derivatives; card-only gully and spur masks once erosion lands.
- **Stage 3 (dry land):** the erosion filter (section 3), with height octaves twinned and finer ones card-only; badlands as the same filter with 64 m to 4 m cells. Dunes and strata with cell-local phase only; mesa terraces as a smooth terrace function (strata color bands may be hard, as they are card-only).
- **Stage 4 (impacts):** crater cells keyed per section 5, centers sent relative to the patch middle in meters (the float32 row in section 1).
- **Stage 5 (rivers):** a carve read from segment distances; segment endpoints relative to the patch middle.
- **Stage 6 (formations):** cell keys from section 5; placement by integer compares.

## Things checked and found fine

Stage 1's quintic gradient noise and its derivative; the 1024 m cell split and arithmetic-shift path; its damping, fed by the signed noise's gradient (continuous); coarse-to-fine dependence of `w` and `damp`; the dropped-octave mean; two heights per vertex; the three-face blend (C1); the chained hash's quality.

## Open questions for Claude or the owner

1. Change every v3 world once now for the 128-bit seed (v3 is unfrozen)? Default: yes, in stage 1.
2. "True to life" for Earth: match active-range cores (median 20–28° at 30 m), which is steeper than stage 1's shots today? Default: yes.
3. Card-only gully shading on all sloped ground of worlds with air (not just the height-eroded regions)? It costs no CPU. Default: yes, above about 10° of slope.
4. Hold the 0.6 m parity tolerance only on patch levels a craft can touch, and allow 2 m on far levels? Default: yes, if the coarse-level parity reads over 0.3 m.
5. Airless worlds: none at all (owner default), or card-only slumping on crater walls with no height change? Default: none, as decided.
