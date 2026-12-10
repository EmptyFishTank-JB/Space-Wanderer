# Audio score handoff

**Branch:** `codex/audio-score-handoff-2026-12-10`  
**Purpose:** Give Claude the procedural score drafts and a browser preview without changing `main`.

## Included

- `src/audio/combat-score.js` — Contact, for ship combat.
- `src/audio/cosmic-score.js` — Unbounded, for open-space exploration.
- `src/audio/planet-score.js` — Nightward, for planetary exploration on foot or in the rover.
- `src/audio/horizon-score.js` — Far Horizon, a shared open-space and quiet night-side fieldwork score anchored by 42 Hz and 38 Hz sine tones.
- `src/audio/mining-score.js` — Ore Run, for active asteroid mining.
- `src/audio/mining-score-heavy.js` — Ore Run: Heavy Shift, a separate groove-forward variation. The original `mining-score.js` is preserved unchanged.
- `src/audio/mining-rings-score.js` — Ring Harvest, a slower, spacious mining cue for rings and asteroid belts.
- `src/audio/giant-score.js` — Crush Depth, a depth-responsive gas-giant cue with a musical Shepard-tone layer.
- `proposals/cosmic-score/index.html` — selector and live Web Audio preview for all eight cues, including both Ore Run versions, Ring Harvest, and a depth slider for Crush Depth.

The scores are synthesized in Web Audio; the preview needs no separate audio files. Serve the repository over HTTP and open `proposals/cosmic-score/` to hear them.

## Ore Run: Heavy Shift

Heavy Shift is an alternate arrangement in `src/audio/mining-score-heavy.js`; it does not modify the original Ore Run module. The 104 BPM mining groove has a firmer kick on the main beats, metal backbeat, syncopated lead-ins, and a repeating verse / open-chord chorus / breakdown / chorus-return shape. Select either Ore Run entry in the preview to compare them.

## Far Horizon

The linked Terminal Audio Compendium identifies the archive ambient as a 42 Hz sine at gain 0.04 and the live red layer as a 38 Hz sine with internal gain 0.5, targeting a 5% layer level. Far Horizon holds both frequencies steady at a restrained level, using their four-hertz difference for a soft beating foundation. Slowly changing open harmonies and sparse high tones carry the feeling of vastness. It has no mission pulse, percussion, or final cadence, so it can sit under ordinary space stargazing or low-key planetary sample collection.

## Ring Harvest

Ring Harvest is a separate 92 BPM mining cue for work among dense rings and broad asteroid belts. Its lower hauling pulse, slower resonant ore strikes, sparse grit, and open fifths give the debris field more room than Ore Run's busier, pirate-alert groove.

The preview separates composition playback from editable arrangement audition. **Play composition** uses the actual procedural score and moves the editor playhead silently. **Play timeline** auditions the editable parts and is disabled during composition playback; stop the composition before switching to the editor audition.

## Integration status

This branch contains score classes, the preview, and handoff notes. It does not change the live game's `src/audio/flightsound.js` or `src/ui/pilot.js` routing. The current `main` has continued to evolve since these score drafts were made, so wire them against the current files on `main` rather than replacing those files with older snapshots.

Suggested mood routing:

- `combat` when an NPC is actively engaging the player; give it priority over other cues.
- `explore` during ordinary space flight.
- `planet` while exploring on foot or driving the rover.
- `horizon` as an alternate exploration mood in regular space or during quiet planetary fieldwork.
- `mining` while the player's mining laser is actively working, with a short hold after the last burst.
- `mining-heavy` can be used instead of `mining` to audition the alternate arrangement; choose one Ore Run version at a time.
- `giant` during gas-giant descent, passing normalized depth (0–1) to `GiantScore.setDepth()`.
- Preserve the existing station score and mute/audio graph behavior.

The score classes expose `setActive()`; the giant score also exposes `setDepth()`. The live game's audio update should select one applicable score at a time and fade the others out.
