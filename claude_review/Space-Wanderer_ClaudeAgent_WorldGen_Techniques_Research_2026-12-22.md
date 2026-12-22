# World generation techniques: Claude agent (Sonnet) review, 2026-12-22

- **Reviewer:** Claude agent (Sonnet)
- **Date:** 2026-12-22
- **Commit inspected:** 0687c912d98d96759ea39a6769062cb69f9959ea
- **Scope:** planet and terrain generation techniques, judged against `terrain.js`, `world3d.js`, `gpu-terrain*.js`, the climate code in `render/celestial.js`, `docs/terrain/landforms-plan.md` and `contract.md`. Oceans and weather are other agents' topics. No code changed. Stage 1's uncommitted work was not seen.
- **How it was checked:** reading; web search (summaries of results only, pages not opened: `iquilezles.org` and `www.decarpentier.nl` did not resolve from this session, so they need allowing in its network settings to be read); a Node 22 microbenchmark in the cloud container. **Nothing was measured on a graphics card.** "Recalled" means from memory, not checked.

## Summary

The landforms plan is sound, and its core choice (one pure function with JS and GLSL twins) decides most of this research: anything that needs iterative simulation on the card is out, because collision would need a readback and results would differ between cards. Four things should reach stage 1 now: a collision-free 3D hash for the new lattice noise, per-octave ridged noise with derivative damping, inputs to any slope or climate effect that do not change with level of detail or load order, and a cap on height passes a frame. The best new technique for the look is an analytic "erosion filter" (gullies and branching ridges with no simulation). Craters, rivers and dunes all have cheap deterministic forms that fit the cell lattice.

## Findings

No P0.

### P1-1. The lattice hash repeats; do not carry it into the v3 noise

- **Where:** `src/render/gfx.js:126`, `src/flight/gpu-terrain-glsl.js:64` (`x + z * 7919` goes into a two-input hash).
- **What:** `noise3(x+7919, y, z-1)` equals `noise3(x, y, z)`. Checked: 0.80701045649 both.
- **Why it matters:** today's frequencies hardly show it. Plan section 4 puts power-of-two lattices down to meters: at a 4 m wavelength the ground would repeat every 32 km (shifted one cell), at 1 m every 8 km.
- **Proposed fix:** v3 noise hashes three integers properly (a pcg3d-style mix, recalled: Jarzynski and Olano, "Hash Functions for GPU Rendering", 2020), written twice (`Math.imul` / `uint`). v1 keeps the old hash. Use a quintic fade, so analytic derivatives and normals have no creases.
- **Trade-offs:** a few integer operations a lattice corner.
- **Risk check:** retro look none; card-first none; determinism: only v3, so no saves move; controller none; processor fallback unchanged.
- **How to verify:** a test that the v3 noise at offsets of 7919, 65536 and 2^20 cells differs; the existing twin and shader parity checks.
- **Confidence:** high.

### P1-2. Anything driven by slope, warp or erosion must see the same input at every level of detail

- **Where:** plan section 4 "Band-limit by spacing"; applies to `src/flight/gpu-terrain.js:82` (`selectPatches`) and the future height pass.
- **What:** derivative damping, domain warp and erosion filters feed one octave's value into another's position or strength. If a coarse patch drops an octave that the input depends on, ridges and gullies *move* when the patch splits; the geomorph then slides mountains sideways.
- **Proposed fix:** only coarse-to-fine dependence. Warp and damping read only octaves coarser than the one they shape. The erosion filter reads the gradient of a fixed set of range octaves (analytic), never "whatever this level kept". Dropping a fine octave then changes nothing above it.
- **Trade-offs:** fine detail does not steer gullies.
- **Risk check:** fixes popping; determinism good; others none.
- **How to verify:** a test: height at spacing s and s/2 differ by no more than the dropped octaves' summed amplitude.
- **Confidence:** high.

### P1-3. Climate must not come from the map as it stands if it shapes the ground

- **Where:** plan section 3 weights use rain and temperature; `src/render/celestial.js:563` computes the climate from `terrainUnit`; `src/flight/terrain.js:284` and `:311` (rivers are built at once, or not carved at all while the sliced job runs); `src/flight/gpu-terrain.js:184` (`terrainParams` sends no climate).
- **What:** the rain raster's input heights depend on whether the drainage job has landed. Harmless for colors. If v3 heights read it, the ground would depend on load order, and the card has no copy of it.
- **Proposed fix:** `geology.js` derives its own climate raster from the base layer only (no rivers, no v3 layers), built before the first height, and sends it to the height pass as a small float texture read by both twins (or uses latitude plus noise for stage 1).
- **Trade-offs:** some world-prep time; rain shadows ignore new v3 ranges.
- **Risk check:** determinism is the point; look: biomes and landforms may disagree slightly (tune); card-first fine (upload only).
- **How to verify:** build a world with the river job before and after the first height; bit-equal heights.
- **Confidence:** high for the code path; the effect applies only if stage 1 reads rain.

