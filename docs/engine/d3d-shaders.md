# The GPU warm-up on Direct3D 11 (ANGLE + FXC)

*2026-12-30, rounds 2 and 3 on 2026-12-31 (below). Branch `claude/wip-d3d-shaders`. Tools: `tools/shader-build-times.mjs`, `tools/shader-audit.mjs` (`tools/glsl-audit.mjs`). Test: `tests/d3d-shader-budget.test.mjs`, `tests/gpu-warm-prefetch.test.mjs`.*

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

## Round 2 (2026-12-31, branch `claude/wip-d3d-shaders2`)

The owner's numbers for round 1 (RTX 3060 Ti, D3D11): far 24.8 s, nodes 22.3, shade px 18.6, mesh 16.0, cloud layers 71.4 to build each alone, the loading screen 100.5 s (241.8 s on main), nothing skipped; and the sea's frame about 0.5 to 0.8 ms slower than main's on the OpenGL backend (windDay 3 to 3.8 ms, under2 1.1 to 1.6 ms).

### The local FXC (`tools/fxc-wine.mjs`)

Every number in round 1 needed the owner's PC. Round 2 has a stand-in here: ANGLE's own Direct3D 11 backend (Electron 33's `libEGL.dll` and `libGLESv2.dll`) and Microsoft's FXC (`d3dcompiler_47.dll` from the same Electron build) run under Wine on Linux, Wine giving ANGLE a Direct3D 11 device over Mesa in Xvfb. A small harness (`tools/fxc-wine/angle-time.c`) compiles and links each program and times the link: the same HLSL ANGLE gives Chrome on Windows, the same compiler, the same flags (ANGLE passes `D3DCOMPILE_OPTIMIZATION_LEVEL2`, `0xC000`; the cloud layers' program gets IEEE strictness too, `0xE000`, for its `isnan`). `tools/fxc-wine/fxc-log-proxy.c` is a `d3dcompiler_47.dll` that logs each call's flags and time and can save the HLSL; `tools/fxc-wine/hlsl-time.c` compiles one HLSL file (and disassembles it), for trying changes on the HLSL itself in seconds. `node tools/fxc-wine.mjs --setup` prints the setup.

The times are this machine's processor's (a shared 4-core cloud machine; the processor time of the link is reported, steadier than the wall's when other work runs): round 1's programs took 27.4 / 38.0 / 31.3 / 32.6 / 138.5 s here against the owner's 24.8 / 22.3 / 18.6 / 16.0 / 71.4, so about 1.1 to 2 times his, 1.8 on the whole. The ranking matches; the absolute numbers are his to measure. `--parallel` kicks every program in one context and polls `COMPLETION_STATUS_KHR`: ANGLE's Direct3D 11 backend does build them side by side (three 30 s programs all finished within 25 s of each other).

### What FXC spends its time on (found with the local FXC)

- **Code inside loops, and loops inside loops.** In the nodes' program, `wxBroad` + `wxFine` built alone took 1.6 s; with one `wxDens` 18.5 s; the same inside the shade column's 7-step loop 34 s. In the cloud layers' 900-step march, `wxBroad` and `wxFine` cost about 18 s where alone they cost 1.6. A loop nested in another (once calls are put in place) is far worse than one flat loop of the same work: Worley's 2 x 2 x 2 loops made one 8-step loop took the nodes' program from 27.5 to 15.1 s with the texture noise. `[loop]` and `[branch]` attributes change nothing (tried on the HLSL).
- **The noise.** Each hashed `wxN` is about 100 instructions; 21 to 39 copies a program.
- **Not unrolling.** Round 1's `noUnroll` already kept every loop a loop; the DXBC is a few thousand instructions, not hundreds of thousands.
- **The time is not additive and is noisy**: removing a small block can make a build slower (FXC's heuristics), and the same file varies by 20% between runs on a busy machine. Every change below was timed, kept only if it helped.

### The remedies

1. **The clouds' noise from a lattice texture** (`src/flight/wx-noise.js`). `wxN` was a value noise over the integer lattice, hashed at 8 corners. Now the lattice is a 128 x 128 x 128 R16F texture of the same hash (`wxH(c & 127)`, the 16-bit value rounded to a half float), read with one filtered `textureLod` whose coordinate carries the smoothstep (`mod(floor(p), 128) + smooth(fract(p)) + 0.5` texels: wrapped first, so it stays small and exact however far out `p` is). The same kind of noise at the same frequencies and octaves, on a lattice that repeats every 128 cells (384 km for the stratus's 3 km cells, 17 km for the finest billows, always under other noises at other scales). The processor's twin (`wx-here.js wxN`, the rain shafts the eye stands in) reads the same lattice (`wxLattice`). The cells (Worley `wxWor`, the cumulus cells) keep the exact hash, so every cloud stays where it was; the billows and patches inside them are the new lattice's. 4 MB, built once in about 40 ms (the hash's 65,536 values to halves in a table first), on its own unit (20, `TEXTURE_3D`), bound by the sea's drawer at each pass (`wxBind`). Picture: see below.
2. **Loops flat, one call site each** (all exact: the same values summed in the same order, or a maximum over the same set):
   - Worley's 2 x 2 x 2 cells: one 8-step loop, x fastest as before;
   - the cells of the old deck's cumulus (`cuCellStep`, `cumulusAt`: both lattices' 18 cells in one loop) and of the weather's cumulus, congestus and cumulonimbus (`cbCellStep`: `wxFine`'s three kinds in one 27-step loop; `wxAnvil`'s three steps upwind and the overhang, 36 steps);
   - `wxBroad`'s three winds, its four sea-share texels and its five slow noises (one call each, in a loop);
   - the shore search's 7 x 7 texels. (The wind sea's grids and the swell's trains were flattened too, then taken back: no faster to build, about 20% slower to draw on SwiftShader, and they run for every vertex and pixel of the sea.)
   - `cloudBase`: `cloudCover` with a footprint no octave resolves (1e9 m, in `wxBroad`, `nearClouds`, `seaFar` and the shadow) was its base and an octave loop that never ran.
   No loop in the near sea's fragment shaders is nested more than two deep once calls are in place (it was three: the march or the shade column > `wxFine` > the cells; the mesh's vertex shader keeps three); `tools/glsl-audit.mjs` now reports that depth (`loopDepth`, `loopChain`).
3. **The fogs a pass of their own** (`SEA_FS_CLOUDF`, `cloud fog`). The pooled fog and the fog canyons' sheets (`wxPool`, `wxCanyon`, each with its own loop and its own `wxBroad`) depend only on the pixel's ray and the frame's depth, not on the march; they were in the march's program after its loop. Now a pass draws them just before the march, at its size and the same ray (one shared `CL_RAY`), into two RGBA32F targets (the color and opacity; where the fog starts and where it is half opaque), and the march reads them at its pixel: the same numbers, exactly. The march's program lost two loops and two copies of `wxBroad`.
4. **The nodes without the cloud stack.** The nodes' program worked out the volume's shade at each node itself (the 7-height column of `wxBroad`, `wxFine` and `wxDens`). The shade pass (`SEA_FS_SHADEPX`) has a second mode (`uNodeMode`) that works it out at each node's point and footprint, as the nodes found them, into an R32F target of the nodes' size, drawn just before the nodes (only with the volume's shade on, the only time the nodes read it); the nodes read it. Each mode finds its point, then one call of `shade3dAt` (two calls made the program's build four times as long). The nodes' program: 14 s to 0.6 s here.
5. **The near sea's passes kicked first** (`context.js prefetchStep`). Round 1 kicked the passes' programs a pass a warm-up step in the warm-up's order; the near sea (the slowest builds) came about 85 programs in, so its slowest program started late and the warm-up waited for it after everything else was done (100 s for a 71 s program). Now every pass whose programs are known without running anything (its `pairs`: the near sea's two groups) is kicked at the first step, the pass with the biggest program first and its programs biggest first, so the browser's threads start the longest builds at once.
6. **`noUnroll` by the card's backend** (`frame.js setLoopRule`, from the real renderer's name when the context is made). Direct3D (`Direct3D` or `D3D9/11` in the name) and a card whose name is not known: every counted loop is hidden from the compiler, vertex shaders and down-counts too (round 1's rule). Every other backend: a fragment shader's up-counting loops only, as on main before the Direct3D work: the OpenGL, Vulkan and Metal compilers unroll small loops well, and round 1's hidden vertex loops (the sea's geomorph, swell and wind loops, run for every vertex in every view, under water too) are the likeliest cause of its 0.5 to 0.8 ms. `?looprule=d3d|gl|none` forces one (none hides nothing: to compare frame times on the card).

