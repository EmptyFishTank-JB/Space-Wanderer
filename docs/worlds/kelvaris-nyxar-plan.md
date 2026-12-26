# Kelvaris and Nyxar: two worlds in Mavis 1102's system

*Worlds area plan, 2026-12-22, written against `acd0100`. Docs only: no code or data changed. Concepts followed: `assets/concepts/kelvaris/` (README, the three fauna sheets, the aerial sheet) and `assets/concepts/nyxar/` (README, the three sheets). They are adapted, not copied. No new peoples.*

**Status:** W1 (records, `noPorts`, Haldane Station over Kelvaris, save safety; `tests/kelvaris-nyxar.test.mjs`, shots in `docs/worlds/w1/`) is built. W2 and W3 (looks, sky, light, the giants in the sky, weather knobs; `tests/kelvaris-nyxar-looks.test.mjs`, shots in `docs/worlds/kelvaris-nyxar/`) are built. W5 (the Frosthorn and herds by species, `src/flight/herds.js`, shots in `docs/worlds/kelvaris-nyxar/fauna/`) is built. L1 and L2 (landforms on terrain version 3 only) are built (`tests/kelvaris-nyxar-landforms.test.mjs`, shots: `docs/worlds/kelvaris-nyxar/landforms/`, made with `tools/kelvaris-nyxar-shots.mjs --views .../landforms/views.json --out .../landforms --query "&terrain=unified&terrainv=3"`).
Still missing from the terrain generators, and not faked here: an ice fill level (so nunataks stand in flat ice), crevasses, chaos blocks and double ridges, a true rift or branching canyon (today two facing escarpments, so the ground outside is not raised back), craters and vents (stage 4), a way to fade the global ranges and fault scarps off the lakes and sea-ice shapes (only the regions keep off them), and lake and lead liquid on version 3 itself.
Two differences from the text below: the `geology` override is not on the records yet (no code reads it, and its shape is for the terrain work to set), and signal sources and ambient traffic also skip `noPorts` worlds.

**The draw:** one system, Gauss 2724, with four hand-made worlds: **Tamsin** (Earth-like, settled), **Damian 1020** (ocean), **Kelvaris** (ice) and **Nyxar** (methane), under two ringed giants.

## 1. Where they live

The owner's decision: Mavis 1102's system. Measured with the game's own code: `mw1:-1.0.0.11`, a red dwarf of 0.31 solar masses and 0.0087 solar luminosities, 15 ly from the galaxy's middle. Mavis orbits at 0.25 AU (169 K, 1,102 Earth masses, radius 144,628 km, rings 188,000 to 390,000 km).