### P1-4. Height passes are not capped a frame

- **Where:** `src/flight/gpu-terrain-draw.js:235-236`: every patch missing its layer is queued, and `heights()` (`:171`) draws them all in that frame (up to 640).
- **What and why:** v3 makes each sample several times dearer. A cold arrival or a fast descent could spend tens of ms in one frame (estimate, not measured).
- **Proposed fix:** as plan section 5 says: at most N new patches a frame, nearest first, drawing the parent until the child is ready. Add a WebGL timer query. Start N at 24 and tune.
- **Trade-offs:** detail lands a few frames late; the fallback to the parent needs its morph held at 1.
- **Risk check:** one frame and no readbacks hold; determinism none; fallback unchanged.
- **How to verify:** `tools/terrain-descent.mjs --realgpu`: worst frame.
- **Confidence:** medium-high (the cap is in the plan; I found none in the code).

### P2-1. An analytic erosion filter is the cheapest way to "eroded" mountains

- **What:** gully stripes laid down the slope in hashed cells, several octaves, with faded peaks and valleys, each point on its own (Clay John 2018, refined by Fewes 2023 and Rune Skovbo Johansen 2026, "Fast and Gorgeous Erosion Filter"). Gives branching gullies and sharp spurs that noise alone does not.
- **Proposed fix:** after stage 1, write our own (the published shader is MPL 2.0: learn, do not copy) for range flanks and badlands (stage 3). Theirs is 2D; on our sphere use 3D cells with stripes across the tangent-plane gradient (my adaptation, look unverified: prototype first).
- **Cost:** my 27-cell, 5-octave JS stand-in took **7.2 µs** a sample in the container (`noise3`: 0.22 µs), so it could double `relief()`'s cost; 8 cells would cut that. Card: roughly 0.2 ms for 20 new patches (flop estimate, unmeasured).
- **Risk check:** obeys P1-2; determinism v3; band-limit its octaves; JS collision cost is the real budget.
- **How to verify:** shots at low sun with and without; µs a sample.
- **Confidence:** medium.

## Techniques, judged

"Buys" uses 4.5 mrad a pixel: a 4 px feature of size s reads out to about 55 s (200 m gullies to 11 km). Costs are relative and estimated. "Stage" is the landforms plan's.

