# Memory across worlds: the page crashes

The bug: on the owner's RTX 3060 Ti (Chrome through Playwright, ANGLE, driver 610.88, 8 GB) `node tools/flora-v4-shots.mjs --realgpu` lost its page
("page.evaluate: Target crashed") at the ninth scene, though the same scene alone in a fresh page draws in 7 ms. The owner has also seen the page crash
while flying from world to world in play. The guess: something tied to a world is not let go when the world is left, until the renderer's process dies.

Everything here was measured on SwiftShader in the cloud container (its frame times are a software card's, 2 to 6 s a frame under load; the bytes are
the same on any card, as the ledger counts what the game asks the card for). The real card's numbers are the coordinator's to take (the commands are at
the end).

## The tools

- **`tools/world-soak.mjs`**: one page of the game visits places in turn the way play goes from world to world (a direct switch to another system
  through the pilot's own `arrive`, as a resumed flight or the developer's jump does, then the free camera put down on the ground or in the air), and
  after each visit, after a full garbage collection, records:
  - the JS heap and the ArrayBuffers' backing store (CDP `Runtime.getHeapUsage`);
  - the card's live GL objects and an estimate of their bytes (`tools/gl-ledger-lib.mjs`, below), with the biggest creation sites;
  - the game's own caches (`src/render/resource-life.js` `memoryReport`: the planet maps, the plates, the generated plant pools, the models' store, the
    animal models);
  - whether the scenes and the worlds left behind are still alive (a weak reference to each);
  - on a real card, the card's memory in use (`nvidia-smi`).
  Options: `--route a,b,...` (the places: `forest-before|after`, `boreal-…`, `savanna-…`, `desert-…`, `tundra-…`, `grove-…`, `rainforest-…` (the
  flora v4 views, flora generation off or on), `sol-earth`, `sol-mars`, `sol-moon`, `tamsin`, `alien` (a generated alien world, terrain version 4),
  `giant-air`, `giant-high`), `--visits N` (the default route repeated), `--frames N`, `--buffers` (the big typed arrays by where they were made),
  `--sample` (the JS heap by the function that made it: V8's sampling heap profiler), `--stay N --step S` (then N more frames in the last place, measured
  every S: a leak per frame), `--lose` (the card's context lost on purpose after the route and given back), `--snap 3,12` (heap snapshots: `tools/heap-diff.mjs`, `tools/heap-retainers.mjs`), `--tag`, `--out`, `--realgpu`.
- **`tools/gl-ledger-lib.mjs`**: an init script that wraps the WebGL context's create, delete, bind, upload and storage calls, keeping each live object's
  bytes (texture levels by format, all levels for `texStorage`, a third more for `generateMipmap`, buffers' `bufferData`, renderbuffers by samples) and
  the game's file and line that made it. An object whose JS wrapper is collected is counted as freed. Its buffer ledger wraps the typed-array
  constructors (subclasses, so `instanceof` and the species still work) and keeps every array of 256 KB or more by where it was made, while it lives.
- **`tools/heap-retainers.mjs`**: in a heap snapshot, the objects with the properties named, and the shortest chain of retainers from the roots to each.
- **`tools/flora-v4-shots.mjs --ledger`**: after each picture, the page's heap, its ArrayBuffers and its GL bytes, printed and kept in `check.json`.

## What was found

**The card's side reaches a plateau.** Over three rounds of five systems (a generated living world's forest with its generated plants, Sol's Earth, the
gas giant's air, a generated alien world, Tamsin) the GL bytes rise only while new kinds of drawing are first used (the air's targets at the giant, the
sea's at Tamsin) and then stay at about 527 MB, the same objects reused; every texture site of the game is a fixed set of layers or a small LRU
(the worlds' layers, the terrain's layers, the fine maps kept to four, the models' meshes by their store's cap). 256 MB of it is the models' atlas,
made once at 8192 x 8192. No GL object leaks.

**The JS heap did not: it climbed from 272 to over 600 MB in three rounds, and the page was lost on the fifteenth visit** (in this container the cgroup's
out-of-memory killer took the renderer at 1.3 GB). What held it, found with the tools above:

1. **The measuring tools kept the first scene alive.** `page.waitForFunction(() => … && window.__pilot.session.scene)` resolves to a handle on the
   scene, and Playwright keeps that handle for the page's life (the heap snapshot's chain: `(GC roots) > (Global handles) > DevTools console > the
   scene`). So every tool that waits that way (55 of them) keeps the first world it opened, with everything made for it. `world-soak.mjs` and
   `flora-v4-shots.mjs` now wait on a boolean and let the handle go; the others are listed in TODO.md. This is the tools', not the game's: in play
   there is no such handle.
2. **The worlds left behind kept their own caches.** A world keeps its heavy caches on its body or keyed by it: its rivers' routed records (rivers.js
   keeps up to 160,000 nodes, about 100 MB on a living world), its craters' table (6 MB), version 3's heights, its dry regions, its rocks' and stones'
   cells, its plants' collisions, and the card's terrain parameters (which hold the rivers and craters again). That is fine while its scene is alive, but
   a body left behind was still held by the modules that keep "the last world drawn": the ground weather's body on the renderer (`render-post.js`
   `wxBody`, found with `heap-retainers.mjs`: the one chain in a snapshot after leaving a world), the weather tables' near tile and its job
   (`gpu-ocean-draw.js`), the ground's last grids and look-ahead (`ground.js`), the plants' far list and grass (`flora.js`, `gpu-flora.js`), the shore's
   region (`gpu-sea-draw.js`). And the terrain drawer kept every river list it had made (up to 2,048), each holding its world's whole river network, so a
   world left kept all of its rivers until the list filled. **Fixes:** when the ship leaves a system its bodies let go of those caches
   (`src/flight/terrain-sync.js` `releaseBody`) and of their terrain parameters (`gpu-terrain.js`), each holder above lets go of its last world, and the
   terrain drawer's river lists go with its world (`gpu-terrain-draw.js` `dropWorld`, on a world change too). Every cache is made again from the seed,
   the same, if the world is drawn again.
