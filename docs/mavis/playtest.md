# Mavis 1102: the play test

The pieces of Mavis 1102 (the painted red gas giant, `docs/TODO.md`, "Places made by hand") that were "done, untested in play", played end to end
in the real game page on 2026-12-28: `index.html` in headless Chromium on SwiftShader (software rendering), through the browser's own keyboard,
the game's own controls and physics, as the golden run does. Not yet played on a real card (see "Still open").

```
node tools/mavis-playtest.mjs --renderer cpu --verbose                        # every step (clouds, sagan, huygens, sampling, lightning)
node tools/mavis-playtest.mjs --step sagan-walk,huygens-walk --renderer cpu   # the concourses alone
node tools/mavis-playtest.mjs --realgpu                                       # on the owner's card (the card renderer)
```

Each step starts from a single placement, the way the golden run's start is placed: the ship held still in Mavis's air a few km off an aerostat, or high
over the clouds. Every move after that is made with keys: the thrusters (Q/E, Space/C), the throttle (Shift+W/S), yaw (the arrows), the gear (L), request docking (B), launch
(Shift+L), the cargo scoop (Home), on foot W and the arrows and E, and the services' own keys. The steering is a small closed loop in the tool
(`tools/mavis-playtest-plan.mjs`: a key held for part of each tick); the tool never writes to the ship. Each step is checked against the game's own state, and a picture is kept.
By default each step runs in the morning where it's played (the mission clock moved on to a 40° sun) so the pictures are lit; `--as-is` keeps the
clock as a fresh save has it. The lightning step keeps the clock as it is.

The results are in `docs/mavis/playtest.json` (each check with its value) and the pictures are in `docs/mavis/shots/`. These were played on the processor renderer
(`--renderer cpu`): on SwiftShader the card renderer manages about 3.5 frames a second in Mavis's air and the processor about 14, so the long flights are played
there. All frame rates and times here are SwiftShader numbers on a shared, loaded 4-core container. The game's clock ran at about a third of
real time for much of the run.

## The checklist

| TODO item | Played | Result |
|---|---|---|
| Flying in its cloud layers | from 60 km over the 1 bar level (0.12 bar), nose 70° down, full throttle and C, down through the layers to the storm deck (2.5 bar at -30 km), then nose up and climbed back out to 55 km | **tested**: 5/5 checks. Pressure, wind and temperature read on the way; the hull held (rated 10 bar) |
| Sagan Spire: solid, landable pads | flown to each of its four pads by keys (out along the pad's arm, so the tower and envelope are never crossed), set down gear down | **tested**: all four pads landed (knock 0), lifted off with Shift+L |
| Sagan Spire: docking, boarding tube | B from 5 km out: a pad given ("cleared for pad n"); down on it, the tube out and sealed in four seconds; the port's services ours. Uncleared pads too: "UNCLEARED: REQUEST DOCKING B", then the tube once cleared | **tested** |
| Sagan Spire: services | Enter at the helm: the docked menu, Station Services | **tested** |
| Sagan Spire: traffic | its own ships to and from its pads (3 at the time), their comms lines heard | **tested** |
| Sagan Spire: Ring Promenade concourse | out of the seat, the airlock's hatch ("THROUGH THE BOARDING TUBE TO THE PROMENADE"), through the tube, walked by keys to the contracts terminal, the market stall, the outfitter, the crew board and the bar (a drink, a rumor), each one opened; back to the gate, "BACK ABOARD (PAD n)", the helm | **tested**: 19/19 checks |
| The Huygens Carrier: pads, docking, tube | all five pads down its deck, landed and lifted off; docking and tube as at the spire | **tested** |
| The Huygens Carrier: traffic | 2 ships at the time | **tested** (one wording bug fixed, below) |
| The Huygens Carrier: Keel Gallery concourse | the hatch ("THROUGH THE TUBE TO THE KEEL GALLERY"), the tube and lift, every counter walked to and used, coffee at the Ballast Cup, back aboard | **tested**: 19/19 checks |
| Lightning and its thunder | held 2 km over the 1 bar level in the stormiest air near the Huygens Carrier (storm 0.95) for 70 s of game time | **tested**: 25 bolts struck; thunder sent to the sound for 23 of them, each after its bolt by the distance at 0.9 km/s (1.1 to 13.2 s) |
| The atmospheric sampling contract | docked at an aerostat, a "Sample: ... gas" contract taken off the MISSIONS tab by keys; off the pad, dived to the band, the scoop out (Home), held in the band until the sample sealed, climbed back, docked, handed in on the HAND IN tab | **tested**: see below |

### The sampling contract, band by band

SAMPLING_TABLE

## Bugs found and fixed

Each one has a test.

1. **Pirates over an aerostat's pads.** Hovering 150 m over the Huygens Carrier's pad 5, cleared and coming down, the survey ship was attacked by pirates and destroyed.
   Main has since fixed this for all of a giant's air: no random pirate, and no police, in air thicker than 0.3 bar (`src/flight/combat.js` `giantAirOdds`,
   `QUIET_BAR`). The aerostats sit at 0.53 bar (Sagan Spire) and 0.61 bar (Huygens). This branch's own hook in `src/ui/pilot/combat.js` was
   dropped in favor of main's rule. `tests/aerostat-safe-air.test.mjs` checks that every aerostat's deck, and the air up to 8 km over it, is in that quiet air.
