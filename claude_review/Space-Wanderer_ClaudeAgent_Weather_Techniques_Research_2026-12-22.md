# Weather and volumetric clouds: Claude agent review, 2026-12-22

- **Reviewer:** Claude agent (Sonnet)
- **Date:** 2026-12-22
- **Commit inspected:** 0687c912d98d96759ea39a6769062cb69f9959ea
- **Scope:** how to make clouds feel big and full enough to engulf a ship (valley fog, flying inside, breaking out the top), and weather on other worlds. Read: `weather.js`, `gpu-cloud3d.js`, `gpu-cloud3d-glsl.js`, `gpu-cloud3d-lib-glsl.js`, `gpu-cloud-wx-glsl.js`, `gpu-cloud-layers-glsl.js`, the call order in `render.js` / `render-post.js` / `gpu-sea-draw.js`, the Kelvaris/Nyxar plan. Left out: gas giants' air, oceans, bugs outside weather.
- **How it was checked:** reading, a few lines of arithmetic on the shader's own density formulas, and web searches. No screenshots, tests or frame times; nothing below was seen on a card. Line numbers are in `src/flight/` unless said.

## Summary

The layered model is sound and should stay. Three things stop it from engulfing anything: ground cloud is tied to a coarse terrain height and to the orbit cloud map, so it can't fill a valley; a cumulus is about ten times too thin to feel like murk; and ships, herds and cities drawn after the clouds are never gradually fogged. All three can be fixed with small changes, without temporal reprojection or a new renderer. After them, add bigger convective cells, near-eye wisps and a per-world deck table.

## Findings

### P0-1. No true ground fog or valley fog

- **Where:** `gpu-cloud-wx-glsl.js:80, 109-110, 128, 193, 242, 245`; `src/render/celestial.js:294` (the map is 384 x 192).
- **What:** (a) `zt` comes from the 384-wide world map, about 100 km a texel on an Earth-sized world. (b) Low cloud exists only where `g = h - zt > -40`, so a valley 500 m under that mean height holds none. (c) The fog-like stratus needs `mp > 0.01`, the baked orbit cloud map, so there is no radiation fog under a clear night sky, which is when real radiation and valley fog forms. (d) Its base follows `zt + 30 m`, so it drapes where it should pool.
- **Why it matters:** this is the owner's "cloud banks and fog in valleys". The v3 mountains now being built (relief in km) make (b) worse. The Kelvaris/Nyxar `fogPool` knob (plan section 4) needs the same thing.
- **Proposed fix:** a fog term beside the genera, not through them. Flat top `zF = zt + H` (H 50 to 400 m), no lower limit; the march is already clipped by the ground's depth, so peaks stick out and valleys fill by themselves with no fine heightmap. Cover from `hum`, night or dawn (`1 - heat`), calm and a ~30 km noise for banks, independent of `mp`. Integrate it analytically along the ray (exponential height fog, closed form per segment; recalled from Quilez's article, not checked), so there are no steps and no jitter noise at distance. Today's step is `t * 0.055` (`gpu-cloud-layers-glsl.js:150`), 550 m at 10 km, too coarse for a 100 m layer. Same form for sea (advection) fog and a marine layer with a hard flat top at the inversion.
- **Trade-offs:** `zt` interpolates toward nearby mountains, so fog near a coast can sit high; take the lower of `zt` at the eye's column and at the sample, or clamp over sea.
- **Card cost (estimate):** well under 0.5 ms at 160 x 90; one column lookup and a few exponentials a pixel.
- **Risk check:** retro look fine (smooth gradient, dithered). One frame, no readback. Determinism: seeded noise on the weather clock; put it behind a weather version. No input or processor-path change.
- **How to verify:** shots on a rocky v3 world at dawn from a ridge and from the valley floor: flat top, peaks clear of it; the same place at noon has none.
- **Confidence:** high on the cause, medium on the look.

### P0-2. Ships, herds and cities don't fade into cloud

