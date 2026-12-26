# The float frame (RGBA16F) and the end of the frame

(Phases 2 to 4, built 2026-12-26, are in their own section below: the light above white, its glare and the eye.)

Phase 1 of TODO item 6 (`claude_review/Space-Wanderer_Grok_Bot_Float_Frame_Spec_2026-12-21.md`, with Claude's answers of 2026-12-22). Card only; the processor's renderer is as it was.

## What it is

- **Color modes** (`src/render/gpu/frame.js`): `hdr` where the card renders to float textures and passes a probe of the frame's own configuration (`frame-hdr.js probeHdr`: RGBA16F beside an R32F depth, a blended add above 1, a float read). Otherwise `ldr`, the RGBA8 frame exactly as before, with today's pass order. `?gpucolor=ldr` forces it.
- **The encoding stays gamma 2.2**, unclamped above 1 in `hdr`, so content at or below white is the same bytes as before. The processor's picture goes up through a staging RGBA8 texture and one copy; it comes back (syncs, captures) as a float read rounded to bytes.
- **The order at the end** (`render-post.js gpuTail`, `hdr` only): SSAA average, bloom, then the **boundary** (`post-gl.js boundary`: exposure and tone curve into an RGBA8 frame), then FXAA, sharpening, motion blur, palette and dither, present.
- **Tone curve** (`tone.js shoulderHdr`): today's knee and shoulder up to 1, then a short tail that keeps the slope at 1 and nears white (254 at 1.25, 255 at 1.5 linear).
- **Dither:** with the palette off, the boundary adds a screen-fixed 4 x 4 ordered dither of half a level. Whole levels are unchanged by it.
- **Bloom** (`post-gl.js bloomGatherHdr`, half-float copies): the threshold is given as linear light, at the byte threshold's own; a clipped pixel is measured as the byte bloom measures it, so a picture with nothing over white glows as it did. Light above white adds a quarter of its excess. The glow is added to the encoded values and never pushes a pixel past white by itself.
- **Light sources** (`src/render/emissive.js`, `hdr` only): the glare's core, lit model lamps and beacons are brighter than their paint.

## Where it departs from the spec, and why

All from before and after shots at 1X.

- **Bloom's threshold** is the byte bloom's (180 HIGH, 205 LOW) with its own luma, not 0.9 linear of Rec. 709 luminance. The spec's higher knee cut most of today's glow, and Rec. 709 luminance made cyan and green panels glow that never did.
- **Bloom is added to encoded values, not as linear light.** Added as linear light, 1% of white lifts black by 31 levels, and every star sat in a gray veil.
- **Emissive numbers are lower:** glare 2, lamp 1.4, beacon 2.5, screen 1 (spec: 3, 3, 4, 1.2), and the star's face is unchanged (spec: 12, which turns it flat white). A hall's lamp strips are not boosted: whole arrays of them veiled the hall in bloom. Higher numbers turned colored lamps white and doubled the glow round the HUD's text.
- **No `dev/gpu-frame-parity.js` section for `hdr`** yet.

So on today's content the float frame looks nearly the same. What it adds now is the room above white (glare, lamps, glows laid on glows) and fewer roundings between passes; phase 2's lights are what will use it.

## Pictures and numbers

`node tools/float-frame-shots.mjs [--only ...] [--realgpu] [--time]` draws each scene at 1X on the HIGH preset with the clock stopped, in both color modes from the same state. The `ldr` picture drawn twice differs by nothing, so every difference below is the float frame's. SwiftShader, 320 x 180; full numbers in `numbers.json`.

| Scene (`<name>-ldr.png` / `-hdr.png`) | Mean difference (levels) | Largest | Pixels off by more than 2 | by more than 16 | Mean luma ldr / hdr | Colors under luma 40, ldr / hdr |
|---|---|---|---|---|---|---|
| Earth from orbit (`space`) | 0.07 | 11 | 0.06% | 0% | 20.08 / 20.1 | 1479 / 1475 |
| The sun over Earth's night side (`sun`) | 0.58 | 19 | 1.61% | 0% | 12.52 / 12.6 | 1070 / 1075 |
| A station's hangar hall (`station`) | 0.86 | 50 | 4.76% | 0.03% | 106.42 / 106.53 | 190 / 194 |
| Land on Earth (`surface`) | 0.10 | 10 | 0.02% | 0% | 96.44 / 96.44 | 488 / 488 |
| The sea, the sun low (`sea`) | 0.20 | 4 | 0.01% | 0% | 113.98 / 113.99 | 524 / 524 |
| Jupiter (`giant`) | 0.05 | 4 | 0.01% | 0% | 38.7 / 38.71 | 1465 / 1486 |
| The Beetle's cab, place a (`cockpit-a`) | 0.35 | 21 | 1.81% | 0.01% | 24.8 / 24.77 | 1616 / 1633 |
| The Beetle's cab, place b (`cockpit-b`) | 0.35 | 21 | 1.83% | 0.01% | 27.76 / 27.74 | 1301 / 1318 |

The scenes' setups can differ from run to run (the clock stops at a different moment; a model may load late), but the two modes of one run are the same state. The surface and sea scenes read the frame back for the processor's ground and shadows in both modes (`numbers.json`, `syncs`): the float frame changes nothing there.

## Cost

Memory of the card's frame (two slots with depth, the staging texture, and the byte frame the float one ends into):

| Scale | Picture | `ldr` | `hdr` | Added |
|---|---|---|---|---|
| 1X | 320 x 180 | 1.2 MB | 3.0 MB | 1.8 MB |
| 1.5X | 480 x 270 | 2.6 MB | 6.7 MB | 4.1 MB |
| 2X | 640 x 360 | 4.6 MB | 12.0 MB | 7.4 MB |
| ULTRA (SSAA on 2X) | 1280 x 720 drawn | 23 MB | 42 MB | 19 MB |

Bandwidth: a color texel is 8 bytes instead of 4. Each pass over the whole frame copies the color first, so a frame with about 15 to 20 such passes moves about 8 more bytes a pixel a pass: at 60 fps about 0.4 to 0.6 GB/s more at 1X and 1.7 to 2.2 GB/s at 2X (the RTX 3060 Ti has 448 GB/s). The boundary is one more pass.

Frame time was not measured on a real card (`--realgpu --time`). On SwiftShader (a processor standing in for the card, on a loaded machine, so only its shape means anything) the station scene took 191 ms a frame `ldr` and 252 ms `hdr`: float formats are slow there.

`tools/golden-run.mjs --renderer gpu` with the float frame: the card-only check (no `readPixels`, no processor picture) passed in every step the run reached (through deploy). The steps' own flight checks failed on the loaded machine and the run hit its time limit; it has not been run clean.

## Phases 2 to 4: the light above white, its glare and the eye (2026-12-26)

The brief's phases (the spec's phases 3 and 4 and its optional card-side auto exposure; `docs/DECISIONS.md`, 2026-12-26). Card only, float frame only: on the RGBA8 fallback none of it runs and every new factor is 1. The numbers are in `src/render/hdr-look.js` and `src/render/emissive.js`, for the owner to judge.

