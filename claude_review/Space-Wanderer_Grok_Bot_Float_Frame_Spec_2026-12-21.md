# Float Frame (RGBA16F) and the HDR-to-Pixel Post Chain: Grok Bot specification for TerraForge, 2026-12-21

- **Author:** Grok Bot (not the chat session; every Grok Bot file in this folder says so in its name and here)
- **Written:** 2026-12-21 02:09 PM CST (Central Time, Texas)
- **Commit inspected:** `6f1c24d80dca7fd46b94e3f7b99c08df827b46ab` (`main`, "Add Grok Bot research: procedural terrain generation and retro pixel lighting"); every `file:line` below is at this commit
- **Status:** Proposed specification for Claude to review. Nothing in the code was changed. Claude implements and records the outcome in `docs/DECISIONS.md` (`docs/DECISIONS.md:60-62`)
- **Builds on:** Grok Bot review P1-5 (`claude_review/Space-Wanderer_Grok_Bot_Design_and_Architecture_2026-12-21.md:116-138`), research L1/L2 (`claude_review/Space-Wanderer_Grok_Bot_Terrain_and_Pixel_Lighting_Research_2026-12-21.md:143-172`), and Claude's reply item 4, "an HDR frame before clustered lights" (`claude_review/Space-Wanderer_Claude_Reply_to_Grok_and_Codex_2026-12-22.md:25-27`, `docs/TODO.md:13`)
- **Project rules kept:** the fixed 320 x 180 pixel look with one palette and dither pass at the end (`docs/DECISIONS.md:50, 69-70, 74`), the custom engine on WebGL2 (`docs/DECISIONS.md:45-48`), US English, and principles only (no other game's code or assets). The processor (SOFTWARE) path is left as it is, as the lighting track requires (`docs/lighting/README.md:11`, `docs/TODO.md:36`).

## 0. Summary

1. **Add a third color mode for the shared GPU frame, `colorMode: 'hdr'`.** The two slots' color becomes `RGBA16F`. It is on only where the card already runs the GPU post passes (`zMode === 'float'`) and a startup probe passes. Otherwise it is `'ldr'`, which is the RGBA8 frame exactly as it is today.
2. **Store extended gamma first, linear later.** The frame first keeps the game's current gamma 2.2 encoding with no clamp at 1.0, so every tuned pass, blend and table gives the same bytes for content at or below white. New light (clustered lamps, emissives) is computed in linear light and composed through one shared GLSL snippet (`cDec` / `cEnc`), spliced in the way the depth snippet is. A later, optional phase can switch the storage to linear by changing that snippet, after a per-pass audit.
3. **Make the tone pass the HDR-to-LDR boundary.** It reads the HDR frame and writes an RGBA8 frame (`L`). FXAA, sharpening, motion blur, palette and dither, present and capture all move after it and run on bytes, as they were designed. That keeps the palette tables and their JS twins identical.
4. **Change the order** to: scene (HDR), then haze, shafts, depth of field, AO, then overlays, then bloom on linear luminance, then exposure and the tone curve (with a new C1 tail above 1.0), then FXAA and sharpening, then motion blur, then palette and dither (or a static, screen-fixed half-LSB dither when the palette is off), then present.
5. **Six PR-sized phases.** Phase 1 (the float container with LDR-identical output) is low risk and unblocks everything. Phase 4 (emissive calibration and the HDR bloom threshold) is where the look changes on purpose. Phase 5 is lighting step 3.

## 1. Problem and goals

### 1.1 What blocks HDR today (file:line evidence)

| # | Where | What it does today | Why it blocks HDR / step 3 / dark-end precision |
|---|---|---|---|
| B1 | `src/render/gpu/frame.js:122` (header `:3`) | Each slot's color is `tex(gl.RGBA8)`; depth is `R32F` or `RGBA8` by `zMode` | Nothing in the frame can be brighter than 1.0. A lamp, a star and a white wall all store 255. **Correction to P1-5:** P1-5 cited `compose-gl.js:373-374`, but that `lc` is the processor's *layer* input texture (uploaded at `compose-gl.js:426`), not the frame. The frame's color is `frame.js:122` |
| B2 | `src/render/gpu/frame.js:164-167` | `upload()` sends the raster up with `texSubImage2D(..., gl.RGBA, gl.UNSIGNED_BYTE, ...)` straight into the slot's color | WebGL2 has no `UNSIGNED_BYTE` upload into an `RGBA16F` texture (only `HALF_FLOAT` / `FLOAT`): `INVALID_OPERATION` |
| B3 | `src/render/gpu/frame.js:246`, `:298` | `toCpu()` and `capture()` read color back with `readPixels(..., RGBA, UNSIGNED_BYTE)` | Reading bytes from a float attachment is invalid. Only `RGBA/FLOAT` (or the implementation's own format) is allowed |
| B4 | `src/render/gpu/frame.js:143` | The readback buffer `buf.c` is a `Uint8Array` | It is right for an RGBA8 readback target, but it must never be filled from a float slot directly |
| B5 | `src/render/gpu/post-gl.js:52-54` (`OUT`), used by every frame pass | `clamp(c, 0.0, 255.0) / 255.0`, "stored by the card's own rounding" | Every pass clamps at white and rounds to 1/255. With up to about 10 passes in a frame (`render-post.js:294-331`), dark values are rounded again at each pass boundary |
| B6 | `src/render/gpu/post-gl.js:744`, `:275-290`; `src/render/post.js:100-111`; `src/render/picture-fx.js:6` | Bloom gathers byte luma over a byte threshold (190 by default; the settings pass 205 LOW and 180 HIGH) | That is about 0.52 / 0.62 / 0.47 linear: white walls, HUD text and snow bloom as much as a lamp. "Only real lights glow" can't be expressed |
| B7 | `src/render/tone.js:5-10, 25-30`; `compose-gl.js:147-150` | The filmic shoulder is tuned for input of at most 1.0. Its own text says it "will take real over-bright light unchanged" once a float frame exists | **Measured:** the shoulder reaches 1.0 at about 1.094 linear and has no upper bound (shoulder(3) = 1.97). The comment at `tone.js:25` ("a light of 3 comes to a little under white too") is wrong. Everything above about 1.09 clips hard at `compose-gl.js:150` |
| B8 | `src/flight/render-post.js:317-331` | SSAA, then bloom, FXAA, sharpening and motion blur, **then** tone, then palette | FXAA's luma edges, sharpening's halos and the motion blur's RGBA8 history (`post-gl.js:851, 861-863`) assume 0..1 bytes. On HDR input they break, and the history blit from a float slot into RGBA8 is invalid (`blitFramebuffer` can't mix fixed and float formats) |
| B9 | `docs/TODO.md:37, 39`; `docs/lighting/README.md:25, 77, 99` | Lighting step 3 (clustered lights from the light slots) is marked as needing the float frame | Small lights summed on a surface clip at 1.0 before the tone curve sees them. Headlamp pools and LED strips can't be brighter than paint |

**Dark-end precision (the Alien Isolation-level target).** At the dark end of an 8-bit gamma 2.2 frame, one level is a large step in light: level 10 to 11 is (11/10)^2.2 = **1.23x**, a 23% jump. A dim corridor with fog gradients steps in visible bands, and because every pass clamps and rounds again (B5), the steps compound. A half float (10-bit mantissa per power of two) keeps the gradient through the whole chain, so the only quantization left is the final one, where a screen-fixed dither turns bands into a stable pattern (section 3.6).

### 1.2 Goals

- G1. Light brighter than 1.0 lives in the frame from the scene to the tone pass: lamps, beacons, the star, emissives and summed small lights.
- G2. Bloom triggers on linear luminance, so only things that are really bright glow, and it keeps the current max-per-block gather so a one-pixel lamp still blooms at 320 x 180 (`post.js:94-97`).
- G3. Quantize once at the end: the tone pass is the one HDR-to-8-bit step, and the palette and ordered dither stay last and unchanged (`post.js:408-410, 459-464`).
- G4. No dark-fog banding with the palette off: a static, screen-fixed half-LSB dither at the boundary.
- G5. A clean fallback. Cards without float color targets, `?gpucolor=ldr`, and the processor path all draw exactly as today.
- G6. No new readbacks on a frame whose end is on the card, and no new frame-time cost above 0.3 ms at 640 x 360 on the owner's RTX 3060 Ti class card.

### 1.3 Non-goals

- Changing the processor's renderer or `post.js`'s passes (they stay LDR, as documented).
- HDR display output (scRGB or PQ to the monitor). The output is still an 8-bit canvas.
- Physically based materials. Step 3's lamps are added light; this spec only gives them somewhere to go.
- Auto-exposure as a requirement (section 3.5 sketches it as an option).

## 2. Current pipeline (for orientation)

Card path at the frame's end, `GraphicsRenderer.gpuTail` (`src/flight/render-post.js:288-345`):

```
flushLayers -> F.size -> F.upload(R)                                  render-post.js:290-292
cabOnCard (the cab and glass HUD inside the frame)                     :293, :350-361
postOnCard: haze -> shafts -> DOF -> AO                                :294, :363-371
nightVision -> shift (shake) -> overlays (streaks, glare, lite, tint)   :295-315
[SSAA downsample F -> G2] -> bloom -> FXAA -> sharpen -> motion blur   :319-326
tone (exposure + filmic)                                               :328-329
quant (palette + ordered dither)                                       :330-331
present -> drawImage on the page canvas                                :333-342
```

Facts this spec relies on:

- **The GPU post passes already require float targets.** `GpuPost` throws unless `dev.zMode === 'float'` (`post-gl.js:543`), and `gpuPost()` returns null otherwise (`:994`). Any card that runs the card's post chain already has `EXT_color_buffer_float` (`frame.js:86-94`). Float targets are already used for side buffers: bloom and blur copies are `RGBA32F` (`post-gl.js:593`), and the shadow blur is `RGBA16F` (`:832`).
- **The frame's values are display-encoded (gamma 2.2) bytes.** The tone pass decodes with `pow(base, 2.2)` (`compose-gl.js:147`), and the compose and post passes do their arithmetic in 0..255 (`compose-gl.js:52`, `post-gl.js:6-7, 37-38`) so they match the processor "to within a level or two".
- **Processor syncs are real.** `cpuSync` brings the frame back when the processor must draw (`render-post.js:154-160`), and some frames never end on the card (`tailOnCard_ok`, `:372-375`).
- **Bayer 2 x 2 and 4 x 4 are anchored to screen pixels** (`post.js:388-389, 408-410`). The film grain is random every frame and separate from the dither (`docs/lighting/README.md:37`, `post-gl.js:909`).

## 3. Pipeline architecture specification

### 3.1 Capability detection and fallback

Add next to `zModeFor` (`frame.js:86-94`):

```js
/** 'hdr' where the frame's color can be RGBA16F with this card's float depth (zMode 'float') and the probe passes; else 'ldr'.
 *  ?gpucolor=ldr forces 'ldr' (tests, comparisons); ?gpucolor=hdr asks for it but never skips the probe. */
export function colorModeFor(gl, zMode, search = '') {
  const ask = new URLSearchParams(search || '').get('gpucolor');
  if (ask === 'ldr' || zMode !== 'float') return 'ldr';   // the post passes need 'float' anyway (post-gl.js:543)
  return probeHdr(gl) ? 'hdr' : 'ldr';
}
```

`probeHdr(gl)` must test the **exact configuration the frame uses**, not only the extension string:

1. A 4 x 4 framebuffer with `COLOR_ATTACHMENT0 = RGBA16F`, `COLOR_ATTACHMENT1 = R32F` and a `DEPTH_COMPONENT32F` renderbuffer (mixed formats, as in `frame.js:122-127`) is `FRAMEBUFFER_COMPLETE`.
2. Clear it to 2.5, blend-add 1.0 with `gl.BLEND` (`ONE, ONE_MINUS_SRC_ALPHA`, as `compose-gl.js:458-459` does), then encode to an RGBA8 target through the codec (section 3.2). The bytes read back must match the expected clamp, and `gl.getError()` must be `NO_ERROR`.
3. A `blitFramebuffer` from RGBA16F to RGBA16F (`frame.js:196`) gives no error.

Why RGBA16F and not RGBA32F: **blending onto a 32-bit float target needs `EXT_float_blend`, and onto a half float it does not.** The blend list (`compose-gl.js:450-489`) and other blended draws need that. 16F also halves the bandwidth.

Where the mode lives: `dev.colorMode` beside `dev.zMode` in `src/render/gpu/context.js:100`, worked out again on `webglcontextrestored` (`context.js:111`). `GpuFrame` takes it as a third constructor argument: `new GpuFrame(gl, zMode, colorMode = 'ldr')`, made by `frameOf` (`frame.js:310-318`) and `frame2` (`post-gl.js:692-697`). Each `GpuCompose` and `GpuPost` keeps it next to `this.mode` (`compose-gl.js:335`, `post-gl.js:544`).

Fallback table:

| Card / setting | Frame color | Post passes | Result |
|---|---|---|---|
| RENDERER = SOFTWARE | none (processor) | `post.js` | Unchanged |
| GPU, `zMode 'bytes'` (no float targets) | RGBA8 | processor | Unchanged |
| GPU, `zMode 'float'`, probe fails or `?gpucolor=ldr` | RGBA8 | card | Unchanged (today's GPU path) |
| GPU, `zMode 'float'`, probe passes | **RGBA16F** | card | This spec |
| Context lost and restored | Worked out again | Built again per generation | As `zMode` today |

Diagnostics: add `colorMode` to the GPU diagnostics file and the benchmark report (`docs/DECISIONS.md:148`), and `counts.decodes`, `counts.encodes` and `counts.hdrClips` to `GpuFrame.counts` (`frame.js:108`).

### 3.2 `frame.js`: slot format, upload, readback, capture (the codec)

**Slots.** `frame.js:122` becomes `color: tex(colorMode === 'hdr' ? gl.RGBA16F : gl.RGBA8)`. The depth texture is unchanged. Add one **staging texture** `stage` (RGBA8, the frame's size) and one **readback target** `rb` (RGBA8 plus its own framebuffer), made in `size()` (`:133-144`) and freed in `release()` (`:145-150`), in `'hdr'` only.

**The color snippet.** As `Z_PLACEHOLDER` / `zGlsl` do for depth (`frame.js:36-49`), add `C_PLACEHOLDER = '/*C_GLSL*/'` and `cGlsl(colorMode, enc)`, spliced by `withZ` / `withZLean` (`:68, :74-84`; the lean cache key at `:76` must include the color mode). It defines:

```glsl
// enc 'gamma' (phases 1-5): stored = display-encoded gamma 2.2, unclamped above 1 in 'hdr'
// enc 'linear' (phase 6, optional): stored = linear light
vec3 cDec(vec3 s);          // stored -> linear light        gamma: pow(max(s,0), 2.2)      linear: s
vec3 cEnc(vec3 l);          // linear light -> stored        gamma: pow(max(l,0), 1/2.2)    linear: l
vec3 cLoad255(vec4 t);      // stored texel -> the passes' 0..255 gamma domain (today's base.rgb * 255.0)
vec4 cStore255(vec3 c, float a); // today's OUT: 'ldr' clamp(c,0,255)/255; 'hdr' max(c,0)/255 (no upper clamp)
```

Use gamma 2.2 to match `TONE.gamma` (`tone.js:16`), not the piecewise sRGB curve, so the JS twins stay exact.

**Upload (fixes B2).** In `'hdr'`, `upload(R, box)` (`:161-176`):
1. `texSubImage2D` the raster's bytes into `stage` (same arguments as `:167`, a different target).
2. Depth uploads unchanged (`:168-170`: `R32F` takes `RED/FLOAT`).
3. A **decode pass** (`FrameCodec.decode`, a new small program in `src/render/gpu/frame-codec.js`, built lazily per generation like compose's): it draws into the read slot's framebuffer with `drawBuffers([COLOR_ATTACHMENT0, NONE])`, scissored to the box, sampling `stage` with `texelFetch`, and writes `cEnc(pow(texel.rgb, 2.2))` (in `'gamma'` storage this is just `texel.rgb`). This is the sRGB (gamma 2.2) to linear decode once storage is linear, and it is the only change at the point where bytes enter. `counts.decodes++`.

The same rule covers the processor's layers: `lc` and `ov` stay RGBA8 *inputs* (`compose-gl.js:373-374, 426, 499`), because they are sampled, not rendered into. The compose shaders turn their bytes into stored values with `cEnc(pow(x, 2.2))` in `'linear'`, or take them as they are in `'gamma'`.

**Readback (fixes B3, B4).** In `'hdr'`, `toCpu(R, box)` (`:240-267`):
1. An **encode pass** (`FrameCodec.encode`) from the read slot's color into `rb`: `floor(clamp(cLoad255(t), 0, 255) + 0.5) / 255`, the same rounding the passes use (`post-gl.js:37`). `counts.encodes++`, and `counts.hdrClips++` when any value was above 1 (optional and debug-only: a 1 x 1 max-reduction, never read back on a normal frame).
2. `readPixels(RGBA, UNSIGNED_BYTE)` from `rb` (`:246` with a different framebuffer). Depth is unchanged (`:247-249`).

**Capture.** `capture()` (`:293-302`) reads the **presented** frame. After phase 2 that is the RGBA8 frame `L` written by the tone boundary (section 3.4), so it stays a plain `readPixels(UNSIGNED_BYTE)`. If it is asked of a frame whose newest slot is still HDR, it goes through the encode pass first. `GraphicsRenderer.capture` (`render-post.js:148-152`) asks `GpuCompose` for the frame it last presented, instead of `frameOf(dev)`. Note that today, with SSAA on, the picture shown is `G2`, not `F` (`render-post.js:321, 333`), so this also fixes an existing gap.

**Keeping HDR across a processor sync (optional, phase 2b).** A mid-frame `cpuSync` clips above-white values today and would keep doing so. A cheap exact fix: keep `rb` (the encoded bytes) on the card after a readback. On the next upload, the decode pass compares each staged byte with `rb`. Where they are equal, the processor did not touch the pixel, so it keeps the slot's HDR value; otherwise it takes the new byte. That is one extra `texelFetch` and no readback. Without it, frames that sync (`render-post.js:372-375`) show HDR clipped, and therefore a weaker bloom.

**Precision check (done for this spec).** Every byte level 0..255 survives byte -> half float -> byte exactly in both encodings. Gamma storage: 0 of 256 levels changed, worst error 0.062 of a level. Linear storage (`pow(k/255, 2.2)` rounded to half, then back): 0 of 256 changed, worst error 0.037 of a level. So with content at or below white, phase 1 changes nothing through the codec.

### 3.3 Linear light and emissive calibration

**Units.** Linear light, with 1.0 the diffuse white the game is tuned to today, so existing art is unchanged. Above 1.0 is only for light sources: emissives, lamps and their sums.

**Where linear math happens (phases 1-5, `'gamma'` storage).** A shader that adds light does `stored = cEnc(cDec(stored_or_lit_albedo) + light)`. Shaders that add none (most of today's) write exactly what they write now. That is the whole contract for step 3: the models pass (`src/flight/gpu-models-glsl.js`) adds the clustered lights' sum in linear, through the snippet.

**Emissive table, a new `src/render/emissive.js`** (the numbers in one place with a GLSL twin, as `tone.js` and `lighting.js:1-4` do):

| Key | Starting linear intensity | Applies to |
|---|---|---|
| `star` | 12 | The star's disc and corona core (the worlds and sky passes) |
| `glare` | 3 | The star's glare overlay core (`render-post.js:312`) |
| `beacon` | 4 | Blinking beacons (lighting.js blink) |
| `lamp` | 3 | Lamp polygons (the Beetle's `TAG.btsw` lamps, `docs/DECISIONS.md:176`; light-slot faces) |
| `strip` | 2 | LED floor and cab strips (the warm amber the bake README misses, `docs/lighting/README.md:76`) |
| `plume` | 1.5 | The thrusters' cores (blend-list adds) |
| `screen` | 1.2 | CRT and dash screens (just enough to bloom softly; HUD text excluded) |

These are starting values to tune with `tools/lighting-track-shots.mjs --step hdr` (section 5). They multiply the paint or light color in linear light. Half float tops out at 65504, so cap any one source at 64 (gamma encoding of 64 is 6.6) to keep blurred sums finite.

**HUD and UI stay display-referred.** The glass cab HUD drawn inside the frame (`render-post.js:347-361`) writes at most 1.0 and is never multiplied by an emissive. With the HDR bloom threshold at 1.0, HUD text stops blooming, which is a readability gain at 320 x 180 (it relates to the Grok Bot review's P1-4 and P2-1).

**Bloom threshold (fixes B6).** In `'hdr'`, `bloomGather` (`post-gl.js:275-290`) uses linear luminance with a soft knee, and keeps the max-per-block gather:

```glsl
vec3 lin = min(cDec(texel.rgb), vec3(64.0));                 // the firefly and half-float cap
float l = dot(lin, vec3(0.2126, 0.7152, 0.0722));            // TONE.luma (tone.js:18)
float r = clamp(l - uT + uKnee, 0.0, 2.0 * uKnee);           // quadratic soft knee around the threshold uT
float e = max(r * r / (4.0 * uKnee + 1e-5), l - uT);         // the light above the threshold, eased in
L = max(L, lin * (e / max(l, 1e-4)));                        // the max per block, as today (one-pixel lamps still bloom)
```

(`bloomPassHdr` in JavaScript is its twin for the tests.)

`picture-fx.js:6` grows HDR options: LOW `{ k: 0.7, thresholdLin: 1.0, knee: 0.5, passes: 2 }`, HIGH `{ k: 1.1, thresholdLin: 0.9, knee: 0.5, passes: 3 }`. The byte thresholds stay for `'ldr'` and for the processor (`post.js:100`). For phases 1-3 there is also a **legacy-equivalent** setting, `thresholdLin = (thr/255)^2.2`: 205 is 0.619, 190 is 0.523 and 180 is 0.465. That keeps the look close until the emissives are calibrated in phase 4.

### 3.4 Pass order (normative)

```
 HDR frame F (RGBA16F, extended gamma; linear in phase 6)
 1  scene: worlds, ground, sea, sky, models (+ step 3 lights), cab, layers, blend lists   [HDR; values may exceed 1]
 2  depth effects: haze (fog) -> light shafts -> DOF -> AO                               post-gl.js:73-149, render-post.js:363-371
 3  night vision (clamped to its own 0..1 look), shake shift, overlays (streaks, glare, lite, tint)   render-post.js:295-315
 4  [SSAA downsample F -> G2, also HDR: averages light]                                   post-gl.js:873-888
 5  HDR bloom: gather (linear luminance, soft knee, max per block) -> blur -> up (add in linear)
 6  exposure (uT.x; fixed per scene, optional slow auto-exposure, section 3.5)
 7  tone curve v2 (identity under the knee, today's shoulder to 1.0, new C1 tail above) = THE BOUNDARY:
      reads F/G2 (HDR) -> writes L (RGBA8, display-encoded), with the static dither when the palette is off
 LDR frame L (RGBA8, the size of the render scale)
 8  FXAA -> sharpening                                                                     post-gl.js:151-, 754-758 (unchanged shaders)
 9  motion blur (RGBA8 history; the blit is now RGBA8 to RGBA8)                            post-gl.js:847-866
10  palette and ordered dither (quantTables, unchanged)                                     compose-gl.js:111-134, 532-542
11  present (and capture reads L)                                                          compose-gl.js:548-563
```

Rules:
- **Step 7 always runs in `'hdr'`**, even with TONE MAPPING off: off means exposure 1 with a plain clamp, so the boundary still happens. In `'ldr'` the order is today's (`render-post.js:317-331`), except that FXAA, sharpening and motion blur move after tone as well (section 6, Q3).
- **`OUT` (`post-gl.js:53`) becomes `cStore255`.** In `'hdr'`, steps 1 to 5 never clamp above. Steps 2 and 3 keep their 0..255 arithmetic through `cLoad255` / `cStore255`, so their look is unchanged for content at or below white. Fog naturally dims an emissive behind it, and shafts and glare can now exceed white and feed bloom.
- **The compose clamps that encode the processor's byte behavior stay** in steps 1 and 3 for processor-made content (`compose-gl.js:64, 80, 97-99`). These are the processor's own sums, and they match its parity pages. New HDR sources never pass through them.
- `L` is a `GpuFrame` in `'ldr'` mode, the size of `G2` (or `F`), owned by `GpuPost` like `frame2` (`post-gl.js:692-697`), with `deferred = true` and no depth needed beyond what `quant` passes through (`compose-gl.js:133`).

**Tone curve v2 (fixes B7).** Keep `shoulder` exactly for x <= 1 (`tone.js:26-30`), so **every frame without over-bright light is byte-identical**, and append a C1 exponential tail:

```js
// tone.js: x > 1 only. The slope at 1 is today's (0.7617 with TONE's numbers), so there is no kink. The tail approaches 1 and never passes it.
export function shoulderHdr(x, T = TONE) {
  if (x <= 1) return shoulder(x, T);
  const y1 = T.white, d1 = shoulderSlope1(T);              // shoulder(1) = 0.93, shoulder'(1) = 0.7617
  return 1 - (1 - y1) * Math.exp(-d1 * (x - 1) / (1 - y1));
}
```

Measured output bytes (`round(y^(1/2.2) * 255)`) at linear input x:

| x | 0.9 | 1.0 | 1.05 | 1.1 | 1.25 | 1.5 | 2+ |
|---|---|---|---|---|---|---|---|
| today (clips at 1.094) | 237 | 247 | 251 | 255 | 255 | 255 | 255 |
| v2 | 237 | 247 | 250 | 252 | 254 | 255 | 255 |

The tail is short on purpose. On a 320 x 180 pixel picture, over-bright cores should read as white. The HDR range matters for what bloom spreads, for summed lamps, and for fog over lights, not for detail inside the light. `toneRgb` (`tone.js:32-38`) stays as the byte twin, and `toneLinear(rgbLinear, o)` is added as the HDR twin that `tests/tone-mapping.test.mjs` checks the shader text against. Fix the comment at `tone.js:25`.

### 3.5 Exposure

- Phases 1-5: exposure stays `P.exposure` through `toneUniform` (`render-post.js:328`, `tone.js:40`). The default is 1, so the look is unchanged.
- Optional (after phase 5): slow auto-exposure computed entirely on the card. A 1 x 1 log-average from the bloom chain's smallest copy, adapted over about 1.5 s and clamped to [0.6, 1.6] around 1. The tone pass samples it from a texture, so there is never a readback. Interiors such as the Beetle's cab at night must not "pump", so it is off unless a scene asks for it (section 6, Q5).

### 3.6 Palette, ordered dither, and the static dither when the palette is off

- **Palette on:** the boundary pass rounds to bytes with no dither (`floor(y * 255 + 0.5)`), so `quant` receives exactly what it does today. `quantTables` and `quantTextures` (`post.js:459-500`, `compose-gl.js:316-329`) are untouched, and the CPU and card stay one table builder.
- **Palette off (the default; `graphics.js:37`, `DEFAULTS` at `:61`):** the boundary pass adds a **static, screen-fixed, half-LSB ordered dither** before rounding: `floor(y * 255 + (B4[(P.y & 3) * 4 + (P.x & 3)] + 0.5) / 16)`, using the same 4 x 4 Bayer order as `post.js:389`, indexed by `gl_FragCoord` of the render-scale frame. It never changes per frame (the film grain stays the only per-frame noise), and it is visible only where the HDR frame carries sub-level detail: dark fog, corridor falloff, the night sky gradient.
- **At 1.5x and 2x render scale**, the dither cell is one *render* pixel, not one 320 x 180 pixel. It stays screen-fixed because `L` is in render-scale pixels. The 320 x 180 look is kept because the upscale (`graphics.js:29`) multiplies the pattern exactly.

### 3.7 CPU fallback parity

- `src/render/post.js` stays LDR and byte-based (`post.js:1-11`), and the processor path is unchanged.
- The twins that must stay aligned: `toneRgb` (bytes, LDR) to `FS.tone` in `'ldr'`; `toneLinear` (new) to the boundary pass in `'hdr'`; `quantTables` to `FS.quant` (unchanged); `bloomPass` (bytes) to `bloomGather` in `'ldr'`; and `bloomPassHdr` (new, Float32Array, tests only) to `bloomGather` in `'hdr'`.
- The parity page and `dev/gpu-frame-parity.js` run with `?gpucolor=ldr` for the "same pixels" claims, and add an `hdr` section that checks the frame against the twins within tolerances (section 5).
- The RENDERER note "GPU: ... SAME PIXELS" (`graphics.js:40`) stops being literally true once phase 4 calibrates the emissives (section 6, Q6).

## 4. Files to touch and the phased plan

| File | Change |
|---|---|
| `src/render/gpu/frame.js` | `colorModeFor`, `probeHdr`, `C_PLACEHOLDER` / `cGlsl`, `GpuFrame(gl, zMode, colorMode)`, slot format (`:122`), `stage` and `rb` targets in `size()` / `release()`, `upload` / `toCpu` / `capture` through the codec, `counts.decodes` / `encodes` / `hdrClips`, the `withZ` / `withZLean` cache key |
| `src/render/gpu/frame-codec.js` (new) | The decode and encode programs (and the optional sync-merge in phase 2b) |
| `src/render/gpu/context.js` | `dev.colorMode` (`:100`, `:111`), diagnostics |
| `src/render/gpu/compose-gl.js` | `HEAD` / `BLEND_HEAD` get `/*C_GLSL*/`; the `tone` pass becomes the boundary (HDR in, `L` out, a dither flag); `present` remembers the frame it presented; `warm()` (`:565-582`) also tries an `'hdr'` frame |
| `src/render/gpu/post-gl.js` | `OUT` to `cStore255`; `bloomGather` / `bloomUp` HDR variants; `bloom()` options (`:743-750`); `frame2` and the new `ldrFrame()` in the right modes; motion blur only on `L` |
| `src/flight/render-post.js` | `gpuTail` reorder (`:317-333`), `capture` (`:148-152`), sync accounting (`:154-160`) |
| `src/render/tone.js` | `shoulderHdr`, `shoulderSlope1`, `toneLinear`, the comment fix (`:25`) |
| `src/render/picture-fx.js` | HDR bloom options next to the byte ones (`:6`) |
| `src/render/emissive.js` (new, phase 4) | The emissive table and its GLSL twin |
| `src/flight/gpu-models-glsl.js` and the worlds and sky shaders (phase 4-5) | Emissive multipliers, then the clustered-light sum through `cDec` / `cEnc` |
| Tests and tools | `tests/gpu-frame.test.mjs`, `tests/tone-mapping.test.mjs`, `tests/gpu-post.test.mjs`, `tests/quantize.test.mjs` (unchanged and must pass), new `tests/hdr-frame.test.mjs`; `tools/lighting-track-shots.mjs --step hdr`; `dev/gpu-frame-parity.js` |
| Docs | `docs/lighting/README.md`: "Step 1b: the float frame"; `docs/TODO.md:37` (close the open item); a `docs/DECISIONS.md` entry by Claude |

### Phase 1: the float container, with LDR-identical output (one PR, M)
- `colorModeFor` and `probeHdr`, `dev.colorMode`, `?gpucolor=ldr|hdr`, and the codec (decode on upload, encode on readback and capture).
- Slots become RGBA16F in `'hdr'` and `OUT` becomes `cStore255` (no upper clamp). For this phase only, `bloomGather` reads `min(stored, 1)` (a `uLegacy` flag) so bloom is unchanged.
- The tone pass still runs in place, at the same point in the order. A **minimal boundary** (encode to RGBA8) happens right before the first LDR-only pass (FXAA, sharpening, motion blur or quant), whichever comes first. This keeps the order change for phase 2.
- **Exit:** goldens at or within 1 level of today (section 5, T1), no `gl.getError`, readback and capture bytes identical, and frame time within the noise.

### Phase 2: the boundary and the order (S)
- `L` frame, the tone pass as the boundary, FXAA, sharpening and motion blur after it, `capture` from the presented frame, and the static dither when the palette is off.
- Optional 2b: keep HDR across processor syncs (section 3.2).
- **Exit:** palette-on goldens identical to phase 1; palette-off frames differ only by the static dither pattern (T5); FXAA and sharpening goldens within tolerance.

### Phase 3: tone curve v2 (S)
- `shoulderHdr` in the shader and its twin. Without over-bright input it is a no-op (byte-identical), proven by T2.

### Phase 4: emissive calibration and the HDR bloom threshold (M; the deliberate look change)
- `emissive.js`, multipliers in the star, beacon, lamp, strip, plume and screen paths, and the bloom threshold switched from legacy-equivalent to linear 1.0 with a soft knee.
- The owner reviews `--step hdr` before and after shots (orbit, hangar, city at night, the Beetle's cab at night, outside at night, Mars) and decides on the numbers.

### Phase 5: lighting step 3 (clustered lights) on top (L; its own spec)
- The models pass adds a short sorted light list (the research doc's 16 x 9 x 16 grid) in linear, through `cDec` / `cEnc`. Sums above 1 reach bloom and the tone tail. **This phase is what the float frame exists to unblock** (`docs/TODO.md:39`). The existing card spotlight pass (`post-gl.js:949-958`) becomes HDR-aware by dropping its upper clamp, as a first proof.

### Phase 6 (optional): linear storage
- Switch `cGlsl`'s `enc` to `'linear'`. Audit every shader that blends in hardware (`grep -n "gl.BLEND\|blendFunc" src/render/gpu src/flight/gpu-*`) and every pass that mixes in the 0..255 domain (fog, DOF, SSAA averaging), and decide one by one whether to keep gamma-domain math (through `cLoad255`) or move it to linear. Do this only if phase 4's pictures show a need (for example, haze over lamps looking wrong).

## 5. Verification and visual regression test plan

| ID | Test | Where | Pass criterion |
|---|---|---|---|
| T1 | **Golden frames, LDR content** | `node tools/golden-run.mjs --shots --renderer gpu` with `?gpucolor=ldr` and `?gpucolor=hdr`, at 320 x 180, 1.5x and 2x | Phase 1: 0 pixels off by more than 1 level, and at most 0.5% off by 1 (from removing the rounding between passes). Palette-on frames: identical except pixels sitting exactly on a dither threshold (count them and report) |
| T2 | **Tone twin** | `tests/tone-mapping.test.mjs` | `toneLinear` equals the shader text's arithmetic; `shoulderHdr(x) === shoulder(x)` for all x <= 1; C1 at 1 (slope 0.7617 +/- 1e-3); monotonic; < 1 for all x; bytes at 0.9 / 1.0 / 1.1 / 1.25 / 1.5 = 237 / 247 / 252 / 254 / 255 |
| T3 | **HDR bloom threshold** | `tests/gpu-post.test.mjs` (stand-in card) plus `bloomPassHdr` twin | A field of 0.95 linear with one pixel at 4.0: no bloom outside the 4.0 pixel's blocks; a one-pixel lamp at 3.0 still blooms (max gather); nothing below threshold minus knee changes |
| T4 | **No float extension** | Stand-in card without `EXT_color_buffer_float`, and a real run with `?gpucolor=ldr` and `?gpuz=bytes` | `colorMode === 'ldr'`; no `RGBA16F` allocated; output byte-identical to today's goldens; the processor post runs as today |
| T5 | **Static dither and dark-fog banding** | `tools/lighting-track-shots.mjs --step hdr` scenes: the hangar, the Beetle's cab at night, city at night, plus a synthetic ramp from 0 to 0.02 linear across 320 px | With the palette off: the longest run of equal bytes along the ramp drops at least 4x versus `'ldr'`; two still frames are **byte-identical** (screen-fixed: grain off for this test); at 1.5x and 2x the pattern cell is one render pixel |
| T6 | **Readback and capture bytes** | `tests/gpu-frame.test.mjs` plus `warm()` | In `'hdr'`, `toCpu` and `capture` never call `readPixels` on an RGBA16F framebuffer; all 256 levels round-trip exactly; a stored 2.5 reads back 255; `capture()` returns the presented frame (`L`/`G2`) |
| T7 | **Upload path** | Stand-in card | No `texSubImage2D(UNSIGNED_BYTE)` targets an RGBA16F texture; boxed uploads (`upload(R, box)`) decode only the box |
| T8 | **Probe** | Stand-in card cases: incomplete framebuffer, blend error, readback mismatch | Each gives `'ldr'` and a diagnostics line |
| T9 | **Context loss** | `dev/gpu-parity.html` with a forced `WEBGL_lose_context` | The mode is worked out again; the frame is rebuilt; no throw; the next frame matches the before shot within T1 tolerance |
| T10 | **Cost** | `--measure` and the benchmark on the owner's card (a real card; SwiftShader numbers are for shape only, `docs/lighting/README.md:39, 80`) | Phase 1-3 total extra GPU time at most 0.3 ms at 640 x 360; frame memory as expected (RGBA16F slot pair: 0.88 MB at 320 x 180, 3.52 MB at 640 x 360, 14.06 MB at 1280 x 720) |
| T11 | **Processor syncs** | A frame with a giant's air layer (`tailOnCard_ok` false) | `counts.decodes`/`encodes` equal the uploads/readbacks; with 2b, a lamp's HDR value survives a sync (stored 3.0 before and after) |

## 6. Review questions and edge cases for Claude

1. **Storage encoding.** This spec ships extended gamma (`'gamma'`) in phases 1-5 and keeps linear storage as phase 6. Agree, or go straight to linear (more correct haze, blur and SSAA averaging, but every blended draw and the blend list's "add whole levels" behavior, `compose-gl.js:265-270`, changes on dark-over-bright pixels)?
2. **Boundary placement in phase 1.** Is it fine to put a temporary encode right before the first LDR-only pass in phase 1, or would you rather merge phases 1 and 2 into one PR?
3. **`'ldr'` order.** Move FXAA, sharpening and motion blur after tone in `'ldr'` too (one order everywhere, a small look change on the RGBA8 path), or keep today's order there for byte parity?
4. **Tone tail length.** The v2 tail reaches 254 at 1.25 and 255 at 1.5. Is a longer tail (detail inside lamp cores) wanted at 320 x 180, or is a short one right for the pixel look?
5. **Auto-exposure.** Leave it out (fixed `P.exposure`), or add the on-card slow version for exterior scenes only?
6. **Player-facing setting.** Is HDR automatic with RENDERER = GPU (this spec's choice), or a row on the GRAPHICS screen? Should the RENDERER note "SAME PIXELS" (`graphics.js:40`) change once phase 4 lands?
7. **Processor syncs.** Ship phase 2b (keep HDR where the processor didn't draw) now, or accept clipped HDR on frames that sync (`render-post.js:372-375`) until those paths move to the card?
8. **Night vision.** Keep it before bloom and clamped (this spec), or move it after the boundary as a display effect so lamps bloom green?
9. **Overlays.** Should the star's glare overlay (`render-post.js:312`) become an HDR source (`emissive.glare`) so it feeds bloom, or stay LDR (today's clamp at `compose-gl.js:99`)?
10. **Bloom copies.** Drop the bloom and blur copies from `RGBA32F` (`post-gl.js:593`) to `RGBA16F` to halve bandwidth? (The 64 cap keeps them in range.)
11. **Emissive numbers.** Are the starting intensities in section 3.3 a reasonable first pass for the owner's review, and should screens bloom at all?
12. **SSAA plus HDR memory.** At ULTRA (`graphics.js:56`, SSAA at twice as fine), the fine frame is RGBA16F too. Is 14 MB for a 1280 x 720 slot pair acceptable, or should SSAA's fine frame stay `'ldr'` with HDR only after the downsample (losing HDR averaging)?

---
*Grok Bot, 2026-12-21 02:09 PM CST (Central Time, Texas). Written from the repository at `6f1c24d`; no code was changed.*
