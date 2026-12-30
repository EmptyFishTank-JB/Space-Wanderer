# The GPU warm-up on Direct3D 11 (ANGLE + FXC)

*2026-12-30. Branch `claude/wip-d3d-shaders`. Tools: `tools/shader-build-times.mjs`, `tools/shader-audit.mjs` (`tools/glsl-audit.mjs`). Test: `tests/d3d-shader-budget.test.mjs`, `tests/gpu-warm-prefetch.test.mjs`.*

## The problem

Measured on the owner's RTX 3060 Ti (Windows), main 7e9be7a4, the loading screen's warm-up (`tools/loading-shots.mjs --realgpu`):

| ANGLE backend | warm-up on screen |
|---|---:|
| OpenGL (`--use-angle=gl`, what every `--realgpu` tool used so far, and the Electron build's default) | about 6 s |
| **Direct3D 11** (`SW_ANGLE=d3d11`) | **241 s** (shownMs 241765) |

Direct3D 11 is the default backend of Chrome and Electron on Windows, so this is what a player in a browser gets. In the owner's own game the sea's warmer ran out of its time and was skipped ("THE GPU IS ON, BUT SEA ON PROCESSOR (TOO SLOW TO PREPARE)": `src/render/gpu/skips.js`, `context.js` WARM_LIMIT_MS 150 s, STEP_LIMIT_MS 45 s, BUDGET_MS 60 s per pass).

## The cause

On Direct3D 11, ANGLE translates each GLSL shader to HLSL and compiles it with Microsoft's FXC (`d3dcompiler_47`) at link time. From ANGLE's source (main, 2026-12): `Renderer11::compileToExecutable` always uses `D3DCOMPILE_OPTIMIZATION_LEVEL2` with the macro `ANGLE_ENABLE_LOOP_FLATTEN`. `OutputHLSL` marks a loop `[loop]` only when a gradient (an implicit-derivative `texture()`, `dFdx`) is in its call graph, and an `if` holding such a loop `[flatten]`. The nested-break and discard workarounds that change the optimization level are D3D9-only now. Everything else is left to FXC, which:

- **has no real function calls**: every call is replaced by a copy of the callee, recursively. A function called at six places is compiled six times, along with everything it calls;
- **unrolls every loop whose count it can see** (and the loops inside it), trying up to 1024 iterations before it gives up;
- slows down far faster than linearly with the size of the result (register allocation and flow-control analysis over hundreds of thousands of instructions).

So FXC's work grows with the size of a shader *after inlining and unrolling*, not with its source. `tools/glsl-audit.mjs` estimates that size from the GLSL: each function's body with every call replaced by the callee's own inlined size ("inlined"), and with each countable loop's body counted that many times ("unrolled"). Sizes are in "code characters": the source without comments and runs of spaces.

What the audit found on main (the sources the warm-up actually builds, collected by `tools/shader-build-times.mjs` on SwiftShader with `?gpureal=1`, 129 programs, 946k code characters):

| program | code | inlined | unrolled | why |
|---|---:|---:|---:|---|
| sea mesh (vertex) | 12.7k | 146.8k | **2,091.6k** | `main` calls `sSurf` 7 times (the geomorph's neighbors); each holds 3 calls of the 7 x 7 shore search and 3 of the 16-train swell loop. `noUnroll` skipped vertex shaders, so all of it was countable |
| sea cloud layers | 55.6k | 473.8k | 473.8k | the march's density `wxDens` (100k inlined) once, plus twice more in `wxShade` (the sun taps, then the tap straight up) |
| sea mesh / far (fragment) | 79k | 298k | 298k | the sea pixel holds the whole 3D cloud stack's density (`nearClouds` → `c3SunLitG` → `wxDens`) |
| sea nodes | 50.3k | 210.1k | 210.1k | the same cloud stack |
| sea cloud shadow (lazy) | 34.9k | 142.0k | 142.0k | the same |
| giant | 23.3k | 131.6k | 131.6k | `heightAtPx` (27k) called three times (two slope taps, the lee loop) |
| models | 46.1k | 148.5k | 160.0k | `airLam` calls `sampleAt` (55k) twice; `sunPast` calls `cheapDeck` three times |
| air march | 24.9k | 116.6k | 127.7k | `sampleAt` called on both sides of an `if`; `sunPast` again |
| interior sum | 0.6k | 0.5k | 1,540.4k | an 8192-step loop with a break, and a 16 x 16 grid: the interior's shaders did not go through `noUnroll` |

The earlier remedies were already in place: `noUnroll` (`frame.js`: a fragment shader's counted loops get `+ uNoUnroll`, a uniform never set, so FXC cannot count them) and `glsl-strip.js` (each sea program carries only what its `main()` reaches). Both were needed but not enough. The vertex shaders and down-counts were left out, and inlining was never addressed.

## The remedies

All are exact in meaning: the same points sampled, the same sums in the same order, the same weights. Where a value moved, the reason it is bit-identical is given in the code's comment (`u - di - dj` is `u + (-cell, -cell)`, since subtracting 0.0 is exact; `0.0 + a` is `a`).

1. **One call site per heavy function.** Calls of the same function at several places are folded into one loop with one call, choosing each call's arguments by the loop index. FXC then has one copy to compile:
   - `SEA_VS` (`gpu-sea-glsl.js`): the geomorph's 2 or 4 neighbor `sSurf` calls in one loop (147k → 27k inlined);
   - `sBedAt`: the three `sShoreDist` calls of one ternary (only one ever ran) → one, asked only where used;
   - `sSwellAtD`: its three `sTrainsK` call sites (the near grids' patches, the eye's own patch past them, Blackwater's trains) → one loop over the three phases in their old order;
   - `wxShade` (`gpu-cloud-layers-glsl.js`): the sun taps and the tap straight up in one loop (one `wxDens`, one `wxFine`): the cloud layers' program 474k → 357k;
   - the giant's relief light (`gpu-giant-glsl.js`): the two slope taps and the six lee taps in one loop (131k → 77k);
   - the air march (`gpu-air-glsl.js MARCH_FS`): `sampleAt` hoisted above the `if` that called it on both sides (the same point); `sunPast`'s three `cheapDeck` looks in a loop (117k → 48k);
   - `airLam` (the models' air light): the point's own `sampleAt` folded into the star's-way loop as step -1 (models 124k → 55k).
2. **No loop FXC can count, vertex shaders too.** `noUnroll` now covers vertex shaders (their `texture()` has no implicit derivative, so it is safe there) and down-counting loops (`i >= (B) - uNoUnroll`). The interior's shaders now go through it too.
3. **Every pass kicked at once.** The browser builds kicked programs on its own threads (`KHR_parallel_shader_compile`; Chrome's ANGLE on Direct3D 11 uses a pool of them), but the warm-up kicked each pass only when the one before was done, so the build took the sum of every pass's slowest program. Now `context.js prefetchStep` captures and kicks the next pass's programs one step at a time from the start of the warm-up, while the first passes build. The sea's two generator warmers give theirs through a new `pairs` option. When a pass's turn comes it waits for its own programs (they have been building meanwhile), then is made for real, served by the browser's program cache. Its time budget still counts from its turn. Programs of a pass never reached are deleted at the end. The loading screen's list does the same (`warm-list.js prefetchItem`, one item a frame). `tests/gpu-warm-prefetch.test.mjs`.
4. **The volume's shade on the water as a pass of its own** (`SEA_FS_SHADEPX`, `gpu-sea-draw.js drawShadePx`). The sea's pixel took the 3D cloud shade (`c3SunLitX`, the whole density stack) from the nodes, and worked it out itself only where one of the four nodes round it missed the sea: a band of a few rows under the horizon. For that band alone, FXC compiled the stack into the mesh and far programs. Now a small program writes the shade into an R32F texture of the picture's size, only for the pixels whose nodes miss (with a 4 x 4 margin, so never fewer pixels than are read; the rest are discarded at once). The mesh and the far sea read it there. For the far sea's pixels it is the same function at the same point. For the mesh's pixels in that band, it is the mean sea's point on the pixel's ray, a few meters from the wave's, under a shade at least 700 m wide (in the ocean rework views: 16 of 18 identical; cross.png 0.24% of pixels by up to 4 levels, all in rows 86-91, the horizon). It is its own program: put into the nodes program as a second mode, it made that program's build 47 s instead of 19 s.
5. **The cloud layers' march looks the clouds up once a turn** (`gpu-cloud-layers-glsl.js`): a small state machine whose turn is either the march's next sample or one of that sample's light taps (`wxTap`, `wxNextTap`, then `wxShadeLit` for the light once the taps are in). The density was in that program twice (the sample and the taps). It is now once. `wxDens` never read its quality argument, so nothing in it changed. The sample's own work, its taps' points and its light are as they were, in their order (render time on SwiftShader the same).
6. **A budget so it can't creep back.** `tests/d3d-shader-budget.test.mjs` checks every exported shader string as built, and the sea's programs as built. It fails on a loop FXC could count over 16 iterations, a source over 100k code characters, a fragment shader over 400k inlined, a vertex shader over 40k inlined, or the sea's programs over 1.6M together. On main it fails on the sea's vertex shader (a 49-count loop, 147k inlined) and on the cloud layers (474k).

### After (static)

The warm-up's programs as built after (`node tools/shader-audit.mjs`, collected on SwiftShader with `?gpureal=1`; thousands of code characters):

| program | main: inlined | main: unrolled | after: inlined |
|---|---:|---:|---:|
| sea mesh (vertex + fragment) | 444 | 2,389 | 169 |
| sea far | 298 | 298 | 143 |
| sea nodes | 210 | 210 | 210 |
| sea shade pass (new) | | | 154 |
| sea cloud layers | 474 | 474 | 243 |
| giant | 132 | 132 | 78 |
| models | 149 | 160 | 80 |
| air march | 117 | 128 | 48 |
| interior sum | 0.5 | 1,540 | 0.5 (its loops hidden) |
| all programs | 2,496 (129) | 6,085 | about 1,800 (130: the shade pass added) |

### Not done (and why)

- **The cloud density itself** (`wxDens`, 100k inlined: 27 `wxN` and 12 `wxBil` call sites, each a 1.8k noise) is now in each heavy sea program once, and is the bulk of what is left. Folding its noise sites into loops would make the hottest code of the cloud march branchier on every card. That is a frame-time question the card must answer first.
- **The sea pixel's own 3D cloud shade** (`nearClouds` → `c3SunLitG`, the 7-height column of `wxDens`) could be read from the cloud shadow pass's texture instead of worked out per pixel, which would cut the mesh and far programs by about half. It changes the picture (a coarse grid instead of per pixel), so it is for the owner to choose.
- **Uniform arrays to textures or UBOs**: the big tables already are UBOs (the sea's `uS`, `uO`); the lights' `uAL` is small. Nothing found worth moving.
- **The watchdog's limits** are unchanged: with the passes built side by side, a pass's own 60 s now buys more build time (its programs started earlier). The real fix is the compile size.
- **ANGLE's program cache**: Chrome and Electron keep compiled programs on disk (Electron's `GPUCache` in userData is left on), so a second start is fast whatever the backend. The first start is what this work is about.

## The numbers

Measured with `tools/shader-build-times.mjs` on the owner's RTX 3060 Ti (each program built alone and cold; ms):

| program | OpenGL, main | D3D11, main | D3D11, after the call-site work and the shade pass (c8e1b30e) |
|---|---:|---:|---:|
| sea mesh | 99 | 139,274 | 37,051 |
| sea far | 75 | 122,463 | 33,963 |
| sea nodes | 49 | 44,072 | 46,611 (with the shade mode in it: see below) |
| sea clouds (cloud layers) | 83 | 345,171 (crashed the page in the first run) | 284,142 (before the march's single call site) |
| sea clouds' volume | | 4,418 | 8,414 |
| models | 25 | 2,826 | |
| ocean | | 3,279 | 4,139 |
| all 129, one at a time | 1,000 | about 560,000 | 462,700 |

Which part of a sea program FXC spends its time on (`tools/shader-variants.mjs`: one suspect stubbed each, D3D11, ms):

| program | base | no 3D shade | no near clouds | no density | cheap noise | no dynamic indexing |
|---|---:|---:|---:|---:|---:|---:|
| far | 101,865 | 24,422 | 20,790 | 26,610 | 66,833 | 89,760 |
| nodes | 18,817 | 815 | 130 | 2,124 | 11,455 | |
| mesh | 89,150 | 16,441 | 12,388 | 21,642 | 43,405 | 66,101 |
| cloud layers | 152,394 | | | 13,089 | 81,804 | |

The cloud stack's density (`wxDens`, `wxBroad`, `wxFine`: the ten genera's shapes and their hashed noise) is 75 to 90% of every sea program's build. Its cost compounds with the program it sits in: alone in nodes about 18 s, inside the sea pixel about 77 s. Dynamic indexing is minor. SwiftShader's warm-up on screen: 32.9 s on main, 24.2 s after (SwiftShader's numbers, nothing skipped either way).

## How to measure (the owner's PC)

```
node tools/shader-build-times.mjs --realgpu --angle gl --parallel
node tools/shader-build-times.mjs --realgpu --angle d3d11 --sources docs/engine/d3d-shaders/sources-gl.json --parallel --dump C:/tmp/sbt-hlsl
SW_ANGLE=d3d11 node tools/loading-shots.mjs --realgpu --scales 1
```

The first collects the warm-up's programs (a cold start of the game, `?loading=1`) and builds each alone, cold (a unique `#define` defeats every cache), timing compile and link until `KHR_parallel_shader_compile` says done. With `--parallel` it also kicks them all at once, as the loading screen does. It writes `docs/engine/d3d-shaders/times-<angle>.md` (ranked) and `.json`. The second reuses that list on Direct3D 11 (skipping its long warm-up); `--dump` writes the HLSL ANGLE gives FXC. The third is the whole warm-up as a player has it. `node tools/shader-audit.mjs docs/engine/d3d-shaders/sources-<angle>.json --loops` prints the static ranking, with the measured times beside it when the times file is there.
