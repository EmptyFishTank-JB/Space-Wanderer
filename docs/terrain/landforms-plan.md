# Landforms plan: the variety a real planet has

*Terrain area plan and spec, 2026-12-22, written against `d932e93`. It adds no code. Rules it works inside: `contract.md`. Grok Bot's terrain spec and research in `claude_review/` are inputs.*

The owner's ask: worlds with every landform real geology and planetary science allow, with a sense of scale, tall relief, sand drifted round rock and long shadows. (Exo One gave the qualities only; nothing of it is copied.)

## 0. Where we are (measured)

Measured in Node on the game's own `relief()` (1,500 land points a world; slope is the median / 90th / 99th percentile in degrees):

| world | height cap `body.relief` | slope over 10 m | over 1 km | median relief in a 10 x 10 km box |
|---|---|---|---|---|
| Earth (Sol) | 7.65 km | 3.6 / 8.6 / 14 | 3.0 / 7.4 / 11 | 590 m |
| Mars | 4.07 km | 3.2 / 8.5 / 13 | 2.3 / 5.9 / 10 | 420 m |
| Moon | 2.08 km | 3.4 / 8.7 / 14 | 1.8 / 4.5 / 7 | 280 m |
| Tamsin | 7.72 km | 2.1 / 5.9 / 11 | 1.3 / 4.9 / 9 | 320 m |

The gentleness the owner saw (`mountains/README.md`) has four causes:

1. **No steep generator.** The finest height noise is about 210 m on Earth, at most 20 m tall. Slopes are the same at 2 m and at 250 m: below that the ground is smooth. Dry sand alone stands at 33 degrees.
2. **Clipping.** `shape()` eases ground over 0.3 of the cap to 60% and soft-clips over 0.7.
3. **The cap scales the wrong way.** `min(8, R * 0.0012)` gives small worlds *less* relief. Real low-gravity worlds hold taller relief (Mars spans about 30 km).
4. **No landform has its own shape** beyond ranges, plateaus and a few bowl craters.

A throwaway prototype (10 octaves of ridged multifractal, 24 km down to 40 m, 3.5 km tall) gave p90 slopes of 34 degrees at 10 m, a median 3.3 km of relief in a 10 km box, and cost 2 µs a sample in JS. The fix is affordable.

## 1. Catalog and how each is built

Build: **(a)** height field, **(b)** placed 3D formations, **(c)** both. **D** = needs the drainage work (section 6, stage 5) first. Sizes are approximate, from general planetary-science knowledge, not checked against sources; treat them as tuning ranges.

### Tectonic and volcanic

| landform | real size (height; width; slopes) | where | process | build |
|---|---|---|---|---|
| Fold and thrust ranges, massifs | 1–6 km over the base; ranges 50–400 km wide, 100s–1000s long; 25–45°, faces 50–70° | rocky and living worlds with plates | plate convergence, then erosion | (a) ridged multifractal along plate belts; arêtes from the ridge term |
| Fault scarps, escarpments, rift valleys | scarps 0.1–3 km; rifts 1–3 km deep, 30–80 km wide; 30–80° | plates; shrinking small worlds (lobate scarps) | faulting | (a) warped step along a fault line |
| Plateaus | 0.5–5 km; 100–2,000 km | continents, volcanic provinces | uplift, flood lava | (a) flat-topped uplift with an escarpment rim |
| Shield volcanoes | Earth 1–9 km from the floor, Mars to 22 km; 50–600 km; 3–10° | hotspots; Mars, Venus, Earth | runny lava | (a) broad cone, summit caldera, flow lobes |
| Stratovolcanoes, cinder cones | 1–4 km and 50–300 m; 5–30 km and 0.2–2 km; to 35° | subduction arcs, young volcanic fields | ash and thick lava | (a) concave cone, gullied flanks, crater |
| Calderas, lava plains, wrinkle ridges | caldera 1–80 km across, 0.1–2 km deep; ridges 100–300 m | volcanic worlds, lunar maria, Venus | collapse, flooding, cooling | (a) |
| Venus pancake domes, coronae, tesserae | domes ~25 km wide, ~0.7 km; coronae 100–1,000 km | crushing atmospheres | viscous lava, mantle plumes | (a) |

### Impacts

