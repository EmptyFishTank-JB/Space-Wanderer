# Planetshine (2026-12-27)

The owner's ask, after the film *Ad Astra*'s Neptune: a world's own light on what is near it, so a ship over Neptune is lit blue from below, one over Mars ochre, one over the Moon gray, and a ship in a world's shadow loses the star. Nothing is copied from the film: this is the physical effect (light reflected by the world, sometimes called planetshine or, for Earth, earthshine).

Card only (the graphics card leads, `docs/DECISIONS.md`); the processor draws its models as before. Zero readbacks; no pass added.

## What it does

- **Planetshine:** every model the card draws (your ship and the others, stations, the ring's rocks, wrecks, the Charon, a shipyard ship's cockpit seen from the seat) takes light from the world under it: on the faces turned toward the world's lit part, in the world's own colors, fading to nothing over the night side.
- **Ringshine:** a ringed world's rings are a light of their own (Saturn's on a ship near them).
- **The world's shadow (eclipse):** the star's light on the models is cut by how much of the star's disk the worlds hide from the eye (soft through the penumbra). Planetshine is not cut: a ship in one world's shadow still gets the lit side of another (a ship in the Moon's shadow over Earth's day side). In a world's own shadow nothing of its lit side can be seen (with parallel sunlight the visible cap from inside the shadow is all night side), so there the ship is dark but for the space's ambient and its own lamps. The light bent through the air round the limb in an eclipse (the owner's "diffraction of sunlight in the atmosphere") is not modeled.
- **PLANETSHINE** row on the graphics screen (OFF / ON), on by default and in every preset. Off: no planetshine and no shadow, the star's light as before.

## The physics (`src/flight/planetshine.js`, pure, tested in Node)

Once a frame, at the eye (every model of the frame is within tens of km of it):

- **Which worlds:** each world's quick estimate (Bond albedo x its solid angle x its lit share) picks the brightest few; the two brightest after the full sum are the frame's two lights. A ringed world's rings are a candidate too.
- **The sum (`shineOf`):** the world's surface is Lambertian with its Bond albedo A. Its visible disk, as the eye sees it, is cut into rings of equal projected solid angle (10 rings by 18 around), each ray met with the sphere; each patch's radiance is A c max(0, n . L) / pi (c its color from the world's own map), its solid angle dw; summed as a vector (the light's direction, and the irradiance on a face square to it, per color) and as a scalar (the light from all round). The light is relative to the star's direct light on the object (the world and the object are as far from the star; the game lights a hull with sun 1 everywhere), so the star's intensity at the world cancels out. Far off this is the Lambert sphere's (2/3) A Phi(alpha) (R/d)^2; low over the day side it is A cos(the star's zenith angle); both limits are tested.
- **Colors:** the world's texture (`celestial.js`, the one its disc is drawn from, clouds laid over) averaged into 24 x 12 cells of linear light, scaled so the map's mean is the Bond albedo, its saturation kept at 0.75 (the painted maps are more saturated in linear light than the worlds' measured colors), and a quarter of the air's limb color laid over by the air's thickness. Until a world's map is built, its palette's main color.
- **Albedos:** the measured Bond albedos of the Sun's worlds (Earth 0.306, the Moon 0.11, Mars 0.25, Jupiter 0.503, Saturn 0.342, Neptune 0.29, Europa 0.68...), the rest by type (`ALBEDO_LOOK`, `ALBEDO_TYPE`).
- **Rings (`ringShineOf`):** the sheet in the world's equator, its opacity at each radius from the ring profile (`ringProfile`), lit as a Lambertian sheet of albedo 0.5 x opacity on its lit face (on the other, a quarter of it times what comes through), dark where the world's shadow lies on it, hidden where the world stands in front.
- **The shape on a face:** a sphere light's, exact (the illuminance of a uniform disk of angular radius sigma on a tilted face, as Frostbite's PBR notes give it; `sphereWrap` and its GLSL twin `psWrap`): the cosine where the whole disk is over the face's horizon, nothing where it is all under, a smooth part between; half a sky gives (1 + cos) / 2. Sigma comes from the spread of the sum ((light on the square face) / (light from all round) = (1 + cos sigma) / 2 for a uniform disk), so a thin crescent is a narrower light than a full disk.
- **The shadow (`sunVisible`):** the share of the star's disk the worlds leave, the overlap of two disks of the star's and each world's angular radius.
- **Low down:** planetshine fades in from the top of a world's air to twice that height (an airless world's: 0.2% of its radius, at least 2 km): lower, the air's and the ground's own light have the flight. In a giant's air (whose own light on hulls, GPU stage 5f, has its shadow) that giant is left out, and the shadow is not applied.

## On the card

