# Procedural score preview

Open `index.html` through the project web server to switch among **Unbounded** (space exploration), **Nightward** (planet-side), **Ore Run** (asteroid mining), **Crush Depth** (gas-giant descent), and **Contact** (ship combat). Selecting another cue fades the previous one down. Crush Depth has a depth slider that changes the live sound while you listen.

The five score classes are in `src/audio/`. They are procedural Web Audio pieces, so no separate music files are required. See [the audio score handoff](../audio-score-handoff.md) for the current integration status and routing notes for Claude.