| technique | buys at 320x180 | cost | v3 and determinism | verdict, stage |
|---|---|---|---|---|
| **Plate simulation** (Cortial et al. 2019, "Procedural Tectonic Planets"; interactive, history-based) | better arcs and collision belts, mostly from orbit | seconds of processor work; iterative | breaks the current cheap seeded plates and coastlines | **Skip.** `terrain.js` already has boundary types and uplift. Borrow ideas only: age-worn belts, plateau behind the collision |
| **Ridged / hybrid multifractal**, ridged per octave and weighted by the octave above (Musgrave, recalled) | crests and silhouettes, the biggest win | ~value noise per octave | pure | **Adopt, 1.** Today `rr` ridges the fbm *sum* (`terrain.js:267`), which rounds crests |
| **Derivative damping** (Quilez, "value noise derivatives": summed gradient slows detail on steep ground) | smooth flanks, detail on crests and flats | derivatives nearly free with value noise | pure; P1-2 | **Adopt, 1** |
| **Domain warping** (Quilez, recalled) | winding ranges and valleys, hides the lattice | 3 extra low-octave noises | pure; warp coarse only; add to the fraction, not to `n*freq` | **Adopt, 1** |
| **Swiss / Jordan turbulence** (de Carpentier, recalled; original not readable here) | sharper erosion-like ridges | like damping plus warp | pure | **Try as a variant** of the two above, not separately |
| **Erosion filter** | P2-1 | medium | pure | **Adopt after 1; 3** |
| **Droplet or pipe-model hydraulic erosion** (Mei, Decaudin and Hu 2007; Stava et al. 2008) | true valleys and fans on a tile | hundreds of GPU iterations over a whole domain | not a point function; float results vary by card; collision needs readback; seams across patches | **Reject** |
| **Thermal erosion** (Musgrave 1989) | 33-37 degree talus | iterative | as above | **Reject as simulation**; get talus from analytic aprons round features and slope damping, 3 and 6 |
| **Stream power** (Cordonnier et al. 2016; analytic form: Tzathas et al. 2024, "Physically-based Analytical Erosion") | concave river long profiles, graded valleys | 2D version is still iterative, once per coarse grid | fine if solved in JS on the river graph | **Use the 1D profile along river segments, 5** |
| **Priority-flood** (Barnes et al. 2014, recalled; already at `terrain.js:334`) | rivers that run downhill and lakes | cube face 256² = 393k cells is a sliced job; 1024² (6.3M) is too slow at arrival (estimate) | deterministic in JS; break ties by cell index | **Adopt on cube faces, 5**; 384x192 lat-lon pinches at poles |
| **River graph as segments** (Génevaux et al. 2013, hydrology-based terrain) | real channels and canyons with width and profile | a few segment distances per sample via cell lists | pure once the graph exists; segments to both twins by texture | **Adopt, 5.** Refine each coarse segment by seeded midpoint offsets and tributaries; never a finer flood |
| **Crater size-frequency** | believable airless and Mars ground, all scales | one candidate per cell per size level | pure, lattice-named | **Adopt, 4:** cell size doubling with radius and equal odds per cell gives cumulative N(>D) ∝ D^-2, near observed saturation (-1.8 to -2). Depth/diameter and gravity threshold: plan's figures, unverified. Today: 9 craters, 0.06-0.18 rad (`celestial.js:446`), none on icy worlds (`:444`); the map must paint the same list |
| **Dunes:** simulation (Paris et al. 2019 "Desertscape"; Werner 1995 cellular, recalled) | full dune fields | iterative, stateful | not pure | **Reject.** Use an asymmetric crest profile (10 / 33 degrees), phase from integer cell plus fraction, crests warped and split by noise, wind axis from `windOf`, never `sin` of a large number. **3** |
| **Whittaker** (table already at `celestial.js:526`) | color and landform mix | none | see P1-3 | **Keep** |
| **Köppen-Geiger** (Peel et al. 2007, recalled) | finer classes | needs monthly temperature and rain the game lacks | n/a | **Skip** |
| **Features in cells** (plan section 2) | landmarks to fly to | constant per sample | exact if both twins read one list | **Adopt, 3-6.** Keep a feature inside its cell's neighbors (radius ≤ one cell), one level per size class |
| **CDLOD on a cube sphere** (Strugar 2009) | already built | n/a | n/a | **Keep** |
| **Geometry clipmaps** (Losasso and Hoppe 2004, recalled) | steadier near-ground work | a rewrite; awkward across cube faces | n/a | **Skip** |
| **Camera-relative, integer lattice** (already built / plan section 4) | stable ground at 1 m | free | exact integers | **Keep** |
| **Double-single float emulation** | what integers already give | ~10x arithmetic; shader compilers may fold it away (recalled) | risk to parity | **Reject** |

**Other games' public material** (learn only; secondary summaries unless said):
- *No Man's Sky* (McKendrick, GDC 2017, "Continuous World Generation"): works on the sphere, stores on a cube; layered noise then placed features. Murray's "Building Worlds Using Math(s)" on derivative "uber noise" is recalled, not verified.
- *Star Citizen* (interviews): artists paint broad regions, code fills height and scatter. For us: `geology.js` region weights are that painting, seeded; authored worlds (Kelvaris, Nyxar) may pin weights by hand. Worth telling the W1 agent.
- *Elite Dangerous* (press on developer videos): craters and plates follow the system's formation record. For us: derive age and activity from the body, as plan section 3 does.

## Recommended shortlist, ranked

1. New lattice noise: proper 3D hash, quintic, analytic derivatives (stage 1).
2. Per-octave ridged multifractal with derivative damping and coarse-only warp (stage 1).
3. Cell-placed features, starting with crater size levels (stage 4; the lattice code can come earlier).
4. Our own analytic erosion filter, prototyped against item 2 (stage 3, badlands and flanks).
5. River graph on cube faces with analytic long profiles and seeded refinement (stage 5).
6. Analytic wind-aligned dunes and talus aprons (stage 3).

## Things checked and found fine

Camera-relative patches with float64 middles (`gpu-terrain.js` header, `patchOffsets`); cube-sphere with tangent warp; CDLOD geomorph; no readbacks in the height path; priority-flood with accumulation is the right base algorithm.

## Open questions for Claude or the owner

1. May v3 heights depend on climate at all in stage 1, or only latitude and noise (P1-3)? My default: latitude and noise first.
2. Is 2x `relief()` cost acceptable for the erosion filter, or should it be limited to mountain regions? My default: mountains and badlands only.
3. Should `iquilezles.org` and `decarpentier.nl` be allowed for a follow-up reading of the originals?
