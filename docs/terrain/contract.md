# The terrain contract

*The rules every piece of terrain code follows: what a height means, which code is the reference, how things on the ground are named, and how a change to any of it is versioned. Adopted from
`claude_review/Space-Wanderer_Grok_Bot_Terrain_Contract_Spec_2026-12-21.md` with Claude's answers (`claude_review/Space-Wanderer_Claude_Answers_to_Grok_Bot_Specs_2026-12-22.md`), which are binding where the two differ. Built 2026-12-22: the first step of `docs/TODO.md` "Now" item 7.*

## 1. Height

- **A height is kilometers over the world's radius** (`body.R`, km) along a body-fixed unit direction `n` (the frame that turns with the world; `geo.js` gives latitude and longitude in it). The sea's level is 0. Gravity, landing and every object on the ground stand on it.
- **The reference is `relief(body, n)`** (`world3d.js`), which includes the settlements' leveled flats. **Code that needs the ground calls `terrain-sample.js`**: `heightAt` (= `relief`), `seaAt` (= `wetAt`), `groundNormal`. Nothing else works a height out.
- **Collision is the ground plus the rocks:** `boulderTop(body, n)` and `rockTop(body, n)` are km over `heightAt(n)`; the gear, the suit and the Beetle's wheels add them.
- **The card holds the same function.** `gpu-terrain-glsl.js` `HEIGHT_LIB` is the GLSL, `gpu-terrain-ref.js` its JS twin, both reading only what `gpu-terrain.js terrainParams` sends: the plates, islands, drainage, craters, the sea's mask and **the settlements' flats** (up to 32, added 2026-12-22).

| pair | tolerance | checked by |
|---|---|---|
| JS twin vs `relief()` | < 1e-9 km (measured under 1e-7 m) | `tests/terrain-parity.test.mjs`, `tests/gpu-terrain.test.mjs` |
| the real shader vs `relief()` | <= 0.6 m (measured 0.49 m worst, float32) | `tools/terrain-gpu-check.mjs` |
| a rock's drawn facet vs the height felt | < 1 cm (measured under 0.0001 mm) | `tests/terrain-contract.test.mjs` |

The parity points (`tools/terrain-parity-dirs.mjs`) cover every cube face, the edges and corners, the world's poles, the date line and round every flat.

## 2. The lattice and scatter identity (terrain version 2)

- **One mapping** (`cubesphere.js`): the cube's six faces with the tangent warp, shared by the patches, the height pass and the scatter. (`terrain.js` keeps its own copy for the plates' cube map so that stays bit for bit; a test holds the two equal.)
- **Lattice.** A layer of a requested cell size has a level `Ls = round(log2(R pi/2 / (32 * cell)))` and `K = 32 * 2^Ls` cells along a face's edge, so scatter cells nest inside quadtree patches (`cellsOfPatch`). The true cell is within sqrt(2) of the requested one, made up for in density.
- **A thing's name is `(layer, face, Ls, ix, iy)`.** It is the same at every level of detail, from any eye, on every visit. Layer offsets: boulder 0, stone 977, plant 1954, stage 3's from 2931 in steps of 977. A layer's seed on face `f` is `world seed + offset + 7919 f`.
- **Integers choose, floats place.** Existence is `cellHash(ix, iy, seed) < p` with `p = min(0.95, density * type * cell area / requested cell²)`; the cell area is the tangent warp's, so a km² holds the same number anywhere. The place is the cell's middle jittered within 90% of the cell.
- **Ownership:** a cell belongs to the face of its integer grid. `cellsNear(d, reach)` searches every face that could hold one within reach, each cell once.
- **Cleared ground** (`scatter.js cleared`): the sea, a city's flat, 450 m round a settlement's pads, 25 m round a surface mark or a probe's landing. A change to the marks' clearings within 1 km of the eye waits. The parked Beetle's own mark clears nothing.
- **Rock pose:** up is 70% the ground's normal and 30% straight up; no rock stands on ground over 35 degrees; its east is the face's u axis laid on that plane, its yaw is in its shape; it is sunk by what the lean would lift its downhill feet.
- **Collision** is the line out along the query direction against the very triangles that are drawn (`rockRadius`).
- **Not on the lattice:** herds (110 m latitude and longitude cells, as before).