- **Where:** `render.js:485-507` (clouds in `worlds()`, then `sceneOnCard`, then `cityOnCard`); `render-post.js:1108`; `gpu-cloud-layers-glsl.js:315-336`.
- **What:** the march fogs only what is in the frame when it runs (ground, sea). Later objects are depth-tested against the cloud's half-opaque distance: nearer ones are perfectly clear, farther ones vanish. The only exception is the veil, for pixels within 8 m, at most 60%, and only when a card cockpit is drawn. A chase-view ship is never engulfed. (Read from the code; not seen on screen.)
- **Why it matters:** this is "large enough to fully engulf a ship".
- **Proposed fix:** give the model, herd, city and plume shaders the two half-size cloud textures that already exist (premultiplied color, inverse half-opaque distance `dh`) and apply `col = mix(col, cloud.rgb / cloud.a, (1 - exp2(-dist / dh)) * 0.9)` where `cloud.a > 0.5`. Stop writing cloud depth where `dh` is under about 2 km, so objects fade and don't pop. Keep the cockpit veil as it is, and also run it without a cockpit.
- **Trade-offs:** an approximation (uniform murk out to `dh`). The player's ship should cap near 70% so it stays readable.
- **Card cost (estimate):** two texel fetches per model pixel; under 0.1 ms.
- **Risk check:** look fine; one frame, no readback; no save effect. The processor path is untouched.
- **How to verify:** chase view flown into a cumulus: the ship dims smoothly, and another ship 200 m ahead fades out.
- **Confidence:** high on the behavior, medium on the fix.

### P0-3. Inside a cumulus you can see about a kilometer

- **Where:** `gpu-cloud-wx-glsl.js:273-283`.
- **What:** from the formula, core extinction is 0.002 to 0.004 per m at covers 0.5 to 0.9, before the masks thin it further: visibility (3.9 / σ) 0.9 to 1.9 km. Stratus is about 180 m, stratocumulus 210 m. Real cumulus is near 0.04 per m, about 100 m (from LWC 0.25-0.3 g/m³ and a 10 µm drop radius; the radius is from memory). Cumulonimbus (about 490 m) and nimbostratus (600 m) are also thin for a whiteout.
- **Why it matters:** no murk, no breakout. It is the cheapest change on this list.
- **Proposed fix:** boost extinction near the eye only: `rho *= 1 + k * (1 - smoothstep(150, 900, tj))`, k per genus so that cumulus and Cb reach σ of about 0.03. The view from outside, the light and the ground shadows keep today's numbers. The step already shortens to `3/σ` and the ray exits at `T < 0.03`, so inside gets cheaper.
- **Trade-offs:** a cloud at 300 m looks a bit denser than the same cloud at 1 km; tune the range.
- **Card cost:** about zero.
- **Risk check:** visual only; no saves. Buffeting is separate.
- **How to verify:** the in-cumulus shot in `docs/worlds/clouds2/`, before and after; over the top, the sky returns within a second or two of flight.
- **Confidence:** high.

### P1-1. Make the clouds bigger

- **Where:** `gpu-cloud-wx-glsl.js:166, 273-276`; `sea-draw.js:234` (`CU_KM = 2.4`).
- **What:** cumulus cells are 2.4 km apart, so clouds are 1 to 2 km wide and mostly under 2 km tall. There is nothing between that and a cumulonimbus.
- **Proposed fix:** a congestus grid in the layered path only: `cbCells` at 7 to 8 km where `ins > 0.5`, top up to 4 to 5 km, joined by `max()` in `wxFine` so the shadows follow by themselves. Add a slow noise that clusters cells into streets and banks (the weather map's "coverage, type, height" idea from Schneider's talks). Keep the flat base at the lifting level: it is the strongest scale cue there is. The sheet and ball don't get the new grid; check the handoff.
- **Card cost (estimate):** one 9-cell search on unstable columns plus more filled samples; 0.3 to 1 ms.
- **Risk check:** moves where clouds are: weather version. No processor work.
- **How to verify:** coordinate with the running scale-check shots; put a ship and a mountain in frame.
- **Confidence:** medium.

### P1-2. Nothing to see while flying through

- **Where:** `gpu-cloud-wx-glsl.js:278-282`; `gpu-cloud-layers-glsl.js:129`.
- **What:** the smallest cumulus billow is 130 m, so inside is flat gray with no sense of speed. The march jitter is a sine hash, fixed to the screen.
- **Proposed fix:** within 600 m, multiply density by two octaves of 25 to 80 m noise drifting with the wind (Schneider's detail erosion, applied near the eye only; Nubis3's near-camera detail is the same aim, recalled, not checked). Lower the minimum step from 28 m to 20 m there. Replace the hash with interleaved gradient noise (Jimenez) or the frame's own Bayer pattern so the grain agrees with the dither.
- **Card cost (estimate):** 0.1 to 0.4 ms, only when inside.
- **Risk check:** can shimmer at 160 x 90; amplitude under 0.5 and test at speed.
- **How to verify:** 14-frame sequence as in `docs/worlds/clouds2/`, frame differences and by eye.
- **Confidence:** medium.

