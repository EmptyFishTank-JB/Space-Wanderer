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

COST_TABLE

## Making it real-time at 1080p on an RTX 3060 Ti

REALTIME

## What carries over to rocky worlds

CARRY
