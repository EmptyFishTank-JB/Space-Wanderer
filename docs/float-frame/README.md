# The float frame (RGBA16F) and the end of the frame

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

## Not built yet (phases 2 to 4)

- Phase 2: clustered forward lights from the light slots, the CRT material, failing-light curves, spotlight shafts (`claude_review/Space-Wanderer_Grok_Bot_Lighting_Phase_2_Spec_2026-12-21.md`). Its light math can add into this frame above white.
- Phases 3 and 4: the shadow atlas and the indoor froxel volume.