2. **The carrier's hatch named the wrong concourse.** Docked on the Huygens Carrier, the airlock said "THROUGH THE BOARDING TUBE TO THE PROMENADE" and then
   took you to the Keel Gallery. Each aerostat kind now names its own (`src/flight/aerostat.js` `tubeLabel`). Test: `tests/aerostat-tube-label.test.mjs`.
3. **The docking reply was shown twice.** "Sagan Spire: cleared for pad 2. ..." appeared on the message panel twice, once as the pilot's toast and once on the comms.
   It now appears once (`src/ui/pilot/consts.js` `dockReply`). Test: `tests/dock-reply.test.mjs`.
4. **Leaving the helm while docked said "The ship holds its course".** Down on a pad with the tube sealed, it now says the ship sits on its pad
   (`leaveHelmLine`). Test: `tests/leave-helm-line.test.mjs`.
5. **The carrier's traffic control talked about arms.** The Huygens Carrier told its ships to "come in along its arm" and "climb out along the arm",
   but its pads lie down its flight deck and it has no arms. A carrier now says "Come in over the stern, down the deck" and "Climb out off the bow"; the spire keeps its arms
   (`src/ui/pilot/consts.js` `padTrafficLine`). Test: `tests/aerostat-traffic-lines.test.mjs`.

## What went wrong in the runs (not the game)

- The first full run was cut short by SwiftShader under load. The descent through the clouds ran out of its time limit at 21 km (the dive was
  45°, the game's clock at a third of real time); it now dives at 70° with a longer limit. The promenade walks to the market and the bar ran
  out of time 3 m and 12 m short; the limits are longer now. The second runs passed.
- The Huygens Carrier's pads 1 and 5 were not landed in the first run: the set-down hit its time limit (120 s of wall time at about a third
  of game speed). In the second run all five pads landed. The limit is now 300 s, with progress lines.
- The Chromium page was killed ("Target crashed") five times: on Sagan Spire's third pad, and in the sampling runs on the way down or back
  up. These were not the game. The kernel log (`dmesg`) shows the container's memory cgroup running out each time: other agents' test suites were taking
  up to 5 GB each (`galmap-stem-radius`, a known memory hog among them), and the OOM killer took the headless browser's processes first
  (Chromium marks them `oom_score_adj` 300). To check for a leak, a soak (`--step soak`) left the page hanging in the giant's air off the Huygens Carrier:
  over 11 minutes (380 s of game time) the page's JS heap held at 273 MB and the renderer process at 775 to 905 MB, with no growth. The second full
  Sagan run (all four pads, the tubes, the walk) went through. Each band that was cut short was played again on its own (`--bands`).
- The first storm-deck hand-in failed because the tool flew the 7 km back to the carrier in reverse (the nose still pointed down-wind from the dive)
  and ran out of time. The tool now turns the nose to the goal when it's far.
- Once, the walker stopped just outside the Keel Gallery gate's reach as the keys were let go, so "BACK ABOARD" wasn't offered. The same walk passed
  in the next run. The tool now re-plans and walks again if the gate isn't in reach.

## Shots

SHOTS_TABLE

## An aerostat station "once the giant works properly"

The TODO entry ended "...lightning and its thunder (done, untested); then an aerostat station in its atmosphere once the giant works properly."
Git can't say when that clause was written: the repository's history starts at an import (`64b32dbd`, then `c6b9cfed` on 2026-12-21) that
already has the whole sentence, with Sagan Spire and the Huygens Carrier in it. The sentence itself answers the question. Each piece is listed with what's done ("an aerostat,
Sagan Spire (built, ...)", "a second aerostat, the Huygens Carrier"). The last clause, though, says "an aerostat station" with the indefinite article and the condition "once the giant
works properly". A third station added after the first two would have been "a third aerostat" in that list. This reads like the entry's original plan, written when it said only "built and bookmarked;
flying in its clouds", with the progress notes on the two aerostats added in front of it later. The README calls Sagan Spire "an aerostat station"
in those words.

**Decision: met.** Sagan Spire is that aerostat station, and the Huygens Carrier is a second. Both have pads, docking, services, traffic and a concourse,
and both now pass in play. No third station was built. The TODO entry is reworded to say so.

## Still open

- **A run on the owner's card** (`node tools/mavis-playtest.mjs --realgpu`, the card renderer). The pictures here are the processor renderer's, and
  on the processor renderer the lightning bolts barely show in a still picture.
- The pictures were taken in a fixed 640x360 window at UI size 1 and the classic HUD.
