# The `pilot.js` split

`src/ui/pilot.js` was one 7,107-line closure (`mountPilot`, about 450 nested functions sharing `session`, `flying`, `panel` and the rest). TODO "Now" item 8 asks for it to be taken apart one subsystem at a time, with no change in behavior; the reviews that set the plan are `claude_review/Space-Wanderer_Codex_Pilot-Split-Plan_2026-12-21.md`, Grok Bot's P1-6 in `claude_review/Space-Wanderer_Grok_Bot_Design_and_Architecture_2026-12-21.md`, and Claude's answers in `claude_review/Space-Wanderer_Claude_Answers_to_Codex_Specs_2026-12-22.md`.

This first pass moved thirteen subsystems into `src/ui/pilot/`, one commit each. `pilot.js` stays the coordinator: it owns the state, builds the `pl` object, calls each module's factory where that code used to be, and runs the frame, the input and the API. It went from 7,107 lines to 2,514.

| File | Lines before | Lines after |
|---|---:|---:|
| `src/ui/pilot.js` | 7,107 | 2,514 |
| `src/ui/pilot/consts.js` | (new) | 40 |
| `src/ui/pilot/travel.js` | (new) | 113 |
| `src/ui/pilot/freecam.js` | (new) | 137 |
| `src/ui/pilot/waypoints.js` | (new) | 147 |
| `src/ui/pilot/scanner.js` | (new) | 97 |
| `src/ui/pilot/galaxy-map.js` | (new) | 725 |
| `src/ui/pilot/combat.js` | (new) | 869 |
| `src/ui/pilot/port.js` | (new) | 416 |
| `src/ui/pilot/onfoot.js` | (new) | 497 |
| `src/ui/pilot/view.js` | (new) | 476 |
| `src/ui/pilot/hud.js` | (new) | 341 |
| `src/ui/pilot/system-map.js` | (new) | 259 |
| `src/ui/pilot/panels.js` | (new) | 466 |
| `src/ui/pilot/panel-keys.js` | (new) | 516 |
| total | 7,107 | 7,613 |

The total grows by about 500 lines: each module's header, its imports, its prologue and return, and the `pl` object's getters in `pilot.js`.

## How a module is made

Each subsystem module exports one factory, `xxxOps(pl)`, a plain function, not a class. It follows the pattern `pilot-rover.js`, `pilot-race.js` and `pilot-racinghub.js` already used (`roverOps(env)`, `raceOps(env)`), with one shared object, `pl`, in place of one `env` object for each module.

