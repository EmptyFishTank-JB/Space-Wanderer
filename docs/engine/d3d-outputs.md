# One color output a program on Direct3D 11

*2027-01-01/02, branch `claude/wip-d3d-outputs` (after D3D rounds 1 to 3, `docs/engine/d3d-shaders.md`). Code: `src/render/gpu/frame-pack.js`. Tools: `tools/fxc-wine/draw-time.c`, `tools/d3d-variants.mjs --dump --q`, `tools/d3d-pack-exact.mjs`, `tools/d3d-pack-cost.mjs`. Tests: `tests/d3d-outputs.test.mjs`, `tests/d3d-pack-syncs.test.mjs`.*

## The problem

Round 3 left the owner's Direct3D 11 loading screen at 48 s (from 242 s), its longest steps the passes' first draws: ANGLE's D3D11 backend compiles a program's pixel shader at link time for its **lowest output alone** (`GetDefaultOutputLayoutFromShader`), and a draw whose layout differs (the attachments attached, enabled in `drawBuffers` and written by the program) has another pixel shader generated and compiled with FXC **inside the draw**, on the browser's GPU thread, alone, every page's drawing stopped. Every frame pass writes the frame's color and its depth (`oColor`, `oDepth`: two targets), so every one paid for its pixel shader twice, the second time where nothing else could run. The programs first drawn in play paid in play: a hitch the length of a build.

