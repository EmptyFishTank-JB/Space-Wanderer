# Weather code review: Claude agent review, 2026-12-22

- **Reviewer:** Claude agent (Sonnet)
- **Date:** 2026-12-22
- **Commit inspected:** 0687c912d98d96759ea39a6769062cb69f9959ea
- **Scope:** `weather.js`, `gpu-cloud3d*.js`, `gpu-cloud-wx-glsl.js`, `gpu-cloud-layers-glsl.js`, `gpu-clouds.js`, `gpu-storm.js`, `lightning.js`, `city/conditions.js`, their callers in `gpu-sea-draw.js` and `render-post.js`. `atmosphere.js` was read; `haze.js` (a giant's air) was **not** reviewed in depth. Cloud screenshots belong to another agent.
- **How it was checked:** reading, plus small Node calculations (float32 mission time, `flashOf`, `lclOf`, march reach). No test run (docs only). **Nothing was rendered or timed**, so visual effects below are inferred from the code.

## Summary

The mission time reaches the card as float32 at about 958,000,000 s, where one step is 64 s. Card lightning and the storm's rain therefore freeze and jump. All clouds also jump once per game day, and they drift at about 160 m/s. The layered march can put cloud in front of what hides it, runs out of steps in rain and haze, and moves low-cloud bases in blocks. The lifting level formula itself is not too low against real physics; the low look comes from other places. Per-world weather needs new block slots, a noise seed and a real fog path.

## Findings

### P0-1. Mission time is float32 on the card: 64 s steps
- **Where:** `gpu-cloud3d.js:163-164` (`put(SH.CCOL, …, F.mt)`), `gpu-sea.js:312,314`, read at `gpu-cloud-layers-glsl.js:222` (`wxFlash(…, uS[SH_CCOL].w)`), `gpu-cloud-wx-glsl.js:417-419`, `gpu-sea-glsl.js:875,861` (rain curtains), `:409,412` (foam).
- **What:** a career starts at `baseSecondsFor(year 31, day 139)` = 958,022,640 s (`sim/clock.js:27`, `data/config.json:6`); `Math.fround` there steps by 64 s.
- **Why it matters:** `flashOf` with the time rounded this way stays lit for up to **64 s** at a time (0.3 s with small times), so a tower can glow steadily, then go dark. Storm rain (`mt * 9 m/s`) stands still and then jumps 576 m. Foam lace steps in the same way (**feed the ocean reviewer**; also check any other shader use of `CCOL.w` or `FLG.w`).
- **Proposed fix:** send wrapped times computed in float64. Simplest: one helper `cardT = mt % 3600` for `CCOL.w` and `FLG.w`. Cost: a few lines.
- **Trade-offs:** one pattern jump per hour; give rain its own exact period (256 noise cells × 360 m / 9 m/s = 10240 s) if it shows.
- **Risk check:** no saves or seeds affected; no readbacks; the processor path is untouched.
- **How to verify:** a test that the packed time resolves 0.05 s at mt = 958e6; two frames 1 s apart move the rain.
- **Confidence:** high (arithmetic confirmed; not seen on screen).

### P1-1. All clouds jump once per game day, and move far too fast
- **Where:** `world3d.js:243` (spin wraps at 2π), `render-post.js:657,688`, `render.js:1281` (`cloudOff = spin*0.35/2π*384`), `gpu-cloud3d.js:97` (drifts), `gpu-cloud-wx-glsl.js:94` (`tw = OFF*0.02`).
- **What:** at the spin wrap the offset drops from 134.4 texels to 0 (126° of longitude). The weather noise's time term and the four layer drifts jump with it. Separately, 0.35 turns of map per day on an Earth-sized world is **about 163 m/s** at the equator (high level ×2.2, about 360 m/s). `windOf` is never used for the drift.
- **Why it matters:** the whole sky changes in one frame; cumulus at 1 km races overhead.
- **Proposed fix:** compute unwrapped turns in float64, `T = (spin0/2π + mt/period) * k`, and send `frac(T)` for the map (384 texels is one period) and `frac(T*level)` per level. Send the weather's time term separately, wrapped at a long period. Make `k` small (0.03 gives about 14 m/s).
- **Trade-offs:** the weather's evolution is tied to the same number; keep its rate where it is.
- **Risk check:** deterministic from `mt`. The sky at a given time changes once (weather is not saved). The ball and processor read the same `cloudOff`, so change all three sites together.
- **How to verify:** a test that the offset and CLV4 are continuous across a period boundary.
- **Confidence:** high.

### P1-2. The march samples past the surface that hides it, and is grainy in fog
- **Where:** `gpu-cloud-layers-glsl.js:178,186-187,216`.
- **What:** `t += jit*40`, then the sample is at `tj = t + jit*dsLast`. `tj` is never limited to `segEnd`, so it can be up to one step behind a ridge or hull (hundreds of meters at 10 km). Inside cloud, the first 0 to 70 m is skipped by a random amount; a surface 20 m away gets **no** fog on about half the pixels.
- **Why it matters:** cloud bleeding over ridges; speckled cockpit-near and ground-near fog. The fixed screen-space jitter at 160×90 also reads as grain that stays put while the view moves.
- **Proposed fix:** start at `t = s0`; step `[t, t+ds]` with `ds = min(ds, segEnd - t)`; sample at `t + jit*ds`; weigh by that `ds`. Cost: small shader edit.
- **Risk check:** changes the cloud look slightly; card only.
- **How to verify:** a shot inside stratus beside the Beetle, and a ridge 10 km away against a deck.
- **Confidence:** high for the code, medium for how strongly it shows.

### P1-3. The step budget ends inside rain and thin cloud
- **Where:** `gpu-cloud-layers-glsl.js:137,179-181,209-216`; rain densities `gpu-cloud-wx-glsl.js:305,318`.
- **What:** any sample with density over 2e-5 costs a step. The cap is `steps*1.5` (60 on HIGH, **18 on LOW**). Rain (0.0005 to 0.0011 /m) is over the threshold but far from opaque, so near the eye (28 m steps) a ray stops after **about 4.8 km on HIGH and 0.5 km on LOW**, and everything farther is dropped with a hard edge.
- **Why it matters:** under rain, distant cloud and most of the rain's own gray vanish; LOW differs from HIGH in content, not just noise. This would also break blizzards (W7).
- **Proposed fix:** make the step grow with what is left of the budget when the cloud is thin, e.g. `ds = max(ds, min(0.05/d.x, (segEnd - t)/max(1, cap - nf)))`; or count a step by its optical depth.
- **Trade-offs:** coarser far rain. Same sample count, so no frame cost.
- **How to verify:** `uDbg 1` under nimbostratus, looking at the horizon, LOW and HIGH.
- **Confidence:** high (arithmetic), unmeasured visually.

### P1-4. Low-cloud bases and covers move in blocks
- **Where:** `gpu-cloud-layers-glsl.js:191` (`wxBroad` reused within 6.7 km, 12.6 km after empty space; the header says 3.5 km), `gpu-cloud-wx-glsl.js:80,192,246,255,274`.
- **What:** `w.zt` (terrain height) and every genus cover come from the cache point, not the sample. The cache point depends on the ray and the camera.
- **Why it matters:** over a slope the base is flat and then steps; neighboring pixels and moving frames disagree.
- **Proposed fix:** fetch only the height per low-level sample (one bilinear `uAux` alpha read, 4 texel fetches) and keep the rest cached; interpolate covers between the last two cache points if steps still show.
- **Trade-offs:** a few texel fetches per low sample; time it on the 3060 Ti.
- **How to verify:** shots flying along a mountain slope; `uDbg 3`.
- **Confidence:** medium-high.

### P1-5. Why low clouds look close to the ground (owner's note)
The formula is **not** the cause. Against the usual rule, about 125 m per °C of spread, or about 25 m × (100 − RH%) (Lawrence 2005; recalled, not re-checked), `lclOf` is at or above it:

| humidity | model, night | model, noon | rule of thumb |
|---|---|---|---|
| 0.5 | 1306 m | 1831 m | 1250 m |
| 0.7 | 794 m | 1249 m | 750 m |
| 0.9 | 380 m | 765 m | 250 m |

(Humidity here is the model's own 0..1, only roughly relative humidity.) What does sit low:
- stratus at `g - zSt` = **30 to 460 m over the map's terrain** (`gpu-cloud-wx-glsl.js:110,246`), including over sea and coasts;
- the city's cloud base, **90 to 320 m** in rain, fog and storm (`city/conditions.js:152`);
- the map terrain under the clouds is about 100 km a texel, so the mesh's hills can stand in a base that is correct over the map (`gpu-cloud-wx-glsl.js:56-67`; already in `docs/TODO.md`).

- **Proposed fix:** (a) marine stratus: a flat **top over sea level** (about 600 to 1000 m) where the sea share is high, with the base `top - th`; radiation fog over land stays on the ground; (b) a game floor of about 600 m over ground for cumulus and stratocumulus unless it is raining; (c) city rain base 600 m, fog unchanged; (d) **terrain stage 1:** give the weather a height field that sees the new ranges (the fine map), or mountains will poke through bases.
- **Cost:** (a) to (c) small; (d) medium.
- **Risk check:** a weather look change, not saved; put it behind the per-world knob so defaults are explicit.
- **How to verify:** the scale-check agent's shots before and after.
- **Confidence:** high on the numbers, medium that these are what the owner saw.

### P1-6. What blocks per-world weather (W3, W7)
- **Where and what:**
  - `WX` is compiled into the shader as constants (`gpu-cloud-wx-glsl.js:13-18,108-132`); no genus weight, humidity bias or base per body. The block has one free float (`CLV2.w`, `gpu-cloud3d.js:98,175`).
  - The weather noise has **no world seed** (`gpu-cloud-wx-glsl.js:96-97,122,174,208`; fixed salts 51, 71, 91, 811), against `weather.js:4`'s "per world, seeded". Two worlds of one radius share their systems.
  - "Dry ground" and "ice" come from the face's color (`:90-91`): an amber Nyxar reads as desert and loses its humidity and fog.
  - Haze visibility is clamped to **at least 15 km** (`sea-draw.js:626`), and the ground's aerial term is only set for worlds with seas (`render-post.js:935`). There is no height fog. So neither a 50 to 200 m blizzard nor canyon fog can be done by haze.
  - Ground rain and snow exist only in cities and Blackwater.
- **Proposed fix (W3):** `body.weather = { seed, genus: [10], humBias, baseScale, wind, fogPool: { top, fall, density, color } }`, default identity, packed into new `CLV5..7`. Read it in `wxBroad` and in `genusMix`. `fogPool` is its own analytic term (exponential under `top`, integrated along the ray, depth-read) in the upsample or aerial pass, not the march, so it costs a few instructions a pixel and uses no steps. Fix P1-3 before blizzards.
- **Risk check:** defaults must give the same pixels for Mavis, Tamsin and Earth; seed 0 = today's noise.
- **How to verify:** a JS/GLSL packing test; a parity shot with defaults.
- **Confidence:** high.

### P1-7. The city's rain and the sky over it are unrelated
- **Where:** `city/conditions.js:80` (`skyAt`), `weather.js:80` (`skyOfFront`); `skyAt` has no caller outside tests. Lightning has three schedules (`conditions.js:126-143` city, `gpu-storm.js:52` Blackwater, `gpu-cloud-wx-glsl.js:417` card towers, the last with no thunder).
- **What:** the city rains from its own front clock; the card draws its own field. `weather.js:64` and `:88` ("the city's rain and the volume's rain shafts both read this rule") describe something that is not wired. Comments say the card's flash and the thunder match; they do not.
- **Why it matters:** rain can fall from a clear sky.
- **Proposed fix:** while the eye is near a city, send its front `{kind, k}` to `wxBroad` as a local override of `sys`, cumulonimbus and stratus (blend by distance). One direction only: city to card, so no readback.
- **How to verify:** shot of a rain front from the street with a nimbostratus over it.
- **Confidence:** high that it is not wired.

### P2-1. The anvil's downwind overhang is skipped
`gpu-cloud-layers-glsl.js:197` skips a sample when this column has no cover, but the anvil comes from cells **upwind** (`wxAnvil`). Add `&& !(w.cCb > 0.02 && h - w.zt > w.tropo - w.zt - WX_ANV*1.2)`. Small; verify with a side view of a tower. Confidence: high.

### P2-2. Cumulus cells have a seam at every map row
The x place is `(f.x+OFF)*KMT*cosLat(j)` with integer row `j` (`gpu-cloud-wx-glsl.js:156-157`; same rule in `sea-draw.js:293` and `gpu-ocean-glsl.js:209-210`). At mid latitudes one row changes x by hundreds of km, so the cell pattern breaks on straight east-west lines about every 100 km; it also breaks where `f.x+OFF` crosses the map's edge. Use the point on the sphere for cell space (as the genera do). Changes where cumulus stand, on card and processor; card only is acceptable. Confidence: medium (not seen).

### P2-3. The orbit sheet and the volume are two different skies
The fade from 300 km (`gpu-cloud3d.js:77-79`) is from the sheet (map + cumulus + storm, at 2 km) to ten genera driven by their own noise, so systems, cirrus and towers appear only during the descent. The "seen from above it is the sheet" promise (`gpu-cloud3d.js:5-9`) holds for the old deck only. Fix later: add the genus covers' optical depth to the ball's cloud term. Cost: medium.

### P2-4. Design debt: two cloud systems and unused JS rules
The old deck (`SEA_FS_CLOUD3D`, `CL3` column model, `sunTau`, `gpu-clouds.js`) remains as the fallback. `genusMix` does not match the card (thick air, cumulonimbus, the stratus humidity gate), and `flashOf`, `windOf` and `dominantOf` have no game caller. Cumulus and storm thicknesses are typed again in GLSL (`gpu-cloud-wx-glsl.js:274,288`). The layer test checks shader strings, not numbers. Don't add W3 knobs to the old deck; move the shared numbers into `WX`.

## Things checked and found fine
- No readbacks in a game frame: the only `readPixels` are `debugShadow` and `debugWeather` (`gpu-sea-draw.js:489,562`).
- Camera inside the shell is handled (`s0 = max(a0, 0)`, two segments); a dense cloud shortens its step and exits early.
- `lclOf` in JS and GLSL is the same formula with the same constants.
- Card and map alpha height use one code (`heightCodeM`).
- `lightning.js` and city bolts are pure and seeded, in float64.
- Cost: not measured. Watch the ground-shade pass (49×28 nodes × 7 `wxBroad` + `wxDens`, about 9,600 a frame).

## Open questions for Claude or the owner
1. How fast should clouds drift: real winds (about 10 to 30 m/s, suggested), or faster so the sky visibly changes?
2. Is a 600 m floor for fair-weather cumulus right for the look, or should very wet days keep clouds at a few hundred meters?
3. Should a city's front override the sky over it (suggested), or should the city read its rain from the world's field?
