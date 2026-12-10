# Audio score handoff

**Branch:** `codex/audio-score-handoff-2026-12-10`  
**Purpose:** Give Claude the five new procedural scores and a browser preview without changing `main`.

## Included

- `src/audio/combat-score.js` — Contact, for ship combat.
- `src/audio/cosmic-score.js` — Unbounded, for open-space exploration.
- `src/audio/planet-score.js` — Nightward, for planetary exploration on foot or in the rover.
- `src/audio/mining-score.js` — Ore Run, for active asteroid mining.
- `src/audio/giant-score.js` — Crush Depth, a depth-responsive gas-giant cue with a musical Shepard-tone layer.
- `proposals/cosmic-score/index.html` — selector and live Web Audio preview for all five scores, including a depth slider for Crush Depth.

The scores are synthesized in Web Audio; the preview needs no separate audio files. Serve the repository over HTTP and open `proposals/cosmic-score/` to hear them.

## Integration status

This branch adds the score classes, preview and handoff notes. It does not change the live game's `src/audio/flightsound.js` or `src/ui/pilot.js` routing. The current `main` has continued to evolve since these score drafts were made, so wire them against the current files on `main` rather than replacing those files with older snapshots.

Suggested mood routing:

- `combat` when an NPC is actively engaging the player; give it priority over other cues.
- `explore` during ordinary space flight.
- `planet` while exploring on foot or driving the rover.
- `mining` while the player's mining laser is actively working, with a short hold after the last burst.
- `giant` during gas-giant descent, passing normalized depth (0–1) to `GiantScore.setDepth()`.
- Preserve the existing station score and mute/audio graph behavior.

The score classes expose `setActive()`; the giant score also exposes `setDepth()`. The live game's audio update should select one applicable score at a time and fade the others out.