- **`pl`** is the pilot as its modules see it: an object literal in `pilot.js` (right after `feedback`) with a getter for every closure name some module reads, and a setter for every name a module assigns (`flying`, `panel`, `toast`, `helpUntil`, `kioskAt`, and the menus' `pauseSel`, `optSel`, `gfxSel`, `audSel`). The closure stays the one owner of its variables. The getters are lazy, so a module can call something declared later in `pilot.js`.
- **Two ways to reach a name.** A mountPilot parameter, or a `const` object declared before the module's call and never reassigned (`profile`, `sound`, `keys`, `walk`, `data`, `feedback`, `renderer`...), is captured once in the module's first line: `const { data, profile, feedback } = pl;`. Everything else is read live as `pl.name`: the mutable state (`pl.session`, `pl.flying`, `pl.panel`), and every function, wherever it is declared, so no module reads a binding before it exists. `tests/pilot-split.test.mjs` checks that every captured name is a `const` declared before its module's call.
- **The call sits where the code was:** `const { arrive, startJump, ... } = travelOps(pl);` replaces the moved lines, so the order in which `mountPilot` runs its top-level statements (listeners, `hooks.*` assignments, caches) is unchanged.
- **The moved code is the same text.** The only edits are the `pl.` prefixes (a shorthand property `{ session }` became `{ session: pl.session }`), and one local arrow parameter renamed from `pl` to `pc` in `waypoints.js`. Three `let`s that the coordinator also uses (`subcamAsk`, `kioskAt`, `mouseUi`) were moved a few lines up so they stay in `pilot.js`.
- **Modules never import `pilot.js` or each other.** What one module needs of another (the HUD needs the combat module's `fireGroups`, for example) comes through `pl`, which the coordinator wires up from the factories' return values. Module-level constants (`CMDS`, `CMD_OF`, the screens' key lists, `TARGET_KM`, `FAUNA_KM`...) are in `consts.js`.

The moves were made with an extraction script built on acorn and eslint-scope (from `/opt/node-tools`, as Playwright is). The script took the lines to move, resolved every identifier in them against `mountPilot`'s scope, rewrote the closure references, generated the module's imports, added the getters and setters to `pl`, dropped the imports `pilot.js` no longer used, and refused a move when:

- a statement straddled the range;
- a moved `let` was needed outside it;
- the code declared its own `pl`.

It warned when a name would be read before it exists (none was, in these moves).

The script is not in the repository. It lived in the session's scratchpad, and this doc describes what it did.

## The map of `pilot.js` before the split

The subsystems as they were in the 7,107-line file (lines at the merge `701206f`), where each went, and the state each touches. "State" means the closure's own `let`s: `session` (the live flight: scene, ship, rover, suit, fighters, marks, route, jump), `flying` (what is flown, or which full-screen menu is up), `panel` (the panel or map up, with its own fields), `toast`, `helpUntil`, `showOrbits`, and the menus' selections.

| Lines (main) | Subsystem | State | Now |
|---|---|---|---|
| 1-210 | imports, the command tables, the screens' keys | none | `pilot.js`, `consts.js` |
| 211-279 | storage, sound, haptics, the bridge's seat, `profile`, the state `let`s, `save`, `comm`, `feedback`, the ship's type | all of it | `pilot.js` |
| 280-456 | port services (refuel, repair, restock, Beetle, hangar, walk, ocean, disembark), the racing hub, the docked menu | `session`, `flying`, `panel` | `port.js` |
| 457-551 | `applyShip`, `start`, `end` (a flight begun and ended) | all | `pilot.js` |
| 552-624 | saves: `saveGame`, `saveExtra`, `restore`, `resume`, `whereabouts` | `session`, `flying` | `pilot.js` |
| 625-1016 | the menus: pause, main menu, options, video, audio, benchmark, developer pages, GPU backend, export and import | `flying`, `mm`, `om`, the selections | `pilot.js` (next candidate) |
| 1017-1257 | ports, targets, missions, nav entries, target info, holograms, discovery | `session` | `pilot.js`; holograms to `hud.js` |
| 1258-1385 | surface waypoints | `session`, `panel` | `waypoints.js` |
| 1386-1422 | target lock and cycling | `session` | `pilot.js` |
| 1423-1533 | aboard: world frame `W`, the bay, the lift, skiff and rover boarding, probes, the rover, Beetle cabin and race factories | `session`, `flying` | `pilot.js`; mapping line to `hud.js` |
| 1534-1998 | on foot: shipyard ship insides, built hulls, jobs inside ports, concourse, promenade, keel, moon pool, outside, stowing, the helm, `hooks.actions` | `session`, `flying`, `panel` | `onfoot.js` |
| 1999-2068 | `input` (a craft's controls each frame), `pending`, touch | `session`, `flying` | `pilot.js` |
| 2069-2151 | the full-spectrum scanner, world mapping | `session`, `panel` | `scanner.js` |
| 2152-2645 | the galaxy map: filters, view rows, star records, camera, picks, search, holds, cursor | `session`, `panel` | `galaxy-map.js` |
| 2646-2743 | the jump flow (`arrive`, `startJump`, `chargeWarm`, `jumpStep`, `abortTrip`), grouped for this by the Continuum work | `session` | `travel.js` |
| 2744-2932 | `step` (a frame of the simulation), `launchStep` | all | `pilot.js` |
| 2933-3811 | fighting: enemies, subsystems, combat, zones, rings, guns and rounds, mining, the hook, relics, POIs, traffic proxies, police, encounters, the payment plan, destruction, fire triggers | `session`, `flying`, `panel` | `combat.js` |
| 3812-3951 | traffic, missions, bounties, accept | `session` | `pilot.js` |
| 3952-4018 | developer: `devRace`, `devOcean` | `session`, `flying`, `panel` | `pilot.js` |
| 4019-4441 | the view: camera, lag, models, lamps, render options, outside and space views | `session`, `flying` | `view.js` |
| 4442-4671 | `hudOpts` | `session`, `flying`, `panel`, `toast` | `hud.js` |
| 4672-4880 | crew, shipyard, market, outfitting, `services` | `session`, `panel` | `port.js` |
| 4881-5108 | panels drawn, the pointer's hover and click | `panel`, the menus' selections | `panels.js`; descriptions to `system-map.js` |
| 5109-5271 | routes | `session`, `panel` | `galaxy-map.js` |
| 5272-5482 | the cockpit's panels' data, comms, role, fire groups | `session`, `panel` | `panels.js` |
| 5483-5515 | bookmarks | `panel` | `galaxy-map.js` |
| 5516-5687 | the system map's views, zoom, focus, chart and focus steps | `panel` | `system-map.js` |
| 5688-6049 | `panelKey` | `panel`, `flying` | `panel-keys.js` |
| 6050-6174 | `padButtons` | `panel`, `flying` | `panel-keys.js` |
| 6175-6383 | `hooks.menuOpen`, `hooks.tick`, `sounds`, `rearView`, `hooks.frame` | all | `pilot.js` |
| 6384-6438 | `onKey`, `keyCmd` | `flying`, `panel` | `pilot.js` |
| 6439-6554 | the free camera | `session`, `flying`, `panel` | `freecam.js` |
| 6555-6797 | `pauseHere`, `command` | all | `pilot.js` |
| 6798-7101 | key repeat, the wheel, the DOM listeners | all | `pilot.js` |
| 7102-7107 | the API (`window.__pilot` in tests and tools) | none | `pilot.js` (unchanged keys) |

The call graph runs one way through the coordinator, from `hooks.tick` and `hooks.frame` down:

- `hooks.tick(dt)` runs, each frame:
  - key repeat;
  - `padButtons` (`panel-keys.js`);
  - `step`, or `fcamStep` (`freecam.js`) while the free camera roams; neither while the game is held still;
  - the open map's own frame: `mapStep` (`galaxy-map.js`), `fssStep` (`scanner.js`), `chartStep` or `focusStep` (`system-map.js`, which run the holds in `galaxy-map.js` and `waypoints.js`).
- `step(dt)` runs the flight:
  - the craft's controls (`input`);
  - `waypointStep` (`waypoints.js`);
  - `mapStepClose` (`scanner.js`);
  - `jumpStep`, then `arrive` (`travel.js`);
  - `combat` with its zones, rings, hook, police and encounters (`combat.js`);
  - traffic and missions (`pilot.js`).
- `hooks.frame(ctx, m)` draws:
  - `dockStep` (`port.js`: the docked menu's fade, by the clock);
  - the camera and the world (`view.js`: `camera`, `outside`, `spaceView`, `models`, `renderOpts`);
  - the HUD (`hud.js` `hudOpts`, then `drawHudAny`);
  - the docked menu (`port.js` `dockState`);
  - the panel (`panels.js` `drawPanel`);
  - the free camera's note (`freecam.js`).
- `onKey` and `command` dispatch keys to:
  - `panelKey` (`panel-keys.js`);
  - the map keys (`galaxy-map.js`, `system-map.js`);
  - `wpKey` (`waypoints.js`);
  - `fssKey` (`scanner.js`);
  - `camKey` (`freecam.js`);
  - `dockKey` (`port.js`).
- The modules call one another through `pl`, as listed below.

## Where the hooks go

Other agents add one-line hooks after this lands. Put the logic in your own module, `src/ui/pilot/<name>.js` with a factory `<name>Ops(pl)` (or a module outside `src/ui/`), and add only the wiring to `pilot.js`:

1. **The module's call:** `const { fooStep, fooHud } = fooOps(pl);` after the last factory call, `panelKeyOps(pl)`, just before `hooks.menuOpen`. Add a getter to `pl` for each closure name the module reads: a `get name() { return name; },` line under a `// foo.js` comment, the way the existing modules' lines are grouped. Add a setter only for a name the module assigns. Capture fixed objects in the module's first line (`const { profile, sound } = pl;`). Read everything else as `pl.name`. `tests/pilot-split.test.mjs` fails if a getter or setter is missing, or if a captured name is not a `const` declared before the call. Add the module and its factory to that test's `MODULES` list.
2. **Step (simulation, each frame the game runs):** one call in `function step(dt)` in `pilot.js`, next to the subsystem it follows. For example, after `waypointStep()`, or before `combat(dt)` for something that should see this frame's fighters. `step` does not run while the game is held still (menus, free camera). For something that runs then too, use `hooks.tick`.
3. **Draw:** in `hooks.frame = (ctx, m) => { ... }` in `pilot.js`.
   - The world is drawn by `outside` or `spaceView` (`view.js`). A new thing in the 3D scene goes in `models()` or `renderOpts()` there, in `view.js`, not in `pilot.js`.
   - A 2D overlay over the picture goes in `hooks.frame`, before `drawPanel(ui)` so panels stay on top.
   - New visual work is card-only (owner direction, 2026-12-22): nothing is added to the processor path.
4. **HUD:** the data every HUD style draws is the `o` built by `hudOpts(c, cam)` in `hud.js`. Add a field there, as a one-line call to your module (`o.foo = pl.fooHud(c);`), before `feedback.decorate(o, ...)` at its end, and draw it in the HUD styles (`src/flight/hudstyles/`). `hudOpts` is called from `hooks.frame` (once for the HUD; the Beetle's glass HUD calls it too).
5. **Save:** three places, depending on what is kept.
   - What belongs to the career (credits, the outfit, records) is a `profile` field (`src/flight/career.js` `loadProfile` and `saveProfile`). The coordinator's `save()` writes it, and everything calls `pl.save()`.
   - What belongs to the live flight is packed by `src/flight/savegame.js` `packSession` and `unpackSession`. The coordinator's `saveGame()` calls them. Mid-jump, Continuum's `jumpSave` holds the pre-jump state.
   - What sits beside the flight (the craft flown, where you stand) is `saveExtra()` and `restore(o)` in `pilot.js`.
   - Changes to existing worlds' ground go behind a version number (owner direction).
6. **Keys and the pad:** a new command is a row in `consts.js` `CMDS` (its binding is in `src/ui/controls.js`), and a `case` in `command(cmd)` in `pilot.js` that calls your module. A panel's own keys go in `panelKey` and its pad in `padButtons` (`panel-keys.js`).
7. **Developer hooks and tests:** the object `mountPilot` returns (`window.__pilot` with `?hudshot`, `?system=`, `?speeder`, `?racinghub` or `?ocean`). Add a key there. `tests/pilot-split.test.mjs` pins the keys that exist now.

## Each module, and what it reaches through `pl`

Generated from the modules' text. Captured means read once at the module's call. The rest is read through `pl` live.

### `port.js`: `portOps(pl)` (417 lines)

- **Exports to the coordinator:** `refuelHere`, `repairHere`, `buyRoverHere`, `launchHere`, `oceanHere`, `disembarkHere`, `openServices`, `hub`, `devHub`, `dock`, `dockWanted`, `dockLive`, `dockStep`, `dockHeader`, `dockState`, `dockKey`, `sellCargo`, `claimVouchers`, `crewFx`, `earn`, `crewCut`, `shareNote`, `crewChanged`, `placeCrew`, `portHere`, `replaceShip`, `outfitCtx`, `outfitView`, `outfitAct`, `services`.
- **Captured once at its call:** `data`, `walk`, `sound`, `profile`, `feedback`.
- **The pilot's state it reads through pl:** `flying`, `helpUntil`, `panel`, `session`; **it assigns:** `flying`, `panel`.
- **The coordinator's functions and values it uses:** `PAUSED`, `accept`, `applyShip`, `cargoMax`, `comm`, `holdCounts`, `kitFitted`, `missionCtx`, `now`, `padsTaken`, `pending`, `portAt`, `portList`, `portName`, `race`, `rearmKit`, `roundsCost`, `save`, `say`, `shipType`, `survey`.
- **Other modules it calls (through pl):** `combat.js` (`planClock`, `slotsFor`, `wallNow`); `galaxy-map.js` (`note`, `sysPos`); `onfoot.js` (`goConcourse`, `inInterior`, `spireDocked`); `panels.js` (`hoverOf`); `scanner.js` (`bodyType`); `travel.js` (`arrive`).

### `hud.js`: `hudOps(pl)` (342 lines)

- **Exports to the coordinator:** `hudOpts`.
- **Captured once at its call:** `renderer`, `profile`, `stick`, `feedback`.
- **The pilot's state it reads through pl:** `flying`, `helpUntil`, `panel`, `session`, `toast`.
- **The coordinator's functions and values it uses:** `W`, `bayPoint`, `beetleLine`, `cargoMax`, `faunaOf`, `hostileTo`, `kinGuns`, `kitFitted`, `liftPoint`, `missionsHere`, `now`, `portPoint`, `roverWalk`, `shipType`, `targetInfo`.
- **Other modules it calls (through pl):** `combat.js` (`fireGroups`, `fittedNow`, `groupNow`, `hpTrigger`, `planClock`, `shipGuns`, `velOf`, `wantedHere`); `onfoot.js` (`hatchPoint`, `nearHome`, `roverLift`); `panels.js` (`COORD_NEAR_R`); `port.js` (`dock`, `dockState`, `dockWanted`); `view.js` (`beetleState`, `groundPointOf`); `waypoints.js` (`activeWp`, `wpMarks`).

### `waypoints.js`: `waypointOps(pl)` (148 lines)

- **Exports to the coordinator:** `wpMarks`, `activeWp`, `dropMark`, `clearMark`, `waypointStep`, `wpItems`, `startWpHold`, `wpHoldStep`, `openWpPanel`, `wpKey`, `wpPad`.
- **Captured once at its call:** `sound`, `keys`, `feedback`.
- **The pilot's state it reads through pl:** `flying`, `panel`, `session`, `toast`; **it assigns:** `toast`.
- **The coordinator's functions and values it uses:** `W`, `comm`, `now`, `save`, `say`.
- **Other modules it calls (through pl):** `galaxy-map.js` (`HOLD_S`, `TAP_S`).

### `onfoot.js`: `onFootOps(pl)` (498 lines)

- **Exports to the coordinator:** `SEAT_EYE`, `inInterior`, `enterInterior`, `cabinSt`, `cabinPose`, `goSite`, `goConcourse`, `moonpoolSea`, `spireDocked`, `backAboard`, `goOutside`, `hatchPoint`, `comeAboard`, `stow`, `takeHelm`, `seatWalker`, `roverLift`, `nearHome`.
- **Captured once at its call:** `walk`, `game`, `sound`, `world`, `hooks`, `walker`, `siteRun`, `bridge`, `seat`, `seatYaw`, `SKIFF_AT`, `ROVER_AT`, `lock`, `HATCH`, `profile`, `feedback`.
- **The pilot's state it reads through pl:** `flying`, `kioskAt`, `panel`, `session`; **it assigns:** `flying`, `kioskAt`, `panel`.
- **The coordinator's functions and values it uses:** `W`, `bayPoint`, `boardRover`, `boardSkiff`, `cargoMax`, `comm`, `end`, `liftPoint`, `now`, `portAt`, `recallRover`, `roverBlocked`, `save`, `say`, `shipPoint`, `shipType`, `start`, `survey`, `swapBeetle`, `targetInfo`, `unloadBeetle`.
- **Other modules it calls (through pl):** `port.js` (`hub`, `oceanHere`, `placeCrew`).

### `scanner.js`: `scannerOps(pl)` (98 lines)

- **Exports to the coordinator:** `bodyType`, `scanOpts`, `fssStep`, `fssKey`, `fssData`, `mapStepClose`.
- **Captured once at its call:** `data`, `sound`, `profile`, `keys`.
- **The pilot's state it reads through pl:** `flying`, `panel`, `session`; **it assigns:** `panel`.
- **The coordinator's functions and values it uses:** `W`, `comm`, `save`, `say`, `setTarget`, `survey`.
- **Other modules it calls (through pl):** `port.js` (`crewFx`).

### `galaxy-map.js`: `galaxyMapOps(pl)` (726 lines)

- **Exports to the coordinator:** `galMapView`, `namesOn`, `bubblesOn`, `setGalMapView`, `stemRadius`, `markRadius`, `marker`, `radiusRow`, `fpRows`, `popOf`, `filterPanel`, `centerOn`, `mapGo`, `galaxyData`, `mapStep`, `starAt`, `mapPick`, `openSearch`, `searchPick`, `searchKey`, `searchPad`, `HOLD_S`, `TAP_S`, `startHold`, `startMapHold`, `mapHoldStep`, `mapHoldAt`, `mapCursor`, `note`, `routeSet`, `galPanelStep`, `fpOpen`, `fpTab`, `fpAct`, `routePanel`, `routeRow`, `setJump`, `filterChanged`, `clearRoute`, `routeNext`, `mark`, `sysPos`, `itemMark`, `goBookmark`.
- **Captured once at its call:** `data`, `storage`, `sound`, `profile`, `keys`.
- **The pilot's state it reads through pl:** `panel`, `session`; **it assigns:** `panel`.
- **The coordinator's functions and values it uses:** `cargoMax`, `comm`, `jumpFuelNow`, `jumpRange`, `now`, `save`, `say`, `setTarget`, `shipType`.
- **Other modules it calls (through pl):** `system-map.js` (`lockedView`, `mapView`).

### `travel.js`: `travelOps(pl)` (114 lines)

- **Exports to the coordinator:** `arrive`, `placeArrival`, `startJump`, `chargeWarm`, `jumpStep`, `abortTrip`, `tunnelColor`.
- **Captured once at its call:** `data`, `profile`, `feedback`.
- **The pilot's state it reads through pl:** `session`.
- **The coordinator's functions and values it uses:** `W`, `comm`, `now`, `save`, `saveExtra`, `say`.
- **Other modules it calls (through pl):** `galaxy-map.js` (`routeNext`).

### `combat.js`: `combatOps(pl)` (870 lines)

- **Exports to the coordinator:** `wantedHere`, `selSub`, `cycleSubsystem`, `combat`, `joinSide`, `zoneStep`, `ringStep`, `slotsFor`, `shipGuns`, `velOf`, `roundsSeen`, `turretMode`, `minerBeams`, `hookStep`, `relicStep2`, `poiStep`, `callPolice`, `startInterdiction`, `spawnPirates`, `wallNow`, `planClock`, `fireGroups`, `groupNow`, `fittedNow`, `hpTrigger`, `heldNow`, `fgFitted`.
- **Captured once at its call:** `data`, `ship3d`, `sound`, `profile`, `pending`, `touch`.
- **The pilot's state it reads through pl:** `flying`, `mouseDown`, `panel`, `session`; **it assigns:** `flying`.
- **The coordinator's functions and values it uses:** `W`, `cargoMax`, `comm`, `command`, `hear`, `hostileTo`, `kitFitted`, `missionsHere`, `save`, `say`, `shipType`.
- **Other modules it calls (through pl):** `port.js` (`replaceShip`).

### `view.js`: `viewOps(pl)` (477 lines)

- **Exports to the coordinator:** `camera`, `camera0`, `flightLag`, `models`, `renderOpts`, `postOpts`, `gpuFrameOn`, `frameQuant`, `outside`, `spaceView`, `groundPointOf`, `beetleState`.
- **Captured once at its call:** `data`, `walk`, `renderer`, `profile`.
- **The pilot's state it reads through pl:** `flying`, `panel`, `rearCamera`, `session`, `showOrbits`.
- **The coordinator's functions and values it uses:** `W`, `missionsHere`, `now`, `portPoint`, `probesSeen`, `roverBlocked`, `shipPoint`, `shipType`, `survey`, `waveScan`.
- **Other modules it calls (through pl):** `combat.js` (`roundsSeen`); `onfoot.js` (`SEAT_EYE`, `cabinSt`, `inInterior`, `roverLift`); `port.js` (`oceanHere`); `travel.js` (`tunnelColor`); `waypoints.js` (`wpMarks`).

### `system-map.js`: `systemMapOps(pl)` (260 lines)

- **Exports to the coordinator:** `describe`, `mapData`, `MAP_VIEWS`, `mapView`, `lockedView`, `panOrrery`, `panFocus`, `focusAxes`, `mapZoom`, `focusOn`, `zoomInto`, `zoomBack`, `chartStep`, `focusStep`, `mapPlain`.
- **Captured once at its call:** `data`, `sound`, `profile`, `keys`.
- **The pilot's state it reads through pl:** `flying`, `panel`, `session`.
- **The coordinator's functions and values it uses:** `W`, `knownBody`, `missionCtx`, `missionsHere`, `now`, `portList`, `portPoint`, `say`, `targetInfo`.
- **Other modules it calls (through pl):** `galaxy-map.js` (`mapHoldStep`); `panel-keys.js` (`panelKey`); `waypoints.js` (`wpHoldStep`).

### `panels.js`: `panelsOps(pl)` (467 lines)

- **Exports to the coordinator:** `onPanel`, `drawPanel`, `pointerFree`, `hoverOf`, `boxIndex`, `hoverAt`, `clickAt`, `COORD_NEAR_R`, `CONTACT_ACTS`, `dockAt`, `stepFireGroup`, `fireGroupKey`, `jettison`.
- **Captured once at its call:** `canvas`, `sound`, `profile`.
- **The pilot's state it reads through pl:** `audSel`, `audioBoxes`, `ctlUi`, `flying`, `gfxBoxes`, `gfxSel`, `mm`, `mouseUi`, `om`, `optBoxes`, `optSel`, `optionBoxes`, `panel`, `pauseBoxes`, `pauseSel`, `session`, `showOrbits`, `toast`; **it assigns:** `audSel`, `flying`, `gfxSel`, `optSel`, `panel`, `pauseSel`.
- **The coordinator's functions and values it uses:** `W`, `backTo`, `cargoMax`, `comm`, `command`, `hostileTo`, `jumpFuelNow`, `jumpRange`, `missionHere`, `navEntries`, `now`, `portList`, `portName`, `roverBlocked`, `save`, `say`, `setTarget`, `shipType`, `survey`, `targetInfo`.
- **Other modules it calls (through pl):** `combat.js` (`fgFitted`, `fireGroups`, `fittedNow`, `groupNow`, `selSub`, `wantedHere`); `galaxy-map.js` (`bubblesOn`, `filterPanel`, `galMapView`, `galaxyData`, `mapCursor`, `mapHoldAt`, `markRadius`, `marker`, `namesOn`, `popOf`, `routePanel`, `stemRadius`); `onfoot.js` (`roverLift`); `panel-keys.js` (`panelKey`); `port.js` (`dock`, `dockLive`, `hub`, `services`); `scanner.js` (`fssData`); `system-map.js` (`MAP_VIEWS`, `describe`, `focusOn`, `lockedView`, `mapData`, `mapView`); `waypoints.js` (`activeWp`, `wpItems`, `wpMarks`).

### `panel-keys.js`: `panelKeyOps(pl)` (517 lines)

- **Exports to the coordinator:** `panelKey`, `padButtons`.
- **Captured once at its call:** `data`, `sound`, `profile`, `pending`.
- **The pilot's state it reads through pl:** `ctlUi`, `flying`, `mm`, `panel`, `session`; **it assigns:** `flying`, `panel`.
- **The coordinator's functions and values it uses:** `W`, `accept`, `audioDo`, `backTo`, `benchKey`, `cargoMax`, `comm`, `command`, `complete`, `cur`, `dropMissionCargo`, `graphicsKey`, `hubKey`, `menuNav`, `missionHere`, `now`, `onKey`, `optionsKey`, `pauseKey`, `roverBlocked`, `save`, `say`, `setTarget`, `swapBeetle`.
- **Other modules it calls (through pl):** `combat.js` (`joinSide`, `planClock`, `turretMode`, `wallNow`); `freecam.js` (`camPad`); `galaxy-map.js` (`centerOn`, `clearRoute`, `fpAct`, `fpOpen`, `fpRows`, `fpTab`, `galPanelStep`, `goBookmark`, `itemMark`, `mapGo`, `mapPick`, `mark`, `note`, `openSearch`, `routeRow`, `searchPad`, `setGalMapView`, `setJump`, `startHold`, `startMapHold`, `sysPos`); `panels.js` (`CONTACT_ACTS`, `dockAt`, `fireGroupKey`, `jettison`, `stepFireGroup`); `port.js` (`buyRoverHere`, `crewChanged`, `crewCut`, `disembarkHere`, `dockKey`, `dockLive`, `hub`, `launchHere`, `outfitAct`, `outfitCtx`, `outfitView`, `portHere`, `refuelHere`, `repairHere`, `replaceShip`, `services`, `shareNote`); `scanner.js` (`bodyType`, `fssKey`); `system-map.js` (`MAP_VIEWS`, `focusOn`, `mapPlain`, `mapView`, `mapZoom`, `zoomBack`, `zoomInto`); `waypoints.js` (`startWpHold`, `wpPad`).

### `freecam.js`: `freeCamOps(pl)` (138 lines)

- **Exports to the coordinator:** `viewOrder`, `savedViews`, `rememberView`, `camLook`, `enterFreeCam`, `devSubCam`, `leaveFreeCam`, `camSpeed`, `fcamStep`, `camPad`, `camKey`, `drawCamNote`.
- **Captured once at its call:** `keys`.
- **The pilot's state it reads through pl:** `flying`, `helpUntil`, `panel`, `session`; **it assigns:** `helpUntil`, `panel`.
- **The coordinator's functions and values it uses:** `W`, `cur`, `now`, `pauseHere`, `say`.
- **Other modules it calls (through pl):** `view.js` (`camera0`).

## What is left in `pilot.js`

In the order the file runs:

- the state;
- `pl`;
- the ship's type and kit;
- `start` and `end`;
- the saves;
- the menus (pause, main menu, options, video, audio, benchmark, developer pages);
- ports, targets and missions;
- aboard (the world frame `W`, the bay, the lift, boarding, probes, the rover, Beetle cabin and race factories);
- `input`;
- `step`;
- traffic and missions;
- the developer's `devRace` and `devOcean`;
- `hooks.tick`, `sounds`, `rearView` and `hooks.frame`;
- `onKey` and `command`;
- the DOM listeners;
- the API.

The next candidates, least coupled first:

1. **The menus** (main lines 625-1016, about 390 lines). Their selections (`pauseSel`, `optSel`, `gfxSel`, `audSel`, `mm`, `om`) stay in the coordinator, since the pointer's handlers and the frame read them too.
2. **The saves** (`saveGame`, `saveExtra`, `restore`, `resume`).
3. **Traffic and missions.**
4. **`command`** (238 lines).
5. **The DOM listeners** (about 265 lines).
6. **`hooks.frame` and `hooks.tick`.**

A coordinator at about 1,000 lines is in reach the same way.

This pass is deliberately mechanical. It gives each subsystem its own file and an explicit list of what it reaches, the list above. It does not yet give the narrow, pure boundaries the reviews describe:

- a HUD option builder that takes a frame snapshot and returns plain values;
- a prompt chooser that can be tested alone;
- an arrival plan with an apply step;
- a role panel that returns commands.

Those come next, module by module, each with its own focused tests. Shrinking a module's `pl` list toward a small context object (session, scene, profile, say, comm) is the measure of progress.

## Checks

- **Each move:** a parse check of every touched module; `node tools/sw-manifest.mjs`; and the 33 test files that read `pilot.js` or test the jump, saves and golden steps, plus the subsystem's own tests.
- **The new test:** `tests/pilot-split.test.mjs` pins the layout, the `pl` wiring and the `window.__pilot` keys.
- **Source tests repointed:** several existing tests read `pilot.js`'s text. When the code they look for moved, a commented one-line edit points them at the new file too (`['pilot.js', 'pilot/<module>.js'].map(...).join('\n')`).
- **Patterns updated:** where a test's pattern contained a closure name that is now read through `pl` (`session.beams`, `flying === 'bench'`, `panel.rs`), the pattern was changed to the new text.
- **Browser smoke run:** 122 steps through keys and the developer hooks, on SwiftShader with the processor renderer, from the career's start (docked at its station, the helm taken):
  - the nav list, the system map, the galaxy map with its keys, the right, comms and role panels, the services;
  - help, the views (the free camera among them), orbits, the HUD styles, targeting, throttle and boost, the free camera's keys;
  - pirates, firing, the hardpoints, an interdiction;
  - the pause screen and its options screens;
  - a Continuum jump to Alpha Centauri and the system map there;
  - a save;
  - an ocean station's pad in Sol, the docked menu and services, a developer race.

  Its state trace (what is flown, the panel, the system, the ship's mode, the free camera, the menu) and its page errors matched the merge `701206f` step for step. Runs that started in Sol near Earth were killed for memory (the container's memory limit, shared with the other agents' runs) on both versions alike.
- **Save round trip:** the two flight fixtures in `tests/fixtures/` (`pre-rename-flight.json`, `gauss-pre-kelvaris-flight.json`) were loaded by the real game and saved again. The restored state and the saved file had the same fields as on `701206f`. The only differences were in values that run on with the clock (fuel, position, supercruise speed, the weather lead), from a few frames' difference in timing.
- **Golden run:** `node tools/golden-run.mjs --renderer gpu --keep-going` on SwiftShader, on a machine shared with the other agents' test runs (load average 12 to 16 on 4 cores, so the timing is noise). The split was run once, `701206f` twice.

  | Step | Split | 701206f, run 1 | 701206f, run 2 |
  |---|---|---|---|
  | gravity-cruise | PASS | PASS | PASS |
  | drop | FAIL (the glide had not ended) | FAIL (the glide never began) | FAIL (the glide never began) |
  | descend | PASS | FAIL | PASS |
  | land | PASS | FAIL | PASS |
  | module | PASS | PASS | PASS |
  | deploy | PASS | FAIL | PASS |
  | mark | PASS | FAIL | FAIL (the waypoint entry did not open) |
  | drive-out | FAIL (17.5 m from the mark, under 12 wanted) | FAIL | FAIL (no mark) |
  | drive-back | FAIL (19.5 m, under 14 wanted) | FAIL | PASS |
  | stow | PASS | FAIL | PASS |
  | liftoff | PASS | FAIL | PASS |
  | card only (no readbacks) | PASS | PASS | PASS |

  Every run hit a single frame of 40 to 50 s during the drop, so the drop failed each time. The mark and drive steps are the known waypoint failure under SwiftShader. Every step the split failed also failed on a `701206f` run. None of the three runs had page errors.
- **The full suite:** `node --test --test-concurrency=2 tests/*.test.mjs` ran 3,088 tests: 3,079 passed, 7 were skipped, and 2 failed, both on load. `world-prep` (a plain world built in slices) and `galmacro` (fast enough) each passed when rerun alone. `galmap-stem-radius` also passed alone. On `701206f` the suite ran 3,084 tests, with 5 load failures.

### `redline.js`: `redlineOps(pl)` (added with the Redline Burn, 2026-12-28; `docs/redline/README.md`)

- **Exports to the coordinator:** `redlineCmd` (the commands `redline` and `redlineAbort`), `redlineTick` (each step, after the flight's), `redlineHud` (read by `hud.js` as `pl.redlineHud`).
- **Captured once at its call:** `sound`.
- **The pilot's state it reads through pl:** `flying`, `session`.
- **The coordinator's functions and values it uses:** `say`.
- **The wiring in `pilot.js`:** the import, the factory's call after `panelKeyOps(pl)`, a `get redlineHud()` in `pl`, one `case` in `command(cmd)`, and `redlineTick(dt)` in `step(dt)` after the crafts' flight.

