# The Plunge (working name)
A tube track: one long gentle climb, the start partway up it, and one great drop. A ride line only, as `lava-noodle` is: the game draws its own tube. The short version is `the-plunge-short`.

- Lap 27,353 m. Climb about 6 degrees over 85% of it, the start 44% of the way up on a level shelf. The drop falls 2,437 m in 3.5 km at up to 60 degrees: 13.6 s, 150 to 309 m/s.
- Flying laps by the game's expert driver at 9.81 m/s2: racer 157.8 s, saucer 163.3 s, sphere 168.6 s; no falls or wall knocks at 3.7, 9.81 or 25.
- Tightest bend 272 m, closest pass 225 m.

To add it to the game: `node tools/model-import.mjs the-plunge`, register it in `src/main.js` as the Lava Noodle is, and offer it on a race board (`src/flight/missions.js`).
To decide: laps (`tubeTrack` gives two, over 5 minutes here; one may suit it better); its tallest pylons are about 2,500 m high on 3.6 m wide columns.
