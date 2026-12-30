# The oceans, reworked (2026-12-30)

The owner's ask (the TODO's "The oceans, reworked toward Codex's"): today's sea read as a blur of moving blue haze and the water could hardly be seen.
Codex's ocean (`proposals/damian-helm/`, `proposals/ocean-world/`) is the look to start from: the sea plainly visible, its wave textures over a wide
stretch, in the game's 320 x 180 pixel look, with far less haze, keeping our waves glowing where the star shines through their crests. Then the rain
and the storm sky, then under the water, then pack 1's leftovers.

Everything here is the **card's** (the processor's picture is unchanged: new visual work is card-only). Built and measured on **SwiftShader**: the
pictures are what the card's shaders draw, but the frame times are an emulator's, not the RTX 3060 Ti's. The owner's check is in `docs/TODO.md`
("The oceans rework on the card").

    node tools/ocean-pack-shots.mjs rework [--only calmDay,under80,cross] [--notimes] [--realgpu] [--q "&param=value"]

writes every view into this folder (`before/` holds main `c58afb1f`'s pictures of the same views, made with the same harness copied into a checkout of it),
prints each frame's syncs, readbacks, the weather at the eye and, under the water, the depth, then the frame time, and ends with the floating check.

## The views

| file | what | judge |
|---|---|---|
| `calmDay.png` | Earth, 6 m over open water, the star 40° up, clear | the wave trains near and far, the sky in the water, the crisp horizon |
| `calmHigh.png` | the same sea from 120 m, 20° down | the long trains over a wide stretch |
| `windDay.png` | Earth's sea day as the world has it (overcast, snow 0.49) | the snow as fine dashes, not blobs; the haze in murk |
| `sunset.png` | the star 4° up, looking at it | the glitter's path broken into points |
| `moonNight.png` | Earth at night near the full Moon | the Moon's glitter on a black sea |
| `stormSea.png`, `stormAir.png` | Blackwater from 6 m and from 900 m | no hard light shaft, no stair-stepped band over the horizon; the storm sea dark, steep, the star's glint hidden |
| `coastReef.png`, `coastBeach.png` | Damian's reef, Earth's beach | the waves and glitter over the shallows |
| `damianRings.png`, `damianNight.png` | Damian 1020 toward Mavis 1102 by day and by night | Mavis's light glittering on Damian's night sea (by day its clouds hide it: see below) |
| `float.png` | a Courser floating on Earth's sea | zero readbacks (it had one every frame) |
| `underwater.png` | 4 m under, looking 35° up | Snell's window, the surface from below |
| `under2.png`, `under20.png` | 2 and 20 m under over Damian's reef | the light by depth, the floor, shafts, particles |
| `under80.png`, `under200.png` | 80 and 200 m under in Earth's ocean, a Courser ahead, two headlamps | what is left of the daylight, the lamps' beams and their light on the hull |
| `cross.png` | the eye at +0.6, +0.15, 0, −0.15, −0.6 m from the waves | the waterline along the waves, the meniscus, the view from just under |

## Against Codex's look

What Codex's coast shader does, and what the card's sea now does:

- **The sky in the water by a strong Fresnel.** Codex mixes the sky in by 0.08 + 0.68 (1 − cos)³; ours rose from Schlick's 2%, flat to 60°, so at the
  angles the sea is mostly seen at a wave's face and back reflected the same. The card now takes Codex's curve (5% to 67%), never under the physical one.
  At 40° the same slope now changes the reflection three times as much (tested).
- **Visible wave trains.** Codex's trains are big (2.7 m at 196 m: slopes near 0.1 each, 0.2 to 0.3 summed) and its color is multiplied by a 2 to 4 m
  grain and by the normal. Earth's real calm sea drawn at 320 x 180 shows a small part of its slope (the rest is under the pixel), so the card's light
  takes the drawn slopes 3.2 times (to about 7 times where a pixel spans 2 m), lights the water's body more on the faces turned to the star and on the
  crests (height by up to ±40%), and adds a two-octave grain. **The light only:** the mesh, the flight, floating and the HUD keep the real sea. In
  `calmDay` the contrast along a row of the sea went from 3 to 5 levels to 12 to 15.
- **Teal over the navy.** Water's deep color is (7, 30, 84); the body now has the crests' teal in it by the star's light (Codex's water runs from
  (5, 56, 87) to (14, 166, 145) over shallows). It stays bluer than Codex's: the game's own palette.
