# Ideas on hold

Ideas the project owner has pinned for later.

## Inhabited space, ports and missions (pinned 2026-11-26; first part built 2026-11-27)

The traveler roams the galaxy but is never far from inhabited space. Now and then they could choose to put in at a station or a planetside base and take on work from the people there, Elite Dangerous style.

- **Places:**
  - enormous space ports;
  - planetside bases.

  The ship can land at both, and the traveler can walk around and meet people.
- **Kinds of work:**
  - cargo transport;
  - trading;
  - passenger runs;
  - smuggling;
  - combat;
  - xeno-biology contracts.
  - Maybe bounty hunting. This one is a "maybe".
- **What it would touch:**
  - galaxy generation, for factions, populated systems and station placement;
  - a station/base interior and docking sequence, sized for the survey ship;
  - other people as characters;
  - a mission board;
  - money and reputation;
  - a decision model for when the traveler wants company or work, versus solitude and wandering.

  The ship's weapons, shields and utility mounts in `data/ship3d.json` (rev C) were added with this in mind.

### Rooms already set aside for it

These are in the ship proposal (`data/ship3d.json`), marked `missions: true` and drawn dotted:
- **Passenger cabins 1–3 and a passenger lounge:** off the starboard gallery, for passenger runs. The lifeboats seat four.
- **Secure cargo:** a shielded, scan-resistant vault for valuable cargo, sensitive cargo, or smuggling.
- **Brig:** two detention cells, for bounty hunting or carrying a prisoner.
- **Xeno containment:** sealed enclosures off the biology lab, for xenobiology contracts that want something alive.

The hold already runs out to the belly wall and has room for trade cargo. The comms room is where a station's mission board would come in.

### Built so far

- **Inhabited space:** settled regions lie in patches across the galaxy, with one always near the start. Settled systems have an orbital station, or an outpost on the edge of a region, round one of their worlds. Each belongs to one of four factions.
- **Port calls:** the traveler puts in when there is a reason: a delivery, low supplies, a worn hull, loneliness, no money, or curiosity. Docking runs request, approach, slot and pad; the dock refuels the ship and repairs the hull.
- **Ashore** (the concourse camera, PORT-CAM):
  - the market sells ore, ice, spare samples and survey scans, and restocks spares, filters and food;
  - the bar gives company and a meal for a few credits;
  - the mission board, then the viewing deck, then undocking.
- **Missions:**
  - cargo runs;
  - passengers, in three cabins;
  - xenobiology sample returns;
  - survey scans;
  - smuggling, now and then, which can get caught.

  Each has a deadline, a reward and faction standing. Routes steer toward a mission's destination.
- **Credits and missions** show in telemetry. There are journal entries, memories and daily log lines for all of this.

### Also built (2026-11-27)