Measured here with the local Direct3D 11 (ANGLE's D3D11 backend from Electron 33 and Microsoft's FXC under Wine, about 1.8x the owner's times): `tools/fxc-wine/draw-time.c` links each program, draws it once into a framebuffer of the layout its pass uses and reads the FXC proxy's log for the compiles inside the draw. The game's programs with more than one output (`tools/d3d-variants.mjs --dump`, 76 layouts), FXC inside the first draw, ms here:

| program | chars | in the loading screen | FXC in its first draw |
|---|---:|---|---:|
| the clouds' march (sea clouds) | 56,266 | no: first drawn in play | **53,921** |
| the far sea | 55,282 | yes | **42,738** |
| the near sea's mesh | 54,557 | no: first drawn in play | **38,566** |
| the hole | 26,036 | yes | 15,925 |
| the giant | 30,304 | yes | 15,575 |
| the ground (and its effects variant) | 34,459 | yes | 14,669 (13,973) |
| the far ocean | 36,727 | yes | 10,955 |
| the clouds' volume's depth draw | 21,619 | no | 8,679 |
| the near sea's nodes | 24,002 | yes | 7,780 |
| the fogs' pass | 27,441 | no | 7,683 |
| the models | 40,960 | yes | 6,072 |
| the worlds | 14,463 | yes | 5,447 |
| the air's march (six outputs) | 35,607 | yes | 4,711 |
| the air's over pass | 25,311 | no | 4,099 |
| under the water, the lakes, the rock pool, the rings, the cities, the station's props, the streets, the sky, the post passes (17), the compose passes (6), ... | under 18,000 | mostly no | 20 to 1,400 each |

Those drawn in the loading screen summed to about 120 s of FXC here, one after another (about the owner's 30 s of draw-time builds, since his card's builds ran partly over the others' links); those drawn first in play were single hitches of up to 54 s here (the march: about 30 s on the owner's card, within reach of Chrome's GPU watchdog, which resets the driver). Binding the framebuffer before the link changes nothing (round 3), and draws in other contexts do not help: every WebGL context's commands run on the one GPU thread of the browser's GPU process.

## The remedy: a program has one output where it is drawn

`src/render/gpu/frame-pack.js`, on where the loop rule is Direct3D (`setLoopRule`: a Direct3D renderer or one whose name is not known), `?outpack=1` / `?outpack=0` forcing it either way. On the OpenGL backend (the Electron build's default) and everywhere else the passes are as they were, to the bit.

- **Packed frame passes** (`packFrameOut`, `packBegin`, `packEnd`). A frame pass's program is built with its two outputs made plain variables and one RGBA32UI output written after its own `main` (renamed `framePassMain`): the color as four half floats (what the RGBA16F slot holds), the depth's float32 bits (`zDecode`: bit for bit the raster's 1/z in either depth mode) and the color as four bytes (what the RGBA8 slot holds). The pass draws into the frame's pack target, which has **the frame's own hardware depth buffer attached**, so its depth test, its early rejection and its sorting are as they were (the far sea still fills only what the mesh left; no `gl_FragDepth`, no lost early depth test). `packEnd` then unpacks the texels it wrote into the slot (two small programs, the color's and the depth's, **one output each**: no second build either), and the pass goes on there with its blended draws. A texel the pass did not write keeps the clear's marker (its depth bits all ones, a NaN no depth is) and the slot keeps what `begin` copied. Blended draws stay on the slot with the program as it is, drawn into the color alone (`[ATTACHMENT0, NONE]`: its link's own layout): the models' creatures fading in, the props' clear glass and the streets' lamp pools keep a second, unpacked program for those draws.
- **One output of two** (`keepOnly`, `zOnlyFs`, `colorOnlyFs`). A program whose one output is at location 1 links with the layout `[ATTACHMENT1]`, so a draw with `[NONE, ATTACHMENT1]` builds nothing more (measured: 0 compiles in the draw, where the two-output program compiled again). The depth-alone draws (the sheet's, the clouds' volume's, the upsample's and Blackwater's storm's second draw, where the cloud is past half opaque) take a program of their own whose color is a variable never written (the compiler drops what only the color needed, as the draw-time pixel shader did) with `uMode` 1 set once: the same framebuffer, the same depth test, the same depth. The near sea's nodes (two float targets, the near terms and the far sea's color) are drawn by their two halves, exact.
- **The clouds' march and the fogs' pass** (the half-size targets, `gpu-sea-draw.js`). The march's two targets hold a color (RGBA16F) and four numbers (RGBA32F: the cloud's 1/z, the surface's 1/z, where the cloud starts and where it is half opaque): packed as the color's half floats, the 1/z and the start as float bits, and the half-opaque distance written as the depth (times 2^-27, a power of two, into a 32-bit float depth texture: exact, under 1e8 m). Its unpack (two one-output programs) writes the two targets as the march did, the surface's 1/z read again from the frame as the march read it; what reads them is as it was. The fogs' pass: its color as half floats (the one value rounded where it was not: it goes into a color stored as half floats), its two distances as float bits, in one RGBA32UI target the march reads itself.
- **Kept with more than one output** (listed with why in `tests/d3d-outputs.test.mjs`): the air's march (six float targets), its rays' settings (six) and its aerial perspective (three), too many to pack, each now drawn once into its own framebuffer in the air's warm-up so its second build is the loading screen's; the smoke's density (blended into two targets); and small programs drawn in the loading screen (the jump's mix, the cabin's last pieces, the walk's interior, the wind's FFT: tens of milliseconds each there).

Converted: the sea (far, mesh, sky; nodes; top, volume, upsample and storm depth; march and fogs), the giant, the hole, the worlds, the rings, the far ocean, the ground (rings, rocks, plants, rock pool) and the flora drawn in its pass, the unified terrain's patches, the models, the props, the streets, the cities, the city life, the sky, under the water, the lakes, the grid, the lights, the air's over pass and its HD pass, the post passes over the frame (and the boundary and the downsample), the compose passes, and (with the 2027-01-02 merge) the ring rocks.

## The numbers

**Draw-time builds gone** (`tools/fxc-wine/draw-time.c`, the programs as built on Direct3D now, each drawn into the layout its pass uses): the far sea, the mesh, the nodes' two halves, the march, the fogs, the sheet's and the volume's depth, the clouds' and the frame's unpacks, the giant, the hole, the ocean, the models, the ground, the worlds and the terrain: **0 pixel shaders compiled in any first draw** (before: 42.7, 38.6, 7.8, 53.9, 7.7, 8.7, 15.6, 15.9, 11.0, 6.1, 14.7, 5.4 s of FXC here; the terrain was never in the loading screen). Three show a geometry shader of 11 to 23 ms in their first draw (ANGLE's for flat-shaded varyings; not the outputs', as before).

`tools/d3d-variants.mjs --q '&outpack=1'` on the loading screen (SwiftShader, the layouts are the game's): programs drawn with a layout other than their link's, **20 before (327k characters, the sea's two biggest among them), 11 after (116k)**, all of them the kept ones above: the air's three (warmed there, as intended) and programs under 4,100 characters.

**The program pool** (the loading screen on SwiftShader, `loading-shots --scales 1 --fake-parallel --q '&looprule=d3d'`, the Direct3D rule and so the packing on): **132 programs adopted, 0 waited, 1 built cold and 1 status asked blind** (both the staging copy, as in round 3), no warnings, nothing skipped: the packed programs, the halves and the unpacks are kicked with the rest and taken from the pool (the frame's unpack kicked as the context is made).

**The picture.** `tools/d3d-pack-exact.mjs` draws a hash of colors (exponents from 2^-40 to 2^23, a share rounded to bytes) and depths (every size, some 0) once into the two targets and once packed and unpacked, and compares the stored bits: SwiftShader, **the float slot's color 0 of 262,144 values differ, the byte slot's 0 of 262,144, the depth 0 of 65,536 in both, the march's fourth number through the depth texture 0 of 65,536**. Past the half float's top (65,520 and up: no frame color is near it) SwiftShader's slot stores some of the unpack's infinities as NaNs (4 values). Shots with the packing forced on against off, SwiftShader: the ocean rework's calmHigh, sunset, coastReef and under2 **identical to the pixel**; the giants from orbit and high up (`giant-perf --only orbit`) 0 to 1 level (mean under 0.5), the one view that differs more (ice:alt250, mean 6.9) differing as much between two runs with the packing off; the clouds' descent and probe differ between two runs with the packing off as much as with it on (probe: mean 1.44 levels off against off, 1.28 off against on), so those shots cannot see it; the packing itself is exact (above) but for the fogs' color's half floats.

**Frame times** (SwiftShader, a machine shared with other work, median ms of 8 frames, the packing off then on): the ocean rework's calmHigh 1748 / 1487, sunset 2004 / 1588, coastReef 941 / 811, under2 642 / 597 (the same pictures to the pixel); the giants' air (`giant-perf --only air`, 12 frames) within the same noise, the pictures 0 to 1 level apart, readbacks 0 everywhere. SwiftShader's numbers say only that the unpack's two small draws a pass are lost in the noise; the card's are the owner's run. (They were not: on the card the packing cost 3 to 5 ms a frame, its state queries' waits; "The frame cost" below.)

## The frame cost (2027-01-02, second pass)

The owner's RTX 3060 Ti on Direct3D 11 measured the packing at **3 to 5 ms a frame** (`ocean-pack-shots rework --reps 30`, median, packed against not: calmDay 10.3 / 5.0, calmHigh 6.5 / 3.1, underwater 6.6 / 2.1, stormAir 6.3 / 1.9, under2 5.5 / 1.3, the crossings about 5.9 / 1.6; the giants' air, worst view mavis:inside, 9.8 / 6.9 with 2 frames over 16.7 ms against 0). About the same in every view, the simplest too, at the 320x180 frame: a cost a pass, not a cost a pixel (the pack target's clear, write and read at 320x180 are 0.9 MB each: nothing on that card).

**Where it went.** `tools/d3d-pack-cost.mjs` times every WebGL call of a frame that can wait (20 us or more, with the source line of each) with the packing on and off. `packBegin` and `packEnd` saved and put back the color mask and the scissor box with `getParameter(COLOR_WRITEMASK)` and `getParameter(SCISSOR_BOX)`: three or four a packed pass. Chrome answers those two from the GPU process, not from the page's own copy of the state (measured in Chrome 159: 107 and 113 us each on an idle pipeline, against 0.1 to 1.4 us for the program, the vertex array, the unit, the viewport, the bindings and `isEnabled`, which the page keeps itself), and each waits for every command queued before it, so the page and the GPU thread stop overlapping at each one. SwiftShader, packed against not, the Direct3D loop rule in both:

| view | waiting calls a frame | their ms a frame (SwiftShader) |
|---|---:|---:|
| calmHigh, packed (before) | 30.4 | 14.6 |
| underwater, packed (before) | 39.0 | 13.0 |
| calmHigh, not packed | 4.8 | 3.1 |
| underwater, not packed | 4.4 | 2.9 |
| calmHigh, packed (after) | 4.6 | 3.3 |
| underwater, packed (after) | 4.2 | 3.2 |

(the four left in both: gl-check's `getError` budget.) Thirty-odd waits of 0.1 ms and more each, behind a frame's queued work, is the owner's 3 to 5 ms.

**The fix.** The state cache (`state-cache.js`) already keeps a shadow of the color mask and the scissor box (every pass sets them through it); `shadowState(gl, 'colorMask' | 'scissor')` reads it, and `frame-pack.js` asks the context only where the shadow does not know (the first pass after a reset or a lost context). Nothing else changed: the same calls to the card, the same state put back, the same pictures (SwiftShader, packed against not: calmHigh, coastReef, under2 and stormSea identical to the pixel; sunset 9 pixels apart, the same 9 that two runs with the packing off differ by, and the packed picture before the fix against after: identical). `tests/d3d-pack-syncs.test.mjs` keeps it: twenty packed passes on a stand-in context with the state cache ask nothing that waits, and put the mask, the box and the scissor test back.

**What was weighed.** Unpacking once a frame instead of once a pass does not work: each pass reads the slot the one before it unpacked into. Packing into the frame's own formats with no second target would change what every reader of the frame reads, and blended draws cannot blend into an integer target. Dropping the packing in play and drawing each program once in its real layouts during the loading screen keeps the frame as on OpenGL but puts every second build back on the GPU thread, one after another, in the loading screen: the sea's three alone are 18.5, 18.7 and 23.9 s of FXC here (about 10 to 13 s each on the card), so the loading screen would go back to about 48 s and past it with the programs first drawn in play. With the waits gone the packing's own cost is two small draws and a clear a pass at 320x180: the owner's run says what is left (below).

**The sea's loading slices** (the owner's `sea` 4.3 s, `sea clouds` 4.0 to 4.2 s). The local ANGLE D3D11 + FXC (`tools/fxc-wine`, about 1.8x the owner's times), each program linked then drawn once into its pass's layout, the packing on / off: the mesh's link 18.1 / 18.4 s, the far sea's 18.3 / 18.1 s, the clouds' march's 24.7 / 24.9 s, the fogs' 3.3 / 3.3 s, the shade pass's 9.1 / 9.2 s; FXC in the first draw 0 / 18.5, 0 / 18.7, 0 / 23.9, 0 / 3.2 s. So the packing does not slow a link, and what is left of the two slices is the link itself of the three biggest programs (10 to 14 s each on the card), kicked at the warm-up's first step (`prefetchStep`, the biggest first) and still building when the warm-up comes to them. What would shorten them: programs FXC builds faster (the clouds' density function, round 3's open lever: a frame-time and look trade the card has to measure), or the warm-up coming to the sea later (but a heavy pass reached after the warm-up's time is out is left on the processor, so a later place risks the sea itself: not done without the owner's timeline, the `events` of `loading-shots`, which say when the sea's turn comes).

## Measure on the owner's PC

```
SW_ANGLE=d3d11 node tools/d3d-pack-exact.mjs --realgpu
SW_ANGLE=d3d11 node tools/loading-shots.mjs --realgpu --scales 1
SW_ANGLE=d3d11 node tools/d3d-variants.mjs --realgpu
node tools/ocean-pack-shots.mjs rework --realgpu --reps 30
SW_ANGLE=d3d11 node tools/ocean-pack-shots.mjs rework --realgpu --reps 30
SW_ANGLE=d3d11 node tools/ocean-pack-shots.mjs rework --realgpu --reps 30 --q "&outpack=0"
SW_ANGLE=d3d11 node tools/giant-perf.mjs --realgpu --only air
SW_ANGLE=d3d11 node tools/giant-perf.mjs --realgpu --only air --q "&outpack=0"
SW_ANGLE=d3d11 node tools/d3d-pack-cost.mjs --realgpu
SW_ANGLE=d3d11 node tools/gpu-frame-audit.mjs --realgpu --only coast,mavis
SW_ANGLE=d3d11 node tools/gpu-frame-audit.mjs --realgpu --only coast,mavis --q "&outpack=0"
```

`d3d-pack-cost` (about 8 minutes: four views, both ways, 30 frames each) prints each view's wall time (render and finish), the card's own time of the same frames (a timer query from one finish to the next) and the waiting calls with their source lines, packed and not, then the differences: the waiting calls' difference should be about 0 now, and the wall time's difference what the packing still costs; the card's own time going up with it would be the unpack's draws, the wall time alone the page's and the GPU thread's. The two `gpu-frame-audit` runs give each pass's GPU time both ways.

The first says whether the card stores the packed values exactly as it stored the two targets (expected: exact; it now sorts out the colors past the half float's top and, in the byte frame, the one-level differences beside a rounding point, which Direct3D's float-to-byte conversion is allowed within 0.6 of a level). The second is the loading screen (`shownMs`; round 3: 48,025 ms; its `slices` should no longer show the sea at 16 s, the ground at 7 s, the giant at 4 s). The third lists what is still drawn into another layout (expected: the air's three and the small ones). The fourth is the OpenGL backend's sea (unchanged: nothing is packed there). The fifth and sixth are the sea's frame times on Direct3D 11 with and without the packing (the unpack's two small draws a pass against the same pass's two targets), the last two the giant's air.

## Not done

- The air's march keeps its six outputs (its draw-time build is in the loading screen, about 2.6 s on the owner's card by the local ratio).
- Version 3's terrain height pass (heights and slopes) is built cold at the first version 3 world, as before (its halves would be two cold builds).
- The temporal AA (merged 2027-01-02, after this work) keeps its resolve's three outputs (8,000 characters) and its sharpen's two: built ahead in the loading screen but not drawn there, so its first use builds them again (about 0.1 s by the local ratio); to draw them once in its warm-up.
- The fogs' pass color is stored as half floats where it was float32: at most a level, rarely, on pixels with pooled or canyon fog (not measurable here: the cloud shots differ run to run).