- **Glitter, not a blob.** Codex's sun is one sharp highlight (pow 96) on its wave normals. Ours was the rough sea's smooth lobe (correct on average,
  a blur at 320 x 180). The card now draws the glint from facets about a pixel across, world-anchored, each tilted by a normal draw from the slopes the
  pixel can't show: many bright points whose spread is the rough sea's (their mean equals the smooth lobe: tested).
- **Less haze.** Codex fogs by 1 − exp(−d / 5.9 km) against the sky; ours had the processor's 20 km visibility, so the horizon from 6 m was 82% haze.
  The card's sea now takes 60 km on a clear day, the processor's 20 km in overcast, rain or snow, 2.5 times that over Blackwater's water.
- **Kept from ours:** the emerald light through crests toward the star, the whitecaps from the FFT's Jacobian, the wind's streaks and spume, the
  shallows' floor and surf, the cloud reflections and shadows, Cox-Munk roughness, the FFT on the card.
- **Not taken:** Codex's shallow-water ray march of a heightfield (the card's mesh already has the waves), its ad-hoc normal-tilt lighting (ours is
  by the star), its storm and rain (ours are below).

## The storm and the rain

- **The "light shaft" was sky between two towers.** The towers were the storm's footprint stood straight up, so a gap read as a hard-sided column of light.
  Their walls now move with the height (a threshold varied by noise), the base is ragged and the edges fade by how thick the cloud is.
- **The blocky band over the horizon was undersampling.** The march's steps grew to 7.5% of the distance (1.5 km at 20 km), so the rain curtains under the base
  and the towers' bottoms aliased into stair-stepped smudges. Steps are now 4.5%, the curtains' noise is taken at its mean where a step spans its cells, and the
  march starts at a fixed jitter. It was not the clouds' half-size pass: with it off (`--q "&cloudlayers=0"`) the band stayed.
- **The storm sea:** under Blackwater's reach the star's light and glint are hidden (80% at its middle), the slopes' gain is up by half (steeper), the gale
  tears spray off the high water (from 15 m/s, all of it by 25), and the haze closes in. The near and far sea take the reach alike (no seam).
