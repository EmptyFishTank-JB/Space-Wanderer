# The readback hunt (2026-12-29)

The rule: zero readbacks on the card path, nothing in a normal frame that brings anything back from the card or waits for it. During a climb in Mavis 1102's deep air
(boost, `renderer=gpu&gpuframe=1`), Chrome logged "GPU stall due to ReadPixels" on the owner's card, while the shot and cost tools said "readbacks 0". Those counters were
`stats.gpuFrame.readbacks`, which counted only the frame's own trips back (`frame.js toCpu`), and the audit probe (`tools/gpu-audit-lib.mjs`), which counted only `readPixels`, `getImageData` and a copy
into a canvas made `willReadFrequently`.

## The tool

`node tools/readback-hunt.mjs [--only climb,station,descent,galaxy] [--secs 60] [--trace 10] [--realgpu] [--json out.json] [--strict]`

- The probe (`tools/readback-hunt-lib.mjs huntProbe`) wraps every page API that can read back or wait: `readPixels`, `getBufferSubData`, `getImageData` (every canvas), `drawImage`
  of a WebGL canvas (or of a canvas a card picture was drawn into), `toDataURL`, `toBlob`, `convertToBlob`, `transferToImageBitmap`, `createImageBitmap` of a canvas, `tex(Sub)Image` from a card
  canvas, and the waits: `getError`, `finish`, `fenceSync`, `clientWaitSync`, `getSyncParameter`, `getQueryParameter`, `checkFramebufferStatus`, the program and shader queries,
  `getUniformLocation`, `getParameter`. Each call site is recorded with three stack frames, split into calls made inside the game's frame and calls made outside it, with when it first happened.
- `--trace N`: a Chrome trace of each scene's first N seconds. It counts the browser's own `GLES2::ReadPixels` and its command buffer's waits (`CommandBufferHelper::Finish`) per frame,
  which nothing in the page sees. It also gives the browser's GPU feature status (`2d_canvas`: whether 2D canvases are on the card).
- The scenes: **climb** (tools/climb-probe.mjs's: -30 km in Mavis 1102's air, nose up 70 degrees, W and Space, the boost tapped when ready), **station** (3 km out, drifting in),
  **descent** (Earth, 25 km, 30 degrees down at 1.2 km/s), **galaxy** (the map, turned).
- On SwiftShader it passes the flags that make every pass act as on a real card (`gpuground`, `gpusea`, `gpufx`, `gputrack`, `gpureal`), as `tools/gpu-audit.mjs` does.

## What it found (SwiftShader; frame times are SwiftShader's)

| where | what | how often | done |
|---|---|---|---|
| `render-post.js gpuTail` (`card-picture.js`) and `app.js film` | the card's canvas copied into a 2D canvas (`drawImage`): the flight's picture into `pic('card')` 320x180, then the film look's into the page's canvas 640x360 | 2 a frame, every frame of every flight scene; 1 on the galaxy map (the held picture), plus the map's own GL canvas into its 2D canvas (`mapgeo-gl.js`) | A copy on the card while the browser keeps the 2D canvas there. It is a `ReadPixels` where the canvas is on the processor: on SwiftShader (`2d_canvas: unavailable_software`) the trace shows 1.9 `GLES2::ReadPixels` and 1.9 waits a frame. Never read now: the page's canvas and `pic()`'s card-side canvases are made `willReadFrequently: false`, so a read can't make the browser move them to the processor. App.js no longer reads the card's canvas when the card left an effect undone (below). Counted where the target is a processor canvas (`cardToCpu`). |
| `app.js picturePasses` / `motionBlur` | `getImageData` of the card's canvas, and its picture copied into the 8x8 processor canvas, in any frame whose card frame left bloom, FXAA, sharpening, the palette or the motion blur undone (a pass that failed, a frame the processor drew, the first frames); and the next frame took the processor's canvas, so the card's picture was copied into memory | on a state change, then back | A miss of 1 or 2 frames keeps the card's canvas and leaves the effects out of those frames. Only `CARD_MISS_FRAMES` (3) misses in a row move the picture to a canvas in memory. Counted (`cardReads`, `cardToCpu`) if it happens. |
| `compose-gl.js` present, shift, tone, quant, overlays; `handoff-fade.js setHand` | `getUniformLocation` every frame (2 to 3 in flight, 8 more in the descent from the sea and ground passes) | every frame | Looked up once per program. |
| `gl-check.js glError` keyed by `${box[2]}x${box[3]}` (terrain, ground, sea) and by `meshes.size` (models) | `getError` (a wait for the GPU process) for 8 draws of every new key; a box's size changes each frame in a climb or descent, and the keys' map was cleared at 64, so it never stopped | every frame in a climb or descent | A pass's budget: 64 clean asks over all its keys, then none until an error re-arms it (`GL_CHECK_BUDGET`). The three box keys no longer carry the box. |
| `frame.js toCpu` on Earth's descent | the frame back to the processor for the ground (`syncs: ['ground']`) | every frame | SwiftShader only: a software card draws the near ground on the processor unless `?gpuground=1`. It was already counted in `gpuFrame.readbacks`. |
| `gpu-flora.js` | four programs compiled and linked inside a frame (`getShaderParameter`, `getProgramParameter`) the first time the flora's files and the ground meet | once, on that state change | Not changed: it should be a warmer (`context.js onWarm`, polled with `KHR_parallel_shader_compile`), but its files arrive late. Left for the flora's owner. |
| `gpu-flora.js bakeSome` | `getParameter(FRAMEBUFFER_BINDING, VIEWPORT)` while impostors bake | a few frames | Answered from the client's cache in Chrome; left. |