- **Phase 2, light sources above white** (`emissive.js`): a star's face 2x its paint (`gpu-worlds-glsl.js starColor`, uniform `uStar`; its darkened limb stays under white, so it is still a disc), a star too far for a disc 4x (the speck), a station's own lit lamps 1.3x (`gpu-models-glsl.js`, `uEm.w`). Phase 1's glare, lamp, beacon and screen are as they were.
- **Phase 3, the glare** (`post-gl.js glareGather`, `glareDown`, `glareUp`, `glareCross`): only light over white, taken at the eye's exposure, is gathered into an 80 x 45 copy (the game's 320 x 180 in blocks of four, whatever the render scale), down three half-size copies and back up, and laid on in the boundary pass at the middle of each 320 x 180 pixel, so it steps in the picture's own pixels and the palette and dither quantize it like the rest. Bright points (over 1.6 linear: beacons, a star) also get a one-pixel four-pointed cross, 24 pixels each way. It follows the BLOOM row: OFF (and the LOW preset) none; LOW two levels, no cross; HIGH everything. Phase 1's bloom stays as it was beside it, so a picture with nothing over white is unchanged to the byte.
- **Phase 4, the eye** (`post-gl.js eyeMeter`, `eyeAdapt`, read by `boundary`): the picture is metered on the card into 16 x 9 cells (lit samples only, middle-weighted log average) and a 1 x 1 exposure eased toward its target, ping-ponged between two 1 x 1 textures, so nothing is read back. The target is 1 in a dead band round the game's tuned look (lit log-average 0.025 to 0.22). Above it the eye stops down as (0.22 / L)^0.7, to 0.35 at least, for a giant star filling the view or a pale ground under the headlamps. Below it the eye opens as (0.025 / L)^0.4, to 1.2 at most. Where little of the view is lit (space) the target is drawn toward 1. It eases in 0.55 s toward darker and 2.2 s toward brighter, and snaps after a pause over 1 s. It follows TONE MAPPING (FILMIC; OFF is a plain clamp with no eye). `?gpueye=0` holds it at 1; `?hdrlook=1` draws phase 1's float frame.
- **Cost:** 11 small passes a frame at HIGH (eye 2, glare 9; LOW 5), no full-frame pass added (the glare is laid on in the boundary), small textures about 1 MB whatever the render scale (the cross's two 320 x 180 half-float copies are most of it). No readback: the card-only check (`readbacks` and `readPixels` 0) holds in every scene below.

### Before and after

`node tools/hdr-look-shots.mjs [--only ...] [--realgpu] [--time]` draws each scene at 1X on the HIGH preset with the clock stopped, three ways from one state: the byte frame (`look/<scene>-ldr.png`), phase 1's float frame (`-before.png`) and with phases 2 to 4 (`-after.png`, the eye snapped to its target). For the giant star, `look/giant-eye-strip.png` turns the view from the dark cockpit (the eye settled there) to the star and steps the clock on by hand: 0, 0.25, 0.5, 1, 2 and 4 s. SwiftShader, 320 x 180; full numbers in `look/numbers.json`.

| Scene | Before to after: mean / largest (levels) | Pixels off by more than 16 | Mean luma before / after | Eye: lit log-average, lit share, exposure | Readbacks |
|---|---|---|---|---|---|
| The Sun over Earth's night edge (`star`) | 0.341 / 137 | 0.4% | 12.6 / 12.85 | 0.03759, 0.1631, 1 | 0 |
| The station from its unlit side (`station-night`) | 2.491 / 198 | 2.29% | 11.56 / 13.29 | 0.01117, 0.2469, 1.1179 | 0 |
| Arrival at Betelgeuse, bridge (`giant`) | 12.312 / 39 | 40.08% | 92.89 / 100.25 | 0.29594, 1, 0.8126 | 0 |
| Earth's day side from orbit (`dayside`) | 0 / 0 | 0% | 50.25 / 50.25 | 0.1025, 0.5767, 1 | 0 |
| Land on Earth by day (`surface`) | 0 / 0 | 0% | 116.49 / 116.49 | 0.16613, 0.9998, 1 | 0 |
| The sea, the sun low (`sea`) | 0 / 0 | 0% | 114.7 / 114.7 | 0.1252, 1, 1 | 0 |
| The Beetle's cab, headlamps on the ground (`cockpit`) | 14.855 / 43 | 55.26% | 158.11 / 143.58 | 0.30888, 0.9272, 0.7886 | 0 |
| The station's hangar hall (`hall`) | 9.235 / 191 | 13.52% | 106.61 / 114.29 | 0.14209, 1, 1 | 0 |

The eye strip's exposure (`giant-eye-strip.png`): settled on the dark cockpit at 1.1602, then 0 s: 1.1602, 0.25 s: 1.0188, 0.5 s: 0.9381, 1 s: 0.8611, 2 s: 0.8204, 4 s: 0.8129.

The byte frame against phase 1 is phase 1's own difference (above). Day scenes are unchanged because nothing in them is over white and their lit log-average is in the dead band.

Frame time on SwiftShader (a processor standing in for the card, for shape only), phase 1 against phases 2 to 4 (`--time`): star 47.8 / 64 ms; station-night 150.7 / 174.4 ms; giant 87.9 / 72 ms; dayside 52.9 / 76.5 ms; surface 355.8 / 385.6 ms (the sea, the cab and the hall were drawn without `--time`: the timed run's page ran out of memory on the sea). These were not measured on a real card (`--realgpu --time`).

### What is rough

- The station's big blue hull lamps are barely brighter: their paint sits under the 215 level that the lamp boost fades in from. The light that glares in `station-night` is the star's and a far star's.
- The eye's numbers come from these eight scenes only. Day land (0.17) is close to the band's top (0.22), so a brighter snowfield or desert at noon may stop down a little.
- The Beetle's cab looking down at ground lit pale by its headlamps stops down to about 0.79: the pool loses its white blow-out but goes grayer.
- A processor sync mid-frame (`syncs`) still clips above white, as in phase 1, so the glare is weaker on frames that sync.
- In the bridge view at the giant star the app's own effects are not the card's (`frameState.fx` is null there, bloom is the processor's on bytes). The glare then reads BLOOM from the flight's options (`view.js postOpts`) and runs anyway. **Since 2026-12-26 the bridge's effects are the card's** where the view outside is seen (the walk's interior is laid over the view in the card's frame and the effects run after it there: `docs/gpu-everything/README.md`); the glare now reads the app's own BLOOM.

## Not built yet (TODO item 6's phases 2 to 4)

- Phase 2: clustered forward lights from the light slots, the CRT material, failing-light curves, spotlight shafts (`claude_review/Space-Wanderer_Grok_Bot_Lighting_Phase_2_Spec_2026-12-21.md`). Its light math can add into this frame above white.
- Phases 3 and 4: the shadow atlas and the indoor froxel volume.
