# Lighting track: steps 1 and 2

The owner showed Blender renders of the Trailglass Beetle (the cab by day and night, the cabin, the cargo ramp at night) and asked for lighting like that in the game, or better. The plan, in order (also in `docs/TODO.md`):

1. **Filmic tone mapping** before the palette and dither. *Done, below.*
2. **Baked lighting for the Beetle.** *Done, below.*
3. Clustered small lights from the models' light slots, with emissive strips lighting what is near them.
4. Shadow maps for a few key lights.
5. The same treatment for the survey bridge, the stations and the hangar.

Both steps are card-only (the GPU path; the processor's renderer is untouched) and cost no readback: the tone curve is one more pass of the one GPU frame, the bake rides in the models pass's own vertices. The Blender session's brief for the later steps is `docs/briefs/lighting-blender.md`.

The pictures are 320x180 frames at 3x (960x540), taken by `node tools/lighting-track-shots.mjs --step tone|bake [--measure]` in headless Chromium on a software card (SwiftShader) with the setting flipped between the two shots from one place. *Before* is the setting off; *after* is on.

## Step 1: filmic tone mapping

**What it is.** A graphics setting, TONE MAPPING: OFF / FILMIC, filmic by default and in every preset (`src/render/graphics.js`; the row sits before PALETTE on the GRAPHICS screen). One pass of the GPU frame (`FS.tone` in `src/render/gpu/compose-gl.js`, run by `src/flight/render-post.js` after bloom, FXAA, sharpening and motion blur and right before the palette and dither), whose numbers live in `src/render/tone.js` (with the same arithmetic in plain JavaScript, `toneRgb`, which `tests/tone-mapping.test.mjs` checks the shader's text against).

**The curve.** The picture's light taken as linear (gamma 2.2), exposure applied (1 is the look the game had; the next steps' lights will drive it), then:

- **under the knee (0.45 linear, about 177 of 255) the picture is untouched**: the shadows and the middle keep every shade, so a dark scene keeps its depth and the palette and dither land on the same colors as before;
- **above it a rational shoulder** with slope 1 at the knee (no kink) takes the top to 0.93, so a bright face rolls off and never reaches pure white by itself (255 comes to 247);
- the brightest channel's color is drawn a little toward its luma (up to 8%), so a bright saturated light goes white in its middle.

**Why not ACES or AgX.** The frame the game draws is RGBA8: nothing in it is brighter than white. An S-curve (ACES fitted, AgX) on that only brightens the middle and crushes the darks of a picture the game has already tuned: the first try did, and the Mars surface came out darker and more contrasty. So the curve is the part of a filmic curve that matters for clipped input (a knee and a shoulder), and it will take real over-bright light unchanged once there is some: step 3's clustered lights want a float frame (RGBA16F), which is the open item of this step.

**Since 2026-12-23** the card's frame is a float one where the card can (`docs/float-frame/README.md`): light above white reaches the curve, which keeps this knee and shoulder and adds a short tail above 1.

**The pictures** (`docs/lighting/tone/`, `*-compare.png` is before left, after right; the single frames are `*-before.png` and `*-after.png`):

| scene | |
|---|---|
| orbit (Earth-like world, 2.8 radii out) | ![orbit](tone/orbit-compare.png) |
| the station hangar | ![hangar](tone/hangar-compare.png) |
| the city at night (Port Merrow on Tamsin, `dev/city-shots.html`) | ![city](tone/city-night-compare.png) |
| the Beetle's cockpit at night | ![cockpit](tone/cockpit-night-compare.png) |
| the Mars surface | ![mars](tone/mars-compare.png) |

Mean brightness of each picture is the same to a tenth (orbit 35.4 / 35.4, hangar 85.0 / 84.9, city 37.2 / 37.2, cockpit 11.1 / 11.0, Mars 65.4 / 65.4); the 99.5th percentile comes down by 2 to 13 levels where there was white to roll off (orbit 209 to 204, hangar 236 to 228). Nothing looks different at a glance, which is the point for now: the curve is in the chain, the palette and dither see the same shadows and middle, and the lights of step 3 will have somewhere to roll off to. (The frames differ pixel for pixel by the film look's grain, which is random every frame.)

**Cost on the software card:** the pass is 0.1 to 0.3 ms (a 320x180 copy through a few arithmetic lines, closed by `gl.finish` so the software card has done its work). One pass, no readback, no extra frame.

## Step 2: baked lighting for the Beetle

**What it is.** Light baked in Blender with Cycles onto the Beetle's own model, read by the models pass of the card. A graphics setting, BAKED LIGHTING: OFF / ON, on by default and in every preset.

**The bake** (`tools/blender/bake_beetle_light.py`, run through `node tools/beetle-bake.mjs --run`, packed by the same tool into `src/vehicles/data/trailglass-beetle-bake.js`). It rebuilds the whole model of a level from the owner's export (`geometry.json`, `geometry-lod1.json`, `geometry-lod2.json`, read only) in one mesh over a ground plane, adds its own lights from `layout.json` and bakes three things per **corner of each face** into a color attribute (a face's corner is lit from its own face, so a floor and a wall that meet have each their own value at the edge):

| bake | what | how it is used in the game |
|---|---|---|
| **ambient occlusion** | Cycles AO, 0.7 m reach: the cab's corners, the wheel wells, the underbody | multiplies the light the model has (the star, the ambient, the lamps' own): everywhere |
| **lamp bounce** | the "lights on" state: all 63 lights of the layout that are on at night (cab strips and bays, floor LEDs, step and sill lights, console, headlamps, roof bar, searchlights, reverse lamps; not brakes, signals or thrusters; not the three `fill` lights, which stand for the bounce Cycles computes), plus 30 emissive paints as light sources. Diffuse light, direct and bounced off the cabin's own walls, in color | added, times the paint's color, scaled by the lamp switches that are on (`cabin_lights`, `amber_lights`) and less by day |
| **sky** | a neutral white dome, no sun (the game lights the sun itself): the diffuse light that reaches each surface, 1 for an open upward face | added, times the paint's color, scaled by daylight (the star's elevation over the rover) |

