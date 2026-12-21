# HUD concepts

Four layout philosophies for a new flight HUD, drawn over real flight frames, with an inventory of what the HUD shows today and a list of what it will need.
The mockups are static drawings made by dev-only code (`dev/hud-concepts.html`, `dev/hud-concepts/*.js`, `tools/hud-concepts-shots.mjs`).

**They are built into the game, and playable:** Options, Video, HUD STYLE (or `?hud=console` in the address, or `F8` in flight). Playable: all four, **CONSOLE**, **VISOR**, **CLUSTER** and **HALO**. Pictures of the real thing, from the game's own session, are in [`../hud-styles/`](../hud-styles/) (`node tools/hud-styles-shots.mjs`); the real HUD takes its numbers from the game (`src/flight/hudstate.js`), so the mockups' invented items (modules, mission, cargo) show only where the game has the data. The pictures below are the original mockups.

## How the pictures were made

`node tools/hud-concepts-shots.mjs` opens `dev/hud-concepts.html` in headless Chromium (Playwright). The page renders a frame with the game's own flight renderer
(`GraphicsRenderer`, the same scenes the GPU parity page uses: a station approach, a dogfight over Earth, Sol's Jupiter), then draws the HUD on a UI layer with the game's
own `gfx` functions (`rect`, `line`, `text` in the 3x5 pixel font, `pixelEllipse`) and holograms (`holoView` over the ships' meshes). It composes them as the game does.

- **320x180 at 3x** (`*-flight.png`, `*-combat.png`, `*-cruise.png`, `*-flight-hold.png`): 960x540. The UI layer is set to 100%, so one UI unit is one picture pixel; this is the retro default.
- **1080p** (`*-1080p.png`): 1920x1080. The picture is rendered at 3x its pixels and doubled; the UI layer is at the game's default size (70%), which gives a 480x270 layer with the same
  font, so 2.25 times the area: the concepts use it for extra panels, not for bigger type.
- `current-*.png` is the game's real `drawHud` over the same frames and the same state, the reference to compare against.
- The numbers behind each frame (speed, shields, contacts, target, mission) are one shared state, `dev/hud-concepts/state.js`. Everything marked **new** below is invented data for the mockups.
  Contacts are placed from the frame's own scene, so the radar agrees with the picture.
- Every concept is laid out from the layer's width and height (like `hud.js` already does with `UW`/`UH`), so it works at any UI size; at 1080p more panels appear.

The three scenes: **flight** (a drum station, 4.4 km off, traffic; calm), **combat** (a dogfight: a hostile targeted, one on the tail with a missile lock, shields at 55%, heat 62%), **cruise** (gravity drive toward Jupiter, a route and a survey mission).

## 1. What the HUD shows today

Everything below is drawn by `src/flight/hud.js` (`drawHud`, `dashboard`, `padScope`) from options built in `src/ui/pilot.js` (`hudOpts`), unless another file is named.
Positions are in the 320x180 layout (the layer is `UW` x `UH` units, so the right and bottom edges move with the UI size).

| Element | Where it sits now | When it shows |
|---|---|---|
| **Mode line and place** | top left, two lines (mode: NORMAL SPACE, GRAVITY DRIVE, GLIDE, `JUMP CHARGE n.n`, `HYPERSPACE n`, warp charge; and where: station, "NEAR world" or the system) | always; the mode flashes red when a glide is about to break |
| **Messages and toasts** | under the mode line, up to 4 lines, under a quarter of the width | `c.msgT` or a toast timer |
| **Flag stack** | left, under the messages, 9 px a row: scooping or skimming, pressure and wind (giants), hull stress, route, jump target, wanted, plan debt, dock computer, free look, flight assist off, lights, night vision, fire group, hardpoints and mount mode, chaff, shield cell, silent running, keelhooks, mapping, probe line, site name, shields or weapons off, thrust-on-left-stick, rover flags | each only while true |
| **Reticle** | the nose's boresight (cross, dot or off, an option) | flight; the guns' dots show either way |
| **Gun dots, lead ring, course ring** | round the reticle: a dot per gun (lit for the selected fire group, red when laid on the target, crossed when blocked); a lead ring for kinetic weapons; a ring with wings where the ship is actually going | in normal space and landed; the lead ring with a target in reach; the course ring when it is off the nose |
| **Hardpoint arcs and fire groups** | two curved brackets either side of the reticle: primary trigger's weapons on the left, secondary's on the right, each lit as far as its charge or rounds, the count at its end | hardpoints out (faint while they move) |
| **Utility kit line** | left stack: `HS 2 · CH 3 · SC 1 · ECM` (rounds; the ECM recharging) | a ship with kit |
| **Pitch ladder** | rungs every 10 degrees, dashed below the horizon, fading toward the edges; the nose's pitch; gliding adds the limit and steepest lines and "n TO LIMIT" | within three radii of a world (not in rings); glide adds its band |
| **Compass tape** | top center: heading every 5 degrees, the cardinals, the heading in a box | near a world with an axis |
| **Altitude** | top right box: `ALT`, `V/S`, `G`; and a log-scale gauge down the right edge (x = W-22) with the gravity drive line (`SC`), a star's `DROP` line, `END` for a glide | altitude under 200 km (box); the gauge within three radii |
| **Star warning** | middle: `STAR CLOSE: PULL UP OR DROP` | in gravitational cruise close to a star |
| **Glide panel** | under the compass: target, distance, height; `NOSE DOWN: THE GLIDE BREAKS IN n S` | gliding |
| **Speed** | the dashboard's arc round the radar's right side (36 segments, 5 o'clock to 1 o'clock), the number above it, `BOOST` and its cooldown bar | ships and the rover (the skiff and suit have a bar down the right edge instead) |
| **Throttle** | a white mark on the speed arc (the bar's set line on the skiff) | flight |
| **Safe speed** | a blue band just outside the speed arc: in gravitational cruise with a target, the speeds that arrive in 12 s to 6 s; otherwise a brisk cruise; in normal space the best turning band | normal space (spec) and gravity drive |
| **Gravity drive ticks** | a faint line either side of the nose with tick posts streaming out (light-seconds, then light-minutes) | gravity drive |
| **Power distributor (pips)** | right of the radar: SYS, ENG, WEP columns of four pips (half pips) | ships and the rover |
| **Heat** | an arc round the radar's left side with a percent | ships; the suit and skiff have a `HEAT` bar when it is above 2% |
| **Shields and hull** | the own-ship hologram's three shield rings (the outer fades first), hull band under it with a percent; hits ripple on the bubble | ships |
| **Own-ship hologram** | dashboard right, turning with your own turn | ships |
| **Fuel and rate** | beside (or above) the hologram: `FUEL`, a bar in quarters, `T/H` use in gravitational cruise | ships; the rover has `F` |
| **Status lights** | `MASS LOCKED`, `LANDING GEAR`, `CARGO SCOOP`, under the fuel bar | ships |
| **Radar** | dashboard center, an ellipse 72x24 at the foot; contacts on stems to the plane, to scale within 8 km (x the radar zoom), log scale to about 200 light-seconds in gravitational cruise | ships and the rover (range 1.5 km) |
| **Blip shapes** | ship: a triangle pointing up; station: a 4 px square; wreck, canister, mission object: a 3 px square; star, planet, moon: discs (2.5, 2, 1.3); a close world: a hollow ball on the rim; rocks: gray ellipses to scale. Hostile red, the rest orange, gray beyond the sensors' lock; the target inside `< >` | as above |
| **Target markers** | corner brackets that grow with the target's size, a tag (name, distance, closing ETA) with a lead line, a cooler color for the far side of a world; an arrow on the rim when it is off screen | a target set |
| **Target hologram and card** | dashboard left: the hull, drum or base as a hologram turned as it faces you, a world as its lit turning surface, a star in its light; name, type, distance to its left; shield and hull bars for ships (`NO TARGET` otherwise) | ships and the rover |
| **Target compass** | a ball of grid left of the radar: a solid dot ahead, a hollow ring behind (pushed to the rim) | a target set |
| **Jump marker** | a diamond where the star lies (green aligned, amber, red blocked: `X IN THE WAY`), a rim arrow off screen; the `JUMP: name` flag and the jump-charge count in the mode line | a jump set |
| **Safe drop** | `SAFE DROP: J` flashing near the station | gravity drive, station targeted, under the safe speed |
| **Docking: slot, pad, marks** | `SLOT d`, `CLOSING/OPENING m/s`, `HULL n M` at the slot; `PAD n` brackets; mission-step and aerostat marks; `HATCH`/`SHIP` home marks on foot | near a station (20 km), with a pad, with missions here |
| **Docking: pad scope** | the radar turns into the pad: its outline, deck, chevron, your ship as a hologram with its footprint, height off the deck, and one word of what is left (`GEAR DOWN`, `LEVEL n`, `TURN n`, `OFF PAD`, `ALIGNED`) | manual docking, near a pad you were given |
| **Docked menu** (`src/flight/dockmenu.js`) | the console's middle: tiles (refuel, repair, restock, hangar), then services, launch, disembark | docked at a port |
| **Interdiction** | middle: `INTERDICTION: name`, YOU and THEM bars, an `ESCAPE` vector | being pulled out of gravitational cruise |
| **Hit flash** | the layer's edges glow blue (shield) or red (hull), 0.15 s | taking hits |
| **Comms** | bottom left above the dashboard, the last four messages, two lines each, fading over 14 s | traffic, station and crew speaking |
| **Prompts** | bottom right above the dashboard, up to three amber lines with the key or button | contextual: dock, launch, jump, scoop |
| **Help overlay** | top middle, the bindings as they are | a few seconds after a view change; hidden while a hold menu is up |
| **Hold-modifier wheel** (`controls.js` `drawComboHud`) | the D-pad drawn at the top-middle (`max(78, 0.32 UH)`), each arm and the bumpers with what they do; with a stick held, the face buttons take the middle | a modifier (A, B, X, Y or a stick) held for 0.3 s with a pad |
| **Constellation names** | faint under their figures on the sky | always where the sky shows them |
| **Mouse stick** | a ring round the aim with a dot | mouse flying |
| **Radar and own-ship on foot** | the suit (EVA) keeps the old layout: O2, HULL, FUEL bars down the left, a scanner ellipse at the foot, a visor frame round the view | on the suit |
| **Rover** | the dashboard with the speed over ground, drive assist, thruster charge, ship-inbound and kit lines in the flag stack | in the rover |
| **Interior and sites** (`src/ui/walk.js`, `infiltrate.js`) | captions, prompts, help and the wheel; in a site: the job top right, SH and HP bars, weapon and grenades bottom left, wary-guard marks round the cross, a hold-E bar | walking |
| **Panels over the HUD** | nav, ship, comms and role panels (the HUD stays under them); the scanner (FSS), maps and telemetry replace it | opened by key |

Not on the HUD today: the free camera hides it (`fc.hud`), and the HUD-mode binding (`ship.hudMode`, combat and analysis) is in the controls list but "not in the game yet".

## 2. What the HUD will need

Judged from `docs/TODO.md` (wings, subsystem targeting, HUD modes, the rover's turret and fire groups, on-foot tools, the 1080p option, the physically based system generator) and from what the game already has (missions, crew, the ship's modules in `shipsys.js`, the warp cooldown `c.warpCool`, the FSS).
"Now" means the game already has the data or the feature, and the HUD is the missing half; "soon" means a feature on the TODO list; "later" waits on a system that is not built.

| Item | Why | When |
|---|---|---|
| **Mission and objective tracker** (title, next step, distance, time left) | missions and next-step marks exist (`missionsHere`, `nextStep`), but only a world mark shows, never the list | now |
| **Cargo and limpet count** (`HOLD 36/48`, limpets) | the scoop, loot and salvage missions exist; there is no count anywhere on the flight HUD | now |
| **Fire groups and ammo as a readout** | the hardpoint arcs give charge but not names; kit rounds are a line of text | now |
| **Danger direction** (a pulsing wedge toward a threat: a lock, a missile, a hostile behind you) | the radar is the only place a rear contact shows, and it is small; combat will get more of this | now |
| **Time to the next jump or drop** | `JUMP CHARGE` and ETA exist in pieces; a single "arrive in 0:09 / charge 3.2 s / cooldown 7 s" line is missing | now |
| **Jump cooldown and fuel scoop rate** | `warpCool` is only a message; the scoop shows `SCOOPING` with no rate | now |
| **System nav compass** (a bearing to the target, the star, the station, the next mark, all at once) | today only the target has a compass ball | now |
| **1080p layouts** | the UI layer is already `UW` x `UH`; the HUD must fill 480x270 or 640x360 without scaling its type | now, as a rule for everything else |
| **Module damage and malfunctions** | `shipsys.js` already tracks each module's integrity; nothing on the HUD says which one a hit hurt | soon |
| **Wingmates and crew** | wings, fighter orders and multicrew are on the TODO list; crew already exists | soon |
| **Subsystem targeting readout** | on the TODO list (A+RB/LB) | soon |
| **Comms channels** (all, port, wing, ship) | the comms panel exists; the HUD shows one stream | soon |
| **Scanner modes for exploration** (scan progress, signal strength, discovery count) | the FSS is a full panel; a survey in flight only shows `MAPPING n%` | soon |
| **Environment readouts**: gravity (exists near a world), temperature, atmosphere, radiation near black holes and neutron stars | gravity shows next to the altitude; the rest waits on the new generator and the hazards | later |
| **Rover and on-foot parity** (fire groups, turret, tool modes, suit shield, energy cells) | all on the TODO list | later |
| **Authority state** (bounty, impound timer) | the prison feature is on the TODO list | later |

## 3. The concepts

All four draw the same state, so the same information is there; they differ in where it lives and what comes up only when it is needed.
Colors are the game's: green and ice for "fine", amber for "look", red for "act", blue for shields, the drive and gravity drive, orange for the ship's own instruments.
Where a concept puts a **new** item, it says so.

### A. CONSOLE: the diegetic dashboard, refined

![Console, flight](console-flight.png)

*Calm: a station approach. The sky is clear; the console holds everything.*

![Console, combat](console-combat.png)

*Busy: combat. A wedge on the canopy rim says who is behind you; the lamps on the console's lip show hardpoints and wanted.*

![Console, gravity drive](console-cruise.png)

*Gravity drive toward Jupiter: the posts stream either side of the nose, the radar is in log scale, the lamps are quiet.*

| 1080p combat | Hold menu (X held) |
|---|---|
| ![Console 1080p](console-combat-1080p.png) | ![Console hold](console-flight-hold.png) |

More: [cruise at 1080p](console-cruise-1080p.png).

**Layout.** A steel console across the foot with bays, on a canopy with a slim rail along the top.
Left wing: your ship's hologram (shield as a ring, hull as a band, numbers under), then three LED columns (heat, fuel, gun charge) and the power distributor.
A throttle lever with the safe-speed band beside it stands left of the radar; the speed sits on a plate on the console's lip over the radar.
Right wing: the target on its own glass (hologram, name, type, distance and ETA, shield and hull, a pointer ball).
A row of annunciator lamps (MASS, GEAR, SCOOP, LAMP, FA; HARD, WANT, DOCK PC) runs along the lip, lit by state.
The canopy rail carries the mode, the place, a clock and the route.

**Always shown:** the console, the rail, the reticle, the target's brackets.
**Contextual:** the comms and prompts stand on the lip while they have something to say; the mission strip sits at the top left (at 320x180 it appears at a change or an objective; at 1080p it has a bay); the threat wedge; the toast.
**1080p:** the console grows two outer bays: modules (a bar each, red under 50%) on the left; mission, cargo (`HOLD 36/48`, limpets) and radiation on the right.

**Color and state.** Frame in the ship's orange; lamps lit amber for "configured" (gear, scoop, hardpoints), cyan for mass lock, green for assist on, red for wanted; LED columns turn red past 75% heat or under 20% fuel; the target bay's top edge and name go red for a hostile.

**Hold menus.** The canopy markers dim to 30% and a screen rises from the console's lip (the D-pad, its four functions, the bumpers), so the wheel is a piece of the cockpit and the view stays clear above it.

| Pros | Cons |
|---|---|
| Closest to what the game is now; least relearning | Takes 44 px (24%) of the height at 320x180: the view is shortened |
| Everything has a fixed place; easy to find by feel | A fixed layout cannot grow: new panels need new bays (1080p only) |
| Lamps are a cheap place for new booleans | Little room for the data-dense items at 320x180 |

### B. VISOR: a minimal helmet HUD

![Visor, flight](visor-flight.png)

*Calm: only arcs on the visor's rim, the speed, one target card. The mass lock is the one thing in amber.*

![Visor, combat](visor-combat.png)

*Busy: the arcs thicken with the danger, the pips and the radar come up at the foot, the damage inset appears at the top left after the hit, the threat is a pulsing wedge on the rim.*

![Visor, gravity drive](visor-cruise.png)

| 1080p combat | Hold menu (X held) |
|---|---|
| ![Visor 1080p](visor-combat-1080p.png) | ![Visor hold](visor-flight-hold.png) |

More: [cruise at 1080p](visor-cruise-1080p.png).

**Layout.** The middle is empty but for the reticle and the world's own markers (a diamond on a target, a ring on a hostile, with only the distance beside it).
The vitals are arcs that follow the visor's ellipse: shield (outer) and hull (inner) up the left; speed up the right with the safe band and the throttle's mark; heat and fuel along the foot.
A small radar ring sits at the foot with the pips above it, and both fade up with the threat.
Cards come and go: the target card at the top right, the mission at the top left, the damage inset after a hit.
The prompts and comms stack in the middle, above the radar, and fade.

**Always shown:** the arcs (thin and dim when calm), the speed, the mode word.
**Contextual:** the radar and pips (alert above about 40%), the target card (shown for a few seconds after a change; pinned while hostile), the mission (on change), tags such as `MASS LOCK`, the damage inset, comms and prompts.
**1080p:** the same, on a bigger ellipse, with the cargo line and an environment line (radiation, gravity) in the cards.

**Color and state.** One ink, ice white, at 50 to 100% alpha. Blue is the shield and the drive. Amber and red are reserved for "something needs you": a value past its limit, a lock, a warning. A calm screen has almost no color, so any color is news.

**Hold menus.** Everything but the arcs dims to 35%, the reticle goes, and a ring opens in the middle with the arms out to their words and the bumpers at its shoulders; the vitals stay readable round it.

| Pros | Cons |
|---|---|
| The view stays the whole screen; the best for scenery, and for a retro picture that is only 180 rows | Information is hidden until something happens: a new player cannot see what exists |
| Color means something because it is rare | The radar is not always there to read, and a miss costs in a fight |
| Scales to 1080p with no new layout | Arcs on a pixel grid are coarse at 320x180 (the numbers carry the exact values) |

### C. CLUSTER: a modular, data-dense instrument cluster

![Cluster, flight](cluster-flight.png)

*Calm: left the ship, right the target, route and mission; the foot has the radar with the throttle and the pips.*

![Cluster, combat](cluster-combat.png)

*Busy: arms with fire groups and rounds, module damage, wingmates named in green, a box on the target.*

![Cluster, gravity drive](cluster-cruise.png)

| 1080p combat | Hold menu (X held) |
|---|---|
| ![Cluster 1080p](cluster-combat-1080p.png) | ![Cluster hold](cluster-flight-hold.png) |

More: [cruise at 1080p](cluster-cruise-1080p.png).

**Layout.** Two columns of titled tiles and a foot.
Left column (70 px): **SHIP** (shield, hull, heat, fuel, gun charge, speed), **ARMS** (the fire groups with rounds and charge, the kit line), **MODULES** (six bars, damage called out).
Right column: **TARGET** (hologram, distance, ETA, name, type, shield and hull, or what a station offers: free pads), **NAV** (route, next jump, the drive's state), **MISSION** (objective, where, steps, time, cargo).
Foot: the throttle bar (left), the radar (middle), the pips and speed (right). A ribbon over the middle says the mode and the lights (MASS, GEAR, SCOOP, FA, HARD, WANT).
Tiles can be collapsed, reordered or moved to the other column in a setting; a tile can be set to "only when it has something".
**1080p** adds tiles: COMMS (channel tabs), WING (a bar per wingmate), ENVIRONMENT (radiation, temperature, atmosphere), and the columns widen to 82 px.

**Always shown:** the two columns at their minimum (SHIP, TARGET) and the foot.
**Contextual:** ARMS (hardpoints out), NAV and MISSION (a route or a mission), MODULES (shows `OK` collapsed), the wing and environment tiles.

**Color and state.** Each tile has an accent on its top edge that names its kind (blue ship, amber arms, green modules, target amber or red, blue nav, mission by kind); values go red past a limit; the radar is teal.

**Hold menus.** "The buttons where the information is": the tiles the held button works on turn into their button lists (X held: SHIP lists the utilities, ARMS the fire groups, TARGET the cycling, with the bumpers), the others dim, and the middle only says `X HELD`. No wheel in the view at all.

| Pros | Cons |
|---|---|
| Takes every item on the list with room to grow; the 1080p panels are the same tiles | The densest: at 320x180 the columns take 44% of the width |
| The hold menus teach the HUD: each button names its target | The most to read in a fight; needs careful default collapsing |
| Tiles are independent code; each can be added one at a time | Least like the game's present look |

### D. HALO: a reticle-centered ring, density follows the danger

![Halo, flight](halo-flight.png)

*Calm: a thin ring round the nose with the speed on it; the corners hold the place, the route, the target card and the comms.*

![Halo, combat](halo-combat.png)

*Busy: the ring thickens and lights, contacts off screen stand on a bearing ring at the direction they lie, the pips are three arcs in its foot, the threat flares the ring red where it lies.*

![Halo, gravity drive](halo-cruise.png)

| 1080p combat | Hold menu (X held) |
|---|---|
| ![Halo 1080p](halo-combat-1080p.png) | ![Halo hold](halo-flight-hold.png) |

More: [cruise at 1080p](halo-cruise-1080p.png).

**Layout.** Everything you steer by is on one ring round the reticle (radius 42; 58 at 1080p): shield and hull on the left, speed and the throttle's mark on the right, the guns' charge and group on top (hardpoints out), heat and fuel under it, the pips as three short arcs inside the foot.
A bearing ring just outside it carries every contact that is not in front of you, at its direction (triangle for a hostile, square for the rest): the ring is the radar's sky. A small radar stays at the bottom for range.
The corners carry the place, the status tags, the route and the mission (top), the comms (bottom left) and the target card (bottom right).

**Always shown:** the thin ring, the speed, the mode.
**Contextual (by threat):** arc thickness and brightness, the numbers (shield and hull when below 60%, heat or fuel when out of range), the bearing ring, the arcs for guns, the radar's brightness, the target card, the prompts.

**Color and state.** Ink in the soft green of the existing reticle; blue for shield and drive; the threat is a red wedge on the bearing ring and the arc's own segment pulses red where it lies. A lock names who and what.

**Hold menus.** The D-pad opens inside the ring, with the arms' words outside it and the bumpers at its shoulders; the vitals stay on the ring and keep reading.

| Pros | Cons |
|---|---|
| The eyes stay on the target: shield, speed and threat read without looking away | The ring covers the middle of the view, the busiest place |
| The one design that answers "where is the danger" structurally | Few items fit on a ring; the rest still need corners |
| Calm space is nearly empty; combat blooms | A new idea: the most new code and the most to tune |

## 4. Side by side

| | Calm view | Busy view | Items it can add | 1080p | Distance from today |
|---|---|---|---|---|---|
| **Console** | a console in a clear sky | same console | few, in the lamps and bays | two bays | smallest |
| **Visor** | the clearest | arcs and cards bloom | many, as cards | none needed | large |
| **Cluster** | two full columns | same, more red | the most | tiles | medium |
| **Halo** | nearly empty | the ring lights | some, on the ring and corners | bigger ring | largest |

For reference: the game today at the same frames: [flight](current-flight.png), [combat](current-combat.png), [cruise](current-cruise.png), [combat at 1080p](current-combat-1080p.png).
The current HUD has the same items spread over the four corners; in combat its comms, the target's tag and the flags overlap, which none of the concepts do.

## 5. Recommendation

Do not pick one; build the **Console as the shell** and take three rules from the others.

1. **Console** for the default 320x180 view. It is the game's own identity (the dashboard, the hologram, the orange frame), the easiest to ship in steps, and the lamps give the new booleans a home. Make the console's bays a list of tiles in code, so it can grow.
2. **Cluster's tiles** as the way the console grows. At 1080p and above the console is a console plus tiles (MODULES, MISSION and CARGO, then WING, COMMS, ENVIRONMENT), each tile independent and collapsible. This is the part that takes the list of missing items; build the **mission tracker, cargo count, time to jump** first, as they are "now".
3. **Halo's threat ring** in every layout: the bearing wedge on the canopy rim, with who and what (the "danger direction" item), and its rule that the HUD gets louder with the danger (arcs, pips and radar fading up). The console's rail is where the toast goes.
4. **Visor's color rule**: amber and red only for "act on this", ice or green for the rest, so that a screen that shows color is a screen with news. The current HUD uses amber for several things that are not warnings (the target brackets, the prompts); that is the first thing to change.
5. Hold menus as in Cluster for the controller (the held button names its targets in the tiles), falling back to the console-lip screen shown here where a tile is not on screen.

If only one thing is done first, make the console's layout driven by a list of tiles with a size and a "show when" rule: every concept here, and the 1080p variants, are that list with a different skin.

## Reproduce

```
node tools/hud-concepts-shots.mjs                       # all of them (about 30 pictures)
node tools/hud-concepts-shots.mjs halo:combat           # one: concept:scene[:320|1080[:hold]]
node tools/hud-concepts-shots.mjs --out /tmp/x          # elsewhere
```

Concept code: `dev/hud-concepts/{console,visor,cluster,halo,current}.js`; shared drawing in `kit.js`, the frames in `scenes.js`, the state in `state.js`. Open `dev/hud-concepts.html?concept=halo&scene=combat&res=1080` in a browser to see one live.
