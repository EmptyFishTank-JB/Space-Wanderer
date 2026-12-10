# Procedural score preview

Open `index.html` through the project web server to switch among **Unbounded** (open-space exploration), **Nightward** (planet-side travel), **Far Horizon** (open space or quiet night-side fieldwork), **Ore Run** (active asteroid mining), **Ore Run: Heavy Shift** (a more groove-forward variation), **Crush Depth** (gas-giant descent), and **Contact** (ship combat). Selecting a cue fades the previous one down and starts the new score. Crush Depth has a depth slider that changes the live sound while you listen.

`src/audio/cosmic-score.js` is the procedural score for regular space exploration; `src/audio/planet-score.js` is used on foot or while driving the rover; `src/audio/horizon-score.js` is a shared, beatless exploration cue built around the compendium's 42 Hz and 38 Hz sine oscillators; `src/audio/mining-score.js` is the original Ore Run; `src/audio/mining-score-heavy.js` is the separate Heavy Shift variation; `src/audio/giant-score.js` is the depth-responsive giant cue; `src/audio/combat-score.js` remains the ship engagement cue.

`FlightAudio` accepts `mood: 'giant'` plus normalized `giantDepth` (0–1), and the pilot forwards `session.giantDepth` when present. This checkout does not yet simulate gas-giant descent or publish that field, so the live selector is currently the way to hear and adjust the score until the descent system is added.

The preview page imports the same Web Audio classes used by the game. These drafts are not connected to live gameplay routing yet. No separate music files are required.
