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

In `playtest.json`, 144 of 145 checks pass. The one that fails is the whole sampling step's "ran to its end": the OOM killer cut it off, and its bands were played again on their own and passed.

| TODO item | Played | Result |
|---|---|---|
| Flying in its cloud layers | from 60 km over the 1 bar level (0.12 bar), nose 70° down, full throttle and C, down through the layers to the storm deck (2.5 bar at -30 km), then nose up and climbed back out to 55 km | **tested**: 5/5 checks. Pressure, wind and temperature read on the way; the hull held (rated 10 bar) |
| Sagan Spire: solid, landable pads | flown to each of its four pads by keys (out along the pad's arm, so the tower and envelope are never crossed), set down gear down | **tested**: all four pads landed (knock 0), lifted off with Shift+L; 37/37 checks |
| Sagan Spire: docking, boarding tube | B from 5 km out: a pad given ("cleared for pad n"); down on it, the tube out and sealed in four seconds; the port's services ours. Uncleared pads too: "UNCLEARED: REQUEST DOCKING B", then the tube once cleared | **tested** |
| Sagan Spire: services | Enter at the helm: the docked menu, Station Services | **tested** |
| Sagan Spire: traffic | its own ships to and from its pads (3 at the time), their comms lines heard | **tested** |
| Sagan Spire: Ring Promenade concourse | out of the seat, the airlock's hatch ("THROUGH THE BOARDING TUBE TO THE PROMENADE"), through the tube, walked by keys to the contracts terminal, the market stall, the outfitter, the crew board and the bar (a drink, a rumor), each one opened; back to the gate, "BACK ABOARD (PAD n)", the helm | **tested**: 19/19 checks |
| The Huygens Carrier: pads, docking, tube | all five pads down its deck, landed and lifted off; docking and tube as at the spire | **tested**: 41/41 checks |
| The Huygens Carrier: traffic | 2 ships at the time | **tested** (one wording bug fixed, below) |
| The Huygens Carrier: Keel Gallery concourse | the hatch ("THROUGH THE TUBE TO THE KEEL GALLERY"), the tube and lift, every counter walked to and used, coffee at the Ballast Cup, back aboard | **tested**: 19/19 checks |
| Lightning and its thunder | held 2 km over the 1 bar level in the stormiest air near the Huygens Carrier (storm 0.95) for 70 s of game time | **tested**: 25 bolts struck; thunder sent to the sound for 23 of them, each after its bolt by the distance at 0.9 km/s (1.1 to 13.2 s) |
| The atmospheric sampling contract | docked at an aerostat, a "Sample: ... gas" contract taken off the MISSIONS tab by keys; off the pad, dived to the band, the scoop out (Home), held in the band until the sample sealed, climbed back, docked, handed in on the HAND IN tab | **tested**: all three bands, each one paid; see below |

### The sampling contract, band by band

| Band | Aerostat | Board | Flown | Sealed | Handed in | Result in `playtest.json` |
|---|---|---|---|---|---|---|
| upper deck, 0.8-1.5 bar | Sagan Spire | 5 of its 6 rows air samples | dived to 0.6 of the band's top, leveled, C to the band, scoop out | 20.1 of 20 s, at 0.81 bar | +3,600 cr | `sampling` (the step's first band) |
| storm deck, 2-4 bar | Huygens Carrier | 5 of 6 | the same, down to 2.09 bar | 25.0 of 25 s | +6,900 cr, after 20 km back up and across to the carrier | `sampling-bands-1` |
| deep, 5-8 bar | Sagan Spire | 4 of 6 | the same, down to 5.19 bar (-59 km) | 30.1 of 30 s | +12,600 cr, after 73 km of climb and 33 km back | `sampling-bands-2` |

The hull (rated 10 bar) took nothing in any band. The whole step was played first in one page. Its upper deck band passed. Its storm deck band
was cut off on the way down when the OOM killer took the page (see below). The other two bands were then played again on their own (`--bands 1`, `--bands 2`).
The storm deck's own run passed, but its entry in the JSON was rebuilt from the run's log, because a second run, stopped as it started, had
written over it. The deep band was sealed in three runs. The first was stopped on its way back, to give the machine to the other steps. In the second, the OOM killer cut off the climb. The third went through to the hand-in.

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
- In one deep-band run, the ship was given the pad across the spire from where it was placed. The tool flew straight at that pad and stopped
  against the core: the tower and ring deck are solid, so that was correct. Then the tool set the ship down 650 m short, onto an arm's tube head, where it sat at 9.8 m
  (arm tops are walked on, not landed on, also correct). The tool now flies round outside the arms, a quarter turn at a time.