### P1-3. City weather and cloud weather disagree

- **Where:** `src/city/conditions.js:80` (`skyAt`), `weather.js:84` (`skyOfFront`).
- **What:** `skyAt` is called only by tests. A city's fog, rain, storm or snow front changes the city's shading, not the clouds overhead. (Checked by grep.)
- **Proposed fix:** near a port, pass the front as an override of `sys`, `hum` and the fog cover (four floats), blended by distance, and use the same fog function as P0-1 for the city's `wxApply`. This also makes "unified stage 4: weather on the ground" read one field.
- **Card cost:** none. **Risk:** weather version. **Verify:** a fog front shows a deck from outside the city. **Confidence:** medium.

### P1-4. Snow, blizzard and dust as visibility in meters

- **What:** outside cities and Blackwater there is no precipitation. The plan's pass (reuse `gpu-city-wx.js`, driven by `rainOfMix`) is right; give it an input in meters. `σ = 3.9 / V`, fed to P0-1's analytic fog and P0-2's object fog, plus near streaks. NWS blizzard: 35 mph wind and 1/4 mile (400 m) or less for 3 hours or more; whiteout down to 50 m is a short gust peak. Rain: V 2 to 10 km; drizzle and mist 1 to 5 km (from memory).
- **Card cost (estimate):** 0.2 ms. **Risk:** HUD must warn; controller flight needs instruments in whiteout. **Verify:** a marker at V meters is just visible. **Confidence:** high. One owner: weather on the ground or W1, not both.

### P1-5. Other worlds need a deck table, not new genera

- **Where:** `gpu-cloud-layers-glsl.js:21` (`WL_ZMAX` = 14 km), `gpu-cloud-wx-glsl.js:128-132`.
- **What:** all heights are Earth's. Ice only boosts cirrus.
- **Proposed fix:** per world, up to three rows (base, thickness, σ, color, genus shape, weight) plus `zmax`, in the `CLV` slots; this carries the plan's `genusScale`.

| World | Decks and air | Source |
|---|---|---|
| Titan-like, Nyxar | methane ice cloud 25-30 km; liquid cloud with weak drizzle 15-25 km; orange haze above. Game: low methane fog is drama | search: ESA / Nature 2006 |
| Venus | lower 47.5-50.5, middle 50.5-56.5, upper 56.5-70 km; total optical depth about 37; uses the stratus shape three times | search |
| Mars | dust, not cloud: haze optical depth up to about 5 global, 10 local (2018); a brown-tan fog term with slow banks, thin high ice cirrus | search; dust devils and km visibility from memory |
| Icy, Kelvaris | snow nimbostratus, cirrostratus halo, ice fog on leads (P0-1), blizzard (P1-4); aurora curtains green about 100-150 km, red above | plan; aurora heights from memory |

- **Card cost:** a table costs nothing; aurora is its own pass (0.2 ms, estimate). **Risk:** `totalDeck` turns a map over half cloud into one rain deck; the table should set that explicitly. **Verify:** Venus entry crosses three decks. **Confidence:** medium.

### P2-1. Light

Already good: a light march, three-term multiple scattering (the octave idea of Wrenninge et al.), forward lobe, silver lining, halo, sun reddening. Missing: the Beer-Powder term (Schneider 2015, recalled: `2 exp(-d) (1 - exp(-2d))`), which darkens creases on sunlit faces and reads as fullness after palette quantization. About free; blend at half and only looking away from the sun. God rays: the existing shaft pass could take the half-size cloud alpha as its mask (how it reads clouds today: not checked).

### P2-2. Fronts, orography, convection

The front sequence, LCL, lee lens and windward lift already exist and follow real rules (125 m per °C of dew-point spread). Cheap additions: a cap cloud that hugs a peak (needs a finer height than the 384 map; wait for terrain's `geology.js` to offer a coarse peak list), and afternoon growth (scale P1-1's tops by local hour, already in `heat`).