| landform | real size | where | process | build |
|---|---|---|---|---|
| Simple craters | depth about 0.2 D, rim about 0.04 D; under ~3 km (Earth), ~7 km (Mars), ~18 km (Moon); walls ~30° | everywhere, dense on airless | impact | (a) radial profile in cells, power-law sizes |
| Complex craters, peak rings, basins | depth 0.05–0.1 D, central peaks, terraces; basins to 2,000+ km, up to 10 km deep | above the sizes above (threshold falls as gravity rises) | collapse of the big hole | (a) second profile family |
| Ejecta, rays, secondaries | to several D | airless (fresh ones) | debris | (a) low blanket; rays are color only |
| Eroded and buried craters | shallow, soft rims, flat floors | Mars, Titan, old icy moons | wind, water, lava, ice flow | (a) age parameter on the same profiles |

### Water, ice and solution

| landform | real size | where | process | build |
|---|---|---|---|---|
| River valleys, floodplains, deltas | 10 m–1 km deep; 0.1–20 km wide | water worlds; dry on paleo-wet Mars; methane on Titan | flow | (a) **D** |
| Canyons and gorges | 0.3–3 km deep (Mars 5–10); 0.2–30 km wide (Mars 200); walls 40–80° | dry uplifted rock; Mars rifts | incision, faulting | (a) **D**; strata terraces on the walls |
| Badlands | 5–100 m; gullies 5–100 m apart; 30–50° | dry, soft sediment | flash erosion | (a) gully noise (no D needed) |
| U-valleys, cirques, fjords, moraines | 0.3–2 km deep, 1–6 km wide; fjords to 200 km long | cold wet worlds, high latitudes | glaciers | (a) **D** |
| Ice sheets and caps, polar layers | 0.1–3 km thick; scarps and spiral troughs | cold worlds, Mars poles | accumulation, flow | (a) |
| Karst: towers, sinkholes, pavements, labyrinths | towers 50–300 m near vertical; holes 10–1,000 m | warm wet limestone; Titan (methane) | dissolution | (c): holes and labyrinths (a), towers (b) |

### Wind, mass wasting and coasts

| landform | real size | where | process | build |
|---|---|---|---|---|
| Barchan and transverse dunes | 2–50 m high, 20–500 m wide; 10° windward, 33° slip face | sand plus wind: Earth, Mars, Venus (small) | wind, one direction | (a) asymmetric crest profile aligned to the wind |
| Linear dunes | 50–200 m high, 1–3 km apart, to 100s of km long | Namib, Titan | two winds | (a) |
| Star dunes, ripples, sand sheets | 100–400 m high; ripples under 1 m | shifting winds | wind | (a); ripples are shading only |
| Drifts and lee tails round rock | 0.5–20 m, tails 3–10 rock heights | any sandy windy world | deposition | (a) fill tied to the formation and boulder cells |
| Yardangs | 5–100 m, streamlined, in fields | Mars, deserts, Titan | wind cutting | (a), a few (b) |
| Talus, landslides | aprons at 30–37° | below any cliff | falling rock | (a) slope fill at cliff and formation feet |
| Mesas, buttes | 30–600 m; mesa wider than tall (0.1–10 km), butte taller than wide | layered rock, dry | caprock erosion | (a) terracing of a mask, talus skirt |
| Spires, hoodoos, towers, inselbergs | 3–300 m, 1–100 m wide | dry layered or jointed rock | differential erosion | (b) with talus in (a) |
| Arches, natural bridges, overhangs, cave mouths, lava skylights | spans 5–90 m | sandstone, lava, limestone | erosion, collapse | (b) |
| Coasts: beaches, sea cliffs, stacks, fjord coasts | cliffs 10–600 m (some 1 km), stacks 20–100 m | seas and lakes (incl. Titan) | waves, uplift | (c): cliff profile in (a), stacks and arches (b) |

### Icy moons and odd worlds

| landform | real size | where | process | build |
|---|---|---|---|---|
| Double ridges, grooved terrain, cracks | ridges 100–300 m, 1–2 km wide, 100s long | Europa, Ganymede, Enceladus | tides | (a) ridge pairs on great-circle arcs |
| Chaos blocks, nitrogen polygons, cantaloupe cells | blocks 0.1–10 km; cells 20–40 km | Europa, Pluto, Triton | melt, convection | (a) cellular noise |
| Ice mountains, giant scarps, equatorial ridges | 2–6 km (Pluto); Io to 17 km; Iapetus ridge ~13 km; Miranda cliff 10+ km | icy and tidal bodies | various | (a) |
| Bladed ice, penitentes, cryovolcanoes, plume vents | blades to 500 m; domes 1–5 km | Pluto, Enceladus | sublimation, venting | (c) |

