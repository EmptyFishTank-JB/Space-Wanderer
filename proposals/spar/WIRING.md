# Spar — keel runner, interior proposal

This is a proposal for Claude. It is not wired into the sim. Do not replace the survey ship in place. Add Spar as its own hull when the engine can hold more than one interior.

Grok wrote this. Per the repo's AI policy, it is a note, not an engine edit.

## What it is

A 44 m one-person courier. The pressurized part is about 29 m. One deck, a single step up into the cockpit. No tower, no second living deck, no passenger cabins, no brig.

The trick is that most of it is not a room. The keel is a corridor you live in. The bunk and the galley are alcoves off that corridor, closed by a curtain and a fold table, not by doors. The cockpit is a tub you climb into, not a square bridge with four stations.

```
  aft                                                          fore

  HEART          BELLY              KEEL            THROAT    CUP
  reactor        cargo +            corridor        step      glass
  catwalk        fabricator         + cable tray    +0.45 m   blister
                 + lock (port)

                 POCKET opens port off the keel (bunk, no door)
                 KETTLE opens starboard off the keel (galley, no door)
                 MOUTH opens port off the belly (the airlock chamber)
```

Frame, same as `data/ship3d.json`: meters, x fore positive, y starboard positive, z up. Origin is on the keel deck plates at the belly/keel arch.

## What Claude should build

1. A hull id `spar` with the volumes, openings, and modules in [spar.json](spar.json).
2. A walk mesh from the volume boxes. Alcove openings are holes, not doors. The only real doors are the Heart bulkhead, the Mouth inner door, and the Mouth outer hatch.
3. The Cup console from `cockpit` in that file. Each control is its own interactable. The three screens are three objects, not one "helm" point.
4. Dressing: cable looms, grate-over-tank floor, reactor cylinder, canopy frames. These are listed per volume under `dress`. They are not gameplay stations.
5. Leave the survey ship and the wanderer alone.

## Palette

Oxidized bronze, soot, paper-white lamps, amber screens, one teal for data. No purple neon. No hazard-orange flight HUD pasted on every wall.

| token | rgb | use |
|---|---|---|
| plate | 92, 78, 62 | bulkheads, console shell |
| soot | 28, 26, 24 | shadows, tank void under the grate |
| cloth | 74, 64, 78 | bunk, seat cushion, curtain |
| lamp | 236, 228, 206 | practical lights |
| amber | 214, 148, 64 | screens, heat |
| data | 64, 140, 132 | data looms, plot screen accents |
| warn | 168, 56, 44 | extinguisher, drive-arm, alarm |
| glass | 150, 176, 186 | canopy, portholes |

## Cockpit, and why it is shaped this way

You do not stand at a helm. You sit. The canopy is three panes: a raked center and two cheeks. The console is a horseshoe around the seat.

- Left hand never leaves the flight controls. Stick, throttle with three detents (idle, cruise, burn), lights, gear.
- Eyes sit on a stack of three screens, top to bottom: attitude ball, local plot, power. Each screen is a button. Pressing it cycles that screen's page. They are not a menu.
- Right hand is the ship as a household: comms handset, fuel, cargo mass, three nav bookmarks, airlock lamp.
- Overhead is eight breakers you can reach while belted: canopy, lights, kettle, fab, lock, scoop, drive arm, alarm. Plus the oxygen dial and the bottle.
- The harness is a control. Undocking while it is open should complain. That is the only new rule this proposal asks for.

## Outside the seat

| where | you can |
|---|---|
| Throat | open the avionics shutter and read faults; hang a jacket |
| Keel | kill lights or the kettle from the cabinet, without going to the Cup |
| Pocket | sleep, write the log, use the wet closet |
| Kettle | draw water, heat one portion, open either pantry bin |
| Belly | lash or free a crate on a floor cell; run the fabricator |
| Mouth | cycle the lock; put the suit on |
| Heart | read the reactor, open or shut the scoop valve, dump heat, arm the drive (two steps: breaker, then the handle) |

Everything else in the file is dressing: looms, labels, scuffs, the net over the bunk, the tanks under the grate.

## Resolution

Draw it in the same 320×180 pixel world as the rest of the game. The extra quality is edges, layers, and objects, not more pixels. A cable tray is four dark bands and a highlight. A screen is a bezel plus one bright rectangle. A grate is every other pixel.

## Not in this pass

No new flight model. No new galaxy. Spar uses whatever flight the current small ship uses. This file is the interior, the console, and the things you can touch on foot.