| | Kelvaris | Nyxar |
|---|---|---|
| Orbits | Mavis 1102 | a new ringed giant at 0.89 AU (working name Gauss 2724 g) |
| Distance from its giant | 483,500 km | 486,000 km |
| Day = orbit (locked) | 28 h | 4 d |
| Inclination to the rings | 10° | 8° |
| Giant in the sky | Mavis 35° wide, rings out to 108° across | 14° wide, rings 30° |
| Sunlight (Earth = 1) | 0.14 | 0.011 (Titan's own figure) |

- **Kelvaris** fits between the rings (outer edge 390,000 km) and the first generated moon (689,000 km), far inside Damian (2,020,000 km). A locked moon there takes exactly the first sheet's 28 h. Mavis stays still in the sky and is never seen from the far side; the rings open and close once a day; Mavis eclipses the star for up to about 3 h a day in much of the year.
- **Nyxar** cannot circle Mavis: methane needs about 90 K, which this star gives at 0.89 AU (3.5 times Mavis's distance; the game's formula gives 90 K). The system has no outer giant (beyond Mavis: an icy planet at 0.37 AU and a belt at 0.54 AU), so author one: Saturn-like, 95 Earth masses, radius 58,000 km, rings 1.3 to 2.2 radii, a 546-day year. Its orbit is 443 light-seconds out (Mavis is at 125), inside the 4,000 that counts as within reach.
- Neither moon's gravity or tides are simulated beyond its orbit. Real physics to know: a 0.78-Earth-mass moon is very large (drama, as Damian already is), and tides that close to Mavis would heat Kelvaris strongly unless its orbit is nearly circular. We use that: tidal heat keeps the ocean liquid and the leads open.

**How they are added.** As Damian and Tamsin are: in `applyAuthored` (`src/space/authored.js`), after generation, so no draw of the generator moves. New ids (`p4k`, `pn`, `pnm`), `authored: 'kelvaris' | 'nyxar_giant' | 'nyxar'`, and one new flag, `noPorts: true`. All three follow `mavisAt`, as Mavis does.

**Saves and versioning.** `SAVE_VERSION` and `terrainVersion` pins need no change (no craft stands on a world that does not exist yet). The risk is code that picks from "every body in the system":

| where | what adding bodies would do | fix |
|---|---|---|
| `ports.js stationsIn` hosts (excludes only `tamsin`) | the new giant and Kelvaris re-deal Gauss's four stations (now on Mavis, Damian, planet c and moon Mavis 1102 2) | skip `noPorts` |
| `ports.js basesIn` sites (same) | Kelvaris (0.9 g) and Nyxar (0.18 g) are landable, so generated settlements move | skip `noPorts` |
| `missions.js` `major` worlds, `conflict.js zonesIn` | the current board's offers and any combat zones are re-dealt | skip `noPorts`; the new worlds get authored missions |
| `discovery.js` survey | one extra random draw a body from the sim's stream, for later surveys of this system | accept (as with Tamsin); note it |

Do **not** key the skip on `authored`: Damian is a station host today and must stay one. Accepted missions are stored whole, so they survive. Body counts on the map change. A test must pin today's four station hosts, the six settlements and one mission board, before and after.

## 2. World records

Both keep `type: 'icy'` (so no table keyed by type changes) and add `liquid`, `breathable: false` and a `geology` override (generator weights, wind, `drama`). Both take the owner's full drama for generated worlds; "drama" below marks what is chosen for effect.

| | Kelvaris | Nyxar |
|---|---|---|
| Radius; mass (Earth = 1); gravity | 5,925 km; 0.78; 0.90 g (sheet) | 2,900 km; 0.037; 0.18 g |
| Air | `thin`: 0.45 bar, N2 74%, O2 25%, Ar 1% | `thick`: 1.5 bar, N2 95%, CH4 5%, tholin haze; about 5.6 kg/m³, over 4 times Earth's |
| Temperature | mean 190 K (-83 °C), 153 to 233 K across it: the star gives 169 K, the rest is greenhouse, tides and Mavis's glow | 92 K |
| Color of the sky | pale steel blue, a thin white horizon; stars by day near the zenith | amber-orange haze, darkening to brown; blue-gray fog below |
| Liquid | a subglacial ocean; a few open leads (drama: at this cold they should freeze within hours, tidal cracking reopens them) | methane and ethane lakes and small seas near the north pole, rivers to them; equator dry |
| Auroras | yes, from Mavis's magnetosphere, strongest at high latitude on the Mavis side | none (too far from the star, haze) |
| Relief cap today (v1) / on v3 | 4.3 / about 6 km | 2.1 / about 12 km |

- **Light (drama).** The star is orange, so true-color ice would look peach and Nyxar near night. Lift Nyxar's exposure to a readable dusk and grade Kelvaris toward the sheets' blue in shadow.
- **Nyxar's sky (drama).** Real Titan haze hides its planet completely. Ours lets the giant and rings show as a soft disk, clear above the haze.
- **Nyxar's waves.** Low gravity makes waves **slow**: a 10 m wave moves at about 1.7 m/s against 4 on Earth. It does not make them low; for the same wind it makes them taller. They are **low because the wind is weak** (`seaK` about 0.2, under 1.5 to 2 m/s): significant height 0.2 to 0.4 m, period about 6 s, mirror calm often. Low liquid density does not change wave speed; it does change floating (`craft.js seaContact` assumes water, 1,025 kg/m³; methane-ethane is about 500 to 600, so a hull sits much deeper). The liquid record carries density, refractive index (about 1.29), color and absorption: clear but dark with tholins, over black bottoms.

## 3. Landforms

Generators and stage numbers are `docs/terrain/landforms-plan.md`'s. All version 3 landforms show only with `?terrain=unified&terrainv=3` until that becomes the default (after stage 3 at the earliest). This area adds per-world weights; it does not write terrain code while stage 1 is in progress.

| Kelvaris | share of ground | stage | Nyxar | share | stage |
|---|---|---|---|---|---|
| Ice plains (smooth sheet, polygons, pressure ridges) | 45% | 4 | Linear dunes, dark hydrocarbon sand, equatorial | 35% | 3 |
| Glacial mountains (ridged ranges, scarps) | 25% | **1** | Hilly water-ice bedrock, fault rifts | 25% | **1** |
| U-valleys, cirques, fjord-like troughs | in the ranges | 5 | Methane rivers and lakes, dark shores | 20% (poles) | 5 |
| Crevasse fields, chaos blocks, double ridges | 15% | 4 (crevasses are **not in the catalog**: ask terrain to add them) | Labyrinth (dissolved plateaus) | 10% | 5 |
| Craters, cryovolcanic vents | 10% | 4 | Yardangs, badlands; few soft craters | 10% | 3, 4 |
| Ice blades, towers, crystal outcrops | scattered | 6 | Ice boulders, overhangs, shore stacks | scattered | 6 |
| Ice caves | a few sites | after 6 | **Fog canyons** | rifts first | 1 (rift), 5 (branching) |

- **Ice caves** need placed meshes with mesh collision: stage 6 gives arches and overhangs; walk-in caves are later work.
- **Leads and lakes before stage 5:** the look paints a sea mask (as Earth's does), so flat liquid with a shore works on today's ground. Two checks for that stage: `body.seas` is true only for `earth_like` and water worlds, and `wetAt` prefers the plate terrain over the mask.
- **Dark shores** are material and color, not height.

## 4. Weather

Reuse `weather.js` (one model, the ten genera) and the volume clouds. New per-world knobs, read by both the JS and the card:

| knob | Kelvaris | Nyxar |
|---|---|---|
| `genusScale` (weight per genus) | cirrus, cirrostratus, snow nimbostratus up; cumulonimbus off | stratus and fog up; a few tall methane convective towers near the poles; little cirrus (today `ice` boosts it for any icy body) |
| humidity and cloud base | dry, low base | wet lowlands, dry dune belt |
| `windScale`, gusts | strong: blizzards (drama: thin air carries little snow) | very weak |
| `fogPool` (fog below a height over sea level) | ice fog over leads | **new**: fills canyons and lake basins, thins with height |
| precipitation | snow, blizzard, diamond dust glints | methane drizzle: sparse, big, slow drops |

- **Ground precipitation does not exist outside cities and Blackwater.** Reuse the city's rain and snow pass (`gpu-city-wx.js`) as a world pass, driven by `rainOfMix`. This overlaps the TODO's "weather on the ground" (unified stage 4): one of the two builds it, not both.
- **Blizzard:** snow streaks plus visibility down to 50 to 200 m for minutes, announced on the HUD.
- **Aurora:** nothing in the game draws one. New card-only pass: curtains at 80 to 200 km along magnetic latitude ovals, depth-correct behind mountains, seen from ground and orbit.
- Do not bake Nyxar's haze into its cloud map: a mean cover over 0.5 makes the sky one rain deck (`totalDeck`). Haze is the air's job; clouds are the weather's.

## 5. Fauna

Sizes are the sheets' (Kelvaris) or rough readings from their human silhouettes (Nyxar), beside the Trailglass Beetle: **8.3 m long, 4 m tall**.

| World, creature | role | size | runs on | model and budget (lod0 / lod1; texture) |
|---|---|---|---|---|
| K **Frosthorn** | grazer herds | 2.5 m shoulder | herd | Blender; 12k / 1.5k; 1024 |
| K **Shellcrawler** | slow detritivore | 2 m long | herd (singles, very slow) | Blender; 8k / 1k; 1024 |
| K **Glacial Stalker** | pack predator | 3 m long | new: ground pack | Blender; 12k / 1.5k; 1024 |
| K **Gale Wing** | huge glider | 12 m span | flier | Blender; 10k / 1.5k; 1024 |
| K **Aurora Moth** | night swarm, glows | 6 m span | flier, spawns only in aurora | Blender; 6k / 800; 1024 |
| K **Crystal Leviathan** | under ice | 12 m long | new: surfaces in leads | Blender; 20k / 3k; 2048 |
| N **Tar Strider** | tall grazer in shallows | about 9 m tall | herd, wading | Blender; 18k / 2.5k; 2048 |
| N **Tarback Beetle** | shore grazer | 2.5 m long | herd | Blender; 8k / 1k; 1024 |
| N **Mist Hound** | pack stalker in fog | 1.2 m shoulder | new: ground pack (shared with the Stalker) | Blender; 12k / 1.5k; 1024 |
| N **Methane Skimmer** | glider low over lakes | 7 m span | flier | Blender; 8k / 1k; 1024 |
| N **Hydro-Leviathan** | surfaces off shores | 25 m long | new: surfacing (shared) | Blender; 25k / 3k; 2048 |

Herd animals also need a far lod of a few hundred triangles. All go through `assets/fauna/<id>/`, `tools/model-import.mjs` and `tools/fauna-import.mjs`, with a pose and motion module each, as the Knockbell. That path has plain named colors: textures need the importer extended.

**What the systems can and cannot do today.**
- **Herds** (`render.js detail`, `gpu-last.js BEAST`) are one hard-coded box animal, 3 to 7 to a herd, seen to 520 m. Needs: species per world, a model mesh per species, legs that animate, reach by size. The wet test only knows `earth_like` and water worlds, so **herds would walk onto Nyxar's lakes** until fixed. Animals have no collision.
- **Fliers** (`fauna.js`) are Mavis-only and placed by air pressure in a giant. Over ground they need a height-over-ground band and terrain avoidance; reuse the pod wheeling and the roaming spawner. The unused shapes in `src/flight/fauna/` (`mantaMesh`) can stand in for a ray before its model exists.
- **New behavior:** the ground pack (track, circle, back off) and surfacing (rise, breathe or breach, sink).

**Later, ranked.** Kelvaris: Rime Drifter, Crag Hopper, Rime Hawk, Aero Spoonbill, Glacier Mole, Cryo Beetle, Ice Wraith, Frostweaver, Ridge Wyrm, Slush Mantis, Thermal Leech; Abyssal Ray and Brine Carp wait on underwater play. Nyxar: Crag Drift-Ray, Vapor Stalker, Bog Sponge-Drake, Mud Hopper, Rime Shrike, Crust Borer, Bitumen Crawler, Pitch Worm, Reed Stalker (needs reeds), Brine Skate (lakebed).

## 6. Gameplay

- **Frontier worlds:** no settlements or stations of their own. Quill Terminal and Gauss's other ports are the base.
- **Survey:** both carry `bio: 4` signals and rover sites (vents, mats). New: a creature scan from the Beetle or suit (hold on target), logged by species, paid as exploration data.
- **Hazards:** cold (a suit and cab heat budget); blizzard and fog visibility; **thin ice** (within a margin of a lead the HUD warns and the Beetle refuses to go, from the mask's distance to water); methane seas, which the Beetle already cannot enter once `wetAt` knows them; low-g driving on Nyxar (long jumps, weak braking: tune and test); Mavis-side eclipse dark on Kelvaris.
- **Mission, "Listening at the Lead" (Kelvaris):** drive to three leads, set hydrophones, wait out a blizzard, record the Leviathan when it surfaces.
- **Mission, "The Black Shore" (Nyxar):** land by a lake, take a liquid sample, scan a Tar Strider herd, get back before the fog closes.

## 7. Stages

Each is one agent's job, card-first. Every stage: tests, the golden run all passing, and shots from fixed viewpoints (a committed `views.json`) into `docs/worlds/kelvaris-nyxar/`.

**Can start now, without new terrain**

| # | job | done when |
|---|---|---|
| W1 | Records and safety: the three bodies, `noPorts` and the four skips | tests pin ids, orbits, gravity, temperature, and Gauss's stations, settlements and a mission board unchanged; an old Gauss save loads; system-map shot |
| W2 | Looks and sky: orbit faces, air and haze colors, light grade, the giants in the sky | shots from orbit and ground of both worlds, giant and rings in place; night and day |
| W3 | Weather knobs and `fogPool` | JS and GLSL constants kept in step by test; shots of clear, fog, overcast on each; Mavis, Tamsin, Earth unchanged |
| W4 | Liquid: Nyxar's lakes, Kelvaris's leads (after W1, W2) | wave height 0.2 to 0.4 m in test; the Beetle stops at the shore; a ship floats by the liquid's density; shore shots |
| W5 | First animal: Frosthorn, and herds by species | model at budget, imported; shot beside the Beetle; herds keep off liquid; frame time recorded |
| W6 | Tar Strider and the other herd animals | as W5, wading shot |
| W7 | Ground weather: snow, blizzard, drizzle (agree ownership with terrain first) | card shots; zero readbacks; visibility numbers tested |
| W8 | Aurora | shots from ground and orbit, hidden behind terrain |
| W9 | Fliers over ground | Gale Wing, Skimmer, Moth spawn, clear the terrain in a test; shots |
| W10 | Packs and the two leviathans | behavior tests; shots at a lead and a shore |
| W11 | Scan, hazards, the two missions | a golden-style scripted run completes each mission from Quill Terminal |

**Wait on terrain**

| # | job | waits on |
|---|---|---|
| L1 | Ranges and rifts weighted per world; first fog-canyon shots | terrain stage 1 (in progress) |
| L2 | Nyxar's dunes, yardangs, badlands | stage 3 |
| L3 | Ice plains, crevasses, chaos, vents | stage 4 |
| L4 | Rivers, lake basins, labyrinth, branching canyons, U-valleys | stage 5 |
| L5 | Ice towers, crystals, overhangs; caves later | stage 6 |

Order: W1, then W2 to W5 (parallel where files allow), L1 when stage 1 lands, then the rest.

## 8. Questions for the owner

1. **Nyxar's sky:** should the ringed giant always show softly through the haze (suggested), or only from high up and on rare clear days?
2. **Thin ice:** warn and refuse (suggested), or can the Beetle or ship break through and be lost?
3. **Predators:** can Glacial Stalkers and Mist Hounds damage the suit or Beetle, or only shadow you and back off (suggested for the first version)?
4. **No ports on either world** (suggested: frontier worlds, land where you like), or one unmanned research post on each, with a landing pad?
5. **Which world first?** Suggested: Kelvaris. It needs terrain stages 1 and 4; Nyxar's best features wait on 3 and 5.
