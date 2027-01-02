# The GL probe, and the exposure strip's WebGL error 1282

## The bug

On the owner's RTX 3060 Ti (Chrome, ANGLE on Direct3D 11, main `7ba2ffcf`), `node tools/grade-shots.mjs --realgpu --only strip` (the exposure strip: the station's lit hangar hall,
then a cut to sunlit ground on p4) logged

    console warning: The near ground shader failed three times in a row: the processor draws the ground until a reload. Error: WebGL error 1282 drawing the near ground
    console error: terrarium: render error Error: WebGL error 1282 reading the GPU frame back

It reproduces on SwiftShader in the container too: the same two messages, with the default HIGH preset and volume clouds. (The Earth scenes that passed on the RTX probably drew no
effects after the near ground, as far as a reading of the code tells; not checked on the card.)

## The cause

The probe (below) named the failing call on its first run:

    gl probe: WebGL error 1282 at drawArraysInstanced(1, 0, 2, 140) (src/flight/gpu-fx-draw.js:130):
      uAirL (sampler2D) on unit 2 reads tex#31 R8UI 64x64: a float sampler on an integer texture;
      uAirT (sampler2D) on unit 3 reads tex#32 R8UI 64x64: a float sampler on an integer texture

The effects' disc, line and ribbon programs, and the overlays', declare the air's fog map (`uAirL`, `uAirT`, units 2 and 3: `gpu-fx-glsl.js AIR_FOG`, from "Lasers, trails and far ships
in a giant's air"). Their drawers bound the fog map only when there was air (`if (A) { ... }`) and otherwise left units 2 and 3 as they were. After the near ground has drawn, those units
hold its grains: R8UI integer textures (`GROUND_SAMPLERS` uBroad 2, uRockGrain 3). A draw checks every active sampler against what its unit holds, whether or not the shader reads it
this frame (`uAirG.w` was 0). A float sampler on an integer texture makes the draw INVALID_OPERATION (1282), so the draw is refused and the far ships' lines (the 140 instances) are not drawn.

The near ground was blamed because it asked next. `gl-check.js` asks a pass about errors only at its first draws. By the cut to p4 the effects had used their checks in the hall, so the
error stayed on the context until the ground's first draw of a new key asked for it, three frames running, and the ground gave itself up until a reload.

The frame's readback (`GpuFrame.toCpu`) saw the same fault. The ground's recovery brings the frame back (`needCpu`), and later in the frame the effects and overlays draw again with the
same units. Each refused draw leaves another 1282, and the frame's readback was the next thing to ask. A context can also hold a flag from the browser's own checks and one from the driver
for one fault. Nothing was wrong with the readback.

## The fix

- `gpu-fx-draw.js bindAir(gl, A)`: the fog map's two textures where there is air, otherwise `null` on both units. An empty unit reads (0, 0, 0, 1) and no draw is refused for it. The
  effects and the overlays both go through it (`tests/gl-probe.test.mjs` checks that every drawer whose programs have `uAirL` does). It costs two binds a pass; the state cache
  (`state-cache.js`) holds back an unbind until a draw could see it, and drops it when the unit is bound again first.
- `gl-check.js glError`: when a check finds an error, the other flags left on the context are drained with it (`drainGl`), so one fault fails one pass, not the next one to ask as well.
  A clean check costs what it did.
- `gpu-ground-draw.js`: after three failures in a row the processor draws the ground, and the card is tried again after `GROUND_RETRY.first` frames (120, about 2 s). After each further
  failure the wait doubles, up to `GROUND_RETRY.max` (3600, about a minute). A success starts the count again (`The near ground is back on the card.` in the console). Before, the ground
  was given up until a reload, even when the error was another pass's.

The other passes keep their three strikes until a reload. Their errors are their own more often, and each would need its own fallback retried.

## The probe

`?glprobe=1` (dev only; `src/render/gpu/gl-probe.js`, put on the flight's context by `context.js` after the state cache). It wraps every call on the context except the queries, and
calls `getError()` after each one. For each of the first 8 calls that fail it keeps a report, and it logs `gl probe: WebGL error N at call(args) (src/...:line[, pass])`: what looks
wrong, then the whole state as JSON. It reports:

- the current program, whether it is linked, and what `validateProgram` says;
- every active sampler uniform with its type and unit, and what is bound on that unit for each target (2D, 3D, cube, 2D array), with the format and size where the probe saw the texture made;
- **two samplers of different types on one unit**; **an integer sampler on a non-integer texture, or the other way round**; **a texture that is read and also attached to the draw
  framebuffer** (a feedback loop);
- the uniform blocks' bindings and buffers (no buffer, or a range smaller than the block);
- the vertex array's enabled attributes with no buffer; active transform feedback; a bound pixel pack or unpack buffer;
- the draw framebuffer's attachments, status and draw buffers.

The error is handed back to the next `getError()`, one flag for each kind of error as a context keeps them, so the game behaves as it would have. Reports are also on `window.__glProbe`.
`probePass(name)` and `labelTexture(t, name)` add a pass's name and a texture's name to the reports. Nothing calls them yet; they are free when the probe is off.

Off (the default), nothing is wrapped and nothing is asked, so it costs nothing and adds no readbacks. On, it is slow (a wait for the GPU process after every call), so use it to find a
fault, never to time a frame.

`tools/grade-shots.mjs --probe` turns it on and prints the probe's lines in full. `--set id=value,...` puts graphics settings over every scene's (for example `--set aa=taa,ao=true`).

Swept on SwiftShader after the fix, with the probe on and no `gl probe:` line: strip, mavis, sunset, under, ship and concourse on HIGH (the last two are the walk and its card path),
then strip, ship and mavis with `--set aa=taa,ao=true`. Before the fix the strip logged the two errors above, with the probe's report on every frame that drew far ships' lines.

## To confirm on the RTX

    node tools/grade-shots.mjs --realgpu --only strip --out %TEMP%\strip-fix
    node tools/grade-shots.mjs --realgpu --only strip --probe --out %TEMP%\strip-probe

The first should log neither the near ground's warning nor the terrarium's render error. The second should print no `gl probe:` line. If it prints one, that line names the call and
why it failed.
