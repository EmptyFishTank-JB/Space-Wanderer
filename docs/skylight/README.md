# Sky light: ships, stations and models lit by the game's own sky

Image-based light from the procedural surroundings the game draws, with no photo skies. Card only: the processor keeps what it draws today. Setting: **SKY LIGHT** on the GRAPHICS screen,
`OFF` / `LOW` (the diffuse light) / `HIGH` (and the reflections). The LOW and MEDIUM presets take LOW, HIGH and ULTRA take HIGH, and a new player gets HIGH (it only shows on the GPU renderer).

## What it does

- **The surroundings go into a small cube map** (`src/flight/gpu-skylight.js`, 32 px faces, RGBA16F). It is redrawn 2 (LOW) or 4 (HIGH) times a second, and at once when they change
  (`skylight.js skyChanged`: a new set of worlds, the eye moved 5% of its distance to the nearest world, a world's light turned, the air come, gone or changed):
  - the **stars and the Milky Way band**: the sky's own point records (`gpu-sky.js staticSky`), each added into its texel as the light it carries (its 1X display value's linear light
    times a 1X pixel's solid angle, over the texel's). They go into a cube of their own once a system.
  - up to 8 **worlds' disks**, lit by the star (albedo x cos) and dark on the night side. The color is planetshine's (`planetshine.js albedoAt`: the world's map in cells, its air's tint).
    A world filling much of the sky takes the color right under the eye (the ocean under a low orbit). A world with air has a rim glow at its limb and haze toward its edge.
  - a world's **ring**: lit on its lit face, a quarter of the light through to the other face (planetshine's `RING`), dark in its world's shadow, hidden behind the world or over it.
  - **the air you are in** (render.js `skyFill`: a planet's or a giant's): drawSky's own gradient sums, with the stars dimmed by drawSky's factor.
  - **not the star**: its direct light is the hulls' own light, as before.
- **Diffuse**: the cube's 8 x 8 level is projected on the card into 9 spherical-harmonic coefficients per color (a 9 x 1 RGBA32F texture). The models' vertex shader turns a face's normal
  into the scene's frame and adds the irradiance as linear light, the same way planetshine's is added.
- **Reflections (HIGH)**: a second cube, 4 levels (32, 16, 8, 4 px), each the cube blurred over a cone (0, 0.2, 0.5, 1.0 rad) with 24 taps. A face reads the level for its roughness along
  the eye's ray reflected about its normal (per corner on smooth hulls), weighted by Schlick's Fresnel with the roughness cap, and adds it as linear light in the fragment shader.
  Roughness: hull paint 0.75, built (textured) hulls 0.6, station plating 0.7, glass 0.06. A `.glb`'s material carries its own roughness and metalness (`record.js writeGlbRecord`,
  texel 10: 1 + rough, metal), and a metal's reflectance is its color.
- **Deep space is dark on shadowed sides.** With sky light on, the flat ambient in space (`LIGHT.ambSpace` 0.14, the old stand-in for the sky) drops to `SKY.amb` 0.03 (rocks 0.02).
  Whatever else lights a shadowed side now comes from what is really there.
- **Planetshine stays consistent with it.** Planetshine keeps the diffuse light of the two worlds it picks (exact sphere lights, eclipses). Each disk carries the share planetshine
  already gives (its fade into the air included) in the cube's alpha, and the SH projection leaves that share out, so nothing is counted twice. The reflections see every disk.
  `tests/skylight.test.mjs` checks that a disk's light through the cube and SH matches `shineOf` within 8%, from 1.05 to 10 radii.
- **Where it is off**: in the hangar (instances with no planetshine), the cockpit (its own depth range), inside a station's drum (its own lamps), and for the diffuse in a giant's air,
  where the air already lights the hull pixel by pixel (its sky is that light). The reflections there show the haze.

## Cost

There are zero readbacks. The cube update is 6 + 1 + 24 small draws (32 x 32 at most), plus 6 point draws once per system. In the models' vertex shader it adds 9 texel fetches and one cube
sample per corner of a lit face. The programs are built in the card's warm-up (`onWarm(..., 'skylight')`), and a failure leaves the hulls lit as before. Their source is
`src/flight/gpu-skylight-glsl.js`: its loops go through `noUnroll` and it is held to the Direct3D budget (`tests/d3d-shader-budget.test.mjs`).

Frame times on SwiftShader (a software card, with the full test suite running at the same time, so shape only): Damian 1020 by day 154.7 ms OFF, 192.5 ms HIGH; the station approach 326.8 ms OFF,
297.9 ms HIGH (noise bigger than the effect). Not yet measured on the owner's RTX 3060 Ti: `node tools/skylight-shots.mjs --realgpu --time`.

## Shots

`node tools/skylight-shots.mjs [--only ...] [--realgpu] [--time]`: the same frozen state at OFF / LOW / HIGH; `<scene>-before.png`, `-low.png`, `-after.png`, `sheet.png`, `numbers.json`.
The scenes: deep space near the Sun (200,000 km off Mercury), low orbit over Damian 1020 by day and over its night side, inside Mavis 1102's air (30 km), the ice giant beside it, a station
approach over Earth, and Saturn with its rings. These were taken on SwiftShader.

## Rough edges

- The effect is subtle at 1X, as rough paint should be. It shows mostly on undersides over a bright world (a blue sheen over Damian 1020 and the ice giant) and in a giant's haze
  (the hull tinted pink and blue). Glass and a `.glb`'s polished metal show it most. Tuning `SKY.rough`, `SKY.amb` is the owner's call on the real card.
- The `saturn-rings` view frames Saturn more than its rings. A better camera for the rings is left to do.
- Nebulae and the constellation lines are not in the cube (faint). The air's forward dust glow (the aureole) is left out of it as well.
- The disks are flat-colored (the mean, and the color under the eye for big ones), not the world's map texel by texel.
