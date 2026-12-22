# Oceans code review: Claude agent review, 2026-12-22

- **Reviewer:** Claude agent (Sonnet)
- **Date:** 2026-12-22
- **Commit inspected:** 0687c912d98d96759ea39a6769062cb69f9959ea
- **Scope:** `sea*.js`, `gpu-sea*.js`, `gpu-ocean*.js`, `gpu-storm.js`, `water*.js`, the flight's water contact, `docs/gpu-coast|gpu-sea|gpu-water`, liquid stage W4. Left out: the look, the clouds' time input beyond a pointer (weather review), the underwater design (Grok's spec).
- **How it was checked:** reading, and Node scripts for the numbers. No card and no new pictures; the full test suite was not run (docs only). Timings are from a 4-core cloud VM, not the RTX 3060 Ti.

## Summary

The card gets mission time (about 958,000,000 s in a real career) as float32, which steps by 64 s: the shore wash, surf, foam lace, wind streaks, storm rain and the bolt's jag freeze, jump or collapse. The open item O0 (a storm readback) has a simple cause by reading: a water world's ball is declined by the card below about 1 km of eye height. The sea's shore comes from the coarse map, not from the coast that is drawn or felt. The mesh's vertex work is about 7 times what it needs. The felt and drawn water agree well for flight (2 to 12 cm) but not for water racing (14 cm RMS, 35 cm worst).

## Findings

### P0-1. Mission time reaches the card as float32

- **Where:** `gpu-sea.js:312,314` (`F.mt` raw into `FLG.w` and `CCOL.w`), `:308` (`F.drift = 0.03·U·mt`, `sea-draw.js:806`), `gpu-sea.js:325` with `gpu-storm.js:101` (stroke number `floor(mt/3.4)`); `gpu-cloud3d.js:163` (weather review). `Math.fround(958022640) === Math.fround(958022670)`.
- **What, by effect** (computed with `Math.fround`, not seen on a card):

| effect | shader | what happens |
|---|---|---|
| shore wash lace | `gpu-sea-glsl.js:580-582` | `fract` is always 0 and the value changes only every 64 s or so; `x + floor(t)*17.3` steps by 128 noise units, so the pattern loses `x` (stripes) |
| reef surf | `:588` | the same, 256 units |
| whitecap foam lace near the eye | `:412` | the same, 256 units |
| wind streaks, spume (`drift`) | `:420-435` | steps of 32 m at 10 m/s wind: still for about 100 s, then a jump |
| Blackwater rain shafts | `:860-863` | `mt*9` steps by 512 m, which swallows the position: blocks, not curtains, and no motion |
| lightning bolt's jag | `boltJag`, `:866` | stroke number about 2.8e8 times 3.7 swallows `z/120`: the jag along the height is lost |
| cloud lightning (`wxFlash`) | `gpu-cloud-layers-glsl.js:177` | same input; for the weather review |

- **Safe:** swell phases (`phaseNow`, float64, `sea.js:581`), the wind's FFT and foam textures (`packCascade` computes on the CPU in float64, `gpu-sea-draw.js:295`), the flight's sampling, lightning timing, the far ocean pass (no time in it), the underwater pass (already `mt % 3600`, `render-post.js:737`).
- **Why it matters:** every real career, from the first second. Tests miss it: `tests/gpu-sea.test.mjs` uses `mt` 3e6, and its 1e9 float32 test covers only the waves. The processor path computes in doubles, so it looks right.
- **Proposed fix:** reduce each value in float64 and send it small. Do not just wrap `mt`: each use has its own period.
  - lace and surf, per rate r in {0.12, 0.2, 0.25}: `x0 = (floor(mt*r)*17.3) % 256`, `fr = fract(mt*r)`; `fade2G` takes them.
  - the `sin(... - mtw)` at `:582`: `mt % 2π`.
  - drift: one value per noise scale, `drift % (256/0.035)` and `% (256/0.012)`.
  - rain: the noise offset `mt*9*STORM_DIR/RAIN_CELL`, reduced `% 256` separately for each of the two octaves (scale 1 and 3.1).
  - bolt: send `n % 4096`.
  - one shared helper, also used by `gpu-cloud3d.js`.
- **Trade-offs:** 2 or 3 more vec4 slots; hours of work. A wrap seam would appear only where a period is wrong.
- **Risk check:** look: restores the intended one. One frame, no readbacks. No saves. The processor path is unchanged.
- **Verify:** a test that packs a `Float32Array` block at 958022640 and +0.5 s and runs a `Math.fround` twin of `fade2G`, `rainAt` and the streak coordinate: values differ and match float64. One card screenshot pair a second apart at the reef and in the storm.
- **Confidence:** high.

### P0-2. O0: the water world's ball is left to the processor near the sea, one readback a frame

- **Where:** `gpu-ocean.js:79` (`S.meshed && S.hgt >= 1`), `render-post.js:963-964`, `render.js:1243`. Recorded in `docs/TODO.md:274`, `docs/gpu-sea/frame-times-storm.txt`; phase O0 is named in Grok's ocean spec.
- **What:** `hgt` is km above the ball, which sits 23 m under the sea. Below about 977 m `canDrawOcean` declines it, the step goes to the processor (`worlds p4d (cpu)`), and the card's frame is brought back.
- **Why it matters:** breaks zero-readback in the storm, on the reef and at any low flight on a water world.
- **Proposed fix:** when `near.body.type === 'water_world'` and `canDrawSea` accepts the frame, drop that body's ball step: the far-sea triangle already draws the sea to the horizon (`SEA_FS_FAR`). If the sea declines or fails, keep today's path. Fallback option: lower the guard for meshed balls and test float32 precision.
- **Trade-offs:** the ball's halo or limb above the horizon may need the sky to cover it.
- **Risk check:** look: compare the horizon line; one-frame rule: improves; processor path unchanged.
- **Verify:** `tools/gpu-sea-frame-times.mjs` shows `syncs []`, `readbacks 0` for the three storm scenes; horizon screenshots at 5 m, 100 m and 2 km.
- **Confidence:** medium-high. Read, not re-run; `coastReef` syncs at 2x and not at 1x in the recorded times, which this does not explain.

### P1-1. The sea's shore is not the drawn or felt coast

- **Where:** `sea.js:474-496` (`shoreDistM`, `bedAt`), twin `gpu-sea-glsl.js:85-110`; coast test `world3d.js:314-335`; map 384 x 192 (`celestial.js:294`).
- **What:** the floor near a shore comes from the distance to a dry map texel's square. `wetAt` uses the plates' terrain, or the mask's bilinear half-way contour. A texel is about 104 km on Earth. The squares sit half a texel off the contour. Of 28,457 wet sample points on Earth, 1.2% get depth 0 (no waves, full wash) although `wetAt` says open water. On plate worlds the sea can also run full waves into a coast the map does not see (by reading, not measured).
- **Why it matters:** flat foamy bands offshore on some coasts, waves through beaches on others. Felt and drawn water agree with each other, but not with the land. It also costs 49 texel fetches per call, per vertex and pixel.
- **Proposed fix:** bake once per world a shore-distance texture (higher resolution, from the same wet function the coast uses), read by JS and GLSL. Feed this to terrain's unified coast and the TODO's "test coast" field (`docs/TODO.md:365`).
- **Trade-offs:** a bake of some 100 ms at world prep; a few hundred KB.
- **Risk check:** deterministic from seeds; changes wave heights near shores only, not saves or ground. Zero readbacks.
- **Verify:** at sampled coast points, `depth < 1 m` on the contour and no zero-depth point more than 2 km offshore.
- **Confidence:** high for the offset, medium for the plate-world effect.

### P1-2. The mesh's vertex shader does about 7 times the needed work

- **Where:** `gpu-sea-draw.js:382` (non-indexed `drawArraysInstanced`, 6·96·96 per level), `gpu-sea-glsl.js:250-295` (`SEA_VS`).
- **What:** with 10 levels (usual at low height) there are 553,000 vertex invocations for about 72,000 distinct vertices, against 57,600 pixels. Each runs every wave; in the morph band up to 5 times. Quads in the hole (a quarter of each outer level) are computed, then discarded (`:288` comes after `sHeight`).
- **Proposed fix:** an index buffer over the 97 x 97 lattice (`gl_VertexID` gives i, j); move the hole decision before the heights. Keep the collapse per triangle, decided from the vertex's quad or by four static ring index sets for the snap offsets.
- **Trade-offs:** one small index buffer; care with hole edges.
- **Risk check:** same pixels; no readbacks.
- **Verify:** parity tool identical; `EXT_disjoint_timer_query` around the mesh on the 3060 Ti before and after. The share of the frame this is on a card is unmeasured.
- **Confidence:** high on the counts, medium on the gain.

### P1-3. The wind's FFT on the CPU, and the hitch at a new patch

- **Where:** `gpu-sea-draw.js:285-307`, `sea-fft.js:285-372`, `sea.js` `warmSea`/`warmOcean`.
- **What:** per patch per frame, `surface()` plus packing is 4.7 ms median, 11.7 ms p95 (the half-second foam snapshot), 853 KB uploaded; 2 to 4 patches near cell edges. The first call on a new patch took 155 ms (includes JIT): `warmSea` prepares the spectrum but not the ten foam snapshots.
- **Proposed fix:** now: warm the foam snapshots in the same slices. Later: the GPU FFT already planned (Grok O1, TODO frame-time item).
- **Trade-offs:** none for warming; more world-prep work.
- **Risk check:** same numbers, deterministic.
- **Verify:** first-frame time across a cell edge.
- **Confidence:** high.

### P1-4. Water racing rides a different sea from the one drawn

- **Where:** `watersurface.js:25,66-70`.
- **What:** only 36 long and 12 short waves (47% and 58% of each grid's variance), one anchor, no depth cut. At the test station (drawn height SD 0.55 m) the race differs from the flight's sample by 14 cm RMS, 35 cm worst. The comment says "a few centimeters". TAKE 96/32 leaves 10 cm, 160/64 leaves 8 cm.
- **Proposed fix:** raise TAKE to 160/64 (or take the waves by variance share) and use `anchorsAt` blending. When the GPU FFT comes, keep this CPU top-wave path.
- **Trade-offs:** about 4 times the cosines per height query.
- **Risk check:** changes race physics slightly: recorded best times and AI may shift.
- **Verify:** an RMS bound in a test; a race smoke run.
- **Confidence:** high.

### P1-5. Liquid stage W4: what assumes water (feed to the W4 agent)

- **Wet worlds:** `world3d.js:100` sets `seas` only for `earth_like` and water worlds.
- **Color and optics are compile-time water:** `DEEP`, `SAND`, `KD` (`gpu-ocean-glsl.js:68-71`, `sea-draw.js:149`), `WATER.n`, `S_CREST_T` (`gpu-sea-glsl.js:29`), the Fresnel table (`sea-draw.js:56`), the emerald crest light (`:624`), and the far ball. A liquid record must reach the uniform blocks.
- **Density** appears only in drag (`craft.js:1119`). The plan's "a ship floats by the liquid's density" does not match the game: ships are held over the water by thrusters (`SEA_HOLD`), nothing floats.
- **Waves:** gravity is already right (`body.g`). The swell is hard-wired (`sea.js` `seaState`): for Nyxar (g 1.77, `seaK` 0.2) it gives Hs 0.3 to 0.4 m at a 14 s period before any wind sea, against the plan's 6 s and 0.2 to 0.4 m total. Make swell a per-liquid factor, 0 for lakes.
- **Depth:** a methane lake would get the ocean beach profile down to 4 km. Give the liquid record a maximum depth.
- **The mask cannot hold Kelvaris's leads or small lakes:** a texel is about 97 km on Kelvaris, 47 km on Nyxar, and `fetchKm` never gives less than about half a texel. Leads need their own seeded field (lines, meters wide) read by `wetAt`, the sea and the Beetle's thin-ice warning.
- **Confidence:** high.

### P2-1. The wind sea repeats

- **Where:** `sea-fft.js:178` (grid sizes), at the test station 357 m and 45 m.
- **What:** each grid tiles exactly; the 45 m one may show as a regular pattern from a few hundred meters up. Not seen in a picture by me.
- **Proposed fix:** if a screenshot shows it, read the short grid twice, the second rotated and offset, weights √½.
- **Verify:** top-down shot at 300 m with low sun. **Confidence:** low.

### P2-2. `seaSample` is costly for what calls it

- **Where:** `sea.js:598-640`, `craft.js:1141-1158`.
- **What:** 0.4 ms a call in Node (832 waves, 3 passes, per anchor); `seaUnder` calls it 5 times, about 2 ms per simulation step per craft over water.
- **Proposed fix:** the four outer hull points use fewer wave iterations (swell and the biggest 128 waves): they only set attitude.
- **Risk check:** contact height at the center stays exact. **Verify:** timing; flight tests. **Confidence:** high on cost.

## Things checked and found fine

- Flight's height against the processor grids the card is tested against (within 2 mm, `gpu-sea.test.mjs`): 2 cm RMS at the station and reef, 12 cm RMS / 30 cm worst in Blackwater (SD 1.6 m). The mesh's mip-smoothed geometry at distance was not measured.
- No sea readbacks in the sea's own passes (`readPixels` only in debug functions).
- Distance from the origin: phases are reduced in float64; plane coordinates stay under about 200 km (cm steps). The precision problem is time, not distance.
- Horizon: exact sphere for the far sea, paraboloid drop on the near mesh. No fault found by reading.
- Still open from Grok's spec, not repeated here: the underwater switch ignores waves (`gpu-under.js:36`), and the waves and drawn seabed use different floors.

## Open questions for Claude or the owner

1. Kelvaris leads: approve a separate seeded lead field instead of the map mask? (Suggested: yes, in W4.)
2. Methane lakes: no swell at all? (Suggested: none; light wind ripples only.)
3. Water racing: is a small shift in lap times acceptable for matching the drawn sea? (Suggested: yes.)