## 2. The engine: how a height is composed

One pure function, `height(world, n, spacing)`, with a JS and a GLSL twin, in layers, later ones on top:

1. **Base** (today's plates, continents, sea level). Coastlines do not move: new generators fade out toward the coast, as the fine noise does now.
2. **Tectonics:** ranges, scarps, rifts, plateaus.
3. **Volcanoes**, from a seeded feature list.
4. **Water carving** (drainage).
5. **Craters**, by age: old ones before carving and wind on worlds with air; on airless worlds all go on top.
6. **Aeolian:** sand fills lows up to a regional sand level, dunes ride on it, drifts at formation feet.
7. **Talus** round placed formations, then the settlements' flats.

**Features live in cells.** Volcanoes, craters, buttes and formations are placed on the cube-face lattice (`cubesphere.js`), one level per size class. A sample visits only the cells whose features can reach it, so cost does not grow with the world's feature count (today `craterRelief` loops over every crater). A feature is named `(layer, face, level, ix, iy)`, as scatter is. The patch's feature list is made once on the processor and handed to the height pass in a small texture, so both twins read the same list.

## 3. How a world chooses its landforms

A new pure module, `geology.js`, derives one record a world from what the body already has (type, radius, gravity, temperature, atmosphere, volcanism) plus the seed. There is no age, liquid or sand field today, so they are derived:

- **activity** (0..1) from mass, volcanism and tidal heating; **surface age** = inverse of activity and weathering;
- **crater density:** high with no air and low activity, about 40% of that under thin air, about 5% under thick;
- **liquid:** water (earth-like), methane (icy, thick air, about 85–100 K), past water (some thin-air rocky worlds), none;
- **wind** strength and prevailing direction from the atmosphere (the weather's `windOf` bands);
- **relief ceiling:** about `min(9 km * 9.81 / g, 0.007 R, 22 km)`, times 0.6 for ice. Earth 9, Mars 22, Moon 12 km. This is a new v3 field; `body.relief` stays, because the seas, rocks and v1 use it.

| world | main landforms |
|---|---|
| Earth-like | ranges, rivers, canyons, glaciers, coasts, dunes, mesas, karst, volcanoes |
| Thin-air rocky (Mars-like) | big shields, deep rifts, craters (eroded), dunes, mesas, yardangs, dry channels |
| Airless rocky (Moon-like) | craters and basins, maria, wrinkle ridges, scarps, boulder fields |
| Crushing air (Venus-like) | lava plains, domes, coronae, tesserae, few craters |
| Icy | ridges, chaos, polygons, ice mountains, craters |
| Titan-like | linear dunes, methane rivers and lakes, labyrinth terrain |

**Regions, with no tile seams.** Weights are continuous functions of the point, never per-cell labels: the plate fields (uplift, distance to a boundary, continent), latitude and climate (rain, temperature), and three low-frequency noises (rock hardness, sand supply, local age), each domain-warped. Each generator's weight is a `smoothstep` of these. A generator runs only where its weight is above zero, so neighbors cross-fade over tens of kilometers and most ground pays for one to three generators. Mixing is by role (uplift adds, carving subtracts, sand fills by `max`), not a plain average, so a mountain next to a dune sea does not turn into a half mountain.

**Determinism and saves.** Everything is a function of seed, body and direction. All of it goes behind **`terrainVersion` 3** (the number `contract.md` reserved for erosion; it now covers these landforms too, and cube-face drainage moves from version 2 to 3, so `contract.md` needs that edit in stage 1). Version 3 stays unfrozen until it is the default, then any height change needs version 4. Pinned worlds keep their ground. `terrain-version.js`, `terrain-sync.js`, `world3d.js` and `render.js` compare against `TERRAIN_V2` in places; those become version ranges. Settlements keep their latitude and longitude; on version 3 their flats take version 3's local height with a wide apron (the contract's "heights stay on version 1" rule would leave ports on pillars or in pits).

## 4. Precision, the contract, LOD, and the 320 x 180 picture

**Precision.** A float32 direction holds an Earth-size world to about 0.5 m. On a 60 degree face that is nearly 1 m of height error, and noise finer than about 10 m would step. So no new noise reads `n * frequency`. Octave wavelengths are powers of two in meters, and a coordinate is (integer cell of the patch's middle, worked in float64) + (fraction + the vertex's offset from that middle, small). The draw pass's offsets already work this way. JS and GLSL then hash the same integers. Parity target stays 0.6 m, tested on cliffs, crests and feature rims too.

**Felt = drawn.** With cliffs, the smooth function and the triangles differ by meters. On version 3 the felt ground is **the finest level's own triangles** (vertex spacing about 1.2 m on Earth): `heightAt` looks up the three lattice vertices and interpolates, with the same diagonal as the mesh and no morph near the eye. This is the rule rocks already follow. Heights are cached in small tiles (three samples a cold query, almost none warm). Craft, gear, suit, wheels, rocks, plants and the sun-on-ground test all go through `terrain-sample.js`.

**Who computes it.** Version 3 runs only on the unified surface. The default card path still builds its near rings in JS from `relief()`, so **the unified path must become the default before version 3 can**. The processor renderer stays on version 1, unchanged.

**LOD from orbit to 1 m.**
- *Band-limit by spacing:* each generator drops octaves and features under two vertex spacings and puts their mean in (a dune field's mean height, a crater field's roughness as shading).
- *No popping:* the height pass writes two heights a vertex, at its own band and at its parent's; the geomorph blends between them as it blends positions.
- *Bounds:* cliffs break `HEIGHT_SLOPE = 0.4`. Each patch gets a min and max from its region weights and feature list, used for culling, split distance and the horizon.
- *Far view:* the map's color and normal textures must be painted from the same function at coarse spacing, so what is seen from orbit is what is there.

**What reads at 320 x 180.** At the default 71.6 degree lens, focal length is 222 px: one pixel is 4.5 mrad, and a feature needs to be about **distance / 55** to span 4 px (2 m at 100 m, 18 m at 1 km, 180 m at 10 km). The eye-height horizon is about 5 km on Earth and 2.5 km on the Moon; mountains show far past it. What sells scale, in order:

1. **Silhouettes** against the sky: crests, rims, spires.
2. **Aerial layering:** each ridge line a distinct haze tone, to 50–100 km on worlds with air; hard contrast and black shadow on airless ones.
3. **Long shadows.** The unified surface casts none today. Plan: a three-level sun-height map round the eye (about 512², made by the height shader, refreshed a slice a frame), marched per pixel, out to about 40 km.
4. **Things of known size:** strata bands at least 2 px, boulders, talus, the ship and Beetle.

Detail under 2 px goes into color and normal, never into geometry that shimmers.

## 5. Cost

Frame today on the owner's RTX 3060 Ti: about 7–14 ms (`docs/golden/README.md`'s last committed card table is older and slower, 12–33 ms; re-run it as the baseline for stage 1). Target 16.7 ms. These are budgets, not measurements:

