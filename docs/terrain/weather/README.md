# The weather on the ground (unified terrain stage 4)

Pictures for README "The weather on the ground", taken with `node tools/wx-ground-shots.mjs` on SwiftShader (the game held still at one moment; 960 x 540 of the 320 x 180 picture). Earth (real:sol), the Beetle parked on dry land about 20 degrees from the equator, the star 30 degrees up.

| file | what |
|---|---|
| `clear-ground-v1.png`, `clear-cab-v1.png`, `clear-cockpit-v1.png` | clear and dry: byte for byte the same as main (`--against`, with `--exact`) |
| `rain-v1.png`, `storm-v1.png` | rain forced (`window.__wx`): streaks near and mid, the far sheets, the ground wet with puddles |
| `snow-v1.png` | snow forced: flakes, fresh snow on the ground, its grain hidden |
| `wet-v1.png` | after the rain, the sun out: the puddles give back the sky, the star's glint in the near one |
| `rain-cab-v1.png`, `storm-cab-v1.png` | from the Beetle's seat: beads and runners on the windshield, the rain outside |
| `rain-cockpit-v1.png` | a Kestrel's cockpit on the ground: the water on its canopy (the screen pass: each drop a lens of the frame behind it) |
| `real-rain-v1.png`, `real-rain-cab-v1.png` | `--real`: a place and moment where the world's own field rains (a rainforest under nimbostratus, 22 deg C) |
| `real-snow-v1.png`, `real-snow-cab-v1.png` | `--real`: where it snows (-8 deg C, snow beginning to lie) |
| `*-v3.png`, `strip-v3.png` | the same on terrain version 3 (`--terrain 3`: the unified surface) |
| `strip-v1.png` | rain, storm, snow, wet, the cab, the cockpit in a row |

The forced pictures put rain under whatever sky the field has at that moment (a blue one here); the `--real` ones are the field's own weather, rain under its own cloud.