### The numbers

The near sea's programs built alone, cold, through ANGLE's Direct3D 11 backend and FXC (`tools/fxc-wine.mjs`, processor time of the link here, seconds; the owner's own numbers for the same code on his card in brackets where measured):

| program | owner's RTX, main | owner's RTX, round 1 | here, round 1 (8de25d6b) | here, round 2 | round 2 on the RTX, estimated (here / 1.8) |
|---|---:|---:|---:|---:|---:|
| sea mesh (vertex + fragment) | 139.3 | 16.0 | 32.6 | 20.7 | about 11 |
| sea far | 122.5 | 24.8 | 27.4 | 19.1 | about 11 |
| sea nodes | 44.1 | 22.3 | 38.0 | 0.5 | under 1 |
| sea shade px (nodes' mode added) | | 18.6 | 31.3 | 9.8 | about 5 |
| sea cloud layers | 345.2 | 71.4 | 138.5 | 24.5 | about 14 |
| sea cloud fog (new) | | | | 3.2 | about 2 |
| the six together | | | 267.8 | 77.9 | |

(here: processor seconds of the link, best of two; the owner's: wall seconds, each program alone and cold, `tools/shader-build-times.mjs`.)

The whole warm-up's 131 programs, each alone (a SwiftShader collect with `?looprule=d3d`, then `tools/fxc-wine.mjs --sources`): 123.3 s of processor time here, the near sea's six 78 of it. The slowest: cloud layers 25.6, mesh 22.3, far 20.1, shade px 10.4, cloud3d 5.4, giant 5.4, hole 5.1, ground 3.9 and 3.8, cloud fog 3.3, ocean 3.0, models 2.6 s; everything else under 1.7 s. With the browser building side by side on the owner's 16 cores and the near sea kicked first, the warm-up's wall should be near its slowest program, about 14 s on his card (25.6 / 1.8) plus the frames of the warm-up's own steps: his `loading-shots` run is the number.

The picture (SwiftShader, pixel-diffed):
- The ocean rework's 18 views (`tools/ocean-pack-shots.mjs rework`, deterministic): every view identical to the pixel after each of the exact changes (the fogs' pass, the nodes' shade, the flat loops, the backend's loop rule on SwiftShader). These views have no visible near clouds; they check the sea's programs.
- The noise: the clouds' gallery (`tools/cloud-layers-shots.mjs --set gallery`, earth1, one picture a genus) against round 1, with the noise floor measured first (the same build twice: 94% of pixels differ by up to 24 levels, mean 4.1, the pictures' grain): cirrus, cirrostratus, stratus and stratocumulus mean 4.2 to 5.2, max 18 to 26 (the floor); cirrocumulus, cumulonimbus, altostratus mean 7.7 to 10.5; nimbostratus, altocumulus, cumulus mean 15 to 31, max up to 145: the same cells, cover and bases in the same places, the billows and patches inside them drawn from the new lattice (the cumulus towers' outlines and inner shading differ). Not the same picture; the same clouds by kind, size and place.
- A step tried and taken back: the sea pixel's `nearClouds` from the shade pass too (far 21 to 15.6 s) changed a row at the waterline seen from under it (under2: 2.7% of pixels, up to 23 levels); not worth it.

Frame time (SwiftShader here, ms a frame, median of 10 frames, round 1 and round 2 run side by side so both see the same load; not a card's number):

| view | round 1 | round 2 |
|---|---:|---:|
| windDay | 1082 | 1543 |
| stormSea | 1092 | 1264 |
| coastBeach | 733 | 854 |
| under2 | 549 | 719 |

Inconclusive: this machine is shared and the same build's frame swings by 30% from one run to the next (windDay 1177 to 2119 ms on round 2 alone). What was checked: the backend's loop rule makes no difference here (`?looprule=d3d` 2111 against 2119 ms), nor the noise texture (`?wxhash=1`, the same lattice hashed: 1243 against 1177 ms); the wind's grids and the swell's trains flattened were about 20% slower (a bisect, run side by side) and were taken back. Each pass added costs one draw: the fogs' at half the picture's size where the cloud layers draw, the nodes' shade at the nodes' 80 x 45 where the volume's shade is on. The card's frame time is the owner's to measure (`ocean-pack-shots rework --realgpu`, below), with `--q "&looprule=none"` and `--q "&wxhash=1"` as the comparisons.

### Not done

- **The weather's broad fields (`wxBroad`) as a texture.** In the march and the shade column it is still most of the build (about 12 s of the march's 24 here). Its fields are a 2D function of the column (the world's maps, the sun's height, slow noises at 400 to 1900 km): a tile round the eye would take it out of every program, but changes the picture slightly (bilinear between texels, the march's 3.5 km cache gone) and its thresholds need care.
- **`cloudAt` in the sea's pixel** (five copies in the mesh and the far sea, about 10 s of each): its call sites are in five functions; folding them means restructuring the sea pixel.
- The mesh's vertex shader still takes about 7 s here.
- **Damian 1020's "blocks" by day** (the TODO) are Blackwater's towers (`SEA_FS_STORM`), traced by the surface agent; read from the shader, the cause is the tower's shape (its footprint stood up, a wall threshold that barely moves with height, a flat base and top), not its march (the hit's binary search narrows a wall to about 40 m at 2 to 3 km steps). A look change, left for picture work: docs/TODO.md.

## Round 3 (2026-12-31, branch `claude/wip-d3d-shaders3`)

### The owner's numbers for round 2 (RTX 3060 Ti, branch 4c93ed4e)

- `shader-build-times --realgpu --angle d3d11 --parallel`: 133 programs, 72.1 s one at a time, **31.4 s all at once**. Slowest alone: sea clouds#1 15.2 s (fs 56,266), sea#1 11.1 (mesh), sea#2 10.9 (far), sea#3 5.6, giant#1 3.6, hole#1 3.2, sea clouds#3 2.8, ground#2/#3 about 2.4, sea clouds#2 1.9, ocean#1 1.7, worlds#1 1.3.
- One program **failed to build on Direct3D 11**: "this place#8" (fs 23,519), the giant cloud map ("ERROR: 0:450: 'compose' : no matching overloaded function found").
- `SW_ANGLE=d3d11 loading-shots --realgpu --scales 1`: **shownMs 97,994** (main 241,765), nothing skipped but that failure. The programs build in 31 s side by side, so some 65 s went elsewhere.
- Sea frame times (OpenGL backend, `ocean-pack-shots rework --reps 30`, median ms, main → round 2): the surface views 0.3 to 0.5 ms faster (calmHigh 2.0→1.7, windDay 2.4→2.0, sunset 2.4→1.9, moonNight 2.3→1.8, coastReef 2.0→1.6), the views under and across the water 0.1 to 0.4 ms slower (under2 1.4→1.8, under20 1.4→1.6, under200 2.0→2.4, cross1 1.5→1.9, cross2 1.6→1.9).
- On main, RETRY SKIPPED GPU (Developer page) on Direct3D froze the game, then Windows reset the graphics driver and Chrome restarted.

### The cloud map's build error

Not Direct3D's: the giant ripples work (a37a6eb7, on main) added an argument to `compose()` (sw, the km of chi a pixel spans) and changed the giant's face shader's call, but not the cloud map's (`gpu-cloudmap-glsl.js`), which reuses the face's functions. It failed to build on every backend, and the air was marched without its map. Fixed: the map passes `abs(dFdx(chi)) + abs(dFdy(chi))` and the texel's km, as the face passes them. `tests/d3d-shader-compile.test.mjs` now compiles every exported shader with glslangValidator (Khronos' reference compiler) under both loop rules (`d3d`, `gl`) and both depth modes, and the near sea's programs as built, and checks that the old call is rejected.

### Where the warm-up's time went

Four things, found with the local Direct3D 11 stand-in (`tools/fxc-wine.mjs`), ANGLE's own source and the game's warm-up on SwiftShader:

1. **Every program was built twice.** The warm-up kicked a pass's programs early (round 1), deleted them once built, then let the pass compile and link the same sources again, counting on the browser's program cache to serve the second link at once. Chrome's cache is small (about 6 MB, least recently used out first) and every program was kicked at the warm-up's start; where it missed, the second build was a whole FXC build with the page waiting on its LINK_STATUS, one pass after another. On SwiftShader with every build reported done at once (`loading-shots --fake-parallel`): 282 links for 134 distinct programs, 133 of them linked twice.
2. **Direct3D 11 builds a second pixel shader at the first draw of most programs.** ANGLE's D3D11 backend compiles a program's pixel shader at link time for one output layout only: its lowest-numbered output alone (`ProgramExecutableD3D.cpp GetDefaultOutputLayoutFromShader`). A draw whose layout differs (the attachments that are attached, enabled in drawBuffers and written by the program: `FramebufferD3D::getColorAttachmentsForRender`) gets another pixel shader generated and compiled with FXC inside the draw call, on the browser's GPU thread, every page's drawing stopped meanwhile (`Context11::triggerDrawCallProgramRecompilation`). Every pass that writes the frame's color and depth (`oColor`, `oDepth`) into two enabled targets pays for its pixel shader twice: at its link (side by side with the others) and at its first draw (alone). Measured here with a small harness (ANGLE D3D11 + FXC under Wine, the FXC proxy's log): the cloud map's program, link 2,357 ms of FXC, then 2,950 ms more inside its first draw with both targets enabled; with `[ATT0, NONE]` nothing (the link's layout); `[NONE, ATT1]` 286 ms (the color dead). Binding a two-target framebuffer before the link changes nothing (the link's layout comes from the shader alone). `tools/d3d-variants.mjs` lists the programs the game draws with another layout: **20 during the loading screen**, 327k characters of fragment source, the sea's two biggest (55k and 24k), models (41k), ocean (37k), the air (six outputs, 36k), ground, giant, hole, worlds, rings among them. These draw-time builds run one after another, after each pass's link: the likeliest bulk of the 65 s.
3. **Deleting a program that is still building waits for it.** ANGLE's `Program::onDestroy` resolves the link first (waits for it), on the browser's GPU thread. A pass the warm-up gave up for its time had its kicked programs deleted at once. On main the near sea's programs took 139 to 345 s on Direct3D 11; past the pass's 60 s the warm-up deleted them, and the GPU thread stopped for the minutes left: the owner's freeze at RETRY SKIPPED GPU, and the driver reset that followed (Chrome's GPU watchdog, then Windows').
4. **The later passes were kicked late.** One capture a warm-up step (round 1), and the loading screen's items (cities, cloud map, lightning, terrain, the map's) only after the card's warm-up was over, one a frame.

### The remedies

1. **The kicked programs are the ones the passes use** (`shader-build.js`). Every program the warm-up kicks goes into a pool of its context, keyed by its exact sources (and bound attributes). Every pass builds through `buildProgram` (the 24 places that linked programs now call it), which takes the kicked program with the same sources (built by then) instead of building again; with nothing kicked it builds and asks at once, as before (`buildStats.cold` counts those). The near sea's own early kick takes from the pool (`takeKicked`). The capture stand-in records `bindAttribLocation` (the haze's), so the kicked program is the one the pass links. On SwiftShader with `--fake-parallel --q '&looprule=d3d'`: 149 links (the 6 repeats are the same small programs on the map's context and the frame's), **119 programs adopted, 1 built cold** (the staging copy, 197 characters, built with the context before any warm-up), no warnings.
2. **Nothing the browser is still building is deleted** (`retireProgram`, `sweepRetired`): a program given up is kept until COMPLETION_STATUS_KHR says it is built, then deleted (`context.js gpuDecide` sweeps every frame). Every deletion of a kicked program goes through it (the warm-up's, the loading screen's, the near sea's groups and its lazy two).
3. **Every pass kicked in the first frames**: the warm-up's step finds and kicks later passes for up to 40 ms (PREFETCH_MS), the loading screen kicks its items from its first frames (as the card would want them; the ones not wanted after all are deleted when the warm-up ends: `dropPrefetched`), up to 20 ms a frame. The sea clouds' soft filter is kicked with its group.
4. **The blind queries counted**: `diagnostics.js` counts a LINK_STATUS asked of a program the browser has not said is built (`diag.blind`, in the diagnostics file and `loading-shots`' report). Here: 1, the staging copy. `tests/d3d-program-pool.test.mjs` scans the source: no file but `shader-build.js` links, compiles, asks a compile status or deletes a program (the galaxy disk deletes its own built ones).

Not done: **the draw-time pixel shaders** (2 above) can't be moved off the GPU thread from WebGL: ANGLE builds them in the draw. The ways out change the frame: passes with one output each (the depth written as `gl_FragDepth` into a depth texture, or in a pass of its own), or the color and depth packed in one target. On the owner's card they cost about what each program's link costs (the sea's two about 11 s each). The warm-up's test draws are where they happen now, so play does not hitch on them; a pass whose programs are drawn first in play (the sea clouds' march is not drawn during the loading screen) hitches there once. A decision for the owner: docs/TODO.md. *Done since (the owner approved restructuring the outputs): `docs/engine/d3d-outputs.md`, one color output a program on Direct3D 11.*

