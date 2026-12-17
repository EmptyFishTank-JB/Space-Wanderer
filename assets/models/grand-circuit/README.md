# Grand Circuit (working name)
A huge, fast tube lap over rolling hills, about 12 x 7 km. A ride line only (`track.json`), as The Plunge's: the game draws its own tube.

- Lap 41,536 m. Flying laps by the game's own expert driver at 9.81 m/s2: racer 203.4 s, saucer 226.0 s, orb 242.9 s, with no falls or scrapes.
- The bowl (900 m radius, 88 m wide), the flyover (a 270 degree climbing turn that passes over its own way in), esses, two corkscrews, two hairpins, a ridge and a dip.
- Tightest bend 270 m, closest pass 169 m, tallest pylon 340 m. At two laps a race is about 7 to 8 minutes.

To add it: `node tools/model-import.mjs grand-circuit`, then register `src/tracks/data/grand-circuit.js` in `src/main.js` and offer it in `src/flight/missions.js`, as `the-plunge` is.