Metals are made rough and mostly diffuse for the bake (the game's lighting is diffuse: a mirror would bake black), the cab glass is let through (the cab fills with sky light through its windows), the faces the game drops as sub-pixel greebles (`tools/beetle-import.mjs` KEEP_AREA) stay in the scene as occluders and bounce light but are not baked. Samples: 64 for AO, 64 for sky, 128 for bounce; about 5 minutes for lod0 and 2 for the other two on four shared CPU cores.

**The data.** Five bytes a corner (AO, sky, bounce r, g, b; sky and bounce stored as square roots: more steps in the darks), planar and deflated: 605,251 corners over the four levels the game draws (near 276,744, inside 180,979, lod1 107,400, lod2 40,128), 3.0 MB raw, **1.56 MB deflated, 2.09 MB as the module** (the Beetle's own module is 8.8 MB). Each level carries a fingerprint of the model's stream, so a re-export that the bake has not followed is not given the old bake (the game then draws as before): `node tools/beetle-bake.mjs --check` says whether the module is current. The bounce is scaled so the 99th percentile of the lit corners of the full model is 1 (stored as 2.45 W units in the manifest, shared by the three levels so a LOD crossfade matches).

**How it reaches the card without a new vertex format.** The model's polygons are flat-colored; the card's mesh has a vertex per polygon corner (`VERT` floats: point, texel, polygon, instance). A plain polygon of a static mesh has no texture and no instance of its own, so a corner's five bytes ride in those places as three floats in [2, 4) (22 mantissa bits hold a whole number exactly: no NaN, no denormal, nothing a card may canonicalize): `src/vehicles/beetle-bake.js` (`packCorner`), written by `src/flight/gpu-models.js` `writeVerts`, read back by the vertex shader (`src/flight/gpu-models-glsl.js`, `BK_*`), which hands a smooth `vBk` (the light to add, the occlusion to multiply) to the fragment shader. A posed polygon (a door off its rest, the steps, the steering wheel) goes through the dynamic stream, where those slots are the instance's: it carries no bake and is lit as before.

**The pictures** (`docs/lighting/beetle-bake/`, `*-compare.png` is before left, after right). The owner's references are not in the repo; described: warm amber cab and floor-strip light, teal panel accents, soft bounce on the walls, dark corners with readable shapes.

| scene | |
|---|---|
| the cab by day (driver's seat, head down to the dash) | ![cab day](beetle-bake/cab-day-compare.png) |
| the cab by night | ![cab night](beetle-bake/cab-night-compare.png) |
| the cabin by day (standing, looking aft) | ![cabin day](beetle-bake/cabin-day-compare.png) |
| the cabin by night (looking aft) | ![cabin night](beetle-bake/cabin-night-compare.png) |
| the cabin by night (looking fore) | ![cabin night front](beetle-bake/cabin-night-front-compare.png) |
| the cockpit view at night | ![cockpit night](beetle-bake/cockpit-night-compare.png) |
| the outside at night, lights on (front) | ![outside night](beetle-bake/outside-night-compare.png) |
| the outside at night, lights on (rear) | ![outside night rear](beetle-bake/outside-night-rear-compare.png) |

What it does well: the cabin goes from a flat gray box to a room: the seats, the overhead locker, the door frames and the console recesses read as shapes, the corners are dark, and the walls carry a warm tint from the amber and white strips. The dash in the seat view gets its panel edges and recesses.

What it does not do yet, and what to read it against the references:

- **The warm amber is mild.** In the references the floor strips and the console glow are the main light of the cab, with a visible pool on the floor. Here the bake gives each corner its share, so the amber reads as a tint on the lower walls and the seats; a pool of light on a big flat floor needs a lightmap (below).
- **Outside at night is nearly black in the game before and after.** The world's night is dark and the Beetle's lamps do not light the Beetle's own body much; the headlamps' light on the ground and on what is ahead is step 3's.
- **By day the bake is mostly occlusion.** The sky bounce is a mild fill (`BK.sky` 0.34 of the paint's color at full daylight) on top of the ambient the cab already has, so the day cab gets its shapes (panel edges, recesses) more than a new color.

**Cost.** The models pass of a Beetle scene on the software card: 0.3 to 0.7 ms with the bake and without (the difference is under the noise); the vertex shader's extra work is a decode and a multiply for each corner of a Beetle polygon, the fragment shader's one fused multiply-add. The frame's own cadence on SwiftShader is too coarse to show it (`docs/lighting/beetle-bake/cost-bake.json`, `docs/lighting/tone/cost-tone.json`). Memory: the module's 2.09 MB, 605k corners x 12 bytes of floats on the page (a view of one array: polygons do not copy it).

### Where the vertex density is too low

A face's corners are the only places the bake is measured; across a face the light is a ramp. That is right for a dense mesh and too coarse for a big flat panel that should carry a pool of light or a soft edge. By area, faces over 0.1 m2:

| level | those faces | share of the level's area | the biggest |
|---|---|---|---|
| near (the outside) | 420 of 57,168 | 32% | `flatbed` 80 faces, 37.8 m2; `shell` 155 faces, 36.3 m2; `frame` 54 faces, 16.4 m2; `batteries`, `winch`, `tail` |
| inside (the cabin) | 264 of 38,821 | 52% | `interior_walls` 142 faces, 48.7 m2; `interior_fittings` 104 faces, 26.1 m2; `overhead_storage`, `cooling` |

The cab's walls and the flatbed's deck are where a lightmap (a second UV set) would show; the brief for the Blender session asks for one (`docs/briefs/lighting-blender.md`, section 4), and the same script will bake a texture for it.

### Known gaps

- **Posed parts carry no bake while they are away from rest.** A door, the steps, the hatch's flaps, the steering wheel at an angle go through the dynamic stream, where the vertex slots hold the instance: they are lit as before (they have their bake at rest, in the static mesh). A small step would bake their light into the posed stream as well.
- **The rolling wheels carry a static bake** (a wheel is posed by the shader and is in the static mesh): its occlusion turns with it, which is nearly symmetric; its bounce and sky do not.
- **The glass** (the dithered pane and the cab glass) and the lamps are lit as before; **sheets** (two-sided faces) have one side's bake.
- **The lamp bounce's switch gating is simple**: the cab bit (`cabin_lights`) at full, the amber bit at 0.85, less by day; the baked mix of cabin white, amber and the headlamps is one fixed state (the "lights on" state). Separate bakes per switch would let the cab's white and amber come and go on their own.
- **No HDR yet**: see step 1.

### Files

- `tools/blender/bake_beetle_light.py`: the Cycles bake (bpy 5.3.1).
- `tools/beetle-bake.mjs`: runs it (`--run`), packs its output (`--dir`), `--check`.
- `src/vehicles/data/trailglass-beetle-bake.js`: the baked data (a manifest and a deflated base64 binary).
- `src/vehicles/beetle-bake.js`: the constants (`BK`), the corner packing, the loader.
- `src/vehicles/trailglass.js`: loads the bake with the model; `beetlePolys` gives each plain polygon its `bk`.
- `src/flight/gpu-models.js`, `gpu-models-glsl.js`: the vertex words, the instance's switch, the shader's decode and multiply.
- `tests/beetle-bake.test.mjs`, `tests/tone-mapping.test.mjs`.