## 3. Versions

| version | rocks and plants | a map world's coast | where |
|---|---|---|---|
| 1 | latitude and longitude grid | the nearest map texel | the default path (frozen) |
| 2 | the cube-face lattice (section 2) | the card's contour: the mask's bilinear half | `?terrain=unified` (or `?terrainv=2`) |
| 3 | as 2, on version 3's ground (section 3a) | as 2 | `?terrain=unified&terrainv=3` only |

- The version is `body.terrainVersion`, set when the scene is built (`terrain-version.js defaultVersion`: `?terrainv=1|2`, or `3` together with `?terrain=unified`; else 2 with `?terrain=unified`, else 1). Settlements are placed on version 1's rules on every version, so ports don't move on the map. Their flats' heights are version 1's on versions 1 and 2, and version 3's own local height on version 3 (graded ground, section 3a).
- **Code that asks "is this the lattice's ground" asks `version >= 2`**, never `=== 2`. **Every cache of heights keys on the version** (the card's tables and patches, the scatter, the near ground's grids, marks, city plans and lights).
- **A change that moves a height, a rock, a plant or a river past the tolerances above needs a new number.** Purely visual changes (shading, materials, wind sway) don't.
- **Version 2 is not frozen yet.** Until `?terrain=unified` becomes the default, stage 3 may change rock shapes and densities within version 2. The cell names are fixed now.
- **Drainage on the cube faces** (the spec's 2.7) is stage 5's river network (section 3a), **version 3** only (`landforms-plan.md`: it moved there from version 2 with the landforms), and lands while version 3 is still unfrozen.
- **Version 3 is not frozen.** Any height may still change within it until it is the default; after that a height change needs version 4.

## 3a. Version 3's ground (stage 1 of `landforms-plan.md`)

- **The function** is `terrain3.js heightSmooth3(body, n, spacing)`: the broad shape (plates with no soft limit at the top, or a dry world's large noise), craters, then `landforms.js` (rolling detail, ridged ranges, fault scarps), the sea, the flats. Its GLSL twin is `gpu-terrain-glsl.js` `LAND_LIB`; its JS twin `gpu-terrain-ref.js terrainAtRef3`.
- **The felt ground is the finest drawn triangles** (`felt3`: the unified terrain's deepest lattice, its diagonal), not the smooth function. `relief()` is `felt3` on version 3.
- **Noise** is read on the meters of the sea-level sphere, wavelengths powers of two, the card getting the patch's middle as an integer 1024 m cell and an offset. Nothing reads direction x frequency. The hash mixes the three coordinates in turn (no repeats).
- **Seed:** 128 bits, pcg4d over `galaxy seed:system:body` (`seed.js`; `body.sysKey`). Each noise layer's octave has its own key from it. Versions 1 and 2 keep `body.seed`.
- **Band limit:** a grid of vertex spacing s carries octaves of 2^e m from `eMin = ceil(log2(2s))`, an integer worked on the processor; a dropped octave's mean stands in. The height pass writes each vertex at its own spacing and at the parent's, and the geomorph goes to the parent's.
- **Cube corners:** version 3 blends every face whose padded grid reaches the direction (`terrain.js sample3`, blend width 0.075, at most 5/64). Versions 1 and 2 keep the one-neighbor blend, which steps along the corners' diagonals.
- **Settlements:** flat within their radius at version 3's local height, a wide apron out; ranges and scarps fade out around them.
- **Card only:** the height pass also writes the ranges' slope (RG16F). The gully and slope shading reads it (stage 2); it has no processor twin.
- **Scale and light (stage 2, `stage2/README.md`) is card only and changes no height:** the terrain's long shadows (`gpu-terrain-shadow.js`), the layered air, gullies and airless slumping (`gpu-terrain-light.js`) and the relief laid over the ball from high up. `?terrainlight=0` draws stage 1's picture.
- **Dry land and wind (stage 3, `stage3/README.md`)** changes heights: after `landforms.js`, `drylands.js` adds a world's dry landforms from a list of **regions** (`dry-regions.js`: a circle, a kind, a wind, sizes, a seed; at most 96, packed by `packRegions`, the same numbers both twins read; GLSL twin `gpu-terrain-dry-glsl.js`). Where sand fills or a playa lies the ranges and rolling detail give way. Settlements and coasts fade it out (`kc * kf`). The list depends only on the world's seed and record and on its broad ground without rivers. `?drylands=0` draws stage 2's ground.
  - **A world's knobs** (`body.b.landforms`): `{ dry: false }` turns it off (or `true`: on, for an icy or Venus-like world); `dunes`, `mesas`, `escarpments`, `yardangs`, `badlands`, `playas`, `pavement`: the share of each against 1 (0: none); `sand`: the dunes' height; `windAz`: one wind for every region, degrees east of north, where it blows to.
  - **A hand-made world's own** (Kelvaris, Nyxar; `src/space/authored.js`): `body.b.geology` overrides `geologyOf`'s numbers (`rangeM`, `beltWidth`, `scarpM`, `detailM`, ...); `body.b.landforms.fields` lists its regions in place of the generated mix (`world-fields.js`: canyons as two facing escarpments, fields of dunes, yardangs, badlands and playas by latitude, ridges round lakes and sea ice; nothing on liquid); `landforms.colors` its sand, pavement and strata colors.
  - **Marks:** `terrain3.js dryFlags(body, n)` gives `{ sand, playa, strata, arid, addM }`; the card gets the first four packed in the height texture's spare value. Plants stay off dry country and rocks off sand and playas on version 3 (`scatter.js dryBare`).
- **Impacts and volcanoes (stage 4, `stage4/README.md`)** change heights: after the dry land, `impacts.js` adds a world's craters, maria and volcanoes, oldest first (GLSL twin `gpu-terrain-impact-glsl.js`). They replace version 3's old full-list crater stamp (`craterRelief3`; versions 1 and 2 keep `world3d.js craterRelief`). A world has its **own features** (`impact-sites.js`: Sol's at their true places, a generated world's placed by its geology; at most a few hundred) and its **cell craters**: a size class is a level of the cube-face lattice (levels -3 and up), a cell holds one crater or none (`(class, face, ix, iy)` names it), radius 0.125 to 0.25 of the cell. A grid of spacing s carries the features over 2 s in radius (a mare always); the processor makes each patch's list (`impactList`, at most `MAX_IMP` = 128, sorted by age) and the card reads it from a table of `IMP_ROWS` rows (unit 12), one row a patch of the pass. A younger feature wipes the older ones of its own size and smaller inside it; a mare fills to its level (worked out once from what lies under it); inside fresh crater floors, volcanoes and maria the ranges' ridges and the scarps give way (`landforms(..., flatK)`), their uplift stays. `?impacts=0` draws stage 3's ground.
  - **A world's knobs** (`body.b.landforms`, with stage 3's): `craters` (the cell craters' density against the world's own, 0: none, and no crater of its own list), `craterAge` (the surface's age, 0 young and sparsely cratered, 1 old and saturated; the default from its air and activity), `volcanism` (how many volcanoes a generated world grows, 0: none; on a Sol world 0 turns its own volcanoes off), `maria` (a generated world's lava plains, 0: none; 0 on a Sol world turns its maria off).
  - **Marks:** `terrain3.js impactFlags(body, n)` gives `{ bright, dark, addM, list }`; the card gets bright (a young crater's rays, fresh ejecta) and dark (maria, lava, cinders) in the slope texture's spare values (now RGBA16F). The bounds (`geology.js boundKm`) take the volcanoes' heights (`addBound`).
- **Rivers and canyons (stage 5, `stage5/README.md`)** change heights: last, after the impacts and the playas, `rivers.js` caps the ground with each river piece's valley (`min(ground, bed + profile)`, softly) and lays its fans (GLSL twin `gpu-terrain-river-glsl.js`). The network is cells of the cube-face lattice, a level every two lattice levels from cells of about 150 km down to about 500 m (five on Earth): level 0 is routed once a world (a priority flood from the sea, or from a dry world's closed basins; the flow summed; the bed graded by Flint's law); a finer node runs to the nearest coarser river within 2.2 of its cells, or to its lowest neighbor, or ends in a pit, its bed never under what it runs into. A record (`(level, face, ix, iy)` names its node, its pieces in order) is a straight piece with its bed, channel, floor, walls, strata, meanders and wetness, or a fan (an alluvial fan or a delta). A grid of spacing s carries a record over `BAND_LO` = 8 s in size (its stream's cell, a canyon's width), faded in to 16 s; the processor makes each patch's list (`riverList`, at most `MAX_RIV` = 128, in order) and the card reads it from a table of `RIV_ROWS` rows (unit 13). A world's own canyons (`river-sites.js`): Mars's Valles Marineris and its outflow channels at their true places, a generated world's rifts out from its volcanic rises. `?rivers=0` draws stage 4's ground.
  - **A world's knobs** (`body.b.landforms`, with stages 3 and 4's): `rivers` (the network's density: the share of its levels, 0 none), `riverKind` (`'wet'` or `'dry'` over the default: wet with a liquid, dry with air and none, none airless), `canyons` (its own canyons' depth and the generated canyons' strength, 0 none), `fans`, `deltas` (0 none). Kelvaris and Nyxar get none by default.
  - **Marks:** `terrain3.js riverFlags(body, n)` gives `{ wet, dry, cutM, list }`; the card packs water and a dry bed with stage 4's bright mark in the slope texture's third value (bright + 2 q: q 1..7 a dry bed in sevenths, 9..15 water), unpacked per vertex. The water is the carved channel drawn wet (card only); the sea's own passes are not used for rivers.
- **Frames:** at most 32 new patches' heights a frame (`FRESH_PER_FRAME`), nearest first, a coarser patch standing in.

| pair | tolerance | checked by |
|---|---|---|
| JS twin vs `heightSmooth3` | < 1e-9 km, at fine and coarse spacings | `tests/terrain-v3.test.mjs` |
| the real height pass vs the twin, every level | <= 0.6 m (measured 0.24 m worst; 0.35 m on stage 4's features) | `tools/terrain-gpu-check.mjs` |
| card's finest vertices vs what is felt | <= 5 cm on steep ground (measured 2.3 cm worst) | `tools/terrain-gpu-check.mjs` |
| JS twin vs `heightSmooth3` on rivers, canyons and fans | < 1e-9 km | `tests/terrain-rivers.test.mjs` |
| the real height pass vs the twin on rivers and canyons | <= 0.6 m (measured 0.35 m worst, Earth; Mars 0.05 m) | `tools/terrain-gpu-check.mjs` |

## 4. Saves

- **A world where a craft of yours stands keeps its ground** (the ship or skiff landed, the Beetle out, you in your suit). The save writes `terrain: { pins: { "<system>:<body>": 2 } }` (or 3) only for such worlds on a version over 1. `SAVE_VERSION` is unchanged; a version 1 flight saves byte for byte as before.
- **On load** each pinned world gets its saved version (none written: 1, the ground the craft stands on); every other world gets the default. Where the default is 1, everything is 1: the default path draws version 1 only, so a flight saved on version 2 and loaded without the flag stands on version 1's rocks.
- **In flight** a world nothing of yours stands on moves to the default once the eye is past 3 of its radii (`terrain-sync.js`, once a frame); never near you.
- **Positions that depend on terrain:** the ship, skiff, rover and suit (covered by the pins); surface marks and probe landings (directions, unchanged; they clear rocks round them); settlements (placed the same on every version); bookmarks (system and object only, nothing terrain-dependent).

## 5. The hook for stage 3

`scatter.js registerScatterLayer({ id, off, cellM, dens(body), rock, collide, farM, shape(kind, a, b, seed) })` adds a layer (trees, outcrops, craters, grass). `shape` returns a rock's facets (today `rocks.js rockOf`); **the pool of 64 + 32 shapes replaces it there**. `instanceAt` is the one record the touch and the picture read; `cubesphere.js cellsOfPatch` lists a quadtree patch's cells. Not built: the pool, the generators, per-patch instance buffers, tree trunk colliders, erosion (inside version 3). Cube-face drainage is stage 5's network (section 3a).
