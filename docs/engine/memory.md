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

- **The models' atlas grows on the card as its shelves fill** (`gpu-models-draw.js growAtlas`): 8192 wide and 1,024 rows at the warm-up, doubled when a texture's
  rows pass the end (the old rows copied into the new texture on the card with `copyTexSubImage2D`, no readback; the uploads still on their way retargeted to it;
  the old one let go). Outside Sol it stays at 1,024 rows: **32 MB instead of 256 MB**.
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
  worst texel off by 115 (a block of four unrelated colors); the drum's 4096 atlas: 43 dB with mode 6 alone, 51 dB class with the split modes.
- **Basis Universal** (ETC1S, UASTC) is read as far as the header and refused at upload with a message, as the loader refuses Draco: its transcoder is
  Apache-2.0 (Binomial's, also shipped as three.js's `libs/basis`) and could go in a self-contained worker, but its encoder (`basisu`) could not be run here to make a
  test file, and an untested transcoder was not shipped. BC7 needs no transcoder on desktop cards. The worker job system being built on `claude/wip-workers` was not
  needed: nothing here runs in a worker.

Palette maps keep the index atlas (lossless at the same 4:1 as BC7); BC7 is for what has more than 256 colors.

## The numbers

RESULTS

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