- **The rain's "blobs" were snow.** The sea day's weather is snow (0.49). A flake near the eye was drawn as a soft disc up to 20 pixels across; it is now
  held to 1.3 pixels, fainter when big, its motion's dash to 5 pixels. Rain was already a one-pixel streak whose length is the drop's motion over the
  exposure (by its distance and its speed against the eye's), at least 3.5 pixels; `gpu-precip.js spriteOf` is the twin the tests hold.

## Under the water: the interface (for the underwater navigation, `claude/wip-underwater-nav`)

The pass is drawn by the frame whenever the eye is under the waves (or its lens dome touches them) of the nearest world with seas, with `o.post.gpu`,
`o.post.sea` and `o.post.seabed` set (the game sets them on the card; the seabed is the near ground's mesh continued under the water). Nothing else is
needed to see it. What a vehicle adds:

```js
import { underwaterView } from './src/flight/gpu-under.js';
// body: the world (scene body with seas), eyeB: the place in the body's own frame (km, body-fixed), mt: the mission's time
const U = underwaterView(body, eyeB, mt, { floorM, pal });  // pure, one seaSample: cheap enough every frame
// U = null (no sea) or { under, depthM (m under the waves now; negative over them), surfaceM (the waves' height over the mean sea), meanDepthM,
//      floorM, light: [r, g, b] (the share of the surface daylight left at that depth), dark (past the black depth: lamps only), blackDepthM,
//      visibilityM (about 4 / the green beam attenuation), color: [r, g, b] 0..255 (the water's own color there) }

// the frame's options, for the craft's lamps (up to two; world frame):
o.underLamps = [{ p: [x, y, z] /* km from the eye */, d: [x, y, z] /* unit, the beam's way */, range: 70 /* m */, cone: 0.42 /* rad, half angle */, color: [1, 0.96, 0.88], k: 1.6 }];
o.post.underParticles = 1; // 0 to hide the marine snow (default 1)
```

- **The waterline** is the waves where they are now (`seaSample`), for the camera (the pass splits the frame along the waves at a lens dome of 18 cm), the
  rain (none falls under the waves) and `underwaterView` (the HUD's depth). A craft's own contact and buoyancy are the navigation's.
- **The light by depth:** each channel by exp(−Kd z) (red gone in a few meters, blue last), nothing past `blackDepthM` (about 495 m in Earth's open sea,
  less in murky water): what stands in the water (a hull, the seabed) is lit by that, not as in air; the water between is fogged by the beam attenuation.
- **The lamps** light what they reach (by cone, distance and the water's loss both ways: a white lamp goes blue-green with range) and show as beams
  (8 steps of single scattering along each ray). Past the black depth they are the only light.
- **Particles:** points on the world's own 1.25 m lattice (they stand still in the water and stream past as you move), lit by the depth's light and the lamps.
- **The surface from below:** the sea's 16 biggest waves round the eye with total internal reflection outside Snell's window, the sky and the star
  refracted through it, caustics on what the light reaches, shafts from the surface.

## Numbers (SwiftShader, 1X, this machine)

| view | before ms | after ms | syncs / readbacks after |
|---|---|---|---|
| `calmDay` | 825 | 818.5 | [] / 0 |
| `calmHigh` | 768.4 | 773.4 | [] / 0 |
| `underwater` | 1041.4 | 1013.2 | [] / 0 |
| `windDay` | 926.8 | 890.4 | [] / 0 |
| `sunset` | 865.8 | 867.1 | [] / 0 |
| `moonNight` | 966 | 876 (1284 before the moon glitter was gated to its lobe) | [] / 0 |
| `stormSea` | 916.4 | 998.2 | [] / 0 |
| `stormAir` | 682.3 | 725.2 | [] / 0 |
| `coastReef` | 519 | 544.3 | [] / 0 |
| `coastBeach` | 764.1 | 779.9 | [] / 0 |
| `damianRings` | 764.4 | 760.8 | [] / 0 |
| `damianNight` | 956 | 956.6 | [] / 0 |
| `under2` | 666.7 | 661.5 | [] / 0 |
| `under20` | 581.4 | 579 | [] / 0 |
| `under80` | 859 | 872.7 | [] / 0 |
| `under200` | 791.1 | 785.4 | [] / 0 |
| `cross1` | 774.8 | 792.9 | [] / 0 |
| `cross2` | 779.5 | 785.3 | [] / 0 |
| `cross3` | 770.5 | 784.2 | [] / 0 |
| `cross4` | 843.3 | 849.5 | [] / 0 |
| `cross5` | 874.3 | 896.5 | [] / 0 |

The frame time is the whole flight frame emulated on the processor; the sea's own work is a small part of it, so before and after are within the
emulator's noise. The owner's RTX run (main, `node tools/ocean-pack-shots.mjs all --realgpu`) had the sea day at 5.1 ms and the sea at 0.3 to 0.4 ms; the
look adds a few dozen ALU operations a sea pixel, the glitter two facet evaluations where the star or the moon can glint, the storm march up to 200 steps
(from 120) on its rays, and the underwater pass 10 particle cells and 8 beam steps a lamp: to be measured on the card.

**Floating:** `syncs ["shadows"], readbacks 1` every frame before; `syncs [], readbacks 0` after (the shadow over the card's sea is the card's out of a race too).

## What the owner should judge

- The sea's brightness and teal against the game's palette (it is brighter than before and bluer than Codex's), and whether the slopes' gain makes the
  near water look too busy.
- The glitter's sparkle at sunset and under the Moon (it twinkles as the waves move: on a real card at 60 fps).
- The storm's towers and the band under their base from the water.
- Under the water: the colors at 2, 20, 80 and 200 m and the lamps' beams.
- **Not fixed, seen on the way:** Damian 1020's clouds by day draw as big squarish blocks (before and after; the clouds' passes, a TODO entry), so
  `damianRings` doesn't show Mavis 1102 by day. The gray streaks along the bottom of `damianNight` are in the before picture too. A suit stepping off a floating ship is left to the navigation work; the race water's processor cost is unchanged.