- **Planetside bases:** about half the settled systems also have a settlement on a landable world. The traveler lands at its pad, goes ashore into the base hall, and lifts off again. The domes show on the horizon.
- **People:** each station has a bartender, a clerk and regulars, all with names, faces, manners and trades. The same people are there on every visit. Conversations are remembered on both sides (how often they've met, rapport, what they talked about), and later visits pick up the thread.
- **Passengers:**
  - they live aboard in their cabins, with a day of their own: sleep, meals in the lounge, the galleries, reading, walks;
  - the traveler talks with them;
  - they go ashore at the destination.
- **Mission rooms in the game:** the galleries, passenger cabins and lounge, brig, secure cargo, bio lab and xeno containment are real rooms with their own cameras.
- **Combat, first version:**
  - pirates interdict in inhabited space;
  - the traveler fights from the helm, and the shield and hull take the damage;
  - they run with the jump drive when outmatched; the worst outcome is losing the cargo;
  - bounty contracts on named pilots; vouchers paid at ports.
- **Combat with more to it:**
  - pirates come with one or two wingmen in lighter ships, more often on the frontier; a gunship on a bounty contract always has an escort, a raider sometimes does;
  - the traveler shoots the weakest first to thin the incoming fire; when the leader goes down, the wing runs;
  - in settled systems, system security sometimes answers the call and flies in on our side (less often at outposts);
  - the traveler weighs up the fight at the helm and again when the shield fails. Outgunned, they either run for it or submit: they cut the drive and drop the cargo, or pay a toll if the hold is empty. The pirates hold their fire and go. Contraband and valuable contracts make submitting less likely; stress and a battered hull make it more likely;
  - fire control, the armory and the magazine are real rooms with cameras (CAM-33 to CAM-35). The fire-control screens show the shield, the hardpoints and the contacts plot. The magazine racks empty as the guns fire, and the hoist runs during a fight;
  - firing uses ammunition. With the magazine empty only the lasers fire. Ports refill it;
  - after a fight the traveler goes to fire control to realign the gimbals and reseat the shield capacitors. Until then the guns shoot a little worse.

- **Prisoners in the brig:**
  - about two bounties in five want the target alive, for 1.6 times the reward. The traveler only takes one with a brig cell free;
  - once the target is weak, the traveler fires short bursts at the drive instead of the reactor. Any wingmen go down first. Now and then the reactor goes anyway, and the contract pays a third;
  - a ship with its drive shot out drifts alongside. The traveler fetches a sidearm from the armory, brings the pilot across through the airlock in a suit, searches them, and walks them through the ship to a cell, a step behind;
  - in the cell they sleep, sit, pace and stand at the bars, in brig-issue coveralls. Their day follows the clock;
  - the traveler brings a meal through the hatch twice a day or so, and the pantry pays for it. A late meal gets a complaint. Each prisoner has a manner (sullen, defiant, talkative, wry, quiet), and after a few meals most of them say something real, which is remembered;
  - with the job done, routes steer back to where the contract was signed. Security at any of the issuing faction's stations takes the prisoner for the reward. If the contract runs out first, the next port's security takes them for nothing;
  - the prisoner shows in telemetry and can be selected wherever they are aboard. There are journal entries, memories and log lines for the capture, the meals and the handover.

- **Passengers with their own small stories:**
  - each passenger comes aboard with something they will ask for, a few hours in: a sight on the way (a ringed world, a gas giant from orbit, a star skimmed close, a landing somewhere), the tour of the bridge, or help with something of theirs that stopped working;
  - a sight is granted when the voyage brings it: they go to the gallery window and stay a while. The traveler meets them on the bridge for the tour, and fixes the music player or the reading lamp at the desk in their cabin, for a spare part;
  - they complain when the ship gives them cause: the heat, stale air, the lights down, the larder running low, a fight, running late. The traveler goes and hears them out;
  - at the end there is a farewell at the airlock, with bags packed as the ship puts in. It is warm (a tip, and sometimes a small gift left on the bunk, which goes on the keepsake shelf), polite, or curt, depending on how the trip went;
  - passengers whose passage runs out of time are no longer put off mid-voyage. They ride on to the next port and leave there, not best pleased;
  - mood, what they asked for and any complaint show when a passenger is selected. There are journal entries, memories and log lines;
  - everything a passenger does on their own comes from the clock and the ship's state, never the sim's RNG.

### Walking the ship (2026-11-27)

- **First person, through the whole ship:** every space in the 3D layout, drawn in the camera feeds' own pixel style. Each room's back wall is its live feed drawing, with the furniture on a layer just off the wall; the other walls, floors and ceilings are plating in the room's colors. The 29 spaces only the 3D layout has get their own furniture.
- **Doors** open and shut by hand (E), and open by themselves while the traveler or a passenger goes through. **Ladder wells** have hatches, shut until someone climbs. **The freight lift** rides between its three decks.
- **The ductwork** is crawlable: in through a ceiling or floor grille, along the runs on hands and knees, and up and down the vent shafts' rungs. **Crouching** (C) in the rooms.
- **Windows:** bays with their pony walls and rails, skylight wells, glass in the deckhouse walls and the bridge canopy. Through them you see the same sky and hull as the hull cameras, with only the faces turned toward you drawn, so the skin round you never gets in the way. **Shutters** open and close by hand, per window or all at once, and the hull and room cameras show them.
- **People** stand where the sim has them, drawn with the feeds' own figure routine, walking toward the door they're about to go through and climbing the ladders. The prisoners in the brig are behind the bars.
- **HUD:** the room and deck, heading, crosshair, what you're looking at (named the same way as the selection in the feeds), what E and Q would do, where the traveler is and what they're doing, the deck plan (P). Telemetry (T) works as with the cameras.
- A door the layout was missing, between the cold store and the science stores, so that every space can be reached.
- **Furniture in 3D:** every station the feeds draw is now an object standing against the wall: solids (cabinets, consoles, machines, bunks) faced with their own live drawing, tables and desks on legs, cut-out cards for open things (plants, chairs, the easel). You can't walk through them. What isn't furniture (pipes, wall screens, signs) stays flat on the wall. The 3D-only rooms' furniture is laid out the same way.
- **Real spaces inside rooms:** the brig's two cells (bars, a barred door, a bunk and a toilet; an empty cell can be opened and walked into, an occupied one is locked), the xeno containment's two sealed enclosures behind glass, the secure cargo vault behind its cage, the washroom's shower and toilet stalls. They're in the layout data and on the 3D viewer's deck plans.
- **Plant rooms:** an HVAC plant beside engineering (air handlers, filter banks; the overhead duct starts there) and a water plant on the lower deck by the passage (pumps, the hot-water tank, valve manifolds). The power room was already the electrical room.
- **Duct fans** turning behind grilles at every dead end of the ductwork, like the vents in a horror film.
- **The ladder wells** moved against the port wall of their passages, ladders on that wall, so the walkway beside them is clear.
- **The drone launch hatch** the drone bay always mentioned: a tube up through the overhead to a hatch in the top deck. Its inner hatch opens (E).
- **The freight lift works like a lift:** call it at a landing, its doors open, step in (or don't), pick a deck on the panel, ride with the doors shut, step out.
- **Doorway thresholds**, so there is no gap underfoot between rooms; **skylight shutters** that slide across and can be worked by looking up at them; the corridor handrails and conduits are 3D on the walls.

### Flying it yourself: milestone 1 (2026-11-28)

The first step toward a game you play rather than watch: a space-trading-and-exploring game in these pixels, with its own names, ships and factions.

- **The ship's own system, in 3D at its real size:** the star and every planet and moon as spheres of their true radius at their true distance, moving along their orbits and turning on their axes. Textures are fixed to each world's surface, with oceans, clouds, rings in the equator's plane with the world's shadow across them, and air that glows at the limb and fills the sky once you're down in it. The sky is this system's own: the neighboring stars by their real directions, the galaxy's band, the nebulae.
- **Two ways of flying:** normal space has six axes with flight assist, dust drifting past, a boost and landing gear. Gravity drive has a warp drive that charges, then takes you in: always moving, its speed set by how deep you are in a gravity well, building and falling away exponentially, the ship turning like a liner, streaks pouring past and the light gone blue. Drops are by hand anywhere, or forced low over a world. Near the station a safe drop leaves you a few km off its slot. Mass lock applies near the station.
- **The station:** an eight-sided drum turning on its axis, its slot turning with it, sized so the ship fits through only within about 24° of square. Inside, through the tunnel with its chaser lights, is the lit hangar with eight numbered pads and ships parked on three of them, all of it visible from outside through the slot. Ask for a pad (G) within 8 km and set down on it, gear down, slow and level.
- **Landing on worlds:** the ground near the eye is a mesh of nested grids fixed to the surface, out past the horizon, lifted by the world's relief. The same relief carries the landing gear and the rover's wheels. Touch down gear down and gentle. The ship levels itself near the ground with the gear down. Landing lights and the rover's headlights light the ground on the night side. A giant's cloud deck turns you back, and so does the star's heat.
- **From the walk:** take the helm on the bridge (the bridge around you, the system through the canopy, or a chase view), board the skiff in the flyer bay (the bay lift lowers it out through the doors, R docks it back under the bay), or take the rover down its lift once the ship has landed (R stows it). While a flight is going the ship's windows show where it really is.
- **Fixed in the camera feeds too:** the star's granulation is fixed to its sphere and turns with it, no longer sliding as a camera pans, and the station's slot turns with the drum, with the lit hangar inside it.

### A lived-in system: milestone 2 (2026-11-28)

- **Traffic:** a ship arrives every two and a half minutes. It drops in from hyperspace with a flash, gravity-cruises to the station, drops off the slot, flies it turning with the station, and sets down on a pad. There are five classes of ship (Mule hauler, Wren courier, Heron liner, Barrow miner, Tern patrol), each with a name of its own. After its stay it lifts off, turns about in the hangar, flies back out, charges and jumps away. Each visit is a pure function of the session's time. Traffic has three pads, two are kept for you, and three hold parked ships. Ships show on the scanner and in the navigation list, and you can target them.
- **Comms:** the station's traffic control clears ships in and out and tells you which pad is lit for you. Ships answer. Ports welcome you and see you off. Mission news and low fuel show up there too.
- **The settlement as a landing site:** the ground is leveled round it (the same relief the gear stands on). It has four numbered pads on an apron, domes, habitat blocks, tanks and a control tower with a beacon. Ask it for a pad (G) and set down on the one it lights.
- **Fuel and the hull:** gravity drive and the warp charge burn fuel, and an empty tank drops you out. Knocks on the station and hard landings dent the hull. A hull failure gets you towed in and billed. With the gear down the last tens of meters of a landing are gentle.
- **Services, docked or on a pad (Enter):**
  - the missions board, fresh every four hours and the same for anyone at the same hour
  - your missions in hand (set one as the target, or abandon it)
  - refueling and repairs at a price
  - your record
  - launching
- **Missions:**
  - courier and passenger runs between the station and the settlement
  - surveys (pass within so many km of a world, then hand in)
  - salvage (drop out at the canister's signal, scoop it slow and close, bring it back)
  - core samples (a marker on the ground, best reached by rover)

  Rewards pay credits and raise your standing with the issuing faction. Failing or abandoning lowers it.
- **Your record:** credits, what you've earned in all (Greenhand, Spacer, Pilot, Navigator, Captain, Commodore, Legend), standing with each faction, missions in hand, the ship's fuel and hull, kept in the browser.
- **Finding your way:**
  - the navigation list (1), nearest first, with ships and mission goals
  - the system map (2), the orrery from above on a log scale, with moons, ports, your goals, your heading and a line to your target; pick with the arrows or a click, Enter targets
  - orbit lines in the view (O)
  - mission goals marked on the HUD
  - a clearer compass: a solid dot when the target is in front of you, a hollow ring when it's behind
- **Gravity drive streaks** pour past along the ship's heading in the world, not out of the middle of whatever view you have.
- The `krait` hull profile is now `flatdeck`.

### Jumps and scooping: milestone 3, first part (2026-11-28)

- **Hyperspace jumps of your own:** the galaxy map (3) shows the stars round you from above the galactic plane, height on stalks. It marks the drive's reach (36 ly, the voyage's own drive) and the reach of the fuel aboard, zooms with + and -, and describes each star: class, distance, the fuel a jump takes, inhabited or not, its station and settlement, and whether its fuel can be scooped. Set a star (Enter) and jump (K). There's a 6-second charge (not near the station, not with the gear down, not with the skiff or rover out), then the tunnel, then you come out in gravitational cruise near the new star on the side you came from. The fuel follows the voyage's own curve (8 t of 64 at full range).
- **Fuel scooping:** in gravitational cruise within 3.5 radii of an O, B, A, F, G, K or M star, fuel comes in faster the deeper you go, and so does the heat, with the star's light flooding the view. Past full heat the hull burns. The HUD shows SCOOPING and a heat bar.

### Combat: milestone 3, second part (2026-11-28)

- **Weapons and shields:** two forward lasers on a weapons capacitor (click with the mouse captured, or hold B) with a little aim assist. The shield takes hits before the hull and comes back a few seconds after the last one; a downed shield takes longer. HUD bars for shield, hull, fuel and guns. The view flares blue when the shield is hit and red when the hull is.
- **Pirates:** away from the station, more often in lawless systems and more often the more notorious you are, a pirate or two finds you. In gravitational cruise one can interdict you (a few seconds' warning, then you're out with it behind you). They press an attack, break off when close and come round again, and run when badly hurt. They fly the same physics you do. Z targets the nearest threat. The target panel shows its shield, hull and bounty.
- **Bounties and the law:** a wanted ship destroyed is a bounty in hand, paid when you next dock in that system. Firing on a clean ship (a visiting ship leaves the schedule and runs for real, calling mayday) puts a bounty on you there for fifteen minutes. The station refuses you, and patrols launch from it to come for you. Patrols also come out to help against pirates near the station. A killing adds notoriety, which wears off. Destroyed, the insurer gets you back for a fee and the unclaimed bounties are lost. Your record shows kills, notoriety, jumps and the bounties waiting.
- **Explosions** with a fireball and debris. **Laser beams** drawn in the scene, behind anything nearer.

### Combat, continued (2026-11-28)

- **The interdiction is a contest:** an escape vector off your nose that drifts. Hold your nose on it to fill your bar before the pirate fills theirs. Win and you stay in gravitational cruise. Lose and you're dragged out with a knock to the hull and the drive cooling down. Drop out yourself (J) to face them without the damage.
- **Outfitting** (the OUTFIT tab at a port): burst and beam lasers, reinforced and prismatic shields, a charged capacitor, a wide-mouth fuel scoop. You pay the price and get half the old one's price back, and the ship's numbers change with what's fitted.
- **Salvage:** destroyed pirates leave a canister or two. Scoop them slow and close (the hold takes eight), and they sell when you next dock.

### Flying by eye and ear (2026-11-29)

- **Sound and music,** all synthesized:
  - the drive under the throttle, the gravity drive drone, a star's roar while scooping, the charge whine
  - the guns (pulses zap, a beam hums), hits on the shield and on the hull
  - explosions with debris crackle, docking clamps, comms beeps, alarms
  - a score in three moods that crossfade: Lydian pads for exploring, a Phrygian riff with percussion for a fight, warm pentatonic chords near a port
- **Explosions** staged over three seconds: flash, cooling fire puffs, a shockwave ring, tumbling fragments with ember trails, secondary blasts. They stay in the wreck's own frame.
- **Right-click** targets whatever is nearest the middle of the view.
- **The pitch ladder:** near a world, the horizon and lines every 10° in front of the ship, laid on the real directions so they tilt with your roll, and your nose's pitch over the ground.
- **The docking computer** (on from new, Y to switch): once given a pad within 8 km, it flies you out to a hold point on the axis, lines up square to the slot and rolls with it, flies the tunnel, crosses to your pad and sets you down. On launch it lifts you off, turns about and takes you out to 3 km clear. Its stages run one into the next, and it flies by the same thrusters and flight assist you do.
- **On foot outside:** with the ship landed, E at the airlock's outer hatch takes you out and down to the ground. You walk, run and jump under the world's own gravity, boots on the real relief, through a helmet visor, with your air running down (about 25 minutes) and the hatch marked. E back at the hatch to come aboard.
- **Distance at the station:** a corridor of beacons running in to the slot every 250 m out to 3 km, turning with it; the slot marker's distance and closing speed; the distance to the hull inside 3 km.
- **The altitude gauge:** a log scale from 10 m, marking the height gravity drive needs over the world below. The drive won't engage under it, and the prompt says how high to climb.

### A controller (2026-11-29)

- Any standard-layout game controller, polled each frame with a deadzone: walking (sticks to walk and look, A and B as E and Q, X crouch, Y the deck plan), flying (left stick pitch and roll, right stick yaw and vertical thrust, the triggers on the throttle, A fire, B boost, X gravity drive, Y target ahead, the bumpers for targets, the D-pad for the panels and docking, Back to jump), the rover, on foot, and every panel (D-pad or stick flicks to move, A to choose, B back). Start walks the ship from the cameras. The table is in the README.

### The station concourse (2026-11-29)

- Docked at a station, E at the airlock's outer hatch walks you down the gangway onto the concourse: a deck laid out in the 3D layout's own form (rooms, doors, people) and walked by the same engine as the ship. The walk now holds more than one place, each with its own world, walker and view.
- Its rooms: the pad gate (E back aboard), the hall, the contracts office (its terminal opens the mission board), the outfitter (its counter opens outfitting), a bar (a drink for 15 CR and a rumor) and a travelers' lounge.
- Its people: a bartender, a clerk, the outfitter and travelers, each with a few lines (face one and E). Names, faces and the bar's name come from the station and the seed, so a station is the same every visit.

### The game, saved (2026-11-29)

- Your flight is the game: opening the page goes straight aboard, as you left it. Saved every few seconds, at dockings, landings and jumps, and on leaving the page: the system and its clock (stopped while you're away and while paused), the ship and anything else of yours that's out, the ships about you, the canisters, your target and the comms, and where you stood aboard or on a concourse (`src/flight/savegame.js`, key `terrarium.flight`).
- Esc while walking pauses: Resume, Help, or Watch the wanderer (the old cameras, where the game waits). (Later: Watch the wanderer is off, below.)
- The wanderer is kept at `/?wanderer` as it was, for later: its flights are a sandbox and never touch the saved game. Bringing it back into the game (the traveler as crew, the cameras as a view of your own ship) is for later.

### Flying out of the station, and taking over from the computer (2026-11-29)

- Fixed: flying out of the slot never left the station's turning frame, so the ship kept turning with the station however far out it went. The docking computer also rolls with the station only in the slot and inside now.
- The docking computer can be cancelled mid-flight, in or out: Y (D-pad down), or a firm, held push on the stick. It stays off for that approach; Y or a new pad request hands it back.

### The stations, textured (2026-11-29)

- The station in flight is textured in pixel art instead of flat gray, inside and out: hull plating (seams, vents, hatches, warning bands, a few lights), a lighter face round the slot, hazard stripes on the slot's frame, the tunnel's ribbed walls with amber guide lights, and in the hangar deck plates with bolts, tread, scuffs and oil stains, tall wall panels with pipes and lit control windows, and a grated ceiling between beams. Each texture has smaller copies picked by distance, so it reads near and holds still far off (`src/flight/stationtex.js`).
- Fixed on the way: from inside the tunnel its walls were missing (you saw open space).
- The concourse dressed room by room: the hall with a colored stripe, posters and checker tiles; the bar with wood paneling, sconces and a plank floor; the contracts office with wall screens; the outfitter with tool boards and hazard stripes; the lounge with pictures and carpet; the pad gate with a departures board.

### A real boost (2026-11-29)

- The boost used to raise only the top speed, in proportion to the throttle, so at low throttle it did almost nothing. Now it is a kick and full thrust forward whatever the throttle, for 3 s, at four times the acceleration, well past top speed; then 3 s to recharge (the HUD shows it filling). It has its own sound and a shake. The pirates and traders running from a fight boost the same way.

### Controller bindings (2026-11-29)

- Every controller function, in every place (walking, ship and skiff, rover, on foot, galaxy map, menus), on a button, a combo (a modifier held, then a button) or a stick or trigger, changed on the Controls screen (pause, then Controls) and kept in the browser (`src/ui/controls.js`, key `terrarium.controls`). Taking a button from another function swaps them. A combo's modifier still does its own job when pressed alone, on release. New combos by default for what had no button: LB+X cut the throttle, LB+UP orbit lines, LB+DOWN the docking computer, LB+RB previous target, LB+BACK help, LB+B (skiff) dock with the ship, LB+Y (walking) every shutter.
- Invert Y: the flight's pitch and every look, mouse and sticks.

### The galaxy map in 3D (2026-11-29)

- A free camera over a plane: a grid through the point it turns round, every star on a stem to it (green above, red below, fainter with distance), the reach and fuel rings round you, the jump line, names that don't overlap. WASD (right stick) move over the plane, C and Space move down and up (X makes the right stick's up and down vertical), drag (left stick) turns round the middle, the wheel (LT, RT) zooms, click or A picks and picks again to set the jump, R (Y) back to where you are. The stars are found round wherever you look, only when the focus moves a few ly, and each star's details are looked up once (the old map searched 60 ly every frame).

### Wreck materials on the radar (2026-11-29)

- Every destroyed ship leaves materials to scoop (hull scrap, salvaged alloys, reactor parts, circuit salvage, drive coils, shield emitter shards; one more for every 40 m of hull), and a pirate its stolen cargo as before. All of it, and a salvage mission's canister, shows on the scanner as small plus signs, apart from the ships.

### Gravity well lines (2026-11-29)

- With the orbit lines (O), round each world and the star: rings at the heights where its well holds gravity drive to the speed of light (4c out, since the well caps it at a quarter of your height a second) and to a tenth of it, and dashed, the lowest gravity drive holds before it drops you. Drawn as the shell's edge as seen from where you are; a ring you're inside isn't drawn; the target's are brighter.

### Lining up a jump (2026-11-29)

- A jump needs the ship facing the destination star, where the sky shows it (within about 7° to start the charge, 12° to keep it), with nothing on the line: a world, the star or the station in the way blocks it, and you fly round it. The HUD's jump marker (a diamond, or a rim arrow) is amber off the line, green on it, red when something's in the way, and the prompt says how far off you are or what's blocking.

### Targets round the far side (2026-11-29)

- A target with a world (or the star) between you and it is marked in steel blue instead of amber, dimmer, with "BEHIND <world>" under its brackets ("FAR SIDE" on the rim arrow when it's off screen).

### Elite Dangerous's controls (2026-11-29)

- The controller and keyboard defaults follow the player's own Elite Dangerous binds (Custom.4.2.binds, Steam pad): right stick pitch and yaw, left stick roll and the throttle (LS click switches it to sideways and vertical thrust), RB and LB the throttle (both: stop), RT fire, B boost, Y hyperspace-or-gravity drive (Y+D-down gravity drive only), A and A+D-pad targets, the D-pad alone the power distributor, X+D-pad and Y+D-pad the panels and maps, B+D-pad gear and view, RS click free look, Back leaves the seat, Start services or pause; landing (gear down) moves the left stick to sideways thrust, the bumpers to roll and the triggers to vertical thrust; the rover's handbrake on B, on foot X to use and LS to run, as Odyssey has them. The keyboard where the binds set it: A/D yaw, Q/E and R/F thrust, J, T, G, H, =, P, PageUp/PageDown.
- Combos with two modifiers (B+RS+D-left); of two combos on one button the more specific acts. Any binding can be cleared. Old saved bindings are set aside (but invert Y kept).
- New with it: the power distributor (systems speed the shields, engines the top speed and the boost's recharge, weapons the guns; four half-pip columns on the HUD), free look, pausing from the seat (and back to it), the scanner's range, next hostile, gravity drive-only, a hyperspace-or-gravity drive combination that jumps only when you're lined up, prompts naming the controller's buttons when one is connected. F and T no longer toggle fullscreen and telemetry while flying.

### Undocking by hand (2026-11-29)

- Flying out by hand used to jam at the tunnel's mouth: the station's collision took the hull's whole box (141 by 62 by 27 m), so a few degrees of pitch made it taller than the 54 m tunnel, and each touch threw you back while the throttle pushed you in again. Now the hull is a rounded body (an ellipsoid in its box) for the station's walls; inside, flight assist's rotational correction levels the ship to the station whenever you let go of pitch and roll (it turns with the station already); and a touch slides you along the wall, with only the speed into it counting as an impact.

### Doors kept clear, names on the deck plan (2026-11-29)

- Fixed: the biology lab's glovebox stood in front of the door to the sample cold store, and a console in front of the observatory's door to the main cross-corridor. Furniture placed along a room's back wall now keeps clear of every door into the room (a side door near the corner too): a piece in the way moves along the row, or with nowhere to go is left out. A test walks every door, both sides.
- The deck plan (P) fills most of the screen, with each room's name in it (stacked down a narrow room), and where you are written under it.

### Missions handed in by hand (2026-11-29)

- A mission done (a delivery made, a passenger landed, a survey or sample brought back) no longer pays at once: it's ready, and you hand it in at the port's services, on the new HAND IN tab, which then shows what it came to (the credits, the new balance, the standing). Services opens on that tab when there's something to hand in, and the docked prompt says how many. A mission waiting to be handed in doesn't run out.

### The galaxy map, filled in (2026-11-29)

- Each system's profile, made from its seed (`src/space/atlas.js`): the faction it's allied to, its government, economy, security and population, its minor factions with their influence and state (the controlling one starred), its worlds, station and settlement.
- Filters (Tab, the bumpers): all, inhabited, uninhabited, with a station, fuel to scoop, in jump range, O/B/A, F/G/K, red and brown dwarfs, remnants. A turning ring of the faction's color round each inhabited star. More names in jump range. The coordinates of the middle.
- Picking a star glides the grid plane to its height; back to you glides home.
- Zoomed out past 120 ly, out to 8,000: the factions' settled regions over a haze of the stars' density.

### Routes, and other systems' maps (2026-11-29)

- Route plotting on the galaxy map (`src/space/route.js`): a weighted A* across the stars within the drive's reach, round the rifts, a little in favor of scoopable stars. The fuel followed along it: drawn solid while the tank lasts, dashed past where it runs dry, the scoopable stops marked. The first hop is the jump; each arrival on the route sets the next; the HUD shows the jumps left. Saved with the game.
- A picked star's system map, from the galaxy map (2, or Y+D-right), and back with Esc.

### The ground, close up (2026-11-29)

- Within a few km of the ground: boulders out to 700 m and stones close by on every rocky world (more on bare rock and metal, fewer on living worlds), fixed to the world on a latitude and longitude grid from its seed; a finer grit in the ground's color. On earth-like worlds the seas move (ripples running over them, the sun's glint off them), rivers wind through the low land, and where there's life, plants (tufts, shrubs, small trees) and grazing herds, wandering with their legs going. Nothing stands in the sea.
- The seas have a water level: where the world's texture is water (`wetAt` in `src/flight/world3d.js`, the same texels the renderer paints), the relief lies flat at `SEA_H`, and the land stands at least 4 m above it. The ship is held off open water ("no landing on the sea"), and the rover and the suit stop at its edge.

### Pips, the stick's throttle, ships in gravitational cruise (2026-11-29)

- Fixed: the power distributor's half pips. Each pip is a 2-pixel bar; a half pip fills its lower row across the whole width instead of half a bar.
- The left stick's throttle is sprung, as it is in Elite with a stick throttle: it throttles only while you hold it, and back to zero when you let go. The bumpers and W/S still set a throttle that holds.
- Ships in gravitational cruise (`gravityCruiseAt` in `src/flight/traffic.js`): other pilots on their own errands (hauling freight, running mail, carrying passengers, out to the belts, on patrol) between the station, the settlement, the bigger worlds and the arrival point. Nine at a time where there's a station, three where there isn't, each a pure function of the system and the clock: a leg every seven minutes, in normal space for a little at each end. Drawn as a shooting star, a bright head with a dusty tail back along its course (longer the faster it goes), hidden behind worlds; in the navigation list within 6 million km, and targetable, with where it's going.

### Bookmarks (2026-11-29)

- Systems, and the stars, worlds, moons, stations and settlements in them, bookmarked from the galaxy map (B; RS), a system map of this system or another (B; X) or the navigation list (Shift+B; X), and kept with the record (`src/flight/bookmarks.js`, at most 60). Pink ribbons mark them on both maps and the list; bookmarked systems are named on the galaxy map even zoomed far out. The list (M; Y+D-left) is on the galaxy map, nearest first: a system flies the map to it, a world or port opens its system's map with it picked; a bookmark can be taken off there too.

### The cockpit's panels (2026-11-29)

- The left panel (1, X+D-left) in tabs, as Elite's (Q/E, RB/LB): NAVIGATION; TRANSACTIONS (missions with pay, time left and where to hand in, bounty vouchers, bounties on you); CONTACTS (ships on the sensors, hostiles red); TARGET (the target's details, a ship's shields and hull).
- The ship's panel (4, X+D-right, `src/flight/shipsys.js`): STATUS (ship and pilot), MODULES (core and fitted modules with class, power and integrity, wear following the hull; the guns, shields, fuel scoop and docking computer can be switched off), INVENTORY (the hold and mission cargo; jettison with Enter twice, the canister left drifting behind), FUNCTIONS (switches for the ship's systems).
- New with it: flight assist off (Z, B+LB): speed and turns carry on until you counter them, the throttle a push; a cargo scoop to deploy (Home, B+D-up) before the ship can scoop cargo, stowed for gravity drive and on the pad; rotational correction as a setting. HUD flags for flight assist off, the scoop out, shields and weapons off.

### The galaxy map: centering, and clearing the route (2026-11-29)

- Picking a star (a click, A, or up and down) glides the camera to center on it, so the middle crosshair sits on the picked star; up and down step outward from where the stepping began, not from the camera as it follows. The picked star and the jump's stay on the map, marked, however far the camera goes from them.
- Clearing the route (X, now Y+D-down on the controller too) clears the jump it set as well, which used to stay behind with its line. The key is shown under the route line. "1 JUMP", not "1 JUMPS".

### The galaxy map's filter panel (2026-11-29)

- Tab (RB) opens a filter panel in place of the cycled presets (`src/space/mapfilter.js`): a check for each star class (O to BH, each with its color), inhabited and uninhabited, each allegiance, only with a station, fuel to scoop or in jump range; and the population on two sliders, at least and at most, by powers of ten from none to 100 billion (the lower can't pass the upper). Up and down pick a row, Enter (A) switches, left and right (the D-pad) slide, a click works too; "All stars, nothing else" and "Show everything" as quick rows. The count shown in the corner; what's filtered summed up at the foot of the star's panel; kept with the record. Populations are worked out only while a slider is set, once per system.

### Ship lights and night vision (2026-11-29)

- Ship lights (I or Insert; B+D-left, as the player's binds have it): a warm cone from under the nose out to about 950 m (the skiff's to 320 m), lit in screen space after everything's drawn, from the depth buffer: each pixel by its distance from the lamp, how far off the beam it is, and the way the surface faces (from the depth beside it). So it falls on the ground, the rocks, the station's hangar and other ships alike, and shows mostly in the dark. The rover's headlights switch the same way.
- Night vision (N; B+RS+D-left in the ship and rover, Y+D-left on foot): the frame amplified into green, steep at the dark end so the night side becomes a picture, with a grain and every edge in the depth buffer outlined; empty sky stays darkest. Saved with the game. Both in the ship panel's FUNCTIONS, both flagged on the HUD. N no longer doubles as next target (G does it).

### The System Authority answers (2026-11-29)

- Pirates on you away from the station (interdicted, or met in normal space), or a crime of yours out there, call the police: by the system's security, 22 to 36 s where it's high, 45 to 75 s at medium, 95 to 150 s where it's low, never in anarchy or uninhabited systems. One patrol drops in (two where security is high), 3 to 5 km off with the flash of its arrival, and the comms say what they've come for. They fight the pirates, or come for you if you're wanted. Quiet for 12 s, they sign off and jump out. The wait is saved with the game.

### Rings to fly in, and resource extraction sites (2026-11-29)

- Ringed worlds' rings are rock fields up close (`src/flight/rings.js`): rocks placed cell by cell on a 1.2 km grid from the seed, thicker in the ring's bright bands (the same bands as it's drawn), 15 m to a few hundred across, in a slab under a kilometer thick, kept in the ring's own coordinates so they travel with their world. Drawn as low shapes lit by the star (specks far off), the ring's sheet thinning to a haze close by so the rocks show. Solid for the ship and the skiff: a bounce, and the hull takes the knock. The pitch ladder is hidden in a ring.
- Resource extraction sites in the rings, one to three per ringed world, Low, normal, High or Hazardous: signals to target in the navigation list and drop out at, two to four times the rocks round them, two or three miners at work (their beams on the rocks; shot at, they run), pirates as often as the intensity says (at hazardous sites in packs of up to three), a System Authority ship on watch at all but the hazardous ones, and no police called there either. The site's name on the HUD.
- The pixel font gained [ ] < and the middle dot, which had been drawing as blanks.

### Mining (2026-11-29)

- A mining laser at outfitting (6,800 cr, its own utility mount, 0.5 MW) and two fire groups as in Elite: A the lasers, B the mining laser, switched with N or X+RB / X+LB (the player's binds). Held on a rock within 600 m, the beam (`src/flight/mining.js`) finds what the rock holds, one ore of ten from bauxite to platinum and painite, its share and how many fragments it gives up (more from a bigger, richer rock, richer at higher-intensity sites), and breaks a fragment off every 1.4 s until it's spent. Fragments drift as small rocks of their ore's color, on the scanner in cyan, to scoop with the cargo scoop and sell at a port.
- Night vision moved to Shift+I, since N is the binds' fire group key. A held control (LB's throttle) no longer acts inside a combo on the same button (B+LB's flight assist).

### Combat zones (2026-11-29)

- Where a system's minor factions are at war (a War, Civil War or Civil Unrest state in its profile), one to three combat zones (`src/flight/conflict.js`) off its worlds, Low, Medium or High Intensity, as signals to drop into. Each side keeps two to four ships in the field, a new one dropping in with a flash a few seconds after one's lost, and they fight each other. Join a side from the ship panel's FUNCTIONS (or fire on one side, or kill one, and you're with the other); your side never fires on you. Each enemy ship you destroy is a combat bond (2,500 to 7,500 cr), legal, not a crime; when a side has lost 8, 12 or 16 ships it breaks off and jumps out, and the winners pay a bonus (15,000 to 60,000 cr) if you fought for them. Bonds in TRANSACTIONS, redeemed at a port in the system. No pirates come to a battle. The score on the HUD.

### Guns on their hardpoints, and a true reticle (2026-11-29)

- The lasers are on the ship's own hardpoints (`src/flight/hardpoints.js`, from the turrets in `data/ship3d.json`, their muzzles where the hull draws the barrels): four, on the dorsal pair and the pair at the bow, each beam leaving its own muzzle and running straight along the nose, the damage shared among the guns that are on the target (so up close, only the ones lined up with it count). The mining laser fires from the port ventral hardpoint. Other ships fire from a pair of guns out on their wings.
- The reticle is on the nose's line far ahead (the bridge view looks a little below it, so the middle of the screen wasn't where the guns pointed), and a dot for each gun shows where its line is at the target's distance (a ship ahead within reach) or 500 m: lit for the fire group in use. The modules list has the four lasers, on a 19.2 MW power plant.
- README: the weapons text back where it belongs (after the interdiction), with RT and H for firing and threats.

### Ships to buy: the Kestrel and the Courser (2026-11-29)

- Ship types (`src/flight/shiptypes.js`): the survey ship the voyage began in, and two for sale at a station's SHIPYARD. The Kestrel, a heavy fighter (two large hardpoints, armor ×1.8, shields ×1.6, guns ×1.8, quickest in a turn, 16 t tank, 19 ly, 4 t hold, 62,000 cr); the Courser, a multi-role ship (fast, four guns, 24 t hold, a rover bay, 32 t tank, 28 ly, 38,000 cr). Each type is its spec for the flight model, its build, hardpoints, seat, cockpit, hull mesh, power plant, and its fuel burn, refuel, repair and rebuy prices.
- The fleet, kept with the record: one ship flown, the rest stored at the ports where they were left, each with its own fuel, hull, outfit and cargo. Buy (Enter twice), fly a stored one instead, or sell one for 80%. The jump range, the fuel a jump takes, the hold, the modules list and the status tab are the flown ship's.
- Their cockpits in 3D (`src/flight/cockpit.js`), round the eye at the seat: the Kestrel's wraparound canopy with side pillars, a center rib and a transom, and a deep console with three screens; the Courser's broad three-pane windscreen (two mullions) and a flat console. Struts are square tubes, lit by the star through the glass, screens glowing; they stay put as you look round (free look). Hull meshes for both (`kestrelMesh`, `courserMesh`), and the chase camera set back by the ship's own length.
- First person only, no traveler: their own few rooms to walk (`src/walk/shipint.js`), a place of its own like the concourse. The Kestrel: cockpit, passage, suit locker and airlock, a four-tonne hold. The Courser: cockpit, passage, cabin (bunk, table, basin), airlock, hold, rover bay. Esc out of the seat (in flight too, the ship holding its course); E at the seat takes the helm; E at the outer hatch goes down the gangway onto the concourse (back up it into the airlock) or out onto the ground; the Courser's rover goes down from its bay and is stowed back in it. The cockpit room's forward wall is open onto its cockpit: the flight's own cockpit mesh (`src/flight/cockpit.js`), drawn where the seat is from wherever you stand, with the system outside beyond it. Off the survey ship (in these rooms, on a concourse) the walk's HUD has no traveler line: the traveler is the survey ship's. Both ships are among the station traffic.
- A place of its own (a concourse, a small ship's rooms) offers no shutters, which only the survey ship has.

### The commodity market (2026-11-29)

- A MARKET tab at every inhabited port (`src/flight/market.js`): 28 commodities (foods, medicines, machinery, industrial goods, technology, consumer goods, fuel, metals, and the ores from the rings), each made by some economies and used by others. Made here: about two-thirds of the average, in stock (80 to 300 t); wanted here: about a third over, none to buy; otherwise a little over, a little stock. Prices drift day to day and vary port to port; buying runs today's stock down. A tonne at a time (Enter or A to buy, Delete or X to sell), what you paid kept, the profit shown. The galaxy map's system panel gives the top exports and imports. Salvage still sells on docking; ore and commodities go through the market.

### Exploration (2026-11-29)

- The full-spectrum scanner (`'`, Y+RB; `src/flight/explore.js`): a discovery scan (Space, A) lays the system's worlds out as signals along a band, colored by kind; tune the needle onto one (A/D, the left stick, slower as a signal comes in) and resolve it (Space, 1.2 s on it), the world drawn in the viewer with its name and kind. A close pass (within 0.6 radii, nine seconds, slower in gravitational cruise) maps a world in detail. The record keeps each system's charting until sold at a station's CARTOGRAPHICS tab: by kind (earth-like 64,000 cr down to rocky 1,100), mapped ×3.5, first to chart an uninhabited system ×1.5, scanned from the survey ship ×1.5. The galaxy map's system panel shows what you've charted.

### Missions with the new content (2026-11-29)

- Three more jobs on each board (`board(scene, port, mt, ctx)`, from their own hash so the old six are unchanged): mining (N t of an ore to the issuer, checked against the hold and taken on hand-in), bounty hunts (a named pirate in a Kestrel at a signal off a world, there when you come within 12 km and again if it gets away; destroy it, hand in where you took it), war contracts where the system is at war (destroy N of the enemy faction's ships while fighting for the contract's side), and deliveries (N t of something made here, loaded into the hold as mission cargo on acceptance, to a station in another system within 25 ly, 8 to 24 hours to do it, handed in at the destination). Mission cargo can't be sold or jettisoned and goes when the mission does. ACTIVE's Enter on a mission elsewhere plots the route to it. The services lists scroll.

### The combat kit, and heat (2026-11-29)

- Heat from the guns (0.014 a gun a second), the boost's kick (0.1) and a shield cell (0.38 over its four seconds), on top of the star's while scooping; silent running sheds 6% of the usual, a heat sink five times it for six seconds.
- Utility mounts per ship type (survey 4, Kestrel 4, Courser 2) fitted at outfitting (`src/flight/kit.js`): heat sink launchers (3 sinks; LS+A, 9), chaff (5 rounds; LS+Y, 0; 80% of enemy fire at you wasted for 8 s), shield cell banks (2 cells; LS+B, -), an ECM (LS+X, ]; hostiles within 3 km lose you for 5 s and break off, an interdiction's tether broken, 12 s to recharge). Rounds made up on docking for a price. Silent running (Delete, LS+D-up): no shields, little cooling, unseen past 1 km, interdictions and encounters 30% as often. A FUNCTIONS row, HUD flags, and the rounds under the pips; the mounts in the modules list.
- The controls: a modifier pressed as the last button of a combo (A in LS+A) no longer does its own thing when it's let go.

### People and life (2026-11-29)

- The concourse's walkers (`src/walk/crowd.js`): eight a station, each on a loop of two or three places (the contracts office, the outfitter, the market, the bar, the lounge, the pad gate, the hall's end, its screens) along a lane of the hall and in through the doors, waiting a while at each. Where each is is a pure function of time, so there is nothing to step; the walk's renderer places them each frame, walking or standing, turned the way they're going. Anyone can be talked to.
- The market (`cc_market`, off the hall): two stalls with an awning, crates and shelves, a stallholder; `E` at the counter opens the services panel on MARKET. (The same E no longer turns the panel a tab on: every concourse terminal opened one tab too far.)
- Crew (`src/flight/crew.js`): the day's board at a station (three, by seed, port and day), fee 2,000 + 3,000 a skill level, share 4% + 2% a level. Engineer: hull mended in flight to 60–84%. Gunner: damage x1.06–1.18. Navigator: the scanner resolves x1.15–1.6 faster, jumps take 3–9% less fuel. Three at most; berths: survey 3, Courser 1, Kestrel 0. Every one signed on takes a share of each payment (salvage, bounties, bonds, missions, data, and a sale's profit), noted in the message. The CREW tab in services, the crew board in the lounge, the day's crew standing about the lounge, yours aboard (the survey ship's bridge, fire control and engineering; the Courser's cabin) to talk to. The PILOT tab shows what they've been paid.
- Settlers (`src/flight/settlers.js`): ten a settlement, in suits of five colors, walking from door to door by the road between the buildings and the landing field (never through a building), with a stride; drawn only within 1.5 km.

### The other peoples (2026-11-30)

- Five species (`src/aliens/species.js`), each with its body plan, colors and markings, three factions (each with its livery and the dialect most of its people speak), two dialects, clothing and gear it uses, roles, a naming scheme and a few lines about itself. An individual is drawn from a seed (`alien.js`): species, faction, dialect (most speak their faction's), height in the species' range, build, palette and tone, pattern, clothing, one to three pieces of gear, the hand it carries them in, sometimes its own colors instead of the faction's; its lines in its dialect (`speech.js`: each dialect a fixed transform of plain lines).
- The body is a model of parts in meters (`body.js`): ellipsoids, boxes and tapered cylinders, each with its own axes, on bones that swing through a four-step stride. Clothing and gear are generic, put on by the body's anchors (torso, waist, shoulders, hands, back, face, thigh), so one coat or pack fits every species that wears one. This model is what a low-poly 3D version would be built from.
- The pictures (`sprite.js`) are cast from the model by a small orthographic ray caster: eight views (front, three-quarters, sides, back) and five poses (standing, four stride steps), in five flat tones, outlined, at the walk's 32 px a meter, in the raster's texture form. Drawn when first needed and kept (about 3–7 ms each; at most three new a frame, the nearest already drawn standing in meanwhile). The walk picks the view by where you stand round them and their heading.
- On the concourse: each station has a mix of two or three species and a share (30–55%) of non-human travelers and walkers, fewer among the staff; some crew for hire are aliens, signed on with their record and shown aboard.

### The shipyard's preview, payment plans and the Linnet (2026-11-30)

- The SHIPYARD tab draws the selected row's ship turning in a 96×54 window (`src/flight/preview.js`): its mesh (the shipyard ships' from `models.js`, the survey ship's triangles from the 3D layout) through the walk's software rasterizer, the camera circling a little above at a distance set by the mesh's farthest point, lit from over the viewer's shoulder, the background clear.
- Payment plans (`src/flight/finance.js`): 20% down, the rest owed to the issuing station at 1.5% a day (added each whole real day), due 14 real days after the purchase: the plan runs on the wall clock (`Date.now()`), not the game's, so it comes due whether you play or not (a plan opened on the game's clock is moved onto the real one). `p.plan` holds the ship, the issuer (system, port, name, faction), what's owed and paid, and the reminders sent. A plan row tops the shipyard list; Enter twice pays as much as you have. One plan at a time; a ship on a plan can't be sold. Reminders at 7, 3 and 1 day; a HUD flag in the last three days, red when overdue.
- In default: a recovery team (two Kestrels, three for a ship over 50,000 cr) comes for you in normal space or by an interdiction in gravitational cruise, every 150 s until it's dealt with; never on a pad. They're clean ships on a lawful claim, so firing on them is assault and destroying them is murder. Destroyed while in default: repossessed. The plan's ship and the one flown are taken, the hold emptied, no insurance charged, and you come round docked at the issuer's station (its system rebuilt if you were elsewhere) in a Linnet. The survey ship is never taken: it's stored there.
- The Linnet (`SHIP_TYPES.linnet`): 9,000 cr of ship, armor and shields ×0.7, two small guns, 4 t hold, 8 t tank, a 14 ly jump, one utility mount, a dart of a mesh, a cockpit of its own (a bubble canopy, clear ahead, one rib over your head to a hoop behind it, a small console with one screen and two dials), and a cockpit room and an airlock to walk. Sold at every shipyard (cheapest first) and flown about the stations in the traffic.

### Quick fixes: people on the concourse, the bumpers, the concourse from the helm (2026-11-30)

- People keep apart: walkers wait a step or so off each place's spots (each their own), and any walker that comes within a body's width of someone steps round them (static people hold their ground).
- Talking to someone stops them (a walker's rounds paused, and picked up from where they stopped) and turns them to you for the six seconds they talk; talking again keeps them.
- Doors open for people as they come within a step and a half of them, not only for you. A place can set its own door height: the concourse's are 3 m, for the tall peoples; under a ceiling too low for them, they stoop (bent forward at the waist, `posed(model, frame, stoop)`).
- A shadow on the floor under everyone, the old figures too: a round patch of every other pixel (the raster has no blending).
- LB+RB cuts the throttle and claims both bumpers until each is let go (by its press count), so neither then throttles on its own; and a button held as the modifier of a combo whose every button is down isn't held for its own function.
- CONCOURSE in a station's services: up from the helm and down the gangway, without walking to the airlock.

### Humans, drawn as the others are (2026-11-30)

- `src/aliens/human.js`: humans as a people in the same system (`PEOPLE`, beside `SPECIES`, which stays the others: the station mixes and the crews' aliens draw from it). A figure's proportions (a head a little big, limbs a little stout, so they read at 32 px a meter): a face (skull, jaw, nose, ears, matte eyes, brows, mouth), eleven hair styles (short, cropped, long, bun, ponytail, curly, shaved, mohawk, swept, a cap), beards and mustaches, a frame from broad-shouldered to broad-hipped, knees and elbows on child bones that bend as they walk. Seven skin tones, eleven hair colors; shirts, trousers and shoes of their own beneath what they wear: jumpsuits, flight suits (with a harness and a patch), jackets, coats, vests, dresses, security armor with a helmet. Gear: datapads, holsters, belts, satchels, packs, headsets, cups, goggles, tools. Factions: the four of the settled regions (station staff in their station's owners' livery) and independents; four dialects.
- Every person on a concourse, every walker and every crew member for hire is now a record (`person`) drawn by the sprite caster; `alien` is still set only for the others. The traveler and the passengers aboard the survey ship keep the old figure, for their sitting and lying.
- The caster now fills each part's own on-screen rectangle against a depth buffer instead of testing every part at every pixel: about 1.5–4 ms a picture. Over the frame's budget, a figure with nothing drawn yet waits a frame.

### The UI's own layer, its size, and two inverts (2026-11-30)

- `src/render/ui.js`: the HUD, panels and menus are drawn on a second canvas at the screen's own pixels, over the 320×180 picture, in UI units of U screen pixels (U a whole number, from the player's size: round(scale × size), so the pixel font stays crisp). The layer is UW × UH units; a picture pixel is UK = scale/U units. The flight HUD and the walk HUD use UW/UH for their layout, and the HUD's projections (marks, brackets, the pitch ladder, the reticle and gun dots) are scaled by UK so they land on what they mark. Panels keep their 320×180 layouts, drawn translated to a centered window (PX, PY); their backdrops reach out to the layer's edges. Pointer hits are mapped into panel space (`pointerUi`).
- OPTIONS in the pause menu: UI SIZE (40–100%, 70% to start, saved in the browser), invert Y on foot, invert Y flying. The two inverts replace the one: on-foot for walking and the suit, flying for the ship, skiff, rover and galaxy map (one saved from before sets both).
- Long lines wrap: the walk's toasts (the lines people say when you talk to them), the HUD's comms (two lines each) and its center messages (three).

### Keyboard bindings, alternates, conflicts and the wheel (2026-11-30)

- Every function has four bindings on the Controls screen: the pad's, its alternate, a key and an alternate key. The keyboard's own moves (what the sticks do on a pad: walking, turning, pitch, roll, yaw, thrust, steering, running) are functions of their own, with keys only (`KEY_ACTIONS` in `src/ui/controls.js`). The keyboard's defaults are the keys the game always had. The flight, the rover, the suit and the walk read their keys through the bindings (`keyActions`, `keyHeld`), and the pad and the keyboard share one table of what each function does (`CMDS` in `src/ui/pilot.js`). The menus', the scanner's and the galaxy map's keys stay fixed, as do P (pause) and PageUp/PageDown (scanner range).
- Binding something already in use on the page asks first. Yes keeps it on both, with no swap, and every cell that shares a binding with another function on its page is drawn in red. The footer names the others. `setBinding` (a swap) stays for code that wants one.
- With a controller connected, the prompts, the panels' hints and the help name its buttons, and the key where there's no button (`promptOf`, `labelOf`). Without one, they name the keys as bound. The help overlays in flight and on foot are written from the bindings (`helpFor`).
- Hold A, B, X or Y 0.3 s and a wheel shows what each button does with the modifiers held, in the upper half of the screen (the help overlay gives way to it): the held face button in its color, the D-pad with its working arms lit and arrowed and each function beside its arm, LB and RB drawn as shoulder buttons with theirs, anything else listed below (`comboHud`, `drawComboHud`, `wheelY`). After it has shown, letting the button go does nothing (B no longer boosts on release after a long hold).

### The other peoples' tongues, and the Parley (2026-11-30)

- Without a translator, what the other peoples say comes out in their own tongue (`src/aliens/tongue.js`): each has its syllables, word endings and look on the page (the Oru's deep rumble, the Selleth's long hissing vowels, the Kethri's hyphenated clicks, the Mhuun's rolling hold-talk, the Ithiri's chimes with a tilde). Each word maps to the same foreign word every time, from a hash of the word. Names (capitalized mid-sentence, or starting a sentence with another capitalized word after) and the punctuation are kept. The game says which tongue it is and that an outfitter sells a translator.
- The Parley earpiece: personal kit, 4,800 cr at any outfitter (first on the OUTFIT list, OWNED once bought; `profile.translator`). With it, every line comes through as the dialect has it. A human always understands a human. An alien bartender's rumors are in their tongue too.

### The Ossuar (2026-11-30)

- A brood creature, not a people (`src/aliens/ossuar.js`, `CREATURES`): in `PEOPLE` (so it's drawn, in every view, by the same parts and sprites as everyone), but not in `SPECIES`, so it never joins a station's mix or the crews for hire. Mute: no lines, no dialect, no tongue, and its card says "no speech anyone has heard".
- Its body: digitigrade legs with clawed feet, a ribbed and hunched body (a new `ribs` pattern), plates on the shoulders, four tubes laid back along the spine, a ribbed neck, a long jaw with teeth, one long head running back from a dome into a crest that narrows as it rises past the shoulders (a ridge along it, two flanges at its end), long arms with three clawed fingers, and a segmented tail that swings as it walks, with a blade at its end. The carapace is a new glossy `shell` material, with a wet sheen in the sprites.
- Three broods (the Reckoning: blue-black; the Cinder: rust-dark; the Pale: bone) and three castes (drone, stalker, warden: a warden 12% bigger, its crest longer).
- The survey ship carries one in stasis in its xeno containment, in the first enclosure, facing out. While you're within 3.5 m it turns, slowly (0.35 rad/s), to follow you. Two new bar rumors about it.
- Fixed with it: the body cache was keyed by the seed alone, so the same seed asked for with another role or faction got the first body back. It's keyed by role, faction and build too now, and so are its sprites.
- To come: the Ossuar as the enemy in infested derelicts, with the first-person missions.

### Eight kinds of station (2026-11-30)

- `src/flight/stationtypes.js`: drum, twin-wheel, pylon ring, spire, refinery orb, habitat cylinder, asteroid base and patchwork, each an original take on a station people know (Elite's Coriolis and asteroid bases, 2001's wheel station, Deep Space Nine, Sevastopol and Spacedock, a battle moon, an O'Neill cylinder and Babylon 5, Outer Wilds and No Man's Sky). Each has a name and line of its own, a reach (km: what can hit it, and what a jump's line of sight is blocked by), and solid shapes outside the drum: torus, cylinder, sphere, ellipsoid, box, capsule (`solidHit`).
- Every station docks by the same drum, slot, tunnel and hangar, so the docking computer, the traffic and the pads are unchanged. Inside the drum's outline the drum's rules hold; outside it, the kind's solids (`stationClear(q, e, type)`). The kind's faces are drawn from outside only, and any face that falls inside the drum is dropped (it would show through the slot) (`stationMesh(type)`, cached per kind).
- A station's kind comes from its id (`stationTypeOf`): any kind for a settled system's station, an asteroid base, patchwork or a plain drum for a frontier outpost. The navigation list, the missions' places and the galaxy map's details name it.

### The command deck (2026-11-30)

- The helm's view didn't match the ship's 3D design. The bridge (a box room) stopped short of the tower's glazed nose, so its canopy was a flat rectangle in the forward wall with a sill near a seated pilot's eye, and the nose's glass and frame weren't drawn at all. Now the bridge reaches forward to x = -19.5, where the tower's nose starts to taper, and the tower's glass comes down to 1.0 m off its keel (`data/ship3d.json`, rev C; consistent, viewer and DXF rebuilt). The canopy opening spans the whole forward wall from a 0.4 m sill.
- The canopy opening carries the nose's sections, out to the tip (`opening.nose`, world.js). The walk draws a console shelf along the glass's foot, with the helm's, navigation's and the scanner's screens on it, and the canopy's frame following the hull's own chamfered profile (`noseGeo`, render.js): arches at the wall, halfway out and at the tip, with the roof's edges, shoulders, sill and a center rib fore and aft. Walking the bridge and sitting at the helm show the same thing, since the helm view is the walk's bridge.
- The ship's structure in every room (`structureGeo`, render.js), so the rooms read as parts of a hull rather than boxes: light panels down the ceiling's middle every 2.4 m (clear of ladder wells and skylights). In the working spaces (passages, service, power, life support, security, the shield and sensor rooms, a station's pad gate), frame ribs every 1.6 m up the wall across from the back wall (its drawing is left clear) and beams over the ceiling, clear of every opening. The concourse and the shipyard ships get it too.

### Fixes from flying the shipyard ships (2026-11-30)

- The shipyard ships couldn't land: the Kestrel's collision box was taller than its hull, so resting on its gear the box reached a meter below the deck, and both the docking computer and a manual landing scraped the pad forever. The Courser and Linnet boxes were too tall as well. All three are now fitted to their meshes, and a test docks every ship type (`tests/landing.test.mjs`).
- The throttle: the bumpers set it; the left stick pushes it about while it's moved, and when it's let go the throttle goes back to the bumpers' value (`session.setThr`) instead of to zero. The bumpers still set it while the stick has it.
- The power distributor in whole pips: a pip to one system comes from whichever of the others has most, and of two with the same, from the one given a pip longest ago (`addPip`, `c.pipAt`). Half pips left from before are put back to balanced.
- Holding B (or A, X, Y) long enough for the wheel never fires its own job on release; a quick press still does.
- The chase view's free look turns round the craft's middle (its box's center), looking at it.
- The galaxy map's "you" (Y, H) also zooms to about 10 ly out on the way back.
- The shipyard ships' cockpits are whole (`shell`, cockpit.js): behind the glass, the floor, walls sloping in toward the roof as a hull's section does (frames every half meter), the roof back to a bulkhead behind you with its hatch and a light over it, side consoles at your elbows with screens angled up at you, an overhead panel of switches, the seat, and a footwell under the console. Free look round from the seat shows the cockpit all the way round, not space. The front screens stand up toward you over the console, either side of the scanner plate, so the HUD's radar doesn't cover them.
- The galaxy and system maps fill the whole UI layer at any UI size (`drawGalaxy`, `drawMap` take its size): a smaller UI shows more of the galaxy at the same zoom (the focal length is the same in UI units), and a larger system map, rather than a smaller window. Their side panels (the star's details, the filters, the bookmarks) keep to the right edge. Clicks and the controller's A pick in the layer's own coordinates, A at the map's middle.
- Gravity drive burns a ninth of what it did (`FUEL_SC`: 0.0001 of a tank a second, nearly three hours on a full tank): the jumps are what use the fuel now.
- A jump's way in and out (`spaceView`, pilot.js; `zoomBlur`, celestial.js): for its first 1.3 s the system you're leaving is still drawn, a zoom blur growing over it so everything streaks past you, the tunnel coming up through it; arriving, for 1.6 s the new system starts streaked and bright and draws in and settles, the last of the tunnel fading off it. At the survey ship's helm the windows show it the same way.
- The hangar follows the station's shape (world3d.js, models.js): an octagonal prism round the axis (apothem 330 m), its eight faces all floors, three pads down each (24: the floor's first, round to the ceiling), each pad's `up` toward the axis (`FACES`, `octR`, `faceOf`, `padFrame`). There's no gravity in the hangar: a wall or ceiling pad takes a ship as the floor's do. Landing is by the pad you're over and its up; placing on a pad puts the ship square to its face; a ship launching lifts off along its own up (it was the station's +z, into the ceiling from a ceiling pad); collision is against each face by the craft's own reach toward it (`reachOf`), and the parked ships are solid in their pads' frames. Flight assist levels you to the face you're over (to the slot's up near the axis and in the tunnel). The docking computer flies to a point 90 m off any pad along its up and sets down along it; leaving, it lifts off along it, comes in to the axis, then out to the slot. The traffic's paths and roll follow their pads' ups. Every free pad takes every ship type in and out without a scrape.
- Pads in three sizes (`PAD_SIZES`, world3d.js): rectangles, small 40×30 m, medium 80×50, large 170×90, one large, two medium and two small down each face (40 pads; deepest in the large, nearest the tunnel the small). Every ship has a size class from its hull's footprint (`sizeOf`, `shipSize`, `craftSize`): Linnet small; Kestrel, Courser, Wren, Tern medium; survey ship, Mule, Heron, Barrow large. You're given the smallest free pad among yours (the floor's and the next face's) that the ship fits; a pad too small turns you away ("too small for the Kestrel"); landing goes by a pad's rectangle (`overPad`); the traffic keeps to pads of its own size; the parked ships are sized to their pads. Each pad is drawn with its hazard-yellow border, edge lights, a chevron out to the slot and its size letter and number. The shipyard shows each ship's pad size.
- The chase camera stays inside the hangar (drawn in toward the craft where it would go out through a wall: a pad near the back wall put it outside, and the screen went black).
- The station's outside: the hull plating at two scales (modules 64 m square, each its own tone and kind: lit windows, pipe runs, radiator slats, vents, service hatches, warning bands, beacons; plates within them), and along the drum's sides, equipment housings, radiator fins and masts with beacons.
- A station drew its hangar instead of its hull from some angles (it showed most beside an asteroid base): the renderer took you to be inside the drum when you were within a box round it, and a box takes in up to 340 m beyond the octagon's diagonal faces. It, and `inDrum`, use the octagon now.

### The concourse's bay gallery and infirmary (2026-11-30)

- A layout can set glass straight into a room's wall (`panes`, world.js: `{ room, side, s, z, rail }`, with a rail and a kick plate along it): a station's concourse has no hull for windows to come from.
- The concourse sits in its station: behind the hangar's back wall, half way up, its x down the station's axis (`CONCOURSE_AT`, pilot.js). On the concourse, the outside its windows show is drawn from there, in the station's frame. The bay gallery at the end of the hall (`cc_view`) has a wall of glass looking down the docking bay: pads on every face, your ship on its own, the traffic, the tunnel's mouth.
- An infirmary off the hall (`cc_med`) with two beds, a cabinet and a medic (any of the peoples), and two new room themes (`gallery`, dim so the bay shows; `medical`, white).

### Jobs inside, on foot (2026-11-30)

- A new mission kind, `infiltrate` (missions.js): where the system has another port, a board now and then (six in ten) has one job inside it, with its own hash so the other kinds are as they were. Six ops: rescue, eliminate, steal, recover data, plant a virus, sabotage; three levels of watch; 19,000 to 47,000 cr; the job names who's held, who's the target, what's in the vault. It moves on to `return` when you come out with it done (`m.done`), and is handed in where you took it. Unseen, the pay is a quarter more.
- The site (`src/walk/site.js`): built from the job in the 3D layout's own form, like the concourse. A service lock, two corridors joined at both ends, rows of rooms off both (some through-rooms between the corridors), the security office (alarm panel, keycard locker) and the armory in the south row, the job's room at the north row's far end behind a lock of its op's level. Guards: three plus the level, plus a die; posts at the job's door and in the security office, the rest on rounds (the loop, each corridor, the rooms off it). `armSite` puts the locks on the walk's doors and the job's thing, the locker, the alarm and the caches in their rooms as props.
- The fight (`src/walk/fight.js`), pure and with its own dice: rays exact room box by room box, through open doors only (`castRay`, `clearLine`); guards path door by door (`route`). Perception: range 20 m (32 alert, crouched 55% of it), a cone of ±57° (±92° alert), awareness rising faster near and when you move or run; patrol, suspicious, search, alert; a body found is a search and, soon, the alarm; an alert guard who can see you calls it in after 2.5 s. The alarm sends everyone to where you were; the panel silences it. Damage: shields first (energy ×1.5 on them, kinetic ×0.55), then the body (kinetic ×1.25, energy ×0.7, a head shot ×1.8); stun past the shield puts anyone to sleep at 55. Grenades fly, bounce off walls, floor and ceiling, and go off on their fuses.
- On foot in the walk (`src/ui/infiltrate.js`): the runner steps the fight every frame and turns its events into tracers, muzzle flashes, puffs of fireball, the guards' shouts as captions, the klaxon and new sounds (needler, carbine, scattergun, stunner, reload, click, hurt, thud). The walk gains held actions (`hold` seconds on an action: a progress bar, and you stand still while you hold), the combat buttons (`walk.fire`, `walk.throw`, `walk.reload`, `walk.arm`, `walk.grenade`, `walk.medkit`), and an overlay hook for the HUD: health and shield, the weapon and its rounds, the grenade chosen, the job and how it stands, wariness marks round the crosshair and `?`/`!` over heads, and the weapon in your hand, bobbing and kicking. The renderer draws the guards where the fight has them, the fallen flat on the floor, the props, the lamps over locked doors, and the fight's effects into the frame with its depth.
- The outfitter's ON FOOT rows (`footRows`, `buyFoot`): four weapons, two personal shields, rounds for what you carry, three grenades, medkits, the lock bypass. The kit (`profile.kit`) is yours whatever you fly; what you use in a site comes off it.
- Every concourse has a service lock (`cc_service`) between the bar and the lounge; at a settlement, the ship's hatch offers the service tunnel when you're landed there with a job inside.

### Derelicts, and the Ossuar's brood (2026-11-30)

- A new mission kind, `derelict` (missions.js, a hash of its own, about one board in three): a hauler, liner or mining ship gone quiet off a world, a signal like salvage's. It's drawn there as its traffic hull, dark (`dark` on a model: lights dead but a red beacon now and then, the hull scorched), with a radar blip. Stopped within a kilometer of it, the hatch (the survey ship's airlock, a shipyard ship's outer hatch) offers to board it.
- Inside (`siteLayout` with a `derelict` port, the `recorder` op): the same plan of corridors and rooms, as a ship's (a docking collar, crew quarters, a galley, cargo holds, an engine room, the bridge), no locks, no security office, the crew's lockers with rounds in them. The emergency lights only: dim and red, and failing in some rooms (`world.dark`, the walk's `light`).
- The brood: the Ossuar as enemies (`melee`): drones (70), stalkers (110) and a warden (200) in the hold. They hear 1.6 times farther than a guard, see in a cone of ±100° but less far, prowl at 1 m/s and run at 4.6 (a warden 3.8), claw for 22 (a warden 34) every 0.9 s at arm's length, ignore the fallen, call no one, and say nothing (a `hiss` event and sound instead of a bark; a `claw` sound).
- Pull the flight recorder off the bridge (held E), back to the collar, and the job moves on to `return` (`recovered`). Go down and the suit's medical walks you back: the job is lost, but no fine.

### The Kra'thul (2026-11-30)

- The first of five peoples drawn from the player's own concept sheets (`src/aliens/krathul.js`, joined to `SPECIES`, so they're in the stations' mixes, the walkers and the crews for hire): 2.0 to 2.4 m, olive scales with a bone-colored face plate and crown, a crest of three thick horns (the middle one swept back, the temple horns out and up), a heavy snout and jaw, small hot eyes under bone brows, cheek spikes, digitigrade legs on three-taloned feet with a dewclaw, long arms and three clawed fingers.
- Their own clothing (body.js): the war harness, a black cuirass with a V of straps, bone-rimmed pauldrons with two thick spikes each, dark bracers, a heavy belt and buckle, a tabard front and back in the clan's second color (red for the Red Talon and the Iron Maw); the plain tabard, belted with a sash; and a blade slung across the back (new gear). A new skin pattern, `scales` (sprite.js): offset rows of small cells, edged and each a shade apart.
- Clans: the Red Talon Dominion, the Ash Crag Holds, the Iron Maw Covenant. Dialects: War-cant (short, no maybes, a growl or "The strong endure." to finish) and Crag-speech ("this hunter", a hunter's saying). Their tongue (tongue.js): guttural syllables joined with apostrophes. New role lines for warriors and hunters. The Parley knows it too.
- Drawn off the sheet itself (`src/aliens/sheet.js`): the player's sheet is in `assets/concepts/peoples/krathul-nelys/`, and `tools/sheet2sprite.py` (a spec in `tools/sheets/krathul.json`) samples its front, side and rear figures on the sheet's own pixel-art grid (4 px a block here: the median of each block's inside), takes away the backdrop (its color measured row by row in the gaps between the figures, cleared within 5 of it from the edges in, and any enclosed patch of it, as shaded near the figure and holding some of its own color: between an arm and the body, between the legs; the figure's own darks, the black armor, the shadowed shins, the outlines, are brighter or of another hue and stay), quantizes the three to one palette (56 colors) and tags the tabard's reds and the skin's greens, into `src/aliens/sheets/krathul.js` (palette indexes as text: no image decoding to draw them, in the browser or in node). The front (view 0), side (2: its left, as the sheet draws it) and rear (4) are the sheet's own, texel for texel; 6 is the side mirrored. The quarter views (1, 3, and their mirrors 7, 5) are made from the three by turning a section an eighth of a turn: an ellipse as wide as the front (or back) shows it and as deep as the side does, each column of the picture exactly one point on it (t = d + asin(x / A)), so none is missed or doubled. The body below the shoulders is one section, as wide and deep as its widest row, so everything running down it stays straight, and only the front (or the back) colors it; the head is turned row by row, its colors from whichever of the three sees each part most squarely, so the snout turns. The stride: the body up a texel as the legs pass, the legs below the hips stepping (front and back one foot then the other, from the side swinging). One art pixel a texel, at the individual's height (`ppm` on the picture, which the walk draws by); too tall for a low ceiling, it's drawn shorter rather than stooping. Colors: a Red Talon with the first skin exactly as drawn; another clan's tabard takes its color, each texel as light against it as it was against the tabard's average; the skin tinted half as far as the individual's swatch. The parts model stays, for the anchors and as it was.
- To come: the N'elys, the Zythari, the Voraxis and the Xyren Accord the same way, then all five homeworlds.

### The space sim alone, fullscreen from the pause menu (2026-11-30)

- The game is the space sim alone. Switched off in it, not removed (all of it still at `/?wanderer`): the traveler, passengers and prisoners walking the ship (`mountWalk({ wanderer })`, `view.noTraveler`), G to find the traveler and the traveler on the deck plan and the HUD, the camera menu and its cycling (`mountSwitcher({ feeds })`), the log captions, and the traveler's own sounds (`audio.noTraveler`). In the game you step aboard on the bridge.
- Watch the wanderer is off the pause menu (`CAMERAS_ON` in `src/ui/pilot.js`), kept for later: the cameras as a monitor or panel in the cockpit, cycled from the seat.
- The pause menu's FULLSCREEN toggles fullscreen and says whether it's on. A controller's button isn't a user gesture a browser accepts, so where the request is refused it asks for a tap or a key and goes fullscreen on that; without the API at all (an iPhone) it says to add the page to the home screen.
- With a controller connected on a touch screen, the walk's touch stick and buttons are hidden (`body.gamepad`), and back when it's gone.

### The Latchwing, wired in (2026-11-30)

- The Latchwing proposal (`proposals/latchwing/`, left as its author made it) is a ship in the game: for sale at 21,000 CR, small pads, flown by other pilots too. `tools/ship-import.mjs` brings a proposal's geometry, finishes and controls in as `src/ships/data/<id>.js`.
- `src/ships/build.js`: the game's own builder for hulls from authored parts, following the proposal's construction (beveled parts, mitered room shells with reveals at every cut, telescoping pressure-door leaves, the hull's plates less the cabin). The tests hold it to the proposal's own helpers: the same faces, the same area.
- `src/ships/materials.js`: the palette tiles as raster textures, planar texels in each face's plane, glass as a fine dither of its tint over what's beyond.
- The walk takes a hull built this way as a place (`buildMeshWorld`): rooms by their own outlines, doorways at its portals, solid fittings in the way, its pressure door worked by its controls, every face drawn textured and culled to the view, its windows open onto the live outside and its own hull, the deck plan drawing the outlines.
- The flight renderer, the cockpit pass and the shipyard's preview draw its faces textured close up; its pads, collar hatch and capture prongs move with the gear, the lock and the scoop.
- Added to it: two small lasers on its weapon-rated rails, two utility mounts showing what's fitted, its drives' glow, a floodlight under the nose, its controls worked on foot with their interlocks (`src/ships/controls.js`), kept with the ship.
- Next: the Linnet rebuilt to this standard (its look kept; a cockpit, a cabin, the airlock and an engineering crawl), then the other ships.

### The Latchwing's revision, swiveling drives, and the burn (2026-11-30)

- The Latchwing's revised proposal (a raked canopy of nine panes, roller shutters, seals behind the pressure door, flush thresholds, a pocket for the door's leaves, three more windows) is in: the builder follows the author's new helpers (the tests compare them face for face), the cabin is walked and collided as authored and drawn raked (the eye with it), the shutters' slats rise out of the sills and are clipped there with their texels.
- Its twin drives swivel about their links to push the way the ship pushes: the flight model now records each craft's push in its own axes (`pushOf`: c.push, c.burn, c.vector), and the drives ease round to it (aft for ahead, down to lift, forward to brake, down to hover with the gear out).
- The burn, for every ship in normal space: plumes from each hull's own exhausts (a built hull's named ones, the survey ship's nozzles, other hulls' thrust lamps), as long as the push is hard, and a trail of puffs laid along the way the ship came, fading over 2.2 s; added into the picture behind anything nearer.

### Down near a world: grain, shadows, touchdown, launching (2026-11-30)

- The ground's grain (`src/flight/grain.js`): a small fractal grayscale detail per kind of world, laid over the ground's triangles near the eye by the grids' own face coordinates, each triangle's tile chosen for about two pixels a texel (powers of two meters, half a meter at the finest), so it keeps showing more all the way down to your boots. The raster draws it as a new material: a grayscale detail times a tint.
- Shadows: each ship near the ground casts its triangles along the star's light onto the ground's plane under it, filled into a mask only where the ground is drawn at that depth, then darkened, fading with height and a low sun. Your own ship casts its shadow from the seat too.
- The altitude gauge reads over the ground under you to your gear (it read over the world's sphere: hundreds of meters off on high ground), its gravity drive line moved to match; it and ALT read 0 at touchdown.
- Launching is its own control (Shift+L, X + D-pad up, LAUNCH in services): docked or landed, the throttle and thrusters no longer take you up.

### Fixes: launching with the docking computer, the Latchwing's drives and glass (2026-11-30)

- Launching with the docking computer on (the default) did nothing: the computer's own launch was dropped on the way to the ship, and since the throttle no longer lifts you off, the ship stayed on the pad. Its launch now goes through, and setting a ship on a pad clears any old order to take it out.
- The Latchwing's drives swing only as far as the hull lets them: each range found from the hull itself (every edge of the nacelle against every plate near it, and the plates' edges against the nacelle, and the exhaust's path), gear down and gear up, about the drives' mountings on their links. Rolling splits them, port and starboard opposite, the pair moved together into what both can reach.
- The cabin's glass is clear: the dither over it is gone, from the walk and from the seat.

### The maps and the cockpit's panels, after Elite's (2026-12-01)

- The system map is a chart now (`src/flight/sysmap.js`): the star at the left with any companion, the worlds in a row in the order of their orbits (belts among them), and down each world's stem its settlements, station and moons, nearest first. Landfall worlds wear an open ring over a cradle, worlds with people the galaxy map's turning dots in their faction's color, settlements a roof, stations a square. The arrows step along the row and down a stem.
- Zooming into a world paints it as a ball from its own texture, turned by the player, lit from its star; its axis and poles, its equator as a ring, its moons' and station's orbits with each where it is now, the arc of its own orbit, its settlements on the ground; a panel of its facts (signals only once resolved).
- The galaxy map: route settings (economical, the default: shorter hops for less fuel, up to 1,000 ly; fastest: the fewest jumps, up to 5,000 ly), the picked star's route drawn thin before it's plotted, faint jump lanes between neighboring stars (a relative neighborhood graph), and the grid's lines labeled with their coordinates along the view's foot and left side.
- Holding X shows the four panels round the D-pad as Elite's does: comms (up, new: the messages heard), external (left), internal (right), role (down, new: the helm's duties, the crew, the vehicles), the fire groups on the bumpers. Launch and asking for a pad moved to RS+D-UP and RS+D-LEFT; bindings saved on the old defaults move with them. A press that closes a panel is used up, so B closing one no longer boosts as it's let go.
- In flight the target's name, distance and time to arrive sit beside its brackets, and gravity drive shows distance ticks streaming past either side, a light-second and a light-minute apart.

### Fixes: pads a ship fits, and the orrery back (2026-12-01)

- A Kestrel (medium) could be stuck with a small pad: a clearance kept from before the pads had sizes (in a saved flight), or a ship switched to at a station set down on the old one's pad. Asking for a pad now gives up a clearance the ship doesn't fit for one it does; a ship you switch to is set down on a pad it fits; a saved flight's clearance that doesn't fit is dropped (or the docked ship moved) when it's loaded. Over a pad that isn't yours, you're told which is yours first.
- The system map's first look, the orrery from above, is back as its other view: Q and E (LB and RB, or V) switch between it and the chart on the same pick, the choice kept with your record.

### The system map's world view and chart, after a first look (2026-12-01)

- Orbits, the equator, the poles' axis and the names were drawn before the world's ball, so the ball covered the stretches that pass in front of it. Each line is now drawn in two halves (behind the world before it, in front after it), and every name goes on last.
- A floating selector in the world view: Q and E (LB and RB) or a click step it over the world, its settlements, its station and its moons; the panel describes the pick, Enter targets it, B bookmarks it, Space on a moon zooms to that moon, and a pick round the far side turns the world to bring it round.
- The chart moves about: drag it, the right stick, or Shift and the arrows; picking with the arrows brings the pick back into view.
- The D-pad held in a menu or a list (or the left stick held over): one step, then after half a second a step every tenth of a second. Only what reads lists takes the repeats, so power to the systems and the combos never repeat.

### The galaxy map: your stem, and routes held to plot (2026-12-01)

- Your own system stands on its stem to the grid like every star, its foot ringed.
- A route is plotted by holding: the first press picks a system, and a second held a second on it (A, the mouse button or Enter) plots the route, a ring filling round the star as it's held; held on the star the route goes to, the ring fills red and clears it. Let go early and nothing happens.

### Small fixes after a play (2026-12-01)

- Route settings name each way by its jumps (economical about half the ship's reach; fastest up to MAX JUMP, a slider defaulting to the ship's reach on a full tank), not by how far a route may run.
- The galaxy map names the stars round where the camera's looking, not only those in reach.
- Left and right change the pick's value on the ship's panel and the role panel's switches (the scanner's range down and up, a switch off and on).
- The speed bar fills with the speed you're making, and a line across it marks the throttle's setting.
- Gravity drive's ticks are a ship's orange, spread out farther as the ship speeds up, and their line is faint and fades before the screen's edges.
- A wide companion star (the system map's second star) now shows in the sky as the brightest point, a small cross of light, out where it is in the system's plane.

### More fixes after a play (2026-12-01)

- Landing gear that stows: the survey ship's gear is hidden with it up, and the Kestrel, the Courser and the Linnet have gear legs (struts and pads) that show only with it down (another's, in a station or on the ground).
- The chart opens centered with the star whole (and the pick's brackets round it), belts and the companion star picked like the rest, a faint grid behind it, and zoom (keys, wheel, triggers) before going into a world; the orrery zooms and moves about too.
- From another system's map, Enter plots the route there and targets what was picked on arrival.
- A safe drop at a station leaves you on the side you came in from, facing it, 6 km off (nearer if you were), not always out in front of the slot.
- The mouse is a pointer in the menus and maps whatever else is plugged in: a click there no longer captures it, an open menu lets it go, and the game draws its own cursors (a green pointer, a crosshair for looking about).

### Black holes and neutron stars (2026-12-01)

- A black hole is drawn as what it does to the light round it: each pixel within its lens shows what lies L²/d nearer the middle (a point mass's lensing, inside the ring the far side mirrored), a black shadow in the middle and a thin photon ring at its edge. The lens is drawn a few thousand times the horizon wide, so it reads from across the system.
- A neutron star is a hard blue-white point with two jets out along its magnetic axis, tilted off its spin axis so they sweep round as it turns; the system map draws both their own way.

### The dashboard (2026-12-01)

- A ship's instruments along the foot of the view, in the cockpit and the chase view, on a dark band that fades upward: the radar in the middle, its speed arc round the right side (filled to the speed made, a white marker at the throttle's setting), the pips, the ship's hologram in its shield rings with the hull under it, and the fuel; on the left the compass (a grid ball, a solid or hollow dot) over the heat, the target's hologram, and what the target is.
- The radar's contacts stand on stems to its plane, and the target's sits in `< >` in its color (red hostile, amber not).
- The holograms are the hulls' own faces, drawn faint and added up so the thick parts glow, turning slowly; cached by angle so they cost nothing most frames.
- The rover and the suit keep the old layout: bars down the left, the throttle on the right, the scanner below.

### Mouse and menus (2026-12-01)

- The mouse in the menus: the row under it is picked as it moves over it (the pause menu, the options, the controls page, the cockpit's panels, the port's services, the galaxy map's settings and filters), a tab or a services heading under it is outlined, and a click does what Enter does (on a tab, opens it). Every click on something that takes it plays a short click.
- The lists scroll only when the pick would leave them, not to keep it in the middle, so a row stays under the pointer.
- Left and right no longer move a menu's pick up or down; they change values, columns or tabs only.
- "Ask for a pad" is "Request docking" everywhere.
- A safe drop is near the station now (within 25 km, under 12 km/s), and leaves you where you dropped, facing it; gravity drive slows near the station so the window can be hit, and coming in closer than its structure drops you just outside it.

### The film look, and the black hole's lens (2026-12-01)

- A film look over the picture (Options: off, subtle, strong): chromatic aberration (red, green and blue drawn a hair different in size, so colors fringe toward the edges), a flickering grain and darker corners, put together at half the screen's size and scaled up once. The HUD is drawn over it, crisp.
- The black hole's lens bends only what's behind it: it's applied after the sky, the worlds and their orbit lines, before the station and the ships, so a ship between you and the hole is drawn over it unbent; a world nearer than the hole is left out of it too.

### Contacts, and docking from them (2026-12-01)

- The left panel's CONTACTS lists whatever is within 30 km: ships, canisters, and the station or a settlement. Enter on a port opens its menu: REQUEST DOCKING (it targets the port too; within 8 km of the station, or over the settlement) or TARGET. The mouse works it as the rest.
- NAVIGATION keeps the worlds, the station and settlements and the signals, for targeting a trip; the ships and canisters moved to CONTACTS.
- The role panel's helm no longer asks for a pad (only, while the docking computer flies, offers to take over). The request docking key still works anywhere.

### The rest of the ship's binds (2026-12-01)

- Every ship function in the player's Elite binds now has its place on the Controls screen. Where the binds' button is free here, it's bound as they have it: secondary fire (LT, held: the other fire group's weapon), hardpoints (X; firing deploys them, and the HUD says so), the previous hostile (LS+D-DOWN), the next system on the route (RS+RB), rotational correction (B+RB), the scanner's range (LS+RB, LS+LB), subsystems (A+RB, A+LB) and wing nav lock (LB+RB+D-DOWN).
- Where the game already uses the binds' button (wingmen and the target's target on RS+D-pad, HUD mode on Y+D-UP, the codex on Y+LB, multicrew's mode on LS), the function starts unbound. The fighter orders start unbound too: the binds have them on the D-pad held with a bumper, which would put the D-pad's power on its release (or catch it while a bumper's held for the throttle).
- Those not in the game yet (subsystems, wings, HUD mode, the codex, the microphone, the headset, fighter orders, multicrew) say so when pressed, ready to be made real.

### The dashboard, after a play (2026-12-01)

- The target's chevrons point outward, `< • >`; the speed arc runs from about five o'clock to one, and the heat wraps the radar's left side up to eleven, as the reference cockpit has them; a blue safe-speed band slides along the speed arc with the target's distance.
- The radar: ships as triangles on their heading, stations and things as squares, hostile red, the rest orange, gray past the 8 km lock (targeting holds to it); rocks to scale; in gravitational cruise, the system on a log scale.
- The target's hologram is the thing itself, turned as it faces you: a ship's, the station's, a settlement's or a canister's own faces in orange (red if hostile), a world as its lit, turning surface, a star in its light.
- The black hole's lens bends the ships out in its field or beyond it, and the streaks of ships in gravitational cruise, point by point (two images, as a point mass makes).
- The galaxy map's jump lanes run from your system as a route would: on fastest, everything within the longest jump allowed (and on, hop by hop, with it set shorter than the ship's reach, while the fuel lasts); on economical, short hops as far as the fuel goes.

### Your ship's hologram and its shield (2026-12-01)

- The ship's hologram is seen from behind and above and tips with the ship's turning (its pitch, yaw and roll rates), so it leans into a course correction and levels as it ends.
- Three rings round it are the shield's strength (shieldRings): the outer fades first, gradually over its third, then the middle, then the inner, and recovering they fill back from the inner.
- The shield's bubble (an ellipsoid a little bigger than the hull) shows only where you're fired on: each hit is kept in the hull's own frame where it struck (combat.js), the patch of shell round it lights up, and three ripples spread over the bubble from there, one after another, fading as they go; once the shield's down, the hits ripple red.

### Searching the galaxy map (2026-12-01)

- The galaxy has no end to list, so the search (src/space/search.js) looks through the stars within 120 ly of you (about 13,000, named as the map names them, once as it opens) and the bookmarked systems wherever they are.
- Matches rank by where the typed text falls: the name's start, then a word's start (a number), then anywhere; nearer first within each. A pick selects the star and the map glides to it, zooming in to stars if it was out past them.
- With a controller it brings up a keyboard of letters, digits, a space and a rub-out key in the map's side panel; typing moves nothing on the map.

### Weapon mounts (2026-12-01)

- Elite Dangerous's three mounts (src/flight/weapons.js): fixed (all the damage), gimballed (0.8 of it, locking within about 18° of the nose, as players measure Elite's gimbals at 15° to 20°), turreted (0.45, Elite's turrets doing a bit under half a fixed weapon's damage; anywhere the hull allows, slewing at 1.4 rad/s).
- Each gun is laid every frame (aimGuns in pilot.js): its direction kept in the ship's own frame, turned toward its goal at the mount's rate; shoot() takes each gun's own direction, and the share of damage and power of only the guns that fire.
- A turret's line out must clear its own hull: the shot must leave the face it's mounted on (up for a dorsal one, down for a ventral; else the outward normal of the hull's ellipsoid there), and stay out of the hull's ellipsoid drawn in just under the hardpoint.
- Turret modes: target only, fire at will, auto fire (by themselves, hardpoints out, at hostiles), forward fixed.
- The HUD's aim dots are now projected in the picture's own pixels, so they show at any render scale (they were off the screen above 1x).

### Kinetic weapons (2026-12-01)

- Multi-cannons and cannons (weapons.js WEAPONS) after Elite's: a multi-cannon's stream (7.7 rounds a second a gun at about 1.6 km/s, to 4 km), a cannon's slow shells (one every two seconds at 1.2 km/s, to 3 km). Against a laser they do 0.6 and 0.7 to shields, 1.15 and 1.45 to hulls (damage() takes the weapon's { shield, hull }).
- Each round is real (session.rounds): fired from its own barrel in the shooter's frame with the shooter's velocity added, stepped each frame and tested along its whole step against every ship (so a fast one can't skip through), spent at its range. A hit sparks blue off a shield, orange off a hull.
- Drawn as tracers: a bright core along its way and a pixel-wide edge whatever the distance, a cannon shell thicker and glowing.
- Leading: lead() solves where a round meets a target moving steadily; gimbals and turrets lay on that point, and the HUD rings it for fixed guns. Pirates carry them by their id (about 40% multi-cannons, 15% cannons) and lead you, unless your chaff is out.
- Rounds are counted (the magazine, saved with the ship) and made up at a port on docking.

### Graphics settings, with presets (2026-12-06)

- The pause menu's GRAPHICS screen (src/render/graphics.js; drawn by panels.js drawGraphics): a PRESET row (LOW, MEDIUM, HIGH, ULTRA, or CUSTOM when the rows match none, worked out each time, never kept), then the nine settings the presets set (render scale, anti-aliasing, bloom, fog and haze, light shafts, ambient occlusion, shadows, ground detail, depth of field), then the matters of taste they leave alone (upscaling, sharpening, motion blur, film look, frame rate), a row saying what a browser can't do, and back. It sits at the screen's left with no backdrop, so the game behind shows each change.
- All kept as JSON under one browser key; the render scale and the film look still through ui.js and film.js, under the keys they had. The render scale and the film look moved here from OPTIONS, whose rows are now picked by id (OPTION_ROWS), as GRAPHICS's are, not by their place in a list.
- The game no longer goes on behind OPTIONS (or GRAPHICS): the flight, the maps' motion, all held while any screen off the pause menu is up (it used to hold only under PAUSE and CONTROLS).
- Render scale: flying and walking alike now (the walk view's raster at the scale, its focal length with it, drawn untransformed), up to 3×, and AUTO: dynamic resolution, a step down when the frames run over 90% of the frame rate's time, up when under 40%, every 1.5 s, in half steps (the flight renderer reads its scale off the canvas it's given).
- SSAA draws the 3D at twice the render scale (4× at most) and averages it down on the canvas. FXAA, sharpening (CAS) and bloom run on the finished picture, read back from a canvas kept in memory, so they take in the glows and flashes drawn on the canvas too. Motion blur lays the last picture over the new one.
- The depth effects run in the rasterizers before their frame goes on the canvas (post.js on the raster's bytes and depth): in flight (src/flight/render-post.js, a SpaceRenderer with the settings applied) the air's haze over what's in it, told from the worlds by the depth kept as the worlds finish; light shafts from the star's place (starAt), its bright sky gathered small and smeared toward it; the chase camera's depth of field, focused on your craft. On foot (walk/render.js) ambient occlusion from opposite pairs of depths (a plane's 1/z is linear on screen, so a flat wall is never darkened) and fog toward the frame's average color.
- Upscaling: PIXEL as before; SHARP scales up by the largest whole number first, then smoothly; SMOOTH blends. The film look's half-size buffer is the picture's own size when that's bigger, so a render scale above 2× isn't thrown away.
- The frame rate's cap skips the browser's frames until a frame's time has come, kept in step (60 on a 144 Hz screen is 60); the screen's own rate is measured from the frames.
- Not here: DLSS, XeSS and FSR 2+ (vendor libraries and motion vectors on the GPU), hardware ray tracing (no browser API), real-time global illumination (no budget on the processor), VSync off and a choice of refresh rate (the browser syncs to the screen itself). A WebGL path for the effects at the screen's resolution stays on the TODO list.

### The worlds on the graphics card (2026-12-07)

- GRAPHICS → RENDERER: SOFTWARE (the default, in no preset) or GPU, picked by hand only (or the address's `?renderer=`, for tests). The choice each frame is `src/render/gpu/context.js` gpuDecide's, the rules `choose.js`'s (pure): GPU only where it's asked for and can run; with no WebGL2, the card lost, three failures in a row, its shader not building, floats under 23 bits or a card too small, the processor draws and the row says why. With SOFTWARE no WebGL context is ever made.
- Stage 1 of the GPU plan, the hybrid: the processor's raster stays the frame's record. A run is a stretch of the worlds' list, far to near, the card can draw in one pass (`src/flight/gpu-worlds.js` planRun): stars' discs and coronas, solid worlds without rings with their texture, detail, clouds, light, limb, glow, the air's rim and halo, and the specks of the worlds among them. A giant, a ringed world, the ground's own world, a giant you're down in, or a star too small for a disc (its glow reads another pixel's depth) ends it, and those are drawn as ever. At most 16 entries.
- One setup, two drawers: render.js's sphere() is split (sphereSetup, speckDraw, sphereFill, sphereAfter, starMark; worlds() and drawSteps() the loop), so the GPU path packs the very record the processor fills from (packRun: every number worked out in float64 and made small, relative to the eye and in the world's radius, the time's phase split into whole lattice steps and the rest).
- The run's box goes up (its colors, its depths as float32), one triangle is drawn over it (`gpu-worlds-glsl.js`: the processor's per-pixel rules, step for step: the uint hash and noise bit for bit, the texture blended by hand from texelFetch, the color truncated and held to 0..255 after each entry, no blending and no discard), and the box comes back (the depth as its float32's four bytes, exact) into buffers of its own, laid into the raster only once nothing failed. A failure, a lost card: the same stretch drawn by the processor in the same frame, never a black one (`gpu-worlds-draw.js`, the override in `render-post.js`).
- Routed by cost: a run goes to the card only where it's expected to be quicker (worthSending; on SwiftShader a trip is about 1.7 ms, so a world small on the screen at 1× stays the processor's). The star's glare goes by its own depth a hair nearer (×1.001: the card's float32 depth can be 2e-4 off at a grazing pixel).
- Measured on SwiftShader in headless Chromium (`tools/gpu-parity.mjs`, `dev/gpu-parity.html`): 99.94-100% of pixels the same, a rare pixel up to 20 levels off where a float rounds the other way (a cloud texel's column, a granule's lane), the light shafts the same, the coverage the same, the depth within 2e-4; a world filling the screen 2-4 times quicker at 2× and 3×. Not yet tried on a real graphics card. Next (stage 2): the giants and the rings, then AUTO once it's proven on real cards.

### Still to come

The list of what's left is `docs/TODO.md`.
