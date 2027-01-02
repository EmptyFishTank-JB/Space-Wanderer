# Memory and asset streaming

The owner, 2026-12-30: "making the engine stronger and ultra efficient". This round is about the card's memory and the page's, so that the game scales to the
high-detail content coming (Sagan Spire is about 63 million triangles in Blender; its budgets are in `assets/stations/SPIRE_HANDOVER.md`, the `.glb` loader in
`src/models/glb/`), and a long session does not crash (`docs/crash-memory/README.md`, the TODO "the page crashes across worlds").

Measured on SwiftShader in the cloud container. The bytes are what the game asks the card for, the same on any card; the times are a software card's. The real
card's numbers are the coordinator's: the commands are at the end.

## Measuring: `tools/memory-run.mjs`

One page of the game through a long scripted session, the memory measured after every step (after two full garbage collections):

| step | what happens |
|---|---|
| `boot` | a cold start in Sol, the loading screen let finish |
| `cruise`, `sysmap`, `galmap` | 4 s at the helm; the system map opened and shut; the galaxy map opened and shut twice |
| `approach` | 7 km off Sol's station for 6 s (the built drum's LODs baked and streamed in) |
| `dock`, `walk`, `launch` | on a pad (`craft.js placeOnPad`: the docking computer is too slow on a software card), out on the concourse on foot, launched |
| `earth`, `mars`, `moon` | the free camera put down on each world's ground until it settles |
| `jump1` .. `jump5` | five jumps in a row to settled systems 7 to 15 ly on, a world of the system visited on the ground after the second and fourth (`world1`, `world2`) |
| `home` | back to Sol |

The whole round runs twice (`--rounds`, default 2). Each step records:

- the JS heap and the ArrayBuffers' backing store (CDP `Runtime.getHeapUsage`), `performance.memory`, and `performance.measureUserAgentSpecificMemory` with `--uasm`
  (the page served cross-origin isolated);
- the card's live objects and their bytes (`tools/gl-ledger-lib.mjs`, which now splits them into **textures**, render **targets** (any texture attached to a
  framebuffer, and the renderbuffers) and **buffers**, and keys a creation site by its kind and line);
- the game's caches (`resource-life.js memoryReport`), the residency manager's report (below), the upload queue's totals, and `nvidia-smi` with `--realgpu`;
- with `--sample`, the JS heap by the code that allocated it (V8's sampling heap profiler); with `--buffers`, the big typed arrays by where they were made.

At the end it prints the top holders and **LEAKS**: any series (the heap, a category, a creation site, a cache, a residency category, the card's memory) whose
lowest value in the last round is above its highest in the first by more than 4 MB and 5%, that is, growth that never comes back. `tools/memory-report.mjs
before.json after.json` puts two runs side by side as a table.

## What holds the memory

From the runs on main (`tools/memory-run.mjs --sample --buffers`):

- **The card:** about 430 to 530 MB. **256 MB of it is the models' atlas**, made once at 8192 x 8192 RGBA8 at the warm-up, whatever is in it: outside Sol its
  shelves reach a few hundred rows of the 8192 (125 textures in 512 rows at a v4 world's forest), in Sol the built drum's baked hull atlases (4096 x 4096 and
  its LODs', the hangar's 2048 x 2048) and their mips fill it to 7,168 rows. Then the plants' impostor arrays (72.7 MB, drawn into: targets), the interior's
  4096 x 2048 atlas (32 MB, made at the warm-up, used only on foot), the models' meshes (37 MB of poly tables, 18 MB of vertex buffers), the sea's wave targets
  (13 MB), the terrain's layers (12 to 42 MB).
- **The page:** the JS heap 190 to 230 MB, the ArrayBuffers 290 to 400 MB. The biggest: the built drum's baked atlases turned into RGBA words (**85.5 MB**,
  `hdm.js`, kept for the session once Sol is visited), their mips (28 MB), the baked meshes' copies kept for a lost card (55 MB), the drum's polygons (76 MB of
  objects).
- **No leak** across the session's steps: each series came back in the second round (the across-world leaks were fixed in the crash round,
  `docs/crash-memory/README.md`); the earlier soak's conclusions hold.

## The residency manager: `src/render/gpu/residency.js`

Every big resource on the card is registered with a label, a category (`meshes`, `textures`, `targets`), its bytes, the frame it was last used and a priority:

- **Budgets per category, scaled to the card.** WebGL does not say how much memory the card has, so it is estimated from the renderer's name (a table of common
  cards: the RTX 3060 Ti is 8 GB, the 3060 12 GB, integrated Intel 1.5 GB, SwiftShader 1 GB), else a safe 2 GB; the setting `space-wanderer.vramMb` (or `?vram=MB`)
  overrides both. The game takes 60% of it (the browser, the compositor and other pages share the card), split 40% meshes, 45% textures, 15% targets.
