# The Redline Burn

*(built 2026-12-28 on SwiftShader, untested in play and on a real card. The owner's spec: `docs/TODO.md`, "Redline Burn (owner, 2026-12-22)" and its refinements.)*

The Redline Burn pushes the main drive past its limit to climb out of a gas giant's depths. Before it there had to be depths worth climbing out of, so this work also adds the **deep air** (the drive losing its grip deep in a giant) and the **pressure's slow work** on the hull and its seals.

| File | What it is |
|---|---|
| `src/flight/redline.js` | The burn, the deep air, the escape margin and vector, the autopilot, the veer and tumble, the vent, the cooldown, the parts' damage, the pressure's wear on the hull and seals. Pure. |
| `src/flight/redline-air.js` | The one adapter for how rough the air is (see "The air's roughness"). |
| `src/flight/redline-hud.js` | The HUD: the escape vector cue, the margin, the redline gauge, the warnings, the push arrows and the edge glow. |
| `src/ui/pilot/redline.js` | `redlineOps(pl)`: the two keys, the HUD's data and prompts, the sounds and the rumble. |
| `src/flight/craft.js` | Hooks: the tick and the stick before the turn, the burn's thrust and the deep air's grip in normal flight, the hull and seals in `airStep`, the scoop shut while burning. |
| `tools/redline-run.mjs` | The scripted run in the real game (shots, `--realgpu`). |
| `tests/redline.test.mjs`, `tests/redline-hud.test.mjs`, `tests/redline-ice.test.mjs` | The tests (19). |

## The deep air

Deep in a giant, the main drive's exhaust pushes against the air's own pressure, so its thrust falls with depth. The share left is `1 / (1 + (bar / Pd)^4)`. `Pd` is the drive's rated ambient pressure: a share of the hull's rating (0.55 to 0.6 by ship), so a pressure hull bought at outfitting takes the drive deeper as well.

Flight assist has always held the ship up against gravity without showing it, and it still does wherever the drive can. Its authority (the **grip**) is `(thrust left - weight) / (full thrust - weight)`:

- 1 in thin air;
- over 99% at the 1-bar cloud tops for every ship;
- about 87% at 3 bar for the survey ship (50% for the Linnet, whose hull and drive are rated lowest).

Where the thrust left can't hold the ship's weight, flight assist loses its grip and the ship **sinks**, faster the deeper it goes. The HUD says by how much the drive is short ("SINKING: THE DRIVE 3.7 M/S2 SHORT").

**The danger zone** is where the drive's spare thrust is under 15% of the ship's weight, or the pressure is over 90% of the hull's rating. It runs from where the drive starts to fail down to where the hull gives way. It is the only place the burn can be lit: rare and situational, never a general speed boost. On Mavis 1102 (g 20.98 m/s²):

| Ship | Hull | The zone from | The drive can't hold below | The hull's rating |
|---|---:|---|---|---|
| Survey ship | 10 bar | 5.6 bar (about 61 km down) | 6.0 bar (about 63 km) | 10 bar (about 90 km) |
| Linnet | 6 bar | 4.0 bar | 4.25 bar | 6 bar |
| Courser | 8 bar | 5.15 bar | 5.5 bar | 8 bar |
| Latchwing | 9 bar | 5.5 bar | 5.9 bar | 9 bar |
| Kestrel | 12 bar | 7.8 bar | 8.2 bar | 12 bar |

## Other giants: the ice giant

The ice giant beside Mavis 1102 (Gauss 2724 f in the Milky Way) pulls 4.98 m/s², a quarter of Mavis 1102's pull. There the drive holds far deeper: the survey ship still has 23% of its grip at 7 bar. So the danger zone there begins at the hull, at 90% of its rating (9 bar, about 175 km down for the survey ship), not where the drive fails.

Its air is four times as tall for each bar, so a climb out is long. Just inside the zone, the margin is green and a burn gets out. Past the hull's rating (about 190 km down), a clean burn needs about 38 s and the margin says red: the drive coils burn out first, or the hull fails. `tests/redline-ice.test.mjs` checks both.

## The burn

| Ship | Thrust (times the normal drive's) | Duration (s, cool to the damage line) | Fuel (times the main drive's rated draw) | Autopilot authority |
|---|---:|---:|---:|---:|
| Survey ship (heavy) | 2.4 | 22 | 15 | 0.5 |
| Latchwing | 2.5 | 26 | 10 | 0.6 |
| Kestrel | 2.8 | 28 | 12 | 0.75 |
| Courser | 2.9 | 30 | 9 | 0.65 |
| Linnet (light) | 3.0 | 34 | 8 | 0.7 |

The skiff and the rover have no drive for it.

- **The thrust:** every bit of thrust goes down the nose, and flight assist is off, so the ship climbs by pointing. The thrust falls with depth like the normal drive's, but the chamber's overpressure gives it 2.2 times the rated ambient pressure.
- **The fuel:** 8 to 15 times the main drive's rated draw (`RL.MAIN_DRAW`, 0.02% of a tank a second). Normal flight's own draw isn't metered in the game, so this is the yardstick. The survey ship burns 0.3% of its tank a second. The fuel scoop closes while it runs: the deep air would otherwise refill the tank faster than the burn drains it.
- **The heat:** it climbs fast enough to take a cool ship from 20% to the **damage line** (92%) in the ship's duration. Heat sinks help, as they do anywhere.
- **The damage:** past 80% each part warns by name ("THRUSTER 2 OVERHEATING"). Past the line it takes damage, faster the hotter it runs, and faster again (up to four times) the longer the burn is held past its duration. The parts:
  - thrusters 1 (port) and 2 (starboard), one of them a little hotter by design (thruster 2 on the survey ship, so it warns first), and the one working a turn harder runs hotter;
  - the power plant;
  - the drive coils, which carry the overload and wear past the duration even below the line.
- **The cooldown:** 8 s, plus half the burn's seconds, at most 40 s.
- **The cut:** the pilot cuts the burn (R again). Out of danger for 2 s, with the drive holding and the hull within its rating, the autopilot cuts it ("Clear of the depths: burn cut").

**Damage afterward** changes the handling:

- **A weak thruster pulls the ship to its side** whenever the drive works (the stick has to hold against it), and it makes the drive weaker.
- **The plant** weakens the drive and the autopilot. Under 40% it fails the guidance.
- **The coils** weaken the burn. Gone, no burn at all.

Repairs at a port mend the parts and the seals (their cost is added to the hull's), and a ship the insurer replaces or a tow patches up starts whole.

## The escape margin, and the vector

**The escape vector** is the best direction to burn: straight up, leaned against any slip through the air across it (at most 0.35 of the way), so the thrust spends itself climbing.

**The escape margin** is an honest answer, never a dice roll. It simulates a clean burn, perfectly steered up the vector, from where the ship is (`escapeMargin`). The simulation runs the same thrust, gravity, drag, pressure, heat, part wear, seal leak and fuel as the flight, every half second for up to 240 s. It includes the swing onto the vector at the autopilot's turn rate, and it updates four times a second:

- **GREEN:** a clean burn gets out with nothing marked ("ESCAPE GREEN · 14 S BURN").
- **AMBER:** it gets out, but at a cost: a part damaged, the hull under 25%, or the heat over the line.
- **RED:** it doesn't, and the HUD says why:
  - "HULL FAILS";
  - "FUEL RUNS OUT";
  - "DRIVE BURNS OUT" (the coils fail first);
  - "TOO DEEP" (out of time);
  - "NO ESCAPE: PAST RETURN" (here even the burn can't out-push gravity).

The uncertainty is the turbulence and the steering, as the owner asked. In the scripted runs the margin said 13 to 13.5 s and the flown burn took 14 to 16 s. The tests hold the flight to within -30% and +60% of the margin. A red margin's flight fails as it says it will.

## Steering, the veer and the tumble

**The autopilot** holds the escape vector with a limited authority (0.5 to 0.75 of the stick). The pilot's stick adds its full authority on top, up to 1.3 together. Four things can be more than the autopilot can hold:

- **the air's shove:** a wandering push and a steady one, as strong as the air is rough, and 1.3 times the stick at turbulence 1 (see below);
- **a storm:** the rough air under Mavis 1102's storm is enough to overwhelm the survey ship's autopilot;
- **a damaged thruster:** its pull;
- **a guidance failure:** the heat over 98%, or the plant under 40%. The autopilot then does nothing.

The ship veers. The HUD draws the vector cue: a ringed chevron where to point, dotted from the boresight while off it, an arrow at the edge of the middle of the view when it's further out or behind (clear of the side panels). Amber arrows beside the boresight show which way the air is shoving, and the pad rumbles on that side.

**The tumble.** Off the vector by more than 55° for 1.2 s, and not closing on it, the ship tumbles like an unbalanced bottle rocket: 1.4 rad/s to begin with. Swinging round onto the vector at the light is not a veer. Kept burning, the spin builds by 0.7 rad/s² up to 3.2 rad/s, and its axis wobbles. Recovering is possible (refinement 1):

- cut the burn, and the spin dies away at 0.35 rad/s²;
- counter-steer (the stick against the spin) to take off up to 1 rad/s² more;
- under 1.4 rad/s, the autopilot catches it (0.5 rad/s² more) if the guidance works;
- under 0.3 rad/s, control comes back.

**The break-up.** Tumbling under the burn strains the frame: 6 s of a full-speed tumble with the heat over 90%, slower when cooler. With the heat over 90% when the strain is full, the ship tears itself apart (the hull goes to zero, and the game's destruction follows). Cooler, the frame is only overstressed: 12% of the hull, and the strain eases back. Only sustained neglect plus high heat destroys the ship.

## The emergency vent

The vent (SHIFT+R, or B with X on the pad) is always the last decision (refinement 6):

- it cuts the burn;
- it dumps 35% of the heat;
- the thrusters are out for 3 s, so the ship drops at its full weight;
- it costs 8% of the coils and 3% of the hull;
- the cooldown follows.

It works on a tumble too, and on a ship just running hot.

## The pressure's slow work on the hull and the seals

Past its rating the hull gives way as it always has (`craft.js airStep`, through `hullPressureRate`, the same formula). New below the rating:

- **The hull's fatigue:** from 75% of the rating, rising to 0.15% of the hull a second at the rating. It doubles under the burn's shaking, and the hull creaks now and then.
- **The seals' wear:** from 60% of the rating, 0.3% a second at the rating, and more past it. It is 2.5 times faster under the burn.
- **The leak:** worn seals let the hot deep air in. Heat comes in at up to 3% a second and hull wear at up to 0.2% a second (for fully failed seals at the rating), so a long stay deep costs even a ship holding its altitude.

The HUD shows "HULL SEALS 72%: LEAKING" under 80%.

The skiff and the rover feel the pressure as they always have.

## The air's roughness

`src/flight/redline-air.js roughAir(body, p, mt)` is the only place the burn asks how rough the air is. It reads the giant's gusts (`src/flight/giant-gusts.js gustAt`, merged from main 4e79df4b). Their intensity (0 to 1) is the roughness. It is built on atmosphere.js `turbulenceAt()` (the shear where cloud layers meet, the jets' edges, the storms) and grown by depth, the wind's speed and the storms.

The gusts reach the depths, rougher the denser the air, so the stand-in for the deep convection that came before them is gone. Survey-ship numbers on Mavis 1102 (mission time 1000 s):

| | 40 km down | 66 km | 84 km |
|---|---:|---:|---:|
| Calm air | 0.35 | 0.32 | 0.34 |
| Under the storm | 0.61 | 0.57 | 0.59 |

The stand-in gave 0.14, 0.24 and 0.37 in calm air, and 0.22, 0.38 and 0.51 under the storm.

The gusts also push the ship itself (`craft.js gustStep`), burning or not. `roughAir` only says how hard the air fights the burn's steering, and the shove's pattern is still the burn's own (`redline.js`). Nothing else in the burn reads the air's roughness, and `tests/redline-hud.test.mjs` checks that.

## Controls

| | Pad (Elite-style layout) | Keyboard |
|---|---|---|
| Redline Burn on, off | **B + Y**: B, the boost's button, held with Y, the drive's | **R** |
| Emergency vent | **B + X** | **SHIFT+R** |

Neither binding clashes with another ship function (checked by `conflicts()` in the tests).

- **B + Y:** B is a modifier only of combos (gear, lights, flight assist...), so the boost still fires on B's release when no combo was used. Y's own press (the drive) gives way to the more specific B+Y.
- **Why not SHIFT+TAB:** the boost's Tab is read while held, so SHIFT+TAB would boost as well. R is free on the ship's page: its rev 1 layout's R thrust is long gone. Both can be rebound on the Controls screen.

## The HUD, the sound, the rumble

Drawn over any HUD style, in the HUD's palette and font. It shows in the danger zone, while burning, tumbling, venting or cooling:

- **the escape margin** under the coordinates;
- **the warnings** under it, by name, at most three, red ones blinking;
- **the escape vector cue**;
- **the redline gauge** right of the pitch ladder: the heat against the damage line (red) and the warning mark (amber), and the burn's seconds against the ship's duration (green, red past it), with its seconds or the cooldown under it;
- **the push arrows**;
- **a red glow** round the picture's edge, pulsing and growing with the heat;
- **the prompts:**
  - R REDLINE BURN;
  - R CUT THE BURN, SHIFT+R EMERGENCY VENT;
  - COUNTER-STEER AGAINST THE SPIN;
  - VENTING: THRUSTERS BACK IN 3 S;
  - REDLINE COOLING: 23 S.

The plume glows red round the nozzles and down a longer, ragged stream. That glow is on the card only (`render.js plumes` with the card's particle list or blend layer). The processor's frame draws what it did.

**The sound** goes through `FlightAudio`:

- `redline(s, dt)`: the drive straining, its note climbing and its two saws beating faster as it heats, a ragged roar under it, both swinging with a tumble;
- the one-shots: `redlineOn`, `redlineOff`, `redlineVent`, `redlineAlarm` (the tumble's klaxon), `redlineFail`, `hullGroan`, `hullCreak`.

All of them are on the AUDIO TEST page. The camera shakes harder the longer the burn runs and the rougher the air.

**The rumble:**

- `redline`: the strain, heavy and uneven, rising through the burn;
- `redlinePushL` and `redlinePushR`: which grip the air is shoving toward, the strong motor and left trigger, or the weak motor and right trigger (refinement 5);
- `tumble`: pulses at the spin's beat;
- the kick at the light and the vent's shudder.

## Saves

The burn's state is `c.redline`, plain data saved with the ship (`savegame.js packCraft` keeps every field). A ship saved before this has none and gets it when first wanted; a garbled one is made whole (`rlState`). A save mid-burn resumes mid-burn. `c.rlAsk`, the key's request, lasts one step.

## The scripted run

```
node tools/redline-run.mjs [--realgpu] [--out docs/redline/shots] [--only escape,deep,tumble] [--ship survey]
```

The run uses the real game (`index.html`), held still for each picture with its clock frozen, and steps the flight at 30 steps a second. Runs come out nearly the same, not exactly: five runs on 2026-12-28 differed by a few hundred meters where the drive lost its grip, by about 50 m/s in the climb, and by a second in the burn's length. The keys are the game's own (R, SHIFT+R). It writes `shots/*.png` and `shots/run.json`. SwiftShader numbers (2026-12-28), survey ship:

- **escape:**
  - the dive from 38 km down, nose 55° down at full throttle (`escape-1-dive`);
  - by 66.7 km down (6.1 bar) the drive can't hold it, and it sinks at 84 m/s. The margin says GREEN, 13 s (`escape-2-sinking`);
  - R lights the burn (`escape-3-lit`, swinging up);
  - climbing at 383 m/s 8.5 s in (`escape-4-burning`);
  - the autopilot cuts it after 14 s, 62.6 km down and climbing at 549 m/s: 3.9% of the tank, heat peaking at 46%, nothing marked (`escape-5-clear`).
- **deep:**
  - 84 km down (8.6 bar), away from the storm, the margin is RED, DRIVE BURNS OUT (39 s) (`deep-1-red-margin`);
  - burned anyway, after 31 s the thrusters and coils are named, overheating and damaged, and the heat is at 120% (`deep-2-damage`);
  - SHIFT+R vents (`deep-3-vent`). The escape cue sits at the edge of the middle of the view when the vector is further out, clear of the side panels.
- Under the storm, the gusts are rough enough (0.6) that the deep burn tumbles before its parts are named, so the deep run is away from it.
- **tumble:**
  - under the storm with the guidance failed and nobody steering, it tumbles in about 3 s (`tumble-1-tumbling`, 2.8 rad/s);
  - R cuts the burn, and the autopilot has caught it within 6 s (`tumble-2-caught`).

The card's frame, holding the moment, took a median of about 89 ms on SwiftShader (34 frames; 199 ms in an earlier run the same day, so the software card's times swing widely). That is not the game's time: run with `--realgpu` on the owner's card.

## Left, and for the owner

- **The other danger zones** from refinement 4 aren't built: low and heavy in a strong well, a storm swell at sea, near a black hole. The game's normal flight has no gravity outside a giant's deep air (flight assist hides it everywhere), so there is nothing yet for a burn to escape there.
  - The zone test (`deepAir`) and the margin are written to take another source: a well's or a hole's pull in place of the giant's.
  - The black hole's point of no return maps onto the margin's "NO ESCAPE: PAST RETURN".
- **The numbers** need playing. They include each ship's thrust, duration and autopilot, the deep convection's strength, the tumble's rates, and the zone's 15%. They are all in `RL` and `SHIPS` at the top of `redline.js`.
- **The margin** stops at the first safe moment. It doesn't count the climb the ship coasts after a cut, so it is a little pessimistic, and the autopilot's cut a little late.
- **Not tried on a real card:** the plume's glow and the HUD at 1X HIGH (`node tools/redline-run.mjs --realgpu`).