Expected on the RTX: the 31 s side-by-side build plus the draw-time builds of the passes drawn during the warm-up, one after another, partly overlapping the builds still running: roughly 45 to 60 s on screen, not 20 to 30; the latter needs the draw-time builds gone (above). The owner's run will say (`loading-shots` now prints each step's time, the slow waits and the event log with ms).

### Under the water: the shade pass

The views under and across the water were slower than main's because of round 1's shade pass (`SEA_FS_SHADEPX`): with the eye under the mean sea every upward node "misses" it, so the pass worked out the volume's whole shade for most of the picture, at a point that was NaN (the tangent fallback is the square root of a negative under water; a card may read NaN as anything, SwiftShader as 1). Measured here (SwiftShader, the same build with the pass left out by `?shadepx=0`, side by side, median ms of 8 frames, two runs): under2 501 → 365, under20 482 → 364, under200 876 → 745, cross1 970 → 888: about a quarter of an under-water frame. Now, with the eye under the mean sea, the target is cleared to 1 (unshaded) instead of drawn, and the shader writes 1 there too: the ocean rework's views identical to the pixel against round 2 (under2, under20, under200, cross, cross3, sunset, windDay) and against main under the water.

### The clouds' noise (the owner's billows)

The table equals the old noise only on lattice points 0..127 of each axis: the hash's multipliers are odd, so the old lattice repeats every 2^32 cells, and a 128-cell table cannot hold it. Measured over 20,000 points each (`wx-noise.js` against the old hashed noise): on lattice points 0..127 the largest difference is 0.0002 (the half float), 0.0035 with a card's 8-bit filter weights, correlation 1.000; at lattice points 1000 to 1127 and 50,000 to 60,000 (where the world's billows are), correlation 0.017 and 0.007, mean difference 0.21. So the billows' shapes changed because the lattice repeats, not because of precision or interpolation, and no table can bring them back. `?wxhash=2` draws the old noise exactly (hashed, not repeating: main's billows) for the owner's comparison (`cloud-layers-shots.mjs --set gallery --q '&wxhash=2'`); making it the default costs the build time round 2 won (the near sea's programs 75 to 90% density, round 1's table). A decision for the owner.

### Measure on the owner's PC (round 3)

On main and on the branch (`git checkout <sha>` each):

```
node tools/shader-build-times.mjs --realgpu --angle d3d11 --parallel
SW_ANGLE=d3d11 node tools/loading-shots.mjs --realgpu --scales 1
SW_ANGLE=d3d11 node tools/loading-shots.mjs --realgpu --scales 1 --q "&gpuwarm=sea:budget=5000"
node tools/ocean-pack-shots.mjs rework --realgpu --reps 30
node tools/ocean-pack-shots.mjs rework --realgpu --reps 30 --only under2,under20,under200,cross1,cross2 --q "&shadepx=0"
SW_ANGLE=d3d11 node tools/d3d-variants.mjs --realgpu
```

The second prints `shownMs`, then `builds` (adopted, waited, cold, blind: expected 0 waited and at most 1 cold and 1 blind), the slow LINK_STATUS waits, the steps' times (`slices`: the draw-time builds show as the long ones) and the event log in ms. The third makes the near sea give up after 5 s while its programs build: on main the page stops until they are built (the freeze, shorter), on the branch it goes on. The fifth is the shade pass's remaining cost on the card. The sixth lists the programs whose first draw builds another pixel shader.

## How to measure (the owner's PC)

```
node tools/shader-build-times.mjs --realgpu --angle gl --parallel
node tools/shader-build-times.mjs --realgpu --angle d3d11 --parallel
SW_ANGLE=d3d11 node tools/loading-shots.mjs --realgpu --scales 1
node tools/ocean-pack-shots.mjs rework --realgpu --reps 30
node tools/ocean-pack-shots.mjs rework --realgpu --reps 30 --q "&looprule=none"
```

The first collects the warm-up's programs (a cold start of the game, `?loading=1`) and builds each alone, cold (a unique `#define` defeats every cache), timing compile and link until `KHR_parallel_shader_compile` says done; with `--parallel` it also kicks them all at once, as the loading screen does. It writes `docs/engine/d3d-shaders/times-<angle>.md` (ranked) and `.json`. The second does the same on Direct3D 11, collecting there (since round 2 the loops a program hides depend on the backend: a list collected on OpenGL has the vertex shaders' loops open, which FXC would write out; `--looprule d3d` on an OpenGL collect gives Direct3D's sources). The third is the whole warm-up as a player has it (`shownMs`; the passes left on the processor, none expected). The fourth is the sea's frame time per view (median, p90, p99, the worst, frames over 16.7 ms); the fifth the same with no loop hidden from the compiler, to see whether the OpenGL backend draws faster still with every small loop unrolled.

Here (no card): `node tools/fxc-wine.mjs` (the near sea's slow programs through ANGLE's D3D11 and FXC under Wine; `--sources <list>` for the whole warm-up, `--repeat n`, `--parallel`), and `node tools/shader-audit.mjs docs/engine/d3d-shaders/sources-<angle>.json --loops` for the static ranking.
