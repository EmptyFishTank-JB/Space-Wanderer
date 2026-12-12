# Ore Run — asteroid mining score

The procedural score lives in `src/audio/mining-score.js`. A recent player mining-laser firing updates `session.miningAt`; FlightAudio plays this cue for ten seconds after the last active mining burst, so it carries through target changes and collecting fragments. Hostile fire takes priority and switches to the Contact combat score.

Use `../cosmic-score/index.html` on the project web server to compare the original Ore Run and Heavy Shift variant with the other procedural scores.

## Ore Run: Heavy Shift

The alternate version lives in `src/audio/mining-score-heavy.js`; the original `src/audio/mining-score.js` remains unchanged. Heavy Shift gives the groove a more defined kick and metal backbeat, syncopated push accents, and a recurring open-chord chorus with a short breakdown before the return. Compare both Ore Run buttons in the shared score preview.
