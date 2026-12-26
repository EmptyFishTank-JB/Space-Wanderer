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

MEASURED_HERE

## Left rough

ROUGH_HERE