## Techniques judged at 320 x 180

| Technique | Verdict |
|---|---|
| Weather map for coverage, type, height (Schneider; Frostbite) | have it, procedural; add clustering (P1-1) |
| Height gradients, Perlin-Worley base, Worley erosion | have equivalents (profiles, `wxWor`, `wxBil`); only near-eye detail is missing. 3D noise textures could cut cost later, unmeasured |
| Low-res march and depth-aware upsample | have it (half size); quarter size would smear 80 x 45 |
| Temporal reprojection | skip: already rejected (`docs/DECISIONS.md:165`); ghosting on fast turns, and its gain is small at 14,400 rays |
| Froxel volume fog (Wronski; Frostbite) | skip: WebGL2 has no compute; analytic fog does the job |
| Voxel / SDF clouds (Nubis3) | skip: authored data and memory, against seeded worlds |
| Sky model (Hillaire 2020) | separate job; not needed for scale |
| Lightning inside Cb | have it |

## Ranked shortlist (cheapest first for sense of scale)

1. P0-3 near-eye extinction: a few lines.
2. P0-2 object fog from the existing textures.
3. P0-1 analytic fog with a flat top: the biggest new picture.
4. P1-1 congestus and clustering.
5. P1-2 near wisps. Then P1-4, P1-5, P1-3, P2.

Do 1 to 3 before judging scale. First, record the cloud pass's own milliseconds on the 3060 Ti: the only figures are SwiftShader ratios (`docs/worlds/clouds2/README.md:22-29`), so every cost above is an estimate.

## Sources

- Schneider and Vos, [Real-time Volumetric Cloudscapes of Horizon Zero Dawn (2015)](https://advances.realtimerendering.com/s2015/The%20Real-time%20Volumetric%20Cloudscapes%20of%20Horizon%20-%20Zero%20Dawn%20-%20ARTR.pdf); [Nubis (2017)](https://advances.realtimerendering.com/s2017/Nubis%20-%20Authoring%20Realtime%20Volumetric%20Cloudscapes%20with%20the%20Decima%20Engine%20-%20Final%20.pdf); [Nubis Evolved (2022)](https://advances.realtimerendering.com/s2022/SIGGRAPH2022-Advances-NubisEvolved-NoVideos.pdf); [Nubis3 (2023)](https://advances.realtimerendering.com/s2023/Nubis%20Cubed%20(Advances%202023).pdf)
- Hillaire, [Frostbite sky and clouds (2016)](https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/s2016_pbs_frostbite_sky_clouds.pdf); [sky and atmosphere (2020)](https://diglib.eg.org/handle/10.1111/cgf14050)
- Wrenninge et al., [Oz: the great and volumetric](https://fpsunflower.github.io/ckulla/data/oz_volumes.pdf); Wronski, [volumetric fog (2014)](https://www.advances.realtimerendering.com/s2014/wronski/bwronski_volumetric_fog_siggraph2014.pdf)
- [NWS blizzard definition](https://www.weather.gov/dtx/winter_defs); [LCL](https://en.wikipedia.org/wiki/Lifted_condensation_level); [Met Office fog](https://weather.metoffice.gov.uk/learn-about/weather/types-of-weather/fog); [ESA Titan drizzle](https://sci.esa.int/web/cassini-huygens/-/39743-methane-drizzle-on-titan); [Mars 2018 storm](https://en.wikipedia.org/wiki/2018_Mars_global_dust_storm); [Venus clouds](https://arxiv.org/pdf/1804.05889)

These were located by web search and their summaries only. The full talks and papers could not be opened (`advances.realtimerendering.com` and `arxiv.org` don't resolve from this session), so every statement about a talk's method is from memory.

## Things checked and found fine

One half-size march with depth-aware upsample, empty-space skipping and early exit; shadows on ground and sea from the same density; no readbacks in the cloud path as read.

## Open questions for Claude or the owner

1. How thick should murk be in play: real (about 100 m) or gentler? Default picked: 130 m in cumulus, 80 m in Cb.
2. Should weather only be seen, or also matter to flight (icing, whiteout, turbulence in Cb)? Default: visuals and HUD warnings only.
3. Should Venus-like worlds keep real 47-70 km decks, or be compressed for play? Default: real.