| item | budget a frame | how it is held |
|---|---|---|
| Height pass (new patches only, cached) | 1.0 ms | at most N patches a frame, coarse patch drawn until ready; finer patches predicted ahead |
| Terrain draw and surface shader | +0.5 ms over today's unified | landforms cost nothing here: same mesh |
| Terrain shadows | 1.0 ms | 16–24 taps, map refreshed in slices |
| Formations (stage 6) | 1.0 ms, ≤ 60k triangles | instanced, LOD by screen size, impostors |
| JS terrain work (quadtree, feature lists, collision) | ≤ 2 ms total | height tiles, per-patch lists cached |

Worst case to watch is the JS side: relief is called by rock placement, the wheels and the gear, and a new sample may cost 3–5 times today's 4–15 µs. Each stage records `relief()` µs a sample, golden-run JS ms and card frame ms (add a WebGL timer query for the height pass).

## 6. Stages

Each is one agent's job, behind `?terrain=unified` (plus `?terrainv=3` until the flip). Every stage also needs: parity tests (twin < 1e-9 km, shader ≤ 0.6 m, `tools/terrain-gpu-check.mjs`), seam and continuity tests across faces and region edges, version 1 bit-for-bit unchanged, golden run all pass, card frame ≤ 16.7 ms median on the steps it passed before, and fixed-viewpoint shots (a committed `views.json`, as `tools/mountain-shots.mjs` does) on the owner's card.

