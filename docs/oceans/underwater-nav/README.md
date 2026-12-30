# Underwater navigation: the submersible racer

The owner's ask (2026-12-30): "Work on the underwater stuff. Get a racer and use it for testing for the underwater navigation and visuals."

This adds a racer that dives. It drives under the water with buoyancy, ballast, water drag, jets, waves, pressure and the seabed. It has a dive HUD, a test scenario the game opens on directly (`?underwater=racer`), and a test drive tool driven by keys. The underwater **picture** is today's under-water pass (`src/flight/gpu-under*.js`), untouched. Another agent (branch `claude/wip-ocean-rework`) owns the underwater visuals. When this was written, that branch had no interface file (`docs/oceans/rework/README.md`) yet, so nothing here depends on it.

## Try it

- `?underwater=racer` on the game's address (with `&skipmenu=1` to skip the main menu). It jumps to the Mavis system and moves the clock forward to the next morning on Damian 1020. The Pill floats there with its tanks blown, 12.4 km east of the coast's middle (Tideglass reef), over 255 m of water, facing west up the shelf's slope. Options: `&view=chase|close|nose`, `&dist=<m>` (distance from the coast's middle: closer is shallower, 4 km is the 27 m plateau), `&day=0` (leave the clock alone), `&step=<s>` (a fixed step each frame, for the tool).
- The marks on the floor ahead are a **WRECK** (340 m, floor 240 m), the **VENTS** (720 m, 224 m: three chimneys with plumes), the **ROCKS** (1,080 m, 209 m) and a **BEACON** (1,450 m, 194 m). Each has a buoy over it on the surface with a down-line to the floor, and a lit beacon beside it on the floor. The mark the HUD points to has the lit checkpoint buoy and a cyan beacon. The others are white spars with amber beacons.

| | Pad | Keyboard |
|---|---|---|
| throttle (the jets) | RT | `W` |
| reverse the jets (brake) | LT, or B held | `S`, Space |
| steer | left stick X | `A` `D` |
| **dive planes: nose up, down** | **left stick Y** | **`E` up, `Q` down** |
| **ballast a setting heavier** (SURFACE, NEUTRAL, DIVE) | **RB** | **`F`** |
| **ballast a setting lighter; held 0.8 s: EMERGENCY BLOW** | **LB** | **`G`** |
| jet burst (boost) | A | Shift, Tab |
| next mark | D-up | `N` |
| camera: chase, close, nose | Y | `V` |
| back to the start | X | `R` |
| look round | right stick, right mouse button | |

These are the speeder's own bindings with four new ones in its place: `speeder.pitch` (LY), `speeder.ballastUp` (RB), `speeder.ballastDown` (LB, a hold), and the keys `speeder.kPitchUp` and `speeder.kPitchDown`. They are on the Controls screen and in the speeder's help.

## What it is

**The craft: the Pill** (`hover-pill`). Of the racers, its hull is the one built like a submersible:

- a sixteen-sided capsule, the shape a pressure hull wants;
- a glass nose (the `nose` camera looks out of it);
- seven nozzles, one on top and one underneath, as a submersible's vertical thrusters would be.

The water race's hover racer has a lifting canopy and an open, skid-mounted layout, so sealing it would be the less believable story. `&craft=` takes any other racer for the look; the physics stay the Pill's.

**The physics** (`src/flight/subdive.js`, pure; the world comes in through an `env`):

