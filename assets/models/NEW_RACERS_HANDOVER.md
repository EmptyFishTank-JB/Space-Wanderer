# Four new racers: Talon, Outrigger, Eleven, Pill (hulls)

In `assets/models/hover-talon/`, `hover-outrigger/`, `hover-eleven/`, `hover-pill/`: `geometry.json`, `geometry-lod1.json`, `materials.json`, same format as the others. `node tools/model-import.mjs hover-talon hover-outrigger hover-eleven hover-pill` (main at ccdd604) takes them as they are. Names are working names.

| Craft | Beam x length x height, m | Triangles, full / light | Nozzles | Skid groups |
|---|---|---|---|---|
| `hover-talon`: two long prongs, stacked engines | 6.4 x 11.4 x 2.7 | 24,126 / 4,384 | 4 | 6 |
| `hover-outrigger`: a cabin towed on trusses behind two big engines | 7.3 x 12.9 x 3.0 | 21,266 / 4,425 | 2 | 8 |
| `hover-eleven`: striped, number 11 | 6.1 x 10.6 x 2.8 | 15,406 / 3,484 | 4 | 6 |
| `hover-pill`: a sixteen-sided capsule with a glass nose | 2.9 x 8.6 x 3.0 | 24,254 / 3,406 | 7 | 12 |

- **Skids**: `ship.gear`, as before. Talon and Eleven: pad, `skid_leg_*` and `skid_ram_*` swing together, the pad stays level. Outrigger: the engines' skis draw up close under them (feet `skid_mid_f*`, `skid_rod_f*` slide along the ski); the cabin's go straight up in three stages (`skid_mid_r*`, `skid_rod_r*`).
- **Pill**: seven nozzles and pivots; 1 and 2 port, 3 and 4 starboard, 5 top, 6 bottom, 7 the big one in the middle. Its skid pads tilt about the fore-aft axis as they come up, so port and starboard are groups of their own.
- **Color**: `orange` is `player: "paint"`.
- **Not there yet**: no cockpit, pilots, boarding (canopies do not open) or side jets. There is a plain seat and dash in the hull (`cockpit`).

## To do in the game
1. `src/vehicles/model.js`: the four in the imports, `CRAFT`, `MODELS`, and a `CHASE_LIFT` each.
2. `src/flight/speeder.js` `HANDLING` and `racinghub.js` `CRAFT_INFO`: numbers and a blurb each (tried here with the placeholder's handling). Ideas: Talon fast and precise, wide turn; Outrigger strongest pull and top speed, heavy, slow to turn; Eleven the all-rounder, good grip; Pill heavy and sturdy, shoves others aside, slow off the line, very fast once it runs.
3. `rivalCraft` in `src/flight/race.js` if they should turn up as rivals. The Talon's full model alone is about `RACER_TRIS`.
4. The headlights' glow sits beside the canopy on these (they have no lamp parts).
5. Tests that name the craft list: `vehicles-import`, `vehicles-handling`.

Tried in a test copy (Mercury circuit): all four drawn, on their skids on the grid, skids up after the start.