- Once, the walker stopped just outside the Keel Gallery gate's reach as the keys were let go, so "BACK ABOARD" wasn't offered. The same walk passed
  in the next run. The tool now re-plans and walks again if the gate isn't in reach.

## Shots

All from the processor renderer on SwiftShader, 640x360, in the morning where each was taken (the lightning in its own light).

| Picture | What |
|---|---|
| [lightning-1](shots/lightning-1.png) | a bolt in the storm (2 km over the 1 bar level) |
| [lightning-2](shots/lightning-2.png) | a bolt in the storm (2 km over the 1 bar level) |
| [lightning-3](shots/lightning-3.png) | a bolt in the storm (2 km over the 1 bar level) |
| [huygens-2-over-pad2](shots/huygens-2-over-pad2.png) | over pad 2, cleared, gear coming down |
| [huygens-3-landed-pad2](shots/huygens-3-landed-pad2.png) | down on pad 2, the boarding tube sealed to the airlock |
| [huygens-3b-landed-pad2-chase](shots/huygens-3b-landed-pad2-chase.png) | down on pad 2 from behind: the ship on the pad, the tube |
| [sagan-1-approach](shots/sagan-1-approach.png) | Sagan Spire from 5 km out |
| [sagan-2-over-pad2](shots/sagan-2-over-pad2.png) | over pad 2, cleared, gear coming down |
| [sagan-3-landed-pad2](shots/sagan-3-landed-pad2.png) | down on pad 2, the boarding tube sealed to the airlock |
| [sagan-3b-landed-pad2-chase](shots/sagan-3b-landed-pad2-chase.png) | down on pad 2 from behind: the ship on the pad, the tube |
| [sagan-4-services](shots/sagan-4-services.png) | the port's services from the seat |
| [sagan-5-concourse-arrival](shots/sagan-5-concourse-arrival.png) | arrived in the Ring Promenade by the tube from pad 2 |
| [sagan-6-board](shots/sagan-6-board.png) | the contracts terminal on the concourse |
| [sagan-7-concourse](shots/sagan-7-concourse.png) | the Ring Promenade |
| [clouds-1-high](shots/clouds-1-high.png) | 60 km over the 1 bar level, looking north over the cloud tops |
| [clouds-2-down-1](shots/clouds-2-down-1.png) | on the way down: 40 km, 0.25 bar |
| [clouds-2-down-2](shots/clouds-2-down-2.png) | on the way down: 18 km, 0.53 bar |
| [clouds-2-down-3](shots/clouds-2-down-3.png) | on the way down: 4 km, 0.87 bar |
| [clouds-2-down-4](shots/clouds-2-down-4.png) | on the way down: -12 km, 1.49 bar |
| [clouds-2-down-5](shots/clouds-2-down-5.png) | on the way down: -30 km, 2.52 bar |
| [clouds-3-up-1](shots/clouds-3-up-1.png) | climbing out: 10 km, 0.703 bar |
| [clouds-3-up-3](shots/clouds-3-up-3.png) | climbing out: 55 km, 0.145 bar |
| [sample-1-in-band](shots/sample-1-in-band.png) | upper deck band: 0.80 bar, the scoop out, filling |
| [board-huygens-taken](shots/board-huygens-taken.png) | the MISSIONS tab: a sampling contract taken |
| [sample-2-in-band](shots/sample-2-in-band.png) | storm deck band: 2.00 bar, the scoop out, filling |
| [huygens-1-approach](shots/huygens-1-approach.png) | Huygens Carrier from 5 km out |
| [huygens-2-over-pad3](shots/huygens-2-over-pad3.png) | over pad 3, cleared, gear coming down |
| [huygens-3-landed-pad3](shots/huygens-3-landed-pad3.png) | down on pad 3, the boarding tube sealed to the airlock |
| [huygens-3b-landed-pad3-chase](shots/huygens-3b-landed-pad3-chase.png) | down on pad 3 from behind: the ship on the pad, the tube |
| [huygens-4-services](shots/huygens-4-services.png) | the port's services from the seat |
| [huygens-5-concourse-arrival](shots/huygens-5-concourse-arrival.png) | arrived in the Keel Gallery by the tube from pad 3 |
| [huygens-6-board](shots/huygens-6-board.png) | the contracts terminal on the concourse |
| [huygens-7-concourse](shots/huygens-7-concourse.png) | the Keel Gallery |
| [board-sagan-taken](shots/board-sagan-taken.png) | the MISSIONS tab: a sampling contract taken |
| [sample-3-in-band](shots/sample-3-in-band.png) | deep band: 5.00 bar, the scoop out, filling |
| [sample-hand-in](shots/sample-hand-in.png) | the HAND IN tab: the sample handed in |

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