| | |
|---|---|
| Buoyancy | Six upright columns, each with a share of the 9.5 m3 buoyant volume, displace the water they stand in against the wave surface at each. It floats, pitches and rolls on the waves. Fully under, it has its whole volume less the hull's squeeze (0.2% each 100 m). |
| Mass, reserve | 7,600 kg dry. Blown, it floats with 22% of its volume (0.65 m) out of the water. |
| Ballast | 2.5 m3 of tanks: SURFACE (blown), NEUTRAL (a trim pump holds the weight at the lift at the present depth), DIVE (flooded: 425 kg heavy). Flooding 0.08 a second, blowing 0.25, the emergency blow 1.2. |
| Drag | Quadratic, per hull axis: Cd x A 0.64 m2 along, 9 across, 20 up and down; 1025 kg/m3 against 1.2 in the air. Added mass 0.1, 0.8 and 1.0 of its mass on those axes. Wave-making drag while half in, half out. |
| Thrust | 47 kN of water-jets, only while their intakes are wet. Top speed 12.0 m/s submerged (23 knots), 10.0 on the surface. The burst is x1.7 (15.3 m/s) for 3 s off a meter that refills in 7. Reverse is 35%. |
| Turning | Yaw up to 0.3 rad/s at speed (a 40 m radius at 12 m/s) and 0.1 still. Pitch rate 0.4 rad/s, the steepest dive or climb 45 degrees. Under the water the hull rights itself (its middle of buoyancy 0.18 m over its weight). In the air its nose follows the flight path. |
| Waves | The columns ride the surface (`sea.js seaSample` at the mission's time, the waves the floating ships use). Under it, the waves' pressure gradient pushes it, fading as e^(-d / 15 m). It drifts with the surface current (`float.js driftOf`), which fades with depth. |
| Pressure | 1.013 bar + rho g d. Rated 250 m (26.1 bar), CAUTION from 200 m, HULL STRESS: SURFACE past 250 m (the hull wears as the square of the overshoot), CRUSH DEPTH: SURFACE from 315 m, crushed at 350 m (then back to the start). |
| Seabed | `world3d.js floorAt`, the floor the near mesh draws. The bow, middle and stern are kept out of it. The floor's slope is the contact normal. A knock above 1.2 m/s, hull damage above 3 m/s, a scrape along it. The sonar reads the gap under the keel and the higher of the floor 25 m and 50 m ahead. |
| Events | `dive` (top 0.8 m under), `surfaced`, `breach` (most of the hull out, still rising, within 3 s of being wholly under), `splash` (coming back down into it), `knock`, `warn`, `ballast`, `crushed`. |

**The session** (`src/flight/divesession.js`) gives the speeder side what a race gives it, with the same buttons, view and HUD hooks:

- the camera, with three views: chase, close, nose;
- the Pill's model, with its level of detail, the card's dithered plan and the skids stowed;
- the marks: buoys at the sea's height with down-lines, the wreck (`divemesh.js`: a 44 m freighter listing 25 degrees, its deckhouse and mast), the vent field, the rock garden and the beacons;
- the headlights (two beams and a down light, as the renderer's `lamps`);
- the jets' bubbles, the vents' plumes, and the spray of a breach and a splash;
- the HUD's numbers.

The chase camera takes a third of the hull's pitch when deep and none near the surface, so a breach is seen from over the water. The eye never goes under the floor.

**The HUD** (`src/flight/divehud.js`, in the racing HUD's style):

- top left: depth, and pressure on a gauge against the rating (amber mark at 80%, red mark at the rating), with the warning word;
- top middle: the compass tape with the next mark's caret on it;
- top right: the mark's name, distance and floor depth;
- left: vertical speed and the trim (RISING, NEUTRAL TRIM, SINKING), or the pitch on the surface;
- bottom left: the ballast setting, the tanks' fill and the hull;
- bottom middle: the sonar (seabed under the keel, the floor ahead, TERRAIN AHEAD, a ping);
- bottom right: speed in m/s and knots, and the boost meter;
- middle: the surface arrow and its distance when deeper than 12 m (the way up as the camera sees it), messages, and HULL CRUSHED.

## The test drive

`node tools/underwater-run.mjs [--realgpu] [--out DIR] [--step 0.1]` drives the dive only by keys through the game's control layer. It runs on a fixed step of 0.1 s a frame, so a run goes the same way however slow the card is. The dive's own clock is held for each picture.

The drive: afloat at the start; F F (DIVE), W and Q; pictures at 20, 80 and 200 m. Then E to level off and G (NEUTRAL). It cruises along the floor (the tool's own pilot holds the keel about 8 m over the floor and the nose on the mark, by keys) to the wreck (with a picture from the nose), then the vents. Then a turn (D), then G held (emergency blow), E and Shift to the surface, the breach, the splash, and afloat again. The tool reads nothing back from the card. The game's own readback counter is reported, and it is 0 in every step.

Results: `run.txt` and `run.json` (SwiftShader here: **the frame times are the software card's**, 0.5 to 1 s a frame, not the owner's 3060 Ti). The coordinator's `--realgpu` run writes `run-realgpu.txt`.

The final SwiftShader run (1,180 s wall time for 119 s of dive; readbacks 0 in every step):

```
underwater test drive (SwiftShader: frame times are the software card's), step 0.1 s a frame, 960x540
step            sim s   depth m  speed m/s  vz m/s  seabed m  pitch  ballast  hull  frames  avg ms  p95 ms  readbacks
01-afloat         2.2      0.6        0.4    -0.1     253.5     -2  surface  100%      19  2720.2  40475.2          0
02-depth-20       8.8     21.9       11.2    -7.2     230.2    -45  dive     100%      70   817.3  1087.6          0
03-depth-80      16.3     82.0       12.2    -8.7     167.7    -45  dive     100%      79   627.7   744.1          0
04-depth-200     29.7    201.9       12.3    -9.1      42.0    -45  dive     100%     138   736.8  1193.1          0
05-wreck         38.2    232.8       11.6    -0.4       7.1      3  neutral  100%      89   693.7   830.9          0
06-wreck-nose    39.5    234.4       11.8     0.1       6.5      3  neutral  100%      18   922.4  1142.8          0
07-vents         72.1    217.2       12.0     0.5       7.5     -1  neutral  100%     240   705.1   867.3          0
08-turn          78.5    219.2       11.1    -0.4       4.9     -1  neutral  100%      68   734.6   835.1          0
09-ascent-40     97.7     35.5       14.6    11.1     191.4     45  surface  100%     196  1022.0  1375.4          0
10-near-surface  100.6      4.6       14.7    11.1     224.3     45  surface  100%      34  1128.0  1293.3          0
11-breach       101.3      0.0       13.1     9.3     231.8     42  surface  100%      11  1113.7  1252.7          0
12-splash       103.8      0.9       12.1    -8.1     229.6    -27  surface  100%      30   940.9  1289.3          0
13-afloat-end   119.1      0.6        1.7     0.0     228.2      2  surface  100%     157   814.4   959.2          0
```

From it: on the way down it passes 20, 80 and 200 m at 11 to 12 m/s, 45 degrees nose down, sinking 7 to 9 m/s. Along the floor the tool's pilot holds the keel 5 to 7.5 m over it at 11.6 to 12 m/s, in NEUTRAL, with the tanks at 82%. The climb from 219 m to the surface takes 22 s (blown, nose up, the jet burst on and off its meter: 14.7 m/s, rising 11 m/s). It breaches at 9.3 m/s and splashes down at -8.1 m/s, and 15 s later it lies afloat (0.6 m, still).

## Shots (SwiftShader, 960x540 of the game's 320x180)

| | |
|---|---|
| ![](01-afloat.png) afloat at the start | ![](02-depth-20.png) 20 m, nose down, DIVE |
| ![](03-depth-80.png) 80 m | ![](04-depth-200.png) 200 m: CAUTION |
| ![](05-wreck.png) along the floor at the wreck | ![](06-wreck-nose.png) the wreck from the glass nose |
| ![](07-vents.png) the vent field, its plume | ![](08-turn.png) a turn along the floor |
| ![](09-ascent-40.png) coming up: 40 m, emergency blow | ![](10-near-surface.png) just under: the surface from below |
| ![](11-breach.png) the breach | ![](12-splash.png) the splashdown |
| ![](13-afloat-end.png) afloat again | |

## What the owner should judge in play

1. **The feel of the water.** Does the Pill feel heavy and slow in the water and light on the surface? Things to try: the float at rest, the drag when you let go of the throttle (from 12 m/s it slows to a crawl within about six lengths), the 45-degree limit, the 40 m turning circle. Tell me if it should be quicker (a racer) or more ponderous (a submersible).
2. **Ballast on the bumpers.** Is RB/LB stepping SURFACE, NEUTRAL, DIVE, with LB held to blow, natural on the pad? Or should the triggers be ballast, as Grok Bot's spec 5.5 suggests (then thrust moves elsewhere)?
3. **The dive itself.** Is a powered dive with the planes (left stick Y) plus DIVE ballast the right way down, or should flooding alone sink it faster (it sinks at 0.65 m/s flooded today)?
4. **The breach and the splash.** With the jets, nose up and the tanks blown from depth, it leaves the water rising 9 to 11 m/s, so its middle goes about 6.5 m over the water (its keel 5 m) before it falls back. It is dramatic for a 10-tonne craft. Too much (more drag at the exit, or no jet burst on the climb) or just right for a racer?
5. **Navigation in the gloom.** At 200 m and more, on Damian's clear water, the under-water pass leaves the floor dim but visible. Is the HUD enough to find the marks by: the surface arrow, the mark caret, the sonar? The headlights don't visibly light the floor (see TODO).
6. **The HUD's density** at 1X: it is the racing HUD's size. Is anything missing, or too much?

## Decisions

- **The Pill, sealed, is the submersible racer.** It is the capsule hull with a glass nose and vertical nozzles. The hover racer stays the water race's surface craft.
- **It runs through the speeder side** (`src/ui/pilot-race.js`), not a new flying mode. `pilot.js` is unchanged. The dive is a session the race layer starts when the spec's track is `{ kind: 'dive' }`.
- **The felt world is the drawn world.** The seabed is `world3d.js floorAt` (what the near mesh draws), not `sea.js bedAt` (what the waves shoal on). Past 3 km from Damian's coast the two disagree: `bedAt` holds a 27 m plateau while the drawn floor falls to 255 m at the site. Grok Bot's spec (one floor, item 3) and the TODO already note this.
- **No renderer change.** The underwater picture is today's pass. The new things in the water use existing channels: `built` models, the renderer's rocks, its lamps and its puffs.
- **Ballast is three settings plus an emergency blow,** not an analog trim. That is controller-first, and NEUTRAL's trim pump compensates for the hull's squeeze with depth, so the player doesn't fight it.
- **A fixed step for the tool** (`?step=`): a test drive is repeatable on a slow software card.

## TODO

- **Vehicle lights in the water.** The headlights are handed to the renderer as `lamps`, but under the water they light nothing you can see. This is the under-water pass's job (the other agent's rework: Grok Bot's spec 4.5, lights through clustered lights). The hook is in place: `DiveSession.lamps()`.
- **Marine snow / particulate** (Grok Bot 4.4) belongs to the rework. The bubbles here are gameplay effects (jets, vents, spray).
- **The sonar fan** (Grok Bot 4.8): today an altimeter plus a two-point look ahead. A swept 64-ray fan drawn as a HUD tile, with the ping's two-way travel sound, is next.
- **Hull creaks and a pressure sound** from 75% of the rating; a splash and breach sound of their own (today the race's whoosh).
- **Rumble**: the race haptics run, but the dive has no layer of its own (wave slap, the seabed scrape).
- **A dive entry in play**: from the ocean station's moon pool launch edge (`moonpool.js DIVE`, "the future dive point"). Today it is a developer address only.
- **The seabed's two floors**: once `sea.js` reads `floorAt` (Grok Bot's item 3), the shoaling and the dive agree everywhere.
- **Collision with the marks** (the wreck, the vents, the rocks): today the Pill passes through them; only the seabed is solid.
- **Crush is a reset**: no wreck is left on the floor, and there is no sinking sequence.

## Done

- `src/flight/subdive.js`: the physics.
- `src/flight/divesession.js`, `divemesh.js`, `divehud.js`, `divedev.js`: the session, the site's meshes, the HUD, the dev entry.
- `src/ui/pilot-race.js`: the dive started, read and stepped through the speeder side.
- `src/ui/controls.js`: four bindings.
- `src/flight/hudstyles/index.js`: the dive HUD's dispatch.
- `src/main.js`: `?underwater=racer`.
- `tools/underwater-run.mjs`: the test drive.
- `tests/underwater-nav.test.mjs` (new, 9 tests): buoyancy equilibrium, ballast, drag and terminal speeds, the pressure warnings and the crush, surfacing, the breach and the splash, the seabed, the waves, the site on Damian and the HUD's numbers, the HUD's layout and the bindings.
