# Deep-Space Wanderer

*Built on **TerraForge**, the game's own engine (JavaScript, WebGL2, Electron).*

A retro 3D space game in a 320×180 pixel window: fly your ship through
systems at their real scale, dock in turning stations, land on worlds, walk
the ship and the stations' concourses, take work, fight pirates and jump
between the stars. Opening the page (`/`) shows the main menu, and CONTINUE takes you aboard,
where you left off: the game saves as you go (see **The main menu** and **The game, saved** below).

It began as something else, and that is still here at `/?wanderer`: a passive
observation window into the life of a solitary traveler aboard a deep-space
vessel, the ship flying its own voyage in the cameras while the viewer never
steers anything. The game is the space sim alone: the traveler, their
passengers and prisoners don't roam your ship, the camera menu and its
cycling are off, and the traveler's log captions and sounds are silent. None
of it is gone, only switched off in the game: `/?wanderer` still has all of it,
apart from your game. (The cameras may come back to the game later, as a
monitor in the cockpit you cycle through without leaving your seat.) The rest
of this README describes both.

**Status: all 5 phases complete:** life-support simulation and persistence,
Elite Dangerous-scale spaceflight, the pixel-art observation window, its
procedural soundscape, and the traveler's episodic memory, written logs and
living details. Open with `?debug` for a developer-only inspector, or
`dev/speeder.html` to race (ground, raceway, water and tube races, run live). Open `dev/audio.html` (the audio test page) to hear every music track and every sound in the game, each on its own, with where it is used; a **Delivered scores** group lists by itself every piece in `proposals/scores/<id>/` (a `score.js` class, a `score.json` and a `README.md`), with a play/stop and a slider for each input its `score.json` declares: after a piece is added run `node tools/scores-index.mjs` (it writes `dev/scores.json`, which the page reads; a test fails while that file is out of date). Open `dev/fauna-calls.html` to hear Mavis 1102's creatures (the Vesper Ray's call, the Knockbell's knock, the Keelhook's grip and scrape). Open `dev/ocean-preview/` to fly freely over Codex's Damian coast (its sea shader and wave trains from `proposals/damian-helm/`, run on their own): its sites, the star's height and heading, the resolution and the clock. Open `dev/benchmark.html` (Developer, **Benchmark**) to time the processor and the graphics card on your own machine: a fixed suite of the game's own scenes (a ringless rocky world a third of the view across, a feeding black hole with its companion close and at a medium distance, Sagittarius A* as observed, a gas giant and a ringed world (their balls and rings on the card too), Earth from orbit and Damian 1020's Blackwater storm from afar (water worlds on the card), the galaxy map's dense Sol view, Thal 9258 and a route with lanes (each also with the territory drawn as haze, `map-*-haze`), and menu scenes 17, 18 and 2), each at render scale 1x and 2x, on the processor and then on the card (about 1 s of warm-up and 3 s of frames; the median, 95th percentile and worst ms of the whole draw, with the card's own passes, the black holes' gas and the map's bubbles and geometry broken out). It first records the browser, the WebGL2 renderer and vendor (where the browser allows it), MAX_TEXTURE_SIZE, float color buffers, pixel ratio, screen, cores, the game's version and what `gpuDecide` chooses. The card's frames are made to wait for the card (the worlds' and holes' passes read their pictures back; after each frame a 1-pixel `readPixels` waits for the rest, labeled R in the report), and where `EXT_disjoint_timer_query_webgl2` exists the GPU-side time is also kept (labeled T). A software card (SwiftShader, llvmpipe) is skipped unless **force GPU even on software** is ticked. **Run all**, **Run one** and **Stop** drive it; a case that fails logs its error in the report and the run goes on. **Copy results** puts a text block under about 4,000 characters on the clipboard (the machine header, then a line a case: cpu and gpu median/p95, the speedup and the timing method), **Download JSON** saves everything. The flight cases on the card run as the one GPU frame (stage 5a) and add the frame's own counts to the report: **rb** the readbacks a frame (0 where it ended on the card), **cmp** the card's canvas drawn into the page's (1), **rp** readPixels calls, **up** uploads, **dc** draw calls. The cases are `dev/benchmark-cases.js`, the scenes `dev/benchmark-scenes.js` and the numbers and report `dev/benchmark-report.js` (`tests/benchmark.test.mjs`); `?auto=1&warm=300&measure=600&cases=sgra&scales=1&force=1` runs it unattended (for headless checks: results in `window.benchmark`). Open `dev/tester.html` to pick any room, activity, flight or surface scene and watch it run live: change speed, switch cameras, step time, select things and read the event stream.

---


## Models from Blender

The game's models are drawn in the retro pixel style at 320×180 (or any render scale), but they are *modeled* at a higher quality: real panel lines, bevels, greebles, plating, a baked occlusion, proper proportions. A general
pipeline takes a model written in Blender (`bpy`, headless) to a compact game file, and the card's models pass draws it in place of the hand-coded mesh of `src/flight/models.js`, which stays as the fallback.
Gate: **`?models=hd`** (the default) or **`?models=classic`** (the old meshes); `setModelsMode()` in `src/models/index.js` does the same from code.

**How it works**

```
tools/blender/models/<id>.py   the model, in bpy (procedural: rebuildable, diffable), in the game's frame (+X fore, +Y starboard, +Z up, meters)
tools/blender/hdlib.py         the shared half: Builder (box, cyl, prism, loft, inset, materials, parts, attach points), UV unwrap, Cycles AO bake,
                               texel painting (panel lines, plating, grime, decals, soot, baked AO), a 256-color palette, LODs, the GLB
tools/model-build.mjs          node tools/model-build.mjs <id>: runs Blender, then packs   (--pack <id>: only pack; --list)
assets/models/hd/<id>/         <id>.hdm.json (manifest), <id>.hdm.bin (arrays), <id>.glb (the inspection model, atlases on it), atlas0..2.png
src/models/hd/<id>.js          GENERATED: the manifest and the bytes in base64 (what the game imports; in the offline list); never edited by hand
src/models/hdm.js              the reader: decodeModel, polysOf (the models pass's own polygons), lodFor, attachOf, costOf; pure, runs in Node
src/models/index.js            the registry (HD_MODULES, HD_SHIPS), the gate, the async load (the hand-coded mesh draws until it has loaded), hdMeshOf, the base's tower
tools/hd-turntable.mjs         Blender stills of a build, full size and at 320×180 through the game's palette and dither;  tools/hd-model-shots.mjs: in-game, old against new
```

Blender: the `bpy` module (pip, 5.x) in a venv; point `SW_BPY_PYTHON` at that python. The built files are committed, so nobody needs Blender to run the game or the tests.

**The format** ("hd-model", schema 1; `src/models/hdm.js` documents it; a LOD of over 65,535 vertices, the drum's, has 32-bit indices, `idx32` in its manifest entry): a manifest (materials, parts, attach points, each LOD's sizes) and one binary of little-endian arrays, a block a LOD:
positions (f32), vertex normals (i8, smoothed within 38°), texels (u16, 1/16), triangles (u16, wound so Newell's normal points out in the game's frame), each triangle's material and part (u8),
its average painted color (u8×3: what the card draws it in beyond `LIGHT.closeM`, 450 m, where the texture is not read), a 256-color palette and the atlas as indices. A **material** says how a
triangle is drawn: `kind` (`ext` lit and textured; `glass`; `lamp`), the game's lamp `tag` (`nav`, `thrust`, `beacon`, `glow`...), whether it is painted in the atlas, its color, roughness/metal and emissive.
A **part** (`gear: true`) groups what moves or stows (the models pass hides gear with the gear up). **Attach points** (named, in the model's frame): `seat`, `eye`, `hardpoints` (muzzle `p`, direction `d`, size), `thrusters`
(nozzle `p`, `d`, `r`), `lights` (tag, `p`), `gear` (foot `p`), `utility`, `dock`, `wheels` (for a later vehicle), whatever a model needs; tests hold them to the registry (`shiptypes.js`).
**LODs**: three, a high mesh for near and simpler ones for far; every LOD has its own baked atlas (the Courser's 1024, 512, 128). **The policy** (`lodPlan` in `src/models/hdm.js`, for every built model, the tower too): `lodPx` is the size in the *actual picture's pixels*
(at render scale 3 a ship is three times as many) each LOD holds down to (the Courser: LOD 0 until it is about 24 px long, LOD 1 until about 9 px), and round each size there is a band of ±25 % where **both LODs are drawn, the finer one by a screen-door dither** (a 4×4 Bayer threshold on the pixel,
`+t` for one mesh and `-t` for the other: the instance record's `i9.w`; `planScene` hands the card a second instance of the model), so no LOD switches at a line. A size that moves less than 4 % keeps the plan it had (hysteresis, per model id). `lodSettings` (band, scale) is there for the measure
(`node tools/hd-lod-measure.mjs`: a 60-frame fly-away from 20 m to 20 km, the ship's pixels against the finest LOD's at every distance: the biggest step between two frames is **2.9** with the crossfade, **10.7** for a hard switch at the same sizes and **11.5** at the first policy's sizes; `docs/models/courser/lod-chart.png`, `lod-contact-sheet.png`).
**Texture**: baked in Blender and numpy at a density the pixel scale can show (about 4-5 cm a texel at the Courser's full level): ambient occlusion (Cycles, averaged over each island so the palette does not speckle it), panel seams a hand-wide with a soft one-texel edge (a line off the texel grid shades, it does not stair-step) and a light edge beside them, fasteners,
grime streaks, soot behind the engines, grey blocking and stenciled lettering by decals, all in the albedo. **Reach**: the card is given the atlas with its mips (`mipsOf`: halves down to 8 texels, in the shared atlas texture under one index) and the fragment shader picks the level by the pixel's own footprint (`dFdx(vUV)`), so detail fades by texel size at any distance and any render scale,
and the old 450 m cutoff (`LIGHT.closeM`, the per-triangle average color) no longer applies to a hull that has mips (the station textures and the hand-coded hulls keep it). It still reads nearest within a level: the retro look.
**Smooth shading**: a face where a vertex normal differs from its own by more than 4° gets `FLAG.SMOOTH` and its three vertex normals (octahedral, two floats each) in the poly record's last two texels, which no hull face uses (wheels and posed creatures do, and have no smooth faces); the vertex shader lights each corner with its own normal
(`gl_VertexID % 3`) and the fragment shader interpolates the light, so a barrel, a nacelle and a strut shade round. The rest stay flat (the faceted panels are meant to).
Collision and gameplay sizes stay the registry's: the model is built to them (a test holds the body inside the Courser's box and to its length).

**Add a model**: write `tools/blender/models/<id>.py` (`CONFIG` with the id, atlas sizes, `lodPx`, size; `build(B, lod)` using the Builder, adding the attach points the registry has; optional `decals(lod)`),
run `node tools/model-build.mjs <id>`, add it to `HD_MODULES` (and `HD_SHIPS` for a ship type) in `src/models/index.js`, hook its mesh (`hdMeshOf`), and write the attach-point test. Look at it with `node tools/hd-turntable.mjs <id>` and `node tools/hd-model-shots.mjs`.

**Made so far** (concepts followed: `assets/concepts/ships/small-civilian-aged-multi-purpose-001.webp`, the catalog's player starter ship: white and gray faceted gunship, long canopy, nose guns, turret mount on the back, rear nacelles, thin orange lines, splayed legs;
`assets/concepts/stations/surface/canyon-spaceport/canyon-spaceport-view.jpg`: the cream octagonal control tower, banded shaft, glazed cab, mast and dishes, lattice mast. Ideas, not copies; nothing Beetle-related is touched)
- **The Courser** (`courser`, 28 m, the multi-role ship; its 3D cockpit stays as is), rebuilt to the hover racers' bar (`tools/blender/models/courser.py`; concept `assets/concepts/ships/small-civilian-aged-multi-purpose-001.webp`, crops in `docs/models/courser/ref/`): a faceted fuselage of twelve sections with recessed, beveled panels and thin orange lines (real faces in the `orange` material), swept wings with panel grids, aileron hinge fairings, rivet rows and under-wing grilles,
  the long faceted canopy with its mullions, two seats, harnesses, a console with lit strips, a brow plate, chin intake pods with louvers and chin guns on sponsons, wing gun pods with shrouds, cooling rings, feed chutes and ammunition drums (muzzles at the registry's), two turning utility turrets with bolt rings, louvered intake scoops on the nacelle humps, a sensor head on a stalk, a comms whip,
  vent grilles, conduits with clamps, armor plates with rivets, hex hatch, flank hatch with the boarding ramp, RCS quads, three engine nacelles with sixteen-petal nozzle bells, throat rings, a glowing cone and thrust discs at the registry's nozzles, radiator fins, three chunky legs (hip, splayed strut, knee guard, piston brace, lower leg, ankle, treaded foot) that stow with the gear,
  red and green nav lamps in wing-tip housings, a beacon, landing lamps. **16,058 / 4,124 / 493 triangles** (LOD 0/1/2; the racers' are 16.5k / 3.0k). Materials carry the racers' slots (`player: 'paint'` the orange accent, `'light'` the lamps); parts carry pivots in the manifest (`canopy` at its rear hinge, `ramp` at its foot, the two utility turrets, `gear`:
  the game poses only the gear today). Drawn in place of `courserMesh()` for the player's Courser and every NPC Courser, on the card, and as the shipyard's turning preview (LOD 1).
- **The settlement's control tower** (`control-tower`, 92 m; a station exterior module): octagonal shaft with ribs, orange bands and lit slits, a corbelled gallery with rail, a slanted-glass cab, roof dishes, radar blade, mast with its beacon, a lattice mast with a red lamp, tanks and a shed;
  in the settlement's own frame where the old tower stood, so `baseMesh()` is composed with it (the old tower's faces left out; `composeBase`). 2,564 / 1,140 / 484 triangles.

**Path choice (the racers' format or the ship path)**: the racers' export is flat colors a polygon (no exterior textures) and goes through the same poly-record pass as everything else, so the racers' path has no smooth shading, texture or LOD policy to borrow; the cost of moving the Courser to `assetType "vehicle"` would be its decals, wear and AO. The ship path was extended instead (smooth normals, mips, the crossfade),
and everything it gained is the models pass's, so a racer or any hull can take it. Racer paint slots are followed in the manifest (`player`).
**Numbers** (SwiftShader, so only relative, and the machine was loaded; `docs/models/courser/new/numbers-new.json` against `docs/models/hd/game-numbers.json`): the card holds the Courser's LOD 0 as 15,578 poly records (3.9 MB of vertices and records) and its 1024² atlas with mips (5.6 MB), against the first HD Courser's 6,076 records (1.5 MB) and 512² (1 MB), the hand-coded 246 polygons (52 KB), and a racer's 16,580 (2.8 MB);
the first HD Courser's numbers:
the tower LOD 0 0.8 MB + 1 MB. The models pass (JS side) over the chase and close shots: about 21-47 ms with the HD Courser against 22-35 ms with the classic one on SwiftShader (the whole frame is about the same: the world dominates); the far shot (LOD 1) 3.6 against 2 ms. The shipyard's preview (96×54 on the processor):
1,886 faces 12 ms against 121 faces 8 ms. The processor renderer keeps drawing the hand-coded meshes (a model of thousands of polygons is the card's).

**Pictures** (`docs/models/hd/`): `turntable-<id>-<view>.png` (Blender, 1280×720) and `turntable-<id>-<view>-320x180-c256.png` (320×180, the game's c256 palette with the 4×4 dither, shown 3×); `game-<shot>-classic.png` against `-hd.png` (the flight renderer on the card at render scale 3:
chase, chase-aft, close, far, under, landed on Mars with the gear down, the tower near, far and at its foot); `yard-courser-classic.png`/`-hd.png` (the shipyard's preview, 96×54 shown 8×).
Tests: `tests/hd-models-format.test.mjs` (the build's output and that the committed module is exactly its pack), `-loader`, `-attach` (seat, hardpoints, thrusters, gear, nav lamps, box and length against the registry), `-lod`, `-gate`.
**The Courser's evidence** (`docs/models/courser/`): `compare-hero|flank|rear|nose.png` (the concept crop, the Blender render at the same angle, the game at 320×180), `old-vs-new-chase|chase-aft|close|landed|under|yard.png`, `new/game-with-racer-hd.png` (a hover racer beside it), `new320/` (the game's 320×180 shots),
`lod-chart.png`, `lod-contact-sheet.png`, `lod-flyaway.json`, `ref/concept-*.png`. Made by `tools/hd-model-shots.mjs --modes hd [--scale 1]`, `tools/hd-lod-measure.mjs`, `tools/courser-evidence.mjs`.
Tests: `tests/courser-hd.test.mjs` (the budget, the slots, the pivots, smooth faces and mips), `hd-lod-crossfade.test.mjs`, `hd-smooth-mips.test.mjs`.
Still weak: the other ships, the stations' drums, the survey ship and the Beetle (another session's) are still hand-coded; the Courser's **cockpit is the old one** (a racer-level one of 20k-30k triangles with textured boards is next); the canopy, the ramp and the turrets have pivots but the game poses only the gear;
the hull is flatter and lower than the concept's chunky body (the wing span and the collision box are the registry's); the Courser's atlas is 4 MB of palette indices per LOD at 1024² (the mips are made at load); the shipyard's CPU preview draws LOD 1 (about 3,900 faces: 33 ms against 12 ms, an acceptable cost for a turning window, but LOD 2 is there if it hurts).

## Coordinates on the worlds

One latitude and longitude for every world, from `src/flight/geo.js`, read the same by the HUD and the maps. The frame is the world's own,
turning with it (`toBody`/`fromBody` in `world3d.js`): **north** is toward its spin axis (the poles the world map draws; the compass's 0),
**longitude 0** is the first axis of `body.basis` (the frame `relief()`, the ground's texture and the map's ball all use; for Mars, the
authored settlements land on their real coordinates: Jezero Settlement reads 18.38°N 77.58°E), **east** is positive, so a place keeps its
coordinates as its world goes round. Degrees out, kilometers for heights. `latLonOf(body, worldPos)` gives `{ lat, lon, alt }`,
`posOf(body, lat, lon, alt)` is its inverse, `dirOf` the body-fixed direction `relief()` takes, `latLonOnBall` the place under a point of the
map's ball, `fmtLatLon` the text (`12.345°N 101.230°W`; the equator, the prime meridian and the date line carry no letter, 180 never reads -180),
`decimalsFor(body, height)` the digits, `coordsAt(scene, pos)` what the HUD says (null in deep space, at a star, and beyond 3 radii of a world).

- **The HUD** (`coordsLine` in `hud.js`, `o.coords` from `pilot.js`, in every HUD style): a compact line under the compass's heading box, in the
  HUD's font and amber. The glide's readout steps down below it. The `°` is a glyph of the HUD font now. It scales with the UI as the rest
  of the HUD does and has no controls.
- **The world map's world view**: the foot of the view says `CURSOR` and the coordinates under the cursor (the reticle locked at the middle,
  or the controller's cursor), to what one pixel of the ball is worth; `YOU` and yours when you're within three radii (and by your marker
  when there's room); a settlement's or an aerostat's own (`AT`) and a station's ground track (`OVER`) in the panel when it's the pick. `Z`
  (the view button, Y+RB, on a controller) puts a light latitude and longitude grid on the ball (every 30°, the prime meridian brighter); the
  choice is kept with the record (`profile.mapGrid`).
- Not done: bookmarks name ports, not places on the ground, so they have nothing to add; the target's panel does not say coordinates yet.

Screenshots are in `docs/hud/coords/` (made by `node tools/geo-coords-shots.mjs`; the world map ones go through `dev/sysmap-shot.html`),
tests in `tests/geo-coords.test.mjs`.

## Waypoints on the ground

Mark a spot on a world and fly to it. A mark is a latitude and longitude on a world (`src/flight/waypoint.js`, pure: parsing, great-circle
distance and bearing, the limits, arrival, the save), and the one in use is **the target** (`wp:N`), so everything that works for a settlement
works for it: the target marker and its tag, the navigation list and contacts, the compass, and the drop out of gravitational cruise.

- **Marking, on a world's map** (zoom into a world on the system map, `2`). Hold the mark button with the reticle where you want it: a ring
  fills round the reticle (`MARKING`), and at its second the mark is dropped and targeted; held over a mark (within about six pixels of the
  ball), it fills red (`CLEARING MARK`) and clears it. The globe is turned, as ever, to put the reticle there. A tap of the button opens the
  panel (`src/flight/wppanel.js`): a **coordinate line** (typed, `12.5N 101.2W`, `-12.5 -101.2`, `101.2W 12.5N`; or with a controller, picked
  key by key from the on-screen digits, hemisphere letters and `GO`) and the list of **this world's marks and settlements**: pick a mark to
  target it, a settlement to mark it by name. Keyboard: `G` (hold or tap), `Tab` between the line and the list, `Enter`, `Del` clears the
  mark, `Esc`. Controller: **right stick click** (`menu.waypoint`, remappable on the Controls screen), D-pad and `A` in the panel, `X`
  backspaces or clears, `B` closes. A gas giant or a star has no ground to mark.
- **On the globe and the maps**: a pin with a diamond and `NAME lat lon` where the mark is (the one in use gold, the others blue; round the
  far side, not shown), the foot of the view says `NAME lat lon · distance bearing` for the one in use, and a small diamond sits by the
  world's icon on the chart and the orrery.
- **Navigating**: in **gravity drive** the target marker says the name, how far, and the time to arrive, as for a settlement, and a drop out of
  gravity drive toward it **glides** you down onto it (`glideToFor` takes it as a point on the ground; the glide ends beside it). In normal
  flight, glide, the rover and on foot, near its world (within three radii): the target brackets sit on the spot (a rim arrow when off screen),
  the tag reads the **way over the ground** (great circle) and the **bearing** (`12.3 KM 045`, `500 M 270`), the compass tape has a gold
  **diamond tick** at its bearing (an arrow at the tape's end past 50°), the readout's coordinates sit under it, and the radar shows a blip
  within 8 km. Marks that are not the target show as small marks on the ground. Within 8 km a **beacon** stands at the spot (`src/flight/wpbeacon.js`: a
  bolted footing, a paneled eight-sided housing with vents, a hatch and a hazard stripe, a ribbed mast with collars and fins, a lantern with a
  pulsing lens ring, an antenna with a red tip light, and a 140 m column of light), drawn as a model by the card.
- **Arrival**: within 50 m over the ground and under 120 m up, a chime, `Arrived: MARK 1` and a line in the comms; the mark stays until cleared
  (and chimes again if you leave and come back).
- **Saved**: the marks and the target ride in the flight save (`marks` in `savegame.js`; a save from before them loads with none, and a
  target on a mark the save lacks is dropped). Up to 12 marks, named `MARK n` (a settlement's own name when picked from the list), kept per
  system.
- Not done: the marks are not in the bookmarks list (bookmarks are of ports, by system); no free mouse hover on the globe; the beacon stands on
  the world's coarse relief, so on rough ground the near-ground detail can put it a meter or two off the surface; the beacon's colour is the
  same for the target and the others.

Screenshots are in `docs/hud/waypoint/` (made by `node tools/waypoint-shots.mjs`, in the real game); tests in `tests/waypoints.test.mjs`.

## AI Contribution Policy

Notes, reviews, and documentation added by AI assistants other than Claude are considered **final**. They should not be edited afterwards.

The only AI authorized to edit the actual source code of this project is Claude.

### Watching

The window is passive. Move the mouse or press a key and a faint feed
selector appears for three seconds; that is the only interface.

| Input | Effect |
|---|---|
| click a feed code, `[` / `]`, ↑ / ↓ | switch camera (`CAM-01 BRIDGE` … `CAM-08 EXT-HULL` … `EVA-POV`) |
| drag, ← / → | pan within the current camera's physical bounds |
| `F` / ⛶ | fullscreen |
| `M` / `SND` | mute (remembered, the game's Options → Audio → Mute the same); the first click anywhere enables sound |

After 30 s without camera input the director fades back to the traveler.

### Walking the ship

Press `W` (or pick **Walk the ship** in the camera menu, or open `/?walk`) to
step into the ship in first person, in the room the camera was showing (beside
the traveler if they're in it); `Esc` steps back out to the cameras. It is
drawn in the same 320×180 pixel style as the camera feeds: each room's back
wall is its own feed drawing, live, with its furniture standing a little off
the wall, and through the glass you see the same sky and hull as the hull
cameras. The furniture is solid: each piece is a 3D object faced with its own
live drawing from the feed. At `/?wanderer` the traveler, passengers and
prisoners stand where the sim has them; in the game the ship is yours alone.
You are only a visitor: nothing you do changes the voyage.

| Input | Effect |
|---|---|
| `W` `A` `S` `D` / arrows | walk and strafe (← → turn) |
| mouse (click to capture it), drag | look |
| `Shift` | run |
| `C` | crouch / stand |
| `E` | open or shut the door ahead (a cell, the vault, a stall too), open or close the shutters of the window ahead (look up at a skylight), climb up a ladder or through a duct grille, out of a duct, call the lift, open the drone launch hatch |
| `Q` | climb down, drop through a floor grille |
| in the lift | `E` up a deck, `Q` down a deck |
| `H` | every shutter at once: closed by hand, open by hand, back to automatic |
| `G` | go to wherever the traveler is (at `/?wanderer`) |
| `P` | the deck plan: every room on your deck with its name, the doors, you (and at `/?wanderer` the traveler) |
| `T`, `F`, `M` | telemetry, fullscreen, mute, as with the cameras |

The whole 3D layout is walkable: all 58 spaces and 55 doors, the ladder wells
and the freight lift between decks (called to a landing, then sent from inside
like a lift), the brig's cells, the vault and the washroom stalls, and the crawlable ductwork (the main-deck
overhead and under-floor runs, the deckhouse roof duct and the lower-deck
crawl) with grilles into the rooms they pass and vent shafts with rungs
between them. In the ducts you crawl. Shutters on their own close for
gravity drive, hyperspace, the charge and scooping; set by hand they hold until
you hand them back (`H`), and the hull and room cameras show them too. On a
touch screen there is a stick for walking, the right half of the screen to
look, and buttons for the rest; with a controller connected (a phone with a
pad, say) the stick and buttons leave the screen, and come back when it goes.
Flying has its own: a stick on the left (forward and back move the throttle,
which stays where you leave it; sideways rolls), an aim pad over the upper
right (touch and drag: the farther, the harder it turns; let go and it
levels), and buttons for fire (held), boost, targeting, the jump and
gravity drive, docking, the gear, the hardpoints, the panels and maps, the view,
stop and pause.

### The main menu

The first thing the game shows when it loads (not at `/?wanderer`): the game's name (**Deep-Space Wanderer**, with the
studio's, EMPTYFISHTANK, small above it), and down the left
**Continue**, **New career**, **Options** and **Developer**, in the game's
own pixel font and the HUD's colors. The game is picked up under it as you left it, held still as under the pause
screen; **Continue** takes you aboard just as opening the page used to, and says where you are. **New career** asks
first, with **No** picked: it offers **Export progress first** (a file, and the question stays), and **Yes, start
over** clears the career (the pilot's record and the flight; the settings are kept) and loads the game again,
straight aboard a new one in the Milky Way, as a first visit starts it. **Options** opens its own page: **Audio**, **Video** (the old
Graphics screen, with the UI's size, the screen fit and the FPS counter moved into it), **Game** (the old general
options: the controller's buttons, the inverts, the reticle, the version), **Controls**, **Save data** (**Export
progress** and **Import progress**: an import loads the game again, straight aboard the imported game), **Fullscreen**
and **Back**; each screen comes back to it. The pause menu's **Options** is the same page and screens (and **Save
data** there too). **Developer** lists the developer pages, each with a line under the list while it's picked: **Speeder
racing** (`dev/speeder.html`: ground, raceway, water and tube races, run live), **Audio tests** (`dev/audio.html`), **Fauna calls** (Mavis 1102's
creatures), **Alien gallery**, **GPU parity** and **Benchmark** (times the processor and the graphics card on this machine), then **Back**. Opening one saves the game first and opens the page in place of the game;
in a build without that page (the audio tests', in a build that doesn't have them yet) the item dims
when picked and, chosen, says the page isn't in this build yet (each is asked of the server once a load, by a HEAD
request, only when its item is first picked). The keys,
a controller (the D-pad or the stick, held to step on; A or Start to choose, B back) and the mouse (the item under it
lit, a click to choose it, with the menus' click) work it as they do the pause screen; on a touch screen, a tap (the
walk's stick and buttons step aside under it, and under the pause screen). The pick is a filled green bar across its row, on every menu and option screen. The mouse pointer there is the system map's cursor in place of the arrow (`src/ui/ptrcursor.js`): a small round sight that follows the mouse and, over an item, splits and morphs into four corner brackets round the item's text (its label, and its value where it has one), then back to the ring between items. With the keys or a pad the pointer hides (the bar shows the pick); it comes back when the mouse moves. Every menu and list scrolls with the mouse wheel (a row a notch), and W/S or Up/Down held keep stepping (a step, then again after a short delay, as the D-pad does). Each page's heading (OPTIONS, SAVE DATA,
DEVELOPER, and AUDIO, VIDEO, GAME and CONTROLS on their screens) is underlined as the HUD underlines a target's name.
Every option screen (CONTROLS too, now in a frame over the dimmed game, from the main menu and the pause menu alike)
keeps all its text inside its frame at every UI size, FILL SCREEN on or off, with keyboard or controller prompts
(long lines wrap or are cut to the frame's width; `tests/menu-layout.test.mjs` checks the layouts). The pause screen's last item,
**Main menu**, saves and goes back to it. `/?skipmenu` goes straight aboard as before (the tools and tests use it).

Behind it, drawn by the flight's own renderer at the game's 320×180, one of **twenty-one scenes**, picked at random each time
the game opens and never the same one twice running (the last is kept in the browser's local storage, `space-wanderer.menuScene`).
Each is composed as a film shot, the subject on the right and the left clear for the menu's text, and each drifts slowly
round a two-minute loop:

1. **Sagan Spire before Mavis 1102**: Mavis 1102, the game's ringed giant, fills the right of the picture, lit along its
   sunward edge and falling away into the dark, its rings a low ellipse across the bottom; in front of it, 60 km off, a
   spire station (the game's own kind) turns on its axis, small but whole, its lamps blinking as every station's do (the
   masts' red beacons, the slot's green and red, the approach corridor's lights running in toward the slot).
2. **Earth and Tsiolkovsky Station**: Sol's own twin-wheel station (placed by hand, `data/sol.json`) 14 km off, turned
   three quarters to the camera, over the limb of a gibbous Earth, Africa under the Sun's light (the map's
   real continents), the night side and the black behind it down the left.
3. **An outpost at Pluto**: a patchwork outpost (made for the menu: Sol's hand-placed ports have none at Pluto) in front of
   Pluto's sunlit crescent, its dark face filling the lower left, Charon a small gray crescent beside it (drawn three
   times its true size, as from 25,000 km it would be a few pixels) and the Sun a small bright point in the black beyond,
   a hair of drift in the camera's turn moving it a few pixels against the stars.
4. **Earthrise from the Moon**: the camera 6 km over the Moon's gray cratered ground, which fills the lower third under a
   gently curved horizon, the sky black as in the Apollo 8 photograph (no stars: the exposure is for the sunlit ground),
   and Earth, half lit, hanging above the horizon (drawn six times its true size: from the Moon it is two degrees across,
   eight pixels of this picture).
5. **In Mavis 1102's air at Sagan Spire**: the camera in the giant's air 1.4 km out past pad 1's arm, the spire's tower and
   pads against the haze and the cloud tops, the rings arching over the sky; its traffic comes and goes (a ship drops out
   of gravity drive, flies in along its pad's arm and sets down; another lifts off and climbs away), Aero-glints and Vesper
   Rays about. The air and the traffic are the flight's own (`aerostat.js`, `spiretraffic.js`, `fauna.js`), stepping in
   the menu; the 3D is drawn eight times a second here (about 30 ms a frame, the giant's air being the cost), the film
   look over it every frame.

6. **A pulsar and its lighthouse beams**: a neutron star, a tiny blue-white point in a layered glow (core, halo, a faint
   wide bloom, faint diffraction spikes; no disc), with two soft beams from its magnetic poles in place of the flight's wide
   jets, sweeping round a tilted spin axis (a turn in 12 s, so the eye can follow: a real pulsar turns many times a second).
   Each beam is a widening cone with a hot core and a Gaussian falloff across, faint in empty space and much brighter where it
   crosses gas. Ten wisps of gas sit on the beams' cone (a faint violet of their own); each is lit blue-white as a beam crosses
   it and glows on for a moment after, so a wisp lights every second or so, now one side of the star, now the other. Once a turn
   a beam swings near the line of sight and the star flares across the frame. The spin axis has a faint wind nebula of its own,
   apart from the beams: a torus of knotty rings round the star and two soft polar jets, in synchrotron blue-white to violet
   (`menurender.js` `pulsar`, `pulsarAt`, `wispLit`). In the
   lower left a small station (a patchwork outpost) shelters behind a moon, on the line from the star through the moon,
   in its shadow: dim, its lamps the only light on it. Liberties: the star is 35 km from the moon and the moon 19 km across
   (the station must be within the 90 km at which the flight draws one as a shape), and the beams' turn. About 9 ms a
   render. (Scene 6 was the painted Sagittarius A\* shot; the stage, `stageSgrA`, stays for scenes 16 to 18, which are
   built on it.)
7. **A station at a black hole**: a generated stellar black hole (11 solar masses), no disk, a sparse field of stars behind,
   and a companion star far behind the hole, which the lens bends into a bright arc outside the shadow and a faint one
   inside it; a ring station with pylons in front. (The companion is the system's origin, so it is the light the station
   is lit by, from the upper right; the hole is moved off it. The station and the companion are put there for the shot.)
8. **Above Saturn's rings**: Saturn's real rings (`data/sol.json`: the C and B rings, the Cassini Division, the A ring, the
   Encke gap) from a few degrees over their plane, lit side up, sweeping across the foreground in toward the lit globe,
   the planet's shadow across them, a refinery orb in front. (The orb is 20 km from the camera and the camera 21,000 km
   over the plane: it is above the rings in the picture, not a few km over them.)
9. **The deep of Mavis 1102**: the giant's air about eleven bar down (100 km under the 1-bar level), in the white spot's
   storm: the dark of the lower deck, Knockbells hanging round the camera in seven groups, their green nodes pulsing in
   the dark (`render.js` `faunaGlow`), the storm's lightning (`lightning.js`, as in the flight) webbing across the cloud
   now and then and lighting it all for a moment. The groups are nearer than the flight spawns them (it keeps them km
   off). Its thunder is the flight's, which the menu has no sound for: silent.
10. **An asteroid belt outpost**: Sol's main belt, 2.7 AU out: a hollowed-rock base (`rock`) among 260 drifting rocks from a
    few meters to a few hundred across, a Barrow (86 m of miner) working a rock with its laser, now on, now off, and the
    Sun a small bright point at the upper right of the picture (the whole thing is lit from there, so the rocks are mostly
    dark with a lit edge).
11. **Sirius**: Sirius A, a brilliant white disc and corona filling the right, a spire station 13 km from the camera
    silhouetted across it, its lamps the only light on it; Sirius B, the white dwarf, a blue-white point lower right
    (liberty: it is 20 AU from A; here a few tenths of an AU, and brighter than a dwarf its size would be).
12. **A ship in a station's hangar**: inside a drum's hangar (the game's: an octagonal prism with a pad on every face), the
    survey ship on the large pad in the floor and three other ships on pads round the walls, the camera circling the ship
    at some 150 m over a two-minute loop, higher over its tail where the back wall is close.
13. **Jupiter and Io**: Jupiter's own banded face (drawn three times its size) at 560,000 km, lit three quarters, Io (3.5
    times its size) crossing in front of it left to right in 160 seconds (it is near the planet's limb as the scene
    begins), a habitat cylinder low on the right.
14. **A drum station and its traffic**: Luna's drum (`data/sol.json`) from 4 km out along its axis, Luna's gray globe behind
    it, five ships queued along the axis, creeping up to the slot one place at a time, turning with the drum as the
    game's traffic does, the first slipping in down the slot as a new one drops in at the back of the line with a flash.
15. **Earth eclipsing the Sun**: from 26,000 km behind Earth, a dark disc 56 pixels in radius with the Sun hidden behind it a
    few pixels off its middle, and the ring of sunlight bent round through its air: a bright thin edge, orange then red at
    the very edge, brightest on the Sun's side and faint round the rest. A ring station silhouetted across the brightest
    arc. The flight's worlds draw nothing round a disc lit from behind, so `menurender.js` lays the ring (`backlit`)
    for a scene that asks (`scene.backlit`); no other view is changed.

16. **A black hole with a thin bright disk** (it was "Sagittarius A\* (true disk)", renamed because Sgr A\* has no such disk; scene 17 is Sgr A\* as the flight draws it): the old scene 6's shot (same system, crowd of stars and ship for scale) with the flight's own
    disk in place of the painted one it had (see *Black holes* below): a thin flared slab of gas whose far side the bent
    light arches over and under the shadow, a thin photon ring, the side coming toward us brighter and bluer, streaks
    and clumps orbiting at Keplerian rates. (Liberty: in the
    flight Sagittarius A\* is a quiet hole with only a faint ring; here it is fed, as the old scene 6's was painted.) The disk
    is traced on a finer grid than the flight's, about 25 ms a frame in a desktop browser, the 3D drawn ten times a second.

17. **Sagittarius A\* (as observed)** (the scene id, `sgratruegap`, is as it was; it was "true disk, v3": the gap style with a
    ship): Sagittarius A\* as the Event Horizon Telescope and GRAVITY show it. It feeds on almost nothing, through a
    dim, hot, geometrically thick, radiatively inefficient flow: no thin bright disk and no confirmed jet. Seen at a low
    inclination (the `observed` style keeps the flow's axis 15 to 40 degrees off the line of sight) the picture is a ring:
    the black shadow, a thin photon ring, a brighter crescent on the side turning toward us (Doppler beaming), the soft haze
    of the flow round it. Every 44 s a hot spot (GRAVITY's flares, which orbit near the innermost stable orbit every 30 to 70
    minutes; here a lap in 15 to 21 s, some 140 times faster) lights, a faint blob that circles the ring for 19 s and fades.
    No ship, no jet. Scene 16, the other Sagittarius A\* scene, is unchanged to compare. About 30 ms a render,
    the 3D drawn ten times a second.

18. **A feeding black hole**: a stellar hole fed by a companion star (the `feeding` style, below), in the flight's own
    renderer: a huge thick turbulent disk some 20 Schwarzschild radii out, streaks and filaments along the orbit, white-hot
    at the hole to orange farther out, one side much brighter (Doppler beaming), the far side arching over and under the
    shadow, a thin photon ring; every few seconds a bright blue-white plasma flare (a plume or an arch) erupts off the
    surface, rises, turns with the disk and fades over 4.6 s; two narrow jets along the spin axis, bent over the shadow's
    rim by the lens, bright at the base with faint knots running out; a small dark **planet**, lit along its rim by the disk,
    drifting slowly across the near glow on the left (an artist's liberty: none would survive so close); and the
    **companion star being eaten**, in the background, *behind* the hole in the top right of the picture, so the hole and
    the disk sit in front of it: an orange giant swollen to fill its Roche lobe, a limb-darkened disc with a mottled
    surface pulled into a teardrop toward the hole, a thin bright stream of gas leaving its inner tip (L1) and curving
    along a ballistic arc toward us into the disk's outer edge, heating from orange to white as it falls, clumps running in
    along it, and a white-hot splash where it strikes the edge. The disk's far side lies over the star's lower part and
    the lens arches and brightens the stream round the shadow (the star's own second image shows faintly below the
    disk). The flight's star is 42 rs out, too far for this framing, so the scene sets its own separation (32 rs, the
    star's radius 4.2: the Roche lobe, L1 and the stream scale with it, L1 just outside the gas) and the star rocks 0.08
    rad each way about its place every three minutes (see *Black holes*). The shot is the earlier scene's own (the same
    framing, tilt, roll, hole and planet); the left third stays calm for the menu. About 29 ms a render. Ideas from
    reference images of such holes (a star pulled into a teardrop, a stream spiralling into the disk); no frame is
    copied.
    Pictures: `docs/blackholes/companion-scene-1` to `-3`.

19. **A storm over a ridge on Mavis 1102**: dusk on the first of Mavis 1102's moons (the rocky one; a thick air is given it,
    a liberty, since the data's moon has none), on a ridge crest of the ground's own relief. The Trailglass Beetle is parked
    on the crest, work light on; the survey ship stands on its gear 250 m off along the ridge, landing lights on; Mavis 1102,
    24 degrees across, hangs in the sky behind a storm, mostly dark (the star is low and to the side), a wall of dark cloud fifteen
    kilometers off lit rose on the side of the low star behind the camera. Its bolts are grown by `lightning.js` (the dielectric breakdown model, as
    Mavis's own storms' are: the leader stepping out, the return stroke, the flickering re-strikes) and each lights the
    cloud from inside, and the ground and the rover by a light in the picture (`render.js` `spotlight`, here in the cold
    color of lightning), the three near strikes at the right edge hardest; between them heat lightning flickers in the cloud.
    Every strike is placed by the clock (11 of them and 9 flashes in a loop of 120 s). About 45 ms a render, the 3D
    drawn ten times a second.
20. **An outpost inside a nebula**: an outpost (a patchwork of the game's) in haze that goes back in six layers, violet at
    the back, then rose, teal, a warm one, and two near wisps, each a plane across the view drifting on its own and sliding
    as the camera sways (the near ones far, the far ones hardly: the parallax), lit from within by four young hot stars,
    blue-white points in glows, one of them the outpost's own light, so the haze glows near them and falls dark away from
    them. Each layer veils only what is farther than it (the depth buffer), so the outpost is clear of the layers
    in front of it and the ships behind a layer are dimmed by it. Small ships (the game's Wren, Linnet, Courser, Tern and
    Latchwing) drift across at a half to two and a half kilometers, each a hull and an engine glow with a wake (`menurender.js`
    `nebulaHaze`). The haze forward-scatters: a star behind a layer, as the eye sees it, lights that layer's point more than
    one beside or in front (`scatter.js`, *Forward scattering*). About 20 ms a render.
21. **Combat zone**: Sol's belt, the Sun a point off the right of the picture, a ship hanging back two hundred meters from the
    dead hulk of a liner (a Heron, dark, turning once in two minutes), debris round it turning each its own slow way, and a
    kilometer beyond it a dogfight: a liner, two Kestrels and a Tern against two pirate Coursers, each flying a loop of its
    own. Their guns fire in bursts: the flight's own rounds (`render.js` `beams`: a multi-cannon's tracers thin and pale,
    a cannon's thick and orange, slowed to under a kilometer a second so the eye follows them at ten pictures a second),
    some bursts hitting and flashing blue on the shield (orange on the hull of a ship that is dying); then the ship
    blows up (`render.js` `boom`: the flash, the fireball, the shockwave, the fragments) and, twelve seconds on, a new
    one jumps in with a flash. About 4 ms a render.

    Ideas from reference images only, no frame copied. Pictures of the new scenes at two moments each, at 320 by 180 and
    scaled up 3 times, are in `docs/menuscenes/` (`new-pulsar-beam-south`, `-north`, `new-storm-strike-near`, `-far`,
    `new-nebula-1`, `-2`, `new-combat-fire`, `-explosion`), made by `tools/menuscene-shots.mjs` from `dev/menuscene.html`
    (`?menuscene=6&t=1.45`: a scene at a moment of your choosing, with the menu's words over it; `&page=scenes` the scene
    list; `&menu=0` no words; `window.menuTime()` times the renders). The times above are medians in headless Chromium on a
    machine on which the aerostat scene takes 30 ms and the hangar 28.

**The MENU SCENES list** (DEVELOPER, last item before BACK) shows all twenty-one numbered with their names, the one showing
marked `<`, the pick starting on it; choosing one (keyboard, pad or mouse, as on every page) leaves the list open: the
backdrop behind it fades to black over half a second, the new scene is staged in the dark and fades in over half a
second, from its own beginning, with no reload, and the pick can step to the next scene and choose again (BACK, or
Escape, leaves, as before). The menu's text stays up through it. The scene shown is
kept as the last, so the next opening of the game picks another.

`/?menuscene=3` (a number from 1 to 21, or an id: `spire`, `earth`, `pluto`, `earthrise`, `aerostat`, `pulsar`, `blackhole`,
`saturn`, `mavisdeep`, `belt`, `sirius`, `hangar`, `jupiter`, `drum`, `eclipse`, `sgratrue`, `sgratruegap`, `feeding`, `storm`,
`nebula`, `combat`) shows that scene, for
testing (the last kept is left as it was). Which one is showing is noted where a developer sees it, not on the menu: the
`data-menu-scene` attribute (id) and `data-menu-scene-index` (from 1) on the page's `<html>`, `window.__menuScene`
(`{ index, id, name, forced, renderMs }`, `renderMs` the 3D's cost per drawing, smoothed) and one console line, `[menu] scene …`.
Over it the film look (grain, the colors split toward the edges) with the menu's own: scan lines,
one dark line a picture row, a slight flicker (a film frame dimmed now and then, a faint bar rolling down), and darker
corners, always (whatever the film grain, color fringes and dark corners settings say). It fades up out of black when it comes up. It costs little: the
3D is drawn a dozen times a second (nothing in it moves a pixel in that time; eight in the air) and the lamps over it every frame.

### The game, saved

Your flight is the game. Opening the page takes you aboard as you left it:
- the system you were in, and its clock: the planets, the station's turn and
  the traffic exactly where they were (the world's clock stops while you're
  away, and while the game is paused)
- the ship, where it was and what it was doing: docked, landed, in
  gravity drive, with its fuel and hull (a save during a jump is the state
  from before it, at the point you went in: Continuum, `docs/continuum/`)
- the skiff, the rover or you in your suit, if they were out, and you at the
  helm or the wheel if you were there
- the ships about you, the canisters drifting, your target and the comms
- where you stood aboard, or on a station's concourse

It saves every few seconds, at each docking, landing and jump, and when you
leave the page. Your record (credits, rank, standing, missions, the outfit)
is kept beside it. The first time, the game starts wherever the voyage had
the ship at that moment.

`Esc` (or Start) while walking pauses the game: the pause screen shows where
you are and that it's saved, and offers **Resume**, **Help** and **Options** (the main menu's
options page: **Audio**, **Video**, **Game**, **Controls**, **Save data**, **Fullscreen**, which says whether it's on,
pick it again to leave, and **Back**). At its foot is the galaxy's seed and which galaxy it is (`SEED 3229451055 · MILKY WAY`): the number the galaxy and all its worlds are made from, so a world seen once can be found
again. Controls (like Audio, Video and Game) ends in a **Back** row, which the pad, the mouse (one click) and Enter use, as Esc does. The game is held still under the pause screen and every screen opened from it (Controls, Audio,
Video, Game): the flight doesn't go on behind them, and the picture behind is drawn a few frames and then kept, not drawn
again every frame (it is drawn afresh when a graphics setting, the window's size or the render scale changes); the
same behind the galaxy map, which all but covers it (`src/render/hold.js`). Where a browser won't go fullscreen from a controller's button (a phone,
say), it asks for a tap or a key, and goes fullscreen on that; on a phone that
can't at all (an iPhone), it says to add the page to the home screen instead.
(**Watch the wanderer**, the cameras of the ship's own voyage, is kept but off,
for the cockpit monitor to come.)

**Audio** has four sliders and a mute. **Master**, **Music**, **Effects** and **Ambience** each go from 0% to 100% in
steps of 5 (Left and Right, A/D, the D-pad; or the mouse on the track, a click or a drag), 100% being the sound the
game has always had, so a level of 100 changes nothing. Master is over everything; **Music** covers the score (the
exploring, combat and station moods, and the in-room speaker); **Effects** the one-shots (the guns and their hum, hits,
explosions, clamps, beeps, the creatures' calls, comms and the ship's PA, the menus' clicks); **Ambience** what sounds
on its own (the ship's hum and systems, the drive, the roar of a corona, wind). A level scales its gain with a squared
taper (50% is a quarter of the amplitude), so the slider's top half isn't wasted, and is applied to the audio graph at
once, so you hear it as you move it (Master and Effects beep as they go). **Mute** is the M key's and the SND
button's (the three agree). Each level is kept in this browser (`space-wanderer.volume`); the model is in
`src/audio/volume.js`, applied in `engine.js` (a channel gain on each layer, the master's on the output, from the mix's
0.9) and `flightsound.js` (a music, an effects and an ambience bus).

**The audio's guard** (`src/audio/guard.js`): every continuous layer of both (`engine.js`, `flightsound.js`) is moved through
`setTarget`, so a value that isn't finite (NaN, Infinity) never reaches Web Audio (dropped and counted), one outside the param's
own range is brought inside it, and a param isn't re-set every frame for nothing (the same target again is skipped and refreshed
once a second; a small move at most once in 8 ms; a move over 5% at once). The layers were set each frame, and on an uncapped card
(vsync off: hundreds of frames a second) that was hundreds of automation events a second for each of about 150 params. A one-shot's
options are made finite first (a loudness that isn't finite is silence), the same one-shot asked for again within 25 ms is dropped,
not stacked, at most 96 one-shot voices and 4 thunder rolls sound at once, and broken thunder isn't played. Nothing the sound does
is thrown into the frame. If the AudioContext reports an error ("The AudioContext encountered an error from the audio device or the
WebAudio renderer") or closes, the game goes on silent: the flight's sound lets go of it, the window's engine closes it and builds
another after a moment (or at the next key press), five times at most, then stays silent. `tests/audio-guard.test.mjs`.
`tools/audio-probe.mjs` reads a page's Web Audio for the browser-driven tools (nodes made and alive, param calls a second, every
value that isn't finite or is out of range with where it came from, the context's errors, the one-shots by name, the exact JS heap,
the frames a second): `tools/mavis-playtest.mjs` keeps its readings for each step (`playtest.json`, `steps.<id>.data.audio`), and
`node tools/climb-probe.mjs [--realgpu] [--audio-hz N]` is the clouds step's climb alone (from -30 km at full throttle with the up
thrusters, to 45 km, read each second; `--audio-hz` makes the flight sound's per-frame calls N more times a second, as a fast card would).

**Game** has the controller's buttons, the inverts and the reticle (the rest of the old Options; its UI size, screen fit
and FPS counter moved to Video). **Video** has the UI's size, in steps that
follow the render scale (at 1x: 100%, the default, or FINE at about half; at
1.5x and 2x the finer font: `docs/hud/pixel-grid/README.md`), for the HUD's
text, the panels and the menus alike. The UI is drawn on its own layer over
the picture, on the picture's own pixel grid, so the world and the HUD have one
size of pixel. The HUD keeps to the screen's edges;
the panels sit centered over the dimmed view. Game has **invert Y on
foot** and **invert Y flying**, separately (each of them also at the top of
its own page in Controls), **invert X flying** (the ship's yaw from the stick
and the mouse), and free look's own **invert X** and **invert Y**, which turn
your head apart from however the ship's aim is set. **Reticle** draws the
boresight as a cross, a dot, or not at all; the guns' own aim dots show
either way. The picture's own settings (the render scale, the film grain and the rest) are on Video, as is the UI's size.

**Video** (the old Graphics screen) sets how the picture is drawn, and the UI's size, the screen fit and the FPS counter. It is the game's own software renderer, a pixel at a time on the
processor, unless RENDERER (below) hands the worlds to the graphics card: the settings choose how many pixels it draws
and what's done to the picture after (`src/render/graphics.js`, the effects in `src/render/post.js`). The screen sits at the left with the game drawn on
behind it, uncovered, so a change shows as you make it. Up and Down pick a row; Left and Right (A/D, the D-pad), Enter
or a click change it (a right-click steps back). The foot of the screen says what the picked row does, the top corner
how long a frame takes to draw (with the settings as they are: the frames the picture behind was last drawn in). It's
as tall as the screen lets it be; where the rows don't all fit (the UI at its largest), it shows as many as do and
scrolls with the picked row, a bar down its right side showing where you are (the mouse wheel scrolls it, a click on
the bar a page). It's all kept in the browser (the render scale under the key it
always had and the film's three settings under their own, starting from the old film look's, so a choice made before still holds).

Every setting holds for the whole 3D view, walking as well as flying: what's seen through the windows (the flight's
own picture, at the render scale and with its fog, light shafts, shadows and ground detail), the ship's own hull seen
from inside (drawn as fine as the rest of the view; it used to keep the picture's own 320×180 pixels), the room
round you, and over all of it the anti-aliasing, the bloom, the palette and the rest. On the voyage's own walk
(`?wanderer`), the sky and the ground outside, drawn as pixel art, are drawn at the render scale too, their pixels the
finer ones. What's outside is drawn only when some of it shows: in a room with no window in view (engineering, the bridge
facing aft), the flight's picture isn't drawn at all, for the same pixels on screen.

- **Preset**: LOW, MEDIUM, HIGH or ULTRA set the nine rows under it together; it reads **CUSTOM** when they match
  none (as they do to start: the picture as it always was, 1× with shadows and ground detail). The rows below the
  line (upscaling, sharpening, motion blur, camera lag, film grain, color fringes, dark corners, palette, dither, frame rate) are matters of taste the presets
  leave alone.

  | | LOW | MEDIUM | HIGH | ULTRA |
  |---|---|---|---|---|
  | Render scale | 1× | 1.5× | 2× | 3× |
  | Anti-aliasing | off | off | FXAA | SSAA |
  | Bloom | off | low | high | high |
  | Fog and haze | per face | per face | per pixel | per pixel |
  | Light shafts | off | off | on | on |
  | Ambient occlusion | off | off | off | on |
  | Shadows | off | on | on | on |
  | Ground detail | low | high | high | high |
  | Depth of field | off | off | on | on |
- **Render scale**: 1×, 1.5× or 2× (320×180 up to 640×360 pixels across the same view; the target is 1× on HIGH). 3×, 4× (720p) and 6× (1080p) stay in the code but are disabled: a saved one comes back as 2×, and AUTO stays at 2× or under. `?rscale=N`, 1 to 8, still overrides it for one page, for screenshots, flying and walking
  alike, or **AUTO** (dynamic resolution): every second and a half it looks at how long the frames take and steps the
  scale (1× to 3×, in half steps) down when they take nearly all the time the frame rate allows (the cap's, or 60 a
  second's), up when they take well under half of it, never past the screen's own pixels. The row says what it has
  picked. More pixels cost about as much more as there are: 2× is four times the drawing.
- **Anti-aliasing**: FXAA finds the hard steps in the finished picture and blends across them, more toward the ends
  of a long shallow edge, so a staircase becomes a slope (a few milliseconds; it softens a little). SSAA 2X draws the
  3D at twice the render scale each way (4× at most) and averages it down: the smoothest edges, at up to four times
  the drawing. TAA (the card, the flight's views) turns the camera by a fraction of a pixel each frame and rebuilds each pixel from the frames
  before, carried along by the depth and by the ships', stations' and worlds' own moves: smooth edges and no crawling for two small passes; at 1X
  only the shimmer is calmed, the pixels kept hard. Walking, FXAA in its place. `docs/taa/README.md`.
- **Render scale's FROM choices** (1.5X FROM 1X, 2X FROM 1X; 4X and 6X FROM 2X and 3X once those scales are enabled): temporal upscaling, the
  flight's views drawn at half the scale and rebuilt at the full one from the jittered frames before (a quarter of the pixels drawn). `?rscale=6&taau=0.5`
  measures it at any scale. `docs/taa/README.md`.
- **Bloom**: bright lights (lamps, the drives' plumes, a sun, a lit window) glow into what's around them; LOW only the
  brightest, HIGH wider and stronger. A lamp a single pixel wide still glows.
- **Fog and haze**: GROUND is the haze as it always was, on the ground only, a step of color for each of its
  triangles. ALL adds it, pixel by pixel from the depth, to everything else: in a world's air the ships, stations and
  settlements fade into the haze with distance just as the hills do, and on foot the far end of a big hall fades into
  the room's own light. (The ground keeps its own haze either way.)
- **Light shafts**: the star's light streams out in rays past whatever stands in front of it (a world's limb, a
  station, a ship), from the bright sky round it, in its color.
- **Ambient occlusion**: on foot, the inside corners where the walls, the floor and the ceiling meet, and the creases
  round doors and furniture, a shade darker. It's worked out from the depth alone, so a flat wall at any slant is
  never darkened. It stands in for global illumination, which can't be done here (below).
- **Shadows**: the ships near the ground cast their shadows on it.
- **Ground detail**: HIGH draws the boulders, stones, plants and grazing herds close to the ground; LOW leaves the
  bare relief. Boulders and stones are faceted lumps (`src/flight/rocks.js`), each its own shape and size from
  its cell's seed (five to eight sides, a ring of shoulders and a crown; slabs and knuckles, long or round), each
  facet lit by the star on it, tinted its own way, dusted where it faces up, and, within 90 m (22 m for a stone),
  laid with a rock grain of strata, cracks and flecks; further off, just the feet and the crown (a few triangles).
  With `?terrain=unified` they stand on a cube-face lattice instead of a latitude and longitude grid (no date line or pole in them: terrain version 2, `docs/terrain/contract.md`).
  With `?terrain=unified&terrainv=3` (terrain version 3, not yet the default) worlds also have **landforms**: ridged mountain ranges and fault scarps, as tall and steep as a world's gravity and its
  *drama* give (Earth true to life). The ground felt is the finest drawn triangles, and the Beetle and your boots fall off a cliff instead of snapping down it. `tools/mountain-shots.mjs --stage1`
  photographs it before and after (`docs/terrain/stage1/`; `--realgpu` on a real card).
  What the rover's wheels and the landing gear stand on is the same facets (`boulderTop`, and `rockTop` with the stones), so the rover climbs,
  or is stopped by, what is drawn (see Rocks are terrain, under the Beetle).
  Version 3 also has **scale and light** on the card (`docs/terrain/stage2/README.md`): mountain shadows kilometers long at a low sun, layered distance haze, gullies (terraces and talus on airless worlds) and the new ground seen from orbit.
  And **dry land and wind** (`docs/terrain/stage3/README.md`): dune fields of four kinds lying to the world's wind (their slip faces too steep to drive up), mesas and buttes, cliffs with alluvial fans, yardangs, badlands, playas and
  desert pavement; Earth's and Mars's in their true places, a generated world's where its climate is dry.
  On the graphics card the plants are the **flora** (`docs/flora/README.md`): 31 modeled species (spruce and pine, oak, maple, birch, kapok, acacia, mangrove, palms, shrubs, cacti, grasses,
  wildflowers, reeds and four alien families in the world's own hue) from Blender scripts (`tools/blender/flora/`), each in seeded variants and three levels of detail with an impostor, crossfading
  with no pop; chosen by biome (Earth by its map, a generated world by its climate and a tree line on its ranges), trees standing to 3.2 km, grass blades round your feet, all swaying in the
  wind. The same plants in the same places as before (saves are untouched); `?flora=0` brings back the old blades and cones, and the processor draws those as it always has.
- **Depth of field**: the chase camera only (and its free look): in focus at your craft and well past it (thirty
  times as far), softening a little beyond, never much; the sky, the stars and the worlds stay sharp, so a planet,
  its orbit lines and the station ahead still read. The first-person views are never blurred.
- **Upscaling**: how the picture is scaled up to your screen. PIXEL, as always: hard square pixels (on a screen that
  isn't a whole number of them, FIT, a column here and there a screen pixel wider). SHARP: scaled up by the largest
  whole number that fits, then the rest of the way smoothly, so every pixel is the same size and only the joins are
  soft. SMOOTH: blended all the way.
- **Sharpening**: contrast-adaptive, as AMD's CAS does it: edges and detail crisper, without halos around the hard
  edges; worth it after SSAA or a smooth upscale.
- **Motion blur**: the last frames laid over each new one, fading (LOW, HIGH), so what moves across the screen
  leaves a short trail; at a cut to another place or view the trail starts afresh. The HUD stays sharp.
- **Camera lag**: OFF, LOW (the default) or MEDIUM. The flight camera turns a little behind the ship and catches up, so a
  hard turn swings the ship a little off center. In the chase view the camera's axes follow the ship's with a time
  constant of 0.1 s, and the camera sits behind and above along those lagging axes, so the ship drifts in the frame; the lag
  is held to 7 degrees, so a fast spin never loses the ship. From the seat it is a hair: 0.04 s, 1.75 degrees, the view
  swaying a little against the cockpit like a head's inertia (the cockpit and the HUD are locked to the ship). MEDIUM is
  1.6 times both. It is the same at any frame rate (`src/flight/camlag.js`, tested in `tests/camlag.test.mjs`). It stays
  out of free look and the free camera (their own control), the maps and the pause, the docking computer's and the hangar's
  close flying, landing (gear down, on the ground), and the jump; a switch of view, craft or mode, a jump, a teleport or
  a pause snaps it with no swoop. Aim, the guns' lines, the lead rings and targeting use the ship's true axes; the reticle,
  the hardpoint dots, the brackets and the lead ring are projected through the camera that draws the world, so they
  stay on what they mark (the reticle, on the nose, drifts a little in a turn). `tools/camlag-shots.mjs` photographs a
  hard yaw in both views, off and low (`docs/camera-lag/`).
- **Palette**: the 3D picture in fewer colors, each pixel the nearest of them: 256 COLORS (8 reds, 8 greens, 4
  blues) or 64 COLORS (4 of each), 16 COLORS of the game's own (the dark of space and its blues, the hulls' grays,
  rust, copper and amber, the panels' green, a teal and a red), 4 GRAYS, or AMBER or GREEN, eight shades each of an
  old monochrome monitor's. OFF to start; the HUD and the panels keep their own colors over it. The film's parts, when
  on, are laid over the picture after it (the fringes and grain bring colors of their own): COLOR FRINGES and FILM
  GRAIN OFF for the palette alone.
- **Dither**: the shades between two of the palette's colors made of a fixed pattern of both, ORDERED 2X2 or the
  finer ORDERED 4X4 (Bayer's). The pattern goes by the picture's own pixels, so a still view's stands still and only
  what moves changes; a shade within a fifth of a step (2X2) or an eighth (4X4) of one of the colors is that color, so
  the black of space stays black. With the palette OFF it's a light one: 32 levels a channel, seen only in the smoothest shading (a sky's
  gradient, a world's limb). The palette and the dither take 0.3 ms a frame at 1×, about 1 ms at 2× and 2-3 ms at 3×,
  and a read-back of the picture when no other effect needs one: in all, under a millisecond a frame at 1× and 1.5 to
  3.5 ms at 2× (headless Chromium, 1280×720).
- **Frame rate**: at most 30 or 60 frames a second, or DISPLAY, as many as the screen shows. A cap saves power and
  steadies a slow machine; the screen's own rate is measured and shown.
- **Renderer**: SOFTWARE, as always and to start: all of it on the processor, a pixel at a time, with no WebGL at
  all (no graphics context is made unless GPU has been picked; one picked stays until a reload). GPU: the worlds drawn on the graphics card by WebGL2 (the stars'
  discs and coronas, the solid worlds, their air's rim and the halo round them, the specks of the worlds
  among them), the same pixels as SOFTWARE's, near enough (a level or two off in a few pixels in ten thousand, a rare one more where a float rounds the other way); the
  rest is still the processor's: the ground under you, the ground's own world,
  the sky (the ships, the stations and the ring's rocks are the card's too, below; and a black hole's pass only if its own shader builds, below). **Gas giants** are
  on the card too, each a pass of its own between the worlds' runs (`gpu-giant*.js`, see *A giant's clouds flow*): the
  face's whole field worked out at every pixel, where the processor works it out on a grid of four. **Rings** are on the
  card too (`gpu-rings*.js`, see *Rings on the graphics card*): a ringed giant's pass and a ringed rocky world's run
  each carry their rings as the last step of the same trip, ball and rings in one read-back. It's only ever picked by hand (no preset sets it, nothing switches it on by
  itself) and takes effect at once. Where it can't run (no WebGL2, the card lost, three failures running, its shader
  not building here, a card whose floats or limits are too small) the processor draws the frame instead, the row
  reads GPU (OFF) and its note says why; on a software card (SwiftShader, llvmpipe) the note says that too. The card
  only gets the worlds when that's quicker: the box they're drawn in goes up to it and comes back each frame, so a
  world small on the screen stays the processor's (on SwiftShader, at 1× most do). `?renderer=gpu` or
  `?renderer=software` in the address wins over the row (for tests); `node tools/gpu-parity.mjs` draws Sol both ways
  in headless Chromium and compares them pixel by pixel (`dev/gpu-parity.html`). **Worlds with seas, clouds and air** (Earth, Damian 1020, a generated living or water world) are on the card
  too, from orbit and a medium range, each a pass of its own like a giant's (`gpu-ocean*.js`, see *The sea*): the water's light
  (Fresnel's sky, the water's own color over its floor, the sun's glint, whitecaps), the one sheet of clouds over it and over the land
  (the map's, the cumulus, Blackwater's storm) and their shadows, the haze down through the air, the limb, the rim and the halo, worked
  out at every pixel where the processor works the water once a block of 2 × 2 cells. The card draws a world from
  min(300 km, 8% of its radius) of altitude up; under that is the ground's own world: its mesh, rocks and plants and the near sea are the card's too as races stages 3 and 2 (below), where the ground has no water in it. **Black holes** are on the card too, in their own pass after the
  worlds (`gpu-hole*.js`, see *Black holes*): the lens, the shadow, the gas traced for every pixel, the flares, the hot
  spot and the jets, whenever GPU is picked and the card can run it (that pass is not weighed against the processor's:
  it is always sent); a card too small for it or whose compiler won't build it only loses the holes, the processor draws
  those and the worlds stay on the card. Stage 1 of the plan to move the
  renderer onto the card, tried on SwiftShader only, not yet on a real graphics card. There (the processor standing
  in for a card, so a real one should do better), the worlds at 2×: Earth from 13,600 km 17-23 ms to 8-10, close by
  43 to 15, Mercury from 250 km 74 to 18, Earth through the bridge's windows 59 to 17; at 1× a world filling the
  screen 12-17 ms to 5-6, one far off as it was (kept on the processor).
  *(2026-12-29: the bubble view described in this paragraph was removed; the territory haze has the card path now, `src/render/gpu/haze-gl.js`.)*
  **The galaxy map's faction bubbles** are on the card too under GPU (stage 1 of the map's own port; see the bubbles in the
  map section): every pixel at the full 320 by 180, no 2x2 or 3x3 blocks and no 500-bubble cap. They are drawn on a WebGL2
  canvas of the map's own (`src/render/gpu/mapgl.js`, its own context: with alpha, unlike the worlds'), put into the map's
  2D canvas with `drawImage` where the processor's picture would go, so the stars, stems, names, emblems, route and panels
  are laid over it as before. Where the card can't draw them (no WebGL2, the card lost, three failures running) the processor
  draws the same frame; `node tools/galmap-gpu-bubbles.mjs` (removed 2026-12-29) compares the two (the bubbles section of `dev/gpu-parity.html`). The card follows the processor's smooth mode (`bubbleStats.smoothMode`): `'shade'` by default (the hard spheres with the blended normals, `bubbles3d.js` `shadeCos2`; a shader built without the march), `'march'` for the exact smooth unions; `node tools/galmap-gpu-bubbles.mjs --shade-shots` writes the Sol view's CPU shade, the card's march and the card's shade to `docs/gpu-map-shade/`.
  **The card's ray step** is the processor's: 1, 2 or 3 by `bubbles3d.js` `nextStep`, one ray through the middle of each step x step block of the window (the texture is the window over the step; the blit scales it up whole, nearest), so the two pictures match at the same step (`node tools/galmap-gpu-bubbles.mjs` (removed 2026-12-29) compares steps 1, 2 and 3). What moves it is the card's own time for the draw, a timer query's result where there is `EXT_disjoint_timer_query_webgl2` (read when it is ready, never waited for), else a 1-pixel read now and then (every `SYNC_EVERY` pictures and `SYNC_MS` apart at the least, never the first draw of a program). The shader keeps no array indexed by a variable (the hits are sixteen registers, `H0` to `H15`): ANGLE's Direct3D 11 makes those indexable temps. `dev/map-gpu-probe.html` (removed 2026-12-29 with the bubble view) (open it by its address; BACK TO GAME bar in the app) times the three benchmark map views on the card pass by pass (timer queries) with one thing taken away at a time (the bubbles, the smooth unions, the fill, the walls) and at steps 1 to 3, times the shader's compile and link, and where `WEBGL_debug_shaders` gives it the translated HLSL counts its arrays, loop attributes and derivatives and offers the text to save; COPY REPORT puts a short text on the clipboard (`dev/map-gpu-probe.js`, `tests/map-gpu-probe.test.mjs` (removed 2026-12-29 with the bubble view)).
  **The galaxy map's geometry** is on the card too (stage 2: the grid, stems and footings, stars, lanes, route, constellations
  and selector arrows, in short WebGL2 passes laid between the map's 2D drawing in the picture's real order, on a second canvas
  of the map's own; up to 12,000 stars instead of 3,000): see the geometry on the card in the map section. The processor
  draws the same frame where the card can't, and always on a software card. `node tools/galmap-gpu-geometry.mjs` compares the two.
  **The whole galaxy map is one card frame** (stage 3, 2026-12-24, `docs/galaxy-map/gpu-stage3.md`): the backdrop, the galaxy's own picture (a card
  pass, `src/render/gpu/galdisk-*.js`: each pixel's ray marched through the disk's thickness, the bulge and the dust lanes, the proxy points a static
  buffer), the regions, and every label, emblem, name, the sight and the side panel (recorded as instances, the text a row of a glyph's pixels each)
  are drawn on the map's card and laid on the UI layer with one `drawImage`: no readback, no processor picture, no 2D drawing on the map. On the card
  the stars sit at their exact places with soft auras by class and the lanes, route and figures are smooth strokes. It is **on by default** where
  the RENDERER row is on a real card (`?mapgpu=0` turns it off). `node tools/galmap-stage3.mjs [--realgpu] [--cpu] [--shots dir --tag t]` counts
  each frame's readbacks, pictures, uploads and draw calls and times the map's views (`dev/galmap-stage3.html`).
  **Stage 4** (2026-12-26, `docs/galaxy-map/gpu-stage4.md`) cut the processor's per-frame recording: the bubbles' scene is kept in the world and
  updated as the set changes (`src/render/gpu/bubbles-world.js`), binned to the screen's tiles by the card each frame (a box pass and a bit-mask
  pass before the rays), so a moving camera sends no sphere tables up (was up to 1.8 MB a frame); the filled territory is worked out in a worker
  (`src/render/bubblefill-worker.js`); the haze's instances are kept and placed by its vertex shader; the map looks through the stars drawn this
  frame instead of all 12,000. `node tools/galmap-rec.mjs` times the recording in Node (a stand-in card that only counts uploads),
  `node tools/galmap-stage4.mjs [--realgpu] [--motion orbit,pan] [--territory haze] [--profile] [--worst]` in the browser (the worst frame and
  what it uploaded, built or allocated; stars' records kept from frame to frame as the pilot keeps them, `--recs fresh` for the old way, which
  made every star a newcomer to the card's deck every frame). Pans (2026-12-27, section 5 of the stage 4 note): the bubbles' world sends a pan's
  changes as a few rectangles a texture (`WorldTex.takeRects`), not a call a run and the whole neighbor lists every dozen frames; a full build
  leaves the lists room to grow; a relabel keeps the smooth groups' numbers; the haze's runs go in a few calls (`joinRuns`); every 256 ly of a
  pan the origin moves under the world and the star deck instead of both being built and written afresh; a batch of newcomers is placed 24 a
  frame; the world's panning code is run once when the page is idle after the map opens (`prewarmWorld`). `tools/galmap-rec.mjs` prints the worst frame too.
  **Stage 5** (2026-12-26, `docs/galaxy-map/gpu-stage5.md`) put the stars on the card: every star of the field is a slot of a buffer kept on the card
  (`src/render/gpu/mapstars.js`, its static numbers written only when a star comes or changes, one float a slot a frame for its strength), placed, sized
  and drawn by the shader (the REALISTIC glint one instance, not a box a pixel); the processor only works out where the stars are on the screen (the
  pick, the sight, the names) in one lean pass. The bubbles' set is kept while it stands, a string's texels are kept, names hold their places with a
  little hysteresis, and the filled territory's worker falls back to the frames where it cannot load (the desktop build's `app://`).
  `node tools/galmap-stage5.mjs [--realgpu] [--shots dir]` compares each view's picture with and without the deck; `node tools/galmap-rec.mjs --deck off`
  times stage 4's way in the same checkout.
  **The flight's models** are on the card too (stage 4a: ships, stations, asteroids and wrecks, ring rocks and the rover:
  `src/flight/gpu-models.js`, its shader `gpu-models-glsl.js`, its WebGL2 calls `gpu-models-draw.js`). The processor lights
  each polygon of a mesh in JavaScript and rasterizes it flat or by the texel; the card is handed the same meshes (the
  survey ship's triangles, the station drums and what each kind builds round them, the built hulls of `src/ships/` with
  their moving parts, the rover, the bases, the Latchwing, the rocks' icosahedra), baked once and uploaded once by mesh id
  and version (a vertex buffer and a table of poly records each; one atlas for every texture, read nearest by the texel as
  the processor reads it, with `GpuModels.filtered` for bilinear once textures carry more texels than the pixels they cover),
  and each frame only the instances: the eye in each model's own frame, the star's direction there, the light (sun,
  ambient, the giant's air), the thrust and gear, the pad cleared, a built hull's posed groups (a stream of the few
  polygons whose group stands off its rest), the rover's roll and steer (its wheels are posed in the shader). The vertex
  shader lights each polygon exactly as `render.js` `model()`, `station()` and `rocks()` do (the same numbers: `LIGHT` in
  `gpu-models.js` is imported by both, and the shader's text is made from it), the lamps' blinks from phases worked out in
  float64; the fragment shader tests each pixel against the picture drawn so far and writes the raster's own 1/z.
  **One pass a frame**: every station, ship and rock goes in a single draw over one box of the picture, instanced by mesh
  (the rocks one draw a shape), into the GPU frame (below), and what the processor draws after (the ships' shadows, the burns,
  the lights, the cockpit, the haze, the HUD) reads the box back once. What the card can't draw stays the processor's, drawn
  after it: the creatures, the specks, a point of light too far to be a shape, a station past 90 km, and every model in a
  frame with a black hole's lens bending some of them. The scene is only sent where it's worth the trip (a station, a hangar, a
  fleet: a handful of small ships stay the processor's; on a software card, almost always); a card that is lost or fails
  gives the processor's frame, and a shader that won't build here loses only the models. **Trips a frame**: before, the models cost
  none (they were all the processor's: only the worlds' run and a black hole's pass read back, one each); now the models add
  one upload of the box (colors and depths, `readPixels` twice for one trip back): 1 for a frame of ships and stations, 2 when a
  world is on the card too. Instances are a 16 KB table a frame; the meshes (about a megabyte for the stations and a fleet) go up
  once. `node tools/gpu-parity.mjs models` draws six cases both ways at render scales 1, 2 and 3 (a station approach with
  traffic, the hangar with its pads, the menu's dogfight, a ring-rock field, a dogfight with tracers, the rover on Mars) and
  compares them pixel by pixel in headless Chromium on SwiftShader: 99.4 to 99.99% of the pixels exactly the same, 99.8% or
  more within 8 levels, except the hangar (88% the same, 97% within 8): the processor's raster tests a pixel against a triangle's edges in barycentric units
  (`Raster.tri`, EPS), so a very long polygon cut by the near plane (the hangar's 900 m girders) is drawn some tens of pixels too
  wide, where the card draws it exactly; with that tolerance tightened to 1e-9 the hangar matches at 98.8%. Pictures:
  `docs/gpu-models/` (`--model-shots DIR`, at device scale 1 with the picture at render scale 1, and at 3 with it at 3).
  Not yet on the card (stage 4b): the ships' shadows on the ground, the cockpit, the creatures and their fade, the spotlights
  and the haze over them, and the specks.
  **Races on the card, stage 1: the track as static data** (`src/flight/gpu-track.js`, `gpu-track-src.js`; the pass is the models' own, `gpu-models*.js`). Before this, the processor drew a race's whole track
  polygon by polygon every frame (`render.js` `model()` for each tube chunk, deck chunk, gate, buoy, pylon, chevron, crystal), and with GPU picked on a real card the same models went to the card only as
  ordinary models: each mesh found by the identity of its polygon array in the models' 288-mesh least-recently-used store (a tube of 178 chunks has about a thousand meshes: it would be baked and
  uploaded over and over), `crystalMesh()` a new array every frame (baked again each frame), the sessions' own culling and the processor's budgets (`POLY_BUDGET` 9,000 polygons, chunks to 1.4 km,
  levels to 160 m and 600 m), and on a software card never sent at all. Now a session told it may (`session.gpuTrack`, which `pilot-race.js` sets each frame from `gpuTrackWanted`: RENDERER on GPU and a real
  card; `?gputrack=1` asks for it on a software one, for tests and pictures) hands the renderer the track instead of its chunks' models: `view().track`, the static chunks of the track (a tube's `seg_000` with its
  `_lod1`, `_lod2` and `_out` parts, a built raceway's 120 m deck chunks near and far, by day and by night), the camera in the track's frame, how a chunk's pose goes to the world, and `cpu()`, the processor's own
  models of the same chunks (its levels, its budget). The track's **parts are baked once for the race** into a vertex buffer and a poly-record table each (`TrackStore`, kept by the models' store for as long as the same track
  is raced and let go of when it is not, against the card's one atlas: so the glass lattice and a Blender material's texture are in it), uploaded once (the first frame of a race sends them, a steady one nothing:
  `stats.gpuScene.bytesUp` 0), and drawn by the models' shader as instances, so the **look is the processor's**: the same lighting, lamps and their glow, the guide light strips, emissive, the clear-glass lattice (kind
  `shield`, alpha-tested by texel), textures, the night decks' lamp pools (they are polygons of the night chunks), the same palette and dither on the frame's end. The gates, buoys, posts, grid, crests, pylons and chevrons
  are ordinary models whose meshes the same store keeps for the race. Each frame `planTrack` does the choosing: a chunk too far or behind the camera is dropped by a cheap test, the rest get their pose and the
  **screen box of their sphere** (conservative: a disc of f r / z is too small off the axis at a wide lens, which dropped chunks the processor draws), a chunk off the screen is not drawn, the **level of detail** is by distance
  (each level's reach times `TUNE.lodScale`), the **`_out` parts are left out** inside a closed tube, and over the card's budget the farthest take their lightest level and are then dropped. **The card's budgets** are above the
  processor's (`TUNE`: levels to 350 m and 1.3 km, chunks to 2.6 km, 450,000 triangles a frame, against the processor's 9,000 polygons: 5,000 to 10,000 triangles a near chunk is no trouble, a Blender chunk of 10,000 to 15,000 included); the processor's stay as they were
  in the sessions. The depth is the shared frame's, so racers and track occlude each other as one pass does. A scene with a track handed over is always sent to the card (the track was handed over because it can draw it);
  where the card is lost, a shader fails or the scene is refused, `render.js` draws `track.cpu()` after the models in the same frame (a lost card under a frame: the same bytes as SOFTWARE's), and `TUNE` never reaches the
  CPU path. Nothing is 320 x 180 (the screen box takes the picture's size and focal length). **What is still the processor's in a race**: the ground under it (stage 3; the sea is the card's since stage 2, next paragraph), the rocks and plants,
  the lamps' light pools on the ground and the sprays (`lamps()`, the dust), the racers' shadows, burns and cockpit, and the effects. **A Blender track** (`src/tracks/data/<id>.js` through `src/tracks/model.js`: `unpackChunk`,
  `chunksOf`, `trackTexture`) goes through the same store (`blenderSource`: each segment's near chunk and outside, its light chunk, as polygons with a normal from the winding, the material's color, its texture and texels,
  glass as glass, a glowing material as a lamp), though no Blender track has meshes yet; `tests/gpu-track.test.mjs` proves it with the importer's fixture. `node tools/gpu-parity.mjs races` draws a tube's floor and corkscrew, a
  built raceway by day and by night, a ground circuit and a water race both ways at render scales 1 and 2 (the card's reach made equal to the processor's, `EQUAL_TUNE`) and prints PASS/FAIL lines: 99.0 to 99.9% of the pixels
  within 8 levels, coverage differing at 0.2% at most (the far end of a glass tube is a lattice of single-texel dots a fraction of a pixel apart, where an alpha-tested dot lands on a neighbor pixel; the built deck's coplanar
  markings, centimeters over the deck, differ in depth by under a part in a thousand at 50 m and more), the track's chunks, draw calls and triangles, the bytes of the first frame and a steady one, the card lost under a frame
  and between frames, resolution (`--race-shots DIR`: `docs/gpu-races/`, the processor's and the card's side by side). With the card's own reach the tube floor draws 63 chunks and 22,600 triangles in 70 draw calls where the
  processor's levels draw 39 and 10,200; the first frame of a race uploads 0.15 to 5 MB, the rest none. **Frame times** (`node tools/gpu-races-frame-times.mjs`, `docs/gpu-races/frame-times.txt`): only on a software card
  (SwiftShader, the processor standing in for the card): a driven race's world draw avg 28 ms (tube), 28 (built), 25 (circuit), 87 (water) on the processor and 40, 47, 48 and 106 through the
  emulated card, which says only that the path works in the game and what it sends; no real card was available, so the gain is unmeasured. Tests: `tests/gpu-track.test.mjs`.
  **Races on the card, stage 2: the near sea** (`src/flight/gpu-sea.js`, `gpu-sea-glsl.js`, `gpu-sea-draw.js`; the hook is `render-post.js` `seaOnCard`, called by `render.js` `ground()` where the processor's `SeaPass` would run; with `o.post.sea`,
  which the game sets from `gpuSeaWanted`: RENDERER on GPU and a real card, `?gpusea=1` asking for it on a software one, for tests and pictures). The near sea was the single biggest frame cost (water racing: 80 to 100 ms a frame on the processor,
  `docs/speeder/water/frame-times.txt`): `SeaPass` marches a ray to each cell of the 320 x 180 picture over the grids of the frame's waves and shades it. On the card it is a **mesh in the one GPU frame**, drawn by depth, so the ocean
  station, the buoys, the gates, the racers and the track's chunks sit in the water and cut it exactly (a buoy's float is at the height the physics put it at, in the trough too). **The waves are in the vertex shader**, on a camera-centered clipmap
  made from the vertex's index alone (no buffers): a first grid of 96 x 96 cells of 1 m, then rings each of twice the cell and twice the reach, to where a pixel is 80 m across (about 10 rings, one instanced draw call; `gridPlan`: the lens' focal
  length over the render scale and the eye's height choose the levels, nothing of the picture's size), the lattice of each level fixed to the plane the waves are laid on so the vertices do not swim as the eye moves, a ring's middle collapsed in
  the vertex shader where the finer level draws, its edge geomorphed onto the next level's lines (no crack). **The wave model is the processor's own function**: the swell is each patch's **trains** (`sea.js`: each a sine from its wave number,
  amplitude and phase now, which `packSea` works out in float64, moves onto the eye's plane and reduces to a turn, so the card only ever sees small numbers and a float32 block at a mission time of 1e9 s gives the same waves), faded by the texel
  they are read at exactly as the grids fade them (`trainFade`: the processor's 2 m grid to 96 m, its 8 m grid to 480 m, the pixel's half beyond); the wind's sea is the spectrum's two FFT grids of `sea-fft.js`, worked out on the processor once a frame as before
  (`Cascade.surface`) and **uploaded with their mips as float textures** (about 0.85 MB a frame a patch), read at the mip the vertex's cell or the pixel spans (`windAt`). Where two patches' seas meet (a band a tenth of a cell wide on each side of a
  cell's edge, 20% of a world: the station's is one) both are summed, weighted as `sea-field.js` weights them. So the pool tide of `src/walk/moonpool.js` and the racing physics, which read the processor's wave function, still match what is
  drawn (`tests/gpu-sea.test.mjs`: the card's arithmetic in float64 against the sea field's own grids within 2 mm, and against `seaSample` within 4 cm rms at a 1 m cell). **The shading is `sea-draw.js`'s, per pixel**: the pixel's own waves (the trains and the grids
  at the pixel's footprint) for the normal and the slopes it can't show (`sig2`), the far ocean's `seaLight` (Fresnel's sky, the rough sea's reflectance, Cox and Munk's glint, `sunSoft`'s soft terminator: the library of `gpu-ocean-glsl.js`, `OCEAN_LIB`), the water's
  body and mottle, the clouds' shadow on it, their reflection in it, sunlight through a thin crest, foam (the grids' folds, the wind's streaks and spume), the haze, the limb and rim from high up, and from above the cloud sheet over it. The **slow terms**
  (the clouds' shadow and reflection, the far wind, the mottle, the far sea's color) are worked out at a grid of 81 x 46 nodes every four cells of the picture by a pass of its own and blended between, as the processor does. **Beyond the mesh** one
  full-screen pass finds the mean sea's sphere under each pixel and shades it as the far ocean does the ball (`seaFar`), and a third draws **the clouds' underside over the sky** where the eye is under the sheet; the mesh and the far sea meet where
  the processor's near and far shading do (a pixel 40 to 80 m across), and the near sea hands over to the far ocean's own pass at the altitude the ground's world does (300 km, or 8% of the radius). **Lamp pools on the water**: `lamps()`'s racer
  lights (underglow, headlamp) light the water as `render.js` `ground()` lights the land (range, cone and how squarely the surface faces the lamp: `rangeFalloff`, `coneFalloff`, GLSL twins `lsRange` and `lsCone` in `lighting.js`), tinted by
  `SEA_LAMP`; **the card's only** (the user's call: new effects go on the card): the processor's `SeaPass` draws no pools (its loop waits behind `F.cpuLamps`, off), and the night parity scene compares the two without the lamps and checks the card's pools on their own. **The speeder's wakes and spray** (`speedCues`) are lines and puffs in the world, laid in over the frame by depth
  with the rest of the blend layer, so they sit on the water the card drew (the renderer now sends them through the blend layer in the one GPU frame). **What stays the processor's** (`canDrawSea` says why, `stats.gpuSea.reason`): a surveyed coast
  (this list is as it was at stage 2: since stage 3b the surveyed coast, the shallows, a cube's corner's patches and, with job 3, Blackwater's sea and its towers are the card's: see jobs 1 to 3 below); and still the processor's inside the
  card's sea: the spectrum's FFT, a ship's shadow's share over the water (a constant, 11%, stands for the processor's per-pixel one) and the water's contact with the ground's mesh (the ground is the processor's: stage 3). On any failure, the lost card
  included, `render.js` draws the same frame with `SeaPass`, the same bytes as SOFTWARE's (a lost card under a frame is `tests/gpu-sea.test.mjs` and the parity page's check). `node tools/gpu-parity.mjs sea` draws eight scenes both ways
  (`dev/gpu-sea-shots.js`: low flight over open sea by day, under a cover of clouds, at sunset toward the sun, Earth at 299 km, the ocean station's pads, a water race with a wake by day and at night with the lamps' pools, Damian's coast, which the
  card hands back) at render scales 1 and 2 and prints PASS/FAIL lines against thresholds that suit animated water: the processor shades a cell of 320 x 180 once and finds the surface by a march, the card every pixel of a mesh, so the two never match
  pixel for pixel and the verdicts are coverage (what is drawn, where: 0.6 to 1.5% at most) and the 8 x 8 tiles' mean colors (80 to 85% of the tiles within 6 levels, mean error 12 to 16 levels at most), with the per-pixel shares reported (94 to 99.9% within 8 levels
  at 1x, 96 to 100% of the tiles within 6 levels, mean error 0.2 to 1.6 levels, in the eight scenes, the water race at night included); also the near sea in the one GPU frame (no readback of its own: the frame comes back once for the processor's ground), the handoff to the far ocean (no worse than the processor's own step at 300 km), the card lost under a frame,
  between frames and restored, the gating (no `?gpusea=1` on a software card: the processor's frame, byte for byte), and resolution (the same clipmap at 1x and 2x). Pictures, the processor's and the card's side by side: `docs/gpu-sea/`
  (`--sea-shots DIR`). **Measured** (`docs/gpu-sea/frame-times.txt`, `--sea-times FILE`; `node tools/gpu-sea-frame-times.mjs`, `docs/gpu-sea/frame-times-game.txt`): the card's pass sends 0.85 MB (one patch) or 1.7 MB (two) a frame, makes 4 draw calls (the nodes, the
  mesh's one instanced call of 10 rings, the far sea, the sky's clouds) and 71,000 quads, and brings nothing back; the processor keeps the wind grids' FFT, 13 to 21 ms a frame in Node for the station's two patches where `SeaPass` takes 68 in all. **No real card was
  available: the card's time is unmeasured.** On the software card here (SwiftShader, the processor standing in for a card) a frame with the sea on the card takes 260 to 650 ms (the pass is a mesh of 71,000 quads and every pixel shaded, emulated on the processor) against 50 to 100 ms for the same frame on the processor, which says only what the path sends and that it works in the game (a driven water race in `index.html`: 626 ms against 107, `docs/gpu-sea/frame-times-game.txt`);
  a software card is therefore gated off by default. Tests: `tests/gpu-sea.test.mjs`.
  **Races on the card, stage 3: the near ground** (`src/flight/gpu-ground.js`, `gpu-ground-glsl.js`, `gpu-ground-draw.js`; the hooks are `render-post.js` `groundOnCard` and `groundLate`, called by `render.js` `ground()` and `drawSteps()`; with `o.post.ground`, which the
  game sets from `gpuGroundWanted`: RENDERER on GPU and a real card, `?gpuground=1` asking for it on a software one, for tests and pictures). Low over a rocky or a living world (racing on a raceway or a circuit, the rover among rocks, flying low) the processor's `ground()` rasterized
  the nested grids of `ground.js` triangle by triangle (about 3,000 to 3,700 a frame), each with one flat light and the grain laid on it, then `detail()` drew every boulder, stone and plant facet by facet. On the card it is **the same triangles in the one GPU frame**, drawn by
  depth with the picture the processor had drawn so far, so a racer, a gate or a dome stands on it and cuts it exactly, and the models, the track and the rest read it after:
  - **The mesh is the processor's grids** (`groundGrids`: 13 to 15 rings of 16 x 16 cells, each twice the cell of the one inside, the vertices lifted by `relief()`, the function the wheels, the landing gear, `rockdrive.js` and the race deck stand on), so what is drawn and what is stood on
    cannot drift: the card does not evaluate its own height. A ring's triangles are made once and kept with the grid the cache of `ground.js` keeps while the eye stays near it (`staticTris`: the corners about the ring's middle, the flat normal, the albedo the per-vertex colors, the bare rock
    on a steep face and the scree give it, the cell's grain turn), uploaded once into a layer of a texture array; each frame only a record of three texels a triangle goes up (the grain's phase, worked out in float64 because the grain is laid by meters from the world's own origin, and
    whether the triangle is drawn: out of the finer ring's hole, facing the eye), a uniform block (the light, the haze, the lamps, each ring's middle in meters from the eye) and the rocks' and plants' instances; **one instanced draw call for every ring**.
  - **The light is the processor's, per triangle, in the vertex shader** (`sunSoft`'s feathered terminator and the starlight floor, the racers' lamps by cone and range and how squarely the face meets them, the air's haze toward the star: `lighting.js`' and `scatter.js`' own GLSL twins, one
    set of numbers), and **the grain per pixel in the fragment shader** (the first grain by the triangle's own meters, the second over it at its own scale and turn, read nearest by the whole part of the texel as `Raster.tri` reads them, with its `(a * b) >> 7` and its tint over 128). The
    processor's ground has no cloud shadows, so the card has none either.
  - **The rocks and the plants are instances** (`detail()` finds them, the same cells and seeds, the card only draws them): a boulder or a stone is its cell's `rockOf` shape (the facets the wheels stand on) put in a table once, an instance is where it stands, its axes, its
    color and its grain; the shader builds each facet from the instance's shape row (3N near, N far, the processor's levels by distance), lights it as `detail()` does (`sunSoft`, the dust that settles on what faces up, the tint of that facet) and lays the rock grain on the near ones; a
    plant's five triangles (two crossed blades, a three-sided crown on a tree) come from its instance alone. A test checks a boulder's crown against `rockTop`, what the rover's wheels find.
  - **Settlements' pieces** (domes, pads, towers: `baseMesh`) are models: the models' pass already draws them as instances, and the ground's own leveled apron under them is `relief()`'s (`flats`), so they stand on the card's ground exactly.
  - **Order, and no trip back**: the world's ball past the horizon stays the processor's, drawn first (it sits behind the mesh everywhere, so the picture is the same: `render.js` `drawSteps`, `GraphicsRenderer.groundLate` decides in advance and makes the plan once), and the card's ground
    goes into the frame by depth after it; the frame comes back to the processor no more than it did when the ground was the processor's (once, for the ball; **0 readbacks** in a frame of the rover on Mars: `stats.gpuFrame`). The herds (animated beasts) are the processor's, drawn into the frame's opaque layer.
  - **The handover to the ball** is where the processor has it: a ground's own world is the mesh below min(300 km, 8% of its radius) of altitude and the ball above; the card draws the same rings at the same distance, and the step between the mesh and the ball is the processor's own (7.3 levels over the 8 x 8 tiles at 270 against 272 km on Mars, the card's
    and the processor's equal to 0.01).
  - **What stays the processor's** (`planGround` and `canDrawGround` say why, `stats.gpuGround.reason`): (a ring with water in it was the processor's until stage 3b: now the card's, see *Races on the card, stage 3b, job 1* below), more than 16 rings or more lamps than the block holds (8), a card that fails. The processor's sea pass over a world with seas still reads the picture (the frame is brought back for it: `syncs` says `sea`). On any failure, the lost card included, `render.js` draws the same frame, the same bytes
    as SOFTWARE's (a card that fails after the ball was drawn first is the one case that draws the ground after the ball: the same pixels but for the air's halo).
  - **Nothing is 320 x 180**: the picture's width, height and focal length come from the renderer; the grain's tile is chosen from the focal length as the processor chooses it (two pixels to a texel), so a finer render scale lays a finer grain on the same rings.
  `node tools/gpu-parity.mjs ground` draws eight scenes both ways at 1x and 2x (`dev/gpu-ground-shots.js`: the built raceway on Mars by day, Mars with the star 4 degrees up looking toward it, Earth's high dry plateau with its plants and trees, Jezero Settlement's domes, the rover among boulders,
  Mars at night under a racer's lamps, Mars 255 km up where the coarse rings reach the horizon, and an Earth coast, which the card hands back) and compares them pixel by pixel: the card draws the **same number of triangles** the processor does in every scene, 94 to 99.4% of the pixels are the same byte for byte, **98.7 to 99.9% within 8 levels**, the mean error is **0.04 to 0.41 levels** of 255, and
  at most 0.02% of the pixels are covered by one picture and not the other (what remains: the pixel-center rule at a triangle's edge, a texel at a seam in float32 against float64, a rounding of a light). The coast's picture is the processor's, byte for byte. Also checked: the vertices as the shader gets them (float32 about the ring's middle) within
  0.1 mm of the grid's in every ring, and the mesh against `relief()` between the vertices (**0.2 cm rms** at the finest 4 m ring on Mars, 3 to 8 cm at the 31 m ring: the same triangles the processor draws), the near ground in the one GPU frame (the frame's end read back by `capture()` within 8 of the pass drawn alone), the card lost under a frame, between frames and restored, the gating (no `?gpuground=1` on a software card: the processor's frame,
  byte for byte), and resolution (the same rings, triangles and rocks at 1x and 2x). Pictures, the processor's and the card's side by side: `docs/gpu-ground/` (`--ground-shots DIR`). **Measured** (`docs/gpu-ground/frame-times.txt`, `--ground-times FILE`; `node tools/gpu-ground-frame-times.mjs`, `docs/gpu-ground/frame-times-game.txt`): the card's pass makes 2 draw calls (3 with plants), sends 0.37 MB a frame
  (0.46 with plants; the static tables once), brings nothing back, and draws 2,600 to 3,700 triangles, 400 to 460 boulders and stones and, on Earth, 1,000 plants. **No real card was available: the card's time is unmeasured.** On the software card here (SwiftShader, the processor standing in for a card) the ground's own part takes about as long either way (7 to 32 ms on the processor, 10 to 30 ms on the card, at 320 x 180 and 640 x 360), and a driven built raceway in `index.html` takes
  83 ms a frame with the ground on the card against 70 with the models and the track alone and 38 on the processor (`docs/gpu-ground/frame-times-game.txt`): the whole frame emulated on the processor costs more than the processor's own, which says only what the path sends and that it works in the game, and a software card is therefore gated off by default. Tests: `tests/gpu-ground.test.mjs`.
  **Race smoke: a volume of haze behind the racers** (`src/flight/race-smoke.js`, `gpu-fx-glsl.js SMOKE_*` / `HAZE_*`, `gpu-fx-draw.js smoke()`; card only, with `o.post.raceFx`; the processor draws the puffs as it always did, inside their old life). The dust a hovering racer kicks up (tinted by the ground), the water's spray (white, shorter) and every engine's exhaust (gray, warm and hot near the nozzle; in the tube too) are the sim's own puffs in `racesession.js` / `tubesession.js`, extended: a smoke life of 1 to 4 s (`SMOKE.life`), radius growing by age^0.7 (`growth`), a steady wind (`drift`), the warm air's rise and an extra drag; rivals within 180 m make dust and exhaust as well. `cues()` hands each puff to the card as a density sample (`FxList.smoke`: 48 bytes, at most `SMOKE.max` = 1400, the nearest kept). **Pass one** adds every puff's density into a low-resolution target the picture's size in retro (320 x 180) pixels (the render scale divides it: the same angular size at any resolution, in each eye's own screen space): additive, so the puffs merge into one soft volume whatever their order; each is noise-shaped, soft against the frame's depth (no hard edge at the ground or a hull), lit by the star (its color, darker inside the thick middle, a little scatter toward the sun; ambient only in the tube). **Pass two** lays the volume over the frame, blocky at the retro pixel: opacity `1 - exp(-1.5 density)`, not over what stands nearer than the haze, and the picture behind it only *slightly* obscured (`obscure()`: a block snap of up to 1.2 retro pixels and a light shimmer of 0.8, both scaled by the opacity and stronger where it is hot: fresh exhaust and dense fresh dust). It clears as the puffs thin and age out. Checks (`node tools/gpu-parity.mjs fx`): scenes `fxSmokeBack` (a dusty circuit looked back at), `fxSmokeClose` (the eye in the trail), `fxSmokeWater`, `fxSmokeTube` (0 readbacks, `syncs: []`), and `smoke:` (a dark puff darkens a bright picture: alpha, not additive; thin smoke keeps a dark picture dark; the near wall's half untouched; a one-pixel checker snapped to blocks under thick haze). Tests: `tests/race-smoke.test.mjs` (life, growth, the cap, the sort, the obscuring rising with density, the sim reaching the card, aging out). Cost and frame times (**SwiftShader only**, no real card): `docs/race-smoke/frame-times.txt`. Pictures, before (the additive discs) and after: `docs/race-smoke/`. **The racers' lamps light it at night** (`FxList.setLamps`, `SMOKE_FS`): the headlamp (first) and the nearest underglows, up to 8, with the ground's pools' cone and range, glow in the haze (`docs/race-smoke/night-lamps.png`, scene `fxSmokeNight`; `tests/smoke-lamps.test.mjs`). Not done: the processor's frame gets none of it; puffs do not cast shadows.

**The sea's wind waves on the card** (`gpu-sea-fft-glsl.js`, `sea-gfft.js`). The card works the spectrum's FFT itself each frame: each wave's frequency is a whole number of turns in a 1,000 s loop (`sea-fft.js SEA_LOOP`, `SEA_REV` 3), so float32 time is enough; a grid's drawn heights go up once and nothing else; Stockham passes over an atlas of up to eight grids, then the slopes, sway and foam (a ping-pong that carries the foam's age) into two half-float texture arrays with mips. The mesh is indexed (one lattice, the finer ring's hole left out) and its vertices move sideways by the sway, so crests sharpen. The flight stands on the same waves (its biggest ones summed). `tests/sea-gfft.test.mjs` holds a JS twin of the passes to the processor's transform; `node tools/ocean-pack-shots.mjs waves` holds the card's own textures to it.

**Floating, wading and the shore** (`float.js`, `shore.js`, `liquid.js`). WATER LANDING (ship functions, off by default: hover) lets a ship set down with the gear down; it then floats by buoyancy from nine columns of its hull, with its mass set by its float rating (`spec.water`: reserve, sea code, flood time) and the liquid's density: it bobs, pitches and rolls with the swell and drifts with the current and a little with the wind; water over the deck or a sea past its rating floods it, a sunk hull wears under the pressure. Ratings: survey ship 0.4, Latchwing 0.3, skiff 0.3, Courser 0.15, Linnet 0.1, Kestrel -0.2 (sinks). The Beetle cannot float: it wades with drag and spray to 1.2 m and stops. The sea's shore depth (and the Beetle's) comes from the coast as drawn and felt (a 64 m lattice out to 1.5 km, the map's coarse distance past it). Each world's sea has a liquid record (water unless its record names another; Nyxar's lakes use methane's: no swell, a mirror below 0.4 m/s of wind, 60 m at the deepest). Whitecaps stop growing at 28 m/s (cover 0.33). Pictures: `docs/oceans/pack1/`.

**Clocks on the card** (`card-time.js`). Mission time is about 958,000,000 s, where a float32 steps by 64 s, so no shader is handed it raw. Each use is reduced in float64 to what repeats: the foam's, wash's and surf's clocks (wrapped at 2560 whole steps), the streaks' and rain's offsets into the 256-cell noise table (`TIME`, `TIME2`, `RAIN` in the sea's block), the bolt's stroke number (mod 2560), the cloud lightning's clock (hourly; each tower's period is a whole number of flashes in it), the giant air's drift and boil (mod 160), and the city's blink, sway and smoke. A new time-driven effect takes its own reduction there, with a period that leaves no seam. Pictures: `docs/float32-time/`.

  **Tube sounds, finish order, craft balance** (`flightsound.js`, `tuberace.js`/`race.js`, `speeder.js` HANDLING). In a tube race the speeder's sound state carries `tube: { section, speed, wall, over }` (`pilot-race.js audio()`): a hollow roar (`hollow`: deepest closed in, thinner in a half-pipe, mostly open air in a trough, louder and higher with the speed), the wall's grind (`grind`, from `c.wall`, the pads' press), the overcharge's whine (`surge`), a crystal's `chime` and the ring gates' `ringpass` (all on the audio test page). Two racers crossing the finish in the same step are ordered by their interpolated crossing times (`enterFinish`), places and the player's result following. The seven craft's expert lap times lie within 6% on a ground circuit, a built raceway and a water course (8% on two tube tracks) (`tests/craft-balance.test.mjs`; the Outrigger, Pill, Sphere, Saucer, Eleven and Talon rows' boost and turn numbers were nudged, their characters kept).
  **Races on the card, stage 3b, job 1: coasts and rivers** (GPU-first: card-only looks; `src/flight/gpu-ground.js`, `gpu-ground-glsl.js` for the ground; `gpu-sea.js`, `gpu-sea-glsl.js`, `gpu-sea-draw.js` for the sea; gated by the same `gpuGroundWanted` and `gpuSeaWanted`, the processor's path untouched). **Ground:** a ring with a sea or river vertex is no longer refused (Earth's lowlands, where rivers wind everywhere, fell back to the processor). The static table keeps the processor's own handling of the water: a shore triangle's water-side corners sunk below the land by as much as its dry side stands (6 m at the least, `sink`), the all-water triangles left out (`S.skip`: the sea draws them), the face test and the grain's tile read the sunk corners (`S.disp`), and each triangle carries its corners' river and sea bits (`s2.w`, six bits). The card's own look reads them per pixel (smooth over the triangle): **a river is water** where its corners' weight is past half (Fresnel sky, the star's glint, a lighter bank, a lace of foam at its edge; the processor draws a flat blue triangle), the **shore's sand is wet** (darker, cooler) where the water's side begins. **Sea:** the processor's `canDrawSea` refused any shallow or surveyed coast; now it declines only Blackwater's storm (its weight on the near grids: a later job), a cube's corner (more than two patches) and its own patch. The floor's depth is a pixel-and-vertex function in the shader (`sBedAt`): the coast's surveyed bed on its grid (Damian's reef, a 401 x 401 texture array: floor, surf, and each long train's C, S, K from `coastWavesOf`), the map's depth elsewhere on Damian, a shore's beach profile (Dean's) by the map's distance to dry land on Earth and the generated worlds (the mask as a texture, `sea.js shoreDistM` in GLSL, only within a few texels of land), a water world's 4 km. The depth cuts the waves as `openFactor` does (a 64-sample table in the block, `koOf`: the swell's trains the reef does not turn and the wind's grids), turns the coast's three long trains by its table (`sTrainsK`), colors the water by depth (`waterBody`: turquoise over a bright floor, navy deep; with the pattern of weed and rock), and lays the shore's **wash** (the lace where the water is under 2.6 m) and the reef's **surf** as `sea-draw.js wash()` and `coastSurf()` do. `node tools/gpu-parity.mjs coast` (`tools/gpu-parity-coast.mjs`, `dev/gpu-coast-parity.js`, `dev/gpu-coast-shots.js`; the pictures `docs/gpu-coast/`): an Earth lowland with rivers, a beach, Damian's reef and surf, the ocean station, at 1x and 2x, the card against the processor (the cheap check: where the water is the card's own the picture differs by what it adds) and then in the one GPU frame (post.frame, the card's effects on): **syncs `[]` and 0 readbacks for the Earth lowland and the beach at both scales and the reef at 1x**; the reef at 2x names `[worlds p4d (cpu)]` (one readback: Damian's own ball, a water world's, is a pass of its own: not this job's). **Before** (main at 3ea67fa, `docs/gpu-coast/before-after.txt`): none of these frames reached the card (the ground and the sea were the processor's, 0 KB sent; at 1x the processor's own ground 51, 31 and 72 ms and sea 15, 27 and 69 ms in the lowland, beach and reef); **after**: the ground and sea go to the card, 1.3 MB (lowland), 2.0 MB (beach) and 1.2 MB (reef) a frame (the static rings and the coast's table go once), the processor's own ground and sea passes gone from the frame. The card against the processor in the cheap check: the beach 99.0% of the pixels within 8 levels (the deep water, the shore's lace), the reef 85% within 8 and 96.6% within 24 (the turned swell's own texture, the sky's cloud edges the processor works in blocks), the lowland 85% within 8 and 92.5% within 24 (the rivers are water on the card, flat blue on the processor), the station unchanged (99.0%); coverage 0.00% in all. **A finding the first picture gave:** the shore's mask is a texture of bytes 0 and 1, which a normalized read sees as 1/255: tested against a half, every texel was dry land and the whole beach read as no depth (gray lace over the sea); the test (`tests/gpu-coast.test.mjs`) pins the threshold. The beach scene is a low sun (15 degrees), not a sunset: the search finds the nearest shore with the star between 5 and 16 degrees up. **The physics agrees:** the card's waves over the reef (the table and the depth's cut, in float64 as the shader sums them) against `sea.js seaSample`, which the flight, the moon pool and water racing read, are within 0.1 m rms over the reef (`tests/gpu-coast.test.mjs`; the processor's grids were never the contact's, and the open sea's waves without the floor are 1.3 times further off). **Left (jobs 2 and 3 of 3b, and the TODO's):** Blackwater's storm and its towers as models on the card's coast, shallows between two patches' seas and a cube's corner (up to four patches), the wind sea's FFT on the card, the grain's phase on the card, a water world's ball as the ground's own world, the sea's own sun share for the ships' shadows. Frame times, **SwiftShader only** (no real card was available): `docs/gpu-coast/frame-times.txt`.
  **Races on the card, stage 3b, job 2: up to four patches and the shallows across a seam** (`src/flight/gpu-sea.js`, `gpu-sea-glsl.js`, `gpu-sea-draw.js`; `tests/gpu-sea-patches.test.mjs`). The sea field is patched on a cubed sphere (sea-field.js, `anchorsAt`: one patch, two where two cells meet, three at a cube's corner, four where four cells' corners meet, their weights' squares summing to one). The card's near sea took two; it declined a cube's corner to the processor (`syncs [sea]`, one readback). **Now it takes every patch the sea field has** (`MAX_ANCHORS` 4): each patch's swell trains (moved onto the eye's plane in float64, phase reduced to a turn) and its two wind grids, summed by the same weights (the four corner weights over the coarsest grid's span, as `levelWaves` has them). **What I chose for the grids:** the texture array the card already used (a layer for each patch's each grid: 8 layers of 128 x 128 RGBA32F with mips, and R32F for the slopes' variance), not an atlas: the shader's loop over patches reads `layer = 2 k + c`; the block grew to 225 vec4 (3.6 KB, inside the 16 KB every WebGL2 card guarantees), 8 texture units are unchanged (the layers are in one array). A patch that is unused costs nothing (the loop stops at the count; the layers are written only for patches in the frame). **Cost:** each patch's grids are 0.44 MB a frame (the FFT is the processor's), so a corner sends 2.9 MB a frame against 2.0 MB for the station's two (`up KB`). **The floor across a seam:** the shallows' depth was already one function of the eye's plane (the map's texels through `F.T0, dfu, dfv`, the coast's grid on its anchor's plane), so no patch seam is in it; `gpu-sea.js floorAt` is its float64 twin and `tests/gpu-sea-patches.test.mjs` pins it against `sea.js bedAt` across a seam's walk (within 3%, no step). The two-patch seam with shallows was on the card in job 1 already (measured: `syncs []`, 0 readbacks before and after); the corner was the real gap. **One find:** at the *exact* cube corner `anchorsAt` is discontinuous (the face a tie falls on decides which patch has 0.82 and which 0.41), in the processor as much as on the card, and the corner weights' bilinear over a 1 km grid cannot follow a jump (0.12 m rms against `seaSample`); the scene's eye is 3 km off it, toward the side where the three weigh most, where the weights are smooth. **The physics agrees:** at 80 points 20, 80 and 250 m round the corner the card's height (the three patches summed in float64 as the shader does) is within 3.4 to 5.5 cm rms of `sea.js seaSample` (0.65 to 0.8 m rms of sea), four patches within 2.6 cm (0.7 m), the seam's two patches over shallows within 2.2 cm (0.29 m). **Scenes** (`node tools/gpu-parity.mjs coast`, group `coast`, 1x and 2x): `coastCorner` (Earth's open sea 20 m over a cube's corner, found by a search over the eight corners and the day: three patches), `coastSeam` (Earth's shallows off a shore inside a seam's blend band, the second patch's weight at least 0.2 (0.7 at the eye), 25 m over the water looking seaward; found by a search over the shores, then the hour of the day, as the beach was). **Before** (main at b17270d, 1x): the corner `syncs [sea]`, 1 readback, 362 KB, the processor's sea 123 ms; the seam on the card already. **After:** the corner `syncs []`, 0 readbacks (2x too), 2.9 MB a frame, the card 95.5% (1x) and 94.9% (2x) of the pixels within 8 levels of the processor's (99.9% within 24; coverage 0.00%); the seam `syncs []`, 0 readbacks, 2.0 MB, 73.9% within 8 and 93.3% within 24 (the shallows' water look is the card's own, the lace and the colors by depth; coverage 0.00%). SwiftShader only (no real card): the corner's frame is 820 ms, the seam's 726 ms, the processor's own sea 145 ms and 42 ms in Node (`docs/gpu-coast/frame-times-job2.txt`). Pictures `docs/gpu-coast/coastCorner.png`, `coastSeam.png` (processor left, card right; each alone `cpu-`/`gpu-`). The thin brown lines in the corner's water are in the processor's picture too (a feature of Earth's map there). The seam picture is rough: the only shores in a seam's band the search found stand under tall cliffs (the ground's own relief, the same in both pictures), the shallows are what is in view. **Left:** job 3 (Blackwater's storm and its towers), the wind sea's FFT on the card, the grain's phase on the card, a water world's ball as the ground's own world; and, rough: a coast anchor's grid is on its own anchor's plane only, so a reef at the edge of a cell, seen from the next cell, would lose its table (Damian's is well inside its cell).
  **Races on the card, stage 3b, job 3: Blackwater's storm** (`src/flight/gpu-storm.js` for the numbers, `gpu-sea.js` for the storm's patch, `gpu-sea-glsl.js` for the wind and `SEA_FS_STORM`, `gpu-sea-draw.js` for the two draws; `tests/gpu-storm.test.mjs`; `node tools/gpu-parity.mjs stormair stormsea stormnight`, pictures and times in `docs/gpu-sea/`). **What the processor draws:** Blackwater, the squall 42 km north of Damian 1020's reef, is a sea (its three swell trains and the 28 m/s spectrum its wind raises over a 70 km fetch, each weighed by `stormWeight`, sea-field.js per texel) and a cloud (the sheet's cover, and from under it the towers: `stormPixel` marches each ray through a column of billows from 560 m to 10.5 km); it draws no rain and no lightning. **What the card does now:** (1) *the storm's own sea in the near water*: `seaAnchors` gives Blackwater a patch of its own on the coast's anchor's plane (`AN.S`: the plane's point under the eye, 1 for the storm's patch, 2 where its reach is off the wind grids and only its trains are sent), its trains and its spectrum weighted per point in the shaders by `stormWG` (the processor's own weight, a smoothstep over its ellipse) on top of the corner weights; its trains past the grids too (`farWaves`); the patch counts against `MAX_ANCHORS` (4: past it the card declines, `canDrawSea` says why) and the card no longer declines to the processor where the storm's weight is on the near grids; the waves are the flight's own (`tests/gpu-storm.test.mjs` pins them against `sea.js seaSample` inside the storm). (2) *the wind where the storm is*: a pixel's wind goes from the open sea's toward 28 m/s by the storm's weight there (`gStorm`): whitecaps and the slope variance by the gale, the wind's streaks (spacing and width by U) and the spume torn off the crests (`foamG`), the wind's way turned toward the storm's. (3) *the towers, the rain and the bolt* (`SEA_FS_STORM`, **the card's only**: the processor draws neither rain nor lightning): one full-screen pass over the frame the sea and the sky left, two draws (`stats.gpuSea.storm`): the color blended onto the frame (the rain's veil, the tower the ray enters, the bolt), then the towers' depth alone where one hides what is behind it (past half opaque: the glare and the effects sit behind it). The march is `stormPixel`'s, kept (the same footprint, the same billowing tops from the storm's grid, the same light: dark body, white sunward tops, haze between), in geometric steps so the near rain and the far tower both get fine steps (about 75 a ray, only for rays that reach the storm's ellipse before the surface); the surface a ray stops at is what the frame holds there or the mean sea. The rain is shafts of curtains (a 360 m cell of noise, leaning with the wind and drifting) between the sea and the towers' base, integrated along the ray: the denser the longer the ray is in them, seen through the haze at their mean distance. **Lightning** (`gpu-storm.js lightningAt`) is a schedule that is a pure function of the mission clock (and the eye's place, so some strokes fall near it): a slot of 3.4 s, 70% with a stroke, a main stroke, two quick returns and an afterglow (`strokeShape`); the bolt is a jagged column from the base to the water, a cell wide at any render scale, the cloud is lit from inside by its distance to it, and the sea is washed by it (the swell's faces, the crests' glitter, the sky's mirror). Nothing in the pass has a picture size in it: it reads the eye's rays, so two eyes are two calls. **The pictures** (`docs/gpu-sea/`: `stormAir` 900 m up 19 km south of the squall's middle, `stormSea` 6 m over the water at its southern edge, `stormNight` with a stroke falling ahead of the eye; the processor's left, the card's right) and the parity bars (`dev/gpu-coast-parity.js`, kind `storm`): the sea's and the storm's passes drew, two patches or more, coverage and tiles loose (the card's storm look is its own), the night's stroke lights the card's picture where the processor has none, `syncs`/readbacks as the reef's. **What is weak:** the processor's towers are flat-based, hazy columns and the card's march keeps their shape (a flat ceiling at 560 m, a pale column where one tower stands in front of the sun); the haze at 10 km and more washes the day pictures to a murk, the storm is most itself near and at night; the rain is a veil without drops (no splashes on the water, no streaks near the eye); one bolt at a time, no forks; a frame in the storm still brings Damian's own ball back once (`worlds p4d (cpu)`, the water world's ball as the ground's own world: the TODO's item); the cumulus is still the sheet's cover only (a 3D cumulus is not built); **frame times** are SwiftShader's only (`docs/gpu-sea/frame-times-storm.txt`): a storm frame on the card takes 470 to 760 ms at 1x and 750 to 1,100 ms at 2x there against the processor's 100 to 160 ms (the reef without the storm, same harness: about 360 ms), so the storm costs a software card some 110 to 400 ms more, the two patches' extra trains and grids and the marches of the pass; a software card is the processor standing in for one, and on a real card the pass is a march of about 75 steps for the rays that reach the storm: not measured here.
  **Races on the card, stage 4b: the near world's ball** (`gpu-worlds.js canDraw`, `render-post.js worlds()`, `worldsSpan()`, `drawSteps()`, `groundAfter()`; `o.post.ball`, on unless false: the parity page's switch for the stage before). The ground's own world's sphere (`sphere(b, o, meshed)`: it sits at the lowest the ground goes, `R - 1.15 relief`, behind the mesh nearly everywhere) was the one world the card refused (`S.meshed`), so every race and low-flight frame had the processor shade it pixel by pixel, upload it, and, where something had gone to the card before it, bring the frame back for it (`syncs: [worlds p4m0 (cpu)]`). Now the worlds' own pass draws it: the ball in a run of its own (a star's speck before it no longer ends its run), its texture, four octaves of detail (the finer ones the processor adds show only where a pixel is under 92 m on the ball, and that is under the mesh), clouds, light, limb, night-side glow, the air's rim and halo, from view and projection numbers only (the picture's width, height and focal length and the camera's axes: no 320 or 180, one set per eye). The ground is then drawn over it by depth, the card's ground unchanged (`groundAfter`); where the ground is the processor's (the settings, a ring with water) the frame comes back once for it, named `ground`. A world with seas or rings stays the processor's, as does a card that fails or is lost (the same frame, byte for byte). `node tools/gpu-parity.mjs ball` (race at Mars, low flight at the terminator, 50 and 266 km up, the seam, Luna's surface, the storm on a moon of Mavis 1102; 1x and 2x): the card's frame is the card's frame with the processor's ball to the byte (100.000% equal), within 8 levels of the processor's 99.3 to 99.9%, the ball's own pixels 99.6 to 100%, the seam band 99.1 to 99.3%; `syncs` for the storm scene `[worlds p4m0 (cpu)]` -> `[]` (1 readback -> 0). **Honest finding:** the mesh covers the ball almost everywhere (at most 0.2% of the picture shows the ball, at the limb from 266 km; none at race height), so the saving is the processor's time shading it (5 to 20 ms a frame at 1x, 26 to 63 at 2x, as the processor spends it here) and the trip back, not new pixels. Not done: terrain relief at the limb (the ball is the lowest-ground sphere, as the processor's), water worlds' balls (their own pass), off-axis (asymmetric) eyes (the worlds' setup is a centered pinhole). Frame times, **SwiftShader only** (no real card): `docs/gpu-ball/frame-times.txt`. Pictures: `docs/gpu-ball/`. Tests: `tests/gpu-ball.test.mjs`.
  **Races on the card, stage 4: the effects** (`src/flight/gpu-fx.js`, `gpu-fx-glsl.js`, `gpu-fx-draw.js`, `gpu-clouds.js`; the ground's own light in `gpu-ground-glsl.js`, the racers' shadows and the belt haze in `src/render/gpu/post-gl.js`; the hooks in `render-post.js`;
  with `o.post.raceFx`, which the game sets from `gpuFxWanted`: RENDERER on GPU and a real card, `?gpufx=1` asking for it on a software one, for tests and pictures). **The user's direction: the effects are the card's only** (the game is GPU-first; the processor's frame stays as the
  legacy fallback and gets none of them), and with `raceFx` off, or no card, or a card lost under the frame, the frame is the processor's, byte for byte as before. All of it is in the one GPU frame, by the frame's shared depth, with **0 readbacks and `syncs: []`** in every race scene:
  - **The lamps' light pools on the ground, per pixel.** The racers' underglow and headlamp (`lamps()`: cone, range and how squarely the surface faces the lamp, `lighting.js`' GLSL twins) were worked out by the processor once a triangle (the vertex shader's corner), faceted on the 4 m
    ring. With the effects on the vertex shader leaves the lamps out and the fragment shader works them at every pixel (a second program of the same shader, `groundVS(true)` / `groundFS(true)`; the plain program is the stage before's, byte for byte). The sea's pools were the card's already (stage 2).
  - **Clouds' shadows on the ground** (`gpu-clouds.js`): the same cloud field the sky and the sea use (`sea-draw.js cloudAt`: the world's map, the cumulus, Blackwater's storm), read as the sea reads it for its own shadow (the sun's ray up to the sheet 2 km over the point, a footprint of at least 700 m: softened),
    but at a coarse grid of the picture's pixels (48 x 27 nodes, each node's ray met with the sphere under the eye: the relief is meters, a shadow tens of meters at the least), uploaded as a 49 x 28 byte texture and read by the ground's fragment shader by screen place, bilinear, on the star's part of
    the light only. The nodes' evaluations are worked out on the processor (about 1,400 a frame; no drawing, nothing read back): a GPU pass over the same nodes (the sea's own `nodes` program) would take them. Earth's ground is wet nearly everywhere (rivers: the card hands it back), so the scene is Venus
    under its deck; rocks and plants are not shaded yet.
  - **Dust, sprays, streaks and burns as particles in the world** (`FxList`): the speeder's cues (`speedcues.js`: the streaks of the air, the flecks of the ground, the wakes' lines, the dust and spray puffs) and the drives' burns and trails (`render.js plumes()`) are no longer projected and rasterized
    pixel by pixel on the processor and replayed from a blend list: each is a record in world space (eye-relative meters, 12 floats), the card projects it in the vertex shader from the camera's axes in uniforms (nothing is 320 x 180; a second eye is another set of uniforms) and adds its light where the
    frame's depth is no nearer (a disc an instanced quad with the processor's own falloff `1 - q`, whole levels `floor(c w)`; a line a GL line with its depth and weight running along it, cut at the near plane in the shader). The processor still keeps the particles' state (the trail's aging puffs, the
    racesession's cues): data, not drawing. `FxList.toBlend` is the processor's own projection and DDA, kept for the frame that must come back first and for the card lost under a frame. A long line is continuous on the card (the processor's steps stop at 80).
  - **The racers' shadows** on the ground, the track's ground and **the water**: any number of racers (the stage before took six), four casts to an RGBA mask (a channel each), one darkening pass a group, each cast darkening in turn as the processor does (`floor(c d)`); over the water the card drew the depth's
    tolerance is the water's, the edge is soft (the mask summed over 1.5 pixels a render scale each way, two box passes) and the strength the open sea's sunlit share (a constant, 28/255, as stage 2). Their casts' triangles are still projected on the processor (a few dozen a racer).
  - **The belt haze** (the old `belt haze` sync of every built raceway and ground circuit) is stage 5c's frame pass (`render.js beltHazeOf`, `post-gl.js beltHaze`): the one belt haze on the card, read by the race frames and the belt scenes alike, exact against the processor's loop (my `beltCheck` in the fx parity page runs it on a ramp of depths). A race's few dozen rocks are 1 to 3% of a belt's thousands: it is faint in a race.
  - **The water race's ball first**: with the sea on the card and the ground the processor's or none (open sea: the ground declines as a `coast`), the world's ball is drawn first too (`groundLate`), the card's sea goes into the frame after it by depth, and the old `world` sync is gone.
  **What was still bringing a race frame back** (`stats.gpuFrame.syncs`), before and after: built raceway, built night, ground circuit, ground race: `[belt haze]`, 1 readback, now `[]`, 0; the water race: `[world, shadows]`, 2 readbacks, now `[]`, 0; the tube: `[]` as before. **Still bringing a frame back** (not a race's): a world with seas where the card's sea declines (`sea`: Earth's plateau, shallows), a giant's air, the lights' spotlights, a neutron star's jets, creatures and specks.
  `node tools/gpu-parity.mjs fx` draws five scenes at 1x and 2x (`dev/gpu-fx-parity.js`: a ground circuit by day driven 1.2 s, a water race, a ground circuit at night under the racers' lamps, Venus under cloud, the built raceway) three ways (the processor; the card with the effects off; on) and, **the effects being the card's only,
  checks each on its own**: the frame with that one effect left out (`o.post.fxSkip`) against the full one, the pixels it changes (particles 5,000 to 5,900 and shadows 2,200 to 2,500 pixels at 1x, lamps 15,700, clouds 14,100, each four times that at 2x: nothing in them is the picture's size), the frame's trips (0 readbacks, no sync), plus
  a disc and a line behind a near wall and in front of a far one on a frame of known depth (lit on the far side only), the belt haze against the loop on a ramp of depths (exact), the cheap parity (the card's frame with the effects off against the processor's: 98.9 to 99.9% within 8 levels, the water race 75% as the sea's own tolerance), the card lost under a frame and between frames (the processor's
  bytes), and the gate. Pictures, the processor's on the left and the card's on the right: `docs/gpu-fx/`. **Frame times** (`node tools/gpu-fx-frame-times.mjs`, `docs/gpu-fx/frame-times-game.txt`, and `--fx-times` of the parity tool, `docs/gpu-fx/frame-times.txt`): **SwiftShader only, a software card (the processor standing in for one): no real card was
  available, so these say what the path sends and that it works in the game, not what a card would take.** A race frame sends 30 to 120 KB of particles and brings nothing back. Tests: `tests/gpu-fx.test.mjs`. **Not here**: the cockpit (the orb's new cockpit is another agent's: its drawing is an opaque layer of the processor's raster, `cockpit.js` models with screens; it would take the cockpit's meshes as a `gpu-models` instance set
  plus its screens as dynamic textures) and glass and materials; what is left on the processor in a race frame is listed in `docs/TODO.md`.
  **The GPU-everything audit** (`node tools/gpu-audit.mjs [--all] [--realgpu]`, `docs/gpu-everything/README.md`): the real game visits its main views (on foot, the concourse, flight, the helm's bridge, both maps, the Beetle's cab, the station inside) and counts, frame by frame, every readPixels and readback of the picture; any one fails the run. The Beetle's aft camera is drawn by the card into its own texture (`src/flight/card-feed.js`), and at the helm the walk's interior is laid over the view inside the card's frame so the picture's effects run on the card.
  **The float frame** (`docs/float-frame/README.md`): where the card can, the one GPU frame below holds its color as RGBA16F, so lights brighter than white reach bloom and the tone curve; the picture goes back to bytes once, at the end, before anti-aliasing, the palette and dither. Card only.
  **Color grading and auto exposure** (`docs/color-grade/README.md`, GRAPHICS rows COLOR GRADING and AUTO EXPOSURE): one grade pass before the palette, its grades as data per place and mood (deep space, inside the ice giant and Mavis 1102, sunset, the night side, under water, each interior on foot, the jump, a combat alert), blended and eased; the eye meters every pixel down a chain to 1 x 1 on the card and adapts to the light with a key per place (a dim hangar to sunlight dazzles, then settles). Card only, nothing read back.

  **The one GPU frame** (stage 5a; `src/render/gpu/frame.js`, `compose-gl.js`, the drawers' `F.begin`/`commit`, `src/flight/render-post.js`;
  with `o.post.frame`, which the game sets with RENDERER on GPU and a real card, a software one keeping the frame on the processor, `?gpuframe=1`
  asking for it anyway; a pass asks `gl.getError()` only for its first draws after it is made or changed, `?glcheck=1` asks every time, and the film look reads the frame's own texture where nothing was drawn over it, `card-picture.js`): every pass of the card (the worlds, the giants, their rings, the water worlds, the black hole, all the models)
  draws into ONE frame, the picture's color and depth as the card holds them, in the order the processor would have drawn them, and nothing
  comes back. Taken from the raster's size, never 320 by 180; two slots (a color texture and a depth texture each) and one hardware depth
  buffer for the models' own sorting. A pass reads the newest slot and writes the other, then commits (a ping-pong; the whole picture is
  carried along, so passes over different boxes chain). `upload` sends the raster up only if the processor drew since (the sky, once),
  `toCpu` brings the card's pixels back only where the processor must draw on them (counted: uploads, readbacks, passes, and captures
  apart, a readback somebody asked for: `frame.capture()`, which the parity page and screenshots use). **One depth encoding for every pass:**
  the raster's depth is a float32 (1/z, 0 infinitely far); the frame holds it as an `R32F` texture where the card renders to float textures
  (`EXT_color_buffer_float`: every desktop card), else as its four bytes in an RGBA8 texture (`uintBitsToFloat` / `floatBitsToUint`: the same
  float, bit for bit). Both are exact (a depth is never rounded), so the choice is only what the card can render to; the float one is the
  default because it needs no unpacking in six shaders and uploads the raster's `Float32Array` as it lies; `?gpuz=bytes` forces the other
  (`--z bytes` in the parity tool; both give the same numbers). The shaders say `zDecode(texel)` / `zEncode(z)` and the drawers splice
  the one snippet in (`frame.js zGlsl`), so no pass knows which. **What the processor still draws** goes into a layer of its own and is laid
  into the frame on the card once, by depth: *opaque* drawers (the creatures' far points of light, the cockpit, the rocks, a station the card
  did not take, a ship bent by a black hole's lens) draw into a second Raster in the same view, and the card lays it in pixel by pixel where
  it is nearer than the frame's depth (a z-buffer is the same whatever the order, so that is exactly what drawing them in would leave); the
  drawers that *blend* (the orbit lines and gravity wells, thrusters' glow, laser beams, dust) record each blend instead (`BlendList`: a point
  or a disc, its depth, a lerp or a whole-level add, in order) and the card replays the list in a draw (points and instanced discs), the
  depth test in the shader and the blend in the card's own blender, so each of a pixel's blends is right by its own depth; the same list
  replays on the processor's raster, with the processor's own arithmetic, when the frame must come back first. **The frame's end is the
  card's** (`gpuTail`): the layers, the camera's shake, the 2D overlays (the star's glare, which the card shows only where nothing nearer
  stands at the star's pixel, explosions, flashes, the tints), the **palette and dither** (`post.js quantTables`, the processor's own
  tables uploaded as textures, so the arithmetic is the same: **byte for byte**, 21 palette and dither pairs over a picture of every shade,
  0 bytes differ), and the picture put on the page's canvas by one `drawImage` of the card's canvas (the film look, the upscaling and the HUD
  are canvas operations after it, as before: no readback anywhere).
  **The effects on the card** (stage 5b; `src/render/gpu/post-gl.js`, `src/render/picture-fx.js`, the frame's end in `render-post.js`): the haze, light
  shafts, ambient occlusion, depth of field, bloom, FXAA, sharpening, SSAA's average, night vision, the ships' shadows near ground, gravity drive streaks and
  the motion blur's trail are passes of the same frame, so HIGH and ULTRA (and every effect picked by itself) need **no readback**, where stage 5a read the
  frame back once or twice for the haze, shafts and depth of field and the app read the picture back for the rest. Each follows its `post.js` pass line by
  line (the same blocks, thresholds, curves and integer luma; the same options, from one place: `picture-fx.js` for bloom, FXAA and sharpening, the
  renderer's `hazeOf`, `shaftsOf`, `dofOf` for the depth ones, which the processor's `post()` now takes its own from too). Where the processor works on a small
  copy of the picture (bloom, depth of field, light shafts, occlusion) the card does: a float texture a block of `max(2, round(k * render scale))` pixels to a
  texel, gathered, blurred along x then y, and read back up between its four nearest texels in the processor's arithmetic; every size comes from the render scale
  and the frame, never from 320 by 180 (a 1920 x 1080 frame at scale 6 takes 24-pixel blocks and an 80 x 45 copy). **The world-depth snapshot**: when the worlds are
  drawn (`lensFor`) the frame's depth is copied on the card (one blit; nothing read back); the haze and the depth of field leave alone the pixels whose depth still
  equals it, exactly as the processor's `D[k] === Z[k]` mask does. **At the frame's end** (`gpuTail`): the layers, the haze, shafts and depth of field (and
  occlusion where asked), night vision, the shake, the overlays (the gravity drive streaks each on a canvas of its own with a test of the frame's depth at the head
  pixel), then the app's picture effects (`frameState.fx`, set by `app.js`, handed through the flight view's options): SSAA's downsample into a second frame of the
  render scale's size (an area average, truncated to a level as the browser's own is; exact against `drawImage` at 2:1, 4:2 and 3:1.5), bloom, FXAA, sharpening,
  the motion blur, and **the palette and dither last, exact, on the card even with bloom, FXAA and sharpening on**; the app is told what was done
  (`frameState.fxDone`) and leaves those passes out. **The film look's** fringes (each channel scaled a little off the others), grain and dark corners are one
  shader (`filmLook`) from the finished picture (sent up once, not read back) onto the card's canvas at film.js's own size, and the page's canvas takes it by one
  `drawImage` (its upscaling filter as before); the menu's scan lines and flicker stay canvas operations. Needs float render targets (`EXT_color_buffer_float`):
  without them, a software card, or a shader that will not build, the processor does all of it as before. **Drawing straight to the visible canvas** was left
  at the single `drawImage`: the page's canvas holds a 2D context that the held picture, the fade, the frames-a-second text, the HUD layer, the menu's look and the
  screenshots all draw into, a canvas cannot hold both kinds of context and a WebGL texture cannot cross to another context, so presenting from WebGL would
  mean a stack of canvases with the HUD above, and every one of those users moved (and `capture()` kept for the parity page); one copy of a picture on the
  card's own memory is not what a frame waits for. **The flight frame's leftovers on the card** (stage 5c; `src/render/gpu/leftovers-glsl.js`, `post-gl.js`, `compose-gl.js`, `render-post.js`;
  `tests/gpu-leftovers.test.mjs`; `node tools/gpu-parity.mjs leftovers`; pictures, the processor's left and the card's right, `docs/gpu-leftovers/`): **a belt's haze** (the dust among the rocks glowing toward
  the star), **the lights' spotlights** (a pass a light, each reading the frame's depth and adding to what the last left) and **a neutron star's jets** (the 2 x 46 clouds in the processor's order, the
  glow and the hard point, in one pass reading the clouds from a small float texture) are passes of the frame, line by line the processor's drawers (whose numbers now come from `beltHazeOf`, `spotOf`
  and `neutronOf`, one source for both; the processor's loops are byte for byte as they were, held by reference copies in the test); **specks, creatures' dots and the glow of one that shines** are
  recorded in the blend list (the card tests the depth), a creature's shape goes to the opaque layer, and one partly out of the haze (a render scale of 3 or more: its shape is four pixels across
  before it is fully in) into a *faded* layer whose alpha byte is the share that shows, laid over by depth with the frame's depth left as it was; and **up to 12 ships in gravitational cruise** (was 4) end
  on the card. Each is gated by the frame having the post passes, `o.post.leftovers` (not false) and its own program having built (a failed shader turns off only these; `post.leftovers: false` is stage 5b's
  frame, which the parity page uses for the before), and falls back to the processor's loop with the frame brought back once. On a software card at scales 1 and 2 each leftover's frame is within 1
  level of stage 5b's everywhere (100% within 2) and the syncs, readbacks and readPixels of the scenes it was in go to zero (`docs/DONE.md`, the GPU roadmap entry, stage 5c, has the table). What is left on the processor (each brings the frame back once, `stats.gpuFrame.syncs` says which):
  a ground the card cannot draw (water in a ring: stage 3) and the effects of a
  walking view's interior (on foot the ambient occlusion and fog run on the interior's own raster, and the picture's effects on a read back canvas: the card
  has the passes, `X.ao`, and the interior is the processor's, stage 7). (The cockpit's struts, the visor and the rover's cab are inside the frame since stage 5g, below.)
  **The last processor-drawn parts of the flight frame** (stage 5g; `src/flight/gpu-last.js` (the plan), `gpu-last-glsl.js`, `gpu-last-draw.js`, the overlay list's new records in `gpu-overlays*.js`, `gpu-models*.js` (herd mode, a cockpit's
  depth range), `cab-art.js`, the hooks in `render.js`, `render-post.js` and `src/ui/pilot.js`; `tests/gpu-last.test.mjs`; `node tools/gpu-parity.mjs last`; pictures, the processor's, the frame before's and the card's side
  by side, `docs/gpu-last/`). Each is gated (`o.post.last` not false; `o.post.lastOff` names parts left to the processor) with the processor's own drawer as the fallback, and nothing is read back.
  **Explosions**: a ship blowing up is records in the world in the overlay list (glows added or, for the cooled smoke, laid over; one-pixel sparks for the shockwave ring and the embers; segments for the fragments' trails),
  blended by the overlay pass: no canvas. Radii are in reference pixels, so the same picture comes at any render scale (the processor's boom doubles its radii at 2x: glowS of a radius already in render pixels, a bug left as it is).
  **A streak bent by a black hole's lens** is a pass of its own over the frame with the lens turned round (each pixel shows the source `sd - L^2/sd` along its direction: the bright image outside L, the faint 0.45 one between the
  shadow and L, nothing past the reach), the same streak function as the straight one, not depth tested as the processor's was. **Specks and far points** (a glint, a creature's dot under four pixels, a rock too far to be a shape,
  a far ship, a far station and its blinking beacon) and **a glowing creature's smudge** are a `PointList` of places in the world; the card projects each and tests it against the frame's depth, a point of light taking the
  pixel and the depth as the processor's opaque layer did, a mix blending, a smudge adding `s (1 - q)^2` over a disc whose radius is the processor's own, from the creature's size seen from the view. **Herds**
  are noted by `detail()` (the herd's ground point and frame, the camera's axes in the ground's frame) and drawn as instances of twelve-face beast meshes in the models' pass (mode `herd`: the hide in the instance's tint, a face
  lit by `0.12 + 0.95 |n . L|`, nine meshes for the legs' swing steps); where the pass is not sent or fails they are drawn late by the processor. **A shipyard ship's cockpit** is three meshes (plain, a built hull's textured plates, other plates) baked
  once, drawn by the models' pass as instances whose frame is the ship's and whose eye is the seat's, each polygon turned to the eye in the shader (`F_TWO`), a strut's far face culled, a glow and a screen their own light, the light the
  processor's `0.24 + 0.85 max(0, n . L) + lamp` as `amb + (1 - amb) sun lam`, in a depth range of its own (above every model of the world, its frame depth in front of any: the haze, the air and the depth of field leave it alone). The
  racer's, the orb's and the saucer's cockpit views were already models of that pass with their screens as live textures sent when they change (`tests/cockpit-view.test.mjs`); the `last` group checks them for syncs and readbacks
  (none). **The cab** (the helmet's visor, a skiff's struts and dash, the rover's cab with its aft camera and wave scanner): the game's own 2D drawing functions run on a recorder (`RecCtx`), whose polygons are ear clipped
  into triangles in the angles of the reference picture (scaled by the view's focal length: at the reference lens a canvas pixel exactly), laid inside the frame by the card with their depth, the aft camera's small canvas an uploaded
  texture, so bloom, FXAA and the palette see them (`pilot.js` draws them on the canvas after the frame only where the card did not). Still the processor's: a lens-bent *model*, points in a giant's air (the air fogs
  each by one ray: `airDots`, `airGlows`), the far worlds' own specks (the worlds' pass), a cockpit when a black hole's lens keeps the models on the processor.
  **A giant's air and its lightning on the card** (stage 5d; `src/flight/gpu-air.js` (what the card is handed), `gpu-air-glsl.js` (the shaders), `gpu-air-draw.js` (the WebGL2 calls),
  `haze.js` `GiantAir.prepare`, `render-post.js`; `tests/gpu-giantair.test.mjs`; `node tools/gpu-parity.mjs giantair`; pictures, the processor's left and the card's right, `docs/gpu-giantair/`):
  any frame in a giant's air (Mavis 1102 from 600 km down to the deck and under it, aerostat, ships, creatures and storm included) stays on the card, `stats.gpuFrame.syncs` empty and no
  readback. **The volume march** is haze.js's own volume ported to the card, the same layers, noise, winds, light and step rules (a layer a draw: each ray, one a block of pixels as the
  processor has them, takes its n-th step, the whole grid at once, the steps it took copied on the card into array textures, 49 draws and 147 copies a frame), so a pixel's own depth
  asks the steps of its four rays and the air before a ship or a creature is *that* air, exact within the step as the processor's `along` is; **one pass over the whole frame** reads its depth,
  lays the air over what is drawn (the sky and the worlds beyond seen through all of it, a thick cloud given its half-hidden depth for what is drawn after, the painted sphere crossfaded
  with the air in the 180 km under 600 km). Everything it reads is handed over small: the layers' tables by height, the noise's table, the frame's few dozen vec4s (the camera's axes in the
  giant's own, the focal length and the center: a second eye is another call, nothing in the shaders knows the picture's size) and the slow settings on their coarse grid (`propsAt`: where
  a ray meets the deck, the painting's color there, the cover, the winds, the storm), which the processor works out from the painting's own field (a few hundred points, no readback; it
  is `GiantAir.prepare`, `march`'s first half, which also leaves the eye's own place for the craft's light). **The lightning** is the bolts' segments as instanced quads over the frame
  (blended, the depth target left alone), each dimmed by the cloud between it and you from the same steps (a bolt deep in the deck a glow) and hidden behind what is drawn within 2 km that
  is not the air itself; its line is a soft, anti-aliased one, a pixel wide at the processor's 320 and growing at half the picture's rate. The flash that lights the cloud from inside is in the march
  (as the processor has it: `flash` in the air's light near the eye). **The light on ships and creatures**: a ship is fogged per pixel by the air before it (the pass above); its own light
  from the air (the star's straight light through the column overhead, the light scattered round in the cloud) is `GiantAir.lightAt` at the hull's middle, one sample a model worked out
  on the processor from the same tables and handed to the models' pass as its sun, ambient and top light (that is still the processor's, and the card's for what is not lit plainly; on the card the plainly
  lit faces take their light per pixel since stage 5f, below). What the processor asks of the air after (the star's glare and a flash seen through it, a creature's glow, the specks) is answered by one ray
  marched on its own through that pixel (`airProbe`, about 40 samples a ray: no frame needed) and laid in as blends after the air; the specks and glows are recorded in the blend list, the
  creatures' shapes in the opaque layer, both fogged by depth. A ringed giant's rings, seen alone through its air, are the card's ring pass over the frame (`gpu-rings.js`, it reads the frame's
  depth as over a ball); the painted sphere high up is the giant's pass as before. Gated by the one GPU frame's own gate (`o.post.gpu`, `frame`) and the drawer having built (a card
  with fewer than 6 draw buffers or 49 array layers, or no float targets, has none); `o.post.air: false` is stage 5c's frame (the parity page's before); a card trouble in the march
  or the pass has the processor march and lay the air the same frame (the frame brought back once). On a software card (SwiftShader), scenes at 1x and 2x: the card's frame is the
  processor's within 2 levels over 94.6 to 100% of the picture, within 8 over 97.5 to 100% and within 24 over 98.1 to 100% (the rest the lightning's own softer line and the models' light at
  a hull's edge), the mean color within 1.4 levels; the syncs and readbacks of every scene go to none (`docs/DONE.md`, the GPU roadmap entry, stage 5d, has the table). The frame times in that table are SwiftShader's
  (a processor standing in for a card): they say where the work is, not what a card takes (49 small draws and a pass; a card's number is still to be taken). Still the processor's in
  the air: a giant with rings the card's ring pass cannot hold (more than 32 bands), and (on the processor's own path) `lightAt` per model.
  **The air's light on ships and creatures, per pixel** (stage 5f; `gpu-air-glsl.js` `AIR_LIGHT`, `gpu-air.js` `AIRLIGHT` `boltLights` `eyeSettings` `packAirLight`, `gpu-models-glsl.js`, `gpu-models-draw.js`,
  `render-post.js` `airLightOf`; `tests/gpu-airlight.test.mjs`; `node tools/gpu-parity.mjs giantair airHull`; before and after on the card, `docs/gpu-airlight/`): in a giant's air the models' fragment shader
  works out, for each pixel of a plainly lit face (a hull's, a creature's, a plate: not the glass, the lamps, the windows or a lit nozzle, which keep the instance's one sample), the air's light at the
  surface point the pixel is (its place from the camera's axes in the frame block, its depth from the frame: one place for each eye, no picture size anywhere). **One source:** the point of the air is
  the march's own `sampleAt` (the layers, noise, winds and tables of `gpu-air-glsl.js`, the same text in both shaders; the tables are the ones the march left on the card, bound and not sent again, the
  eye's place in the air the 24 floats of `GiantAir.lightAt`'s own settings). **The sun through the cloud above the point:** `AIRLIGHT.sunSteps` (4) points taken up the star's way over `AIRLIGHT.reach` (6 km
  of the air's scale), each a point of the air and its thickness added, and past them the tables' own column from where they end (what the march's light has for a point's overhead), so a lump over this
  part of a hull and not that one shows, and a hull under a thick part is shadowed; with the pixel's own point and the column that is six points of the air a pixel, and the cost a named constant. **The ambient glow:** the air's
  scattered light at the point itself and what the steps up the star's way scatter, as much as there is cloud there, into the processor's own ambient and top light (the top brighter by the pixel's own up).
  **The lightning:** each bolt's channel is a segment in the camera's axes (`boltLights`: its box on the picture's long axis, at its distance along each pixel's way; the flash the processor
  lights the cloud with is its strength), the light on a pixel falling off with its distance from the segment (`exp(-d / 5 km)`, as the cloud's own does from the eye) on the same scale as the cloud's glow, a little
  more on the faces toward it; sheet lightning (no channel) is the eye's, as before. The processor lights every hull by the flash at the eye, whatever the bolt's distance; the card by the bolt's place.
  Gate: the frame's air on the card (`airCard`) and `o.post.airLight` not false (the parity page's before); else the instances carry the processor's one sample and the shader keeps its own color. The
  processor's path is untouched. On a software card (SwiftShader), `airHull` (a courser in the deck's top): the top third of the hull is 12% brighter than the one sample has it and the bottom
  0.5%, 5.8% of the picture changes (up to 12 levels); a hull deep in thick cloud is lit as before (the processor's ambient saturates at 0.6, so a cloud lit that brightly is even all over a hull, the top light the
  only unevenness: the per-pixel light is level with the one sample there, 1.009 +- 0.009); a bolt struck beside a hull saturates the same way (level), farther off the light falls (the hull's gain from the flash,
  29.6 levels at 0.25 to 4 km, 27.0 at 8 km, 23.0 at 12 km, where the one sample's is 30.9 at any); the aerostat in a storm (`airFlash`) is 20 levels brighter on average than the one sample has it, the half toward
  the bolt 23 and the other 17, by a bolt as near as it is (the processor lights a hull by the flash at the eye, through the air at the hull's middle; the card by the bolt's own place). Zero readbacks, `syncs` empty and the frame ending on the card
  in every scene. Frame times (SwiftShader only, a processor standing in for a card, medians of two on a shared machine, so noisy: they say where the work is): the frame is dearer than stage 5e's by 0 to 35 ms at 1x
  and 25 to 63 ms at 2x in the scenes with a hull of 2,000 to 40,000 pixels (about 1 to 2 microseconds a hull pixel there); a real card's number is still to be taken, and `AIRLIGHT.sunSteps` is the knob.
  Left: the glass, lamps and windows keep the one sample; the light is flat to a face in direction (the faces are flat shaded, as everywhere) and per pixel in the air only; the points are sampled in float32 (a hull's
  pixels at 60,000 km from the giant's middle are 8 m apart in height: a fine hull is smooth, not noisy, as the air is); a hull over the air's top takes no sample at all.
  **The overlays on the card** (stage 5e; `src/flight/gpu-overlays.js` (the plan: streaks, glows, tints as world records), `gpu-overlays-glsl.js`, `gpu-overlays-draw.js`, the particle list's new kinds in
  `gpu-fx.js` / `gpu-fx-glsl.js` / `gpu-fx-draw.js`, the creatures in `gpu-models*.js`; `tests/gpu-overlays.test.mjs`; `node tools/gpu-parity.mjs overlays`; pictures, the processor's, the frame before's and
  the card's side by side, `docs/gpu-overlays/`): what the processor still drew into the layers is now records in the world that the card projects from the camera's axes in uniforms, so nothing is 320 x 180
  and a second eye is another set of uniforms. **Streaks**: a ship in gravitational cruise is one 48-byte record (head, a point behind it, how fast, how near); one instanced quad draws the head's glow and the tail
  (white fading to blue, flecks), tested against the frame's depth at every pixel (no canvas a ship, none the picture's size; a streak bent by a black hole's lens stays a canvas). **Creatures' shapes**
  are instances of the models' pass (`faunaMesh`, lit by the instance's own light, a giant's air's per-model light included); one coming out of the haze is the instance's fade, drawn after the rest
  and mixed in by its share with the frame's depth left alone; a dot under four pixels, a creature's own glow and a speck stay recorded blends. **Lamp halos** are a disc kind of the particle list
  (a floor and ceiling in render-scale pixels, the falloff `0.7 (1 - q)^2 / (1 + 3 q)`). **Orbit lines and wells** are rings (a centre and two vectors: the card makes the segments), **beams, tracers and
  dust** world segments (mixed in or added), the **thrusters' glow** the same discs as before (now in every GPU frame, not only a race's); the **star's glare, flashes and a charging drive's glow** are
  glows in the world (the glare tested against the frame's depth at the star's pixel), the **tints** (a star skimmed, gravity drive, a jump's flash) one pass over the frame from their numbers.
  (The explosions and a lens-bent streak went to the card in stage 5g, above.) Gate: the one GPU frame, `o.post.overlays` / `o.post.creatures` not false, the particle and overlay drawers built (float targets);
  otherwise the same drawers record blends and canvases as before. SwiftShader, 1x and 2x, ten scenes: syncs and readbacks none before and after; KB sent to the card a frame, 3,053 -> 779 (nine
  streaks at 1x; 11,384 -> 2,239 at 2x), 1,162 -> 727 (glare), 812 -> 474 (orbits), 1,095 -> 779 (beams), 693 -> 634 (creatures), about the same for halos (1,116 -> 1,163: a halo's 48 bytes against
  its few pixels); the processor's own ms in the layers and overlays 12.9 -> 0.8 (streaks), 5.5 -> 0.5 (orbits), 3.3 -> 2.5 (glare), 2.1 -> 0.5 (creatures). The card's frame is within 8 levels of the
  processor's over 97 to 99.9% of the picture (the glare scene 89 to 93%: the processor's tint canvas loses the edge bands' color to its 8-bit alpha). Frame times are SwiftShader's only (a processor
  standing in for a card): they say where the work is, not what a card takes.
  Nothing falls over: a lost card has the frame drawn again on the processor (the same pixels as SOFTWARE's), a shader that will not build
  leaves the passes reading their boxes back as they did, and a software card keeps the frame on the processor. `node tools/gpu-parity.mjs
  frame` draws six cases (a station approach, Saturn with its rings, Earth from orbit, a feeding black hole, the hangar, a dogfight) three ways
  at render scales 1 and 2 with the effects off, on (haze, shafts, depth of field, palette), high (with bloom, FXAA and sharpening) and ultra (SSAA 2x in place of
  FXAA), counts the trips before (5a's way) and after, runs each effect's pass alone against `post.js` on the same picture (haze, shafts, depth of field, occlusion,
  bloom low and high, FXAA, sharpening, night vision: all within 1 to 4 levels, most exact), the ships' shadows, the SSAA average, the motion blur, the film
  look and the world-depth snapshot (`--frame-shots DIR`: `docs/gpu-frame/`, device scale 1 and 3, `*_high_*` with HIGH's effects on).
  Tests: `tests/gpu-frame.test.mjs`, `tests/gpu-post.test.mjs`.
  **GPU roadmap**: 1. giants (running); 2. rings (done); 3. seas, clouds and air (3a, from orbit, done; 3b, the near surface: the near sea and the near ground are done as races stages 2 and 3 below); 4. models (this: 4a, the ships, stations,
  rocks and the rover in one pass; 4b: shadows, the cockpit, the creatures, the specks and the interiors' meshes);
  5. post effects and a GPU-resident final frame, removing all readbacks (**5a and 5b are done**: the one GPU frame above, the processor's layers laid
  in by depth, the palette and dither and the presenting on the card; the haze, light shafts, ambient occlusion, depth of field,
  sharpening, bloom, FXAA, SSAA, motion blur and the film look as passes of it, 0 readbacks a frame at HIGH and ULTRA; the visible canvas is still drawn to by one `drawImage`, see above); 6. close range (giant air, ground, sea);
  7. interiors; **races on the GPU** (stage 1, the track's geometry as static data, stage 2, the near sea, and stage 3, the near ground with its rocks and plants as instances, are done: above; stage 4, the effects, is done too: above). **The intent is a game that offers higher output resolutions, up to 1080p, once the whole frame is on the card,
  so everything here is resolution-independent**: the picture's width, height and focal length come from the renderer (render
  scales 1x, 1.5x, 2x today) and go to the shaders as uniforms, no pass knows 320 by 180, textures are sampled by the texel
  by default (the retro look) with a switch for filtered sampling, and no pass relies on a trick that only works at that size.
- **Not in a browser** (the screen's last row says so): DLSS, XeSS and FSR 2 and later need the graphics card
  maker's own libraries and a GPU pipeline feeding them motion vectors; there's no hardware ray tracing in a browser
  (WebGL2 and WebGPU have none); real-time global illumination is far more than the processor can draw in a frame; and
  a browser always syncs to the screen and picks its refresh rate itself, so there's no VSync off and no choice of
  refresh rate, only the cap above.
  **The soft cap** (the user's call): the cloud's glow on a hull is as before up to `AIRLIGHT.difKnee` (0.4), then bends softly toward `difCap` (0.9) instead of stopping hard at 0.6, and the ambient floor takes `ambShare` (0.35) of it instead of 0.6, so a hull deep in bright cloud still shows its sun side, top light and a flash (on `airHull` the hull's spread against the one sample went to sd 0.15, p10 0.64 to p90 1.00; the hull is darker on average, mean 0.73 of the one sample). Tests: `tests/gpu-airlight-soft.test.mjs`.

What each preset costs, in milliseconds a frame (headless Chromium at 1280×720 on a 4-core machine; its graphics
card is software too, so the canvas work is slower there than on a real one, while the drawing itself is the same
JavaScript):

| | LOW | MEDIUM | HIGH | ULTRA |
|---|---|---|---|---|
| Docked at a station (walking aboard) | 16.5 | 30 | 45 | 144 |
| In gravitational cruise (at the helm) | 14 | 17.5 | 33 | 77.5 |
| Low over a world (at the helm) | 21.5 | 29.5 | 54 | 134 |

(Each the median of three, after a warm-up; on the shared machine runs differ by up to a fifth. The 3D drawing grows
with its pixels; ULTRA now draws at 2x with SSAA, 1280×720 averaged down to an exact half, so it costs less than
the table's figure, measured at 3x. No scale goes finer than the screen has pixels for. To get as sharp a picture as
the machine keeps up with, pick a preset and then set RENDER SCALE to AUTO; the preset then reads CUSTOM.)

### Flying it yourself

Walk up to the helm on the bridge and press `E` to take it. Or go down to the
flyer bay and board the skiff, or, once the ship is down on a world, to the
rover bay and take the rover out (or send it out from the helm: below). The flight starts where the ship really is
in its system at that moment, and the system is there at its real scale: the
star and every planet and moon are spheres of their true size at their true
distance, moving along their orbits and turning on their axes, textured fixed
to their own surfaces. Gravity drive feels nothing like normal space. The drive
charges, then you are always moving. How fast you can go depends on how deep
you are in a gravity well, the speed builds and falls away exponentially, and
the ship turns like a liner. Gravity drive slows as you near the station, and
within 25 km (under 12 km/s) the HUD shows SAFE DROP: drop out (`J`) there and
you stay at that distance, facing the station (never inside its structure:
come in closer and the drive drops you just outside it). The station is an eight-sided drum turning on its axis,
and its slot turns with it: roll to match it, fly the tunnel, and set down on
the pad you were given in the lit hangar you could see through the slot. It is
textured in pixel art, inside and out: hull plating with seams, vents, hatches
and warning bands, hazard stripes round the slot, a ribbed tunnel with guide
lights, and in the hangar deck plates with scuffs and stains, tall wall panels
with lit control windows, and a grated ceiling.

The station is a **cube 1800 m on a side** (its length equals its width), its four long edges
chamfered into a regular octagon (apothem 900 m, a side of 745.6 m), then every rim edge chamfered
back half its own span, 372.8 m, into both faces: the end plates are octagons of apothem 527 m with
the slot (200×54 m) in the front one, at x = +900 on the axis, the tunnel 150 m long. That chamfered
cube is the collision solid (`hullDepth`, `inDrum`, `stationClear` in `src/flight/world3d.js`;
`src/flight/drumshape.js` has its 26 faces): the rim corners are not hull, the plate round the slot is.

The hangar has the drum's own octagonal shape round the axis (apothem 330 m), now 1510 m long (x from
-760 to the tunnel's end at 750), its eight faces all floors. The pads are rectangles in three sizes at
**3:4 across to along** (the width grew, the length did not): small (40×30 m), medium (80×60 m) and large
(170×127.5 m). Each face has one large pad deepest in (x = -620), two medium (-420, -250) and two small
nearest the tunnel (-90, 60), 40 in all, with 60 to 150 m between neighbors and 20 m or more of clear
wall either side, and 670 m of open air in front of them for the way in. Nothing stands over a pad: the
hangar's ribs and gantry arches are in the gaps between the pads, and a test holds the built hangar to it.
Every ship has a size class from its hull: the Linnet and the Latchwing are
small, the Kestrel and Courser medium, the survey ship large (the shipyard
shows each ship's).

**Every pad is a lift.** In the 570 m thick wall between the hangar and the outer hull, under each pad, is a bay
sized for the pad's class (36, 48 and 66 m deep), closed by a hatch. Set down on your pad and it takes you
down: the hatch opens, the platform carries the ship down its shaft with the hazard lights flashing,
the hatch shuts above it, about 11 s in all; then the docked menu opens with the bay round you (the
cockpit's view, or the chase camera kept inside the room). Launching plays it backward: the hatch opens, the pad rises,
the ship is released and flies out. Press the launch button again while it moves to skip it (or switch it off
for good: `profile.padLift = false`). Collisions are off while it runs; a game saved docked loads you in the bay;
the pad board's ships take their pads' lifts too (down five seconds after touching down, up before leaving), and
a pad whose ship is below has nothing on it to hit (`src/flight/bays.js`; its models are the Blender bays,
`drum-bay-s|m|l`).

**The lights** (from the landmarks, `src/flight/drumlamps.js`): the slot's green (+Y) and red (-Y) lamps trading,
the tunnel's run lights, twelve approach rings every 250 m out to 3 km (green +Y, red -Y, white-blue above and
below, a bright one running in), the beacons on the mast tips, the pad lights (45 % steady, flashing on the pad you
are cleared to, and while its lift is moving), the hangar's wall rings, and, new, guidance lanes of small cyan
lamps either side of each face's pads running in from the tunnel. Each pad's status post (green free,
amber assigned, red taken) is read from the pad board. The traffic lanes (`drumLanes()`: an inbound and an
outbound per pad, a holding loop) are in STATIONS.md 4.3's format.

**The built model** (`tools/blender/drumlib.py`, `drumhull.py`, `drumdecals.py`, `models/drum.py`, `drum-hangar.py`, `drum-bay-s|m|l.py`): the hull
in three LODs (141.8k, 14.5k and 0.6k triangles; atlases of 4096, 1024 and 256 texels), the hangar and tunnel (32k), a bay for each pad class
(2.0k, 2.9k, 4.5k), the ring of machinery between the hulls (cutaway renders only).
The card draws it by the drum's size in the picture (90 px and 16 px, a dithered crossfade over a band round each, the
hangar in front of the slot out to 16 km, or inside), and the hand-coded drum until it has loaded and on the processor.
`docs/models/drum2/` has the renders and in-game shots of the shape; `docs/models/drum3/` the detail pass below.

**The hull in detail (drum3).** *Concept files followed:* `assets/concepts/ships/station-orbital-drum-001.webp` to `-004.webp` (the plated hull with
dark ribs and orange trim, the armored rim, the front plate round the slot, the radial back wall). The shape is the approved one and unchanged
(collision and gameplay numbers too). What the hull has now, as geometry:

- **Plates with thickness.** The eight sides are a grid of 48 large plates each (124 x 132 m, 3.2 m thick, bevel 1.4 m, a seam 6 m wide between them with conduits
  and clamps), each with a second layer stepped in and one of: sub-panels (3 x 3, raised), louvers with a hatch, tanks and boxes with a cowl, a hatch with
  hazard edging and floodlights, a docking-clamp socket (octagonal collar, dark throat, four lugs), vents, or a sensor dome; bolt blocks at the corners;
  window rows (lit panes in frames with mullions) and orange armor bands with hazard edging. The sixteen chamfers have the same language on their trapezoids.
- **Framing.** A heavy beveled girder along every edge of the chamfered cube (8 axial edges, 16 hips, 16 rim edges, 16 plate edges), in segments with
  a second layer, hazard ends, flanges every fourth block and conduits alongside; corner nodes at the 32 junctions, with RCS thruster blocks (four nozzles) on the rim nodes.
- **Front plate.** A deep armored rim (two steps, lamp pods), eight heavy radial buttresses (wedges 36 to 62 m wide climbing to 27 m, ribbed, with conduits),
  recessed panel rings in 120 sectors with hatches, louvers and vents, the slot's frame with five lamp pockets a side (the game's lamps sit in them), hazard
  stripes, four approach-light housings with lenses, guidance light bars (green and red either side, white-blue below), the name strip and floodlights.
- **Back plate.** The reactor face: the armored rim, the interface flange (24 lugs at r 310 m, where the other station kinds plug in: attach point `mounts`),
  the hub with its ribbed housing and lit core, four engines with cooling bands and gimbal struts, eight radial trusses with maintenance gantries (grating, posts,
  railings), four heat-exchanger banks with fins and headers, a service docking port (collar, throat, lenses; attach point `ports`), the aft mast.
- **Fittings.** Radiator banks with fins and a manifold, four lattice masts (legs, braces, platforms, cross-arm, the beacon block) and six dishes (a bowl with its
  feed arm and horn) on the sides.
- **Texture.** A 4096 atlas for LOD 0 (1.7 m a texel on average over all the surface; the plates' tops are denser), with baked ambient occlusion, edge wear on every
  bevel (lighter, bare metal), grime streaks, **the name HALCYON and STN-07 stenciled large on the +Y side, the number 07 on two more, a letter and digit on every plate,
  hazard chevrons on the orange bands** (`drumdecals.py`; an invented station, no real marks). LODs 1 and 2 are *baked from LOD 0* (hdlib `transfer`: a ray down on every
  texel finds LOD 0's surface, and its texel is read from LOD 0's atlas at the matching mip), so the color is LOD 0's and the one palette is shared. The card's
  shader adds a **detail layer** to a station's plating (`gpu-models-glsl.js`: a half-texel grain and, nearer, a quarter-texel one, 0.85 m and 0.43 m, a tone a cell and a darker
  seam on some) that fades out by the texel's size on the screen, the same footprint that picks the mip, so there is no distance at which it switches.
- **Preload.** `preloadStation()` (`drumhd.js`) fetches the two modules and makes the polygons of every LOD, a task each, when the save's station is the
  place it starts (docked) or a station is within 600 km of the eye (`planScene`), so the hand-coded drum is not seen swapped out.
- The models' texture atlas is now 8192 square (`ATLAS_SIZE`, 256 MB of card memory), for the hull's 4096 and its mips, the hangar's 2048, and the racers.

**Every pad is a guest pad.** Nothing is parked there for good and nothing is
kept for you: other ships use all forty, on every face, and you wait your turn
for one like anyone. Each pad has its own schedule of visits (`src/flight/padboard.js`,
a pure function of the station, the pad and the mission's time, so nothing is stepped or
saved, and a loaded game finds the same ships on the same pads): a ship drops out
of gravity drive, flies in through the slot, sets down on its pad (a ship of a size the pad fits, as for you),
stays four to seven minutes, lifts off, turns about and flies out (`traffic.js`
flies it; the ships sitting on pads are those same ships, and solid). How often a pad
has a visitor is the station's load (`padLoad`: its system's people and a trade of
its own, 0.2 to 0.92), swelling and ebbing over the hours, so a busy port is fuller.
Ships landing and lifting give way to you: one that would pass within 90 m of you
is eased aside.

Asking for a pad (`B`, or REQUEST DOCKING in the contacts tab) gets you the smallest free one
your ship fits, on any face, no visitor on it or due within four minutes: of the
smallest, the quickest to reach (nearest the tunnel and the least roll from the
slot's up), one of the best three by the minute, so the faces are shared out. A pad
too small turns you away. A clearance your ship doesn't fit (kept from another ship,
or from before the pads had sizes) is given up when you ask again, for one it does; a
ship you switch to at a station is set down on a pad it fits. The pad is yours
for ten minutes to be on it (the HUD warns in the last three; then the clearance
lapses and you ask again), and no visitor is given it while it is, nor while you are
docked on it; it is free again when you launch.

**When none fits is free, you queue.** The answer is "no pad free for a
medium ship, you're number 2 in the queue, hold outside the slot", with an estimate of the
wait, and the HUD keeps the line in its prompts (`QUEUE 2 · MEDIUM PAD · EST. WAIT 1:37`). Some
ships are in front of you (seeded, more at a busy port); each pad that frees goes to the
next in line, and yours is given to you automatically, with a message from the
station and a chime, when your turn comes (then the ten minutes run as above). Asking
again keeps your place; flying more than 12 km off, or docking, leaves the line.
`?padsfull=1` (developer) has every pad taken as the session begins, freeing a few at a time over the first
ten minutes, to see it. Pictures: `docs/stations/pads/` (`tools/pads-shots.mjs`: the hangar with ships on every face,
a ship landing and another lifting off, a clearance to a ceiling pad with the pad held still in the radar's place,
the docking computer setting down on it, and the queue on the HUD); tests `tests/padboard.test.mjs` (the
pads, the board's determinism and loads, the queue and its automatic grant, the lapse, a save and load, and the
docking computer to a pad on each of the eight faces). Each pad has its size letter and number painted
on it and a chevron pointing out to the slot. They're numbered from the
floor round to the ceiling, with floodlights down the seams between faces.
There's no gravity in there, so a pad on the wall or the ceiling takes a ship
as the floor's do. From your pad, other ships sit above you and on the walls
round you. Your pad might be on a wall: roll to match it (flight assist
levels you to the face you're over), set down square to it, and lift off the
same way. The docking computer flies you to any of them. Outside, the hull
is plated in modules of different tones, some with rows of lit windows, pipe
runs, radiators, vents or hatches. Along the drum's sides are equipment
housings, radiator fins and masts with beacons.

Every station docks by that drum, but what's built round it is its own, and
the stations come in eight kinds (`src/flight/stationtypes.js`), each an
original take on a kind of station people know:
- **Drum station:** the drum alone, the commonest kind (Elite's Coriolis).
- **Twin-wheel station:** two great wheels on its axis, on spokes, their
  rims lit (2001's wheel station).
- **Pylon ring station:** a ring round the drum on six spokes, with three
  docking pylons curving forward from it (Deep Space Nine).
- **Spire station:** a long spine behind the drum, three towers of decks
  along it and a crown of antennas at its end (Sevastopol, Spacedock).
- **Refinery orb:** the drum set in the face of a great sphere, a trench of
  lights round its middle and tanks on its back (a battle moon, peaceful).
- **Habitat cylinder:** a long cylinder behind the drum, its window strips
  lit, mirrors at its far end (an O'Neill cylinder, Babylon 5).
- **Asteroid base:** an asteroid hollowed out, the drum sunk into its face
  (Elite's asteroid bases).
- **Patchwork station:** old hulls, tanks and cabins welded on, a dish on a
  mast, warm lights in the windows (Outer Wilds, and No Man's Sky's
  outposts).

All of it is solid, so you fly round it. The approach down the axis is always
clear. Frontier outposts are mostly asteroid bases and patchwork. The
navigation list and the galaxy map say which kind a station is.

On a
world the ground is a mesh with real relief (the same ground the landing gear
and the rover's wheels stand on), with atmospheres that fill the sky once
you're down in them. A world's seas move (see **The sea** below): over open
water the ship holds a hover a couple of meters over the waves (the default),
or, with **WATER LANDING** allowed in the ship's functions and the gear down,
sets down and floats (see **Floating, wading and the shore** below); the Beetle
wades the shallows and stops where it gets too deep, and your suit stops at the
water's edge. The ship's windows show where it actually is, so you
can leave the helm and walk the ship in gravitational cruise, or sit on a pad and look
out at the hangar.

The helm is on the bridge, at the top of the tower. The bridge runs forward
into the tower's glazed nose, the same raked canopy the ship has outside, so
from the seat you look out through its frame and down over the deckhouse and
the length of the hull. Under the glass a console shelf runs out to the
nose's tip, with the helm's, navigation's and the scanner's screens on it.
(At `/?wanderer` a flight is a sandbox beside the voyage
instead, which carries on in the cameras unchanged; `Q` at the helm hands it
back to the autopilot, and your saved game is left alone.)

With the ship down on a world you can go outside. In the airlock (the Airlock
/ EVA Bay on the main deck), `E` at the outer hatch takes you out and down its
ladder to the ground beside the ship:
- first person in a suit: `W` `A` `S` `D` walk, `Shift` runs, `Space` jumps
  (higher where gravity is weak), the mouse looks
- your boots on the real ground
- a helmet visor, the hatch marked, suit oxygen running down (about 25
  minutes)
- `E` back at the hatch takes you aboard

Docked at a station, the same hatch takes you down the gangway onto the
station's concourse, a deck of its own to walk:
- the pad gate (`E` there takes you back aboard)
- a long hall with benches and screens
- the contracts office, whose terminal is the station's mission board
- the outfitter, whose counter fits your ship
- the market, a stall heaped with the day's goods (`E` at its counter opens
  the station's market)
- a bar (a drink is 15 CR, and the bartender tells you a rumor with it)
- a travelers' lounge, with the crew board (`E` at its far wall)
- the bay gallery at the end of the hall: a wall of glass high on the
  hangar's back wall, with a rail along it, looking down the docking bay.
  You see pads on every face of it, your own ship on its pad, the traffic
  coming and going, and the tunnel's mouth at the far end with space beyond
- an infirmary, with its medic
- a service lock between the bar and the lounge, marked STAFF ONLY: on a
  job inside the station, `E` at its far end takes you into the restricted
  decks (below)

People stand about: a bartender, a clerk, the outfitter, the stallholder, the medic, and
travelers waiting on their ships. Others walk the hall and go in and out of
its rooms (the doors open for them as they come), stopping a while at a
terminal, the stall or the bar, and stepping round each other. Face anyone
and `E` talks to them: they stop and turn to you while they talk. From the
helm, DISEMBARK on the port's menu (or CONCOURSE in services) takes you straight down the gangway. Each station has its own bar, faces and names, the
same every visit, and its people are where they were at the same moment.

In the lounge are crew looking for a berth, three each day: engineers,
gunners and navigators, each green, able, seasoned or a veteran. Sign one on
at the crew board (CREW in services): a fee up front, then a share of what
you earn (missions, bounties, bonds, salvage, data, and trade's profit). An
engineer mends the hull in flight, up to most of it; a gunner makes the guns
hit harder; a navigator resolves the scanner's signals faster and finds a
little fuel on every jump. You can have three. The survey ship has berths
for all three (you'll find them on the bridge, in fire control and in
engineering), the Courser one (in its cabin), the Kestrel none; those who
don't fit wait aboard the survey ship and still take their share.

At a settlement, its people are out on the apron in their suits, walking the
road between the domes, the habitat blocks and the landing field.

#### Jobs inside, on foot

Where a system has a second port, the boards now and then offer a job inside
it: get into the station's restricted decks (through the concourse's service
lock) or the compound under a settlement (by the service tunnel: land there
and go in from your ship's hatch), and
- **rescue** someone held in detention, and bring them out with you
- **eliminate** the director, at the desk in an office off the far corridor
- **steal** a case from the vault
- **recover data**: spike the server room's terminal
- **plant a virus** in the same terminal
- **sabotage** the reactor: set the charge, and be well clear in 75 seconds

then come out through the lock and hand it in where you took it. Unseen, it
pays a quarter more. Raise the alarm and the port's owners think less of you;
go down and security drags you out to the pads, fines you and calls the job
off.

The site is built from the job, the same every time you go in: a lock, two
long corridors joined at both ends (there's always another way round), rooms
off both (barracks, a mess, stores, a workshop, a lab, comms, power, a
medbay, an armory), the security office with the alarm panel and a locker
with a level-2 keycard in it, and the job's room at the far end behind its
lock. Guards of the port's owners walk their rounds or stand their posts; a
few are hired from the other peoples. A guard sees you if you're in front of
them, in the open and near enough, for long enough: crouched, later; running,
sooner. They turn to a noise and go to look, find the fallen, and once sure
of you call it in. Then everyone comes, shooting in bursts whenever they can
see you. A `?` over a head is someone wondering; `!` is someone who knows;
the marks round the crosshair show which way they are.
The caption at the bottom left (the name of what's under the crosshair and what it is) wraps to as many lines as it needs, growing upward from the screen's foot beside the prompts' box and never under it, at every UI size, FILL SCREEN on or off.

Locked doors (a lamp over them, red, green once open to you) take a keycard
of their level (guards carry them, and there's the locker) or the lock
bypass. Searching a fallen guard gets their keycard, their rounds if you
carry their weapon, sometimes a medkit. The armory has rounds and grenades,
the medbay a medkit.

What you carry, bought at any outfitter (the ON FOOT rows), is yours whatever
ship you fly:
- the **Tack-9 needler**: a quiet sidearm, heard only close by (every pilot
  starts with one, three magazines, a frag and a medkit)
- the **Lumen arc carbine**: bolts of charge that strip shields, loud
- the **Maul scattergun**: eight slugs a shot, for across a room
- the **Hush stunner**: puts people to sleep, nearly silently; nobody dies
- a **personal shield**, the Veil or the heavier Bulwark: takes the first
  hits, then comes back after a breather. Energy weapons strip shields fast;
  slugs and needles do more to what's under them; a head shot does more
- **frag**, **EMP** (shields to nothing, level-1 locks scrambled open) and
  **dazzle** (blind for five seconds) grenades, up to four of each
- **medkits** (up to four), and the **lock bypass** (four seconds at a
  level-1 lock, nine at level 2)

| Input (on a job) | Effect |
|---|---|
| click, `Space` (pad RT) | fire (hold) |
| `R` (pad Y) | reload |
| `X` (pad RB) | throw the grenade chosen |
| `Z` (pad D-pad right) | next grenade |
| `1` (pad D-pad up) | next weapon |
| `M` (pad D-pad left) | use a medkit |
| `E` held | bypass a lock, search the fallen, free a captive, spike a terminal, plant the charge, take the keycard, silence the alarm |

All of these can be rebound from the pause menu, CONTROLS, on the WALKING page.

Now and then a board has a **derelict**: a hauler, liner or mining ship gone
quiet off one of the system's worlds, its beacon still calling. Drop out at
the signal, stop within a kilometer of the hulk (it hangs there dark, its
lights dead), and the hatch offers to board it: your collar clamps to its
hull. Inside, the decks are lit only by emergency lamps, red and dim, some
failing, and the Ossuar's brood is nesting aboard: drones, stalkers, and a
warden in the cargo hold. They carry nothing and say nothing; they hunt by
sound (a shot is heard much farther off than a guard would hear it), come
straight at you, fast, and claw at arm's length, a warden hardest. Pull the
flight recorder off the bridge, get back to the collar, and bring it to
whoever wanted it. Go down in there and your suit's medical walks you back
to the collar, alive, without the job.

The people you meet on the concourses, the walkers and the crew for hire are
all drawn the same way, humans and the rest alike: a body built in 3D and
drawn flat in eight directions, with a profile behind it. A person has a
faction (the Meridian Compact, the Free Lantern Worlds, the Hale Survey
Directorate, the Cobalt Reach Cooperative, or no one), a dialect (Core
standard, Spacer cant, Rim drawl, Directorate corporate), a height, build and
frame, a skin tone, a hair style and color, sometimes a beard, clothes
(jumpsuits, flight suits, jackets, coats, vests, dresses) and gear (datapads,
holsters, satchels, headsets, a cup of something), a job and a name. Station
staff wear their station's owners' colors.

Not everyone is human. Six other peoples travel the stations, each station
seeing two or three of them most:
- **the Oru**: squat, stone-shelled diggers from warm hollows under the rock
  (the Basalt Compact, the Deep Hollow Clans, the Free Shellwrights)
- **the Selleth**: tall, long-necked, crested walkers of roads and songs (the
  Choir of Lanes, House Ivaresh, the Wayfinders' Circle)
- **the Kethri**: four-armed hive builders in chitin, with compound eyes (Hive
  Tessar, the Lattice Guild, the Unbound Swarm)
- **the Mhuun**: big, shaggy, horned herders and hired muscle (the Freeholds,
  the Iron Horn Company, the Herders' Moot)
- **the Ithiri**: glowing bells from the gas giants, floating in a rig (the
  Drift, the Quiet Assembly, the Brightwater Consortium)
- **the Kra'thul**: tall, scaled, horned warriors on taloned feet, from a dusk
  world of mesas, in black war harness and red tabards ("The strong endure."):
  the Red Talon Dominion, the Ash Crag Holds, the Iron Maw Covenant. Drawn
  straight off their concept sheet: its front, side and rear figures are the
  pictures, pixel for pixel, the sides between made from them, a clan's
  tabard in its own color

Each one you meet is their own: a faction (and its colors), a height and
build, skin colors and markings, clothes (robes, coats, harnesses, kilts,
mantles, armor plates, veils), gear (packs, tanks, lamps, goggles, staffs,
datapads, tools, a hovering drone, a lantern), work, a name in their people's
way, and a dialect of their own: the Oru of the Hollows never say "I", only
"this one"; a hive's Kethri say "we" and click; the Drift murmur in lowercase
and hear your voice as a color. They're drawn flat, the old way: a picture
for each of eight directions round them (front, three-quarters, sides, back)
and a walking stride, so you see their back as they walk away. Some tend bar,
keep the stall or serve at the counters; some are crew for hire.
`dev/aliens.html` shows every species and a few of each, in every view.

A character can also be drawn from a **sprite set** instead: modeled, rigged and animated in Blender, then rendered by
`tools/blender/render_sprites.py` from 8 or 16 yaws and several camera heights (by default -25, 0, 30, 60 and 85 degrees), every action
(idle, walk, run, talk, shoot, crouch, hurt, die) in one frame size with its anchor at the feet, packed into sheets and a
`manifest.json` in `assets/sprites/<id>/` (the format and the Blender side are in `assets/models/CHARACTERS.md`). The game
(`src/render/spritechar.js`) picks the frame from where you stand round the figure and how high your eye is above or below it,
nearest yaw and nearest band with hysteresis so nothing flickers on a boundary, animates it by action, time and fps, and draws it
in the walk with the same depth test as the eight-view people; a frame is mirrored only when a manifest declares the figure
symmetric. A person in a layout with `sprites: '<id>'` is drawn that way once the set has loaded, and everyone else is unchanged.
`node tools/make-test-sprites.mjs` writes a procedural test figure in the same format (`assets/sprites/test-figure/`), and
`dev/sprite-char.html` shows any set in the walk's own raster with an orbiting camera so you can watch the bands switch
(pictures in `docs/sprite-chars/`, taken by `node tools/sprite-char-shots.mjs`).

They speak their own languages, and at first you don't understand a word.
Each people's tongue has its own sounds: the Oru's deep rumble, the Selleth's
hissing song, the Kethri's clicks, the Mhuun's loud rolling talk, the Ithiri's
chimes. A word always comes out the same, so you can start to pick a few out,
and names come through as they are. Any outfitter sells the **Parley
earpiece** (4,800 cr, first on the OUTFIT list). It's yours rather than the
ship's, so it goes wherever you go, and with it every tongue comes through in
plain speech, dialect and all. Without it, even an alien bartender's rumors
are lost on you.

And then there are the **Ossuar**, which are not a people at all: a brood
creature, eyeless and glossy, hunched on digitigrade legs. It has a long
crest swept back over its shoulders, tubes along its spine, long clawed
hands and a segmented tail with a blade at its end. The Ossuar nest in the
dark of derelict ships and stations, building their galleries out of resin.
They don't speak; they hear the heat of you, and their blood eats through
deck plate. They were first found in the holds of the ore hauler *Long
Reckoning*, adrift with none of its crew aboard. Three broods are known (the
Reckoning, the Cinder and the Pale) and three castes (drones, stalkers and
the bigger, longer-crested wardens). Some buyer wants one alive, so the
survey ship carries one in stasis in its xeno containment. It's said to be
asleep, but it turns, slowly, to follow you while you're near. It's a nod
to a certain film's creature, drawn as its own (`src/aliens/ossuar.js`).
It never comes to the stations or signs on as crew.

A game controller works too (any pad the browser reports in the standard
layout: Xbox, PlayStation and most others). Start walks the ship from the
cameras. The layout follows Elite Dangerous's, as set up in the player's own
binds: A, B, X and Y double as modifiers with the D-pad, the D-pad alone sets
the power distributor, RT fires and the bumpers work the throttle. `X+D-DOWN`
means hold X, press D-down.

| Flying the ship or skiff | |
|---|---|
| right stick | pitch and yaw (free look: turn your head) |
| left stick | roll, and forward and back on the throttle (sprung: while you push it, it has the throttle; let go and the throttle goes back to what the bumpers set); LS click switches it to thrust sideways and up/down |
| RB / LB (held), LB+RB | throttle up / down into reverse, cut it |
| RT | fire |
| B | boost |
| Y | hyperspace when lined up with a jump target, otherwise gravity drive (Y+D-DOWN gravity drive only) |
| A, A+D-RIGHT / D-LEFT, A+D-UP, A+D-DOWN | target ahead, next / previous target, highest threat, next hostile |
| D-pad | docked, with the port's menu up: step through it (A chooses). Otherwise power: LEFT systems (shields), UP engines, RIGHT weapons, DOWN balanced. Whole pips (two each balanced, four at most to one): a pip comes from whichever of the others has most, and of two with the same, from the one given a pip first |
| X held | the panels and fire groups, shown round the D-pad while you hold it: D-UP the comms panel, D-LEFT the external panel (navigation and the rest), D-RIGHT the internal panel (the ship's systems), D-DOWN the role panel (the helm, the crew, the vehicles); LB, RB the previous, next fire group. In a panel RB, LB change tab |
| Y+D-LEFT, Y+D-RIGHT | galaxy map, system map |
| B+LB, B+D-UP | flight assist on, off; cargo scoop out, in |
| B+D-LEFT, B+RS+D-LEFT | ship lights (the rover's headlights) on, off; night vision on, off (the same two on the Beetle) |
| RS+D-LEFT, RS+D-UP | request docking (the skiff: dock with the ship); while the docking computer flies, take over. Launch: off the pad or up off the ground |
| RS+D-DOWN | docking computer on, off |
| B+D-DOWN, B+D-RIGHT | landing gear; the free camera (again: back; see The free camera). The view (bridge, behind) has no pad combination by default: bind it on the Controls screen |
| RS click | free look (in the chase view, all the way round the ship's middle, any way, as many turns as you like); again to look ahead |
| LS (in chase free look) | roll the camera (left, right), draw it in or out from the ship (up, down); in free look the roll keys roll the camera (your head, from the seat), not the ship. Options: INVERT CHASE LOOK X, Y |
| Y+D-UP, Y+LB | orbit and gravity well lines, help |
| Back, Start | leave the seat; pause (docked in free look, with the port's menu away: the services) |
| gear down (landing) | the left stick thrusts sideways, the bumpers roll, RT and LT thrust up and down |
| LT, X | secondary fire (held: every hardpoint the fire group selected puts on 2, as RT fires those on 1; both at once if both are down); hardpoints out, in: as in Elite, the guns fire only once they're out (firing puts them out, a moment before the first shot), the warp drive and a pad take them in, and putting them out in gravitational cruise drops you out of it |
| LS+D-DOWN, RS+RB | the previous hostile; target the next system on the route |
| B+RB, LS+RB, LS+LB | rotational correction on, off; the scanner's range up, down |
| LS+D-LEFT (key F8) | the next HUD style (classic, console...) |
| A+RB, A+LB (keys `.` and `,`) | next, previous subsystem of the targeted ship: drives, power plant, shields, weapons, sensors, then the hull as a whole (see Subsystem targeting) |
| (unbound, to set) | quick comms (the comms panel); and, not in the game yet: wingmen 1 to 3, the target's target, HUD mode, codex, the microphone (`\`), the headset's view, wing nav lock, the eight fighter orders, multicrew's mode and fire |

| | Walking the ship | The rover | On foot |
|---|---|---|---|
| sticks | left walk, right look | left steer; in the air, left pitches (back: nose up) and rolls the Beetle | left walk, right look |
| triggers | | RT drive, LT reverse | |
| A | | target ahead (A+D-RIGHT next) | jump |
| B | climb down (Q) | handbrake on, off | |
| X | use, open, climb up (E) | | back aboard at the hatch |
| LS click | run (on until you stop) | vertical thrusters (hold) | run |
| D-pad | D-DOWN crouch | power: D-LEFT systems, D-UP engines, D-DOWN balanced (D-RIGHT is free: the Beetle has no weapons) | |
| combos | X+RB deck plan, X+LB find the traveler, X+D-RIGHT every shutter, X+D-UP help | B+D-DOWN stow at the ship (far from it: recall the ship), B+LB drive assist, B+D-RIGHT free camera (the rover's view has no pad combination by default), RS free look, RS+D-RIGHT night vision, X+D-LEFT/UP/DOWN/RIGHT the left, comms, role and rover panels, Y+D-LEFT galaxy map, Y+D-RIGHT system map | X+D-LEFT navigation, X+RB system map |
| Back, Start | (Start) pause | leave at the ship | back aboard at the hatch |

The rover's buttons are Elite's SRV binds, kept as the owner's Elite file has them. What the
Beetle hasn't got yet (primary and secondary fire on RB and LB, the turret on X, the fire
groups on X+RB and X+LB, the HUD mode on Y+D-UP, power to weapons on D-RIGHT) keeps its
Elite button for when it exists, and so does the ship's wing nav lock (LB+RB+D-DOWN). The
cargo scoop, the codex, the camera suite and jettisoning cargo are listed unbound (Elite's
own buttons for them are the roof kit swap, help and view here). Night vision is on
B+RS+D-LEFT in the ship and the Beetle, as in the Elite file; a save from the short build
that had it on RS+D-RIGHT comes back to it. Direct deploy or recall of the Beetle is SHIFT+B
on the keyboard and RS+A on the pad (`ship.rover`).

**Sticks and pads.** Each stick has a radial deadzone: the magnitude is found first, the
0.16 deadzone is taken off it and the rest remapped to 0..1 (full at 0.96), so a diagonal
push is as strong as a straight one of the same travel. The ship's pitch and yaw then take
the square gate, so a corner push reaches 1 on both axes (the rover's steering and the
rest stay round). Options, STICK RESPONSE: LINEAR (the default) or FINE (the travel to the
power 1.6: finer near the middle, still full at the edge). The triggers have their own
deadzone and, as buttons, press at 0.5 and hold down to 0.4. With several pads connected
the one in use is kept by its `Gamepad.index`; another takes over when it is used while
the first has been idle for a second and a half, or when the first is unplugged, and a
button held when a pad connects or takes over doesn't count until it's let go. A pad whose
browser mapping isn't `standard` gets a notice ("controller layout not recognized"), its
buttons are named by position, and it never takes over from a standard pad unless the
Options row CONTROLLER LAYOUT (enter) is set to use it anyway (kept per pad). Its raw
buttons and sticks can still be bound on the Controls screen.

In any panel the D-pad (or a flick of the left stick) moves, A chooses, B
goes back and the bumpers change tabs. Held, the D-pad (or the stick) moves
once, then after half a second keeps moving down the list, ten steps a second.

Those are the defaults. Every function can be changed or cleared, on the
**Controls** screen (pause, Options, then Controls), page by page: walking, the ship
and skiff, the rover, on foot, the galaxy map and the menus. LB and RB (or Q
and E) change the page.
- **Four columns:** each function has a pad binding and an alternate, and a
  key and an alternate key (PAD, ALT PAD, KEY, ALT KEY). Either of a pair
  works. Left and right move between the columns. The keyboard's own moves
  (walking, turning, pitch, roll, yaw, thrust, steering, running) are listed
  on each page too, below the sticks. The keys in the menus and on the galaxy
  map stay as they are.
- **Buttons:** choose a function's cell, then press its new button. For a
  combo, hold one or two buttons and press another (B+D-DOWN, or
  B+RS+D-LEFT).
- **Keys:** choose a key cell, then press the key. For Shift and a key, press
  Shift, then the key; Shift twice binds Shift alone.
- **Already in use:** when the new binding is another function's on that
  page, the screen asks first (A or Enter: yes; B or Esc: no). Taking it
  doesn't move the other function: both keep it, and both show it in red.
  The footer names what else is on the cell you're on.
- **Clearing:** Back (or Delete) clears the cell you're on, or a function's
  stick.
- **Sticks and triggers:** choose a function, then move the stick or pull the
  trigger. X inverts that one.
- **Modifiers:** a button that starts a combo still does its own job when you
  press and release it alone (A targets ahead, B boosts, Y jumps or
  gravity-cruises). Of two combos on one button, the one with more modifiers
  held acts.
- **Invert Y**, at the top of every page, flips the pitch or the look for
  that page's place: on the walking and on-foot pages it's invert Y on foot,
  on the others invert Y flying (the ship, the skiff, the rover and the
  galaxy map), for the mouse and the sticks. They're separate, so you can fly
  one way and look about on foot the other.
- **Y** resets one function to its default, and the last row resets the page.

The screen's own buttons (D-pad, A, B, Start) are fixed, so no binding can
lock you out of it. The bindings are kept in the browser.

The prompts and the help (`?`, or its binding) are written from the bindings
as they stand. The help isn't shown on its own, at the start or on taking a
seat: its key shows it (and again puts it away), as does the pause screen's
**Help**. With a controller connected they name its buttons, and where a
function has no button, its key.

**Rumble** (`src/ui/haptics.js`, `src/ui/shiphaptics.js`, `src/flight/racehaptics.js`): the controller's motors, mixed, not sprinkled. **CONTROLLER RUMBLE: OFF, LOW, MEDIUM, HIGH** (default MEDIUM: 0, 0.45, 0.75 and 1 of the effects as tuned) and **TRIGGER RUMBLE: ON, OFF** are on the GAME options screen (pause, Options), kept with the controls; **TEST RUMBLE** plays the strong motor, the weak one, both, then the triggers (where the pad has them), even under the menu. Changing a setting gives a short bump so it can be felt at once.
- **Layers and one-shots.** *Continuous layers* (an engine at this throttle, the speed's buzz, a drift, a beam) are set by the game each frame and sent as short slices (80 ms effects refreshed every 40 ms, at once when the mix jumps, never twice in a frame), so they follow the game without gaps or effects piling up; a layer the game stops setting lets go by itself, and a frozen game's last slice ends in 80 ms. *One-shots* (a gate's tick, a landing, a gun's round) have an envelope (attack, hold, decay), a priority and a ducking amount: a heavy one pulls the layers and the quieter shots down while it rings, so an impact cuts through the engine. Everything is summed per motor and clamped to 1, then the setting scales it. **Low** (the strong motor) carries weight: impacts, engines, explosions; **high** (the weak motor) carries texture: ticks, buzz, grit, shield crackle; **the triggers** carry the throttle, the boost and the brake. Every effect is one row of the `EFFECTS` table in `src/ui/haptics.js` (and the timing is `TUNE`).
- **Stops by itself** on pause and every menu, when the window loses focus or the tab is hidden, when the pad is unplugged, when the race is paused or left, and when the ship is destroyed. Nothing plays at OFF, and nothing throws where the browser has no rumble.
- **Racing:** the engine (a low hum with the throttle and speed), the speed's buzz in the weak motor (steeper near the top), the ground's texture from rough terrain, a click for each deck panel's joint (every 20 m, so they come faster as it does), the boost (a strong kick, then a fluttering rumble and the right trigger), a drift's grit and its mini-boost's snap, the brake in the left trigger, a crisp tick through a gate (harder at speed, a double one for a lap) and a soft whoosh for a pylon, knocks and bumps by their impact, jumps (**silence in the air**, then a landing thump by how hard it came down, a crash its own long heavy decay), the lights (four ticks growing) and a bigger GO. SPEED EFFECTS (the graphics setting) scales it: LOW, MEDIUM and HIGH multiply the continuous effects by 0.55, 1 and 1.25 and the one-offs by 0.8, 1 and 1.1. **A rival passing close** is a faint cue on its side: a pad's two motors cannot point, but the strong motor sits in the left grip and the weak one in the right, so a rival abeam on the left is a low swell and the left trigger, on the right a light buzz and the right trigger (never above 0.3).
- **The rest of the game,** through the sounds the game already plays (each sound is also an effect, `SOUND_FX`): shield hits crackle (weak motor), hull hits thump (strong), explosions by size and distance (grenades too), the docking clamps' two clanks, the landing gear, the boost's kick, gravity drive's swell, the drop's thump, the jump's long build; a multi-cannon's round, a cannon's recoil, the pulse and burst lasers' rounds (a fine buzz), a held beam, on foot the needle, arc, slug and stun guns each their own, damage taken, footsteps (very subtle; on by default, `configure({ footsteps: false })` turns them off) and menu ticks (off by default). And per frame: the ship's engine and thrust hum, the boost's rumble, gravity drive's drone, the drive's charge rising, hyperspace's shudder, the glide's buffeting, a corona's heat, the hull's shake after a hit, an interdiction's pulling, and the rover over rough ground (its tilt's rate at its speed), a wheel climbing a rock (a tick to a thump by the rock's size and the speed) and a boulder's knock. There is no mass lock in the game, so no effect for one.
- **Browser support, honestly.** *Chrome and Edge* (and Electron): `dual-rumble` on Xbox, PlayStation and Switch pads, yes; `trigger-rumble` only on Xbox pads on Windows (the impulse triggers; elsewhere TRIGGER RUMBLE does nothing and the motors carry the effect). *Firefox:* limited: its older `hapticActuators[0].pulse`, one strength (the stronger of the two motors) where the pad and the build expose it. *Safari:* none (the page is left alone). A motor spins up in about 30 to 60 ms and a pad ignores very small values (each motor has a floor, `TUNE.motor`), so the finest detail is for the weak motor. The platform adapter (`src/platform.js`, `platform.rumble`: `caps()`, `play()`, `stop()`) is the one place that touches the Gamepad API, so an Electron or Steam Input build (richer: a PlayStation pad's own haptics, the adaptive triggers) swaps its backend with `usePlatform()` and nothing else changes.
- **Developer page:** `dev/haptics.html` reads what the pad supports (the backend, the mode, the actuator's effects list), shows the four motors live, fires each one-shot (with a scale, and a repeat), holds each layer at a slider, flies a simulated speeder for the race's effects (speed, throttle, rough ground, boost, drift, brake, the air, SPEED EFFECTS), and every number of the table is a field there: change it and feel it, then COPY CHANGES for what to paste back into `EFFECTS`. Tests: `haptics` (the mixer, its clamp, the slices and their overlap, the envelopes and ducking, the stops, a missing actuator, Firefox's pulse, the setting's scale and its keeping, TEST RUMBLE) and `race-haptics` (the hooks on a simulated session: the lights, a gate, the boost, a landing, knocks and crashes, the air's silence, a drift, the joints' rate, SPEED EFFECTS, a rival abeam, and the stop).

**The wheel:** hold A, B, X or Y a moment (0.3 s) and what each button does
with it comes up in the upper half of the screen, as in Elite: the held
button in its own color on top, the D-pad with its arms lit where they do
something and each one's function beside it, and LB and RB drawn as
buttons above it, each beside its function. With B
held that's gear, view, lights, cargo scoop and flight assist. Holding it that
long and letting go does nothing: a modifier's own job (B boosts) is a quick
press and release.

Docking can be left to the ship. With the docking computer on (it is from new;
`Y` switches it off and on), once a station has given you a pad and you're
within 8 km in normal space, it takes over:
- out to a hold point on the station's axis
- turned square to the slot and rolling with it
- down the axis and through the tunnel
- over your pad and gently down onto it, gear down

Launching is its own control (`Shift`+`L`, RS + D-pad up, LAUNCH on the role
panel's HELM tab, LAUNCH on the port's menu, or LAUNCH in the station's services), so leaning on the throttle on a pad, or on the ground,
never takes you up by accident. When you launch, it lifts you off, turns you about and flies you out through
the slot to a few km clear, then hands the controls back. It turns the ship
with the station only in the slot and inside; out in the open it holds your
roll.

You can take over at any point, in or out: press `Y` (D-pad down on a
controller), or take the stick (a firm push on pitch, yaw or roll held for a
moment). The computer stays off for the rest of that approach; `Y` again, or
requesting docking again (`G`), hands it back. Fly it yourself and
the station helps you judge the distance:
- a corridor of beacons running in toward the slot every 250 m out to 3 km,
  turning with it, green to the left and red to the right
- the slot marker gives its distance and how fast you're closing
- a readout gives the distance to the hull once you're within 3 km

Setting down on a station's pad yourself, the ship has to lie along the pad, either end toward the chevron painted on
it, within 15° of its line, and level with it within 15°; inside the station, flight assist levels you as you come
down. The clamps square the ship up as it docks. Within 500 m of the pad you were given (a station's, a settlement's
or an aerostat's), the radar turns into it: its ring draws itself out into the pad's outline, and the pad stays still
in the radar's place, seen from a little to one side and above, its chevron toward the right. Your ship is the
hologram over it, where it is and turned as it is, live, with its footprint dropped onto the deck on a stem (green
once it lies right) and its gear's height beside it (0 on the deck). Close to the pad it's to scale; farther off,
across the deck and in height, the distance is squeezed so you still show and still move. A word over it says what's
left: `GEAR DOWN`, `LEVEL n°`, `TURN n°`, `OFF PAD`, `ALIGNED`, `DOCKED`. Round pads (a settlement's, an
aerostat's) ask no heading, and take a ship tipped up to about 35°, as they always have.

**Sol**, the Solar System, is made by hand from its real numbers (`data/sol.json`, built by `src/space/sol.js`), at the
Milky Way's origin (star `real:sol`). It has the Sun, the eight planets, the dwarf planets
(Ceres, Pluto, Eris, Haumea, Makemake, Gonggong), sixty-odd moons, asteroids, centaurs, bodies past Neptune and two
comets, each its real size:
- Every world goes round on its real orbit, eccentric and inclined (Kepler's, solved out to Hale-Bopp's 0.995),
  in the ecliptic of J2000; a moon's is tilted to its planet's equator, or to the ecliptic for the Moon, the irregular
  moons and most dwarf planets' moons. A regular moon goes round the way its world turns (Uranus's and Pluto's, whose
  worlds turn backward, too); Triton goes round backward.
- The planets stand where they really are on 2026-12-06: the mission second a career begins (`data/config.json`'s
  `missionStart`, Y31 D139 05:24) is 2026-12-06 05:24 UTC, and mission time runs on from there a second a second, so the
  ship's clock reads UTC's hour. The Moon is where it really is that day too (three days before a new moon).
- Each world turns about its IAU pole, its prime meridian where the IAU puts it, at the IAU's rate to ten figures so it
  stays there for decades (the Sun stands over 96.7°E when a career begins, as it really does at 05:24 UTC); Venus,
  Uranus and Pluto turn backward. A locked moon keeps its face to its world, rocking a little on an eccentric orbit, as
  the Moon does; Pluto and Charon are locked face to face. Every pole is on the ecliptic's north side (a texture's
  north), its turning signed; the tilt read out is the acute angle to the orbit's axis.
- Ceres and Halley's Comet stand where they really are (from their perihelion passages, 2022-12-07 and 1986-02-09); the
  other small bodies' places along their orbits are approximate, and every moon's but the Moon's is seeded.
- Saturn's rings are its real bands (the D, C, B and A rings, the Cassini Division, the F ring), with the Colombo,
  Maxwell, Huygens, Laplace, Encke and Keeler gaps; Jupiter, Uranus, Neptune, Haumea, Chariklo and Quaoar have theirs.
  Fly down into the B or A ring and you're among its rocks (the HUD names the band you're in); the gaps and the dusty
  rings (D, G, E) have none. The same profile draws them in flight, on the system map and in the rocks. Each band's `tau`
  and `dust` (and the F ring's `dustFrac`) also say how it takes the light: the dense A and B rings go dark seen from
  the unlit side while the dusty ones glow with the Sun behind them (*Forward scattering*).
- The belts: the main belt's clusters are its asteroid families (Flora, Vesta, Nysa-Polana, Eunomia, Koronis, Eos,
  Themis), each at its own distance clear of the Kirkwood gaps; Jupiter's Trojans sit 60° ahead of it and behind, the
  Hildas at the corners of their triangle, placed from where Jupiter was at the start of the month (so they're the
  same each time you come, and keep with Jupiter over the years); the Kuiper belt has its
  plutinos a quarter turn either side of Neptune, its kernel and cold classicals; the scattered disc's fields are
  steep; the Oort cloud's near edge has four fields 2,000 to 5,000 AU out, and the rest of it is the sky. **The
  gravity drive out to the Oort cloud is long**: about ten minutes from Earth to 2,000 AU, over twenty to 5,000, a seventh
  of a tank each way, with no star out there to scoop.
- Its ports are placed by hand (their names placeholders, to rename): Tsiolkovsky Station round Earth (the first, where
  the dock is), Korolev Port round the Moon, Schiaparelli Orbital round Mars, Galileo Dock round Ganymede, Cassini
  Exchange round Titan; Tranquility Base on the Moon (Mare Tranquillitatis) and Jezero Settlement on Mars (Jezero
  crater).
- The work boards, points of interest and combat zones leave out the small bodies (moonlets under 150 km, asteroids,
  centaurs, comets); their orbits and gravity wells show only when they're the target, and the moons' wells only for
  the big ones (1,000 km and more) or the target. The Kuiper belt and the scattered disc read as belts of icy bodies.
  On the system map the small bodies hang under their belts (the near-Earth asteroids, the main belt, the Trojans,
  the centaurs, the Kuiper belt, the scattered disc, the comets) as moons do under their worlds, the dwarf planets
  keeping columns of their own; a world's facts give its class, eccentricity, inclination, perihelion and aphelion.
  The orreries draw the orbits as the ellipses they are, and the 3D one goes out to the Oort cloud.
- **DSCF Charon** (from the user's Echoes setting; a placeholder): an Ixion-class colony ship, 700 m long, at rest in the
  Kuiper belt at 40.96 AU from the Sun (ecliptic longitude 118°, latitude +2.6°, away from Pluto; `relics` in
  `data/sol.json`). It is a derelict signal: "Unidentified signal" in the nav list, on the system map (under the Kuiper
  belt in the chart, at its place in the orrery) and as a target to gravity drive to, until you come within 200,000 km of
  it, when it becomes "DSCF Charon (derelict)". Its beacon pings every 17 s (a ring spreading from it on the target
  glyph, the radar and the map, and a low tone). Dark, with a dim amber at the bow port and the pod bays; its six rings
  turn at 2 rpm, A one way, B the other. It is not a port: no pads, no docking. The model (`src/flight/charon.js`, about
  2,000 triangles, to be remodeled in Blender) is the layout bow to stern: bow cap with the docking port, mast, comms array
  and dish; forward hub and Pod Bays 1-2; Ring Assembly A; the Research Wing; Ring Assembly B; aft hub and Pod Bays 3-4;
  the truss with cargo, tanks and the radiator wings; the reactor; the drive array canted 45.3°. Pictures: `docs/charon/`.
- Sol's frame is its ecliptic (`sys.frame`, from the IAU's galactic rotation and the obliquity, 23.4392911°): a jump's
  direction and where you come out of the tunnel are turned into it, so the stars lie where they do in the real sky.
- **Continuum's jump** (`src/flight/continuum.js`, `gpu-jump*.js`, `docs/continuum/README.md`): no loading screen. On the
  graphics card the jump is a live trip from the cockpit or the chase view: the system left fades out, the real stars
  stream past and move by their true distances from where they sit seen from Sol (or wherever you left) to where they
  sit seen from the destination, the star ahead brightens in its real color, and the new system fades in at its real
  place. The destination is made ready during the trip a slice a frame, switched to in one step at the end; J aborts
  before the midpoint. The processor's renderer keeps the old tunnel.
- The flight's view is right-handed (right is forward × up), as the system map's 3D views always were, so the real
  things read as they are and not as in a mirror: Earth's continents, Orion with Betelgeuse to the upper left of
  Rigel, the planets turning and going round the way they do. The controls turn the ship as they always did.
  What is painted in the world's own frames reads the same way: a pad's size letter and number read left to right, the
  right way up, as you look down on it (its chevron toward the slot at the bottom); the hulls that are staged (traffic,
  the menu's scenes, the creatures) have their starboard on the right; the concourse's glass shows the real hangar.
  The galaxy map keeps the data's axes (+X toward Sagittarius A*, +Y toward galactic longitude 90°, +Z toward the north
  galactic pole) and is not mirrored: seen from the north, +Y is a quarter turn counterclockwise of +X. (Screenshots:
  docs/mirror-fix/.)
- Without `data/sol.json` Sol is generated as any star is; a career never starts there and Mavis 1102 is never there.

The bodies' looks (each by its `look` in `data/sol.json`) are their own work; until they come, each is drawn as its
type is.

**The real star systems**, first and second passes, are made by hand too (`data/realsystems.json`, built by `src/space/realsys.js`),
each the catalog star of its id (`real:alpha-centauri`, `real:proxima`, `real:sirius`, `real:barnard`, `real:wolf-359`)
where it really is, replacing any generated star there: Alpha Centauri A and B on their published 79.9-year orbit
(with a candidate giant, Ab, and the Meridian Compact's Bussard Station round it), Proxima Centauri with b, d and the
candidate c (Anglada Station and Pale Dot Camp on Proxima b), Sirius A and the white dwarf B on their 50-year orbit,
Barnard's Star with its four close worlds, Wolf 359 with its two candidates. A binary's companion moves on its orbit
(`companionPos` in `system.js`: the sky's elements turned into the galaxy's frame by the star's direction); a world's
fields the papers lack are filled in plausibly and named in its `generated` list. Without the file they're generated as
any star is. The second pass added Lalande 21185 (b), Luyten 726-8 (BL and UV Ceti on their 26.5-year orbit), Ross 154,
Epsilon Eridani (the giant b at 3.5 AU), Lacaille 9352 (b, c), Ross 128 (b), Epsilon Indi (its imaged giant Ab, and the brown
dwarf Ba about 1,460 AU out; its own companion Bb is noted in the data, not drawn), 61 Cygni A and B, Procyon A and the white
dwarf B, Tau Ceti (the four disputed candidates), Luyten's Star (b, c) and Teegarden's Star (b, c, d), none settled, so with no
stations; what a paper lacks or the author did not know is named in the data (`generated`, and a binary orbit's `source`).
Screenshots: docs/real-systems/ (`node tools/real-systems-shots.mjs`).

**Mavis 1102** is a place made by hand: a huge deep red gas giant, from a painting.
It's 2.023 times Jupiter's radius
(144,628 km) and 1,102 Earths' mass, and looks as the painting does:
- its north is a muddy dark, streaked white, with a white storm spot;
- two broad dark bands cross its south, each with pale streaks beneath it (white under
  the upper one, a lavender-silver sheen under the lower), and a thread of gold between them;
- near its south pole, a band glows as if lit from within, and shows on the night side too;
- its limb burns orange-red under a violet haze.

Its rings are 2,023 ringlets,
202,300 km from the inner edge to the outer; the ringlets show as you come close and
blur together from afar. It's the gas giant of the settled system nearest where the
voyage starts, so it's always a jump or two from there, and that system's first station
orbits it. A new career hears about it from the survey office: it's bookmarked on the
galaxy map, and searching MAVIS (`/` on the galaxy map) finds its system.

**Damian 1020**, a water world, is one of Mavis 1102's moons, 2,020,000 km out (about ten days round) on an orbit
tilted to the rings, so from its seas they're seen open, with Mavis 1102 hanging still in its sky (it keeps one face
toward it). It's 1.02 Earths' mass, a little bigger than Earth (0.89 g), and one ocean the whole way round: deep blue
over the abyss, lighter over drowned plateaus 20 to 30 m down, ice at the poles, white storm spirals over it, and the
small cumulus of its trade winds speckling the sea. One of its reefs is surveyed: on a drowned plateau in the southern
trades (26.9° S, 164.1° E), a ring of reef with a few islets standing out of the water, turquoise over its shallows, a
lagoon behind it and the shelf round them, the swell shoaling and breaking white over the flats; Blackwater, a squall
that never moves off, its towers standing 10 km high on the horizon, sits 42 km to the north (4 km west of north, where
the survey put it) in its own heavy sea. The names are the survey's: the Tideglass reef, the Lanterntide lagoon, the Saltfold shelf, the
Windward Reach, the Clearwater approach. There's nowhere to set the ship down yet (the islets are too small).

**The ice giant beside Mavis 1102** (`src/space/authored.js` `ICE_GIANT`, `docs/ice-giant/README.md`): the next world out from Mavis 1102 is an ice
giant in every galaxy, keeping the generated system's name for it (**Gauss 2724 f** in the Milky Way, remade from the small icy world generated there; where
no world lies past Mavis, one is added). The owner's find's numbers: 10.61 Earth masses, 29,113 km, 0.51 g, 161 K, a 16.1-hour day, tilted 16°, no rings,
one small icy moon. Light blue and turquoise, banded and streaked white, touches of lavender, sea green and gold, a faint dark storm at 24° S (looks.js
`mavis_ice`, drawn on the card from orbit as Uranus and Neptune are); its air the giant air in its own colors, hazier and colder, methane taking the red
out of the light deep down (card only). No fauna, no aerostats. The ports stay where they were (placed by the world as generated); a save sitting at the
world it was made from keeps that world as generated until you leave the system (flight saves write `nextWorld`; the snapshot is version 13).

**Kelvaris and Nyxar** (`src/space/authored.js`, stage W1 of `docs/worlds/kelvaris-nyxar-plan.md`; concept sheets
`assets/concepts/kelvaris/` and `assets/concepts/nyxar/`) are two more worlds in the same system, put in after everything
generated: **Kelvaris**, an ice moon of Mavis 1102 (483,500 km out, a 28-hour day, 0.9 g, thin air, 190 K), and
**Nyxar**, a methane moon (a 4-day day, 0.18 g, thick air, 92 K) of a new ringed outer giant at 0.89 AU. Neither has a
port on its ground (`noPorts`); **Haldane Station** orbits Kelvaris. The stations, settlements, mission boards, combat
zones and signal sources that were there are unchanged (`tests/kelvaris-nyxar.test.mjs`), and no save version changed.

**Their liquids** (stage W4: `src/flight/lakes.js`, `gpu-lakes*.js`; `tests/kn-liquids.test.mjs`). **Nyxar** has a small
sea and eight methane-ethane lakes round its north pole, dark and nearly black with depth, with slow waves of 0.2 to
0.4 m (some lakes are a mirror). **Kelvaris** has ten fields of sea ice crossed by leads: open water, frazil and pancake
ice, stretches frozen over. The ice within 25 m of a crack is thin: the Beetle won't drive onto it and a ship is held
over it (breaking through is later). The Beetle wades a lake to 1.2 m as anywhere. A hull floats by the liquid's density,
so with today's float ratings every ship sinks in methane (one number, `floatRho` in `liquid.js`, changes that). The
look is the graphics card's alone; the processor renderer draws the flat ground there. Pictures:
`docs/worlds/kelvaris-nyxar/liquids/` (`node tools/kn-liquids-shots.mjs`, `--realgpu`).
Map shots: `docs/worlds/w1/` (`node tools/worlds-w1-shots.mjs`).

**Their looks, skies and weather** (stages W2 and W3; on the graphics card). From orbit **Kelvaris** is blue-white ice
with smooth frozen seas and its sea-ice fields where the flight finds them; **Nyxar** is tan and amber under its haze,
with dark dune seas round the equator and its near-black lakes in the north. Kelvaris's sky is pale steel blue with a
thin white horizon, Nyxar's amber darkening to brown. The giant each goes round is seen through the air at its true
size and phase; on Nyxar it shows softly through haze, cloud and fog at all times (`src/flight/gpu-alien-air.js`,
which also grades the light near the ground). Each world has weather knobs on its record (`weather`: a share for each
cloud genus, humidity, cloud base, wind and pooled fog; `src/flight/weather.js` `weatherKnobsOf`, and the same numbers
on the card). Pictures: `docs/worlds/kelvaris-nyxar/`. The giant on Saturn's stand-in look is unchanged.

**The Frosthorn and herds by species** (stage W5; `src/flight/herds.js`, on the graphics card only). Kelvaris has its
first animal: a shaggy, ringed-horned grazer 2.5 m at the shoulder, in herds of 4 to 10 that walk, graze with their
heads down, and run from the Beetle (45 m), a ship (90 m) or someone on foot (18 m), then walk back. They keep off
liquid and thin ice (by 25 m) and slopes over 28 degrees, fade in at 900 m, and come from the world's seed and the
clock, so nothing is saved. The model is `tools/blender/frosthorn.py` (12,700 / 1,390 / 396 triangles, a 1024
texture), exported to `assets/fauna/frosthorn/` and packed by `node tools/model-import.mjs frosthorn`; its walk, run
and graze are `src/fauna/frosthorn-rig.js` (16 rigid parts posed on the card). Another species is one record in
`SPECIES_HERD`. Kelvaris no longer has the generic green trees. Shots: `docs/worlds/kelvaris-nyxar/fauna/`
(`node tools/frosthorn-shots.mjs`, `--realgpu` for the card).

**The animals of the generated worlds** (fauna pass, `docs/fauna/README.md`; on the graphics card only). The plain box beasts of every
world with life of its own making are, on the card, detailed animals now: each world's seed picks three herd species (a large grazer,
a long-legged browser, a small six-legged runner), a flier and, with seas, a shore animal, from five Blender families
(`tools/blender/wildfauna.py`) with their options (horns, crests, tusks, a mane), proportions and colors. The herds keep their places,
counts and walk exactly; flocks wheel over the ground and shore animals swim in the shallows and lie on the beaches. Feet stand on the
slope, the Frosthorn's too, and every species is made ready a slice a frame on the approach, so its first sight costs nothing. The
processor draws the boxes as before (`?wildfauna=0` brings them back on the card). Mavis 1102's creatures are untouched and pinned
(`tests/mavis-fauna-pin.test.mjs`). Your own creature from Blender: `tools/blender/export_fauna.py`, the README's "Your own creatures".

**A giant's clouds flow** (`src/flight/giantflow.js`), every giant's, Mavis 1102's, the Sun's four and the
generated ones. Each has one field of winds: its jets, its storm and a few smaller ovals turning as vortices, and
along the band edges where the jets shear hardest, rows of Kelvin-Helmholtz curls that roll up, slide along and
die away one by one. Its face is drawn from that one field:
- the bands are combed into fine streaks along the flow, never under 2 pixels across, so they don't shimmer as you
  turn, and their lengths, the billows and a slow warp of the streamlines are carried along by the winds, the old
  ones let go and fresh ones taken up so smoothly that nothing jumps;
- the colors are where the air came from: each band's own colors, from its painting, bent round the storms and
  rolled up with the curls, so it's one ball of gas, not a painting with texture laid over it;
- the storms turn (Jupiter's Great Red Spot turns its red with it) and sit where the weather has them, the storm
  you see from orbit the one its lightning and its winds come from; over the poles, the painting itself, turning
  as one (Saturn's hexagon);
- the light: a soft terminator, the limb darkened, a thin blue-white haze at the rim (Mavis 1102 keeps its violet
  haze and its orange limb), the storms' walls and eyes lit and shadowed.

The clouds run on their own clock: from far out about 1200 times faster than life, so you see them flow, and slower
the lower you are, at life's own pace 20 km over the tops, so the clouds you fly over drift with the wind that pushes
your ship. How far ahead of the mission's time they've run is kept with the flight and saved with it.

**On the graphics card** (RENDERER: GPU; `gpu-giant.js`, `gpu-giant-glsl.js`, `gpu-giant-draw.js`): a giant's face is a pass
of its own over the box its ball covers, composited into the raster by depth as the worlds' run is. The shader works out the
same field at every pixel instead of on the processor's grid of four (the label of the streamlines with the jets' meander,
the vortices and the cat's eyes, the two phases of carried noise, the colors by streamline, the storm's painted paint, the
poles' painting, the streaks down to 2 pixels across from how fast the label changes across the screen, the relief's light
and its shadows along the star's direction, lightning, the glow of its own, the air's halo round the limb); everything
it reads is giantflow.js's own data, packed once a frame (the phases, vortices, chains and the time's turns in a uniform
block, the label and the colors by streamline in two float textures, the painting in the worlds' layer), so the same
look parameters and the same deterministic clocks give the same face. It is weighed against the processor like the
worlds' run (`worthSending`: `COST_GIANT`; a software card, where the pass is no quicker, stays the processor's), and
where the card is lost or its shader won't build the processor draws the giant in the same frame. A ringed giant (Sol's
Jupiter has a faint ring) takes its rings to the card in the same pass (*Rings on the graphics card*, below); where the
card has no ring pass (its shader won't build here) the ball is the card's and the rings the processor's, laid over it as
before. What stays the processor's: the air you're down in. `node tools/gpu-parity.mjs giant` compares the card with
the processor (the face at every pixel as the card draws it, and as the game flies it) for Jupiter over its Red Spot,
Jupiter far, Saturn without rings, a generated giant, Jupiter with the star behind it (its thin haze lit from behind,
*Forward scattering*, below) and the terminator, at 1x and 2x: on SwiftShader the card is within 2
levels at 84-99% of the pixels against the every-pixel processor, within 8 at 97.4-99.98% and within 24 at 99.9%
or more (pictures in `docs/gpu-giants/`). The benchmark's *gas giant close* case runs on the card too.

- **A giant's air, stages 2 to 5** (card only; 1X HIGH is the picture they are made for; `gpu-air-glsl.js`, `gpu-cloudmap*.js`, `gpu-air.js`; `tests/gpu-giant-stages.test.mjs`; pictures in `docs/gpu-giants/stages2-5/`,
  made by `node tools/giant-stages-shots.mjs`, `--realgpu` on a card). *Light inside:* the star's light reddens and dims with depth under the decks, towers shade what is behind them, and lightning (the face's own storm cells, your
  bolts and flickers in the clouds round you) glows inside the decks. *Relief:* convective towers, the bands as decks at different heights, a thin high veil to fly under, less of it the higher you are. *One field:* the face's own
  shader draws its colors and cloud heights into a map under you (three nested squares, a strip redrawn a frame), and the march reads it, so what you see from orbit is what you fly into. *Wisps:* threads of cloud near the eye,
  carried on the wind and streaked by your speed. `post.giantAir2 = false` draws the air as it was ported from the processor (the parity page does). `c.air.depth` (`atmosphere.js` `giantDepth`: pressure, depth 0..1, daylight,
  danger 0..1) is there for the Redline Burn to come; nothing uses it yet.

**Rings on the graphics card** (RENDERER: GPU; `gpu-rings.js`, `gpu-rings-glsl.js`, `gpu-rings-draw.js`): the ring disc, the
far and the medium view (the rocks you fly among up close are meshes, and stay as they are), is drawn on the card for every
ringed world: Saturn, Jupiter's faint ring, Uranus's eleven narrow rings, the rocky ringed worlds (Haumea, Quaoar, Chariklo,
a generated world's) and a generated ring. The shader is render.js `sphereFill`'s ring step for every pixel: the ray against
the equator's plane, the opacity from celestial.js `ringProfile` (a real ring's bands and gaps summed over the radii a pixel
spans there, so the Encke Gap is a dark line from afar and a lane near; the grain of ringlets as a pixel gets finer; a
generated ring's noise bands) times 0.9, faded in over the first 6 to 96 km of distance, times `ringletK` (Mavis 1102's
2,023 ringlets), the band's tint at 0.5 + 0.5 |cos| of the light on the plane or 0.12 inside the world's shadow (a cylinder
of its radius along the light), laid over what's there by the opacity, the ring's depth kept where the opacity is over a half
so the near half lies in front of the ball and the far half behind it, and nearer worlds, as in the worlds' pass. The tint
is lit as *Forward scattering* (below) says (the lit face, the unlit face, the dust's glow), and the card shades the ball
under the rings' shadow from the depth the ball left. The profile goes up as a one-row float texture (a band a texel, its tint
a texel `MAX_B` on and carrying the band's dust fraction in its fourth number, a gap after those with the opacity of the
band it cuts; 32 bands and 16 gaps at most, a ring with more stays the processor's) and everything else in a small uniform block of the world's radii and the view's axes, so nothing
depends on the picture's size (it is drawn at 1920 x 1080 as at 320 x 180). It isn't a trip of its own: the ball's pass
(a giant's, or the worlds' run, where a ringed world ends the run) draws the rings over what it just left in its textures
and the box is read back once, so a ringed world is **one read-back** for ball and rings (`stats.gpuReadbacks` counts the
trips a frame takes); the processor's ring-only pass over a giant is skipped when the card draws the rings. Written to draw
into any frame the passes share (it reads a color and a depth texture and writes the same two). Where the ring shader won't
build (or the card is lost, or a trip fails) the processor draws ball and rings in the same frame, exactly as SOFTWARE does.
`node tools/gpu-parity.mjs ring` draws thirteen shots both ways (`--ring-scales 1,2,6`, 6 being 1080p; `--ring-shots DIR` for
the pictures in `docs/gpu-rings/`): Saturn from the lit side, the unlit side, edge-on, with the star behind it (from the
unlit side, as Cassini saw it: `saturnBehind`) and with the world's shadow across the rings, close to the plane; Jupiter's
faint ring, and again backlit (`jupiterBehind`, a dusty ring seen toward the star); Uranus; Haumea and its shadow; the Moon with a
ring put on in front of the star; a generated ring; on SwiftShader the card is within 24 levels at 99.9% or more of the
ring's pixels against the processor, within 2 at 97.5 to 100%, and the rings' own pass alone (the card's ball with the
processor's rings against the card's both) is within 2 levels at every pixel of every shot (to two decimals, 100.00%). The benchmark's *ringed
world* case runs on the card too (no longer a processor-only baseline).

**Forward scattering** (`src/render/scatter.js`, `ringlight.js`): fine dust throws most of the light it catches on nearly
straight ahead, so a faint dusty ring seen with the star behind it glows while a dense icy one, which blocks the light
rather than passing it on, goes dark: Saturn's rings as Cassini saw them looking back at the Sun. One file holds the
numbers and the steps; the processor (`render.js`, `menurender.js`) and the card's shaders (`gpu-rings-glsl.js`,
`gpu-giant-glsl.js`, which take their constants from it) read it, and `tests/forward-scatter.test.mjs` checks they agree.
- *The phase function* is Henyey-Greenstein, `p(g, c) = (1 - g²) / (4π (1 + g² - 2gc)^1.5)` (c the cosine of the angle the
  light is turned through; normalized over the sphere), taken relative to side-on light (`hgRel`: 1 at 90°, 18.9 times the
  isotropic value straight on for the rings' g = 0.7), so a picture whose eye is not looking toward the light is exactly
  what it was: `fwdBoost(g, k, c) = 1 + k max(0, hgRel - 1)`. g: ring dust 0.7, belt dust 0.65, a blast's smoke 0.6, a
  giant's haze 0.6, the nebula's haze 0.55.
- *Each ring band* has an opacity k (the profile as drawn: `ringProfile` times its fade and ringlets), standing for an
  optical depth tau = -ln(1 - k) (k held under 0.98: B ends near 4), and a dust fraction df: `dustFrac` where `data/sol.json`
  sets it (the F ring, 0.6), 0.92 for the bands marked `dust` (Jupiter's halo, Saturn's D, G and E rings), else read from the
  band's real optical depth, 0.9 exp(-tau / 0.05), so the thinner it is the dustier (Jupiter's main ring 0.9, Neptune's thin
  rings 0.85, Saturn's C ring and Cassini Division 0.1, the A and B rings and Uranus's narrow ones none). A generated ring (and Mavis
  1102's, which has no bands) has 0.9 (1 - k)^1.5 from its opacity: its thin parts are the dusty ones. Only the ice's share,
  tau (1 - df), blocks light.
- *The lit face* (the eye on the sun's side of the sheet) is the old 0.5 + 0.5 |cos| of the sun's height over the sheet,
  brightened near zero phase by the ice's opposition surge, 1 + 0.3 (1 - df) exp(-(α / 0.09)²), α the phase angle in
  radians (gone by 15°, so Saturn from the usual menu angle is what it was, to within 1% of its ring light).
- *The unlit face* (the sun on the other side) passes only what comes through: (1 - df) (0.03 + 2 tau exp(-tau / mu)) plus
  0.3 df of the lit face's light, mu the sun's height over the sheet: B (tau 4) is next to black, the C ring and the Cassini
  Division glow faintly, the A ring in between, thin ones brightest.
- *Forward scatter*, on either face, is light added over the blend: 0.22 df k (hgRel(0.7, c) - 1) exp(-tau / mu) times the
  tint, c the cosine between the sun's direction and the eye's ray. Looking toward the sun through the faint rings of Jupiter
  or Saturn, the dust blazes (the halo and main ring, G, E, the F ring's veil); looking away it adds nothing.
- *The planet's shadow on the rings* is as it was (0.12, no sun left to scatter). *The rings' shadow on the ball* is new:
  for each sunlit point of the ball the sun's ray is followed to the ring plane, the opacity there read from the profile, and
  `0.85 (1 - exp(-tau (1 - df) / mu))` of the light taken away: dark bands under B, a faint one under C, a lane under the
  Cassini Division, none on the night side or where the ray misses the rings. On the processor it is in the ball's pixel
  (`ringShadowOn`) and, for rings laid over a ball drawn already (the card's ball with the processor's rings), in the
  rings-only pass from the depth the ball left; on the card the ring pass does it from the depth, so the worlds' and the
  giants' passes are untouched.
- *Elsewhere*: the nebula scene's haze (menu scene 20) is lit by each young star by `fwdBoost(0.55, 0.3, c)`, c from the star
  through the layer's point to the eye (the haze glows round the stars behind it); the dust among a ring's or belt's rocks
  (`render.js beltHaze`) is a sunward glow added over the picture, as thick as the rocks drawn (a hazardous site's 1,500 rocks
  against a quiet ring's 100 to 400) and as deep as the ray runs to what is drawn (8 km at most); a ship's blast (`boom`)
  lights its smoke from behind when the star is behind it; a gas giant's thin haze past the limb is brightened by the star
  behind it (`fwdBoost(0.6, 0.06, c)`, giants only, the same in `gpu-giant-glsl.js`) and its rim color is added on the limb
  itself (0.01 of the lobe). Planets' air, seas, clouds and storms are untouched.
- `node tools/gpu-parity.mjs ring` and `giant` cover the card against the processor for all of it (the `saturnBehind`,
  `jupiterBehind` and `giantBacklit` shots). `node tools/scatter-shots.mjs DIR [--off]` draws the belt site sunward and away
  (`--off`: before), the pictures in `docs/forward-scatter/` (before and after: Saturn lit, unlit and backlit, Jupiter's dusty ring
  backlit, the nebula scene, a belt site looking sunward; 1x is the raster, 3x the same picture at three times the size).

You can fly down into its air, as into any gas giant's. Drop out of gravitational cruise above it
and fly down. Its clouds become layers you fly among:
- a thin blue-green haze high up;
- the red main deck, its gaps opening as you come down to it, its tallest tops catching the light;
- a darker deck under that;
- far below, a dim floor at the deepest a hull can be taken.

The air thickens to a fog in the cloud and below it. The rings still show overhead through the gaps, and in the storm
lightning now and then lights the cloud round you.

The HUD shows:
- PRESSURE: the pressure against what your hull is rated for (8 bar as standard);
- WIND, which pushes you along the bands, or STORM in the storm;
- HULL STRESS, once you're past your hull's rating: the hull takes damage, so climb;
- SKIMMING FUEL while the scoop fills your tank from the air.

**Sagan Spire**, an aerostat station, hangs in Mavis 1102's air 18 km over the cloud tops (about half a bar), at a calm
latitude north of the storm, holding station against the wind. It's the cloud spire of your concept, built in detail:
- a ribbed, oblate lifting envelope, weathered off-white with rust running down it, hazard panels, two girder belts
  with running lights, lightning arrestors round its crown and hanging round its rim, a mast with a beacon;
- wind rotors on the rods hanging round its rim, small three-bladed ones, each turning at its own pace;
- the envelope isn't joined to the tower: the station hangs from it by its tension cables alone, open sky between the
  envelope and the tower's capped head (you can fly through the gap);
- an industrial tower banded in hazard yellow, its windows lit, pipes up its sides;
- a ring deck at its middle, the promenade's two rows of lit panes in its canted wall;
- four round pads on trussed arms, each with its touchdown ring, cross and rim lights; on each arm a plated platform
  from the ring deck out to the pad, flush with it, railed and lit, with the tube head at its end that the boarding
  tube runs out of;
- a ring of gas tanks under the deck, and a ribbed intake funnel reaching down toward the storm bands, glowing in its
  mouth.
Its small parts (cables, ribs, panes, lamps, bracing) draw within 4 km. It's marked on the HUD from anywhere near
Mavis 1102. Its tower, deck, funnel and envelope are solid.

It's big: its pads are 290 m across, room for the biggest ships. It's in the Navigation and Contacts lists (dock from
Contacts too). Down on its pad uncleared, you're told to request docking or lift off; stay a minute and you're fined
500 cr, and a minute more brings a bounty and security. There's no going outside up here: the hatch stays shut.

Docking there: within 8 km, request docking (`B`) and it clears you for a pad (its ring lights blink, and the HUD
marks it). Come down on it gear down, slow and level. A sealed boarding tube runs out along its gantry from the pad's
arm to your ship; in four seconds it's sealed to your airlock, the pressure's equal, and you're docked: the port's menu
comes up, with its services (a port of its own, with its own board, market, outfitting and the rest). Never out in the air. Lift off
(`Shift`+`L`) and the tube draws back. Through the tube is its own concourse, the **Ring Promenade**
(`src/walk/promenade.js`): a promenade wrapped all the way round the station's core, walked as one curving hall. On its
inner wall, a weathered off-white airlock gate in a hazard-yellow frame for each pad, its number lit over it, each one
facing its own pad; along its outer wall, tall canted windows the whole way round, leaning out over the cantilevered
pads and the clouds (the real view: the pads, the ships coming down onto them, your own on yours, the cables climbing to
the envelope). Between the gates, the port's counters: the contracts terminals, the Updraft (a long bar on the
best side of the ring; a drink buys a rumor), the market stall and the outfitter, the crew board by the lounge's
benches, planters of ferns and citrus. Its people work its counters, wait by the glass, and walk the ring. E at your own
pad's gate takes you back aboard; the others are shut. DISEMBARK on the port's menu (or CONCOURSE in the services), or
the airlock, takes you there.

It has traffic of its own: every couple of minutes a ship drops out of gravitational cruise high off to one side, flies in
along a pad's arm, slows over the pad, turns to face out and sets down, gear down. It stays a few minutes, lifts,
turns about over the pad and climbs away out along the arm, then jumps out. Near enough, you hear the spire clear
them in and out. They're on the radar, in Contacts, and can be targeted. The pads go round in turn, so no two
ships share one, and the pad you're given is one none of them wants soon (if all four are spoken for, you're told to
hold off and ask again).

**Air samples**: a giant's air is work too. Contracts (an aerostat's board is mostly these) ask for a sample of the
gas at a band of pressure: the upper deck (0.8 to 1.5 bar), the storm deck (2 to 4) or the deep (5 to 8, near what most
hulls are rated for). Get down to it, put the cargo scoop out, and hold there until the sample's full (the HUD counts
the seconds), then climb out and hand it in.

**Points of interest** (`src/flight/poi.js`): every system has a few signal sources off its worlds, in the Navigation
list and dropped out at from gravity drive like any signal: a survey satellite, still reporting; a debris field from a
faction war, dark wrecks tumbling with their materials adrift to scoop; an escape pod with someone in cryo, to scoop
and carry to a port; a distress call, a ship gone dark with its cargo drifting free. The first time you come within
10 km of one, what's there to take is set adrift and it says its piece on the comms.

**Huygens Carrier** (`src/flight/carrier.js`), Mavis 1102's second aerostat, rides lower (14 km over the cloud tops)
at the storm's northern edge, its deck along the wind. It's the twin-envelope carrier of your concept: a long
steel-truss flight deck slung between two armored lifting-gas envelopes, each a ribbed cigar banded in orange with a
fin at its tail and a spike at its nose; four outrigger ducted-fan pods, their fans turning, holding it head to wind;
five pads down the deck's middle with their blast deflectors and elevator plates; a glassed control bridge under the
bow; and under the middle of the deck the Keel Gallery's windows, and the winch lines dropping a sampler pod far down
into the storm. Its pads land on like the spire's, its envelopes, deck and pods are solid, and it has traffic of its
own, coming in high along the deck from the nearer end and down onto its pads. Request docking within 8 km; a boarding
tube runs out from a tube head on the deck beside your pad.

Through it, down the pad's lift through the truss, is its concourse, the **Keel Gallery** (`src/walk/keel.js`): a
long hall under the deck whose sides are glass from the floor to the overhead, leaning out as they rise, so you lean
on the rail and look straight down at the storm deck. White-and-orange trusses overhead, departure boards at either
end, the lifts to the pads (two at each end, the middle pad's in the core), a spacer's coffee counter (the Ballast
Cup: coffee buys a rumor), the contracts terminals, the market stall, the outfitter, the crew board on the core.

**Lightning** in a giant's storms: from above and from orbit, storm cells flicker, lit from inside, brightest on the
night side. Down in the storm each bolt is grown as real lightning grows, by the dielectric breakdown model
(`src/flight/lightning.js`): the electric field round the forming channel is worked out on a small grid, and the
channel steps out a cell at a time toward where the field pulls hardest, so it forks and wanders as lightning does.
One number (η) sets its shape, and each bolt gets its own: low, a bushy tree; high, one long stroke; between, the
forked bolt you know. You see it happen: the faint leader stepping out over a few frames, then the return stroke
blazing down the struck path, then a few flickering re-strikes down the same channel. A bolt reaches down through the
cloud, or a crawler webs out sideways across it; now and then there's only the flash, the channel hidden in cloud.

**Thunder** follows, worked out from each bolt's own channel. The whole channel cracks at once, but each stretch of
it is its own distance from you, and its sound reaches you at its own time: a stretch side-on to you arrives all
together, the loud clap; one running away from you arrives a bit at a time, the long roll; the far end last. Sound
is quick in Mavis 1102's hydrogen and helium air (about 900 m/s, near three times Earth's), so count the seconds
from the flash and that's roughly the distance in km. The air takes the high notes first: a near bolt cracks before
it rumbles, a far one only rumbles. Heard through the hull, duller.

Sagan Spire is on the system map too, in Mavis 1102's close-up: pick it for what it is, target it, or zoom into it
for its own view, the aerostat turning over the giant's clouds.

**Mavis 1102's fauna** (`src/flight/fauna.js`; each kind's shape under `src/flight/fauna/`, from its sheet in
`assets/concepts/fauna/`) lives in its air, each kind at its own depth:

- **Aero-glint** (0.1–0.5 bar, high over the clouds): the adults are huge, golden jellyfish 56 m across, a gas-filled
  cap over iridescent feathered sails and long spore-beaded tentacles trailing far below, glittering as they pulse.
  Their spawn are tiny at birth, 15–30 cm, released by the hundreds since so few live: clouds of glittering specks
  drifting off round each adult, thinner the farther they've gone. Some swarm round Sagan Spire, an adult a couple of
  km off.
- **Vesper Ray** (0.6–1.4 bar, the cloud deck): 9 m across, two crescent lift bladders curling round veined sails, a
  spiny body between them, filter combs hanging under, two rudder sails trailing. In pods of three to seven, wheeling
  slow circles; a pod below each aerostat at the top of their band (under Sagan Spire, about 6.5 km down, at 11.5 km), within about 1.5 km of the point under it. Now and then one gives its
  contact call, a low two-note moan.
- **Keelhook** (3–7 bar, only in the storm): a 3 m armored body under golden wave fins, two great curved claws at its
  head, rows of small hooked grappling feet. It grips hulls: fly slow near one and it latches on, a drag on the ship
  and a slow wear on the hull. A boost shakes them all off; a hard run tears them off one by one; up out of the thick
  air they let go.
- **Knockbell** (8–18 bar, the lower clouds): 4.4 m, **your Blender model** (`assets/fauna/knockbell/`, the handover `KNOCKBELL_HANDOVER.md`): six tiers of
  wavy resonant vanes on a stem, antennae at the crown, a balance weight growing out of the foot. Open, feeding, it's a stack of mushroom caps; shut,
  diving, a green pinecone. It moves as you decided: knock 1 snaps the vanes shut in 0.12 s and jets it upward; it coasts up shut for a second; knock 2
  snaps them open in 0.12 s (overshooting to 1.08, settling over 0.6 s), checking its rise; then it drifts open, sinking slowly, for a while that differs
  each time, and sometimes repeats the pair 1.8 s after the first to climb higher (a pair climbs about 1.2 m, a repeated one about 2.7). The tiers follow
  each other by 0.025 s, the top first; the stem squeezes at knock 1 and stretches at knock 2 (ringing on), sways, and leans while it's shut; the rim of
  an open tier waves. **The double knock is those two snaps**, one hollow thump each heard through the hull (the first a touch firmer), about a second
  apart; it has no other call. Its nodes glow green by your formula (dim shut, bright open, a slow pulse), a light of their
  own: in the dark of the deep they're seen as points of green, and the light they shed into the cloud as a soft green
  glow round it, out to 6 km, twice as far as its body; the thicker the air between, the fainter and wider the glow.
  *How it is drawn (card first):* two levels by distance (the nearest two that are over 60 pixels tall the full model, 12,490 triangles; the rest the light one,
  5,004), **posed by the card** (`src/flight/gpu-skin.js`, the models' vertex shader `F_SKIN`; written as a general fauna skinning path, the Knockbell its first *kind*, the other Blender
  creatures to come the same way with bones and morphs). A level's rest mesh goes up once as static data: the vertices carry a corner number, a corner table (a texture, four texels a corner:
  its rest point and bone, up to three morph deltas with the channel that weighs each) and the poly records. Each frame a creature costs **one block of 1 KB** in the skin table (the 15 bones'
  matrices `boneMats` works out, 18 morph weights (the six `shut_T` and, a tier each, the rim wave's two), the glow's brightness; about 12 microseconds of processor, the five-creature group 5 KB
  against 6.7 MB streamed before). The vertex shader poses each corner as the handover has it (the morphs in rest space, then its bone's matrix: children follow the turn, not the scale), a face's
  normal from three or four of its posed corners (the same as Newell's sum, so the flat-shaded look is kept) and the glow's color; the creatures of a level are **one instanced draw** with the rest of the
  models' pass, with the per-pixel air light, culling and levels as for any hull; no readbacks. The older way (the processor poses the corners each frame in `knockbell-pose.js` and streams them,
  about 0.8 ms and 1 MB a full creature) stays as the measuring stick: `?skin=cpu` in the address (`SKIN.gpu`). The block's layout and kinds: `SKIN_BLOCK` (`gpu-models.js`), `gpuSkinEntry` and
  `packSkin` (`gpu-skin.js`); `tests/fauna-skin.test.mjs` runs the shader's math from the card's own tables against the processor's pose; `node tools/knockbell-shots.mjs --parity` draws both and compares the pixels.
  The processor's raster (the legacy path) draws the light level at the frame of its opening. Imported by `node tools/model-import.mjs knockbell`
  (`tools/fauna-import.mjs`, into `src/fauna/data/knockbell.js`); the pictures are in `docs/fauna/knockbell/` (`node tools/knockbell-shots.mjs`, `dev/knockbell.html`).
  **The old procedural Knockbell is archived, not deleted**: `src/flight/fauna/archive/knockbell-procedural.js` (its mesh, its `knockbellOpen`, its old
  motion and its double knock 0.26 s apart). **To bring it back, add `?knockbell=procedural` to the game's address** (the developer's switch,
  `KNOCKBELL.procedural` in `src/flight/fauna.js`).

Apart from those at the aerostats they roam: a few live groups are kept round you, of each kind whose depth you're in
or near (by the air's pressure where you are), each somewhere in its band near your own depth and moving on its own:
the Vesper pods cruising as they wheel, the Aero-glints and the Keelhooks carried by the wind (the Keelhooks only in the
storm), the Knockbells slowly rising and sinking. New groups are made out of sight, past the air's reach for their
kind, on the side they'll come from as they drift and as you fly, so they come into view rather than appear; once
they're out of sight behind you they're dropped (never the one you've targeted, nor one with Keelhooks on your hull).
Flying through a band you usually meet its life within a minute or two: Vesper Rays commonly, Keelhooks fairly often
in the storm, Aero-glints often high up, Knockbells less often; hovering, they drift to you in time. They're the
session's own, not saved: after a load, new ones come. Each kind fades in out of the air over the last part of its
reach (an Aero-glint adult 12 km, a Vesper Ray 6, a Knockbell 3 and its glow 6, a Keelhook 2), and one too small to be a shape yet is
a dot as faint as it's small, so nothing pops in or out.

In the cloud deck the cloud hides them past a few dozen meters; below it, and above, the air's clear. Within 3 km
they're among the contacts (the left panel's CONTACTS) and can be targeted, their hologram moving on the dashboard as they do (an Aero-glint cloud
of spawn targeted as one).

There's no bottom to fly into: the pressure keeps climbing the deeper you go, and the hull is the limit. Each ship's
hull is rated for its own pressure (the Linnet 6 bar, the Courser 8, the Latchwing 9, the survey ship 10, the Kestrel
12; its PRESSURE on the ship's status panel). Outfitting sells stronger ones: a braced pressure hull (1.6 times the
rating), a deep-atmosphere hull (2.4 times) and an abyssal hull (5 times). Past the rating the hull gives way fast: a
little past it, a slow creak; half again past it, about ten seconds; twice it, about three. On Mavis 1102 a standard
hull's 8 bar is about 80 km below the cloud tops; an abyssal survey ship's 50 bar is about 200 km down, in the dark.

**The Redline Burn** (`docs/redline/README.md`). Deep down, the drive's exhaust pushes against the air's own pressure,
so its thrust falls away. Past where it can still hold the ship's weight (about 6 bar for the survey ship, some 63 km
down on Mavis 1102), flight assist loses its grip and the ship sinks. The HUD says SINKING, shows the ESCAPE MARGIN and
draws the ESCAPE vector. Only there, R (on a pad, B held with Y) lights the Redline Burn:
- every bit of thrust goes down the nose, several times the drive's own;
- it drinks fuel at 8 to 15 times the main drive's rate, and the heat climbs fast;
- past the redline gauge's damage line, the thrusters, the coils and the plant are named as they overheat, then damaged;
- the autopilot holds the vector until the air, a storm, a damaged thruster or a guidance failure is too much for it,
  and then you steer;
- neglected, the ship tumbles. Cut the burn and counter-steer to get it back. Only a tumble under the burn with the heat
  near its limit tears the ship apart;
- SHIFT+R (B with X) vents it at a cost.

Green on the margin means a clean, well-steered burn gets out; red says why it can't.

**The Sun's worlds** have real looks (`src/render/looks.js`, a registry of looks by name; a body takes one by its
`look`, as `data/sol.json` names them). Each is painted at the game's own texture resolution (384 × 192, about a
degree a texel), so it reads at a glance:
- **Jupiter**: cream zones and red-brown belts by their real latitudes, the North and South Equatorial Belts darkest,
  their edges churned; the Great Red Spot at 22°S in its pale hollow, white ovals along 40°S, Oval BA, dark blue
  festoons along the North Equatorial Belt with white plumes between, white rifts in the belt west of the spot.
- **Saturn**: muted butterscotch bands and the north polar hexagon at 78°N, blue-gray inside it round a dark eye.
- **Uranus** a pale cyan, nearly featureless, its north pole hooded brighter; **Neptune** a deep blue with the Great
  Dark Spot and its bright white companion clouds, the Scooter, the second dark spot and bright cirrus. Their clouds
  flow (above, under Mavis 1102), each giant's streaks and billows its own strength (Uranus's faint, Neptune's and
  Saturn's muted, Jupiter's full), each keeping its own colors.
- The giants fly in their real weather too: their jets (Jupiter's strongest at 24°N, Saturn's 400 m/s equator,
  Neptune's retrograde one) and their storms (the Great Red Spot an anticyclone turning anticlockwise).
- **Venus**: its whole sky clouded yellow-white, the dark Y of its cloud tops faint across it, and its air glowing at
  the limb (any world with a look and a crushing atmosphere glows so); under the clouds its ground is dark basalt.
- **Titan** an orange haze hiding the dunes, Xanadu and the methane seas beneath.
- **Earth**: its real continents, from a map (below), with forests, steppes, deserts, tundra, the ice sheets, the
  pack ice, snow on the high ranges, the seas shaded by their depth, and its clouds drifting over them (the tropics'
  towers, the clear subtropics, cyclones winding in the storm tracks). Its seas are the map's: the water you see is
  the water you can't land on, and settlements stand on dry land.
- **Mars**: rust, its dark markings (Syrtis Major, Acidalium, Erythraeum and the rest), Hellas and Argyre, Olympus
  Mons and the Tharsis volcanoes, Valles Marineris, the polar caps (the north's spiraled); a butterscotch sky.
- **The Moon**: its maria where they are, bright cratered highlands, Tycho's rays across the near side, Copernicus,
  Kepler, Aristarchus, dark-floored Plato and Grimaldi. **Mercury** gray and cratered, Caloris, rayed Hokusai.
- **Io** yellow sulfur with black volcanoes and Pele's red ring; **Europa** cracked ice under red-brown lineae, its
  trailing side stained; **Ganymede** dark and light terrain; **Callisto** dark and thick with craters, Valhalla's
  bright middle; **Amalthea** red.
- **Mimas** with Herschel; **Enceladus** white with its four tiger stripes; **Hyperion** a sponge; **Iapetus**
  two-toned; **Miranda** with its racetrack coronae; **Triton** pinkish under its south cap and dark streaks,
  cantaloupe terrain to the north.
- **Pluto**: its bright heart, Tombaugh Regio, on a reddish-tan world, the dark red Cthulhu along the equator;
  **Charon** gray with its red polar cap, Mordor Macula; **Ceres** dark with Occator's bright spots; **Vesta** with Rheasilvia and its
  equatorial troughs; **Haumea** bright ice with a red spot; **Eris** and **Makemake** bright; **Gonggong** and
  **Sedna** red.
- The many small bodies take one of three shared looks, each body its own from its id: `asteroid` (stony, dark,
  metallic or icy by its type), `icy` (the middling icy moons, a few by name: dark Umbriel, Oberon's dark-floored
  craters, Dione's wisps, Tethys's chasm) and `comet` (a nucleus as dark as soot).

The real craters (Tycho, Herschel, Caloris, Occator...) are stamped in the ground where the texture paints them.
Every texture's north is the pole on the ecliptic's north side (the IAU's, for the planets and their moons), so
Venus and Uranus turn backward under theirs, and so do Triton and Uranus's moons, which go round backward; Pluto and
Charon, mapped by New Horizons with the other pole north, are turned over to match (Pluto's heart lies south of its
equator here). The maps paint each world in its color first and its texture as soon as it's built, one between frames,
so opening the system map in Sol never stalls on its hundred textures.
A look's texture is the same in any system (it's seeded by the look's name). Mavis 1102 and Damian 1020 are looks
in the registry too, painted exactly as before.

**Earth's map** (`src/render/earthmap.js`, 14 KB) is made by `tools/earth-map.mjs` from Natural Earth's
public-domain vectors (land, lakes, glaciers and ice shelves, the sea deeper than 200 m and 3,000 m, and the named
regions: deserts, steppes, basins, ranges), rasterized to a 384 × 192 map of sixteen kinds of ground and water and run-
length coded, so node and the browser have it with nothing fetched. Land, ice, lakes and depths are Natural Earth's;
the kinds of ground are the tool's approximation (latitude belts, each continent's dry interiors and wet coasts, the
named regions). The map is laid out as the textures are: row 0 is the south pole, column 0 the prime meridian
(Greenwich), longitude growing east. So for Earth, and for every look painted from real positions (the Moon's maria,
Mars's markings, the moons' craters), texture longitude 0, along the body's `e1` axis at spin 0, is the prime
meridian: the system's builder turns the body so that it faces where it should (for a locked moon, longitude 0 faces
its planet).

A settled system has its ports by how many people live there: at the edge of
a settled region, a station and perhaps a settlement; toward its heart, up to
four stations round the giants and big worlds within reach, and up to four
settlements on the worlds that can take them (a frontier outpost keeps its one
station). Each is a port of its own, with its own board and market. Flying
about the system, the station you're nearest is the one you deal with: fly
well nearer another and its traffic, its guns and its pads are the ones about
you (a pad you were given at the other is off), and the target goes with it.
The others show as specks with their beacons until you come close.

The system is lived in. Every couple of minutes a ship drops in from
hyperspace, gravity-cruises to the station, flies the slot and sets down on a pad.
It stays a while, then leaves and jumps out, and the station's traffic control
talks to it and to you on the comms. Other pilots are about their own business
in gravitational cruise between the station, the settlement and the worlds; at those
speeds a ship is far too small to see, so each shows as a shooting star with a
dusty tail along its course, and you can target it to read its errand. The settlement on the ground (where there
is one) has its own pads: ask it for one (`G`) and set down.

**The port's menu.** Docked at a station, down on a settlement's pad or sealed to an aerostat's boarding tube, the
port's menu comes up on the console by itself, in the middle just above the dashboard, with a short fade
(`src/flight/dockmenu.js`). Its frame names the pad and the port. Along its top are four tiles, each with what it costs
or that nothing's needed: REFUEL (a drop: the cost to fill the tank, or FULL), REPAIR (a wrench: the cost to mend the
hull, or 100%), RESTOCK (a round: the heat sinks, chaff and shield cells, and a kinetic weapon's rounds, made up at the
same prices as on docking, or FULL), and the hangar's lift back up to the surface (an arrow up in a ring), off for now:
it comes with station hangars. A tile with something to do has a lit notch; one that can't be done (nothing to do, or
not the credits for it, its cost in red) is grayed. Under the tiles a line says what the pick does, and then what it
just did. Below are STATION SERVICES (PORT SERVICES at a settlement), which opens the services with the missions to
hand in counted beside it; LAUNCH, as the launch key does (the docking computer flies you out where it's on); and
DISEMBARK, down the gangway onto the concourse (an aerostat's promenade or gallery), grayed at a settlement, which has
none. The pick starts on the services each time the menu comes up at a port. The arrows or `W` `A` `S` `D` step through
it (along the tiles, down to the list and back up to the tile you left) and `Enter`, `Space` or `E` chooses; while it's
up those keys are its, not the ship's, and the rest (free look, the view, the panels, pause) work as ever. On a
controller the D-pad steps it (alone: with B, X or Y held it's the ship's combos, as ever) and A chooses (on its
release, so A with the D-pad still cycles the targets); the D-pad's power and A's target ahead wait while it's up. The
mouse lights what it's over and a click chooses, with the menus' click. Free look fades it out quickly (about a fifth of
a second) and leaving free look brings it back; it's away while a panel, a map, the help or the pause is up, and goes
as you launch or disembark. There's no key to press for it any more: Start pauses, as anywhere; with the menu away in
free look, `Enter` or Start still opens the services. The services:
- a missions board: courier and passenger runs between the two ports, surveys
  of a world, salvage of a canister drifting off one (gravity drive drops you
  out beside its signal), and core samples from a marked spot on the ground
  (a job for the rover)
- your missions in hand
- refueling (gravity drive burns fuel, the thrusters don't)
- repairs (knocks on the station and hard landings dent the hull)
- your record: credits, rank, standing with each faction

Every view of the system map but a port's own (the chart, the orrery, the 3D view and a world's close-up) has a
selector locked at the middle of the view, as the galaxy map's sight is (owner, 2026-12-31; `src/flight/mapsight.js`,
shots in `docs/hud/map-select/`): a small round sight that never wanders the screen. The sticks (on the chart and the
orrery either stick; `Shift` and the arrows; a drag) move the view under it, and what comes under the middle, a world,
a moon, a station, a settlement, a belt, the companion, is picked, the sight splitting and bending into the four corner
brackets round it (it snaps from up to 10 px off, or a big thing's size and 6 px). Let the stick go on something and
the view glides to put it right under the middle. A pick made some other way (the D-pad, the bumpers, the arrows, a
click, a bookmark) is held while the view brings it to the middle; the sight is a ring till it arrives. The mouse picks
what's under the pointer, as before, and the view then recenters on it. In a world's close-up the selector never picks
the world itself, only what's round it: over the ball, or over nothing, it stays a plain ring and the panel goes back to
the world's facts (LB and RB still step to the world). To plot a course there, hold A: a ring fills round the pick as on
the galaxy map, and held its second, the course is set (on what's targeted already, the hold clears it; on nothing,
nothing). The keyboard holds Enter the same way.

That record is kept in the browser between flights. The navigation list (`1`)
has everything worth flying to, nearest first. The system map (`2`) is a chart of
the system: the star at the left (and its companion beside it, if it has one),
the worlds in a row out from it in the order of their orbits, belts among
them, and hanging down from each world what orbits it, as a tree: its
stations first, then its moons, each nearest first (a moon's own station
stems out to its right, beside it, the stub running through the moon's
number; several stations round a moon go down a branch of their own, out to
the right of the moon and then south, one a row, with the moons after them
moved down to make room). Each world goes by its name over it: Sol's by their
whole names (MERCURY, PLUTO), a generated system's by its letter (B, C), and
a moon by its own name beside it (MOON, CHARON) or its number (1, 2). Each
column is as wide as the names down it, and the names over it and the next,
need at the smallest zoom, so no name runs into another at any zoom. A
port goes by the first word of its name, or the whole name where two ports'
names start the same. A settlement isn't on a
stem: it's on its world's ground, so its world wears the people's dots, and
zooming into the world shows where it stands. Each wears what it is to a
pilot:
- landfall, a world with ground to set down on: a ring open at its foot over
  a little cradle
- people, a settlement on it: six dots turning round it in the faction's
  color, as on the galaxy map (a station round a world with nobody living on
  it, as round a gas giant, puts no dots on it)
- a station: a little picture of its kind (a drum, twin wheels, pylons, a spire, an
  orb, a cylinder, a rock, a patchwork); a settlement (on a world's own view):
  domes and a mast on the ground
- bookmarked: a ribbon; a mission goal: an orange diamond by it; you: a green
  arrow by what you're nearest

Two bodies that go round a shared center (their barycenter) lying outside the
heavier of them, rather than the lighter going round the heavier, are a binary
pair, and the chart shows them side by side, joined by a bracket over the two,
with a small diamond on it over their shared center and a dotted drop from it
to the line between them. Pluto and Charon are one: Charon has about an eighth
of Pluto's mass, so their shared center lies about 2,040 km from Pluto's
center, some 860 km out past its surface, in the space between them (Earth's
with the Moon lies 4,700 km from Earth's center, inside it, so the Moon hangs
under Earth as before). Charon stands beside Pluto on the row of worlds, its
name over it, and Pluto's small moons hang down Pluto's stem; Orcus and Vanth,
in the Kuiper belt, sit side by side on the belt's stem. In a generated system
a world and its moon make a pair where the rule holds (a heavy moon far out,
as Tau Ceti f's), the moon beside the world as Charon is, and a companion star
(tens to hundreds of AU out) makes one with its star: it stands at the star's
left, joined to it; one that didn't (a giant star swollen past their shared
center) would hang under the star. Both of a pair are picked as anything else;
the panel says it's a binary pair, with what, and where the shared center is,
and a world's own view marks it, on the line to its partner (SHARED CENTER).
The flight, the orrery and the 3D view still have the partner going round the
heavier one's middle.

The chart opens centered, the star whole at its left; belts and a
companion star (a second, distant star some systems have: it shows in the
sky as the brightest point) can be picked too. A faint grid lies behind it.
`+` `-`, the wheel or the triggers zoom it like a map: what's under the pointer
(the wheel), the cursor (the triggers) or the pick (the keys, where it's in
view) stays where it is on the screen, and the whole chart scales alike, across
as down, the names keeping their size. The wheel and the keys go a notch at a
time (each a quarter more or less, from 0.6 to 3 times), so a notch in and a
notch out come back to the same view. Zoomed all the way in, once more goes into
the world picked or under the pointer. The chart can be dragged till only its
edge is in view; the orrery zooms and moves about the same way.

The arrows (the D-pad) pick: left and right along the worlds, up and down a
world's stem. `Enter` targets, `B` bookmarks. Drag the chart (or the right
stick, or `Shift` and the arrows) to move it about; picking with the arrows
brings the pick back into view. Zoom into a world or a moon
(`Space`, the wheel, RT; a port zooms into its world) and it fills the map: a
ball turned from its own texture, lit from its star (the night side dim),
that you turn to see its ground (drag, `W` `A` `S` `D` or the arrows, the
sticks; left alone it turns slowly). Its axis runs out through the poles (N
and S), its equator is a ring round it, its settlements stand on it where
they are with their names, and round it run the orbits of its moons and its
station, each where it is now, and the arc of its own orbit, bending toward
what it goes round. A moon goes round in its own plane, as it does in flight:
near its world's equator (where the rings are), each a few degrees off it. Its
orbit is drawn in that plane, brighter just ahead of the moon, the way it's going.
A ringed world's rings are drawn as the flight draws them: banded, with their
gap, in the equator's plane, the world's shadow across them, the far half behind
the ball and the near half in front of it. Out to the rings' edge the view is
to scale; beyond it, distances are squeezed so the farthest moons fit. The chart
draws a ringed world with its rings too, seen from a little above. The panel beside it says what it is: its kind and a line
about it, its mass, radius, gravity, temperature, atmosphere, volcanism, what
it orbits, its year and its distance, its day, its tilt, rings, landfall, its
moons, and its signals once the scanner has resolved it. A selector floats
over the pick: `Q` `E` (LB, RB) step it from the world to its settlements, an
aerostat in its air, its stations and its moons, or click one (again to target
it); one round the far side turns the world to bring it round. A click picks
only what's round the world, the nearest within reach, never the world itself (a
click on the ball, or on nothing, leaves the pick as it is); stepping brings the
world back. A pick round the world is framed: the view's middle glides from the
world's onto it and comes in a step (half again as close, the world still in the
picture where it fits), and from then on follows it, so it stays put on the
screen as the world turns (by hand, or slowly when left alone) and as it goes
round its orbit. The world picked again, or the pick gone round the far side,
and the view eases back to the world in the middle. The panel then says what the
pick is, `Enter` targets it and `B` bookmarks it. Whatever passes in front of the
world (an orbit, the equator, a moon, a name) is drawn in front of it, and
behind it what's behind. Orbit lines (`O`) trace each world's path, and the
station's, in the view itself.

`+` `-`, the wheel and the triggers zoom, in toward the pick. Zoomed all the way
in, once more goes into it (a fresh turn of the wheel or a fresh pull of RT, as
on the chart; `Space` goes in at any zoom): a moon becomes the world in focus,
its own moons and ports round it, and a station, an aerostat or a settlement
opens its own view. The wheel picks what's round the world under the pointer
first, so it goes into that. The panel's line for a moon or a port says how
(`SPACE`, or RT all the way with a controller). Zooming out all the way (held, or
`-` once more), `Esc` or `Backspace` (B) go back one level: a moon's view to its
planet's, the moon still picked and framed there; a port's view to its world's;
a world's to the whole system.

A port's own view shows its model in 3D, drawn by the same software rasterizer
as the shipyard's turning ship and lit from the system's star. A station hangs
in front of its world (painted behind it as big as it looks from there, or just
its limb), turning on its axis as it does in flight; an aerostat floats over a
floor of its giant's clouds, banded along the wind; a settlement's pads, domes
and mast stand on a patch of its world's ground in the world's own colors, the
far ground fading into the haze where there's air. Turn it as you turn a world
(drag, `W` `A` `S` `D` or the arrows, the sticks; left alone it turns slowly)
and zoom with `+` `-`, the wheel or the triggers. The header names the system,
the world and the port; the panel says what it is as the world's view does (its
kind, faction, jobs and distance) and then the world it orbits, floats over or
stands on, how many pads it has (a station's by size) and its altitude.
`Enter` (hold A) plots to it and `B` (X) bookmarks it. There's nothing else to
pick, so the selector is put away.

The map's first look is kept as its other view: the orrery, the system from
above on a log scale so the inner and outer worlds fit, with moons, ports,
your mission goals and you. The third view is the system in 3D, to scale:
every world and moon where it is now and as big as it really is, the worlds'
orbits in the system's plane, the moons' in their own tilted planes, rings a
round number of AU out for the scale, your goals and you. The stars are 3D balls
too, each kind its own (`src/flight/sysmap-star.js`): an ordinary star a
limb-darkened, boiling ball (spotted when it's cool) in the color of its
temperature, in a corona that grows with the heat; a red giant or a carbon star
with coarse cells, a Wolf-Rayet star in a wide blue wind; a brown dwarf dim and
dark red, with next to no corona; a white dwarf a tiny, hard bright ball in a
bloom with four faint spikes; a neutron star a tiny bright ball with its two
beams along the magnetic axis, and a pulsar the same with the beams sweeping
round like a lighthouse (the one that points at us flaring the star); a black
hole a black ball with a photon ring, the disk's near half over it and its far
half bent up over the top (a lensed arc), brighter on the side turning toward
us. They're to scale, but never smaller than a few pixels, and zoomed in on they
grow to their true size, the beams and the disk with them. A wide companion
star is drawn too, out in the plane at its separation, and can be picked.
The star lights the worlds as before. Your ship is a small solid dart, lit like
the worlds, kept the same size, that points the way you are going: along your
velocity (gravity drive too) when you move, along your facing when you are nearly
stopped or docked, blended between (`src/flight/sysmap-ship.js`); it hides behind
a world in front of it, and a faint stem drops from it to the system's plane so
its height reads. The habitable zone is a translucent green band on the
system's plane, under the orbits, hidden by the balls in front of it, with
faded edges and rims: from sqrt(L / 1.1) to sqrt(L / 0.53) AU for the
star's luminosity L in the Sun's (the conservative zone: the flux of runaway
greenhouse to maximum greenhouse), round the primary for a binary (a
companion is 25 AU and more out). It isn't drawn for a black hole or a neutron
star or pulsar. `Z` (the view button, Y+RB, on the controller) switches it on
and off; the choice is kept with the record (`profile.mapHz`). The world's own
view, a single world and what's round it, has no zone, a band of AU across being
far larger than anything it frames.

The cursor is locked at the middle of the 3D view (a ring that morphs into the
four brackets round what's nearest the middle, within a few pixels, and picks
it) and the view moves under it: drag (left), `Shift` and the arrows or the
left stick slide the camera's look-at point over the system's plane, so the map
can be moved about, not only turned; right-drag (or `Shift` and a drag), `W` `A`
`S` `D` or the right stick turn the camera round that point, and the wheel, `+`
`-` or the triggers bring it in and out. While the camera is where a move put it,
what's under the reticle is the pick; ↑ ↓ or a click on a body (and `Space`,
zooming in on the pick) bring the camera round to it again. `Q` `E`
(LB, RB on the controller; or `V`) step through the three views
on the same pick, and the map opens in the one you used last; ↑ ↓ step
through the orrery's and the 3D view's worlds. `Space` zooms into the pick in
every view, and so does zooming in past the closest the view comes (the
wheel, `+`, RT).

A world's own view (zoomed into it) has the same locked reticle and moves the
same way: drag, `Shift` and the arrows or the left stick slide the view's middle
(`F.pan`, in radii of the world; once it frames a pick it glides back as the
frame glides onto it, so the pick stays under the reticle), right-drag, the
arrows, `W` `A` `S` `D` or the right stick turn the world, and the pick is what
is nearest the middle (the world itself when nothing is; moons, stations and
settlements snap). Its moons are balls like the worlds; your ship there is the
same dart.

A settlement's own view reads its pads left to right: the apron's pad 1 is the
westmost, so seen from the south with north up the row reads 1 2 3 4, as the
numbers are painted (`docs/orrery-3d/port-base-before-3x.png` and
`port-base-after-3x.png`; the frame of the view itself, forward x right = up,
is right-handed as the flight's is, `tests/sysmap-mirror.test.mjs`). Screenshots of
all of it, before and after, at 3x, are in `docs/orrery-3d/`
(`node tools/orrery3d-shots.mjs`).

On another system's map (from the galaxy map), `Enter` on a world, a
station, an aerostat or a settlement (in its world's view or its own) plots the
route to that system, and arriving there targets what you picked.

Other systems are a jump away. The galaxy map (`3`) is in 3D: a grid plane
through the point the camera turns round, every star on a stem down or up to
it (green above, red below), rings for the drive's reach (36 ly) and how far the
fuel aboard will take you, and the stars wherever you look, not only round you.
For each star it tells you its class, distance, the fuel a jump takes, who
lives there and whether it can be scooped.

The map takes in the whole galaxy, the Milky Way. It
opens looking toward the core and zooms out to 140,000 ly, its middle kept
within 75,000 ly of the core. Close in (to about 80 ly out) it shows the stars
in a cube 150 ly across round the grid's center; farther out, the stars in
front of the camera, within 150 ly of the camera's eye (`CAMERA_SET_LY`, 200 ly from 500 ly out; the
straight distance from the eye, not the depth along the view) and in the galaxy's disk (550 ly either side of the
grid's plane, `CAMERA_SET_HALF_Z`: no longer a slab 30 ly thick on the grid, so a camera looking straight down from 151 ly
draws the stars in front of it, above the grid as well as on it), and on the screen, faded toward the edge of that range.
It never shows more than 3,000 at once, the
nearest the camera first (brightness counts too), chosen again every few light years the view moves,
each fading in and out (at the volume's edges, and as it joins or leaves the
3,000) rather than popping. Sol, the picked
star, the jump's target and the route's stops are always on the map to pick,
at any zoom, and so is Sagittarius A*. From about 150 ly out the whole galaxy
fades in behind them, drawn from its density: the warm core and the bar, the
blue-white arms, the dark dust lanes between, and a scatter of its stars. By
1,000 ly out it's all there, and farther out the arms are named, with Sol,
Sagittarius A* and the settled regions (the Sol bubble, the Lantern Worlds, the
Hale Directorate, the Cobalt Reach and the colonies out along the Local Arm).
Zooming out past 15,000 ly tips the camera to look down on the disk (unless
you've tilted it lower yourself); zoomed out, the landmarks' names come before
the picked star's, and up and down (R and F) stop moving the view past
3,000 ly, where the grid lies on the plane. Up and down on the arrows or the
D-pad step outward through the stars nearest where you began.

**System sizes.** Every system has a size in ly and is drawn in perspective: its radius on the screen is its
world radius times the map's focal length over its depth, so a near system is big, a far one small and a
very far one a speck (it used to be the same size at every distance). The sizes are set so that at 25 ly from
the camera (`SIZE_REF_Z`, about the usual zoom) a system is what it was: an unsettled star a one-pixel dot
(0.065 ly), a settled one twice that. A settled system's size also follows its **population** on a log scale
(in every map mode and in both views: the modes only color and filter), from 1.5 times the unsettled size for an
outpost of a thousand people to 4 times for ten billion, an unsettled or empty one always the minimum; in the
realistic view the star's own class and luminosity size is multiplied by the same factor. On the screen a radius
is never under half a pixel: a smaller star is a one-pixel dot, dimmer the smaller it is (down to 40%), so
the far stars stay visible as specks; and past 4 px a radius closes softly toward 9 px, so a very near star
never fills the screen and a supergiant still reads bigger than a dwarf. The distance fade, the stems, the
settled marks and the picked star's full light are as before (the pick and the jump keep their light even when
small). The pick's ring, the route's stops, your own mark, the jump's ticks, the settled marks and the names'
gap all grow with the star they surround. Two DISPLAY sliders tune it, kept with the record: **System size**
(x0.5 to x4, x1 to start with) scales every radius, and **Population scaling** (off, or x0.5 to x2, x1 to
start with; off makes every settled system twice the unsettled size, as before). The functions are
`systemRadius`, `popFactor` and `screenRadius` in `src/flight/galview.js`, drawn into the map's one raster
(`addDisc` in `src/render/galmacro.js`) so the processor and the card draw the same pixels (`node
tools/galmap-gpu-geometry.mjs`, cases `sizes-tilted` and `sizes-realistic-close`; every size is in the map's own
units, so any resolution or UI scale draws the same picture). Screenshots at 3x, before and after, in
`docs/galmap-star-size/` (`node tools/galmap-star-size-shots.mjs`): Sol close (7 ly out), mid (30) and far
(140), a tilted view with near and far stars together, the population-scaled neighborhood with the scaling on
and off, and the realistic view.

Stars' names show only round the grid's center: within 10 ly of it at 50 ly
out, and from 30 ly in, in a cylinder 20 ly round and 5 ly either side of the
grid. Only the systems near the grid's center have a stem and a footprint (the
rest are just stars), and the same distance fade holds for them and for the settled
mark, each by its own radius. A system at 3D distance *d* from the grid's center
(height included: one far above or below the grid has none) shows in full out to
0.4 of the effective radius *Re*, then fades smoothly to nothing at *Re*; its footing
follows its stem, and the colored footprint follows the settled mark. *Re* depends on the
zoom (the header's "12 LY OUT"): at 10 ly out or closer it is the setting's own radius
*R*, from 10 to 30 ly it shrinks in a straight line (*R* x (30 - zoom) / 20), and from
30 ly out it is 0, so there are no stems or settled marks at all. So at 10 ly with
*R* = 50 they start to fade at 20 ly and are gone at 50 ly, and at 20 ly out the same
shape is half the size. The numbers 10, 30 and 0.4 are named constants
(`FADE_ZOOM_FULL`, `FADE_ZOOM_NONE`, `FADE_FULL` in `src/flight/galview.js`). The
radii are two sliders in the map's filter panel (`Tab`, the VIEW group, off or 2 to 100
ly, 50 to start with), kept with the record: **Stems out to**, and **Mark out to** for the
settled mark; a record still on the old 10 ly stem default moves to 50 once, a radius
you set yourself stays. The exceptions are the system you are in and the picked system:
each gets a single stem from its star to the grid wherever it is and at any zoom, past
the 30 ly cutoff too (the star under the sight is only brightened if it has a stem
already, within the radius at that zoom, and never gets a long one of its own); a map
mode or filter that hides a system still hides its stem. Under the sliders, **Settled
mark** chooses how a settled system is marked: a footprint in the color of its main
faction (the default; it is drawn with or without a stem), the
faction's orbiting dots, slow and faint dots, a steady ring, a soft halo, a station
glyph beside the star, a tick across the stem, or **Off**, no mark at all (a choice saved earlier stays); the same
view in each is in `docs/galmap-markers/`, and the fade at 10, 20 and 30 ly out and with the mark off in `docs/galmap-markers/fade-*.png`. The grid steps in powers
of ten as you zoom (10 and 1 ly, then 100 and 10, 1,000 and 100, then 10,000
and 1,000, held from there and faint), each step fading into the next. Picking
a star brings the grid to 1 ly under it (Sol sits on it), the star picked as
the map opens too; zoomed out past 1,000 ly the grid settles back onto the
galactic plane.

The map's sight lies flat in the grid, under the point the camera turns round,
and never leaves it: over a star's stem foot (where its stem meets the grid) it
opens into four corner brackets round that foot, foreshortened with the grid,
while the star itself, above or below, is lit on its stem with a small ring
round it. It slides along the grid from one foot to the next, and stays on the
foot as the camera turns. A (or a click with the mouse captured) picks what the
sight is on, by the stem's foot; a click where the pointer is picks a star by
its foot or by the star itself, up or down off the grid, and the sight then
closes on that star's foot.

The map has two views, kept with your record: the standard one, each star a dot
in its class's map color and the settled ones ringed by their faction's turning
dots, and a realistic one, calmer: no rings, each star drawn as the star it is.
Its color is its spectral type's (blue O and B, blue-white A, white F, yellow G,
orange K, red M, the brown dwarfs dull red and plum, the white dwarfs and neutron
stars a cold white, a black hole a dark middle in a violet ring); for a real star
it is read from its catalog type, shaded by the subtype (A9 is nearly an F white),
a pair showing its brighter star (Sirius is A1V, Capella a G3 giant), and Canopus
an A giant though the game files it under F. Its size is its radius, on a log
scale squeezed into a few pixels: from a single dot (red dwarfs, white dwarfs,
neutron stars) through 3 pixels for a Sun and 5 for a B star, to a disc 7 or 8
across for a red supergiant such as Betelgeuse (giants and supergiants are those
the catalog types III, II and I; a generated star has only its class, so a
dwarf), the same at any zoom. The bright ones, giants and supergiants most, have
a little cross flare past their disc, shorter the farther off. A small legend at
the lower left lists the types, their colors, and a dwarf, a giant and a
supergiant for the sizes. Its names are the standard view's. Stems, the grid, the route and the sight are as in the standard view. The stems
and their footprints are drawn brighter than they were (in both views), a stem
green above the grid and red below it.

| Galaxy map | Keyboard and mouse | Controller (default) |
|---|---|---|
| move over the plane | `W` `A` `S` `D` | left stick |
| the sight's movement arrows | four fine arrows lie on the grid round the sight along the world's axes (+X, -X, +Y, -Y), projected through the map's camera, so they foreshorten and turn with the grid as you orbit, where the stick moves the sight over the plane; two arrows along the world's Z, up and down as projected, where it moves it vertically (the controller's X). Drawn with 0.5 px strokes like the stems: each shaft fades out toward the sight and the small head stays bright, in the sight's color except the +X arrow (light green) and the +Y arrow (light red). They show when the map opens and when that mode changes, hold 2.5 s and fade out over 0.8 s, keeping off the names of the stars (`src/flight/maparrows.js`; shots `docs/galmap-markers/arrows2-*.png`) | the same |
| move down, up | `F`, `R` (or `C`, `Space`) | X, then the left stick up and down (X again to go back) |
| turn round the middle | drag with the left button; `Q` `E` turn, `T` `G` tilt | right stick |
| zoom | the wheel, `+` `-` | LT out, RT in |
| the map's side panels: MODE, DISPLAY, FILTERS | `Tab` opens them and steps the pages (past the last it closes); `O` the MAP MODE page, `I` the DISPLAY page; ↑ ↓ a row, `Enter` switch (on and off), ← → only step the mode picker, the two radius sliders, the settled mark picker (its Off is a stop of it) and the sliders (on a switch they do nothing), or click a row or a page's name | RB, LB step through the side panels: none, route settings, map mode, display, filters (D-pad, A, B in them) |
| route settings: economical or fastest, the jump lanes | `N` (↑ ↓, `Enter`, or click) | (RB, LB, as above) |
| pick a star; unpick it | click it, up or down off the grid, or its stem's foot (a quick click again: unpick); ↑ ↓ the nearest to the middle | A, the star whose stem foot the sight is on (a quick tap again: unpick) |
| plot a route (its first hop the jump), clear it (and its jump) | on the picked star, hold `Enter` (or the mouse button) a second; held again on the star the route goes to, it clears it (or `X`) | A on the picked star, held a second (again: clears it); Y+D-DOWN |
| the picked star's system map | `2` | Y+D-RIGHT |
| the view: standard, realistic | `V`, or the VIEW row at the top of the DISPLAY page | Y+RB |
| system names, faction territory (the haze), the grid, region names, constellations, lanes, route, marks on or off | the rows of the DISPLAY page (`Enter`, ← →, or click) | (the DISPLAY page: D-pad, A) |
| back to where you are, about 10 ly out | `H` | Y |
| bookmark the picked star (again: take it off) | `B` | RS |
| the bookmarks (go to one, take one off) | `M` (↑ ↓, `Enter`, `Del`) | Y+D-LEFT (D-pad, A, RS; B closes them) |
| search for a system by name or number | `/`, then type (↑ ↓ a match, `Enter` go there, `Backspace` rub out, `Esc` close; or click a match) | Y+D-UP: an on-screen keyboard (the D-pad picks a key, A types it; down past it into the matches, A goes there; B rubs out) |

**Names and where you are.** Systems' names show in both views; the **System
names** row of the DISPLAY page (on to start with, kept with the
record) switches them off, leaving the pick's, the jump's, the route's stops' and
the bookmarks'. Your own system always shows its name, in the HUD green: a rule
under it with a small ship at its left end (a dim line beneath so it reads over
stars), beside its dot, off its stem and the sight, at any zoom; the old "YOU"
text is gone (its stem stays). Your own system is picked like any other (the sight, a click on its dot or foot, the keys, the search: its facts
in the side panel, "You are here"; no route to it; 2026-12-29). **Faction territory** (a VIEW row too, on to start with; it was **Faction bubbles**,
and the record's key is still `galBubbles`) turns the haze on and off. *(Removed 2026-12-29, the owner's call: the bubble view, the glass spheres described here, is gone with `bubbles3d.js`, `bubbletex.js` and `src/render/gpu/bubbles-*.js`, and the tools and parity pages made for it; the territory is the haze, below. Kept as the record of what it was: `docs/DECISIONS.md` 2026-12-29.)* **Faction bubbles** (a VIEW row too, on to start
with): each settled system has a faint bubble round it in its main faction's
color, its radius from its population on a log scale (1.2 ly for an outpost or
a thousand people, about 4 ly for a million, 6.6 for a billion, 7.5 for ten
billion), behind the stars and names, in both views, and not drawn zoomed far
out (the settled regions are there). The bubbles are real volumes in space
(`src/render/bubbles3d.js`), not a filter over the screen: each is a sphere at its
star's place, drawn as a translucent glass shell, so you can turn the camera
round them, and a bubble farther away shows through a nearer one, tinted by it.
Bubbles of one faction that overlap (or lie within the blend of each other) merge into one
smooth union, its outer boundary the only shell (no seam inside, the crease between two
bubbles rounded: see **Smooth unions** below). Bubbles of different factions meet only where the
spheres really intersect in 3D: the lens they share is split by the radical plane
(the 3D power diagram restricted to the union of the spheres: each point of a
bubble belongs to the sphere with the smallest distance squared less radius
squared), and a lit translucent wall is drawn on it, clipped to the lens; three
factions meeting split by all three planes. Spheres that do not intersect never
touch each other's picture, whatever overlaps on the screen (a Meridian outpost
among the Lantern Worlds is a separate blue bubble, whichever way you look at it). Each pixel casts the camera's ray through
the spheres its screen bounds cover (a coarse screen grid keeps the lists short),
keeps the hits on the boundary (a sphere's surface where it lies inside no other
sphere; a wall where it lies in both cells and the lens) and composites them front
to back: both faces of a shell count, brighter at grazing angles (the fresnel
rim), so the middle of a bubble stays clear and its silhouette glows. The cloud
(`src/render/bubbletex.js` `cloudVolume`: one small tileable 3D noise volume built
once, two scales drifting different ways) is sampled by each hit's place in
space, so it sticks to the bubble and turns with the camera instead of sliding
over the screen. The alpha is quantized in twentieths (banded contours, no dither)
and lifts toward white at the brightest steps. The picture is made again when the
camera or the bubbles move or the drift steps (six times a second) and reused
otherwise; on the processor it costs what the crowd costs (about 1 ms for a few
bubbles at 320 by 180), so where a crowded map (near Sol, zoomed out) would take more
than 8 ms the rays are cast per 2x2 or 3x3 block, repeated (nearest-neighbor), and at
most the 500 nearest bubbles are drawn. The blocks' samples are scaled up **smoothly**, not as squares: bilinear over the
colors weighted by their alpha, the silhouette where the bilinear coverage passes a half (a contour, not a staircase), the alpha
quantized to twentieths again (`bubbles3d.js` `upsample`; the card's blit does the same, `bubbles-gl.js`), and a step 2 picture is kept
up to `BUBBLE_HARD_MS` (40 ms) before the step goes to 3 (`nextStep`'s `hard`). **A still map is drawn at step 1**, whatever that costs:
on the processor, once the camera has stood still six frames, the picture is worked out a band of rows at a time (`SETTLE_MS`, 10 ms a frame,
up to `STILL_MAX` 1,500 bubbles; `bubbleStats.settle` is how far it is), the coarse one staying on show and the clouds' drift held until it is in;
on the card the still step is the finest whose measured cost fits `STILL_GPU_MS` (120 ms). Before this a still dense view settled at
step 3 in nearest-neighbor blocks. Before and after screenshots at 3x are in `docs/galmap-camera-set/` (`bubbles-*-moving`, `bubbles-*-still`, the star
sets `stars-*`). The territory HAZE was already smooth (a 128-texel buffer drawn bilinear, on both paths). **On the graphics card** (RENDERER:
GPU and WebGL2 working) a fragment shader does the same per-pixel work for every
pixel of the map's window, every time, with none of those concessions
(`src/render/gpu/bubbles-glsl.js`, uploaded by `bubbles-gl.js`, the data packed by
`bubbles-pack.js`). The processor still builds the scene (the spheres in view, up to
6000 of the nearest, which spheres intersect which, the walls, which spheres show any
surface) and bins it to 8-pixel screen tiles; the spheres, neighbor lists, walls, tile
lists and faction colors go up as float textures (RGBA32F and R32F), the cloud volume
as one 3D texture (trilinear, repeating) with the same drift. The shader keeps the
processor's rules: the same hits kept (a shell outside every neighbor, a wall inside
its lens and no third bubble's cell), sorted by depth (the nearest 16 layers; 8 left
a dense view's deep stacks short), the same alpha in twentieths, fresnel, wall look and
whites. The picture is still made again only when the camera, bubbles or drift step
change. Against the processor drawing every ray with no cap the two agree on 99.9% of
the pixels within a few levels (the layouts here, Thal 9258 and the dense Sol view;
the rest are the 8-bit rounding of the premultiplied canvas and a float rounding the
other way at the edge of a twentieth), and the processor's share of the card's frame
is the binning, about 3 ms in Sol. If the card is lost the next frame is the
processor's; restored, the card's again. `bubbleSpheres(items)` (galview.js) makes the
spheres, `renderBubbles(spheres, colors, camera, size, view, t, out, opts)` draws
them, `hitsAt(scene, x, y)` lists a pixel's hits. `tools/galmap-bubbles-shots.mjs` (removed 2026-12-29)
photographs them through the game's own map (`docs/galmap-markers/bubbles3d-*.png`:
Thal 9258's blue bubble among the Lantern Worlds, a blue bubble in front of amber
and purple ones with no wall, a contact with its wall, a merge); `tools/galmap-gpu-bubbles.mjs --shots` (removed 2026-12-29) the card's
(`docs/galmap-markers/gpu-bubbles-*.png`: the dense Sol view on the processor at its 3x3 blocks and 500-bubble cap
against the card's, the layouts beside). The old
screen-space power diagram (`bubbleOwners`, `shadeBubbles`) is no longer drawn.
**Territory: HAZE** (2026-12-29: the HAZE alone; the TERRITORY picker, BUBBLES and `?territory=` were removed, and a record kept with BUBBLES draws the haze) (`src/flight/territory.js`, `src/render/haze.js`, the card's `src/render/gpu/haze-gl.js`;
`tests/galmap-haze.test.mjs`). A **Territory** row of the DISPLAY page's VIEW group (a picker, ← → or Enter or a click, kept with
the record as `galTerritory`) chooses how territory is drawn: **HAZE, the default**, or **BUBBLES**, exactly what is described
above and below. `?territory=bubbles` (or `haze`) in the address overrides the setting, for testing. The Faction bubbles check row
switches territory off or on in either look. The haze is the bubbles' territory **without the surface**: the same spheres (a
system each, radius from its population), faction colors, filters, visibility, zoom and the same filled pockets, drawn as a
volume glow, with no shell, wall or rim line. Each sphere is a soft ball of glow (a density that falls from the middle to nothing
at its surface), and a ray's glow through it is the **line integral**, closed form, from the eye's near plane to the far side
(a sphere seen face-on is thick, edge-on thin, the eye inside one stands in it), so the haze moves with the camera as a volume
does. What is added up per pixel: the **density** as a smooth max, the p-norm `(sum x^4)^(1/4)` of the spheres' integrals
(`x` in units of 4 ly), so one faction's overlapping spheres merge into **one smooth cloud with no hot spots** (two on top of each
other are 1.19 of one, not 2; the opacity then saturates, `0.62 (1 - exp(-D / 7))`, so a big union is a plateau); and the
**colors** as the sum of each faction's color weighted by its integral, so **two factions meet in a soft gradient**, with no wall. A
**pocket** the bubbles fill (render/bubblefill.js, the same `FillCache`) is carried by a few extra soft balls of its faction
(`hazeBlobs`, gathered from the fill's atlas: the pocket's voxels outside every sphere, in blocks of 2 ly), and a **foreign
faction's sphere in it is an enclosed faction**: it keeps its own cell (the same power diagram leaves its voxels out of the
balls) and weighs 8 times more in the colors, so it shows in its own color inside the other's glow.
*Cost.* It is cheap by being low-resolution: every pass works on a buffer of the picture's width over 4 texels (80 to 128 wide,
`hazeDims`), and the small picture is scaled up bilinearly, so the pass is resolution independent (the sizes are in the picture's
own units; the glow is smooth; the same view at 4 times the size is the same glow). *On the processor* each sphere adds its
integral over the texels of its screen box (the cap is 3,000 spheres, the pockets' balls included): about 1 to 3 ms for the
dense views at 320 by 180 and 2 to 6 at 1280 by 720, where the bubbles take 33 to 166 ms (step 1) or 5 to 23 ms (step 3, with
chunky pixels) at 320 by 180 and several hundred at 1280 by 720; the small picture is a `putImageData` and one `drawImage`.
*On the card* (as the bubbles: on by default on a real card since stage 3) it is **one instanced draw**: a quad over each sphere's texels (an instance is the
sphere in the camera's axes, its texel box and its color: `buildHaze` makes it, the same list the processor sums), the fragment
shader evaluating the integral and two additive `RGBA16F` targets taking the sums (`EXT_color_buffer_float`); then a resolve to
a small `RGBA8` texture and a bilinear blit into the map's frame, as the bubbles' layer is (the geometry's frame takes the
layer through the same `bubbles(layer)` call). Nothing is read back; no card, no float targets, a lost context or three failures
in a row and the processor draws it. The two paths match: **100.00% of the window's pixels within 8 levels** (the largest
difference 3 levels) over the real Sol, Thal 9258 and route views, two factions meeting, a shell with a pocket, a foreign sphere
in it, a merge, one bubble in front of another and a real pocket, at 320 by 180 and at 1280 by 720 (SwiftShader, `node
tools/galmap-haze.mjs`; the card's own times there are the processor's and say nothing about a real card). No drift or noise is
added to the haze (optional; the glow is steady and the picture is reused until the camera or the spheres change).
`node tools/galmap-haze.mjs --shots` photographs Sol, Thal 9258 and the route view in both looks on the processor and on the card
(`docs/territory-haze/*-3x.png`, deviceScaleFactor 3). The benchmark (`dev/benchmark.html`) runs the three map views in both
looks: `map-sol`, `map-thal` and `map-route` are the bubbles, `map-sol-haze`, `map-thal-haze` and `map-route-haze` the haze (the
report's `hz` is the haze's own time). (2026-12-29: the -haze copies are folded into `map-sol`, `map-thal` and `map-route`, all haze now.)
**The map's speed, and the benchmark's map scene** (2026-12-21, `docs/galmap-perf/`). The in-game benchmark's THE GALAXY MAP scene took 200 ms a frame on a
player's processor path, and 71% of it was the scene itself: it rebuilt every drawn star's record each frame, a whole `systemProfile` (economy, neighbors,
bodies) for each settled star, which the game's map never does (it keeps them: `pilot.js` `mwRec`). The scene keeps its records now (`src/bench/live.js`
`buildMap`): 178 to 23 ms a frame at 1211 x 681, render scale 1, MEDIUM on the processor, headless (the map's own drawing is 12 to 13 ms, 43 fps; the card's
stages were opt-in then; since stage 3 the whole map is one card frame and on by default on a real card: `docs/DECISIONS.md`). `node tools/galmap-perf.mjs --renderer cpu|gpu [--mapgpu off]
[--realgpu] [--viewport WxH] [--preset MEDIUM] [--profile f.cpuprofile] [--shots dir]` runs just that scene, with the sampling profiler on request.
**The processor side of the descent, the city and the 300 km handoff** (2026-12-21, `docs/perf/cpu-hotspots/`). On the owner's RTX 3060 Ti the card was nearly idle and the processor
took 143 ms (cloud-descent), 50 ms (city-night) and spiked to 623 ms (handoff-300km). Profiled headless with the card's passes on (`node tools/scene-perf.mjs --scene <id> --renderer gpu --gpureal
[--profile f.cpuprofile]`, ranked by `node tools/profile-summary.mjs f.cpuprofile --frame-only --spikes 20`; the JS-side time is the draw's cpu minus the calls a software card makes the page wait in): about
75% of the descent was the ground's own world's ball, a world with seas, drawn by the processor under a mesh that hides it (`gpu-worlds.js` `canDraw` refuses worlds with seas). It is the card's ocean pass's now
(`gpu-ocean.js` `canDrawOcean`, `render-post.js` `worlds()`: the pass, then the ground over it; the same pictures, `?oceanball=0` for the old way). The spikes were things built on the frame that wanted them and now
are built ahead a slice a frame by `prepTick` (`world-prep.js`): the sea's wind spectra (`sea-fft.js` `makeOceanGen`, `sea.js` `warmSea`), the ground's grids (`ground.js` `groundGridsGen`, `warmGround`; a level's
vertices are kept by lattice place, so a shifted grid costs its new edge, not 289 heights), the plain worlds' maps (`celestial.js` `plainTextureJob`). The benchmark itself now makes its worlds ready and
ticks `prepTick` every frame as the game does (the tour's version is 2: do not compare with older reports). On this machine's processor, JS-side ms a frame (median): descent 42 to 8, city 30 to 17 to 23 (runs vary), handoff
spikes of 60 to 100 ms gone; the city is not under 10 ms yet (the README of that folder says what is left).
**Filled pockets** (`src/render/bubblefill.js`, drawn by both paths). Where a faction's union closes round a
pocket of empty space (an inverted bubble whose inner surface used to show through the glass) the pocket is now that
faction's territory: it fills, and no inner surface is drawn. Only a pocket the union really closes round counts; a
dent or a tunnel that opens outside stays as it was, except for the tolerance: an opening, a tunnel or a gap between two
of a faction's bubbles **narrower than the closing size** is shut (a nearly enclosed pocket fills; two bubbles with a
narrow gap are bridged, like a morphological closing). The closing size is `BUBBLE_CLOSE` in `bubblefill.js`, **1.2 ly**
(the closing ball's radius is half that, 0.6 ly), and to try values in the game the address takes `?bubbleclose=1.8`
(a size in ly; `0` switches the fill off). A foreign faction's bubble inside or touching a pocket keeps its space, shaped by its
strength: each point of the pocket belongs to the sphere of smallest power distance |x - c|^2 - r^2 among the enclosing
faction's nearby spheres and the foreign ones (r the population radius), so a strong system pushes out a large region and
a weak one is squeezed, and the walls (the same lit translucent walls) lie on the radical planes between them. Outside
the pocket everything is as it was, and a scene with no pocket and no narrow gap is drawn byte for byte as before.
How: per faction, for each cluster of its spheres that the closing could join, the cluster's box is voxelized (0.3 ly
cells, coarser, up to 1.3 ly, for a big cluster so a grid stays under 4 million voxels); the union is dilated by the ball's
radius (exactly: the spheres grown) and eroded back (a squared distance transform), the empty space is flooded in from the
border, and what the flood cannot reach is a pocket. The territory gained is the pocket, the closed space that seals it
(within 3 ly) and the necks that bridge a gap; not the little fillets a closing adds in every crease between two overlapping
spheres, which would change every merged bubble. Its signed distance goes into an atlas (a 3D texture on the card: 8 bits,
trilinear, with the spheres' own union's beside it), the rays march it to draw the new surface where the territory meets open
space, and a sphere's own surface is hidden where territory lies just outside it along the ray (`hiddenByFill`, `marchRegion`
in `bubbles3d.js`, the same two in `bubbles-glsl.js`). The cells of the power diagram inside a pocket are not stored: they are the
candidates' list (the spheres that own a voxel) per region, and the shader works the argmin out at each hit. It is worked out once
per sphere set, cached by `fillSignature`, as a generator that `drawBubbles` steps 3 ms a frame once the spheres have stood
still for a dozen frames (the picture is drawn without the territory meanwhile, then with it), never while there is no
canvas to draw on. Measured in the dense Sol view (1,582 systems, 22 clusters, headless Chromium on this machine): about
1.2 to 2 s of work in all, in some 17,000 steps of which the longest is about 50 ms and the usual under 1 ms; a frame
with it costs the processor about 2.4 times as much at step 1 (70 ms to 170 ms: the rays march 51 regions) and about 20 ms
at step 3 where it was 9, so a crowded view settles at step 3 and the 8 ms budget is over there, as it
was already near Sol; the card's frame (SwiftShader's, the processor's own, so no guide to a real card) 74 ms to 147 ms. That
view has 19 pockets of at least 8 ly^3 (2 within 20 ly of Sol, 6 within 30, 14 within 40), 2 of them with a foreign bubble
inside (about 21 and 22 ly out) and 32 bridged gaps; of all the settled systems of the catalogue within 30 ly of Sol, 3
pockets (2 with a foreign bubble), within 40 ly 11, within 60 ly 30 (5). `pockets-real-a` is the 134 ly^3 one 21 ly out with a
Lantern bubble inside. Caveats: in a very big cluster (the Meridian union round Sol, about 145 ly across) the cell is about 1 ly,
so the tolerance works only to the cell there, and a cluster past what 4 million voxels can hold at 1.3 ly is left alone; a pocket
under 8 ly^3 (a void under about 2.5 ly across) is left alone, and a tunnel through a thicker wall than 3 ly is filled only 3 ly deep.
`tools/galmap-pockets-shots.mjs`
photographs before and after (`docs/galmap-markers/pockets-*.png`, with a 3x crop each: a sealed shell, a foreign bubble
inside it strong and weak, a tunnel just below and just above the tolerance, a bridged gap, two real pockets near Sol);
`dev/gpu-parity.html`'s bubbles section has them as parity cases (`node tools/galmap-gpu-bubbles.mjs` (removed 2026-12-29)), and
`tests/galmap-bubble-fill.test.mjs` the rules.
**Smooth unions and enclosed factions** (`bubbles3d.js`, `bubbles-glsl.js`; `tests/galmap-bubbles-smooth.test.mjs`).
*Smooth unions.* Where two or more spheres of one faction overlap (or lie within the blend of each other) the union no
longer has a hard crease along the intersection circle: the join is rounded, like a peanut or a lump of clay. A group's
surface is the zero set of the **smooth minimum** of its spheres' signed distances, a polynomial blend of `k` ly: with `m` the
least distance and `w_j = max(0, k - (d_j - m))`, the field is `m - (sum w_j^2 - k^2) / (4k)` (all the spheres at once, so the
order does not matter; one sphere is its own distance exactly; two touching bubbles bulge `k / 4` into the crease and two a gap
of up to `k / 2` apart join). `k` is `BUBBLE_SMOOTH` in `bubbles3d.js`, **2 ly** (a 0.5 ly bulge; a 1 ly gap bridged, inside the
closing size's 1.2; the bubbles' radii run 1.2 to 4 ly, so two overlapping ones make a peanut and a cluster lumpy clay; 1.6 read
as bubbles stuck together and 2.4 as one blob), and the address takes `?bubblesmooth=0.8` (ly, 0 to 4; `0` gives the hard seams,
byte for byte what was drawn before). Only the spheres of a **group** (the same faction, within `k` of each other) are
touched: the ray collects the group's spheres whose reach (their radius plus 1.3 `k`) it enters, sphere traces the blended field
(steps of 0.9 of its value, at least 0.08 ly, at most 64, the crossings bisected), keeps a crossing where no foreign sphere holds
it and no filled territory lies just outside (the sphere rules), and takes the fresnel's normal from the field's analytic
gradient (a weighted mean of the spheres' own normals); the cloud is sampled at the hit's place in space as before, so it stays
fixed to the world. A lone bubble keeps its exact analytic hit, so a map with no neighbors costs what it did. Different factions
are never in one group: they keep the radical-plane walls, drawn on the lens of the spheres (the smoothing only adds volume in the
crease between a faction's own bubbles, never across a wall, and never bridges two factions). The pockets' territory is worked out
from the spheres as before, and a smoothed surface just inside a pocket is hidden by it like a sphere's. The card does exactly
this (`marchGroup`, `groupField` in the shader; the tiles' lists of blended spheres ride in the region tiles' spare channels).
*Drawn how.* `smoothMode` has two values. `'march'` is exact: the outline really bridges the seam into a smooth peanut. `'shade'` is the
cheap way (`shadeCos2`): the spheres keep their hard hits and silhouette, and only the fresnel at a blended sphere's hit comes from
the blended normal (the same weights), so the shading runs round the crease but the outline keeps its crease. The game now draws
**exactly where it can afford to**: the DISPLAY page's **Bubble smoothing** row (BUBBLES only; a picker, kept as `galSmoothing`):
**AUTO** (the default) marches on the card always (the card's adaptive ray step, `nextStep` with `BUBBLE_MS`, absorbs the cost, step 2
or 3 while turning and finer when still) and on the processor once the camera has stood still 6 frames (`REFINE_FRAMES`): shade while it
moves, then one exact picture at the finest ray step whose estimated cost stays inside 60 ms (`REFINE_MS`, about 3 times the shade picture's time, scaled by the step);
**EXACT** marches always, on either path; **FAST** shades always (the old default). `opts.smoothMode` (or `bubbleStats.smoothMode`, the shots'
`smoothMode`) forces one for the harness, and `bubbleStats.smoothUsed` says what the last picture used. *The regression this fixed:* the card
marched when it was added (commit 8e7f8ac) and the user approved the smooth seams; `cb3001a` then gave the card the processor's `'shade'`
as its default, so with `?mapgpu=1` the seams were creased again (the processor never marched in the game). `?bubblesmooth=` was applied
all along (smooth 2 against 0 changes the same pixels as before); only the mode changed (Sol: 30,000 of 57,600 pixels differ between the card's
shade and march). Smoothing adds a little volume in the creases (expected); a ray collects at most 32 spheres of a group (the
first 32 of its tile's list; in a 60-sphere shell this changes 3% of the pixels against 96) and 4 groups.
**Tolerance rows** (`src/flight/tolerances.js`, `tests/galmap-tolerances.test.mjs`; 2026-12-29: POCKET FILL alone, Bubble join and Bubble smoothing went with the bubble view): the DISPLAY page also has **Pocket fill** (the
closing size, `?bubbleclose=`: OFF, then 0.4 to 3 ly in 0.2 ly steps, default 1.2; shown in BUBBLES and in HAZE, which draws the same filled
pockets) and **Bubble join** (the blend `k`, `?bubblesmooth=`: OFF for the hard seams, then 0.5 to 5 ly in 0.5 ly steps, default 2; BUBBLES only).
Sliders like the stems' radius (left and right step them, a click on the track picks the stop), each shows its value in ly, both are kept with
the record (`galFill`, `galJoin`) and put in force every frame the map is up (`applyTolerances`); a valid address value
(`?bubbleclose=`, `?bubblesmooth=`) still wins over its row and is the value the row shows. A change makes new pictures at once (both are in the pictures' keys) and the
fill is worked out again a few ms a frame. *The fill in the game* (not the stills, which work it out whole): `FillCache` waits 8 frames
for the sphere set to stand still (`settle`), works FILL_MS (5) ms a frame, and, new, hands back the **last fill while a near-enough set (95% of the spheres
the same, the same closing size) is waited for or worked out**: a turning camera adds and drops stars at the view's edge all the time, and before this the
pockets and bridged gaps were gone for as long as the map moved and for several seconds after (Sol: about 360 frames of work after it stopped at 3 ms a frame,
1.5 s of processor time, now 8 + about 220 at 5 ms). A new closing size starts at once (the set has stood still) and shows nothing stale.
`tools/galmap-bubble-smooth-docs.mjs` (removed 2026-12-29) photographs the before (`shade`) and after (the default) of a seam close-up, Sol and a gap bridge, on the processor and on
the card, at 3x, in `docs/bubble-smooth/`. *Measured* (SwiftShader, the dense Sol view / Thal 9258): the card's exact march 579 / 181 ms against its shade 194 / 41 ms at step 1
(3 and 4.4 times; step 3 shade 44 / 6.6); the processor's march 545 / 102 ms against its shade 168 / 32 ms at step 1 (3.2 times), 71 / 14 against 24 / 4.7 at step 3. On a real card
expect the march at about 3 times the shade's time at the same ray step; the adaptive step absorbs it (each step coarser is about 2 to 2.5 times cheaper).
*Enclosed factions.* A foreign bubble inside a filled pocket (or one of a faction's own pockets it overlaps) used to be a pale
polyhedron: the walls that cut it out were the mean of both colors, lit paler, over a bubble whose own surface the pocket hides.
Each face of its cell (a lens wall against the enclosing faction's spheres, or a wall inside the territory) is now drawn
twice at the same depth: the enclosed faction's own **shell layer** (its color, the same fresnel from the plane's normal,
clouds and twentieths of alpha as any shell) and the lit wall over it, tinted `ENCLOSED_MIX` (0.8) toward its color and lit
a little less (`ENCLOSED_WALL_WHITE`, 0.1; a wall between equals keeps `WALL_WHITE`, 0.18). So it reads as that faction's bubble
and the enclosing faction's translucent shells in front and behind do not swamp it (in the test scene every pixel over it is
nearer the enclosed faction's hue than the enclosing one's, mean saturation over 0.2).
*Measured* (headless Chromium on this machine, medians of 9, the 500-bubble cap; the card here is SwiftShader, the processor's
own, so its times are no guide to a real card, only to the ratio): the dense Sol view (1,582 systems), the processor at step 1
and step 3: hard seams 175 and 22 ms, the cheap way (`shade`) 176 and 28 ms, the exact march 499 and 67 ms; Thal 9258: 29 and
4.1 ms hard, 32 and 4.5 shade, 105 and 14 exact; the card: Sol 223 ms with `?bubblesmooth=0`, 1,112 ms smoothed, Thal 33 and 177 ms
(about 5 times the rays' work, from the march's steps over the blended spheres). The exact march is 3 to 4 times the processor's
frame, well over the 8 ms budget at step 3 even in Thal, which is why the processor's default is the cheap way. Parity of the
card against the processor's exact march, the same cases as before and the new ones (peanut, cluster, contact, enclosed): 99.6
to 99.99% of pixels within 8 levels, the alpha's twentieths the same in the same share, no more than 7 pixels of coverage
disagreeing (real-sol 99.92%, Thal 99.82%).
`tools/galmap-smooth-shots.mjs` (removed 2026-12-29) photographs
before and after (`docs/galmap-markers/smooth-*.png`, with a 3x crop each: a peanut, a lumpy cluster of eight, a peanut meeting
another faction, the enclosed amber bubble in its own color, two real views near Sol); `dev/gpu-parity.html`'s bubbles section
has the peanut, cluster, contact and enclosed cases as parity cases (`node tools/galmap-gpu-bubbles.mjs` (removed 2026-12-29)).
**The map's geometry on the card** (stage 2 of the port; RENDERER: GPU on a real card): the grid, the stems and
footings (the settled ones' ringed too), the stars' dots and glints in both views, the lanes, the route and the
previous route, the constellations' lines, the range rings and the selector arrows are drawn by WebGL2 in one shader
(`src/render/gpu/mapgeo-glsl.js`, uploaded by `mapgeo-gl.js`, packed by `mapgeo-pack.js`). The map's drawing code is
unchanged: where it takes the 2D context it is handed a recorder (the same `rect`, `px`, `line`, strokes,
`strokeStem` and `drawFooting`), which turns each into one 12-float instance (a fine stroke, a pixel line, a box,
a footing), and a pass is one instanced draw of quads. No GL lines or points: each line is a quad whose pixels' alpha
the shader works out, so 0.5 px strokes are the alpha-weighted pixels a canvas stroke is (the area of the pixel the stroke
covers), the pixel lines light the very pixels the processor's Bresenham walk does, and a footing's 24 half-pixel dots and
faint fill are worked out per pixel. It draws at the screen's own pixels (the UI's scale), put into the map's context with a
nearest-neighbor `drawImage`. **Layers** keep the processor's real order, which is not quite the one you'd guess: the grid;
its labels (2D); the stems and footings; the galaxy's own picture and then the stars and lanes, both added to the picture
(the stars are under the bubbles, as they always were); the constellations and the route preview; the regions (2D); the
range rings; the bubbles (stage 1, own canvas); emblems, ribbons and marks (2D); the route, where you are and the jump;
names (2D); the pick's stems; the sight (2D); the arrows. Because 2D drawing lies between them the geometry is
eight short passes through the frame, each put into the map at its place, not one: the cost is a few `drawImage`s of the
window, and a second WebGL2 canvas (`mapgl.js`) so a pass never wipes the bubbles' kept picture. Picking and hover stay
the processor's (a star's place and foot are worked out as before). If the card can't draw a pass (no WebGL2, lost, an
error) the processor draws that pass from the same recording, and three frames in a row of it turn the card's geometry
off until a reload; on a software card (SwiftShader) it stays on the processor, as the bubbles do. With the card the map
is given up to 12,000 stars (the processor's 3,000; `STAR_BUDGET_GPU` in `panels.js`, set through galview.js's live `BUDGET`).
`node tools/galmap-gpu-geometry.mjs [--shots]` compares the two in headless Chromium (the geometry section of
`dev/gpu-parity.html`; cases in `dev/galmap-cases.js`: the dense Sol view, zoomed out, close in, Thal 9258, the realistic
view, a route with lanes, the vertical arrows, constellations): 99.6 to 99.8% of the pixels within 8 levels (97.6% on the
route and lanes view), shots `docs/galmap-markers/gpu-map-*.png`. SwiftShader is the processor standing in for a card, so
its timings say nothing of a real card's (the card's passes there cost more than the canvas's own); not yet tried on a
real graphics card.
**Faction emblems** (`src/render/emblems.js`, shown with the bubbles):
each settled system has its faction's emblem up and left of its star, clear of
its name and stem, sized with the zoom (7, 9 or 15 px; none when there's less
room than that), the ones nearest the middle first, at most forty and none over
another. The four emblems are pixel art kept as data in three tones of the
faction's color (sheet: `docs/galmap-markers/emblems.png`): the Meridian Compact
a ring with one line run through it (a meridian over its poles); the Free
Lantern Worlds a hanging lantern, a bright flame in dark glass; the Hale Survey
Directorate a survey mark, a triangle with the measured point lit; the Cobalt
Reach Cooperative a cut crystal block, its top face lit. `drawEmblem(ctx,
faction, x, y, size)` draws one anywhere (a one-pixel dark outline round it so it
reads over stars), `emblemSizeFor(room)` picks the size. A bubble follows the
map's filters: a system the filter hides has none, Sol's and your own included
(their stars and names stay). The controller's Y
combinations (search, the bookmarks, clear the route, the system map, the view) work with the route
settings, the filters or the bookmarks open too.

The search looks through the stars within 120 ly of you, your bookmarked
systems wherever they are, and every real star the catalog
has, however far (Betelgeuse, Deneb, Sagittarius A*). Matches come best first
(a name that starts with what you typed, then one with a word that does, so
`87` finds "Yarr 8721"), nearer first each way; picking one picks it on the map
and glides there, or for one far away, flies there: out over the galaxy and
back in.

A plotted route keeps where it started as you fly it: the jumps made gray and
dashed behind you, the rest solid where the fuel aboard covers them and dashed
past where it runs out (scoop on the way and they come back solid), with how
many jumps are left of it.

The sky has its constellations while you fly: each a short figure of bright
stars joined by faint lines, its name under it (the Plough Horse, the Harp, the
Comb...). They're picked by their brightest star, so the same figures turn up
from system to system nearby, their shapes drifting as you travel.

The sky is the galaxy's own, the Milky Way's, seen from
wherever you are. The band across it is the galaxy's light summed along each
line of sight out to its edge, dimmed by the dust in front: a layer thinner
than the stars', thicker toward the inner galaxy, in clouds, and along the
arms. From Sol it's brightest toward Sagittarius, where the bulge shows above
and below a dark rift along the plane, and fainter toward the anticenter; deep
in the bulge the whole sky shines, and out on the rim the galaxy is a glow over
one side of a black sky. The real stars are where they are and as bright as
they look from where you are, at any distance: from Sol, Sirius is the
brightest, then Canopus, Alpha Centauri, Arcturus and Vega, and Deneb shows
from 2,600 ly away; from Alpha Centauri the Sun is a first-magnitude star. No
made-up star near Sol outshines the real bright ones there. A system with a
frame of its own (Sol's ecliptic) turns its whole sky into it. The band's map
(`src/render/skyband.js`) takes about 40 ms on arrival and is shared by every
system within the same 250 ly.

The ship's messages (what a button did, what just happened) show in the upper
left, under where you are, clear of the middle of the view; the flags go on
below them.

**The Trailglass Beetle** is the survey ship's rover (the Courser's too): a raised six-wheeled
SRV under a glass canopy. It carries a roof kit (the lift survey antenna, which points you
home with the lift's distance and bearing, or a work light) and a rear kit on the deck
behind the canopy, each weighing on its handling. It goes out only with the ship down on dry ground, a
world's own or a port standing on it: never from a station in space, an aerostat's pad in a giant's air, or over
water (an ocean port, a sea, a water world).

| Rear kit | What it does |
|---|---|
| Bare deck | nothing: the Beetle at its quickest |
| Cargo pallet | stopped on solid ground, gathers surface minerals (twice as fast with geological signals), up to 2 t |
| Passenger pod | two of your crew ride along (shown on the HUD); an engineer among them mends the rover |
| Xeno-biology lab | stopped on a world with biological signals, takes samples of its life, up to 4 |

What the pallet or the lab gathered goes into the hold when the rover is stowed (what
won't fit stays on its deck for next time), to sell at a market. The kits are swapped
while the rover is up its lift: at the rover bay's console (`Q`), or from the helm on
the role panel's VEHICLES tab (left and right on the kit). The roof kit also swaps at the
lift while driving (`M`). With the ship landed, the rover goes out from the helm too:
the role panel's HELM or VEHICLES tab, Enter; it drives itself back up its lift from
there, and stowed, you're back at the helm.

**Leaving the Beetle behind** (`src/flight/rover-parked.js`; docs/DECISIONS.md). The rover need not be stowed to take off: get up from the
seat (`X`), step out, walk to the ship's hatch and board, and lift off. It stays exactly where it was left, parked (brake on, its lights off
after 45 s), for as long as you stay in the system: it is drawn on its world when you fly back, kept in the save (the flight's `rover` craft),
and boarded again by walking up to its door. A waypoint, **Beetle (parked)**, marks the spot on the system map and the navigation list
(it follows the rover if it moves, and goes when you drive it or stow it). *Recall the rover* (the role panel, the bay, from the helm) is
for a Beetle near the ship: it drives itself home only with the ship **landed within 300 m** of it; anywhere else it says the ship must
land near it. **Jumping out of the system with it parked** asks first: "The Beetle is parked on Luna. It will be left behind. Jump anyway?";
the same jump button again (within 6 s, so a controller does it too) confirms. The Beetle is then lost for good and the rover bay is
empty (`roverLost` on the ship's record in the career, so it is saved; an older save has no flag: the rover is aboard): the role panel's
and the helm's *Deploy the Beetle* say "No rover aboard: buy one at a station or settlement". Every port, station or settlement, has a
**ROVER** entry in its services: a new Beetle for **6,500 cr** (Enter twice), **bare** (the bare deck, the survey antenna on the roof; kits are
swapped at the bay as ever), offered only while the bay is empty. `tests/rover-parked.test.mjs` keeps all of it.

**The Beetle is the user's Blender model** (`assets/vehicles/trailglass-beetle/`, the handover `assets/vehicles/TRAILGLASS_BEETLE_HANDOVER.md` is its spec), at its **real size**:
8.31 m long, 4.05 m wide on its wheels (wider than a city lane), 3.62 m high, the driver's eye in the port seat 2.70 m over the ground. `BEETLE_SCALE` is 1 now
(`src/flight/beetle-scale.js`) and the craft's origin is where its tires meet the ground (`SPEC.rover.clear` 2 cm). On the card (the RENDERER row's GPU) the rover is the model
(`src/vehicles/trailglass.js`, `trailglass-draw.js`, packed by `node tools/beetle-import.mjs` into `src/vehicles/data/trailglass-beetle.js`; run it again when the exports move,
`--check` says whether they have); on the processor, and with `?beetle=classic`, it is the old hand-coded mesh (`models.js beetleMesh`, drawn at `CLASSIC_SCALE` of its design to
stand about as big).
- **Levels.** The full model is 802,000 triangles, too many for a models pass whose every polygon is a record. The importer keeps, of the full model, the faces big enough to be seen
  at the game's own 320 x 180 from close by (the outside from 3 cm2 up, the cabin from 1.5 cm2, the tires from 10 cm2: a bolt or a thread is a sub-pixel greeble from the cab), the
  exports' own `lod1` (56,000 triangles) and `lod2` (19,000) whole. The level is chosen by the rover's length in the picture's own pixels (the LOD rule: full from 64 px, lod1 to 24 px,
  then lod2; a dithered crossfade across a band of a quarter either way, with hysteresis: `src/models/hdm.js lodPlan`), so none pops. The cabin (`inside`, with the black frit on the glass) is
  drawn only from inside or within 6 m; the glass is its own pass at half a screen door (none from the cab, where it would be a pane in the way); the flatbed's hooks only on the bare deck.
- **What moves.** Wheels roll and steer in the shader (the front and rear axles opposite ways, up to 26 degrees, the six-wheel geometry of `beetle-suspension.js`; the knuckle steers but does not
  roll); everything else a rig poses into the card's dynamic stream only while it is away from rest (`trailglass.js rigOf`): the doors and hatch about their hinges, the steps unfolding one on
  the next, the steering wheel 3.4 times the front wheels, and each wheel's two equal arms, knuckle, half shaft, tie rod, lever, damper and spring following that wheel's travel (a wheel over a rock,
  or the body kneeling). Lamps are lit by a mask on the instance (`SWITCHES`: headlights, markers, brakes, reverse, the signals blinking when it steers at speed, the cabin lamps, the cabin air's green
  and red, the thrusters); the headlamps, searchlights and reverse lamps throw their light on the ground as the game's lamps do.
- **The cockpit view is the model's cab**: the camera at the driver's eye, the dash, the one-hoop windshield and the roll hoop around you, head look, the steering wheel turning with the steering
  (the old flat cab is not drawn). The windshield's six readouts are live textures laid where the layout puts them by angle from the eye (`src/flight/roverscreens.js`): the speed with the power
  distributor and the hull, the wave scanner, the wheels' steering and travel, a heading-up map, the aft camera and the ship's distance and bearing. The chase camera stands 18.5 m back and 6.5 m up.
- **Leaving the seat** (the LEAVE button, `rover.leave`: Back on the pad, Escape or Backspace on the keys), when the rover is stopped: you stand in the aisle and walk the cabin (the left stick,
  the suit's own controls) over a floor worked out of the model's inside (a grid of cells where a hunched walk fits, with the side doors' step wells and the aisle between the seats); the rover is held
  parked. `E` at the seat takes it again; `E` in a side door's step well works the airlock (`src/flight/roverlock.js`): the rover **kneels 0.25 m**, the cabin **pumps down** (the red lamps), the door
  opens and the steps fold down; walk out and you are on the ground in your suit, the door stays open for you (it shuts by itself when you are 12 m away or off the ground). `E` outside at an open
  door steps in; `E` at the door inside shuts it: the steps stow, the door shuts, the cabin **fills** (the green lamps) and it rises. Your place in the rover's frame is saved with the walker.
  Not yet: the passenger module (`assets/vehicles/trailglass-beetle-passenger/`) on the flatbed (the old pod, pallet and lab stand on it, a fifth bigger).

**Rocks are terrain** (`src/flight/rockdrive.js`, from `craft.js`'s drive): the boulders and stones are the faceted lumps drawn (`rocks.js`, found
under a wheel by `rockTop` in `world3d.js`), and what they do to the Beetle depends on their size against its wheels (0.72 m in radius) and its belly
(0.83 m over the ground). Each of the six wheels rolls over the highest facet in its own patch of tire (so each stands on its own ground) and
the hull rides the plane through the six: it pitches and rolls as a wheel climbs, the suspension (`beetle-suspension.js`) taking what is left over.

**The body on its springs** (`src/flight/beetle-ride.js`, on all ground, rocks or none): the ground is read under each of the six tires, a plane is fitted to them within the suspension's
travel, and the body follows it on damped springs in heave, pitch and roll. It squats as it pulls away, dives under braking, rolls outward in a turn, takes a bump stop's hit and settles with a
bounce after a hop. The cab camera rides with it, a little eased; the chase camera stays level with the ground. The tuning is `RIDE` in that file (`docs/vehicles/beetle/suspension/`).

| Rock | What it does |
|---|---|
| Pebble, small stone (well under a wheel's radius) | a small jolt, a faint tick in the pad's motors, a trace of shake in the camera, about 1% of the speed |
| Medium rock (a wheel's height up to the belly's clearance) | the wheel that meets it climbs it, the hull pitches and rolls, a bump and a thump in the pad, and a share of the speed lost that grows with the speed (as the square of the height climbed, per wheel: about 12% for a half-meter stone, the six wheels each in turn). Over about 11 m/s a half-meter stone throws the hull up a little: it leaves the ground, comes down on its suspension and bounces; very fast it wears the hull a few percent (the ship's own knock rule) |
| Large boulder (a face above the belly's clearance steeper than the wheels' 34° slope limit) | a wall: head-on it stops the rover (a little bounce back) and damages the hull by the speed into it, at a slant it glances off and the nose turns along the face, with a heavy knock in the pad and the camera. A face shallower than 34° is climbed, at a crawl (3.5 m/s) |

A ship or a skiff won't settle with a boulder under its belly either: between its feet it clears 30% of its own height over the ground (about 3 m
for the ship), more and it says so ("Rock under the hull"), slides off away from it and must be set down on clearer ground, as it does on a slope
steeper than its gear takes. On foot is unchanged.

Pictures: `node tools/rover-rock-shots.mjs` (the rover climbing a half-meter stone, and stopped against a boulder: `docs/surfaces/rover-rock-*.png`). Tests: `tests/rockdrive.test.mjs`.

**In the chase view** (the camera lags a little behind the ship's turning: Camera lag, in the video options) what reads off the nose is laid out round where the nose points (above the ship, not on it): the
reticle, the pitch ladder and its pitch, and the stick. A small ring with wings marks where the ship is actually going
when that's off the nose (sliding or drifting); from the helm too. In gravitational cruise the distance ticks run as a tunnel
from beside the ship toward where it's headed (from the helm, straight across the view as before).

**The dashboard** (a ship, in the cockpit and the chase view; the rover too, its speed over the ground on the arc, its own hologram and no shield rings, the roof kit's word among the flags): the
instruments sit along the foot of the view on a dark band, as a ship's
console has them. In the middle is the radar. Each contact stands on a stem
from where it is on the radar's plane up (or down) to where it is: ships as
small triangles pointing up (whichever way they're headed), stations and things as
solid squares, hostile ones red, the rest orange, and gray what's beyond the
sensors' 8 km lock (they can't be targeted till they're nearer). The target's
is inside `< >`. The rocks of a ring or a belt show as they are to the radar's
scale, and a world close by sits on its rim. In gravitational cruise the radar shows
the system round you on a log scale out to about 200 light-seconds: the star,
the worlds and moons as balls, the station, the ships in gravitational cruise. Round
the radar's right side, from about five o'clock to one, is the speed: the arc
fills with the speed you're making, a white marker is where the throttle's
set, and a blue band outside it is the safe range (in gravitational cruise with a
target, the speeds that reach it in twelve to six seconds, sliding down the
arc as you close on it). Round its left side, mirrored up to eleven, is the
heat, its percent at the top. Beyond the speed is the power distributor, laid
out as the D-pad feeds it (see the power distributor below), then your ship as a hologram, seen from behind and above,
that tips the way you're turning (nose down as you pitch down, banked as you
roll) and levels out as the turn ends. Three rings round it are the shield's
strength: the outer fades first as it's depleted, a third each, gradually,
then the middle, then the inner, and they fill back the other way as it
recovers. The shield itself shows as a holographic bubble only where you're
being fired on: the patch a hit struck lights up, and ripples spread out
over the bubble from the spot like drops on still water (red on the hull once
the shield's down). The holograms (yours and the target's) show only the side turned toward you, drawn as a faint
solid glow with its outline and sharp creases over it: what's behind the near side stays hidden until it turns
toward you. The shield's percent is over it. Round the foot of its rings is the hull's meter, a curved band lit from
the left as far as the hull goes, green, amber under 60%, red under 30%, its percent under it. Beside it are the fuel
and the ship's status lights: FUEL with the rate it's burning (tons an hour: gravity drive burns it, the thrusters
don't), a bar as full as the tank (red under a fifth), and three lights, lit when on: MASS LOCKED (inside a station, or
within 5 km of one; docked too), LANDING GEAR (down) and CARGO SCOOP (out). They were text flags on the left (the
skiff keeps its gear's). Where the UI layer is too narrow for them beside the hologram (a big UI size on a 16:9
screen), they sit up over the right end of the dashboard on a dark backing, and the prompts above them. Up to the
radar's left is the
compass, a ball of grid with you at its middle: the target is where its direction
pierces the ball (right and up of the nose), a solid dot when it's ahead and a
hollow ring when it's behind. Dead ahead is the middle with a solid dot, 90 degrees
off is the rim, and dead behind is the middle again with a hollow ring; behind and
a little left is a hollow ring just left of the middle, never thrown out to the rim.
The old layout's compass (the suit's, bottom left) is the same widget. Screenshots
at 3x, before and after, with the target dead behind, behind and left, and ahead,
are in `docs/hud-compass/` (made by `node tools/hud-compass-shots.mjs`); the
projection is `compassPoint` in `src/flight/hud.js`, tested in
`tests/hud-compass.test.mjs`.
Then the target itself: a ship, the station, a settlement or a
canister as an orange hologram turned exactly as it faces you (red for a
hostile), a world or a star as the half of its ball facing you, its north kept up
whichever way you roll, its surface faint under its lines of latitude and longitude;
and, left of that, its name, what it is, how far, and for a ship its shield
and hull. The rover and the suit keep the old layout.

**Film grain, color fringes, dark corners** (Options, Video: three settings,
each off, subtle or strong; all subtle to start): the picture as an old camera
would show it, for a retro sci-fi monitor feel. **Film grain** flickers over
it; **color fringes** split its colors a hair toward the edges (red outward,
blue inward, as a cheap lens does); **dark corners** shade the corners. They
were one setting, FILM LOOK: whoever had set it starts with all three as they
had it. With all three off there's no film pass at all, and a part that's off
costs nothing. The speeder widens the fringes and darkens the corners at speed,
only where they're on. The HUD is drawn over it, crisp. It's one shader on the
card, canvas compositing on the processor, at half the screen's size, scaled up
once (`src/render/film.js`; pictures in `docs/film-split/`,
`tools/film-split-shots.mjs`).

**Controller** (Options, Game): how the pad's buttons are named on screen,
in the prompts, the hold wheels and the Controls screen. AUTO goes by the
pad's make, from the name the browser reports (a PlayStation or a Nintendo
pad by name or vendor id; anything else as Xbox, whose layout the browser's
standard mapping is). XBOX: A B X Y, LB RB LT RT, BACK START. PLAYSTATION: its
cross, circle, square and triangle, L1 R1 L2 R2, L3 R3, SHARE OPTIONS.
SWITCH: each face button as Nintendo draws it, four small rings in a diamond
with the one meant filled (so the swapped letters never mislead), L R ZL ZR,
− +. GENERIC: the same diamonds, by where the button sits, with L1 R1 L2 R2
and SELECT START, for a pad whose letters are its maker's own.

**FPS counter** (Options, Video): frames a second, small at the top of the screen in the game's own pixel font;
green, amber below 50, red below 30.

**HUD style** (Options, Video): CLASSIC (the HUD as it always was, the default) or a new one, built from a list of tiles (`src/flight/hudtiles.js`:
each tile has a size, an anchor and a "show when" rule; a style is that list with its own skin, `src/flight/hudstyles/`). Kept in the browser like the
FPS counter; `?hud=console|visor|cluster|halo|classic` in the address tries one for that visit without changing the setting; `F8` (LS+D-LEFT on a pad) steps to the next
style in flight. The styles are playable mockups made real (see `docs/hud-concepts/README.md`; pictures from the game itself in `docs/hud-styles/`,
made by `node tools/hud-styles-shots.mjs`). Each shows everything CLASSIC shows, in its own way; the docked menu, the skiff, the rover and the suit
have no design in them yet and keep the classic HUD. Where the game has data for the concepts' new items they show (the mission and its time left, the hold
`HOLD 12/48`, the modules' health, the warp drive's cooldown, gravity over a world); where it has none (limpets, wingmates, radiation,
temperature, channels in the comms) they are left out rather than faked. The four styles: **CONSOLE** (a cockpit console along the foot: your ship, heat, fuel and gun
charge as LED columns, the power distributor, the throttle lever with its safe band, the radar, the target on its own glass; lamps on its lip for mass lock,
gear, scoop, lights, flight assist, hardpoints, wanted, the dock computer; a rail across the top with the mode, place and route; a threat wedge on the canopy rim
for what is on your tail; on a tall UI layer two more bays, the modules and the mission; the held-button menu is a screen rising from the console's lip) and **VISOR**
(a helmet visor: the middle clear, shield and hull as arcs up the left of the rim, speed with its safe band and the throttle's mark up the right, heat and fuel
along the foot; ice-white ink, amber and red only for what wants you; the radar and the power distributor (three short columns over the radar, the outer two raised and leaning in as the rim curves) come up from the foot
as the danger grows; the target, mission and damage cards come with news and go after a few seconds; the held-button menu is a ring in the middle. It also has
**your ship's hologram** (its shield rings and hull) in the foot's left corner and **the target's** in the right, only with a target; **status pips** in one row
along the very foot, each lit only while it is true (wanted, overheat, mass lock, flight assist off, shields off, hardpoints and the fire group with the guns'
charge, gear, lights, cargo scoop, night vision, silent running, heat sink, the dock computer, the drive's cooldown, chaff, shield cell), amber or red only for the
warnings; **the gravity drive approach card** (the distance on a curved scale with the safe-drop window of a station lit, flashing DROP NOW with J when you are inside
it and slow enough, the speed, the ETA and the throttle's advice from the blue band) and **an altitude readout over a world** (altitude, climb or sink, the line
gravity drive needs or where it would drop you, the glide's end, gravity) with its curved log scale inside the right rim. Two settings on the VIDEO page, shown there
only while VISOR is the HUD style, kept in the browser as the style is: **VISOR COMPASS**, OVAL (the default: the whole visor oval is the compass sphere, the target's
direction projected inside it by the same orthographic rule as the compass ball, the middle dead ahead, the rim 90 degrees off, a filled mark in front, a hollow one
behind, dead behind hollow at the middle, the oval's own axes scaling x and y; the mark fades while the target itself is in view ahead, its bracket saying it), BALL
(the small conventional ball beside the target's hologram) or BOTH; and **VISOR RADAR**, SCOPE (the default: the radar at the foot), RIM (the contacts as small ticks
just outside the oval at their bearing, ahead at the top and behind at the foot, a T above you and an upside-down T below, red when hostile, the nearest brightest;
the scope still shows in gravitational cruise and over a docking pad, where it is the pad's scope) or BOTH. Pictures: `docs/hud-styles/visor2-*.png`, made by
`node tools/visor-shots.mjs`; its drawing cost in `docs/hud-styles/draw-times-visor2-ui1.txt`) and **CLUSTER**
(two columns of titled tiles: SHIP with the hologram and its bars, ARMS with the fire groups and the kit, MODULES, COMMS on a tall layer; TARGET, NAV with the route, the
jump and the drive's cooldown, MISSION with the hold, ENVIRONMENT over a world; the throttle, radar, power distributor (the D-pad's glyph, then its three columns) and speed on the foot; a ribbon of status
lights; a tile with nothing to say is not drawn; with a button held, the tiles it works on turn into its button lists: ship utilities, fire groups, target cycling) and **HALO** (a ring round the nose: shield and hull on its left, speed
with the safe band and the throttle's mark on its right, heat and fuel under it, the guns' charge over it, the power distributor as three short arcs at the left, middle and right of its foot; contacts
not in front of you on a bearing ring just outside it, hostiles as red triangles; a threat flares the ring red where it lies and a wedge names it; thin and quiet
in calm space, thick and lit in combat; the place, flags, route, mission, comms, target card and prompts in the corners; the held-button menu opens inside the ring).
**The power distributor (SYS, ENG, WEP) is laid out as the D-pad feeds it**, controller first, in every style: three columns side by side, SYS on the left (D-pad
left), ENG in the middle (up), WEP on the right (right), each four pips (half pips are the lit lower part of a cell) growing upward, its label under it, and a small
D-pad glyph (CLASSIC and CONSOLE over the middle column, CLUSTER at its left, VISOR at its right) whose arms are the columns' colors, left blue, up amber, right red,
and whose down arm (the balance, down on the D-pad) lights green when the split is off balance. CLASSIC has it beyond the speed arc and CONSOLE in its bay (SYS ENG WEP as
S E W); CLUSTER in its foot; VISOR along the oval's foot, fading with the danger as it did, the outer two columns raised and leaning in; HALO as three short radial
arcs standing on the ring's foot at the left, middle and right, with a wedge and a letter each once the ring is lit. The keyboard keeps `5` `6` `7` and `8` (the rover's
the same). Pictures with an uneven 4 / 1 / 1 split: `docs/hud-pips/*-pips.png`, made by `node tools/hud-pips-shots.mjs`, which also makes the hologram's before and
after (`docs/hud-pips/hologram-*-before-after.png`). **Your ship's hologram is no longer mirrored**: it turns and banks the way the ship does (yaw right: the nose swings
right; roll right: the starboard wing goes down on the right), and a hit on your starboard side ripples on the right of its shield; the hull's own frame is the
mirror of the flight's right-handed one, and its view had been built as if it were not.
The VISOR and HALO get louder as the danger grows (a hostile close, a lock on you, a low shield or hull, heat, a hit, an interdiction), and fall quiet over a few
seconds. The cost of drawing each, in the browser's own canvas on the combat frame: `docs/hud-styles/draw-times-ui1.txt` (a 320x180 layer) and `-ui0.4.txt` (960x540).

**The message panel** (the owner's direction, 2026-12-24: every word the HUD says in one place): one box on the HUD holds all its transient text, the
pilot's own messages, the craft's (thin ice, too deep, mass locked...), the comms, the transition banners (GLIDE, GLIDE COMPLETE, LANDED...), the ground
check's word, the glide about to break, a star too close; under a rule, what is live: the steer-to-mark cue (`MARK 042° · 6.2 KM...`), the prompts (what
the buttons do now, on one line where they fit: `J ABORT THE JUMP · TO KEPLER: 40%`, SAFE DROP: J) and the idle hint; the help, while it's up, heads it.
Newest at the foot, by the prompts; each line has its severity's color down its left edge (white news, amber warnings, red danger, blinking), the comms
theirs, a banner its class's; a repeat refreshes its one line instead of stacking ("Thin ice nearby" said every second is one line); at most four
messages show, each for its time (6 s news, 8 warnings, 10 danger, 14 comms) and then fade in three steps. Every HUD style places it where its layout
has room: CLASSIC and CONSOLE bottom left over the dashboard, HALO bottom left of the radar, VISOR and CLUSTER over the foot's middle; the walk at its
foot's right; the Beetle's glass on its comms tile. On the view stays only what points at something: brackets, markers and their labels, the compass,
the gauges. **The message log**: `SHIFT+T` (X+A on a pad; every place: ship, rover, on foot) opens the comms panel on its new **LOG** tab, every line said
this session with the ship's clock and how many times it came (Q/E or the bumpers switch COMMS and LOG). `src/flight/msglog.js` (the log),
`src/flight/msgpanel.js` (the panel); `docs/hud/message-panel/README.md`, pictures before and after made by `node tools/message-panel-shots.mjs [--before]`.

**Version** (Options, Game): the latest commit on GitHub's main branch, asked of GitHub when you open the options
(Enter on it asks again): its short hash, and below it how long ago and what it was. Any push shows here, whatever it
changed. The page you're playing is what GitHub Pages last published, usually a minute or two behind it: reload once
the hash changes.

**Screen** (Options, Video): how the picture fills the screen. FIT (the default) makes it as big as fits, keeping its
shape. PIXEL PERFECT keeps every pixel the same size, a whole number of the screen's pixels each, with black bars round
it. FILL SCREEN uses the whole screen while you walk or fly: on a screen wider than 16:9 (a phone like the S23 Ultra,
an ultrawide) the picture is drawn wider, up to 21:9, showing more of the world to the sides with nothing stretched.
The ship's cameras keep their 16:9.

**Render scale** (Options, Video): the 3D drawn at 1× (the game's own
320×180), 1.5× (480×270), 2× (640×360) or 3× (960×540), or AUTO, which picks
the scale as the frames allow. More pixels across the same view make edges,
far ships and thin lines sharper, at the cost of speed (2× is four times the
pixels to draw). Flying and walking alike, the ship's hull and everything
outside the windows with it; the HUD and the panels are drawn
on their own layer as before. With the film look on, the picture keeps all
its pixels above 2× too (it used to be put together at half the screen's
size).

Invert Y flips the turning too. Picking a star (a click, A, or ↑ ↓) glides
the map to center on it, so the crosshair in the middle sits on it, and back
to you takes you home the same way. The picked star stays marked however far
you move the map from it. Your own system stands on its stem to
the plane like every star, its foot ringed on the grid. Inhabited stars wear a
turning ring of their faction's color (a wider one with a station), and the
names of the stars in jump range show, inhabited first. The header gives the
coordinates of the map's middle, and the grid's lines are labeled with theirs
where they run out of the view, along its foot and its left side (X and Y on
the plane, in light-years).

Faint lines from your system are the jump lanes, run as the route settings
would run a route: on FASTEST, a line to every system within the longest jump
allowed (and, with MAX JUMP set shorter than the ship's reach, on from each of
those to the next, hop by hop, while the fuel lasts); on ECONOMICAL, short
hops on and on as far as the fuel goes. Each system is joined to the one
you'd reach it from on the cheapest way in fuel; the lines are drawn a little
brighter where they meet the picked star. The route settings (`N`, LB) set how routes are plotted:
- ECONOMICAL (the default; routes up to 1,000 ly): short jumps, about half
  the ship's reach, that sip fuel (a jump's fuel grows faster than its
  length, so two half jumps cost less than one full one), for a jump or two
  more
- FASTEST (routes up to 5,000 ly): the longest jumps and the fewest stops,
  each jump up to MAX JUMP: a slider (←/→) from a quarter of the ship's
  reach on a full tank up to all of it, which is where it starts

The panel shows the drive's range and what the fuel aboard reaches, the fuel
and the cargo, and the picked star's route as it would be plotted (jumps,
distance, fuel). That route is drawn thin on the map before you plot it, so
you can see the way it would go; plotting it (`Enter`) draws it bold. The
jump lanes can be turned off there too.

**Map modes, the display and the filters.** The map's side panel has three pages
(`Tab` opens it and steps them, RB and LB on the controller, or click a page's
name): MODE, DISPLAY and FILTERS.

*MODE* picks one map mode at a time (`O` opens it; ← → on its first row, or
`Enter`, steps through them). On the controller the D-pad only navigates: A
switches a row on and off, B goes back, and left and right step only the rows
with several values or a slider (the same in the main menu's options, the
controls, graphics and audio screens and the ship's panels). Each recolors every star by one category, with a
legend of its own: a **Toggle all** row, each category with its color swatch
(`Enter`, A or a click hides the systems of that category and shows them again), and **Apply
filter to route**, which makes the route planner go round the systems this
mode's filter hides (never the goal itself; if there is no way round, it says
so). Each mode keeps its own hidden categories and its own route switch. The
modes: **Default** (stars in their class's color; its route switch applies the
FILTERS page's filter), **Allegiance** (none, independent, and each of the four
major factions), **Economy**, **Government**, **Security**, **State** (the state of the system's ruling minor faction: None, Retreat, War, Lockdown, Civil Unrest, Civil War, Boom, Expansion, Bust, Outbreak, Famine, Election, Investment, Civil Liberty, Incursion, Blight, Natural Disaster, Infrastructure Failure, Drought, Terrorist Attack, Public Holiday and Counterstrike, seeded from the galaxy, the system and the week, `systemProfile`'s `period`; systems with no one in them are None; see `docs/galaxy-map/state-mode.png`), **Star class** (O to
M, the giants and supergiants the catalog has, brown and methane dwarfs, white
dwarfs, neutron stars, black holes) and **Visited** (systems you have been in,
charted or jumped to, from your record, and not; cyan against red, you where
you are, and a save from before the record was kept is filled in from its
charts, where you are and where you began). The map's header names the
mode, and the foot of the star's panel sums up what is hidden. In the realistic view the modes' colors replace the
stars' own light's, and hidden systems are hidden in both views, whichever they are: Sol, the system you are in and the picked one
get no exemption, stem, name, bubble and emblem go with them; only a stop of the
plotted route stays drawn, so the route's line is not broken. The stems are fine lines like the grid's, fading out just before their
star, and their footings fine rings of dots with a transparent fill.

*DISPLAY* holds the view rows (realistic view, faction territory, system size and population scaling, stems out to, the
settled mark and its radius) and switches, all on to start with and kept with your record: the
**grid** (and its coordinates), **system names**, **region names** (the
settled regions' and the arms'), **sector boundaries** and **sector names** (the galaxy cut into 1,300 ly cubes on its own frame, Sol and
Sagittarius A* each at the center of one, 20 sectors apart: the boundaries are faint lines on the grid plane, from a few hundred ly out, fading
in the far zoom as they crowd; the names sit at the sectors' centers from about 250 to 8,000 ly out, where a sector is wide enough on the screen. A sector's
name comes from its grid index alone, so it is the same in every game: the 26 round Sol take their direction's real constellation (Sagittarius
toward the core, Cygnus on the way of the spin, Coma Berenices above), the one with Sagittarius A* is Galactic Core, and the rest are made from syllables
(Dravel Reach, Suvokern Fringe). The picked system's info gives its sector; `src/flight/sectors.js`), **constellations** (the real constellations'
lines between their catalog stars, drawn in 3D, with their names where a figure
is big enough to read: Orion, Gemini, Cygnus, Leo, Centaurus, Cetus, Ophiuchus,
Piscis Austrinus, Andromeda, Virgo and Canis Minor, as far as the catalog's
real stars go), **system lanes** (the same switch as the route settings'),
**navigation route** (the way ahead and the thin route to the picked star),
**previous route path** (the dashed gray path behind you), **mission marker**
(an amber diamond over each active mission's system), **ship locations** (a
small cyan ship under each system where one of your ships is docked or
stored) and **bookmarks**.

*FILTERS* (the page `Tab` used to open) picks what the map shows:
each kind of star on its own (O, B, A, F, G, K and M, L and T dwarfs, white
dwarfs, neutron stars, black holes), inhabited and uninhabited systems, each
allegiance, only those with a station, fuel to scoop or in jump range, and the
population, on two sliders (at least, at most) stepping from none to a
hundred billion by tens. A filter left on is summed up at the foot of the
star's panel, and kept with your record. The picked star, the jump and the
route always show. Zoom out past 120 ly and the map shows the settled regions instead
of stars: each faction's bubble with its name, over a haze of the stars'
density, out to thousands of light-years.

The panel on the right tells you about the picked star: its class and
coordinates, the jump and its fuel, and for an inhabited system its faction,
government, security, economy and population, the minor factions that share
it with their influence and state (the controlling one starred), its worlds,
its station and settlement, and whether it can be scooped.

What a settled system is made of (all from the galaxy seed and its id, the
same every time). **Allegiance**: one of the four major factions, or
Independent for an outpost out in the dark in no faction's region. **Government**:
Anarchy, Criminal, Colony, Democracy, Imperial, Corporate, Communist, Feudal, Dictatorship,
Theocracy, Cooperative, Patronage, Confederacy, Prison Colony, Workshop,
Detention Center, Private Ownership or Megaconstruction (None for an empty
system), each faction with its own weights (Meridian mostly Corporate and
Patronage, the Lantern Worlds Democracy, Cooperative and Confederacy, Hale
Dictatorship, Corporate and Imperial, Cobalt Cooperative and Communist), the
frontier leaning to Colony, Anarchy and above all Criminal (its own government,
rare in a faction's heart, common out in the outposts and on the frontier). **Economy**: one or two of Extraction (giants, belts),
Industrial (worlds to land on), Agriculture (seas), Terraforming (worlds not yet
fit to live on, or a Megaconstruction), High Tech and Service (the populous),
Tourism (rings, several seas, a famous or dead star), Military (near the heart
of a faction's region, hard-handed governments), Refinery (the systems round
mine) and Colony. **Security** from government and people: High, Medium or Low
for the policed (police answer trouble in those, as fast as the tier says),
Unpoliced for the empty and the tiny, and Low, Medium or High Criminal for
Anarchy and Criminal by their population (no police there).

A press picks a star. Held a second on the picked star (A, the mouse button,
or `Enter`), a ring filling round it, it plots a route there, one jump or
many: hops the drive can make, round the rifts, by scoopable stars where it
can. Held again on the star the route goes to, the ring fills red and the
route is cleared; let go partway and nothing changes. A quick tap on the
picked star (or picking your own system again) lets it go, none picked. It's drawn on the map solid while your fuel lasts and dashed past where
the tank runs dry (from there you'll need to scoop or refuel at a station),
with the scoopable stops marked. The first hop is set as your jump, and each
arrival sets the next. `X` (Y+D-DOWN) clears the route and the jump it set,
as the line under the route says. `2` (Y+D-RIGHT) opens the picked
star's system map, its worlds and ports, and `Esc` brings you back.

The cockpit's panels follow Elite's. The left one (`1`, X+D-LEFT) has four
tabs (`Q` `E`, or RB and LB): NAVIGATION, everything worth flying to (the
worlds, the station and settlements, the signals: pick one to target it for
the trip); TRANSACTIONS, your missions with their pay and time left, bounty
vouchers to claim and any bounty on you; CONTACTS, whatever is within 30 km:
the ships, canisters, creatures in a giant's air (within 3 km), and the station or settlement, where a port's menu has
REQUEST DOCKING (within 8 km, or over the settlement) and TARGET; and TARGET,
what you've targeted, with a ship's shields and hull. The ship's panel (`4`,
X+D-RIGHT) has STATUS (the hull, shields, fuel, cargo, jump range, heat,
power and rebuy, and you: credits, rank, legal status, record), MODULES (each
module's class, power draw and integrity, the guns, shield generator, fuel
scoop and docking computer switchable off), INVENTORY (the hold and mission
cargo; `Enter` twice jettisons a canister) and FUNCTIONS (flight assist,
rotational correction, the gear, the cargo scoop, the docking computer, orbit
lines, the left stick, the scanner's range, the view).

Bookmarks mark what you want to find again: a system on the galaxy map (`B`,
RS on the controller), a star, world, moon, station or settlement on a system
map (`B`, X), this system's or another's, or on the navigation list
(`Shift`+`B`, X). They're kept with your record. Bookmarked systems wear a pink
ribbon on the galaxy map, near or zoomed far out, with their names; bookmarked
worlds and ports wear one on the system map and the navigation list. `M`
(Y+D-LEFT) lists them on the galaxy map, nearest first: pick a system and the
map flies to it; pick a world or a port and its system's map opens on it.

Pick a star and `Enter` to set it. Its jump
marker (a diamond) then shows where it lies in your sky: turn to face it (within
about 7°) with nothing in the way. A world, the star or the station between you
and it blocks the jump (the marker goes red), so fly round it. `K` charges, and
the charge holds only while you keep facing it (within 12°) with the way clear.
`K` to charge
the hyperspace drive (clear of the station, gear up). As the jump takes you,
the system streaks past you into the tunnel; after it, the new system streaks
back into view and settles, and you come out in gravitational cruise near the new
star, on the side you came from. A jump burns up to 8 t of the 64 t tank at
full range; gravity drive sips it (nearly three hours on a full tank). Fly
close round a scoopable star (O, B, A, F, G, K or M) in gravitational cruise to scoop:
the closer you go, the faster the tank fills and the hotter the ship runs.
Past full heat the hull starts to burn.

Flying has its own sound, all of it synthesized:
- the engines under the throttle
- the gravity drive drone climbing with speed
- a star's roar while scooping, and the drive's charge whine
- the guns (pulses zap, a beam hums), hits on the shield and on the hull
- explosions with their debris crackle
- docking clamps, comms beeps, alarms when the shield is down, the hull low or
  the heat high

The score has three moods that crossfade as things change: open pads and a
sparse arpeggio for exploring, a driving pulse with percussion for a fight,
and warm chords near a station or a settlement. `M` mutes it with the rest.
Quieter situations play composed scores instead (the music director,
`src/audio/music-director.js`, crossfading over 3 s): open-space exploring
rotates through Unbounded, Far Horizon and Cosmic Sirens (about 4 minutes each,
in an order seeded per game; Sirens is favored far from any world and in
gravity drive); on foot or in the rover on a world, Nightward; while the mining
laser works (3 s in, held 8 s after), Ore Run (improved), or Ring Harvest in a
ring or an asteroid belt. Combat and the station keep the moods above, and a
track plays at least 12 s before another replaces it. The Music slider and the
mute cover all of it.

Space has its dangers. Away from the station, and more often in systems where
nobody lives, pirates find you. In gravitational cruise one can try to pull you out.
An escape vector appears: keep your nose on it to fill your bar before the
pirate fills theirs and you stay in gravitational cruise. Lose and you're dragged out
with a knock to the hull and the drive cooling down. Drop out yourself (`J`)
to face them without the damage. Your ship has four lasers on its forward
hardpoints (the dorsal pair and the pair at the bow; click with the mouse
captured, or hold RT; they draw on a weapons capacitor that recharges), each
beam leaving its own barrel and running straight along the nose. Every
hardpoint has a size and holds a weapon of its own (see Hardpoints and outfitting
below), so a ship can carry a mix. A dot on the
reticle for each gun shows where its line is at your target's distance (or
500 m out), so you can see which will connect up close; the reticle itself
sits on the nose's line, where they all point at long range. A mining laser
is a weapon like the rest, on any hardpoint it fits (several, if you like). There's a shield over the hull. The shield comes back a few
seconds after the last hit, a downed one takes longer. `H` targets the nearest
threat, and the target panel shows its shield, its hull and any bounty.
Pirates press an attack, break off when they get close, come round again, and
run when they're badly hurt. A wanted ship you destroy earns its bounty, paid
when you next dock in that system. Shoot a clean ship (one of the station's
visitors, say) and there's a bounty on you there: the station won't let you
dock, and its patrols come for you. Kill one and your notoriety rises (it
wears off). If your ship is destroyed the insurer gets you back, for a fee,
and the bounties you hadn't claimed are lost. Every wreck leaves materials
behind (hull scrap, alloys, reactor parts and the like, more from a bigger
ship), and a pirate its stolen cargo too. They show on the scanner as small
plus signs (magenta materials, amber cargo, and a salvage mission's canister),
and in the navigation list. Deploy the cargo scoop (`Home`) and scoop them
(slow, within 60 m), and they sell when you next dock. The OUTFIT tab in a port's services fits better kit, as a set of
folders (see Hardpoints and outfitting below). You pay a part's price and get half
the old one's price back; what a port stocks is its own (each port has its own shelf, the same on each visit):
- pulse, burst or beam lasers, or kinetic multi-cannons or cannons (below), a hardpoint at a time
- gimballed or turreted mounts for the guns (below)
- a reinforced or prismatic shield
- a charged capacitor
- a wide-mouth fuel scoop
- a mining laser, on any hardpoint

### Hardpoints and outfitting

Each ship type's hardpoints have a **size**: small, medium, large or huge. A weapon fits a
hardpoint **its own size or larger** (a medium weapon on a medium or a large one, never a
small one), and its damage, its draw on the capacitor, its heat, the power it draws, its rounds
(if kinetic) and its price all grow with its size. Each hardpoint holds **its own weapon**, so a
ship can mix a burst laser, a beam, a multi-cannon and a mining laser across its hardpoints.
How they're mounted (fixed, gimballed, turreted) is still the ship's, as outfitting has always had it.

| Ship | Hardpoints |
|---|---|
| Survey ship | 2 large (ventral, port and starboard), 2 medium (dorsal), 2 small (at the bow); built with a pulse laser on each of the four forward ones |
| Linnet | 2 small (nose) |
| Kestrel | 2 large (wings) |
| Courser | 2 medium (wings), 2 small (nose) |
| Latchwing | 2 small (rails) |

The **mining laser** has no hardpoint of its own: it's an ordinary weapon, small, so it fits any
hardpoint, and a ship can carry several (it mines from each hardpoint that has one, as the fire
groups below fire them). The data can mark a hardpoint `miningOnly` (it then takes a mining laser and
nothing else) if a ship is designed that way; none is. A ship's damage is reckoned against the guns it was built with at their own
sizes, so a ship fitted as it came has the damage it always had; a gun on a hardpoint it
wasn't built to arm adds to it. The pulse laser is standard issue: it fetches nothing
when sold, and the small one is free. Everything else sells for a share of its price that depends on where you sell it
(**Resale**, below).

**Module storage.** Every weapon and utility you own is an item: fitted to a hardpoint or utility mount, or stored
at the station where you took it off, like a stored ship. Buying costs the price; **fitting one from storage is free**;
**swapping** a module for another, or **taking one off**, puts the old one into storage at that station (no sale, no
trade-in); **selling** is its own act, from the slot or from STORAGE, at the rate the place pays (**Resale**, below). A stored kinetic weapon keeps the rounds it had left. A weapon's mount type (fixed,
gimballed, turreted) is the ship's, so it isn't kept on the item. A hardpoint whose weapon goes to storage goes back to `-` in
every fire group, and a weapon fitted from storage starts on `-` too.

**Resale.** A weapon or utility, fitted or stored, fetches `resaleRate(module, place)` of its price (`src/flight/resale.js`):
half, moved by where you are, kept between 30% and 85% and rounded to a whole percent, so the credits are the price times
exactly the percentage the menu shows. The pulse laser (standard issue) and an empty mount stay at nothing everywhere.
Every sale goes through it: from a hardpoint, from a utility mount and from STORAGE (selling a ship moves its modules into
storage, so it sells none). With no place given (a test, a dev page) the rate is the plain half. The factors, each a change
in points of the rate (the biggest of them is what the menu's reason line names):
- **the system's economy**, read as the market reads it (`market.js` `economiesOf`: any economy of a mixed system counts, so the
  best pays). Military pays +12 for weapons (+6 advanced utilities, +3 utilities); High Tech +12 for beams and the ECM and shield
  cells, +3 other weapons, +4 utilities; Industrial +12 for kinetics (+4 mining lasers); Extraction +14 and Refinery +12 for mining
  lasers (Extraction +4 kinetics); Terraforming +5 mining lasers; Colony +3 kinetics; Agriculture -8, Tourism -9 and Service -6 for weapons
- **the station**: an outpost -6, a settlement -3, a spire station +1; and its type's size (`stationtypes.js` reach: a habitat
  cylinder about +4, a patchwork station about -0.5, a drum about -1)
- **the state** of the controlling faction (`systemProfile` `minor[0].state`): War +8 for weapons, Lockdown +3, Boom +3, Expansion and
  Investment +2 for everything, Bust -4, Famine and Retreat -2, Civil Unrest +3 weapons and -2 the rest, Civil War +7 weapons and -3 the rest, Incursion +4 and Counterstrike +5 for weapons, Outbreak, Blight, Drought, Natural Disaster, Infrastructure Failure -1 to -3, Terrorist Attack +2 weapons and -1
- **security**: lawless space (the criminal tiers, Unpoliced) +4 for weapons, a High security system -2
- **whether the station stocks it** (`stockAt`: its kinds and the largest size it carries; every station has the whole utility
  kit): +3
- **the port**: a steady +/-3 from the port's id (the same each visit, as `stockAt` is)

The ship-wide choices (mounts, shield, capacitor, fuel scoop, pressure hull) follow the same rules as a class of their own, "ship systems": Military pays the most for them, then High Tech and Industrial; Tourism and Agriculture a little less. Swapping one pays back the old one's resale value at that station (the stock fittings are worth nothing).

In the OUTFIT menu the SELL rows say it: `+4,200 CR (70%)` on a hardpoint's or mount's folder, `SELL 4,200 CR (70%)` on a
STORAGE row, and the folder (or STORAGE) shows a line why, from the factor that moves what's sold there the most: "Military
economy pays more for weapons", "Tourism economy pays less for weapons", "Outposts pay less". Pictures:
`docs/outfitting/11-resale-*.png`, the same six modules in STORAGE at a Military system at war (70% for a burst laser) and at a Tourism
one (40%); `node tools/resale-shots.mjs`. Tests: `tests/resale.test.mjs`. The ship-wide choices (shield, capacitor, mounts, scoop,
pressure hull) are not modules: they still trade in at half the price of what they replace.

**The OUTFIT menu** is folders (D-pad up and down to pick, A or right to open, B or left to go
back; the mouse picks a row and clicks it again to open or do it, `< BACK` goes up a level):
- the top lists the categories: **HARDPOINTS**, **UTILITIES**, **MOUNTS**, **SHIELD**, **CAPACITOR**,
  **FUEL SCOOP**, **PRESSURE HULL**, and **PERSONAL AND ON FOOT**
- **HARDPOINTS** lists each with its number, size, where it is, and what's on it ("3 MEDIUM, port dorsal: MEDIUM BURST LASER")
- picking a hardpoint lists the weapons this port has that fit it, each with its price (less the trade-in
  of what's there), its numbers and a line of text; the one fitted is marked. Choosing one buys it
  (a swap, if one's fitted); below them, **MOVE TO** another free hardpoint it fits (no charge), and **SELL**
- **UTILITIES** lists the mounts the ship has; picking one lists the kit (heat sink launcher, chaff launcher,
  shield cell bank, ECM), with store, sell and move to an empty mount
- in a hardpoint's or a mount's folder the **modules stored at this station that fit come first**, marked `STORED  FREE`,
  then what the shop sells; below them, move, **STORE** (take it off into storage) and **SELL**
- **STORAGE** lists everything stored at this station (choosing one sells it), then a summary of what's stored at
  other stations (by station and count), and **SEND FOR MODULES**: bring one here for a fee (by the distance and the module's price)
  and a wait, as a ship's transfer works (the same time per light year)

An older save's one `outfit.laser` is made over the first time its ship is flown: that laser goes on each hardpoint
it had a gun on, at the hardpoint's size, and its mining laser on a free hardpoint (the survey ship's large port ventral
one; a shipyard ship has none free, so its last hardpoint takes the mining laser and **the gun that was there goes into
storage** at the station the ship is docked at, else the career's last station, else the first station visited). A save the
version before this one made over, with the mining laser on a shipyard ship's small ventral `hp_belly` slot (gone now),
has it moved onto a real hardpoint the same way, on each ship stored in a port too (src/flight/loadout.js), with the
gun that displaces going to storage. A save the earlier version already made over, which discarded that gun, has it put
back once: where every hardpoint of a ship was built with a gun and the last holds a mining laser, a pulse laser at that
hardpoint's size goes into storage at the ship's station (what kind it was is gone from the record, so it's the stock gun;
a mining laser a player fitted there by choice gets a pulse laser too). A weapon on a hardpoint its ship doesn't have is stored the same way.
**Selling a ship** moves its fitted modules into storage at that port rather than selling them with it; a ship stored keeps
its modules fitted; a ship lost (destroyed) takes its modules with it. Stored modules are in `profile.storage`
(`src/flight/storage.js`; prices and the utilities' own acts in `src/flight/modules.js`). Screenshots: `docs/outfitting/` (`node tools/storage-shots.mjs`). In the code: `src/flight/loadout.js`
(sizes, the fit rule, weapons, stock, buying, selling, moving, the migration), `src/flight/outfitmenu.js` (the folders
and the way through them, one model for the controller, keys and mouse), and the OUTFIT tab in `src/flight/panels.js`.

### Fire groups

Each ship panel's **FUNCTIONS** tab has a **FIRE GROUPS** row (left and right step the group; A opens
the menu). The menu shows the group's letter (`< GROUP A >`, 1 of 2) and a row for each hardpoint: its
number, size, where it is, the weapon on it, and the trigger it's on: `[-]` neither, `[1]` the primary
(the right trigger, the mouse's left button), `[2]` the secondary (the left trigger). A hardpoint with nothing
on it reads EMPTY and has no setting. Below them, each utility fitted (heat sink launcher, chaff, shield
cells, ECM; a utility goes off as its trigger goes down) and the count of groups (left and right add and
remove one, from 1 to 10; A adds one and wraps).
- **D-pad up, down** pick a row; **left, right** or **A** change it (1, 2, neither); **LB, RB** (Q, E on the
  keyboard) go to the previous and next fire group, wherever the pick is; **B** goes back to FUNCTIONS (`4` closes the panel).
- With the mouse: the pointer over a row picks it and a click on it changes it, the `<` and `>` step the group, `FUNCTIONS` goes back.
- In flight RT fires every hardpoint on `1` in the group selected and LT every hardpoint on `2`, together
  if both are down: pulse, burst and beam lasers, kinetic guns and mining lasers all alike (the beams and
  rounds each from its own hardpoint, the mining lasers beaming rock). `N` (X+RB) still steps the groups.
- The HUD: `FIRE GROUP B` in the flags (with more than one group), and the arcs either side of the
  reticle, once the hardpoints are out, are the triggers: on the left what's on 1, on the right what's on 2,
  one stretch each led by the hardpoint's number (`4`, `5 MC 2100`, `1 MN`), then any utility. The
  hardpoint dots on the reticle dim for a hardpoint that's on neither trigger. Changing group names what's on each
  ("Fire group B: 1: hardpoints 1, 2 · 2: nothing").
- **Defaults**: every group is **clear**: every hardpoint is on `-` in every group, for a new ship, a bought one,
  a new weapon (buying, selling or changing a weapon puts its hardpoint back to `-`; moving a weapon takes its setting
  along) and a group you add. You assign the triggers yourself. With a trigger down and nothing on it, a note says so
  and points to the menu ("Nothing on that trigger in fire group A: assign hardpoints in the ship panel (4), FUNCTIONS,
  FIRE GROUPS"). Settings are kept per ship, in `profile.fireGroups[n].hp`.
- **An older save's groups** are carried over, so nothing set up is lost: the first time a save is flown, each group's
  setting for the weapons and for the mining laser (all the older groups had) becomes a setting for each hardpoint of each
  ship in the career, the flown one and the stored ones, by what it carries (`adoptFireGroups` in `src/flight/loadout.js`);
  the utilities are kept as they were. A save with nothing set has nothing to carry over and starts clear.

In the code: `src/flight/firegroups.js` (the settings, `slotTrigger`, `cycleSlot`, `slotsOn`, and the menu's state
machine `menuRows`, `menuKey`), `drawFireGroups` in `src/flight/panels.js`, the triggers (`heldNow`) and the menu's
wiring in `src/ui/pilot.js`. Screenshots: `docs/firegroups/` (`node tools/firegroups-shots.mjs`).

### Subsystem targeting

With a ship targeted, **A+RB** and **A+LB** (or `.` and `,`) cycle through its **subsystems**: drives, power plant,
shield generator, weapons, sensors, then the hull as a whole again. The target panel (left panel, TARGET) lists them with
their integrity, the one picked marked, and the dashboard's target hologram brackets it where it sits in the hull
and names it in place of the ship's role (red when it's gone).

A hit counts where it enters the hull, and each subsystem is reached from its own side: the **drives from astern**, the
**sensors from the nose**, the **shield generator from above**, the **weapons from below and ahead**, the **power plant
from the flanks**. The shields take a hit first, as ever; once they're down, a hit on the picked subsystem's side
damages it hard (as well as the hull, as it always did), and one near another wears it a little. What a damaged one does:
- **drives**: the ship slows and turns slowly; gone, it can hardly move
- **power plant**: the capacitor recharges slowly; destroyed, the ship goes up
- **shield generator**: the shields come back slowly; gone, they never do
- **weapons**: it fires a share of the time; gone, it can't, and it breaks off
- **sensors**: its aim is worse

Other ships react: one with a subsystem picked out on it jinks as it comes in; one with its weapons gone breaks off; and
one with its drives gone, with nowhere to run, stops and yields (a trader the same: "Drives gone: I yield"). Only ships
the game flies as other ships have subsystems; yours isn't hurt this way. The model is `src/flight/subsys.js`.

**How the guns are mounted** (the OUTFIT tab's Mounts), after Elite Dangerous:

| Mount | Damage | Aim |
|---|---|---|
| Fixed (as built) | all of it | straight down the nose: you aim the ship |
| Gimballed (8,500 cr) | four fifths | each gun follows the target while it's within about 18° of the nose, then back to the nose |
| Turreted (19,000 cr) | under half | each turns by itself (slowly) after the target, anywhere its own hull doesn't block it |

A turret can't shoot through its own ship: a dorsal one fires over the top and
ahead but not down through the hull, one under the nose fires down and ahead.
With the target in reach but the hull in the way it holds its fire (its aim
dot turns to a gray cross, and the HUD says so); with no target it fires
ahead. Its mode is on the ship's panel (4, functions; left and right change
it), Elite's three and one more:
- **target only**: the trigger fires them at what you've targeted
- **fire at will**: the trigger fires them at any hostile in reach, the target first
- **auto fire**: they fire by themselves at hostiles in reach while the hardpoints are out
- **forward fixed**: held to the nose, as fixed guns

**Kinetic weapons** fire rounds you can watch fly, each a tracer out of its own
barrel, out to the weapon's range, where it's spent. They're slower than light,
so lead the target: a small red ring by it shows where to put the nose (and
gimbals and turrets lay themselves there). They hit a hull harder and a shield
softer than lasers, draw little on the capacitor, and run on rounds, counted
on the left (MC, CN) and made up at a port for a price when you dock.

| Weapon | Rounds | Speed, reach | vs shields, hulls |
|---|---|---|---|
| Multi-cannons (9,500 cr) | a fast stream, 7.7 a second a gun; 2,100 a gun | 1.6 km/s, 4 km | 0.6, 1.15 of a laser's |
| Cannons (17,000 cr) | a heavy shell every two seconds; 120 a gun | 1.2 km/s, 3 km | 0.7, 1.45 of a laser's |

Some pirates carry them too: their tracers are orange, and they lead you.

Each gun's aim dot follows its own line: red when its gimbal or turret is laid
on the target. The flags on the left say which mount (and the turrets' mode)
while the hardpoints are out.

The boards also carry work for the new trades, three more jobs a board:
- mining: bring a few tonnes of an ore (mined, or bought where it's sold)
- bounty hunts: a named pirate waiting at a signal off a world; drop out
  at it, destroy the ship, come back for the reward (and its bounty)
- war contracts, where the system is at war: fight for one side in a combat
  zone (choose it on the ship's panel) and destroy so many of the other's
  ships, then report back
- deliveries: tonnes of a commodity this port makes, loaded into your hold
  when you accept, to a port in another system up to 25 ly away, with
  longer to do it in; ACTIVE's `Enter` on a mission in another system plots
  the route there, and the cargo can't be sold or jettisoned on the way

Exploration: `'` (Y+RB on the controller) opens the full-spectrum scanner
in flight. Space (A) sends the discovery scan, and the system's worlds show
as signals along a band; tune the needle onto one (A/D, the left stick) and
Space resolves it, naming the world and what it is. Q/E (the triggers) zoom
the band in round the needle for finer tuning; T (X) targets the signal tuned
once it's resolved, to fly to; H (Y) shows the scanner's help. Its controls
have their own SCANNER page on the Controls screen. A resolved world can be
mapped with surface probes: target it, come within about four of its radii,
and fire them down the nose (`Shift`+`M`, LS+D-RIGHT); each lands where it's
aimed and maps the ground round it. Spread them over the face of the world
you can see (out toward its rim): the HUD shows how much is covered and how
many it takes (more for a bigger world), and fired within that number the
map is an efficient one. A close pass low over a
world (within about half its radius, a few seconds) maps it in detail. The
data is kept until you sell it at a station's CARTOGRAPHICS tab: rare
worlds pay most (an earth-like above all), a mapped world several times its
scan, being first to chart a system nobody lives in half as much again, and
the survey ship, built for this, half again on top. The galaxy map shows
what you've charted of each system.

The MARKET tab trades commodities: foods, medicines, machinery, technology,
metals and the ores from the rings. What a port's economy makes it sells
cheap (green), what its economy uses it pays well for (amber), and the
prices drift from day to day. Buy a tonne at a time (`Enter`, A), sell one
(`Delete`, X); a port's stock of what it makes runs down as you buy and fills
again the next day. The galaxy map lists each inhabited system's main
exports and imports, to plan a run by. (A system's economy is one or two of
Extraction, Refinery, Industrial, Agriculture, Terraforming, High Tech, Service,
Tourism, Military and Colony. The market still trades by the older economies
only: a system whose economy is Military or Terraforming makes and wants
nothing of its own yet.) Salvage still sells itself when you
dock; ore and commodities wait for the market, so take them where they're
wanted.

The SHIPYARD tab at a station sells four smaller ships, flown alone (no
traveler aboard), each with only the rooms a lone pilot needs:
- the Linnet (9,000 cr), the cheapest way into the black: two small guns, a
  four-tonne hold, a 14 ly jump, a bubble canopy, a cockpit and an airlock
- the Latchwing (21,000 cr), a 17 m recovery tender from its proposal
  (`proposals/latchwing/`): two small lasers on its auxiliary rails, two
  utility mounts on its spine, a 12-tonne hold, an 18 ly jump, and the whole
  ship walkable as it's built (see **The Latchwing** below)
- the Kestrel (62,000 cr), a heavy fighter: two large guns, far more armor
  and shield than its size, the quickest in a turn, but a 19 ly jump and a
  four-tonne hold
- the Courser (38,000 cr), a multi-role ship: fast, four guns, a 24-tonne
  hold, room for the rover, a 28 ly jump

The selected ship turns in a window beside its numbers, drawn in 3D from its
own model (a stored one too, the survey ship included).

Buying one stores the ship you came in at that port, with its fuel, hull,
outfit and cargo. The YOUR SHIPS tab, under SHIPYARD, lists every ship you own
and where it is. One stored here can be flown again (Enter) or sold for 80%
(Delete; the survey ship isn't yours to sell). One stored at another port can be
sent for (Enter, twice): a fee and a wait, both by how far it has to come (the
fee from 250 cr; a minute, plus about 12 s a light year). It shows as on its
way, then stored here once it's in.

Or buy it on a payment plan: a fifth down, the rest owed to the station that
sold it, at 1.5% a day on whatever is still owed, and two weeks to pay it
all: two real weeks, by the calendar, whether you're playing or not. Pay toward it at any
station's shipyard, as much and as often as you like (the plan is the top row
there). The creditors remind you a week, three days and a day before it's
due, and the HUD shows it in the last three days. Miss the date and they send
recovery agents after you: heavy fighters that find you anywhere but on a
station's pad, and pull you out of gravitational cruise. Firing on them is a crime,
since they're on a lawful claim. If they destroy you, they take back the ship
on the plan, the ship you were in and everything in its hold, and you come
round at the station that sold it in a **Linnet**, the debt cleared. Your
credits and the survey ship are left alone: the survey ship is the voyage's,
so it's towed in and stored there. Each ship has its own
handling, tank, hold, drive and hardpoints, and its own cockpit, built in 3D
round your seat: a canopy of several panes on struts and a console with its
screens, lit by the star, that stays put as you look round. Esc gets you up
out of the seat into the ship's rooms (in flight too: it holds its course):
the Kestrel's cockpit, a passage, a suit locker and airlock, and a small
hold; the Courser's cockpit, a passage, a cabin with a bunk, a table and a
basin, the airlock, a hold and the rover bay. Walking the cockpit room you
see its cockpit as it is from the seat (the console, the canopy's frame and
the system beyond), from where you stand; E at the seat takes the helm again; E at the airlock's
outer hatch takes you down the gangway onto the concourse, or out onto the
ground; the Courser's rover goes down from its bay. Both ships fly about the
stations among the other traffic.

#### The Latchwing

The Latchwing is built from its own authored parts (`src/ships/`), not boxes:
its hull of some three hundred textured plates and fittings, its seven rooms
each its own outline (the blister bridge, the chart room, the boarding hub, the
recovery bay, the crew space, engineering and the aft lock), and over two
hundred fittings in them, beveled and faced in pixel-tile finishes (enamel
armor, petrol cladding, deck tread, wire looms, instrument faces). The bridge
is a raked blister, its nine panes leaning back toward the top, with roller
shutters that rise out of the sills to close it; three more windows look out
of the chart room and the recovery bay, and the crew space and the lock have a
port each. Through any of them (the glass clear) you see the hull's own nose and flanks outside
the glass, and the station, the ground or space beyond, shifting as you move.
A flush tread strip crosses every doorway, and behind the pressure door's
shut leaves its seals compress. Walking it, every wall, fitting and doorway
is where it's drawn.

Its controls are worked on foot, E within reach (a lamp at each, amber at the
one in reach), and kept with the ship:
- the seat takes the helm, and makes her ready to fly: the collar sealed, the
  shutters up, the gantry parked, the load clamps locked
- the chart desk: local contacts, the salvage manifest, the route
- the blister shutters, the cabin's work lights (watch, work, night), the
  recycler (crew, economy, purge), the bus isolator and the coolant bypass
  (each reads the ship's real power and heat)
- the recovery bay's gantry runs along its rails only with the load clamps
  released, and the clamps lock only with the gantry home
- the lock: the inner pressure hatch's two leaves telescope into their pocket;
  it opens only at cabin pressure with the collar shut. The chamber cycles to
  vacuum (three seconds) only with both hatches shut. The collar opens only
  with the inner hatch shut, and only at vacuum, unless the ship is docked and
  the gangway's sealed to it. Through the open collar: down the gangway to
  the concourse, or out onto the ground. Coming back aboard, it seals behind
  you and the chamber floods back.

Outside: its twin drives swivel on their links to push the way you push: aft
for ahead, down to lift, and down to hover with the gear out. They swing only
as far as the hull lets them (each found from the hull itself: as far as it
goes before the nacelle would meet a plate it isn't mounted on, or its
exhaust would play on the hull; the pads under them limit them with the gear
down), and when you roll they split, port one way and starboard the other. The pads come up with the gear, the capture prongs run out of the
recovery jaw when the cargo scoop deploys (the jaw is its scoop), the collar
hatch swings open when it's open, the drives glow, the floodlight is under its
nose, and its utility mounts show what's fitted: a launcher, a cell bank, an
ECM mast, or a blanking cap. Other pilots fly them too.

#### Down near a world

Come down to a world in gravitational cruise with your target on it (a settlement, an aerostat in a giant's air, a mission's
mark on the ground), heading for it and within reach, and the drop at the world's drop altitude is a glide instead
(GLIDE on the HUD): the ship carries on down along its nose in the world's turning frame, fast at first and slowing as
it gets lower (from a moon's 6 km about 800 m/s, down to 250 at its end; from a giant's 90 km over 10 km/s, down to
about 1 km/s), and the stick only steers it: pitch and yaw at reduced rates, no throttle, boost, thrusters or gear. Let go and it flies
itself toward the target. Keep the nose 5° to 60° below the horizon: the pitch ladder marks the band and, by the reticle, how
many degrees are left to its limit, and steeper is held at the limit; held shallower for a second and a half, the glide breaks (an
emergency drop: a shake, 3% of the hull, normal flight at a crawl, the warp drive ten seconds recovering). It
ends by itself near the target, 3.5 km off or 1.5 km over the ground on a moon (8 km off or 5 km over its level for an
aerostat), into normal flight at three quarters of the ship's top speed, the throttle set to hold it, with word of how
far the target is and which way. A target anywhere else (a station, a ship, the world itself), or
heading away from it, or the target so steeply under you that the band would carry you past it (an aerostat near
the middle of a giant's disk as you come in: come in shallower), and the drop is the one it always was. Ending with the
target ahead and more than 20° under you, the nose is put on it (up to 60°), so it's in front of you. No pirates or
recovery agents come for you mid-glide (they wait till it's over), and an interdiction in progress gets the ordinary
drop. A flight saved mid-glide comes back gliding.

#### Down at a ring's site

Drop out of gravitational cruise with a resource extraction site (or an asteroid cluster) targeted and it is a glide in open
space too: the drop leaves you 30 km out, on the side you came from, nose on the site, and the ship carries on in
at about 1.4 km/s, slowing to 100 m/s, ending 5 km out into normal flight (GLIDE on the HUD, with the distance left).
Pitch and yaw steer; let go and the nose comes round to the site by itself. Pick another target (or none) and the glide
ends gently. A drop into the rings with no site targeted leaves you 10 km off their plane (it used to be 150 km or more
along your line of flight). A station drop (within 25 km, under 12 km/s: where you are) is as it was.

The ground shows more as you come down. Its mesh gets finer near you as ever,
and over its colors lies a grain (pebbles and cracks on rock, crazing on ice, a
speckle of growth on a living world), laid so that wherever it is there are
about two screen pixels to a grain texel: from a few hundred meters it's the
lay of the boulder fields, landed it's stones, and on foot it's grit at your
boots. That grain no longer repeats in step: each cell of the mesh lays it turned or
mirrored by quarter turns and shifted (by the cell's place on the world, so it holds
still as the grids step), and a second, broader grain lies over it at 3.7 times its
tile and a turn of its own (a scale that fits no whole number of the first's, so the
two never fall into step); both are kept as the raster's `detail`/`detail2`. The
colors vary on a larger scale too (`render.js` ground(): patches a few hundred meters
and a few tens across, lighter or darker and warmer or cooler), a fine pale dust
settles in the hollows of the near mesh, and loose scree of every tone lies on the
slopes before they are bare rock. `node tools/surface-shots.mjs` photographs it
(`docs/surfaces/`). Each ship near the ground casts its shadow there (yours too, seen from
the seat), sharp under it and fading the higher it goes, gone with the sun
low or set. The altitude gauge reads from the ground under you to your gear,
as the ALT readout does, so both read 0 as you touch down.

#### The air's glow toward the star

A world's air scatters the star's light forward as well as around: look toward the star through it and it glows. The model
is the AIR section of `src/render/scatter.js` (with the rings' and the dust's), read by the processor (`render.js`, `sea-draw.js`)
and the card (`gpu-ocean-glsl.js`, `gpu-worlds-glsl.js`, given the same numbers as GLSL). Its phase is Henyey-Greenstein's with g = 0.8
for the air (the aerosols' own forward lobe: half as bright 10 degrees from the star as at it) and 0.85 for cloud droplets, taken
above the side-on light the old pictures had (`fwd` = `hgRel - 1` where positive), so it is exactly 0 from 90 degrees round to
the star's far side and nothing there changes (a few thousandths of the frame at right angles to the star, a percent at 120 degrees on
the frames tried): Earth from Tsiolkovsky looks as it did. What it multiplies is the world's *dust* (`dustOf`: Mars's air 2, Venus's
and Titan's hazes 1, a dry thin air 1, a thick one 0.7, a living or water world's 0.45 to 0.5; a look may say its own, `dust` in
`render/looks.js`):

- **The aureole.** From inside the air the sky is brighter round the star (`drawSky`, and the same light mirrored in the
  sea: `skyLight`): in the sea at a low sun it is a broad glow round the disc over the haze, over Mars's dust a great one.
  The ground's own haze (`ground`) glows toward the star the same way.
- **The backlit limb.** A world with the star behind it, seen from orbit, has a bright thin ring along the edge of its air
  (the halo outside the limb and the rim over it), warmer than the air's own color toward the star's, strongest where the
  star is nearest the limb and where the air above is still in the star's light (the twilight: until the star is some
  17 degrees under the horizon there). From a world's own distance at an eclipse the limb is far off the star's line, so
  the ring is faint; the menu's *Earth eclipsing the Sun* keeps the ring its stage lays by hand and gains this one under it.
- **Silver linings.** A cloud sheet seen toward the star with the star nearly behind it gets a little extra light, up to
  half its own color at the star and none at all away from it (water worlds' clouds and the clouds painted on a solid world's face).

A gas giant's air, the rings, nebulae and belt and explosion dust have their own terms above (this one is a solid world's air only). The card draws
all of this to the same level as the processor (`node tools/gpu-parity.mjs ocean` has `earthBacklit`, the worlds' section
`marsDusty`); `node tools/atmo-shots.mjs docs/forward-scatter before|after` makes the pictures in `docs/forward-scatter/`
(the eclipse, Earth backlit, Mars's dust toward the star, the sea under a low sun; each at 1× and scaled 3×).

#### The sea

Every world with seas (Damian 1020's one ocean, Earth's seas and lakes, a generated living world's or water world's)
has the same moving water, drawn a pixel at a time and stood on by the same function. It's water as it really
behaves, as far as a 320 × 180 picture can show it:
- **The waves.** The wind where you are raises a sea sized as a real one is, by the wind's speed and how far it has
  blown over open water (Pierson and Moskowitz's fully developed sea out on the ocean, JONSWAP's shorter, lower one on a
  lake or behind a shore), and that sea is every wave of a JONSWAP spectrum at once: two grids of 128 × 128 wave
  numbers (one about twelve of its peak's wavelengths across, one 7.93 times smaller, so the two never repeat
  together), each wave given its height at random about what the spectrum says, spread about the wind's heading, each
  running at the speed the dispersion relation gives it, ω² = g k tanh(k h), with the world's own pull (Damian's
  8.74 m/s² makes its seas taller and slower than Earth's in the same wind) and the depth under it, turned into heights
  and slopes by a Fourier transform every frame. The crests are sharpened by the waves' sideways sway (the chop, as in
  Gerstner's waves); where the surface folds over, a crest is breaking, and its foam lingers where it broke and fades
  over a few seconds, so whitecaps show from about Beaufort 4 and, the breaking crests and the foam they left together,
  cover as much of the sea as Monahan's measurements say (a third of it under Blackwater's gale; a fold is foam or it
  isn't, with no faint veil over the rest). A swell comes in under it from the storms of the westerlies (three long trains close in length, so they beat
  into sets). The winds follow their belts by latitude: the trades, the westerlies, the calms between. A fresh breeze
  draws faint windrows along itself; a gale, lines of spume.
- **Over the shallows.** On Damian's reef the swell slows, shortens and steepens as the water shoals, its crests bend
  round toward the shallows, and it breaks once it's taller than 0.78 of the depth: the surf over the flats and the wash
  round the islets; the wind's sea there is cut to what the depth holds. Off any other shore the water shallows the way
  a sandy beach does (Dean's profile), so every coast has its shallows and its surf.
- **The light.** Water's own Fresnel reflectance (2% straight down, nearly all of it at grazing), averaged over the
  slopes a pixel can't show (a rough sea seen low shows the faces of its waves turned toward you, which reflect less, and
  a higher sky), so the sea goes from its own color under you to about half the sky's near the horizon, and the haze
  (Koschmieder's, as thick as a humid sea air's, thinning with height) takes it the rest of the way into the horizon's
  sky. The water's own color is the water's: deep navy where it's deep (whatever the map paints), and where the floor
  is within reach, the floor seen through it with each color taken out by the water as real water takes it (red first:
  turquoise over sand under a few meters, blue over thirty). Sunlight through thin crests, seen toward the sun, glows
  emerald. The sun's glint is Cox and Munk's spread of slopes for the wind, less what the waves the pixel shows
  already tilt: near you it breaks up on the waves, far off it's a smooth band, and under a low sun it's a column that
  narrows toward the horizon. Its light is many times a white wall's; the picture shows it as the eye takes a glare, by
  its logarithm, so it shades off from its core to its edges and doesn't stand as a block of white.
- **The clouds.** The world's clouds are one sheet 2 km up: its map's, the fair-weather cumulus of the trades (round
  cells a kilometer or two across, as many as its look says: Damian's cover a fifth of its sky), and Blackwater's storm,
  whose towers stand from 700 m to 10 km. From orbit they're the clouds you see on its ball; low over the sea they're
  overhead and banked toward the horizon, their shadows on the water and their undersides mirrored in it.
- **Shadows.** A craft's shadow on deep water is faint and soft: the sky's reflection stays, and most of the water's
  own light comes in sideways from the sunlit water round it. Over a shallow floor the shadow lies on the floor. Under a
  cloud there's no sun to cast one: the light there is the cloud's glow (and under Blackwater, a dim one).
- **From orbit down.** The ball from orbit has the same water, glint, clouds and haze as the sea near (one function),
  so nothing changes at the height where the ground becomes a mesh (300 km). Near the eye each ray is followed down over
  the crests, so a near wave hides the water behind it and a ship flying low over it. The far sea, where no wave can
  show within a few pixels, is worked out every second or fourth pixel and blended between.
- **Riding it.** Over open water the ship's thrusters hold it about two meters over the waves under its hull, as fast
  as they can push it up and no faster, its nose easing to the water's slope; hold the stick up to climb away. Hitting
  the water fast is as hard as hitting the ground. The flight reads the same sea the picture draws: the swell's trains,
  and the spectrum's biggest waves summed where the ship is.

All of it is a function of the place and the mission's clock, so a crest (and its foam) is where it is however the
frames fell, and a reload or a menu doesn't move it. With RENDERER set to GPU, a world with seas seen from orbit or
a medium range (300 km of altitude and up) is drawn by the card, the same water, clouds and haze at every pixel (`gpu-ocean*.js`:
the shader has sea-draw.js's `seaFar`, `cloudSheet` and `hazeOver` in GLSL, its tables as textures; `node tools/gpu-parity.mjs
ocean` compares it with the processor with every pixel its own, which it matches to a level, and with the processor as flown, which
works the sea once a block of 2 × 2 cells at 1×; pictures in `docs/gpu-water/`); nearer, the ground's mesh is the processor's (stage 3b), and the sea's own pass is the card's on a real card (a mesh with the waves in its vertex shader: the races' stage 2, above; `?gpusea=1` on a software one), the processor's where the eye is over a surveyed coast or shallows, on a software card or a lost one. `node
tools/sea-bench.mjs` times the sea's frames in Node from 30 m to orbit. The sea was built to a whole frame of 30 ms at
1× and 45 ms at 2× in Chromium on the software renderer, and keeps to it from 300 m to 30 km and from orbit at 1×; at
30 m it takes about 40 ms (1×) and 50 ms (2×), from orbit at 2× about 65 ms (88 before the sea's pass), and with
Blackwater in view or overhead (two seas, its towers) 70 to 85 ms at 1× and up to 125 ms at 2×. Damian's surveyed coast, its floor, its sites
and Blackwater are after Codex's damian-helm preview (`proposals/damian-helm/`); the wind's sea after the user's ocean
spec (a JONSWAP spectrum by a Fourier transform, from Acerola's ocean video).

#### The burn

In normal space every ship's drives show what they're doing: a plume from each
exhaust, white at the nozzle and blue along it, longer the harder the drives
push, flickering, and behind the ship the trail of what it's burned, hanging
where it was left and fading over a couple of seconds. Yours follows the push
the flight model actually applies (the throttle, the thrusters, the boost),
so it flares as you accelerate or brake and dies down when you coast; the
other ships' follow their throttles. The plumes come out of each hull's own
exhausts: the survey ship's nozzles, each shipyard ship's engines, the
Latchwing's swiveling drives. Gravity drive has its own look and no burn.

With the graphics card drawing (GPU renderer), the trail is one continuous
ribbon from each cluster of nozzles (the survey ship's two banks of twelve
leave one each), whatever the speed or the frame rate (`src/flight/engine-trail.js`,
`docs/trails/README.md`). Boosting, or in a Redline Burn, it is a hot glow,
white near the nozzles and blue along it, gone in under a second. Always, the
burn leaves a smoke lit by the star and the worlds' light rather than glowing:
in vacuum faint and gone in about a second; in cold air (anywhere in a giant's
air, high up in a world's) a contrail that shows a moment behind the nozzles,
lingers up to 14 seconds, widens and softens. The processor keeps its puffs.

Heat matters in a fight: the guns, the boost and a shield cell all heat the
ship, and past full heat the hull burns. The utility mounts (four on the
survey ship and the Kestrel, two on the Courser) take kit from outfitting,
each piece used as your binds have it, or from the keyboard:
- a heat sink launcher (LS+A, `9`): the heat thrown out, and fast cooling a
  few seconds after; three sinks a launcher
- a chaff launcher (LS+Y, `0`): most of the enemy's shots go wide for eight
  seconds; five rounds
- a shield cell bank (LS+B, `-`): most of a shield back over four seconds,
  and a lot of heat; two cells, and only with the shields up
- an electronic countermeasure (LS+X, `]`): hostiles within 3 km lose their
  lock for a few seconds and break off; in gravitational cruise it breaks an
  interdictor's pull. It recharges in twelve seconds.

The launchers and banks are made up again when you dock, for a price. Silent
running (`Delete`, LS+D-UP) drops the shields and all but stops the ship
shedding heat, but hostiles can't see you past a kilometer and pirates come
across you far less often. The rounds left show under the power
distributor.

Out away from the station, the System
Authority answers: police ships drop in near you after a while, sooner the
higher the system's security (about half a minute where it's high, a minute
or so at medium, two or more where it's low, never in anarchy or where nobody
lives). They fight the pirates, and once it's quiet go back to their patrol.
Commit a crime out there and they come for you instead.

Some worlds wear rings, and the rings are rocks you can fly among: from a
distance a band in the world's light, close to it a field of tumbling rock
from tens of meters to a few hundred across, solid (a hit at speed costs hull).
In the rings are resource extraction sites, in the navigation list as
signals to target and drop out at: Low, normal, High and Hazardous. Miners
work the rocks there, their beams on them; pirates come to prey on them, more
often and in bigger packs the richer the site; a System Authority ship keeps
watch at all but the hazardous ones, where nobody's coming to help. The
pirates carry bounties. A site's dust glows toward the star: looking sunward through the rocks a haze brightens
round it, the thicker the more rocks there are (a hazardous site's far more than a quiet ring's).

To mine, fit a mining laser at outfitting (6,800 cr) on any hardpoint, pick a fire group
(`N`, X+RB), put the mining laser's hardpoint on a trigger in the FIRE GROUPS menu (a group of its own for mining is handy)
and hold that trigger with the beam on a rock within 600 m. More than one mining laser breaks a rock faster. The prospector tells you
what the rock holds (bauxite, bertrandite, gallite, indite, silver, gold,
palladium, osmium, platinum or painite, and how much), and every second and a
half or so a fragment breaks off, until the rock is spent. The richer the
site, the richer the rocks. Deploy the cargo scoop (`Home`), come in slow over
the fragments to scoop them, and sell them at a port with the rest of your
cargo (eight tonnes in the hold).

Where two of a system's minor factions are at war (the galaxy map shows their
states), combat zones lie near its worlds, signals to drop into: Low, Medium
or High Intensity. Both sides' ships fight there in waves. Pick a side on the
ship's panel (`4`, FUNCTIONS: combat zone side), or just open fire on one side
and you're with the other. Every enemy ship you bring down earns a combat
bond; when a side has lost enough ships it gives up the field and jumps out,
and if you fought for the winners there's a bonus bond. Bonds are redeemed at
a port in the system, with your bounties. The HUD keeps the score.

The keyboard, for the ship: the mouse pitches and yaws, A/D roll, W/S thrust
forward and back while held, Q/E slide sideways, Space and C thrust up and down,
Shift+W/S set the throttle and X cuts it; J jump or gravity drive, T target ahead, G next
target, H highest threat, `=` orbit lines, P pause; the rest are on keys of
their own.

| Input | Ship and skiff | Rover |
|---|---|---|
| mouse (click to capture it) | pitch and yaw (free look: turn your head) | steer |
| ↑ ↓, ← → | pitch, yaw (the mouse's, on keys) | ← → steer; in the air ↑ ↓ pitch, ← → roll |
| `A` `D` | roll | steer (in the air: roll) |
| `W` `S` | thrust forward, back while held (the throttle springs back to its set value when let go) | drive, reverse |
| `Shift`+`W` `S`, `X` | raise, lower the set throttle (into reverse in normal space), where it stays; `X` zeroes it | |
| `Q` `E` | thrust sideways, left and right | |
| `Space`, `C` | thrust up, down | (`Space`) brake |
| `Tab` | boost: a kick, then full thrust forward whatever the throttle for 3 s (past top speed); it recharges for 3 s more, shown under BOOST on the HUD | |
| `L` | landing gear (skids) | |
| `Shift`+`L` | launch: off the pad, or up off the ground (RS + D-pad up; or LAUNCH on the role panel, the port's menu, or in services). Nothing else does: the throttle and the thrusters do nothing while you're down | |
| `J`, `Shift`+`J` | hyperspace when lined up with the jump target, otherwise gravity drive in and out; gravity drive only | |
| `K` | hyperspace jump only (again to cancel the charge) | |
| `B` | request docking: the station (within 8 km), or the settlement below; the skiff: dock under the ship's bay | stow, at the ship's lift; farther than 300 m from it, twice: recall the ship, which lifts off and sets down beside you |
| `Y` | the docking computer: while it's flying, take over; after that, hand it back; otherwise on or off | |
| `T`, right-click | target whatever is nearest the reticle (the cross or the dot on the nose's line; with it off the picture, the middle of the view): a world, the star, the station, a ship, a canister. In the chase view the reticle is above the ship, not the middle of the picture (`src/flight/aimpick.js`) | the same |
| `G`, `Shift`+`G` | next, previous target | next target |
| `H` | the highest threat | |
| `5` `6` `7` `8` | power to systems, engines, weapons; balanced. Systems speed the shields' recharge, engines the top speed and the boost's recharge, weapons the guns' | the same: engines its top speed, systems the thrusters' recharge (no weapons yet) |
| `R` | | vertical thrusters, held: a hop, or over a low-gravity world a long jump, as long as their charge lasts (THRUSTERS on the HUD) |
| `PageUp`, `PageDown` | the scanner's range | |
| `U` | free look (again to look ahead) | |
| `1`, `2`, `3` | the left panel, the system map, the galaxy map (↑ ↓ or W S to pick, `Enter` or `Space` to target or set the jump; the galaxy map's own keys are above) | the same |
| `4` | the ship's panel: STATUS, MODULES, INVENTORY, FUNCTIONS (`Q` `E` change tab) | the skiff's; the rover's: its own status (kits, speed, assist, thrusters, pips, the ship's distance and bearing), and the ship's tabs to look at |
| `M` | the comms panel: every message heard this flight, with the ship's clock and who said it (↑ ↓ scroll) | (`Enter`) the same |
| `Shift`+`C` | the role panel: HELM (launch, a pad, the docking computer, the gear, the scoop, the lights, deploying or recalling the rover, leaving the seat), CREW (who's signed on, aboard or waiting, and what each does), VEHICLES (the skiff and the rover, in the bay or out and how far; the rover's kits, swapped with left and right) | the same, at VEHICLES, to look at |
| `Z` | flight assist on, off: off, nothing holds your speed or stops a turn | drive assist on, off: off (as it starts), let go of the throttle and it slows to a stop; on, let go and it holds the speed it had, up hill and down, until you brake (`Space`) or drive it faster or slower (DRIVE ASSIST ON on the HUD) |
| `I` (or `Insert`) | the ship's lights on, off: a warm beam from under the nose, out to about a kilometer, lighting the ground, rocks, the station and ships | the skiff's, the rover's headlights |
| `Shift`+`I` | night vision on, off: the dark amplified into green, with a grain, every edge outlined | the same, and on foot |
| `N` | the next fire group (A to J: up to ten, set in the ship panel's FUNCTIONS: **FIRE GROUPS**, see Fire groups below; each puts every hardpoint and each utility fitted, the heat sink, chaff, shield cells and ECM, on 1 the right trigger, 2 the left, or neither; a utility goes off as its trigger goes down) | |
| `Home` | the cargo scoop out, in: the ship scoops cargo only with it out (the skiff always can); it stows itself for gravity drive | |
| click (mouse captured) | fire the lasers | |
| `O` or `=` | orbit and gravity well lines on or off: round each world and the star, rings where its well holds gravity drive to light speed and to a tenth of it, and dashed, the lowest gravity drive holds | |
| near a world | the pitch ladder (horizon and every 10°) in front of you, fading toward the edges of the view, and an altitude gauge marking the height gravity drive needs; near a star (within three of its radii) the same gauge marks DROP, where gravity drive throws you out of it, and warns as you come close | |
| near a world (NAV GRID on) | the world's latitude and longitude: on a rocky world's ground from high up (the card), in the sky from the air (your own lines crossing overhead, fading before the horizon); a gas giant's in its air and on its cloud tops; the prime meridian amber, the 180th blue and dotted, the poles marked (`docs/planet-grid/README.md`) | |
| near a world | **coordinates** under the compass's heading box, `12.345°N 101.230°W`: where you are over the world, in its own turning frame (the same latitude and longitude as the world map and the ground's relief), from three radii of it down, in orbital cruise, glide, flight, the rover and on foot. The digits grow as you come down, to a fiftieth of your height over the ground: none from high orbit, 3 at 10 km, 5 (a meter or so) on the ground. Hidden in deep space, in the tunnel, inside a station and near a star | |
| gliding | GLIDE; under the compass the target, how far, and your height (over the ground, or over an aerostat's level); on the pitch ladder the glide's band (its LIMIT 5° down, its STEEPEST 60°) and how far you can still pull up; on the altitude gauge END, where the glide ends; past the limit, red, NOSE DOWN with the seconds left before it breaks | |
| a target | beside its brackets, its name, how far it is and how long to get there at the speed you're closing on it (0:17:20; > 1 YEAR when you're barely closing, or not at all) | |
| gravity drive | a line across the view at the nose, and either side of the middle ticks streaming outward as you go, like posts along a road: a light-second apart, and farther out, taller and fainter, a light-minute apart; each set fades when its ticks pass too fast to follow | |
| `Enter` | docked, or on a settlement's or an aerostat's pad, the port's menu is up by itself: the arrows (or `W` `A` `S` `D`) step through it, `Enter` (or `Space`, `E`) chooses; in free look, with it away, the port's services (`Q` and `E` change tabs) | |
| `V` | the views in turn: bridge, behind, free camera (skiff, rover: cockpit, behind, free camera) | the same |
| `F9` | the free camera (again: back to the view you came from) | the same |
| `?` | help | help |
| `P` | pause | pause |
| `Esc`, `Backspace` | leave the helm (the ship holds its course) | leave, at the ship |

### Black holes

A black hole in flight bends the light behind it (a lens, `render.js` `blackHole`: the stars, worlds and ships beyond it
arched round its black shadow, a faint mirrored image inside) and, if it has gas, shows an **accretion disk**
(`src/flight/accretion.js`), not a texture but a volume traced through the bent light, so edge-on it is still a
bright band with the lensed far side arched over and under the shadow (the "Interstellar" look):

- **The gas**: a thin slab with real thickness (flaring toward its outer edge, soft top and bottom: a Gaussian in height),
  from the innermost stable orbit (3 Schwarzschild radii) out to about 16. Hotter and whiter inward (temperature falling
  as r^-3/4: white, then orange, then red), the side moving toward us brighter and bluer (Doppler beaming and
  gravitational shift, g^3 on the brightness, g on the temperature), streaks and clumps orbiting at Keplerian speeds
  (faster inward) so it slowly swirls (the shear is let go every 40 s so it never winds into a blur).
- **How it is traced**: for each pixel round the hole the light ray is followed back from the eye past the hole as a
  Schwarzschild photon path. Its bending depends only on the impact parameter b (the pixel's distance from the hole's
  middle in Schwarzschild radii), so the paths are made once (a table of u = rs/r against the turn angle, from
  `u'' = -u + 1.5 u^2`, 300 values of b by 1,250 angles, about 10 ms at start) and reused. The ray is marched in the turn
  angle in a few dozen adaptive steps, long where it is away from the slab, short where it is in it; each step adds the
  gas's light and dims what is behind (optical depth along the path). The near side, the far side arched over and under
  the shadow (the plane crossed again past the hole), and the further crossings of the rays wound near the shadow all
  come out of the one march. A ray that reaches the horizon is black. The thin photon ring hugging the shadow is laid
  on pixel by pixel (the traced rays wind too little to show it). The lens is drawn far larger than the hole
  (3,000 times), so the rays are taken as parallel (an observer far off).
- **What it costs** (on the processor): only the block round the hole is traced, on the hole's own grid (a cell every pixel, or every
  second or third pixel for a big hole), each frame re-tracing every K-th row, K picked from the time the rows take against a
  budget of 5 ms, so a pass of the grid takes up to 8 frames and the cost is the same however near the hole is.
  Measured in headless Chromium (software rendering): the whole frame about 9 to 12 ms with a disk in view, of which
  the trace is 2.5 to 6 ms.
- **When the view turns** (the processor's grid): the rows used to be traced each in the picture's axes of its own frame, so
  while the ship or the view rolled the rows not yet re-traced showed the disk as it was before it turned, and bands of old and
  new smeared across it. Now the grid keeps one orientation, the picture's axes of the frame it was begun in (`C.ref`: the eye's
  direction c and the axes ex, ey from `makeView`), every row is traced in them (`makeView` again, for those axes) so rows of any
  age agree, and the picture's turn is a rotation of where `blackHole` *reads* the grid (`C.m`, the 2×2 matrix of the dot
  products of the old and the new axes; one bilinear read of each cell, nothing resampled again and again). Pure rotations of the
  camera in place (a roll, a yaw, a pitch) leave c alone, so this is exact for them, and costs nothing (the cells are not
  moved, the lookup is turned). When c itself moves on by 0.02 rad (flying round the hole) the gas is seen from another side and
  the grid is made afresh, as a new one is (a third of its rows first, for the dear styles). Of the two ways to do it, tracing
  the whole grid every frame at a coarser cell size while the view turns (tried first) and this, this one is the cleaner:
  the coarse pass costs the same budget but smears the disk to cells 2 to 3 times as big while turning (and a feeding hole's
  grid is already 5 pixels a cell near it), and this one loses no detail and no time, but it only covers turns (a camera
  flying fast round the hole still wants a new grid). `SpaceRenderer.followTurns = false` brings the old stale rows back, for
  comparison (`docs/blackholes/cpu-turning-before.png`, against `cpu-turning.png`, the same frame of a view rolling and
  yawing).
- **On the graphics card** (RENDERER: GPU, WebGL2: `gpu-hole.js`, `gpu-hole-glsl.js`, `gpu-hole-draw.js`; chosen in
  `render-post.js` `holeOnCard`, where `render.js` `exotic` draws a hole): the whole hole in one pass over its box, the lens's
  and the jets', as the worlds' pass does it: the raster's box up, one triangle, the box back, and only if all of that went
  through laid into the raster (the card lost, an error: the processor draws the hole in the same frame, the raster as it
  was; three failures running and the holes are the processor's until a reload, the worlds' own count apart). The fragment
  shader is `traceRay` line for line (the same windows round the disk's plane crossings, the same adaptive steps, the same
  gas: Keplerian beaming and shift, the streaks, the flares and the hot spot, the volume's optical depth), reading the
  photon paths' table (`bendTable`, 301 impact parameters by 1,259 angles, 1.5 MB), the gas by radius (`V.RD`), the streaks'
  texture and the colors by temperature as float textures made once (the radial table again when the hole's activity or style
  changes). What the processor works out in float64 each frame is handed over as one 5.9 KB block (`packHole`): the hole's
  place and depths, the view's dot products, the style's numbers, the flares (`makeView`'s own twelve floats each, on `flaresAt`'s
  fixed schedule from the seed: the same hole at the same time has the same flares, at most six at once), the hot spot, and the
  jets' curves (`jetCurve`, shared with the processor's `jets`: each jet's direct and far-side image as 73 points, the hidden ones
  marked, with circles round each eight stretches so a pixel looks only at the stretches it is near). The lens is
  `blackHole`'s: L²/d from the middle, the far side inside the ring, the source pixel held to the hole's box, the shadow writing
  its depth, a pixel with something nearer than the hole's field on it (the depth buffer) left alone, as is one whose source
  is hidden, the photon ring. The far jet is laid before the lens (so the pixels the lens reads carry it: the lensed far jet) and
  the near one after, over everything not in front of it. **Every pixel traces its own ray every frame** (the processor's grid
  of cells is capped near 12,000, a cell 2 to 5 pixels near a feeding hole, a few rows a frame), so there is no grid to go stale
  and the disk shows the detail of one pixel a cell (finer streaks than the processor's cells hold, and the aliasing of a
  filament pattern a pixel across that a coarse cell smoothed away). The jets are the processor's splats summed in closed
  form: a Gaussian of the pixel's distance from each stretch of the curve times its integral along it (an erf), each stretch taken
  as it is at its middle, with the processor's own cuts (a splat under 0.004 is not laid, none beyond 2.6 widths). (Checking that
  turned up that the processor's jets added each splat to an 8-bit pixel as it came, losing everything under a level: the wide faint
  glow of a jet most of all; they are now summed in float and laid once, a visible change to their faint tails.) **Parity**
  (`dev/gpu-parity.html`, run by `node tools/gpu-parity.mjs`, headless Chromium on SwiftShader; a share of the card's box within
  2, 8 and 24 levels of 255): against the processor with every cell one pixel and every row traced each frame, the card
  emulating that grid (`port`, the shader itself) matches 99.97 to 100.00% within 2 levels and 99.99 to 100.00% within 8 in all
  six cases (a feeding hole face-on and edge-on and at 20 degrees, Sagittarius A\* as observed, a lone hole, a feeding hole
  half behind a world close to the eye); the card tracing every pixel instead (`pixel`) matches 83 to 100% within 8 (and
  92 to 100% once both are blurred 3×3): the gap is the processor's grid, whose bilinear read blurs the gas by half a pixel,
  and sharper rings and streaks on the card, the same pictures; against the processor as the game flies it (`flight`: cells of
  2 to 5 pixels, rows of several frames) it is 50 to 100% within 8, the grid's coarseness. Nothing outside the pass's box
  changes, coverage and depth (the shadow's) are identical, the shadow, the planet's front and the lone hole's ring and lens
  match 100%. **Cost**, in headless Chromium on SwiftShader (the processor standing in for a card: it says nothing of a real
  card's speed, and on it the card's pass is slower than the processor's coarse grid), 320×180 near a feeding hole (the
  whole frame, medians of five, Sagittarius A\*, a feeding hole edge-on and face-on): the processor as flown 9 to 23 ms; the card's
  pass 22 to 97 ms; for the same work the card does (the processor tracing every pixel, a cell a pixel) 89 to 202 ms against
  the card's 24 to 81, and at 2× 347 to 734 ms against 82 to 257 (the processor as flown 25 to 43 ms). A real card should do the 57,600 rays of a 320×180 picture far faster than SwiftShader's processor
  threads do; unmeasured. `tools/gpu-parity.mjs hole` prints all of it; `--hole-shots DIR` and `--turning DIR` make
  the pictures: `docs/blackholes/gpu-feeding-face`, `-edge`, `-tilted`, `-behind-planet`, `gpu-sgra-observed`, `gpu-lone-lens`
  (`_1x` 320×180, `_3x` scaled up), `parity-*` (the processor's, the card's, where they differ ×4), and `cpu-turning-before`,
  `cpu-turning`, `gpu-turning` (the view rolling near a feeding hole: the stale rows' bands, the processor with the grid kept in
  its axes, the card).
- **Which holes have a disk** (`holeGas`): a *lone* black hole (no other star in its system): none, only the lens. One
  *with a companion star* (the system's `star.companion`, which black holes now get at the same one-in-four chance as
  the other stars, drawn in the sky): a bright full disk, its strength (0.6 to 1) seeded by the system's seed; its tilt
  and spin direction too: the `feeding` style, with jets. Sagittarius A\* and any other catalog (`real:`) hole: the `observed`
  style, the faint dim ring a quiet hole has, as in the Event Horizon Telescope's image, no jets. A companion-fed hole's disk
  now lies within 0.03 to 0.15 rad of the system's plane (the pair's orbital plane: the disk of a mass-transferring pair
  lies in it), not at a random tilt, so the companion's stream runs in it. A scene can set its own (the menu's scenes 16 to
  18) and its style (`styleFor`).
- **`observed`: Sagittarius A\* as observed** (the in-flight look of every quiet catalog hole, and menu scene 17): the radiatively
  inefficient flow: gas from just inside the innermost stable orbit (2.3 rs) out to 7.5, thick (half height 0.36 of the radius),
  translucent and smooth, orange-red and dim, the photon ring thin. Whatever the eye's direction, the flow's axis is turned to
  lie 15 to 40 degrees off it (`ringLike`), so it is always ring-like with a Doppler crescent, never an edge-on band (a
  normal pointing away is turned about with its spin sense, the same rotation). A **hot spot** (`hotSpotAt`) circles at 3.3 to
  4.5 rs, a lap in 15 to 21 s, on for 19 s of every 44, beamed like the gas, subtle. No jet. Cost in flight: the whole frame
  about 9 ms (median, headless Chromium, software), as the older styles.
- **`feeding`: a hole being fed** (companion-fed holes in flight, and menu scene 18): a thick (a flared half height, 1.6
  times the old slab's) turbulent disk out to 19 to 25 rs, T ~ r^-3/4 from 8,000 K at the innermost stable orbit (white) to
  deep orange, the light falling as r^-2.45, Doppler beaming (g^3.7), two scales of streaks along the orbit (the second a
  finer, faster filament layer), strong contrast. **Flares** (`flaresAt`): three channels, each putting up one flare a
  cycle of 6 to 9 s, from a fixed schedule from the hole's seed (the same hole at the same time has the same flares):
  an emissive plume or an arch (a loop standing on the surface), blue-white, born at 5.5 to 10.5 rs, rising off the
  surface over 4.6 s, growing, fading, and turning with the gas at its Keplerian rate; most on the side of the plane the
  eye sees; they sit in the same ray march, so the lens bends them and the disk's near side can hide them. **Jets**
  (`JETS`, `jetAt`, `jetImages`, `render.js` `jets`): two narrow beams along the spin axis, from 1.8 rs out to 60,
  blue-white at the base and fading out, knots running outward every 9.5 rs, the one coming toward us stronger. Each is a
  curve on the picture, a point s rs out put where the photon paths (`jetImages`: the same table as the gas) show it, so near
  the hole the far jet is bent round the shadow's rim and a faint second image runs the other way round it, and far off
  it is straight; the one pointing away is drawn before the lens (and the disk's near side lies over it), the one pointing
  to us over everything. A flag turns them off: set `JETS = false` for all, `star.jets = false` for one hole. **Cost**: the
  hole's gas grid is kept to about 12,000 cells (4 times that in the menu), so a nearer hole is traced coarser (up to a cell
  2 to 3 pixels across), the whole frame about 8 to 14 ms with the disk in view (a 95th percentile near 25 ms) against 7 ms
  for `soft` and 2 ms for a lone hole; the jets cost about 1.5 ms. A new grid is traced a third of its rows at a time so
  there is no single long frame. On a coarse grid the shadow's edge is kept round (only the cells on a pixel's side of it
  are blended).
- **The companion star being eaten** (`companionSpec`, `companionView`, `streamShape` in `accretion.js`; `traceRay`; the
  card's `uCp`): a `feeding` hole with a companion draws the star and its stream as volume emitters in the same ray march
  as the gas, so the lens bends them with it (a point of the stream behind the hole is seen where the photon paths put it, far
  from where flat space would, and its hot spot has a faint second image by the shadow). **The star**: opaque, a
  teardrop (its surface `Rs · (1 + 0.6 cos⁴)` toward the hole: round at the back and sides, pulled out to the L1 tip),
  limb darkened (1 - 0.95 (1 - mu), mu from the ray's angle to the surface, the limb redder), its face toward the hole
  heated (up to 1.5 times), its surface mottled with the streaks' texture wrapped by latitude and longitude, a faint glow
  above the surface; in its class's colour (the sky's point of it: `COMPANION_C`). **The stream** leaves the tip (L1) along the
  line to the hole with the pair's own turn (a corotating clump of gas with a small push inward), follows the Kepler orbit
  that gives (integrated once, `streamShape`: 24 samples of direction, width and length by radius; where a small star's L1 is so far out that gas turning with it would circle outside the disk's edge, it loses just enough angular momentum to reach it), lags the star's turn
  (in the star's frame it is fixed: ahead of the star by 12 to 60 degrees at the end, by the star's size and the disk's reach) and strikes the disk at 0.7 of the gas's
  outer radius (`streamEdge`) in a white-blue **hot spot** stretched along the rim. A Gaussian across (0.42 rs wide at the
  tip growing to 1.2 at the end, a fifth thinner across the plane than along it), orange at the tip (1800 K) to white (12,000 K) at the end, brighter
  as it falls, **clumps** running in along it (a phase of t over 2.1 s: the light at a point of the stream swings by more than
  half as they pass). Everything is a function of the clock alone. **Cost**: the march reaches out to the star (the gas's reach
  becomes `reachOf`: out past the lens's 3.2 L to 55 rs; the photon table now runs to impact parameter 110 rs), so the grid
  is wider and is given 2.6 times the cells; headless Chromium CPU, the whole frame, medians: menu scene 18 steady 23 ms
  (21 ms before the star), 56 ms for its first frame (38 before); in flight 9 to 10 ms with the star in view (7 to 9 before),
  with a full grid every frame (no staggered rows: the true work) 20 to 40 ms (13 to 22 before), so the star roughly doubles
  the trace and the rows' staggering hides it. **In flight** the star is the system's real companion (`st.b.companion`): its class,
  its colour, and its real direction from the hole (the world direction at its `angle` in the system's plane, the disk lying in
  it to within its small tilt, so the stream heads for where the star is); **its distance is stylized**: a real companion
  is hundreds of AU out (some 10^12 rs), so its stream would be invisibly thin and far; the star is drawn instead at 42 rs
  (`COMP_A`) in that direction with a radius from its class's size (`5 + 2.6 log10(R/Rsun)` rs, 2.6 to 8.5: an M dwarf 3.6, a K star
  4.8, a white dwarf 2.6), and the sky's far point for it is left out for that hole (`render.js`) so it is not drawn twice.
  A menu stage may set its own separation and size (`star.menuCompanion.a`, `Rs`: scene 18's `FEEDING_SHOT.comp`, 32 and 4.2); the flight's stay `COMP_A` and its class's.
  The tidal teardrop is drawn in flight too: the normal star renderer draws a companion only as a point, so nothing
  conflicts. **On the card** (`gpu-hole-glsl.js`): the same march line for line, the companion's `COMP_VEC4` (29) vec4s the end of the
  block (`AT.comp`: the star's place and look, the stream's edge, clump phase and hot spot, then its 24 samples), the pass's box
  and the head's `h15.z` reach out to the star past the lens's box. Against the processor on the parity page
  (`dev/gpu-parity.html`: `holeFeedingStream`, a fed hole in flight with its real M dwarf, and `holeMenuFeeding`, scene 18), card
  tracing the processor's one-pixel grid ('port'): 99.92 and 99.94% of the box within 2 levels of 255, 99.99 and 100% within 8,
  mean error 0.01; tracing every pixel's own ray ('pixel', the grid's half-pixel blur the difference): 91 and 90% within 2, 96%
  within 8. SwiftShader's timing is not a card's (its pass is 50 to 60 ms there against the processor's 10 ms as flown; the
  software-card guard that keeps holes on the processor on such a card is unchanged).
- **Styles** (`STYLES` in `accretion.js`; the in-flight one is the single constant `DISK_STYLE`, now `'soft'`; a scene sets its
  own with `star.diskStyle`): `soft` is the first look, thick, hazy and warm. `gap` is the same haze, warm color and streaks with the gas's inner
  edge (`rIn`, a parameter of the style, 3 rs for `soft`) moved out to 9 rs and faded in over 3 rs, the slab 0.8 times as
  thick, three times the gain and the outer edge 3 rs further out, so the near side and the far side arched over the
  shadow start well off the shadow's rim: the first lensed light is at some 2.4 shadow radii, the photon ring unchanged
  at its true place. The near side, the far side arched over and under the shadow and the edge-on band come from the
  same ray march in both. To compare, to change the flight's single default, set `DISK_STYLE` (the in-flight style by kind of
  hole is `styleFor`: lone none, companion `feeding`, catalog `observed`, a scene's own activity `soft`). (Scene 17 was the `gap`
  style's shot until it became the observed Sgr A\*; the style is still there for a scene to ask for.)
- **A developer page** to see them in the flight's own renderer, `dev/blackhole.html` (`?hole=mw1:-1.-1.-1.32` a fed hole,
  `?hole=real:sagittarius-a`; `L` the lens's size, `el` the eye's height over the disk, `t`, `jets=0`, `style=`), timing
  its frames into `window.__bh`. Pictures from it and from the menu scenes, at 320 by 180 and scaled up 3 times, are in
  `docs/blackholes/`: `sgra-observed-1-ring` and `-2-hotspot`, `feeding-1` to `-3` (flares; the earlier scene 18, with its
  planet), `companion-scene-1` to `-3` (scene 18 with its planet and its companion star), `companion-flight` (a fed hole in flight with its
  K-class companion, `?hole=mw1:1306.-3.1.193&L=28&el=20&at=200,70`), `flight-feeding-hole`, `flight-sgra-observed`. The same holes on the card, against the processor, are `dev/gpu-parity.html`'s black hole cases.

### The free camera

A camera that roams on its own to frame a shot, from any craft (the ship, the skiff, the rover, on foot).
Into it: `F9`, B+D-RIGHT on the pad, or the view key (`V`) a third time round (bridge, behind, free camera). It
starts where you were looking (from the bridge, behind the ship, where the seat can't see her). Out of it: `Esc`,
`Backspace`, `F9` again, B or B+D-RIGHT, which put you back in the view you came from (free look, if it was on, as
it was); `V` or the view's own button on to the next view.

**What holds still.** The game is held, as under the pause: the ship, the traffic and the station's turning, the
clock, the weather and the fighting all stop, nothing can hit you and the guns are off, so a shot can be framed at
leisure (the ship holding still while the world turned would have the camera chase a moving station). The picture
is as ever: the film look (grain, glow, bloom), and depth of field on the ship where it's on in VIDEO. The HUD is
off for a clean shot (`H`, X: on and off; the help line and the docked menu stay away); a line of text says what
changed, a moment after it does. Start or `P` pauses from the camera, and back from the pause you're still in it.

**Flown as the ship is with the gear down**, in the camera's own frame:

| | Pad | Keyboard and mouse |
|---|---|---|
| travel (forward, back, left, right) | left stick | `W` `S` `A` `D` |
| look (pitch, yaw) | right stick (invert Y and X: the free look ones, INVERT LOOK X and Y in Options and on the camera's Controls page) | the mouse (click to capture it; dragging works too), or the arrows |
| rise, sink | RT, LT | `R` or `Space`, `F` or `C` |
| roll | RB, LB (held) | `E`, `Q` (held) |
| speed: faster, slower (a step) | D-UP, D-DOWN | `=` `-`, or the mouse wheel |
| fast: four times the speed (held) | A | `Shift` |
| zoom: in, out (held; the field of view, 20 to 126 degrees, the game's own lens 72) | D-RIGHT, D-LEFT | `Z`, `X` |
| lock the turning: on, off | right stick click (RS) | `K` |
| fixed to the ship, or to the world | Back (Select) | `G` |
| level the horizon | Y | `L` |
| HUD on, off | X | `H` |
| leave | B, B+D-RIGHT | `Esc`, `Backspace`, `F9` |
| pause | Start | `P`, `Enter` |

Speed has twelve steps, 0.25 m/s (a creep, to frame with; it turns slower too) to 1,000 m/s (across a station in
seconds), starting at 10 m/s, and the camera eases to it rather than jerking. It may roam 8 km from the ship, as
far as the sensors reach: what the game keeps modeled round her (a station seen whole, the biggest of them
reaches 5.9 km from its drum, ships, canisters) and no farther, past which it would be looking at dots and at a
frame the game isn't running; at its edge it slides along rather than stops. It passes through walls and hulls.
Every one of these is bindable on the Controls screen (the FREE CAMERA page); its code is `src/flight/freecam.js`.

**Zoom, the lock and what it is fixed to.** Zoom (held) narrows or widens the lens evenly, the same time in as out
returns it to where it was, and zoomed in the aim turns finer, as a long lens wants; the line of text names the field of
view. The rotation lock keeps the camera's heading while it travels and rises: the stick, the arrows, the mouse and
the roll keys do not turn it (travel and zoom go on, and Level waits until it is off). Fixed to the **world** (as it
starts) it stays where it is put; fixed to the **ship** it keeps its place and heading in her own frame and is carried
wherever she goes, turning as she turns (`stepCam`'s `frame`). With the game held still the ship does not move, so the
two look alike until the game runs while the camera roams (not built); the HUD (`H`), drawn for the game's own lens,
does not follow a zoom.
Not in yet: the vanity cameras, photo mode, and the game running while the camera roams. `tools/freecam-shots.mjs` tries the
keys in the real game (`docs/freecam-controls/`; the unit tests are `tests/freecam-controls.test.mjs`).


### The editors (retired)

The in-game ship and prefab editor (`editor/index.html`, `src/editor/`) and Codex's Asset Editor (`ship-editor/`) are retired: modeling is done in Blender, and a model
comes into the game through `tools/model-import.mjs` (see `assets/models/README.md`). The page, its modules, its tests and
the Ship editor item of the DEVELOPER page are gone. `proposals/` is untouched as the AI policy asks, so the Surveyor proposal's
demo page (`proposals/surveyor/`), which loaded the Asset Editor's modules, no longer opens; the game never used it.

### Retired developer pages

The developer pages Feed gallery (`dev/gallery.html`), Ship tester (`dev/tester.html`), Ocean preview (`dev/ocean-preview/`) and Ship layout (`dev/ship3d.html` and its
viewer tool `tools/ship3d-viewer.mjs`) are retired, with the staged scenarios they shared (`src/dev/scenarios.js`), their menu items and the page's three.js in the offline list. `data/ship3d.json`,
`src/ship3d/`, `tools/ship3d.mjs` (the consistency checker) and `tools/ship3d-dxf.mjs` stay: the game uses that data. `proposals/` is untouched. The DEVELOPER page now starts with **Speeder racing** (`dev/speeder.html`).

### Importing a track

`tools/model-import.mjs` also takes a folder of `assets/models/` whose `geometry.json` says `"assetType": "track"` (or that has only a `track.json` saying so: a ride line to drive on, with no mesh yet: no chunks, no materials, a warning): a tube track from Blender (the format is `assets/models/README.md`, "Tracks"). `tools/track-import.mjs` checks it and writes `src/tracks/data/<id>.js` (`export const TRACK`); `src/tracks/model.js trackJsonOf(TRACK)` gives it as a `track.json` object for the tube racing's loader (`registerTubeFile`; the Lava Noodle is wired in so, README "Tube racing"). Checks (an error says the file, the point or chunk and the rule): the loop is closed (the segment from the last point to the first is as long as any other, no kink in the line or in `up` at the seam), points every 2 to 5 m, `up` unit and square to the line, `hh >= 24` and `hw >= hh`, the line never bends tighter than a 16 m radius, `start` and `check_N` within 0.25 m of the line and `start` at the origin, **a `grid_N` or a `pickup_*` marker anywhere inside the ride space** (inside the cross-section's superellipse `|X/hw|^n + |Y/hh|^n = 1` at the station along the line nearest it, so a grid can stand four across on the floor of the wide start section and a power-up float over the wall; outside it is an error that says where), chunk names, one near chunk a segment, textures 64 x 64 at most; only warnings for a near chunk over 3,000 triangles, a light one over 800, a material that is not a role, a segment without a light chunk. `tests/track-import.test.mjs` tests each rule on a synthetic track (`tests/fixtures/track-fixture.mjs`, which can write one: `node tests/fixtures/track-fixture.mjs <dir>`).

The module's shape (`src/tracks/model.js` unpacks it: `unpackChunk`, `trackTexture`, `chunksOf`):

```js
TRACK = {
  id, name, units: 'meters', axes: { x: 'fore', y: 'starboard', z: 'up' }, closed: true,
  line: { length,                                    // m round the loop
          points: [ { x, y, z, up: [x, y, z], tilt, section: 'tube'|'half'|'trough', hw, hh, n, cage?, s } ] },   // s: m along the line from point 0; the last point joins the first
  markers: [ { name, kind: 'start'|'check'|'boost'|'overcharge'|'grid', n? (check_N, grid_N), p: [x, y, z], i (the segment it is on, point i to i + 1), s,
               theta?, h? (a grid slot or a pickup only: its tube coordinates, { s, theta, h }: theta the angle round the section, 0 the floor, + to starboard, pi the ceiling, the ray from the middle through it; h its height off the wall along the wall's inward normal, m) } ],   // start first, then by s
  materials: { wall|floor_guide|frame|glass|rail|light_strip: { label, color: '#rrggbb', avg: [r, g, b], glow: 0|1, glass?: true, tint?: [r, g, b], alpha?, texture?: 'wall.png', tex?: { w, h, data: [packed RGBA words], wrap: true } } },
  matNames: [ ... ],                                 // the order a face's material number indexes
  chunks: [ { name: 'seg_000', seg: 0, lod: 0|1, out: bool, tris, c: [x, y, z], r (bounding sphere, m), at (nearest line point),
              scale: 10000, vertices: [ints, m x scale, x y z a vertex], uvScale: 1000, uv: [ints, texels x uvScale, u v a vertex; [] when no face is textured],
              faces: [ [materialNumber, ...vertexNumbers] ] } ],     // a vertex is a position and its texel together
  bySeg: [ { seg, near, nearOut, lod1, lod1Out } ],  // chunk numbers, -1 where there is none; cull and pick by chunk
  source: { 'track.json': sha1, 'geometry.json': sha1, 'materials.json': sha1 },
}
```

`out` chunks (outside parts) are skipped while the camera is inside a closed tube (`chunksOf(track, seg, { inside, far })`). A texture is in the texel shape the textured hulls use (`src/ships/materials.js`: `{ w, h, data, wrap }`: data the packed RGBA words of `pack` in `src/walk/raster.js`, nearest texel), and a face's `uv` are texels of it, wrapping.

### The ocean station

Every water world in a settled system has a port on the sea: an **ocean station**, the offshore ring with its moon pool (the concepts
`assets/concepts/stations/offshore-ring/moonpool-atoll/*.jpg` and `assets/concepts/stations/ocean-rig/`; the ring is the main design, the legged rig
its secondary). Code: `src/flight/oceanstation.js` (the layout, the deck, the pads), `oceanmesh.js` (the model, in two levels of detail),
`src/walk/moonpool.js` (the concourse); it is a settlement of the scene (`scene.bases`, `ocean: true`, added by `basesIn`), so a ship is cleared for
one of its four pads and sets down on it as at any settlement. Over a pad the ground is the pad's **deck** (16 m over the sea: `deckAt`,
which `craft.js` reads in place of the water); elsewhere the sea is the sea (the ship hovers on it as ever).

**The station**: an octagonal hull standing in the water inside a wave-breaker skirt of concrete (buttresses and lamps, foam at the waterline), the moon
pool an open well in the middle with a sea-level dock round it, piers and small craft moored there, a flight-control tower to the north, a rail crane
at each shoulder, a lit derrick, containers and tanks on the deck, and four cantilevered octagonal pads on legs at the diagonals (numbered 1 to 4 as a
settlement's are). A pad is **92 m across its corners** (170 m between its flats), sized for the largest ship that can be cleared for it, the Survey ship (141 x 62 m: it lies wholly
on the deck at any heading, with 14 m to spare in where it comes down: `padRoom`); a ship that touches down with its hull over the edge is told so ("Hanging over the edge of pad 2: lift and set down nearer its middle")
and is not logged at the port. **The hull is solid** (`oceanSolidAt`, `craft.js oceanContact`, the pattern of a station's hull: thrown back, a jolt, "Collision: the ring"): the ring's wall and keel, the skirt, the pads' slabs, the tower, the rig's deck, derrick and
columns; over the deck, in the open moon pool and out at sea it is open (a craft may fly in over the pool). Off its south-west shoulder stands the **drilling rig**: a deck on four columns braced under the water, a derrick, cranes, a flare
(its columns, as the ring's skirt, are what craft on the sea keep clear of: `oceanObstacles`). The model is at its own frame (x north, y west, z up, the deck
at 0, the sea at -16 m) and drawn by `render.js` and `gpu-models.js` as the mesh `oceanbase` (`lod` 0 near, 1 beyond 1.5 km, back to 0 inside 1.25 (`oceanLod`, with a hysteresis; it was 6 km, so a race always drew the whole model): the light model keeps the outline, the hull's bands, the skirt's ring and lamps, the pads' paint and lights and the tower, and leaves out only what is a pixel or two there; its small gear is `fine`: only near).

**The concourse**: DISEMBARK from the pad's docked menu goes through the pad's blast door into the **Moon Pool Concourse**, a mesh interior as the Keel
Gallery and the Spire promenade are: ten rooms, the moon pool in the middle with the quay round it, laid out after `assets/concepts/interiors/moon-pool-base` (an orange guard rail, hazard-yellow edge bands, cyan lights under the lip and on the corner
posts, ladders down into the water, planters, floodlights on tripods, gas canisters, steel posts up the walls, a hover skiff at the east berth), and off the quay the bar and lounge (**The Low Tide**, crew board, a window onto the swell), the market and contracts office (the
market stall, the contracts terminal, and the **racing hub's** terminal), the workshop (the outfitter's counter), the medbay, the cargo bay with its gantry, and
the pad lobby with the four blast doors (E at yours goes back aboard). The same services as at any port (market, missions, outfitter, crew, the hub) are the
terminals'. **The pool's water rides the swell**: the layout's `mesh.tide()` is the swell at the station (`sea.js seaSample` at the station's direction, the sea the picture draws) at the mission clock, softened to a fifth and cut at 0.4 m (`tideOf`),
and the renderer (`walk/render.js`, the group `tide`) lifts the water, its foam and the skiff by it each frame; the pier and the quay stay dry. **The pool is kept clear and open**: there is **no racing through the moon pool**, and the west edge is a **launch edge**
(no rail, a hazard apron, a davit and winch beam over open water, nothing moored in front of it: `DIVE`, `POOL_CLEAR`), the **future dive point** where underwater exploration will start. Pictures: `interior-moon-pool*.png`. Tests: `tests/moonpool-swell.test.mjs`, `tests/ocean-pads.test.mjs`. `?system=<id>&ocean=pad|approach|air|sea` (`&pad=` `&dist=` `&alt=` `&bearing=`) is the developer's way there (`devOcean`); `tools/ocean-shots.mjs`
takes the pictures in `docs/ocean-station/`; `tests/ocean-station.test.mjs` is its test.

### The submersible racer (under the water)

The Pill (`hover-pill`) sealed as a small, fast submersible, for driving under the sea and judging the underwater picture. It has buoyancy by displaced volume, three ballast settings and an emergency blow, quadratic water drag, water-jets and a jet burst, the waves' push near the surface, a hull rated to 250 m (crushed at 350 m) and the drawn seabed. It runs through the speeder's side with the speeder's buttons, plus four of its own: the left stick's Y (`Q` `E`) for the dive planes, RB and LB (`F` `G`) to step the ballast, LB held for the emergency blow. It has a dive HUD (depth, pressure against the rating, compass, the next mark, vertical speed, ballast, sonar, speed, the way up). Code: `src/flight/subdive.js` (the physics), `divesession.js`, `divehud.js`, `divemesh.js`, `divedev.js`. Developer: `?underwater=racer` (Damian 1020's shelf, 255 m deep, by day, with a wreck, vents, rocks and beacons ahead; `&view=nose`, `&dist=<m>`). Test drive by keys: `node tools/underwater-run.mjs [--realgpu]`. Tests: `tests/underwater-nav.test.mjs`. Docs, shots and what to judge: `docs/oceans/underwater-nav/`.

### Speeders and racing

A hired surface speeder and the races it runs in, a first stage built for **feel**: it should feel fast. Code:
`src/flight/speeder.js` (handling), `racetrack.js` (tracks), `race.js` and `racemission.js` (the race, the purse),
`speedfx.js`, `speedcues.js` and `src/render/speedpost.js` (the sense of speed), `speederhud.js`, `speedermesh.js`,
`racesession.js` (what the flight is handed each frame), `src/ui/pilot-race.js` (the pilot's side), `src/vehicles/` (the Blender-made craft, below).

**Finding a race.** At a settlement on solid ground (Tranquility Base, Jezero, any with relief) land on its pad, open
PORT SERVICES, MISSIONS: the board has a **circuit** round the settlement (4 to 10 km, 2 or 3 laps), a **run** to the nearest
other settlement on the world (10 to 60 km) or, where there is none near (most systems), out to a relay mast, and a free
**time trial**. Enter (Enter on the board): the fee is paid, a hired speeder is on the grid, the lights count down from four seconds.
Prizes for first, second and third (6x, 3x and 1.5x the entry) are paid when you finish (a dearer entry is a tougher field, and the board says how tough on a race's line: **RIVALS: PRO**, **RIVALS: ACE**; the **RACE DIFFICULTY** option in the GAME options, EASY / NORMAL / HARD, moves every field a step: **Rival drivers, tiers and difficulty**, below); your best time and best splits are
kept per track (the tracks are the settlement's own, seeded by it, so they are the same every time). Pause (Start, `P`) and leave: the fee is kept.

| | Pad | Keyboard |
|---|---|---|
| steer | left stick | `A` `D` or the arrows |
| drive, air brake | RT, LT | `W`, `S` |
| boost (hold; the meter recharges) | A | `Shift` or `Tab` |
| drift (hold in a bend; held straight, an air brake) | B | `Space` or `C` |
| camera: behind, cockpit, close, hood | Y | `V` |
| look round the speeder | right stick (X turns the camera round it, Y raises or lowers it) | hold the right mouse button and move |
| look behind (hold) | R3 (press the right stick) | `B` |
| back to the last gate | X | `R` |
| race map: auto, 2D, 3D | D-pad up | `N` |
| pause, leave | Start, Back | `P`, `Esc` |

**Looking round** (`src/flight/racelook.js`): the look is by position, so how far the right stick is pushed is how far the camera goes, eased (about 0.07 s going out) and
springing back to behind in about a third of a second when you let go, the same at any frame rate. In the behind and close views the camera orbits the speeder, up to 150
degrees either way (X; a glance at a rival behind) and from 15 degrees under its usual height (stick up) to 35 over (stick down) (Y). In the hood view (and the cockpit view, below) the stick turns your head instead: 100 degrees
either way, 25 up and 20 down. **R3 is a hold, not a toggle**: the camera swings straight round to look back while it is held (the hood's head goes as far round as it goes), and comes home
when it is let go; the ship's R3 (free look, a tap) is another page and unchanged, as is the ship's right stick. A small dead zone (10%, on top of the pad's) keeps a resting stick still. The
effects stay as they were and sit under the look: the field of view, the shake, the camera lag and the pull-back all go on, but looking off the line the radial blur eases (nearly gone looking
back) along with the color fringes and a little of the pull-back, and the roll turns with the view so the horizon leans the right way looking back. The invert is **INVERT CHASE LOOK X** and **Y**
on the GAME options screen (they are kept now). The mouse: hold the right button and move; how far the mouse has moved is the stick's position, and letting go springs back (a click on a
race's screen does not target in the speeder). The look and its keys are bindable too: the right stick's two axes and the look behind, on the SPEEDER page of Controls (key `B`; no other speeder key uses it).

All bindable (the SPEEDER page of Controls). **Handling** (`SPEEDER` in `speeder.js`): it floats 1.6 m over the ground (a spring and
damper on the height, with the ground sampled under it and two lookaheads), top speed 150 m/s, 0 to 130 in about 7 s, the boost
(a meter, 3.3 s of burn, recharged after a pause) takes it to about 190 m/s from the top and 215 at most, grip turns it where it points, a drift slides it
(a long one let go pays a mini boost). A knock off a rock, a building or a wall of ground bounces it and costs speed and hull; a hard one (over 62 m/s) puts
it back at the last gate; it is never lost for good. Works over airless and atmospheric worlds (a thick air slows it a little; the wind rush is thinner without).
Those numbers are the placeholder's; **each craft scales them** (`HANDLING` in `speeder.js`, resolved once into `s.P` on the speeder; see **Craft stats** below).

**The sense of speed**, each tied to speed and acceleration and tunable in `speedfx.js` (`FX`), all scaled by VIDEO, **SPEED EFFECTS: LOW, MEDIUM
(default), HIGH** (for those who find motion hard):
field of view 70 to 95 degrees with speed, 7 more on the boost and a punch as it lights, eased; the camera low and close
(12.5 m back, 3.6 up for the slab's base, each craft lifted from there: **Camera over the craft** below), drawn back under acceleration, pushed in braking, lower at speed, with the camera lag (CAMERA LAG) on turns; a shake that grows with speed,
rough ground, the boost and knocks; a roll with the bank; a radial blur at the edges and the film's color fringes widening (`speedPost`; the
COLOR FRINGES and DARK CORNERS stay off if you set them off, and the MOTION BLUR setting eases the radial blur), dark corners and a pale flash on the boost; streaks of air, specks of
the ground, dust behind (`speedcues.js`, drawn into the frame, on the card's frame too); pylons close to the line both sides and gate rings, chevrons on the line,
rocks beside it; engine pitch rising, wind rush, a Doppler-style whoosh past each pylon, a gate chime and a boost kick. The
HUD: a big speed readout, the boost, lap, gate, clock, the split to your best at each gate, the standings, the arrow to the next gate, the start count, and a minimap (below).

**Craft.** You hire one of four: the **placeholder** slab (`speedermesh.js`), the **racer** (a twin-hull craft, 10.9 m, six swiveling thrusters; the default) or the **saucer** (a saucer-hulled
speeder, 10.7 m, four thrusters) or the **sphere** (a faceted one-seat ball, 3.8 m long and 5.8 m across its thrusters, nine swiveling thrusters). Three models made in Blender (`assets/models/hover-racer/`, `hover-saucer/`, `hover-sphere/`: the handover format, see `assets/models/README.md`), brought in by `node tools/model-import.mjs` as
`src/vehicles/data/<id>.js` and built into the game's meshes by `src/vehicles/model.js`. **Choosing:** on the board, with a race selected, **Right** (or the pad's D-pad right) goes round CRAFT: PLACEHOLDER / RACER / SAUCER / SPHERE (kept in your
record for the next entry); on the developer page, the CRAFT list, or `&craft=hover-racer|hover-saucer|hover-sphere|placeholder` on `dev/speeder.html` or on the game's address. The rivals drive a mix of racer, saucer and sphere, seeded by the
track (each of the three in any field of three or more; with the placeholder chosen they are all placeholders).
**Four newer hulls** (from the Blender session, `assets/models/NEW_RACERS_HANDOVER.md`; no cockpit kits, pilots or boarding yet, so they show the hull's plain seat behind the opaque canopy): the **Talon** (two long prongs: fast, precise, a wide turn), the **Outrigger** (a cabin towed on trusses behind two big engines: the strongest pull and top speed, very heavy, slow to turn), the **Eleven** (striped, the all-rounder with the best grip) and the **Pill** (a sixteen-sided capsule: the heaviest, shoves others aside, slow off the line, very fast once it runs). They are in the craft list, `HANDLING`, the board's CRAFT_INFO and `dev/speeder.html`, and in the rivals' mix (the seven craft go round from a seed's start); the garage page and the craft stage show the list four rows at a time and scroll with the pick. Their full models are about `RACER_TRIS` each, so a tube field drops the extra ones to the light model (3.4k to 4.4k triangles). They have no lamp parts: the player's headlamp pool is laid 3.6 m ahead of the craft's origin, the same as the others'. Tests: `tests/new-racers.test.mjs`; a card-path picture of the four on the grid: `docs/new-racers/grid.png` (`node tools/new-racers-shots.mjs`).
**Retracting skids.** The three Blender crafts carry `ship.gear` (the export's `skid_*` parts and their keys; `assets/models/SKIDS_HANDOVER.md`): the importer carries it into the module and refuses a gear part missing from either LOD, in two entries, or in `ship.pivots`.
`src/vehicles/model.js` poses it as the handover says (the two nearest keys, the turn about `point` and `axis` as a pivot's, then the move) and the race uses it (`src/vehicles/skids.js`, one small state a racer, stepped by `RaceSession.stepSkids`): on the grid the craft sits on its skids (drawn its hover clearance lower than the speeder floats; the physics
don't change), at the lights it rises (0.9 s) and the skids retract over the gear's 1.7 s with its smoothstep, and after the finish they are lowered again (the same motion backwards) and a racer that has slowed under 8 m/s sets down on them. The rivals do the same. Stowed, the belly is the lowest point: the
sphere's `gear_port`/`gear_stbd` boxes drop out of its shadow and its knock radius (`craftSpec().radiusStowed`). Drawing: the mesh has the skids down, each gear entry a group (`gear_k`, not a pivot) the renderer poses at `m.skid` (0 down to 1 stowed); at 1 a second mesh with them baked stowed is used (`vehicleMesh(id, lod, tint, true)`), so a settled craft has nothing that moves. On the card
the groups are the dynamic stream's while the skids are between (about 600 to 750 polygons), the static draw's at rest, and `GROUPS` in `src/flight/gpu-models.js` is raised from 15 to 24 (the mask is a float's exact bits; the sphere needs 21 with its nine thrusters) instead of baking in-between poses. `node tools/skids-shots.mjs` takes `docs/speeder/skids/`.
**Craft stats.** Each craft is the same hover physics with its own numbers (`HANDLING` in `src/flight/speeder.js`: a row of multipliers on `SPEEDER`, so the placeholder's row is empty and its numbers are as they were). They are
chosen by the craft's look and size, and tuned so that none is more than a few percent quicker round a lap (below), so the race is winnable in any of them: the choice is a character, not a rank.

| | Placeholder (slab) | Racer (twin hull, 10.9 m) | Saucer (disc, 10.7 m) | Sphere (ball, 3.8 m) |
|---|---|---|---|---|
| character | the all-rounder, middle in all | the fast heavy one: highest top speed and boost, a wide turn, steady at speed | grippy and balanced, a great drift, sturdy in a knock | light and twitchy: quickest off the line and sharpest in a turn, lowest top speed |
| top speed (m/s) | 150 | 154 | 150 | 146 |
| on the boost, top (m/s) | 216 | 250 | 216 | 197 |
| pull from a standstill (m/s2) | 30 | 27 | 30 | 37.5 |
| boost: push (m/s2), burn, back in | 62, 3.3 s, 10 s | 71, 3.3 s, 11 s | 62, 3.5 s, 9.5 s | 68, 3.0 s, 8.3 s |
| turn at a crawl (rad/s), pull the pads hold (m/s2) | 1.9, 72 | 1.4, 69 | 1.9, 78 | 2.7, 83 |
| grip (1/s), steering response | 5.5, 10 | 6.2, 7.5 | 6.6, 10 | 6.9, 16 |
| drift: grip (1/s), turn x, mini boost after (s) | 0.9, 1.5, 0.8 | 0.9, 1.35, 0.9 | 0.85, 1.7, 0.6 (pays 20% more) | 1.35, 2.0, 0.7 |
| mass, bounce off a knock, crash speed (m/s) | 1, 0.45, 62 | 1.7, 0.34, 68 | 1.35, 0.27, 78 (and 30% less hull damage) | 0.5, 0.59, 56 |
| hover: stiffness (spring), banking | 260, 1 | 312, 0.7 | 260, 1 | 234, 1.4 |
| bars (SPEED / ACCEL / HANDLING / BOOST / WEIGHT, of 100) | 50 / 33 / 61 / 41 / 44 | 57 / 23 / 53 / 53 / 83 | 50 / 33 / 71 / 43 / 64 | 44 / 58 / 92 / 35 / 17 |

The hover height is each model's own landmark (1.6 m for all four), so the pads' spring and damper are what differ (and the bank in a turn). The **bars** are computed from the numbers (`craftBars`, not typed in) and drawn on the
race board under CRAFT (`src/flight/craftbars.js`: five labeled bars, SPEED, ACCEL, HANDLING, BOOST, WEIGHT, Right changes the craft and the bars with it) and on the developer page (`dev/speeder.html`, under the form, with the numbers).
**The rivals** use their own craft's numbers, and the driver adapts to them: it looks further down the line to start a wide turn sooner, takes a bend at the speed the craft's pads hold (and a banked deck's carve), brakes by the craft's own brake from braking points worked out ahead, boosts with the craft's own meter, and tops out at its own top speed; a bump pushes the lighter craft more (**Rival drivers, tiers and difficulty**, below).
**The balance** (the same driver in each craft, at the expert's skill, a time trial, the real tracks of Tranquility Base on the Moon and on Mars, `tests/vehicles-handling.test.mjs`): on the Moon's circuit (3 laps, 5.1 km) placeholder 112.1 s, racer 110.1, saucer 110.0, sphere 110.3 (a spread of 1.9%);
the Moon's run (35.7 km) 267.3, 263.0, 265.6, 267.0 (1.6%); Mars' circuit (7.3 km) 103.0, 101.2, 101.5, 102.1 (1.8%); Mars' run (11.8 km) 78.6, 76.7, 78.4, 79.4 (3.5%). The racer wins the straight run; the circuit is nearly level between the three Blender craft (the racer's boost on the straights against the sphere's quicker turn and pick-up, tuned to a percent and a half), and the slab is the slowest on a circuit; never more than 4% between the first and the last.
(The numbers before the racing-line driver, which followed the center line at 97% of the top speed and 64% of the grip with the boost rarely used: 127.8, 129.2, 125.2, 123.6 s on the circuit, a spread of 4.5%, and a wider one on the run. The craft's differences are now in how the same expert uses them, which is closer.)

**Rival drivers, tiers and difficulty** (`src/flight/driver.js`, `race.js`; measured by `tools/race-gap.mjs`). The rivals used to follow the center line at 97% of their top speed and 64% of the grip, and almost never used the boost, so a player who boosted and took the bends at the limit left them behind. They now drive the way a good player does, from the track and the craft's own numbers (`s.P`), and the rest of the difficulty is a skill number on the same driver:

- **The racing line.** Per route, the offsets from the center line that make the bends gentlest (a minimum-curvature path relaxed within the room there is: the deck's edges, a gate's mouth, the rocks beside the line, a straight over a jump), so it runs wide into a bend, clips the apex and runs wide out. A rival's skill sets how much of that line it finds.
- **The speed profile.** In a bend, the speed the pads hold (the share of the craft's `latMax` its skill dares, over the curvature; a banked deck holds more, the way the physics carves: up to 50% more pull), the climb the hover can follow over rough ground (a rise starting too fast is a wall to hit), a jump's speed (about 125 m/s at the kicker). Then **braking points** worked back round the whole line (a loop is gone round three times) with the craft's own air brake at the skill's share, so it brakes where the numbers say and no sooner.
- **Boost and drift.** The boost out of bends and on straights where nothing is braked for within the horizon, never in a bend (it narrows the turn), with a speed to clear a jump; the better the skill the earlier it spends the meter (a rookie boosts only with the meter full). The **drift** is in the driver (hold it in a bend just long enough to earn the mini boost) and measured in all four crafts on every kind of track: it did not pay anywhere (0.3 to 2% slower: the slide costs more speed than the mini boost gives back at the radii these tracks have, 125 m and up), so no rival drifts and it is off in the expert; a craft or a track that makes it pay can set `driftK` in the driver's numbers.
- **The shortcut** at a built track's fork is taken when the driver's own plan says it is quicker (with a 1% credit for what the plan leaves out), as often as the skill allows (a rookie is as likely to take either way); in the four crafts on the four built tracks tried it was quicker every time, by 0.5 to 9% over the race.
- **Slips.** A lap may hold a slip, by chance that falls with skill (`slipChance`: a rookie on about two laps in five, a pro on one in six, an ace on one in forty, the best rival on one in two hundred and fifty): a bend taken late (it brakes 20% late and runs wide, costing a second or two) or, on a deck's open stretch, a drift over the edge (the 4 s hold). A long run is rolled for in stretches of 9 km.
- **Tiers and the field.** Three named tiers by skill (0.3, 0.6, 0.9; the expert reference is 1; the champion on HARD is up to 1.1): **ROOKIE** about 13 to 21% slower than the expert over a race, **PRO** 6 to 9%, **ACE** 1 to 2%, the champion (HARD's best) 1% quicker (the tables below). A race's field has a rating from its **entry fee and venue** (`ratingFor`: 300 CR is 0, 1,800 CR is 1, the venue moves it 0.08 either way), the best rival's skill from the rating (0.90 to 1.04 on NORMAL), the others each 0.05 to 0.12 lower (a spread field in the cheap races, a pack of aces in the dear ones), dealt to the grid in a seeded order. The **RACE DIFFICULTY** option (GAME options, kept with the controls: EASY, NORMAL, HARD) shifts the whole field: EASY takes 0.25 off, HARD puts 0.2 on. The **race board** says it on a race's line: **RIVALS: PRO**, or **RIVALS: ACE TO PRO** (the best rival's tier to the weakest's), in the color of the toughest (green, amber, red); it follows the option on the spot.
- **No rubber band, rivals race each other** (stage "competitive AIs"). `RACE.band` is 0 and 0 now (it was +3% behind you and -1.2% ahead): a rival drives its own pace, no speed cheats, and the machinery stays for a developer. The rivals race one another instead (`trafficOf` in `race.js`; `tubedriver.js` in tubes): a slower racer in the way is passed on the side with room, a rival that has no room lifts to his speed, and a faster one close behind is **defended against** once (the line moves toward him a little for 2 s, then a rest of 3 s, no weaving; on a built raceway, where the deck's edge is close, a rival only lifts). The ground driver was checked for the tubes' over-caution (braking points, cornering speed, boost, drift) and has little: skill 1.1 is only 0.6 to 1.3% quicker than the expert, and taking away its lift-off above cruise gains 0.5% but breaks the craft characters (the Sphere lifts at 150 m/s, the Racer still pulls), so the ground expert is as it was. Retuned fields: the best rival on NORMAL is skill 0.90 to 1.04 by the entry fee (2% off the expert to level), HARD adds 0.2 (the expert's pace and a little over), EASY takes 0.25 off, the others 0.05 to 0.12 apart.

**Tests**: `race-ai` (the same seed gives the same race; the tiers are ordered by pace and each in its band against the expert; EASY, NORMAL and HARD land where they are meant to; the slip rate scales with skill; the rubber band's numbers; fee, venue and option make the field and the board's label; each craft's character in the plan; no crashes and the shortcut taken; the option kept).
**The measure** (`node tools/race-gap.mjs`, headless; `--only solo|field`, `--seeds`, `--crafts`, `--json`): an **expert reference driver** (the same driver at skill 1: the best line, the braking points, the boost out of bends and before a jump, the quicker way at a fork, no slips, no rubber band; the drift tried and found not to pay) stands in for a strong player. It sets the time; every other number is a percentage over it, on two tracks of each kind (a ground circuit, a point to point run, a BUILT raceway: the Moon's and Mars's gravity), in each of the four crafts. Against the expert the old rivals (skill 0.90 to 1.02, the line at 97% of the top speed and 64% of the grip, the boost rarely) were:

| before (the old rivals, the expert alone as the reference) | circuit | run | built |
|---|---|---|---|
| a lone rival at skill 0.90 / 0.96 / 1.02, behind the expert | +16.6 / +10.4 / +5.3% | +11.1 / +5.4 / +0.7% | +26.6 / +22.7 / +19.5% |
| the best rival of a NORMAL field of 4 (6 seeds): behind | +5.8% | +0.4% (ahead of it in 44% of races, and 0.7 crashes a race for the racer) | +21.1% |
| the field's mean, its spread (last over best) | +9.7%, 7.0% | +4.2%, 9.2% | +26.0%, 7.7% |

and after, over the four crafts (`tools/race-gap.mjs`, 5 seeds on each of two tracks per kind, the rubber band, the slips and the traffic in; a lone rival first):

| after | circuit | run | built |
|---|---|---|---|
| lone ROOKIE (0.3) / PRO (0.6) / ACE (0.9) / CHAMPION (1.1), behind the expert | +14.4 / +6.2 / +1.3 / -0.8% | +20.7 / +8.5 / +1.7 / -1.1% | +13.0 / +5.9 / +1.1 / -0.7% |
| EASY: best rival, field mean, spread | +6.2%, +11.0%, 9.4% | +8.0%, +14.5%, 13.3% | +6.9%, +14.5%, 17.4% |
| NORMAL: best rival, field mean, spread, how often the best rival beat the expert | +2.0%, +4.9%, 5.6%, 13% | +3.0%, +6.7%, 7.9%, 5% | +2.4%, +7.6%, 12.8%, 3% |
| HARD: best rival, field mean, spread, how often the best rival beat the expert | -0.1%, +2.2%, 4.5%, 45% | -0.1%, +3.1%, 6.6%, 53% | +0.1%, +3.4%, 8.0%, 43% |

By craft the best rival of a NORMAL field is +1.6 to +3.0% on a circuit, +1.5 to +5.2% on a run (the racer, whose straight-run lead is the biggest, is the one at the top of that: its rivals are saucers and spheres) and +2.0 to +3.2% on the raceway; EASY +5.4 to +7.3%, +6.0 to +10.2%, +6.5 to +7.3%; HARD -0.7 to +0.6%, -1.4 to +1.6%, -0.8 to +1.0%. A rookie that slips off a deck loses 4 s on the hold and the lap's pace besides, which is why the last rival of an EASY field on a raceway is 17% behind its first.
**What the expert does not do**: it lifts for the rough ground of a run (a rise starting too fast is a wall to hit, 0.7 of what the pads would bear in the measure: more crashed), so on a point to point run it is about as quick as the old rivals' reckless line (0.7 crashes a race for the racer on a run). Drafting is not in; the drift does not pay (above).

**Camera over the craft.** The chase camera was low enough that the body hid the road: the slab's, and above all the tall sphere's (3.9 m of ball and the camera 4 m up: no road at all). The camera now has a lift per craft (`CHASE_LIFT` in `vehicles/model.js`,
on top of the chase landmark's hint; the speed-feel camera's pull-back, lowering and lag go on as ever), checked on the craft's silhouette (`src/flight/camview.js`: the stretch of road its body hides ahead of its nose):

| | back (rest / at top speed), m | up (rest / at top speed), m | road hidden ahead of the nose: rest / at speed / braking | before |
|---|---|---|---|---|
| placeholder | 12.5 / 11.5 | 4.7 / 4.2 (was 3.6) | 6 / 6.5 / 5.5 m | 8 / 10 m |
| racer | 13.1 / 12.1 | 5.6 / 5.0 | 19 / 22 / 20 m | 31 / 40 m |
| saucer | 13.1 / 12.1 | 5.9 / 5.3 | 22 / 26 / 23 m | 40 / 58 m |
| sphere | 10.0 / 9.0 (nearer: it is small) | 6.2 / 5.6 | 23 / 28 / 24 m | 266 / 400 m (all of it) |

The pictures at rest and at speed from each craft: `docs/speeder/cam-<placeholder|racer|saucer|sphere>-rest|speed.png`: the road, the next gate's ring and the pylons show over every one. (The sphere's camera is the steepest, 32 degrees down at rest; a ball a few meters across has to be looked over.)

**Minimap** (`src/flight/racemap.js`; a tilted 3D one beside it for tracks with height, forks and jumps: **The 3D minimap**, below; drawn by the racing HUD in the upper left, between the place and lap and the drift's charge: 60 x 60 px on a 320x180 layer, 80 x 80 on a taller one; `layout().map`, tested clear of every other part of the HUD at 320x180, 457x257 and 640x360).
It shows the track's line (a dark line under a light one, so it reads on any ground), the gates as ticks across it (the next one amber, pulsing and larger; the start's white; on a run the ones taken dim), **you** as an orange arrow along your heading and each rival
as a 3 px dot in its model's own color (the colors of the grid and the standings). Two ways of drawing it, chosen by the track: a **circuit** (or any short run) is **fitted whole, north up**, the lap's shape in the frame so you learn it; a **long run** (a track more than 2.6 km across, where the
whole of it would be a few pixels) is a **window of a kilometer around you that follows, heading up**, you low in the frame so the road ahead has the room, with a tick at the top of the frame to say which way is up. (`RaceSession.mapMode`: `'auto'`, `'north'` or `'heading'`; there is no menu setting yet.)
Cheap: the line is flattened to a `Float32Array` and measured once per track (`outlineOf`, kept on the track), a frame draws one pass of lines in whole pixels, clipped to the frame (a circuit's is about 1,300 small rectangles and a window's about 550, 0.1 to 0.2 ms), and nothing else is built per frame. Pictures: `docs/speeder/minimap-circuit.png`, `minimap-p2p.png`.
How they are built and used:
- **The mesh.** Each polygon of the export is one record if it is flat and convex (the raster fans it) or else triangulated (ear clipping), its normal the outward one by the polygon's winding (the exports are wound outward: a ray from outside
  meets a face that faces it, tested on every side), its color the material's. Emissive materials are lamps: `thrust_glow` is tagged `thrust` and brightens with the throttle and, a little more, on the boost,
  `lamp` is steady, `screen` glows, a material with an alpha is glass, drawn as the game draws canopy glass. The orange marking is repainted in each rival's own color. Not mirrored: the model's +Y is drawn along the frame's right (r = f x u),
  so starboard is on the right seen from behind (tests: `vehicles-mesh`). 14,549 triangles (7,485 polygons) full and 2,418 (1,493) light for the racer; 13,435 (6,722) and 2,611 (1,494) for the saucer.
- **Burn.** The plumes are drawn from the export's own nozzle list (`p`, `d`, `r`), not guessed from faces; their mouth and their way follow the thruster's pivot.
- **Swivel.** Each pivot yaws its part and its nozzles about `point` and `axis`: the steer (-1..1) times `steerRight` times 24 degrees, clamped to the pivot's `min`..`max` (15 degrees in both models: the last third of the stick is at the limit),
  followed at 9 per second. The angle's sign is Blender's (counterclockwise seen from above), so steering right swings the exhaust to port. The craft's pieces turn on the processor (`render.js`) and, on the card, as the dynamic stream
  (`gpu-models.js` posedParts); a thruster at rest stays in the static mesh.
- **Level of detail**, by the craft's length on a 320-pixel picture (`LOD` in `vehicles/model.js`): the full model from 120 pixels (a rival within about 20 m; one in the chase view is far less), back to the light one under 100, so a rival is
  full only when it is close and does not flicker at the edge; the player's own craft stays full down to 36 pixels. The shadow is cast by the collision boxes (60 to 84 triangles), not by all the triangles.
- **Landmarks.** `seat` is the hood camera's eye; `chase` is a hint to the chase camera: it moves it half way from the slab's anchor (12.5 m back, 3.6 up) toward the landmark (about 13.1 m back, 4.5 up), plus the craft's own lift (**Camera over the craft**), the speed-feel camera (pull-back,
  lowering, lag) on top as ever; `hover.clearance` (1.6 m, the same as the slab) is the height the speeder floats at, with the craft's origin (on the ground under its skids) drawn there, and it banks and pitches about its `cog`; the `collision.boxes`
  give the knock radius (the circle of the footprint's area, times 0.7: 3.6 m for both, against the slab's 1.9) and the shadow.
- **Handling is the craft's own** (**Craft stats**, above): `newSpeeder` takes the craft's id and keeps its resolved numbers on the speeder (`s.P`), which the step, the knocks, the camera's effects and the rivals' driver read, so a placeholder, which has none, is exactly as it was.
Frame time (the world's draw at speed with the player's craft close behind and five rivals, 320x180 on the processor, headless Chromium without a graphics card; medians of three rounds, `docs/speeder/frame-times.txt`):
placeholder 18.5 ms, racer 26.2 ms, saucer 27.6 ms (95th percentile 22, 34, 35 ms). That is about 8 ms for the full model close up and two or three rivals near enough to be full, and about 1 ms for each light rival. The card path with SwiftShader
standing in for a card (no real card here) gives the same to a few ms, so it says nothing about a card; the light model could still go down a step (a third LOD for the small ones) if the processor path needs it.
`node tools/speeder-shots.mjs --only camera,minimap,stats` makes the camera pictures, the minimap's and the board's (`board-<craft>.png`: the CRAFT row with its bars) and the developer page's stats (`dev-stats.png`); `--only crafts,racing,swivel,mixed` makes `model-racer|saucer(-aft)`, `racing-racer|saucer` (at speed, boost held), `swivel-racer|saucer` (a turn from above) and `grid-mixed`;
`--measure-craft [--gpu]` the times. Tests: `vehicles-import`, `vehicles-mesh`, `vehicles-race`, `vehicles-handling` (the stats' effects, the bars, the balance, the camera, the minimap).

**Built tracks** (`src/flight/builttrack.js` the plan, the profile, the deck's and the hazards' view for the physics; `builtmesh.js` the look; the step in `speeder.js`, the race in `race.js`; `racemap3d.js` the map). An engineered, mostly raised raceway on the same
rails as the other tracks (`kind: 'circuit'`, `built: true`, the same seeded determinism: a settlement and a seed give the same track), offered on the race board as **BUILT raceway** at the industrial settlements (an ore-rich or volcanic world's, and about two
in five of the others), and on the developer address `/?skipmenu=1&speeder=built&world=venus&rivals=3&effects=1&seed=x&day=1` (`dev/speeder.html`: TRACK **BUILT raceway**; `&hazard=lava|chasm`, `&day=1|0` the day or night side of the world, `&night=1` the lamps' pools whatever the hour). 5 to 7 km, 2 or 3 laps.
- **The deck: 54 m wide** (half width 27 m). The marked corridor of the other tracks is 34 m between their pylons (a gate takes 46 m; the lane a speeder uses is about 18 m), so the deck is 1.6 times that corridor and three times the lane; it has to carry two or three craft abreast, a banked bend's line and a jump's landing. A slab 1.5 m thick (3 m deep girders on a bridge), concrete lanes, a dashed center stripe, orange edge strips (green on a ramp, cyan on a kicker and a landing, with lit chevrons), low-poly and industrial. It stands on **pylons every 40 m, T-frames (one column and a crossbeam under the deck) and H-frames (two columns, a brace, X-bracing and a beam) alternating**, each column from its footing on the ground (`baseGround`, a test) up to the slab's underside, plinths at their feet; none stand in a hazard's pit. Its height is the ground's (the whole width's highest point) plus 7 m at least, raised wherever the slope would pass 0.085 and smoothed (crests and dips of a few meters on top), so it is smooth over rough ground and the pylons are tall where the ground drops. **Guard rails** (1.6 m, red and white) on the curves and wherever the deck is over 15 m up; the rest are **open edges** you can fly off. **Light posts** every 60 m at the edges, alternating sides, 9 m tall with an arm over the deck: the lamp is lit at any hour, and at night each throws a pool of light on the deck (a lit ellipse laid on it; the picture uses the night's version of the meshes), so a track on the night side is readable.
- **The shape**: a seeded template (technical, mixed or fast) of control points with lobes for the hairpins and a chicane, relaxed until no bend is tighter than 125 m radius and the line keeps clear of itself, the best of 44 tries (wet ground, steep ground, a fork that fits are costs). **Banking**: the deck leans into every bend (the inside edge down, 0.42 rad at most, eased so it never steps), the craft lies in the deck's plane (its bank and pitch are those of the surface under it) and a banked bend holds more (the turn limit grows with the bank, and the rivals' bend speed with it).
- **Ramps to the ground**: one stretch of each lap goes **down a ramp (about 0.08) to the natural ground, runs on it for about 500 m and goes back up**, the deck flush with the ground at the ramp's foot, the race there as on the old tracks (chevrons on the ground, ring gates).
- **Ramp jumps**: a **kicker** (80 m, a slope worked out for the world: `jumpPlan(g)`, 0.08 to 0.09 on the Moon and Mars), an **80 m gap over the pit**, a **landing ramp** (80 m, falling a little). In the air the craft is **ballistic**: gravity is the world's plus 18 m/s2 of the pads' downforce (a jump on the Moon would otherwise be a 25 second flight; this keeps it a hop of a second on any world: flights of 0.9 to 1.3 s, 100 to 170 m), steering has 30% of its authority, no thrust, little grip, the craft levels out and noses along its flight. **The landing**: the pads soak up 65% of the shock (the hover spring takes the rest: it compresses and rebounds), it costs a little speed (0.4% per m/s into the surface), a landing over 26 m/s into the surface is a crash (so is a landing short on the ramp's face), and a craft too slow to reach the landing (below about 110 m/s at the kicker's end) falls into the pit. The rivals take the kicker at 112% of that speed and boost for it.
- **Forks**: one on each track, over a bend: the main deck goes round it; a **branch leaves the deck (the two run together as one wide deck while they part), ramps down by up to 0.16 to the natural ground, runs a shortcut (about 15% shorter) over it through a slalom of rocks, and ramps back up onto the deck**. Only the fork's one gate stands between the split and the rejoin, and it is **two gates in one** (`gate.alt`: the ring on the shortcut, the arch or ring on the deck): either takes it (`race.js` tries both, `viaAlt` counts the shortcut's), progress and the HUD's arrow use the nearer. The minimap shows both (the shortcut amber), the 3D map too. **Rivals choose by craft and skill, a lap at a time** (`pickRoute`: the more agile the craft's turn and the higher the skill, the likelier the ground), follow their route's own line (`track.routes`: the whole lap each way), steer round the rocks, and now and then (a chance of up to about 5% a lap, more for the less skilled) slip off an open stretch of deck and fall.
- **Hazards**: the terrain's relief is a function of the sphere, so a real canyon can't be carved; the picture is a **strip laid on the ground** under the bridges (a chasm: dark, with a rim of broken rock; lava: a glowing channel, its rim crusted) and the physics has a **falls volume**: the track's own ground function is lowered 55 m inside the strip (92 m across, eased at its edges), so a craft that leaves the deck there sinks out of sight into it. There are two bridges over the pit (the first with open edges, the second railed) and the jump's gap. **Lava on volcanic or hot worlds** (`lavaWorld`: the body's volcanism or 700 K: Venus, Earth by its volcanism flag, a generated volcanic moon), **a chasm on the others** (the Moon, Mars); `&hazard=` says otherwise in the developer's address. **Falling**: off the open deck into the air and 4 m below it, or down into a pit, is a fall: after a second of sinking it is a respawn at the last gate (the deck's own height at a deck gate) **held there 4 s** (the time penalty, the clock and everyone else going on; HUD: INTO THE CHASM, LAVA or OFF THE DECK: +4 S, then BACK AT THE LAST GATE: HELD 4 S).
- **Gates, two styles, both used**: the **arch** (two posts outside the deck's edges, a header across at 13.5 to 17 m with lit panels, a lit strip down each post) and the **ring** (a round gate 60 m across, the part over the deck, its feet on the deck's edges, tilted with the bank), a state color each (the next lit and pulsing, the start's lights bar over it); the arch on the straights and the ring on the others by turns. A ground gate is the old ring.
- **Cheap**: the whole deck is built once per track (`meshesOf`, on the track) as chunks of six segments (120 m) holding their own pylons, rails and posts; the session hands the renderer only the chunks in front of the camera and within 1.7 km (a steeply down view, the picture's, takes them all), the near level of detail within 420 m (slab markings, rails with caps, plinths and braces, lamp arms) and a light one beyond (the slab, box columns, a lamp), a night version of each with the light pools. About 20 to 30 models and 2,000 to 5,500 panels a frame at speed; the physics asks a spatial grid of the deck's segments (40 m cells), a handful of segments a sample. Frame time: see below.
- **Tests**: `built-track` (the same track from the same seed; the deck whole and smooth, 54 m wide; the pylons' footings on the ground; the hover on the deck's height, normal and bank, and the ground under it still there; the jump's ballistics in range on the Moon and on Mars and too slow falling in; falling off the deck and into a pit and the held respawn; the fork's gate taking either branch; laps by either way; the board and the session's models). `race-map3d`. The simulation of a full race by the rivals' driver on a dozen seeds on the Moon and Mars has them all finishing, a fall or two a race (the slip).

**Built track: frame time and pictures.** The world's draw at speed with the player's racer close behind and five rivals on a built track, 320x180 on the processor, headless Chromium without a graphics card (medians of three rounds, `docs/speeder/built/frame-times.txt`): **24.8 ms average, 34.1 at the 95th percentile, 46.3 worst**; 9 to 21 deck chunks in view (24 to 37 models, 1,600 to 2,200 deck panels), against 26.2 ms (33.7 at the 95th) for the same racer and rivals on an ordinary circuit (above): the deck, pylons, rails, lamps and gates cost about what the old pylons and rocks did, because only the chunks in view are handed over and the far ones are light. `node tools/built-shots.mjs [--only overview,deck,turn,ramps,jump,fork,bridge,chasm,lava,gates,maps,night] [--measure] [--gpu]` makes the pictures in `docs/speeder/built/` (960x540, 3x): `overview`, `overview-oblique` (from above), `deck-speed` (boosting past a lamp post, an arch ahead), `banked-turn`, `ramp-down`, `ramp-up` (the ground stretch's ramps, a ring ahead), `jump-air`, `jump-chase`, `jump-approach` (the kicker's chevrons), `jump-lava`, `jump-chasm`, `fork-approach`, `fork` (from above: the deck and the ramp going off, green-edged), `fork-shortcut`, `bridge-lava`, `bridge-chasm`, `gate-arch`, `gate-ring`, `night-lights`, `night-overview`, and the maps: `map3d-fork`, `map3d-jump`, `map3d-ramps`, `map2d-branches`.

**The 3D minimap** (`src/flight/racemap3d.js`, in the same box as the flat one, beside it: a track that needs it gets it). The track a ribbon (a center line and two edges at the deck's own width, drawn back to front, the far side dimmer; a jump's gap left open; a ground run dim; a fork's branch amber), its **heights stretched** (up to 7 times, aiming at 30% of the frame for the whole range) with a stilt down to the ground now and then so a deck on its pylons and a ramp read, the gates short bars across it (the next lit and pulsing, the fork's both), **you** an arrow along your heading with a stem to the ground, the rivals dots at their heights. A mild perspective (the scale changes a quarter over the view's radius) and an **orbit camera**: it turns to your heading (eased, the same at any frame rate: an exponential, the turn taking a third of a second in a window and a bit under a second when the whole track is framed), by the short way round, and **tilts**: 60 degrees over the horizon for a flat track, down to 34 for one that climbs (120 m of height range), a little more where the line is climbing now. It frames the **whole track** (a circuit, or a run under 2.6 km) or a **window of 900 m round you, heading up** (a long run), as the flat map does. It allocates nothing a frame but a few small arrays (the ribbon's points are the track's own; a frame projects them and sorts the segments). **RACE MAP: AUTO, 2D, 3D** on the GAME options screen (saved with the controls), and in the race **`N` or the D-pad up** cycles it (the HUD says so). **AUTO** picks 3D for a track whose height range is 28 m or more, that has a fork, or whose line crosses over itself with 70 m between (a figure-eight bridge; the tube tracks later), or whose data asks for it (`track.map3d`, true or false), 2D for the rest. Tests: `race-map3d` (the projection, the camera's smoothness and frame-rate independence, the AUTO choice, the box clear of the HUD at 320x180, 457x257 and 640x360 and the drawing inside it). Pictures: `docs/speeder/built/map3d-fork.png`, `map3d-jump.png`, `map3d-ramps.png`, and the flat map with the branch `map2d-branches.png`.

**Rivals**: 3 to 5, each a hover craft of the mix above on the same physics with a skill of the race's field and a lane of its own (**Rival drivers, tiers and difficulty**, in Speeders and racing above); the rubber band is mild (at most +3% behind you, -1.2% ahead, only
from a gap of 250 m); racers bump. **The developer page**: `dev/speeder.html` (not in the menu) drops the real game onto a track: circuit or run, any world
by body id, the craft, rivals 0 to 5 (0 is a time trial), the effects level, the camera, a driver that steers you so a speed can be looked at, with the handling and the effects read live and the frame
time of the world's draw. The game's own address does it too: `/?skipmenu=1&speeder=circuit&world=luna&rivals=3&effects=1&seed=x&auto=1&view=close&craft=hover-saucer`.
`node tools/speeder-shots.mjs [--measure] [--gpu]` makes the pictures in `docs/speeder/` (`model`, `grid`, `speed-low|medium|high`, `boost`, `turn`, `drift`, `hud`: of the placeholder slab) and
times the draw (`frame-times.txt`). Tests: `speeder-physics`, `race-track`, `race-logic`, `speedfx`, `race-mission`, `speeder-hud`, `race-look`.

**Frame time** (the world's draw at speed with five rivals, 320x180 on the processor, headless Chromium on a software renderer, so a card is quicker): 12.8 ms average at MEDIUM (14.6 LOW, 14.4 HIGH), 14 to 20 ms at the 95th percentile; the physics and AI of a six-racer field cost about 0.15 ms a frame (`docs/speeder/frame-times.txt`).

**What is rough.** (Built tracks: the ground is not carved, a strip drawn on it stands for the pit, and a craft sinking in it is simply hidden by the ground; the deck casts no shadow on the ground; the light pools are flat ellipses, a lamp's glow is not cast on the rest of the world, and the night is dark enough that the rivals' hover glows are as bright as the lamps; a banked bend's grip bonus and the jump's design speed were tuned in a simulation of the rivals' driver, not on a controller; the rivals' slip is a fixed lane push on an open stretch, not a misjudged bend; the minimap's 3D heights are exaggerated; the shortcut's rocks can be clipped by two rivals that bump; there is no built run between two settlements yet, only the circuit; the GPU path draws the deck as many unique meshes through a cache raised to 288, checked only on SwiftShader, about 35 ms in the same test, no real card here.) The feel is tuned by eye on screenshots and the numbers, not yet on a real controller. Rocks are the track's own and a wall of
ground is a bounce, not the ground's boulders. Rivals take no part in the boosts' lens effects and never drift. The run is rarely between two real settlements (the
generated systems seldom put two within 60 km), so it goes to a relay mast. The speeder is hired, not carried; no wagers. The renderer's ground grid is now chosen by the height over the ground, not the sphere (`render.js` ground), which the speeder needed over high ground.


#### WATER SURFACE: racing on the sea

The third discipline, at **ocean stations** (the water worlds' port, above): land on a pad, PORT SERVICES or the **RACING** row, or at the market terminal in the concourse. Code: `src/flight/watersurface.js` (the sea as a function),
`watertrack.js` (the courses), `watermesh.js` (their models), the speeder's `env.water` (`speeder.js`), `racesession.js` (spray, wakes, the models), `racehaptics.js` (the slap), `missions.js` `waterWork` (the board).
Tests: `tests/water-race.test.mjs`, `tests/water-kit.test.mjs`. Pictures (`node tools/water-shots.mjs`, 3x; `--gpu` for the card's path): `docs/speeder/water/` (`buoy-styles`, `buoy-styles-night`, `start-grid`, `start-grid-slots`, `checkpoint` are the kit's; the large red digit in `start-grid` is the HUD's countdown, the slots' own numbers are the small white ones on the deck). `tests/ocean-pad-supports.test.mjs`: the pads' trusses and legs are solid (`oceanSolidAt`), and the station's level of detail.

- **Riding the water.** The speeder floats over the height of the sea at its place and moment, from the sea the picture draws (`sea.js`: the anchor's swell trains in full, and the biggest 36 and 12 waves of the wind sea's two spectra, summed directly: about 4 µs a sample against 340 µs
  for the whole field; no chop, a few centimeters off the picture). It asks at its own clock (`env.t0 + s.t`, the mission's time at the start of the frame), so the path is the same at 30, 60 or 144 steps a second (the test). It rises and falls with the swell (its height follows the water's: correlation above 0.8), its pads press down
  less than on the ground (9 m/s2 against 34), so a big crest throws it a little into the air (`s.wAir`: 0.2 s and 3 m off a rogue crest at 120 m/s) and it lands in a splash, not a knock. Water **drag** is 7% more, the **grip** 62% of the ground's and a drift's 82%: it slides longer and carries a drift;
  no rough ground (`s.rough` is 0), and the **swell's rhythm** is kept (`s.slapT`: one for each trough crossed). Per-craft handling still applies (`HANDLING` multiplies the same numbers).
- **Spray and wake.** Cheap particles (`racesession.js sprayStep`): a rooster tail off each thruster (the player's, a thinner one off the rivals near), thrown up and back and falling to the sea, more on the boost and in a drift, a splash where a craft comes down; a wake of points
  left on the water (kept 3 s, drawn as the V of the wash and the white line down the middle, fading into the sea); white flecks streak by in place of the ground's. **Haptics**: no deck seams; a `waveSlap` on each swell that turns under the hull, harder the faster, none in the air.
- **Courses** (`watertrack.js`, seeded by the station and the seed: the same every time). A **regatta circuit** round the station (3.3 to 5.6 km, 3 laps, 480 to 640 m between gates, kept 360 m off the skirt and 75 m off the rig's columns) and a **run to the rig** (the pontoon grid by the station, out to sea and back in a long bend,
  the last gate between the rig's two northern columns: the finish is under its deck). The gates alternate a floating **ring** (15 m across, between two floats) and an **arch** on two pontoons; the **kit** (`watermesh.js`, after `assets/concepts/racing/water/water-race-kit-sheet.webp` and `gates/`) marks the line: a red **can** to port and a green **cone** to starboard every 100 m (every fifth pair a lattice **tower** with an antenna and a beacon), a small orange **lane buoy** halfway between, a white **spar**
  on the outside of a gentle bend and a big banded **turn marker** with a chevron board at a tight one, a pair of **checkpoint towers** 60 m before each gate (cyan, glowing only while that gate is the next), tall **chequered poles** at the finish, and **floating light posts**; **at night every mark glows** (the lit variants, `buoyMesh(style, lod, lit, side)`), all blink or pulse. The **ring** has collar blocks and an orange ladder each side, the **arch** a lattice on hazard-striped plinths with a truss header and a display; the **start** and **finish** arches carry a chequered banner (the start's lights, red one by one, green on go), a checkpoint arch a signal box. Far off (past 420 m) a gate, a post or the raft is its **light model** (`lod` 1: about a quarter of the polygons), a buoy past 265 m; near, a mark is 50 to 220 triangles, a gate 450, the raft 650 (`tests/water-kit.test.mjs` holds the budgets);
  **floating light posts** stand 48 m off the line every 160 m, lit for the night; the **grid** is a pontoon raft (86 x 34 m, eight numbered slots, orange guard rails, four light pylons, and on the two front ones the start lights that count with the arch's, its edge lit); the obstacles are the station's skirt and its four pads, the rig's four columns (solid: a knock) and a few sea rocks and stacks. The line keeps off them all, and the driver steers wide of a column as of a rock.
  An optional route through the moon pool or under the ring is **not** done: the pool is open to the sea only from above (no sea gate in the hull).
- **Hazards.** **Rogue swells** (`rogueParams`): a great crest (3.4 m, or 4.6 m on a storm board), steep in front and long behind, running through the course across it, one every 380 s on an ordinary sea and every 52 s on a STORM one; it is part of the water's height (so a craft rides it and is thrown off it), drawn as a model of
  its own (the crest as a foam-fronted ramp, `crestMesh`), warned of on the screen (ROGUE SWELL). The **STORM regatta** is on the board when the world's wind at the station is force 6 or more (`sea.js seaState`: the winds by latitude and the world's own strength) or on one board in four, with a dearer entry and a tougher field. The rig's columns and the rocks are knocks as on the ground.
- **The hub.** WATER SURFACE is open in the DISCIPLINES page (at ocean stations only: `hasVenue` is true for an ocean base, and ground and built races are not offered there). The board has the regatta (CIRCUIT, ROOKIE license), the run to the rig (RUN, CLUB), the storm regatta when the sea is up, and a free time trial; the hub's events page, the tracks page, the minimap (the station's skirt, its pads and the rig's columns drawn as rings) and the 3D map all take them as any track.
- **The rivals** drive the racing line over the swell: the same driver (`driver.js`), the speed plan's bends taken at 90% of the pull the pads hold on the water, and a driver of less skill eases off over the swell (a tenth of what it lacks of the expert's skill): measured by `node tools/race-gap.mjs --kinds water` against the expert reference alone: ROOKIE +11.7%, PRO +3.6%, ACE +0.8%, CHAMPION -0.5% (the ground's:
  13 to 21%, 6 to 9%, 1 to 2%); in a field of four rivals (three crafts, two courses of each shape, three seeds) at NORMAL the best is +1.5% off the expert, the mean +4.3%, one race in four won by a rival; EASY +4.5% and +9.9%, HARD +0.4% and +2.4%; no crashes, no respawns, none on the rig. **Frame times**: the race's own part (its models, spray and wakes, six craft riding the swell) is 2 to 3 ms for the view and 1 to 2 ms for the step in the software renderer; the world draw is the sea's own
  (about 80 to 100 ms in headless Chromium's software rasterizer with five rivals, where a ground race is 26: `docs/speeder/water/frame-times.txt`; the kit's lights models keep the race's own share at 2 to 3 ms. The station's level of detail (light model beyond 1.5 km instead of 6) takes about 5 to 11 % off the world draw (7 to 15 ms in the two runs taken on a loaded machine, old and new alternating at four held places of the course; `--measure` writes both lines). A cheaper far sea was tried (the 2 x 2 and 4 x 4 block thresholds of `sea-draw.js`, `FOOT_BLOCK` 0.2 and `FOOT_BLOCK4` 2): the cells shaded on their own did not change, so nothing was kept).
- **Developer way in.** `/?skipmenu=1&speeder=water&system=mw1:-1.-1.-1.0&rivals=3&effects=1&seed=x` (`water` the circuit, `water-p2p` the run to the rig, `&storm=1` the rogue swells, `&day=0&night=1` is the lamps whatever the hour; `&system=` jumps to a system with an ocean station), and `dev/speeder.html`: TRACK **WATER SURFACE circuit** or **run**, SYSTEM, STORM.

##### HARBOR RUN: a water course made of the trackside kit

The first course made from a file, not a seed: `assets/models/harbor-run/course.json` (10 km, 2 laps, 16 gates, the line, the grid) and the user's 186 trackside pieces (`assets/props/trackside`, never edited here; `assets/props/TRACKSIDE_HANDOVER.md` says what the files hold). `?speeder=water&water=harbor-run` (the dev page's Track select: WATER SURFACE: HARBOR RUN), on the race board at every ocean station (a race with a field, and a free time trial).
- **The course** (`src/flight/watertrack.js` `waterFileTrack`, `registerWaterFile`): the line resampled to `TRACK.lineStep`, the gates and the slots as the file gives them; no seeded rocks, buoys, posts or gate meshes (the pieces are all of that). `src/main.js` registers it at start from the course file (74 KB) and `data/harbor-run-pieces.json` (bounds, triangles, footprints of the 45 pieces it uses, 7.6 KB; written by `node tools/harbor-pieces.mjs`, checked by the test).
- **The pieces on the card** (GPU-first, card only: the processor path draws the old ring and arch gate meshes and nothing else of the kit): `src/flight/trackside.js` (pure: placings, which are in view at which level, the bake of a piece's file into vertices) and `src/flight/gpu-props-draw.js` (one pass of the shared GPU frame, after the models, depth tested against the frame and written to it, no readback). A piece's levels are one vertex buffer each (24 bytes a vertex: position, normal, color and alpha, part and flags); every placing of a piece at a level is one instanced draw (32 bytes an instance); clear glass (`ClearGlass`, `doubleSided`) after the solids, blended, depth not written. Materials come from `materials.json` (color, `emissive` drawn as its own color, `alpha`). Levels: 0 to 120 m, 1 to 450 m, 2 beyond at 1080p, scaled by the picture's height (60 m and 225 m at 540 high), placings dropped past 1.5 km plus 60 radii and by a frustum test on their bounding spheres, and a cap of 900,000 triangles a frame (the farthest lowered a level, then dropped). The start gantries' `light_1` to `light_5` lenses follow the countdown (red one by one, green on GO: `startLights`); the checkpoint's `arm` is in the shader (an instance's arm angle), no course places one yet. `renderer.stats.gpuProps` reports `triangles`, `draws`, `placed`, `culled`, `byLevel` each frame.
- **Solid** (`solidsOf`, `speeder.js` oriented boxes): the footprint boxes of `wall`, `gate` pieces, and the two sides of a `tube` or a ring (outside `through.halfWidth`) are obstacles; a racer that meets one is pushed out and knocked. Floats ride the swell (`sea.h` at the placing, as the buoys do); the sunk tubes, covers and rings stay put.
- **Load cost:** the 45 pieces (about 15 MB of JSON; assets/ is not in the service worker's precache list, so they are fetched when a Harbor Run race first draws on the card and kept by the worker after first use). Nothing is loaded for any other race.
- The expert driver laps it in 78.6 to 80.2 s (racer, saucer, orb), no knock: `tests/harbor-run.test.mjs`. Pictures (`node tools/harbor-shots.mjs`, a software card standing in): `docs/harbor-run/` (`start-gantry`, `ride`, `overview`).

#### Tube racing

A new race kind, **TUBE**, open as a time trial and as a race against up to seven rivals (the racing hub's TUBE card is OPEN; each land venue's board has a free **Time trial: <port> TUBE** and a **Race: the <port> TUBE**, README "Rivals in tubes" below; `dev/speeder.html` TRACK **TUBE** with RIVALS 0 for the time trial, address `/?skipmenu=1&speeder=tube&world=luna&craft=hover-racer&seed=a&day=1`, and `&rivals=7&difficulty=normal` for a race). The craft rides the inside of tubes, half-pipes and troughs on a smooth 3D line that climbs, dives, banks, loops and corkscrews: the wall it is on is "down", up the side and over the ceiling. Our own design; no other game's tracks or look. Code: `src/flight/tubetrack.js` (the line), `tubephys.js` (the craft in the tube), `tubemesh.js` (the look), `tuberace.js` (the trial and the race), `tubesession.js` (the camera, the models, the HUD's numbers; it stands where `RaceSession` stands); the rivals' `tubeline.js`, `tubedriver.js`, `tubepack.js` and `tubegauge.js` (below); `tools/tube-shots.mjs` the pictures (`docs/speeder/tube/`), `tests/tube-racing.test.mjs` and `tests/tube-gravity-lava.test.mjs` (gravity along the line, the scrape, the markers, the loaded tracks, the Lava Noodle, the skids).

**The Plunge** (`assets/models/the-plunge/`, `the-plunge-short/`, ride lines from Blender like the Lava Noodle; `src/tracks/data/the-plunge*.js`, registered in `src/main.js`): the long track takes about 160 s a lap and runs 1 lap by default (`registerTubeFile(id, J, { laps })`, `tubeFileLaps`), the short one the length-based default (2). Both are offered at Tranquility Base and at some other venues (`missions.js plungeVenue`). Tall pylons are tapered towers, `max(3.6, h / 40)` m wide at the foot and 3.6 m at the tube (`tubetrack.js footOf`, `tubemesh.js pylon`); short ones look as before. **Laps are the player's**: on the racing board's EVENTS page left and right set 1 to 10 laps for the selected circuit, starting at the track's own count; rivals, the finish, timing and the HUD follow it, and a total over other laps than the track's own is not a track record (best laps still are). **The parked grid**: before the count the grid stands parked, canopies and doors open (`RACE.park`, 3 s), then each craft's boarding plays at real time so it ends at the go (`gridLead()`, `stepBoard(untilGo)`); the racers and the clock wait. Tests: `tests/the-plunge.test.mjs`, `tests/board-long.test.mjs`; pictures `docs/the-plunge/`, `docs/racer/boarding-long-*.png`. A comparison of the cab pinned to the reference lens (`gpu-last.js CABOPT.cabPinned`, off) is in `docs/cab-lens/`.

**The Grand Circuit** (`assets/models/grand-circuit/`, a ride line from Blender like the Plunge's; `src/tracks/data/grand-circuit.js`, registered in `src/main.js`): 41.5 km a lap over rolling hills (a banked bowl, a flyover over its own way in, esses, two corkscrews, two hairpins, a ridge and a dip; tallest pylon 340 m), the length's default of 2 laps, about 7 to 8 minutes a race. Offered at Tranquility Base and at a venue in five (`missions.js grandVenue`); on the dev racer page as TUBE: GRAND CIRCUIT. Tests: `tests/grand-circuit.test.mjs`.

**The dev racer page is a sandbox**: its launches carry `?sandbox=1` (and any `?speeder=` address counts as one), and then the save is a throwaway kept in memory (`src/platform.js isSandbox`): a test race never reads or overwrites the player's own game, so it can't leave the real ship in gravitational cruise far out of the system. Settings (controls, graphics, sound) are still shared. Tests: `tests/dev-sandbox.test.mjs`.

**The track** (pure, seeded: a settlement and a seed give the same track; 7 to 11 km, 2 or 3 laps). Pieces laid end to end like a turtle's walk (straights, long sweepers that rise and fall, an S-bend, a **vertical loop** whose legs are held apart sideways, a **corkscrew** where the frame turns one full turn about the line, a **pinch** where the section narrows, hills and dives), the headings adding to one full turn and two straights lengthened by a 2x2 solve to close the loop; a seed that cannot close or runs into itself is dropped for the next. The frame on every 4 m sample (tangent T, up U, right R = T x U) is the turtle's own up made square to the tangent (so it goes upside down in the loop without a flip and closes by itself), banked toward the inside of a bend so the outside wall is the floor, and twisted in the corkscrew. Sections are a **superellipse** `|X/hw|^n + |Y/hh|^n = 1` (X to the right, Y up): standard round is hw = hh = 24 m (48 m across; the racers are 6 to 10 m wide), the pinch narrows to 16, the start is wide (hw 44, hh 24, n 2.45: 88 m across, as high as round: an oval only widens, never lower than the round tube) and blends to round over 60 m. Each piece has a **section** (a closed `tube`, a `half`-pipe: the lower 180 degrees, open above, a `trough`: about 108 degrees) opening and closing over 150 m, and a **look**. `tube.tubeAt(s)` gives the center, the frame (`tangent`, `normal` = the section's up, `binormal` = right), the section (`hw`, `hh`, `n`), the span and the curvature; `tube.surfaceAt(s, theta)` the wall point and the true inward normal (the gradient of the section's curve, not the way to the middle); theta is an angle-like parameter (0 the floor, + to the right, pi the ceiling: where the ray from the middle at that angle meets the curve). The track sits over the ground (turned and lifted to clear it by 16 m, as low as it can, 760 m from the settlement), on pylons where it is low.

**The file.** The loader takes a `track.json` (`registerTubeTrack(obj)`; the game offers `assets/racing/tube/track.json` if there is one, else the generated track; a track the game knows by name is `registerTubeFile(id, obj)` and a race spec says `file: id`, as the Lava Noodle's does, below): `points` 2 to 5 m apart round a closed loop, each `{ x, y, z (the middle of the section), up: [x, y, z] (the section's +Y, unit, square to the tangent: it carries the whole roll, and `tilt` is not read when `up` is there), section: 'tube' | 'half' | 'trough', hw, hh, n, span? (the wall's half angle, rad; from the section's name if missing) }`, and `markers`, **one format everywhere: an object `{ name: [x, y, z] }`** (the importer's, `tubeToJson`'s and the loader's; the loader reads a list of `{ name, x, y, z }` too): `start`, `check_1...`, `pickup_boost_*`, `pickup_overcharge_*`, `grid_1...grid_8`. A grid slot or a pickup may also be written `{ x, y, z, s, theta, h }` (its tube coordinates, which the importer works out: the loader takes them at their word). Axes in meters, +X fore, +Y starboard, +Z up, the origin on the ride line at the start gate. `tubeToJson(track)` writes the generator's own track in that format, points evenly round the loop (`tests/fixtures/tube-track.json` is one; the round trip is in the test).

**Grid and power-ups of a loaded track.** A file that has no `grid_*` or no `pickup_*` markers (the Blender session's lines have only the start and the checkpoints) gets the generator's own: the grid is four across 11 m apart in two staggered rows (the second 18 m behind the first, half a slot over) on the floor of the start section, the first row 22 m before the start gate; the power-ups are one every 800 m of the lap (460 m before the sparser power-ups) on the wall near the floor line (alternating sides, an overcharge every third), left out of the loops, with extra ones in a gap the loop detection leaves (a loaded track's steep stretches all read as loops). A file that has some grid slots (`grid_3` only, say) gets the rest from the generator's. `loadTubeJson` returns what it did in `fixed.placed` (how many of each the file had).

**The craft** (`tubephys.js`) in tube coordinates: s along, theta round, h off the wall, and their rates; the craft's own pads pull it to the wall it rides, so the wall is down; the world's gravity is a small bias along the wall in open sections (28%) and all of it in the air. **Speed along the tube** is the speeder's thrust against drag, so each craft keeps its top speed, boost, pull, turn, grip, drift and hover spring from `HANDLING`, **and gravity along the line, asymmetric** (below, "Drops and climbs"): a drop gives a big speed-up past the top speed, a climb only lowers the top speed a little. The drag curve is unchanged, so overspeed bleeds back toward the top on the flat in a few seconds. Nothing stalls: every craft laps the generated track and the Lava Noodle at 1.6, 9.8 and 25 m/s^2 with no fall and never under 0.65 of its top speed. The HUD shows it: the speed turns green over the top speed on a drop, and `DROP +n` (the pull of the drop, m/s^2) or `CLIMB -n` (the drag the climb adds at that speed, m/s^2) sits under it. Steering moves theta (turn rate times the wall's length per radian), grip is how fast the sideways speed follows the stick, a drift loosens it and widens the turn, and the mini-boost is the speeder's. **A bend pushes you to the outside wall**: the centrifugal pull `-v^2 k` has a part along the wall (it slides you out) and a part into it, **the press** (`c.load`, m/s^2): the pads take it. **The pads stiffen in proportion to the press** (the spring and damper harden by `TUBEP.stiff`, and the push they can give is the craft's `padLoad`, 165 m/s^2 times its `latMax` over the placeholder's, so 158 to 190), so a hard bend sinks the hover a little (the feel: a share of its travel, never to the wall) and nothing knocks. Only what is past `padLoad` (a craft too fast for the bend, or steered badly into it) bottoms the pads out on the wall: the scrape, one knock and the rumble's grind (`c.wall`) with a new knock only after the pads have been clear for half a second, or every 2.5 s of a long one. **A scrape costs speed**: the wall's friction slows the craft by `TUBEP.scrape.mu` (3) times the press past the pads' push (m/s^2) for as long as the pads are on the wall, and each knock takes `scrape.knock` (30%) times how full the scrape is of its speed, so a graze takes a little, and a grind along the wall or a hard hit takes a lot. It narrows the centered driver's lead (Lava Noodle: the centered lap went from 0.87 to 0.92-0.96 of the expert's) but does not reverse it everywhere: see the expert's line below. That is about the top tenth of the presses on a well-driven lap (the loop at full speed, the tight corkscrews); a clean lap at full throttle with no boost has 1 to 4 knocks on a generated track and up to 10 on the Lava Noodle (it had 34 to 41, and 110 to 134, with the old limit of 42 m/s^2 over the pads' push); on the inside wall of a hard bend the pads let go and you are thrown across. At an open edge, or when the pads let go, it is in the **air** (ballistic, the world's gravity, at least 4.5 m/s^2) and the wall catches it again where it meets it (a landing: a thump, a little speed lost); a fall with no wall under it (or the ground) is a fall: a moment to sink, then back at the last ring, held 3 s (the built raceway's rule).

**The look** (`tubemesh.js`): chunks of 50 m named `seg_000`..., each with three levels (`seg_000`, `_lod1`, `_lod2`: the nearest 160 m up to about 1,700 triangles, then up to 800 and 450), inside and outside as separate parts (`_out`, left out while you are in a closed tube). Three looks, each piece one: **clear glass** (a faint tint: a lattice of kind `shield`, a screen-door of dots and an 8 m panel grid that the renderer's alpha test leaves clear, drawn from both sides, so the world shows through; edge lines; thin rings), **framed glass** (rings every 12 m, eight rails, the tint, the road strip) and **opaque** (paneled walls inside and out, ring frames every 24 m), all with cyan light strips, orange and cyan chevrons along the racing line and the half-pipe's orange rim, in the spirit of the user's tube kits (`assets/concepts/racing/tube/`). Ring gates (a start and checkpoints, lit by state; the start's lights go red then green), pylons, the crystals. Same models on the CPU and the GPU paths (kind `shield` is in both).

**The camera** is locked to the racer: the camera's up is the craft's (the surface normal), eased on (0.2 s) and never more than 32 degrees behind it, so the wall or ceiling under you is the floor and the world turns round you; the right-stick look and the camera lag work as on the other tracks. **Power-ups** float on the line every 460 m (a spinning faceted crystal: orange a **boost refill**, violet an **overcharge**: 4.5 s at 1.55 times the boost's pull, a speed past the boost's top, with a wider field, streaks, blur and a heavy rumble; the HUD's speed goes violet and the bar is the seconds left), back after 12 s. Rumble (`racehaptics.js`): the wall's scrape, a power-up's snap, the overcharge's layer, landings. The minimap is the line: the 2D map projects it, the 3D map (the default for a tube) shows the loop and the hills.

**Skids.** A Blender-made craft sits on its retracting skids on the grid (drawn a clearance low along the wall's normal), lifts at GO with the skids stowing over the gear's 1.7 s, and at the finish is braked to a stop, lowers them and sets down (`TubeSession.stepSkids`, `src/vehicles/skids.js` as the ground races use it).

**Drops and climbs** (for the track designer; `TUBEP.drop`, `TUBEP.climb` in `tubephys.js`; tests: `tests/tube-drops-climbs.test.mjs`, which builds a synthetic big drop with `tests/fixtures/drop-track-fixture.mjs`). Drops are the reward and climbs are a small toll, so a track can have huge drops.
- **A drop** pulls the craft along the line with `g x steepness x 2.4` (g is the body's, at least `gMin` 4.5, so a light world has smaller drops; steepness is -tangent z, 1 for a vertical drop). A drop that goes on builds: after 1 s on a slope steeper than 0.25 the pull grows over 2 s to 4.4 times that (the short one keeps the base), and the drag over the top speed is eased by 0.6 x steepness while falling. The pull fades out toward the overspeed ceiling, which is **1.8 x top speed** (270 m/s for the racer), or **2 x top** (the hard ceiling) with the boost or the overcharge on, stacked with a drop. The speed over the top bleeds back on the flat by the existing drag curve: from 1.5 x top it is 1.3 x after a second, 1.1 x after four and within 4% of the top after eight.
- **A climb** does not decelerate the craft: it lowers its top speed (where the drag settles it) by up to **10%** on a vertical climb, eased in and out with the steepness (smoothstep of the tangent's z: a 15 degree climb costs 1.7%, 45 degrees 8%, the vertical tower 10%). Speed carried in from a drop bleeds off into the climb through the same drag. A craft at full throttle never goes under 0.9 x top on any climb (the Lava Noodle's tower takes the racer from 154 to 148 m/s), at any gravity; the climb is the same on every world. (A lap on the driver's line has dips to 0.65 x top: after a scrape, not on a climb.)
- **What a drop gives** (g 9.81, full throttle, no boost, entering at the top speed; the three crafts' tops are 154.5, 150 and 146 m/s): the synthetic drop (400 m of fall in 955 m of track at 40 degrees: a 600 m crest, a 257 m straight, a 400 m pull-out) takes the racer through 1.07 x top after 2 s on it, 1.21 after 3 and **231 m/s (1.50 x top) at the bottom after 5.1 s**; the saucer to 223 (1.49), the sphere to 209 (1.43); at 1.62 m/s^2 (the 4.5 floor) 194, 188 and 179 (1.26, 1.25, 1.22). The pull is slow over the crest and grows with the slope and with time on it, so most of the speed comes in the last two seconds: plan for a drop whose steep part (35 degrees or more) lasts 200 m or more. The Lava Noodle's biggest drop (227 m over 300 m) adds **27 m/s** to the racer, 36 to the saucer and 36 to the sphere (it was 10).
- **The bottom needs room.** The pads take a bend's press of v^2 / R, and the craft's own are 158 (racer), 178 and 190 m/s^2 at their rest, more at speed. Keep **R >= v^2 / 140** at the bottom of a drop: 150 m/s: 170 m; 190 m/s: 260 m; **230 m/s: 380 m (keep it at 400 or the pads scrape)**; 270 m/s: 530 m; 300 m/s: 650 m. At 40% under that (150 m at 230 m/s) the racer scrapes. The crest needs room the other way: a craft is pulled off the wall over a crest, the pads hold 0.8 x latMax (55 m/s^2 for the racer), so the crest radius should be at least v^2 / 50 at the speed it gets there (about 480 m at 154 m/s; the synthetic drop has 600 m). A drop's pace is set by its straight, so a track that wants the reward should give it a straight of 200 m or more at 35 degrees or steeper between the crest and the pull-out; a drop of 400 m in 600 m of track is a great speed boost but too short to take the 1.5 x.
- Pictures: `node tools/tube-shots.mjs --drop --out docs/speeder/tube` (the synthetic drop laid in the Lava Noodle's place: `docs/speeder/tube/big-drop-crest.png`, `big-drop-mid.png`, `big-drop-bottom.png`, the last with the green speed over the top).
- Tuning: all in `TUBEP` (`drop.gain`, `drop.build`, `drop.glide`, `drop.cap`, `drop.capBoost`, `climb.share`, `padSpeed`: the pads' capacity grows by 0.2 x ((v / top)^2 - 1) over the top speed). `TUBEP.slope` 0 turns drops and climbs off.

**The Lava Noodle** (`assets/models/lava-noodle/`, from the Blender session: a 10.9 km closed lap of 2,718 points 4 m apart, every section a full tube, drops of over 200 m, a loop 121 m in radius, corkscrews, the start and 17 checkpoints; `track.json` only, no mesh yet). `node tools/model-import.mjs lava-noodle` writes `src/tracks/data/lava-noodle.js` (a folder with only a `track.json` is a ride line: no chunks, no materials; the importer says so in a warning) and `main.js` loads it when the game starts and registers it by name (`registerTubeFile('lava-noodle', trackJsonOf(TRACK))`). It is **on the board as a free time trial, "Time trial: Lava Noodle"**, at every venue on a lava world (`missions.js noodleVenue`: a volcanic or hot one) and at Tranquility Base, a fixed place to find it (none of this system's venues is volcanic); `dev/speeder.html` TRACK **TUBE time trial: LAVA NOODLE** (address `/?skipmenu=1&speeder=tube&tube=lava-noodle&world=venus&craft=hover-racer&seed=a&day=1`; world `venus` is a lava world). With no mesh it is drawn by the procedural tube along its ride line (the same chunks, looks and levels of detail as the generated tracks; the importer's chunk readers, `unpackChunk` and `chunksOf` with their culling and `_out` skipping, are for a track with a `geometry.json`, which is not wired into the drawing yet). Its grid and power-ups are the generator's (above). On a **lava world** (`builttrack.js lavaWorld`) glowing lava channels lie on the ground under the high stretches of the line (`tubemesh.js lavaStrips`, the picture of the built raceway's lava, not carved terrain). A coiled track has more than a hundred chunks in view where it loops, so `POLY_BUDGET` (9,000 polygons) takes the farthest ones to a lighter level and then leaves them out. Pictures (`node tools/tube-shots.mjs --tube lava-noodle --world venus`, `docs/speeder/tube/lava-noodle/`): `grid-skids.png` and `grid-skids-model.png` (on its skids on the grid), `drop.png`, `drop-fast.png` (the bottom of the drop: 158 m/s, green, DROP) and `drop-boost.png` (216 m/s), `climb.png`, `loop.png`, `loop-top.png`, `corkscrew.png`, `minimap-3d.png` (with `minimap-3d-crop.png`) and `minimap-2d.png`; the frame times are in `frame-times.txt`.

![The Lava Noodle: the craft on its skids on the grid](docs/speeder/tube/lava-noodle/grid-skids-model.png)
![The bottom of the biggest drop](docs/speeder/tube/lava-noodle/drop-fast.png)

**Rivals in tubes** (stage 2: `src/flight/tubeline.js`, `tubedriver.js`, `tubepack.js`, `tubegauge.js`, `tuberace.js`, `tubesession.js`, `speederhud.js`; tests: `tests/tube-rivals.test.mjs`; the balance table: `node tools/tube-gap.mjs [--field]`; the pictures: `node tools/tube-race-shots.mjs`, `docs/speeder/tube/race/`).
**Tube pace, retuned** (the tube expert was too cautious: it capped the throttle at the craft's top speed and lit the boost only when the next 440 m were open, so it often lapped slower than the centered driver). Now the expert (`EXPERT_SKILL` 1.4) and every driver of skill above 0.55 carry the speed the plan allows (no throttle cap, the boost lit wherever the plan wants more speed than it has), and the racing line's sideways speed is held to what the craft's turn rate can follow at 1.6 x its top speed (a line it cannot follow is a line it is off) and sits on the floor through a loop. The expert laps faster than the centered driver on t1, t2 and the Lava Noodle in all 21 craft and track pairs, 2 to 8% quicker (`tests/tube-expert-pace.test.mjs`). Tiers alone against the expert (racer, saucer, sphere on t1 and the Noodle): ROOKIE +26 to +31%, PRO +2 to +10%, ACE -1 to +4% (before: +21 to +26%, +10 to +18%, +5 to +10%). The riskless pass stays off the ceiling of a closed tube. **Power-ups are sparser and the overcharge weaker**: a pickup every 800 m (was 460; a file's pickups are thinned to at least 600 m apart, `PICKUP_MIN`), the overcharge 3 s at a pull of 1.3 (was 4.5 s, 1.55), the catch-up grants 1.2 s/1.1, 2 s/1.2 up to 4.5 s/1.45 (was 1.5 s/1.15, 2.5 s/1.3, 7 s/1.8). In a tube a boost is at least `TUBEP.boostMin` (2.3) times the craft's thrust, which only lifts the Sphere (2.07 on the ground; the others are 2.3 to 2.65), so the seven craft lap within 2.5% of each other on t1, t2 and the Noodle with the sparser power-ups (the Sphere's short boost was hidden by the old pickups).
- **The racing line** (pure, per track and craft, cached): along s, the ideal theta and the speed the pads carry. **In a bend it rides up the outside wall**: the theta where the wall's inward normal is the bend's own pull (the wall the press `v^2 k` bears straight into: there the pads carry all of it and nothing pushes the craft along the wall), a share of the way up that grows with the pull (`LINE.ride`: from 12 to 40 m/s^2 at 1.1 times the top speed), so a gentle bend is a lean and a hard one is the side wall, to 100 degrees and never the ceiling; in a half-pipe or a trough it stays 0.34 rad inside the edge. **In a loop and on a drop or a steep climb it stays on the floor**, and so over a crest (where the pull is away from the wall). The corkscrew's twist is in the section's frame, so the rule follows it round. Smoothed (a moving average of 60 m three times, then a limit of 0.3 m sideways per m along). **Target speed** is the pad-load limit at the line's theta (`v^2 K` against `padLoadAt(v)`, the very numbers the physics scrapes by, at a share `q` of it; a crest takes `0.8` of the pads' pull), with the braking points worked back from every limit with a share of the craft's brake and the pull a drop adds against it. **Power-ups**: where one floats within 16 m sideways of the line the line has a detour to it (a 150 m bump away and back), kept as a second theta so a driver chooses by skill; one it does not want (an overcharge before a hard bend: it cannot be braked against for 4.5 s) gets a step round it.
- **The balance expert** (`tubeExpert` in `tubedriver.js`; `EXPERT_SKILL` 1.4, above the best rival's): the same driver and line, per craft (its turn, grip, top speed, brake and boost), with a nerve of 0.99 and the full brake in the plan, the boost wherever 250 m ahead is open, an overcharge only where most of the next kilometer is fast, and no slips. It is deterministic and scrapes 0 to 2 times a lap where the centered `tubeDriver` scrapes 2 to 6 (the centered one is still quicker on some craft and tracks even with scrapes costing speed, the expert's plan being the more cautious: `tests/tube-scrape.test.mjs`). `tests/craft-balance.test.mjs` uses it for the tube tracks (all seven craft within 6%); `tests/tube-expert.test.mjs`. Rivals' skills stay under 1.25 and are unchanged.
- **The driver** steers `theta` toward the line a moment ahead with the craft's real handling: it works out the sideways speed that closes the error, then the stick that makes it from the craft's own turn rate and grip and from the bend's pull along the wall (`-v^2 k . t`) and the open section's slope bias, so a hard bend is held as a straight. The throttle, the brake and the boost button go through the same `stepTube` as the player's, with the same pads: no cheating physics. **Skill tiers** (ROOKIE 0.3, PRO 0.6, ACE 0.9, the RACE DIFFICULTY shift of EASY -0.25 / NORMAL 0 / HARD +0.15, the field's skills from the fee and the venue, as race.js): reaction (0.30 to 0.06 s), lookahead, line noise (3.7 m to 0.3 m), nerve (the share of the pad load it takes a bend at: 0.5 to 0.91), the brake it trusts, how far over the plan it lets itself run, the share of its top speed it holds on the flat (0.8 to 1), boost use (a rookie boosts only on a full meter and a clear straight, an ace lights it whenever the way ahead is open and on drops), power-up seeking (the share it goes for and how far off it aims), and **slips** (a lap's roll as the ground's `slipChance`: a bend taken 1.5 times too fast, or run wide up the outside wall: a scrape, a long way up, now and then a fall; seeded by track, race, rival and lap). **Overtaking**: it sees a slower racer in its way (38 to 100 m by skill), picks the side with the room (round the wall: left, right, up it or down it, within the section's span, clear of a third racer; a craft's width and a margin that grows with skill), holds that line until clear, and goes back to its own; with no room it follows; it never turns into a racer alongside. **There is no rubber band** (`RACE.band` is 0 and 0; `tubeBand` stays at 1): a rival drives its own pace. It also **defends** a position against a faster racer close behind (once, 2 s, then a rest). Alone, against the expert (the same driver at skill 1; `tools/tube-gap.mjs`, g 3.7, power-ups on the line): the generated tube is 51.6 s for the racer, 54.1 saucer, 55.7 sphere; ROOKIE +15 to +19%, PRO +6 to +13%, ACE +1 to +6%; on the Lava Noodle (81.0, 78.7, 79.5 s) ROOKIE +15 to +18%, PRO +8 to +10%, ACE +1.3 to +1.5%; no falls at any tier in a light or heavy world, a rookie scraping 0 to 3 times a lap. Among seven rivals on NORMAL the expert wins most races.
- **Contact** (`tubepack.js`): each craft is an ellipse on the wall in (s, theta) meters (theta times the wall's length per radian there), as wide as the sum of the two craft's collision radii (`craft.radius`: the stowed ones, 3.55, 3.63 and 1.43 m, while the skids are up; the beams are 7.8, 10.2 and 5.8 m) and 1.35 times as long. The test is swept (the closest approach over the step), so a craft at 250 m/s does not pass through one at 20: a pair that crossed is put back on the side it came from, moved apart by mass, the closing speed mostly lost (0.55 each, as the ground), a `bump` event for the player (the rumble and a scrape sound). Craft in the air or fallen take no part. The race runs a slow frame as steps of at most 1/50 s (the driver's hands and the contacts are made for that), so it is the same race at 12 and 60 frames a second within a few percent.
- **The race** (`tuberace.js`, `newTubeRace(track, { rivals, difficulty, fee, venue, seed ... })`): the track's **eight grid slots** (two staggered rows of four), the player on the fourth with seven rivals; the rivals' craft a mix of the racer, the saucer and the sphere (race.js `rivalCraft`); lights, GO (all lift off their skids: `TubeSession`), gates and laps per racer, **positions** by arc length (the finish order by time, the grid by slot), a fall put back at the last ring held 3 s (a rival's **third fall puts it out: DNF**; the player is never put out by falls), a stuck rival put back, the **power-ups shared** (the first racer in reach takes one; back after 12 s), the winner's 75 s time-out for the rest. The result is the ground's (`{ place, time, bestLap, racers, practice, track }`): `finishRace` pays the purse (`prizesFor(fee)`), keeps the best time, and counts the career (1 point for a finish, 3 for a podium, 4 for a win; a time trial is a trial and earns none). **The board** has, next to the free TUBE time trials, **Race: the <port> TUBE** (2 laps of about 9 km, entry about 710 CR, 5 to 7 rivals) and, where the Lava Noodle is offered (volcanic worlds, Tranquility Base), **Race: the Lava Noodle** (2 laps of 10.9 km, about 890 CR): `variant 'tube'`, `discipline 'tube'`, license level 2, labeled TUBE RACE on the hub; the fee follows the ground model (100 CR plus 36 per km of racing, times 1.25 for the quicker field) and the prizes 6, 3 and 1.5 times it; **`RACES_OPEN` stays on**: no fee is taken and every race is open (the tests turn it off to check the fee). The `RACE DIFFICULTY` option applies.
- **Power-ups help those behind** (`POWER.catchup`, `powerStanding`, `powerGrant` in `tubephys.js`; no overcharge snowball). In a race with rivals every racer takes each pickup **for himself** (his own respawn clock on it: the player's is `p.back`, a rival's `p.backs[id]`), so the leader cannot deny the field. What it gives goes by **place and gap**: `f` = 0.65 x (seconds behind the leader / 8, capped) + 0.35 x (place - 1) / (n - 1), and the last place at least 0.9. Under 0.2 a **boost refill**; to 0.35 a **short weak overcharge** (1.5 s, pull 1.15); above, an overcharge from 2.5 s (pull 1.3) to 7 s (pull 1.8) at f = 1, shaken 10% by a draw seeded by the race, racer and pickup (the same race gives the same). An overcharge crystal gives the overcharge from f 0.35, a boost crystal only from 0.5 and at three quarters of the strength. The HUD says what it gave (BOOST REFILL: BOOST FULL, SHORT OVERCHARGE: 2 S, CATCH-UP OVERCHARGE: 6 S OF SPEED). The driver weighs the same grant: a leader does not detour for a refill, one far back goes for the overcharge more often. A **time trial** (no rivals) is as before: one shared pickup, the standard 4.5 s overcharge. `node tools/tube-power.mjs` counts the overcharges by place in seeded races of eight (10 races of 2 laps, by the place at the time of taking, places 1 to 8: the generated track before 60 19 2 1 3 7 2 5, after 0 24 37 77 92 127 134 155; the Lava Noodle before 5 13 8 8 5 7 3 9, after 0 5 22 36 50 34 35 21). Tests: `tests/tube-power-catchup.test.mjs`.
- **The picture** (`tubesession.js`): all racers are drawn with their skids (down on the grid, up at GO), thrusters and level of detail; the rivals' share of a frame is **`RACER_TRIS` 24,000 triangles** (the craft's full model is about 15,000 and its light one 3,000 to 4,600: the nearest rival at the full model while it lasts, the rest at the light one, one under 14 px long as the plain slab, a speck not at all, none past 1,100 m or behind), and what the racers cost comes off the tube's own **`POLY_BUDGET` 9,000** (an eighth of their triangles, at most a third of it), so a crowd at the camera means a lighter far tube. The HUD (`speederhud.js`): your place of eight, **the standings** (up to eight rows, OUT for a DNF), under them **the gap to the racer ahead and to the one behind** (seconds at the pace of the pair, and meters), and the **cross-section gauge**: the tube's section as a ring with you at the bottom (the camera's up is yours, so the wall under you is the floor) and the racers within 240 m round it where they are on the wall relative to you, a filled dot for one ahead along the tube, a ring for one behind, a big one for one beside you, in their own colors; where the section is open the wall is the bright arc and the opening dim: who is above and below you on the wall, which side to pass or defend. The finish card lists the standings (each time, or how far behind, or OUT). **The minimaps** (2D and 3D) draw every rival in its color at its height. The rumble has a `bump` (race haptics) and the messages say when a place is won or lost and a rival is out.
- **Developer page:** `dev/speeder.html` TRACK **TUBE** (generated) or **TUBE: LAVA NOODLE**, RIVALS to 7 (0 is the time trial), **DIFFICULTY** (also `&difficulty=easy|normal|hard` on the game's address, for the ground races too), **Driver on** drives the player with the tubes' expert.
- **Frame times** (software renderer, the page's own browser; `node tools/tube-race-shots.mjs --measure`, `docs/speeder/tube/race/frame-times.txt`, `docs/speeder/tube/race/lava-noodle/frame-times.txt`): the world's draw with eight racers over 70 s of a race is **26 ms mean** on the generated tube (21 alone) and **25 ms** on the Lava Noodle (24 alone), the tube's polygons 5,400 and 6,000 on average (7,000 at most) beside 24,000 to 26,000 racer triangles; a card is much quicker.
- **Pictures** (`docs/speeder/tube/race/`, the Lava Noodle's in `lava-noodle/`; all the AI's driving, only the places laid out): `grid.png` and `grid-overview.png` (eight on their skids), `start.png`, `bend.png` and `gauge.png` (the field before a hard bend, racers up the walls; the HUD with the ring), `gauge-zoom.png`, `overtake.png` and `overtake-hud.png` (a pass up the wall), `corkscrew.png`, `finish.png` (the standings).

![The grid: eight racers on their skids](docs/speeder/tube/race/grid-overview.png)
![A pass up the wall](docs/speeder/tube/race/overtake.png)
![The cross-section gauge in a bend](docs/speeder/tube/race/gauge.png)
![The finish standings](docs/speeder/tube/race/finish.png)

**What is rough.** No sounds of its own (stage 3); the rivals are tuned by numbers and pictures, not against a person on a controller the glass shows the world but the planet's detail through it is what the renderer draws; the 4 m samples make the loop's wall a polygon; the ring gates' lip is not collided with; the feel is tuned by numbers and pictures, not on a controller; the slope's gain is 1 (g itself): drops add 10 to 20 m/s on the Lava Noodle (`TUBEP.slope` 2 or 3 would double or triple it); frame times: `docs/speeder/tube/frame-times.txt` (the generated track) and `docs/speeder/tube/lava-noodle/frame-times.txt`.

#### The cockpit and its pilots

The hover racer has a Blender-made **cockpit** and two seated **pilots** (`assets/models/hover-racer/cockpit*.json`, `pilot-m*.json`, `pilot-f*.json`; the formats, the inputs and the pose formula are in `assets/models/COCKPIT_HANDOVER.md`).
`node tools/model-import.mjs hover-racer` packs them as `src/vehicles/data/hover-racer-cockpit.js`, `hover-racer-pilot-m.js` and `-pilot-f.js` (`importCockpit`, `importPilot`: bones parents-first, poses and
their bones, parts per bone, moving parts with point, axis, range and the keys of their input, the four screens as one uv quad each, the eye and seat markers, the pixel boards as texels, every level's polygon counted and the
SHA-1 of each export, so a test says when the modules are behind them); `src/vehicles/cockpit.js` unpacks them into the polygon records of the other crafts and poses them, `src/vehicles/screens.js` draws the screens,
`src/flight/occupants.js` hands them to the renderers beside each racer's hull. Tests: `tests/cockpit-import.test.mjs`, `cockpit-rig.test.mjs`, `cockpit-view.test.mjs`.

- **The cockpit view**: the camera button now goes chase, **cockpit**, close, hood (a craft without a cockpit skips it; the ordinary `VIEWS` order is otherwise as it was). The camera sits at the cockpit's `eye` marker (the racer's seat landmark),
  tipped down 11 degrees at rest so the dash and its screens are in the picture with the road (`EYE_PITCH`; the right stick looks on from there, as in the hood view), with a head's small lag (`camlag.js` `cockpit`: 1.75 degrees at most). The
  pilot's `head` bone is hidden in it (`hideInCockpitView`); the hull stays, without its canopy glass and its old `cockpit` part. In a tube the camera rolls with the craft's up exactly as the chase camera does (the wall under you is the floor).
  `?view=cockpit` on the developer address.
- **Levels**: the full cockpit is 20,153 triangles and each pilot about 10,400, the light levels 2,999 and 1,424, the ones for looking in 400 and 272. In the cockpit view the **graphics card draws the full model and the processor the light one**
  (a model's `lodGpu` and `lodCpu`; `speedMeshOf(m, gpu)` picks by who draws it); seen from outside, both are the level for looking in (`occupantLod`), only where the craft is at least 56 pixels long on a 320 wide picture
  (`OCCUPANT_PX`: under that the pilot is a speck behind the glass and the hull keeps its own inside), **and only for the nearest two of those rivals** (`INTERIOR_MAX` in `src/flight/occupants.js`; `interiorRacers`
  ranks the rivals by the craft's length on the picture, which the session has worked out for the level of detail already, so no distances are taken again; the tube takes them nearest first). Every other rival has the hull's own
  **opaque canopy glass** (a tinted patch lit by the star: neither raster gives glass an alpha) and no inside; the player's own craft is never counted against the two. The full cockpit's text on the dials and the buttons is its `labels` part (1,550 polygons): kept on the card, left out with
  `{ labels: false }` where it is too heavy (the first thing to skip; the processor's light level has the pixel boards instead). The tube's racer budget counts a rival's pilot and cockpit (672 triangles).
- **Parts behind opaque glass** (`SKIP_HIDDEN`: `cockpit`, `cabin`): a rival that has no cockpit drawn (past the nearest two, or under 56 pixels, or a craft with none) leaves out of its hull the old `cockpit` part (the seat, console and
  straps, 744 triangles at the full level) and the sphere's `cabin` shell (373), since the glass in front is opaque and nothing of them can be seen; `m.skip`, so the processor's raster and the card's models (`speedMeshOf`) both leave them out
  (a mesh per skip list, kept). The player's craft keeps its parts. `node tools/opponent-cockpits-times.mjs` times a whole race with a fixed step and a fixed seed, with and without the rivals' models (`docs/opponent-cockpits/`).
- **Gloss on opaque glass** (`GLASS_SPEC` in `src/flight/lighting.js`: `k` 0.42, `power` 48, `tint`, and a faint `rim`): a face of kind `glass` (the canopy, wherever it is drawn solid) gets, added to its lit color, a Blinn-Phong sun glint,
  `k * sun * sunSoft(n.L) * (n.H)^power` with H the half vector of the star and the eye (the vectors taken from the face's first point), so it peaks where the pane mirrors the star to the eye, is about half as strong 10 degrees off, and is
  feathered by `sunSoft` at the terminator (none on a face turned from the star, no edge); and a sky rim `rim * env * (1 - n.V)^3` that keeps glass on the night side reading as glass. Angles only, so it is the same at any render scale. The
  processor (`render.js` `model()`: `glassGloss`) and the card (`GLSL_GLASS`, `gpu-models-glsl.js`: `lsGlassGloss`, built from the same numbers) compute the same thing per face; other materials are byte for byte as before (`tests/glass-spec.test.mjs`).
  The models' parity (`node tools/gpu-parity.mjs models racercanopy`) has two scenes, a grid of racers and a saucer and one racer close with its pane on the mirror angle, and a card-alone check of the gloss against the processor with it off. Pictures: `docs/glass-spec/`.
- **Old parts**: wherever the new cockpit is drawn the hull leaves out its own `cockpit` part, and its `canopy_glass` (both rasters draw glass as an opaque patch, so a pilot seen "through" it needs the pane gone; the frame stays); the
  empty straps `seat_harness` are left out when somebody sits (always: the cockpit is only drawn with a pilot in it). `vehicleMesh(id, lod, tint, stowed, skip)` is the hull's mesh without parts; `m.skip` on the model.
- **Moving parts follow the racer** (`controlsOf`, `cockpitRig`): the yoke the craft's smoothed steer (25 degrees each way), the two throttles the throttle, the boost guard the boost meter (up at a quarter full, and while it burns), the
  skid lever the skids' state (`src/vehicles/skids.js`: down on the grid, up after the lights), the pedals the player's brake and the drift. A rival's follow its craft's state (no brake: they have no pedal reading).
- **The pilot's pose** (`pilotRig`, `poseWeights`): the handover's formula, `for (b = bone; b; b = parent(b)) if (pose[b]) p = turnAbout(p, { point: b.head, axis: pose[b].axis }, deg * Math.PI / 180)`, with each pose's degrees scaled by
  its input: the steer's sign picks `steer_l` or `steer_r` by its size, the brake `pedal_l`, the drift `pedal_r`, the boost button `boost` (the left thumb), the head's yaw and pitch `look_l`/`look_r`/`look_up`/`look_down` (60, 60, 24 and 30
  degrees for a full one; a rival glances 0.45 rad into a bend). The rest pose is already seated with hands on the yoke, so `center` is empty. A test checks every moving polygon of both pilots against the formula written out on its
  own, at sample inputs, to a micrometer, and that the hands move with the grips within 3 mm as the yoke turns.
- **On the card** (`src/flight/gpu-models.js`): a control or a bone is a group (`ck:<name>`, `b:<bone>`), left out of the static draw while it is off its rest angle, its posed polygons in the dynamic stream (`posedParts`); the hidden head's group is left out
  and nothing is posed in its place. **Groups**: the mask is 24 (`GROUPS`) and a pilot has 16 moving bones (a bone with a pose of its own or under one that has: the thumbs follow their hands) and the cockpit 7, each its own mesh, so the mask was
  **not extended**: the bones that never move in any pose (hips, spine, chest, the collar bones) are merged into the static draw, the importer refuses a pilot with more than 24 moving bones, and a test holds the importer's, the module's and the card's 24 the same
  and checks every level of every mesh. (The handover says 15 ever move: the right thumb has no pose of its own and rides its hand.) The screens are **live textures** in the card's atlas (`tex.live`, a `rev` that moves when they are drawn,
  sent again by `GpuModels.sendAtlas`) and a `screen` tag lights them by their own light, on both paths.
- **Screens** (`src/vehicles/screens.js`, pixel-drawn on a `PixelCtx`, a plain array of the raster's words, each about a texel to a pixel of the 320 wide picture): `screen_1` the speed, big, with a bar to the top speed (violet and pulsing in an
  overcharge, cyan in a boost) and the clock; `screen_2` the boost meter and the overcharge's seconds, the drift, the hull; `screen_3` the mini track map of the HUD (`racemap.js`) or, in a tube, its cross-section gauge; `screen_4` (the strip overhead)
  the place and the lap. Only the player's cockpit view has them live; seen from outside they are dark quads.
- **Rivals have pilots**: `pilotFor(seed, id)` picks `pilot-m` or `pilot-f` by the seed and the racer's id; the player's by `profile.racePilot` (`'pilot-m'` or `'pilot-f'`) if it has one, else by the seed.
- Pictures (`node tools/cockpit-shots.mjs`; `docs/speeder/cockpit/`): `cockpit-ground.png` (the card), `cockpit-ground-cpu.png` (the processor's light level), `cockpit-tube-wall.png`, `yoke-turned.png`, `screens.png`, `racer-outside.png`,
  `pilot-m.png`, `pilot-f.png`, `sprites-walking.png`, `after-the-line.png`.

![The cockpit view in a ground race](docs/speeder/cockpit/cockpit-ground.png)
![The cockpit view in a tube, on the wall](docs/speeder/cockpit/cockpit-tube-wall.png)
![The yoke turned, the pilot's hands with it](docs/speeder/cockpit/yoke-turned.png)
![The screens close up](docs/speeder/cockpit/screens.png)
![A racer seen from outside, the pilot in the canopy](docs/speeder/cockpit/racer-outside.png)

**The orb's cockpit** (`assets/models/hover-sphere/`, `ORB_HANDOVER.md`; `node tools/model-import.mjs hover-sphere`): a second craft with its own cockpit, pilots, levels, poses and moves. `src/vehicles/cockpit.js`, `src/flight/occupants.js` and
`src/vehicles/screens.js` take the craft's id (the racer's by default, unchanged): `cockpitOf(craft)`, `pilotsOf(craft)`, `cockpitMesh(lod, { craft, tint, level })`, `pilotMesh(who, lod, craft)`, `cockpitRig(ctl, craft, ext)`, `pilotRig(who, w, view, craft, chair)`, `newScreens(craft)`.
The hull skips what its cockpit `replaces` and the canopy glass (`skipGlassOf(craft)`: the orb's `cockpit`, `cabin`, `canopy_glass`); a far rival without an inside still leaves out `SKIP_HIDDEN`, unless it is parked with its doors open. The importer carries the extras (`panes`, `throttle`, `floats`, `options.level`, material `player` and `lit`, `morePoses`, `ship.sideJets`, `boarding.json`).
- **Moves**: the sticks steer (`stick_l`, `stick_r`), lean ahead 4 degrees with the throttle first (`morePoses.throttle` for the hands), `pedal_l` brakes, `pedal_r` drifts, `skid_lever` follows the skids. A part's turns are a chain of steps (`xs`: the part's own, then its parent's), posed by the rig; the card keeps each chain's parts in one group (19 for the cockpit, 23 for the hull of 24).
- **Floats** (`src/vehicles/floats.js`): the mug on its fork, ring and plate, the coffee in it (two springs: the mug's after the felt up, the coffee's after the mug's), the level (true gravity), the compass (the star is north) and the garden's ball (the up eased, each frame the shortest turn from the last up to the new one: it never flips); the handover's formulas, gravity's up and the acceleration from the craft's physics (`cabinOf` in the race sessions).
- **Player color**: a tint colors the materials marked `player`: `paint` (orange) and `light` (`accent_light`, a shade brighter); none picked: as modeled. `options.level`: `occ.level = 'ship'` puts the little ship in the level's ring (off by default; no menu row yet).
- **Boarding** (`src/vehicles/boarding.js`): each racer's skids state has `u`, the second of the launch (the doors, wing tips, locks, ladders, chair and eject handle: smoothstep, the `rules` checked by `boardRules`). Parked is open (u = 0); it runs forward from the first moment (2.2 times real time, so that the 8.5 s before the lift fit the grid's 4.2 s countdown), the lift and the skids being the game's own, and backward once a finished racer has set down on its skids. The pilot turns with the chair; the engines glow follows the sequence.
- **Side jets**: four small fixed jets on the diagonal pairs (steer right fires front-left and rear-right); the throat is dark until it fires, then pale (`side_glow`'s `lit`), with a short pale puff. More poses: `throttle`, `skids` (while the lever moves), `eject`, `eject_pull` (the game has no ejecting: posable only).
- Pictures (`node tools/orb-shots.mjs`; `docs/orb/`): `orb-outside.png`, `orb-cockpit.png`, `orb-parked-open.png`, `orb-boarding-n.png`, `orb-sidejet.png`.

![The orb from outside](docs/orb/orb-outside.png)
![The orb's cockpit view](docs/orb/orb-cockpit.png)
![Parked, doors open](docs/orb/orb-parked-open.png)
![A side jet firing](docs/orb/orb-sidejet.png)

**The saucer's cockpit** (`assets/models/hover-saucer/`, `SAUCER_HANDOVER.md`; `node tools/model-import.mjs hover-saucer`): the third craft with a cockpit and two pilots, in `KITS` beside the racer's and the orb's (those unchanged). The hull has side thrusters and an opening canopy; the cockpit is 22,734 triangles (22,546 seated), 3,200 light, 400 from outside; the pilots 10,350 and 10,399, 1,424, 272; its screens have their own shapes (`SCREEN_SIZES`). The craft without a cockpit is now only the `placeholder`.
- **Moves**: the wheel steers 36 degrees each way, `hand_brake` and `pedal_r` follow the drift, `pedal_l` the brake, `skid_lever` the skids (the pilot's `skids` pose while it moves; `eject` stays posable only). The cockpit's 10 moving groups (and the pilots' 21 bones, each its own mesh) are within the card's 24.
- **Canopy** (`boarding.json`): `canopy_lift` (0.16 m up), then its child `canopy_tip` (52 degrees ahead); the hull's `canopy_glass` and `canopy_frame` and the cockpit's rear mount, rear screen, rams and dice go with it, run by the orb's boarding clock (`stepBoard`: parked is open, `u` 0; the launch tips it down first, then lowers it; `boardRules` holds "the canopy tips only once it has come all the way up"). Side jets as the orb's (`sideJets`, diagonal pairs).
- **Spins, swings, holds** (`src/vehicles/motion.js`, stepped once a clock reading by `occupants.js`; the importer carries them): the drive ring (`spins`) turns at `idle` (60 degrees a second), up to `full` (540) with the throttle, `boost` (900) while boosting, eased; **it has nine vanes, so no step of a frame may be 20 degrees or more** (it would seem to turn backward, 1,200 a second at 60 frames): the rate is held to 1,190 and each step to 0.49 of the gap between vanes (19.6 degrees), at any frame rate. The dice (`swings`) hang along the felt pull (`feltUp`, via `cabinOf`) on a spring [90, 5], held within 25 degrees of straight down, and go up with the canopy (only in the cockpit view and the close pictures; seen from outside they hang as modeled). The pilot's right hand (`holds.hand_brake`) leaves the wheel while drifting: 0.15 s from the steering pose to `up`, then 0.15 s to `pulled` together with the lever (the lever's angle is the hand's, not the craft's drift), and back the same way, blended as quaternions (`holdTurns`, `qSlerp`), in the place of the bones' `steer_l`/`steer_r` turns.
- Tests: `tests/saucer-cockpit.test.mjs`. The tests that used the saucer as the craft *without* a cockpit (`cockpit-view`, `opponent-cockpits`, `orb-cockpit`) use the placeholder. Pictures (`node tools/saucer-shots.mjs`, on the card; `docs/saucer/`): `saucer-outside.png`, `saucer-canopy-open.png`, `saucer-canopy-open-inside.png`, `saucer-canopy-n.png`, `saucer-cockpit.png`, `saucer-cockpit-throttle.png`, `saucer-drift.png`, `saucer-sidejet.png`.

![The saucer from outside](docs/saucer/saucer-outside.png)
![Parked, the canopy lifted and tipped](docs/saucer/saucer-canopy-open.png)
![The saucer's cockpit view](docs/saucer/saucer-cockpit.png)
![Drifting: the right hand on the hand brake](docs/saucer/saucer-drift.png)
![A side jet firing](docs/saucer/saucer-sidejet.png)

**Pilots on foot** (`assets/sprites/pilot-m/`, `pilot-f/`: `space-wanderer-sprite-char` v1 sets with idle, walk, run and talk, 8 yaws, the five height bands, 48 pixels a meter; drawn through `src/render/spritechar.js`):
`src/walk/pilots.js` makes the racing venue's people from them: racers in the bar and the lounge, a pit crew by the pad gate and in the hall, and two of the walkers on their loops pit crew (one hurrying, at a run: `q.runs`, the walk's `alienCard`
picks `run` for it), at a station's concourse (`concourse.js`) and at the ocean station's moon pool (`moonpool.js`), seeded by the venue. They are people like the others (a name matching the figure, a line or two, the walk's own `person` and
`look` until the sheets have loaded). **Talk**: speaking to one (the pilot's TALK action) sets `q.talk`, and the walk draws a talking one from the `talk` sheet for the six seconds, turned to you. **The player**: on foot you are the camera (the walk is
first person, there is no figure of you), so there is no player look to offer a pilot set for; `profile.racePilot` chooses the pilot seated in *your* racer instead, and a pilot choice on the hub's garage page would set it (not built).
Tests: `tests/pilot-sprites.test.mjs`. ![The pit crew on the quay](docs/speeder/cockpit/sprites-walking.png)

#### After the line: the autopilot

When the player crosses the finish line his speeder is handed to the AI (`AFTER` in `src/flight/race.js`; `afterInput`, `handOver`; the tube race's is `afterDrive` in `tuberace.js`, `tests/after-finish.test.mjs`): a ground circuit's is the rivals' driver
(`driver.js`) at a skill of 0.78 and 82% of the pace the plan holds (a built raceway at the plan's, a jump needs its speed; the boost where it pays), a tube race's the tube driver (`tubedriver.js`, the racing line, the other racers kept clear
of) at 82% of the craft's top speed with no boost. It goes on round the lap among the rivals still running while the results card (with the line **AUTOPILOT: STEER OR THROTTLE TO TAKE OVER**), the menus and the pause are over the live race; a fall or a hard crash puts it
back at the last gate without a hold, and the skids stay stowed (it flies on). **Taking it back**: after a grace of 1.5 s, and once he has let go of the controls (holding the throttle across the line is not a take-back), any steering, throttle, brake, boost or drift
beyond a light touch (`takesOver`) is his again, for good (the event `takeback`; the HUD's `auto` says `ai` or `player`). A run (point to point) has no more road: the autopilot brakes it to a stop at the line. What is recorded is never touched: his time, place, splits,
the result and the purse are set at the line (`tests` hold them equal over a minute of the autopilot). `race.afterAI = false` is the old way (braked at the line; a DNF at the winner's time-out never gets the autopilot); `race.auto` (the developer's driver)
never gives the controls back. Leaving the race is as it was (the boost button or Enter on the card, Esc and Q).
![The autopilot driving behind the results card](docs/speeder/cockpit/after-the-line.png)


### Racing hub

**Testing switch:** `RACES_OPEN` in `src/flight/racecareer.js` is on, so every race is open whatever the license and no entry fee is taken (prizes still follow each event's own fee). Set it to `false` to bring the license ladder and fees back.

The racing interface of a settlement's station menu: events, tracks, a garage with turning crafts, your career and license, and the race kinds still to come (TUBE is open as a time trial and a race now: README "Tube racing", "Rivals in tubes"), in a look of its own (race red and white on asphalt black, a checkered strip under a slanted header, slanted tabs, yellow for what is picked; the menus' green terminal is for everything else). Code: `src/flight/racinghub.js` (the model and the keys, pure), `racinghubdraw.js` (the look), `src/ui/pilot-racinghub.js` (the pilot's side), `racecareer.js` (the record in the save, the license), `trackshape.js` (a track boiled down to a shape), and the RACING row of `dockmenu.js`. Tests: `tests/racing-hub.test.mjs`.

**Getting in.** Land on the pad of a settlement with a speeder venue (the same ones whose boards have races). The docked menu has a **RACING** row between PORT SERVICES and LAUNCH, with your license at its right; Enter (A) opens the hub, which fills the screen. Esc or B (or its BACK button) goes back to the station menu. Where there is no venue the row is not there and the menu is as it was. Stations will offer it when orbital racing exists. For a quick look without flying: `?racinghub=1` on the game's address puts the ship on the first venue's pad with the hub open (`&page=events|tracks|garage|career|disciplines`, `&world=<a body id>`, `&built=1` for a settlement with a built raceway; `?racinghub=menu` leaves the docked menu up with the RACING row), and `dev/speeder.html` has an "Open hub" button for the same.

**Controls.** LB/RB (Q/E, or the Left and Right arrows) turn the pages, the D-pad or stick (W/S, Up/Down, the wheel) picks in a list, A (Enter) does the pick, B (Esc, Backspace) goes back. Held directions repeat as in the other menus. The mouse hovers rows (the hovered row is the pick), tabs and buttons light, a click on a tab turns to it, a click on the picked row does what Enter does, and a click is heard as in the other menus. The pointer is the menus' morphing one: a ring that closes into corner brackets round the words of what it is over.

**Pages.**
- **EVENTS**: the races the board offers here (a circuit, a run, the free time trial, a built raceway where there is one) with kind, track name, entry fee (or FREE, or the license it needs in red), the prizes for first, second and third, your best total and lap on the track, your best place, the difficulty, and when it closes; on the right the track turning in 3D (the same ribbon and projection as the race's 3D minimap, `racemap3d.js project3`), with its length, laps, height range and hazard (lava or chasm) under it. Enter opens the **craft choice** (the four crafts on a turntable with their five bars and a line on each, your last pick lit), then Enter again takes the grid: the same entry the board makes (the fee paid, the hired speeder on the grid). The time trial is an event like the others (free, your best is kept). A locked event says what it needs.
- **TRACKS**: every track known: this venue's (HERE), and the ones you raced at other venues (AWAY), each with its map (turning), a height profile with the hazard's stretch marked, best total, best lap, medals (gold, silver, bronze for first, second and third on it), the splits of the best run by gate, and the venue. A track raced elsewhere is drawn from the shape kept in the save (about 50 points). Enter on a track here goes to its event.
- **GARAGE**: the crafts on a turntable (the game's own software rasterizer, `preview.js previewShip`, the model unchanged), SPEED / ACCEL / HANDLING / BOOST / WEIGHT as bars with their numbers, the top speed and the boosted one, a line of description, and which one is for the next race (Enter picks it: `profile.raceCraft`, the same field the board's craft choice sets). Hiring costs nothing beyond the entry (shown as "HIRE INCLUDED IN ENTRY"; a craft with a `hire` cost shows it). A greyed row, YOUR OWN SPEEDER, holds the place of the ship-carried speeders still to come.
- **CAREER**: races entered, finished, won, podiums, did-not-finish, time trials, prize money, entry fees, distance raced to the line, the best placing in each kind (circuit, run, built) with its track, the crafts you raced in, and the **license**.
- **DISCIPLINES**: the race kinds as cards with open or coming-soon on each: GROUND, BUILT RACEWAY and WATER SURFACE (at ocean stations: see Speeders and racing) are open; GAS GIANT CLOUD RACING, UNDERWATER, ORBITAL / SPACE (from orbiting stations) and TUBE are coming, drawn with hazard stripes and a lock, and say that the assets are being made.

**The license** (kept simple). Points come from the paid races you finish: 1 for a finish, 3 for a podium, 4 for a win (time trials and did-not-finish give none). ROOKIE (0) races circuits and time trials, CLUB (3 points) adds point-to-point runs, PRO (10) adds built raceways, ELITE (24) is held for the coming disciplines. An event above your license is greyed in the hub and refused at the board's door too (`accept` in the pilot asks `licenseWhy`: "Needs a CLUB racing license"), so the two entries are the same rule. A career that had best times before the license (see below) starts with one point for each track it has a time on.

**Data, and the board.** The best times are where they always were (`profile.raceBest[trackId] = { total, splits, lap, name }`, written by `race.js recordBest`, nothing that reads them changes). Beside them `profile.racing` (`racecareer.js`) keeps the counts above, the license points, the best placing per kind, the races per craft, and a record per track: `{ id, name, kind, discipline, venue, length, laps, hazard, runs, wins, podiums, medals, bestPlace, shape }`. It is saved with the rest of the career (the profile is one record, so it is in the game's export too) and counted when a race ends (`racemission.js finishRace` and `abandonRace` call `noteRace` and `noteAbandon`). **Migration:** a career with `raceBest` and no `racing` is migrated when it loads (`loadProfile`): each best time becomes a track record (its kind and discipline from the id's prefix, its name from the time) and one finished race, and its license points are those finishes; running it again changes nothing, and a best time written later by code that does not know the record gets a record on the next look without being counted twice. A new career has no `racing` until it first races or opens the hub. **The board's own entry (PORT SERVICES, MISSIONS) is kept**: it is the same mission and the same `accept`, with the same fee, license and result, so the hub is a front for it rather than a second way: the hub shows more (maps, records, crafts), the board stays the quick way, and a race entered from either is counted the same.

**Disciplines in the data.** Every event and every track record has a `discipline` field (`ground` now for circuits, runs and trials, `built` for built raceways, `water` for the sea's; `racecareer.js DISCIPLINE_OF` and a mission's own `discipline` if it has one), and the license level an event asks for is its `license` or by kind (`LEVEL_OF`). The coming kinds are in `racinghub.js DISCIPLINES` with their blurbs; when one is made its events carry `discipline: 'cloud'` (and so on), its track needs a `shape` (or the live track `shapeOf` reads), and its row there turns from COMING to OPEN, with no change to the pages. **Difficulty:** an event's label is its mission's `difficulty` or `tier` if the board gives one (a word, a number shown as TIER n, or `{ label }`), and `--` if it gives none (the AI's difficulty option is being tuned elsewhere).

**Pictures** (`node tools/racinghub-shots.mjs`, 3x, in `docs/racing-hub/`): `entry-station-menu.png` (the docked menu with its RACING row), `events.png`, `events-built.png`, `craft-choice.png`, `tracks.png`, `tracks-built.png`, `tracks-away.png`, `garage.png`, `garage-sphere.png`, `career.png`, `disciplines.png`, `disciplines-coming.png`.

![The docked menu with the RACING row](docs/racing-hub/entry-station-menu.png)
![The events page](docs/racing-hub/events.png)
![The craft choice](docs/racing-hub/craft-choice.png)

**What is rough.** The turntable and the tracks' maps are drawn per frame in software (cheap, but the first time a built raceway's map is asked for takes a third of a second to lay out, so its map says SURVEYING for a few frames); medals count a podium on a track, not a time; the license points are a first guess at the pace; no one but you is on a leaderboard; the hub has no wagers and no hire costs yet.

## Plate-driven terrain (generated worlds)

Generated rocky, metal, icy and living worlds of 1500 km radius or more (authored worlds, worlds with a `look` and small moons keep their own generators) get plates: `src/flight/terrain.js` seeds 5 to 28 plates per world (a weighted Voronoi: some seeds clumped, some even, a few big plates and many small), each continental or oceanic and turning about a pole of its own, and works the boundaries out from their relative motion. Continent against continent folds a range (a worn belt, not a collision, between two plates of one continent), ocean under continent gives a coastal range and a trench, ocean against ocean an island arc, plates drawing apart a broad rift or a mid-ocean ridge, plates sliding a fault. The fields are cached once per world on a padded cube map (bicubic, the two faces' grids cross-faded over the last 7% before an edge, so there is no seam), and `relief()` adds ridged, eroded-looking detail on top, so the ground is continuous across boundaries and costs what it did (4 to 6 microseconds a call). Seas lie where the plates' own ground is below sea level, so coasts are tectonic.

**Continents** (round 3). The plates are grouped into continents before the heights are worked out: one to three big ones (a supercontinent in about one world of five) and several medium and small ones, each grown from a big plate over its neighbors and kept off the others (so continents are separated by ocean plates), then the rest scattered as micro-continents; the land is about four fifths of the continental crust (24 to 42% of the sphere, 28 to 40% on average over seeds), the sea level set to that share. Shelves lie off the coasts (the first part of the sea floor slopes at under half the rate of the rest), island chains trail along hotspot tracks and loose volcanic islands stand in the ocean, and inland there are plateaus, eroded fossil belts and low basins. The tallest ground is eased (median land height about 0.15 of the relief, the highest peaks few).

**Rivers and lakes** (living worlds). On the first height asked for, `buildRivers` reads the ground on a 384 x 192 map, floods its depressions from the sea (a priority flood, so every land cell drains to the sea through a downhill-or-spill path), gathers the flow (weighted by a rough rain: wet tropics and mid-latitudes, dry subtropics), draws the big flows as bent lines into a 1024 x 512 raster and blurs a valley and the lakes' basins from it. `terrainUnit` carves the valley (at most 0.034 of the relief and never below 60% of the bed's own height, so a river bed stays above the sea) and lowers a lake's basin below the sea level (so a lake is water to `wetAt`, to the landing checks and to the map alike); both are bilinear reads, continuous, two raster lookups a call. The map paints rivers where the raster says so; the near ground's river flag reads the same raster (`riverShare`), wobbled at its own scale so banks wind. Cost, once per living world and lazy: about 330 ms for the drainage (the same walk the map's climate makes anyway). Lakes are closed basins cut below the sea level (the game has one flat sea), the biggest nine, away from the coast and the poles.

**Climate** (`celestial.js`). A living world's mean temperature comes from its star (`meanTempC`: 15 deg C at 288 K, half a degree per kelvin, between -20 and 36) and the ground's temperature falls with latitude as `tempAtLat` (flat in the tropics, steep toward the poles: -29 at the poles for 15 deg C), less 5.2 deg C per km of height, with a slow wobble so no edge is a straight latitude. The ice (the white of the biome table, below -15 deg C) therefore starts near 70 degrees on a temperate world, at 50 or less on a cold one, and nowhere at sea level on a hot one; sea ice only where the sea itself is below about -7 deg C (the poles); snow on high ground is separate (`snowOver`: by the temperature at the ground's own height, less on dry or steep ground). The rain map is smoothed over the land. The near ground (`groundBiome(tex, lat, lon, hKm)`) reads the rain bilinearly over the land's texels and the temperature from the latitude itself and the real height, so colors blend and the snow line follows the relief (the old read took the nearest texel of a 384 x 192 map). Barren worlds get highlands and dark basins with a little relief shading baked into the map.

`node tools/world-maps.mjs [--legacy]` renders the before and after maps of five worlds in `docs/worlds/`; `node tools/world-maps.mjs --sheet` renders the seeds found by scanning the systems (`tools/world-scan.mjs`: 8 living, 4 rocky, 2 icy, 2 hot) to `docs/worlds/seeds/` and a contact sheet (`docs/worlds/contact-sheet.png`, with `seeds.json`); `node tools/orbit-shots.mjs` photographs worlds as balls from a few thousand km out, from about half a radius and from 200 km in the real game (`docs/worlds/orbit/`, `--clear` leaves the cloud layer off the map). Checks: `tests/terrain-plates.test.mjs` and `tests/terrain-variety.test.mjs` (the land share and the continents' count and sizes over 14 seeds, the ice line by temperature on the model and on the painted map, rivers dry, continuous and carved without steps, no seam at a face change or the poles, bounds).

**From orbit, crisp** (world-prep round; card only). A world's ball used to read the 384 x 192 map texel by texel, so from a few thousand km down to the ground handoff a coast, a lake or a river was a stair of 100 km blocks. A plate world now also gets a **fine map** (`celestial.js` `plateHiGen`: 1024 x 512 RGBA8, 2 MB; the color in RGB and the ground's height in alpha as a code, 128 the sea's level, 1000 to the relief unit). The ocean pass (`gpu-ocean-glsl.js` `hiWorld`) reads it with the card's own filtering (linear, mipmapped, `textureLod`, wrapping round the world) and draws the **shore as the contour of the filtered height** at the sea's level, anti-aliased by the height's own slope over a pixel, so it is a sharp, smooth edge at any zoom; near the shore it adds the ground's own fine terms (the same three noises as `terrain.js` `shape`, as many octaves as a pixel can show, with the same seed), so the coast falls where `relief()` puts it and the handoff to the near ground (`gpu-ground*`, under min(300 km, 8% of the radius)) does not move it; the water's depth near the shore comes from the same heights (a shoal where the map says shallow). The land color under the sea is the shore's land color run out under the water, so the filter doesn't bleed blue over the beach. A barren world's fine map (color only, with the relief shading and craters baked at the fine scale) is read by the worlds' pass (`gpu-worlds-glsl.js`, flag `HI` = 64, one world of a run). The ball, its clouds, the city-lights texel and the air still use the 384 map's own coordinates (`fu`, `fv`), so they line up with it exactly. Memory: a plate world's maps are about 0.45 MB (base map, clouds, sea mask) + 2.1 MB (fine map) on the processor (`tools/prep-measure.mjs`: 2.35 MB) and about 0.9 MB + 2.8 MB on the card (face, aux, depth; the fine map with its mips): about 6.3 MB a world in all against a limit of 16; a world's fine map is let go of 100 radii out, and the card keeps three worlds' maps in the ocean pass (each with its fine map) and two fine maps in the worlds' pass. Pictures: `docs/worlds/orbit/` (`<name>-<far|mid|near>.png` now, `-before.png` the same worlds on the card before this round; `earth-a-*`, `earth-b-*` and `rocky-*` `-before` are the older shots on the processor); the tool now asks for the card (`renderer=gpu`, `--software` for the processor, `--time` prints the ball pass's milliseconds a frame).

**No arrival hitch** (`src/flight/world-prep.js`). The first look at a living world used to cost, on the main thread, about 45 ms (plates), 400 ms (the first height: the cube map's faces and the whole drainage) and 300 ms (the texture), 760 ms if they fell in one frame, just as the player arrived. Each is now a **job in slices** (generators in `terrain.js`: `terrainJob`, `facesGen`, `startRivers`/`stepRivers`; `celestial.js`: `textureJob`, `hiTextureJob`) that yields every fraction of a millisecond, and `prepTick(scene, camera, dt, { targetId })` (called from `pilot.js` `step` and the free camera) runs the nearest world's job (the target first) for 1.5 ms a frame (twice that within 6 radii, 3 ms for the fine map) from 2500 radii out (the fine map from 14, or 200 for the target); no Web Worker, since the project has none and the slices are short. Until a map is ready `bodyTexture` hands the renderer a coarse stand-in (64 x 32 from the plates without rivers, bilinear to 384 x 192, about 12 ms) and queues the real one (`setLazyTextures`, which the game turns on; Node and the tests build whole as ever). The drainage's carving **fades in** over 2.5 s when it lands (`rivK`: the ground's own heights, `terrainUnit(..., true)`, carry it; the map-scale heights the sea, texture and `wetAt` use never fade), and a player **low** over a world (inside 1.6 radii) gets whatever is unfinished made whole at once (`settleWorld`), after which nothing under them changes. `node tools/prep-measure.mjs` measures it (before, whole: worst frame 403 ms, 743 ms with all three; after, an approach from 2500 radii in at 60 frames a second: worst frame 5.7 ms, 99th percentile 3.3 ms, mean 0.4 ms; the sliced results equal the whole builds', hash for hash). Tests: `tests/world-prep.test.mjs`, `tests/world-hi-texture.test.mjs`.

**The near ground, crisp** (near-ground round; card only: `gpu-ground.js` `crispVerts`/`ringOf`, `gpu-ground-glsl.js` `crispTint`, `gpu-ground-draw.js` `mapsFor`). Below the handoff (min(300 km, 8% of the radius)) the ground showed blocky diamonds of color and light: each triangle was one flat albedo (the 384 x 192 map's texel, a hundred km wide, varied by noise at the vertices), one flat light, and a grain laid cell by cell, turned and shifted per cell (so cell-sized tiles on top). The card now has a **crisp look** (the default where the card draws the ground; `?nearlook=0` gives the old per-triangle one back for the pictures' "before", and the processor's `ground()` and the parity scenes are untouched): the vertices carry what is true of them (height in meters, the drainage's river share, a smooth normal from the mesh as drawn) in five more texels of the static table (`STAT_TEXELS` 8 -> 12), and everything else is worked **per pixel**:
- the **normal** is the vertices' interpolated, so the star's terminator (`sunSoft`), the lamps' pools and the haze toward the star are the processor's formulas on a smooth surface, not on a triangle's face; no diamonds in the lighting;
- the **color** is the world's own map read per pixel (the 1024 x 512 fine map where the world has one, else the 384 map; linear, mipmapped by the pixel's footprint): the same source the ball is drawn from, so the handoff does not change hue or coast. The ground keeps its own terms over it, from the real height and slope: bare rock on steep ground (the pixel's normal, not the triangle's), a thin beach and wet sand near the sea's level (living worlds, not under snow), a river where the drainage's share, wobbled per pixel, passes half;
- **detail** at every scale from 16 m to 16 km (value noise on the world's own meters, an octave only where a pixel can show it: its fade is zero below ~2 pixels, so it neither shimmers nor costs when far), and the **grain** (the same two grain textures) read by the world's meters on the ring's cube face, two texel sizes crossfaded, so it runs on unbroken across cells and rings. The lattice is exact in float32 at any size of world: each ring hands its middle's 1024 m cell (mod 4096) and the offset in it, worked in float64 (`ringOf`);
- the **coast**: a plate world's sea vertex beside land is sunk to the sea's real floor (`world3d.js seaBedAt`, `rawRelief`: visual only, `relief()` stays the collision's truth) instead of a uniform sink, so across a cell the shore is the contour of the terrain's own height, a sharp edge with sea-floor shoaling for the sea pass. It is still a mesh edge: the ring's cell (4 km at the handoff, 4 m at the surface) is the coast's resolution, where the ball's contour is per pixel.
Rocks, plants, cities and the lamps' pools run on top as before (the fx variant keeps the clouds' shadows, now per pixel). Costs: the static table is 12 texels (6.3 MB over the 64 layers, +2.1 MB), the ground keeps its own copy of the world's maps (0.4 MB + 2.8 MB with the fine map, one world at a time, let go when the ground changes world); readbacks added: none; the frame's ground pass in SwiftShader (a CPU standing in for a card, so relative): earth-like worlds within noise (+1 to +3 ms of 41 to 58), a rocky world with the ground filling the picture +3 ms of 12.5 (+25%). Pictures: `docs/worlds/near/` (`<earth1|earth2|rocky1>-<a300|b100|c20|d2|e0|hoAbove|hoBelow>-<old|new>.png`: 296, 100, 20 and 2 km, 30 m, and the handoff pair at 312 km (the ball) and 288 km (the mesh); `node tools/near-shots.mjs [--look old|new] [--time]`, the eye over a coast of the sunlit side). Tests: `tests/near-ground-crisp.test.mjs`.

**The handoff, matched** (card only: `src/flight/aerial-glsl.js`, `gpu-ground-glsl.js` `crispTint`, `gpu-ocean-glsl.js`, `gpu-ground.js` `AER0..3`; `?nearair=0` gives the mesh's old haze and light back). The ball at 312 km and the mesh at 288 km did not agree: over land the ball gave (80,92,108) and the mesh (64,65,61), darker, more contrasty and with none of the ball's blue. The causes, each found by taking the pair apart (`tools/near-handoff.mjs`): **(1)** the ball is seen through 300 km of air (`hazeOver`: the sea pass's haze, sky color and strength of the world's own air) and the mesh used the processor's distance haze (nothing at that range); **(2)** the ball's limb brightening and air's rim (`planetColor`, `worldColor`) have no twin on the mesh; **(3)** the mesh took its light by a different terminator (`(1.2 lam - 0.09) / 1.05`) and a floor of 0.06 against the ball's 0.03, from the relief's own normals, where the ball shades by the sphere's; **(4)** the grain textures' mean is 0.9 of 128 on a living world, so a grain laid over the albedo darkened the ground by a tenth (and a texel wider than a few hundred meters is pixel noise, not a surface); **(5)** the grain was multiplied after the haze, so it kept its whole contrast under a veil. Now, with the ball's look (view flag bit 8, the default beside the crisp look):
- **one aerial perspective** (`aerial-glsl.js`, one chunk of GLSL that the ball's program, the near sea's and the mesh's all include; the JS twin in the same file is what `tests/near-aerial.test.mjs` checks): the haze's color is `hazeSky` (the sky's horizon that way by the star's height), its share `1 - exp(-tau)`, and the mesh's `tau` is `hazeTo`: from high up exactly the ball's column, `beta * HZ / mu`; lower, only the air between the eye and the ground (`exp(-z/HZ)` of the two heights), so it fades by itself as you come down (a tenth at 3 km, nothing a hundred meters up), and along the ground it is the flat path `beta * distance`. The ball treats the ground as at the sea's level; so does the mesh from a dozen to a few dozen km over the point (`hazeFloor`), and below that the land's own height counts (mountains rise out of the haze). A world whose ball has no haze of its own (no seas) gets none on the mesh either, its distance haze as before (a rocky world gets almost none);
- the **limb and the rim** are the ball's, by the same share of the air under the eye;
- the **light** is the ball's (floor 0.03, `sunSoft(lam)` on the sphere's normal); the relief's own normal comes in as the eye comes down (all of it by half the handoff's height), and with it the bare rock on slopes;
- the **grain** keeps the ground's mean (`grainMean`) and its contrast goes as its texel grows (full below 64 m, none by 2 km), and the haze is laid over the finished pixel (grain, water, rock), as it is in air: it takes contrast away, it does not carry it.
Measured over land and over sea in the same pictures (mean RGB at the ball's 305 km against the mesh's 295 km, the two eroded masks from the game's own `wetAt`; the 320 and 280 km pictures are the same to within a level or two), by day / low sun / dusk, before -> after: earth1 land (-16,-22,-36) -> (-3,-3,+1) / (-8,-18,-37) -> (+10,+8,+7) / (-16,-21,-32) -> (0,+1,+1); earth2 land (-16,-22,-64) -> (-1,-1,0) / (0,0,0) -> (0,0,0) / (-31,-42,-62) -> (-2,-2,-3); rocky1 (+3,+3,+3) -> (0,0,0) / (-6,-5,-4) -> (0,+1,+1) / (-1,-2,-2) -> (0,-1,0); icy1 (0,+1,-1) -> (0,0,0) / (-5,-5,-6) -> (-1,-2,-2) / (-7,-7,-6) -> (-4,-3,-2). The mesh's land spread (the luma's std) at 295 km against the ball's: earth2 11.1 vs 10.5 by day (it was 14.2 vs 10.7), earth1 20.2 vs 15.8, icy 10.9 vs 11.2 (it was 23.6). Sea: earth2 within a level by day and at low sun, -4 to -8 at dusk (the near sea's own light); earth1's sea is off by 70 by day (below). Cost: none measured (a few more uniforms and one `exp` a pixel); readbacks added: none. Pictures: `docs/worlds/near/handoff/` (`<world>-strip.png`: a row each of before and after for day, low sun and dusk, the four heights 320, 305, 295 and 280 km across; `<world>-day-<old|new>-<305|295>.png` the pair at full size; `node tools/near-handoff.mjs [--worlds ...] [--suns day,low,dusk] [--looks old,new]`: it also prints the numbers above, and takes the ball's cloud sheet off, which the mesh has no twin of). Still weak: the ball's haze takes no relief (the mesh does below a few dozen km); the processor's `ground()` is as it was. (The sea's shelf, which was weak here, is the next section.)


**The sea's shelf** (card only: `src/flight/gpu-fine-map.js`, `gpu-ocean-glsl.js` `hiShelf`/`shelfDepth`, `gpu-sea-glsl.js`, `gpu-sea-draw.js`; `?nearshelf=0` gives the old near sea back). The handoff above left the sea 70 levels off by day on earth1: the ball's shallows come from the fine map's heights (`HID`: a pale sandy shelf), and the near sea pass read only the 384 map's depth, so the same water was deep blue under 300 km (ball (116,139,166), sea (52,84,146)); on earth2 at dusk it was also 5 to 8 levels darker. Now:
- **one shelf, one piece of GLSL**: `hiShelf` (the fine map's color, the coast as the height's contour and the water's depth `HID`, with the ground's fine terms added to the *depth*) moved from the ball's shader into the shared library (`OCEAN_LIB`), the way `aerial-glsl.js` is shared, and `shelfDepth(bp, foot)` is its depth alone. The near sea's three programs call it: the far sea per pixel (at the pixel's own size, `distance / (focal * R)`, as the ball's), the nodes (they tell their neighbors when they are over a shelf, `nodeF.w = 2`, and a pixel by one is worked out, not blended: a shelf's edge is sharper than four cells), and the near water's color below ~17 km (`depthM` takes the shallower of the map's floor and the shelf's; the waves' cut by depth keeps the map's, so `gpu-sea`'s parity is untouched). Past `SHELF_M` = 100 m the floor shows through nothing (blue's 0.03 a meter) and the nodes' blend serves, so only the shelf's pixels cost more. Added as the eye comes down: the ground's last term (`rawRelief`'s bump, up to 20 m in cells of a few hundred meters) joins the depth when a pixel is under ~180 m, so the shore a pixel shows has the fine edge the mesh's has;
- **one texture**: the ball, the near ground, the near sea and the worlds' pass each kept a copy of the 1024 x 512 fine map (2.8 MB with mips, four copies a world). `gpu-fine-map.js` `fineMap(dev, hi, unit)` is the one: asked for every draw (a Map lookup), sent the first time, the least recently asked given up past four worlds, a fresh one after a card's loss. `tests/near-shelf.test.mjs` checks that no drawer has an upload of its own;
- **the coast is the map's contour, not the contour plus the fine terms**: the ball added them (`u` with the ground's folded noises) to where the sea ends, and the game's `wetAt` is `terrainUnit(fine = false) < 0`: the shelf drew water over low land the game stands on. The coast now follows `u0`, the line the near mesh's sunk cells (`seaBedAt`) follow; the fine terms still shape the floor and the shore's depth. (The ball at 305 km changes a little for it: earth2's sea at low sun (45,66,108) -> (40,63,107), at dusk (27,36,53) -> (21,31,51).);
- **the dusk gap was the sea pass's haze**: `seaAir` used the processor's `air()` (the flat path, the sky's strength by the star's height *under the eye*), the ball `hazeOver` (the column along the sphere's slant, the star's height at the *point*). From 20 km up the near sea now lays the ball's own `hazeOver` (aerial-glsl.js, as the mesh does) by the share of the air the eye is over (`wOrb`: none under 20 km, all by 300 km), behind its own flag bit (`SF_BALLAIR`, off with `?nearshelf=0` or `?nearair=0`); the sea's light itself was already the ball's (`seaFar`).
Steps 305 -> 295 km (the ball against the mesh/sea, mean RGB over the eroded masks, `tools/near-handoff.mjs`, before -> after): **sea** earth1 day (-69,-57,-19) -> (0,0,0); earth1 low (-7,-8,-4) -> (+1,+1,0); earth2 day (-1,-1,-1) -> (0,0,0); earth2 low (-1,0,0) -> (0,0,-1); earth2 dusk (-5,-6,-8) -> (-1,0,0); earth1 dusk has no sea in the picture. The sea's spread (std of the luma) at 295 km against the ball's: earth1 day 19.0 vs 18.6 (it was 5.3 vs 19.8). **Land** (the mesh, same pictures; the shelf and the coast moved a little of it): earth1 day (-3,-3,+1) -> (+2,+1,+5); low (+10,+8,+7) -> (+10,+8,+8); dusk (-2,-1,-1) -> (0,+1,+1); earth2 day (-1,-1,0) -> (+2,+2,+1); low (0,0,-1) -> (0,0,0); dusk (-3,-3,-4) -> (-2,-2,-3); rocky1 and icy1 (no sea) as before to a level. The 320 and 280 km pictures agree with them to a level or two. **earth1 at low sun, +10 over land: not the shallows.** The pixels are the game's own land (`wetAt` false, `relief()` ~400 m) under the mesh, drawn there as flat pale-gray lobes against the ball's darker mottled ground; the beach tint (`sandK`) is not it (tried off, no change); the ball's pale shallows are not counted as land (the coast change above makes no difference to it). The cause is not found; it is the mesh's color for that ground against the ball's, listed in `docs/TODO.md`.
Below the handoff (earth1, earth2; `tools/near-shelf-shots.mjs`, `docs/worlds/near/shelf/`: `<world>-strip.png` a row each of before (`?nearshelf=0`) and after, 295, 100, 20, 5 and 2 km across, and `<world>-<20|2>km-<old|new>.png` at full size): the pale sandy shelf the ball shows at 300 km stays under the eye all the way down, with a turquoise gradient to deep water at 20 and 5 km where the old sea was dark blue to the water's edge; at 2 km the near mesh's own sunk cells cover the shelf's shallowest stretch in both, so the pair differs little there. The handoff pictures with before (`sea0`: `?nearshelf=0`) and after: `docs/worlds/near/shelf/handoff/`. Damian (a water world: no fine map, the shelf's constants are off) and Blackwater's storm patch are unchanged: `tests/gpu-sea.test.mjs`, `gpu-storm.test.mjs`, `gpu-coast.test.mjs` pass, and `node tools/gpu-parity.mjs sea coast storm --scales 1` passes its sea, coast and storm checks (coastSeam, stormAir, stormSea, stormNight all PASS, 0 readbacks); the one FAIL in that run (`a card that fails the water world`, earthFar) fails the same on the unchanged main. Cost: none measured on a real card (the shelf's pixels do the far sea's whole work per pixel instead of one blend, a few percent of the sea's pixels at most); readbacks added: none. Still weak: the shelf is the 1024 x 512 map's bilinear (a texel is 39 km on earth1), so a shelf narrower than that is a blur at 20 km and above and only gets its fine edge from the terms below ~180 m a pixel; the mesh's sunk cells (4 km at the handoff) still decide where the shallowest water is below ~20 km; the near sea's wave cut by depth (`koOf`) keeps the 384 map's depth, not the shelf's.


**The clouds at the switch** (card only: `src/flight/gpu-sea-glsl.js` `SEA_FS_TOP`, `gpu-sea-draw.js` `drawTop`, `gpu-ocean-glsl.js` `LSHADE`; `?nearcloud=0` gives the old split back; `tests/near-cloud.test.mjs`). One pop was left at the handoff: the ball draws the clouds' sheet and the near mesh had no twin of it over land (the near *sea* pass drew a sheet of its own, at a coarser footprint than the ball's, which showed as a blurred deck over the water at 295 km). What drew clouds where, before: **from orbit** the ball's `cloudSheet` (`gpu-ocean-glsl.js`: the map's cover with five octaves of detail by the pixel's footprint, the fair-weather cumulus, Blackwater's storm: one sheet 2 km over the sea, `cloudAt`), lit by the star at the point, a silver lining toward the star, hazed with the ball's column; **below 300 km over the sea** the sea pass's own copy of it where the eye is over the deck, its underside over the sky pixels where the eye is under it (`SEA_FS_SKY`), the clouds' shadow and reflection in the water; **over land** nothing at all (the ball sits behind the mesh), only the coarse shadow field (`gpu-clouds.js`: 48 x 27 nodes of the same `cloudAt` read by the ground's fragment shader); the ball's land took no cloud shadow, so a shadowed field popped at the switch. The giants' air (`gpu-air*.js`) and city weather fronts (`gpu-city-wx.js`) are other systems (another world's air, a city's own sky) and stay as they are. Now:
- **one layer over the land and the sea below the handoff** (`SEA_FS_TOP`, two draws in the sea's frame after the far sea and the sky: the color blended onto what the frame holds, depth-tested against it, then the depth alone where the sheet is past half opaque so what is behind it is hidden for what is drawn after). Each pixel's ray meets the sphere 2 km over the mean sea (exact; the ball's flat parallax agrees to under 2% of the offset from 295 km down: `tests/near-cloud.test.mjs`), the cover there is the library's one `cloudAt` at the pixel's own footprint (so it **gains detail as you descend**: the map's octaves, then the cumulus's cells, as the footprint shrinks), lit as the ball lights it (`0.03 + sunSoft` at the sheet's point, the silver lining by the share of the ball's air, `wOrb`) and seen through the sea's own `seaAir` (from high up the ball's own `hazeOver` column, lower the processor's path to the sheet), thinning to nothing as the eye comes up to the deck (`sheetK`, 300 m). The sea's own sheet from above is switched off by a flag bit (`SF_NCLOUD`) when this pass runs, so there is one sheet over every pixel, land or water, at the ball's footprint. The eye under the deck keeps `SEA_FS_SKY` (the underside over the sky, as before). A world without clouds, without air or without seas draws none of this.
- **the clouds' shadow on the ball's land** (`LSHADE`, a bit of the ball's flags): the sea's own rule (the sun's ray up to the sheet, a footprint of 700 m at least, two octaves, 0.72) on the land's sunlit part, the cloud itself unshadowed, so the mesh's shadow field and the ball's agree where they meet. Sea shadows were already the same function on both sides.
Measured (`node tools/near-clouds.mjs`: the same ground from 320, 305, 295 and 280 km by day, at low sun and at dusk on earth1 and earth2, at a spot the world's own cover fills in part; the pixels classed per picture by the game's own `cloudAt` (cloud: the sheet over the pixel past 0.6; shadow: little cloud over it, the sun's ray finds the sheet; clear), eroded one cell, mean RGB; step = the mesh and layer at 295 km minus the ball at 305 km), old (`?nearcloud=0`) -> new: **cloud over land** earth2 day (-45,-36,-48), spread +23.5 -> (+5,+6,+5), -1.2; earth2 low (-23,-24,-28) -> (+4,+4,+3); earth1 dusk (-5,-6,-7) -> (-1,-1,-1); earth1 low (-1,0,+3) -> (+6,+8,+11), the one that got worse (the ground under a cloud at low sun differs more than the cloud: land clear is -14 against the ball there already, README "The handoff, matched"); **cloud over sea** earth1 day (-7,-7,-6), spread -1.8 -> (0,0,0), -0.3; earth2 day (0,-1,-1) -> (+1,+1,0); earth2 low (-5,-7,-8) -> (-1,-2,-4); earth2 dusk (-3,-3,-3) -> (-1,0,-1); earth1 dusk (-5,-5,-6) -> (-2,-3,-4); **shadow over land** at low sun (the loosened class: lit under 0.95) earth1 (-3,-3,-4) -> (+3,+4,+4), earth2 (-5,-6,-7) -> (+3,+2,+2); shadow over sea (dusk, low): all within 1 level both ways. At day the shadow lies under its cloud (the star is high, the offset 2 to 3 km), so there are no shadow regions of any size to measure, and at dusk few over land. **Frame time** (SwiftShader, mean of 16 frames at 295 and 280 km, 320 x 180 raster, six scenes): 62.8 ms without the layer, 65.0 ms with (+3.5%, inside the run-to-run spread of a software card); readbacks added: none, draws added: 2 (and the sea's own sheet's work goes with the flag). The descent (`<world>-descent.png`: 50 km, 10 km, 2.6 km just over the deck, 2.0 km in it, 1.4 km under it, on the ground looking up; a row each old and new) and the strips (`<world>-strip.png`, a row each for old and new, day, low sun and dusk, 320 / 305 / 295 / 280 km across), full-size pairs at 305 and 295 km, the numbers (`numbers.txt`): `docs/worlds/near/clouds/`.
Still weak: the sheet is flat (a 2 km sphere): from just over the deck it is a bright plane with the map's and the cumulus's detail but no towers or edges lit from the side, and the deck has no thickness to fly into (it thins to nothing within 300 m of 2 km: no fog, no in-cloud light as the giants' air has; reusing `gpu-air*.js` for that needs its own air column for a rocky world, not done); the **underside from below** is the sea pass's coarser one (`SEA_FS_SKY`, a footprint three times the ball's), so the deck seen from under it is smoother than the same deck from above; worlds with clouds but no seas (the painted ones in `gpu-worlds.js`) have no near layer, and the sea pass is the card's only on a real card or `?gpusea=1`; the ball's forward-scattered air (`fsBack`) has no twin in the near sea's `seaAir`, so toward a low sun the sheet and the ground differ by a few levels from the ball (earth1 low above); cloud shadows on rocks and plants are still the rings' only; the shadow field is the processor's 48 x 27 nodes (a coarse shadow under a low sun, TODO 8).

**The clouds as a volume** (card only: `src/flight/gpu-cloud3d.js` the model, `gpu-cloud3d-lib-glsl.js` the column and the shade, `gpu-cloud3d-glsl.js` the march, `gpu-sea-draw.js` `drawCloud3d` / `drawClouds`; `?cloud3d=0` gives the flat sheet back, `?cloud3d=low` the cheaper quality, and the graphics screen's CLOUDS row (FLAT SHEET / VOLUME LOW / VOLUME HIGH, set by the presets) the same; `tests/cloud3d.test.mjs`; pictures and numbers in `docs/worlds/near/clouds3d/`). The sheet of "The clouds at the switch" was a plane 2 km up. Below the handoff the clouds are now a **deck with a thickness**, grown from the same coverage field (`cloudAt`: the map, the fair-weather cumulus, Blackwater's storm; the same seed and places, so it is the ball's weather), raymarched on the card.
- **The model** (one function of a point, in GLSL and in JS, kept in step by the tests). The coverage `a` over a point's column is the deck's *opacity from straight above*: the column's optical depth is `tau = -ln(1 - 0.985 a)` (4 at full cover), so from far up the volume is the sheet. The column's *thickness* is by kind: a stratus deck 300 to 800 m by the map's cover, cumulus towers from 450 m to about 2.7 km by the cell's own cover (a dome) and a noise, Blackwater's dark base 1.5 km (its towers above are `gpu-storm.js`'s pass, kept), all on a flat base 1.3 km up (a thick-aired world's is lower and deeper: `climateOf`, towers by the look's cumulus). The density across it is a bump (a deck's `30 x^2 (1-x)^2`, a cumulus's heavy-low `12 x (1-x)^2`), eroded by two octaves of 3D noise (a pseudo-3D value noise from the library's 2D table) that bites harder where the cover is thin and at the top: ragged edges, billowing tops.
- **The march.** One full-screen pass in the sea's two draws (colour premultiplied, then depth where it is past half opaque). Each pixel's ray meets the shell between 800 m and 7.5 km (exact spheres), is clipped by what the frame holds (the depth the ground and ships wrote, and the mean sea), and is walked with **coarse steps over the empty** (the column's cover and its height window alone) and **fine ones in the cloud** (the density and the light), a step as long as a pixel and a half is wide there (28 to 450 m, never fewer than the budget allows: 22 low, 40 high fine steps and at most 80 in all), an early out at 97% opaque, a fixed per-pixel jitter on the first step (stable: no temporal noise, so the 320 x 180 look does not shimmer). The depth pass is a 16-step march with no light in it. The air between the eye and the cloud is the sea's own `seaAir` at the cloud's mean distance (the ball's aerial perspective, and its `fsBack` term, which was missing from the near air). Above, inside and below are one march: the eye over the deck sees the tops and the ground through the gaps, in it the ray ends in a few steps and the pixel is the cloud's gray (the rest of the frame seen through what is left of the ray: the gray-out and fog are the volume's own extinction), under it the underside replaces `SEA_FS_SKY`'s coarse one.
- **The light.** The sun's optical depth at a point is the column above it (analytic, from the bump's integral) over the sun's slant plus one real tap 420 m toward the sun (a neighboring tower shades it); a floor of multiple scattering; the forward lobe and the silver lining (`fsSilver`, on the thin parts); ambient from the sky, weaker low in the deck (darker bases); the sun reddening below about 15 degrees (the cloud tops catch it as the ground goes dark, by the height of the point).
- **The fade.** The volume owns none of the picture over 120 km and all of it under 20 km (`volK`); between, the sheet (the ball's own light and haze, as `SEA_FS_TOP` has them) and the volume are cross-faded in premultiplied colour, so at the handoff the numbers are the sheet's (no march is run there) and there is no pop. The sea's and the ground's shade under the clouds is the volume's: `c3SunLit` (four taps through the layer at its heights, the sun's optical depth along its ray, a tall tower throws a longer shadow) in the sea's nodes pass, and the same function in JS (`sunTau`) behind `gpu-clouds.js` for the ground's 48 x 27 field. Zero readbacks added; one GPU frame a picture.
- **Worlds with no sea.** The pass is the sea pass's last two draws without the sea (`GpuSea.drawClouds`, `render-post.js` `cloudsOnCard`, `gpu-cloud3d.js` `cloudFrame` / `packCloudBlock`): any world with clouds and air gets it (the Venus-like rocky `p2` of `mw1:-1.-7.3.2:p4` has a thick deck from the ground; a world with no air gets none). The ball's order is the sea worlds' (`groundLate`: the ball first, the pass after it by depth).
Measured (`node tools/near-clouds.mjs --looks sheet,new --only-descent --descent day,low,dusk --time`; pictures `docs/worlds/near/clouds3d/<world>-descent.png`, a row a sun and look, seven heights across, and the single pictures; the handoff pair numbers `numbers-handoff.txt`; SwiftShader on four cores with three runs at once, so only ratios mean anything): the frame against the sheet's, by height, on earth1: 50 km 2.1 to 2.8x, 10 km 1.7 to 1.9x, over the deck 1.7 to 4.0x, among the towers 1.7 to 2.1x, in the deck 1.7 to 2.2x, under it 1.5x, on the ground 1.3 to 1.9x; on the Venus-like world, which had no clouds at all below the handoff before, the pass adds 100 to 190 ms to a 30 ms frame on this software card (the card the targets are is two orders faster at this kind of work, which is unmeasured). The handoff pair (305 km against 295 km, `numbers-handoff.txt`): by day the cloud steps are 0 on earth1's sea and +1..+5 on earth2's land and sea (the sheet is the ball's there, nothing marches), at dusk -2 on earth1's sea clouds. **The low-sun step is not closed**: earth1 at low sun still shows +7,+9,+12 on its land-cloud pixels at the switch, with the `fsBack` term in (it adds about one level there, `wb` is small at that angle); the cause is therefore not that term, and it is not found (the cloud there is partly thin over a darker ground the ball shades with the clouds' shadow, the mesh's frame under it differs: not looked at further).
Still weak: no half or quarter resolution with a depth-aware upsample (the pass is full resolution, the budget is the steps; on a Quest 2 two eyes of it need the low quality at least, or the upsample); a tower's side is lit by the analytic column plus one tap, not a real light march, so a deep canyon between two towers is too bright; the cumulus's cells keep the library's one radius and the tower's height is by cover and noise, not by each cell's own size; Blackwater's volume is its dark base only (the towers above are the storm pass's, in front of the volume where the eye is in it) and the storm's shadow on the sea is by the volume's base; the 3D noise is world-fixed (the map's drift moves the cover, not the billows); the sunset's tint is a fixed orange by the star's height, not by the air's own column; ships and the sea's waves clip the march by the mean sea and the frame's depth (a wave crest is not).

**The weather and the ten genera in three layers** (card only: `src/flight/weather.js` the model's numbers and rules, `gpu-cloud-wx-glsl.js` the weather and the densities on the card, `gpu-cloud-layers-glsl.js` the march and the upsample, `gpu-sea-draw.js` `drawCloudL` / `halfTargets` / `debugWeather`; `?cloudlayers=low` gives "The clouds as a volume"'s one low deck back exactly, `?cloud3d=0` the flat sheet, `?cloud3d=low` the cheaper budget; the graphics screen's CLOUDS row picks the budget as before; `tests/cloud-layers.test.mjs`; pictures, strips and numbers in `docs/worlds/clouds/`, indexed in its README). The deck of "The clouds as a volume" was one layer 1.3 km up with a sheet's weather. Now below the handoff the sky is **ten genera in three layers**, grown from one **weather model** that is the same from orbit to the ground and moves with the clock:
- **The weather model** (`weather.js`; the GLSL is built from the same constants and the tests keep them in step). A synoptic *system intensity* `s` (0..1) from a slow 3D noise the winds carry (each level drifts at its own rate: 1, 1.5 and 2 times the map's own drift, so high winds shear the cirrus off the low deck; the drifts are sent as turns in float64's fractions, `CLV4`, because the card's float32 cannot hold a big drift to a thousandth of a cell), lifted by the world's own baked cloud map (so where the ball shows cloud the system is deep: orbit and ground agree), by the storm tracks (about 50 degrees) and lowered in the subtropical highs (about 27). A system is a front seen from orbit: `s` grows toward its center and the genera follow it as a warm front passes overhead: **cirrus (s .2-.46) -> cirrostratus (.3-.46, thin veil, halo) -> altostratus (.52-.7) -> nimbostratus (.76+)**, with a cold front's **cumulonimbus** line along a ridge of a second noise inside the system, altocumulus patches ahead of it, fair-weather **cumulus** where the day heats the ground and the air is unstable, **stratus** where it is stable and humid (valley fog, fog on a cool sea: the base drops to 30 m), **stratocumulus** in between and over the open sea. *Humidity* comes from the climate bands (the wet equator, the storm tracks, the dry subtropics), sea against land (a ring of the mask), the map's cover, the ground's biome (a dry ground's color, read from the face map) and the terrain; *instability* from the day's heating (the sun's height at the column), the sea (cool, stable), the wet tropics and the lift. *Terrain*: the map's alpha is now the height (`gpu-ocean.js` `heightCode`: the relief unit over 200, 0 on the sea), so each column knows its ground, its slope along the wind (**orographic lift**: the windward side is wetter and lifted, nimbostratus banks on the slope) and the ground upwind (**lee**: a rain shadow, the lenticular altocumulus). The **lifting condensation level** (the base of cumulus and stratocumulus) is over the local ground: lower in humid air, higher over dry or heated ground (`lclOf`). Heights of mid and high genera scale with the tropopause (12.5 km at the equator, 8.5 at the poles). An icy world (`type 'icy'`) has more high cloud; a world whose map is mostly cloud is one total deck (`totalDeck`: nimbostratus and altostratus everywhere); a world without air has none (unchanged gates).
- **The genera** (`wxDens`: extinction, its dark share, its ice, its rain, at a point; all with real density fields, so a cloud's edge is a gradual thickening through wisps). Stratus: a gray low deck, flat large noise, fog-like. Stratocumulus: rolls along the wind and cells with gaps, a base over the lifting level. Cumulus: the old cell field with its flat base at the lifting level, a height by instability. Cumulonimbus: a tower from the lifting level to the tropopause by its cell's strength, cauliflower edges, a dark base, rain shafts under it and an **anvil** at the top spread downwind by the high wind (four taps of the cell field upwind). Altocumulus: patches or rows of small wavy puffs (the base undulates along the mid wind), a smooth lens in the lee of a ridge. Altostratus: a gray-blue layer, the sun through ground glass. Nimbostratus: a thick dark layer from near the ground to 4.2 km with rain shafts under it. Cirrus: fibers along the high wind with hooks (a coordinate of longitude in whole 256s so the date line has no seam), cirrocumulus: fine grains in patches, cirrostratus: a thin veil. The high ones have a thickness (0.4 to 1.3 km) and parallax and a low step count.
- **The march** (`SEA_FS_CLOUDL`, one pass over all the layers): **half the picture's size** into a small framebuffer (RGBA16F color, R32F distance), then a **depth-aware upsample** into the frame (each full-size pixel takes the four half-size samples round it weighted by how near their surface's depth is to its own, so a hull's or a ridge's edge keeps its cloud on the right side: `SEA_FS_CLOUDL_UP`, two draws like the old volume's: the color blended on, the depth by the depth test); 3 draw calls, no readback, one frame. A ray crosses the shell from the sea to just over the tropopause, is clipped by the frame's depth and the sea's sphere; the broad fields of a column (terrain, humidity, the system, every genus's cover) are worked out once per 3.5 km of a ray and kept; **where no level holds the height the ray skips to the nearest level's edge** (empty space), where one does it steps by that level's own length (the low fine, the mid 1.8 times, the high 3.2) growing with the distance (5.5% of it, never under 28 m); the budget counts the dense steps. It starts at the eye and integrates through the cloud the eye is in, so **inside a cloud** the same integral fogs from the first step: the visibility drops with the density, no switch (a hull in the frame is fogged by the integral to its depth; the cockpit, drawn after, is veiled by its own pass: "The clouds, polished").
- **The light** at a dense sample: the sun through the cloud toward it (**a real light march**: two taps in VOLUME LOW, three in HIGH, each a full column of all ten genera, 130 m to 1.5 km toward the sun) and through the layers above it (analytic, from their covers: cirrus shades the deck under it), one tap straight up for the ambient (a base under a thick cloud is dark), a three-term multiple scattering, the forward lobe and the silver lining, the sun reddening as it sets, the albedo lower where the cloud is rain-bearing, the air between the eye and the cloud the sea's own (`seaAir`, the ball's aerial perspective). A veil of ice (cirrostratus and thin cirrus) makes the **22 degree halo** about the sun (and a fainter outer ring). The sea's shade under the clouds is the sun's optical depth through all ten genera, one column at each of five heights (`c3SunLitL`, in the nodes pass).
- **From orbit.** The layers reach up to the handoff: the volume's share is `volKLayers` (none at 300 km, all at 20 km, eased), so the mid and high genera and the towers show as layers from the handoff down (the ball above shows the cover, as before); at 305 and 295 km the picture is the ball's sheet (the volume's share there is under 1%). The old deck's fade (120 to 20 km) is unchanged with `?cloudlayers=low`.
- **Ties.** A city's weather (`src/city/conditions.js`) now has `skyAt(climate, t)`: its fronts read through the same rule (`skyOfFront`: a rain front is nimbostratus, a storm cumulonimbus under an anvil, fog a stratus deck, no front fair-weather cumulus and a little cirrus) and the rain that follows (`rainOfMix`: nimbostratus and cumulonimbus rain), so a city's rain and the cloud over it agree (tested over a climate's whole clock); the world's volume draws the same rule's rain as shafts under nimbostratus and cumulonimbus. The two are one *rule*, not one *field*: a city does not yet read the world's noise at its latitude and longitude.
**Measured** (`node tools/cloud-layers-shots.mjs --set weather,gallery,descent,front,oro,entry,handoff,perf`; pictures, strips and numbers in `docs/worlds/clouds/`, indexed in its README; SwiftShader on four cores, relative numbers). *Speed*, the sheet = 1, the layers at VOLUME LOW / the old deck at VOLUME LOW: 50 km 2.34 / 2.17, 10 km 1.62 / 1.50, among the clouds 1.73 / 1.47, on the ground 1.34 / 1.16 (the layers at VOLUME HIGH: 2.40, 3.27, 1.84, 1.47 against the old deck's 2.60, 1.63, 1.70, 1.18): **the target (no worse than the old volume at VOLUME LOW) is missed by 8 to 18%**, the half-size march paying for ten genera and a light march; HIGH at 10 km, long slant rays through every level with three taps, is twice the old deck's. *Cloud entry*: 14 frames at the lifting level through a field of cumulus, the mean channel difference between neighbors 5.1 to 6.1 with the film grain's own floor 3.6 (the old deck 6.8 to 8.1 over a floor of 4.3): no neighbor pair moves it by more than 0.45, a gradual thickening, no step. *Handoffs*: the volume's share is 0.0000 at 305 and 300 km and 0.0005 at 295 km (the picture there is the ball's sheet; 305 -> 295 km the mean difference is 9.7 and 9.4 for the layers, 7.2 and 10.1 for the old deck on earth1 and earth2, the view itself moving), 0.57 at 150 km, 0.75 at 120 km, 0.97 at 60 km, 1 at 20 km; across 22 -> 20 and 20 -> 16 km the layers change the picture by 2.3, 1.5 (earth1) and 2.5, 2.5 (earth2), the old deck by 8.6, 10.3 and 9.9, 12.5. *The field*: from the card, earth1's mean cover is cirrus .33, cirrostratus .17, altostratus .21, nimbostratus .06, altocumulus .08, cumulus .17, cumulonimbus .05 (a warm front's sequence at the stations of one line: s .30 cirrus .33; .46 cirrus 1.0 cirrostratus .95; .64 cirrostratus .92 altostratus .73; .85 altostratus 1.0 nimbostratus .58). The full suite: 2397 tests, 2388 pass, 5 fail only under load or memory (two timing asserts in `world-prep.test.mjs` and `fauna-skin.test.mjs`, `galmap-stem-radius.test.mjs` the known out-of-memory one: the last two pass alone, the world-prep one fails when the machine is loaded).
**The clouds, polished** (2026-12-20; pictures, strips, numbers in `docs/worlds/clouds2/`, its README indexes them; `tests/cloud-polish.test.mjs`; the tools `tools/cloud-sets/gallery.mjs` (kept spots in `gallery-spots.json`, `-old.json`), `shadow.mjs`, `oro.mjs`, `perf.mjs`). The first pass of the ten genera left several of them alike or wrong, the land unshaded and the layers slower than the deck they replaced. Now:
**The clouds, fuller** (2026-12-23; `docs/clouds/fullness/`, `tests/cloud-fullness.test.mjs`, `tools/clouds-shots.mjs`). The weather stands on every world's own ground (`wx-ground.js`); cumulus bases 0.6 to 1.5 km over it, stratus with a flat top over the sea level; drift at real winds with no daily jump; inside a cloud a real cloud's murk with wisps; ships, herds and cities fade into it; valley fog on clear nights and at dawn; congestus to about 5 km.
- **A shape function a genus** (`wxDens`, `gpu-cloud-wx-glsl.js`). The genera have their own noise now (a hash on the lattice, `wxN`: the library's table noise correlated its slices along a direction), with *cells* (`wxWor`, a 3D Worley on the sphere's shell), *billows* (`wxBil`: abs of a noise, rounded lobes with creases between, three scales) and *ridged, warped, stretched noise* for fibers. **Stratocumulus**: cells, closed where the cover is high and open with blue gaps where it is low, each its own height and a lumpy top over a flat base. **Cumulus**: the cell field is a soft hill of cover (a dome, its rim low), a flat base at the lifting level, three scales of billows on the top and sides. **Cumulonimbus**: towers from the lifting level to the tropopause with billow lobes on their sides, a rounded dome top, a flat dark base, rain shafts, an **anvil** with a flat top, a ragged underside, spread downwind and with an overhang upwind, and **lightning** (`wxFlash`: each cell flashes every 5 to 14 s, two strokes, lighting the cloud from inside; `weather.js` `flashOf` is its JS twin; the thunder's hook is the game's own `flashAt`). **Altocumulus**: patches or rows of small rounded puffs, each dense in the middle, lit on one side. **Altostratus**: a gray-blue sheet, thick and thin in patches, and the march adds the sun through it as through ground glass (a bright blur whose alpha takes the disc's place over a few degrees: no edge). **Cirrostratus**: a thin milky veil, the 22 degree halo stronger (red inside, blue out). **Cirrocumulus**: grains in rows. **Cirrus**: thin ridged fibers with a warp that hooks them. A nimbostratus's top is now over the ground, not the sea (over a range it stood above the layer and vanished).
- **The ground under the clouds** (`SEA_FS_SHADOW`, `GpuSea.shadowField`, `render-post.js` `shadowOnCard`): the ground's `uCloud` was the old low deck's 48 x 27 field worked out on the processor (`gpu-clouds.js`), so land under nimbostratus, altostratus, cirrus or cumulonimbus was lit as if clear. Now one small R8 texture a frame, drawn on the card before the ground, from **the sun's optical depth through all ten genera** (`c3SunLitG`: seven columns along the sun's ray, the low three over the ground, the mid deck, cirrocumulus, cirrostratus and cirrus by the tropopause's scale, thin ice counted at a quarter of its depth because its crystals scatter forward), at the nodes where the picture's rays meet the ground; **the sea's nodes call the same function** (`c3SunLitL` is `c3SunLitG(..., 0)`), so land and sea darken alike. Zero readbacks (the debug read `GpuSea.debugShadow` is for tools). `?cloudshadow=0` gives the old coarse field back. Like all the card's own light it is on by default on a real card (`o.post.raceFx`) and `?gpufx=1` on a software one.
- **Speed.** The march's light taps reuse the sample's map cover instead of walking the map's octaves again; VOLUME LOW takes one tap toward the sun and none for the mid and high layers, HIGH two; a thin high layer one; no tap straight up for the thin ones; a dense sample covers at most three (LOW five) mean free paths, which also shortens the step in a tower; the broad fields of a column live over 6.7 km of the ray (12.6 through empty air); LOW has 55% of the step budget and sees 90 km along a ray. Not done: a coarse occupancy texture, quarter size at LOW, temporal reprojection (see the TODO).
- **Inside a cloud, the cockpit too** (`SEA_FS_VEIL`, `GpuSea.cockpitVeil`): after the models' pass the pixels within 8 m of the eye are veiled toward the color of the cloud behind them by the cloud's half-opaque distance (full inside it, none past 520 m), up to 60%; the HUD is drawn after and stays crisp.
- **Orographic evidence** (`oro.mjs`): ranges in a calm part of the system, from 50 km, 10 km and abeam, with the field (terrain, banks, humidity) as three maps. The windward slope's nimbostratus bank and the clear, dry lee are in the numbers (`earth1-orographic.json`) and the fields; the weather map is still the 384 map's (104 km a texel), so only a broad range shows.
Measured, SwiftShader, the sheet = 1, alternating looks in one page (`perf.json`'s method; this software card's runs differ by 10 to 30% from one to the next, the old deck's own number moved from 1.22 to 1.86 at 50 km between two runs): **layers LOW / old deck LOW / layers HIGH / old deck HIGH** at 50 km 1.41 / 1.55 / 1.25 / 1.74; 10 km 1.02 / 1.36 / 1.80 / 1.44; among clouds 1.80 / 1.64 / 2.00 / 1.75; on the ground 1.32 / 1.26 / 1.54 / 1.31. LOW is no worse than the old deck at 50 and 10 km and 5 to 10% over it among the clouds and on the ground (it was 8 to 18% over everywhere); HIGH is 1.17 to 1.35 times the old deck (it was up to 2 times). *Cloud entry*: the mean difference between neighbors is 8.8 to 10.4 (the old deck 7.1 to 8.5, the film grain's floor 4.3): more than before because the cloud has more detail, no step. Still weak: `docs/TODO.md` "The weather and the ten genera: what is still weak".

**The clouds' thin edges, smoothed** (the cloud-speck fix, 2026-12-27; card only; `docs/worlds/cloud-specks/` with its README, pictures and numbers; `tests/cloud-speck.test.mjs`; `tools/cloud-speck-shots.mjs`, its metric `tools/speck-metric.mjs`). Broken cumulus drew gray blocky specks at its thin edges in every picture: the half-size march's fixed white-noise jitter left each pixel a hit or a miss of a lump smaller than a step, and the four-sample upsample made each hit a 2 x 2 block. Now the jitter is interleaved gradient noise with a share of the old hash (every 3 x 3 of pixels spread over the step, no lattice where the cloud is sparse), and **a soft, edge-aware filter** runs at the half size between the march and the upsample (`SEA_FS_CLOUDL_SOFT`: 5 x 5 samples; the surface's depth and the cloud's start keep hulls, ridges and a near cloud over a far one apart; sigma 0.7 of a sample where the cloud is opaque, 1.3 where it is thin); the upsample and the cockpit's veil read its color. The march is unchanged, no readback, one draw and one small target more; `?cloudsmooth=0` gives the old look. The speckle's energy at the thin cloud fell to 4 to 8% of the old from 10 km up to orbit, 2 to 8% from the ground and the Beetle's cab, a fifth to a third at 1.5 to 4 km (where the cumulus's own sunlit edges are most of what is left); the cloud's mean light is kept (the old specks bloomed at HIGH, so a broken field now reads a little dimmer there). The filter costs a few milliseconds on SwiftShader (a software card that pays for every fetch); on the owner's card it is expected to be hundredths, not yet measured. Temporal reprojection is still not built (the TODO's).

**The weather on the ground** (unified terrain stage 4, 2026-12-26; card only: `src/flight/wx-here.js` the weather at the eye and the ground's history, `gpu-wx-ground-glsl.js` the wet, the puddles and the snow in the ground's shaders, `gpu-precip.js` the rain, the snow and the water on glass, `gpu-models-glsl.js` `glassWater` the Beetle's windshield, `render-post.js` `wxFrame` / `precipOnCard`; `?wxground=0` turns it all off, `?wx=rain|storm|snow|wet|clear` (or `window.__wx`) forces a state for the pictures; `tests/ground-weather.test.mjs`; pictures in `docs/terrain/weather/`, taken with `node tools/wx-ground-shots.mjs [--realgpu] [--real] [--terrain 3] [--time] [--check]`). What falls and what lies on the ground come from the ONE weather field that moves the clouds and the wind in the trees:
- **The column over the eye** (`wxColumn`): the card's broad fields of the column (`wxBroad`: the system's intensity from the drifting 3D noise and the map's cover, the humidity, the instability, the lift and the lee from the world's coarse ground) and the cumulonimbus cell at the eye (`wxFine`), worked out once a frame in float64 by a JS twin of the card's arithmetic, so the nimbostratus and cumulonimbus covers are the ones the clouds overhead are drawn from. It rains where the volume draws its rain shafts (`rainOfMix`'s rule: under nimbostratus, patchy as the shafts' own noise is, and under a cumulonimbus cell's core). `--check` compares the twin with the card's own debug read of the column (`GpuSea.debugWeather`) on a 9 x 5 grid round a rainy place: mean differences 0.002 (the system), 0.0002 (humidity), 0.005 (nimbostratus, worst 0.04 on a steep edge), 0.0003 (cumulonimbus). A total deck (Titan, a Venus) is all nimbostratus to the card; its rain at the ground comes in the systems the noise still makes, a drizzle between.
- **What falls, by the world and the temperature** (`weatherKindOf`, `tempHere`, `snowShare`): water on a world with a thick air at 150 to 345 K, or a thin one that names its liquid or its weather (Kelvaris: snow); methane on a cold thick air (Titan, Nyxar: their liquid); nothing on an airless, thin dry (Mars), hot or crushing world (Venus: its rain never reaches the ground). Rain or snow by the temperature at the eye (the planet generator's climate on a version 4 world, else the star's warmth by latitude, 6.5 deg C a km colder, a little warmer by day): snow below about 0 deg C with sleet between; methane freezes at 90.7 K (Nyxar's poles).
- **What lies, from the history** (`groundWeather`): the same column at a fixed lattice of past moments (10 minutes apart, 6 h for the wet, 12 h for the snow) and places (corners 4 km apart, blended to the eye), stepped through a small model: the film wets through in minutes of rain and dries in under an hour of high sun (slower at night, in the cold, under cloud); puddles fill in a heavy shower (rain over a quarter) and last hours; snow builds about 3 cm an hour at full snowfall and melts above freezing (faster in rain, and the melt wets the ground). A function of the lattice alone, so the same moment is the same ground whatever path reached it (a test holds it to the bit); a new corner costs about 2 ms once, a frame about 0.1 ms.
- **The ground** (`wxSurface`, `wxSheen`: version 1's crisp rings, and the unified surface of versions 2 to 4, out to 7 km plus twice the eye's height, the reach of the eye's own weather): fresh snow on the faces that hold it (not past about 60 degrees), in patches while thin (the ground's own 2 m and 8 m lattice noises), whole once a few cm lie, its grain hidden; the wet ground darker (to 0.58), puddles in the level low spots (bigger as they fill), darker under their water; then after the light the sky in the film and the puddles by Fresnel (the horizon's haze color, grayed by the overcast; methane's tholin stain), the star's glint once the cloud has gone, and the rain's rings on the puddles (a 25 cm cell a drop at its own moment, where a pixel can show them). The rocks, the plants and the models get neither yet.
- **Rain and snow round the eye** (`gpu-precip.js`, one pass after the world and before the cab, laid in by the frame's depth, no buffer: each drop is its instance's hash): drops on a lattice of the world (its body-fixed meters, wrapped by a box's side and carried down and along by four speed classes and the wind), in boxes centered ahead of the eye so the view sees most of each: near streaks (6 m, up to 1,400), mid streaks (24 m, 2,600), and far sheets (120 m, 1,400, fainter, in bands a quarter of the box apart running down the wind: the wind-driven sheets). A streak is the drop's path over the exposure as the eye sees it (its velocity less the eye's: driving into rain slants it), the sky's color grayed by the overcast: a pixel wide with its edges smooth (a slanted streak is a thin line, not a stair of blocks), never shorter than 3.5 pixels (6 for the far sheets: a drop whose streak would be shorter is drawn that long and that much fainter, since a one- or two-pixel speck at 320 x 180 reads as noise), its light added with only a third of its share of what is behind taken away (so it never darkens a bright sky into gray specks). How heavy the rain is shows in how many streaks there are, in proportion; each is about as plain in a drizzle as in a downpour (the field's own rain at 0.75 under nimbostratus was barely visible before: `real-rain-v1.png` against `real-rain-fix.png`). Snow: soft round flakes 1.8 cm across (a flake smaller than a pixel as faint as its share of it, never a hard square), falling 1 m/s, fluttering on whole turns of the 600 s clock. Methane rain: big slow drops (1.6 m/s), stained. Faded out from 600 m to 1.5 km over the ground, none under the sea or in a hangar.
- **Water on glass.** The Beetle's windshield (`gpu-models-glsl.js` `glassWater`, on every glass face of the models): beads that land and stay a while (5 cm cells, each its own moment, left while the glass is wet; a drop 2.4 to 3.6 cm across, the sky's light in its lower half and the ground's in its upper, a darker rim, a glint: big for a drop, but 4 to 6 pixels from the seat, where a 5 mm one was a lone pixel the color fringes split into colors) and runners sliding down their lanes with a trail, the way the water runs worked out per face from gravity and, on a moving craft, the air's push up the glass; from the cab the pane, otherwise not drawn there, is drawn for its water alone, just beyond the readouts. A cockpit whose glass is not a model's pane (a shipyard ship's canopy, the struts' cockpit, the helm under the walk's cover) gets the same water as a screen pass (`GLASS_FS`): each drop a small lens 3 to 8 pixels across that shows the frame behind it turned over and drawn small round its middle (four taps averaged), a darker rim and a glint, off the cockpit's own pixels.
- **Clear and dry: nothing.** Every uniform is 0 then, the ground's functions and the models' glass return at once, no rain pass is drawn and the Beetle's cab draws no pane: the pictures are as they were to the byte (`--against` on a checkout of main: clear ground, the cab and a Kestrel's cockpit, terrain versions 1 and 3, IDENTICAL). Deterministic (the mission's clock and the world's lattice), zero readbacks (`readbacks: 0` in every picture's stats; `--check`'s debug read is the tool's own).
**Measured** (SwiftShader on this machine's four cores: relative numbers only; `--time`, the median time between frozen frames, the weather against the same frame with it cleared): rain on the ground beside the Beetle 279 against 259 ms (+8%), a storm 273 against 257, snow 253 against 252, the wet ground after rain 255 against 248 (+3%: the ground's own share), the Beetle's cab in rain 309 against 300 and in a storm 350 against 324, a Kestrel's cockpit in rain 150 against 140 (a second run: rain 285 against 244, snow 248 against 243, the cockpit 147 against 140; this card's frames move by 10 to 40 ms from run to run). The rain pass alone, drawn again over a held frame, is under 0.1 ms here. Zero readbacks in every picture; one card frame. The real card's numbers wait for the owner (`docs/TODO.md`, "Checks on the owner's real card").
- **The look, fixed (2026-12-27).** On the owner's card forced rain and snow showed as gray blocky specks over the sky, the cab's water as many-colored pixels, the field's own rain barely at all. The rain's streaks were faint (2.6 levels of 255 on average over the pixels they touched) and darkened a bright sky (the blend took their whole share of the sky away for a light dimmer than it); the far ones were one or two pixels long; flakes were hard squares one to three pixels across; the drops on the glass one or two pixels each, the screen glass's showing one pixel of the frame from up to 15 pixels away, with a glint: lone bright pixels, which the color fringes (on by default) split into blue and yellow. None of it was the card's: SwiftShader drew the same. The gray blocky specks over the sky in every picture here, clear ones too, are the cloud volume's own (its fixed per-pixel jitter on the thin edges of broken cumulus; gone with `?cloud3d=sheet`), not the rain's. `node tools/wx-ground-shots.mjs --preset high` takes the pictures with the HIGH preset's settings at 1X (FXAA, bloom, the shafts), as the owner plays.
- **The clouds' sea share** (terrain version 4 only): the weather's column read the map's sea mask, a 0 or 1 byte, as 0 or 1/255 (the ocean's own shader multiplies it back by 255; the clouds' did not), so the sea moistened the air by nothing: over open sea the marine air was 0.004 of what it should be. On version 4 worlds it is the share it is (`weather.js seaShareScale`, the block's `CLW4`): over 1,902 open-sea points of Earth the humidity goes from 0.36 to 0.66 on average, the nimbostratus cover from 0.09 to 0.16 and the rain from 0.06 to 0.11 (and the dry-ground and lee terms, which were never meant over water, leave it). Versions 1 to 3 keep the clouds they had to the byte (a branch on the slot after the sums; `--against` main IDENTICAL), since it changes the clouds and the rain over every world with seas and so the wet ground under them.
Still weak: the ground's state is the eye's column's, faded out by its reach (from high up the snow ends in a ring 7 km round the eye); no rivers that flow as water, storm seas, splash flipbooks or lightning shapes yet (the TODO's last four); snow on rocks, plants and the models, and wet models, are not done; the forced states (`?wx=`) put rain under whatever sky the field has there (the `--real` pictures are the field's own).

**The near ground, seamless** (card only: `src/flight/gpu-ground.js` `crispVerts` / `packGround` `MORPH`, `gpu-ground-glsl.js` `crispTint` / `groundVS` / `ROCK_VS`, `render.js` `detail()`'s sink; `?seamless=0` gives the crisp look as it was before; `tests/near-ground-seamless.test.mjs`; pictures and numbers in `docs/worlds/near/seamless/`). The ground should show more of itself as the eye comes down, with no seams, no repeats and no jumps. Where it still did not (found with `tools/near-descent.mjs`, a log-spaced descent from the handoff to 2 m, and `tools/near-pops.mjs`, pairs of pictures a hair of movement apart taken across each place the mesh changes, against the same movement away from it):
- **The grain repeated.** The two grain textures are 64 x 64 texels read at a texel two pixels wide, so the same 64 texels came round every 128 pixels along the ground, at every height, and at the next scale (the octave crossfade) on the same lattice lines; on ice the cracks showed as a grid of dark blocks (`icy1-close-50m-old.png`). Now (view flag bit 16) each 64-texel tile of a scale is a **window of the texture at its own random offset, turn and flip** (hashed from the tile and the scale: the world's own texel lattice, so it holds across rings and cells), and four tilings, each shifted half a tile from the next, are blended by windows that are nil on their own tile's edges (raised to the fourth power so a crack or a pebble stays whole over most of a tile), the variance kept (`inversesqrt(dot(w, w))`): no seam, no washed-out grain, and no pattern comes round twice on a planet.
- **The meshes popped.** The grids' fineness steps by the height over the ground (`baseCell`: ten heights, 47 km, 24, 12, 5.9 km ... 184, 92 m, where the finest ring's cell halves or doubles and all its odd vertices appear or go), and each ring's window moves two of its cells at a time as the eye does (the ring beyond it holds the hole where it was). Either leaves the shape one detail different. Now the card does CDLOD's **geomorph**: each vertex carries the height and the smooth normal and river share its ring's coarser lattice has at that point (an odd vertex: the middle of the two even ones the coarser cell's edge or diagonal joins; the diagonal follows the mesh's own, so a fully morphed ring is the coarser ring's triangles exactly: `crispVerts` `hT` / `nT` / `rT`, STAT_TEXELS 12 -> 17), and the vertex shader slides to it by **its cells from the eye in the ring's own lattice**, none within 4.5 and all by 7 (a ring's rim is at least 7 cells from the eye, and the ring beyond begins at 4.5 of its own, twice as far: nested by construction), and for the finest ring also by its **height in cells**, none under 11.8 and all by 23.6, which are the heights `baseCell` brings a ring in at and swaps it out at, so the swap shows nothing (the ring held at the cap, 4 km a cell, is never swapped: no height morph). The coarser lattice's normals at the rim come from the world's relief at four ghost points a side (the mesh's own rim normals were one-sided: a shading line along every ring's edge). The CPU's back-face test is let through to 0.3 of edge-on in this look (the rings morph).
- **Scales were missing.** The octaves of detail stopped at 16 m, and the grain began at two pixels a texel: from 16 m down to the grain (at 5 m up, a texel is 1 cm) nothing. Added 4 m, 1 m and 25 cm octaves, each faded in by its own footprint (so none flickers: it is only worked where it spans a few pixels), and a **bump** on the pixel's normal from the octaves 25 cm to 256 m (a height by each octave's size, the normal found from screen derivatives), so the light finds the ground's detail as the eye can resolve it: shading grows in as color does.
- **The maps' texels showed.** Color comes from the 1024 x 512 map (49 km a texel on earth1; the 384 map's is 130 km), read bilinearly; past a few hundred meters up it is the same four texels across the screen. Now where the pixel is magnified past three texels the lookup is shifted by two smooth noises (up to 0.55 of a texel), fading out by 75 km up (the ball is drawn from the same map unshifted) and at the sea's shore (a land pixel must not read the sea's color).
- **Rocks, stones and plants popped in** at their reach (boulders 700 m, plants 170 m, stones 70 m) and from the far shape to the near (90 m, 22 m). Now they **grow out of the ground over the last quarter of their reach**, and the near shape's shoulders **slide onto the far shape's edges** over the last third of the near range (the facets' tints and the grain with them). Collision and `relief()` are untouched; the growth is in the card's drawing only (a stone 60 m from a free camera is drawn small while the rover's wheels, beside it, still meet it at full size).
- **Not done.** The coast is still the mesh's contour: continuous now (its heights morph with the rest, so it slides instead of jumping) and finer as the rings are, but not a per-pixel contour from the terrain function (the shader has the fine map's heights, a coarse stand-in for it). A shore vertex's sea depth is each ring's own rule (the deep floor at a shore, 6 m beside it), so a coast vertex differs a little between two rings.

Measured. **Pops** (`node tools/near-pops.mjs`; the roughest lit ground within reach on earth1 and rocky1; film grain off, so the same pose twice is the same picture to the last bit; a pair a hair apart across the height where the finest ring's cell changes (ten heights) and across the line a ring's window moves (the finest and the next two, at four heights), against a pair of the same movement away from it): the pair's peak 16-pixel block difference over the control's, mean and worst, before -> after: height crossings earth1 x1.23 / x1.66 -> x0.97 / x1.53, rocky1 x1.21 / x1.97 -> x1.02 / x1.64; window crossings earth1 x0.94 / x1.77 -> x1.00 / x1.71, rocky1 x1.14 / x2.32 -> x1.05 / x1.92 (their 99th percentile blocks: worst x1.72 -> x1.28 and x1.88 -> x1.14). So the pops the old meshes made were small on these worlds (the control moves as much as they do), the new ones are inside the noise, and what is left of the worst cases is localized (a few blocks: the shore, a rock). **The descent** (`near-descent.mjs`, 40 frames from 1.05 x the switch height to 2 m on a log scale, three worlds, before is `?seamless=0`; `docs/worlds/near/seamless/<world>-descent-<old|new>.png` the contact sheet, `<world>-diff-chart.png` the diff of each frame to the next with the heights `baseCell` changes at marked, `<world>-diff-<look>.json`): no frame is more than 1.3 x the median of its six neighbors in either look (before / after worst: earth1 1.15 / 1.25 at 14.6 km, where the sea's flat shallows cross the view, rocky1 1.12 / 1.11, icy1 1.05 / 1.10), and the mean difference of a frame to the next is a few percent higher after (icy1 +11%, rocky1 +11%, earth1 +3%): there is more detail to move. **Close shots** at 500 m, 50 m and 5 m at a low angle (`<world>-close-<m>m-<old|new>.png`). **Cost** (SwiftShader, `near-shots.mjs --time`, relative: its frame ms are the processor and the software card standing in for a card): rocky1 35.2 ms -> 38.5 ms (+9%), earth1 240.7 -> 208 (frames dominated by the sea and the clouds; the spread of a run is wider than the difference); the drawn triangles +6% to +38% (the culling margin: the card's depth test hides them); readbacks added: none, draws added: none. **Cities**: `merrow-city-<m>m-<old|new>.png` (the real game over Port Merrow's flat, 1.5 km to 20 m, 0.7 to 1.2 mean levels of difference from 1.5 km and 0.4 km up, none under 100 m) and the city dev page unchanged to the last bit.

Still weak: the pops the old meshes made were small to begin with on the worlds measured, so what the morph buys is by construction (a fully morphed ring is the coarser ring) and by the tests (`tests/near-ground-seamless.test.mjs`: the lattices nest, the targets are the coarser ring's own heights and normals), not by a large drop in a measured pop; the window of a ring beyond 7 of its cells is the coarser lattice (the outer eighth of each ring has half the detail it did); the map's shift is a fraction of a texel (the biome edges still stay where the map has them); the bump is the pixel's own, with no shadow from it; the processor's `ground()` and the parity scenes are as they were.

**Cliff faces and the seabed** (card only; `src/flight/gpu-ground-glsl.js` `crispTint`, `gpu-ground.js` `crispVerts` / `staticTris`, `world3d.js` `bedDepthM` / `floorAt` / `floorUnder`, `gpu-under.js` / `gpu-under-glsl.js` / `gpu-under-draw.js`, `render-post.js` `underOver`, `pilot.js` `devSubCam`; gates `?nearfill=0` and `?seabed=0`; `tests/seabed.test.mjs`, `tests/near-cliff-fill.test.mjs`; pictures `docs/worlds/near/seabed/`, made by `tools/seabed-shots.mjs`, the depth chart by `tools/seabed-profile.mjs`).

*The black cliff faces.* Cause (reproduced, not guessed): the crisp look's light was the star through `lsSunSoft` on the pixel's normal plus a starlight floor of 0.03 to 0.06 and **nothing else**: a face the star does not reach (a mountain's shadow side, any steep slope with the star behind it, the wall of a sunk shore cell) was lit by that floor alone, a few levels of 255, so it read as pure black against the lit ground beside it. Not the cause (looked at): back-face culling (the loose cull keeps a triangle to 17 degrees past edge-on, and a face seen from the front is never dropped), the rock color, NaNs (`normalize` is only ever taken of corner normals that are unit by construction), a missing skirt (the rings' rims are stitched; nothing shows the void), the haze. The picture is `tools/seabed-shots.mjs --only cliff`: a 200 m mesa with a 70 degree face (a settlement's level laid on the ground, `body.flats`, so the world's own relief function has a real cliff: no generated world has a face over 20 degrees) with the star behind it, before: the face is black (mean level 4 on the pixels that were dark, 32% of the picture under 12 on earth1, 23% on earth2); after: lit rock (mean level 35 and 46 on those pixels, nothing under 12). The natural steepest slopes (`slope` scenes, grade 0.2 to 0.3) are lighter by 6 to 10 levels (black pixels 5.9% -> 0 on earth1, 1.4% -> 0 on earth2). Now:
- **the sky's fill** (view bit 32): a face is given the *deficit* against level ground, `0.8 * max(0, litFlat - lit) * (0.55 + 0.45 up) * (0.4 + 0.6 day)`, tinted by the sky, plus its own share of the sky and the lit ground round it (`0.4 * tilt`, the slope's tilt from the world's up, by the star's height and less where the star lights the face): where the face is level the deficit and the tilt are 0, so **level ground, and the ball's own look at the handoff, are exactly as they were**; a world with no air has a fifth of it (a moon's shadow is dark, not black);
- **strata** in the bare rock: beds of about 2.7 m, 14 m and 83 m by the pixel's real height with the noise bending them, each its own lightness and warmth, a seam between the middle beds, a bed only where a pixel can show it; and steep ground now shows rock from about 13 degrees (`rks`), a stronger share the steeper;
- `?nearfill=0` gives the old light back (and, being the crisp look's, `?nearlook=0` too).

*The seabed.* The sea was a surface; the near mesh sank only a shore's water side. Now the terrain continues under the water, one function, `world3d.js` `bedDepthM(body, n)` (meters under the sea's level, null on land), `floorAt` (km, the solid ground: `relief()` on land, minus the depth under water) and `floorUnder(scene, p)` (the floor and the water over it under a world point, for a vehicle that will drive or collide on it; there is none yet): a world with plates has its own ground under the water (`seaBedAt`: shelves, slopes, abyssal plains, ridges and trenches, 5 to 8 km at the deepest on a big world: earth1 has 2% of its sea under 50 m, 5% under 200 m, 12% under 1 km, 64% under 3 km, a 7 956 m trench; earth2 a 7 996 m one), a **water world's floor is made** (`deepBedM`: a plain's swell, mid-ocean ridges, trenches, hills, scaled to the world's relief, 1.5 to 5.2 km mean, 1.9 to 6.2 km over Damian) and Damian's reef keeps its own shelf and falls away from its edge to the plain over 60 km, and a sea with no plates (a world drawn from a map) has a shelf by the distance to land (`shelfBedM`, a few meters at the beach, about 130 m at 18 km, the plain by 80 km). **`relief()` is unchanged: it holds the sea flat at its level, so ships, rovers, landing and floating are as they were**; the floor is a second answer, and on land the two agree (a test). `gpu-ground.js crispVerts(.., seabed)` puts every sea vertex of a ring at its floor's depth (a ring's stitched rim at the mean of its neighbors', so no crack), and `staticTris` no longer leaves the all-water triangles to the sea: the rings continue under the water to the horizon. The sea passes are untouched (they draw the surface by depth, nearer than the floor everywhere), so from above the water looks as before (`gpu-sea-glsl.js`'s depth-tinted shelf, the shallows' pale floor, the ball's: nothing here moved). The floor is lit and colored for what is over it: sand on the shelf, silt, then dark ooze with the depth, the star's light through the water by the path down to it (red first, `exp(-K d / sun)`) and the sky's fill straight down, a faint blue glow that the deep keeps; the air's haze is not laid on an eye under the water.

*From under the water* (round one, 2026-12-20: what it decides and draws is round two's now, below; `gpu-under*.js`, one full-screen pass over the one GPU frame, the frame's color and depth read, **0 readbacks**; only where the eye is below the sea's level of a world with seas, the card's sea wanted and the seabed on): **fog by depth and color absorption** (what the frame holds goes to the water's own color by the path through it, `exp(-c t)`: red in meters, blue in tens; the color is the light that reaches the depth the path lies at, blue-green at 20 m, near black below ~150 m); **the surface from below** (a ray that climbs to the sea's level before it meets anything sees the underside: a Snell window 48.6 degrees round the zenith, the sky and the star refracted in, Fresnel's share, a ripple that wobbles its edge; outside it total internal reflection, the water's own color); **light shafts** (twelve samples a ray, the star's light through a moving caustic net at the surface above each, scattered toward the eye, fading with depth; jittered per pixel and frame). The surface is the mean sea's level (no waves from below), the water's optics are two sets of constants (a water world's clearer). **From just above the surface** nothing was added: the near sea already shows the floor by depth (shelf colors to 90 m, README "The sea's shelf"). **A way to look**: `?subcam=<m>` on the page address, or `__pilot.devSubCam(depthM, pitchDeg)`, puts the free camera that many meters under the sea where it is (once; only over a world with seas); no vehicle.

Pictures (`docs/worlds/near/seabed/`: `<world>-strip.png` a row each of before and after for the scenes cliff, slope, shelf (290 km), shallows (500 m up), surface (3 m), under20, under200, looking-up, floor; every picture at full size as `<world>-<scene>-<before|after>.png`; `depth-profile.png`: the floor from a coast to 450 km out on earth1, earth2 and Damian). The "before" is `?seabed=0&nearfill=0`, where an eye under the water sees the ball from inside it. Cost (SwiftShader, relative: `tools/seabed-shots.mjs --time`; the ground pass over sea scenes 4.9 ms -> 8.4 ms on average (1.7 x: the sea's own triangles, 1 100 to 1 900 -> 5 100 to 6 300, are drawn now), over land the same; the whole frame is within the run's noise (+-20%); the underwater pass is one full-screen draw, 0.1 to 0.8 ms of the processor's side; **readbacks added: none (0 a frame)**. On the processor side, building a ring's statics costs more over sea (`crispVerts`: 1.6 -> 5.8 ms a ring on earth1, 0.5 -> 4.1 on Damian, once a ring: the eye's fine ring is rebuilt every two cells it moves, about every 6 m at the surface). Damian, Blackwater's storm and the coast and shelf parity: `tests/gpu-sea.test.mjs`, `gpu-storm.test.mjs`, `gpu-coast.test.mjs` and `tests/near-shelf.test.mjs` pass unchanged; the sea passes were not edited. Still weak: see `docs/TODO.md`.

**The planet generator** (terrain version 4: `?terrain=unified&terrainv=4`; `docs/terrain/planet/README.md`). On version 4 a generated plate world's crust has an age (the sea floor sinks as the root of its age away from its ridge, the old cratons lie lower), its hotspot island chains run along their plate's motion, and a living one gets a climate worked out once (a 192 x 96 map: the temperature by latitude, height and how far the sea's air reaches, the prevailing winds, rain carried off the sea and wrung out by ranges, with rain shadows in their lee) and thirteen biomes from it, which paint the map (the ball, the near ground and the ground's materials follow), place the deserts, set the snow line and weight the rivers' flow. Authored worlds and versions 1 to 3 are unchanged; a world's record may opt out (`landforms.planet: false`) or in. `node tools/planet-maps.mjs` draws the plates, crust age, climate and biome maps; `node tools/planet-shots.mjs [--realgpu]` the orbit and ground views; `node tools/planet-cost.mjs` the processor's costs. Checks: `tests/planet-gen.test.mjs`, `tests/planet-rivers-dunes.test.mjs` (fixed after the first card run, docs "Fixed": version 4's deserts showed ruled stripes, the sand material's ripple tile blown up by its coarse scales, now kept to its fine scales on version 4's ground, and its transverse dune fields now wander in spacing and break per crest; the rivers missing from the orbit views were a map made before the drainage was done, which now waits for it).

**The materials' ruled tiles on versions 1 to 3** (`docs/terrain/mat-stripes/README.md`). The same stripes showed on Earth's deserts (sand) and on every world's snow (Antarctica, by Mars's cap): there sand's and snow's coarse scales now come from a noise tile (dirt's brightness, at half and a third of its contrast), their finer ripples kept; on by default, `?matruled=0` draws them as before. Heights are untouched. `node tools/mat-stripes-shots.mjs [--realgpu]` takes the before and after pictures; `tests/mat-ruled-coarse.test.mjs` measures the stripes gone on a processor model of the card's scale stack.

*The underwater view, round two* (2026-12-26; card only; `gpu-under.js` / `gpu-under-glsl.js`, `render-post.js underOver`; `tests/underwater-view.test.mjs`; pictures `docs/worlds/near/underwater/`, made by `tools/underwater-shots.mjs`). **What happened before** when a camera (the ship's chase or cockpit view, the Beetle's, the walker's, the free camera) dipped under the water: the pass went by the sea's MEAN level, so in a trough (the eye in the air but under the mean) the whole frame was drawn as underwater fog, and under a crest over the mean nothing was drawn (the sea pass's mesh seen from beneath, a flat slate band); a camera riding the swell flicked between the two, and there was no waterline at all. Now:
- **Under the waves, not the mean level**: the eye is under the water when it is under the sea's surface where it is NOW (`sea.js seaSample` at the mission's time: the trains and the wind sea's biggest waves, what the flight floats on).
- **A clean waterline**: the camera is a lens in a small dome (`DOME`, 18 cm). Where the surface crosses the dome the frame is split along the line the waves draw across it (each pixel's own start on the dome over or under the surface there), anti-aliased over a pixel, with a thin meniscus (a bright film over the line, its dark underside below). Over the line the frame is the air's as drawn. Where the drawn waves (the whole spectrum) stand a few cm over the processor's surface, so the frame along a climbing ray meets the sea's mesh from under it, that pixel is water too. Clear of the dome either way the frame is wholly the air's (the pass is not drawn at all) or wholly the water's. Nothing is remembered from frame to frame, so a camera crossing the surface goes through the split smoothly and never flickers.
- **The surface seen from below**: a ray from under the water meets the WAVES, the sixteen biggest of the sea there (the swell's trains and the wind sea's top waves, laid out round the eye, their sum at the eye the processor's height; a capillary ripple by the wind on top). The search along a ray takes the eight tallest (Newton's steps climbing, a short march and halving near the surface); the facet's normal takes all sixteen. Each facet is a waving mirror: total internal reflection outside Snell's window (the water under it, darker looking down), the sky and the star refracted in inside it (Fresnel's share), the star's disc and glow broken up by the facets, and a caustic shimmer of the focused light. The water's underside now stands in the depth, so the star's glare (drawn after the frame by depth) no longer shows a second, unrefracted star under the sea: the star is seen only through the window.
- **The water**: each ray's light is the single scatter of the light at its depths (the star's and the sky's by `exp(-Kd z)`, the beam's by `exp(-c t)`: red goes first, then a blue-green fade), toward the water's own color. That color is the world's: its liquid (`liquid.js`), its type (a water world's open ocean clearer), its palette's shallows (`celestial.js typePalette`: Damian's teal against an Earth's blue), and a shallow floor makes it murkier and greener (Jerlov's coastal water against the open ocean's). **The deep is pitch black** (the owner's decision, `claude_review/` oceans spec 4.2): no light of the star's or the sky's below the depth where the blue's share is under 1/1024 (`blackDepthM`, about 500 m with these optics). The old pass's faint blue floor of light is gone.
- **The seabed lit by caustics**: what stands in the water (the floor, a rock, a hull) gets the star's light focused by the waves above it, a crossing net that moves, sharp near the surface, softer and fainter with depth, gone by about thirty meters, on faces turned to the light (the face's normal from the frame's own depth), faded out where the net would be finer than a few pixels. The floor darkens with depth through the ground pass's own shading and the water's path.
- **Light shafts** as before (twelve samples a ray), now cast along the star's light bent into the water and cut off in the pitch-black deep.

Deterministic (the mission's time alone), **0 readbacks**. Sound is not touched (no muffled-audio hook yet). **Above the water every picture is the same to the byte**: `tools/underwater-shots.mjs` holds the game still (the clock stopped inside each frame, the mission's time set to one moment, the film's grain off since it moves every frame), so the same tree draws the same bytes twice (checked), and `--against before` compares the above-water scenes (air 500 m up, surface 3 m up, coast 60 m up) with a checkout of main: all six (Earth and Damian) identical. Cost: on the processor `planUnder` is 0.005 ms a frame away from the water, 0.25 to 0.3 ms within a few meters of it or under it (the sea sampled at the eye, the sixteen waves picked). The pass alone, 320 x 180 on SwiftShader (`--bench`: its own frame, the card waited for by a pixel read, a measurement's sync the game never makes): 8.2 ms deep and level, 12.3 ms looking up at the waves, 8.7 ms at the waterline, against the old pass's 5.5 and 3.7 ms; the processor standing in for a card, so on a real card a few hundredths of a millisecond (not measured here: `--realgpu` is the owner's run). The whole frame's time in SwiftShader (550 to 800 ms here) does not show it over the run's noise.

Pictures (`docs/worlds/near/underwater/`): `<world>-<scene>-after.png` for every scene, `<world>-<scene>-before.png` for the scenes under or at the water (main as it was), `<world>-strip-<before|after>.png` the underwater scenes in a row (shallow 3 m, mid 15 m, deep 80 m, up (6 m looking up toward the star), floor (4.5 m over a 7 to 10 m floor), and the waterline wl+8, wl0, wl-8: the eye 8 cm over, at and 8 cm under the WAVE surface at it). Worlds: `earth` (real:sol, the golden run's Earth, a coast found on its sunlit side) and `damian` (Damian 1020's reef, a moment found when its star stands high: its day is ten of ours). Run `node tools/underwater-shots.mjs` (`--realgpu` on the machine's own card, `--only`, `--worlds`, `--root <a checkout> --tag before`, `--against before`, `--time`, `--bench`).

## Tamsin and the city generator

**Tamsin** is an Earth-like world put into Mavis 1102's system by hand (`src/space/authored.js`, `TAMSIN`, after everything the generator made, so no saved game or position moves). Its orbit is worked out from the star's luminosity: the habitable zone is 0.95 to 1.37 AU times the square root of it, and the world goes in the widest gap in that zone between the orbits already there (`tamsinOrbitAU`), near 1.03 times the root, so it crosses none of them. Mavis's star is a dim red dwarf (about 0.009 solar luminosity), so the zone is close in: Tamsin is at 0.096 AU (a 19-day year, 284 K, 1.04 Earth masses, 1.01 Earth radii, 1.02 g, a 25.2-hour day), with thick breathable air, oceans and land, and life. It is a generated-style `earth_like` body (the game's own Earth-like look, seas and plants), kept out of the generated stations' and bases' choices. **Port Merrow** is its port and city, on dry ground at least 8 km from any coast (the world's relief is leveled over the whole city, `siteOf`, so towers and pads stand level): 3.8 million people, a rich world (economy 0.92), with the Selleth, Mhuun and Oru living in it. It is the last base `basesIn` lists for the system.

**The city generator** (`src/city/`) builds any settled world's city from its numbers (`city: { pop, economy, seed, peoples, palette }` on the base) and the ground under it; Port Merrow is the first. `gen.js` `planCity` is pure and deterministic per city (a seeded plan in the port's frame, meters, `x` north, `y` east): a street grid (96 m blocks, 18 m streets) over a disc round a point 0.5 km out from the port (`cityRadiusKm`: 0.9 km for a thousand people to 6 km at the most; Merrow's is 3.16 km), districts by distance and angle: a **core** of towers on podiums (up to about 330 m, the tallest in the middle, taller for a bigger and richer city), **mid-rise** blocks, an **industrial yard** in a wedge (low sheds, a few stacks) and **housing** out to the edge, thinning toward it, with a few parks. The port's field (the pads and 140 m round them) is kept clear. About 7,600 buildings, 3,100 signs and 340 red beacons for Merrow, as records of 12 floats, sorted into 384 m tiles with two levels of detail each (every building whole; or the tall towers and a merged block per quarter tile). Hooks left for the city's life: `streets` (the grid), `entrances` (a door for each low building: index, x, y, facing), the districts and tile counts.

**On the card** (`src/flight/gpu-city-draw.js`, a pass of the one GPU frame after the models, through `render-post.js` `cityOnCard`; the processor draws none, and from orbit the city's lights are the lights' pass's, job 3 below): one program, one box mesh, the whole city's records sent once (about 630 KB and a 4 MB sign atlas on the first frame, nothing after) and per frame only the uniforms and one instanced draw a visible tile (`view.js` `drawList`: tiles culled by the view, lod 0 within 1.4 km, lod 1 to 20 km). Zero readbacks. Everything about a building's look is in the fragment shader, from its record and the face's coordinates: the **windows** are a grid of 3 m by 3.4 m cells, each lit or dark by a hash of the building's seed, face and cell against the star's height over the city's horizon (`sunLit`: they come on at dusk, staggered; about a quarter are "late" and stay on until the star is 0.2 up; none by day), lit in the city's palette (`palette.js`: Tamsin's own is amber and warm white with a few cool and pink ones, over pink, teal and gold neon), with shopfronts on the street floor; far off the pattern fades to the facade's average light (patches of lit and dark), so nothing shimmers at 320 x 180. **Roof trims** (neon edge lines on some rooftops), **corner lines** and **crowns** on some towers, **banded stacks**, **red aviation beacons** on the tallest (blinking, seen by day too), pavement with streets, dashes and lamp pools, parks. No plants or boulders stand in a city (`render.js` detail).

**Signs** (`signs.js`): shop and tower signs in a 5 x 7 pixel font, text mixed as in a real port city (Japan's streets are the model): Latin names made up for the place ("HALCYON NOODLE", "EMBER SALON"), katakana, a few kanji, Cyrillic and Greek words, and the other peoples' own scripts (a glyph for each letter, made from the letter and the people's style: Oru in blocks, Selleth in sweeps, and so on: `ALIEN_STYLE`), only where the city has those peoples. Each alien sign carries its plain reading (`translated`) in a slot of its own, and the card shows that one in place of the script when the frame is given `o.translate` (the hook for the Parley earpiece, `aliens/tongue.js` `understands`; not wired to the player's kit yet). Signs glow in the neon at night and are painted by day. Everything is original.

**Tamsin's ground and its coast (2026-12-20).** Tamsin had no plates (every authored world was left out of `hasPlates`), so its seas came from the old painted map while its land stood on the old noise: the sea's edge and the land's height did not know each other, the land beside the water stood 900 m and more over it, and Port Merrow was put on whatever ground the seed gave (1,715 m up, 397 km from the nearest sea). A ship skimming the sea and meeting that coast was pushed up the cliff by the ground contact (`craft.js groundContact` lifted it to the ground whatever the depth): the "teleport onto the plateau above the clouds". Now Tamsin (and only it of the authored worlds with no look of its own) gets plates like any generated world, so its coast is the contour of its own ground; `rawRelief` lets the small scales' noise die out toward the smooth map's sea level (within 0.06 of the relief of it), so land meets water at a few meters on every plate world (before: up to 0.07 of the relief, 550 m on a 7.7 km world, in one step); a port city (`portGround` in `world3d.js systemScene`) is placed on ground under 60 m with the sea 10 to 40 km off (Port Merrow: 24 m, sea 12 km); and the contact treats ground that rises more than 30 m plus two steps' travel in one step as a wall: the craft stays where it was, bounces off and the cockpit says so, never lifted onto the ledge. `tests/tamsin-coast.test.mjs`; the walk from the port to the shore: `node tools/tamsin-coast-log.mjs` (before/after in `docs/worlds/tamsin-cliff/`, biggest step between 500 m samples 928 m before, 6 m after; shots `before-*.png`, `after-*.png`).

**Checks.** `tests/city-generator.test.mjs` (Tamsin's orbit and zone, nothing else moved, determinism, districts by size, the port's pads clear, buildings on the ground, the windows' lighting by the star and that the shader's thresholds match, the signs' scripts and glyphs, beacons, the draw list's culling and levels). The pictures and the card's numbers: `node tools/city-shots.mjs [--out docs/cities]` (page `dev/city-shots.html`, headless Chromium on SwiftShader; it takes the shots in `docs/cities/` and writes `numbers.json`: the city pass's draws, triangles, instances, the frame's readbacks with and without the city, the frame time with and without it; on a software card the times are the processor standing in for a card).

**City life** (job 2; `src/city/life.js`, drawn by `src/flight/gpu-city-life-draw.js` right after the city's own pass, from `render-post.js cityOnCard`; card only, `o.post.cityLife === false` leaves it out). Everything is boxes: `CityLife.frame(t, hour, eye)` fills one `Float32Array` (12 floats a box: place and yaw, size and kind, color and glow) and the card draws it as **one instanced draw of the unit box**, the boxes uploaded each frame (an upload of 120 to 220 KB, never a readback; the frame's readbacks are what they were without it). Kinds: lit boxes, *lights* (unlit, grown in the vertex shader to stay a pixel or two wide at any distance, so a far headlight is a speck and not a hole) and *ad screens* (their text from an atlas of the signs' own glyphs). The local **hour** comes from the star (`hourOf`, `site.js siteHour`: noon when the star crosses the port's meridian) and the **clock** is the frame's `o.t`.
- **Ground traffic.** Cars, vans and trucks on the street grid's lanes (right-hand), `Traffic`: a lane-following simulation on a fixed 0.25 s step (drawn extrapolated between steps), Krauss car-following (`safeSpeed`) behind the leader or the **stop line** of a red signal (each intersection has a 44 s cycle, its own offset: `signalGreen`; a car too close to stop goes through), a turn or straight on at each crossing (toward the middle in the morning, out in the evening). Queues and jams are the result: nothing is scripted. **Density follows the hour** (`density`: two rush hours, a lunch, a quiet night) and the district (spawns weighted core > mid-rise > housing, slower in the core). Fully simulated only within `SIM_R` = 330 m of the player (cap `CAR_CAP` = 520; headlight pools drawn within `POOL_R` = 170 m); beyond that **statistical**: light specks sliding along the far lanes out to `FAR_R` = 3.2 km (cap `FAR_CAP` = 560, a pure function of the seed, clock and hour). **The player's rover** (the eye lower than 4.5 m, `SEP_ROVER`) is a wall on its lane: cars stop 2.4 m short of it and go on when it leaves (a flying player is not one).
- **Air traffic.** 70 flying cars and 10 shuttles, each on a precomputed cycle of five legs over the street lattice (an L: along one street, then the other), on **four sky lanes** by heading (120, 142, 164 and 186 m; the shuttles 70 m higher), nav lights (red left, green right, a white strobe), built whole within `AIR_NEAR` = 1.6 km and a blinking light farther, out to `AIR_R` = 6.5 km, at most `AIR_CAP` = 90. **Separation:** one pushed within `SEP_R` = 70 m of the player's ship is moved out to that radius. **Ships at the port:** a landing, a stay, a lift and a climb out on each pad, a cycle of about four minutes a pad (a fifth of the cycles it is empty), the hulls from `flight/traffic.js CLASSES` (their sizes and tints), engine glow while it thrusts, a landing light's pool, legs near the ground, a ring of pad lights chasing round each pad, a ground crew when it is down.
- **Rail.** A monorail loop on the street lines beyond the port's field (6.9 km for Merrow), 14 m up on a girder with a neon underside and a pillar every 48 m, six stations, three trains of four lit cars on a **timetable** (`buildRail`, `trainAt`, `arrivals`): dwell 18 s, run between stations (eased), a cycle of 540 s and trains a third of it apart; three run in the rush, two by day, one at night (`trainsRunning`). Drawn within `RAIL_R` = 2.6 km.
- **Pedestrians.** Each door of the city's `entrances` (moved to the sidewalk of the nearest street) has people (70 a core tower, 40 mid-rise, 20 housing), each with **a day** (`tripsOf`: a seeded list of walks): to work (the core, mid-rise or the yard, within 380 m) between 06:55 and 08:25, perhaps a lunch walk to a park or a shop, home from work or on to the core's bars between 17:48 and 20:00 (and home after 21:24), and a tenth are night owls out between 20:48 and 03:00. The walks are L-shaped on the sidewalks; a person's place is a function of the hour (`pedAt`), so nothing is stepped. Only within `PED_R` = 170 m of the player (cap `PED_CAP` = 240), each a few boxes (legs that swing, a torso, a head); beyond that nothing is drawn. The port has concourse walkers along the terminal's front.
- **Workers and rigs.** A crane (a tower, a turning jib, a counterweight, a blinking hook light) in 16% of the yard's sheds' lots and a loader between each pair of pads, with figures in hi-vis beside them and a welder's spark, drawn within `WORK_R` = 700 m.
- **Ad blimps.** Three, drifting at 7 to 9 m/s round a five-point route at 0.36 to 0.72 of the city's radius, 185 to 240 m up, with glowing screens on both sides cycling through twelve ads every 9 s (six for the off-world colonies, six in the signs' mixed scripts and the peoples' own, `adTexts`).
**Determinism.** The air, the rail, the people, the ships and the blimps are pure functions of the seed and the clock. The cars are a simulation: the same start and the same calls give the same cars bit for bit (`tests/city-life.test.mjs`); a jump of the clock or a long gap restarts them round the eye (seeded from the minute and the eye's 50 m cell, filled and settled for 28 s).
**Checks.** `tests/city-life.test.mjs` (traffic stays in its lane and queues behind a red, a car stops for the rover, the density by hour and by district, pedestrians' routines ending at doors, the timetable, the caps by distance, flyers' separation and layers, ships and blimps, determinism). Pictures (`node tools/city-shots.mjs lifeStreet lifeJam lifeAir lifeRail lifeBlimp lifePort`, numbers in `docs/cities/numbers-life.json`): `docs/cities/lifeStreet.png` (a night street with cars and a walker), `lifeJam.png` (the morning rush: a queue), `lifeAir.png` (flyers' lights over the core), `lifeRail.png` (a train over a street), `lifeBlimp.png` (an ad blimp), `lifePort.png` (a freighter landed on its pad). **Cost** (SwiftShader only, no real card; the times are the processor standing in for a card): the life is **one draw, 2,500 to 4,600 boxes (30,000 to 55,000 triangles), 120 to 220 KB uploaded a frame, one more pass in the frame, no change in the frame's readbacks** (1 or 2, as without it). The simulation's own CPU time: about 1 to 3 ms a frame (15 ms on a first frame, which fills the disc). Frame times (median of five, with the life / the city alone / no city): street 67.5 / 45.5 / 27.5 ms, jam 68.4 / 48.5 / 31 ms, air 61.3 / 48.4 / 32 ms, rail 59.9 / 48.8 / 36.6 ms, blimp 29.1 / 22.5 / 16.3 ms, port 54.5 / 47.7 / 35 ms.
**Rough, and for a decision.** The ground cars are boxes with lights, not models (no wheels or turn signals; they turn with a slight pop in their yaw); nothing yet reacts to the player's ship on the ground beyond the rover rule, and cars do not give way to each other in an intersection (the signals keep them apart; a turning car can overlap for a moment). The pedestrians are tiny figures: at 320 x 180 a walker is two or three pixels, so they read as moving flecks at street level (the pilots' sprite sets were not used: they are for the racing venues and are not in the repository's card path). The ad screens show the same ad on both sides. There is no sound yet (job 4) and no walkable interior (job 5).

**City lights, smog and haze** (job 3; `src/city/lights.js`, `src/flight/gpu-lights-draw.js` and `gpu-lights-glsl.js`, the window impostor in `gpu-city-draw.js`, the far level in `gen.js`; card only, `o.post.lights === false` and `o.post.smog === false` leave them out; `tests/city-lights.test.mjs`).
- **Night lights at every scale.** A world's lights are a short list of **sites** (`lightsOf`: a body-fixed direction, a reach, a power, a highway to the next bigger site): its ports (a generated city is a site flagged `geom`; any other settlement gets lights scaled by its people and its economy, `portPeople`, `powerOf`), and for a world with people a seeded **scatter of metros and towns over its land** (`worldPeople`: Tamsin's own numbers; Earth's, 8.2 billion, no real-city data; others only their ports): sizes in a Zipf's order from the people, the temperate belts the most, never sea or ice, a desert town now and then (the world's own map, `site.js groundKindOf`), each joined by a highway to the nearest bigger one over dry ground (six samples along the chord). Tamsin has 63 sites (Port Merrow and 49 towns), Earth 128, the Moon's base one. A town is a point and a size until the world wants it: `townPlan(site)` is the `planCity` input for it (the same town every time). One pass over the picture (`drawLights`, `gpu-lights-glsl.js`) adds them: **it finds each pixel's surface from its depth alone** (the eye plus the ray times 1/iz, in the world's radius), so the one pass lights the worlds' ball from orbit, the ground's terrain and the ocean's water the same, with no change to the worlds', ground's, sea's or ocean's passes, and a ship in front of the world is left alone. A site is a glow bright in the middle and dimmer in its housing, a highway a thin line, both at least a pixel or two wide (energy kept: a far town is a dim dot, not nothing); near the ground (under about 100 m a pixel) the glow breaks into lit 30 m cells, as many as its brightness says. **The terminator is the windows' own rule** (`windowShare`: occupancy times 0.75 of the dusk ramp and 0.25 of the late one, the star's sine 0.10 and 0.20 over 0.22), warm in the city's palette. A generated city's own geometry draws near it: its lights blob fades in from 12 km to 20 km (down from the orbit's exposure) as its windows' impostor fades out, so the approach is continuous (a sweep of the picture's total light from 34 km to 3 km moves 21% a step at the most, 6% across the 20 to 12 km crossing: `window.cityShots.sweep`).
- **The mid-distance hole.** The far level (past 1.4 km) is now one box a **block** (96 m: the street grid's rhythm stays; a block of one building is that building; the tall towers kept; flag `FLAG.merged`), not one for a quarter of a 384 m tile, and the far windows are an **impostor**: coarser and coarser cells as the pixel grows (two levels blended, a mip's way), each lit at full strength with the chance `p` and dark otherwise so that `p` times the strength is exactly the near windows' lit share (`occ x (0.75 dusk + 0.25 late dusk)`, the same rule), in the windows' palette (the mean of its pick's weights), over the share of the wall glass takes (0.336), sparkling up to about 40 m a pixel and smooth beyond. `tests/city-lights.test.mjs` samples the near rule and checks the impostor's mean against it.
- **Smoke.** The industrial yard's stacks (111 for Merrow) each carry 12 puffs (1,296 instances, **one instanced draw of quads**, the stacks sent once and the puffs placed in the vertex shader from the clock), 44 s of life: rising, bending to the city's wind (3.5 to 7 m/s from the plan's seed), widening to 43 m, a noise-shaped soft disc shaded away from the star (a rim where the star is behind it), a dirty gray-brown by day, dark and lit from below by the city's amber by night; alpha-blended over the frame, depth-tested against it, leaving the depth alone. I wrote it as the city's own pass (`drawSmoke`) rather than reuse the racing smoke's haze pass: that one is per-race, takes a puff list from the processor each frame and lives in the racing files.
- **Haze.** Over each big city (`hazeOf`: none under about 200,000 people) a dome, a gaussian across (1.1 of the city's lit reach) and an exponential up (900 m), its optical depth marched in twelve steps along each pixel's ray up to the surface it meets (or out of the dome, so the sky is fogged too): brownish by day (the star's scatter), the city's own amber glow by night; from altitude it is a glow at night and a brown wash by day, and **inside the city the same dome thickens the distance** (`hazeInside`). The four nearest domes are carried.
- **Cost** (SwiftShader only, no real card: the times are the processor standing in for one): the lights are **one pass, 0 readbacks added, `syncs []` where the frame was on the card already** (orbit and Earth: 0 readbacks, 1 upload; the descent's and the street's `worlds pw (cpu)` and `sea` syncs are what they were without it), a 10 KB uniform block sent each frame (the sites, 4 vec4 each, and the domes), no texture; frame time with and without the lights on this software card: orbit 18.7 / 7.2 ms, terminator 16.1 / 7.8, Earth 15.8 / 5.2, 50 km 52.6 / 41, 10 km 75 / 56, 3 km 92 / 68 (the pass is a full-screen loop over up to 160 sites on a processor standing in for a card; the sites are culled in the loop by a cap round each and its highway). The smoke adds 0.3 to 1.2 ms of JS and one draw. Numbers in `docs/cities/numbers-lights.json`.
- **Pictures** (`node tools/city-shots.mjs lightsOrbit lightsTerminator lightsDescent50 lightsDescent10 lightsDescent3 smogDay hazeDusk hazeInside earthNight`): `docs/cities/lightsOrbit.png` (Tamsin's night side from orbit), `lightsTerminator.png` (the lights fading on at the terminator), `lightsDescent50.png`, `lightsDescent10.png`, `lightsDescent3.png` (the descent at night), `smogDay.png` (plumes by day), `hazeDusk.png` (the dome at dusk), `hazeInside.png` (in the city at dusk), `earthNight.png` (Earth's night side).

![Tamsin's night side](docs/cities/lightsOrbit.png)
![Earth's night side](docs/cities/earthNight.png)
![Smoke plumes by day](docs/cities/smogDay.png)

**Rough, and for a decision.** Tamsin's one big sea and small land leave its orbit picture with a single bright cluster (the other metros are on the far side); the sites' sizes are a Zipf's guess, not a map of Earth. Clouds do not hide the lights (they are in the ball's color, and the pass knows only depth). The smoke's puffs are unsorted (a few overlap wrongly) and at night read as faint amber streaks. The lights' pass is a full-screen loop (cheap on a card, 10 ms on the software one); a box round the world's disc would cut it in orbit. A town has no street-level geometry yet (it is lit cells on the ground). Not tried on a real card.

**Streets and street life** (stage S; `src/city/streets.js`, `people.js`, `figure.js`, drawn by `src/flight/gpu-street-draw.js` after the city's life, from `cityOnCard`; card only, `o.post.cityStreets === false` leaves it out and `o.post.cityFolk === false` leaves out just the people). The street grid is turned into streets, a cell at a time (an intersection, the two segments and the block that start at it), generated on demand, cached, and the same every time for a seed.
- **The road.** Asphalt, a curb and a 2.8 m sidewalk either side of every street (curb at 6.2 m from the middle line, the block's edge at 9), zebra crossings and stop lines at both ends of every segment, a dashed lane line (a solid one on an arterial, every fourth street, which also gets a raised median with shrubs and small trees), tactile curb ramps, manholes, corner sidewalks, bollards at the core's and markets' corners, and street name posts (two panels, mixed scripts from the same sign font). Puddles are generated per segment and drawn when `o.post.wet > 0.25` (the weather hook is not built yet: nothing sets it).
- **Green.** Grass verges and hedges in front of mid-rise and housing blocks, as wide as the buildings leave (checked against their footprints), street trees in rows (broad, slim, palm and conifer by district and the city's climate, sized by district: slim in the core), planters, medians; parks get a lawn with crossing paths and a jogging ring, a plaza with a lit fountain, flower beds, 20-odd trees, benches and path lamps.
- **Furniture.** Streetlights staggered along every street (cool in the core, white in the markets, warm in the stacks, sodium in the yard) with a soft lamp pool of light on the ground under each (added onto the ground by the card, one uniform brings them on at dusk), benches, bins, hydrants, utility boxes, vending machines with lit panels, food stalls and carts (awning, a lit sign from the signs' atlas, a glow on the ground, steam), bus stops (shelter with a lit panel, a sign pole, a waiting line), parked cars in the bays the buildings leave and scooters at the wall, club doors with ropes. Litter: more in the markets, the stacks and the yard than in the corporate core.
- **Draw.** Each cell's records are uploaded once and kept (a cache of 200 cells), drawn instanced in three layers: big things within 300 m, small ones within about 240 m (cell middle within 170 m plus the cell's reach), the lamp pools within 260 m at night. The frame's moving things (people, buses, carts, dogs, litter, steam) are one more buffer uploaded each frame. No readbacks.
- **People.** `people.js`: each person belongs to a use slot of a cell (a bench's seats, a stall's counter and queue, a stop's shelter, a bin, a door's smoking and chatting places and shop windows, a club's crowd, the lawn) and a cycle of that spot; whether they come, their look, how long they stay and where they walk in from (a corner of the segment, a door, a park gate) are a function of the seed, the slot, the cycle and the hour, so there is no state. They eat at stalls (lunch and supper), queue, sit, wait at stops, smoke, talk in groups, look in windows, drop things in bins, sit on the lawn, and fill the club doors from about 21 h; vendors tend the stalls that are open; joggers run the park's ring at dawn and in the evening; dog walkers pace a quiet street; a cleaning crew (two people in hi-vis and a cart) sweeps a segment one side up and the other back, and the litter on the side they have passed is gone (`litterPresent`: it lands at its hour, and stays until a crew pass reaches its place); delivery vans stand at doors in the markets and the yard in working hours with a worker carrying boxes. **Buses** run on a timetable on every fourth street, out and back, stopping at every third segment: the people at a stop arrive before each bus, wait in the shelter or the queue, board at the bus's door when it stops and others step off; **the cars of the traffic simulation queue behind a stopped bus** (`Traffic.obstacles`, the only change to the simulation). Figures are 8 to 17 boxes (`figure.js`: legs, torso, arms, head, hair, a bag; poses sit, stand-eat, queue (some with a lit phone), walk, jog, talk, smoke (a lit ember), crouch, carry, drop, tend, lawn) and replace the old four-box pedestrians too.
- **Caps.** People within 150 m (at most 280 drawn), litter within 120 m, buses within 340 m, 6 dogs, 9000 moving boxes, 60 cells.
- **Checks.** `tests/city-streets.test.mjs` (props on sidewalks and never on a road or in a building, lamp and tree spacing, litter by district, people on their slots' spots, activities by hour, determinism, caps, buses and queues, the crew clearing litter, the figure poses, the card's record kinds). The shots: `node tools/city-shots.mjs --out docs/cities stDay stNight stPark stBus stMarket stClub` (`docs/cities/st*.png`, numbers in `numbers-streets.json`, taken on SwiftShader, a processor standing in for a card: the counts are the game's, the times are not).
- **Left rough.** No trams yet (the stops are bus stops; the median of an arterial is planted, not rails). The player's ship collides with buildings and the monorail (see "City collision" below) but not with street props, signs or beacons (traffic's lanes at 120 m and up keep it above them). Props are boxes (no round poles, canopies are stacked boxes); a person pops into view at the edge of the 150 m reach and a visitor's walk is a function of the hour, which moves in real time, so a walk across the street takes real seconds; interiors are not here (doors are places people come out of and go back into).

### Gas giant cloud racing

Races in your own ship round the aerostats over Mavis 1102 (`docs/cloud-racing/`: the design, the numbers, the pictures). Land on a pad of Sagan Spire or the Huygens Carrier: the docked menu's **RACING** row opens the racing hub on their cloud race and its free time trial (the board has them too). Enter starts it (no craft to choose): the docking computer lifts you off, you fly to the start box behind the first gate (marked on the view) and hold under 90 m/s, and the lights come. Then every gate in order and the start gate again: the Spire Drop's ring of gates hung on cables between the four pad platforms and the one under the intake funnel, or the Keel Run's gates over the carrier's bow, deck and stern; the dive through the haze to the top of the main cloud deck; a ribbon of fast air downwind (TAILWIND) and another upwind (HEADWIND: climb out of it, arc back down through the next gate); two gates inside the deck where strike cells charge (LIGHTNING on the HUD, violet filaments up the column) and strike (3 s on your time if it catches you); back up to the station. Crossing the start gate before GO costs 5 s; a gate counts only through its ring. Up to five rivals fly the line at the ship's own limits. The finish card shows the field and the venue faction's league (every race with a field now counts in its faction's league: `src/flight/racestandings.js`).

- Code: `src/flight/cloudtrack.js` (the courses, the streams, the strike cells, the board's events), `cloudrace.js` (the race, on `race.js`'s bookkeeping), `cloudmesh.js` (the gates, drogues, charge filaments and stream chevrons), `cloudhud.js` (the HUD beside the ship's, its column stepping over the pitch ladder's markers wherever the nose is), `src/ui/pilot/cloudrace.js` (the pilot's side).
- Developer: `?cloudrace=sagan|huygens` on the game's address (`&rivals=0..5`, `&auto=1` a stand-in flying the ship round the line, `&laps=n`, `&mode=hub` the racing hub there, `&mode=pad` only set down). Pictures: `node tools/cloud-race-shots.mjs [--realgpu]`. Tests: `tests/cloud-racing.test.mjs`.

### City collision

A ship flying in Port Merrow is stopped by what is drawn. `src/city/collide.js` drops the plan's building boxes (a tower is a podium box and a shaft box, a stack and a shed are boxes: `plan.recs`, the same records the card draws inside `NEAR_LOD`) and the monorail's beam, pylons, platforms and canopies (`life.js buildRail`) into a 64 m grid; `moveSphere` sweeps the ship's sphere from last to current position through the boxes it crosses (grown by the sphere's radius, so a 460 m/s boost in one long step cannot tunnel), then slides the rest of the step along the face. `src/city/contact.js` puts the flight's step into the port's frame, calls it, and puts the correction back; `craft.js flyStep` calls it just before the ground contact.

- **Response.** The face's part of the velocity is removed (bounced 20%), the rest kept and eased by rubbing (`exp(-1.5 dt)`, about 78% left after a second of scraping). Into a face faster than 3 m/s is a knock: `c.impact` (m/s), so the existing hull damage (`career.js damageFor`, free under 5 m/s, 0.3% a m/s over it, 50% at most) applies: 10 m/s costs 1.5%, 30 m/s 7.5%, 60 m/s 16.5%, a full-speed 260 m/s 50%. A shake grows with the hit; `c.cityHit` and `c.cityScrape` (m/s along a face) drive the thud and the scrape in `pilot.js` (the stock `thud` and `scrape` sounds for now).
- **Roofs.** With the gear down, under 7 m/s into it, level (up within 35 degrees) and the stick not up, a roof is landed on like the ground (`mode 'landed'`, still, leveled to the roof): resting costs nothing and does not move. Anything harder is a knock.
- **Shape.** The ship is a sphere of 0.65 of its hull's half height (8.9 m for the ship, 0.75 m for the skiff), its bottom at the gear's feet, so the ship's 31 m half-span is not solid and its middle fits an 18 m street barely. `spec.cityR` overrides. The rover and the suit are not collided yet.
- **Cost.** One comparison when the ship is over the towers or away from the city; otherwise the 1 to 4 cells the step crosses (a 300 m sweep touches 12 cells and 34 of the 8,026 boxes at worst), no allocation (module scratch), about half a microsecond a step.
- **Not solid.** The ground (the flight's own `groundContact`: the city stands on the leveled field), signs, lamps, trees, beacons, trains, cranes, blimps and sky traffic. There are no skybridges in the generator yet. The far level of detail's merged blocks are never collided with (the nearest tile at 1400 m is whole, and nothing is touched from farther).


### City conditions and weather (stage A3)

**Done 2026-12-18**; `src/city/conditions.js` (the struct, the climate, the fronts, lightning; pure), `src/flight/gpu-city-wx.js` (the shared GLSL and uniforms), the people's and traffic's hooks in `people.js`, `life.js`, `figure.js`, the sound's in `city-ear.js`, `city-sound.js`, `city-synth.js`; the shots `wx*` in `dev/city-shots.js` (`node tools/city-shots.mjs wxRainNight ...`, pictures `docs/cities/wx*.png`, numbers `docs/cities/numbers-weather.json`), the storm scene `docs/cities/sound/storm.wav`; `tests/city-conditions.test.mjs`. Card only (GPU-first), no new pass, no readback.

- **One struct a frame.** `{ rain, fog, wind, snow, dust, heat, storm, hour, overcast, cloud, wet }` (all 0..1 but the hour), made by `cityHand` (`site.js`) as `hand.cond` (with `hand.look`: fog density, color, cloud base, dimming) and read by every pass, the people, the traffic and the sound. The game had weather on its giants (`atmosphere.js weatherOf`) and clouds on its worlds (`sea-draw.js cloudsOf`) but none for a city's streets, so each city has a **seeded climate** (`climateOf`: from its latitude on the body, the star's class and its seed: the tropics wet and stormy, the dry belt dusty, the temperate bands rainy and foggy, the poles snowy; a red dwarf's sky is cloudier and windier) and **fronts** on the scene clock: 40-minute slots, each holding at most one front (rain, storm, fog, dust, snow) with a start, a length and a strength, rising and falling over at least seven minutes. Pure functions of the clock: a clock jump or a sleep costs nothing, a replay is the same weather. The streets stay wet after rain (a memory of 7, 20 and 40 minutes) and dew in fog. `setConditionsOverride('rain' | 'storm' | 'fog' | 'overcast' | 'dust' | 'snow' | 'clear' | {fields} | null)` is the debug override the shot tool and the tests use. Tamsin's Port Merrow sits at the latitude its site gives it; nothing in the game sets the override.
- **Look.** One GLSL function (`wxApply`: the daylight grayed and dimmed under overcast, fog by distance, the low cloud that swallows the towers' tops above a base height that drops in fog, rain and storm) at the end of the city, life and streets fragment shaders; fog color from the star's height and the palette's glow. **Wet streets**: the asphalt darkens, the neon of the signs and the lamps' glow are smeared along the road (stripes along the street, which is the picture's vertical: `wxSmear`, no reflection pass), the sky's sheen shows far off by day; puddles (the street pass's) from `wet > 0.25`. **Rain**: streaks (kind 7 boxes, a pixel wide at least, falling 11 m/s, on a fine grid near the eye and a coarse one to 40 m, up to about 600) are written into the street pass's per-frame box buffer, so they add no draw and no upload of their own. **Wind** bends the street trees' leaves (the vertex shader, by height) and speeds and bends the smoke plumes (`hand.smog`), the wind's direction a seeded angle. **Lightning** in a storm: a flash that lights the fog and the walls (`conditions.js flashAt`: the same bolts the thunder is made from). **From orbit**: the lights' pass scales each site's power by the world's cloud cover over it (`site.js cloudCoverOf`: the same cloud field the sea and the sky read) and the city's own by its weather's cloud, so a city under cloud is not seen (refreshed every two seconds of the clock); the haze dome stays (its glow shows on the cloud).
- **Life reacts.** Rain: `folkAt(..., { rain })` keeps each person by a roll of their own look against `outdoorShare(role, rain)` (the stop's waiters, the stall's vendors and the crews stay; the stall's queue and the doorways' smokers and talkers mostly; the benches, the lawn, the park's ring and the dogs go in), so a person is the same in and out of their spot; the ones in the open carry **umbrellas** (a pole, a flat canopy and a crown: three boxes, `figure.js umbrella`). The first life's walkers thin out and carry them too. Traffic (`trafficOf`): free speed down to 62 percent, headways up to 1.9 times (`safeSpeed(gap, vl, k)`), fewer cars in rain and storm. Sky traffic (`skyTrafficOf`): lower by up to 55 m, slower (a lag on the flyers' own clock, `CityLife.airT`, so a flyer never jumps as the fog comes in) and seen less far in fog.
- **Sound.** The wet hook is now set: `render-post.js cityOnCard` sets `o.post.wet` from `cond.wet` (an explicit value from a tool is kept) and gives the ear `rain, wind, gust, storm, fog, cond`, so the existing rain bed plays; new: a **wind bed** and **gusts** (swells of band-passed noise), **splashes** (drops with a place round the listener, through the ambient voices), and **thunder** from the same bolts as the flashes, arriving late by the sound's travel (343 m/s) from the bolt's direction, a crack and a long rumble the farther the longer. The `storm` scene of `tools/city-sound-render.mjs` renders it (within bounds).
- **Cost** (SwiftShader, from `docs/cities/numbers-weather.json`): the street shot in rain draws the same 37 draws as clear (the streaks, the umbrellas and the puddles are boxes in buffers that were already uploaded: 487 dynamic boxes against about 110 to 380), the street pass 0.6 to 2.7 ms either way, the frame the same median as the clear street within the noise of a processor standing in for a card (about 110 to 120 ms both); **readbacks added: 0** (the frame's one or two are the sea's and the worlds' as before). The conditions cost about a microsecond a call.
- **Left rough.** Snow and heat shimmer are in the struct and the climate but unseen (dust is only a brown fog and wind; snow is not drawn); the rain's streaks are vertical (a box has a yaw only), the wind does not lean them; the smoke is not fogged; the sky behind the city is not clouded (only the city is); orbit clouds hide the lights but the world's clouds are drawn as they were; the ear's flyers ignore the weather's altitude drop (only the lag); nothing was heard by a person; the weather is in Port Merrow's local scene time, which on the game's clock (a real second a second unless the player speeds it) means a front is about forty minutes, not game hours; no weather shows in the cockpit (rain on the glass).

**City sound** (job 4 / stage B3; `src/audio/city-ear.js` (what is heard, pure), `city-sound.js` (the Web Audio graph), `city-synth.js` (the sounds), `city-sound-metrics.js` (the measures); hooked in by `render-post.js cityOnCard` (`cityEar`: the ear's place and axes in the port's frame, the clock, the hour, the city's life), `pilot.js sounds()` and `FlightAudio.city()`; `tests/city-sound.test.mjs`; the scenes `docs/cities/sound/*.wav` and spectrograms `*.png`, made by `node tools/city-sound-render.mjs`). No samples and no loop: everything is noise, oscillators and envelopes, driven by the city's own simulation.
- **Distance.** From orbit nothing (the city is not even in the audio graph: no frame, no work). From about 11 km up a low roar fades in by height: sub-heavy (narrow bands of noise near 40 and 55 Hz, a throb and never a tone, under brown noise and a rumble), slow, darker the higher the ear. Below 1.5 km the traffic's wash comes in, and in the street the full detail. Nothing sounds where there is no air (`air`: thin worlds 0.8).
- **Beds by district and hour.** The block map under the ear (sampled in a ring, wider with height) crossfades the beds: *core* (dense traffic, the signs' and holograms' hum as transformer harmonics, a siren now and then), *markets* (a crowd's murmur that swells at lunch and supper, stalls' clatter at the open stalls' own places, by their hours), *housing* (quiet, far fans, a TV and a bass line through the walls in the evening, a dog), *yard* (the press's thud, clanks, steam, a motor's grind, by shifts), *nightlife* (clubs' bass bleeding through doors from about 21 to 3). The crowd is six *talkers*: a buzzing pitch through three formant filters, gated in syllables and phrases, so it reads as speech and says no word.
- **Point sources from the sim.** At most 24 voices (pools: 7 cars, 3 people, 3 air, 1 rail, 2 buses, 3 clubs, 2 fixtures, 3 ambient one-shots), each through an air-absorption lowpass, an inverse-distance gain, a corner's occlusion (the street grid: clear along a street, muffled round a corner and across a block), a panner (HRTF for the near pools) and a reverb send, with doppler from its velocity. They follow the sim's entities by id, keep them unless a clearly louder one (40% more) comes, and are chosen by loudness over distance squared: the cars of the traffic sim (tires by speed, an electric whine, a truck's rumble, horns from the cars that have stood in a queue), the buses of their timetable (air brake, door chime and the doors' chime again at each stop), the monorail (wheel roar, a tak at each rail joint, a hiss and chime at the stations), flyers, shuttles and blimps (fans, props' beat), the people near (babble, footsteps by their gait, laughter), clubs' doors at night (each on a clock of its own, 118 to 128 bpm, the door opening now and then), lamps' buzz, the crossing's tick (quick before the light changes).
- **Space.** Two convolution reverbs from generated impulses: a street canyon (flutter echoes between the facades at 2w/c, a darkening tail) and a plaza (wider), crossfaded by how open the spot is and sent by how enclosed the street is (the buildings' heights over the street's width; none above the roofs).
- **Weather.** Rain on surfaces (a sheet, patter, a drum on the roofs, drops) follows `o.post.wet`, which nothing sets yet (stage A3).
- **Mix.** Everything through a glue compressor, a limiter and a soft ceiling into the **AMBIENCE** channel (its slider and the master's apply; mute mutes it). Dense streets duck the music up to 0.34 (slowly: in over a second and a half, out over three). In a closed cockpit the whole city is lowpassed at 1 kHz and 5 dB down. The levels (`CITY_LEVELS`) were set by rendering and measuring.
- **Cost.** `update` runs at 20 Hz: about 0.7 ms on average, 2 ms at the 95th percentile, 15 to 35 ms on a first frame (the street cells are made); about 150 nodes plus the voices' own; no events scheduled more than 0.2 s ahead; at most 14 one-shots a tick.
- **Checks.** Seven scenes of 20 s are rendered offline in headless Chromium and measured (`tools/city-sound-render.mjs --check`, numbers in `docs/cities/sound/measures.json`): a descent from 3 km (about -44 dBFS at 3 km, 73% of its energy below 120 Hz, to -29.5 at the street), a market street at lunch, a core street at rush hour with a bus pulling in (air brake at 9 s, chime at 10.5 s), a club street at night walking to the door, the yard by day, the stacks in the evening, the market in rain. Each is held to: no clipping, peak under 0.98 (the loudest scene peaks at -7.5 dBFS), DC under 0.002, no strongest-bin-over-its-neighbors tone above 30 dB, at most 6 clicks, a level in its range, at most 24 voices. WAVs are 22.05 kHz mono (882 KB each); they are what the numbers say, not a listening test by an ear.
- **Left rough.** Nothing was heard by a person: the balance comes from measures and spectrograms. No interiors' room tone or muffling through doors yet (stage E). The people's talkers are one voice each (no pairs answering each other), no real speech from the barks (stage B2's templates could drive the talkers' phrasing). Rain and wind have no source yet (`o.post.wet` stays 0). Footsteps are one surface (pavement). Sirens are two patterns. Voices have no sound on a rover's or a ship's own engine: the flight's layers play as before beside it. Not tried on a real card's browser or on Firefox (older ones lack `positionX`).

### City scale (the rover in the streets)

Reported 2026-12-19: driving the rover through a city, the city looked small. Measured (`node tools/city-scale-shots.mjs --tag before|after`, page `dev/city-scale.html`, pictures `docs/cities/scale/`): the **city is at real sizes** (a car 4.4 x 1.85 x 1.45 m, a bus 11 x 2.55 x 3.0 m, a person about 1.75 m, a window cell 3.0 x 3.4 m, a street floor 3.6 m, streetlights 7.5 to 9 m, a 12 m carriageway of two 6 m lanes between 18 m street lines, 2.8 m sidewalks), the suit's eye is 1.7 m and the lens is the game's one 1.25 rad (about 72 degrees across, 44 down) for every view: all agree. The **Trailglass Beetle was the outlier**: 6.8 m long, 3.94 m wide on its wheels, 4.4 m tall, the driver's eye 3.91 m over the road (the origin rides 1.3 m up and the eye 2.61 above it), so the cab looked down on the cars (three times a car's height, taller than a bus, an eye like a double-decker's upper deck) and the city seemed a model. It is now set at `BEETLE_SCALE` = 0.65 of its design (`src/flight/beetle-scale.js`, the one place): 4.4 x 2.56 x 2.86 m, eye 2.54 m over the road (a truck cab's), tires 0.42 m in radius, clearance 0.85 m. Applied where a length reaches the world: the mesh and its wheels' places (`models.js beetleMesh`), the craft's box and clearance (`craft.js SPEC.rover`), the eye and rear lens (`rover-cab.js`), the wheels' turns per meter (`craft.js wheelRoll`) and the rocks (`rockdrive.js`: the wheels' places and radius; how much speed a climb costs and the hull's clearance are kept as tuned). The design's own numbers (the stance, the boxes in `models.js`) are left as drawn. The ship (a 28 to 138 m hull, seat 1.25 m over its origin) and the suit were already in real scale. `tests/city-scale.test.mjs` keeps the rover's mesh, box, eye and wheels agreeing with each other and with the streets. *Left:* the rover's chase camera still stands 15 m back and 5 m up (set for the old size).

## Running

```bash
npm test                                   # 73 tests, ~25 s
node tools/run.mjs --hours 8 --timeline    # watch a slice of life in the terminal
node tools/run.mjs --days 30 --summary     # long run + hours-by-activity
node tools/run.mjs --days 7 --logs         # read the traveler's log entries as they are written
node tools/run.mjs --days 7 --memories     # watch memories form
python3 -m http.server 8080                # then http://localhost:8080/  (or /?debug, /dev/speeder.html)
# for testing purchases: /?credits=1000000 tops your saved game's credits up to a million, once
# straight aboard, past the main menu: /?skipmenu
python3 tools/sheet2sprite.py tools/sheets/krathul.json   # a people's sprites, off its concept sheet (needs Pillow and NumPy)
blender -b char.blend -P tools/blender/render_sprites.py -- --out assets/sprites/<id> --id <id>   # a Blender character's sprite set (yaws x camera heights x actions)
node tools/make-test-sprites.mjs           # the procedural test figure, assets/sprites/test-figure/ (no Blender needed)
node tools/earth-map.mjs <folder of Natural Earth GeoJSON>  # Earth's map again (the files it wants are named in the tool)
```

No build step, no dependencies. Deploys to GitHub Pages as static files.

## Desktop build (Electron)

A first spike of the Steam build lives in `electron/` (the game itself still has no dependencies: Electron is a dev dependency of that folder only).

```bash
cd electron
npm install            # downloads Electron (a few hundred MB), once
npm start              # opens the game in a window: F11 toggles fullscreen, no menu bar
SW_STEAM=1 SW_STEAM_APPID=480 npm start    # Steam on (480 is Valve's test app); needs steamworks.js: npm install steamworks.js
npm start -- --screenshot=../docs/electron/shot.png    # load, wait, save a picture, quit (SW_SOFTWARE_GL=1 for a machine without a card)
```

The shell serves the repo over an `app://` protocol, keeps GPU acceleration on and background throttling off, and gives the page `window.electronAPI` through a sandboxed
preload (no Node in the page). `src/platform.js` uses its Electron backend only when that exists: saves go to `saves.json` in the user data folder, fullscreen and EXIT are the
window's, and `platform.steam.*` (achievements, cloud saves) are safe no-ops until Steam is up. In a browser nothing changes. Steam is off unless `SW_STEAM=1`; with no app ID or no
`steamworks.js` it stays off and the game runs. The plan and the accounts it needs are in `docs/TODO.md`, "Shipping on Steam".

### Windows build (GitHub Actions)

Every push to `main` makes an unsigned Windows build (`.github/workflows/windows-build.yml`; also "Run workflow" by hand). To get it: the repo's **Actions** tab, the latest **Windows build** run, **Artifacts**,
download `space-wanderer-windows-<short sha>` (kept 14 days), unzip it, run `Space Wanderer.exe`. **Windows SmartScreen will warn** because the build is unsigned: **More info**, then **Run anyway**. Steam is off in this build
(no Steam SDK or app ID needed). Details in `electron/README.md`.

## The GPU warm-up and the watchdogs

Switching RENDERER to GPU on a real card used to build every program of the graphics layer at once, in one frame, on the page's main thread, and try each with a draw and a read-back; on Windows (ANGLE's Direct3D 11,
Microsoft's FXC) that froze the game, and because the choice is saved the next start hung too. Now (`src/render/gpu/context.js`):

- **A step a frame.** `onWarm(fn, label)` warmers run one step a frame, in the order they were registered; a generator warmer gives the frame back at each `yield` (the sea's polls its builds). While it runs
  `gpuDecide` answers `{ path: 'software', reason: 'preparing', warming: { done, total, label } }`: the processor draws, the options' RENDERER note says `PREPARING THE GPU SHADERS, 4 OF 15 (SEA)`, and the game's
  toast and a status line say it too (`docs/gpu-warmup/preparing.png`). The GPU takes over when the last step is done. Only the game stages it (`gpuDecide(setting, search, true)`) and only on a card that is not a
  software one; a software card standing in, the dev pages and parity tools, and `?warm=sync` build it all at once as they did. `?warm=staged` stages it on a software card too (to see it).
- **Programs built side by side.** `src/render/gpu/shader-build.js`: `kickProgram` compiles and links without asking, `programsReady` polls `KHR_parallel_shader_compile`'s `COMPLETION_STATUS_KHR`, `finishProgram`
  asks for the result when it is there. The near sea's programs (the biggest shaders) go through it, in two groups; the others are small and build in their own step.
- **Every warmer's programs built side by side, where the card can.** On a card with `KHR_parallel_shader_compile` and a staged warm-up, a synchronous warmer is first run on a stand-in context
  (`src/render/gpu/shader-capture.js`: it records every program's final sources and answers every query as a card that built them would; nothing is drawn, uploaded or read back), those sources are kicked
  all at once and polled a frame at a time, and only then is the warmer run for real: its builds of the same sources are the browser's program cache's, so it no longer stops the page. Where the extension
  is missing (SwiftShader, some drivers) the warmers run as before.
- **Loops the Direct3D compiler cannot unroll.** `withZ` (`src/render/gpu/frame.js`) rewrites each fragment shader's counted loop `for (int i = a; i < N; i++)` to `i < (N) + uNoUnroll`, a uniform never set (so 0): the same
  loop, but FXC cannot see its count and keeps it a loop (it unrolls the cloud march's 150 steps with their taps and the sea's 7 x 7 grid into minutes of building). Loops with `&&` in the condition, down-counts and vertex
  shaders are left alone; `tests/gpu-no-unroll.test.mjs` checks that no loop in any shader holds a `texture()` or derivative (those must unroll). `?unroll=1` gives the sources as written.
- **The models' atlas** (8192 x 8192, 256 MB) is allocated in the warm-up, at the card's `MAX_TEXTURE_SIZE` or less, 4096 on a machine of 2 GB or less, and halved again if the card cannot allocate it (`?atlas=2048|4096|8192` for a test).
- **A pass at a time, never all or nothing.** Each warmer is one *pass* of the GPU with a feature gate of its own (`gpuFeatureOn(label)`: `compose` and `worlds` are the core frame; `post`, `rings`, `hole`, `giant`, `air`, `last`,
  `models`, `ocean`, `sea`, `sea clouds`, `overlays`, `fx`, `ground`, `under` the others; two more are built later, `sea shade` and `sea storm`). A pass is **left on the processor** (its gate says false: `gpuSeaWanted`,
  `gpuGroundWanted`, `gpuFxWanted`, the drawers' accessors `gpuSea()` and the like, `gpuCloud3dSteps`; the processor already draws every pass as the fallback) when its warmer (1) runs past its own time budget (60 s; a generator's
  parallel builds are **abandoned cleanly**: the generator is closed and its `finally` deletes the programs), (2) holds the page for one step past the step limit (45 s), or (3) throws or will not build. The warm-up then goes
  on with the next pass. If the whole warm-up's 150 s are used, the heavy passes still to come (`sea`, `sea clouds`, `ground`, `models`, `under`, ...) are left on the processor, not kept; only the core frame
  running out of time, or its own step blocking, gives the GPU up (reason `slow`, as before). A pass left on the processor for being slow or not building is **kept per card and per shader build**
  (`src/render/gpu/skips.js`, `localStorage` `space-wanderer.gpuSkips`: the renderer string and a hash of the pass's shaders, else the game's build; a new version of the game tries it again) so the next start does not build it
  at all; a pass not tried for lack of time is not kept. Passes abandoned are not retried by themselves (a retry costs what the first try did: the driver keeps only finished programs); **DEVELOPER, RETRY SKIPPED GPU** (the row is too narrow for the whole name: RETRY SKIPPED GPU PASSES is in the line under it) forgets the kept
  skips and prepares those passes again now (the processor draws while it does). The page address helps: `?gpuskips=off` keeps and reads nothing; `?gpuwarm=sea:budget=1,ground:throw,models:slow=60000` (`label:budget=ms|step=ms|throw|slow=ms`, `%20` for a space)
  makes a warmer too slow or throw, which is how `node tools/gpu-skip-probe.mjs` rehearses it on SwiftShader with `?gpureal=1`.
- **What the player sees** (`docs/gpu-warmup/skipped-sea.png`: VIDEO, RENDERER on GPU with the sea made too slow by `?gpuwarm=sea:budget=1`). The options' RENDERER note says `GPU · SEA ON PROCESSOR (TOO SLOW TO PREPARE)` (or `WOULD NOT BUILD HERE`, `NO TIME LEFT TO PREPARE`; several passes are grouped, a long list becomes a count), the game says
  `THE GPU IS ON, BUT SEA ON PROCESSOR (...)` once, and GPU DIAGNOSTICS and the benchmark's `env.gpuDiag.skipped` list each skipped pass with its measured time and whether it was kept. A clean skip trips nothing: the GPU stays,
  the storage guard (`armGpuGuard`, counted in frames after the warm-up) and the frame watchdog are the last resorts for real hangs and are unchanged.
- **The sea's cost.** The sea family was 11 programs of 82,000 to 93,000 characters each (783,000 in all), kicked together and polled. Now (1) `src/render/gpu/glsl-strip.js` cuts each program, at its first build, to what its `main()` reaches
  (functions, consts, structs, uniforms; the comments go too), so `sky`, `top` and `storm` are 10,000 to 13,000 characters and the whole family 320,000 (`withZLean` in `frame.js`; `?strip=0` gives the whole library back); (2) the sea
  is two passes with a time of their own, **sea** (mesh, far, nodes, sky, top) and **sea clouds** (the volume, the layers, their upsample, the cockpit veil), so a slow compiler costs the clouds before the water; (3) the cloud-shade field's
  program and the storm's are **built when first wanted** (`GpuSea.lazy`: kicked, polled a frame at a time, the ground keeps the coarse shade and the storm is not drawn until they are there; a build past its time is skipped and kept like the others).
- **Watchdogs (the last resorts).** The core frame's step over 45 s, the warm-up's 150 s before the core frame is built, or four frames in a row over 1.5 s on the GPU: the game goes to SOFTWARE with a notice (the note says
  `TOO SLOW TO PREPARE`; a reload tries again). A context lost three times in five minutes is off until a reload; a restored one is built again through the same steps. The saved-flag guard (`armGpuGuard`) counts only frames drawn
  after the warm-up. The desktop shell (`electron/main.js`) restarts a page that does not answer for 45 s on `?renderer=software` (once), names the ANGLE backend on Windows (OpenGL by default, with a recorded fallback: next paragraph; `SW_ANGLE=d3d11|d3d11on12|gl|vulkan` overrides it;
  `SW_GPU_CACHE_OFF=1` measures a cold start; Chromium's shader cache is otherwise on), and writes GPU and page process deaths to `reports/gpu-events.log` in the user data folder.
- **The ANGLE backend: OpenGL by default on Windows, with a fallback** (`electron/backend.js`, `electron/main.js`). On the real Windows card (RTX 3060 Ti) ANGLE's Direct3D 11 backend stalled the warm-up (FXC choking on the huge shaders: the window stopped
  responding, the restart on software, the page crashed, then the GPU process died), while ANGLE on **OpenGL 4.5** (the NVIDIA driver's own GLSL compiler) finished the warm-up in 20.7 s with nothing skipped. So the desktop build on Windows asks for
  `use-angle=gl`. The choice is made before `app.ready` from a small file read synchronously, `<user data>/gpu-backend.json` `{ backend, pinned, triedAt, failures, proven, vendor, lastFailure }`.
  **The chain, per machine: `gl` -> `d3d11` -> software (SwiftShader).** A backend *fails* when the GPU process dies in the first 90 s (`child-process-gone`), the page cannot make a context (`webglcontextcreationerror`, or no WebGL2:
  `src/render/gpu/context.js` reports through `platform.gpuBackend.report`), or the 45 s watchdog restarts the page on software. The failure is recorded and the next start uses the next backend; when the GPU process crashes at startup the app
  **relaunches itself once** (`app.relaunch()`) on the next one. **Vendors:** the vendor comes from `app.getGPUInfo('basic')`; OpenGL stays for NVIDIA, but on an AMD or Intel card the first run on OpenGL is a trial: a failure, a warm-up over 60 s or
  a pass left on the processor counts as a failure (the next start uses d3d11, remembered), and a good run proves it. **Control:** precedence is `SW_SOFTWARE_GL`, `SW_ANGLE`, the launch option `--angle=gl|d3d11|d3d11on12|vulkan`, the player's pick,
  the chain, the default. **DEVELOPER, GRAPHICS BACKEND** shows the backend in use and the pick (the line under the row), and each press picks the next (AUTO, OPENGL, D3D11, D3D11ON12, VULKAN, SOFTWARE), saved for the next start (RESTART TO APPLY);
  a pick that fails twice is ignored, so it cannot trap the player. The backend is also in the VIDEO options' RENDERER note (`... · OPENGL`), GPU DIAGNOSTICS (`ANGLE:` and a `backend:` line saying what the shell chose) and the benchmark's `env.gpuDiag.angleBackend`
  (`D3D11`, `OpenGL`, `Vulkan`, `Metal`, `SwiftShader`). Every decision (`backend decision`, `GPU vendor`, `backend ... failed`, `relaunching`, `backend pick`, `page report`) is a line in `reports/gpu-events.log`. Linux (ANGLE's default) and macOS (Metal) are unchanged.
- **Rehearsing a real card with none.** `?gpureal=1` hides a software card's name from the choice, so every pass switches on at once as on a player's card. `node tools/gpu-boot-probe.mjs [--switch] [--shaders] [--shot f.png]`
  boots the game that way in headless Chromium (SwiftShader), times every WebGL call that can block, lists the longest calls with their stacks, the long tasks, the longest gap between frames, each warm-up step and, with
  `--shaders`, each program built and drawn on its own. SwiftShader's compiler is not Windows': it says what is large and where the page blocks, not what FXC costs.

**GPU DIAGNOSTICS.** DEVELOPER, **GPU DIAGNOSTICS** saves `space-wanderer-gpu-diagnostics-<date>-<time>.txt` (the desktop build: the `reports` folder next to the benchmark's, a browser: a download; `src/render/gpu/diagnostics.js`):
the renderer string, the ANGLE backend, `MAX_TEXTURE_SIZE` and the other limits, every extension, the browser and machine, the models' atlas size, then every program with its compile, link and wait milliseconds, fragment
source size and loops (slowest first), every warm-up step's time, the passes left on the processor (with their measured times), and an event log (the atlas, context losses, the watchdog), ending in the same data as JSON. Send that file when the game freezes on GPU. The benchmark's
report carries a short form as `env.gpuDiag` (see the Benchmark section).

## The loading screen

The game opens on a black screen with Tsiolkovsky Station turning slowly in the middle (the size it is in menu scene 2: the same station, 14 km off, at the menu's lens, with no Earth behind it), the
studio's and the game's names, a LOADING AND PREPARING notice and a bar that shows real progress (`src/ui/loading.js`, `src/ui/loading-station.js`; `docs/loading/loading-gpu-1x.png`, `-2x.png`). While it is up
the game is held under it and its frames go to the warm-up: the card's own (`onWarm`, above: one unit a warmer) and the passes that used to be built in the middle of play on first use, listed in
`src/render/warm-list.js` (one unit each, those the game would use here: the flora, cities, city life, streets, lights, trackside pieces, rain and snow, the unified terrain where it is on, and on the
galaxy map's own card its geometry, stars, Milky Way, territory and haze), each made through the pass's own function into its own cache, its programs kicked side by side first where the card can
(`shader-capture.js`). The station's first picture on the card is an item too. The screen ends only when every unit is ready (done, or found not to build here as its first use would have found), after
0.9 s at least, then hands over to the menu or the game. Nothing is read back.

- **SOFTWARE:** nothing to warm: the station drawn by the processor, up for half a second.
- **Skippable once warmed:** when it has run to its end on this machine for this card and this build (`localStorage` `space-wanderer.loadingDone`), A or START (Enter, Space, Escape) skips it; what was
  still to warm goes on behind the game a little a frame, so nothing is left out, it only stops being waited for.
- **Addresses:** the game shows it unless `?skipmenu` (the tools' way aboard); `?loading=1` asks for it anyway, `?loading=0` never.
- **Later options** (docs/TODO.md): a galaxy hologram, a flythrough. The screen's graphic is a scene (`LoadingScreen`'s `scene`, or the station drawn under it), and a flythrough's own steps can be items of the plan.
- **Tools:** `node tools/loading-shots.mjs` (shots at render scale 1 and 2, the bar's progress, the screen's report; `--software`, `--fake-parallel`, `--realgpu`), `node tools/first-use-probe.mjs` (the first frames
  on entering the galaxy map, a rocky world, a giant's air and a station from a cold start, before and after; `--realgpu`). Tests: `tests/loading-screen.test.mjs`.

### Arrivals without a hitch

After the loading screen, what was left in an arrival's first frames was data: uploads to the card and tables built on the processor (`docs/engine/arrival-hitch.md`).
Big uploads go through the card's upload queue (`src/render/gpu/upload-queue.js`: chunks of whole rows or bytes, 6 MB a frame, the most urgent first; a resource is drawn
only once all of it is in, and a frame that must draw it sends the rest at once). The models' new meshes and atlas textures use it; a station's LODs and hangar are baked and
sent ahead while it is still up to 600 km off, and a LOD not on the card yet is drawn as a coarser one that is, then crossfaded in. The galaxy map sizes its systems by
their population alone (`space/atlas.js systemPopulation`, not the whole economy), and its star field and populations are made ready a slice a frame while it is shut
(round where you are, or during a jump's tunnel round where you are going). A giant's cloud field is made a slice a frame by world-prep once it is within 100,000 radii
(`giantflow.js giantFieldJob`), not whole in the first frame that draws its disc.

- **Tools:** `node tools/arrival-sequence.mjs` (a jump into a system, a drop and descent, a station approach and docking, the galaxy map, each twice: per-frame worst and
  99th percentile, readbacks, the worst frame's uploads by site; `--profile`, `--draws`, `--root <checkout>` for the before numbers, `--realgpu`). Tests:
  `tests/upload-queue.test.mjs`, `tests/arrival-stream.test.mjs`, `tests/arrival-prefetch.test.mjs`.

## Benchmark

**VIDEO, RUN BENCHMARK** (also **DEVELOPER, RUN BENCHMARK**) runs a fixed tour of the heaviest scenes on your own card with your own graphics settings, then writes a report. Start it and cancel it with the controller
(**A** on the row starts it; **B** or **Start** cancels, and leaves the results screen; **A** on the results opens the report's folder in the desktop build). It takes about two minutes and the game is held still under it.

The tour (`src/bench/scenes.js`, `BENCH_VERSION` 2: the scenes' worlds are made ready first and `prepTick` runs each frame, as in the game; fixed seed, fixed clock, fixed camera paths; 10 to 15 seconds each after 1.5 s of warm-up that is not counted): orbit over Earth; down through the 300 km handoff; the descent through the 3D clouds to the
ground; a city at night (Port Merrow on Tamsin); the drum station's approach; the drum's hangar; the HD Courser close up; the galaxy map; deep space (the baseline).

It records, per scene: the frame gaps (mean, median, 95th and 99th percentile, worst, the frames over 16.7 ms), the draw call's own time on the processor, the card's time for the frame where the browser has
`EXT_disjoint_timer_query_webgl2` (timer queries only: no pixel readbacks), the renderer's per-pass times and the frame's readbacks. With vsync the gaps are capped by the screen's rate, which is why the other two are there.
For the machine: the card (`WEBGL_debug_renderer_info`), screen size, render scale, the preset and **every graphics setting** (CLOUDS included), the build (commit and file hash), the OS and user agent, and whether it ran in the desktop build or a browser.

**How to send me your benchmark.** Run it once with your usual settings. When it ends it saves `space-wanderer-benchmark-<date>-<time>.json`: in the desktop build into a `reports` folder in the app's user data folder under `%APPDATA%` (the results screen shows the path; press **A** to open the
folder), in a browser as a download. Send me that file (attach it, or paste its contents). For a fair comparison between two settings, change one thing, run it again, and send both files. Set RENDER SCALE to a number rather than AUTO
(AUTO moves the scale as it runs). To read one yourself: `node tools/bench-read.mjs report.json`; to compare two: `node tools/bench-read.mjs before.json after.json`; `--json` prints the compact numbers.

**The report's keys** (the full list with meanings is `REPORT_KEYS` in `src/bench/report.js`): `format`, `version`, `tour` (compare only reports with the same tour), `seed`, `startedAt`, `durationS`, `completed`, `budgetMs`, `slackMs`;
`build.{sha,manifest,version}`; `env.{runtime,os,userAgent,renderer,vendor,glVersion,screen,canvas,renderScale,fullscreen,hz,gpuPath,gpuTimer,gpuDiag}`; `settings.{preset,all}`; `summary.{scenes,frames,meanFrameMs,fps,worstScene,over16,text}`;
and `scenes[]` with `id`, `name`, `status` (`ok`, `skipped` with a `reason`, `cancelled`), `seconds`, `firstFrameMs`, `frame`, `cpu`, `gpu` (each `{ n, mean, median, p95, p99, worst, over16, fps }`; `gpu` is null without timer queries),
`readbacks`, `passesMs`, `on`. A frame is late when its gap is over `budgetMs + slackMs` (16.7 plus 1 ms of vsync jitter). `summary.text` is the short readable version.

Check it works without a card: `node tools/bench-shots.mjs --seconds 3` runs the tour in headless Chromium (SwiftShader: the numbers mean nothing there) and saves a picture of each scene to `docs/bench/`.

## Install as an app

The game is a web app. It plays in a browser tab as ever, and it can also be installed, to run in a window of its own with
no browser around it, from the same address, with the same saves.

- **Install.** In Chrome or Edge, the install icon at the right of the address bar (or the browser's menu, "Install
  Deep-Space Wanderer"), or **INSTALL APP** on the game's main menu, which appears only when the browser offers it and
  is gone once the app is installed. Choose it with the controller, or the mouse or keyboard: the browser's prompt needs a
  click or key, and if a controller's button is turned down the menu says to press a key. The installed app opens
  fullscreen and has its own icon on the desktop or the Start menu.
- **Offline.** Everything the game needs is kept on the machine, the developer pages (DEVELOPER on the main menu) kept with it, so the installed app and the browser tab both start and play without a connection. What is not kept: the
  concept art and Codex's model pack until you open them once (then they are), the fonts
  (kept after first use), and docs/, tools/ and tests/. The page says NEEDS A CONNECTION for anything it can't reach.
- **Updates.** Updates stay instant while you are online: the page asks the network first, and when a new version has been
  pushed it is downloaded in the background, whole, into a cache of its own. The game then says **UPDATE READY - RESTART TO
  APPLY**, and **RESTART TO UPDATE** appears on the main menu (under CONTINUE); choosing it swaps to the new version in one
  step and reloads. Old and new files are never served together, and the old version is deleted when the swap is done.
  Until you restart you keep playing the version you have.
- **Saves.** The installed app and the browser tab are the same origin, so they share the career and the settings. After the first save the game asks the browser to keep its storage for good, so Chrome does not clear it
  when the disk is short; OPTIONS, SAVE DATA says **STORAGE: PERSISTENT** or **BEST-EFFORT** (choose that line to ask
  again). Export and import there remain the backup, and the only way across machines.
- **Developer pages in the app.** They open in the app's window. With no browser back button, each shows **BACK TO GAME**
  (also Escape or a controller's B; the audio test page keeps Escape for itself) and returns to the
  main menu's DEVELOPER list.
- **On your own machine** (`python3 -m http.server`, localhost) the offline cache stays off, so changed files show on a
  reload; add `?sw` to the address to try it there, `?nosw` to remove it and its cache.

### Keeping the offline list current

The list of files the app keeps is `precache-manifest.js`, made from the files on disk with a content hash for each:

```bash
node tools/sw-manifest.mjs          # rewrite it (after any change to a file the game or its developer pages load)
node tools/sw-manifest.mjs --check  # only compare
```

`tests/sw-manifest.test.mjs` fails when it is out of date, so a commit through the tests can't miss it. Changing the list
changes the version, and that is what makes installed copies update. A file left off a stale list still works (the worker
fetches it from the network and keeps it); only a changed file under an old list is not seen until the list is rebuilt.
The icons are drawn by `node tools/icons.mjs` from the game's own pixel font and colors, enlarged without smoothing.
The service worker is `sw.js`, the app's description `manifest.webmanifest`; all paths are relative, so it works under
`/Space-Wanderer/` on GitHub Pages as at the root of a server.

**Limits.** Safari and iOS can add the page to the home screen but give a service worker less room and clear it after
weeks unused; there is no install prompt there. The cache is about 7 MB.

### The Steam path

Everything the machine does is behind `src/platform.js`: storage, fullscreen, installed or not, quit, persistent storage.
An Electron build loads this same cached build (the files in `precache-manifest.js`, from disk) and calls
`usePlatform()` with its own adapter first: saves in files in place of `localStorage`, the window's fullscreen, and a real
`quit()`, which is what shows EXIT on the main menu. The journal (IndexedDB) and the settings screens' own
`localStorage` keys are the parts of the saved game not yet behind the adapter.

## Architecture (Phase 1)

```
data/                 JSON definitions (all tuning lives here)
  ship.json           room graph: rooms, stations (x in meters), hatches
  components.json     wearable hardware, fault ladders, repair/maintenance costs
  crops.json          crops, cycles, yields, spoilage, photoperiod
  routines.json       chained habits (morning, meal, evening, rounds)
  traveler.json       personality traits, schedule, hobby weights
  space.json          galaxy density/rifts, star classes, drive, gravity drive, scoop, descent, EVA tuning
  cameras.json        feeds, viewport yaw per room, director timings (linger, min shot, idle return…)
  config.json         tick cadences, catch-up cap, autosave
src/sim/              headless simulation — zero DOM, deterministic
  engine.js           fixed 1 s step; slow (10 s) and hazard (60 s) cadences
  state.js            initial state (pure JSON)
  rng.js              seeded sfc32; generator state lives in the snapshot
  clock.js            mission calendar (base epoch + sim time + torpor)
  events.js           event bus → outbox, notable ring buffer, log digest
  catchup.js          deterministic offline catch-up (+ torpor beyond cap)
  runner.js           live 1:1 wall-clock runner (clock injected)
  boot.js             restore → catch up → persist
  ship/               power+thermal, water+atmosphere, hydroponics+algae, food, wear/faults
  traveler/           physiology & mood drift, room-graph navigation
  ai/                 action library, utility brain with hysteresis, log facts
src/space/            spaceflight & exploration — zero DOM, deterministic
  galaxy.js           the Milky Way's lookups: stars by id from their 20 ly cubes and the catalog, density field with rifts, neighbor search
  system.js           star + planets + moons + belts, Kepler orbits, signals, beauty/rarity
  sol.js              Sol made by hand from data/sol.json: real orbits and poles, rings, belts, ports, its frame
  realsys.js          the real systems made by hand from data/realsystems.json: Alpha Centauri, Proxima, Sirius, Barnard's Star, Wolf 359
  flight.js           flight modes: gravity drive, scooping, charging/hyperspace, descent/ascent
  navigator.js        route plotting (fuel-safe), in-system agendas, rift detection
  discovery.js        survey/scan results, wonder & novelty, keepsakes, confirmed life
  eva.js              suit-up → airlock → surface walk (helmet-cam data) → return
  torpor.js           void crossings: years on the calendar in one long night
  actions.js          flight actions for the utility AI (survey, plot, jump, scoop, land, EVA…)
  view.js             what is outside the viewport and how much it pulls
src/render/           pixel-art renderer — reads the sim, never writes it
  gfx.js              320×180 framebuffer primitives, hash/value noise, 3×5 pixel font
  spaceview.js        true-scale view model: bearings + angular radii from Ls geometry
  celestial.js        starfield, stars (limb darkening, granulation, prominences),
                      textured planets (terminator, atmosphere rim, clouds, rings),
                      hyperspace tunnel, the void
  looks.js            the looks of worlds made by hand, by name: Mavis 1102, Damian 1020 and the
                      Sun's worlds (palette, face, clouds, seas, craters, air, a giant's weather)
  earthmap.js         Earth's map (made by tools/earth-map.mjs): land, ice, seas and kinds of ground
  terrain.js          planetary skies, parallax ridges, ground clutter, EVA features
  rooms.js            twelve compartments: shell, doors, windows, props, diegetic cues
  traveler.js         procedural pixel figure, ~15 poses, walk cycle, yawns, slouch
  actor.js            1 Hz sim → 60 fps: interpolation, facing, pose selection
  feed.js             composition: space behind glass → room → lighting → glare/strobes
  exterior.js         hull camera (radiator glow, shield shimmer, scorch, frost)
  eva.js              helmet cam (visor, suit LED, dust, frost, breath, head-bob)
  director.js         autonomous camera director + viewer feed/pan controls (no DOM)
  app.js              frame loop, integer-scale blit
  galmacro.js         the Milky Way's galaxy map's picture of the whole galaxy: its density map cast on the
                      plane, a fixed cloud of proxy points, the map's stars added in, one ImageData a frame
src/audio/            procedural Web Audio — no samples
  mix.js              pure acoustic model: per-layer gain/low-pass for the camera being watched
  synth.js            noise buffers, room impulse responses, one-shot recipes (footsteps by floor…)
  music.js            generative music for the in-room speaker, seeded by track
  volume.js           the volume levels (master, music, effects, ambience): steps, the gain taper, storage, which channel each layer feeds, the AUDIO screen's keys
  engine.js           ~30 continuous layers + one-shot buses; applies the mix every frame
  flightsound.js      flying's own sound: drive, guns, hits, explosions, and a score for exploring, combat and stations
  *-score.js          Codex's ten procedural scores (cosmic, planet, horizon, mining, mining-heavy, mining-rings, giant,
                      combat, last-stand, far-shore): each a class (ctx, out) with setActive() and dispose(); none wired into
                      the game yet (see proposals/audio-score-handoff.md), all playable on dev/audio.html
  levels.js           the music's level table (one gain and bass amount per track, to one target loudness) and the bus every track plays through (bass reinforcement, glue compressor, limiter)
  improved/           improved versions of four tracks (explore, Unbounded, Last Stand, Ore Run), beside the untouched originals, on the audio test page only; kit.js is their shared voices
  sirens-arrangement.js  Cosmic Sirens as data (sections, parts, levels) and all the logic that reads and edits it: pure, tested
  sirens-score.js     Cosmic Sirens played: the arrangement scheduled on the audio clock a good way ahead, a seamless loop
src/memory/           episodic memory and the log voice — deterministic, in the sim
  observe.js          appraises notable events into weighted memory records
  recall.js           picks memories to come back to (weight, echo, novelty)
  logwriter.js        grounded log prose from the day's facts, with callbacks
  lint.js             anti-cliché rules enforced on every entry
  captions.js         which sentence is being typed right now
src/ui/captions.js    quiet subtitles while an entry is being written
src/ui/ptrcursor.js   the menus' mouse pointer: the system map's cursor, a ring that morphs into corner brackets round an item's text
src/ui/switcher.js    the auto-hiding camera menu (sectioned; T telemetry, F fullscreen, C menu)
src/ui/telemetry.js   the ship-telemetry overlay (off by default; camera, location, traveler, ship)
src/ui/select.js      selection mode (S): [brackets] on anything with data, click to pin its details
src/render/picks.js   what is selectable in the current frame, and what it reports
src/render/gpu/frame.js  the GPU frame: the picture's color and depth as the card holds them, two slots a pass reads from and draws into, uploads and readbacks counted
src/render/gpu/post-gl.js  the post effects as passes of that frame (haze, shafts, occlusion, depth of field, bloom, FXAA, sharpening, SSAA, motion blur, night vision, shadows, the film look), the world-depth snapshot; picture-fx.js the numbers bloom, FXAA and sharpening are given
src/ui/sound.js       click-to-enable hint, mute toggle, keeping the mute and the volume levels
src/render/ui.js      the UI's own layer: its size (the options' slider), its units, where panels sit
src/aliens/           the other peoples: species, individuals from a seed, dialects, bodies made of parts, their flat pictures
src/walk/             walking the ship, station concourses and infiltration sites: the walkable world from the 3D layout, the walker, the lift, textures, the renderer, the sites and the fight on foot
src/ui/walk.js        the walk mode: keys, mouse, touch, what E and Q do
src/flight/           flying in the system yourself, and the saved game — the physics is pure, no DOM
src/ships/            hulls built from their own authored parts (the builder, the finishes, each ship's module, its controls): flown, walked and sat in as built
  world3d.js          the system in 3D at true scale, moving; relief; the station's drum, slot, hangar and pads
  geo.js              latitude and longitude on the worlds (the HUD's coordinates, the world map's readout), one frame
  craft.js            ship, skiff and rover: frames, flight assist, gravity drive and drops, docking, landing, driving
  ground.js           the ground near the eye as nested, stitched grids fixed to the world
  sea.js              the sea: its waves over depth (the one wave function the picture and the flight read), the winds
                      and the sea they raise, the floor, the shoaling and breaking over Damian's reef
  sea-fft.js          the wind's sea as a JONSWAP spectrum: two grids of waves by a Fourier transform, their chop,
                      their foam where they fold, the biggest of them for the flight
  coast.js            Damian 1020's surveyed coast: its floor, its sites and Blackwater, where its map has its reef
  sea-field.js        the sea near the eye: the swell's grids, the spectrum's turned to now, read at a pixel's size
  sea-draw.js         the sea drawn a pixel at a time: its light, its foam, the clouds and the haze; the same from orbit
  models.js           the station, the skiff, the rover and visiting ships as polygons
  stationtex.js       the station's pixel-art textures (plating, stripes, tunnel, deck, walls, ceiling), in sizes for distance
  savegame.js         your flight as plain data, saved and picked up again
  render.js           per-pixel traced worlds, rings and air, the ground mesh, the station, the craft, dust, streaks
  giantflow.js        a gas giant's clouds as one flowing field (jets, storms, curls), its face drawn from it; the weather clock
  gpu-giant.js, gpu-giant-glsl.js, gpu-giant-draw.js   a giant's face on the graphics card: the plan and the block, the shader, the WebGL2 pass
  hud.js              the ship's dashboard (radar, speed arc, pips, holograms, compass, heat, the fuel and the status lights, the
                      hull's meter, the pad in the radar's place), target, altitude, slot and pad markers, comms
  dockmenu.js         the port's menu on the console while docked: its tiles and list from the ship's state, its steps, its fade, its look
  holo.js             the dashboard's holograms: a depth-buffered hull (only its near side), a world's ball north up under its grid
  padview.js          the pad you're given: its frame, docking's heading and level tolerance, the pad view's state
  traffic.js          ships coming and going at the station, each visit a pure function of time
  missions.js         the ports' boards and what each kind of mission takes
  career.js           the pilot's record: credits, rank, standing, missions in hand, fuel and hull
  panels.js           the navigation list, the galaxy map and its route settings, the comms and role panels, a port's services
  galview.js          the Milky Way's galaxy map worked out: its camera, zoom tiers, star budget, grid tiers, names (pure)
  mapmode.js          the galaxy map's modes (allegiance, economy, government, security, star class, visited): categories, palettes, legends, hidden sets, route switch, the DISPLAY switches (pure)
  constellations.js   the real constellations' lines between the catalog's real stars (pure)
  galmw.js            the Milky Way's galaxy map drawn: its grid, its stars in the galaxy's picture, its landmarks
  sysmap.js           the system map: the chart of the star, its worlds and what hangs off each (laid out once for every zoom, binary
                      pairs side by side under a bracket); a world in focus, turned and lit, its pick framed and followed; a port in
                      focus, its model turned over its world, its ground or its clouds
  combat.js           lasers, shields, damage, and the minds of pirates, patrols and traders
  menuscene.js        the main menu's backdrop: the first scene (Mavis 1102 and a spire station staged in front of it, the
                      camera's drift, the station's lamps blinking), the backdrop that draws whichever scene is picked,
                      the game's name and the menu drawn over it
  menustages.js       scenes 2 to 5 (Earth and Tsiolkovsky Station, an outpost at Pluto, Earthrise from the Moon, the
                      air at Sagan Spire with its traffic and fauna), the list of all twenty-one and which scene comes up
                      (random, never twice running, or `?menuscene=N`)
  menustages2.js      scenes 7 to 18 (a station at a black hole, Saturn's rings, the deep of Mavis 1102, an asteroid belt
                      outpost, Sirius, a hangar, Jupiter and Io, a drum with traffic, Earth eclipsing the Sun, a black hole
                      with a thin bright disk, Sagittarius A* as observed, a feeding black hole and its companion star;
                      built on the old painted Sagittarius A* stage, `stageSgrA`)
  menustages3.js      scenes 6 and 19 to 21 (the pulsar and its station in a moon's shadow, the storm on a ridge on Mavis
                      1102's moon, the outpost in a nebula, the combat zone with its tracers, shields and explosions)
  accretion.js        a black hole's accretion disk traced through bent light: the photon paths' table, the gas, which holes have one,
                      the companion star being eaten and its stream
  gpu-hole.js         a black hole on the graphics card: what its pass is handed (the plan, the block: flares, hot spot, jets' curves, the companion star)
  gpu-hole-glsl.js    its shader (the ray march, the lens, the jets), gpu-hole-draw.js its WebGL2 calls and tables
  gpu-models.js       the flight's models on the graphics card: meshes baked once (poly records, vertices), the texture atlas, each model's, station's and
                      rock's instance, the scene planned in one pass (what goes to the card, what stays), the lighting constants shared with render.js
  gpu-models-glsl.js  its shader (each polygon lit as model(), station() and rocks() light it; the raster's projection and depth), gpu-models-draw.js its WebGL2 calls
  menurender.js       the menu's renderer: the flight's, with the black holes' painted disk, the backlit ring of scene 15, the pulsar's
                      beams, the storm's cloud and bolts, the nebula's layered haze, a station in shade
src/ui/pilot.js       taking the helm, boarding the skiff and the rover; the flight session, its views and panels
src/ui/pilot/         the pilot's subsystems split out of pilot.js, each a factory xxxOps(pl) the coordinator calls (docs/engine/pilot-split.md):
                      travel (the jump flow), freecam, waypoints, scanner, galaxy-map (with routes and bookmarks), combat, port (services,
                      docked menu, crew, shipyard, outfitting), onfoot (the walk's hand-offs), view (camera, models, render options), hud
                      (hudOpts), system-map, panels (drawn), panel-keys (panelKey, padButtons); consts.js the command tables
src/ui/mainmenu.js    the main menu: when it comes up, its pages (main, options, save data, developer) and items, moving through
                      them and what each does (the pause menu's options are the same pages), the developer pages and their
                      lines, a new career (in the galaxy it was asked in), whether a developer page is there
src/persist/          localStorage snapshots (+backup slot), IndexedDB journal, export/import
src/dev/inspector.js  ?debug overlay — QA only, never part of the experience
src/dev/audio-catalog.js  every music track and sound the audio test page plays, as data (group, title, where it is used)
src/dev/audiotest.js  the audio test page (dev/audio.html): play/stop for each entry, one thing at a time per group, the master
                      volume, Cosmic Sirens' panel and the original recording's file input
dev/audio.html        the audio test page
src/audio/generator/  the score generator (plan.js the seeded planner, theory.js modes, chords and voice leading, score.js GeneratedScore, rng.js)
src/dev/score-generator.js, dev/score-generator.html  its dev page; data/score-presets.json its presets; tools/score-render.mjs renders one to a WAV
dev/menuscene.html    the main menu's backdrop at a moment of your choosing (`?menuscene=6&t=1.45`), for pictures and for timing
tools/menuscene-shots.mjs the menu scenes photographed (docs/menuscenes/, 320x180 and 3x) and timed in Chromium (Playwright)
dev/scores.json       the scores delivered in proposals/scores/, as tools/scores-index.mjs lists them (the audio test page reads it)
tools/measure-audio.mjs renders every music track offline in Chromium (Playwright) and measures it with tools/loudness.mjs (K-weighted loudness, peak, band shares); data/audio-levels-measured.json keeps the results
tools/scores-index.mjs writes dev/scores.json from proposals/scores/<id>/ (score.json read, the three files checked); --check only compares
src/main.js           browser entry
tools/run.mjs         terminal runner
tools/sheet2sprite.py a people's sprites lifted off its concept sheet (assets/concepts/peoples/), by a spec in tools/sheets/, into src/aliens/sheets/
tools/blender/render_sprites.py  Blender script: a character's sprite set (sheets and manifest) for src/render/spritechar.js
tools/make-test-sprites.mjs  a procedural test sprite set, in the same format
tools/ship-import.mjs a ship proposal (proposals/<id>/) brought in as src/ships/data/<id>.js, the proposal untouched
tools/earth-map.mjs   Earth's map (src/render/earthmap.js) from Natural Earth's public-domain GeoJSON, offline
tools/sea-bench.mjs   the sea's frame times in Node, Damian 1020 from 30 m to orbit at 1x and 2x (not a test: times vary by machine)
tools/giant-bench.mjs the gas giants' faces timed at 1x and 2x, against another tree's (--base DIR) turn about
```

### Determinism

`step(state, data)` depends on nothing but its arguments. All randomness
comes from a seeded PRNG whose state is serialized with everything else, so:

* the same seed gives the same life,
* a snapshot restored mid-run continues the identical timeline, and
* **catch-up equals live**: a tab closed for six hours replays exactly the six
  hours the viewer would have watched (tested against an irregularly pumped
  live runner).

Absences longer than `config.catchup.maxDays` (120) are booked as a torpor
stretch on the mission calendar rather than simulated tick by tick. 120 days
catches up in about 5 s in Node.

### The closed loop

| System | Depends on | Feeds |
|---|---|---|
| Reactor & battery | fuel, coolant loop wear, heat | every load; sheds grow lamps → lighting → galley/fabricator in *conserve* / *limp* modes |
| Thermal | reactor output, vent wear | component wear rate, reactor throttling, traveler stress |
| Water | recycler filter, dehumidifier, OGS draw | drinking, washing, tray irrigation, coolant purges |
| Atmosphere | plants & algae under lamps, OGS, scrubber cartridge | CO₂ → fatigue/stress, sleep quality |
| Hydroponics | lamps, pumps, humidity, CO₂, *tending* | O₂, food, seeds, morale |
| Food | harvests, algae vat, pantry, sealed emergency crate | hunger, meal quality → mood |
| Wear | run hours × heat | faults (minor → major), repairs, parts, feedstock |
| Traveler | all of the above | fatigue slows work and causes repair mistakes; stress, solitude, wonder/weariness |

Failsafes keep the ship from ever bricking: jury-rigs without parts, an algae
culture that never dies, a sealed water reserve and O₂ tanks, solar trickle in
limp mode, and a body-condition floor. Shortages become recovery chapters.

### Traveler AI

Utility scoring over ~35 actions with **task inertia**: an activity can only
be interrupted by urgent categories (critical, repair, needs, sleep), and only
by beating its score plus a commitment bonus plus a switching margin. Alarms
cut through sleep. Near-ties are chosen by weighted chance; distance costs a
little; leisure suffers from boredom; routines chain habits (wake → stretch →
water → wash → breakfast → dishes → scans → racks). Typical day: wake ~07:00,
three meals, ~2 interrupts, bed ~22:45.

### Spaceflight (Phase 2)

Nothing about the galaxy is stored: stars are regenerated from
`(galaxySeed, cube)` and systems from `(galaxySeed, starId)`. Only what the
traveler did and found goes into the snapshot (~40–70 KB after months).

* **Scale.** In-system distances in light-seconds, between stars in
  light-years. Planets follow Kepler orbits against mission time.
* **Gravity drive.** Exponential acceleration, gravity-well speed caps
  (`v ≤ 2001c · ((r−R)/well)^1.5`), and a 7-second approach rule. The ship flies
  in the destination's frame, steers around the star, and arrives in orbital
  cruise. Trips take 2–7 real minutes for inner worlds and longer for outer ones.
* **Hyperspace.** Preflight at the helm (1.5–3 min), 20 s charge, 32–48 s
  transit, emergence ~6 stellar radii from the new star. Fuel cost is
  `8 t · (d/range)^2.45`. The drive coil wears per jump.
* **Fuel scooping** (KGBFOAM stars). The traveler dives to ~1.55 radii and flies
  a heat ceiling (~0.84), checking more slowly when tired. Misjudged dives and
  lapses of attention push heat past 1.0, which damages the scoop manifold,
  hull, vents and sensors. The ship's computer cuts out when the tank is full,
  heat exceeds 1.1, or nobody is at the helm. Scoops typically peak at 0.8 heat
  and take 10–20 min.
* **Planetary approach.** Orbital cruise (4–7 min) → atmospheric entry with
  heating and buffeting → glide, or a powered descent on airless worlds →
  touchdown. About 10–17 min in real time. Ascent takes 5–8 min.
* **EVA.** Suit-up and airlock cycle, then a surface walk past features
  (outcrops, ice ridges, geysers, bio mats, anomalies) at 0.9 m/s. The traveler
  collects ore and ice, turns back on suit O₂, fatigue or a ship alarm, and may
  patch the hull while outside. Ore is refined into feedstock and ice is melted
  into the water loop, which closes Phase 1's slow feedstock drain.
* **Autonomous decisions.** A survey after each arrival builds an agenda
  (scoop, visit/scan/land/EVA, linger at beautiful worlds) weighted by
  curiosity, weariness, fatigue and fuel. Sleep and meals still win, so the
  ship holds orbit overnight. Wanderlust grows over the hours after arrival,
  giving roughly 2–3 systems per day.
* **Route plotting.** Prefers progress along the mission heading and rare
  stars, and never jumps to a non-scoopable star without fuel for two more
  jumps. If somehow stranded, a collector trickle refuels the ship.
* **Torpor.** Low-density rifts in the galaxy are crossed in torpor. The
  traveler winterises the hydroponics bay and enters the pod in the evening;
  10–15 real hours later the calendar has advanced years, always in whole
  days. Expect a crossing every few weeks: centuries of mission time over a
  few real years.
* **Mood.** Wonder rises with rare stars, notable worlds, first landings and
  awe at the viewport, with diminishing returns. Weariness is a separate axis:
  it is relieved only by genuine novelty and drifts up through monotony,
  strain and solitude. Microbial life is rare (a few times a season, mostly
  on earth-likes) and is confirmed only in person on an EVA.

### The observation window (Phase 3)

Everything is drawn procedurally into a 320×180 framebuffer at 32 px/m. It is
blitted at the largest whole-number scale (4× at 1280×720, 6× at 1080p) with
no smoothing. There are no image assets.

* **Room cameras.** Fixed side-on views. In rooms wider than the frame
  (hydroponics, engineering, corridors) the camera tracks the traveler with an
  eased, dead-zoned pan. Doors slide open as the traveler cycles a hatch.
* **Director.** When the traveler leaves a room the camera lingers 2–4 s on
  the empty room, then cuts. Corridor transits shorter than the linger are
  skipped. Jumps, arrivals, scooping, orbit insertion, entry, touchdown and
  liftoff cut to the hull camera. Discretionary cuts wait out a 20–90 s
  minimum shot. Every 12–25 min there is a brief hold on a room where
  something is happening (misting racks, an arcing junction box, a fault
  relay). Stepping outside switches to the helmet cam until the airlock
  closes again.
* **True scale through the glass.** Bodies are drawn from their actual
  angular size, so a world 1000 Ls away is a pinpoint and in orbital cruise it
  fills the viewport. Planets are textured spheres lit by their real star
  direction, with atmospheres, drifting clouds, rings and terminators.
* **Diegetic cues (spec §4)**, all drawn in the world:
  * **Scooping:** glare floods the bridge, amber then red caution strobes, waveform spikes, glowing radiator fins and vents, shield shimmer.
  * **Hydroponics:** crop stages by species, water gauges, grow-lamp color and ballast flicker, misting, condensation on the bay glass.
  * **Life support:** status LEDs per machine, the OGS bubbling, the dehumidifier fan stopping when it seizes.
  * **Wear and faults:** flickering corridor lights, sparks at the junction box, juddering pumps and reactor, scorch on the hull.
  * **Traveler:** slouch and yawns when tired, clutter on desk and counters, keepsakes on the quarters shelf, sketches pinned in the lounge.
  * **Logs:** text typing on the terminal while a log is written.
* **Lighting.** Circadian dimming, a dark quarters while the traveler sleeps
  (just the bunk lamp and the porthole), red emergency light in limp mode, and
  pink grow-lamp spill in the bay.

### The soundscape (Phase 4)

Everything is synthesised live with the Web Audio API from noise,
oscillators, filters and envelopes. There are no audio files.

* **Listening follows the camera.** Each source belongs to a room. In the
  watched room it is clear, one bulkhead away it is low-passed to about
  900 Hz at roughly a quarter of the level, and further away it fades to
  bleed. So the traveler's footsteps are muffled when you watch an empty
  room next door. The hull camera hears structure-borne propulsion; the
  helmet cam hears only the suit.
* **Vessel bed.**
  * Reactor sub-bass: strongest in engineering, deadened in the quarters, tracking reactor output.
  * Ventilation and electrical hum.
  * Thermal bulkhead creaks, more of them when the ship runs hot.
* **Room systems.**
  * Hydroponics: water circulation, misting cycles, grow-lamp ballast hum.
  * Bridge: console chirps, relay clicks, scanner sweeps.
  * Galley: heater and kettle.
  * Workshop: fabricator whir.
  * Life support: rhythmic recycler pumps and OGS bubbles.
  * Engineering: radiator hiss with heat.
  * Faults you can hear: a rattling pump bearing, an arcing junction box, a buzzing light strip.
* **Traveler foley.** Footsteps by floor material (grating, damp deck,
  padded, tile, deck plate), pneumatic hatch cycles, chair creaks, typing,
  utensils, water at the sink, wrench clanks during repairs, rowing strokes,
  a sigh with each yawn.
* **Propulsion.**
  * Drive charge: a rising spool-up whine.
  * Hyperspace: a roar.
  * Gravity drive: a harmonic hum whose pitch and brightness track speed, so it sinks as the ship slows near a mass.
  * Scooping: plasma rumble and crackle that grow with heat, hull groans, and the bridge warning chime.
  * Atmospheric entry: wind shear and buffeting rumble, with a thump at touchdown.
* **EVA.** Inhale/exhale breathing paced by exertion and fatigue, suit hum,
  comms hiss with dropouts, regolith crunch per step, outside wind muffled
  through the helmet (only where there is air), and airlock depressurisation.
* **Music.** When the traveler plays a recording, the room's speaker plays
  a generative piece seeded by the track number, through a small-speaker
  filter and the room's acoustics.
* **Room acoustics.** A synthetic convolution reverb sized to each room:
  tight quarters, ringing corridors and engineering.

#### The audio test page

`dev/audio.html` (the main menu's Developer page links to it) plays everything the game can sound, on its own:
the game's score in its three moods; Codex's ten scores (`src/audio/*-score.js`, written for exploring, mining,
combat and the gas-giant descent, four of them play in the game now (see the music section: Unbounded, Nightward, Far Horizon, Ring Harvest), the rest are not routed in yet; Crush Depth has its depth slider); Cosmic Sirens;
every `FlightAudio.play` sound (guns and hits, explosions, thunder, the drive and docking, comms and alarms, on foot,
the fauna's calls), the flight layers held steady (engines, gravity drive, hyperspace, scooping, gliding, the beam),
the ship's bed (every continuous layer of `engine.js`) and `synth.js`'s one-shot recipes. Each entry has a play/stop
button and a line on where the game uses it, or "Not in the game yet: meant for ...". One thing plays at a time in
each group; Stop all (or Escape) stops everything; the master volume is the page's own (kept in this browser). Every
music track plays through `src/audio/levels.js` (see below), so the level meter in the header reads about the same on
all of them, and the four tracks with an improved version have a second entry labeled "(improved)" under the original.
`tests/audiopage.test.mjs` checks the page lists every sound the audio code has, so a new sound that is not on it
fails the tests.

#### The score generator

`src/audio/generator/` makes a piece of music from a seed and some settings, and `dev/score-generator.html` (linked from the
audio test page) is where you steer it. Stage 1: nothing in the game plays it yet (the music director is untouched).

* **A pure planner** (`plan.js`: `generatePlan(seed, settings)`): the same seed and settings give the same plan, as plain JSON
  (nothing uses `Math.random`; each concern, such as the harmony, the melody, the bass and every section's kit, has a random of its own
  so moving one slider does not reshuffle everything). The plan is a form of 2 to 8 sections (A, B, A2 ...: intro, lift, peak, return,
  bridge, outro; the dynamics rise to a peak and fall back so the last section leads into the first), a mode and key, a tempo,
  a chord progression per section with voice leading (the first chord is voiced against the last, so the loop's seam is a chord change like
  any other), a melody built from a motif that comes back as a sequence, an inversion, a shifted or a changed rhythm and a closing phrase,
  a bass line, an arpeggio, string and bell layers, kit patterns with fills, risers and impacts, and each section's layer levels.
* **The settings**: five axes from 0 to 1, **calm to tense** (rougher chords: sevenths, flat ninths, a cluster and tritones; chords change
  every bar; notes come faster; a faster tempo within the range; chromatic neighbors in the melody; chords that hang), **warm to cold**
  (saws and triangles under a low filter against hollow squares and glassy partials with more resonance; major modes against minor and
  phrygian; hollow fifths; shakers against ticks), **sparse to dense** (how many layers play in each section, how often the melody rests),
  **dark to bright** (every filter 0.45x to 2.2x, the melody up to 8 semitones higher, brighter hats and bells, a sparkle layer), **grounded
  to vast** (notes 0.8x to 2.4x as long, a 1.8 to 8 s room with up to 0.42 wet, the echo, wider and higher pads with a slow attack, a chord
  every two bars); a **drive** (drone, pulse or groove), a **tempo range**, a **key and scale** (or "seed picks"), a **palette** (pads, plucked,
  bells, strings, percussion, each 0 to 1) and the **length** (bars a section, number of sections). The whole mapping is written at the top of
  `plan.js`, and `tests/score-generator.test.mjs` checks that each axis moves the plan that way.
* **The player** (`score.js`: `GeneratedScore`, the same shape as the other scores: `new GeneratedScore(ctx, out, { seed, settings })`,
  `setActive`, `dispose`, plus `setIntensity(0..1)`, which thins the high layers live, and `position()`): it schedules the plan 2 s ahead on the
  audio clock through `src/audio/improved/kit.js` (the improved scores' voices, room and echo; the kit gained an optional vibrato that nothing
  else uses). Timing and velocity are humanized from a hash of the seed, the lap and the event, so a render is repeatable. Each pad starts half
  its attack before its chord, so the loop's seam is a crossfade like every chord change; notes ring on over it, with no gap or click.
* **Loudness**: generated pieces play through `createMusicBus` with their own level id (`generated`, gain 1) and each plan carries its own gain,
  worked out **at runtime from the plan** (`planLoudness`: the layers' levels, weights and how long they play, the section dynamics, through a
  fitted line and the bus's measured slope of about 0.6 dB a dB), so a seed typed into the page is at the target too. It was fitted on offline
  renders of random settings (`node tools/score-render.mjs --fit 16 --gain 17`), and each preset's own offline measurement is kept in
  `data/score-presets.json`; the tests fail if a preset is more than 1.5 LU from -17 LUFS-eq, or if the generator changed since it was measured.
* **Presets** (`data/score-presets.json`: `{ id, name, seed, settings, measured }`; four to start from: open space calm and vast, planet surface
  curious, mining groove, tense standoff). On the page: Load, Save (downloads one preset's JSON, or Copy), paste an entry into the file to keep it.
* **The page**: the sliders and choices, a seed box with a random button, Generate / Play / Stop / Regenerate (a new seed, the same settings), a live
  intensity slider, a readout of the lap, section and bar, the plan as text (key, tempo, each section's chords and layers), a volume control,
  and **Compare**, which plays any of the audio test page's tracks at its own calibrated loudness.
* **`node tools/score-render.mjs <preset | --seed N [--settings json]> out.wav`** renders a piece to a WAV file in Chromium (Playwright, as
  `measure-audio.mjs` does: Node has no Web Audio, and the repo's stand-ins only record calls), through the music bus, and reports its loudness,
  peak and the loop seam (`--all dir` renders every preset, `--measure` writes the measurements into the presets file, `--fit` is for refitting
  the loudness model).

#### Music levels and small speakers

The tracks were written one at a time and did not match: measured offline (each rendered for 90 s, 195 s for
Cosmic Sirens, through an `OfflineAudioContext` in Chromium with the schedulers on a virtual clock;
`tools/measure-audio.mjs`, `tools/loudness.mjs`: ITU-R BS.1770 K-weighted loudness with gating, written "LUFS-eq"
since nothing is a file) they ranged from -23.9 to -52.6, 29 LU apart (Ore Run's peaks were at -29 dBFS), which is
what "in headphones they vary in volume, on speakers some can't be heard" was. `src/audio/levels.js` is the fix, one
table: a gain per track, to a **target of -17 LUFS-eq** (the middle of -16 to -18: music sits under the effects the
player must hear, so it is quieter than streaming music, but not below about -20, where a laptop speaker, which reads
5 to 10 LU less, loses it under the fan). Everything that plays music goes through `createMusicBus()`: the gain, a
reinforcement of the bass, a glue compressor (3:1 from -26 dB, so the sharp hits of the peaky tracks, 20 dB over their
average, are not 6 dB past full scale once the track is at -17), a limiter (-3 dB threshold, 20:1, 4 ms attack) and a
soft ceiling at 0.97 (nothing clips; the final peaks are all under -0.5 dBFS). The audio page puts every track
(the game's score, Codex's, Cosmic Sirens, the delivered ones, the improved ones) through it; the game's score
(`FlightAudio`, `flightsound.js`) does too, switching the bus to the mood's gain as the mood changes, ahead of the
MUSIC volume channel. The gains are measured, not guessed: `node tools/measure-audio.mjs --mode final --calibrate`
renders each track through the bus and rewrites the table by the error against the target (repeat until it settles).

**Small speakers.** A laptop speaker gives nothing under ~150 Hz, and several tracks live there (Last Stand had 97% of
its energy under 100 Hz, Far Shore (delivered) 93%, Far Horizon 86%). The bus takes the band under 120 Hz, saturates it
(an asymmetric tanh), keeps only what lands above 150 Hz (the 2nd to 5th harmonics of the bass line) and mixes it in
by the track's `bass` amount, so the bass is heard as its harmonics, the way psychoacoustic bass enhancers do. The
table's `bass` amount is set by the same calibration by measurement: the loudness after a 150 Hz high-pass (what a
laptop plays) must be within 8 LU of the full loudness (it was up to 15.4 LU down), and after a 60 Hz high-pass
within 5 LU; `tests/levels.test.mjs` checks both on the committed measurements.

| track | raw LUFS | now | peak raw / now (dBFS) | LU lost >60 Hz raw / now | LU lost >150 Hz raw / now | <100 Hz | 100-300 Hz |
|---|---|---|---|---|---|---|---|
| explore (game) | -30.1 | -17.0 | -18.5 / -6.0 | 1.9 / 0.6 | 6.6 / 1.7 | 77% | 16% |
| combat (game) | -30.6 | -17.0 | -18.0 / -0.5 | 2.2 / 2.5 | 8.5 / 5.5 | 82% | 17% |
| station (game) | -30.3 | -17.0 | -18.8 / -6.2 | 1.9 / 0.6 | 7.6 / 3.3 | 78% | 20% |
| Unbounded | -39.9 | -17.3 | -26.0 / -6.1 | 0.6 / 0.6 | 0.9 / 0.9 | 39% | 0% |
| Nightward | -39.6 | -16.4 | -26.5 / -5.3 | 0.7 / 0.7 | 2.3 / 2.3 | 44% | 22% |
| Far Horizon | -38.1 | -16.9 | -24.3 / -5.4 | 3.7 / 4.1 | 4.7 / 4.9 | 86% | 6% |
| Ore Run | -52.6 | -17.0 | -29.0 / -0.5 | 1.9 / 1.3 | 6.3 / 4.0 | 73% | 20% |
| Ore Run: Heavy Shift | -44.9 | -16.9 | -25.2 / -0.5 | 1.1 / 1.1 | 9.8 / 6.7 | 68% | 31% |
| Ring Harvest | -47.5 | -17.2 | -27.0 / -1.3 | 1.9 / 1.2 | 10.5 / 5.5 | 85% | 13% |
| Crush Depth | -27.5 | -17.0 | -12.4 / -5.0 | 2.4 / 2.2 | 4.3 / 4.1 | 81% | 10% |
| Contact | -49.1 | -17.0 | -25.9 / -0.5 | 1.7 / 1.0 | 5.0 / 3.0 | 74% | 18% |
| Last Stand | -33.3 | -17.0 | -18.9 / -3.5 | 3.3 / 2.6 | 15.4 / 7.1 | 97% | 2% |
| Far Shore (first) | -46.5 | -16.8 | -32.3 / -5.5 | 0.4 / 0.4 | 2.3 / 2.4 | 33% | 41% |
| Cosmic Sirens | -23.9 | -17.4 | -9.8 / -4.6 | 5.9 / 2.5 | 7.5 / 5.6 | 95% | 1% |
| Far Shore (delivered) | -38.7 | -16.9 | -23.8 / -4.5 | 4.7 / 4.3 | 6.5 / 6.4 | 93% | 3% |
| Between Departures (delivered) | -33.9 | -17.1 | -21.9 / -7.1 | 0.6 / 0.6 | 1.7 / 1.7 | 29% | 32% |

The spread went from 28.7 LU to 1.0. What the gains do not change is the music itself: a few tracks wander in loudness
inside themselves (Unbounded's 3-second loudness spans 15 LU between a swell and the gap after it, Nightward 11, Ring
Harvest 9), which a single gain cannot fix; the improved Unbounded is the answer for that one.

**Improved versions** (`src/audio/improved/`, entries labeled "(improved)" right after the original on the audio
page; the originals are untouched and remain the default, and nothing in the game plays the improved ones until the
player has heard them and chosen): the game's explore score, Unbounded, Last Stand and Ore Run, the four that measured
or sounded weakest.
* **Explore (improved)**: a chord progression that walks (a table of what may follow what) instead of four chords on a
  loop; the sparse arpeggio became a melody in the 400 to 1600 Hz range that returns transposed, inverted, shortened or
  not at all, with an echo; the root note carries its octave; an arc 61 s and 97 s long (two slow sines) sets the
  density and brightness, and the pads overlap so the loudness is steady (3-second swing 3.2 LU, was 7.0).
* **Unbounded (improved)**: a drone that never stops (55 Hz with its octave and twelfth) gliding to each root, swells on
  three clocks that overlap, a chord path that never repeats its last three roots, a slow mid-range melody (220 to
  520 Hz), bells with a long echo, a noise breath once a minute; the 3-second swing fell from 15.3 LU to 3.4.
* **Last Stand (improved)**: basses at D2 with their octave instead of 37 Hz, timpani with a beater click and a head tone
  at twice the pitch, ostinato strings an octave up with a bowed attack, brass that open as they swell, a hush instead
  of a gap, the voices spread over the stereo field, and sixteen-bar laps that differ (four progressions, a motif that
  reverses, snare rolls, bigger finales for four laps, then a march again): 53% of the energy under 100 Hz, was 97%.
* **Ore Run (improved)**: the bass an octave up (it was a 27 to 50 Hz saw) with a filter that opens on each note, a kick
  with a click and an octave-up copy, the lead an octave higher, a 24-bar form (grooves A, B, a breakdown, a build, a
  heavier chorus), the bass and lead drawn again each two bars from three variants, a minor stab and the tritone wail.

#### Cosmic Sirens

A slow, dark, sorrowful track for deep space, rebuilt as code from a 3 min 15 s recording (the player's, made by
another AI from the prompt "another cosmic exploration track reminiscent of The Odyssey - Sirens, in all its sorrow
and expansive void"). The recording is not in the repository; the rebuild follows it section by section, from
measurements of it: a sub-bass drone that moves D1, then F1 and A1 (D minor), C1 and G0, and over it the sirens,
single pure tones (G4, D5, E4) that swell in about a second and fade over six to ten, a call every 12 to 15
seconds; thin glass tones, quiet long hums, clusters of dissonant tones, a G4 that pulses about every 0.8 s, and
the loudest call of all at 2:35, the release, before the drone sinks and returns. The recording's stereo was
strongly out of phase (L/R correlation -0.5), which the rebuild does not copy: every tone is a mono source panned
only a little, so it sums to mono intact (an offline render of the loop has an L/R correlation of +0.99, and its mono sum is within 0.1 dB of one channel).

* **The arrangement is data** (`src/audio/sirens-arrangement.js`, `defaultArrangement()`): fifteen named sections with
  their times in the recording (the first call at 0:16, the great call at 1:30, the wail at 1:45, the swarm at
  2:00, the abyss at 2:27, the release at 2:35, the return at 2:51), each with parts (low drone, siren calls,
  glass tones, murmur, swarm, the wail, the release) that can be switched off, turned up or down, or removed,
  and sections that can be switched off, removed, repeated or reordered. A single tone can be switched off, too.
* **Seamless loop.** The drone never stops: the last section leads into the first, and edits that remove or
  move sections keep it closed (tested for every one-section edit). Tones are scheduled on the `AudioContext`'s own
  clock 24 s ahead, topped up twice a second, so a throttled background tab or a long stall does not drift it (a tone
  that should be under way is started part-way in); changing the arrangement while it plays re-plans from the same
  place in the same section.
* **Dark.** A low-pass at 3.2 kHz and a long, dark room; there is almost nothing above 4 kHz. The notes under 45 Hz
  get an octave-up partial (`tone.bassLift`) so a small speaker hears them; set it to 0 for the recording's pure sines.
* **On the test page** the sections are a list with switches, level sliders and reorder buttons, "from here" starts at a
  section, the edited arrangement is kept in `localStorage`, and Export JSON / Import JSON save and load it as a file
  (hand the file back to make it the default). Pick the original WAV from disk (it is played locally and never stored)
  and the rebuild can be heard against it, started in step, switching between the two while they play.

### Memory, logs and living details (Phase 5)

* **Episodic memory.** Notable events are appraised into structured records
  with the spec's fields (`timestamp`, `mission_year`, `system_id`,
  `star_class`, `event_type`, `emotional_weight`, `summary`,
  `callback_count`), plus valence, tags and a subject phrase.
  * Weights run from about 1.0 for confirmed life and 0.85 for an anomaly,
    through first landings, geysers and awe at a ringed giant, down to small
    things like a finished book.
  * Hardships (emergency rations, limp power, a cooked scoop manifold) are
    remembered too, with negative valence.
  * The heaviest 100 stay in the snapshot. All of them are written to
    IndexedDB `memories`, which keeps the callback counts current.
* **Logs.** The entry is composed when the traveler sits down, from the facts
  since the last one, then typed out on the terminal.
  * The voice is plain: crisp technical notes ("Hydroponic pump 2 started
    rattling at the bearing; swapped the pump 2 bearing seal before it got
    worse."), the racks and the galley, the day's finds, at most one line of
    quiet wonder drawn from the actual world's type, color and rings, and a
    little personal life.
  * Entries run 2–8 sentences, shorter on quiet days.
  * Generation is seeded per entry, so live play and offline catch-up write
    identical words.
  * `lint.js` bans melodrama (no "vast", "infinite", "tapestry", "the stars
    whisper", exclamation marks or run-on sentences). Tests check this over
    hundreds of real and fuzzed entries.
* **Callbacks and reflection.** About a third of entries return to an older,
  weightier memory, preferring ones that echo the day ("Thought about the ice
  ridges on Nadir 8987 g 3 again today."). The `reflect` activity recalls one
  too: good memories ease weariness, hard ones add a little stress. Both
  increment `callback_count`.
* **Captions.** Quiet subtitles under the feed, shown only while an entry is
  being written and only when the camera is in that room. The text types
  sentence by sentence in step with the terminal. Turn them off with
  `"captions": false` in `cameras.json`.
* **Living details.**
  * The traveler reads through a shelf of invented books.
  * Instrument, sketching and chess skills improve with practice.
  * The instrument is audible from the quarters, with wrong notes and
    hesitations that fade as the skill grows.
  * Sketches pinned in the lounge are of remembered sights, cleaner as the
    hand improves.
  * Keepsakes collect on the quarters shelf and a star chart goes up over the
    desk.

### Persistence

* `localStorage`: your game (`terrarium.flight`, from `src/flight/savegame.js`) and your record (`terrarium.pilot`).
* `localStorage`: snapshot of the full simulation state (including RNG).
* IndexedDB: event journal, memories, and system records.
* Backup export/import via Ctrl+Alt+Shift+E / Ctrl+Alt+Shift+I.

## The racer's cockpit (the tile, `hover-racer`)

The reworked hover racer has a canopy that is parked open on the grid and closes during the countdown (the launch's clock: the tip comes down, then the lift, shut by 3 s, before the lift-off; `assets/models/hover-racer/boarding.json`), side thrusters, and a seated pilot behind the dash. The canopy's inside parts (`canopy_inside`, `canopy_pad`, `canopy_rams`, `screen_4`) move with it in the cockpit view. The level on the dash (`sight_level`) follows gravity's up alone (`follows: 'gravity'`, `src/vehicles/motion.js`), so it shows the craft's tilt, where the dice follow the felt pull. The orange and the stitch take the player's paint, the accent light the player's light. The grid pictures are in `docs/racer/` (`node tools/racer-shots.mjs`); tests: `tests/racer-rework.test.mjs`.
