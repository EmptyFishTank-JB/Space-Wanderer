# HD showcase: Mavis 1102's storm at 1080p and 4K

A look at what an HD graphics mode could look like, before deciding whether to build one. Mavis 1102's storm, drawn by the game's own flight renderer and the game's own
air (the same decks, storm tower and anvil, authored colors, weather and cloud map), with the giant's air marched by an **offline-quality HD drawer**: a ray for every pixel,
fine detail noise, the star's light marched through the cloud, multiple scattering. It is not real-time: a 1080p frame takes minutes on SwiftShader (the cloud container's
software card). The game is unchanged (see "What stays the same").

## The pictures

Each sheet: today's game picture (320 x 180, shown at 1080p as the owner sees it), today's renderer at native 1920 x 1080 (render scale 6), and the HD showcase at 1920 x 1080.

| View | Sheet | HD still |
|---|---|---|
| rA: storm tower, the star and the rings | [rA-sheet.jpg](rA-sheet.jpg) | [rA-hd-1080p.jpg](rA-hd-1080p.jpg), 4K: [rA-hd-2160p.jpg](rA-hd-2160p.jpg) |
| sD: storm tower | [sD-sheet.jpg](sD-sheet.jpg) | [sD-hd-1080p.jpg](sD-hd-1080p.jpg) |
| rC: ring arc over the decks | [rC-sheet.jpg](rC-sheet.jpg) | [rC-hd-1080p.jpg](rC-hd-1080p.jpg) |
| lA: low star through the haze | [lA-sheet.jpg](lA-sheet.jpg) | [lA-hd-1080p.jpg](lA-hd-1080p.jpg) |
| lC: the star through high cloud | [lC-sheet.jpg](lC-sheet.jpg) | [lC-hd-1080p.jpg](lC-hd-1080p.jpg) |
| sB: across the tops | [sB-sheet.jpg](sB-sheet.jpg) | [sB-hd-1080p.jpg](sB-hd-1080p.jpg) |

The today pictures alone are `<view>-today-320x180.jpg` and `<view>-today-native-1080p.jpg`.