- `render-post.js planetshineOf` works the frame's lights out (about 0.06 ms in Node once warm) and hands `planScene` the shadow (`ecl`) and 16 floats of uniforms (`psUniforms`): each light's direction in the eye's axes, its s2, its color, on.
- The models' vertex shader (`gpu-models-glsl.js`) turns each light into the instance's own frame by the instance's rows (`a.x * rowR + a.y * rowU + a.z * rowF`), lights the face by `psWrap`, and adds it to the face's light as linear light: the face's light (a gamma value, as the processor's lighting is) to the 2.2 power, plus the planetshine times the face's diffuse share (the share of a star's light it takes: (1 - amb) x sun for a hull, the floodlight's for a station's outside, the lit share for a rock), back to the 1/2.2. That comes out as a color factor on the lit face (`vPsF`, and per corner `vPsS` for smooth-shaded hulls), which the fragment shader multiplies in on the textured and plain faces. With no light the factor is exactly 1 (`uPsOn`), so every pixel is as before.
- Not lit by it: lamps, screens, windows, glass, a hot nozzle, a station's halls and glass, a ship in the hangar (`noPs`, packed as -1 where the sun before the air sits), and the faces a giant's air lights per pixel. Herds' beasts on the ground get none in practice (planetshine is faded out there).
- The shadow cuts `sun` on each instance (models, stations' floodlit sides, rocks, the cockpit), but planetshine takes the instance's sun before it (`sun0`).
- The float frame (`docs/float-frame/`): the models' colors are gamma values under white; planetshine stays well under the star's light, so nothing new goes over white and the frame's light sources are untouched.

## Pictures and numbers

`node tools/planetshine-shots.mjs [--only ...] [--realgpu] [--time]` draws each scene at 1X on the HIGH preset with the clock stopped, the PLANETSHINE row off then on, from the same state; the ship (the survey ship the Sun's start gives) held over the world, a free camera near it. SwiftShader, 320 x 180; full numbers in `numbers.json`; `sheet.png` has every scene, before (left) and after (right).

| Scene (`<name>-before.png` / `-after.png`) | Lights (color, linear, of the star's light on a face square to it; s2) | Star seen | Mean change (levels) | Largest | Pixels off by more than 8 | Mean change R, G, B |
|---|---|---|---|---|---|---|
| Neptune, 1,500 km over the day side, the star behind the ship (`neptune-back`) | neptune (0.091, 0.166, 0.390; 0.88) | 1 | 2.13 | 79 | 4.46% | +0.77, +1.18, +2.13 |
| Neptune, lit from the side, the ship rolled (`neptune-side`) | neptune (0.117, 0.212, 0.500; 0.88) | 1 | 3.24 | 75 | 7.28% | +1.17, +1.81, +3.24 |
| Earth's day side, 420 km, the star high (`earth-day`) | earth (0.057, 0.088, 0.149; 0.92) | 1 | 1.52 | 38 | 7.08% | +0.69, +0.99, +1.52 |
| Earth's terminator under the ship (`earth-term`) | earth (0.046, 0.049, 0.057; 0.79) | 1 | 0.64 | 23 | 4.17% | +0.50, +0.54, +0.64 |
| In Earth's shadow over the night side (the eclipse) (`earth-shadow`) | none | 0 | 0.06 | 52 | 0.25% | -0.05, -0.05, -0.05 |
| Mars by day, 300 km (`mars`) | mars (0.326, 0.119, 0.067; 0.84) | 1 | 2.29 | 59 | 7.14% | +2.29, +1.24, +0.87 |
| Saturn by day, 12,000 km (`saturn`) | saturn (0.179, 0.149, 0.096; 0.67); saturn:rings (0.001, 0.001, 0.001; 0.88) | 1 | 1.61 | 41 | 7.40% | +1.60, +1.46, +1.14 |
| Low lunar orbit, 100 km (`moon`) | luna (0.077, 0.075, 0.071; 0.89) | 1 | 0.96 | 30 | 7.02% | +0.90, +0.93, +0.95 |
| Earth's station, moved over the day side, from 4.5 km (`station`) | earth (0.034, 0.037, 0.052; 0.26) | 1 | 0.84 | 28 | 4.80% | +0.53, +0.58, +0.80 |

Readbacks and `readPixels` were 0 in every scene, off and on.

## Cost

Processor: one sum a frame for up to three worlds (about 600 rays) and the shadow test over the system's worlds; about 0.06 ms in Node once warm, 0.2 to 0.6 ms in the first frames. Card: a few lines a vertex for the models (two `psWrap` and a `pow`), a multiply a pixel; no texture, no pass, no readback. Frame time on the real card was not measured (`--realgpu --time`).

## Open

- The owner's look at the strength and colors (`PS.gain`, `PS.sat`, `PS.airTint`, `RING`) on the real card.
- City lights on a night side as a faint light of their own (asked as optional; not built).
- The processor's path has none (by the owner's rule it keeps what it draws today).
- The eclipse is worked out at the eye: two ships far apart across a shadow's edge are lit alike.
- The light bent through a world's air round its limb in an eclipse (red), the owner's note for later.