Nothing in any scene called `readPixels` (other than the processor-ground fallback above), `getBufferSubData`, a sync, `finish`, `toDataURL`, `toBlob` or `createImageBitmap`
inside a frame. None of the HUD, aft feed, haptics, minimap, redline, cloud HUD, rover screens or gusts read anything back in these scenes. The tools' own captures happen between frames.

## The counters now

`src/render/gpu/readback-watch.js` wraps the readback and wait calls on the card's contexts (the flight's, `context.js`, and the map's, `mapgl.js`): `readPixels`,
`getBufferSubData`, `clientWaitSync`, `getSyncParameter`, `finish` and `getError`. It counts them only inside the game's frame (`app.js` brackets it). `frame.js` makes its own
counted trips inside `quiet()`, and a tool's measuring read can use `window.__swReadbackQuiet`. App.js and render-post also note the card's picture copied into a processor canvas, and a read
of a canvas on the card. Each frame's `stats.gpuFrame` takes in everything since the last frame's end:
`readbacks += strays` (anyone's `readPixels`, a buffer read, a copy into a processor canvas, a read of a card canvas), `readPixels += strays.readPixels`, and `waits`,
`glErrors` and `strays` (with sites). The shot and cost tools, and the audit's `game` column, print those, so a readback from anywhere shows up there.

`tests/readback-free-frame.test.mjs` checks:
- the watch's counting;
- the getError budget;
- every call site in `src/` of an API that can read back or wait, against a list that says why each one isn't in a normal frame (a new site fails until it is listed);
- in the real game on SwiftShader, open flight on the card path: no frame calls any of those APIs, `getError` is asked in at most 10% of frames, `stats.gpuFrame.readbacks` and
  `readPixels` stay 0, and a `readPixels` slipped into a frame shows up in `stats.gpuFrame.readbacks`.

## What still needs a real card

The owner's stall is most likely one of the two `drawImage` copies of the card's canvas landing in a 2D canvas the browser had put on the processor. The browser moves a canvas whose
reading was left undecided to the processor after a read, and it also drops canvases from the card when it is short of card memory or canvases. The first cause is closed off now; the second
can't be ruled out from the page. To check on the owner's card, run `node tools/readback-hunt.mjs --realgpu --trace 15 --only climb --secs 600`, which prints `2d_canvas` and the browser's
`GLES2::ReadPixels` per frame (0 is the goal).

The way to make it impossible, whatever the browser does with 2D canvases: stop copying the card's picture through 2D canvases at all. Show the card's canvas on the page (an
`ImageBitmapRenderingContext` fed by `transferToImageBitmap`, which is zero-copy) under a transparent UI canvas. That changes the page's layers and every tool that reads the page's
canvas (`toDataURL` of the biggest canvas), so it is a decision for the owner.