Flythrough: [flythrough.mp4](flythrough.mp4) (1280 x 720, 24 fps, 8 s: gliding past the storm's tower, rising and turning up toward the rings), and a small preview
[flythrough-preview.webp](flythrough-preview.webp). Each frame is one sub-frame (not four, as the stills), so the video is lightly denoised in time when it is encoded
(ffmpeg `hqdn3d`), standing in for the temporal filter a real-time version would have; `--no-denoise` leaves the grain.

## Running it

```
node tools/hd-showcase.mjs                 # everything: the six stills and sheets, the 4K still, the flythrough
node tools/hd-showcase.mjs stills rA sD    # some views
node tools/hd-showcase.mjs k4              # the 4K still (--k4view rA, --k4subs 1)
node tools/hd-showcase.mjs fly             # the flythrough (resumable; --fps 24 --seconds 8 --fly-scale 4)
node tools/hd-showcase.mjs refinish        # the stills and sheets again from the kept raw pictures (bloom and glare retuned, no render)
node tools/hd-showcase.mjs --realgpu       # on the machine's own card (Chrome, ANGLE GL)
```

On the owner's RTX 3060 Ti, `node tools/hd-showcase.mjs --realgpu --subs 8 fly --fly-scale 6 --fps 30 --seconds 10` should make a 1080p 30 fps flythrough; the times it
prints (and `timing-realgpu.json`) are the real cost. The developer page is `dev/hd-showcase.html` (`window.hdShow.frame({ view, scale, mode: 'hd' | 'game', subs, hd })`).
Without ffmpeg on the PATH the stills are PNG and the flythrough stays as PNG frames (the tool prints the encode command).

## What was changed for HD

All of it is in new files: `src/flight/gpu-air-hd.js` (the drawer), `src/flight/gpu-air-hd-glsl.js` (its shader), `dev/hd-showcase.html` / `.js` (the page),
`tools/hd-showcase.mjs` (the tool), `tests/hd-showcase.test.mjs`.

| Part | Today (the game) | HD showcase |
|---|---|---|
| Rays | one ray per 3 x 3 pixel block at 1x (107 x 60), 6 x 6 at 1080p; the picture interpolated between rays | one ray per pixel, its start jittered; 4 sub-frames averaged a still, each with the rays offset within the pixel (the frame under the air, sky and rings, is the game's own at full resolution, not offset) |
| Steps | at most 40 (48 in a storm), then the rest of the way taken as the last point's air | the game's own step rules, each step 0.3 as long (0.42 in the flythrough), up to 360 steps; no cap tail |
| Noise detail | each noise scale only as fine as the ray grid's block can hold; the finest left out (moire); the middling noise softened near the eye | each scale as fine as a pixel's own footprint; no softening near the eye; plus three octaves of 3D detail noise, warped by a curl-like field, eroding the decks' edges (crisp billowy edges) |
| Star's light | the column's table and three cheap looks toward the star, a slope term | a 7-step march toward the star from every point (5 in thin air: light shafts in the haze), through the main deck with the storm's tower and anvil |
| Scattering | the game's phase curve (a soft forward peak) | four octaves of a two-lobe Henyey-Greenstein (forward 0.62, back -0.25), each dimmer, wider and less shadowed (multiple scattering), a powder term on edges facing the star; scaled so a side-lit point is as bright as the game's (and 15% more) |
| Shadowed glow | as the table has it | dimmed in deep shade (to 0.7) |
| Finish | the game's frame end: filmic tone, no palette or dither on these pages | the same frame end (no palette, no dither, no wisps: the 320 picture's near detail), then bloom on what is near white and the star's glare (core, two halos, six faint spikes, as much as the star shows through the cloud), in the tool |

The game's own shader text is used as it is: `gpu-air-hd-glsl.js` takes the game's `sampleAt` (gpu-air-glsl.js `AIR_SAMPLE`) and patches three hooks into a copy (each
`#ifdef AIR_HD`; a patch that no longer matches the game's text throws, and the test says so). So the clouds are the game's clouds, only finer and better lit: changes to the
game's air (the storms and turbulence work) flow into the showcase.

### What stays the same

- The game's path is byte for byte as it was: no game file is edited. The HD drawer is a subclass of the game's `GpuAir`, put in its place on the showcase page only
  (`setGpuAirForTest`); nothing in `src/` imports it (tested). With `hd.on` false it is the game's drawer, call for call on a stand-in card (tested), which the page uses for the
  "today" pictures.
- The patched shader copy, with `AIR_HD` undefined, is the game's `sampleAt` text exactly (tested), and the game's march and pass shaders contain no HD name (tested).
- The HD shader compiles and links on SwiftShader's WebGL2 (tested in Chromium).

### Found on the way

- In today's view sB (from 18 km, across the tops), the bright block-edged patches in the sky over the decks do not appear in HD at any setting (ray-grid footprint or the
  pixel's, steps as long as the game's, no erosion, no shadow). They are probably rays that ran out of steps (the 40/48 cap) and took "the rest of the way as the air at this
  last point" inside the high veil, not the veil itself: worth a look by whoever works on the giant air next.

## What each part costs (SwiftShader, 4 cores shared with other work)

Measured on SwiftShader in this container (4 cores, shared with other agents' work, so every number moves by tens of percent with the load); a real card is a different
balance, so only the ratios mean much. `timing-swiftshader.json` has the stills' numbers.

| Picture | Today's renderer, whole frame | HD |
|---|---|---|
| 1920 x 1080 still, 4 sub-frames | 0.5 to 1.0 s | 8.5 to 12.7 min (126 to 190 s a sub-frame) |
| 3840 x 2160 still, 1 sub-frame | | 15 min (900 s; one sub-frame, so the cloud edges keep the rays' jitter as grain) |
| 1280 x 720 flythrough frame, 1 sub-frame, flythrough settings | | about 65 s (192 frames: 3.5 hours) |

One HD sub-frame is about 200 times today's whole frame at the same size. Where it goes (view rA at 640 x 360, one sub-frame, each part taken out alone; rough, the load
varied between runs):

| Part | Its share (about) |
|---|---|
| Short steps (0.3 of the game's lengths, up to 360) | half: the game's lengths take about half the time |
| Every noise scale at the pixel's footprint (more of the game's own noise and relief switched on) | half: the ray grid's footprint takes about half the time |
| The light march toward the star (7 steps, 5 in thin air) | 15 to 20% (one step instead of seven) |
| Detail erosion (3 octaves and the warp) | about 20% (none), about 10% (one octave) |
| Multiple scattering, powder, phase | small (arithmetic only) |
| The tool's bloom and glare (Node, on the finished bytes) | a few seconds a still |

## Making it real-time at 1080p on an RTX 3060 Ti

A candid estimate, not a measurement: the HD drawer has not run on a real card yet (the `--realgpu` command above gives the real numbers).

**How far off it is.** On SwiftShader a whole 1080p frame of today's renderer takes under a second; one HD sub-frame takes about two minutes (about 200 times as long), and a still
is four of them. The work is a ray for each of 2.07 million pixels, 100 to 360 steps each, and at every step the game's whole point of air plus seven more looks toward the
star: around 10^9 to 3 x 10^9 looks at the air a sub-frame, where today's march takes a few hundred thousand. On an RTX 3060 Ti that is likely somewhere between a fraction of
a second and a few seconds a frame: fine for screenshots and a photo mode, two to three orders of magnitude from real time. Today's whole frame is meant to fit in 7 to 12 ms
(the golden run), and the giant's air alone measured 11 to 16 ms in the owner's RTX run of 2026-12-24 (`docs/gpu-giantair-cost/`), mostly overhead.

**What it would take** (the standard path for real-time volumetric clouds, as shipped in games since about 2015; each factor rough):

| Step | Saves (about) | Cost to the picture |
|---|---|---|
| Trace at quarter resolution (960 x 540) and upsample by depth | 4x | softer far edges; fine with the next step |
| Temporal reprojection: trace 1 pixel in 16 a frame (4 x 4 checkerboard), reproject the rest from earlier frames by the cloud's depth and the camera's motion, reject what moved | 16x | ghosting at speed (the ship flies at hundreds of m/s through cloud: the hardest part to get right) |
| 64 to 96 steps with blue-noise offsets (the temporal filter averages them), empty-space skipping from the cloud map's top heights | 3 to 5x | a little noise, filtered away |
| The star's light from a shadow map of the decks (the cloud map's heights and a thickness, a strip a frame) plus 2 short looks, not 7 | 3x | less exact self-shadowing of small lumps |
| Detail noise baked into a 128^3 tiling texture (Perlin-Worley), one fetch, not warped value noise | 2x | none (it looks better) |
| Far away: the game's own cheaper air, blended in by distance | 1.5 to 2x | none at that distance |

Together roughly 1,000 to 2,000 times less work a frame, which is what it needs. Teams that have shipped this report about 2 ms a frame on a PS4 at 1080p
(Horizon Zero Dawn's clouds), and an RTX 3060 Ti is several times a PS4. So a 1080p HD mode for the giant's air at 60 fps is plausible at roughly **3 to 6 ms a frame**, but it is
a new renderer for the air, not a setting: on the order of **4 to 8 weeks** of focused graphics work for the giant's air alone (the temporal reprojection with ghost rejection
being half of it), plus tuning so it stays recognizably the game's look. 4K is about 4x the pixels; with the same tricks and upscaling (DLSS/FSR or the game's own) it is
about the same work again in tuning, not in code.

The rest of the picture is the larger job: the game is designed at 320 x 180 (pixel-style models and textures, the HUD, the ground's detail by distance). At 1080p the
rings, sky and stars already hold up (they are the game's own here); models, terrain and the cockpit would need HD assets and LODs, which is months, not weeks, and is a
design decision as much as an engineering one.

## What carries over to rocky worlds

- **Clouds and haze on rocky worlds**: the ray per pixel, the detail erosion, the light march toward the star, the multiple-scattering phase and powder term, and the
  temporal reprojection a real-time version needs are the same techniques for any cloud layer; only the density function changes (the rocky worlds' cloud layers and
  weather instead of the giant's decks). This is the bulk of the work, and it would serve both.
- **Light shafts** through gaps in cloud over a rocky world's ground come from the same shadowed march in the haze.
- **The finish**: bloom, the star's glare, and the float (HDR) frame the game already has.
- **Not carried**: the ground itself (height detail, textures and rocks at 1080p need finer data and LODs), models in the pixel style, and the 320 HUD: these are art and
  data work, not a shader.