3. **Every living world's animal models were kept for the session.** `src/fauna/herd-warm.js` kept each species' model forever, and every living world
   has its own wild species (three herds, a flier, a shore kind), a few MB of polygons each, so a flight past many living worlds grew without end (here
   19 MB of models after two). **Fix:** the last 24 species drawn are kept (about five worlds); one let go is made again the same.
4. **Small, bounded, but per world:** the world preparation's unfinished jobs for a system left (each holds a half-made plate set or map: one or two a
   system) and the fine maps of a system's worlds (2 MB each; only the live scene's far worlds were let go) are let go on leaving
   (`src/flight/world-prep.js` `leaveWorlds`); the generated plants' pools are kept to four worlds (`src/flight/flora-gen.js` `POOLS_KEPT`, the
   Earth-like one always); the animals' shadow discs to the last 64 sizes.

**After the fixes the heap levels off by the second round** (the forest 268, 381, 382 MB; Sol's Earth 333, 354, 365; Tamsin 374, 410, 412) instead
of climbing a hundred MB or more a round, no old scene and no old world's caches are alive after a switch, the page took all sixteen visits and 100
frames held after them, and the GL side is unchanged (it was not leaking). The second round sits above the first because the caches below fill as the
places are first seen; the third adds next to nothing. The tables are under "The numbers".

What stays, by design, and is a plateau, not a climb: the high-detail models once loaded (the drum station's hull, hangar and bays and the Courser: about
150 MB of arrays and 80 MB of polygons; seven models, a fixed set), the plates of the last 24 worlds (`terrain.js`), the maps of the last 160
(`celestial.js`), the rivers of the worlds of the system you are in.

### The new switch hook

`src/render/resource-life.js`: `onSystemLeft(fn)` registers a holder; `src/flight/continuum.js` `commitArrival` (every jump, gravity cross and direct
switch) calls `systemLeft(from, to, scene, left)` once the new system is the live one. World preparation (`leaveWorlds`), the bodies' caches (`terrain-sync.js`), the terrain parameters (`gpu-terrain.js`), the terrain drawer's
world (`gpu-terrain-draw.js`), the ground weather (`render-post.js`, `gpu-ocean-draw.js`), the ground grids (`ground.js`), the plants (`gpu-flora.js`), the
shore (`gpu-sea-draw.js`) and the animal jobs (`herd-warm.js`) use it. Only a system switch lets go: moving between the worlds of one system keeps
everything (common, and each cache is capped by count).
`trackCache(name, fn)` lets a cache report its size; `memoryReport()` lists them (the soak reads it).

### The lost card and the lost page

A lost WebGL context was already handled (context.js: marked lost, the processor draws, everything is built again through the warm-up when it is
restored; three losses in five minutes and the card is left until a reload). Checked here with `world-soak.mjs --lose` (`soak-lose.json`): the context lost on purpose
(`WEBGL_lose_context`) after two visits and given back 3 s later; the page went on drawing throughout, the context came back, the warm-up reported
ready, and frames went on at 133 ms (SwiftShader). A page whose process dies cannot help itself, so the desktop build now
does: `electron/main.js` listens for `render-process-gone` and loads the game again (`electron/backend.js` `pageGoneAction`: not for a clean exit, the
hang rescue or a screenshot run, and not twice in two minutes so it cannot loop) with `?pagecrash=<reason>`, and `src/main.js` tells the player that
the page ran out of memory (or stopped) and was loaded again from the last save.

## The numbers

The same route three times (a v4 world's forest with its generated plants, Sol's Earth, the gas giant's air, the alien world, Tamsin), the JS heap after a full collection:

| place | JS heap, rounds 1 / 2 / 3, before (MB) | after (MB) | GL, round 3, before / after (MB) |
| --- | --- | --- | --- |
| forest-after | 271.8 / 506 / 603.8 | 268.3 / 381.2 / 382.1 | 531.7 / 531.7 |
| sol-earth | 398.8 / 559.1 / 585.8 | 332.8 / 353.6 / 364.7 | 527.1 / 527.1 |
| giant-air | 357.4 / 558.3 / 585.3 | 295.2 / 331.5 / 334.4 | 527.1 / 527 |
| alien | 383 / 564.4 / 578.2 | 319.3 / 339 / 340.3 | 523.9 / 523.9 |
| tamsin | 452 / 650.9 / lost | 374.4 / 410.2 / 412.1 | lost / 526.9 |

BEFORE in full (the tools holding the first scene, the game as it was: `soak-before.json`; the page was lost at the fifteenth visit, taken by the container's out-of-memory killer at 1.3 GB):

| # | visit | JS heap MB | ArrayBuffers MB | GL MB (est.) | GL textures | old worlds alive |
| ---: | --- | ---: | ---: | ---: | ---: | --- |
| 0 | forest-after | 271.8 | 363.7 | 484.3 | 129 |  |
| 1 | sol-earth | 398.8 | 406 | 489.2 | 159 |  |
| 2 | giant-air | 357.4 | 427.8 | 511.1 | 180 |  |
| 3 | alien | 383 | 423.9 | 512.4 | 193 |  |
| 4 | tamsin | 452 | 477 | 521.9 | 211 |  |
| 5 | forest-after | 506 | 469.6 | 526.7 | 211 |  |
| 6 | sol-earth | 559.1 | 461.8 | 527.1 | 211 |  |
| 7 | giant-air | 558.3 | 476.6 | 527.1 | 211 |  |
| 8 | alien | 564.4 | 462.4 | 523.9 | 211 |  |
| 9 | tamsin | 650.9 | 488.1 | 526.9 | 211 |  |
| 10 | forest-after | 603.8 | 478.2 | 531.7 | 211 |  |
| 11 | sol-earth | 585.8 | 471.2 | 527.1 | 211 |  |
| 12 | giant-air | 585.3 | 484.7 | 527.1 | 211 |  |
| 13 | alien | 578.2 | 463.9 | 523.9 | 211 |  |
| 14 | tamsin | page.evaluate: Target crashed  | | | | |


AFTER in full (all of the above: `soak-after.json`), then 100 frames held in the last place (no climb: the heap moves by about 2 MB either way, the GL bytes not at all):

| # | visit | JS heap MB | ArrayBuffers MB | GL MB (est.) | GL textures | old worlds alive |
| ---: | --- | ---: | ---: | ---: | ---: | --- |
| 0 | forest-after | 268.3 | 361.5 | 483 | 126 | 0 scenes, 0 bodies (0 with caches) |
| 1 | sol-earth | 332.8 | 389.5 | 487.2 | 153 | 0 scenes, 2 bodies (0 with caches) |
| 2 | giant-air | 295.2 | 411.2 | 510 | 171 | 0 scenes, 3 bodies (0 with caches) |
| 3 | alien | 319.3 | 406.5 | 511.4 | 190 | 0 scenes, 4 bodies (0 with caches) |
| 4 | tamsin | 374.4 | 453.7 | 520.9 | 208 | 0 scenes, 3 bodies (0 with caches) |
| 5 | forest-after | 381.2 | 446.6 | 526.7 | 211 | 0 scenes, 3 bodies (0 with caches) |
| 6 | sol-earth | 353.6 | 438.7 | 527.1 | 211 | 0 scenes, 3 bodies (0 with caches) |
| 7 | giant-air | 331.5 | 452.1 | 527 | 205 | 0 scenes, 3 bodies (0 with caches) |
| 8 | alien | 339 | 438.2 | 523.9 | 211 | 0 scenes, 4 bodies (0 with caches) |
| 9 | tamsin | 410.2 | 457.6 | 526.9 | 211 | 0 scenes, 3 bodies (0 with caches) |
| 10 | forest-after | 382.1 | 449.5 | 531.7 | 211 | 0 scenes, 3 bodies (0 with caches) |
| 11 | sol-earth | 364.7 | 442.1 | 527.1 | 211 | 0 scenes, 3 bodies (0 with caches) |
| 12 | giant-air | 334.4 | 453.9 | 527 | 205 | 0 scenes, 3 bodies (0 with caches) |
| 13 | alien | 340.3 | 439.4 | 523.9 | 211 | 0 scenes, 4 bodies (0 with caches) |
| 14 | tamsin | 412.1 | 458.7 | 526.9 | 211 | 0 scenes, 3 bodies (0 with caches) |
| 15 | forest-after | 384.1 | 451.2 | 531.7 | 211 | 0 scenes, 3 bodies (0 with caches) |

| frames held | JS heap MB | ArrayBuffers MB | GL MB |
| ---: | ---: | ---: | ---: |
| 0 | 384.2 | 451.2 | 531.7 |
| 20 | 385.7 | 451.4 | 531.7 |
| 40 | 384.6 | 451.8 | 531.7 |
| 60 | 384.5 | 451.7 | 531.7 |
| 80 | 384.7 | 451.7 | 531.7 |
| 100 | 386.4 | 451.7 | 531.7 |


## What is still open

- **The real card.** The crash itself was on the RTX and not seen here (the container's own limit took the page first, at 1.3 GB). If the card's
  memory (`nvidia-smi`, the soak's last column with `--realgpu`) climbs while the ledger's GL bytes stay flat, the growth is in the driver or ANGLE, not
  in what the game asks for, and that is the next thing to look at.
- **The other 53 tools** that wait on `… && window.__pilot.session.scene` keep their first scene; harmless for a short run, but a long one measures it.
- **Within one world** nothing is let go (the rivers' nodes, the heights, the cells are each capped by count); the flora v4 run's nine views on one
  world stay under those caps.

## For the coordinator (the RTX)

```
node tools/world-soak.mjs --realgpu --visits 30 --buffers --stay 600 --step 100
node tools/flora-v4-shots.mjs --realgpu --ledger
```

The first prints a line a visit (the heap, the ArrayBuffers, the GL bytes and objects, the card's memory from `nvidia-smi`, whether old worlds are
alive) and writes `docs/crash-memory/soak-realgpu.json`; the GL and heap columns should level off after the first round. The second should now take every
view; `--ledger` adds the memory after each picture to `docs/flora/v4/check-realgpu.json`.
