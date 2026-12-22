# Oceans: techniques research: Claude agent review, 2026-12-22

- **Reviewer:** Claude agent (Sonnet)
- **Date:** 2026-12-22
- **Commit inspected:** `0687c91` (full SHA below), from `git rev-parse HEAD`: 0687c912d98d96759ea39a6769062cb69f9959ea
- **Scope:** water rendering and simulation techniques judged against `sea*.js`, `gpu-sea*.js`, `gpu-ocean*.js`, `gpu-under*.js`, `watersurface.js`, `watermesh.js`, `docs/gpu-sea`, and the Kelvaris/Nyxar plan. It does not repeat the adopted Grok Bot ocean spec (weather-driven seas, spectrum bank, GPU FFT, wave groups, floating, underwater); it adds to it.
- **How it was checked:** reading, two existing shots (`gpu-seaDay`, `gpu-seaGlint`), and Node measurements with scratch scripts (in this container, not the owner's PC). No card run, no test run (docs only). Web search for some sources; the rest is marked *(recalled)*.

## Summary

The sea already has most of the standard techniques (table at the end), so little new rendering is worth buying at 320x180. The gaps are where physics, performance and the picture meet: the sea contact costs about 2 ms a step even high above the water, the GPU FFT needs two design choices made before it is built, Nyxar's lakes would inherit Earth water and an ocean swell, and storm winds past 40 m/s turn the whole sea white. Race water also differs from the drawn sea by about a quarter of the wave height's rms.

## Findings

### P1-1. Sea contact does the full wave sum even far above the sea

- **Where:** `src/flight/craft.js:1038`, `:1107-1112` (`seaUnder` runs before the height test), `:1140-1152`; `src/flight/sea.js:590-643`; `src/flight/sea-fft.js:123-125, 437-459`.
- **What:** over any wet point, every step takes 5 samples. Each sums the trains plus 640 + 192 spectrum waves three times, for each patch there (1 to 4).
- **Why it matters:** measured 0.44 ms per `seaSample` and **2.1 ms per `seaUnder`** (Damian, two patches), against a 7-14 ms frame. It also sets the limit for boats, floating wrecks and the Leviathan.
- **Proposed fix:** (a) return early when `r - R - clear > A.amax + SEA_HOLD/1000` over the patches (`sea.js:363` has `amax`; keep `c.seaRise = 0`; add the Blackwater sea to the bound). (b) Build the time phasors `a·e^{-iωt}` once per grid and moment, then share them across the hull points. (c) Only if many bodies float: a 64x64 CPU FFT tile per patch once a step, read bilinearly.
- **Do not** just cut the wave count. Against the 640/192 sum, 256/64 is off by 0.20 m rms (max 0.63) and 128/48 by 0.29 m (max 0.87) in a 2.8 m wind sea.
- **Trade-offs:** none for (a). (b) is a small refactor.
- **Risk check:** no look or save change. The threshold in (a) must be generous so a fast dive still hits water.
- **How to verify:** a new test timing `seaContact` at 500 m, and contact results unchanged within 5 m of the water.
- **Confidence:** high (cost), medium (how many steps per frame in play; not counted).

### P1-2. Two design choices for the adopted GPU FFT

- **Where:** `src/flight/sea-fft.js:314-389` (the sway is undone on the CPU, so the card gets a plain height field), `:287-312` (`(om*t) % TAU` in float64); `src/flight/gpu-sea.js:238-254`.
- **What:** WebGL2 has no compute, so the FFT is fragment-shader Stockham passes (three.js `OceanShaders.js` does this). Two things don't carry over. (1) `om*t` with `t` up to 1e9 s is meaningless in float32. (2) The per-texel inverse of the sway is the wrong shape for a shader.
- **Proposed fix:** (1) Quantize ω to multiples of 2π/T (Tessendorf's looping trick, *recalled*), T about 1,000 s, and upload `t mod T`. Physics uses the same quantized ω, so bump `SEA_REV`. (2) Output h and Dx, Dy, and displace vertices sideways as Tessendorf does. Pixels look up the grid at the undisplaced coordinate carried as a varying. Physics keeps its fixed-point inverse (`sampleWaves`). The mesh's geomorph and the far-pass cut need a margin for the sway.
- **Layout:** put all patches and both grids in one atlas. That is about 2 x 7 butterfly passes plus spectrum, assemble and mips, roughly 25 draws in all. At 128² the fill is tiny; I expect well under 0.5 ms on a 3060 Ti (*estimate, not measured*). It removes the 13-21 ms CPU FFT and about 0.9-1.7 MB of uploads a frame.
- **Foam:** a ping-pong accumulation texture is cheaper than the ten replayed moments, but it depends on history. Foam is only cosmetic, so that is acceptable if tests don't compare it.
- **Risk check:** zero readbacks; physics stays on the CPU from the same seeded `a(k)`. The processor path keeps today's code.
- **How to verify:** a Node test that the quantized CPU sum matches a JS copy of the passes; `gpu-parity sea` within the Grok spec's 5.3 tolerances.
- **Confidence:** high.

### P1-3. Nyxar's lakes need a liquid record that reaches the waves and the light (feeds W4)

- **Where:** `sea.js:50-53` (`WATER`: n 1.33, F0, Kd, Cox-Munk), `sea.js:208-219, 225-235`; `gpu-sea-glsl.js:29, 575`; `gpu-ocean-glsl.js` (`DEEP`, `WATER_N`, `COX`); `gpu-under-glsl.js` (1.333, F0 0.02); `craft.js:1125` (1,025 kg/m³); `gpu-sea.js:335`.
- **What:** besides what the plan lists (density, n, color, absorption):
  - `seaState` gives every sea a westerly **swell**: period 14 s on Nyxar at `seaK` 0.2. A lake should have none.
  - Roughness has floors (`max(sig2, 0.002)`, Cox-Munk 0.003), so a "mirror" lake can't be one.
  - Methane waves start only above a threshold wind: 0.4 m/s for pure methane (Hayes et al. 2013, checked by search). Below it, draw a flat mirror and skip the FFT.
  - `windSea` already scales with gravity: U 1.5-2 m/s gives Hs 0.27-0.47 m and Tp 6-8 s. That matches the plan's 0.2-0.4 m at the low end only, so clamp U to about 1.7.
- **Why not more:** viscosity and surface tension mainly move that threshold and the ripples below a pixel. Don't simulate them.
- **Proposed fix:** `liquidOf(body) = {n, F0, rho, Kd, deep, roughK, windMin, swell}`, pinned to today's numbers for water. Put it in the sea block and rebuild the Fresnel tables per world. Kelvaris's leads need only the flat-mirror case.
- **Cost:** small; no new passes.
- **Risk check:** water worlds must stay bit-identical. New worlds only, so saves are safe.
- **How to verify:** existing sea tests unchanged; W4's test of 0.2-0.4 m; shore shots.
- **Confidence:** high.

### P1-4. Whitecaps reach 100% of the sea at 40 m/s

- **Where:** `sea.js:221` (`whitecapCover`), `gpu-sea-glsl.js:308` (`whitecapCoverG`), `gpu-ocean-glsl.js` (`seaFar`).
- **What:** Monahan's `3.84e-6 U^3.41` is a fit for moderate winds. It gives 0.10 at 20 m/s, 0.33 at 28 and 1.0 at 40. The adopted storm cells go to 50 m/s.
- **Why it matters:** a hurricane sea would be a white sheet with no wave shape, in the scene meant to be the most dramatic.
- **Proposed fix:** cap the cover at today's value for 28 m/s (0.33), so Blackwater is unchanged. Above that, grow the wind streaks and spume (`foamG`) and the haze. Holthuijsen et al. 2012 (checked by search): whitecaps stop growing, streaks take over from about 25-30 m/s, and merge to a white-out near 40. Make the white-out a low veil, not the foam mask.
- **Cost:** a few lines. **Risk:** none for today's seas. **Verify:** a test that cover ≤ 0.33 for all U; a 45 m/s shot. **Confidence:** high.

### P1-5. Race water is not quite the drawn sea

- **Where:** `src/flight/watersurface.js:14` (`TAKE = [36, 12]`), `:67-85` (one patch, no chop, no depth cut); compare `sea.js:590`.
- **What:** measured against `seaSample` at two ocean stations: rms error 0.11-0.14 m, max 0.35-0.42 m, on a sea of 0.45 m rms. At a point where two patches blend, the error was 0.70 m rms on a 0.80 m sea (not a station).
- **Why it matters:** hulls ride above or through crests. The adopted spec moves the rogue crest onto the shared sea; the base height should move too.
- **Proposed fix:** race height = the shared contact function, using the P1-1 phasor cache (racers share `t`).
- **Cost:** small after P1-1; without it, too slow for a field of racers. **Risk:** AI times shift; re-run `water-race.test.mjs`. **Verify:** race h within 5 cm of `seaSample`. **Confidence:** high.

### P2-1. Shallow-water spectrum (TMA), and γ for old seas

- **Where:** `sea-fft.js:96-101, 209-216`. Depth changes only the wave speeds.
- **What:** TMA is JONSWAP times Kitaigorodskii's factor (Bouws et al. 1985; Horvath 2015 uses it). With ωh = ω√(h/g): φ = ωh²/2 up to 1, 1 - (2-ωh)²/2 up to 2, then 1 (*coefficients recalled; check the paper*). The grids are renormalized to Hs (`:193`), so Hs must also be scaled by the variance ratio, or φ only reshapes. Also γ is always 3.3; a fully developed sea is nearer γ = 1.
- **Buys:** shorter, lower seas over shelves and in large lakes. Barely visible at this scale. Do it with the spectrum bank, not alone.

### P2-2. Shore foam lines away from Damian

- **Where:** `gpu-sea-glsl.js:575-590` (lace foam under 2.6 m only); `sea.js:524-578` (breaking waves on Damian only).
- **What and fix:** draw one or two foam bands per pixel from the depth already there: phase = `k·s(depth) - ωt`, with `s` from Dean's profile inverted, faded by Hs. This is visual only, with no refraction solve. Real shoaling and refraction elsewhere should wait for the one-floor work.
- **Buys:** a readable coast, 1-2 pixel moving lines. **Risk:** crawl at distance; fade by footprint. Card only.

### P2-3. Small repeats in light wind

- **Where:** `sea-fft.js:179` (`LB` clamped 160-2,400 m, short grid `LB/7.93`).
- **What:** at U 4 m/s on Damian the grids are about 180 m and 23 m. The waves are small, so the repeat may not show; I did not check it in a shot. If it does, raise the minimum `LB` to about 400 m. It is free and changes physics, so it goes with `SEA_REV` 3. Don't add a third cascade or histogram-preserving blending (Heitz and Neyret 2018, *recalled*).

### P2-4. Caustics on the shallow floor

`gpu-under-glsl.js` has light shafts from `caustic()`, but geometry is only fogged. Multiply the hit color by the same function at the hit point, faded with depth. About five lines, and it reads well on a reef. The wave-aware surface from below is already in the Grok spec, section 4.

## Each technique: what it buys here, card cost, fit

| Technique | Today | At 320x180 | Card cost | Verdict |
|---|---|---|---|---|
| Tessendorf FFT | yes, on CPU | the base of the look | move: ~25 draws (est.) | P1-2 |
| Phillips / JONSWAP / TMA, spreading | JONSWAP + Mitsuyasu | Phillips would be a step back | none | TMA: P2-1 |
| Cascades against tiling | 2, ratio 7.93 | enough | a third +50% FFT | keep 2 |
| Gerstner far LOD | swell trains fade into roughness | nothing to add | per vertex | reject |
| Jacobian and persistent foam | yes | good | none | keep; P1-4 |
| Shoaling, refraction, breaking | Damian only | mostly foam lines | tiny | P2-2 |
| Planet scale: clipmap + sphere far pass | yes | right choice | none | keep; a projected grid (Johanson 2004, *recalled*) would swim |
| Snell window, fog, shafts | yes | good | none | P2-4 + Grok §4 |
| Subsurface approximation | crest glow toward sun (`gpu-sea-glsl.js:620`) | enough after palette | none | keep (Atlas GDC 2019's model is richer, *recalled*) |
| Glint filtering | Cox-Munk + slope variance in mips | the key technique, already in (Bruneton et al. 2010, *recalled*) | none | keep; anisotropy not worth it |
| Beaufort to spectrum | fetch law | fine | none | Grok §2-3; P1-4 |
| Methane and ethane | none | mirror lakes, slow waves | tiny | P1-3 |
| Buoyancy without readbacks | CPU wave sum | n/a | zero | P1-1, P1-5 (hull points after Kerner 2015, via the Grok spec) |

## Ranked shortlist

1. Early-out and phasor cache for sea contact (P1-1): cheapest, biggest gain.
2. Whitecap cap (P1-4): a few lines, before storm cells.
3. `liquidOf` with flat-mirror below the wind threshold (P1-3): with W4.
4. GPU FFT with quantized ω and vertex chop (P1-2): the biggest frame-time win.
5. Race height from the shared sea (P1-5).
6. Shore foam lines, floor caustics (P2-2, P2-4).
7. TMA and the minimum tile size, bundled into `SEA_REV` 3 (P2-1, P2-3).

## Sources

- Checked by search: [Hayes et al. 2013](https://lamb.caltech.edu/documents/19631/Hayes_et_al_2013.pdf) (Titan wave threshold); [Holthuijsen et al. 2012](https://data-ww3.ifremer.fr/BIB/Holthuijsen_etal_JGR2012.pdf) (foam in hurricanes); [Bouws et al. 1985](https://pure.mpg.de/pubman/item/item_2514801_2/component/file_3514893/Journal%20of%20Geophysical%20Research%20Oceans%20-%2020%20January%201985%20-%20Bouws%20-%20Similarity%20of%20the%20wind%20wave%20spectrum%20in%20finite%20depth.pdf) and [Horvath 2015](https://doi.org/10.1145/2791261.2791267) (TMA; equations not read); [three.js OceanShaders](https://sources.debian.org/src/three.js/111%2Bdfsg1-3/examples/jsm/shaders/OceanShaders.js) (fragment-shader Stockham FFT).

## Open questions for Claude or the owner

1. May `SEA_REV` 3 change today's wave shapes (quantized ω, minimum tile, TMA) all at once? Suggested: yes; nothing parked depends on the sea.
2. Should Nyxar's lakes be glass-flat most of the time (as observed on Titan), with waves only in weather? Suggested: yes.
