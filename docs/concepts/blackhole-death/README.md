# Black hole death: concept storyboard

**A mockup, not the built feature.** It shows what the sequence in `docs/TODO.md` ("Crossing the point of no return", under Redline Burn) could look like. Nothing here runs in the game.

![storyboard](storyboard.png)

Each frame is also in `frames/` at 1280×720. The captions on the sheet give the beat and the audio at that moment. No audio has been made.

## How it was made

```
node tools/blackhole-death-storyboard-shots.mjs --out /some/scratch/dir
python3 tools/blackhole-death-storyboard.py --src /some/scratch/dir
```

Without `--src`, the tool reuses frames 1–10 from `frames/` exactly (halving the saved 2× picture) and redraws only frames 11–13. That's how the lost screen was updated.

1. The first tool runs the game in headless Chromium (SwiftShader, `?gpureal=1`, RENDER SCALE 2) and puts the ship at five distances from Brask 5766 A (`mw1:-1.-1.-1.32`, a fed black hole with a companion star), plus one chase view. No game code changed.
2. The second (Python with numpy and Pillow) paints the sequence on those frames at the internal 640×360, quantizes with a Bayer dither and scales up nearest-neighbor. Its lettering is the game's 3×5 font.

## Real and mocked

| | |
| --- | --- |
| Real (the game's renderer) | the sky, the black hole lens, the disk, jets and companion star, the cockpit canopy, the classic HUD, the ship in the chase view (frames 1–10) |
| Mocked | every warning banner and damage line, the escape margin gauge and escape vector, the drive drop line and the point of no return line, the comms text, the looking-back inset, the sky squeeze, blue and red tints, star streaks, radial stretch, shake, freeze, engine glow |
| Drawn from nothing | frame 11 (black), frame 12 (lost screen), frame 13 (clone bay) |

Things to know when reading the frames:

- **The HUD is laid over the sky as a mask.** It comes from a capture facing away from the hole, so its translucent boxes are approximated.
- **The HUD's own readouts do not react.** Speed, fuel flow, the gravity drive prompt and the hull ring show what the game shows today, so they disagree with the mocked warnings (the ring says 100% while the banner says HULL 9%).
- **Distances are for the picture.** The ship is placed where the lens has the size the frame wants. The numbers on the lines (the 4 s countdown) are invented.
- **The lost screen's figures are samples** (clone number, date, cargo, scans). The 5,000 cr rebuy is the survey ship's (`rebuyOf`, `src/flight/shiptypes.js`). It follows the proposed defaults under "Death and respawn: clones and insured ships" in `docs/TODO.md`, which the owner has yet to confirm.

## Physics notes

From the TODO entry:

- A falling observer would not see their own time freeze. That is how an outside observer sees them. The freeze is used deliberately as the final beat.
- The squeezed, blue-shifted sky, the redshift and the tidal stretch are real effects.

One correction to weigh when building it: **where** the blue and red go depends on how you are moving. For a ship hovering near the horizon, the outside sky packs into a bright, blue-shifted patch directly *away* from the hole. For a ship falling freely, the sky behind it is redshifted. The storyboard follows the design (a blue disk ahead, red and dim behind) as a dramatic choice, not as a simulation.

Also: tides at the horizon of a 15 solar mass hole are lethal well before the line. A supermassive hole such as Sagittarius A* would let a ship cross intact.

## Accessibility

With FLICKER on REDUCED, the shake and strobing are toned down. The stretch, the freeze and the black still play.

## The lost screen (frame 12)

Updated 2026-12-22 to the owner's clone rules. The heading is "CLONE 7 LOST" (the number counts the pilot's deaths). The word "respawn" is never used. There are two ways on:

1. **GENERATE CLONE 8 AT MOREAU EXCHANGE:** the ship is rebuilt from its last docking backup for the 5,000 cr rebuy.
2. **GENERATE NEW CLONE:** 0 credits and the base ship, with everything else wiped (maps, discoveries, reputation, ships). Only the clone count carries on; the "memories" are the player's own.

The clone count, cargo and scan figures are samples.
