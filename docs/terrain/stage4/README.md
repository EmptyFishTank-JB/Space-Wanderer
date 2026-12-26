# Terrain landforms, stage 4: impacts and volcanoes

Built from `../landforms-plan.md` section 6, stage 4 (craters and volcanoes; Venus's domes and coronae and the icy moons' ridges and chaos wait). Terrain version 3 only (`?terrain=unified&terrainv=3`). Versions 1 and 2 are unchanged (their texture-matched crater stamp is as it was). It changes version 3's heights (version 3 is not frozen). `?impacts=0` draws stage 3's ground.

## What it builds

| feature | shape | sizes (real proportions) |
|---|---|---|
| simple crater | a bowl about a fifth as deep as wide, a rim 0.036 D high, ejecta thinning as r^-3 with streaky hummocks | under the transition diameter: 3.2 km on Earth, 19 km on the Moon, 8.5 km on Mars (it goes as 1 / gravity; half that on ice) |
| complex crater | flat floor, central peaks, terraced walls (scalloped, slumped smooth in places), depth 0.13 Dt (D / Dt)^0.3 | over the transition: Copernicus about 4 km deep |
| peak-ring basin | a ring of peaks at half the radius, the central peak gone | from about 9 Dt |
| multi-ring basin | outer ring scarps facing in at 1.45 and 2 radii | from about 25 Dt (Orientale, Imbrium, Hellas) |
| secondary chains | rows of pits running out from a big young crater, 1.5 to 2.4 radii | over 4 km radius, young |
| rays, fresh blankets | card only: bright streaks out to 4 to 34 radii | young craters (Tycho's the longest) |
| degradation | rims lower, bowls shallower and rounded, terraces and peaks gone, rays gone | by age; an airless world's spread evenly, a thin air's skewed worn, a thick air's worn |
| maria, lava plains | dark (card), flat: each floods to its level (worked out once: the 85th percentile of what lies under it), wrinkle ridges | the Moon's in the look's places; a generated airless or volcanic world's in its low basins |
| shield volcano | a broad dome (max slope 1.5 H / R), a flat-floored summit caldera, flow lobes, radial flows, lava channels (card), a basal escarpment on some | Olympus Mons 22 km over 600 km, its cliff 6 km; Mars-scale where gravity is low |
| stratovolcano | a concave cone with a summit crater and gullied flanks, some breached | 1 to 6 km over 5 to 30 km (Fuji, Kilimanjaro, Mount St Helens with its blown-out side) |
| cinder cone field | cones 0.4 of their base flat-topped with a summit crater, at about 31 degrees | 50 to 300 m in fields 10 to 60 km |
| caldera | a flat floor under a wall, a resurgent dome | 5 to 35 km (Yellowstone, Toba, Crater Lake) |
| volcanic rise | a broad dome under a province | Tharsis 7 km over 4,400 km, Elysium |

- **Cells, not a list.** A world's craters by the million are in cells: a size class is a level of the cube-face lattice (levels -3 and up), a cell holds one crater or none, its radius 0.125 to 0.25 of the cell, so the 3 x 3 cells round a point hold all that reach it. A grid of vertex spacing s carries the craters over 2 s in radius (their mean is about nothing). The density is a share of cells, the same to the km² anywhere on the cube; on Mars it falls over the northern lowlands, on a generated world it wanders with a broad noise. A world also has a list of its own (Sol's authored ones, a generated world's volcanoes, maria and basins: tens to a few hundred).
- **Order.** Everything is applied oldest first. A younger feature wipes, inside it, what older ones of its own size and smaller left (a small crater does not dig a basin's whole relief); a mare fills over everything older to its level; a volcano buries what it stands on. Inside fresh crater floors, volcanoes and maria the ranges' ridges and the scarps give way and their uplift stays.
- **On the card.** The processor makes each new patch's list (at most 128, sorted) and sends it in a table (unit 12, one row a patch of the pass); the height pass evaluates the same profiles (`gpu-terrain-impact-glsl.js`). The shadow maps' windows get their bigger features (over 16 of the window's spacings). The bright and dark marks go in the slope texture's two spare values (now RGBA16F) for the look (`gpu-terrain-impact-look.js`).
- **Where.** Sol: the Moon's basins (South Pole-Aitken, Imbrium, Serenitatis, Crisium, Nectaris, Humorum, Nubium, Tranquillitatis, Fecunditatis, Smythii, Moscoviense, Orientale), its 28 maria (the look's places) and big craters (Tycho, Copernicus, Kepler, Aristarchus, Giordano Bruno, Proclus, Plato, Grimaldi, Clavius, Ptolemaeus, Petavius, Langrenus, Theophilus, Eratosthenes, Archimedes, Alphonsus, Arzachel, Albategnius); Mars's Olympus Mons, the Tharsis Montes, Alba Mons, Elysium, the Tharsis and Elysium rises, Hellas, Argyre, Isidis, Utopia, Huygens, Schiaparelli, Gale, Jezero, Lyot; Earth's volcanoes (Mauna Kea and Loa, Kilimanjaro, Fuji, Etna, Vesuvius, Rainier, St Helens, Teide, Erebus, the Andes' and Mexico's, Ararat, Elbrus, Damavand, Mayon, Klyuchevskaya, Shasta, Hood, Ruapehu, Taranaki), calderas (Yellowstone, Crater Lake, Toba, Long Valley, Ngorongoro), cinder fields (San Francisco, Michoacan, Chaine des Puys, Auckland, Harrat Rahat) and craters (Meteor Crater, Wolfe Creek, Pingualuit, Lonar, Ries, Manicouagan, Gosses Bluff); Mercury's and the moons' craters where their looks paint them; Venus's shields and craters; Io's paterae. Earth's ground is not real elevation, so each volcano stands its real height over the ground round it. Earth has no generated craters; Sol's other worlds' generated craters are smaller than their authored ones (under 1.2% of the radius). Valles Marineris waits for stage 5.
- **A generated world** grows its features by its geology: shields at the plates' hotspots (or its own where it has no plates), up to its relief ceiling (22 km on a low-gravity world); stratovolcanoes along the plates' ranges, or round its shields; cinder fields and calderas round them; lava plains in its low basins; big basins on an old airless world. An active world gets many, a living world or a big rocky one a few (old ones), a small or icy dead world none. Hand-made worlds with a look of their own (Kelvaris, Nyxar) get none until their record asks.
- **Knobs** for a world's record (`body.b.landforms`): `craters`, `craterAge`, `volcanism`, `maria` (see `../contract.md` 3a). `terrain3.js impactFlags()` gives the marks to other code.
- **The Beetle** (limit 34 degrees) drives out of a worn crater; a young bowl's wall is over 34 degrees near its rim and holds it most ways (`tests/terrain-impacts.test.mjs` drives it). Driving off a rim is allowed.

## Pictures

`sheet-*.png`: left `?impacts=0` (stage 3's ground), right this stage, the same cameras (`views.json`), 640 x 360 at render scale 1, HIGH effects, clouds off, the jump's flash gone, orbit lines off, SwiftShader **without the terrain materials**. On a real card, with materials:

```
node tools/terrain-impact-shots.mjs --realgpu
node tools/terrain-impact-shots.mjs --pops --realgpu --world moon --views small-craters
node tools/terrain-gpu-check.mjs
```

## Measured (cloud container, SwiftShader as the card; frame times are SwiftShader's, not a real card's)

- **Card against processor** (`gpu-check.json`, the game's own height pass with its per-patch lists, patches placed on every kind of feature at its middle, wall, rim and ejecta and on the cell craters): 0.35 m worst at any level (Earth, where heights are biggest; the Moon 0.04 m, Mars 0.05 m, the volcanic world 0.08 m, the cratered world 0.05 m); none over 0.6 m. On the finest vertices of ground at 30 degrees or steeper, felt against drawn: 4.4 cm worst (Tamsin), 0.8 to 3.1 cm on the stage 4 worlds. A patch's list: at most 30 features (the cratered world and the Moon), never past the 128 the card takes.
- **The JS twin** agrees with `heightSmooth3` to under 1e-9 km at every spacing (`tests/terrain-impacts.test.mjs`, and stage 1's twin test with the parent grid's height).
- **Shapes** (`tests/terrain-impacts.test.mjs`): a young simple lunar crater's depth 0.14 to 0.26 of its width; Copernicus 2.5 to 7% of its width deep, a flat floor, a central peak; Tycho 3.5 to 6 km deep, rays out past six radii; Olympus Mons over 18 km above its plains, a caldera over 1.5 km deep, a basal escarpment steeper than 20 degrees; Hellas kilometers below its rim; Meteor Crater 120 to 230 m deep; Mare Imbrium level and dark over its middle.
- **Driving:** the Beetle gets out of a worn crater (walls mostly under 25 degrees); a young bowl's walls are over 34 degrees near the rim and hold it most ways (speed, or a lower stretch of the wall, can see it over).
- **A sample of the ground** in Node (a shared 4-core machine with a SwiftShader run beside it, so rough): a felt-height query on local ground 30 to 41 microseconds warm with the impacts, 11 to 27 without (Mars, the Moon); 90 to 124 microseconds cold, while the cells' craters are first made (kept in an open-addressed table, 2^19 entries a world). Making a world's features: under 20 ms, the Moon 0.5 s (its 28 maria's levels; not yet sliced into the arrival's preparation).
- **Pops** (`--pops`, the Moon's small-craters view, 12 steps closing from 3 km): each step's picture differs from the last by 4.3 to 8.6 grey levels, falling smoothly as the steps shrink; no step stands out of its neighbors but the last, which moves 0.5 km where the one before moved 90 m (its ratio 1.9). `check.json` keeps the numbers.
- **Frames** (SwiftShader, 640 x 360; `check.json`): 0.35 to 1.6 s a frame, before and after alike. No real card has run it.


## Left rough

- The card has not run any of it: the look with materials, the frame budget (the height pass now loops its patch's features, about 30 at most, twice for a crater's two grids), the shadows' windows with their craters.
- Terraces on a big fresh crater still read as rings from some angles, though scalloped and slumped in places.
- Shield volcanoes are true to life (Olympus Mons is 5 degrees on its flanks), so from far off and high up they read as gentle domes; their calderas and Olympus's cliff are what shows.
- Mars and the Moon kept stage 1's ridged ranges; on a cratered world their ridges now give way over the whole world (65% on an old airless one, 35% on a thin-air rocky one) so the craters lead. Mars still looks more alpine than it is.
- The craters of Sol's worlds are not tied to elevation data (none is in the game); Earth's volcanoes stand on whatever ground is there. Mare levels come from the ground under them; overlapping maria are held to within 150 m of the older one.
- Generated craters on Sol's worlds are random in place (only the big ones are real), as the painted textures' small craters are.
- Venus's domes and coronae, the icy moons' ridges and chaos, cryovolcanoes, wrinkle ridges as more than a low noise, and lava tubes and skylights are not built. Lava channels and rays are colors only (card).
- From orbit the map does not show the new craters, rays or maria beyond what the world's texture already paints (the Moon's and Mars's do).
- A world's features are made on first ask (up to 0.5 s on the Moon), not sliced into the arrival's preparation.