- **LRU eviction:** a category over its budget lets go of its least recently used entries (the lowest priority first), a few a frame, never one used in the last 300
  frames and never a pinned one. Under budget nothing is evicted, so the picture is the same frame to frame. An entry may also say `idleFrames`: let go once unused
  that long whatever the budget (a cache that is cheap to make again).
- **Re-streaming:** an evicted resource is made again by its owner, through the upload queue (`upload-queue.js`, a few MB a frame, `docs/engine/hitches.md`), when
  it is next wanted; the models' meshes are also prefetched ahead of a station (`prefetchStation`), so an evicted LOD comes back before it is drawn.
- **Reported:** `residencyReport()` (the memory run, and DEVELOPER > GPU DIAGNOSTICS: the registered MB by category, the budgets, the card's estimate, the evictions,
  the top labels). A lost card clears it; each owner registers again as it builds again.

Registered: the models' atlas and index atlas (pinned), every mesh's card copy (`gpu-models-draw.js meshOf`: evictable; the store keeps its baked arrays, so it is
queued again when next wanted), the interior's atlas (`idleFrames` 3,600: about a minute), and, reported only (pinned), the plants' impostors, the terrain's layers
and the sea's wave targets.

## What was changed

All of it keeps the picture the same: the same texels read, by `texelFetch`, the same way.

- **The models' atlas grows on the card as its shelves fill** (`gpu-models-draw.js growAtlas`): 8192 wide and 1,024 rows at the warm-up, grown (to the rows needed, rounded up to
  1,024 and at least a quarter more) when a texture's rows pass the end (the old rows copied into the new texture on the card with `copyTexSubImage2D`, no readback; the uploads still on their way retargeted to it;
  the old one let go). In a session that never enters Sol it stays at 1,024 rows: **32 MB instead of 256 MB**; in Sol it reached 3,072 rows (96 MB), the drum's atlases being in the index atlas (below).