1. **Version 3 core, and mountains.** `geology.js`, the region weights, power-of-two lattice noise, two-height band limit, patch bounds, felt-equals-finest-triangles, version ranges, the `contract.md` edit, ridged ranges and fault scarps, no clipping. *Done:* on Tamsin and Mars a range rises ≥ 3 km within 10 km with p90 slope ≥ 30°; a landed ship and the Beetle sit within 5 cm of the drawn mesh on 35° ground; a descent shows no pops (frame-difference measure); `mountain-shots` before and after.
2. **Scale and light.** Terrain shadows, aerial layering, silhouettes and map colors from orbit. No heights change. *Done:* low-sun shots from four viewpoints show shadows kilometers long; no crawl over a 60-frame pan; shadow cost ≤ 1 ms on the card.
3. **Dry land and wind.** Plateaus, escarpments, mesas and buttes with strata and talus, the dune families, sand fill and drifts, yardangs, badlands. *Done:* a fixed view of each; dune crests run square to (or along) the world's wind; the Beetle climbs a windward face and slides or stops on a slip face.
4. **Impacts, volcanoes, ice.** Cell-based crater size classes with age, basins, shields, cones, calderas, lava plains, Venus and icy-moon features. *Done:* crater depth-to-diameter tests on both sides of the gravity threshold; no full-list crater loop on version 3; views on Moon-like, Mars-like, Venus-like, icy.
5. **Drainage and water landforms.** Priority-flood on a cube-face grid (one step of it, about 30 km on Earth, is far too coarse for a canyon), then rivers stored as **line segments in cells** with meanders, and height cut by distance to the line with a profile by size: V valley, canyon, floodplain, U trough. Small tributaries are generated per cell. Also fjords, deltas, coastal cliffs, karst holes and labyrinths, base mask so ports are not carved. *Done:* a river flows downhill end to end in a test; no pole or face-edge break; canyon and fjord views; drainage still built in slices. *Built 2026-12-26 (`stage5/README.md`):* the network in cells (five levels on Earth), valleys by flow (V, floodplain with meanders, canyon), deltas, alluvial fans, Valles Marineris and generated rifts; ports kept flat. Not yet: fjords, U troughs, coastal cliffs, karst, level 0 built in slices.
6. **Formations.** Placed 3D spires, arches, hoodoos, stacks, outcrops and ice blades (generated pool, Blender-designed, per the "generated, not stored" decision), with talus in the height field, seeded cell placement, LOD and impostors, and **mesh collision** (today's rock collision is one surface per radial line, which cannot pass under an arch). *Done:* walk and drive under an arch; felt equals drawn within 5 cm; visible from 5 km without popping.

**The existing TODO.** "Cube-face drainage, then stage 3" is reordered: drainage becomes stage 5 here. **Unified terrain stage 3** (world scatter and craters) is *partly superseded*: its craters move into stage 4 (height plus decals) and its outcrops and cliff chunks into stage 6; trees, grass, the rock pool and wind sway stay as a separate scatter job that can run beside stages 2–5. **Stage 4** (weather on the ground) stays as written, after these; only "rivers that flow as water" waits on stage 5. Rocky-world generation's plates and climate feed section 3; ocean O0 is untouched.

**Making it the default** is its own gate after stage 3 at the earliest: the unified path's known gaps (the cloud sheet between 400 and 120 km, soft ground up close, cities and rivers on it) closed or accepted by the owner, then version 3 frozen.

## 7. Questions for the owner

1. **Real worlds:** should Mars, the Moon and the others in Sol get their famous features at their true places (Olympus Mons, Valles Marineris, Tycho), or generated terrain of the right kind? (Suggested: a short authored list on top of the generator.)
2. **Realism or drama:** real proportions (a giant shield volcano is a gentle 5° slope), or steeper and more frequent than real near where you fly? (Suggested: real sizes, with cliffs and peaks placed more often than real.)
3. **Driving:** may cliffs, canyons and dune faces block the Beetle so you go round or fly, or should every region keep a drivable way through?
4. **Moving ports:** settlements stay at the same map position but their ground height changes on version 3. Is that all right? (Craft you left landed keep their old ground either way.)
5. **Which matter most first** after mountains: desert (mesas, dunes), craters and volcanoes, or canyons and rivers? The order of stages 3–5 can change, though canyons are the biggest job.
