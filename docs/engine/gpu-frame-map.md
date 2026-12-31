# The card's frame, mapped

The smoothness push (owner, 2026-12-30: "making the engine stronger and ultra efficient"). This round is about the card frame's architecture as a whole: what one frame asks of the
graphics card, pass by pass, in six typical scenes, and the overhead that can go with the picture kept bit for bit the same. The other rounds own the shaders themselves (the sea, the
clouds, the giants, the sky lighting, the reflections, the grading, TAA, the rings); this one stays in the shared layer: `src/render/gpu/frame.js`, a new state cache
(`src/render/gpu/state-cache.js`), and two stream fixes in passes nobody else is on (`gpu-sky.js`, `gpu-fx-draw.js`).

All numbers here are SwiftShader's (`?gpureal=1`: every pass as on a real card). The counts are exact and the same on any card; the times are SwiftShader's and say nothing about the RTX
3060 Ti. The real card's numbers come from the commands at the end.

## Measuring: `tools/gpu-frame-audit.mjs`

The real game at 1X on the HIGH preset (grain, fringes and dark corners off: the grain is random every frame), the clock held so every counted frame is the same frame. A probe installed
before the game's first module wraps every WebGL2 call on the prototype and counts it per pass (`tools/gpu-frame-audit-lib.mjs`). A pass is the span from a `GpuFrame.begin` to its
`commit`, named after the function and file that called `begin`. Outside such a span, each `useProgram` and `bindFramebuffer` names the span after its own caller (the post passes, the
composer, the galaxy map's canvas).

Per pass and frame it counts:

- draws, instanced draws, vertices, and the full-screen passes (non-instanced draws of at most 6 vertices) with their pixels and their sizes and targets;
- program switches, texture binds, `activeTexture`, framebuffer binds, vertex arrays and array buffers, with the ones that change nothing (**redundant**: to what was already bound);
- the fixed-function state calls (enable, disable, blend, depth, masks, viewport, scissor, clear values, `drawBuffers`, `pixelStorei`) and the redundant ones;
- uniform calls and their bytes, UBO binds, buffer uploads (bytes, reallocations: `bufferData` on a buffer that had storage), texture uploads (bytes), blits (pixels), clears, queries
  (`getParameter`, `get*Location`...), `getError`, and every other call;
- uploads by call site (`file:line`), the render targets drawn into (their formats and sizes), and every live texture and renderbuffer (format, size, bytes);
- on a card with `EXT_disjoint_timer_query_webgl2` (`--gputime`, on by default with `--realgpu`): each pass's own GPU time, one query a span, read back when ready, never waited for;
- the frame's pacing over a few seconds with the clock running: median, p90, p99 and the worst of the callback's time and of the frame-to-frame interval, and the frames over 16.7 ms.

`--ab` switches the engine's frame-architecture changes (`ENGINE` in `state-cache.js`) off and on in the same page, from the same held frame: counted both ways, and the picture captured
off, on, off, on. The two off pictures give the noise floor (a scene still settling: the eye adapting, a model streaming in), and the second off/on pair is the comparison. The pacing
window runs both ways too.

```
node tools/gpu-frame-audit.mjs [--realgpu] [--ab] [--only deep,station,rocky,galaxy,coast,mavis] [--frames 4] [--seconds 4] [--engine on|off] [--json out.json] [--md out.md] [--shots DIR]
```

The six scenes, two systems (two page loads):

| scene | what | system |
|---|---|---|
| `deep` | deep space: the ship in open flight 60 radii out from p4, looking away from the worlds (stars, the galaxy's band, the HUD) | mw1:0.-1.-1.4 |
| `station` | station approach: a free camera 2.5 km off the station, its traffic coming and going, the world behind it | mw1:0.-1.-1.4 |
| `rocky` | low over the rocky world p4: 30 m up by day (ground, rocks, haze, the ship's shadow) | mw1:0.-1.-1.4 |
| `galaxy` | the galaxy map (3), its camera turned a little every counted frame (it draws only when its view changes) | mw1:0.-1.-1.4 |
| `coast` | Tamsin's coast (pw), 40 m up over the shallows looking at the shore, mid-morning | mw1:-1.0.0.11 |
| `mavis` | inside Mavis 1102: cruising level 14 km over the giant's haze, its decks round it | mw1:-1.0.0.11 |

## The frame as it was

A flight frame is a chain of passes over the one shared frame (`frame.js`: two slots, each RGBA16F color + R32F depth at the picture's size, and one DEPTH32F renderbuffer):

1. **sky** (`gpu-sky.js`, a full pass: writes every pixel, so it copies nothing): one full-screen triangle, then the stars as points (the fixed ones sent when their key changes,
   the moving ones every frame).
2. **the world passes** that apply: worlds (`gpu-worlds-draw`), a giant (`gpu-giant-draw`), rings, ground, sea, the air (`gpu-air-draw`: a march of layers into its own small targets, then
   one pass over the frame), effects (`gpu-fx-draw`), models (`gpu-models-draw`), lamps and the rest. Each is `begin` (the newest slot copied into the other: in a frame's chain, the whole
   picture, color and depth, two blits), its draws inside its scissor box, `commit`.
3. **the post** (`post-gl.js`): the world-depth snapshot, bloom (gather into a 1/2 or 1/4 size RGBA32F copy, then a pyramid of RGBA16F copies down to 10 x 6 and back up: 24
   small full-screen draws), then three full-frame passes, the tone boundary into an RGBA8 frame, and the composer's present onto the canvas.

What one frame asked, before (switches off), SwiftShader, the clock held:

| scene | calls | redundant | draws | full-screen passes (px) | programs | texture binds | fb binds | state calls | uniforms | blit px |
|---|---|---|---|---|---|---|---|---|---|---|
| deep | 1018 | 159 | 37 | 32 (567,798) | 36 | 216 | 50 | 198 | 86 | 748,800 |
| station | 1160 | 192 | 82 | 31 (640,877) | 36 | 243 | 47 | 175 | 134 | 633,600 |
| rocky | 929 | 160 | 35 | 31 | 35 | 210 | 45 | 190 | 83 | 518,400 |
| galaxy (map turning) | 288 | 65 | 15 | 3 | 9 | 3 | 3 | | 63 | 0 |
| coast | 1305 | 200 | 45 | 34 | 46 | 230 | 58 | | 120 | |
| mavis | 1170 | 183 | 76 | 74 (958,985) | 66 | 99 | 84 | | 130 | 403,200 |

(Blanks: not split out in that run; the full per-pass tables are in the appendix.)

What stands out:

- **One call in six changed nothing**: 159 to 200 redundant calls a frame, mostly state (enable/disable, blend, masks) set again by each pass, texture units bound to what they held,
  and the same program used twice in a row in the bloom chain (12 a frame).
- **Texture binds came in pairs that cancel**: `post-gl` binds the frame's color and depth before each small pass and binds null after it (so no later pass samples what it draws into),
  and the next pass binds the same two again: 142 binds for 24 draws in the bloom chain alone. `frame.js commit` does the same for every pass's inputs. None of these is redundant on its
  own; together they do nothing.
- **The slot copy moved more pixels than the shading did**: in deep space 748,800 pixels of blits against 567,798 of full-screen passes. Every pass in the chain copies the whole
  picture (color and depth) even when it draws 36 pixels (the worlds and the rings out there).
- **Per-frame garbage**: the sky's moving points went up as `new Float32Array(...)` and a `bufferData` every frame (110 to 160 KB a frame, a new buffer storage each time); the effects'
  discs, lines and rings each a new `Float32Array` copy a frame.
- **Memory**: 400 to 500 MB of textures. 256 MB of it is the models' 8192 x 8192 RGBA8 atlas (`gpu-models.js ATLAS_SIZE`: chosen so the built drum's 4096 hull atlas and its mips fit),
  2 x 32 MB the worlds' 4096 x 2048 maps, 2 x 36 MB the ground's 256 x 256 x 109 material arrays (with mips), 24 MB an RGBA32F 1024 x 1527 table, and the air's records (RGBA32F arrays
  at 107 x 60 x 25) in a giant. The frame itself is small: 2 x (RGBA16F + R32F) at 320 x 180 plus DEPTH32F, about 1.6 MB.
- **Uniforms are few**: 83 to 134 calls a frame, about 1.3 KB.
- **Zero readbacks everywhere except the coast**, where the frame reported 2 readbacks and 2 processor pictures sent up a frame (`render-post.js:277` `flushLayers` and `:1745`
  `lensFor`: the whole raster, 460,800 bytes each). Something at the coast was drawn by the processor on SwiftShader; the tool now prints the frame's `syncs` and the passes left on the
  processor (`gpuSkippedList`) so the real card's run says whether it happens there too.

## What changed (the same pixels)

Each change is behind a switch in `ENGINE` (`state-cache.js`), all on by default: `--ab` compares them off against on, and `?statecache=0` starts with the cache off.

### The state cache (`cache`)

`cacheGl(gl)` puts own-property wrappers on the card's context and the map's (`context.js`, `mapgl.js`, next to the readback watch) and keeps a shadow of the state each call sets:
the program; the active unit and each unit's binding per target; the draw and read framebuffers (`FRAMEBUFFER` sets both); the vertex array; the array buffer; every capability's
enable; viewport and scissor; `blendFunc`/`blendFuncSeparate` as one four-value state and the two blend equations as one; blend color, depth function and mask, color mask, cull face,
front face, clear values, polygon offset; `drawBuffers` and `readBuffer` per framebuffer (they are its own state); `pixelStorei` per parameter. A call that would set what is already set
is not sent. The element buffer (the vertex array's own state) and the uniform buffer's generic point (moved by `bindBufferBase`) always go through. Deleting a bound object forgets it
(GL unbinds it), a lost and restored context forgets everything, and unknown state is never skipped.

### Held unbinds (`unbind`)

`bindTexture(target, null)` is held back instead of sent. If the unit is bound to something else before anything could see it, the unbind is dropped. Otherwise it is made real
(each on its own unit, the active unit put back) before every draw, clear, blit, `readPixels`, texture upload or parameter, framebuffer attachment, `getParameter`, `getError` and
`finish`. At every draw the units hold exactly what the code asked for, so the protection against sampling what a pass draws into is kept. The calls in between are fewer: the
color/depth pairs above cancel out.

### The slot copy by box (`boxes`)

In a frame's chain, `begin` copied the whole picture into the write slot so the pixels outside the pass's box come along. Now the frame keeps the region where the two slots differ
(`GpuFrame.dirty`): the box the last pass drew, grown by uploads, and the whole picture wherever that is not known for sure. `begin` copies only that region. "Not known for sure"
covers:

- the first pass and a size change;
- after a full pass (which copies nothing and writes everything);
- after a pass that touched the scissor (its box or its test) between `begin` and `commit`. The state cache keeps a scissor epoch that every such call moves, even a skipped one, and
  a pass that turns the scissor off and draws everywhere (the sea's cloud layers) is caught by it;
- after a slot made the newest from outside (`F.cur = ...` in `walk-card.js` and `post-gl.js`: `cur` is now a setter that marks everything);
- outside a chain (not deferred: the old box copy, as before);
- on a context without the cache (a test's stand-in), and with the switch off.

A pass that draws only inside its own scissor box leaves the slots different only there, so the copy is exact.

### Streams without garbage (`streams`)

The sky's moving points are copied into one scratch `Float32Array` kept between frames and sent with `bufferSubData` into storage that grows by doubling (`gpu-sky.js stream`). The
effects' discs, lines and rings are converted from their float64 lists into one kept scratch array instead of a new one per list per frame (`gpu-fx-draw.js f32`). The floats are the
same, so the pixels are too.

### The result

SwiftShader, the clock held, switches off → on. The pictures are compared from the second off/on pair; the noise floor is the two off pictures:

RESULTS_TABLE

Frame times on SwiftShader are not the card's and move with the machine's load (other suites were running); the RTX run below is the measurement that counts. What can be said
without it: the calls removed are calls the browser no longer validates and serializes into the GPU process (Chrome's WebGL costs in the order of a microsecond per call on the main
thread), and the per-frame typed arrays no longer feed the collector.

## Measured and left as they are

- **A uniform buffer for the per-frame values** (camera, sun, time, exposure): 83 to 134 uniform calls a frame in all, about 1.3 KB, spread over 24 to 66 programs. A UBO would save a
  few dozen calls a frame and needs every pass's shader changed, while the shader rounds are editing those same shaders. Not worth it now; the audit will show it if that changes.
- **Merging full-screen passes**: the three full-frame post passes each read neighbors of the one before (FXAA, sharpening) and round to bytes between them as the processor does, so
  merging them changes the pixels; the bloom pyramid's levels depend on each other; the air's march layers depend on each other by design. The post belongs to the grading round
  beyond its binding layer.
- **Texture arrays and atlases to cut binds**: after the cache, 67 to 121 texture binds a frame are left, each a different texture. Arrays would mean shader changes in other rounds'
  passes for a few dozen calls.
- **Instancing**: the models are already instanced (one instanced draw a mesh: 46 at the station with traffic); the effects are instanced; the rocks and plants are tables. The station's
  46 draws could become one with `WEBGL_multi_draw` in `gpu-models-draw.js` (the sky lighting round's file): a note for that round.
- **Render-target formats**: the frame's RGBA16F color is the float frame's own (docs/float-frame), its R32F depth the exact float the processor has, the bloom gather's RGBA32F copies
  hold sums the processor makes in float64. Narrowing any of them changes the pixels. The memory is in tables and atlases, not targets: the 256 MB models atlas is a choice made for
  the drum's hull atlas (`gpu-models.js`), the ground's material arrays carry mips.
- **The ground's per-frame upload** (`gpu-ground-draw.js:210`, 245 to 370 KB a frame): the rings' records are camera-relative, so they change every frame the camera moves. Skipping
  them when nothing moved would help only a still camera.
- **Early depth or stencil rejection for the heavy full-screen passes**: the passes already shade inside their scissor boxes (the worlds and the rings in deep space shade 36 pixels;
  the air and the sea shade only where they are, their own shaders deciding). A stencil mask would mean a stencil attachment on the frame and every heavy pass changed, in the shader
  rounds' files. Measure first: the real card's per-pass GPU times (below) say which passes cost.

## On the real card

The coordinator's RTX 3060 Ti run (each under 8 minutes; split with `--only` if one goes over):

```
node tools/gpu-frame-audit.mjs --realgpu --ab --json docs/engine/gpu-frame-map/rtx-ab.json --shots docs/engine/gpu-frame-map/rtx
node tools/gpu-frame-audit.mjs --realgpu --ab --only deep,station,rocky,galaxy --json rtx-home.json
node tools/gpu-frame-audit.mjs --realgpu --ab --only coast,mavis --json rtx-giant.json
```

`--ab` gives, per scene: the counts off and on, the pixels off against on (with the noise floor), the pacing (callback and interval: median, p90, p99, worst, frames over 16.7 ms)
with the switches off and on, and each pass's GPU time (timer queries; the switches on). `--engine off` runs the pacing and GPU times with everything off, for a run without `--ab`.

## Guards

- `tests/gpu-state-cache.test.mjs`: the cache skips only calls that change nothing; per unit and target; draw and read framebuffers apart; the element buffer never skipped; the blend
  forms shared; `drawBuffers`/`readBuffer` per framebuffer; deletes, a lost context and the switch; held unbinds dropped or made real before a draw (the units at each draw replayed from
  the call log); both contexts cached.
- `tests/gpu-frame-boxes.test.mjs`: a chain copies the whole picture first and then only the last pass's box; the whole picture again after a pass that touched the scissor, a full
  pass, a slot made newest from outside, or an upload; outside a chain and with the switch off, as before.

## Appendix: the passes, scene by scene (switches on)

APPENDIX