- **The built models' baked atlases go to the card as palette indices** (`gpu-models.js TexAtlas`, the index atlas): an hd-model's atlas is stored as a byte per
  texel and a palette of up to 256 colors (`tools/blender/hdlib.py`), and the game turned it into RGBA words. Now it stays as indices (`hdm.js indexedTexture`): the
  card keeps them in an R8UI atlas (as wide as the models' atlas, growing the same way) and the palettes in a 256 x 64 table, and the shader reads
  `palette[index]` (one line in `texel()`): **the same bytes, a quarter of the memory** (the drum's 4096 atlas: 16 MB instead of 64). The words are made only if
  something reads `.data` (the processor drawing the drum), so on the card path the page no longer holds the 64 MB + 16 MB of words either. The mips (box averages,
  not palette colors) stay RGBA, made straight from the indices (the same sums: `mipsOfIndexed`, tested byte for byte against `mipsOf`).
- **The interior's atlas is let go after a minute unused** (`interior-gl.js atlasNow`), and made again, empty, at the next interior drawn: its plan starts afresh and
  the frame's textures go up into it, as they do when the plan fills (the same texels sampled; only their places in the atlas differ). 32 MB while flying.

## Compressed textures: KTX2 and BC7

For textures that are not palette maps (Blender exports, the `.glb` loader's textures, big baked maps that are not indexed):

- **`src/render/gpu/bc7.js`, our own BC7 (BPTC):** a 4 x 4 block in 16 bytes, a quarter of RGBA8, decoded by the card itself (`EXT_texture_compression_bptc`: every
  desktop card of the last decade, and SwiftShader). The encoder writes a block of one color **exactly** (mode 5 with interpolated endpoints, a table for every
  value), the rest in mode 6 (the block's principal axis, least-squares refined, every p-bit pair tried), and blocks whose single line misses a texel by more than
  12 in modes 1 and 3 too (two subsets, the best four of the 64 partitions): sharp pixel-art edges between three or four colors. The decoder reads modes 1, 3, 4, 5
  and 6 (the fallback for a card without BPTC, and the tools' measure). **Checked against the card's own decoder:** `tests/bc7-ktx2.test.mjs` draws every partition
  in modes 1 and 3, random mode 4, 5 and 6 blocks and the encoder's own blocks through SwiftShader's BPTC and compares texel for texel: identical.
- **`src/render/gpu/ktx2.js`:** the KTX2 container read and written (levels smallest first and aligned, the data format descriptor, key/values), the card's formats
  chosen by what it has (BPTC, S3TC, ETC2, ASTC; UNORM only: the game's colors are sRGB bytes read as they are), the levels sent through the upload queue a row of
  blocks at a time (`upload-queue.js compressed2D`), NEAREST filtering (the pixel look) unless asked. A card without the format gets a BC7 file decoded to RGBA8.
- **`.glb` textures** (`src/models/glb/gltf.js texturesOf`): a file's textures are listed, a KTX2 image (`KHR_texture_basisu`'s source or `image/ktx2`) read as far
  as its header (format, size, Basis or not), a PNG or JPEG one by its bytes; a material points at its base color texture. The loader's faces are flat colors on
  the card today (`docs/engine/glb-loader.md`), so nothing draws them yet: this is what a textured face will read.
- **`tools/ktx2-pack.mjs <in.png> [out.ktx2]`:** a picture to BC7 KTX2 with its mips (box averages, as the game makes them), printing the card's memory before and
  after, the PSNR and the worst texel of each level. The drum hangar's atlas (2048 x 2048, 9 levels): **21.3 MB as RGBA8, 5.3 MB as BC7**, level 0 at 51.4 dB, the
  worst texel off by 115 (a block of four unrelated colors); the drum's 4096 atlas and its mips: **85.3 MB as RGBA8, 21.3 MB as BC7**, level 0 at 47.4 dB (43.0 with mode 6 alone), the worst texel off by 103.
- **Basis Universal** (ETC1S, UASTC) is read as far as the header and refused at upload with a message, as the loader refuses Draco: its transcoder is
  Apache-2.0 (Binomial's, also shipped as three.js's `libs/basis`) and could go in a self-contained worker, but its encoder (`basisu`) could not be run here to make a
  test file, and an untested transcoder was not shipped. BC7 needs no transcoder on desktop cards. The worker job system being built on `claude/wip-workers` was not
  needed: nothing here runs in a worker.

Palette maps keep the index atlas (lossless at the same 4:1 as BC7); BC7 is for what has more than 256 colors.

## The numbers

The same session on main (`--root` a worktree of main) and on this branch, SwiftShader, MB after each step (before / after). Main's page was lost at `2.moon`
in its second round: the container's memory was shared with other agents' browsers, and on SwiftShader the card's memory is the page's own (main's page is the
heavier one). Its first try's log is `memory/run-before.log`; this branch's run is `memory/run-after.json` (and `.log`). Built with
`tools/memory-report.mjs`'s columns from the logs.

| step | JS heap | ArrayBuffers | GL total | textures | targets | buffers |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1.boot | 202 / 202.4 | 322 / 237.8 | 428.9 / 221 | 370.5 / 162.6 | 49.8 / 49.8 | 8.6 / 8.6 |
| 1.cruise | 205.1 / 205.1 | 322 / 237.8 | 428.9 / 221 | 370.5 / 162.6 | 49.8 / 49.8 | 8.6 / 8.6 |
| 1.sysmap | 206.2 / 207.9 | 323.1 / 238.9 | 428.9 / 221 | 370.5 / 162.6 | 49.8 / 49.8 | 8.6 / 8.6 |
| 1.galmap | 170.6 / 172.1 | 327.7 / 243.5 | 467.5 / 307.8 | 395 / 235 | 49.9 / 50.1 | 22.6 / 22.6 |
| 1.approach | 172.7 / 172.9 | 353.4 / 264.6 | 468.7 / 308.9 | 395.7 / 235.7 | 49.9 / 50.1 | 23.1 / 23.1 |
| 1.dock | 177 / 177.7 | 373.7 / 278.3 | 470.5 / 350.8 | 396.8 / 276.9 | 49.9 / 50.1 | 23.8 / 23.8 |
| 1.walk | 178.6 / 179.5 | 382.7 / 287.6 | 471.1 / 351.4 | 397.1 / 277.2 | 49.9 / 50.1 | 24.1 / 24.1 |
| 1.launch | 179.4 / 180.5 | 383.5 / 290.3 | 471.1 / 351.4 | 397.1 / 277.2 | 49.9 / 50.1 | 24 / 24.1 |
| 1.earth | 197.4 / 198.3 | 422.5 / 330.5 | 479.3 / 359.6 | 329.5 / 209.6 | 122.6 / 122.8 | 27.2 / 27.2 |
| 1.mars | 283.9 / 283.2 | 475.7 / 373 | 517.9 / 397.4 | 355.6 / 235.1 | 122.6 / 122.8 | 39.7 / 39.5 |
| 1.moon | 366 / 364.9 | 524.5 / 420.4 | 557.4 / 437 | 382.3 / 261.9 | 122.6 / 122.8 | 52.5 / 52.3 |
| 1.jump1 | 369.3 / 367.8 | 531.4 / 427.4 | 563 / 442.5 | 384.9 / 264.4 | 122.6 / 122.8 | 55.5 / 55.3 |
| 1.jump2 | 371.2 / 370.8 | 535.1 / 430.1 | 563 / 442.5 | 384.9 / 264.4 | 122.6 / 122.8 | 55.6 / 55.3 |
| 1.world1 | 372 / 371.3 | 545.4 / 440.6 | 563 / 442.5 | 384.9 / 264.4 | 122.6 / 122.8 | 55.5 / 55.3 |
| 1.jump3 | 374.2 / 372.9 | 543.7 / 438.5 | 563 / 442.5 | 384.9 / 264.4 | 122.6 / 122.8 | 55.5 / 55.3 |
| 1.jump4 | 375 / 374.3 | 545.5 / 440.3 | 562.9 / 442.5 | 384.9 / 264.4 | 122.6 / 122.8 | 55.5 / 55.2 |
| 1.world2 | 378 / 375.9 | 557.2 / 452 | 563.2 / 442.8 | 384.9 / 264.4 | 122.8 / 123 | 55.5 / 55.3 |
| 1.jump5 | 377.4 / 377 | 554.5 / 449.3 | 563.2 / 442.8 | 384.9 / 264.4 | 122.8 / 123 | 55.6 / 55.3 |
| 1.home | 375.7 / 376.4 | 554.6 / 449.4 | 562.8 / 442.1 | 384.9 / 264.4 | 123 / 123 | 54.9 / 54.6 |
| 2.cruise | 377.6 / 377.9 | 554.9 / 449.6 | 562.8 / 442.1 | 384.9 / 264.4 | 123 / 123 | 54.9 / 54.6 |
| 2.sysmap | 378.3 / 378.7 | 555.1 / 449.9 | 562.8 / 442.1 | 384.9 / 264.4 | 123 / 123 | 54.9 / 54.6 |
| 2.galmap | 375.9 / 376.5 | 556.3 / 451.3 | 563.6 / 442.9 | 384.9 / 264.4 | 123 / 123 | 55.7 / 55.5 |
| 2.approach | 376.2 / 375.2 | 556.6 / 451.7 | 563.6 / 442.9 | 384.9 / 264.4 | 123 / 123 | 55.7 / 55.5 |
| 2.dock | 377.2 / 376.4 | 556.8 / 451.9 | 563.7 / 443 | 384.9 / 264.5 | 123 / 123 | 55.8 / 55.5 |
| 2.walk | 377.7 / 377.5 | 557.1 / 451.9 | 563.8 / 443.1 | 385 / 264.5 | 123 / 123 | 55.8 / 55.6 |
| 2.launch | 378.7 / 378.5 | 557.1 / 458.1 | 563.8 / 443.6 | 385 / 264.9 | 123 / 123 | 55.8 / 55.7 |
| 2.earth | 377.3 / 376.1 | 567.9 / 458.9 | 569.2 / 448.5 | 390.3 / 269.9 | 123 / 123 | 55.9 / 55.7 |
| 2.mars | 377.8 / 377 | 568.5 / 459.5 | 569.3 / 448.6 | 390.4 / 269.9 | 123 / 123 | 55.9 / 55.7 |
| 2.moon | (lost) / 378.3 | (lost) / 459.8 | (lost) / 448.7 | (lost) / 269.9 | (lost) / 123 | (lost) / 55.7 |
| 2.jump1 | (lost) / 379.2 | (lost) / 461.4 | (lost) / 449.4 | (lost) / 269.9 | (lost) / 123 | (lost) / 56.5 |
| 2.jump2 | (lost) / 380.8 | (lost) / 461.4 | (lost) / 449.5 | (lost) / 269.9 | (lost) / 123 | (lost) / 56.5 |
| 2.world1 | (lost) / 381.4 | (lost) / 465.6 | (lost) / 449.4 | (lost) / 269.9 | (lost) / 123 | (lost) / 56.5 |
| 2.jump3 | (lost) / 379.7 | (lost) / 461.7 | (lost) / 449.4 | (lost) / 269.9 | (lost) / 123 | (lost) / 56.5 |
| 2.jump4 | (lost) / 381 | (lost) / 461.6 | (lost) / 449.4 | (lost) / 269.9 | (lost) / 123 | (lost) / 56.4 |
| 2.world2 | (lost) / 380.9 | (lost) / 465.9 | (lost) / 449.3 | (lost) / 269.9 | (lost) / 123 | (lost) / 56.4 |
| 2.jump5 | (lost) / 380 | (lost) / 461.6 | (lost) / 449.3 | (lost) / 269.9 | (lost) / 123 | (lost) / 56.4 |
| 2.home | (lost) / 378.4 | (lost) / 461.8 | (lost) / 448.7 | (lost) / 269.9 | (lost) / 123 | (lost) / 55.7 |

peaks before / after: heap 378.7 / 381.4, ArrayBuffers 568.5 / 465.9, GL 569.3 / 449.5, textures 397.1 / 277.2

- **The card: 208 MB less at the start (221 against 428.9), 120 MB less through the rest of the session** (442.5 against 563 once the station and the worlds are
  loaded). At the end: the models' atlas 3,072 rows on the card (96 MB) and the index atlas 40 MB, together 136 MB where the atlas alone was 256 MB. A session that
  starts away from Sol keeps the atlas at 1,024 rows (32 MB): the earlier soak's forest filled 512 rows with 125 textures.
- **The page: 84 to 105 MB less of ArrayBuffers** (the drum's RGBA words no longer made on the card path). The JS heap and the render targets are unchanged.
- **No leak** on either: LEAKS found none (every series came back in round 2); this branch's round 2 sits within 5 MB of round 1's last steps.
- The heap's climb in Sol's ground visits (198 to 365 MB at Mars and the Moon) is the models' store baking the ground's models (72 to 116 meshes, 114 to 194 MB)
  plus the worlds' caches; it plateaus. The store was capped by count only (288), so a few big meshes could have held any amount: it now also has a byte cap
  (`gpu-models.js STORE_BYTES`, 256 MB of baked arrays: the least recently used meshes unused for 600 frames go first; never reached in this run).
- The residency report at the end (SwiftShader, estimated 1 GB card: budgets meshes 246, textures 276, targets 92 MB): meshes 139 MB in 106 card copies,
  textures 168 MB, targets 86 MB; no evictions (under budget: the picture unchanged).
- **The pixels:** the drum close up (`tools/drum3-shots.mjs --still`, front 300 m, a side 100 m, the whole hull: the index atlas read where the 4096 atlas is
  sampled), against `origin/claude/wip-main-pending` (the tree this branch merged): **front 300 m and the whole hull identical, 0 of 518,400 pixels**;
  100 m off the side the drum's half of the picture is identical and only the gas giant behind it differs, as it differs between any two runs (main against
  wip-main-pending, neither with these changes, differs there the same way: its bands move with the clock).
- **Upload:** the index atlas sends a quarter of the bytes for the drum's atlases (the upload queue's totals: 118.5 MB sent over the whole session against main's 179.9 MB by `2.mars`).

## For the coordinator (the RTX)

```
node tools/memory-run.mjs --realgpu --json docs/engine/memory/run-realgpu.json                       # the session twice, this branch
git worktree add ../sw-main origin/main
node tools/memory-run.mjs --realgpu --root ../sw-main --json docs/engine/memory/run-realgpu-main.json  # the same on main: the before numbers
node tools/memory-report.mjs docs/engine/memory/run-realgpu-main.json docs/engine/memory/run-realgpu.json
node tools/memory-run.mjs --realgpu --rounds 1 --only approach,dock,walk,launch                       # a short one: the station
node tools/drum3-shots.mjs --realgpu --still --out docs/engine/memory/drum-realgpu                     # the drum close up (the index atlas): compare with --root ../sw-main
```

What to look at: the card's memory (`nvidia-smi`, the last column) next to the ledger's GL bytes, the LEAKS line, and the models' atlas rows on the card (1,024
outside Sol). Each memory run should take 4 to 8 minutes on the card (`--only` splits it).
